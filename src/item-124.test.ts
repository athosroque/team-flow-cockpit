import { assert, test } from 'orca/testing'
import type {
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from './types'
import { itemCompositeKey } from './data/view-helpers'

const NOW = Date.UTC(2026, 11, 21, 11, 43, 0)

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
    contains: () => false
  }

  constructor(options: { id?: string; dataset?: Record<string, string> } = {}) {
    this.id = options.id ?? ''
    this.dataset = { ...(options.dataset ?? {}) }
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

function rounds(
  contexts: readonly number[],
  overrides: Partial<TokenRoundSeries> = {}
): TokenRoundSeries {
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
      atMs: NOW - (contexts.length - index) * 10_000,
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
    missCount: 0,
    ...overrides
  }
}

function makeWorker(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
  return {
    taskId: `task-${overrides.dispatchId}`,
    parentBotId: 'bot-team',
    parentBotName: 'Team lead-3D',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'wt',
    state: 'working',
    startedAtMs: NOW - 60_000,
    ...overrides
  }
}

function makeSnapshot(): TelemetrySnapshot {
  const activeWorker = makeWorker({
    dispatchId: 'ctx_active',
    workspaceId: 'ws-active',
    workspaceLabel: 'active-ws',
    worktreeBranch: 'feat/active',
    worktreeIdentityKey: 'repo::C:/active',
    state: 'working',
    kind: 'worker',
    itemNumber: 122,
    itemTitle: 'Item 122: rodadas no principal',
    title: 'Item 122: rodadas no principal',
    fullTitle: 'Item 122: rodadas no principal',
    tokens: tokens({ input: 12_000, output: 1_200, cacheRead: 240_000 }),
    rounds: rounds([82_000, 110_000]),
    modelContextLimit: 200_000
  })
  const waitingWorker = makeWorker({
    dispatchId: 'ctx_waiting',
    workspaceId: 'ws-waiting',
    workspaceLabel: 'waiting-ws',
    worktreeBranch: 'feat/waiting',
    worktreeIdentityKey: 'repo::C:/waiting',
    state: 'waiting',
    kind: 'worker',
    itemNumber: 123,
    itemTitle: 'Item 123: aguardando revisão',
    title: 'Item 123: aguardando revisão',
    fullTitle: 'Item 123: aguardando revisão'
  })
  const noWorkspaceWorker = makeWorker({
    dispatchId: 'ctx_no_ws',
    state: 'working',
    kind: 'worker',
    title: 'Worker sem workspace',
    fullTitle: 'Worker sem workspace'
  })
  const removedWorker = makeWorker({
    dispatchId: 'ctx_removed',
    workspaceId: 'ws-removed',
    workspaceLabel: 'removed-ws',
    worktreeBranch: 'feat/removed',
    worktreeExists: false,
    state: 'working',
    kind: 'worker',
    title: 'Worker worktree removida',
    fullTitle: 'Worker worktree removida'
  })
  const endedWorker = makeWorker({
    dispatchId: 'ctx_done',
    workspaceId: 'ws-done',
    workspaceLabel: 'done-ws',
    worktreeBranch: 'feat/done',
    state: 'succeeded',
    kind: 'worker',
    title: 'Worker encerrado',
    fullTitle: 'Worker encerrado'
  })
  const botTeam: BotNode = {
    id: 'bot-team',
    folder: 'team-lead',
    name: 'Team lead-3D',
    roleLabel: 'Coordenação',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    modelContextLimit: 200_000,
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 1,
    activeWorkers: [activeWorker, waitingWorker, noWorkspaceWorker, removedWorker, endedWorker],
    openItemsCount: 4,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
  const item119: TaskFlowItem = {
    number: 119,
    title: 'Bot principal sem telemetria',
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    currentStage: 'autor',
    nextStepLabel: 'Executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: NOW,
    createdAtMs: NOW - 3_600_000,
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 3_600_000,
      principal: { chatId: '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c' }
    }
  }
  const item122: TaskFlowItem = {
    number: 122,
    title: 'Item 122: rodadas no principal',
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    currentStage: 'autor',
    nextStepLabel: 'Executando',
    status: 'in-progress',
    progressPct: 50,
    linkedDispatches: ['ctx_active'],
    updatedAtMs: NOW,
    createdAtMs: NOW - 60_000,
    timelineNodes: [
      {
        id: 'worker:ctx_active',
        kind: 'worker',
        order: 0,
        title: 'Worker ativo',
        subtitle: 'Executando',
        badge: 'Executando',
        tone: 'worker',
        dispatchId: 'ctx_active',
        agent: 'opencode',
        timestampMs: NOW - 60_000,
        workspaceId: 'ws-active',
        workspaceLabel: 'active-ws',
        worktreeBranch: 'feat/active',
        worktreeIdentityKey: 'repo::C:/active',
        worktreeExists: true,
        modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
        modelStatus: 'standard'
      }
    ],
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 60_000,
      tokensPartial: true,
      principal: {
        chatId: '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c',
        tokens: tokens({ input: 12_000, output: 1_200, cacheRead: 240_000 }),
        rounds: rounds([82_000, 110_000]),
        modelContextLimit: 200_000
      },
      dispatches: {
        ctx_active: {
          dispatchedAtMs: NOW - 60_000,
          timingStatus: 'running',
          workerState: 'working',
          model: 'opencode-go/deepseek-v4.1-flash'
        }
      },
      delegatedSessions: [
        {
          sessionId: 'e64ba8b2-1111-4222-8333-444444444444',
          messageId: 'msg_5091e765f579',
          subject: 'Validar entrega',
          depth: 1,
          createdAtMs: NOW - 60_000,
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'high',
          modelLabel: 'OpenCode Go → deepseek-v4.1-flash',
          tokens: tokens({ input: 134_700, output: 11_000, cacheRead: 1_200_000 }),
          rounds: rounds([40_000, 110_000]),
          modelContextLimit: 200_000,
          tokensPartial: true
        }
      ]
    }
  }
  const item123: TaskFlowItem = {
    number: 123,
    title: 'Item 123: aguardando revisão',
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    currentStage: 'auditor',
    nextStepLabel: 'Validando',
    status: 'reviewing',
    progressPct: 80,
    linkedDispatches: ['ctx_waiting'],
    updatedAtMs: NOW,
    createdAtMs: NOW - 1_800_000,
    timelineNodes: [
      {
        id: 'worker:ctx_waiting',
        kind: 'worker',
        order: 0,
        title: 'Worker aguardando',
        subtitle: 'Validando',
        badge: 'Aguardando',
        tone: 'worker',
        dispatchId: 'ctx_waiting',
        agent: 'antigravity',
        timestampMs: NOW - 1_800_000,
        workspaceId: 'ws-waiting',
        workspaceLabel: 'waiting-ws',
        worktreeBranch: 'feat/waiting',
        worktreeIdentityKey: 'repo::C:/waiting',
        worktreeExists: true,
        modelLabel: 'Antigravity · gemini-4-neon',
        modelStatus: 'standard'
      }
    ],
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 1_800_000,
      principal: {
        chatId: 'd11e1255-fe71-41ab-8814-15ad5ad36062',
        tokens: tokens({ input: 1_000, output: 100, cacheRead: 300_000 }),
        rounds: rounds([300_000]),
        modelContextLimit: 1_000_000
      },
      dispatches: {
        ctx_waiting: {
          dispatchedAtMs: NOW - 1_800_000,
          timingStatus: 'running',
          workerState: 'waiting',
          model: 'antigravity/gemini-4-neon'
        }
      },
      delegatedSessions: [
        {
          sessionId: 'a11ba8b2-3333-4222-8333-444444444444',
          messageId: 'msg_tokens_sem_serie',
          subject: 'Tokens sem série',
          depth: 1,
          createdAtMs: NOW - 1_800_000,
          tokens: tokens({ input: 2_000, output: 200, cacheRead: 50_000 }),
          modelContextLimit: 1_000_000
        }
      ]
    }
  }
  const item124: TaskFlowItem = {
    number: 124,
    title: 'Bot principal com 0 rodadas',
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    currentStage: 'autor',
    nextStepLabel: 'Executando',
    status: 'in-progress',
    progressPct: 30,
    linkedDispatches: [],
    updatedAtMs: NOW,
    createdAtMs: NOW - 600_000,
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 600_000,
      principal: {
        chatId: '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c',
        tokens: tokens({ input: 2_000, output: 200, cacheRead: 50_000 }),
        rounds: { rounds: [], total: 0, medianContext: 0, peakContext: 0, peakRound: 0, lastContext: 0 },
        modelContextLimit: 200_000
      },
      delegatedSessions: [
        {
          sessionId: 'f00ba8b2-2222-4222-8333-444444444444',
          messageId: 'msg_sem_telemetria',
          subject: 'Sem telemetria local',
          depth: 1,
          createdAtMs: NOW - 600_000,
          model: 'gemini-4-neon'
        }
      ]
    }
  }
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots: [botTeam],
    sessionBots: {
      'e64ba8b2-1111-4222-8333-444444444444': {
        botId: 'bot-val',
        botName: 'Validador-Entregas',
        accentHex: '#7c3aed'
      },
      'a11ba8b2-3333-4222-8333-444444444444': {
        botId: 'bot-qa',
        botName: 'QA',
        accentHex: '#0f766e'
      },
      'f00ba8b2-2222-4222-8333-444444444444': {
        botId: 'bot-qa',
        botName: 'QA',
        accentHex: '#0f766e'
      }
    },
    items: [item119, item122, item123, item124],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 3,
      waiting: 1,
      activeWorkersLocal: 4,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function threadSlice(html: string, id: string): string {
  const marker = `data-dom-key="thread:${id}"`
  const start = html.indexOf(marker)
  assert.ok(start >= 0, `thread ${id} deveria existir`)
  const next = html.indexOf('data-dom-key="thread:', start + marker.length)
  return html.slice(start, next > start ? next : html.length)
}

function principalRowSlice(html: string, itemNumber: number): string {
  const marker = `data-dom-key="principal:${itemNumber}"`
  const start = html.indexOf(marker)
  assert.ok(start >= 0, `linha Bot principal do item ${itemNumber} deveria existir`)
  const end = html.indexOf('data-dom-key="', start + marker.length)
  return html.slice(start, end > start ? end : html.length)
}

function delegatedRowSlice(html: string, sessionId: string): string {
  const marker = `data-dom-key="delegated:${sessionId}"`
  const start = html.indexOf(marker)
  assert.ok(start >= 0, `linha Handoff ${sessionId} deveria existir`)
  const end = html.indexOf('data-dom-key="', start + marker.length)
  return html.slice(start, end > start ? end : html.length)
}

test('Item 124: Bot principal no drawer mostra rodadas OpenCode/Antigravity com teto real e degrada limpo', async () => {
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
  const requests: Array<{ name: string; input: any }> = []
  const currentSnapshot = makeSnapshot()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string, input?: any) => {
        requests.push({ name, input })
        if (name === 'snapshot:initial') return currentSnapshot
        if (name === 'snapshot:refresh') return currentSnapshot
        if (name === 'action:open-workspace') return { ok: true, opened: 'workspace' }
        if (name === 'action:open-bot') return { ok: true, opened: 'bot' }
        return currentSnapshot
      },
      on: (type: string, listener: MockListener) => {
        const list = pluginListeners.get(type) ?? []
        list.push(listener)
        pluginListeners.set(type, list)
        return { dispose: () => undefined }
      }
    }
  }
  const bindings = ['document', 'window', 'orca'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  const flush = async (): Promise<void> => {
    for (let turn = 0; turn < 8; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  const openItem = (item: TaskFlowItem): void => {
    const key = itemCompositeKey(item, currentSnapshot.bots)
    const target = new MockElement({ dataset: { openItem: key } })
    root.dispatch('click', { target })
  }
  try {
    await import('./panel-frame.ts')
    await flush()
    assert.ok(root.innerHTML.includes('data-bot-card="bot-team"'))
    drawer.dispatch('click', {
      target: new MockElement({ dataset: { execView: 'list' } }),
      stopPropagation: () => undefined
    })

    // Item 119: sem tokens/rodadas/telemetria local → degrada para "—" sem gráfico nem números inventados.
    openItem(currentSnapshot.items[0])
    let principal = principalRowSlice(drawer.innerHTML, 119)
    assert.ok(principal.includes('Bot principal · Team lead-3D'))
    assert.ok(principal.includes('chat 28c735de'))
    assert.ok(principal.includes('Abrir chat ↗'))
    assert.ok(principal.includes('Sem sessão nativa/tokens do bot principal nesta janela'))
    assert.equal(principal.includes('exec-rounds'), false)
    assert.equal(principal.includes('rounds-bars'), false)
    assert.equal(principal.includes('rodada'), false)

    // Item 122 (OpenCode): tokens com cache + contagem de rodadas, sparkline, mediana/pico e badge usando teto real 200k.
    openItem(currentSnapshot.items[1])
    principal = principalRowSlice(drawer.innerHTML, 122)
    assert.ok(principal.includes('Abrir chat ↗'))
    assert.ok(principal.includes('chat 28c735de'))
    assert.ok(principal.includes('21/12 08:42 BRT → agora'))
    assert.ok(principal.includes('↑12,0k ♻240,0k ↓1,2k · 2 rodadas'))
    assert.ok(principal.includes('class="exec-tokens"'))
    assert.equal(principal.includes('tokens-warn'), false)
    assert.equal(principal.includes('usage-tokens'), false)
    assert.ok(principal.includes('exec-rounds'))
    assert.ok(principal.includes('rounds-bars worker'))
    assert.ok(principal.includes('mediana <b class="ctx-text-yellow">96,0k</b>'))
    assert.ok(principal.includes('pico <b class="ctx-text-yellow">110,0k · 55%</b>'))
    assert.ok(principal.includes('rr-badge ctx-tone-yellow">atenção'))

    // Item 122: linha Handoff · <Bot> com o mesmo padrão completo de rodadas e teto real do chat.
    const handoffRow = delegatedRowSlice(drawer.innerHTML, 'e64ba8b2-1111-4222-8333-444444444444')
    assert.ok(handoffRow.includes('Handoff · Validador-Entregas'))
    assert.ok(handoffRow.includes('msg_5091e765f579'))
    assert.ok(handoffRow.includes('chat e64ba8b2'))
    assert.ok(handoffRow.includes('>Handoff</span>'))
    assert.ok(handoffRow.includes('Abrir chat ↗'))
    assert.ok(handoffRow.includes('↑134,7k ♻1,20M ↓11,0k · 2 rodadas'))
    assert.ok(handoffRow.includes('class="exec-tokens"'))
    assert.equal(handoffRow.includes('tokens-warn'), false)
    assert.equal(handoffRow.includes('usage-tokens'), false)
    assert.ok(handoffRow.includes('exec-rounds'))
    assert.ok(handoffRow.includes('rounds-bars worker'))
    assert.ok(handoffRow.includes('mediana <b class="ctx-text-green">75,0k</b>'))
    assert.ok(handoffRow.includes('pico <b class="ctx-text-yellow">110,0k · 55%</b>'))
    assert.ok(handoffRow.includes('rr-badge ctx-tone-yellow">atenção'))
    assert.ok(handoffRow.includes('21/12 08:42 BRT → '))
    assert.match(handoffRow, /21\/12 08:42 BRT → \d{2}\/\d{2} \d{2}:\d{2} BRT/)

    // Item 123 (Antigravity): 1 rodada, teto real 1M e pílula de revisão preservada no subcard.
    openItem(currentSnapshot.items[2])
    principal = principalRowSlice(drawer.innerHTML, 123)
    assert.ok(principal.includes('chat d11e1255'))
    assert.ok(principal.includes('↑1,0k ♻300,0k ↓100 · 1 rodada'))
    assert.ok(principal.includes('exec-rounds'))
    assert.ok(principal.includes('rounds-bars worker'))
    assert.ok(principal.includes('pico <b class="ctx-text-green">300,0k · 30%</b>'))
    assert.ok(principal.includes('rr-badge ctx-tone-green">ok'))
    const handoffNoRounds = delegatedRowSlice(drawer.innerHTML, 'a11ba8b2-3333-4222-8333-444444444444')
    assert.ok(handoffNoRounds.includes('Handoff · QA'))
    assert.ok(handoffNoRounds.includes('Abrir chat ↗'))
    assert.ok(handoffNoRounds.includes('↑2,0k ♻50,0k ↓200'))
    assert.equal(handoffNoRounds.includes('rodada'), false)
    assert.equal(handoffNoRounds.includes('exec-rounds'), false)
    assert.equal(handoffNoRounds.includes('rr-badge'), false)
    const waitingThread = threadSlice(root.innerHTML, 'ctx_waiting')
    assert.ok(waitingThread.includes('class="mini-btn thread-item-link" data-open-item="'))
    assert.ok(waitingThread.includes('class="thread-title thread-title-link"'))
    assert.ok(waitingThread.includes('Item 123: aguardando revisão'))
    assert.ok(waitingThread.includes('thread-review-status'))
    assert.ok(waitingThread.includes('🔍 Em validação'))
    assert.equal(waitingThread.includes('thread-item-badge'), false)

    // Item 124: tokens existem mas 0 rodadas → sem contagem, sem sparkline e sem badge.
    openItem(currentSnapshot.items[3])
    principal = principalRowSlice(drawer.innerHTML, 124)
    assert.ok(principal.includes('↑2,0k ♻50,0k ↓200'))
    assert.equal(principal.includes('rodada'), false)
    assert.equal(principal.includes('exec-rounds'), false)
    assert.equal(principal.includes('rounds-bars'), false)
    assert.equal(principal.includes('rr-badge'), false)
    const handoffEmpty = delegatedRowSlice(drawer.innerHTML, 'f00ba8b2-2222-4222-8333-444444444444')
    assert.ok(handoffEmpty.includes('Handoff · QA'))
    assert.ok(handoffEmpty.includes('Abrir chat ↗'))
    assert.ok(handoffEmpty.includes('Sem tokens locais desta sessão de handoff'))
    assert.ok(handoffEmpty.includes('—'))
    assert.equal(handoffEmpty.includes('rodada'), false)
    assert.equal(handoffEmpty.includes('exec-rounds'), false)
    assert.equal(handoffEmpty.includes('rounds-bars'), false)
    assert.equal(handoffEmpty.includes('rr-badge'), false)

    // Subcard: título clicável sem pílula #N separada; sem item vinculado continua texto normal.
    const activeThread = threadSlice(root.innerHTML, 'ctx_active')
    assert.ok(activeThread.includes('class="mini-btn thread-item-link" data-open-item="'))
    assert.ok(activeThread.includes('class="thread-title thread-title-link"'))
    assert.ok(activeThread.includes('Item 122: rodadas no principal'))
    assert.equal(activeThread.includes('thread-item-badge'), false)
    assert.equal(activeThread.includes('>#122<'), false)
    assert.equal(activeThread.includes('worker-icon-btn'), false)
    assert.ok(activeThread.includes('class="worker-icon worker-icon-fallback"'))
    assert.ok(activeThread.includes('title="Abrir workspace do worker:'))
    assert.ok(activeThread.includes('data-open-workspace="ws-active"'))
    assert.ok(activeThread.includes('data-workspace-identity="repo::C:/active"'))
    assert.ok(activeThread.includes('data-open-exec-state="active"'))
    assert.ok(activeThread.includes('<span class="thread-worker-name bot-worker-sub-tag" title="Worker #'))
    assert.ok(activeThread.includes('⚡ WORKER #'))
    assert.equal(activeThread.includes('⚙ Worker #'), false)
    assert.equal(activeThread.includes('<button type="button" class="thread-worker-name"'), false)
    const noItemThread = threadSlice(root.innerHTML, 'ctx_no_ws')
    assert.equal(noItemThread.includes('thread-title-link'), false)
    assert.ok(noItemThread.includes('<span class="thread-title"'))
    assert.equal(noItemThread.includes('worker-icon-btn'), false)
    assert.equal(noItemThread.includes('data-open-workspace'), false)
    const removedThread = threadSlice(root.innerHTML, 'ctx_removed')
    assert.equal(removedThread.includes('worker-icon-btn'), false)
    assert.equal(removedThread.includes('data-open-workspace'), false)
    assert.equal(removedThread.includes('>Abrir ↗</button>'), false)
    const endedThread = threadSlice(root.innerHTML, 'ctx_done')
    assert.equal(endedThread.includes('worker-icon-btn'), false)
    assert.equal(endedThread.includes('data-open-workspace'), false)
    assert.equal(endedThread.includes('>Abrir ↗</button>'), false)

    // Expandir subcards para conferir o rodapé (⚙ Worker #N clicável só com workspace válido).
    for (const id of ['ctx_active', 'ctx_no_ws', 'ctx_removed', 'ctx_done']) {
      root.dispatch('click', { target: new MockElement({ dataset: { toggleThread: id } }) })
    }
    await flush()
    root.dispatch('click', {
      target: new MockElement({ dataset: { toggleThreadChart: 'ctx_active' } })
    })
    await flush()
    const expandedActive = threadSlice(root.innerHTML, 'ctx_active')
    assert.equal(expandedActive.includes('class="worker-telemetry"'), false)
    assert.ok(expandedActive.includes('class="thread-chart-panel"'))
    assert.ok(expandedActive.includes('<span class="thread-worker-name bot-worker-sub-tag" title="Worker #'))
    assert.equal(expandedActive.includes('⚙ Worker #'), false)
    assert.equal(expandedActive.includes('<button type="button" class="thread-worker-name"'), false)
    assert.ok(expandedActive.includes('data-open-workspace="ws-active"'))
    assert.ok(expandedActive.includes('⚡ WORKER #'))
    assert.ok(expandedActive.includes('thread-title-link'))
    assert.ok(expandedActive.includes('thread-open-arrow'))
    const expandedNoWs = threadSlice(root.innerHTML, 'ctx_no_ws')
    assert.ok(expandedNoWs.includes('<span class="thread-worker-name bot-worker-sub-tag"'))
    assert.ok(expandedNoWs.includes('⚡ WORKER #'))
    assert.equal(expandedNoWs.includes('data-open-workspace'), false)
    assert.equal(expandedNoWs.includes('<button type="button" class="thread-worker-name"'), false)
    const expandedRemoved = threadSlice(root.innerHTML, 'ctx_removed')
    assert.ok(expandedRemoved.includes('<span class="thread-worker-name bot-worker-sub-tag"'))
    assert.ok(expandedRemoved.includes('⚡ WORKER #'))
    assert.equal(expandedRemoved.includes('data-open-workspace'), false)
    assert.equal(expandedRemoved.includes('>Abrir ↗</button>'), false)
    const expandedEnded = threadSlice(root.innerHTML, 'ctx_done')
    assert.ok(expandedEnded.includes('<span class="thread-worker-name">⚙'))
    assert.equal(expandedEnded.includes('data-open-workspace'), false)
    assert.equal(expandedEnded.includes('>Abrir ↗</button>'), false)

    // Clicar no título clicável abre o drawer do item vinculado com stopPropagation.
    let titleStopped = false
    const itemKey = itemCompositeKey(currentSnapshot.items[1], currentSnapshot.bots)
    const titleTarget = new MockElement({ dataset: { openItem: itemKey } })
    root.dispatch('click', {
      target: titleTarget,
      stopPropagation: () => {
        titleStopped = true
      }
    })
    await flush()
    assert.equal(titleStopped, true)
    assert.equal(drawer.hidden, false)
    assert.ok(drawer.innerHTML.includes('Item 122: rodadas no principal'))

    // Clicar no ícone do worker abre o workspace via action:open-workspace sem alternar o dropdown.
    assert.ok(root.innerHTML.includes('data-toggle-thread="ctx_active" aria-expanded="true"'))
    let iconStopped = false
    const iconTarget = new MockElement({
      dataset: {
        openWorkspace: 'ws-active',
        workspaceBranch: 'feat/active',
        workspaceIdentity: 'repo::C:/active',
        workspaceHost: 'local',
        openDispatch: 'ctx_active',
        openExecState: 'active'
      }
    })
    root.dispatch('click', {
      target: iconTarget,
      stopPropagation: () => {
        iconStopped = true
      }
    })
    await flush()
    assert.equal(iconStopped, true)
    assert.ok(
      requests.some(
        (request) =>
          request.name === 'action:open-workspace' && request.input?.workspaceId === 'ws-active'
      )
    )
    assert.ok(root.innerHTML.includes('data-toggle-thread="ctx_active" aria-expanded="true"'))
    assert.ok(root.innerHTML.includes('class="thread-chart-panel"'))
    assert.equal(root.innerHTML.includes('class="worker-telemetry"'), false)
  } finally {
    for (const key of bindings) {
      const value = previous.get(key)
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
      else (globalThis as Record<string, unknown>)[key] = value
    }
  }
})
