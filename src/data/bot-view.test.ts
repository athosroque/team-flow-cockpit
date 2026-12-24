// Testes unitários das funções puras de filtro de bots e reordenação/persistência.
import { assert, test } from 'orca/testing'
import {
  applyBotOrder,
  BOT_ORDER_STORAGE_KEY,
  buildHostFilterOptions,
  clearSavedBotOrder,
  collectHostEnvironmentKeys,
  countBotStateFilters,
  DEFAULT_BOT_ORDER_MODE,
  filterBotsByHost,
  filterBotsByState,
  hasCustomBotOrder,
  HOST_FILTER_ALL,
  HOST_FILTER_FALLBACK_LABEL,
  HOST_FILTER_LOCAL_LABEL,
  HOST_FILTER_SSH,
  hostFilterEnvironmentKey,
  isBotNonIdle,
  isBotWaitingReview,
  isBotWorking,
  loadSavedBotMode,
  loadSavedBotOrder,
  matchesBotHostFilter,
  normalizeBotOrderMode,
  normalizeHostEnvironmentKey,
  normalizeHostEnvironmentName,
  normalizeHostFilterValue,
  reorderBotIds,
  resolveBotHostEnvironment,
  resolveDisplayedBots,
  resolveDropSide,
  sanitizeHostFilter,
  saveBotOrder,
  saveBotOrderMode,
  shouldShowResetBotOrder,
  sortBotsByActivity,
  type HostFilterValue,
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
    parentBotName: 'Frontend Bot',
    parentBotAvatar: { kind: 'fallback', src: null },
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go',
    host: 'Remote',
    workspaceLabel: 'feat/test',
    state: 'working',
    startedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function item(overrides: Partial<TaskFlowItem> & { number: number; title: string }): TaskFlowItem {
  return {
    ownerBotId: 'bot-1',
    ownerBotName: 'Frontend Bot',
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
    nextStepLabel: 'Aguardando sua decisão'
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
  assert.equal(isBotWaitingReview(dualBot, []), false)
})

test('filtro Aguardando revisão seleciona reviewing e permissão, sem misturar waiting externo nem needs-you', () => {
  const waitingReview = filterBotsByState(allBots, itemsFixture, 'waiting-review').map((b) => b.id)
  assert.deepEqual(waitingReview, ['b-perm', 'b-rev'])
  assert.equal(isBotWaitingReview(needsYouBot, itemsFixture), false)
  assert.equal(isBotWaitingReview(waitingBot, itemsFixture), false)
  assert.equal(isBotWaitingReview(blockedItemOnlyBot, itemsFixture), false)
  assert.equal(isBotWaitingReview(idleBot, itemsFixture), false)
  assert.equal(isBotWaitingReview(workingBot, itemsFixture), false)
  assert.equal(isBotWaitingReview(queuedBot, itemsFixture), false)

  const externalWaitingWorkerBot = bot({
    id: 'b-wait-worker',
    name: 'WaitWorkerBot',
    liveState: 'idle',
    activeWorkers: [
      worker({
        dispatchId: 'd-wait-worker',
        parentBotId: 'b-wait-worker',
        state: 'waiting'
      })
    ]
  })
  assert.equal(isBotWaitingReview(externalWaitingWorkerBot, []), false)
})

test('filtro Não ociosos exclui bots ociosos com itens planned parados', () => {
  const nonIdle = filterBotsByState(allBots, itemsFixture, 'non-idle').map((b) => b.id)
  assert.deepEqual(nonIdle, [
    'b-work',
    'b-session',
    'b-perm',
    'b-rev',
    'b-needs',
    'b-wait',
    'b-blocked'
  ])
  assert.equal(isBotNonIdle(idleBot, itemsFixture), false)
  assert.equal(isBotNonIdle(queuedBot, itemsFixture), false)
})

test('bot idle com item planned parado não é Não ocioso mesmo com próximo passo customizado', () => {
  const planned = item({
    number: 90,
    ownerBotId: 'b-plan',
    title: 'Planejado',
    status: 'planned',
    nextStepLabel: 'Avançar etapa'
  })
  const planBot = bot({ id: 'b-plan', name: 'PlanBot', liveState: 'idle', openItemsCount: 1 })
  assert.equal(isBotNonIdle(planBot, [planned]), false)
  const waitingItem = item({
    number: 91,
    ownerBotId: 'b-plan',
    title: 'CI',
    status: 'waiting',
    nextStepLabel: 'Aguardando CI'
  })
  assert.equal(isBotNonIdle(planBot, [waitingItem]), true)
  const blockedItem = item({
    number: 92,
    ownerBotId: 'b-plan',
    title: 'Falha',
    status: 'blocked',
    nextStepLabel: 'Bloqueado'
  })
  assert.equal(isBotNonIdle(planBot, [blockedItem]), true)
})

test('countBotStateFilters e filtro Todos preservam contagem exata', () => {
  const counts = countBotStateFilters(allBots, itemsFixture)
  assert.deepEqual(counts, {
    all: 9,
    working: 2,
    'waiting-review': 2,
    'non-idle': 7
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

test('sortBotsByActivity ordena nos 4 níveis: executando, aguardando você, recém-ativos e ociosos por recência', () => {
  const at = (offset: number) => 1_700_000_000_000 + offset * 1000
  const bots = [
    bot({ id: 'b-idle-a', name: 'Idle A', liveState: 'idle' }),
    bot({
      id: 'b-needs-old',
      name: 'Needs old',
      liveState: 'needs-you',
      needsYouCount: 1,
      openItemsCount: 1
    }),
    bot({
      id: 'b-exec-old',
      name: 'Exec old',
      liveState: 'working',
      activeWorkers: [
        worker({
          dispatchId: 'd-exec-old',
          parentBotId: 'b-exec-old',
          state: 'working',
          startedAtMs: at(1),
          lastOutputAtMs: at(2)
        })
      ]
    }),
    bot({
      id: 'b-recent-old',
      name: 'Review old',
      liveState: 'reviewing',
      openItemsCount: 1
    }),
    bot({
      id: 'b-needs-2',
      name: 'Needs 2',
      liveState: 'needs-you',
      needsYouCount: 2,
      openItemsCount: 2
    }),
    bot({
      id: 'b-recent-new',
      name: 'Waiting new',
      liveState: 'waiting',
      openItemsCount: 1
    }),
    bot({
      id: 'b-needs-item',
      name: 'Needs item',
      liveState: 'idle',
      needsYouCount: 0,
      openItemsCount: 1
    }),
    bot({ id: 'b-idle-b', name: 'Idle B', liveState: 'idle' }),
    bot({
      id: 'b-exec-new',
      name: 'Exec new',
      liveState: 'needs-you',
      needsYouCount: 1,
      activeWorkers: [
        worker({
          dispatchId: 'session:b-exec-new:chat',
          parentBotId: 'b-exec-new',
          kind: 'session',
          state: 'working',
          startedAtMs: at(10),
          stateStartedAtMs: at(20)
        })
      ]
    }),
    bot({
      id: 'b-recent-queue',
      name: 'Queued',
      liveState: 'idle',
      openItemsCount: 1
    })
  ]
  const items = [
    item({ number: 1, title: 'Needs old', ownerBotId: 'b-needs-old', status: 'needs-you', updatedAtMs: at(4) }),
    item({ number: 2, title: 'Needs 2a', ownerBotId: 'b-needs-2', status: 'needs-you', updatedAtMs: at(2) }),
    item({ number: 3, title: 'Needs 2b', ownerBotId: 'b-needs-2', status: 'needs-you', updatedAtMs: at(3) }),
    item({ number: 4, title: 'Needs item', ownerBotId: 'b-needs-item', status: 'needs-you', updatedAtMs: at(7) }),
    item({ number: 5, title: 'Review', ownerBotId: 'b-recent-old', status: 'reviewing', updatedAtMs: at(6) }),
    item({ number: 6, title: 'Waiting', ownerBotId: 'b-recent-new', status: 'waiting', updatedAtMs: at(8) }),
    item({ number: 7, title: 'Na fila', ownerBotId: 'b-recent-queue', status: 'planned', nextStepLabel: 'Na fila — aguardando início', updatedAtMs: at(9.5) })
  ]
  const originalIds = bots.map((entry) => entry.id)
  const ordered = sortBotsByActivity(bots, items, ['b-idle-b', 'b-idle-a'])
  assert.deepEqual(
    ordered.map((entry) => entry.id),
    [
      'b-exec-new',
      'b-exec-old',
      'b-needs-2',
      'b-needs-item',
      'b-needs-old',
      'b-recent-new',
      'b-recent-old',
      'b-recent-queue',
      'b-idle-b',
      'b-idle-a'
    ]
  )
  assert.deepEqual(bots.map((entry) => entry.id), originalIds)
})

test('sortBotsByActivity mantém ordem estável entre bots trabalhando simultaneamente quando timestamps de atividade alternam', () => {
  const at = (offset: number) => 1_700_000_000_000 + offset * 1000
  const makeWorking = (id: string, name: string, outputAtMs: number) =>
    bot({
      id,
      name,
      liveState: 'working',
      openItemsCount: 1,
      activeWorkers: [
        worker({
          dispatchId: `d-${id}`,
          parentBotId: id,
          state: 'working',
          startedAtMs: outputAtMs,
          lastOutputAtMs: outputAtMs
        })
      ]
    })
  const idle = bot({ id: 'b-idle', name: 'Bot Ocioso', liveState: 'idle' })
  const expected = ['b-alfa', 'b-beta', 'b-idle']

  const round1 = [
    makeWorking('b-beta', 'Bot Beta', at(20)),
    makeWorking('b-alfa', 'Bot Alfa', at(10)),
    idle
  ]
  const round2 = [
    makeWorking('b-beta', 'Bot Beta', at(10)),
    makeWorking('b-alfa', 'Bot Alfa', at(30)),
    idle
  ]
  const round3 = [
    makeWorking('b-beta', 'Bot Beta', at(40)),
    makeWorking('b-alfa', 'Bot Alfa', at(40)),
    idle
  ]
  const round4 = [
    makeWorking('b-alfa', 'Bot Alfa', at(50)),
    makeWorking('b-beta', 'Bot Beta', at(5)),
    idle
  ]

  for (const snapshot of [round1, round2, round3, round4]) {
    assert.deepEqual(
      sortBotsByActivity(snapshot, []).map((entry) => entry.id),
      expected
    )
  }

  assert.deepEqual(
    sortBotsByActivity(round2, [], ['b-beta', 'b-alfa']).map((entry) => entry.id),
    ['b-beta', 'b-alfa', 'b-idle']
  )
})

test('sortBotsByActivity mantém trabalhando no topo e ociosos por recência com desempate determinístico por nome/id', () => {
  const at = (offset: number) => 1_700_000_000_000 + offset * 1000
  const working = bot({
    id: 'b-work',
    name: 'Zulu Trabalhando',
    liveState: 'working',
    openItemsCount: 1,
    activeWorkers: [
      worker({
        dispatchId: 'd-work',
        parentBotId: 'b-work',
        state: 'working',
        startedAtMs: at(1),
        lastOutputAtMs: at(1)
      })
    ]
  })
  const idleRecente = bot({
    id: 'b-idle-recente',
    name: 'Ocioso Recente',
    liveState: 'idle',
    openItemsCount: 1
  })
  const idleAntigo = bot({
    id: 'b-idle-antigo',
    name: 'Ocioso Antigo',
    liveState: 'idle',
    openItemsCount: 1
  })
  const idleEmpateZ = bot({ id: 'b-idle-z', name: 'Zulu Ocioso', liveState: 'idle' })
  const idleEmpateA = bot({ id: 'b-idle-a', name: 'Alfa Ocioso', liveState: 'idle' })
  const items = [
    item({
      number: 1,
      title: 'Atividade recente',
      ownerBotId: 'b-idle-recente',
      status: 'planned',
      updatedAtMs: at(30)
    }),
    item({
      number: 2,
      title: 'Atividade antiga',
      ownerBotId: 'b-idle-antigo',
      status: 'planned',
      updatedAtMs: at(10)
    })
  ]

  const ordered = sortBotsByActivity(
    [idleEmpateZ, idleAntigo, working, idleEmpateA, idleRecente],
    items
  )
  assert.deepEqual(
    ordered.map((entry) => entry.id),
    ['b-work', 'b-idle-recente', 'b-idle-antigo', 'b-idle-a', 'b-idle-z']
  )
})

test('resolveDisplayedBots em modo Manual preserva a ordem salva independente de atividade e execução', () => {
  const at = (offset: number) => 1_700_000_000_000 + offset * 1000
  const workingAlfa = bot({
    id: 'b-alfa',
    name: 'Bot Alfa',
    liveState: 'working',
    activeWorkers: [
      worker({
        dispatchId: 'd-alfa',
        parentBotId: 'b-alfa',
        state: 'working',
        lastOutputAtMs: at(50)
      })
    ]
  })
  const workingBeta = bot({
    id: 'b-beta',
    name: 'Bot Beta',
    liveState: 'working',
    activeWorkers: [
      worker({
        dispatchId: 'd-beta',
        parentBotId: 'b-beta',
        state: 'working',
        lastOutputAtMs: at(10)
      })
    ]
  })
  const idle = bot({ id: 'b-idle', name: 'Bot Ocioso', liveState: 'idle' })
  const savedOrder = ['b-idle', 'b-beta', 'b-alfa']

  assert.deepEqual(
    resolveDisplayedBots([workingAlfa, workingBeta, idle], [], savedOrder, 'manual').map(
      (entry) => entry.id
    ),
    savedOrder
  )
})

test('resolveDisplayedBots congela ordem visual durante hover e aplica a nova ordenação ao sair', () => {
  const at = (offset: number) => 1_700_000_000_000 + offset * 1000
  const snapshot1 = [
    bot({ id: 'a', name: 'A', liveState: 'idle' }),
    bot({
      id: 'b',
      name: 'B',
      liveState: 'working',
      activeWorkers: [
        worker({
          dispatchId: 'd-b',
          parentBotId: 'b',
          state: 'working',
          startedAtMs: at(10)
        })
      ]
    })
  ]
  assert.deepEqual(
    resolveDisplayedBots(snapshot1, [], [], 'activity').map((entry) => entry.id),
    ['b', 'a']
  )
  const frozen = resolveDisplayedBots(snapshot1, [], [], 'activity').map((entry) => entry.id)
  const snapshot2 = [
    bot({
      id: 'a',
      name: 'A atualizado',
      liveState: 'working',
      activeWorkers: [
        worker({
          dispatchId: 'd-a',
          parentBotId: 'a',
          state: 'working',
          startedAtMs: at(30)
        })
      ]
    }),
    bot({ id: 'b', name: 'B atualizado', liveState: 'idle' }),
    bot({
      id: 'c',
      name: 'C novo',
      liveState: 'working',
      activeWorkers: [
        worker({
          dispatchId: 'd-c',
          parentBotId: 'c',
          state: 'working',
          startedAtMs: at(20)
        })
      ]
    })
  ]
  const whileHovered = resolveDisplayedBots(snapshot2, [], [], 'activity', frozen)
  assert.deepEqual(
    whileHovered.map((entry) => entry.id),
    ['b', 'a', 'c']
  )
  assert.equal(whileHovered[0].name, 'B atualizado')
  assert.equal(whileHovered[1].name, 'A atualizado')
  assert.equal(whileHovered[2].name, 'C novo')
  assert.deepEqual(
    resolveDisplayedBots(snapshot2, [], [], 'activity', null).map((entry) => entry.id),
    ['a', 'c', 'b']
  )
  assert.deepEqual(
    resolveDisplayedBots(snapshot2, [], ['c', 'b', 'a'], 'manual', frozen).map((entry) => entry.id),
    ['c', 'b', 'a']
  )
})

test('shouldShowResetBotOrder só é verdadeiro em modo Manual com ordem alterada', () => {
  const bots = [bot({ id: 'a', name: 'A' }), bot({ id: 'b', name: 'B' })]
  assert.equal(shouldShowResetBotOrder('activity', bots, ['b', 'a']), false)
  assert.equal(shouldShowResetBotOrder('manual', bots, []), false)
  assert.equal(shouldShowResetBotOrder('manual', bots, ['a', 'b']), false)
  assert.equal(shouldShowResetBotOrder('manual', bots, ['b', 'a']), true)
})

test('modo de ordenação persiste junto à ordem no storage versionado com default activity e sem quebrar ordens antigas', () => {
  assert.equal(DEFAULT_BOT_ORDER_MODE, 'activity')
  assert.equal(normalizeBotOrderMode('manual'), 'manual')
  assert.equal(normalizeBotOrderMode('activity'), 'activity')
  assert.equal(normalizeBotOrderMode('invalido'), 'activity')
  assert.equal(normalizeBotOrderMode(undefined), 'activity')

  assert.equal(loadSavedBotMode(null), 'activity')
  assert.equal(saveBotOrderMode('manual', null), false)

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
  assert.equal(loadSavedBotMode(broken), 'activity')
  assert.equal(saveBotOrderMode('manual', broken), false)
  assert.equal(saveBotOrder(['a', 'b'], broken, 'manual'), false)

  const legacy = memoryStorage({
    [BOT_ORDER_STORAGE_KEY]: JSON.stringify({ version: 1, order: ['bot-b', 'bot-a'] })
  })
  assert.deepEqual(loadSavedBotOrder(legacy), ['bot-b', 'bot-a'])
  assert.equal(loadSavedBotMode(legacy), 'activity')

  const invalidMode = memoryStorage({
    [BOT_ORDER_STORAGE_KEY]: JSON.stringify({ version: 1, order: ['bot-b'], mode: 'qualquer' })
  })
  assert.deepEqual(loadSavedBotOrder(invalidMode), ['bot-b'])
  assert.equal(loadSavedBotMode(invalidMode), 'activity')

  const ok = memoryStorage()
  assert.equal(saveBotOrder(['bot-2', 'bot-1'], ok, 'manual'), true)
  assert.equal(loadSavedBotMode(ok), 'manual')
  assert.deepEqual(loadSavedBotOrder(ok), ['bot-2', 'bot-1'])
  assert.equal(saveBotOrderMode('activity', ok), true)
  assert.equal(loadSavedBotMode(ok), 'activity')
  assert.deepEqual(loadSavedBotOrder(ok), ['bot-2', 'bot-1'])
  assert.equal(saveBotOrderMode('manual', ok), true)
  assert.equal(saveBotOrder(['bot-1', 'bot-2'], ok), true)
  assert.equal(loadSavedBotMode(ok), 'manual')
  assert.deepEqual(loadSavedBotOrder(ok), ['bot-1', 'bot-2'])
  assert.equal(clearSavedBotOrder(ok), true)
  assert.equal(loadSavedBotMode(ok), 'manual')
  assert.deepEqual(loadSavedBotOrder(ok), [])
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

test('sortBotsByActivity usa a última atividade real do bot (chats/workers) além dos itens', () => {
  const at = (offset: number) => 1_700_000_000_000 + offset * 1000
  const comChatNovo = bot({
    id: 'b-chat',
    name: 'Chat Novo',
    liveState: 'idle',
    latestChat: { sessionId: 'c1', isHome: false, lastActivityAtMs: at(30) }
  })
  const comLastActivity = bot({
    id: 'b-last',
    name: 'Last Real',
    liveState: 'idle',
    lastActivityAtMs: at(20)
  })
  const comItem = bot({
    id: 'b-item',
    name: 'Item Antigo',
    liveState: 'idle',
    openItemsCount: 1
  })
  const items = [
    item({
      number: 1,
      ownerBotId: 'b-item',
      title: 'Item antigo',
      status: 'planned',
      updatedAtMs: at(10)
    })
  ]
  const ordered = sortBotsByActivity([comItem, comLastActivity, comChatNovo], items)
  assert.deepEqual(ordered.map((entry) => entry.id), ['b-chat', 'b-last', 'b-item'])

  const workerNovo = bot({
    id: 'b-wnew',
    name: 'Worker Novo',
    liveState: 'idle',
    activeWorkers: [
      worker({
        dispatchId: 'd-work-new',
        parentBotId: 'b-wnew',
        state: 'waiting',
        startedAtMs: at(5),
        lastOutputAtMs: at(55)
      })
    ]
  })
  const workerComChat = bot({
    id: 'b-wold',
    name: 'Worker Antigo',
    liveState: 'idle',
    latestChat: { sessionId: 'c2', isHome: true, lastActivityAtMs: at(30) },
    activeWorkers: [
      worker({
        dispatchId: 'd-work-old',
        parentBotId: 'b-wold',
        state: 'waiting',
        startedAtMs: at(5)
      })
    ]
  })
  const orderedByWorker = sortBotsByActivity([workerComChat, workerNovo], [])
  assert.deepEqual(orderedByWorker.map((entry) => entry.id), ['b-wnew', 'b-wold'])
})

// --- Filtro independente de Host / Ambiente (item 157) ----------------------------------

const localHostBot = bot({
  id: 'b-local',
  name: 'Local Bot',
  hostKind: 'local',
  hostId: 'local'
})

const studioWorkingBot = bot({
  id: 'b-studio-work',
  name: 'Studio Working',
  hostKind: 'ssh',
  hostId: 'runtime:studio',
  hostDetail: 'remote-studio',
  hostEnvironment: 'remote-studio',
  liveState: 'working',
  openItemsCount: 1,
  activeWorkers: [
    worker({
      dispatchId: 'd-studio-work',
      parentBotId: 'b-studio-work',
      state: 'working',
      hostKind: 'ssh',
      hostId: 'runtime:studio',
      hostDetail: 'remote-studio'
    })
  ]
})

const studioIdleBot = bot({
  id: 'b-studio-idle',
  name: 'Studio Idle',
  hostKind: 'ssh',
  hostId: 'runtime:studio',
  hostDetail: 'remote-studio',
  hostEnvironment: 'remote-studio',
  liveState: 'reviewing',
  openItemsCount: 1
})

const runnerBot = bot({
  id: 'b-runner',
  name: 'Runner Bot',
  hostKind: 'ssh',
  hostId: 'runtime:eu-runner',
  hostDetail: 'eu-runner',
  hostEnvironment: 'eu-runner',
  liveState: 'waiting',
  openItemsCount: 1
})

const fallbackSshBot = bot({
  id: 'b-fallback-ssh',
  name: 'Fallback SSH Bot',
  hostKind: 'ssh',
  liveState: 'idle'
})

const hostBots = [localHostBot, studioWorkingBot, studioIdleBot, runnerBot, fallbackSshBot]

test('resolveBotHostEnvironment resolve Local, ambiente nomeado do Orca e fallback SSH', () => {
  assert.deepEqual(resolveBotHostEnvironment(localHostBot), {
    hostKind: 'local',
    envKey: null,
    label: HOST_FILTER_LOCAL_LABEL,
    fullLabel: HOST_FILTER_LOCAL_LABEL,
    isFallbackSsh: false
  })
  assert.deepEqual(resolveBotHostEnvironment(bot({ id: 'b-legacy', name: 'Legacy' })), {
    hostKind: 'local',
    envKey: null,
    label: 'Local',
    fullLabel: 'Local',
    isFallbackSsh: false
  })
  assert.deepEqual(resolveBotHostEnvironment(studioWorkingBot), {
    hostKind: 'ssh',
    envKey: 'remote-studio',
    label: 'remote-studio',
    fullLabel: 'SSH · remote-studio',
    isFallbackSsh: false
  })
  assert.deepEqual(resolveBotHostEnvironment(fallbackSshBot), {
    hostKind: 'ssh',
    envKey: null,
    label: HOST_FILTER_FALLBACK_LABEL,
    fullLabel: HOST_FILTER_FALLBACK_LABEL,
    isFallbackSsh: true
  })
  assert.deepEqual(
    resolveBotHostEnvironment(bot({ id: 'b-detail', name: 'Detail', hostKind: 'ssh', hostDetail: 'Studio Lab' })),
    {
      hostKind: 'ssh',
      envKey: 'studio-lab',
      label: 'Studio Lab',
      fullLabel: 'SSH · Studio Lab',
      isFallbackSsh: false
    }
  )
  assert.deepEqual(
    resolveBotHostEnvironment(bot({ id: 'b-runtime', name: 'Runtime', hostKind: 'ssh', hostDetail: 'runtime:paired' })),
    {
      hostKind: 'ssh',
      envKey: 'paired',
      label: 'paired',
      fullLabel: 'SSH · paired',
      isFallbackSsh: false
    }
  )
  assert.deepEqual(
    resolveBotHostEnvironment(bot({ id: 'b-generic', name: 'Generic', hostKind: 'ssh', hostDetail: 'SSH' })),
    {
      hostKind: 'ssh',
      envKey: null,
      label: 'SSH',
      fullLabel: 'SSH',
      isFallbackSsh: true
    }
  )
  assert.deepEqual(
    resolveBotHostEnvironment(bot({ id: 'b-inferred', name: 'Inferred', hostId: 'runtime:abc' })),
    {
      hostKind: 'ssh',
      envKey: null,
      label: 'SSH',
      fullLabel: 'SSH',
      isFallbackSsh: true
    }
  )
  assert.equal(resolveBotHostEnvironment(bot({ id: 'b-local-detail', name: 'Local Detail', hostKind: 'local', hostDetail: 'remote-studio' })).label, 'Local')
})

test('normalização de nome/chave/filtro de host é estável e nunca depende de IDs privados', () => {
  assert.equal(normalizeHostEnvironmentName('  Remote   Studio  '), 'Remote Studio')
  assert.equal(normalizeHostEnvironmentName('runtime:paired-env'), 'paired-env')
  assert.equal(normalizeHostEnvironmentName('ssh:paired-env'), 'paired-env')
  assert.equal(normalizeHostEnvironmentName('local'), null)
  assert.equal(normalizeHostEnvironmentName('SSH'), null)
  assert.equal(normalizeHostEnvironmentName('   '), null)
  assert.equal(normalizeHostEnvironmentName(null), null)
  assert.equal(normalizeHostEnvironmentKey(' Remote Studio '), 'remote-studio')
  assert.equal(normalizeHostEnvironmentKey('SÃO PAULO'), 'sao-paulo')
  assert.equal(normalizeHostEnvironmentKey('local'), null)

  assert.equal(normalizeHostFilterValue('all'), 'all')
  assert.equal(normalizeHostFilterValue('LOCAL'), 'local')
  assert.equal(normalizeHostFilterValue('SSH'), 'ssh')
  assert.equal(normalizeHostFilterValue('env:Remote Studio'), 'env:remote-studio')
  assert.equal(normalizeHostFilterValue('env:'), 'all')
  assert.equal(normalizeHostFilterValue('env:local'), 'all')
  assert.equal(normalizeHostFilterValue('desconhecido'), 'all')
  assert.equal(normalizeHostFilterValue(null), 'all')
  assert.equal(hostFilterEnvironmentKey('env:remote-studio'), 'remote-studio')
  assert.equal(hostFilterEnvironmentKey('ssh'), null)
  assert.equal(hostFilterEnvironmentKey('all'), null)
})

test('matchesBotHostFilter e filterBotsByHost separam local, todos remotos e cada ambiente nomeado', () => {
  assert.deepEqual(
    filterBotsByHost(hostBots, HOST_FILTER_ALL).map((entry) => entry.id),
    ['b-local', 'b-studio-work', 'b-studio-idle', 'b-runner', 'b-fallback-ssh']
  )
  assert.deepEqual(
    filterBotsByHost(hostBots, 'local').map((entry) => entry.id),
    ['b-local']
  )
  assert.deepEqual(
    filterBotsByHost(hostBots, 'ssh').map((entry) => entry.id),
    ['b-studio-work', 'b-studio-idle', 'b-runner', 'b-fallback-ssh']
  )
  assert.deepEqual(
    filterBotsByHost(hostBots, 'env:remote-studio').map((entry) => entry.id),
    ['b-studio-work', 'b-studio-idle']
  )
  assert.deepEqual(
    filterBotsByHost(hostBots, 'env:eu-runner').map((entry) => entry.id),
    ['b-runner']
  )
  assert.equal(matchesBotHostFilter(fallbackSshBot, 'env:remote-studio'), false)
  assert.equal(matchesBotHostFilter(studioWorkingBot, 'env:remote-studio'), true)
  assert.equal(matchesBotHostFilter(localHostBot, 'ssh'), false)
  assert.equal(matchesBotHostFilter(fallbackSshBot, 'ssh'), true)
  assert.equal(matchesBotHostFilter(localHostBot, 'env:local'), true, 'filtro inválido normaliza para all')
  const originalIds = hostBots.map((entry) => entry.id)
  filterBotsByHost(hostBots, 'env:remote-studio')
  assert.deepEqual(hostBots.map((entry) => entry.id), originalIds, 'filtro não muta a entrada')
})

test('buildHostFilterOptions descobre ambientes em allBots e calcula contagens sobre scopedBots', () => {
  const scoped = [localHostBot, studioWorkingBot, fallbackSshBot]
  const result = buildHostFilterOptions(hostBots, scoped)
  assert.equal(result.onlyLocal, false)
  assert.equal(result.hasRemoteBots, true)
  assert.equal(result.hasFallbackSsh, true)
  assert.equal(result.environmentCount, 2)
  assert.equal(result.totalCount, 3)
  assert.equal(result.localCount, 1)
  assert.equal(result.sshCount, 2)
  assert.deepEqual(
    result.options.map((option) => [option.value, option.label, option.count]),
    [
      ['all', 'Todos', 3],
      ['local', 'Local', 1],
      ['env:remote-studio', 'remote-studio', 1],
      ['env:eu-runner', 'eu-runner', 0],
      ['ssh', 'SSH', 2]
    ]
  )
  assert.equal(result.options[2].hostKind, 'ssh')
  assert.equal(result.options[2].fullLabel, 'SSH · remote-studio')
  assert.equal(result.options[4].isFallbackSsh, true)

  const repeated = buildHostFilterOptions(hostBots, scoped)
  assert.deepEqual(repeated, result, 'ordem das opções é determinística')

  const fullScope = buildHostFilterOptions(hostBots, hostBots)
  assert.deepEqual(
    fullScope.options.map((option) => [option.value, option.count]),
    [
      ['all', 5],
      ['local', 1],
      ['env:remote-studio', 2],
      ['env:eu-runner', 1],
      ['ssh', 4]
    ]
  )
})

test('buildHostFilterOptions: só locais, só remotos nomeados e lista vazia', () => {
  const onlyLocal = buildHostFilterOptions([localHostBot, idleBot], [localHostBot])
  assert.equal(onlyLocal.onlyLocal, true)
  assert.equal(onlyLocal.hasRemoteBots, false)
  assert.equal(onlyLocal.hasFallbackSsh, false)
  assert.equal(onlyLocal.environmentCount, 0)
  assert.equal(onlyLocal.sshCount, 0)
  assert.deepEqual(
    onlyLocal.options.map((option) => [option.value, option.count]),
    [
      ['all', 1],
      ['local', 1]
    ]
  )

  const namedOnly = buildHostFilterOptions([studioWorkingBot, runnerBot], [runnerBot])
  assert.equal(namedOnly.onlyLocal, false)
  assert.equal(namedOnly.hasFallbackSsh, false)
  assert.deepEqual(
    namedOnly.options.map((option) => option.value),
    ['all', 'local', 'env:remote-studio', 'env:eu-runner']
  )
  assert.equal(namedOnly.localCount, 0, 'Local aparece com 0 quando há ambiente remoto')
  assert.equal(namedOnly.sshCount, 1)

  const empty = buildHostFilterOptions([], [])
  assert.equal(empty.onlyLocal, true)
  assert.deepEqual(
    empty.options.map((option) => [option.value, option.count]),
    [['all', 0]]
  )
})

test('sanitizeHostFilter mantém env existente e cai para all quando o ambiente desaparece', () => {
  assert.equal(sanitizeHostFilter('env:remote-studio', hostBots), 'env:remote-studio')
  assert.equal(sanitizeHostFilter('env:Remote Studio', hostBots), 'env:remote-studio')
  assert.equal(sanitizeHostFilter('env:gpu-cloud', hostBots), 'all')
  assert.equal(sanitizeHostFilter('env:remote-studio', [localHostBot]), 'all')
  assert.equal(sanitizeHostFilter('local', []), 'local')
  assert.equal(sanitizeHostFilter('ssh', [localHostBot]), 'ssh')
  assert.equal(sanitizeHostFilter('invalido', hostBots), 'all')
  assert.deepEqual(collectHostEnvironmentKeys(hostBots), ['remote-studio', 'eu-runner'])
})

test('hostFilter compõe via AND com estado, recorte de motor/quick e não altera ordenação', () => {
  const at = (offset: number) => 1_700_000_000_000 + offset * 1000
  const items = [
    item({ number: 1, ownerBotId: 'b-studio-work', title: 'Executando', status: 'in-progress', updatedAtMs: at(10) }),
    item({ number: 2, ownerBotId: 'b-studio-idle', title: 'Revisão', status: 'reviewing', updatedAtMs: at(20) }),
    item({ number: 3, ownerBotId: 'b-runner', title: 'Aguardando', status: 'waiting', updatedAtMs: at(30) }),
    item({ number: 4, ownerBotId: 'b-local', title: 'Local', status: 'planned', updatedAtMs: at(40) })
  ]
  const workingState = filterBotsByState(hostBots, items, 'working')
  assert.deepEqual(workingState.map((entry) => entry.id), ['b-studio-work'])
  assert.deepEqual(
    filterBotsByHost(workingState, 'env:remote-studio').map((entry) => entry.id),
    ['b-studio-work']
  )
  assert.deepEqual(
    filterBotsByHost(workingState, 'env:eu-runner').map((entry) => entry.id),
    []
  )
  assert.deepEqual(
    filterBotsByHost(filterBotsByState(hostBots, items, 'waiting-review'), 'local').map((entry) => entry.id),
    []
  )
  assert.deepEqual(
    filterBotsByHost(filterBotsByState(hostBots, items, 'non-idle'), 'env:remote-studio').map((entry) => entry.id),
    ['b-studio-work', 'b-studio-idle']
  )
  assert.deepEqual(
    filterBotsByHost(filterBotsByState(hostBots, items, 'non-idle'), 'env:eu-runner').map((entry) => entry.id),
    ['b-runner']
  )

  // Recorte equivalente a engineFilter/quickFilter aplicado antes do hostFilter.
  const engineScoped = hostBots.filter((entry) => entry.agent === 'opencode')
  const stateScoped = filterBotsByState(engineScoped, items, 'non-idle')
  const options = buildHostFilterOptions(hostBots, stateScoped)
  assert.deepEqual(
    options.options.map((option) => [option.value, option.count]),
    [
      ['all', 3],
      ['local', 0],
      ['env:remote-studio', 2],
      ['env:eu-runner', 1],
      ['ssh', 3]
    ]
  )
  assert.deepEqual(
    filterBotsByHost(stateScoped, options.options[2].value).map((entry) => entry.id),
    ['b-studio-work', 'b-studio-idle']
  )

  const savedOrder = ['b-fallback-ssh', 'b-local', 'b-studio-idle', 'b-studio-work', 'b-runner']
  for (const mode of ['activity', 'manual'] as const) {
    const full = resolveDisplayedBots(hostBots, items, savedOrder, mode)
    const filteredThenOrdered = resolveDisplayedBots(
      filterBotsByHost(hostBots, 'ssh'),
      items,
      savedOrder,
      mode
    )
    const orderedThenFiltered = full.filter((entry) => matchesBotHostFilter(entry, 'ssh'))
    assert.deepEqual(
      filteredThenOrdered.map((entry) => entry.id),
      orderedThenFiltered.map((entry) => entry.id),
      `hostFilter não altera a ordenação ${mode}`
    )
  }
  const allFilter: HostFilterValue = HOST_FILTER_ALL
  assert.equal(
    resolveDisplayedBots(hostBots, items, savedOrder, 'manual', null).map((entry) => entry.id)[0],
    resolveDisplayedBots(filterBotsByHost(hostBots, allFilter), items, savedOrder, 'manual', null)[0].id
  )
})
