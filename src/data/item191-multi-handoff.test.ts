// Item #191 (Onda 1A): multi-handoff no snapshot, hierarquia multi-parent, partição de
// ondas concluídas, contador real de itens do bot, contador de delegações e fix de tool input vazio.
import { assert, test } from 'orca/testing'
import { buildSnapshot, extractWireSnapshotAndColdStores } from './graph-builder'
import { formatWorkerCurrentTool } from './graph-builder/items-flow'
import { rehydrateCompactSnapshot } from './snapshot-codec'
import {
  buildChatHierarchy,
  countUniqueActiveItemsForBot,
  partitionChatParentChildren
} from './chat-parent'
import { deriveBotActiveDelegations } from './bot-card-delegation'
import { deriveBotCardActivity } from './bot-card-activity'
import { getPanelStrings } from './i18n'
import {
  extractAntigravityToolTarget,
  extractOpencodeToolTarget,
  isEmptyToolInputValue,
  truncateToolTarget
} from './worker-tool-log'
import type {
  BotFsRecord,
  BotNode,
  BuildInput,
  LocalUsageSnapshot,
  RawBotChat,
  RawItem,
  RawWorker,
  RawWorktree,
  RecentNonHomeChat,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  WorkerExecution
} from '../types'

const NOW = 1_800_000_000_000
const HOUR = 3_600_000

const UUID_CHAT_A = '11111111-1111-4111-8111-111111111111'
const UUID_CHAT_B = '22222222-2222-4222-8222-222222222222'
const UUID_SRC_A = '33333333-3333-4333-8333-333333333333'
const UUID_SRC_B = '44444444-4444-4444-8444-444444444444'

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

function botNode(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · deepseek',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#475569',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function flowItem(overrides: Partial<TaskFlowItem> & { number: number }): TaskFlowItem {
  return {
    title: `Item ${overrides.number}`,
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: NOW - 10_000,
    ...overrides
  }
}

function makeSnapshot(bots: BotNode[], items: TaskFlowItem[] = []): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots,
    sessionBots: {},
    items,
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function workerExecution(
  dispatchId: string,
  overrides: Partial<WorkerExecution> = {}
): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    parentBotId: 'bot-dev',
    parentBotName: 'Dev Bot',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'team-flow-cockpit',
    state: 'working',
    rawState: 'working',
    kind: 'worker',
    startedAtMs: NOW - 60_000,
    ...overrides
  }
}

function recentNonHome(overrides: Partial<RecentNonHomeChat> = {}): RecentNonHomeChat {
  return {
    sessionId: 'chat-a',
    chatId: 'chat-a',
    title: 'Team lead: Handoff',
    roundsCount: 1,
    isActive: true,
    isRunning: false,
    status: 'active',
    activityAtMs: NOW - 60_000,
    lastActivityAtMs: NOW - 60_000,
    ...overrides
  }
}

function usageSnapshot(overrides: Partial<LocalUsageSnapshot> = {}): LocalUsageSnapshot {
  return {
    chatTokens: {},
    chatRounds: {},
    dispatches: {},
    itemsByUid: {},
    itemsByKey: {},
    ...overrides
  }
}

function roundsWithContext(lastContext: number): TokenRoundSeries {
  return {
    rounds: [
      {
        atMs: NOW - 30_000,
        input: 10_000,
        cacheRead: 20_000,
        cacheWrite: 0,
        context: lastContext,
        output: 500
      }
    ],
    total: 1,
    medianContext: lastContext,
    peakContext: lastContext,
    peakRound: 1,
    lastContext,
    missCount: 0
  }
}

function rawItem(overrides: Partial<RawItem> & { number: number; title: string; status: string }): RawItem {
  return {
    updatedAt: NOW - 20_000,
    links: [],
    ...overrides
  }
}

test('Item #191: 2 handoffs idle simultâneos no bot executor entram em activeNonHomeChats e geram 2 grupos sem órfãos', () => {
  const chats: RawBotChat[] = [
    { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 43 * HOUR },
    {
      id: UUID_CHAT_A,
      title: 'Team lead: Item 188',
      home: false,
      closed: false,
      lastActivityAt: NOW - 60_000
    },
    {
      id: UUID_CHAT_B,
      title: 'Team lead: Item 189',
      home: false,
      closed: false,
      lastActivityAt: NOW - 30_000
    }
  ]
  const workers: RawWorker[] = [
    {
      dispatchId: 'ctx_188',
      taskId: 'task-188',
      state: 'ready',
      liveness: 'live',
      agent: 'opencode',
      workspace: 'wt-188',
      host: 'local'
    },
    {
      dispatchId: 'ctx_189',
      taskId: 'task-189',
      state: 'ready',
      liveness: 'live',
      agent: 'opencode',
      workspace: 'wt-189',
      host: 'local'
    }
  ]
  const worktrees: RawWorktree[] = [
    {
      worktreeId: 'wt-188',
      bot: 'Dev Bot',
      hostId: 'local',
      branch: 'feat/188',
      displayName: 'feat/188',
      agents: []
    },
    {
      worktreeId: 'wt-189',
      bot: 'Dev Bot',
      hostId: 'local',
      branch: 'feat/189',
      displayName: 'feat/189',
      agents: []
    }
  ]
  const localUsage = usageSnapshot({
    dispatches: {
      ctx_188: {
        dispatchId: 'ctx_188',
        taskId: 'task-188',
        creatorSessionId: UUID_CHAT_A,
        dispatchedAtMs: NOW - 50_000,
        timingStatus: 'running'
      },
      ctx_189: {
        dispatchId: 'ctx_189',
        taskId: 'task-189',
        creatorSessionId: UUID_CHAT_B,
        dispatchedAtMs: NOW - 40_000,
        timingStatus: 'running'
      }
    },
    itemsByUid: {
      'uid-188': {
        uid: 'uid-188',
        number: 188,
        ownerBotId: 'bot-lead',
        delegatedSessions: [
          { sessionId: UUID_CHAT_A, messageId: 'msg_188', sourceSessionId: UUID_SRC_A }
        ]
      },
      'uid-189': {
        uid: 'uid-189',
        number: 189,
        ownerBotId: 'bot-lead',
        delegatedSessions: [
          { sessionId: UUID_CHAT_B, messageId: 'msg_189', sourceSessionId: UUID_SRC_B }
        ]
      }
    }
  })
  const input: BuildInput = {
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'team-lead', id: 'bot-lead', name: 'Team lead', agent: 'opencode' }),
      record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })
    ],
    botMeta: [
      { id: 'bot-lead', name: 'Team lead', agent: 'opencode', hostKind: 'local' },
      { id: 'bot-dev', name: 'Dev Bot', agent: 'opencode', hostKind: 'local' }
    ],
    itemsByBotName: {
      'Team lead': [
        rawItem({
          number: 188,
          title: 'Handoff 188',
          status: 'in-progress',
          assignee: { kind: 'bot', botId: 'bot-dev', name: 'Dev Bot' },
          links: [{ kind: 'dispatch', ref: 'ctx_188', state: 'working', startedAt: NOW - 50_000 }]
        }),
        rawItem({
          number: 189,
          title: 'Handoff 189',
          status: 'in-progress',
          assignee: { kind: 'bot', botId: 'bot-dev', name: 'Dev Bot' },
          links: [{ kind: 'dispatch', ref: 'ctx_189', state: 'working', startedAt: NOW - 40_000 }]
        })
      ]
    },
    workers,
    worktrees,
    workerShows: {},
    botChats: { 'bot-dev': chats },
    localUsage
  }
  const snap = buildSnapshot(input)
  const dev = snap.bots.find((bot) => bot.id === 'bot-dev')
  assert.ok(dev)
  const activeChats = dev.activeNonHomeChats ?? []
  assert.equal(activeChats.length, 2)
  assert.deepEqual(
    activeChats.map((chat) => chat.sessionId),
    [UUID_CHAT_B, UUID_CHAT_A]
  )
  assert.equal(activeChats.every((chat) => chat.isRunning === false), true)
  assert.equal(activeChats[0]?.originSessionId, UUID_SRC_B)
  assert.equal(activeChats[1]?.originSessionId, UUID_SRC_A)
  assert.equal(dev.recentNonHomeChat?.sessionId, UUID_CHAT_B)
  for (const chat of activeChats) {
    assert.equal((chat.rounds?.rounds.length ?? 0) <= 1, true)
  }
  assert.equal(dev.activeWorkers.length, 2)
  assert.deepEqual(
    dev.activeWorkers.map((worker) => worker.creatorSessionId).sort(),
    [UUID_CHAT_A, UUID_CHAT_B]
  )

  const hierarchy = buildChatHierarchy({
    botId: dev.id,
    sessions: dev.activeWorkers.filter((worker) => worker.kind === 'session'),
    workers: dev.activeWorkers.filter((worker) => worker.kind !== 'session'),
    recent: dev.recentNonHomeChat,
    recents: dev.activeNonHomeChats
  })
  const recentGroups = hierarchy.groups.filter((group) => group.parent.source === 'recent')
  assert.equal(recentGroups.length, 2)
  assert.notEqual(recentGroups[0]?.parent.key, recentGroups[1]?.parent.key)
  assert.equal(recentGroups[0]?.parent.key, 'recent:bot-dev')
  assert.equal(hierarchy.recentGroup?.parent.key, 'recent:bot-dev')
  assert.equal(hierarchy.orphanWorkers.length, 0)
  assert.deepEqual(
    recentGroups.map((group) => group.children.map((child) => child.creatorSessionId)),
    [[UUID_CHAT_B], [UUID_CHAT_A]]
  )

  const activity = deriveBotCardActivity({
    bot: dev,
    workers: dev.activeWorkers,
    bots: snap.bots,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(activity.activeWorkers.length, 2)
  assert.equal(activity.activeWorkers.every((worker) => worker.linkedToDisplayedChat), true)
})

test('Item #191: chat antigo/fechado sem workers não polui activeNonHomeChats nem cria árvore fantasma; sessão não duplica recent', () => {
  const botChats: RawBotChat[] = [
    { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 43 * HOUR },
    {
      id: 'chat-old',
      title: 'Chat antigo',
      home: false,
      closed: true,
      lastActivityAt: NOW - 4 * HOUR
    }
  ]
  const localUsage = usageSnapshot({
    chatTokens: {
      'chat-old': { input: 10_000, output: 400, cacheRead: 10_000, cacheWrite: 0, reasoning: 0 }
    },
    chatRounds: { 'chat-old': roundsWithContext(20_000) },
    chatTelemetryAvailable: { 'chat-old': true, 'chat-home': false }
  })
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-dev', name: 'Dev Bot', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: { 'bot-dev': botChats },
    localUsage
  })
  const dev = snap.bots[0]
  assert.ok(dev)
  assert.equal(dev.recentNonHomeChat?.sessionId, 'chat-old')
  assert.equal(dev.recentNonHomeChat?.isActive, false)
  assert.equal(dev.activeNonHomeChats, undefined)

  const ghost = buildChatHierarchy({
    botId: dev.id,
    sessions: [],
    workers: [],
    recents: dev.activeNonHomeChats
  })
  assert.equal(ghost.groups.length, 0)
  assert.equal(ghost.recentDisplayed, false)
  assert.equal(ghost.recentGroup, null)

  const session = workerExecution('session:bot-dev:chat-dup', {
    kind: 'session',
    chatId: 'chat-dup',
    title: 'Team lead: Duplicado'
  })
  const child = workerExecution('ctx_dup_child', {
    creatorSessionId: 'CHAT-DUP',
    state: 'working',
    rawState: 'working'
  })
  const duplicated = buildChatHierarchy({
    botId: 'bot-dev',
    sessions: [session],
    workers: [child],
    recent: recentNonHome({ sessionId: 'chat-dup', chatId: 'chat-dup', title: 'Team lead: Duplicado' }),
    recents: [recentNonHome({ sessionId: 'chat-dup', chatId: 'chat-dup', title: 'Team lead: Duplicado' })]
  })
  assert.equal(duplicated.groups.length, 1)
  assert.equal(duplicated.groups[0]?.parent.source, 'session')
  assert.equal(duplicated.recentDisplayed, false)
  assert.equal(duplicated.recentGroup, null)
  assert.deepEqual(
    duplicated.groups[0]?.children.map((entry) => entry.dispatchId),
    ['ctx_dup_child']
  )
  assert.equal(duplicated.orphanWorkers.length, 0)
})

test('Item #191: activeNonHomeChats sobrevive ao encode/decode S5 com rounds compactas e reidratadas', () => {
  const chat = recentNonHome({
    sessionId: 'chat-s5',
    chatId: 'chat-s5',
    rounds: roundsWithContext(30_000)
  })
  const dev = botNode({
    id: 'bot-dev',
    name: 'Dev Bot',
    folder: 'dev-bot',
    recentNonHomeChat: chat,
    activeNonHomeChats: [chat]
  })
  const stores = extractWireSnapshotAndColdStores(makeSnapshot([dev]))
  const wireChat = stores.wireSnapshot.bots[0]?.activeNonHomeChats?.[0]
  assert.ok(wireChat?.rounds)
  assert.equal(Array.isArray(wireChat?.rounds?.roundsTuples), true)
  assert.equal(wireChat?.rounds?.roundsTuples?.length, 1)
  assert.equal((wireChat?.rounds as unknown as { rounds?: unknown })?.rounds, undefined)
  const rehydrated = rehydrateCompactSnapshot(stores.wireSnapshot, stores.botAssets)
  const restored = rehydrated.bots[0]?.activeNonHomeChats?.[0]
  assert.equal(restored?.sessionId, 'chat-s5')
  assert.equal(restored?.rounds?.rounds.length, 1)
  assert.equal(restored?.rounds?.rounds[0]?.context, 30_000)
})

test('Item #191: deriveBotCardActivity usa activeNonHomeChats em displayedChatIds, nonHomeChatActive e activeChatKind', () => {
  const lead = botNode({ id: 'bot-lead', name: 'Team lead', folder: 'team-lead' })
  const chatA = recentNonHome({
    sessionId: 'chat-a',
    chatId: 'chat-a',
    title: 'Team lead: A',
    isActive: false,
    isRunning: false,
    activityAtMs: NOW - 120_000
  })
  const chatB = recentNonHome({
    sessionId: 'chat-b',
    chatId: 'chat-b',
    title: 'Team lead: B',
    isActive: true,
    isRunning: true,
    activityAtMs: NOW - 30_000
  })
  const dev = botNode({
    id: 'bot-dev',
    name: 'Dev Bot',
    folder: 'dev-bot',
    recentNonHomeChat: chatA,
    activeNonHomeChats: [chatA, chatB],
    activeWorkers: [
      workerExecution('ctx_a', { creatorSessionId: 'chat-a' }),
      workerExecution('ctx_b', { creatorSessionId: 'chat-b' })
    ]
  })
  const activity = deriveBotCardActivity({
    bot: dev,
    workers: dev.activeWorkers,
    bots: [lead, dev],
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(activity.nonHomeChatActive, true)
  assert.equal(activity.activeChatKind, 'handoff')
  assert.equal(activity.activeChat?.chatId, 'chat-b')
  assert.equal(activity.activeWorkers.every((worker) => worker.linkedToDisplayedChat), true)
})

test('Item #191: countUniqueActiveItemsForBot soma handoffs ativos do executor e deduplica vínculos', () => {
  const lead = botNode({ id: 'bot-lead', name: 'Team lead', folder: 'team-lead' })
  const dev = botNode({
    id: 'bot-dev',
    name: 'Dev Bot',
    folder: 'dev-bot',
    activeWorkers: [
      workerExecution('ctx_188', { itemNumber: 188 }),
      workerExecution('ctx_189', { itemNumber: 189 })
    ]
  })
  const executorItems = [
    flowItem({
      number: 188,
      ownerBotId: 'bot-lead',
      assigneeBotName: 'Dev Bot',
      handoffTargetName: 'Dev Bot',
      handoffTargetBotId: 'bot-dev',
      linkedDispatches: ['ctx_188']
    }),
    flowItem({
      number: 189,
      ownerBotId: 'bot-lead',
      assigneeBotName: 'Dev Bot',
      handoffTargetName: 'Dev Bot',
      handoffTargetBotId: 'bot-dev',
      status: 'needs-you',
      linkedDispatches: ['ctx_189']
    }),
    flowItem({ number: 190, ownerBotId: 'bot-lead', status: 'done' }),
    flowItem({
      number: 191,
      ownerBotId: 'bot-lead',
      status: 'cancelled' as unknown as TaskFlowItem['status']
    })
  ]
  const executorSnap = makeSnapshot([lead, dev], executorItems)
  assert.equal(countUniqueActiveItemsForBot(dev, executorItems, executorSnap), 2)

  const devUnion = botNode({
    id: 'bot-dev',
    name: 'Dev Bot',
    folder: 'dev-bot',
    activeWorkers: [
      workerExecution('ctx_190', {
        itemNumber: 190,
        creatorSessionId: 'chat-190',
        chatId: 'chat-190'
      }),
      workerExecution('ctx_204', { creatorSessionId: 'chat-outro' })
    ],
    activeNonHomeChats: [
      recentNonHome({ sessionId: 'chat-190', chatId: 'chat-190', isActive: true, isRunning: true })
    ],
    recentNonHomeChat: recentNonHome({
      sessionId: 'chat-190',
      chatId: 'chat-190',
      isActive: true,
      isRunning: true
    })
  })
  const unionItems = [
    flowItem({
      number: 190,
      ownerBotId: 'bot-lead',
      assigneeBotName: 'Dev Bot',
      handoffTargetName: 'Dev Bot',
      handoffTargetBotId: 'bot-dev',
      linkedDispatches: ['ctx_190'],
      usage: {
        delegatedSessions: [
          {
            sessionId: 'chat-190',
            chatId: 'chat-190',
            messageId: 'msg_190',
            workerDispatchIds: ['ctx_190']
          }
        ]
      }
    }),
    flowItem({ number: 200, ownerBotId: 'bot-dev', ownerBotName: 'Dev Bot' }),
    flowItem({ number: 201, ownerBotId: 'bot-lead', assigneeBotName: 'Dev Bot' }),
    flowItem({ number: 202, ownerBotId: 'bot-lead', handoffTargetBotId: 'bot-dev' }),
    flowItem({
      number: 203,
      ownerBotId: 'bot-lead',
      usage: {
        delegatedSessions: [{ sessionId: 'chat-190', messageId: 'msg_203' }]
      }
    }),
    flowItem({
      number: 204,
      ownerBotId: 'bot-lead',
      linkedDispatches: ['ctx_204']
    }),
    flowItem({ number: 205, ownerBotId: 'bot-dev', ownerBotName: 'Dev Bot', status: 'done' }),
    flowItem({
      number: 206,
      ownerBotId: 'bot-dev',
      ownerBotName: 'Dev Bot',
      status: 'cancelled' as unknown as TaskFlowItem['status']
    })
  ]
  const unionSnap = makeSnapshot([lead, devUnion], unionItems)
  assert.equal(countUniqueActiveItemsForBot(devUnion, unionItems, unionSnap), 6)

  const idleDev = botNode({
    id: 'bot-dev',
    name: 'Dev Bot',
    folder: 'dev-bot',
    recentNonHomeChat: recentNonHome({
      sessionId: 'chat-antigo',
      chatId: 'chat-antigo',
      isActive: false,
      isRunning: false
    })
  })
  const inactiveDelegated = flowItem({
    number: 207,
    ownerBotId: 'bot-lead',
    usage: {
      delegatedSessions: [{ sessionId: 'chat-antigo', messageId: 'msg_207' }]
    }
  })
  const inactiveSnap = makeSnapshot([lead, idleDev], [inactiveDelegated])
  assert.equal(countUniqueActiveItemsForBot(idleDev, [inactiveDelegated], inactiveSnap), 0)

  const ownerBot = botNode({ id: 'bot-lead', name: 'Team lead', folder: 'team-lead' })
  const ownerItems = [
    flowItem({ number: 300, ownerBotId: 'bot-lead' }),
    flowItem({ number: 301, ownerBotId: 'bot-lead', status: 'planned' }),
    flowItem({ number: 302, ownerBotId: 'bot-lead', status: 'done' }),
    flowItem({
      number: 303,
      ownerBotId: 'bot-lead',
      status: 'cancelled' as unknown as TaskFlowItem['status']
    }),
    flowItem({ number: 304, ownerBotId: 'bot-dev' }),
    flowItem({ number: 305, ownerBotId: 'bot-lead', assigneeBotName: 'Dev Bot' })
  ]
  const ownerSnap = makeSnapshot([ownerBot, dev], ownerItems)
  const expectedOpenOwn = ownerItems.filter(
    (item) =>
      item.ownerBotId === 'bot-lead' &&
      String(item.status) !== 'done' &&
      String(item.status) !== 'cancelled'
  ).length
  assert.equal(expectedOpenOwn, 3)
  assert.equal(countUniqueActiveItemsForBot(ownerBot, ownerItems, ownerSnap), expectedOpenOwn)
  assert.equal(countUniqueActiveItemsForBot(dev, [], ownerSnap), 0)
})

test('Item #191: partitionChatParentChildren separa concluídos (estado/worker_done) de ativos e nunca esconde erro/permissão', () => {
  const workerUuid = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
  const prompt = `──── From: STRUCTWORKER_${workerUuid} (structworker_${workerUuid}) (worker_done) ──── Subject: Retorno`
  const session = workerExecution('session:bot-dev:chat-parent', {
    kind: 'session',
    chatId: 'chat-parent',
    title: 'Chat pai',
    prompt,
    fullPrompt: prompt
  })
  const doneSucceeded = workerExecution('ctx_done_state', {
    state: 'succeeded',
    rawState: 'succeeded'
  })
  const doneByReturn = workerExecution('ctx_done_return', {
    chatId: 'chat-parent',
    handle: `structworker_${workerUuid}`,
    terminal: `structworker_${workerUuid}`,
    state: 'working',
    rawState: 'working'
  })
  const working = workerExecution('ctx_working', { state: 'working', rawState: 'working' })
  const waiting = workerExecution('ctx_waiting', { state: 'waiting', rawState: 'waiting' })
  const failed = workerExecution('ctx_failed', { state: 'failed', rawState: 'failed' })
  const permission = workerExecution('ctx_permission', {
    state: 'working',
    rawState: 'working',
    permissionBlocked: true
  })
  const interrupted = workerExecution('ctx_interrupted', {
    state: 'working',
    rawState: 'working',
    interrupted: true
  })
  const related = [
    session,
    doneSucceeded,
    doneByReturn,
    working,
    waiting,
    failed,
    permission,
    interrupted
  ]
  const partition = partitionChatParentChildren(
    [doneSucceeded, doneByReturn, working, waiting, failed, permission, interrupted],
    related
  )
  assert.deepEqual(
    partition.done.map((worker) => worker.dispatchId),
    ['ctx_done_state', 'ctx_done_return']
  )
  assert.deepEqual(
    partition.active.map((worker) => worker.dispatchId),
    ['ctx_working', 'ctx_waiting', 'ctx_failed', 'ctx_permission', 'ctx_interrupted']
  )

  const allDone = partitionChatParentChildren([doneSucceeded, doneByReturn], related)
  assert.equal(allDone.active.length, 0)
  assert.equal(allDone.done.length, 2)

  const noneDone = partitionChatParentChildren([working, waiting, failed, permission, interrupted], related)
  assert.equal(noneDone.done.length, 0)
  assert.equal(noneDone.active.length, 5)
})

test('Item #191: deriveBotActiveDelegations expõe delegationCount e pillDelegationCountText (1 → null, 2+ → N deleg.)', () => {
  const lead = botNode({ id: 'bot-lead', name: 'Team lead', folder: 'team-lead' })
  const dev = botNode({
    id: 'bot-dev',
    name: 'Dev Bot',
    folder: 'dev-bot',
    activeWorkers: [
      workerExecution('ctx_188', { itemNumber: 188, title: 'Trabalho 188' }),
      workerExecution('ctx_189', { itemNumber: 189, title: 'Trabalho 189' })
    ]
  })
  const item188 = flowItem({
    number: 188,
    ownerBotId: 'bot-lead',
    assigneeBotName: 'Dev Bot',
    linkedDispatches: ['ctx_188'],
    title: 'Item 188'
  })
  const item189 = flowItem({
    number: 189,
    ownerBotId: 'bot-lead',
    assigneeBotName: 'Dev Bot',
    linkedDispatches: ['ctx_189'],
    title: 'Item 189'
  })

  const devSingle = botNode({
    id: 'bot-dev',
    name: 'Dev Bot',
    folder: 'dev-bot',
    activeWorkers: [workerExecution('ctx_188', { itemNumber: 188, title: 'Trabalho 188' })]
  })
  const single = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: makeSnapshot([lead, devSingle], [item188]),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(single.entries.length, 1)
  assert.equal(single.delegationCount, 1)
  assert.equal(single.pillDelegationCountText, null)
  assert.equal(single.pillAriaLabel, 'Delegação ativa: Dev Bot (⚡ 1 worker)')

  const sameTarget = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: makeSnapshot([lead, dev], [item188, item189]),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(sameTarget.entries.length, 2)
  assert.equal(sameTarget.targets.length, 1)
  assert.equal(sameTarget.delegationCount, 2)
  assert.equal(sameTarget.pillDelegationCountText, '2 deleg.')
  assert.ok(sameTarget.pillAriaLabel.includes('2 deleg.'))

  const sameTargetEn = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: makeSnapshot([lead, dev], [item188, item189]),
    nowMs: NOW,
    locale: 'en'
  })
  assert.equal(sameTargetEn.delegationCount, 2)
  assert.equal(sameTargetEn.pillDelegationCountText, '2 deleg.')
  assert.ok(sameTargetEn.pillAriaLabel.includes('2 deleg.'))

  const devQa = botNode({
    id: 'bot-qa',
    name: 'QA Bot',
    folder: 'qa-bot',
    activeWorkers: [workerExecution('ctx_189_qa', { parentBotId: 'bot-qa', parentBotName: 'QA Bot', itemNumber: 189 })]
  })
  const devQaItem189 = flowItem({
    number: 189,
    ownerBotId: 'bot-lead',
    assigneeBotName: 'QA Bot',
    linkedDispatches: ['ctx_189_qa'],
    title: 'Item 189 QA'
  })
  const multiTarget = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: makeSnapshot([lead, dev, devQa], [item188, devQaItem189]),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(multiTarget.targets.length, 2)
  assert.equal(multiTarget.entries.length, 2)
  assert.equal(multiTarget.delegationCount, 2)
  assert.equal(multiTarget.pillDelegationCountText, '2 deleg.')

  const empty = deriveBotActiveDelegations({
    senderBot: lead,
    snapshot: makeSnapshot([lead, dev], []),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(empty.delegationCount, 0)
  assert.equal(empty.pillDelegationCountText, null)
})

test('Item #191: isEmptyToolInputValue, worker-tool-log e formatWorkerCurrentTool nunca devolvem {} / [] / null como target', () => {
  for (const empty of [
    null,
    undefined,
    '',
    '   ',
    '{}',
    '{ }',
    '  { }  ',
    '[]',
    '[ ]',
    '""',
    "''",
    'null',
    'undefined',
    {},
    []
  ]) {
    assert.equal(isEmptyToolInputValue(empty), true, `esperava vazio: ${JSON.stringify(empty)}`)
  }
  for (const real of ['src/a.ts', '{"path":"a.ts"}', 'npm test', 0, false, ['a'], { path: 'a.ts' }]) {
    assert.equal(isEmptyToolInputValue(real), false, `esperava real: ${JSON.stringify(real)}`)
  }

  assert.equal(truncateToolTarget('{}'), '')
  assert.equal(truncateToolTarget('{ }'), '')
  assert.equal(truncateToolTarget('[]'), '')
  assert.equal(truncateToolTarget('null'), '')
  assert.equal(truncateToolTarget('undefined'), '')
  assert.equal(truncateToolTarget('src/a.ts'), 'src/a.ts')
  assert.equal(truncateToolTarget('{"path":"a.ts"}'), '{"path":"a.ts"}')

  assert.equal(extractOpencodeToolTarget({ filePath: '{}' }), '')
  assert.equal(extractOpencodeToolTarget({ command: 'null' }), '')
  assert.equal(extractOpencodeToolTarget({}), '')
  assert.equal(
    extractOpencodeToolTarget({ filePath: '{}', path: 'src/a.ts' }),
    'src/a.ts'
  )
  assert.equal(extractOpencodeToolTarget({ path: '{"path":"a.ts"}' }), '{"path":"a.ts"}')
  assert.equal(extractAntigravityToolTarget({ Path: '"{}"' }), '')
  assert.equal(extractAntigravityToolTarget({ Path: '"[ ]"' }), '')
  assert.equal(extractAntigravityToolTarget({ CommandLine: '"npm run test"' }), 'npm run test')

  assert.equal(formatWorkerCurrentTool('edit', '{}'), 'Edit')
  assert.equal(formatWorkerCurrentTool('edit', '{ }'), 'Edit')
  assert.equal(formatWorkerCurrentTool('edit', '[]'), 'Edit')
  assert.equal(formatWorkerCurrentTool('edit', 'null'), 'Edit')
  assert.equal(formatWorkerCurrentTool('edit', 'undefined'), 'Edit')
  assert.equal(formatWorkerCurrentTool('edit', ''), 'Edit')
  assert.equal(formatWorkerCurrentTool('edit', null), 'Edit')
  assert.equal(formatWorkerCurrentTool('edit', 'src/a.ts'), 'Edit · src/a.ts')
  assert.equal(
    formatWorkerCurrentTool('edit', '{"path":"a.ts"}'),
    'Edit · {"path":"a.ts"}'
  )
  assert.equal(formatWorkerCurrentTool('bash', '{}'), 'Terminal')
  assert.equal(formatWorkerCurrentTool('edit', '{}')?.includes('· {}'), false)
})

test('Item #191: novas strings i18n PT-BR/EN', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  assert.equal(pt.botCardDelegationCountShort(2), '2 deleg.')
  assert.equal(en.botCardDelegationCountShort(3), '3 deleg.')
  assert.equal(pt.chatParentCollapseToggleTitle(true), 'Recolher árvore do handoff')
  assert.equal(pt.chatParentCollapseToggleTitle(false), 'Expandir árvore do handoff')
  assert.equal(en.chatParentCollapseToggleTitle(true), 'Collapse handoff tree')
  assert.equal(en.chatParentCollapseToggleTitle(false), 'Expand handoff tree')
  assert.equal(pt.chatParentWorkersShort(2), '⚡ 2w')
  assert.equal(en.chatParentWorkersShort(2), '⚡ 2w')
  assert.equal(pt.chatParentDoneWavesSummary(1), '1 onda concluída')
  assert.equal(pt.chatParentDoneWavesSummary(1, '#188'), '1 onda concluída (#188)')
  assert.equal(pt.chatParentDoneWavesSummary(3), '3 ondas concluídas')
  assert.equal(en.chatParentDoneWavesSummary(1), '1 completed wave')
  assert.equal(en.chatParentDoneWavesSummary(1, '#188'), '1 completed wave (#188)')
  assert.equal(en.chatParentDoneWavesSummary(2), '2 completed waves')
  assert.equal(pt.chatParentDoneWavesShow, 'Ver')
  assert.equal(en.chatParentDoneWavesShow, 'Show')
  assert.equal(pt.chatParentDoneWavesHide(1), 'Ocultar onda concluída')
  assert.equal(pt.chatParentDoneWavesHide(2), 'Ocultar 2 ondas concluídas')
  assert.equal(en.chatParentDoneWavesHide(1), 'Hide completed wave')
  assert.equal(en.chatParentDoneWavesHide(2), 'Hide 2 completed waves')
  assert.equal(pt.chatParentDoneWavesCollapse, 'Recolher')
  assert.equal(en.chatParentDoneWavesCollapse, 'Collapse')
})
