import { assert } from 'orca/testing'
import { itemCompositeKey } from './data/view-helpers'
import type { BotNode, ItemInsightWorker, ItemInsights, TaskFlowItem, TelemetrySnapshot } from './types'

export const NOW = Date.UTC(2026, 11, 25, 15, 0, 0)

export type MockListener = (event: any) => void

export function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

export class MockElement {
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

export function makeBot(id: string, name: string, folder: string, avatar: string): BotNode {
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

export function makeItem(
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

export const LONG_TITLE =
  'Auditar acessibilidade do grafo vertical com um título realmente muito longo para validar o truncamento seguro em uma única linha sem vazamento horizontal no Drawer estreito'

export function worker(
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

export function makeInsights201(): ItemInsights {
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

export function emptyInsights(itemNumber: number): ItemInsights {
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

export function makeSnapshot(): TelemetrySnapshot {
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

export interface Harness {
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

export let harnessPromise: Promise<Harness> | null = null

export function getHarness(): Promise<Harness> {
  if (!harnessPromise) harnessPromise = createHarness()
  return harnessPromise
}

export async function createHarness(): Promise<Harness> {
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

export async function prepareTest(): Promise<Harness> {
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

export function findItem(harness: Harness, number: number): TaskFlowItem {
  const item = harness.currentSnapshot().items.find((entry) => entry.number === number)
  assert.ok(item, `item ${number} deveria existir no snapshot`)
  return item
}

export function clickDrawer(harness: Harness, dataset: Record<string, string>): void {
  harness.drawer.dispatch('click', {
    target: new MockElement({ dataset }),
    stopPropagation: () => undefined
  })
}

export function keyDrawer(harness: Harness, key: string, dataset: Record<string, string>): boolean {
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

export function activeGanttTooltipHtml(html: string): string {
  const marker = 'data-exec-gantt-tooltip="1"'
  const markerIndex = html.indexOf(marker)
  assert.ok(markerIndex >= 0, 'tooltip Gantt ausente')
  const start = html.lastIndexOf('<div', markerIndex)
  const templateIndex = html.indexOf('<template data-exec-gantt-tooltip-template', markerIndex)
  return html.slice(start, templateIndex >= 0 ? templateIndex : undefined)
}

export function ganttRowMarkup(html: string, nodeId: string): string {
  const marker = `data-exec-gantt-row="${nodeId}"`
  const start = html.indexOf(marker)
  assert.ok(start >= 0, `linha Gantt ausente: ${nodeId}`)
  const rowStart = html.lastIndexOf('<div', start)
  const rowEnd = html.indexOf('</div>', start)
  return html.slice(rowStart, rowEnd + 6)
}
