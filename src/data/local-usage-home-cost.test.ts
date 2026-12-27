// Item 189: isolamento da Home compartilhada e costBreakdown (OpenCode vs Antigravity).
import { assert, test } from 'orca/testing'
import { clearLocalUsageCaches, readLocalUsage } from './local-usage'
import { createFixture, t } from './local-usage-test-helpers'
import {
  closeQuietly,
  loadSqliteModule,
  openReadOnly,
  readDomainRecords
} from './local-usage/sqlite-readers'

test('Item 189 Home: readDomainRecords reconhece marcadores Home e readLocalUsage isola sem homeChatIds', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    fx.insertDomainRecord('home-a', [], { isHome: true })
    fx.insertDomainRecord('home-b', [], { home: true })
    fx.insertDomainRecord('home-c', [], { sessionKind: 'home' })
    fx.insertDomainRecord('home-d', [], { kind: 'home' })
    fx.insertDomainRecord('home-e', [], { title: 'home chat' })
    fx.insertDomainRecord('home-f', [], { title: 'Home' })
    fx.insertDomainRecord('regular', [], { title: 'Outro chat' })
    const sqlite = await loadSqliteModule()
    const db = openReadOnly(sqlite, fx.paths.agentSessionDomainDb)
    try {
      const read = readDomainRecords(db)
      assert.deepEqual([...read.homeSessionIds].sort(), [
        'home-a',
        'home-b',
        'home-c',
        'home-d',
        'home-e',
        'home-f'
      ])
    } finally {
      closeQuietly(db)
    }

    const HOME_DOM = 'dddddddd-4444-4444-8444-444444444444'
    const WORKER = 'eeeeeeee-5555-4555-8555-555555555555'
    fx.insertDomainRecord(HOME_DOM, ['ses_home_dom'], { title: 'Home Chat' })
    fx.insertItem({
      uid: 'item-189-home-dom',
      number: 202,
      ownerBotId: 'bot-lead',
      chatId: HOME_DOM,
      status: 'done',
      createdAt: t(1, 0),
      closedAt: t(3, 0)
    })
    fx.insertContext({
      id: 'ctx_189_dom_w',
      assignee: WORKER,
      creator: HOME_DOM,
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:30:00.000Z',
      originRef: 'bot-item:item-189-home-dom',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord(WORKER, ['ses_202_w'])
    fx.insertMessage('ses_home_dom', t(1, 20), { input: 800, output: 80 })
    fx.insertMessage('ses_202_w', t(1, 15), { input: 40, output: 4 })

    const usage = await readLocalUsage(fx.options(t(3, 1)))
    const item = usage.itemsByKey['bot-lead#202']
    assert.ok(item)
    assert.deepEqual(item?.tokens, {
      input: 40,
      output: 4,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(item?.principal?.excludedSharedHome, true)
    assert.equal(item?.principal?.tokens, undefined)
    assert.equal(item?.costBreakdown?.sharedHomeExcluded, true)
    assert.equal(item?.costBreakdown?.excludedHomeCount, 1)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('Item 189 multi-assunto: 2 itens com mesmo chat_id não vazam tokens do principal entre si', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const SHARED = 'ffffffff-6666-4666-8666-666666666666'
    const SESS_A = 'a1111111-1111-4111-8111-111111111111'
    const SESS_B = 'b2222222-2222-4222-8222-222222222222'
    const now = t(3, 0)
    fx.insertItem({
      uid: 'item-189-a',
      number: 191,
      ownerBotId: 'bot-lead',
      chatId: SHARED,
      status: 'working',
      createdAt: t(1, 0),
      closedAt: null
    })
    fx.insertItem({
      uid: 'item-189-b',
      number: 192,
      ownerBotId: 'bot-lead',
      chatId: SHARED,
      status: 'working',
      createdAt: t(1, 30),
      closedAt: null
    })
    fx.insertContext({
      id: 'ctx_191a',
      assignee: SESS_A,
      creator: SHARED,
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:20:00.000Z',
      originRef: 'bot-item:item-189-a',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_192b',
      assignee: SESS_B,
      creator: SHARED,
      dispatchedAt: '2026-12-18 01:40:00',
      completedAt: '2026-12-18T01:50:00.000Z',
      originRef: 'bot-item:item-189-b',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord(SHARED, ['ses_shared_189'])
    fx.insertDomainRecord(SESS_A, ['ses_191'])
    fx.insertDomainRecord(SESS_B, ['ses_192'])
    fx.insertMessage('ses_shared_189', t(1, 15), { input: 1000, output: 100 })
    fx.insertMessage('ses_shared_189', t(1, 45), { input: 2000, output: 200 })
    fx.insertMessage('ses_191', t(1, 12), { input: 30, output: 3 })
    fx.insertMessage('ses_192', t(1, 42), { input: 40, output: 4 })

    const usage = await readLocalUsage(fx.options(now))
    const first = usage.itemsByKey['bot-lead#191']
    const second = usage.itemsByKey['bot-lead#192']
    assert.deepEqual(first?.tokens, {
      input: 30,
      output: 3,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.deepEqual(second?.tokens, {
      input: 40,
      output: 4,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    for (const [item, expectedNumber] of [
      [first, 191],
      [second, 192]
    ] as const) {
      assert.ok(item)
      assert.equal(item.number, expectedNumber)
      assert.equal(item.principal?.chatId, SHARED)
      assert.equal(item.principal?.excludedSharedHome, true)
      assert.equal(item.principal?.tokens, undefined)
      assert.equal(item.principal?.rounds, undefined)
      assert.equal(item.tokensPartial, undefined)
      assert.equal(item.costBreakdown?.sharedHomeExcluded, true)
      assert.equal(item.costBreakdown?.excludedHomeCount, 1)
    }
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('Item 189 dedicado: --chat new exclusivo de 1 item continua incluído na soma', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const DEDICATED = '12345678-7777-4777-8777-777777777777'
    const WORKER = '23456789-8888-4888-8888-888888888888'
    fx.insertItem({
      uid: 'item-189-ded',
      number: 193,
      ownerBotId: 'bot-lead',
      chatId: DEDICATED,
      status: 'done',
      createdAt: t(1, 0),
      closedAt: t(3, 0)
    })
    fx.insertContext({
      id: 'ctx_193_w',
      assignee: WORKER,
      creator: DEDICATED,
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:30:00.000Z',
      originRef: 'bot-item:item-189-ded',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord(DEDICATED, ['ses_ded_193'])
    fx.insertDomainRecord(WORKER, ['ses_193_w'])
    fx.insertMessage('ses_ded_193', t(1, 20), { input: 250, output: 25 })
    fx.insertMessage('ses_193_w', t(1, 15), { input: 60, output: 6 })

    const usage = await readLocalUsage(fx.options(t(3, 1)))
    const item = usage.itemsByKey['bot-lead#193']
    assert.ok(item)
    assert.equal(item?.principal?.chatId, DEDICATED)
    assert.equal(item?.principal?.excludedSharedHome, undefined)
    assert.deepEqual(item?.principal?.tokens, {
      input: 250,
      output: 25,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.deepEqual(item?.tokens, {
      input: 310,
      output: 31,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(item?.costBreakdown?.sharedHomeExcluded, undefined)
    assert.equal(item?.costBreakdown?.excludedHomeCount, undefined)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('Item 189 costBreakdown: OpenCode message.data.cost vira reported e vence session.cost defasado', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const OWNER = 'chat_owner_194'
    const WORKER = 'chat_worker_194'
    const created = t(1, 0)
    const closed = t(3, 0)
    fx.insertItem({
      uid: 'item-194',
      number: 194,
      ownerBotId: 'bot-lead',
      chatId: OWNER,
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertContext({
      id: 'ctx_194_w',
      assignee: WORKER,
      creator: OWNER,
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:40:00.000Z',
      originRef: 'bot-item:item-194',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDockFact('ctx_194_w', 'succeeded', 'opencode-go/deepseek-v4.1-flash#high')
    fx.insertDomainRecord(OWNER, ['ses_owner_194'], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' }
    })
    fx.insertDomainRecord(WORKER, ['ses_w194'], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' }
    })
    // session.cost defasado não pode vencer o custo real de message.data.cost.
    fx.insertSessionTotals('ses_owner_194', { input: 1, output: 1, cost: 9.99 })
    fx.insertMessage('ses_owner_194', t(1, 20), {
      input: 1000,
      output: 200,
      cacheRead: 3000,
      cost: 0.02
    })
    fx.insertMessage('ses_w194', t(1, 20), { input: 400, output: 100, cost: 0.005 })

    const usage = await readLocalUsage(fx.options(closed + 60_000))
    const item = usage.itemsByKey['bot-lead#194']
    assert.ok(item)
    assert.deepEqual(usage.chatTokens[OWNER], {
      input: 1000,
      output: 200,
      reasoning: 0,
      cacheRead: 3000,
      cacheWrite: 0,
      cost: 0.02
    })
    assert.equal(item?.principal?.tokens?.cost, 0.02)
    assert.ok(Math.abs((item?.tokens?.cost ?? 0) - 0.025) < 1e-9)
    const opencode = item?.costBreakdown?.opencode
    assert.ok(opencode)
    assert.equal(opencode?.pricingStatus, 'reported')
    assert.equal(opencode?.reportedCostUsd, 0.025)
    assert.equal(opencode?.estimatedCostUsd, undefined)
    assert.equal(opencode?.unpricedTokens, 0)
    assert.equal(opencode?.pricedTokens, 4200 + 500)
    assert.deepEqual(opencode?.tokens, {
      input: 1400,
      output: 300,
      cacheRead: 3000,
      cacheWrite: 0,
      reasoning: 0
    })
    assert.equal(item?.costBreakdown?.antigravity, undefined)
    assert.equal(item?.costBreakdown?.other, undefined)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('Item 189 Home: sessão delegada presente em sharedHomeSessionIds não soma tokens e marca exclusão', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const DELEGATED = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    fx.insertItem({
      uid: 'item-189-deleg-shared',
      number: 203,
      ownerBotId: 'bot-lead',
      chatId: OWNER,
      status: 'done',
      createdAt: t(1, 0),
      closedAt: t(3, 0)
    })
    fx.insertItemEvent('item-189-deleg-shared', 'commented', {
      text: 'Handoff para o chat compartilhado em msg_deleg_shared.'
    })
    fx.insertMessageRecord({
      id: 'msg_deleg_shared',
      fromHandle: `orca_session_id:${OWNER}`,
      toHandle: `orca_session_id:${DELEGATED}`,
      subject: 'Delegar frente',
      createdAt: '2026-12-18 01:05:00'
    })
    fx.insertDelegation(OWNER, DELEGATED, 'msg_deleg_shared', t(1, 5))
    fx.insertDomainRecord(OWNER, ['ses_owner_203'])
    fx.insertDomainRecord(DELEGATED, ['ses_deleg_203'])
    fx.insertMessage('ses_deleg_203', t(1, 20), { input: 700, output: 70 })

    const usage = await readLocalUsage({
      ...fx.options(t(3, 1)),
      homeChatIds: [DELEGATED]
    })
    const item = usage.itemsByKey['bot-lead#203']
    assert.ok(item)
    assert.equal(item?.tokens, undefined)
    assert.equal(item?.tokensPartial, undefined)
    const delegated = item?.delegatedSessions ?? []
    assert.equal(delegated.length, 1)
    assert.equal(delegated[0]?.sessionId, DELEGATED)
    assert.equal(delegated[0]?.tokens, undefined)
    assert.equal(delegated[0]?.rounds, undefined)
    assert.equal(item?.costBreakdown?.sharedHomeExcluded, true)
    assert.equal(item?.costBreakdown?.excludedHomeCount, 1)
    assert.equal(item?.costBreakdown?.opencode, undefined)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

function agRound(
  atMs: number,
  input: number,
  cacheRead: number,
  output: number,
  model: string
): Record<string, unknown> {
  return {
    step_index: 1,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    status: 'DONE',
    created_at: new Date(atMs).toISOString(),
    model,
    input_tokens: input,
    cache_read_tokens: cacheRead,
    output_tokens: output
  }
}

test('Item 189 costBreakdown Antigravity: gemini-4-neon fica unpriced com missingFields, nunca tarifa inventada', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const OWNER = 'chat_owner_195'
    const AG_WORKER = 'chat_ag_worker_195'
    const AG_NATIVE = 'ag_native_195'
    fx.insertItem({
      uid: 'item-195-ag',
      number: 195,
      ownerBotId: 'bot-lead',
      chatId: OWNER,
      status: 'done',
      createdAt: t(1, 0),
      closedAt: t(3, 0)
    })
    fx.insertContext({
      id: 'ctx_195_ag',
      assignee: AG_WORKER,
      creator: OWNER,
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:40:00.000Z',
      originRef: 'bot-item:item-195-ag',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDockFact('ctx_195_ag', 'succeeded', 'antigravity/gemini-4-neon')
    fx.insertDomainRecord(OWNER, ['ses_owner_195'], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash' }
    })
    fx.insertDomainRecord(AG_WORKER, [AG_NATIVE], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' }
    })
    fx.insertAntigravityTranscript('hash-ag-195', AG_NATIVE, [
      agRound(t(1, 20), 1000, 9000, 100, 'gemini-4-neon')
    ])

    const usage = await readLocalUsage(fx.options(t(3, 1)))
    const item = usage.itemsByKey['bot-lead#195']
    assert.ok(item)
    assert.deepEqual(item?.tokens, {
      input: 1000,
      output: 100,
      cacheRead: 9000,
      cacheWrite: 0,
      reasoning: 0
    })
    assert.equal(item?.tokens?.cost, undefined)
    assert.equal(item?.costBreakdown?.opencode, undefined)
    const antigravity = item?.costBreakdown?.antigravity
    assert.ok(antigravity)
    assert.equal(antigravity?.pricingStatus, 'unpriced')
    assert.equal(antigravity?.reportedCostUsd, undefined)
    assert.equal(antigravity?.estimatedCostUsd, undefined)
    assert.equal(antigravity?.pricedTokens, 0)
    assert.equal(antigravity?.unpricedTokens, 10_100)
    assert.deepEqual(antigravity?.unpricedModels, ['gemini-4-neon'])
    assert.deepEqual(antigravity?.missingFields, ['thinking', 'cacheWrite'])
    assert.deepEqual(antigravity?.tokens, {
      input: 1000,
      output: 100,
      cacheRead: 9000,
      cacheWrite: 0,
      reasoning: 0
    })
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('Item 189 costBreakdown Antigravity: gemini-3.1-pro usa tabela oficial e longContext > 200k', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const OWNER = 'chat_owner_196'
    const AG_WORKER = 'chat_ag_worker_196'
    const AG_NATIVE = 'ag_native_196'
    fx.insertItem({
      uid: 'item-196-ag',
      number: 196,
      ownerBotId: 'bot-lead',
      chatId: OWNER,
      status: 'done',
      createdAt: t(1, 0),
      closedAt: t(3, 0)
    })
    fx.insertContext({
      id: 'ctx_196_ag',
      assignee: AG_WORKER,
      creator: OWNER,
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:40:00.000Z',
      originRef: 'bot-item:item-196-ag',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDockFact('ctx_196_ag', 'succeeded', 'antigravity/gemini-3.1-pro')
    fx.insertDomainRecord(OWNER, ['ses_owner_196'], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash' }
    })
    fx.insertDomainRecord(AG_WORKER, [AG_NATIVE], {
      provider: 'antigravity',
      options: { model: 'gemini-3.1-pro' }
    })
    fx.insertAntigravityTranscript('hash-ag-196', AG_NATIVE, [
      agRound(t(1, 20), 200_000, 50_000, 10_000, 'gemini-3.1-pro')
    ])

    const usage = await readLocalUsage(fx.options(t(3, 1)))
    const item = usage.itemsByKey['bot-lead#196']
    assert.ok(item)
    const antigravity = item?.costBreakdown?.antigravity
    assert.ok(antigravity)
    assert.equal(antigravity?.pricingStatus, 'estimated')
    assert.equal(antigravity?.reportedCostUsd, undefined)
    assert.equal(antigravity?.estimatedCostUsd, 1)
    assert.equal(antigravity?.pricedTokens, 260_000)
    assert.equal(antigravity?.unpricedTokens, 0)
    assert.equal(antigravity?.unpricedModels, undefined)
    assert.deepEqual(antigravity?.missingFields, ['thinking', 'cacheWrite'])
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})
