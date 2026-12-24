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
  chatHasLocalTelemetryFor,
  chatRoundsFor,
  chatSessionLastTurnAtMs,
  chatTelemetryAvailableFor,
  chatTelemetryLastAtMs,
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
  assert.deepEqual(localWorker?.tokens, {
    input: 376_200,
    output: 43_400,
    cacheRead: 25_690_000,
    cacheWrite: 0,
    reasoning: 51_000
  })
  assert.equal(localWorker?.usage?.tokens, undefined)
  assert.equal(localWorker?.rounds?.total, 1)
  assert.equal(localWorker?.rounds?.rounds[0]?.input, 1000)
  assert.equal(localWorker?.usage?.rounds, undefined)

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

test('telemetria por chat: validade, último timestamp de rodada e último turno sem inventar dado', () => {
  const usage = usageFixture()
  usage.sessionModels = {
    'chat-main': { provider: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', lastTurnAtMs: NOW - 5_000 }
  }
  usage.chatRounds['chat-main'] = roundSeries({
    rounds: [
      { atMs: NOW - 30_000, input: 100, cacheRead: 1000, cacheWrite: 0, context: 1100, output: 10 },
      { atMs: NOW - 12_000, input: 200, cacheRead: 1100, cacheWrite: 0, context: 1300, output: 20 }
    ]
  })
  usage.chatTelemetryAvailable = { 'chat-main': true, 'chat-empty': false }
  assert.equal(chatHasLocalTelemetryFor(usage, 'chat-main'), true)
  assert.equal(chatHasLocalTelemetryFor(usage, 'CHAT-MAIN'), true)
  assert.equal(chatHasLocalTelemetryFor(usage, 'chat-empty'), false)
  assert.equal(chatHasLocalTelemetryFor(usage, 'chat-missing'), false)
  assert.equal(chatHasLocalTelemetryFor(undefined, 'chat-main'), false)
  assert.equal(chatTelemetryLastAtMs(usage, 'chat-main'), NOW - 12_000)
  assert.equal(chatTelemetryLastAtMs(usage, 'CHAT-MAIN'), NOW - 12_000)
  assert.equal(chatTelemetryLastAtMs(usage, 'chat-missing'), undefined)
  assert.equal(chatTelemetryLastAtMs(undefined, 'chat-main'), undefined)
  assert.equal(chatSessionLastTurnAtMs(usage, 'chat-main'), NOW - 5_000)
  assert.equal(chatSessionLastTurnAtMs(usage, 'CHAT-MAIN'), NOW - 5_000)
  assert.equal(chatSessionLastTurnAtMs(usage, 'chat-missing'), undefined)

  const onlyTranscript = { ...usage, chatTokens: {}, chatRounds: {}, chatTelemetryAvailable: { 'chat-ag': true } }
  assert.equal(chatHasLocalTelemetryFor(onlyTranscript, 'chat-ag'), true)
  const noTelemetry = { ...usage, chatTokens: {}, chatRounds: {}, chatTelemetryAvailable: { 'chat-ag': false } }
  assert.equal(chatHasLocalTelemetryFor(noTelemetry, 'chat-ag'), false)

  const clearedAtMs = NOW - 60_000
  const cleanSeries: TokenRoundSeries = {
    rounds: [],
    total: 0,
    medianContext: 0,
    peakContext: 0,
    peakRound: 0,
    lastContext: 0,
    missCount: 0,
    clean: true,
    contextBoundary: true,
    clearedAtMs
  }
  const cleanUsage: LocalUsageSnapshot = {
    ...usage,
    chatTokens: {},
    chatRounds: { 'chat-clean': cleanSeries },
    chatTelemetryAvailable: {}
  }
  assert.equal(chatHasLocalTelemetryFor(cleanUsage, 'chat-clean'), true)
  assert.equal(chatHasLocalTelemetryFor(cleanUsage, 'CHAT-CLEAN'), true)
  const clonedClean = chatRoundsFor(cleanUsage, 'chat-clean')
  assert.deepEqual(clonedClean, cleanSeries)
  assert.equal(clonedClean?.clean, true)
  assert.equal(clonedClean?.clearedAtMs, clearedAtMs)
  assert.equal(clonedClean?.contextBoundary, true)
  assert.equal(clonedClean?.missCount, 0)
  assert.notEqual(clonedClean, cleanSeries)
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
  const principalWithRounds = {
    ...base.itemsByUid['item-95'],
    principal: {
      ...(base.itemsByUid['item-95'].principal ?? {}),
      rounds: manyRounds(20)
    },
    dispatchIds: ['ctx_w1']
  }
  const usage: LocalUsageSnapshot = {
    ...base,
    chatRounds: { 'chat-main': manyRounds(20) },
    dispatches: { ctx_w1: { ...dispatch, rounds: manyRounds(20) } },
    itemsByUid: {
      'item-95': principalWithRounds
    },
    itemsByKey: {
      'bot-a#95': principalWithRounds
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
  assert.equal(botRounds?.rounds.length, 16)
  assert.equal(botRounds?.lastContext, 22_000)
  const itemRounds = compacted.snapshot.items[0]?.usage?.dispatches?.ctx_w1?.rounds
  assert.equal(itemRounds?.total, 20)
  assert.equal(itemRounds?.rounds.length, 16)
  const principalRounds = compacted.snapshot.items[0]?.usage?.principal?.rounds
  assert.equal(principalRounds?.total, 20)
  assert.equal(principalRounds?.rounds.length, 16)
  const workerRounds = compacted.snapshot.bots[0]?.activeWorkers.find(
    (worker) => worker.dispatchId === 'ctx_w1'
  )?.rounds
  assert.equal(workerRounds?.total, 20)
  assert.equal(workerRounds?.rounds.length, 16)
  const workerUsageRounds = compacted.snapshot.bots[0]?.activeWorkers.find(
    (worker) => worker.dispatchId === 'ctx_w1'
  )?.usage?.rounds
  assert.equal(workerUsageRounds, undefined)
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

test('dispatch: publicDispatchUsage/buildItemUsage resolvem o teto real do modelo do worker', () => {
  const usage = usageFixture()
  const dispatch = { ...usage.dispatches.ctx_w1, model: 'opencode-go/deepseek-v4.1-flash' }
  const withModel: LocalUsageSnapshot = {
    ...usage,
    dispatches: { ...usage.dispatches, ctx_w1: dispatch }
  }
  const limits = { 'opencode-go/deepseek-v4.1-flash': 200_000 }
  const pub = publicDispatchUsage(dispatch, { modelContextLimits: limits })
  assert.equal(pub?.modelContextLimit, 200_000)
  const built = buildItemUsage(usage.itemsByUid['item-95'], withModel, ['ctx_w1'], limits)
  assert.equal(built.dispatches?.ctx_w1?.modelContextLimit, 200_000)
  const noLimit = buildItemUsage(usage.itemsByUid['item-95'], withModel, ['ctx_w1'], undefined)
  assert.equal(noLimit.dispatches?.ctx_w1?.modelContextLimit, undefined)
  const override = publicDispatchUsage(dispatch, {
    modelContextLimit: 512_000,
    modelContextLimits: limits
  })
  assert.equal(override?.modelContextLimit, 512_000)
})

test('item delegado: snapshot e Finalizados preenchem Dispatches, Último worker, sessões e tokens', () => {
  const ownerChat = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
  const devChat = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
  const dispatch = {
    dispatchId: 'ctx_47c6d9e7bae6',
    itemUid: 'item-115',
    itemNumber: 115,
    dispatchedAtMs: NOW - 2 * 3_600_000,
    completedAtMs: NOW - 1 * 3_600_000,
    timingStatus: 'completed' as const,
    workerState: 'succeeded',
    dispatchStatus: 'completed',
    dockState: 'succeeded',
    presence: 'working',
    model: 'opencode-go/deepseek-v4.1-flash',
    effort: 'high',
    taskTitle: 'Telemetria no cockpit',
    tokens: tokens({ input: 50, output: 5 })
  }
  const itemRecord = {
    uid: 'item-115',
    number: 115,
    ownerBotId: 'bot-lead',
    chatId: ownerChat,
    createdAtMs: NOW - 3 * 3_600_000,
    closedAtMs: NOW - 1 * 3_600_000,
    timeStatus: 'closed' as const,
    tokens: tokens({ input: 480, output: 48 }),
    principal: { chatId: ownerChat, tokens: tokens({ input: 100, output: 10 }) },
    dispatchIds: ['ctx_47c6d9e7bae6'],
    delegatedSessions: [
      {
        sessionId: devChat,
        messageId: 'msg_410e431e9717',
        sourceSessionId: ownerChat,
        subject: 'Implementar telemetria',
        depth: 1,
        createdAtMs: NOW - 2.5 * 3_600_000,
        model: 'opencode-go/deepseek-v4.1-flash',
        effort: 'high',
        modelLabel: 'OpenCode Go → deepseek-v4.1-flash',
        tokens: tokens({ input: 230, output: 23 }),
        workerDispatchIds: ['ctx_47c6d9e7bae6']
      }
    ]
  }
  const usage: LocalUsageSnapshot = {
    chatTokens: {},
    chatRounds: {},
    dispatches: { ctx_47c6d9e7bae6: dispatch },
    itemsByUid: { 'item-115': itemRecord },
    itemsByKey: { 'bot-lead#115': itemRecord }
  }
  const rawItem: RawItem = {
    number: 115,
    title: 'Telemetria local do Antigravity',
    status: 'done',
    createdAt: NOW - 3 * 3_600_000,
    updatedAt: NOW - 1 * 3_600_000,
    owner: { botId: 'bot-lead', name: 'Team lead-3D' },
    chat: { id: ownerChat, title: 'Home' },
    links: [{ kind: 'pr', ref: 'athosroque/team-flow-cockpit#13' }]
  }
  const snapshot = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ id: 'bot-lead', folder: 'team-lead-3d', name: 'Team lead-3D', agent: 'antigravity' })],
    botMeta: [{ id: 'bot-lead', name: 'Team lead-3D', agent: 'antigravity', hostKind: 'local' }],
    itemsByBotName: { 'bot-lead': [rawItem] },
    workers: [
      {
        dispatchId: 'ctx_47c6d9e7bae6',
        taskId: 'task_7943fe0e44f2',
        state: 'succeeded',
        agent: 'opencode/opencode-go/deepseek-v4.1-flash',
        workspace: 'wt-ag',
        host: 'local',
        startedAt: NOW - 2 * 3_600_000
      }
    ],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-lead': [{ id: ownerChat, title: 'Home', home: true, lastActivityAt: NOW }]
    },
    localUsage: usage
  })
  const snapshotItem = snapshot.items.find((entry) => entry.number === 115)
  assert.ok(snapshotItem)
  assert.deepEqual(snapshotItem?.linkedDispatches, ['ctx_47c6d9e7bae6'])
  assert.equal(snapshotItem?.lastWorkerState, 'succeeded')
  const workerNode = snapshotItem?.timelineNodes?.find((node) => node.dispatchId === 'ctx_47c6d9e7bae6')
  assert.ok(workerNode)
  assert.equal(workerNode?.badge, 'Concluído')
  assert.ok((workerNode?.modelLabel ?? '').includes('deepseek-v4.1-flash'))
  assert.equal(snapshotItem?.usage?.dispatches?.ctx_47c6d9e7bae6?.model, 'opencode-go/deepseek-v4.1-flash')
  assert.equal(snapshotItem?.usage?.dispatches?.ctx_47c6d9e7bae6?.effort, 'high')
  assert.equal(snapshotItem?.usage?.delegatedSessions?.length, 1)
  assert.equal(snapshotItem?.usage?.delegatedSessions?.[0]?.sessionId, devChat)
  assert.equal(snapshotItem?.usage?.tokens?.input, 480)
  assert.equal(snapshotItem?.usage?.tokens?.output, 48)

  const done: DoneHistoryItem = {
    key: 'bot-lead#115',
    number: 115,
    title: rawItem.title,
    status: 'done',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead-3D',
    hostKind: 'local',
    createdAtMs: NOW - 3 * 3_600_000,
    updatedAtMs: NOW - 1 * 3_600_000,
    closedAtMs: NOW - 1 * 3_600_000,
    chatId: ownerChat
  }
  const enriched = applyLocalUsageToDoneHistory([done], usage)
  assert.deepEqual(enriched[0]?.linkedDispatches, ['ctx_47c6d9e7bae6'])
  assert.equal(enriched[0]?.lastWorkerState, 'succeeded')
  const doneNode = enriched[0]?.timelineNodes?.find((node) => node.dispatchId === 'ctx_47c6d9e7bae6')
  assert.ok(doneNode)
  assert.equal(doneNode?.badge, 'Concluído')
  assert.equal(doneNode?.modelLabel, 'OpenCode Go → deepseek-v4.1-flash')
  assert.ok((doneNode?.subtitle ?? '').includes('Telemetria no cockpit'))
  assert.equal(enriched[0]?.usage?.delegatedSessions?.length, 1)
  assert.equal(enriched[0]?.usage?.dispatches?.ctx_47c6d9e7bae6?.dockState, 'succeeded')
  assert.equal('creatorSessionId' in (enriched[0]?.usage?.dispatches?.ctx_47c6d9e7bae6 ?? {}), false)
  assert.equal('dispatchId' in (enriched[0]?.usage?.dispatches?.ctx_47c6d9e7bae6 ?? {}), false)
  const drawer = doneHistoryItemToDrawerItem(enriched[0] as DoneHistoryItem, snapshot.bots)
  assert.deepEqual(drawer.linkedDispatches, ['ctx_47c6d9e7bae6'])
  assert.equal(drawer.lastWorkerState, 'succeeded')
  assert.equal(drawer.usage?.delegatedSessions?.[0]?.messageId, 'msg_410e431e9717')
  assert.equal(drawer.usage?.tokens?.input, 480)
})

test('principal: buildItemUsage clona rounds e resolve o teto real do chat (OpenCode e Antigravity) sem inventar telemetria', () => {
  const rounds = roundSeries({
    total: 2,
    medianContext: 1000,
    peakContext: 2000,
    peakRound: 2,
    lastContext: 2000
  })
  const baseRecord = {
    uid: 'item-130',
    number: 130,
    ownerBotId: 'bot-a',
    chatId: 'chat-oc',
    createdAtMs: NOW - 3_600_000,
    closedAtMs: NOW,
    timeStatus: 'closed' as const,
    principal: {
      chatId: 'chat-oc',
      tokens: tokens({ input: 100, output: 10 }),
      rounds
    }
  }
  const localUsage: LocalUsageSnapshot = {
    sessionModels: {
      'chat-oc': { provider: 'opencode', model: 'opencode-go/deepseek-v4.1-flash' },
      'chat-ag': { provider: 'antigravity', model: 'gemini-4-neon' }
    },
    chatTokens: {},
    chatRounds: {},
    dispatches: {},
    itemsByUid: { 'item-130': baseRecord },
    itemsByKey: { 'bot-a#130': baseRecord }
  }
  const modelContextLimits = {
    'opencode/opencode-go/deepseek-v4.1-flash': 1_000_000,
    'antigravity/gemini-4-neon': 200_000
  }
  const built = buildItemUsage(baseRecord, localUsage, [], modelContextLimits)
  assert.equal(built.principal?.rounds?.total, 2)
  assert.equal(built.principal?.rounds?.lastContext, 2000)
  assert.notEqual(built.principal?.rounds, rounds)
  assert.equal(built.principal?.modelContextLimit, 1_000_000)

  const antigravity = buildItemUsage(
    {
      ...baseRecord,
      uid: 'item-131',
      number: 131,
      principal: {
        chatId: 'chat-ag',
        tokens: tokens({ input: 50, output: 5 }),
        rounds
      }
    },
    localUsage,
    [],
    modelContextLimits
  )
  assert.equal(antigravity.principal?.modelContextLimit, 200_000)
  assert.equal(antigravity.principal?.rounds?.total, 2)

  const noLimits = buildItemUsage(baseRecord, localUsage, [], undefined)
  assert.equal(noLimits.principal?.modelContextLimit, undefined)
  assert.equal(noLimits.principal?.rounds?.total, 2)

  const noTelemetry = buildItemUsage(
    {
      ...baseRecord,
      principal: { chatId: 'chat-missing' }
    },
    localUsage,
    [],
    modelContextLimits
  )
  assert.deepEqual(noTelemetry.principal, { chatId: 'chat-missing' })

  const done = applyLocalUsageToDoneHistory(
    [
      {
        key: 'bot-a#130',
        number: 130,
        title: 'Principal com rodadas',
        status: 'done',
        ownerBotId: 'bot-a',
        ownerBotName: 'Orca-Dev',
        hostKind: 'local',
        createdAtMs: NOW - 3_600_000,
        updatedAtMs: NOW,
        closedAtMs: NOW,
        linkedDispatches: [],
        chatId: 'chat-oc'
      }
    ],
    localUsage,
    modelContextLimits
  )
  assert.equal(done[0]?.usage?.principal?.rounds?.total, 2)
  assert.equal(done[0]?.usage?.principal?.modelContextLimit, 1_000_000)

  const delegated = buildItemUsage(
    {
      ...baseRecord,
      uid: 'item-132',
      number: 132,
      principal: undefined,
      delegatedSessions: [
        {
          sessionId: 'chat-ag',
          messageId: 'msg_1',
          depth: 1,
          model: 'gemini-4-neon',
          modelLabel: 'Antigravity → gemini-4-neon',
          tokens: tokens({ input: 50, output: 5 }),
          rounds
        },
        {
          sessionId: 'chat-oc',
          messageId: 'msg_2',
          depth: 1,
          model: 'opencode-go/deepseek-v4.1-flash',
          tokens: tokens({ input: 10, output: 1 })
        }
      ]
    },
    localUsage,
    [],
    modelContextLimits
  )
  assert.equal(delegated.delegatedSessions?.[0]?.modelContextLimit, 200_000)
  assert.equal(delegated.delegatedSessions?.[0]?.rounds?.total, 2)
  assert.equal(delegated.delegatedSessions?.[1]?.modelContextLimit, 1_000_000)
  assert.equal(delegated.delegatedSessions?.[1]?.rounds, undefined)
})

test('buildSnapshot: usage.principal do item recebe rounds e teto real do chat principal', () => {
  const rounds = roundSeries({
    total: 3,
    medianContext: 1000,
    peakContext: 3000,
    peakRound: 3,
    lastContext: 3000
  })
  const base = usageFixture()
  const itemRecord = {
    ...base.itemsByUid['item-95'],
    chatId: 'chat-ag',
    principal: {
      chatId: 'chat-ag',
      tokens: tokens({ input: 200, output: 20 }),
      rounds
    }
  }
  const usage: LocalUsageSnapshot = {
    ...base,
    sessionModels: { 'chat-ag': { provider: 'antigravity', model: 'gemini-4-neon' } },
    itemsByUid: { 'item-95': itemRecord },
    itemsByKey: { 'bot-a#95': itemRecord }
  }
  const snapshot = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ agent: 'antigravity' })],
    botMeta: [{ id: 'bot-a', name: 'Orca-Dev', agent: 'antigravity', hostKind: 'local' }],
    itemsByBotName: {
      'bot-a': [
        {
          number: 95,
          title: 'Principal com rodadas',
          status: 'in-progress',
          createdAt: NOW - 3_600_000,
          updatedAt: NOW,
          owner: { botId: 'bot-a', name: 'Orca-Dev' },
          chat: { id: 'chat-ag', title: 'Home' },
          links: [{ kind: 'dispatch', ref: 'ctx_w1', state: 'working', startedAt: NOW - 60_000 }]
        }
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: { 'bot-a': [{ id: 'chat-ag', title: 'Home', home: true }] },
    localUsage: usage,
    modelContextLimits: { 'antigravity/gemini-4-neon': 200_000 }
  })
  const snapshotItem = snapshot.items.find((entry) => entry.number === 95)
  assert.equal(snapshotItem?.usage?.principal?.rounds?.total, 3)
  assert.equal(snapshotItem?.usage?.principal?.rounds?.lastContext, 3000)
  assert.equal(snapshotItem?.usage?.principal?.modelContextLimit, 200_000)
})
