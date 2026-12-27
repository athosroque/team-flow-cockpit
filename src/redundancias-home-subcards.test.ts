import { assert, test } from 'orca/testing'
import type { BotNode, TaskFlowItem, TelemetrySnapshot, TokenRoundSeries, TokenUsageSummary, WorkerExecution } from './types'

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
  classSet = new Set<string>()
  classList = {
    add: (name: string) => {
      this.classSet.add(name)
    },
    remove: (name: string) => {
      this.classSet.delete(name)
    },
    contains: (name: string) => this.classSet.has(name),
    toggle: (name: string, force?: boolean) => {
      const next = force === undefined ? !this.classSet.has(name) : force
      if (next) this.classSet.add(name)
      else this.classSet.delete(name)
      return next
    }
  }

  constructor(options: { id?: string; dataset?: Record<string, string>; className?: string } = {}) {
    this.id = options.id ?? ''
    this.className = options.className ?? ''
    this.dataset = { ...(options.dataset ?? {}) }
    for (const name of this.className.split(/\s+/).filter(Boolean)) this.classSet.add(name)
    for (const key of Object.keys(this.dataset)) {
      this.attributes.add(`data-${camelToKebab(key)}`)
    }
  }

  addEventListener(type: string, listener: MockListener): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, listener: MockListener): void {
    const list = this.listeners.get(type)
    if (!list) return
    this.listeners.set(
      type,
      list.filter((candidate) => candidate !== listener)
    )
  }

  dispatch(type: string, event: any): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name)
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

  querySelectorAll(_selector?: string): MockElement[] {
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
      return selector
        .slice(1)
        .split('.')
        .every((cls) => this.classList.contains(cls))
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

function createDom(initialSnapshot: TelemetrySnapshot): {
  root: MockElement
  drawer: MockElement
  backdrop: MockElement
  emitPluginEvent: (type: string, payload: unknown) => void
  dispose: () => void
} {
  const root = new MockElement()
  const drawer = new MockElement()
  const backdrop = new MockElement()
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
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }
  const pluginListeners = new Map<string, MockListener[]>()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string) => {
        if (name === 'snapshot:initial') return initialSnapshot
        return initialSnapshot
      },
      on: (type: string, listener: MockListener) => {
        const list = pluginListeners.get(type) ?? []
        list.push(listener)
        pluginListeners.set(type, list)
        return {
          dispose: () => {
            const entries = pluginListeners.get(type)
            if (entries) pluginListeners.set(type, entries.filter((entry) => entry !== listener))
          }
        }
      }
    }
  }
  const bindings = ['document', 'window', 'orca'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  return {
    root,
    drawer,
    backdrop,
    emitPluginEvent: (type: string, payload: unknown) => {
      for (const listener of [...(pluginListeners.get(type) ?? [])]) listener(payload)
    },
    dispose: () => {
      for (const key of bindings) {
        const value = previous.get(key)
        if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
        else (globalThis as Record<string, unknown>)[key] = value
      }
    }
  }
}

function roundSeries(
  total: number,
  contexts: number[],
  lastContext: number,
  now: number
): TokenRoundSeries {
  const rounds = contexts.map((context, index) => ({
    atMs: now - (contexts.length - index) * 5_000,
    input: Math.round(context * 0.15),
    cacheRead: context - Math.round(context * 0.15),
    cacheWrite: 0,
    context,
    output: 100
  }))
  return {
    rounds,
    total,
    medianContext: contexts[Math.floor(contexts.length / 2)] ?? lastContext,
    peakContext: Math.max(...contexts, lastContext),
    peakRound: total,
    lastContext,
    missCount: 0
  }
}

function tokens(input: number, output: number, cacheRead: number): TokenUsageSummary {
  return { input, output, cacheRead, cacheWrite: 0, reasoning: 0 }
}

function makeWorker(
  overrides: Partial<WorkerExecution> & { dispatchId: string; parentBotId: string; parentBotName: string }
): WorkerExecution {
  return {
    taskId: `task-${overrides.dispatchId}`,
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    effort: 'max',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'wt',
    state: 'working',
    startedAtMs: 0,
    ...overrides
  }
}

function buildSnapshot(now: number): TelemetrySnapshot {
  const homeRounds = roundSeries(5, [20_000, 24_000, 29_000, 35_000, 42_400], 42_400, now)
  const homeTokens = tokens(44_000, 824, 105_300)
  const leadHome = makeWorker({
    dispatchId: 'session:bot-lead:chat-home',
    parentBotId: 'bot-lead',
    parentBotName: 'Team lead-3D',
    kind: 'session',
    homeChat: true,
    chatId: 'chat-home',
    state: 'working',
    startedAtMs: now - 21_000,
    stateStartedAtMs: now - 21_000,
    title: 'Home',
    fullTitle: 'Home',
    prompt: 'dispache',
    fullPrompt: 'dispache',
    workspaceId: 'ws-home',
    workspaceLabel: 'Home',
    usage: { timingStatus: 'running', dispatchedAtMs: now - 43_000 }
  })
  const leadWorker = makeWorker({
    dispatchId: 'ctx_lead_worker',
    parentBotId: 'bot-lead',
    parentBotName: 'Team lead-3D',
    state: 'working',
    startedAtMs: now - 30_000,
    stateStartedAtMs: now - 30_000,
    title: 'Worker paralelo do lead',
    workspaceId: 'ws-lead-worker',
    workspaceLabel: 'lead-worker'
  })
  const subWorker = makeWorker({
    dispatchId: 'ctx_sub',
    parentBotId: 'bot-sub',
    parentBotName: 'Orca-Dev',
    state: 'working',
    startedAtMs: now - 35_000,
    stateStartedAtMs: now - 35_000,
    itemNumber: 120,
    title: 'Drawer do item: Worker #N clicável',
    workspaceId: 'ws-sub',
    workspaceLabel: 'redundancias-home-handoffs',
    worktreeBranch: 'refs/heads/athosroque/redundancias-home-handoffs',
    modelContextLimit: 1_000_000,
    tokens: homeTokens,
    rounds: homeRounds,
    cacheMisses: 0,
    usage: {
      timingStatus: 'running',
      dispatchedAtMs: now - 43_000,
      tokens: homeTokens,
      rounds: homeRounds
    }
  })
  const manyRounds = roundSeries(
    20,
    Array.from({ length: 16 }, (_, index) => 100_000 + index * 1_000),
    115_000,
    now
  )
  const manyWorker = makeWorker({
    dispatchId: 'ctx_many',
    parentBotId: 'bot-sub',
    parentBotName: 'Orca-Dev',
    state: 'working',
    startedAtMs: now - 10_000,
    stateStartedAtMs: now - 10_000,
    title: 'Worker com 20 rodadas',
    workspaceId: 'ws-many',
    workspaceLabel: 'many-rounds',
    modelContextLimit: 1_000_000,
    rounds: manyRounds,
    cacheMisses: 0
  })
  const subHome = makeWorker({
    dispatchId: 'session:bot-solo:chat-home',
    parentBotId: 'bot-solo',
    parentBotName: 'Auditor-3D',
    kind: 'session',
    homeChat: true,
    chatId: 'chat-home-solo',
    state: 'waiting',
    startedAtMs: now - 90_000,
    stateStartedAtMs: now - 90_000,
    title: 'Home',
    fullTitle: 'Home',
    modelContextLimit: 1_000_000
  })
  const handoffChat = makeWorker({
    dispatchId: 'session:bot-chat:chat-handoff',
    parentBotId: 'bot-chat',
    parentBotName: 'Validador-Entregas',
    kind: 'session',
    chatId: 'chat-handoff',
    state: 'working',
    startedAtMs: now - 15_000,
    stateStartedAtMs: now - 15_000,
    title: 'Chat de handoff do item 120',
    fullTitle: 'Chat de handoff do item 120',
    workspaceId: 'ws-chat',
    workspaceLabel: 'chat-handoff'
  })
  const baseBot = {
    folder: 'bot',
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode' as const,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard' as const,
    avatar: { kind: 'fallback' as const, src: null },
    accentHex: '#0f766e',
    activeChatsCount: 0,
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local' as const
  }
  const leadBot: BotNode = {
    ...baseBot,
    id: 'bot-lead',
    folder: 'team-lead',
    name: 'Team lead-3D',
    liveState: 'working',
    activeWorkers: [leadHome, leadWorker],
    chatScopeLabel: 'Home',
    chatLastActivityAtMs: now - 5_000,
    chatTokens: homeTokens,
    chatRounds: homeRounds,
    modelContextLimit: 1_000_000
  }
  const subBot: BotNode = {
    ...baseBot,
    id: 'bot-sub',
    folder: 'orca-dev',
    name: 'Orca-Dev',
    liveState: 'working',
    activeWorkers: [subWorker, manyWorker]
  }
  const soloBot: BotNode = {
    ...baseBot,
    id: 'bot-solo',
    folder: 'auditor',
    name: 'Auditor-3D',
    liveState: 'waiting',
    activeWorkers: [subHome],
    chatScopeLabel: 'Home',
    chatLastActivityAtMs: now - 60_000,
    chatLastAsked: 'revisar contrato do item 120'
  }
  const chatBot: BotNode = {
    ...baseBot,
    id: 'bot-chat',
    folder: 'validador',
    name: 'Validador-Entregas',
    liveState: 'working',
    activeWorkers: [handoffChat]
  }
  const item120: TaskFlowItem = {
    number: 120,
    title: 'Drawer do item: Worker #N clicável',
    ownerBotId: 'bot-sub',
    ownerBotName: 'Orca-Dev',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'waiting',
    progressPct: 80,
    linkedDispatches: ['ctx_sub'],
    updatedAtMs: now - 60_000,
    createdAtMs: now - 3_600_000
  }
  return {
    generatedAtMs: now,
    revision: 1,
    bots: [leadBot, subBot, soloBot, chatBot],
    sessionBots: {},
    items: [item120],
    edges: [],
    summary: { needsYou: 0, inProgress: 1, waiting: 1, activeWorkersLocal: 4, activeWorkersSsh: 0 },
    warnings: []
  }
}

function cardHtml(html: string, botId: string): string {
  const token = `data-bot-card="${botId}"`
  const start = html.indexOf(token)
  assert.ok(start >= 0, `card ${botId} deveria existir`)
  const next = html.indexOf('data-bot-card="', start + token.length)
  return html.slice(start, next > start ? next : html.length)
}

test('Item 121 partes 1-2: Home integrada sem subcard duplicado, 2 dados únicos no card e limpeza dos subcards', async () => {
  // Relógio à frente garante timers determinísticos: relativeNow = max(Date.now(), generatedAtMs).
  const now = Date.now() + 3_600_000
  const snapshot = buildSnapshot(now)
  const dom = createDom(snapshot)
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 8 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const initial = dom.root.innerHTML
    assert.ok(initial.includes('cockpit'))

    // (11) sem handoffs ativos a barra Em handoff fica completamente oculta em BOTS DO TIME.
    assert.equal(initial.includes('handoffs-bar'), false)
    assert.equal(initial.includes('Em handoff'), false)

    // (1) Home executando não gera subcard duplicado; worker paralelo continua como subcard.
    const leadCard = cardHtml(initial, 'bot-lead')
    assert.equal(leadCard.includes('data-thread-key="session:bot-lead:chat-home"'), false)
    assert.equal(leadCard.includes('thread:session:bot-lead:chat-home'), false)
    assert.equal(leadCard.includes('💬 Home'), false)
    assert.ok(leadCard.includes('data-thread-key="ctx_lead_worker"'))
    assert.equal((leadCard.match(/class="thread /g) ?? []).length, 1)

    // (1) Dado único 1: pílula de status viva com timer no cabeçalho substitui `ativo agora`.
    assert.ok(leadCard.includes('class="pill bot-home-live st-work" data-bot-home-live="1"'))
    assert.ok(leadCard.includes('● Executando · <span data-relative-at="' + (now - 21_000) + '" data-relative-kind="elapsed">'))
    assert.match(leadCard, /● Executando · <span data-relative-at="\d+" data-relative-kind="elapsed">\d+s<\/span>/)
    assert.equal(leadCard.includes('>ativo agora<'), false)

    // (1) Dado único 2: pedido em 1 linha compacta logo abaixo do gráfico da Home.
    assert.ok(leadCard.includes('class="bot-home-prompt"'))
    assert.ok(leadCard.includes('Pedido:'))
    assert.ok(leadCard.includes('dispache'))
    assert.ok(leadCard.indexOf('bot-chart-block') < leadCard.indexOf('bot-home-prompt'))
    assert.ok(leadCard.indexOf('bot-home-prompt') < leadCard.indexOf('class="threads"'))
    assert.equal(leadCard.includes('Home ↗'), false)
    assert.ok(leadCard.includes('class="bot-name pa-name bot-home-name"'))
    assert.ok(leadCard.includes('data-open-bot="bot-lead"'))

    // (3) Somente Home some e vira contagem objetiva quando há paralelos.
    assert.equal(leadCard.includes('Somente Home'), false)
    assert.ok(leadCard.includes('1 worker ativo'))
    const subCard = cardHtml(initial, 'bot-sub')
    assert.equal(subCard.includes('Somente Home'), false)
    assert.ok(subCard.includes('2 workers ativos'))
    assert.ok(subCard.includes('1 worker ativo') === false)
    const soloCollapsed = cardHtml(initial, 'bot-solo')
    assert.ok(soloCollapsed.includes('▸ Home (ociosa)'))
    assert.equal(soloCollapsed.includes('class="bot-home-prompt"'), false)
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { botHomeCollapseToggle: 'bot-solo' } })
    })
    const soloCard = cardHtml(dom.root.innerHTML, 'bot-solo')
    assert.equal(soloCard.includes('Somente Home'), false)
    assert.equal(soloCard.includes('worker ativo'), false)
    assert.equal(soloCard.includes('chat paralelo'), false)
    // Fallback de pedido recente da Home via chat.lastAsked (sem sessão viva): 1 linha discreta.
    assert.ok(soloCard.includes('class="bot-home-prompt"'))
    assert.ok(soloCard.includes('revisar contrato do item 120'))
    assert.equal(soloCard.includes('data-bot-home-live'), false)
    const chatCard = cardHtml(initial, 'bot-chat')
    assert.ok(chatCard.includes('● Handoff ativo'))
    assert.ok(chatCard.includes('data-activity-tone="handoff"'))
    assert.ok(chatCard.includes('· agora'))
    assert.ok(chatCard.includes('class="thread st-chat-active session is-chat-active"'))
    assert.equal(chatCard.includes('worker ativo'), false)
    assert.equal(chatCard.includes('chat paralelo'), false)
    assert.equal(chatCard.includes('bot-scope-count'), false)
    assert.equal(chatCard.includes('Somente Home'), false)

    // Thread individual do worker ctx_sub.
    const threadSlice = (html: string, id: string): string => {
      const start = html.indexOf(`data-dom-key="thread:${id}"`)
      assert.ok(start >= 0, `thread ${id} deveria existir`)
      const next = html.indexOf('data-dom-key="thread:', start + 10)
      return html.slice(start, next > start ? next : html.length)
    }

    // (4) Item Aguardando não briga com worker executando: título clicável mantém status no tooltip.
    let subThread = threadSlice(initial, 'ctx_sub')
    assert.equal(subThread.includes('thread-item-badge'), false)
    assert.ok(subThread.includes('class="mini-btn thread-item-link" data-open-item="'))
    assert.ok(subThread.includes('class="thread-title thread-title-link"'))
    assert.ok(subThread.includes('Item #120 · Aguardando'))
    assert.equal(subThread.includes('thread-review-status'), false)
    assert.equal(subThread.includes('⏳ Aguardando'), false)

    // (5) Um único timer vivo no subcard; duração total só no tooltip do timer e no gráfico expandido.
    assert.ok(subThread.includes('title="rodando · '))
    assert.match(subThread, /title="rodando · \d+s · total 43s"/)
    assert.equal(subThread.includes('data-usage-duration="dispatch-running"'), false)
    assert.equal(initial.includes('class="mini-time'), false)
    assert.equal((subThread.match(/data-relative-kind="elapsed"/g) ?? []).length, 1)

    // (6) Recolhido: pílula única ctx no cabeçalho, sem pílula duplicada de tokens.
    assert.ok(subThread.includes('ctx 42,4k · 4,2% · 5r'))
    assert.equal(subThread.includes('↑44,0k ↓824'), false)
    assert.equal(subThread.includes('bot-tokens'), false)
    assert.equal(subThread.includes('worker-telemetry'), false)

    // Pílula ctx abre o painel do Gráfico com a faixa completa de telemetria no cabeçalho interno.
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { toggleThreadChart: 'ctx_sub' } })
    })
    let expanded = dom.root.innerHTML
    subThread = threadSlice(expanded, 'ctx_sub')
    assert.ok(subThread.includes('class="thread-chart-panel"'))
    assert.ok(subThread.includes('data-thread-chart-panel="ctx_sub"'))
    assert.ok(subThread.includes('class="thread-chart-telemetry"'))
    assert.equal(subThread.includes('worker-telemetry'), false)
    assert.equal(subThread.includes('data-thread-chart-toggle'), false)
    assert.ok(subThread.includes('bot-chart-area'))
    assert.ok(subThread.includes('42,4k / 1M · 4,2%'))
    assert.ok(subThread.includes('↑ 44,0k'))
    assert.ok(subThread.includes('↻ 105,3k'))
    assert.ok(subThread.includes('↓ 824'))
    assert.equal(subThread.includes('bot-hbar'), false)
    assert.equal(subThread.includes('>última rodada<'), false)
    assert.ok(subThread.includes('data-toggle-thread-chart="ctx_sub" aria-expanded="true"'))
    // (7) legenda sem `Worker #N ·`; (8) total 5 <= 16 não repete `últimas 5 rodadas`.
    assert.ok(subThread.includes('<strong>5 rodadas</strong> · med 29,0k · pico 42,4k (4,2%)'))
    assert.equal(subThread.includes('Worker #1 · 5 rodadas'), false)
    assert.equal(subThread.includes('últimas 5 rodadas'), false)
    const footSlice = subThread.slice(subThread.indexOf('bot-chart-foot'))
    assert.ok(footSlice.includes('total 43s'))

    // Abre ctx_many (total 20 > 16): mantém `últimas 16 rodadas` e não repete Worker #N.
    dom.root.dispatch('click', {
      target: new MockElement({ dataset: { toggleThreadChart: 'ctx_many' } })
    })
    expanded = dom.root.innerHTML
    const manyThread = threadSlice(expanded, 'ctx_many')
    assert.ok(manyThread.includes('últimas 16 rodadas'))
    assert.ok(manyThread.includes('<strong>20 rodadas</strong> · med '))
    assert.equal(manyThread.includes('Worker #2 · 20 rodadas'), false)
  } finally {
    dom.dispose()
  }
})
