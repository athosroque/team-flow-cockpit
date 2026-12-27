import { assert, test } from 'orca/testing'
import { copyFileSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { deterministicMascotFor } from './data/bot-registry'
import { translateUiTextToEnglish } from './data/i18n'
import { formatBrasiliaDateTime } from './data/view-helpers'
import type {
  BotNode,
  RecentNonHomeChat,
  SessionTaskChecklist,
  TaskChecklistStepStatus,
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
  innerHTML = ''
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
  stateSlots: ParsedElement[]
  missSlots: ParsedElement[]
  recentSlots: ParsedElement[]
  chartSlots: ParsedElement[]
  footSlots: ParsedElement[]
  taskChecklistSlots: ParsedElement[]
}

function parseDivSlots(html: string, attribute: string): ParsedElement[] {
  const slots: ParsedElement[] = []
  const openRe = new RegExp(`<div\\b([^>]*\\b${attribute}="[^"]*"[^>]*)>`, 'g')
  let match: RegExpExecArray | null
  while ((match = openRe.exec(html))) {
    const contentStart = openRe.lastIndex
    let depth = 1
    let cursor = contentStart
    while (cursor < html.length && depth > 0) {
      const nextOpen = html.indexOf('<div', cursor)
      const nextClose = html.indexOf('</div>', cursor)
      if (nextClose < 0) break
      if (nextOpen >= 0 && nextOpen < nextClose) {
        depth += 1
        cursor = nextOpen + 4
      } else {
        depth -= 1
        cursor = nextClose + 6
      }
    }
    const contentEnd = depth === 0 ? cursor - 6 : html.length
    const el = new ParsedElement('div', attributeMapOf(match[1]), '')
    el.innerHTML = html.slice(contentStart, contentEnd)
    slots.push(el)
    openRe.lastIndex = depth === 0 ? contentEnd + 6 : html.length
  }
  return slots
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
    sysChip: chip ? new ParsedElement('button', attributeMapOf(chip[1])) : null,
    stateSlots: parseDivSlots(html, 'data-bot-state-slot'),
    missSlots: parseDivSlots(html, 'data-bot-miss-slot'),
    recentSlots: parseDivSlots(html, 'data-recent-chat-slot'),
    chartSlots: parseDivSlots(html, 'data-bot-chart-slot'),
    footSlots: parseDivSlots(html, 'data-bot-row-foot'),
    taskChecklistSlots: parseDivSlots(html, 'data-task-checklist-slot')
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
    const firstSlot =
      selector === '[data-bot-state-slot]'
        ? parsed.stateSlots[0]
        : selector === '[data-bot-miss-slot]'
          ? parsed.missSlots[0]
          : selector === '[data-recent-chat-slot]'
            ? parsed.recentSlots[0]
            : selector === '[data-bot-chart-slot]'
              ? parsed.chartSlots[0]
              : selector === '[data-bot-row-foot]'
                ? parsed.footSlots[0]
                : selector === '[data-task-checklist-slot]'
                  ? parsed.taskChecklistSlots[0]
                  : undefined
    return (firstSlot as unknown as MockElement) ?? null
  }

  querySelectorAll(selector: string): MockElement[] {
    const parsed = this.parsedNodes()
    if (selector === '[data-ctx-ring]') return parsed.rings as unknown as MockElement[]
    if (selector === '[data-ctx-readout]') return parsed.readouts as unknown as MockElement[]
    if (selector === '[data-bot-state-slot]') return parsed.stateSlots as unknown as MockElement[]
    if (selector === '[data-bot-miss-slot]') return parsed.missSlots as unknown as MockElement[]
    if (selector === '[data-recent-chat-slot]') return parsed.recentSlots as unknown as MockElement[]
    if (selector === '[data-bot-chart-slot]') return parsed.chartSlots as unknown as MockElement[]
    if (selector === '[data-bot-row-foot]') return parsed.footSlots as unknown as MockElement[]
    if (selector === '[data-task-checklist-slot]') return parsed.taskChecklistSlots as unknown as MockElement[]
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
  const homeActiveSession: WorkerExecution = {
    dispatchId: 'session:bot-home-active:home',
    taskId: '',
    parentBotId: 'bot-home-active',
    parentBotName: 'Bot Ativo',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: 'ws-home-active',
    workspaceLabel: 'home-active',
    state: 'working',
    startedAtMs: NOW - 30_000,
    stateStartedAtMs: NOW - 30_000,
    lastOutputAtMs: NOW - 5_000,
    kind: 'session',
    chatId: 'chat-home',
    homeChat: true,
    title: 'Home'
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
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: homeRef,
      latestChat: chatNewRef,
      recentNonHomeChat: {
        sessionId: 'chat-new',
        chatId: 'chat-new',
        title: 'Nova sessão',
        workspaceId: 'ws-nova-sessao',
        hostId: 'local',
        contextTokens: 18_000,
        contextLimit: 200_000,
        contextPct: 9,
        roundsCount: 3,
        tokens: tokens({ input: 1_200, output: 340, cacheRead: 5_000 }),
        activityAtMs: NOW - 2 * 60_000,
        activityAt: brt(NOW - 2 * 60_000),
        isActive: true,
        status: 'active',
        modelLabel: 'OpenCode Go · deepseek-v4.1-flash'
      },
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: {
        rounds: [],
        total: 0,
        medianContext: 0,
        peakContext: 0,
        peakRound: 0,
        lastContext: 0,
        missCount: 0,
        clean: true,
        contextBoundary: true,
        clearedAtMs: NOW - 3_600_000
      },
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
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: homeRef,
      latestChat: agChatNewRef,
      recentNonHomeChat: {
        sessionId: 'chat-ag-new',
        chatId: 'chat-ag-new',
        title: 'Nova sessão AG',
        hostId: 'local',
        contextTokens: 32_000,
        roundsCount: 2,
        tokens: tokens({ input: 4_000, output: 500, cacheRead: 2_000 }),
        activityAtMs: NOW - 5 * 60_000,
        activityAt: brt(NOW - 5 * 60_000),
        isActive: true,
        status: 'active',
        modelLabel: 'Antigravity · gemini-4-neon'
      },
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: {
        rounds: [],
        total: 0,
        medianContext: 0,
        peakContext: 0,
        peakRound: 0,
        lastContext: 0,
        missCount: 0,
        clean: true
      },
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
      activeWorkers: [homeActiveSession],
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
  drawer: MockElement
  emitSnapshot: (next: TelemetrySnapshot) => void
  setVisibility: (state: 'hidden' | 'visible', fire?: boolean) => void
  emitPageHide: () => void
  storage: Map<string, string>
  requests: Array<{ name: string; input: unknown }>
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
  const windowListeners = new Map<string, MockListener[]>()
  const addListener = (map: Map<string, MockListener[]>) => (type: string, listener: MockListener) => {
    const list = map.get(type) ?? []
    list.push(listener)
    map.set(type, list)
  }
  const documentMock = {
    hidden: true,
    visibilityState: 'hidden' as 'hidden' | 'visible',
    activeElement: null,
    body: new MockElement(),
    documentElement: { style: { setProperty: () => undefined } },
    getElementById: (id: string) => elements.get(id) ?? null,
    addEventListener: addListener(documentListeners),
    removeEventListener: () => undefined,
    createElement: () => new MockElement(),
    getSelection: () => null,
    execCommand: () => false
  }
  const windowMock = {
    location: { search: '' },
    addEventListener: addListener(windowListeners),
    removeEventListener: () => undefined
  }
  const pluginListeners = new Map<string, MockListener[]>()
  const requests: Array<{ name: string; input: unknown }> = []
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name?: string, input?: unknown) => {
        requests.push({ name: name ?? '', input })
        if (name === 'action:items-history') {
          return { ok: true, items: [], fetchedAtMs: Date.now(), cached: false }
        }
        if (name === 'action:open-bot' || name === 'action:open-workspace') return { ok: true }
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
    drawer,
    storage,
    requests,
    emitSnapshot: (next: TelemetrySnapshot) => {
      for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
    },
    setVisibility: (state: 'hidden' | 'visible', fire = true) => {
      documentMock.visibilityState = state
      documentMock.hidden = state === 'hidden'
      if (!fire) return
      for (const listener of [...(documentListeners.get('visibilitychange') ?? [])]) listener({})
    },
    emitPageHide: () => {
      for (const listener of [...(windowListeners.get('pagehide') ?? [])]) listener({})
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

    // 1) Home limpa (pós-/clear e virgem) + --chat new separado (OpenCode e Antigravity):
    // anel 0% + ctx 0 sem texto Home limpa, ícone verde ou tooltip pós-/clear; secundário discreto com título real e contexto/rodadas, sem fallback.
    assert.ok(sliceCard(html, 'bot-chat-new').includes('▸ Home (ociosa) · 0% · 0 / 200k'))
    assert.equal(sliceCard(html, 'bot-chat-new').includes('bot-ctx-ring'), false)
    click({ botHomeCollapseToggle: 'bot-chat-new' })
    html = dom.root.innerHTML
    const chatNewCard = sliceCard(html, 'bot-chat-new')
    assert.ok(chatNewCard.includes('bot-ctx-ring'))
    assert.ok(chatNewCard.includes('data-ctx-ring="bot-chat-new"'))
    assert.ok(chatNewCard.includes('ctx-tone-green'))
    assert.ok(chatNewCard.includes('data-ctx-clean="1"'))
    assert.ok(chatNewCard.includes('>0%</span>'))
    assert.ok(chatNewCard.includes('ctx 0 / 200k'))
    assert.equal(chatNewCard.includes('Home limpa'), false)
    assert.equal(chatNewCard.includes('Clean Home'), false)
    assert.equal(chatNewCard.includes('bot-chart-clean-state'), false)
    assert.equal(chatNewCard.includes('bot-clean-home'), false)
    assert.equal(chatNewCard.includes('bot-chart-scope'), false)
    assert.ok(chatNewCard.includes('data-bot-row-foot="bot-chat-new"></div>'))
    assert.equal(chatNewCard.includes('pós-/clear'), false)
    assert.equal(chatNewCard.includes('Último chat'), false)
    assert.equal(chatNewCard.includes('cache-hit-pill'), false)
    assert.equal(chatNewCard.includes('bot-tokens'), false)
    assert.equal(chatNewCard.includes('cache miss'), false)
    assert.equal(chatNewCard.includes('↑ '), false)
    assert.equal(chatNewCard.includes('bot-chart-area'), false)
    assert.equal(chatNewCard.includes('bot-chart-block'), false)
    assert.ok(chatNewCard.includes('data-recent-chat-slot="bot-chat-new"></div>'))
    // Item 160: chat encerrado recolhe em 1 linha `▸ Recente:` e expande mantendo o link real.
    assert.ok(chatNewCard.includes('▸ Recente: Nova sessão · Há 2m'))
    assert.equal(chatNewCard.includes('bot-secondary-chat-row'), false)
    click({ botRecentCollapseToggle: 'bot-chat-new' })
    html = dom.root.innerHTML
    const chatNewExpanded = sliceCard(html, 'bot-chat-new')
    assert.ok(chatNewExpanded.includes('▾ Recente: Nova sessão · Há 2m'))
    assert.ok(chatNewExpanded.includes('bot-recent-collapse-body'))
    assert.ok(chatNewExpanded.includes('bot-secondary-chat-row'))
    assert.equal(chatNewExpanded.includes('Chat ativo'), false)
    assert.ok(chatNewExpanded.includes('data-open-bot="bot-chat-new"'))
    assert.ok(chatNewExpanded.includes('data-chat-id="chat-new"'))
    assert.ok(chatNewExpanded.includes('data-host-id="local"'))
    assert.ok(chatNewExpanded.includes('Nova sessão'))
    assert.ok(chatNewExpanded.includes('ctx 9% · 3r'))
    assert.ok(chatNewExpanded.includes('· há 2m'))
    assert.ok(chatNewExpanded.includes('bot-secondary-chat-tag'))
    assert.equal(chatNewExpanded.includes('○ '), false)
    assert.ok(chatNewExpanded.includes('pa-ctx-readout'))
    assert.ok(chatNewExpanded.includes('↗'))
    click({ botRecentCollapseToggle: 'bot-chat-new' })
    html = dom.root.innerHTML
    assert.ok(sliceCard(html, 'bot-ag-chat-new').includes('▸ Home (ociosa) · 0% · 0 / 1,05M'))
    click({ botHomeCollapseToggle: 'bot-ag-chat-new' })
    html = dom.root.innerHTML
    const agChatNewCard = sliceCard(html, 'bot-ag-chat-new')
    assert.ok(agChatNewCard.includes('data-ctx-ring="bot-ag-chat-new"'))
    assert.ok(agChatNewCard.includes('ctx-tone-green'))
    assert.ok(agChatNewCard.includes('data-ctx-clean="1"'))
    assert.ok(agChatNewCard.includes('ctx 0 / 1,05M'))
    assert.equal(agChatNewCard.includes('Home limpa'), false)
    assert.equal(agChatNewCard.includes('bot-clean-home'), false)
    assert.equal(agChatNewCard.includes('pós-/clear'), false)
    assert.equal(agChatNewCard.includes('Último chat'), false)
    assert.equal(agChatNewCard.includes('cache-hit-pill'), false)
    assert.equal(agChatNewCard.includes('bot-tokens'), false)
    assert.equal(agChatNewCard.includes('↑ '), false)
    assert.ok(agChatNewCard.includes('data-recent-chat-slot="bot-ag-chat-new"></div>'))
    assert.ok(agChatNewCard.includes('▸ Recente: Nova sessão AG · Há 5m'))
    assert.equal(agChatNewCard.includes('Nova sessão AG</span>'), false)
    click({ botRecentCollapseToggle: 'bot-ag-chat-new' })
    html = dom.root.innerHTML
    const agChatNewExpanded = sliceCard(html, 'bot-ag-chat-new')
    assert.ok(agChatNewExpanded.includes('Nova sessão AG'))
    assert.ok(agChatNewExpanded.includes('ctx 32,0k · 2r'))
    assert.ok(agChatNewExpanded.includes('· há 5m'))
    assert.ok(agChatNewExpanded.includes('bot-secondary-chat-row'))
    click({ botRecentCollapseToggle: 'bot-ag-chat-new' })
    click({ botHomeCollapseToggle: 'bot-home-only' })
    html = dom.root.innerHTML

    // 3) Home como único chat/mais recente: Home · N rodadas; todos os gráficos nascem recolhidos.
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
    let homeActive = sliceCard(html, 'bot-home-active')
    assert.ok(homeActive.includes('Home · 2 rodadas'))
    assert.equal(homeActive.includes('bot-chart-area'), false)
    assert.ok(homeActive.includes('data-bot-chart-toggle="bot-home-active"'))
    assert.ok(homeActive.includes('aria-expanded="false"'))
    assert.ok(homeActive.includes('▸ Gráfico'))
    click({ botChartToggle: 'bot-home-active' })
    html = dom.root.innerHTML
    homeActive = sliceCard(html, 'bot-home-active')
    assert.ok(homeActive.includes('bot-chart-area'))
    assert.ok(homeActive.includes('data-bot-chart-toggle="bot-home-active"'))
    assert.ok(homeActive.includes('aria-expanded="true"'))
    assert.ok(homeActive.includes('▾ Ocultar gráfico'))
    // Item 160: Home ativa exige sessão Home real em execução; cabeçalho combina pílula + estado executando.
    assert.ok(homeActive.includes('● Home ativa'))
    assert.ok(homeActive.includes('bot-home-live'))
    assert.ok(homeActive.includes('● Executando'))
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

    // 4) Bot local não exibe badge Local, GitHub nem Home ↗ no topo direito; SSH preserva host.
    assert.equal(homeOnly.includes('host-meta local'), false)
    assert.equal(homeOnly.includes('>🖥 Local<'), false)
    assert.equal(homeOnly.includes('bot-linked'), false)
    assert.equal(homeOnly.includes('GitHub'), false)
    assert.equal(homeOnly.includes('Home ↗'), false)
    assert.equal(homeOnly.includes('mini-btn bot-home'), false)
    const metaRowStart = homeOnly.indexOf('<div class="bot-chips bot-meta-row">')
    const collapseStart = homeOnly.indexOf('<div class="bot-home-collapse"')
    assert.ok(metaRowStart > 0 && collapseStart > metaRowStart)
    const headPart = homeOnly.slice(0, metaRowStart)
    const metaRowPart = homeOnly.slice(metaRowStart, collapseStart)
    const collapsePart = homeOnly.slice(collapseStart)
    assert.ok(headPart.includes('<div class="bot-head pa-row-main">'))
    assert.ok(headPart.includes('class="bot-name pa-name bot-home-name"'))
    assert.ok(headPart.includes('data-open-bot="bot-home-only"'))
    assert.ok(headPart.includes('title="Abrir Home de Bot Home"'))
    assert.ok(headPart.includes('aria-label="Abrir Home de Bot Home"'))
    assert.ok(collapsePart.includes('bot-ctx-ring'))
    assert.ok(collapsePart.includes('pa-ctx-readout'))
    assert.ok(collapsePart.includes('bot-home-collapse-miss'))
    assert.ok(collapsePart.includes('5× cache miss'))
    assert.equal(metaRowPart.includes('bot-ctx-ring'), false)
    assert.equal(metaRowPart.includes('miss-alert'), false)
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
    assert.ok(activeWorkerCard.includes('⚡ 1 worker ativo'))
    assert.equal(activeWorkerCard.includes('ativo agora'), false)
    assert.equal(activeWorkerCard.includes('bot-scope-count'), false)
    assert.equal(activeWorkerCard.includes('inativa'), false)

    dom.emitSnapshot(item141EdgeSnapshot())
    assertItem141EdgeCases(dom)

    // Item 150: nome do bot abre a Home em card normal e compacto, sem efeito colateral no card.
    const item150Snapshot = stage2Snapshot()
    item150Snapshot.revision += 10
    item150Snapshot.items = [
      {
        number: 1501,
        title: 'Item 150 A',
        ownerBotId: 'bot-home-only',
        ownerBotName: 'Bot Home',
        currentStage: 'autor',
        nextStepLabel: 'Seguir fluxo',
        status: 'waiting',
        progressPct: 40,
        linkedDispatches: [],
        updatedAtMs: NOW - 2_000,
        createdAtMs: NOW - 2_000
      },
      {
        number: 1502,
        title: 'Item 150 B',
        ownerBotId: 'bot-home-only',
        ownerBotName: 'Bot Home',
        currentStage: 'autor',
        nextStepLabel: 'Seguir fluxo',
        status: 'waiting',
        progressPct: 20,
        linkedDispatches: [],
        updatedAtMs: NOW - 1_000,
        createdAtMs: NOW - 1_000
      }
    ]
    item150Snapshot.bots = [
      ...item150Snapshot.bots,
      makeBot({
        id: 'bot-item150-compact',
        name: 'Bot Compacto',
        liveState: 'idle',
        linked: ['GitHub'],
        chatScopeLabel: 'Home',
        hasLocalTelemetry: true,
        chatTelemetryAvailable: true,
        chatRounds: {
          rounds: [],
          total: 0,
          medianContext: 0,
          peakContext: 0,
          peakRound: 0,
          lastContext: 0,
          missCount: 0,
          clean: true
        },
        modelContextLimit: 200_000,
        lastActivityAtMs: NOW - 60_000,
        lastActivityAt: brt(NOW - 60_000)
      })
    ]
    dom.emitSnapshot(item150Snapshot)
    html = dom.root.innerHTML

    const headerCard = sliceCard(html, 'bot-home-only')
    assert.ok(headerCard.includes('2 itens'))
    assert.ok(headerCard.includes('bot-items'))
    assert.ok(headerCard.includes('bot-recency'))
    assert.match(headerCard, /Home · há \d+m \(inativa\)/)
    assert.ok(headerCard.includes('data-ctx-ring="bot-home-only"'))
    const headerNameMatch =
      /<button type="button" class="bot-name pa-name bot-home-name"[^>]*data-open-bot="bot-home-only"[^>]*>Bot Home<\/button>/.exec(
        headerCard
      )
    assert.ok(headerNameMatch, 'nome do bot deve ser botão clicável para a Home')
    assert.ok(headerNameMatch[0].includes('title="Abrir Home de Bot Home"'))
    assert.ok(headerNameMatch[0].includes('aria-label="Abrir Home de Bot Home"'))
    assert.equal(headerNameMatch[0].includes('data-select-bot'), false)
    const headerNameAttrs = attributeMapOf(headerNameMatch[0])
    const headerNameDataset: Record<string, string> = {
      openBot: headerNameAttrs.get('data-open-bot') ?? '',
      botName: headerNameAttrs.get('data-bot-name') ?? '',
      botFolder: headerNameAttrs.get('data-bot-folder') ?? ''
    }
    if (headerNameAttrs.get('data-chat-id')) headerNameDataset.chatId = headerNameAttrs.get('data-chat-id') ?? ''
    if (headerNameAttrs.get('data-host-id')) headerNameDataset.hostId = headerNameAttrs.get('data-host-id') ?? ''
    const beforeHeaderClick = dom.requests.length
    const htmlBeforeHeaderClick = html
    click(headerNameDataset)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const headerOpenRequest = dom.requests.slice(beforeHeaderClick).find((entry) => entry.name === 'action:open-bot')
    assert.ok(headerOpenRequest, 'clique no nome deve disparar action:open-bot')
    assert.deepEqual(headerOpenRequest.input, {
      botId: 'bot-home-only',
      botName: 'Bot Home',
      folder: 'bot-home-only',
      chatId: headerNameAttrs.get('data-chat-id') ?? null,
      hostId: headerNameAttrs.get('data-host-id') ?? null
    })
    assert.equal(dom.root.innerHTML, htmlBeforeHeaderClick)
    assert.equal(sliceCard(dom.root.innerHTML, 'bot-home-only').includes('filtro ativo'), false)

    const compactCard = sliceCard(html, 'bot-item150-compact')
    assert.ok(compactCard.includes('data-idle-compact="1"'))
    assert.ok(compactCard.includes('data-toggle-idle-bot="bot-item150-compact"'))
    assert.ok(compactCard.includes('class="bot-compact-toggle"'))
    assert.ok(compactCard.includes('class="bot-name pa-name bot-home-name"'))
    assert.equal(compactCard.includes('GitHub'), false)
    assert.equal(compactCard.includes('bot-linked'), false)
    assert.equal(compactCard.includes('Home ↗'), false)
    assert.equal(compactCard.includes('mini-btn bot-home'), false)
    const compactNameMatch =
      /<button type="button" class="bot-name pa-name bot-home-name"[^>]*data-open-bot="bot-item150-compact"[^>]*>Bot Compacto<\/button>/.exec(
        compactCard
      )
    assert.ok(compactNameMatch, 'nome no card compacto deve abrir a Home')
    assert.ok(compactNameMatch[0].includes('title="Abrir Home de Bot Compacto"'))
    assert.ok(compactNameMatch[0].includes('aria-label="Abrir Home de Bot Compacto"'))
    assert.equal(compactNameMatch[0].includes('data-select-bot'), false)
    const compactNameAttrs = attributeMapOf(compactNameMatch[0])
    const compactNameDataset: Record<string, string> = {
      openBot: compactNameAttrs.get('data-open-bot') ?? '',
      botName: compactNameAttrs.get('data-bot-name') ?? '',
      botFolder: compactNameAttrs.get('data-bot-folder') ?? ''
    }
    if (compactNameAttrs.get('data-chat-id')) compactNameDataset.chatId = compactNameAttrs.get('data-chat-id') ?? ''
    if (compactNameAttrs.get('data-host-id')) compactNameDataset.hostId = compactNameAttrs.get('data-host-id') ?? ''
    const beforeCompactClick = dom.requests.length
    click(compactNameDataset)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const compactOpenRequest = dom.requests.slice(beforeCompactClick).find((entry) => entry.name === 'action:open-bot')
    assert.ok(compactOpenRequest, 'clique no nome do card compacto deve disparar action:open-bot')
    assert.deepEqual(compactOpenRequest.input, {
      botId: 'bot-item150-compact',
      botName: 'Bot Compacto',
      folder: 'bot-item150-compact',
      chatId: compactNameAttrs.get('data-chat-id') ?? null,
      hostId: compactNameAttrs.get('data-host-id') ?? null
    })
    assert.ok(
      sliceCard(dom.root.innerHTML, 'bot-item150-compact').includes('data-idle-compact="1"'),
      'clique no nome do card compacto não deve expandir o card'
    )

    const chatNewCollapsed = sliceCard(html, 'bot-chat-new')
    assert.ok(chatNewCollapsed.includes('▸ Recente: Nova sessão · Há 2m'))
    click({ botRecentCollapseToggle: 'bot-chat-new' })
    const chatNewAfter = sliceCard(dom.root.innerHTML, 'bot-chat-new')
    assert.equal(chatNewAfter.includes('bot-clean-home'), false)
    assert.equal(chatNewAfter.includes('Home limpa'), false)
    assert.equal(chatNewAfter.includes('pós-/clear'), false)
    assert.ok(chatNewAfter.includes('bot-ctx-ring'))
    assert.ok(chatNewAfter.includes('bot-secondary-chat-row'))
    assert.ok(chatNewAfter.includes('data-open-recent-chat="chat-new"'))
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
  assert.ok(sliceCard(html, 'bot-edge-active').includes('▸ Home (ociosa) · 11% · 22,0k / 200k · 2 rodadas'))
  assert.equal(sliceCard(html, 'bot-edge-active').includes('bot-ctx-ring'), false)
  assert.ok(sliceCard(html, 'bot-edge-one-round').includes('▸ Home (ociosa) · 6,0% · 12,0k / 200k · 1 rodada'))

  click({ botHomeCollapseToggle: 'bot-edge-active' })
  click({ botChartToggle: 'bot-edge-active' })
  html = dom.root.innerHTML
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

  click({ botHomeCollapseToggle: 'bot-edge-one-round' })
  html = dom.root.innerHTML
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

  click({ botHomeCollapseToggle: 'bot-edge-no-tokens' })
  html = dom.root.innerHTML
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

  click({ botHomeCollapseToggle: 'bot-edge-tokens-only' })
  html = dom.root.innerHTML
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
    assert.ok(row1Start >= 0)
    const row1End = Math.min(
      ...[
        'id="tac-filters"',
        'data-dom-key="human-gate"',
        'data-dom-key="pipeline"',
        'data-dom-key="bots-section"'
      ]
        .map((marker) => html.indexOf(marker, row1Start))
        .filter((index) => index > row1Start)
    )
    const row1 = html.slice(row1Start, row1End)
    assert.ok(row1.includes('live-dot pa-live-dot'))
    assert.ok(row1.includes('>Team Flow<'))
    assert.ok(row1.includes('Local 2'))
    assert.ok(row1.includes('SSH 1'))
    assert.ok(row1.includes('RAM 62%'))
    assert.ok(row1.includes('CPU 13%'))
    assert.ok(row1.includes('data-toggle-sys="1"'))
    assert.ok(row1.includes('aria-controls="tac-sys-popover"'))
    assert.equal(row1.includes('data-refresh="1"'), false)
    assert.equal(row1.includes('>↻</button>'), false)
    assert.equal(row1.includes('pa-refresh'), false)
    assert.ok(row1.includes('data-toggle-filters="1"'))
    assert.ok(row1.includes('data-toggle-esteira="1"'))
    assert.ok(row1.includes('⚙ Filtros'))
    assert.ok(row1.includes('📋 Esteira'))
    assert.ok(row1.includes('data-header-needs="1"'))
    assert.ok(row1.includes('data-needs-count="1"'))
    assert.equal(html.includes('class="tac-chips"'), false)
    assert.equal(html.includes('filtersExpanded'), false)
    assert.equal(html.includes('id="tac-filters"'), false)
    assert.equal(html.includes('data-filters-active="1"'), false)

    clickDom(dom, { toggleFilters: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('id="tac-filters"'))
    assert.ok(html.includes('data-toggle-filters="1" aria-expanded="true"'))
    assert.equal((html.match(/data-quick="needs"/g) ?? []).length, 2)
    const row2Start = html.indexOf('<div class="tac-row tac-row-2 open pa-filterbar"')
    assert.ok(row2Start > row1Start)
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
    assert.ok(row2.includes('1 Você</button>'))
    assert.ok(row2.includes('tf-needs-q'))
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
    assert.equal(html.includes('id="tac-esteira"'), false)
    assert.ok(html.includes('data-toggle-esteira="1"'))
    clickDom(dom, { toggleEsteira: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('id="tac-esteira"'))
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
    for (const windowKey of ['12h', '24h', '7d']) {
      assert.ok(html.includes(`data-history-window="${windowKey}"`), `Finalizados deveria manter ${windowKey}`)
    }
    assert.equal(html.includes('data-history-window="30d"'), false)
    assert.equal(html.includes('data-history-window="all"'), false)
    assert.ok(html.includes('data-history-window="12h" aria-pressed="true"'))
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
    assert.ok(html.includes('▸ Home (ociosa) · 9,7% · 96,5k / 1M · 2 rodadas'))
    assert.equal(html.includes('data-ctx-ring="bot-ring"'), false)
    clickDom(dom, { botHomeCollapseToggle: 'bot-ring' })
    html = dom.root.innerHTML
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
    assert.equal(readoutBefore.textContent, 'Home · ctx 96,5k / 1M')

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
    assert.equal(readoutAfter.textContent, 'Home · ctx 750,0k / 1M')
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
    assert.equal(head.includes('+Δ novo'), false)
    assert.equal(head.includes('cache miss'), false)

    const cardBefore = sliceCard(html, 'bot-ring')
    assert.ok(cardBefore.includes('▸ Home (ociosa) · 9,7% · 96,5k / 1M · 2 rodadas'))
    assert.equal(cardBefore.includes('bots-legend'), false)
    assert.equal(cardBefore.includes('bot-chart-telemetry'), false)
    assert.equal(cardBefore.includes('+Δ novo'), false)
    assert.equal(cardBefore.includes('cache-hit-pill'), false)
    assert.equal(cardBefore.includes('bot-tokens'), false)
    assert.equal(cardBefore.includes('bot-chart-area'), false)

    clickDom(dom, { botHomeCollapseToggle: 'bot-ring' })
    clickDom(dom, { botChartToggle: 'bot-ring' })
    html = dom.root.innerHTML
    const cardAfter = sliceCard(html, 'bot-ring')
    assert.ok(cardAfter.includes('class="bot-chart-block"'))
    assert.ok(cardAfter.includes('bot-chart-telemetry'))
    assert.ok(cardAfter.includes('bots-legend bots-legend-inline'))
    assert.ok(cardAfter.includes('>base<'))
    assert.ok(cardAfter.includes('+Δ novo'))
    assert.ok(cardAfter.includes('cache miss'))
    assert.ok(cardAfter.includes('cache hit'))
    assert.ok(cardAfter.includes('↑ ') && cardAfter.includes('↻ ') && cardAfter.includes('↓ '))
    const blockStart = cardAfter.indexOf('class="bot-chart-block')
    const blockEnd = cardAfter.indexOf('class="bot-chart-foot', blockStart)
    const panel = cardAfter.slice(blockStart, blockEnd)
    assert.ok(panel.includes('bot-chart-telemetry'))
    assert.ok(panel.includes('cache-hit-pill'))
    assert.ok(panel.includes('bots-legend bots-legend-inline'))
    assert.ok(panel.includes('>base<') && panel.includes('+Δ novo') && panel.includes('cache miss'))
    assert.ok(panel.indexOf('bot-chart-telemetry') < panel.indexOf('bots-legend-inline'))
    assert.ok(panel.indexOf('bots-legend-inline') < panel.indexOf('bot-chart-area'))

    const headAfter = html.slice(
      html.indexOf('<div class="section-head bots-head pa-sec-head">'),
      html.indexOf('data-dom-key="bots-grid"')
    )
    assert.equal(headAfter.includes('bots-legend'), false)
    assert.equal(headAfter.includes('+Δ novo'), false)
  } finally {
    dom.dispose()
  }
})

function item145CleanSeries(clearedAtMs?: number): TokenRoundSeries {
  return {
    rounds: [],
    total: 0,
    medianContext: 0,
    peakContext: 0,
    peakRound: 0,
    lastContext: 0,
    missCount: 0,
    clean: true,
    ...(clearedAtMs !== undefined ? { contextBoundary: true, clearedAtMs } : {})
  }
}

function item145HomeRef(sessionId: string, activityAtMs: number) {
  return {
    sessionId,
    title: 'Home',
    isHome: true,
    lastActivityAt: brt(activityAtMs),
    lastActivityAtMs: activityAtMs,
    hasLocalTelemetry: true
  }
}

function item145Worker(
  botId: string,
  botName: string,
  dispatchId: string,
  agent: 'opencode' | 'antigravity',
  title: string
): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    parentBotId: botId,
    parentBotName: botName,
    agent,
    agentIconSrc: null,
    modelLabel:
      agent === 'opencode'
        ? 'OpenCode Go · deepseek-v4.1-flash'
        : 'Antigravity · gemini-4-neon',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: `ws-${dispatchId}`,
    workspaceLabel: `ws-${dispatchId}`,
    state: 'working',
    startedAtMs: NOW - 60_000,
    lastOutputAtMs: NOW - 5_000,
    kind: 'worker',
    title,
    fullTitle: title
  }
}

function item145Snapshot(): TelemetrySnapshot {
  const clearHome = item145HomeRef('chat-home-clear', NOW - 60_000)
  const virginHome = item145HomeRef('chat-home-virgin', NOW - 120_000)
  const parallelHome = item145HomeRef('chat-home-parallel', NOW - 90_000)
  const workersHome = item145HomeRef('chat-home-workers', NOW - 90_000)
  const activeZeroHome = item145HomeRef('chat-home-active-zero', NOW - 90_000)
  const xssHome = item145HomeRef('chat-home-xss', NOW - 90_000)
  const bots: BotNode[] = [
    makeBot({
      id: 'bot-clear',
      name: 'Bot Clear',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: clearHome,
      latestChat: clearHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(NOW - 60_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 60_000,
      lastActivityAt: brt(NOW - 60_000)
    }),
    makeBot({
      id: 'bot-virgin',
      name: 'Bot Virgem',
      agent: 'antigravity',
      rawAgent: 'antigravity',
      liveProvider: 'antigravity',
      modelLabel: 'Antigravity · gemini-4-neon',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: virginHome,
      latestChat: virginHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 1_048_576,
      lastActivityAtMs: NOW - 120_000,
      lastActivityAt: brt(NOW - 120_000)
    }),
    makeBot({
      id: 'bot-parallel',
      name: 'Bot Paralelo',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: parallelHome,
      latestChat: parallelHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(NOW - 90_000),
      modelContextLimit: 200_000,
      activeWorkers: [
        item145Worker('bot-parallel', 'Bot Paralelo', 'ctx_oc_parallel', 'opencode', 'Worker OpenCode independente'),
        item145Worker('bot-parallel', 'Bot Paralelo', 'ctx_ag_parallel', 'antigravity', 'Worker Antigravity independente')
      ],
      recentNonHomeChat: {
        sessionId: 'chat-side-42',
        chatId: 'chat-side-42',
        title: 'Investigar PR 67413',
        workspaceId: 'ws-side',
        hostId: 'local',
        contextTokens: 84_000,
        contextLimit: 200_000,
        contextPct: 42,
        roundsCount: 12,
        tokens: tokens({ input: 8_000, output: 1_200, cacheRead: 40_000 }),
        activityAtMs: NOW - 60_000,
        activityAt: brt(NOW - 60_000),
        isActive: true,
        status: 'active',
        modelLabel: 'OpenCode Go · deepseek-v4.1-flash'
      },
      lastActivityAtMs: NOW - 90_000,
      lastActivityAt: brt(NOW - 90_000)
    }),
    makeBot({
      id: 'bot-workers-only',
      name: 'Bot Workers',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: workersHome,
      latestChat: workersHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 200_000,
      activeWorkers: [
        item145Worker('bot-workers-only', 'Bot Workers', 'ctx_oc_only', 'opencode', 'Worker sem chat OC'),
        item145Worker('bot-workers-only', 'Bot Workers', 'ctx_ag_only', 'antigravity', 'Worker sem chat AG')
      ],
      lastActivityAtMs: NOW - 90_000,
      lastActivityAt: brt(NOW - 90_000)
    }),
    makeBot({
      id: 'bot-active-no-rounds',
      name: 'Bot Ativo Zero',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: activeZeroHome,
      latestChat: activeZeroHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 200_000,
      recentNonHomeChat: {
        sessionId: 'chat-active-zero',
        chatId: 'chat-active-zero',
        title: 'Chat ocioso sem rodadas',
        hostId: 'local',
        roundsCount: 0,
        isActive: true,
        status: 'active'
      },
      lastActivityAtMs: NOW - 90_000,
      lastActivityAt: brt(NOW - 90_000)
    }),
    makeBot({
      id: 'bot-xss',
      name: 'Bot XSS',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: xssHome,
      latestChat: xssHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 200_000,
      recentNonHomeChat: {
        sessionId: 'chat-xss',
        chatId: 'chat-xss',
        title: `Revisar <img src=x onerror="alert(1)"> & "fim" ${'T'.repeat(240)}`,
        hostId: 'local',
        contextTokens: 12_000,
        contextLimit: 200_000,
        contextPct: 6,
        roundsCount: 4,
        isActive: false,
        status: 'recent'
      },
      lastActivityAtMs: NOW - 90_000,
      lastActivityAt: brt(NOW - 90_000)
    })
  ]
  return {
    generatedAtMs: NOW,
    revision: 7,
    bots,
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 2,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function parsedSlot(
  dom: ReturnType<typeof createDom>,
  selector: string,
  attribute: string,
  botId: string
): ParsedElement {
  const slots = dom.root.querySelectorAll(selector) as unknown as ParsedElement[]
  const match = slots.find((slot) => slot.getAttribute(attribute) === botId)
  assert.ok(match, `slot ${selector} de ${botId} deveria existir`)
  return match!
}

test('Item 145 Estágio 2 / Item 155: Home limpa pós-/clear e virgem exibem 0% sem rótulo, ícone ou tooltip e sem cache miss residual nem fallback', async () => {
  const dom = createDom(item145Snapshot())
  try {
    await mountPanelFrameFresh('item145-clean')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    const clearCollapsed = sliceCard(html, 'bot-clear')
    assert.ok(clearCollapsed.includes('▸ Home (ociosa) · 0% · 0 / 200k'))
    assert.equal(clearCollapsed.includes('data-ctx-ring="bot-clear"'), false)
    assert.equal(clearCollapsed.includes('bot-home-prompt'), false)
    clickDom(dom, { botHomeCollapseToggle: 'bot-clear' })
    html = dom.root.innerHTML
    const clearCard = sliceCard(html, 'bot-clear')
    assert.ok(clearCard.includes('data-ctx-ring="bot-clear"'))
    assert.ok(clearCard.includes('ctx-tone-green'))
    assert.ok(clearCard.includes('data-ctx-clean="1"'))
    assert.ok(clearCard.includes('stroke-dasharray="0.0 113.1"'))
    assert.ok(clearCard.includes('>0%</span>'))
    assert.ok(clearCard.includes('ctx 0 / 200k'))
    assert.equal(clearCard.includes('Home limpa'), false)
    assert.equal(clearCard.includes('Clean Home'), false)
    assert.equal(clearCard.includes('bot-clean-home'), false)
    assert.equal(clearCard.includes('bot-chart-scope'), false)
    assert.equal(clearCard.includes('bot-chart-clean-state'), false)
    assert.equal(clearCard.includes('bot-chart-block'), false)
    assert.equal(clearCard.includes('data-clean-home'), false)
    assert.ok(clearCard.includes('data-bot-state-slot="bot-clear"></div>'))
    assert.ok(clearCard.includes('data-bot-row-foot="bot-clear"></div>'))
    assert.equal(clearCard.includes('pós-/clear'), false)
    assert.equal(clearCard.includes('after /clear'), false)
    assert.ok(clearCard.includes('0% do teto efetivo 200k'))
    assert.equal(clearCard.includes('Último chat'), false)
    assert.equal(clearCard.includes('Somente Home'), false)
    assert.equal(clearCard.includes('cache-hit-pill'), false)
    assert.equal(clearCard.includes('miss-alert'), false)
    assert.equal(clearCard.includes('cache miss'), false)
    assert.equal(clearCard.includes('bot-tokens'), false)
    assert.equal(clearCard.includes('bot-chart-area'), false)
    assert.equal(clearCard.includes('bot-seg-miss'), false)
    assert.equal(clearCard.includes('bot-secondary-chat-row'), false)
    assert.equal(clearCard.includes('data-open-recent-chat'), false)
    assert.ok(clearCard.includes('data-recent-chat-slot="bot-clear"></div>'))

    assert.ok(sliceCard(html, 'bot-virgin').includes('▸ Home (ociosa) · 0% · 0 / 1,05M'))
    clickDom(dom, { botHomeCollapseToggle: 'bot-virgin' })
    html = dom.root.innerHTML
    const virginCard = sliceCard(html, 'bot-virgin')
    assert.ok(virginCard.includes('data-ctx-ring="bot-virgin"'))
    assert.ok(virginCard.includes('ctx-tone-green'))
    assert.ok(virginCard.includes('data-ctx-clean="1"'))
    assert.ok(virginCard.includes('>0%</span>'))
    assert.ok(virginCard.includes('ctx 0 / 1,05M'))
    assert.equal(virginCard.includes('Home limpa'), false)
    assert.equal(virginCard.includes('Clean Home'), false)
    assert.equal(virginCard.includes('bot-clean-home'), false)
    assert.equal(virginCard.includes('bot-chart-scope'), false)
    assert.ok(virginCard.includes('data-bot-row-foot="bot-virgin"></div>'))
    assert.equal(virginCard.includes('bot-chart-block'), false)
    assert.equal(virginCard.includes('pós-/clear'), false)
    assert.equal(virginCard.includes('after /clear'), false)
    assert.equal(virginCard.includes('Último chat'), false)
    assert.equal(virginCard.includes('cache-hit-pill'), false)
    assert.equal(virginCard.includes('miss-alert'), false)
    assert.equal(virginCard.includes('bot-tokens'), false)
    assert.equal(virginCard.includes('bot-secondary-chat-row'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 145 Estágio 2: Home limpa + recentNonHomeChat separado, título real, contexto/rodadas, clique real e workers preservados', async () => {
  const dom = createDom(item145Snapshot())
  try {
    await mountPanelFrameFresh('item145-secondary')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    // Item 160: Home ociosa com workers nasce recolhida; chat inativo nasce em `▸ Recente:`.
    // Expande ambos para preservar as garantias de anel limpo, linha clicável e ordem vertical.
    let html = dom.root.innerHTML
    const parallelCollapsed = sliceCard(html, 'bot-parallel')
    assert.ok(parallelCollapsed.includes('▸ Home (ociosa) · 0% · 0 / 200k'))
    assert.equal(parallelCollapsed.includes('data-ctx-ring="bot-parallel"'), false)
    assert.ok(parallelCollapsed.includes('▸ Recente: Investigar PR 67413 · Há 1m'))
    assert.equal(parallelCollapsed.includes('bot-secondary-chat-row'), false)
    clickDom(dom, { botHomeCollapseToggle: 'bot-parallel' })
    clickDom(dom, { botRecentCollapseToggle: 'bot-parallel' })
    html = dom.root.innerHTML
    const parallel = sliceCard(html, 'bot-parallel')
    assert.ok(parallel.includes('data-ctx-clean="1"'))
    assert.ok(parallel.includes('>0%</span>'))
    assert.ok(parallel.includes('ctx 0 / 200k'))
    assert.equal(parallel.includes('Home limpa'), false)
    assert.equal(parallel.includes('bot-clean-home'), false)
    assert.equal(parallel.includes('bot-chart-scope'), false)
    assert.equal(parallel.includes('pós-/clear'), false)
    assert.equal(parallel.includes('bot-chart-block'), false)
    assert.equal(parallel.includes('Último chat'), false)
    assert.ok(parallel.includes('data-recent-chat-slot="bot-parallel"></div>'))
    assert.ok(parallel.includes('bot-recent-collapse-body'))
    assert.ok(parallel.includes('<div class="bot-secondary-chat-row bot-chat-parent'))
    assert.ok(parallel.includes('bot-secondary-chat-link'))
    assert.equal(parallel.includes('bot-secondary-chat-title-btn'), false)
    assert.equal(parallel.includes('bot-secondary-chat-open'), false)
    assert.equal(parallel.includes('Abrir chat ↗</button>'), false)
    assert.ok(parallel.includes('chat-origin-avatar-fallback'))
    assert.equal(parallel.includes('Chat ativo'), false)
    assert.ok(parallel.includes('data-open-bot="bot-parallel"'))
    assert.ok(parallel.includes('data-bot-name="Bot Paralelo"'))
    assert.ok(parallel.includes('data-bot-folder="bot-parallel"'))
    assert.ok(parallel.includes('data-chat-id="chat-side-42"'))
    assert.ok(parallel.includes('data-host-id="local"'))
    assert.ok(parallel.includes('data-open-recent-chat="chat-side-42"'))
    assert.ok(parallel.includes('Investigar PR 67413'))
    assert.ok(parallel.includes('ctx 42% · 12r'))
    assert.ok(parallel.includes('· há 1m'))
    assert.ok(parallel.includes('↗'))
    assert.ok(parallel.includes('title="Abrir chat de Bot Paralelo: Investigar PR 67413 · ctx 42% · 12r'))
    assert.ok(parallel.includes('aria-label="Abrir chat de Bot Paralelo: Investigar PR 67413 · ctx 42% · 12r'))
    assert.ok(parallel.indexOf('data-bot-row-foot="bot-parallel"') < parallel.indexOf('data-bot-chart-slot="bot-parallel"'))
    assert.ok(parallel.indexOf('data-bot-chart-slot="bot-parallel"') < parallel.indexOf('class="threads"'))
    assert.ok(parallel.indexOf('class="threads"') < parallel.indexOf('data-recent-chat-slot="bot-parallel"'))
    assert.ok(parallel.includes('class="threads"'))
    assert.ok(parallel.includes('Worker OpenCode independente'))
    assert.ok(parallel.includes('Worker Antigravity independente'))
    assert.ok(parallel.indexOf('Worker OpenCode independente') < parallel.indexOf('Worker Antigravity independente'))

    const workersOnly = sliceCard(html, 'bot-workers-only')
    assert.equal(workersOnly.includes('bot-secondary-chat-row'), false)
    assert.equal(workersOnly.includes('data-open-recent-chat'), false)
    assert.ok(workersOnly.includes('data-recent-chat-slot="bot-workers-only"></div>'))
    assert.ok(workersOnly.includes('Worker sem chat OC'))
    assert.ok(workersOnly.includes('Worker sem chat AG'))

    assert.ok(sliceCard(html, 'bot-active-no-rounds').includes('▸ Recente: Chat ocioso sem rodadas'))
    clickDom(dom, { botRecentCollapseToggle: 'bot-active-no-rounds' })
    html = dom.root.innerHTML
    const activeZero = sliceCard(html, 'bot-active-no-rounds')
    assert.ok(activeZero.includes('Chat ocioso sem rodadas'))
    assert.equal(activeZero.includes('bot-secondary-chat-meta'), false)
    assert.equal(activeZero.includes('0r'), false)
    assert.ok(activeZero.includes('· sem atividade'))
    assert.equal(activeZero.includes('Chat ativo'), false)
    assert.equal(activeZero.includes('undefined'), false)
    assert.equal(activeZero.includes('NaN'), false)

    dom.requests.length = 0
    const target = new MockElement({
      dataset: {
        openBot: 'bot-parallel',
        botName: 'Bot Paralelo',
        botFolder: 'bot-parallel',
        chatId: 'chat-side-42',
        hostId: 'local',
        openRecentChat: 'chat-side-42'
      }
    })
    dom.root.dispatch('click', { target })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const openRequest = dom.requests.find((request) => request.name === 'action:open-bot')
    assert.ok(openRequest, 'clique do chat secundário deveria abrir via action:open-bot')
    assert.deepEqual(openRequest.input, {
      botId: 'bot-parallel',
      botName: 'Bot Paralelo',
      folder: 'bot-parallel',
      chatId: 'chat-side-42',
      hostId: 'local'
    })
  } finally {
    dom.dispose()
  }
})

test('Item 145 Estágio 2: título longo com HTML especial é escapado sem XSS e sem colisão geométrica', async () => {
  const dom = createDom(item145Snapshot())
  try {
    await mountPanelFrameFresh('item145-xss')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let card = sliceCard(dom.root.innerHTML, 'bot-xss')
    assert.equal(card.includes('<img src=x'), false)
    assert.equal(card.includes('onerror="alert(1)"'), false)
    assert.ok(card.includes('Revisar &lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;fim&quot;'))
    // Item 160: chat inativo recolhe em `▸ Recente:`; o corpo expandido mantém o escape XSS e o link.
    assert.ok(card.includes('bot-recent-collapse-toggle'))
    assert.equal(card.includes('<img src=x'), false)
    clickDom(dom, { botRecentCollapseToggle: 'bot-xss' })
    card = sliceCard(dom.root.innerHTML, 'bot-xss')
    assert.equal(card.includes('<img src=x'), false)
    assert.equal(card.includes('onerror="alert(1)"'), false)
    assert.ok(card.includes('title="Abrir chat de Bot XSS: Revisar &lt;img src=x'))
    assert.ok(card.includes('bot-secondary-chat-row'))
    assert.ok(card.includes('ctx 6% · 4r'))
    assert.ok(card.includes('· sem atividade'))
    assert.equal(card.includes('Chat ativo'), false)
    assert.equal(card.includes('Chat recente'), false)
    assert.equal(card.includes('dashed'), false)
    assert.ok(card.indexOf('data-bot-row-foot="bot-xss"') < card.indexOf('data-recent-chat-slot="bot-xss"'))

    const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
    const cssWithoutGanttPhase = css.replace(/\.exec-graph-gantt-phase\s*\{[^}]*\}/gs, '')
    assert.equal(cssWithoutGanttPhase.includes('dashed'), false)
    assert.equal(css.includes('.bot-chart-clean-state'), false)
    assert.equal(css.includes('.bot-secondary-chat-btn'), false)
    const titleRule = /(?:^|\n)\.bot-secondary-chat-title\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
    assert.ok(titleRule.includes('min-width: 0;'))
    assert.ok(titleRule.includes('overflow: hidden;'))
    assert.ok(titleRule.includes('text-overflow: ellipsis;'))
    assert.ok(titleRule.includes('white-space: nowrap;'))
    const buttonRule = /\.bot-secondary-chat-row\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
    assert.ok(buttonRule.includes('display: flex;'))
    assert.ok(buttonRule.includes('max-width: 100%;'))
    assert.ok(buttonRule.includes('min-width: 0;'))
    assert.equal(/position:\s*(absolute|fixed)/.test(buttonRule), false)
    const slotRule = /\.pa-bot-list \.bot-recent-chat-slot\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
    assert.ok(slotRule.includes('min-width: 0;'))
    assert.ok(slotRule.includes('margin-left: 0;'))
    const emptyRule =
      /\.bot-state-slot:empty,\s*\.bot-miss-slot:empty,\s*\.bot-chart-slot:empty,\s*\.bot-recent-chat-slot:empty,\s*\.pa-row-foot:empty\s*\{([^}]*)\}/s.exec(
        css
      )?.[1] ?? ''
    assert.ok(emptyRule.includes('display: none;'))
  } finally {
    dom.dispose()
  }
})

test('Item 148 Opção C: chat --chat new rodando não duplica na linha secundária e não exibe Chat ativo', async () => {
  const homeRef = item145HomeRef('chat-home-running', NOW - 60_000)
  const runningSession: WorkerExecution = {
    ...item145Worker(
      'bot-running-chat',
      'Bot Chat Rodando',
      'session:bot-running-chat:chat-running',
      'opencode',
      'Chat rodando'
    ),
    dispatchId: 'session:bot-running-chat:chat-running',
    kind: 'session',
    chatId: 'chat-running',
    state: 'working',
    startedAtMs: NOW - 4 * 60_000,
    stateStartedAtMs: NOW - 4 * 60_000
  }
  const snapshot: TelemetrySnapshot = {
    generatedAtMs: NOW,
    revision: 3,
    bots: [
      makeBot({
        id: 'bot-running-chat',
        name: 'Bot Chat Rodando',
        liveState: 'working',
        chatScopeLabel: 'Home',
        telemetryChat: homeRef,
        latestChat: homeRef,
        hasLocalTelemetry: true,
        chatTelemetryAvailable: true,
        chatRounds: item145CleanSeries(),
        modelContextLimit: 200_000,
        activeWorkers: [runningSession],
        recentNonHomeChat: {
          sessionId: 'chat-running',
          chatId: 'chat-running',
          title: 'Chat rodando',
          hostId: 'local',
          roundsCount: 2,
          contextTokens: 24_000,
          contextLimit: 200_000,
          contextPct: 12,
          activityAtMs: NOW - 30_000,
          lastActivityAtMs: NOW - 30_000,
          activityAt: brt(NOW - 30_000),
          isActive: true,
          isRunning: true,
          status: 'active'
        },
        lastActivityAtMs: NOW - 30_000,
        lastActivityAt: brt(NOW - 30_000)
      })
    ],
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
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item148-running-chat')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const card = sliceCard(dom.root.innerHTML, 'bot-running-chat')
    assert.equal(card.includes('Home limpa'), false)
    assert.equal(card.includes('bot-clean-home'), false)
    assert.equal(card.includes('pós-/clear'), false)
    assert.ok(card.includes('data-recent-chat-slot="bot-running-chat"></div>'))
    assert.equal(card.includes('data-chat-source="recent"'), false)
    assert.equal(card.includes('data-open-recent-chat'), false)
    assert.equal(card.includes('Chat ativo'), false)
    assert.equal(card.includes('● Executando'), false)
    assert.ok(card.includes('class="thread st-chat-active session is-chat-active"'))
    assert.ok(card.includes('· agora'))
    assert.equal(card.includes('○ '), false)
    assert.equal(card.includes('thread st-work'), false)
    assert.equal(card.includes('● Novo chat ativo'), true)
    assert.equal(card.includes('ativo agora'), false)
    assert.equal(card.includes('bot-scope-count'), false)
    assert.ok(card.includes('data-chat-id="chat-running"'))
  } finally {
    dom.dispose()
  }
})

function item145ReactSnapshot(): TelemetrySnapshot {
  const homeRef = item145HomeRef('chat-home-react', NOW - 30_000)
  return {
    generatedAtMs: NOW,
    revision: 9,
    bots: [
      makeBot({
        id: 'bot-react',
        name: 'Bot React',
        liveState: 'working',
        chatScopeLabel: 'Home',
        telemetryChat: homeRef,
        latestChat: homeRef,
        hasLocalTelemetry: true,
        chatTelemetryAvailable: true,
        chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
        chatRounds: { ...rounds([20_000, 30_000], NOW - 30_000), missCount: 2 },
        modelContextLimit: 200_000,
        activeWorkers: [
          item145Worker('bot-react', 'Bot React', 'ctx_react_worker', 'opencode', 'Worker do React')
        ],
        lastActivityAtMs: NOW - 30_000,
        lastActivityAt: brt(NOW - 30_000)
      })
    ],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

test('Item 145 Estágio 2: patchTelemetryDom atualiza Home limpa, anel/readout e recentNonHomeChat in-place sem fechar o gráfico', async () => {
  const initial = item145ReactSnapshot()
  const dom = createDom(initial)
  try {
    await mountPanelFrameFresh('item145-patch')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    // Item 160: Home ociosa com worker ativo nasce recolhida; expande e mantém o gráfico aberto no patch.
    const collapsedInitial = dom.root.innerHTML
    assert.ok(collapsedInitial.includes('▸ Home (ociosa)'))
    assert.equal(collapsedInitial.includes('data-ctx-ring="bot-react"'), false)
    assert.equal(collapsedInitial.includes('miss-alert'), false)
    clickDom(dom, { botHomeCollapseToggle: 'bot-react' })
    clickDom(dom, { botChartToggle: 'bot-react' })
    const htmlInitial = dom.root.innerHTML
    assert.ok(htmlInitial.includes('data-ctx-ring="bot-react"'))
    assert.ok(htmlInitial.includes('ctx 30,0k / 200k'))
    assert.ok(htmlInitial.includes('>15%</span>'))
    assert.ok(htmlInitial.includes('Home · 2 rodadas'))
    assert.ok(htmlInitial.includes('data-bot-chart-toggle="bot-react" aria-expanded="true"'))
    assert.ok(htmlInitial.includes('bot-chart-area'))
    assert.ok(htmlInitial.includes('data-bot-home-miss="bot-react"'))
    assert.ok(htmlInitial.includes('miss-alert'))
    // Cabeçalho principal suprime o cache miss quando a Home ociosa está recolhida.
    assert.ok(
      /data-bot-miss-slot="bot-react"><\/div>/.test(htmlInitial),
      'cache miss não deve aparecer no cabeçalho principal da Home ociosa'
    )
    assert.equal(htmlInitial.includes('bot-secondary-chat-row'), false)
    const chartBefore = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react').innerHTML
    assert.ok(chartBefore.includes('bot-chart-area'))
    assert.ok(chartBefore.includes('cache-hit-pill'))

    const recentChat = (
      title: string,
      sessionId: string,
      pct: number,
      count: number
    ): RecentNonHomeChat => ({
      sessionId,
      chatId: sessionId,
      title,
      hostId: 'local',
      contextTokens: pct * 2_000,
      contextLimit: 200_000,
      contextPct: pct,
      roundsCount: count,
      activityAtMs: NOW - 10_000,
      lastActivityAtMs: NOW - 10_000,
      activityAt: brt(NOW - 10_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    })

    const next1 = JSON.parse(JSON.stringify(initial)) as TelemetrySnapshot
    next1.generatedAtMs = NOW + 5_000
    next1.bots[0].recentNonHomeChat = recentChat('Chat secundário A', 'chat-a', 42, 12)
    dom.emitSnapshot(next1)
    assert.equal(dom.root.innerHTML, htmlInitial)
    const slot1 = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react')
    assert.ok(slot1.innerHTML.includes('Chat secundário A'))
    assert.ok(slot1.innerHTML.includes('ctx 42% · 12r'))
    assert.ok(slot1.innerHTML.includes('is-chat-active'))
    assert.ok(slot1.innerHTML.includes('· agora'))
    assert.ok(slot1.innerHTML.includes('data-chat-id="chat-a"'))
    assert.equal(slot1.innerHTML.includes('Chat ativo'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react').innerHTML,
      chartBefore
    )
    assert.ok(dom.root.innerHTML.includes('aria-expanded="true"'))

    const next2 = JSON.parse(JSON.stringify(next1)) as TelemetrySnapshot
    next2.generatedAtMs = NOW + 10_000
    next2.bots[0].recentNonHomeChat = recentChat('Chat secundário B', 'chat-b', 55, 7)
    dom.emitSnapshot(next2)
    const updated = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react').innerHTML
    assert.ok(updated.includes('Chat secundário B'))
    assert.ok(updated.includes('ctx 55% · 7r'))
    assert.equal(updated.includes('Chat secundário A'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react').innerHTML,
      chartBefore
    )

    const next3 = JSON.parse(JSON.stringify(next2)) as TelemetrySnapshot
    next3.generatedAtMs = NOW + 15_000
    delete next3.bots[0].recentNonHomeChat
    dom.emitSnapshot(next3)
    assert.equal(
      parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react').innerHTML,
      ''
    )
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react').innerHTML,
      chartBefore
    )

    const next4 = JSON.parse(JSON.stringify(next3)) as TelemetrySnapshot
    next4.generatedAtMs = NOW + 20_000
    const bot4 = next4.bots[0]
    bot4.chatRounds = item145CleanSeries(NOW + 15_000)
    delete bot4.chatTokens
    bot4.chatTelemetryAvailable = true
    bot4.recentNonHomeChat = recentChat('Chat pós-clear', 'chat-clean', 10, 2)
    dom.emitSnapshot(next4)
    assert.equal(dom.root.innerHTML, htmlInitial)
    const ring = dom.root.querySelectorAll('[data-ctx-ring]')[0]
    assert.equal(ring.getAttribute('data-ctx-tier'), 'green')
    assert.equal(ring.getAttribute('data-ctx-clean'), '1')
    assert.equal(ring.classList.contains('ctx-tone-green'), true)
    const progress = ring.querySelector('.bot-ctx-ring-progress')
    const val = ring.querySelector('.bot-ctx-ring-val')
    assert.equal(progress!.getAttribute('stroke-dasharray'), '0.0 113.1')
    assert.equal(val!.textContent, '0%')
    assert.equal((ring.getAttribute('title') ?? '').includes('pós-/clear'), false)
    assert.ok((ring.getAttribute('title') ?? '').includes('0% do teto efetivo 200k'))
    assert.equal((ring.getAttribute('title') ?? '').includes('Home limpa'), false)
    const readout = dom.root.querySelectorAll('[data-ctx-readout]')[0]
    assert.equal(readout.textContent, 'Home · ctx 0 / 200k')
    const stateSlot = parsedSlot(dom, '[data-bot-state-slot]', 'data-bot-state-slot', 'bot-react')
    assert.equal(stateSlot.innerHTML, '')
    assert.equal(
      parsedSlot(dom, '[data-bot-miss-slot]', 'data-bot-miss-slot', 'bot-react').innerHTML,
      ''
    )
    const footSlot = parsedSlot(dom, '[data-bot-row-foot]', 'data-bot-row-foot', 'bot-react')
    assert.equal(footSlot.innerHTML, '')
    assert.equal(footSlot.innerHTML.includes('bot-clean-home'), false)
    assert.equal(footSlot.innerHTML.includes('Home limpa'), false)
    assert.equal(footSlot.innerHTML.includes('pós-/clear'), false)
    assert.equal(footSlot.innerHTML.includes('bot-chart-toggle'), false)
    const chartAfter = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react').innerHTML
    assert.equal(chartAfter, '')
    assert.ok(
      parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react').innerHTML.includes(
        'Chat pós-clear'
      )
    )
    const cleanRecent = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react').innerHTML
    assert.ok(cleanRecent.includes('ctx 10% · 2r'))
    assert.ok(cleanRecent.includes('is-chat-active'))
    assert.ok(cleanRecent.includes('· agora'))
    assert.equal(cleanRecent.includes('Chat ativo'), false)
    assert.ok(dom.root.innerHTML.includes('Worker do React'))

    const next5 = JSON.parse(JSON.stringify(next4)) as TelemetrySnapshot
    next5.generatedAtMs = NOW + 25_000
    const bot5 = next5.bots[0]
    bot5.chatRounds = { ...rounds([20_000, 30_000], NOW + 15_000), missCount: 0 }
    bot5.chatTokens = tokens({ input: 3_000, output: 600, cacheRead: 8_000 })
    delete bot5.recentNonHomeChat
    dom.emitSnapshot(next5)
    const footRestored = parsedSlot(dom, '[data-bot-row-foot]', 'data-bot-row-foot', 'bot-react')
    assert.ok(footRestored.innerHTML.includes('Home · 2 rodadas'))
    assert.equal(footRestored.innerHTML.includes('Home limpa'), false)
    assert.equal(footRestored.innerHTML.includes('bot-clean-home'), false)
    assert.equal(footRestored.innerHTML.includes('pós-/clear'), false)
    const chartRestored = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react')
    assert.ok(chartRestored.innerHTML.includes('bot-chart-area'))
    const recentRestored = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react')
    assert.equal(recentRestored.innerHTML, '')
  } finally {
    dom.dispose()
  }
})

function item152Worker(
  botId: string,
  botName: string,
  dispatchId: string,
  title: string,
  overrides: Partial<WorkerExecution> = {}
): WorkerExecution {
  return {
    ...item145Worker(botId, botName, dispatchId, 'opencode', title),
    ...overrides
  }
}

function item152Snapshot(): TelemetrySnapshot {
  const dedupHome = item145HomeRef('chat-home-dedup', NOW - 30_000)
  const legendHome = item145HomeRef('chat-home-legend', NOW - 30_000)
  const clickHome = item145HomeRef('chat-home-click', NOW - 30_000)
  const bots: BotNode[] = [
    makeBot({
      id: 'bot-dedup',
      name: 'Bot Dedup',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: dedupHome,
      latestChat: dedupHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 200_000,
      activeWorkers: [
        item152Worker('bot-dedup', 'Bot Dedup', 'ctx_dedup_same', 'Worker dedup igual', {
          lastMessage: 'Rodando testes...',
          fullLastMessage: 'Rodando testes de regressão completos',
          progressHint: 'Rodando testes de regressão',
          fullProgressHint: 'Rodando testes de regressão completos…'
        }),
        item152Worker('bot-dedup', 'Bot Dedup', 'ctx_dedup_spaces', 'Worker dedup espaços', {
          lastMessage: 'Ajustando  o   parser',
          progressHint: 'Ajustando o parser…'
        }),
        item152Worker('bot-dedup', 'Bot Dedup', 'ctx_dedup_progress', 'Worker progresso completo', {
          lastMessage: 'Rodando testes',
          progressHint: 'Rodando testes de regressão completos'
        }),
        item152Worker('bot-dedup', 'Bot Dedup', 'ctx_dedup_message', 'Worker mensagem completa', {
          lastMessage: 'Ajustando parser de relatórios completo',
          progressHint: 'Ajustando parser'
        }),
        item152Worker('bot-dedup', 'Bot Dedup', 'ctx_dedup_distinct', 'Worker notas distintas', {
          lastMessage: 'Ajustando parser',
          progressHint: 'Executando build final'
        })
      ]
    }),
    makeBot({
      id: 'bot-legend',
      name: 'Bot Legenda',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: legendHome,
      latestChat: legendHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 200_000,
      activeWorkers: [
        item152Worker('bot-legend', 'Bot Legenda', 'ctx_legend_full', 'Worker com branch', {
          workspaceId: 'ws-legend',
          workspaceLabel: 'ws-legend',
          worktreeBranch: 'refs/heads/feat/item152-legend',
          worktreeIdentityKey: 'id-legend'
        }),
        item152Worker('bot-legend', 'Bot Legenda', 'worker-legacy-1', 'Worker sem branch', {
          workspaceId: 'ws-legacy',
          workspaceLabel: '',
          worktreeBranch: undefined
        })
      ]
    }),
    makeBot({
      id: 'bot-click',
      name: 'Bot Clique',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: clickHome,
      latestChat: clickHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
      chatRounds: rounds([20_000, 30_000], NOW - 30_000),
      modelContextLimit: 200_000,
      activeWorkers: [
        item152Worker('bot-click', 'Bot Clique', 'ctx_click_worker', 'Worker Clicável', {
          workspaceId: 'ws-click-worker',
          workspaceLabel: 'click-worker',
          worktreeBranch: 'feat/click-worker',
          itemNumber: 152
        }),
        item152Worker('bot-click', 'Bot Clique', 'session:bot-click:chat-running', 'Chat paralelo rodando', {
          kind: 'session',
          chatId: 'chat-running',
          workspaceId: '',
          workspaceLabel: '',
          rounds: rounds([32_000], NOW - 30_000)
        }),
        item152Worker('bot-click', 'Bot Clique', 'session:outro-bot:sem-chat', 'Chat paralelo sem id', {
          kind: 'session',
          chatId: undefined,
          workspaceId: '',
          workspaceLabel: ''
        })
      ],
      recentNonHomeChat: {
        sessionId: 'chat-closed',
        chatId: 'chat-closed',
        title: 'Chat encerrado no slot',
        hostId: 'local',
        contextTokens: 20_000,
        contextLimit: 200_000,
        contextPct: 10,
        roundsCount: 2,
        tokens: tokens({ input: 1_000, output: 200, cacheRead: 3_000 }),
        activityAtMs: NOW - 120_000,
        activityAt: brt(NOW - 120_000),
        isActive: false,
        status: 'recent'
      },
      lastActivityAtMs: NOW - 30_000,
      lastActivityAt: brt(NOW - 30_000)
    })
  ]
  return {
    generatedAtMs: NOW,
    revision: 152,
    bots,
    sessionBots: {},
    items: [
      {
        number: 152,
        title: 'Item 152 hierarquia',
        ownerBotId: 'bot-click',
        ownerBotName: 'Bot Clique',
        currentStage: 'autor',
        nextStepLabel: 'Validar testes',
        status: 'in-progress',
        progressPct: 50,
        linkedDispatches: ['ctx_click_worker'],
        updatedAtMs: NOW,
        createdAtMs: NOW
      }
    ],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 3,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function sliceThread(html: string, dispatchId: string): string {
  const marker = `data-thread-key="${dispatchId}"`
  const markerIndex = html.indexOf(marker)
  assert.ok(markerIndex >= 0, `thread ${dispatchId} deveria existir`)
  const start = html.lastIndexOf('<div', markerIndex)
  const after = markerIndex + marker.length
  const boundaries: number[] = []
  let scan = html.indexOf('data-thread-key="', after)
  while (scan >= 0) {
    const endQuote = html.indexOf('"', scan + 'data-thread-key="'.length)
    const key = endQuote >= 0 ? html.slice(scan + 'data-thread-key="'.length, endQuote) : ''
    if (key !== dispatchId) {
      boundaries.push(scan)
      break
    }
    scan = html.indexOf('data-thread-key="', endQuote + 1)
  }
  boundaries.push(
    html.indexOf('class="bot-recent-chat-slot"', after),
    html.indexOf('data-bot-card="', after)
  )
  const valid = boundaries.filter((index) => index > markerIndex)
  const endMarker = valid.length > 0 ? Math.min(...valid) : html.length
  return html.slice(start, endMarker > markerIndex ? html.lastIndexOf('<div', endMarker) : html.length)
}

function legendOf(html: string, dispatchId: string): string {
  const marker = `data-dom-key="thread-legend:${dispatchId}"`
  const markerIndex = html.indexOf(marker)
  assert.ok(markerIndex >= 0, `legenda ${dispatchId} deveria existir`)
  const start = html.lastIndexOf('<div', markerIndex)
  const end = html.indexOf('</div>', markerIndex)
  return html.slice(start, end)
}

async function mountItem152(tag: string): Promise<ReturnType<typeof createDom>> {
  const dom = createDom(item152Snapshot())
  await mountPanelFrameFresh(tag)
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return dom
}

test('Item 152: deduplica Última mensagem vs Progresso (espaços, reticências, contido, progresso mais completo e distintos)', async () => {
  const dom = await mountItem152('item152-dedup')
  try {
    const dedupIds = ['ctx_dedup_same', 'ctx_dedup_spaces', 'ctx_dedup_progress', 'ctx_dedup_message', 'ctx_dedup_distinct']
    for (const id of dedupIds) clickDom(dom, { toggleThread: id })
    const html = dom.root.innerHTML
    const same = sliceThread(html, 'ctx_dedup_same')
    assert.ok(same.includes('thread-message:ctx_dedup_same'))
    assert.equal(same.includes('thread-progress:ctx_dedup_same'), false)
    const spaces = sliceThread(html, 'ctx_dedup_spaces')
    assert.ok(spaces.includes('thread-message:ctx_dedup_spaces'))
    assert.equal(spaces.includes('thread-progress:ctx_dedup_spaces'), false)
    const progressFull = sliceThread(html, 'ctx_dedup_progress')
    assert.ok(progressFull.includes('thread-message:ctx_dedup_progress'))
    assert.ok(progressFull.includes('Rodando testes de regressão completos'))
    assert.equal(progressFull.includes('thread-progress:ctx_dedup_progress'), false)
    const messageFull = sliceThread(html, 'ctx_dedup_message')
    assert.ok(messageFull.includes('thread-message:ctx_dedup_message'))
    assert.ok(messageFull.includes('Ajustando parser de relatórios completo'))
    assert.equal(messageFull.includes('thread-progress:ctx_dedup_message'), false)
    const distinct = sliceThread(html, 'ctx_dedup_distinct')
    assert.ok(distinct.includes('thread-message:ctx_dedup_distinct'))
    assert.ok(distinct.includes('thread-progress:ctx_dedup_distinct'))
    assert.ok(distinct.includes('Ajustando parser'))
    assert.ok(distinct.includes('Executando build final'))
  } finally {
    dom.dispose()
  }
})

test('Item 152: legenda Worker/branch fora do dropdown, cópia só de ctx_ e sem separador órfão', async () => {
  const dom = await mountItem152('item152-legend')
  try {
    const html = dom.root.innerHTML
    const fullThread = sliceThread(html, 'ctx_legend_full')
    assert.ok(fullThread.includes('thread-legend'))
    assert.ok(fullThread.includes('thread-title-link'))
    assert.equal(fullThread.includes('thread-body:ctx_legend_full'), false)
    assert.equal(fullThread.includes('thread-foot'), false)
    const legendFull = legendOf(html, 'ctx_legend_full')
    assert.ok(legendFull.includes('⚡'))
    assert.ok(legendFull.includes('⚡ WORKER #'))
    assert.equal(legendFull.includes('⚙ Worker'), false)
    assert.ok(legendFull.includes('thread-copy-id'))
    assert.ok(legendFull.includes('data-copy-dispatch-id="ctx_legend_full"'))
    assert.ok(legendFull.includes('thread-legend-sep'))
    assert.ok(legendFull.includes('🌿'))
    assert.ok(legendFull.includes('ws-legend'))
    assert.ok(legendFull.includes('feat/item152-legend'))
    const legacyLegend = legendOf(html, 'worker-legacy-1')
    assert.ok(legacyLegend.includes('thread-worker-name'))
    assert.equal(legacyLegend.includes('thread-legend-sep'), false)
    assert.equal(legacyLegend.includes('thread-ws'), false)
    assert.equal(legacyLegend.includes('thread-copy-id'), false)
    assert.equal(legacyLegend.includes('data-copy-dispatch-id'), false)

    dom.requests.length = 0
    let prevented = 0
    let stopped = 0
    const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: { writeText: async () => undefined } },
      configurable: true
    })
    try {
      const copyTarget = new MockElement({
        dataset: { copyDispatchId: 'ctx_legend_full', copyBusy: '1' }
      })
      dom.root.dispatch('click', {
        target: copyTarget,
        preventDefault: () => {
          prevented += 1
        },
        stopPropagation: () => {
          stopped += 1
        }
      })
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    } finally {
      if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator)
      else delete (globalThis as Record<string, unknown>).navigator
    }
    assert.equal(prevented, 1)
    assert.equal(stopped, 1)
    assert.equal(
      dom.requests.some((request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'),
      false
    )
    assert.equal(dom.root.innerHTML.includes('thread-body:ctx_legend_full'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 170: chats-pai acima e workers órfãos preservados; patchTelemetryDom preserva ordem, dropdown e gráfico', async () => {
  const dom = await mountItem152('item152-order')
  try {
    // Item 160: Home ociosa com worker/chat ativo nasce recolhida; expandir restaura gráfico/ordem.
    clickDom(dom, { botHomeCollapseToggle: 'bot-click' })
    clickDom(dom, { botChartToggle: 'bot-click' })
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-click')
    const workerPos = card.indexOf('data-thread-key="ctx_click_worker"')
    const runningPos = card.indexOf('data-thread-key="session:bot-click:chat-running"')
    const noIdPos = card.indexOf('data-thread-key="session:outro-bot:sem-chat"')
    const recentPos = card.indexOf('data-recent-chat-slot="bot-click"')
    assert.ok(runningPos >= 0 && runningPos < noIdPos)
    assert.ok(noIdPos < recentPos && recentPos < workerPos)
    assert.ok(card.indexOf('data-bot-chart-slot="bot-click"') < runningPos)
    assert.ok(card.includes('Chat encerrado no slot'))
    assert.equal(card.includes('data-bot-chat-children'), false)
    assert.ok(card.includes('data-bot-chart-toggle="bot-click" aria-expanded="true"'))
    const chartBefore = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-click').innerHTML
    assert.ok(chartBefore.includes('bot-chart-area'))

    clickDom(dom, { toggleThread: 'ctx_click_worker' })
    const expandedHtml = dom.root.innerHTML
    assert.equal(expandedHtml.includes('data-toggle-thread="ctx_click_worker"'), false)
    assert.equal(expandedHtml.includes('thread-body:ctx_click_worker'), false)
    assert.ok(expandedHtml.includes('data-bot-chart-toggle="bot-click" aria-expanded="true"'))

    const next = JSON.parse(JSON.stringify(item152Snapshot())) as TelemetrySnapshot
    next.generatedAtMs = NOW + 5_000
    const nextBot = next.bots.find((bot) => bot.id === 'bot-click')!
    nextBot.recentNonHomeChat!.title = 'Chat encerrado atualizado'
    dom.emitSnapshot(next)
    const patchedHtml = dom.root.innerHTML
    assert.equal(patchedHtml, expandedHtml)
    assert.ok(patchedHtml.includes('data-bot-chart-toggle="bot-click" aria-expanded="true"'))
    const patchedCard = sliceCard(patchedHtml, 'bot-click')
    assert.ok(
      patchedCard.indexOf('data-recent-chat-slot="bot-click"') <
        patchedCard.indexOf('data-thread-key="ctx_click_worker"')
    )
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-click').innerHTML,
      chartBefore
    )
    const updatedRecent = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-click').innerHTML
    assert.ok(updatedRecent.includes('Chat encerrado atualizado'))
    assert.equal(updatedRecent.includes('Chat encerrado no slot'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 152: chats paralelos, worker e Item clicáveis; seta e pílula ctx apenas alternam o dropdown', async () => {
  const dom = await mountItem152('item152-click')
  try {
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-click')
    const runningThread = sliceThread(html, 'session:bot-click:chat-running')
    assert.ok(runningThread.includes('class="bot-secondary-chat-main bot-secondary-chat-link thread-title-link thread-chat-title"'))
    assert.ok(runningThread.includes('bot-secondary-chat-arrow'))
    assert.equal(runningThread.includes('Abrir chat ↗</button>'), false)
    assert.equal(runningThread.includes('thread-chat-open'), false)
    assert.ok(runningThread.includes('data-chat-id="chat-running"'))
    assert.ok(runningThread.includes('metrics-dd-btn'))
    assert.equal(runningThread.includes('data-toggle-thread="session:bot-click:chat-running"'), false)
    assert.ok(runningThread.includes('chat-origin-avatar-fallback'))
    const noChatThread = sliceThread(html, 'session:outro-bot:sem-chat')
    assert.ok(noChatThread.includes('<span class="bot-secondary-chat-main bot-secondary-chat-static"'))
    assert.equal(noChatThread.includes('thread-chat-title'), false)
    assert.equal(noChatThread.includes('thread-chat-open'), false)
    assert.equal(noChatThread.includes('Abrir chat ↗'), false)
    const recentHtml = card.slice(card.indexOf('data-recent-chat-slot="bot-click"'))
    assert.ok(recentHtml.includes('<button type="button" class="bot-secondary-chat-main bot-secondary-chat-link" data-open-bot="bot-click"'))
    assert.equal(recentHtml.includes('bot-secondary-chat-open'), false)
    assert.equal(recentHtml.includes('Abrir chat ↗</button>'), false)
    assert.ok(recentHtml.includes('chat-origin-avatar-fallback'))
    const workerThread = sliceThread(html, 'ctx_click_worker')
    assert.ok(workerThread.includes('class="thread-title thread-title-link"'))
    assert.equal(workerThread.includes('thread-chat-title'), false)
    assert.ok(workerThread.includes('class="mini-btn thread-item-link"'))
    assert.ok(workerThread.includes('Item #152</button>'))
    assert.ok(workerThread.includes('thread-legend:ctx_click_worker'))
    assert.ok(workerThread.includes('data-copy-dispatch-id="ctx_click_worker"'))

    clickDom(dom, {
      openWorkspace: 'ws-click-worker',
      workspaceBranch: 'feat/click-worker',
      workspaceHost: 'local',
      openDispatch: 'ctx_click_worker',
      openExecState: 'active'
    })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const workspaceRequest = dom.requests.find((request) => request.name === 'action:open-workspace')
    assert.ok(workspaceRequest)
    assert.equal((workspaceRequest.input as { workspaceId: string }).workspaceId, 'ws-click-worker')
    assert.equal(dom.requests.some((request) => request.name === 'action:open-bot'), false)
    assert.equal(dom.root.innerHTML.includes('thread-body:ctx_click_worker'), false)

    dom.requests.length = 0
    const itemKey = /data-open-item="([^"]+)"/.exec(workerThread)?.[1] ?? ''
    assert.ok(itemKey)
    clickDom(dom, { openItem: itemKey })
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.innerHTML.includes('ITEM #152'))
    assert.equal(dom.requests.some((request) => request.name === 'action:open-bot'), false)
    assert.equal(dom.requests.some((request) => request.name === 'action:open-workspace'), false)
    assert.equal(dom.root.innerHTML.includes('thread-body:ctx_click_worker'), false)

    const runningTarget = {
      openBot: 'bot-click',
      botName: 'Bot Clique',
      botFolder: 'bot-click',
      chatId: 'chat-running',
      hostId: 'local'
    }
    dom.requests.length = 0
    clickDom(dom, runningTarget)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const runningRequest = dom.requests.find((request) => request.name === 'action:open-bot')
    assert.ok(runningRequest)
    assert.deepEqual(runningRequest.input, {
      botId: 'bot-click',
      botName: 'Bot Clique',
      folder: 'bot-click',
      chatId: 'chat-running',
      hostId: 'local'
    })
    assert.equal(dom.requests.some((request) => request.name === 'action:open-workspace'), false)
    assert.equal(dom.root.innerHTML.includes('thread-body:session:bot-click:chat-running'), false)

    dom.requests.length = 0
    clickDom(dom, runningTarget)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    assert.ok(dom.requests.find((request) => request.name === 'action:open-bot'))

    const closedTarget = {
      openBot: 'bot-click',
      botName: 'Bot Clique',
      botFolder: 'bot-click',
      chatId: 'chat-closed',
      hostId: 'local',
      openRecentChat: 'chat-closed'
    }
    dom.requests.length = 0
    clickDom(dom, closedTarget)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const closedRequest = dom.requests.find((request) => request.name === 'action:open-bot')
    assert.ok(closedRequest)
    assert.deepEqual(closedRequest.input, {
      botId: 'bot-click',
      botName: 'Bot Clique',
      folder: 'bot-click',
      chatId: 'chat-closed',
      hostId: 'local'
    })
    assert.equal(dom.requests.some((request) => request.name === 'action:open-workspace'), false)

    dom.requests.length = 0
    clickDom(dom, closedTarget)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    assert.ok(dom.requests.find((request) => request.name === 'action:open-bot'))

    dom.requests.length = 0
    assert.equal(dom.root.innerHTML.includes('data-toggle-thread="ctx_click_worker"'), false)
    assert.equal(dom.root.innerHTML.includes('thread-body:ctx_click_worker'), false)
    assert.equal(
      dom.requests.some((request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'),
      false
    )

    dom.requests.length = 0
    const pillTarget = new MockElement({ dataset: { toggleThread: 'session:bot-click:chat-running' } })
    dom.root.dispatch('click', { target: pillTarget })
    assert.equal(dom.root.innerHTML.includes('thread-body:session:bot-click:chat-running'), false)
    assert.equal(
      dom.requests.some((request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'),
      false
    )

    clickDom(dom, { toggleThread: 'session:bot-click:chat-running' })
    assert.equal(dom.root.innerHTML.includes('thread-body:session:bot-click:chat-running'), false)
    assert.equal(
      dom.requests.some((request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'),
      false
    )
  } finally {
    dom.dispose()
  }
})

function item151Checklist(
  steps: ReadonlyArray<readonly [string, TaskChecklistStepStatus]>,
  overrides: Partial<SessionTaskChecklist> = {}
): SessionTaskChecklist {
  const normalized = steps.map(([title, status]) => ({ title, status }))
  return {
    done: normalized.filter((step) => step.status === 'done').length,
    total: normalized.length,
    currentTitle: normalized.find((step) => step.status === 'in_progress')?.title,
    steps: normalized,
    ...overrides
  }
}

function item151Snapshot(): TelemetrySnapshot {
  const homeRef = item145HomeRef('chat-home-tasks', NOW - 30_000)
  return {
    generatedAtMs: NOW,
    revision: 151,
    bots: [
      makeBot({
        id: 'bot-tasks',
        name: 'Bot Tarefas',
        liveState: 'working',
        chatScopeLabel: 'Home',
        telemetryChat: homeRef,
        latestChat: homeRef,
        hasLocalTelemetry: true,
        chatTelemetryAvailable: true,
        chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
        chatRounds: rounds([20_000, 30_000], NOW - 30_000),
        modelContextLimit: 200_000,
        activeWorkers: [
          {
            ...item145Worker('bot-tasks', 'Bot Tarefas', 'ctx_tasks_worker', 'opencode', 'Worker Tarefas'),
            tasks: item151Checklist([
              ['Preparar fixtures', 'done'],
              ['Atualizar card', 'in_progress'],
              ['Rodar suíte', 'pending'],
              ['Abrir PR', 'pending']
            ])
          }
        ],
        homeTasks: item151Checklist([
          ['Revisar Home', 'done'],
          ['Rodar checks', 'pending'],
          ['Mergear', 'pending']
        ]),
        recentNonHomeChat: {
          sessionId: 'chat-tasks',
          chatId: 'chat-tasks',
          title: 'Chat paralelo ativo',
          hostId: 'local',
          contextTokens: 20_000,
          contextLimit: 200_000,
          contextPct: 10,
          roundsCount: 2,
          tokens: tokens({ input: 1_000, output: 200, cacheRead: 3_000 }),
          activityAtMs: NOW - 10_000,
          activityAt: brt(NOW - 10_000),
          isActive: true,
          status: 'active',
          tasks: item151Checklist([
            ['Revisar chat', 'in_progress'],
            ['Publicar', 'pending']
          ])
        },
        lastActivityAtMs: NOW - 10_000,
        lastActivityAt: brt(NOW - 10_000)
      })
    ],
    sessionBots: {},
    items: [
      {
        number: 151,
        title: 'Item 151 checklist vivo',
        ownerBotId: 'bot-tasks',
        ownerBotName: 'Bot Tarefas',
        currentStage: 'autor',
        nextStepLabel: 'Validar checklist',
        status: 'in-progress',
        progressPct: 50,
        linkedDispatches: ['ctx_tasks_worker'],
        updatedAtMs: NOW,
        createdAtMs: NOW,
        tasks: item151Checklist([
          ['Abrir drawer', 'done'],
          ['Ler snapshot', 'done'],
          ['Atualizar drawer', 'in_progress'],
          ['Fechar item', 'pending']
        ])
      }
    ],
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

function taskChecklistSlotOf(
  container: MockElement,
  key: string
): ParsedElement {
  const slots = container.querySelectorAll('[data-task-checklist-slot]') as unknown as ParsedElement[]
  const match = slots.find(
    (slot) => slot.getAttribute('data-task-checklist-slot') === key
  )
  assert.ok(match, `slot de checklist ${key} deveria existir`)
  return match!
}

async function mountItem151(tag: string): Promise<ReturnType<typeof createDom>> {
  const dom = createDom(item151Snapshot())
  await mountPanelFrameFresh(tag)
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return dom
}

test('Item 151: patchTelemetryDom atualiza worker 1/4 → 3/4 → 4/4 in-place mantendo o card expandido', async () => {
  const dom = await mountItem151('item151-live')
  try {
    const key = 'worker:ctx_tasks_worker'
    const htmlInitial = dom.root.innerHTML
    assert.ok(htmlInitial.includes(`data-task-checklist-slot="${key}"`))
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')
    assert.ok(htmlInitial.includes(`data-toggle-thread-tasks="${key}" aria-expanded="false"`))
    assert.ok(htmlInitial.includes('▸ ☑ 1/4'))
    assert.equal(sliceThread(htmlInitial, 'ctx_tasks_worker').includes('task-checklist-card'), false)

    dom.requests.length = 0
    clickDom(dom, { toggleThreadTasks: key })
    const htmlOpen = dom.root.innerHTML
    assert.ok(htmlOpen.includes(`data-toggle-thread-tasks="${key}" aria-expanded="true"`))
    assert.ok(htmlOpen.includes('▾ ☑ 1/4'))
    const initial = taskChecklistSlotOf(dom.root, key).innerHTML
    assert.equal(initial.includes('is-collapsed'), false)
    assert.equal(initial.includes('task-checklist-head'), false)
    assert.equal(initial.includes('data-task-checklist-toggle'), false)
    assert.ok(initial.includes('data-task-checklist-progress="1/4"'))
    assert.ok(initial.includes('Atualizar card'))
    assert.ok(initial.includes('task-checklist-item is-done'))
    assert.ok(initial.includes('task-checklist-item is-in_progress'))
    assert.ok(initial.includes('task-checklist-item is-pending'))
    assert.equal(dom.requests.length, 0)

    const next1 = JSON.parse(JSON.stringify(item151Snapshot())) as TelemetrySnapshot
    next1.generatedAtMs = NOW + 5_000
    next1.bots[0].activeWorkers[0].tasks = item151Checklist([
      ['Preparar fixtures', 'done'],
      ['Concluir card', 'done'],
      ['Rodar suíte', 'done'],
      ['Abrir PR', 'in_progress']
    ])
    next1.bots[0].homeTasks = item151Checklist([
      ['Revisar Home', 'done'],
      ['Rodar checks', 'done'],
      ['Mergear', 'pending']
    ])
    next1.bots[0].recentNonHomeChat!.tasks = item151Checklist([
      ['Revisar chat', 'done'],
      ['Publicar', 'done']
    ])
    dom.emitSnapshot(next1)
    assert.equal(dom.root.innerHTML, htmlOpen)
    const slot1 = taskChecklistSlotOf(dom.root, key).innerHTML
    assert.equal(slot1.includes('is-collapsed'), false)
    assert.equal(slot1.includes('task-checklist-head'), false)
    assert.ok(slot1.includes('data-task-checklist-progress="3/4"'))
    assert.ok(slot1.includes('Abrir PR'))
    assert.equal(slot1.includes('Atualizar card'), false)
    assert.ok(slot1.includes('task-checklist-item is-in_progress'))
    assert.equal((slot1.match(/task-checklist-item is-done/g) ?? []).length, 3)
    assert.equal((slot1.match(/task-checklist-item is-pending/g) ?? []).length, 0)
    assert.ok(taskChecklistSlotOf(dom.root, 'bot-home:bot-tasks').innerHTML.includes('2/3'))
    // Item 160/179: checklist do chat concluída (2/2) fica no corpo de `▸ Recente:` e não duplica no card.
    assert.equal(dom.root.innerHTML.includes('data-task-checklist-slot="bot-chat:chat-tasks"'), false)
    assert.equal(dom.root.innerHTML.includes('data-chat-parent-tasks="chat-tasks"'), false)
    clickDom(dom, { botRecentCollapseToggle: 'bot-tasks' })
    const recentExpanded = sliceCard(dom.root.innerHTML, 'bot-tasks')
    assert.ok(recentExpanded.includes('▾ Recente: Chat paralelo ativo · Agora · 2/2'))
    assert.ok(recentExpanded.includes('data-task-checklist-surface="recent"'))
    assert.ok(taskChecklistSlotOf(dom.root, 'bot-chat:chat-tasks').innerHTML.includes('2/2'))
    assert.equal(dom.requests.length, 0)

    const next2 = JSON.parse(JSON.stringify(next1)) as TelemetrySnapshot
    next2.revision = 152
    next2.generatedAtMs = NOW + 10_000
    next2.bots[0].activeWorkers[0].tasks = item151Checklist([
      ['Preparar fixtures', 'done'],
      ['Concluir card', 'done'],
      ['Rodar suíte', 'done'],
      ['Abrir PR', 'done']
    ])
    next2.bots[0].homeTasks = item151Checklist([
      ['Revisar Home', 'done'],
      ['Rodar checks', 'done'],
      ['Mergear', 'done']
    ])
    dom.emitSnapshot(next2)
    const htmlFinal = dom.root.innerHTML
    assert.ok(htmlFinal.includes(`data-toggle-thread-tasks="${key}" aria-expanded="true"`))
    assert.ok(htmlFinal.includes('▾ ☑ 4/4'))
    const slot2 = taskChecklistSlotOf(dom.root, key).innerHTML
    assert.equal(slot2.includes('is-collapsed'), false)
    assert.equal(slot2.includes('task-checklist-head'), false)
    assert.ok(slot2.includes('data-task-checklist-progress="4/4"'))
    assert.equal((slot2.match(/task-checklist-item is-done/g) ?? []).length, 4)
    assert.equal(slot2.includes('task-checklist-item is-in_progress'), false)
    assert.equal(slot2.includes('task-checklist-item is-pending'), false)
    assert.ok(slot2.includes('Abrir PR'))
    assert.ok(taskChecklistSlotOf(dom.root, 'bot-home:bot-tasks').innerHTML.includes('3/3'))
    assert.equal(dom.root.innerHTML.includes(`data-task-checklist-slot="${key}"`), true)
  } finally {
    dom.dispose()
  }
})

test('Item 151: checklist surge no slot, some pós-/clear e preserva ordem vertical e gráfico', async () => {
  const without = JSON.parse(JSON.stringify(item151Snapshot())) as TelemetrySnapshot
  delete without.bots[0].activeWorkers[0].tasks
  delete without.bots[0].homeTasks
  delete without.bots[0].recentNonHomeChat!.tasks
  delete without.items[0].tasks
  const dom = createDom(without)
  await mountPanelFrameFresh('item151-appear')
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  try {
    const key = 'worker:ctx_tasks_worker'
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')
    // Item 160: Home ociosa com worker ativo nasce recolhida; expandir restaura gráfico/ordem.
    assert.ok(sliceCard(dom.root.innerHTML, 'bot-tasks').includes('▸ Home (ociosa)'))
    clickDom(dom, { botHomeCollapseToggle: 'bot-tasks' })
    clickDom(dom, { botChartToggle: 'bot-tasks' })
    const chartBefore = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-tasks').innerHTML
    assert.ok(chartBefore.includes('bot-chart-area'))

    assert.equal(dom.root.innerHTML.includes('data-toggle-thread-tasks'), false)

    const appeared = JSON.parse(JSON.stringify(without)) as TelemetrySnapshot
    appeared.revision = 152
    appeared.generatedAtMs = NOW + 5_000
    appeared.bots[0].activeWorkers[0].tasks = item151Checklist([
      ['Checklist vivo', 'done'],
      ['Segunda etapa', 'in_progress'],
      ['Terceira etapa', 'pending']
    ])
    dom.emitSnapshot(appeared)
    const appearedHtml = dom.root.innerHTML
    assert.ok(appearedHtml.includes('data-toggle-thread-tasks="worker:ctx_tasks_worker"'))
    assert.ok(appearedHtml.includes('▸ ☑ 1/3'))
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')
    assert.equal(appearedHtml.includes('task-checklist-card'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-tasks').innerHTML,
      chartBefore
    )

    clickDom(dom, { toggleThreadTasks: key })
    assert.ok(dom.root.innerHTML.includes('▾ ☑ 1/3'))
    const expandedSlot = taskChecklistSlotOf(dom.root, key).innerHTML
    assert.ok(expandedSlot.includes('task-checklist-card'))
    assert.ok(expandedSlot.includes('Checklist vivo'))
    assert.equal(expandedSlot.includes('task-checklist-head'), false)
    assert.equal(expandedSlot.includes('is-collapsed'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-tasks').innerHTML,
      chartBefore
    )

    clickDom(dom, { toggleThreadTasks: key })
    assert.ok(dom.root.innerHTML.includes('▸ ☑ 1/3'))
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')

    const cleared = JSON.parse(JSON.stringify(appeared)) as TelemetrySnapshot
    cleared.revision = 153
    cleared.generatedAtMs = NOW + 8_000
    delete cleared.bots[0].activeWorkers[0].tasks
    dom.emitSnapshot(cleared)
    assert.equal(dom.root.innerHTML.includes('data-toggle-thread-tasks'), false)
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')
    assert.equal(dom.root.innerHTML.includes('task-checklist-card'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-tasks').innerHTML,
      chartBefore
    )

    const rendered = JSON.parse(JSON.stringify(cleared)) as TelemetrySnapshot
    rendered.revision = 154
    rendered.generatedAtMs = NOW + 10_000
    rendered.bots[0].activeWorkers[0].tasks = item151Checklist([
      ['Checklist vivo', 'done'],
      ['Segunda etapa', 'done'],
      ['Terceira etapa', 'in_progress']
    ])
    dom.emitSnapshot(rendered)
    const renderedHtml = dom.root.innerHTML
    const card = sliceCard(renderedHtml, 'bot-tasks')
    const workerPos = card.indexOf(`data-task-checklist-slot="${key}"`)
    const recentPos = card.indexOf('data-recent-chat-slot="bot-tasks"')
    const chartPos = card.indexOf('data-bot-chart-slot="bot-tasks"')
    assert.ok(chartPos >= 0 && chartPos < workerPos)
    assert.ok(workerPos >= 0 && workerPos < recentPos)
    assert.ok(card.includes('bot-chart-area'))
    assert.ok(card.includes('▸ ☑ 2/3'))
    assert.equal(card.includes('task-checklist-card'), false)
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')

    const clearedRendered = JSON.parse(JSON.stringify(rendered)) as TelemetrySnapshot
    clearedRendered.revision = 155
    clearedRendered.generatedAtMs = NOW + 12_000
    delete clearedRendered.bots[0].activeWorkers[0].tasks
    dom.emitSnapshot(clearedRendered)
    const clearedCard = sliceCard(dom.root.innerHTML, 'bot-tasks')
    const clearedWorkerPos = clearedCard.indexOf(`data-task-checklist-slot="${key}"`)
    const clearedRecentPos = clearedCard.indexOf('data-recent-chat-slot="bot-tasks"')
    assert.ok(clearedCard.indexOf('data-bot-chart-slot="bot-tasks"') < clearedWorkerPos)
    assert.ok(clearedWorkerPos >= 0 && clearedWorkerPos < clearedRecentPos)
    assert.ok(clearedCard.includes('bot-chart-area'))
    assert.equal(taskChecklistSlotOf(dom.root, key).innerHTML, '')
    assert.equal(clearedCard.includes('task-checklist-card'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 151: clique no toggle do checklist não dispara ações nem alterna thread/dropdown', async () => {
  const dom = await mountItem151('item151-click')
  try {
    const workerKey = 'ctx_tasks_worker'
    const checklistKey = `worker:${workerKey}`
    assert.equal(dom.root.innerHTML.includes(`thread-body:${workerKey}`), false)
    dom.requests.length = 0
    assert.equal(dom.root.innerHTML.includes('data-toggle-thread-tasks'), true)
    clickDom(dom, { toggleThreadTasks: checklistKey })
    let html = dom.root.innerHTML
    assert.ok(html.includes('data-toggle-thread-tasks="worker:ctx_tasks_worker" aria-expanded="true"'))
    assert.ok(html.includes('▾ ☑ 1/4'))
    assert.ok(taskChecklistSlotOf(dom.root, checklistKey).innerHTML.includes('task-checklist-list'))
    assert.equal(html.includes(`thread-body:${workerKey}`), false)
    assert.equal(dom.drawer.hidden, true)
    clickDom(dom, { toggleThreadTasks: checklistKey })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-toggle-thread-tasks="worker:ctx_tasks_worker" aria-expanded="false"'))
    assert.ok(html.includes('▸ ☑ 1/4'))
    assert.equal(taskChecklistSlotOf(dom.root, checklistKey).innerHTML, '')
    assert.equal(dom.drawer.hidden, true)
    assert.equal(
      dom.requests.some(
        (request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'
      ),
      false
    )
  } finally {
    dom.dispose()
  }
})

test('Item 151: Drawer aberto recebe checklist 2/4 → 4/4 ao vivo mantendo a preferência do usuário', async () => {
  const dom = await mountItem151('item151-drawer')
  try {
    const itemKey = /data-open-item="([^"]+)"/.exec(dom.root.innerHTML)?.[1] ?? ''
    assert.ok(itemKey)
    clickDom(dom, { openItem: itemKey })
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.innerHTML.includes('ITEM #151'))
    const drawerKey = `drawer:${itemKey}`
    const slotBefore = taskChecklistSlotOf(dom.drawer, drawerKey).innerHTML
    assert.equal(slotBefore.includes('is-collapsed'), false)
    assert.ok(slotBefore.includes('aria-expanded="true"'))
    assert.ok(slotBefore.includes('2/4'))
    assert.ok(slotBefore.includes('Atualizar drawer'))
    assert.ok(slotBefore.includes('task-checklist-list'))

    const next = JSON.parse(JSON.stringify(item151Snapshot())) as TelemetrySnapshot
    next.generatedAtMs = NOW + 5_000
    next.items[0].tasks = item151Checklist([
      ['Abrir drawer', 'done'],
      ['Ler snapshot', 'done'],
      ['Atualizar drawer', 'done'],
      ['Fechar item', 'done']
    ])
    dom.emitSnapshot(next)
    const slotAfter = taskChecklistSlotOf(dom.drawer, drawerKey).innerHTML
    assert.equal(slotAfter.includes('is-collapsed'), false)
    assert.ok(slotAfter.includes('aria-expanded="true"'))
    assert.ok(slotAfter.includes('4/4'))
    assert.equal(slotAfter.includes('task-checklist-item is-in_progress'), false)
    assert.equal((slotAfter.match(/task-checklist-item is-done/g) ?? []).length, 4)
    assert.ok(slotAfter.includes('Atualizar drawer'))

    dom.requests.length = 0
    const toggle = new MockElement({ dataset: { taskChecklistToggle: drawerKey } })
    toggle.setAttribute('aria-expanded', 'true')
    dom.drawer.dispatch('click', {
      target: toggle,
      preventDefault: () => undefined,
      stopPropagation: () => undefined
    })
    assert.equal(
      dom.requests.some(
        (request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'
      ),
      false
    )
    const collapsedSnap = JSON.parse(JSON.stringify(next)) as TelemetrySnapshot
    collapsedSnap.generatedAtMs = NOW + 8_000
    dom.emitSnapshot(collapsedSnap)
    const slotCollapsed = taskChecklistSlotOf(dom.drawer, drawerKey).innerHTML
    assert.ok(slotCollapsed.includes('is-collapsed'))
    assert.ok(slotCollapsed.includes('aria-expanded="false"'))
    assert.ok(slotCollapsed.includes('4/4'))
    assert.ok(slotCollapsed.includes('Expandir tarefas'))
    assert.equal(dom.drawer.hidden, false)
  } finally {
    dom.dispose()
  }
})

function item158RecentChat(
  overrides: Partial<RecentNonHomeChat> & Pick<RecentNonHomeChat, 'sessionId' | 'chatId' | 'title'>
): RecentNonHomeChat {
  return {
    hostId: 'local',
    contextTokens: 20_000,
    contextLimit: 200_000,
    contextPct: 10,
    roundsCount: 2,
    activityAtMs: NOW - 60_000,
    lastActivityAtMs: NOW - 60_000,
    activityAt: brt(NOW - 60_000),
    isActive: false,
    status: 'recent',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    ...overrides
  }
}

function item158Snapshot(language: 'pt-BR' | 'en' = 'pt-BR'): TelemetrySnapshot {
  const home = item145HomeRef('chat-home-158', NOW - 30_000)
  const senderData = makeBot({
    id: 'bot-dev',
    name: 'Dev',
    avatar: { kind: 'data', src: 'data:image/png;base64,QUJD' },
    accentHex: '#0f766e'
  })
  const senderMascot = makeBot({
    id: 'bot-lia',
    name: 'Lia QA',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0284c7'
  })
  const staticWorker: WorkerExecution = {
    ...item145Worker('bot-owner', 'Orca-Dev', 'ctx_w_158', 'opencode', 'Executar subcard estático'),
    itemNumber: 158,
    workspaceId: 'ws-w-158',
    workspaceLabel: 'ws-w-158',
    worktreeBranch: 'feat/item158',
    agentIconSrc: 'assets/agent-icons/opencode.png'
  }
  const runningSession: WorkerExecution = {
    ...item145Worker('bot-owner', 'Orca-Dev', 'session:bot-owner:chat-run', 'opencode', 'Dev: Revisar PR em execução'),
    kind: 'session',
    chatId: 'chat-run',
    state: 'working',
    rawState: 'working',
    startedAtMs: NOW - 120_000,
    stateStartedAtMs: NOW - 120_000
  }
  const owner = makeBot({
    id: 'bot-owner',
    name: 'Orca-Dev',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
    chatRounds: rounds([20_000, 30_000], NOW - 30_000),
    modelContextLimit: 200_000,
    activeWorkers: [staticWorker, runningSession],
    recentNonHomeChat: item158RecentChat({
      sessionId: 'chat-sender',
      chatId: 'chat-sender',
      title: 'Dev: Ajustar layout do painel'
    }),
    lastActivityAtMs: NOW - 30_000,
    lastActivityAt: brt(NOW - 30_000)
  })
  const noId = makeBot({
    id: 'bot-noid',
    name: 'Bot Sem Id',
    liveState: 'working',
    recentNonHomeChat: item158RecentChat({
      sessionId: '',
      chatId: '',
      title: 'Dev: Sem identificador'
    })
  })
  return {
    generatedAtMs: NOW,
    revision: 158,
    language,
    bots: [owner, senderData, senderMascot, noId],
    sessionBots: {},
    items: [
      {
        number: 158,
        title: 'Item 158 subcard estático e avatar de origem',
        ownerBotId: 'bot-owner',
        ownerBotName: 'Orca-Dev',
        currentStage: 'autor',
        nextStepLabel: 'Validar item 158',
        status: 'in-progress',
        progressPct: 50,
        linkedDispatches: ['ctx_w_158'],
        createdAtMs: NOW,
        updatedAtMs: NOW,
        repoName: 'team-flow-cockpit'
      }
    ],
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

function item158RowHtml(slotHtml: string): string {
  const match = /<div class="bot-secondary-chat-row[^"]*"[^>]*>[\s\S]*?bot-secondary-chat-time[\s\S]*?<\/span><\/div>/.exec(slotHtml)
  assert.ok(match, 'linha do chat de origem deveria existir')
  return match![0]
}

function item158OpenTarget(chatId: string): MockElement {
  return new MockElement({
    dataset: {
      openBot: 'bot-owner',
      botName: 'Orca-Dev',
      botFolder: 'bot-owner',
      chatId,
      hostId: 'local',
      openRecentChat: chatId
    }
  })
}

test('Item 158: ícone OpenCode e Worker #N estáticos preservando título, Item #158 e copiar', async () => {
  const dom = createDom(item158Snapshot())
  try {
    await mountPanelFrameFresh('item158-static')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const worker = sliceThread(html, 'ctx_w_158')
    assert.equal(worker.includes('worker-icon-btn'), false)
    assert.equal(worker.includes('<button type="button" class="thread-worker-name"'), false)
    assert.equal(worker.includes('data-open-workspace', worker.indexOf('thread-worker-name')), false)
    assert.ok(worker.includes('<span class="thread-worker-name bot-worker-sub-tag" title="Worker #1">⚡ WORKER #1</span>'))
    assert.equal(worker.includes('⚙ Worker #1'), false)
    const iconTag = /<img class="worker-icon"[^>]*>/.exec(worker)?.[0] ?? ''
    assert.ok(iconTag.includes('src="../assets/agent-icons/opencode.png"'))
    assert.ok(iconTag.includes('title="OpenCode Go · deepseek-v4.1-flash"'))
    assert.equal(iconTag.includes('data-open-workspace'), false)
    assert.equal(iconTag.includes('<button'), false)
    assert.ok(worker.includes('class="thread-title thread-title-link" data-open-workspace="ws-w-158"'))
    assert.ok(worker.includes('class="mini-btn thread-item-link" data-open-item="'))
    assert.ok(worker.includes('Item #158</button>'))
    assert.ok(worker.includes('class="thread-copy-id" data-copy-dispatch-id="ctx_w_158"'))
    const session = sliceThread(html, 'session:bot-owner:chat-run')
    assert.equal(session.includes('worker-icon-btn'), false)
    assert.equal(session.includes('thread-chat-open'), false)
    assert.equal(session.includes('Abrir chat ↗</button>'), false)
    assert.ok(session.includes('<div class="bot-secondary-chat-main bot-secondary-chat-main-split">'))
    assert.ok(session.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-static"'))
    assert.ok(session.includes('class="avatar chat-origin-avatar"'))
    assert.ok(session.includes('data-chat-origin-bot="bot-dev"'))
    assert.ok(session.includes('src="data:image/png;base64,QUJD"'))
    const sessionTitle = /<button type="button" class="bot-secondary-chat-link thread-title-link thread-chat-title"[^>]*>([\s\S]*?)<\/button>/.exec(session)
    assert.ok(sessionTitle)
    assert.ok(sessionTitle![1].includes('Revisar PR em execução'))
    assert.equal(sessionTitle![1].includes('chat-origin-avatar'), false)
    assert.equal(sessionTitle![1].includes('Dev:'), false)
    assert.equal(sessionTitle![1].includes('💬'), false)
    assert.ok(session.includes('title="Abrir chat do bot"'))
    assert.ok(session.includes('aria-label="Abrir chat do bot"'))
    assert.equal(session.includes('Passado por Dev ·'), false)
    assert.ok(session.includes('data-chat-id="chat-run"'))
  } finally {
    dom.dispose()
  }
})

test('Item 158: chat de origem resolve avatar, limpa prefixo, linha inteira clicável e sem Abrir chat', async () => {
  const dom = createDom(item158Snapshot())
  try {
    await mountPanelFrameFresh('item158-origin')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const slot = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML
    const row = item158RowHtml(slot)
    assert.ok(row.includes('<div class="bot-secondary-chat-main bot-secondary-chat-main-split">'))
    assert.ok(row.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-static"'))
    assert.ok(row.includes('<button type="button" class="bot-secondary-chat-link"'))
    assert.ok(row.includes('data-open-bot="bot-owner"'))
    assert.ok(row.includes('data-bot-name="Orca-Dev"'))
    assert.ok(row.includes('data-bot-folder="bot-owner"'))
    assert.ok(row.includes('data-chat-id="chat-sender"'))
    assert.ok(row.includes('data-host-id="local"'))
    assert.ok(row.includes('data-open-recent-chat="chat-sender"'))
    assert.ok(row.includes('class="avatar chat-origin-avatar" style="background:#0f766e" title="Passado por Dev"'))
    assert.ok(row.includes('data-chat-origin-bot="bot-dev"'))
    assert.ok(row.includes('src="data:image/png;base64,QUJD"'))
    assert.ok(row.includes('title="Ajustar layout do painel">Ajustar layout do painel</span>'))
    assert.equal(row.includes('>Dev:'), false)
    assert.equal(row.includes('💬'), false)
    assert.ok(row.includes('title="Abrir chat do bot"'))
    assert.ok(row.includes('aria-label="Abrir chat do bot"'))
    const buttonInner = /<button[^>]*class="bot-secondary-chat-link"[^>]*>([\s\S]*?)<\/button>/.exec(row)
    assert.ok(buttonInner)
    assert.equal(buttonInner![1].includes('chat-origin-avatar'), false)
    assert.ok(buttonInner![1].includes('class="bot-secondary-chat-title"'))
    assert.ok(buttonInner![1].includes('class="bot-secondary-chat-arrow"'))
    assert.ok(buttonInner![1].includes('class="bot-secondary-chat-meta" title="ctx 10% · 2r">ctx 10% · 2r</span>'))
    const afterButton = row.slice(row.indexOf('</button>') + '</button>'.length)
    assert.ok(afterButton.includes('bot-secondary-chat-state'))
    assert.ok(afterButton.includes('· há 1m'))
    assert.equal(afterButton.includes('○ '), false)
    assert.equal(afterButton.includes('Abrir chat'), false)
    assert.equal(row.includes('Abrir chat ↗'), false)
    assert.equal(row.includes('bot-secondary-chat-open'), false)
    assert.equal(sliceCard(html, 'bot-owner').includes('bot-secondary-chat-open'), false)

    // Sem originSessionId o avatar/pílula fica estático (não dispara clique indevido).
    dom.requests.length = 0
    const staticAvatar = new MockElement({ className: 'avatar chat-origin-avatar' })
    staticAvatar.parentElement = new MockElement({
      className: 'bot-secondary-chat-origin bot-secondary-chat-origin-static'
    })
    dom.root.dispatch('click', { target: staticAvatar })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    assert.equal(dom.requests.some((request) => request.name === 'action:open-bot'), false)

    const clickCases = [
      new MockElement({ className: 'bot-secondary-chat-title' }),
      new MockElement({ className: 'bot-secondary-chat-meta' })
    ]
    for (const child of clickCases) {
      const button = item158OpenTarget('chat-sender')
      child.parentElement = button
      dom.requests.length = 0
      dom.root.dispatch('click', { target: child })
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
      const openRequest = dom.requests.find((request) => request.name === 'action:open-bot')
      assert.ok(openRequest, `clique em ${child.className} deveria abrir o chat`)
      assert.deepEqual(openRequest!.input, {
        botId: 'bot-owner',
        botName: 'Orca-Dev',
        folder: 'bot-owner',
        chatId: 'chat-sender',
        hostId: 'local'
      })
    }

    // Item 160: chat inativo sem id recolhe em `▸ Recente:`; expandir restaura a linha estática escapada.
    const noIdCollapsed = sliceCard(html, 'bot-noid')
    assert.ok(noIdCollapsed.includes('▸ Recente: Sem identificador · Há 1m'))
    assert.equal(noIdCollapsed.includes('bot-secondary-chat-row'), false)
    clickDom(dom, { botRecentCollapseToggle: 'bot-noid' })
    const noIdCard = sliceCard(dom.root.innerHTML, 'bot-noid')
    const noIdRow = item158RowHtml(noIdCard)
    assert.ok(noIdRow.includes('bot-secondary-chat-row-static'))
    assert.equal(noIdRow.includes('<button'), false)
    assert.equal(noIdRow.includes('data-open-bot'), false)
    assert.equal(noIdRow.includes('bot-secondary-chat-arrow'), false)
    assert.ok(noIdRow.includes('class="avatar chat-origin-avatar"'))
    assert.ok(noIdRow.includes('data-chat-origin-bot="bot-dev"'))
    assert.ok(noIdRow.includes('Sem identificador'))
    assert.equal(noIdRow.includes('>Dev:'), false)
    assert.ok(noIdRow.includes('ctx 10% · 2r'))
  } finally {
    dom.dispose()
  }
})

test('Item 158: edge cases negativos, fallback discreto e patchTelemetryDom in-place preservando clique/avatar/gráfico', async () => {
  const initial = item158Snapshot()
  const dom = createDom(initial)
  try {
    await mountPanelFrameFresh('item158-patch')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    // Item 160: Home ociosa com worker/chat ativo nasce recolhida; expandir restaura gráfico/anel.
    assert.ok(dom.root.innerHTML.includes('▸ Home (ociosa)'))
    clickDom(dom, { botHomeCollapseToggle: 'bot-owner' })
    clickDom(dom, { botChartToggle: 'bot-owner' })
    const htmlInitial = dom.root.innerHTML
    const chartBefore = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-owner').innerHTML
    assert.ok(chartBefore.includes('bot-chart-area'))
    assert.ok(htmlInitial.includes('data-bot-chart-toggle="bot-owner" aria-expanded="true"'))

    const updateChat = (title: string, chatId: string, mutate?: (snap: TelemetrySnapshot) => void): string => {
      const next = JSON.parse(JSON.stringify(initial)) as TelemetrySnapshot
      next.generatedAtMs = NOW + 1_000
      next.bots[0].recentNonHomeChat = item158RecentChat({ sessionId: chatId, chatId, title })
      mutate?.(next)
      dom.emitSnapshot(next)
      return parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML
    }

    const updatedAvatar = updateChat('Dev: Ajustar layout do painel', 'chat-sender', (snap) => {
      snap.bots.find((bot) => bot.id === 'bot-dev')!.avatar = {
        kind: 'data',
        src: 'data:image/png;base64,REVG'
      }
    })
    assert.ok(updatedAvatar.includes('src="data:image/png;base64,REVG"'))
    assert.ok(updatedAvatar.includes('Ajustar layout do painel'))
    assert.ok(updatedAvatar.includes('title="Abrir chat do bot"'))
    assert.ok(updatedAvatar.includes('class="avatar chat-origin-avatar" style="background:#0f766e" title="Passado por Dev"'))
    assert.equal(updatedAvatar.includes('Abrir chat ↗'), false)
    assert.equal(dom.root.innerHTML, htmlInitial)
    assert.ok(dom.root.innerHTML.includes('data-bot-chart-toggle="bot-owner" aria-expanded="true"'))

    const ci = updateChat('CI: falha no build', 'chat-ci')
    assert.ok(ci.includes('chat-origin-avatar-fallback'))
    assert.ok(ci.includes('>CI: falha no build</span>'))
    assert.equal(ci.includes('Passado por'), false)
    assert.equal(ci.includes('data-chat-origin-bot'), false)
    assert.equal(ci.includes('Abrir chat ↗'), false)
    assert.ok(ci.includes('data-chat-id="chat-ci"'))

    const devops = updateChat('DevOps: deploy', 'chat-devops')
    assert.ok(devops.includes('chat-origin-avatar-fallback'))
    assert.ok(devops.includes('>DevOps: deploy</span>'))
    assert.equal(devops.includes('Passado por'), false)
    assert.equal(devops.includes('data-chat-origin-bot'), false)

    const emptySubject = updateChat('Dev:', 'chat-empty-subject')
    assert.ok(emptySubject.includes('data-chat-origin-bot="bot-dev"'))
    assert.ok(emptySubject.includes('title="Chat sem título">Chat sem título</span>'))
    assert.equal(emptySubject.includes('>Dev:</span>'), false)
    assert.ok(emptySubject.includes('Passado por Dev'))
    assert.ok(emptySubject.includes('data-chat-id="chat-empty-subject"'))
    assert.equal(emptySubject.includes('Abrir chat ↗'), false)

    const mascot = updateChat('Lia QA: Assunto com mascote', 'chat-mascot')
    const mascotAsset = `../assets/bot-mascots/${deterministicMascotFor('bot-lia')}.svg`
    assert.ok(mascot.includes('data-chat-origin-bot="bot-lia"'))
    assert.ok(mascot.includes(`src="${mascotAsset}"`))
    assert.ok(mascot.includes('title="Assunto com mascote">Assunto com mascote</span>'))
    assert.equal(mascot.includes('Lia QA:'), false)
    assert.ok(mascot.includes('title="Passado por Lia QA"'))
    assert.ok(mascot.includes('title="Abrir chat do bot"'))
    assert.equal(mascot.includes('Abrir chat ↗'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-owner').innerHTML,
      chartBefore
    )
    assert.ok(dom.root.innerHTML.includes('data-bot-chart-toggle="bot-owner" aria-expanded="true"'))

    dom.requests.length = 0
    const button = item158OpenTarget('chat-mascot')
    const pill = new MockElement({ className: 'bot-secondary-chat-meta' })
    pill.parentElement = button
    dom.root.dispatch('click', { target: pill })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const openRequest = dom.requests.find((request) => request.name === 'action:open-bot')
    assert.ok(openRequest)
    assert.deepEqual(openRequest!.input, {
      botId: 'bot-owner',
      botName: 'Orca-Dev',
      folder: 'bot-owner',
      chatId: 'chat-mascot',
      hostId: 'local'
    })
  } finally {
    dom.dispose()
  }
})

test('Item 158: i18n EN traduz tooltip do remetente e mantém fallback sem remetente', async () => {
  assert.equal(
    translateUiTextToEnglish(
      'Passado por Dev · Abrir chat de Orca-Dev: Ajustar layout · 10% · 2r · última atividade 23/12/2026 14:59 BRT · modelo OpenCode Go · sessão chat-sender'
    ),
    'Sent by Dev · Open chat of Orca-Dev: Ajustar layout · 10% · 2r · last activity 23/12/2026 14:59 BRT · model OpenCode Go · session chat-sender'
  )
  assert.equal(translateUiTextToEnglish('Passado por Lia QA'), 'Sent by Lia QA')

  const dom = createDom(item158Snapshot('en'))
  try {
    await mountPanelFrameFresh('item158-en')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const slot = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML
    const row = item158RowHtml(slot)
    assert.ok(row.includes('title="Open bot chat"'))
    assert.ok(row.includes('aria-label="Open bot chat"'))
    assert.ok(row.includes('title="Sent by Dev"'))
    assert.equal(row.includes('Passado por'), false)
    assert.ok(row.includes('title="Ajustar layout do painel">Ajustar layout do painel</span>'))
    assert.equal(row.includes('>Dev:'), false)
    assert.equal(translateUiTextToEnglish('Abrir chat de origem: Dev'), 'Open origin chat: Dev')
    assert.equal(translateUiTextToEnglish('Abrir chat do bot'), 'Open bot chat')
  } finally {
    dom.dispose()
  }
})

test('Item 174: remove prefixo Item N: no subcard e barra de Handoff e preserva texto limpo no patchTelemetryDom', async () => {
  const snapshot = JSON.parse(JSON.stringify(item158Snapshot())) as TelemetrySnapshot
  const owner = snapshot.bots.find((bot) => bot.id === 'bot-owner')!
  owner.recentNonHomeChat = item158RecentChat({
    sessionId: 'chat-sender',
    chatId: 'chat-sender',
    title: 'Dev: Item 158: Ajustar layout do painel'
  })
  const worker = owner.activeWorkers.find((entry) => entry.dispatchId === 'ctx_w_158')!
  worker.title = 'Item 158: Entregar subcard estático'
  worker.fullTitle = 'Item 158: Entregar subcard estático'
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item174-titles')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const workerHtml = sliceThread(html, 'ctx_w_158')
    assert.ok(workerHtml.includes('thread-title-text">Entregar subcard estático</span>'))
    assert.equal(workerHtml.includes('Item 158: Entregar'), false)
    assert.ok(workerHtml.includes('Item #158</button>'))
    const row = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.ok(row.includes('title="Ajustar layout do painel">Ajustar layout do painel</span>'))
    assert.equal(row.includes('Item 158:'), false)

    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    next.generatedAtMs = NOW + 1_000
    next.bots.find((bot) => bot.id === 'bot-owner')!.recentNonHomeChat = item158RecentChat({
      sessionId: 'chat-sender',
      chatId: 'chat-sender',
      title: 'Dev: Item 158: Ajustar layout do painel v2'
    })
    dom.emitSnapshot(next)
    const patchedRow = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.ok(patchedRow.includes('title="Ajustar layout do painel v2">Ajustar layout do painel v2</span>'))
    assert.equal(patchedRow.includes('Item 158:'), false)

    // Fallback: título só com o prefixo não fica vazio; Item no meio da frase permanece intacto.
    const fallback = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    fallback.generatedAtMs = NOW + 2_000
    fallback.bots.find((bot) => bot.id === 'bot-owner')!.recentNonHomeChat = item158RecentChat({
      sessionId: 'chat-sender',
      chatId: 'chat-sender',
      title: 'Dev: Item #158:'
    })
    dom.emitSnapshot(fallback)
    const fallbackRow = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.ok(fallbackRow.includes('title="Item #158:">Item #158:</span>'))

    const midSentence = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    midSentence.generatedAtMs = NOW + 3_000
    midSentence.bots.find((bot) => bot.id === 'bot-owner')!.recentNonHomeChat = item158RecentChat({
      sessionId: 'chat-sender',
      chatId: 'chat-sender',
      title: 'Dev: Corrigir Item 158 no drawer'
    })
    dom.emitSnapshot(midSentence)
    const midRow = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.ok(midRow.includes('title="Corrigir Item 158 no drawer">Corrigir Item 158 no drawer</span>'))
  } finally {
    dom.dispose()
  }
})

test('Item 174: barra-pai de Handoff tem 2 alvos distintos (origem por originSessionId vs chat do bot)', async () => {
  const originSessionId = '11111111-1111-4111-8111-111111111111'
  const liveOriginSessionId = '22222222-2222-4222-8222-222222222222'
  const snapshot = JSON.parse(JSON.stringify(item158Snapshot())) as TelemetrySnapshot
  const owner = snapshot.bots.find((bot) => bot.id === 'bot-owner')!
  owner.recentNonHomeChat = item158RecentChat({
    sessionId: 'chat-sender',
    chatId: 'chat-sender',
    title: 'Dev: Ajustar layout do painel',
    originSessionId
  })
  const running = owner.activeWorkers.find((entry) => entry.dispatchId === 'session:bot-owner:chat-run')!
  running.originSessionId = liveOriginSessionId
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item174-handoff-split')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const row = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.equal((row.match(/<button/g) ?? []).length, 2)
    assert.ok(row.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-link"'))
    assert.ok(row.includes('data-open-bot="bot-dev"'))
    assert.ok(row.includes('data-bot-folder="bot-dev"'))
    assert.ok(row.includes('data-chat-id="11111111-1111-4111-8111-111111111111"'))
    assert.ok(row.includes('title="Abrir chat de origem: Dev"'))
    assert.ok(row.includes('class="bot-secondary-chat-link"'))
    assert.ok(row.includes('data-open-bot="bot-owner"'))
    assert.ok(row.includes('data-open-recent-chat="chat-sender"'))
    assert.ok(row.includes('title="Abrir chat do bot"'))
    const originBtn = /<button[^>]*class="bot-secondary-chat-origin bot-secondary-chat-origin-link"[^>]*>([\s\S]*?)<\/button>/.exec(row)
    assert.ok(originBtn)
    assert.ok(originBtn![1].includes('chat-origin-avatar'))
    assert.equal(originBtn![1].includes('bot-secondary-chat-tag'), false)
    assert.equal(originBtn![1].includes('Handoff'), false)
    assert.equal(originBtn![1].includes('Ajustar layout do painel'), false)
    const titleBtn = /<button[^>]*class="bot-secondary-chat-link"[^>]*>([\s\S]*?)<\/button>/.exec(row)
    assert.ok(titleBtn)
    assert.equal(titleBtn![1].includes('chat-origin-avatar'), false)
    assert.ok(titleBtn![1].includes('Ajustar layout do painel'))

    // Barra da sessão viva de handoff também separa os 2 alvos.
    const session = sliceThread(html, 'session:bot-owner:chat-run')
    assert.equal((session.match(/<button/g) ?? []).length, 2) // origin + title
    assert.equal(session.includes('thread-session-toggle'), false)
    assert.equal(session.includes('thread-session-extra'), false)
    assert.ok(session.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-link"'))
    assert.ok(session.includes('data-open-bot="bot-dev"'))
    assert.ok(session.includes('data-chat-id="22222222-2222-4222-8222-222222222222"'))
    assert.ok(session.includes('title="Abrir chat de origem: Dev"'))
    assert.ok(session.includes('class="bot-secondary-chat-link thread-title-link thread-chat-title"'))
    assert.ok(session.includes('data-open-bot="bot-owner"'))
    assert.ok(session.includes('data-chat-id="chat-run"'))
    assert.ok(session.includes('title="Abrir chat do bot"'))

    dom.requests.length = 0
    const originTarget = new MockElement({
      dataset: {
        openBot: 'bot-dev',
        botName: 'Dev',
        botFolder: 'bot-dev',
        chatId: originSessionId,
        hostId: 'local',
        openOriginChat: '1'
      }
    })
    dom.root.dispatch('click', { target: originTarget, preventDefault: () => undefined, stopPropagation: () => undefined })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const originRequests = dom.requests.filter((request) => request.name === 'action:open-bot')
    assert.equal(originRequests.length, 1)
    assert.deepEqual(originRequests[0].input, {
      botId: 'bot-dev',
      botName: 'Dev',
      folder: 'bot-dev',
      chatId: originSessionId,
      hostId: 'local'
    })

    dom.requests.length = 0
    const titleTarget = new MockElement({
      dataset: {
        openBot: 'bot-owner',
        botName: 'Orca-Dev',
        botFolder: 'bot-owner',
        chatId: 'chat-sender',
        hostId: 'local',
        openRecentChat: 'chat-sender'
      }
    })
    dom.root.dispatch('click', { target: titleTarget, preventDefault: () => undefined, stopPropagation: () => undefined })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const titleRequests = dom.requests.filter((request) => request.name === 'action:open-bot')
    assert.equal(titleRequests.length, 1)
    assert.deepEqual(titleRequests[0].input, {
      botId: 'bot-owner',
      botName: 'Orca-Dev',
      folder: 'bot-owner',
      chatId: 'chat-sender',
      hostId: 'local'
    })
  } finally {
    dom.dispose()
  }
})

test('Item 174: barra-pai de Handoff em EN usa tooltips i18n dos 2 alvos distintos', async () => {
  const originSessionId = '11111111-1111-4111-8111-111111111111'
  const snapshot = JSON.parse(JSON.stringify(item158Snapshot('en'))) as TelemetrySnapshot
  snapshot.bots.find((bot) => bot.id === 'bot-owner')!.recentNonHomeChat = item158RecentChat({
    sessionId: 'chat-sender',
    chatId: 'chat-sender',
    title: 'Dev: Item 158: Ajustar layout do painel',
    originSessionId
  })
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item174-handoff-en')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const row = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.ok(row.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-link"'))
    assert.ok(row.includes('title="Open origin chat: Dev"'))
    assert.ok(row.includes('aria-label="Open origin chat: Dev"'))
    assert.equal(row.includes('bot-secondary-chat-tag'), false)
    assert.equal(row.includes('Handoff ·'), false)
    assert.ok(row.includes('title="Open bot chat"'))
    assert.ok(row.includes('aria-label="Open bot chat"'))
    assert.ok(row.includes('title="Ajustar layout do painel">Ajustar layout do painel</span>'))
    assert.equal(row.includes('Item 158:'), false)
    assert.equal(row.includes('Abrir chat'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 174: clique no título do worker envia agentSessionId para focar a aba direto', async () => {
  const agentSessionId = '33333333-3333-4333-8333-333333333333'
  const snapshot = JSON.parse(JSON.stringify(item158Snapshot())) as TelemetrySnapshot
  const owner = snapshot.bots.find((bot) => bot.id === 'bot-owner')!
  owner.activeWorkers.find((entry) => entry.dispatchId === 'ctx_w_158')!.agentSessionId = agentSessionId
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item174-worker-focus')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const worker = sliceThread(dom.root.innerHTML, 'ctx_w_158')
    assert.ok(worker.includes(`data-agent-session-id="${agentSessionId}"`))
    assert.ok(worker.includes('class="thread-title thread-title-link"'))
    dom.requests.length = 0
    const titleTarget = new MockElement({
      dataset: {
        openWorkspace: 'ws-w-158',
        workspaceBranch: 'feat/item158',
        workspaceHost: 'local',
        agentSessionId,
        openDispatch: 'ctx_w_158',
        openExecState: 'active'
      }
    })
    dom.root.dispatch('click', { target: titleTarget })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const request = dom.requests.find((entry) => entry.name === 'action:open-workspace')
    assert.ok(request)
    const input = request!.input as Record<string, unknown>
    assert.equal(input.workspaceId, 'ws-w-158')
    assert.equal(input.sessionId, agentSessionId)
  } finally {
    dom.dispose()
  }
})

test('Item 174: header do bot antigravity não herda modelo legado e mantém opencode normal', async () => {
  const snapshot = JSON.parse(JSON.stringify(item158Snapshot())) as TelemetrySnapshot
  snapshot.bots = [
    makeBot({
      id: 'bot-ag-model',
      name: 'Telemetria-Orca',
      folder: 'telemetria-orca',
      agent: 'antigravity',
      rawAgent: 'antigravity',
      liveProvider: 'antigravity',
      modelLabel: 'Antigravity · gemini-helium',
      modelStatus: 'standard',
      effort: 'HIGH',
      effortSource: 'saved',
      liveState: 'working'
    }),
    makeBot({
      id: 'bot-ag-empty',
      name: 'Telemetria-Orca Sem Chat',
      folder: 'telemetria-orca-empty',
      agent: 'antigravity',
      rawAgent: 'antigravity',
      liveProvider: undefined,
      modelLabel: 'Antigravity · modelo não especificado (padrão)',
      modelStatus: 'unspecified',
      effort: undefined,
      effortSource: undefined,
      liveState: 'working'
    }),
    makeBot({
      id: 'bot-oc-normal',
      name: 'Orca-Dev',
      folder: 'orca-dev',
      agent: 'opencode',
      rawAgent: 'opencode',
      liveProvider: 'opencode',
      modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
      modelStatus: 'standard',
      liveState: 'working'
    })
  ]
  snapshot.items = []
  snapshot.edges = []
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item174-provider-header')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const agModel = sliceCard(html, 'bot-ag-model')
    assert.ok(agModel.includes('src="../assets/agent-icons/antigravity.png"'))
    assert.ok(agModel.includes('gemini-helium'))
    assert.ok(agModel.includes('>HIGH</span>'))
    assert.equal(agModel.includes('deepseek'), false)
    assert.equal(agModel.includes('opencode.png'), false)

    const agEmpty = sliceCard(html, 'bot-ag-empty')
    assert.ok(agEmpty.includes('src="../assets/agent-icons/antigravity.png"'))
    assert.equal(agEmpty.includes('deepseek'), false)
    assert.equal(agEmpty.includes('gemini'), false)
    assert.equal(agEmpty.includes('bot-model'), false)

    const ocNormal = sliceCard(html, 'bot-oc-normal')
    assert.ok(ocNormal.includes('src="../assets/agent-icons/opencode.png"'))
    assert.ok(ocNormal.includes('deepseek-v4.1-flash'))
    assert.equal(ocNormal.includes('antigravity.png'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 161: gráfico de bot inicia recolhido, expande no clique, preserva no patch visível e recolhe ao sair da aba', async () => {
  const snapshot = stage2Snapshot()
  const dom = createDom(snapshot)
  try {
    dom.setVisibility('visible', false)
    await mountPanelFrameFresh('item161-chart-reset')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    let idleCard = sliceCard(html, 'bot-home-only')
    const activeCard = sliceCard(html, 'bot-home-active')
    assert.ok(idleCard.includes('▸ Home (ociosa) · 11% · 22,0k / 200k · 2 rodadas'))
    assert.equal(idleCard.includes('data-bot-chart-toggle="bot-home-only"'), false)
    assert.equal(idleCard.includes('bot-chart-area'), false)
    clickDom(dom, { botHomeCollapseToggle: 'bot-home-only' })
    html = dom.root.innerHTML
    idleCard = sliceCard(html, 'bot-home-only')
    assert.ok(idleCard.includes('▸ Gráfico'))
    assert.ok(idleCard.includes('data-bot-chart-toggle="bot-home-only" aria-expanded="false"'))
    assert.equal(idleCard.includes('bot-chart-area'), false)
    assert.ok(activeCard.includes('▸ Gráfico'))
    assert.ok(activeCard.includes('data-bot-chart-toggle="bot-home-active" aria-expanded="false"'))
    assert.equal(activeCard.includes('bot-chart-area'), false)

    clickDom(dom, { botChartToggle: 'bot-home-active' })
    html = dom.root.innerHTML
    let active = sliceCard(html, 'bot-home-active')
    assert.ok(active.includes('▾ Ocultar gráfico'))
    assert.ok(active.includes('aria-expanded="true"'))
    assert.ok(active.includes('bot-chart-area'))

    // Documento visível: patchTelemetryDom preserva o gráfico aberto manualmente.
    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    next.revision = snapshot.revision
    next.generatedAtMs = NOW + 5_000
    next.systemMetrics = {
      ...next.systemMetrics!,
      atMs: NOW + 5_000,
      host: { ...next.systemMetrics!.host, memoryUsagePercent: 61, cpuPercent: 3 }
    }
    dom.emitSnapshot(next)
    html = dom.root.innerHTML
    active = sliceCard(html, 'bot-home-active')
    assert.ok(active.includes('▾ Ocultar gráfico'))
    assert.ok(active.includes('aria-expanded="true"'))
    assert.ok(active.includes('bot-chart-area'))
    assert.equal(
      [...dom.storage.keys()].some((key) => /chart/i.test(key)),
      false,
      'estado do gráfico não pode ser persistido em storage'
    )

    // Sair da aba (visibilitychange hidden) recolhe imediatamente; voltar mantém recolhido.
    dom.setVisibility('hidden', true)
    html = dom.root.innerHTML
    active = sliceCard(html, 'bot-home-active')
    assert.ok(active.includes('▸ Gráfico'))
    assert.ok(active.includes('aria-expanded="false"'))
    assert.equal(active.includes('bot-chart-area'), false)
    dom.setVisibility('visible', true)
    html = dom.root.innerHTML
    active = sliceCard(html, 'bot-home-active')
    assert.ok(active.includes('▸ Gráfico'))
    assert.ok(active.includes('aria-expanded="false"'))
    assert.equal(active.includes('bot-chart-area'), false)

    // Abrir manualmente e sair pela página (pagehide) também recolhe.
    clickDom(dom, { botChartToggle: 'bot-home-active' })
    html = dom.root.innerHTML
    assert.ok(sliceCard(html, 'bot-home-active').includes('bot-chart-area'))
    dom.emitPageHide()
    html = dom.root.innerHTML
    active = sliceCard(html, 'bot-home-active')
    assert.ok(active.includes('▸ Gráfico'))
    assert.ok(active.includes('aria-expanded="false"'))
    assert.equal(active.includes('bot-chart-area'), false)
  } finally {
    dom.setVisibility('hidden', true)
    dom.dispose()
  }
})

function item167Snapshot(): TelemetrySnapshot {
  const snapshot = item152Snapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-click')!
  const worker = bot.activeWorkers.find((entry) => entry.dispatchId === 'ctx_click_worker')!
  const seriesRounds: TokenRoundSeries = {
    rounds: [
      {
        atMs: NOW - 90_000,
        input: 10_000,
        cacheRead: 90_000,
        cacheWrite: 0,
        context: 100_000,
        output: 400
      },
      {
        atMs: NOW - 60_000,
        input: 12_000,
        cacheRead: 126_200,
        cacheWrite: 0,
        context: 138_200,
        output: 500
      },
      {
        atMs: NOW - 30_000,
        input: 86_000,
        cacheRead: 4_000,
        cacheWrite: 0,
        context: 90_000,
        output: 300,
        cacheMiss: true
      }
    ],
    total: 3,
    medianContext: 100_000,
    peakContext: 138_200,
    peakRound: 2,
    lastContext: 90_000,
    missCount: 1
  }
  worker.rounds = seriesRounds
  worker.tokens = {
    input: 108_000,
    cacheRead: 220_200,
    output: 1_200,
    cacheWrite: 0,
    reasoning: 0
  }
  worker.toolLog = {
    telemetryAvailable: true,
    entries: [
      {
        timestampMs: NOW - 5_000,
        timeBrt: '10:55:00',
        tool: 'bash',
        target: 'npm test -- worker-pool',
        status: 'ok'
      }
    ]
  }
  worker.tasks = item151Checklist([
    ['Abrir subcard', 'done'],
    ['Validar gráfico Base + Δ', 'in_progress'],
    ['Reportar evidência', 'pending']
  ])
  return snapshot
}

test('Item 167: subcard worker em 3 linhas, pílula ctx abre Gráfico com telemetria interna, Tools limpo e Base + Δ real', async () => {
  const dom = createDom(item167Snapshot())
  await mountPanelFrameFresh('item167-subcard')
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  try {
    const workerKey = 'ctx_click_worker'
    const threadMarkup = () => sliceThread(dom.root.innerHTML, workerKey)
    let html = threadMarkup()
    assert.equal((html.match(/class="thread-row thread-row-\d/g) ?? []).length >= 3, true)
    assert.equal(html.includes('bot-tokens'), false, 'L2 não repete pílula ↑in ↓out')
    assert.equal(html.includes('Gráfico</button>'), false, 'não duplica botão Gráfico')
    assert.equal(html.includes('worker-telemetry'), false, 'sem caixa solta de telemetria')
    assert.ok(html.includes('ctx 90,0k · 9,0% · 3r'))
    assert.ok(html.includes('thread-tasks-toggle'))
    assert.ok(html.includes('▸ ☑ 1/3'))
    assert.equal(html.includes('task-checklist-card'), false, 'recolhido não renderiza 4ª linha')
    assert.ok(html.includes('data-toggle-tool-log="ctx_click_worker" aria-expanded="false"'))

    // Apenas Tools aberto: só o log de tools, sem telemetria/gráfico soltos.
    clickDom(dom, { toggleToolLog: workerKey })
    html = dom.root.innerHTML
    assert.ok(html.includes('thread-tool-log:ctx_click_worker'))
    assert.equal(html.includes('thread-body:ctx_click_worker'), false)
    assert.equal(html.includes('thread-chart-panel'), false)
    assert.equal(html.includes('worker-telemetry'), false)
    assert.ok(html.includes('thread-chart-telemetry') === false)

    // Pílula ctx abre o painel do Gráfico: faixa completa no topo + barras Base + Δ.
    clickDom(dom, { toggleThreadChart: workerKey })
    html = threadMarkup()
    assert.ok(html.includes('data-thread-chart-panel="ctx_click_worker"'))
    assert.ok(html.includes('data-toggle-thread-chart="ctx_click_worker" aria-expanded="true"'))
    const panelStart = html.indexOf('data-thread-chart-panel="ctx_click_worker"')
    const panelEnd = html.indexOf('class="thread-body"', panelStart)
    const panel = html.slice(panelStart, panelEnd > panelStart ? panelEnd : undefined)
    assert.ok(panel.includes('thread-chart-telemetry'))
    assert.ok(panel.indexOf('thread-chart-telemetry') < panel.indexOf('bot-chart-area'))
    assert.ok(panel.includes('90,0k / 1M · 9,0%'))
    assert.ok(panel.includes('↑ 108,0k'))
    assert.ok(panel.includes('↻ 220,2k'))
    assert.ok(panel.includes('↓ 1,2k'))
    assert.ok(panel.includes('cache hit 67%'))
    assert.equal(panel.includes('NaN'), false)
    assert.equal(panel.includes('height:-'), false)
    assert.ok(panel.includes('bot-seg-base'))
    assert.ok(panel.includes('bot-seg-delta'))
    assert.ok(panel.includes('bot-seg-miss'))
    assert.ok(panel.includes('data-base="100000" data-delta="38200"'))
    assert.ok(panel.includes('data-base="90000" data-delta="-48200"'))
    assert.ok(panel.includes('ctx-bar-green is-last is-miss'))
    assert.ok(panel.includes('R3') && panel.includes('(-48,2k)'))
    assert.ok(panel.includes('cache 4,4%'))
    assert.ok(panel.includes('⚠ 1× cache miss'))

    // Tarefas: toggle compacto da L3 expande o checklist sem barra redundante; refresh preserva aberto.
    const checklistKey = `worker:${workerKey}`
    clickDom(dom, { toggleThreadTasks: checklistKey })
    html = dom.root.innerHTML
    assert.ok(html.includes(`data-toggle-thread-tasks="${checklistKey}" aria-expanded="true"`))
    assert.ok(html.includes('▾ ☑ 1/3'))
    assert.ok(html.includes('thread-tool-log:ctx_click_worker'))
    assert.ok(html.includes('data-thread-chart-panel="ctx_click_worker"'))
    assert.ok(html.includes('thread-chart-telemetry'))
    assert.ok(html.includes(`data-task-checklist-slot="${checklistKey}"`))
    assert.equal(html.includes('task-checklist-card is-collapsed'), false)
    let taskSlotHtml = taskChecklistSlotOf(dom.root, checklistKey).innerHTML
    assert.ok(taskSlotHtml.includes('task-checklist-card'))
    assert.ok(taskSlotHtml.includes('task-checklist-list'))
    assert.ok(taskSlotHtml.includes('Abrir subcard'))
    assert.equal(taskSlotHtml.includes('task-checklist-head'), false)
    assert.equal(taskSlotHtml.includes('data-task-checklist-toggle'), false)
    assert.equal(taskSlotHtml.includes('is-collapsed'), false)

    const refreshed = JSON.parse(JSON.stringify(item167Snapshot())) as TelemetrySnapshot
    dom.emitSnapshot(refreshed)
    html = dom.root.innerHTML
    assert.ok(html.includes('thread-tool-log:ctx_click_worker'))
    assert.ok(html.includes('data-thread-chart-panel="ctx_click_worker"'))
    assert.ok(html.includes(`data-toggle-thread-tasks="${checklistKey}" aria-expanded="true"`))
    assert.equal(html.includes('task-checklist-card is-collapsed'), false)
    assert.ok(html.includes('▾ ☑ 1/3'))
    taskSlotHtml = taskChecklistSlotOf(dom.root, checklistKey).innerHTML
    assert.ok(taskSlotHtml.includes('task-checklist-card'))
    assert.ok(taskSlotHtml.includes('Abrir subcard'))

    clickDom(dom, { toggleThreadTasks: checklistKey })
    html = dom.root.innerHTML
    assert.ok(html.includes(`data-toggle-thread-tasks="${checklistKey}" aria-expanded="false"`))
    assert.ok(html.includes('▸ ☑ 1/3'))
    assert.equal(html.includes('task-checklist-card'), false)
    assert.equal(taskChecklistSlotOf(dom.root, checklistKey).innerHTML, '')

    // Sem tarefas registradas: sem toggle compacto e sem cartão de checklist.
    const sessionWithoutTasks = sliceThread(dom.root.innerHTML, 'session:bot-click:chat-running')
    assert.equal(sessionWithoutTasks.includes('thread-tasks-toggle'), false)
    assert.equal(sessionWithoutTasks.includes('task-checklist-card'), false)
  } finally {
    dom.dispose()
  }
})

function item170Worker(
  botId: string,
  botName: string,
  dispatchId: string,
  title: string,
  overrides: Partial<WorkerExecution> = {}
): WorkerExecution {
  return {
    ...item145Worker(botId, botName, dispatchId, 'opencode', title),
    workspaceId: `ws-${dispatchId}`,
    workspaceLabel: `ws-${dispatchId}`,
    worktreeBranch: `feat/${dispatchId}`,
    ...overrides
  }
}

function item170Snapshot(): TelemetrySnapshot {
  const sender = makeBot({
    id: 'bot-team-lead',
    name: 'Team lead',
    liveState: 'idle',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#6d28d9'
  })
  const handoffHome = item145HomeRef('chat-home-170', NOW - 60_000)
  const handoffWorkerA = item170Worker(
    'bot-orca-dev',
    'Orca-Dev',
    'ctx_h1',
    'Frente A do item 169',
    {
      creatorSessionId: 'chat-handoff-170',
      startedAtMs: NOW - 4 * 60_000,
      lastOutputAtMs: NOW - 10_000,
      tasks: item151Checklist([
        ['Ler spec do item 170', 'done'],
        ['Implementar barra-pai', 'in_progress'],
        ['Validar conector', 'pending']
      ]),
      toolLog: {
        telemetryAvailable: true,
        entries: [
          {
            timestampMs: NOW - 20_000,
            timeBrt: '14:59:40',
            tool: 'edit_file',
            target: 'src/panel/bot-card.ts',
            status: 'live'
          }
        ]
      },
      rounds: rounds([30_000, 50_000], NOW - 60_000)
    }
  )
  const handoffWorkerB = item170Worker(
    'bot-orca-dev',
    'Orca-Dev',
    'ctx_h2',
    'Frente B do item 169',
    {
      creatorSessionId: 'orca_session_id:CHAT-HANDOFF-170',
      startedAtMs: NOW - 3 * 60_000,
      lastOutputAtMs: NOW - 8_000,
      modelContextLimit: 200_000,
      rounds: rounds([80_000, 100_000], NOW - 60_000)
    }
  )
  const orcaDev = makeBot({
    id: 'bot-orca-dev',
    name: 'Orca-Dev',
    liveState: 'working',
    telemetryChat: handoffHome,
    latestChat: handoffHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: item145CleanSeries(),
    modelContextLimit: 1_000_000,
    activeWorkers: [handoffWorkerA, handoffWorkerB],
    recentNonHomeChat: {
      sessionId: 'chat-handoff-170',
      chatId: 'chat-handoff-170',
      title: 'Team lead: Revisar item 169',
      hostId: 'local',
      contextTokens: 50_000,
      contextLimit: 1_000_000,
      contextPct: 5,
      roundsCount: 7,
      activityAtMs: NOW - 5 * 60_000,
      lastActivityAtMs: NOW - 5 * 60_000,
      activityAt: brt(NOW - 5 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active',
      modelLabel: 'OpenCode Go · deepseek-v4.1-flash'
    },
    lastActivityAtMs: NOW - 10_000,
    lastActivityAt: brt(NOW - 10_000)
  })
  const directWorker = item170Worker('bot-direct-chat', 'Direct Bot', 'ctx_d1', 'Worker do chat direto', {
    chatId: 'chat-direct-170',
    startedAtMs: NOW - 2 * 60_000,
    lastOutputAtMs: NOW - 5_000
  })
  const directBot = makeBot({
    id: 'bot-direct-chat',
    name: 'Direct Bot',
    liveState: 'working',
    activeWorkers: [directWorker],
    recentNonHomeChat: {
      sessionId: 'chat-direct-170',
      chatId: 'chat-direct-170',
      title: 'Nova tarefa direta',
      hostId: 'local',
      contextPct: 12,
      roundsCount: 3,
      activityAtMs: NOW - 10_000,
      lastActivityAtMs: NOW - 10_000,
      activityAt: brt(NOW - 10_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    },
    lastActivityAtMs: NOW - 5_000,
    lastActivityAt: brt(NOW - 5_000)
  })
  const orphanBot = makeBot({
    id: 'bot-home-orphan',
    name: 'Home Orphan',
    liveState: 'working',
    activeWorkers: [
      item170Worker('bot-home-orphan', 'Home Orphan', 'ctx_orphan', 'Worker da Home', {
        startedAtMs: NOW - 60_000,
        lastOutputAtMs: NOW - 5_000
      })
    ],
    lastActivityAtMs: NOW - 5_000,
    lastActivityAt: brt(NOW - 5_000)
  })
  const handoffOnly = makeBot({
    id: 'bot-handoff-only',
    name: 'Handoff Only',
    liveState: 'working',
    recentNonHomeChat: {
      sessionId: 'chat-handoff-only',
      chatId: 'chat-handoff-only',
      title: 'Team lead: Handoff sem workers',
      hostId: 'local',
      contextPct: 8,
      roundsCount: 2,
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    },
    lastActivityAtMs: NOW - 2 * 60_000,
    lastActivityAt: brt(NOW - 2 * 60_000)
  })
  const handoffFallback = makeBot({
    id: 'bot-handoff-fallback',
    name: 'Handoff Fallback',
    liveState: 'working',
    recentNonHomeChat: {
      sessionId: 'chat-handoff-fallback',
      chatId: 'chat-handoff-fallback',
      title: 'Handoff do item 170',
      hostId: 'local',
      contextPct: 5,
      roundsCount: 0,
      activityAtMs: NOW - 60_000,
      lastActivityAtMs: NOW - 60_000,
      activityAt: brt(NOW - 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    },
    lastActivityAtMs: NOW - 60_000,
    lastActivityAt: brt(NOW - 60_000)
  })
  const directNoMeta = makeBot({
    id: 'bot-direct-nometa',
    name: 'Direct No Meta',
    liveState: 'working',
    recentNonHomeChat: {
      sessionId: 'chat-direct-nometa',
      chatId: 'chat-direct-nometa',
      title: 'Chat sem métricas',
      hostId: 'local',
      roundsCount: 0,
      isActive: true,
      isRunning: true,
      status: 'active'
    }
  })
  const roundsOnly = makeBot({
    id: 'bot-rounds-only',
    name: 'Rounds Only',
    liveState: 'working',
    recentNonHomeChat: {
      sessionId: 'chat-rounds-only',
      chatId: 'chat-rounds-only',
      title: 'Chat só rodadas',
      hostId: 'local',
      roundsCount: 4,
      activityAtMs: NOW - 60_000,
      lastActivityAtMs: NOW - 60_000,
      activityAt: brt(NOW - 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    },
    lastActivityAtMs: NOW - 60_000,
    lastActivityAt: brt(NOW - 60_000)
  })
  return {
    generatedAtMs: NOW,
    revision: 170,
    bots: [sender, orcaDev, directBot, orphanBot, handoffOnly, handoffFallback, directNoMeta, roundsOnly],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 4,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

async function mountItem170(tag: string): Promise<ReturnType<typeof createDom>> {
  const dom = createDom(item170Snapshot())
  await mountPanelFrameFresh(tag)
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return dom
}

test('Item 170: chat-pai Handoff roxo acima de múltiplos workers filhos com conector vertical roxo', async () => {
  const dom = await mountItem170('item170-handoff-parent')
  try {
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-orca-dev')
    assert.ok(card.includes('data-chat-node="recent:bot-orca-dev" data-chat-kind="handoff" data-chat-source="recent"'))
    assert.ok(card.includes('bot-chat-parent-handoff'))
    assert.equal(card.includes('Handoff ·'), false)
    assert.equal(card.includes('bot-secondary-chat-tag'), false)
    assert.ok(card.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-static"'))
    assert.ok(card.includes('Revisar item 169'))
    assert.ok(card.includes('ctx 5% · 7r'))
    assert.ok(card.includes('· há 5m'))
    assert.equal(card.includes('○ '), false)
    assert.ok(card.includes('class="avatar chat-origin-avatar"'))
    assert.ok(card.includes('data-chat-origin-bot="bot-team-lead"'))
    assert.ok(card.includes('src="../assets/bot-mascots/A1.svg"'))
    assert.ok(card.includes('<div class="bot-chat-children" data-chat-children="recent:bot-orca-dev" data-chat-kind="handoff">'))
    const rowPos = card.indexOf('bot-secondary-chat-row')
    const connectorPos = card.indexOf('data-chat-children="recent:bot-orca-dev"')
    const childAPos = card.indexOf('data-thread-key="ctx_h1"')
    const childBPos = card.indexOf('data-thread-key="ctx_h2"')
    assert.ok(rowPos >= 0 && rowPos < connectorPos)
    assert.ok(connectorPos < childAPos && childAPos < childBPos)
    assert.equal((card.match(/data-thread-key="ctx_h1"/g) ?? []).length, 1)
    assert.equal((card.match(/data-thread-key="ctx_h2"/g) ?? []).length, 1)
    assert.equal((card.match(/class="bot-secondary-chat-row /g) ?? []).length, 1)
    assert.equal((card.match(/class="bot-chat-child[ "]/g) ?? []).length, 2)
    assert.ok(card.includes('<div class="bot-chat-child" data-chat-child="ctx_h1" data-dom-key="chat-child:ctx_h1" data-tree-tone="healthy">'))
    assert.ok(card.includes('<div class="bot-chat-child is-last" data-chat-child="ctx_h2" data-dom-key="chat-child:ctx_h2" data-tree-tone="alert">'))
    assert.ok(card.includes('<span class="bot-chat-dot" data-tree-dot="healthy" data-dom-key="chat-dot:ctx_h1" aria-hidden="true"></span>'))
    assert.ok(card.includes('<span class="bot-chat-dot" data-tree-dot="alert" data-dom-key="chat-dot:ctx_h2" aria-hidden="true"></span>'))
    assert.ok(card.includes('class="thread st-worker-active is-worker-active is-worker-linked" data-dom-key="thread:ctx_h1"'))
    const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
    assert.match(
      css,
      /\.bot-secondary-chat-row\[data-chat-kind="handoff"\] \.chat-origin-avatar\s*\{[^}]*var\(--tf-bot-handoff\)/s
    )
    assert.match(
      css,
      /\.bot-chat-children\[data-chat-kind="handoff"\]\s*\{[^}]*--tf-tree-wire: color-mix\(in srgb, var\(--tf-bot-handoff\) 55%, transparent\)/s
    )
    assert.match(
      css,
      /\.bot-secondary-chat-row\.bot-chat-parent-handoff\s*\{[^}]*border: 1px solid color-mix\(in srgb, var\(--tf-bot-handoff\) 38%, var\(--tf-border\)\)/s
    )
    assert.match(
      css,
      /\.bot-secondary-chat-row\.bot-chat-parent-chat\s*\{[^}]*border: 1px solid color-mix\(in srgb, var\(--tf-bot-chat\) 38%, var\(--tf-border\)\)/s
    )
    assert.match(css, /\.bot-chat-child::before\s*\{[^}]*width: 1\.5px;/s)
    assert.match(css, /\.bot-chat-child\.is-last::before\s*\{[^}]*height: 18px;/s)
    assert.match(css, /\.bot-chat-child::after\s*\{[^}]*width: 16px;/s)
    assert.match(css, /\.bot-chat-dot\s*\{[^}]*background: var\(--tf-tree-dot-color, var\(--tf-tree-dot-healthy\)\);/s)
  } finally {
    dom.dispose()
  }
})

test('Item 170: chat direto azul acima de worker filho com conector vertical azul', async () => {
  const dom = await mountItem170('item170-direct-parent')
  try {
    const card = sliceCard(dom.root.innerHTML, 'bot-direct-chat')
    assert.ok(card.includes('data-chat-kind="chat" data-chat-source="recent"'))
    assert.ok(card.includes('bot-chat-parent-chat'))
    assert.ok(card.includes('<span class="bot-secondary-chat-tag">Chat</span>'))
    assert.ok(card.includes('Nova tarefa direta'))
    assert.ok(card.includes('ctx 12% · 3r'))
    assert.ok(card.includes('· agora'))
    assert.equal(card.includes('○ '), false)
    assert.ok(card.includes('<div class="bot-chat-children" data-chat-children="recent:bot-direct-chat" data-chat-kind="chat">'))
    const connectorPos = card.indexOf('data-chat-children="recent:bot-direct-chat"')
    const childPos = card.indexOf('data-thread-key="ctx_d1"')
    assert.ok(connectorPos >= 0 && connectorPos < childPos)
    assert.equal((card.match(/data-thread-key="ctx_d1"/g) ?? []).length, 1)
    assert.ok(card.includes('<div class="bot-chat-child is-last" data-chat-child="ctx_d1" data-dom-key="chat-child:ctx_d1" data-tree-tone="healthy">'))
    assert.ok(card.includes('<span class="bot-chat-dot" data-tree-dot="healthy" data-dom-key="chat-dot:ctx_d1" aria-hidden="true"></span>'))
    assert.equal(card.includes('data-tree-tone="alert"'), false)
    const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
    assert.match(
      css,
      /\.bot-chat-children\[data-chat-kind="chat"\]\s*\{[^}]*--tf-tree-wire: color-mix\(in srgb, var\(--tf-bot-chat\) 55%, transparent\)/s
    )
  } finally {
    dom.dispose()
  }
})

test('Item 173: worker filho com cache miss acende dot âmbar e alerta o subcard mesmo com contexto baixo', async () => {
  const snapshot = item170Snapshot()
  const orcaDev = snapshot.bots.find((bot) => bot.id === 'bot-orca-dev')!
  const workerB = orcaDev.activeWorkers.find((worker) => worker.dispatchId === 'ctx_h2')!
  workerB.modelContextLimit = 1_000_000
  workerB.rounds = { ...rounds([30_000, 50_000], NOW - 60_000), missCount: 1 }
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item173-cache-miss')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const card = sliceCard(dom.root.innerHTML, 'bot-orca-dev')
    assert.ok(card.includes('<div class="bot-chat-child is-last" data-chat-child="ctx_h2" data-dom-key="chat-child:ctx_h2" data-tree-tone="alert">'))
    assert.ok(card.includes('<span class="bot-chat-dot" data-tree-dot="alert" data-dom-key="chat-dot:ctx_h2" aria-hidden="true"></span>'))
    assert.ok(card.includes('<div class="bot-chat-child" data-chat-child="ctx_h1" data-dom-key="chat-child:ctx_h1" data-tree-tone="healthy">'))
    assert.ok(card.includes('<span class="bot-chat-dot" data-tree-dot="healthy" data-dom-key="chat-dot:ctx_h1" aria-hidden="true"></span>'))
  } finally {
    dom.dispose()
  }
})

test('Item 170: worker da Home/sem chat-pai não cria barra-pai falsa nem conector vazio', async () => {
  const dom = await mountItem170('item170-orphan')
  try {
    const card = sliceCard(dom.root.innerHTML, 'bot-home-orphan')
    assert.ok(card.includes('data-thread-key="ctx_orphan"'))
    assert.ok(card.includes('Worker da Home'))
    assert.equal(card.includes('bot-secondary-chat-row'), false)
    assert.equal(card.includes('bot-chat-children'), false)
    assert.equal(card.includes('bot-chat-child'), false)
    assert.equal(card.includes('bot-chat-dot'), false)
    assert.equal(card.includes('data-tree-tone'), false)
    assert.equal(card.includes('data-tree-dot'), false)
    assert.equal(card.includes('data-chat-parent'), false)
    assert.equal(card.includes('data-chat-kind'), false)
    assert.ok(card.includes('data-recent-chat-slot="bot-home-orphan"></div>'))
  } finally {
    dom.dispose()
  }
})

test('Item 170: chats Handoff/diretos sem workers usam a mesma barra compacta sem conector vazio', async () => {
  const dom = await mountItem170('item170-no-children')
  try {
    const html = dom.root.innerHTML
    const handoffOnly = sliceCard(html, 'bot-handoff-only')
    assert.equal(handoffOnly.includes('Handoff ·'), false)
    assert.equal(handoffOnly.includes('bot-secondary-chat-tag'), false)
    assert.ok(handoffOnly.includes('bot-secondary-chat-origin-static'))
    assert.ok(handoffOnly.includes('Handoff sem workers'))
    assert.ok(handoffOnly.includes('ctx 8% · 2r'))
    assert.ok(handoffOnly.includes('· há 2m'))
    assert.equal(handoffOnly.includes('○ '), false)
    assert.equal(handoffOnly.includes('bot-chat-children'), false)
    assert.equal(handoffOnly.includes('bot-chat-child'), false)
    assert.equal(handoffOnly.includes('bot-chat-dot'), false)
    assert.equal((handoffOnly.match(/class="bot-secondary-chat-row /g) ?? []).length, 1)

    const fallback = sliceCard(html, 'bot-handoff-fallback')
    assert.ok(fallback.includes('data-chat-kind="handoff"'))
    assert.equal(fallback.includes('bot-secondary-chat-tag'), false)
    assert.equal(fallback.includes('Handoff ·'), false)
    assert.ok(fallback.includes('ctx 5%'))
    assert.equal(fallback.includes('4r'), false)
    assert.equal(fallback.includes('bot-chat-children'), false)
    assert.equal(fallback.includes('NaN'), false)
    assert.equal(fallback.includes('undefined'), false)

    const noMeta = sliceCard(html, 'bot-direct-nometa')
    assert.ok(noMeta.includes('data-chat-kind="chat"'))
    assert.ok(noMeta.includes('<span class="bot-secondary-chat-tag">Chat</span>'))
    assert.ok(noMeta.includes('· agora'))
    assert.equal(noMeta.includes('bot-secondary-chat-meta'), false)
    assert.equal(noMeta.includes('NaN'), false)
    assert.equal(noMeta.includes('undefined'), false)
    assert.equal(noMeta.includes('○ '), false)
    assert.equal(noMeta.includes('bot-chat-children'), false)
    assert.equal(/\b\d+r\b/.test(noMeta), false)

    const roundsOnly = sliceCard(html, 'bot-rounds-only')
    assert.ok(roundsOnly.includes('ctx — · 4r'))
    assert.equal(roundsOnly.includes('NaN'), false)
    assert.equal(roundsOnly.includes('undefined'), false)
    assert.equal(roundsOnly.includes('○ '), false)
    assert.equal(roundsOnly.includes('bot-chat-children'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 170: patchTelemetryDom preserva Tools, ctx/Gráfico e Tarefas dos workers filhos', async () => {
  const initial = item170Snapshot()
  const dom = createDom(initial)
  try {
    await mountPanelFrameFresh('item170-patch')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    clickDom(dom, { toggleThreadChart: 'ctx_h1' })
    clickDom(dom, { toggleToolLog: 'ctx_h1' })
    clickDom(dom, { toggleThreadTasks: 'worker:ctx_h1' })
    const expandedHtml = dom.root.innerHTML
    assert.equal(expandedHtml.includes('data-toggle-thread="ctx_h1"'), false)
    assert.equal(sliceThread(expandedHtml, 'ctx_h1').includes('thread-body'), false)
    assert.ok(expandedHtml.includes('data-thread-chart-panel="ctx_h1"'))
    assert.ok(expandedHtml.includes('data-toggle-thread-chart="ctx_h1" aria-expanded="true"'))
    assert.ok(expandedHtml.includes('thread-tool-log:ctx_h1'))
    assert.ok(expandedHtml.includes('data-toggle-tool-log="ctx_h1" aria-expanded="true"'))
    assert.ok(expandedHtml.includes('data-toggle-thread-tasks="worker:ctx_h1" aria-expanded="true"'))
    assert.ok(expandedHtml.includes('data-chat-children="recent:bot-orca-dev"'))
    assert.ok(
      expandedHtml.indexOf('data-chat-children="recent:bot-orca-dev"') <
        expandedHtml.indexOf('data-thread-key="ctx_h1"')
    )

    const next = JSON.parse(JSON.stringify(initial)) as TelemetrySnapshot
    next.generatedAtMs = NOW + 5_000
    next.bots.find((bot) => bot.id === 'bot-orca-dev')!.recentNonHomeChat!.title =
      'Team lead: Revisar item 169 atualizado'
    dom.emitSnapshot(next)
    const patchedSlot = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-orca-dev').innerHTML
    assert.ok(patchedSlot.includes('Revisar item 169 atualizado'))
    assert.equal(patchedSlot.includes('Revisar item 169</span>'), false)
    assert.equal(patchedSlot.includes('Handoff ·'), false)
    assert.equal(patchedSlot.includes('bot-secondary-chat-tag'), false)
    assert.ok(patchedSlot.includes('bot-secondary-chat-origin-static'))
    assert.ok(patchedSlot.includes('ctx 5% · 7r'))
    const patched = sliceCard(dom.root.innerHTML, 'bot-orca-dev')
    assert.equal(dom.root.innerHTML, expandedHtml)
    assert.equal(patched.includes('data-toggle-thread="ctx_h1"'), false)
    assert.equal(sliceThread(patched, 'ctx_h1').includes('thread-body'), false)
    assert.ok(patched.includes('data-chat-children="recent:bot-orca-dev"'))
    assert.ok(patched.includes('data-thread-key="ctx_h1"'))
    assert.ok(patched.includes('data-thread-key="ctx_h2"'))
    assert.ok(patched.includes('data-thread-chart-panel="ctx_h1"'))
    assert.ok(patched.includes('data-toggle-thread-chart="ctx_h1" aria-expanded="true"'))
    assert.ok(patched.includes('thread-tool-log:ctx_h1'))
    assert.ok(patched.includes('data-toggle-tool-log="ctx_h1" aria-expanded="true"'))
    assert.ok(patched.includes('data-toggle-thread-tasks="worker:ctx_h1" aria-expanded="true"'))
    assert.ok(patched.includes('task-checklist-card'))
    assert.equal((patched.match(/data-thread-key="ctx_h1"/g) ?? []).length, 1)
    assert.equal((patched.match(/class="bot-secondary-chat-row /g) ?? []).length, 1)
  } finally {
    dom.dispose()
  }
})

test('Item 167: summaryOnly ou steps vazio vira badge estático sem button, caret ou cartão de checklist', async () => {
  const snapshot = item167Snapshot()
  const worker = snapshot.bots
    .flatMap((bot) => bot.activeWorkers)
    .find((entry) => entry.dispatchId === 'ctx_click_worker')!
  worker.tasks = item151Checklist(
    [
      ['Abrir subcard', 'done'],
      ['Validar gráfico Base + Δ', 'in_progress'],
      ['Reportar evidência', 'pending']
    ],
    { summaryOnly: true }
  )
  const dom = createDom(snapshot)
  await mountPanelFrameFresh('item167-tasks-static')
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  try {
    let html = sliceThread(dom.root.innerHTML, 'ctx_click_worker')
    assert.equal(html.includes('data-toggle-thread-tasks'), false)
    assert.equal(html.includes('<button type="button" class="thread-tasks-toggle'), false)
    assert.equal(/class="thread-tasks-toggle is-static"[^>]*aria-expanded/.test(html), false)
    assert.ok(html.includes('class="thread-tasks-toggle is-static"'))
    assert.ok(html.includes('☑ 1/3'))
    assert.ok(html.includes('Resumo compactado pelo orçamento do snapshot'))
    assert.equal(html.includes('task-checklist-card'), false)

    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    next.revision = snapshot.revision + 1
    next.bots
      .flatMap((bot) => bot.activeWorkers)
      .find((entry) => entry.dispatchId === 'ctx_click_worker')!.tasks = {
      done: 0,
      total: 2,
      steps: []
    }
    dom.emitSnapshot(next)
    html = sliceThread(dom.root.innerHTML, 'ctx_click_worker')
    assert.equal(html.includes('data-toggle-thread-tasks'), false)
    assert.equal(html.includes('<button type="button" class="thread-tasks-toggle'), false)
    assert.equal(/class="thread-tasks-toggle is-static"[^>]*aria-expanded/.test(html), false)
    assert.ok(html.includes('☑ 0/2'))
    assert.ok(html.includes('Resumo compactado pelo orçamento do snapshot'))
    assert.equal(html.includes('task-checklist-card'), false)
  } finally {
    dom.dispose()
  }
})

function item175HandoffSnapshot(): TelemetrySnapshot {
  const sender = makeBot({
    id: 'bot-lead-175',
    name: 'Team lead',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#6d28d9'
  })
  const chatId = 'chat-handoff-175'
  const dispatchId = `session:bot-handoff-175:${chatId}`
  const mailPrompt =
    '──── From: Agente Orca (handoff) ────\nSubject: Revisar entrega do item 175\nTrecho complementar util do pedido'
  const sessionBase = item145Worker(
    'bot-handoff-175',
    'Orca-Dev',
    dispatchId,
    'antigravity',
    'Team lead: Revisar entrega do item 175'
  )
  const session: WorkerExecution = {
    ...sessionBase,
    kind: 'session',
    homeChat: false,
    chatId,
    title: 'Team lead: Revisar entrega do item 175',
    fullTitle: 'Team lead: Revisar entrega do item 175',
    prompt: mailPrompt,
    fullPrompt: mailPrompt,
    workspaceId: 'ws-handoff-175',
    workspaceLabel: 'Orca-Dev',
    effort: 'HIGH',
    originSessionId: 'origin-session-175'
  }
  delete (session as { worktreeBranch?: string }).worktreeBranch
  const fallbackSessionBase = item145Worker(
    'bot-handoff-175',
    'Orca-Dev',
    'session:bot-handoff-175:chat-direct-175',
    'antigravity',
    'Chat sem remetente identificavel'
  )
  const fallbackSession: WorkerExecution = {
    ...fallbackSessionBase,
    kind: 'session',
    homeChat: false,
    chatId: 'chat-direct-175',
    title: 'Chat sem remetente identificavel',
    fullTitle: 'Chat sem remetente identificavel',
    prompt: '──── From: Agente Orca (handoff) ────\nSubject: Assunto sem remetente\ncorpo',
    fullPrompt: '──── From: Agente Orca (handoff) ────\nSubject: Assunto sem remetente\ncorpo',
    workspaceId: 'ws-direct-175',
    workspaceLabel: 'Orca-Dev',
    effort: 'HIGH'
  }
  delete (fallbackSession as { worktreeBranch?: string }).worktreeBranch
  const bot = makeBot({
    id: 'bot-handoff-175',
    name: 'Orca-Dev',
    agent: 'antigravity',
    rawAgent: 'antigravity/gemini-4-neon',
    liveProvider: 'antigravity',
    modelLabel: 'Antigravity · gemini-4-neon',
    effort: 'HIGH',
    liveState: 'working',
    chatRounds: item145CleanSeries(),
    chatTelemetryAvailable: true,
    hasLocalTelemetry: true,
    modelContextLimit: 1_000_000,
    activeWorkers: [session, fallbackSession],
    recentNonHomeChat: {
      sessionId: chatId,
      chatId,
      title: 'Team lead: Revisar entrega do item 175',
      hostId: 'local',
      contextPct: 8,
      roundsCount: 2,
      activityAtMs: NOW - 5_000,
      lastActivityAtMs: NOW - 5_000,
      activityAt: brt(NOW - 5_000),
      isActive: true,
      isRunning: true,
      status: 'active',
      originSessionId: 'origin-session-175'
    },
    lastActivityAtMs: NOW - 5_000,
    lastActivityAt: brt(NOW - 5_000)
  })
  const directBot = makeBot({
    id: 'bot-direct-175',
    name: 'Direto-175',
    liveState: 'working',
    chatRounds: item145CleanSeries(),
    recentNonHomeChat: {
      sessionId: 'chat-direct-live-175',
      chatId: 'chat-direct-live-175',
      title: 'Nova tarefa direta 175',
      hostId: 'local',
      contextPct: 10,
      roundsCount: 2,
      activityAtMs: NOW - 4_000,
      lastActivityAtMs: NOW - 4_000,
      activityAt: brt(NOW - 4_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    },
    lastActivityAtMs: NOW - 4_000,
    lastActivityAt: brt(NOW - 4_000)
  })
  return {
    generatedAtMs: NOW,
    revision: 175,
    bots: [sender, bot, directBot],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

test('Item 180: header de Handoff roxo sem bloco Detalhes/Retorno/Pedido abaixo da barra-pai', async () => {
  const snapshot = item175HandoffSnapshot()
  const dom = createDom(snapshot)
  await mountPanelFrameFresh('item175-handoff')
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  try {
    let html = dom.root.innerHTML
    const botCard = sliceCard(html, 'bot-handoff-175')
    assert.ok(botCard.includes('data-activity-tone="handoff"'))
    assert.ok(botCard.includes('● Handoff ativo'))
    assert.ok(botCard.includes('bot-activity-pill-handoff'))
    assert.equal(botCard.includes('● Novo chat ativo'), false)
    const directInitial = sliceCard(html, 'bot-direct-175')
    assert.ok(directInitial.includes('data-activity-tone="chat"'))
    assert.ok(directInitial.includes('● Novo chat ativo'))

    let thread = sliceThread(html, 'session:bot-handoff-175:chat-handoff-175')
    assert.ok(thread.includes('class="bot-secondary-chat-row bot-chat-parent bot-chat-parent-handoff'))
    assert.ok(thread.includes('Revisar entrega do item 175'))
    assert.ok(thread.includes('bot-secondary-chat-origin'))
    assert.equal(thread.includes('thread-session-toggle'), false)
    assert.equal(thread.includes('thread-session-details'), false)
    assert.equal(thread.includes('thread-session-extra'), false)
    assert.equal(thread.includes('class="thread-body"'), false)
    assert.equal(thread.includes('pedido-mail'), false)
    assert.equal(thread.includes('pedido-text'), false)
    assert.equal(thread.includes('thread-model'), false)
    assert.equal(thread.includes('🌿'), false)
    assert.equal(thread.includes('thread-ws'), false)

    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    next.revision = 176
    next.generatedAtMs = NOW + 5_000
    const nextBot = next.bots.find((entry) => entry.id === 'bot-handoff-175')!
    const nextSession = nextBot.activeWorkers.find(
      (entry) => entry.dispatchId === 'session:bot-handoff-175:chat-handoff-175'
    )!
    nextSession.worktreeBranch = 'feat/item175-handoff'
    nextSession.modelLabel = 'OpenCode Go · deepseek-v4.1-flash'
    nextSession.effort = 'MAX'
    const nextDirect = next.bots.find((entry) => entry.id === 'bot-direct-175')!
    nextDirect.recentNonHomeChat!.title = 'Team lead: Handoff ativo do item 175'
    dom.emitSnapshot(next)
    html = dom.root.innerHTML
    const directPatched = sliceCard(html, 'bot-direct-175')
    assert.ok(directPatched.includes('data-activity-tone="handoff"'))
    assert.ok(directPatched.includes('● Handoff ativo'))
    assert.ok(directPatched.includes('bot-activity-pill-handoff'))
    assert.equal(directPatched.includes('● Novo chat ativo'), false)
    thread = sliceThread(html, 'session:bot-handoff-175:chat-handoff-175')
    assert.equal(thread.includes('thread-session-toggle'), false)
    assert.equal(thread.includes('thread-body'), false)
    assert.equal(thread.includes('pedido-mail'), false)
    assert.equal(thread.includes('thread-model'), false)
    assert.equal(thread.includes('feat/item175-handoff'), false)

    const fallbackThread = sliceThread(html, 'session:bot-handoff-175:chat-direct-175')
    assert.ok(fallbackThread.includes('chat-origin-avatar-fallback'))
    assert.equal(fallbackThread.includes('pedido-mail'), false)
    assert.equal(fallbackThread.includes('thread-session-toggle'), false)
    assert.equal(fallbackThread.includes('thread-body'), false)
  } finally {
    dom.dispose()
  }
})

function item175TruncatedHandoffSnapshot(options: {
  title: string
  prompt: string
  promptTruncated?: string
}): TelemetrySnapshot {
  const chatId = 'chat-handoff-175'
  const dispatchId = `session:bot-orca-dev-175:${chatId}`
  const sessionBase = item145Worker(
    'bot-orca-dev-175',
    'Orca-Dev',
    dispatchId,
    'antigravity',
    options.title
  )
  const session: WorkerExecution = {
    ...sessionBase,
    kind: 'session',
    homeChat: false,
    chatId,
    title: options.title,
    fullTitle: options.title,
    prompt: options.promptTruncated ?? options.prompt,
    fullPrompt: options.prompt,
    workspaceId: 'ws-handoff-175',
    workspaceLabel: 'Orca-Dev',
    effort: 'HIGH',
    originSessionId: 'origin-session-175'
  }
  delete (session as { worktreeBranch?: string }).worktreeBranch
  const bot = makeBot({
    id: 'bot-orca-dev-175',
    name: 'Orca-Dev',
    agent: 'antigravity',
    rawAgent: 'antigravity/gemini-4-neon',
    liveProvider: 'antigravity',
    modelLabel: 'Antigravity · gemini-4-neon',
    effort: 'HIGH',
    liveState: 'working',
    chatRounds: item145CleanSeries(),
    chatTelemetryAvailable: true,
    hasLocalTelemetry: true,
    modelContextLimit: 1_000_000,
    activeWorkers: [session]
  })
  return {
    generatedAtMs: NOW,
    revision: 175,
    bots: [bot],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

async function mountItem175TruncatedHandoff(
  tag: string,
  options: { title: string; prompt: string; promptTruncated?: string }
): Promise<{ dom: ReturnType<typeof createDom>; thread: () => string }> {
  const snapshot = item175TruncatedHandoffSnapshot(options)
  const dom = createDom(snapshot)
  await mountPanelFrameFresh(tag)
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return {
    dom,
    thread: () => sliceThread(dom.root.innerHTML, 'session:bot-orca-dev-175:chat-handoff-175')
  }
}

test('Item 180: chat de Handoff com prompt/assunto longo mantém a barra-pai sem bloco Pedido/Detalhes', async () => {
  const { dom, thread } = await mountItem175TruncatedHandoff('item175-truncated-live', {
    title: 'Orca-Dev: Item 175: Validacao PR #71 (Team Flow Cockpit — Handoff ativo…',
    prompt:
      '──── From: ORCA_SESSION_ID:3EAA4CEA-12B1-48AC-B99D-DF14E626B650 (orca_session_id:3eaa4cea-12b1-48ac-b99d-df14e626b650) (handoff) ──── Subject: Item 175: Validacao PR #71 (Team Flow Cockpit — Handoff a'
  })
  try {
    const html = thread()
    assert.ok(html.includes('class="bot-secondary-chat-row bot-chat-parent bot-chat-parent-handoff'))
    assert.ok(html.includes('Validacao PR #71'))
    assert.equal(html.includes('pedido-mail'), false)
    assert.equal(html.includes('pedido-text'), false)
    assert.equal(html.includes('thread-pedido'), false)
    assert.equal(html.includes('thread-session-toggle'), false)
    assert.equal(html.includes('thread-session-details'), false)
    assert.equal(html.includes('thread-body'), false)
    assert.equal(html.includes('▸ Detalhes'), false)
    assert.equal(html.includes('▸ Retorno'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 180: chat de Handoff com acentos no assunto não renderiza Pedido/Detalhes', async () => {
  const { dom, thread } = await mountItem175TruncatedHandoff('item175-accented-prefix', {
    title: 'Orca-Dev: Ação  com   acentos',
    prompt: 'Ação com acentos Complemento real'
  })
  try {
    const html = thread()
    assert.ok(html.includes('bot-chat-parent-handoff'))
    assert.equal(html.includes('class="pedido-text"'), false)
    assert.equal(html.includes('Complemento real'), false)
    assert.equal(html.includes('thread-body'), false)
    assert.equal(html.includes('thread-session-toggle'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 176: barra-pai de Handoff sem pill textual, avatar de origem clicável e sem caret órfão', async () => {
  const snapshot = item175HandoffSnapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-handoff-175')!
  const session = bot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  delete (session as { prompt?: string }).prompt
  delete (session as { fullPrompt?: string }).fullPrompt
  delete (session as { worktreeBranch?: string }).worktreeBranch
  session.originSessionId = '44444444-4444-4444-8444-444444444444'
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item176-handoff-clean')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-handoff-175')
    const thread = sliceThread(html, session.dispatchId)
    assert.ok(thread.includes('data-chat-kind="handoff"'))
    assert.ok(thread.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-link"'))
    assert.ok(thread.includes('data-open-origin-chat="1"'))
    assert.ok(thread.includes('title="Abrir chat de origem: Team lead"'))
    assert.ok(thread.includes('aria-label="Abrir chat de origem: Team lead"'))
    assert.ok(thread.includes('class="bot-secondary-chat-link'))
    assert.equal(thread.includes('bot-secondary-chat-tag'), false)
    assert.equal(thread.includes('Handoff ·'), false)
    assert.ok(thread.includes('bot-secondary-chat-time'))
    assert.equal(card.includes('Handoff ·'), false)
    assert.equal(card.includes('bot-chat-children'), false)
    assert.equal(thread.includes('thread-session-toggle'), false)
    assert.equal(thread.includes('thread-session-extra'), false)
    assert.equal(thread.includes('thread-session-details'), false)
    assert.equal(thread.includes('thread-body'), false)
    assert.equal(thread.includes('pedido-mail'), false)
    assert.equal(thread.includes('▸'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 176: BOTS DO TIME não renderiza faixa redundante Em handoff (N)', async () => {
  const snapshot = item170Snapshot()
  snapshot.edges = [
    {
      id: 'edge-176-active',
      fromBotId: 'bot-team-lead',
      toBotId: 'bot-orca-dev',
      kind: 'handoff',
      active: true,
      label: 'Revisar item 169'
    }
  ]
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item176-no-handoffs-bar')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    assert.ok(html.includes('data-dom-key="bots-grid"'))
    assert.equal(html.includes('handoffs-bar'), false)
    assert.equal(html.includes('Em handoff ('), false)
    assert.equal(html.includes('In handoff ('), false)
    assert.equal(html.includes('handoff-item-badge'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 176: L1 do worker exibe só status do worker, status do item fica na L2 e árvore tem 1 dot por filho', async () => {
  const snapshot = item170Snapshot()
  const orcaDev = snapshot.bots.find((bot) => bot.id === 'bot-orca-dev')!
  const workerA = orcaDev.activeWorkers.find((worker) => worker.dispatchId === 'ctx_h1')!
  workerA.state = 'succeeded'
  workerA.rawState = 'succeeded'
  snapshot.items = [
    {
      number: 169,
      title: 'Validar entrega do item 169',
      ownerBotId: 'bot-orca-dev',
      ownerBotName: 'Orca-Dev',
      currentStage: 'release',
      nextStepLabel: 'Aguardar revisão',
      status: 'waiting',
      progressPct: 100,
      linkedDispatches: ['ctx_h1'],
      createdAtMs: NOW - 10 * 60_000,
      updatedAtMs: NOW - 60_000
    }
  ]
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item176-worker-l1')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-orca-dev')
    const thread = sliceThread(html, 'ctx_h1')
    const l1Start = thread.indexOf('class="thread-row thread-row-1"')
    const l2Start = thread.indexOf('class="thread-row thread-row-2"')
    const l3Start = thread.indexOf('class="thread-row thread-row-3"')
    assert.ok(l1Start >= 0 && l2Start > l1Start && l3Start > l2Start)
    const row1 = thread.slice(l1Start, l2Start)
    const row2 = thread.slice(l2Start, l3Start)
    assert.ok(row1.includes('thread-state'))
    assert.ok(row1.includes('Concluído'))
    const meta = /<div class="thread-row-meta thread-head-meta">([\s\S]*?)<\/div>/.exec(row1)
    assert.ok(meta)
    assert.ok(meta![1].includes('thread-state'))
    assert.equal(meta![1].includes('thread-review-status'), false)
    assert.equal(meta![1].includes('Aguardando'), false)
    assert.equal(row1.includes('thread-head-badges'), false)
    assert.equal(row2.includes('thread-review-status'), false)
    assert.equal(row2.includes('Aguardando'), false)
    assert.ok(thread.includes('class="thread st-done is-worker-linked"'))
    assert.equal((card.match(/data-dom-key="chat-dot:ctx_h1"/g) ?? []).length, 1)
    assert.equal((card.match(/data-dom-key="chat-dot:ctx_h2"/g) ?? []).length, 1)
    assert.equal((card.match(/class="bot-chat-dot"/g) ?? []).length, 2)
    const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
    assert.match(css, /\.bot-chat-children \.thread\.is-worker-linked::before\s*\{[^}]*display:\s*none;/s)
  } finally {
    dom.dispose()
  }
})

test('Item 179: Tarefas do chat-pai recente ficam dentro da barra-pai antes dos workers e sem duplicar abaixo', async () => {
  const snapshot = item170Snapshot()
  const orcaDev = snapshot.bots.find((bot) => bot.id === 'bot-orca-dev')!
  orcaDev.recentNonHomeChat!.tasks = item151Checklist([
    ['Abrir arquivo', 'done'],
    ['Implementar painel', 'in_progress'],
    ['Validar árvore', 'pending'],
    ['Rodar testes', 'pending'],
    ['Reportar entrega', 'pending']
  ])
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item176-tasks-aligned')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const card = sliceCard(dom.root.innerHTML, 'bot-orca-dev')
    assert.ok(card.includes('data-chat-children="recent:bot-orca-dev"'))
    const barPos = card.indexOf('bot-chat-parent-handoff')
    const detailsPos = card.indexOf('data-chat-parent-tasks="chat-handoff-170"')
    const childrenPos = card.indexOf('data-chat-children="recent:bot-orca-dev"')
    const childPos = card.indexOf('data-chat-child="ctx_h1"')
    assert.ok(barPos >= 0 && detailsPos > barPos, 'Tarefas deve ficar dentro da barra-pai')
    assert.ok(detailsPos < childrenPos, 'Tarefas deve vir antes de .bot-chat-children')
    assert.ok(childrenPos < childPos)
    assert.ok(card.includes('data-chat-parent-tasks-kind="handoff"'))
    assert.ok(card.includes('Implementar painel'))
    assert.ok(card.includes('1/5'))
    assert.equal(card.includes('task-checklist-slot bot-chat-tasks-aligned'), false)
    assert.equal((card.match(/data-chat-parent-tasks="/g) ?? []).length, 1)
  } finally {
    dom.dispose()
  }
})

test('Item 179: Tarefas do chat-pai sem worker e da sessão com filho ficam na barra-pai e não duplicam abaixo', async () => {
  const snapshot = item170Snapshot()
  const handoffOnly = snapshot.bots.find((bot) => bot.id === 'bot-handoff-only')!
  handoffOnly.recentNonHomeChat!.tasks = item151Checklist([['Tarefa única', 'pending']])
  const sessionSnapshot = item175HandoffSnapshot()
  const handoffBot = sessionSnapshot.bots.find((bot) => bot.id === 'bot-handoff-175')!
  const session = handoffBot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  session.tasks = item151Checklist([['Abrir check', 'done'], ['Validar etapa', 'in_progress']])
  handoffBot.activeWorkers.push({
    ...item145Worker('bot-handoff-175', 'Orca-Dev', 'ctx_child_175', 'opencode', 'Worker filho'),
    creatorSessionId: 'chat-handoff-175'
  })
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item176-tasks-alone')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const alone = sliceCard(dom.root.innerHTML, 'bot-handoff-only')
    assert.ok(alone.includes('data-chat-parent-tasks="chat-handoff-only"'))
    assert.ok(alone.includes('data-chat-parent-tasks-kind="handoff"'))
    assert.ok(alone.includes('Tarefa única'))
    assert.ok(alone.includes('0/1'))
    assert.equal(alone.includes('data-task-checklist-slot="bot-chat:chat-handoff-only"'), false)
    assert.equal(alone.includes('bot-chat-tasks-aligned'), false)
  } finally {
    dom.dispose()
  }
  const sessionDom = createDom(sessionSnapshot)
  try {
    await mountPanelFrameFresh('item176-tasks-session')
    for (let turn = 0; turn < 10 && !sessionDom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = sessionDom.root.innerHTML
    const card = sliceCard(html, 'bot-handoff-175')
    const barPos = card.indexOf('bot-chat-parent-handoff')
    const detailsPos = card.indexOf('data-chat-parent-tasks="chat-handoff-175"')
    const childrenPos = card.indexOf(`data-chat-children="${session.dispatchId}"`)
    const childIndex = card.indexOf('data-chat-child="ctx_child_175"')
    assert.ok(barPos >= 0 && detailsPos > barPos)
    assert.ok(detailsPos < childrenPos)
    assert.ok(childrenPos < childIndex)
    assert.ok(card.includes('Validar etapa'))
    assert.ok(card.includes('1/2'))
    assert.equal(
      card.includes('data-task-checklist-slot="worker:session:bot-handoff-175:chat-handoff-175"'),
      false
    )
    assert.equal(card.includes('bot-chat-tasks-aligned'), false)
    assert.equal(card.includes('thread-tasks-toggle'), false)
    const childThread = sliceThread(html, 'ctx_child_175')
    assert.ok(childThread.includes('is-worker-linked'))
  } finally {
    sessionDom.dispose()
  }
})

function item177OrderSnapshot(): TelemetrySnapshot {
  const snapshot = item175HandoffSnapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-handoff-175')!
  const session = bot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  session.tasks = item151Checklist([
    ['Abrir fixtures', 'done'],
    ['Validar ordem da árvore', 'in_progress'],
    ['Fechar estágio', 'pending']
  ])
  const child: WorkerExecution = {
    ...item145Worker('bot-handoff-175', 'Orca-Dev', 'ctx_child_177', 'opencode', 'Worker filho 177'),
    creatorSessionId: 'chat-handoff-175',
    itemNumber: 177
  }
  bot.activeWorkers.push(child)
  return snapshot
}

test('Item 177/179/180: chat-pai mantém Tarefas na barra → workers e patch preserva ordem sem bloco Detalhes/Retorno', async () => {
  const snapshot = item177OrderSnapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-handoff-175')!
  const session = bot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item177-tree-order')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const assertOrder = (html: string): void => {
      const card = sliceCard(html, 'bot-handoff-175')
      const barPos = card.indexOf('bot-chat-parent-handoff')
      const detailsPos = card.indexOf('data-chat-parent-tasks="chat-handoff-175"')
      const childrenPos = card.indexOf(`data-chat-children="${session.dispatchId}"`)
      const childPos = card.indexOf('data-chat-child="ctx_child_177"')
      assert.ok(barPos >= 0, 'barra-pai presente')
      assert.ok(detailsPos > barPos, 'Tarefas do chat-pai dentro da barra-pai')
      assert.ok(childrenPos > detailsPos, '.bot-chat-children depois da barra-pai com Tarefas')
      assert.ok(childPos > childrenPos, 'worker filho dentro de .bot-chat-children')
      const between = card.slice(barPos, childrenPos)
      assert.ok(between.includes('bot-chat-parent-tasks'))
      assert.equal(between.includes('task-checklist-slot'), false)
      assert.equal(between.includes('thread-body'), false)
      assert.equal(between.includes('pedido-mail'), false)
      assert.equal(card.includes(`data-dom-key="thread-body:${session.dispatchId}"`), false)
      assert.equal(card.includes('thread-session-toggle'), false)
      assert.equal(card.includes('thread-session-details'), false)
      assert.equal(card.includes('thread-session-extra'), false)
      assert.equal(card.includes('pedido-mail'), false)
      assert.equal(card.includes('pedido-text'), false)
      assert.equal(card.includes('task-checklist-slot bot-chat-tasks-aligned'), false)
      assert.equal((card.match(new RegExp(`data-chat-children="${session.dispatchId}"`, 'g')) ?? []).length, 1)
    }
    assertOrder(dom.root.innerHTML)

    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    next.revision = 177
    next.generatedAtMs = NOW + 5_000
    const nextBot = next.bots.find((entry) => entry.id === 'bot-handoff-175')!
    const nextSession = nextBot.activeWorkers.find(
      (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
    )!
    nextSession.title = 'Team lead: Revisar entrega do item 177'
    nextSession.fullTitle = 'Team lead: Revisar entrega do item 177'
    dom.emitSnapshot(next)
    const patched = dom.root.innerHTML
    assertOrder(patched)
    assert.ok(patched.includes('Worker filho 177'))
  } finally {
    dom.dispose()
  }
})

function item177WorkerReturnSnapshot(): TelemetrySnapshot {
  const snapshot = item175HandoffSnapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-handoff-175')!
  const session = bot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  const workerUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  session.prompt = `──── From: STRUCTWORKER_${workerUuid.toUpperCase()} (structworker_${workerUuid}) (worker_done) ──── Subject: Item 176 Estágio 3 concluído — PR #72 aberto\nEstágio 3 concluído: atualizei fixtures (sem pill Handoff legada, e mantive o restante curto)`
  session.fullPrompt = session.prompt
  const done: WorkerExecution = {
    ...item145Worker('bot-handoff-175', 'Orca-Dev', 'ctx_done_177', 'opencode', 'Worker concluído 177'),
    chatId: 'chat-handoff-175',
    handle: `structworker_${workerUuid}`,
    terminal: `structworker_${workerUuid}`,
    state: 'working',
    rawState: 'working',
    startedAtMs: NOW - 12_000,
    lastOutputAtMs: NOW - 2_000,
    itemNumber: 176,
    toolName: 'read_file',
    toolInput: 'SKILL.md',
    fullToolText: 'read_file: SKILL.md',
    currentTool: 'Read · SKILL.md'
  }
  const running: WorkerExecution = {
    ...item145Worker('bot-handoff-175', 'Orca-Dev', 'ctx_run_177', 'opencode', 'Worker rodando 177'),
    chatId: 'chat-handoff-175',
    state: 'working',
    rawState: 'working',
    startedAtMs: NOW - 12_000,
    lastOutputAtMs: NOW - 1_000,
    itemNumber: 176
  }
  bot.activeWorkers.push(done, running)
  snapshot.items = [
    {
      number: 176,
      title: 'Estágio 3 concluído — PR #72 aberto',
      ownerBotId: 'bot-handoff-175',
      ownerBotName: 'Orca-Dev',
      currentStage: 'release',
      nextStepLabel: 'Aguardando revisão',
      status: 'waiting',
      progressPct: 100,
      linkedDispatches: ['ctx_done_177', 'ctx_run_177'],
      createdAtMs: NOW - 120_000,
      updatedAtMs: NOW - 1_000
    }
  ]
  return snapshot
}

test('Item 177: worker com worker_done no Retorno não fica ativo, mostra Concluído na L1 e item Aguardando só na L2', async () => {
  const snapshot = item177WorkerReturnSnapshot()
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item177-worker-done')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-handoff-175')
    assert.ok(card.includes('⚡ 1 worker ativo'))
    assert.equal(card.includes('⚡ 2 workers ativos'), false)

    const doneThread = sliceThread(html, 'ctx_done_177')
    const doneRow1 = doneThread.slice(
      doneThread.indexOf('class="thread-row thread-row-1"'),
      doneThread.indexOf('class="thread-row thread-row-2"')
    )
    const doneRow2 = doneThread.slice(
      doneThread.indexOf('class="thread-row thread-row-2"'),
      doneThread.indexOf('class="thread-row thread-row-3"')
    )
    assert.ok(doneRow1.includes('thread-state'))
    assert.ok(doneRow1.includes('Concluído'))
    const doneStatePill = /<span class="pill thread-state[^>]*>([\s\S]*?)<\/span>/.exec(doneRow1)?.[1] ?? ''
    assert.ok(doneStatePill.includes('Concluído'))
    assert.equal(doneStatePill.includes('Aguardando'), false)
    assert.equal(doneStatePill.includes('⏳'), false)
    assert.equal(doneStatePill.includes('rodando'), false)
    assert.equal(doneStatePill.includes('Executando'), false)
    assert.equal(doneStatePill.includes('data-relative-kind="elapsed"'), false)
    const doneMeta = /<div class="thread-row-meta thread-head-meta">([\s\S]*?)<\/div>/.exec(doneRow1)?.[1] ?? ''
    assert.ok(doneMeta.includes('thread-state'))
    assert.equal(doneMeta.includes('thread-review-status'), false)
    assert.ok(doneThread.includes('class="thread st-done is-worker-linked"'))
    assert.equal(doneRow2.includes('thread-review-status'), false)
    assert.equal(doneRow2.includes('⏳ Aguardando'), false)
    assert.equal(doneThread.includes('tool-pill'), false)
    assert.equal(doneThread.includes('thread-head-tool'), false)
    assert.equal(doneThread.includes('Lendo'), false)
    assert.equal(doneThread.includes('SKILL.md'), false)

    const runThread = sliceThread(html, 'ctx_run_177')
    const runRow1 = runThread.slice(
      runThread.indexOf('class="thread-row thread-row-1"'),
      runThread.indexOf('class="thread-row thread-row-2"')
    )
    assert.ok(runRow1.includes('● rodando'))
    assert.ok(runRow1.includes('data-relative-kind="elapsed"'))
    assert.equal(runRow1.includes('Concluído'), false)
    assert.ok(runThread.includes('st-worker-active'))
  } finally {
    dom.dispose()
  }
})

async function mountItem177Retorno(
  tag: string,
  options: { sessionTitle: string; prompt: string }
): Promise<{ dom: ReturnType<typeof createDom>; html: () => string }> {
  const snapshot = item175HandoffSnapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-handoff-175')!
  const session = bot.activeWorkers.find(
    (entry) => entry.kind === 'session' && entry.chatId === 'chat-handoff-175'
  )!
  session.title = options.sessionTitle
  session.fullTitle = options.sessionTitle
  session.prompt = options.prompt
  session.fullPrompt = options.prompt
  const dom = createDom(snapshot)
  await mountPanelFrameFresh(tag)
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return { dom, html: () => sliceCard(dom.root.innerHTML, 'bot-handoff-175') }
}

test('Item 180: Retorno worker_done no chat de Handoff não renderiza botão Retorno/Detalhes nem bloco Pedido/Retorno', async () => {
  const { dom, html } = await mountItem177Retorno('item177-retorno-distinct', {
    sessionTitle: 'Team lead: Revisar entrega do item 175',
    prompt:
      '──── From: STRUCTWORKER_BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB (structworker_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb) (worker_done) ──── Subject: Item 176 Estágio 3 concluído — PR #72 aberto\nEstágio 3 concluído: atualizei fixtures (sem pill Handoff legada, e mantive o restante curto)'
  })
  try {
    const card = html()
    assert.ok(card.includes('bot-chat-parent-handoff'))
    assert.ok(card.includes('Revisar entrega do item 175'))
    assert.equal(card.includes('>Retorno</span>'), false)
    assert.equal(card.includes('>worker_done</span>'), false)
    assert.equal(card.includes('thread-session-toggle'), false)
    assert.equal(card.includes('thread-session-toggle-label'), false)
    assert.equal(card.includes('thread-session-details'), false)
    assert.equal(card.includes('thread-session-extra'), false)
    assert.equal(card.includes('class="thread-body"'), false)
    assert.equal(card.includes('pedido-mail'), false)
    assert.equal(card.includes('pedido-text'), false)
    assert.equal(card.includes('PR #72 aberto'), false)
    assert.equal(card.includes('atualizei fixtures'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 180: Retorno longo no chat de Handoff também não renderiza bloco expansível', async () => {
  const longBody = `Estágio 3 concluído: ${'a'.repeat(118)}, resto final longo`
  const truncated = await mountItem177Retorno('item177-retorno-truncate', {
    sessionTitle: 'Team lead: Revisar entrega do item 175',
    prompt:
      `──── From: STRUCTWORKER_CCCCCCCC-CCCC-4CCC-8CCC-CCCCCCCCCCCC (structworker_cccccccc-cccc-4ccc-8ccc-cccccccccccc) (worker_done) ──── Subject: Item 176 Estágio 3 concluído — PR #72 aberto\n${longBody}`
  })
  try {
    const card = truncated.html()
    assert.ok(card.includes('bot-chat-parent-handoff'))
    assert.equal(card.includes('pedido-mail'), false)
    assert.equal(card.includes('pedido-text'), false)
    assert.equal(card.includes('thread-body'), false)
    assert.equal(card.includes('thread-session-toggle'), false)
    assert.equal(card.includes('▸ Retorno'), false)
  } finally {
    truncated.dom.dispose()
  }
})