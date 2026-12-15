export interface ParsedAgentMail {
  senderName: string
  /** Id do bot remetente (`bot:<uuid>`) quando o cabeçalho intra-host traz o vínculo. */
  senderBotId?: string
  mailType: string
  subject: string
  fullPrompt: string
}

export interface AgentMailBotCandidate {
  id?: string
  name?: string
  folder?: string
}

const MAIL_TYPE_RE = /^[a-z][a-z0-9_-]*$/i
const INTERNAL_SENDER_GROUP_RE = /^(?:bot|orca_session_id)\s*:/i
const SENDER_BOT_ID_GROUP_RE = /^bot\s*:\s*([0-9a-z][0-9a-z-]{7,})$/i
const SENDER_FALLBACK_NAME = 'Agente Orca'
const HAS_LETTER_OR_DIGIT_RE = /[\p{L}\p{N}]/u

interface HeaderParenGroup {
  inner: string
  index: number
  length: number
}

function cleanSessionMetadata(value: string): string {
  return value.replace(/\bORCA_SESSION_ID:\s*[^\s─()]+/gi, ' ')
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

function resolveSenderName(before: string, section: string): string {
  const beforeName = sanitizeSender(before)
  if (beforeName) return beforeName
  const sectionName = sanitizeSender(section.replace(/\([^()]*\)/g, ' '))
  if (sectionName) return sectionName
  if (/\bORCA_SESSION_ID\b/i.test(section)) return SENDER_FALLBACK_NAME
  return ''
}

function splitSender(section: string): {
  senderName: string
  senderBotId?: string
  mailType: string
  afterType: string
} {
  const groups = headerParenGroups(section)
  const senderBotId = findSenderBotId(groups)
  const found = findMailType(section)
  if (!found) {
    return { senderName: resolveSenderName(section, section), senderBotId, mailType: '', afterType: '' }
  }
  const before = section.slice(0, found.index)
  const afterType = section.slice(found.index + found.length)
  return {
    senderName: resolveSenderName(before, section),
    senderBotId,
    mailType: found.inner.toLowerCase(),
    afterType
  }
}

function isMailPrefixAllowed(prefix: string): boolean {
  const leftover = prefix
    .replace(/^\uFEFF/, '')
    .replace(/\bORCA_SESSION_ID:\s*[^\s─]+/gi, ' ')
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

  return {
    senderName: senderInfo.senderName,
    senderBotId: senderInfo.senderBotId,
    mailType: senderInfo.mailType,
    subject,
    fullPrompt: text
  }
}

export function parseAgentMail(prompt: string | null | undefined): ParsedAgentMail | null {
  if (typeof prompt !== 'string' || !prompt.trim()) return null
  const text = prompt.replace(/\r\n?/g, '\n')
  const fromPattern = /\bFrom:\s*/gi
  const scanLimit = 1500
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

export function findAgentMailSenderBot<T extends AgentMailBotCandidate>(
  senderName: string,
  bots: readonly T[] | null | undefined,
  senderBotId?: string | null
): T | undefined {
  if (!bots || bots.length === 0) return undefined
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
