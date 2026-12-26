import { assert, test } from 'orca/testing'
import type {
  ActivityFeedCategory,
  ActivityFeedEvent,
  ActivityFeedEventKind,
  ActivityFeedOutcome,
  BotNode,
  TelemetrySnapshot,
  WorkerExecution
} from '../types'
import {
  activityActorsText,
  activityActorParts,
  activityBadgeLabel,
  activityBadgeTone,
  activityDateDividerLabel,
  activityKindLabel,
  countActivityFilters,
  filterActivityFeed,
  formatActivityFullDateTimeBrt,
  resolveActivityEventOpenTarget
} from './activity-view'

function feedEvent(overrides: Partial<ActivityFeedEvent> = {}): ActivityFeedEvent {
  return {
    id: 'ev:1',
    category: 'workers',
    kind: 'worker_start',
    timestampMs: Date.UTC(2026, 11, 22, 12, 0, 0),
    timeBrt: '09:00:00',
    dateBrt: '22/12/2026',
    actorLabel: 'Bot Um',
    targetLabel: 'Worker #1',
    summary: 'Evento',
    ...overrides
  }
}

function botNode(overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-1',
    folder: '/bots/um',
    name: 'Bot Um',
    roleLabel: 'Bot',
    agent: 'opencode',
    modelLabel: 'OpenCode Go',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#3366ff',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function workerExecution(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
  return {
    taskId: 'task-1',
    parentBotId: 'bot-1',
    parentBotName: 'Bot Um',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go',
    host: 'Local',
    workspaceLabel: 'Worktree',
    state: 'working',
    startedAtMs: 1_000,
    ...overrides
  }
}

test('activity-view: separadores de data em BRT respeitam Hoje, Ontem, mesmo ano e outro ano', () => {
  const brt23 = Date.UTC(2026, 11, 23, 3, 0, 0)
  assert.equal(activityDateDividerLabel('23/12/2026', brt23), 'Hoje · 23/12')
  assert.equal(activityDateDividerLabel('22/12/2026', brt23), 'Ontem · 22/12')
  assert.equal(activityDateDividerLabel('20/12/2026', brt23), '20/12')
  assert.equal(activityDateDividerLabel('31/12/2025', brt23), '31/12/2025')

  const brtBeforeMidnight = Date.UTC(2026, 11, 23, 2, 59, 0)
  assert.equal(activityDateDividerLabel('22/12/2026', brtBeforeMidnight), 'Hoje · 22/12')
  assert.equal(activityDateDividerLabel('21/12/2026', brtBeforeMidnight), 'Ontem · 21/12')
  assert.equal(activityDateDividerLabel('23/12/2026', brtBeforeMidnight), '23/12')

  const newYearBrt = Date.UTC(2026, 0, 1, 3, 0, 0)
  assert.equal(activityDateDividerLabel('01/01/2026', newYearBrt), 'Hoje · 01/01')
  assert.equal(activityDateDividerLabel('31/12/2025', newYearBrt), 'Ontem · 31/12')
  assert.equal(activityDateDividerLabel('invalida', brt23), 'invalida')
})

test('activity-view: data/hora completa em BRT sem duplicar BRT', () => {
  assert.equal(
    formatActivityFullDateTimeBrt({ dateBrt: '22/12/2026', timeBrt: '09:30:00' }),
    '22/12/2026 09:30:00 BRT'
  )
  assert.equal(
    formatActivityFullDateTimeBrt({ dateBrt: '22/12/2026', timeBrt: '09:30:00 BRT' }),
    '22/12/2026 09:30:00 BRT'
  )
  assert.equal(
    formatActivityFullDateTimeBrt({ dateBrt: '22/12/2026', timeBrt: '' }),
    '22/12/2026 BRT'
  )
})

test('activity-view: alvo de abertura prioriza workspace, depois bot/chat e retorna null sem vínculo', () => {
  const snapshot = {
    bots: [
      botNode({
        activeWorkers: [
          workerExecution({
            dispatchId: 'ctx_wt',
            workspaceId: 'wt-2::C:/repo/alpha',
            worktreeBranch: 'feat/alpha',
            worktreeIdentityKey: 'key-2',
            hostId: 'ssh:env',
            agentSessionId: '33333333-3333-4333-8333-333333333333',
            title: 'Tarefa do worker'
          }),
          workerExecution({
            dispatchId: 'ctx_bot',
            parentBotId: 'bot-1',
            chatId: 'chat-worker'
          })
        ]
      })
    ],
    sessionBots: {
      'sess-x': { botId: 'bot-1', botName: 'Bot Um', accentHex: '#3366ff' }
    },
    items: []
  } as unknown as TelemetrySnapshot

  const explicitWorkspace = resolveActivityEventOpenTarget(
    {
      workspaceId: 'wt-1',
      worktreeBranch: 'main',
      worktreeIdentityKey: 'key-1',
      hostId: 'local',
      workerLabel: 'Worker #1 (#7)'
    },
    snapshot
  )
  assert.deepEqual(explicitWorkspace, {
    kind: 'workspace',
    workspaceId: 'wt-1',
    identityKey: 'key-1',
    branch: 'main',
    hostId: 'local',
    label: 'Worker #1 (#7)'
  })

  const viaSnapshotWorker = resolveActivityEventOpenTarget({ dispatchId: 'ctx_wt' }, snapshot)
  assert.equal(viaSnapshotWorker?.kind, 'workspace')
  if (viaSnapshotWorker?.kind === 'workspace') {
    assert.equal(viaSnapshotWorker.workspaceId, 'wt-2::C:/repo/alpha')
    assert.equal(viaSnapshotWorker.identityKey, 'key-2')
    assert.equal(viaSnapshotWorker.branch, 'feat/alpha')
    assert.equal(viaSnapshotWorker.hostId, 'ssh:env')
    assert.equal(viaSnapshotWorker.agentSessionId, '33333333-3333-4333-8333-333333333333')
    assert.equal(viaSnapshotWorker.label, 'Tarefa do worker')
  }

  const viaBotId = resolveActivityEventOpenTarget({ botId: 'bot-1' }, snapshot)
  assert.deepEqual(viaBotId, {
    kind: 'bot',
    botId: 'bot-1',
    botName: 'Bot Um',
    folder: '/bots/um',
    label: 'Bot Um'
  })

  const viaSession = resolveActivityEventOpenTarget({ sessionId: 'sess-x' }, snapshot)
  assert.equal(viaSession?.kind, 'bot')
  if (viaSession?.kind === 'bot') {
    assert.equal(viaSession.botId, 'bot-1')
    assert.equal(viaSession.botName, 'Bot Um')
  }

  const viaWorkerParent = resolveActivityEventOpenTarget({ dispatchId: 'ctx_bot' }, snapshot)
  assert.equal(viaWorkerParent?.kind, 'bot')
  if (viaWorkerParent?.kind === 'bot') {
    assert.equal(viaWorkerParent.botId, 'bot-1')
    assert.equal(viaWorkerParent.chatId, 'chat-worker')
    assert.equal(viaWorkerParent.folder, '/bots/um')
  }

  const viaItemOwner = resolveActivityEventOpenTarget({ itemOwnerBotId: 'bot-1' }, snapshot)
  assert.equal(viaItemOwner?.kind, 'bot')

  assert.equal(resolveActivityEventOpenTarget({}, snapshot), null)
  assert.equal(resolveActivityEventOpenTarget({}, null), null)

  const event: Partial<ActivityFeedEvent> = { workerLabel: 'Worker #1' }
  assert.equal(resolveActivityEventOpenTarget(event, snapshot), null)
})

test('activity-view: badge semântico distingue desfecho de worker e tipos bot↔bot', () => {
  const workerOutcome = (kind: ActivityFeedEventKind, outcome: ActivityFeedOutcome): ActivityFeedEvent =>
    feedEvent({ kind, category: 'workers', outcome })

  const done = workerOutcome('worker_done', 'done')
  assert.equal(activityBadgeLabel(done), 'Concluído')
  assert.equal(activityBadgeTone(done), 'done')

  const canceled = workerOutcome('worker_done', 'canceled')
  assert.equal(activityBadgeLabel(canceled), 'Cancelado')
  assert.equal(activityBadgeTone(canceled), 'canceled')

  const failed = workerOutcome('worker_done', 'error')
  assert.equal(activityBadgeLabel(failed), 'Erro')
  assert.equal(activityBadgeTone(failed), 'error')

  const finishDone = workerOutcome('worker_finish', 'done')
  assert.equal(activityBadgeLabel(finishDone), 'Concluído')
  assert.equal(activityBadgeTone(finishDone), 'done')

  const finishCanceled = workerOutcome('worker_finish', 'canceled')
  assert.equal(activityBadgeLabel(finishCanceled), 'Cancelado')
  assert.equal(activityBadgeTone(finishCanceled), 'canceled')

  const finishFailed = workerOutcome('worker_finish', 'error')
  assert.equal(activityBadgeLabel(finishFailed), 'Erro')
  assert.equal(activityBadgeTone(finishFailed), 'error')

  const legacyDone = feedEvent({ kind: 'worker_done', category: 'workers' })
  assert.equal(activityBadgeLabel(legacyDone), 'Concluído')
  assert.equal(activityBadgeTone(legacyDone), 'done')

  assert.equal(activityKindLabel('worker_done'), 'Concluído')
  assert.equal(activityKindLabel('reply'), 'Resposta')

  const start = feedEvent({ kind: 'worker_start', category: 'workers' })
  assert.equal(activityBadgeLabel(start), 'Worker')
  assert.equal(activityBadgeTone(start), 'worker')

  const handoff = feedEvent({ kind: 'handoff', category: 'handoffs' })
  assert.equal(activityBadgeLabel(handoff), 'Handoff')
  assert.equal(activityBadgeTone(handoff), 'handoff')

  const question = feedEvent({ kind: 'question', category: 'handoffs' })
  assert.equal(activityBadgeLabel(question), 'Pergunta')
  assert.equal(activityBadgeTone(question), 'question')

  const reply = feedEvent({ kind: 'reply', category: 'handoffs' })
  assert.equal(activityBadgeLabel(reply), 'Resposta')
  assert.equal(activityBadgeTone(reply), 'reply')

  const item = feedEvent({ kind: 'item_closed', category: 'items' })
  assert.equal(activityBadgeLabel(item), 'Item fechado')
  assert.equal(activityBadgeTone(item), 'item')

  const workerEscalation = feedEvent({ kind: 'escalation', category: 'workers' })
  assert.equal(activityBadgeLabel(workerEscalation), 'Escalação')
  assert.equal(activityBadgeTone(workerEscalation), 'worker')

  const neutral = feedEvent({
    kind: 'desconhecido' as ActivityFeedEventKind,
    category: 'outros' as ActivityFeedCategory
  })
  assert.equal(activityBadgeTone(neutral), 'neutral')
})

test('activity-view: origem e destino separados preservam activityActorsText', () => {
  assert.deepEqual(
    activityActorParts({ actorLabel: 'Bot Orca', targetLabel: 'Validador', kind: 'handoff' }),
    { actor: 'Bot Orca', target: 'Validador', hasTarget: true, targetTruncatable: false }
  )
  assert.deepEqual(
    activityActorParts({ actorLabel: 'Bot Orca', targetLabel: 'Bot Orca', kind: 'worker_start' }),
    { actor: 'Bot Orca', target: '', hasTarget: false, targetTruncatable: false }
  )
  assert.deepEqual(
    activityActorParts({ actorLabel: 'desconhecido (abc123)', targetLabel: '', kind: 'worker_done' }),
    { actor: 'desconhecido (abc123)', target: '', hasTarget: false, targetTruncatable: false }
  )
  assert.deepEqual(
    activityActorParts({ actorLabel: '', targetLabel: 'Bot Destino', kind: 'worker_done' }),
    { actor: 'Bot Destino', target: '', hasTarget: false, targetTruncatable: false }
  )
  assert.deepEqual(
    activityActorParts({ actorLabel: '  ', targetLabel: '  ', kind: 'worker_start' }),
    { actor: '', target: '', hasTarget: false, targetTruncatable: false }
  )

  assert.equal(
    activityActorsText({ actorLabel: 'Bot Orca', targetLabel: 'Validador', kind: 'handoff' }),
    'Bot Orca → Validador'
  )
  assert.equal(
    activityActorsText({ actorLabel: 'Bot Orca', targetLabel: 'Bot Orca', kind: 'worker_start' }),
    'Bot Orca'
  )
  assert.equal(
    activityActorsText({ actorLabel: 'desconhecido (abc123)', targetLabel: '' }),
    'desconhecido (abc123)'
  )
  assert.equal(activityActorsText({ actorLabel: 'Bot Orca', targetLabel: '  ' }), 'Bot Orca')
})

test('activity-view: alvo truncável apenas em worker_start/worker_finish', () => {
  const longWorkerTitle = 'team-flow-cockpit Atividade (Estagio 2/2): UI/CSS/DOM (#140)'
  for (const kind of ['worker_start', 'worker_finish'] as ActivityFeedEventKind[]) {
    const parts = activityActorParts({
      actorLabel: 'Orca-Dev',
      targetLabel: longWorkerTitle,
      kind
    })
    assert.equal(parts.hasTarget, true)
    assert.equal(parts.target, longWorkerTitle)
    assert.equal(parts.targetTruncatable, true, `${kind} deve permitir truncar o alvo longo`)
  }
  const fixedTargetKinds: ActivityFeedEventKind[] = [
    'worker_done',
    'handoff',
    'question',
    'reply',
    'escalation',
    'decision_gate',
    'merge_ready'
  ]
  for (const kind of fixedTargetKinds) {
    const parts = activityActorParts({
      actorLabel: longWorkerTitle,
      targetLabel: 'Orca-Dev',
      kind
    })
    assert.equal(parts.hasTarget, true)
    assert.equal(parts.target, 'Orca-Dev')
    assert.equal(parts.targetTruncatable, false, `${kind} não deve truncar o destino`)
  }
  assert.equal(
    activityActorParts({ actorLabel: 'Orca-Dev', targetLabel: longWorkerTitle }).targetTruncatable,
    false
  )
  assert.equal(
    activityActorParts({
      actorLabel: 'Orca-Dev',
      targetLabel: 'Orca-Dev',
      kind: 'worker_finish'
    }).targetTruncatable,
    false
  )
})

test('activity-view: countActivityFilters é coerente com filterActivityFeed e com a janela de 25', () => {
  const events: ActivityFeedEvent[] = [
    feedEvent({ id: 'h1', category: 'handoffs', kind: 'handoff' }),
    feedEvent({ id: 'h2', category: 'handoffs', kind: 'question' }),
    feedEvent({ id: 'w1', category: 'workers', kind: 'worker_start' }),
    feedEvent({ id: 'w2', category: 'workers', kind: 'worker_done', outcome: 'done' }),
    feedEvent({ id: 'w3', category: 'workers', kind: 'worker_finish', outcome: 'canceled' }),
    feedEvent({ id: 'i1', category: 'items', kind: 'item_status' })
  ]
  const counts = countActivityFilters(events)
  assert.deepEqual(counts, { all: 6, handoffs: 2, workers: 3, items: 1 })
  assert.equal(counts.all, filterActivityFeed(events, 'all').length)
  assert.equal(counts.handoffs, filterActivityFeed(events, 'handoffs').length)
  assert.equal(counts.workers, filterActivityFeed(events, 'workers').length)
  assert.equal(counts.items, filterActivityFeed(events, 'items').length)
  assert.deepEqual(countActivityFilters(undefined), { all: 0, handoffs: 0, workers: 0, items: 0 })

  const overflow = Array.from({ length: 30 }, (_, index) =>
    feedEvent({
      id: `ev:${index}`,
      category: index < 10 ? 'handoffs' : index < 20 ? 'workers' : 'items',
      kind: index < 10 ? 'handoff' : index < 20 ? 'worker_start' : 'item_status'
    })
  )
  const capped = countActivityFilters(overflow)
  assert.deepEqual(capped, { all: 25, handoffs: 10, workers: 10, items: 5 })
  assert.equal(capped.all, filterActivityFeed(overflow, 'all').length)
  assert.equal(capped.handoffs, filterActivityFeed(overflow, 'handoffs').length)
  assert.equal(capped.workers, filterActivityFeed(overflow, 'workers').length)
  assert.equal(capped.items, filterActivityFeed(overflow, 'items').length)
})
