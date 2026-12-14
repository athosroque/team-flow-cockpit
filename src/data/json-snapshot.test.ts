// Prova que todo snapshot que sai do worker é JSON puro, como exige o contrato do Orca
// (`PLUGIN_JSON_VALUE = z.json()`): sem `undefined`, `NaN`, `Infinity`, funções, symbols
// nem bigint. Cobre os cenários do `orca plugin check`, incluindo workers e edges.
import { assert, test } from 'orca/testing'
import { buildSnapshot } from './graph-builder'
import { toJsonSnapshot } from './json-snapshot'
import type { BotFsRecord, RawItem, RawWorker, RawWorktree, TelemetrySnapshot } from '../types'

const NOW = 1_800_000_000_000

function assertJsonSafe(value: unknown, at = '$'): void {
  if (value === null) return
  const type = typeof value
  if (type === 'string' || type === 'boolean') return
  if (type === 'number') {
    assert.ok(Number.isFinite(value as number), `${at}: número não finito (${String(value)})`)
    return
  }
  assert.notEqual(type, 'undefined', `${at}: undefined`)
  assert.notEqual(type, 'function', `${at}: função`)
  assert.notEqual(type, 'symbol', `${at}: symbol`)
  assert.notEqual(type, 'bigint', `${at}: bigint`)
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertJsonSafe(entry, `${at}[${index}]`))
    return
  }
  assert.equal(type, 'object', `${at}: tipo inesperado ${type}`)
  const proto = Object.getPrototypeOf(value as object)
  assert.ok(
    proto === Object.prototype || proto === null,
    `${at}: objeto não puro (${String(proto)})`
  )
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    assert.notEqual(entry, undefined, `${at}.${key}: undefined`)
    if (entry !== undefined) assertJsonSafe(entry, `${at}.${key}`)
  }
}

function record(
  overrides: Partial<BotFsRecord> & { folder: string; id: string; name: string; agent: string }
): BotFsRecord {
  return {
    avatarRaw: null,
    avatarColor: null,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar: { kind: 'fallback', src: null },
    ...overrides
  }
}

function item(overrides: Partial<RawItem> & { number: number; title: string; status: string }): RawItem {
  return { updatedAt: NOW - 60_000, links: [], ...overrides }
}

function snapshotOf(partial: {
  bots: BotFsRecord[]
  itemsByBotName?: Record<string, RawItem[]>
  workers?: RawWorker[]
  worktrees?: RawWorktree[]
}): TelemetrySnapshot {
  return buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: partial.bots,
    botMeta: [],
    itemsByBotName: partial.itemsByBotName ?? {},
    workers: partial.workers ?? [],
    worktrees: partial.worktrees ?? [],
    workerShows: {}
  })
}

const emptyBots = [record({ folder: 'fabrica3d', id: 'bot-lead', name: 'Team lead-3D', agent: 'antigravity' })]

const needsYou = snapshotOf({
  bots: emptyBots,
  itemsByBotName: {
    'Team lead-3D': [
      item({
        number: 207,
        title: 'Aprovar imagens FLUX vs Nano Banana',
        status: 'needs-you',
        question: 'Qual modelo usar?',
        wait: { text: 'decisão do Athos' },
        chat: { id: 'chat-1', title: 'Decisão' },
        owner: { botId: 'bot-lead', name: 'Team lead-3D' }
      })
    ]
  }
})

const busy = snapshotOf({
  bots: [
    record({ folder: 'frontend-3d', id: 'bot-fe', name: 'Frontend-3D', agent: 'opencode' }),
    record({ folder: 'qa-fabrica3d', id: 'bot-aud', name: 'Auditor-3D', agent: 'antigravity' })
  ],
  itemsByBotName: {
    'Frontend-3D': [
      item({
        number: 301,
        title: 'Implementar card de PDP',
        status: 'in-progress',
        links: [{ kind: 'dispatch', ref: 'ctx_live', state: 'working', startedAt: NOW - 30_000 }]
      }),
      item({
        number: 302,
        title: 'Auditar envelope do worker',
        status: 'in-progress',
        assignee: { kind: 'bot', botId: 'bot-aud', name: 'Auditor-3D' },
        links: [{ kind: 'pr', ref: 'https://github.com/acme/repo/pull/9' }]
      })
    ]
  },
  workers: [
    {
      dispatchId: 'ctx_live',
      taskId: 'task-live',
      state: 'ready',
      liveness: 'live',
      agent: 'opencode',
      workspace: 'wt-1',
      host: 'local'
    }
  ],
  worktrees: [
    {
      worktreeId: 'wt-1',
      bot: 'Frontend-3D',
      hostId: 'local',
      branch: 'feat/ui-card',
      displayName: 'feat/ui-card',
      agents: [{ state: 'working', agentType: 'opencode', lastAssistantMessage: 'rodando tsc' }]
    }
  ]
})

const emptyState = snapshotOf({ bots: emptyBots })

// "erro" no check é o request falhando; aqui validamos o snapshot vazio que sobra quando
// as fontes do CLI falham (gather já cai em [] e o bridge só anota diagnostics).
const failedSources = snapshotOf({ bots: emptyBots, itemsByBotName: {}, workers: [], worktrees: [] })

test('snapshot vazio é JSON puro', () => {
  assertJsonSafe(emptyState)
  assert.equal(emptyState.items.length, 0)
})

test('snapshot needs-you é JSON puro e omite opcionais ausentes', () => {
  assertJsonSafe(needsYou)
  const withChat = needsYou.items.find((entry) => entry.number === 207)
  assert.ok(withChat)
  assert.equal(withChat?.question, 'Qual modelo usar?')
  assert.equal(withChat?.waitingReason, 'decisão do Athos')
  assert.equal(withChat?.chatId, 'chat-1')
  const withoutChat = needsYou.items.find((entry) => entry.number !== 207)
  assert.equal(withoutChat, undefined)
})

test('snapshot ocupado com workers e edges é JSON puro', () => {
  assertJsonSafe(busy)
  assert.ok(busy.edges.length > 0, 'deveria ter ao menos uma edge')
  assert.ok(busy.bots.some((bot) => bot.activeWorkers.length > 0), 'deveria ter worker ativo')
  const worker = busy.bots.flatMap((bot) => bot.activeWorkers)[0]
  assert.equal(Object.prototype.hasOwnProperty.call(worker, 'progressHint'), true)
})

test('snapshot com fontes em erro/vazias é JSON puro', () => {
  assertJsonSafe(failedSources)
})

test('toJsonSnapshot remove undefined e converte NaN/Infinity em null', () => {
  const dirty = {
    keep: 'ok',
    drop: undefined,
    nan: Number.NaN,
    inf: Number.POSITIVE_INFINITY,
    negInf: Number.NEGATIVE_INFINITY,
    nested: { skip: undefined, list: [1, undefined, Number.NaN] }
  }
  const clean = toJsonSnapshot(dirty) as Record<string, unknown>
  assert.equal(Object.prototype.hasOwnProperty.call(clean, 'drop'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(clean.nested as object, 'skip'), false)
  assert.equal(clean.nan, null)
  assert.equal(clean.inf, null)
  assert.equal(clean.negInf, null)
  assert.deepEqual(clean.nested, { list: [1, null, null] })
  assertJsonSafe(clean)
})

test('sanitizar um snapshot inteiro o mantém JSON puro', () => {
  assertJsonSafe(toJsonSnapshot(busy))
})

test('cada snapshot do check passa pelo validador estrito', () => {
  for (const snap of [emptyState, needsYou, busy, failedSources]) {
    assertJsonSafe(toJsonSnapshot(snap))
  }
})
