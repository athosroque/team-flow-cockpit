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
import { isStaleOutput, workerLastActivityAtMs } from './view-helpers'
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

test('Item #190 graph-builder: expõe lastRoundAtMs/lastToolAtMs/sessionUpdatedAtMs e impede falso Sem saída em OpenCode', () => {
  const sessionUuid = '11111111-1111-4111-8111-111111111111'
  const seriesAt = (atMs: number): TokenRoundSeries => ({
    rounds: [
      { atMs: atMs - 20_000, input: 100, cacheRead: 900, cacheWrite: 0, context: 1_000, output: 10 },
      { atMs, input: 100, cacheRead: 1_000, cacheWrite: 0, context: 1_100, output: 10 }
    ],
    total: 8,
    medianContext: 1_000,
    peakContext: 1_100,
    peakRound: 8,
    lastContext: 1_100,
    missCount: 0
  })
  const localUsage: LocalUsageSnapshot = {
    chatRounds: { 'chat-sess-190': seriesAt(NOW - 12_000) },
    chatTokens: {},
    sessionModels: {
      [sessionUuid]: { provider: 'opencode', model: 'opencode-go/deepseek', lastTurnAtMs: NOW - 8_000 },
      'chat-sess-190': { provider: 'opencode', model: 'opencode-go/deepseek', lastTurnAtMs: NOW - 8_000 }
    },
    dispatches: {
      ctx_active_190: {
        dispatchId: 'ctx_active_190',
        dispatchedAtMs: NOW - 30 * 60_000,
        timingStatus: 'running',
        rounds: seriesAt(NOW - 20_000)
      }
    },
    itemsByUid: {},
    itemsByKey: {},
    workerToolLogs: {
      ctx_active_190: {
        telemetryAvailable: true,
        entries: [
          {
            timestampMs: NOW - 15_000,
            timeBrt: '12:00:00',
            tool: 'bash',
            target: 'npm test',
            status: 'live'
          }
        ]
      }
    }
  }
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' }),
      record({ folder: 'sess-bot', id: 'bot-sess', name: 'Sess Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      {
        dispatchId: 'ctx_active_190',
        taskId: 'task-190',
        state: 'working',
        workspace: 'wt-active-190',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-active-190',
        bot: 'Dev Bot',
        hostId: 'local',
        status: 'working',
        lastOutputAt: NOW - 25 * 60_000,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: `orca_session_id:${sessionUuid}`,
            stateStartedAt: NOW - 25 * 60_000,
            updatedAt: NOW - 25 * 60_000
          }
        ]
      },
      {
        worktreeId: 'wt-sess-190',
        bot: 'Sess Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        lastOutputAt: NOW - 25 * 60_000,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            structuredHostOwned: true,
            stateStartedAt: NOW - 25 * 60_000,
            updatedAt: NOW - 25 * 60_000
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'Sess Bot': [{ id: 'chat-sess-190', title: 'Home', lastActivityAt: NOW - 25 * 60_000 }]
    },
    localUsage
  })
  const worker = snap.bots.find((bot) => bot.id === 'bot-dev')?.activeWorkers[0]
  assert.ok(worker)
  assert.equal(worker?.lastOutputAtMs, NOW - 25 * 60_000)
  assert.equal(worker?.lastRoundAtMs, NOW - 20_000)
  assert.equal(worker?.lastToolAtMs, NOW - 15_000)
  assert.equal(worker?.sessionUpdatedAtMs, NOW - 8_000)
  assert.equal(workerLastActivityAtMs(worker), NOW - 8_000)
  assert.equal(isStaleOutput(worker as WorkerExecution, NOW), false)

  const session = snap.bots.find((bot) => bot.id === 'bot-sess')?.activeWorkers[0]
  assert.ok(session)
  assert.equal(session?.kind, 'session')
  assert.equal(session?.lastOutputAtMs, NOW - 25 * 60_000)
  assert.equal(session?.lastRoundAtMs, NOW - 12_000)
  assert.equal(session?.sessionUpdatedAtMs, NOW - 8_000)
  assert.equal(workerLastActivityAtMs(session), NOW - 8_000)
  assert.equal(isStaleOutput(session as WorkerExecution, NOW), false)
})
