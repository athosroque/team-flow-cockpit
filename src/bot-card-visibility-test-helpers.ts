import { assert } from 'orca/testing'
import { copyFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { formatBrasiliaDateTime } from './data/view-helpers'
import { MockDocument, MockNode } from './bot-card-visibility-mock-dom'
import type { MockListener } from './bot-card-visibility-mock-dom'
import type {
  BotNode,
  FlowEdge,
  RecentNonHomeChat,
  SessionTaskChecklist,
  TaskChecklistStepStatus,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from './types'

export const NOW = Date.now() + 3_600_000

export const HOUR = 3_600_000

export const HOME_CAP = 1_048_576

export const HOME_CONTEXT = 53_200

export function brt(ms: number): string {
  return formatBrasiliaDateTime(ms)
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

export function roundsSeries(
  total: number,
  lastContext: number,
  lastAtMs: number,
  missCount = 0,
  extra: Partial<TokenRoundSeries> = {}
): TokenRoundSeries {
  return {
    rounds: [
      {
        atMs: lastAtMs - 30_000,
        input: Math.round(lastContext * 0.1),
        cacheRead: Math.round(lastContext * 0.9),
        cacheWrite: 0,
        context: lastContext,
        output: 100
      },
      {
        atMs: lastAtMs,
        input: 2_000,
        cacheRead: Math.max(0, lastContext - 2_000),
        cacheWrite: 0,
        context: lastContext,
        output: 150
      }
    ],
    total,
    medianContext: Math.max(0, lastContext - 1_000),
    peakContext: lastContext,
    peakRound: total,
    lastContext,
    missCount,
    ...extra
  }
}

export function cleanSeries(clearedAtMs?: number): TokenRoundSeries {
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

export function homeRef(sessionId: string, lastActivityAtMs: number) {
  return {
    sessionId,
    title: 'Home',
    isHome: true,
    lastActivityAt: brt(lastActivityAtMs),
    lastActivityAtMs,
    hasLocalTelemetry: true
  }
}

export function taskChecklist(done: number, total: number): SessionTaskChecklist {
  const steps = Array.from({ length: total }, (_, index) => ({
    title: `Etapa ${index + 1}`,
    status: (index < done
      ? 'done'
      : index === done
        ? 'in_progress'
        : 'pending') as TaskChecklistStepStatus
  }))
  return {
    done,
    total,
    currentTitle: done < total ? `Etapa ${done + 1}` : undefined,
    steps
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

export function worker(
  dispatchId: string,
  overrides: Partial<WorkerExecution> & { parentBotId: string; parentBotName: string }
): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: `ws-${dispatchId}`,
    workspaceLabel: `ws-${dispatchId}`,
    state: 'working',
    startedAtMs: NOW - 65_000,
    kind: 'worker',
    title: `Worker ${dispatchId}`,
    fullTitle: `Worker ${dispatchId}`,
    ...overrides
  }
}

export function homeSession(
  botId: string,
  botName: string,
  overrides: Partial<WorkerExecution> = {}
): WorkerExecution {
  return worker(`session:${botId}:home`, {
    parentBotId: botId,
    parentBotName: botName,
    kind: 'session',
    chatId: `chat-home-${botId}`,
    homeChat: true,
    title: 'Home',
    fullTitle: 'Home',
    startedAtMs: NOW - 60_000,
    stateStartedAtMs: NOW - 60_000,
    ...overrides
  })
}

export function recentChat(overrides: Partial<RecentNonHomeChat> = {}): RecentNonHomeChat {
  return {
    sessionId: 'chat-recent',
    chatId: 'chat-recent',
    title: 'Chat antigo',
    hostId: 'local',
    contextTokens: 20_000,
    contextLimit: 200_000,
    contextPct: 10,
    roundsCount: 2,
    activityAtMs: NOW - 16 * HOUR,
    lastActivityAtMs: NOW - 16 * HOUR,
    activityAt: brt(NOW - 16 * HOUR),
    isActive: false,
    status: 'recent',
    ...overrides
  }
}

export function makeSnapshot(
  bots: BotNode[],
  options: {
    items?: TaskFlowItem[]
    edges?: FlowEdge[]
    revision?: number
    language?: 'pt-BR' | 'en'
  } = {}
): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: options.revision ?? 1,
    ...(options.language ? { language: options.language } : {}),
    bots,
    sessionBots: {},
    items: options.items ?? [],
    edges: options.edges ?? [],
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

export function edge(overrides: Partial<FlowEdge> & { id: string }): FlowEdge {
  return {
    fromBotId: 'bot-lead',
    toBotId: 'bot-dev',
    kind: 'handoff',
    active: true,
    label: 'Autor',
    ...overrides
  }
}

export function item160(overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return {
    number: 160,
    title: 'Card do bot: visibilidade e recolhimento',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: NOW - 10_000,
    createdAtMs: NOW - 10_000,
    assigneeBotName: 'Orca-Dev',
    ...overrides
  }
}

export function idleZeroBot(id = 'bot-idle-zero', name = 'Bot Ocioso Zero'): BotNode {
  const home = homeRef(`chat-home-${id}`, NOW - 15 * HOUR)
  return makeBot({
    id,
    name,
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    chatTokens: tokens({ input: 1_000, output: 120, cacheRead: 2_400 }),
    modelContextLimit: HOME_CAP,
    lastActivityAtMs: NOW - 15 * HOUR,
    lastActivityAt: brt(NOW - 15 * HOUR)
  })
}

export function home501Rounds(missCount = 3, lastAtMs = NOW - 15 * HOUR): TokenRoundSeries {
  return roundsSeries(13, HOME_CONTEXT, lastAtMs, missCount)
}

export function home501Bot(
  id: string,
  name: string,
  overrides: Partial<BotNode> = {}
): BotNode {
  const home = homeRef(`chat-home-${id}`, NOW - 15 * HOUR)
  return makeBot({
    id,
    name,
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
    chatRounds: home501Rounds(3),
    modelContextLimit: HOME_CAP,
    lastActivityAtMs: NOW - 15 * HOUR,
    lastActivityAt: brt(NOW - 15 * HOUR),
    ...overrides
  })
}

export type PanelDom = ReturnType<typeof createDom>

export function assertNoLegacyArtifacts(container: MockNode, scope: string): void {
  const html = container.innerHTML
  const text = container.textContent
  assert.equal(html.includes('Home limpa'), false, `${scope}: Home limpa não deve existir`)
  assert.equal(html.includes('Clean Home'), false, `${scope}: Clean Home não deve existir`)
  assert.equal(html.includes('bot-clean-home'), false, `${scope}: bot-clean-home não deve existir`)
  assert.equal(html.includes('pós-/clear'), false, `${scope}: tooltip pós-/clear não deve existir`)
  assert.equal(html.includes('after /clear'), false, `${scope}: after /clear não deve existir`)
  assert.equal(html.includes('Exportar MD'), false, `${scope}: Exportar MD não deve existir`)
  assert.equal(html.includes('Exportar dossiê'), false, `${scope}: Exportar dossiê não deve existir`)
  assert.equal(html.includes('model-nonstandard'), false, `${scope}: sem alerta model-nonstandard`)
  assert.equal(html.includes('model-unspecified'), false, `${scope}: sem alerta model-unspecified`)
  assert.equal(html.includes('model is-warn'), false, `${scope}: sem alerta visual de modelo`)
  assert.equal(html.includes('thread-model is-warn'), false, `${scope}: sem alerta de modelo na thread`)
  assert.equal(text.includes('fora do padrão'), false, `${scope}: sem alerta textual de modelo`)
  assert.equal(/xeon/i.test(html), false, `${scope}: sem nome local hardcoded`)
}

export function createDom(
  initialSnapshot: TelemetrySnapshot,
  options: { roundDetailsBySession?: Record<string, unknown> } = {}
) {
  const doc = new MockDocument()
  const root = new MockNode('div', doc)
  const drawer = new MockNode('div', doc)
  const backdrop = new MockNode('div', doc)
  drawer.hidden = true
  backdrop.hidden = true
  doc.register('root', root)
  doc.register('drawer', drawer)
  doc.register('drawer-backdrop', backdrop)
  const pluginListeners = new Map<string, MockListener[]>()
  const requests: Array<{ name: string; input: unknown }> = []
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { has: () => false, call: async () => undefined },
    plugin: {
      request: async (name?: string, input?: unknown) => {
        requests.push({ name: name ?? '', input })
        if (name === 'action:items-history') {
          return { ok: true, items: [], fetchedAtMs: Date.now(), cached: false }
        }
        if (name === 'rounds:details') {
          const inputRecord =
            input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
          const provider = inputRecord.provider === 'antigravity' ? 'antigravity' : 'opencode'
          const sessionId = typeof inputRecord.sessionId === 'string' ? inputRecord.sessionId : ''
          const roundIndex = Number.isFinite(Number(inputRecord.roundIndex))
            ? Math.max(0, Math.trunc(Number(inputRecord.roundIndex)))
            : 0
          const source = options.roundDetailsBySession?.[sessionId]
          return {
            ok: true,
            provider,
            sessionId,
            roundIndex,
            durationResolution: provider === 'antigravity' ? 'sec' : 'ms',
            tools: [],
            ...(source && typeof source === 'object' ? source : {})
          }
        }
        if (
          name === 'action:open-bot' ||
          name === 'action:open-workspace' ||
          name === 'action:item-insights'
        ) {
          return { ok: true }
        }
        return initialSnapshot
      },
      on: (type: string, listener: MockListener) => {
        const list = pluginListeners.get(type) ?? []
        list.push(listener)
        pluginListeners.set(type, list)
        return { dispose: () => undefined }
      }
    }
  }
  const windowListeners = new Map<string, MockListener[]>()
  const windowMock = {
    location: { search: '' },
    addEventListener: (type: string, listener: MockListener) => {
      const list = windowListeners.get(type) ?? []
      list.push(listener)
      windowListeners.set(type, list)
    },
    removeEventListener: (type: string, listener: MockListener) => {
      const list = windowListeners.get(type)
      if (!list) return
      windowListeners.set(
        type,
        list.filter((candidate) => candidate !== listener)
      )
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
  ;(globalThis as Record<string, unknown>).document = doc
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  ;(globalThis as Record<string, unknown>).localStorage = localStorageMock
  return {
    root,
    drawer,
    backdrop,
    document: doc,
    storage,
    requests,
    emitSnapshot: (next: TelemetrySnapshot) => {
      for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
    },
    setVisibility: (state: 'hidden' | 'visible', fire = true) => {
      ;(doc as unknown as { visibilityState: string }).visibilityState = state
      doc.hidden = state === 'hidden'
      if (!fire) return
      doc.dispatch('visibilitychange', {})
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

export async function mountPanelFrame(dom: PanelDom, tag: string): Promise<void> {
  const dir = import.meta.dirname
  const copyName = `.panel-frame-visibility-${tag}-${process.pid}-${Date.now()}.ts`
  const copyPath = resolve(dir, copyName)
  copyFileSync(resolve(dir, 'panel-frame.ts'), copyPath)
  try {
    await import(`./${copyName}`)
  } finally {
    rmSync(copyPath, { force: true })
  }
  for (let turn = 0; turn < 20 && !dom.root.querySelector('.cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
}

export function clickElement(dom: PanelDom, element: MockNode): void {
  const event = {
    target: element,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    stopPropagation() {
      return undefined
    },
    stopImmediatePropagation() {
      return undefined
    }
  }
  dom.root.dispatch('click', event)
}

export function clickSelector(dom: PanelDom, selector: string): MockNode {
  const element = dom.root.querySelector(selector)
  assert.ok(element, `elemento ${selector} deveria existir`)
  clickElement(dom, element!)
  return element!
}

export function cardOf(dom: PanelDom, botId: string): MockNode {
  const card = dom.root.querySelector(`[data-bot-card="${botId}"]`)
  assert.ok(card, `card ${botId} deveria existir`)
  return card!
}

export function pillTexts(card: MockNode, kind?: string): string[] {
  const selector = kind ? `[data-bot-activity-pill="${kind}"]` : '[data-bot-activity-pill]'
  return card.querySelectorAll(selector).map((pill) => pill.textContent)
}

export function assertActivityTone(card: MockNode, expected: string): void {
  assert.equal(card.getAttribute('data-activity-tone'), expected)
  assert.ok(card.classList.contains(`bot-activity-${expected}`))
  const avatar = card.querySelector('.bot-avatar-hit')
  assert.ok(avatar)
  assert.equal(avatar!.getAttribute('data-activity-tone'), expected)
  assert.ok(avatar!.classList.contains(`bot-activity-${expected}`))
  const dot = card.querySelector('.bot-status-dot')
  assert.ok(dot)
  assert.equal(dot!.getAttribute('data-activity-tone'), expected)
  assert.ok(dot!.classList.contains(`bot-activity-${expected}`))
}
