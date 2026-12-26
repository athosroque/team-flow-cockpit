import { parseAgentMail, type ParsedAgentMail } from './agent-mail'

const ENVELOPE_START_RE = /^\s*[─—–]{2,}\s*From\s*:/i
const SKIP_MAIL_TYPES = new Set(['status', 'worker_done', 'worker_return', 'reply', 'return'])
const REAL_INPUT_MAIL_TYPES = new Set(['handoff', 'question', 'escalation'])

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, '\n')
}

function findBracketEnd(text: string, start: number): number {
  let depth = 0
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (char === '[') depth += 1
    else if (char === ']') {
      depth -= 1
      if (depth <= 0) return index + 1
    }
  }
  return text.length
}

function stripOrcaInjectedBlocks(text: string): string {
  let result = ''
  let cursor = 0
  while (cursor < text.length) {
    const start = text.toLowerCase().indexOf('[orca:', cursor)
    if (start < 0) {
      result += text.slice(cursor)
      break
    }
    result += text.slice(cursor, start)
    cursor = findBracketEnd(text, start)
    let next = cursor
    while (next < text.length && /\s/.test(text[next])) next += 1
    if (text.startsWith('<<<', next)) {
      const close = text.indexOf('>>>', next + 3)
      cursor = close >= 0 ? close + 3 : text.length
    } else {
      cursor = next
    }
  }
  return result
}

function stripWrappers(text: string): string {
  return text
    .replace(/<\/?USER_REQUEST>/gi, '\n')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '\n')
}

function stripTechnicalMarkers(text: string): string {
  let result = ''
  let cursor = 0
  while (cursor < text.length) {
    const rest = text.slice(cursor)
    const match = /\[(?:Payload\s*:|Reply\s*:|Agent mail\b)/i.exec(rest)
    if (!match) {
      result += rest
      break
    }
    const start = cursor + match.index
    result += text.slice(cursor, start)
    cursor = findBracketEnd(text, start)
  }
  return result
}

function collapse(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function cleanEnvelopeValue(value: string): string {
  return collapse(
    stripTechnicalMarkers(value)
      .replace(/[─]+/g, ' ')
      .replace(/\bORCA_SESSION_ID:\s*\S+/gi, ' ')
      .replace(/\(?\borca_session_id\s*:\s*[^)\s]+\s*\)?/gi, ' ')
      .replace(/\bSTRUCTWORKER_[0-9a-f-]+\b/gi, ' ')
      .replace(/\s+ORCA:ITEMS\s*$/i, '')
  )
}

function stripReplyPrefix(value: string): string {
  let current = value.trim()
  let previous = ''
  while (current && current !== previous) {
    previous = current
    current = current.replace(/^(?:Subject\s*:\s*)?Re\s*:\s*/i, '').trim()
  }
  return current
}

function firstUsefulBodyLine(text: string): string {
  const lines = text.split('\n')
  const headerIndex = lines.findIndex((line) => /\bFrom\s*:/i.test(line))
  const candidates = headerIndex >= 0 ? lines.slice(headerIndex + 1) : lines
  for (const rawLine of candidates) {
    if (/^\s*\[(?:Payload\s*:|Reply\s*:|Agent mail\b)/i.test(rawLine)) continue
    const line = cleanEnvelopeValue(rawLine)
    if (!line) continue
    if (/^[─—–_\-.,:;\s]+$/.test(line)) continue
    if (/^(?:From|Subject|ORCA:ITEMS)\b/i.test(line)) continue
    if (line.startsWith('<<<') || line === '>>>') continue
    return line
  }
  return ''
}

function headerLineOf(text: string): string {
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean) ?? ''
  )
}

interface EnvelopeInfo {
  parsed: ParsedAgentMail | null
  headerLine: string
}

function envelopeInfoOf(text: string): EnvelopeInfo | null {
  const headerLine = headerLineOf(text)
  const parsed = parseAgentMail(text)
  const dashFrom = ENVELOPE_START_RE.test(headerLine)
  if (!dashFrom && !parsed) return null
  return { parsed, headerLine }
}

function isSkipEnvelope(text: string, info: EnvelopeInfo): boolean {
  const mailType = (info.parsed?.mailType ?? '').toLowerCase()
  if (SKIP_MAIL_TYPES.has(mailType) || /(?:^|_)done$/.test(mailType)) return true
  if (/\(\s*status\s*\)/i.test(info.headerLine)) return true
  if (/\bbotanswer\b/i.test(text)) return true
  if (/\bSubject\s*:\s*Re\s*:/i.test(text) && !REAL_INPUT_MAIL_TYPES.has(mailType)) return true
  return false
}

function subjectFromEnvelope(text: string, info: EnvelopeInfo): string {
  if (info.parsed?.subject) {
    const subject = cleanEnvelopeValue(stripReplyPrefix(info.parsed.subject))
    if (subject) return subject
  }
  const match = /\bSubject\s*:\s*([^\n]*)/i.exec(text)
  if (match) {
    const subject = cleanEnvelopeValue(stripReplyPrefix(match[1]))
    if (subject) return subject
  }
  const segments = info.headerLine.split(/[─]{2,}/).map((part) => part.trim()).filter(Boolean)
  const tail = segments.length > 0 ? segments[segments.length - 1] : ''
  if (tail && !/^From\s*:/i.test(tail) && !/^Subject\s*:/i.test(tail)) {
    const subject = cleanEnvelopeValue(stripReplyPrefix(tail))
    if (subject) return subject
  }
  return ''
}

function stripStrayEnvelopeLines(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^\s*[─—–]{2,}\s*From\s*:/i.test(line))
    .join('\n')
}

function stripResidualTechnicalArtifacts(text: string): string {
  return text
    .replace(/[─—–]{2,}\s*From\s*:[^\n]*/gi, ' ')
    .replace(/\bORCA_SESSION_ID\s*:\s*[^\s)\]]+/gi, ' ')
    .replace(/\(?\borca_session_id\s*:\s*[^)\s]+\s*\)?/gi, ' ')
    .replace(/\bSTRUCTWORKER_[0-9a-f-]+\b/gi, ' ')
    .replace(/\bORCA:ITEMS(?::[^\s)\]]*)?/gi, ' ')
}

/**
 * Limpa o texto exibido na linha `Pedido:` dos cards de bots.
 * Devolve `undefined` quando o texto é só envelope/status/ruído técnico.
 */
export function cleanPedidoText(raw: string | null | undefined): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  let text = normalizeNewlines(raw)
  text = stripOrcaInjectedBlocks(text)
  text = stripWrappers(text).trim()
  if (!text) return undefined

  const lines = text.split('\n')
  const embeddedEnvelopeIndex = lines.findIndex((line) => ENVELOPE_START_RE.test(line.trim()))
  if (embeddedEnvelopeIndex > 0) {
    const previous = cleanPedidoText(lines.slice(0, embeddedEnvelopeIndex).join('\n'))
    if (previous) return previous
    text = lines.slice(embeddedEnvelopeIndex).join('\n').trim()
  }

  const envelope = envelopeInfoOf(text)
  if (envelope) {
    if (isSkipEnvelope(text, envelope)) return undefined
    const cleanText = stripTechnicalMarkers(text).trim()
    const subject = subjectFromEnvelope(cleanText, envelope)
    if (subject) return subject
    const bodyLine = firstUsefulBodyLine(cleanText)
    if (bodyLine) return bodyLine
    return undefined
  }

  const plain = collapse(stripResidualTechnicalArtifacts(stripStrayEnvelopeLines(stripTechnicalMarkers(text))))
  return plain || undefined
}

/** Sanitiza qualquer texto de pedido (inclusive já limpo) para uso em tooltip/title. */
export function cleanPedidoTooltip(raw: string | null | undefined): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  const text = normalizeNewlines(raw)
  const envelope = envelopeInfoOf(text)
  if (envelope) {
    const subject = subjectFromEnvelope(text, envelope)
    if (subject) return subject
  }
  let cleaned = stripOrcaInjectedBlocks(text)
  cleaned = stripWrappers(cleaned)
  cleaned = stripTechnicalMarkers(cleaned)
  cleaned = stripStrayEnvelopeLines(cleaned)
  cleaned = stripResidualTechnicalArtifacts(cleaned)
  const plain = collapse(cleaned)
  return plain || undefined
}

/** Escolhe o primeiro candidato que ainda é um pedido real depois da limpeza. */
export function selectPedidoText(
  candidates: readonly (string | null | undefined)[]
): string | undefined {
  for (const candidate of candidates) {
    const cleaned = cleanPedidoText(candidate)
    if (cleaned) return cleaned
  }
  return undefined
}

export const MAX_CARD_PEDIDO_CHARS = 120

/** Trunca o Pedido exibido no card com reticência limpa (`…`), sem cortar palavra ao meio. */
export function truncatePedidoText(
  raw: string | null | undefined,
  maxChars = MAX_CARD_PEDIDO_CHARS
): string {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  const limit = Number.isFinite(maxChars) && maxChars > 1 ? Math.floor(maxChars) : 1
  const chars = Array.from(text)
  if (chars.length <= limit) return text
  if (limit === 1) return '…'
  const budget = limit - 1
  let cut = chars.slice(0, budget)
  const next = chars[budget] ?? ''
  if (next && !/\s/.test(next) && !/\s/.test(cut[cut.length - 1] ?? '')) {
    let lastSpace = -1
    for (let index = cut.length - 1; index >= 0; index -= 1) {
      if (/\s/.test(cut[index])) {
        lastSpace = index
        break
      }
    }
    if (lastSpace > 0) cut = cut.slice(0, lastSpace)
  }
  let trimmed = cut.join('').replace(/[\s,;:\-–—(·]+$/u, '')
  if (!trimmed) trimmed = chars.slice(0, budget).join('').trim().replace(/[\s,;:\-–—(·]+$/u, '')
  if (!trimmed) trimmed = chars.slice(0, budget).join('').trim()
  return `${trimmed}…`
}
