// Item 179 Onda 2C: tempo efetivo real (execução vs fila/pausa) no snapshot e no header do Drawer.
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import type { LocalUsageDbPaths, LocalUsageReadOptions } from './data/local-usage'
import { readLocalUsage } from './data/local-usage'
import {
  formatDurationCoarse,
  itemExecutionElapsedMs,
  itemQueueWaitMs
} from './data/usage-format'
import { itemCompositeKey } from './data/view-helpers'
import { panelState } from './panel/state'
import type {
  BotNode,
  ItemInsights,
  ItemUsage,
  TaskFlowItem,
  TelemetrySnapshot
} from './types'

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0)
const MINUTE_MS = 60_000

function at(hours: number, minutes = 0, seconds = 0): number {
  return Date.UTC(2026, 11, 18, hours, minutes, seconds)
}

function createLocalUsageFixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-179-2c-'))
  const paths: LocalUsageDbPaths = {
    orchestrationDb: path.join(dir, 'orchestration.db'),
    botItemsDb: path.join(dir, 'bot-items.sqlite'),
    agentSessionDomainDb: path.join(dir, 'agent-session-domain.db'),
    opencodeDb: path.join(dir, 'opencode.db')
  }
  const itemsDb = new DatabaseSync(paths.botItemsDb)
  itemsDb.exec(`
    CREATE TABLE items (
      uid TEXT PRIMARY KEY,
      number INTEGER NOT NULL UNIQUE,
      owner_bot_id TEXT NOT NULL,
      chat_id TEXT,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      closed_at INTEGER
    );
    CREATE TABLE item_links (
      item_uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      added_event INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (item_uid, kind, ref)
    );
    CREATE TABLE item_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT '',
      data TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT 0
    );
  `)
  for (const file of [paths.orchestrationDb, paths.agentSessionDomainDb, paths.opencodeDb]) {
    const emptyDb = new DatabaseSync(file)
    emptyDb.close()
  }
  return {
    dir,
    options: (now: number): LocalUsageReadOptions => ({
      now,
      paths,
      includeActivityFeed: false
    }),
    insertItem(input: {
      uid: string
      number: number
      status: string
      createdAt: number
      closedAt?: number | null
    }) {
      itemsDb
        .prepare(
          'INSERT INTO items (uid, number, owner_bot_id, chat_id, status, created_at, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          input.uid,
          input.number,
          'bot-team',
          null,
          input.status,
          input.createdAt,
          input.closedAt ?? null
        )
    },
    insertEvent(itemUid: string, data: unknown, createdAt: number, kind = 'status') {
      itemsDb
        .prepare(
          'INSERT INTO item_events (item_uid, kind, actor, data, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(itemUid, kind, 'test', JSON.stringify(data), createdAt)
    },
    cleanup() {
      itemsDb.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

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

function makeBot(): BotNode {
  return {
    id: 'bot-team',
    name: 'Team lead',
    folder: 'team-lead',
    roleLabel: 'Coordenação',
    fullRoleLabel: 'Coordenação',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 3,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
}

function makeItem(number: number, usage: ItemUsage): TaskFlowItem {
  return {
    number,
    title: `Item ${number} tempo efetivo`,
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: 'Validar entrega',
    fullNextStepLabel: 'Validar entrega',
    status: 'done',
    progressPct: 100,
    linkedDispatches: [],
    updatedAtMs: NOW - 1_000,
    createdAtMs: usage.createdAtMs,
    closedAtMs: usage.closedAtMs,
    usage
  }
}

function closedCycleUsage(): ItemUsage {
  const created = NOW - (18 * 60 + 42) * MINUTE_MS
  const closed = NOW
  return {
    createdAtMs: created,
    closedAtMs: closed,
    executionStartedAtMs: created + (12 * 60 + 25) * MINUTE_MS,
    executionDurationMs: 94 * MINUTE_MS,
    queueDurationMs: (17 * 60 + 8) * MINUTE_MS,
    timeStatus: 'closed'
  }
}

function snapshotWith(items: TaskFlowItem[]): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 1,
    assetsVersion: 'test-2c',
    language: 'pt-BR',
    bots: [makeBot()],
    items,
    edges: [],
    summary: { needsYou: 0, inProgress: 0, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 },
    warnings: []
  }
}

async function flush(turns = 16): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function createHarness() {
  const edge1Usage = closedCycleUsage()
  const edge2Usage: ItemUsage = {
    timeStatus: 'closed',
    createdAtMs: edge1Usage.createdAtMs,
    closedAtMs: edge1Usage.closedAtMs
  }
  const edge3Usage: ItemUsage = {
    timeStatus: 'closed',
    createdAtMs: NOW - 3 * 60 * MINUTE_MS,
    closedAtMs: NOW - 60 * MINUTE_MS,
    executionStartedAtMs: NOW - 2 * 60 * MINUTE_MS,
    executionDurationMs: Number.NaN,
    queueDurationMs: -1_000
  }
  const items = [
    makeItem(168, edge1Usage),
    makeItem(268, edge2Usage),
    makeItem(368, edge3Usage)
  ]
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
  const storageData: Record<string, string> = {}
  const storage = {
    getItem: (key: string) =>
      Object.prototype.hasOwnProperty.call(storageData, key) ? storageData[key] : null,
    setItem: (key: string, value: string) => {
      storageData[key] = value
    },
    removeItem: (key: string) => {
      delete storageData[key]
    }
  }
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
  const snapshot = snapshotWith(items)
  const orcaMock = {
    on: () => ({ dispose: () => undefined }),
    host: { call: async () => undefined },
    plugin: {
      request: async (name: string, input?: any) => {
        if (name === 'snapshot:initial' || name === 'snapshot:refresh') return snapshot
        if (name === 'assets:bots') return { assetsVersion: '', bots: {} }
        if (name === 'action:item-insights') {
          return {
            itemNumber: input?.itemNumber ?? 0,
            found: false,
            generatedAtMs: NOW,
            workers: { total: 0, highContextCount: 0, items: [] },
            triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
            skills: { prescribed: [], read: [], comparison: [], longReads: [] },
            time: { buckets: [], overlapsResolvedByUnion: false }
          }
        }
        if (name === 'item:details') return { ok: false, itemUid: input?.itemUid ?? '' }
        return undefined
      },
      on: () => ({ dispose: () => undefined })
    }
  }
  const bindings = ['document', 'window', 'orca', 'localStorage'] as const
  for (const key of bindings) {
    ;(globalThis as Record<string, unknown>)[key] =
      key === 'document'
        ? documentMock
        : key === 'window'
          ? windowMock
          : key === 'orca'
            ? orcaMock
            : storage
  }
  return {
    root,
    drawer,
    items,
    snapshot,
    openItem: (number: number) => {
      const item = items.find((entry) => entry.number === number)
      assert.ok(item, `item ${number} ausente`)
      root.dispatch('click', {
        target: new MockElement({ dataset: { openItem: itemCompositeKey(item, snapshot.bots) } }),
        preventDefault: () => undefined,
        stopPropagation: () => undefined
      })
    },
    closeDrawer: () => {
      drawer.dispatch('click', {
        target: new MockElement({ dataset: { closeDrawer: '1' } }),
        preventDefault: () => undefined,
        stopPropagation: () => undefined
      })
    }
  }
}

let harnessPromise: Promise<ReturnType<typeof createHarness>> | null = null

function getHarness(): Promise<ReturnType<typeof createHarness>> {
  if (!harnessPromise) {
    harnessPromise = (async () => {
      const harness = createHarness()
      await import('./panel-frame.ts')
      for (let turn = 0; turn < 30 && !harness.root.innerHTML.includes('cockpit'); turn += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      return harness
    })()
  }
  return harnessPromise
}

test('Item 179 Onda 2C edge 1: snapshot local e Drawer mostram 1h34m em execução e 17h08m em fila, nunca 6h16m', async () => {
  const fx = createLocalUsageFixture()
  try {
    const created = at(0, 0)
    const closed = at(18, 42)
    fx.insertItem({ uid: 'item-168', number: 168, status: 'done', createdAt: created, closedAt: closed })
    fx.insertEvent('item-168', { from: 'Planned', to: 'In Progress' }, at(12, 25))
    fx.insertEvent('item-168', { from: 'In Progress', to: 'Planned' }, at(12, 29))
    fx.insertEvent('item-168', { from: 'Planned', to: 'In Progress' }, at(17, 12))
    fx.insertEvent('item-168', { from: 'In Progress', to: 'Done' }, at(18, 42))
    fx.insertItem({ uid: 'item-169', number: 169, status: 'in-progress', createdAt: created })
    fx.insertEvent('item-169', { from: 'Planned', to: 'In Progress' }, at(1, 0))
    fx.insertEvent('item-169', { from: 'In Progress', to: 'Planned' }, at(2, 0))
    fx.insertEvent('item-169', { from: 'Planned', to: 'In Progress' }, at(3, 0))

    const usage = await readLocalUsage(fx.options(at(4, 0)))
    const done = usage.itemsByKey['bot-team#168']
    assert.ok(done)
    assert.equal(done.executionDurationMs, 94 * MINUTE_MS)
    assert.equal(done.queueDurationMs, (17 * 60 + 8) * MINUTE_MS)
    assert.equal(done.executionStartedAtMs, at(12, 25))
    assert.equal(itemExecutionElapsedMs(done, at(20, 0)), 94 * MINUTE_MS)
    assert.equal(itemQueueWaitMs(done), (17 * 60 + 8) * MINUTE_MS)
    assert.equal(formatDurationCoarse(itemExecutionElapsedMs(done, at(20, 0))), '1h34m')
    assert.equal(formatDurationCoarse(itemQueueWaitMs(done)), '17h08m')
    assert.notEqual(formatDurationCoarse(itemExecutionElapsedMs(done, at(20, 0))), '6h16m')

    const running = usage.itemsByKey['bot-team#169']
    assert.ok(running)
    assert.equal(running.executionDurationMs, 2 * 60 * MINUTE_MS)
    assert.equal(running.queueDurationMs, 2 * 60 * MINUTE_MS)
    assert.equal(running.executionStartedAtMs, at(1, 0))
    assert.equal(itemExecutionElapsedMs(running, at(4, 30)), (2 * 60 + 30) * MINUTE_MS)
    assert.equal(itemQueueWaitMs(running, 0), 2 * 60 * MINUTE_MS)
    assert.ok(Number.isFinite(itemExecutionElapsedMs(running, at(3, 30))))
    assert.ok((itemExecutionElapsedMs(running, at(3, 30)) ?? 0) >= 0)

    const harness = await getHarness()
    harness.openItem(168)
    await flush()
    const html = harness.drawer.innerHTML
    assert.ok(html.includes('1h34m'))
    assert.ok(html.includes('+ 17h08m em fila'))
    assert.equal(html.includes('6h16m'), false)
    assert.equal(html.includes('NaN'), false)
    harness.closeDrawer()
  } finally {
    fx.cleanup()
  }
})

test('Item 179 Onda 2C edge 2: insights frios preenchem header do Drawer mesmo sem usage.executionDurationMs', async () => {
  const harness = await getHarness()
  const item = harness.items.find((entry) => entry.number === 268)
  assert.ok(item)
  const created = item.usage?.createdAtMs
  assert.ok(typeof created === 'number')
  const insights: ItemInsights = {
    itemNumber: 268,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: {
      windowStartMs: created,
      windowEndMs: item.usage?.closedAtMs,
      executionDurationMs: 94 * MINUTE_MS,
      queueDurationMs: (17 * 60 + 8) * MINUTE_MS,
      executionStartedAtMs: created + (12 * 60 + 25) * MINUTE_MS,
      executionEndedAtMs: item.usage?.closedAtMs,
      buckets: [],
      overlapsResolvedByUnion: false
    }
  }
  panelState.itemInsightsCache.set('bot-team:268', {
    fetchedAtMs: Date.now(),
    updatedAtMs: item.updatedAtMs,
    data: insights
  })
  harness.openItem(268)
  await flush()
  const html = harness.drawer.innerHTML
  assert.ok(html.includes('1h34m'))
  assert.ok(html.includes('+ 17h08m em fila'))
  assert.equal(html.includes('6h16m'), false)
  assert.equal(html.includes('NaN'), false)
  harness.closeDrawer()
})

test('Item 179 Onda 2C edge 3: sem transições ou com timestamps parciais mantém fallback seguro sem NaN/negativos', async () => {
  const fx = createLocalUsageFixture()
  try {
    fx.insertItem({ uid: 'item-170', number: 170, status: 'done', createdAt: at(1, 0), closedAt: at(2, 0) })
    fx.insertEvent('item-170', { from: 'Planned', to: 'In Progress' }, 0)
    fx.insertEvent('item-170', { from: 'Planned' }, at(1, 10))
    fx.insertItem({ uid: 'item-171', number: 171, status: 'done', createdAt: at(1, 0), closedAt: at(2, 0) })
    fx.insertEvent('item-171', { from: 'Planned', to: 'In Progress' }, at(3, 0))
    const usage = await readLocalUsage(fx.options(at(4, 0)))
    const noTransitions = usage.itemsByKey['bot-team#170']
    assert.ok(noTransitions)
    assert.equal(noTransitions.executionDurationMs, undefined)
    assert.equal(noTransitions.queueDurationMs, undefined)
    assert.equal(itemExecutionElapsedMs(noTransitions, at(4, 0)), undefined)
    assert.equal(itemQueueWaitMs(noTransitions, 0), 0)

    const future = usage.itemsByKey['bot-team#171']
    assert.ok(future)
    assert.equal(future.executionDurationMs, 0)
    assert.equal(future.queueDurationMs, 60 * MINUTE_MS)
    assert.equal(itemExecutionElapsedMs(future, at(4, 0)), 0)
    assert.ok(itemQueueWaitMs(future, 0) >= 0)

    const partial = usage.itemsByKey['bot-team#170']
    const malformed: ItemUsage = {
      createdAtMs: at(1, 0),
      closedAtMs: at(2, 0),
      executionStartedAtMs: Number.NaN,
      timeStatus: 'closed',
      executionDurationMs: Number.NaN,
      queueDurationMs: -5
    }
    assert.equal(itemExecutionElapsedMs(malformed, at(4, 0)), undefined)
    assert.equal(itemQueueWaitMs(malformed, 0), 0)
    assert.ok(Number.isFinite(itemQueueWaitMs(malformed)))
    assert.equal(itemExecutionElapsedMs(partial, at(4, 0)), undefined)

    const harness = await getHarness()
    harness.openItem(368)
    await flush()
    const html = harness.drawer.innerHTML
    assert.equal(html.includes('NaN'), false)
    assert.ok(html.includes('>1h<'))
    assert.ok(html.includes('+ 1h em fila'))
    harness.closeDrawer()
  } finally {
    fx.cleanup()
  }
})
