// Resolve o bot remetente de um chat a partir do titulo `<Nome do bot>: <assunto>`
// (ou metadados de remetente do snapshot), sempre contra os bots reais do snapshot,
// sem listas fixas de nomes/ids e sem falsos positivos por substring.
import type { AvatarSource } from '../types'
import { deterministicAccentFor, mascotAssetFor } from './bot-registry'

export type ChatOriginLocale = 'pt-BR' | 'en'

export interface ChatOriginBotLike {
  id?: string | null
  name?: string | null
  folder?: string | null
  avatar?: AvatarSource | null
  accentHex?: string | null
  avatarDataUrl?: string | null
}

export interface ChatOriginSource {
  title?: string | null
  senderBotId?: string | null
  senderBotName?: string | null
  senderName?: string | null
  fromBotId?: string | null
  fromBotName?: string | null
  originBotId?: string | null
  originBotName?: string | null
}

export interface ChatOriginSender {
  id: string
  name: string
  avatarSrc: string
  accentHex: string
}

export interface ChatOriginResult {
  matched: boolean
  sender?: ChatOriginSender
  subject: string
  sentByLabel: string
}

export const CHAT_ORIGIN_FALLBACK_SUBJECT = 'Chat sem título'

export function normalizeChatOriginText(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function botTokens(bot: ChatOriginBotLike): string[] {
  return [bot.name, bot.folder, bot.id].map((value) => normalizeChatOriginText(value)).filter(Boolean)
}

function findBotByToken(
  bots: readonly ChatOriginBotLike[],
  token: string
): ChatOriginBotLike | undefined {
  const normalized = normalizeChatOriginText(token)
  if (!normalized) return undefined
  const matches = bots.filter((bot) => botTokens(bot).includes(normalized))
  if (matches.length === 0) return undefined
  return matches
    .slice()
    .sort((a, b) => cleanText(a.id).localeCompare(cleanText(b.id)))[0]
}

function findBotById(
  bots: readonly ChatOriginBotLike[],
  botId: string
): ChatOriginBotLike | undefined {
  const normalized = normalizeChatOriginText(botId)
  if (!normalized) return undefined
  return bots.find((bot) => normalizeChatOriginText(bot.id) === normalized)
}

function resolveSender(bot: ChatOriginBotLike): ChatOriginSender {
  const id = cleanText(bot.id)
  const name = cleanText(bot.name) || cleanText(bot.folder) || id
  const key = id || name
  const avatarSrc =
    cleanText(bot.avatar?.src) || cleanText(bot.avatarDataUrl) || mascotAssetFor(key || 'bot')
  const accentHex = cleanText(bot.accentHex) || deterministicAccentFor(key || 'bot')
  return { id, name, avatarSrc, accentHex }
}

function metadataBot(
  chat: ChatOriginSource,
  bots: readonly ChatOriginBotLike[]
): ChatOriginBotLike | undefined {
  const botId =
    cleanText(chat.senderBotId) || cleanText(chat.fromBotId) || cleanText(chat.originBotId)
  if (botId) {
    const byId = findBotById(bots, botId)
    if (byId) return byId
  }
  const botName =
    cleanText(chat.senderBotName) ||
    cleanText(chat.senderName) ||
    cleanText(chat.fromBotName) ||
    cleanText(chat.originBotName)
  return botName ? findBotByToken(bots, botName) : undefined
}

/** `true` quando o prefixo antes de `:` casa exatamente (normalizado) com algum token do bot. */
function prefixMatchesBot(bot: ChatOriginBotLike, prefix: string): boolean {
  const normalized = normalizeChatOriginText(prefix)
  return Boolean(normalized) && botTokens(bot).includes(normalized)
}

export function resolveChatOrigin(
  chat: ChatOriginSource | null | undefined,
  bots: readonly ChatOriginBotLike[] | null | undefined,
  locale: ChatOriginLocale = 'pt-BR'
): ChatOriginResult {
  const rawTitle = cleanText(chat?.title)
  const list = bots ?? []
  const colon = rawTitle.indexOf(':')
  const prefix = colon > 0 ? rawTitle.slice(0, colon).trim() : ''
  const rest = colon > 0 ? rawTitle.slice(colon + 1).trim() : ''
  const validPrefix = prefix.length > 0 && !/[\r\n]/.test(prefix)
  const senderBot =
    metadataBot(chat ?? {}, list) ?? (validPrefix ? findBotByToken(list, prefix) : undefined)
  if (!senderBot) {
    return {
      matched: false,
      subject: rawTitle || CHAT_ORIGIN_FALLBACK_SUBJECT,
      sentByLabel: ''
    }
  }
  const subject = (validPrefix && prefixMatchesBot(senderBot, prefix) ? rest : rawTitle) ||
    CHAT_ORIGIN_FALLBACK_SUBJECT
  const sender = resolveSender(senderBot)
  return {
    matched: true,
    sender,
    subject,
    sentByLabel: locale === 'en' ? `Sent by ${sender.name}` : `Passado por ${sender.name}`
  }
}
