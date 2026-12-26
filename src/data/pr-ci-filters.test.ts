import { assert, test } from 'orca/testing'
import type { BotNode, PrCiFilter, TaskFlowItem, WorkerExecution } from '../types'
import {
  buildPrCiContext,
  classifyItemPrCi,
  countPrCiFilters,
  matchesPrCiFilter,
  prChecksUrlFor,
  resolveItemPrChecksDisplay,
  resolvePrChecksDisplay
} from './pr-ci-filters'
import { itemCompositeKey } from './view-helpers'

function makeItem(overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return {
    number: 1,
    title: 'Item de exemplo',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Lead-Bot',
    currentStage: 'autor',
    nextStepLabel: 'Aguardando revisão',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function makeWorker(overrides: Partial<WorkerExecution> = {}): WorkerExecution {
  return {
    dispatchId: 'ctx_worker_default',
    taskId: 'task_default',
    parentBotId: 'bot-lead',
    parentBotName: 'Lead-Bot',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'vendor/model-x',
    host: 'Local',
    workspaceLabel: 'ws-default',
    state: 'working',
    startedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function makeBot(overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-lead',
    folder: 'bots/lead-bot',
    name: 'Lead-Bot',
    roleLabel: 'Coordenador de esteira',
    agent: 'opencode',
    modelLabel: 'vendor/model-x',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#336699',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

const PR_URL = 'https://github.com/acme/demo-app/pull/123'

function makeOpenPrItem(overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return makeItem({
    linkedPrUrl: PR_URL,
    linkedPrNumber: 123,
    linkedPrState: 'open',
    linkedPrChecks: 'passed',
    ...overrides
  })
}

test('pr-ci-filters: PR merged ou closed nunca entra em failing, ready ou pending', () => {
  for (const state of ['merged', 'closed', 'MERGED', ' Closed ']) {
    for (const checks of ['failed', 'passed', 'pending', 'failure', 'success']) {
      const item = makeOpenPrItem({ linkedPrState: state, linkedPrChecks: checks })
      assert.equal(classifyItemPrCi(item), 'closed')
      for (const filter of ['failing', 'ready', 'pending', 'no-pr'] as const) {
        assert.equal(matchesPrCiFilter(item, filter), false)
      }
      assert.equal(matchesPrCiFilter(item, 'all'), true)
    }
  }
})

test('pr-ci-filters: item done com PR open e checks failed é closed, não failing nem ready', () => {
  const item = makeOpenPrItem({ status: 'done', linkedPrChecks: 'failed' })
  assert.equal(classifyItemPrCi(item), 'closed')
  assert.equal(matchesPrCiFilter(item, 'failing'), false)
  assert.equal(matchesPrCiFilter(item, 'ready'), false)
  assert.equal(matchesPrCiFilter(item, 'pending'), false)
  assert.equal(matchesPrCiFilter(item, 'no-pr'), false)

  const doneWithoutPr = makeItem({ status: 'done' })
  assert.equal(classifyItemPrCi(doneWithoutPr), 'closed')
})

test('pr-ci-filters: PR draft nunca entra em ready, failing ou pending', () => {
  for (const checks of ['passed', 'success', 'failed', 'failure', 'pending', 'running']) {
    const item = makeOpenPrItem({ linkedPrState: 'draft', linkedPrChecks: checks })
    assert.equal(classifyItemPrCi(item), 'unknown')
    for (const filter of ['ready', 'failing', 'pending', 'no-pr'] as const) {
      assert.equal(matchesPrCiFilter(item, filter), false)
    }
  }
})

test('pr-ci-filters: allowlists estritas de checks — valores desconhecidos viram unknown', () => {
  const unknownChecks: (string | undefined)[] = [
    undefined,
    '',
    '   ',
    'skipped',
    'neutral',
    'cancelled',
    'canceled',
    'weird',
    'unknown',
    'failure pending',
    'passing-ish'
  ]
  for (const checks of unknownChecks) {
    const item = makeOpenPrItem({ linkedPrChecks: checks })
    assert.equal(classifyItemPrCi(item), 'unknown', `checks=${String(checks)}`)
    for (const filter of ['ready', 'failing', 'pending'] as const) {
      assert.equal(matchesPrCiFilter(item, filter), false)
    }
  }
})

test('pr-ci-filters: allowlists completas de failing e pending', () => {
  const failing = ['failure', 'failed', 'failing', 'error', 'timed_out', 'action_required']
  for (const checks of failing) {
    const item = makeOpenPrItem({ linkedPrChecks: checks })
    assert.equal(classifyItemPrCi(item), 'failing', `checks=${checks}`)
    assert.equal(matchesPrCiFilter(item, 'failing'), true)
    assert.equal(matchesPrCiFilter(item, 'ready'), false)
    assert.equal(matchesPrCiFilter(item, 'pending'), false)
  }
  for (const checks of ['FAILED', '  Timed_Out  ', 'ERROR']) {
    assert.equal(classifyItemPrCi(makeOpenPrItem({ linkedPrChecks: checks })), 'failing')
  }

  const pending = ['pending', 'queued', 'in_progress', 'running', 'waiting', 'requested']
  for (const checks of pending) {
    const item = makeOpenPrItem({ linkedPrChecks: checks })
    assert.equal(classifyItemPrCi(item), 'pending', `checks=${checks}`)
    assert.equal(matchesPrCiFilter(item, 'pending'), true)
    assert.equal(matchesPrCiFilter(item, 'ready'), false)
    assert.equal(matchesPrCiFilter(item, 'failing'), false)
  }
  for (const checks of ['PENDING', ' In_Progress ', 'RUNNING']) {
    assert.equal(classifyItemPrCi(makeOpenPrItem({ linkedPrChecks: checks })), 'pending')
  }
})

test('pr-ci-filters: checks failing/pending têm precedência mesmo com status needs-you', () => {
  assert.equal(
    classifyItemPrCi(makeOpenPrItem({ status: 'needs-you', linkedPrChecks: 'failed' })),
    'failing'
  )
  assert.equal(
    classifyItemPrCi(makeOpenPrItem({ status: 'needs-you', linkedPrChecks: 'pending' })),
    'pending'
  )
})

test('pr-ci-filters: open + passed sem linkedPrState (ou vazio) nunca é ready', () => {
  for (const state of [undefined, '', '   ']) {
    const item = makeOpenPrItem({ linkedPrState: state })
    assert.equal(classifyItemPrCi(item), 'unknown')
    assert.equal(matchesPrCiFilter(item, 'ready'), false)
  }
})

test('pr-ci-filters: open + passed com status needs-you nunca é ready', () => {
  const item = makeOpenPrItem({ status: 'needs-you' })
  assert.equal(classifyItemPrCi(item), 'unknown')
  assert.equal(matchesPrCiFilter(item, 'ready'), false)
})

test('pr-ci-filters: open + passed com worker working ativo no item nunca é ready', () => {
  const item = makeOpenPrItem({ number: 7 })
  const bots = [makeBot()]
  const composite = itemCompositeKey(item, bots)

  const byComposite = classifyItemPrCi(item, {
    activeWorkingItemKeys: new Set([composite]),
    bots
  })
  assert.equal(byComposite, 'unknown')

  const withoutBots = classifyItemPrCi(item, {
    activeWorkingItemKeys: new Set(['bot-lead#7'])
  })
  assert.equal(withoutBots, 'unknown')

  const byBotName = classifyItemPrCi(item, {
    activeWorkingItemKeys: new Set(['Lead-Bot#7'])
  })
  assert.equal(byBotName, 'unknown')

  const otherItemKeys = classifyItemPrCi(item, {
    activeWorkingItemKeys: new Set([itemCompositeKey({ ...item, number: 99 }, bots)]),
    bots
  })
  assert.equal(otherItemKeys, 'ready')
})

test('pr-ci-filters: open + passed com worker permissionBlocked nunca é ready', () => {
  const item = makeOpenPrItem({ number: 8 })
  const bots = [makeBot()]
  const composite = itemCompositeKey(item, bots)

  assert.equal(
    classifyItemPrCi(item, {
      permissionBlockedItemKeys: new Set([composite]),
      bots
    }),
    'unknown'
  )
  assert.equal(
    classifyItemPrCi(item, {
      permissionBlockedItemKeys: new Set(['bot-lead#8'])
    }),
    'unknown'
  )
  assert.equal(
    classifyItemPrCi(item, {
      permissionBlockedItemKeys: new Set(['Lead-Bot#8'])
    }),
    'unknown'
  )
})

test('pr-ci-filters: open + passed com lastWorkerState ativo ou bloqueado nunca é ready', () => {
  for (const lastWorkerState of ['working', 'reviewing', 'permission', 'blocked', ' WORKING ']) {
    const item = makeOpenPrItem({ lastWorkerState })
    assert.equal(classifyItemPrCi(item), 'unknown', `lastWorkerState=${lastWorkerState}`)
    assert.equal(matchesPrCiFilter(item, 'ready'), false)
  }
  for (const lastWorkerState of ['succeeded', 'failed', 'waiting', '', undefined]) {
    const item = makeOpenPrItem({ lastWorkerState })
    assert.equal(classifyItemPrCi(item), 'ready', `lastWorkerState=${String(lastWorkerState)}`)
  }
})

test('pr-ci-filters: sinais de conflito ou mudanças solicitadas bloqueiam ready em todos os campos', () => {
  const phrases = [
    'merge conflict',
    'Conflito de merge',
    'conflito',
    'changes requested',
    'mudanças solicitadas',
    'alterações solicitadas',
    'não mergeável',
    'NÃO MERGEÁVEL',
    'nao mergeavel',
    'not mergeable'
  ]
  const fields = ['waitText', 'fullWaitText', 'waitingReason', 'question'] as const
  for (const field of fields) {
    for (const phrase of phrases) {
      const item = makeOpenPrItem({ [field]: `Aguardando revisão: ${phrase}.` })
      assert.equal(classifyItemPrCi(item), 'unknown', `${field}=${phrase}`)
      assert.equal(matchesPrCiFilter(item, 'ready'), false)
    }
  }
})

test('pr-ci-filters: open/opened + passing e sem bloqueios entra em ready', () => {
  const states = ['open', 'opened', ' OPEN ', 'Opened']
  const checks = ['success', 'succeeded', 'passed', 'passing', ' PASSED ']
  for (const linkedPrState of states) {
    for (const linkedPrChecks of checks) {
      const item = makeOpenPrItem({ linkedPrState, linkedPrChecks })
      assert.equal(classifyItemPrCi(item), 'ready', `${linkedPrState}/${linkedPrChecks}`)
      assert.equal(matchesPrCiFilter(item, 'ready'), true)
      assert.equal(matchesPrCiFilter(item, 'failing'), false)
      assert.equal(matchesPrCiFilter(item, 'pending'), false)
      assert.equal(matchesPrCiFilter(item, 'no-pr'), false)
      assert.equal(matchesPrCiFilter(item, 'all'), true)
    }
  }
  const withText = makeOpenPrItem({ waitText: 'CI verde, aguardando merge' })
  assert.equal(classifyItemPrCi(withText), 'ready')
})

test('pr-ci-filters: item aberto sem PR válido é no-pr', () => {
  const noPr = makeItem({ status: 'in-progress' })
  assert.equal(classifyItemPrCi(noPr), 'no-pr')
  assert.equal(matchesPrCiFilter(noPr, 'no-pr'), true)
  assert.equal(matchesPrCiFilter(noPr, 'ready'), false)

  const invalidUrlOnly = makeOpenPrItem({ linkedPrUrl: 'not-a-url', linkedPrNumber: undefined })
  assert.equal(classifyItemPrCi(invalidUrlOnly), 'no-pr')

  const blankUrlOnly = makeOpenPrItem({ linkedPrUrl: '   ', linkedPrNumber: undefined })
  assert.equal(classifyItemPrCi(blankUrlOnly), 'no-pr')

  const invalidUrlWithNumber = makeOpenPrItem({ linkedPrUrl: 'not-a-url', linkedPrNumber: 123 })
  assert.equal(classifyItemPrCi(invalidUrlWithNumber), 'unknown')

  const numberOnlyPending = makeOpenPrItem({
    linkedPrUrl: undefined,
    linkedPrNumber: 123,
    linkedPrChecks: 'running'
  })
  assert.equal(classifyItemPrCi(numberOnlyPending), 'pending')
})

test('pr-ci-filters: matchesPrCiFilter e countPrCiFilters contam corretamente', () => {
  const failing = makeOpenPrItem({ number: 1, linkedPrChecks: 'failed' })
  const ready = makeOpenPrItem({ number: 2, linkedPrChecks: 'passed' })
  const pending = makeOpenPrItem({ number: 3, linkedPrChecks: 'running' })
  const noPr = makeItem({ number: 4 })
  const closed = makeOpenPrItem({ number: 5, linkedPrState: 'merged', linkedPrChecks: 'failed' })
  const done = makeOpenPrItem({ number: 6, status: 'done', linkedPrChecks: 'passed' })
  const draft = makeOpenPrItem({ number: 7, linkedPrState: 'draft', linkedPrChecks: 'passed' })
  const unknown = makeOpenPrItem({ number: 8, linkedPrChecks: 'skipped' })
  const items = [failing, ready, pending, noPr, closed, done, draft, unknown]

  assert.deepEqual(countPrCiFilters(items), {
    all: 8,
    failing: 1,
    ready: 1,
    pending: 1,
    'no-pr': 1
  })

  for (const item of items) {
    assert.equal(matchesPrCiFilter(item, 'all'), true)
  }
  assert.equal(matchesPrCiFilter(failing, 'failing'), true)
  assert.equal(matchesPrCiFilter(ready, 'ready'), true)
  assert.equal(matchesPrCiFilter(pending, 'pending'), true)
  assert.equal(matchesPrCiFilter(noPr, 'no-pr'), true)

  for (const filter of ['failing', 'ready', 'pending', 'no-pr'] as PrCiFilter[]) {
    for (const item of items) {
      assert.equal(
        matchesPrCiFilter(item, filter),
        classifyItemPrCi(item) === filter,
        `item ${item.number} filtro ${filter}`
      )
    }
  }
  for (const item of [closed, done, draft, unknown]) {
    for (const filter of ['failing', 'ready', 'pending', 'no-pr'] as const) {
      assert.equal(matchesPrCiFilter(item, filter), false)
    }
  }
})

test('pr-ci-filters: buildPrCiContext deriva activeWorkingItemKeys e permissionBlockedItemKeys', () => {
  const items = [
    makeOpenPrItem({ number: 10 }),
    makeOpenPrItem({ number: 11 }),
    makeOpenPrItem({ number: 12 }),
    makeOpenPrItem({ number: 13, linkedDispatches: ['ctx_dispatch_active'] }),
    makeOpenPrItem({ number: 14, linkedDispatches: ['ctx_dispatch_permission'] }),
    makeOpenPrItem({ number: 15 })
  ]
  const bot = makeBot({
    id: 'bot-lead',
    name: 'Lead-Bot',
    activeWorkers: [
      makeWorker({ dispatchId: 'ctx_w10', itemNumber: 10, state: 'working' }),
      makeWorker({
        dispatchId: 'ctx_w11',
        itemNumber: 11,
        state: 'working',
        permissionBlocked: true
      }),
      makeWorker({ dispatchId: 'ctx_w12', itemNumber: 12, state: 'waiting' }),
      makeWorker({ dispatchId: 'ctx_dispatch_active', itemNumber: undefined, state: 'working' }),
      makeWorker({
        dispatchId: 'ctx_dispatch_permission',
        itemNumber: undefined,
        state: 'waiting',
        permissionBlocked: true
      }),
      makeWorker({ dispatchId: 'ctx_w15', itemNumber: 15, state: 'failed' })
    ]
  })
  const bots = [bot]
  const ctx = buildPrCiContext(bots, items)
  const active = ctx.activeWorkingItemKeys
  const blocked = ctx.permissionBlockedItemKeys
  assert.ok(active)
  assert.ok(blocked)
  assert.equal(ctx.bots, bots)

  for (const index of [0, 3]) {
    const item = items[index]
    const keys = [itemCompositeKey(item, bots), `${item.ownerBotId}#${item.number}`, `${item.ownerBotName}#${item.number}`]
    for (const key of keys) {
      assert.equal(active.has(key), true, `active deveria conter ${key}`)
      assert.equal(blocked.has(key), false, `blocked não deveria conter ${key}`)
    }
  }

  for (const index of [1, 4]) {
    const item = items[index]
    const keys = [itemCompositeKey(item, bots), `${item.ownerBotId}#${item.number}`, `${item.ownerBotName}#${item.number}`]
    for (const key of keys) {
      assert.equal(blocked.has(key), true, `blocked deveria conter ${key}`)
      assert.equal(active.has(key), false, `active não deveria conter ${key}`)
    }
  }

  for (const index of [2, 5]) {
    const item = items[index]
    const keys = [itemCompositeKey(item, bots), `${item.ownerBotId}#${item.number}`, `${item.ownerBotName}#${item.number}`]
    for (const key of keys) {
      assert.equal(active.has(key), false, `active não deveria conter ${key}`)
      assert.equal(blocked.has(key), false, `blocked não deveria conter ${key}`)
    }
  }

  for (const index of [0, 1, 3, 4]) {
    assert.equal(classifyItemPrCi(items[index], ctx), 'unknown')
    assert.equal(matchesPrCiFilter(items[index], 'ready', ctx), false)
  }
  for (const index of [2, 5]) {
    assert.equal(classifyItemPrCi(items[index], ctx), 'ready')
    assert.equal(matchesPrCiFilter(items[index], 'ready', ctx), true)
  }
})

test('pr-ci-filters: buildPrCiContext sem items ainda usa itemNumber dos activeWorkers', () => {
  const bot = makeBot({
    activeWorkers: [
      makeWorker({ dispatchId: 'ctx_w20', itemNumber: 20, state: 'working' }),
      makeWorker({ dispatchId: 'ctx_w21', itemNumber: 21, state: 'working', permissionBlocked: true })
    ]
  })
  const bots = [bot]
  const ctx = buildPrCiContext(bots)
  const active = ctx.activeWorkingItemKeys
  const blocked = ctx.permissionBlockedItemKeys
  assert.ok(active)
  assert.ok(blocked)

  const item20 = makeOpenPrItem({ number: 20 })
  const composite20 = itemCompositeKey(item20, bots)
  assert.equal(active.has(composite20), true)
  assert.equal(active.has('bot-lead#20'), true)
  assert.equal(classifyItemPrCi(item20, ctx), 'unknown')

  const item21 = makeOpenPrItem({ number: 21 })
  const composite21 = itemCompositeKey(item21, bots)
  assert.equal(blocked.has(composite21), true)
  assert.equal(blocked.has('bot-lead#21'), true)
  assert.equal(active.has(composite21), false)
  assert.equal(classifyItemPrCi(item21, ctx), 'unknown')

  const item22 = makeOpenPrItem({ number: 22 })
  assert.equal(classifyItemPrCi(item22, ctx), 'ready')
})

test('pr-ci-filters: prChecksUrlFor aceita apenas pull request canônico do GitHub https', () => {
  assert.equal(
    prChecksUrlFor('https://github.com/owner/repo/pull/123'),
    'https://github.com/owner/repo/pull/123/checks'
  )
  assert.equal(
    prChecksUrlFor('https://github.com/owner/repo/pull/123/'),
    'https://github.com/owner/repo/pull/123/checks'
  )
  assert.equal(
    prChecksUrlFor('  https://github.com/owner/repo/pull/123  '),
    'https://github.com/owner/repo/pull/123/checks'
  )
  assert.equal(
    prChecksUrlFor('https://github.com/my-org_1/my.repo-name_2/pull/456'),
    'https://github.com/my-org_1/my.repo-name_2/pull/456/checks'
  )

  const rejected: (string | null | undefined)[] = [
    undefined,
    null,
    '',
    '   ',
    'https://gitlab.com/owner/repo/pull/123',
    'https://bitbucket.org/owner/repo/pull/123',
    'http://github.com/owner/repo/pull/123',
    'javascript:alert(1)',
    'https://github.com/owner/repo/pull/123?w=1',
    'https://github.com/owner/repo/pull/123#discussion',
    'https://github.com/owner/repo/pull/123/files',
    'https://github.com/owner/repo/pull/123/commits',
    'https://github.com/owner/repo/issues/123',
    'https://github.com/owner/repo/pull/123//',
    'https://github.com/owner/../pull/123',
    'https://github.com/../repo/pull/123',
    'https://github.com/owner/repo/pull/abc',
    'github.com/owner/repo/pull/123'
  ]
  for (const url of rejected) {
    assert.equal(prChecksUrlFor(url), null, `URL deveria ser rejeitada: ${String(url)}`)
  }
})

test('pr-ci-filters: PR MERGED nunca mantem checks pendentes residuais; PR aberto preserva falha real', () => {
  const mergedPending = resolvePrChecksDisplay('MERGED', 'pending')
  assert.equal(mergedPending.merged, true)
  assert.equal(mergedPending.health, 'passed')
  assert.equal(mergedPending.normalizedPending, true)
  assert.equal(mergedPending.rawChecks, 'pending')

  const mergedEmpty = resolvePrChecksDisplay('merged', '')
  assert.equal(mergedEmpty.merged, true)
  assert.equal(mergedEmpty.health, 'passed')
  assert.equal(mergedEmpty.normalizedPending, false)

  const mergedFailure = resolvePrChecksDisplay('merged', 'failure')
  assert.equal(mergedFailure.health, 'failing')

  const openFailure = resolvePrChecksDisplay('open', 'FAILURE')
  assert.equal(openFailure.health, 'failing')
  assert.equal(openFailure.normalizedPending, false)

  const openPending = resolvePrChecksDisplay('open', 'pending')
  assert.equal(openPending.health, 'pending')

  const closedPending = resolvePrChecksDisplay('closed', 'pending')
  assert.equal(closedPending.health, 'none')
  assert.equal(closedPending.normalizedPending, true)

  const openPassed = resolveItemPrChecksDisplay(
    makeOpenPrItem({ linkedPrChecks: 'success', linkedPrState: 'open' })
  )
  assert.equal(openPassed.health, 'passed')
  const openFailed = resolveItemPrChecksDisplay(
    makeOpenPrItem({ linkedPrChecks: 'failure', linkedPrState: 'open' })
  )
  assert.equal(openFailed.health, 'failing')
})
