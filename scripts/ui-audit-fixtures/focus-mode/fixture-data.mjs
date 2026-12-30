import {
  NOW_MS,
  secondsAgo,
  minutesAgo,
  hoursAgo,
  daysAgo,
  cleanHomeSeries,
  homeChatRef,
  recentChat,
  taskChecklist,
  workerRoundUsage,
  workerRoundSeries,
  chartFields,
  createBot,
  createWorker,
  createItem
} from '../shared.mjs'

export const FOCUS_MODE_STORAGE_KEY = 'team-flow-cockpit:focus-mode:v1'
export const FOCUS_PENDING_BOT_IDS = ['bot-focus-atlas', 'bot-focus-boreal', 'bot-focus-cetus']
export const FOCUS_RUNNING_BOT_ID = 'bot-focus-vega'
export const FOCUS_RESTING_BOT_IDS = [
  'bot-focus-draco',
  'bot-focus-eridanus',
  'bot-focus-fornax',
  'bot-focus-hydra',
  'bot-focus-lyra',
  'bot-focus-orion'
]

function homeSeries(id, options) {
  return chartFields({
    homeChatId: id,
    nowMs: options.nowMs,
    total: options.total,
    payload: options.total,
    startContext: options.startContext,
    endContext: options.endContext,
    stepMinutes: options.stepMinutes ?? 4
  })
}

export function buildFocusModeData(options = {}) {
  const withRunning = options.withRunning === true
  const atlasHomeId = 'a2030001-0000-4000-8000-000000000001'
  const atlasRecentChatId = 'a2030001-0000-4000-8000-000000000002'
  const borealHomeId = 'a2030002-0000-4000-8000-000000000001'
  const cetusHomeId = 'a2030003-0000-4000-8000-000000000001'
  const vegaHomeId = 'a2030004-0000-4000-8000-000000000001'

  const atlas = createBot({
    id: 'bot-focus-atlas',
    folder: 'focus-atlas',
    name: 'Atlas',
    roleLabel: 'Pendência · Revisão de contrato',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#0f766e',
    liveState: 'idle',
    activeChatsCount: 1,
    openItemsCount: 1,
    ...homeSeries(atlasHomeId, {
      nowMs: hoursAgo(2),
      total: 4,
      startContext: 61_000,
      endContext: 84_000
    }),
    recentNonHomeChat: recentChat({
      chatId: atlasRecentChatId,
      title: 'Revisar contrato do painel',
      atMs: hoursAgo(3),
      roundsCount: 2,
      contextPct: 11
    }),
    chatLastActivityAtMs: hoursAgo(2),
    lastActivityAtMs: hoursAgo(2)
  })

  const boreal = createBot({
    id: 'bot-focus-boreal',
    folder: 'focus-boreal',
    name: 'Boreal',
    roleLabel: 'Pendência · Geometria compacta',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0284c7',
    liveState: 'idle',
    activeChatsCount: 0,
    openItemsCount: 1,
    ...homeSeries(borealHomeId, {
      nowMs: hoursAgo(5),
      total: 5,
      startContext: 40_000,
      endContext: 58_000
    }),
    chatLastActivityAtMs: hoursAgo(5),
    lastActivityAtMs: hoursAgo(5)
  })

  const cetus = createBot({
    id: 'bot-focus-cetus',
    folder: 'focus-cetus',
    name: 'Cetus',
    roleLabel: 'Pendência · Gaveta de repouso',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#7c3aed',
    liveState: 'idle',
    activeChatsCount: 0,
    openItemsCount: 1,
    ...homeSeries(cetusHomeId, {
      nowMs: hoursAgo(26),
      total: 2,
      startContext: 15_000,
      endContext: 22_000
    }),
    chatLastActivityAtMs: hoursAgo(26),
    lastActivityAtMs: hoursAgo(26)
  })

  const atlasItem = createItem({
    number: 2101,
    title: 'Fechar contrato visual do modo foco',
    bot: atlas,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 55,
    nextStepLabel: 'Validar linha compacta',
    linkedDispatches: [],
    createdAtMs: minutesAgo(50),
    updatedAtMs: minutesAgo(25)
  })
  const borealItem = createItem({
    number: 2102,
    title: 'Ajustar geometria da linha compacta',
    bot: boreal,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 40,
    nextStepLabel: 'Conferir colisões em 420px',
    linkedDispatches: [],
    createdAtMs: minutesAgo(65),
    updatedAtMs: minutesAgo(40)
  })
  const cetusItem = createItem({
    number: 2103,
    title: 'Validar gaveta de repouso',
    bot: cetus,
    stage: 'auditor',
    status: 'waiting',
    progressPct: 30,
    nextStepLabel: 'Aguardar expansão inline',
    linkedDispatches: [],
    createdAtMs: minutesAgo(80),
    updatedAtMs: minutesAgo(55)
  })

  const restingSpecs = [
    { id: 'bot-focus-draco', folder: 'focus-draco', name: 'Draco', avatar: 'assets/bot-mascots/E1.svg', accent: '#6d28d9', age: 4 },
    { id: 'bot-focus-eridanus', folder: 'focus-eridanus', name: 'Eridanus', avatar: 'assets/bot-mascots/F1.svg', accent: '#be123c', age: 6 },
    { id: 'bot-focus-fornax', folder: 'focus-fornax', name: 'Fornax', avatar: 'assets/bot-mascots/G1.svg', accent: '#b45309', age: 7 },
    { id: 'bot-focus-hydra', folder: 'focus-hydra', name: 'Hydra', avatar: 'assets/bot-mascots/H1.svg', accent: '#0d9488', age: 9 },
    { id: 'bot-focus-lyra', folder: 'focus-lyra', name: 'Lyra', avatar: 'assets/bot-mascots/I1.svg', accent: '#7c3aed', age: 11 },
    { id: 'bot-focus-orion', folder: 'focus-orion', name: 'Orion', avatar: 'assets/bot-mascots/J1.svg', accent: '#0369a1', age: 14 }
  ]
  const restingBots = restingSpecs.map((spec, index) => {
    const homeId = `a20300${10 + index}-0000-4000-8000-000000000001`
    return createBot({
      id: spec.id,
      folder: spec.folder,
      name: spec.name,
      roleLabel: 'Repouso · Arquivo de entregas',
      avatarSrc: spec.avatar,
      accentHex: spec.accent,
      liveState: 'idle',
      activeChatsCount: 0,
      openItemsCount: 0,
      chatRounds: cleanHomeSeries(daysAgo(spec.age)),
      chatUsageId: homeId,
      telemetryChat: homeChatRef(homeId, daysAgo(spec.age)),
      latestChat: homeChatRef(homeId, daysAgo(spec.age)),
      chatLastActivityAtMs: daysAgo(spec.age),
      lastActivityAtMs: daysAgo(spec.age)
    })
  })

  const bots = []
  if (withRunning) {
    const vegaTasks = taskChecklist({
      currentTitle: 'Validar telemetria do worker',
      source: 'todowrite',
      steps: [
        { title: 'Mapear estado do bot', status: 'done' },
        { title: 'Integrar worker ativo', status: 'done' },
        { title: 'Validar telemetria do worker', status: 'in_progress' },
        { title: 'Recolher evidência visual', status: 'pending' }
      ]
    })
    const workerTasks = taskChecklist({
      currentTitle: 'Atualizar telemetria do worker',
      source: 'update_steps',
      steps: [
        { title: 'Ler rounds do worker', status: 'done' },
        { title: 'Expor métricas no subcard', status: 'done' },
        { title: 'Atualizar telemetria do worker', status: 'in_progress' },
        { title: 'Validar visual da linha compacta', status: 'pending' }
      ]
    })
    const vega = createBot({
      id: FOCUS_RUNNING_BOT_ID,
      folder: 'focus-vega',
      name: 'Vega',
      roleLabel: 'Execução · Telemetria ao vivo',
      avatarSrc: 'assets/bot-mascots/D1.svg',
      accentHex: '#0284c7',
      liveState: 'working',
      activeChatsCount: 0,
      openItemsCount: 1,
      ...homeSeries(vegaHomeId, {
        nowMs: minutesAgo(20),
        total: 6,
        startContext: 64_000,
        endContext: 112_000,
        stepMinutes: 3
      }),
      homeTasks: vegaTasks,
      chatLastActivityAtMs: secondsAgo(12),
      lastActivityAtMs: secondsAgo(8)
    })
    const workerUsage = workerRoundUsage({
      nowMs: NOW_MS,
      total: 4,
      payload: 4,
      startContext: 44_000,
      endContext: 68_000,
      stepMinutes: 2
    })
    const workerToolLog = {
      telemetryAvailable: true,
      entries: [
        {
          timestampMs: secondsAgo(12),
          timeBrt: '14:59:48',
          tool: 'edit_file',
          target: 'src/panel/bot-card.ts',
          status: 'live'
        },
        {
          timestampMs: secondsAgo(48),
          timeBrt: '14:59:12',
          tool: 'bash',
          target: 'node scripts/ui-audit.mjs --scenario focus-mode-running',
          status: 'ok'
        }
      ]
    }
    const vegaWorker = createWorker(vega, {
      dispatchId: 'ctx_ui203_vega_w1',
      taskId: 'task-ui203-vega-w1',
      state: 'working',
      startedAtMs: minutesAgo(7),
      lastOutputAtMs: secondsAgo(6),
      title: 'Entregar telemetria ao vivo',
      fullTitle: 'Entregar telemetria ao vivo',
      itemNumber: 2100,
      itemTitle: 'Entregar modo foco com telemetria',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item203-focus-mode',
      workspaceId: 'ws-ui203-focus',
      toolName: 'edit_file',
      toolInput: 'src/panel/bot-card.ts',
      lastMessage: 'Atualizando o card do worker com telemetria em tempo real',
      fullLastMessage: 'Atualizando o card do worker com telemetria em tempo real',
      progressHint: 'Atualizando o card do worker com telemetria',
      fullProgressHint: 'Atualizando o card do worker com telemetria',
      tasks: workerTasks,
      toolLog: workerToolLog,
      rounds: workerUsage.series,
      tokens: workerUsage.tokens
    })
    vega.activeWorkers = [vegaWorker]
    const vegaItem = createItem({
      number: 2100,
      title: 'Entregar modo foco com telemetria',
      bot: vega,
      stage: 'autor',
      status: 'in-progress',
      progressPct: 62,
      nextStepLabel: 'Validar telemetria do worker',
      linkedDispatches: ['ctx_ui203_vega_w1'],
      createdAtMs: minutesAgo(30),
      updatedAtMs: minutesAgo(2)
    })
    bots.push(vega)
    bots.push(atlas, boreal, cetus, ...restingBots)
    return {
      withRunning: true,
      bots,
      items: [vegaItem, atlasItem, borealItem, cetusItem],
      edges: []
    }
  }

  bots.push(atlas, boreal, cetus, ...restingBots)
  return {
    withRunning: false,
    bots,
    items: [atlasItem, borealItem, cetusItem],
    edges: []
  }
}
