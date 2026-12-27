import { assert, test } from 'orca/testing'
import {
  deriveBotCardActivity,
  deriveBotCardHomeCollapse,
  deriveBotCardRecentCollapse,
  hasLocalBotCardActivity,
  sanitizeBotCardInlineText
} from './bot-card-activity'
import { translateUiTextToEnglish } from './i18n'
import { toJsonSnapshot } from './json-snapshot'
import { buildSnapshot } from './graph-builder'
import { buildContextRingModel } from './usage-rounds'
import type {
  BotNode,
  LocalUsageSnapshot,
  RecentNonHomeChat,
  TokenRoundSeries,
  WorkerExecution
} from '../types'

const NOW = 1_800_000_000_000

const HOUR = 3_600_000

function cleanHomeRounds(): TokenRoundSeries {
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

function bot(overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-1',
    folder: 'atlas',
    name: 'Atlas',
    roleLabel: 'Coordenação',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · deepseek',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#475569',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function worker(dispatchId: string, overrides: Partial<WorkerExecution> = {}): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    parentBotId: 'bot-1',
    parentBotName: 'Atlas',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek',
    host: 'Local',
    workspaceLabel: 'feat/item160',
    state: 'working',
    startedAtMs: NOW - 60_000,
    ...overrides
  }
}

function runningWorker(
  dispatchId: string,
  overrides: Partial<WorkerExecution> = {}
): WorkerExecution {
  return worker(dispatchId, { kind: 'worker', state: 'working', rawState: 'working', ...overrides })
}

function homeSession(overrides: Partial<WorkerExecution> = {}): WorkerExecution {
  return worker('session:bot-1:home', {
    taskId: '',
    kind: 'session',
    homeChat: true,
    chatId: 'chat-home',
    title: 'Home',
    startedAtMs: NOW - 60_000,
    ...overrides
  })
}

function childChatSession(
  chatId: string,
  overrides: Partial<WorkerExecution> = {}
): WorkerExecution {
  return worker(`session:bot-1:${chatId}`, {
    taskId: '',
    kind: 'session',
    chatId,
    title: 'Nova sessão',
    startedAtMs: NOW - 120_000,
    ...overrides
  })
}

function recentChat(overrides: Partial<RecentNonHomeChat> = {}): RecentNonHomeChat {
  return {
    sessionId: 'chat-new',
    chatId: 'chat-new',
    title: 'Nova sessão',
    roundsCount: 2,
    isActive: true,
    isRunning: true,
    status: 'active',
    activityAtMs: NOW - 120_000,
    lastActivityAtMs: NOW - 120_000,
    ...overrides
  }
}

test('integração graph-builder: creatorSessionId real vincula worker ao chat filho exibido no card', () => {
  const botId = 'bot-atlas'
  const botName = 'Atlas'
  const homeChatId = '11111111-1111-4111-8111-111111111111'
  const childChatId = '22222222-2222-4222-8222-222222222222'
  const usage: LocalUsageSnapshot = {
    sessionModels: {},
    chatTokens: {},
    chatRounds: {},
    dispatches: {
      ctx_child: {
        dispatchId: 'ctx_child',
        taskId: 'task-child',
        creatorSessionId: childChatId,
        dispatchedAtMs: NOW - 102_000
      }
    },
    itemsByUid: {},
    itemsByKey: {}
  }
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      {
        folder: 'atlas',
        id: botId,
        name: botName,
        agent: 'opencode',
        rawAgent: 'opencode',
        avatarRaw: null,
        avatarColor: null,
        generatedOverMascot: null,
        avatarRevision: null,
        avatarPngPath: null,
        avatarMtimeMs: null,
        avatarSize: null,
        avatar: { kind: 'fallback', src: null }
      }
    ],
    botMeta: [{ id: botId, name: botName, agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [
      {
        dispatchId: 'ctx_child',
        taskId: 'task-child',
        state: 'ready',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-child',
        host: 'local',
        startedAt: NOW - 102_000
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-home',
        bot: botName,
        botHome: true,
        hostId: 'local',
        status: 'idle',
        agents: []
      },
      {
        worktreeId: 'wt-child',
        bot: botName,
        hostId: 'local',
        status: 'working',
        branch: 'feat/chat-filho',
        lastActivityAt: NOW - 120_000,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: childChatId,
            address: `orca_session_id:${childChatId}`,
            taskTitle: 'Ajustar card do bot',
            startedAt: NOW - 102_000
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      [botId]: [
        { id: homeChatId, title: 'Home', home: true, lastActivityAt: NOW - 15 * HOUR },
        {
          id: childChatId,
          title: 'Nova sessão',
          home: false,
          lastActivityAt: NOW - 120_000
        }
      ]
    },
    localUsage: usage
  })
  const botNode = snap.bots.find((entry) => entry.id === botId)
  assert.ok(botNode)
  const rawWorker = botNode.activeWorkers.find((entry) => entry.dispatchId === 'ctx_child')
  assert.ok(rawWorker)
  assert.equal(rawWorker?.creatorSessionId, childChatId)
  assert.equal(botNode.recentNonHomeChat?.sessionId, childChatId)
  const clear = toJsonSnapshot(snap)
  assert.equal(
    clear.bots
      .find((entry) => entry.id === botId)
      ?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_child')?.creatorSessionId,
    childChatId
  )
  const derived = deriveBotCardActivity({ bot: botNode, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(botNode.liveState, 'working')
  assert.equal(derived.priorityTone, 'worker')
  assert.equal(derived.homeActive, false)
  assert.equal(derived.nonHomeChatActive, false)
  assert.deepEqual(derived.headerPills, [
    { tone: 'worker', kind: 'worker', count: 1, text: '⚡ 1 worker ativo' }
  ])
  assert.equal(derived.activeWorkers[0]?.linkedToDisplayedChat, true)
  assert.equal(derived.activeWorkers[0]?.description, 'Ajustar card do bot')
  assert.equal(derived.activeWorkers[0]?.elapsedLabel, '1m42s')
  assert.equal(derived.activeWorkers[0]?.contextPct, null)
})

test('integração graph-builder: sessão --chat new viva sem worker gera prioridade chat azul', () => {
  const botId = 'bot-atlas'
  const botName = 'Atlas'
  const homeChatId = '11111111-1111-4111-8111-111111111111'
  const childChatId = '22222222-2222-4222-8222-222222222222'
  const usage: LocalUsageSnapshot = {
    sessionModels: {},
    chatTokens: {},
    chatRounds: {},
    dispatches: {},
    itemsByUid: {},
    itemsByKey: {}
  }
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      {
        folder: 'atlas',
        id: botId,
        name: botName,
        agent: 'opencode',
        rawAgent: 'opencode',
        avatarRaw: null,
        avatarColor: null,
        generatedOverMascot: null,
        avatarRevision: null,
        avatarPngPath: null,
        avatarMtimeMs: null,
        avatarSize: null,
        avatar: { kind: 'fallback', src: null }
      }
    ],
    botMeta: [{ id: botId, name: botName, agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home',
        bot: botName,
        botHome: true,
        hostId: 'local',
        status: 'idle',
        agents: []
      },
      {
        worktreeId: 'wt-child',
        bot: botName,
        hostId: 'local',
        status: 'working',
        branch: 'feat/chat-filho',
        lastActivityAt: NOW - 120_000,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: childChatId,
            address: `orca_session_id:${childChatId}`,
            stateStartedAt: NOW - 120_000,
            startedAt: NOW - 120_000
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      [botId]: [
        { id: homeChatId, title: 'Home', home: true, lastActivityAt: NOW - 15 * HOUR },
        {
          id: childChatId,
          title: 'Nova sessão',
          home: false,
          lastActivityAt: NOW - 120_000
        }
      ]
    },
    localUsage: usage
  })
  const botNode = snap.bots.find((entry) => entry.id === botId)
  assert.ok(botNode)
  assert.equal(botNode.recentNonHomeChat?.sessionId, childChatId)
  assert.equal(botNode.recentNonHomeChat?.isRunning, true)
  const derived = deriveBotCardActivity({ bot: botNode, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(botNode.liveState, 'working')
  assert.equal(derived.priorityTone, 'chat')
  assert.equal(derived.homeActive, false)
  assert.equal(derived.nonHomeChatActive, true)
  assert.deepEqual(derived.headerPills, [
    { tone: 'chat', kind: 'chat', text: '● Novo chat ativo' }
  ])
  assert.deepEqual(derived.activeWorkers, [])
  assert.equal(derived.idleHeaderText, null)
  assert.equal(derived.activeChat?.chatId, childChatId)
  assert.equal(derived.activeChat?.title, 'Nova sessão')
  assert.equal(derived.activeChatStatusLabel, '● ativo · 2m')
})

test('Melhoria 1 — Recente recolhido: chat inativo + Tarefas 100% concluídas (PT/EN) e tarefas pendentes na superfície', () => {
  const activeBot = bot({
    recentNonHomeChat: recentChat({
      title: 'Atlas: Ajustar card',
      isRunning: true,
      isActive: true,
      status: 'active',
      lastActivityAtMs: NOW - 120_000,
      activityAtMs: NOW - 120_000
    })
  })
  const activeActivity = deriveBotCardActivity({ bot: activeBot, nowMs: NOW, locale: 'pt-BR' })
  const nothingCollapsed = deriveBotCardRecentCollapse({
    bot: activeBot,
    activity: activeActivity,
    taskChecklist: { done: 2, total: 7, currentTitle: 'Etapa 3' },
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(nothingCollapsed.hasCollapsedRecent, false)
  assert.equal(nothingCollapsed.collapseInactiveChat, false)
  assert.equal(nothingCollapsed.collapseCompletedTasks, false)
  assert.equal(nothingCollapsed.completedTasksCountText, null)
  assert.equal(nothingCollapsed.summaryText, null)

  const inactiveBot = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      title: 'Home',
      isHome: true,
      lastActivityAtMs: NOW - 15 * HOUR
    },
    chatLastActivityAtMs: NOW - 15 * HOUR,
    recentNonHomeChat: recentChat({
      title: 'Atlas: 💬 Investigar PR 67413 com detalhe muito longo para truncar com segurança',
      isRunning: false,
      isActive: false,
      status: 'recent',
      lastActivityAtMs: NOW - 16 * HOUR,
      activityAtMs: NOW - 16 * HOUR
    })
  })
  const inactiveActivity = deriveBotCardActivity({ bot: inactiveBot, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(inactiveActivity.nonHomeChatActive, false)
  const bothPt = deriveBotCardRecentCollapse({
    bot: inactiveBot,
    activity: inactiveActivity,
    taskChecklist: { done: 5, total: 5 },
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(bothPt.hasCollapsedRecent, true)
  assert.equal(bothPt.collapseInactiveChat, true)
  assert.equal(bothPt.collapseCompletedTasks, true)
  assert.equal(bothPt.completedTasksCountText, '5/5')
  assert.equal(bothPt.chatAgeText, 'Há 16h')
  assert.ok(bothPt.chatTitle)
  assert.match(bothPt.chatTitle ?? '', /^Investigar PR 67413/)
  assert.equal(bothPt.chatTitle?.includes('Atlas:'), false)
  assert.equal(bothPt.chatTitle?.includes('💬'), false)
  assert.equal(bothPt.chatTitle?.endsWith('…'), true)
  assert.equal(bothPt.summaryText, `Recente: ${bothPt.chatTitle} · Há 16h · 5/5`)
  assert.equal(/·\s*·/.test(bothPt.summaryText ?? ''), false)
  assert.equal(/home limpa|clean home|bot-clean-home/i.test(JSON.stringify(bothPt)), false)
  assert.deepEqual(toJsonSnapshot(bothPt), bothPt)

  const bothEn = deriveBotCardRecentCollapse({
    bot: inactiveBot,
    activity: inactiveActivity,
    taskChecklist: { done: 5, total: 5 },
    nowMs: NOW,
    locale: 'en'
  })
  assert.equal(bothEn.chatAgeText, '16h ago')
  assert.equal(bothEn.summaryText, `Recent: ${bothEn.chatTitle} · 16h ago · 5/5`)
  assert.equal(translateUiTextToEnglish(bothPt.summaryText ?? ''), bothEn.summaryText)

  const onlyChatNoTasks = deriveBotCardRecentCollapse({
    bot: inactiveBot,
    activity: inactiveActivity,
    taskChecklist: null,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(onlyChatNoTasks.collapseInactiveChat, true)
  assert.equal(onlyChatNoTasks.collapseCompletedTasks, false)
  assert.equal(onlyChatNoTasks.completedTasksCountText, null)
  assert.equal(onlyChatNoTasks.summaryText, `Recente: ${onlyChatNoTasks.chatTitle} · Há 16h`)

  const onlyChatPending = deriveBotCardRecentCollapse({
    bot: inactiveBot,
    activity: inactiveActivity,
    taskChecklist: { done: 2, total: 7 },
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(onlyChatPending.collapseInactiveChat, true)
  assert.equal(onlyChatPending.collapseCompletedTasks, false)
  assert.equal(onlyChatPending.summaryText, `Recente: ${onlyChatPending.chatTitle} · Há 16h`)
  assert.equal(onlyChatPending.summaryText?.includes('Tarefas'), false)

  const noTimestampBot = bot({
    recentNonHomeChat: recentChat({
      title: 'Atlas: Sem horário',
      isRunning: false,
      isActive: false,
      status: 'recent',
      lastActivityAtMs: undefined,
      activityAtMs: undefined
    })
  })
  const noTimestampActivity = deriveBotCardActivity({ bot: noTimestampBot, nowMs: NOW, locale: 'pt-BR' })
  const noTimestamp = deriveBotCardRecentCollapse({
    bot: noTimestampBot,
    activity: noTimestampActivity,
    taskChecklist: { done: 5, total: 5 },
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(noTimestamp.chatAgeText, null)
  assert.equal(noTimestamp.summaryText, 'Recente: Sem horário · 5/5')

  const tasksOnlyBot = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      title: 'Home',
      isHome: true,
      lastActivityAtMs: NOW - 5 * HOUR
    },
    homeTasks: { done: 5, total: 5 }
  })
  const tasksOnlyActivity = deriveBotCardActivity({ bot: tasksOnlyBot, nowMs: NOW, locale: 'pt-BR' })
  const tasksOnlyPt = deriveBotCardRecentCollapse({
    bot: tasksOnlyBot,
    activity: tasksOnlyActivity,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(tasksOnlyPt.collapseInactiveChat, false)
  assert.equal(tasksOnlyPt.collapseCompletedTasks, true)
  assert.equal(tasksOnlyPt.chatTitle, null)
  assert.equal(tasksOnlyPt.chatAgeText, null)
  assert.equal(tasksOnlyPt.summaryText, 'Recente: Tarefas 5/5')
  assert.equal(
    deriveBotCardRecentCollapse({
      bot: tasksOnlyBot,
      activity: tasksOnlyActivity,
      nowMs: NOW,
      locale: 'en'
    }).summaryText,
    'Recent: Tasks 5/5'
  )

  const linkedWorkerBot = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      title: 'Home',
      isHome: true,
      lastActivityAtMs: NOW - 15 * HOUR
    },
    chatLastActivityAtMs: NOW - 15 * HOUR,
    recentNonHomeChat: recentChat({
      chatId: 'chat-worker',
      sessionId: 'chat-worker',
      title: 'Atlas: Chat com worker vinculado',
      isRunning: false,
      isActive: false,
      status: 'recent',
      lastActivityAtMs: NOW - 2 * HOUR,
      activityAtMs: NOW - 2 * HOUR
    }),
    activeWorkers: [
      runningWorker('ctx_recent_linked', {
        startedAtMs: NOW - 60_000,
        creatorSessionId: 'chat-worker'
      })
    ]
  })
  const linkedActivity = deriveBotCardActivity({ bot: linkedWorkerBot, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(linkedActivity.nonHomeChatActive, false)
  assert.equal(linkedActivity.activeWorkers[0]?.linkedToDisplayedChat, true)
  const linkedCollapse = deriveBotCardRecentCollapse({
    bot: linkedWorkerBot,
    activity: linkedActivity,
    taskChecklist: { done: 5, total: 5 },
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(linkedCollapse.collapseInactiveChat, false)
  assert.equal(linkedCollapse.collapseCompletedTasks, true)
  assert.equal(linkedCollapse.summaryText, 'Recente: Tarefas 5/5')
})

test('Melhoria 3 / Item 187 — Home ociosa recolhida em 1 linha em todos os bots inativos, cache miss suprimido e resumo sem Home limpa', () => {
  const homeIdleWorker = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      title: 'Home',
      isHome: true,
      lastActivityAtMs: NOW - 15 * HOUR
    },
    chatLastActivityAtMs: NOW - 15 * HOUR,
    chatRounds: {
      rounds: [
        {
          atMs: NOW - 30_000,
          input: 1_000,
          cacheRead: 50_000,
          cacheWrite: 0,
          context: 53_200,
          output: 500
        }
      ],
      total: 13,
      medianContext: 50_000,
      peakContext: 60_000,
      peakRound: 10,
      lastContext: 53_200,
      missCount: 2
    },
    modelContextLimit: 1_050_000,
    activeWorkers: [runningWorker('ctx_home_collapse', { startedAtMs: NOW - 102_000 })]
  })
  const workerActivity = deriveBotCardActivity({ bot: homeIdleWorker, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(workerActivity.homeActive, false)
  assert.equal(workerActivity.priorityTone, 'worker')
  const ring = buildContextRingModel(homeIdleWorker.chatRounds, 1_050_000)
  const pt = deriveBotCardHomeCollapse({
    bot: homeIdleWorker,
    activity: workerActivity,
    contextRing: ring,
    locale: 'pt-BR'
  })
  assert.equal(pt.shouldCollapseHome, true)
  assert.equal(pt.suppressHeaderCacheMiss, true)
  assert.equal(pt.collapsedSummaryText, 'Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas')
  assert.equal(/home limpa|clean home|bot-clean-home/i.test(JSON.stringify(pt)), false)
  assert.deepEqual(toJsonSnapshot(pt), pt)

  const en = deriveBotCardHomeCollapse({
    bot: homeIdleWorker,
    activity: workerActivity,
    contextRing: ring,
    locale: 'en'
  })
  assert.equal(en.collapsedSummaryText, 'Home (idle) · 5.1% · 53.2k / 1.05M · 13 rounds')
  assert.equal(
    translateUiTextToEnglish(pt.collapsedSummaryText ?? ''),
    'Home (idle) · 5,1% · 53,2k / 1,05M · 13 rounds'
  )

  const withoutRing = deriveBotCardHomeCollapse({
    bot: homeIdleWorker,
    activity: workerActivity,
    locale: 'pt-BR'
  })
  assert.equal(withoutRing.collapsedSummaryText, pt.collapsedSummaryText)

  const homeIdleChat = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      title: 'Home',
      isHome: true,
      lastActivityAtMs: NOW - 15 * HOUR
    },
    chatLastActivityAtMs: NOW - 15 * HOUR,
    chatRounds: {
      rounds: [
        {
          atMs: NOW - 30_000,
          input: 1_000,
          cacheRead: 50_000,
          cacheWrite: 0,
          context: 53_200,
          output: 500
        }
      ],
      total: 1,
      medianContext: 53_200,
      peakContext: 53_200,
      peakRound: 1,
      lastContext: 53_200,
      missCount: 0
    },
    recentNonHomeChat: recentChat({
      title: 'Atlas: Chat paralelo',
      isRunning: true,
      isActive: true,
      status: 'active',
      activityAtMs: NOW - 120_000,
      lastActivityAtMs: NOW - 120_000
    })
  })
  const chatActivity = deriveBotCardActivity({ bot: homeIdleChat, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(chatActivity.homeActive, false)
  assert.equal(chatActivity.priorityTone, 'chat')
  const chatPt = deriveBotCardHomeCollapse({
    bot: homeIdleChat,
    activity: chatActivity,
    contextRing: { percentText: '5,1%', summaryText: '53,2k / 1,05M' },
    locale: 'pt-BR'
  })
  assert.equal(chatPt.shouldCollapseHome, true)
  assert.equal(chatPt.suppressHeaderCacheMiss, true)
  assert.equal(chatPt.collapsedSummaryText, 'Home (ociosa) · 5,1% · 53,2k / 1,05M · 1 rodada')
  assert.equal(
    deriveBotCardHomeCollapse({
      bot: homeIdleChat,
      activity: chatActivity,
      contextRing: { percentText: '5,1%', summaryText: '53,2k / 1,05M' },
      locale: 'en'
    }).collapsedSummaryText,
    'Home (idle) · 5.1% · 53.2k / 1.05M · 1 round'
  )

  const homeActiveAndWorker = bot({
    activeWorkers: [
      homeSession({ startedAtMs: NOW - 30_000 }),
      runningWorker('ctx_parallel', { startedAtMs: NOW - 102_000 })
    ],
    chatRounds: homeIdleWorker.chatRounds
  })
  const activeActivity = deriveBotCardActivity({ bot: homeActiveAndWorker, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(activeActivity.homeActive, true)
  const activeCollapse = deriveBotCardHomeCollapse({
    bot: homeActiveAndWorker,
    activity: activeActivity,
    contextRing: ring,
    locale: 'pt-BR'
  })
  assert.equal(activeCollapse.shouldCollapseHome, false)
  assert.equal(activeCollapse.suppressHeaderCacheMiss, false)
  assert.equal(activeCollapse.collapsedSummaryText, null)

  const idleBot = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      title: 'Home',
      isHome: true,
      lastActivityAtMs: NOW - 5 * HOUR
    },
    chatRounds: cleanHomeRounds()
  })
  const idleActivity = deriveBotCardActivity({ bot: idleBot, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(idleActivity.priorityTone, 'idle')
  const idleRing = buildContextRingModel(idleBot.chatRounds, 1_000_000)
  const idleCollapse = deriveBotCardHomeCollapse({
    bot: idleBot,
    activity: idleActivity,
    contextRing: idleRing,
    locale: 'pt-BR'
  })
  assert.equal(idleCollapse.shouldCollapseHome, true)
  assert.equal(idleCollapse.suppressHeaderCacheMiss, true)
  assert.equal(idleCollapse.collapsedSummaryText, 'Home (ociosa) · 0% · 0 / 1M')
  assert.equal(
    deriveBotCardHomeCollapse({
      bot: idleBot,
      activity: idleActivity,
      contextRing: idleRing,
      locale: 'en'
    }).collapsedSummaryText,
    'Home (idle) · 0% · 0 / 1M'
  )

  const idleWithRounds = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      title: 'Home',
      isHome: true,
      lastActivityAtMs: NOW - 15 * HOUR
    },
    chatLastActivityAtMs: NOW - 15 * HOUR,
    chatRounds: homeIdleWorker.chatRounds,
    modelContextLimit: 1_050_000
  })
  const idleRoundsActivity = deriveBotCardActivity({
    bot: idleWithRounds,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(idleRoundsActivity.priorityTone, 'idle')
  assert.equal(idleRoundsActivity.homeActive, false)
  const idleRoundsCollapse = deriveBotCardHomeCollapse({
    bot: idleWithRounds,
    activity: idleRoundsActivity,
    contextRing: ring,
    locale: 'pt-BR'
  })
  assert.equal(idleRoundsCollapse.shouldCollapseHome, true)
  assert.equal(idleRoundsCollapse.suppressHeaderCacheMiss, true)
  assert.equal(
    idleRoundsCollapse.collapsedSummaryText,
    'Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
  )
  assert.equal(
    deriveBotCardHomeCollapse({
      bot: idleWithRounds,
      activity: idleRoundsActivity,
      contextRing: ring,
      locale: 'en'
    }).collapsedSummaryText,
    'Home (idle) · 5.1% · 53.2k / 1.05M · 13 rounds'
  )

  const cleanHomeWorker = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      title: 'Home',
      isHome: true,
      lastActivityAtMs: NOW - 15 * HOUR
    },
    chatLastActivityAtMs: NOW - 15 * HOUR,
    chatRounds: cleanHomeRounds(),
    modelContextLimit: 1_050_000,
    activeWorkers: [runningWorker('ctx_zero_home', { startedAtMs: NOW - 60_000 })]
  })
  const zeroActivity = deriveBotCardActivity({ bot: cleanHomeWorker, nowMs: NOW, locale: 'pt-BR' })
  const zeroRing = buildContextRingModel(cleanHomeWorker.chatRounds, 1_050_000)
  const zeroPt = deriveBotCardHomeCollapse({
    bot: cleanHomeWorker,
    activity: zeroActivity,
    contextRing: zeroRing,
    locale: 'pt-BR'
  })
  assert.equal(zeroPt.shouldCollapseHome, true)
  assert.equal(zeroPt.collapsedSummaryText, 'Home (ociosa) · 0% · 0 / 1,05M')
  assert.equal(zeroPt.collapsedSummaryText?.includes('rodada'), false)
  assert.equal(/home limpa|clean home|bot-clean-home/i.test(JSON.stringify(zeroPt)), false)
  assert.equal(
    deriveBotCardHomeCollapse({
      bot: cleanHomeWorker,
      activity: zeroActivity,
      contextRing: zeroRing,
      locale: 'en'
    }).collapsedSummaryText,
    'Home (idle) · 0% · 0 / 1.05M'
  )
  assert.equal(
    deriveBotCardHomeCollapse({
      bot: cleanHomeWorker,
      activity: zeroActivity,
      contextRing: { percentText: '—', summaryText: '—' },
      locale: 'pt-BR'
    }).collapsedSummaryText,
    'Home (ociosa)'
  )
})

test('Item 162: truncamento limpo do Pedido em bot-card e detecção de atividade local', () => {
  assert.equal(hasLocalBotCardActivity({ priorityTone: 'idle' }), false)
  assert.equal(hasLocalBotCardActivity({ priorityTone: 'home' }), true)
  assert.equal(hasLocalBotCardActivity({ priorityTone: 'chat' }), true)
  assert.equal(hasLocalBotCardActivity({ priorityTone: 'worker' }), true)

  const short = sanitizeBotCardInlineText('Ajustar o card do bot', 120)
  assert.equal(short, 'Ajustar o card do bot')
  assert.equal(short.includes('…'), false)

  const long =
    'Revisar o pedido do card com reticências limpas sem cortar palavra ao meio no meio do texto exibido'
  const cut = sanitizeBotCardInlineText(long, 42)
  assert.equal(cut.endsWith('…'), true)
  assert.equal(Array.from(cut).length <= 42, true)
  assert.equal(cut.includes('  '), false)
  assert.equal(long.startsWith(cut.slice(0, -1)), true)
})

test('homeActive determinístico: liveState working sozinho nunca ativa a Home; graph-builder anexa sessão real quando a Home roda', () => {
  const legacy = deriveBotCardActivity({
    bot: bot({ liveState: 'working' }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(legacy.homeActive, false)
  assert.equal(legacy.priorityTone, 'idle')
  assert.equal(legacy.idleHeaderText, 'Home (inativa)')

  const onlyWorker = deriveBotCardActivity({
    bot: bot({ liveState: 'working', activeWorkers: [runningWorker('ctx_only_worker')] }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(onlyWorker.homeActive, false)
  assert.equal(onlyWorker.priorityTone, 'worker')

  const onlyChat = deriveBotCardActivity({
    bot: bot({ liveState: 'working', recentNonHomeChat: recentChat() }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(onlyChat.homeActive, false)
  assert.equal(onlyChat.priorityTone, 'chat')

  const homeSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      {
        folder: 'team-lead',
        id: 'bot-lead',
        name: 'Team lead-3D',
        agent: 'opencode',
        rawAgent: 'opencode',
        avatarRaw: null,
        avatarColor: null,
        generatedOverMascot: null,
        avatarRevision: null,
        avatarPngPath: null,
        avatarMtimeMs: null,
        avatarSize: null,
        avatar: { kind: 'fallback', src: null }
      }
    ],
    botMeta: [{ id: 'bot-lead', name: 'Team lead-3D', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home',
        bot: 'Team lead-3D',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-lead': [{ id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 1_000 }]
    }
  })
  const homeBot = homeSnap.bots[0]
  assert.ok(homeBot)
  assert.equal(homeBot.liveState, 'working')
  assert.ok(homeBot.activeWorkers.some((worker) => worker.kind === 'session' && worker.homeChat === true))
  const homeDerived = deriveBotCardActivity({ bot: homeBot, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(homeDerived.homeActive, true)
  assert.equal(homeDerived.priorityTone, 'home')
  assert.deepEqual(homeDerived.headerPills, [
    { tone: 'home', kind: 'home', text: '● Home ativa' }
  ])
})

test('Item 175: handoff ativo vira header roxo, chat direto fica azul e worker ativo prevalece verde', () => {
  const sender = bot({ id: 'bot-lead', name: 'Team lead', folder: 'team-lead' })
  const handoffBot = bot({
    id: 'bot-target',
    name: 'Alvo',
    recentNonHomeChat: recentChat({
      chatId: 'chat-handoff',
      title: 'Team lead: Revisar entrega do item 175',
      isRunning: true
    }),
    lastActivityAtMs: NOW - 5_000
  })
  const handoffPt = deriveBotCardActivity({
    bot: handoffBot,
    bots: [handoffBot, sender],
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(handoffPt.priorityTone, 'handoff')
  assert.equal(handoffPt.activeChatKind, 'handoff')
  assert.deepEqual(handoffPt.headerPills, [
    { tone: 'handoff', kind: 'handoff', text: '● Handoff ativo' }
  ])
  const handoffEn = deriveBotCardActivity({
    bot: handoffBot,
    bots: [handoffBot, sender],
    nowMs: NOW,
    locale: 'en'
  })
  assert.deepEqual(handoffEn.headerPills, [
    { tone: 'handoff', kind: 'handoff', text: '● Active handoff' }
  ])

  const sessionHandoffBot = bot({
    id: 'bot-target',
    name: 'Alvo',
    recentNonHomeChat: recentChat({
      chatId: 'chat-session-handoff',
      title: 'Validar contrato da API v2',
      isRunning: true
    }),
    activeWorkers: [
      childChatSession('chat-session-handoff', {
        parentBotId: 'bot-target',
        parentBotName: 'Alvo',
        title: 'Team lead: Validar contrato da API v2',
        fullTitle: 'Team lead: Validar contrato da API v2',
        state: 'working',
        rawState: 'working'
      })
    ],
    lastActivityAtMs: NOW - 5_000
  })
  const sessionHandoff = deriveBotCardActivity({
    bot: sessionHandoffBot,
    bots: [sessionHandoffBot, sender],
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(sessionHandoff.priorityTone, 'handoff')
  assert.deepEqual(sessionHandoff.headerPills, [
    { tone: 'handoff', kind: 'handoff', text: '● Handoff ativo' }
  ])

  const directBot = bot({
    id: 'bot-target',
    name: 'Alvo',
    recentNonHomeChat: recentChat({
      chatId: 'chat-direct',
      title: 'Nova tarefa direta',
      isRunning: true
    }),
    lastActivityAtMs: NOW - 5_000
  })
  const direct = deriveBotCardActivity({
    bot: directBot,
    bots: [directBot, sender],
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(direct.priorityTone, 'chat')
  assert.equal(direct.activeChatKind, 'chat')
  assert.deepEqual(direct.headerPills, [
    { tone: 'chat', kind: 'chat', text: '● Novo chat ativo' }
  ])

  const workerPrevailsBot = bot({
    ...handoffBot,
    activeWorkers: [
      runningWorker('ctx_handoff_worker', {
        parentBotId: 'bot-target',
        parentBotName: 'Alvo'
      })
    ]
  })
  const workerPrevails = deriveBotCardActivity({
    bot: workerPrevailsBot,
    bots: [workerPrevailsBot, sender],
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(workerPrevails.priorityTone, 'worker')
  assert.deepEqual(
    workerPrevails.headerPills.map((pill) => pill.kind),
    ['worker']
  )
  assert.equal(workerPrevails.headerPills[0]?.text, '⚡ 1 worker ativo')

  const oldHandoffDirectSession = bot({
    id: 'bot-target',
    name: 'Alvo',
    recentNonHomeChat: recentChat({
      chatId: 'chat-old-handoff',
      title: 'Team lead: Handoff encerrado',
      isRunning: false
    }),
    activeWorkers: [
      childChatSession('chat-direct-live', {
        parentBotId: 'bot-target',
        parentBotName: 'Alvo',
        title: 'Revisar algo direto',
        fullTitle: 'Revisar algo direto',
        state: 'working',
        rawState: 'working'
      })
    ],
    lastActivityAtMs: NOW - 5_000
  })
  const oldHandoffDirect = deriveBotCardActivity({
    bot: oldHandoffDirectSession,
    bots: [oldHandoffDirectSession, sender],
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(oldHandoffDirect.priorityTone, 'chat')
  assert.equal(oldHandoffDirect.activeChatKind, 'chat')
})
