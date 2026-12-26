import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PIPELINE_VIEW_STORAGE_KEY } from './data/kanban-esteira'
import { countActivityFilters } from './data/activity-view'
import type {
  ActivityFeedEvent,
  BotNode,
  TelemetrySnapshot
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

function makeBot(): BotNode {
  return {
    id: 'bot-orca',
    name: 'Bot Orca',
    folder: 'bot-orca',
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#1f6feb',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
}

function activityEvents(): ActivityFeedEvent[] {
  const base = {
    timestampMs: Date.now() - 1_000,
    timeBrt: '10:32:10',
    dateBrt: '22/12/2026',
    detailText: 'Detalhe do evento.'
  }
  return [
    {
      ...base,
      id: 'ev:done',
      category: 'workers',
      kind: 'worker_done',
      outcome: 'done',
      actorLabel: 'Worker #1',
      targetLabel: 'Bot Orca',
      summary: 'Worker concluído'
    },
    {
      ...base,
      id: 'ev:canceled',
      category: 'workers',
      kind: 'worker_finish',
      outcome: 'canceled',
      actorLabel: 'Worker #2',
      targetLabel: 'Bot Orca',
      summary: 'Worker cancelado pelo operador'
    },
    {
      ...base,
      id: 'ev:error',
      category: 'workers',
      kind: 'worker_done',
      outcome: 'error',
      actorLabel: 'Worker #3',
      targetLabel: 'Bot Orca',
      summary: 'Worker falhou no CI'
    },
    {
      ...base,
      id: 'ev:handoff',
      category: 'handoffs',
      kind: 'handoff',
      actorLabel: 'Bot Orca',
      targetLabel: 'Validador-Entregas',
      summary: 'Handoff para revisão'
    },
    {
      ...base,
      id: 'ev:question',
      category: 'handoffs',
      kind: 'question',
      actorLabel: 'Validador-Entregas',
      targetLabel: 'Arquiteto',
      summary: 'Pergunta sobre o contrato'
    },
    {
      ...base,
      id: 'ev:reply',
      category: 'handoffs',
      kind: 'reply',
      actorLabel: 'Arquiteto',
      targetLabel: 'Validador-Entregas',
      summary: 'Resposta ao bot'
    },
    {
      ...base,
      id: 'ev:worker',
      category: 'workers',
      kind: 'worker_start',
      actorLabel: 'Bot Orca',
      targetLabel: 'Worker #1',
      summary: 'Worker iniciado'
    },
    {
      ...base,
      id: 'ev:item',
      category: 'items',
      kind: 'item_status',
      actorLabel: 'Bot Ativo',
      targetLabel: '',
      summary: 'Item #70 atualizado'
    }
  ]
}

function activitySnapshot(): TelemetrySnapshot {
  return {
    generatedAtMs: Date.now(),
    revision: 1,
    bots: [makeBot()],
    sessionBots: {},
    items: [],
    edges: [],
    summary: { needsYou: 0, inProgress: 0, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 },
    warnings: [],
    activityFeed: activityEvents()
  }
}

function activityRowSlice(html: string, id: string): string {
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
    html.indexOf('data-dom-key="activity-empty"', afterMarker),
    html.indexOf('data-dom-key="pipeline"', afterMarker)
  ].filter((idx) => idx >= 0)
  const end = candidates.length > 0 ? Math.min(...candidates) : html.length
  return html.slice(start, end)
}

function cssRule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 's').exec(css)?.[1] ?? ''
}

test('Atividade UI: badges semânticos, origem/destino sem corte, contagens nas pills e chevron visível', async () => {
  const storage = createStorage({
    [PIPELINE_VIEW_STORAGE_KEY]: 'activity',
    'team-flow-cockpit:esteira-visibility:v1': 'open'
  })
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
  const snapshot = activitySnapshot()
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async () => snapshot,
      on: () => ({ dispose: () => undefined })
    }
  }
  const bindings = ['document', 'window', 'orca', 'localStorage'] as const
  const previous = new Map<string, unknown>()
  for (const key of bindings) previous.set(key, (globalThis as Record<string, unknown>)[key])
  ;(globalThis as Record<string, unknown>).document = documentMock
  ;(globalThis as Record<string, unknown>).window = windowMock
  ;(globalThis as Record<string, unknown>).orca = orcaMock
  ;(globalThis as Record<string, unknown>).localStorage = storage
  try {
    await import('./panel-frame.ts')
    for (let turn = 0; turn < 10 && !root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = root.innerHTML
    const css = readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')

    assert.ok(html.includes('data-dom-key="activity-feed"'))
    assert.ok(html.includes('8 eventos'))

    const counts = countActivityFilters(snapshot.activityFeed)
    assert.deepEqual(counts, { all: 8, handoffs: 3, workers: 4, items: 1 })
    for (const [id, label, count] of [
      ['all', 'Todos', counts.all],
      ['handoffs', 'Handoffs', counts.handoffs],
      ['workers', 'Workers', counts.workers],
      ['items', 'Itens', counts.items]
    ] as const) {
      assert.ok(
        html.includes(
          `data-activity-count="${count}" aria-label="${label} (${count})" data-activity-filter="${id}" aria-pressed="${id === 'all' ? 'true' : 'false'}">${label}</button>`
        )
      )
    }
    assert.match(css, /\.act-filter::after\s*\{[^}]*content:\s*" \(" attr\(data-activity-count\) "\)";/s)

    const badgeCases = [
      ['ev:done', 'act-done', 'Concluído'],
      ['ev:canceled', 'act-canceled', 'Cancelado'],
      ['ev:error', 'act-error', 'Erro'],
      ['ev:handoff', 'act-handoff', 'Handoff'],
      ['ev:question', 'act-question', 'Pergunta'],
      ['ev:reply', 'act-reply', 'Resposta'],
      ['ev:worker', 'act-worker', 'Worker'],
      ['ev:item', 'act-item', 'Item']
    ] as const
    for (const [id, toneClass, label] of badgeCases) {
      const row = activityRowSlice(html, id)
      assert.ok(row.includes(`class="act-badge ${toneClass}"`), `${id} deveria ter badge ${toneClass}`)
      assert.ok(row.includes(`>${label}<`), `${id} deveria exibir ${label}`)
    }
    const semanticTones = [
      ...new Set(badgeCases.slice(0, 6).map(([, toneClass]) => toneClass))
    ]
    assert.equal(semanticTones.length, 6, 'Concluído/Cancelado/Erro/Handoff/Pergunta/Resposta devem ter tons distintos')

    const handoffRow = activityRowSlice(html, 'ev:handoff')
    assert.ok(
      handoffRow.includes(
        'title="Bot Orca → Validador-Entregas"'
      )
    )
    assert.ok(handoffRow.includes('<span class="act-actor-from">Bot Orca</span>'))
    assert.ok(handoffRow.includes('<span class="act-actor-to">→ Validador-Entregas</span>'))
    assert.ok(handoffRow.includes('class="act-actors"'))
    assert.equal(handoffRow.includes('act-actors-target-long'), false)

    for (const targetLongId of ['ev:worker', 'ev:canceled']) {
      const targetLongRow = activityRowSlice(html, targetLongId)
      assert.ok(targetLongRow.includes('class="act-actors act-actors-target-long"'))
    }
    for (const fixedTargetId of ['ev:done', 'ev:error', 'ev:question', 'ev:reply']) {
      const fixedTargetRow = activityRowSlice(html, fixedTargetId)
      assert.ok(fixedTargetRow.includes('class="act-actors"'))
      assert.equal(
        fixedTargetRow.includes('act-actors-target-long'),
        false,
        `${fixedTargetId} não deve truncar o destino`
      )
    }

    const itemRow = activityRowSlice(html, 'ev:item')
    assert.ok(itemRow.includes('<span class="act-actor-from">Bot Ativo</span>'))
    assert.equal(itemRow.includes('act-actor-to'), false)

    const actorsRule = cssRule(css, '.act-actors')
    assert.ok(actorsRule.includes('display: inline-flex;'))
    assert.ok(actorsRule.includes('align-items: baseline;'))
    assert.ok(actorsRule.includes('gap:'))
    assert.ok(actorsRule.includes('min-width: 0;'))
    assert.ok(actorsRule.includes('max-width: 58%;'))
    assert.ok(actorsRule.includes('overflow: hidden;'))
    assert.equal(actorsRule.includes('max-width: 32%'), false)
    const actorFromRule = cssRule(css, '.act-actor-from')
    assert.ok(actorFromRule.includes('flex: 0 1 auto;'))
    assert.ok(actorFromRule.includes('min-width: 0;'))
    assert.ok(actorFromRule.includes('overflow: hidden;'))
    assert.ok(actorFromRule.includes('text-overflow: ellipsis;'))
    assert.ok(actorFromRule.includes('white-space: nowrap;'))
    const actorToRule = cssRule(css, '.act-actor-to')
    assert.ok(actorToRule.includes('flex-shrink: 0;'))
    assert.ok(actorToRule.includes('white-space: nowrap;'))
    const longFromRule = cssRule(css, '.act-actors-target-long .act-actor-from')
    assert.ok(longFromRule.includes('flex-shrink: 0;'))
    assert.ok(longFromRule.includes('white-space: nowrap;'))
    const longToRule = cssRule(css, '.act-actors-target-long .act-actor-to')
    assert.ok(longToRule.includes('flex: 0 1 auto;'))
    assert.ok(longToRule.includes('min-width: 0;'))
    assert.ok(longToRule.includes('overflow: hidden;'))
    assert.ok(longToRule.includes('text-overflow: ellipsis;'))
    assert.ok(longToRule.includes('white-space: nowrap;'))
    const headRule = cssRule(css, '.act-row-head')
    assert.ok(headRule.includes('display: flex;'))
    assert.ok(headRule.includes('align-items: center;'))
    assert.ok(headRule.includes('min-width: 0;'))
    assert.ok(headRule.includes('overflow: hidden;'))
    const summaryRule = cssRule(css, '.act-summary')
    assert.match(summaryRule, /flex:\s*1 1 /)
    assert.ok(summaryRule.includes('min-width: 0;'))
    assert.ok(summaryRule.includes('overflow: hidden;'))
    assert.ok(summaryRule.includes('text-overflow: ellipsis;'))
    assert.ok(summaryRule.includes('white-space: nowrap;'))

    const toneVars = cssRule(css, ':root')
    assert.ok(toneVars.includes('--tf-act-handoff: #60a5fa;'))
    const toneHexes: string[] = []
    for (const tone of ['handoff', 'done', 'canceled', 'error', 'question', 'reply']) {
      const base = new RegExp(`--tf-act-${tone}:\\s*(#[0-9a-fA-F]{6});`).exec(css)?.[1]
      assert.ok(base, `tom ${tone} deveria definir cor base`)
      toneHexes.push(base!.toLowerCase())
      assert.match(
        css,
        new RegExp(`--tf-act-${tone}-ink:\\s*color-mix\\(in srgb,\\s*var\\(--tf-act-${tone}\\) [^;]*var\\(--tf-fg\\)\\);`)
      )
      assert.match(
        css,
        new RegExp(`\\.act-badge\\.act-${tone}\\s*\\{[^}]*var\\(--tf-act-${tone}-ink`)
      )
      assert.match(
        css,
        new RegExp(`\\.act-badge\\.act-${tone}\\s*\\{[^}]*var\\(--tf-act-${tone}[,)]`)
      )
    }
    assert.equal(new Set(toneHexes).size, 6, 'tons semânticos devem usar cores base distintas')
    for (const cls of ['act-worker', 'act-item', 'act-neutral']) {
      assert.ok(css.includes(`.act-badge.${cls} {`), `regra .act-badge.${cls} ausente`)
    }

    const caretRule = cssRule(css, '.act-caret')
    assert.match(caretRule, /color:\s*color-mix\(in srgb,\s*var\(--tf-fg\)/)
    assert.ok(caretRule.includes('font-weight: 700;'))
    assert.match(css, /\.act-row-link:hover \.act-caret,\s*\.act-row-expanded \.act-caret\s*\{[^}]*color:\s*var\(--tf-fg\);/s)

    root.dispatch('click', {
      target: new MockElement({ dataset: { activityFilter: 'handoffs' } })
    })
    html = root.innerHTML
    assert.ok(html.includes('data-activity-filter-active="handoffs"'))
    assert.ok(html.includes('3 eventos'))
    assert.ok(html.includes('data-activity-count="8" aria-label="Todos (8)"'))
    assert.ok(html.includes('data-activity-count="3" aria-label="Handoffs (3)"'))
    assert.equal(html.includes('data-dom-key="act:ev:done"'), false)
  } finally {
    for (const key of bindings) {
      const value = previous.get(key)
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key]
      else (globalThis as Record<string, unknown>)[key] = value
    }
  }
})
