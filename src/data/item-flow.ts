// Resolução determinística de dono/executor do item e do bot destino de handoffs
// contra os bots existentes: somente igualdade exata normalizada (id/nome/pasta de bot),
// nunca inferência por pasta de repositório ou horário.
import type { AvatarSource, TaskFlowItem } from '../types'
import { normalizeChatOriginText } from './chat-origin'

export interface BotIdentityLike {
  id?: string | null
  name?: string | null
  folder?: string | null
  hostId?: string | null
  avatar?: AvatarSource | null
  accentHex?: string | null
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
