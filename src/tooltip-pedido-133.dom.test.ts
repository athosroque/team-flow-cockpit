import { assert, test } from 'orca/testing'
import type {
  BotNode,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from './types'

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

  closest(): MockElement | null {
    return null
  }

  matchesSelector(): boolean {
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
    location: { search: '' },
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async () => initialSnapshot,
      on: () => ({ dispose: () => undefined })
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
    dispose: () => {
      for (const key of bindings) {
        const value = previous.get(key)
        if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
        else (globalThis as Record<string, unknown>)[key] = value
      }
    }
  }
}

function roundSeries(now: number): TokenRoundSeries {
  const contexts = [40_000, 46_000, 52_000]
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
    total: 3,
    medianContext: 46_000,
    peakContext: 52_000,
    peakRound: 3,
    lastContext: 52_000,
    missCount: 0
  }
}

function tokens(): TokenUsageSummary {
  return { input: 15_000, output: 900, cacheRead: 120_000, cacheWrite: 0, reasoning: 0 }
}

function makeHome(
  botId: string,
  botName: string,
  agent: 'opencode' | 'antigravity',
  prompt: string,
  now: number
): WorkerExecution {
  return {
    dispatchId: `session:${botId}:chat-home`,
    taskId: '',
    parentBotId: botId,
    parentBotName: botName,
    agent,
    agentIconSrc: null,
    modelLabel: agent === 'antigravity' ? 'Antigravity · Gemini' : 'OpenCode Go · deepseek',
    modelStatus: 'standard',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: `ws-${botId}`,
    workspaceLabel: 'Home',
    state: 'working',
    startedAtMs: now - 20_000,
    stateStartedAtMs: now - 20_000,
    kind: 'session',
    homeChat: true,
    chatId: `chat-${botId}`,
    title: 'Home',
    fullTitle: 'Home',
    prompt,
    fullPrompt: prompt
  }
}

function buildSnapshot(now: number): TelemetrySnapshot {
  const series = roundSeries(now)
  const chatTokens = tokens()
  const statusEnvelope = (subject: string) =>
    `──── From: ORCA_SESSION_ID:6FC2B1EB-7517-4449-B026-BCE2D3BB9EB5 (orca_session_id:6fc2b1eb-7517-4449-b026-bce2d3bb9eb5) (status) ──── Subject: Re: ${subject}\n[Payload: {"requestId":"msg_1","botAnswer":{"from":"Orca-Dev"}}]`
  const makeBot = (
    id: string,
    name: string,
    agent: 'opencode' | 'antigravity',
    prompt: string,
    chatLastAsked: string
  ): BotNode => ({
    id,
    folder: id,
    name,
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent,
    modelLabel: agent === 'antigravity' ? 'Antigravity · Gemini' : 'OpenCode Go · deepseek',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 1,
    activeWorkers: [makeHome(id, name, agent, prompt, now)],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local',
    chatScopeLabel: 'Home',
    chatLastActivityAtMs: now - 5_000,
    chatTokens,
    chatRounds: series,
    modelContextLimit: 1_000_000,
    chatLastAsked
  })

  const bots = [
    makeBot(
      'bot-oc-status',
      'Bot OpenCode',
      'opencode',
      statusEnvelope('pedido antigo OpenCode'),
      'Ajustar a linha Pedido do card OpenCode'
    ),
    makeBot(
      'bot-ag-status',
      'Bot Antigravity',
      'antigravity',
      statusEnvelope('pedido antigo Antigravity'),
      'Revisar o rodapé do card Antigravity'
    ),
    makeBot(
      'bot-orca-blocks',
      'Bot Bloco Orca',
      'opencode',
      `[Orca: your other chats active in the last 48 h, newest first.]\n<<<\nchat:dc658763-c7e3-474d-8b86-c186fb1cca7c  (untitled)  9h ago\n>>>\n\n[Orca: you have no live work now: no open items or running workers.]\n\nAjustar o gráfico da Home`,
      ''
    ),
    makeBot(
      'bot-handoff',
      'Bot Handoff',
      'antigravity',
      `──── From: ORCA_SESSION_ID:11111111-1111-4111-8111-111111111111 (orca_session_id:11111111-1111-4111-8111-111111111111) (handoff) ────\nSubject: Revisar PR 42 do cockpit\n[Payload: {"requestId":"msg_2"}]\n[Agent mail. From: ORCA_SESSION_ID:11111111-1111-4111-8111-111111111111 (handoff)]`,
      ''
    ),
    makeBot(
      'bot-only-status',
      'Bot Só Status',
      'opencode',
      statusEnvelope('apenas ruído técnico'),
      `──── From: ORCA_SESSION_ID:22222222-2222-4222-8222-222222222222 (orca_session_id:22222222-2222-4222-8222-222222222222) (status) ──── Subject: Re: outro status\n[Payload: {"requestId":"msg_3","botAnswer":{"from":"Outro"}}]`
    )
  ]

  return {
    generatedAtMs: now,
    revision: 1,
    bots,
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: bots.length,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function cardSlice(html: string, botId: string): string {
  const token = `data-bot-card="${botId}"`
  const start = html.indexOf(token)
  assert.ok(start >= 0, `card ${botId} deveria existir`)
  const next = html.indexOf('data-bot-card="', start + token.length)
  return html.slice(start, next > start ? next : html.length)
}

function titlesOf(html: string): string[] {
  return [...html.matchAll(/title="([^"]*)"/g)].map((match) => match[1] ?? '')
}

function assertNoLeakInTitles(html: string, label: string): void {
  for (const title of titlesOf(html)) {
    assert.equal(title.includes('ORCA_SESSION_ID'), false, `${label}: title vazou ORCA_SESSION_ID -> ${title}`)
    assert.equal(title.includes('orca_session_id'), false, `${label}: title vazou orca_session_id -> ${title}`)
    assert.equal(title.includes('──── From:'), false, `${label}: title vazou envelope -> ${title}`)
    assert.equal(title.includes('[Orca:'), false, `${label}: title vazou bloco Orca -> ${title}`)
    assert.equal(title.includes('[Payload:'), false, `${label}: title vazou Payload -> ${title}`)
    assert.equal(title.includes('[Reply:'), false, `${label}: title vazou Reply -> ${title}`)
    assert.equal(title.includes('[Agent mail.'), false, `${label}: title vazou Agent mail -> ${title}`)
  }
}

test('Tooltip (title) do bloco Pedido em chat paralelo, worker e card principal nunca vaza envelope/ORCA_SESSION_ID', async () => {
  const now = Date.now() + 3_600_000
  const snapshot = buildSnapshot(now)
  const sessionId = '24ae9afa-c66b-44b1-b700-046dbd22ee12'
  const rawEnvelope = `──── From: ORCA_SESSION_ID:24AE9AFA-C66B-44B1-B700-046DBD22EE12 (orca_session_id:${sessionId}) (status) ────
Subject: Re: Validar item 132/PR #29 (team-flow-cockpit): Opção B c
[Payload: {"requestId":"msg_9","botAnswer":{"from":"Validador-Entregas"}}]`
  snapshot.sessionBots[sessionId] = {
    botId: 'bot-validador',
    botName: 'Validador-Entregas',
    accentHex: '#334155'
  }
  const bot = snapshot.bots[0]
  const parallelChat: WorkerExecution = {
    ...makeHome(bot.id, bot.name, 'opencode', rawEnvelope, now),
    dispatchId: `session:${bot.id}:chat-par`,
    homeChat: false,
    chatId: 'chat-par',
    title: 'Chat paralelo',
    fullTitle: 'Chat paralelo',
    prompt: rawEnvelope,
    fullPrompt: rawEnvelope,
    permissionBlocked: true
  }
  const orcaBlockPrompt = `[Orca: your other chats active in the last 48 h, newest first.]
<<<
chat:abc  (untitled)  9h ago
>>>

[Payload: {"requestId":"msg_10"}]
Ajustar o tooltip do card`
  const parallelChatBlocks: WorkerExecution = {
    ...makeHome(bot.id, bot.name, 'opencode', orcaBlockPrompt, now),
    dispatchId: `session:${bot.id}:chat-par-blocks`,
    homeChat: false,
    chatId: 'chat-par-blocks',
    title: 'Chat paralelo 2',
    fullTitle: 'Chat paralelo 2',
    prompt: orcaBlockPrompt,
    fullPrompt: orcaBlockPrompt,
    permissionBlocked: true
  }
  const workerSubcard: WorkerExecution = {
    ...makeHome(bot.id, bot.name, 'opencode', 'Worker em execução', now),
    dispatchId: 'ctx_worker_133',
    kind: 'worker',
    homeChat: false,
    chatId: 'ctx_worker_133',
    title: 'Worker #1',
    fullTitle: 'Worker #1',
    prompt: rawEnvelope,
    fullPrompt: rawEnvelope,
    permissionBlocked: true
  }
  bot.activeWorkers.push(parallelChat, parallelChatBlocks, workerSubcard)
  snapshot.bots[1].chatLastAsked = `Revisar o rodapé do card Antigravity

${rawEnvelope}`

  const dom = createDom(snapshot)
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 8 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const initial = dom.root.innerHTML
    assert.ok(initial.includes('cockpit'))

    const html = dom.root.innerHTML

    const card = cardSlice(html, bot.id)
    assertNoLeakInTitles(card, 'card principal')

    const threadSlice = (source: string, id: string): string => {
      const start = source.indexOf(`data-dom-key="thread:${id}"`)
      assert.ok(start >= 0, `thread ${id} deveria existir`)
      const next = source.indexOf('data-dom-key="thread:', start + 10)
      return source.slice(start, next > start ? next : source.length)
    }

    const parallelThread = threadSlice(html, parallelChat.dispatchId)
    assert.ok(
      parallelThread.includes('title="Validador-Entregas (status): Re: Validar item 132/PR #29 (team-flow-cockpit): Opção B c"'),
      'tooltip do chat paralelo deve mostrar remetente/tipo/assunto limpos'
    )
    console.log(
      'PROVA title chat paralelo: ' +
        (/<span class="pedido-mail-subject" title="([^"]*)">/.exec(parallelThread)?.[1] ?? '')
    )
    assertNoLeakInTitles(parallelThread, 'subcard de chat paralelo')
    assert.equal(parallelThread.includes('ORCA_SESSION_ID'), false)
    assert.equal(parallelThread.includes('──── From:'), false)
    assert.equal(parallelThread.includes('[Payload:'), false)

    const blocksThread = threadSlice(html, parallelChatBlocks.dispatchId)
    assert.ok(
      blocksThread.includes('<span class="k">Pedido</span><span class="pedido-text" title="Ajustar o tooltip do card">Ajustar o tooltip do card</span>'),
      'texto visível e tooltip do pedido simples devem ficar sanitizados'
    )
    assertNoLeakInTitles(blocksThread, 'subcard de chat paralelo com blocos Orca')
    assert.equal(blocksThread.includes('[Orca:'), false)
    assert.equal(blocksThread.includes('<<<'), false)

    const workerThread = threadSlice(html, workerSubcard.dispatchId)
    assert.equal(workerThread.includes(`thread-pedido:${workerSubcard.dispatchId}`), false)
    assertNoLeakInTitles(workerThread, 'subcard de worker')

    const antigravityCard = cardSlice(html, 'bot-ag-status')
    assert.ok(antigravityCard.includes('title="Revisar o rodapé do card Antigravity"'))
    console.log(
      'PROVA title card principal: ' +
        (/<div class="bot-home-prompt" data-dom-key="bot-home-prompt" title="([^"]*)">/.exec(antigravityCard)?.[1] ?? '')
    )
    assertNoLeakInTitles(antigravityCard, 'card principal com lastAsked + envelope')
  } finally {
    dom.dispose()
  }
})
