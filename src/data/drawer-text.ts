// Formatador puro e browser-safe dos textos das 3 caixas do Drawer:
// Próximo passo (linha de fluxo), Pronto quando (critérios) e Descrição (estrutura).
// Escapa HTML antes de aplicar qualquer marcação inline.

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
  let html = escapeHtml(text).replace(/`([^`]+)`/g, (_match, code: string) => {
    codeSpans.push(`<code>${code}</code>`)
    return `\uE000${codeSpans.length - 1}\uE001`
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

/** divide o próximo passo no separador principal ` · ` fora de trechos inline code. */
export function splitNextStep(text: string): NextStepSplit {
  const value = String(text ?? '').trim()
  let inCode = false
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]
    if (char === '`') {
      inCode = !inCode
      continue
    }
    if (inCode || char !== '·') continue
    const before = value.slice(0, index)
    const after = value.slice(index + 1)
    if (!/\s$/.test(before) || !/^\s/.test(after)) continue
    const current = before.trim()
    const next = after.trim()
    if (current && next) return { hasSeparator: true, current, next }
  }
  return { hasSeparator: false, current: value, next: '' }
}

export function renderNextStepFlow(text: string): string {
  const parts = splitNextStep(text)
  if (!parts.current) return ''
  if (!parts.hasSeparator) {
    return `<p class="next-single">${formatInline(parts.current)}</p>`
  }
  return `<div class="next-flow"><span class="pill next-current" title="${escapeHtml(parts.current)}"><span class="next-dot" aria-hidden="true">●</span>${formatInline(parts.current)}</span><span class="next-arrow" aria-hidden="true">→</span><span class="pill next-target" title="${escapeHtml(parts.next)}">${formatInline(parts.next)}</span></div>`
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
    const marker = /^(?:[-•]|\d{1,2}[.)]|\*(?!\*))\s+/.exec(candidate)
    if (!marker) continue
    segments.push(line.slice(start, index).trim())
    index += marker[0].length - 1
    start = index + 1
  }
  segments.push(line.slice(start).trim())
  return segments.filter(Boolean)
}

/** Separa critérios de "Pronto quando" em linhas, bullets, numeração e `;`. */
export function splitDoneCriteria(text: string): DoneCriterion[] {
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
  const criteria = splitDoneCriteria(raw)
  const list = criteria.length > 0 ? criteria : [{ text: raw }]
  if (list.length === 1) {
    const criterion = list[0]
    const marker = doneMarkerFor(status, criterion.checked)
    return `<p class="done-single is-${marker.tone}"><span class="done-mark is-${marker.tone}" aria-hidden="true">${marker.symbol}</span><span class="done-text">${formatInline(criterion.text)}</span></p>`
  }
  const items = list
    .map((criterion) => {
      const marker = doneMarkerFor(status, criterion.checked)
      return `<li class="done-item is-${marker.tone}"><span class="done-mark is-${marker.tone}" aria-hidden="true">${marker.symbol}</span><span class="done-text">${formatInline(criterion.text)}</span></li>`
    })
    .join('')
  return `<ul class="done-list">${items}</ul>`
}

const RESTRICTION_PATTERN =
  /(?:^|[^A-Za-zÀ-ÿ0-9])(?:proibido|proibida|proibi[çc][ãa]o|restri[çc][ãa]o|restri[çc][õo]es|n[ãa]o\s+(?:alterar|mexer|tocar|modificar|editar|remover|apagar|quebrar|mudar|altere|mexa|toque|edite|remova|apague)|nunca\s+(?:alterar|mexer|tocar|modificar|editar)|vedado|evitar\s+alterar)/i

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
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      flushList()
      continue
    }
    const bullet = /^(?:[-•]|\*(?!\*))\s+(.*)$/.exec(line)
    if (bullet) {
      listBuffer.push(bullet[1].trim())
      continue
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

function parseSectionContent(content: string): { titleHtml: string; body: string } {
  const trimmed = content.trim()
  if (!trimmed) return { titleHtml: '', body: '' }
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
    return { titleHtml: formatInline(title), body: rest }
  }
  if (newline > 0 && firstLine.length <= 80 && !/[.!?]$/.test(firstLine)) {
    return { titleHtml: formatInline(firstLine), body: trimmed.slice(newline + 1).trim() }
  }
  return { titleHtml: '', body: trimmed }
}

function buildSectionBlock(number: string, content: string): DescriptionBlock {
  const { titleHtml, body } = parseSectionContent(content)
  const { intro, items } = extractBulletItems(body)
  const parts: string[] = []
  const head = `<div class="desc-section-head"><span class="desc-section-num">${escapeHtml(number)}.</span>${titleHtml ? `<span class="desc-section-title">${titleHtml}</span>` : ''}</div>`
  parts.push(head)
  if (intro) {
    const introBlocks: DescriptionBlock[] = []
    processProse(intro, introBlocks)
    for (const block of introBlocks) parts.push(block.html)
  }
  if (items.length > 0) {
    const lis = items
      .map((item) => {
        if (RESTRICTION_PATTERN.test(item)) {
          const clean = item.replace(/^⚠\s*/, '')
          return `<li class="desc-list-warn"><span class="callout-mark" aria-hidden="true">⚠</span><span>${formatInline(clean)}</span></li>`
        }
        return `<li>${formatInline(item)}</li>`
      })
      .join('')
    parts.push(`<ul class="desc-list">${lis}</ul>`)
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
