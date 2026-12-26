import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { itemCompositeKey } from './data/view-helpers'
import type {
  BotNode,
  ItemInsightWorker,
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
        doneMeans: 'Critério A; Critério B',
        fullDoneMeans: 'Critério A; Critério B',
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
  harness.drawer.dispatch('click', {
    target: new MockElement({ dataset: { execView: 'graph' } }),
    stopPropagation: () => undefined
  })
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

  const graphHtml = harness.drawer.innerHTML
  assert.ok(graphHtml.includes('data-exec-graph'))
  assert.ok(graphHtml.includes('data-exec-inspector-node="worker:ctx_a1"'))
  clickDrawerControl(harness, { execView: 'list' })
  const html = harness.drawer.innerHTML
  assert.ok(html.includes('data-dom-key="drawer-insights"'))
  for (const blockKey of [
    'drawer-insights-triage',
    'drawer-insights-skills',
    'drawer-insights-time'
  ]) {
    assert.ok(html.includes(`data-dom-key="${blockKey}"`), `bloco ${blockKey} ausente`)
  }

  // Ponto #1: WORKERS ACIONADOS removida; worker unificado em EXECUÇÕES com estágio/título.
  assert.equal(html.includes('drawer-insights-workers'), false)
  assert.equal(html.includes('Workers acionados'), false)
  assert.equal(html.includes('WORKERS ACIONADOS'), false)
  assert.ok(html.includes('data-dom-key="exec-block:143"'))
  assert.ok(html.includes('Worker #1 · Estágio 1/3'))
  assert.ok(html.includes('Worker #2 · Micro-fix'))
  assert.ok(html.includes('title="Worker #1 · Estágio 1/3 · Implementar bloco de insights"'))
  assert.ok(html.includes('Implementar bloco de insights'))
  assert.ok(html.includes('Ajustar CSS responsivo'))
  assert.ok(html.includes('opencode-go/deepseek-v4.1-flash#max'))
  assert.ok(html.includes('opencode-go/deepseek-v4.1-flash#high'))
  assert.ok(html.includes('1h0m0s'))
  assert.ok(html.includes('12m34s'))
  assert.equal((html.match(/class="pill insights-ctx-pill insights-ctx-alert"/g) ?? []).length, 1)
  assert.ok(html.includes('310,0k > 300k'))
  assert.ok(html.includes('82,0k'))
  assert.equal(html.includes('insights-ctx-pill insights-ctx-alert" title="Pico de contexto: 82,0k'), false)

  // Bloco 2 — triagem / manifesto
  assert.ok(html.includes('Auditoria, Skills &amp; Tempo'))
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

  // Bloco 4 — distribuição de tempo (pendentes agrupados, sem linhas “— sem dados”)
  assert.ok(html.includes('Distribuição de tempo'))
  assert.ok(html.includes('insights-time-bar'))
  assert.ok(html.includes('insights-time-seg is-workers'))
  assert.ok(html.includes('width:72.3%'))
  assert.ok(html.includes('insights-time-seg is-coordination'))
  assert.ok(html.includes('width:27.7%'))
  assert.ok(html.includes('1h12m · 72,3%'))
  assert.ok(html.includes('27m · 27,7%'))
  assert.ok(html.includes('Pendentes: Validador · CI'))
  assert.equal(html.includes('— sem dados'), false)
  for (const key of ['validator', 'ci']) {
    assert.equal(html.includes(`data-time-bucket="${key}"`), false, `bucket ${key} pendente não deve renderizar linha`)
  }
  assert.equal(html.includes('0,0%'), false)
  assert.ok(html.includes('Sobreposições resolvidas por união de intervalos'))

  // Hierarquia: metadados → Tarefas (barra de progresso) → PRONTO QUANDO → EXECUÇÕES → Auditoria
  assert.ok(html.includes('task-checklist-slot'))
  assert.ok(html.includes('task-checklist-label">Tarefas</span>'))
  assert.ok(html.includes('task-checklist-count">1/2</span>'))
  assert.ok(html.includes('Revisar insights'))
  assert.ok(html.includes('task-checklist-progress'))
  assert.ok(html.includes('role="progressbar"'))
  assert.ok(html.includes('aria-valuenow="1"'))
  assert.ok(html.includes('aria-valuemax="2"'))
  assert.ok(html.includes('width:50%'))
  const propsPos = html.indexOf('data-dom-key="drawer-props"')
  const tasksPos = html.indexOf('task-checklist-slot')
  const donePos = html.indexOf('data-dom-key="drawer-done"')
  const execPos = html.indexOf('data-dom-key="exec-block:143"')
  const auditPos = html.indexOf('data-dom-key="drawer-insights"')
  assert.ok(propsPos >= 0 && tasksPos > propsPos, 'Tarefas deve vir logo após os metadados do topo')
  assert.ok(donePos > tasksPos, 'PRONTO QUANDO deve vir depois de Tarefas')
  assert.ok(execPos > donePos, 'EXECUÇÕES deve vir depois de PRONTO QUANDO')
  assert.ok(auditPos > execPos, 'Auditoria, Skills & Tempo deve ficar no final')
  assert.equal(html.includes('Exportar MD'), false)
  assert.equal(html.includes('Importar MD'), false)

  // Cache válido (mesmo updatedAtMs dentro do TTL) evita nova RPC ao reprocessar snapshot
  assert.equal(countInsightsRequests(harness, 143), 1)
  await harness.updateSnapshot({})
  assert.equal(countInsightsRequests(harness, 143), 1)
  assert.ok(harness.drawer.innerHTML.includes('Pendentes: Validador · CI'))

  // Higiene de CSS: escopo .drawer .insights-*, box-sizing/min-width/wrap e cores distintas
  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
  const sectionRule = cssRule(css, '.drawer .insights-section')
  assert.ok(sectionRule.includes('box-sizing: border-box;'))
  assert.ok(sectionRule.includes('min-width: 0;'))
  assert.ok(sectionRule.includes('overflow-wrap: anywhere;'))
  const rowRule = cssRule(css, '.drawer .insights-skill-row')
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
  for (const key of ['workers', 'inProgress', 'validator', 'ci', 'coordination']) {
    const match = new RegExp(
      `\\.drawer \\.insights-time-seg\\.is-${key}[^{]*\\{[^}]*background:\\s*([^;]+);`
    ).exec(css)
    assert.ok(match, `cor do segmento ${key} ausente`)
    segmentColors.push(match![1].trim())
  }
  assert.equal(new Set(segmentColors).size, 5, 'os 5 segmentos de tempo devem ter cores distintas')
  assert.ok(css.includes('@media (max-width: 480px)'))
  assert.ok(css.includes('.drawer .insights-section '))
  assert.ok(css.includes('.drawer-collapse-toggle'))
  assert.ok(css.includes('.drawer-flow'))
  assert.ok(css.includes('.exec-handoff-workers'))
  assert.ok(css.includes('.task-checklist-progress'))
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
  assert.ok(html.includes('Audit, Skills &amp; Time'))
  assert.ok(html.includes('Ready when'))
  assert.ok(html.includes('▸ Expand'))
  assert.ok(html.includes('Audit, Skills &amp; Time'))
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
  assert.ok(html.includes('Completed workers'))
  assert.ok(html.includes('Coordination'))
  assert.ok(html.includes('Pending: Validator · CI'))
  assert.ok(html.includes('Overlaps resolved by interval union'))
  assert.equal(html.includes('— no data'), false)

  assert.equal(html.includes('Workers dispatched'), false)
  assert.equal(html.includes('Workers acionados'), false)
  assert.equal(html.includes('Triagem / Fatiamento'), false)
  assert.equal(html.includes('Distribuição de tempo'), false)
  assert.equal(html.includes('Sobreposições resolvidas'), false)
  assert.equal(html.includes('Pendentes:'), false)
  assert.equal(html.includes('Workers concluídos'), false)
  assert.equal(html.includes('Pronto quando'), false)
  assert.equal(html.includes('Auditoria, Skills &amp; Tempo'), false)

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

test('Drawer Item 182: action:item-insights repassa linkedPrState/linkedPrChecks do item', async () => {
  const harness = await prepareTest()
  const item = makeItem(182, 'Item com PR e checks', {
    linkedPrState: 'merged',
    linkedPrChecks: 'passed',
    linkedDispatches: ['ctx_pr_182']
  })
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({ items: [...snapshot.items, item] })
  harness.responders.set(182, () => emptyInsights(182))
  harness.openItem(findItem(harness, 182))
  await harness.flush()
  const request = harness.requests
    .filter(
      (entry) => entry.name === 'action:item-insights' && entry.input?.itemNumber === 182
    )
    .at(-1)
  assert.ok(request, 'request action:item-insights do item 182 ausente')
  assert.equal(request!.input.linkedPrState, 'merged')
  assert.equal(request!.input.linkedPrChecks, 'passed')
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
  assert.ok(html.includes('Worker #1 · Rápido'))
  assert.ok(html.includes('Responder rápido'))
  assert.ok(
    html.includes('Fatiamento: 1 estágio detectado · 1 worker acionado · sem manifesto formal')
  )
  assert.equal(html.includes('Sem Manifesto de Divisão registrado'), false)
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

function clickDrawerControl(harness: Harness, dataset: Record<string, string>): void {
  harness.drawer.dispatch('click', {
    target: new MockElement({ dataset }),
    stopPropagation: () => undefined
  })
}

function handoffAndAuditFixture(): {
  bots: BotNode[]
  items: TaskFlowItem[]
  insights149: ItemInsights
  insights151: ItemInsights
} {
  const handoffBot = makeBot()
  handoffBot.id = 'bot-orca-dev'
  handoffBot.name = 'Orca-Dev'
  handoffBot.folder = 'orca-dev'
  handoffBot.avatar = { kind: 'asset', src: 'assets/bot-mascots/C1.svg' }
  handoffBot.accentHex = '#0284c7'
  const items = [
    ...makeSnapshot().items,
    makeItem(149, 'Item com handoff e auditoria', {
      linkedDispatches: ['ctx_h1', 'ctx_h2', 'ctx_h3'],
      handoffTargetName: 'Orca-Dev',
      handoffTargetBotId: 'bot-orca-dev',
      assigneeBotName: 'Orca-Dev',
      doneMeans: 'Critério A; Critério B',
      fullDoneMeans: 'Critério A; Critério B',
      nextStepLabel: 'Validar entrega final no harness',
      fullNextStepLabel: 'Validar entrega final no harness',
      tasks: {
        done: 2,
        total: 5,
        currentTitle: 'Implementar API',
        updatedAtMs: NOW,
        source: 'update_steps',
        steps: [
          { title: 'Ler contexto', status: 'done' },
          { title: 'Preparar handoff', status: 'done' },
          { title: 'Implementar API', status: 'in_progress' },
          { title: 'Validar entrega', status: 'pending' },
          { title: 'Publicar PR', status: 'pending' }
        ]
      },
      usage: {
        tokens: {
          input: 590_000,
          output: 12_000,
          cacheRead: 17_900_000,
          cacheWrite: 0,
          reasoning: 0
        },
        tokensPartial: false,
        timeStatus: 'running',
        createdAtMs: NOW - 4_000_000,
        dispatches: {}
      },
      updatedAtMs: NOW
    }),
    makeItem(150, 'Item sem cache hit', {
      usage: {
        tokens: { input: 1_000, output: 200, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
        timeStatus: 'running',
        createdAtMs: NOW - 60_000,
        dispatches: {}
      },
      updatedAtMs: NOW
    }),
    makeItem(151, 'Handoff sem chat abrível', {
      linkedDispatches: [],
      handoffTargetName: 'Orca-Dev',
      handoffTargetBotId: 'bot-orca-dev',
      updatedAtMs: NOW
    })
  ]
  const workers: ItemInsightWorker[] = [
    {
      dispatchId: 'ctx_h1',
      ordinal: 1,
      workerLabel: 'Worker #1',
      stageLabel: 'Estágio 1/3',
      cleanTitle: 'Preparar handoff',
      title: 'Preparar handoff',
      model: 'model-a',
      effort: 'high',
      status: 'completed',
      durationMs: 60_000,
      peakContextTokens: 10_000,
      contextAlert: false,
      source: 'item-link'
    },
    {
      dispatchId: 'ctx_h2',
      ordinal: 2,
      workerLabel: 'Worker #2',
      stageLabel: 'Estágio 2/3',
      cleanTitle: 'Implementar API',
      title: 'Implementar API',
      model: 'model-b',
      effort: 'max',
      status: 'completed',
      durationMs: 120_000,
      peakContextTokens: 310_000,
      contextAlert: true,
      source: 'delegation'
    },
    {
      dispatchId: 'ctx_h3',
      ordinal: 3,
      workerLabel: 'Worker #3',
      stageLabel: 'Estágio 3/3',
      cleanTitle: 'Validar entrega',
      title: 'Validar entrega',
      model: 'model-a',
      effort: 'high',
      status: 'working',
      inProgress: true,
      startedAtMs: NOW - 60_000,
      peakContextTokens: 20_000,
      contextAlert: false,
      source: 'delegation'
    }
  ]
  const insights149: ItemInsights = {
    itemNumber: 149,
    found: true,
    generatedAtMs: NOW,
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    flow: {
      ownerBotId: 'bot-team',
      ownerBotName: 'Team lead-3D',
      executorBotId: 'bot-orca-dev',
      executorBotName: 'Orca-Dev',
      hasHandoff: true
    },
    handoffs: [
      {
        id: 'handoff-1',
        sessionId: 'chat-handoff-123',
        chatId: 'chat-handoff-123',
        messageId: 'msg_1',
        handoffMessageId: 'msg_1',
        subject: 'Delegar API',
        targetBotId: 'bot-orca-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        botId: 'bot-orca-dev',
        workspaceId: 'ws-handoff',
        workerDispatchIds: ['ctx_h2', 'ctx_h3'],
        workers: [workers[1], workers[2]]
      }
    ],
    workers: { total: 3, highContextCount: 1, items: workers },
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 3,
      detectedWorkersCount: 2,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    },
    skills: {
      prescribed: [],
      read: [],
      comparison: [],
      longReads: [
        {
          sessionId: 's1',
          dispatchId: 'ctx_h1',
          path: 'C:\\repo\\docs\\CODEBASE_MAP.md',
          outputBytes: 36_864,
          truncated50k: false,
          count: 2,
          sources: ['W#1', 'W#2']
        },
        {
          sessionId: 's2',
          path: 'C:\\repo\\docs\\README.md',
          outputBytes: 20_480,
          truncated50k: false,
          count: 1
        }
      ]
    },
    time: {
      windowStartMs: NOW - 6_000_000,
      windowEndMs: NOW,
      totalMs: 6_000_000,
      workersCompletedMs: 3_600_000,
      inProgressMs: 900_000,
      coordinationMs: 1_500_000,
      pendingPhases: ['validator', 'ci'],
      overlapsResolvedByUnion: true,
      buckets: [
        { key: 'workers', ms: 3_600_000, pct: 60, intervalCount: 1 },
        { key: 'inProgress', ms: 900_000, pct: 15, intervalCount: 1 },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', ms: 1_500_000, pct: 25, intervalCount: 1 }
      ]
    }
  }
  const insights151: ItemInsights = {
    ...emptyInsights(151, { found: true }),
    workers: { total: 0, highContextCount: 0, items: [] },
    handoffs: [
      {
        id: 'h-nochat',
        targetBotId: 'bot-orca-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        botId: 'bot-orca-dev',
        workerDispatchIds: [],
        workers: []
      }
    ]
  }
  return { bots: [makeBot(), handoffBot], items, insights149, insights151 }
}

test('Drawer Item 161: fluxo Dono → Executor, Handoff → Bot com Abrir chat e workers aninhados sem duplicação', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items })
  harness.responders.set(149, () => fixture.insights149)
  harness.responders.set(151, () => fixture.insights151)

  harness.openItem(findItem(harness, 149))
  await harness.flush()
  clickDrawerControl(harness, { execView: 'list' })
  const html = harness.drawer.innerHTML

  assert.equal(html.includes('WORKERS ACIONADOS'), false)
  assert.equal(html.includes('Workers acionados'), false)
  assert.equal(html.includes('drawer-insights-workers'), false)

  const flowStart = html.indexOf('data-dom-key="prop:flow:Bots participantes"')
  const flowEnd = html.indexOf('data-dom-key="drawer-done"', flowStart + 1)
  const flowRow = flowStart >= 0 ? html.slice(flowStart, flowEnd > flowStart ? flowEnd : undefined) : ''
  assert.ok(flowRow.includes('data-dom-key="drawer-participants"'))
  assert.ok(flowRow.includes('Team lead-3D'))
  assert.ok(flowRow.includes('Orca-Dev'))
  assert.ok(flowRow.includes('→'))
  assert.ok(flowRow.includes('assets/bot-mascots/A1.svg'))
  assert.ok(flowRow.includes('assets/bot-mascots/C1.svg'))
  assert.equal((flowRow.match(/class="avatar xs"/g) ?? []).length, 2)
  assert.equal(flowRow.includes('owner-model'), false)
  assert.equal(flowRow.includes('owner-engine'), false)
  assert.equal(flowRow.includes('owner-chip'), false)
  const ownerChip = /class="drawer-participant drawer-participant-owner[^"]*"[^>]*title="([^"]*)"/.exec(flowRow)
  assert.ok(ownerChip, 'chip compacto do dono deve ter title com detalhes')
  assert.ok(ownerChip[1].includes('Team lead-3D (dono)'))
  assert.ok(ownerChip[1].includes('Motor OpenCode'))
  assert.ok(ownerChip[1].includes('Modelo OpenCode Go'))
  assert.ok(flowRow.includes('class="drawer-flow-name"'))

  const handoffStart = html.indexOf('data-exec-handoff="handoff-1"')
  assert.ok(handoffStart > 0)
  const handoffEnd = html.indexOf('data-exec-handoff', handoffStart + 1)
  const handoffBlock = html.slice(handoffStart, handoffEnd > handoffStart ? handoffEnd : undefined)
  assert.ok(html.includes('Handoff → Orca-Dev'))
  assert.ok(handoffBlock.includes('assets/bot-mascots/C1.svg'))
  assert.ok(handoffBlock.includes('data-open-bot="bot-orca-dev"'))
  assert.ok(handoffBlock.includes('data-bot-name="Orca-Dev"'))
  assert.ok(handoffBlock.includes('data-bot-folder="orca-dev"'))
  assert.ok(handoffBlock.includes('data-chat-id="chat-handoff-123"'))
  assert.ok(handoffBlock.includes('Abrir chat ↗'))

  assert.ok(handoffBlock.includes('data-handoff-workers="handoff-1"'))
  assert.ok(handoffBlock.includes('data-dom-key="exec:ctx_h2"'))
  assert.ok(handoffBlock.includes('data-dom-key="exec:ctx_h3"'))
  assert.equal((handoffBlock.match(/data-exec-nested="1"/g) ?? []).length, 2)
  assert.equal((html.match(/data-dom-key="exec:ctx_h1"/g) ?? []).length, 1)
  assert.equal((html.match(/data-dom-key="exec:ctx_h2"/g) ?? []).length, 1)
  assert.equal((html.match(/data-dom-key="exec:ctx_h3"/g) ?? []).length, 1)
  assert.ok(html.includes('Worker #2 · Estágio 2/3'))
  assert.ok(html.includes('Implementar API'))
  assert.ok(html.includes('310,0k &gt; 300k') || html.includes('310,0k > 300k'))

  harness.responders.set(143, () => fullInsights143())
  harness.openItem(findItem(harness, 143))
  await harness.flush()
  const noHandoffHtml = harness.drawer.innerHTML
  assert.ok(noHandoffHtml.includes('data-dom-key="prop:flow:Bots participantes"'))
  assert.ok(noHandoffHtml.includes('data-dom-key="drawer-participants"'))
  assert.ok(noHandoffHtml.includes('data-participant-count="1"'))
  assert.equal(noHandoffHtml.includes('drawer-participant-arrow'), false)
  assert.equal(noHandoffHtml.includes('Handoff →'), false)

  harness.openItem(findItem(harness, 151))
  await harness.flush()
  const noChatHtml = harness.drawer.innerHTML
  assert.ok(noChatHtml.includes('Handoff → Orca-Dev'))
  const noChatStart = noChatHtml.indexOf('data-exec-handoff="h-nochat"')
  const noChatEnd = noChatHtml.indexOf('data-exec-handoff', noChatStart + 1)
  const noChatBlock = noChatHtml.slice(noChatStart, noChatEnd > noChatStart ? noChatEnd : undefined)
  assert.equal(noChatBlock.includes('Abrir chat ↗'), false)
  assert.equal(noChatBlock.includes('data-open-bot='), false)

  harness.closeDrawer()
})

test('Drawer Item 161: fatiamento compacto, leituras deduplicadas, tempo separado e cache hit no topo', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items })
  harness.responders.set(149, () => fixture.insights149)
  harness.responders.set(150, () => emptyInsights(150, { found: true }))

  harness.openItem(findItem(harness, 149))
  await harness.flush()
  const html = harness.drawer.innerHTML

  assert.ok(
    html.includes('Fatiamento: 3 estágios detectados · 2 workers acionados · sem manifesto formal')
  )
  assert.equal(html.includes('Sem Manifesto de Divisão registrado'), false)

  assert.ok(html.includes('…/docs/CODEBASE_MAP.md'))
  assert.ok(html.includes('36 KB'))
  assert.ok(html.includes('×2'))
  assert.ok(html.includes('(W#1, W#2)'))
  assert.ok(html.includes('…/docs/README.md'))
  assert.ok(html.includes('20 KB'))
  assert.equal(html.includes('×1'), false)
  assert.equal((html.match(/insights-long-count/g) ?? []).length, 1)

  assert.ok(html.includes('Workers concluídos'))
  assert.ok(html.includes('Em curso'))
  assert.ok(html.includes('Coordenação'))
  assert.ok(html.includes('Pendentes: Validador · CI'))
  assert.equal(html.includes('— sem dados'), false)
  assert.ok(html.includes('insights-time-seg is-workers'))
  assert.ok(html.includes('insights-time-seg is-inProgress'))
  assert.ok(html.includes('insights-time-seg is-coordination'))
  assert.ok(html.includes('width:60%'))
  assert.ok(html.includes('width:15%'))
  assert.ok(html.includes('width:25%'))
  const inProgressRow = /<div class="insights-time-row is-active" data-time-bucket="inProgress"[\s\S]*?<\/div>/.exec(html)?.[0] ?? ''
  assert.ok(inProgressRow.includes('15m · 15,0%'))

  const tokenStart = html.indexOf('data-dom-key="prop:tokens:Tokens do item"')
  const tokenEnd = html.indexOf('<div class="drawer-meta-cell', tokenStart + 1)
  const tokenRow = tokenStart >= 0 ? html.slice(tokenStart, tokenEnd > tokenStart ? tokenEnd : undefined) : ''
  assert.ok(tokenRow.includes('item-cache-hit'))
  assert.ok(tokenRow.includes('cache hit ~96,8% · 17,9M lidos'))
  assert.ok(tokenRow.includes('class="exec-token-seg"'))
  assert.ok(tokenRow.includes('↑ 590,0k'))
  assert.ok(tokenRow.includes('↓ 12,0k'))
  assert.ok(tokenRow.includes('class="exec-token-sep"'))
  const tokenText = tokenRow.replace(/<[^>]*>/g, '')
  assert.ok(tokenText.includes('↑ 590,0k · ↓ 12,0k'))
  assert.equal(/(\d|k|M)[↓↻]/.test(tokenText), false)

  harness.openItem(findItem(harness, 150))
  await harness.flush()
  const noCacheHtml = harness.drawer.innerHTML
  assert.ok(noCacheHtml.includes('prop:tokens:Tokens do item'))
  assert.equal(noCacheHtml.includes('item-cache-hit'), false)
  assert.equal(noCacheHtml.includes('cache hit ~'), false)

  harness.closeDrawer()
})

test('Drawer Item 161: dispatchUsage + insightWorker não duplicam métricas e cache lido não duplica com cache hit', async () => {
  const harness = await prepareTest()
  const dupDispatch = 'ctx_dup_w1'
  const partialDispatch = 'ctx_partial_w2'
  const dupTokens = {
    input: 500_000,
    output: 20_000,
    cacheRead: 5_000_000,
    cacheWrite: 0,
    reasoning: 0
  }
  const itemDup = makeItem(152, 'Item combinado dispatchUsage + insightWorker', {
    linkedDispatches: [dupDispatch],
    timelineNodes: [
      {
        id: 'tn-dup',
        kind: 'worker',
        order: 1,
        title: 'Worker dup',
        subtitle: '',
        badge: '',
        tone: 'worker',
        agent: 'opencode',
        modelLabel: 'opencode-go/deepseek-v4.1-flash',
        modelStatus: 'standard',
        timestampMs: NOW - 5_000,
        dispatchId: dupDispatch
      }
    ],
    usage: {
      tokens: { ...dupTokens, cacheWrite: 123_456 },
      timeStatus: 'running',
      createdAtMs: NOW - 3_000_000,
      dispatches: {
        [dupDispatch]: {
          dispatchedAtMs: NOW - 2_400_000,
          completedAtMs: NOW - 1_137_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          tokens: dupTokens,
          rounds: {
            rounds: [
              {
                atMs: NOW - 1_200_000,
                input: 10_000,
                cacheRead: 495_000,
                cacheWrite: 0,
                context: 505_000,
                output: 2_000
              }
            ],
            total: 1,
            medianContext: 505_000,
            peakContext: 505_000,
            peakRound: 1,
            lastContext: 505_000
          }
        }
      }
    }
  })
  const itemPartial = makeItem(153, 'Item parcial com dispatchUsage sem rounds', {
    linkedDispatches: [partialDispatch],
    usage: {
      tokens: { input: 1_000, output: 200, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
      timeStatus: 'running',
      createdAtMs: NOW - 600_000,
      dispatches: {
        [partialDispatch]: {
          dispatchedAtMs: NOW - 500_000,
          completedAtMs: NOW - 140_000,
          timingStatus: 'completed',
          workerState: 'succeeded'
        }
      }
    }
  })
  const insightsFor = (itemNumber: number, worker: ItemInsightWorker): ItemInsights => ({
    itemNumber,
    found: true,
    generatedAtMs: NOW,
    workers: {
      total: 1,
      highContextCount: 1,
      items: [worker]
    },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: unavailableTimeBuckets()
  })
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({ items: [...snapshot.items, itemDup, itemPartial] })
  harness.responders.set(
    152,
    () =>
      insightsFor(152, {
        dispatchId: dupDispatch,
        ordinal: 1,
        workerLabel: 'Worker #1',
        stageLabel: 'Estágio 1/2',
        title: 'Executar bloco',
        model: 'opencode-go/deepseek-v4.1-flash',
        effort: 'high',
        status: 'completed',
        durationMs: 1_263_000,
        peakContextTokens: 505_000,
        contextAlert: true,
        source: 'item-link'
      })
  )
  harness.responders.set(
    153,
    () =>
      insightsFor(153, {
        dispatchId: partialDispatch,
        ordinal: 1,
        workerLabel: 'Worker #1',
        stageLabel: 'Estágio 1/2',
        title: 'Executar parcial',
        model: 'opencode-go/deepseek-v4.1-flash',
        effort: 'high',
        status: 'completed',
        durationMs: 360_000,
        peakContextTokens: 310_000,
        contextAlert: true,
        source: 'item-link'
      })
  )

  harness.openItem(findItem(harness, 152))
  await harness.flush()
  let html = harness.drawer.innerHTML
  const dupStart = html.indexOf('data-dom-key="exec:ctx_dup_w1"')
  const dupEnd = html.indexOf('</div>', dupStart)
  const dupRow = html.slice(dupStart, dupEnd)
  assert.ok(dupStart >= 0)
  assert.equal(dupRow.includes('exec-usage-insights'), false, 'wrapper vazio não deve renderizar')
  assert.equal(dupRow.includes('insights-duration'), false)
  assert.equal(dupRow.includes('insights-ctx-pill'), false)
  assert.equal(dupRow.includes('> 300k'), false)
  assert.equal((dupRow.match(/21m3s/g) ?? []).length, 1)
  assert.ok(dupRow.includes('exec-rounds'))
  assert.equal(dupRow.includes('insights-model-pill'), false)
  assert.ok(dupRow.includes('deepseek-v4.1-flash'))

  const tokenStart = html.indexOf('data-dom-key="prop:tokens:Tokens do item"')
  const tokenEnd = html.indexOf('<div class="drawer-meta-cell', tokenStart + 1)
  const tokenRow = tokenStart >= 0 ? html.slice(tokenStart, tokenEnd > tokenStart ? tokenEnd : undefined) : ''
  assert.ok(tokenRow.includes('cache hit ~90,9% · 5,00M lidos'))
  assert.equal(tokenRow.includes('cache lido'), false)
  assert.ok(tokenRow.includes('cache escrito 123,5k'))

  harness.openItem(findItem(harness, 153))
  await harness.flush()
  html = harness.drawer.innerHTML
  const partialStart = html.indexOf('data-dom-key="exec:ctx_partial_w2"')
  const partialEnd = html.indexOf('</div>', partialStart)
  const partialRow = html.slice(partialStart, partialEnd)
  assert.ok(partialStart >= 0)
  assert.ok(partialRow.includes('exec-usage-insights'))
  assert.equal(partialRow.includes('insights-duration'), false, 'duração vem do dispatchUsage')
  assert.ok(partialRow.includes('insights-ctx-pill'))
  assert.ok(partialRow.includes('310,0k'), 'pico continua como fallback sem rounds')
  assert.equal(
    partialRow.includes('insights-ctx-alert'),
    false,
    '31% de pico fica saudável sem alerta âmbar (> 300k absoluto não vale como limiar)'
  )
  assert.ok((partialRow.match(/6m0s/g) ?? []).length === 1)

  await harness.updateSnapshot({ language: 'en' })
  harness.openItem(findItem(harness, 152))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('cache hit ~90.9% · 5.00M read'))
  assert.ok(html.includes('cache written'))
  assert.equal(html.includes('cache read'), false)
  assert.equal(html.includes('lidos'), false)
  harness.closeDrawer()
})

test('Drawer Item 161: Tarefas com barra, PRONTO QUANDO recolhido e Auditoria no final preservam estado no patch', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items })
  harness.responders.set(149, () => fixture.insights149)
  await harness.updateSnapshot({})

  harness.openItem(findItem(harness, 149))
  await harness.flush()
  let html = harness.drawer.innerHTML

  const propsPos = html.indexOf('data-dom-key="drawer-props"')
  const tasksPos = html.indexOf('task-checklist-slot')
  assert.ok(propsPos >= 0 && tasksPos > propsPos)
  assert.ok(html.includes('role="progressbar"'))
  assert.ok(html.includes('aria-valuenow="2"'))
  assert.ok(html.includes('aria-valuemax="5"'))
  assert.ok(html.includes('width:40%'))
  assert.ok(html.includes('class="task-checklist-item is-in_progress"'))
  assert.ok(html.includes('Implementar API'))

  assert.ok(html.includes('data-dom-key="drawer-done"'))
  assert.ok(html.includes('data-drawer-done-state="collapsed"'))
  assert.ok(html.includes('data-open="false"'))
  assert.ok(html.includes('data-toggle-drawer-done="1" aria-expanded="false"'))
  assert.ok(html.includes('▸ Expandir'))
  assert.ok(html.includes('Pronto quando (2 critérios)'))
  const donePreview = /<p class="drawer-done-preview"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? ''
  assert.ok(donePreview.includes('Critério A'))
  assert.equal(html.includes('data-dom-key="drawer-done-body" hidden'), true)
  assert.ok(html.includes('data-dom-key="drawer-done-body" hidden></div>'))
  clickDrawerControl(harness, { toggleDrawerDone: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="expanded"'))
  assert.ok(html.includes('data-open="true"'))
  assert.ok(html.includes('data-toggle-drawer-done="1" aria-expanded="true"'))
  assert.ok(html.includes('▾ Recolher'))
  assert.equal(html.includes('data-dom-key="drawer-done-body" hidden'), false)
  assert.equal(html.includes('drawer-done-preview'), false)
  assert.ok(html.includes('Próximo passo'))
  assert.ok(html.includes('Validar entrega final no harness'))
  assert.ok(html.includes('Critério B'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">1</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">2</span>'))

  assert.ok(html.includes('data-insights-audit-expanded="false"'))
  assert.ok(html.includes('data-toggle-drawer-audit="1" aria-expanded="false"'))
  assert.ok(html.includes('data-dom-key="drawer-insights-body" hidden'))
  clickDrawerControl(harness, { toggleDrawerAudit: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-insights-audit-expanded="true"'))
  assert.ok(html.includes('data-toggle-drawer-audit="1" aria-expanded="true"'))
  assert.equal(html.includes('data-dom-key="drawer-insights-body" hidden'), false)
  assert.ok(
    html.indexOf('data-dom-key="exec-block:149"') < html.indexOf('data-dom-key="drawer-insights"')
  )

  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="expanded"'))
  assert.ok(html.includes('data-insights-audit-expanded="true"'))
  assert.equal(html.includes('data-dom-key="drawer-done-body" hidden'), false)
  assert.equal(html.includes('data-dom-key="drawer-insights-body" hidden'), false)

  clickDrawerControl(harness, { toggleDrawerDone: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="collapsed"'))
  assert.ok(html.includes('data-dom-key="drawer-done-body" hidden'))

  harness.closeDrawer()
})

test('Drawer Item 161: EN traduz os novos elementos sem vazar strings PT-BR', async () => {
  const harness = await prepareTest()
  const fixture = handoffAndAuditFixture()
  await harness.updateSnapshot({ bots: fixture.bots, items: fixture.items, language: 'en' })
  harness.responders.set(149, () => fixture.insights149)

  harness.openItem(findItem(harness, 149))
  await harness.flush()
  clickDrawerControl(harness, { execView: 'list' })
  const html = harness.drawer.innerHTML
  for (const expected of [
    'Participating bots',
    'Handoff → Orca-Dev',
    'Open chat ↗',
    'Ready when',
    '▸ Expand',
    'Audit, Skills &amp; Time',
    'Slicing: 3 stages detected · 2 workers launched · no formal manifesto',
    'Completed workers',
    'In progress',
    'Pending: Validator · CI',
    'cache hit ~96.8% · 17.9M read'
  ]) {
    assert.ok(html.includes(expected), `EN ausente: ${expected}`)
  }
  for (const leaked of [
    'Fluxo',
    'Abrir chat ↗',
    'Pronto quando',
    '▸ Expandir',
    'Auditoria, Skills &amp; Tempo',
    'Workers concluídos',
    'Em curso',
    'Pendentes:',
    'Fatiamento:',
    'cache hit ~96,8%',
    'lidos',
    'Workers acionados'
  ]) {
    assert.equal(html.includes(leaked), false, `string PT vazou em EN: ${leaked}`)
  }
  harness.closeDrawer()
})

test('Drawer Item 172: BOTS PARTICIPANTES inclui handoffs frescos (Orca-Dev) mesmo sem targetBot no usage/sessionBots e bate com o Grafo DAG', async () => {
  const harness = await prepareTest()
  const devBot: BotNode = {
    ...makeBot(),
    id: 'bot-orca-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    roleLabel: 'Dev',
    fullRoleLabel: 'Dev'
  }
  const item170 = makeItem(170, 'Item concluído com handoff real para Orca-Dev', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    status: 'in-progress',
    linkedDispatches: ['ctx_170_handoff'],
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 1_000_000,
      delegatedSessions: [
        {
          sessionId: 'sess-170-dev',
          messageId: 'msg-170-dev',
          chatId: 'sess-170-dev',
          depth: 1,
          createdAtMs: NOW - 900_000
        }
      ]
    }
  })
  const insights170: ItemInsights = {
    itemNumber: 170,
    found: true,
    generatedAtMs: NOW,
    handoffs: [
      {
        id: 'handoff-170',
        sessionId: 'sess-170-dev',
        chatId: 'sess-170-dev',
        messageId: 'msg-170-dev',
        handoffMessageId: 'msg-170-dev',
        subject: 'Delegar entrega do item 170',
        depth: 1,
        createdAtMs: NOW - 900_000,
        targetBotId: 'bot-orca-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        workerDispatchIds: [],
        workers: []
      }
    ],
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  const current = harness.currentSnapshot()
  await harness.updateSnapshot({
    bots: [makeBot(), devBot],
    sessionBots: {},
    items: [...current.items.filter((entry) => entry.number !== 170), item170]
  })
  harness.responders.set(170, () => insights170)
  harness.openItem(findItem(harness, 170))
  await harness.flush()

  const html = harness.drawer.innerHTML
  const flowStart = html.indexOf('data-dom-key="prop:flow:Bots participantes"')
  const flowMarkers = [
    'data-dom-key="prop:',
    'data-dom-key="drawer-insights"',
    'data-dom-key="exec-block:',
    'data-dom-key="drawer-done"'
  ]
    .map((marker) => html.indexOf(marker, flowStart + 1))
    .filter((index) => index > flowStart)
  const flowEnd = flowMarkers.length > 0 ? Math.min(...flowMarkers) : html.length
  assert.ok(flowStart >= 0)
  const flowRow = html.slice(flowStart, flowEnd)
  assert.ok(flowRow.includes('data-participant-count="2"'))
  assert.ok(flowRow.includes('Team lead-3D'))
  assert.ok(flowRow.includes('Orca-Dev'))
  assert.ok(flowRow.includes('drawer-participant-arrow'))
  assert.equal((flowRow.match(/class="avatar xs"/g) ?? []).length, 2)
  assert.ok(html.includes('data-exec-graph-node="handoff:handoff-170"'))
  assert.ok(html.includes('Orca-Dev · Handoff'))
  assert.ok(html.includes('data-exec-graph-node="root"'))
  assert.equal(html.includes('Validador-Entregas'), false)
  harness.closeDrawer()
})

test('Item 178: cabeçalho EXECUÇÕES alinha Handoffs (H) aos nós delegados do Grafo DAG', async () => {
  const harness = await prepareTest()
  const devBot: BotNode = {
    ...makeBot(),
    id: 'bot-orca-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    roleLabel: 'Dev',
    fullRoleLabel: 'Dev',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/C1.svg' },
    accentHex: '#0284c7'
  }
  const valBot: BotNode = {
    ...makeBot(),
    id: 'bot-val-185',
    name: 'Validador-Entregas',
    folder: 'validador-entregas',
    roleLabel: 'Validador',
    fullRoleLabel: 'Validador',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
    accentHex: '#7c3aed'
  }
  const item185 = makeItem(185, 'Item 185 com 7 nós no grafo', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    assigneeBotName: 'Validador-Entregas',
    linkedDispatches: ['ctx_185_w1', 'ctx_185_w2', 'ctx_185_w3', 'ctx_185_w4'],
    updatedAtMs: NOW - 1_000,
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 3_600_000,
      tokensPartial: false,
      tokens: { input: 1_000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
      principal: {
        chatId: 'chat-185-owner',
        tokens: { input: 1_000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
      },
      delegatedSessions: [
        {
          sessionId: 'sess-185-dev',
          chatId: 'sess-185-dev',
          messageId: 'msg-185-dev',
          depth: 1,
          createdAtMs: NOW - 3_000_000,
          targetBotId: 'bot-orca-dev',
          targetBotName: 'Orca-Dev',
          targetBotFolder: 'orca-dev'
        }
      ]
    }
  })
  const insights185: ItemInsights = {
    ...emptyInsights(185, { found: true }),
    handoffs: [
      {
        id: 'handoff-185',
        sessionId: 'sess-185-dev',
        chatId: 'sess-185-dev',
        messageId: 'msg-185-dev',
        handoffMessageId: 'msg-185-dev',
        subject: 'Delegar entrega 185',
        depth: 1,
        createdAtMs: NOW - 3_000_000,
        targetBotId: 'bot-orca-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        workerDispatchIds: [],
        workers: []
      }
    ],
    workers: { total: 0, highContextCount: 0, items: [] }
  }
  const current = harness.currentSnapshot()
  await harness.updateSnapshot({
    bots: [
      ...current.bots.filter((bot) => bot.id !== 'bot-orca-dev' && bot.id !== 'bot-val-185'),
      devBot,
      valBot
    ],
    sessionBots: {},
    items: [...current.items.filter((entry) => entry.number !== 185), item185]
  })
  harness.responders.set(185, () => insights185)
  harness.openItem(findItem(harness, 185))
  await harness.flush()

  clickDrawerControl(harness, { execView: 'list' })
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  assert.equal(
    /class="exec-counts"[^>]*>([^<]*)</.exec(html)?.[1] ?? '',
    'Workers (4) · Bot principal (1) · Handoffs (2)'
  )

  clickDrawerControl(harness, { execView: 'graph' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-count="7"'))
  assert.equal(
    /class="exec-counts"[^>]*>([^<]*)</.exec(html)?.[1] ?? '',
    'Workers (4) · Bot principal (1) · Handoffs (2)'
  )
  harness.closeDrawer()
})

test('Item 178: Pronto quando recolhido por padrão, expande sem duplicar preview e preserva estado no patch', async () => {
  const harness = await prepareTest()
  const item = makeItem(180, 'Item 178 pronto quando', {
    status: 'in-progress',
    nextStepLabel: 'Rodar estágio 1 · depois abrir PR',
    fullNextStepLabel: 'Rodar estágio 1 · depois abrir PR',
    doneMeans: '(1) Critério Alfa (2) Critério Beta (3) Critério Gama',
    fullDoneMeans: '(1) Critério Alfa (2) Critério Beta (3) Critério Gama',
    updatedAtMs: NOW - 1_000
  })
  const current = harness.currentSnapshot()
  await harness.updateSnapshot({
    items: [...current.items.filter((entry) => entry.number !== 180), item]
  })
  harness.openItem(findItem(harness, 180))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="collapsed"'))
  assert.ok(html.includes('data-open="false"'))
  assert.ok(html.includes('Pronto quando (3 critérios)'))
  assert.ok(html.includes('drawer-done-preview'))
  assert.ok(html.includes('data-dom-key="drawer-done-body" hidden></div>'))
  assert.ok(html.includes('Próximo passo'))
  assert.ok(html.includes('drawer-next-banner'))
  const bannerPos = html.indexOf('drawer-next-banner')
  assert.ok(bannerPos >= 0 && bannerPos < html.indexOf('data-dom-key="drawer-meta-grid"'))
  assert.ok(bannerPos < html.indexOf('data-dom-key="drawer-done"'))

  clickDrawerControl(harness, { toggleDrawerDone: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="expanded"'))
  assert.ok(html.includes('data-open="true"'))
  assert.equal(html.includes('drawer-done-preview'), false)
  assert.equal((html.match(/Critério Alfa/g) ?? []).length, 1)
  assert.equal((html.match(/class="done-num"/g) ?? []).length, 3)
  assert.ok(html.includes('class="done-num" aria-hidden="true">1</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">2</span>'))
  assert.ok(html.includes('class="done-num" aria-hidden="true">3</span>'))
  assert.equal(html.includes('data-dom-key="drawer-done-body" hidden'), false)

  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="expanded"'))
  assert.ok(html.includes('data-open="true"'))
  assert.equal(html.includes('drawer-done-preview'), false)
  assert.equal(html.includes('data-dom-key="drawer-done-body" hidden'), false)
  assert.equal((html.match(/Critério Alfa/g) ?? []).length, 1)

  clickDrawerControl(harness, { toggleDrawerDone: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-done-state="collapsed"'))
  assert.ok(html.includes('data-open="false"'))
  assert.ok(html.includes('drawer-done-preview'))
  harness.closeDrawer()
})

test('Item 178: waiting com handoff ativo usa status verde Em execução e badge neutro; partial real segue âmbar', async () => {
  const harness = await prepareTest()
  const devBot: BotNode = {
    ...makeBot(),
    id: 'bot-orca-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    roleLabel: 'Dev',
    fullRoleLabel: 'Dev',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/C1.svg' },
    accentHex: '#0284c7'
  }
  const itemWaiting = makeItem(181, 'Item waiting com handoff ativo', {
    status: 'waiting',
    currentStage: 'autor',
    nextStepLabel: 'Orca-Dev rodando Estágio 1/2 · depois abrir PR',
    fullNextStepLabel: 'Orca-Dev rodando Estágio 1/2 · depois abrir PR',
    handoffTargetName: 'Orca-Dev',
    handoffTargetBotId: 'bot-orca-dev',
    assigneeBotName: 'Orca-Dev',
    activeWorkerCount: 1,
    updatedAtMs: NOW - 1_000,
    lastActivityAtMs: NOW - 4_000,
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 20 * 60_000,
      executionStartedAtMs: NOW - 12 * 60_000,
      tokensPartial: false,
      tokens: {
        input: 578_600,
        output: 54_700,
        cacheRead: 55_200_000,
        cacheWrite: 0,
        reasoning: 0,
        cost: 0.34
      },
      delegatedSessions: [
        {
          sessionId: 'sess-orca-dev-181',
          messageId: 'msg-181',
          chatId: 'sess-orca-dev-181',
          depth: 1,
          createdAtMs: NOW - 12 * 60_000,
          targetBotId: 'bot-orca-dev',
          targetBotName: 'Orca-Dev',
          targetBotFolder: 'orca-dev'
        }
      ]
    }
  })
  const itemPartial = makeItem(182, 'Item com telemetria parcial real', {
    status: 'in-progress',
    updatedAtMs: NOW - 1_000,
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 5 * 60_000,
      executionStartedAtMs: NOW - 4 * 60_000,
      tokensPartial: true,
      tokens: { input: 10_000, output: 2_000, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
    }
  })
  const current = harness.currentSnapshot()
  await harness.updateSnapshot({
    bots: [...current.bots.filter((bot) => bot.id !== 'bot-orca-dev'), devBot],
    items: [...current.items.filter((entry) => entry.number !== 181 && entry.number !== 182), itemWaiting, itemPartial]
  })

  harness.openItem(findItem(harness, 181))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-drawer-status="running"'))
  assert.ok(html.includes('● Em execução · Orca-Dev'))
  assert.ok(html.includes('Board Team lead-3D: Aguardando · Orca-Dev em execução ao vivo'))
  assert.equal(html.includes('class="pill st-wait" title="Status do item: Aguardando"'), false)
  assert.equal((html.match(/data-telemetry-badge="live"/g) ?? []).length, 2)
  assert.equal(html.includes('usage-partial'), false)
  assert.equal(html.includes('data-telemetry-badge="partial"'), false)
  assert.ok(html.includes('ao vivo'))
  assert.ok(html.includes('drawer-next-banner is-handoff'))
  assert.ok(html.includes('+ 8m em fila'))
  assert.ok(html.includes('~$0,34'))
  assert.ok(html.includes('cache hit ~99,0% · 55,2M lidos'))
  assert.ok(html.includes('drawer-participant-link'))
  assert.ok(html.includes('data-open-bot="bot-orca-dev"'))

  harness.openItem(findItem(harness, 182))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.equal((html.match(/class="pill usage-partial"/g) ?? []).length, 2)
  assert.equal((html.match(/>parcial</g) ?? []).length, 2)
  assert.equal((html.match(/data-telemetry-badge="partial"/g) ?? []).length, 2)
  assert.equal(html.includes('data-telemetry-badge="live"'), false)
  harness.closeDrawer()
})

test('Item 178: sem fila e sem custo não exibem ruído; PR fica no card 3 dentro da grade 2x2', async () => {
  const harness = await prepareTest()
  const itemClean = makeItem(183, 'Item enxuto sem espera', {
    status: 'in-progress',
    updatedAtMs: NOW - 1_000,
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 10 * 60_000,
      executionStartedAtMs: NOW - 10 * 60_000 + 30_000,
      tokensPartial: false,
      tokens: { input: 1_000, output: 500, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
    }
  })
  const itemPr = makeItem(184, 'Item com PR aberto', {
    status: 'in-progress',
    linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/184',
    linkedPrNumber: 184,
    linkedPrState: 'open',
    linkedPrChecks: 'passed',
    updatedAtMs: NOW - 1_000
  })
  const current = harness.currentSnapshot()
  await harness.updateSnapshot({
    items: [...current.items.filter((entry) => entry.number !== 183 && entry.number !== 184), itemClean, itemPr]
  })

  harness.openItem(findItem(harness, 183))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.equal(html.includes('em fila'), false)
  assert.equal(html.includes('NaN'), false)
  assert.equal(html.includes('~$'), false)
  assert.equal(html.includes('~$0,00'), false)
  assert.ok(html.includes('● Em execução · Team lead-3D'))

  harness.openItem(findItem(harness, 184))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.equal((html.match(/class="drawer-meta-cell/g) ?? []).length, 4)
  const prStart = html.indexOf('class="drawer-meta-cell drawer-meta-pr"')
  const prEnd = html.indexOf('class="drawer-meta-cell', prStart + 1)
  const prCard = prStart >= 0 ? html.slice(prStart, prEnd > prStart ? prEnd : undefined) : ''
  assert.ok(prCard.includes('class="pr-pill open"'))
  assert.ok(prCard.includes('pull/184'))
  assert.ok(prCard.includes('ci-pill is-passing'))
  assert.ok(prCard.includes('CI aprovado'))
  assert.equal(html.includes('PR pendente'), false)
  harness.closeDrawer()
})
