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

function item113Tokens(overrides: Partial<TokenUsageSummary> = {}): TokenUsageSummary {
  return {
    input: 1000,
    output: 100,
    cacheRead: 5000,
    cacheWrite: 0,
    reasoning: 0,
    ...overrides
  }
}

function item113Series(overrides: Partial<TokenRoundSeries> = {}): TokenRoundSeries {
  const total = overrides.total ?? 1
  const lastContext = overrides.lastContext ?? 50_000
  return {
    rounds: [
      {
        atMs: NOW - 60_000,
        input: 1000,
        cacheRead: 49_000,
        cacheWrite: 0,
        context: 50_000,
        output: 100
      }
    ],
    total,
    medianContext: lastContext,
    peakContext: lastContext,
    peakRound: total,
    lastContext,
    missCount: 0,
    ...overrides
  }
}

function item113Snapshot(homeCleared: boolean): ReturnType<typeof buildSnapshot> {
  const homeTokens = item113Tokens({ input: 439_700, output: 25_600, cacheRead: 5_540_000 })
  const handoffTokens = item113Tokens({ input: 49_200, output: 456, cacheRead: 76_800 })
  const workerTokens = item113Tokens({ input: 275_000, output: 16_100, cacheRead: 6_340_000 })
  const homeRounds = item113Series({
    total: 66,
    medianContext: 88_900,
    peakContext: 136_200,
    peakRound: 66,
    lastContext: 136_200,
    missCount: 3
  })
  const handoffRounds = item113Series({
    total: 3,
    medianContext: 49_000,
    peakContext: 50_900,
    peakRound: 3,
    lastContext: 50_900
  })
  const workerRounds = item113Series({
    total: 64,
    medianContext: 118_400,
    peakContext: 275_000,
    peakRound: 64,
    lastContext: 275_000,
    missCount: 2,
    rounds: [
      {
        atMs: NOW - 50_000,
        input: 18_000,
        cacheRead: 158_000,
        cacheWrite: 0,
        context: 176_000,
        output: 300,
        cacheMiss: true
      },
      {
        atMs: NOW - 40_000,
        input: 24_000,
        cacheRead: 224_000,
        cacheWrite: 0,
        context: 248_000,
        output: 400,
        cacheMiss: true
      }
    ]
  })
  const localUsage: LocalUsageSnapshot = {
    chatTokens: {
      ...(homeCleared ? {} : { 'chat-home': homeTokens }),
      'chat-handoff': handoffTokens
    },
    chatRounds: {
      ...(homeCleared ? {} : { 'chat-home': homeRounds }),
      'chat-handoff': handoffRounds
    },
    dispatches: {
      ctx_handoff: {
        dispatchId: 'ctx_handoff',
        dispatchedAtMs: NOW - 20_000,
        completedAtMs: NOW - 5_000,
        timingStatus: 'completed',
        workerState: 'succeeded',
        dispatchStatus: 'completed',
        tokens: workerTokens,
        rounds: workerRounds
      }
    },
    itemsByUid: {},
    itemsByKey: {}
  }
  return buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'orca-dev', id: 'bot-orca', name: 'Orca-Dev', agent: 'opencode' })],
    botMeta: [{ id: 'bot-orca', name: 'Orca-Dev', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {
      'bot-orca': [
        item({
          number: 113,
          title: 'Item 113: Home fixo + métricas isoladas',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_handoff', state: 'working', startedAt: NOW - 20_000 }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_handoff',
        taskId: 'task-handoff',
        state: 'working',
        agent: 'opencode/opencode-go/deepseek-v4.1-flash',
        workspace: 'wt-worker',
        host: 'local',
        startedAt: NOW - 20_000
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-handoff',
        bot: 'Orca-Dev',
        botHome: true,
        hostId: 'local',
        status: 'working',
        displayName: 'handoff-112',
        agents: [{ state: 'working', agentType: 'opencode', prompt: 'Pedido do handoff' }]
      },
      {
        worktreeId: 'wt-worker',
        bot: 'Orca-Dev',
        hostId: 'local',
        status: 'working',
        displayName: 'item-113-worker',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-orca': [
        {
          id: 'chat-home',
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 10_000,
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'HIGH',
          effortSource: 'default',
          provider: 'opencode'
        },
        {
          id: 'chat-handoff',
          title: 'Team lead-3D: Item 112',
          home: false,
          lastActivityAt: NOW - 1_000,
          model: 'opencode-go/deepseek-v4-pro',
          effort: 'MAX',
          effortSource: 'default',
          provider: 'opencode'
        }
      ]
    },
    modelContextLimits: {
      'opencode/opencode-go/deepseek-v4.1-flash': 1_000_000,
      'opencode/opencode-go/deepseek-v4-pro': 200_000
    },
    localUsage
  })
}

test('item 113: card ancora telemetria na Home e isola métricas do worker', () => {
  const snap = item113Snapshot(false)
  const bot = snap.bots.find((entry) => entry.id === 'bot-orca')
  assert.ok(bot)
  // A Home ancora a telemetria principal mesmo com o chat de handoff mais recente.
  assert.equal(bot?.chatScopeLabel, 'Home')
  assert.equal(bot?.chatUsageId, 'chat-home')
  // Modelo/esforço do topo seguem o chat de modelo (Home) sem mudança de escopo.
  assert.equal(bot?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(bot?.effort, 'HIGH')
  assert.equal(bot?.effortSource, 'default')
  assert.equal(bot?.modelContextLimit, 1_000_000)
  assert.equal(bot?.chatLastActivityAtMs, NOW - 10_000)
  assert.deepEqual(
    bot?.chatTokens,
    item113Tokens({ input: 439_700, output: 25_600, cacheRead: 5_540_000 })
  )
  assert.equal(bot?.chatRounds?.total, 66)
  assert.equal(bot?.chatRounds?.lastContext, 136_200)
  assert.equal(bot?.chatRounds?.missCount, 3)
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(bot?.telemetryChat?.isHome, true)
  assert.equal(bot?.telemetryChat?.hasLocalTelemetry, true)
  assert.equal(bot?.telemetryChat?.lastActivityAtMs, NOW - 10_000)
  assert.match(bot?.telemetryChat?.lastActivityAt ?? '', /BRT$/)
  assert.equal(bot?.latestChat?.sessionId, 'chat-handoff')
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'chat-handoff')
  assert.equal(bot?.recentNonHomeChat?.chatId, 'chat-handoff')
  assert.equal(bot?.recentNonHomeChat?.title, 'Team lead-3D: Item 112')
  assert.equal(bot?.recentNonHomeChat?.contextTokens, 50_900)
  assert.equal(bot?.recentNonHomeChat?.contextLimit, 200_000)
  assert.equal(bot?.recentNonHomeChat?.contextPct, (50_900 / 200_000) * 100)
  assert.equal(bot?.recentNonHomeChat?.roundsCount, 3)
  assert.equal(bot?.recentNonHomeChat?.activityAtMs, NOW - 1_000)
  assert.match(bot?.recentNonHomeChat?.activityAt ?? '', /BRT$/)
  assert.equal(bot?.recentNonHomeChat?.isActive, true)
  assert.equal(bot?.recentNonHomeChat?.status, 'active')
  assert.deepEqual(
    bot?.recentNonHomeChat?.tokens,
    item113Tokens({ input: 49_200, output: 456, cacheRead: 76_800 })
  )
  assert.equal(bot?.recentNonHomeChat?.rounds?.total, 3)
  assert.equal(bot?.hasLocalTelemetry, true)
  assert.equal(bot?.lastActivityAtMs, NOW - 1_000)
  assert.match(bot?.lastActivityAt ?? '', /BRT$/)
  assert.equal(bot?.liveState, 'working')
  assert.equal(bot?.openItemsCount, 1)

  const session = bot?.activeWorkers.find((entry) => entry.kind === 'session')
  assert.ok(session, 'sessão viva do chat de handoff deve aparecer em activeWorkers')
  assert.equal(session?.chatId, 'chat-handoff')
  assert.equal(session?.title, 'Team lead-3D: Item 112')
  assert.equal(session?.modelLabel, 'OpenCode Go · deepseek-v4-pro')
  assert.equal(session?.effort, 'MAX')
  assert.equal(session?.modelContextLimit, 200_000)
  assert.deepEqual(
    session?.tokens,
    item113Tokens({ input: 49_200, output: 456, cacheRead: 76_800 })
  )
  assert.equal(session?.usage, undefined)
  assert.equal(session?.rounds?.total, 3)
  assert.equal(session?.rounds?.lastContext, 50_900)
  assert.equal(session?.cacheMisses, 0)

  const worker = bot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_handoff')
  assert.ok(worker, 'worker ativo deve aparecer em activeWorkers')
  assert.equal(worker?.kind, 'worker')
  assert.equal(worker?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(worker?.modelContextLimit, 1_000_000)
  assert.deepEqual(
    worker?.tokens,
    item113Tokens({ input: 275_000, output: 16_100, cacheRead: 6_340_000 })
  )
  assert.equal(worker?.usage?.tokens, undefined)
  assert.equal(worker?.rounds?.total, 64)
  assert.equal(worker?.rounds?.lastContext, 275_000)
  assert.equal(worker?.usage?.rounds, undefined)
  assert.equal(worker?.cacheMisses, 2)
  assert.equal(worker?.rounds?.rounds[1]?.cacheMiss, true)
  assert.equal(worker?.tokens?.input === bot?.chatTokens?.input, false)
  assert.equal(worker?.rounds?.lastContext === session?.rounds?.lastContext, false)
})

test('item 113: Home limpa/vazia sem fallback silencioso mantém anel na Home e expõe chat novo separado', () => {
  const snap = item113Snapshot(true)
  const bot = snap.bots.find((entry) => entry.id === 'bot-orca')
  assert.ok(bot)
  assert.equal(bot?.chatScopeLabel, 'Home')
  assert.equal(bot?.chatUsageId, undefined)
  assert.equal(bot?.chatTokens, undefined)
  assert.equal(bot?.chatRounds?.clean, true)
  assert.equal(bot?.chatRounds?.total, 0)
  assert.equal(bot?.chatRounds?.rounds.length, 0)
  assert.equal(bot?.chatRounds?.lastContext, 0)
  assert.equal(bot?.chatRounds?.missCount, 0)
  assert.match(JSON.stringify(bot?.chatRounds), /"clean":true/)
  assert.equal(bot?.chatRounds?.rounds.some((round) => round.cacheMiss === true), false)
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(bot?.telemetryChat?.isHome, true)
  assert.equal(bot?.telemetryChat?.hasLocalTelemetry, true)
  assert.equal(bot?.latestChat?.sessionId, 'chat-handoff')
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'chat-handoff')
  assert.equal(bot?.recentNonHomeChat?.title, 'Team lead-3D: Item 112')
  assert.equal(bot?.recentNonHomeChat?.contextTokens, 50_900)
  assert.equal(bot?.recentNonHomeChat?.contextLimit, 200_000)
  assert.equal(bot?.recentNonHomeChat?.roundsCount, 3)
  assert.equal(bot?.hasLocalTelemetry, true)
  assert.equal(bot?.chatLastActivityAtMs, NOW - 10_000)
  assert.equal(bot?.lastActivityAtMs, NOW - 1_000)
  // Modelo/esforço vivos do Home continuam (pós-/clear não é modelo vazio).
  assert.equal(bot?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(bot?.effort, 'HIGH')
  assert.equal(bot?.modelContextLimit, 1_000_000)

  const session = bot?.activeWorkers.find((entry) => entry.kind === 'session')
  assert.ok(session)
  assert.equal(session?.chatId, 'chat-handoff')
  assert.equal(session?.rounds?.total, 3)
  assert.equal(session?.tokens?.input, 49_200)
  const worker = bot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_handoff')
  assert.ok(worker)
  assert.equal(worker?.rounds?.total, 64)
  assert.equal(worker?.tokens?.input, 275_000)
  assert.equal(worker?.cacheMisses, 2)
  // Sessão de chat de handoff (home: false) não é marcada como Home.
  assert.equal(session?.homeChat, undefined)
})

test('Item 121 (1): sessão da Home do bot recebe homeChat=true e chat de handoff não', () => {
  const homeSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'team-lead', id: 'bot-lead', name: 'Team lead-3D', agent: 'antigravity' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home',
        bot: 'Team lead-3D',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'antigravity' }]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-lead': [{ id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 1_000 }]
    }
  })
  const homeSession = homeSnap.bots[0]?.activeWorkers.find((entry) => entry.kind === 'session')
  assert.equal(homeSession?.homeChat, true)
  assert.equal(homeSession?.chatId, 'chat-home')

  const handoffSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'team-lead', id: 'bot-lead', name: 'Team lead-3D', agent: 'antigravity' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home',
        bot: 'Team lead-3D',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'antigravity' }]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-lead': [
        { id: 'chat-home', title: 'Home', home: true, lastActivityAt: NOW - 5_000 },
        {
          id: 'chat-handoff',
          title: 'Team lead-3D: Item 112',
          home: false,
          lastActivityAt: NOW - 1_000
        }
      ]
    }
  })
  const handoffSession = handoffSnap.bots[0]?.activeWorkers.find((entry) => entry.kind === 'session')
  assert.equal(handoffSession?.chatId, 'chat-handoff')
  assert.equal(handoffSession?.homeChat, undefined)
})

test('Item 121 (9): worker-delegation sai do remetente (dono do item) para o destinatário (bot do worker) com itemNumber', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'team-lead', id: 'bot-lead', name: 'Team lead-3D', agent: 'antigravity' }),
      record({ folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Team lead-3D': [
        item({
          number: 121,
          title: 'Remover redundâncias no card da Home',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_worker', state: 'working', startedAt: NOW - 20_000 }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_worker',
        taskId: 'task-worker',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-orca-dev',
        host: 'local',
        startedAt: NOW - 20_000
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-orca-dev',
        bot: 'Orca-Dev',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const edge = snap.edges.find((entry) => entry.kind === 'worker-delegation')
  assert.ok(edge, 'deveria existir handoff worker-delegation')
  assert.equal(edge?.fromBotId, 'bot-lead', 'remetente é o dono do item (Team lead-3D)')
  assert.equal(edge?.toBotId, 'bot-dev', 'destinatário é o bot que executa o worker (Orca-Dev)')
  assert.equal(edge?.itemNumber, 121)
  assert.equal(edge?.active, true)
})
