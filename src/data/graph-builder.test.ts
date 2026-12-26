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

test('status: needs-you, waiting, in-progress, reviewing, blocked e planned', () => {
  assert.equal(byNumber(1).status, 'needs-you')
  assert.equal(byNumber(2).status, 'waiting')
  assert.equal(byNumber(3).status, 'in-progress')
  assert.equal(byNumber(4).status, 'reviewing')
  assert.equal(byNumber(5).status, 'blocked')
  assert.equal(byNumber(9).status, 'planned')
})

test('estágio: needs-you vira human-gate e assignee de auditor vira auditor', () => {
  assert.equal(byNumber(1).currentStage, 'human-gate')
  assert.equal(byNumber(6).currentStage, 'auditor')
  assert.equal(byNumber(2).currentStage, 'autor')
})

test('progresso é determinístico por estágio e status', () => {
  assert.equal(deriveProgress('autor', 'in-progress'), 40)
  assert.equal(deriveProgress('auditor', 'reviewing'), 70)
  assert.equal(deriveProgress('autor', 'done'), 100)
  assert.equal(deriveProgress('autor', 'blocked'), 35)
  assert.equal(byNumber(3).progressPct, 40)
})

test('próximo passo é explícito em pt-BR', () => {
  assert.match(byNumber(1).nextStepLabel, /Aguardando sua decisão: FLUX 3\.1 ou Nano Banana\?/)
  assert.match(byNumber(2).nextStepLabel, /Aguardando CI do PR #65647/)
  assert.match(byNumber(3).nextStepLabel, /Worker ctx_live executando/)
  assert.equal(byNumber(7).nextStepLabel, 'Concluído')
  assert.equal(deriveNextStep(item({ number: 10, title: 'x', status: 'waiting' }), 'waiting', 'autor'), 'Aguardando liberação externa')
})

test('filtra concluídos antigos por showDoneHours e mantém os recentes', () => {
  assert.ok(snapshot.items.some((entry) => entry.number === 7))
  assert.ok(!snapshot.items.some((entry) => entry.number === 8))
})

test('resumo conta pendências, execução, espera e workers por host', () => {
  assert.deepEqual(snapshot.summary, {
    needsYou: 1,
    inProgress: 3,
    waiting: 1,
    activeWorkersLocal: 1,
    activeWorkersSsh: 0
  })
})

test('ordena needs-you primeiro e concluído por último', () => {
  assert.equal(snapshot.items[0].number, 1)
  assert.equal(snapshot.items[snapshot.items.length - 1].number, 7)
  const ordered = sortItems(snapshot.items)
  assert.deepEqual(
    ordered.map((entry) => entry.number),
    snapshot.items.map((entry) => entry.number)
  )
})

test('worker ativo é anexado ao bot pai com host e workspace', () => {
  const fe = snapshot.bots.find((bot) => bot.name === 'Frontend Bot')
  assert.ok(fe)
  assert.equal(fe?.activeWorkers.length, 1)
  assert.equal(fe?.activeWorkers[0].dispatchId, 'ctx_live')
  assert.equal(fe?.activeWorkers[0].host, 'Local')
  assert.equal(fe?.activeWorkers[0].workspaceLabel, 'feat/ui-card')
  assert.equal(fe?.liveState, 'needs-you')
})

test('resumo ignora worker que não está mais ativo', () => {
  assert.deepEqual(summarize([], []).activeWorkersLocal, 0)
})

test('avatar: upload vence, depois mascote e generatedOverMascot, senão iniciais', () => {
  const data = resolveAvatarSource({ avatar: 'upload:abc' }, 'data:image/png;base64,AAA')
  assert.deepEqual(data, { kind: 'data', src: 'data:image/png;base64,AAA' })

  const mascot = resolveAvatarSource({ avatar: 'mascot:L2' }, null)
  assert.deepEqual(mascot, { kind: 'asset', src: 'assets/bot-mascots/L2.svg' })

  const generated = resolveAvatarSource(
    { avatar: 'upload:abc', generatedOverMascot: 'mascot:T1' },
    null
  )
  assert.deepEqual(generated, { kind: 'asset', src: 'assets/bot-mascots/T1.svg' })

  const fallback = resolveAvatarSource({}, null)
  assert.deepEqual(fallback, { kind: 'fallback', src: null })
})

test('deriveStatus trata needs-you e waiting mesmo com dispatch ativo', () => {
  const ctx = {
    now: NOW,
    showDoneHours: 24,
    activeDispatches: new Set(['ctx_live']),
    ownerEngine: 'opencode' as const,
    ownerBotName: 'Frontend Bot'
  }
  assert.equal(
    deriveStatus(item({ number: 11, title: 'x', status: 'needs-you' }), ctx),
    'needs-you'
  )
  assert.equal(
    deriveStatus(item({ number: 12, title: 'x', status: 'waiting' }), ctx),
    'waiting'
  )
  for (const rawStatus of ['needs_you', 'needsYou', 'needs you', 'waiting_for_owner', 'waiting-for-owner']) {
    assert.equal(
      deriveStatus(
        item({
          number: 13,
          title: 'x',
          status: rawStatus,
          links: [{ kind: 'dispatch', ref: 'ctx_live', state: 'working', startedAt: NOW - 1_000 }]
        }),
        ctx
      ),
      'needs-you',
      `${rawStatus} deve virar needs-you mesmo com dispatch ativo`
    )
  }
  assert.equal(normalizeStatusKey('needs_you'), 'needs-you')
  assert.equal(normalizeStatusKey('needsYou'), 'needs-you')
  assert.equal(normalizeStatusKey('waiting_for_owner'), 'needs-you')
  assert.equal(normalizeStatusKey('working'), 'in-progress')
  assert.equal(normalizeStatusKey('in_progress'), 'in-progress')
  assert.equal(normalizeStatusKey('canceled'), 'cancelled')
  assert.equal(
    deriveStatus(item({ number: 14, title: 'cancelado', status: 'canceled' }), ctx),
    'done'
  )
  assert.equal(
    deriveStatus(
      item({
        number: 15,
        title: 'Em curso com texto qualquer',
        status: 'in_progress',
        question: 'Texto residual que não é Needs you'
      }),
      ctx
    ),
    'in-progress'
  )
})

test('snapshot: status real do Orca needs_you conta em Você/needsYouCount e expõe prévia enxuta da pergunta', () => {
  const snap = snapshotForItems([
    item({
      number: 20,
      title: 'Decidir merge',
      status: 'needs_you',
      links: [{ kind: 'dispatch', ref: 'ctx_live', state: 'working', startedAt: NOW - 1_000 }],
      question: {
        eventId: 'e1938',
        text: 'Contexto longo do comentário\ncom quebras',
        gist: 'Resumo',
        decisions: [{ question: 'Aprova fazer o merge do Grafo DAG Vertical na master?', options: [] }]
      }
    })
  ])
  const entry = snap.items.find((candidate) => candidate.number === 20)
  assert.ok(entry)
  assert.equal(entry?.status, 'needs-you')
  assert.equal(entry?.question, 'Aprova fazer o merge do Grafo DAG Vertical na master?')
  assert.equal(entry?.questionPreview, 'Aprova fazer o merge do Grafo DAG Vertical na master?')
  assert.equal(snap.summary.needsYou, 1)
  const bot = snap.bots.find((candidate) => candidate.id === 'bot-fe')
  assert.equal(bot?.needsYouCount, 1)
  assert.equal(bot?.liveState, 'needs-you')
  assert.equal(entry?.currentStage, 'human-gate')
})

test('prévia da pergunta trunca em ~120 chars com … e sanitiza quebra de linha; sem pergunta não há linha', () => {
  const long = `Aprovar   <script>alert("x")</script> & ${'detalhe '.repeat(40)}?`
  const preview = questionPreviewText(long)
  assert.ok(preview.length <= 120, `prévia deveria caber em 120 chars (${preview.length})`)
  assert.ok(preview.endsWith('…'))
  assert.equal(/[\r\n]/.test(preview), false)
  assert.equal(preview.includes('  '), false)
  assert.equal(questionPreviewText({ decisions: [{ question: 'Linha 1\nLinha 2?' }] }), 'Linha 1 Linha 2?')
  assert.equal(
    extractRawQuestionText({ questions: [{ prompt: 'Pergunta do ask?' }], text: 'contexto' }),
    'Pergunta do ask?'
  )

  const snap = snapshotForItems([
    item({ number: 21, title: 'Sem pergunta', status: 'needs_you' }),
    item({ number: 22, title: 'Pergunta longa', status: 'needs_you', question: long }),
    item({
      number: 23,
      title: 'Em curso com pergunta residual',
      status: 'in_progress',
      question: 'Não sou Needs you?'
    })
  ])
  const noQuestion = snap.items.find((candidate) => candidate.number === 21)
  const longItem = snap.items.find((candidate) => candidate.number === 22)
  const residual = snap.items.find((candidate) => candidate.number === 23)
  assert.equal(noQuestion?.questionPreview, undefined)
  assert.equal(noQuestion?.question, undefined)
  assert.ok(longItem?.questionPreview && longItem.questionPreview.length <= 120)
  assert.ok(longItem?.questionPreview?.endsWith('…'))
  assert.equal(residual?.status, 'in-progress')
  assert.equal(residual?.questionPreview, undefined)
})

test('snapshot: pergunta longa em needs_you cabe no teto de 256 KiB com questionPreview enxuta', () => {
  const huge = `Aprovar ${'x'.repeat(10_000)}?`
  const snap = snapshotForItems(
    Array.from({ length: 20 }, (_, index) =>
      item({
        number: 120 + index,
        title: `Decidir ${index}`,
        status: 'needs_you',
        question: huge
      })
    )
  )
  const budget = compactSnapshotToByteBudget(snap, 256 * 1024)
  assert.equal(budget.withinBudget, true)
  assert.ok(budget.bytes <= 256 * 1024)
  for (const entry of budget.snapshot.items) {
    if (entry.status !== 'needs-you') continue
    assert.ok(entry.questionPreview, 'questionPreview deveria sobreviver à compactação')
    assert.ok((entry.questionPreview ?? '').length <= 120)
  }
})

test('dedupe: bot com worker ativo e worktree em execução não ganha sessão duplicada', () => {
  const fe = snapshot.bots.find((bot) => bot.name === 'Frontend Bot')
  assert.ok(fe)
  assert.equal(fe?.activeWorkers.length, 1)
  assert.equal(fe?.activeWorkers[0].kind, 'worker')
  assert.ok(!fe?.activeWorkers.some((worker) => worker.kind === 'session'))
})

test('sessão viva sem Item aparece em execução, muda liveState e entra nos KPIs', () => {
  const live = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'build-bot', id: 'bot-cost', name: 'Build Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-cost',
        bot: 'Build Bot',
        hostId: 'local',
        branch: 'billing/lote',
        displayName: 'billing/lote',
        status: 'working',
        workspaceStatus: 'in-progress',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {},
    botChats: {
      'Build Bot': [{ id: 'chat-1', title: 'Analisando orçamento do lote', lastActivityAt: NOW - 1_000 }]
    }
  })
  const bot = live.bots[0]
  assert.equal(bot.liveState, 'working')
  assert.equal(bot.activeWorkers.length, 1)
  const session = bot.activeWorkers[0]
  assert.equal(session.kind, 'session')
  assert.equal(session.chatId, 'chat-1')
  assert.equal(session.title, 'Analisando orçamento do lote')
  assert.equal(session.host, 'Local')
  assert.equal(session.state, 'working')
  assert.equal(session.workspaceId, 'wt-cost')
  assert.equal(live.summary.inProgress, 1)
  assert.equal(live.summary.activeWorkersLocal, 1)
})

test('needs-you continua prioritário, mas a sessão viva segue visível no card', () => {
  const live = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'build-bot', id: 'bot-cost', name: 'Build Bot', agent: 'antigravity' })],
    botMeta: [],
    itemsByBotName: {
      'Build Bot': [
        item({ number: 40, title: 'Decidir fornecedor', status: 'needs-you', question: 'Qual?' })
      ]
    },
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-cost',
        bot: 'Build Bot',
        hostId: 'remote',
        displayName: 'billing/sessao',
        status: 'working',
        agents: [{ state: 'working', agentType: 'antigravity' }]
      }
    ],
    workerShows: {},
    botChats: { 'Build Bot': [{ id: 'chat-2', title: 'Conversa aberta', lastActivityAt: NOW }] }
  })
  const bot = live.bots[0]
  assert.equal(bot.liveState, 'needs-you')
  assert.equal(bot.activeWorkers[0].kind, 'session')
  assert.equal(bot.activeWorkers[0].host, 'SSH')
  assert.equal(bot.activeWorkers[0].agent, 'antigravity')
})

test('riqueza de entrada sem chat ainda cria sessão com título de fallback', () => {
  const live = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-repo',
        bot: 'Repo Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const session = live.bots[0].activeWorkers[0]
  assert.equal(session.kind, 'session')
  assert.equal(session.title, 'Repo Bot · Home')
})

/** Espelha `staleHint` de `panel-frame.ts`: silêncio só após 3 min em PTY, nunca estruturado. */
function semSaida(
  worker: { state: string; lastOutputAtMs?: number; structuredHostOwned?: boolean },
  now: number
): boolean {
  if (worker.structuredHostOwned === true) return false
  return worker.state === 'working' && Boolean(worker.lastOutputAtMs) && now - (worker.lastOutputAtMs ?? 0) > 180_000
}

test('bug: sessão estruturada não herda lastOutputAt velho do terminal bash ocioso do workspace', () => {
  const recent = NOW - 27_000
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home',
        bot: 'Dev Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        // Terminal bash ocioso no mesmo workspace: saída antiga de 25 min.
        lastOutputAt: NOW - 25 * 60_000,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            structuredHostOwned: true,
            stateStartedAt: recent,
            updatedAt: recent
          }
        ]
      }
    ],
    workerShows: {},
    botChats: { 'Dev Bot': [{ id: 'chat-home', title: 'Home', lastActivityAt: recent }] }
  })
  const session = snap.bots[0].activeWorkers[0]
  assert.equal(session.kind, 'session')
  assert.equal(session.state, 'working')
  assert.equal(session.lastOutputAtMs, recent)
  assert.notEqual(session.lastOutputAtMs, NOW - 25 * 60_000)
  assert.equal(semSaida(session, NOW), false)
})

test('worker estruturado sem PTY não dispara falso positivo Sem saída aos 3 min', () => {
  const parada = NOW - 240_000
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' }),
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      {
        dispatchId: 'ctx_struct',
        taskId: 'task-struct',
        state: 'working',
        workspace: 'wt-struct',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-home',
        bot: 'Dev Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        lastOutputAt: NOW - 25 * 60_000,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            structuredHostOwned: true,
            stateStartedAt: parada,
            updatedAt: parada
          }
        ]
      },
      {
        worktreeId: 'wt-struct',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        lastOutputAt: NOW - 25 * 60_000,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            structuredHostOwned: true,
            stateStartedAt: parada,
            updatedAt: parada
          }
        ]
      }
    ],
    workerShows: {},
    botChats: { 'Dev Bot': [{ id: 'chat-home', title: 'Home', lastActivityAt: parada }] }
  })
  const session = snap.bots.find((bot) => bot.name === 'Dev Bot')?.activeWorkers[0]
  assert.ok(session)
  assert.equal(session?.kind, 'session')
  assert.equal(session?.lastOutputAtMs, parada)
  assert.equal(session?.structuredHostOwned, true)
  assert.equal(semSaida(session as NonNullable<typeof session>, NOW), false)

  const worker = snap.bots.find((bot) => bot.name === 'Frontend Bot')?.activeWorkers[0]
  assert.ok(worker)
  assert.equal(worker?.kind, 'worker')
  assert.equal(worker?.structuredHostOwned, true)
  assert.equal(semSaida(worker as NonNullable<typeof worker>, NOW), false)
})

test('worker PTY sem structuredHostOwned continua usando lastOutputAt do worktree', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      { dispatchId: 'ctx_pty', taskId: 'task-pty', state: 'working', workspace: 'wt-pty', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-pty',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        lastOutputAt: NOW - 250_000,
        agents: [{ state: 'working', agentType: 'opencode', stateStartedAt: NOW - 250_000 }]
      }
    ],
    workerShows: {}
  })
  const worker = snap.bots[0].activeWorkers[0]
  assert.equal(worker.kind, 'worker')
  assert.equal(worker.lastOutputAtMs, NOW - 250_000)
  assert.equal(semSaida(worker, NOW), true)
})

test('deriveStage não promove por título release; PR aberto vira auditor e worker ativo vence tudo', () => {
  const status = 'waiting' as const
  const withPr = item({
    number: 13,
    title: 'Release e deploy da loja',
    status: 'waiting',
    links: [
      {
        kind: 'pr',
        ref: 'https://example.com/pr/1',
        pr: { number: 1, url: 'https://example.com/pr/1', state: 'open' }
      }
    ],
    assignee: { kind: 'bot', botId: 'bot-lead', name: 'Lead Bot' }
  })
  assert.equal(deriveStage(withPr, status), 'auditor')
  assert.equal(
    deriveStage(withPr, status, {
      signals: { activeAuthorWorker: true, activeWorkerCount: 1, ownerBotId: 'bot-fe', ownerBotName: 'Frontend Bot' }
    }),
    'autor'
  )
  assert.equal(deriveStage({ ...withPr, links: [] }, status), 'autor')
})

test('bug: Home inativa com workspaceStatus in-progress não vira execução viva', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home',
        bot: 'Dev Bot',
        botHome: true,
        hostId: 'local',
        status: 'inactive',
        workspaceStatus: 'in-progress',
        agents: [{ state: 'done', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const bot = snap.bots[0]
  assert.equal(bot.liveState, 'idle')
  assert.equal(bot.activeWorkers.length, 0)
  assert.equal(snap.summary.activeWorkersLocal, 0)
  assert.equal(snap.summary.inProgress, 0)
})

test('bug: worktree em status permission é considerado vivo e a execução fica waiting', () => {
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
        lastOutputAt: NOW - 200_000,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            interrupted: true,
            toolName: 'bash',
            toolInput: 'x'.repeat(200)
          }
        ]
      }
    ],
    workerShows: {
      ctx_perm: { dispatchId: 'ctx_perm', requiresAction: true, attentionCategories: ['permission'] }
    }
  })
  const worker = snap.bots[0].activeWorkers[0]
  assert.equal(worker.state, 'waiting')
  assert.equal(worker.permissionBlocked, true)
  assert.equal(worker.interrupted, true)
  assert.deepEqual(worker.attentionCategories, ['permission'])
  assert.equal(worker.toolName, 'bash')
  assert.ok((worker.toolInput ?? '').length <= 120)
  assert.equal(worker.lastOutputAtMs, NOW - 200_000)
})

test('subagentes aninhados viram children (até 6) com tool e estado', () => {
  const children = Array.from({ length: 8 }, (_, index) => ({
    state: 'working',
    agentType: 'opencode',
    taskTitle: `Sub ${index}`,
    toolName: 'grep',
    startedAt: NOW - index * 1000
  }))
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      { dispatchId: 'ctx_child', taskId: 'task-child', state: 'working', workspace: 'wt-child', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-child',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', children }]
      }
    ],
    workerShows: {}
  })
  const worker = snap.bots[0].activeWorkers[0]
  assert.equal(worker.children?.length, 6)
  assert.equal(worker.children?.[0].name, 'Sub 0')
  assert.equal(worker.children?.[0].toolName, 'grep')
})

test('item expõe description, doneMeans, snooze, assignee e issue', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 50,
          title: 'Item rico',
          status: 'needs-you',
          description: 'Descreve o trabalho em detalhe.',
          doneMeans: 'Entregue com testes verdes.',
          snoozedUntil: NOW + 60_000,
          assignee: { kind: 'bot', botId: 'bot-aud', name: 'Review Bot' },
          links: [{ kind: 'issue', url: 'https://github.com/acme/repo/issues/7' }]
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const rich = snap.items.find((entry) => entry.number === 50)
  assert.ok(rich)
  assert.equal(rich?.description, 'Descreve o trabalho em detalhe.')
  assert.equal(rich?.doneMeans, 'Entregue com testes verdes.')
  assert.equal(rich?.snoozedUntilMs, NOW + 60_000)
  assert.equal(rich?.assigneeBotName, 'Review Bot')
  assert.equal(rich?.linkedIssueUrl, 'https://github.com/acme/repo/issues/7')
})

test('assignee igual ao dono do bot não é exposto como assigneeBotName', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 51,
          title: 'Sem assignee extra',
          status: 'in-progress',
          assignee: { kind: 'bot', botId: 'bot-fe', name: 'Frontend Bot' }
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(snap.items.find((entry) => entry.number === 51)?.assigneeBotName, undefined)
})

test('bot expõe paused e linked vindos do bot list', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [
      { id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode', paused: true, linked: ['GitHub', 'Linear'] }
    ],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(snap.bots[0].paused, true)
  assert.deepEqual(snap.bots[0].linked, ['GitHub', 'Linear'])
})

test('BotNode expõe identidade de host/ambiente: local, remoto nomeado e fallback SSH sem inventar modelo', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'local-bot', id: 'bot-local', name: 'Local Bot', agent: 'opencode' }),
      record({
        folder: 'studio-bot',
        id: 'bot-studio',
        name: 'Studio Bot',
        agent: 'opencode',
        hostKind: 'ssh'
      }),
      record({
        folder: 'fallback-bot',
        id: 'bot-fallback',
        name: 'Fallback Bot',
        agent: 'opencode',
        hostKind: 'ssh'
      }),
      record({
        folder: 'detail-bot',
        id: 'bot-detail',
        name: 'Detail Bot',
        agent: 'opencode',
        hostKind: 'ssh'
      })
    ],
    botMeta: [
      {
        id: 'bot-local',
        name: 'Local Bot',
        agent: 'opencode',
        hostKind: 'local',
        hostId: 'local'
      },
      {
        id: 'bot-studio',
        name: 'Studio Bot',
        agent: 'opencode',
        hostKind: 'ssh',
        hostId: 'runtime:studio-env',
        hostDetail: 'remote-studio',
        hostEnvironment: 'remote-studio'
      },
      {
        id: 'bot-fallback',
        name: 'Fallback Bot',
        agent: 'opencode',
        hostKind: 'ssh'
      },
      {
        id: 'bot-detail',
        name: 'Detail Bot',
        agent: 'opencode',
        hostKind: 'ssh',
        hostDetail: 'eu-runner'
      }
    ],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const byId = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const local = byId.get('bot-local')
  assert.equal(local?.hostKind, 'local')
  assert.equal(local?.hostId, 'local')
  assert.equal(local?.hostDetail, undefined)
  assert.equal(local?.hostEnvironment, undefined)
  assert.equal(local?.modelStatus, 'unspecified')

  const studio = byId.get('bot-studio')
  assert.equal(studio?.hostKind, 'ssh')
  assert.equal(studio?.hostId, 'runtime:studio-env')
  assert.equal(studio?.hostDetail, 'remote-studio')
  assert.equal(studio?.hostEnvironment, 'remote-studio')
  assert.equal(studio?.modelStatus, 'unspecified')

  const fallback = byId.get('bot-fallback')
  assert.equal(fallback?.hostKind, 'ssh')
  assert.equal(fallback?.hostId, undefined)
  assert.equal(fallback?.hostDetail, undefined)
  assert.equal(fallback?.hostEnvironment, undefined)
  assert.equal(fallback?.modelStatus, 'unspecified')

  const detail = byId.get('bot-detail')
  assert.equal(detail?.hostKind, 'ssh')
  assert.equal(detail?.hostDetail, 'eu-runner')
  assert.equal(detail?.hostEnvironment, 'eu-runner', 'compatibilidade: hostDetail vira hostEnvironment')
})

test('BotNode.hostEnvironment sobrevive à compactação de snapshot', () => {
  const environments = ['remote-studio', 'eu-runner', 'gpu-cloud', 'remote-studio', 'eu-runner', 'gpu-cloud']
  const botRecords = environments.map((_, index) =>
    record({
      folder: `remote-bot-${index}`,
      id: `bot-remote-${index}`,
      name: `Remote Bot ${index}`,
      agent: 'opencode',
      hostKind: 'ssh',
      fullRoleLabel: 'Papel longo da automação '.repeat(200)
    })
  )
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: botRecords,
    botMeta: botRecords.map((bot, index) => ({
      id: bot.id,
      name: bot.name,
      agent: bot.agent,
      hostKind: 'ssh' as const,
      hostDetail: environments[index],
      hostEnvironment: environments[index]
    })),
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.ok(utf8ByteLength(JSON.stringify(snap)) > 16_384)
  const compacted = compactSnapshotToByteBudget(snap, 16_384)
  assert.equal(compacted.compacted, true)
  assert.equal(compacted.withinBudget, true)
  assert.equal(compacted.snapshot.bots.length, 6)
  const byId = new Map(compacted.snapshot.bots.map((bot) => [bot.id, bot]))
  botRecords.forEach((bot, index) => {
    assert.equal(byId.get(bot.id)?.hostEnvironment, environments[index])
  })
})

test('modelLabelFor extrai provider/model dinamicamente e não assume DeepSeek sem modelo real', () => {
  assert.equal(modelLabelFor('opencode/opencode-go/deepseek-v4.1-flash'), 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(modelLabelFor('opencode/opencode/claude-sonnet'), 'OpenCode · claude-sonnet')
  assert.equal(modelLabelFor('opencode/big-pickle'), 'OpenCode · big-pickle')
  assert.equal(modelLabelFor('opencode'), 'OpenCode · modelo não especificado (padrão)')
  assert.equal(modelLabelFor('opencode').includes('DeepSeek'), false)
  assert.equal(modelLabelFor('antigravity'), 'Antigravity · modelo não especificado (padrão)')
})

test('BotNode usa model do chat real (não launch.model) e preserva rawAgent/launchModel/effort', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'ag-bot',
        id: 'bot-ag',
        name: 'Ag Bot',
        agent: 'antigravity',
        launchModel: 'gemini-4-hydrogen',
        launchEffort: 'high'
      }),
      record({
        folder: 'claude-bot',
        id: 'bot-claude',
        name: 'Claude Bot',
        agent: 'claude',
        rawAgent: 'claude',
        launchModel: 'claude-opus-4-6'
      }),
      record({
        folder: 'codex-bot',
        id: 'bot-codex',
        name: 'Codex Bot',
        agent: 'codex',
        rawAgent: 'codex',
        launchModel: 'gpt-5.4'
      }),
      record({
        folder: 'oc-bot',
        id: 'bot-oc',
        name: 'OpenCode Bot',
        agent: 'opencode',
        launchModel: 'opencode-go/deepseek-v4.1-flash'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-ag': [{ id: 'chat-ag', title: 'Home', home: true, model: 'gemini-4-hydrogen' }],
      'bot-claude': [{ id: 'chat-claude', title: 'Home', home: true, model: 'claude-opus-4-6' }],
      'bot-codex': [{ id: 'chat-codex', title: 'Home', home: true, model: 'gpt-5.4' }],
      'bot-oc': [
        { id: 'chat-oc', title: 'Home', home: true, model: 'opencode-go/deepseek-v4.1-flash' }
      ]
    }
  })
  const byId = new Map(snap.bots.map((bot) => [bot.id, bot]))

  const ag = byId.get('bot-ag')
  assert.equal(ag?.agent, 'antigravity')
  assert.equal(ag?.rawAgent, 'antigravity')
  assert.equal(ag?.modelLabel, 'Antigravity · gemini-4-hydrogen')
  assert.equal(ag?.modelStatus, 'standard')
  assert.equal(ag?.launchModel, 'gemini-4-hydrogen')
  assert.equal(ag?.launchEffort, 'high')

  const claude = byId.get('bot-claude')
  assert.equal(claude?.agent, 'other')
  assert.equal(claude?.rawAgent, 'claude')
  assert.equal(claude?.modelLabel, 'Claude · claude-opus-4-6')
  assert.equal(claude?.modelStatus, 'standard')
  assert.equal(claude?.launchModel, 'claude-opus-4-6')

  const codex = byId.get('bot-codex')
  assert.equal(codex?.agent, 'other')
  assert.equal(codex?.rawAgent, 'codex')
  assert.equal(codex?.modelLabel, 'Codex · gpt-5.4')
  assert.equal(codex?.modelStatus, 'standard')

  const opencode = byId.get('bot-oc')
  assert.equal(opencode?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(opencode?.modelStatus, 'standard')
})

test('BotNode sem model no chat ignora launch.model/global do OpenCode e fica neutro', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'ag-bot', id: 'bot-ag', name: 'Ag Bot', agent: 'antigravity' }),
      record({
        folder: 'claude-bot',
        id: 'bot-claude',
        name: 'Claude Bot',
        agent: 'claude',
        rawAgent: 'claude',
        launchModel: 'claude-opus-4-6'
      }),
      record({
        folder: 'codex-bot',
        id: 'bot-codex',
        name: 'Codex Bot',
        agent: 'codex',
        rawAgent: 'codex'
      }),
      record({ folder: 'oc-local', id: 'bot-oc-local', name: 'OC Local', agent: 'opencode' }),
      record({
        folder: 'oc-remote',
        id: 'bot-oc-remote',
        name: 'OC Remote',
        agent: 'opencode',
        hostKind: 'ssh'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const byId = new Map(snap.bots.map((bot) => [bot.id, bot]))

  const ag = byId.get('bot-ag')
  assert.equal(ag?.modelStatus, 'unspecified')
  assert.equal(ag?.modelLabel?.includes('gemini-4-hydrogen') ?? false, false)
  assert.equal(ag?.launchModel, undefined)

  const claude = byId.get('bot-claude')
  assert.equal(claude?.rawAgent, 'claude')
  assert.equal(claude?.modelStatus, 'unspecified')
  assert.equal(claude?.modelLabel, 'Claude')
  assert.equal(claude?.modelLabel.includes('claude-opus-4-6'), false)
  assert.equal(claude?.launchModel, 'claude-opus-4-6')

  const codex = byId.get('bot-codex')
  assert.equal(codex?.rawAgent, 'codex')
  assert.equal(codex?.modelStatus, 'unspecified')
  assert.equal(codex?.modelLabel, 'Codex')

  const local = byId.get('bot-oc-local')
  assert.equal(local?.modelStatus, 'unspecified')
  assert.equal(local?.modelLabel, 'OpenCode · modelo não especificado (padrão)')
  assert.equal(local?.modelLabel?.includes('deepseek') ?? false, false)

  const remote = byId.get('bot-oc-remote')
  assert.equal(remote?.rawAgent, 'opencode')
  assert.equal(remote?.modelStatus, 'unspecified')
  assert.equal(remote?.modelLabel?.includes('deepseek') ?? false, false)
})

test('BotNode usa chat fechado com model salvo e oculta pill quando chat vem sem model', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'lead-3d', id: 'bot-lead3d', name: 'Team lead-3D', agent: 'opencode' }),
      record({ folder: 'weblab', id: 'bot-weblab', name: 'WebLab-3D', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-lead3d': [
        {
          id: 'chat-home-closed',
          title: 'Home',
          home: true,
          closed: true,
          model: 'opencode-go/glm-5.3'
        }
      ],
      'bot-weblab': [
        { id: 'chat-home-null', title: 'Home', home: true, model: null },
        { id: 'chat-other', title: 'Outra', home: false, model: 'opencode-go/deepseek-v4.1-flash' }
      ]
    }
  })
  const byId = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const lead = byId.get('bot-lead3d')
  assert.equal(lead?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(lead?.modelStatus, 'standard')

  const weblab = byId.get('bot-weblab')
  assert.equal(weblab?.modelStatus, 'unspecified')
  assert.equal(weblab?.modelLabel?.includes('deepseek') ?? false, false)
  assert.equal(weblab?.modelLabel, 'OpenCode · modelo não especificado (padrão)')
})

test('card usa effort do mesmo chat do model (Home aberto > Home fechado salvo > aberto recente) e ignora launchEffort', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'open-home',
        id: 'bot-open-home',
        name: 'Open Home',
        agent: 'opencode',
        launchEffort: 'high'
      }),
      record({
        folder: 'closed-home',
        id: 'bot-closed-home',
        name: 'Closed Home',
        agent: 'opencode',
        launchEffort: 'high'
      }),
      record({
        folder: 'open-fallback',
        id: 'bot-open-fallback',
        name: 'Open Fallback',
        agent: 'opencode'
      }),
      record({
        folder: 'no-effort',
        id: 'bot-no-effort',
        name: 'No Effort',
        agent: 'opencode',
        launchEffort: 'high'
      }),
      record({
        folder: 'default-raw',
        id: 'bot-default-raw',
        name: 'Default Raw',
        agent: 'opencode'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-open-home': [
        {
          id: 'chat-open-home',
          title: 'Home',
          home: true,
          lastActivityAt: NOW,
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'MAX',
          effortSource: 'default'
        },
        {
          id: 'chat-other',
          title: 'Outro',
          home: false,
          lastActivityAt: NOW - 1_000,
          model: 'opencode-go/glm-5.3',
          effort: 'LOW'
        }
      ],
      'bot-closed-home': [
        {
          id: 'chat-home-closed',
          title: 'Home',
          home: true,
          closed: true,
          lastActivityAt: NOW - 5_000,
          model: 'opencode-go/deepseek-v4-pro',
          effort: 'HIGH'
        },
        {
          id: 'chat-open-newer',
          title: 'Aberto',
          lastActivityAt: NOW,
          model: 'opencode-go/glm-5.3',
          effort: 'LOW'
        }
      ],
      'bot-open-fallback': [
        {
          id: 'chat-a',
          title: 'A',
          lastActivityAt: NOW - 10_000,
          model: 'opencode-go/glm-5.3',
          effort: 'HIGH'
        },
        {
          id: 'chat-b',
          title: 'B',
          lastActivityAt: NOW,
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'medium'
        }
      ],
      'bot-no-effort': [
        {
          id: 'chat-no-effort',
          title: 'Home',
          home: true,
          lastActivityAt: NOW,
          model: 'opencode-go/glm-5.3',
          effortSource: 'default'
        }
      ],
      'bot-default-raw': [
        {
          id: 'chat-default-raw',
          title: 'Home',
          home: true,
          lastActivityAt: NOW,
          model: 'opencode-go/glm-5.3',
          effort: 'default'
        }
      ]
    }
  })
  const byId = new Map(snap.bots.map((bot) => [bot.id, bot]))

  const openHome = byId.get('bot-open-home')
  assert.equal(openHome?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(openHome?.effort, 'MAX')
  assert.equal(openHome?.effortSource, 'default')
  assert.equal(openHome?.launchEffort, 'high')

  const closedHome = byId.get('bot-closed-home')
  assert.equal(closedHome?.modelLabel, 'OpenCode Go · deepseek-v4-pro')
  assert.equal(closedHome?.effort, 'HIGH')
  assert.equal(closedHome?.effortSource, undefined)

  const openFallback = byId.get('bot-open-fallback')
  assert.equal(openFallback?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(openFallback?.effort, 'medium')
  assert.equal(openFallback?.effortSource, undefined)

  const noEffort = byId.get('bot-no-effort')
  assert.equal(noEffort?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(noEffort?.effort, undefined)
  assert.equal(noEffort?.effortSource, undefined)
  assert.equal(noEffort?.launchEffort, 'high')

  const defaultRaw = byId.get('bot-default-raw')
  assert.equal(defaultRaw?.effort, 'default')
  assert.equal(defaultRaw?.effortSource, undefined)
})

test('Item 174: bot antigravity ignora Home legada opencode e usa a sessão recente do mesmo provider', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'telemetria-orca',
        id: 'bot-telemetria',
        name: 'Telemetria-Orca',
        agent: 'antigravity',
        rawAgent: 'antigravity'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-telemetria': [
        {
          id: 'chat-home-legacy',
          title: 'Home',
          home: true,
          closed: false,
          lastActivityAt: NOW - 3_600_000,
          provider: 'opencode',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'MAX',
          effortSource: 'default'
        },
        {
          id: 'chat-handoff-ag',
          title: 'Team lead: Revisar item 174',
          home: false,
          closed: false,
          lastActivityAt: NOW - 60_000,
          provider: 'antigravity',
          model: 'gemini-helium',
          effort: 'HIGH',
          effortSource: 'saved'
        }
      ]
    }
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-telemetria')
  assert.ok(bot)
  assert.equal(bot?.agent, 'antigravity')
  assert.equal(bot?.rawAgent, 'antigravity')
  assert.equal(bot?.liveProvider, 'antigravity')
  assert.equal(bot?.modelLabel, 'Antigravity · gemini-helium')
  assert.equal(bot?.modelStatus, 'standard')
  assert.equal(bot?.effort, 'HIGH')
  assert.equal(bot?.effortSource, 'saved')
  assert.equal((bot?.modelLabel ?? '').toLowerCase().includes('deepseek'), false)
  // Telemetria principal continua ancorada na Home; só provider/model/effort do header respeitam o agent oficial.
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home-legacy')
})

test('Item 174: bot antigravity sem chat do provider novo não exibe modelo legado nem inventa modelo', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'telemetria-orca',
        id: 'bot-telemetria',
        name: 'Telemetria-Orca',
        agent: 'antigravity',
        rawAgent: 'antigravity'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-telemetria': [
        {
          id: 'chat-home-legacy',
          title: 'Home',
          home: true,
          closed: false,
          lastActivityAt: NOW - 3_600_000,
          provider: 'opencode',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'MAX',
          effortSource: 'default'
        }
      ]
    }
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-telemetria')
  assert.ok(bot)
  assert.equal(bot?.agent, 'antigravity')
  assert.equal(bot?.liveProvider, undefined)
  assert.equal(bot?.modelLabel, 'Antigravity · modelo não especificado (padrão)')
  assert.equal(bot?.modelStatus, 'unspecified')
  assert.equal(bot?.effort, undefined)
  assert.equal((bot?.modelLabel ?? '').toLowerCase().includes('deepseek'), false)
  assert.equal((bot?.modelLabel ?? '').toLowerCase().includes('gemini'), false)
})

test('Item 174: bot opencode com Home opencode mantém provider/model/effort sem regressão', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'oc-bot', id: 'bot-oc', name: 'OpenCode Bot', agent: 'opencode', rawAgent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-oc': [
        {
          id: 'chat-home-oc',
          title: 'Home',
          home: true,
          closed: false,
          lastActivityAt: NOW - 10_000,
          provider: 'opencode',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'HIGH'
        }
      ]
    }
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-oc')
  assert.ok(bot)
  assert.equal(bot?.liveProvider, 'opencode')
  assert.equal(bot?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(bot?.modelStatus, 'standard')
  assert.equal(bot?.effort, 'HIGH')
})

test('Item 174: originSessionId do chat-pai de Handoff vem da sessão remetente real', () => {
  const targetSessionId = '11111111-1111-4111-8111-111111111111'
  const sourceSessionId = '22222222-2222-4222-8222-222222222222'
  const localUsage: LocalUsageSnapshot = {
    sessionModels: {},
    chatTokens: {},
    chatRounds: {},
    dispatches: {},
    itemsByUid: {
      'uid-174': {
        uid: 'uid-174',
        number: 174,
        ownerBotId: 'bot-dev',
        chatId: 'chat-home-174',
        delegatedSessions: [
          {
            sessionId: targetSessionId,
            messageId: 'msg_174',
            sourceSessionId,
            parentSessionId: sourceSessionId
          }
        ]
      }
    },
    itemsByKey: {}
  }
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-dev': [
        {
          id: 'chat-home-174',
          title: 'Home',
          home: true,
          closed: false,
          lastActivityAt: NOW - 10_000,
          provider: 'opencode',
          model: 'opencode-go/deepseek-v4.1-flash'
        },
        {
          id: targetSessionId,
          title: 'Team lead-3D: Item 174: Polir handoff',
          home: false,
          closed: false,
          lastActivityAt: NOW - 1_000,
          provider: 'opencode',
          model: 'opencode-go/deepseek-v4.1-flash'
        }
      ]
    },
    localUsage
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-dev')
  assert.equal(bot?.recentNonHomeChat?.sessionId, targetSessionId)
  assert.equal(bot?.recentNonHomeChat?.originSessionId, sourceSessionId)
})

test('Item 174: worker recebe agentSessionId real do agente do worktree para foco direto', () => {
  const agentSessionId = '33333333-3333-4333-8333-333333333333'
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      {
        dispatchId: 'ctx_agent_focus',
        taskId: 'task-agent-focus',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-agent-focus',
        host: 'local',
        startedAt: NOW - 5_000
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-agent-focus',
        bot: 'Orca-Dev',
        hostId: 'local',
        status: 'working',
        displayName: 'agent-focus',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: agentSessionId,
            address: `orca_session_id:${agentSessionId}`,
            startedAt: NOW - 5_000
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {}
  })
  const worker = snap.bots
    .find((entry) => entry.id === 'bot-dev')
    ?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_agent_focus')
  assert.equal(worker?.agentSessionId, agentSessionId)
})

test('worker dispatch e sessão Home casam effort pelo orcaSessionId/chatId no mapa do model', () => {
  const workerSessionId = '44444444-4444-4444-8444-444444444444'
  const chatSessionId = '55555555-5555-4555-8555-555555555555'
  const mapSessionId = '66666666-6666-4666-8666-666666666666'
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }),
      record({ folder: 'lead-bot', id: 'bot-lead', name: 'Lead Bot', agent: 'opencode' }),
      record({ folder: 'repo-bot', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Lead Bot': [
        item({
          number: 95,
          title: 'Worker com effort vivo',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_effort', state: 'working' }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_effort',
        taskId: 'task-effort',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-effort',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-effort',
        bot: 'Lead Bot',
        hostId: 'local',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: workerSessionId,
            address: `orca_session_id:${workerSessionId}`
          }
        ]
      },
      {
        worktreeId: 'wt-home-effort',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: chatSessionId,
            address: `orca_session_id:${chatSessionId}`
          }
        ]
      },
      {
        worktreeId: 'wt-map-effort',
        bot: 'Repo Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: mapSessionId,
            address: `orca_session_id:${mapSessionId}`
          }
        ]
      }
    ],
    workerShows: {},
    orcaAgents: [
      {
        orcaSessionId: workerSessionId,
        agent: 'opencode',
        model: 'opencode-go/deepseek-v4.1-flash',
        effort: 'HIGH',
        effortSource: 'default'
      },
      {
        orcaSessionId: mapSessionId,
        agent: 'opencode',
        effort: 'LOW'
      }
    ],
    botChats: {
      'bot-fe': [
        {
          id: chatSessionId,
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 1_000,
          model: 'opencode-go/deepseek-v4-pro',
          effort: 'MAX',
          effortSource: 'default'
        }
      ],
      'bot-repo': [
        {
          id: mapSessionId,
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 1_000,
          model: 'opencode-go/deepseek-v4.1-flash'
        }
      ]
    }
  })

  const lead = snap.bots.find((bot) => bot.id === 'bot-lead')
  const worker = lead?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_effort')
  assert.equal(worker?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(worker?.effort, 'HIGH')
  assert.equal(worker?.effortSource, 'default')
  assert.equal(worker?.agentIconSrc, 'assets/agent-icons/opencode.png')

  const frontend = snap.bots.find((bot) => bot.id === 'bot-fe')
  const chatSession = frontend?.activeWorkers.find((entry) => entry.kind === 'session')
  assert.equal(chatSession?.modelLabel, 'OpenCode Go · deepseek-v4-pro')
  assert.equal(chatSession?.effort, 'MAX')
  assert.equal(chatSession?.effortSource, 'default')
  assert.equal(frontend?.modelLabel, 'OpenCode Go · deepseek-v4-pro')
  assert.equal(frontend?.effort, 'MAX')
  assert.equal(frontend?.effortSource, 'default')

  const repo = snap.bots.find((bot) => bot.id === 'bot-repo')
  const mapSession = repo?.activeWorkers.find((entry) => entry.kind === 'session')
  assert.equal(mapSession?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(mapSession?.effort, 'LOW')
  assert.equal(mapSession?.effortSource, undefined)
  assert.equal(repo?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  // Topo do card lê só o chat Home: effort do agent list não vaza para o topo.
  assert.equal(repo?.effort, undefined)
  assert.equal(repo?.effortSource, undefined)
})

test('WorkerExecution usa provider/model real do worker-show quando worker-list só informa o motor', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 80,
          title: 'Worker com modelo real no worker-show',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_show', state: 'working' }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_show',
        taskId: 'task-show',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-show',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-show',
        bot: 'Frontend Bot',
        hostId: 'local',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {
      ctx_show: {
        dispatchId: 'ctx_show',
        providerModel: 'opencode/opencode-go/deepseek-v4.1-flash'
      }
    }
  })
  const worker = snap.bots
    .find((bot) => bot.name === 'Frontend Bot')
    ?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_show')
  assert.equal(worker?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(worker?.modelStatus, 'standard')
})

test('WorkerExecution usa modelo explícito do worker-list como standard', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 81,
          title: 'Worker caiu no modelo gratuito',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_free', state: 'working' }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_free',
        taskId: 'task-free',
        state: 'working',
        agent: 'opencode/big-pickle',
        workspace: 'wt-free',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-free',
        bot: 'Frontend Bot',
        hostId: 'local',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const worker = snap.bots
    .find((bot) => bot.name === 'Frontend Bot')
    ?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_free')
  assert.equal(worker?.modelLabel, 'OpenCode · big-pickle')
  assert.equal(worker?.modelStatus, 'standard')
})

test('sessão viva exibe metadado real do agente do worktree e rótulo honesto quando ausente', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }),
      record({ folder: 'build-bot', id: 'bot-cost', name: 'Build Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-session-free',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            agent: 'opencode/big-pickle'
          }
        ]
      },
      {
        worktreeId: 'wt-session-unknown',
        bot: 'Build Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const sessionFree = snap.bots
    .find((bot) => bot.name === 'Frontend Bot')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(sessionFree?.modelLabel, 'OpenCode · big-pickle')
  assert.equal(sessionFree?.modelStatus, 'standard')

  const sessionUnknown = snap.bots
    .find((bot) => bot.name === 'Build Bot')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(sessionUnknown?.modelLabel, 'OpenCode · modelo não especificado (padrão)')
  assert.equal(sessionUnknown?.modelStatus, 'unspecified')
  assert.equal(sessionUnknown?.modelLabel.includes('DeepSeek'), false)
})

test('sessão Home sem model no chat ignora model global do opencode.jsonc e fica neutra', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home-global',
        bot: 'Repo Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {},
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const session = snap.bots
    .find((bot) => bot.name === 'Repo Bot')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(session?.modelLabel, 'OpenCode · modelo não especificado (padrão)')
  assert.equal(session?.modelStatus, 'unspecified')
  assert.equal(session?.modelLabel.includes('deepseek'), false)
})

test('sessão Home usa model do chat (liveModel) e ignora global/launch mesmo quando divergem', () => {
  const sessionId = '11111111-1111-4111-8111-111111111111'
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'integration',
        id: 'bot-repo',
        name: 'Repo Bot',
        agent: 'opencode',
        launchModel: 'opencode-go/deepseek-v4.1-flash'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home-live',
        bot: 'Repo Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: sessionId,
            address: `orca_session_id:${sessionId}`
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-repo': [
        {
          id: sessionId,
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 1_000,
          model: 'opencode-go/glm-5.3'
        }
      ]
    },
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const bot = snap.bots.find((entry) => entry.name === 'Repo Bot')
  const session = bot?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(session?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(session?.modelStatus, 'standard')
  assert.equal(session?.chatId, sessionId)
  assert.equal(bot?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(bot?.modelStatus, 'standard')
})

test('sessão viva usa model de agent list e cai em neutro quando chat/sessão não informam', () => {
  const sessionId = '22222222-2222-4222-8222-222222222222'
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-agent-list',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: sessionId,
            address: `orca_session_id:${sessionId}`
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-fe': [
        { id: sessionId, title: 'Home', home: true, lastActivityAt: NOW - 1_000, model: null }
      ]
    },
    orcaAgents: [
      {
        orcaSessionId: sessionId,
        agent: 'opencode',
        model: 'opencode-go/glm-5.3'
      }
    ]
  })
  const session = snap.bots
    .find((bot) => bot.name === 'Frontend Bot')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(session?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(session?.modelStatus, 'standard')
})

test('linha de subagente usa model vivo da sessão em agent list e fica neutra sem model', () => {
  const liveSessionId = '33333333-3333-4333-8333-333333333333'
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 90,
          title: 'Subagente com modelo vivo',
          status: 'in-progress',
          links: [
            { kind: 'dispatch', ref: 'ctx_live', state: 'working' },
            { kind: 'dispatch', ref: 'ctx_unknown', state: 'working' }
          ]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_live',
        taskId: 'task-live',
        state: 'working',
        agent: 'opencode/opencode-go/deepseek-v4.1-flash',
        workspace: 'wt-live',
        host: 'local'
      },
      {
        dispatchId: 'ctx_unknown',
        taskId: 'task-unknown',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-unknown',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-live',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: liveSessionId,
            address: `orca_session_id:${liveSessionId}`
          }
        ]
      },
      {
        worktreeId: 'wt-unknown',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {
      ctx_live: {
        dispatchId: 'ctx_live',
        providerModel: 'opencode/opencode-go/deepseek-v4.1-flash'
      }
    },
    orcaAgents: [
      {
        orcaSessionId: liveSessionId,
        agent: 'opencode',
        model: 'opencode-go/glm-5.3'
      }
    ],
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const workers = snap.bots.find((bot) => bot.name === 'Frontend Bot')?.activeWorkers ?? []
  const live = workers.find((worker) => worker.dispatchId === 'ctx_live')
  assert.equal(live?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(live?.modelStatus, 'standard')

  const unknown = workers.find((worker) => worker.dispatchId === 'ctx_unknown')
  assert.equal(unknown?.modelLabel, modelLabelFor('opencode'))
  assert.equal(unknown?.modelStatus, 'unspecified')
  assert.equal(unknown?.modelLabel.includes('deepseek'), false)
})

test('modelo global do opencode.jsonc nunca sobrescreve worker supervisionado nem sessão com modelo explícito', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }),
      record({ folder: 'build-bot', id: 'bot-cost', name: 'Build Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 85,
          title: 'Worker supervisionado sem modelo explícito',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_no_model', state: 'working' }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_no_model',
        taskId: 'task-no-model',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-ctx',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-ctx',
        bot: 'Frontend Bot',
        hostId: 'local',
        agents: [{ state: 'working', agentType: 'opencode' }]
      },
      {
        worktreeId: 'wt-home-explicit-free',
        bot: 'Build Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', agent: 'opencode/big-pickle' }]
      }
    ],
    workerShows: {},
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const supervised = snap.bots
    .find((bot) => bot.name === 'Frontend Bot')
    ?.activeWorkers.find((worker) => worker.dispatchId === 'ctx_no_model')
  assert.equal(supervised?.modelLabel, modelLabelFor('opencode'))
  assert.equal(supervised?.modelStatus, 'unspecified')

  const explicitFree = snap.bots
    .find((bot) => bot.name === 'Build Bot')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(explicitFree?.modelLabel, 'OpenCode · big-pickle')
  assert.equal(explicitFree?.modelStatus, 'standard')
})

test('buildItemTimeline propaga modelLabel/modelStatus do worker real', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 82,
      title: 'Worker com modelo real',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_timeline_model',
          state: 'working',
          agent: 'opencode/opencode-go/deepseek-v4.1-flash'
        }
      ]
    }),
    status: 'in-progress',
    stage: 'autor',
    nextStepLabel: 'Executando',
    ownerBotName: 'Frontend Bot',
    ownerEngine: 'opencode',
    workers: [
      {
        dispatchId: 'ctx_timeline_model',
        taskId: 'task-timeline',
        state: 'working',
        agent: null
      }
    ],
    worktrees: [],
    workerShows: {}
  })
  const node = timeline.nodes.find((entry) => entry.kind === 'worker')
  assert.equal(node?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(node?.modelStatus, 'standard')
})

test('buildItemTimeline resolve modelo real de worker concluído via metadados do worktree', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 83,
      title: 'Worker concluído com metadados',
      status: 'reviewing',
      links: [{ kind: 'dispatch', ref: 'ctx_done_model', state: 'succeeded', agent: 'opencode' }]
    }),
    status: 'reviewing',
    stage: 'auditor',
    nextStepLabel: 'Revisando',
    ownerBotName: 'Frontend Bot',
    ownerEngine: 'opencode',
    workers: [
      {
        dispatchId: 'ctx_done_model',
        taskId: 'task-done',
        state: 'succeeded',
        agent: 'opencode',
        workspace: 'wt-done-model'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-done-model',
        bot: 'Frontend Bot',
        agents: [
          { state: 'done', agentType: 'opencode', provider: 'opencode-go', model: 'deepseek-v4.1-flash' }
        ]
      }
    ],
    workerShows: {}
  })
  const node = timeline.nodes.find((entry) => entry.kind === 'worker')
  assert.equal(node?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(node?.modelStatus, 'standard')
})

test('buildItemTimeline não grava rótulo de modelo não especificado quando só há o motor', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 84,
      title: 'Worker sem modelo registrado',
      status: 'reviewing',
      links: [{ kind: 'dispatch', ref: 'ctx_done_plain', state: 'succeeded' }]
    }),
    status: 'reviewing',
    stage: 'auditor',
    nextStepLabel: 'Revisando',
    ownerBotName: 'Frontend Bot',
    ownerEngine: 'opencode',
    workers: [
      {
        dispatchId: 'ctx_done_plain',
        taskId: 'task-done-plain',
        state: 'succeeded',
        agent: 'opencode'
      }
    ],
    worktrees: [],
    workerShows: {}
  })
  const node = timeline.nodes.find((entry) => entry.kind === 'worker')
  assert.equal(node?.agent, 'opencode')
  assert.equal(node?.modelLabel, undefined)
  assert.equal(node?.modelStatus, 'unspecified')
  assert.equal(node?.modelLabel?.includes('modelo não especificado') ?? false, false)
})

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


test('formatUtcTimesToBrasilia aplicado em nextStepLabel/waitingReason/question do snapshot', () => {
  const snap = buildSnapshot({
    now: Date.UTC(2026, 11, 14, 18, 0, 0),
    showDoneHours: 72,
    bots: [
      {
        folder: 'frontend-bot',
        id: 'frontend-bot',
        name: 'Frontend Bot',
        agent: 'opencode',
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
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        {
          number: 77,
          title: 'Item com horário UTC',
          status: 'waiting',
          question: 'Revisar às 18:00 UTC',
          wait: { text: 'Janela 2026-12-14 18:00 UTC' },
          updatedAt: Date.UTC(2026, 11, 14, 12, 0, 0)
        }
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const item = snap.items.find((it) => it.number === 77)
  assert.ok(item)
  assert.equal(item?.question, 'Revisar às 15:00 BRT')
  assert.equal(item?.waitText?.includes('14/12/2026 15:00 BRT'), true)
  assert.equal(item?.waitingReason?.includes('14/12/2026 15:00 BRT'), true)
  assert.equal((item?.nextStepLabel ?? '').includes('UTC'), false)
})

test('WorkerExecution não usa worktreeAgent.taskTitle como fallback de progressHint', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      { dispatchId: 'ctx_no_prog', taskId: 't1', state: 'working', workspace: 'wt-1', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-1',
        bot: 'Frontend Bot',
        hostId: 'local',
        agents: [{ state: 'working', agentType: 'opencode', taskTitle: 'Implementar sub-card' }]
      }
    ],
    workerShows: {}
  })
  const worker = snap.bots[0].activeWorkers[0]
  assert.equal(worker.title, 'Implementar sub-card')
  assert.equal(worker.progressHint, undefined)
  assert.equal(worker.fullProgressHint, undefined)
})

test('WorkerExecution prioriza agentSource com / e não herda parent.agent quando sem metadado', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    ownerName: 'Alice',
    bots: [
      record({ folder: 'studio-bot', id: 'bot-lead', name: 'Lead Bot', agent: 'antigravity' }),
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Lead Bot': [
        item({
          number: 201,
          title: 'Item com link específico',
          status: 'in-progress',
          links: [
            {
              kind: 'dispatch',
              ref: 'ctx_spec',
              state: 'working',
              agent: 'opencode/opencode-go/deepseek-v4.1-flash'
            }
          ]
        })
      ]
    },
    workers: [
      { dispatchId: 'ctx_spec', taskId: 't-spec', state: 'working', agent: 'opencode', workspace: 'wt-spec', host: 'local' },
      { dispatchId: 'ctx_neutral', taskId: 't-neut', state: 'working', agent: null, workspace: 'wt-neut', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-spec',
        bot: 'Lead Bot',
        hostId: 'local',
        agents: [{ state: 'working', agentType: 'opencode' }]
      },
      {
        worktreeId: 'wt-neut',
        bot: 'Lead Bot',
        hostId: 'local',
        agents: [{ state: 'working' }]
      },
      {
        worktreeId: 'wt-sess',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working' }]
      }
    ],
    workerShows: {}
  })
  const lead = snap.bots.find((b) => b.name === 'Lead Bot')!
  const specWorker = lead.activeWorkers.find((w) => w.dispatchId === 'ctx_spec')!
  assert.equal(specWorker.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(specWorker.agentIconSrc, 'assets/agent-icons/opencode.png')

  const neutralWorker = lead.activeWorkers.find((w) => w.dispatchId === 'ctx_neutral')!
  assert.equal(neutralWorker.agent, 'other')
  assert.equal(neutralWorker.agentIconSrc, '')
  assert.equal(neutralWorker.modelLabel, 'Worker')

  const fe = snap.bots.find((b) => b.name === 'Frontend Bot')!
  const session = fe.activeWorkers.find((w) => w.kind === 'session')!
  assert.equal(session.agent, 'opencode')
  assert.equal(session.agentIconSrc, 'assets/agent-icons/opencode.png')
})

test('buildItemTimeline não atribui motor do bot dono a worker sem metadado de agente', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 96,
      title: 'Worker sem agente',
      status: 'in-progress',
      links: [{ kind: 'dispatch', ref: 'ctx_no_agent', state: 'completed' }]
    }),
    status: 'reviewing',
    stage: 'autor',
    nextStepLabel: 'Validando',
    ownerBotName: 'Lead Bot',
    ownerEngine: 'antigravity',
    workers: [{ dispatchId: 'ctx_no_agent', taskId: 't', state: 'succeeded', agent: null }],
    worktrees: [],
    workerShows: {}
  })
  const workerNode = timeline.nodes.find((node) => node.kind === 'worker')
  assert.equal(workerNode?.agent, 'other')
  assert.equal(workerNode?.agentIconSrc, null)
  assert.equal(workerNode?.title, 'Worker · ctx_no_agent')
})

test('buildSnapshot preserva campos integrais para tooltips quando textos são encurtados', () => {
  const longTitle = `Título completo ${'x'.repeat(230)}`
  const longProgress = `Progresso completo ${'y'.repeat(230)}`
  const longMsg = `Mensagem completa ${'z'.repeat(200)}`
  const longToolInput = `node --test ${'a'.repeat(160)}`
  const longQuestion = `Pergunta longa ${'q'.repeat(260)}`
  const longDesc = `Descrição longa ${'d'.repeat(340)}`
  const longDone = `Critério longo ${'c'.repeat(340)}`

  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 505,
          title: 'Item com textos longos',
          status: 'needs-you',
          question: longQuestion,
          description: longDesc,
          doneMeans: longDone,
          links: [{ kind: 'dispatch', ref: 'ctx_long', state: 'working', title: longTitle }]
        })
      ]
    },
    workers: [
      { dispatchId: 'ctx_long', taskId: 't-long', state: 'working', agent: 'opencode', workspace: 'wt-long', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-long',
        bot: 'Frontend Bot',
        hostId: 'local',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            toolName: 'bash',
            toolInput: longToolInput,
            lastAssistantMessage: longMsg
          }
        ]
      }
    ],
    workerShows: {
      ctx_long: { dispatchId: 'ctx_long', progressNote: longProgress }
    }
  })

  const it = snap.items.find((entry) => entry.number === 505)!
  assert.ok(it.nextStepLabel.length <= 280)
  assert.ok((it.fullNextStepLabel ?? '').includes(longQuestion))
  assert.equal(it.description?.length, 300)
  assert.equal(it.fullDescription, longDesc)
  assert.equal(it.doneMeans?.length, 300)
  assert.equal(it.fullDoneMeans, longDone)

  const w = snap.bots[0].activeWorkers[0]
  assert.equal(w.title?.length, 200)
  assert.equal(w.fullTitle, longTitle)
  assert.equal(w.progressHint?.length, 200)
  assert.equal(w.fullProgressHint, longProgress)
  assert.equal(w.lastMessage?.length, 160)
  assert.equal(w.fullLastMessage, longMsg)
  assert.equal(w.toolInput?.length, 120)
  assert.equal(w.fullToolText, `bash: ${longToolInput}`)
})

test('buildLiveSessions preserva host SSH do bot quando worktree não informa hostId/hostLabel', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })],
    botMeta: [
      {
        id: 'bot-dev',
        name: 'Dev Bot',
        agent: 'opencode',
        hostId: 'runtime:remote-1',
        hostKind: 'ssh',
        hostDetail: 'paired-env'
      }
    ],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'folder:00000000-0000-4000-8000-000000000014',
        bot: 'Dev Bot',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })

  const dev = snap.bots[0]
  assert.equal(dev.hostKind, 'ssh')
  assert.equal(dev.hostId, 'runtime:remote-1')
  assert.equal(dev.activeWorkers.length, 1)
  const session = dev.activeWorkers[0]
  assert.equal(session.kind, 'session')
  assert.equal(session.host, 'SSH')
  assert.equal(session.hostKind, 'ssh')
  assert.equal(session.hostId, 'runtime:remote-1')
  assert.equal(session.hostDetail, 'paired-env')
})

test('itens e chats indexados por bot.id e por escopo:nome não colidem entre homônimos', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'dev-bot', id: 'bot-local', name: 'Dev Bot', agent: 'opencode' }),
      record({ folder: 'dev-bot', id: 'bot-remote', name: 'Dev Bot', agent: 'opencode' })
    ],
    botMeta: [
      { id: 'bot-local', name: 'Dev Bot', agent: 'opencode', hostId: 'local', hostKind: 'local' },
      {
        id: 'bot-remote',
        name: 'Dev Bot',
        agent: 'opencode',
        paused: true,
        hostId: 'runtime:remote-1',
        hostKind: 'ssh'
      }
    ],
    itemsByBotName: {
      'bot-local': [item({ number: 501, title: 'Item local', status: 'in-progress' })],
      'remote:Dev Bot': [item({ number: 502, title: 'Item remoto', status: 'waiting' })]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const local = snap.bots.find((bot) => bot.id === 'bot-local')
  const remote = snap.bots.find((bot) => bot.id === 'bot-remote')
  assert.equal(local?.openItemsCount, 1)
  assert.equal(remote?.openItemsCount, 1)
  assert.deepEqual(
    snap.items.filter((entry) => entry.ownerBotId === 'bot-local').map((entry) => entry.number),
    [501]
  )
  assert.deepEqual(
    snap.items.filter((entry) => entry.ownerBotId === 'bot-remote').map((entry) => entry.number),
    [502]
  )
})

test('chats por bot.id alimentam a sessão viva correta entre homônimos', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'dev-bot', id: 'bot-local', name: 'Dev Bot', agent: 'opencode' }),
      record({ folder: 'dev-bot', id: 'bot-remote', name: 'Dev Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-local',
        bot: 'Dev Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-local': [{ id: 'chat-local', title: 'Chat local', lastActivityAt: NOW }]
    }
  })
  const local = snap.bots.find((bot) => bot.id === 'bot-local')
  const remote = snap.bots.find((bot) => bot.id === 'bot-remote')
  assert.equal(local?.activeWorkers[0]?.chatId, 'chat-local')
  assert.equal(remote?.activeWorkers.length, 1)
  assert.notEqual(remote?.activeWorkers[0]?.chatId, 'chat-local')
})

test('worktree.identity.key propaga para worker, timeline e linkedWorkspace do item', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 503,
          title: 'Abrir worktree local',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_identity', state: 'working', startedAt: NOW - 1_000 }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_identity',
        taskId: 'task-identity',
        state: 'working',
        workspace: 'wt-identity',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-identity',
        bot: 'Frontend Bot',
        hostId: 'local',
        branch: 'refs/heads/fix/identity',
        identity: { key: 'repo-1::/work/ui' },
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', stateStartedAt: NOW - 1_000 }]
      }
    ],
    workerShows: {}
  })
  const worker = snap.bots[0].activeWorkers[0]
  assert.equal(worker.worktreeIdentityKey, 'repo-1::/work/ui')
  const flowItem = snap.items.find((entry) => entry.number === 503)
  assert.equal(flowItem?.linkedWorkspaceIdentityKey, 'repo-1::/work/ui')
  const workerNode = flowItem?.timelineNodes?.find((node) => node.kind === 'worker')
  assert.equal(workerNode?.worktreeIdentityKey, 'repo-1::/work/ui')
})

test('Bloco B: próximo passo em 1·Autor só cita PR/CI com PR real linkado (sem chute por regex)', () => {
  const plain = item({ number: 601, title: 'Implementar refinamentos', status: 'in-progress' })
  assert.equal(
    deriveNextStep(plain, 'in-progress', 'autor', 'ctx_a'),
    'Worker ctx_a executando'
  )
  assert.equal(
    deriveNextStep(plain, 'in-progress', 'autor', 'ctx_a', 240, {
      currentTool: 'bash',
      ownerBotName: 'Frontend Bot'
    }),
    'Worker ctx_a executando (bash) · aguardando revisão do Frontend Bot'
  )

  const linkedPr = item({
    number: 602,
    title: 'Abrir PR da feature',
    status: 'in-progress',
    links: [{ kind: 'pr', ref: 'https://github.com/acme/repo/pull/7' }]
  })
  assert.match(
    deriveNextStep(linkedPr, 'in-progress', 'autor', 'ctx_b'),
    /Worker ctx_b executando · abrir PR \/ aguardar CI/
  )

  const mentionedPr = item({
    number: 603,
    title: 'Ajustes finais do PR',
    status: 'in-progress',
    doneMeans: 'PR aprovado e CI verde.'
  })
  assert.equal(
    deriveNextStep(mentionedPr, 'in-progress', 'autor', 'ctx_c'),
    'Worker ctx_c executando'
  )
  assert.equal(
    deriveNextStep(mentionedPr, 'in-progress', 'autor', 'ctx_c', 240, {
      ownerBotName: 'Frontend Bot'
    }),
    'Worker ctx_c executando · aguardando revisão do Frontend Bot'
  )

  const linkedPrNumber = item({
    number: 606,
    title: 'Ajustes finais',
    status: 'in-progress',
    links: [{ kind: 'pr', pr: { number: 42, state: 'open' } }]
  })
  assert.equal(
    deriveNextStep(linkedPrNumber, 'in-progress', 'autor', 'ctx_f'),
    'Worker ctx_f executando · abrir PR / aguardar CI'
  )

  const withWait = item({
    number: 604,
    title: 'Aguardando revisão',
    status: 'in-progress',
    wait: { text: 'revisão do Lead Bot' }
  })
  assert.equal(
    deriveNextStep(withWait, 'in-progress', 'autor', 'ctx_d'),
    'Aguardando revisão do Lead Bot'
  )

  const withQuestion = item({
    number: 605,
    title: 'Decisão',
    status: 'in-progress',
    question: 'Qual caminho seguir?'
  })
  assert.equal(
    deriveNextStep(withQuestion, 'in-progress', 'autor', 'ctx_e'),
    'Aguardando sua decisão: Qual caminho seguir?'
  )

  assert.equal(
    byNumber(3).nextStepLabel.includes('abrir PR / aguardar CI'),
    false
  )
  assert.ok(byNumber(3).nextStepLabel.includes('aguardando revisão do Frontend Bot'))
})

test('Bloco B: sessão Home expõe prompt do agente com fallback para chat.lastAsked', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-session',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            prompt: 'Pedido longo da sessão Home para organizar os cards',
            lastAssistantMessage: 'ok'
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'Frontend Bot': [
        {
          id: 'chat-home',
          title: 'Home',
          home: true,
          lastAsked: 'Pergunta alternativa do chat'
        }
      ]
    }
  })
  const session = snap.bots[0].activeWorkers[0]
  assert.equal(session.kind, 'session')
  assert.equal(session.prompt, 'Pedido longo da sessão Home para organizar os cards')
  assert.equal(session.fullPrompt, 'Pedido longo da sessão Home para organizar os cards')

  const fallback = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-session-2',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', prompt: '   ' }]
      }
    ],
    workerShows: {},
    botChats: {
      'Frontend Bot': [
        {
          id: 'chat-home-2',
          title: 'Home',
          home: true,
          lastAsked: 'Pedido vindo do lastAsked do chat'
        }
      ]
    }
  })
  const sessionFallback = fallback.bots[0].activeWorkers[0]
  assert.equal(sessionFallback.prompt, 'Pedido vindo do lastAsked do chat')
  assert.equal(sessionFallback.fullPrompt, 'Pedido vindo do lastAsked do chat')
})

test('bug value?.trim: question objeto em needs-you extrai texto limpo e formata BRT', () => {
  const snap = buildSnapshot({
    now: Date.UTC(2026, 11, 14, 18, 0, 0),
    showDoneHours: 24,
    bots: [record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Repo Bot': [
        item({
          number: 285,
          title: 'Decidir estratégia de backup',
          status: 'needs-you',
          question: {
            eventId: 'e2650',
            text: '  Revisar às 18:00 UTC  ',
            gist: 'gist não deve vencer text'
          },
          updatedAt: Date.UTC(2026, 11, 14, 12, 0, 0)
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const entry = snap.items.find((candidate) => candidate.number === 285)
  assert.ok(entry)
  assert.equal(entry?.question, 'Revisar às 15:00 BRT')
  assert.equal(entry?.nextStepLabel, 'Aguardando sua decisão: Revisar às 15:00 BRT')
  assert.equal(JSON.stringify(entry).includes('[object Object]'), false)
})

test('bug value?.trim: question objeto em in-progress com worker/stage review-local não lança erro', () => {
  const questionObject = {
    eventId: 'e2651',
    text: '  Validar plano de migração?  ',
    gist: 'gist alternativo'
  }
  const raw = item({
    number: 286,
    title: 'Migrar banco',
    status: 'in-progress',
    question: questionObject,
    links: [{ kind: 'dispatch', ref: 'ctx_review', state: 'working', startedAt: NOW - 1_000 }]
  })
  assert.equal(
    deriveNextStep(raw, 'in-progress', 'review-local', 'ctx_review'),
    'Aguardando sua decisão: Validar plano de migração?'
  )
  assert.equal(
    deriveNextStep(raw, 'needs-you', 'human-gate'),
    'Aguardando sua decisão: Validar plano de migração?'
  )

  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: { 'Repo Bot': [raw] },
    workers: [
      {
        dispatchId: 'ctx_review',
        taskId: 'task-review',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-review',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-review',
        bot: 'Repo Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const entry = snap.items.find((candidate) => candidate.number === 286)
  assert.ok(entry)
  assert.equal(entry?.question, 'Validar plano de migração?')
  assert.equal(
    entry?.nextStepLabel,
    'Worker ctx_review executando · aguardando revisão do Repo Bot'
  )
  assert.equal(entry?.nextStepLabel.includes('[object Object]'), false)
})

test('question objeto usa gist como fallback quando text está ausente ou em branco', () => {
  assert.equal(
    deriveNextStep(
      item({ number: 287, title: 'Fallback gist', status: 'needs-you', question: { eventId: 'e1', text: '   ', gist: '  Usar gist?  ' } }),
      'needs-you',
      'human-gate'
    ),
    'Aguardando sua decisão: Usar gist?'
  )
  assert.equal(
    deriveNextStep(
      item({ number: 288, title: 'Sem pergunta', status: 'needs-you', question: { eventId: 'e2' } }),
      'needs-you',
      'human-gate'
    ),
    'Aguardando sua decisão'
  )
})

test('resiliência: campos inesperados (objeto/número) não quebram cleanText/extractPrInfo nem o snapshot', () => {
  const malformed = item({
    number: 289,
    title: 'Entrada hostil',
    status: 'needs-you',
    question: {
      eventId: 'e3',
      text: { invalido: true } as unknown as string,
      gist: 42 as unknown as string
    },
    wait: { text: { texto: 'objeto' } as unknown as string },
    description: 123 as unknown as string,
    doneMeans: { criterio: 'objeto' } as unknown as string
  })
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: { 'Repo Bot': [malformed] },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const entry = snap.items.find((candidate) => candidate.number === 289)
  assert.ok(entry)
  assert.equal(entry?.question, undefined)
  assert.equal(entry?.description, undefined)
  assert.equal(entry?.doneMeans, undefined)
  assert.equal(entry?.nextStepLabel, 'Aguardando sua decisão')
  assert.equal(JSON.stringify(entry).includes('[object Object]'), false)

  assert.equal(
    deriveNextStep(
      item({ number: 290, title: 'Espera hostil', status: 'waiting', wait: { text: 99 as unknown as string } }),
      'waiting',
      'autor'
    ),
    'Aguardando liberação externa'
  )

  const hostilePr = extractPrInfo(
    item({
      number: 291,
      title: 'PR hostil',
      status: 'waiting',
      links: [
        {
          kind: 'pr',
          pr: {
            ref: 7 as unknown as string,
            url: { href: 'x' } as unknown as string,
            state: { nome: 'open' } as unknown as string,
            checks: 1 as unknown as string,
            worktreeId: ['wt'] as unknown as string
          }
        }
      ]
    })
  )
  assert.equal(hostilePr, undefined)

  const stringPr = extractPrInfo(
    item({
      number: 292,
      title: 'PR com estado hostil',
      status: 'waiting',
      links: [
        {
          kind: 'pr',
          pr: 'https://github.com/acme/repo/pull/292',
          state: { nome: 'open' } as unknown as string
        }
      ]
    })
  )
  assert.deepEqual(stringPr, {
    url: 'https://github.com/acme/repo/pull/292',
    number: 292
  })
})

test('Bloco B: item expõe origem, repositório, sessão amigável e host vem do worktree/bot', () => {
  const longDescription = `Pedido de Alice via Lead Bot: implementar os refinamentos do drawer com testes e validação completa. ${'Detalhe '.repeat(30)}`
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    ownerName: 'Alice',
    bots: [
      record({ folder: 'studio-bot', id: 'bot-lead', name: 'Lead Bot', agent: 'antigravity' }),
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 701,
          title: 'Refinamentos do drawer',
          status: 'in-progress',
          description: longDescription,
          chat: { id: '00000000-0000-4000-8000-000000000015' },
          links: [{ kind: 'dispatch', ref: 'ctx_drawer', state: 'working', startedAt: NOW - 5_000 }]
        }),
        item({
          number: 702,
          title: 'Chat secundário',
          status: 'in-progress',
          chat: { id: 'chat-secondary-1234', title: 'Revisar deploy' }
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_drawer',
        taskId: 'task-drawer',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-drawer',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-drawer',
        bot: 'Frontend Bot',
        hostId: 'local',
        path: '/home/user/src/team-flow-cockpit',
        branch: 'example-org/feat-cockpit-refinamentos-drawer',
        agents: [{ state: 'working', agentType: 'opencode', toolName: 'bash' }]
      }
    ],
    workerShows: {},
    botChats: {
      'Frontend Bot': [
        {
          id: '00000000-0000-4000-8000-000000000015',
          title: 'Home',
          home: true
        },
        {
          id: 'chat-secondary-1234',
          title: 'Revisar deploy',
          home: false
        }
      ]
    }
  })

  const main = snap.items.find((entry) => entry.number === 701)!
  assert.equal(main.originRequester, 'Alice')
  assert.equal(main.originVia, 'Lead Bot')
  assert.equal(main.originLabel, 'Pedido de Alice via Lead Bot')
  assert.equal(main.repoName, 'team-flow-cockpit')
  assert.equal(main.chatTitle, 'Home Chat')
  assert.equal(main.chatIsHome, true)
  assert.equal(main.nextStepLabel, 'Worker ctx_drawer executando (bash) · aguardando revisão do Frontend Bot')

  const secondary = snap.items.find((entry) => entry.number === 702)!
  assert.equal(secondary.chatTitle, 'Revisar deploy')
  assert.equal(secondary.chatIsHome, false)

  assert.equal(
    deriveItemOrigin(
      item({
        number: 703,
        title: 'Fallback',
        status: 'in-progress',
        description: 'Ajustar layout do painel'
      }),
      'Frontend Bot',
      ['Frontend Bot']
    ).label,
    'Via Frontend Bot'
  )
  assert.equal(
    deriveItemOrigin(
      item({
        number: 704,
        title: 'Handoff',
        status: 'in-progress',
        links: [
          {
            kind: 'handoff',
            title: 'Handoff Lead Bot → Frontend Bot',
            report: { subject: 'Delegado por Lead Bot' }
          }
        ]
      }),
      'Frontend Bot',
      ['Lead Bot', 'Frontend Bot']
    ).via,
    'Lead Bot'
  )
  assert.equal(
    deriveItemOrigin(
      item({
        number: 705,
        title: 'Sem bot conhecido',
        status: 'in-progress',
        description: 'Pedido de Alice via Operador-XPTO'
      }),
      'Frontend Bot',
      ['Frontend Bot'],
      { ownerName: 'Alice' }
    ).label,
    'Pedido de Alice via Operador-XPTO'
  )
})

test('sessionBots: mapeia sessionId (lowercase, sem prefixo) -> bot a partir do worktree ps e bot chats', () => {
  const feAvatar = { kind: 'asset' as const, src: 'assets/bot-mascots/E1.svg' }
  const leadAvatar = { kind: 'data' as const, src: 'data:image/png;base64,LEAD' }
  const botRecords = [
    record({
      folder: 'frontend-bot',
      id: 'bot-fe',
      name: 'Frontend Bot',
      agent: 'opencode',
      avatar: feAvatar,
      avatarColor: '#0f766e'
    }),
    record({
      folder: 'studio-bot',
      id: 'bot-lead',
      name: 'Lead Bot',
      agent: 'antigravity',
      avatar: leadAvatar,
      avatarColor: '#6d28d9'
    })
  ]
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: botRecords,
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    workerShows: {},
    worktrees: [
      {
        worktreeId: 'wt-fe-home',
        bot: 'Frontend Bot',
        botHome: true,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            address: 'orca_session_id:00000000-0000-4000-8000-000000000003'
          },
          {
            state: 'done',
            agentType: 'opencode',
            orcaSessionId: '00000000-0000-4000-8000-000000000016'
          },
          {
            state: 'working',
            agentType: 'opencode',
            terminal: '--terminal orca_session_id:00000000-0000-4000-8000-000000000017'
          }
        ]
      },
      {
        worktreeId: 'wt-lead',
        bot: 'studio-bot',
        agents: [
          {
            state: 'working',
            agentType: 'antigravity',
            terminal: 'ORCA_SESSION_ID:00000000-0000-4000-8000-000000000018'
          }
        ]
      }
    ],
    botChats: {
      'bot-fe': [
        {
          id: '00000000-0000-4000-8000-000000000019',
          title: 'Outro chat do Frontend'
        },
        {
          id: 'chat-secundario',
          orcaSessionId: 'orca_session_id:00000000-0000-4000-8000-000000000020',
          title: 'Chat com session id explícito'
        }
      ]
    }
  })

  const feSession = snap.sessionBots['00000000-0000-4000-8000-000000000003']
  assert.ok(feSession)
  assert.equal(feSession.botId, 'bot-fe')
  assert.equal(feSession.botName, 'Frontend Bot')
  assert.equal(Object.prototype.hasOwnProperty.call(feSession, 'avatar'), false)
  assert.equal(feSession.accentHex, '#0f766e')
  assert.equal(feSession.lastSeenAtMs, NOW)
  assert.deepEqual(snap.bots.find((bot) => bot.id === 'bot-fe')?.avatar, feAvatar)

  const feSecond = snap.sessionBots['00000000-0000-4000-8000-000000000016']
  const feThird = snap.sessionBots['00000000-0000-4000-8000-000000000017']
  assert.equal(feSecond?.botId, 'bot-fe', 'bot com múltiplas sessões mapeia todas para o mesmo dono')
  assert.equal(feThird?.botId, 'bot-fe')
  assert.equal(Object.prototype.hasOwnProperty.call(feThird, 'avatar'), false)

  const leadSession = snap.sessionBots['00000000-0000-4000-8000-000000000018']
  assert.equal(leadSession?.botId, 'bot-lead', 'bot casado por pasta também resolve')
  assert.equal(leadSession?.botName, 'Lead Bot')
  assert.equal(Object.prototype.hasOwnProperty.call(leadSession, 'avatar'), false)
  assert.deepEqual(snap.bots.find((bot) => bot.id === 'bot-lead')?.avatar, leadAvatar)

  assert.equal(
    snap.sessionBots['00000000-0000-4000-8000-000000000019']?.botId,
    'bot-fe',
    'chat conhecido do bot (id UUID) também alimenta o mapa'
  )
  assert.equal(
    snap.sessionBots['00000000-0000-4000-8000-000000000020']?.botId,
    'bot-fe',
    'orcaSessionId explícito do chat entra normalizado'
  )
  assert.equal(snap.sessionBots['00000000-0000-4000-8000-000000000021'], undefined)
})


test('overlay local aplica papéis, cores, avatar, estágios, rótulos, ownerName e remoteLabel no snapshot', () => {
  const baseItem = item({
    number: 91,
    title: 'Merge da entrega',
    status: 'in-progress',
    assignee: { kind: 'bot', botId: 'bot-review', name: 'Review Bot' }
  })
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'review-bot-folder', id: 'bot-review', name: 'Review Bot', agent: 'antigravity' })],
    botMeta: [],
    itemsByBotName: { 'Review Bot': [baseItem] },
    workers: [],
    worktrees: [],
    workerShows: {},
    localOverlay: {
      ownerName: 'Alice',
      remoteLabel: 'Workstation',
      botRoles: { 'review-bot-folder': 'Revisão customizada' },
      botAccents: { 'bot-review': '#123456' },
      botAvatars: { 'Review Bot': 'data:image/png;base64,AAAA' },
      botStages: { 'Review Bot': 'integration' },
      stageLabels: { integration: '3·Entrega customizada' }
    }
  })
  assert.equal(snap.ownerName, 'Alice')
  assert.equal(snap.remoteLabel, 'Workstation')
  assert.equal(snap.stageLabels?.integration, '3·Entrega customizada')
  const bot = snap.bots.find((entry) => entry.id === 'bot-review')
  assert.equal(bot?.fullRoleLabel, 'Revisão customizada')
  assert.equal(bot?.roleLabel, 'Revisão customizada')
  assert.equal(bot?.accentHex, '#123456')
  assert.deepEqual(bot?.avatar, { kind: 'data', src: 'data:image/png;base64,AAAA' })
  const entry = snap.items.find((candidate) => candidate.number === 91)
  assert.equal(entry?.currentStage, 'integration')
  assert.equal(stageLongLabel('integration', snap.stageLabels), '3·Entrega customizada')
})

test('BotNode preserva fullRoleLabel do SOUL.md vencendo specialty truncado do CLI', () => {
  const soulParagraph =
    'Contribuir e dar suporte ao Orca e ao team-flow-cockpit diretamente no Windows, com workspaces locais e validações Linux delegadas ao Xeon via --on homelab-backend-tailscale, mantendo entrega verificável, registro de SHA e evidências em cada PR.'
  const cliSpecialty = `${soulParagraph.slice(0, 111)}…`
  assert.ok(soulParagraph.length >= 220)
  assert.equal(cliSpecialty.length, 112)
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'orca-dev',
        id: 'bot-orca-dev',
        name: 'Orca-Dev',
        agent: 'opencode',
        fullRoleLabel: soulParagraph
      })
    ],
    botMeta: [
      { id: 'bot-orca-dev', name: 'Orca-Dev', agent: 'opencode', specialty: cliSpecialty }
    ],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-orca-dev')
  assert.equal(bot?.fullRoleLabel, soulParagraph)
  assert.equal(bot?.fullRoleLabel?.includes('…'), false)
  assert.equal(bot?.fullRoleLabel === cliSpecialty, false)
  assert.equal(bot?.roleLabel.length, 120)
  assert.equal(bot?.roleLabel.endsWith('…'), true)
})

test('derivação de estágio usa sinais reais (PR, worker, handoff) e botStages como override explícito', () => {
  const prItem = item({
    number: 92,
    title: 'Revisar PR',
    status: 'in-progress',
    links: [
      {
        kind: 'pr',
        ref: 'https://github.com/acme/repo/pull/12',
        pr: { number: 12, url: 'https://github.com/acme/repo/pull/12', state: 'open' }
      }
    ]
  })
  assert.equal(deriveStage(prItem, 'in-progress'), 'auditor')
  assert.equal(deriveStage({ ...prItem, title: 'Merge da integração', links: [] }, 'in-progress'), 'autor')
  assert.equal(
    deriveStage(
      {
        ...prItem,
        title: 'Deploy de release',
        links: [
          {
            kind: 'pr',
            ref: 'https://github.com/acme/repo/pull/12',
            pr: { number: 12, url: 'https://github.com/acme/repo/pull/12', state: 'merged' }
          }
        ]
      },
      'in-progress'
    ),
    'release'
  )
  assert.equal(
    deriveStage(prItem, 'in-progress', {
      signals: {
        activeAuthorWorker: true,
        activeWorkerCount: 1,
        ownerBotId: 'bot-fe',
        ownerBotName: 'Frontend Bot'
      }
    }),
    'autor'
  )
  assert.equal(
    deriveStage(prItem, 'in-progress', {
      signals: { handoffTargetName: 'Repo-Xeon', handoffTargetKind: 'integration' }
    }),
    'integration'
  )
  assert.equal(
    deriveStage(prItem, 'in-progress', {
      signals: { handoffTargetName: 'Validador-Entregas', handoffTargetKind: 'validation' }
    }),
    'release'
  )
  assert.equal(
    deriveStage(
      { ...prItem, title: 'Tarefa qualquer', links: [], assignee: { name: 'Bot Custom' } },
      'in-progress',
      { botStages: { 'bot custom': 'release' } }
    ),
    'release'
  )
})

test('origem genérica: pedido direto sem ownerName e requester quando ownerName configurado', () => {
  const direct = deriveItemOrigin(
    item({ number: 93, title: 'Item', status: 'in-progress', description: 'Pedido direto via Bot A' }),
    'Bot B',
    ['Bot A', 'Bot B']
  )
  assert.equal(direct.direct, true)
  assert.equal(direct.requester, undefined)
  assert.equal(direct.label, 'Pedido direto via Bot A')

  const configured = deriveItemOrigin(
    item({ number: 94, title: 'Item', status: 'in-progress', description: 'Pedido de Alice via Bot A' }),
    'Bot B',
    ['Bot A', 'Bot B'],
    { ownerName: 'Alice' }
  )
  assert.equal(configured.requester, 'Alice')
  assert.equal(configured.via, 'Bot A')
  assert.equal(configured.label, 'Pedido de Alice via Bot A')
})

// --- Bloco C: reconciliação pura, classificação e falsos positivos ----------------------

test('Bloco C: título/doneMeans não promovem estágio; PR aberto vira auditor e PR mergeado vira release', () => {
  const doneOnly = item({
    number: 1001,
    title: 'Ajustar card do drawer',
    status: 'in-progress',
    doneMeans: 'Testado antes do merge com revisão.'
  })
  assert.equal(deriveStage(doneOnly, 'in-progress'), 'autor')

  const titleMerge = item({
    number: 1003,
    title: 'Merge da entrega · resolve-conflict',
    status: 'waiting',
    doneMeans: 'Testado antes do merge.'
  })
  assert.equal(deriveStage(titleMerge, 'waiting'), 'autor')

  const openPr = item({
    number: 1002,
    title: 'Deploy de release app.asar',
    status: 'waiting',
    links: [
      {
        kind: 'pr',
        ref: 'https://github.com/acme/repo/pull/42',
        pr: { number: 42, url: 'https://github.com/acme/repo/pull/42', state: 'open' }
      }
    ]
  })
  assert.equal(deriveStage(openPr, 'waiting'), 'auditor')

  const mergedPr = item({
    number: 1004,
    title: 'Release de produção',
    status: 'waiting',
    links: [
      {
        kind: 'pr',
        ref: 'https://github.com/acme/repo/pull/43',
        pr: { number: 43, url: 'https://github.com/acme/repo/pull/43', state: 'merged' }
      }
    ]
  })
  assert.equal(deriveStage(mergedPr, 'waiting'), 'release')

  const doneReleaseNoPr = item({
    number: 1005,
    title: 'Ajustar detalhe',
    status: 'in-progress',
    doneMeans: 'Pronto para deploy.'
  })
  assert.equal(deriveStage(doneReleaseNoPr, 'in-progress'), 'autor')
})

test('Bloco C: deriveNextStep com dispatch ativo não sobrepõe wait/question residuais', () => {
  const residual = item({
    number: 1010,
    title: 'Ajustar drawer',
    status: 'in-progress',
    wait: { text: 'revisão antiga' },
    question: 'Pergunta residual?'
  })
  assert.equal(
    deriveNextStep(residual, 'in-progress', 'autor', 'ctx_active', 240, {
      activeDispatches: new Set(['ctx_active']),
      ownerBotName: 'Frontend Bot'
    }),
    'Worker ctx_active executando · aguardando revisão do Frontend Bot'
  )
  assert.equal(
    deriveNextStep(residual, 'in-progress', 'autor', 'ctx_active', 240, {
      currentTool: 'bash',
      ownerBotName: 'Frontend Bot'
    }),
    'Worker ctx_active executando (bash) · aguardando revisão do Frontend Bot'
  )
  assert.equal(
    deriveNextStep(residual, 'in-progress', 'autor', 'ctx_old'),
    'Aguardando revisão antiga'
  )
})

test('Bloco C: deriveItemOrigin ignora via LAN/Tailscale/HTTP e "do <bot>" sem pedido/delegação', () => {
  const base = { number: 1020, title: 'Item', status: 'in-progress' }
  const wrongBot = deriveItemOrigin(
    { ...base, description: 'Corrigir filtro do UI Bot' },
    'Dev Bot',
    ['UI Bot', 'Dev Bot']
  )
  assert.equal(wrongBot.via, 'Dev Bot')

  const lan = deriveItemOrigin(
    { ...base, description: 'Ajustar layout via LAN' },
    'Frontend Bot',
    ['Frontend Bot']
  )
  assert.equal(lan.via, 'Frontend Bot')
  assert.equal(lan.label, 'Via Frontend Bot')

  for (const description of ['Sincronizar via Tailscale', 'Baixar dados via HTTP']) {
    const origin = deriveItemOrigin({ ...base, description }, 'Frontend Bot', ['Frontend Bot'])
    assert.equal(origin.via, 'Frontend Bot', `falhou para: ${description}`)
  }

  const explicit = deriveItemOrigin(
    { ...base, description: 'Delegada via Operador-XPTO' },
    'Frontend Bot',
    ['Frontend Bot']
  )
  assert.equal(explicit.via, 'Operador-XPTO')
})

test('Bloco C: repoName ignora hífen/underscore/arquivo soltos e aceita repo explícito ou owner/repo', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 1030,
          title: 'Atualizar pt-BR',
          status: 'in-progress',
          description: 'Rever panel-frame.ts e err_timeout no card.'
        }),
        item({
          number: 1031,
          title: 'Trabalho no repositório',
          status: 'in-progress',
          description: 'repo: acme/repo'
        }),
        item({
          number: 1032,
          title: 'Revisar acme/outro-repo',
          status: 'in-progress'
        }),
        item({
          number: 1033,
          title: 'Branch feat/novo-card',
          status: 'in-progress'
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const repoOf = (number: number) => snap.items.find((entry) => entry.number === number)?.repoName
  assert.equal(repoOf(1030), undefined)
  assert.equal(repoOf(1031), 'acme/repo')
  assert.equal(repoOf(1032), 'acme/outro-repo')
  assert.equal(repoOf(1033), undefined)
})

test('Bloco C: extractPrInfo e issueLink ignoram URLs fora de http(s) e esquemas perigosos', () => {
  const dangerousString = extractPrInfo(
    item({
      number: 1040,
      title: 'PR perigoso',
      status: 'waiting',
      links: [{ kind: 'pr', pr: 'javascript:alert(1)' }]
    })
  )
  assert.equal(dangerousString, undefined)

  const nonUrlString = extractPrInfo(
    item({
      number: 1041,
      title: 'PR cru',
      status: 'waiting',
      links: [{ kind: 'pr', pr: 'acme/repo#7' }]
    })
  )
  assert.equal(nonUrlString, undefined)

  const dangerousObject = extractPrInfo(
    item({
      number: 1042,
      title: 'PR objeto perigoso',
      status: 'waiting',
      links: [{ kind: 'pr', pr: { url: 'data:text/html,<script>alert(1)</script>' } }]
    })
  )
  assert.equal(dangerousObject, undefined)

  const legacyFile = extractPrInfo(
    item({
      number: 1043,
      title: 'PR legado file',
      status: 'waiting',
      links: [{ kind: 'pr', ref: 'file:///etc/passwd' }]
    })
  )
  assert.equal(legacyFile?.url, undefined)

  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 1044,
          title: 'Issue javascript',
          status: 'needs-you',
          links: [{ kind: 'issue', url: 'javascript:alert(1)' }]
        }),
        item({
          number: 1045,
          title: 'Issue file',
          status: 'needs-you',
          links: [{ kind: 'issue', ref: 'file:///etc/passwd' }]
        }),
        item({
          number: 1046,
          title: 'Issue https',
          status: 'needs-you',
          links: [{ kind: 'issue', url: 'https://github.com/acme/repo/issues/9' }]
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(snap.items.find((entry) => entry.number === 1044)?.linkedIssueUrl, undefined)
  assert.equal(snap.items.find((entry) => entry.number === 1045)?.linkedIssueUrl, undefined)
  assert.equal(
    snap.items.find((entry) => entry.number === 1046)?.linkedIssueUrl,
    'https://github.com/acme/repo/issues/9'
  )
})

test('Bloco C: dispatch oculto de item done antigo não vira contexto e item aberto tem prioridade', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 1050,
          title: 'Done antigo',
          status: 'done',
          updatedAt: NOW - 48 * 3_600_000,
          links: [{ kind: 'dispatch', ref: 'ctx_hidden', state: 'completed' }]
        }),
        item({
          number: 1051,
          title: 'Done recente',
          status: 'done',
          updatedAt: NOW - 3_600_000,
          links: [{ kind: 'dispatch', ref: 'ctx_recent_done', state: 'completed' }]
        }),
        item({
          number: 1052,
          title: 'Done recente compartilhado',
          status: 'done',
          updatedAt: NOW - 3_600_000,
          links: [{ kind: 'dispatch', ref: 'ctx_shared', state: 'completed' }]
        }),
        item({
          number: 1053,
          title: 'Item aberto compartilhado',
          status: 'in-progress',
          updatedAt: NOW - 60_000,
          links: [{ kind: 'dispatch', ref: 'ctx_shared', state: 'working' }]
        })
      ]
    },
    workers: [
      { dispatchId: 'ctx_hidden', taskId: 't1', state: 'working', workspace: 'wt-c', host: 'local' },
      { dispatchId: 'ctx_recent_done', taskId: 't2', state: 'working', workspace: 'wt-c', host: 'local' },
      { dispatchId: 'ctx_shared', taskId: 't3', state: 'working', workspace: 'wt-c', host: 'local' }
    ],
    worktrees: [{ worktreeId: 'wt-c', bot: 'Frontend Bot', hostId: 'local', agents: [] }],
    workerShows: {}
  })
  const worker = (id: string) =>
    snap.bots[0].activeWorkers.find((entry) => entry.dispatchId === id)
  assert.equal(worker('ctx_hidden')?.itemNumber, undefined)
  assert.equal(worker('ctx_recent_done')?.itemNumber, 1051)
  assert.equal(worker('ctx_shared')?.itemNumber, 1053)
  assert.equal(worker('ctx_shared')?.itemTitle, 'Item aberto compartilhado')
})

test('Bloco C: bots duplicados não duplicam item no snapshot', () => {
  const rec = record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [rec, rec],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [item({ number: 1060, title: 'Único', status: 'in-progress' })]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(snap.items.filter((entry) => entry.number === 1060).length, 1)
})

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

const item149AvatarCache = new Map<number, string>()

function item149AvatarDataUrl(seed: number): string {
  const cached = item149AvatarCache.get(seed)
  if (cached) return cached
  const size = 64
  const data = new Uint8Array(size * size * 4)
  let state = (seed * 2654435761) >>> 0
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state >>> 24
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = (y * size + x) * 4
      data[at] = (x * 4 + next()) & 0xff
      data[at + 1] = (y * 4 + next()) & 0xff
      data[at + 2] = ((x + y) * 2 + next()) & 0xff
      data[at + 3] = 255
    }
  }
  const url = `data:image/png;base64,${encodePng({ width: size, height: size, data }).toString('base64')}`
  item149AvatarCache.set(seed, url)
  return url
}

function item149Tokens(scale: number): TokenUsageSummary {
  return {
    input: 12_000 * scale,
    output: 900 * scale,
    cacheRead: 160_000 * scale,
    cacheWrite: 0,
    reasoning: 1_500 * scale
  }
}

function item149Rounds(count: number, lastAtMs: number, context: number): TokenRoundSeries {
  const rounds = Array.from({ length: count }, (_, index) => {
    const contextAt = context - (count - 1 - index) * 800
    const input = Math.max(1_000, Math.round(contextAt * 0.08))
    return {
      atMs: lastAtMs - (count - 1 - index) * 45_000,
      input,
      cacheRead: Math.max(0, contextAt - input),
      cacheWrite: 0,
      context: contextAt,
      output: 220 + index * 7,
      ...(index > 0 && index === Math.floor(count / 2) ? { cacheMiss: true } : {})
    }
  })
  return {
    rounds,
    total: count + 4,
    medianContext: context,
    peakContext: context + 800,
    peakRound: count + 1,
    lastContext: context,
    missCount: 1
  }
}

function item149Uuid(seed: number): string {
  return `80000000-0000-4000-8000-${seed.toString(16).padStart(12, '0')}`
}

interface Item149HeavyOptions {
  now?: number
  botCount?: number
  itemsPerBot?: number
  roundsCount?: number
  avatarEveryBot?: boolean
  multibyte?: boolean
  textRepeats?: number
  sessionCount?: number
  feedCount?: number
  toolLogEntries?: number
  extraStressItems?: number
}

function buildItem149HeavySnapshot(options: Item149HeavyOptions = {}) {
  const now = options.now ?? NOW
  const botCount = options.botCount ?? 12
  const itemsPerBot = options.itemsPerBot ?? 2
  const roundsCount = options.roundsCount ?? 20
  const avatarEveryBot = options.avatarEveryBot !== false
  const sessionCount = options.sessionCount ?? 140
  const feedCount = options.feedCount ?? 25
  const toolLogEntries = options.toolLogEntries ?? 5
  const textRepeats = options.textRepeats ?? 26
  const extraStressItems = options.extraStressItems ?? 0
  const baseText = options.multibyte ? '🚀 Descrição ção é ação ' : 'Descrição longa com acentuação ção é '
  const longText = baseText.repeat(textRepeats)
  const statuses = ['needs-you', 'in-progress', 'reviewing', 'waiting'] as const

  const botRecords = Array.from({ length: botCount }, (_, index) => {
    const number = index + 1
    const agent = index % 2 === 0 ? 'opencode' : 'antigravity'
    return record({
      folder: `bot-folder-${number}`,
      id: `bot-${number}`,
      name: `Bot ${number}`,
      agent,
      rawAgent: index % 2 === 0 ? 'opencode-go/deepseek-v4.1-flash' : 'antigravity/gemini-3-pro',
      launchModel: 'opencode-go/deepseek-v4.1-flash',
      avatar: avatarEveryBot
        ? { kind: 'data' as const, src: item149AvatarDataUrl(number) }
        : { kind: 'fallback' as const, src: null },
      avatarColor: `#${(0x203040 + number * 0x020305).toString(16).slice(-6)}`,
      fullRoleLabel: `Papel ${number}: ${longText}`
    })
  })
  const botMeta = botRecords.map((bot, index) => ({
    id: bot.id,
    name: bot.name,
    agent: bot.agent,
    hostKind: 'local' as const,
    chatsCount: 2,
    ...(index === 0 ? { paused: false } : {})
  }))

  const workers: RawWorker[] = []
  const worktrees: RawWorktree[] = []
  const workerShows: Record<string, { dispatchId: string; progressNote?: string }> = {}
  const botChats: Record<string, Array<Record<string, unknown>>> = {}
  const usage: LocalUsageSnapshot = {
    sessionModels: {},
    chatTokens: {},
    chatRounds: {},
    chatTelemetryAvailable: {},
    dispatches: {},
    itemsByUid: {},
    itemsByKey: {},
    workerToolLogs: {},
    activityFeed: []
  }
  const itemsByBotName: Record<string, RawItem[]> = {}

  for (let index = 0; index < botCount; index += 1) {
    const number = index + 1
    const bot = botRecords[index]
    const dispatchId = `ctx-${number}`
    const homeChatId = `home-${number}`
    const newChatId = `new-${number}`
    const nextBot = botRecords[(index + 1) % botCount]
    workers.push({
      dispatchId,
      taskId: `task-${number}`,
      state: 'working',
      agent: bot.agent,
      workspace: `wt-${number}`,
      host: 'local',
      hostId: 'local',
      startedAt: now - 180_000
    })
    worktrees.push({
      worktreeId: `wt-${number}`,
      bot: bot.name,
      hostId: 'local',
      branch: `feature/item-${number}`,
      identity: { key: `identity-${number}` },
      path: `C:/repo/worktrees/item-${number}`,
      status: 'working',
      lastActivityAt: now - 20_000,
      lastOutputAt: now - 10_000,
      agents: [
        {
          state: 'working',
          agentType: bot.agent,
          orcaSessionId: item149Uuid(index + 1),
          prompt: longText,
          lastAssistantMessage: `Mensagem do worker ${number}: ${longText}`,
          toolName: 'bash',
          toolInput: `npm test -- ${number} ${longText}`,
          stateStartedAt: now - 150_000,
          startedAt: now - 180_000,
          updatedAt: now - 10_000,
          structuredHostOwned: true
        }
      ]
    })
    workerShows[dispatchId] = {
      dispatchId,
      progressNote: `Progresso do worker ${number}: ${longText}`
    }
    botChats[bot.id] = [
      {
        id: homeChatId,
        title: 'Home',
        home: true,
        lastActivityAt: now - 60_000,
        lastAsked: `Pedido da Home ${number}: ${longText}`,
        model: 'opencode-go/deepseek-v4.1-flash',
        provider: 'opencode'
      },
      {
        id: newChatId,
        title: `Chat paralelo ${number}`,
        home: false,
        lastActivityAt: now - 5_000,
        model: 'opencode-go/deepseek-v4.1-flash',
        provider: 'opencode'
      }
    ]
    for (const chatId of [homeChatId, newChatId]) {
      usage.chatTokens![chatId] = item149Tokens(1 + number)
      usage.chatRounds![chatId] = item149Rounds(roundsCount, now - 40_000, 120_000 + number * 2_000)
      usage.chatTelemetryAvailable![chatId] = true
    }
    usage.dispatches[dispatchId] = {
      dispatchId,
      itemUid: `uid-${number}`,
      itemNumber: number * 100 + 1,
      dispatchedAtMs: now - 180_000,
      timingStatus: index % 3 === 0 ? 'running' : 'completed',
      ...(index % 3 === 0 ? {} : { completedAtMs: now - 15_000 }),
      workerState: 'working',
      dispatchStatus: 'dispatched',
      model: 'opencode-go/deepseek-v4.1-flash',
      taskTitle: `Tarefa do worker ${number}`,
      tokens: item149Tokens(2 + number),
      rounds: item149Rounds(roundsCount, now - 8_000, 150_000 + number * 3_000)
    }
    usage.workerToolLogs![dispatchId] = {
      telemetryAvailable: true,
      entries: Array.from({ length: toolLogEntries }, (_, entryIndex) => ({
        timestampMs: now - entryIndex * 5_000,
        timeBrt: '12:00:00',
        tool: entryIndex % 2 === 0 ? 'bash' : 'read',
        target: `ferramenta ${entryIndex + 1} do worker ${number} ${longText.slice(0, 90)}`,
        status: entryIndex === 0 ? 'live' : 'ok'
      }))
    }
    const rawItems: RawItem[] = []
    for (let itemIndex = 0; itemIndex < itemsPerBot; itemIndex += 1) {
      const itemNumber = number * 100 + itemIndex + 1
      const status = statuses[(index + itemIndex) % statuses.length]
      const isNeedsYou = status === 'needs-you'
      const isWaiting = status === 'waiting'
      const assignee =
        itemIndex === 0 && number % 3 === 0
          ? { kind: 'bot', botId: nextBot.id, name: nextBot.name }
          : undefined
      rawItems.push({
        number: itemNumber,
        title: `Item ${itemNumber} — entrega ${longText.slice(0, 70)}`,
        status,
        description: longText,
        doneMeans: longText,
        ...(isNeedsYou ? { question: `Pergunta ${itemNumber}: ${longText}` } : {}),
        ...(isWaiting ? { wait: { text: `Aguardando revisão ${itemNumber}: ${longText}`, at: now - 60_000 } } : {}),
        ...(assignee ? { assignee } : {}),
        createdAt: now - 3_600_000,
        updatedAt: now - (index + itemIndex) * 2_000,
        chat: { id: homeChatId, title: 'Home' },
        links: [
          {
            kind: 'dispatch',
            ref: dispatchId,
            state: 'working',
            title: `Execução ${itemNumber}: ${longText}`,
            agent: bot.agent,
            startedAt: now - 180_000
          }
        ]
      })
      const recordUid = `uid-${itemNumber}`
      const itemRecord = {
        uid: recordUid,
        number: itemNumber,
        ownerBotId: bot.id,
        chatId: homeChatId,
        createdAtMs: now - 3_600_000,
        timeStatus: 'running' as const,
        tokens: item149Tokens(3 + itemIndex),
        principal: {
          chatId: homeChatId,
          tokens: item149Tokens(4 + itemIndex),
          rounds: item149Rounds(roundsCount, now - 20_000, 180_000 + itemNumber * 100)
        },
        dispatchIds: [dispatchId],
        ...(itemIndex === 0 && index < 3
          ? {
              delegatedSessions: [
                {
                  sessionId: newChatId,
                  messageId: `msg-${number}`,
                  subject: `Handoff ${number}`,
                  depth: 1,
                  createdAtMs: now - 600_000,
                  model: 'opencode-go/deepseek-v4.1-flash',
                  tokens: item149Tokens(1),
                  rounds: item149Rounds(Math.max(2, roundsCount - 2), now - 30_000, 90_000 + number * 500),
                  workerDispatchIds: [dispatchId]
                }
              ]
            }
          : {})
      }
      usage.itemsByUid![recordUid] = itemRecord
      usage.itemsByKey![`${bot.id}#${itemNumber}`] = itemRecord
    }
    itemsByBotName[bot.id] = rawItems
  }

  if (extraStressItems > 0) {
    const stressOwner = botRecords[0]
    const stressItems = itemsByBotName[stressOwner.id] ?? []
    for (let index = 0; index < extraStressItems; index += 1) {
      const number = 10_000 + index
      const status = statuses[index % statuses.length]
      stressItems.push({
        number,
        title: `Carga sintética ${number} ${'x'.repeat(160)}`,
        status,
        description: `Descrição de estresse ${number}: ${longText}`,
        doneMeans: `Critério de estresse ${number}: ${longText}`,
        updatedAt: now - index * 1_000,
        createdAt: now - 3_600_000,
        chat: { id: 'home-1', title: 'Home' },
        links: []
      })
    }
    itemsByBotName[stressOwner.id] = stressItems
  }

  const feed = Array.from({ length: feedCount }, (_, index) => ({
    id: `msg:item149-${index}`,
    category: (index % 3 === 0 ? 'handoffs' : index % 3 === 1 ? 'workers' : 'items') as
      | 'handoffs'
      | 'workers'
      | 'items',
    kind: 'worker_finish' as const,
    timestampMs: now - index * 60_000,
    timeBrt: '12:00:00',
    dateBrt: '14/12/2026',
    actorLabel: `Bot ${(index % botCount) + 1}`,
    targetLabel: `Bot ${((index + 1) % botCount) + 1}`,
    summary: `Evento ${index} do item ${index + 1} ${longText.slice(0, 60)}`,
    detailText: `Detalhe factual ${index}: ${longText.slice(0, 420)}`,
    itemNumber: index + 1,
    itemOwnerBotId: botRecords[index % botCount]?.id ?? 'bot-1',
    dispatchId: `ctx-${(index % botCount) + 1}`,
    workerLabel: `Worker #${(index % botCount) + 1}`,
    workspaceId: `wt-${(index % botCount) + 1}`,
    worktreeBranch: `feature/item-${(index % botCount) + 1}`,
    worktreeIdentityKey: `identity-${(index % botCount) + 1}`
  }))
  usage.activityFeed = feed

  const previousSessionBots: Record<string, {
    botId: string
    botName: string
    accentHex: string
    lastSeenAtMs: number
  }> = {}
  for (let index = 0; index < sessionCount; index += 1) {
    const bot = botRecords[index % botCount]
    previousSessionBots[item149Uuid(0x1000 + index)] = {
      botId: bot.id,
      botName: bot.name,
      accentHex: '#203040',
      lastSeenAtMs: now - index * 500
    }
  }

  return buildSnapshot({
    now,
    showDoneHours: 24,
    bots: botRecords,
    botMeta,
    itemsByBotName,
    workers,
    worktrees,
    workerShows,
    botChats: botChats as never,
    previousSessionBots,
    localUsage: usage,
    activityFeed: feed as never
  })
}

test('item 149: snapshot realista pesado (>375 KiB) compacta com margem e preserva a UI', () => {
  const snapshot = buildItem149HeavySnapshot({
    itemsPerBot: 1,
    textRepeats: 36,
    sessionCount: 180
  })
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > 375 * 1024, `fixture realista precisa passar de 375 KiB (${rawBytes})`)
  const prepared = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  assert.equal(prepared.withinBudget, true)
  assert.equal(prepared.compacted, true)
  assert.ok(prepared.bytes <= MAX_POST_BYTES)
  assert.ok(prepared.bytes <= SAFE_SNAPSHOT_BYTES, `margem segura esperada (${prepared.bytes})`)
  assert.ok(prepared.bytes <= 220 * 1024)
  const out = prepared.snapshot
  assert.equal(utf8ByteLength(JSON.stringify(out)), prepared.bytes)
  assert.equal(out.bots.length, 12)
  for (const bot of out.bots) {
    assert.ok(bot.id && bot.name && bot.folder)
    assert.equal(bot.avatar.kind, 'data')
    assert.ok(bot.avatar.src?.startsWith('data:image/png;base64,'))
    assert.ok(bot.accentHex && bot.modelLabel && bot.roleLabel)
  }
  const bot = out.bots.find((entry) => entry.id === 'bot-1')
  assert.ok(bot)
  assert.equal(bot?.telemetryChat?.sessionId, 'home-1')
  assert.equal(bot?.telemetryChat?.isHome, true)
  assert.ok((bot?.chatRounds?.total ?? 0) >= 20)
  assert.ok((bot?.chatRounds?.lastContext ?? 0) > 0)
  assert.equal(bot?.chatRounds?.rounds.length, 16)
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'new-1')
  assert.equal(bot?.recentNonHomeChat?.title, 'Chat paralelo 1')
  assert.equal(bot?.recentNonHomeChat?.roundsCount, 24)
  assert.ok(
    (bot?.recentNonHomeChat?.contextPct ?? -1) >= 0 ||
      (bot?.recentNonHomeChat?.contextTokens ?? 0) > 0
  )
  assert.equal(bot?.recentNonHomeChat?.rounds?.total, 24)
  assert.equal(bot?.recentNonHomeChat?.rounds?.rounds.length, 0)
  const worker = bot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx-1')
  assert.ok(worker)
  assert.equal(worker?.state, 'working')
  assert.equal(worker?.rounds?.total, 24)
  assert.equal(worker?.rounds?.rounds.length, 16)
  assert.ok((worker?.toolLog?.entries.length ?? 0) >= 1)
  assert.ok(worker?.title && worker.modelLabel && worker.host)

  assert.equal(out.items.length, 12)
  const allowedStages = new Set([
    'spec',
    'autor',
    'review-local',
    'auditor',
    'integration',
    'release',
    'human-gate'
  ])
  for (const item of out.items) {
    assert.ok(Number.isFinite(item.number))
    assert.ok(item.title && item.nextStepLabel && item.ownerBotName && item.ownerBotId)
    assert.ok(allowedStages.has(item.currentStage))
    assert.ok(Array.isArray(item.linkedDispatches) && item.linkedDispatches.length > 0)
    assert.ok(Number.isFinite(item.updatedAtMs))
  }
  const firstItem = out.items.find((entry) => entry.number === 101)
  assert.ok(firstItem)
  assert.equal(firstItem?.status, 'needs-you')
  assert.ok(firstItem?.question && firstItem.description && firstItem.doneMeans)
  assert.ok((firstItem?.timelineNodes?.length ?? 0) > 0)
  assert.equal(firstItem?.usage?.principal?.rounds?.rounds.length, 16)
  assert.equal(firstItem?.usage?.dispatches?.['ctx-1']?.rounds?.rounds.length, 16)
  assert.ok((firstItem?.usage?.tokens?.input ?? 0) > 0)
  assert.ok(out.edges.length > 0)
  assert.ok((out.activityFeed?.length ?? 0) >= 1)
  assert.ok((out.activityFeed?.[0]?.summary ?? '').length > 0)
  assert.ok(Object.keys(out.sessionBots).length >= 8)
})

test('item 149 edge 1: 13 bots com avatares PNG grandes preservam cards/identidade e cabem no teto', () => {
  const snapshot = buildItem149HeavySnapshot({
    botCount: 13,
    itemsPerBot: 1,
    roundsCount: 16,
    sessionCount: 90,
    feedCount: 16,
    toolLogEntries: 3,
    textRepeats: 22
  })
  const before = JSON.parse(JSON.stringify(snapshot)) as typeof snapshot
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > MAX_POST_BYTES, `fixture de avatares precisa exceder 256 KiB (${rawBytes})`)
  const rawAvatarBytes = before.bots.reduce(
    (total, bot) => total + (bot.avatar.src?.length ?? 0),
    0
  )
  assert.ok(rawAvatarBytes > 120 * 1024)
  const prepared = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  assert.equal(prepared.withinBudget, true)
  assert.equal(prepared.compacted, true)
  assert.ok(prepared.bytes <= MAX_POST_BYTES)
  assert.ok(prepared.bytes <= SAFE_SNAPSHOT_BYTES)
  assert.equal(utf8ByteLength(JSON.stringify(prepared.snapshot)), prepared.bytes)
  const out = prepared.snapshot
  assert.equal(out.bots.length, 13)
  const outAvatarBytes = out.bots.reduce((total, bot) => total + (bot.avatar.src?.length ?? 0), 0)
  assert.ok(outAvatarBytes < rawAvatarBytes, 'avatares grandes devem ser reduzidos')
  for (let index = 0; index < 13; index += 1) {
    const entry = out.bots.find((bot) => bot.id === `bot-${index + 1}`)
    assert.ok(entry)
    assert.equal(entry?.name, `Bot ${index + 1}`)
    assert.equal(entry?.folder, `bot-folder-${index + 1}`)
    assert.equal(entry?.avatar.kind, 'data')
    assert.ok(entry?.avatar.src?.startsWith('data:image/png;base64,'))
    assert.ok(entry?.accentHex && entry?.agent && entry?.modelLabel && entry?.liveState)
  }
})

test('item 149 edge 2: textos multibyte gigantes medem UTF-8 e preservam Drawer/Kanban', () => {
  const snapshot = buildItem149HeavySnapshot({
    botCount: 2,
    itemsPerBot: 8,
    roundsCount: 12,
    avatarEveryBot: false,
    multibyte: true,
    textRepeats: 180,
    sessionCount: 12,
    feedCount: 8,
    toolLogEntries: 2
  })
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > 375 * 1024, `fixture multibyte precisa passar de 375 KiB (${rawBytes})`)
  const prepared = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  assert.equal(prepared.withinBudget, true)
  assert.equal(prepared.compacted, true)
  assert.ok(prepared.bytes <= MAX_POST_BYTES)
  assert.ok(prepared.bytes <= SAFE_SNAPSHOT_BYTES)
  const serialized = JSON.stringify(prepared.snapshot)
  assert.equal(utf8ByteLength(serialized), prepared.bytes)
  assert.ok(prepared.bytes > serialized.length, 'medição precisa ser em bytes UTF-8, não UTF-16')
  assert.ok(/[^\u0000-\u007f]/.test(serialized))
  const out = prepared.snapshot
  assert.equal(out.items.length, 16)
  const allowedStages = new Set([
    'spec',
    'autor',
    'review-local',
    'auditor',
    'integration',
    'release',
    'human-gate'
  ])
  for (const item of out.items) {
    assert.ok(item.title && item.description && item.doneMeans)
    assert.ok(allowedStages.has(item.currentStage))
    assert.ok((item.timelineNodes?.length ?? 0) > 0)
    assert.ok(item.linkedDispatches.length > 0)
  }
  const withQuestion = out.items.find((item) => item.status === 'needs-you')
  assert.ok(withQuestion?.question && withQuestion?.description)
  const withWait = out.items.find((item) => item.status === 'waiting')
  assert.ok(withWait?.waitText)
  const worker = out.bots
    .flatMap((entry) => entry.activeWorkers)
    .find((entry) => entry.dispatchId === 'ctx-1')
  assert.ok(worker)
  assert.ok(worker?.progressHint || worker?.lastMessage || worker?.title)
  assert.ok((worker?.toolLog?.entries.length ?? 0) >= 1)
})

test('item 149 edge 3: estresse extremo degrada de forma determinística e respeita o teto duro', () => {
  const snapshot = buildItem149HeavySnapshot({
    botCount: 13,
    itemsPerBot: 1,
    extraStressItems: 1_300,
    roundsCount: 32,
    sessionCount: 240,
    feedCount: 25,
    toolLogEntries: 5,
    textRepeats: 14
  })
  const originalItemCount = snapshot.items.length
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > 768 * 1024, `fixture de estresse precisa ser grande (${rawBytes})`)
  const first = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  const second = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  assert.equal(first.withinBudget, true)
  assert.equal(first.compacted, true)
  assert.ok(first.bytes <= MAX_POST_BYTES)
  assert.ok(first.bytes <= SAFE_SNAPSHOT_BYTES)
  assert.equal(first.bytes, second.bytes)
  assert.equal(JSON.stringify(first.snapshot), JSON.stringify(second.snapshot))
  assert.equal(utf8ByteLength(JSON.stringify(first.snapshot)), first.bytes)
  const direct = compactSnapshotToByteBudget(snapshot, MAX_POST_BYTES)
  assert.equal(direct.withinBudget, true)
  assert.ok(direct.bytes <= MAX_POST_BYTES)
  assert.ok(direct.bytes <= SAFE_SNAPSHOT_BYTES)
  assert.equal(direct.bytes, compactSnapshotToByteBudget(snapshot, MAX_POST_BYTES).bytes)
  const out = first.snapshot
  assert.equal(out.bots.length, 13)
  assert.ok(out.items.length > 0)
  assert.ok(out.items.length < originalItemCount)
  const needsYou = out.items.find((item) => item.number === 101)
  assert.ok(needsYou)
  assert.equal(needsYou?.status, 'needs-you')
  assert.ok(needsYou?.title && needsYou?.currentStage && needsYou?.nextStepLabel)
  assert.ok(needsYou?.linkedDispatches.includes('ctx-1'))
  for (const item of out.items) {
    assert.ok(Number.isFinite(item.number))
    assert.ok(item.title && item.ownerBotId && item.ownerBotName && item.nextStepLabel)
    assert.ok(Array.isArray(item.linkedDispatches))
  }
  for (const bot of out.bots) {
    assert.ok(bot.id && bot.name && bot.agent && bot.modelLabel && bot.avatar)
  }
  const homeBot = out.bots.find((bot) => bot.id === 'bot-1')
  assert.ok(homeBot?.chatRounds && homeBot.chatRounds.rounds.length <= 16)
  assert.ok((homeBot?.chatRounds?.total ?? 0) >= 1)
  assert.equal(out.warnings.some((line) => line.includes('excede o limite')), false)
})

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

test('item 151: compactSnapshotToByteBudget preserva steps dos checklists ativos na compactação normal', () => {
  const snapshot = buildItem149HeavySnapshot({
    botCount: 4,
    itemsPerBot: 4,
    roundsCount: 16,
    sessionCount: 12,
    feedCount: 16,
    toolLogEntries: 3,
    textRepeats: 120
  })
  const smallChecklist = (label: string): SessionTaskChecklist => ({
    done: 2,
    total: 5,
    currentTitle: `${label} passo 3`,
    steps: Array.from({ length: 5 }, (_, index) => ({
      title: `${label} passo ${index + 1}`,
      status:
        index < 2
          ? ('done' as const)
          : index === 2
            ? ('in_progress' as const)
            : ('pending' as const)
    })),
    updatedAtMs: NOW,
    source: 'update_steps'
  })
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-1')
  assert.ok(bot)
  const worker = bot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx-1')
  assert.ok(worker)
  const activeItem = snapshot.items.find((entry) => entry.number === 101)
  assert.ok(activeItem)
  bot.homeTasks = smallChecklist('home')
  worker.tasks = smallChecklist('worker')
  activeItem.tasks = smallChecklist('item')

  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(rawBytes > MAX_POST_BYTES, `fixture precisa exceder 256 KiB (${rawBytes})`)
  assert.ok(taskChecklistBlockBytes(snapshot) < 4 * 1024)

  const result = compactSnapshotToByteBudget(snapshot, MAX_POST_BYTES)
  assert.equal(result.withinBudget, true)
  assert.equal(result.compacted, true)
  assert.ok(result.bytes <= MAX_POST_BYTES)
  assert.ok(result.bytes <= SAFE_SNAPSHOT_BYTES)
  assert.equal(utf8ByteLength(JSON.stringify(result.snapshot)), result.bytes)

  const outBot = result.snapshot.bots.find((entry) => entry.id === 'bot-1')
  const outWorker = outBot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx-1')
  const outItem = result.snapshot.items.find((entry) => entry.number === 101)
  assert.equal(outBot?.homeTasks?.steps?.length, 5)
  assert.equal(outBot?.homeTasks?.summaryOnly, undefined)
  assert.equal(outWorker?.tasks?.steps?.length, 5)
  assert.equal(outWorker?.tasks?.summaryOnly, undefined)
  assert.equal(outItem?.tasks?.steps?.length, 5)
  assert.equal(outItem?.tasks?.summaryOnly, undefined)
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
