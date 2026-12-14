// Testes unitários das funções puras de filtro de bots e reordenação/persistência.
import { assert, test } from 'orca/testing'
import {
  applyBotOrder,
  BOT_ORDER_STORAGE_KEY,
  clearSavedBotOrder,
  countBotStateFilters,
  filterBotsByState,
  hasCustomBotOrder,
  isBotNonIdle,
  isBotWaitingReview,
  isBotWorking,
  loadSavedBotOrder,
  reorderBotIds,
  resolveDropSide,
  saveBotOrder,
  type StorageLike
} from './bot-view'
import type { BotNode, TaskFlowItem, WorkerExecution } from '../types'

function bot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.folder ?? overrides.id,
    roleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · DeepSeek V4.1 Flash',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function worker(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
  return {
    taskId: 'task-1',
    parentBotId: 'bot-1',
    parentBotName: 'Frontend-3D',
    parentBotAvatar: { kind: 'fallback', src: null },
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go',
    host: 'Xeon',
    workspaceLabel: 'feat/test',
    state: 'working',
    startedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function item(overrides: Partial<TaskFlowItem> & { number: number; title: string }): TaskFlowItem {
  return {
    ownerBotId: 'bot-1',
    ownerBotName: 'Frontend-3D',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function memoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map<string, string>(Object.entries(initial))
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value)
    },
    removeItem: (key) => {
      store.delete(key)
    }
  }
}

const idleBot = bot({ id: 'b-idle', name: 'IdleBot', liveState: 'idle' })

const workingBot = bot({
  id: 'b-work',
  name: 'WorkingBot',
  liveState: 'working',
  openItemsCount: 1,
  activeWorkers: [worker({ dispatchId: 'd-work', parentBotId: 'b-work', state: 'working' })]
})

const sessionBot = bot({
  id: 'b-session',
  name: 'SessionBot',
  liveState: 'working',
  activeWorkers: [
    worker({
      dispatchId: 'session:b-session:chat-1',
      parentBotId: 'b-session',
      kind: 'session',
      state: 'working'
    })
  ]
})

const permissionBot = bot({
  id: 'b-perm',
  name: 'PermissionBot',
  liveState: 'waiting',
  activeWorkers: [
    worker({
      dispatchId: 'd-perm',
      parentBotId: 'b-perm',
      state: 'waiting',
      permissionBlocked: true,
      attentionCategories: ['permission']
    })
  ]
})

const reviewingBot = bot({
  id: 'b-rev',
  name: 'ReviewingBot',
  liveState: 'reviewing',
  openItemsCount: 1
})

const needsYouBot = bot({
  id: 'b-needs',
  name: 'NeedsYouBot',
  liveState: 'needs-you',
  needsYouCount: 1,
  openItemsCount: 1
})

const waitingBot = bot({
  id: 'b-wait',
  name: 'WaitingBot',
  liveState: 'waiting',
  openItemsCount: 1
})

const queuedBot = bot({
  id: 'b-queued',
  name: 'QueuedBot',
  liveState: 'idle',
  openItemsCount: 1
})

const blockedItemOnlyBot = bot({
  id: 'b-blocked',
  name: 'BlockedBot',
  liveState: 'idle',
  openItemsCount: 1
})

const itemsFixture: TaskFlowItem[] = [
  item({ number: 1, ownerBotId: 'b-work', title: 'Trabalhando', status: 'in-progress' }),
  item({
    number: 2,
    ownerBotId: 'b-rev',
    title: 'Em revisão',
    status: 'reviewing',
    nextStepLabel: 'Validando retorno do worker (revisão do bot estratégico)'
  }),
  item({
    number: 3,
    ownerBotId: 'b-needs',
    title: 'Decisão',
    status: 'needs-you',
    nextStepLabel: 'Aguardando decisão do Athos'
  }),
  item({
    number: 4,
    ownerBotId: 'b-wait',
    title: 'CI',
    status: 'waiting',
    nextStepLabel: 'Aguardando CI'
  }),
  item({
    number: 5,
    ownerBotId: 'b-queued',
    title: 'Na fila',
    status: 'planned',
    nextStepLabel: 'Na fila — aguardando início'
  }),
  item({
    number: 6,
    ownerBotId: 'b-blocked',
    title: 'Falha worker',
    status: 'blocked',
    nextStepLabel: 'Bloqueado: revisar falha do worker'
  }),
  item({
    number: 7,
    ownerBotId: 'b-idle',
    title: 'Antigo concluído',
    status: 'done',
    nextStepLabel: 'Concluído'
  })
]

const allBots = [
  idleBot,
  workingBot,
  sessionBot,
  permissionBot,
  reviewingBot,
  needsYouBot,
  waitingBot,
  queuedBot,
  blockedItemOnlyBot
]

test('filtro Trabalhando seleciona apenas bots com execução ou sessão viva sem permissão travada', () => {
  const working = filterBotsByState(allBots, itemsFixture, 'working').map((b) => b.id)
  assert.deepEqual(working, ['b-work', 'b-session'])
  assert.equal(isBotWorking(permissionBot), false)
  assert.equal(isBotWorking(idleBot), false)
  assert.equal(isBotWorking(reviewingBot), false)
  assert.equal(isBotWorking(needsYouBot), false)
})

test('worker com permissionBlocked ou sessão waiting não conta como Trabalhando', () => {
  const blockedWorkerBot = bot({
    id: 'b-blocked-worker',
    name: 'BlockedWorkerBot',
    liveState: 'waiting',
    activeWorkers: [
      worker({
        dispatchId: 'd-blocked-worker',
        parentBotId: 'b-blocked-worker',
        state: 'working',
        permissionBlocked: true
      })
    ]
  })
  const waitingSessionBot = bot({
    id: 'b-wait-session',
    name: 'WaitingSessionBot',
    liveState: 'waiting',
    activeWorkers: [
      worker({
        dispatchId: 'session:b-wait-session:chat-2',
        parentBotId: 'b-wait-session',
        kind: 'session',
        state: 'waiting'
      })
    ]
  })
  assert.equal(isBotWorking(blockedWorkerBot), false)
  assert.equal(isBotWorking(waitingSessionBot), false)
})

test('filtro Trabalhando inclui bot needs-you quando ele também tem sessão/worker executando', () => {
  const dualBot = bot({
    id: 'b-dual',
    name: 'DualBot',
    liveState: 'needs-you',
    needsYouCount: 1,
    openItemsCount: 1,
    activeWorkers: [worker({ dispatchId: 's-1', parentBotId: 'b-dual', kind: 'session', state: 'working' })]
  })
  assert.equal(isBotWorking(dualBot), true)
  assert.equal(isBotWaitingReview(dualBot, []), true)
})

test('filtro Aguardando revisão seleciona reviewing, waiting, needs-you e permissão, excluindo itens bloqueados', () => {
  const waitingReview = filterBotsByState(allBots, itemsFixture, 'waiting-review').map((b) => b.id)
  assert.deepEqual(waitingReview, ['b-perm', 'b-rev', 'b-needs', 'b-wait'])
  assert.equal(isBotWaitingReview(blockedItemOnlyBot, itemsFixture), false)
  assert.equal(isBotWaitingReview(idleBot, itemsFixture), false)
  assert.equal(isBotWaitingReview(workingBot, itemsFixture), false)
  assert.equal(isBotWaitingReview(queuedBot, itemsFixture), false)
})

test('filtro Não ociosos exclui apenas bots ociosos sem fila ou próximo passo ativo', () => {
  const nonIdle = filterBotsByState(allBots, itemsFixture, 'non-idle').map((b) => b.id)
  assert.deepEqual(nonIdle, [
    'b-work',
    'b-session',
    'b-perm',
    'b-rev',
    'b-needs',
    'b-wait',
    'b-queued',
    'b-blocked'
  ])
  assert.equal(isBotNonIdle(idleBot, itemsFixture), false)
  assert.equal(isBotNonIdle(queuedBot, itemsFixture), true)
})

test('countBotStateFilters e filtro Todos preservam contagem exata', () => {
  const counts = countBotStateFilters(allBots, itemsFixture)
  assert.deepEqual(counts, {
    all: 9,
    working: 2,
    'waiting-review': 4,
    'non-idle': 8
  })
  assert.equal(filterBotsByState(allBots, itemsFixture, 'all').length, 9)
})

test('applyBotOrder aplica ordem salva, ignora bots removidos e anexa bots novos ao fim', () => {
  const current = [
    bot({ id: 'a', name: 'A' }),
    bot({ id: 'b', name: 'B' }),
    bot({ id: 'c', name: 'C' }),
    bot({ id: 'd', name: 'D' })
  ]
  const ordered = applyBotOrder(current, ['c', 'removido-1', 'a', 'c', 'removido-2'])
  assert.deepEqual(
    ordered.map((b) => b.id),
    ['c', 'a', 'b', 'd']
  )
  assert.equal(hasCustomBotOrder(current, ['c', 'a']), true)
  assert.equal(hasCustomBotOrder(current, ['removido-1']), false)
})

test('reorderBotIds move cards para frente e para trás no grid sem no-ops nem quebra', () => {
  const base = ['a', 'b', 'c', 'd']
  // Arrastando para frente: A sobre B assume o lugar de B -> [b, a, c, d]
  assert.deepEqual(reorderBotIds(base, 'a', 'b'), ['b', 'a', 'c', 'd'])
  assert.equal(resolveDropSide(base, 'a', 'b'), 'after')

  // Arrastando para trás: D sobre A vai para antes de A -> [d, a, b, c]
  assert.deepEqual(reorderBotIds(base, 'd', 'a'), ['d', 'a', 'b', 'c'])
  assert.equal(resolveDropSide(base, 'd', 'a'), 'before')

  // Posicionamento explícito e casos inválidos
  assert.deepEqual(reorderBotIds(base, 'c', 'b', 'after'), ['a', 'b', 'c', 'd'])
  assert.deepEqual(reorderBotIds(base, 'a', 'a'), base)
  assert.deepEqual(reorderBotIds(base, 'inexistente', 'b'), base)
  assert.equal(resolveDropSide(base, 'a', 'a'), null)
})

test('persistência da ordem em storage versionado trata ausência, bloqueio e JSON inválido com segurança', () => {
  assert.deepEqual(loadSavedBotOrder(null), [])
  assert.equal(saveBotOrder(['a', 'b'], null), false)

  const broken: StorageLike = {
    getItem: () => {
      throw new Error('SecurityError')
    },
    setItem: () => {
      throw new Error('QuotaExceededError')
    },
    removeItem: () => {
      throw new Error('SecurityError')
    }
  }
  assert.deepEqual(loadSavedBotOrder(broken), [])
  assert.equal(saveBotOrder(['a', 'b'], broken), false)
  assert.equal(clearSavedBotOrder(broken), false)

  const corrupt = memoryStorage({
    [BOT_ORDER_STORAGE_KEY]: '{"version":99,"order":["a"]}'
  })
  assert.deepEqual(loadSavedBotOrder(corrupt), [])

  const badJson = memoryStorage({ [BOT_ORDER_STORAGE_KEY]: '{invalido' })
  assert.deepEqual(loadSavedBotOrder(badJson), [])

  const ok = memoryStorage()
  assert.equal(saveBotOrder(['bot-2', 'bot-1', 'bot-2', ''], ok), true)
  assert.deepEqual(loadSavedBotOrder(ok), ['bot-2', 'bot-1'])
  assert.equal(clearSavedBotOrder(ok), true)
  assert.deepEqual(loadSavedBotOrder(ok), [])
})
