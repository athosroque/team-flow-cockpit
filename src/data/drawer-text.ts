// Formatador puro e browser-safe dos textos das 3 caixas do Drawer:
// Próximo passo (linha de fluxo), Pronto quando (critérios) e Descrição (estrutura).
// Escapa HTML antes de aplicar qualquer marcação inline.
import { formatBrasiliaShortDateTime } from './view-helpers'

export type DoneTone = 'open' | 'done' | 'canceled'

export interface DoneMarker {
  symbol: '•' | '✓' | '×'
  tone: DoneTone
}

export interface DoneCriterion {
  text: string
  checked?: boolean
}

export interface NextStepSplit {
  hasSeparator: boolean
  current: string
  next: string
  separator?: '·' | ';'
}

export interface DescriptionBlock {
  kind: 'paragraph' | 'list' | 'callout' | 'section'
  html: string
  items?: string[]
  number?: string
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Escapa HTML primeiro e depois converte `código` em <code> e **negrito** em <strong>. */
export function formatInline(text: string): string {
  const codeSpans: string[] = []
  const source = escapeHtml(text)
  let html = source.replace(/`([^`]+)`/g, (match, code: string, offset: number, full: string) => {
    const before = offset > 0 ? full[offset - 1] : ''
    const after = offset + match.length < full.length ? full[offset + match.length] : ''
    const spaceBefore = before && /[A-Za-zÀ-ÿ0-9]/.test(before) ? ' ' : ''
    const spaceAfter = after && /[A-Za-zÀ-ÿ0-9]/.test(after) ? ' ' : ''
    codeSpans.push(`<code>${code}</code>`)
    return `${spaceBefore}\uE000${codeSpans.length - 1}\uE001${spaceAfter}`
  })
  html = html.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>')
  return html.replace(/\uE000(\d+)\uE001/g, (_match, index: string) => codeSpans[Number(index)] ?? '')
}

/** Versão em texto puro para preview recolhido: remove crases e `**` cruéis. */
export function formatInlinePlain(text: string): string {
  return String(text ?? '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/`/g, '')
    .replace(/\*\*([\s\S]+?)\*\*/g, '$1')
    .replace(/\*\*/g, '')
}

const LONG_HEX_ID_PATTERN =
  /\b(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})\b/gi

/** Oculta UUIDs v4/hex longos do texto exibido, preservando o valor original em tooltips. */
export function hideLongHexIds(text: string): string {
  return String(text ?? '')
    .replace(LONG_HEX_ID_PATTERN, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim()
}

function splitNextStepOn(value: string, separator: '·' | ';'): NextStepSplit | null {
  let inCode = false
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]
    if (char === '`') {
      inCode = !inCode
      continue
    }
    if (inCode || char !== separator) continue
    const before = value.slice(0, index)
    const after = value.slice(index + 1)
    if (separator === '·' && (!/\s$/.test(before) || !/^\s/.test(after))) continue
    const current = before.trim()
    const next = after.trim()
    if (current && next) {
      return { hasSeparator: true, current, next, separator }
    }
  }
  return null
}

/** Divide o próximo passo no separador `;` (preferido) ou ` · ` fora de trechos inline code. */
export function splitNextStep(text: string): NextStepSplit {
  const value = String(text ?? '').trim()
  return (
    splitNextStepOn(value, ';') ??
    splitNextStepOn(value, '·') ?? { hasSeparator: false, current: value, next: '' }
  )
}

function capitalizeFirstLetter(text: string): string {
  const clean = text.trim()
  if (!clean) return ''
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

function nextTargetDisplay(current: string, next: string, separator?: '·' | ';'): string {
  let display = hideLongHexIds(next)
  if (/\baguardando\b/i.test(current)) {
    const waitingPrefix = /^aguardando(?:\s+|:\s*)/i.exec(display)
    if (waitingPrefix) {
      const rest = display.slice(waitingPrefix[0].length).trim()
      if (rest) display = capitalizeFirstLetter(rest)
    }
  }
  if (separator === ';') display = capitalizeFirstLetter(display)
  return display
}

export function renderNextStepFlow(text: string): string {
  const parts = splitNextStep(text)
  if (!parts.current) return ''
  if (!parts.hasSeparator) {
    const display = hideLongHexIds(parts.current) || parts.current
    return `<p class="next-single" title="${escapeHtml(parts.current)}">${formatInline(display)}</p>`
  }
  const currentDisplay = hideLongHexIds(parts.current) || parts.current
  const nextDisplay = nextTargetDisplay(parts.current, parts.next, parts.separator) || parts.next
  return `<div class="next-flow"><span class="pill next-current" title="${escapeHtml(parts.current)}"><span class="next-dot" aria-hidden="true">●</span>${formatInline(currentDisplay)}</span><span class="next-arrow" aria-hidden="true">→</span><span class="pill next-target" title="${escapeHtml(parts.next)}">${formatInline(nextDisplay)}</span></div>`
}

function splitOutsideCode(text: string, delimiter: string): string[] {
  const parts: string[] = []
  let current = ''
  let inCode = false
  for (const char of text) {
    if (char === '`') {
      inCode = !inCode
      current += char
      continue
    }
    if (!inCode && char === delimiter) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  return parts
}

function splitListMarkersOutsideCode(line: string): string[] {
  const segments: string[] = []
  let start = 0
  let inCode = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (char === '`') {
      inCode = !inCode
      continue
    }
    if (inCode) continue
    const prevOk = index === 0 || /\s/.test(line[index - 1])
    if (!prevOk) continue
    const candidate = line.slice(index)
    const marker = /^(?:[-•]|\(\d{1,2}\)|\d{1,2}[.)]|\*(?!\*))\s+/.exec(candidate)
    if (!marker) continue
    segments.push(line.slice(start, index).trim())
    index += marker[0].length - 1
    start = index + 1
  }
  segments.push(line.slice(start).trim())
  return segments.filter(Boolean)
}

/** Separa critérios de "Pronto quando" em linhas, bullets, numeração e `;`. */
function splitDoneCriteriaRaw(text: string): DoneCriterion[] {
  const value = String(text ?? '').replace(/\r\n?/g, '\n').trim()
  if (!value) return []
  const criteria: DoneCriterion[] = []
  for (const rawLine of value.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const segments = splitListMarkersOutsideCode(line)
    for (const rawSegment of segments) {
      const segment = rawSegment.trim()
      if (!segment) continue
      const checkbox = /^\[([ xX])\]\s*/.exec(segment)
      if (checkbox) {
        const rest = segment.slice(checkbox[0].length).trim()
        if (rest) criteria.push({ text: rest, checked: checkbox[1].toLowerCase() === 'x' })
        continue
      }
      for (const part of splitOutsideCode(segment, ';')) {
        const clean = part.trim()
        if (clean) criteria.push({ text: clean })
      }
    }
  }
  return criteria
}

export interface DoneMeansParts {
  intro: string
  criteria: DoneCriterion[]
}

function splitDoneIntro(text: string): { intro: string; rest: string } | null {
  const value = String(text ?? '').replace(/\r\n?/g, '\n').trim()
  let inCode = false
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]
    if (char === '`') {
      inCode = !inCode
      continue
    }
    if (inCode || char !== '(') continue
    const prevOk = index === 0 || /\s/.test(value[index - 1])
    if (!prevOk) continue
    if (!/^\(1\)\s+/.test(value.slice(index))) continue
    if (index === 0) return null
    const rawPrefix = value.slice(0, index)
    const prefix = rawPrefix.trim()
    if (!prefix) return null
    const rest = value.slice(index)
    const hasSecondNumberedMarker = /\(\s*2\s*\)\s+/.test(rest)
    if (!(/[:：—–]$/.test(prefix) || /\n/.test(rawPrefix) || hasSecondNumberedMarker)) {
      return null
    }
    return { intro: prefix, rest: rest.trim() }
  }
  return null
}

/** Separa eventual texto introdutório antes de `(1)` dos critérios numerados reais. */
export function parseDoneMeans(text: string): DoneMeansParts {
  const raw = String(text ?? '').replace(/\r\n?/g, '\n').trim()
  if (!raw) return { intro: '', criteria: [] }
  const split = splitDoneIntro(raw)
  if (split) {
    return { intro: split.intro, criteria: splitDoneCriteriaRaw(split.rest) }
  }
  return { intro: '', criteria: splitDoneCriteriaRaw(raw) }
}

export function splitDoneCriteria(text: string): DoneCriterion[] {
  return parseDoneMeans(text).criteria
}

export function doneMarkerFor(status: string, checked?: boolean): DoneMarker {
  if (checked === true) return { symbol: '✓', tone: 'done' }
  if (checked === false) return { symbol: '•', tone: 'open' }
  const normalized = String(status ?? '').trim().toLowerCase()
  if (normalized === 'done') return { symbol: '✓', tone: 'done' }
  if (normalized === 'canceled' || normalized === 'cancelled') {
    return { symbol: '×', tone: 'canceled' }
  }
  return { symbol: '•', tone: 'open' }
}

export function renderDoneMeans(text: string, status: string): string {
  const raw = String(text ?? '').trim()
  if (!raw) return ''
  const parsed = parseDoneMeans(raw)
  const list = parsed.criteria.length > 0 ? parsed.criteria : [{ text: raw }]
  const introHtml = parsed.intro
    ? `<p class="done-intro" data-done-intro="1">${formatInline(parsed.intro)}</p>`
    : ''
  if (list.length === 1) {
    const criterion = list[0]
    const marker = doneMarkerFor(status, criterion.checked)
    if (marker.tone === 'open') {
      return `${introHtml}<p class="done-single is-open"><span class="done-text">${formatInline(criterion.text)}</span></p>`
    }
    return `${introHtml}<p class="done-single is-${marker.tone}"><span class="done-mark is-${marker.tone}" aria-hidden="true">${marker.symbol}</span><span class="done-text">${formatInline(criterion.text)}</span></p>`
  }
  const items = list
    .map((criterion) => {
      const marker = doneMarkerFor(status, criterion.checked)
      return `<li class="done-item is-${marker.tone}"><span class="done-mark is-${marker.tone}" aria-hidden="true">${marker.symbol}</span><span class="done-text">${formatInline(criterion.text)}</span></li>`
    })
    .join('')
  return `${introHtml}<ul class="done-list">${items}</ul>`
}

/** Lista numerada simétrica dos critérios (`1`, `2`, `3`), sem duplicar o preview. */
export function renderDoneCriteriaNumbered(text: string, status: string): string {
  const raw = String(text ?? '').trim()
  if (!raw) return ''
  const parsed = parseDoneMeans(raw)
  const criteria = parsed.criteria
  if (criteria.length === 0) return ''
  const introHtml = parsed.intro
    ? `<p class="done-intro" data-done-intro="1">${formatInline(parsed.intro)}</p>`
    : ''
  if (criteria.length === 1 && !parsed.intro) {
    return renderDoneMeans(criteria[0].text, status)
  }
  const items = criteria
    .map((criterion, index) => {
      const marker = doneMarkerFor(status, criterion.checked)
      return `<li class="done-item done-numbered is-${marker.tone}"><span class="done-num" aria-hidden="true">${index + 1}</span><span class="done-text">${formatInline(criterion.text)}</span></li>`
    })
    .join('')
  return `${introHtml}<ul class="done-list done-numbered-list">${items}</ul>`
}

function footerAgoLabel(diffMs: number): string {
  const seconds = Math.floor(Math.max(0, diffMs) / 1000)
  if (seconds < 60) return `há ${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `há ${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `há ${hours}h`
  return `há ${Math.floor(hours / 24)}d`
}

/** Rodapé vivo do Drawer: `Criado DD/MM HH:MM BRT · Ativo DD/MM HH:MM BRT (há Xs)`. */
export function formatDrawerFooterStamps(
  createdAtMs: number | undefined | null,
  lastActivityAtMs: number | undefined | null,
  now: number
): string {
  const valid = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0
  const parts: string[] = []
  if (valid(createdAtMs)) parts.push(`Criado ${formatBrasiliaShortDateTime(createdAtMs)}`)
  if (valid(lastActivityAtMs)) {
    const ago = valid(now) && now >= lastActivityAtMs ? ` (${footerAgoLabel(now - lastActivityAtMs)})` : ''
    parts.push(`Ativo ${formatBrasiliaShortDateTime(lastActivityAtMs)}${ago}`)
  } else {
    parts.push('Ativo —')
  }
  return parts.join(' · ')
}

// Restrição de verdade começa a frase/bullet (imperativo/marcador) ou usa marcador
// explícito com dois-pontos; frases descritivas como "para não quebrar o layout" e
// "que não altere o estado" seguem em parágrafo normal.
const RESTRICTION_PATTERN =
  /(?:^(?:⚠\s*)?(?:proibido|proibida|proibi[çc][ãa]o|restri[çc][ãa]o|restri[çc][õo]es|vedado|evitar\s+alterar|n[ãa]o\s+(?:alterar|mexer|tocar|modificar|editar|remover|apagar|quebrar|mudar|altere|mexa|toque|edite|remova|apague)|nunca\s+(?:alterar|mexer|tocar|modificar|editar))\b|\b(?:proibido|proibida|proibi[çc][ãa]o|restri[çc][ãa]o|restri[çc][õo]es|vedado)\s*:)/i

function restrictionHeadingText(line: string): string | null {
  const clean = line.trim().replace(/^⚠\s*/, '')
  if (!clean || !RESTRICTION_PATTERN.test(clean)) return null
  if (/[:：]\s*$/.test(clean)) return clean
  if (/^(?:restri[çc][ãa]o|restri[çc][õo]es|proibi[çc][ãa]o|proibido|proibida|vedado)\s*[:：]?$/i.test(clean)) {
    return clean
  }
  return null
}

function bulletTextOf(line: string): string | null {
  const bullet = /^(?:[-•]|\*(?!\*))\s+(.*)$/.exec(line.trim())
  return bullet ? bullet[1].trim() : null
}

function restrictionCalloutHtml(heading: string, items: string[]): string {
  const cleanHeading = heading.trim().replace(/^⚠\s*/, '')
  const lis = items
    .map((item) => item.trim().replace(/^⚠\s*/, ''))
    .filter(Boolean)
    .map((item) => `<li>${formatInline(item)}</li>`)
    .join('')
  return `<div class="desc-callout warn" role="note"><span class="callout-mark" aria-hidden="true">⚠</span><div class="desc-callout-body"><span>${formatInline(cleanHeading)}</span><ul class="desc-callout-list">${lis}</ul></div></div>`
}

function splitSentencesOutsideCode(text: string): string[] {
  const sentences: string[] = []
  let current = ''
  let inCode = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '`') {
      inCode = !inCode
      current += char
      continue
    }
    current += char
    if (inCode) continue
    const isTerminator = char === '.' || char === '!' || char === '?'
    if (!isTerminator) continue
    const nextChar = text[index + 1]
    if (nextChar !== undefined && !/\s/.test(nextChar)) continue
    sentences.push(current.trim())
    current = ''
  }
  if (current.trim()) sentences.push(current.trim())
  return sentences.filter(Boolean)
}

function pushCallout(sentence: string, blocks: DescriptionBlock[]): void {
  const clean = sentence.trim().replace(/^⚠\s*/, '')
  blocks.push({
    kind: 'callout',
    html: `<div class="desc-callout warn" role="note"><span class="callout-mark" aria-hidden="true">⚠</span><span>${formatInline(clean)}</span></div>`
  })
}

function processProse(text: string, blocks: DescriptionBlock[]): void {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  let listBuffer: string[] = []
  const flushList = (): void => {
    if (listBuffer.length === 0) return
    const items = listBuffer
      .map((item) => {
        if (RESTRICTION_PATTERN.test(item)) {
          const clean = item.trim().replace(/^⚠\s*/, '')
          return `<li class="desc-list-warn"><span class="callout-mark" aria-hidden="true">⚠</span><span>${formatInline(clean)}</span></li>`
        }
        return `<li>${formatInline(item)}</li>`
      })
      .join('')
    blocks.push({ kind: 'list', items: listBuffer, html: `<ul class="desc-list">${items}</ul>` })
    listBuffer = []
  }
  const collectFollowingBullets = (startIndex: number): { bullets: string[]; endIndex: number } => {
    const bullets: string[] = []
    let cursor = startIndex
    while (cursor < lines.length) {
      const nextLine = lines[cursor].trim()
      if (!nextLine) {
        let peek = cursor + 1
        while (peek < lines.length && !lines[peek].trim()) peek += 1
        if (peek < lines.length && bulletTextOf(lines[peek]) !== null) {
          cursor = peek
          continue
        }
        break
      }
      const bulletText = bulletTextOf(nextLine)
      if (bulletText === null) break
      if (bulletText) bullets.push(bulletText)
      cursor += 1
    }
    return { bullets, endIndex: cursor }
  }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim()
    if (!line) {
      flushList()
      continue
    }
    const bulletText = bulletTextOf(line)
    if (bulletText !== null) {
      listBuffer.push(bulletText)
      continue
    }
    const heading = restrictionHeadingText(line)
    if (heading) {
      const { bullets, endIndex } = collectFollowingBullets(index + 1)
      if (bullets.length > 0) {
        flushList()
        blocks.push({
          kind: 'callout',
          items: bullets,
          html: restrictionCalloutHtml(heading, bullets)
        })
        index = endIndex - 1
        continue
      }
    }
    flushList()
    let paragraph: string[] = []
    const flushParagraph = (): void => {
      if (paragraph.length === 0) return
      blocks.push({
        kind: 'paragraph',
        html: `<p>${formatInline(paragraph.join(' '))}</p>`
      })
      paragraph = []
    }
    for (const sentence of splitSentencesOutsideCode(line)) {
      if (RESTRICTION_PATTERN.test(sentence)) {
        flushParagraph()
        pushCallout(sentence, blocks)
      } else {
        paragraph.push(sentence)
      }
    }
    flushParagraph()
  }
  flushList()
}

interface NumberedMarker {
  start: number
  end: number
  number: string
}

function findNumberedMarkers(text: string): NumberedMarker[] {
  const markers: NumberedMarker[] = []
  let inCode = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '`') {
      inCode = !inCode
      continue
    }
    if (inCode) continue
    const prev = index > 0 ? text[index - 1] : ''
    if (prev && !/\s/.test(prev)) continue
    const match = /^(\d{1,2})[.)]\s+/.exec(text.slice(index, index + 8))
    if (!match) continue
    markers.push({ start: index, end: index + match[0].length, number: match[1] })
    index += match[0].length - 1
  }
  return markers
}

function extractBulletItems(body: string): { intro: string; items: string[] } {
  const markers: Array<{ start: number; end: number }> = []
  let inCode = false
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]
    if (char === '`') {
      inCode = !inCode
      continue
    }
    if (inCode) continue
    const prevOk = index === 0 || /\s/.test(body[index - 1])
    if (!prevOk) continue
    if (char !== '-' && char !== '•' && !(char === '*' && body[index + 1] !== '*')) continue
    if (body[index + 1] !== ' ') continue
    markers.push({ start: index, end: index + 2 })
    index += 1
  }
  if (markers.length === 0) return { intro: body.trim(), items: [] }
  const first = markers[0]
  const prefix = body.slice(0, first.start)
  const validList =
    first.start === 0 || body[first.start - 1] === '\n' || /:\s*$/.test(prefix) || markers.length >= 2
  if (!validList) return { intro: body.trim(), items: [] }
  const items: string[] = []
  for (let index = 0; index < markers.length; index += 1) {
    const start = markers[index].end
    const end = index + 1 < markers.length ? markers[index + 1].start : body.length
    const item = body.slice(start, end).trim()
    if (item) items.push(item)
  }
  return { intro: prefix.trim(), items }
}

interface ParsedSectionContent {
  titleHtml: string
  titleText: string
  body: string
}

function parseSectionContent(content: string): ParsedSectionContent {
  const trimmed = content.trim()
  if (!trimmed) return { titleHtml: '', titleText: '', body: '' }
  if (trimmed.startsWith('**')) {
    const close = trimmed.indexOf('**', 2)
    const newline = trimmed.indexOf('\n')
    if (close > 2 && (newline < 0 || close < newline)) {
      const titleRaw = trimmed.slice(2, close).trim().replace(/[:：]\s*$/, '')
      const rest = trimmed
        .slice(close + 2)
        .replace(/^\s*[:：—–]?\s*/, '')
        .trim()
      return {
        titleHtml: titleRaw ? `<strong>${formatInline(titleRaw)}</strong>` : '',
        titleText: titleRaw,
        body: rest
      }
    }
  }
  const newline = trimmed.indexOf('\n')
  const firstLine = (newline >= 0 ? trimmed.slice(0, newline) : trimmed).trim()
  const colon = firstLine.indexOf(':')
  if (colon > 0 && colon <= 40 && !/[.!?]/.test(firstLine.slice(0, colon))) {
    const title = firstLine.slice(0, colon).trim()
    const rest = `${firstLine.slice(colon + 1).trim()}${newline >= 0 ? `\n${trimmed.slice(newline + 1)}` : ''}`.trim()
    return { titleHtml: formatInline(title), titleText: title, body: rest }
  }
  if (newline > 0 && firstLine.length <= 80 && !/[.!?]$/.test(firstLine)) {
    return {
      titleHtml: formatInline(firstLine),
      titleText: firstLine,
      body: trimmed.slice(newline + 1).trim()
    }
  }
  return { titleHtml: '', titleText: '', body: trimmed }
}

function bulletListHtml(items: string[]): string {
  return items
    .map((item) => {
      if (RESTRICTION_PATTERN.test(item)) {
        const clean = item.replace(/^⚠\s*/, '')
        return `<li class="desc-list-warn"><span class="callout-mark" aria-hidden="true">⚠</span><span>${formatInline(clean)}</span></li>`
      }
      return `<li>${formatInline(item)}</li>`
    })
    .join('')
}

function buildSectionBlock(number: string, content: string): DescriptionBlock {
  const { titleHtml, titleText, body } = parseSectionContent(content)
  const { intro, items } = extractBulletItems(body)
  if (!titleHtml) {
    const parts: string[] = []
    const inlineBlocks: DescriptionBlock[] = []
    processProse(body, inlineBlocks)
    let numberInjected = false
    const numberMark = `<span class="desc-section-num desc-inline-num">${escapeHtml(number)}.</span>`
    for (const block of inlineBlocks) {
      if (!numberInjected) {
        if (block.kind === 'paragraph') {
          parts.push(block.html.replace(/^<p>/, `<p>${numberMark} `))
          numberInjected = true
          continue
        }
        if (block.kind === 'list') {
          parts.push(block.html.replace(/<li(?:\s[^>]*)?>/, (tag) => `${tag}${numberMark} `))
          numberInjected = true
          continue
        }
        if (block.kind === 'callout') {
          parts.push(block.html.replace(/<span>/, `<span>${numberMark} `))
          numberInjected = true
          continue
        }
      }
      parts.push(block.html)
    }
    if (!numberInjected) parts.push(`<p>${numberMark}</p>`)
    return {
      kind: 'section',
      number,
      items,
      html: `<div class="desc-section">${parts.join('')}</div>`
    }
  }
  const parts: string[] = []
  const head = `<div class="desc-section-head"><span class="desc-section-num">${escapeHtml(number)}.</span>${titleHtml ? `<span class="desc-section-title">${titleHtml}</span>` : ''}</div>`
  parts.push(head)
  const introLines = intro.split('\n')
  const lastIntroLine = introLines[introLines.length - 1]?.trim() ?? ''
  const trailingHeading = items.length > 0 ? restrictionHeadingText(lastIntroLine) : null
  const introBefore = trailingHeading ? introLines.slice(0, -1).join('\n').trim() : intro
  if (introBefore) {
    const introBlocks: DescriptionBlock[] = []
    processProse(introBefore, introBlocks)
    for (const block of introBlocks) parts.push(block.html)
  }
  if (trailingHeading && items.length > 0) {
    parts.push(restrictionCalloutHtml(trailingHeading, items))
  } else if (items.length > 0) {
    if (RESTRICTION_PATTERN.test(titleText)) {
      const lis = items
        .map((item) => `<li>${formatInline(item.trim().replace(/^⚠\s*/, ''))}</li>`)
        .join('')
      parts.push(
        `<div class="desc-callout warn" role="note"><span class="callout-mark" aria-hidden="true">⚠</span><div class="desc-callout-body"><ul class="desc-callout-list">${lis}</ul></div></div>`
      )
    } else {
      parts.push(`<ul class="desc-list">${bulletListHtml(items)}</ul>`)
    }
  }
  return {
    kind: 'section',
    number,
    items,
    html: `<div class="desc-section">${parts.join('')}</div>`
  }
}

export function parseDescriptionBlocks(description: string): DescriptionBlock[] {
  const text = String(description ?? '').replace(/\r\n?/g, '\n').trim()
  if (!text) return []
  const markers = findNumberedMarkers(text)
  if (markers.length === 0) {
    const blocks: DescriptionBlock[] = []
    processProse(text, blocks)
    return blocks
  }
  const blocks: DescriptionBlock[] = []
  const intro = text.slice(0, markers[0].start).trim()
  if (intro) processProse(intro, blocks)
  for (let index = 0; index < markers.length; index += 1) {
    const marker = markers[index]
    const end = index + 1 < markers.length ? markers[index + 1].start : text.length
    const content = text.slice(marker.end, end).trim()
    blocks.push(buildSectionBlock(marker.number, content))
  }
  return blocks
}

export function renderDescriptionHtml(description: string): string {
  return parseDescriptionBlocks(description)
    .map((block) => block.html)
    .join('')
}

/** Resolve a origem exibida no cabeçalho da Descrição sem confundir o dono com remetente. */
export function resolveDescriptionOrigin(
  requester: string | undefined,
  via: string | undefined,
  ownerBotName: string
): { requester?: string; via?: string } {
  const cleanRequester = (requester ?? '').trim() || undefined
  const cleanVia = (via ?? '').trim() || undefined
  const owner = (ownerBotName ?? '').trim().toLowerCase()
  const realVia = cleanVia && owner && cleanVia.toLowerCase() === owner ? undefined : cleanVia
  if (!cleanRequester && !realVia) return {}
  return {
    ...(cleanRequester ? { requester: cleanRequester } : {}),
    ...(realVia ? { via: realVia } : {})
  }
}
