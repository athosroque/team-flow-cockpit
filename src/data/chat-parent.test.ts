import { assert, test } from 'orca/testing'
import {
  buildChatHierarchy,
  chatParentActivityAtMs,
  chatParentContextLabel,
  chatParentKindFor,
  chatParentMetaForRecent,
  chatParentMetaForWorker,
  chatParentTagText,
  chatParentTimeLabel,
  normalizeChatParentKey,
  sessionChatIdOf
} from './chat-parent'
import type { RecentNonHomeChat, WorkerExecution } from '../types'

function worker(dispatchId: string, overrides: Partial<WorkerExecution> = {}): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    parentBotId: 'bot-orca-dev',
    parentBotName: 'Orca-Dev',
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
    startedAtMs: 1000,
    ...overrides
  }
}

function session(dispatchId: string, chatId: string, overrides: Partial<WorkerExecution> = {}): WorkerExecution {
  return worker(dispatchId, {
    dispatchId,
    kind: 'session',
    chatId,
    ...overrides
  })
}

function recent(overrides: Partial<RecentNonHomeChat> = {}): RecentNonHomeChat {
  return {
    sessionId: 'chat-handoff-170',
    chatId: 'chat-handoff-170',
    title: 'Team lead: Revisar item 169',
    roundsCount: 7,
    contextPct: 5,
    isActive: true,
    isRunning: true,
    status: 'active',
    ...overrides
  }
}

test('Item 170: hierarquia correlaciona chat-pai real a múltiplos workers filhos e preserva órfãos', () => {
  const childA = worker('ctx_h1', { creatorSessionId: 'chat-handoff-170' })
  const childB = worker('ctx_h2', { chatId: 'orca_session_id:CHAT-HANDOFF-170' })
  const orphan = worker('ctx_home_only')
  const wrongBot = worker('ctx_other', { creatorSessionId: 'chat-de-outro-bot' })
  const hierarchy = buildChatHierarchy({
    botId: 'bot-orca-dev',
    sessions: [],
    workers: [childA, orphan, childB, wrongBot],
    recent: recent()
  })
  assert.equal(hierarchy.recentDisplayed, true)
  assert.equal(hierarchy.groups.length, 1)
  assert.deepEqual(
    hierarchy.groups[0].children.map((entry) => entry.dispatchId),
    ['ctx_h1', 'ctx_h2']
  )
  assert.deepEqual(
    hierarchy.orphanWorkers.map((entry) => entry.dispatchId),
    ['ctx_home_only', 'ctx_other']
  )
  assert.equal(
    hierarchy.groups[0].children.some((entry) => entry.dispatchId === 'ctx_home_only'),
    false
  )
})

test('Item 170: sessão viva representa o mesmo chat recente sem duplicar pai e recebe os filhos', () => {
  const chat = session('session:bot-orca-dev:chat-handoff-170', 'chat-handoff-170')
  const child = worker('ctx_h1', { creatorSessionId: 'chat-handoff-170' })
  const hierarchy = buildChatHierarchy({
    botId: 'bot-orca-dev',
    sessions: [chat],
    workers: [child],
    recent: recent()
  })
  assert.equal(hierarchy.recentDisplayed, false)
  assert.equal(hierarchy.recentGroup, null)
  assert.equal(hierarchy.groups.length, 1)
  assert.equal(hierarchy.groups[0].parent.source, 'session')
  assert.deepEqual(hierarchy.groups[0].children.map((entry) => entry.dispatchId), ['ctx_h1'])
  assert.equal(hierarchy.orphanWorkers.length, 0)
})

test('Item 170: chat sem filhos e workers sem pai não inventam vínculos', () => {
  const orphan = worker('ctx_orphan_home')
  const noChildren = buildChatHierarchy({
    botId: 'bot-orca-dev',
    sessions: [],
    workers: [orphan],
    recent: recent({ chatId: 'chat-sem-filhos', sessionId: 'chat-sem-filhos' })
  })
  assert.equal(noChildren.groups.length, 1)
  assert.equal(noChildren.groups[0].children.length, 0)
  assert.deepEqual(noChildren.orphanWorkers.map((entry) => entry.dispatchId), ['ctx_orphan_home'])
})

test('Item 170: ids normalizados e sessão extrai chatId do dispatch', () => {
  assert.equal(normalizeChatParentKey('orca_session_id:ABC-123'), 'abc-123')
  assert.equal(normalizeChatParentKey('  Chat-A  '), 'chat-a')
  assert.equal(normalizeChatParentKey(null), '')
  assert.equal(sessionChatIdOf('session:bot-x:chat-1', '', 'bot-x'), 'chat-1')
  assert.equal(sessionChatIdOf('session:bot-x:home', '', 'bot-x'), '')
  assert.equal(sessionChatIdOf('ctx_x', 'chat-direct', 'bot-x'), 'chat-direct')
})

test('Item 170: tipo semântico handoff vs chat vem do remetente real ou do título', () => {
  const matched = { matched: true, subject: 'Revisar', sentByLabel: 'Passado por Team lead' }
  const unmatched = { matched: false, subject: 'Nova tarefa', sentByLabel: '' }
  assert.equal(chatParentKindFor(matched, 'Team lead: Revisar'), 'handoff')
  assert.equal(chatParentKindFor(unmatched, 'Handoff do item 170'), 'handoff')
  assert.equal(chatParentKindFor(unmatched, 'Nova tarefa direta'), 'chat')
  assert.equal(chatParentKindFor(null, ''), 'chat')
})

test('Item 170: tag compacta PT-BR/EN com remetente explícito e fallback Handoff', () => {
  assert.equal(chatParentTagText('handoff', 'Team lead', 'pt-BR'), 'Handoff · Team lead')
  assert.equal(chatParentTagText('handoff', '', 'pt-BR'), 'Handoff')
  assert.equal(chatParentTagText('handoff', null, 'en'), 'Handoff')
  assert.equal(chatParentTagText('handoff', 'Team lead', 'en'), 'Handoff · Team lead')
  assert.equal(chatParentTagText('chat', 'Qualquer', 'pt-BR'), 'Chat')
  assert.equal(chatParentTagText('chat', '', 'en'), 'Chat')
})

test('Item 170: pílula ctx X% · Nr sempre rotulada e degrada sem NaN/undefined/número solto', () => {
  assert.equal(chatParentContextLabel({ contextPct: 5, rounds: 7 }), 'ctx 5% · 7r')
  assert.equal(chatParentContextLabel({ contextPct: 12.6, rounds: 3 }), 'ctx 13% · 3r')
  assert.equal(chatParentContextLabel({ contextPct: 5 }), 'ctx 5%')
  assert.equal(chatParentContextLabel({ contextPct: 5, rounds: 0 }), 'ctx 5%')
  assert.equal(chatParentContextLabel({ contextTokens: 32_000, rounds: 2 }), 'ctx 32,0k · 2r')
  assert.equal(chatParentContextLabel({ rounds: 4 }), 'ctx — · 4r')
  assert.equal(chatParentContextLabel({}), '')
  assert.equal(chatParentContextLabel({ contextPct: Number.NaN, rounds: Number.NaN }), '')
  assert.equal(chatParentContextLabel({ contextPct: -1, rounds: -2 }), '')
})

test('Item 170: metadados de chat recente e de sessão derivam da fonte real', () => {
  const meta = chatParentMetaForRecent(recent({ contextPct: 9, contextTokens: 90_000, roundsCount: 4 }))
  assert.equal(chatParentContextLabel(meta), 'ctx 9% · 4r')
  assert.equal(chatParentContextLabel(chatParentMetaForRecent(undefined)), '')
  const sessionWorker = worker('ctx_s', {
    rounds: {
      rounds: [
        { atMs: 1000, input: 10, cacheRead: 0, cacheWrite: 0, context: 70_000, output: 5 },
        { atMs: 2000, input: 10, cacheRead: 0, cacheWrite: 0, context: 80_000, output: 5 }
      ],
      total: 2,
      medianContext: 75_000,
      peakContext: 80_000,
      peakRound: 2,
      lastContext: 80_000,
      missCount: 0
    },
    modelContextLimit: 1_000_000
  })
  assert.equal(chatParentContextLabel(chatParentMetaForWorker(sessionWorker)), 'ctx 8% · 2r')
  assert.equal(chatParentContextLabel(chatParentMetaForWorker(worker('ctx_empty'))), '')
  assert.equal(chatParentActivityAtMs(undefined, recent({ activityAtMs: 1234 })), 1234)
})

test('Item 170: tempo discreto · agora / · há Nm em PT-BR e EN sem ○ solto', () => {
  const now = 1_800_000_000_000
  assert.equal(chatParentTimeLabel({ atMs: now - 10_000, nowMs: now, locale: 'pt-BR' }), '· agora')
  assert.equal(chatParentTimeLabel({ atMs: now - 5 * 60_000, nowMs: now, locale: 'pt-BR' }), '· há 5m')
  assert.equal(chatParentTimeLabel({ atMs: now - 5 * 60_000, nowMs: now, locale: 'en' }), '· 5m ago')
  assert.equal(chatParentTimeLabel({ atMs: now - 2 * 3_600_000, nowMs: now, locale: 'pt-BR' }), '· há 2h')
  assert.equal(chatParentTimeLabel({ atMs: now - 2 * 86_400_000, nowMs: now, locale: 'en' }), '· 2d ago')
  assert.equal(chatParentTimeLabel({ atMs: null, nowMs: now, locale: 'pt-BR' }), '· sem atividade')
  assert.equal(chatParentTimeLabel({ atMs: null, nowMs: now, locale: 'en' }), '· no activity')
  assert.equal(
    chatParentTimeLabel({ atMs: null, nowMs: now, locale: 'pt-BR', activeNow: true }),
    '· agora'
  )
  for (const label of [
    chatParentTimeLabel({ atMs: now - 5 * 60_000, nowMs: now, locale: 'pt-BR' }),
    chatParentTimeLabel({ atMs: null, nowMs: now, locale: 'pt-BR' })
  ]) {
    assert.equal(label.includes('○'), false)
  }
})
