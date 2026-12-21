import { assert, test } from 'orca/testing'
import type { BotNode, FlowEdge, TaskFlowItem, TelemetrySnapshot } from './types'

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
      return selector
        .slice(1)
        .split('.')
        .every((cls) => this.classList.contains(cls))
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

function createDom(initialSnapshot: TelemetrySnapshot): {
  root: MockElement
  drawer: MockElement
  backdrop: MockElement
  emitPluginEvent: (type: string, payload: unknown) => void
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
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }
  const pluginListeners = new Map<string, MockListener[]>()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string) => {
        if (name === 'snapshot:initial') return initialSnapshot
        return initialSnapshot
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
  const bindings = ['document', 'window', 'orca'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  return {
    root,
    drawer,
    backdrop,
    emitPluginEvent: (type: string, payload: unknown) => {
      for (const listener of [...(pluginListeners.get(type) ?? [])]) listener(payload)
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

function bot(overrides: Partial<BotNode> & { id: string; name: string; folder: string }): BotNode {
  return {
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 1,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local',
    ...overrides
  }
}

function item(overrides: Partial<TaskFlowItem> & { number: number; title: string }): TaskFlowItem {
  return {
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead-3D',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 50,
    linkedDispatches: [],
    updatedAtMs: 1_800_000_000_000,
    ...overrides
  }
}

function buildSnapshot(now: number): TelemetrySnapshot {
  const leadBot = bot({
    id: 'bot-lead',
    folder: 'team-lead',
    name: 'Team lead-3D',
    accentHex: '#0f766e',
    liveState: 'working',
    openItemsCount: 2
  })
  const devBot = bot({
    id: 'bot-dev',
    folder: 'orca-dev',
    name: 'Orca-Dev',
    accentHex: '#1d4ed8',
    openItemsCount: 1
  })
  const edges: FlowEdge[] = [
    {
      id: 'worker:ctx_xxx',
      fromBotId: 'bot-lead',
      toBotId: 'bot-dev',
      itemNumber: 121,
      kind: 'worker-delegation',
      active: true,
      label: 'ctx_xxx · Local'
    },
    {
      id: 'stage:inactive',
      fromBotId: 'bot-dev',
      toBotId: 'bot-lead',
      itemNumber: 122,
      kind: 'handoff',
      active: false,
      label: 'Handoff antigo'
    }
  ]
  const items: TaskFlowItem[] = [
    item({
      number: 121,
      title: 'Remover redundâncias no card da Home',
      linkedDispatches: ['ctx_xxx'],
      linkedPrNumber: 19,
      linkedPrState: 'open',
      linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/19',
      updatedAtMs: now - 5_000
    }),
    item({
      number: 122,
      title: 'Item sem handoff nem PR',
      ownerBotId: 'bot-dev',
      ownerBotName: 'Orca-Dev',
      updatedAtMs: now - 10_000
    }),
    item({
      number: 120,
      title: 'Drawer do item: Worker #N clicável',
      currentStage: 'auditor',
      linkedPrNumber: 18,
      linkedPrState: 'open',
      linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/18',
      updatedAtMs: now - 20_000
    })
  ]
  return {
    generatedAtMs: now,
    revision: 1,
    bots: [leadBot, devBot],
    sessionBots: {},
    items,
    edges,
    summary: { needsYou: 0, inProgress: 3, waiting: 0, activeWorkersLocal: 1, activeWorkersSsh: 0 },
    warnings: []
  }
}

test('Item 121 parte 3: barra Em handoff em BOTS DO TIME, hover nos bots, VÍNCULO com handoff real e sem faixa no topo', async () => {
  const now = Date.now() + 3_600_000
  const snapshot = buildSnapshot(now)
  const dom = createDom(snapshot)
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 8 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const html = dom.root.innerHTML
    assert.ok(html.includes('cockpit'))

    // (10) faixa roxa isolada HANDOFFS ATIVOS acima da esteira foi removida.
    assert.equal(html.includes('handoffs-strip'), false)
    assert.equal(html.includes('HANDOFFS ATIVOS'), false)
    assert.equal(html.includes('Handoffs ativos'), false)
    const pipelineIdx = html.indexOf('data-dom-key="pipeline"')
    const botsSectionIdx = html.indexOf('data-dom-key="bots-section"')
    const barIdx = html.indexOf('data-dom-key="handoffs-bar"')
    const gridIdx = html.indexOf('data-dom-key="bots-grid"')
    assert.ok(pipelineIdx >= 0 && botsSectionIdx > pipelineIdx)
    assert.ok(barIdx > botsSectionIdx, 'barra Em handoff deve ficar dentro de BOTS DO TIME')
    assert.ok(gridIdx > barIdx, 'barra Em handoff deve ficar logo acima do grid de cards')

    // (11) barra compacta Em handoff (N) só com ativos e pílula com avatar/sigla, nomes, seta e #item.
    const bar = html.slice(barIdx, gridIdx)
    assert.ok(bar.includes('class="handoffs-bar-label"'))
    assert.ok(bar.includes('● Em handoff (1)'))
    assert.equal(bar.includes('Handoff antigo'), false, 'handoff inativo não aparece na barra')
    assert.ok(bar.includes('data-handoff-from="bot-lead"'))
    assert.ok(bar.includes('data-handoff-to="bot-dev"'))
    assert.ok(bar.includes('data-open-item="local:bot-lead:121"'))
    assert.ok(bar.includes('>TL</span>'))
    assert.ok(bar.includes('>OD</span>'))
    assert.ok(bar.includes('<span class="handoff-item-badge">#121</span>'))
    const route = bar.replace(/title="[^"]*"/g, '')
    assert.ok(route.indexOf('Team lead-3D') >= 0)
    assert.ok(route.indexOf('Team lead-3D') < route.indexOf('→'))
    assert.ok(route.indexOf('→') < route.indexOf('Orca-Dev'))

    // (11) hover na pílula destaca os 2 cards de bot envolvidos (origem e destino).
    const cardLead = new MockElement({ dataset: { botCard: 'bot-lead' }, className: 'bot-card' })
    const cardDev = new MockElement({ dataset: { botCard: 'bot-dev' }, className: 'bot-card' })
    const cardOther = new MockElement({ dataset: { botCard: 'bot-other' }, className: 'bot-card' })
    dom.root.querySelectorAll = (selector?: string) =>
      selector?.includes('bot-card') ? [cardLead, cardDev, cardOther] : []
    const pill = new MockElement({
      dataset: { handoffFrom: 'bot-lead', handoffTo: 'bot-dev', handoffId: 'worker:ctx_xxx' }
    })
    dom.root.dispatch('mouseover', { target: pill })
    assert.equal(cardLead.classList.contains('handoff-highlight'), true)
    assert.equal(cardDev.classList.contains('handoff-highlight'), true)
    assert.equal(cardOther.classList.contains('handoff-highlight'), false)
    dom.root.dispatch('mouseout', { target: pill, relatedTarget: null })
    assert.equal(cardLead.classList.contains('handoff-highlight'), false)
    assert.equal(cardDev.classList.contains('handoff-highlight'), false)
    dom.root.querySelectorAll = () => []

    // (11) clique na pílula com item vinculado abre o drawer do item.
    dom.root.dispatch('click', { target: new MockElement({ dataset: { openItem: 'local:bot-lead:121' } }) })
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.innerHTML.includes('Remover redundâncias no card da Home'))
    dom.drawer.dispatch('click', { target: new MockElement({ dataset: { closeDrawer: '1' } }) })
    assert.equal(dom.drawer.hidden, true)

    // (12) coluna VÍNCULO: handoff real no lugar de 1·Autor + Worker, mantendo PR #... vinculado.
    const rowStart = html.indexOf('data-dom-key="pipe:local:bot-lead:121"')
    assert.ok(rowStart >= 0)
    const nextRow = html.indexOf('data-dom-key="pipe:', rowStart + 10)
    const row121 = html.slice(rowStart, nextRow > rowStart ? nextRow : html.length)
    assert.ok(row121.includes('class="handoff-link-pill"'))
    assert.ok(row121.includes('>TL</span>'))
    assert.ok(row121.includes('>OD</span>'))
    assert.ok(row121.includes('>Orca-Dev</span>'))
    assert.ok(row121.includes('PR #19'))
    const linkColumn121 = row121.slice(
      row121.indexOf('<span class="pipe-link">'),
      row121.indexOf('<span class="pipe-age')
    )
    assert.equal(linkColumn121.includes('1·Autor + Worker'), false)
    assert.equal(linkColumn121.includes('pipe-empty-link'), false)
    const linkBody = row121.slice(row121.indexOf('handoff-link-pill')).replace(/title="[^"]*"/, '')
    assert.ok(linkBody.indexOf('>TL</span>') < linkBody.indexOf('→'))
    assert.ok(linkBody.indexOf('→') < linkBody.indexOf('>OD</span>'))

    const rowNoHandoffStart = html.indexOf('data-dom-key="pipe:local:bot-dev:122"')
    assert.ok(rowNoHandoffStart >= 0)
    const nextRow2 = html.indexOf('data-dom-key="pipe:', rowNoHandoffStart + 10)
    const row122 = html.slice(rowNoHandoffStart, nextRow2 > rowNoHandoffStart ? nextRow2 : html.length)
    const linkColumn122 = row122.slice(
      row122.indexOf('<span class="pipe-link">'),
      row122.indexOf('<span class="pipe-age')
    )
    assert.ok(linkColumn122.includes('1·Autor + Worker'))
    assert.ok(linkColumn122.includes('pipe-empty-link'))
    assert.equal(linkColumn122.includes('handoff-link-pill'), false)

    // (11) sem handoffs ativos a barra some completamente após novo snapshot.
    const noActive = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    noActive.revision = 2
    noActive.edges = snapshot.edges.filter((edge) => !edge.active)
    dom.emitPluginEvent('snapshot', noActive)
    const updated = dom.root.innerHTML
    assert.equal(updated.includes('handoffs-bar'), false)
    assert.equal(updated.includes('Em handoff'), false)
  } finally {
    dom.dispose()
  }
})
