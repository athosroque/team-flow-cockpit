import { assert, test } from 'orca/testing'
import type {
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from './types'

const NOW = Date.now() + 3_600_000
const FOCUS_KEY = 'team-flow-cockpit:focus-mode:v1'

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

function tokens(partial: Partial<TokenUsageSummary> = {}): TokenUsageSummary {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    reasoning: 0,
    ...partial
  }
}

function rounds(contexts: readonly number[], lastAtMs = NOW): TokenRoundSeries {
  const sorted = [...contexts].sort((a, b) => a - b)
  const median =
    sorted.length % 2 === 1
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
  let peak = contexts[0] ?? 0
  let peakRound = 1
  contexts.forEach((context, index) => {
    if (context > peak) {
      peak = context
      peakRound = index + 1
    }
  })
  return {
    rounds: contexts.map((context, index) => ({
      atMs: lastAtMs - (contexts.length - index) * 10_000,
      input: Math.max(1, Math.round(context * 0.1)),
      cacheRead: Math.max(0, context - Math.max(1, Math.round(context * 0.1))),
      cacheWrite: 0,
      context,
      output: 100
    })),
    total: contexts.length,
    medianContext: median,
    peakContext: peak,
    peakRound,
    lastContext: contexts[contexts.length - 1] ?? 0,
    missCount: 0
  }
}

function makeBot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#1f6feb',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local',
    ...overrides
  }
}

function pr2Snapshot(): TelemetrySnapshot {
  const liveWorker: WorkerExecution = {
    dispatchId: 'ctx_pr2_live',
    taskId: 'task-pr2-live',
    parentBotId: 'bot-active',
    parentBotName: 'Bot Ativo',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: 'ws-pr2-live',
    workspaceLabel: 'pr2-live',
    state: 'working',
    startedAtMs: NOW - 60_000
  }
  const activeBot = makeBot({
    id: 'bot-active',
    name: 'Bot Ativo',
    liveState: 'working',
    activeWorkers: [liveWorker],
    linked: ['GitHub'],
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    chatLastActivityAtMs: NOW - 5_000
  })
  const idleCleanLocal = makeBot({
    id: 'bot-idle',
    name: 'Auditor Ocioso',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/B1.svg' },
    accentHex: '#0f766e',
    chatLastActivityAtMs: NOW - 15 * 3_600_000
  })
  const idleCleanSsh = makeBot({
    id: 'bot-ssh',
    name: 'Validador SSH',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
    hostId: 'runtime:paired-env',
    hostKind: 'ssh',
    hostDetail: 'paired-env',
    chatLastActivityAtMs: NOW - 20 * 3_600_000
  })
  const busyIdleBot = makeBot({
    id: 'bot-busy',
    name: 'QA Rodadas',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/E1.svg' },
    modelLabel: 'OpenCode Go · deepseek-v4.1-pro',
    chatTokens: tokens({ input: 1_800, output: 300, cacheRead: 8_200 }),
    chatRounds: rounds([5_000, 10_000]),
    chatLastActivityAtMs: NOW - 30_000
  })
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots: [activeBot, idleCleanLocal, idleCleanSsh, busyIdleBot],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function focusEdgeSnapshot(): TelemetrySnapshot {
  const staleTelemetryChat = {
    sessionId: 'chat-stale-home',
    title: 'Home',
    isHome: true,
    lastActivityAtMs: NOW - 67 * 3_600_000,
    hasLocalTelemetry: true
  }
  const staleRounds = rounds(
    Array.from({ length: 34 }, (_, index) => (index === 33 ? 86_200 : 50_000 + index * 500)),
    NOW - 67 * 3_600_000
  )
  const activeWorker: WorkerExecution = {
    dispatchId: 'ctx_focus_worker',
    taskId: 'task-focus-worker',
    parentBotId: 'bot-focus-working',
    parentBotName: 'Bot Executando',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: 'ws-focus-worker',
    workspaceLabel: 'focus-worker',
    state: 'working',
    startedAtMs: NOW - 60_000,
    lastOutputAtMs: NOW - 5_000,
    rounds: rounds([40_000, 50_000], NOW - 30_000),
    tokens: tokens({ input: 1_000, output: 200, cacheRead: 4_000 }),
    modelContextLimit: 200_000
  }
  const errorWorker: WorkerExecution = {
    ...activeWorker,
    dispatchId: 'ctx_focus_error',
    taskId: 'task-focus-error',
    parentBotId: 'bot-focus-error',
    parentBotName: 'Bot Erro',
    state: 'failed',
    attentionKind: 'error'
  }
  const bots: BotNode[] = [
    makeBot({
      id: 'bot-stale-history',
      name: 'Bot Histórico 67h',
      liveState: 'idle',
      chatScopeLabel: 'Home',
      telemetryChat: staleTelemetryChat,
      latestChat: staleTelemetryChat,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 8_000, output: 1_200, cacheRead: 30_000 }),
      chatRounds: staleRounds,
      modelContextLimit: 1_048_576,
      chatLastActivityAtMs: NOW - 67 * 3_600_000,
      lastActivityAtMs: NOW - 67 * 3_600_000
    }),
    makeBot({
      id: 'bot-frontend-3d',
      name: 'Frontend-3D',
      liveState: 'idle',
      chatScopeLabel: 'Home',
      telemetryChat: staleTelemetryChat,
      latestChat: staleTelemetryChat,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 6_000, output: 900, cacheRead: 22_000 }),
      chatRounds: staleRounds,
      modelContextLimit: 1_048_576,
      chatLastActivityAtMs: NOW - 72 * 3_600_000,
      lastActivityAtMs: NOW - 72 * 3_600_000
    }),
    makeBot({
      id: 'bot-paused-stale',
      name: 'Bot Pausado Antigo',
      liveState: 'idle',
      paused: true,
      chatLastActivityAtMs: NOW - 3 * 24 * 3_600_000
    }),
    makeBot({
      id: 'bot-focus-working',
      name: 'Bot Executando',
      liveState: 'working',
      activeWorkers: [activeWorker],
      chatScopeLabel: 'Home',
      telemetryChat: staleTelemetryChat,
      latestChat: staleTelemetryChat,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 5_000, output: 500, cacheRead: 20_000 }),
      chatRounds: rounds([40_000, 50_000, 60_000], NOW - 60_000),
      modelContextLimit: 1_048_576,
      chatLastActivityAtMs: NOW - 3 * 24 * 3_600_000,
      lastActivityAtMs: NOW - 3 * 24 * 3_600_000
    }),
    makeBot({
      id: 'bot-focus-needs',
      name: 'Bot Needs You',
      needsYouCount: 1,
      chatLastActivityAtMs: NOW - 4 * 24 * 3_600_000
    }),
    makeBot({
      id: 'bot-focus-blocked',
      name: 'Bot Bloqueado',
      liveState: 'idle',
      chatLastActivityAtMs: NOW - 4 * 24 * 3_600_000
    }),
    makeBot({
      id: 'bot-focus-error',
      name: 'Bot Erro',
      liveState: 'idle',
      activeWorkers: [errorWorker],
      chatLastActivityAtMs: NOW - 4 * 24 * 3_600_000
    }),
    makeBot({
      id: 'bot-focus-recent',
      name: 'Bot Recente 10 min',
      liveState: 'idle',
      chatLastActivityAtMs: NOW - 10 * 60_000,
      lastActivityAtMs: NOW - 10 * 60_000
    }),
    makeBot({
      id: 'bot-paused-recent',
      name: 'Bot Pausado Recente',
      liveState: 'idle',
      paused: true,
      chatLastActivityAtMs: NOW - 10 * 60_000
    })
  ]
  const items: TaskFlowItem[] = [
    {
      number: 901,
      title: 'Backlog sem execução ativa',
      ownerBotId: 'bot-frontend-3d',
      ownerBotName: 'Frontend-3D',
      currentStage: 'spec',
      nextStepLabel: 'Aguardando priorização',
      status: 'planned',
      progressPct: 0,
      linkedDispatches: [],
      updatedAtMs: NOW - 60_000
    },
    {
      number: 902,
      title: 'Item bloqueado',
      ownerBotId: 'bot-focus-blocked',
      ownerBotName: 'Bot Bloqueado',
      currentStage: 'autor',
      nextStepLabel: 'Destravar item',
      status: 'blocked',
      progressPct: 20,
      linkedDispatches: [],
      updatedAtMs: NOW - 4 * 24 * 3_600_000
    }
  ]
  return {
    generatedAtMs: NOW,
    revision: 3,
    bots,
    items,
    sessionBots: {},
    edges: [],
    summary: {
      needsYou: 1,
      inProgress: 1,
      waiting: 1,
      activeWorkersLocal: 2,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function sliceCard(html: string, botId: string): string {
  const marker = `data-bot-card="${botId}"`
  const markerIndex = html.indexOf(marker)
  assert.ok(markerIndex >= 0, `card ${botId} deveria existir`)
  const start = html.lastIndexOf('<div', markerIndex)
  const next = html.indexOf('data-bot-card="', markerIndex + marker.length)
  return html.slice(start, next > start ? html.lastIndexOf('<div', next) : html.length)
}

function createPr2Dom(snapshot: TelemetrySnapshot): {
  root: MockElement
  documentListeners: Map<string, MockListener[]>
  emitSnapshot: (next: TelemetrySnapshot) => void
  storage: {
    map: Map<string, string>
    failWrites: boolean
    failReads: boolean
    getItem: (key: string) => string | null
    setItem: (key: string, value: string) => void
    removeItem: (key: string) => void
  }
  dispose: () => void
} {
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
  const documentListeners = new Map<string, MockListener[]>()
  const documentMock = {
    hidden: true,
    activeElement: null,
    body: new MockElement(),
    documentElement: { style: { setProperty: () => undefined } },
    getElementById: (id: string) => elements.get(id) ?? null,
    addEventListener: (type: string, listener: MockListener) => {
      const list = documentListeners.get(type) ?? []
      list.push(listener)
      documentListeners.set(type, list)
    },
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
  const pluginListeners = new Map<string, MockListener[]>()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string) => {
        if (name === 'snapshot:initial' || name === 'snapshot:refresh') return snapshot
        return snapshot
      },
      on: (type: string, listener: MockListener) => {
        const list = pluginListeners.get(type) ?? []
        list.push(listener)
        pluginListeners.set(type, list)
        return { dispose: () => undefined }
      }
    }
  }
  const storageMap = new Map<string, string>()
  const storage = {
    map: storageMap,
    failWrites: false,
    failReads: false,
    getItem(key: string): string | null {
      if (storage.failReads) throw new Error('storage bloqueado')
      return storageMap.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      if (storage.failWrites) throw new Error('storage bloqueado')
      storageMap.set(key, value)
    },
    removeItem(key: string): void {
      storageMap.delete(key)
    }
  }
  const bindings = ['document', 'window', 'orca', 'localStorage'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  ;(globalThis as Record<string, unknown>).localStorage = storage
  return {
    root,
    documentListeners,
    emitSnapshot: (next: TelemetrySnapshot) => {
      for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
    },
    storage,
    dispose: () => {
      for (const key of bindings) {
        const value = previous.get(key)
        if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
        else (globalThis as Record<string, unknown>)[key] = value
      }
    }
  }
}

function dispatchDocumentEvent(
  listeners: Map<string, MockListener[]>,
  type: string,
  event: any
): void {
  for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
}

test('PR2 Estágio 1 / Item 187: painel principal com bots compactos, Modo Foco e header separado sem rodapé Legenda/Diagnóstico', async () => {
  const dom = createPr2Dom(pr2Snapshot())
  dom.storage.failReads = true
  const clickRoot = (target: MockElement): void => {
    dom.root.dispatch('click', { target })
  }
  const clickDocument = (target: MockElement): void => {
    dispatchDocumentEvent(dom.documentListeners, 'click', { target })
  }
  const target = (dataset: Record<string, string>, className = ''): MockElement =>
    new MockElement({ dataset, className })
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    let html = dom.root.innerHTML
    assert.ok(html.includes('cockpit'))
    assert.ok(html.includes('aria-pressed="false"'))
    dom.storage.failReads = false

    // 1) Bots ociosos com Home limpo nascem compactos em ~1 linha, preservando mascote, nome
    // clicável para a Home, modelo confirmado e último acesso em BRT.
    const idleCard = sliceCard(html, 'bot-idle')
    assert.ok(idleCard.includes('class="bot-card bot-card-compact'))
    assert.ok(idleCard.includes('data-idle-compact="1"'))
    assert.ok(idleCard.includes('../assets/bot-mascots/B1.svg'))
    assert.ok(idleCard.includes('Auditor Ocioso'))
    assert.ok(idleCard.includes('deepseek-v4.1-flash'))
    assert.ok(idleCard.includes('último acesso'))
    assert.ok(idleCard.includes('BRT'))
    assert.equal(idleCard.includes('Home ↗'), false)
    assert.ok(idleCard.includes('class="bot-name pa-name bot-home-name"'))
    assert.ok(idleCard.includes('data-open-bot="bot-idle"'))
    assert.equal(idleCard.includes('bot-head'), false)
    assert.equal(idleCard.includes('bot-chart-block'), false)
    assert.equal(idleCard.includes('bot-hbar-wrap'), false)

    const sshCard = sliceCard(html, 'bot-ssh')
    assert.ok(sshCard.includes('data-idle-compact="1"'))
    assert.ok(sshCard.includes('../assets/bot-mascots/D1.svg'))

    const busyCard = sliceCard(html, 'bot-busy')
    assert.equal(busyCard.includes('data-idle-compact="1"'), false)
    assert.ok(busyCard.includes('bot-head'))
    assert.ok(busyCard.includes('▸ Home (ociosa)'))
    assert.ok(busyCard.includes('2 rodadas'))
    assert.equal(busyCard.includes('ctx-pill'), false)
    assert.ok(busyCard.includes('deepseek-v4.1-pro'))

    const activeCard = sliceCard(html, 'bot-active')
    assert.equal(activeCard.includes('data-idle-compact="1"'), false)
    assert.ok(activeCard.includes('bot-head'))
    assert.ok(activeCard.includes('../assets/bot-mascots/A1.svg'))

    // 2) Metadados secundários sem borda de pílula; pílulas ficam para estado/alerta.
    assert.ok(activeCard.includes('class="bot-chips bot-meta-row"'))
    assert.equal(activeCard.includes('host-meta local'), false)
    assert.ok(sshCard.includes('host-meta ssh'))
    assert.equal(activeCard.includes('class="pill host'), false)
    assert.equal(activeCard.includes('bot-linked'), false)
    assert.equal(activeCard.includes('GitHub'), false)
    assert.equal(activeCard.includes('class="pill conn'), false)
    assert.ok(activeCard.includes('bot-state-tag'))
    assert.ok(activeCard.includes('Home limpo · 0 rodadas'))
    assert.equal(activeCard.includes('class="pill bot-state-tag'), false)
    assert.ok(activeCard.includes('bot-activity-head'))
    assert.ok(activeCard.includes('bot-activity-pill-worker'))
    assert.equal(activeCard.includes('ativo agora'), false)
    assert.equal(activeCard.includes('bot-scope-count'), false)
    assert.equal(activeCard.includes('class="pill bot-recency'), false)
    assert.ok(activeCard.includes('bot-provider-badge'))
    assert.ok(busyCard.includes('data-bot-home-collapse-toggle="bot-busy"'))
    assert.equal(busyCard.includes('class="pill ctx-pill'), false)

    // Expansão e recolhimento do bot ocioso mantendo o estado por bot.
    clickRoot(target({ toggleIdleBot: 'bot-idle' }))
    html = dom.root.innerHTML
    const expandedIdle = sliceCard(html, 'bot-idle')
    assert.equal(expandedIdle.includes('data-idle-compact="1"'), false)
    assert.ok(expandedIdle.includes('data-idle-expanded="1"'))
    assert.ok(expandedIdle.includes('bot-head'))
    assert.ok(expandedIdle.includes('../assets/bot-mascots/B1.svg'))
    assert.ok(expandedIdle.includes('Auditor Ocioso'))
    assert.ok(expandedIdle.includes('deepseek-v4.1-flash'))
    assert.ok(expandedIdle.includes('Recolher ▴'))
    assert.ok(expandedIdle.includes(`data-toggle-idle-bot="bot-idle"`))
    assert.ok(expandedIdle.includes('aria-expanded="true"'))

    // Expandir não afeta o texto compacto dos demais ociosos nem some com o drag manual.
    clickRoot(target({ botOrderMode: 'manual' }))
    html = dom.root.innerHTML
    assert.ok(sliceCard(html, 'bot-idle').includes('Recolher ▴'))
    assert.ok(sliceCard(html, 'bot-ssh').includes('bot-drag-handle'))
    clickRoot(target({ botOrderMode: 'activity' }))

    // Estado expandido sobrevive a um ciclo de snapshot/refresh (dom-patch/render estável).
    const refreshed = JSON.parse(JSON.stringify(pr2Snapshot())) as TelemetrySnapshot
    refreshed.revision = 2
    dom.emitSnapshot(refreshed)
    html = dom.root.innerHTML
    const refreshedIdle = sliceCard(html, 'bot-idle')
    assert.equal(refreshedIdle.includes('data-idle-compact="1"'), false)
    assert.ok(refreshedIdle.includes('data-idle-expanded="1"'))
    assert.ok(refreshedIdle.includes('Recolher ▴'))

    clickRoot(target({ toggleIdleBot: 'bot-idle' }))
    html = dom.root.innerHTML
    assert.ok(sliceCard(html, 'bot-idle').includes('data-idle-compact="1"'))

    // 3) Modo Foco: ativos na grade, ociosos sem itens na gaveta de repouso, switch persistente.
    clickRoot(target({ toggleFocusMode: '1' }))
    html = dom.root.innerHTML
    assert.equal(dom.storage.map.get(FOCUS_KEY), '1')
    assert.equal(html.includes('data-bot-card="bot-idle"'), false)
    assert.equal(html.includes('data-bot-card="bot-ssh"'), false)
    assert.equal(html.includes('data-bot-card="bot-busy"'), false)
    assert.ok(html.includes('data-bot-card="bot-active"'))
    assert.ok(html.includes('bot-focus-running'))
    assert.ok(html.includes('data-toggle-focus-mode="1"'))
    assert.ok(html.includes('role="switch"'))
    assert.ok(html.includes('aria-checked="true"'))
    assert.ok(html.includes('Modo Foco · Ativos + Itens'))
    assert.ok(html.includes('1 rodando · 3 em repouso'))
    assert.ok(html.includes('data-focus-rest-drawer="1"'))
    assert.ok(html.includes('3 bots em repouso'))
    assert.ok(html.includes('Mostrar ▾'))
    assert.equal(html.includes('2 ocultos'), false)
    assert.equal(html.includes('focus-hidden-count'), false)

    // Desligar volta à lista completa e limpa a gaveta de repouso.
    clickRoot(target({ toggleFocusMode: '1' }))
    html = dom.root.innerHTML
    assert.equal(dom.storage.map.get(FOCUS_KEY), '0')
    assert.ok(html.includes('data-bot-card="bot-idle"'))
    assert.ok(html.includes('data-bot-card="bot-ssh"'))
    assert.ok(html.includes('data-bot-card="bot-busy"'))
    assert.equal(html.includes('2 ocultos'), false)
    assert.equal(html.includes('data-focus-rest-drawer="1"'), false)
    assert.ok(html.includes('aria-checked="false"'))

    // localStorage bloqueado não derruba o painel (try/catch).
    dom.storage.failWrites = true
    clickRoot(target({ toggleFocusMode: '1' }))
    html = dom.root.innerHTML
    assert.ok(html.includes('1 rodando · 3 em repouso'))
    assert.equal(dom.storage.map.get(FOCUS_KEY), '0')
    clickRoot(target({ toggleFocusMode: '1' }))
    dom.storage.failWrites = false

    // 4) Header separa KPIs de status (gaveta Filtros) e chips de host; contadores de host são globais.
    html = dom.root.innerHTML
    assert.equal(html.includes('tac-chip-group-status'), false)
    assert.ok(html.includes('data-toggle-filters="1"'))
    clickRoot(target({ toggleFilters: '1' }))
    html = dom.root.innerHTML
    assert.ok(html.includes('tac-chip-group tac-chip-group-status'))
    assert.ok(html.includes('tac-chip-group tac-chip-group-host'))
    assert.ok(html.includes('Local 3'))
    assert.ok(html.includes('SSH 1'))

    clickRoot(target({ hostChip: 'local' }))
    html = dom.root.innerHTML
    assert.ok(html.includes('Local 3'))
    assert.ok(html.includes('SSH 1'))
    assert.equal(html.includes('SSH 0'), false)
    assert.ok(html.includes('data-bot-card="bot-active"'))
    assert.equal(html.includes('data-bot-card="bot-ssh"'), false)

    clickRoot(target({ hostChip: 'ssh' }))
    html = dom.root.innerHTML
    assert.ok(html.includes('Local 3'))
    assert.ok(html.includes('SSH 1'))
    assert.equal(html.includes('Local 0'), false)
    assert.ok(html.includes('data-bot-card="bot-ssh"'))
    assert.equal(html.includes('data-bot-card="bot-active"'), false)
    clickRoot(target({ hostChip: 'ssh' }))
    assert.ok(dom.root.innerHTML.includes('data-bot-card="bot-active"'))

    // 5) Rodapé ? Legenda/Diagnóstico removido sem faixa vazia; popover do sistema segue fechando fora.
    html = dom.root.innerHTML
    assert.equal(html.includes('footer-bar'), false)
    assert.equal(html.includes('diag-footer'), false)
    assert.equal(html.includes('data-toggle-legend'), false)
    assert.equal(html.includes('? Legenda'), false)
    assert.equal(html.includes('data-toggle-diag'), false)
    assert.equal(html.includes('class="legend-popover"'), false)
    assert.equal(html.includes('class="diag-popover"'), false)
    assert.equal(html.includes('class="legend"'), false)
    assert.equal(html.includes('Diagnóstico'), false)

    clickRoot(target({ toggleSys: '1' }))
    assert.ok(dom.root.innerHTML.includes('id="tac-sys-popover"'))
    clickDocument(new MockElement())
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)

    // 6) Modo Foco: inativos/ociosos com telemetria histórica ficam ocultos; ativos,
    // alertas, recentes e pausados recentes seguem visíveis.
    dom.emitSnapshot(focusEdgeSnapshot())
    html = dom.root.innerHTML
    assert.ok(html.includes('9 de 9 visíveis'))
    const staleHistoryCard = sliceCard(html, 'bot-stale-history')
    assert.ok(staleHistoryCard.includes('86,2k'))
    assert.ok(staleHistoryCard.includes('34 rodadas'))
    const frontendCard = sliceCard(html, 'bot-frontend-3d')
    assert.ok(frontendCard.includes('1 item'))
    assert.ok(frontendCard.includes('34 rodadas'))

    // Barra horizontal `última rodada` removida do card e do subcard, mantendo pílulas e gráfico.
    const workingCard = sliceCard(html, 'bot-focus-working')
    assert.ok(workingCard.includes('ctx-pill'))
    // Item 160: Home ociosa com worker ativo nasce recolhida; expandir restaura pílulas e gráfico.
    assert.ok(workingCard.includes('▸ Home (ociosa)'))
    assert.equal(workingCard.includes('cache-hit-pill'), false)
    clickRoot(target({ botHomeCollapseToggle: 'bot-focus-working' }))
    clickRoot(target({ botChartToggle: 'bot-focus-working' }))
    html = dom.root.innerHTML
    const workingExpanded = sliceCard(html, 'bot-focus-working')
    assert.ok(workingExpanded.includes('cache-hit-pill'))
    assert.ok(workingExpanded.includes('bot-tokens'))
    assert.ok(workingExpanded.includes('↑ '))
    assert.ok(workingExpanded.includes('↻ '))
    assert.ok(workingExpanded.includes('↓ '))
    assert.ok(workingExpanded.includes('bot-chart-area'))
    assert.equal(workingExpanded.includes('bot-hbar'), false)
    assert.equal(workingExpanded.includes('bot-hbar-label'), false)
    assert.equal(workingExpanded.includes('>última rodada<'), false)

    clickRoot(target({ toggleThread: 'ctx_focus_worker' }))
    html = dom.root.innerHTML
    let threadStart = html.indexOf('data-dom-key="thread:ctx_focus_worker"')
    assert.ok(threadStart >= 0, 'subcard do worker deveria existir')
    let nextThread = html.indexOf('data-dom-key="thread:', threadStart + 10)
    let subcard = html.slice(threadStart, nextThread > threadStart ? nextThread : html.length)
    assert.equal(subcard.includes('worker-telemetry'), false)
    assert.ok(subcard.includes('data-toggle-thread-chart="ctx_focus_worker" aria-expanded="false"'))
    assert.equal(subcard.includes('bot-chart-area'), false)
    clickRoot(target({ toggleThreadChart: 'ctx_focus_worker' }))
    html = dom.root.innerHTML
    threadStart = html.indexOf('data-dom-key="thread:ctx_focus_worker"')
    assert.ok(threadStart >= 0, 'subcard do worker deveria existir')
    nextThread = html.indexOf('data-dom-key="thread:', threadStart + 10)
    subcard = html.slice(threadStart, nextThread > threadStart ? nextThread : html.length)
    assert.ok(subcard.includes('thread-chart-panel'))
    assert.equal(subcard.includes('worker-telemetry'), false)
    assert.ok(subcard.includes('thread-chart-telemetry'))
    assert.ok(subcard.includes('ctx-pill'))
    assert.ok(subcard.includes('cache-hit-pill'))
    assert.ok(subcard.includes('bot-tokens'))
    assert.ok(subcard.includes('↑ '))
    assert.ok(subcard.includes('↻ '))
    assert.ok(subcard.includes('↓ '))
    assert.ok(subcard.includes('bot-chart-area'))
    assert.equal(subcard.includes('bot-hbar'), false)
    assert.equal(subcard.includes('bot-hbar-label'), false)
    assert.equal(subcard.includes('>última rodada<'), false)

    clickRoot(target({ toggleFocusMode: '1' }))
    html = dom.root.innerHTML
    assert.equal(dom.storage.map.get(FOCUS_KEY), '1')
    assert.ok(html.includes('role="switch"'))
    assert.ok(html.includes('aria-checked="true"'))
    assert.ok(html.includes('Modo Foco · Ativos + Itens'))
    assert.equal(html.includes('data-bot-card="bot-stale-history"'), false)
    assert.equal(html.includes('data-bot-card="bot-paused-stale"'), false)
    assert.equal(html.includes('data-bot-card="bot-focus-recent"'), false)
    assert.equal(html.includes('data-bot-card="bot-paused-recent"'), false)
    const pendingRowCard = sliceCard(html, 'bot-frontend-3d')
    assert.ok(pendingRowCard.includes('data-focus-pending-row="bot-frontend-3d"'))
    assert.ok(pendingRowCard.includes('data-focus-density="compact"'))
    assert.ok(pendingRowCard.includes('1 item'))
    assert.ok(pendingRowCard.includes('Backlog sem execução ativa'))
    assert.ok(pendingRowCard.includes('data-relative-at='))
    assert.equal(pendingRowCard.includes('Home (ociosa)'), false)
    assert.ok(pendingRowCard.includes('data-toggle-focus-pending="bot-frontend-3d"'))
    for (const visibleId of [
      'bot-focus-working',
      'bot-focus-needs',
      'bot-focus-blocked',
      'bot-focus-error'
    ]) {
      assert.ok(html.includes(`data-bot-card="${visibleId}"`), `${visibleId} deveria permanecer visível`)
    }
    assert.ok(html.includes('bot-focus-running'))
    assert.ok(html.includes('4 rodando · 1 com pendência · 4 em repouso'))
    assert.ok(html.includes('4 bots em repouso'))
    assert.equal(html.includes('3 ocultos'), false)

    // 7) Desligar o Modo Foco volta a exibir todos os bots.
    clickRoot(target({ toggleFocusMode: '1' }))
    html = dom.root.innerHTML
    assert.equal(dom.storage.map.get(FOCUS_KEY), '0')
    for (const botId of [
      'bot-stale-history',
      'bot-frontend-3d',
      'bot-paused-stale',
      'bot-focus-working',
      'bot-focus-needs',
      'bot-focus-blocked',
      'bot-focus-error',
      'bot-focus-recent',
      'bot-paused-recent'
    ]) {
      assert.ok(html.includes(`data-bot-card="${botId}"`), `${botId} deveria reaparecer sem foco`)
    }
    assert.ok(html.includes('9 de 9 visíveis'))
    assert.equal(html.includes('3 ocultos'), false)
    assert.equal(html.includes('data-focus-rest-drawer="1"'), false)

    // 8) Bot selecionado nunca vai para repouso no Modo Foco e permanece como card completo.
    clickRoot(target({ selectBot: 'bot-stale-history' }))
    html = dom.root.innerHTML
    assert.ok(sliceCard(html, 'bot-stale-history').includes('selected'))
    clickRoot(target({ toggleFocusMode: '1' }))
    html = dom.root.innerHTML
    const selectedFocusCard = sliceCard(html, 'bot-stale-history')
    assert.ok(selectedFocusCard.includes('selected'))
    assert.ok(selectedFocusCard.includes('bot-focus-pending-expanded'))
    assert.equal(selectedFocusCard.includes('data-focus-pending-row='), false)
    assert.ok(html.includes('data-focus-pending-row="bot-frontend-3d"'))
    assert.equal(html.includes('data-bot-card="bot-paused-stale"'), false)
    assert.ok(html.includes('4 rodando · 2 com pendência · 3 em repouso'))
    clickRoot(target({ selectBot: 'bot-stale-history' }))
    html = dom.root.innerHTML
    assert.equal(html.includes('data-bot-card="bot-stale-history"'), false)
    assert.ok(html.includes('4 rodando · 1 com pendência · 4 em repouso'))
    assert.equal(html.includes('2 ocultos'), false)
    clickRoot(target({ toggleFocusMode: '1' }))
  } finally {
    dom.dispose()
  }
})
