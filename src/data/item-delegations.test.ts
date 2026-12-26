// Testes da cadeia determinística item -> msg_<id> -> handoff -> dispatch_contexts.
import { assert, test } from 'orca/testing'
import type { DispatchUsage } from '../types'
import {
  MAX_DELEGATION_DEPTH,
  buildDelegatedDispatchLink,
  contextReferencesOtherItem,
  createItemDelegationResolver,
  extractDelegationRefs,
  mergeDispatchLinksWithUsage,
  mergeLinkedDispatchIds,
  messageReferencesItem,
  modelLabelForModelSource,
  parseModelWithEffort,
  referencedItemNumbers,
  resolveDispatchLifecycleState,
  resolveItemDelegation,
  textReferencesOtherItem,
  type DelegationContextRef,
  type DelegationEdgeRef,
  type DelegationMessageRef
} from './item-delegations'

const OWNER = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
const DEV = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
const VALIDATOR = 'db9aaa6a-8663-493c-aff2-57756c777f8e'
const OTHER = '11111111-2222-4333-8444-555555555555'
const CYCLE_B = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const CYCLE_C = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'

const context = (
  id: string,
  creator: string | undefined,
  overrides: Partial<DelegationContextRef> = {}
): DelegationContextRef => ({
  id,
  ...(creator ? { creatorSessionId: creator } : {}),
  status: 'completed',
  dispatchedAtMs: 1_797_801_000_000,
  ...overrides
})

const handoffMessage = (
  id: string,
  from: string,
  to: string,
  overrides: Partial<DelegationMessageRef> = {}
): DelegationMessageRef => ({
  id,
  fromHandle: `orca_session_id:${from}`,
  toHandle: `orca_session_id:${to}`,
  type: 'handoff',
  subject: `Handoff ${id}`,
  createdAtMs: 1_797_801_280_000,
  ...overrides
})

test('extractDelegationRefs extrai msg_, ctx_ e dispatch: de links/eventos/nota wait', () => {
  const refs = extractDelegationRefs(
    'Handoff (msg_410e431e9717) e item (msg_4fc1fab06221); worker ctx_47c6d9e7bae6; dispatch:ctx_41e25f6b7b73.'
  )
  assert.deepEqual(refs.messageIds, ['msg_410e431e9717', 'msg_4fc1fab06221'])
  assert.deepEqual(refs.dispatchIds, ['ctx_47c6d9e7bae6', 'ctx_41e25f6b7b73'])
  assert.deepEqual(extractDelegationRefs('sem refs aqui').messageIds, [])
  assert.deepEqual(extractDelegationRefs(null).dispatchIds, [])
  const fromLink = extractDelegationRefs('file:file:msg_07369e2601c9')
  assert.deepEqual(fromLink.messageIds, ['msg_07369e2601c9'])
})

test('item #115 real: msg_410e431e9717 resolve handoff Orca-Dev e worker ctx_47c6d9e7bae6', () => {
  const contexts = [
    context('ctx_47c6d9e7bae6', DEV, {
      taskId: 'task_7943fe0e44f2',
      status: 'completed',
      dispatchedAtMs: 1_797_801_354_000,
      completedAtMs: 1_797_802_499_000
    }),
    context('ctx_unrelated', OTHER, { dispatchedAtMs: 1_797_800_000_000 })
  ]
  const messages = [
    handoffMessage('msg_410e431e9717', OWNER, DEV, {
      subject: 'Telemetria local do Antigravity no Team Flow Cockpit'
    }),
    handoffMessage('msg_unrelated', OWNER, OTHER, {
      createdAtMs: 1_797_799_000_000
    })
  ]
  // worker_dock_delegations guarda o último message_id do par (mais novo); o msg explícito
  // do item é mais antigo e precisa cair no fallback de `messages`.
  const delegations: DelegationEdgeRef[] = [
    {
      source: OWNER,
      target: DEV,
      messageId: 'msg_ddb2ede6eff4',
      lastAtMs: 1_797_803_218_991
    },
    {
      source: OWNER,
      target: OTHER,
      messageId: 'msg_unrelated',
      lastAtMs: 1_797_799_000_000
    }
  ]
  const resolved = resolveItemDelegation({
    contexts,
    delegations,
    messages,
    eventTexts: [
      'Orca-Dev (msg_410e431e9717) para implementar; replies acordam.',
      'msg_410e431e9717 repetido não pode duplicar.'
    ],
    rootSessions: [OWNER]
  })
  assert.deepEqual(resolved.explicitMessageIds, ['msg_410e431e9717'])
  assert.deepEqual(resolved.delegatedSessions, [
    {
      sessionId: DEV,
      messageId: 'msg_410e431e9717',
      sourceSessionId: OWNER,
      subject: 'Telemetria local do Antigravity no Team Flow Cockpit',
      createdAtMs: 1_797_801_280_000,
      depth: 1,
      workerDispatchIds: ['ctx_47c6d9e7bae6']
    }
  ])
  assert.deepEqual(resolved.delegatedDispatchIds, ['ctx_47c6d9e7bae6'])
  assert.deepEqual(resolved.explicitDispatchIds, [])

  // Sem referência explícita no item, nada é inferido (nem por tempo nem pelo Home).
  const empty = resolveItemDelegation({
    contexts,
    delegations,
    messages,
    linkRefs: [],
    eventTexts: [],
    waitNote: '',
    rootSessions: [OWNER]
  })
  assert.deepEqual(empty.delegatedSessions, [])
  assert.deepEqual(empty.delegatedDispatchIds, [])
})

test('cadeia multi-nível segue sub-handoffs por msg explícito, protege ciclo e respeita profundidade', () => {
  const contexts = [
    context('ctx_a', DEV, { dispatchedAtMs: 1_797_801_000_000 }),
    context('ctx_b', VALIDATOR, { dispatchedAtMs: 1_797_802_000_000 }),
    context('ctx_c', CYCLE_C, { dispatchedAtMs: 1_797_803_000_000 }),
    context('ctx_for_msg', OTHER, { forMessageId: 'msg_for_ctx' })
  ]
  const messages = [
    handoffMessage('msg_1', OWNER, DEV, { createdAtMs: 1_797_800_900_000 }),
    handoffMessage('msg_2', DEV, VALIDATOR, { createdAtMs: 1_797_801_900_000 }),
    handoffMessage('msg_3', VALIDATOR, DEV, { createdAtMs: 1_797_802_900_000 }),
    handoffMessage('msg_4', VALIDATOR, CYCLE_B, { createdAtMs: 1_797_802_950_000 }),
    handoffMessage('msg_5', CYCLE_B, CYCLE_C, { createdAtMs: 1_797_802_990_000 })
  ]
  const events = [
    'handoff nivel 1 msg_1; sub-handoff nivel 2 msg_2; ciclo msg_3; nivel 3 msg_4; nivel 4 msg_5; msg_for_ctx; ctx explícito ctx_for_msg e dispatch:ctx_a'
  ]
  const resolved = resolveItemDelegation({
    contexts,
    delegations: [],
    messages,
    eventTexts: events,
    rootSessions: [OWNER]
  })
  assert.deepEqual(
    resolved.delegatedSessions.map((session) => [session.sessionId, session.depth]),
    [
      [DEV, 1],
      [VALIDATOR, 2],
      [CYCLE_B, 3]
    ]
  )
  const bySession = new Map(resolved.delegatedSessions.map((session) => [session.sessionId, session]))
  assert.deepEqual(bySession.get(DEV)?.workerDispatchIds, ['ctx_a'])
  assert.deepEqual(bySession.get(VALIDATOR)?.workerDispatchIds, ['ctx_b'])
  // Ciclo VALIDADOR -> DEV não duplica a sessão nem o worker.
  assert.equal(resolved.delegatedSessions.filter((s) => s.sessionId === DEV).length, 1)
  // Profundidade > 3 é cortada com segurança (CYCLE_C e seu worker ficam de fora).
  assert.equal(resolved.delegatedSessions.some((s) => s.sessionId === CYCLE_C), false)
  assert.equal(resolved.delegatedDispatchIds.includes('ctx_c'), false)
  // Contexto ligado por `for_message_id` e ctx citado no evento entram sem duplicar.
  assert.equal(resolved.delegatedDispatchIds.includes('ctx_for_msg'), true)
  assert.equal(resolved.explicitDispatchIds.includes('ctx_for_msg'), true)
  assert.equal(resolved.explicitDispatchIds.includes('ctx_a'), true)
  assert.equal(resolved.delegatedDispatchIds.includes('ctx_a'), true)

  const limited = createItemDelegationResolver({
    contexts,
    delegations: [],
    messages,
    maxDepth: 2
  })({ eventTexts: events, rootSessions: [OWNER] })
  assert.deepEqual(
    limited.delegatedSessions.map((session) => [session.sessionId, session.depth]),
    [
      [DEV, 1],
      [VALIDATOR, 2]
    ]
  )
  assert.deepEqual(limited.delegatedDispatchIds.sort(), ['ctx_a', 'ctx_b', 'ctx_for_msg'].sort())
  assert.equal(limited.delegatedDispatchIds.includes('ctx_c'), false)
  assert.equal(MAX_DELEGATION_DEPTH, 3)
})

test('2º salto: BFS descobre Validador/Auditor a partir da sessão delegada na janela do item', () => {
  const AUDITOR = 'cccccccc-dddd-4eee-8fff-000000000001'
  const OUT_OF_WINDOW = 'dddddddd-eeee-4fff-8aaa-000000000002'
  const contexts = [
    context('ctx_dev', DEV, { dispatchedAtMs: 1_000 }),
    context('ctx_val', VALIDATOR, { dispatchedAtMs: 2_100 }),
    context('ctx_aud', AUDITOR, { dispatchedAtMs: 3_100 }),
    context('ctx_late', OUT_OF_WINDOW, { dispatchedAtMs: 9_100 })
  ]
  const messages = [
    handoffMessage('msg_root', OWNER, DEV, { createdAtMs: 1_000, subject: 'Delegar item' }),
    handoffMessage('msg_val', DEV, VALIDATOR, { createdAtMs: 2_000, subject: 'Validar R1' }),
    handoffMessage('msg_aud', DEV, AUDITOR, { createdAtMs: 3_000, subject: 'Auditar R1' }),
    handoffMessage('msg_late', DEV, OUT_OF_WINDOW, { createdAtMs: 9_000, subject: 'Outro item' })
  ]
  const delegations: DelegationEdgeRef[] = [
    { source: OWNER, target: DEV, messageId: 'msg_root', lastAtMs: 1_000 },
    { source: DEV, target: VALIDATOR, messageId: 'msg_val', lastAtMs: 2_000 },
    { source: DEV, target: AUDITOR, messageId: 'msg_aud', lastAtMs: 3_000 },
    { source: DEV, target: OUT_OF_WINDOW, messageId: 'msg_late', lastAtMs: 9_000 }
  ]
  const resolved = resolveItemDelegation({
    contexts,
    delegations,
    messages,
    linkRefs: ['file:msg_root'],
    rootSessions: [OWNER],
    windowStartMs: 500,
    windowEndMs: 5_000
  })
  assert.deepEqual(resolved.delegatedSessions, [
    {
      sessionId: DEV,
      messageId: 'msg_root',
      sourceSessionId: OWNER,
      subject: 'Delegar item',
      createdAtMs: 1_000,
      depth: 1,
      workerDispatchIds: ['ctx_dev']
    },
    {
      sessionId: VALIDATOR,
      messageId: 'msg_val',
      sourceSessionId: DEV,
      subject: 'Validar R1',
      createdAtMs: 2_000,
      depth: 2,
      workerDispatchIds: ['ctx_val']
    },
    {
      sessionId: AUDITOR,
      messageId: 'msg_aud',
      sourceSessionId: DEV,
      subject: 'Auditar R1',
      createdAtMs: 3_000,
      depth: 2,
      workerDispatchIds: ['ctx_aud']
    }
  ])
  assert.deepEqual(resolved.delegatedDispatchIds, ['ctx_dev', 'ctx_val', 'ctx_aud'])
  assert.equal(resolved.delegatedSessions.some((session) => session.sessionId === OUT_OF_WINDOW), false)
})

test('2º salto descobre handoff apenas por mensagem da sessão delegada, sem edge explícito', () => {
  const contexts = [context('ctx_dev', DEV), context('ctx_val', VALIDATOR)]
  const messages = [
    handoffMessage('msg_root', OWNER, DEV, { createdAtMs: 1_000 }),
    handoffMessage('msg_val', DEV, VALIDATOR, { createdAtMs: 2_000, subject: 'Validação por mensagem' })
  ]
  const resolved = resolveItemDelegation({
    contexts,
    delegations: [{ source: OWNER, target: DEV, messageId: 'msg_root', lastAtMs: 1_000 }],
    messages,
    linkRefs: ['file:msg_root'],
    rootSessions: [OWNER]
  })
  assert.deepEqual(
    resolved.delegatedSessions.map((session) => [session.sessionId, session.depth, session.sourceSessionId]),
    [
      [DEV, 1, OWNER],
      [VALIDATOR, 2, DEV]
    ]
  )
  assert.equal(resolved.delegatedSessions[1]?.subject, 'Validação por mensagem')
  assert.deepEqual(resolved.delegatedSessions[1]?.workerDispatchIds, ['ctx_val'])
})

test('2º salto aceita type=question da sessão delegada e nunca reentra na rootSession', () => {
  const contexts = [
    context('ctx_dev', DEV),
    context('ctx_val', VALIDATOR),
    context('ctx_b', CYCLE_B)
  ]
  const messages = [
    handoffMessage('msg_root', OWNER, DEV, { createdAtMs: 1_000 }),
    handoffMessage('msg_question', DEV, VALIDATOR, {
      type: 'question',
      createdAtMs: 2_000,
      subject: 'Validador-Entregas pode validar a entrega?'
    }),
    handoffMessage('msg_back_root', DEV, OWNER, {
      type: 'question',
      createdAtMs: 2_500,
      subject: 'Pergunta de volta para a Team lead'
    }),
    handoffMessage('msg_status', DEV, CYCLE_B, {
      type: 'status',
      createdAtMs: 2_600,
      subject: 'Status não é delegação'
    })
  ]
  const resolved = resolveItemDelegation({
    contexts,
    delegations: [{ source: OWNER, target: DEV, messageId: 'msg_root', lastAtMs: 1_000 }],
    messages,
    linkRefs: ['file:msg_root'],
    rootSessions: [OWNER]
  })
  assert.deepEqual(
    resolved.delegatedSessions.map((session) => [session.sessionId, session.depth, session.sourceSessionId]),
    [
      [DEV, 1, OWNER],
      [VALIDATOR, 2, DEV]
    ]
  )
  assert.equal(resolved.delegatedSessions[1]?.messageId, 'msg_question')
  assert.equal(resolved.delegatedSessions[1]?.subject, 'Validador-Entregas pode validar a entrega?')
  assert.equal(resolved.delegatedSessions.some((session) => session.sessionId === OWNER), false)
  assert.equal(resolved.delegatedSessions.some((session) => session.sessionId === CYCLE_B), false)
})

test('2º salto: ciclo A -> B -> A termina sem loop e sem duplicar sessões/participantes', () => {
  const contexts = [context('ctx_dev', DEV), context('ctx_val', VALIDATOR)]
  const delegations: DelegationEdgeRef[] = [
    { source: OWNER, target: DEV, messageId: 'msg_root', lastAtMs: 1_000 },
    { source: DEV, target: VALIDATOR, messageId: 'msg_down', lastAtMs: 2_000 },
    { source: VALIDATOR, target: DEV, messageId: 'msg_up', lastAtMs: 3_000 }
  ]
  const messages = [
    handoffMessage('msg_root', OWNER, DEV, { createdAtMs: 1_000 }),
    handoffMessage('msg_down', DEV, VALIDATOR, { createdAtMs: 2_000 }),
    handoffMessage('msg_up', VALIDATOR, DEV, { createdAtMs: 3_000 })
  ]
  const resolved = resolveItemDelegation({
    contexts,
    delegations,
    messages,
    linkRefs: ['file:msg_root'],
    rootSessions: [OWNER]
  })
  assert.deepEqual(
    resolved.delegatedSessions.map((session) => [session.sessionId, session.depth]),
    [
      [DEV, 1],
      [VALIDATOR, 2]
    ]
  )
  assert.equal(resolved.delegatedSessions.filter((session) => session.sessionId === DEV).length, 1)
  assert.equal(resolved.delegatedSessions.filter((session) => session.sessionId === VALIDATOR).length, 1)
})

test('2º salto: profundidade além do limite (> 3) é cortada com segurança', () => {
  const contexts = [
    context('ctx_dev', DEV),
    context('ctx_val', VALIDATOR),
    context('ctx_b', CYCLE_B),
    context('ctx_c', CYCLE_C)
  ]
  const delegations: DelegationEdgeRef[] = [
    { source: OWNER, target: DEV, messageId: 'msg_1', lastAtMs: 1_000 },
    { source: DEV, target: VALIDATOR, messageId: 'msg_2', lastAtMs: 2_000 },
    { source: VALIDATOR, target: CYCLE_B, messageId: 'msg_3', lastAtMs: 3_000 },
    { source: CYCLE_B, target: CYCLE_C, messageId: 'msg_4', lastAtMs: 4_000 }
  ]
  const messages = [
    handoffMessage('msg_1', OWNER, DEV, { createdAtMs: 1_000 }),
    handoffMessage('msg_2', DEV, VALIDATOR, { createdAtMs: 2_000 }),
    handoffMessage('msg_3', VALIDATOR, CYCLE_B, { createdAtMs: 3_000 }),
    handoffMessage('msg_4', CYCLE_B, CYCLE_C, { createdAtMs: 4_000 })
  ]
  const resolved = resolveItemDelegation({
    contexts,
    delegations,
    messages,
    linkRefs: ['file:msg_1'],
    rootSessions: [OWNER]
  })
  assert.deepEqual(
    resolved.delegatedSessions.map((session) => [session.sessionId, session.depth]),
    [
      [DEV, 1],
      [VALIDATOR, 2],
      [CYCLE_B, 3]
    ]
  )
  assert.equal(resolved.delegatedSessions.some((session) => session.sessionId === CYCLE_C), false)
  assert.equal(resolved.delegatedDispatchIds.includes('ctx_c'), false)
})

test('2º salto: item sem handoff de 2º salto mantém só o 1º grau sem inventar sessão', () => {
  const contexts = [context('ctx_dev', DEV)]
  const messages = [handoffMessage('msg_root', OWNER, DEV, { createdAtMs: 1_000 })]
  const resolved = resolveItemDelegation({
    contexts,
    delegations: [{ source: OWNER, target: DEV, messageId: 'msg_root', lastAtMs: 1_000 }],
    messages,
    linkRefs: ['file:msg_root'],
    rootSessions: [OWNER]
  })
  assert.deepEqual(
    resolved.delegatedSessions.map((session) => [session.sessionId, session.depth]),
    [[DEV, 1]]
  )
  assert.deepEqual(resolved.delegatedDispatchIds, ['ctx_dev'])
})

test('não gera falso positivo para msg não vinculada, sessão-raiz ou sub-handoff sem origem delegada', () => {
  const contexts = [
    context('ctx_owner', OWNER),
    context('ctx_dev', DEV),
    context('ctx_orphan', OTHER)
  ]
  const messages = [
    handoffMessage('msg_root', OWNER, DEV),
    handoffMessage('msg_to_owner', DEV, OWNER),
    handoffMessage('msg_orphan', OTHER, CYCLE_B),
    handoffMessage('msg_not_linked', OWNER, CYCLE_C)
  ]
  const delegations: DelegationEdgeRef[] = [
    { source: OWNER, target: DEV, messageId: 'msg_root', lastAtMs: 1 },
    { source: DEV, target: OWNER, messageId: 'msg_to_owner', lastAtMs: 2 },
    { source: OTHER, target: CYCLE_B, messageId: 'msg_orphan', lastAtMs: 3 },
    { source: OWNER, target: CYCLE_C, messageId: 'msg_not_linked', lastAtMs: 4 }
  ]
  const resolver = createItemDelegationResolver({ contexts, delegations, messages })
  const resolved = resolver({
    eventTexts: ['handoff ao dev msg_root; retorno msg_to_owner; msg_orphan de outra sessão'],
    rootSessions: [OWNER]
  })
  assert.deepEqual(
    resolved.delegatedSessions.map((session) => session.sessionId),
    [DEV]
  )
  assert.deepEqual(resolved.delegatedDispatchIds, ['ctx_dev'])
  // Contexto da própria sessão-raiz nunca é tratado como delegado.
  assert.equal(resolved.delegatedDispatchIds.includes('ctx_owner'), false)
  // msg_not_linked não citada no item não puxa a sessão CYCLE_C.
  assert.equal(resolved.delegatedSessions.some((s) => s.sessionId === CYCLE_C), false)
  // Sub-handoff cuja origem não é uma sessão delegada do item não é seguido.
  assert.equal(resolved.delegatedSessions.some((s) => s.sessionId === CYCLE_B), false)
  assert.equal(resolved.delegatedDispatchIds.includes('ctx_orphan'), false)
})

test('links/wait note também alimentam a cadeia e mensagens sem origem usam fallback do to_handle', () => {
  const contexts = [context('ctx_worker', DEV)]
  const messages = [
    handoffMessage('msg_link', OWNER, DEV),
    handoffMessage('msg_wait', OWNER, DEV, { subject: 'Via wait note' })
  ]
  const fromLink = resolveItemDelegation({
    contexts,
    delegations: [],
    messages,
    linkRefs: ['file:file:msg_link'],
    rootSessions: [OWNER]
  })
  assert.equal(fromLink.delegatedSessions[0]?.sessionId, DEV)
  assert.equal(fromLink.delegatedSessions[0]?.messageId, 'msg_link')
  assert.deepEqual(fromLink.delegatedDispatchIds, ['ctx_worker'])

  const fromWait = resolveItemDelegation({
    contexts,
    delegations: [],
    messages,
    waitNote: 'Aguardando Orca-Dev (msg_wait) concluir.',
    rootSessions: [OWNER]
  })
  assert.equal(fromWait.delegatedSessions[0]?.messageId, 'msg_wait')
  assert.equal(fromWait.delegatedSessions[0]?.subject, 'Via wait note')
})

test('Item 179: handoff paralelo de outro assunto na mesma janela é descartado sem elo explícito', () => {
  const INTRUDER = 'eeeeeeee-ffff-4aaa-8bbb-cccccccccccc'
  const PARALLEL = 'ffffffff-aaaa-4bbb-8ccc-dddddddddddd'
  const contexts = [context('ctx_dev', DEV, { originRef: 'bot-item:uid-168' })]
  const messages = [
    handoffMessage('msg_root', OWNER, DEV, {
      createdAtMs: 1_000,
      subject: 'Delegar implementação do Item #168'
    }),
    // Sessão delegada dispara um handoff paralelo de outro assunto na mesma janela.
    handoffMessage('msg_intruder', DEV, INTRUDER, {
      createdAtMs: 2_000,
      subject: 'Diretriz permanente do Athos: sempre responda em pt-BR'
    }),
    // Chat paralelo de outra sessão (sem vínculo com o item) na mesma janela.
    handoffMessage('msg_parallel', PARALLEL, OTHER, {
      createdAtMs: 2_100,
      subject: 'Assunto paralelo sem vínculo'
    }),
    // Follow-up legítimo do item: cita o item explicitamente, mesmo sem contexto próprio.
    handoffMessage('msg_val', DEV, VALIDATOR, {
      createdAtMs: 3_000,
      subject: 'Validar entrega R1 do item:168'
    })
  ]
  const resolved = resolveItemDelegation({
    contexts,
    delegations: [
      { source: OWNER, target: DEV, messageId: 'msg_root', lastAtMs: 1_000 },
      { source: DEV, target: INTRUDER, messageId: 'msg_intruder', lastAtMs: 2_000 },
      { source: DEV, target: VALIDATOR, messageId: 'msg_val', lastAtMs: 3_000 }
    ],
    messages,
    linkRefs: ['file:msg_root'],
    itemNumber: 168,
    itemUid: 'uid-168',
    rootSessions: [OWNER],
    windowStartMs: 500,
    windowEndMs: 5_000
  })
  assert.deepEqual(
    resolved.delegatedSessions.map((session) => [session.sessionId, session.depth]),
    [
      [DEV, 1],
      [VALIDATOR, 2]
    ]
  )
  assert.equal(resolved.delegatedSessions.some((session) => session.sessionId === INTRUDER), false)
  assert.equal(resolved.delegatedSessions.some((session) => session.sessionId === OTHER), false)
  assert.deepEqual(resolved.delegatedDispatchIds, ['ctx_dev'])

  // Mesmo com o itemUid apenas no prompt/metadata, o vínculo explícito é aceito.
  const byUid = resolveItemDelegation({
    contexts: [context('ctx_dev', DEV), context('ctx_val', VALIDATOR)],
    delegations: [
      { source: OWNER, target: DEV, messageId: 'msg_root2', lastAtMs: 1_000 },
      { source: DEV, target: VALIDATOR, messageId: 'msg_val2', lastAtMs: 2_000 }
    ],
    messages: [
      handoffMessage('msg_root2', OWNER, DEV, { createdAtMs: 1_000, subject: 'Delegar' }),
      handoffMessage('msg_val2', DEV, VALIDATOR, {
        createdAtMs: 2_000,
        subject: 'Validar entrega',
        body: 'Contexto do uid-168'
      })
    ],
    linkRefs: ['file:msg_root2'],
    itemUid: 'uid-168',
    rootSessions: [OWNER]
  })
  assert.deepEqual(
    byUid.delegatedSessions.map((session) => session.sessionId),
    [DEV, VALIDATOR]
  )
})

test('Item 181: headings, rótulos, hex e invariantes não viram referências de outro item', () => {
  const specWithItem181 = `# Item 181 — Micro-fix
### 1. Isolar tooltip
## 2. Validar snapshot
# 1) Enumeração markdown
Worker #1 executando
Etapa #2 concluída
Passo #3 em andamento
pontos #1 computados
cor #123456, #34d399 e #fff
invariante #174 preservada
merge do PR #78 na master`
  assert.deepEqual(referencedItemNumbers(specWithItem181), [181])
  assert.equal(textReferencesOtherItem(specWithItem181, 181, 'uid-181'), false)
  assert.equal(contextReferencesOtherItem({ taskText: specWithItem181 }, 181, 'uid-181'), false)

  const specWithoutItem181 = specWithItem181.replace('# Item 181 — Micro-fix\n', '')
  assert.deepEqual(referencedItemNumbers(specWithoutItem181), [])
  assert.equal(textReferencesOtherItem(specWithoutItem181, 181, 'uid-181'), false)

  // Worker descoberto via source='delegation' (contexto com essa spec) não é descartado.
  const resolved = resolveItemDelegation({
    contexts: [
      context('ctx_worker', DEV, {
        originRef: 'bot-item:uid-181',
        taskText: specWithItem181
      })
    ],
    delegations: [{ source: OWNER, target: DEV, messageId: 'msg_root', lastAtMs: 1_000 }],
    messages: [handoffMessage('msg_root', OWNER, DEV, { subject: specWithItem181.split('\n')[0] })],
    linkRefs: ['file:msg_root'],
    itemNumber: 181,
    itemUid: 'uid-181',
    rootSessions: [OWNER]
  })
  assert.deepEqual(
    resolved.delegatedSessions.map((session) => session.sessionId),
    [DEV]
  )
  assert.deepEqual(resolved.delegatedDispatchIds, ['ctx_worker'])
})

test('Item 179/181: referências explícitas a outro item continuam sendo identificadas', () => {
  assert.deepEqual(referencedItemNumbers('Delegar Item 179'), [179])
  assert.deepEqual(referencedItemNumbers('Delegar Item #179'), [179])
  assert.deepEqual(referencedItemNumbers('Delegar item:179'), [179])
  assert.deepEqual(referencedItemNumbers('Ver #179 na descrição'), [179])
  for (const text of ['Item 179', 'Item #179', 'item:179', '#179']) {
    assert.equal(textReferencesOtherItem(text, 181, 'uid-181'), true, text)
    assert.equal(textReferencesOtherItem(text, 180, 'uid-180'), true, text)
    assert.equal(contextReferencesOtherItem({ taskText: `Delegar ${text}` }, 181, 'uid-181'), true, text)
  }
  assert.equal(textReferencesOtherItem('Item 181', 181, 'uid-181'), false)
  assert.equal(contextReferencesOtherItem({ originRef: 'bot-item:uid-181' }, 181, 'uid-181'), false)
  assert.equal(contextReferencesOtherItem({ originRef: 'bot-item:uid-180' }, 181, 'uid-181'), true)
})

test('messageReferencesItem: subject de outro item tem precedência sobre o body', () => {
  const handoff = {
    subject: 'Item 180: Aprovacao de merge PR #77 na master',
    body: 'Apos o merge, iniciar o Item 181'
  }
  assert.equal(messageReferencesItem(handoff, 181), false)
  assert.equal(messageReferencesItem(handoff, 180), true)
  assert.equal(
    messageReferencesItem(
      { subject: 'Item #180: fechamento', body: 'depois seguir com #181' },
      181
    ),
    false
  )
  assert.equal(
    messageReferencesItem(
      { subject: 'Worker #1 executando', body: 'iniciar o Item 181' },
      181
    ),
    true
  )
  assert.equal(
    messageReferencesItem(
      { subject: 'Validar PR #78', body: 'Item #181 pronto para revisão' },
      181
    ),
    true
  )
})

test('helpers de modelo, estado vivo e merge de links são determinísticos', () => {
  assert.deepEqual(parseModelWithEffort('opencode-go/deepseek-v4.1-flash#high'), {
    model: 'opencode-go/deepseek-v4.1-flash',
    effort: 'high'
  })
  assert.deepEqual(parseModelWithEffort('gemini-4-neon'), { model: 'gemini-4-neon' })
  assert.equal(
    modelLabelForModelSource('opencode-go/deepseek-v4.1-flash#high'),
    'OpenCode Go → deepseek-v4.1-flash'
  )
  assert.equal(
    resolveDispatchLifecycleState({
      dockState: 'succeeded',
      presence: 'working',
      dispatchStatus: 'completed'
    }),
    'succeeded'
  )
  assert.equal(
    resolveDispatchLifecycleState({ dockState: 'ready', presence: 'working', dispatchStatus: 'dispatched' }),
    'working'
  )
  assert.equal(
    resolveDispatchLifecycleState({ dispatchStatus: 'dispatched', presence: 'resting' }),
    'waiting'
  )
  assert.equal(resolveDispatchLifecycleState({ dispatchStatus: 'failed' }), 'failed')
  assert.equal(resolveDispatchLifecycleState(undefined), undefined)

  const dispatches: Record<string, DispatchUsage> = {
    ctx_late: {
      dispatchedAtMs: 200,
      completedAtMs: 300,
      dockState: 'succeeded',
      model: 'opencode-go/deepseek-v4.1-flash',
      taskTitle: 'Tarefa tarde'
    },
    ctx_early: { dispatchedAtMs: 100, dockState: 'ready', presence: 'working' }
  }
  const directLink = { kind: 'dispatch', ref: 'ctx_direct', state: 'working' }
  const merged = mergeDispatchLinksWithUsage(
    [directLink],
    ['ctx_late', 'ctx_direct', 'ctx_early', 'ctx_late'],
    dispatches
  )
  assert.deepEqual(
    merged.map((link) => link.ref),
    ['ctx_direct', 'ctx_early', 'ctx_late']
  )
  const synthetic = merged.find((link) => link.ref === 'ctx_late')
  assert.equal(synthetic?.agent, 'opencode-go/deepseek-v4.1-flash')
  assert.equal(synthetic?.state, 'succeeded')
  assert.equal(synthetic?.title, 'Tarefa tarde')
  assert.equal(synthetic?.startedAt, 200)
  assert.equal(synthetic?.settledAt, 300)
  assert.deepEqual(buildDelegatedDispatchLink('ctx_none', undefined), {
    kind: 'dispatch',
    ref: 'ctx_none'
  })
  assert.deepEqual(
    mergeLinkedDispatchIds(['ctx_direct'], ['ctx_late', 'ctx_direct', 'ctx_early'], dispatches),
    ['ctx_direct', 'ctx_early', 'ctx_late']
  )
})
