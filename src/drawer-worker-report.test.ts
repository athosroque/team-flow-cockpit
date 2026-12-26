import { assert, test } from 'orca/testing'
import type {
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution,
  WorkerReportDetails
} from './types'
import { itemCompositeKey } from './data/view-helpers'

const NOW = Date.UTC(2026, 11, 20, 23, 0, 0)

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

function makeWorker(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
  return {
    taskId: `task-${overrides.dispatchId}`,
    parentBotId: 'bot-team',
    parentBotName: 'Team lead-3D',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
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
    parentBotId: 'bot-team',
    parentBotName: 'Team lead-3D',
    workspaceId: 'ws-active',
    workspaceLabel: 'active-ws',
    worktreeBranch: 'feat/active',
    worktreeIdentityKey: 'repo::C:/active',
    state: 'working',
    kind: 'worker'
  })
  const botTeam: BotNode = {
    id: 'bot-team',
    folder: 'team-lead',
    name: 'Team lead-3D',
    roleLabel: 'Coordenação',
    agent: 'opencode',
    modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 1,
    activeWorkers: [activeWorker],
    openItemsCount: 3,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
  const botOrca: BotNode = {
    id: 'bot-orca',
    folder: 'orca-dev',
    name: 'Orca-Dev',
    roleLabel: 'Desenvolvimento',
    agent: 'opencode',
    modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#1d4ed8',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
  const item119: TaskFlowItem = {
    number: 119,
    title: 'Publicar Release v1.3.0',
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    currentStage: 'release',
    nextStepLabel: 'Concluído',
    status: 'done',
    progressPct: 100,
    linkedDispatches: ['ctx_ended'],
    linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/17',
    linkedPrNumber: 17,
    linkedPrState: 'merged',
    updatedAtMs: NOW,
    createdAtMs: NOW - 3_600_000,
    timelineNodes: [
      {
        id: 'worker:ctx_ended',
        kind: 'worker',
        order: 0,
        title: 'Worker encerrado sem worktree',
        subtitle: 'Release publicada',
        badge: 'Concluído',
        tone: 'worker',
        dispatchId: 'ctx_ended',
        agent: 'opencode',
        timestampMs: NOW - 3_600_000,
        workspaceId: 'repo::C:/removed/wt',
        worktreeBranch: 'release-v1.3.0',
        worktreeExists: false,
        modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
        modelStatus: 'standard'
      }
    ],
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 3_600_000,
      closedAtMs: NOW,
      principal: { chatId: '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c' },
      dispatches: {
        ctx_ended: {
          dispatchedAtMs: NOW - 3_600_000,
          completedAtMs: NOW - 60_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          dispatchStatus: 'completed',
          dockState: 'succeeded',
          model: 'opencode-go/deepseek-v4.1-flash',
          taskTitle: 'Release publicada'
        }
      },
      delegatedSessions: [
        {
          sessionId: 'd11e1255-fe71-41ab-8814-15ad5ad36062',
          messageId: 'msg_9a17c7e64475',
          subject: 'Publicar Release',
          depth: 1,
          workerDispatchIds: ['ctx_ended']
        }
      ]
    }
  }
  const item120: TaskFlowItem = {
    number: 120,
    title: 'Worker com worktree em disco',
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead-3D',
    currentStage: 'autor',
    nextStepLabel: 'Concluído',
    status: 'done',
    progressPct: 100,
    linkedDispatches: ['ctx_ended_wt'],
    linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/18',
    linkedPrNumber: 18,
    linkedPrState: 'open',
    updatedAtMs: NOW,
    createdAtMs: NOW - 7_200_000,
    timelineNodes: [
      {
        id: 'worker:ctx_ended_wt',
        kind: 'worker',
        order: 0,
        title: 'Worker com worktree',
        subtitle: 'Entrega pronta',
        badge: 'Concluído',
        tone: 'worker',
        dispatchId: 'ctx_ended_wt',
        agent: 'opencode',
        timestampMs: NOW - 7_200_000,
        workspaceId: 'repo::C:/work/release-v1.3.0',
        workspaceLabel: 'release-v1.3.0',
        worktreeBranch: 'release-v1.3.0',
        worktreeIdentityKey: 'repo::C:/work/release-v1.3.0',
        worktreeExists: true,
        modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
        modelStatus: 'standard'
      }
    ],
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 7_200_000,
      closedAtMs: NOW,
      dispatches: {
        ctx_ended_wt: {
          dispatchedAtMs: NOW - 7_200_000,
          completedAtMs: NOW - 3_600_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          dispatchStatus: 'completed',
          dockState: 'succeeded',
          model: 'opencode-go/deepseek-v4.1-flash'
        }
      }
    }
  }
  const item121: TaskFlowItem = {
    number: 121,
    title: 'Worker ativo',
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
        modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
        modelStatus: 'standard'
      }
    ],
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 60_000,
      dispatches: {
        ctx_active: {
          dispatchedAtMs: NOW - 60_000,
          timingStatus: 'running',
          workerState: 'working',
          model: 'opencode-go/deepseek-v4.1-flash'
        }
      }
    }
  }
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots: [botTeam, botOrca],
    sessionBots: {
      'd11e1255-fe71-41ab-8814-15ad5ad36062': {
        botId: 'bot-orca',
        botName: 'Orca-Dev',
        accentHex: '#1d4ed8'
      }
    },
    items: [item119, item120, item121],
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

function reportDetailsFor(dispatchId: string): WorkerReportDetails {
  if (dispatchId === 'ctx_active') {
    return {
      dispatchId,
      found: true,
      workerLabel: 'Worker #1',
      itemNumber: 121,
      title: 'Worker ativo',
      subject: 'Executando',
      body: 'Trabalho em andamento.',
      statusRaw: 'working',
      dockState: 'working',
      workerState: 'working',
      dispatchStatus: 'dispatched',
      worktreeId: 'ws-active',
      worktreePath: 'C:/active',
      worktreeExists: true,
      branch: 'feat/active'
    }
  }
  if (dispatchId === 'ctx_ended_wt') {
    return {
      dispatchId,
      found: true,
      workerLabel: 'Worker #1',
      itemNumber: 120,
      title: 'Worker com worktree',
      subject: 'Entrega pronta',
      body: 'Implementei **tudo** e abri o PR.\n\n- teste verde',
      statusRaw: 'succeeded',
      dockState: 'succeeded',
      workerState: 'succeeded',
      dispatchStatus: 'completed',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high',
      modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
      startedAtMs: Date.UTC(2026, 11, 20, 20, 0, 0),
      completedAtMs: Date.UTC(2026, 11, 20, 21, 0, 0),
      durationMs: 3_600_000,
      worktreeId: 'repo::C:/work/release-v1.3.0',
      worktreePath: 'C:/work/release-v1.3.0',
      worktreeExists: true,
      branch: 'release-v1.3.0',
      prUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/18',
      prLabel: 'athosroque/team-flow-cockpit#18'
    }
  }
  return {
    dispatchId,
    found: true,
    workerLabel: 'Worker #1',
    itemNumber: 119,
    statusRaw: 'succeeded',
    dockState: 'succeeded',
    workerState: 'succeeded',
    dispatchStatus: 'completed',
    model: 'opencode-go/deepseek-v4.1-flash',
    startedAtMs: NOW - 3_600_000,
    completedAtMs: NOW - 60_000,
    durationMs: 3_540_000,
    worktreeId: 'repo::C:/removed/wt',
    worktreePath: 'C:/removed/wt',
    worktreeExists: false,
    branch: 'release-v1.3.0'
  }
}

test('Drawer: Worker #N ativo abre workspace; encerrado abre relatório/fallback sem terminal; Abrir chat em Handoff; preserva no refresh', async () => {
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
  let currentSnapshot = makeSnapshot()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string, input?: any) => {
        requests.push({ name, input })
        if (name === 'snapshot:initial') return currentSnapshot
        if (name === 'snapshot:refresh') return currentSnapshot
        if (name === 'action:worker-report') return reportDetailsFor(input.dispatchId)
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
  const clickDrawer = (dataset: Record<string, string>): void => {
    const target = new MockElement({ dataset })
    drawer.dispatch('click', { target, stopPropagation: () => undefined })
  }
  try {
    await import('./panel-frame.ts')
    await flush()
    assert.equal(root.innerHTML.includes('data-open-item'), true)
    clickDrawer({ execView: 'list' })

    const openItem = (item: TaskFlowItem): void => {
      const key = itemCompositeKey(item, currentSnapshot.bots)
      const target = new MockElement({ dataset: { openItem: key } })
      root.dispatch('click', { target })
    }

    // Item 119: Worker único sempre numerado Worker #1, sem botão Worktree (encerrado e worktree removida).
    openItem(currentSnapshot.items[0])
    let drawerHtml = drawer.innerHTML
    assert.ok(drawerHtml.includes('Worker #1'))
    assert.equal(/>Worker</.test(drawerHtml), false)
    assert.equal(drawerHtml.includes('Worktree ↗'), false)
    assert.equal(drawerHtml.includes('Abrir Worktree ↗'), false)
    assert.equal(drawerHtml.includes('data-open-workspace'), false)
    // Handoff · Orca-Dev com Abrir chat ↗ e Bot principal com Abrir chat ↗.
    assert.ok(drawerHtml.includes('Handoff · Orca-Dev'))
    assert.ok(drawerHtml.includes('chat d11e1255'))
    assert.ok(
      drawerHtml.includes('data-open-bot="bot-orca"') &&
        drawerHtml.includes('data-chat-id="d11e1255-fe71-41ab-8814-15ad5ad36062"')
    )
    assert.ok(
      drawerHtml.includes('data-open-bot="bot-team"') &&
        drawerHtml.includes('data-chat-id="28c735de-83bd-47a0-b3aa-cf77d2bc1f7c"')
    )
    assert.ok(drawerHtml.includes('Abrir chat ↗'))
    // Clicar em Worker #1 encerrado abre o relatório (fallback sem relatório salvo), sem terminal.
    const openWorkspaceBefore = requests.filter((r) => r.name === 'action:open-workspace').length
    clickDrawer({ toggleWorkerReport: 'ctx_ended' })
    await flush()
    drawerHtml = drawer.innerHTML
    assert.ok(
      requests.some(
        (r) => r.name === 'action:worker-report' && r.input?.dispatchId === 'ctx_ended'
      )
    )
    assert.equal(
      requests.filter((r) => r.name === 'action:open-workspace').length,
      openWorkspaceBefore
    )
    assert.ok(drawerHtml.includes('Relatório final não registrado'))
    assert.ok(drawerHtml.includes('orca orchestration worker-show --dispatch ctx_ended'))
    assert.ok(
      drawerHtml.includes(
        'data-copy-command="orca orchestration worker-show --dispatch ctx_ended"'
      )
    )
    assert.equal(drawerHtml.includes('data-worker-report="ctx_ended"'), true)
    // Copiar ID técnico não abre outro relatório.
    const reportRequestsBefore = requests.filter((r) => r.name === 'action:worker-report').length
    clickDrawer({ copyDispatchId: 'ctx_ended_wt' })
    await flush()
    assert.equal(
      requests.filter((r) => r.name === 'action:worker-report').length,
      reportRequestsBefore
    )

    // Item 120: worker encerrado com worktree em disco não mostra botões de worktree (sem terminal ativo).
    openItem(currentSnapshot.items[1])
    drawerHtml = drawer.innerHTML
    assert.equal(drawerHtml.includes('Worktree ↗'), false)
    assert.equal(drawerHtml.includes('Abrir Worktree ↗'), false)
    assert.equal(drawerHtml.includes('data-open-workspace'), false)
    const wsBefore = requests.filter((r) => r.name === 'action:open-workspace').length
    clickDrawer({ toggleWorkerReport: 'ctx_ended_wt' })
    await flush()
    drawerHtml = drawer.innerHTML
    assert.equal(
      requests.filter((r) => r.name === 'action:open-workspace').length,
      wsBefore,
      'clicar em Worker #N encerrado não pode abrir workspace/terminal'
    )
    assert.ok(drawerHtml.includes('data-worker-report="ctx_ended_wt"'))
    assert.equal(drawerHtml.includes('Worktree ↗'), false)
    assert.equal(drawerHtml.includes('data-open-workspace'), false)
    assert.ok(drawerHtml.includes('Entrega pronta'))
    assert.ok(drawerHtml.includes('<strong>tudo</strong>'))
    assert.ok(drawerHtml.includes('Concluído'))
    assert.ok(drawerHtml.includes('20/12/2026 17:00 BRT'))
    assert.ok(drawerHtml.includes('20/12/2026 18:00 BRT'))
    assert.ok(drawerHtml.includes('duração 1h0m0s'))
    assert.ok(drawerHtml.includes('branch release-v1.3.0'))
    assert.ok(drawerHtml.includes('https://github.com/athosroque/team-flow-cockpit/pull/18'))
    // Preserva o relatório aberto no snapshot:refresh (reconciliação/estado).
    const refreshed = JSON.parse(JSON.stringify(currentSnapshot)) as TelemetrySnapshot
    refreshed.revision = 2
    const refreshedItem = refreshed.items.find((entry) => entry.number === 120)
    assert.ok(refreshedItem)
    refreshedItem.title = 'Worker com worktree atualizado'
    currentSnapshot = refreshed
    for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(refreshed)
    await flush()
    assert.equal(drawer.hidden, false)
    assert.ok(drawer.innerHTML.includes('Worker com worktree atualizado'))
    assert.ok(drawer.innerHTML.includes('data-worker-report="ctx_ended_wt"'))
    assert.ok(drawer.innerHTML.includes('Entrega pronta'))
    assert.ok(drawer.innerHTML.includes('<strong>tudo</strong>'))

    // Item 121: Worker #1 ativo mantém Abrir Worktree no topo e Worktree no card/report.
    openItem(currentSnapshot.items[2])
    drawerHtml = drawer.innerHTML
    assert.ok(drawerHtml.includes('Worker #1'))
    assert.ok(drawerHtml.includes('Abrir Worktree ↗'))
    assert.ok(drawerHtml.includes('>Worktree ↗</button>'))
    assert.ok(drawerHtml.includes('data-open-workspace="ws-active"'))
    clickDrawer({ toggleWorkerReport: 'ctx_active' })
    await flush()
    drawerHtml = drawer.innerHTML
    assert.ok(drawerHtml.includes('data-worker-report="ctx_active"'))
    assert.ok(drawerHtml.includes('>Worktree ↗</button>'))
    assert.ok(drawerHtml.includes('data-open-exec-state="active"'))
    clickDrawer({ closeWorkerReport: '1' })
    await flush()
    const activeReportRequests =
      requests.filter(
        (r) => r.name === 'action:worker-report' && r.input?.dispatchId === 'ctx_active'
      ).length
    const openWsTarget = new MockElement({
      dataset: {
        openWorkspace: 'ws-active',
        workspaceBranch: 'feat/active',
        workspaceIdentity: 'repo::C:/active',
        workspaceHost: 'local',
        openDispatch: 'ctx_active',
        openExecState: 'active'
      }
    })
    drawer.dispatch('click', { target: openWsTarget, stopPropagation: () => undefined })
    await flush()
    assert.ok(
      requests.some(
        (r) => r.name === 'action:open-workspace' && r.input?.workspaceId === 'ws-active'
      )
    )
    assert.equal(
      requests.filter(
        (r) =>
          r.name === 'action:worker-report' &&
          r.input?.dispatchId === 'ctx_active'
      ).length,
      activeReportRequests,
      'clicar no workspace do worker ativo não deve abrir relatório de encerrado'
    )
  } finally {
    for (const key of bindings) {
      const value = previous.get(key)
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
      else (globalThis as Record<string, unknown>)[key] = value
    }
  }
})
