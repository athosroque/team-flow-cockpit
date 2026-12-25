import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
const frame = readFileSync(resolve(import.meta.dirname, 'panel-frame.ts'), 'utf8')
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
    assert.ok(css.includes(`.diag-state--${state}`), `estado de diagnóstico ausente: diag-state--${state}`)
  }
  for (const state of ['degraded', 'expired']) {
    assert.ok(css.includes(`.diag-badge--${state}`), `badge de diagnóstico ausente: diag-badge--${state}`)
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
