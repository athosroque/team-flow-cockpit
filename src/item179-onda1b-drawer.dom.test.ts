import { assert, test } from 'orca/testing'
import { extractWireSnapshotAndColdStores } from './data/graph-builder'
import { itemCompositeKey } from './data/view-helpers'
import { panelState, resolveS5BotAvatar } from './panel/state'
import type {
  BotNode,
  ItemInsights,
  TaskFlowItem,
  TelemetrySnapshot
} from './types'

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0)
const ASSETS_VERSION = 's5-item179'
const TEAM_AVATAR = 'data:image/png;base64,TEAM'
const DEV_AVATAR = 'data:image/png;base64,DEV'
const VAL_AVATAR = 'data:image/png;base64,VAL'
const TELE_AVATAR = 'data:image/png;base64,TELE'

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

  replaceWith(): void {
    return undefined
  }
}

function makeBot(
  id: string,
  name: string,
  folder: string,
  avatar: BotNode['avatar'],
  accentHex: string
): BotNode {
  return {
    id,
    name,
    folder,
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar,
    accentHex,
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 1,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
}

function sourceBots(): BotNode[] {
  return [
    makeBot('bot-team', 'Team lead', 'team-lead', { kind: 'data', src: TEAM_AVATAR }, '#0f766e'),
    makeBot('bot-orca-dev', 'Orca-Dev', 'orca-dev', { kind: 'data', src: DEV_AVATAR }, '#0284c7'),
    makeBot('bot-val', 'Validador-Entregas', 'validador', { kind: 'data', src: VAL_AVATAR }, '#7c3aed'),
    makeBot('bot-tele', 'Telemetria-Orca', 'telemetria', { kind: 'data', src: TELE_AVATAR }, '#b45309'),
    makeBot('bot-sem', 'Sem Avatar', 'sem-avatar', { kind: 'fallback', src: null }, '#64748b')
  ]
}

function runningUsage(now: number): NonNullable<TaskFlowItem['usage']> {
  const tokens = {
    input: 12_000,
    output: 3_000,
    cacheRead: 40_000,
    cacheWrite: 0,
    reasoning: 0,
    cost: 0.12
  }
  return {
    timeStatus: 'running',
    createdAtMs: now - 3_600_000,
    executionStartedAtMs: now - 1_200_000,
    tokensPartial: false,
    tokens,
    principal: {
      chatId: 'chat-team',
      tokens
    },
    dispatches: {
      ctx_run: {
        dispatchedAtMs: now - 600_000,
        timingStatus: 'running',
        workerState: 'working',
        taskTitle: 'Validar integração',
        tokens
      }
    },
    delegatedSessions: [
      {
        sessionId: 'sess-dev',
        messageId: 'msg-dev-1901',
        chatId: 'sess-dev',
        depth: 1,
        createdAtMs: now - 900_000,
        targetBotId: 'bot-orca-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev'
      },
      {
        sessionId: 'sess-val',
        messageId: 'msg-val-1901',
        chatId: 'sess-val',
        depth: 1,
        createdAtMs: now - 800_000,
        targetBotId: 'bot-val',
        targetBotName: 'Validador-Entregas',
        targetBotFolder: 'validador'
      },
      {
        sessionId: 'sess-tele',
        messageId: 'msg-tele-1901',
        chatId: 'sess-tele',
        depth: 2,
        createdAtMs: now - 700_000,
        targetBotId: 'bot-tele',
        targetBotName: 'Telemetria-Orca',
        targetBotFolder: 'telemetria'
      }
    ]
  }
}

function runningTimeline(now: number): NonNullable<TaskFlowItem['timelineNodes']> {
  return [
    {
      id: 'node-run',
      kind: 'worker',
      order: 1,
      title: 'Validar integração',
      subtitle: 'OpenCode',
      badge: 'Executando',
      tone: 'default',
      timestampMs: now - 600_000,
      dispatchId: 'ctx_run'
    }
  ]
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
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: 'Validar entrega',
    fullNextStepLabel: 'Validar entrega',
    status: 'in-progress',
    progressPct: 60,
    linkedDispatches: ['ctx_run'],
    updatedAtMs: NOW - 2_000,
    lastActivityAtMs: NOW - 2_000,
    createdAtMs: NOW - 3_600_000,
    handoffTargetName: 'Sem Avatar',
    handoffTargetBotId: 'bot-sem',
    assigneeBotName: 'Sem Avatar',
    timelineNodes: runningTimeline(NOW),
    usage: runningUsage(NOW),
    ...overrides
  }
}

function sourceSnapshot(): TelemetrySnapshot {
  const initialItem = makeItem(1901, 'Item Drawer S5 compacto', {
    linkedDispatches: [],
    timelineNodes: []
  })
  if (initialItem.usage) delete initialItem.usage.dispatches
  return {
    generatedAtMs: NOW,
    revision: 1,
    assetsVersion: ASSETS_VERSION,
    language: 'pt-BR',
    bots: sourceBots(),
    sessionBots: {
      'sess-dev': { botId: 'bot-orca-dev', botName: 'Orca-Dev', accentHex: '#0284c7' },
      'sess-val': { botId: 'bot-val', botName: 'Validador-Entregas', accentHex: '#7c3aed' },
      'sess-tele': { botId: 'bot-tele', botName: 'Telemetria-Orca', accentHex: '#b45309' }
    },
    items: [initialItem],
    edges: [],
    summary: { needsYou: 0, inProgress: 1, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 },
    warnings: []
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
    time: {
      buckets: [
        { key: 'workers', intervalCount: 0, unavailable: true },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', intervalCount: 0, unavailable: true }
      ],
      overlapsResolvedByUnion: false
    }
  }
}

async function flush(turns = 14): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function createHarness() {
  const stores = extractWireSnapshotAndColdStores(sourceSnapshot())
  const initialWire = stores.wireSnapshot
  const assetsPayload = stores.botAssets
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
  const storageData: Record<string, string> = {}
  const storage = {
    getItem: (key: string) => (Object.prototype.hasOwnProperty.call(storageData, key) ? storageData[key] : null),
    setItem: (key: string, value: string) => {
      storageData[key] = value
    },
    removeItem: (key: string) => {
      delete storageData[key]
    }
  }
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
  let currentSnapshot = initialWire
  let resolveAssetsRequest: ((value: unknown) => void) | undefined
  const assetsPromise = new Promise((resolve) => {
    resolveAssetsRequest = resolve
  })
  const requests: Array<{ name: string; input: any }> = []
  const pluginListeners = new Map<string, MockListener[]>()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string, input?: any) => {
        requests.push({ name, input })
        if (name === 'snapshot:initial' || name === 'snapshot:refresh') return currentSnapshot
        if (name === 'assets:bots') return assetsPromise
        if (name === 'action:item-insights') return emptyInsights(input?.itemNumber ?? 0)
        if (name === 'item:details') return { ok: false, itemUid: input?.itemUid ?? '' }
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
  const bindings = ['document', 'window', 'orca', 'localStorage'] as const
  for (const key of bindings) {
    ;(globalThis as Record<string, unknown>)[key] =
      key === 'document' ? documentMock : key === 'window' ? windowMock : key === 'orca' ? orcaMock : storage
  }
  const clickRoot = (dataset: Record<string, string>): void => {
    root.dispatch('click', {
      target: new MockElement({ dataset }),
      preventDefault: () => undefined,
      stopPropagation: () => undefined
    })
  }
  return {
    stores,
    root,
    drawer,
    requests,
    flush,
    clickRoot,
    resolveAssets: () => resolveAssetsRequest?.(assetsPayload),
    assetsPayload,
    openItem: (item: TaskFlowItem) => {
      clickRoot({ openItem: itemCompositeKey(item, currentSnapshot.bots) })
    },
    closeDrawer: () => {
      drawer.dispatch('click', {
        target: new MockElement({ dataset: { closeDrawer: '1' } }),
        preventDefault: () => undefined,
        stopPropagation: () => undefined
      })
    },
    emitSnapshot: async (patch: Partial<TelemetrySnapshot> = {}) => {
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

let harnessPromise: Promise<ReturnType<typeof createHarness>> | null = null

function getHarness(): Promise<ReturnType<typeof createHarness>> {
  if (!harnessPromise) {
    harnessPromise = (async () => {
      const harness = createHarness()
      await import('./panel-frame.ts')
      for (let turn = 0; turn < 30 && !harness.root.innerHTML.includes('cockpit'); turn += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      return harness
    })()
  }
  return harnessPromise
}

function flowRowOf(html: string): string {
  const start = html.indexOf('data-dom-key="prop:flow:Bots participantes"')
  assert.ok(start >= 0, 'célula Bots participantes ausente')
  const execStart = html.indexOf('data-dom-key="exec-block:', start + 1)
  assert.ok(execStart > start, 'bloco de execuções ausente depois dos participantes')
  return html.slice(start, execStart)
}

function inspectorOf(html: string): string {
  const start = html.indexOf('data-exec-inspector=') >= 0
    ? html.lastIndexOf('<div', html.indexOf('data-exec-inspector='))
    : -1
  assert.ok(start >= 0, 'inspetor do Drawer ausente')
  return html.slice(start)
}

async function openItem(harness: Awaited<ReturnType<typeof getHarness>>, number: number): Promise<string> {
  const item = harness.currentSnapshot().items.find((entry) => entry.number === number)
  assert.ok(item, `item ${number} ausente no snapshot`)
  harness.openItem(item)
  await harness.flush()
  return harness.drawer.innerHTML
}

test('Item 179 edge 3 + 2: S5 sem avatar inline hidrata avatares no Drawer aberto via assets:bots e compacta 5 participantes sem seta órfã', async () => {
  const harness = await getHarness()
  await openItem(harness, 1901)
  assert.equal(harness.drawer.hidden, false)

  const before = harness.drawer.innerHTML
  assert.ok(before.includes('data-participants-layout="compact"'), '5 participantes devem usar layout compacto')
  assert.ok(before.includes('data-participant-count="5"'))
  assert.equal(before.includes(TEAM_AVATAR), false, 'antes do RPC assets:bots não há avatar inline')
  assert.ok(before.includes('drawer-participants-compact'))
  const flowBefore = flowRowOf(before)
  assert.equal(flowBefore.includes('drawer-participant-arrow'), false)
  assert.equal(flowBefore.includes('drawer-participant-step'), false)
  assert.ok(flowBefore.includes('>SA</span>'), 'Sem Avatar sem asset deve cair para iniciais')

  harness.resolveAssets()
  await flush(20)

  assert.equal(panelState.botAssets?.assetsVersion, harness.stores.botAssets.assetsVersion)
  assert.equal(resolveS5BotAvatar('bot-orca-dev')?.src, DEV_AVATAR)
  assert.equal(resolveS5BotAvatar(undefined, 'Validador-Entregas')?.src, VAL_AVATAR)
  assert.equal(resolveS5BotAvatar('bot-sem'), undefined)

  const after = harness.drawer.innerHTML
  const flowAfter = flowRowOf(after)
  assert.ok(flowAfter.includes('data-dom-key="drawer-participants"'))
  assert.ok(flowAfter.includes('drawer-participants-compact'))
  assert.ok(flowAfter.includes('data-participants-layout="compact"'))
  assert.ok(flowAfter.includes('data-participant-count="5"'))
  assert.equal(flowAfter.includes('drawer-participant-arrow'), false, '4+ participantes não exibem setas →')
  assert.equal(flowAfter.includes('drawer-participant-step'), false)
  assert.ok(flowAfter.includes(`src="${TEAM_AVATAR}"`))
  assert.ok(flowAfter.includes(`src="${DEV_AVATAR}"`))
  assert.ok(flowAfter.includes(`src="${VAL_AVATAR}"`))
  assert.ok(flowAfter.includes(`src="${TELE_AVATAR}"`))
  assert.ok(flowAfter.includes('>SA</span>'), 'bot sem asset no cache mantém fallback de iniciais')
  assert.equal(
    (flowAfter.match(/class="avatar xs"/g) ?? []).length,
    5,
    'cada participante mantém seu avatar (4 imagens + 1 inicial)'
  )

  assert.ok(after.includes('data-exec-inspector-hint="1"'))
  assert.equal(after.includes('data-exec-inspector="1"'), false, 'Inspetor inicia fechado por padrão')
  harness.drawer.dispatch('click', {
    target: new MockElement({ dataset: { execNodeId: 'handoff:sess-dev' } }),
    preventDefault: () => undefined,
    stopPropagation: () => undefined
  })
  await harness.flush()
  const inspector = inspectorOf(harness.drawer.innerHTML)
  assert.ok(inspector.includes('data-exec-inspector='))
  assert.ok(inspector.includes('<img'))
  assert.ok(
    inspector.includes(`src="${DEV_AVATAR}"`) || inspector.includes(`href="${DEV_AVATAR}"`),
    'inspetor deve hidratar o avatar real do bot a partir do cache S5'
  )
})

test('Item 179 edge 1: item concluído/cancelado omite Próximo passo e selo ao vivo; item em execução preserva ambos', async () => {
  const harness = await getHarness()
  const terminalStatuses = ['done', 'completed', 'cancelled', 'canceled'] as const
  const items = terminalStatuses.map((status, index) =>
    makeItem(1910 + index, `Item terminal ${status}`, {
      status: status as TaskFlowItem['status'],
      currentStage: 'auditor',
      nextStepLabel: 'Concluído',
      fullNextStepLabel: 'Concluído'
    })
  )
  const runningItem = makeItem(1920, 'Item em execução')
  await harness.emitSnapshot({ items: [...items, runningItem] })

  for (const terminal of items) {
    const html = await openItem(harness, terminal.number)
    assert.equal(html.includes('drawer-next-banner'), false, `${terminal.status}: banner Próximo passo não deve existir`)
    assert.equal(html.includes('Próximo passo'), false, `${terminal.status}: rótulo Próximo passo não deve existir`)
    assert.equal(html.includes('data-drawer-live-chip'), false)
    assert.equal(html.includes('data-telemetry-badge="live"'), false)
    assert.equal(html.includes('drawer-telemetry-badge is-live'), false)
    assert.equal(html.includes('exec-inspector-telemetry is-live'), false)
    assert.equal(html.includes('data-telemetry-state="live"'), false)
    assert.equal(html.includes('>ao vivo<'), false, `${terminal.status}: nenhum selo ao vivo`)
  }

  const runningHtml = await openItem(harness, 1920)
  assert.ok(runningHtml.includes('drawer-next-banner'))
  assert.ok(runningHtml.includes('Próximo passo'))
  assert.ok(runningHtml.includes('data-drawer-live-chip="1"'))
  assert.equal((runningHtml.match(/data-telemetry-badge="live"/g) ?? []).length, 2)
  harness.drawer.dispatch('click', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_run' } }),
    preventDefault: () => undefined,
    stopPropagation: () => undefined
  })
  await harness.flush()
  const liveInspectorHtml = harness.drawer.innerHTML
  assert.ok(liveInspectorHtml.includes('exec-inspector-telemetry is-live'))
  assert.ok(liveInspectorHtml.includes('data-telemetry-state="live"'))
  assert.ok(liveInspectorHtml.includes('>ao vivo<'))
  harness.closeDrawer()
})

test('Item 179 edge 2: cadeia com 2–3 participantes preserva setas; 4+ troca para compacto com avatares', async () => {
  const harness = await getHarness()
  const chainItem = makeItem(1930, 'Item cadeia curta', {
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 600_000,
      tokensPartial: false,
      tokens: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
      delegatedSessions: [
        {
          sessionId: 'sess-dev',
          messageId: 'msg-chain-1930',
          chatId: 'sess-dev',
          depth: 1,
          targetBotId: 'bot-orca-dev',
          targetBotName: 'Orca-Dev'
        }
      ]
    },
    handoffTargetName: undefined,
    handoffTargetBotId: undefined,
    assigneeBotName: undefined,
    timelineNodes: [],
    linkedDispatches: []
  })
  const compactItem = makeItem(1931, 'Item 5 participantes')
  await harness.emitSnapshot({ items: [chainItem, compactItem] })

  const chainHtml = await openItem(harness, 1930)
  const chainFlow = flowRowOf(chainHtml)
  assert.ok(chainFlow.includes('data-participants-layout="chain"'))
  assert.ok(chainFlow.includes('drawer-participant-step'))
  assert.ok(chainFlow.includes('drawer-participant-arrow'))
  assert.ok(chainFlow.includes('→'))
  assert.ok(chainFlow.includes(DEV_AVATAR))

  const compactHtml = await openItem(harness, 1931)
  const compactFlow = flowRowOf(compactHtml)
  assert.ok(compactFlow.includes('data-participants-layout="compact"'))
  assert.ok(compactFlow.includes('drawer-participants-compact'))
  assert.equal(compactFlow.includes('drawer-participant-step'), false)
  assert.equal(compactFlow.includes('drawer-participant-arrow'), false)
  assert.equal(compactFlow.includes('→'), false)
  assert.ok(compactFlow.includes(`src="${TELE_AVATAR}"`))
  harness.closeDrawer()
})

test('Item 185: 3 participantes acoplam a seta → ao chip anterior no mesmo wrapper atômico sem seta órfã no início da linha', async () => {
  const harness = await getHarness()
  const item = makeItem(1932, 'Item com 3 participantes', {
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 600_000,
      tokensPartial: false,
      tokens: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
      delegatedSessions: [
        {
          sessionId: 'sess-dev',
          messageId: 'msg-chain-1932-dev',
          chatId: 'sess-dev',
          depth: 1,
          targetBotId: 'bot-orca-dev',
          targetBotName: 'Orca-Dev'
        },
        {
          sessionId: 'sess-val',
          messageId: 'msg-chain-1932-val',
          chatId: 'sess-val',
          depth: 1,
          targetBotId: 'bot-val',
          targetBotName: 'Validador-Entregas'
        }
      ]
    },
    handoffTargetName: undefined,
    handoffTargetBotId: undefined,
    assigneeBotName: undefined,
    timelineNodes: [],
    linkedDispatches: []
  })
  await harness.emitSnapshot({ items: [item] })

  const html = await openItem(harness, 1932)
  const flow = flowRowOf(html)
  assert.ok(flow.includes('data-participants-layout="chain"'))
  assert.ok(flow.includes('data-participant-count="3"'))
  assert.equal((flow.match(/class="drawer-participant-step"/g) ?? []).length, 3)
  assert.equal((flow.match(/drawer-participant-arrow/g) ?? []).length, 2)
  const stepStarts = [...flow.matchAll(/<span class="drawer-participant-step"/g)].map((match) => match.index ?? 0)
  assert.equal(stepStarts.length, 3)
  const steps = stepStarts.map((start, index) =>
    flow.slice(start, index < stepStarts.length - 1 ? stepStarts[index + 1] : flow.indexOf('</span></span>', start) + 14)
  )
  for (const step of steps.slice(0, 2)) {
    assert.match(
      step,
      /^<span class="drawer-participant-step"[^>]*><(?:button|span)[^>]*class="[^"]*drawer-participant/,
      'chip deve abrir o wrapper (seta nunca inicia o wrapper/linha)'
    )
    assert.ok(step.includes('<span class="next-arrow drawer-participant-arrow" aria-hidden="true">→</span></span>'))
  }
  assert.equal(steps[0]!.includes('drawer-participant-arrow'), true, '1º chip carrega a seta acoplada após ele')
  assert.equal(steps[2]!.includes('drawer-participant-arrow'), false, 'último chip fica sozinho sem seta')
  assert.match(
    flow,
    /<span class="drawer-participant-step"[^>]*>[\s\S]*?class="[^"]*drawer-participant[\s\S]*?<\/span><span class="next-arrow drawer-participant-arrow" aria-hidden="true">→<\/span><\/span>/
  )
  harness.closeDrawer()
})
