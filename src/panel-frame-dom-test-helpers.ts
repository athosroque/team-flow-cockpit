import { assert } from 'orca/testing'
import { copyFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { formatBrasiliaDateTime } from './data/view-helpers'
import type { BotNode, SessionTaskChecklist, TaskChecklistStepStatus, TelemetrySnapshot, TokenRoundSeries, TokenUsageSummary, WorkerExecution } from './types'

export const NOW = Date.now() + 3_600_000
export const FOCUS_KEY = 'team-flow-cockpit:focus-mode:v1'
export const SOUL_FULL_ROLE =
  'Contribuir e dar suporte ao Orca e ao team-flow-cockpit diretamente no Windows, com workspaces locais e validações Linux delegadas ao Xeon via --on homelab-backend-tailscale, mantendo entrega verificável, registro de SHA e evidências em cada PR.'
export const SOUL_CLI_TRUNCATED_ROLE = `${SOUL_FULL_ROLE.slice(0, 111)}…`

export function brt(ms: number): string {
  return formatBrasiliaDateTime(ms)
}

export type MockListener = (event: any) => void

export function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

export function attributeMapOf(raw: string): Map<string, string> {
  const attributes = new Map<string, string>()
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw))) attributes.set(match[1], match[2])
  return attributes
}

export class ParsedElement {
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

export interface ParsedSnapshot {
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

export function parseDivSlots(html: string, attribute: string): ParsedElement[] {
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

export function parseVirtualElements(html: string): ParsedSnapshot {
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

export class MockElement {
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

export function tokens(partial: Partial<TokenUsageSummary> = {}): TokenUsageSummary {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    reasoning: 0,
    ...partial
  }
}

export function rounds(contexts: readonly number[], lastAtMs: number): TokenRoundSeries {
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

export function makeBot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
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

export function stage2Snapshot(): TelemetrySnapshot {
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

export function sliceCard(html: string, botId: string): string {
  const marker = `data-bot-card="${botId}"`
  const markerIndex = html.indexOf(marker)
  assert.ok(markerIndex >= 0, `card ${botId} deveria existir`)
  const start = html.lastIndexOf('<div', markerIndex)
  const next = html.indexOf('data-bot-card="', markerIndex + marker.length)
  return html.slice(start, next > markerIndex ? html.lastIndexOf('<div', next) : html.length)
}

export function createDom(snapshot: TelemetrySnapshot): {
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

export interface ParsedRingNode {
  getAttribute(name: string): string | null
  classList: { contains(token: string): boolean }
  querySelector(selector: string): ParsedRingNode | null
  textContent: string
}

export function clickDom(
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

export async function mountPanelFrameFresh(tag: string): Promise<void> {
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

export function item145CleanSeries(clearedAtMs?: number): TokenRoundSeries {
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

export function item145HomeRef(sessionId: string, activityAtMs: number) {
  return {
    sessionId,
    title: 'Home',
    isHome: true,
    lastActivityAt: brt(activityAtMs),
    lastActivityAtMs: activityAtMs,
    hasLocalTelemetry: true
  }
}

export function item145Worker(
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

export function parsedSlot(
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

export function sliceThread(html: string, dispatchId: string): string {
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

export function legendOf(html: string, dispatchId: string): string {
  const marker = `data-dom-key="thread-legend:${dispatchId}"`
  const markerIndex = html.indexOf(marker)
  assert.ok(markerIndex >= 0, `legenda ${dispatchId} deveria existir`)
  const start = html.lastIndexOf('<div', markerIndex)
  const end = html.indexOf('</div>', markerIndex)
  return html.slice(start, end)
}

export function item151Checklist(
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

export function taskChecklistSlotOf(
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

export function item170Worker(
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

export function item170Snapshot(): TelemetrySnapshot {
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
