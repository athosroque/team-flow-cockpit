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

// --- hostId canônico propagado (Host API 1.11) -----------------------------------------

test('BotNode.hostId é propagado a partir do BotMeta', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'studio-bot', id: 'bot-lead', name: 'Lead Bot', agent: 'antigravity' })],
    botMeta: [{ id: 'bot-lead', name: 'Lead Bot', agent: 'antigravity', hostId: 'runtime:abc' }],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(snap.bots[0].hostId, 'runtime:abc')
})

test('WorkerExecution usa hostId runtime:<envId>, rótulo SSH e o KPI SSH', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots,
    botMeta: [],
    itemsByBotName,
    workers: [
      {
        dispatchId: 'ctx_remote',
        taskId: 'task-remote',
        state: 'ready',
        agent: 'opencode',
        workspace: 'wt-remote',
        host: 'local',
        hostId: 'runtime:abc'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-remote',
        bot: 'Frontend Bot',
        hostId: 'runtime:abc',
        hostLabel: 'Remote',
        displayName: 'feat/remoto',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const fe = snap.bots.find((bot) => bot.name === 'Frontend Bot')
  const worker = fe?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_remote')
  assert.equal(worker?.host, 'SSH')
  assert.equal(worker?.hostKind, 'ssh')
  assert.equal(worker?.hostId, 'runtime:abc')
  assert.equal(snap.summary.activeWorkersSsh, 1)
})

test('remoto sem remoteHostId omite hostId (nunca usa local) e mantém rótulo SSH com detalhe', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots,
    botMeta: [],
    itemsByBotName,
    workers: [
      {
        dispatchId: 'ctx_remote',
        taskId: 'task-remote',
        state: 'ready',
        agent: 'opencode',
        workspace: 'wt-remote',
        host: 'local',
        hostId: ''
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-remote',
        bot: 'Frontend Bot',
        hostId: '',
        hostLabel: 'SSH',
        hostDetail: 'Remote Host',
        displayName: 'feat/remoto',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const fe = snap.bots.find((bot) => bot.name === 'Frontend Bot')
  const worker = fe?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_remote')
  assert.equal(worker?.host, 'SSH')
  assert.equal(worker?.hostDetail, 'Remote Host')
  assert.ok(!('hostId' in (worker ?? {})), 'hostId vazio é omitido')
  assert.equal(snap.summary.activeWorkersSsh, 1)
})

test('WorkerExecution enriquece agent, startedAtMs, item e título a partir do link do RawItem', () => {
  const startedAt = NOW - 90_000
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'antigravity' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 77,
          title: 'Ajustar sub-card do worker',
          status: 'in-progress',
          links: [
            {
              kind: 'dispatch',
              ref: 'ctx_enrich',
              state: 'working',
              agent: 'opencode',
              title: 'Enriquecer sub-card do worker',
              startedAt
            }
          ]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_enrich',
        taskId: 'task-enrich',
        state: 'working',
        agent: null,
        workspace: null,
        host: 'local'
      }
    ],
    worktrees: [],
    workerShows: {}
  })
  const fe = snap.bots.find((bot) => bot.name === 'Frontend Bot')
  const worker = fe?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_enrich')
  assert.ok(worker)
  assert.equal(worker?.agent, 'opencode')
  assert.equal(worker?.modelLabel, modelLabelFor('opencode'))
  assert.ok(worker?.agentIconSrc)
  assert.equal(worker?.startedAtMs, startedAt)
  assert.equal(worker?.itemNumber, 77)
  assert.equal(worker?.itemTitle, 'Ajustar sub-card do worker')
  assert.equal(worker?.title, 'Enriquecer sub-card do worker')
})

test('WorkerExecution usa worktreeAgent como fallback de agent, startedAt e título quando o worker omite', () => {
  const startedAt = NOW - 45_000
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'antigravity' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      {
        dispatchId: 'ctx_wt_enrich',
        taskId: 'task-wt',
        state: 'working',
        workspace: 'wt-enrich',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-enrich',
        bot: 'Frontend Bot',
        hostId: 'local',
        displayName: 'feat/enrich',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            startedAt,
            taskTitle: 'Tarefa do worktree'
          }
        ]
      }
    ],
    workerShows: {}
  })
  const fe = snap.bots.find((bot) => bot.name === 'Frontend Bot')
  const worker = fe?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_wt_enrich')
  assert.ok(worker)
  assert.equal(worker?.agent, 'opencode')
  assert.equal(worker?.startedAtMs, startedAt)
  assert.equal(worker?.title, 'Tarefa do worktree')
})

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

test('PR como objeto completo vira campos escalares, sem [object Object]', () => {
  const raw = item({
    number: 60,
    title: 'Host API bot.open',
    status: 'waiting',
    links: [
      {
        kind: 'pr',
        pr: {
          shown: true,
          ref: 'stablyai/orca#67413',
          number: 67413,
          url: 'https://github.com/stablyai/orca/pull/67413',
          state: 'open',
          checks: 'pending',
          review: null,
          title: 'feat(plugins): host API 1.11',
          worktreeId: 'wt-pr'
        }
      }
    ]
  })
  const snap = snapshotForItems([raw])
  const entry = snap.items.find((candidate) => candidate.number === 60)
  assert.ok(entry)
  assert.equal(entry?.linkedPrUrl, 'https://github.com/stablyai/orca/pull/67413')
  assert.equal(entry?.linkedPrNumber, 67413)
  assert.equal(entry?.linkedPrState, 'open')
  assert.equal(entry?.linkedPrChecks, 'pending')
  assert.equal(entry?.linkedPrRef, 'stablyai/orca#67413')
  assert.ok(!JSON.stringify(entry).includes('[object Object]'))
  assert.equal(entry?.currentStage, 'auditor')
  assert.equal(prLabelForItem(entry), 'PR #67413 · Aberto')
})

test('PR como string URL extrai URL e número de /pull/', () => {
  const info = extractPrInfo(
    item({
      number: 61,
      title: 'PR string',
      status: 'waiting',
      links: [{ kind: 'pr', pr: 'https://github.com/stablyai/orca/pull/67414', state: 'merged' }]
    })
  )
  assert.deepEqual(info, {
    url: 'https://github.com/stablyai/orca/pull/67414',
    number: 67414,
    state: 'merged'
  })
  const entry = snapshotForItems([
    item({
      number: 61,
      title: 'PR string',
      status: 'waiting',
      links: [{ kind: 'pr', pr: 'https://github.com/stablyai/orca/pull/67414', state: 'merged' }]
    })
  ]).items[0]
  assert.equal(entry.linkedPrUrl, 'https://github.com/stablyai/orca/pull/67414')
  assert.equal(entry.linkedPrNumber, 67414)
  assert.equal(entry.linkedPrState, 'merged')
  assert.equal(prLabelForItem(entry), 'PR #67414 · Mergeado')
})

test('PR objeto parcial monta URL e número a partir de owner/repo#n', () => {
  const info = extractPrInfo(
    item({
      number: 62,
      title: 'PR parcial',
      status: 'waiting',
      links: [{ kind: 'pr', pr: { ref: 'acme/repo#7' } }]
    })
  )
  assert.deepEqual(info, {
    url: 'https://github.com/acme/repo/pull/7',
    number: 7,
    ref: 'acme/repo#7'
  })
})

test('PR objeto vazio ou nulo não vaza campos e não quebra o item', () => {
  const empty = snapshotForItems([
    item({ number: 63, title: 'PR vazio', status: 'waiting', links: [{ kind: 'pr', pr: {} }] })
  ]).items[0]
  assert.equal(empty.linkedPrUrl, undefined)
  assert.equal(empty.linkedPrNumber, undefined)
  assert.ok(!JSON.stringify(empty).includes('[object Object]'))

  const nullPr = snapshotForItems([
    item({ number: 64, title: 'PR nulo', status: 'waiting', links: [{ kind: 'pr', pr: null }] })
  ]).items[0]
  assert.equal(nullPr.linkedPrUrl, undefined)
  assert.equal(prLabelForItem(nullPr), '')
})

test('fallback legado kind=pr com ref URL continua extraindo PR', () => {
  const info = extractPrInfo(
    item({
      number: 65,
      title: 'PR legado',
      status: 'waiting',
      links: [{ kind: 'pr', ref: 'https://github.com/acme/repo/pull/9', state: 'open' }]
    })
  )
  assert.deepEqual(info, {
    url: 'https://github.com/acme/repo/pull/9',
    number: 9,
    state: 'open',
    ref: 'https://github.com/acme/repo/pull/9'
  })
})

test('formatPrLabel e prStateLabel traduzem estados e sobrevivem a entrada vazia', () => {
  assert.equal(prStateLabel('open'), 'Aberto')
  assert.equal(prStateLabel('OPEN'), 'Aberto')
  assert.equal(prStateLabel('merged'), 'Mergeado')
  assert.equal(prStateLabel('closed'), 'Fechado')
  assert.equal(prStateLabel('draft'), 'Rascunho')
  assert.equal(prStateLabel(undefined), '')
  assert.equal(prStateLabel('unknown-state'), 'unknown-state')
  assert.equal(formatPrLabel(undefined), '')
  assert.equal(formatPrLabel({ prNumber: 12, state: 'closed' }), 'PR #12 · Fechado')
  assert.equal(formatPrLabel({ ref: 'acme/repo#7' }), 'PR #7')
  assert.equal(formatPrLabel({}), 'PR')
  assert.equal(prStateTone('open'), 'open')
  assert.equal(prStateTone('merged'), 'merged')
  assert.equal(prStateTone('closed'), 'closed')
  assert.equal(prStateTone(null), 'neutral')
})

test('isRedundantNextStep deduplica waitText e nextStepLabel próximos', () => {
  assert.equal(isRedundantNextStep('CI do PR #65647', 'Aguardando CI do PR #65647'), true)
  assert.equal(isRedundantNextStep('Aguardando CI', 'aguardando  ci'), true)
  assert.equal(isRedundantNextStep('aguardando revisão do CodeRabbit', 'Aguardando revisão do CodeRabbit.'), true)
  assert.equal(isRedundantNextStep('CI do PR #1', 'Aguardando revisão humana'), false)
  assert.equal(isRedundantNextStep(undefined, 'Aguardando revisão humana'), false)
  assert.equal(isRedundantNextStep('', ''), false)
})

test('stageShortLabel e stageLongLabel mapeiam os quatro estágios e o human gate', () => {
  assert.equal(stageShortLabel('autor'), '1·EXE')
  assert.equal(stageShortLabel('spec'), '1·EXE')
  assert.equal(stageShortLabel('auditor'), '2·REV')
  assert.equal(stageShortLabel('integration'), '3·INT')
  assert.equal(stageShortLabel('release'), '4·VAL')
  assert.equal(stageShortLabel('human-gate'), 'GATE')
  assert.equal(stageLongLabel('autor'), '1·Execução')
  assert.equal(stageLongLabel('auditor'), '2·Revisão')
  assert.equal(stageLongLabel('integration'), '3·Integração')
  assert.equal(stageLongLabel('release'), '4·Validação')
  assert.equal(stageLongLabel('human-gate'), 'Decisão humana')
})

test('taskStatusLabel e workerStateLabel têm rótulos semânticos em pt-BR', () => {
  assert.equal(taskStatusLabel('needs-you'), 'Needs you')
  assert.equal(taskStatusLabel('in-progress'), 'Em execução')
  assert.equal(taskStatusLabel('reviewing'), 'Revisando')
  assert.equal(taskStatusLabel('waiting'), 'Aguardando')
  assert.equal(taskStatusLabel('planned'), 'Planejado')
  assert.equal(taskStatusLabel('done'), 'Concluído')
  assert.equal(taskStatusLabel('blocked'), 'Bloqueado')
  assert.equal(workerStateLabel('succeeded'), 'Concluído')
  assert.equal(workerStateLabel('completed'), 'Concluído')
  assert.equal(workerStateLabel('failed'), 'Falhou')
  assert.equal(workerStateLabel('working'), 'Executando')
  assert.equal(workerStateLabel('waiting'), 'Aguardando')
  assert.equal(workerStateLabel(undefined), '—')
  assert.equal(workerStateTone('succeeded'), 'done')
  assert.equal(workerStateTone('failed'), 'error')
  assert.equal(workerStateTone('working'), 'work')
  assert.equal(workerStateTone('waiting'), 'wait')
  assert.equal(workerStateTone('x'), 'idle')
  assert.equal(taskStatusLabel('in_progress'), 'Em execução')
  assert.equal(taskStatusLabel('stopped'), 'Interrompido')
  assert.equal(taskStatusLabel('errored'), 'Falhou')
  assert.equal(workerStateLabel('in_progress'), 'Executando')
  assert.equal(workerStateLabel('stopped'), 'Interrompido')
  assert.equal(workerStateLabel('stop_unknown'), 'Interrompido')
  assert.equal(workerStateLabel('interrupted'), 'Interrompido')
  assert.equal(workerStateLabel('errored'), 'Falhou')
  assert.equal(workerStateTone('in_progress'), 'work')
  assert.equal(workerStateTone('stopped'), 'wait')
  assert.equal(workerStateTone('errored'), 'error')
})

// --- Classificação distinta de atenção: permissão vs crédito vs erro --------------------

test('classifyWorkerAttention distingue permissão, crédito e erro com resumo curto', () => {
  const permission = classifyWorkerAttention({ attentionCategories: ['permission'] })
  assert.equal(permission.kind, 'permission')
  assert.equal(permission.label, '🔐 Permissão')

  const blocked = classifyWorkerAttention({ permissionBlocked: true, interrupted: true })
  assert.equal(blocked.kind, 'permission')

  const credit = classifyWorkerAttention({
    state: 'failed',
    reason: 'Insufficient credits for model deepseek-v4.1'
  })
  assert.equal(credit.kind, 'credit')
  assert.equal(credit.label, '💳 Sem crédito')
  assert.match(credit.summary ?? '', /Insufficient credits/)

  const creditLastMessage = classifyWorkerAttention({
    state: 'failed',
    lastMessage: '402 payment required na API do provedor'
  })
  assert.equal(creditLastMessage.kind, 'credit')

  const quota = classifyWorkerAttention({ attentionCategories: ['quota_exceeded'] })
  assert.equal(quota.kind, 'credit')

  const error = classifyWorkerAttention({ state: 'failed', reason: 'Processo encerrado por OOM' })
  assert.equal(error.kind, 'error')
  assert.equal(error.label, '⚠ Erro')
  assert.match(error.summary ?? '', /OOM/)

  const stopped = classifyWorkerAttention({ state: 'stopped', reason: 'timeout no CI' })
  assert.equal(stopped.kind, 'error')

  const evicted = classifyWorkerAttention({ reason: 'worker evicted by host' })
  assert.equal(evicted.kind, 'error')

  assert.equal(classifyWorkerAttention({ state: 'working' }).kind, 'ok')
  assert.equal(classifyWorkerAttention(null).label, '')
})

test('classifyWorkerAttention não marca sessão working saudável por palavras no lastMessage', () => {
  // Regressão real: o ID "ctx_4025784e6e4e" no lastMessage virava "💳 Sem crédito".
  const ctxId = classifyWorkerAttention({
    state: 'working',
    lastMessage: 'O worker ctx_4025784e6e4e concluiu a tarefa.'
  })
  assert.equal(ctxId.kind, 'ok')
  assert.equal(ctxId.label, '')

  // Hash/SHA contendo "402" também não pode disparar crédito.
  const hash = classifyWorkerAttention({
    state: 'working',
    lastMessage: 'commit b8b6122b402c051a3289d2109891f4fe399c5892 enviado'
  })
  assert.equal(hash.kind, 'ok')

  // Sessão working saudável com palavras de erro/crédito no texto segue ok.
  const healthyButTalks = classifyWorkerAttention({
    state: 'working',
    lastMessage: 'Vou tratar o erro de timeout e reportar o uso de cotas depois.'
  })
  assert.equal(healthyButTalks.kind, 'ok')
  assert.equal(healthyButTalks.label, '')
})

test('classifyWorkerAttention mantém crédito em falha real com 402/HTTP e cota', () => {
  const http402 = classifyWorkerAttention({
    reason: 'HTTP 402 Payment Required ao chamar o provedor'
  })
  assert.equal(http402.kind, 'credit')
  assert.equal(http402.label, '💳 Sem crédito')

  const failed402 = classifyWorkerAttention({
    state: 'failed',
    lastMessage: 'resposta 402 (payment required) da API'
  })
  assert.equal(failed402.kind, 'credit')

  const quota = classifyWorkerAttention({
    outcome: 'failed',
    reason: 'quota exceeded for today'
  })
  assert.equal(quota.kind, 'credit')
})

test('summarizeReason normaliza espaços e corta motivos longos', () => {
  assert.equal(summarizeReason('  falha\n\n  no   deploy  '), 'falha no deploy')
  assert.equal(summarizeReason(undefined), '')
  assert.ok(summarizeReason('x'.repeat(200)).length <= 140)
})

test('resolveHostDisplay gera Local/SSH e preserva o nome real do ambiente', () => {
  assert.deepEqual(resolveHostDisplay({ host: 'local', hostId: 'local' }), {
    host: 'Local',
    hostKind: 'local'
  })
  const ssh = resolveHostDisplay({
    host: 'local',
    hostId: 'runtime:remote-env',
    hostLabel: 'SSH',
    hostDetail: 'paired-env'
  })
  assert.equal(ssh.host, 'SSH')
  assert.equal(ssh.hostKind, 'ssh')
  assert.equal(ssh.hostDetail, 'paired-env')
  assert.equal(resolveHostDisplay({ hostId: 'remote' }).host, 'SSH')
})
