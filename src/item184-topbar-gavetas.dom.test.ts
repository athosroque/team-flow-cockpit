import { assert, test } from 'orca/testing'
import { translatePanelDomToEnglish } from './data/i18n'
import type { BotNode, TaskFlowItem, TelemetrySnapshot } from './types'
import { initPanelState, panelState } from './panel/state'
import { patchTelemetryDom } from './panel/telemetry-dom'
import { needsChipTitle } from './panel/top-bar'

const NOW = Date.now()
const ESTEIRA_KEY = 'team-flow-cockpit:esteira-visibility:v1'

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

function makeItem(overrides: Partial<TaskFlowItem> & { number: number; ownerBotId: string }): TaskFlowItem {
  return {
    title: `Item ${overrides.number}`,
    ownerBotName: 'Bot Local',
    currentStage: 'autor',
    nextStepLabel: 'Executar fluxo',
    status: 'in-progress',
    progressPct: 50,
    linkedDispatches: [],
    updatedAtMs: NOW,
    createdAtMs: NOW,
    ...overrides
  }
}

function makeSnapshot(overrides: Partial<TelemetrySnapshot> = {}): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 1,
    language: 'pt-BR',
    ownerName: 'Operador',
    bots: [],
    sessionBots: {},
    items: [],
    edges: [],
    summary: { needsYou: 0, inProgress: 0, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 },
    warnings: [],
    systemMetrics: {
      atMs: NOW,
      worker: { rssBytes: 1024, cpuPercent: 0 },
      host: {
        totalMemBytes: 2048,
        freeMemBytes: 1024,
        usedMemBytes: 1024,
        memoryUsagePercent: 62,
        cpuPercent: 13,
        cpuCount: 2
      }
    },
    ...overrides
  }
}

function baseBots(needsLocal = 0): BotNode[] {
  return [
    makeBot({ id: 'bot-local', name: 'Bot Local', liveState: 'working', needsYouCount: needsLocal }),
    makeBot({
      id: 'bot-ssh',
      name: 'Bot SSH',
      hostId: 'runtime:paired-env',
      hostKind: 'ssh',
      hostDetail: 'paired-env',
      hostEnvironment: 'paired-env'
    })
  ]
}

function createStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    removeItem: (key: string) => {
      data.delete(key)
    },
    get: (key: string) => data.get(key) ?? null
  }
}

function row1Slice(html: string): string {
  const start = html.indexOf('<div class="tac-bar pa-top-wrap">')
  assert.ok(start >= 0, 'topbar .pa-top-wrap ausente')
  const markers = [
    'id="tac-filters"',
    'data-dom-key="pipeline"',
    'data-dom-key="bots-section"'
  ]
    .map((marker) => html.indexOf(marker, start))
    .filter((index) => index > start)
  const end = markers.length > 0 ? Math.min(...markers) : html.length
  return html.slice(start, end)
}

function buttonByAttr(html: string, attr: string): string {
  const match = new RegExp(`<button\\b[^>]*\\b${attr}="[^"]*"[^>]*>[\\s\\S]*?<\\/button>`).exec(html)
  assert.ok(match, `botão ${attr} ausente`)
  return match![0]
}

function countNeedsButtons(html: string): number {
  return (html.match(/<button\b[^>]*\bdata-quick="needs"/g) ?? []).length
}

test('Item 184 DOM: topbar sem ↻, gavetas Filtros/Esteira, Needs you no header e EN sem vazamento', async () => {
  const storage = createStorage()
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
  const pluginListeners = new Map<string, MockListener[]>()
  const initialSnapshot = makeSnapshot({ bots: baseBots(0), items: [] })
  const documentMock = {
    hidden: true,
    visibilityState: 'hidden' as 'hidden' | 'visible',
    activeElement: null,
    body: new MockElement(),
    documentElement: { style: { setProperty: () => undefined } },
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
    addEventListener: (type: string, listener: MockListener) => {
      const list = windowListeners.get(type) ?? []
      list.push(listener)
      windowListeners.set(type, list)
    },
    removeEventListener: () => undefined
  }
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name?: string) => {
        if (name === 'snapshot:initial') return initialSnapshot
        if (name === 'action:items-history') {
          return { ok: true, items: [], fetchedAtMs: Date.now(), cached: false }
        }
        if (name === 'action:open-bot' || name === 'action:open-workspace') return { ok: true }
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
  const bindings = ['document', 'window', 'orca', 'localStorage'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  ;(globalThis as Record<string, unknown>).localStorage = storage
  const click = (dataset: Record<string, string>): void => {
    root.dispatch('click', {
      target: new MockElement({ dataset }),
      stopPropagation: () => undefined,
      preventDefault: () => undefined
    })
  }
  const emitSnapshot = (next: TelemetrySnapshot): void => {
    for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
  }
  const flush = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !root.innerHTML.includes('cockpit'); turn += 1) await flush()
    let html = root.innerHTML
    assert.ok(html.includes('cockpit'))

    // 1) Topbar sem ↻; Local/SSH e RAM/CPU ficam no HUD à direita.
    let row = row1Slice(html)
    assert.ok(row.includes('class="tac-bar pa-top-wrap"'))
    assert.ok(row.includes('class="pa-top-left"'))
    assert.ok(row.includes('class="pa-top-drawers"'))
    assert.ok(row.includes('class="pa-hud tac-actions"'))
    assert.equal(row.includes('data-refresh="1"'), false)
    assert.equal(row.includes('↻'), false)
    assert.equal(row.includes('pa-refresh'), false)
    assert.ok(row.includes('Local 1'))
    assert.ok(row.includes('SSH 1'))
    assert.ok(row.includes('RAM 62%'))
    assert.ok(row.includes('CPU 13%'))
    const hudStart = row.indexOf('class="pa-hud tac-actions"')
    const leftStart = row.indexOf('class="pa-top-left"')
    const localIdx = row.indexOf('data-host-chip="local"', hudStart)
    const sshIdx = row.indexOf('data-host-chip="ssh"', hudStart)
    const sysIdx = row.indexOf('data-toggle-sys="1"', hudStart)
    assert.ok(leftStart >= 0 && leftStart < hudStart, 'HUD deve ficar à direita do bloco esquerdo')
    assert.ok(localIdx > hudStart && sshIdx > localIdx && sysIdx > sshIdx, 'ordem do HUD deve ser Local, SSH, RAM/CPU')

    // 2) Filtros recolhidos por padrão; abrir, aplicar filtro e recolher mostra indicador discreto.
    assert.equal(html.includes('id="tac-filters"'), false)
    assert.equal(countNeedsButtons(html), 0)
    let filtersBtn = buttonByAttr(html, 'data-toggle-filters')
    assert.ok(filtersBtn.includes('aria-expanded="false"'))
    assert.ok(filtersBtn.includes('aria-controls="tac-filters"'))
    assert.ok(filtersBtn.includes('⚙ Filtros'))
    assert.ok(filtersBtn.includes('title="Abrir filtros"'))
    assert.ok(filtersBtn.includes('aria-label="Abrir filtros"'))

    click({ toggleFilters: '1' })
    html = root.innerHTML
    assert.ok(html.includes('id="tac-filters"'))
    filtersBtn = buttonByAttr(html, 'data-toggle-filters')
    assert.ok(filtersBtn.includes('aria-expanded="true"'))
    assert.ok(filtersBtn.includes('is-open'))
    assert.ok(filtersBtn.includes('title="Recolher filtros"'))
    assert.equal(countNeedsButtons(html), 1)
    click({ filter: 'opencode' })
    html = root.innerHTML
    assert.equal(panelState.engineFilter, 'opencode')
    click({ toggleFilters: '1' })
    html = root.innerHTML
    assert.equal(html.includes('id="tac-filters"'), false)
    filtersBtn = buttonByAttr(html, 'data-toggle-filters')
    assert.ok(filtersBtn.includes('has-active-filters'))
    assert.ok(filtersBtn.includes('data-filters-active="1"'))
    assert.ok(filtersBtn.includes('data-filters-active-dot="1"'))
    assert.ok(filtersBtn.includes('aria-expanded="false"'))
    assert.ok(filtersBtn.includes('title="Filtros ativos — abrir para ajustar"'))
    assert.ok(filtersBtn.includes('aria-label="Filtros ativos — abrir para ajustar"'))

    click({ toggleFilters: '1' })
    click({ clearState: '1' })
    assert.equal(panelState.engineFilter, 'all')
    click({ toggleFilters: '1' })
    html = root.innerHTML
    filtersBtn = buttonByAttr(html, 'data-toggle-filters')
    assert.equal(filtersBtn.includes('has-active-filters'), false)
    assert.equal(filtersBtn.includes('data-filters-active="1"'), false)
    assert.equal(filtersBtn.includes('data-filters-active-dot="1"'), false)
    assert.ok(filtersBtn.includes('title="Abrir filtros"'))

    // 3) Esteira auto-oculta com 0 ativos; expansão manual abre abas em 1 clique e persiste.
    assert.equal(html.includes('id="tac-esteira"'), false)
    let esteiraBtn = buttonByAttr(html, 'data-toggle-esteira')
    assert.ok(esteiraBtn.includes('is-zero'))
    assert.ok(esteiraBtn.includes('aria-expanded="false"'))
    assert.ok(esteiraBtn.includes('0 ativos'))
    assert.ok(esteiraBtn.includes('title="Abrir esteira · 0 ativos"'))

    click({ toggleEsteira: '1' })
    html = root.innerHTML
    assert.equal(storage.get(ESTEIRA_KEY), 'open')
    assert.equal(panelState.esteiraVisibility, 'open')
    assert.ok(html.includes('id="tac-esteira"'))
    esteiraBtn = buttonByAttr(html, 'data-toggle-esteira')
    assert.ok(esteiraBtn.includes('is-open'))
    assert.ok(esteiraBtn.includes('aria-expanded="true"'))
    assert.ok(esteiraBtn.includes('title="Recolher esteira · 0 ativos"'))
    assert.ok(html.includes('data-items-tab="active"'))
    assert.ok(html.includes('data-items-tab="backlog"'))
    assert.ok(html.includes('data-items-tab="completed"'))
    assert.ok(html.includes('Backlog (0)'))
    assert.ok(html.includes('>Finalizados<') || html.includes('>Finalizados ('))
    click({ itemsTab: 'backlog' })
    html = root.innerHTML
    assert.ok(html.includes('data-belt-tab="backlog"'))
    assert.ok(html.includes('data-belt-empty-collapsed="1"'))
    assert.ok(html.includes('0 no backlog'))
    click({ toggleEmptyBelt: '1' })
    html = root.innerHTML
    assert.ok(html.includes('data-dom-key="backlog-panel"'))
    click({ itemsTab: 'completed' })
    await flush()
    html = root.innerHTML
    assert.ok(html.includes('data-belt-tab="completed"'))
    assert.ok(html.includes('class="history-toolbar"'))
    assert.ok(html.includes('history-empty'))
    assert.equal(html.includes('data-dom-key="human-gate"'), false)
    click({ itemsTab: 'active' })
    html = root.innerHTML
    assert.ok(html.includes('data-belt-tab="active"'))

    // 0 ativos + visibility open -> toggle volta para auto e auto-oculta.
    click({ toggleEsteira: '1' })
    html = root.innerHTML
    assert.equal(storage.get(ESTEIRA_KEY), 'auto')
    assert.equal(panelState.esteiraVisibility, 'auto')
    assert.equal(html.includes('id="tac-esteira"'), false)

    // 4) >=1 ativo reabre automaticamente e alerta Needs you fica no header com Filtros recolhido.
    const needsItem = makeItem({
      number: 102,
      ownerBotId: 'bot-local',
      ownerBotName: 'Bot Local',
      title: 'Decidir entrega',
      currentStage: 'human-gate',
      nextStepLabel: 'Aguardar decisão humana',
      status: 'needs-you',
      question: 'Aprovar entrega?'
    })
    const activeItem = makeItem({ number: 101, ownerBotId: 'bot-local', ownerBotName: 'Bot Local', title: 'Executar frente' })
    emitSnapshot(
      makeSnapshot({
        revision: 2,
        bots: baseBots(1),
        items: [activeItem, needsItem],
        summary: { needsYou: 1, inProgress: 1, waiting: 0, activeWorkersLocal: 1, activeWorkersSsh: 0 }
      })
    )
    html = root.innerHTML
    assert.equal(html.includes('id="tac-filters"'), false)
    assert.equal(storage.get(ESTEIRA_KEY), 'auto')
    assert.ok(html.includes('id="tac-esteira"'))
    esteiraBtn = buttonByAttr(html, 'data-toggle-esteira')
    assert.ok(esteiraBtn.includes('is-open'))
    assert.ok(esteiraBtn.includes('has-active'))
    assert.ok(esteiraBtn.includes('aria-expanded="true"'))
    assert.ok(esteiraBtn.includes('2 ativos'))
    assert.ok(esteiraBtn.includes('title="Recolher esteira · 2 ativos"'))
    assert.equal(html.includes('id="tac-filters"'), false)
    let headerNeeds = buttonByAttr(html, 'data-header-needs')
    assert.ok(headerNeeds.includes('top-header-needs'))
    assert.ok(headerNeeds.includes('has-count'))
    assert.ok(headerNeeds.includes('data-needs-count="1"'))
    assert.ok(headerNeeds.includes('aria-label="Itens que dependem de Operador · clique para filtrar/focar Needs you"'))
    assert.ok(headerNeeds.includes('tf-needs-q'))
    assert.ok(headerNeeds.includes(' 1 Você'))
    assert.equal(html.includes('data-dom-key="human-gate"'), false)
    assert.equal(html.includes('class="human-gate"'), false)
    assert.equal(html.includes('gate-card'), false)
    assert.match(
      html,
      /<div class="pipe-row needs"[^>]*data-open-item="[^"]+"[^>]*role="button" tabindex="0"/
    )
    assert.ok(html.includes('Precisa de você'))
    assert.ok(html.includes('Decisão humana'))

    click({ quick: 'needs' })
    html = root.innerHTML
    assert.equal(panelState.quickFilter, 'needs')
    headerNeeds = buttonByAttr(html, 'data-header-needs')
    assert.ok(headerNeeds.includes('active'))
    assert.ok(html.includes('id="tac-esteira"'))
    click({ toggleFilters: '1' })
    html = root.innerHTML
    assert.equal(countNeedsButtons(html), 2)
    click({ quick: 'needs' })
    html = root.innerHTML
    assert.equal(panelState.quickFilter, 'all')
    click({ toggleFilters: '1' })
    html = root.innerHTML
    assert.equal(html.includes('id="tac-filters"'), false)

    // 5) Recolhimento manual explícito persiste mesmo com mais ativos; toggle volta para auto.
    click({ toggleEsteira: '1' })
    html = root.innerHTML
    assert.equal(storage.get(ESTEIRA_KEY), 'collapsed')
    assert.equal(panelState.esteiraVisibility, 'collapsed')
    assert.equal(html.includes('id="tac-esteira"'), false)
    esteiraBtn = buttonByAttr(html, 'data-toggle-esteira')
    assert.ok(esteiraBtn.includes('has-active'))
    assert.equal(esteiraBtn.includes('is-open'), false)
    assert.ok(esteiraBtn.includes('aria-expanded="false"'))
    assert.ok(esteiraBtn.includes('2 ativos'))
    assert.ok(esteiraBtn.includes('title="Abrir esteira · 2 ativos"'))

    const thirdItem = makeItem({ number: 103, ownerBotId: 'bot-local', ownerBotName: 'Bot Local', title: 'Terceira frente' })
    emitSnapshot(
      makeSnapshot({
        revision: 3,
        bots: baseBots(1),
        items: [activeItem, needsItem, thirdItem],
        summary: { needsYou: 1, inProgress: 2, waiting: 0, activeWorkersLocal: 1, activeWorkersSsh: 0 }
      })
    )
    html = root.innerHTML
    assert.equal(storage.get(ESTEIRA_KEY), 'collapsed')
    assert.equal(html.includes('id="tac-esteira"'), false)
    esteiraBtn = buttonByAttr(html, 'data-toggle-esteira')
    assert.ok(esteiraBtn.includes('aria-expanded="false"'))
    assert.ok(esteiraBtn.includes('3 ativos'))

    click({ toggleEsteira: '1' })
    html = root.innerHTML
    assert.equal(storage.get(ESTEIRA_KEY), 'auto')
    assert.ok(html.includes('id="tac-esteira"'))
    esteiraBtn = buttonByAttr(html, 'data-toggle-esteira')
    assert.ok(esteiraBtn.includes('is-open'))
    assert.ok(esteiraBtn.includes('aria-expanded="true"'))
    assert.ok(esteiraBtn.includes('3 ativos'))

    // 5b) Chip Needs you com Esteira recolhida reabre a Esteira na aba Ativos; segundo clique desativa o filtro.
    click({ toggleEsteira: '1' })
    html = root.innerHTML
    assert.equal(panelState.esteiraVisibility, 'collapsed')
    assert.equal(storage.get(ESTEIRA_KEY), 'collapsed')
    assert.equal(html.includes('id="tac-esteira"'), false)
    panelState.itemsTab = 'backlog'
    click({ quick: 'needs' })
    html = root.innerHTML
    assert.equal(panelState.quickFilter, 'needs')
    assert.equal(panelState.esteiraVisibility, 'open')
    assert.equal(storage.get(ESTEIRA_KEY), 'open')
    assert.equal(panelState.itemsTab, 'active')
    assert.ok(html.includes('id="tac-esteira"'))
    assert.ok(html.includes('data-belt-tab="active"'))
    assert.match(
      html,
      /<div class="pipe-row needs"[^>]*data-open-item="[^"]+"[^>]*role="button" tabindex="0"/
    )
    assert.equal(html.includes('data-dom-key="human-gate"'), false)
    assert.equal(html.includes('gate-card'), false)
    click({ quick: 'needs' })
    html = root.innerHTML
    assert.equal(panelState.quickFilter, 'all')
    assert.equal(panelState.esteiraVisibility, 'open')
    assert.ok(html.includes('id="tac-esteira"'))
    click({ toggleEsteira: '1' })
    click({ toggleEsteira: '1' })
    html = root.innerHTML
    assert.equal(panelState.esteiraVisibility, 'auto')
    assert.ok(html.includes('id="tac-esteira"'))

    emitSnapshot(makeSnapshot({ revision: 4, bots: baseBots(0), items: [] }))
    html = root.innerHTML
    assert.equal(html.includes('id="tac-esteira"'), false)
    assert.equal(html.includes('data-header-needs="1"'), false)
    esteiraBtn = buttonByAttr(html, 'data-toggle-esteira')
    assert.ok(esteiraBtn.includes('is-zero'))
    assert.ok(esteiraBtn.includes('aria-expanded="false"'))
    assert.ok(esteiraBtn.includes('0 ativos'))

    // 6) Modo en: Filters/Pipeline, 0 active/N active, tooltips e aria-label em inglês.
    emitSnapshot(
      makeSnapshot({
        revision: 5,
        language: 'en',
        bots: baseBots(1),
        items: [needsItem],
        summary: { needsYou: 1, inProgress: 0, waiting: 0, activeWorkersLocal: 1, activeWorkersSsh: 0 }
      })
    )
    html = root.innerHTML
    assert.ok(html.includes('id="tac-esteira"'))
    filtersBtn = buttonByAttr(html, 'data-toggle-filters')
    esteiraBtn = buttonByAttr(html, 'data-toggle-esteira')
    assert.ok(filtersBtn.includes('⚙ Filters'))
    assert.ok(filtersBtn.includes('title="Open filters"'))
    assert.ok(filtersBtn.includes('aria-label="Open filters"'))
    assert.ok(esteiraBtn.includes('📋 Pipeline'))
    assert.ok(esteiraBtn.includes('1 active'))
    assert.ok(esteiraBtn.includes('title="Collapse pipeline · 1 active"'))
    assert.ok(esteiraBtn.includes('aria-label="Collapse pipeline · 1 active"'))
    for (const snippet of [filtersBtn, esteiraBtn]) {
      assert.equal(snippet.includes('Filtros'), false)
      assert.equal(snippet.includes('Esteira'), false)
      assert.equal(snippet.includes('ativos'), false)
      assert.equal(snippet.includes('Abrir'), false)
      assert.equal(snippet.includes('Recolher'), false)
    }

    click({ toggleFilters: '1' })
    html = root.innerHTML
    filtersBtn = buttonByAttr(html, 'data-toggle-filters')
    assert.ok(filtersBtn.includes('aria-expanded="true"'))
    assert.ok(filtersBtn.includes('title="Collapse filters"'))
    assert.ok(filtersBtn.includes('aria-label="Collapse filters"'))
    click({ filter: 'opencode' })
    click({ toggleFilters: '1' })
    html = root.innerHTML
    filtersBtn = buttonByAttr(html, 'data-toggle-filters')
    assert.ok(filtersBtn.includes('has-active-filters'))
    assert.ok(filtersBtn.includes('data-filters-active-dot="1"'))
    assert.ok(filtersBtn.includes('title="Active filters — open to adjust"'))
    assert.ok(filtersBtn.includes('aria-label="Active filters — open to adjust"'))
    assert.equal(filtersBtn.includes('Filtros'), false)
    click({ toggleFilters: '1' })
    click({ clearState: '1' })
    click({ toggleFilters: '1' })

    emitSnapshot(makeSnapshot({ revision: 6, language: 'en', bots: baseBots(0), items: [] }))
    html = root.innerHTML
    assert.equal(html.includes('id="tac-esteira"'), false)
    filtersBtn = buttonByAttr(html, 'data-toggle-filters')
    esteiraBtn = buttonByAttr(html, 'data-toggle-esteira')
    assert.ok(filtersBtn.includes('⚙ Filters'))
    assert.ok(filtersBtn.includes('title="Open filters"'))
    assert.ok(esteiraBtn.includes('📋 Pipeline'))
    assert.ok(esteiraBtn.includes('0 active'))
    assert.ok(esteiraBtn.includes('is-zero'))
    assert.ok(esteiraBtn.includes('title="Open pipeline · 0 active"'))
    assert.ok(esteiraBtn.includes('aria-label="Open pipeline · 0 active"'))
    assert.equal(esteiraBtn.includes('ativos'), false)
  } finally {
    for (const key of bindings) {
      const value = previous.get(key)
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
      else (globalThis as Record<string, unknown>)[key] = value
    }
  }
})

class NeedsButtonMock {
  className = ''
  innerHTML = ''
  title = ''
  attrs: Record<string, string>
  removed = false
  onRemove: (() => void) | null = null
  constructor(options: { header?: boolean } = {}) {
    this.attrs = options.header ? { 'data-header-needs': '1' } : {}
  }
  hasAttribute(name: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.attrs, name)
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = String(value)
  }
  querySelectorAll(): unknown[] {
    return []
  }
  remove(): void {
    this.removed = true
    this.onRemove?.()
  }
}

class NeedsSlotMock {
  private html = ''
  existing: NeedsButtonMock | null = null
  get innerHTML(): string {
    return this.html
  }
  set innerHTML(value: string) {
    this.html = value
    if (!value.includes('data-header-needs="1"')) {
      this.existing = null
      return
    }
    const button = new NeedsButtonMock({ header: true })
    button.className = /class="([^"]*)"/.exec(value)?.[1] ?? ''
    button.title = /title="([^"]*)"/.exec(value)?.[1] ?? ''
    button.innerHTML = value
      .replace(/^[\s\S]*?<button[^>]*>/, '')
      .replace(/<\/button>[\s\S]*$/, '')
    const count = /data-needs-count="([^"]*)"/.exec(value)?.[1]
    if (count !== undefined) button.setAttribute('data-needs-count', count)
    button.onRemove = () => {
      this.existing = null
      this.html = ''
    }
    this.existing = button
  }
  querySelector(selector: string): NeedsButtonMock | null {
    return selector === '[data-header-needs="1"]' ? this.existing : null
  }
}

test('Item 184 patchTelemetryDom: alerta Needs you do header sincroniza 0 -> 1 -> 2 -> 0', () => {
  const slot = new NeedsSlotMock()
  const root = {
    querySelectorAll: (selector: string) => {
      if (selector === '[data-quick="needs"]') return slot.existing ? [slot.existing] : []
      return []
    },
    querySelector: (selector: string) => {
      if (selector === '[data-header-needs-slot]') return slot
      if (selector === '[data-quick="needs"]') return slot.existing
      return null
    }
  }
  const drawer = new MockElement({ id: 'drawer' })
  drawer.hidden = true
  const backdrop = new MockElement({ id: 'drawer-backdrop' })
  backdrop.hidden = true
  const previousDocument = (globalThis as Record<string, unknown>).document
  ;(globalThis as Record<string, unknown>).document = {
    hidden: true,
    activeElement: null,
    body: new MockElement(),
    getElementById: (id: string) => {
      if (id === 'root') return root
      if (id === 'drawer') return drawer
      if (id === 'drawer-backdrop') return backdrop
      return null
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    createElement: () => new MockElement()
  }
  try {
    initPanelState()
    const withNeeds = makeSnapshot({
      bots: baseBots(1),
      items: [makeItem({ number: 184, ownerBotId: 'bot-local', status: 'needs-you' })]
    })
    panelState.snapshot = withNeeds
    patchTelemetryDom(withNeeds)
    assert.ok(slot.existing, 'slot deve receber o botão de Needs you')
    assert.ok(slot.innerHTML.includes('data-header-needs="1"'))
    assert.ok(slot.innerHTML.includes('data-needs-count="1"'))
    assert.equal(slot.existing!.className, 'pa-seg tac-chip needs top-header-needs has-count')
    assert.ok(slot.existing!.innerHTML.includes('tf-needs-q'))
    assert.ok(slot.existing!.innerHTML.includes(' 1 Você'))

    const twoNeeds = makeSnapshot({
      bots: baseBots(2),
      items: [
        makeItem({ number: 184, ownerBotId: 'bot-local', status: 'needs-you' }),
        makeItem({ number: 185, ownerBotId: 'bot-local', status: 'needs-you' })
      ]
    })
    panelState.snapshot = twoNeeds
    patchTelemetryDom(twoNeeds)
    assert.ok(slot.existing)
    assert.equal(slot.existing!.className, 'pa-seg tac-chip needs top-header-needs has-count')
    assert.equal(slot.existing!.getAttribute('data-needs-count'), '2')
    assert.ok(slot.existing!.innerHTML.includes(' 2 Você'))
    assert.equal(slot.existing!.removed, false)

    const zero = makeSnapshot({ bots: baseBots(0), items: [] })
    panelState.snapshot = zero
    patchTelemetryDom(zero)
    assert.equal(slot.existing, null, 'botão do header deve ser removido em 0 pendências')
    assert.equal(slot.innerHTML, '')
  } finally {
    ;(globalThis as Record<string, unknown>).document = previousDocument
  }
})

test('Item 184 i18n DOM: translatePanelDomToEnglish traduz Needs you do header e gavetas sem vazamento PT-BR', () => {
  const snap = makeSnapshot({
    bots: baseBots(1),
    items: [makeItem({ number: 184, ownerBotId: 'bot-local', status: 'needs-you' })]
  })
  const needsText = { nodeType: 3, nodeValue: '? 1 Você' }
  const needsAttrs: Record<string, string> = {
    title: needsChipTitle(snap),
    'aria-label': needsChipTitle(snap)
  }
  const filtersText = { nodeType: 3, nodeValue: '⚙ Filtros' }
  const filtersAttrs: Record<string, string> = {
    title: 'Abrir filtros',
    'aria-label': 'Abrir filtros'
  }
  translatePanelDomToEnglish({
    matches: () => true,
    querySelectorAll: () => [
      {
        childNodes: [needsText],
        getAttribute: (name: string) => needsAttrs[name] ?? null,
        setAttribute: (name: string, value: string) => {
          needsAttrs[name] = value
        }
      },
      {
        childNodes: [filtersText],
        getAttribute: (name: string) => filtersAttrs[name] ?? null,
        setAttribute: (name: string, value: string) => {
          filtersAttrs[name] = value
        }
      }
    ]
  })
  assert.equal(needsText.nodeValue, '? 1 You')
  assert.equal(needsAttrs.title, 'Items waiting on Operador · click to filter/focus Needs you')
  assert.equal(needsAttrs['aria-label'], needsAttrs.title)
  assert.equal(filtersText.nodeValue, '⚙ Filters')
  assert.equal(filtersAttrs.title, 'Open filters')
  assert.equal(filtersAttrs['aria-label'], 'Open filters')
})
