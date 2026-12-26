import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { readPanelSource } from './panel-source-helper'
import { PIPELINE_VIEW_STORAGE_KEY } from './data/kanban-esteira'
import type {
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

function stage2Snapshot(revision = 1): TelemetrySnapshot {
  const now = Date.now()
  const liveWorker: WorkerExecution = {
    dispatchId: 'ctx_50_live',
    taskId: 'task-50',
    parentBotId: 'bot-live',
    parentBotName: 'Bot Vivo',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: 'ws-50',
    workspaceLabel: 'stage2-card',
    state: 'working',
    startedAtMs: now - 75_000,
    itemNumber: 50,
    itemTitle: 'Card com worker vivo e CI verde'
  }
  const botLive = makeBot({
    id: 'bot-live',
    name: 'Bot Vivo',
    liveState: 'working',
    activeWorkers: [liveWorker],
    openItemsCount: 1
  })
  const botIdle = makeBot({
    id: 'bot-idle',
    name: 'Bot Ocioso',
    openItemsCount: 2,
    needsYouCount: 1
  })
  const items: TaskFlowItem[] = [
    {
      number: 50,
      title: 'Card com worker vivo e CI verde',
      ownerBotId: 'bot-live',
      ownerBotName: 'Bot Vivo',
      currentStage: 'autor',
      nextStepLabel: 'Abrir PR e aguardar CI',
      status: 'in-progress',
      progressPct: 40,
      linkedDispatches: ['ctx_50_live'],
      updatedAtMs: now - 60_000,
      createdAtMs: now - 3_600_000,
      linkedPrNumber: 50,
      linkedPrState: 'open',
      linkedPrChecks: 'success',
      linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/50'
    },
    {
      number: 51,
      title: 'Card sem worker vivo com CI rodando',
      ownerBotId: 'bot-idle',
      ownerBotName: 'Bot Ocioso',
      currentStage: 'auditor',
      nextStepLabel: 'Aguardar checks',
      status: 'in-progress',
      progressPct: 50,
      linkedDispatches: [],
      updatedAtMs: now - 120_000,
      createdAtMs: now - 7_200_000,
      linkedPrNumber: 51,
      linkedPrState: 'open',
      linkedPrChecks: 'pending',
      linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/51'
    },
    {
      number: 52,
      title: 'Decisão humana no portão',
      ownerBotId: 'bot-idle',
      ownerBotName: 'Bot Ocioso',
      currentStage: 'human-gate',
      nextStepLabel: 'Aguardar decisão humana',
      status: 'needs-you',
      progressPct: 60,
      question: 'Confirmar publicação?',
      linkedDispatches: [],
      updatedAtMs: now - 180_000,
      createdAtMs: now - 7_200_000
    }
  ]
  return {
    generatedAtMs: now,
    revision,
    bots: [botLive, botIdle],
    sessionBots: {},
    items,
    edges: [],
    summary: { needsYou: 1, inProgress: 2, waiting: 0, activeWorkersLocal: 1, activeWorkersSsh: 0 },
    warnings: []
  }
}

function columnSlice(html: string, columnId: string): string {
  const start = html.indexOf(`data-kb-col="${columnId}"`)
  if (start < 0) return ''
  const next = html.indexOf('data-kb-col="', start + 1)
  return html.slice(start, next < 0 ? undefined : next)
}

function cardSlice(html: string, openKey: string): string {
  const marker = `data-dom-key="kb-card:${openKey}"`
  const start = html.indexOf(marker)
  if (start < 0) return ''
  const next = html.indexOf('data-dom-key="kb-card:', start + marker.length)
  return html.slice(start, next < 0 ? undefined : next)
}

test('PR2 Estágio 2 bloco 5: PR/CI no card sem polling, menu ⋯ Backlog, badge Ativo condicional e stepper real no Drawer', async () => {
  const storage = createStorage({ [PIPELINE_VIEW_STORAGE_KEY]: 'kanban' })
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
  const requests: string[] = []
  const pluginListeners = new Map<string, MockListener[]>()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string) => {
        requests.push(name)
        return stage2Snapshot()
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
  const target = (dataset: Record<string, string>, className = ''): MockElement =>
    new MockElement({ dataset, className })
  const clickRoot = (dataset: Record<string, string>): void => {
    root.dispatch('click', { target: target(dataset) })
  }
  const clickDocument = (docTarget: MockElement): void => {
    for (const listener of [...(documentListeners.get('click') ?? [])]) listener({ target: docTarget })
  }
  const keydownDocument = (key: string): void => {
    for (const listener of [...(documentListeners.get('keydown') ?? [])]) listener({ key })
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
    assert.deepEqual(requests, ['snapshot:initial'])

    // 1) PR #N · CI vem do snapshot; zero polling/chamada extra.
    const autorCol = columnSlice(html, 'stage:spec+autor+review-local')
    const liveCard = cardSlice(autorCol, 'local:bot-live:50')
    assert.ok(liveCard.includes('PR #50 · CI ✓'))
    assert.ok(liveCard.includes('title="PR #50 · Aberto · CI: aprovados"'))
    assert.ok(liveCard.includes('kb-pill-pr') && liveCard.includes('ci-ok'))
    assert.ok(liveCard.includes('● Worker #1'))
    assert.equal(liveCard.includes('● Ativo'), false)
    assert.deepEqual(requests, ['snapshot:initial'])

    const auditorCol = columnSlice(html, 'stage:auditor')
    const idleCard = cardSlice(auditorCol, 'local:bot-idle:51')
    assert.ok(idleCard.includes('● Ativo'))
    assert.equal(idleCard.includes('● Worker #'), false)
    assert.ok(idleCard.includes('PR #51 · CI …'))
    assert.ok(idleCard.includes('title="PR #51 · Aberto · CI: pendentes"'))
    assert.ok(idleCard.includes('ci-pending'))

    const gateCol = columnSlice(html, 'stage:human-gate')
    const gateCard = cardSlice(gateCol, 'local:bot-idle:52')
    assert.ok(gateCard.includes('Precisa de você'))
    assert.ok(gateCard.includes('kb-card-needs-badge'))
    assert.ok(gateCard.includes('data-kb-question-preview="local:bot-idle:52"'))
    assert.ok(gateCard.includes('Confirmar publicação?'))
    assert.equal(gateCard.includes('kb-pill-pr'), false)

    // 2) Menu ⋯ do card: fechar por clique fora/Esc, estado estável no refresh e ação com stopPropagation.
    clickRoot({ toggleKbMenu: 'local:bot-idle:51' })
    html = root.innerHTML
    assert.ok(html.includes('data-dom-key="kb-menu:local:bot-idle:51">'))
    assert.ok(html.includes('data-toggle-kb-menu="local:bot-idle:51" aria-haspopup="menu" aria-expanded="true"'))
    assert.equal(drawer.hidden, true)
    clickDocument(new MockElement())
    html = root.innerHTML
    assert.ok(html.includes('data-dom-key="kb-menu:local:bot-idle:51" hidden>'))
    assert.ok(html.includes('data-toggle-kb-menu="local:bot-idle:51" aria-haspopup="menu" aria-expanded="false"'))

    clickRoot({ toggleKbMenu: 'local:bot-idle:51' })
    const refreshed = stage2Snapshot(2)
    refreshed.items[0].linkedPrChecks = 'failure'
    emitSnapshot(refreshed)
    html = root.innerHTML
    assert.ok(html.includes('data-dom-key="kb-menu:local:bot-idle:51">'))
    assert.ok(html.includes('PR #50 · CI ✗'))
    keydownDocument('Escape')
    html = root.innerHTML
    assert.equal(html.includes('data-dom-key="kb-menu:local:bot-idle:51">'), false)
    assert.ok(html.includes('data-toggle-kb-menu="local:bot-idle:51" aria-haspopup="menu" aria-expanded="false"'))

    clickRoot({ toggleKbMenu: 'local:bot-idle:51' })
    assert.ok(root.innerHTML.includes('data-dom-key="kb-menu:local:bot-idle:51">'))
    let actionStopped = false
    root.dispatch('click', {
      target: target({ backlogAction: 'backlog', backlogKey: 'local:bot-idle:51' }),
      stopPropagation: () => {
        actionStopped = true
      }
    })
    assert.equal(actionStopped, true)
    assert.equal(drawer.hidden, true)
    assert.equal(storage.dump()['team-flow-cockpit:backlog:v1'], '["local:bot-idle:51"]')
    assert.equal(storage.dump()['team-flow-cockpit:backlog-active-overrides:v1'], '[]')
    html = root.innerHTML
    assert.equal(html.includes('data-kb-item="local:bot-idle:51"'), false)
    assert.equal(html.includes('data-dom-key="kb-menu:local:bot-idle:51">'), false)

    // 3) Drawer: (40%) artificial some e vira stepper compacto de 4 estágios reais.
    clickRoot({ openItem: 'local:bot-live:50' })
    assert.equal(drawer.hidden, false)
    let drawerHtml = drawer.innerHTML
    assert.equal(drawerHtml.includes('(40%)'), false)
    assert.equal(drawerHtml.includes('prop-pct'), false)
    assert.ok(drawerHtml.includes('class="drawer-stage-stepper"'))
    assert.ok(drawerHtml.includes('data-flow-stage="autor"'))
    assert.ok(drawerHtml.includes('data-drawer-progress="2/4"'))
    assert.ok(drawerHtml.includes('aria-label="Estágio do item: 2·Execução (2/4)"'))
    assert.equal((drawerHtml.match(/data-drawer-step="/g) ?? []).length, 4)
    assert.ok(drawerHtml.includes('data-drawer-step="1" data-drawer-step-state="done"'))
    assert.ok(drawerHtml.includes('data-drawer-step="2" data-drawer-step-state="current"'))
    assert.ok(drawerHtml.includes('2·Execução'))
    assert.ok(drawerHtml.includes('1·Aberto'))
    assert.ok(drawerHtml.includes('3·Revisão'))
    assert.ok(drawerHtml.includes('4·Concluído'))

    clickRoot({ openItem: 'local:bot-idle:52' })
    assert.equal(drawer.hidden, false)
    drawerHtml = drawer.innerHTML
    assert.equal(drawerHtml.includes('(60%)'), false)
    assert.ok(drawerHtml.includes('data-flow-stage="human-gate"'))
    assert.ok(drawerHtml.includes('data-drawer-progress="3/4"'))
    assert.ok(drawerHtml.includes('aria-label="Estágio do item: 3·Revisão (3/4)"'))
    assert.equal((drawerHtml.match(/data-drawer-step="/g) ?? []).length, 4)
    assert.ok(drawerHtml.includes('data-drawer-step="3" data-drawer-step-state="current"'))
    assert.ok(drawerHtml.includes('data-drawer-step="2" data-drawer-step-state="done"'))
    assert.ok(drawerHtml.includes('title="3·Revisão · atual"'))
    assert.deepEqual(requests, ['snapshot:initial'])
  } finally {
    for (const key of bindings) {
      const value = previous.get(key)
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
      else (globalThis as Record<string, unknown>)[key] = value
    }
  }
})

test('PR2 Estágio 2 bloco 5: contratos estáticos de CI, menu ⋯, badge condicional e stepper sem checklist fixo', () => {
  const frame = readPanelSource()
  const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')

  // CI no card: classificação e checks reais do snapshot; nenhuma chamada de rede/gh nova.
  const ciBlock = frame.slice(frame.indexOf('function kanbanPrCiInfo'), frame.indexOf('function kanbanCard('))
  assert.ok(ciBlock.includes('classifyItemPrCi(item, prCiContext)'))
  assert.ok(ciBlock.includes('translatePrChecks(item.linkedPrChecks)'))
  assert.ok(ciBlock.includes('· CI ${esc(info.glyph)}'))
  assert.ok(frame.includes('const prCiContext = buildPrCiContext(snap.bots, snap.items)'))
  assert.equal(/\b(fetch|XMLHttpRequest|WebSocket)\s*\(/.test(frame), false)
  assert.equal(frame.includes('gh pr checks'), false)

  // Menu ⋯ no card: estado com chave estável, no currentViewKey, clique fora/Esc e ação preservada.
  assert.ok(frame.includes('kanbanMenuOpenKey: string | null'))
  assert.ok(frame.includes('data-toggle-kb-menu="${esc(openKey)}"'))
  assert.ok(frame.includes('aria-haspopup="menu" aria-expanded="${menuOpen ? \'true\' : \'false\'}"'))
  assert.ok(frame.includes('data-kb-menu="1" data-dom-key="kb-menu:${esc(openKey)}"'))
  assert.ok(
    frame.includes("backlogActionButtonHtml(item, openKey, false, 'kb-backlog-btn kb-menu-item', true)")
  )
  assert.ok(frame.includes('kanbanMenuOpenKey = kanbanMenuOpenKey === key ? null : key'))
  assert.ok(frame.includes('function closeKanbanMenuIfOutside'))
  assert.ok(frame.includes('closeKanbanMenuIfOutside(event.target)'))
  assert.match(frame, /if \(kanbanMenuOpenKey !== null\) \{\s*kanbanMenuOpenKey = null\s*render\(\)\s*return\s*\}/)
  const viewKeyBlock = frame.slice(frame.indexOf('function currentViewKey'), frame.indexOf('function patchTelemetryDom'))
  assert.ok(viewKeyBlock.includes('kanbanMenuOpenKey,'))
  assert.ok(css.includes('.kb-menu-wrap'))
  assert.ok(css.includes('.kb-menu-toggle'))
  assert.match(css, /\.kb-menu\s*\{[^}]*position:\s*absolute;/s)
  assert.match(css, /\.kb-menu\[hidden\]\s*\{\s*display:\s*none !important;\s*\}/s)

  // Badge ● Ativo só some com worker vivo no card.
  const cardBlock = frame.slice(frame.indexOf('function kanbanCard('), frame.indexOf('function kanbanNeedsStrip'))
  assert.ok(cardBlock.includes("if (!(item.status === 'in-progress' && liveWorker)) {"))
  assert.ok(cardBlock.includes('class="kb-live-pill"'))

  // Stepper: 4 estágios compactos do Drawer, sem checklist fixo de portões e sem (N%).
  assert.equal(frame.includes('flowStepperHtml'), false)
  assert.equal(frame.includes('flowStepperSteps'), false)
  const stepperBlock = frame.slice(
    frame.indexOf('function drawerStageIndex'),
    frame.indexOf('function participantRoleLabel')
  )
  assert.ok(stepperBlock.includes('drawerStageStepperHtml'))
  assert.ok(stepperBlock.includes('drawerStageStepState'))
  assert.ok(stepperBlock.includes('str.drawerStageOpen'))
  assert.ok(stepperBlock.includes('str.drawerStageDone'))
  assert.ok(stepperBlock.includes('data-drawer-progress'))
  assert.equal(frame.includes('item.progressPct'), false)
  assert.equal(frame.includes('prop-pct'), false)
  assert.equal(css.includes('.prop-pct'), false)
  assert.ok(css.includes('.drawer-stage-stepper'))
  assert.ok(css.includes('.drawer-stage-step.is-current'))
  assert.ok(css.includes('.drawer-stage-step.is-done'))
  assert.ok(css.includes('.drawer-stage-step.is-pending'))
  assert.ok(css.includes('.kb-pill-pr.ci-ok'))
  assert.ok(css.includes('.kb-pill-pr.ci-fail'))
  assert.ok(css.includes('.kb-pill-pr.ci-pending'))
})
