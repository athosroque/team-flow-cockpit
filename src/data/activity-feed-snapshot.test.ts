import { assert, test } from 'orca/testing'
import { buildSnapshot, compactSnapshotToByteBudget, utf8ByteLength } from './graph-builder'
import { MAX_POST_BYTES, prepareSnapshotCandidate } from '../worker'
import { emptyLocalUsageSnapshot } from './local-usage'
import { buildActivityFeed } from './activity-feed'
import { activityBadgeLabel, activityBadgeTone } from './activity-view'
import type {
  ActivityFeedEvent,
  BotFsRecord,
  RawWorker,
  RawWorktree,
  TelemetrySnapshot
} from '../types'

const T = (hourUtc: number, minute: number, second = 0, day = 22) =>
  Date.UTC(2026, 11, day, hourUtc, minute, second)

function botRecord(id: string, name: string): BotFsRecord {
  return {
    folder: id,
    id,
    name,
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
}

test('snapshot: 25 eventos + vários workers ativos com 5 tools cabem folgados em 256KB', () => {
  const now = T(13, 0)
  const bot = botRecord('bot-1', 'Bot 1')
  const workers: RawWorker[] = Array.from({ length: 6 }, (_, index) => ({
    dispatchId: `ctx_${index}`,
    taskId: `task_${index}`,
    state: 'working',
    agent: 'opencode',
    workspace: 'wt-1',
    host: 'local',
    startedAt: now - 60_000
  }))
  const worktrees: RawWorktree[] = [
    {
      worktreeId: 'wt-1',
      bot: 'Bot 1',
      hostId: 'local',
      status: 'working',
      agents: [
        {
          state: 'working',
          agentType: 'opencode',
          toolName: 'bash',
          toolInput: 'npm test',
          updatedAt: now - 5_000,
          startedAt: now - 60_000
        }
      ]
    }
  ]
  const feed: ActivityFeedEvent[] = Array.from({ length: 25 }, (_, index) => ({
    id: `msg:feed_${index}`,
    category: index % 2 === 0 ? 'handoffs' : 'workers',
    kind: index % 2 === 0 ? 'handoff' : 'worker_start',
    timestampMs: now - index * 1_000,
    timeBrt: '09:59:55',
    dateBrt: '22/12/2026',
    actorLabel: 'Bot 1',
    targetLabel: 'Bot 2',
    summary: `Evento ${index} ${'x'.repeat(90)}`,
    ...(index === 0 ? { itemUid: 'item-1', itemNumber: 1, itemOwnerBotId: 'bot-1' } : {})
  }))
  const toolLogs = Object.fromEntries(
    workers.map((worker) => [
      worker.dispatchId,
      {
        telemetryAvailable: true,
        entries: Array.from({ length: 5 }, (_, index) => ({
          timestampMs: now - index * 1_000,
          timeBrt: '09:59:55',
          tool: 'bash',
          target: `npm run test -- ${index} ${'y'.repeat(40)}`,
          status: index === 0 ? ('live' as const) : ('ok' as const)
        }))
      }
    ])
  )
  const localUsage = {
    ...emptyLocalUsageSnapshot(),
    dispatches: Object.fromEntries(
      workers.map((worker) => [
        worker.dispatchId,
        { dispatchId: worker.dispatchId, dispatchedAtMs: now - 60_000 }
      ])
    ),
    activityFeed: feed,
    workerToolLogs: toolLogs
  }
  const snapshot = buildSnapshot({
    now,
    showDoneHours: 24,
    bots: [bot],
    botMeta: [],
    itemsByBotName: {
      'Bot 1': [
        {
          number: 1,
          title: 'Item vinculado',
          status: 'in-progress',
          updatedAt: now - 1_000,
          links: [{ kind: 'dispatch', ref: 'ctx_0', state: 'working' }]
        }
      ]
    },
    workers,
    worktrees,
    workerShows: {},
    localUsage
  })
  assert.equal(snapshot.activityFeed?.length, 25)
  assert.ok(snapshot.activityFeed?.[0]?.itemKey, 'evento vinculado recebe itemKey do Drawer')
  const active = snapshot.bots[0]?.activeWorkers ?? []
  assert.equal(active.length, 6)
  for (const worker of active) {
    assert.equal(worker.toolLog?.telemetryAvailable, true)
    assert.equal(worker.toolLog?.entries.length, 5)
    assert.equal(worker.toolLog?.entries[0]?.status, 'live')
  }
  const bytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(bytes < MAX_POST_BYTES / 4, `payload deveria ficar bem abaixo de 256KB (${bytes} bytes)`)
  const prepared = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  assert.equal(prepared.withinBudget, true)
  assert.equal(prepared.compacted, false)
  assert.ok(prepared.bytes < MAX_POST_BYTES)
})

test('snapshot: compactação de orçamento poda feed e mini-log de forma segura', () => {
  const now = T(13, 0)
  const bot = botRecord('bot-1', 'Bot 1')
  const worker: RawWorker = {
    dispatchId: 'ctx_0',
    taskId: 'task_0',
    state: 'working',
    agent: 'opencode',
    workspace: 'wt-1',
    host: 'local',
    startedAt: now - 60_000
  }
  const worktrees: RawWorktree[] = [
    { worktreeId: 'wt-1', bot: 'Bot 1', hostId: 'local', status: 'working', agents: [] }
  ]
  const feed: ActivityFeedEvent[] = Array.from({ length: 25 }, (_, index) => ({
    id: `msg:big_${index}`,
    category: 'handoffs',
    kind: 'handoff',
    timestampMs: now - index * 1_000,
    timeBrt: '09:59:55',
    dateBrt: '22/12/2026',
    actorLabel: 'Bot 1',
    targetLabel: 'Bot 2',
    summary: `Evento ${index} ${'z'.repeat(100)}`
  }))
  const localUsage = {
    ...emptyLocalUsageSnapshot(),
    dispatches: { ctx_0: { dispatchId: 'ctx_0', dispatchedAtMs: now - 60_000 } },
    activityFeed: feed,
    workerToolLogs: {
      ctx_0: {
        telemetryAvailable: true,
        entries: Array.from({ length: 5 }, (_, index) => ({
          timestampMs: now - index * 1_000,
          timeBrt: '09:59:55',
          tool: 'bash',
          target: `tool ${index} ${'w'.repeat(50)}`,
          status: 'ok' as const
        }))
      }
    }
  }
  const snapshot = buildSnapshot({
    now,
    showDoneHours: 24,
    bots: [bot],
    botMeta: [],
    itemsByBotName: {},
    workers: [worker],
    worktrees,
    workerShows: {},
    localUsage
  })
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  const budget = Math.max(5_000, Math.floor(rawBytes * 0.6))
  const prepared = prepareSnapshotCandidate(snapshot, budget)
  assert.equal(prepared.compacted, true)
  assert.equal(prepared.withinBudget, true)
  assert.ok(prepared.bytes <= budget)
  const compacted = prepared.snapshot as TelemetrySnapshot
  assert.ok((compacted.activityFeed?.length ?? 25) < 25)
  assert.ok((compacted.bots[0]?.activeWorkers[0]?.toolLog?.entries.length ?? 5) < 5)
  assert.ok(utf8ByteLength(JSON.stringify(compacted)) <= budget)

  const hugeWarnings: TelemetrySnapshot = { ...snapshot, warnings: [`Aviso ${'x'.repeat(300_000)}`] }
  const preparedHuge = prepareSnapshotCandidate(hugeWarnings, MAX_POST_BYTES)
  assert.equal(preparedHuge.compacted, true)
  assert.equal(preparedHuge.withinBudget, true)
  assert.ok(preparedHuge.bytes <= MAX_POST_BYTES)
})

test('snapshot: compactação limita detailText nos níveis 1/2 e remove nos níveis 3/4', () => {
  const now = T(13, 0)
  const feed: ActivityFeedEvent[] = Array.from({ length: 25 }, (_, index) => ({
    id: `msg:detail_${index}`,
    category: 'handoffs',
    kind: 'handoff',
    timestampMs: now - index * 1_000,
    timeBrt: '09:59:55',
    dateBrt: '22/12/2026',
    actorLabel: 'Bot 1',
    targetLabel: 'Bot 2',
    summary: `Evento ${index}`,
    detailText: `Detalhe ${index} ${'á'.repeat(880)}`
  }))
  const snapshot = buildSnapshot({
    now,
    showDoneHours: 24,
    bots: [],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    localUsage: { ...emptyLocalUsageSnapshot(), activityFeed: feed }
  })
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  const level1 = compactSnapshotToByteBudget(snapshot, rawBytes - 1)
  assert.equal(level1.compacted, true)
  assert.equal(level1.withinBudget, true)
  const level1Details = (level1.snapshot.activityFeed ?? []).map((event) => event.detailText?.length ?? 0)
  assert.ok(Math.max(...level1Details) <= 600)
  assert.ok(Math.max(...level1Details) > 280)

  const aggressive = compactSnapshotToByteBudget(snapshot, 1)
  assert.equal(aggressive.withinBudget, false)
  assert.ok(aggressive.snapshot.activityFeed?.length)
  assert.ok((aggressive.snapshot.activityFeed ?? []).every((event) => event.detailText === undefined))
})

test('snapshot: WorkerExecution preserva rawState do worker parado/erro', () => {
  const now = T(13, 0)
  const snapshot = buildSnapshot({
    now,
    showDoneHours: 24,
    bots: [botRecord('bot-1', 'Bot 1')],
    botMeta: [],
    itemsByBotName: {
      'Bot 1': [
        {
          number: 1,
          title: 'Item parado',
          status: 'in-progress',
          updatedAt: now - 1_000,
          links: [{ kind: 'dispatch', ref: 'ctx_paused' }]
        }
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_paused',
        taskId: 'task_paused',
        state: 'stop_unknown',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-1',
        host: 'local',
        startedAt: now - 60_000
      }
    ],
    worktrees: [{ worktreeId: 'wt-1', bot: 'Bot 1', hostId: 'local', status: 'working', agents: [] }],
    workerShows: {}
  })
  const worker = snapshot.bots[0]?.activeWorkers.find((candidate) => candidate.dispatchId === 'ctx_paused')
  assert.ok(worker)
  assert.equal(worker?.rawState, 'stop_unknown')
})

test('feed: desfecho semântico de worker_done/worker_finish e categoria workers fora de handoffs', () => {
  const events = buildActivityFeed({
    knownBots: [
      { id: 'bot-lead', name: 'Team lead-3D', chatId: 'sess-lead', sessionIds: ['sess-lead'] },
      { id: 'bot-dev', name: 'Orca-Dev', chatId: 'sess-dev', sessionIds: ['sess-dev'] }
    ],
    contexts: [
      {
        id: 'ctx_ok',
        assignee_handle: 'structworker_ok',
        assignee_orca_session_id: 'sess-worker-ok',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:00:00',
        completed_at: '2026-12-22 12:05:00',
        status: 'completed'
      },
      {
        id: 'ctx_cancel',
        assignee_handle: 'structworker_cancel',
        assignee_orca_session_id: 'sess-worker-cancel',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:01:00',
        completed_at: '2026-12-22 12:06:00',
        status: 'failed',
        termination_reason: 'stopped'
      },
      {
        id: 'ctx_err',
        assignee_handle: 'structworker_err',
        assignee_orca_session_id: 'sess-worker-err',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:02:00',
        completed_at: '2026-12-22 12:07:00',
        status: 'failed',
        last_failure: 'timeout no CI'
      },
      {
        id: 'ctx_text',
        assignee_handle: 'structworker_text',
        assignee_orca_session_id: 'sess-worker-text',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:03:00',
        status: 'dispatched'
      },
      {
        id: 'ctx_text_cancel',
        assignee_handle: 'structworker_text_cancel',
        assignee_orca_session_id: 'sess-worker-tc',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:04:00',
        status: 'dispatched'
      }
    ],
    workerStates: [
      { dispatch_id: 'ctx_ok', state: 'succeeded', agent_terminal_handle: 'structworker_ok', stage: 'settled' },
      { dispatch_id: 'ctx_cancel', state: 'stopped', agent_terminal_handle: 'structworker_cancel', stage: 'process_stopped' },
      {
        dispatch_id: 'ctx_err',
        state: 'failed',
        agent_terminal_handle: 'structworker_err',
        stage: 'process_exited',
        last_error: 'timeout no CI'
      },
      { dispatch_id: 'ctx_text', state: 'ready', agent_terminal_handle: 'structworker_text', stage: 'input_accepted' },
      {
        dispatch_id: 'ctx_text_cancel',
        state: 'ready',
        agent_terminal_handle: 'structworker_text_cancel',
        stage: 'input_accepted'
      }
    ],
    messages: [
      {
        id: 'msg_done_ok',
        from_handle: 'structworker_ok',
        to_handle: 'run:run_ok',
        type: 'worker_done',
        subject: 'Cancelado a pedido do usuário',
        body: 'Corrigi erro de digitação; sem erros. O usuário pediu cancelamento do item 2.',
        payload: JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_ok' }),
        created_at: '2026-12-22 12:05:10'
      },
      {
        id: 'msg_done_cancel',
        from_handle: 'structworker_cancel',
        to_handle: 'run:run_cancel',
        type: 'worker_done',
        subject: 'Tarefa interrompida',
        body: 'Worker cancelado pelo operador antes de concluir.',
        payload: JSON.stringify({ outcome: 'cancelled', dispatchId: 'ctx_cancel' }),
        created_at: '2026-12-22 12:06:10'
      },
      {
        id: 'msg_done_error',
        from_handle: 'structworker_err',
        to_handle: 'run:run_err',
        type: 'worker_done',
        subject: 'Falha no build',
        body: 'Falhou ao rodar a suíte de testes.',
        payload: JSON.stringify({ outcome: 'failed', dispatchId: 'ctx_err' }),
        created_at: '2026-12-22 12:07:10'
      },
      {
        id: 'msg_done_text_error',
        from_handle: 'structworker_text',
        to_handle: 'run:run_text',
        type: 'worker_done',
        subject: 'Erro: suíte quebrou no CI',
        body: 'Falhou ao rodar os testes.',
        payload: JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_text' }),
        created_at: '2026-12-22 12:08:10'
      },
      {
        id: 'msg_done_build_failure',
        from_handle: 'structworker_text',
        to_handle: 'run:run_text',
        type: 'worker_done',
        subject: 'Falha no build',
        body: 'O build quebrou antes do deploy.',
        payload: JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_text' }),
        created_at: '2026-12-22 12:08:15'
      },
      {
        id: 'msg_done_text_cancel',
        from_handle: 'structworker_text_cancel',
        to_handle: 'run:run_tc',
        type: 'worker_done',
        subject: 'Interrompido pelo operador',
        body: 'Execução cancelada a pedido do usuário.',
        created_at: '2026-12-22 12:09:10'
      },
      {
        id: 'msg_done_text_success',
        from_handle: 'structworker_text',
        to_handle: 'run:run_text',
        type: 'worker_done',
        subject: 'Corrigi erro de digitação e abri o PR',
        body: 'Tudo verde, sem erros. Também tratei o cancelamento do item 2.',
        payload: JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_text' }),
        created_at: '2026-12-22 12:08:20'
      },
      {
        id: 'msg_bot_handoff',
        from_handle: 'orca_session_id:sess-lead',
        to_handle: 'orca_session_id:sess-dev',
        type: 'handoff',
        subject: 'Handoff bot a bot',
        body: 'Contexto',
        created_at: '2026-12-22 12:10:00'
      },
      {
        id: 'msg_bot_question',
        from_handle: 'orca_session_id:sess-dev',
        to_handle: 'orca_session_id:sess-lead',
        type: 'question',
        subject: 'Pergunta bot a bot',
        body: 'Qual caminho?',
        created_at: '2026-12-22 12:10:10'
      },
      {
        id: 'msg_bot_reply',
        from_handle: 'orca_session_id:sess-lead',
        to_handle: 'orca_session_id:sess-dev',
        type: 'reply',
        subject: 'Resposta bot a bot',
        body: 'Siga pelo caminho A.',
        created_at: '2026-12-22 12:10:20'
      },
      {
        id: 'msg_bot_escalation',
        from_handle: 'orca_session_id:sess-dev',
        to_handle: 'orca_session_id:sess-lead',
        type: 'escalation',
        subject: 'Escalação bot a bot',
        body: 'Preciso de decisão.',
        created_at: '2026-12-22 12:10:30'
      },
      {
        id: 'msg_worker_escalation',
        from_handle: 'structworker_err',
        to_handle: 'run:run_err',
        type: 'escalation',
        subject: 'Worker stopped on an error without reporting',
        body: 'Sem detalhes',
        payload: JSON.stringify({ turnOutcome: 'failure', dispatchId: 'ctx_err', error: 'boom' }),
        created_at: '2026-12-22 12:10:40'
      }
    ]
  })
  const byId = new Map(events.map((event) => [event.id, event]))
  const outcomeOf = (id: string) => byId.get(id)

  assert.ok(events.length <= 25)

  const canceledBySubject = outcomeOf('msg:msg_done_ok')
  assert.equal(canceledBySubject?.category, 'workers')
  assert.equal(canceledBySubject?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(canceledBySubject!), 'Cancelado')
  assert.equal(activityBadgeTone(canceledBySubject!), 'canceled')
  assert.ok(canceledBySubject?.summary.includes('Cancelado'), 'cancelamento explícito no texto prevalece sobre payload succeeded')

  const doneFinish = outcomeOf('worker:finish:ctx_ok')
  assert.equal(doneFinish?.category, 'workers')
  assert.equal(doneFinish?.outcome, 'done')
  assert.equal(activityBadgeLabel(doneFinish!), 'Concluído')
  assert.equal(activityBadgeTone(doneFinish!), 'done')

  const canceledMessage = outcomeOf('msg:msg_done_cancel')
  assert.equal(canceledMessage?.category, 'workers')
  assert.equal(canceledMessage?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(canceledMessage!), 'Cancelado')
  assert.equal(activityBadgeTone(canceledMessage!), 'canceled')

  const canceledFinish = outcomeOf('worker:finish:ctx_cancel')
  assert.equal(canceledFinish?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(canceledFinish!), 'Cancelado')
  assert.equal(activityBadgeTone(canceledFinish!), 'canceled')

  const errorMessage = outcomeOf('msg:msg_done_error')
  assert.equal(errorMessage?.category, 'workers')
  assert.equal(errorMessage?.outcome, 'error')
  assert.equal(activityBadgeLabel(errorMessage!), 'Erro')
  assert.equal(activityBadgeTone(errorMessage!), 'error')

  const errorFinish = outcomeOf('worker:finish:ctx_err')
  assert.equal(errorFinish?.outcome, 'error')
  assert.equal(activityBadgeLabel(errorFinish!), 'Erro')
  assert.equal(activityBadgeTone(errorFinish!), 'error')

  const textError = outcomeOf('msg:msg_done_text_error')
  assert.equal(textError?.outcome, 'error')
  assert.equal(activityBadgeLabel(textError!), 'Erro')
  assert.equal(activityBadgeTone(textError!), 'error')

  const buildError = outcomeOf('msg:msg_done_build_failure')
  assert.equal(buildError?.outcome, 'error')
  assert.equal(activityBadgeLabel(buildError!), 'Erro')
  assert.equal(activityBadgeTone(buildError!), 'error')

  const textCancel = outcomeOf('msg:msg_done_text_cancel')
  assert.equal(textCancel?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(textCancel!), 'Cancelado')

  const textSuccess = outcomeOf('msg:msg_done_text_success')
  assert.equal(textSuccess?.outcome, 'done')
  assert.equal(activityBadgeLabel(textSuccess!), 'Concluído')
  assert.equal(activityBadgeTone(textSuccess!), 'done')

  const start = outcomeOf('worker:start:ctx_ok')
  assert.equal(start?.category, 'workers')
  assert.equal(start?.outcome, undefined)
  assert.equal(activityBadgeLabel(start!), 'Worker')

  assert.equal(byId.get('msg:msg_bot_handoff')?.category, 'handoffs')
  assert.equal(byId.get('msg:msg_bot_handoff')?.actorLabel, 'Team lead-3D')
  assert.equal(byId.get('msg:msg_bot_handoff')?.targetLabel, 'Orca-Dev')
  assert.equal(byId.get('msg:msg_bot_question')?.category, 'handoffs')
  assert.equal(byId.get('msg:msg_bot_question')?.kind, 'question')
  assert.equal(byId.get('msg:msg_bot_reply')?.category, 'handoffs')
  assert.equal(byId.get('msg:msg_bot_reply')?.kind, 'reply')
  assert.equal(byId.get('msg:msg_bot_escalation')?.category, 'handoffs')
  assert.equal(byId.get('msg:msg_worker_escalation')?.category, 'workers')
  assert.equal(byId.get('msg:msg_worker_escalation')?.outcome, undefined)

  const handoffIds = events
    .filter((event) => event.category === 'handoffs')
    .map((event) => event.id)
    .sort()
  assert.deepEqual(handoffIds, [
    'msg:msg_bot_escalation',
    'msg:msg_bot_handoff',
    'msg:msg_bot_question',
    'msg:msg_bot_reply'
  ])
})

test('feed: worker_done succeeded ignora cancelamento citado no body e respeita resumo no subject', () => {
  const events = buildActivityFeed({
    messages: [
      {
        id: 'msg_7f4783f72407',
        from_handle: 'structworker_desvio1',
        to_handle: 'run:run_desvio1',
        type: 'worker_done',
        subject: 'Desvios 1 e 2 corrigidos, CI verde e prova ao vivo',
        body: 'A prova ao vivo mostrou msg:msg_0b01f72fc751 com outcome canceled e resumo Cancelado a pedido do usuario.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:55:16'
      },
      {
        id: 'msg_desvio1_original',
        from_handle: 'structworker_original',
        to_handle: 'run:run_original',
        type: 'worker_done',
        subject: 'Cancelado a pedido do usuário',
        body: 'Detalhes do pedido.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:54:00'
      },
      {
        id: 'msg_empty_subject_body_cancel',
        from_handle: 'structworker_empty_cancel',
        to_handle: 'run:run_empty_cancel',
        type: 'worker_done',
        subject: '',
        body: 'Cancelado a pedido do usuário\nDetalhes...',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:53:00'
      },
      {
        id: 'msg_empty_subject_body_done',
        from_handle: 'structworker_empty_done',
        to_handle: 'run:run_empty_done',
        type: 'worker_done',
        subject: '',
        body: 'Tudo concluído.\nA prova mostrou Cancelado a pedido do usuario.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:52:00'
      },
      {
        id: 'msg_subject_error_build',
        from_handle: 'structworker_build',
        to_handle: 'run:run_build',
        type: 'worker_done',
        subject: 'Falha no build',
        body: 'O build quebrou antes do deploy.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:51:00'
      },
      {
        id: 'msg_subject_error_ci',
        from_handle: 'structworker_ci',
        to_handle: 'run:run_ci',
        type: 'worker_done',
        subject: 'Erro: suíte quebrou no CI',
        body: 'Falhou ao rodar os testes.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:50:00'
      },
      {
        id: 'msg_anti_falso_positivo',
        from_handle: 'structworker_fp',
        to_handle: 'run:run_fp',
        type: 'worker_done',
        subject: 'Corrigi erro de digitação e abri o PR',
        body: 'A prova mostrou outcome canceled e Cancelado a pedido do usuario; o CI teve erro citado.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:49:00'
      }
    ]
  })
  const byId = new Map(events.map((event) => [event.id, event]))

  const regression = byId.get('msg:msg_7f4783f72407')
  assert.equal(regression?.outcome, 'done')
  assert.equal(activityBadgeLabel(regression!), 'Concluído')
  assert.equal(activityBadgeTone(regression!), 'done')

  const original = byId.get('msg:msg_desvio1_original')
  assert.equal(original?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(original!), 'Cancelado')

  const emptySubjectCancel = byId.get('msg:msg_empty_subject_body_cancel')
  assert.equal(emptySubjectCancel?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(emptySubjectCancel!), 'Cancelado')

  const emptySubjectDone = byId.get('msg:msg_empty_subject_body_done')
  assert.equal(emptySubjectDone?.outcome, 'done')
  assert.equal(activityBadgeLabel(emptySubjectDone!), 'Concluído')

  const subjectErrorBuild = byId.get('msg:msg_subject_error_build')
  assert.equal(subjectErrorBuild?.outcome, 'error')
  assert.equal(activityBadgeLabel(subjectErrorBuild!), 'Erro')

  const subjectErrorCi = byId.get('msg:msg_subject_error_ci')
  assert.equal(subjectErrorCi?.outcome, 'error')
  assert.equal(activityBadgeTone(subjectErrorCi!), 'error')

  const antiFalsePositive = byId.get('msg:msg_anti_falso_positivo')
  assert.equal(antiFalsePositive?.outcome, 'done')
  assert.equal(activityBadgeLabel(antiFalsePositive!), 'Concluído')
  assert.equal(activityBadgeTone(antiFalsePositive!), 'done')

  const finishEvents = buildActivityFeed({
    contexts: [
      {
        id: 'ctx_finish',
        assignee_handle: 'structworker_finish',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-23 10:50:00',
        completed_at: '2026-12-23 10:55:00',
        status: 'completed',
        progress_note: 'Desvios 1 e 2 corrigidos.\nA prova mostrou Cancelado a pedido do usuario.'
      }
    ],
    workerStates: [
      {
        dispatch_id: 'ctx_finish',
        state: 'succeeded',
        agent_terminal_handle: 'structworker_finish'
      }
    ]
  })
  const finish = finishEvents.find((event) => event.id === 'worker:finish:ctx_finish')
  assert.equal(finish?.outcome, 'done')
  assert.equal(activityBadgeLabel(finish!), 'Concluído')
})
