import { assert } from 'orca/testing'
import { itemCompositeKey } from './data/view-helpers'
import type { BotNode, ItemInsightWorker, ItemInsights, TaskFlowItem, TelemetrySnapshot } from './types'

export const NOW = Date.UTC(2026, 11, 24, 15, 0, 0)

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

export function makeBot(): BotNode {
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

export function makeItem(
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

export function makeSnapshot(): TelemetrySnapshot {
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

export function unavailableTimeBuckets(): ItemInsights['time'] {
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

export function emptyInsights(itemNumber: number, overrides: Partial<ItemInsights> = {}): ItemInsights {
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

export function overlapInsights146(): ItemInsights {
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

export function fullInsights143(): ItemInsights {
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

export function fastInsights146(): ItemInsights {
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

export function slowInsights145(): ItemInsights {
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
  return harness
}

export function findItem(harness: Harness, number: number): TaskFlowItem {
  const item = harness.currentSnapshot().items.find((entry) => entry.number === number)
  assert.ok(item, `item ${number} deveria existir no snapshot`)
  return item
}

export function countInsightsRequests(harness: Harness, itemNumber: number): number {
  return harness.requests.filter(
    (request) =>
      request.name === 'action:item-insights' && request.input?.itemNumber === itemNumber
  ).length
}

export function cssRule(css: string, selector: string): string {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return (
    new RegExp(`(?:^|\\})\\s*${escaped}(?:\\s*,[^{}]*)?\\s*\\{([^}]*)\\}`, 's').exec(clean)?.[1] ?? ''
  )
}

export function clickDrawerControl(harness: Harness, dataset: Record<string, string>): void {
  harness.drawer.dispatch('click', {
    target: new MockElement({ dataset }),
    stopPropagation: () => undefined
  })
}

export function handoffAndAuditFixture(): {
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
