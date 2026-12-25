import { assert, test } from 'orca/testing'
import type { BotNode, TaskFlowItem, TelemetrySnapshot, WorkerExecution } from '../types'
import {
  TECHNICAL_ID_COPY_PREFIX,
  buildWorkerOrdinalIndex,
  friendlyDispatchLabel,
  friendlyWorkerLabel,
  friendlyWorkerTag,
  humanizeDispatchText,
  resolveLinkedItemForWorker,
  reviewStatusForItem,
  shortDispatchFallbackId,
  technicalIdCopyTitle
} from './subcard-view'

function makeWorker(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
  return {
    taskId: `task-${overrides.dispatchId}`,
    parentBotId: 'bot-1',
    parentBotName: 'Bot Um',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    workspaceLabel: 'wt',
    state: 'working',
    startedAtMs: 1_000,
    ...overrides
  }
}

function makeItem(overrides: Partial<TaskFlowItem> & { number: number }): TaskFlowItem {
  return {
    title: `Item ${overrides.number}`,
    ownerBotId: 'bot-1',
    ownerBotName: 'Bot Um',
    currentStage: 'autor',
    nextStepLabel: 'Avançar',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: 10_000,
    ...overrides
  }
}

test('Worker #N: numeracao deterministica cronologica por item/bot mantendo ctx_ intacto para copia', () => {
  const item = makeItem({
    number: 117,
    linkedDispatches: ['ctx_b'],
    usage: {
      timeStatus: 'running',
      dispatches: {
        ctx_b: { dispatchedAtMs: 2_000, timingStatus: 'running' },
        ctx_a: { dispatchedAtMs: 1_000, timingStatus: 'completed', completedAtMs: 1_500 },
        ctx_c: { dispatchedAtMs: 500, timingStatus: 'completed', completedAtMs: 800 }
      },
      delegatedSessions: [
        {
          sessionId: 'sess-1',
          messageId: 'msg_1',
          depth: 1,
          workerDispatchIds: ['ctx_c']
        }
      ]
    }
  })
  const activeWorkers: WorkerExecution[] = [
    makeWorker({ dispatchId: 'ctx_b', startedAtMs: 2_000 }),
    makeWorker({ dispatchId: 'ctx_c', startedAtMs: 500, itemNumber: 117 }),
    makeWorker({ dispatchId: 'ctx_a', startedAtMs: 1_000 }),
    makeWorker({ dispatchId: 'ctx_free', startedAtMs: 3_000 }),
    makeWorker({
      dispatchId: 'session:bot-1:sess-1',
      kind: 'session',
      chatId: 'sess-1',
      startedAtMs: 400
    })
  ]
  const bot = {
    id: 'bot-1',
    name: 'Bot Um',
    activeWorkers
  } as unknown as BotNode
  const snapshot = { bots: [bot], items: [item], sessionBots: {} } as unknown as TelemetrySnapshot

  const index = buildWorkerOrdinalIndex(snapshot)
  assert.equal(friendlyWorkerLabel(activeWorkers[2], index), 'Worker #2')
  assert.equal(friendlyWorkerLabel(activeWorkers[0], index), 'Worker #3')
  assert.equal(friendlyWorkerLabel(activeWorkers[1], index), 'Worker #1')
  assert.equal(friendlyDispatchLabel('ctx_c', index), 'Worker #1')
  assert.equal(friendlyDispatchLabel('ctx_missing', index), 'Worker #1')
  assert.equal(friendlyWorkerLabel(activeWorkers[3], index), 'Worker #1')
  assert.equal(friendlyWorkerLabel(activeWorkers[4], index, { linkedItem: true }), 'Chat de handoff')
  assert.equal(friendlyWorkerLabel(activeWorkers[4], index), 'Chat')
  assert.equal(friendlyWorkerTag(activeWorkers[2], index, '⚡ WORKER'), '⚡ WORKER #2')
  assert.equal(friendlyWorkerTag(activeWorkers[1], index, '⚡ WORKER'), '⚡ WORKER #1')
  assert.equal(friendlyWorkerTag(activeWorkers[3], index, '⚡ WORKER'), '⚡ WORKER #1')
  assert.equal(friendlyWorkerTag(activeWorkers[4], index, '⚡ WORKER'), '⚡ WORKER')
  // O dispatch tecnico continua identico no objeto e no tooltip de copia.
  assert.equal(activeWorkers[2].dispatchId, 'ctx_a')
  assert.equal(technicalIdCopyTitle(activeWorkers[2].dispatchId), 'Copiar ID técnico: ctx_a')
  assert.ok(technicalIdCopyTitle('ctx_a').startsWith(TECHNICAL_ID_COPY_PREFIX))
})

test('Item vinculado: direto, linkedDispatches, grafo deterministico de handoffs e chat de handoff', () => {
  const item = makeItem({
    number: 117,
    linkedDispatches: ['ctx_direct'],
    usage: {
      timeStatus: 'running',
      dispatches: {
        ctx_usage: { dispatchedAtMs: 1_000, timingStatus: 'completed' }
      },
      delegatedSessions: [
        {
          sessionId: '2fc69e2c-6195-4d61-baa5-cd03698e70ef',
          messageId: 'msg_abc',
          depth: 1,
          workerDispatchIds: ['ctx_delegated']
        }
      ]
    }
  })
  const snapshot = {
    bots: [],
    items: [item],
    sessionBots: {}
  } as unknown as TelemetrySnapshot

  assert.equal(resolveLinkedItemForWorker(makeWorker({ dispatchId: 'ctx_direct' }), snapshot), item)
  assert.equal(resolveLinkedItemForWorker(makeWorker({ dispatchId: 'ctx_usage' }), snapshot), item)
  assert.equal(resolveLinkedItemForWorker(makeWorker({ dispatchId: 'ctx_delegated' }), snapshot), item)
  assert.equal(
    resolveLinkedItemForWorker(
      makeWorker({ dispatchId: 'ctx_by_number', itemNumber: 117, parentBotId: 'bot-other' }),
      snapshot
    ),
    item
  )
  const handoff = makeWorker({
    dispatchId: 'session:bot-2:2fc69e2c-6195-4d61-baa5-cd03698e70ef',
    kind: 'session',
    parentBotId: 'bot-2',
    chatId: '2fc69e2c-6195-4d61-baa5-cd03698e70ef'
  })
  assert.equal(resolveLinkedItemForWorker(handoff, snapshot), item)
  // Sem vinculo real: nada de badge inventado.
  assert.equal(resolveLinkedItemForWorker(makeWorker({ dispatchId: 'ctx_unlinked' }), snapshot), undefined)
  assert.equal(
    resolveLinkedItemForWorker(makeWorker({ dispatchId: 'ctx_wrong_number', itemNumber: 999 }), snapshot),
    undefined
  )
  const unrelatedSession = makeWorker({
    dispatchId: 'session:bot-2:outra-sessao',
    kind: 'session',
    parentBotId: 'bot-2',
    chatId: 'outra-sessao'
  })
  assert.equal(resolveLinkedItemForWorker(unrelatedSession, snapshot), undefined)
})

test('Pilula de status/revisao deriva do estado real do item e do PR', () => {
  const base = (overrides: Partial<TaskFlowItem> & { number: number }): TaskFlowItem =>
    makeItem(overrides)
  assert.equal(reviewStatusForItem(base({ number: 1, status: 'in-progress', currentStage: 'autor' })).label, '⚙ Implementando')
  assert.equal(reviewStatusForItem(base({ number: 2, status: 'reviewing', currentStage: 'auditor' })).label, '🔍 Em validação')
  assert.equal(reviewStatusForItem(base({ number: 3, status: 'in-progress', currentStage: 'review-local' })).label, '🔍 Em validação')
  assert.equal(reviewStatusForItem(base({ number: 4, status: 'needs-you', currentStage: 'human-gate' })).label, '⏳ Aguardando você')
  assert.equal(reviewStatusForItem(base({ number: 5, status: 'blocked', currentStage: 'autor' })).label, '⛔ Bloqueado')
  assert.equal(reviewStatusForItem(base({ number: 6, status: 'waiting', currentStage: 'release' })).label, '⏳ Aguardando')
  assert.equal(reviewStatusForItem(base({ number: 7, status: 'done', currentStage: 'release' })).label, '✓ Concluído')
  const approved = reviewStatusForItem(
    base({ number: 8, status: 'done', currentStage: 'release', linkedPrState: 'merged', linkedPrNumber: 15 })
  )
  assert.equal(approved.label, '✓ Aprovado')
  assert.equal(approved.tone, 'st-done')
  assert.ok(approved.title.includes('Item #8'))
  assert.ok(approved.title.includes('PR #15'))
  assert.equal(reviewStatusForItem(base({ number: 1, status: 'in-progress' })).tone, 'st-work')
  assert.equal(reviewStatusForItem(base({ number: 2, status: 'reviewing' })).tone, 'st-rev')
  assert.equal(reviewStatusForItem(base({ number: 4, status: 'needs-you' })).tone, 'st-needs')
})

test('humanizeDispatchText: ctx indexado vira Worker #N e desconhecido usa ID curto (nunca Worker #1)', () => {
  const item = makeItem({
    number: 140,
    linkedDispatches: ['ctx_known'],
    usage: {
      timeStatus: 'completed',
      dispatches: {
        ctx_known: { dispatchedAtMs: 1_000, timingStatus: 'completed', completedAtMs: 2_000 }
      }
    }
  })
  const snapshot = {
    bots: [],
    items: [item],
    sessionBots: {}
  } as unknown as TelemetrySnapshot
  const index = buildWorkerOrdinalIndex(snapshot)
  assert.equal(
    humanizeDispatchText('Worker ctx_known executando (bash) · aguardando revisão do Dev', index),
    'Worker #1 executando (bash) · aguardando revisão do Dev'
  )
  assert.equal(
    humanizeDispatchText('Bloqueado: worker ctx_known falhou — revisar', index),
    'Bloqueado: Worker #1 falhou — revisar'
  )
  const unknown = humanizeDispatchText(
    'Worker ctx_9e206ba8c2cd executando (edit) · aguardando revisão',
    index
  )
  assert.equal(unknown.includes('Worker #1'), false)
  assert.ok(unknown.includes('Worker ctx_9e206b…'))
  assert.equal(shortDispatchFallbackId('ctx_9e206ba8c2cd'), 'ctx_9e206b…')
  assert.equal(shortDispatchFallbackId('ctx_abc'), 'ctx_abc')
  assert.equal(shortDispatchFallbackId(''), '')
  assert.equal(
    humanizeDispatchText('Sem dispatch', index),
    'Sem dispatch'
  )
})

test('reviewStatusForItem com worker: erro vira vermelho, parado/permissão/crédito vira âmbar, nunca Implementando verde', () => {
  const item = makeItem({ number: 11, status: 'in-progress', currentStage: 'autor' })
  const failed = reviewStatusForItem(item, { state: 'failed' })
  assert.equal(failed.label, '⚠ Erro')
  assert.equal(failed.tone, 'st-error')
  assert.ok(failed.title.includes('Item #11'))

  const attentionError = reviewStatusForItem(item, { state: 'waiting', attentionKind: 'error' })
  assert.equal(attentionError.tone, 'st-error')
  assert.equal(attentionError.label, '⚠ Erro')

  const rawErrored = reviewStatusForItem(item, { state: 'waiting', rawState: 'errored' })
  assert.equal(rawErrored.tone, 'st-error')

  for (const rawState of ['stopped', 'stop_unknown', 'abandoned', 'evicted']) {
    const stopped = reviewStatusForItem(item, { state: 'waiting', rawState })
    assert.equal(stopped.tone, 'st-wait', `${rawState} deveria ser âmbar`)
    assert.equal(stopped.label, '⏸ Interrompido')
  }

  const stoppedWithErrorAttention = reviewStatusForItem(item, {
    state: 'waiting',
    rawState: 'stopped',
    attentionKind: 'error'
  })
  assert.equal(stoppedWithErrorAttention.label, '⏸ Interrompido')
  assert.equal(stoppedWithErrorAttention.tone, 'st-wait')

  const permission = reviewStatusForItem(item, { state: 'waiting', attentionKind: 'permission' })
  assert.equal(permission.label, '🔒 Permissão')
  assert.equal(permission.tone, 'st-wait')

  const credit = reviewStatusForItem(item, { state: 'failed', attentionKind: 'credit' })
  assert.equal(credit.label, '💳 Sem crédito')
  assert.equal(credit.tone, 'st-wait')

  const working = reviewStatusForItem(item, { state: 'working' })
  assert.equal(working.label, '⚙ Implementando')
  assert.equal(working.tone, 'st-work')
})
