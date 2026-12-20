// Regressão da integração pura: snapshot/DoneHistory recebem tempo/tokens locais sem vazar para remoto.
import { assert, test } from 'orca/testing'
import type {
  BotFsRecord,
  DoneHistoryItem,
  LocalUsageSnapshot,
  RawBotChat,
  RawItem,
  RawWorker,
  RawWorktree,
  TokenRoundSeries,
  TokenUsageSummary
} from '../types'
import { doneHistoryItemToDrawerItem } from './done-history'
import { buildSnapshot, compactSnapshotToByteBudget } from './graph-builder'
import {
  applyLocalUsageToDoneHistory,
  buildItemUsage,
  chatRoundsFor,
  chatTelemetryAvailableFor,
  chatTokensFor,
  findItemUsageRecord,
  publicDispatchUsage
} from './usage-enrich'

const NOW = Date.UTC(2026, 11, 18, 14, 6, 0)

function tokens(partial: Partial<TokenUsageSummary> = {}): TokenUsageSummary {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    reasoning: 0,
    ...partial
  }
}

function record(overrides: Partial<BotFsRecord>): BotFsRecord {
  return {
    folder: overrides.folder ?? 'orca-dev',
    id: overrides.id ?? 'bot-a',
    name: overrides.name ?? 'Orca-Dev',
    agent: overrides.agent ?? 'opencode',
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

function roundSeries(overrides: Partial<TokenRoundSeries> = {}): TokenRoundSeries {
  return {
    rounds: [
      {
        atMs: NOW - 3 * 3_600_000,
        input: 1000,
        cacheRead: 24_000,
        cacheWrite: 0,
        context: 25_000,
        output: 120
      }
    ],
    total: 1,
    medianContext: 25_000,
    peakContext: 25_000,
    peakRound: 1,
    lastContext: 25_000,
    ...overrides
  }
}

function usageFixture(): LocalUsageSnapshot {
  const dispatch = {
    dispatchId: 'ctx_w1',
    itemUid: 'item-95',
    itemNumber: 95,
    dispatchedAtMs: NOW - 3 * 3_600_000,
    completedAtMs: NOW - 1 * 3_600_000,
    timingStatus: 'completed' as const,
    workerState: 'succeeded',
    dispatchStatus: 'completed',
    tokens: tokens({ input: 376_200, output: 43_400, cacheRead: 25_690_000, reasoning: 51_000 }),
    rounds: roundSeries()
  }
  const item = {
    uid: 'item-95',
    number: 95,
    ownerBotId: 'bot-a',
    chatId: 'chat-main',
    createdAtMs: NOW - 11 * 3_600_000,
    timeStatus: 'running' as const,
    tokens: tokens({
      input: 1_896_200,
      output: 97_900,
      cacheRead: 57_310_000,
      reasoning: 105_000
    }),
    tokensPartial: true,
    principal: {
      chatId: 'chat-main',
      tokens: tokens({
        input: 1_520_000,
        output: 54_500,
        cacheRead: 31_620_000,
        reasoning: 54_000
      })
    },
    dispatchIds: ['ctx_w1']
  }
  return {
    chatTokens: {
      'chat-main': tokens({
        input: 3_310_000,
        output: 93_300,
        cacheRead: 53_723_604,
        reasoning: 124_483
      })
    },
    chatRounds: { 'chat-main': roundSeries({ total: 7, medianContext: 260_000, peakContext: 376_081, peakRound: 6, lastContext: 372_207 }) },
    chatTelemetryAvailable: { 'chat-main': true },
    dispatches: { ctx_w1: dispatch },
    itemsByUid: { 'item-95': item },
    itemsByKey: { 'bot-a#95': item }
  }
}

test('buildSnapshot: tokens do card do bot/Home, usage do worker ativo e usage do item local', () => {
  const item: RawItem = {
    number: 95,
    title: 'Card do agente v2',
    status: 'in-progress',
    createdAt: NOW - 11 * 3_600_000,
    updatedAt: NOW - 60_000,
    owner: { botId: 'bot-a', name: 'Orca-Dev' },
    chat: { id: 'chat-main', title: 'Home' },
    links: [{ kind: 'dispatch', ref: 'ctx_w1', state: 'working', startedAt: NOW - 3 * 3_600_000 }]
  }
  const worker: RawWorker = {
    dispatchId: 'ctx_w1',
    taskId: 'task-w1',
    state: 'ready',
    agent: 'opencode',
    workspace: 'wt-1',
    host: 'local',
    startedAt: NOW - 3 * 3_600_000
  }
  const worktree: RawWorktree = {
    worktreeId: 'wt-1',
    bot: 'Orca-Dev',
    path: '/home/user/team-flow',
    hostId: 'local',
    status: 'working'
  }
  const botChats: Record<string, RawBotChat[]> = {
    'bot-a': [{ id: 'chat-main', title: 'Home', home: true, lastActivityAt: NOW }],
    'bot-remote': [{ id: 'chat-main', title: 'Home', home: true, lastActivityAt: NOW }]
  }
  const snapshot = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({}),
      record({
        id: 'bot-remote',
        folder: 'remote-bot',
        name: 'Remote Bot',
        hostId: 'runtime:paired',
        hostKind: 'ssh'
      })
    ],
    botMeta: [
      { id: 'bot-a', name: 'Orca-Dev', agent: 'opencode', hostKind: 'local' },
      {
        id: 'bot-remote',
        name: 'Remote Bot',
        agent: 'opencode',
        hostId: 'runtime:paired',
        hostKind: 'ssh'
      }
    ],
    itemsByBotName: {
      'bot-a': [item],
      'bot-remote': [{ ...item, owner: { botId: 'bot-remote', name: 'Remote Bot' } }]
    },
    workers: [worker],
    worktrees: [worktree],
    workerShows: {},
    botChats,
    localUsage: usageFixture()
  })

  const localBot = snapshot.bots.find((bot) => bot.id === 'bot-a')
  assert.deepEqual(localBot?.chatTokens, {
    input: 3_310_000,
    output: 93_300,
    cacheRead: 53_723_604,
    cacheWrite: 0,
    reasoning: 124_483
  })
  assert.equal(localBot?.chatUsageId, 'chat-main')
  assert.equal(localBot?.chatRounds?.total, 7)
  assert.equal(localBot?.chatRounds?.peakContext, 376_081)
  assert.equal(localBot?.chatRounds?.lastContext, 372_207)
  assert.equal(localBot?.chatTelemetryAvailable, true)
  const localWorker = localBot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_w1')
  assert.equal(localWorker?.usage?.timingStatus, 'completed')
  assert.deepEqual(localWorker?.usage?.tokens, {
    input: 376_200,
    output: 43_400,
    cacheRead: 25_690_000,
    cacheWrite: 0,
    reasoning: 51_000
  })
  assert.equal(localWorker?.usage?.rounds?.total, 1)
  assert.equal(localWorker?.usage?.rounds?.rounds[0]?.input, 1000)

  const localItem = snapshot.items.find(
    (entry) => entry.ownerBotId === 'bot-a' && entry.number === 95
  )
  assert.equal(localItem?.usage?.timeStatus, 'running')
  assert.equal(localItem?.usage?.createdAtMs, NOW - 11 * 3_600_000)
  assert.equal(localItem?.usage?.tokensPartial, true)
  assert.equal(localItem?.usage?.principal?.chatId, 'chat-main')
  assert.deepEqual(localItem?.usage?.dispatches?.ctx_w1?.tokens, {
    input: 376_200,
    output: 43_400,
    cacheRead: 25_690_000,
    cacheWrite: 0,
    reasoning: 51_000
  })
  assert.equal(localItem?.usage?.dispatches?.ctx_w1?.rounds?.total, 1)

  // Item e bot remotos nunca herdam os bancos locais, mesmo com número/chat coincidentes.
  const remoteBot = snapshot.bots.find((bot) => bot.id === 'bot-remote')
  assert.equal(remoteBot?.chatTokens, undefined)
  assert.equal(remoteBot?.chatRounds, undefined)
  assert.equal(remoteBot?.chatTelemetryAvailable, undefined)
  const remoteItem = snapshot.items.find((entry) => entry.ownerBotId === 'bot-remote')
  assert.equal(remoteItem?.usage, undefined)
})

test('buildSnapshot sem dado local não inventa usage (campos ausentes)', () => {
  const snapshot = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({})],
    botMeta: [{ id: 'bot-a', name: 'Orca-Dev', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {
      'bot-a': [
        {
          number: 95,
          title: 'Sem dado',
          status: 'in-progress',
          createdAt: NOW - 60_000,
          updatedAt: NOW
        }
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: { 'bot-a': [{ id: 'chat-main', home: true }] }
  })
  assert.equal(snapshot.bots[0]?.chatTokens, undefined)
  assert.equal(snapshot.bots[0]?.chatRounds, undefined)
  assert.equal(snapshot.bots[0]?.chatTelemetryAvailable, undefined)
  assert.equal(snapshot.items[0]?.usage, undefined)
  assert.equal(chatTokensFor(undefined, 'chat-main'), undefined)
  assert.equal(chatTokensFor(usageFixture(), undefined), undefined)
  assert.equal(chatRoundsFor(undefined, 'chat-main'), undefined)
  assert.equal(chatRoundsFor(usageFixture(), undefined), undefined)
  assert.equal(chatRoundsFor(usageFixture(), 'CHAT-MAIN')?.total, 7)
  assert.equal(chatTelemetryAvailableFor(undefined, 'chat-main'), undefined)
  assert.equal(chatTelemetryAvailableFor(usageFixture(), undefined), undefined)
  assert.equal(chatTelemetryAvailableFor(usageFixture(), 'CHAT-MAIN'), true)
  assert.equal(chatTelemetryAvailableFor(usageFixture(), 'chat-missing'), undefined)
})

test('DoneHistory finalizado recebe usage local, mantém o do Drawer e ignora host remoto', () => {
  const usage = usageFixture()
  const done: DoneHistoryItem = {
    key: 'bot-a#95',
    number: 95,
    title: 'Card do agente v2',
    status: 'done',
    ownerBotId: 'bot-a',
    ownerBotName: 'Orca-Dev',
    hostKind: 'local',
    createdAtMs: NOW - 11 * 3_600_000,
    updatedAtMs: NOW,
    closedAtMs: NOW,
    linkedDispatches: ['ctx_w1'],
    chatId: 'chat-main'
  }
  const remote: DoneHistoryItem = { ...done, key: 'bot-remote#95', ownerBotId: 'bot-remote', hostKind: 'ssh' }
  const enriched = applyLocalUsageToDoneHistory([done, remote], usage)
  assert.equal(enriched[0]?.usage?.tokens?.input, 1_896_200)
  assert.equal(enriched[0]?.usage?.principal?.chatId, 'chat-main')
  assert.equal(enriched[1]?.usage, undefined)

  const drawer = doneHistoryItemToDrawerItem(enriched[0] as DoneHistoryItem, [])
  assert.equal(drawer.usage?.tokens?.output, 97_900)
  assert.equal(drawer.usage?.dispatches?.ctx_w1?.timingStatus, 'completed')
  assert.equal(drawer.usage?.dispatches?.ctx_w1?.rounds?.total, 1)
})

test('compactação do snapshot limita rodadas por série sem perder total/resumo', () => {
  const manyRounds = (total: number): TokenRoundSeries =>
    roundSeries({
      total,
      medianContext: 20_000,
      peakContext: 30_000,
      peakRound: total,
      lastContext: 22_000,
      rounds: Array.from({ length: total }, (_, index) => ({
        atMs: NOW - (total - index) * 60_000,
        input: 1_000,
        cacheRead: 20_000,
        cacheWrite: 0,
        context: 21_000,
        output: 50
      }))
    })
  const base = usageFixture()
  const dispatch = base.dispatches.ctx_w1
  const usage: LocalUsageSnapshot = {
    ...base,
    chatRounds: { 'chat-main': manyRounds(20) },
    dispatches: { ctx_w1: { ...dispatch, rounds: manyRounds(20) } },
    itemsByUid: {
      'item-95': { ...base.itemsByUid['item-95'], dispatchIds: ['ctx_w1'] }
    },
    itemsByKey: {
      'bot-a#95': { ...base.itemsByUid['item-95'], dispatchIds: ['ctx_w1'] }
    }
  }
  const snapshot = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({})],
    botMeta: [{ id: 'bot-a', name: 'Orca-Dev', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {
      'bot-a': [
        {
          number: 95,
          title: 'Rodadas',
          status: 'in-progress',
          createdAt: NOW - 60_000,
          updatedAt: NOW,
          owner: { botId: 'bot-a', name: 'Orca-Dev' },
          chat: { id: 'chat-main', title: 'Home' },
          links: [{ kind: 'dispatch', ref: 'ctx_w1', state: 'working', startedAt: NOW - 60_000 }]
        }
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_w1',
        taskId: 'task-w1',
        state: 'ready',
        agent: 'opencode',
        workspace: 'wt-1',
        host: 'local',
        startedAt: NOW - 60_000
      }
    ],
    worktrees: [],
    workerShows: {},
    botChats: { 'bot-a': [{ id: 'chat-main', title: 'Home', home: true, lastActivityAt: NOW }] },
    localUsage: usage
  })
  assert.equal(snapshot.bots[0]?.chatRounds?.rounds.length, 20)
  assert.equal(snapshot.items[0]?.usage?.dispatches?.ctx_w1?.rounds?.rounds.length, 20)
  const compacted = compactSnapshotToByteBudget(snapshot, 1)
  assert.equal(compacted.compacted, true)
  const botRounds = compacted.snapshot.bots[0]?.chatRounds
  assert.equal(botRounds?.total, 20)
  assert.equal(botRounds?.rounds.length, 4)
  assert.equal(botRounds?.lastContext, 22_000)
  const itemRounds = compacted.snapshot.items[0]?.usage?.dispatches?.ctx_w1?.rounds
  assert.equal(itemRounds?.total, 20)
  assert.equal(itemRounds?.rounds.length, 4)
  const workerRounds = compacted.snapshot.bots[0]?.activeWorkers.find(
    (worker) => worker.dispatchId === 'ctx_w1'
  )?.usage?.rounds
  assert.equal(workerRounds?.rounds.length, 4)
  const workerTopRounds = compacted.snapshot.bots[0]?.activeWorkers.find(
    (worker) => worker.dispatchId === 'ctx_w1'
  )?.rounds
  assert.equal(workerTopRounds?.total, 20)
  assert.equal(workerTopRounds?.rounds.length, 4)
})

test('findItemUsageRecord usa fallback por dispatch e publicDispatchUsage remove campos internos', () => {
  const usage = usageFixture()
  // Sem itemsByKey: encontra pelo itemUid do dispatch ligado.
  const fallbackUsage: LocalUsageSnapshot = { ...usage, itemsByKey: {} }
  const found = findItemUsageRecord(fallbackUsage, 'bot-a', 95, ['ctx_w1'])
  assert.equal(found?.uid, 'item-95')
  assert.equal(findItemUsageRecord(fallbackUsage, 'bot-a', 96, ['ctx_w1']), undefined)
  assert.equal(findItemUsageRecord(usage, 'bot-x', 95, []), undefined)

  const publicUsage = publicDispatchUsage(usage.dispatches.ctx_w1)
  assert.equal(publicUsage?.timingStatus, 'completed')
  assert.equal('dispatchId' in (publicUsage ?? {}), false)
  assert.equal('itemUid' in (publicUsage ?? {}), false)
  assert.equal(publicUsage?.rounds?.total, 1)
  assert.notEqual(publicUsage?.rounds, usage.dispatches.ctx_w1.rounds)
  const sourceItem = usage.itemsByUid['item-95']
  assert.ok(sourceItem)
  const built = buildItemUsage(
    { ...sourceItem, closedAtMs: NOW, timeStatus: 'closed' },
    usage,
    ['ctx_w1']
  )
  assert.equal(built.timeStatus, 'closed')
  assert.equal(built.dispatches?.ctx_w1?.dispatchStatus, 'completed')
})
