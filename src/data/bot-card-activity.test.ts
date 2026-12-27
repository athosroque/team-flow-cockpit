// Item 160: modelo de atividade por canal do card de bot (Home vs. --chat new vs. worker).
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import {
  deriveBotCardActivity,
  deriveBotCardHomeCollapse,
  deriveBotCardRecentCollapse,
  formatHomeDonutScopeText,
  hasLocalBotCardActivity,
  sanitizeBotCardInlineText
} from './bot-card-activity'
import { getPanelStrings, translateUiTextToEnglish } from './i18n'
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

function roundsWithContext(lastContext: number, total = 3): TokenRoundSeries {
  return {
    rounds: [
      {
        atMs: NOW - 30_000,
        input: 1_000,
        cacheRead: 24_000,
        cacheWrite: 0,
        context: lastContext,
        output: 500
      }
    ],
    total,
    medianContext: lastContext,
    peakContext: lastContext,
    peakRound: total,
    lastContext,
    missCount: 0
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

test('cenário 1 — ocioso: Home com timestamp, sem timestamp e sem vazamento de atividade de outro chat/worker', () => {
  const idleWithHome = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      title: 'Home',
      isHome: true,
      lastActivityAtMs: NOW - 15 * HOUR
    },
    chatLastActivityAtMs: NOW - 15 * HOUR,
    chatScopeLabel: 'Home',
    chatRounds: cleanHomeRounds(),
    lastActivityAtMs: NOW - 1_000,
    latestChat: { sessionId: 'chat-new', isHome: false, lastActivityAtMs: NOW - 1_000 }
  })
  const pt = deriveBotCardActivity({ bot: idleWithHome, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(pt.priorityTone, 'idle')
  assert.equal(pt.homeActive, false)
  assert.equal(pt.nonHomeChatActive, false)
  assert.deepEqual(pt.activeWorkers, [])
  assert.deepEqual(pt.headerPills, [])
  assert.equal(pt.homeLastActivityAtMs, NOW - 15 * HOUR)
  assert.equal(pt.idleHeaderText, 'Home · há 15h (inativa)')
  assert.equal(pt.activeChat, null)
  assert.equal(pt.activeChatStatusLabel, null)
  assert.deepEqual(toJsonSnapshot(pt), pt)
  assert.equal(/home limpa|clean home|bot-clean-home/i.test(JSON.stringify(pt)), false)

  const en = deriveBotCardActivity({ bot: idleWithHome, nowMs: NOW, locale: 'en' })
  assert.equal(en.idleHeaderText, 'Home · 15h ago (idle)')

  const withoutTimestamp = bot({
    lastActivityAtMs: NOW - 1_000,
    latestChat: {
      sessionId: 'chat-new',
      title: 'Outro chat',
      isHome: false,
      lastActivityAtMs: NOW - 1_000
    }
  })
  const noTimestampPt = deriveBotCardActivity({
    bot: withoutTimestamp,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(noTimestampPt.idleHeaderText, 'Home (inativa)')
  assert.equal(noTimestampPt.homeLastActivityAtMs, null)
  assert.equal(/·\s*\(/.test(noTimestampPt.idleHeaderText ?? ''), false)
  assert.equal(
    deriveBotCardActivity({ bot: withoutTimestamp, nowMs: NOW, locale: 'en' }).idleHeaderText,
    'Home (idle)'
  )

  const onlyScope = bot({
    chatScopeLabel: 'Home',
    chatLastActivityAtMs: NOW - 15 * HOUR
  })
  assert.equal(
    deriveBotCardActivity({ bot: onlyScope, nowMs: NOW, locale: 'pt-BR' }).idleHeaderText,
    'Home · há 15h (inativa)'
  )
  const onlyTimestamp = bot({ chatLastActivityAtMs: NOW - 15 * HOUR })
  assert.equal(
    deriveBotCardActivity({ bot: onlyTimestamp, nowMs: NOW, locale: 'pt-BR' }).idleHeaderText,
    'Home · há 15h (inativa)'
  )
  const nonHomeScope = bot({
    telemetryChat: { sessionId: 'chat-new', title: 'Nova sessão', isHome: false, lastActivityAtMs: NOW - 15 * HOUR },
    chatScopeLabel: 'Nova sessão',
    chatLastActivityAtMs: NOW - 15 * HOUR
  })
  assert.equal(
    deriveBotCardActivity({ bot: nonHomeScope, nowMs: NOW, locale: 'pt-BR' }).idleHeaderText,
    'Home (inativa)'
  )
})

test('cenário 2 — apenas Home ativa: prioridade home, pílula verde, sem worker', () => {
  const homeOnly = bot({ activeWorkers: [homeSession()] })
  const pt = deriveBotCardActivity({ bot: homeOnly, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(pt.priorityTone, 'home')
  assert.equal(pt.homeActive, true)
  assert.equal(pt.nonHomeChatActive, false)
  assert.deepEqual(pt.headerPills, [{ tone: 'home', kind: 'home', text: '● Home ativa' }])
  assert.equal(pt.idleHeaderText, null)
  assert.deepEqual(pt.activeWorkers, [])
  assert.equal(pt.activeChat, null)
  assert.equal(pt.activeChatStatusLabel, null)

  const en = deriveBotCardActivity({ bot: homeOnly, nowMs: NOW, locale: 'en' })
  assert.equal(en.priorityTone, 'home')
  assert.deepEqual(en.headerPills, [{ tone: 'home', kind: 'home', text: '● Home active' }])

  const viaWorkersInput = deriveBotCardActivity({
    bot: bot(),
    workers: [homeSession()],
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(viaWorkersInput.homeActive, true)
  assert.equal(viaWorkersInput.priorityTone, 'home')

  const blockedHome = deriveBotCardActivity({
    bot: bot({
      activeWorkers: [
        homeSession({ state: 'waiting', permissionBlocked: true, rawState: 'working' })
      ]
    }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(blockedHome.homeActive, false)
  assert.equal(blockedHome.priorityTone, 'idle')
  assert.deepEqual(blockedHome.headerPills, [])
})

test('cenário 3 — novo chat ativo sem worker: prioridade chat azul, rótulo ● ativo e precisão limpa', () => {
  const withSession = bot({
    activeWorkers: [childChatSession('chat-new', { startedAtMs: NOW - 120_000 })],
    recentNonHomeChat: recentChat()
  })
  const pt = deriveBotCardActivity({ bot: withSession, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(pt.priorityTone, 'chat')
  assert.equal(pt.homeActive, false)
  assert.equal(pt.nonHomeChatActive, true)
  assert.deepEqual(pt.headerPills, [{ tone: 'chat', kind: 'chat', text: '● Novo chat ativo' }])
  assert.deepEqual(pt.activeWorkers, [])
  assert.equal(pt.idleHeaderText, null)
  assert.equal(pt.activeChat?.chatId, 'chat-new')
  assert.equal(pt.activeChat?.sessionId, 'chat-new')
  assert.equal(pt.activeChat?.title, 'Nova sessão')
  assert.equal(pt.activeChat?.activityAtMs, NOW - 120_000)
  assert.equal(pt.activeChat?.startedAtMs, NOW - 120_000)
  assert.equal(pt.activeChat?.elapsedLabel, '2m')
  assert.equal(pt.activeChat?.statusLabel, '● ativo · 2m')
  assert.equal(pt.activeChatStatusLabel, '● ativo · 2m')

  const en = deriveBotCardActivity({ bot: withSession, nowMs: NOW, locale: 'en' })
  assert.deepEqual(en.headerPills, [{ tone: 'chat', kind: 'chat', text: '● Active chat' }])
  assert.equal(en.activeChatStatusLabel, '● active · 2m')

  const sessionOnly = bot({
    activeWorkers: [childChatSession('chat-new', { startedAtMs: NOW - 120_000 })]
  })
  const sessionOnlyResult = deriveBotCardActivity({
    bot: sessionOnly,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(sessionOnlyResult.priorityTone, 'chat')
  assert.equal(sessionOnlyResult.nonHomeChatActive, true)
  assert.equal(sessionOnlyResult.activeChat?.chatId, 'chat-new')
  assert.equal(sessionOnlyResult.activeChatStatusLabel, '● ativo · 2m')

  const recentOnly = bot({
    recentNonHomeChat: recentChat({
      lastActivityAtMs: NOW - 120_000,
      activityAtMs: NOW - 120_000
    })
  })
  const recentOnlyResult = deriveBotCardActivity({
    bot: recentOnly,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(recentOnlyResult.priorityTone, 'chat')
  assert.equal(recentOnlyResult.activeChatStatusLabel, '● ativo · 2m')

  for (const [ageMs, expected] of [
    [30_000, '< 1m'],
    [59 * 60_000 + 59_000, '59m'],
    [65 * 60_000, '1h 5m'],
    [120 * 60_000, '2h']
  ] as const) {
    const aged = bot({
      recentNonHomeChat: recentChat({
        isRunning: true,
        lastActivityAtMs: NOW - ageMs,
        activityAtMs: NOW - ageMs
      })
    })
    const agedResult = deriveBotCardActivity({ bot: aged, nowMs: NOW, locale: 'pt-BR' })
    assert.equal(
      agedResult.activeChatStatusLabel,
      `● ativo · ${expected}`,
      `idade ${ageMs}ms`
    )
  }

  const noTimestamp = bot({
    recentNonHomeChat: recentChat({
      isRunning: true,
      lastActivityAtMs: undefined,
      activityAtMs: undefined
    })
  })
  const noTimestampResult = deriveBotCardActivity({
    bot: noTimestamp,
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(noTimestampResult.nonHomeChatActive, true)
  assert.equal(noTimestampResult.activeChatStatusLabel, '● ativo')
  assert.equal(noTimestampResult.activeChat?.elapsedLabel, '')
  assert.equal(
    deriveBotCardActivity({ bot: noTimestamp, nowMs: NOW, locale: 'en' }).activeChatStatusLabel,
    '● active'
  )

  const openIdle = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      isHome: true,
      lastActivityAtMs: NOW - 5 * HOUR
    },
    chatLastActivityAtMs: NOW - 5 * HOUR,
    recentNonHomeChat: recentChat({ isRunning: false, isActive: true })
  })
  const openIdleResult = deriveBotCardActivity({ bot: openIdle, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(openIdleResult.priorityTone, 'idle')
  assert.equal(openIdleResult.nonHomeChatActive, false)
  assert.equal(openIdleResult.activeChat, null)
  assert.equal(openIdleResult.activeChatStatusLabel, null)
  assert.deepEqual(openIdleResult.headerPills, [])
  assert.equal(openIdleResult.idleHeaderText, 'Home · há 5h (inativa)')
})

test('cenário 4 — worker rodando com Home 0% (inativa): prioridade worker verde saudável, pílula e resumo do worker', () => {
  const homeAtZero = bot({
    telemetryChat: {
      sessionId: 'chat-home',
      title: 'Home',
      isHome: true,
      lastActivityAtMs: NOW - 15 * HOUR
    },
    chatLastActivityAtMs: NOW - 15 * HOUR,
    chatRounds: cleanHomeRounds(),
    activeWorkers: [
      runningWorker('ctx_1', {
        startedAtMs: NOW - 102_000,
        title: 'Corrigir login do painel',
        workspaceId: 'wt-1',
        modelContextLimit: 1_000_000,
        rounds: roundsWithContext(250_000)
      })
    ]
  })
  const pt = deriveBotCardActivity({ bot: homeAtZero, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(pt.priorityTone, 'worker')
  assert.equal(pt.homeActive, false)
  assert.equal(pt.nonHomeChatActive, false)
  assert.equal(pt.idleHeaderText, null)
  assert.deepEqual(pt.headerPills, [
    { tone: 'worker', kind: 'worker', count: 1, text: '⚡ 1 worker ativo' }
  ])
  assert.equal(/home limpa|clean home|bot-clean-home/i.test(JSON.stringify(pt)), false)
  assert.equal(pt.activeWorkers.length, 1)
  const summary = pt.activeWorkers[0]
  assert.equal(summary?.id, 'ctx_1')
  assert.equal(summary?.dispatchId, 'ctx_1')
  assert.equal(summary?.workspaceId, 'wt-1')
  assert.equal(summary?.description, 'Corrigir login do painel')
  assert.equal(summary?.contextPct, 25)
  assert.equal(summary?.elapsedLabel, '1m42s')
  assert.equal(summary?.statusLabel, '● rodando · 1m42s')
  assert.equal(summary?.linkedToDisplayedChat, false)
  assert.deepEqual(toJsonSnapshot(pt), pt)

  const en = deriveBotCardActivity({ bot: homeAtZero, nowMs: NOW, locale: 'en' })
  assert.deepEqual(en.headerPills, [
    { tone: 'worker', kind: 'worker', count: 1, text: '⚡ 1 active worker' }
  ])
  assert.equal(en.activeWorkers[0]?.statusLabel, '● running · 1m42s')

  const twoWorkers = bot({
    activeWorkers: [
      runningWorker('ctx_1', { startedAtMs: NOW - 102_000, title: 'Corrigir login do painel' }),
      runningWorker('ctx_2', {
        startedAtMs: NOW - 725_000,
        title: 'Revisar PR',
        modelContextLimit: undefined,
        rounds: undefined
      })
    ]
  })
  const ptTwo = deriveBotCardActivity({ bot: twoWorkers, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(ptTwo.priorityTone, 'worker')
  assert.equal(ptTwo.headerPills[0]?.text, '⚡ 2 workers ativos')
  assert.equal(ptTwo.headerPills[0]?.count, 2)
  assert.equal(ptTwo.activeWorkers.length, 2)
  assert.equal(ptTwo.activeWorkers[1]?.description, 'Revisar PR')
  assert.equal(ptTwo.activeWorkers[1]?.elapsedLabel, '12m05s')
  assert.equal(ptTwo.activeWorkers[1]?.statusLabel, '● rodando · 12m05s')
  assert.equal(ptTwo.activeWorkers[1]?.contextPct, null)
  assert.equal(
    deriveBotCardActivity({ bot: twoWorkers, nowMs: NOW, locale: 'en' }).headerPills[0]?.text,
    '⚡ 2 active workers'
  )

  const noStart = deriveBotCardActivity({
    bot: bot({
      activeWorkers: [runningWorker('ctx_nostart', { startedAtMs: 0, title: 'Sem início real' })]
    }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(noStart.activeWorkers[0]?.elapsedLabel, '')
  assert.equal(noStart.activeWorkers[0]?.statusLabel, '● rodando')
  assert.equal(
    deriveBotCardActivity({
      bot: bot({ activeWorkers: [runningWorker('ctx_nostart', { startedAtMs: 0 })] }),
      nowMs: NOW,
      locale: 'en'
    }).activeWorkers[0]?.statusLabel,
    '● running'
  )

  const shortRun = deriveBotCardActivity({
    bot: bot({ activeWorkers: [runningWorker('ctx_short', { startedAtMs: NOW - 45_000 })] }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(shortRun.activeWorkers[0]?.elapsedLabel, '45s')
  assert.equal(shortRun.activeWorkers[0]?.statusLabel, '● rodando · 45s')

  const noisy = deriveBotCardActivity({
    bot: bot({
      activeWorkers: [
        runningWorker('ctx_noisy', {
          title: '  \t💬  Investigar\n  PR   67413  ',
          host: 'Local',
          hostDetail: 'host-remoto-x'
        }),
        runningWorker('ctx_fallback', {
          title: undefined,
          modelLabel: 'OpenCode Go · deepseek',
          host: 'SSH',
          hostDetail: 'host-remoto-x'
        })
      ]
    }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(noisy.activeWorkers[0]?.description, 'Investigar PR 67413')
  assert.equal(noisy.activeWorkers[1]?.description, 'OpenCode Go · deepseek')
  assert.equal(/xeon/i.test(JSON.stringify(noisy)), false)
})

test('cenário 5 — Home ativa + worker e novo chat + worker: verde saudável do worker vence azul/verde e pílulas combinam', () => {
  const homeAndWorker = bot({
    activeWorkers: [
      homeSession(),
      runningWorker('ctx_par', { startedAtMs: NOW - 102_000, creatorSessionId: 'chat-home' })
    ]
  })
  const pt = deriveBotCardActivity({ bot: homeAndWorker, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(pt.priorityTone, 'worker')
  assert.equal(pt.homeActive, true)
  assert.equal(pt.nonHomeChatActive, false)
  assert.deepEqual(
    pt.headerPills.map((pill) => pill.text),
    ['● Home ativa', '⚡ 1 worker ativo']
  )
  assert.deepEqual(
    pt.headerPills.map((pill) => pill.tone),
    ['home', 'worker']
  )
  assert.equal(pt.idleHeaderText, null)
  assert.equal(pt.activeWorkers[0]?.linkedToDisplayedChat, false)
  assert.deepEqual(
    deriveBotCardActivity({ bot: homeAndWorker, nowMs: NOW, locale: 'en' }).headerPills.map(
      (pill) => pill.text
    ),
    ['● Home active', '⚡ 1 active worker']
  )

  const chatAndWorker = bot({
    activeWorkers: [
      childChatSession('chat-new', { startedAtMs: NOW - 120_000 }),
      runningWorker('ctx_linked', {
        startedAtMs: NOW - 102_000,
        title: 'Worker vinculado ao chat',
        creatorSessionId: 'chat-new'
      })
    ],
    recentNonHomeChat: recentChat({
      lastActivityAtMs: NOW - 120_000,
      activityAtMs: NOW - 120_000
    })
  })
  const chatPt = deriveBotCardActivity({ bot: chatAndWorker, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(chatPt.priorityTone, 'worker')
  assert.equal(chatPt.homeActive, false)
  assert.equal(chatPt.nonHomeChatActive, true)
  assert.deepEqual(chatPt.headerPills, [
    { tone: 'worker', kind: 'worker', count: 1, text: '⚡ 1 worker ativo' }
  ])
  assert.equal(chatPt.activeChatStatusLabel, '● ativo · 2m')
  assert.equal(chatPt.activeChat?.statusLabel, '● ativo · 2m')
  assert.equal(chatPt.activeWorkers[0]?.linkedToDisplayedChat, true)
  const chatEn = deriveBotCardActivity({ bot: chatAndWorker, nowMs: NOW, locale: 'en' })
  assert.deepEqual(chatEn.headerPills, [
    { tone: 'worker', kind: 'worker', count: 1, text: '⚡ 1 active worker' }
  ])
  assert.equal(chatEn.activeChatStatusLabel, '● active · 2m')

  const directLink = deriveBotCardActivity({
    bot: bot({
      recentNonHomeChat: recentChat({ isRunning: true, chatId: 'chat-new', sessionId: 'chat-new' }),
      activeWorkers: [
        runningWorker('ctx_direct', { chatId: 'chat-new' }),
        runningWorker('ctx_other', { creatorSessionId: 'chat-other' })
      ]
    }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(
    directLink.activeWorkers.find((entry) => entry.dispatchId === 'ctx_direct')
      ?.linkedToDisplayedChat,
    true
  )
  assert.equal(
    directLink.activeWorkers.find((entry) => entry.dispatchId === 'ctx_other')
      ?.linkedToDisplayedChat,
    false
  )

  const allChannels = bot({
    activeWorkers: [
      homeSession(),
      childChatSession('chat-new'),
      runningWorker('ctx_all', { creatorSessionId: 'chat-new' })
    ],
    recentNonHomeChat: recentChat()
  })
  const allResult = deriveBotCardActivity({ bot: allChannels, nowMs: NOW, locale: 'pt-BR' })
  assert.equal(allResult.priorityTone, 'worker')
  assert.equal(allResult.homeActive, true)
  assert.equal(allResult.nonHomeChatActive, true)
  assert.deepEqual(
    allResult.headerPills.map((pill) => pill.text),
    ['● Home ativa', '⚡ 1 worker ativo']
  )
  assert.equal(allResult.activeChatStatusLabel, '● ativo · 2m')
})

test('edge a — workers concluídos/cancelados/falhos/ociosos nunca entram em activeWorkers nem elevam prioridade', () => {
  const cases: Array<[string, Partial<WorkerExecution>]> = [
    ['succeeded', { state: 'succeeded', rawState: 'succeeded' }],
    ['failed', { state: 'failed', rawState: 'failed' }],
    ['idle', { state: 'waiting', rawState: 'idle' }],
    ['cancelled raw', { state: 'waiting', rawState: 'cancelled' }],
    ['completed raw', { state: 'succeeded', rawState: 'completed' }],
    ['done raw', { state: 'working', rawState: 'done' }],
    ['permission blocked', { state: 'waiting', rawState: 'working', permissionBlocked: true }],
    ['interrupted', { state: 'working', rawState: 'working', interrupted: true }],
    ['waiting', { state: 'waiting', rawState: 'working' }],
    ['working mas raw cancelado', { state: 'working', rawState: 'cancelled' }]
  ]
  for (const [label, overrides] of cases) {
    const result = deriveBotCardActivity({
      bot: bot({
        activeWorkers: [runningWorker('ctx_dead', { startedAtMs: NOW - 60_000, ...overrides })]
      }),
      nowMs: NOW,
      locale: 'pt-BR'
    })
    assert.equal(result.activeWorkers.length, 0, label)
    assert.equal(result.priorityTone, 'idle', label)
    assert.deepEqual(result.headerPills, [], label)
    assert.equal(result.homeActive, false, label)
    assert.equal(result.nonHomeChatActive, false, label)
  }

  const nonRunningChat = deriveBotCardActivity({
    bot: bot({
      activeWorkers: [
        homeSession({ state: 'succeeded', rawState: 'succeeded' }),
        childChatSession('chat-new', { state: 'waiting', rawState: 'idle' })
      ],
      recentNonHomeChat: recentChat({ isRunning: false, isActive: true })
    }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(nonRunningChat.priorityTone, 'idle')
  assert.equal(nonRunningChat.homeActive, false)
  assert.equal(nonRunningChat.nonHomeChatActive, false)
  assert.deepEqual(nonRunningChat.activeWorkers, [])
  assert.deepEqual(nonRunningChat.headerPills, [])
})

test('Item 177: worker com finishedAt/status/usage concluído ou retorno worker_done nunca é ativo; rodando puro continua ativo', () => {
  const terminalCases: Array<[string, Partial<WorkerExecution>]> = [
    ['status completed', { state: 'working', rawState: 'working', status: 'completed' }],
    ['finishedAt numérico', { state: 'working', rawState: 'working', finishedAt: NOW - 10_000 }],
    ['finishedAt ISO', { state: 'working', rawState: 'working', finishedAt: '2026-12-26T12:00:00Z' }],
    [
      'usage dispatchStatus',
      { state: 'working', rawState: 'working', usage: { dispatchStatus: 'completed' } }
    ],
    [
      'usage workerState',
      { state: 'working', rawState: 'working', usage: { workerState: 'succeeded' } }
    ],
    [
      'usage timingStatus/completedAtMs',
      {
        state: 'working',
        rawState: 'working',
        usage: { timingStatus: 'completed', completedAtMs: NOW - 5_000 }
      }
    ]
  ]
  for (const [label, overrides] of terminalCases) {
    const activity = deriveBotCardActivity({
      bot: bot({ activeWorkers: [runningWorker('ctx_term', { startedAtMs: NOW - 60_000, ...overrides })] }),
      nowMs: NOW,
      locale: 'pt-BR'
    })
    assert.equal(activity.activeWorkers.length, 0, label)
    assert.equal(activity.priorityTone, 'idle', label)
    assert.deepEqual(activity.headerPills, [], label)
  }

  const workerUuid = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  const session = childChatSession('chat-parent', {
    state: 'working',
    rawState: 'working',
    prompt: `──── From: STRUCTWORKER_${workerUuid} (structworker_${workerUuid}) (worker_done) ──── Subject: Retorno`,
    fullPrompt: `──── From: STRUCTWORKER_${workerUuid} (structworker_${workerUuid}) (worker_done) ──── Subject: Retorno`
  })
  const doneByReturn = runningWorker('ctx_return_done', {
    chatId: 'chat-parent',
    handle: `structworker_${workerUuid}`,
    terminal: `structworker_${workerUuid}`
  })
  const genuinelyRunning = runningWorker('ctx_return_live', {
    chatId: 'chat-parent',
    startedAtMs: NOW - 12_000
  })
  const mixed = deriveBotCardActivity({
    bot: bot({ activeWorkers: [session, doneByReturn, genuinelyRunning] }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(mixed.activeWorkers.length, 1)
  assert.equal(mixed.activeWorkers[0]?.dispatchId, 'ctx_return_live')
  assert.equal(mixed.priorityTone, 'worker')
  assert.deepEqual(
    mixed.headerPills.map((pill) => pill.text),
    ['⚡ 1 worker ativo']
  )
})

test('edge b — contextPct só sai de rounds reais + teto conhecido; ausência vira null, nunca 0% inventado', () => {
  const cases: Array<[string, Partial<WorkerExecution>]> = [
    ['sem rounds/tokens/teto', {}],
    [
      'somente tokens',
      {
        tokens: {
          input: 10_000,
          output: 1_000,
          cacheRead: 20_000,
          cacheWrite: 0,
          reasoning: 0
        }
      }
    ],
    ['rounds sem teto', { rounds: roundsWithContext(250_000), modelContextLimit: undefined }],
    ['teto zero', { rounds: roundsWithContext(250_000), modelContextLimit: 0 }],
    ['teto inválido', { rounds: roundsWithContext(250_000), modelContextLimit: Number.NaN }],
    [
      'série limpa pós-/clear',
      {
        rounds: cleanHomeRounds(),
        modelContextLimit: 1_000_000
      }
    ],
    [
      'rounds vazios sem lastContext real',
      {
        rounds: {
          rounds: [],
          total: 0,
          medianContext: 0,
          peakContext: 0,
          peakRound: 0,
          lastContext: 0,
          missCount: 0
        },
        modelContextLimit: 1_000_000
      }
    ]
  ]
  for (const [label, overrides] of cases) {
    const result = deriveBotCardActivity({
      bot: bot({
        activeWorkers: [runningWorker('ctx_ctx', { startedAtMs: NOW - 60_000, ...overrides })]
      }),
      nowMs: NOW,
      locale: 'pt-BR'
    })
    assert.equal(result.activeWorkers.length, 1, label)
    assert.equal(result.activeWorkers[0]?.contextPct, null, label)
  }

  const real = deriveBotCardActivity({
    bot: bot({
      activeWorkers: [
        runningWorker('ctx_real', {
          modelContextLimit: 200_000,
          rounds: roundsWithContext(50_000)
        }),
        runningWorker('ctx_nested', {
          rounds: undefined,
          usage: { rounds: roundsWithContext(100_000), modelContextLimit: 1_000_000 }
        }),
        runningWorker('ctx_zero', {
          modelContextLimit: 200_000,
          rounds: roundsWithContext(0, 2)
        })
      ]
    }),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.equal(real.activeWorkers[0]?.contextPct, 25)
  assert.equal(real.activeWorkers[1]?.contextPct, 10)
  assert.equal(real.activeWorkers[2]?.contextPct, 0)
})

test('edge c — formatHomeDonutScopeText usa prefixo único Home · e nunca injeta Home limpa/Clean Home', () => {
  assert.equal(formatHomeDonutScopeText('ctx 0 / 1,05M', 'pt-BR'), 'Home · ctx 0 / 1,05M')
  assert.equal(formatHomeDonutScopeText('ctx 182k / 1,05M', 'en'), 'Home · ctx 182k / 1,05M')
  assert.equal(formatHomeDonutScopeText('Home · ctx 0 / 1,05M', 'pt-BR'), 'Home · ctx 0 / 1,05M')
  assert.equal(
    formatHomeDonutScopeText('Home · Home · ctx 0 / 1,05M', 'en'),
    'Home · ctx 0 / 1,05M'
  )
  assert.equal(
    formatHomeDonutScopeText('  home  ·  ctx 182k / 1,05M  ', 'pt-BR'),
    'Home · ctx 182k / 1,05M'
  )
  assert.equal(formatHomeDonutScopeText('', 'pt-BR'), 'Home')
  assert.equal(formatHomeDonutScopeText(undefined, 'en'), 'Home')
  assert.equal(formatHomeDonutScopeText('Home', 'pt-BR'), 'Home')
  assert.equal(formatHomeDonutScopeText('Home ·', 'pt-BR'), 'Home')
  assert.equal(formatHomeDonutScopeText('ctx 0 /\n1,05M', 'pt-BR'), 'Home · ctx 0 / 1,05M')
  for (const readout of ['ctx 0 / 1,05M', 'ctx 182k / 1,05M', 'Home · ctx 0 / 1,05M']) {
    const value = formatHomeDonutScopeText(readout, 'pt-BR')
    assert.equal(value.includes('Home · Home'), false)
    assert.equal(/home limpa|clean home/i.test(value), false)
    assert.equal(/\n/.test(value), false)
  }
  assert.equal(formatHomeDonutScopeText('Home ·', 'pt-BR'), 'Home')
})

test('edge d — módulo puro não hardcoda hosts/ambientes nem legado de Home limpa', () => {
  const source = readFileSync(new URL('./bot-card-activity.ts', import.meta.url), 'utf8')
  assert.equal(/xeon/i.test(source), false)
  assert.equal(/home\s*limpa|clean\s*home|bot-clean-home/i.test(source), false)
  assert.equal(/\bfrom\s+['"]node:/.test(source), false)
  assert.equal(/\bimport\s+['"]node:/.test(source), false)
  assert.equal(/\btruncatePedidoText\b/.test(source), false, 'import morto truncatePedidoText')
})

test('i18n item 160 — chaves pt-BR/en e tradução de DOM sem regressão de Home limpa', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  assert.equal(pt.botCardHomeActive, '● Home ativa')
  assert.equal(en.botCardHomeActive, '● Home active')
  assert.equal(pt.botCardChatActive, '● Novo chat ativo')
  assert.equal(pt.botCardHandoffActive, '● Handoff ativo')
  assert.equal(en.botCardChatActive, '● Active chat')
  assert.equal(en.botCardHandoffActive, '● Active handoff')
  assert.equal(pt.botCardWorkerTag, '⚡ WORKER')
  assert.equal(en.botCardWorkerTag, '⚡ WORKER')
  assert.equal(pt.botCardWorkerActive(1), '⚡ 1 worker ativo')
  assert.equal(pt.botCardWorkerActive(2), '⚡ 2 workers ativos')
  assert.equal(en.botCardWorkerActive(1), '⚡ 1 active worker')
  assert.equal(en.botCardWorkerActive(2), '⚡ 2 active workers')
  assert.equal(pt.botCardChatStatus('2m'), '● ativo · 2m')
  assert.equal(pt.botCardChatStatus(''), '● ativo')
  assert.equal(en.botCardChatStatus('2m'), '● active · 2m')
  assert.equal(en.botCardChatStatus(''), '● active')
  assert.equal(pt.botCardWorkerStatus('1m42s'), '● rodando · 1m42s')
  assert.equal(pt.botCardWorkerStatus(''), '● rodando')
  assert.equal(en.botCardWorkerStatus('1m42s'), '● running · 1m42s')
  assert.equal(en.botCardWorkerStatus(''), '● running')
  assert.equal(pt.botCardHomeIdleWithAge('15h'), 'Home · há 15h (inativa)')
  assert.equal(en.botCardHomeIdleWithAge('15h'), 'Home · 15h ago (idle)')
  assert.equal(pt.botCardHomeIdleFallback, 'Home (inativa)')
  assert.equal(en.botCardHomeIdleFallback, 'Home (idle)')
  assert.equal(pt.botCardHomeScopePrefix, 'Home')
  assert.equal(en.botCardHomeScopePrefix, 'Home')

  assert.equal(translateUiTextToEnglish('● Home ativa'), '● Home active')
  assert.equal(translateUiTextToEnglish('● Novo chat ativo'), '● Active chat')
  assert.equal(translateUiTextToEnglish('● Handoff ativo'), '● Active handoff')
  assert.equal(translateUiTextToEnglish('⚡ 1 worker ativo'), '⚡ 1 active worker')
  assert.equal(translateUiTextToEnglish('⚡ 2 workers ativos'), '⚡ 2 active workers')
  assert.equal(translateUiTextToEnglish('● ativo · 2m'), '● active · 2m')
  assert.equal(translateUiTextToEnglish('● ativo'), '● active')
  assert.equal(translateUiTextToEnglish('● rodando · 1m42s'), '● running · 1m42s')
  assert.equal(translateUiTextToEnglish('● rodando'), '● running')
  assert.equal(translateUiTextToEnglish('Home · há 15h (inativa)'), 'Home · 15h ago (idle)')
  assert.equal(translateUiTextToEnglish('Home (inativa)'), 'Home (idle)')
  assert.equal(translateUiTextToEnglish('Home limpa'), 'Home limpa')
  assert.equal(translateUiTextToEnglish('Clean Home'), 'Clean Home')

  assert.equal(pt.botCardHomeIdleCollapsed, 'Home (ociosa)')
  assert.equal(en.botCardHomeIdleCollapsed, 'Home (idle)')
  assert.equal(pt.botCardRoundsCount(1), '1 rodada')
  assert.equal(pt.botCardRoundsCount(13), '13 rodadas')
  assert.equal(en.botCardRoundsCount(1), '1 round')
  assert.equal(en.botCardRoundsCount(13), '13 rounds')
  assert.equal(pt.botCardRecentPrefix, 'Recente:')
  assert.equal(en.botCardRecentPrefix, 'Recent:')
  assert.equal(pt.botCardRecentUntitledChat, 'Chat sem título')
  assert.equal(en.botCardRecentUntitledChat, 'Untitled chat')
  assert.equal(pt.botCardTasksCount('5/5'), 'Tarefas 5/5')
  assert.equal(en.botCardTasksCount('5/5'), 'Tasks 5/5')
  assert.equal(pt.botCardAgeNow, 'Agora')
  assert.equal(en.botCardAgeNow, 'Just now')
  assert.equal(pt.botCardAgeAgo('16h'), 'Há 16h')
  assert.equal(en.botCardAgeAgo('16h'), '16h ago')
  assert.equal(pt.botCardDelegationBannerPrefix, 'Em execução via')
  assert.equal(en.botCardDelegationBannerPrefix, 'Running via')
  assert.equal(pt.botCardDelegationWorkerPill(1), '⚡ 1 worker')
  assert.equal(pt.botCardDelegationWorkerPill(3), '⚡ 3 workers')
  assert.equal(en.botCardDelegationWorkerPill(1), '⚡ 1 worker')
  assert.equal(en.botCardDelegationWorkerPill(3), '⚡ 3 workers')
  assert.equal(pt.botCardDelegationChatPill, '💬 chat ativo')
  assert.equal(en.botCardDelegationChatPill, '💬 active chat')
  assert.equal(pt.botCardDelegationPillAria('Alvo (⚡ 1 worker)'), 'Delegação ativa: Alvo (⚡ 1 worker)')
  assert.equal(en.botCardDelegationPillAria('Alvo (⚡ 1 worker)'), 'Active delegation: Alvo (⚡ 1 worker)')
  assert.equal(pt.botCardDelegationPillMultiple(1), '1 bot')
  assert.equal(pt.botCardDelegationPillMultiple(2), '2 bots')
  assert.equal(en.botCardDelegationPillMultiple(3), '3 bots')
  assert.equal(pt.botCardDelegationPillWorkerShort(2), '⚡ 2w')
  assert.equal(en.botCardDelegationPillWorkerShort(2), '⚡ 2w')
  assert.equal(pt.botCardDelegationPillChatShort, '💬')
  assert.equal(en.botCardDelegationPillChatShort, '💬')
  assert.equal(translateUiTextToEnglish('Delegação ativa: Alvo'), 'Active delegation: Alvo')
  assert.equal(translateUiTextToEnglish('Recente: Tarefas 5/5'), 'Recent: Tasks 5/5')
  assert.equal(
    translateUiTextToEnglish('Recente: Ajustar card · Há 16h · 5/5'),
    'Recent: Ajustar card · 16h ago · 5/5'
  )
  assert.equal(translateUiTextToEnglish('Em execução via'), 'Running via')
  assert.equal(translateUiTextToEnglish('⚡ 1 worker'), '⚡ 1 worker')
  assert.equal(translateUiTextToEnglish('⚡ 3 workers'), '⚡ 3 workers')
  assert.equal(translateUiTextToEnglish('💬 chat ativo'), '💬 active chat')
  assert.equal(
    translateUiTextToEnglish('Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'),
    'Home (idle) · 5,1% · 53,2k / 1,05M · 13 rounds'
  )
  assert.equal(translateUiTextToEnglish('1 rodada'), '1 round')
  assert.equal(translateUiTextToEnglish('13 rodadas'), '13 rounds')
})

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
