import { NOW_MS, NARROW_WIDTH, minutesAgo, secondsAgo, hoursAgo, cleanHomeSeries, homeChatRef, recentChat, taskChecklist, workerRoundSeries, chartFields, createBot, createWorker, createSessionWorker, createItem, createSnapshot, scenarioBase } from './shared.mjs'

export function buildBotCardVisibility() {
  const recentHomeId = 'a1600000-0000-4000-8000-000000000001'
  const recentChatId = 'a1600000-0000-4000-8000-000000000002'
  const chatHomeId = 'a1600001-0000-4000-8000-000000000001'
  const chatActiveId = 'a1600001-0000-4000-8000-000000000002'
  const workerHomeId = 'a1600002-0000-4000-8000-000000000001'
  const homeActiveId = 'a1600003-0000-4000-8000-000000000001'
  const senderHomeId = 'a1600004-0000-4000-8000-000000000001'
  const handoffChatId = 'a1600005-0000-4000-8000-000000000001'
  const longPedido =
    'Revisar com calma a entrega do item 162 no card do bot, conferindo reticências limpas no Pedido, o ponto neutro do avatar quando só há delegação externa e o recolhimento do gráfico interno do worker sem cortar palavra ao meio FIM-PEDIDO-LONGO'
  const shortPedido = 'Ajustar o card do bot'

  const recentBot = createBot({
    id: 'bot-vis-recent',
    folder: 'vis-recent',
    name: 'Vis-Recente',
    roleLabel: 'Visibilidade · Histórico recolhido',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'idle',
    activeChatsCount: 1,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(30)),
    chatUsageId: recentHomeId,
    telemetryChat: homeChatRef(recentHomeId, minutesAgo(30)),
    latestChat: homeChatRef(recentHomeId, minutesAgo(30)),
    chatLastAsked: longPedido,
    recentNonHomeChat: recentChat({
      chatId: recentChatId,
      title: 'Revisar histórico recolhido',
      atMs: hoursAgo(16),
      roundsCount: 5,
      contextPct: 9
    }),
    lastActivityAtMs: hoursAgo(16)
  })

  const chatBot = createBot({
    id: 'bot-vis-chat',
    folder: 'vis-chat',
    name: 'Vis-Chat',
    roleLabel: 'Visibilidade · Chat ativo',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(20)),
    chatUsageId: chatHomeId,
    telemetryChat: homeChatRef(chatHomeId, minutesAgo(20)),
    latestChat: homeChatRef(chatHomeId, minutesAgo(20)),
    recentNonHomeChat: recentChat({
      chatId: chatActiveId,
      title: 'Tarefa em chat paralelo',
      atMs: minutesAgo(2),
      roundsCount: 3,
      contextPct: 14,
      isRunning: true
    }),
    lastActivityAtMs: minutesAgo(2)
  })

  const workerBot = createBot({
    id: 'bot-vis-worker',
    folder: 'vis-worker',
    name: 'Vis-Worker',
    roleLabel: 'Visibilidade · Worker com Home ociosa',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#7c3aed',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 0,
    modelContextLimit: 1_048_576,
    chatRounds: cleanHomeSeries(minutesAgo(35)),
    chatUsageId: workerHomeId,
    telemetryChat: homeChatRef(workerHomeId, minutesAgo(35)),
    latestChat: homeChatRef(workerHomeId, minutesAgo(35)),
    lastActivityAtMs: secondsAgo(20)
  })
  const visWorker = createWorker(workerBot, {
    dispatchId: 'ctx_ui160_vis_worker',
    startedAtMs: minutesAgo(6),
    lastOutputAtMs: secondsAgo(10),
    title: 'Entregar sub-linha compacta de worker',
    fullTitle: 'Entregar sub-linha compacta de worker',
    workspaceLabel: 'team-flow-cockpit',
    worktreeBranch: 'feat/item160-card-visibility',
    workspaceId: 'ws-ui160-visibility',
    toolName: 'edit_file',
    toolInput: 'src/panel-frame.ts',
    rounds: workerRoundSeries({
      nowMs: NOW_MS,
      total: 3,
      payload: 3,
      startContext: 30_000,
      endContext: 52_000,
      stepMinutes: 2
    })
  })
  visWorker.modelContextLimit = 1_048_576
  workerBot.activeWorkers = [visWorker]

  const homeActiveBot = createBot({
    id: 'bot-vis-home-active',
    folder: 'vis-home-active',
    name: 'Vis-Home-Ativa',
    roleLabel: 'Visibilidade · Home ativa com worker',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#6d28d9',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    chatLastAsked: shortPedido,
    ...chartFields({
      homeChatId: homeActiveId,
      nowMs: NOW_MS,
      total: 10,
      payload: 10,
      startContext: 100_000,
      endContext: 160_000,
      stepMinutes: 3
    })
  })
  const homeSessionWorker = createWorker(homeActiveBot, {
    dispatchId: `session:${homeActiveBot.id}:home`,
    kind: 'session',
    chatId: homeActiveId,
    homeChat: true,
    state: 'working',
    startedAtMs: minutesAgo(8),
    lastOutputAtMs: secondsAgo(5),
    title: 'Home',
    fullTitle: 'Home'
  })
  const homeParallelWorker = createWorker(homeActiveBot, {
    dispatchId: 'ctx_ui160_vis_home_w1',
    startedAtMs: minutesAgo(5),
    lastOutputAtMs: secondsAgo(6),
    title: 'Worker paralelo na Home ativa',
    fullTitle: 'Worker paralelo na Home ativa',
    workspaceLabel: 'team-flow-cockpit',
    worktreeBranch: 'feat/item160-card-visibility',
    workspaceId: 'ws-ui160-home'
  })
  homeActiveBot.activeWorkers = [homeSessionWorker, homeParallelWorker]

  const delegationSender = createBot({
    id: 'bot-vis-delegation',
    folder: 'vis-delegation',
    name: 'Vis-Emissor',
    roleLabel: 'Visibilidade · Delegação ativa',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 1,
    chatRounds: cleanHomeSeries(minutesAgo(25)),
    chatTokens: {
      input: 2_000,
      output: 300,
      cacheRead: 4_000,
      cacheWrite: 0,
      reasoning: 100
    },
    chatUsageId: senderHomeId,
    telemetryChat: homeChatRef(senderHomeId, minutesAgo(25)),
    latestChat: homeChatRef(senderHomeId, minutesAgo(25)),
    lastActivityAtMs: minutesAgo(25)
  })
  const handoffParentTasks = taskChecklist({
    currentTitle: 'Validar handoff da árvore limpa',
    source: 'todowrite',
    steps: [
      { title: 'Confirmar alinhamento do bloco Tarefas', status: 'done' },
      { title: 'Validar handoff da árvore limpa', status: 'in_progress' },
      { title: 'Reportar evidência ao coordenador', status: 'pending' }
    ]
  })
  const delegationTarget = createBot({
    id: 'bot-vis-target',
    folder: 'vis-target',
    name: 'Alvo-Entrega',
    roleLabel: 'Visibilidade · Alvo da delegação',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    recentNonHomeChat: recentChat({
      chatId: handoffChatId,
      title: 'Vis-Emissor: Handoff do item 160',
      atMs: minutesAgo(4),
      roundsCount: 1,
      contextPct: 8,
      isRunning: true,
      tasks: handoffParentTasks
    }),
    lastActivityAtMs: secondsAgo(12)
  })
  delegationTarget.activeWorkers = [
    createWorker(delegationTarget, {
      dispatchId: 'ctx_ui160_vis_160',
      startedAtMs: minutesAgo(5),
      lastOutputAtMs: secondsAgo(8),
      title: 'Executar item 160 no alvo',
      fullTitle: 'Executar item 160 no alvo',
      itemNumber: 160,
      itemTitle: 'Visibilidade do card de bot',
      creatorSessionId: handoffChatId,
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item160-card-visibility',
      workspaceId: 'ws-ui160-visibility'
    })
  ]

  const treeChatId = 'a1600007-0000-4000-8000-000000000001'
  const cleanTreeBot = createBot({
    id: 'bot-vis-clean-tree',
    folder: 'vis-clean-tree',
    name: 'Vis-Árvore',
    roleLabel: 'Visibilidade · Árvore limpa',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#6d28d9',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 1,
    recentNonHomeChat: recentChat({
      chatId: treeChatId,
      title: 'Handoff da árvore limpa',
      atMs: minutesAgo(4),
      roundsCount: 2,
      contextPct: 9,
      isRunning: true
    }),
    lastActivityAtMs: minutesAgo(4)
  })
  const treeAlertWorker = createWorker(cleanTreeBot, {
    dispatchId: 'ctx_ui173_tree_alert',
    startedAtMs: minutesAgo(4),
    lastOutputAtMs: secondsAgo(6),
    title: 'Validar evidência da árvore limpa',
    fullTitle: 'Validar evidência da árvore limpa',
    creatorSessionId: treeChatId,
    workspaceLabel: 'team-flow-cockpit',
    worktreeBranch: 'feat/item173-arvore-limpa',
    workspaceId: 'ws-ui173-clean-tree',
    rounds: workerRoundSeries({
      nowMs: NOW_MS,
      total: 2,
      payload: 2,
      startContext: 80_000,
      endContext: 100_000,
      stepMinutes: 2
    })
  })
  treeAlertWorker.modelContextLimit = 200_000
  cleanTreeBot.activeWorkers = [
    createWorker(cleanTreeBot, {
      dispatchId: 'ctx_ui173_tree_healthy',
      state: 'succeeded',
      startedAtMs: minutesAgo(5),
      lastOutputAtMs: secondsAgo(8),
      title: 'Montar trilha da árvore limpa',
      fullTitle: 'Montar trilha da árvore limpa',
      itemNumber: 173,
      itemTitle: 'Aguardar revisão da árvore limpa',
      creatorSessionId: treeChatId,
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item173-arvore-limpa',
      workspaceId: 'ws-ui173-clean-tree',
      rounds: workerRoundSeries({
        nowMs: NOW_MS,
        total: 2,
        payload: 2,
        startContext: 30_000,
        endContext: 50_000,
        stepMinutes: 2
      })
    }),
    treeAlertWorker
  ]
  const item = createItem({
    number: 160,
    title: 'Visibilidade do card de bot',
    bot: delegationSender,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 30,
    nextStepLabel: 'Executar delegação ativa',
    linkedDispatches: ['ctx_ui160_vis_160'],
    createdAtMs: minutesAgo(20),
    updatedAtMs: minutesAgo(1)
  })
  item.assigneeBotName = 'Alvo-Entrega'

  const multiSender = createBot({
    id: 'bot-vis-multi-sender',
    folder: 'vis-multi-sender',
    name: 'Vis-Multi-Emissor',
    roleLabel: 'Visibilidade · Dois itens delegados',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#475569',
    liveState: 'idle',
    activeChatsCount: 0,
    openItemsCount: 2,
    chatRounds: cleanHomeSeries(minutesAgo(28)),
    chatUsageId: 'a1600006-0000-4000-8000-000000000001',
    telemetryChat: homeChatRef('a1600006-0000-4000-8000-000000000001', minutesAgo(28)),
    latestChat: homeChatRef('a1600006-0000-4000-8000-000000000001', minutesAgo(28)),
    lastActivityAtMs: minutesAgo(28)
  })
  const multiTarget = createBot({
    id: 'bot-vis-multi-target',
    folder: 'vis-multi-target',
    name: 'Alvo-Multi',
    roleLabel: 'Visibilidade · Dois workers no destino',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 0,
    lastActivityAtMs: secondsAgo(9)
  })
  multiTarget.activeWorkers = [
    createWorker(multiTarget, {
      dispatchId: 'ctx_ui162_multi_101',
      startedAtMs: minutesAgo(4),
      lastOutputAtMs: secondsAgo(9),
      title: 'Trabalho 101',
      fullTitle: 'Trabalho 101',
      itemNumber: 101,
      itemTitle: 'Item cento e um',
      chatId: 'chat-101',
      creatorSessionId: 'chat-101',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item162-multi',
      workspaceId: 'ws-ui162-multi-101'
    }),
    createWorker(multiTarget, {
      dispatchId: 'ctx_ui162_multi_102',
      startedAtMs: minutesAgo(3),
      lastOutputAtMs: secondsAgo(7),
      title: 'Trabalho 102',
      fullTitle: 'Trabalho 102',
      itemNumber: 102,
      itemTitle: 'Item cento e dois',
      chatId: 'chat-102',
      creatorSessionId: 'chat-102',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item162-multi',
      workspaceId: 'ws-ui162-multi-102'
    })
  ]
  const multiItem101 = createItem({
    number: 101,
    title: 'Item cento e um',
    bot: multiSender,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 20,
    nextStepLabel: 'Executar item 101',
    linkedDispatches: ['ctx_ui162_multi_101'],
    createdAtMs: minutesAgo(12),
    updatedAtMs: minutesAgo(2)
  })
  multiItem101.assigneeBotName = 'Alvo-Multi'
  const multiItem102 = createItem({
    number: 102,
    title: 'Item cento e dois',
    bot: multiSender,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 40,
    nextStepLabel: 'Executar item 102',
    linkedDispatches: ['ctx_ui162_multi_102'],
    createdAtMs: minutesAgo(11),
    updatedAtMs: minutesAgo(1)
  })
  multiItem102.assigneeBotName = 'Alvo-Multi'
  const multiTargetB = createBot({
    id: 'bot-vis-multi-target-b',
    folder: 'vis-multi-target-b',
    name: 'Alvo-Multi-B',
    roleLabel: 'Visibilidade · Chat de handoff no segundo destino',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#7c3aed',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    recentNonHomeChat: recentChat({
      chatId: 'chat-vis-multi-b',
      title: 'Vis-Multi-Emissor: Handoff paralelo',
      atMs: minutesAgo(3),
      roundsCount: 1,
      contextPct: 6,
      isRunning: true
    }),
    lastActivityAtMs: secondsAgo(10)
  })

  const localSender = createBot({
    id: 'bot-vis-deleg-local',
    folder: 'vis-deleg-local',
    name: 'Vis-Local-Emissor',
    roleLabel: 'Visibilidade · Delegou com worker local',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#6d28d9',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 1,
    chatRounds: cleanHomeSeries(minutesAgo(24)),
    chatUsageId: 'a1600007-0000-4000-8000-000000000001',
    telemetryChat: homeChatRef('a1600007-0000-4000-8000-000000000001', minutesAgo(24)),
    latestChat: homeChatRef('a1600007-0000-4000-8000-000000000001', minutesAgo(24)),
    lastActivityAtMs: secondsAgo(15)
  })
  localSender.activeWorkers = [
    createWorker(localSender, {
      dispatchId: 'ctx_ui162_local_worker',
      startedAtMs: minutesAgo(2),
      lastOutputAtMs: secondsAgo(5),
      title: 'Worker local ativo',
      fullTitle: 'Worker local ativo',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item162-local',
      workspaceId: 'ws-ui162-local'
    })
  ]
  const localItem = createItem({
    number: 161,
    title: 'Item com worker local',
    bot: localSender,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 35,
    nextStepLabel: 'Executar item 161',
    linkedDispatches: ['ctx_ui162_local_worker'],
    createdAtMs: minutesAgo(10),
    updatedAtMs: minutesAgo(1)
  })
  localItem.assigneeBotName = 'Alvo-Local'
  const waitingItem = createItem({
    number: 173,
    title: 'Aguardar revisão da árvore limpa',
    bot: cleanTreeBot,
    stage: 'release',
    status: 'waiting',
    progressPct: 100,
    nextStepLabel: 'Revisar evidências',
    linkedDispatches: ['ctx_ui173_tree_healthy'],
    createdAtMs: minutesAgo(15),
    updatedAtMs: minutesAgo(2)
  })
  waitingItem.assigneeBotName = 'Vis-Árvore'
  const localTarget = createBot({
    id: 'bot-vis-local-target',
    folder: 'vis-local-target',
    name: 'Alvo-Local',
    roleLabel: 'Visibilidade · Alvo da delegação local',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 0,
    lastActivityAtMs: secondsAgo(6)
  })
  localTarget.activeWorkers = [
    createWorker(localTarget, {
      dispatchId: 'ctx_ui162_vis_161',
      startedAtMs: minutesAgo(2),
      lastOutputAtMs: secondsAgo(6),
      title: 'Executar item 161 no alvo',
      fullTitle: 'Executar item 161 no alvo',
      itemNumber: 161,
      itemTitle: 'Item com worker local',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item161-vis',
      workspaceId: 'ws-ui162-vis-161'
    })
  ]

  const retornoChatId = 'a1770001-0000-4000-8000-000000000002'
  const retornoWorkerUuid = 'e1770001-0000-4000-8000-000000000001'
  const retornoWorkerHandle = `structworker_${retornoWorkerUuid}`
  const retornoPrompt = [
    `──── From: STRUCTWORKER_${retornoWorkerUuid.toUpperCase()} (${retornoWorkerHandle}) (worker_done) ──── Subject: Item 177 Estágio 2 concluído — PR único aberto`,
    'Estágio 2 concluído: atualizei a fixture geométrica do handoff com retorno longo e truncamento limpo sem pontuação pendente para validar continuidade vertical do fio da árvore e o bloco Retorno completo abaixo dos workers'
  ].join('\n')
  const retornoTasks = taskChecklist({
    currentTitle: 'Validar continuidade da árvore e Retorno',
    source: 'todowrite',
    steps: [
      { title: 'Confirmar barra-pai antes dos workers', status: 'done' },
      { title: 'Validar continuidade da árvore e Retorno', status: 'in_progress' },
      { title: 'Reportar evidência do handoff', status: 'pending' }
    ]
  })
  const retornoBot = createBot({
    id: 'bot-vis-retorno',
    folder: 'vis-retorno',
    name: 'Vis-Retorno',
    roleLabel: 'Visibilidade · Retorno do handoff',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 1,
    recentNonHomeChat: recentChat({
      chatId: retornoChatId,
      title: 'Handoff do item 177 — Vis-Retorno',
      atMs: minutesAgo(6),
      roundsCount: 2,
      contextPct: 8,
      isRunning: true
    }),
    lastActivityAtMs: secondsAgo(4)
  })
  const retornoSession = createSessionWorker(retornoBot, {
    chatId: retornoChatId,
    state: 'working',
    startedAtMs: minutesAgo(7),
    lastOutputAtMs: secondsAgo(4),
    title: 'Handoff do item 177 — Vis-Retorno',
    fullTitle: 'Handoff do item 177 — Vis-Retorno',
    prompt: retornoPrompt,
    fullPrompt: retornoPrompt,
    tasks: retornoTasks,
    rounds: workerRoundSeries({
      nowMs: NOW_MS,
      total: 2,
      payload: 2,
      startContext: 70_000,
      endContext: 84_000,
      stepMinutes: 2
    })
  })
  const retornoDoneWorker = createWorker(retornoBot, {
    dispatchId: 'ctx_ui177_done',
    taskId: 'task-ui177-done',
    chatId: retornoChatId,
    creatorSessionId: retornoChatId,
    state: 'working',
    rawState: 'working',
    startedAtMs: minutesAgo(8),
    lastOutputAtMs: secondsAgo(2),
    title: 'Finalizar retorno do handoff 177',
    fullTitle: 'Finalizar retorno do handoff 177',
    itemNumber: 177,
    itemTitle: 'Aguardar validação do retorno 177',
    workspaceLabel: 'team-flow-cockpit',
    worktreeBranch: 'athosroque/item177-handoff-worker-polish',
    workspaceId: 'ws-ui177-retorno',
    handle: retornoWorkerHandle,
    terminal: retornoWorkerHandle,
    rounds: workerRoundSeries({
      nowMs: NOW_MS,
      total: 2,
      payload: 2,
      startContext: 40_000,
      endContext: 56_000,
      stepMinutes: 2
    })
  })
  const retornoRunningWorkerUuid = 'e1680001-0000-4000-8000-000000000002'
  const retornoRunningWorker = createWorker(retornoBot, {
    dispatchId: 'ctx_ui168_same_wt_running',
    taskId: 'task-ui168-same-wt',
    chatId: retornoChatId,
    creatorSessionId: retornoChatId,
    state: 'working',
    rawState: 'working',
    startedAtMs: minutesAgo(2),
    lastOutputAtMs: secondsAgo(1),
    title: 'Item 177 Worker paralelo na mesma worktree',
    fullTitle: 'Item 177 Worker paralelo na mesma worktree',
    itemNumber: 177,
    itemTitle: 'Trabalho paralelo na mesma worktree',
    workspaceLabel: 'team-flow-cockpit',
    worktreeBranch: 'athosroque/item177-handoff-worker-polish',
    workspaceId: 'ws-ui177-retorno',
    handle: `structworker_${retornoRunningWorkerUuid}`,
    terminal: `structworker_${retornoRunningWorkerUuid}`,
    toolName: 'bash',
    toolInput: 'npm run test:file -- src/ui-audit.test.ts',
    fullToolText: 'bash: npm run test:file -- src/ui-audit.test.ts',
    rounds: workerRoundSeries({
      nowMs: NOW_MS,
      total: 3,
      payload: 3,
      startContext: 120_000,
      endContext: 140_000,
      stepMinutes: 1
    })
  })
  const retornoEmptyChatId = 'a1680001-0000-4000-8000-000000000002'
  const retornoEmptySession = createSessionWorker(retornoBot, {
    chatId: retornoEmptyChatId,
    state: 'working',
    startedAtMs: minutesAgo(3),
    lastOutputAtMs: secondsAgo(3),
    title: 'Chat sem detalhe de retorno',
    fullTitle: 'Chat sem detalhe de retorno'
  })
  retornoBot.activeWorkers = [
    retornoSession,
    retornoDoneWorker,
    retornoRunningWorker,
    retornoEmptySession
  ]
  const retornoItem = createItem({
    number: 177,
    title: 'Aguardar validação do retorno 177',
    bot: retornoBot,
    stage: 'release',
    status: 'waiting',
    progressPct: 100,
    nextStepLabel: 'Validar retorno do handoff',
    linkedDispatches: ['ctx_ui177_done'],
    createdAtMs: minutesAgo(12),
    updatedAtMs: minutesAgo(1)
  })
  retornoItem.assigneeBotName = 'Vis-Retorno'

  const edges = [
    {
      id: 'stage:local:bot-vis-delegation:160:autor',
      fromBotId: 'bot-vis-delegation',
      toBotId: 'bot-vis-target',
      itemNumber: 160,
      kind: 'handoff',
      active: true,
      label: 'Autor'
    },
    {
      id: 'worker:ctx_ui160_vis_160',
      fromBotId: 'bot-vis-delegation',
      toBotId: 'bot-vis-target',
      itemNumber: 160,
      kind: 'worker-delegation',
      active: true,
      label: 'ctx_ui160_vis_160 · Local'
    },
    {
      id: 'stage:local:bot-vis-multi-sender:101:autor',
      fromBotId: 'bot-vis-multi-sender',
      toBotId: 'bot-vis-multi-target',
      itemNumber: 101,
      kind: 'handoff',
      active: true,
      label: 'Autor'
    },
    {
      id: 'worker:ctx_ui162_multi_101',
      fromBotId: 'bot-vis-multi-sender',
      toBotId: 'bot-vis-multi-target',
      itemNumber: 101,
      kind: 'worker-delegation',
      active: true,
      label: 'ctx_ui162_multi_101 · Local'
    },
    {
      id: 'stage:local:bot-vis-multi-sender:102:autor',
      fromBotId: 'bot-vis-multi-sender',
      toBotId: 'bot-vis-multi-target',
      itemNumber: 102,
      kind: 'handoff',
      active: true,
      label: 'Autor'
    },
    {
      id: 'worker:ctx_ui162_multi_102',
      fromBotId: 'bot-vis-multi-sender',
      toBotId: 'bot-vis-multi-target',
      itemNumber: 102,
      kind: 'worker-delegation',
      active: true,
      label: 'ctx_ui162_multi_102 · Local'
    },
    {
      id: 'stage:local:bot-vis-deleg-local:161:autor',
      fromBotId: 'bot-vis-deleg-local',
      toBotId: 'bot-vis-local-target',
      itemNumber: 161,
      kind: 'handoff',
      active: true,
      label: 'Autor'
    }
  ]

  return {
    ...scenarioBase(
      'bot-card-visibility',
      'Visibilidade do card de bot (Opção A + Adendo + Opção B)',
      'Estados do item 160 + polimento #162 + Opção B #165: ocioso com Pedido longo truncado em …, chat novo ativo em azul com Home ociosa recolhida, worker com Home ociosa 0% e gráfico interno recolhido, Home ativa com Pedido curto sem …, remetente com delegação externa sem pintar avatar, pill inline de delegação na linha do título (1 bot worker, 2+ bots compactos com avatares, chat de handoff) e dropdown abaixo do header, delegação deduplicada (chat + Item #160 = 1 entrada), Items #101/#102 preservados e worker local + delegação ainda ativo; anti-regressão de Home limpa/Clean Home e geometria em 420/560/920px.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [
        recentBot,
        chatBot,
        workerBot,
        homeActiveBot,
        delegationSender,
        delegationTarget,
        multiSender,
        multiTarget,
        multiTargetB,
        localSender,
        localTarget,
        cleanTreeBot,
        retornoBot
      ],
      items: [item, multiItem101, multiItem102, localItem, waitingItem, retornoItem],
      edges
    }),
    setup: {
      expandThreads: [`session:bot-vis-retorno:${retornoChatId}`],
      expandCharts: ['bot-vis-home-active'],
      clickAfterProbes: [
        '.bot-card[data-bot-card="bot-vis-delegation"] [data-bot-delegation-toggle]',
        '.bot-card[data-bot-card="bot-vis-multi-sender"] [data-bot-delegation-toggle]',
        '.bot-card[data-bot-card="bot-vis-retorno"] .thread.session .bot-chat-parent-tasks > summary'
      ]
    },
    geometryViewports: [420, 520, 560, 920],
    visibilityGeometrySelectors: [
      '.bot-activity-head',
      '.thread.is-worker-active',
      '.bot-home-collapse-toggle',
      '.bot-recent-collapse-toggle',
      '.bot-delegation-toggle',
      '.bot-delegation-dropdown',
      '.bot-chat-parent',
      '.bot-chat-parent-main',
      '.bot-chat-parent-tasks',
      '.bot-chat-parent-tasks-summary',
      '.bot-chat-children',
      '.bot-chat-child',
      '.bot-chat-dot',
      '.bot-chat-child .thread.is-worker-linked',
      '.bot-chat-node .chat-origin-avatar',
      '.thread-session-toggle',
      '.thread-row-1 .thread-head-meta'
    ],
    expectedBotIds: [
      'bot-vis-recent',
      'bot-vis-chat',
      'bot-vis-worker',
      'bot-vis-home-active',
      'bot-vis-delegation',
      'bot-vis-target',
      'bot-vis-multi-sender',
      'bot-vis-multi-target',
      'bot-vis-multi-target-b',
      'bot-vis-deleg-local',
      'bot-vis-local-target',
      'bot-vis-clean-tree',
      'bot-vis-retorno'
    ],
    checks: [
      {
        id: 'global-no-clean-home-class',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'recent-idle-toggle',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recente:', 'Revisar histórico recolhido', '16h'],
        textNotIncludes: ['Home limpa', 'Clean Home']
      },
      {
        id: 'recent-idle-header',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['Home · há 30m (inativa)']
      },
      {
        id: 'recent-idle-home-zero',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-ctx-readout',
        count: 1,
        textIncludes: ['Home · ctx 0 / 1M']
      },
      {
        id: 'recent-idle-no-worker-or-delegation',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-worker-lines, .bot-worker-sub-line, .bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'recent-idle-no-scope-pill',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'recent-idle-no-live-contradiction',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-card',
        count: 1,
        textIncludes: ['Home · há 30m (inativa)'],
        textNotIncludes: ['worker ativo', 'chat paralelo', 'ativo agora']
      },
      {
        id: 'recent-idle-no-main-chat-row',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-recent-chat-slot .bot-secondary-chat-row',
        maxCount: 0
      },
      {
        id: 'recent-pedido-long-ellipsis',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-home-prompt-text',
        count: 1,
        textIncludes: ['Revisar com calma', '…'],
        textNotIncludes: ['FIM-PEDIDO-LONGO']
      },
      {
        id: 'recent-pedido-tooltip-full',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-home-prompt',
        count: 1,
        attrIncludes: { title: 'FIM-PEDIDO-LONGO' }
      },
      {
        id: 'recent-idle-no-clean-legacy',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'chat-active-tone',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-card',
        count: 1,
        attrs: { 'data-activity-tone': 'chat' }
      },
      {
        id: 'chat-active-pill',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-activity-pill-chat',
        count: 1,
        textIncludes: ['● Novo chat ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'chat-no-scope-pill',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'chat-active-row-blue',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-secondary-chat-row.is-chat-active[data-chat-kind="chat"]',
        count: 1,
        textIncludes: ['Chat', '· há 2m', 'ctx 14% · 3r', 'Tarefa em chat paralelo'],
        textNotIncludes: ['○']
      },
      {
        id: 'chat-active-no-empty-connector',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-chat-children',
        maxCount: 0
      },
      {
        id: 'chat-home-collapsed-zero',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'chat-no-worker-lines',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-worker-lines, .bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'chat-no-clean-legacy',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'worker-tone',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-card',
        count: 1,
        attrs: { 'data-activity-tone': 'worker' }
      },
      {
        id: 'handoff-worker-precedence-tone',
        scopeBot: 'bot-vis-target',
        selector: '.bot-card',
        count: 1,
        attrs: { 'data-activity-tone': 'worker' }
      },
      {
        id: 'handoff-worker-precedence-pill',
        scopeBot: 'bot-vis-target',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['Handoff ativo', 'Novo chat ativo']
      },
      {
        id: 'worker-pill',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-activity-pill-worker',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'worker-header-no-ativo-agora',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'worker-no-scope-pill',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'worker-home-collapsed-zero',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1,05M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'worker-sub-line',
        scopeBot: 'bot-vis-worker',
        selector: '.thread[data-thread-key="ctx_ui160_vis_worker"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER #1', 'Entregar sub-linha compacta de worker', '● rodando'],
        textNotIncludes: ['Executando', '⚙ Worker']
      },
      {
        id: 'worker-sub-line-no-duplicate',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'worker-sub-line-no-green-st-work',
        scopeBot: 'bot-vis-worker',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'worker-sub-tag',
        scopeBot: 'bot-vis-worker',
        selector: '.thread .bot-worker-sub-tag',
        count: 1,
        textIncludes: ['⚡ WORKER #1'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'worker-thread-chart-collapsed',
        scopeBot: 'bot-vis-worker',
        selector: '.thread[data-thread-key="ctx_ui160_vis_worker"] .metrics-dd-btn[aria-expanded="false"]',
        count: 1,
        textIncludes: ['ctx'],
        textNotIncludes: ['▸ Gráfico']
      },
      {
        id: 'worker-thread-chart-no-area',
        scopeBot: 'bot-vis-worker',
        selector: '.thread[data-thread-key="ctx_ui160_vis_worker"] .thread-chart-panel .bot-chart-area',
        maxCount: 0
      },
      {
        id: 'worker-no-loose-telemetry',
        scopeBot: 'bot-vis-worker',
        selector: '.worker-telemetry, [data-thread-chart-toggle]',
        maxCount: 0
      },
      {
        id: 'worker-miss-suppressed',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-miss-slot .miss-alert, .bot-clean-home',
        maxCount: 0
      },
      {
        id: 'worker-no-delegation',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-delegation-slot, .bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'worker-no-clean-legacy',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'worker-without-chat-parent-no-fake-bar',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-secondary-chat-row, .bot-chat-children',
        maxCount: 0
      },
      {
        id: 'home-active-pills',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-activity-pill',
        count: 2,
        textIncludes: ['● Home ativa', '⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'home-active-no-scope-pill',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'home-active-expanded',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-home-collapse-toggle, .bot-home-collapse-body',
        maxCount: 0
      },
      {
        id: 'home-active-readout',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-ctx-readout',
        count: 1,
        textIncludes: ['Home · ctx 160,0k / 1M']
      },
      {
        id: 'home-active-chart',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-chart-block .bot-bar-col',
        minCount: 1
      },
      {
        id: 'home-active-worker-sub-line',
        scopeBot: 'bot-vis-home-active',
        selector: '.thread[data-thread-key="ctx_ui160_vis_home_w1"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER #1', 'Worker paralelo na Home ativa', '● rodando'],
        textNotIncludes: ['Executando', '⚙ Worker']
      },
      {
        id: 'home-active-pedido-short-no-ellipsis',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-home-prompt-text',
        count: 1,
        textIncludes: ['Ajustar o card do bot'],
        textNotIncludes: ['…']
      },
      {
        id: 'home-active-worker-no-duplicate-sub-line',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'home-active-worker-no-green-st-work',
        scopeBot: 'bot-vis-home-active',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'home-active-no-clean-legacy',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'delegation-pill',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-name-line .bot-delegation-toggle',
        count: 1,
        textIncludes: ['↗', 'Alvo-Entrega', '⚡ 1w'],
        textNotIncludes: ['Em execução via', 'Running via', 'Home limpa', 'Clean Home'],
        attrs: { 'aria-expanded': 'true' },
        attrIncludes: {
          'aria-label': 'Delegação ativa: Alvo-Entrega',
          title: 'Delegação ativa: Alvo-Entrega'
        }
      },
      {
        id: 'delegation-arrow',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-arrow',
        count: 1,
        textIncludes: ['↗']
      },
      {
        id: 'delegation-target',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-target',
        count: 1,
        attrs: { 'data-delegation-target': 'bot-vis-target' }
      },
      {
        id: 'delegation-live-short',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-live-short',
        count: 1,
        textIncludes: ['⚡ 1w'],
        attrs: { class: 'bot-delegation-live-short bot-delegation-live-short-worker' }
      },
      {
        id: 'delegation-chevron',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-chevron',
        count: 1,
        textIncludes: ['▴']
      },
      {
        id: 'delegation-dropdown-below-head',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-dropdown-slot',
        count: 1,
        attrs: { 'data-bot-delegation-dropdown-slot': 'bot-vis-delegation' }
      },
      {
        id: 'delegation-no-legacy-banner',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-slot, .bot-delegation-prefix, .bot-delegation-pill, .bot-delegation-overflow',
        maxCount: 0
      },
      {
        id: 'delegation-avatar-neutral-dot',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-status-dot.st-idle',
        count: 1
      },
      {
        id: 'delegation-avatar-no-colored-dot',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-status-dot.st-work, .bot-status-dot.st-rev, .bot-status-dot.st-wait, .bot-status-dot.st-needs, .bot-status-dot.st-error',
        maxCount: 0
      },
      {
        id: 'delegation-avatar-hit-idle',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-avatar-hit',
        count: 1,
        attrs: { 'data-activity-tone': 'idle' }
      },
      {
        id: 'delegation-avatar',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'delegation-dedup-single-entry',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-dropdown .bot-delegation-entry',
        count: 1,
        textIncludes: ['Item #160 · Visibilidade do card de bot ↗'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'delegation-live-status-worker',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-live-status.bot-delegation-live-status-worker',
        count: 1,
        textIncludes: ['● rodando']
      },
      {
        id: 'delegation-dedup-single-live-line',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-live-line',
        count: 1,
        textIncludes: ['↳ Alvo-Entrega · Worker #1 · Executar item 160 no alvo · ● rodando'],
        attrs: { 'data-delegation-live-tone': 'worker' }
      },
      {
        id: 'multi-delegation-pill',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-name-line .bot-delegation-toggle, .bot-compact-row .bot-delegation-toggle',
        count: 1,
        textIncludes: ['↗', '2 bots', '⚡ 2w'],
        textNotIncludes: ['Em execução via', 'Running via'],
        attrs: { 'aria-expanded': 'true' },
        attrIncludes: {
          'aria-label': 'Delegação ativa: Alvo-Multi (⚡ 2 workers) · Alvo-Multi-B (💬 chat ativo)'
        }
      },
      {
        id: 'multi-delegation-avatars',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-avatars .bot-delegation-avatar',
        count: 2
      },
      {
        id: 'multi-delegation-entries',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-dropdown .bot-delegation-entry',
        count: 3,
        textIncludes: [
          'Item #101 · Item cento e um ↗',
          'Item #102 · Item cento e dois ↗',
          'Handoff paralelo'
        ]
      },
      {
        id: 'multi-delegation-handoff-chat-line',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-line',
        count: 3,
        textIncludes: ['↳ Alvo-Multi-B · Chat de handoff · ● ativo']
      },
      {
        id: 'multi-delegation-handoff-chat-status',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-status.bot-delegation-live-status-chat',
        count: 1,
        textIncludes: ['● ativo']
      },
      {
        id: 'multi-delegation-worker-status',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-status.bot-delegation-live-status-worker',
        minCount: 1,
        textIncludes: ['● rodando']
      },
      {
        id: 'multi-delegation-live-line-tone-chat',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-line.bot-delegation-live-line-chat',
        count: 1,
        attrs: { 'data-delegation-live-tone': 'chat' }
      },
      {
        id: 'local-delegation-dot-active',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-status-dot.st-work',
        count: 1
      },
      {
        id: 'local-delegation-avatar-tone',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-avatar-hit',
        count: 1,
        attrs: { 'data-activity-tone': 'worker' }
      },
      {
        id: 'local-delegation-pill',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-name-line .bot-delegation-toggle',
        count: 1,
        textIncludes: ['↗', 'Alvo-Local', '⚡ 1w'],
        textNotIncludes: ['Em execução via', 'Running via'],
        attrs: { 'aria-expanded': 'false' }
      },
      {
        id: 'local-delegation-dropdown-closed',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-delegation-dropdown-slot, .bot-delegation-dropdown',
        maxCount: 0
      },
      {
        id: 'delegation-target-no-slot',
        scopeBot: 'bot-vis-target',
        selector: '[data-bot-delegation-slot="bot-vis-target"], .bot-delegation-pill-slot, .bot-delegation-toggle',
        maxCount: 0
      },
      {
        id: 'handoff-parent-bar-above-child-worker',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"][data-chat-source="recent"]',
        count: 1,
        textIncludes: ['Handoff do item 160', 'ctx 8% · 1r', '· há 4m'],
        textNotIncludes: ['○', 'Passado por', 'Handoff ·']
      },
      {
        id: 'handoff-parent-avatar-purple-ring',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"] .chat-origin-avatar',
        count: 1,
        attrs: { 'data-chat-origin-bot': 'bot-vis-delegation' }
      },
      {
        id: 'handoff-parent-vertical-connector-purple',
        scopeBot: 'bot-vis-target',
        selector: '.bot-chat-node[data-chat-source="recent"] .bot-chat-children[data-chat-kind="handoff"] .thread.is-worker-linked[data-thread-key="ctx_ui160_vis_160"]',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Executar item 160 no alvo', '● rodando']
      },
      {
        id: 'clean-tree-two-children',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-node[data-chat-source="recent"] .bot-chat-children[data-chat-kind="handoff"] .bot-chat-child',
        count: 2
      },
      {
        id: 'clean-tree-healthy-child-green-dot',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-chat-child="ctx_ui173_tree_healthy"][data-tree-tone="healthy"] .bot-chat-dot[data-tree-dot="healthy"]',
        count: 1
      },
      {
        id: 'clean-tree-healthy-child-completed',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-chat-child="ctx_ui173_tree_healthy"] .thread.is-worker-linked.st-done[data-thread-key="ctx_ui173_tree_healthy"]',
        count: 1,
        textIncludes: ['Montar trilha da árvore limpa']
      },
      {
        id: 'clean-tree-healthy-child-single-dot',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-chat-child="ctx_ui173_tree_healthy"] .bot-chat-dot',
        count: 1
      },
      {
        id: 'clean-tree-healthy-child-l1-worker-status',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-chat-child="ctx_ui173_tree_healthy"] .thread-row-1 .thread-head-meta .thread-state.st-done',
        count: 1,
        textIncludes: ['Concluído']
      },
      {
        id: 'clean-tree-healthy-child-no-waiting-badge',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-chat-child="ctx_ui173_tree_healthy"] .thread-row-2-meta .thread-review-status.st-wait',
        maxCount: 0
      },
      {
        id: 'worker-l1-no-item-status-or-legacy-badges',
        selector: '.thread .thread-row-1 .thread-review-status, .thread-head-badges',
        maxCount: 0
      },
      {
        id: 'handoff-parent-tasks-slot',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row.bot-chat-parent > .bot-chat-parent-tasks',
        count: 1,
        textIncludes: ['Tarefas', 'Validar handoff da árvore limpa', '1/3'],
        attrs: {
          'data-chat-parent-tasks-kind': 'handoff',
          'data-task-checklist-progress': '1/3'
        }
      },
      {
        id: 'handoff-parent-tasks-not-below-workers',
        scopeBot: 'bot-vis-target',
        selector:
          '.bot-chat-node > .thread-session-details .task-checklist-slot, .bot-chat-node > .thread-session-details .task-checklist-card, .bot-chat-node > .thread-session-details .bot-chat-parent-tasks, .thread.session .thread-tasks-toggle',
        maxCount: 0
      },
      {
        id: 'clean-tree-alert-child-amber-dot',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child.is-last[data-chat-child="ctx_ui173_tree_alert"][data-tree-tone="alert"] .bot-chat-dot[data-tree-dot="alert"]',
        count: 1
      },
      {
        id: 'clean-tree-single-last-child',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child.is-last',
        count: 1,
        attrs: { 'data-chat-child': 'ctx_ui173_tree_alert' }
      },
      {
        id: 'clean-tree-alert-subcard',
        scopeBot: 'bot-vis-clean-tree',
        selector: '.bot-chat-child[data-tree-tone="alert"] .thread.is-worker-linked[data-thread-key="ctx_ui173_tree_alert"]',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Validar evidência da árvore limpa']
      },
      {
        id: 'handoff-parent-title-link',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-link[data-open-bot="bot-vis-target"]',
        count: 1,
        attrIncludes: { title: 'Abrir chat do bot', 'aria-label': 'Abrir chat do bot' },
        attrs: { 'data-chat-id': 'a1600005-0000-4000-8000-000000000001' }
      },
      {
        id: 'handoff-parent-origin-static-without-session',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-origin-static .chat-origin-avatar',
        count: 1,
        attrs: { 'data-chat-origin-bot': 'bot-vis-delegation' }
      },
      {
        id: 'handoff-parent-origin-no-click-without-session',
        scopeBot: 'bot-vis-target',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-origin-link, .bot-secondary-chat-origin-static[data-open-bot]',
        maxCount: 0
      },
      {
        id: 'multi-target-b-no-delegation',
        scopeBot: 'bot-vis-multi-target-b',
        selector: '.bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'multi-target-b-handoff-bar-no-children',
        scopeBot: 'bot-vis-multi-target-b',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"]',
        count: 1,
        textIncludes: ['Handoff paralelo', 'ctx 6% · 1r', '· há 3m'],
        textNotIncludes: ['○', 'Handoff ·']
      },
      {
        id: 'multi-target-b-no-empty-connector',
        scopeBot: 'bot-vis-multi-target-b',
        selector: '.bot-chat-children',
        maxCount: 0
      },
      {
        id: 'delegation-no-clean-legacy',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'retorno-handoff-parent-bar',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node[data-chat-source="session"][data-chat-kind="handoff"] > .thread.session .bot-secondary-chat-row[data-chat-kind="handoff"]',
        count: 1,
        textIncludes: ['Handoff do item 177', 'ctx 8% · 2r']
      },
      {
        id: 'retorno-children-below-bar-in-dom',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node[data-chat-source="session"] > .bot-chat-children[data-chat-kind="handoff"] .bot-chat-child[data-chat-child="ctx_ui177_done"] .thread.is-worker-linked[data-thread-key="ctx_ui177_done"]',
        count: 1,
        textIncludes: ['Finalizar retorno do handoff 177', '● Concluído']
      },
      {
        id: 'retorno-worker-concluded-l1',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread-row-1 .thread-head-meta .thread-state.st-done',
        count: 1,
        textIncludes: ['● Concluído'],
        textNotIncludes: ['Aguardando', 'rodando']
      },
      {
        id: 'retorno-worker-concluded-no-waiting-badge',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread-row-2-meta .thread-review-status',
        maxCount: 0
      },
      {
        id: 'retorno-session-tasks-below-children',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node > .thread.session > .bot-secondary-chat-row.bot-chat-parent > .bot-chat-parent-tasks',
        count: 1,
        textIncludes: [
          'Tarefas',
          '1/3',
          'Confirmar barra-pai antes dos workers',
          'Validar continuidade da árvore e Retorno'
        ],
        attrs: {
          'data-chat-parent-tasks-kind': 'handoff',
          'data-task-checklist-progress': '1/3'
        }
      },
      {
        id: 'retorno-parent-tasks-not-below-workers',
        scopeBot: 'bot-vis-retorno',
        selector:
          '.bot-chat-node > .thread-session-details .task-checklist-slot, .bot-chat-node > .thread-session-details .task-checklist-card, .bot-chat-node > .thread-session-details .bot-chat-parent-tasks, .thread.session .thread-tasks-toggle',
        maxCount: 0
      },
      {
        id: 'retorno-children-below-parent-bar',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node > .bot-chat-children',
        minCount: 1
      },
      {
        id: 'retorno-thread-body-expanded',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node > .thread-session-details .thread-body[data-dom-key="thread-body:session:bot-vis-retorno:a1770001-0000-4000-8000-000000000002"]',
        count: 1,
        textIncludes: ['Retorno', 'Item 177 Estágio 2 concluído — PR único aberto', '…'],
        textNotIncludes: ['Estágio 2 concluído: atualizei', 'Estágio 2 concluído atualizei']
      },
      {
        id: 'retorno-worker-no-active-class',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread.st-worker-active',
        maxCount: 0
      },
      {
        id: 'retorno-same-worktree-two-children',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node[data-chat-source="session"] > .bot-chat-children[data-chat-kind="handoff"] .bot-chat-child',
        count: 2
      },
      {
        id: 'retorno-worker-concluded-clean-isolation',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread.is-worker-linked',
        count: 1,
        textIncludes: ['Finalizar retorno do handoff 177', '● Concluído'],
        textNotIncludes: [
          'Worker paralelo na mesma worktree',
          'npm run test:file -- src/ui-audit.test.ts',
          'rodando',
          'Aguardando',
          'bash'
        ]
      },
      {
        id: 'retorno-worker-concluded-no-active-tool-pill',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread-tool-line, .bot-chat-child[data-chat-child="ctx_ui177_done"] .tool-pill',
        maxCount: 0
      },
      {
        id: 'retorno-worker-concluded-l1-no-elapsed',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui177_done"] .thread-row-1 .thread-head-meta .thread-state.st-done',
        count: 1,
        textIncludes: ['● Concluído'],
        textNotIncludes: ['rodando', 'Aguardando', '⏳', '·']
      },
      {
        id: 'retorno-same-worktree-running-isolated',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui168_same_wt_running"] .thread.is-worker-linked',
        count: 1,
        textIncludes: ['Worker paralelo na mesma worktree', '● rodando', 'Terminal', 'npm run test:file -- src/ui-audit.test.ts'],
        textNotIncludes: ['Finalizar retorno do handoff 177', 'Item 177 Worker']
      },
      {
        id: 'retorno-same-worktree-running-active-class',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui168_same_wt_running"] .thread.is-worker-linked.st-worker-active.is-worker-active',
        count: 1
      },
      {
        id: 'retorno-same-worktree-running-tool-pill',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui168_same_wt_running"] .thread-tool-line .tool-pill',
        count: 1,
        textIncludes: ['Terminal', 'npm run test:file -- src/ui-audit.test.ts']
      },
      {
        id: 'retorno-item-prefix-stripped',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui168_same_wt_running"] .thread-title-row .thread-title-text',
        count: 1,
        textIncludes: ['Worker paralelo na mesma worktree'],
        textNotIncludes: ['Item 177']
      },
      {
        id: 'retorno-item-badge-present',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-child[data-chat-child="ctx_ui168_same_wt_running"] .thread-item-link',
        count: 1,
        textIncludes: ['Item #177']
      },
      {
        id: 'handoff-return-toggle-labeled',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node[data-chat-source="session"] > .thread-session-details > .thread-session-extra > .thread-session-toggle',
        count: 1,
        textIncludes: ['Retorno'],
        attrs: { 'aria-expanded': 'true' }
      },
      {
        id: 'handoff-return-toggle-label-span',
        scopeBot: 'bot-vis-retorno',
        selector: '.bot-chat-node[data-chat-source="session"] > .thread-session-details > .thread-session-extra > .thread-session-toggle .thread-session-toggle-label',
        count: 1,
        textIncludes: ['Retorno']
      },
      {
        id: 'handoff-return-toggle-hidden-when-empty',
        scopeBot: 'bot-vis-retorno',
        selector: `.thread.session.thread-session-details[data-thread-key="session:bot-vis-retorno:${retornoEmptyChatId}"] .thread-session-toggle`,
        maxCount: 0
      },
      {
        id: 'handoff-only-non-empty-toggle',
        scopeBot: 'bot-vis-retorno',
        selector: '.thread-session-details .thread-session-toggle',
        count: 1
      },
      {
        id: 'handoff-return-extra-clean-ellipsis',
        scopeBot: 'bot-vis-retorno',
        selector: '.pedido-mail-extra',
        count: 1,
        textIncludes: ['atualizei a fixture geométrica', '…'],
        textNotIncludes: ['Estágio 2 concluído']
      },
      {
        id: 'handoff-return-block-label',
        scopeBot: 'bot-vis-retorno',
        selector: '.pedido-mail-line > .k',
        count: 1,
        textIncludes: ['Retorno']
      }
    ]
  }
}
