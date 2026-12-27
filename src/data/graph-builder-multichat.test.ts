// Testes do agregador/derivações: status, estágio, progresso, próximo passo, resumo,
// filtro de concluídos e ordenação. Tudo com fixtures determinísticas (sem CLI nem disco).
import { assert, test } from 'orca/testing'
import {
  MAX_TASK_CHECKLIST_BLOCK_BYTES,
  SAFE_SNAPSHOT_BYTES,
  buildItemTimeline,
  buildSnapshot,
  compactSnapshotToByteBudget,
  enforceTaskChecklistBudget,
  taskChecklistBlockBytes,
  ageBand,
  classifyWorkerAttention,
  deriveItemOrigin,
  deriveNextStep,
  deriveProgress,
  deriveStage,
  deriveStatus,
  extractPrInfo,
  formatAgeCompact,
  formatPrLabel,
  humanizeFailureReason,
  isRedundantNextStep,
  lastWorkspaceWorkerIndices,
  planTimelineRows,
  extractRawQuestionText,
  normalizeStatusKey,
  prLabelForItem,
  prStateLabel,
  prStateTone,
  questionPreviewText,
  resolveHostDisplay,
  sortItems,
  stageLongLabel,
  stageShortLabel,
  summarize,
  summarizeReason,
  taskStatusLabel,
  taskStatusPillLabel,
  translatePrChecks,
  utf8ByteLength,
  workerStateLabel,
  workerStateTone
} from './graph-builder'
import { resolveAvatarSource, modelLabelFor } from './bot-fs-reader'
import { toJsonSnapshot } from './json-snapshot'
import { encodePng } from './png'
import { MAX_POST_BYTES, prepareSnapshotCandidate } from '../worker'
import type {
  BotFsRecord,
  BotNode,
  ItemTimelineNode,
  LocalUsageSnapshot,
  RawItem,
  RawWorker,
  RawWorktree,
  SessionTaskChecklist,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from '../types'

const NOW = 1_800_000_000_000

function record(overrides: Partial<BotFsRecord> & { folder: string; id: string; name: string; agent: string }): BotFsRecord {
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
  return {
    updatedAt: NOW - 60_000,
    links: [],
    ...overrides
  }
}

const bots: BotFsRecord[] = [
  record({ folder: 'studio-bot', id: 'bot-lead', name: 'Lead Bot', agent: 'antigravity' }),
  record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }),
  record({ folder: 'review-bot-folder', id: 'bot-aud', name: 'Review Bot', agent: 'antigravity' }),
  record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })
]

const itemsByBotName: Record<string, RawItem[]> = {
  'Frontend Bot': [
    item({
      number: 1,
      title: 'Escolher modelo de imagem',
      status: 'needs-you',
      question: 'FLUX 3.1 ou Nano Banana?'
    }),
    item({
      number: 2,
      title: 'Aguardar CI do PR',
      status: 'waiting',
      wait: { text: 'CI do PR #65647' }
    }),
    item({
      number: 3,
      title: 'Implementar card',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_live',
          state: 'working',
          startedAt: NOW - 30_000
        }
      ]
    }),
    item({
      number: 6,
      title: 'Auditar envelope',
      status: 'in-progress',
      assignee: { kind: 'bot', botId: 'bot-aud', name: 'Review Bot' },
      links: [{ kind: 'pr', ref: 'https://github.com/acme/repo/pull/9' }]
    }),
    item({
      number: 7,
      title: 'Entrega recém concluída',
      status: 'done',
      updatedAt: NOW - 3_600_000
    }),
    item({
      number: 8,
      title: 'Entrega antiga',
      status: 'done',
      updatedAt: NOW - 48 * 3_600_000
    }),
    item({ number: 9, title: 'Próxima da fila', status: 'planned' })
  ],
  'Lead Bot': [
    item({
      number: 4,
      title: 'Validar diff do worker',
      status: 'in-progress',
      links: [
        { kind: 'dispatch', ref: 'ctx_done', state: 'completed', settledAt: NOW - 120_000 }
      ]
    }),
    item({
      number: 5,
      title: 'Corrigir falha do worker',
      status: 'in-progress',
      links: [{ kind: 'dispatch', ref: 'ctx_fail', state: 'failed', reason: 'OOM' }]
    })
  ]
}

const workers: RawWorker[] = [
  {
    dispatchId: 'ctx_live',
    taskId: 'task-live',
    state: 'ready',
    liveness: 'live',
    agent: 'opencode',
    workspace: 'wt-1',
    host: 'local'
  }
]

const worktrees: RawWorktree[] = [
  {
    worktreeId: 'wt-1',
    bot: 'Frontend Bot',
    hostId: 'local',
    branch: 'feat/ui-card',
    displayName: 'feat/ui-card',
    agents: [{ state: 'working', agentType: 'opencode', lastAssistantMessage: 'rodando tsc' }]
  }
]

const snapshot = buildSnapshot({
  now: NOW,
  showDoneHours: 24,
  bots,
  botMeta: [],
  itemsByBotName,
  workers,
  worktrees,
  workerShows: {}
})

function byNumber(number: number): TaskFlowItem {
  const found = snapshot.items.find((candidate) => candidate.number === number)
  assert.ok(found, `item #${number} deveria existir`)
  return found as TaskFlowItem
}

// --- Estágio 1: telemetria multi-chat e última atividade real -----------------------------

function emptyUsageSnapshot(): LocalUsageSnapshot {
  return {
    chatTokens: {},
    chatRounds: {},
    dispatches: {},
    itemsByUid: {},
    itemsByKey: {}
  }
}

function addChatTelemetry(
  usage: LocalUsageSnapshot,
  chatId: string,
  lastRoundAtMs: number,
  context = 32_000
): void {
  usage.chatTokens[chatId] = {
    input: 12_000,
    output: 900,
    cacheRead: 40_000,
    cacheWrite: 0,
    reasoning: 100
  }
  usage.chatRounds[chatId] = {
    rounds: [
      {
        atMs: lastRoundAtMs - 60_000,
        input: 5_000,
        cacheRead: 15_000,
        cacheWrite: 0,
        context: 20_000,
        output: 400
      },
      {
        atMs: lastRoundAtMs,
        input: 7_000,
        cacheRead: 25_000,
        cacheWrite: 0,
        context,
        output: 500
      }
    ],
    total: 2,
    medianContext: context,
    peakContext: context,
    peakRound: 2,
    lastContext: context,
    missCount: 0
  }
}

test('telemetria: Home virgem + --chat new recente (OpenCode) mantém anel na Home (0%) e expõe o chat novo separado', () => {
  const usage = emptyUsageSnapshot()
  addChatTelemetry(usage, 'chat-new', NOW - 10_000)
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'oc-bot', id: 'bot-oc', name: 'OC Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-oc', name: 'OC Bot', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-oc': [
        {
          id: 'chat-home',
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 43 * 3_600_000
        },
        {
          id: 'chat-new',
          title: 'Nova sessão',
          home: false,
          lastActivityAt: NOW - 5_000
        }
      ]
    },
    localUsage: usage
  })
  const bot = snap.bots[0]
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(bot?.telemetryChat?.title, 'Home')
  assert.equal(bot?.telemetryChat?.isHome, true)
  assert.equal(bot?.telemetryChat?.hasLocalTelemetry, true)
  assert.equal(bot?.telemetryChat?.lastActivityAtMs, NOW - 43 * 3_600_000)
  assert.match(bot?.telemetryChat?.lastActivityAt ?? '', /BRT$/)
  assert.equal(bot?.latestChat?.sessionId, 'chat-new')
  assert.equal(bot?.latestChat?.isHome, false)
  assert.equal(bot?.hasLocalTelemetry, true)
  assert.equal(bot?.chatScopeLabel, 'Home')
  assert.equal(bot?.chatUsageId, undefined)
  assert.equal(bot?.chatTokens, undefined)
  assert.equal(bot?.chatRounds?.clean, true)
  assert.equal(bot?.chatRounds?.total, 0)
  assert.equal(bot?.chatRounds?.rounds.length, 0)
  assert.equal(bot?.chatRounds?.lastContext, 0)
  assert.equal(bot?.chatRounds?.missCount, 0)
  assert.equal(bot?.chatRounds?.rounds.some((round) => round.cacheMiss === true), false)
  assert.equal(bot?.chatTelemetryAvailable, undefined)
  assert.equal(bot?.chatLastActivityAtMs, NOW - 43 * 3_600_000)
  assert.equal(bot?.lastActivityAtMs, NOW - 5_000)
  assert.match(bot?.lastActivityAt ?? '', /BRT$/)
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'chat-new')
  assert.equal(bot?.recentNonHomeChat?.chatId, 'chat-new')
  assert.equal(bot?.recentNonHomeChat?.title, 'Nova sessão')
  assert.equal(bot?.recentNonHomeChat?.contextTokens, 32_000)
  assert.equal(bot?.recentNonHomeChat?.roundsCount, 2)
  assert.equal(bot?.recentNonHomeChat?.activityAtMs, NOW - 5_000)
  assert.equal(bot?.recentNonHomeChat?.lastActivityAtMs, NOW - 5_000)
  assert.match(bot?.recentNonHomeChat?.activityAt ?? '', /BRT$/)
  assert.equal(bot?.recentNonHomeChat?.isActive, true)
  assert.equal(bot?.recentNonHomeChat?.isRunning, false)
  assert.equal(bot?.recentNonHomeChat?.status, 'active')
  assert.deepEqual(bot?.recentNonHomeChat?.tokens, {
    input: 12_000,
    output: 900,
    cacheRead: 40_000,
    cacheWrite: 0,
    reasoning: 100
  })
  assert.equal(bot?.recentNonHomeChat?.rounds?.total, 2)
})

test('telemetria: Home sem transcript (Antigravity) mantém telemetria principal na Home e expõe chat novo separado', () => {
  const usage = emptyUsageSnapshot()
  addChatTelemetry(usage, 'chat-ag-new', NOW - 20_000)
  usage.chatTelemetryAvailable = { 'chat-home': false, 'chat-ag-new': true }
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'ag-bot', id: 'bot-ag', name: 'Ag Bot', agent: 'antigravity' })],
    botMeta: [{ id: 'bot-ag', name: 'Ag Bot', agent: 'antigravity', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-ag': [
        {
          id: 'chat-home',
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 30 * 3_600_000
        },
        {
          id: 'chat-ag-new',
          title: 'Nova sessão AG',
          home: false,
          lastActivityAt: NOW - 8_000
        }
      ]
    },
    localUsage: usage
  })
  const bot = snap.bots[0]
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(bot?.telemetryChat?.isHome, true)
  assert.equal(bot?.telemetryChat?.hasLocalTelemetry, false)
  assert.equal(bot?.telemetryChat?.lastActivityAtMs, NOW - 30 * 3_600_000)
  assert.equal(bot?.latestChat?.sessionId, 'chat-ag-new')
  assert.equal(bot?.hasLocalTelemetry, true)
  assert.equal(bot?.chatScopeLabel, 'Home')
  assert.equal(bot?.chatUsageId, undefined)
  assert.equal(bot?.chatTokens, undefined)
  assert.equal(bot?.chatRounds, undefined)
  assert.equal(bot?.chatTelemetryAvailable, false)
  assert.equal(bot?.chatLastActivityAtMs, NOW - 30 * 3_600_000)
  assert.equal(bot?.lastActivityAtMs, NOW - 8_000)
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'chat-ag-new')
  assert.equal(bot?.recentNonHomeChat?.title, 'Nova sessão AG')
  assert.equal(bot?.recentNonHomeChat?.contextTokens, 32_000)
  assert.equal(bot?.recentNonHomeChat?.roundsCount, 2)
  assert.equal(bot?.recentNonHomeChat?.activityAtMs, NOW - 8_000)
  assert.equal(bot?.recentNonHomeChat?.isActive, true)
})

test('telemetria: Home como único chat ou mais recente continua selecionada (isHome=true) sem regressão', () => {
  const onlyUsage = emptyUsageSnapshot()
  addChatTelemetry(onlyUsage, 'chat-home', NOW - 20_000)
  onlyUsage.chatTelemetryAvailable = { 'chat-home': true }
  const onlySnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'ag-bot', id: 'bot-ag', name: 'Ag Bot', agent: 'antigravity' })],
    botMeta: [{ id: 'bot-ag', name: 'Ag Bot', agent: 'antigravity', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-ag': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 10_000 }
      ]
    },
    localUsage: onlyUsage
  })
  const onlyBot = onlySnap.bots[0]
  assert.equal(onlyBot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(onlyBot?.telemetryChat?.isHome, true)
  assert.equal(onlyBot?.telemetryChat?.hasLocalTelemetry, true)
  assert.equal(onlyBot?.latestChat?.sessionId, 'chat-home')
  assert.equal(onlyBot?.latestChat?.isHome, true)
  assert.equal(onlyBot?.hasLocalTelemetry, true)
  assert.equal(onlyBot?.chatScopeLabel, 'Home')
  assert.equal(onlyBot?.chatUsageId, 'chat-home')
  assert.equal(onlyBot?.chatTelemetryAvailable, true)
  assert.equal(onlyBot?.lastActivityAtMs, NOW - 10_000)

  const bothUsage = emptyUsageSnapshot()
  addChatTelemetry(bothUsage, 'chat-home', NOW - 30_000)
  addChatTelemetry(bothUsage, 'chat-other', NOW - 120_000)
  bothUsage.chatTelemetryAvailable = { 'chat-home': true, 'chat-other': true }
  const bothSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'ag-bot', id: 'bot-ag', name: 'Ag Bot', agent: 'antigravity' })],
    botMeta: [{ id: 'bot-ag', name: 'Ag Bot', agent: 'antigravity', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-ag': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 1_000 },
        {
          id: 'chat-other',
          title: 'Chat anterior',
          home: false,
          lastActivityAt: NOW - 60_000
        }
      ]
    },
    localUsage: bothUsage
  })
  const bothBot = bothSnap.bots[0]
  assert.equal(bothBot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(bothBot?.telemetryChat?.isHome, true)
  assert.equal(bothBot?.latestChat?.sessionId, 'chat-home')
  assert.equal(bothBot?.hasLocalTelemetry, true)
  assert.equal(bothBot?.chatScopeLabel, 'Home')
  assert.equal(bothBot?.chatUsageId, 'chat-home')
  assert.equal(bothBot?.lastActivityAtMs, NOW - 1_000)
})

test('telemetria: sem nenhuma telemetria local em nenhum chat sinaliza ausência factual sem inventar números nem modelo', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'ag-empty', id: 'bot-empty', name: 'Empty Bot', agent: 'antigravity' })],
    botMeta: [{ id: 'bot-empty', name: 'Empty Bot', agent: 'antigravity', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-empty': [
        {
          id: 'chat-home',
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 30 * 3_600_000
        },
        {
          id: 'chat-new',
          title: 'Chat novo',
          home: false,
          lastActivityAt: NOW - 5_000
        }
      ]
    },
    localUsage: {
      chatTokens: {},
      chatRounds: {},
      chatTelemetryAvailable: { 'chat-home': false, 'chat-new': false },
      dispatches: {},
      itemsByUid: {},
      itemsByKey: {}
    }
  })
  const bot = snap.bots[0]
  assert.equal(bot?.hasLocalTelemetry, false)
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(bot?.telemetryChat?.isHome, true)
  assert.equal(bot?.telemetryChat?.hasLocalTelemetry, false)
  assert.equal(bot?.latestChat?.sessionId, 'chat-new')
  assert.equal(bot?.latestChat?.lastActivityAtMs, NOW - 5_000)
  assert.equal(bot?.lastActivityAtMs, NOW - 5_000)
  assert.equal(bot?.chatTokens, undefined)
  assert.equal(bot?.chatRounds, undefined)
  assert.equal(bot?.chatUsageId, undefined)
  assert.equal(bot?.chatTelemetryAvailable, false)
  assert.equal(bot?.modelStatus, 'unspecified')
  assert.equal((bot?.modelLabel ?? '').toLowerCase().includes('deepseek'), false)
  assert.equal((bot?.modelLabel ?? '').toLowerCase().includes('gemini'), false)
})

test('telemetria: worker e dispatch ativos mais recentes que os chats alimentam lastActivityAtMs do bot', () => {
  const workerSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-dev', name: 'Dev Bot', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [
      {
        dispatchId: 'ctx_active',
        taskId: 'task-active',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-active',
        host: 'local',
        startedAt: NOW - 40_000
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-active',
        bot: 'Dev Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            updatedAt: NOW - 2_000,
            startedAt: NOW - 40_000
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-dev': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 60_000 }
      ]
    }
  })
  const workerBot = workerSnap.bots[0]
  assert.ok(workerBot?.activeWorkers.some((entry) => entry.dispatchId === 'ctx_active'))
  assert.equal(workerBot?.latestChat?.lastActivityAtMs, NOW - 60_000)
  assert.equal(workerBot?.lastActivityAtMs, NOW - 2_000)
  assert.match(workerBot?.lastActivityAt ?? '', /BRT$/)

  const dispatchUsage = emptyUsageSnapshot()
  dispatchUsage.dispatches.ctx_recent = {
    dispatchId: 'ctx_recent',
    creatorSessionId: 'chat-home',
    dispatchedAtMs: NOW - 100_000,
    completedAtMs: NOW - 500,
    timingStatus: 'completed'
  }
  const dispatchSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-dev', name: 'Dev Bot', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-dev': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 60_000 }
      ]
    },
    localUsage: dispatchUsage
  })
  assert.equal(dispatchSnap.bots[0]?.lastActivityAtMs, NOW - 500)
  assert.match(dispatchSnap.bots[0]?.lastActivityAt ?? '', /BRT$/)
})

test('telemetria: compactSnapshotToByteBudget e toJsonSnapshot preservam novos campos no teto de 256 KB', () => {
  const usage = emptyUsageSnapshot()
  addChatTelemetry(usage, 'chat-new', NOW - 10_000)
  const heavyItems = Array.from({ length: 80 }, (_, index) =>
    item({
      number: 900 + index,
      title: `Item grande ${index}`,
      status: 'in-progress',
      description: 'Descrição longa '.repeat(80),
      doneMeans: 'Critério de pronto '.repeat(120)
    })
  )
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'oc-bot', id: 'bot-oc', name: 'OC Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-oc', name: 'OC Bot', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: { 'bot-oc': heavyItems },
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-oc': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 43 * 3_600_000 },
        { id: 'chat-new', title: 'Nova sessão', home: false, lastActivityAt: NOW - 5_000 }
      ]
    },
    localUsage: usage
  })
  const compiled = compactSnapshotToByteBudget(snap, 256 * 1024)
  assert.equal(compiled.compacted, true)
  assert.equal(compiled.withinBudget, true)
  assert.ok(compiled.bytes <= 256 * 1024)
  const bot = compiled.snapshot.bots[0]
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(bot?.telemetryChat?.isHome, true)
  assert.equal(bot?.telemetryChat?.hasLocalTelemetry, true)
  assert.equal(bot?.telemetryChat?.lastActivityAtMs, NOW - 43 * 3_600_000)
  assert.equal(bot?.latestChat?.sessionId, 'chat-new')
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'chat-new')
  assert.equal(bot?.recentNonHomeChat?.title, 'Nova sessão')
  assert.equal(bot?.recentNonHomeChat?.contextTokens, 32_000)
  assert.equal(bot?.recentNonHomeChat?.roundsCount, 2)
  assert.equal(bot?.hasLocalTelemetry, true)
  assert.equal(bot?.lastActivityAtMs, NOW - 5_000)
  assert.match(bot?.lastActivityAt ?? '', /BRT$/)
  assert.equal(bot?.chatRounds?.clean, true)
  assert.equal(bot?.chatRounds?.total, 0)
  assert.deepEqual(JSON.parse(JSON.stringify(compiled.snapshot)), compiled.snapshot)

  const clean = toJsonSnapshot({
    ...(bot as NonNullable<typeof bot>),
    absentField: undefined
  }) as Record<string, unknown>
  assert.equal(Object.prototype.hasOwnProperty.call(clean, 'absentField'), false)
  assert.equal((clean.telemetryChat as { sessionId?: string } | undefined)?.sessionId, 'chat-home')
  assert.equal((clean.latestChat as { sessionId?: string } | undefined)?.sessionId, 'chat-new')
  assert.equal((clean.recentNonHomeChat as { sessionId?: string } | undefined)?.sessionId, 'chat-new')
  assert.equal(clean.hasLocalTelemetry, true)
  assert.equal(clean.lastActivityAtMs, NOW - 5_000)
  assert.match(String(clean.lastActivityAt ?? ''), /BRT$/)
})

test('telemetria: Home pós-/clear + --chat new antigo com telemetria mantém primário na Home (0% limpa, sem cache miss)', () => {
  const usage = emptyUsageSnapshot()
  usage.chatRounds['chat-home'] = {
    rounds: [],
    total: 0,
    medianContext: 0,
    peakContext: 0,
    peakRound: 0,
    lastContext: 0,
    missCount: 0,
    clean: true,
    contextBoundary: true,
    clearedAtMs: NOW - 60_000
  }
  usage.chatTelemetryAvailable = { 'chat-home': true }
  addChatTelemetry(usage, 'chat-new-old', NOW - 3 * 3_600_000)
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'oc-bot', id: 'bot-oc', name: 'OC Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-oc', name: 'OC Bot', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-oc': [
        {
          id: 'chat-home',
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 50_000,
          model: 'opencode-go/deepseek-v4.1-flash',
          provider: 'opencode'
        },
        {
          id: 'chat-new-old',
          title: 'Chat antigo',
          home: false,
          closed: true,
          lastActivityAt: NOW - 3 * 3_600_000 + 1_000
        }
      ]
    },
    modelContextLimits: { 'opencode/opencode-go/deepseek-v4.1-flash': 1_000_000 },
    localUsage: usage
  })
  const bot = snap.bots[0]
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(bot?.telemetryChat?.isHome, true)
  assert.equal(bot?.telemetryChat?.hasLocalTelemetry, true)
  assert.equal(bot?.chatScopeLabel, 'Home')
  assert.equal(bot?.chatUsageId, undefined)
  assert.equal(bot?.chatTokens, undefined)
  assert.equal(bot?.chatRounds?.clean, true)
  assert.equal(bot?.chatRounds?.contextBoundary, true)
  assert.equal(bot?.chatRounds?.clearedAtMs, NOW - 60_000)
  assert.equal(bot?.chatRounds?.total, 0)
  assert.equal(bot?.chatRounds?.rounds.length, 0)
  assert.equal(bot?.chatRounds?.lastContext, 0)
  assert.equal(bot?.chatRounds?.missCount, 0)
  assert.equal(bot?.chatRounds?.rounds.some((round) => round.cacheMiss === true), false)
  assert.equal(bot?.chatTelemetryAvailable, true)
  assert.equal(bot?.hasLocalTelemetry, true)
  assert.equal(bot?.modelContextLimit, 1_000_000)
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'chat-new-old')
  assert.equal(bot?.recentNonHomeChat?.title, 'Chat antigo')
  assert.notEqual(bot?.recentNonHomeChat?.sessionId, 'chat-home')
  assert.equal(bot?.recentNonHomeChat?.roundsCount, 2)
  assert.equal(bot?.recentNonHomeChat?.isActive, false)
  assert.equal(bot?.recentNonHomeChat?.isRunning, false)
  assert.equal(bot?.recentNonHomeChat?.lastActivityAtMs, NOW - 3 * 3_600_000 + 1_000)
  assert.equal(bot?.recentNonHomeChat?.status, 'recent')
})

test('Item 148 Opção C: --chat new com sessão ativa (working) marca isRunning para não duplicar', () => {
  const usage = emptyUsageSnapshot()
  addChatTelemetry(usage, 'chat-new', NOW - 10_000)
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'oc-bot', id: 'bot-oc', name: 'OC Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-oc', name: 'OC Bot', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-chat-new',
        bot: 'OC Bot',
        hostId: 'local',
        status: 'working',
        lastActivityAt: NOW - 10_000,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: 'chat-new',
            address: 'orca_session_id:chat-new'
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-oc': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 43 * 3_600_000 },
        { id: 'chat-new', title: 'Nova sessão', home: false, closed: false, lastActivityAt: NOW - 5_000 }
      ]
    },
    localUsage: usage
  })
  const bot = snap.bots[0]
  const session = bot?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(session?.chatId, 'chat-new')
  assert.equal(session?.homeChat, undefined)
  assert.equal(session?.state, 'working')
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'chat-new')
  assert.equal(bot?.recentNonHomeChat?.lastActivityAtMs, NOW - 5_000)
  assert.equal(bot?.recentNonHomeChat?.isActive, true)
  assert.equal(bot?.recentNonHomeChat?.isRunning, true)
})

test('Item 148 Opção C: --chat new com sessão idle nunca marca isRunning', () => {
  const usage = emptyUsageSnapshot()
  addChatTelemetry(usage, 'chat-new', NOW - 10_000)
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'oc-bot', id: 'bot-oc', name: 'OC Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-oc', name: 'OC Bot', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-chat-new',
        bot: 'OC Bot',
        hostId: 'local',
        status: 'idle',
        lastActivityAt: NOW - 10_000,
        agents: [
          {
            state: 'idle',
            agentType: 'opencode',
            orcaSessionId: 'chat-new',
            address: 'orca_session_id:chat-new'
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-oc': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 43 * 3_600_000 },
        { id: 'chat-new', title: 'Nova sessão', home: false, closed: false, lastActivityAt: NOW - 5_000 }
      ]
    },
    localUsage: usage
  })
  const bot = snap.bots[0]
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'chat-new')
  assert.equal(bot?.recentNonHomeChat?.isRunning, false)
})

test('telemetria: múltiplos --chat new escolhe o elegível mais recente com telemetria, nunca a Home, e omite quando não há elegível', () => {
  const usage = emptyUsageSnapshot()
  usage.chatTelemetryAvailable = { 'chat-home': false }
  addChatTelemetry(usage, 'chat-new-recent', NOW - 10_000)
  addChatTelemetry(usage, 'chat-new-older', NOW - 200_000)
  const baseInput = {
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'oc-bot', id: 'bot-oc', name: 'OC Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-oc', name: 'OC Bot', agent: 'opencode', hostKind: 'local' as const }],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {}
  }
  const snap = buildSnapshot({
    ...baseInput,
    botChats: {
      'bot-oc': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 900_000 },
        {
          id: 'chat-empty-closed',
          title: 'Vazia fechada',
          home: false,
          closed: true,
          lastActivityAt: NOW - 50_000
        },
        { id: 'chat-empty-noactivity', title: 'Vazia sem atividade', home: false, closed: false },
        {
          id: 'chat-new-older',
          title: 'Chat antigo',
          home: false,
          closed: true,
          lastActivityAt: NOW - 200_000
        },
        {
          id: 'chat-new-recent',
          title: 'Chat recente',
          home: false,
          closed: false,
          lastActivityAt: NOW - 10_000
        }
      ]
    },
    localUsage: usage
  })
  const bot = snap.bots[0]
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'chat-new-recent')
  assert.equal(bot?.recentNonHomeChat?.title, 'Chat recente')
  assert.equal(bot?.recentNonHomeChat?.roundsCount, 2)
  assert.equal(bot?.recentNonHomeChat?.contextTokens, 32_000)
  assert.equal(bot?.recentNonHomeChat?.activityAtMs, NOW - 10_000)
  assert.equal(bot?.recentNonHomeChat?.isActive, true)
  assert.equal(bot?.recentNonHomeChat?.status, 'active')
  assert.equal(bot?.recentNonHomeChat?.sessionId === 'chat-home', false)

  const noneSnap = buildSnapshot({
    ...baseInput,
    botChats: {
      'bot-oc': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 900_000 },
        {
          id: 'chat-empty-closed',
          title: 'Vazia fechada',
          home: false,
          closed: true,
          lastActivityAt: NOW - 50_000
        },
        { id: 'chat-empty-noactivity', title: 'Vazia sem atividade', home: false, closed: false }
      ]
    },
    localUsage: { ...emptyUsageSnapshot(), chatTelemetryAvailable: { 'chat-home': false } }
  })
  assert.equal(noneSnap.bots[0]?.recentNonHomeChat, undefined)

  const activeOnlySnap = buildSnapshot({
    ...baseInput,
    botChats: {
      'bot-oc': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 900_000 },
        {
          id: 'chat-new-active',
          title: 'Chat ativo sem rodadas',
          home: false,
          closed: false,
          lastActivityAt: NOW - 2_000
        }
      ]
    },
    localUsage: emptyUsageSnapshot()
  })
  const activeOnly = activeOnlySnap.bots[0]
  assert.equal(activeOnly?.recentNonHomeChat?.sessionId, 'chat-new-active')
  assert.equal(activeOnly?.recentNonHomeChat?.title, 'Chat ativo sem rodadas')
  assert.equal(activeOnly?.recentNonHomeChat?.roundsCount, 0)
  assert.equal(activeOnly?.recentNonHomeChat?.contextTokens, undefined)
  assert.equal(activeOnly?.recentNonHomeChat?.tokens, undefined)
  assert.equal(activeOnly?.recentNonHomeChat?.isActive, true)
  assert.equal(activeOnly?.recentNonHomeChat?.status, 'active')
  assert.equal(activeOnly?.recentNonHomeChat?.sessionId === 'chat-home', false)
})
