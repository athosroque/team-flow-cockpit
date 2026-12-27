// Resolução determinística de dono/executor do item e do bot destino de handoffs
// contra os bots existentes: somente igualdade exata normalizada (id/nome/pasta de bot),
// nunca inferência por pasta de repositório ou horário.
import type {
  AvatarSource,
  BotSessionRef,
  DelegatedSessionUsage,
  ItemInsightBotIdentity,
  ItemInsightHandoff,
  ItemTimelineNode,
  ItemUsage,
  TaskFlowItem
} from '../types'
import { deterministicAccentFor, mascotAssetFor } from './bot-registry'
import { normalizeChatOriginText } from './chat-origin'

export interface BotIdentityLike {
  id?: string | null
  name?: string | null
  folder?: string | null
  hostId?: string | null
  avatar?: AvatarSource | null
  accentHex?: string | null
  roleLabel?: string | null
  fullRoleLabel?: string | null
}

export interface ItemFlowBotRef {
  botId?: string
  botName?: string
  folder?: string
  hostId?: string
  avatar?: AvatarSource
  accentHex?: string
  /** `true` quando casou exatamente (normalizado) com um bot existente. */
  matched: boolean
}

export interface ItemFlowBots {
  owner?: ItemFlowBotRef
  executor?: ItemFlowBotRef
  hasHandoff: boolean
}

export interface HandoffTargetBotHints {
  sessionBot?: { botId?: string | null; botName?: string | null } | null
  messageToHandle?: string | null
  launchDirectory?: string | null
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function botTokens(bot: BotIdentityLike): string[] {
  return [bot.id, bot.name, bot.folder]
    .map((value) => normalizeChatOriginText(cleanText(value)))
    .filter(Boolean)
}

function matchPriority(bot: BotIdentityLike, token: string): number {
  const id = normalizeChatOriginText(cleanText(bot.id))
  if (id && id === token) return 3
  const name = normalizeChatOriginText(cleanText(bot.name))
  if (name && name === token) return 2
  const folder = normalizeChatOriginText(cleanText(bot.folder))
  if (folder && folder === token) return 1
  return 0
}

/** Casa um token exato (id, nome ou pasta de bot) contra os bots existentes. */
export function matchBotByExactToken<T extends BotIdentityLike>(
  bots: readonly T[] | null | undefined,
  token: string | null | undefined
): T | undefined {
  const raw = cleanText(token)
  if (!raw) return undefined
  const stripped = raw.replace(/^bot:/i, '').trim()
  if (!stripped || /^orca_session_id:/i.test(stripped)) return undefined
  const normalized = normalizeChatOriginText(stripped)
  if (!normalized) return undefined
  let best: { bot: T; priority: number } | undefined
  for (const bot of bots ?? []) {
    if (!isUsableBot(bot)) continue
    const priority = matchPriority(bot, normalized)
    if (priority <= 0) continue
    if (!best || priority > best.priority) {
      best = { bot, priority }
      if (priority === 3) break
      continue
    }
    if (priority === best.priority) {
      const a = cleanText(bot.id)
      const b = cleanText(best.bot.id)
      if (a.localeCompare(b) < 0) best = { bot, priority }
    }
  }
  return best?.bot
}

function isUsableBot(bot: BotIdentityLike | null | undefined): bot is BotIdentityLike {
  return Boolean(bot) && botTokens(bot as BotIdentityLike).length > 0
}

export function findBotByIdentity<T extends BotIdentityLike>(
  bots: readonly T[] | null | undefined,
  botId: string | null | undefined,
  botName?: string | null
): T | undefined {
  const idToken = cleanText(botId).replace(/^bot:/i, '').trim()
  if (idToken) {
    const normalized = normalizeChatOriginText(idToken)
    const byId = (bots ?? []).find(
      (bot) => normalizeChatOriginText(cleanText(bot.id)) === normalized
    )
    if (byId) return byId
    const byToken = matchBotByExactToken(bots, idToken)
    if (byToken) return byToken
  }
  const nameToken = cleanText(botName)
  return nameToken ? matchBotByExactToken(bots, nameToken) : undefined
}

/** Extrai a pasta do bot a partir do diretório home `~/.orca/bots/<pasta>` (nunca de repo). */
export function extractBotFolderFromPath(pathValue: string | null | undefined): string | undefined {
  const clean = cleanText(pathValue).replace(/\\/g, '/').replace(/\/+$/, '')
  if (!clean) return undefined
  const match = /(?:^|\/)\.orca\/bots\/([^/]+)$/i.exec(clean)
  const folder = match?.[1]?.trim()
  return folder || undefined
}

/** Resolve o bot destino de um handoff por sessão/mensagem/home de bot, sem inventar vínculo. */
export function resolveHandoffTargetBot<T extends BotIdentityLike>(
  bots: readonly T[] | null | undefined,
  hints: HandoffTargetBotHints
): T | undefined {
  const list = bots ?? []
  if (list.length === 0) return undefined
  const sessionBot = hints.sessionBot
  if (sessionBot) {
    const bySessionBot = findBotByIdentity(list, sessionBot.botId, sessionBot.botName)
    if (bySessionBot) return bySessionBot
  }
  const toHandle = cleanText(hints.messageToHandle)
  if (toHandle && !/^orca_session_id:/i.test(toHandle)) {
    const byHandle = matchBotByExactToken(list, toHandle)
    if (byHandle) return byHandle
  }
  const folder = extractBotFolderFromPath(hints.launchDirectory)
  if (folder) {
    const byFolder = matchBotByExactToken(list, folder)
    if (byFolder) return byFolder
  }
  return undefined
}

function toFlowBotRef(bot: BotIdentityLike, matched: boolean): ItemFlowBotRef {
  const botId = cleanText(bot.id)
  const botName = cleanText(bot.name)
  const folder = cleanText(bot.folder)
  const hostId = cleanText(bot.hostId)
  return {
    ...(botId ? { botId } : {}),
    ...(botName ? { botName } : {}),
    ...(folder ? { folder } : {}),
    ...(hostId ? { hostId } : {}),
    ...(bot.avatar ? { avatar: bot.avatar } : {}),
    ...(cleanText(bot.accentHex) ? { accentHex: cleanText(bot.accentHex) } : {}),
    matched
  }
}

function botMatchesOwner(bot: BotIdentityLike, owner: ItemFlowBotRef): boolean {
  const ownerId = normalizeChatOriginText(cleanText(owner.botId))
  const ownerName = normalizeChatOriginText(cleanText(owner.botName))
  const tokens = botTokens(bot)
  return Boolean(
    (ownerId && tokens.includes(ownerId)) || (ownerName && tokens.includes(ownerName))
  )
}

/**
 * Fluxo `Dono → Executor` do item: dono vem de `ownerBotId`/`ownerBotName`; executor é o
 * bot destino do handoff/atribuição somente quando casa exatamente com um bot existente
 * e difere do dono. Sem match, `executor` fica ausente (nunca inventa bot).
 */
export function resolveItemFlowBots(
  item: Pick<
    TaskFlowItem,
    'ownerBotId' | 'ownerBotName' | 'handoffTargetName' | 'assigneeBotName' | 'handoffTargetBotId'
  >,
  bots: readonly BotIdentityLike[] | null | undefined
): ItemFlowBots {
  const ownerBotId = cleanText(item.ownerBotId)
  const ownerBotName = cleanText(item.ownerBotName)
  const ownerMatched =
    findBotByIdentity(bots, ownerBotId, ownerBotName) ??
    (ownerBotName ? matchBotByExactToken(bots, ownerBotName) : undefined)
  const owner: ItemFlowBotRef | undefined = ownerMatched
    ? toFlowBotRef(
        {
          ...ownerMatched,
          id: cleanText(ownerMatched.id) || ownerBotId,
          name: cleanText(ownerMatched.name) || ownerBotName
        },
        true
      )
    : ownerBotId || ownerBotName
      ? {
          ...(ownerBotId ? { botId: ownerBotId } : {}),
          ...(ownerBotName ? { botName: ownerBotName } : {}),
          matched: false
        }
      : undefined
  const targetTokens = [
    cleanText(item.handoffTargetBotId),
    cleanText(item.handoffTargetName),
    cleanText(item.assigneeBotName)
  ].filter(Boolean)
  let executorMatched: BotIdentityLike | undefined
  for (const token of targetTokens) {
    const candidate = matchBotByExactToken(bots, token)
    if (!candidate) continue
    if (owner && botMatchesOwner(candidate, owner)) continue
    executorMatched = candidate
    break
  }
  const executor = executorMatched ? toFlowBotRef(executorMatched, true) : undefined
  return {
    ...(owner ? { owner } : {}),
    ...(executor ? { executor } : {}),
    hasHandoff: Boolean(executor)
  }
}

export type ItemParticipantRole = 'owner' | 'executor' | 'validator' | 'participant'
export type ItemParticipantTone = 'blue' | 'green' | 'purple' | 'amber' | 'idle'

export interface ItemParticipantSource {
  ownerBotId?: string | null
  ownerBotName?: string | null
  assigneeBotName?: string | null
  handoffTargetBotId?: string | null
  handoffTargetName?: string | null
  chatId?: string | null
  usage?: Pick<ItemUsage, 'delegatedSessions' | 'dispatches'> | null
  timelineNodes?: readonly ItemTimelineNode[] | null
  participants?: readonly ItemInsightBotIdentity[] | null
  handoffs?: readonly ItemInsightHandoff[] | null
}

/**
 * Participante real do item (dono, executores/validadores de handoff e assignee),
 * deduplicado por identidade. Nunca cria nomes fictícios: só usa dados do item/snapshot.
 */
export interface ItemParticipantBot {
  botId: string
  botName: string
  role: ItemParticipantRole
  tone: ItemParticipantTone
  isOwner: boolean
  matched: boolean
  avatar: AvatarSource
  accentHex: string
  folder?: string
  hostId?: string
  sessionId?: string
  chatId?: string
  dispatchId?: string
  depth?: number
}

export type ItemSessionBotMap = Readonly<
  Record<string, Pick<BotSessionRef, 'botId' | 'botName'> & { accentHex?: string }>
>

const VALIDATOR_ROLE_PATTERN =
  /(?:validad|validator|auditor|audit|revis(?:or|ora|ão|ao)?|review|qualidad|quality|\bqa\b|check)/i

function participantKey(id: string | undefined, name: string | undefined): string {
  const cleanId = cleanText(id)
  if (cleanId) return `id:${cleanId.toLowerCase()}`
  const cleanName = cleanText(name)
  return cleanName ? `name:${cleanName.toLowerCase()}` : ''
}

function normalizeParticipantName(name: string | undefined): string {
  return normalizeChatOriginText(cleanText(name))
}

function participantRoleFor(
  bot: BotIdentityLike | undefined,
  name: string,
  isOwner: boolean,
  canBeExecutor: boolean
): ItemParticipantRole {
  if (isOwner) return 'owner'
  const corpus = [
    name,
    cleanText(bot?.name),
    cleanText(bot?.folder),
    cleanText(bot?.roleLabel),
    cleanText(bot?.fullRoleLabel)
  ]
    .filter(Boolean)
    .join(' ')
  if (VALIDATOR_ROLE_PATTERN.test(corpus)) return 'validator'
  return canBeExecutor ? 'executor' : 'participant'
}

function participantTone(role: ItemParticipantRole, failed: boolean): ItemParticipantTone {
  if (failed) return 'amber'
  if (role === 'owner') return 'blue'
  if (role === 'executor') return 'green'
  if (role === 'validator') return 'purple'
  return 'idle'
}

function buildParticipant(
  bot: BotIdentityLike | undefined,
  tokens: {
    botId?: string
    botName?: string
    folder?: string
    hostId?: string
    accentHex?: string
    sessionId?: string
    chatId?: string
    dispatchId?: string
    depth?: number
  },
  role: ItemParticipantRole,
  failed: boolean
): ItemParticipantBot | undefined {
  const matchedId = cleanText(bot?.id)
  const matchedName = cleanText(bot?.name)
  const botId = matchedId || cleanText(tokens.botId)
  const botName = matchedName || cleanText(tokens.botName) || botId
  if (!botName) return undefined
  const key = matchedId || botId || botName
  const accentHex =
    cleanText(bot?.accentHex) || cleanText(tokens.accentHex) || deterministicAccentFor(key)
  const folder = cleanText(bot?.folder) || cleanText(tokens.folder)
  const hostId = cleanText(bot?.hostId) || cleanText(tokens.hostId)
  const avatar: AvatarSource = bot?.avatar ?? { kind: 'asset', src: mascotAssetFor(key) }
  return {
    botId,
    botName,
    role,
    tone: participantTone(role, failed),
    isOwner: role === 'owner',
    matched: Boolean(bot),
    avatar,
    accentHex,
    ...(folder ? { folder } : {}),
    ...(hostId ? { hostId } : {}),
    ...(cleanText(tokens.sessionId) ? { sessionId: cleanText(tokens.sessionId) } : {}),
    ...(cleanText(tokens.chatId) ? { chatId: cleanText(tokens.chatId) } : {}),
    ...(cleanText(tokens.dispatchId) ? { dispatchId: cleanText(tokens.dispatchId) } : {}),
    ...(typeof tokens.depth === 'number' && Number.isFinite(tokens.depth)
      ? { depth: tokens.depth }
      : {})
  }
}

function participantDispatchFailed(
  nodes: readonly ItemTimelineNode[] | null | undefined,
  dispatchIds: readonly string[]
): boolean {
  if (!nodes || nodes.length === 0 || dispatchIds.length === 0) return false
  const wanted = new Set(
    dispatchIds.map((id) => cleanText(id).toLowerCase()).filter(Boolean)
  )
  if (wanted.size === 0) return false
  return nodes.some(
    (node) =>
      node.tone === 'failure' &&
      Boolean(node.dispatchId) &&
      wanted.has(cleanText(node.dispatchId).toLowerCase())
  )
}

/**
 * Cadeia deduplicada de bots participantes reais do item na ordem:
 * dono → sessões de handoff (depth/criação) → destino/assignee. Sem dados reais,
 * devolve apenas o dono (ou lista vazia se o item nem tem dono identificável).
 */
export function resolveItemParticipants(
  source: ItemParticipantSource,
  bots: readonly BotIdentityLike[] | null | undefined,
  sessionBots?: ItemSessionBotMap | null
): ItemParticipantBot[] {
  const participants: ItemParticipantBot[] = []
  const seen = new Set<string>()
  const seenNames = new Set<string>()
  const add = (participant: ItemParticipantBot | undefined): void => {
    if (!participant) return
    const idKey = participantKey(participant.botId, undefined)
    const nameKey = participantKey(undefined, participant.botName)
    if ((idKey && seen.has(idKey)) || (nameKey && seenNames.has(nameKey))) return
    if (idKey) seen.add(idKey)
    if (nameKey) seenNames.add(nameKey)
    participants.push(participant)
  }

  const ownerId = cleanText(source.ownerBotId)
  const ownerName = cleanText(source.ownerBotName)
  const ownerBot =
    findBotByIdentity(bots, ownerId, ownerName) ??
    (ownerName ? matchBotByExactToken(bots, ownerName) : undefined) ??
    (ownerId ? matchBotByExactToken(bots, ownerId) : undefined)
  add(
    buildParticipant(
      ownerBot,
      {
        botId: ownerId,
        botName: ownerName,
        chatId: cleanText(source.chatId)
      },
      'owner',
      false
    )
  )
  const owner = participants[0]
  const isOwnerIdentity = (bot: BotIdentityLike | undefined, name: string): boolean => {
    if (!owner) return false
    const ownerIdKey = cleanText(owner.botId).toLowerCase()
    const ownerNameNorm = normalizeParticipantName(owner.botName)
    const candidateId = cleanText(bot?.id).toLowerCase()
    const candidateName = normalizeParticipantName(cleanText(bot?.name) || name)
    return Boolean(
      (ownerIdKey && candidateId && ownerIdKey === candidateId) ||
        (ownerNameNorm && candidateName && ownerNameNorm === candidateName)
    )
  }

  const handoffRoleByKey = new Map<string, 'handoff' | 'validator'>()
  const registerHandoffRole = (
    role: 'handoff' | 'validator' | undefined,
    values: Array<string | undefined>
  ): void => {
    if (!role) return
    for (const value of values) {
      const key = cleanText(value).toLowerCase()
      if (key && !handoffRoleByKey.has(key)) handoffRoleByKey.set(key, role)
    }
  }
  for (const handoff of source.handoffs ?? []) {
    if (!handoff) continue
    registerHandoffRole(handoff.role, [
      handoff.targetBotId,
      handoff.botId,
      handoff.targetBotName,
      handoff.targetBotFolder
    ])
  }
  const handoffRoleFor = (values: Array<string | undefined>): 'handoff' | 'validator' | undefined => {
    for (const value of values) {
      const key = cleanText(value).toLowerCase()
      if (key && handoffRoleByKey.has(key)) return handoffRoleByKey.get(key)
    }
    return undefined
  }
  const sessions = Array.isArray(source.usage?.delegatedSessions)
    ? source.usage.delegatedSessions
        .slice()
        .sort((a, b) => {
          const depthDiff = (a.depth ?? 1) - (b.depth ?? 1)
          if (depthDiff !== 0) return depthDiff
          const aAt = typeof a.createdAtMs === 'number' ? a.createdAtMs : Number.MAX_SAFE_INTEGER
          const bAt = typeof b.createdAtMs === 'number' ? b.createdAtMs : Number.MAX_SAFE_INTEGER
          return aAt - bAt
        })
    : []
  const timelineNodes = source.timelineNodes ?? []
  let hasExecutor = false
  for (const session of sessions) {
    const sessionId = cleanText(session.sessionId) || cleanText(session.chatId)
    const ref = sessionId ? sessionBots?.[sessionId.toLowerCase()] : undefined
    const targetBotId = cleanText(session.targetBotId) || cleanText(session.botId) || cleanText(ref?.botId)
    const targetName = cleanText(session.targetBotName) || cleanText(ref?.botName)
    if (!targetBotId && !targetName) continue
    const matched =
      findBotByIdentity(bots, targetBotId, targetName) ??
      (targetName ? matchBotByExactToken(bots, targetName) : undefined)
    if (isOwnerIdentity(matched, targetName)) continue
    const dispatchIds = Array.isArray(session.workerDispatchIds) ? session.workerDispatchIds : []
    const failed = participantDispatchFailed(timelineNodes, dispatchIds)
    const baseRole = participantRoleFor(matched, targetName || targetBotId, false, !hasExecutor)
    const explicitRole = handoffRoleFor([
      targetBotId,
      targetName,
      cleanText(session.targetBotFolder),
      matched?.id,
      matched?.name,
      matched?.folder
    ])
    const role: ItemParticipantRole =
      explicitRole === 'validator' || baseRole === 'validator' ? 'validator' : baseRole
    if (role === 'executor') hasExecutor = true
    add(
      buildParticipant(
        matched,
        {
          botId: targetBotId,
          botName: targetName,
          folder: cleanText(session.targetBotFolder),
          hostId: cleanText(session.targetBotHostId),
          accentHex: cleanText(ref?.accentHex),
          sessionId,
          chatId: cleanText(session.chatId),
          dispatchId: dispatchIds[0],
          depth: session.depth
        },
        role,
        failed
      )
    )
  }

  const extraTargets: Array<{ botId?: string; name?: string }> = [
    { botId: cleanText(source.handoffTargetBotId), name: cleanText(source.handoffTargetName) },
    { name: cleanText(source.assigneeBotName) }
  ]
  for (const extra of extraTargets) {
    const targetId = extra.botId || ''
    const targetName = extra.name || ''
    if (!targetId && !targetName) continue
    const matched =
      findBotByIdentity(bots, targetId, targetName) ??
      (targetName ? matchBotByExactToken(bots, targetName) : undefined) ??
      (targetId ? matchBotByExactToken(bots, targetId) : undefined)
    if (isOwnerIdentity(matched, targetName)) continue
    const baseRole = participantRoleFor(matched, targetName || targetId, false, !hasExecutor)
    const explicitRole = handoffRoleFor([
      targetId,
      targetName,
      matched?.id,
      matched?.name,
      matched?.folder
    ])
    const role: ItemParticipantRole =
      explicitRole === 'validator' || baseRole === 'validator' ? 'validator' : baseRole
    if (role === 'executor') hasExecutor = true
    add(
      buildParticipant(
        matched,
        {
          botId: targetId,
          botName: targetName,
          accentHex: cleanText(matched?.accentHex)
        },
        role,
        false
      )
    )
  }

  for (const handoff of source.handoffs ?? []) {
    const targetId = cleanText(handoff.targetBotId ?? handoff.botId)
    const targetName = cleanText(handoff.targetBotName) || targetId
    if (!targetId && !targetName) continue
    const folder = cleanText(handoff.targetBotFolder)
    const hostId = cleanText(handoff.targetBotHostId ?? handoff.hostId)
    const matched =
      findBotByIdentity(bots, targetId, targetName) ??
      (targetName ? matchBotByExactToken(bots, targetName) : undefined) ??
      (folder ? matchBotByExactToken(bots, folder) : undefined)
    if (isOwnerIdentity(matched, targetName)) continue
    const baseRole = participantRoleFor(matched, targetName || targetId, false, !hasExecutor)
    const role: ItemParticipantRole =
      handoff.role === 'validator' || baseRole === 'validator' ? 'validator' : baseRole
    if (role === 'executor') hasExecutor = true
    add(
      buildParticipant(
        matched,
        {
          botId: targetId,
          botName: targetName,
          folder,
          hostId,
          ...(cleanText(handoff.sessionId ?? handoff.chatId)
            ? { sessionId: cleanText(handoff.sessionId ?? handoff.chatId) }
            : {}),
          ...(cleanText(handoff.chatId ?? handoff.sessionId)
            ? { chatId: cleanText(handoff.chatId ?? handoff.sessionId) }
            : {}),
          ...(handoff.workerDispatchIds?.[0]
            ? { dispatchId: handoff.workerDispatchIds[0] }
            : {}),
          accentHex: cleanText(matched?.accentHex)
        },
        role,
        false
      )
    )
  }

  for (const identity of source.participants ?? []) {
    if (!identity) continue
    const id = cleanText(identity.id)
    const name = cleanText(identity.name) || id
    if (!id && !name) continue
    const folder = cleanText(identity.folder)
    const hostId = cleanText(identity.hostId)
    const matched =
      findBotByIdentity(bots, id, name) ??
      (name ? matchBotByExactToken(bots, name) : undefined) ??
      (id ? matchBotByExactToken(bots, id) : undefined)
    if (isOwnerIdentity(matched, name)) continue
    const baseRole = participantRoleFor(matched, name || id, false, !hasExecutor)
    const explicitRole = handoffRoleFor([
      id,
      name,
      folder,
      matched?.id,
      matched?.name,
      matched?.folder
    ])
    const role: ItemParticipantRole =
      explicitRole === 'validator' || baseRole === 'validator' ? 'validator' : baseRole
    if (role === 'executor') hasExecutor = true
    add(
      buildParticipant(
        matched,
        {
          botId: id,
          botName: name,
          folder,
          hostId,
          accentHex: cleanText(matched?.accentHex)
        },
        role,
        false
      )
    )
  }

  return participants
}

function finiteTimestamp(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function normKey(value: unknown): string {
  return cleanText(value).toLowerCase()
}

function sessionKeysForHandoff(handoff: ItemInsightHandoff | undefined): Array<string | undefined> {
  if (!handoff) return []
  return [handoff.sessionId, handoff.chatId, handoff.id, handoff.messageId, handoff.handoffMessageId]
}

function sessionKeysForSession(session: DelegatedSessionUsage): Array<string | undefined> {
  return [session.sessionId, session.chatId, session.messageId, session.handoffMessageId]
}

/**
 * Fonte efetiva de participantes do item: `usage.delegatedSessions` (cópia, sem mutar o item)
 * combinada com os handoffs frescos de `item-insights`. Handoffs que casam com uma sessão
 * existente completam apenas campos de destino ausentes (nunca sobrescrevem dados reais nem
 * inventam bots); handoffs sem sessão correspondente entram como sessão sintética real.
 */
export function synthesizeItemParticipantSource(
  item: TaskFlowItem,
  insightsHandoffs: readonly ItemInsightHandoff[],
  insightsParticipants: readonly ItemInsightBotIdentity[] = []
): ItemParticipantSource {
  const baseSessions: DelegatedSessionUsage[] = Array.isArray(item.usage?.delegatedSessions)
    ? item.usage.delegatedSessions.map((session) => ({ ...session }))
    : []
  const seen = new Set<string>()
  for (const session of baseSessions) {
    for (const key of sessionKeysForSession(session)) {
      const norm = normKey(key)
      if (norm) seen.add(norm)
    }
  }
  for (const handoff of insightsHandoffs) {
    const keys = sessionKeysForHandoff(handoff)
    const handoffKeyNorms = new Set(keys.map((key) => normKey(key)).filter(Boolean))
    const matched = baseSessions.find((session) =>
      sessionKeysForSession(session).some((key) => {
        const norm = normKey(key)
        return Boolean(norm) && handoffKeyNorms.has(norm)
      })
    )
    if (matched) {
      const targetBotId = cleanText(handoff.targetBotId ?? handoff.botId)
      if (!cleanText(matched.targetBotId) && targetBotId) matched.targetBotId = targetBotId
      const targetBotName = cleanText(handoff.targetBotName)
      if (!cleanText(matched.targetBotName) && targetBotName) matched.targetBotName = targetBotName
      const targetBotFolder = cleanText(handoff.targetBotFolder)
      if (!cleanText(matched.targetBotFolder) && targetBotFolder) {
        matched.targetBotFolder = targetBotFolder
      }
      const targetBotHostId = cleanText(handoff.targetBotHostId)
      if (!cleanText(matched.targetBotHostId) && targetBotHostId) {
        matched.targetBotHostId = targetBotHostId
      }
      if (!cleanText(matched.chatId) && cleanText(handoff.chatId)) matched.chatId = cleanText(handoff.chatId)
      if (!cleanText(matched.subject) && cleanText(handoff.subject)) matched.subject = cleanText(handoff.subject)
      if (matched.depth === undefined && typeof handoff.depth === 'number') matched.depth = handoff.depth
      if (matched.createdAtMs === undefined && finiteTimestamp(handoff.createdAtMs) !== undefined) {
        matched.createdAtMs = handoff.createdAtMs
      }
      if (
        (!Array.isArray(matched.workerDispatchIds) || matched.workerDispatchIds.length === 0) &&
        Array.isArray(handoff.workerDispatchIds) &&
        handoff.workerDispatchIds.length > 0
      ) {
        matched.workerDispatchIds = [...handoff.workerDispatchIds]
      }
      for (const key of keys) {
        const norm = normKey(key)
        if (norm) seen.add(norm)
      }
      continue
    }
    const already = keys.some((key) => {
      const norm = normKey(key)
      return Boolean(norm) && seen.has(norm)
    })
    if (already) continue
    const sessionId = cleanText(handoff.sessionId || handoff.chatId || handoff.id)
    const messageId = cleanText(handoff.messageId || handoff.handoffMessageId || handoff.id)
    if (!sessionId && !messageId) continue
    baseSessions.push({
      sessionId: sessionId || messageId,
      messageId: messageId || sessionId,
      ...(cleanText(handoff.chatId) ? { chatId: cleanText(handoff.chatId) } : {}),
      ...(cleanText(handoff.subject) ? { subject: cleanText(handoff.subject) } : {}),
      ...(typeof handoff.depth === 'number' ? { depth: handoff.depth } : {}),
      ...(finiteTimestamp(handoff.createdAtMs) !== undefined ? { createdAtMs: handoff.createdAtMs } : {}),
      ...(cleanText(handoff.targetBotId ?? handoff.botId)
        ? { targetBotId: cleanText(handoff.targetBotId ?? handoff.botId) }
        : {}),
      ...(cleanText(handoff.targetBotName) ? { targetBotName: cleanText(handoff.targetBotName) } : {}),
      ...(cleanText(handoff.targetBotFolder) ? { targetBotFolder: cleanText(handoff.targetBotFolder) } : {}),
      ...(cleanText(handoff.targetBotHostId)
        ? { targetBotHostId: cleanText(handoff.targetBotHostId) }
        : {}),
      ...(handoff.workerDispatchIds?.length ? { workerDispatchIds: handoff.workerDispatchIds } : {})
    })
    for (const key of keys) {
      const norm = normKey(key)
      if (norm) seen.add(norm)
    }
  }
  return {
    ownerBotId: item.ownerBotId,
    ownerBotName: item.ownerBotName,
    assigneeBotName: item.assigneeBotName ?? null,
    handoffTargetBotId: item.handoffTargetBotId ?? null,
    handoffTargetName: item.handoffTargetName ?? null,
    chatId: item.chatId ?? null,
    usage: {
      delegatedSessions: baseSessions,
      dispatches: item.usage?.dispatches
    },
    timelineNodes: item.timelineNodes ?? null,
    ...(insightsHandoffs.length > 0 ? { handoffs: insightsHandoffs } : {}),
    ...(insightsParticipants.length > 0 ? { participants: insightsParticipants } : {})
  }
}

export interface DelegatedSessionBotOwner {
  botId?: string
  botName?: string
  folder?: string
  hostId?: string
  accentHex?: string
}

/** Normaliza `sessionId` para busca em `sessionBots` (minúsculo, sem prefixo `orca_session_id:`). */
export function normalizeSessionBotKey(value: string | null | undefined): string {
  return cleanText(value).replace(/^(?:orca_session_id:)+/i, '').trim().toLowerCase()
}

/** Resolve o dono real de uma sessão no mapa `sessionBots`, tentando a chave direta e normalizada. */
export function resolveDelegatedSessionBotOwner(
  sessionBots: Readonly<Record<string, DelegatedSessionBotOwner>> | null | undefined,
  sessionId: string | null | undefined
): DelegatedSessionBotOwner | undefined {
  if (!sessionBots) return undefined
  const raw = cleanText(sessionId).toLowerCase()
  const normalized = normalizeSessionBotKey(sessionId)
  const direct = (raw ? sessionBots[raw] : undefined) ?? (normalized ? sessionBots[normalized] : undefined)
  if (direct) return direct
  if (!normalized) return undefined
  for (const [key, value] of Object.entries(sessionBots)) {
    if (normalizeSessionBotKey(key) === normalized) return value
  }
  return undefined
}

/**
 * Completa `targetBotId`/`targetBotName`/pasta/host de `usage.delegatedSessions` usando
 * somente o mapa real de sessões (sem criar vínculos fictícios). Campos já preenchidos
 * são preservados.
 */
export function applySessionBotOwnersToDelegatedSessions(
  items: readonly { usage?: Pick<ItemUsage, 'delegatedSessions'> | null }[],
  sessionBots: Readonly<Record<string, DelegatedSessionBotOwner>> | null | undefined,
  bots: readonly BotIdentityLike[] | null | undefined
): void {
  if (!sessionBots) return
  for (const item of items) {
    const sessions = Array.isArray(item.usage?.delegatedSessions)
      ? item.usage.delegatedSessions
      : []
    for (const session of sessions) {
      if (cleanText(session.targetBotId) && cleanText(session.targetBotName)) continue
      const owner =
        resolveDelegatedSessionBotOwner(sessionBots, session.sessionId) ??
        resolveDelegatedSessionBotOwner(sessionBots, session.chatId) ??
        resolveDelegatedSessionBotOwner(sessionBots, session.messageId)
      const matched =
        (owner ? findBotByIdentity(bots, owner.botId, owner.botName) : undefined) ??
        findBotByIdentity(
          bots,
          cleanText(session.targetBotId) || cleanText(session.botId),
          cleanText(session.targetBotName)
        )
      const targetBotId =
        cleanText(owner?.botId) ||
        cleanText(matched?.id) ||
        cleanText(session.targetBotId) ||
        cleanText(session.botId)
      const targetBotName =
        cleanText(owner?.botName) ||
        cleanText(matched?.name) ||
        cleanText(session.targetBotName) ||
        targetBotId
      if (!targetBotId && !targetBotName) continue
      if (!cleanText(session.targetBotId) && targetBotId) {
        session.targetBotId = targetBotId
        if (!cleanText(session.botId)) session.botId = targetBotId
      }
      if (!cleanText(session.targetBotName) && targetBotName) {
        session.targetBotName = targetBotName
      }
      const folder = cleanText(owner?.folder) || cleanText(matched?.folder)
      if (!cleanText(session.targetBotFolder) && folder) session.targetBotFolder = folder
      const hostId = cleanText(owner?.hostId) || cleanText(matched?.hostId)
      if (!cleanText(session.targetBotHostId) && hostId) session.targetBotHostId = hostId
    }
  }
}
