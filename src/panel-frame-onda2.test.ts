import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PIPELINE_VIEW_STORAGE_KEY } from './data/kanban-esteira'
import {
  ACTIVITY_FILTER_STORAGE_KEY,
  activityActorsText,
  activityKindLabel,
  filterActivityFeed,
  loadSavedActivityFilter,
  normalizeActivityFilter,
  resolveActivityEventItemKey,
  saveActivityFilter
} from './data/activity-view'
import type {
  ActivityFeedEvent,
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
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

  replaceWith(): void {
    return undefined
  }
}

function createStorage(initial: Record<string, string> = {}): {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
  dump: () => Record<string, string>
  setThrowOnWrite: (value: boolean) => void
  setThrowOnRead: (value: boolean) => void
} {
  const data = { ...initial }
  let throwOnWrite = false
  let throwOnRead = false
  return {
    getItem: (key) => {
      if (throwOnRead) throw new Error('storage leitura bloqueada')
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null
    },
    setItem: (key, value) => {
      if (throwOnWrite) throw new Error('storage escrita bloqueada')
      data[key] = value
    },
    removeItem: (key) => {
      delete data[key]
    },
    dump: () => ({ ...data }),
    setThrowOnWrite: (value) => {
      throwOnWrite = value
    },
    setThrowOnRead: (value) => {
      throwOnRead = value
    }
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
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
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

function makeWorker(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
  return {
    taskId: `task-${overrides.dispatchId}`,
    parentBotId: 'bot-active',
    parentBotName: 'Bot Ativo',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'wt-onda2',
    state: 'working',
    startedAtMs: Date.now() - 60_000,
    ...overrides
  }
}

function feedEvents(now: number): ActivityFeedEvent[] {
  return [
    {
      id: 'ev:handoff',
      category: 'handoffs',
      kind: 'handoff',
      timestampMs: now - 1_000,
      timeBrt: '10:32:10',
      dateBrt: '22/12/2026',
      actorLabel: 'Bot Orca',
      targetLabel: 'Validador-Entregas',
      summary: 'Handoff recebido para revisão do PR',
      itemUid: 'uid-70',
      itemNumber: 70,
      itemOwnerBotId: 'bot-active',
      itemKey: 'local:bot-active:70'
    },
    {
      id: 'ev:question',
      category: 'handoffs',
      kind: 'question',
      timestampMs: now - 2_000,
      timeBrt: '10:32:00',
      dateBrt: '22/12/2026',
      actorLabel: 'desconhecido (abc123)',
      targetLabel: '',
      summary: 'Pergunta sem vínculo de item'
    },
    {
      id: 'ev:worker',
      category: 'workers',
      kind: 'worker_start',
      timestampMs: now - 3_000,
      timeBrt: '10:31:59',
      dateBrt: '22/12/2026',
      actorLabel: 'Bot Orca',
      targetLabel: 'Worker #1',
      summary: 'Worker iniciado · ctx_tools_live',
      itemNumber: 70,
      itemOwnerBotId: 'bot-active',
      dispatchId: 'ctx_tools_live'
    },
    {
      id: 'ev:worker_done',
      category: 'workers',
      kind: 'worker_done',
      timestampMs: now - 4_000,
      timeBrt: '10:31:55',
      dateBrt: '22/12/2026',
      actorLabel: 'Worker #1',
      targetLabel: 'Bot Orca',
      summary: 'Worker concluído · ctx_closed',
      itemKey: 'local:bot-active:999'
    },
    {
      id: 'ev:item',
      category: 'items',
      kind: 'item_status',
      timestampMs: now - 5_000,
      timeBrt: '10:31:50',
      dateBrt: '22/12/2026',
      actorLabel: 'desconhecido (xyz789)',
      targetLabel: 'desconhecido (xyz789)',
      summary: 'Item #70: in-progress → reviewing',
      itemKey: 'local:bot-active:70'
    },
    {
      id: 'ev:item_created',
      category: 'items',
      kind: 'item_created',
      timestampMs: now - 6_000,
      timeBrt: '10:31:45',
      dateBrt: '22/12/2026',
      actorLabel: 'Bot Ativo',
      targetLabel: 'Bot Ativo',
      summary: 'Item #71 criado sem vínculo no snapshot'
    }
  ]
}

function onda2Snapshot(revision = 1): TelemetrySnapshot {
  const now = Date.now()
  const workerActive = makeWorker({
    dispatchId: 'ctx_tools_live',
    kind: 'worker',
    state: 'working',
    toolName: 'bash',
    toolInput: 'npm test',
    itemNumber: 70,
    toolLog: {
      telemetryAvailable: true,
      entries: [
        {
          timestampMs: now - 5_000,
          timeBrt: '10:32:05',
          tool: 'bash',
          target: 'npm test -- --runInBand --long-argument-here --extra',
          status: 'live'
        },
        {
          timestampMs: now - 9_000,
          timeBrt: '10:32:01',
          tool: 'read',
          target: 'src/panel-frame.ts',
          status: 'ok'
        },
        {
          timestampMs: now - 12_000,
          timeBrt: '10:31:58',
          tool: 'grep',
          target: 'src/missing-file.ts',
          status: 'error'
        }
      ]
    }
  })
  const workerNoTelemetry = makeWorker({
    dispatchId: 'ctx_no_telemetry',
    kind: 'worker',
    state: 'working',
    toolName: 'read',
    toolInput: 'README.md',
    toolLog: {
      telemetryAvailable: false,
      entries: [
        {
          timestampMs: now - 20_000,
          timeBrt: '10:31:50',
          tool: 'bash',
          target: 'ls',
          status: 'live'
        }
      ]
    }
  })
  const workerEmptyLog = makeWorker({
    dispatchId: 'ctx_empty_log',
    kind: 'worker',
    state: 'waiting',
    toolLog: { telemetryAvailable: true, entries: [] }
  })
  const closedWorker = makeWorker({
    dispatchId: 'ctx_closed',
    kind: 'worker',
    state: 'succeeded',
    toolLog: {
      telemetryAvailable: true,
      entries: [
        {
          timestampMs: now - 30_000,
          timeBrt: '10:31:40',
          tool: 'bash',
          target: 'npm run build',
          status: 'ok'
        }
      ]
    }
  })
  const sessionWorker = makeWorker({
    dispatchId: 'session:bot-active:chat-handoff',
    kind: 'session',
    state: 'working',
    toolLog: {
      telemetryAvailable: true,
      entries: [
        {
          timestampMs: now - 40_000,
          timeBrt: '10:31:30',
          tool: 'read',
          target: 'docs/spec.md',
          status: 'ok'
        }
      ]
    }
  })
  const botActive = makeBot({
    id: 'bot-active',
    name: 'Bot Ativo',
    liveState: 'working',
    activeWorkers: [workerActive, workerNoTelemetry, workerEmptyLog, closedWorker, sessionWorker],
    openItemsCount: 2
  })
  const botIdle = makeBot({
    id: 'bot-idle',
    name: 'Bot Ocioso',
    liveState: 'idle',
    openItemsCount: 0
  })
  const items: TaskFlowItem[] = [
    {
      number: 70,
      title: 'Item com vínculo para o Drawer',
      ownerBotId: 'bot-active',
      ownerBotName: 'Bot Ativo',
      currentStage: 'autor',
      nextStepLabel: 'Abrir PR',
      status: 'in-progress',
      progressPct: 40,
      linkedDispatches: ['ctx_tools_live'],
      updatedAtMs: now - 60_000,
      createdAtMs: now - 3_600_000
    },
    {
      number: 71,
      title: 'Item sem vínculo no snapshot',
      ownerBotId: 'bot-active',
      ownerBotName: 'Bot Ativo',
      currentStage: 'auditor',
      nextStepLabel: 'Revisar',
      status: 'reviewing',
      progressPct: 60,
      linkedDispatches: [],
      updatedAtMs: now - 120_000,
      createdAtMs: now - 7_200_000
    }
  ]
  return {
    generatedAtMs: now,
    revision,
    bots: [botActive, botIdle],
    sessionBots: {},
    items,
    edges: [],
    summary: { needsYou: 0, inProgress: 1, waiting: 1, activeWorkersLocal: 3, activeWorkersSsh: 0 },
    warnings: [],
    activityFeed: feedEvents(now)
  }
}

function activityRowSlice(html: string, id: string): string {
  const marker = `data-dom-key="act:${id}"`
  const markerStart = html.indexOf(marker)
  if (markerStart < 0) return ''
  const start = html.lastIndexOf('<', markerStart)
  const endTag = html.startsWith('<button', start) ? '</button>' : '</div>'
  const end = html.indexOf(endTag, markerStart)
  return html.slice(start, end < 0 ? undefined : end + endTag.length)
}

function threadSlice(html: string, key: string): string {
  const marker = `data-dom-key="thread:${key}"`
  const start = html.indexOf(marker)
  if (start < 0) return ''
  const next = html.indexOf('data-dom-key="thread:', start + marker.length)
  return html.slice(start, next < 0 ? undefined : next)
}

function botSlice(html: string, id: string): string {
  const marker = `data-bot-card="${id}"`
  const start = html.indexOf(marker)
  if (start < 0) return ''
  const next = html.indexOf('data-bot-card="', start + marker.length)
  return html.slice(start, next < 0 ? undefined : next)
}

test('Onda 2 UI: 3a aba Atividade (feed BRT + filtros persistidos + Drawer) e mini-log expansivel de tools no worker ativo', async () => {
  const initialSnapshot = onda2Snapshot(1)
  const storage = createStorage({ [PIPELINE_VIEW_STORAGE_KEY]: 'activity' })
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
    removeEventListener: (type: string, listener: MockListener) => {
      const list = documentListeners.get(type)
      if (!list) return
      documentListeners.set(
        type,
        list.filter((candidate) => candidate !== listener)
      )
    },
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
  let currentSnapshot = initialSnapshot
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string) => {
        if (name === 'snapshot:initial' || name === 'snapshot:refresh') return currentSnapshot
        return currentSnapshot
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
  const bindings = ['document', 'window', 'orca', 'localStorage'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  ;(globalThis as Record<string, unknown>).localStorage = storage
  const clickRoot = (dataset: Record<string, string>): void => {
    root.dispatch('click', { target: new MockElement({ dataset }) })
  }
  const emitSnapshot = (next: TelemetrySnapshot): void => {
    currentSnapshot = next
    for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
  }
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    let html = root.innerHTML
    assert.ok(html.includes('cockpit'))

    // 1) Terceira aba Lista | Kanban | Atividade e persistência abre direto na Atividade.
    const listIdx = html.indexOf('data-pipe-view="list"')
    const kanbanIdx = html.indexOf('data-pipe-view="kanban"')
    const activityIdx = html.indexOf('data-pipe-view="activity"')
    assert.ok(listIdx >= 0 && kanbanIdx > listIdx && activityIdx > kanbanIdx)
    assert.ok(html.includes('data-pipe-view="activity" aria-pressed="true">Atividade</button>'))
    assert.ok(html.includes('data-dom-key="activity-feed"'))
    assert.ok(html.includes('data-activity-filter-active="all"'))
    for (const [id, label] of [
      ['all', 'Todos'],
      ['handoffs', 'Handoffs'],
      ['workers', 'Workers'],
      ['items', 'Itens']
    ] as const) {
      assert.ok(
        html.includes(`data-activity-filter="${id}" aria-pressed="${id === 'all' ? 'true' : 'false'}">${label}</button>`)
      )
    }
    assert.ok(html.includes('6 evento'))
    assert.ok(html.includes('Atividade recente (BRT)'))

    // 2) Renderização factual: BRT nunca UTC, badge por tipo, atores preservados e vínculo real.
    const handoffRow = activityRowSlice(html, 'ev:handoff')
    assert.ok(handoffRow.includes('class="act-row act-row-link"'))
    assert.ok(handoffRow.includes('data-open-item="local:bot-active:70"'))
    assert.ok(handoffRow.includes('10:32:10 BRT'))
    assert.ok(handoffRow.includes('title="22/12/2026 10:32:10 BRT"'))
    assert.ok(handoffRow.includes('>Handoff<'))
    assert.ok(handoffRow.includes('Bot Orca → Validador-Entregas'))
    assert.ok(handoffRow.includes('title="Handoff recebido para revisão do PR"'))
    assert.equal(handoffRow.includes(String(initialSnapshot.activityFeed?.[0]?.timestampMs)), false)

    const questionRow = activityRowSlice(html, 'ev:question')
    assert.ok(questionRow.includes('class="act-row"'))
    assert.equal(questionRow.includes('data-open-item'), false)
    assert.ok(questionRow.includes('desconhecido (abc123)'))
    assert.ok(questionRow.includes('>Pergunta<'))

    const workerRow = activityRowSlice(html, 'ev:worker')
    assert.ok(workerRow.includes('data-open-item="local:bot-active:70"'))
    assert.ok(workerRow.includes('>Worker<'))
    assert.ok(workerRow.includes('Bot Orca → Worker #1'))

    const doneRow = activityRowSlice(html, 'ev:worker_done')
    assert.ok(doneRow.includes('class="act-row"'))
    assert.equal(doneRow.includes('data-open-item'), false)
    assert.ok(doneRow.includes('>Concluído<'))
    assert.equal(doneRow.includes('Worker #1 → Bot Orca'), true)

    const itemRow = activityRowSlice(html, 'ev:item')
    assert.ok(itemRow.includes('data-open-item="local:bot-active:70"'))
    assert.ok(itemRow.includes('>Item<'))
    assert.ok(itemRow.includes('desconhecido (xyz789)'))
    assert.equal(itemRow.includes('desconhecido (xyz789) → desconhecido (xyz789)'), false)

    const unlinkedRow = activityRowSlice(html, 'ev:item_created')
    assert.equal(unlinkedRow.includes('data-open-item'), false)
    assert.ok(unlinkedRow.includes('Item #71 criado sem vínculo no snapshot'))

    // 3) Clique no evento vinculado abre o Drawer do item.
    clickRoot({ openItem: 'local:bot-active:70' })
    assert.equal(drawer.hidden, false)
    assert.ok(drawer.innerHTML.includes('Item com vínculo para o Drawer'))

    // 4) Filtros filtram por categoria, persistem em localStorage e atualizam currentViewKey/render.
    clickRoot({ activityFilter: 'handoffs' })
    html = root.innerHTML
    assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], 'handoffs')
    assert.ok(html.includes('data-activity-filter-active="handoffs"'))
    assert.ok(html.includes('data-activity-filter="handoffs" aria-pressed="true"'))
    assert.ok(html.includes('data-dom-key="act:ev:handoff"'))
    assert.ok(html.includes('data-dom-key="act:ev:question"'))
    assert.equal(html.includes('data-dom-key="act:ev:worker"'), false)
    assert.equal(html.includes('data-dom-key="act:ev:item"'), false)
    assert.ok(html.includes('2 evento'))

    clickRoot({ activityFilter: 'workers' })
    html = root.innerHTML
    assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], 'workers')
    assert.ok(html.includes('data-dom-key="act:ev:worker"'))
    assert.ok(html.includes('data-dom-key="act:ev:worker_done"'))
    assert.equal(html.includes('data-dom-key="act:ev:handoff"'), false)

    clickRoot({ activityFilter: 'items' })
    html = root.innerHTML
    assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], 'items')
    assert.ok(html.includes('data-dom-key="act:ev:item"'))
    assert.ok(html.includes('data-dom-key="act:ev:item_created"'))
    assert.equal(html.includes('data-dom-key="act:ev:worker"'), false)

    // Estado vazio discreto quando o filtro não tem eventos.
    const onlyHandoffs = onda2Snapshot(2)
    onlyHandoffs.activityFeed = (onlyHandoffs.activityFeed ?? []).filter(
      (event) => event.category === 'handoffs'
    )
    emitSnapshot(onlyHandoffs)
    html = root.innerHTML
    assert.ok(html.includes('Nenhum evento recente neste filtro.'))
    assert.ok(html.includes('data-dom-key="activity-empty"'))
    assert.equal(html.includes('data-dom-key="act:ev:item"'), false)
    assert.ok(html.includes('data-activity-filter-active="items"'))

    const restored = onda2Snapshot(3)
    emitSnapshot(restored)
    clickRoot({ activityFilter: 'all' })
    html = root.innerHTML
    assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], 'all')
    assert.ok(html.includes('data-dom-key="act:ev:handoff"'))
    assert.ok(html.includes('data-dom-key="act:ev:item_created"'))

    // 5) Lista/Kanban não renderizam o feed; aba persiste; localStorage com erro não derruba.
    clickRoot({ pipeView: 'list' })
    html = root.innerHTML
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'list')
    assert.ok(html.includes('class="table-pipe"'))
    assert.equal(html.includes('data-dom-key="activity-feed"'), false)
    assert.equal(html.includes('data-activity-filter='), false)
    assert.ok(html.includes('data-pipe-view="list" aria-pressed="true">Lista</button>'))

    clickRoot({ pipeView: 'kanban' })
    html = root.innerHTML
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'kanban')
    assert.ok(html.includes('data-dom-key="kb-board"'))
    assert.equal(html.includes('data-dom-key="activity-feed"'), false)
    assert.equal(html.includes('data-activity-filter='), false)

    clickRoot({ pipeView: 'activity' })
    html = root.innerHTML
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'activity')
    assert.ok(html.includes('data-dom-key="activity-feed"'))

    storage.setThrowOnWrite(true)
    const beforeThrow = storage.dump()
    clickRoot({ activityFilter: 'workers' })
    html = root.innerHTML
    assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], beforeThrow[ACTIVITY_FILTER_STORAGE_KEY])
    assert.ok(html.includes('data-activity-filter-active="workers"'))
    clickRoot({ pipeView: 'list' })
    html = root.innerHTML
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'activity')
    assert.ok(html.includes('class="table-pipe"'))
    storage.setThrowOnWrite(false)

    clickRoot({ activityFilter: 'all' })
    html = root.innerHTML
    assert.equal(html.includes('data-dom-key="activity-feed"'), false)

    // 6) Mini-log somente em workers ativos (kind worker e estado ativo), recolhido por padrão.
    assert.ok(threadSlice(html, 'ctx_tools_live').includes('data-toggle-tool-log="ctx_tools_live" aria-expanded="false"'))
    assert.ok(threadSlice(html, 'ctx_tools_live').includes('▸ Tools'))
    assert.ok(threadSlice(html, 'ctx_tools_live').includes('thread-tool-line'))
    assert.ok(threadSlice(html, 'ctx_tools_live').includes('Terminal · npm test'))
    assert.equal(threadSlice(html, 'ctx_tools_live').includes('thread-tool-log:ctx_tools_live'), false)
    assert.equal((html.match(/data-toggle-tool-log="/g) ?? []).length, 3)
    assert.equal(html.includes('data-toggle-tool-log="ctx_closed"'), false)
    assert.equal(html.includes('data-toggle-tool-log="session:bot-active:chat-handoff"'), false)
    const idleCard = botSlice(html, 'bot-idle')
    assert.ok(idleCard.includes('Bot Ocioso'))
    assert.equal(idleCard.includes('data-toggle-tool-log'), false)
    assert.equal(idleCard.includes('thread-tool-log'), false)
    assert.equal(html.includes('0 ações'), false)

    // Expande o mini-log do worker ativo: 5 campos factuais e status vivo/ok/erro.
    clickRoot({ toggleToolLog: 'ctx_tools_live' })
    html = root.innerHTML
    let activeThread = threadSlice(html, 'ctx_tools_live')
    assert.ok(activeThread.includes('data-toggle-tool-log="ctx_tools_live" aria-expanded="true"'))
    assert.ok(activeThread.includes('▾ Tools'))
    assert.ok(activeThread.includes('data-dom-key="thread-tool-log:ctx_tools_live"'))
    assert.ok(activeThread.includes('Terminal · npm test'))
    const timeLive = activeThread.indexOf('10:32:05 BRT')
    const timeOk = activeThread.indexOf('10:32:01 BRT')
    const timeError = activeThread.indexOf('10:31:58 BRT')
    assert.ok(timeLive > 0 && timeOk > timeLive && timeError > timeOk)
    assert.ok(activeThread.includes('>bash<'))
    assert.ok(activeThread.includes('title="npm test -- --runInBand --long-argument-here --extra"'))
    assert.ok(activeThread.includes('tool-log-target'))
    assert.ok(activeThread.includes('…'))
    assert.ok(activeThread.includes('>read<'))
    assert.ok(activeThread.includes('title="src/panel-frame.ts"'))
    assert.ok(activeThread.includes('>grep<'))
    assert.ok(activeThread.includes('title="src/missing-file.ts"'))
    assert.ok(activeThread.includes('tool-log-status is-live">vivo</span>'))
    assert.ok(activeThread.includes('tool-log-status is-ok">ok</span>'))
    assert.ok(activeThread.includes('tool-log-status is-error">erro</span>'))

    const refreshSnapshot = onda2Snapshot(4)
    refreshSnapshot.items[0].title = 'Item com vínculo para o Drawer (atualizado)'
    refreshSnapshot.activityFeed = feedEvents(Date.now())
    refreshSnapshot.bots[0].activeWorkers[0].toolLog?.entries.unshift({
      timestampMs: Date.now(),
      timeBrt: '10:33:00',
      tool: 'write',
      target: 'src/panel-frame.ts',
      status: 'live'
    })
    emitSnapshot(refreshSnapshot)
    html = root.innerHTML
    activeThread = threadSlice(html, 'ctx_tools_live')
    assert.ok(activeThread.includes('data-toggle-tool-log="ctx_tools_live" aria-expanded="true"'))
    assert.ok(activeThread.includes('data-dom-key="thread-tool-log:ctx_tools_live"'))
    assert.ok(activeThread.includes('10:33:00 BRT'))
    assert.ok(activeThread.includes('>write<'))

    clickRoot({ toggleToolLog: 'ctx_tools_live' })
    html = root.innerHTML
    activeThread = threadSlice(html, 'ctx_tools_live')
    assert.ok(activeThread.includes('data-toggle-tool-log="ctx_tools_live" aria-expanded="false"'))
    assert.equal(activeThread.includes('data-dom-key="thread-tool-log:ctx_tools_live"'), false)
    assert.ok(activeThread.includes('Terminal · npm test'))

    // 7) telemetryAvailable === false: aviso explícito, nunca "0 ações"; live pode aparecer.
    clickRoot({ toggleToolLog: 'ctx_no_telemetry' })
    html = root.innerHTML
    const noTelemetryThread = threadSlice(html, 'ctx_no_telemetry')
    assert.ok(noTelemetryThread.includes('data-toggle-tool-log="ctx_no_telemetry" aria-expanded="true"'))
    assert.ok(noTelemetryThread.includes('Sem telemetria local de histórico de tools'))
    assert.ok(noTelemetryThread.includes('10:31:50 BRT'))
    assert.ok(noTelemetryThread.includes('tool-log-status is-live">vivo</span>'))
    assert.equal(noTelemetryThread.includes('0 ações'), false)
    assert.equal(html.includes('0 ações'), false)

    // 8) telemetria disponível sem entradas: mensagem factual discreta.
    clickRoot({ toggleToolLog: 'ctx_empty_log' })
    html = root.innerHTML
    const emptyLogThread = threadSlice(html, 'ctx_empty_log')
    assert.ok(emptyLogThread.includes('data-toggle-tool-log="ctx_empty_log" aria-expanded="true"'))
    assert.ok(emptyLogThread.includes('Nenhuma tool registrada neste despacho ainda'))

    // 9) Sem julgamento de stall/"travado" nem % de progresso no feed/mini-log.
    for (const threadKey of ['ctx_tools_live', 'ctx_no_telemetry', 'ctx_empty_log']) {
      const slice = threadSlice(html, threadKey)
      assert.equal(/travad|stall/i.test(slice), false)
    }
    const noTelemetryPanel = noTelemetryThread.slice(
      noTelemetryThread.indexOf('thread-tool-log:ctx_no_telemetry')
    )
    const emptyPanel = emptyLogThread.slice(emptyLogThread.indexOf('thread-tool-log:ctx_empty_log'))
    assert.equal(noTelemetryPanel.includes('%'), false)
    assert.equal(emptyPanel.includes('%'), false)
    const feedSlice = html.slice(html.indexOf('data-dom-key="activity-feed"'))
    assert.equal(/travad|stall/i.test(feedSlice), false)
  } finally {
    for (const key of bindings) {
      const value = previous.get(key)
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
      else (globalThis as Record<string, unknown>)[key] = value
    }
  }
})

test('Onda 2 UI: contratos estáticos de Atividade, mini-log e CSS sem regressões de escopo', () => {
  const frame = readFileSync(resolve(import.meta.dirname, 'panel-frame.ts'), 'utf8')
  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
  const activityView = readFileSync(resolve(import.meta.dirname, 'data/activity-view.ts'), 'utf8')

  assert.ok(frame.includes('let pipelineViewMode: PipelineViewMode = loadSavedPipelineViewMode()'))
  assert.ok(frame.includes('savePipelineViewMode(next)'))
  assert.ok(frame.includes('let activityFilter: ActivityFilter = loadSavedActivityFilter()'))
  assert.ok(frame.includes('saveActivityFilter(next)'))
  assert.ok(frame.includes('data-pipe-view="activity"'))
  assert.ok(frame.includes('data-activity-filter="${esc(option.id)}"'))
  assert.ok(frame.includes('Nenhum evento recente neste filtro.'))
  assert.ok(frame.includes('function activityFeedHtml'))
  assert.ok(frame.includes('filterActivityFeed(snap.activityFeed, activityFilter)'))

  const pipelineBlock = frame.slice(frame.indexOf('function pipeline('), frame.indexOf('function relativeAgo'))
  assert.ok(pipelineBlock.includes("const activityTab = activeTab && pipelineViewMode === 'activity'"))
  assert.ok(pipelineBlock.includes('activityFeedHtml(snap, activityEvents)'))
  assert.ok(pipelineBlock.includes('kanbanBoard(activeItems, snap)'))
  assert.ok(pipelineBlock.includes('pipelineRow(item, snap, handoffs)'))
  assert.ok(pipelineBlock.includes("pipelineViewMode === 'activity'\n      ? 'Atividade recente (BRT)'"))

  const viewKeyBlock = frame.slice(frame.indexOf('function currentViewKey'), frame.indexOf('function patchTelemetryDom'))
  assert.ok(viewKeyBlock.includes('activityFilter,'))
  assert.ok(viewKeyBlock.includes('[...expandedToolLogs].sort()'))
  assert.ok(viewKeyBlock.includes('kanbanMenuOpenKey,'))

  assert.ok(frame.includes('let kanbanMenuOpenKey: string | null = null'))
  assert.ok(frame.includes('const expandedToolLogs = new Set<string>()'))
  assert.ok(frame.includes('data-toggle-tool-log="${esc(key)}"'))
  assert.ok(frame.includes('aria-expanded="${expanded ? \'true\' : \'false\'}"'))
  assert.ok(frame.includes('[data-toggle-tool-log]'))
  assert.ok(frame.includes('[data-activity-filter]'))
  assert.ok(frame.includes('Sem telemetria local de histórico de tools'))
  assert.ok(frame.includes('Nenhuma tool registrada neste despacho ainda'))
  assert.ok(frame.includes('function hasWorkerToolLog'))
  assert.ok(frame.includes("if (worker.kind !== 'worker') return false"))
  assert.ok(frame.includes("worker.state === 'working' || worker.state === 'waiting'"))

  const miniLogBlock = frame.slice(
    frame.indexOf('function hasWorkerToolLog'),
    frame.indexOf('function workerThread(')
  )
  assert.ok(miniLogBlock.includes("if (status === 'live') return 'vivo'"))
  assert.ok(miniLogBlock.includes("if (status === 'error') return 'erro'"))
  assert.ok(miniLogBlock.includes("return 'ok'"))
  assert.equal(miniLogBlock.includes('progressPct'), false)
  assert.equal(/travad|stall/i.test(miniLogBlock), false)
  assert.equal(miniLogBlock.includes('0 ações'), false)

  const activityBlock = frame.slice(frame.indexOf('function activityTimeText'), frame.indexOf('function elapsedCompact'))
  assert.equal(activityBlock.includes('timestampMs'), false)
  assert.equal(activityBlock.includes('data-open-item="${esc(openKey)}"'), true)
  assert.ok(activityBlock.includes('title="${esc(summary)}"'))
  assert.ok(activityBlock.includes('title="${esc(timeTitle)}"'))

  assert.equal(/\bfrom\s+['"]node:/.test(activityView), false)
  assert.equal(/\bimport\s+['"]node:/.test(activityView), false)
  assert.ok(activityView.includes("'team-flow-cockpit:activity-filter:v1'"))
  assert.ok(activityView.includes("return value === 'handoffs' || value === 'workers' || value === 'items' ? value : 'all'"))

  assert.match(css, /\.activity-feed\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s)
  assert.match(css, /\.act-row-link\s*\{[^}]*cursor:\s*pointer;/s)
  assert.match(css, /\.act-badge\.act-handoff\s*\{[^}]*var\(--tf-wait\)/s)
  assert.match(css, /\.act-badge\.act-worker\s*\{[^}]*var\(--tf-work\)/s)
  assert.match(css, /\.thread-tool-log-toggle\s*\{[^}]*cursor:\s*pointer;/s)
  assert.match(css, /\.thread-tool-log-toggle:focus-visible\s*\{[^}]*outline:/s)
  assert.match(css, /\.tool-log-warn\s*\{[^}]*var\(--tf-needs\)/s)
  assert.match(css, /\.tool-log-entry\s*\{[^}]*display:\s*flex;/s)
  assert.match(css, /\.tool-log-target\s*\{[^}]*text-overflow:\s*ellipsis;/s)
  assert.match(css, /\.tool-log-status\.is-live\s*\{[^}]*var\(--tf-work\)/s)
  assert.match(css, /\.tool-log-status\.is-ok\s*\{[^}]*var\(--tf-wait\)/s)
  assert.match(css, /\.tool-log-status\.is-error\s*\{[^}]*var\(--tf-error\)/s)
  assert.equal(css.includes('.activity-feed { overflow-x'), false)
})

test('Onda 2: filtro de Atividade normaliza, filtra por categoria e tolera localStorage bloqueado', () => {
  assert.equal(normalizeActivityFilter('all'), 'all')
  assert.equal(normalizeActivityFilter('handoffs'), 'handoffs')
  assert.equal(normalizeActivityFilter('workers'), 'workers')
  assert.equal(normalizeActivityFilter('items'), 'items')
  assert.equal(normalizeActivityFilter('HANDOFFS'), 'all')
  assert.equal(normalizeActivityFilter(''), 'all')
  assert.equal(normalizeActivityFilter(null), 'all')

  const storage = createStorage()
  assert.equal(loadSavedActivityFilter(storage), 'all')
  assert.equal(saveActivityFilter('workers', storage), true)
  assert.equal(storage.dump()[ACTIVITY_FILTER_STORAGE_KEY], 'workers')
  assert.equal(loadSavedActivityFilter(storage), 'workers')
  assert.equal(saveActivityFilter('items', storage), true)
  assert.equal(loadSavedActivityFilter(storage), 'items')

  const throwing = createStorage()
  throwing.setThrowOnRead(true)
  throwing.setThrowOnWrite(true)
  assert.equal(loadSavedActivityFilter(throwing), 'all')
  assert.equal(saveActivityFilter('handoffs', throwing), false)
  assert.equal(loadSavedActivityFilter(null), 'all')
  assert.equal(saveActivityFilter('handoffs', null), false)

  const events = feedEvents(Date.now())
  assert.equal(filterActivityFeed(events, 'all').length, 6)
  assert.deepEqual(
    filterActivityFeed(events, 'handoffs').map((event) => event.id),
    ['ev:handoff', 'ev:question']
  )
  assert.deepEqual(
    filterActivityFeed(events, 'workers').map((event) => event.id),
    ['ev:worker', 'ev:worker_done']
  )
  assert.deepEqual(
    filterActivityFeed(events, 'items').map((event) => event.id),
    ['ev:item', 'ev:item_created']
  )
  assert.deepEqual(filterActivityFeed(undefined, 'all'), [])

  assert.equal(activityKindLabel('handoff'), 'Handoff')
  assert.equal(activityKindLabel('question'), 'Pergunta')
  assert.equal(activityKindLabel('worker_done'), 'Concluído')
  assert.equal(activityKindLabel('worker_start'), 'Worker')
  assert.equal(activityKindLabel('item_status'), 'Item')
  assert.equal(activityKindLabel('item_closed'), 'Item fechado')

  assert.equal(activityActorsText({ actorLabel: 'Bot Orca', targetLabel: 'Validador' }), 'Bot Orca → Validador')
  assert.equal(activityActorsText({ actorLabel: 'Bot Orca', targetLabel: 'Bot Orca' }), 'Bot Orca')
  assert.equal(activityActorsText({ actorLabel: 'desconhecido (abc123)', targetLabel: '' }), 'desconhecido (abc123)')
  assert.equal(activityActorsText({ actorLabel: 'Bot Orca', targetLabel: '  ' }), 'Bot Orca')

  const snapshot = onda2Snapshot(1)
  const eventWithKey = snapshot.activityFeed?.[0] as ActivityFeedEvent
  assert.equal(resolveActivityEventItemKey(eventWithKey, snapshot), 'local:bot-active:70')
  assert.equal(resolveActivityEventItemKey({ itemKey: 'local:bot-active:999' }, snapshot), undefined)
  assert.equal(
    resolveActivityEventItemKey({ itemNumber: 71, itemOwnerBotId: 'bot-active' }, snapshot),
    'local:bot-active:71'
  )
  assert.equal(resolveActivityEventItemKey({ itemNumber: 999, itemOwnerBotId: 'bot-active' }, snapshot), undefined)
  assert.equal(resolveActivityEventItemKey({ itemKey: 'local:bot-active:70' }, null), 'local:bot-active:70')
})
