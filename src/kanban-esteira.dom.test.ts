import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PIPELINE_VIEW_STORAGE_KEY } from './data/kanban-esteira'
import type {
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenUsageSummary,
  WorkerExecution
} from './types'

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

function createStorage(initial: Record<string, string> = {}): {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
  dump: () => Record<string, string>
} {
  const data = { ...initial }
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value
    },
    removeItem: (key) => {
      delete data[key]
    },
    dump: () => ({ ...data })
  }
}

function tokens(partial: Partial<TokenUsageSummary> = {}): TokenUsageSummary {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, ...partial }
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

function kanbanSnapshot(revision = 1): TelemetrySnapshot {
  const now = Date.now()
  const liveWorker: WorkerExecution = {
    dispatchId: 'ctx_live',
    taskId: 'task-live',
    parentBotId: 'bot-orca',
    parentBotName: 'Orca-Dev',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: 'ws-live',
    workspaceLabel: 'kanban-esteira-opcao-a',
    state: 'working',
    startedAtMs: now - (4 * 60_000 + 5_000),
    itemNumber: 127,
    itemTitle: 'Kanban de itens ativos na esteira do cockpit'
  }
  const botOrca = makeBot({
    id: 'bot-orca',
    name: 'Orca-Dev',
    liveState: 'working',
    activeWorkers: [liveWorker],
    openItemsCount: 3,
    needsYouCount: 0,
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#1f6feb',
    hostId: 'local',
    hostKind: 'local'
  })
  const botLead = makeBot({
    id: 'bot-lead',
    name: 'Team lead-3D',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/B1.svg' },
    accentHex: '#238636',
    hostId: 'runtime:remote-1',
    hostKind: 'ssh',
    hostDetail: 'paired-env',
    openItemsCount: 2,
    needsYouCount: 1
  })
  const items: TaskFlowItem[] = [
    {
      number: 127,
      title: 'Kanban de itens ativos na esteira do cockpit',
      ownerBotId: 'bot-orca',
      ownerBotName: 'Orca-Dev',
      currentStage: 'autor',
      nextStepLabel: 'Abrir PR e aguardar CI',
      status: 'in-progress',
      progressPct: 40,
      linkedDispatches: ['ctx_live'],
      updatedAtMs: now - 60_000,
      createdAtMs: now - 2 * 3_600_000,
      repoName: 'team-flow-cockpit',
      linkedPrNumber: 42,
      linkedPrState: 'open',
      linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/42',
      usage: {
        tokens: tokens({ input: 42_000, output: 3_000, cacheRead: 12_000 })
      }
    },
    {
      number: 10,
      title: 'Revisar fluxo de esteira no painel',
      ownerBotId: 'bot-orca',
      ownerBotName: 'Orca-Dev',
      currentStage: 'auditor',
      nextStepLabel: 'Aguardar revisão',
      status: 'reviewing',
      progressPct: 70,
      linkedDispatches: [],
      updatedAtMs: now - 120_000,
      createdAtMs: now - 6 * 86_400_000,
      linkedPrNumber: 69926,
      linkedPrState: 'open',
      linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/69926'
    },
    {
      number: 126,
      title: 'Limpar envelope de agent mail na linha Pedido',
      ownerBotId: 'bot-lead',
      ownerBotName: 'Team lead-3D',
      currentStage: 'release',
      nextStepLabel: 'Publicar no ar',
      status: 'waiting',
      progressPct: 92,
      linkedDispatches: [],
      updatedAtMs: now - 18 * 60_000,
      createdAtMs: now - 18 * 60_000,
      repoName: 'team-flow-cockpit',
      linkedPrNumber: 25,
      linkedPrState: 'merged',
      linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/25'
    },
    {
      number: 118,
      title: 'Aprovar preço/capa do suporte Headphone',
      ownerBotId: 'bot-lead',
      ownerBotName: 'Team lead-3D',
      currentStage: 'human-gate',
      nextStepLabel: 'Aguardar decisão humana',
      status: 'needs-you',
      progressPct: 60,
      question: 'Aprovar preço e capa?',
      linkedDispatches: [],
      updatedAtMs: now - 300_000,
      createdAtMs: now - 2 * 3_600_000
    }
  ]
  return {
    generatedAtMs: now,
    revision,
    bots: [botOrca, botLead],
    sessionBots: {},
    items,
    edges: [],
    summary: { needsYou: 1, inProgress: 2, waiting: 1, activeWorkersLocal: 1, activeWorkersSsh: 0 },
    warnings: []
  }
}

function columnSlice(html: string, columnId: string): string {
  const start = html.indexOf(`data-kb-col="${columnId}"`)
  if (start < 0) return ''
  const next = html.indexOf('data-kb-col="', start + 1)
  return html.slice(start, next < 0 ? undefined : next)
}

test('Kanban da esteira (Opção A): toggle persistente, colunas reais, colapso, Needs you, filtros, Drawer e refresh ao vivo', async () => {
  const snapshot = kanbanSnapshot(1)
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
        if (name === 'snapshot:initial') return snapshot
        return snapshot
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
    for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
  }
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    let html = root.innerHTML
    assert.ok(html.includes('cockpit'))

    // 1) Preferência persistida em localStorage abre direto no Kanban (sem tabela Lista).
    assert.ok(html.includes('data-dom-key="kb-board"'))
    assert.ok(html.includes('data-dom-key="kb-wrap"'))
    assert.equal(html.includes('class="table-pipe"'), false)
    assert.ok(html.includes('data-pipe-view="list" aria-pressed="false">Lista</button>'))
    assert.ok(html.includes('data-pipe-view="kanban" aria-pressed="true">Kanban</button>'))
    // Faixa global de pendências sai de cena no Kanban (a faixa fixa Needs you assume).
    assert.equal(html.includes('data-dom-key="human-gate"'), false)

    // 2) Faixa fixa Needs you no topo do board, com badge, resumo e ação clicável.
    const stripIdx = html.indexOf('data-dom-key="kb-needs-strip"')
    const boardIdx = html.indexOf('data-dom-key="kb-board"')
    assert.ok(stripIdx >= 0 && boardIdx > stripIdx)
    const strip = html.slice(stripIdx, boardIdx)
    assert.ok(strip.includes('Needs you · 1'))
    assert.ok(strip.includes('#118 · Aprovar preço/capa do suporte Headphone'))
    assert.ok(strip.includes('Decidir ↗'))
    assert.ok(strip.includes('data-open-item="runtime:remote-1:bot-lead:118"'))

    // 3) Colunas pelos estágios reais do domínio, na ordem do funil.
    const labels = ['1·Execução', '2·Revisão', '3·Integração', '4·Validação', 'Decisão humana']
    let cursor = -1
    for (const label of labels) {
      const idx = html.indexOf(`>${label}<`)
      assert.ok(idx > cursor, `coluna ${label} deveria aparecer depois da anterior`)
      cursor = idx
    }
    assert.ok(html.includes('kb-dot kb-dot-work'))
    assert.ok(html.includes('kb-dot kb-dot-review'))
    assert.ok(html.includes('kb-dot kb-dot-release'))
    assert.ok(html.includes('kb-dot kb-dot-gate'))

    // 4) Coluna vazia (3·Integração) colapsa em faixa estreita com contador 0 e título vertical.
    const integrationCollapsed = columnSlice(html, 'stage:integration')
    assert.ok(integrationCollapsed.includes('kb-col-collapsed'))
    assert.ok(integrationCollapsed.includes('data-kb-collapsed="1"'))
    assert.ok(integrationCollapsed.includes('<span class="kb-col-count">0</span>'))
    assert.ok(integrationCollapsed.includes('<span class="kb-col-vert">3·Integração</span>'))
    assert.equal(integrationCollapsed.includes('kb-card'), false)

    // Colunas com itens ficam abertas com contador numérico.
    const autorCol = columnSlice(html, 'stage:spec+autor+review-local')
    assert.ok(autorCol.includes('data-kb-count="1"'))
    assert.ok(autorCol.includes('data-dom-key="kb-card:local:bot-orca:127"'))
    assert.ok(autorCol.includes('kb-card kb-card-live'))
    assert.ok(autorCol.includes('● Worker #1'))
    assert.ok(autorCol.includes('data-relative-kind="elapsed"'))
    assert.ok(autorCol.includes('title="Kanban de itens ativos na esteira do cockpit"'))
    assert.ok(autorCol.includes('PR #42'))
    assert.ok(autorCol.includes('team-flow-cockpit'))
    assert.ok(autorCol.includes('↑42,0k ↓3,0k'))
    assert.ok(autorCol.includes('../assets/bot-mascots/A1.svg'))
    assert.ok(autorCol.includes('Local'))
    assert.ok(autorCol.includes('data-open-item="local:bot-orca:127"'))
    const auditorCol = columnSlice(html, 'stage:auditor')
    assert.ok(auditorCol.includes('data-kb-count="1"'))
    assert.ok(auditorCol.includes('PR #69926'))
    assert.equal(auditorCol.includes('kb-live-pill'), false)
    const releaseCol = columnSlice(html, 'stage:release')
    assert.ok(releaseCol.includes('data-kb-count="1"'))
    assert.ok(releaseCol.includes('data-dom-key="kb-card:runtime:remote-1:bot-lead:126"'))
    assert.ok(releaseCol.includes('PR #25'))
    assert.ok(releaseCol.includes('SSH'))
    const gateCol = columnSlice(html, 'stage:human-gate')
    assert.ok(gateCol.includes('kb-card kb-card-needs'))
    assert.ok(gateCol.includes('data-dom-key="kb-card:runtime:remote-1:bot-lead:118"'))

    // 5) Clique no card abre o mesmo Drawer detalhado do item (data-open-item).
    clickRoot({ openItem: 'local:bot-orca:10' })
    assert.equal(drawer.hidden, false)
    assert.match(drawer.innerHTML, /Revisar fluxo de esteira no painel/)
    clickRoot({ openItem: 'runtime:remote-1:bot-lead:118' })
    assert.match(drawer.innerHTML, /Aprovar preço\/capa do suporte Headphone/)

    // 6) Coluna vazia pode ser inspecionada (expande) e recolhida de novo.
    clickRoot({ kbColToggle: 'stage:integration' })
    html = root.innerHTML
    assert.ok(html.includes('data-kb-col="stage:integration" data-kb-count="0"'))
    assert.ok(columnSlice(html, 'stage:integration').includes('Sem itens neste estágio.'))
    assert.ok(columnSlice(html, 'stage:integration').includes('kb-dot kb-dot-integration'))
    clickRoot({ kbColToggle: 'stage:integration' })
    html = root.innerHTML
    assert.ok(html.includes('data-kb-col="stage:integration" data-kb-collapsed="1"'))

    // 7) Filtros da esteira valem também no Kanban: quick filter `needs` deixa só o Needs you.
    clickRoot({ quick: 'needs' })
    html = root.innerHTML
    assert.ok(html.includes('data-kb-item="runtime:remote-1:bot-lead:118"'))
    assert.equal(html.includes('data-kb-item="local:bot-orca:127"'), false)
    assert.equal(html.includes('data-kb-item="local:bot-orca:10"'), false)
    assert.ok(html.includes('Needs you · 1'))
    assert.equal((html.match(/data-kb-collapsed="1"/g) ?? []).length, 4)
    clickRoot({ quick: 'needs' })
    html = root.innerHTML
    assert.ok(html.includes('data-kb-item="local:bot-orca:127"'))
    assert.ok(html.includes('data-kb-item="runtime:remote-1:bot-lead:126"'))

    // Filtro por bot selecionado também filtra as colunas e a faixa Needs you.
    clickRoot({ selectBot: 'bot-lead' })
    html = root.innerHTML
    assert.equal(html.includes('data-kb-item="local:bot-orca:127"'), false)
    assert.ok(html.includes('data-kb-item="runtime:remote-1:bot-lead:126"'))
    assert.ok(html.includes('Needs you · 1'))
    clickRoot({ selectBot: 'bot-lead' })
    html = root.innerHTML
    assert.ok(html.includes('data-kb-item="local:bot-orca:127"'))

    // Sem item needs-you no filtro atual, a faixa Needs you some por completo.
    clickRoot({ selectBot: 'bot-orca' })
    html = root.innerHTML
    assert.equal(html.includes('data-kb-needs-strip'), false)
    assert.ok(html.includes('data-kb-item="local:bot-orca:127"'))
    clickRoot({ selectBot: 'bot-orca' })
    html = root.innerHTML
    assert.ok(html.includes('data-kb-needs-strip'))

    // 8) snapshot:refresh reconcilia DOM ao vivo sem fechar o Drawer nem voltar para Lista.
    // Regra de ouro: worker ativo mantém o item em 1·Execução mesmo com currentStage=integration.
    const refreshed = kanbanSnapshot(2)
    const moved = refreshed.items.find((item) => item.number === 127)
    assert.ok(moved)
    moved.currentStage = 'integration'
    moved.title = 'Kanban de itens ativos na esteira do cockpit (em integração)'
    emitSnapshot(refreshed)
    html = root.innerHTML
    assert.ok(html.includes('data-dom-key="kb-board"'))
    assert.equal(html.includes('class="table-pipe"'), false)
    assert.ok(html.includes('data-pipe-view="kanban" aria-pressed="true"'))
    assert.equal(html.includes('data-kb-item="local:bot-orca:127"'), true)
    const autorStill = columnSlice(html, 'stage:spec+autor+review-local')
    assert.ok(autorStill.includes('data-kb-count="1"'))
    assert.ok(autorStill.includes('(em integração)'))
    const integrationAfter = columnSlice(html, 'stage:integration')
    assert.ok(integrationAfter.includes('data-kb-collapsed="1"'))
    assert.equal(integrationAfter.includes('kb-card'), false)
    assert.equal(drawer.hidden, false)
    assert.match(drawer.innerHTML, /Aprovar preço\/capa do suporte Headphone/)

    // Sem worker ativo e com PR mergeado, o mesmo item vai para 4·Validação.
    const settled = kanbanSnapshot(3)
    const settledMoved = settled.items.find((item) => item.number === 127)
    assert.ok(settledMoved)
    settledMoved.status = 'waiting'
    settledMoved.linkedPrState = 'merged'
    const orcaBot = settled.bots.find((bot) => bot.id === 'bot-orca')
    assert.ok(orcaBot)
    orcaBot.activeWorkers = []
    emitSnapshot(settled)
    html = root.innerHTML
    const autorAfter = columnSlice(html, 'stage:spec+autor+review-local')
    assert.ok(autorAfter.includes('data-kb-collapsed="1"'))
    const movedCol = columnSlice(html, 'stage:release')
    assert.ok(movedCol.includes('data-kb-count="2"'))
    assert.ok(movedCol.includes('data-kb-item="local:bot-orca:127"'))
    assert.equal(drawer.hidden, false)
    assert.match(drawer.innerHTML, /Aprovar preço\/capa do suporte Headphone/)

    // 9) Toggle Lista preserva o modo Lista atual (tabela + linhas clicáveis) e persiste a escolha.
    clickRoot({ pipeView: 'list' })
    html = root.innerHTML
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'list')
    assert.ok(html.includes('class="table-pipe"'))
    assert.ok(html.includes('data-dom-key="pipe:local:bot-orca:127"'))
    assert.equal(html.includes('data-dom-key="kb-board"'), false)
    assert.ok(html.includes('data-pipe-view="list" aria-pressed="true">Lista</button>'))
    assert.ok(html.includes('data-dom-key="human-gate"'))
    assert.equal(drawer.hidden, false)

    // Voltar para Kanban persiste de novo e remonta o board.
    clickRoot({ pipeView: 'kanban' })
    html = root.innerHTML
    assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'kanban')
    assert.ok(html.includes('data-dom-key="kb-board"'))
    assert.ok(html.includes('data-kb-item="local:bot-orca:127"'))
    assert.equal(drawer.hidden, false)
  } finally {
    for (const key of bindings) {
      const value = previous.get(key)
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
      else (globalThis as Record<string, unknown>)[key] = value
    }
  }
})

test('Kanban da esteira: marcação, chaves de reconciliação e CSS da Opção A', () => {
  const frame = readFileSync(resolve(import.meta.dirname, 'panel-frame.ts'), 'utf8')
  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')

  // Toggle Lista | Kanban no cabeçalho da esteira, persistido e com handlers próprios.
  assert.ok(frame.includes('let pipelineViewMode: PipelineViewMode = loadSavedPipelineViewMode()'))
  assert.ok(frame.includes('savePipelineViewMode(next)'))
  assert.ok(frame.includes('data-pipe-view="list"'))
  assert.ok(frame.includes('data-pipe-view="kanban"'))
  assert.ok(frame.includes('[data-pipe-view]'))
  assert.ok(frame.includes('data-kb-col-toggle'))

  // Board/cards/faixa com chaves estáveis para a reconciliação DOM sem piscar.
  for (const key of [
    'data-dom-key="kb-wrap"',
    'data-dom-key="kb-board"',
    'data-dom-key="kb-needs-strip"',
    'data-dom-key="kb-needs:${esc(openKey)}"',
    'data-dom-key="kb-col:${esc(column.id)}"',
    'data-dom-key="kb-card:${esc(openKey)}"'
  ]) {
    assert.ok(frame.includes(key), `kanban deveria declarar ${key}`)
  }
  assert.ok(frame.includes('data-open-item="${esc(openKey)}"'))
  assert.ok(frame.includes('data-kb-item="${esc(openKey)}"'))
  assert.equal(frame.includes('draggable="true"'), false)

  // Filtros existentes da esteira alimentam o Kanban (mesma lista filtrada da tabela).
  const pipelineBlock = frame.slice(frame.indexOf('function pipeline('), frame.indexOf('function relativeAgo'))
  assert.ok(pipelineBlock.includes('const visible = visibleItems(snap.items, snap.bots)'))
  assert.ok(pipelineBlock.includes('kanbanBoard(activeItems, snap)'))
  assert.ok(pipelineBlock.includes('pipelineRow(item, snap, handoffs)'))
  const boardBlock = frame.slice(frame.indexOf('function kanbanBoard('), frame.indexOf('function pipeline('))
  assert.ok(boardBlock.includes('needsYouItems(filtered)'))
  assert.ok(boardBlock.includes('groupItemsByStage(filtered, snap.stageLabels'))

  // CSS: colunas ~205–230px, vazia colapsada ~40px, título em 2 linhas e acentos de borda.
  assert.match(css, /\.kb-board\s*\{[^}]*overflow-x:\s*auto;[^}]*scroll-behavior:\s*smooth;/s)
  assert.match(css, /\.kb-col\s*\{[^}]*flex:\s*1 0 210px;[^}]*min-width:\s*205px;[^}]*max-width:\s*230px;/s)
  assert.match(css, /\.kb-col\.kb-col-collapsed\s*\{[^}]*flex:\s*0 0 40px;[^}]*min-width:\s*40px;[^}]*max-width:\s*40px;/s)
  assert.match(css, /\.kb-col-vert\s*\{[^}]*writing-mode:\s*vertical-rl;[^}]*transform:\s*rotate\(180deg\);/s)
  assert.match(css, /\.kb-card-title\s*\{[^}]*-webkit-line-clamp:\s*2;[^}]*-webkit-box-orient:\s*vertical;[^}]*overflow:\s*hidden;/s)
  assert.match(css, /\.kb-card\.kb-card-live\s*\{\s*border-left-color:\s*var\(--tf-work\);\s*\}/s)
  assert.match(css, /\.kb-card\.kb-card-needs\s*\{[^}]*border-left-color:\s*var\(--tf-needs\);/s)
})
