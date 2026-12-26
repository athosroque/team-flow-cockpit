import { assert, test } from 'orca/testing'
import { copyFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import type { BotNode, TelemetrySnapshot, TokenRoundSeries, WorkerExecution } from './types'

const NOW = Date.now() + 3_600_000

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

function cleanSeries(): TokenRoundSeries {
  return {
    rounds: [],
    total: 0,
    medianContext: 0,
    peakContext: 0,
    peakRound: 0,
    lastContext: 0,
    missCount: 0,
    clean: true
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
    avatar: { kind: 'fallback', src: null },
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

function localWorker(bot: BotNode, dispatchId: string, workspaceId: string): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    parentBotId: bot.id,
    parentBotName: bot.name,
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: bot.modelLabel,
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId,
    workspaceLabel: workspaceId,
    state: 'working',
    startedAtMs: NOW - 60_000
  }
}

function remoteWorker(bot: BotNode, dispatchId: string, workspaceId: string, env: string): WorkerExecution {
  return {
    ...localWorker(bot, dispatchId, workspaceId),
    host: 'SSH',
    hostId: `runtime:${env}`,
    hostKind: 'ssh',
    hostDetail: env
  }
}

interface HostSnapshotOptions {
  revision?: number
  language?: 'pt-BR' | 'en'
  includeStudio?: boolean
  includeEuRunner?: boolean
  includeFallback?: boolean
}

function hostFilterSnapshot(options: HostSnapshotOptions = {}): TelemetrySnapshot {
  const localWork = makeBot({
    id: 'bot-local-work',
    name: 'Local Work',
    liveState: 'working',
    needsYouCount: 1,
    chatLastActivityAtMs: NOW - 5_000
  })
  localWork.activeWorkers = [localWorker(localWork, 'ctx_local_work', 'ws-local-work')]
  const localReview = makeBot({
    id: 'bot-local-review',
    name: 'Local Review',
    agent: 'antigravity',
    rawAgent: 'antigravity',
    liveProvider: 'antigravity',
    modelLabel: 'Antigravity · gemini-4-neon',
    liveState: 'reviewing',
    chatLastActivityAtMs: NOW - 10_000
  })
  const bots: BotNode[] = [localWork, localReview]
  if (options.includeStudio !== false) {
    const studio = makeBot({
      id: 'bot-remote-studio',
      name: 'Remote Studio Bot',
      liveState: 'working',
      needsYouCount: 1,
      hostKind: 'ssh',
      hostId: 'runtime:remote-studio',
      hostDetail: 'remote-studio',
      hostEnvironment: 'remote-studio',
      chatLastActivityAtMs: NOW - 15_000
    })
    studio.activeWorkers = [
      remoteWorker(studio, 'ctx_remote_studio', 'ws-remote-studio', 'remote-studio')
    ]
    bots.push(studio)
  }
  if (options.includeEuRunner) {
    bots.push(
      makeBot({
        id: 'bot-eu-runner',
        name: 'EU Runner Bot',
        liveState: 'idle',
        hostKind: 'ssh',
        hostId: 'runtime:eu-runner',
        hostDetail: 'eu-runner',
        hostEnvironment: 'eu-runner',
        chatRounds: cleanSeries(),
        chatLastActivityAtMs: NOW - 3_600_000
      })
    )
  }
  if (options.includeFallback) {
    const fallback = makeBot({
      id: 'bot-fallback-ssh',
      name: 'Fallback SSH Bot',
      liveState: 'idle',
      hostKind: 'ssh',
      chatRounds: cleanSeries(),
      chatLastActivityAtMs: NOW - 3 * 3_600_000
    })
    delete (fallback as { hostId?: string }).hostId
    bots.push(fallback)
  }
  return {
    generatedAtMs: NOW,
    revision: options.revision ?? 1,
    language: options.language ?? 'pt-BR',
    bots,
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: options.includeStudio === false ? 0 : 1
    },
    warnings: []
  }
}

function sliceCard(html: string, botId: string): string {
  const marker = `data-bot-card="${botId}"`
  const markerIndex = html.indexOf(marker)
  assert.ok(markerIndex >= 0, `card ${botId} deveria existir`)
  const start = html.lastIndexOf('<div', markerIndex)
  const next = html.indexOf('data-bot-card="', markerIndex + marker.length)
  return html.slice(start, next > start ? html.lastIndexOf('<div', next) : html.length)
}

function createHostDom(snapshot: TelemetrySnapshot): {
  root: MockElement
  emitSnapshot: (next: TelemetrySnapshot) => void
  dispose: () => void
  storage: Map<string, string>
} {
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
  const pluginListeners = new Map<string, MockListener[]>()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async () => snapshot,
      on: (type: string, listener: MockListener) => {
        const list = pluginListeners.get(type) ?? []
        list.push(listener)
        pluginListeners.set(type, list)
        return { dispose: () => undefined }
      }
    }
  }
  const storage = new Map<string, string>()
  const localStorageMock = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    }
  }
  const bindings = ['document', 'window', 'orca', 'localStorage'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  ;(globalThis as Record<string, unknown>).localStorage = localStorageMock
  return {
    root,
    storage,
    emitSnapshot: (next: TelemetrySnapshot) => {
      for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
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

async function mountPanelFrameFresh(tag: string): Promise<void> {
  const dir = import.meta.dirname
  const copyName = `.panel-frame-host-filter-${tag}-${process.pid}-${Date.now()}.ts`
  const copyPath = resolve(dir, copyName)
  copyFileSync(resolve(dir, 'panel-frame.ts'), copyPath)
  try {
    await import(`./${copyName}`)
  } finally {
    rmSync(copyPath, { force: true })
  }
}

function expectActiveAttribute(html: string, attribute: string, value: string): void {
  const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`class="[^"]*\\bactive\\b[^"]*"\\s+${attribute}="${escapedValue}"`)
  assert.ok(pattern.test(html), `esperado active em ${attribute}="${value}"`)
}

function expectInactiveAttribute(html: string, attribute: string, value: string): void {
  const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`<button[^>]*class="[^"]*\\bactive\\b[^"]*"[^>]*${attribute}="${escapedValue}"`)
  assert.equal(pattern.test(html), false, `atributo ${attribute}="${value}" não deveria estar ativo`)
}

test('Item 157: filtro de host/ambiente na bots-toolbar é independente, sincroniza chips, sanitiza snapshots e traduz EN', async () => {
  const dom = createHostDom(hostFilterSnapshot())
  const clickRoot = (dataset: Record<string, string>): void => {
    dom.root.dispatch('click', { target: new MockElement({ dataset }) })
  }
  try {
    await mountPanelFrameFresh('host-filter')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    assert.ok(html.includes('cockpit'))

    // 1) Controle segmentado na bots-toolbar ao lado da ordenação, com divisor e opções dinâmicas.
    const orderIdx = html.indexOf('class="bot-order-mode pa-sec-controls"')
    const dividerIdx = html.indexOf('class="bots-toolbar-divider"')
    const hostIdx = html.indexOf('class="bots-host-filter"')
    assert.ok(orderIdx > 0 && dividerIdx > orderIdx && hostIdx > dividerIdx)
    assert.ok(html.includes('data-host-filter-group="1"'))
    assert.ok(html.includes('aria-label="Filtrar bots por host ou ambiente"'))
    assert.ok(html.includes('data-host-filter="all"'))
    assert.ok(html.includes('data-host-filter="local"'))
    assert.ok(html.includes('data-host-filter="env:remote-studio"'))
    assert.equal(html.includes('data-host-filter="ssh"'), false)
    assert.ok(html.includes('<span class="bots-host-btn-label">Todos</span> <span class="bots-host-btn-count">(3)</span>'))
    assert.ok(html.includes('<span class="bots-host-btn-label">Local</span> <span class="bots-host-btn-count">(2)</span>'))
    assert.ok(html.includes('<span class="bots-host-btn-label">remote-studio</span> <span class="bots-host-btn-count">(1)</span>'))
    assert.ok(html.includes('title="Mostrar todos os ambientes"'))
    assert.ok(html.includes('title="Mostrar apenas bots do host local"'))
    assert.ok(html.includes('title="Filtrar por ambiente remote-studio"'))
    assert.ok(html.includes('aria-label="Filtrar por ambiente remote-studio"'))
    expectActiveAttribute(html, 'data-host-filter', 'all')

    // 2) Badge de host universal nos cards remotos, fallback SSH e Local oculto no card local.
    const localCard = sliceCard(html, 'bot-local-work')
    assert.equal(localCard.includes('host-meta'), false)
    const studioCard = sliceCard(html, 'bot-remote-studio')
    assert.ok(studioCard.includes('class="bot-meta-text host-meta ssh"'))
    assert.ok(studioCard.includes('title="SSH · remote-studio"'))
    assert.ok(studioCard.includes('<span class="host-meta-name">remote-studio</span>'))
    const localChipIndex = html.indexOf('data-host-chip="local"')
    const localChipHtml = html.slice(Math.max(0, localChipIndex - 160), localChipIndex + 220)
    assert.ok(localChipHtml.includes('Local 2'))
    const sshChipIndex = html.indexOf('data-host-chip="ssh"')
    const sshChipHtml = html.slice(Math.max(0, sshChipIndex - 160), sshChipIndex + 220)
    assert.ok(sshChipHtml.includes('SSH 1'))
    assert.ok(html.includes('data-host-chip="local"'))
    assert.ok(html.includes('data-host-chip="ssh"'))

    // 3) Independência total: host + quick + estado + motor + ordenação em AND sem apagar filtros.
    clickRoot({ toggleFilters: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('id="tac-filters"'))
    clickRoot({ hostFilter: 'env:remote-studio' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))
    assert.equal(html.includes('data-bot-card="bot-local-work"'), false)
    assert.equal(html.includes('data-bot-card="bot-local-review"'), false)
    expectActiveAttribute(html, 'data-host-filter', 'env:remote-studio')

    clickRoot({ quick: 'needs' })
    html = dom.root.innerHTML
    expectActiveAttribute(html, 'data-quick', 'needs')
    expectActiveAttribute(html, 'data-host-filter', 'env:remote-studio')
    assert.ok(html.includes('<span class="bots-host-btn-label">Todos</span> <span class="bots-host-btn-count">(2)</span>'))
    assert.ok(html.includes('<span class="bots-host-btn-label">Local</span> <span class="bots-host-btn-count">(1)</span>'))
    assert.ok(html.includes('<span class="bots-host-btn-label">remote-studio</span> <span class="bots-host-btn-count">(1)</span>'))
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))

    clickRoot({ botFilter: 'working' })
    html = dom.root.innerHTML
    expectActiveAttribute(html, 'data-bot-filter', 'working')
    expectActiveAttribute(html, 'data-quick', 'needs')
    expectActiveAttribute(html, 'data-host-filter', 'env:remote-studio')
    assert.ok(html.includes('<span class="bots-host-btn-label">Todos</span> <span class="bots-host-btn-count">(2)</span>'))
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))

    clickRoot({ filter: 'opencode' })
    html = dom.root.innerHTML
    expectActiveAttribute(html, 'data-filter', 'opencode')
    expectActiveAttribute(html, 'data-bot-filter', 'working')
    expectActiveAttribute(html, 'data-quick', 'needs')
    expectActiveAttribute(html, 'data-host-filter', 'env:remote-studio')
    assert.equal(html.includes('data-bot-card="bot-local-work"'), false)
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))

    clickRoot({ botOrderMode: 'manual' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-bot-order-current="manual"'))
    expectActiveAttribute(html, 'data-bot-order-mode', 'manual')
    expectActiveAttribute(html, 'data-host-filter', 'env:remote-studio')
    expectActiveAttribute(html, 'data-quick', 'needs')
    expectActiveAttribute(html, 'data-bot-filter', 'working')
    expectActiveAttribute(html, 'data-filter', 'opencode')
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))
    assert.equal(html.includes('data-bot-card="bot-local-work"'), false)
    clickRoot({ botOrderMode: 'activity' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-bot-order-current="activity"'))
    expectActiveAttribute(html, 'data-host-filter', 'env:remote-studio')

    // 4) Chips superiores sincronizam hostFilter sem derrubar quickFilter/estado/motor.
    clickRoot({ hostChip: 'local' })
    html = dom.root.innerHTML
    expectActiveAttribute(html, 'data-host-chip', 'local')
    expectActiveAttribute(html, 'data-host-filter', 'local')
    expectActiveAttribute(html, 'data-quick', 'needs')
    expectActiveAttribute(html, 'data-bot-filter', 'working')
    expectActiveAttribute(html, 'data-filter', 'opencode')
    assert.ok(html.includes('data-bot-card="bot-local-work"'))
    assert.equal(html.includes('data-bot-card="bot-remote-studio"'), false)

    clickRoot({ hostChip: 'local' })
    html = dom.root.innerHTML
    expectInactiveAttribute(html, 'data-host-chip', 'local')
    expectActiveAttribute(html, 'data-host-filter', 'all')
    expectActiveAttribute(html, 'data-quick', 'needs')
    assert.ok(html.includes('data-bot-card="bot-local-work"'))
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))

    clickRoot({ hostChip: 'ssh' })
    html = dom.root.innerHTML
    expectActiveAttribute(html, 'data-host-chip', 'ssh')
    expectActiveAttribute(html, 'data-host-filter', 'env:remote-studio')
    expectActiveAttribute(html, 'data-quick', 'needs')
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))
    assert.equal(html.includes('data-bot-card="bot-local-work"'), false)
    clickRoot({ hostChip: 'ssh' })
    html = dom.root.innerHTML
    expectInactiveAttribute(html, 'data-host-chip', 'ssh')
    expectActiveAttribute(html, 'data-host-filter', 'all')

    // 5) Limpar filtros no estado vazio e Todos do topo resetam hostFilter.
    clickRoot({ filter: 'antigravity' })
    html = dom.root.innerHTML
    assert.ok(html.includes('Nenhum bot corresponde ao filtro atual.'))
    assert.ok(html.includes('data-filter="all"'))
    clickRoot({ filter: 'all' })
    html = dom.root.innerHTML
    assert.equal(html.includes('Nenhum bot corresponde ao filtro atual.'), false)
    expectActiveAttribute(html, 'data-host-filter', 'all')
    expectInactiveAttribute(html, 'data-quick', 'needs')
    expectInactiveAttribute(html, 'data-bot-filter', 'working')
    expectInactiveAttribute(html, 'data-filter', 'opencode')
    assert.ok(html.includes('data-bot-card="bot-local-work"'))
    assert.ok(html.includes('data-bot-card="bot-local-review"'))
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))

    clickRoot({ hostFilter: 'env:remote-studio' })
    html = dom.root.innerHTML
    expectActiveAttribute(html, 'data-host-filter', 'env:remote-studio')
    clickRoot({ clearState: '1' })
    html = dom.root.innerHTML
    expectActiveAttribute(html, 'data-host-filter', 'all')
    assert.ok(html.includes('data-bot-card="bot-local-work"'))
    assert.ok(html.includes('data-bot-card="bot-local-review"'))
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))

    // 6) Múltiplos ambientes + fallback SSH: opções dinâmicas, badge fallback e chip SSH alterna 'ssh'.
    dom.emitSnapshot(
      hostFilterSnapshot({ revision: 2, includeEuRunner: true, includeFallback: true })
    )
    html = dom.root.innerHTML
    assert.ok(html.includes('data-host-filter="env:eu-runner"'))
    assert.ok(html.includes('data-host-filter="ssh"'))
    assert.ok(html.includes('<span class="bots-host-btn-label">eu-runner</span> <span class="bots-host-btn-count">(1)</span>'))
    assert.ok(html.includes('<span class="bots-host-btn-label">SSH</span> <span class="bots-host-btn-count">(3)</span>'))
    assert.ok(html.includes('<span class="bots-host-btn-label">Todos</span> <span class="bots-host-btn-count">(5)</span>'))
    assert.ok(html.includes('<span class="bots-host-btn-label">Local</span> <span class="bots-host-btn-count">(2)</span>'))
    const fallbackCard = sliceCard(html, 'bot-fallback-ssh')
    assert.ok(fallbackCard.includes('class="bot-meta-text host-meta ssh"'))
    assert.ok(fallbackCard.includes('title="SSH"'))
    assert.ok(fallbackCard.includes('<span class="host-meta-name">SSH</span>'))
    const euCard = sliceCard(html, 'bot-eu-runner')
    assert.ok(euCard.includes('title="SSH · eu-runner"'))
    assert.ok(euCard.includes('<span class="host-meta-name">eu-runner</span>'))

    clickRoot({ hostChip: 'ssh' })
    html = dom.root.innerHTML
    expectActiveAttribute(html, 'data-host-chip', 'ssh')
    expectActiveAttribute(html, 'data-host-filter', 'ssh')
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))
    assert.ok(html.includes('data-bot-card="bot-eu-runner"'))
    assert.ok(html.includes('data-bot-card="bot-fallback-ssh"'))
    assert.equal(html.includes('data-bot-card="bot-local-work"'), false)
    assert.equal(html.includes('data-bot-card="bot-local-review"'), false)
    clickRoot({ hostChip: 'ssh' })
    html = dom.root.innerHTML
    expectInactiveAttribute(html, 'data-host-chip', 'ssh')
    expectActiveAttribute(html, 'data-host-filter', 'all')
    assert.ok(html.includes('data-bot-card="bot-local-work"'))

    // 7) Ambiente removido do snapshot cai com segurança para 'all' (sanitização).
    clickRoot({ hostFilter: 'env:eu-runner' })
    html = dom.root.innerHTML
    expectActiveAttribute(html, 'data-host-filter', 'env:eu-runner')
    assert.ok(html.includes('data-bot-card="bot-eu-runner"'))
    assert.equal(html.includes('data-bot-card="bot-remote-studio"'), false)
    dom.emitSnapshot(hostFilterSnapshot({ revision: 3, includeFallback: true }))
    html = dom.root.innerHTML
    assert.equal(html.includes('data-host-filter="env:eu-runner"'), false)
    expectActiveAttribute(html, 'data-host-filter', 'all')
    assert.equal(html.includes('data-bot-card="bot-eu-runner"'), false)
    assert.ok(html.includes('data-bot-card="bot-remote-studio"'))
    assert.ok(html.includes('data-bot-card="bot-local-work"'))
    assert.ok(html.includes('data-bot-card="bot-fallback-ssh"'))

    // 8) Tradução EN preserva o nome dinâmico do ambiente e mantém Local/SSH.
    dom.emitSnapshot(
      hostFilterSnapshot({ revision: 4, language: 'en', includeEuRunner: true, includeFallback: true })
    )
    html = dom.root.innerHTML
    assert.ok(html.includes('aria-label="Filter bots by host or environment"'))
    assert.ok(html.includes('title="Show all environments"'))
    assert.ok(html.includes('title="Show local host bots only"'))
    assert.ok(html.includes('title="Filter by environment remote-studio"'))
    assert.ok(html.includes('aria-label="Filter by environment remote-studio"'))
    assert.ok(html.includes('title="Filter by environment eu-runner"'))
    assert.ok(html.includes('title="Show remote SSH bots only"'))
    assert.ok(html.includes('<span class="bots-host-btn-label">All</span> <span class="bots-host-btn-count">(5)</span>'))
    assert.ok(html.includes('<span class="bots-host-btn-label">Local</span> <span class="bots-host-btn-count">(2)</span>'))
    assert.ok(html.includes('<span class="bots-host-btn-label">remote-studio</span> <span class="bots-host-btn-count">(1)</span>'))
    assert.ok(html.includes('<span class="bots-host-btn-label">SSH</span> <span class="bots-host-btn-count">(3)</span>'))
    assert.equal(html.includes('Mostrar todos os ambientes'), false)
    assert.equal(html.includes('Exportar MD'), false)
    assert.equal(html.includes('model-nonstandard'), false)
    assert.equal(html.includes('modelo não especificado'), false)
    assert.ok(html.includes('assets/agent-icons/opencode.png'))
    assert.ok(html.includes('assets/agent-icons/antigravity.png'))
  } finally {
    dom.dispose()
  }
})
