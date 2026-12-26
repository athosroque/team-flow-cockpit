// Resolução determinística da cadeia item -> msg_<id> -> chat de handoff -> workers delegados.
// Módulo puro (sem node:*): usado pelo leitor local (orchestration.db/bot-items.sqlite),
// pelo graph-builder e pelo enriquecimento de finalizados, além dos testes.
import type { DispatchUsage, RawItemLink } from '../types'

/** Profundidade máxima de sub-delegações seguidas por mensagens explícitas do item. */
export const MAX_DELEGATION_DEPTH = 3

export interface DelegationContextRef {
  id: string
  taskId?: string
  creatorSessionId?: string
  assigneeSessionId?: string
  status?: string
  forMessageId?: string
  /** `origin_ref` do contexto (ex.: `bot-item:<uid>`), quando registrado. */
  originRef?: string
  /** Título/spec resumidos da task do dispatch, para filtrar vínculo explícito de outro item. */
  taskText?: string
  dispatchedAtMs?: number
  completedAtMs?: number
}

export interface DelegationEdgeRef {
  source: string
  target: string
  messageId: string
  lastAtMs?: number
}

export interface DelegationMessageRef {
  id: string
  fromHandle?: string
  toHandle?: string
  type?: string
  subject?: string
  /** Prompt/corpo da mensagem (usado para vínculo explícito ao item). */
  body?: string
  /** Metadados serializados da mensagem (quando existirem). */
  metadata?: string
  createdAtMs?: number
}

export interface ItemRefsInput {
  /** Refs dos links do item (`kind:ref` ou ref cru, ex.: `file:msg_...`, `dispatch:ctx_...`). */
  linkRefs?: readonly string[]
  /** Textos de eventos/comentários/notas do item (em ordem cronológica). */
  eventTexts?: readonly string[]
  /** Nota `wait` do item, quando disponível separadamente. */
  waitNote?: string
  /** Sessões do próprio item (chat dono + criadores diretos) que nunca contam como handoff. */
  rootSessions?: readonly string[]
  /** Número real do item (ex.: `168`), para vínculo explícito em assunto/prompt/metadata. */
  itemNumber?: number
  /** UID real do item, para vínculo explícito em assunto/prompt/metadata. */
  itemUid?: string
  /** Dispatches diretamente ligados ao item (`item_links`/`origin_ref`/`input.linkedDispatches`). */
  linkedDispatchIds?: readonly string[]
  /** Início da janela temporal do item (ms); limita apenas sub-handoffs descobertos por sessão. */
  windowStartMs?: number
  /** Fim da janela temporal do item (ms); limita apenas sub-handoffs descobertos por sessão. */
  windowEndMs?: number
}

export interface ResolvedDelegatedSession {
  sessionId: string
  messageId: string
  sourceSessionId?: string
  subject?: string
  createdAtMs?: number
  depth: number
  workerDispatchIds: string[]
}

export interface ResolvedItemDelegation {
  explicitMessageIds: string[]
  explicitDispatchIds: string[]
  delegatedSessions: ResolvedDelegatedSession[]
  delegatedDispatchIds: string[]
}

export interface DelegationResolverData {
  contexts: readonly DelegationContextRef[]
  delegations: readonly DelegationEdgeRef[]
  messages: readonly DelegationMessageRef[]
  /** Limite de profundidade (default `MAX_DELEGATION_DEPTH`). */
  maxDepth?: number
}

export interface ItemDelegationResolver {
  (input: ItemRefsInput): ResolvedItemDelegation
  readonly maxDepth: number
}

const MESSAGE_REF_RE = /\bmsg_[a-z0-9_]+\b/gi
const CTX_REF_RE = /\bctx_[a-z0-9_]+\b/gi
const DISPATCH_PREFIX_REF_RE = /(?:^|[^a-z0-9_])dispatch:([a-z0-9_.:-]+)/gi
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed || undefined
}

function normalizeMessageId(value: unknown): string | undefined {
  return nonEmptyString(value)?.toLowerCase()
}

function normalizeDispatchId(value: unknown): string | undefined {
  const raw = nonEmptyString(value)?.toLowerCase()
  if (!raw) return undefined
  const withoutPrefix = raw.startsWith('dispatch:') ? raw.slice('dispatch:'.length) : raw
  return withoutPrefix || undefined
}

/** Normaliza UUID de sessão Orca (com ou sem `orca_session_id:`); `undefined` se não for UUID. */
export function normalizeDelegationSessionId(value: unknown): string | undefined {
  const raw = nonEmptyString(value)
  if (!raw) return undefined
  if (/^orca_session_id:/i.test(raw)) {
    const stripped = raw.slice('orca_session_id:'.length).trim()
    return UUID_RE.test(stripped) ? stripped.toLowerCase() : undefined
  }
  return UUID_RE.test(raw) ? raw.toLowerCase() : undefined
}

function sessionFromHandle(handle: unknown): string | undefined {
  const raw = nonEmptyString(handle)
  if (!raw) return undefined
  if (/^orca_session_id:/i.test(raw) || UUID_RE.test(raw)) {
    return normalizeDelegationSessionId(raw)
  }
  return undefined
}

function addUnique(list: string[], seen: Set<string>, value: string | undefined): void {
  if (!value) return
  const key = value.toLowerCase()
  if (seen.has(key)) return
  seen.add(key)
  list.push(value)
}

/** Extrai referências explícitas `msg_<id>`, `ctx_<id>` e `dispatch:<id>` de um texto. */
export function extractDelegationRefs(text: string | null | undefined): {
  messageIds: string[]
  dispatchIds: string[]
} {
  const source = typeof text === 'string' ? text : ''
  const messageIds: string[] = []
  const dispatchIds: string[] = []
  const seenMessages = new Set<string>()
  const seenDispatches = new Set<string>()
  for (const match of source.matchAll(MESSAGE_REF_RE)) {
    addUnique(messageIds, seenMessages, match[0].toLowerCase())
  }
  for (const match of source.matchAll(CTX_REF_RE)) {
    addUnique(dispatchIds, seenDispatches, match[0].toLowerCase())
  }
  for (const match of source.matchAll(DISPATCH_PREFIX_REF_RE)) {
    const token = match[1].replace(/[.,;:)\]]+$/g, '')
    const normalized = normalizeDispatchId(token)
    if (normalized) addUnique(dispatchIds, seenDispatches, normalized)
  }
  return { messageIds, dispatchIds }
}

/** `true` quando assunto/prompt/metadata citam explicitamente o número ou uid do item. */
export function messageReferencesItem(
  message: Pick<DelegationMessageRef, 'subject' | 'body' | 'metadata'> | null | undefined,
  itemNumber?: number,
  itemUid?: string
): boolean {
  if (!message) return false
  const subject = typeof message.subject === 'string' ? message.subject : ''
  const targetNumber =
    typeof itemNumber === 'number' && Number.isInteger(itemNumber) && itemNumber > 0
      ? itemNumber
      : undefined
  const uid = nonEmptyString(itemUid)?.toLowerCase()
  if (targetNumber !== undefined && subject.trim()) {
    const subjectNumbers = referencedItemNumbers(subject)
    const subjectHasTarget =
      subjectNumbers.includes(targetNumber) || (uid ? subject.toLowerCase().includes(uid) : false)
    const subjectHasOther = subjectNumbers.some((num) => num !== targetNumber)
    if (subjectHasOther && !subjectHasTarget) return false
  }
  const text = [message.subject, message.body, message.metadata]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .join('\n')
  if (!text) return false
  const lower = text.toLowerCase()
  if (uid && lower.includes(uid)) return true
  if (targetNumber !== undefined) {
    const number = String(targetNumber)
    const itemPattern = new RegExp(`\\bitem\\s*[:#]?\\s*${number}(?!\\d)`, 'i')
    const hashPattern = new RegExp(`#\\s*${number}(?!\\d)`, 'i')
    if (itemPattern.test(text) || hashPattern.test(text)) return true
  }
  return false
}

const NON_ITEM_HASH_LABEL_RE =
  /(?:^|[^a-z0-9_])(?:pull\s+request|pr|pull|issue|commit|worker|etapa|passo|est[aá]gio|onda|frente|rodada|pontos?|invariantes?|fase|lote|bloco|linha|cen[aá]rio|op[cç][aã]o|aba|slide|print|image(?:m)?|gate|run|job|test(?:e)?|arquivo|bot)[\s:#-]*$/i
const HEX_COLOR_TOKEN_RE = /^[0-9a-f]{3,8}(?![0-9a-z])/i

/** Números de itens citados explicitamente em um texto (`Item 179`, `item:179`, `#179`). */
export function referencedItemNumbers(text: string): number[] {
  const numbers = new Set<number>()
  for (const match of text.matchAll(/\bitem\s*[:#]?\s*(\d+)(?!\d)/gi)) {
    const num = Number(match[1])
    if (Number.isInteger(num) && num > 0) numbers.add(num)
  }
  for (const match of text.matchAll(/#\s*(\d+)(?!\d)/g)) {
    const index = match.index ?? 0
    const matched = match[0]
    const afterHash = matched.slice(1)
    const gap = afterHash.slice(0, afterHash.length - match[1].length)
    const afterDigits = text[index + matched.length] ?? ''
    if (index > 0 && text[index - 1] === '#') continue
    const lineStart = text.lastIndexOf('\n', index - 1) + 1
    const beforeOnLine = text.slice(lineStart, index)
    if (beforeOnLine.trim().length === 0 && /\s/.test(text[index + 1] ?? '')) continue
    if (/\s/.test(gap) && (afterDigits === '.' || afterDigits === ')')) continue
    const prefix = text.slice(Math.max(0, index - 40), index)
    if (NON_ITEM_HASH_LABEL_RE.test(prefix)) continue
    const hex = HEX_COLOR_TOKEN_RE.exec(text.slice(index + 1))
    if (hex && (/[a-f]/i.test(hex[0]) || hex[0].length === 6)) continue
    const num = Number(match[1])
    if (Number.isInteger(num) && num > 0) numbers.add(num)
  }
  return [...numbers]
}

/** `true` quando o texto cita explicitamente outro item (`Item 179`/`#179`/`bot-item:<uid>`). */
export function textReferencesOtherItem(
  text: string | null | undefined,
  itemNumber?: number,
  itemUid?: string
): boolean {
  const source = typeof text === 'string' ? text : ''
  if (!source.trim()) return false
  const currentUid = nonEmptyString(itemUid)?.toLowerCase()
  const currentNumber =
    typeof itemNumber === 'number' && Number.isInteger(itemNumber) && itemNumber > 0
      ? itemNumber
      : undefined
  for (const match of source.matchAll(/\bbot-item:([a-z0-9_-]+)/gi)) {
    const uid = match[1]?.toLowerCase()
    if (uid && currentUid && uid !== currentUid) return true
  }
  if (currentNumber === undefined) return false
  return referencedItemNumbers(source).some((num) => num !== currentNumber)
}

export function contextReferencesOtherItem(
  context: Pick<DelegationContextRef, 'originRef' | 'taskText'>,
  itemNumber?: number,
  itemUid?: string
): boolean {
  const origin = nonEmptyString(context.originRef)
  if (origin && /^bot-item:/i.test(origin)) {
    const uid = origin.slice('bot-item:'.length).trim().toLowerCase()
    const currentUid = nonEmptyString(itemUid)?.toLowerCase()
    if (uid && currentUid && uid !== currentUid) return true
  }
  return textReferencesOtherItem(context.taskText ?? '', itemNumber, itemUid)
}

function compareContexts(a: DelegationContextRef, b: DelegationContextRef): number {
  const aMs = typeof a.dispatchedAtMs === 'number' ? a.dispatchedAtMs : Number.POSITIVE_INFINITY
  const bMs = typeof b.dispatchedAtMs === 'number' ? b.dispatchedAtMs : Number.POSITIVE_INFINITY
  if (aMs !== bMs) return aMs - bMs
  return a.id.localeCompare(b.id)
}

/**
 * Cria um resolvedor reutilizável (índices montados uma vez) para vários itens do mesmo ciclo.
 * Somente mensagens explicitamente citadas no item são resolvidas; nunca há busca por janela
 * de tempo ou por sessão solta no Home.
 */
export function createItemDelegationResolver(data: DelegationResolverData): ItemDelegationResolver {
  const maxDepth =
    typeof data.maxDepth === 'number' && Number.isFinite(data.maxDepth)
      ? Math.max(1, Math.trunc(data.maxDepth))
      : MAX_DELEGATION_DEPTH
  const contextsById = new Map<string, DelegationContextRef>()
  const contextsByCreator = new Map<string, DelegationContextRef[]>()
  const contextsByForMessage = new Map<string, DelegationContextRef[]>()
  for (const context of data.contexts ?? []) {
    const id = normalizeDispatchId(context.id)
    if (!id) continue
    contextsById.set(id, context)
    const creator = normalizeDelegationSessionId(context.creatorSessionId)
    if (creator) {
      const list = contextsByCreator.get(creator) ?? []
      list.push(context)
      contextsByCreator.set(creator, list)
    }
    const forMessage = normalizeMessageId(context.forMessageId)
    if (forMessage) {
      const list = contextsByForMessage.get(forMessage) ?? []
      list.push(context)
      contextsByForMessage.set(forMessage, list)
    }
  }
  for (const list of contextsByCreator.values()) list.sort(compareContexts)
  for (const list of contextsByForMessage.values()) list.sort(compareContexts)

  const delegationsByMessage = new Map<string, DelegationEdgeRef[]>()
  const delegationsBySource = new Map<string, DelegationEdgeRef[]>()
  for (const edge of data.delegations ?? []) {
    const messageId = normalizeMessageId(edge.messageId)
    const target = normalizeDelegationSessionId(edge.target)
    const source = normalizeDelegationSessionId(edge.source)
    if (!messageId || !target || !source) continue
    const normalizedEdge: DelegationEdgeRef = { ...edge, source, target, messageId }
    const list = delegationsByMessage.get(messageId) ?? []
    list.push(normalizedEdge)
    delegationsByMessage.set(messageId, list)
    const bySource = delegationsBySource.get(source) ?? []
    bySource.push(normalizedEdge)
    delegationsBySource.set(source, bySource)
  }
  for (const list of delegationsByMessage.values()) {
    list.sort(
      (a, b) =>
        a.source.localeCompare(b.source) ||
        a.target.localeCompare(b.target) ||
        a.messageId.localeCompare(b.messageId)
    )
  }

  const messagesById = new Map<string, DelegationMessageRef>()
  for (const message of data.messages ?? []) {
    const id = normalizeMessageId(message.id)
    if (!id) continue
    messagesById.set(id, message)
  }

  const edgeTimeMs = (edge: DelegationEdgeRef): number | undefined => {
    const message = messagesById.get(edge.messageId)
    if (typeof message?.createdAtMs === 'number' && Number.isFinite(message.createdAtMs)) {
      return message.createdAtMs
    }
    return typeof edge.lastAtMs === 'number' && Number.isFinite(edge.lastAtMs) ? edge.lastAtMs : undefined
  }
  for (const list of delegationsBySource.values()) {
    list.sort((a, b) => {
      const aMs = edgeTimeMs(a)
      const bMs = edgeTimeMs(b)
      const safeA = aMs ?? Number.POSITIVE_INFINITY
      const safeB = bMs ?? Number.POSITIVE_INFINITY
      if (safeA !== safeB) return safeA - safeB
      return a.messageId.localeCompare(b.messageId) || a.target.localeCompare(b.target)
    })
  }

  const messagesBySender = new Map<string, DelegationMessageRef[]>()
  for (const message of messagesById.values()) {
    const type = (message.type ?? '').trim().toLowerCase()
    if (type && type !== 'handoff' && type !== 'dispatch' && type !== 'question') continue
    const sender = sessionFromHandle(message.fromHandle)
    if (!sender) continue
    const list = messagesBySender.get(sender) ?? []
    list.push(message)
    messagesBySender.set(sender, list)
  }
  for (const list of messagesBySender.values()) {
    list.sort((a, b) => {
      const safeA = typeof a.createdAtMs === 'number' && Number.isFinite(a.createdAtMs) ? a.createdAtMs : Number.POSITIVE_INFINITY
      const safeB = typeof b.createdAtMs === 'number' && Number.isFinite(b.createdAtMs) ? b.createdAtMs : Number.POSITIVE_INFINITY
      if (safeA !== safeB) return safeA - safeB
      return a.id.localeCompare(b.id)
    })
  }

  const resolve = (input: ItemRefsInput): ResolvedItemDelegation => {
    const messageIds: string[] = []
    const dispatchRefs: string[] = []
    const seenMessages = new Set<string>()
    const seenDispatches = new Set<string>()
    const consume = (text: string | null | undefined): void => {
      const refs = extractDelegationRefs(text)
      for (const id of refs.messageIds) addUnique(messageIds, seenMessages, id)
      for (const id of refs.dispatchIds) addUnique(dispatchRefs, seenDispatches, id)
    }
    for (const ref of input.linkRefs ?? []) consume(ref)
    for (const text of input.eventTexts ?? []) consume(text)
    consume(input.waitNote)

    const rootSessions = new Set<string>()
    for (const session of input.rootSessions ?? []) {
      const normalized = normalizeDelegationSessionId(session)
      if (normalized) rootSessions.add(normalized)
    }

    const itemNumber =
      typeof input.itemNumber === 'number' && Number.isInteger(input.itemNumber) && input.itemNumber > 0
        ? input.itemNumber
        : undefined
    const itemUid = nonEmptyString(input.itemUid)

    const explicitDispatchIds: string[] = []
    for (const dispatchId of dispatchRefs) {
      const context = contextsById.get(dispatchId)
      if (!context) continue
      if (contextReferencesOtherItem(context, itemNumber, itemUid)) continue
      explicitDispatchIds.push(dispatchId)
    }

    interface Candidate {
      target: string
      source?: string
      messageId: string
      createdAtMs?: number
      subject?: string
    }
    const candidatesFor = (messageId: string, requiredSource?: string): Candidate[] => {
      const candidates: Candidate[] = []
      const message = messagesById.get(messageId)
      const edges = delegationsByMessage.get(messageId) ?? []
      for (const edge of edges) {
        if (requiredSource && edge.source !== requiredSource) continue
        if (rootSessions.has(edge.target)) continue
        if (edge.target === edge.source) continue
        candidates.push({
          target: edge.target,
          source: edge.source,
          messageId,
          ...(message?.createdAtMs !== undefined
            ? { createdAtMs: message.createdAtMs }
            : typeof edge.lastAtMs === 'number' && Number.isFinite(edge.lastAtMs)
              ? { createdAtMs: edge.lastAtMs }
              : {}),
          ...(message?.subject ? { subject: message.subject } : {})
        })
      }
      if (message && edges.length === 0) {
        const type = (message.type ?? '').trim().toLowerCase()
        if (!type || type === 'handoff' || type === 'dispatch') {
          const target = sessionFromHandle(message.toHandle)
          const source = sessionFromHandle(message.fromHandle)
          if (
            target &&
            !rootSessions.has(target) &&
            target !== source &&
            (!requiredSource || source === requiredSource) &&
            !candidates.some((candidate) => candidate.target === target)
          ) {
            candidates.push({
              target,
              ...(source ? { source } : {}),
              messageId,
              ...(message.createdAtMs !== undefined ? { createdAtMs: message.createdAtMs } : {}),
              ...(message.subject ? { subject: message.subject } : {})
            })
          }
        }
      }
      return candidates
    }

    const windowStartMs =
      typeof input.windowStartMs === 'number' && Number.isFinite(input.windowStartMs)
        ? input.windowStartMs
        : undefined
    const windowEndMs =
      typeof input.windowEndMs === 'number' && Number.isFinite(input.windowEndMs)
        ? input.windowEndMs
        : undefined
    const withinExpansionWindow = (timestampMs: number | undefined): boolean => {
      if (timestampMs === undefined) return true
      if (windowStartMs !== undefined && timestampMs < windowStartMs) return false
      if (windowEndMs !== undefined && timestampMs > windowEndMs) return false
      return true
    }

    const delegatedSessions: ResolvedDelegatedSession[] = []
    const delegatedDispatchIds: string[] = []
    const claimedDispatches = new Set<string>()
    const visitedSessions = new Set<string>()
    const queuedSessions = new Set<string>()
    const queue: ResolvedDelegatedSession[] = []
    const enqueue = (candidate: Candidate, depth: number): void => {
      if (depth > maxDepth) return
      if (visitedSessions.has(candidate.target) || queuedSessions.has(candidate.target)) return
      queuedSessions.add(candidate.target)
      queue.push({
        sessionId: candidate.target,
        messageId: candidate.messageId,
        ...(candidate.source ? { sourceSessionId: candidate.source } : {}),
        ...(candidate.subject ? { subject: candidate.subject } : {}),
        ...(candidate.createdAtMs !== undefined ? { createdAtMs: candidate.createdAtMs } : {}),
        depth,
        workerDispatchIds: []
      })
    }
    const linkedDispatchIds = new Set<string>()
    for (const ref of dispatchRefs) linkedDispatchIds.add(ref)
    for (const raw of input.linkedDispatchIds ?? []) {
      const id = normalizeDispatchId(raw)
      if (id) linkedDispatchIds.add(id)
    }
    const linkedDispatchSessions = new Set<string>()
    for (const context of contextsById.values()) {
      const id = normalizeDispatchId(context.id)
      if (!id || !linkedDispatchIds.has(id)) continue
      if (contextReferencesOtherItem(context, itemNumber, itemUid)) continue
      const creator = normalizeDelegationSessionId(context.creatorSessionId)
      const assignee = normalizeDelegationSessionId(context.assigneeSessionId)
      if (creator) linkedDispatchSessions.add(creator)
      if (assignee) linkedDispatchSessions.add(assignee)
    }
    const isForeignItemOrigin = (context: DelegationContextRef): boolean =>
      contextReferencesOtherItem(context, itemNumber, itemUid)
    const isForeignOrOldContext = (context: DelegationContextRef): boolean => {
      if (isForeignItemOrigin(context)) return true
      if (
        windowStartMs !== undefined &&
        typeof context.dispatchedAtMs === 'number' &&
        Number.isFinite(context.dispatchedAtMs) &&
        context.dispatchedAtMs < windowStartMs
      ) {
        return true
      }
      return false
    }
    const followupAllowed = (candidate: Candidate): boolean => {
      const message = messagesById.get(candidate.messageId)
      if (messageReferencesItem(message ?? { subject: candidate.subject }, itemNumber, itemUid)) {
        return true
      }
      if (linkedDispatchSessions.has(candidate.target)) return true
      for (const context of contextsByForMessage.get(candidate.messageId) ?? []) {
        const creator = normalizeDelegationSessionId(context.creatorSessionId)
        const assignee = normalizeDelegationSessionId(context.assigneeSessionId)
        if (creator === candidate.target || assignee === candidate.target) return true
      }
      const ownedContexts = contextsByCreator.get(candidate.target) ?? []
      if (ownedContexts.length > 0 && ownedContexts.some((context) => !isForeignOrOldContext(context))) {
        return true
      }
      return false
    }
    const outgoingCandidatesForSession = (sessionId: string): Candidate[] => {
      const result: Candidate[] = []
      const seen = new Set<string>()
      const push = (candidate: Candidate): void => {
        if (!followupAllowed(candidate)) return
        const key = `${candidate.messageId}>${candidate.target}`
        if (seen.has(key)) return
        seen.add(key)
        result.push(candidate)
      }
      const canFollow = (target: string | undefined): target is string => {
        if (!target || target === sessionId) return false
        if (rootSessions.has(target)) return false
        return !visitedSessions.has(target) && !queuedSessions.has(target)
      }
      for (const edge of delegationsBySource.get(sessionId) ?? []) {
        if (!canFollow(edge.target)) continue
        const message = messagesById.get(edge.messageId)
        const timestamp = edgeTimeMs(edge)
        if (!withinExpansionWindow(timestamp)) continue
        push({
          target: edge.target,
          source: edge.source,
          messageId: edge.messageId,
          ...(timestamp !== undefined ? { createdAtMs: timestamp } : {}),
          ...(message?.subject ? { subject: message.subject } : {})
        })
      }
      for (const message of messagesBySender.get(sessionId) ?? []) {
        const target = sessionFromHandle(message.toHandle)
        if (!canFollow(target)) continue
        const source = sessionFromHandle(message.fromHandle)
        if (source !== sessionId) continue
        if (!withinExpansionWindow(message.createdAtMs)) continue
        push({
          target,
          source,
          messageId: message.id.toLowerCase(),
          ...(message.createdAtMs !== undefined ? { createdAtMs: message.createdAtMs } : {}),
          ...(message.subject ? { subject: message.subject } : {})
        })
      }
      return result
    }

    const itemRefMessageIds: string[] = []
    for (const message of messagesById.values()) {
      const id = normalizeMessageId(message.id)
      if (!id || messageIds.includes(id)) continue
      if (!messageReferencesItem(message, itemNumber, itemUid)) continue
      itemRefMessageIds.push(id)
    }
    const delegatedTargets = new Set<string>()
    for (const edges of delegationsByMessage.values()) {
      for (const edge of edges) delegatedTargets.add(edge.target)
    }
    for (const message of messagesById.values()) {
      const target = sessionFromHandle(message.toHandle)
      if (target) delegatedTargets.add(target)
    }
    for (const messageId of [...messageIds, ...itemRefMessageIds]) {
      const discoveredByItemRef = itemRefMessageIds.includes(messageId)
      for (const candidate of candidatesFor(messageId)) {
        // Com sessões-raiz conhecidas, só um handoff partindo delas (ou sem origem
        // resolvível) é nível 1; sub-handoffs são alcançados pela recursão.
        if (rootSessions.size > 0 && candidate.source && !rootSessions.has(candidate.source)) {
          // Mensagem que cita explicitamente o item por origem não delegada entra direto;
          // se a origem já é alvo delegado, o BFS a resolve na profundidade correta.
          if (!discoveredByItemRef || delegatedTargets.has(candidate.source)) continue
        }
        enqueue(candidate, 1)
      }
    }
    while (queue.length > 0) {
      const node = queue.shift() as ResolvedDelegatedSession
      if (visitedSessions.has(node.sessionId)) continue
      visitedSessions.add(node.sessionId)
      for (const context of contextsByCreator.get(node.sessionId) ?? []) {
        const id = normalizeDispatchId(context.id)
        if (!id || claimedDispatches.has(id)) continue
        if (isForeignOrOldContext(context)) continue
        claimedDispatches.add(id)
        delegatedDispatchIds.push(id)
        node.workerDispatchIds.push(id)
      }
      if (node.depth < maxDepth) {
        for (const messageId of messageIds) {
          for (const candidate of candidatesFor(messageId, node.sessionId)) {
            enqueue(candidate, node.depth + 1)
          }
        }
        for (const candidate of outgoingCandidatesForSession(node.sessionId)) {
          enqueue(candidate, node.depth + 1)
        }
      }
      delegatedSessions.push(node)
    }
    for (const messageId of messageIds) {
      for (const context of contextsByForMessage.get(messageId) ?? []) {
        const id = normalizeDispatchId(context.id)
        if (!id || claimedDispatches.has(id)) continue
        if (isForeignOrOldContext(context)) continue
        claimedDispatches.add(id)
        delegatedDispatchIds.push(id)
      }
    }
    return { explicitMessageIds: messageIds, explicitDispatchIds, delegatedSessions, delegatedDispatchIds }
  }
  return Object.assign(resolve, { maxDepth })
}

/** Conveniência para um único item (índices montados na hora). */
export function resolveItemDelegation(
  input: ItemRefsInput & DelegationResolverData
): ResolvedItemDelegation {
  return createItemDelegationResolver(input)(input)
}

const PROVIDER_LABELS: Record<string, string> = {
  'opencode-go': 'OpenCode Go',
  opencode: 'OpenCode',
  antigravity: 'Antigravity',
  gemini: 'Gemini',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  openrouter: 'OpenRouter'
}

/** Separa `provider/model#effort` em modelo e esforço (ex.: `opencode-go/x#high`). */
export function parseModelWithEffort(raw: string | null | undefined): {
  model?: string
  effort?: string
} {
  const clean = (raw ?? '').trim()
  if (!clean) return {}
  const hash = clean.lastIndexOf('#')
  if (hash > 0 && hash < clean.length - 1) {
    const model = clean.slice(0, hash).trim()
    const effort = clean.slice(hash + 1).trim()
    return {
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {})
    }
  }
  return { model: clean }
}

/** Rótulo amigável de modelo (`opencode-go/deepseek-v4.1-flash` -> `OpenCode Go → deepseek-v4.1-flash`). */
export function modelLabelForModelSource(raw: string | null | undefined): string | undefined {
  const { model } = parseModelWithEffort(raw)
  if (!model) return undefined
  const parts = model.split('/').filter(Boolean)
  if (parts.length < 2) return model
  const modelName = parts[parts.length - 1]
  const provider = parts[parts.length - 2]
  const providerLabel =
    PROVIDER_LABELS[provider.toLowerCase()] ??
    provider
      .replace(/[-_]+/g, ' ')
      .split(' ')
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  return `${providerLabel} → ${modelName}`
}

/** Estado de exibição do worker delegado a partir de facts/presence/worker_dispatches/dispatch_contexts. */
export function resolveDispatchLifecycleState(usage: DispatchUsage | undefined): string | undefined {
  if (!usage) return undefined
  const dock = (usage.dockState ?? '').trim().toLowerCase()
  const worker = (usage.workerState ?? '').trim().toLowerCase()
  const status = (usage.dispatchStatus ?? '').trim().toLowerCase()
  const presence = (usage.presence ?? '').trim().toLowerCase()
  const terminal = new Set(['succeeded', 'failed', 'stopped', 'abandoned', 'stop_unknown', 'start_unknown'])
  const normalizeTerminal = (state: string): string =>
    state === 'stop_unknown' || state === 'start_unknown' ? 'stopped' : state
  if (dock && terminal.has(dock)) return normalizeTerminal(dock)
  if (dock === 'ready' || dock === 'running' || dock === 'working') return 'working'
  if (worker && terminal.has(worker)) return normalizeTerminal(worker)
  if (worker === 'ready' || worker === 'running' || worker === 'working') return 'working'
  if (status === 'failed' || status === 'circuit_broken') return 'failed'
  if (status === 'completed') return dock || worker || 'succeeded'
  if (status === 'dispatched' || status === 'pending') {
    if (presence === 'working' || presence === 'prompt') return 'working'
    return 'waiting'
  }
  if (presence === 'working' || presence === 'prompt') return 'working'
  return dock || worker || undefined
}

/** Link sintético determinístico para um dispatch resolvido pela cadeia de handoff. */
export function buildDelegatedDispatchLink(
  dispatchId: string,
  usage: DispatchUsage | undefined
): RawItemLink {
  const state = resolveDispatchLifecycleState(usage)
  return {
    kind: 'dispatch',
    ref: dispatchId,
    ...(usage?.taskTitle ? { title: usage.taskTitle } : {}),
    ...(state ? { state } : {}),
    ...(usage?.model ? { agent: usage.model } : {}),
    ...(typeof usage?.dispatchedAtMs === 'number' ? { startedAt: usage.dispatchedAtMs } : {}),
    ...(typeof usage?.completedAtMs === 'number' ? { settledAt: usage.completedAtMs } : {})
  }
}

/** Junta links diretos com links sintéticos dos dispatches resolvidos, sem duplicar refs. */
export function mergeDispatchLinksWithUsage(
  rawLinks: readonly RawItemLink[] | undefined,
  dispatchIds: readonly string[] | undefined,
  dispatches: Record<string, DispatchUsage> | undefined
): RawItemLink[] {
  const links = rawLinks ? rawLinks.slice() : []
  const existing = new Set<string>()
  for (const link of links) {
    if (link.kind !== 'dispatch') continue
    const ref = nonEmptyString(link.ref)
    if (ref) existing.add(ref)
  }
  const missing: string[] = []
  for (const rawId of dispatchIds ?? []) {
    const id = nonEmptyString(rawId)
    if (!id || existing.has(id) || missing.includes(id)) continue
    missing.push(id)
  }
  missing.sort((a, b) => {
    const aMs = dispatches?.[a]?.dispatchedAtMs ?? Number.POSITIVE_INFINITY
    const bMs = dispatches?.[b]?.dispatchedAtMs ?? Number.POSITIVE_INFINITY
    if (aMs !== bMs) return aMs - bMs
    return a.localeCompare(b)
  })
  for (const id of missing) {
    links.push(buildDelegatedDispatchLink(id, dispatches?.[id]))
    existing.add(id)
  }
  return links
}

/** Lista de dispatchIds (existentes + resolvidos) sem duplicação, preservando ordem e cronologia. */
export function mergeLinkedDispatchIds(
  existingIds: readonly string[] | undefined,
  addedIds: readonly string[] | undefined,
  dispatches: Record<string, DispatchUsage> | undefined
): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  const add = (id: string | undefined): void => {
    const clean = nonEmptyString(id)
    if (!clean || seen.has(clean)) return
    seen.add(clean)
    result.push(clean)
  }
  for (const id of existingIds ?? []) add(id)
  const missing: string[] = []
  for (const rawId of addedIds ?? []) {
    const id = nonEmptyString(rawId)
    if (!id || seen.has(id) || missing.includes(id)) continue
    missing.push(id)
  }
  missing.sort((a, b) => {
    const aMs = dispatches?.[a]?.dispatchedAtMs ?? Number.POSITIVE_INFINITY
    const bMs = dispatches?.[b]?.dispatchedAtMs ?? Number.POSITIVE_INFINITY
    if (aMs !== bMs) return aMs - bMs
    return a.localeCompare(b)
  })
  for (const id of missing) add(id)
  return result
}
