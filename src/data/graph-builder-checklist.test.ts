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

/** Espelha `staleHint` de `panel-frame.ts`: silêncio só após 3 min em PTY, nunca estruturado. */
function semSaida(
  worker: { state: string; lastOutputAtMs?: number; structuredHostOwned?: boolean },
  now: number
): boolean {
  if (worker.structuredHostOwned === true) return false
  return worker.state === 'working' && Boolean(worker.lastOutputAtMs) && now - (worker.lastOutputAtMs ?? 0) > 180_000
}

function checklistForTest(
  label: string,
  updatedAtMs: number,
  options: { steps?: boolean; titleFill?: number } = {}
): SessionTaskChecklist {
  const fill = options.titleFill ?? 52
  const steps =
    options.steps === false
      ? undefined
      : Array.from({ length: 12 }, (_, index) => ({
          title: `${label} etapa ${index + 1} ${'x'.repeat(fill)}`.slice(0, 80),
          status:
            index === 0
              ? ('done' as const)
              : index === 1
                ? ('in_progress' as const)
                : ('pending' as const)
        }))
  return {
    done: 1,
    total: 12,
    currentTitle: `${label} atual`,
    ...(steps ? { steps } : {}),
    ...(options.steps === false ? { summaryOnly: true } : {}),
    updatedAtMs,
    source: 'update_steps'
  }
}

function minimalItemForTasks(
  number: number,
  overrides: Partial<TaskFlowItem> & { tasks?: SessionTaskChecklist } = {}
): TaskFlowItem {
  return {
    number,
    title: `Item ${number}`,
    ownerBotId: 'bot-active',
    ownerBotName: 'Active Bot',
    currentStage: 'spec',
    nextStepLabel: 'Aguardando',
    status: 'planned',
    progressPct: 0,
    linkedDispatches: [],
    updatedAtMs: NOW - number * 1_000,
    ...overrides
  }
}

function minimalWorkerForTasks(
  dispatchId: string,
  overrides: Partial<WorkerExecution> & { tasks?: SessionTaskChecklist } = {}
): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    parentBotId: 'bot-active',
    parentBotName: 'Active Bot',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode',
    host: 'Local',
    workspaceLabel: 'wt',
    state: 'working',
    startedAtMs: NOW,
    ...overrides
  }
}

function minimalSnapshotForTasks(
  overrides: Partial<TelemetrySnapshot> & { bots?: BotNode[]; items?: TaskFlowItem[] } = {}
): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 0,
    bots: overrides.bots ?? [],
    sessionBots: {},
    items: overrides.items ?? [],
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

function activeBotForTasks(
  homeTasks: SessionTaskChecklist,
  recentTasks: SessionTaskChecklist,
  workers: WorkerExecution[]
): BotNode {
  return {
    id: 'bot-active',
    folder: 'active-bot',
    name: 'Active Bot',
    roleLabel: 'Bot ativo',
    agent: 'opencode',
    modelLabel: 'OpenCode',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#203040',
    liveState: 'working',
    activeChatsCount: 1,
    activeWorkers: workers,
    openItemsCount: 1,
    needsYouCount: 0,
    homeTasks,
    recentNonHomeChat: {
      sessionId: 'chat-new',
      chatId: 'chat-new',
      roundsCount: 1,
      isActive: true,
      isRunning: true,
      status: 'active',
      tasks: recentTasks
    }
  }
}

test('item 151: teto global de 32 KiB preserva checklists ativos/recentes e rebaixa os demais para summaryOnly', () => {
  const activeWorker = minimalWorkerForTasks('ctx-run', {
    tasks: checklistForTest('worker ativo', NOW - 1_000)
  })
  const idleWorker = minimalWorkerForTasks('ctx-idle', {
    state: 'waiting',
    startedAtMs: NOW - 500_000,
    tasks: checklistForTest('worker antigo', NOW - 900_000_000)
  })
  const activeItem = minimalItemForTasks(1, {
    status: 'needs-you',
    updatedAtMs: NOW - 500,
    tasks: checklistForTest('item ativo', NOW - 500)
  })
  const oldItems: TaskFlowItem[] = Array.from({ length: 40 }, (_, index) =>
    minimalItemForTasks(100 + index, {
      status: index % 2 === 0 ? 'done' : 'planned',
      updatedAtMs: NOW - 400_000_000 - index * 1_000,
      tasks: checklistForTest(`antigo ${index}`, NOW - 400_000_000 - index * 1_000)
    })
  )
  const snapshot = minimalSnapshotForTasks({
    bots: [
      activeBotForTasks(
        checklistForTest('home ativa', NOW),
        checklistForTest('chat paralelo ativo', NOW - 100),
        [activeWorker, idleWorker]
      )
    ],
    items: [activeItem, ...oldItems]
  })
  const beforeBytes = taskChecklistBlockBytes(snapshot)
  assert.ok(beforeBytes > MAX_TASK_CHECKLIST_BLOCK_BYTES, `fixture precisa exceder 32 KiB (${beforeBytes})`)

  const enforced = enforceTaskChecklistBudget(snapshot)
  const afterBytes = taskChecklistBlockBytes(enforced)
  assert.ok(afterBytes <= MAX_TASK_CHECKLIST_BLOCK_BYTES, `bloco deve caber em 32 KiB (${afterBytes})`)
  assert.ok(afterBytes < beforeBytes)
  // Entrada original não é mutada pelo helper.
  assert.equal(taskChecklistBlockBytes(snapshot), beforeBytes)
  assert.equal(snapshot.items[1]?.tasks?.summaryOnly, undefined)

  const activeBot = enforced.bots[0]
  assert.equal(activeBot?.homeTasks?.steps?.length, 12)
  assert.equal(activeBot?.homeTasks?.summaryOnly, undefined)
  assert.equal(activeBot?.recentNonHomeChat?.tasks?.steps?.length, 12)
  assert.equal(activeBot?.recentNonHomeChat?.tasks?.summaryOnly, undefined)
  const worker = activeBot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx-run')
  assert.equal(worker?.tasks?.steps?.length, 12)
  assert.equal(worker?.tasks?.summaryOnly, undefined)
  const activeItemOut = enforced.items.find((item) => item.number === 1)
  assert.equal(activeItemOut?.tasks?.steps?.length, 12)
  assert.equal(activeItemOut?.tasks?.summaryOnly, undefined)

  const demoted = enforced.items.filter(
    (item) => item.number >= 100 && item.tasks?.summaryOnly === true
  )
  assert.ok(demoted.length > 0, 'itens antigos devem ser rebaixados para resumo leve')
  for (const item of demoted) {
    assert.equal(item.tasks?.done, 1)
    assert.equal(item.tasks?.total, 12)
    assert.equal(typeof item.tasks?.currentTitle, 'string')
    assert.equal(item.tasks?.steps, undefined)
    assert.equal(item.tasks?.truncated, undefined)
    assert.equal(item.tasks?.source, 'update_steps')
    assert.equal(typeof item.tasks?.updatedAtMs, 'number')
  }

  // Se nem todos os resumos leves couberem em 32 KiB, remove os de menor prioridade.
  const excessiveSummaries = minimalSnapshotForTasks({
    bots: [
      activeBotForTasks(
        checklistForTest('home ativa', NOW, { steps: false }),
        checklistForTest('chat ativo', NOW, { steps: false }),
        []
      )
    ],
    items: [
      minimalItemForTasks(1, {
        status: 'needs-you',
        tasks: checklistForTest('ativo', NOW, { steps: false })
      }),
      ...Array.from({ length: 260 }, (_, index) =>
        minimalItemForTasks(1_000 + index, {
          status: 'done',
          tasks: {
            ...checklistForTest(`resumo ${index}`, NOW - 10_000_000 - index, { steps: false }),
            currentTitle: `${`resumo ${index} `.repeat(10)}`.slice(0, 80)
          }
        })
      )
    ]
  })
  assert.ok(
    taskChecklistBlockBytes(excessiveSummaries) > MAX_TASK_CHECKLIST_BLOCK_BYTES,
    'resumos leves também precisam exceder o teto no cenário de remoção'
  )
  const pruned = enforceTaskChecklistBudget(excessiveSummaries)
  assert.ok(taskChecklistBlockBytes(pruned) <= MAX_TASK_CHECKLIST_BLOCK_BYTES)
  assert.equal(pruned.bots[0]?.homeTasks?.summaryOnly, true)
  assert.equal(pruned.items[0]?.tasks?.summaryOnly, true)
  assert.ok(pruned.items.filter((item) => item.number >= 1_000 && !item.tasks).length > 0)
})

test('item 151: compactSnapshotToByteBudget mantém garantia dura <= 256 KiB com carga pesada de checklists', () => {
  const heavyChecklists: TaskFlowItem[] = Array.from({ length: 520 }, (_, index) =>
    minimalItemForTasks(2_000 + index, {
      status: index < 3 ? 'in-progress' : 'planned',
      updatedAtMs: NOW - index * 500,
      tasks: checklistForTest(`checklist ${index}`, NOW - index * 500, {
        titleFill: 64
      })
    })
  )
  const snapshot = minimalSnapshotForTasks({
    bots: [
      activeBotForTasks(
        checklistForTest('home pesada', NOW, { titleFill: 64 }),
        checklistForTest('chat pesado', NOW - 1, { titleFill: 64 }),
        [
          minimalWorkerForTasks('ctx-heavy', {
            tasks: checklistForTest('worker pesado', NOW - 2, { titleFill: 64 })
          })
        ]
      )
    ],
    items: heavyChecklists
  })
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > MAX_POST_BYTES, `fixture de checklists precisa exceder 256 KiB (${rawBytes})`)
  const result = compactSnapshotToByteBudget(snapshot, MAX_POST_BYTES)
  assert.equal(result.withinBudget, true)
  assert.equal(result.compacted, true)
  assert.ok(result.bytes <= MAX_POST_BYTES)
  assert.ok(result.bytes <= SAFE_SNAPSHOT_BYTES)
  assert.equal(utf8ByteLength(JSON.stringify(result.snapshot)), result.bytes)
  assert.ok(taskChecklistBlockBytes(result.snapshot) <= MAX_TASK_CHECKLIST_BLOCK_BYTES)
  assert.equal(result.snapshot.bots.length, 1)
  const allChecklists = [
    result.snapshot.bots[0]?.homeTasks,
    result.snapshot.bots[0]?.recentNonHomeChat?.tasks,
    ...(result.snapshot.bots[0]?.activeWorkers ?? []).map((worker) => worker.tasks),
    ...result.snapshot.items.map((item) => item.tasks)
  ].filter((checklist): checklist is SessionTaskChecklist => Boolean(checklist))
  assert.ok(allChecklists.length > 0)
  for (const checklist of allChecklists) {
    assert.equal(checklist.steps, undefined, 'checklists precisam ser rebaixados antes de degradar o essencial')
    assert.equal(checklist.summaryOnly, true)
    assert.ok(checklist.done >= 0 && checklist.total >= 0)
  }
  assert.ok(result.snapshot.items.length > 0)
})

test('item 151: buildSnapshot propaga homeTasks, chat paralelo, worker e item priorizando execução em andamento', () => {
  const workerSessionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const homeTasks = checklistForTest('home', NOW - 300)
  const parallelTasks = checklistForTest('paralelo', NOW - 200)
  const workerTasks = checklistForTest('worker em andamento', NOW - 100)
  const idleSessionTasks = checklistForTest('sessao mais nova ociosa', NOW)
  const oldSessionTasks = checklistForTest('sessao antiga', NOW - 500)
  const localUsage: LocalUsageSnapshot = {
    chatTokens: {},
    chatRounds: {},
    dispatches: {},
    itemsByUid: {},
    itemsByKey: {},
    sessionTasks: {
      'home-a': homeTasks,
      'chat-p': parallelTasks,
      [workerSessionId]: workerTasks,
      'sess-idle': idleSessionTasks,
      'sess-old': oldSessionTasks
    }
  }
  const snapshot = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'bot-a', id: 'bot-a', name: 'Bot A', agent: 'opencode' }),
      record({ folder: 'bot-b', id: 'bot-b', name: 'Bot B', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'bot-a': [
        item({
          number: 1,
          title: 'Item com worker rodando',
          status: 'in-progress',
          chat: { id: 'sess-idle', title: 'Chat ocioso' },
          updatedAt: NOW - 1_000,
          links: [
            {
              kind: 'dispatch',
              ref: 'ctx-run',
              state: 'working',
              startedAt: NOW - 2_000
            }
          ]
        }),
        item({
          number: 2,
          title: 'Item sem worker com sessão',
          status: 'planned',
          chat: { id: 'sess-old', title: 'Chat antigo' },
          updatedAt: NOW - 500
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx-run',
        taskId: 'task-run',
        state: 'working',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-run',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-run',
        bot: 'Bot A',
        branch: 'feat/tasks',
        displayName: 'feat/tasks',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: workerSessionId,
            startedAt: NOW - 2_000
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-a': [
        { id: 'home-a', title: 'Home', home: true, lastActivityAt: NOW - 1_000 },
        { id: 'chat-p', title: 'Chat paralelo', home: false, lastActivityAt: NOW - 500 }
      ],
      'bot-b': [{ id: 'home-b', title: 'Home', home: true, lastActivityAt: NOW - 1_000 }]
    },
    localUsage
  })
  const botA = snapshot.bots.find((bot) => bot.id === 'bot-a')
  const botB = snapshot.bots.find((bot) => bot.id === 'bot-b')
  assert.equal(botA?.homeTasks?.currentTitle, 'home atual')
  assert.equal(botA?.homeTasks?.steps?.length, 12)
  assert.equal(botA?.recentNonHomeChat?.tasks?.currentTitle, 'paralelo atual')
  assert.equal(botA?.recentNonHomeChat?.tasks?.steps?.length, 12)
  assert.equal(botB?.homeTasks, undefined, 'Home sem checklist ou pós-/clear fica sem homeTasks')
  const worker = botA?.activeWorkers.find((entry) => entry.dispatchId === 'ctx-run')
  assert.equal(worker?.tasks?.currentTitle, 'worker em andamento atual')
  const item1 = snapshot.items.find((entry) => entry.number === 1)
  const item2 = snapshot.items.find((entry) => entry.number === 2)
  assert.equal(
    item1?.tasks?.currentTitle,
    'worker em andamento atual',
    'execução em andamento vence sessão ociosa mais recente'
  )
  assert.equal(item2?.tasks?.currentTitle, 'sessao antiga atual')
})

test('Item 178: item.lastActivityAtMs acompanha worker/tool recente e currentTool só existe para worker rodando (<=90)', () => {
  const longCommand = `npx vitest run src/panel-frame-${'very-long-segment-'.repeat(8)}.test.ts --watch`
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-dev', name: 'Dev Bot', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: {
      'Dev Bot': [
        item({
          number: 301,
          title: 'Item aberto com worker recente',
          status: 'in-progress',
          updatedAt: NOW - 30 * 60_000,
          links: [
            { kind: 'dispatch', ref: 'ctx_run', state: 'working', startedAt: NOW - 40_000 },
            { kind: 'dispatch', ref: 'ctx_blocked', state: 'waiting', startedAt: NOW - 60_000 }
          ]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_run',
        taskId: 'task-run',
        state: 'working',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-run',
        host: 'local',
        startedAt: NOW - 40_000
      },
      {
        dispatchId: 'ctx_blocked',
        taskId: 'task-blocked',
        state: 'blocked',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-blocked',
        host: 'local',
        startedAt: NOW - 60_000
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-run',
        bot: 'Dev Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            updatedAt: NOW - 2_000,
            startedAt: NOW - 40_000,
            toolName: 'bash',
            toolInput: longCommand
          }
        ]
      },
      {
        worktreeId: 'wt-blocked',
        bot: 'Dev Bot',
        hostId: 'local',
        status: 'permission',
        agents: [
          {
            state: 'permission',
            agentType: 'opencode',
            updatedAt: NOW - 5_000,
            startedAt: NOW - 60_000,
            toolName: 'read',
            toolInput: 'src/a.ts'
          }
        ]
      }
    ],
    workerShows: {}
  })
  const item301 = snap.items.find((entry) => entry.number === 301)
  assert.ok(item301)
  // Evento do board antigo (30m), mas worker/tool recentes mantêm o rodapé vivo.
  assert.equal(item301?.updatedAtMs, NOW - 30 * 60_000)
  assert.equal(item301?.lastActivityAtMs, NOW - 2_000)
  const runWorker = snap.bots[0]?.activeWorkers.find((worker) => worker.dispatchId === 'ctx_run')
  const blockedWorker = snap.bots[0]?.activeWorkers.find(
    (worker) => worker.dispatchId === 'ctx_blocked'
  )
  assert.ok(runWorker?.currentTool?.startsWith('Terminal · npx vitest run'))
  assert.equal((runWorker?.currentTool ?? '').length <= 90, true)
  assert.equal(blockedWorker?.currentTool, undefined)

  const heavyItems = Array.from({ length: 70 }, (_, index) =>
    item({
      number: 400 + index,
      title: `Item pesado ${index}`,
      status: 'in-progress',
      description: 'Detalhe longo '.repeat(90),
      doneMeans: 'Critério longo '.repeat(120),
      links: [{ kind: 'dispatch', ref: `ctx_heavy_${index}`, state: 'working' }]
    })
  )
  const compactSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })],
    botMeta: [{ id: 'bot-dev', name: 'Dev Bot', agent: 'opencode', hostKind: 'local' }],
    itemsByBotName: { 'Dev Bot': heavyItems },
    workers: Array.from({ length: 12 }, (_, index) => ({
      dispatchId: `ctx_heavy_${index}`,
      taskId: `task-heavy-${index}`,
      state: 'working',
      liveness: 'live',
      agent: 'opencode',
      workspace: `wt-heavy-${index}`,
      host: 'local',
      startedAt: NOW - 20_000
    })),
    worktrees: Array.from({ length: 12 }, (_, index) => ({
      worktreeId: `wt-heavy-${index}`,
      bot: 'Dev Bot',
      hostId: 'local',
      status: 'working',
      agents: [
        {
          state: 'working',
          agentType: 'opencode',
          updatedAt: NOW - 1_000,
          startedAt: NOW - 20_000,
          toolName: 'bash',
          toolInput: longCommand
        }
      ]
    })),
    workerShows: {}
  })
  const compacted = compactSnapshotToByteBudget(compactSnap, 256 * 1024)
  assert.equal(compacted.withinBudget, true)
  assert.equal(compacted.bytes <= 256 * 1024, true)
  for (const worker of compacted.snapshot.bots.flatMap((bot) => bot.activeWorkers)) {
    assert.equal(worker.currentTool === undefined || worker.currentTool.length <= 90, true)
  }
})

test('Item 177: worker-show completed/finishedAt normaliza worker ativo para succeeded no snapshot', () => {
  const base = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots,
    botMeta: [],
    itemsByBotName,
    workers: [
      {
        dispatchId: 'ctx_live',
        taskId: 'task-live',
        state: 'ready',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-1',
        host: 'local'
      }
    ],
    worktrees,
    workerShows: {}
  })
  const baseWorker = base.bots.flatMap((bot) => bot.activeWorkers).find((w) => w.dispatchId === 'ctx_live')
  assert.equal(baseWorker?.state, 'working')

  const finished = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots,
    botMeta: [],
    itemsByBotName,
    workers: [
      {
        dispatchId: 'ctx_live',
        taskId: 'task-live',
        state: 'ready',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-1',
        host: 'local'
      }
    ],
    worktrees,
    workerShows: {
      ctx_live: {
        dispatchId: 'ctx_live',
        dispatchStatus: 'completed',
        workerState: 'succeeded',
        finishedAtMs: NOW - 1_000
      }
    }
  })
  const worker = finished.bots.flatMap((bot) => bot.activeWorkers).find((w) => w.dispatchId === 'ctx_live')
  assert.ok(worker)
  assert.equal(worker?.state, 'succeeded')
})

test('Item 181 isolamento: dois workers na mesma worktree mantêm taskTitle real e silêncio próprio', () => {
  const startedA = NOW - 22 * 60_000
  const startedB = NOW - 60_000
  const localUsage: LocalUsageSnapshot = {
    sessionModels: {},
    chatTokens: {},
    chatRounds: {},
    dispatches: {
      ctx_180a: {
        dispatchId: 'ctx_180a',
        dispatchedAtMs: startedA,
        completedAtMs: NOW - 30_000,
        timingStatus: 'completed',
        workerState: 'succeeded',
        taskTitle: 'Item 180 Frente A: dados e isolamento'
      },
      ctx_180b: {
        dispatchId: 'ctx_180b',
        dispatchedAtMs: startedB,
        timingStatus: 'running',
        workerState: 'working',
        taskTitle: 'Item 180 Frente B: tooltip e gantt'
      }
    },
    itemsByUid: {},
    itemsByKey: {}
  }
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      {
        dispatchId: 'ctx_180a',
        taskId: 'task-180a',
        state: 'succeeded',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-180-focus',
        host: 'local',
        startedAt: startedA,
        finishedAt: NOW - 30_000
      },
      {
        dispatchId: 'ctx_180b',
        taskId: 'task-180b',
        state: 'working',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-180-focus',
        host: 'local',
        startedAt: startedB
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-180-focus',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        displayName: 'worker-focus',
        branch: 'item180-worker-focus',
        lastOutputAt: startedA,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            taskTitle: 'worker-focus',
            startedAt: startedA,
            updatedAt: startedA
          }
        ]
      }
    ],
    workerShows: {},
    localUsage
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-fe')
  const workerA = bot?.activeWorkers.find((worker) => worker.dispatchId === 'ctx_180a')
  const workerB = bot?.activeWorkers.find((worker) => worker.dispatchId === 'ctx_180b')
  assert.ok(workerA)
  assert.ok(workerB)
  assert.equal(workerA?.title, 'Frente A: dados e isolamento')
  assert.equal(workerA?.fullTitle, 'Frente A: dados e isolamento')
  assert.equal(workerB?.title, 'Frente B: tooltip e gantt')
  assert.equal(workerB?.fullTitle, 'Frente B: tooltip e gantt')
  assert.equal(workerA?.title?.includes('worker-focus'), false)
  assert.equal(workerB?.title?.includes('worker-focus'), false)
  assert.equal(workerB?.startedAtMs, startedB)
  assert.equal(workerB?.lastOutputAtMs, startedB)
  assert.equal(semSaida(workerB as NonNullable<typeof workerB>, NOW), false)
})
