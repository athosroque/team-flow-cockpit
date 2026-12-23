import { assert, test } from 'orca/testing'
import { formatBrasiliaDateTime } from './data/view-helpers'
import type {
  BotNode,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from './types'

const NOW = Date.now() + 3_600_000
const FOCUS_KEY = 'team-flow-cockpit:focus-mode:v1'
const SOUL_FULL_ROLE =
  'Contribuir e dar suporte ao Orca e ao team-flow-cockpit diretamente no Windows, com workspaces locais e validações Linux delegadas ao Xeon via --on homelab-backend-tailscale, mantendo entrega verificável, registro de SHA e evidências em cada PR.'
const SOUL_CLI_TRUNCATED_ROLE = `${SOUL_FULL_ROLE.slice(0, 111)}…`

function brt(ms: number): string {
  return formatBrasiliaDateTime(ms)
}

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
  queryLog: string[] = []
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

  querySelector(selector: string): MockElement | null {
    this.queryLog.push(selector)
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
    if (selector.startsWith('.')) return this.className.split(/\s+/).includes(selector.slice(1))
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

function rounds(contexts: readonly number[], lastAtMs: number): TokenRoundSeries {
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
      atMs: lastAtMs - (contexts.length - 1 - index) * 30_000,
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

function stage2Snapshot(): TelemetrySnapshot {
  const activeWorker: WorkerExecution = {
    dispatchId: 'ctx_active_worker',
    taskId: 'task-active-worker',
    parentBotId: 'bot-active-worker',
    parentBotName: 'Bot Worker Ativo',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: 'ws-active',
    workspaceLabel: 'active-worker',
    state: 'working',
    startedAtMs: NOW - 30_000,
    lastOutputAtMs: NOW - 5_000
  }
  const chatNewRef = {
    sessionId: 'chat-new',
    title: 'Nova sessão',
    isHome: false,
    lastActivityAt: brt(NOW - 2 * 60_000),
    lastActivityAtMs: NOW - 2 * 60_000,
    hasLocalTelemetry: true
  }
  const agChatNewRef = {
    sessionId: 'chat-ag-new',
    title: 'Nova sessão AG',
    isHome: false,
    lastActivityAt: brt(NOW - 5 * 60_000),
    lastActivityAtMs: NOW - 5 * 60_000,
    hasLocalTelemetry: true
  }
  const homeRef = {
    sessionId: 'chat-home',
    title: 'Home',
    isHome: true,
    lastActivityAt: brt(NOW - 4 * 60_000),
    lastActivityAtMs: NOW - 4 * 60_000,
    hasLocalTelemetry: true
  }
  const activeHomeRef = {
    ...homeRef,
    lastActivityAt: brt(NOW - 30_000),
    lastActivityAtMs: NOW - 30_000
  }
  const oldHomeRef = {
    ...homeRef,
    lastActivityAt: brt(NOW - 20 * 3_600_000),
    lastActivityAtMs: NOW - 20 * 3_600_000
  }
  const bots: BotNode[] = [
    makeBot({
      id: 'bot-chat-new',
      name: 'Bot Chat Novo',
      liveState: 'idle',
      chatScopeLabel: 'Nova sessão',
      chatLastActivityAtMs: NOW - 3 * 3_600_000,
      telemetryChat: chatNewRef,
      latestChat: chatNewRef,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 1_200, output: 340, cacheRead: 5_000 }),
      chatRounds: rounds([12_000, 15_000, 18_000], NOW - 3 * 3_600_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      lastActivityAt: brt(NOW - 2 * 60_000)
    }),
    makeBot({
      id: 'bot-ag-chat-new',
      name: 'Bot AG Chat Novo',
      agent: 'antigravity',
      rawAgent: 'antigravity',
      liveProvider: 'antigravity',
      modelLabel: 'Antigravity · gemini-4-neon',
      chatScopeLabel: 'Nova sessão AG',
      telemetryChat: agChatNewRef,
      latestChat: agChatNewRef,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatTokens: tokens({ input: 4_000, output: 500, cacheRead: 2_000 }),
      chatRounds: rounds([10_000, 14_000], NOW - 3_600_000),
      modelContextLimit: 1_048_576,
      lastActivityAtMs: NOW - 5 * 60_000,
      lastActivityAt: brt(NOW - 5 * 60_000)
    }),
    makeBot({
      id: 'bot-home-only',
      name: 'Bot Home',
      roleLabel: SOUL_CLI_TRUNCATED_ROLE,
      fullRoleLabel: SOUL_FULL_ROLE,
      linked: ['GitHub'],
      chatScopeLabel: 'Home',
      telemetryChat: homeRef,
      latestChat: homeRef,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 2_000, output: 400, cacheRead: 6_000 }),
      chatRounds: { ...rounds([20_000, 22_000], NOW - 4 * 60_000), missCount: 5 },
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 4 * 60_000,
      lastActivityAt: brt(NOW - 4 * 60_000)
    }),
    makeBot({
      id: 'bot-home-active',
      name: 'Bot Ativo',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: activeHomeRef,
      latestChat: activeHomeRef,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
      chatRounds: rounds([30_000, 32_000], NOW - 30_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 30_000,
      lastActivityAt: brt(NOW - 30_000)
    }),
    makeBot({
      id: 'bot-ssh',
      name: 'Bot SSH',
      hostId: 'runtime:paired-env',
      hostKind: 'ssh',
      hostDetail: 'paired-env',
      chatScopeLabel: 'Home',
      telemetryChat: homeRef,
      latestChat: homeRef,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 900, output: 120, cacheRead: 1_500 }),
      chatRounds: rounds([9_000], NOW - 10 * 60_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 10 * 60_000,
      lastActivityAt: brt(NOW - 10 * 60_000)
    }),
    makeBot({
      id: 'bot-no-telemetry',
      name: 'Bot Sem Telemetria',
      liveState: 'idle',
      hasLocalTelemetry: false
    }),
    makeBot({
      id: 'bot-inactive',
      name: 'Bot Inativa',
      liveState: 'waiting',
      chatScopeLabel: 'Home',
      telemetryChat: oldHomeRef,
      latestChat: oldHomeRef,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 1_000, output: 100, cacheRead: 500 }),
      chatRounds: rounds([10_000, 11_000], NOW - 20 * 3_600_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 20 * 3_600_000,
      lastActivityAt: brt(NOW - 20 * 3_600_000)
    }),
    makeBot({
      id: 'bot-active-worker',
      name: 'Bot Worker Ativo',
      liveState: 'idle',
      activeWorkers: [activeWorker],
      chatScopeLabel: 'Home',
      telemetryChat: activeHomeRef,
      latestChat: activeHomeRef,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 2_500, output: 350, cacheRead: 7_000 }),
      chatRounds: rounds([40_000, 42_000], NOW - 30_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 30_000,
      lastActivityAt: brt(NOW - 30_000)
    })
  ]
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots,
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 1,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: [],
    systemMetrics: {
      atMs: NOW,
      worker: { rssBytes: 1024, cpuPercent: 0 },
      host: {
        totalMemBytes: 2048,
        freeMemBytes: 1024,
        usedMemBytes: 1024,
        memoryUsagePercent: 50,
        cpuPercent: 0,
        cpuCount: 2
      }
    }
  }
}

function sliceCard(html: string, botId: string): string {
  const marker = `data-bot-card="${botId}"`
  const markerIndex = html.indexOf(marker)
  assert.ok(markerIndex >= 0, `card ${botId} deveria existir`)
  const start = html.lastIndexOf('<div', markerIndex)
  const next = html.indexOf('data-bot-card="', markerIndex + marker.length)
  return html.slice(start, next > markerIndex ? html.lastIndexOf('<div', next) : html.length)
}

function createDom(snapshot: TelemetrySnapshot): {
  root: MockElement
  emitSnapshot: (next: TelemetrySnapshot) => void
  storage: Map<string, string>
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
  const pluginListeners = new Map<string, MockListener[]>()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async () => snapshot,
      on: (type: string, listener: MockListener) => {
        const list = pluginListeners.get(type) ?? []
        list.push(listener)
        pluginListeners.set(type, list)
        return { dispose: () => undefined }
      }
    }
  }
  const storage = new Map<string, string>()
  const localStorageMock = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    }
  }
  const bindings = ['document', 'window', 'orca', 'localStorage'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  ;(globalThis as Record<string, unknown>).localStorage = localStorageMock
  return {
    root,
    storage,
    emitSnapshot: (next: TelemetrySnapshot) => {
      for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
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

test('Estágio 2: cards de bot com chat mais recente, gráfico recolhido, Mapa Vivo, SSH/Foco e estado único', async () => {
  const snapshot = stage2Snapshot()
  const dom = createDom(snapshot)
  const click = (dataset: Record<string, string>): void => {
    dom.root.dispatch('click', { target: new MockElement({ dataset }) })
  }
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    assert.ok(html.includes('cockpit'))

    // 1) Home limpa/vazia + --chat new recente com telemetria (OpenCode e Antigravity):
    // rótulo Último chat, atividade real mais recente, sem Somente Home e sem falso sem telemetria.
    for (const [botId, label, recent] of [
      ['bot-chat-new', 'Último chat · 3 rodadas', 'há 2 min'],
      ['bot-ag-chat-new', 'Último chat · 2 rodadas', 'há 5 min']
    ] as const) {
      const card = sliceCard(html, botId)
      assert.ok(card.includes(label), `${botId} deveria exibir ${label}`)
      assert.ok(card.includes(recent), `${botId} deveria exibir atividade real ${recent}`)
      assert.equal(card.includes('Somente Home'), false)
      assert.equal(card.includes('sem telemetria local'), false)
      assert.ok(card.includes('bot-chart-scope'))
    }
    const chatNewCard = sliceCard(html, 'bot-chat-new')
    assert.ok(chatNewCard.includes('chat Nova sessão'))
    assert.ok(chatNewCard.includes('BRT'))
    assert.ok(chatNewCard.includes('aria-expanded="false"'))
    assert.equal(chatNewCard.includes('bot-chart-area'), false)
    assert.ok(chatNewCard.includes('ctx-pill'))
    assert.equal(chatNewCard.includes('cache-hit-pill'), false)
    assert.equal(chatNewCard.includes('bot-tokens'), false)
    assert.equal(chatNewCard.includes('↑ '), false)

    // 3) Home como único chat/mais recente: Home · N rodadas; ocioso recolhe, ativo expande.
    const homeOnly = sliceCard(html, 'bot-home-only')
    const agNewCard = sliceCard(html, 'bot-ag-chat-new')
    assert.ok(homeOnly.includes('ctx-pill'))
    assert.equal(homeOnly.includes('cache-hit-pill'), false)
    assert.equal(homeOnly.includes('bot-tokens'), false)
    assert.equal(homeOnly.includes('↑ '), false)
    assert.equal(agNewCard.includes('cache-hit-pill'), false)
    assert.equal(agNewCard.includes('bot-tokens'), false)
    assert.equal(agNewCard.includes('↑ '), false)
    assert.ok(homeOnly.includes('Home · 2 rodadas'))
    assert.ok(homeOnly.includes('▸ Gráfico'))
    assert.ok(homeOnly.includes('data-bot-chart-toggle="bot-home-only"'))
    assert.equal(homeOnly.includes('bot-chart-area'), false)
    const homeActive = sliceCard(html, 'bot-home-active')
    assert.ok(homeActive.includes('Home · 2 rodadas'))
    assert.ok(homeActive.includes('bot-chart-area'))
    assert.equal(homeActive.includes('data-bot-chart-toggle'), false)
    assert.ok(homeActive.includes('ativo agora'))
    assert.ok(homeActive.includes('bot-chart-telemetry'))
    assert.ok(homeActive.includes('cache-hit-pill is-warn'))
    assert.ok(homeActive.includes('bot-tokens'))
    assert.ok(homeActive.indexOf('bot-chart-telemetry') < homeActive.indexOf('cache-hit-pill'))
    assert.ok(homeActive.indexOf('cache-hit-pill') < homeActive.indexOf('bot-chart-area'))

    // 2) Gráfico recolhido de bot ocioso: toggle expande, patchTelemetryDom preserva, 2º clique recolhe.
    click({ botChartToggle: 'bot-home-only' })
    html = dom.root.innerHTML
    let toggled = sliceCard(html, 'bot-home-only')
    assert.ok(toggled.includes('▾ Gráfico'))
    assert.ok(toggled.includes('aria-expanded="true"'))
    assert.ok(toggled.includes('bot-chart-area'))
    assert.ok(toggled.includes('Home · 2 rodadas'))
    assert.ok(toggled.includes('bot-chart-telemetry'))
    assert.ok(toggled.includes('cache-hit-pill is-warn'))
    assert.ok(toggled.includes('Cache hit da sessão Home: 75% = cache lido'))
    assert.ok(toggled.includes('bot-tokens'))
    assert.ok(toggled.includes('Tokens acumulados da sessão Home atual · 2 rodadas'))
    assert.equal(toggled.includes('cache-hit-pill is-partial'), false)
    assert.ok(toggled.indexOf('bot-chart-telemetry') < toggled.indexOf('cache-hit-pill'))
    assert.ok(toggled.indexOf('cache-hit-pill') < toggled.indexOf('bot-chart-area'))
    assert.ok(toggled.indexOf('bot-tokens') < toggled.indexOf('bot-chart-area'))
    const patched = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    patched.revision = snapshot.revision
    patched.generatedAtMs = NOW + 5_000
    patched.systemMetrics = {
      ...patched.systemMetrics!,
      atMs: NOW + 5_000,
      host: { ...patched.systemMetrics!.host, memoryUsagePercent: 61, cpuPercent: 3 }
    }
    dom.root.queryLog = []
    dom.emitSnapshot(patched)
    assert.ok(
      dom.root.queryLog.includes('[data-toggle-sys]'),
      'snapshot só de métricas do sistema deve passar por patchTelemetryDom'
    )
    html = dom.root.innerHTML
    toggled = sliceCard(html, 'bot-home-only')
    assert.ok(toggled.includes('▾ Gráfico'))
    assert.ok(toggled.includes('bot-chart-area'))
    assert.ok(toggled.includes('cache-hit-pill is-warn'))
    assert.ok(toggled.includes('bot-tokens'))
    assert.ok(toggled.indexOf('bot-chart-telemetry') < toggled.indexOf('cache-hit-pill'))
    click({ botChartToggle: 'bot-home-only' })
    html = dom.root.innerHTML
    toggled = sliceCard(html, 'bot-home-only')
    assert.ok(toggled.includes('▸ Gráfico'))
    assert.equal(toggled.includes('bot-chart-area'), false)
    assert.equal(toggled.includes('cache-hit-pill'), false)
    assert.equal(toggled.includes('bot-tokens'), false)
    assert.equal(toggled.includes('↑ '), false)

    // 4) Bot local não exibe badge Local e integra GitHub no cabeçalho (nunca solto na linha de metadados); SSH preserva host.
    assert.equal(homeOnly.includes('host-meta local'), false)
    assert.equal(homeOnly.includes('>🖥 Local<'), false)
    assert.ok(homeOnly.includes('class="bot-meta-text bot-linked"'))
    assert.ok(homeOnly.includes('GitHub'))
    const metaRowStart = homeOnly.indexOf('<div class="bot-chips bot-meta-row">')
    assert.ok(metaRowStart > 0)
    const headPart = homeOnly.slice(0, metaRowStart)
    const metaRowPart = homeOnly.slice(metaRowStart)
    assert.ok(headPart.includes('<div class="bot-head">'))
    assert.ok(headPart.includes('class="bot-meta-text bot-linked"'))
    assert.ok(headPart.includes('>GitHub<'))
    assert.ok(metaRowPart.includes('miss-alert'))
    assert.ok(metaRowPart.includes('5× cache miss'))
    assert.ok(metaRowPart.includes('ctx-pill'))
    assert.equal(metaRowPart.includes('cache-hit-pill'), false)
    assert.equal(metaRowPart.includes('bot-tokens'), false)
    assert.equal(metaRowPart.includes('↑ '), false)
    assert.equal(metaRowPart.includes('bot-linked'), false)
    assert.equal(metaRowPart.includes('GitHub'), false)
    const sshCard = sliceCard(html, 'bot-ssh')
    assert.ok(sshCard.includes('host-meta ssh'))
    assert.ok(sshCard.includes('SSH'))
    assert.ok(sshCard.includes('paired-env'))
    assert.equal(sshCard.includes('host-meta local'), false)

    // 4) Modo Foco: some a descrição do corpo e o texto completo do SOUL.md vai para o title do nome/cabeçalho.
    assert.ok(homeOnly.includes('class="bot-role bot-desc"'))
    click({ toggleFocusMode: '1' })
    html = dom.root.innerHTML
    assert.equal(dom.storage.get(FOCUS_KEY), '1')
    const focusCard = sliceCard(html, 'bot-home-only')
    assert.equal(focusCard.includes('class="bot-role bot-desc"'), false)
    assert.equal(focusCard.includes(`>${SOUL_FULL_ROLE}<`), false)
    assert.equal(focusCard.includes(SOUL_CLI_TRUNCATED_ROLE), false)
    assert.ok(
      focusCard.includes(`title="${SOUL_FULL_ROLE}"`),
      'Modo Foco deve usar o 1º parágrafo completo do SOUL.md no title do nome do bot, sem o corte do CLI'
    )
    click({ toggleFocusMode: '1' })
    html = dom.root.innerHTML
    const normalCard = sliceCard(html, 'bot-home-only')
    assert.ok(normalCard.includes('class="bot-role bot-desc"'))
    assert.ok(normalCard.includes(SOUL_CLI_TRUNCATED_ROLE))

    // 5) Sem nenhuma telemetria local: aviso factual de ausência.
    const noTelemetry = sliceCard(html, 'bot-no-telemetry')
    assert.ok(noTelemetry.includes('OpenCode Go · sem telemetria local'))
    assert.equal(noTelemetry.includes('Home limpo · 0 rodadas'), false)

    // 6) Consistência visual: inativo/ocioso nunca combina visual azul/ativo com rótulo inativa.
    const inactiveCard = sliceCard(html, 'bot-inactive')
    assert.ok(inactiveCard.includes('bot-state-idle'))
    assert.ok(inactiveCard.includes('bot-status-dot st-idle'))
    assert.ok(inactiveCard.includes('(inativa)'))
    assert.equal(inactiveCard.includes('bot-state-wait'), false)
    assert.equal(inactiveCard.includes('bot-status-dot st-wait'), false)
    assert.equal(inactiveCard.includes('bot-status-dot st-work'), false)
    assert.equal(inactiveCard.includes('bot-state-work'), false)
    const activeWorkerCard = sliceCard(html, 'bot-active-worker')
    assert.ok(activeWorkerCard.includes('bot-state-work'))
    assert.ok(activeWorkerCard.includes('bot-status-dot st-work'))
    assert.ok(activeWorkerCard.includes('Estado: Ativo'))
    assert.ok(activeWorkerCard.includes('ativo agora'))
    assert.equal(activeWorkerCard.includes('inativa'), false)

    dom.emitSnapshot(item141EdgeSnapshot())
    assertItem141EdgeCases(dom)
  } finally {
    dom.dispose()
  }
})

function item141EdgeSnapshot(): TelemetrySnapshot {
  const recentRef = {
    sessionId: 'chat-edge',
    title: 'Home',
    isHome: true,
    lastActivityAt: brt(NOW - 60_000),
    lastActivityAtMs: NOW - 60_000,
    hasLocalTelemetry: true
  }
  const bots: BotNode[] = [
    makeBot({
      id: 'bot-edge-active',
      name: 'Bot Edge Ativo',
      liveState: 'working',
      telemetryChat: recentRef,
      latestChat: recentRef,
      hasLocalTelemetry: true,
      chatTokens: tokens({ input: 1_000, output: 300, cacheRead: 9_000 }),
      chatRounds: { ...rounds([20_000, 22_000], NOW - 30_000), missCount: 2 },
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 30_000,
      lastActivityAt: brt(NOW - 30_000)
    }),
    makeBot({
      id: 'bot-edge-one-round',
      name: 'Bot Edge 1 Rodada',
      telemetryChat: recentRef,
      latestChat: recentRef,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatTokens: tokens({ input: 1_000, output: 100, cacheRead: 5_000 }),
      chatRounds: rounds([12_000], NOW - 60_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 60_000,
      lastActivityAt: brt(NOW - 60_000)
    }),
    makeBot({
      id: 'bot-edge-no-tokens',
      name: 'Bot Edge Sem Tokens',
      telemetryChat: recentRef,
      latestChat: recentRef,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: rounds([14_000, 16_000], NOW - 60_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 60_000,
      lastActivityAt: brt(NOW - 60_000)
    }),
    makeBot({
      id: 'bot-edge-tokens-only',
      name: 'Bot Edge Só Tokens',
      telemetryChat: recentRef,
      latestChat: recentRef,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatTokens: tokens({ input: 500, output: 50, cacheRead: 0 }),
      lastActivityAtMs: NOW - 60_000,
      lastActivityAt: brt(NOW - 60_000)
    })
  ]
  return {
    generatedAtMs: NOW,
    revision: 2,
    bots,
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: [],
    systemMetrics: {
      atMs: NOW,
      worker: { rssBytes: 1024, cpuPercent: 0 },
      host: {
        totalMemBytes: 2048,
        freeMemBytes: 1024,
        usedMemBytes: 1024,
        memoryUsagePercent: 50,
        cpuPercent: 0,
        cpuCount: 2
      }
    }
  }
}

function assertItem141EdgeCases(dom: ReturnType<typeof createDom>): void {
  const click = (dataset: Record<string, string>): void => {
    dom.root.dispatch('click', { target: new MockElement({ dataset }) })
  }
  let html = dom.root.innerHTML

  const activeCard = sliceCard(html, 'bot-edge-active')
  assert.ok(activeCard.includes('ctx-pill'))
  assert.ok(activeCard.includes('bot-chart-telemetry'))
  assert.ok(activeCard.includes('cache-hit-pill is-ok'))
  assert.ok(activeCard.includes('bot-tokens'))
  assert.ok(activeCard.includes('↑ 1,0k'))
  assert.ok(activeCard.includes('↻ 9,0k'))
  assert.ok(activeCard.includes('↓ 300'))
  assert.ok(activeCard.indexOf('cache-hit-pill') < activeCard.indexOf('bot-chart-area'))
  assert.ok(activeCard.indexOf('bot-tokens') < activeCard.indexOf('bot-chart-area'))
  assert.ok(activeCard.includes('miss-alert'))

  const oneRound = sliceCard(html, 'bot-edge-one-round')
  assert.ok(oneRound.includes('ctx-pill'))
  assert.equal(oneRound.includes('cache-hit-pill'), false)
  assert.equal(oneRound.includes('bot-tokens'), false)
  assert.equal(oneRound.includes('bot-chart-telemetry'), false)
  click({ botChartToggle: 'bot-edge-one-round' })
  html = dom.root.innerHTML
  const oneRoundOpen = sliceCard(html, 'bot-edge-one-round')
  assert.ok(oneRoundOpen.includes('bot-chart-area'))
  assert.ok(oneRoundOpen.includes('bot-chart-telemetry'))
  assert.equal(oneRoundOpen.includes('cache-hit-pill'), false)
  assert.ok(oneRoundOpen.includes('bot-tokens'))
  assert.ok(oneRoundOpen.includes('↑ 1,0k'))
  assert.ok(oneRoundOpen.includes('Tokens acumulados da sessão Home atual · 1 rodada'))
  const oneRoundTelemetry = oneRoundOpen.slice(
    oneRoundOpen.indexOf('bot-chart-telemetry'),
    oneRoundOpen.indexOf('bot-chart-area')
  )
  assert.equal(oneRoundTelemetry.includes('cache-hit-pill'), false)
  assert.ok(oneRoundTelemetry.includes('<span class="bot-tokens"'))

  const noTokens = sliceCard(html, 'bot-edge-no-tokens')
  assert.ok(noTokens.includes('ctx-pill'))
  assert.equal(noTokens.includes('cache-hit-pill'), false)
  assert.equal(noTokens.includes('bot-tokens'), false)
  assert.equal(noTokens.includes('bot-chart-telemetry'), false)
  click({ botChartToggle: 'bot-edge-no-tokens' })
  html = dom.root.innerHTML
  const noTokensOpen = sliceCard(html, 'bot-edge-no-tokens')
  assert.ok(noTokensOpen.includes('bot-chart-area'))
  assert.equal(noTokensOpen.includes('bot-chart-telemetry'), false)
  assert.equal(noTokensOpen.includes('cache-hit-pill'), false)
  assert.equal(noTokensOpen.includes('bot-tokens'), false)

  const tokensOnly = sliceCard(html, 'bot-edge-tokens-only')
  assert.equal(tokensOnly.includes('bot-tokens'), false)
  assert.equal(tokensOnly.includes('cache-hit-pill'), false)
  assert.equal(tokensOnly.includes('bot-chart-block'), false)

  for (const modeClick of [
    { toggleFocusMode: '1' },
    { botOrderMode: 'activity' },
    { botOrderMode: 'manual' }
  ]) {
    click(modeClick)
    html = dom.root.innerHTML
    const modeActive = sliceCard(html, 'bot-edge-active')
    assert.ok(modeActive.includes('cache-hit-pill is-ok'))
    assert.ok(modeActive.includes('bot-tokens'))
    assert.ok(modeActive.indexOf('cache-hit-pill') < modeActive.indexOf('bot-chart-area'))
    const modeNoTokens = sliceCard(html, 'bot-edge-no-tokens')
    assert.ok(modeNoTokens.includes('ctx-pill'))
    assert.equal(modeNoTokens.includes('cache-hit-pill'), false)
    assert.equal(modeNoTokens.includes('bot-tokens'), false)
  }
  click({ toggleFocusMode: '1' })
}
