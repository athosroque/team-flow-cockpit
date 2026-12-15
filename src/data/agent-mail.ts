export interface ParsedAgentMail {
  senderName: string
  mailType: string
  subject: string
  fullPrompt: string
}

export interface AgentMailBotCandidate {
  name?: string
  folder?: string
}

const MAIL_TYPE_RE = /^[a-z][a-z0-9_-]*$/i

function cleanSessionMetadata(value: string): string {
  return value.replace(/\bORCA_SESSION_ID:\s*[^\s─]+/gi, ' ')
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
  cleaned = cleaned.replace(/\([^()]*\)/g, ' ')
  cleaned = cleaned.replace(/\s*\[?\s*on\s+.*$/i, ' ')
  return collapse(cleaned)
}

function findMailType(section: string): { type: string; index: number; length: number } | null {
  let found: { type: string; index: number; length: number } | null = null
  for (const match of section.matchAll(/\(([^()]*)\)/g)) {
    const inner = match[1].trim()
    if (!MAIL_TYPE_RE.test(inner)) continue
    found = {
      type: inner.toLowerCase(),
      index: match.index ?? 0,
      length: match[0].length
    }
  }
  return found
}

function splitSender(section: string): { senderName: string; mailType: string; afterType: string } {
  const found = findMailType(section)
  if (!found) {
    return { senderName: cleanSender(section), mailType: '', afterType: '' }
  }
  const before = section.slice(0, found.index)
  const afterType = section.slice(found.index + found.length)
  const senderName = cleanSender(before) || cleanSender(section.replace(/\([^()]*\)\s*$/, ''))
  return { senderName, mailType: found.type, afterType }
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
  bots: readonly T[] | null | undefined
): T | undefined {
  const clean = (senderName ?? '').trim()
  if (!clean || !bots || bots.length === 0) return undefined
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
