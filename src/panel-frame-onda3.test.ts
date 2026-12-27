import { assert, test } from 'orca/testing'
import { extractWireSnapshotAndColdStores } from './data/graph-builder'
import { PIPELINE_VIEW_STORAGE_KEY } from './data/kanban-esteira'
import { botChartAreaForPatch } from './panel/bot-card-activity'
import { isSnapshotPayload } from './panel/shared'
import { panelState } from './panel/state'
import type { ActivityFeedEvent, TelemetrySnapshot } from './types'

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

  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? '' : null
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
} {
  const data = { ...initial }
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value
    },
    removeItem: (key) => {
      delete data[key]
    }
  }
}

function compactBot(
  id: string,
  name: string,
  provider: 'opencode' | 'antigravity',
  sessionId: string
): Record<string, unknown> {
  return {
    id,
    folder: id,
    name,
    roleLabel: 'Bot do time',
    agent: provider,
    rawAgent: provider,
    liveProvider: provider,
    modelLabel: provider === 'antigravity' ? 'Antigravity · gemini-4-neon' : 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    accentHex: '#1f6feb',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 1,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local',
    chatScopeLabel: 'Home',
    chatUsageId: sessionId,
    chatTelemetryAvailable: true,
    chatRounds: {
      roundsTuples: [
        [1000, 100, 900, 50, 0, 0, 0],
        [2000, 200, 1800, 50, 0, 10, 0],
        [3000, 300, 2700, 50, 0, 10, 0]
      ],
      roundsBaseAtMs: Date.UTC(2026, 11, 25, 12, 0, 0),
      total: 3,
      medianContext: 2000,
      peakContext: 3000,
      peakRound: 3,
      lastContext: 3000,
      missCount: 0
    }
  }
}

function compactSnapshot(revision = 1): TelemetrySnapshot {
  const now = Date.UTC(2026, 11, 25, 15, 0, 0)
  const feed: ActivityFeedEvent[] = [
    {
      id: 'ev:lazy',
      category: 'workers',
      kind: 'worker_start',
      timestampMs: now - 2_000,
      timeBrt: '12:00:00',
      dateBrt: '25/12/2026',
      actorLabel: 'Bot Compacto',
      targetLabel: 'Worker #1',
      summary: 'Resumo curto sem detalhe',
      hasDetail: true
    }
  ]
  return {
    generatedAtMs: now,
    revision,
    assetsVersion: 'assets-v1',
    bots: [
      compactBot('bot-compact', 'Bot Compacto', 'opencode', 'sess-chat-1'),
      compactBot('bot-ag', 'Bot Antigravity', 'antigravity', 'sess-ag-1')
    ] as unknown as TelemetrySnapshot['bots'],
    sessionBots: {},
    items: [
      {
        number: 70,
        title: 'Item com detalhe lazy',
        ownerBotId: 'bot-compact',
        ownerBotName: 'Bot Compacto',
        currentStage: 'autor',
        nextStepLabel: 'Abrir PR',
        status: 'in-progress',
        progressPct: 40,
        linkedDispatches: [],
        updatedAtMs: now - 60_000,
        createdAtMs: now - 3_600_000,
        hasDetails: true
      }
    ],
    edges: [],
    summary: { needsYou: 0, inProgress: 1, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 },
    warnings: [],
    activityFeed: feed
  }
}

function wireSnapshot(revision = 1): TelemetrySnapshot {
  return extractWireSnapshotAndColdStores(compactSnapshot(revision)).wireSnapshot
}

function assetsPayload(version = 'assets-v1') {
  return {
    assetsVersion: version,
    bots: {
      'bot-compact': { avatar: 'assets/bot-mascots/A1.svg', roleLabel: 'Bot do time', folder: 'bot-compact' },
      'bot-ag': { avatar: 'assets/bot-mascots/A2.svg', roleLabel: 'Bot do time', folder: 'bot-ag' }
    },
    sessionBots: {
      botIds: ['bot-compact', 'bot-ag'],
      sessions: { 'sess-chat-1': 0, 'sess-ag-1': 1 }
    }
  }
}

function roundDetailsResponse(input: any) {
  if (input?.sessionId === 'sess-err') {
    return {
      ok: false,
      provider: input.provider,
      sessionId: input.sessionId,
      roundIndex: input.roundIndex,
      tools: [],
      durationResolution: 'ms',
      error: 'db offline'
    }
  }
  if (input?.sessionId === 'sess-empty') {
    return {
      ok: true,
      provider: input.provider,
      sessionId: input.sessionId,
      roundIndex: input.roundIndex,
      tools: [],
      durationResolution: input.provider === 'antigravity' ? 'sec' : 'ms'
    }
  }
  if (input?.provider === 'antigravity') {
    return {
      ok: true,
      provider: 'antigravity',
      sessionId: input.sessionId,
      roundIndex: input.roundIndex,
      durationResolution: 'sec',
      tools: [
        { tool: 'read_file', status: 'completed', target: 'src/a.ts', durSecApprox: 3 },
        { tool: 'run_command', status: 'error', target: 'npm test', durSecApprox: 0, durMs: 4321 }
      ]
    }
  }
  return {
    ok: true,
    provider: 'opencode',
    sessionId: input.sessionId,
    roundIndex: input.roundIndex,
    durationResolution: 'ms',
    tools: [
      { tool: 'read', status: 'completed', target: 'src/panel/charts.ts', durMs: 850 },
      { tool: 'bash', status: 'completed', target: 'npm run test:file -- src/panel/charts.test.ts', durMs: 1500 },
      { tool: 'grep', status: 'error', target: 'rounds:details', durMs: 200, error: 'not found' },
      { tool: 'write', status: 'running', target: 'src/panel/events.ts' }
    ]
  }
}

async function flush(turns = 12): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function createHarness(options: { initialSnapshot: TelemetrySnapshot; storage?: Record<string, string> }) {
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
  const storage = createStorage(options.storage)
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
  let currentSnapshot = options.initialSnapshot
  const requests: Array<{ name: string; input: any }> = []
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string, input?: any) => {
        requests.push({ name, input })
        if (name === 'snapshot:initial' || name === 'snapshot:refresh') return currentSnapshot
        if (name === 'assets:bots') {
          const version = typeof currentSnapshot.assetsVersion === 'string' ? currentSnapshot.assetsVersion.trim() : ''
          const resolvedVersion = version || 'assets-v1'
          const ifNone = typeof input?.ifNoneMatchAssetsVersion === 'string'
            ? input.ifNoneMatchAssetsVersion
            : ''
          if (ifNone && ifNone === resolvedVersion) {
            return { assetsVersion: resolvedVersion, bots: {}, notModified: true }
          }
          return assetsPayload(resolvedVersion)
        }
        if (name === 'rounds:details') return roundDetailsResponse(input)
        if (name === 'activity:detail') {
          return {
            ok: true,
            id: input?.id,
            detailText: 'Detalhe carregado sob demanda do feed temporal.'
          }
        }
        if (name === 'item:details') {
          return {
            ok: true,
            itemUid: input?.itemUid,
            fullDescription: 'Descrição completa hidratada do item',
            fullDoneMeans: 'Critério completo hidratado'
          }
        }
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
  return {
    root,
    drawer,
    requests,
    clickRoot: (dataset: Record<string, string>) => {
      root.dispatch('click', { target: new MockElement({ dataset }) })
    },
    keyRoot: (dataset: Record<string, string>, key: string) => {
      let prevented = false
      root.dispatch('keydown', {
        key,
        target: new MockElement({ dataset }),
        preventDefault: () => {
          prevented = true
        },
        stopPropagation: () => undefined
      })
      return prevented
    },
    emitSnapshot: (next: TelemetrySnapshot) => {
      currentSnapshot = next
      for (const listener of [...(pluginListeners.get('snapshot') ?? [])]) listener(next)
    },
    restore: () => {
      for (const key of bindings) {
        const value = previous.get(key)
        if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
        else (globalThis as Record<string, unknown>)[key] = value
      }
    }
  }
}

test('isSnapshotPayload aceita wireSnapshot S5 sem sessionBots e rejeita payloads sem assetsVersion', () => {
  const stores = extractWireSnapshotAndColdStores(compactSnapshot(1))
  const wire = stores.wireSnapshot as unknown as Record<string, unknown>
  assert.equal('sessionBots' in wire, false)
  assert.equal(typeof wire.assetsVersion, 'string')
  assert.ok(String(wire.assetsVersion).trim().length > 0)
  assert.equal(isSnapshotPayload(stores.wireSnapshot), true)
  assert.equal(isSnapshotPayload({ ...wire, assetsVersion: undefined }), false)
  assert.equal(isSnapshotPayload({ ...wire, assetsVersion: '   ' }), false)
  assert.equal(isSnapshotPayload({ ...wire, assetsVersion: undefined, sessionBots: {} }), true)
  assert.equal(isSnapshotPayload({ ...wire, sessionBots: null }), false)
  assert.equal(isSnapshotPayload({ ...wire, sessionBots: 'invalido' }), false)
  assert.equal(isSnapshotPayload({ ...wire, sessionBots: {} }), true)
  assert.equal(isSnapshotPayload({ ...wire, sessionBots: [] }), false)
})

test('Onda 3 UI: reidratação S5 + cache assets:bots + popover lazy rounds:details + patch preservando estado', async () => {
  const initialWire = wireSnapshot(1)
  const initialAssetsVersion = typeof initialWire.assetsVersion === 'string' ? initialWire.assetsVersion : ''
  const harness = createHarness({
    initialSnapshot: initialWire,
    storage: { [PIPELINE_VIEW_STORAGE_KEY]: 'activity' }
  })
  try {
    await import('./panel-frame.ts')
    await flush(16)

    // 1) Boot compacto S5 sem sessionBots: assets:bots uma vez, avatares/sessionBots/rounds reidratados.
    assert.equal(harness.root.innerHTML.includes('Não foi possível carregar o snapshot'), false)
    assert.equal(harness.requests.filter((entry) => entry.name === 'assets:bots').length, 1)
    assert.equal(panelState.botAssets?.assetsVersion, initialAssetsVersion)
    assert.equal(panelState.snapshot?.bots[0]?.avatar?.src, 'assets/bot-mascots/A1.svg')
    assert.equal(panelState.snapshot?.sessionBots?.['sess-chat-1']?.botId, 'bot-compact')
    const rounds = panelState.snapshot?.bots[0]?.chatRounds?.rounds ?? []
    assert.equal(rounds.length, 3)
    assert.equal(rounds[1]?.atMs, rounds[0]!.atMs + 10_000)
    assert.ok(harness.root.innerHTML.includes('A1.svg'))

    // 1b) Refresh real via snapshot:refresh também aceita S5 sem sessionBots sem cair na tela de erro.
    const { manualRefresh } = await import('./panel/actions')
    await manualRefresh()
    await flush(8)
    assert.equal(harness.requests.some((entry) => entry.name === 'snapshot:refresh'), true)
    assert.equal(harness.root.innerHTML.includes('Não foi possível carregar o snapshot'), false)
    assert.equal(panelState.snapshot?.bots[0]?.avatar?.src, 'assets/bot-mascots/A1.svg')
    assert.ok(harness.root.innerHTML.includes('A1.svg'))

    assert.ok(harness.root.innerHTML.includes('▸ Home (ociosa)'))
    assert.equal(harness.root.innerHTML.includes('data-bot-chart-toggle="bot-compact"'), false)
    harness.clickRoot({ botHomeCollapseToggle: 'bot-compact' })
    harness.clickRoot({ botHomeCollapseToggle: 'bot-ag' })
    harness.clickRoot({ botChartToggle: 'bot-compact' })
    harness.clickRoot({ botChartToggle: 'bot-ag' })
    let html = harness.root.innerHTML
    assert.ok(html.includes('bot-chart-area'))
    assert.ok(html.includes('data-round-detail-trigger="1"'))
    assert.ok(html.includes('data-round-provider="opencode"'))
    assert.ok(html.includes('data-round-session-id="sess-chat-1"'))
    assert.ok(html.includes('data-round-index="0"'))
    assert.ok(html.includes('data-round-scope-key="bot:bot-compact"'))
    assert.ok(html.includes('data-round-provider="antigravity"'))
    assert.ok(html.includes('data-round-session-id="sess-ag-1"'))

    // 2) activity:detail sob demanda ao expandir item do feed com hasDetail.
    harness.clickRoot({ toggleActivity: 'ev:lazy' })
    assert.ok(panelState.expandedActivityIds.has('ev:lazy'))
    assert.ok(harness.root.innerHTML.includes('Carregando detalhe do evento'))
    await flush(8)
    assert.ok(harness.root.innerHTML.includes('Detalhe carregado sob demanda do feed temporal.'))
    assert.equal(panelState.expandedActivityIds.has('ev:lazy'), true)
    const activityRequest = harness.requests.find((entry) => entry.name === 'activity:detail')
    assert.deepEqual(activityRequest?.input, { id: 'ev:lazy' })

    // 3) item:details hidrata o Drawer aberto sem fechar.
    harness.clickRoot({ openItem: 'local:bot-compact:70' })
    await flush(8)
    assert.equal(harness.drawer.hidden, false)
    assert.ok(harness.drawer.innerHTML.includes('Descrição completa hidratada do item'))
    assert.ok(harness.drawer.innerHTML.includes('Critério completo hidratado'))
    const itemRequest = harness.requests.find((entry) => entry.name === 'item:details')
    assert.equal(itemRequest?.input?.itemUid, 'local:bot-compact:70')

    // 4) Cache de assets:bots não refaz RPC na mesma versão, mas refaz em versão nova.
    harness.emitSnapshot(wireSnapshot(2))
    await flush(6)
    assert.equal(harness.requests.filter((entry) => entry.name === 'assets:bots').length, 1)
    const nextVersion = wireSnapshot(3)
    nextVersion.assetsVersion = 'assets-v2'
    harness.emitSnapshot(nextVersion)
    await flush(10)
    assert.equal(harness.requests.filter((entry) => entry.name === 'assets:bots').length, 2)
    assert.equal(panelState.botAssets?.assetsVersion, 'assets-v2')

    // 5) Clique na barra RN dispara rounds:details e renderiza 100% das tools paralelas.
    const openCodeBar = {
      roundDetailTrigger: '1',
      roundProvider: 'opencode',
      roundSessionId: 'sess-chat-1',
      roundIndex: '1',
      roundScopeKey: 'bot:bot-compact'
    }
    harness.clickRoot(openCodeBar)
    html = harness.root.innerHTML
    assert.ok(html.includes('Carregando tools da rodada R2'))
    await flush(8)
    html = harness.root.innerHTML
    assert.ok(html.includes('R2 · 4 tools'))
    assert.ok(html.includes('class="round-tools-popover"'))
    assert.ok(html.includes('read'))
    assert.ok(html.includes('bash'))
    assert.ok(html.includes('grep'))
    assert.ok(html.includes('write'))
    assert.ok(html.includes('850ms'))
    assert.ok(html.includes('1.5s'))
    assert.ok(html.includes('200ms'))
    assert.ok(html.includes('title="npm run test:file -- src/panel/charts.test.ts"'))
    assert.ok(html.includes('is-selected'))
    assert.equal((html.match(/class="round-tool-row"/g) ?? []).length, 4)
    const detailsRequests = () => harness.requests.filter((entry) => entry.name === 'rounds:details')
    assert.equal(detailsRequests().length, 1)
    assert.deepEqual(detailsRequests()[0]?.input, {
      provider: 'opencode',
      sessionId: 'sess-chat-1',
      roundIndex: 1
    })

    // 6) Toggle pelo teclado fecha; reabrir usa cache sem novo RPC.
    const prevented = harness.keyRoot(openCodeBar, 'Enter')
    assert.equal(prevented, true)
    html = harness.root.innerHTML
    assert.equal(html.includes('class="round-tools-popover"'), false)
    assert.equal(detailsRequests().length, 1)
    harness.clickRoot(openCodeBar)
    html = harness.root.innerHTML
    assert.ok(html.includes('R2 · 4 tools'))
    assert.equal(detailsRequests().length, 1)

    // 7) patchTelemetryDom durante refresh preserva popover aberto, barra e cache.
    const sameRevision = wireSnapshot(1)
    sameRevision.assetsVersion = 'assets-v2'
    harness.emitSnapshot(sameRevision)
    await flush(4)
    assert.ok(panelState.openRoundDetail.has('bot:bot-compact'))
    assert.ok(panelState.roundDetailsCache.has('opencode:sess-chat-1:1'))
    assert.ok(harness.root.innerHTML.includes('npm run test:file -- src/panel/charts.test.ts'))
    const patchedChart = botChartAreaForPatch(panelState.snapshot!.bots[0], Date.UTC(2026, 11, 25, 15, 0, 0))
    assert.ok(patchedChart.includes('class="round-tools-popover"'))
    assert.ok(patchedChart.includes('is-selected'))

    // 8) Antigravity usa segundos aproximados e nunca inventa ms.
    harness.clickRoot({
      roundDetailTrigger: '1',
      roundProvider: 'antigravity',
      roundSessionId: 'sess-ag-1',
      roundIndex: '1',
      roundScopeKey: 'bot:bot-ag'
    })
    await flush(8)
    html = harness.root.innerHTML
    assert.ok(html.includes('R2 · 2 tools'))
    assert.ok(html.includes('~3s'))
    assert.ok(html.includes('—'))
    assert.equal(html.includes('3000ms'), false)
    assert.equal(html.includes('4321ms'), false)
    harness.clickRoot({
      roundDetailTrigger: '1',
      roundProvider: 'antigravity',
      roundSessionId: 'sess-ag-1',
      roundIndex: '1',
      roundScopeKey: 'bot:bot-ag'
    })
    assert.equal(harness.root.innerHTML.includes('~3s'), false)

    // 9) Erro limpo do RPC não quebra o gráfico.
    harness.clickRoot({
      roundDetailTrigger: '1',
      roundProvider: 'opencode',
      roundSessionId: 'sess-err',
      roundIndex: '0',
      roundScopeKey: 'bot:bot-compact'
    })
    await flush(8)
    html = harness.root.innerHTML
    assert.ok(html.includes('Não foi possível carregar as tools: db offline'))
    assert.ok(html.includes('bot-chart-area'))
    assert.ok(html.includes('data-round-start="1"'))

    // 10) Rodada sem tools exibe estado vazio limpo.
    harness.clickRoot({
      roundDetailTrigger: '1',
      roundProvider: 'opencode',
      roundSessionId: 'sess-empty',
      roundIndex: '2',
      roundScopeKey: 'bot:bot-compact'
    })
    await flush(8)
    html = harness.root.innerHTML
    assert.ok(html.includes('Nenhuma tool nesta rodada'))
    assert.equal(html.includes('class="round-tool-row"'), false)
  } finally {
    harness.restore()
  }
})
