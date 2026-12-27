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

// --- Falsos positivos do cockpit: permissão, sessão viva, agente antigo e dispatch -------------

test('agente interrupted sem permissão vira ⚠ Erro, nunca 🔐 Permissão', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      { dispatchId: 'ctx_int', taskId: 'task-int', state: 'working', workspace: 'wt-int', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-int',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', interrupted: true }]
      }
    ],
    workerShows: {}
  })
  const worker = snap.bots[0].activeWorkers[0]
  assert.equal(worker.interrupted, true)
  assert.equal(worker.permissionBlocked, undefined)
  assert.equal(worker.state, 'working')
  assert.equal(worker.attentionKind, 'error')
})

test('worktree working com agente done não cria sessão nem força Executando', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-done',
        bot: 'Dev Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'done', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const bot = snap.bots[0]
  assert.equal(bot.activeWorkers.length, 0)
  assert.equal(bot.liveState, 'idle')
})

test('agente interrompido antigo não contamina o worker atual do mesmo worktree', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      { dispatchId: 'ctx_new', taskId: 'task-new', state: 'working', workspace: 'wt-new', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-new',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            toolName: 'bash',
            toolInput: 'git status',
            lastAssistantMessage: 'Rodando a suíte atual.',
            updatedAt: NOW
          },
          {
            state: 'interrupted',
            agentType: 'opencode',
            toolName: 'sleep',
            toolInput: 'execução antiga',
            lastAssistantMessage: 'Sessão antiga interrompida.',
            interrupted: true,
            updatedAt: NOW - 600_000
          }
        ]
      }
    ],
    workerShows: {}
  })
  const worker = snap.bots[0].activeWorkers[0]
  assert.equal(worker.toolName, 'bash')
  assert.equal(worker.toolInput, 'git status')
  assert.match(worker.lastMessage ?? '', /suíte atual/)
  assert.equal(worker.permissionBlocked, undefined)
  assert.equal(worker.interrupted, undefined)
})

test('dispatch completed/succeeded com reason informativo não marca o item como bloqueado', () => {
  const ctx = {
    now: NOW,
    showDoneHours: 24,
    activeDispatches: new Set<string>(),
    ownerEngine: 'opencode' as const,
    ownerBotName: 'Frontend Bot'
  }
  const completed = deriveStatus(
    item({
      number: 60,
      title: 'PR aberto',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_ok',
          state: 'completed',
          reason: 'PR aberto e aguardando review humano'
        }
      ]
    }),
    ctx
  )
  assert.equal(completed, 'in-progress')

  const succeededReason = deriveStatus(
    item({
      number: 61,
      title: 'Report informativo',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_ok2',
          state: 'succeeded',
          reason: 'relatório entregue sem falhas'
        }
      ]
    }),
    ctx
  )
  assert.notEqual(succeededReason, 'blocked')

  for (const state of ['stopped', 'evicted', 'abandoned', 'timeout', 'timed_out']) {
    const failed = deriveStatus(
      item({
        number: 62,
        title: `Dispatch ${state}`,
        status: 'in-progress',
        links: [{ kind: 'dispatch', ref: `ctx_${state}`, state }]
      }),
      ctx
    )
    assert.equal(failed, 'blocked', `estado ${state} deve bloquear`)
  }
})

// --- Novos comportamentos: ícones reais no grafo e bolinha vermelha de bloqueio -------------

test('buildItemTimeline preserva o ícone real do agente (claude/copilot/cursor/gemini/grok/kimi)', () => {
  const cases: { agent: string; icon: string }[] = [
    { agent: 'claude', icon: 'assets/agent-icons/openclaude.png' },
    { agent: 'copilot', icon: 'assets/agent-icons/copilot.png' },
    { agent: 'cursor', icon: 'assets/agent-icons/cursor.png' },
    { agent: 'gemini', icon: 'assets/agent-icons/gemini.png' },
    { agent: 'opencode', icon: 'assets/agent-icons/opencode.png' },
    { agent: 'antigravity', icon: 'assets/agent-icons/antigravity.png' },
    { agent: 'grok', icon: 'assets/agent-icons/grok.png' },
    { agent: 'kimi', icon: 'assets/agent-icons/kimi.png' },
    { agent: 'cline', icon: 'assets/agent-icons/cline.png' }
  ]
  for (const entry of cases) {
    const timeline = buildItemTimeline({
      item: item({
        number: 90,
        title: 'Grafo com ícone real',
        status: 'in-progress',
        links: [{ kind: 'dispatch', ref: 'ctx_icon', state: 'working' }]
      }),
      status: 'in-progress',
      stage: 'autor',
      nextStepLabel: 'Worker executando',
      ownerBotName: 'Frontend Bot',
      ownerEngine: 'opencode',
      workers: [{ dispatchId: 'ctx_icon', taskId: 't', state: 'working', agent: entry.agent }],
      worktrees: [],
      workerShows: {}
    })
    const workerNode = timeline.nodes.find((node) => node.kind === 'worker')
    assert.equal(workerNode?.agentIconSrc, entry.icon, `ícone de ${entry.agent}`)
  }
})

test('buildItemTimeline: agente desconhecido fica sem ícone (nunca opencode)', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 91,
      title: 'Agente desconhecido',
      status: 'in-progress',
      links: [{ kind: 'dispatch', ref: 'ctx_unknown', state: 'working' }]
    }),
    status: 'in-progress',
    stage: 'autor',
    nextStepLabel: 'Worker executando',
    ownerBotName: 'Frontend Bot',
    ownerEngine: 'opencode',
    workers: [{ dispatchId: 'ctx_unknown', taskId: 't', state: 'working', agent: 'misterioso' }],
    worktrees: [],
    workerShows: {}
  })
  const workerNode = timeline.nodes.find((node) => node.kind === 'worker')
  assert.equal(workerNode?.agentIconSrc, null)
})

test('buildItemTimeline: interrupted antigo não vira permissão no ramo de falha', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 92,
      title: 'Falha sem permissão',
      status: 'in-progress',
      links: [{ kind: 'dispatch', ref: 'ctx_fail', state: 'failed', reason: 'processo morreu' }]
    }),
    status: 'blocked',
    stage: 'autor',
    nextStepLabel: 'Revisar falha',
    ownerBotName: 'Frontend Bot',
    ownerEngine: 'opencode',
    workers: [{ dispatchId: 'ctx_fail', taskId: 't', state: 'failed', workspace: 'wt-fail' }],
    worktrees: [
      {
        worktreeId: 'wt-fail',
        bot: 'Frontend Bot',
        status: 'working',
        agents: [{ state: 'idle', agentType: 'opencode', interrupted: true }]
      }
    ],
    workerShows: {}
  })
  const failure = timeline.nodes.find((node) => node.kind === 'failure-branch')
  assert.equal(failure?.badge, 'Erro')
  assert.notEqual(failure?.badge, 'Permissão')
})

test('liveStateFor: worker com atenção de erro deixa a bolinha do bot vermelha (blocked)', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      { dispatchId: 'ctx_int', taskId: 'task-int', state: 'working', workspace: 'wt-int', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-int',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', interrupted: true }]
      }
    ],
    workerShows: {}
  })
  assert.equal(snap.bots[0].liveState, 'blocked')
})

test('liveStateFor: permissão bloqueada deixa o bot em blocked, antes de working', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      { dispatchId: 'ctx_perm', taskId: 'task-perm', state: 'working', workspace: 'wt-perm', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-perm',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'permission',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  assert.equal(snap.bots[0].activeWorkers[0].state, 'waiting')
  assert.equal(snap.bots[0].liveState, 'blocked')
})

test('liveStateFor: item em status blocked deixa o bot vermelho; needs-you ainda vence', () => {
  const blockedSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 93,
          title: 'Dispatch falhou',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_bad', state: 'failed' }]
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(blockedSnap.items[0].status, 'blocked')
  assert.equal(blockedSnap.bots[0].liveState, 'blocked')

  const needsYouSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 94,
          title: 'Falha mais decisão humana',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_bad2', state: 'failed' }]
        }),
        item({ number: 95, title: 'Decidir agora', status: 'needs-you', question: 'Qual?' })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(needsYouSnap.bots[0].liveState, 'needs-you')
})
