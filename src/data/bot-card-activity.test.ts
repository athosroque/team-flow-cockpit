// Item 160: modelo de atividade por canal do card de bot (Home vs. --chat new vs. worker).
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import {
  deriveBotCardActivity,
  formatHomeDonutScopeText
} from './bot-card-activity'
import { getPanelStrings, translateUiTextToEnglish } from './i18n'
import { toJsonSnapshot } from './json-snapshot'
import { buildSnapshot } from './graph-builder'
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
  assert.deepEqual(en.headerPills, [{ tone: 'chat', kind: 'chat', text: '● Task chat active' }])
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

test('cenário 4 — worker rodando com Home 0% (inativa): prioridade worker âmbar, pílula e resumo do worker', () => {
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

test('cenário 5 — Home ativa + worker e novo chat + worker: âmbar vence azul/verde e pílulas combinam', () => {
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
})

test('i18n item 160 — chaves pt-BR/en e tradução de DOM sem regressão de Home limpa', () => {
  const pt = getPanelStrings('pt-BR')
  const en = getPanelStrings('en')
  assert.equal(pt.botCardHomeActive, '● Home ativa')
  assert.equal(en.botCardHomeActive, '● Home active')
  assert.equal(pt.botCardChatActive, '● Novo chat ativo')
  assert.equal(en.botCardChatActive, '● Task chat active')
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
  assert.equal(translateUiTextToEnglish('● Novo chat ativo'), '● Task chat active')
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
