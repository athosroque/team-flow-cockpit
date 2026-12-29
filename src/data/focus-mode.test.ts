import { assert, test } from 'orca/testing'
import type {
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenUsageSummary,
  WorkerExecution
} from '../types'
import {
  classifyBotForFocusMode,
  formatFocusRestDrawerSummary,
  formatFocusSectionSummary,
  isHiddenByFocusMode,
  partitionBotsForFocusMode,
  resolveFocusPendingSummary
} from './focus-mode'

const NOW = Date.UTC(2026, 11, 29, 12, 0, 0)
const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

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

function makeBot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#1f6feb',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local',
    ...overrides
  }
}

function makeWorker(
  overrides: Partial<WorkerExecution> & { dispatchId: string; parentBotId: string }
): WorkerExecution {
  return {
    taskId: `task-${overrides.dispatchId}`,
    parentBotName: 'Bot do time',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: `ws-${overrides.dispatchId}`,
    workspaceLabel: `ws-${overrides.dispatchId}`,
    state: 'working',
    startedAtMs: NOW - 60_000,
    lastOutputAtMs: NOW - 5_000,
    ...overrides
  }
}

function makeItem(
  overrides: Partial<TaskFlowItem> & { number: number; ownerBotId: string; title: string }
): TaskFlowItem {
  return {
    ownerBotName: 'Bot do time',
    currentStage: 'autor',
    nextStepLabel: 'Executar fluxo',
    status: 'in-progress',
    progressPct: 50,
    linkedDispatches: [],
    updatedAtMs: NOW - 60_000,
    createdAtMs: NOW - 60_000,
    ...overrides
  }
}

function makeSnapshot(bots: BotNode[], items: TaskFlowItem[] = []): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 1,
    language: 'pt-BR',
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

test('classifyBotForFocusMode: running cobre atividade viva, worker, sessões, Needs you, bloqueio e erro', () => {
  const workerRunning = makeBot({
    id: 'bot-worker',
    name: 'Bot Worker',
    activeWorkers: [makeWorker({ dispatchId: 'ctx_worker', parentBotId: 'bot-worker', state: 'working' })]
  })
  assert.equal(classifyBotForFocusMode(workerRunning, { nowMs: NOW }), 'running')

  const homeSession = makeBot({
    id: 'bot-home',
    name: 'Bot Home',
    activeWorkers: [
      makeWorker({
        dispatchId: 'session:bot-home:home',
        parentBotId: 'bot-home',
        state: 'working',
        kind: 'session',
        chatId: 'chat-home',
        homeChat: true,
        title: 'Home'
      })
    ]
  })
  assert.equal(classifyBotForFocusMode(homeSession, { nowMs: NOW }), 'running')

  const nonHomeSession = makeBot({
    id: 'bot-chat',
    name: 'Bot Chat',
    activeWorkers: [
      makeWorker({
        dispatchId: 'session:bot-chat:chat-x',
        parentBotId: 'bot-chat',
        state: 'working',
        kind: 'session',
        chatId: 'chat-x',
        homeChat: false,
        title: 'Chat paralelo'
      })
    ]
  })
  assert.equal(classifyBotForFocusMode(nonHomeSession, { nowMs: NOW }), 'running')

  const liveWorking = makeBot({ id: 'bot-live', name: 'Bot Live', liveState: 'working' })
  assert.equal(classifyBotForFocusMode(liveWorking, { nowMs: NOW }), 'running')

  const needsYou = makeBot({ id: 'bot-needs', name: 'Bot Needs', needsYouCount: 1 })
  assert.equal(classifyBotForFocusMode(needsYou, { nowMs: NOW }), 'running')

  const liveBlocked = makeBot({ id: 'bot-blocked', name: 'Bot Bloqueado', liveState: 'blocked' })
  assert.equal(classifyBotForFocusMode(liveBlocked, { nowMs: NOW }), 'running')

  const liveNeedsYou = makeBot({ id: 'bot-live-needs', name: 'Bot Live Needs', liveState: 'needs-you' })
  assert.equal(classifyBotForFocusMode(liveNeedsYou, { nowMs: NOW }), 'running')

  const attentionError = makeBot({
    id: 'bot-error',
    name: 'Bot Erro',
    activeWorkers: [
      makeWorker({
        dispatchId: 'ctx_error',
        parentBotId: 'bot-error',
        state: 'failed',
        attentionKind: 'error'
      })
    ]
  })
  assert.equal(classifyBotForFocusMode(attentionError, { nowMs: NOW }), 'running')

  const blockedItem = makeBot({ id: 'bot-blocked-item', name: 'Bot Item Bloqueado' })
  const blockedSnapshot = makeSnapshot(
    [blockedItem],
    [makeItem({ number: 10, ownerBotId: 'bot-blocked-item', title: 'Item travado', status: 'blocked' })]
  )
  assert.equal(
    classifyBotForFocusMode(blockedItem, { snapshot: blockedSnapshot, nowMs: NOW }),
    'running'
  )

  const activeRecentChat = makeBot({
    id: 'bot-chat-running',
    name: 'Bot Chat Rodando',
    recentNonHomeChat: {
      sessionId: 'chat-run',
      chatId: 'chat-run',
      title: 'Chat em andamento',
      roundsCount: 1,
      isActive: true,
      isRunning: true,
      status: 'active',
      lastActivityAtMs: NOW - 5_000
    }
  })
  assert.equal(classifyBotForFocusMode(activeRecentChat, { nowMs: NOW }), 'running')
})

test('classifyBotForFocusMode: edge cases negativos vão para resting; item aberto vira pending', () => {
  const oldIdle = makeBot({
    id: 'bot-old',
    name: 'Bot Antigo',
    chatLastActivityAtMs: NOW - 5 * DAY_MS,
    lastActivityAtMs: NOW - 5 * DAY_MS
  })
  assert.equal(classifyBotForFocusMode(oldIdle, { nowMs: NOW }), 'resting')

  const recentIdle = makeBot({
    id: 'bot-recent',
    name: 'Bot Recente',
    chatLastActivityAtMs: NOW - 30 * 60_000,
    lastActivityAtMs: NOW - 30 * 60_000
  })
  assert.equal(classifyBotForFocusMode(recentIdle, { nowMs: NOW }), 'resting')

  const onlyDone = makeBot({ id: 'bot-done', name: 'Bot Done' })
  const doneSnapshot = makeSnapshot(
    [onlyDone],
    [makeItem({ number: 11, ownerBotId: 'bot-done', title: 'Concluído', status: 'done' })]
  )
  assert.equal(classifyBotForFocusMode(onlyDone, { snapshot: doneSnapshot, nowMs: NOW }), 'resting')

  const onlyCancelled = makeBot({ id: 'bot-cancelled', name: 'Bot Cancelado' })
  const cancelledSnapshot = makeSnapshot(
    [onlyCancelled],
    [makeItem({ number: 12, ownerBotId: 'bot-cancelled', title: 'Cancelado', status: 'cancelled' as unknown as TaskFlowItem['status'] })]
  )
  assert.equal(
    classifyBotForFocusMode(onlyCancelled, { snapshot: cancelledSnapshot, nowMs: NOW }),
    'resting'
  )

  const historical = makeBot({
    id: 'bot-history',
    name: 'Bot Histórico',
    hasLocalTelemetry: true,
    chatTokens: tokens({ input: 500, output: 50, cacheRead: 1_000 }),
    chatLastActivityAtMs: NOW - 3 * DAY_MS
  })
  assert.equal(classifyBotForFocusMode(historical, { nowMs: NOW }), 'resting')

  const pendingBot = makeBot({ id: 'bot-pending', name: 'Bot Pendente' })
  const pendingSnapshot = makeSnapshot(
    [pendingBot],
    [makeItem({ number: 13, ownerBotId: 'bot-pending', title: 'Aberto', status: 'planned' })]
  )
  assert.equal(
    classifyBotForFocusMode(pendingBot, { snapshot: pendingSnapshot, nowMs: NOW }),
    'pending'
  )

  const selectedIdle = makeBot({ id: 'bot-selected', name: 'Bot Selecionado' })
  const selectedPartition = partitionBotsForFocusMode([selectedIdle], {
    snapshot: makeSnapshot([selectedIdle]),
    selectedBotId: 'bot-selected',
    nowMs: NOW
  })
  assert.equal(selectedPartition.counts.resting, 0)
  assert.equal(selectedPartition.pending.length, 1)
  assert.equal(isHiddenByFocusMode(selectedIdle, { selectedBotId: 'bot-selected', nowMs: NOW }), false)
  assert.equal(isHiddenByFocusMode(oldIdle, { nowMs: NOW }), true)
  assert.equal(isHiddenByFocusMode(pendingBot, { snapshot: pendingSnapshot, nowMs: NOW }), false)
})

test('partitionBotsForFocusMode agrupa preservando ordem e contagens', () => {
  const bots: BotNode[] = []
  for (let index = 0; index < 13; index += 1) {
    bots.push(
      makeBot({
        id: `bot-${index}`,
        name: `Bot ${index}`,
        liveState: index === 0 ? 'working' : 'idle'
      })
    )
  }
  const items = [1, 2, 3].map((index) =>
    makeItem({
      number: 100 + index,
      ownerBotId: `bot-${index}`,
      title: `Item ${index}`,
      status: 'planned'
    })
  )
  const partition = partitionBotsForFocusMode(bots, {
    snapshot: makeSnapshot(bots, items),
    nowMs: NOW,
    locale: 'pt-BR'
  })
  assert.deepEqual(partition.counts, { running: 1, pending: 3, resting: 9 })
  assert.deepEqual(
    partition.running.map((bot) => bot.id),
    ['bot-0']
  )
  assert.deepEqual(
    partition.pending.map((bot) => bot.id),
    ['bot-1', 'bot-2', 'bot-3']
  )
  assert.deepEqual(
    partition.resting.map((bot) => bot.id),
    ['bot-4', 'bot-5', 'bot-6', 'bot-7', 'bot-8', 'bot-9', 'bot-10', 'bot-11', 'bot-12']
  )
})

test('formatFocusSectionSummary em pt-BR e en omite parcelas zeradas', () => {
  assert.equal(
    formatFocusSectionSummary({ running: 1, pending: 3, resting: 9 }, 'pt-BR'),
    '1 rodando · 3 com pendência · 9 em repouso'
  )
  assert.equal(
    formatFocusSectionSummary({ running: 0, pending: 3, resting: 10 }, 'pt-BR'),
    '3 com pendência · 10 em repouso'
  )
  assert.equal(formatFocusSectionSummary({ running: 0, pending: 0, resting: 13 }, 'pt-BR'), '13 em repouso')
  assert.equal(formatFocusSectionSummary({ running: 0, pending: 0, resting: 0 }, 'pt-BR'), '0 bots')
  assert.equal(
    formatFocusSectionSummary({ running: 1, pending: 3, resting: 9 }, 'en'),
    '1 running · 3 with pending · 9 resting'
  )
  assert.equal(formatFocusSectionSummary({ running: 0, pending: 0, resting: 13 }, 'en'), '13 resting')
  assert.equal(formatFocusSectionSummary({ running: 0, pending: 0, resting: 0 }, 'en'), '0 bots')
})

test('formatFocusRestDrawerSummary formata nomes, limite e locale', () => {
  const names = (...items: string[]): BotNode[] =>
    items.map((name, index) => makeBot({ id: `bot-name-${index}`, name }))
  assert.equal(
    formatFocusRestDrawerSummary(names('Alfa'), 'pt-BR'),
    '1 bot em repouso · Alfa'
  )
  assert.equal(
    formatFocusRestDrawerSummary(names('Alfa', 'Beta'), 'pt-BR'),
    '2 bots em repouso · Alfa, Beta'
  )
  assert.equal(
    formatFocusRestDrawerSummary(names('Alfa', 'Beta', 'Gama'), 'pt-BR'),
    '3 bots em repouso · Alfa, Beta, Gama'
  )
  assert.equal(
    formatFocusRestDrawerSummary(names('Alfa', 'Beta', 'Gama', 'Delta'), 'pt-BR'),
    '4 bots em repouso · Alfa, Beta, Gama e +1'
  )
  assert.equal(
    formatFocusRestDrawerSummary(names('Alfa', 'Beta', 'Gama'), 'pt-BR', 2),
    '3 bots em repouso · Alfa, Beta e +1'
  )
  assert.equal(
    formatFocusRestDrawerSummary(names('Alfa', 'Beta', 'Gama', 'Delta'), 'en'),
    '4 bots resting · Alfa, Beta, Gama and +1'
  )
  assert.equal(formatFocusRestDrawerSummary(names('Alfa'), 'en'), '1 bot resting · Alfa')
})

test('resolveFocusPendingSummary prioriza recente sanitizado e cai no item aberto mais recente', () => {
  const bot = makeBot({
    id: 'bot-summary',
    name: 'Bot Resumo',
    recentNonHomeChat: {
      sessionId: 'chat-r',
      chatId: 'chat-r',
      title: '  Chat   recente\u0000 com   espaços  ',
      roundsCount: 1,
      isActive: true,
      status: 'recent'
    }
  })
  assert.equal(
    resolveFocusPendingSummary(bot, makeSnapshot([bot])),
    'Chat recente com espaços'
  )

  const botItem = makeBot({ id: 'bot-item', name: 'Bot Item' })
  const snapshot = makeSnapshot(
    [botItem],
    [
      makeItem({
        number: 20,
        ownerBotId: 'bot-item',
        title: 'Item antigo',
        status: 'in-progress',
        updatedAtMs: NOW - 10 * 60_000
      }),
      makeItem({
        number: 21,
        ownerBotId: 'bot-item',
        title: 'Item mais recente',
        status: 'waiting',
        updatedAtMs: NOW - 60_000
      }),
      makeItem({
        number: 22,
        ownerBotId: 'bot-item',
        title: 'Item fechado recente',
        status: 'done',
        updatedAtMs: NOW - 1_000
      }),
      makeItem({
        number: 23,
        ownerBotId: 'bot-item',
        title: 'Item cancelado recente',
        status: 'cancelled' as unknown as TaskFlowItem['status'],
        updatedAtMs: NOW - 500
      })
    ]
  )
  assert.equal(resolveFocusPendingSummary(botItem, snapshot), 'Item mais recente')
})
