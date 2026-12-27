import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import {
  clearLocalUsageCaches,
  getCachedOpenCodeMessageId,
  readLocalUsage,
  resolveLocalUsagePaths
} from './local-usage'
import {
  formatCostUsdApprox,
  itemExecutionElapsedMs,
  itemExecutionStartedAtMs,
  itemQueueWaitMs,
  itemTelemetryState
} from './usage-format'
import { resolveItemParticipants } from './item-flow'
import { createFixture, t } from './local-usage-test-helpers'
import { buildItemUsage } from './usage-enrich'

test('item #115: msg_<id> -> handoff -> workers delegados soma tokens sem duplicação', async () => {
  const fx = createFixture()
  try {
    const OWNER_CHAT = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
    const DEV_CHAT = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
    const VAL_CHAT = 'db9aaa6a-8663-493c-aff2-57756c777f8e'
    const OTHER_CHAT = '11111111-2222-4333-8444-555555555555'
    const DEV_SESSION = 'ffdcea99-8775-43b3-819e-64626c4749dc'
    const VAL_SESSION = '99999999-8888-4777-8666-555555555555'
    const OTHER_SESSION = '00000000-1111-4222-8333-444444444444'
    const created = t(1, 0)
    const closed = t(3, 0)
    fx.insertItem({
      uid: 'item-115',
      number: 115,
      ownerBotId: 'bot-lead',
      chatId: OWNER_CHAT,
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertItemEvent('item-115', 'commented', {
      text: `Orca-Dev (msg_handoff_1) e Validador (msg_sub); msg_handoff_1 repetido; referência solta a worker de outro item ctx_outro.`
    })
    fx.insertItemEvent('item-115', 'status', {
      note: 'Aguardando Orca-Dev (msg_handoff_1) concluir.'
    })
    fx.insertMessageRecord({
      id: 'msg_handoff_1',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${DEV_CHAT}`,
      subject: 'Implementar telemetria',
      createdAt: '2026-12-18 01:10:00'
    })
    fx.insertMessageRecord({
      id: 'msg_sub',
      fromHandle: `orca_session_id:${DEV_CHAT}`,
      toHandle: `orca_session_id:${VAL_CHAT}`,
      subject: 'Validar PR',
      type: 'handoff',
      createdAt: '2026-12-18 01:40:00'
    })
    fx.insertMessageRecord({
      id: 'msg_nao_ligada_ignorada',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${OTHER_CHAT}`,
      subject: 'Outro handoff',
      createdAt: '2026-12-18 00:05:00'
    })
    // worker_dock_delegations guarda o último msg do par; o msg explícito do item
    // (msg_handoff_1) resolve pelo fallback da tabela `messages`.
    fx.insertDelegation(OWNER_CHAT, DEV_CHAT, 'msg_newer_do_par', t(2, 30))
    fx.insertDelegation(DEV_CHAT, VAL_CHAT, 'msg_sub', t(2, 10))
    fx.insertDelegation(OWNER_CHAT, OTHER_CHAT, 'msg_nao_ligada_ignorada', t(0, 5))
    fx.insertTask('task-ctx_47c6d9e7bae6', 'Telemetria no cockpit')
    fx.insertTask('task-ctx_valworker', 'Validar PR')
    fx.insertContext({
      id: 'ctx_47c6d9e7bae6',
      taskId: 'task-ctx_47c6d9e7bae6',
      assignee: DEV_SESSION,
      creator: DEV_CHAT,
      dispatchedAt: '2026-12-18 01:10:30',
      completedAt: '2026-12-18T01:30:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDockFact('ctx_47c6d9e7bae6', 'succeeded', 'opencode-go/deepseek-v4.1-flash#high')
    fx.insertPresence('ctx_47c6d9e7bae6', 'working')
    fx.insertContext({
      id: 'ctx_valworker',
      taskId: 'task-ctx_valworker',
      assignee: VAL_SESSION,
      creator: VAL_CHAT,
      dispatchedAt: '2026-12-18 01:40:30',
      completedAt: '2026-12-18T01:50:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDockFact('ctx_valworker', 'succeeded', 'opencode-go/deepseek-v4.1-flash')
    fx.insertPresence('ctx_valworker', 'gone')
    fx.insertContext({
      id: 'ctx_outro',
      assignee: OTHER_SESSION,
      creator: OTHER_CHAT,
      dispatchedAt: '2026-12-18 00:30:00',
      completedAt: '2026-12-18T00:40:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord(OWNER_CHAT, ['ses_owner'])
    fx.insertDomainRecord(DEV_CHAT, ['ses_devhandoff'], {
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' }
    })
    fx.insertDomainRecord(VAL_CHAT, ['ses_valhandoff'], {
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' }
    })
    fx.insertDomainRecord(DEV_SESSION, ['ses_worker47'])
    fx.insertDomainRecord(VAL_SESSION, ['ses_valworker'])
    fx.insertDomainRecord(OTHER_CHAT, ['ses_other'])
    fx.insertDomainRecord(OTHER_SESSION, ['ses_other_worker'])
    fx.insertMessage('ses_owner', t(0, 59, 59), { input: 999, output: 999 })
    fx.insertMessage('ses_owner', t(1, 30), { input: 100, output: 10, cacheRead: 1000 })
    fx.insertMessage('ses_devhandoff', t(1, 15), { input: 200, output: 20 })
    fx.insertMessage('ses_devhandoff', t(2, 0), { input: 30, output: 3 })
    fx.insertMessage('ses_valhandoff', t(1, 45), { input: 40, output: 4 })
    fx.insertMessage('ses_worker47', t(1, 10, 29), { input: 999, output: 999 })
    fx.insertMessage('ses_worker47', t(1, 11), { input: 50, output: 5 })
    fx.insertMessage('ses_valworker', t(1, 41), { input: 60, output: 6 })
    fx.insertMessage('ses_other', t(0, 10), { input: 700, output: 70 })
    fx.insertMessage('ses_other_worker', t(0, 31), { input: 800, output: 80 })

    const usage = await readLocalUsage(fx.options(closed + 60_000))
    const item = usage.itemsByKey['bot-lead#115']
    assert.ok(item)
    assert.deepEqual(item?.dispatchIds, ['ctx_47c6d9e7bae6', 'ctx_valworker'])
    assert.equal(item?.principal?.chatId, OWNER_CHAT)
    assert.deepEqual(item?.principal?.tokens, {
      input: 100,
      output: 10,
      reasoning: 0,
      cacheRead: 1000,
      cacheWrite: 0
    })

    const devDispatch = usage.dispatches['ctx_47c6d9e7bae6']
    assert.equal(devDispatch?.model, 'opencode-go/deepseek-v4.1-flash')
    assert.equal(devDispatch?.effort, 'high')
    assert.equal(devDispatch?.dockState, 'succeeded')
    assert.equal(devDispatch?.presence, 'working')
    assert.equal(devDispatch?.taskTitle, 'Telemetria no cockpit')
    assert.deepEqual(devDispatch?.tokens, {
      input: 50,
      output: 5,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(devDispatch?.tokensPartial, undefined)

    const delegated = item?.delegatedSessions ?? []
    assert.deepEqual(
      delegated.map((session) => [session.sessionId, session.depth, session.messageId]),
      [
        [DEV_CHAT, 1, 'msg_handoff_1'],
        [VAL_CHAT, 2, 'msg_sub']
      ]
    )
    assert.equal(delegated[0]?.model, 'opencode-go/deepseek-v4.1-flash')
    assert.equal(delegated[0]?.effort, 'high')
    assert.equal(delegated[0]?.modelLabel, 'OpenCode Go → deepseek-v4.1-flash')
    assert.equal(delegated[0]?.subject, 'Implementar telemetria')
    assert.equal(delegated[0]?.chatId, DEV_CHAT)
    assert.equal(delegated[0]?.handoffMessageId, 'msg_handoff_1')
    assert.deepEqual(delegated[0]?.tokens, {
      input: 230,
      output: 23,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(delegated[0]?.rounds?.total, 2)
    assert.deepEqual(
      delegated[0]?.rounds?.rounds.map((round) => round.context),
      [200, 30]
    )
    assert.equal(delegated[0]?.rounds?.medianContext, 115)
    assert.equal(delegated[0]?.rounds?.peakContext, 200)
    assert.equal(delegated[0]?.rounds?.lastContext, 30)
    assert.deepEqual(delegated[0]?.workerDispatchIds, ['ctx_47c6d9e7bae6'])
    assert.equal(delegated[1]?.effort, 'max')
    assert.deepEqual(delegated[1]?.tokens, {
      input: 40,
      output: 4,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(delegated[1]?.rounds?.total, 1)
    assert.equal(delegated[1]?.rounds?.lastContext, 40)
    assert.deepEqual(delegated[1]?.workerDispatchIds, ['ctx_valworker'])

    // O filtro de chats dos cards (ex.: chatIds: [] no histórico de finalizados) não
    // suprime as rodadas do chat principal nem as das sessões de handoff do item.
    const filteredUsage = await readLocalUsage({
      ...fx.options(closed + 60_000),
      chatIds: []
    })
    const filteredItem = filteredUsage.itemsByKey['bot-lead#115']
    assert.equal(filteredItem?.principal?.rounds?.total, 1)
    assert.equal(filteredItem?.delegatedSessions?.[0]?.rounds?.total, 2)
    assert.equal(filteredItem?.delegatedSessions?.[1]?.rounds?.total, 1)
    assert.equal(delegated.some((session) => session.sessionId === OTHER_CHAT), false)

    // Total = dono (100/10/1000) + handoffs (230/23 + 40/4) + workers (50/5 + 60/6).
    assert.deepEqual(item?.tokens, {
      input: 480,
      output: 48,
      reasoning: 0,
      cacheRead: 1000,
      cacheWrite: 0
    })
    assert.equal(item?.tokensPartial, undefined)
    // Dispatch não vinculado ao item não é somado nem tocado.
    assert.equal(item?.dispatchIds?.includes('ctx_outro'), false)
    assert.equal(usage.dispatches['ctx_outro']?.tokens?.input, 800)
  } finally {
    fx.cleanup()
  }
})

test('Item 176: 2º salto (Validador/Auditor) entra em delegatedSessions na janela do item mesmo sem msg explícita', async () => {
  const fx = createFixture()
  try {
    const OWNER_CHAT = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
    const DEV_CHAT = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
    const VAL_CHAT = 'db9aaa6a-8663-493c-aff2-57756c777f8e'
    const OTHER_CHAT = '11111111-2222-4333-8444-555555555555'
    const DEV_SESSION = 'ffdcea99-8775-43b3-819e-64626c4749dc'
    const VAL_SESSION = '99999999-8888-4777-8666-555555555555'
    const OTHER_SESSION = '00000000-1111-4222-8333-444444444444'
    const created = t(1, 0)
    const closed = t(3, 0)
    fx.insertItem({
      uid: 'item-176',
      number: 176,
      ownerBotId: 'bot-lead',
      chatId: OWNER_CHAT,
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertItemEvent('item-176', 'commented', {
      text: 'Orca-Dev (msg_root) iniciou a entrega.'
    })
    fx.insertMessageRecord({
      id: 'msg_root',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${DEV_CHAT}`,
      subject: 'Implementar item 176',
      createdAt: '2026-12-18 01:10:00'
    })
    fx.insertMessageRecord({
      id: 'msg_val',
      fromHandle: `orca_session_id:${DEV_CHAT}`,
      toHandle: `orca_session_id:${VAL_CHAT}`,
      subject: 'Validar entrega R1',
      type: 'question',
      createdAt: '2026-12-18 01:40:00'
    })
    fx.insertMessageRecord({
      id: 'msg_old',
      fromHandle: `orca_session_id:${DEV_CHAT}`,
      toHandle: `orca_session_id:${OTHER_CHAT}`,
      subject: 'Handoff de outro item antigo',
      type: 'handoff',
      createdAt: '2026-12-18 00:10:00'
    })
    fx.insertDelegation(OWNER_CHAT, DEV_CHAT, 'msg_root', t(1, 10))
    fx.insertDelegation(DEV_CHAT, OTHER_CHAT, 'msg_old', t(0, 30))
    fx.insertContext({
      id: 'ctx_176_dev',
      assignee: DEV_SESSION,
      creator: DEV_CHAT,
      dispatchedAt: '2026-12-18 01:10:30',
      completedAt: '2026-12-18T01:30:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_176_val',
      assignee: VAL_SESSION,
      creator: VAL_CHAT,
      dispatchedAt: '2026-12-18 01:40:30',
      completedAt: '2026-12-18T01:50:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_176_old',
      assignee: OTHER_SESSION,
      creator: OTHER_CHAT,
      dispatchedAt: '2026-12-18 00:30:00',
      completedAt: '2026-12-18T00:40:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })

    const usage = await readLocalUsage(fx.options(closed + 60_000))
    const item = usage.itemsByKey['bot-lead#176']
    assert.ok(item)
    assert.deepEqual(
      (item?.delegatedSessions ?? []).map((session) => [
        session.sessionId,
        session.depth,
        session.messageId,
        session.sourceSessionId,
        session.parentSessionId,
        session.createdAtMs,
        session.workerDispatchIds
      ]),
      [
        [DEV_CHAT, 1, 'msg_root', OWNER_CHAT, OWNER_CHAT, t(1, 10), ['ctx_176_dev']],
        [VAL_CHAT, 2, 'msg_val', DEV_CHAT, DEV_CHAT, t(1, 40), ['ctx_176_val']]
      ]
    )
    assert.equal(
      (item?.delegatedSessions ?? []).some((session) => session.sessionId === OTHER_CHAT),
      false,
      'handoff fora da janela do item não pode entrar'
    )
    assert.equal(item?.dispatchIds?.includes('ctx_176_old'), false)
  } finally {
    fx.cleanup()
  }
})

test('leitura local degrada sem quebrar quando tabelas de delegação não existem', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const closed = t(2, 0)
    fx.insertItem({
      uid: 'item-old',
      number: 12,
      ownerBotId: 'bot-a',
      chatId: 'chat-main',
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertContext({
      id: 'ctx_w1',
      assignee: 'sess-worker',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:20:00.000Z',
      status: 'completed',
      originRef: 'bot-item:item-old',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord('sess-worker', ['ses_worker'])
    fx.insertDomainRecord('chat-main', ['ses_main'])
    fx.insertMessage('ses_worker', t(1, 15), { input: 10, output: 1 })
    fx.dropDelegationTables()
    const usage = await readLocalUsage(fx.options(closed + 60_000))
    assert.deepEqual(usage.itemsByUid['item-old']?.dispatchIds, ['ctx_w1'])
    assert.equal(usage.itemsByUid['item-old']?.tokens?.input, 10)
  } finally {
    fx.cleanup()
  }
})

test('Item 178: item aberto waiting com handoff ativo para Orca-Dev mantém principal no dono, cadeia real, custo e live', async () => {
  const fx = createFixture()
  try {
    const OWNER_CHAT = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
    const DEV_CHAT = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
    const DEV_SESSION = 'ffdcea99-8775-43b3-819e-64626c4749dc'
    const created = t(1, 0)
    const now = t(3, 0)
    fx.insertItem({
      uid: 'item-178-open',
      number: 178,
      ownerBotId: 'bot-team-lead',
      chatId: OWNER_CHAT,
      status: 'waiting',
      createdAt: created,
      closedAt: null
    })
    fx.insertItemEvent('item-178-open', 'commented', {
      text: 'Handoff ativo para Orca-Dev (msg_handoff_open).'
    })
    fx.insertItemLink('item-178-open', 'dispatch', 'ctx_devwork')
    fx.insertMessageRecord({
      id: 'msg_handoff_open',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${DEV_CHAT}`,
      subject: 'Implementar item 178',
      createdAt: '2026-12-18 01:02:00'
    })
    fx.insertDelegation(OWNER_CHAT, DEV_CHAT, 'msg_handoff_open', t(1, 2))
    // Worker direto ligado ao item cujo criador é o bot delegado (não o dono).
    fx.insertContext({
      id: 'ctx_devwork',
      assignee: DEV_SESSION,
      creator: DEV_CHAT,
      dispatchedAt: '2026-12-18 01:03:00',
      completedAt: null,
      status: 'dispatched',
      workerState: 'ready'
    })
    fx.insertDomainRecord(OWNER_CHAT, ['ses_owner'])
    fx.insertDomainRecord(DEV_CHAT, ['ses_devhandoff'], {
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' }
    })
    fx.insertDomainRecord(DEV_SESSION, ['ses_worker178'])
    fx.insertMessage('ses_owner', t(1, 30), { input: 100, output: 10, cost: 0.1 })
    fx.insertMessage('ses_devhandoff', t(1, 10), { input: 200, output: 20, cost: 0.2 })
    fx.insertMessage('ses_devhandoff', t(2, 0), { input: 30, output: 3 })
    fx.insertMessage('ses_worker178', t(1, 5), { input: 50, output: 5, cost: 0.04 })

    const usage = await readLocalUsage(fx.options(now))
    const item = usage.itemsByKey['bot-team-lead#178']
    assert.ok(item)
    const delegated = item?.delegatedSessions ?? []
    assert.deepEqual(
      delegated.map((session) => [session.sessionId, session.depth]),
      [[DEV_CHAT, 1]]
    )
    // O chat do bot delegado nunca vira principal do dono, mesmo sendo mais recente.
    assert.equal(item?.principal?.chatId, OWNER_CHAT)
    assert.deepEqual(item?.principal?.tokens, {
      input: 100,
      output: 10,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0.1
    })
    // Custo real agregado: dono 0,10 + handoff 0,20 + worker 0,04.
    assert.equal(item?.tokens?.cost, 0.34)
    assert.equal(formatCostUsdApprox(item?.tokens?.cost), '~$0,34')
    assert.equal(item?.tokensPartial, undefined)
    assert.equal(itemTelemetryState(item), 'live')

    const participants = resolveItemParticipants(
      {
        ownerBotId: 'bot-team-lead',
        ownerBotName: 'Team Lead',
        chatId: OWNER_CHAT,
        usage: item
      },
      [
        { id: 'bot-team-lead', name: 'Team Lead', folder: 'team-lead' },
        { id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev' }
      ],
      { [DEV_CHAT]: { botId: 'bot-dev', botName: 'Orca-Dev' } }
    )
    assert.deepEqual(
      participants.map((participant) => [participant.botId, participant.botName]),
      [
        ['bot-team-lead', 'Team Lead'],
        ['bot-dev', 'Orca-Dev']
      ]
    )
    assert.equal(participants[0]?.chatId, OWNER_CHAT)
    assert.equal(participants[1]?.sessionId, DEV_CHAT)
  } finally {
    fx.cleanup()
  }
})

test('Item 178: item aberto com 2º salto mantém cadeia ordenada e principal no dono', async () => {
  const fx = createFixture()
  try {
    const OWNER_CHAT = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
    const DEV_CHAT = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
    const VAL_CHAT = 'db9aaa6a-8663-493c-aff2-57756c777f8e'
    const created = t(1, 0)
    const now = t(3, 0)
    fx.insertItem({
      uid: 'item-178-hop2',
      number: 179,
      ownerBotId: 'bot-team-lead',
      chatId: OWNER_CHAT,
      status: 'in-progress',
      createdAt: created,
      closedAt: null
    })
    fx.insertItemEvent('item-178-hop2', 'commented', {
      text: 'Orca-Dev (msg_root_open) iniciou; Validador em msg_val_open.'
    })
    fx.insertMessageRecord({
      id: 'msg_root_open',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${DEV_CHAT}`,
      subject: 'Implementar',
      createdAt: '2026-12-18 01:02:00'
    })
    fx.insertMessageRecord({
      id: 'msg_val_open',
      fromHandle: `orca_session_id:${DEV_CHAT}`,
      toHandle: `orca_session_id:${VAL_CHAT}`,
      subject: 'Validar R1',
      type: 'handoff',
      createdAt: '2026-12-18 01:40:00'
    })
    fx.insertDelegation(OWNER_CHAT, DEV_CHAT, 'msg_root_open', t(1, 2))
    fx.insertDomainRecord(OWNER_CHAT, ['ses_owner'])
    fx.insertDomainRecord(DEV_CHAT, ['ses_dev'])
    fx.insertMessage('ses_owner', t(1, 10), { input: 10, output: 1 })
    fx.insertMessage('ses_dev', t(1, 20), { input: 20, output: 2 })

    const usage = await readLocalUsage(fx.options(now))
    const item = usage.itemsByKey['bot-team-lead#179']
    assert.ok(item)
    assert.deepEqual(
      (item?.delegatedSessions ?? []).map((session) => [session.sessionId, session.depth]),
      [
        [DEV_CHAT, 1],
        [VAL_CHAT, 2]
      ]
    )
    assert.equal(item?.principal?.chatId, OWNER_CHAT)
    assert.equal(item?.executionStartedAtMs, t(1, 2))

    const participants = resolveItemParticipants(
      {
        ownerBotId: 'bot-team-lead',
        ownerBotName: 'Team Lead',
        chatId: OWNER_CHAT,
        usage: item
      },
      [
        { id: 'bot-team-lead', name: 'Team Lead', folder: 'team-lead' },
        { id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev' },
        { id: 'bot-validador', name: 'Validador Entregas', folder: 'validador-entregas' }
      ],
      {
        [DEV_CHAT]: { botId: 'bot-dev', botName: 'Orca-Dev' },
        [VAL_CHAT]: { botId: 'bot-validador', botName: 'Validador Entregas' }
      }
    )
    assert.deepEqual(
      participants.map((participant) => participant.botName),
      ['Team Lead', 'Orca-Dev', 'Validador Entregas']
    )
  } finally {
    fx.cleanup()
  }
})

test('Item 178: fila irrelevante zera queueWaitMs e executionStartedAtMs nunca antecede createdAtMs', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const now = t(3, 0)
    fx.insertItem({
      uid: 'item-180-a',
      number: 180,
      ownerBotId: 'bot-lead',
      chatId: 'chat-180-a',
      status: 'in-progress',
      createdAt: created,
      closedAt: null
    })
    fx.insertContext({
      id: 'ctx_180a',
      assignee: 'sess-180a',
      creator: 'chat-180-a',
      dispatchedAt: '2026-12-18 01:00:10',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-180-a'
    })
    fx.insertItem({
      uid: 'item-180-b',
      number: 181,
      ownerBotId: 'bot-lead',
      chatId: 'chat-180-b',
      status: 'waiting',
      createdAt: created,
      closedAt: null
    })
    fx.insertContext({
      id: 'ctx_180b',
      assignee: 'sess-180b',
      creator: 'chat-180-b',
      dispatchedAt: '2026-12-18 01:02:00',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-180-b'
    })
    fx.insertItem({
      uid: 'item-180-c',
      number: 182,
      ownerBotId: 'bot-lead',
      chatId: 'chat-180-c',
      status: 'waiting',
      createdAt: created,
      closedAt: null
    })
    fx.insertItemEvent('item-180-c', 'commented', {
      text: 'Handoff anterior registrado em msg_before_created.'
    })
    fx.insertMessageRecord({
      id: 'msg_before_created',
      fromHandle: 'orca_session_id:11111111-1111-4111-8111-111111111111',
      toHandle: 'orca_session_id:22222222-2222-4222-8222-222222222222',
      subject: 'Handoff anterior',
      createdAt: '2026-12-18 00:59:00'
    })

    const usage = await readLocalUsage(fx.options(now))
    const a = usage.itemsByKey['bot-lead#180']
    assert.equal(a?.executionStartedAtMs, t(1, 0, 10))
    assert.equal(itemQueueWaitMs(a), 0)
    assert.equal(itemQueueWaitMs(a, 0), 10_000)
    assert.equal(itemExecutionElapsedMs(a, now), now - t(1, 0, 10))

    const b = usage.itemsByKey['bot-lead#181']
    assert.equal(b?.executionStartedAtMs, t(1, 2))
    assert.equal(itemQueueWaitMs(b), 120_000)
    assert.equal(itemQueueWaitMs(b, 0), 120_000)

    const c = usage.itemsByKey['bot-lead#182']
    assert.equal(itemExecutionStartedAtMs(c), created)
    assert.equal(itemQueueWaitMs(c, 0), 0)
  } finally {
    fx.cleanup()
  }
})

test('Item 178: participante esperado sem telemetria mantém partial real', async () => {
  const fx = createFixture()
  try {
    const OWNER_CHAT = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
    const DEV_CHAT = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
    fx.insertItem({
      uid: 'item-178-partial',
      number: 183,
      ownerBotId: 'bot-team-lead',
      chatId: OWNER_CHAT,
      status: 'waiting',
      createdAt: t(1, 0),
      closedAt: null
    })
    fx.insertItemEvent('item-178-partial', 'commented', {
      text: 'Aguardando Orca-Dev (msg_handoff_partial).'
    })
    fx.insertMessageRecord({
      id: 'msg_handoff_partial',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${DEV_CHAT}`,
      subject: 'Delegar',
      createdAt: '2026-12-18 01:02:00'
    })
    fx.insertDelegation(OWNER_CHAT, DEV_CHAT, 'msg_handoff_partial', t(1, 2))
    fx.insertDomainRecord(OWNER_CHAT, ['ses_owner'])
    fx.insertMessage('ses_owner', t(1, 10), { input: 10, output: 1 })

    const usage = await readLocalUsage(fx.options(t(3, 0)))
    const item = usage.itemsByKey['bot-team-lead#183']
    assert.ok(item)
    assert.equal((item?.delegatedSessions ?? []).length, 1)
    assert.equal(item?.tokensPartial, true)
    assert.equal(itemTelemetryState(item), 'partial')
  } finally {
    fx.cleanup()
  }
})

test('resolveLocalUsagePaths respeita override de diretórios e arquivos', () => {
  const paths = resolveLocalUsagePaths({
    homedir: '/home/teste',
    platform: 'linux',
    env: {},
    orcaDataDir: '/tmp/orca-data',
    opencodeDbPath: '/tmp/opencode/opencode.db'
  })
  assert.equal(paths.orchestrationDb, path.join('/tmp/orca-data', 'orchestration.db'))
  assert.equal(paths.botItemsDb, path.join('/tmp/orca-data', 'bot-items.sqlite'))
  assert.equal(paths.agentSessionDomainDb, path.join('/tmp/orca-data', 'agent-session-domain.db'))
  assert.equal(paths.opencodeDb, '/tmp/opencode/opencode.db')
})

test('cache incremental OpenCode: watermark por sessao e getCachedOpenCodeMessageId por roundIndex', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const now = t(4, 0)
    fx.insertDomainRecord('chat-cache-168', ['ses_cache_168'])
    fx.insertSessionTotals('ses_cache_168', { input: 35, output: 9 })
    fx.insertMessage(
      'ses_cache_168',
      t(0, 59),
      { input: 99, output: 99 },
      { role: 'user', total: 198 }
    )
    fx.insertMessage('ses_cache_168', t(1, 0), { input: 10, output: 2 })
    fx.insertMessage('ses_cache_168', t(1, 2), { input: 20, output: 4 })

    const first = await readLocalUsage(fx.options(now))
    assert.equal(first.chatRounds['chat-cache-168']?.total, 2)
    assert.equal(getCachedOpenCodeMessageId('ses_cache_168', 0), 'msg_2')
    assert.equal(getCachedOpenCodeMessageId('ses_cache_168', 1), 'msg_3')
    assert.equal(getCachedOpenCodeMessageId('ses_cache_168', 2), undefined)
    assert.equal(getCachedOpenCodeMessageId('ses_cache_168', -1), undefined)

    const unchanged = await readLocalUsage(fx.options(now))
    assert.deepEqual(
      unchanged.chatRounds['chat-cache-168']?.rounds,
      first.chatRounds['chat-cache-168']?.rounds
    )

    fx.insertMessage('ses_cache_168', t(1, 4), { input: 5, output: 3 })
    const grown = await readLocalUsage(fx.options(now))
    assert.equal(grown.chatRounds['chat-cache-168']?.total, 3)
    assert.equal(getCachedOpenCodeMessageId('ses_cache_168', 2), 'msg_4')
    assert.equal(grown.chatRounds['chat-cache-168']?.lastContext, 5)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('Item 181 isolamento: dispatches antigos/estranhos do mesmo Home Chat não entram em dispatchIds nem tokens do #180', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const home = '11111111-1111-4111-8111-111111111111'
    const dev = '22222222-2222-4222-8222-222222222222'
    const worker179 = '33333333-3333-4333-8333-333333333333'
    const worker180 = '44444444-4444-4444-8444-444444444444'
    const now = t(15, 0)
    fx.insertItem({
      uid: 'item-179',
      number: 179,
      ownerBotId: 'bot-a',
      chatId: home,
      status: 'done',
      createdAt: t(10, 0),
      closedAt: t(12, 0)
    })
    fx.insertItem({
      uid: 'item-180',
      number: 180,
      ownerBotId: 'bot-a',
      chatId: home,
      status: 'working',
      createdAt: t(13, 0),
      closedAt: null
    })
    fx.insertItemLink('item-179', 'file', 'file:msg_179')
    fx.insertItemLink('item-180', 'file', 'file:msg_180')
    fx.insertMessageRecord({
      id: 'msg_179',
      fromHandle: `orca_session_id:${home}`,
      toHandle: `orca_session_id:${dev}`,
      type: 'handoff',
      subject: 'Delegar Item #179',
      createdAt: '2026-12-18 10:30:00'
    })
    fx.insertMessageRecord({
      id: 'msg_180',
      fromHandle: `orca_session_id:${home}`,
      toHandle: `orca_session_id:${dev}`,
      type: 'handoff',
      subject: 'Delegar Item #180',
      createdAt: '2026-12-18 13:05:00'
    })
    fx.insertDelegation(home, dev, 'msg_179', t(10, 30))
    fx.insertDelegation(home, dev, 'msg_180', t(13, 5))
    fx.insertTask('task-179a', 'Item 179 Onda 1A')
    fx.insertTask('task-179b', 'Frente B antiga')
    fx.insertTask('task-179c', 'Item 179 Micro-fix')
    fx.insertTask('task-180a', 'Item 180 Frente A')
    fx.insertContext({
      id: 'ctx_179a',
      taskId: 'task-179a',
      assignee: worker179,
      creator: dev,
      dispatchedAt: '2026-12-18 10:35:00',
      completedAt: '2026-12-18 10:50:00',
      status: 'completed',
      originRef: 'bot-item:item-179',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_179b',
      taskId: 'task-179b',
      assignee: worker179,
      creator: dev,
      dispatchedAt: '2026-12-18 11:00:00',
      completedAt: '2026-12-18 11:20:00',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_179c',
      taskId: 'task-179c',
      assignee: worker179,
      creator: dev,
      dispatchedAt: '2026-12-18 13:15:00',
      completedAt: '2026-12-18 13:25:00',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_180a',
      taskId: 'task-180a',
      assignee: worker180,
      creator: dev,
      dispatchedAt: '2026-12-18 13:10:00',
      completedAt: '2026-12-18 13:30:00',
      status: 'completed',
      originRef: 'bot-item:item-180',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord(home, ['ses_home'])
    fx.insertDomainRecord(dev, ['ses_dev'])
    fx.insertDomainRecord(worker179, ['ses_worker_179'])
    fx.insertDomainRecord(worker180, ['ses_worker_180'])
    fx.insertMessage('ses_worker_179', t(10, 40), { input: 1_000, output: 100 })
    fx.insertMessage('ses_worker_179', t(11, 5), { input: 2_000, output: 200 })
    fx.insertMessage('ses_worker_179', t(13, 16), { input: 3_000, output: 300 })
    fx.insertMessage('ses_worker_180', t(13, 12), { input: 50, output: 5 })

    const usage = await readLocalUsage(fx.options(now))
    const item180 = usage.itemsByUid['item-180']
    assert.ok(item180)
    assert.deepEqual(item180?.dispatchIds, ['ctx_180a'])
    assert.deepEqual(item180?.tokens, {
      input: 50,
      output: 5,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(item180?.dispatchIds?.includes('ctx_179a'), false)
    assert.equal(item180?.dispatchIds?.includes('ctx_179b'), false)
    assert.equal(item180?.dispatchIds?.includes('ctx_179c'), false)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('Item 189 Home: homeChatIds exclui a Home da soma e marca sharedHomeExcluded sem tokensPartial falso', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const HOME = 'aaaaaaaa-1111-4111-8111-111111111111'
    const WORKER1 = 'bbbbbbbb-2222-4222-8222-222222222222'
    const WORKER2 = 'cccccccc-3333-4333-8333-333333333333'
    const created = t(1, 0)
    const now = t(2, 30)
    fx.insertItem({
      uid: 'item-189-home-opt',
      number: 201,
      ownerBotId: 'bot-lead',
      chatId: HOME,
      status: 'working',
      createdAt: created,
      closedAt: null
    })
    fx.insertContext({
      id: 'ctx_189_home_w1',
      assignee: WORKER1,
      creator: HOME,
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:30:00.000Z',
      originRef: 'bot-item:item-189-home-opt',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_189_home_w2',
      assignee: WORKER2,
      creator: HOME,
      dispatchedAt: '2026-12-18 01:40:00',
      completedAt: '2026-12-18T02:00:00.000Z',
      originRef: 'bot-item:item-189-home-opt',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord(HOME, ['ses_home_201'])
    fx.insertDomainRecord(WORKER1, ['ses_201_w1'])
    fx.insertDomainRecord(WORKER2, ['ses_201_w2'])
    fx.insertMessage('ses_home_201', t(1, 20), { input: 5000, output: 500 })
    fx.insertMessage('ses_home_201', t(2, 10), { input: 6000, output: 600 })
    fx.insertMessage('ses_201_w1', t(1, 15), { input: 100, output: 10 })
    fx.insertMessage('ses_201_w2', t(1, 50), { input: 60, output: 6 })

    const usage = await readLocalUsage({ ...fx.options(now), homeChatIds: [HOME] })
    const item = usage.itemsByKey['bot-lead#201']
    assert.ok(item)
    assert.deepEqual(item?.tokens, {
      input: 160,
      output: 16,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(item?.tokensPartial, undefined)
    assert.equal(item?.principal?.chatId, HOME)
    assert.equal(item?.principal?.excludedSharedHome, true)
    assert.equal(item?.principal?.tokens, undefined)
    assert.equal(item?.principal?.rounds, undefined)
    assert.equal(item?.costBreakdown?.sharedHomeExcluded, true)
    assert.equal(item?.costBreakdown?.excludedHomeCount, 1)

    const enriched = buildItemUsage(item!, usage)
    assert.equal(enriched.principal?.excludedSharedHome, true)
    assert.deepEqual(enriched.costBreakdown, item?.costBreakdown)
    assert.notEqual(enriched.costBreakdown, item?.costBreakdown)
    assert.notEqual(enriched.costBreakdown?.opencode, item?.costBreakdown?.opencode)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})
