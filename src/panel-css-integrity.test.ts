import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { readPanelSource } from './panel-source-helper'

const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
const frame = readPanelSource()
const cleanCss = css.replace(/\/\*[\s\S]*?\*\//g, '')

interface CssRule {
  selector: string
  body: string
  container: string
}

interface BoxRect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

function parseRules(text: string): CssRule[] {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: CssRule[] = []
  let i = 0

  const skipBody = (): string => {
    let depth = 1
    const start = i
    while (i < clean.length && depth > 0) {
      if (clean[i] === '{') depth++
      else if (clean[i] === '}') depth--
      i++
    }
    return clean.slice(start, i - 1).trim()
  }

  const parseBlock = (endChar: string | null, container: string): void => {
    let start = i
    while (i < clean.length) {
      const ch = clean[i]
      if (endChar && ch === endChar) {
        i++
        return
      }
      if (ch === '{') {
        const header = clean.slice(start, i).trim().replace(/\s+/g, ' ')
        i++
        if (/^@(container|media)\b/.test(header)) {
          parseBlock('}', header)
        } else if (header.startsWith('@keyframes')) {
          rules.push({ selector: header, body: skipBody(), container })
        } else if (header.startsWith('@')) {
          skipBody()
        } else {
          rules.push({ selector: header, body: skipBody(), container })
        }
        start = i
      } else if (ch === ';') {
        i++
        start = i
      } else {
        i++
      }
    }
  }

  parseBlock(null, '')
  return rules
}

function splitTopLevel(text: string, separator: string): string[] {
  const out: string[] = []
  let depth = 0
  let current = ''
  for (const ch of text) {
    if (ch === '(') depth++
    else if (ch === ')') depth--
    if (ch === separator && depth === 0) {
      out.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim()) out.push(current.trim())
  return out
}

function splitSelectors(selector: string): string[] {
  return splitTopLevel(selector, ',').map((item) => item.replace(/\s+/g, ' ').trim())
}

function parseDeclarations(body: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  for (const chunk of splitTopLevel(body, ';')) {
    const colon = chunk.indexOf(':')
    if (colon <= 0) continue
    out.push([chunk.slice(0, colon).trim(), chunk.slice(colon + 1).replace(/\s+/g, ' ').trim()])
  }
  return out
}

function isCockpitWidthActive(container: string, width: number): boolean {
  if (!container) return true
  const name = /^@container\s+([a-zA-Z0-9_-]+)\b/.exec(container)
  if (!name || name[1] !== 'cockpit') return false
  const conditions = [...container.matchAll(/\((min|max)-width:\s*(\d+(?:\.\d+)?)px\)/g)]
  if (conditions.length === 0) return false
  return conditions.every(([, kind, value]) =>
    kind === 'min' ? width >= Number(value) : width <= Number(value)
  )
}

function declarationsFor(rules: CssRule[], selector: string, width: number): Map<string, string> {
  const out = new Map<string, string>()
  for (const rule of rules) {
    if (!isCockpitWidthActive(rule.container, width)) continue
    if (!splitSelectors(rule.selector).includes(selector)) continue
    for (const [name, value] of parseDeclarations(rule.body)) out.set(name, value)
  }
  return out
}

function hasRule(rules: CssRule[], selector: string): boolean {
  return rules.some((rule) => splitSelectors(rule.selector).includes(selector))
}

function px(value: string | undefined): number {
  return Number.parseFloat(value ?? '')
}

function horizontalPadding(value: string | undefined): number {
  const parts = (value ?? '').trim().split(/\s+/)
  return px(parts.length === 1 ? parts[0] : parts[1])
}

function columnGap(value: string | undefined): number {
  const parts = (value ?? '').trim().split(/\s+/)
  return px(parts.length > 1 ? parts[1] : parts[0])
}

function rowGap(value: string | undefined): number {
  const parts = (value ?? '').trim().split(/\s+/)
  return px(parts[0])
}

function measureTracks(
  template: string,
  available: number,
  gap: number,
  autoSizes: number[]
): Array<{ left: number; width: number }> {
  const tokens = splitTopLevel(template, ' ')
  const autos = [...autoSizes]
  const tracks = tokens.map((token) => {
    const minmax = /^minmax\(([^,]+),\s*([^)]+)\)$/.exec(token)
    if (minmax) {
      const min = minmax[1].trim().endsWith('px') ? px(minmax[1]) : 0
      const max = minmax[2].trim()
      if (max.endsWith('fr')) return { min, fr: px(max), size: 0 }
      return { min: 0, fr: 0, size: max.endsWith('px') ? px(max) : 0 }
    }
    if (token === 'auto') return { min: 0, fr: 0, size: autos.shift() ?? 0 }
    if (token.endsWith('fr')) return { min: 0, fr: px(token), size: 0 }
    if (token.endsWith('px')) return { min: 0, fr: 0, size: px(token) }
    return { min: 0, fr: 0, size: 0 }
  })
  const gaps = gap * Math.max(0, tracks.length - 1)
  const fixed = tracks.reduce((sum, track) => sum + (track.fr > 0 ? 0 : track.size), 0)
  const remaining = available - fixed - gaps
  const frTotal = tracks.reduce((sum, track) => sum + track.fr, 0)
  let left = 0
  return tracks.map((track) => {
    const width = track.fr > 0 ? Math.max(track.min, remaining * (track.fr / frTotal)) : track.size
    const box = { left, width }
    left += width + gap
    return box
  })
}

class LayoutBox {
  constructor(private readonly rect: BoxRect) {}

  getBoundingClientRect(): BoxRect {
    return this.rect
  }
}

function boxAt(left: number, top: number, width: number, height: number): LayoutBox {
  return new LayoutBox({ left, top, right: left + width, bottom: top + height, width, height })
}

function overlaps(a: BoxRect, b: BoxRect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

const VIEWPORT_TO_COCKPIT_PADDING = 20
const cockpitWidthForViewport = (viewport: number): number => viewport - VIEWPORT_TO_COCKPIT_PADDING

test('CSS responsivo 520–640px: topo, filtros, esteira e linhas .pa-row sem colisão geométrica', () => {
  const rules = parseRules(css)
  const widths = [cockpitWidthForViewport(520), 520, 600, cockpitWidthForViewport(640), 640]

  for (const width of widths) {
    const top = declarationsFor(rules, '.pa-top-wrap .pa-top', width)
    const filterbar = declarationsFor(rules, '.pa-top-wrap .pa-filterbar', width)
    const segs = declarationsFor(rules, '.pa-filterbar .pa-segs', width)
    const row = declarationsFor(rules, '.pa-bot-list .bot-card.pa-row', width)
    const list = declarationsFor(rules, '.bots-grid.pa-bot-list', width)

    assert.equal(top.get('flex-wrap'), 'wrap', `topo deve quebrar em 2 faixas em ${width}px`)
    assert.equal(filterbar.get('flex-wrap'), 'wrap', `filtros devem quebrar linha em ${width}px`)
    assert.equal(filterbar.get('flex-direction'), 'row', `filtros seguem em faixa horizontal em ${width}px`)
    assert.equal(segs.get('flex-wrap'), 'wrap')
    assert.equal(row.get('min-width'), '0')
    assert.equal(list.get('min-width'), '0')
    assert.equal(declarationsFor(rules, '.pa-bot-list .bot-head.pa-row-main', width).get('min-width'), '0')
    assert.equal(declarationsFor(rules, '.pa-ctx-col', width).get('min-width'), '0')
    assert.equal(declarationsFor(rules, '.pa-bot-list .pa-actions', width).get('min-width'), '0')
  }

  const narrow = cockpitWidthForViewport(520)
  const wide = cockpitWidthForViewport(640)

  const narrowMain = declarationsFor(rules, '.pa-bot-list .bot-head.pa-row-main', narrow)
  assert.equal(narrowMain.get('display'), 'grid')
  assert.equal(narrowMain.get('grid-template-columns'), '1fr auto')
  assert.equal(declarationsFor(rules, '.pa-bot-list .pa-id', narrow).get('grid-column'), '1')
  assert.equal(declarationsFor(rules, '.pa-bot-list .pa-id', narrow).get('grid-row'), '1')
  assert.equal(declarationsFor(rules, '.pa-bot-list .pa-actions', narrow).get('grid-column'), '2')
  assert.equal(declarationsFor(rules, '.pa-bot-list .pa-actions', narrow).get('grid-row'), '1')
  assert.equal(declarationsFor(rules, '.pa-bot-list .pa-ctx-col', narrow).get('grid-column'), '1 / -1')
  assert.equal(declarationsFor(rules, '.pa-bot-list .pa-ctx-col', narrow).get('grid-row'), '2')
  assert.equal(declarationsFor(rules, '.pa-row-foot', narrow).get('padding-left'), '0')
  assert.equal(declarationsFor(rules, '.bot-home-prompt', narrow).get('margin-left'), '0')
  assert.equal(declarationsFor(rules, '.pa-bot-list .bot-chart-block:not(.bot-chart-collapsed)', narrow).get('margin-left'), '0')
  assert.equal(declarationsFor(rules, '.pa-bot-list .threads', narrow).get('padding-left'), '0')

  const wideMain = declarationsFor(rules, '.pa-bot-list .bot-head.pa-row-main', wide)
  assert.equal(wideMain.get('grid-template-columns'), 'minmax(160px, 1.35fr) auto auto')
  assert.equal(declarationsFor(rules, '.pa-row-foot', wide).get('padding-left'), '38px')
  assert.equal(declarationsFor(rules, '.pa-bot-list .pa-ctx-col', wide).get('grid-row'), undefined)

  const rowPad = horizontalPadding(rowDecl(rules, narrow).get('padding'))
  const contentNarrow = narrow - rowPad * 2
  const narrowTracks = measureTracks(narrowMain.get('grid-template-columns') ?? '', contentNarrow, columnGap(narrowMain.get('gap')), [150])
  const narrowRowGap = rowGap(narrowMain.get('gap'))
  assert.ok(narrowTracks.length === 2 && narrowTracks[0].width > 0 && narrowTracks[1].width > 0)
  const narrowBoxes = [
    boxAt(narrowTracks[0].left, 0, narrowTracks[0].width, 46),
    boxAt(narrowTracks[1].left, 0, narrowTracks[1].width, 46),
    boxAt(0, 46 + narrowRowGap, contentNarrow, 46)
  ].map((box) => box.getBoundingClientRect())
  for (const rect of narrowBoxes) {
    assert.ok(rect.left >= 0 && rect.right <= contentNarrow + 0.001, `linha .pa-row estoura a largura em ${narrow}px`)
  }
  assert.equal(overlaps(narrowBoxes[0], narrowBoxes[1]), false)
  assert.equal(overlaps(narrowBoxes[0], narrowBoxes[2]), false)
  assert.equal(overlaps(narrowBoxes[1], narrowBoxes[2]), false)

  const rowPadWide = horizontalPadding(rowDecl(rules, wide).get('padding'))
  const contentWide = wide - rowPadWide * 2
  const wideTracks = measureTracks(wideMain.get('grid-template-columns') ?? '', contentWide, columnGap(wideMain.get('gap')), [150, 120])
  assert.ok(wideTracks.length === 3 && wideTracks[0].width >= 160 && wideTracks.every((track) => track.width > 0))
  const wideBoxes = wideTracks.map((track) => boxAt(track.left, 0, track.width, 46).getBoundingClientRect())
  for (const rect of wideBoxes) {
    assert.ok(rect.left >= 0 && rect.right <= contentWide + 0.001, `linha .pa-row estoura a largura em ${wide}px`)
  }
  for (let i = 0; i < wideBoxes.length; i++) {
    for (let j = i + 1; j < wideBoxes.length; j++) {
      assert.equal(overlaps(wideBoxes[i], wideBoxes[j]), false)
    }
  }

  for (const width of [520, 640]) {
    const pipeHead = declarationsFor(rules, '.pipe-head', width)
    const pipeRow = declarationsFor(rules, '.pipe-row', width)
    const pipeTitle = declarationsFor(rules, '.pipe-title', width)
    assert.equal(pipeHead.get('display'), 'none')
    assert.equal(pipeRow.get('grid-template-columns'), 'auto minmax(0, 1fr) auto')
    assert.equal(pipeRow.get('grid-template-areas'), '"stage item action" "owner link age"')
    assert.equal(pipeTitle.get('white-space'), 'normal')
    assert.equal(pipeTitle.get('overflow-wrap'), 'anywhere')
    const tracks = measureTracks(pipeRow.get('grid-template-columns') ?? '', width, columnGap(pipeRow.get('gap')), [90, 60])
    assert.ok(tracks.length === 3 && tracks[1].width > 0)
    for (const track of tracks) {
      assert.ok(track.left >= 0 && track.left + track.width <= width + 0.001)
    }
    assert.ok(tracks[0].left + tracks[0].width <= tracks[1].left)
    assert.ok(tracks[1].left + tracks[1].width <= tracks[2].left)
  }
})

function rowDecl(rules: CssRule[], width: number): Map<string, string> {
  return declarationsFor(rules, '.pa-bot-list .bot-card.pa-row', width)
}

test('Integridade CSS e preservação de classes dinâmicas, gráfico, anel radial e temas', () => {
  const rules = parseRules(css)
  assert.ok(rules.length > 700, `esperado > 700 blocos CSS, obtido ${rules.length}`)

  const withoutStrings = cleanCss.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""')
  const count = (text: string, token: string): number => text.split(token).length - 1
  assert.equal(count(withoutStrings, '{'), count(withoutStrings, '}'), 'chaves CSS desbalanceadas')
  assert.equal(count(withoutStrings, '('), count(withoutStrings, ')'), 'parênteses CSS desbalanceados')

  const containers = rules.map((rule) => rule.container).filter(Boolean)
  assert.ok(containers.length >= 8)
  for (const container of containers) {
    assert.match(container, /^@(container\s+[a-z-]+\s+\(|media\s+\()/, `container inválido: ${container}`)
    assert.match(container, /\((min|max)-width:\s*\d+px\)/, `container sem largura válida: ${container}`)
  }
  assert.ok(rules.some((rule) => rule.selector === '@keyframes tf-spin'), 'keyframes tf-spin ausente')
  assert.ok(css.includes('animation: tf-spin'), 'keyframes tf-spin sem uso')

  for (const fragment of ['.pa-top-wrap', '.pa-filterbar', '.pa-row']) {
    assert.ok(css.includes(fragment), `fragmento crítico ausente: ${fragment}`)
  }
  for (const selector of [
    '.pa-belt-empty-inline',
    '.pa-belt-manual-bar',
    '.pa-bot-list .bot-card.pa-row',
    '.pc-ring-wrap.bot-ctx-ring',
    '.bot-ctx-ring-progress',
    '.bot-ctx-ring-val',
    '.pa-ctx-readout',
    '.bot-chart-block',
    '.bot-chart-telemetry',
    '.bot-chart-area',
    '.bots-legend',
    '.pa-bot-list .bots-legend.bots-legend-inline',
    '.bot-chart-collapsed',
    '.cache-hit-pill',
    '.bot-tokens',
    '.bot-home-prompt',
    '.pa-row-foot',
    '.thread-legend',
    '.thread-worker-name',
    '.thread-title',
    '.thread-copy-id'
  ]) {
    assert.ok(hasRule(rules, selector), `seletor crítico ausente: ${selector}`)
  }

  for (const tone of ['green', 'yellow', 'orange', 'red']) {
    assert.ok(hasRule(rules, `.ctx-tone-${tone}`), `tom de contexto ausente: ctx-tone-${tone}`)
  }
  for (const tone of ['green', 'yellow', 'orange', 'red', 'neutral']) {
    assert.match(css, new RegExp(`\\.bot-ctx-ring\\.ctx-tone-${tone}\\s*\\{[^}]*background:\\s*transparent;[^}]*border:\\s*none;`, 's'))
  }
  for (const tone of ['green', 'yellow', 'orange', 'red']) {
    assert.ok(css.includes(`.ctx-text-${tone}`), `texto de contexto ausente: ctx-text-${tone}`)
    assert.ok(css.includes(`.bot-bar-col.ctx-bar-${tone} .bot-bar-stack`), `barra de contexto ausente: ctx-bar-${tone}`)
  }
  for (const tone of ['yellow', 'orange', 'red']) {
    assert.ok(css.includes(`.rr-bar.ctx-border-${tone}`), `borda de rodada ausente: ctx-border-${tone}`)
    assert.ok(css.includes(`.ctx-border-${tone}`), `borda de contexto ausente: ctx-border-${tone}`)
  }
  for (const state of ['work', 'wait', 'needs', 'blocked', 'idle']) {
    assert.ok(css.includes(`.bot-card.bot-state-${state}`), `estado de bot ausente: bot-state-${state}`)
  }
  for (const state of ['work', 'wait', 'needs', 'done', 'error', 'idle', 'rev']) {
    assert.ok(css.includes(`.stage-badge.sb-${state}`), `tom de stage ausente: sb-${state}`)
  }
  for (const tone of ['work', 'review', 'release', 'integration', 'gate', 'neutral']) {
    assert.ok(css.includes(`.kb-dot-${tone}`), `tom de kanban ausente: kb-dot-${tone}`)
  }
  for (const tone of ['handoff', 'worker', 'done', 'canceled', 'error', 'question', 'reply', 'item', 'neutral']) {
    assert.ok(css.includes(`.act-badge.act-${tone}`), `tom de atividade ausente: act-${tone}`)
  }
  for (const state of ['healthy', 'degraded', 'expired']) {
    assert.equal(css.includes(`.diag-state--${state}`), false, `estado de diagnóstico deveria ter sido removido: diag-state--${state}`)
  }
  for (const state of ['degraded', 'expired']) {
    assert.equal(css.includes(`.diag-badge--${state}`), false, `badge de diagnóstico deveria ter sido removido: diag-badge--${state}`)
  }
  for (const legacy of ['.diag-footer', '.footer-bar', '.footer-btn', '.legend-popover', '.diag-popover']) {
    assert.equal(css.includes(legacy), false, `CSS de rodapé deveria ter sido removido: ${legacy}`)
  }
  for (const state of ['done', 'canceled', 'current', 'pending', 'ok', 'warn', 'bad', 'live', 'error']) {
    assert.ok(css.includes(`.is-${state}`), `estado dinâmico ausente: is-${state}`)
  }

  for (const dynamicSource of [
    'bot-state-${cardTone}',
    'ctx-bar-${health}',
    'ctx-border-${tier}',
    'act-${esc(tone)}',
    'kb-dot-${column.tone}',
    'sb-${tone}'
  ]) {
    assert.ok(frame.includes(dynamicSource), `gerador dinâmico ausente no painel: ${dynamicSource}`)
  }

  for (const themeToken of [
    '--tf-bg: var(--orca-background',
    '--tf-card: var(--orca-card',
    '--tf-fg: var(--orca-foreground',
    '--tf-muted: var(--orca-muted-foreground',
    '--tf-border: var(--orca-border',
    '--orca-popover',
    '--orca-primary',
    '--orca-ring',
    'color-mix(in srgb'
  ]) {
    assert.ok(css.includes(themeToken), `token de tema claro/escuro ausente: ${themeToken}`)
  }
})

test('Regressão de faxina: legado órfão removido e sem duplicações sobrescritas', () => {
  const rules = parseRules(css)

  const removedTokens = [
    'tl-row', 'tl-rail', 'tl-circle', 'tl-glyph', 'tl-mini', 'tl-content', 'tl-head', 'tl-title',
    'tl-sub', 'tl-actions', 'tl-badge', 'tl-raw', 'tl-copy', 'tl-collapse-btn', 'tl-agent-icon',
    'exec-graph', 'exec-graph-block', 'exec-graph-head',
    'thread-item-task', 'thread-item-open', 'thread-item-ref', 'thread-item-title',
    'thread-exec-meta', 'thread-exec-id', 'thread-ago',
    'ctx-gauge', 'ctx-gauge-row', 'ctx-gauge-label', 'ctx-gauge-limit', 'ctx-gauge-fill', 'ctx-mark',
    'ctx-fill-ok', 'ctx-fill-warn', 'ctx-fill-bad',
    'rounds-row', 'rounds-note', 'rr-cache', 'rr-new', 'rr-peak-n', 'bot-rounds',
    'bot-summary', 'bot-summary-pill', 'bot-foot', 'bot-links',
    'desc-details', 'drawer-actions', 'worker-actions', 'filters-toggle', 'has-filters',
    'host-nb', 'pill.conn', 'mini-time', 'pills', 'tac-chips', 'bot-metrics',
    'bot-delegation-slot', 'bot-delegation-prefix', 'bot-delegation-pill',
    'bot-delegation-pill-worker', 'bot-delegation-pill-chat', 'bot-delegation-overflow'
  ]
  for (const token of removedTokens) {
    const pattern = token.startsWith('pill.')
      ? new RegExp(`\\.${token.replace('.', '\\.')}(?![-\\w])`)
      : new RegExp(`\\.${token}(?![-\\w])`)
    assert.equal(pattern.test(cleanCss), false, `legado órfão reintroduzido: .${token}`)
  }
  for (const pattern of [
    /\.ctx-fill-(ok|warn|bad)\b/,
    /\.mini-btn\.primary\b/,
    /\.tac-chip\.host-nb\b/,
    /\.bot-card\.needs\b/,
    /\.bot-card\.selected\b/,
    /\.bot-card\.dragging\s*\{/,
    /\.bot-card\.drop-target\b/,
    /\.bot-card-compact\s*\{/,
    /\.bot-head\s*\{/,
    /\.bot-role\s*\{/,
    /\.bot-items\s*\{/,
    /\.bot-metrics\s*\{/,
    /@media\s*\(max-width:\s*(600|440)px\)/
  ]) {
    assert.equal(pattern.test(cleanCss), false, `bloco legado/duplicado presente: ${pattern}`)
  }
  for (const token of ['--tf-ctx-warn', '--tf-token-miss-dark']) {
    assert.equal(cleanCss.includes(token), false, `variável órfã presente: ${token}`)
  }

  const seen = new Map<string, number>()
  for (const rule of rules) {
    if (rule.selector.startsWith('@keyframes')) continue
    const key = `${rule.container} || ${rule.selector}`
    seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  const duplicated = [...seen.entries()].filter(([, total]) => total > 1).map(([key]) => key)
  assert.deepEqual(duplicated, [], `seletores duplicados no mesmo contexto: ${duplicated.join('; ')}`)

  const startsWithRule = (selector: string): number =>
    (cleanCss.match(new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`, 'gm')) ?? []).length
  assert.equal(startsWithRule('.bot-card'), 1)
  assert.equal(startsWithRule('.bot-name'), 1)
  assert.equal(startsWithRule('.thread-legend'), 1)
  assert.equal(startsWithRule('.bot-home-prompt'), 1)
  assert.equal(startsWithRule('.bot-head'), 0)
  assert.equal(startsWithRule('.bot-metrics'), 0)
  assert.ok(rules.some((rule) => rule.container === '' && rule.selector === '.bot-card'))
})

test('Item 165 Opção B: CSS da pill inline e dropdown abaixo do header substitui a faixa full-width', () => {
  for (const selector of [
    '.bot-delegation-pill-slot',
    '.bot-delegation-toggle',
    '.bot-delegation-live-short',
    '.bot-delegation-dropdown-slot',
    '.bot-delegation-dropdown'
  ]) {
    assert.ok(cleanCss.includes(selector), `seletor ausente: ${selector}`)
  }
  for (const pattern of [
    /\.bot-delegation-slot(?![\w-])/,
    /\.bot-delegation-prefix(?![\w-])/,
    /\.pill\.bot-delegation-pill(?![\w-])/,
    /\.bot-delegation-overflow(?![\w-])/
  ]) {
    assert.equal(pattern.test(cleanCss), false, `seletor obsoleto da faixa full-width: ${pattern}`)
  }
})

function declarationsText(rules: CssRule[], selector: string, width = 920): string {
  return [...declarationsFor(rules, selector, width).entries()]
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ')
}

const AMBER_PATTERN = /--tf-(?:needs|needs-strong|token-miss|ctx-yellow|ctx-orange)\b|#f59e0b|#fbbf24|#fb923c|#b45309/i

test('Item 166 Proposta 1: tokens dos cards de bot (verde saudável, azul chat, roxo handoff, âmbar alerta, cinza ocioso)', () => {
  const tokens = declarationsFor(parseRules(css), ':root', 920)
  assert.equal(tokens.get('--tf-bot-green'), '#34d399')
  assert.equal(tokens.get('--tf-bot-green-strong'), '#6ee7b7')
  assert.match(tokens.get('--tf-bot-green-ink') ?? '', /var\(--tf-fg\)/)
  assert.equal(tokens.get('--tf-bot-home'), 'var(--tf-bot-green)')
  assert.equal(tokens.get('--tf-bot-home-ink'), 'var(--tf-bot-green-ink)')
  assert.equal(tokens.get('--tf-bot-worker'), 'var(--tf-bot-green)')
  assert.equal(tokens.get('--tf-bot-worker-ink'), 'var(--tf-bot-green-ink)')
  assert.equal(tokens.get('--tf-bot-chat'), '#60a5fa')
  assert.equal(tokens.get('--tf-bot-chat-strong'), '#93c5fd')
  assert.match(tokens.get('--tf-bot-chat-ink') ?? '', /var\(--tf-fg\)/)
  assert.equal(tokens.get('--tf-bot-handoff'), 'var(--tf-review)')
  assert.equal(tokens.get('--tf-bot-handoff-strong'), 'var(--tf-review-strong)')
  assert.match(tokens.get('--tf-bot-handoff-ink') ?? '', /var\(--tf-fg\)/)
  assert.equal(tokens.get('--tf-review'), '#a78bfa')
  assert.equal(tokens.get('--tf-review-strong'), '#d8b4fe')
  assert.match(tokens.get('--tf-review-ink') ?? '', /var\(--tf-fg\)/)
  assert.equal(tokens.get('--tf-bot-idle'), '#717682')
  assert.equal(tokens.get('--tf-bot-idle-ink'), 'var(--tf-muted)')
  assert.equal(tokens.get('--tf-needs'), '#f59e0b')
  assert.equal(tokens.get('--tf-needs-strong'), '#fbbf24')
  assert.equal(tokens.get('--tf-token-miss'), '#f59e0b')
  assert.equal(tokens.get('--tf-ctx-yellow'), '#fbbf24')
  assert.equal(tokens.get('--tf-ctx-orange'), '#fb923c')
  assert.equal(cleanCss.includes('--tf-bot-worker: #f59e0b'), false, 'worker não pode mais usar âmbar')
})

test('Item 166 Proposta 1: worker saudável é verde e zero âmbar/laranja em anel, ponto, borda, pílulas e subcard', () => {
  const rules = parseRules(css)
  const workerColorSelectors = [
    '.bot-card[data-activity-tone="worker"]',
    '.pill.bot-activity-pill-worker',
    '.bot-worker-sub-line',
    '.bot-worker-sub-tag',
    '.bot-worker-sub-open',
    '.bot-worker-sub-status',
    '.pill.st-worker-active',
    '.thread.st-worker-active',
    '.thread.st-worker-active::before',
    '.bot-card[data-activity-tone="worker"]:not(.bot-state-needs):not(.bot-state-blocked)'
  ]
  for (const selector of workerColorSelectors) {
    const text = declarationsText(rules, selector)
    assert.ok(text.length > 0, `regra verde ausente: ${selector}`)
    assert.equal(AMBER_PATTERN.test(text), false, `${selector} não pode conter âmbar/laranja`)
  }

  const cardTone = declarationsFor(rules, '.bot-card[data-activity-tone="worker"]', 920)
  assert.equal(cardTone.get('--bot-activity-color'), 'var(--tf-bot-worker)')
  assert.equal(cardTone.get('--bot-activity-ink'), 'var(--tf-bot-worker-ink)')
  assert.equal(
    declarationsFor(rules, '.bot-card[data-activity-tone="worker"]:not(.bot-state-needs):not(.bot-state-blocked)', 920).get('border-left-color'),
    'var(--tf-bot-worker)'
  )
  assert.equal(declarationsFor(rules, '.pill.bot-activity-pill-worker', 920).get('color'), 'var(--tf-bot-worker-ink)')
  assert.match(declarationsFor(rules, '.pill.bot-activity-pill-worker', 920).get('background') ?? '', /var\(--tf-bot-worker\)/)
  assert.match(declarationsFor(rules, '.pill.bot-activity-pill-worker', 920).get('border') ?? '', /var\(--tf-bot-worker\)/)
  assert.match(declarationsFor(rules, '.bot-worker-sub-line', 920).get('border-left') ?? '', /var\(--tf-bot-worker\)/)
  assert.match(declarationsFor(rules, '.bot-worker-sub-line', 920).get('background') ?? '', /var\(--tf-bot-worker\)/)
  assert.equal(declarationsFor(rules, '.bot-worker-sub-tag', 920).get('color'), 'var(--tf-bot-worker-ink)')
  assert.equal(declarationsFor(rules, '.bot-worker-sub-status', 920).get('color'), 'var(--tf-bot-worker-ink)')
  assert.equal(declarationsFor(rules, '.pill.st-worker-active', 920).get('color'), 'var(--tf-bot-worker-ink)')
  assert.match(declarationsFor(rules, '.pill.st-worker-active', 920).get('background') ?? '', /var\(--tf-bot-worker\)/)
  assert.equal(declarationsFor(rules, '.thread.st-worker-active', 920).get('border-left-color'), 'var(--tf-bot-worker)')
  assert.match(declarationsFor(rules, '.thread.st-worker-active', 920).get('background') ?? '', /var\(--tf-bot-worker\)/)
  assert.equal(declarationsFor(rules, '.thread.st-worker-active::before', 920).get('background'), 'var(--tf-bot-worker)')
  assert.match(declarationsText(rules, '.bot-card:not([data-activity-tone="idle"]) .bot-status-dot'), /var\(--bot-activity-color\)/)
  assert.match(declarationsText(rules, '.bot-card:not([data-activity-tone="idle"]) .bot-avatar-hit .avatar'), /var\(--bot-activity-color\)/)
})

test('Item 166 Proposta 1: delegação inline é roxa com mini-status verde/azul e avatar cinza quando só externa', () => {
  const rules = parseRules(css)
  const toggle = declarationsFor(rules, '.bot-delegation-toggle', 920)
  assert.match(toggle.get('border') ?? '', /var\(--tf-bot-handoff\)/)
  assert.match(toggle.get('background') ?? '', /var\(--tf-bot-handoff\)/)
  assert.equal(toggle.get('color'), 'var(--tf-bot-handoff-ink)')
  assert.equal(AMBER_PATTERN.test(declarationsText(rules, '.bot-delegation-toggle')), false)
  for (const selector of ['.bot-delegation-toggle:hover', '.bot-delegation-toggle[aria-expanded="true"]']) {
    const state = declarationsFor(rules, selector, 920)
    assert.equal(state.get('color'), 'var(--tf-bot-handoff-ink)')
    assert.equal(state.get('border-color'), 'var(--tf-bot-handoff)')
    assert.match(state.get('background') ?? '', /var\(--tf-bot-handoff\)/)
    assert.equal(AMBER_PATTERN.test(declarationsText(rules, selector)), false)
  }
  const dropdown = declarationsFor(rules, '.bot-delegation-dropdown', 920)
  assert.match(dropdown.get('border') ?? '', /var\(--tf-bot-handoff\)/)
  assert.match(dropdown.get('background') ?? '', /var\(--tf-bot-handoff\)/)
  assert.match(dropdown.get('box-shadow') ?? '', /var\(--tf-bot-handoff\)/)
  assert.equal(declarationsFor(rules, '.bot-delegation-arrow', 920).get('color'), 'var(--tf-bot-handoff-ink)')
  assert.equal(declarationsFor(rules, '.bot-delegation-chevron', 920).get('color'), 'var(--tf-bot-handoff-ink)')
  assert.equal(declarationsFor(rules, '.bot-delegation-live-short-worker', 920).get('color'), 'var(--tf-bot-worker-ink)')
  assert.equal(declarationsFor(rules, '.bot-delegation-live-short-chat', 920).get('color'), 'var(--tf-bot-chat-ink)')
  assert.equal(declarationsFor(rules, '.bot-delegation-live-status-worker', 920).get('color'), 'var(--tf-bot-worker-ink)')
  assert.equal(declarationsFor(rules, '.bot-delegation-live-status-chat', 920).get('color'), 'var(--tf-bot-chat-ink)')
  for (const selector of [
    '.bot-delegation-toggle',
    '.bot-delegation-toggle:hover',
    '.bot-delegation-toggle[aria-expanded="true"]',
    '.bot-delegation-arrow',
    '.bot-delegation-dropdown',
    '.bot-delegation-live-short-worker',
    '.bot-delegation-live-short-chat',
    '.bot-delegation-live-status-worker',
    '.bot-delegation-live-status-chat'
  ]) {
    const text = declarationsText(rules, selector)
    assert.ok(text.length > 0, `regra de delegação ausente: ${selector}`)
    assert.equal(AMBER_PATTERN.test(text), false, `${selector} não pode conter âmbar/laranja`)
  }
  const toggleText = declarationsText(rules, '.bot-delegation-toggle')
  assert.equal(/--tf-bot-worker/.test(toggleText), false, 'pill de delegação não deve herdar verde de worker')
  assert.equal(hasRule(rules, '.handoffs-bar'), false)
  assert.equal(hasRule(rules, '.handoff-pill'), false)
  assert.match(declarationsText(rules, '.bot-card.handoff-highlight'), /var\(--tf-review\)/)

  const idleCard = declarationsFor(rules, '.bot-card[data-activity-tone="idle"]', 920)
  assert.equal(idleCard.get('--bot-activity-color'), 'var(--tf-bot-idle)')
  assert.equal(idleCard.get('--bot-activity-ink'), 'var(--tf-bot-idle-ink)')
  assert.equal(declarationsFor(rules, '.bot-status-dot.st-idle', 920).get('background'), 'var(--tf-bot-idle)')
})

test('Item 166 Proposta 1: alertas reais permanecem âmbar/laranja e não colidem com worker saudável', () => {
  const rules = parseRules(css)
  const needs = declarationsFor(rules, '.bot-card.bot-state-needs', 920)
  assert.equal(needs.get('border-left-color'), 'var(--tf-needs, #f59e0b)')
  assert.match(declarationsText(rules, '.pill.miss-alert'), /var\(--tf-token-miss\)/)
  assert.match(declarationsText(rules, '.cache-hit-pill.is-warn'), /var\(--tf-needs\)/)
  assert.match(declarationsText(rules, '.ctx-pill.ctx-tone-yellow'), /var\(--tf-ctx-yellow\)/)
  assert.match(declarationsText(rules, '.ctx-pill.ctx-tone-orange'), /var\(--tf-ctx-orange\)/)
  assert.match(declarationsText(rules, '.bot-ctx-ring.ctx-tone-orange'), /var\(--tf-ctx-orange-ink\)/)
  for (const selector of [
    '.bot-card.bot-state-needs',
    '.pill.miss-alert',
    '.cache-hit-pill.is-warn',
    '.ctx-pill.ctx-tone-yellow',
    '.ctx-pill.ctx-tone-orange',
    '.bot-ctx-ring.ctx-tone-orange'
  ]) {
    const text = declarationsText(rules, selector)
    assert.ok(text.length > 0, `regra de alerta ausente: ${selector}`)
    assert.equal(/--tf-bot-(?:worker|home|chat|handoff)/.test(text), false, `${selector} não deve usar cor saudável`)
  }
  assert.equal(declarationsFor(rules, '.bot-card.bot-state-blocked', 920).get('border-left-color'), 'var(--tf-error, #ef4444)')
  assert.match(declarationsText(rules, '.pill.st-error'), /var\(--tf-error\)/)
})

test('Item 166 Proposta 1: Home verde, chat azul, contraste claro/escuro, responsivo e reduced-motion preservados', () => {
  const rules = parseRules(css)
  const homePill = declarationsFor(rules, '.pill.bot-activity-pill-home', 920)
  assert.equal(homePill.get('color'), 'var(--tf-bot-home-ink)')
  assert.match(homePill.get('background') ?? '', /var\(--tf-bot-home\)/)
  assert.match(homePill.get('border') ?? '', /var\(--tf-bot-home\)/)
  assert.equal(declarationsFor(rules, '.bot-card[data-activity-tone="home"]', 920).get('--bot-activity-color'), 'var(--tf-bot-home)')
  assert.equal(
    declarationsFor(rules, '.bot-card[data-activity-tone="home"]:not(.bot-state-needs):not(.bot-state-blocked)', 920).get('border-left-color'),
    'var(--tf-bot-home)'
  )

  const chatPill = declarationsFor(rules, '.pill.bot-activity-pill-chat', 920)
  assert.equal(chatPill.get('color'), 'var(--tf-bot-chat-ink)')
  assert.match(chatPill.get('background') ?? '', /var\(--tf-bot-chat\)/)
  assert.match(chatPill.get('border') ?? '', /var\(--tf-bot-chat\)/)
  assert.equal(declarationsFor(rules, '.bot-card[data-activity-tone="chat"]', 920).get('--bot-activity-color'), 'var(--tf-bot-chat)')
  assert.equal(
    declarationsFor(rules, '.bot-card[data-activity-tone="chat"]:not(.bot-state-needs):not(.bot-state-blocked)', 920).get('border-left-color'),
    'var(--tf-bot-chat)'
  )
  assert.match(declarationsText(rules, '.pill.st-chat-active'), /var\(--tf-bot-chat-ink\)/)
  assert.equal(
    declarationsFor(rules, '.bot-secondary-chat-row.bot-chat-parent-chat', 920).get('border'),
    '1px solid color-mix(in srgb, var(--tf-bot-chat) 38%, var(--tf-border))'
  )
  assert.equal(
    declarationsFor(rules, '.bot-secondary-chat-row.bot-chat-parent-handoff', 920).get('border'),
    '1px solid color-mix(in srgb, var(--tf-bot-handoff) 38%, var(--tf-border))'
  )
  assert.equal(declarationsFor(rules, '.bot-chat-children', 920).get('border-left'), '0')
  assert.match(
    declarationsFor(rules, '.bot-chat-children[data-chat-kind="chat"]', 920).get('--tf-tree-wire') ?? '',
    /var\(--tf-bot-chat\)/
  )
  assert.match(
    declarationsFor(rules, '.bot-chat-children[data-chat-kind="handoff"]', 920).get('--tf-tree-wire') ?? '',
    /var\(--tf-bot-handoff\)/
  )
  assert.match(declarationsText(rules, '.bot-secondary-chat-state.is-chat-active'), /var\(--tf-bot-chat-ink\)/)
  assert.match(
    declarationsText(rules, '.bot-secondary-chat-row[data-chat-kind="handoff"] .chat-origin-avatar'),
    /var\(--tf-bot-handoff\)/
  )
  assert.match(
    declarationsText(rules, '.bot-secondary-chat-row[data-chat-kind="chat"] .chat-origin-avatar'),
    /var\(--tf-bot-chat\)/
  )

  const tokens = declarationsFor(rules, ':root', 920)
  for (const name of ['--tf-bot-green-ink', '--tf-bot-chat-ink', '--tf-bot-handoff-ink', '--tf-review-ink']) {
    assert.match(tokens.get(name) ?? '', /color-mix\(in srgb, .*var\(--tf-fg\)\)/, `${name} deve adaptar contraste ao tema`)
  }
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'))
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\) and \(min-width: 0px\) \{[\s\S]*?\.bot-card:not\(\[data-activity-tone="idle"\]\) \.bot-status-dot,[\s\S]*?\.bot-activity-pill-pulse \{\s*animation: none;/s
  )
  assert.ok(
    rules.some(
      (rule) =>
        rule.container.includes('max-width: 440px') &&
        splitSelectors(rule.selector).includes('.bot-delegation-toggle')
    ),
    'pill de delegação deve manter regra responsiva de 440px'
  )
})

test('Item 172: Drawer em grid compacto 2 colunas, stepper 4 estágios e Finalizados com anéis semânticos', () => {
  const rules = parseRules(css)
  for (const obsolete of ['.prop-table', '.prop-row', '.prop-icon', '.prop-label', '.prop-value', '.flow-stepper', '.flow-step']) {
    assert.equal(hasRule(rules, obsolete), false, `seletor obsoleto do Drawer: ${obsolete}`)
  }
  for (const selector of [
    '.drawer-meta',
    '.drawer-stage-stepper',
    '.drawer-stage-step',
    '.drawer-stage-step.is-done',
    '.drawer-stage-step.is-current',
    '.drawer-stage-step.is-pending',
    '.drawer-meta-grid',
    '.drawer-meta-participants',
    '.drawer-meta-cell',
    '.drawer-meta-head',
    '.drawer-kpi-main',
    '.drawer-kpi-sub',
    '.drawer-next-banner',
    '.drawer-live-chip',
    '.drawer-telemetry-badge',
    '.drawer-status-running',
    '.drawer-done-preview',
    '.done-numbered-list',
    '.done-num',
    '.owner-engine',
    '.drawer-participant-step',
    '.drawer-participants-compact',
    '.drawer-meta-label',
    '.drawer-meta-value',
    '.drawer-participant-link',
    '.ci-pill.is-passing',
    '.ci-pill.is-failing',
    '.ci-pill.is-pending',
    '.done-participant-stack',
    '.done-participant-avatar',
    '.done-row-duration'
  ]) {
    assert.ok(hasRule(rules, selector), `regra nova do Drawer/Finalizados ausente: ${selector}`)
  }
  const grid = declarationsFor(rules, '.drawer-meta-grid', 420)
  assert.equal(grid.get('grid-template-columns'), 'repeat(2, minmax(0, 1fr))')
  assert.equal(grid.get('min-width'), '0')
  const cell = declarationsFor(rules, '.drawer-meta-cell', 420)
  assert.equal(cell.get('min-width'), '0')
  assert.equal(cell.get('overflow-wrap'), 'anywhere')
  const value = declarationsFor(rules, '.drawer-meta-value', 420)
  assert.equal(value.get('min-width'), '0')
  assert.equal(value.get('flex-wrap'), 'wrap')
  const participantsCell = declarationsFor(rules, '.drawer-meta-participants', 420)
  assert.equal(participantsCell.get('grid-column'), undefined)
  assert.equal(participantsCell.get('min-width'), '0')
  const nextBanner = declarationsFor(rules, '.drawer-next-banner', 420)
  assert.equal(nextBanner.get('min-width'), '0')
  assert.equal(nextBanner.get('overflow-wrap'), 'anywhere')
  const doneNum = declarationsFor(rules, '.done-num', 420)
  assert.equal(doneNum.get('flex'), '0 0 auto')
  const ownerEngine = declarationsFor(rules, '.owner-engine', 420)
  assert.equal(ownerEngine.get('white-space'), 'nowrap')
  assert.equal(ownerEngine.get('flex-shrink'), '0')
  assert.equal(ownerEngine.get('overflow-wrap'), 'normal')
  assert.equal(ownerEngine.get('word-break'), 'normal')
  const participantStep = declarationsFor(rules, '.drawer-participant-step', 420)
  assert.equal(participantStep.get('display'), 'inline-flex')
  assert.equal(participantStep.get('flex-wrap'), undefined)
  assert.equal(participantStep.get('min-width'), '0')
  assert.equal(hasRule(rules, '.drawer-participants-session'), false, 'seletor obsoleto de participantes')
  const participantsCompact = declarationsFor(rules, '.drawer-participants-compact', 420)
  assert.equal(participantsCompact.get('display'), 'flex')
  assert.equal(participantsCompact.get('flex-wrap'), 'wrap')
  assert.equal(participantsCompact.get('min-width'), '0')
  assert.equal(participantsCompact.get('max-width'), '100%')
  const toneTokens: Array<[string, string]> = [
    ['.done-participant-avatar.tone-blue .avatar', 'var(--tf-bot-chat)'],
    ['.done-participant-avatar.tone-green .avatar', 'var(--tf-bot-green)'],
    ['.done-participant-avatar.tone-purple .avatar', 'var(--tf-bot-handoff)'],
    ['.done-participant-avatar.tone-amber .avatar', 'var(--tf-needs)'],
    ['.done-participant-avatar.tone-idle .avatar', 'var(--tf-bot-idle)'],
    ['.drawer-participant[data-participant-tone="blue"] .avatar', 'var(--tf-bot-chat)'],
    ['.drawer-participant[data-participant-tone="green"] .avatar', 'var(--tf-bot-green)'],
    ['.drawer-participant[data-participant-tone="purple"] .avatar', 'var(--tf-bot-handoff)'],
    ['.drawer-participant[data-participant-tone="amber"] .avatar', 'var(--tf-needs)'],
    ['.drawer-participant[data-participant-tone="idle"] .avatar', 'var(--tf-bot-idle)']
  ]
  for (const [selector, token] of toneTokens) {
    assert.ok(
      (declarationsFor(rules, selector, 420).get('box-shadow') ?? '').includes(token),
      `${selector} deve usar ${token}`
    )
  }
})

test('Item 173: árvore limpa com fio 1.5px, ramo 16px, dot verde/âmbar e subcards 1px sem borda grossa', () => {
  const rules = parseRules(css)
  const tokens = declarationsFor(rules, ':root', 920)
  assert.equal(tokens.get('--tf-tree-wire-x'), '18px')
  assert.equal(tokens.get('--tf-tree-dot-healthy'), '#34d399')
  assert.equal(tokens.get('--tf-tree-dot-alert'), '#f59e0b')

  for (const [selector, color] of [
    ['.bot-secondary-chat-row.bot-chat-parent-handoff', 'var(--tf-bot-handoff)'],
    ['.bot-secondary-chat-row.bot-chat-parent-chat', 'var(--tf-bot-chat)']
  ] as const) {
    const declarations = declarationsFor(rules, selector, 920)
    assert.equal(declarations.get('border'), `1px solid color-mix(in srgb, ${color} 38%, var(--tf-border))`)
    assert.equal(declarations.get('border-left'), undefined)
    assert.equal(/2\.5px|3px/.test(declarationsText(rules, selector)), false)
  }
  const baseParent = declarationsFor(rules, '.bot-secondary-chat-row', 920)
  assert.equal(baseParent.get('border'), '1px solid var(--tf-border)')
  assert.equal(baseParent.get('border-left'), undefined)

  const children = declarationsFor(rules, '.bot-chat-children', 920)
  assert.equal(children.get('border-left'), '0')
  assert.equal(children.get('position'), 'relative')
  assert.equal(children.get('margin'), '6px 0 0 0')
  assert.equal(children.get('padding-left'), '0')
  for (const [kind, color] of [
    ['handoff', 'var(--tf-bot-handoff)'],
    ['chat', 'var(--tf-bot-chat)']
  ] as const) {
    const kindRule = declarationsFor(rules, `.bot-chat-children[data-chat-kind="${kind}"]`, 920)
    assert.equal(kindRule.get('--tf-tree-wire'), `color-mix(in srgb, ${color} 55%, transparent)`)
    assert.equal(kindRule.get('border-left'), undefined)
  }

  const child = declarationsFor(rules, '.bot-chat-child', 920)
  assert.equal(child.get('padding-left'), 'calc(var(--tf-tree-wire-x) + 16px)')
  assert.equal(child.get('position'), 'relative')
  const wire = declarationsFor(rules, '.bot-chat-child::before', 920)
  assert.equal(wire.get('width'), '1.5px')
  assert.equal(wire.get('background'), 'var(--tf-tree-wire)')
  assert.equal(wire.get('left'), 'calc(var(--tf-tree-wire-x) - 0.75px)')
  assert.equal(wire.get('top'), '0')
  assert.equal(wire.get('bottom'), '-6px')
  const lastWire = declarationsFor(rules, '.bot-chat-child.is-last::before', 920)
  assert.equal(lastWire.get('bottom'), 'auto')
  assert.equal(lastWire.get('height'), '18px')
  const branch = declarationsFor(rules, '.bot-chat-child::after', 920)
  assert.equal(branch.get('width'), '16px')
  assert.equal(branch.get('height'), '1.5px')
  assert.equal(branch.get('left'), 'var(--tf-tree-wire-x)')
  assert.equal(branch.get('top'), '17.25px')
  assert.equal(branch.get('background'), 'var(--tf-tree-wire)')

  const dot = declarationsFor(rules, '.bot-chat-dot', 920)
  assert.equal(dot.get('width'), '8px')
  assert.equal(dot.get('height'), '8px')
  assert.equal(dot.get('top'), '14px')
  assert.equal(dot.get('left'), 'calc(var(--tf-tree-wire-x) - 4px)')
  assert.equal(dot.get('background'), 'var(--tf-tree-dot-color, var(--tf-tree-dot-healthy))')
  assert.equal(
    declarationsFor(rules, '.bot-chat-child[data-tree-tone="healthy"]', 920).get('--tf-tree-dot-color'),
    'var(--tf-tree-dot-healthy)'
  )
  assert.equal(
    declarationsFor(rules, '.bot-chat-child[data-tree-tone="alert"]', 920).get('--tf-tree-dot-color'),
    'var(--tf-tree-dot-alert)'
  )

  const linkedCard = declarationsFor(rules, '.bot-chat-children .thread.is-worker-linked', 920)
  assert.equal(linkedCard.get('border'), '1px solid var(--tf-tree-card-border, var(--tf-border))')
  assert.equal(linkedCard.get('border-left'), undefined)
  assert.equal(linkedCard.get('border-radius'), '8px')
  assert.equal(linkedCard.get('background'), 'var(--tf-tree-card-bg, transparent)')
  assert.equal(declarationsFor(rules, '.bot-chat-children .thread.is-worker-linked::before', 920).get('display'), 'none')
  const healthyCard = declarationsFor(rules, '.bot-chat-child[data-tree-tone="healthy"] .thread.is-worker-linked', 920)
  assert.match(healthyCard.get('--tf-tree-card-border') ?? '', /var\(--tf-bot-green\) 38%/)
  assert.match(healthyCard.get('--tf-tree-card-bg') ?? '', /var\(--tf-bot-green\) 7%/)
  const alertCard = declarationsFor(rules, '.bot-chat-child[data-tree-tone="alert"] .thread.is-worker-linked', 920)
  assert.match(alertCard.get('--tf-tree-card-border') ?? '', /var\(--tf-needs\) 55%/)
  assert.match(alertCard.get('--tf-tree-card-bg') ?? '', /var\(--tf-needs\) 10%/)
  const treeCardText = declarationsText(rules, '.bot-chat-child[data-tree-tone="alert"] .thread.is-worker-linked')
  assert.equal(/--tf-bot-(?:green|worker|chat|handoff)/.test(treeCardText), false)

  assert.equal(declarationsFor(rules, '.bot-chat-children', 420).get('--tf-tree-wire-x'), '16px')
  assert.equal(declarationsFor(rules, '.thread', 920).get('border-left'), '2px solid var(--tf-border)')
  assert.equal(
    declarationsFor(rules, '.thread.is-worker-active', 920).get('border-left-color'),
    'var(--tf-bot-worker)'
  )
  assert.equal(hasRule(rules, '.thread.is-worker-linked'), false)
})

test('Item 175: header de Handoff roxo, anel do remetente e Tarefas com largura total', () => {
  const rules = parseRules(css)
  const handoffCard = declarationsFor(rules, '.bot-card[data-activity-tone="handoff"]', 920)
  assert.equal(handoffCard.get('--bot-activity-color'), 'var(--tf-bot-handoff)')
  assert.equal(handoffCard.get('--bot-activity-ink'), 'var(--tf-bot-handoff-ink)')
  assert.equal(
    declarationsFor(
      rules,
      '.bot-card[data-activity-tone="handoff"]:not(.bot-state-needs):not(.bot-state-blocked)',
      920
    ).get('border-left-color'),
    'var(--tf-bot-handoff)'
  )
  const handoffPill = declarationsFor(rules, '.pill.bot-activity-pill-handoff', 920)
  assert.equal(handoffPill.get('color'), 'var(--tf-bot-handoff-ink)')
  assert.match(handoffPill.get('background') ?? '', /var\(--tf-bot-handoff\)/)
  assert.match(handoffPill.get('border') ?? '', /var\(--tf-bot-handoff\)/)

  assert.match(
    css,
    /\.bot-card \.bot-avatar-hit\.bot-avatar-needs \.avatar,\s*\.bot-card:not\(\[data-activity-tone="idle"\]\) \.bot-avatar-hit\.bot-avatar-needs \.avatar\s*\{[^}]*box-shadow:\s*0 0 0 2px var\(--tf-needs\), 0 0 0 4px color-mix\(in srgb, var\(--tf-needs\) 22%, transparent\);[^}]*animation:\s*none;/s
  )

  for (const selector of [
    '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-origin-link .chat-origin-avatar',
    '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-origin-static .chat-origin-avatar'
  ]) {
    const ring = declarationsFor(rules, selector, 920)
    assert.match(ring.get('box-shadow') ?? '', /var\(--tf-bot-handoff\)/, `${selector} precisa de anel roxo`)
    assert.equal(/--tf-bot-green|--tf-bot-worker/.test(ring.get('box-shadow') ?? ''), false)
  }
  for (const selector of [
    '.bot-secondary-chat-row[data-chat-kind="chat"] .bot-secondary-chat-origin-link .chat-origin-avatar',
    '.bot-secondary-chat-row[data-chat-kind="chat"] .bot-secondary-chat-origin-static .chat-origin-avatar'
  ]) {
    const ring = declarationsFor(rules, selector, 920)
    assert.match(ring.get('box-shadow') ?? '', /var\(--tf-bot-chat\)/, `${selector} precisa de anel azul`)
  }

  const list = declarationsFor(rules, '.task-checklist-list', 920)
  assert.equal(list.get('width'), '100%')
  const item = declarationsFor(rules, '.task-checklist-item', 920)
  assert.equal(item.get('width'), '100%')
  const text = declarationsFor(rules, '.task-checklist-text', 920)
  assert.equal(text.get('width'), '100%')
  assert.equal(text.get('white-space'), 'normal')
  assert.equal(text.get('overflow-wrap'), 'anywhere')
})

test('Item 176: limpa seletores Handoff obsoletos, L1 flex sem colisão e Tarefas alinhadas ao worker', () => {
  const rules = parseRules(css)
  for (const obsolete of [
    '.handoffs-bar',
    '.handoffs-bar-label',
    '.handoffs-bar-pills',
    '.handoff-pill',
    '.handoff-pill.is-active',
    '.handoff-item-badge',
    '.handoff-bot',
    '.handoff-bot-name',
    '.handoff-avatar.avatar',
    '.thread-head-badges',
    '.bot-secondary-chat-origin-link:hover .bot-secondary-chat-tag',
    '.bot-secondary-chat-origin .bot-secondary-chat-tag',
    '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-tag'
  ]) {
    assert.equal(hasRule(rules, obsolete), false, `seletor obsoleto deveria sumir: ${obsolete}`)
  }
  const row1Title = declarationsFor(rules, '.thread-row-1 .thread-title-row', 420)
  assert.equal(row1Title.get('flex'), '1 1 auto')
  assert.equal(row1Title.get('min-width'), '0')
  const row1Meta = declarationsFor(rules, '.thread-row-1 .thread-head-meta', 420)
  assert.equal(row1Meta.get('flex-shrink'), '0')
  assert.equal(declarationsFor(rules, '.thread-state', 420).get('flex-shrink'), '0')
  assert.equal(declarationsFor(rules, '.thread-row', 420).get('gap'), '6px')
  assert.equal(declarationsFor(rules, '.thread-row', 420).get('min-width'), '0')

  assert.equal(
    declarationsFor(rules, '.pa-bot-list .thread.session > .task-checklist-slot.bot-chat-tasks-aligned', 920).get('margin-left'),
    'calc(var(--tf-tree-wire-x) + 16px)'
  )
  assert.equal(
    declarationsFor(rules, '.pa-bot-list .bot-card > .task-checklist-slot.bot-chat-tasks-aligned', 920).get('margin-left'),
    'calc(38px + var(--tf-tree-wire-x) + 16px)'
  )
  assert.equal(
    declarationsFor(rules, '.pa-bot-list .bot-card > .task-checklist-slot.bot-chat-tasks-aligned', 560).get('margin-left'),
    'calc(var(--tf-tree-wire-x) + 16px)'
  )
  assert.equal(
    declarationsFor(rules, '.pa-bot-list .thread.session > .task-checklist-slot.bot-chat-tasks-aligned', 420).get('margin-left'),
    '32px'
  )
  assert.equal(
    declarationsFor(rules, '.pa-bot-list .bot-card > .task-checklist-slot.bot-chat-tasks-aligned', 420).get('margin-left'),
    '32px'
  )
})

test('Item 179 Opção 3: Cadeia Macro + Gantt substituem o SVG antigo com tokens de tema e zero seletores órfãos', () => {
  const rules = parseRules(css)
  for (const selector of [
    '.exec-graph-chain',
    '.exec-graph-chain-chip',
    '.exec-graph-chain-arrow',
    '.exec-graph-chain-avatar .avatar',
    '.exec-graph-gantt',
    '.exec-graph-gantt-axis',
    '.exec-graph-gantt-axis-track',
    '.exec-graph-gantt-tick',
    '.exec-graph-gantt-row',
    '.exec-graph-gantt-track',
    '.exec-graph-gantt-bar',
    '.exec-graph-gantt-phases',
    '.exec-graph-gantt-phase',
    '.exec-graph-gantt-pause'
  ]) {
    assert.ok(hasRule(rules, selector), `regra Opção 3 ausente: ${selector}`)
  }
  for (const obsolete of [
    '.exec-graph-svg',
    '.exec-graph-link',
    '.exec-graph-edge',
    '.exec-graph-arrow',
    '.exec-graph-edge-label',
    '.exec-graph-node',
    '.exec-graph-node-box',
    '.exec-graph-node-halo',
    '.exec-graph-node-avatar-bg',
    '.exec-graph-node-avatar-fallback',
    '.exec-graph-node-avatar-img',
    '.exec-graph-node-initial',
    '.exec-graph-node-name',
    '.exec-graph-node-role',
    '.exec-graph-node-badge',
    '.exec-graph-node-sub',
    '.exec-graph-node-bar-track',
    '.exec-graph-node-bar-fill',
    '.exec-graph-node.is-selected .exec-graph-node-box'
  ]) {
    assert.equal(hasRule(rules, obsolete), false, `seletor SVG obsoleto ainda presente: ${obsolete}`)
  }
  const themeTones: Array<[string, string]> = [
    ['.exec-graph-chain-chip[data-tone="blue"]', 'var(--tf-bot-chat)'],
    ['.exec-graph-gantt-phase[data-tone="purple"]', 'var(--tf-bot-handoff)'],
    ['.exec-graph-gantt-row[data-tone="green"]', 'var(--tf-bot-green)'],
    ['.exec-graph-gantt-row[data-tone="amber"]', 'var(--tf-needs)'],
    ['.exec-graph-gantt-row[data-tone="idle"]', 'var(--tf-bot-idle)']
  ]
  for (const [selector, token] of themeTones) {
    assert.ok(
      declarationsText(rules, selector, 420).includes(token),
      `${selector} deve usar ${token}`
    )
  }
  const gantt = declarationsFor(rules, '.exec-graph-gantt', 420)
  assert.equal(gantt.get('background'), 'var(--tf-card)')
  assert.equal(gantt.get('min-width'), '0')
  const chain = declarationsFor(rules, '.exec-graph-chain', 420)
  assert.equal(chain.get('background'), 'var(--tf-card)')
  assert.equal(chain.get('flex-wrap'), 'wrap')
  const row = declarationsFor(rules, '.exec-graph-gantt-row', 420)
  assert.equal(row.get('min-width'), '0')
  assert.match(row.get('grid-template-columns') ?? '', /minmax\(64px,\s*112px\)/)
  assert.equal(declarationsFor(rules, '.exec-graph-gantt-track', 420).get('min-width'), '0')
  assert.equal(declarationsFor(rules, '.exec-graph-gantt-track', 420).get('position'), 'relative')
  const bar = declarationsFor(rules, '.exec-graph-gantt-bar', 420)
  assert.equal(bar.get('position'), 'absolute')
  assert.equal(bar.get('background'), 'var(--exec-graph-tone)')
  assert.equal(declarationsFor(rules, '.exec-graph-gantt-bar.is-alert', 420).get('background'), 'var(--tf-needs)')
  assert.equal(declarationsFor(rules, '.exec-graph-chain-chip', 420).get('min-width'), '0')
})
