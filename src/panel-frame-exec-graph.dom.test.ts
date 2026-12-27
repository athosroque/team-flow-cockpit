import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { itemCompositeKey } from './data/view-helpers'
import { activityOpenTargetButtonHtml } from './panel/board-views'
import { botWorkerDescriptionTitle } from './panel/bot-card'
import { panelState } from './panel/state'
import { patchTelemetryDom } from './panel/telemetry-dom'
import type {
  BotNode,
  ItemInsightWorker,
  ItemInsights,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from './types'

const NOW = Date.UTC(2026, 11, 25, 15, 0, 0)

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

function makeBot(id: string, name: string, folder: string, avatar: string): BotNode {
  return {
    id,
    name,
    folder,
    roleLabel: 'Coordenação',
    fullRoleLabel: 'Coordenação',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'asset', src: avatar },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 3,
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
    ownerBotId: 'bot-owner',
    ownerBotName: 'Owner-Bot',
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

const LONG_TITLE =
  'Auditar acessibilidade do grafo vertical com um título realmente muito longo para validar o truncamento seguro em uma única linha sem vazamento horizontal no Drawer estreito'

function worker(
  dispatchId: string,
  ordinal: number,
  title: string,
  overrides: Partial<ItemInsightWorker> = {}
): ItemInsightWorker {
  return {
    dispatchId,
    ordinal,
    workerLabel: `Worker #${ordinal}`,
    stageLabel: `Estágio ${ordinal} · Execução`,
    cleanTitle: title,
    title,
    model: 'deepseek-v4.1-flash',
    effort: 'HIGH',
    status: 'succeeded',
    startedAtMs: NOW - (200_000 - ordinal * 10_000),
    completedAtMs: NOW - (150_000 - ordinal * 10_000),
    durationMs: 50_000,
    peakContextTokens: 80_000 + ordinal * 10_000,
    contextLimit: 1_000_000,
    contextAlert: false,
    tokensTotal: 100_000,
    source: 'item-link',
    ...overrides
  }
}

function makeInsights201(): ItemInsights {
  const w1 = worker('ctx_w1', 1, 'Preparar base do grafo')
  const w2 = worker('ctx_w2', 2, 'Validar nós e arestas', {
    startedAtMs: NOW - 120_000,
    completedAtMs: NOW - 60_000,
    durationMs: 60_000,
    peakContextTokens: 620_000,
    contextAlert: true,
    status: 'succeeded'
  })
  const w3 = worker('ctx_w3', 3, LONG_TITLE, {
    status: 'working',
    inProgress: true,
    startedAtMs: NOW - 45_000,
    completedAtMs: undefined,
    durationMs: undefined,
    peakContextTokens: 60_000,
    source: 'item-link'
  })
  return {
    itemNumber: 201,
    found: true,
    generatedAtMs: NOW,
    ownerBotId: 'bot-owner',
    ownerBotName: 'Owner-Bot',
    flow: {
      ownerBotId: 'bot-owner',
      ownerBotName: 'Owner-Bot',
      executorBotId: 'bot-exec',
      executorBotName: 'Exec-Bot',
      hasHandoff: true
    },
    handoffs: [
      {
        id: 'h1',
        sessionId: 'chat-handoff-201',
        chatId: 'chat-handoff-201',
        messageId: 'msg_handoff_201',
        subject: 'Delegar validação',
        targetBotId: 'bot-exec',
        targetBotName: 'Exec-Bot',
        targetBotFolder: 'exec',
        botId: 'bot-exec',
        workerDispatchIds: ['ctx_w1', 'ctx_w2'],
        workers: [w1, w2]
      }
    ],
    workers: { total: 3, highContextCount: 1, items: [w1, w2, w3] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
}

function emptyInsights(itemNumber: number): ItemInsights {
  return {
    itemNumber,
    found: false,
    generatedAtMs: NOW,
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
}

function makeSnapshot(): TelemetrySnapshot {
  const owner = makeBot('bot-owner', 'Owner-Bot', 'owner', 'assets/bot-mascots/A1.svg')
  const exec = makeBot('bot-exec', 'Exec-Bot', 'exec', 'assets/bot-mascots/D1.svg')
  return {
    generatedAtMs: NOW,
    revision: 1,
    language: 'pt-BR',
    bots: [owner, exec],
    sessionBots: {},
    items: [
      makeItem(201, 'Item com grafo DAG completo', {
        chatId: 'chat-root-201',
        linkedDispatches: ['ctx_w1', 'ctx_w2', 'ctx_w3'],
        usage: {
          timeStatus: 'running',
          createdAtMs: NOW - 300_000,
          tokensPartial: true,
          principal: {
            chatId: 'chat-root-201',
            tokens: { input: 12_000, output: 2_000, cacheRead: 180_000, cacheWrite: 0, reasoning: 0 },
            rounds: {
              rounds: [
                { atMs: NOW - 100_000, input: 12_000, cacheRead: 180_000, cacheWrite: 0, context: 192_000, output: 2_000 }
              ],
              total: 1,
              medianContext: 192_000,
              peakContext: 192_000,
              peakRound: 1,
              lastContext: 192_000
            },
            modelContextLimit: 1_000_000
          },
          dispatches: {
            ctx_w1: {
              dispatchedAtMs: NOW - 200_000,
              completedAtMs: NOW - 140_000,
              timingStatus: 'completed',
              workerState: 'succeeded',
              model: 'deepseek-v4.1-flash',
              tokens: { input: 20_000, output: 2_000, cacheRead: 160_000, cacheWrite: 0, reasoning: 0 },
              rounds: {
                rounds: [
                  { atMs: NOW - 150_000, input: 10_000, cacheRead: 70_000, cacheWrite: 0, context: 80_000, output: 1_000 },
                  { atMs: NOW - 140_000, input: 10_000, cacheRead: 90_000, cacheWrite: 0, context: 100_000, output: 1_000 }
                ],
                total: 2,
                medianContext: 90_000,
                peakContext: 100_000,
                peakRound: 2,
                lastContext: 100_000
              },
              modelContextLimit: 1_000_000
            },
            ctx_w2: {
              dispatchedAtMs: NOW - 120_000,
              completedAtMs: NOW - 60_000,
              timingStatus: 'completed',
              workerState: 'succeeded',
              model: 'deepseek-v4.1-flash',
              tokens: { input: 100_000, output: 8_000, cacheRead: 400_000, cacheWrite: 0, reasoning: 0 },
              rounds: {
                rounds: [
                  { atMs: NOW - 90_000, input: 50_000, cacheRead: 200_000, cacheWrite: 0, context: 250_000, output: 4_000 },
                  { atMs: NOW - 60_000, input: 50_000, cacheRead: 200_000, cacheWrite: 0, context: 250_000, output: 4_000 }
                ],
                total: 2,
                medianContext: 250_000,
                peakContext: 250_000,
                peakRound: 2,
                lastContext: 250_000
              },
              modelContextLimit: 1_000_000
            },
            ctx_w3: {
              dispatchedAtMs: NOW - 45_000,
              timingStatus: 'running',
              workerState: 'working',
              model: 'deepseek-v4.1-flash',
              tokens: { input: 8_000, output: 1_000, cacheRead: 50_000, cacheWrite: 0, reasoning: 0 },
              tokensPartial: true,
              rounds: {
                rounds: [
                  { atMs: NOW - 20_000, input: 4_000, cacheRead: 20_000, cacheWrite: 0, context: 24_000, output: 500 },
                  { atMs: NOW - 5_000, input: 4_000, cacheRead: 30_000, cacheWrite: 0, context: 34_000, output: 500 }
                ],
                total: 2,
                medianContext: 29_000,
                peakContext: 34_000,
                peakRound: 2,
                lastContext: 34_000
              },
              modelContextLimit: 1_000_000
            }
          }
        }
      }),
      makeItem(202, 'Item sem execuções'),
      makeItem(203, 'Item só bot principal', {
        chatId: 'chat-root-203',
        usage: {
          timeStatus: 'closed',
          createdAtMs: NOW - 600_000,
          closedAtMs: NOW - 300_000,
          principal: {
            chatId: 'chat-root-203',
            tokens: { input: 5_000, output: 500, cacheRead: 20_000, cacheWrite: 0, reasoning: 0 },
            rounds: {
              rounds: [
                { atMs: NOW - 400_000, input: 5_000, cacheRead: 20_000, cacheWrite: 0, context: 25_000, output: 500 }
              ],
              total: 1,
              medianContext: 25_000,
              peakContext: 25_000,
              peakRound: 1,
              lastContext: 25_000
            },
            modelContextLimit: 1_000_000
          }
        }
      })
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
  harness.responders.set(201, () => makeInsights201())
  harness.responders.set(202, () => emptyInsights(202))
  harness.responders.set(203, () => emptyInsights(203))
  return harness
}

function findItem(harness: Harness, number: number): TaskFlowItem {
  const item = harness.currentSnapshot().items.find((entry) => entry.number === number)
  assert.ok(item, `item ${number} deveria existir no snapshot`)
  return item
}

function clickDrawer(harness: Harness, dataset: Record<string, string>): void {
  harness.drawer.dispatch('click', {
    target: new MockElement({ dataset }),
    stopPropagation: () => undefined
  })
}

function keyDrawer(harness: Harness, key: string, dataset: Record<string, string>): boolean {
  let prevented = false
  harness.drawer.dispatch('keydown', {
    key,
    target: new MockElement({ dataset }),
    preventDefault: () => {
      prevented = true
    },
    stopPropagation: () => undefined
  })
  return prevented
}

test('Drawer Grafo DAG: abre na 1ª linha do Gantt; clique e teclado em nós atualizam inspetor e estado selecionado', async () => {
  const harness = await prepareTest()
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph="1"'))
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w1"'))
  assert.equal((html.match(/data-exec-graph-node="/g) ?? []).length, 5)
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))
  assert.ok(html.includes('class="pill exec-state st-done"'))
  assert.ok(html.includes('Inspetor'))
  assert.ok(html.includes('Preparar base do grafo'))
  assert.ok(html.includes('exec-rounds'))
  assert.ok(html.includes('cache hit'))
  assert.ok(html.includes('data-toggle-worker-report="ctx_w1"'))
  assert.ok(!/NaN|Infinity/.test(html))

  clickDrawer(harness, { execGraphNode: 'worker:ctx_w3' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w3"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w3"'))
  assert.ok(html.includes('class="pill exec-state st-work"'))
  assert.ok(html.includes('● Executando'))
  assert.ok(html.includes('mediana'))
  assert.ok(html.includes('pico'))
  assert.ok(html.includes('data-toggle-worker-report="ctx_w3"'))
  assert.ok(html.includes(LONG_TITLE))

  const requestsBefore = harness.requests.length
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w1"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))
  assert.ok(html.includes('class="pill exec-state st-done"'))
  assert.ok(html.includes('Preparar base do grafo'))
  assert.ok(html.includes('data-exec-graph-node="worker:ctx_w1"'))
  assert.ok(html.includes('data-selected="true"'))
  assert.equal(harness.requests.length, requestsBefore, 'clique em nó não dispara navegação/RPC')

  const enterPrevented = keyDrawer(harness, 'Enter', { execGraphNode: 'handoff:h1' })
  assert.equal(enterPrevented, true)
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="handoff:h1"'))
  assert.ok(html.includes('data-exec-inspector-node="handoff:h1"'))
  assert.ok(html.includes('class="pill exec-state st-rev"'))
  assert.ok(html.includes('Handoff → Exec-Bot') === false)
  assert.ok(html.includes('Exec-Bot'))
  assert.ok(html.includes('Coordenador'))
  assert.ok(html.includes('data-open-bot="bot-exec"'))
  assert.ok(html.includes('data-chat-id="chat-handoff-201"'))
  assert.ok(html.includes('Abrir chat ↗'))

  const spacePrevented = keyDrawer(harness, ' ', { execGraphNode: 'root' })
  assert.equal(spacePrevented, true)
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="root"'))
  assert.ok(html.includes('data-exec-inspector-node="root"'))
  assert.ok(html.includes('class="pill exec-state st-work"'))
  assert.ok(html.includes('Bot principal · Owner-Bot'))
  assert.ok(html.includes('data-open-bot="bot-owner"'))
  assert.ok(html.includes('data-chat-id="chat-root-201"'))
  assert.ok(html.includes('data-dom-key="principal:201"'))

  harness.closeDrawer()
})

test('Drawer Grafo DAG: toggle Grafo | Lista alterna visões e preserva modo e nó selecionado após refresh in-place', async () => {
  const harness = await prepareTest()
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="graph"'))
  assert.ok(html.includes('data-exec-view="graph" aria-pressed="true"'))
  assert.ok(html.includes('data-exec-view="list" aria-pressed="false"'))
  assert.ok(html.includes('data-exec-graph'))
  assert.equal(html.includes('class="exec-list"'), false)

  clickDrawer(harness, { execView: 'list' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  assert.ok(html.includes('data-exec-view="list" aria-pressed="true"'))
  assert.ok(html.includes('class="exec-list"'))
  assert.equal((html.match(/data-exec-dispatch="ctx_w/g) ?? []).length >= 3, true)
  assert.equal(html.includes('data-exec-graph="1"'), false)
  assert.equal(html.includes('data-exec-inspector'), false)

  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  assert.ok(html.includes('class="exec-list"'))
  assert.equal(html.includes('data-exec-graph="1"'), false)

  clickDrawer(harness, { execView: 'graph' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="graph"'))
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w1"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))

  clickDrawer(harness, { execGraphNode: 'worker:ctx_w2' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w2"'))
  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="graph"'))
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w2"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w2"'))

  clickDrawer(harness, { execView: 'list' })
  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  assert.ok(html.includes('class="exec-list"'))
  clickDrawer(harness, { execView: 'graph' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w2"'))

  harness.closeDrawer()
})

test('Drawer Grafo DAG: troca de item aplica seleção inteligente e item sem execuções degrada limpo', async () => {
  const harness = await prepareTest()
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w1' })
  assert.ok(harness.drawer.innerHTML.includes('data-exec-inspector-node="worker:ctx_w1"'))

  harness.openItem(findItem(harness, 203))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="root"'))
  assert.ok(html.includes('data-exec-inspector-node="root"'))
  assert.equal((html.match(/data-exec-graph-node="/g) ?? []).length, 1)
  assert.ok(html.includes('Bot principal · Owner-Bot'))

  harness.openItem(findItem(harness, 201))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w1"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))

  harness.openItem(findItem(harness, 202))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="graph"'))
  assert.ok(html.includes('data-exec-graph-empty="1"'))
  assert.ok(html.includes('Nenhuma execução registrada ainda'))
  assert.ok(html.includes('data-exec-view="list"'))
  assert.equal(html.includes('data-exec-graph-node'), false)
  assert.equal(html.includes('data-exec-inspector'), false)
  assert.equal(/NaN|Infinity/.test(html), false)

  harness.closeDrawer()
})

test('Drawer Grafo DAG: EN i18n, tema via variáveis CSS e conformidade CSP sem handlers inline', async () => {
  const harness = await prepareTest()
  await harness.updateSnapshot({ language: 'en' })
  harness.responders.set(201, () => makeInsights201())
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  const html = harness.drawer.innerHTML
  for (const expected of [
    'Executions',
    'Graph',
    'List',
    'Inspector',
    'Main bot',
    'Handoff',
    'Healthy',
    'Alert',
    'Idle',
    'Macro chain',
    'Workers Gantt',
    'chronological, BRT',
    '● Working',
    'median',
    'peak'
  ]) {
    assert.ok(html.includes(expected), `EN ausente no grafo: ${expected}`)
  }
  for (const leaked of [
    'Execuções',
    'Executando',
    'rodadas',
    'mediana',
    'Abrir chat ↗',
    'Bot principal',
    'Saudável',
    'Ocioso'
  ]) {
    assert.equal(html.includes(leaked), false, `string PT vazou no grafo EN: ${leaked}`)
  }
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'handler inline proibido por CSP')
  assert.equal(/javascript:/i.test(html), false)
  assert.ok(html.includes('role="button"'))
  assert.ok(html.includes('tabindex="0"'))
  assert.ok(html.includes('aria-pressed="true"'))

  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
  assert.match(css, /\.exec-graph-chain-chip\[data-tone="blue"\][^{]*\{[^}]*var\(--tf-bot-chat\)/s)
  assert.match(css, /\.exec-graph-gantt-phase\[data-tone="purple"\][^{]*\{[^}]*var\(--tf-bot-handoff\)/s)
  assert.match(css, /\.exec-graph-gantt-row\[data-tone="green"\][^{]*\{[^}]*var\(--tf-bot-green\)/s)
  assert.match(css, /\.exec-graph-gantt-row\[data-tone="amber"\][^{]*\{[^}]*var\(--tf-needs\)/s)
  assert.match(css, /\.exec-graph-gantt-row\[data-tone="idle"\][^{]*\{[^}]*var\(--tf-bot-idle\)/s)
  assert.match(css, /\.exec-graph-gantt\s*\{[^}]*background:\s*var\(--tf-card\)/s)
  assert.match(css, /\.exec-graph-gantt\s*\{[^}]*border:\s*1px solid var\(--tf-border\)/s)
  assert.match(css, /\.exec-graph-chain\s*\{[^}]*background:\s*var\(--tf-card\)/s)
  assert.equal(css.includes('.exec-graph-svg'), false)
  assert.equal(css.includes('.exec-graph-node-box'), false)

  harness.closeDrawer()
})

test('Drawer Grafo DAG: pílula exec-state sempre recebe classe st-* válida no inspetor', async () => {
  const harness = await prepareTest()
  const failedInsights = makeInsights201()
  failedInsights.workers.items.push(worker('ctx_fail', 4, 'Falhar validação', { status: 'failed' }))
  harness.responders.set(201, () => failedInsights)
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  clickDrawer(harness, { execGraphNode: 'worker:ctx_fail' })
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_fail"'))
  assert.ok(html.includes('class="pill exec-state st-error"'))
  harness.closeDrawer()

  const rootCases: Array<[TaskFlowItem['status'], string]> = [
    ['needs-you', 'st-needs'],
    ['waiting', 'st-wait'],
    ['planned', 'st-idle']
  ]
  for (const [status, tone] of rootCases) {
    const snapshot = harness.currentSnapshot()
    await harness.updateSnapshot({
      items: snapshot.items.map((item) => (item.number === 203 ? { ...item, status } : item))
    })
    harness.openItem(findItem(harness, 203))
    await harness.flush()
    html = harness.drawer.innerHTML
    assert.ok(html.includes('data-exec-inspector-node="root"'))
    assert.ok(
      html.includes(`class="pill exec-state ${tone}"`),
      `pílula do inspetor deveria usar ${tone} para status ${status}`
    )
    harness.closeDrawer()
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({
    items: snapshot.items.map((item) =>
      item.number === 203 ? { ...item, status: 'in-progress' as const } : item
    )
  })
})

function validationGraphFixture(): {
  bots: BotNode[]
  item: TaskFlowItem
  insights: ItemInsights
} {
  const teamLead = makeBot('bot-team', 'Team lead', 'team-lead', 'assets/bot-mascots/A1.svg')
  const orcaDev = makeBot('bot-dev', 'Orca-Dev', 'orca-dev', 'data:image/png;base64,AAAA')
  const validator = makeBot(
    'bot-val',
    'Validador-Entregas',
    'validador-entregas',
    'assets/bot-mascots/B1.svg'
  )
  const w1 = worker('ctx_v1', 1, 'Preparar entrega', {
    stageLabel: 'R1 · Execução',
    startedAtMs: NOW - 900_000,
    completedAtMs: NOW - 800_000,
    durationMs: 100_000
  })
  const w2 = worker('ctx_v2', 2, 'Corrigir retrabalho', {
    stageLabel: 'R2 · Retrabalho',
    startedAtMs: NOW - 600_000,
    completedAtMs: NOW - 500_000,
    durationMs: 100_000
  })
  const insights: ItemInsights = {
    itemNumber: 301,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 2, highContextCount: 0, items: [w1, w2] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  const item = makeItem(301, 'Item com validação real R1 e R2', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    linkedDispatches: ['ctx_v1', 'ctx_v2'],
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 1_000_000,
      closedAtMs: NOW - 400_000,
      delegatedSessions: [
        {
          sessionId: 'sess-dev',
          messageId: 'msg-dev',
          chatId: 'sess-dev',
          depth: 1,
          createdAtMs: NOW - 950_000,
          targetBotId: 'bot-dev',
          targetBotName: 'Orca-Dev',
          model: 'deepseek-v4.1-flash',
          modelContextLimit: 1_000_000,
          workerDispatchIds: ['ctx_v1', 'ctx_v2'],
          tokens: { input: 40_000, output: 3_000, cacheRead: 160_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 940_000, input: 10_000, cacheRead: 40_000, cacheWrite: 0, context: 200_000, output: 700 },
              { atMs: NOW - 930_000, input: 10_000, cacheRead: 60_000, cacheWrite: 0, context: 420_000, output: 800 }
            ],
            total: 4,
            medianContext: 300_000,
            peakContext: 420_000,
            peakRound: 4,
            lastContext: 420_000
          }
        },
        {
          sessionId: 'sess-val-r1',
          messageId: 'msg-val-r1',
          chatId: 'sess-val-r1',
          depth: 2,
          createdAtMs: NOW - 780_000,
          targetBotId: 'bot-val',
          targetBotName: 'Validador-Entregas',
          model: 'deepseek-v4.1-flash',
          modelContextLimit: 1_000_000,
          workerDispatchIds: ['ctx_v1'],
          tokens: { input: 8_000, output: 1_000, cacheRead: 30_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 775_000, input: 8_000, cacheRead: 30_000, cacheWrite: 0, context: 120_000, output: 1_000 }
            ],
            total: 2,
            medianContext: 100_000,
            peakContext: 120_000,
            peakRound: 2,
            lastContext: 120_000
          }
        },
        {
          sessionId: 'sess-val-r2',
          messageId: 'msg-val-r2',
          chatId: 'sess-val-r2',
          depth: 2,
          createdAtMs: NOW - 480_000,
          targetBotId: 'bot-val',
          targetBotName: 'Validador-Entregas',
          workerDispatchIds: ['ctx_v2']
        }
      ]
    }
  })
  return {
    bots: [teamLead, orcaDev, validator],
    item,
    insights
  }
}

test('Drawer Item 172: fluxo R1→R2 com validador real, nomes completos, avatar SVG, ctx real e clique no validador', async () => {
  const harness = await prepareTest()
  const fixture = validationGraphFixture()
  await harness.updateSnapshot({
    bots: fixture.bots,
    items: [...harness.currentSnapshot().items.filter((entry) => entry.number !== 301), fixture.item],
    language: 'pt-BR'
  })
  harness.responders.set(301, () => fixture.insights)
  harness.openItem(findItem(harness, 301))
  await harness.flush()
  let html = harness.drawer.innerHTML

  assert.ok(html.includes('data-exec-graph="1"'))
  assert.ok(html.includes('data-exec-graph-view="chain-gantt"'))
  assert.ok(html.includes('data-exec-graph-chain="1"'))
  assert.ok(html.includes('data-exec-gantt="1"'))
  assert.equal((html.match(/data-exec-graph-chain-chip="1"/g) ?? []).length, 3)
  assert.equal((html.match(/data-exec-gantt-row="/g) ?? []).length, 4)
  assert.equal((html.match(/data-exec-node-kind="validator"/g) ?? []).length, 3)
  assert.ok(html.includes('>Team lead<'))
  assert.ok(html.includes('>Orca-Dev<'))
  assert.ok(html.includes('>Validador-Entregas<'))
  assert.ok(html.includes('R1 · Worker #1'))
  assert.ok(html.includes('R2 · Worker #2'))
  assert.ok(html.includes('Validador (R1)'))
  assert.ok(html.includes('Validador (R2)'))
  assert.ok(html.includes('Coordenador'))
  assert.ok(html.includes('42%'))
  assert.ok(html.includes('4 rodadas'))
  assert.equal(html.includes('Handoff →'), false)
  assert.equal(html.includes('Bot princip...'), false)
  assert.equal(html.includes('Bot princip…'), false)
  assert.ok(html.includes('src="data:image/png;base64,AAAA"'))
  for (const workerId of ['worker:ctx_v1', 'worker:ctx_v2']) {
    const start = html.indexOf(`data-exec-gantt-row="${workerId}"`)
    assert.ok(start >= 0, `linha Gantt do worker ausente: ${workerId}`)
    const nodeHtml = html.slice(start, html.indexOf('</div>', start))
    assert.ok(
      nodeHtml.includes('exec-graph-node-agent-icon'),
      `worker ${workerId} deve exibir ícone do agente/worker`
    )
    assert.ok(
      nodeHtml.includes('src="../assets/agent-icons/opencode.png"'),
      `worker ${workerId} deve exibir ícone OpenCode (agente real ou fallback)`
    )
    assert.equal(nodeHtml.includes('data:image/png;base64,AAAA'), false)
    assert.equal(nodeHtml.includes('A1.svg'), false)
  }
  assert.ok(html.includes('data-ctx-measured="true"'))
  assert.ok(html.includes('data-ctx-measured="false"'))

  assert.equal(html.includes('H · Handoff'), false)
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_v1"'))
  const edges = [...html.matchAll(/data-exec-graph-edge="([^"]+)"/g)].map((match) =>
    match[1].replace(/&gt;/g, '>')
  )
  assert.equal(edges.some((edge) => edge.startsWith('worker:ctx_v1->worker:ctx_v2')), false)
  assert.ok(edges.some((edge) => edge.startsWith('worker:ctx_v1->validator:sess-val-r1')))
  assert.ok(edges.some((edge) => edge.startsWith('validator:sess-val-r1->worker:ctx_v2')))
  assert.ok(edges.some((edge) => edge.startsWith('worker:ctx_v2->validator:sess-val-r2')))

  clickDrawer(harness, { execGraphNode: 'validator:sess-val-r1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="validator:sess-val-r1"'))
  assert.ok(html.includes('data-exec-validator="validator:sess-val-r1"'))
  assert.ok(html.includes('data-exec-inspector-kind="validator"'))
  assert.ok(html.includes('Validador (R1)'))
  assert.ok(html.includes('Validador-Entregas'))
  assert.ok(html.includes('12%'))
  assert.ok(html.includes('data-open-bot="bot-val"'))
  assert.ok(html.includes('data-chat-id="sess-val-r1"'))
  assert.ok(html.includes('Abrir chat ↗'))
  assert.ok(html.includes('data-exec-graph-selected="validator:sess-val-r1"'))
  assert.ok(html.includes('mediana'))
  assert.ok(html.includes('pico'))

  clickDrawer(harness, { execView: 'list' })
  await harness.updateSnapshot({})
  clickDrawer(harness, { execView: 'graph' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="validator:sess-val-r1"'))
  assert.ok(html.includes('data-exec-inspector-node="validator:sess-val-r1"'))

  await harness.updateSnapshot({ language: 'en' })
  harness.openItem(findItem(harness, 301))
  await harness.flush()
  html = harness.drawer.innerHTML
  for (const expected of ['Graph', 'List', 'Inspector', 'Coordinator', 'Validator', 'Validator (R1)']) {
    assert.ok(html.includes(expected), `EN ausente no grafo com validador: ${expected}`)
  }
  for (const leaked of ['Validador (R1)', 'Coordenador', 'Handoff →', 'Bot princip']) {
    assert.equal(html.includes(leaked), false, `PT vazou no grafo EN: ${leaked}`)
  }
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'handler inline proibido por CSP')
  assert.equal(/javascript:/i.test(html), false)

  await harness.updateSnapshot({ language: 'pt-BR' })
  harness.closeDrawer()
})

test('Drawer Item 172: sem validador real não cria nó/aresta de validação nem atalho Worker #1 → Worker #2', async () => {
  const harness = await prepareTest()
  await harness.updateSnapshot({ language: 'pt-BR' })
  const existing = harness.currentSnapshot()
  const item = makeItem(302, 'Item com 2 workers sequenciais sem validador', {
    ownerBotId: 'bot-owner',
    ownerBotName: 'Owner-Bot',
    linkedDispatches: ['ctx_s1', 'ctx_s2'],
    handoffTargetName: 'Exec-Bot',
    handoffTargetBotId: 'bot-exec',
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 700_000,
      closedAtMs: NOW - 100_000,
      delegatedSessions: [
        {
          sessionId: 'sess-exec',
          messageId: 'msg-exec',
          chatId: 'sess-exec',
          depth: 1,
          createdAtMs: NOW - 650_000,
          targetBotId: 'bot-exec',
          targetBotName: 'Exec-Bot',
          workerDispatchIds: ['ctx_s1', 'ctx_s2']
        }
      ]
    }
  })
  const s1 = worker('ctx_s1', 1, 'Primeira rodada', {
    startedAtMs: NOW - 600_000,
    completedAtMs: NOW - 500_000,
    durationMs: 100_000
  })
  const s2 = worker('ctx_s2', 2, 'Segunda rodada', {
    startedAtMs: NOW - 400_000,
    completedAtMs: NOW - 200_000,
    durationMs: 200_000
  })
  const insights: ItemInsights = {
    itemNumber: 302,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 2, highContextCount: 0, items: [s1, s2] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  await harness.updateSnapshot({
    items: [...existing.items.filter((entry) => entry.number !== 302), item]
  })
  harness.responders.set(302, () => insights)
  harness.openItem(findItem(harness, 302))
  await harness.flush()
  const html = harness.drawer.innerHTML
  assert.equal(html.includes('data-exec-node-kind="validator"'), false)
  assert.equal(/data-edge-kind="validation"/.test(html), false)
  const edges = [...html.matchAll(/data-exec-graph-edge="([^"]+)"/g)].map((match) =>
    match[1].replace(/&gt;/g, '>')
  )
  assert.equal(edges.some((edge) => edge.startsWith('worker:ctx_s1->worker:ctx_s2')), false)
  assert.ok(edges.some((edge) => edge.startsWith('handoff:sess-exec->worker:ctx_s1')))
  assert.ok(edges.some((edge) => edge.startsWith('handoff:sess-exec->worker:ctx_s2')))
  assert.ok(html.includes('R1 · Worker #1'))
  assert.ok(html.includes('R2 · Worker #2'))
  const graphStart = html.indexOf('data-exec-graph="1"')
  const graphBlock = html.slice(graphStart, html.indexOf('data-exec-inspector="1"', graphStart))
  assert.equal(graphBlock.includes('Validador'), false)
  assert.equal(graphBlock.includes('validator:'), false)
  harness.closeDrawer()
})

test('Drawer Item 176: SVG de nós worker nunca usa avatar da Team lead e usa ícone OpenCode/agente com fallback', async () => {
  const harness = await prepareTest()
  const teamLead = makeBot('bot-team', 'Team lead', 'team-lead', 'data:image/png;base64,TEAMLEAD')
  const orcaDev = makeBot('bot-dev', 'Orca-Dev', 'orca-dev', 'data:image/png;base64,ORCADEV')
  const w1 = worker('ctx_i1', 1, 'Worker com agente opencode')
  const w2 = worker('ctx_i2', 2, 'Worker sem agente')
  const item = makeItem(303, 'Item 176 ícones de worker no grafo', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    linkedDispatches: ['ctx_i1', 'ctx_i2'],
    timelineNodes: [
      {
        id: 'worker:ctx_i1',
        kind: 'worker',
        order: 0,
        title: 'Worker com agente opencode',
        subtitle: 'Worker com agente opencode · Concluído',
        badge: 'Concluído',
        tone: 'worker',
        agent: 'opencode',
        agentIconSrc: null,
        dispatchId: 'ctx_i1'
      },
      {
        id: 'worker:ctx_i2',
        kind: 'worker',
        order: 1,
        title: 'Worker sem agente',
        subtitle: 'Worker sem agente · Concluído',
        badge: 'Concluído',
        tone: 'worker',
        dispatchId: 'ctx_i2'
      }
    ],
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 1_000_000,
      closedAtMs: NOW - 400_000,
      delegatedSessions: [
        {
          sessionId: 'sess-dev',
          messageId: 'msg-dev',
          chatId: 'sess-dev',
          depth: 1,
          createdAtMs: NOW - 950_000,
          targetBotId: 'bot-dev',
          targetBotName: 'Orca-Dev',
          workerDispatchIds: ['ctx_i1', 'ctx_i2']
        }
      ]
    }
  })
  const insights: ItemInsights = {
    itemNumber: 303,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 2, highContextCount: 0, items: [w1, w2] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  await harness.updateSnapshot({
    bots: [teamLead, orcaDev],
    items: [...harness.currentSnapshot().items.filter((entry) => entry.number !== 303), item],
    language: 'pt-BR'
  })
  harness.responders.set(303, () => insights)
  harness.openItem(findItem(harness, 303))
  await harness.flush()
  const html = harness.drawer.innerHTML
  for (const workerId of ['worker:ctx_i1', 'worker:ctx_i2']) {
    const start = html.indexOf(`data-exec-gantt-row="${workerId}"`)
    assert.ok(start >= 0, `worker ausente: ${workerId}`)
    const nodeHtml = html.slice(start, html.indexOf('</div>', start))
    assert.ok(nodeHtml.includes('exec-graph-node-agent-icon'))
    assert.ok(nodeHtml.includes('src="../assets/agent-icons/opencode.png"'))
    assert.equal(nodeHtml.includes('data:image/png;base64,TEAMLEAD'), false)
    assert.equal(nodeHtml.includes('data:image/png;base64,ORCADEV'), false)
  }
  assert.ok(html.includes('src="data:image/png;base64,ORCADEV"'), 'handoff mantém avatar do bot destino')
  harness.closeDrawer()
})

test('Drawer Grafo DAG Item 178: inspetor mostra badge ao vivo neutro, tokens com espaçamento e linha ⚡ Agora só enquanto executa', async () => {
  const harness = await prepareTest()
  const snapshot = harness.currentSnapshot()
  const item201 = snapshot.items.find((entry) => entry.number === 201)!
  const liveUsage = { ...item201.usage, tokensPartial: undefined }
  const liveItem: TaskFlowItem = { ...item201, usage: liveUsage }
  const owner = snapshot.bots.find((bot) => bot.id === 'bot-owner') ?? makeBot('bot-owner', 'Owner-Bot', 'owner', 'assets/bot-mascots/A1.svg')
  const runningWorker: WorkerExecution = {
    dispatchId: 'ctx_w3',
    taskId: 'task-ctx_w3',
    parentBotId: 'bot-owner',
    parentBotName: 'Owner-Bot',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'deepseek-v4.1-flash',
    host: 'Local',
    workspaceLabel: 'worktree',
    state: 'working',
    startedAtMs: NOW - 45_000,
    currentTool: 'Terminal · npx vitest run src/panel/charts.test.ts'
  }
  await harness.updateSnapshot({
    items: snapshot.items.map((entry) => (entry.number === 201 ? liveItem : entry)),
    bots: [
      ...snapshot.bots.filter((bot) => bot.id !== 'bot-owner'),
      { ...owner, activeWorkers: [runningWorker] }
    ]
  })
  harness.responders.set(201, () => makeInsights201())
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))
  assert.equal(html.includes('data-telemetry-state="live"'), false)
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w3' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w3"'))
  assert.ok(html.includes('data-telemetry-state="live"'))
  assert.ok(html.includes('>ao vivo<'))
  assert.equal(html.includes('exec-inspector-telemetry is-partial'), false)
  assert.equal(html.includes('data-telemetry-state="partial"'), false)
  assert.ok(html.includes('⚡ Agora: Terminal · npx vitest run src/panel/charts.test.ts'))
  const stripped = html.replace(/<[^>]*>/g, '')
  assert.ok(stripped.includes('↑ 8,0k · ↻ 50,0k · ↓ 1,0k · 2 rodadas'))
  assert.equal(/(\d|k|M)[↻↓]/.test(stripped), false, '↻/↓ nunca podem ficar colados ao número anterior')
  assert.equal(html.includes('exec-inspector-live-tool'), true)

  clickDrawer(harness, { execGraphNode: 'worker:ctx_w1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))
  assert.equal(html.includes('⚡ Agora:'), false)
  assert.equal(html.includes('exec-inspector-live-tool'), false)
  assert.equal(html.includes('data-telemetry-state="live"'), false)
  assert.equal(html.includes('exec-inspector-telemetry is-live'), false)

  await harness.updateSnapshot({
    items: harness.currentSnapshot().items.map((entry) =>
      entry.number === 201 ? { ...entry, usage: { ...entry.usage, tokensPartial: true } } : entry
    )
  })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-telemetry-state="partial"'))
  assert.ok(html.includes('exec-inspector-telemetry is-partial'))
  assert.ok(html.includes('>parcial<'))
  assert.equal(html.includes('exec-inspector-telemetry is-live'), false)
  assert.equal(html.includes('data-telemetry-state="live"'), false)
  harness.closeDrawer()
})

test('Drawer Opção 3 edge 2: pausa longa de 4h43m isola a fase anterior e mantém paralelas 1A ∥ 1B legíveis na janela principal', async () => {
  const harness = await prepareTest()
  await harness.updateSnapshot({ language: 'pt-BR' })
  const day = Date.UTC(2026, 11, 26, 0, 0, 0)
  const brt = (hour: number, minute: number): number => day + (hour + 3) * 3_600_000 + minute * 60_000
  const disc = worker('ctx_disc', 1, 'Descoberta', {
    startedAtMs: brt(8, 27),
    completedAtMs: brt(8, 31),
    durationMs: 4 * 60_000,
    status: 'succeeded'
  })
  const implA = worker('ctx_1a', 2, 'Onda 1A', {
    startedAtMs: brt(13, 14),
    completedAtMs: brt(13, 17),
    durationMs: 3 * 60_000,
    status: 'succeeded',
    peakContextTokens: 110_000,
    contextLimit: 1_000_000,
    contextAlert: false
  })
  const implB = worker('ctx_1b', 3, 'Onda 1B', {
    startedAtMs: brt(13, 14),
    completedAtMs: brt(13, 30),
    durationMs: 16 * 60_000,
    status: 'succeeded',
    peakContextTokens: 620_000,
    contextLimit: 1_000_000,
    contextAlert: true
  })
  const item = makeItem(304, 'Item com pausa longa e workers paralelos', {
    status: 'done',
    linkedDispatches: ['ctx_disc', 'ctx_1a', 'ctx_1b'],
    usage: {
      timeStatus: 'closed',
      createdAtMs: brt(8, 20),
      closedAtMs: brt(14, 0)
    }
  })
  const insights: ItemInsights = {
    itemNumber: 304,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 3, highContextCount: 1, items: [disc, implA, implB] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({
    items: [...snapshot.items.filter((entry) => entry.number !== 304), item]
  })
  harness.responders.set(304, () => insights)
  harness.openItem(findItem(harness, 304))
  await harness.flush()
  const html = harness.drawer.innerHTML

  assert.ok(html.includes('data-exec-gantt="1"'))
  assert.ok(html.includes('data-exec-gantt-pause="1"'))
  assert.ok(html.includes('data-exec-gantt-rows="2"'))
  assert.ok(html.includes('data-exec-graph-phase="previous"'))
  assert.ok(html.includes('data-exec-graph-node="worker:ctx_disc"'))
  assert.ok(html.includes('⏸ Pausa de 4h43m'))
  assert.ok(html.includes('13:14'))
  assert.ok(html.includes('13:30'))
  assert.ok(html.includes('>BRT<'))

  const barMetrics = (nodeId: string) => {
    const start = html.indexOf(`data-exec-gantt-row="${nodeId}"`)
    assert.ok(start >= 0, `linha Gantt ausente: ${nodeId}`)
    const match = /style="left:([\d.]+)%;width:([\d.]+)%"/.exec(html.slice(start, start + 1600))
    assert.ok(match, `barra sem left/width: ${nodeId}`)
    return { left: Number(match[1]), width: Number(match[2]) }
  }
  const barA = barMetrics('worker:ctx_1a')
  const barB = barMetrics('worker:ctx_1b')
  assert.equal(barA.left, barB.left, 'workers paralelos compartilham o início na trilha')
  assert.ok(barA.width > 10, `barra 1A esmagada: ${barA.width}%`)
  assert.ok(barB.width > barA.width, '1B mais longa que 1A')
  assert.equal(barB.width, 100)

  clickDrawer(harness, { execGraphNode: 'worker:ctx_disc' })
  const afterClick = harness.drawer.innerHTML
  assert.ok(afterClick.includes('data-exec-inspector-node="worker:ctx_disc"'))
  assert.ok(afterClick.includes('data-exec-graph-selected="worker:ctx_disc"'))
  harness.closeDrawer()
})

test('Drawer Opção 3 edge 3: cadeia e Gantt selecionam nó, S5 hidrata avatares, ao vivo some em nó concluído e RN dispara rounds:details', async () => {
  const harness = await prepareTest()
  const snapshot = harness.currentSnapshot()
  const item201 = snapshot.items.find((entry) => entry.number === 201)!
  const liveItem: TaskFlowItem = {
    ...item201,
    usage: { ...item201.usage, tokensPartial: undefined }
  }
  await harness.updateSnapshot({
    language: 'pt-BR',
    items: snapshot.items.map((entry) => (entry.number === 201 ? liveItem : entry))
  })
  panelState.botAssets = {
    assetsVersion: 's5-edge3',
    payload: {
      assetsVersion: 's5-edge3',
      bots: {
        'bot-exec': { avatar: 'data:image/png;base64,S5EXEC' }
      }
    }
  }
  harness.responders.set(201, () => makeInsights201())
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  let html = harness.drawer.innerHTML

  assert.ok(html.includes('data-exec-graph-chain="1"'))
  assert.ok(html.includes('data-exec-gantt="1"'))
  assert.ok(html.includes('data-exec-graph-chain-chip="1"'))
  assert.ok(html.includes('data-exec-gantt-row="worker:ctx_w1"'))
  assert.ok(html.includes('data-exec-graph-node="root"'))
  assert.ok(html.includes('data-exec-graph-node="handoff:h1"'))
  assert.equal(html.includes('H · Handoff'), false)
  assert.ok(html.includes('src="data:image/png;base64,S5EXEC"'), 'avatar S5 no chip da cadeia macro')

  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))
  assert.equal(html.includes('exec-inspector-telemetry is-live'), false)
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w3' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w3"'))
  assert.ok(html.includes('exec-inspector-telemetry is-live'))
  assert.ok(html.includes('>ao vivo<'))

  clickDrawer(harness, { execGraphNode: 'handoff:h1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="handoff:h1"'))
  assert.ok(html.includes('data-exec-graph-selected="handoff:h1"'))
  assert.equal(html.includes('exec-inspector-telemetry is-live'), false)
  assert.equal(html.includes('data-telemetry-state="live"'), false)

  clickDrawer(harness, { execGraphNode: 'worker:ctx_w1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w1"'))
  assert.equal(html.includes('exec-inspector-telemetry is-live'), false)
  assert.equal(html.includes('data-telemetry-state="live"'), false)

  const requestsBefore = harness.requests.length
  clickDrawer(harness, {
    roundDetailTrigger: '1',
    roundProvider: 'opencode',
    roundSessionId: '',
    roundIndex: '0',
    roundScopeKey: 'rounds:worker'
  })
  await harness.flush()
  const roundsRequest = harness.requests
    .slice(requestsBefore)
    .find((entry) => entry.name === 'rounds:details')
  assert.ok(roundsRequest, 'clique na barra RN do inspetor deve disparar rounds:details')

  const enterPrevented = keyDrawer(harness, 'Enter', { execGraphNode: 'worker:ctx_w2' })
  assert.equal(enterPrevented, true)
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w2"'))
  const spacePrevented = keyDrawer(harness, ' ', { execGraphNode: 'root' })
  assert.equal(spacePrevented, true)
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="root"'))
  assert.ok(html.includes('data-exec-node-id="root"'))
  harness.closeDrawer()
})

test('Item 180: cliques de Worker no drawer/grafo/lista carregam data-agent-session-id do worktree', async () => {
  const harness = await prepareTest()
  const agentSessionId = '33333333-3333-4333-8333-333333333333'
  const activeWorker: WorkerExecution = {
    dispatchId: 'ctx_w3',
    taskId: 'task-ctx-w3',
    parentBotId: 'bot-owner',
    parentBotName: 'Owner-Bot',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'item180-worker-focus',
    workspaceId: 'ws-180',
    worktreeBranch: 'feat/worker',
    worktreeIdentityKey: 'wt2:local:abc',
    agentSessionId,
    state: 'working',
    kind: 'worker',
    startedAtMs: NOW - 45_000
  }
  const bots = harness
    .currentSnapshot()
    .bots.map((bot) =>
      bot.id === 'bot-owner' ? { ...bot, activeWorkers: [activeWorker] } : bot
    )
  await harness.updateSnapshot({ bots })
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w3' })

  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-open-workspace="ws-180"'))
  assert.ok(html.includes(`data-agent-session-id="${agentSessionId}"`))
  assert.ok(
    (html.match(new RegExp(`data-agent-session-id="${agentSessionId}"`, 'g')) ?? []).length >= 2,
    'grafo/inspetor/topo devem carregar o agentSessionId'
  )

  clickDrawer(harness, { execView: 'list' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  assert.ok(html.includes(`data-agent-session-id="${agentSessionId}"`))
  assert.ok(html.includes('data-open-workspace="ws-180"'))

  const activityButton = activityOpenTargetButtonHtml({
    kind: 'workspace',
    workspaceId: 'ws-180',
    identityKey: 'wt2:local:abc',
    branch: 'feat/worker',
    hostId: 'local',
    agentSessionId,
    label: 'Worker #1'
  })
  assert.ok(activityButton.includes(`data-agent-session-id="${agentSessionId}"`))
  assert.ok(activityButton.includes('data-open-workspace="ws-180"'))
})

function makeWave410Fixture(): { item: TaskFlowItem; insights: ItemInsights } {
  const NOW = Date.now()
  const wave1 = worker('ctx_wave1', 1, 'Item 410 Onda 1A: leitor lazy RPC rounds:details', {
    startedAtMs: NOW - 300_000,
    completedAtMs: NOW - 180_000,
    durationMs: 120_000,
    status: 'succeeded',
    peakContextTokens: 110_000,
    contextLimit: 1_000_000,
    contextAlert: false
  })
  const wave2 = worker('ctx_wave2', 2, 'Frente B: remover Detalhes e Chat de handoff', {
    startedAtMs: NOW - 170_000,
    completedAtMs: undefined,
    durationMs: undefined,
    status: 'working',
    inProgress: true,
    peakContextTokens: 620_000,
    contextLimit: 1_000_000,
    contextAlert: true
  })
  const fillers = [3, 4, 5, 6].map((n) =>
    worker(`ctx_wave${n}`, n, `Onda ${n - 1}: etapa intermediaria`, {
      startedAtMs: NOW - (170 - (n - 2) * 10) * 1000 + 10_000,
      completedAtMs: NOW - (170 - (n - 2) * 10) * 1000 + 20_000,
      durationMs: 10_000,
      status: 'succeeded',
      peakContextTokens: 50_000,
      contextLimit: 1_000_000,
      contextAlert: false
    })
  )
  const wave7 = worker('ctx_wave7', 7, 'Micro-fix: isSnapshotPayload aceitar S5', {
    startedAtMs: NOW - 60_000,
    completedAtMs: NOW - 50_000,
    durationMs: 10_000,
    status: 'succeeded',
    peakContextTokens: 60_000,
    contextLimit: 1_000_000,
    contextAlert: false
  })
  const allWorkers = [wave1, wave2, ...fillers, wave7]
  const item = makeItem(410, 'Item com tooltip multi-ondas', {
    status: 'in-progress',
    linkedDispatches: ['ctx_wave1', 'ctx_wave2', ...fillers.map((entry) => entry.dispatchId), 'ctx_wave7'],
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 360_000,
      dispatches: {
        ctx_wave1: {
          dispatchedAtMs: NOW - 300_000,
          completedAtMs: NOW - 180_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          tokens: { input: 1_000, output: 500, cacheRead: 99_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 200_000, input: 1_000, cacheRead: 99_000, cacheWrite: 0, context: 110_000, output: 500 }
            ],
            total: 160,
            medianContext: 90_000,
            peakContext: 110_000,
            peakRound: 160,
            lastContext: 110_000
          },
          modelContextLimit: 1_000_000
        },
        ctx_wave2: {
          dispatchedAtMs: NOW - 170_000,
          timingStatus: 'running',
          workerState: 'working',
          tokens: { input: 3_000, output: 500, cacheRead: 97_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 100_000, input: 1_500, cacheRead: 48_500, cacheWrite: 0, context: 600_000, output: 250 },
              { atMs: NOW - 50_000, input: 1_500, cacheRead: 48_500, cacheWrite: 0, context: 620_000, output: 250 }
            ],
            total: 3,
            medianContext: 600_000,
            peakContext: 620_000,
            peakRound: 2,
            lastContext: 620_000
          },
          modelContextLimit: 1_000_000
        },
        ctx_wave7: {
          dispatchedAtMs: NOW - 60_000,
          completedAtMs: NOW - 50_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          tokens: { input: 500, output: 100, cacheRead: 49_500, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 55_000, input: 500, cacheRead: 49_500, cacheWrite: 0, context: 60_000, output: 100 }
            ],
            total: 21,
            medianContext: 50_000,
            peakContext: 60_000,
            peakRound: 21,
            lastContext: 60_000
          },
          modelContextLimit: 1_000_000
        }
      }
    }
  })
  const insights: ItemInsights = {
    itemNumber: 410,
    found: true,
    generatedAtMs: NOW,
    workers: { total: allWorkers.length, highContextCount: 1, items: allWorkers },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  return { item, insights }
}

function makeFallback411Fixture(): { item: TaskFlowItem; insights: ItemInsights } {
  const single = worker('ctx_fallback', 1, '', {
    startedAtMs: NOW - 120_000,
    completedAtMs: NOW - 60_000,
    durationMs: 60_000,
    status: 'succeeded',
    peakContextTokens: 0
  })
  const item = makeItem(411, 'Item com worker sem título real', {
    status: 'done',
    linkedDispatches: ['ctx_fallback']
  })
  const insights: ItemInsights = {
    itemNumber: 411,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 1, highContextCount: 0, items: [single] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  return { item, insights }
}

function activeGanttTooltipHtml(html: string): string {
  const marker = 'data-exec-gantt-tooltip="1"'
  const markerIndex = html.indexOf(marker)
  assert.ok(markerIndex >= 0, 'tooltip Gantt ausente')
  const start = html.lastIndexOf('<div', markerIndex)
  const templateIndex = html.indexOf('<template data-exec-gantt-tooltip-template', markerIndex)
  return html.slice(start, templateIndex >= 0 ? templateIndex : undefined)
}

function ganttRowMarkup(html: string, nodeId: string): string {
  const marker = `data-exec-gantt-row="${nodeId}"`
  const start = html.indexOf(marker)
  assert.ok(start >= 0, `linha Gantt ausente: ${nodeId}`)
  const rowStart = html.lastIndexOf('<div', start)
  const rowEnd = html.indexOf('</div>', start)
  return html.slice(rowStart, rowEnd + 6)
}

async function openWave410(harness: Harness, language: 'pt-BR' | 'en' = 'pt-BR'): Promise<{ item: TaskFlowItem; insights: ItemInsights }> {
  const fixture = makeWave410Fixture()
  await harness.updateSnapshot({
    language,
    items: [...harness.currentSnapshot().items.filter((entry) => entry.number !== 410), fixture.item]
  })
  harness.responders.set(410, () => fixture.insights)
  harness.openItem(findItem(harness, 410))
  await harness.flush()
  return fixture
}

test('Item 181 Gantt: tooltip estilizado CSP-safe multi-ondas, status único, métricas e barras estreitas sem 4..', async () => {
  const harness = await prepareTest()
  await openWave410(harness)
  let html = harness.drawer.innerHTML

  assert.ok(html.includes('data-exec-gantt="1"'))
  assert.ok(html.includes('class="exec-gantt-tooltip"'))
  assert.ok(html.includes('data-exec-gantt-tooltip="1"'))
  assert.ok(html.includes('role="status" aria-live="polite"'))
  assert.ok(html.includes('<span class="exec-graph-gantt-label">R1 · Onda 1A</span>'))
  assert.ok(html.includes('<span class="exec-graph-gantt-label">R2 · Frente B</span>'))
  assert.ok(html.includes('<span class="exec-graph-gantt-label">R7 · Micro-fix</span>'))

  const wave1Row = ganttRowMarkup(html, 'worker:ctx_wave1')
  assert.ok(wave1Row.includes('<span class="exec-graph-gantt-bar-text">11%</span>'), wave1Row)
  const wave7Row = ganttRowMarkup(html, 'worker:ctx_wave7')
  assert.ok(wave7Row.includes('data-exec-gantt-bar="1"'))
  assert.equal(wave7Row.includes('exec-graph-gantt-bar-text'), false)
  assert.equal(html.includes('4..'), false)

  clickDrawer(harness, { execGanttRow: 'worker:ctx_wave1' })
  html = harness.drawer.innerHTML
  let tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_wave1"'))
  assert.ok(tooltip.includes('class="exec-gantt-tooltip-title">R1 · Onda 1A — Onda 1A: leitor lazy RPC rounds:details<'))
  assert.ok(tooltip.includes('exec-gantt-tooltip-status is-ok'))
  assert.ok(tooltip.includes('● Concluído'))
  assert.equal(tooltip.includes('Concluído · Concluído'), false)
  assert.equal((tooltip.match(/Concluído/g) ?? []).length, 1)
  assert.ok(tooltip.includes('BRT'))
  assert.ok(tooltip.includes('2m0s'))
  assert.ok(tooltip.includes('160 rodadas'))
  assert.ok(tooltip.includes('Contexto pico:'))
  assert.ok(tooltip.includes('exec-gantt-tooltip-meter is-ok'))
  assert.ok(tooltip.includes('width:11%'))
  assert.ok(tooltip.includes('exec-gantt-tooltip-pct is-ok'))
  assert.ok(tooltip.includes('11% (110,0k)'))
  assert.ok(tooltip.includes('cache hit 99%'))

  clickDrawer(harness, { execGanttRow: 'worker:ctx_wave2' })
  html = harness.drawer.innerHTML
  tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_wave2"'))
  assert.ok(tooltip.includes('R2 · Frente B — Frente B: remover Detalhes e Chat de handoff'))
  assert.ok(tooltip.includes('exec-gantt-tooltip-status is-run'))
  assert.ok(tooltip.includes('● Executando'))
  assert.ok(tooltip.includes('→ agora'))
  assert.ok(tooltip.includes('exec-gantt-tooltip-meter is-warn'))
  assert.ok(tooltip.includes('width:62%'))
  assert.ok(tooltip.includes('exec-gantt-tooltip-pct is-warn'))
  assert.ok(tooltip.includes('62% (620,0k)'))
  assert.ok(tooltip.includes('cache hit 97%'))

  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
  assert.match(css, /\.exec-gantt-tooltip\s*\{[^}]*background:[^;]*var\(--tf-card\)/s)
  assert.match(css, /\.exec-gantt-tooltip-status\.is-ok\s*\{[^}]*var\(--tf-bot-green-ink\)/s)
  assert.match(css, /\.exec-gantt-tooltip-status\.is-warn\s*\{[^}]*var\(--tf-needs-ink\)/s)
  assert.match(css, /\.exec-gantt-tooltip-pct\.is-ok\s*\{[^}]*var\(--tf-bot-green-ink\)/s)
  assert.match(css, /\.exec-gantt-tooltip-pct\.is-warn\s*\{[^}]*var\(--tf-needs-ink\)/s)
  assert.match(css, /\.exec-gantt-tooltip-status\.is-handoff\s*\{[^}]*var\(--tf-bot-handoff-ink\)/s)
  assert.match(css, /\.exec-gantt-tooltip-cache\.is-ok\s*\{[^}]*var\(--tf-ctx-ok-ink\)/s)
  assert.match(css, /\.exec-gantt-tooltip-cache\.is-warn\s*\{[^}]*var\(--tf-needs-ink\)/s)
  assert.match(css, /\.exec-graph-gantt-row:hover\s*\{[^}]*background:/s)
  harness.closeDrawer()
})

test('Item 181/183 Gantt: abre na 1ª linha; hover/foco não alteram tooltip nem seleção; clique e teclado sincronizam Inspetor', async () => {
  const harness = await prepareTest()
  await openWave410(harness)
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_wave1"'))
  let tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_wave1"'))
  assert.ok(tooltip.includes('R1 · Onda 1A'))

  harness.drawer.dispatch('mouseenter', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_wave2' } })
  })
  tooltip = activeGanttTooltipHtml(harness.drawer.innerHTML)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_wave1"'), 'hover não pode trocar o card')
  assert.equal(panelState.execGraphSelectedNodeId, 'worker:ctx_wave1')

  harness.drawer.dispatch('mouseover', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_wave2' } })
  })
  tooltip = activeGanttTooltipHtml(harness.drawer.innerHTML)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_wave1"'))

  harness.drawer.dispatch('focus', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_wave7' } })
  })
  tooltip = activeGanttTooltipHtml(harness.drawer.innerHTML)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_wave1"'), 'foco sozinho não seleciona linha')
  assert.equal(panelState.execGraphSelectedNodeId, 'worker:ctx_wave1')

  clickDrawer(harness, { execGanttRow: 'worker:ctx_wave2' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_wave2"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_wave2"'))
  tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_wave2"'))
  assert.ok(tooltip.includes('R2 · Frente B'))

  const enterPrevented = keyDrawer(harness, 'Enter', { execGanttRow: 'worker:ctx_wave7' })
  assert.equal(enterPrevented, true)
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_wave7"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_wave7"'))
  tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_wave7"'))
  assert.ok(tooltip.includes('R7 · Micro-fix'))

  harness.drawer.dispatch('mouseenter', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_wave1' } })
  })
  patchTelemetryDom(harness.currentSnapshot())
  tooltip = activeGanttTooltipHtml(harness.drawer.innerHTML)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_wave7"'))
  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_wave7"'))
  tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_wave7"'))
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'handler inline proibido por CSP')
  harness.closeDrawer()
})

test('Item 181 Gantt: nenhum title nativo em linhas, barras ou container e fallback R1 · Worker #1', async () => {
  const harness = await prepareTest()
  await openWave410(harness)
  const html = harness.drawer.innerHTML
  assert.equal(/<div[^>]*data-exec-gantt-row="[^"]*"[^>]*\stitle=/.test(html), false)
  assert.equal(/<span[^>]*data-exec-gantt-bar="1"[^>]*\stitle=/.test(html), false)
  assert.equal(/<div[^>]*data-exec-gantt="1"[^>]*\stitle=/.test(html), false)
  assert.ok(html.includes('aria-label='))
  harness.closeDrawer()

  const fallback = makeFallback411Fixture()
  await harness.updateSnapshot({
    language: 'pt-BR',
    items: [...harness.currentSnapshot().items.filter((entry) => entry.number !== 411), fallback.item]
  })
  harness.responders.set(411, () => fallback.insights)
  harness.openItem(findItem(harness, 411))
  await harness.flush()
  const fallbackHtml = harness.drawer.innerHTML
  assert.ok(fallbackHtml.includes('<span class="exec-graph-gantt-label">R1 · Worker #1</span>'))
  assert.ok(activeGanttTooltipHtml(fallbackHtml).includes('R1 · Worker #1'))
  harness.closeDrawer()
})

test('Item 181 painel: dois workers na mesma worktree exibem títulos reais e worker novo sem falso Sem saída há 22m', async () => {
  const harness = await prepareTest()
  const snapshot = harness.currentSnapshot()
  const owner = snapshot.bots.find((bot) => bot.id === 'bot-owner') ?? makeBot('bot-owner', 'Owner-Bot', 'owner', 'assets/bot-mascots/A1.svg')
  const shared = {
    taskId: 'task-181',
    parentBotId: 'bot-owner',
    parentBotName: 'Owner-Bot',
    agent: 'opencode' as const,
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local' as const,
    workspaceId: 'ws-181',
    workspaceLabel: 'item180-worker-focus',
    worktreeBranch: 'feat/worker-focus',
    state: 'working' as const,
    kind: 'worker' as const,
    title: 'worker-focus',
    fullTitle: 'worker-focus',
    itemNumber: 180
  }
  const now = Date.now()
  const workerA: WorkerExecution = {
    ...shared,
    dispatchId: 'ctx_181_a',
    startedAtMs: now - 120_000,
    lastOutputAtMs: now - 5_000,
    usage: { taskTitle: 'Item 180 Frente A: dados e isolamento' }
  }
  const workerB: WorkerExecution = {
    ...shared,
    dispatchId: 'ctx_181_b',
    startedAtMs: now - 60_000,
    stateStartedAtMs: now - 60_000,
    lastOutputAtMs: now - 22 * 60_000,
    structuredHostOwned: false,
    usage: { taskTitle: 'Item 180 Frente B: tooltip e gantt' }
  }
  await harness.updateSnapshot({
    bots: snapshot.bots.map((bot) =>
      bot.id === 'bot-owner'
        ? { ...owner, liveState: 'working', activeWorkers: [workerA, workerB] }
        : bot
    )
  })
  const html = harness.root.innerHTML
  const threadTitles = [...html.matchAll(/class="thread-title-text">([^<]*)</g)].map((match) => match[1])
  assert.ok(threadTitles.includes('Frente A: dados e isolamento'))
  assert.ok(threadTitles.includes('Frente B: tooltip e gantt'))
  assert.equal(threadTitles.includes('worker-focus'), false)
  const summary = {
    id: 'ctx_181_b',
    dispatchId: 'ctx_181_b',
    workspaceId: 'ws-181',
    description: 'worker-focus',
    contextPct: null,
    elapsedLabel: '',
    statusLabel: '',
    linkedToDisplayedChat: false
  }
  assert.equal(botWorkerDescriptionTitle(workerA, summary), 'Frente A: dados e isolamento')
  assert.equal(botWorkerDescriptionTitle(workerB, summary), 'Frente B: tooltip e gantt')
  assert.equal(html.includes(`data-stale-at="${now - 22 * 60_000}"`), false)
  assert.ok(html.includes(`data-stale-at="${now - 60_000}"`))
  assert.ok(
    html.includes(`class="thread-stale" data-stale-at="${now - 60_000}" data-stale-ms="180000" hidden`),
    html.slice(html.indexOf('thread-stale') - 120, html.indexOf('thread-stale') + 300)
  )
})

test('Item 181 Gantt EN: tooltip traduz Contexto pico, agora, rodadas e cache hit', async () => {
  const harness = await prepareTest()
  await openWave410(harness, 'en')
  clickDrawer(harness, { execGanttRow: 'worker:ctx_wave2' })
  const html = harness.drawer.innerHTML
  const tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('Peak context:'))
  assert.ok(tooltip.includes('cache hit 97%'))
  assert.ok(tooltip.includes('→ now'))
  assert.ok(tooltip.includes('3 rounds'))
  assert.ok(tooltip.includes('● Working'))
  assert.equal(tooltip.includes('Contexto pico'), false)
  assert.equal(tooltip.includes('→ agora'), false)
  assert.equal(tooltip.includes('rodadas'), false)
  harness.closeDrawer()
})

test('Item 182 Gantt/Inspetor: limiar único 50%/cache miss fica verde saudável ou âmbar alerta', async () => {
  const harness = await prepareTest()
  const cases: Array<{
    id: string
    peak: number
    miss?: boolean
    insight?: boolean
    tone: 'green' | 'amber'
    label: 'ok' | 'alerta'
  }> = [
    { id: 'ctx_35', peak: 350_000, tone: 'green', label: 'ok' },
    { id: 'ctx_49', peak: 490_000, insight: true, tone: 'green', label: 'ok' },
    { id: 'ctx_50', peak: 500_000, tone: 'amber', label: 'alerta' },
    { id: 'ctx_62', peak: 620_000, tone: 'amber', label: 'alerta' },
    { id: 'ctx_30_miss', peak: 300_000, miss: true, tone: 'amber', label: 'alerta' }
  ]
  const workers = cases.map((entry, index) =>
    worker(entry.id, index + 1, `Caso ${entry.id}`, {
      startedAtMs: NOW - (400_000 - index * 10_000),
      completedAtMs: NOW - (300_000 - index * 10_000),
      durationMs: 100_000,
      peakContextTokens: entry.peak,
      contextLimit: 1_000_000,
      contextAlert: entry.insight === true
    })
  )
  const dispatches = Object.fromEntries(
    cases.map((entry, index) => [
      entry.id,
      {
        dispatchedAtMs: NOW - (400_000 - index * 10_000),
        completedAtMs: NOW - (300_000 - index * 10_000),
        timingStatus: 'completed',
        workerState: 'succeeded',
        modelContextLimit: 1_000_000,
        rounds: {
          rounds: [
            {
              atMs: NOW - (350_000 - index * 10_000),
              input: 1_000,
              cacheRead: 99_000,
              cacheWrite: 0,
              context: entry.peak,
              output: 100,
              ...(entry.miss ? { cacheMiss: true } : {})
            }
          ],
          total: 1,
          medianContext: entry.peak,
          peakContext: entry.peak,
          peakRound: 1,
          lastContext: entry.peak,
          missCount: entry.miss ? 1 : 0
        }
      }
    ])
  )
  const item = makeItem(420, 'Item limiar unificado Gantt/Inspetor', {
    linkedDispatches: cases.map((entry) => entry.id),
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 500_000,
      closedAtMs: NOW - 200_000,
      dispatches
    }
  })
  const insights: ItemInsights = {
    ...emptyInsights(420),
    found: true,
    workers: {
      total: workers.length,
      highContextCount: cases.filter((entry) => entry.tone === 'amber').length,
      items: workers
    }
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({ items: [...snapshot.items, item] })
  harness.responders.set(420, () => insights)
  harness.openItem(findItem(harness, 420))
  await harness.flush()

  for (const entry of cases) {
    const nodeId = `worker:${entry.id}`
    const html = harness.drawer.innerHTML
    const rowMarker = `data-exec-gantt-row="${nodeId}"`
    const rowStart = html.indexOf(rowMarker)
    assert.ok(rowStart >= 0, `${entry.id}: linha do Gantt ausente`)
    const nextRow = html.indexOf('data-exec-gantt-row="', rowStart + rowMarker.length)
    const rowHtml = html.slice(html.lastIndexOf('<div', rowStart), nextRow > 0 ? nextRow : undefined)
    const rowOpen = rowHtml.slice(0, rowHtml.indexOf('>') + 1)
    assert.ok(rowOpen.includes(`tone-${entry.tone}`), `${entry.id}: tom da linha ${entry.tone}`)
    assert.ok(rowOpen.includes(`data-tone="${entry.tone}"`), `${entry.id}: data-tone ${entry.tone}`)
    assert.ok(
      rowHtml.includes(
        `exec-graph-gantt-bar tone-${entry.tone}${entry.tone === 'amber' ? ' is-alert' : ''}`
      ),
      `${entry.id}: barra do Gantt ${entry.tone}`
    )

    clickDrawer(harness, { execGraphNode: nodeId })
    const selected = harness.drawer.innerHTML
    const inspectorStart = selected.indexOf(`data-exec-inspector-node="${nodeId}"`)
    assert.ok(inspectorStart >= 0, `${entry.id}: nó não selecionado no Inspetor`)
    const inspectorTagEnd = selected.indexOf('>', inspectorStart) + 1
    const nextInspector = selected.indexOf('data-exec-inspector-node="', inspectorTagEnd)
    const inspector = selected.slice(
      selected.lastIndexOf('<div', inspectorStart),
      nextInspector > 0 ? selected.lastIndexOf('<div', nextInspector) : undefined
    )
    assert.ok(
      inspector.includes(`rr-badge ctx-tone-${entry.tone}`),
      `${entry.id}: badge do Inspetor ${entry.tone}`
    )
    assert.ok(
      inspector.includes(`>${entry.label}</span>`),
      `${entry.id}: rótulo ${entry.label} no badge do Inspetor`
    )
  }
  harness.closeDrawer()
})

test('Item 182 Inspetor fallback: insight 35%/49% saudável e 50%/62% alerta mesmo sem rodadas', async () => {
  const harness = await prepareTest()
  const cases: Array<{ id: string; peak: number; tone: 'green' | 'amber'; label: 'ok' | 'alerta' }> = [
    { id: 'ctx_i35', peak: 350_000, tone: 'green', label: 'ok' },
    { id: 'ctx_i49', peak: 490_000, tone: 'green', label: 'ok' },
    { id: 'ctx_i50', peak: 500_000, tone: 'amber', label: 'alerta' },
    { id: 'ctx_i62', peak: 620_000, tone: 'amber', label: 'alerta' }
  ]
  const workers = cases.map((entry, index) =>
    worker(entry.id, index + 1, `Insight ${entry.id}`, {
      startedAtMs: NOW - (400_000 - index * 10_000),
      completedAtMs: NOW - (300_000 - index * 10_000),
      durationMs: 100_000,
      peakContextTokens: entry.peak,
      contextLimit: 1_000_000,
      contextAlert: entry.peak < 500_000
    })
  )
  const item = makeItem(421, 'Item Inspetor fallback insight', {
    linkedDispatches: cases.map((entry) => entry.id)
  })
  const insights: ItemInsights = {
    ...emptyInsights(421),
    found: true,
    workers: {
      total: workers.length,
      highContextCount: 2,
      items: workers
    }
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({ items: [...snapshot.items, item] })
  harness.responders.set(421, () => insights)
  harness.openItem(findItem(harness, 421))
  await harness.flush()

  for (const entry of cases) {
    const nodeId = `worker:${entry.id}`
    const html = harness.drawer.innerHTML
    const rowMarker = `data-exec-gantt-row="${nodeId}"`
    const rowStart = html.indexOf(rowMarker)
    assert.ok(rowStart >= 0)
    const rowOpen = html.slice(html.lastIndexOf('<div', rowStart), html.indexOf('>', rowStart) + 1)
    assert.ok(rowOpen.includes(`tone-${entry.tone}`), `${entry.id}: linha do Gantt ${entry.tone}`)

    clickDrawer(harness, { execGraphNode: nodeId })
    const selected = harness.drawer.innerHTML
    const inspectorStart = selected.indexOf(`data-exec-inspector-node="${nodeId}"`)
    const inspectorTagEnd = selected.indexOf('>', inspectorStart) + 1
    const nextInspector = selected.indexOf('data-exec-inspector-node="', inspectorTagEnd)
    const inspector = selected.slice(
      selected.lastIndexOf('<div', inspectorStart),
      nextInspector > 0 ? selected.lastIndexOf('<div', nextInspector) : undefined
    )
    const alertPill = inspector.includes('insights-ctx-pill insights-ctx-alert')
    assert.equal(alertPill, entry.tone === 'amber', `${entry.id}: pill de alerta coerente`)
    if (entry.tone === 'green') {
      assert.equal(inspector.includes('> 300k'), false, `${entry.id}: sem falso > 300k`)
    }
  }
  harness.closeDrawer()
})

test('Item 183 Handoff no Gantt: bot real + avatar S5 na cadeia, título sem Item N duplicado, pílula roxa, cache hit igual ao Inspetor, janela 18:58→19:00 e seleção só por clique', async () => {
  const harness = await prepareTest()
  const day = Date.UTC(2026, 11, 26, 0, 0, 0)
  const brt = (hour: number, minute: number): number =>
    day + (hour + 3) * 3_600_000 + minute * 60_000
  const sessionId = 'sess-h183-dom'
  const teamLead = makeBot('bot-team', 'Team lead', 'team-lead', 'assets/bot-mascots/A1.svg')
  const orcaDev = makeBot('bot-dev', 'Orca-Dev', 'orca-dev', 'assets/bot-mascots/D1.svg')
  const worker1 = worker('ctx_h183_w1', 1, 'Item 182 Frente A: executar entrega', {
    startedAtMs: brt(19, 5),
    completedAtMs: brt(19, 9),
    durationMs: 4 * 60_000,
    peakContextTokens: 100_000,
    contextLimit: 1_000_000
  })
  const item = makeItem(182, 'Item 182 — Micro-fix Handoff no Gantt', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    linkedDispatches: ['ctx_h183_w1'],
    usage: {
      timeStatus: 'closed',
      createdAtMs: brt(18, 50),
      closedAtMs: brt(19, 10),
      delegatedSessions: [
        {
          sessionId,
          messageId: 'msg-h183',
          chatId: sessionId,
          subject: 'Item 182 — Validar handoff do Gantt',
          createdAtMs: brt(18, 58),
          tokens: { input: 22_000, output: 500, cacheRead: 78_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: brt(18, 59), input: 22_000, cacheRead: 78_000, cacheWrite: 0, context: 100_000, output: 500 },
              { atMs: brt(19, 0), input: 0, cacheRead: 0, cacheWrite: 0, context: 100_000, output: 0 }
            ],
            total: 4,
            medianContext: 100_000,
            peakContext: 100_000,
            peakRound: 4,
            lastContext: 100_000
          },
          workerDispatchIds: []
        }
      ],
      dispatches: {
        ctx_h183_w1: {
          dispatchedAtMs: brt(19, 5),
          completedAtMs: brt(19, 9),
          timingStatus: 'completed',
          workerState: 'succeeded',
          modelContextLimit: 1_000_000,
          tokens: { input: 1_000, output: 500, cacheRead: 99_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: brt(19, 8), input: 1_000, cacheRead: 99_000, cacheWrite: 0, context: 100_000, output: 500 }
            ],
            total: 2,
            medianContext: 100_000,
            peakContext: 100_000,
            peakRound: 2,
            lastContext: 100_000
          }
        }
      }
    }
  })
  const insights: ItemInsights = {
    itemNumber: 182,
    found: true,
    generatedAtMs: brt(19, 12),
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    handoffs: [
      {
        id: 'h183',
        sessionId,
        chatId: sessionId,
        messageId: 'msg-h183',
        subject: 'Item 182 — Validar handoff do Gantt',
        workerDispatchIds: []
      }
    ],
    workers: { total: 1, highContextCount: 0, items: [worker1] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({
    language: 'pt-BR',
    bots: [...snapshot.bots.filter((bot) => bot.id !== 'bot-team' && bot.id !== 'bot-dev'), teamLead, orcaDev],
    sessionBots: { [`orca_session_id:${sessionId}`]: { botId: 'bot-dev', botName: 'Orca-Dev' } },
    items: [...snapshot.items.filter((entry) => entry.number !== 182), item]
  })
  harness.responders.set(182, () => insights)
  harness.openItem(findItem(harness, 182))
  await harness.flush()
  let html = harness.drawer.innerHTML

  assert.ok(html.includes('data-exec-graph-selected="handoff:h183"'))
  assert.ok(html.includes('data-exec-inspector-node="handoff:h183"'))

  const chainStart = html.indexOf('data-exec-graph-node="handoff:h183"')
  assert.ok(chainStart >= 0, 'chip de handoff ausente na Cadeia Macro')
  const chainSnippet = html.slice(html.lastIndexOf('<div', chainStart), html.indexOf('</div>', chainStart) + 6)
  assert.ok(chainSnippet.includes('exec-graph-chain-name">Orca-Dev</span>'))
  assert.ok(chainSnippet.includes('src="../assets/bot-mascots/D1.svg"'))
  assert.ok(chainSnippet.includes('data-tone="purple"'))
  assert.equal(chainSnippet.includes('>H</span>'), false)

  const rowMarker = 'data-exec-gantt-row="handoff:h183"'
  const rowStart = html.indexOf(rowMarker)
  assert.ok(rowStart >= 0, 'linha de handoff no Gantt ausente')
  const rowHtml = html.slice(html.lastIndexOf('<div', rowStart), html.indexOf('</div>', rowStart) + 6)
  assert.ok(rowHtml.includes('<span class="exec-graph-gantt-label">Orca-Dev</span>'))
  assert.equal(rowHtml.includes('Item 182'), false)

  let tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="handoff:h183"'))
  assert.ok(tooltip.includes('class="exec-gantt-tooltip-title">Orca-Dev — Validar handoff do Gantt<'))
  assert.equal(tooltip.includes('Item 182 — Item 182'), false)
  assert.equal(tooltip.includes('Item 182 — Orca-Dev'), false)
  assert.ok(tooltip.includes('exec-gantt-tooltip-status is-handoff'))
  assert.ok(tooltip.includes('● Handoff'))
  assert.ok(tooltip.includes('exec-gantt-tooltip-cache is-warn'))
  assert.ok(tooltip.includes('cache hit 78%'))
  assert.ok(tooltip.includes('18:58 → 19:00 BRT'))

  const inspectorMarker = 'data-exec-inspector-node="handoff:h183"'
  const inspectorIndex = html.indexOf(inspectorMarker)
  assert.ok(inspectorIndex >= 0)
  const inspectorHtml = html.slice(html.lastIndexOf('<div', inspectorIndex))
  assert.ok(inspectorHtml.includes('cache-hit-pill is-warn'))
  assert.ok(inspectorHtml.includes('cache hit 78%'))
  assert.ok(inspectorHtml.includes('26/12 18:58 BRT → 26/12 19:00 BRT'))
  assert.equal(inspectorHtml.includes('19:10 BRT'), false)

  harness.drawer.dispatch('mouseenter', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_h183_w1' } })
  })
  harness.drawer.dispatch('mouseover', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_h183_w1' } })
  })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="handoff:h183"'), 'hover não pode trocar seleção')
  tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="handoff:h183"'), 'hover não pode trocar o card')

  clickDrawer(harness, { execGanttRow: 'worker:ctx_h183_w1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_h183_w1"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_h183_w1"'))
  tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="worker:ctx_h183_w1"'))

  clickDrawer(harness, { execGanttRow: 'handoff:h183' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="handoff:h183"'))
  assert.ok(html.includes('data-exec-inspector-node="handoff:h183"'))
  tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('data-tooltip-node="handoff:h183"'))
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'handler inline proibido por CSP')
  harness.closeDrawer()
})

function unifiedPeakFixture(
  number: number,
  insightPeakTokens: number,
  roundInput: number,
  roundCacheRead: number
): { item: TaskFlowItem; insights: ItemInsights } {
  const dispatchId = `ctx_${number}_peak`
  const context = roundInput + roundCacheRead
  const workerItem = worker(dispatchId, 1, `Onda ${number}: pico unificado Gantt x Inspetor`, {
    startedAtMs: NOW - 300_000,
    completedAtMs: NOW - 60_000,
    durationMs: 240_000,
    status: 'succeeded',
    peakContextTokens: insightPeakTokens,
    contextLimit: 1_000_000,
    tokensTotal: insightPeakTokens,
    cleanTitle: `Onda ${number}: pico unificado Gantt x Inspetor`,
    title: `Onda ${number}: pico unificado Gantt x Inspetor`
  })
  const item = makeItem(number, `Item ${number} pico unificado`, {
    linkedDispatches: [dispatchId],
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 400_000,
      closedAtMs: NOW - 40_000,
      dispatches: {
        [dispatchId]: {
          dispatchedAtMs: NOW - 300_000,
          completedAtMs: NOW - 60_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          model: 'deepseek-v4.1-flash',
          tokens: {
            input: roundInput,
            output: 200,
            cacheRead: roundCacheRead,
            cacheWrite: 0,
            reasoning: 0
          },
          rounds: {
            rounds: [
              {
                atMs: NOW - 100_000,
                input: roundInput,
                cacheRead: roundCacheRead,
                cacheWrite: 0,
                context,
                output: 200
              }
            ],
            total: 3,
            medianContext: 300_000,
            peakContext: context,
            peakRound: 3,
            lastContext: context
          },
          modelContextLimit: 1_000_000
        }
      }
    }
  })
  const insights: ItemInsights = {
    itemNumber: number,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 1, highContextCount: 0, items: [workerItem] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  return { item, insights }
}

function assertGanttAndInspectorPeakAgree(html: string, nodeId: string): { tokensText: string; pctText: string } {
  const tooltip = activeGanttTooltipHtml(html)
  const tooltipPctRaw =
    /exec-gantt-tooltip-pct[^>]*>([^<]+)</.exec(tooltip)?.[1] ?? ''
  const tooltipMatch = /^(\d+(?:[.,]\d+)?%)\s*\(([^)]+)\)$/.exec(tooltipPctRaw.trim())
  assert.ok(tooltipMatch, `tooltip do Gantt sem pico formatado: "${tooltipPctRaw}"`)
  const row = ganttRowMarkup(html, nodeId)
  assert.ok(
    row.includes(`<span class="exec-graph-gantt-bar-text">${tooltipMatch![1]}</span>`),
    `barra do Gantt deve usar o mesmo percentual do tooltip: ${tooltipMatch![1]}`
  )
  const inspectorMarker = `data-exec-inspector-node="${nodeId}"`
  const inspectorStart = html.indexOf(inspectorMarker)
  assert.ok(inspectorStart >= 0, 'inspetor do nó ausente')
  const inspectorHtml = html.slice(html.lastIndexOf('<div', inspectorStart))
  const inspectorPeak = /pico <b[^>]*>([^ ·<]+) · ([^<]+)<\/b>/.exec(inspectorHtml)
  assert.ok(inspectorPeak, 'pico do Inspetor ausente')
  assert.equal(inspectorPeak![1], tooltipMatch![2], 'tokens do pico idênticos entre Gantt e Inspetor')
  assert.equal(inspectorPeak![2], tooltipMatch![1], 'percentual do pico idêntico entre Gantt e Inspetor')
  return { tokensText: tooltipMatch![2], pctText: tooltipMatch![1] }
}

test('Item 185 pico unificado: Gantt (barra/tooltip) e Inspetor usam mesma fonte e formatador com tokens.total 380,9k vs input+cache 380,7k', async () => {
  const harness = await prepareTest()
  const fixture = unifiedPeakFixture(185, 380_900, 1_000, 379_700)
  await harness.updateSnapshot({ items: [...harness.currentSnapshot().items, fixture.item] })
  harness.responders.set(185, () => fixture.insights)
  harness.openItem(fixture.item)
  await harness.flush()

  const html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_185_peak"'))
  const tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('38% (380,7k)'))
  assert.equal(tooltip.includes('380,9k'), false)
  assert.equal(html.includes('380,9k'), false, 'insight com 380,9k não pode divergir do pico 380,7k no DOM')
  const agreed = assertGanttAndInspectorPeakAgree(html, 'worker:ctx_185_peak')
  assert.equal(agreed.tokensText, '380,7k')
  assert.equal(agreed.pctText, '38%')
  harness.closeDrawer()
})

test('Item 185 pico unificado <10%: barra, tooltip e Inspetor usam o mesmo percentual com vírgula (9,7%)', async () => {
  const harness = await prepareTest()
  const fixture = unifiedPeakFixture(186, 97_000, 1_200, 95_800)
  await harness.updateSnapshot({ items: [...harness.currentSnapshot().items, fixture.item] })
  harness.responders.set(186, () => fixture.insights)
  harness.openItem(fixture.item)
  await harness.flush()

  const html = harness.drawer.innerHTML
  const tooltip = activeGanttTooltipHtml(html)
  assert.ok(tooltip.includes('9,7% (97,0k)'))
  assert.equal(tooltip.includes('10% (97,0k)'), false)
  const agreed = assertGanttAndInspectorPeakAgree(html, 'worker:ctx_186_peak')
  assert.equal(agreed.tokensText, '97,0k')
  assert.equal(agreed.pctText, '9,7%')
  harness.closeDrawer()
})
