import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { itemCompositeKey } from './data/view-helpers'
import type {
  BotNode,
  ItemInsights,
  TaskFlowItem,
  TelemetrySnapshot
} from './types'

const NOW = Date.UTC(2026, 11, 24, 15, 0, 0)

type MockListener = (event: any) => void

function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

class MockElement {
  id = ''
  dataset: Record<string, string> = {}
  attributes = new Set<string>()
  parentElement: MockElement | null = null
  innerHTML = ''
  textContent = ''
  title = ''
  className = ''
  hidden = false
  disabled = false
  firstElementChild: MockElement | null = null
  style: Record<string, string> = {}
  value = ''
  listeners = new Map<string, MockListener[]>()
  classList = {
    add: () => undefined,
    remove: () => undefined,
    toggle: () => undefined,
    contains: () => false
  }

  constructor(options: { id?: string; dataset?: Record<string, string>; className?: string } = {}) {
    this.id = options.id ?? ''
    this.dataset = { ...(options.dataset ?? {}) }
    this.className = options.className ?? ''
    for (const key of Object.keys(this.dataset)) {
      this.attributes.add(`data-${camelToKebab(key)}`)
    }
  }

  addEventListener(type: string, listener: MockListener): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(): void {
    return undefined
  }

  dispatch(type: string, event: any): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name)
  }

  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? '' : null
  }

  setAttribute(name: string, value: string): void {
    this.attributes.add(name)
    ;(this as unknown as Record<string, unknown>)[name] = value
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name)
  }

  querySelector(): MockElement | null {
    return null
  }

  querySelectorAll(): MockElement[] {
    return []
  }

  closest(selector: string): MockElement | null {
    const parts = selector
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    for (let node: MockElement | null = this; node; node = node.parentElement) {
      if (parts.some((part) => node?.matchesSelector(part))) return node
    }
    return null
  }

  matchesSelector(selector: string): boolean {
    if (selector === '*') return true
    const attributeMatch = /^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i.exec(selector)
    if (attributeMatch) {
      if (!this.attributes.has(attributeMatch[1])) return false
      if (attributeMatch[2] === undefined) return true
      const property = attributeMatch[1]
        .slice(5)
        .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
      return String((this as unknown as Record<string, unknown>)[property] ?? '') === attributeMatch[2]
    }
    if (selector.startsWith('#')) return this.id === selector.slice(1)
    if (selector.startsWith('.')) {
      return this.className.split(/\s+/).includes(selector.slice(1))
    }
    return false
  }

  appendChild(): void {
    return undefined
  }

  remove(): void {
    return undefined
  }

  contains(): boolean {
    return false
  }

  focus(): void {
    return undefined
  }
}

function makeBot(): BotNode {
  return {
    id: 'bot-team',
    name: 'Team lead-3D',
    folder: 'team-lead',
    roleLabel: 'Coordenação',
    fullRoleLabel: 'Coordenação',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 4,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
}

function makeItem(
  number: number,
  title: string,
  overrides: Partial<TaskFlowItem> = {}
): TaskFlowItem {
  return {
    number,
    title,
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    currentStage: 'autor',
    nextStepLabel: 'Validar entrega',
    status: 'in-progress',
    progressPct: 60,
    linkedDispatches: [],
    updatedAtMs: NOW,
    createdAtMs: NOW - 3_600_000,
    ...overrides
  }
}

function makeSnapshot(): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 1,
    language: 'pt-BR',
    bots: [makeBot()],
    sessionBots: {},
    items: [
      makeItem(143, 'Exibir insights no Drawer', {
        linkedDispatches: ['ctx_a1', 'ctx_b2'],
        tasks: {
          done: 1,
          total: 2,
          currentTitle: 'Revisar insights',
          steps: [
            { title: 'Implementar', status: 'done' },
            { title: 'Validar', status: 'in_progress' }
          ],
          updatedAtMs: NOW,
          source: 'update_steps'
        }
      }),
      makeItem(144, 'Item antigo sem dados', { updatedAtMs: NOW }),
      makeItem(145, 'Item lento A', {
        linkedDispatches: ['ctx_race_a'],
        updatedAtMs: NOW
      }),
      makeItem(146, 'Item rápido B', {
        linkedDispatches: ['ctx_race_b'],
        updatedAtMs: NOW
      }),
      makeItem(147, 'Item com falha de telemetria', { updatedAtMs: NOW }),
      makeItem(148, 'Item com RPC legada', { updatedAtMs: NOW })
    ],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function unavailableTimeBuckets(): ItemInsights['time'] {
  return {
    buckets: [
      { key: 'workers', intervalCount: 0, unavailable: true },
      { key: 'validator', intervalCount: 0, unavailable: true },
      { key: 'ci', intervalCount: 0, unavailable: true },
      { key: 'coordination', intervalCount: 0, unavailable: true }
    ],
    overlapsResolvedByUnion: false
  }
}

function emptyInsights(itemNumber: number, overrides: Partial<ItemInsights> = {}): ItemInsights {
  return {
    itemNumber,
    found: false,
    generatedAtMs: NOW,
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: unavailableTimeBuckets(),
    ...overrides
  }
}

function overlapInsights146(): ItemInsights {
  return {
    itemNumber: 146,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: {
      windowStartMs: NOW - 100_000,
      windowEndMs: NOW,
      totalMs: 100_000,
      buckets: [
        { key: 'workers', ms: 65_000, pct: 65, intervalCount: 1 },
        { key: 'validator', ms: 30_000, pct: 30, intervalCount: 1 },
        { key: 'ci', ms: 20_000, pct: 20, intervalCount: 1 },
        { key: 'coordination', intervalCount: 0, unavailable: true }
      ],
      overlapsResolvedByUnion: true
    }
  }
}

function fullInsights143(): ItemInsights {
  return {
    itemNumber: 143,
    found: true,
    generatedAtMs: NOW,
    unavailable: ['antigravity-skills', 'opencode-db'],
    workers: {
      total: 2,
      highContextCount: 1,
      items: [
        {
          dispatchId: 'ctx_a1',
          stageLabel: 'Estágio 1/3',
          title: 'Implementar bloco de insights',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'max',
          status: 'completed',
          durationMs: 3_600_000,
          peakContextTokens: 310_000,
          contextLimit: 1_000_000,
          contextAlert: true,
          tokensTotal: 430_000,
          source: 'item-link'
        },
        {
          dispatchId: 'ctx_b2',
          stageLabel: 'Micro-fix',
          title: 'Ajustar CSS responsivo',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'high',
          status: 'completed',
          durationMs: 754_000,
          peakContextTokens: 82_000,
          contextAlert: false,
          source: 'origin-ref'
        }
      ]
    },
    triage: {
      found: true,
      sourceEventIds: [11, 12],
      profile: 'M',
      scout: 'skipped',
      strategy: 'paralelo com validador dedicado; revisão local antes do merge',
      stages: [
        {
          index: 1,
          title: 'Implementar view browser-safe',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'max',
          skillsPrescribed: ['clean-code'],
          status: 'concluído'
        },
        {
          index: 2,
          title: 'Validar integração no Drawer',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'high',
          skillsPrescribed: ['testing-patterns'],
          status: 'em andamento'
        }
      ]
    },
    skills: {
      prescribed: [{ name: 'clean-code', source: 'manifesto' }],
      read: [],
      comparison: [
        {
          name: 'clean-code',
          status: 'read',
          prescribedBy: ['task-spec', 'manifesto'],
          readCount: 2,
          truncated50k: false,
          partial: true,
          maxOutputBytes: 15_000,
          sourceTools: ['read']
        },
        {
          name: 'frontend-design',
          status: 'read',
          prescribedBy: ['task-spec'],
          readCount: 1,
          truncated50k: true,
          partial: false,
          maxOutputBytes: 54_000,
          sourceTools: ['read']
        },
        {
          name: 'verify-changes',
          status: 'unread',
          prescribedBy: ['manifesto'],
          readCount: 0,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 0,
          sourceTools: []
        },
        {
          name: 'orca-cli',
          status: 'extra',
          prescribedBy: [],
          readCount: 1,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 8_000,
          sourceTools: ['skill']
        }
      ],
      longReads: [
        {
          sessionId: 's1',
          path: 'C:\\home\\athos\\repo\\docs\\CODEBASE_MAP.md',
          outputBytes: 54_272,
          truncated50k: true
        },
        {
          sessionId: 's2',
          path: 'C:\\Users\\athos\\.agents\\skills\\frontend-design\\SKILL.md',
          outputBytes: 33_792,
          truncated50k: false
        }
      ]
    },
    time: {
      windowStartMs: NOW - 6_000_000,
      windowEndMs: NOW,
      totalMs: 6_000_000,
      buckets: [
        { key: 'workers', ms: 4_338_000, pct: 72.3, intervalCount: 2 },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', ms: 1_662_000, pct: 27.7, intervalCount: 1 }
      ],
      overlapsResolvedByUnion: true
    }
  }
}

function fastInsights146(): ItemInsights {
  return {
    itemNumber: 146,
    found: true,
    generatedAtMs: NOW,
    workers: {
      total: 1,
      highContextCount: 0,
      items: [
        {
          dispatchId: 'ctx_race_b',
          stageLabel: 'Rápido',
          title: 'Responder rápido',
          model: 'openai/gpt-5-codex',
          effort: 'high',
          durationMs: 60_000,
          peakContextTokens: 12_000,
          contextAlert: false,
          source: 'input'
        }
      ]
    },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: {
      windowStartMs: NOW - 100_000,
      windowEndMs: NOW,
      totalMs: 100_000,
      buckets: [
        { key: 'workers', ms: 40_000, pct: 40, intervalCount: 1 },
        { key: 'validator', ms: 20_000, pct: 20, intervalCount: 1 },
        { key: 'ci', ms: 10_000, pct: 10, intervalCount: 1 },
        { key: 'coordination', ms: 30_000, pct: 30, intervalCount: 1 }
      ],
      overlapsResolvedByUnion: false
    }
  }
}

function slowInsights145(): ItemInsights {
  return {
    itemNumber: 145,
    found: true,
    generatedAtMs: NOW,
    workers: {
      total: 1,
      highContextCount: 0,
      items: [
        {
          dispatchId: 'ctx_race_a',
          stageLabel: 'SLOW_MARKER_145',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'max',
          durationMs: 120_000,
          peakContextTokens: 20_000,
          contextAlert: false,
          source: 'input'
        }
      ]
    },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: {
      totalMs: 120_000,
      buckets: [{ key: 'workers', ms: 120_000, pct: 100, intervalCount: 1 }],
      overlapsResolvedByUnion: false
    }
  }
}

interface Harness {
  root: MockElement
  drawer: MockElement
  requests: Array<{ name: string; input: any }>
  responders: Map<number, (input: any) => unknown>
  flush: (turns?: number) => Promise<void>
  openItem: (item: TaskFlowItem) => void
  closeDrawer: () => void
  updateSnapshot: (patch?: Partial<TelemetrySnapshot>) => Promise<void>
  currentSnapshot: () => TelemetrySnapshot
}

let harnessPromise: Promise<Harness> | null = null

function getHarness(): Promise<Harness> {
  if (!harnessPromise) harnessPromise = createHarness()
  return harnessPromise
}

async function createHarness(): Promise<Harness> {
  const root = new MockElement({ id: 'root' })
  const drawer = new MockElement({ id: 'drawer' })
  const backdrop = new MockElement({ id: 'drawer-backdrop' })
  drawer.hidden = true
  backdrop.hidden = true
  const elements = new Map<string, MockElement>([
    ['root', root],
    ['drawer', drawer],
    ['drawer-backdrop', backdrop]
  ])
  const documentMock = {
    hidden: true,
    activeElement: null,
    body: new MockElement(),
    documentElement: { style: { setProperty: () => undefined } },
    getElementById: (id: string) => elements.get(id) ?? null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    createElement: () => new MockElement(),
    getSelection: () => null,
    execCommand: () => false
  }
  const windowMock = {
    location: { search: '' },
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }
  let currentSnapshot = makeSnapshot()
  const requests: Array<{ name: string; input: any }> = []
  const responders = new Map<number, (input: any) => unknown>()
  const pluginListeners = new Map<string, MockListener[]>()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string, input?: any) => {
        requests.push({ name, input })
        if (name === 'snapshot:initial' || name === 'snapshot:refresh') return currentSnapshot
        if (name === 'action:item-insights') {
          const responder = responders.get(input?.itemNumber)
          return responder ? responder(input) : undefined
        }
        return undefined
      },
      on: (type: string, listener: MockListener) => {
        const list = pluginListeners.get(type) ?? []
        list.push(listener)
        pluginListeners.set(type, list)
        return { dispose: () => undefined }
      }
    }
  }
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  const flush = async (turns = 12): Promise<void> => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
  }
  await import('./panel-frame.ts')
  for (let turn = 0; turn < 20 && !root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return {
    root,
    drawer,
    requests,
    responders,
    flush,
    openItem: (item: TaskFlowItem) => {
      const key = itemCompositeKey(item, currentSnapshot.bots)
      root.dispatch('click', { target: new MockElement({ dataset: { openItem: key } }) })
    },
    closeDrawer: () => {
      drawer.dispatch('click', {
        target: new MockElement({ dataset: { closeDrawer: '1' } }),
        stopPropagation: () => undefined
      })
    },
    updateSnapshot: async (patch: Partial<TelemetrySnapshot> = {}) => {
      const next: TelemetrySnapshot = {
        ...currentSnapshot,
        ...patch,
        generatedAtMs: NOW + (currentSnapshot.revision + 1) * 1000,
        revision: currentSnapshot.revision + 1
      }
      currentSnapshot = next
      for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
      await flush()
    },
    currentSnapshot: () => currentSnapshot
  }
}

async function prepareTest(): Promise<Harness> {
  const harness = await getHarness()
  if (!harness.drawer.hidden) harness.closeDrawer()
  harness.responders.clear()
  harness.requests.length = 0
  if (harness.currentSnapshot().language !== 'pt-BR') {
    await harness.updateSnapshot({ language: 'pt-BR' })
    harness.requests.length = 0
  }
  return harness
}

function findItem(harness: Harness, number: number): TaskFlowItem {
  const item = harness.currentSnapshot().items.find((entry) => entry.number === number)
  assert.ok(item, `item ${number} deveria existir no snapshot`)
  return item
}

function countInsightsRequests(harness: Harness, itemNumber: number): number {
  return harness.requests.filter(
    (request) =>
      request.name === 'action:item-insights' && request.input?.itemNumber === itemNumber
  ).length
}

function cssRule(css: string, selector: string): string {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return (
    new RegExp(`(?:^|\\})\\s*${escaped}(?:\\s*,[^{}]*)?\\s*\\{([^}]*)\\}`, 's').exec(clean)?.[1] ?? ''
  )
}

test('Drawer Insights: renderiza workers, manifesto, skills/leituras longas e tempo com checklist intacto', async () => {
  const harness = await prepareTest()
  harness.responders.set(143, () => fullInsights143())
  harness.openItem(findItem(harness, 143))
  await harness.flush()

  const html = harness.drawer.innerHTML
  assert.ok(html.includes('data-dom-key="drawer-insights"'))
  for (const blockKey of [
    'drawer-insights-workers',
    'drawer-insights-triage',
    'drawer-insights-skills',
    'drawer-insights-time'
  ]) {
    assert.ok(html.includes(`data-dom-key="${blockKey}"`), `bloco ${blockKey} ausente`)
  }

  // Bloco 1 — workers
  assert.ok(html.includes('Workers acionados (2)'))
  assert.ok(html.includes('insights-alert-pill'))
  assert.ok(html.includes('⚠ 1 &gt; 300k'))
  assert.ok(html.includes('Estágio 1/3'))
  assert.ok(html.includes('title="Estágio 1/3 · Implementar bloco de insights"'))
  assert.ok(html.includes('opencode-go/deepseek-v4.1-flash#max'))
  assert.ok(html.includes('opencode-go/deepseek-v4.1-flash#high'))
  assert.ok(html.includes('1h0m0s'))
  assert.ok(html.includes('12m34s'))
  assert.equal((html.match(/class="pill insights-ctx-pill insights-ctx-alert"/g) ?? []).length, 1)
  assert.ok(html.includes('310,0k > 300k'))
  assert.ok(html.includes('82,0k'))
  assert.equal(html.includes('insights-ctx-pill insights-ctx-alert" title="Pico de contexto: 82,0k'), false)

  // Bloco 2 — triagem / manifesto
  assert.ok(html.includes('Triagem / Fatiamento'))
  assert.ok(html.includes('Perfil M'))
  assert.ok(html.includes('Scout: Dispensado'))
  assert.ok(html.includes('Estratégia: paralelo com validador dedicado; revisão local antes do merge'))
  assert.ok(html.includes('Estágio 1'))
  assert.ok(html.includes('Implementar view browser-safe'))
  assert.ok(html.includes('Estágio 2'))
  assert.ok(html.includes('Validar integração no Drawer'))
  assert.ok(html.includes('concluído'))
  assert.ok(html.includes('em andamento'))

  // Bloco 3 — skills e leituras longas
  assert.ok(html.includes('Skills (Prescritas vs. Lidas)'))
  assert.ok(html.includes('Lida ✓'))
  assert.ok(html.includes('Não lida ○'))
  assert.ok(html.includes('Extra'))
  assert.ok(html.includes('×2'))
  assert.ok(html.includes('Parcial'))
  assert.ok(html.includes('Truncado &gt; 50 KB'))
  assert.ok(html.includes('Leituras longas / docs grandes'))
  assert.ok(html.includes('…/docs/CODEBASE_MAP.md'))
  assert.ok(html.includes('53 KB'))
  assert.ok(html.includes('33 KB'))
  assert.ok(html.includes('&gt; 50 KB (truncado)'))
  assert.ok(html.includes('Skills do Antigravity indisponíveis'))
  assert.ok(html.includes('Banco do OpenCode indisponível'))

  // Bloco 4 — distribuição de tempo
  assert.ok(html.includes('Distribuição de tempo'))
  assert.ok(html.includes('insights-time-bar'))
  assert.ok(html.includes('insights-time-seg is-workers'))
  assert.ok(html.includes('width:72.3%'))
  assert.ok(html.includes('insights-time-seg is-coordination'))
  assert.ok(html.includes('width:27.7%'))
  assert.ok(html.includes('1h12m · 72,3%'))
  assert.ok(html.includes('27m · 27,7%'))
  assert.equal((html.match(/— sem dados/g) ?? []).length, 2)
  for (const key of ['validator', 'ci']) {
    const row = new RegExp(`data-time-bucket="${key}"[\\s\\S]*?</div>`).exec(html)?.[0] ?? ''
    assert.ok(row.includes('sem dados'), `bucket ${key} deve exibir sem dados`)
    assert.equal(row.includes('%'), false, `bucket ${key} indisponível nunca pode exibir percentual`)
  }
  assert.equal(html.includes('0,0%'), false)
  assert.ok(html.includes('Sobreposições resolvidas por união de intervalos'))

  // Checklist de Tarefas continua presente e intacto, depois dos Insights
  assert.ok(html.includes('task-checklist-slot'))
  assert.ok(html.includes('task-checklist-label">Tarefas</span>'))
  assert.ok(html.includes('task-checklist-count">1/2</span>'))
  assert.ok(html.includes('Revisar insights'))
  assert.ok(html.indexOf('data-dom-key="drawer-insights"') < html.indexOf('task-checklist-slot'))
  assert.equal(html.includes('Exportar MD'), false)
  assert.equal(html.includes('Importar MD'), false)

  // Cache válido (mesmo updatedAtMs dentro do TTL) evita nova RPC ao reprocessar snapshot
  assert.equal(countInsightsRequests(harness, 143), 1)
  await harness.updateSnapshot({})
  assert.equal(countInsightsRequests(harness, 143), 1)
  assert.ok(harness.drawer.innerHTML.includes('Workers acionados (2)'))

  // Higiene de CSS: escopo .drawer .insights-*, box-sizing/min-width/wrap e cores distintas
  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
  const sectionRule = cssRule(css, '.drawer .insights-section')
  assert.ok(sectionRule.includes('box-sizing: border-box;'))
  assert.ok(sectionRule.includes('min-width: 0;'))
  assert.ok(sectionRule.includes('overflow-wrap: anywhere;'))
  const rowRule = cssRule(css, '.drawer .insights-worker-row')
  assert.ok(rowRule.includes('flex-wrap: wrap;'))
  assert.ok(rowRule.includes('gap:'))
  assert.ok(rowRule.includes('min-width: 0;'))
  for (const selector of [
    '.drawer .insights-ctx-alert',
    '.drawer .insights-badge-trunc',
    '.drawer .insights-badge-partial',
    '.drawer .insights-skill-status.is-read',
    '.drawer .insights-skill-status.is-unread',
    '.drawer .insights-skill-status.is-extra'
  ]) {
    assert.ok(cssRule(css, selector).length > 0, `regra ${selector} ausente`)
  }
  const segmentColors: string[] = []
  for (const key of ['workers', 'validator', 'ci', 'coordination']) {
    const match = new RegExp(
      `\\.drawer \\.insights-time-seg\\.is-${key}[^{]*\\{[^}]*background:\\s*([^;]+);`
    ).exec(css)
    assert.ok(match, `cor do segmento ${key} ausente`)
    segmentColors.push(match![1].trim())
  }
  assert.equal(new Set(segmentColors).size, 4, 'os 4 segmentos de tempo devem ter cores distintas')
  assert.ok(css.includes('@media (max-width: 480px)'))
  assert.ok(css.includes('.drawer .insights-section '))
  assert.equal(/^\s*\.insights-/m.test(css), false, 'nenhum seletor novo pode ficar fora de .drawer .insights-*')

  harness.closeDrawer()
})

test('Drawer Insights: idioma en traduz os rótulos dos 4 blocos', async () => {
  const harness = await prepareTest()
  await harness.updateSnapshot({ language: 'en' })
  harness.responders.set(143, () => fullInsights143())
  harness.openItem(findItem(harness, 143))
  await harness.flush()

  const html = harness.drawer.innerHTML
  assert.ok(html.includes('Workers dispatched (2)'))
  assert.ok(html.includes('⚠ 1 &gt; 300k'))
  assert.ok(html.includes('Triage / Breakdown'))
  assert.ok(html.includes('Profile M'))
  assert.ok(html.includes('Scout: Skipped'))
  assert.ok(html.includes('Stage 1'))
  assert.ok(html.includes('Strategy: '))
  assert.ok(html.includes('Skills (Prescribed vs. Read)'))
  assert.ok(html.includes('Read ✓'))
  assert.ok(html.includes('Unread ○'))
  assert.ok(html.includes('Extra'))
  assert.ok(html.includes('Read 2 times'))
  assert.ok(html.includes('Truncated &gt; 50 KB'))
  assert.ok(html.includes('Partial'))
  assert.ok(html.includes('Long reads / large docs'))
  assert.ok(html.includes('&gt; 50 KB (truncated)'))
  assert.ok(html.includes('Time distribution'))
  assert.ok(html.includes('Validator'))
  assert.ok(html.includes('Coordination'))
  assert.ok(html.includes('— no data'))
  assert.ok(html.includes('Overlaps resolved by interval union'))

  assert.equal(html.includes('Workers acionados'), false)
  assert.equal(html.includes('Triagem / Fatiamento'), false)
  assert.equal(html.includes('Distribuição de tempo'), false)
  assert.equal(html.includes('Sobreposições resolvidas'), false)

  harness.closeDrawer()
})

test('Drawer Insights: item sem dados e RPC indisponível degradam em silêncio sem quebrar o Drawer', async () => {
  const harness = await prepareTest()
  harness.responders.set(144, () => emptyInsights(144, { found: true }))
  harness.responders.set(147, () => {
    throw new Error('RPC indisponível')
  })
  harness.responders.set(148, () => ({ revision: 1 }))

  harness.openItem(findItem(harness, 144))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #144'))
  assert.ok(html.includes('Sem telemetria detalhada registrada para este item'))
  for (const blockKey of [
    'drawer-insights-workers',
    'drawer-insights-triage',
    'drawer-insights-skills',
    'drawer-insights-time'
  ]) {
    assert.equal(html.includes(blockKey), false, `estado vazio não deve renderizar ${blockKey}`)
  }
  assert.equal(html.includes('insights-error'), false)

  harness.openItem(findItem(harness, 147))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #147'))
  assert.ok(html.includes('Sem telemetria detalhada registrada para este item'))
  assert.equal(html.includes('RPC indisponível'), false)
  assert.equal(countInsightsRequests(harness, 147), 1)
  await harness.updateSnapshot({})
  assert.equal(countInsightsRequests(harness, 147), 1, 'fallback fica em cache no TTL')

  harness.openItem(findItem(harness, 148))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #148'))
  assert.ok(html.includes('Sem telemetria detalhada registrada para este item'))
  assert.equal(html.includes('drawer-insights-workers'), false)

  harness.closeDrawer()
})

test('Drawer Insights: soma de percentuais > 100% normaliza segmentos sem recorte e preserva legenda', async () => {
  const harness = await prepareTest()
  harness.responders.set(146, () => overlapInsights146())
  harness.openItem(findItem(harness, 146))
  await harness.flush()

  const html = harness.drawer.innerHTML
  const bar = /<div class="insights-time-bar"[\s\S]*?<\/div>/.exec(html)?.[0] ?? ''
  assert.ok(bar.includes('insights-time-seg is-workers'))
  const widths = [...bar.matchAll(/style="width:([0-9.]+)%"/g)].map((match) => Number(match[1]))
  assert.equal(widths.length, 3)
  const sum = widths.reduce((total, width) => total + width, 0)
  assert.ok(sum <= 100, `soma das larguras ${sum}% não pode exceder 100%`)
  assert.ok(sum > 99.9, `soma das larguras ${sum}% deve preencher a barra`)
  for (const [key, expected] of [
    ['workers', '65,0%'],
    ['validator', '30,0%'],
    ['ci', '20,0%']
  ] as const) {
    const row = new RegExp(`data-time-bucket="${key}"[\\s\\S]*?</div>`).exec(html)?.[0] ?? ''
    assert.ok(row.includes(expected), `legenda de ${key} deve manter ${expected}`)
  }
  assert.ok(html.includes('insights-overlap-note'))

  harness.closeDrawer()
})

test('Drawer Insights: race condition descarta resposta atrasada do item A ao trocar para o item B', async () => {
  const harness = await prepareTest()
  let resolveSlow: (value: ItemInsights) => void = () => undefined
  const slowPromise = new Promise<ItemInsights>((resolvePromise) => {
    resolveSlow = resolvePromise
  })
  harness.responders.set(145, () => slowPromise)
  harness.responders.set(146, () => fastInsights146())

  harness.openItem(findItem(harness, 145))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('Item lento A'))
  assert.ok(html.includes('data-dom-key="drawer-insights"'))
  assert.ok(html.includes('Carregando telemetria do item...'))
  const firstRequest = harness.requests.find(
    (request) => request.name === 'action:item-insights' && request.input?.itemNumber === 145
  )
  assert.ok(firstRequest)
  assert.equal(firstRequest!.input.ownerBotId, 'bot-team')
  assert.deepEqual(firstRequest!.input.linkedDispatches, ['ctx_race_a'])
  assert.equal(firstRequest!.input.updatedAtMs, NOW)

  harness.openItem(findItem(harness, 146))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #146'))
  assert.ok(html.includes('Item rápido B'))
  assert.ok(html.includes('Workers acionados (1)'))
  assert.ok(html.includes('Rápido'))
  assert.ok(html.includes('Sem Manifesto de Divisão registrado'))
  assert.ok(html.includes('Nenhuma skill ou leitura longa registrada'))
  assert.equal((html.match(/class="insights-time-seg /g) ?? []).length, 4)
  for (const key of ['workers', 'validator', 'ci', 'coordination']) {
    assert.ok(html.includes(`insights-time-seg is-${key}`), `segmento ${key} ausente`)
  }

  resolveSlow(slowInsights145())
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('ITEM #146'))
  assert.ok(html.includes('Rápido'))
  assert.equal(html.includes('SLOW_MARKER_145'), false, 'resposta atrasada de A não pode sobrescrever B')
  assert.equal(html.includes('Carregando telemetria do item...'), false)
  assert.equal(countInsightsRequests(harness, 145), 1)
  assert.equal(countInsightsRequests(harness, 146), 1)

  harness.closeDrawer()
})
