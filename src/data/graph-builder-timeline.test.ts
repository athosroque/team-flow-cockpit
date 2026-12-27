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

// --- PR estruturado (bug `PR [object Object]`) -----------------------------------------

function snapshotForItems(rawItems: RawItem[]): ReturnType<typeof buildSnapshot> {
  return buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: { 'Frontend Bot': rawItems },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
}

// --- Grafo vertical ramificado (Opção 2) ------------------------------------------------

const timelineBots = [
  record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
]

function timelineSnapshot(): ReturnType<typeof buildSnapshot> {
  return buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: timelineBots,
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 70,
          title: 'Grafo ramificado',
          status: 'in-progress',
          createdAt: NOW - 50_000,
          links: [
            {
              kind: 'dispatch',
              ref: 'ctx_new',
              state: 'failed',
              reason: 'insufficient credits',
              startedAt: NOW - 1_000,
              settledAt: NOW - 500
            },
            {
              kind: 'dispatch',
              ref: 'ctx_old',
              state: 'completed',
              startedAt: NOW - 30_000,
              settledAt: NOW - 20_000
            },
            {
              kind: 'pr',
              pr: {
                number: 777,
                ref: 'acme/repo#777',
                state: 'open',
                checks: 'pending',
                worktreeId: 'wt-pr::/home/user/src/host-api-bot-open'
              }
            }
          ]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_old',
        taskId: 'task-old',
        state: 'completed',
        agent: 'opencode',
        workspace: 'wt-old',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-old',
        bot: 'Frontend Bot',
        hostId: 'local',
        displayName: 'feat/old',
        branch: 'feat/old',
        agents: []
      }
    ],
    workerShows: {}
  })
}

test('timelineNodes: dono primeiro e workers em ordem cronológica', () => {
  const snap = timelineSnapshot()
  const entry = snap.items.find((candidate) => candidate.number === 70)
  assert.ok(entry)
  const nodes = entry?.timelineNodes ?? []
  assert.ok(nodes.length >= 5)
  assert.equal(nodes[0].kind, 'owner')
  assert.equal(nodes[0].title, 'Frontend Bot · OpenCode Go')
  assert.equal(nodes[0].badge, 'Spec')
  assert.equal(nodes[0].timestampMs, NOW - 50_000)
  const workerIds = nodes.filter((node) => node.kind === 'worker').map((node) => node.dispatchId)
  assert.deepEqual(workerIds, ['ctx_old', 'ctx_new'])
  assert.equal(entry?.createdAtMs, NOW - 50_000)
})

test('timelineNodes: workspace recuperado de worker encerrado e host Local', () => {
  const entry = timelineSnapshot().items.find((candidate) => candidate.number === 70)
  const old = entry?.timelineNodes?.find((node) => node.dispatchId === 'ctx_old')
  assert.equal(old?.workspaceId, 'wt-old')
  assert.equal(old?.workspaceLabel, 'feat/old')
  assert.equal(old?.worktreeBranch, 'feat/old')
  assert.equal(old?.host, 'Local')
  assert.equal(old?.hostDetail, undefined)
  assert.equal(old?.badge, 'Concluído')
  assert.equal(entry?.linkedWorkspaceId, 'wt-old')
  assert.equal(entry?.linkedWorkspaceLabel, 'feat/old')
  assert.equal(entry?.linkedWorkspaceHostId, 'local')
})

test('timelineNodes: ramo tracejado de falha diferencia 💳 Sem crédito de ⚠ Erro', () => {
  const entry = timelineSnapshot().items.find((candidate) => candidate.number === 70)
  const failure = entry?.timelineNodes?.find((node) => node.kind === 'failure-branch')
  assert.ok(failure)
  assert.equal(failure?.title, '💳 Sem crédito')
  assert.equal(failure?.dispatchId, 'ctx_new')
  assert.match(failure?.subtitle ?? '', /insufficient credits/)
  assert.equal(failure?.badge, 'Crédito')
  assert.ok(
    (entry?.timelineNodes ?? []).indexOf(failure!) >
      (entry?.timelineNodes ?? []).findIndex((node) => node.dispatchId === 'ctx_new'),
    'ramo de falha vem logo após o worker que falhou'
  )

  const errorEntry = snapshotForItems([
    item({
      number: 72,
      title: 'Falha genérica',
      status: 'in-progress',
      links: [
        { kind: 'dispatch', ref: 'ctx_err', state: 'failed', reason: 'OOM', startedAt: NOW - 1 }
      ]
    })
  ]).items[0]
  const errorBranch = errorEntry.timelineNodes?.find((node) => node.kind === 'failure-branch')
  assert.equal(errorBranch?.title, '⚠ Falha no dispatch')
  assert.equal(errorBranch?.badge, 'Erro')

  const permEntry = snapshotForItems([
    item({
      number: 73,
      title: 'Permissão',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_perm2',
          state: 'stopped',
          reason: 'permission denied ao rodar comando',
          startedAt: NOW - 1
        }
      ]
    })
  ]).items[0]
  const permBranch = permEntry.timelineNodes?.find((node) => node.kind === 'failure-branch')
  assert.equal(permBranch?.title, '🔐 Permissão')
})

test('timelineNodes: nó final de PR com link e de estágio sem PR', () => {
  const entry = timelineSnapshot().items.find((candidate) => candidate.number === 70)
  const prNode = entry?.timelineNodes?.find((node) => node.kind === 'pr')
  assert.equal(prNode?.title, 'PR #777 · Aberto')
  assert.equal(prNode?.badge, 'PR ↗')
  assert.equal(prNode?.prUrl, 'https://github.com/acme/repo/pull/777')

  const staged = snapshotForItems([
    item({
      number: 74,
      title: 'Auditar envelope',
      status: 'in-progress',
      assignee: { kind: 'bot', botId: 'bot-aud', name: 'Review Bot' },
      links: []
    })
  ]).items.find((candidate) => candidate.number === 74)
  const stageNode = staged?.timelineNodes?.find((node) => node.kind === 'stage')
  assert.equal(stageNode?.kind, 'stage')
  assert.equal(stageNode?.title, '2·Revisão')
  assert.equal(stageNode?.badge, '2·REV')
})

test('workspace recuperado via links[].pr.worktreeId mesmo sem worker ativo', () => {
  const entry = snapshotForItems([
    item({
      number: 71,
      title: 'Workspace recuperado do PR',
      status: 'waiting',
      links: [
        {
          kind: 'pr',
          pr: {
            number: 970,
            ref: 'acme/repo#970',
            state: 'open',
            worktreeId: '970e50cd-abc::/home/user/src/host-api-bot-open'
          }
        }
      ]
    })
  ]).items[0]
  assert.equal(entry.linkedWorkspaceId, '970e50cd-abc')
  assert.equal(entry.linkedWorkspaceLabel, 'host-api-bot-open')
  const workerNode = entry.timelineNodes?.find((node) => node.kind === 'worker')
  assert.equal(workerNode, undefined)
})

test('buildItemTimeline devolve nós e workspace mais recente sem depender do snapshot', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 75,
      title: 'Direto',
      status: 'in-progress',
      createdAt: NOW - 10,
      links: [{ kind: 'dispatch', ref: 'ctx_x', state: 'working', startedAt: NOW - 5 }]
    }),
    status: 'in-progress',
    stage: 'autor',
    nextStepLabel: 'Worker ctx_x executando',
    ownerBotName: 'Frontend Bot',
    ownerEngine: 'opencode',
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(timeline.nodes[0].kind, 'owner')
  assert.equal(timeline.nodes[1].kind, 'worker')
  assert.equal(timeline.linkedWorkspaceId, undefined)
})

// --- Esteira: STATUS (Opção A) e ABERTO HÁ ----------------------------------------------

test('taskStatusPillLabel: Opção A legível alinhada à legenda', () => {
  assert.equal(taskStatusPillLabel('needs-you'), '? Precisa de você')
  assert.equal(taskStatusPillLabel('needs_you'), '? Precisa de você')
  assert.equal(taskStatusPillLabel('blocked'), '● Erro')
  assert.equal(taskStatusPillLabel('in-progress'), '● Ativo')
  assert.equal(taskStatusPillLabel('reviewing'), '● Revisão')
  assert.equal(taskStatusPillLabel('waiting'), '● Aguard.')
  assert.equal(taskStatusPillLabel('planned'), '○ Planej.')
  assert.equal(taskStatusPillLabel('done'), '● Feito')
})

test('formatAgeCompact: <1m, minutos, horas (até 72h) e dias', () => {
  assert.equal(formatAgeCompact(NOW - 20_000, NOW), '<1m')
  assert.equal(formatAgeCompact(NOW - 12 * 60_000, NOW), '12m')
  assert.equal(formatAgeCompact(NOW - 9 * 3_600_000, NOW), '9h')
  assert.equal(formatAgeCompact(NOW - 32 * 3_600_000, NOW), '32h')
  assert.equal(formatAgeCompact(NOW - 7 * 24 * 3_600_000, NOW), '7d')
  assert.equal(formatAgeCompact(undefined, NOW), '')
})

test('ageBand: fresco <24h, médio 24h–72h e antigo >=72h', () => {
  assert.equal(ageBand(NOW - 3 * 3_600_000, NOW), 'fresh')
  assert.equal(ageBand(NOW - 30 * 3_600_000, NOW), 'medium')
  assert.equal(ageBand(NOW - 96 * 3_600_000, NOW), 'old')
  assert.equal(ageBand(undefined, NOW), 'none')
})

// --- Grafo: workers, falhas, PR e colapso ------------------------------------------------

function timelineNodesFor(rawItems: RawItem[], workers: RawWorker[] = []): ItemTimelineNode[] {
  return snapshotForItems(rawItems).items[0].timelineNodes ?? []
}

test('worker no grafo usa título real da tarefa, tempo e não repete o status no subtítulo', () => {
  const nodes = timelineNodesFor([
    item({
      number: 80,
      title: 'Tarefa com título',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_title',
          state: 'completed',
          title: 'Implementar card da PDP',
          startedAt: NOW - 5_000,
          settledAt: NOW - 1_000
        }
      ]
    })
  ])
  const worker = nodes.find((node) => node.kind === 'worker')
  assert.equal(worker?.taskTitle, 'Implementar card da PDP')
  assert.match(worker?.subtitle ?? '', /Implementar card da PDP/)
  assert.equal(worker?.badge, 'Concluído')
  assert.doesNotMatch(worker?.subtitle ?? '', /Concluído/)
  assert.equal(worker?.timestampMs, NOW - 5_000)
})

test('worker no grafo usa report.subject quando não há title', () => {
  const nodes = timelineNodesFor([
    item({
      number: 81,
      title: 'Tarefa via report',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_report',
          state: 'working',
          report: { subject: 'Rodar testes do envelope' },
          startedAt: NOW - 2_000
        }
      ]
    })
  ])
  const worker = nodes.find((node) => node.kind === 'worker')
  assert.equal(worker?.taskTitle, 'Rodar testes do envelope')
})

test('worker stopped vira Interrompido e daemon ruidoso é humanizado com raw preservado', () => {
  const nodes = timelineNodesFor([
    item({
      number: 82,
      title: 'Sessão encerrada',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_evict',
          state: 'stopped',
          reason: 'agent session eviction failed at daemon Abandoned by coordinator',
          startedAt: NOW - 3_000
        }
      ]
    })
  ])
  const worker = nodes.find((node) => node.kind === 'worker')
  assert.equal(worker?.badge, 'Interrompido')
  const failure = nodes.find((node) => node.kind === 'failure-branch')
  assert.equal(failure?.title, '⚠ Interrompido')
  assert.equal(failure?.subtitle, 'Sessão encerrada pelo coordenador')
  assert.match(failure?.reasonRaw ?? '', /eviction failed/)
})

test('humanizeFailureReason traduz eviction e mantém outros motivos resumidos', () => {
  assert.equal(
    humanizeFailureReason('agent session eviction failed: Abandoned by GLaDOS'),
    'Sessão encerrada pelo coordenador'
  )
  assert.equal(humanizeFailureReason('insufficient credits'), 'insufficient credits')
  assert.equal(humanizeFailureReason(undefined), '')
})

test('nó de PR traduz checks para pt-BR e mantém um único PR ↗ no badge', () => {
  const nodes = timelineNodesFor([
    item({
      number: 83,
      title: 'PR checks',
      status: 'waiting',
      links: [
        {
          kind: 'pr',
          pr: { number: 900, ref: 'acme/repo#900', state: 'open', checks: 'pending' }
        }
      ]
    })
  ])
  const pr = nodes.find((node) => node.kind === 'pr')
  assert.equal(pr?.badge, 'PR ↗')
  assert.match(pr?.subtitle ?? '', /checks: pendentes/)
  const mergedNodes = timelineNodesFor([
    item({
      number: 84,
      title: 'PR mergeado com check residual',
      status: 'done',
      links: [
        {
          kind: 'pr',
          pr: { number: 901, ref: 'acme/repo#901', state: 'MERGED', checks: 'pending' }
        }
      ]
    })
  ])
  const mergedPr = mergedNodes.find((node) => node.kind === 'pr')
  assert.equal(mergedPr?.subtitle.includes('pendentes'), false)
  assert.match(mergedPr?.subtitle ?? '', /checks: aprovados/)
  assert.equal(translatePrChecks('passed'), 'aprovados')
  assert.equal(translatePrChecks('failure'), 'falharam')
  assert.equal(translatePrChecks('pending'), 'pendentes')
  assert.equal(translatePrChecks('desconhecido'), 'desconhecido')
})

test('planTimelineRows recolhe mais de 3 workers concluídos e preserva primeiro e último', () => {
  const node = (index: number, badge = 'Concluído'): ItemTimelineNode => ({
    id: `worker:ctx_${index}`,
    kind: 'worker',
    order: index,
    title: `Worker ${index}`,
    subtitle: '',
    badge,
    tone: 'worker',
    dispatchId: `ctx_${index}`
  })
  const nodes = [
    { ...node(0), kind: 'owner' as const, badge: 'Spec', tone: 'owner' as const },
    node(1),
    node(2),
    node(3),
    node(4),
    { ...node(5, 'Falhou'), kind: 'failure-branch' as const, tone: 'failure' as const }
  ]
  const collapsed = planTimelineRows(nodes, new Set())
  assert.deepEqual(
    collapsed.map((row) => (row.type === 'node' ? `node:${row.index}` : `collapsed:${row.run.middleCount}`)),
    ['node:0', 'node:1', 'collapsed:2', 'node:4', 'node:5']
  )
  const expanded = planTimelineRows(nodes, new Set(['worker:ctx_1']))
  assert.deepEqual(
    expanded.map((row) => (row.type === 'node' ? `node:${row.index}` : 'collapsed')),
    ['node:0', 'node:1', 'node:2', 'node:3', 'node:4', 'collapsed', 'node:5']
  )
})

test('planTimelineRows não recolhe sequência curta nem run interrompido por falha', () => {
  const node = (index: number): ItemTimelineNode => ({
    id: `w${index}`,
    kind: 'worker',
    order: index,
    title: `W${index}`,
    subtitle: '',
    badge: 'Concluído',
    tone: 'worker'
  })
  const short = planTimelineRows([node(0), node(1), node(2)])
  assert.equal(short.some((row) => row.type === 'collapsed'), false)

  const broken: ItemTimelineNode[] = [
    node(0),
    node(1),
    { id: 'f', kind: 'failure-branch', order: 2, title: 'x', subtitle: '', badge: 'Erro', tone: 'failure' },
    node(2),
    node(3)
  ]
  assert.equal(planTimelineRows(broken).some((row) => row.type === 'collapsed'), false)
})

test('lastWorkspaceWorkerIndices: só o último worker do mesmo workspace abre', () => {
  const worker = (index: number, workspaceId?: string): ItemTimelineNode => ({
    id: `w${index}`,
    kind: 'worker',
    order: index,
    title: `W${index}`,
    subtitle: '',
    badge: 'Concluído',
    tone: 'worker',
    ...(workspaceId ? { workspaceId } : {})
  })
  const nodes = [
    worker(0, 'wt-a'),
    worker(1, 'wt-a'),
    worker(2, 'wt-b'),
    worker(3, 'wt-b'),
    worker(4, 'wt-a')
  ]
  assert.deepEqual([...lastWorkspaceWorkerIndices(nodes)], [1, 3, 4])
})
