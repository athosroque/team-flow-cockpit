// Resolução determinística de dono/executor do item e do bot destino de handoffs
// contra os bots existentes: somente igualdade exata normalizada (id/nome/pasta de bot),
// nunca inferência por pasta de repositório ou horário.
import type {
  AvatarSource,
  BotSessionRef,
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
    buildParticipant(ownerBot, { botId: ownerId, botName: ownerName }, 'owner', false)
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
    const role = participantRoleFor(matched, targetName || targetBotId, false, !hasExecutor)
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
    const role = participantRoleFor(matched, targetName || targetId, false, !hasExecutor)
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

  return participants
}
