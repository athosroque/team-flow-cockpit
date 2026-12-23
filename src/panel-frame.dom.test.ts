import { assert, test } from 'orca/testing'
import { copyFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { formatBrasiliaDateTime } from './data/view-helpers'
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

function attributeMapOf(raw: string): Map<string, string> {
  const attributes = new Map<string, string>()
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw))) attributes.set(match[1], match[2])
  return attributes
}

class ParsedElement {
  tagName = ''
  attributes: Map<string, string>
  children: ParsedElement[] = []
  textContent = ''
  id = ''
  title = ''
  constructor(tagName: string, attributes: Map<string, string>, textContent = '') {
    this.tagName = tagName.toUpperCase()
    this.attributes = attributes
    this.textContent = textContent
    this.id = attributes.get('id') ?? ''
    this.title = attributes.get('title') ?? ''
  }
  get className(): string {
    return this.attributes.get('class') ?? ''
  }
  set className(value: string) {
    this.attributes.set('class', value)
  }
  get dataset(): Record<string, string> {
    const data: Record<string, string> = {}
    for (const [name, value] of this.attributes) {
      if (!name.startsWith('data-')) continue
      const key = name.slice(5).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
      data[key] = value
    }
    return data
  }
  get classList(): {
    contains: (token: string) => boolean
    add: (token: string) => void
    remove: (token: string) => void
    toggle: (token: string, force?: boolean) => boolean
  } {
    const tokens = (): string[] => this.className.split(/\s+/).filter(Boolean)
    const write = (items: string[]): void => {
      this.className = items.join(' ')
    }
    return {
      contains: (token: string) => tokens().includes(token),
      add: (token: string) => {
        const items = tokens()
        if (!items.includes(token)) write([...items, token])
      },
      remove: (token: string) => write(tokens().filter((item) => item !== token)),
      toggle: (token: string, force?: boolean) => {
        const has = tokens().includes(token)
        const next = force === undefined ? !has : Boolean(force)
        if (next && !has) write([...tokens(), token])
        if (!next && has) write(tokens().filter((item) => item !== token))
        return next
      }
    }
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value))
    if (name === 'title') this.title = String(value)
    if (name === 'id') this.id = String(value)
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name)
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name)
  }
  querySelector(selector: string): ParsedElement | null {
    const target = selector.startsWith('.') ? selector.slice(1) : ''
    if (!target) return null
    return this.children.find((child) => child.classList.contains(target)) ?? null
  }
  querySelectorAll(selector: string): ParsedElement[] {
    const node = this.querySelector(selector)
    return node ? [node] : []
  }
}

interface ParsedSnapshot {
  rings: ParsedElement[]
  readouts: ParsedElement[]
  sysChip: ParsedElement | null
}

function parseVirtualElements(html: string): ParsedSnapshot {
  const rings: ParsedElement[] = []
  const readouts: ParsedElement[] = []
  const ringRe = /<div\b([^>]*\bdata-ctx-ring="[^"]*"[^>]*)>([\s\S]*?)<\/div>/g
  let match: RegExpExecArray | null
  while ((match = ringRe.exec(html))) {
    const ring = new ParsedElement('div', attributeMapOf(match[1]))
    const inner = match[2]
    const circle = /<circle\b([^>]*\bbot-ctx-ring-progress\b[^>]*)>/.exec(inner)
    if (circle) ring.children.push(new ParsedElement('circle', attributeMapOf(circle[1])))
    const value = /<span\b([^>]*\bbot-ctx-ring-val\b[^>]*)>([\s\S]*?)<\/span>/.exec(inner)
    if (value) ring.children.push(new ParsedElement('span', attributeMapOf(value[1]), value[2]))
    rings.push(ring)
  }
  const readoutRe = /<span\b([^>]*\bdata-ctx-readout="[^"]*"[^>]*)>([\s\S]*?)<\/span>/g
  while ((match = readoutRe.exec(html))) {
    readouts.push(new ParsedElement('span', attributeMapOf(match[1]), match[2]))
  }
  const chip = /<button\b([^>]*\bdata-toggle-sys="1"[^>]*)>/.exec(html)
  return {
    rings,
    readouts,
    sysChip: chip ? new ParsedElement('button', attributeMapOf(chip[1])) : null
  }
}

class MockElement {
  id = ''
  dataset: Record<string, string> = {}
  attributes = new Set<string>()
  parentElement: MockElement | null = null
  private _innerHTML = ''
  private parsedKey = ''
  private parsedCache: ParsedSnapshot | null = null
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

  get innerHTML(): string {
    return this._innerHTML
  }

  set innerHTML(value: string) {
    this._innerHTML = value
    this.parsedKey = ''
    this.parsedCache = null
    this.firstElementChild = value ? new MockElement() : null
  }

  private parsedNodes(): ParsedSnapshot {
    if (this.parsedCache && this.parsedKey === this._innerHTML) return this.parsedCache
    this.parsedKey = this._innerHTML
    this.parsedCache = parseVirtualElements(this._innerHTML)
    return this.parsedCache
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

  getAttribute(name: string): string | null {
    const record = this as unknown as Record<string, unknown>
    if (name in record) return String(record[name] ?? '')
    return null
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
    const parsed = this.parsedNodes()
    if (selector === '[data-toggle-sys]') {
      return (parsed.sysChip as unknown as MockElement) ?? null
    }
    if (selector === '[data-ctx-ring]') {
      return (parsed.rings[0] as unknown as MockElement) ?? null
    }
    if (selector === '[data-ctx-readout]') {
      return (parsed.readouts[0] as unknown as MockElement) ?? null
    }
    return null
  }

  querySelectorAll(selector: string): MockElement[] {
    const parsed = this.parsedNodes()
    if (selector === '[data-ctx-ring]') return parsed.rings as unknown as MockElement[]
    if (selector === '[data-ctx-readout]') return parsed.readouts as unknown as MockElement[]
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
      request: async (name?: string) =>
        name === 'action:items-history'
          ? { ok: true, items: [], fetchedAtMs: Date.now(), cached: false }
          : snapshot,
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
    const target = new MockElement({ dataset })
    if (dataset.botChartToggle) {
      const id = dataset.botChartToggle
      const expanded = new RegExp(
        `data-bot-chart-toggle="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*aria-expanded="true"`
      ).test(dom.root.innerHTML)
      target.setAttribute('aria-expanded', expanded ? 'true' : 'false')
    }
    dom.root.dispatch('click', { target })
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
    assert.ok(chatNewCard.includes('bot-ctx-ring'))
    assert.ok(chatNewCard.includes('data-ctx-ring="bot-chat-new"'))
    assert.ok(chatNewCard.includes('ctx-tone-green'))
    assert.ok(chatNewCard.includes('pa-ctx-readout'))
    assert.ok(chatNewCard.includes('ctx 18,0k / 200k'))
    assert.equal(chatNewCard.includes('cache-hit-pill'), false)
    assert.equal(chatNewCard.includes('bot-tokens'), false)
    assert.equal(chatNewCard.includes('↑ '), false)

    // 3) Home como único chat/mais recente: Home · N rodadas; ocioso recolhe, ativo expande.
    const homeOnly = sliceCard(html, 'bot-home-only')
    const agNewCard = sliceCard(html, 'bot-ag-chat-new')
    assert.ok(homeOnly.includes('bot-ctx-ring'))
    assert.ok(homeOnly.includes('data-ctx-ring="bot-home-only"'))
    assert.ok(homeOnly.includes('ctx 22,0k / 200k'))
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
    assert.ok(homeActive.includes('data-bot-chart-toggle="bot-home-active"'))
    assert.ok(homeActive.includes('aria-expanded="true"'))
    assert.ok(homeActive.includes('▾ Ocultar gráfico'))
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
    assert.ok(toggled.includes('▾ Ocultar gráfico'))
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
    assert.ok(toggled.includes('▾ Ocultar gráfico'))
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
    const ctxColStart = homeOnly.indexOf('<div class="pa-ctx-col')
    assert.ok(metaRowStart > 0 && ctxColStart > metaRowStart)
    const headPart = homeOnly.slice(0, metaRowStart)
    const metaRowPart = homeOnly.slice(metaRowStart, ctxColStart)
    const ctxColPart = homeOnly.slice(ctxColStart)
    assert.ok(headPart.includes('<div class="bot-head pa-row-main">'))
    assert.ok(ctxColPart.includes('bot-ctx-ring'))
    assert.ok(ctxColPart.includes('pa-ctx-readout'))
    assert.ok(ctxColPart.includes('class="bot-meta-text bot-linked"'))
    assert.ok(ctxColPart.includes('>GitHub<'))
    assert.ok(metaRowPart.includes('miss-alert'))
    assert.ok(metaRowPart.includes('5× cache miss'))
    assert.equal(metaRowPart.includes('bot-ctx-ring'), false)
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
    assert.ok(homeOnly.includes('class="bot-role bot-desc pa-role"'))
    click({ toggleFocusMode: '1' })
    html = dom.root.innerHTML
    assert.equal(dom.storage.get(FOCUS_KEY), '1')
    const focusCard = sliceCard(html, 'bot-home-only')
    assert.equal(focusCard.includes('class="bot-role bot-desc'), false)
    assert.equal(focusCard.includes(`>${SOUL_FULL_ROLE}<`), false)
    assert.equal(focusCard.includes(SOUL_CLI_TRUNCATED_ROLE), false)
    assert.ok(
      focusCard.includes(`title="${SOUL_FULL_ROLE}"`),
      'Modo Foco deve usar o 1º parágrafo completo do SOUL.md no title do nome do bot, sem o corte do CLI'
    )
    click({ toggleFocusMode: '1' })
    html = dom.root.innerHTML
    const normalCard = sliceCard(html, 'bot-home-only')
    assert.ok(normalCard.includes('class="bot-role bot-desc pa-role"'))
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
  assert.ok(activeCard.includes('bot-ctx-ring'))
  assert.ok(activeCard.includes('ctx-tone-green'))
  assert.ok(activeCard.includes('data-ctx-tier="green"'))
  assert.ok(activeCard.includes('ctx 22,0k / 200k'))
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
  assert.ok(oneRound.includes('bot-ctx-ring'))
  assert.ok(oneRound.includes('ctx 12,0k / 200k'))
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
  assert.ok(noTokens.includes('bot-ctx-ring'))
  assert.ok(noTokens.includes('ctx 16,0k / 200k'))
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
  assert.ok(tokensOnly.includes('ctx-tone-neutral'))
  assert.ok(tokensOnly.includes('is-neutral'))
  assert.ok(tokensOnly.includes('is-empty'))
  assert.ok(tokensOnly.includes('data-ctx-has-data="0"'))
  assert.ok(tokensOnly.includes('ctx —'))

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
    assert.ok(modeNoTokens.includes('bot-ctx-ring'))
    assert.equal(modeNoTokens.includes('cache-hit-pill'), false)
    assert.equal(modeNoTokens.includes('bot-tokens'), false)
  }
  click({ toggleFocusMode: '1' })
}

function stage3TopSnapshot(): TelemetrySnapshot {
  const bots: BotNode[] = [
    makeBot({
      id: 'bot-top-local-work',
      name: 'Bot Top Trabalhando',
      liveState: 'working',
      hostId: 'local',
      hostKind: 'local',
      lastActivityAtMs: NOW - 10_000,
      lastActivityAt: brt(NOW - 10_000)
    }),
    makeBot({
      id: 'bot-top-local-review',
      name: 'Bot Top Revisão',
      liveState: 'reviewing',
      hostId: 'local',
      hostKind: 'local',
      lastActivityAtMs: NOW - 20_000,
      lastActivityAt: brt(NOW - 20_000)
    }),
    makeBot({
      id: 'bot-top-ssh-wait',
      name: 'Bot Top SSH',
      liveState: 'waiting',
      hostId: 'runtime:paired-env',
      hostKind: 'ssh',
      hostDetail: 'paired-env',
      lastActivityAtMs: NOW - 30_000,
      lastActivityAt: brt(NOW - 30_000)
    })
  ]
  const items: TaskFlowItem[] = [
    {
      number: 1,
      title: 'Pedido humano no topo',
      ownerBotId: 'bot-top-local-work',
      ownerBotName: 'Bot Top Trabalhando',
      currentStage: 'human-gate',
      nextStepLabel: 'Decidir pedido',
      status: 'needs-you',
      progressPct: 0,
      linkedDispatches: [],
      updatedAtMs: NOW,
      createdAtMs: NOW
    },
    {
      number: 2,
      title: 'Aguardando externo no topo',
      ownerBotId: 'bot-top-local-work',
      ownerBotName: 'Bot Top Trabalhando',
      currentStage: 'release',
      nextStepLabel: 'Aguardar CI',
      status: 'waiting',
      progressPct: 50,
      linkedDispatches: [],
      updatedAtMs: NOW,
      createdAtMs: NOW
    }
  ]
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots,
    sessionBots: {},
    items,
    edges: [],
    summary: {
      needsYou: 1,
      inProgress: 1,
      waiting: 1,
      activeWorkersLocal: 2,
      activeWorkersSsh: 1
    },
    warnings: [],
    systemMetrics: {
      atMs: NOW,
      worker: { rssBytes: 1024, cpuPercent: 0 },
      host: {
        totalMemBytes: 2048,
        freeMemBytes: 778,
        usedMemBytes: 1270,
        memoryUsagePercent: 62,
        cpuPercent: 13,
        cpuCount: 2
      }
    }
  }
}

function stage3BeltSnapshot(options: {
  planned: number
  active?: number
  revision?: number
}): TelemetrySnapshot {
  const items: TaskFlowItem[] = []
  for (let index = 1; index <= (options.active ?? 0); index += 1) {
    items.push({
      number: index,
      title: `Ativo ${index}`,
      ownerBotId: 'bot-belt',
      ownerBotName: 'Bot Esteira',
      currentStage: 'autor',
      nextStepLabel: 'Seguir fluxo',
      status: 'waiting',
      progressPct: 40,
      linkedDispatches: [],
      updatedAtMs: NOW - index * 1_000,
      createdAtMs: NOW - index * 1_000
    })
  }
  for (let index = 1; index <= options.planned; index += 1) {
    items.push({
      number: 100 + index,
      title: `Planejado ${index}`,
      ownerBotId: 'bot-belt',
      ownerBotName: 'Bot Esteira',
      currentStage: 'spec',
      nextStepLabel: 'Aguardando priorização',
      status: 'planned',
      progressPct: 0,
      linkedDispatches: [],
      updatedAtMs: NOW - index * 10_000,
      createdAtMs: NOW - index * 10_000
    })
  }
  return {
    generatedAtMs: NOW,
    revision: options.revision ?? 1,
    bots: [
      makeBot({
        id: 'bot-belt',
        name: 'Bot Esteira',
        liveState: 'idle',
        hostId: 'local',
        hostKind: 'local'
      })
    ],
    sessionBots: {},
    items,
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: options.active ?? 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function stage3RingSnapshot(): TelemetrySnapshot {
  const homeRef = {
    sessionId: 'chat-ring',
    title: 'Home',
    isHome: true,
    lastActivityAt: brt(NOW - 60_000),
    lastActivityAtMs: NOW - 60_000,
    hasLocalTelemetry: true
  }
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots: [
      makeBot({
        id: 'bot-ring',
        name: 'Bot Anel',
        liveState: 'idle',
        chatScopeLabel: 'Home',
        telemetryChat: homeRef,
        latestChat: homeRef,
        hasLocalTelemetry: true,
        chatTokens: tokens({ input: 4_000, output: 500, cacheRead: 9_500 }),
        chatRounds: rounds([40_000, 96_500], NOW - 60_000),
        modelContextLimit: 1_000_000,
        lastActivityAtMs: NOW - 60_000,
        lastActivityAt: brt(NOW - 60_000)
      })
    ],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

interface ParsedRingNode {
  getAttribute(name: string): string | null
  classList: { contains(token: string): boolean }
  querySelector(selector: string): ParsedRingNode | null
  textContent: string
}

function clickDom(
  dom: ReturnType<typeof createDom>,
  dataset: Record<string, string>
): void {
  const target = new MockElement({ dataset })
  if (dataset.botChartToggle) {
    const id = dataset.botChartToggle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const expanded = new RegExp(
      `data-bot-chart-toggle="${id}"[^>]*aria-expanded="true"`
    ).test(dom.root.innerHTML)
    target.setAttribute('aria-expanded', expanded ? 'true' : 'false')
  }
  dom.root.dispatch('click', { target })
}

async function mountPanelFrameFresh(tag: string): Promise<void> {
  const dir = import.meta.dirname
  const copyName = `.panel-frame-stage3-${tag}-${process.pid}-${Date.now()}.ts`
  const copyPath = resolve(dir, copyName)
  copyFileSync(resolve(dir, 'panel-frame.ts'), copyPath)
  try {
    await import(`./${copyName}`)
  } finally {
    rmSync(copyPath, { force: true })
  }
}

test('Estágio 3: topo slim em 2 faixas com HUD, fila, Estado, Motor e popover de sistema', async () => {
  const dom = createDom(stage3TopSnapshot())
  try {
    await mountPanelFrameFresh('top')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    assert.ok(html.includes('class="tac-bar pa-top-wrap"'))
    const row1Start = html.indexOf('<div class="tac-row tac-row-1 pa-top">')
    const row2Start = html.indexOf('<div class="tac-row tac-row-2 open pa-filterbar"')
    assert.ok(row1Start >= 0 && row2Start > row1Start)
    const row1 = html.slice(row1Start, row2Start)
    assert.ok(row1.includes('live-dot pa-live-dot'))
    assert.ok(row1.includes('>Team Flow<'))
    assert.ok(row1.includes('Local 2'))
    assert.ok(row1.includes('SSH 1'))
    assert.ok(row1.includes('RAM 62%'))
    assert.ok(row1.includes('CPU 13%'))
    assert.ok(row1.includes('data-toggle-sys="1"'))
    assert.ok(row1.includes('aria-controls="tac-sys-popover"'))
    assert.ok(row1.includes('data-refresh="1"'))
    assert.ok(row1.includes('>↻</button>'))
    assert.equal(row1.includes('data-toggle-filters'), false)
    assert.equal(html.includes('data-toggle-filters'), false)
    assert.equal(html.includes('⚙ Filtros'), false)
    assert.equal(html.includes('class="tac-chips"'), false)
    assert.equal(html.includes('filtersExpanded'), false)

    const row2Ends = [
      'data-dom-key="human-gate"',
      'data-dom-key="pipeline"',
      'data-dom-key="bots-section"'
    ]
      .map((marker) => html.indexOf(marker, row2Start))
      .filter((index) => index > row2Start)
    const row2 = html.slice(row2Start, Math.min(...row2Ends))
    assert.ok(row2.includes('pa-segs-queue tac-chip-group tac-chip-group-status'))
    assert.ok(row2.includes('class="pa-seg tac-chip needs has-count'))
    assert.ok(row2.includes('class="pa-seg tac-chip work has-count'))
    assert.ok(row2.includes('class="pa-seg tac-chip wait has-count'))
    assert.ok(row2.includes('>1 Você</button>'))
    assert.ok(row2.includes('>1 Ativo</button>'))
    assert.ok(row2.includes('>1 Espera</button>'))
    assert.ok(row2.includes('>Todos (3)</button>'))
    assert.ok(row2.includes('>Ativos (1)</button>'))
    assert.ok(row2.includes('>Revisão (1)</button>'))
    assert.ok(row2.includes('>Não ociosos (3)</button>'))
    assert.ok(row2.includes('>Bloq. (0)</button>'))
    assert.ok(row2.includes('data-filter="antigravity"'))
    assert.ok(row2.includes('assets/agent-icons/antigravity.png'))
    assert.ok(row2.includes('Antigravity</button>'))
    assert.ok(row2.includes('data-filter="opencode"'))
    assert.ok(row2.includes('assets/agent-icons/opencode.png'))
    assert.ok(row2.includes('OpenCode Go</button>'))

    clickDom(dom, { toggleSys: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('id="tac-sys-popover"'))
    clickDom(dom, { toggleSys: '1' })
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)
  } finally {
    dom.dispose()
  }
})

test('Estágio 3: esteira elástica — colapso, atalho Backlog, expandir/recolher e edge cases', async () => {
  const dom = createDom(stage3BeltSnapshot({ planned: 4 }))
  try {
    await mountPanelFrameFresh('belt')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    assert.ok(html.includes('class="panel-box table-pipe-box pa-belt"'))
    assert.ok(html.includes('data-belt-empty-collapsed="1"'))
    assert.ok(html.includes('class="pa-belt-empty-inline"'))
    assert.ok(html.includes('0 aberto(s) em Ativos · Sem itens no filtro atual.'))
    assert.ok(html.includes('data-belt-backlog-shortcut="1"'))
    assert.ok(html.includes('Abrir Backlog (4) →'))
    assert.ok(html.includes('data-toggle-empty-belt="1"'))
    assert.ok(html.includes('Expandir colunas'))
    assert.equal(html.includes('class="pipe-head"'), false)
    assert.equal(html.includes('class="table-pipe"'), false)

    clickDom(dom, { toggleEmptyBelt: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-empty-collapsed="0"'))
    assert.equal(html.includes('class="pa-belt-empty-inline"'), false)
    assert.ok(html.includes('class="pa-belt-manual-bar"'))
    assert.ok(html.includes('Recolher faixa vazia'))
    assert.ok(html.includes('class="pa-belt-body pa-belt-table"'))
    assert.ok(html.includes('class="table-pipe"'))
    assert.ok(html.includes('<div class="pipe-head" role="row">'))
    for (const column of ['Status', 'Item', 'Dono', 'Vínculo', 'Aberto há', 'Backlog']) {
      assert.ok(html.includes(`>${column}</span>`), `cabeçalho vazio deveria conter ${column}`)
    }

    clickDom(dom, { toggleEmptyBelt: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-empty-collapsed="1"'))
    assert.ok(html.includes('class="pa-belt-empty-inline"'))
    assert.equal(html.includes('class="pa-belt-manual-bar"'), false)

    clickDom(dom, { itemsTab: 'backlog', beltBacklogShortcut: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-tab="backlog"'))
    assert.ok(html.includes('data-belt-empty-collapsed="0"'))
    assert.equal(html.includes('class="pa-belt-empty-inline"'), false)
    assert.ok(html.includes('data-dom-key="backlog-panel"'))
    assert.ok(html.includes('Planejado 1'))
    assert.ok(html.includes('Planejado 4'))

    clickDom(dom, { itemsTab: 'active' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-empty-collapsed="1"'))
    assert.ok(html.includes('data-belt-backlog-shortcut="1"'))
    dom.emitSnapshot(stage3BeltSnapshot({ planned: 0, revision: 2 }))
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-empty-collapsed="1"'))
    assert.ok(html.includes('class="pa-belt-empty-inline"'))
    assert.ok(html.includes('0 aberto(s) em Ativos · Sem itens no filtro atual.'))
    assert.equal(html.includes('data-belt-backlog-shortcut'), false)
    assert.equal(html.includes('Abrir Backlog (0) →'), false)

    dom.emitSnapshot(stage3BeltSnapshot({ planned: 0, active: 1, revision: 3 }))
    html = dom.root.innerHTML
    assert.equal(html.includes('class="pa-belt-empty-inline"'), false)
    assert.ok(html.includes('data-belt-empty-collapsed="0"'))
    assert.ok(html.includes('class="table-pipe"'))
    assert.ok(html.includes('Ativo 1'))

    clickDom(dom, { pipeView: 'activity' })
    html = dom.root.innerHTML
    assert.equal(html.includes('class="pa-belt-empty-inline"'), false)
    assert.ok(html.includes('data-dom-key="activity-feed"'))
    assert.ok(html.includes('data-dom-key="activity-empty"'))
    assert.equal(html.includes('data-toggle-empty-belt'), false)

    clickDom(dom, { itemsTab: 'completed' })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-tab="completed"'))
    assert.equal(html.includes('class="pa-belt-empty-inline"'), false)
    for (const windowKey of ['24h', '7d', '30d', 'all']) {
      assert.ok(html.includes(`data-history-window="${windowKey}"`), `Finalizados deveria manter ${windowKey}`)
    }
    assert.equal(html.includes('data-toggle-empty-belt'), false)
  } finally {
    dom.dispose()
  }
})

test('Estágio 3: anel radial SVG atualiza in-place via patchTelemetryDom sem fechar o gráfico', async () => {
  const snapshot = stage3RingSnapshot()
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('ring')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    assert.ok(html.includes('data-ctx-ring="bot-ring"'))
    assert.ok(html.includes('ctx-tone-green'))
    assert.ok(html.includes('stroke-dasharray="10.9 113.1"'))
    assert.ok(html.includes('>9,7%</span>'))
    assert.ok(html.includes('ctx 96,5k / 1M'))

    clickDom(dom, { botChartToggle: 'bot-ring' })
    html = dom.root.innerHTML
    assert.ok(html.includes('class="bot-chart-block"'))
    assert.ok(html.includes('data-bot-chart-toggle="bot-ring" aria-expanded="true"'))
    assert.ok(html.includes('bot-chart-telemetry'))
    assert.ok(html.includes('bots-legend bots-legend-inline'))
    assert.ok(html.includes('bot-chart-area'))
    const htmlWithOpenChart = html

    const ringsBefore = dom.root.querySelectorAll('[data-ctx-ring]') as unknown as ParsedRingNode[]
    const readoutsBefore = dom.root.querySelectorAll('[data-ctx-readout]') as unknown as ParsedRingNode[]
    assert.equal(ringsBefore.length, 1)
    assert.equal(readoutsBefore.length, 1)
    const ringBefore = ringsBefore[0]
    const readoutBefore = readoutsBefore[0]
    const progressBefore = ringBefore.querySelector('.bot-ctx-ring-progress')
    const valBefore = ringBefore.querySelector('.bot-ctx-ring-val')
    assert.ok(progressBefore && valBefore)
    assert.equal(progressBefore!.getAttribute('stroke-dasharray'), '10.9 113.1')
    assert.equal(ringBefore.getAttribute('data-ctx-tier'), 'green')
    assert.equal(ringBefore.getAttribute('data-ctx-has-data'), '1')
    assert.equal(ringBefore.classList.contains('ctx-tone-green'), true)
    assert.equal(valBefore!.textContent, '9,7%')
    assert.equal(readoutBefore.textContent, 'ctx 96,5k / 1M')

    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    const nextBot = next.bots.find((bot) => bot.id === 'bot-ring')
    assert.ok(nextBot && nextBot.chatRounds)
    nextBot.chatRounds = rounds([96_500, 750_000], NOW - 30_000)
    dom.emitSnapshot(next)

    const ringsAfter = dom.root.querySelectorAll('[data-ctx-ring]') as unknown as ParsedRingNode[]
    const readoutsAfter = dom.root.querySelectorAll('[data-ctx-readout]') as unknown as ParsedRingNode[]
    assert.equal(ringsAfter.length, 1)
    assert.equal(readoutsAfter.length, 1)
    const ringAfter = ringsAfter[0]
    const readoutAfter = readoutsAfter[0]
    assert.equal(ringAfter, ringBefore, 'anel deveria ser atualizado in-place, sem recriar o nó')
    assert.equal(readoutAfter, readoutBefore, 'leitura lateral deveria ser atualizada in-place')
    const progressAfter = ringAfter.querySelector('.bot-ctx-ring-progress')
    const valAfter = ringAfter.querySelector('.bot-ctx-ring-val')
    assert.equal(progressAfter, progressBefore)
    assert.equal(valAfter, valBefore)
    assert.equal(ringAfter.getAttribute('data-ctx-tier'), 'orange')
    assert.equal(ringAfter.getAttribute('data-ctx-has-data'), '1')
    assert.equal(ringAfter.classList.contains('ctx-tone-orange'), true)
    assert.equal(ringAfter.classList.contains('ctx-tone-green'), false)
    assert.equal(progressAfter!.getAttribute('stroke-dasharray'), '84.8 113.1')
    assert.equal(progressAfter!.getAttribute('stroke-dasharray')!.includes('NaN'), false)
    assert.equal(valAfter!.textContent, '75%')
    assert.equal(readoutAfter.textContent, 'ctx 750,0k / 1M')
    assert.ok((ringAfter.getAttribute('title') ?? '').includes('750,0k / 1M · 75%'))
    assert.ok((readoutAfter.getAttribute('title') ?? '').includes('750,0k / 1M · 75%'))

    assert.equal(dom.root.innerHTML, htmlWithOpenChart)
    assert.ok(dom.root.innerHTML.includes('data-bot-chart-toggle="bot-ring" aria-expanded="true"'))
    assert.ok(dom.root.innerHTML.includes('class="bot-chart-block"'))
    assert.ok(dom.root.innerHTML.includes('class="bot-chart-area"'))
  } finally {
    dom.dispose()
  }
})

test('Estágio 3: legenda fica dentro do dropdown Gráfico, ausente no cabeçalho e no card recolhido', async () => {
  const dom = createDom(stage3RingSnapshot())
  try {
    await mountPanelFrameFresh('legend')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    const headStart = html.indexOf('<div class="section-head bots-head pa-sec-head">')
    const gridStart = html.indexOf('data-dom-key="bots-grid"')
    assert.ok(headStart >= 0 && gridStart > headStart)
    const head = html.slice(headStart, gridStart)
    assert.equal(head.includes('bots-legend'), false)
    assert.equal(head.includes('cache (reaproveitado)'), false)
    assert.equal(head.includes('>novo<'), false)
    assert.equal(head.includes('cache miss'), false)

    const cardBefore = sliceCard(html, 'bot-ring')
    assert.equal(cardBefore.includes('bots-legend'), false)
    assert.equal(cardBefore.includes('bot-chart-telemetry'), false)
    assert.equal(cardBefore.includes('cache (reaproveitado)'), false)
    assert.equal(cardBefore.includes('cache-hit-pill'), false)
    assert.equal(cardBefore.includes('bot-tokens'), false)
    assert.equal(cardBefore.includes('bot-chart-area'), false)

    clickDom(dom, { botChartToggle: 'bot-ring' })
    html = dom.root.innerHTML
    const cardAfter = sliceCard(html, 'bot-ring')
    assert.ok(cardAfter.includes('class="bot-chart-block"'))
    assert.ok(cardAfter.includes('bot-chart-telemetry'))
    assert.ok(cardAfter.includes('bots-legend bots-legend-inline'))
    assert.ok(cardAfter.includes('cache (reaproveitado)'))
    assert.ok(cardAfter.includes('>novo<'))
    assert.ok(cardAfter.includes('cache miss'))
    assert.ok(cardAfter.includes('cache hit'))
    assert.ok(cardAfter.includes('↑ ') && cardAfter.includes('↻ ') && cardAfter.includes('↓ '))
    const blockStart = cardAfter.indexOf('class="bot-chart-block')
    const blockEnd = cardAfter.indexOf('class="bot-chart-foot', blockStart)
    const panel = cardAfter.slice(blockStart, blockEnd)
    assert.ok(panel.includes('bot-chart-telemetry'))
    assert.ok(panel.includes('cache-hit-pill'))
    assert.ok(panel.includes('bots-legend bots-legend-inline'))
    assert.ok(panel.includes('cache (reaproveitado)') && panel.includes('>novo<') && panel.includes('cache miss'))
    assert.ok(panel.indexOf('bot-chart-telemetry') < panel.indexOf('bots-legend-inline'))
    assert.ok(panel.indexOf('bots-legend-inline') < panel.indexOf('bot-chart-area'))

    const headAfter = html.slice(
      html.indexOf('<div class="section-head bots-head pa-sec-head">'),
      html.indexOf('data-dom-key="bots-grid"')
    )
    assert.equal(headAfter.includes('bots-legend'), false)
    assert.equal(headAfter.includes('cache (reaproveitado)'), false)
  } finally {
    dom.dispose()
  }
})
