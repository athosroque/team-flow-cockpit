import { assert, test } from 'orca/testing'
import { PIPELINE_VIEW_STORAGE_KEY } from './data/kanban-esteira'
import {
  BACKLOG_ACTIVE_OVERRIDES_STORAGE_KEY,
  BACKLOG_STORAGE_KEY
} from './data/backlog-esteira'
import type { BotNode, TaskFlowItem, TelemetrySnapshot, WorkerExecution } from './types'

type MockListener = (event: any) => void

interface MockTargetOptions {
  id?: string
  dataset?: Record<string, string>
  className?: string
}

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

  constructor(options: MockTargetOptions = {}) {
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

  replaceWith(): void {
    return undefined
  }
}

function createStorage(initial: Record<string, string> = {}) {
  const data = { ...initial }
  return {
    getItem: (key: string) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value
    },
    removeItem: (key: string) => {
      delete data[key]
    },
    dump: () => ({ ...data })
  }
}

function storedList(storage: ReturnType<typeof createStorage>, key: string): string[] {
  const raw = storage.dump()[key]
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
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
    taskId: 'task',
    parentBotId: 'bot-orca',
    parentBotName: 'Orca-Dev',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'wt',
    state: 'working',
    liveness: 'live',
    startedAtMs: Date.now() - 51 * 60_000,
    ...overrides
  }
}

function makeItem(overrides: Partial<TaskFlowItem> & { number: number }): TaskFlowItem {
  return {
    title: `Item ${overrides.number}`,
    ownerBotId: 'bot-orca',
    ownerBotName: 'Orca-Dev',
    currentStage: 'autor',
    nextStepLabel: 'Avançar',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: Date.now() - 60_000,
    ...overrides
  }
}

function liveSnapshot(revision = 1): TelemetrySnapshot {
  const now = Date.now()
  const worker128 = makeWorker({
    dispatchId: 'ctx_128',
    itemNumber: 128,
    itemTitle: 'Fork Orca: release app.asar via Team lead-3D',
    startedAtMs: now - 51 * 60_000
  })
  const botOrca = makeBot({
    id: 'bot-orca',
    name: 'Orca-Dev',
    liveState: 'working',
    activeWorkers: [worker128],
    openItemsCount: 7
  })
  const botFe = makeBot({
    id: 'bot-fe',
    name: 'Frontend-3D',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/B1.svg' },
    accentHex: '#238636',
    openItemsCount: 1
  })
  const botLead = makeBot({
    id: 'bot-lead',
    name: 'Team lead-3D',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/B1.svg' },
    accentHex: '#238636',
    openItemsCount: 2,
    needsYouCount: 1
  })
  const botAud = makeBot({ id: 'bot-aud', name: 'Auditor-3D' })
  const botRepo = makeBot({ id: 'bot-repo', name: 'Repo-Xeon' })
  const botVal = makeBot({ id: 'bot-val', name: 'Validador-Entregas' })
  const items: TaskFlowItem[] = [
    makeItem({
      number: 128,
      title: 'Fork Orca: release app.asar via Team lead-3D',
      currentStage: 'release',
      status: 'in-progress',
      linkedPrNumber: 7,
      linkedPrState: 'merged',
      linkedDispatches: ['ctx_128'],
      activeWorkerCount: 1,
      linkedWorkspaceLabel: 'fix-foco-chat-estruturado',
      linkedWorkspaceBranch: 'refs/heads/athosroque/fix-foco-chat-estruturado'
    }),
    makeItem({
      number: 6,
      title: 'Host API do Orca (PR #67413) · resolve-conflict',
      currentStage: 'integration',
      status: 'waiting',
      doneMeans: 'PR revisado e decisão de merge concluída',
      linkedPrNumber: 67413,
      linkedPrState: 'open',
      linkedWorkspaceLabel: 'pr67413-resolve-conflict',
      linkedWorkspaceBranch: 'refs/heads/athosroque/pr67413-resolve-conflict',
      linkedDispatches: ['ctx_806']
    }),
    makeItem({
      number: 10,
      title: 'stablyai/orca: focar chat estruturado do worker',
      currentStage: 'auditor',
      status: 'waiting',
      linkedPrNumber: 69926,
      linkedPrState: 'open',
      linkedDispatches: ['ctx_10']
    }),
    makeItem({
      number: 126,
      title: 'Limpar envelope de agent mail',
      ownerBotId: 'bot-lead',
      ownerBotName: 'Team lead-3D',
      currentStage: 'release',
      status: 'waiting',
      linkedPrNumber: 25,
      linkedPrState: 'merged'
    }),
    makeItem({
      number: 118,
      title: 'Aprovar preço/capa do suporte Headphone',
      ownerBotId: 'bot-lead',
      ownerBotName: 'Team lead-3D',
      currentStage: 'human-gate',
      status: 'needs-you',
      question: 'Aprovar preço e capa?'
    }),
    makeItem({
      number: 90,
      title: 'Handoff para integração',
      currentStage: 'autor',
      status: 'waiting',
      assigneeBotName: 'Repo-Xeon'
    }),
    makeItem({
      number: 91,
      title: 'Handoff para validação',
      currentStage: 'autor',
      status: 'waiting',
      assigneeBotName: 'Validador-Entregas'
    }),
    makeItem({
      number: 32,
      title: 'Fase 2 V6 Híbrida: mega-menu 2 painéis',
      ownerBotId: 'bot-fe',
      ownerBotName: 'Frontend-3D',
      currentStage: 'autor',
      status: 'planned',
      nextStepLabel: 'Na fila — aguardando início'
    })
  ]
  return {
    generatedAtMs: now,
    revision,
    bots: [botOrca, botFe, botLead, botAud, botRepo, botVal],
    sessionBots: {},
    items,
    edges: [],
    summary: { needsYou: 1, inProgress: 4, waiting: 3, activeWorkersLocal: 1, activeWorkersSsh: 0 },
    warnings: []
  }
}

function columnSlice(html: string, columnId: string): string {
  const start = html.indexOf(`data-kb-col="${columnId}"`)
  if (start < 0) return ''
  const next = html.indexOf('data-kb-col="', start + 1)
  return html.slice(start, next < 0 ? undefined : next)
}

test('Esteira por sinais reais + aba Backlog: colunas, Mover/Trazer, localStorage, proteção automática, Lista e Kanban', async () => {
  const storage = createStorage({ [PIPELINE_VIEW_STORAGE_KEY]: 'kanban' })
  const root = new MockElement()
  const drawer = new MockElement()
  const backdrop = new MockElement()
  drawer.hidden = true
  const elements = new Map<string, MockElement>([
    ['root', root],
    ['drawer', drawer],
    ['drawer-backdrop', backdrop]
  ])
  const documentListeners = new Map<string, MockListener[]>()
  const windowListeners = new Map<string, MockListener[]>()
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
    addEventListener: (type: string, listener: MockListener) => {
      const list = windowListeners.get(type) ?? []
      list.push(listener)
      windowListeners.set(type, list)
    },
    removeEventListener: () => undefined
  }
  const pluginListeners = new Map<string, MockListener[]>()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string) => {
        if (name === 'snapshot:initial') return liveSnapshot(1)
        if (name === 'action:items-history') {
          return { ok: true, items: [], fetchedAtMs: Date.now(), cached: false }
        }
        return liveSnapshot(1)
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
  let lastClickStopped = false
  const clickRoot = (dataset: Record<string, string>): void => {
    lastClickStopped = false
    root.dispatch('click', {
      target: new MockElement({ dataset }),
      stopPropagation: () => {
        lastClickStopped = true
      }
    })
  }
  const clickDrawer = (dataset: Record<string, string>): void => {
    drawer.dispatch('click', { target: new MockElement({ dataset }), stopPropagation: () => undefined })
  }
  const emitSnapshot = (next: TelemetrySnapshot): void => {
    for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
  }
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    let html = root.innerHTML
    assert.ok(html.includes('cockpit'))

    // 1) Abas Ativos (N) | Backlog (N) | Finalizados e colunas novas na ordem do funil.
    assert.ok(html.includes('data-items-tab="active"'))
    assert.ok(html.includes('Ativos (7)'))
    assert.ok(html.includes('data-items-tab="backlog"'))
    assert.ok(html.includes('Backlog (1)'))
    assert.ok(html.includes('data-items-tab="completed"'))
    const labels = ['1·Execução', '2·Revisão', '3·Integração', '4·Validação', 'Decisão humana']
    let cursor = -1
    for (const label of labels) {
      const idx = html.indexOf(`>${label}<`)
      assert.ok(idx > cursor, `coluna ${label} deveria aparecer depois da anterior`)
      cursor = idx
    }
    assert.equal(html.includes('1·Autor + Worker'), false)
    assert.equal(html.includes('4·Liderança'), false)

    // 2) Sinais reais: #128 ativo em Execução (#6/#10 juntos em Revisão), handoffs em Integração/Validação.
    const execCol = columnSlice(html, 'stage:spec+autor+review-local')
    assert.ok(execCol.includes('data-kb-item="local:bot-orca:128"'))
    assert.ok(execCol.includes('● Worker #1'))
    const reviewCol = columnSlice(html, 'stage:auditor')
    assert.ok(reviewCol.includes('data-kb-item="local:bot-orca:6"'))
    assert.ok(reviewCol.includes('data-kb-item="local:bot-orca:10"'))
    assert.ok(reviewCol.includes('PR #67413'))
    assert.ok(reviewCol.includes('PR #69926'))
    const integrationCol = columnSlice(html, 'stage:integration')
    assert.ok(integrationCol.includes('data-kb-item="local:bot-orca:90"'))
    const validationCol = columnSlice(html, 'stage:release')
    assert.ok(validationCol.includes('data-kb-item="local:bot-lead:126"'))
    assert.ok(validationCol.includes('data-kb-item="local:bot-orca:91"'))
    const gateCol = columnSlice(html, 'stage:human-gate')
    assert.ok(gateCol.includes('data-kb-item="local:bot-lead:118"'))
    // #32 (planned sem worker) não está no board ativo.
    assert.equal(html.includes('data-kb-item="local:bot-fe:32"'), false)
    assert.ok(html.includes('Needs you · 1'))
    // Card e drawer possuem ação compacta com tooltip claro.
    assert.ok(reviewCol.includes('data-backlog-action="backlog"'))
    assert.ok(reviewCol.includes('data-backlog-key="local:bot-orca:6"'))
    assert.ok(
      reviewCol.includes(
        'title="Mover para o Backlog local do cockpit (não altera o status do item no Orca)">Backlog</button>'
      )
    )
    assert.ok(reviewCol.includes('Backlog local do cockpit'))
    assert.equal(reviewCol.includes('Mover p/ Backlog'), false)
    // Worktree/branch ficam só no tooltip do card (sem pílula/slug visível).
    assert.equal(reviewCol.includes('kb-pill-repo'), false)
    assert.ok(reviewCol.includes('Worktree: pr67413-resolve-conflict'))
    assert.ok(reviewCol.includes('Branch: refs/heads/athosroque/pr67413-resolve-conflict'))

    // 3) Mover p/ Backlog pelo card persiste em localStorage, para a propagação e não abre o Drawer.
    clickRoot({ backlogAction: 'backlog', backlogKey: 'local:bot-orca:6' })
    assert.equal(lastClickStopped, true)
    html = root.innerHTML
    assert.equal(drawer.hidden, true)
    assert.deepEqual(storedList(storage, BACKLOG_STORAGE_KEY), ['local:bot-orca:6'])
    assert.equal(html.includes('data-kb-item="local:bot-orca:6"'), false)
    assert.ok(html.includes('Backlog (2)'))
    assert.ok(html.includes('Ativos (6)'))

    // 4) Aba Backlog lista #6 (Estacionado) e #32 (Planejado), clicáveis para o mesmo Drawer.
    clickRoot({ itemsTab: 'backlog' })
    html = root.innerHTML
    assert.ok(html.includes('data-dom-key="backlog-panel"'))
    assert.ok(html.includes('data-dom-key="backlog:local:bot-orca:6"'))
    assert.ok(html.includes('data-dom-key="backlog:local:bot-fe:32"'))
    assert.ok(html.includes('Estacionado'))
    assert.ok(html.includes('Planejado'))
    assert.ok(html.includes('Trazer p/ Ativos'))
    assert.ok(html.includes('data-pipe-view="list"') === false)
    assert.equal(html.includes('data-kb-board'), false)

    clickRoot({ openItem: 'local:bot-orca:6' })
    assert.equal(drawer.hidden, false)
    assert.match(drawer.innerHTML, /Host API do Orca \(PR #67413\)/)
    assert.ok(drawer.innerHTML.includes('3·Revisão'))
    assert.ok(drawer.innerHTML.includes('Trazer p/ Ativos'))
    assert.ok(drawer.innerHTML.includes('data-backlog-action="active"'))

    // 5) Trazer p/ Ativos pelo Drawer mantém o Drawer aberto e devolve #6 para Revisão.
    clickDrawer({ backlogAction: 'active', backlogKey: 'local:bot-orca:6' })
    assert.equal(drawer.hidden, false)
    assert.ok(drawer.innerHTML.includes('Mover p/ Backlog'))
    assert.deepEqual(storedList(storage, BACKLOG_STORAGE_KEY), [])
    html = root.innerHTML
    assert.equal(html.includes('data-dom-key="backlog:local:bot-orca:6"'), false)
    clickRoot({ itemsTab: 'active' })
    html = root.innerHTML
    assert.ok(columnSlice(html, 'stage:auditor').includes('data-kb-item="local:bot-orca:6"'))

    // 6) planned nativo (#32): Trazer p/ Ativos cria override local e o botão volta a funcionar.
    clickRoot({ itemsTab: 'backlog' })
    clickRoot({ backlogAction: 'active', backlogKey: 'local:bot-fe:32' })
    assert.deepEqual(storedList(storage, BACKLOG_ACTIVE_OVERRIDES_STORAGE_KEY), ['local:bot-fe:32'])
    assert.deepEqual(storedList(storage, BACKLOG_STORAGE_KEY), [])
    html = root.innerHTML
    assert.ok(html.includes('Backlog (0)'))
    assert.ok(html.includes('Nenhum item no backlog.'))
    clickRoot({ itemsTab: 'active' })
    html = root.innerHTML
    assert.ok(html.includes('Ativos (8)'))
    assert.ok(columnSlice(html, 'stage:spec+autor+review-local').includes('data-kb-item="local:bot-fe:32"'))

    // Mover o planned de volta para o Backlog limpa o override.
    clickRoot({ backlogAction: 'backlog', backlogKey: 'local:bot-fe:32' })
    assert.deepEqual(storedList(storage, BACKLOG_ACTIVE_OVERRIDES_STORAGE_KEY), [])
    assert.deepEqual(storedList(storage, BACKLOG_STORAGE_KEY), ['local:bot-fe:32'])

    // 7) Modo Lista preserva a ação compacta Mover p/ Backlog na linha.
    clickRoot({ itemsTab: 'active' })
    clickRoot({ pipeView: 'list' })
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'list')
    html = root.innerHTML
    assert.ok(html.includes('class="table-pipe"'))
    assert.ok(html.includes('data-dom-key="pipe:local:bot-orca:10"'))
    const row10Start = html.indexOf('data-dom-key="pipe:local:bot-orca:10"')
    const row10 = html.slice(row10Start, html.indexOf('data-dom-key="pipe:', row10Start + 10))
    assert.ok(row10.includes('data-backlog-action="backlog"'))
    assert.ok(row10.includes('data-backlog-key="local:bot-orca:10"'))
    assert.ok(row10.includes('Mover p/ Backlog'))
    clickRoot({ backlogAction: 'backlog', backlogKey: 'local:bot-orca:10' })
    assert.deepEqual(storedList(storage, BACKLOG_STORAGE_KEY), ['local:bot-fe:32', 'local:bot-orca:10'])
    html = root.innerHTML
    assert.equal(html.includes('data-dom-key="pipe:local:bot-orca:10"'), false)
    // Abre o Drawer de #10 pelo Backlog e confere estágio classificado (2·Revisão).
    clickRoot({ itemsTab: 'backlog' })
    clickRoot({ openItem: 'local:bot-orca:10' })
    assert.equal(drawer.hidden, false)
    assert.ok(drawer.innerHTML.includes('3·Revisão'))
    assert.ok(drawer.innerHTML.includes('Trazer p/ Ativos'))

    // 8) Proteção automática: item estacionado que ganha worker ativo ou needs-you volta p/ Ativos.
    clickRoot({ backlogAction: 'backlog', backlogKey: 'local:bot-orca:6' })
    assert.ok(storedList(storage, BACKLOG_STORAGE_KEY).includes('local:bot-orca:6'))
    const next = liveSnapshot(2)
    const item10 = next.items.find((item) => item.number === 10)
    const item6 = next.items.find((item) => item.number === 6)
    assert.ok(item10 && item6)
    item10.status = 'in-progress'
    item10.currentStage = 'release'
    item10.linkedDispatches = ['ctx_10_live']
    item10.activeWorkerCount = 1
    item6.status = 'needs-you'
    item6.question = 'Confirmar merge?'
    const orcaBot = next.bots.find((bot) => bot.id === 'bot-orca')
    assert.ok(orcaBot)
    orcaBot.activeWorkers = [
      ...orcaBot.activeWorkers,
      makeWorker({ dispatchId: 'ctx_10_live', itemNumber: 10, itemTitle: item10.title })
    ]
    emitSnapshot(next)
    html = root.innerHTML
    assert.equal(drawer.hidden, false)
    assert.deepEqual(storedList(storage, BACKLOG_STORAGE_KEY), ['local:bot-fe:32'])
    assert.ok(html.includes('Backlog (1)'))
    assert.ok(html.includes('Ativos (7)'))
    // #6 needs-you aparece na faixa/coluna de decisão humana; #10 com worker ativo em Execução.
    clickRoot({ itemsTab: 'active' })
    clickRoot({ pipeView: 'kanban' })
    html = root.innerHTML
    assert.ok(columnSlice(html, 'stage:spec+autor+review-local').includes('data-kb-item="local:bot-orca:10"'))
    assert.ok(columnSlice(html, 'stage:human-gate').includes('data-kb-item="local:bot-orca:6"'))
    assert.ok(html.includes('Needs you · 2'))

    // 9) Item fechado (done) vai para Finalizados e limpa entrada obsoleta do storage.
    const closed = liveSnapshot(3)
    const item32 = closed.items.find((item) => item.number === 32)
    assert.ok(item32)
    item32.status = 'done'
    emitSnapshot(closed)
    assert.deepEqual(storedList(storage, BACKLOG_STORAGE_KEY), [])
    html = root.innerHTML
    assert.equal(html.includes('data-kb-item="local:bot-fe:32"'), false)
    clickRoot({ itemsTab: 'completed' })
    html = root.innerHTML
    assert.ok(html.includes('data-items-tab="completed"'))
  } finally {
    for (const key of bindings) {
      const value = previous.get(key)
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
      else (globalThis as Record<string, unknown>)[key] = value
    }
  }
})
