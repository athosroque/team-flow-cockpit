import type { AvatarSource } from '../types'
import { SESSION_UUID_SOURCE, extractOrcaSessionId, normalizeOrcaSessionId } from './orca-session'

export type AgentMailSenderKind = 'owner-item' | 'worker' | 'bot' | 'session' | 'unknown'

export interface ParsedAgentMail {
  senderName: string
  /** `owner-item` para notificações `ORCA:ITEMS`; `worker` para retornos `STRUCTWORKER_<uuid>`; `bot`/`session`/`unknown` para os demais. */
  senderKind: AgentMailSenderKind
  /** Id do bot remetente (`bot:<uuid>`) quando o cabeçalho intra-host traz o vínculo. */
  senderBotId?: string
  /** SessionId do Orca (UUID lowercase sem prefixo) quando o remetente é `ORCA_SESSION_ID:<uuid>`. */
  senderSessionId?: string
  /** Id do worker remetente (UUID lowercase sem prefixo) quando o remetente é `STRUCTWORKER_<uuid>`. */
  senderWorkerId?: string
  mailType: string
  /** Número do item citado em notificações `ORCA:ITEMS` (`item 43`). */
  itemNumber?: number
  subject: string
  fullPrompt: string
}

export interface AgentMailBotCandidate {
  id?: string
  name?: string
  folder?: string
  avatar?: AvatarSource
  accentHex?: string
}

/** Entrada do mapa `sessionId -> bot` gravado no snapshot (`snapshot.sessionBots`). */
export interface AgentMailSessionBot {
  botId?: string
  botName?: string
  avatar?: AvatarSource
  accentHex?: string
}

/** Identidade resolvida do remetente para o bloco Pedido (nome + avatar reais do bot). */
export interface AgentMailSenderTarget {
  botId?: string
  name: string
  avatar?: AvatarSource
  accentHex?: string
}

/** Worker conhecido no snapshot que pode ter originado um retorno `STRUCTWORKER_<uuid>`. */
export interface AgentMailWorkerCandidate {
  dispatchId?: string
  taskTitle?: string | null
  title?: string | null
  agent?: string | null
  terminal?: string | null
  handle?: string | null
}

/** Rótulo amigável resolvido para o remetente worker (nunca o handle técnico bruto). */
export interface AgentMailWorkerTarget {
  workerId?: string
  name: string
  taskTitle?: string
  agent?: string
  dispatchId?: string
}

const MAIL_TYPE_RE = /^[a-z][a-z0-9_-]*$/i
const INTERNAL_SENDER_GROUP_RE = /^(?:bot|orca_session_id)\s*:/i
const WORKER_SENDER_GROUP_RE = /^structworker[_:-]/i
const WORKER_SENDER_MENTION_RE = /structworker[_:-]/i
const STRUCT_WORKER_ID_RE = new RegExp(
  `\\bstructworker[_:-](${SESSION_UUID_SOURCE})\\b`,
  'i'
)
const STRUCT_WORKER_TOKEN_RE = /\bstructworker[_:-][0-9a-z-]+\b/gi
const PLAIN_UUID_RE = new RegExp(`^${SESSION_UUID_SOURCE}$`, 'i')
const SENDER_BOT_ID_GROUP_RE = /^bot\s*:\s*([0-9a-z][0-9a-z-]{7,})$/i
const ORCA_ITEMS_SENDER_RE = /^orca:items(?::|$)/i
const SENDER_FALLBACK_NAME = 'Agente Orca'
const SENDER_WORKER_FALLBACK_NAME = 'Worker'
const HAS_LETTER_OR_DIGIT_RE = /[\p{L}\p{N}]/u

interface HeaderParenGroup {
  inner: string
  index: number
  length: number
}

function cleanSessionMetadata(value: string): string {
  return value
    .replace(/\bORCA_SESSION_ID:\s*[^\s─()]+/gi, ' ')
    .replace(STRUCT_WORKER_TOKEN_RE, ' ')
}

function stripDashes(value: string): string {
  return value.replace(/─+/g, ' ')
}

function collapse(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function cleanHeaderText(value: string): string {
  return collapse(stripDashes(cleanSessionMetadata(value)))
}

function cleanSubject(value: string): string {
  return cleanHeaderText(value)
    .replace(/\s+ORCA:ITEMS\s*$/i, '')
    .trim()
}

function cleanSender(value: string): string {
  let cleaned = cleanHeaderText(value)
  cleaned = cleaned.replace(/\[[^\]]*\]/g, ' ')
  cleaned = cleaned.replace(/\([^()]*\)/g, ' ')
  cleaned = cleaned.replace(/[()]/g, ' ')
  cleaned = cleaned.replace(/\s*\[?\s*on\s+.*$/i, ' ')
  cleaned = cleaned.replace(/^[\s\-–—─:;,._/\\]+/, '').replace(/[\s\-–—─:;,._/\\]+$/, '')
  return collapse(cleaned)
}

/** Nome de exibição nunca pode ser só pontuação/parêntese: exige ao menos uma letra ou dígito. */
function sanitizeSender(value: string): string {
  const cleaned = cleanSender(value)
  return HAS_LETTER_OR_DIGIT_RE.test(cleaned) ? cleaned : ''
}

function headerParenGroups(section: string): HeaderParenGroup[] {
  const groups: HeaderParenGroup[] = []
  for (const match of section.matchAll(/\(([^()]*)\)/g)) {
    groups.push({ inner: match[1].trim(), index: match.index ?? 0, length: match[0].length })
  }
  return groups
}

function findMailType(section: string): HeaderParenGroup | null {
  let found: HeaderParenGroup | null = null
  for (const group of headerParenGroups(section)) {
    if (!MAIL_TYPE_RE.test(group.inner)) continue
    if (INTERNAL_SENDER_GROUP_RE.test(group.inner)) continue
    if (WORKER_SENDER_GROUP_RE.test(group.inner)) continue
    found = group
  }
  return found
}

function findSenderBotId(groups: readonly HeaderParenGroup[]): string | undefined {
  for (const group of groups) {
    const match = SENDER_BOT_ID_GROUP_RE.exec(group.inner)
    if (match) return match[1]
  }
  return undefined
}

function isOrcaItemsSender(senderName: string): boolean {
  return ORCA_ITEMS_SENDER_RE.test(senderName.trim())
}

function classifySenderKind(
  senderName: string,
  senderBotId: string | undefined,
  senderSessionId: string | undefined,
  senderWorkerId: string | undefined,
  isOwnerItem: boolean
): AgentMailSenderKind {
  if (isOwnerItem) return 'owner-item'
  if (senderWorkerId) return 'worker'
  if (senderBotId) return 'bot'
  if (senderSessionId) return 'session'
  if (
    senderName &&
    senderName !== SENDER_FALLBACK_NAME &&
    senderName !== SENDER_WORKER_FALLBACK_NAME
  ) {
    return 'bot'
  }
  return 'unknown'
}

function extractItemNumber(value: string): number | undefined {
  const itemMatch = /\bitem\s+#?(\d+)\b/i.exec(value)
  if (itemMatch) return Number(itemMatch[1])
  const hashMatch = /#(\d+)\b/.exec(value)
  return hashMatch ? Number(hashMatch[1]) : undefined
}

function extractOwnerComment(text: string): string {
  for (const match of text.matchAll(/<<<\s*([\s\S]*?)\s*>>>/g)) {
    const comment = collapse(match[1])
    if (comment) return comment
  }
  return ''
}

function translateOwnerItemSubject(value: string, itemNumber?: number): string {
  const clean = collapse(value)
  if (!clean) return ''
  const suffix = itemNumber != null ? ` #${itemNumber}` : ''
  if (/\bcommented\b/i.test(clean)) return `Comentário no item${suffix}`
  if (/\bcreated\b/i.test(clean)) return `Novo item${suffix}`
  if (/\bupdated\b/i.test(clean)) return `Atualização no item${suffix}`
  return ''
}

function resolveSenderName(
  before: string,
  section: string,
  senderWorkerId?: string
): string {
  const beforeName = sanitizeSender(before)
  if (beforeName) return beforeName
  if (senderWorkerId || WORKER_SENDER_MENTION_RE.test(section)) {
    return SENDER_WORKER_FALLBACK_NAME
  }
  const sectionName = sanitizeSender(section.replace(/\([^()]*\)/g, ' '))
  if (sectionName) return sectionName
  if (/\bORCA_SESSION_ID\b/i.test(section)) return SENDER_FALLBACK_NAME
  return ''
}

function findSenderSessionId(groups: readonly HeaderParenGroup[], section: string): string | undefined {
  const primary = extractOrcaSessionId(section)
  if (primary) return primary
  for (const group of groups) {
    const id = extractOrcaSessionId(group.inner)
    if (id) return id
  }
  return undefined
}

function extractStructWorkerId(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') return undefined
  const match = STRUCT_WORKER_ID_RE.exec(value)
  return match ? match[1].toLowerCase() : undefined
}

function normalizeStructWorkerId(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') return undefined
  const found = extractStructWorkerId(value)
  if (found) return found
  const trimmed = value.trim()
  return PLAIN_UUID_RE.test(trimmed) ? trimmed.toLowerCase() : undefined
}

/** `true` quando o texto parece um handle técnico de worker (`STRUCTWORKER_<uuid>`). */
export function isStructWorkerHandle(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false
  return Boolean(extractStructWorkerId(value)) || /^structworker[_:-]/i.test(value.trim())
}

function findSenderWorkerId(
  groups: readonly HeaderParenGroup[],
  section: string
): string | undefined {
  const primary = extractStructWorkerId(section)
  if (primary) return primary
  for (const group of groups) {
    const id = extractStructWorkerId(group.inner)
    if (id) return id
  }
  return undefined
}

function splitSender(section: string): {
  senderName: string
  senderBotId?: string
  senderSessionId?: string
  senderWorkerId?: string
  mailType: string
  afterType: string
} {
  const groups = headerParenGroups(section)
  const senderBotId = findSenderBotId(groups)
  const senderSessionId = findSenderSessionId(groups, section)
  const senderWorkerId = findSenderWorkerId(groups, section)
  const found = findMailType(section)
  if (!found) {
    return {
      senderName: resolveSenderName(section, section, senderWorkerId),
      senderBotId,
      senderSessionId,
      senderWorkerId,
      mailType: '',
      afterType: ''
    }
  }
  const before = section.slice(0, found.index)
  const afterType = section.slice(found.index + found.length)
  return {
    senderName: resolveSenderName(before, section, senderWorkerId),
    senderBotId,
    senderSessionId,
    senderWorkerId,
    mailType: found.inner.toLowerCase(),
    afterType
  }
}

function isMailPrefixAllowed(prefix: string): boolean {
  const leftover = prefix
    .replace(/^\uFEFF/, '')
    .replace(/\bORCA_SESSION_ID:\s*[^\s─]+/gi, ' ')
    .replace(STRUCT_WORKER_TOKEN_RE, ' ')
    .replace(/\bORCA:ITEMS(?::[^\s─]*)?/gi, ' ')
    .replace(/[─\-:|[\]()\s,;]/g, '')
  return leftover.length === 0
}

function nextUsefulLine(lines: string[]): string {
  for (const line of lines) {
    const cleaned = cleanSubject(line)
    if (cleaned) return cleaned
  }
  return ''
}

function parseFromAt(text: string, fromStart: number, afterFromStart: number): ParsedAgentMail | null {
  const lineStart = text.lastIndexOf('\n', Math.max(0, fromStart - 1)) + 1
  const lineEndRaw = text.indexOf('\n', afterFromStart)
  const lineEnd = lineEndRaw === -1 ? text.length : lineEndRaw
  const headerLine = text.slice(lineStart, lineEnd)
  const afterFrom = text.slice(afterFromStart, lineEnd)
  const inlineSubject = /\bSubject:\s*/i.exec(afterFrom)
  const fromSection = inlineSubject ? afterFrom.slice(0, inlineSubject.index) : afterFrom
  const senderInfo = splitSender(fromSection)
  const restLines = lineEnd < text.length ? text.slice(lineEnd + 1).split('\n') : []

  let hasSubjectLabel = Boolean(inlineSubject)
  let explicitSubject = ''
  if (inlineSubject) {
    explicitSubject = afterFrom.slice(inlineSubject.index + inlineSubject[0].length)
  } else {
    for (let index = 0; index < Math.min(restLines.length, 6); index++) {
      const line = restLines[index]
      const match = /\bSubject:\s*/i.exec(line)
      if (!match) continue
      hasSubjectLabel = true
      const inline = line.slice(match.index + match[0].length)
      explicitSubject = inline.trim() ? inline : nextUsefulLine(restLines.slice(index + 1))
      break
    }
  }

  const hasDashFraming = /─/.test(headerLine)
  const isMail = Boolean(
    (senderInfo.mailType && (hasDashFraming || hasSubjectLabel)) ||
      (hasDashFraming && hasSubjectLabel && senderInfo.senderName)
  )
  if (!isMail || !senderInfo.senderName) return null

  let subject = cleanSubject(explicitSubject)
  if (!subject && hasSubjectLabel && inlineSubject) {
    subject = nextUsefulLine(restLines)
  }
  if (!subject && !hasSubjectLabel) {
    subject = cleanSubject(senderInfo.afterType) || nextUsefulLine(restLines)
  }
  if (!subject) subject = nextUsefulLine(restLines)

  const isOwnerItem = isOrcaItemsSender(senderInfo.senderName)
  const itemNumber = isOwnerItem ? extractItemNumber(text) : undefined
  if (isOwnerItem) {
    const ownerComment = extractOwnerComment(text)
    if (ownerComment) {
      subject = itemNumber != null ? `#${itemNumber}: ${ownerComment}` : ownerComment
    } else {
      const translated =
        translateOwnerItemSubject(subject, itemNumber) ||
        translateOwnerItemSubject(senderInfo.afterType, itemNumber)
      if (translated) subject = translated
    }
  }

  return {
    senderName: senderInfo.senderName,
    senderKind: classifySenderKind(
      senderInfo.senderName,
      senderInfo.senderBotId,
      senderInfo.senderSessionId,
      senderInfo.senderWorkerId,
      isOwnerItem
    ),
    senderBotId: senderInfo.senderBotId,
    senderSessionId: senderInfo.senderSessionId,
    senderWorkerId: senderInfo.senderWorkerId,
    mailType: isOwnerItem ? 'item' : senderInfo.mailType,
    ...(itemNumber != null ? { itemNumber } : {}),
    subject,
    fullPrompt: text
  }
}

export function parseAgentMail(prompt: string | null | undefined): ParsedAgentMail | null {
  if (typeof prompt !== 'string' || !prompt.trim()) return null
  const text = prompt.replace(/\r\n?/g, '\n')
  const fromPattern = /\bFrom:[ \t]*/gi
  const scanLimit = 4000
  let match: RegExpExecArray | null = null
  while ((match = fromPattern.exec(text)) !== null) {
    if (match.index > scanLimit) break
    if (!isMailPrefixAllowed(text.slice(0, match.index))) continue
    const parsed = parseFromAt(text, match.index, match.index + match[0].length)
    if (parsed) return { ...parsed, fullPrompt: prompt }
  }
  return null
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function slugText(value: string): string {
  return normalizeText(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Resolve o bot dono da sessão no mapa do snapshot e devolve nome + avatar reais. */
export function resolveAgentMailSenderSession(
  senderSessionId: string | null | undefined,
  sessionBots: Readonly<Record<string, AgentMailSessionBot>> | null | undefined,
  bots?: readonly AgentMailBotCandidate[] | null
): AgentMailSenderTarget | undefined {
  const sessionId = normalizeOrcaSessionId(senderSessionId)
  if (!sessionId || !sessionBots) return undefined
  const entry = sessionBots[sessionId]
  if (!entry) return undefined
  const targetId = (entry.botId ?? '').trim().toLowerCase()
  const targetName = (entry.botName ?? '').trim().toLowerCase()
  const matched = targetId
    ? bots?.find((bot) => (bot.id ?? '').trim().toLowerCase() === targetId)
    : targetName
      ? bots?.find(
          (bot) =>
            (bot.name ?? '').trim().toLowerCase() === targetName ||
            (bot.folder ?? '').trim().toLowerCase() === targetName
        )
      : undefined
  const name = (matched?.name ?? entry.botName ?? '').trim()
  if (!name) return undefined
  const botId = matched?.id ?? entry.botId
  const avatar = matched?.avatar ?? entry.avatar
  const accentHex = matched?.accentHex ?? entry.accentHex
  return {
    ...(botId ? { botId } : {}),
    name,
    ...(avatar ? { avatar } : {}),
    ...(accentHex ? { accentHex } : {})
  }
}

function workerAgentLabel(agent?: string | null): string {
  const value = (agent ?? '').trim().toLowerCase()
  if (!value || value === 'other' || value === 'motor') return ''
  if (value === 'opencode' || value.startsWith('opencode')) return 'OpenCode'
  if (value === 'antigravity' || value.startsWith('antigravity')) return 'Antigravity'
  if (value === 'gemini' || value.startsWith('gemini/') || value.startsWith('gemini-')) {
    return 'Gemini'
  }
  if (value.startsWith('claude') || value.startsWith('openclaude') || value.startsWith('anthropic')) {
    return 'Claude'
  }
  if (value.startsWith('codex')) return 'Codex'
  if (value.startsWith('copilot')) return 'Copilot'
  if (value.startsWith('cursor')) return 'Cursor'
  const base = value.split('/')[0] || value
  return base.charAt(0).toUpperCase() + base.slice(1)
}

/** Resolve um retorno `STRUCTWORKER_<uuid>` para o rótulo amigável do worker conhecido no snapshot. */
export function resolveAgentMailSenderWorker(
  senderWorkerId: string | null | undefined,
  workers: readonly AgentMailWorkerCandidate[] | null | undefined
): AgentMailWorkerTarget | undefined {
  const workerId = normalizeStructWorkerId(senderWorkerId)
  if (!workerId || !workers || workers.length === 0) return undefined
  for (const worker of workers) {
    if (!worker) continue
    const matches = [worker.handle, worker.terminal].some(
      (value) => extractStructWorkerId(value) === workerId
    )
    if (!matches) continue
    const taskTitle = collapse(worker.taskTitle ?? worker.title ?? '')
    const agentLabel = workerAgentLabel(worker.agent)
    const name = taskTitle || (agentLabel ? `Worker · ${agentLabel}` : SENDER_WORKER_FALLBACK_NAME)
    const agent = (worker.agent ?? '').trim()
    const dispatchId = (worker.dispatchId ?? '').trim()
    return {
      workerId,
      name,
      ...(taskTitle ? { taskTitle } : {}),
      ...(agent ? { agent } : {}),
      ...(dispatchId ? { dispatchId } : {})
    }
  }
  return undefined
}

export function findAgentMailSenderBot<T extends AgentMailBotCandidate>(
  senderName: string,
  bots: readonly T[] | null | undefined,
  senderBotId?: string | null,
  senderSessionId?: string | null,
  sessionBots?: Readonly<Record<string, AgentMailSessionBot>> | null
): T | undefined {
  if (!bots || bots.length === 0) return undefined
  const sessionId = normalizeOrcaSessionId(senderSessionId)
  if (sessionId && sessionBots) {
    const entry = sessionBots[sessionId]
    if (entry) {
      const targetId = (entry.botId ?? '').trim().toLowerCase()
      if (targetId) {
        const bySessionId = bots.find((bot) => (bot.id ?? '').trim().toLowerCase() === targetId)
        if (bySessionId) return bySessionId
      }
      const targetName = (entry.botName ?? '').trim().toLowerCase()
      if (targetName) {
        const bySessionName = bots.find(
          (bot) =>
            (bot.name ?? '').trim().toLowerCase() === targetName ||
            (bot.folder ?? '').trim().toLowerCase() === targetName
        )
        if (bySessionName) return bySessionName
      }
    }
  }
  const botId = (senderBotId ?? '').trim().toLowerCase()
  if (botId) {
    const byId = bots.find((bot) => (bot.id ?? '').trim().toLowerCase() === botId)
    if (byId) return byId
  }
  const clean = (senderName ?? '').trim()
  if (!clean) return undefined
  const senderNorm = normalizeText(clean)
  const senderSlug = slugText(clean)
  let best: { bot: T; score: number } | undefined
  for (const bot of bots) {
    const name = (bot.name ?? '').trim()
    const folder = (bot.folder ?? '').trim()
    let score = 0
    if (name && normalizeText(name) === senderNorm) score = Math.max(score, 3)
    if (folder && normalizeText(folder) === senderNorm) score = Math.max(score, 3)
    if (name && senderSlug && slugText(name) === senderSlug) score = Math.max(score, 2)
    if (folder && senderSlug && slugText(folder) === senderSlug) score = Math.max(score, 2)
    if (score > 0 && (!best || score > best.score)) best = { bot, score }
    if (score === 3) break
  }
  return best?.bot
}
