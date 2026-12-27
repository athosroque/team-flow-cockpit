import type {
  ActivityFeedEvent,
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from './types'

export type MockListener = (event: any) => void

export function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

export class MockElement {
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

export function createStorage(initial: Record<string, string> = {}): {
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

export function makeWorker(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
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

export function feedEvents(now: number): ActivityFeedEvent[] {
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
      detailText:
        'Handoff recebido para revisão do PR com contexto completo.\nLinha 2: revisar diff de src/panel-frame.ts e confirmar BRT.',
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
      summary: 'Pergunta sem vínculo de item',
      detailText: 'Pergunta sem vínculo de item · texto completo para leitura inline.'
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
      detailText: 'Worker iniciado · ctx_tools_live · tarefa completa do feed.',
      workerLabel: 'Worker #1',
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
      detailText: 'Worker concluído · ctx_closed · sem item vinculado no snapshot.',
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
      detailText: 'Item #70: in-progress → reviewing (detalhe completo).',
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
      summary: 'Item #71 criado sem vínculo no snapshot',
      detailText: 'Item #71 criado sem vínculo no snapshot (detalhe expandido).'
    }
  ]
}

export function onda2Snapshot(revision = 1): TelemetrySnapshot {
  const now = Date.now()
  const workerActive = makeWorker({
    dispatchId: 'ctx_tools_live',
    kind: 'worker',
    state: 'working',
    workspaceId: 'ws-live',
    worktreeBranch: 'athos/cockpit-pos-onda2-ux',
    worktreeIdentityKey: 'id-live',
    hostId: 'local',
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

export function activityRowSlice(html: string, id: string): string {
  const marker = `data-dom-key="act:${id}"`
  const markerStart = html.indexOf(marker)
  if (markerStart < 0) return ''
  const start = html.lastIndexOf('<div class="act-row', markerStart)
  if (start < 0) return ''
  const afterMarker = markerStart + marker.length
  const candidates = [
    html.indexOf('<div class="act-row"', afterMarker),
    html.indexOf('<div class="act-row act-row-expanded"', afterMarker),
    html.indexOf('<div class="act-date-sep"', afterMarker),
    html.indexOf('</div>\n    </div>', afterMarker),
    html.indexOf('data-dom-key="activity-empty"', afterMarker)
  ].filter((idx) => idx >= 0)
  const end = candidates.length > 0 ? Math.min(...candidates) : html.length
  return html.slice(start, end)
}

export function threadSlice(html: string, key: string): string {
  const marker = `data-dom-key="thread:${key}"`
  const start = html.indexOf(marker)
  if (start < 0) return ''
  const next = html.indexOf('data-dom-key="thread:', start + marker.length)
  return html.slice(start, next < 0 ? undefined : next)
}

export function botSlice(html: string, id: string): string {
  const marker = `data-bot-card="${id}"`
  const start = html.indexOf(marker)
  if (start < 0) return ''
  const next = html.indexOf('data-bot-card="', start + marker.length)
  return html.slice(start, next < 0 ? undefined : next)
}
