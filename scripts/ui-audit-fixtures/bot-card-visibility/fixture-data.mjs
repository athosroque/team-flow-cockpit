import {
  NOW_MS,
  minutesAgo,
  secondsAgo,
  hoursAgo,
  cleanHomeSeries,
  homeChatRef,
  recentChat,
  taskChecklist,
  workerRoundSeries,
  chartFields,
  createBot,
  createWorker,
  createSessionWorker,
  createItem
} from '../shared.mjs'

export function buildBotCardVisibilityData() {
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
    activeChatsCount: 2,
    openItemsCount: 2,
    activeNonHomeChats: [
      recentChat({
        chatId: 'chat-101',
        title: 'Handoff simultâneo A — item 101',
        atMs: minutesAgo(4),
        roundsCount: 4,
        contextPct: 20,
        isRunning: true
      }),
      recentChat({
        chatId: 'chat-102',
        title: 'Handoff simultâneo B — item 102',
        atMs: minutesAgo(3),
        roundsCount: 3,
        contextPct: 15,
        isRunning: true
      })
    ],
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
    updatedAtMs: minutesAgo(2),
    usage: {
      createdAtMs: minutesAgo(12),
      executionStartedAtMs: minutesAgo(12),
      queueDurationMs: 0,
      timeStatus: 'running',
      delegatedSessions: [
        {
          sessionId: 'chat-101',
          chatId: 'chat-101',
          messageId: 'msg-ui191-101',
          handoffMessageId: 'msg-ui191-101'
        }
      ]
    }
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
    updatedAtMs: minutesAgo(1),
    usage: {
      createdAtMs: minutesAgo(11),
      executionStartedAtMs: minutesAgo(11),
      queueDurationMs: 0,
      timeStatus: 'running',
      delegatedSessions: [
        {
          sessionId: 'chat-102',
          chatId: 'chat-102',
          messageId: 'msg-ui191-102',
          handoffMessageId: 'msg-ui191-102'
        }
      ]
    }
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

  const delegTwoHomeId = 'a1910001-0000-4000-8000-000000000001'
  const delegTwoOwner = createBot({
    id: 'bot-vis-deleg-two',
    folder: 'vis-deleg-two',
    name: 'Vis-Dono-Dois',
    roleLabel: 'Visibilidade · Bot dono com duas delegações',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#475569',
    liveState: 'idle',
    activeChatsCount: 0,
    openItemsCount: 2,
    chatRounds: cleanHomeSeries(minutesAgo(27)),
    chatUsageId: delegTwoHomeId,
    telemetryChat: homeChatRef(delegTwoHomeId, minutesAgo(27)),
    latestChat: homeChatRef(delegTwoHomeId, minutesAgo(27)),
    lastActivityAtMs: minutesAgo(27)
  })
  const delegExec = createBot({
    id: 'bot-vis-deleg-exec',
    folder: 'vis-deleg-exec',
    name: 'Vis-Executor-Dois',
    roleLabel: 'Visibilidade · Executor de duas delegações',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 0,
    lastActivityAtMs: secondsAgo(8)
  })
  delegExec.activeWorkers = [
    createWorker(delegExec, {
      dispatchId: 'ctx_ui191_deleg_a',
      startedAtMs: minutesAgo(6),
      lastOutputAtMs: secondsAgo(8),
      title: 'Delegação ativa A',
      fullTitle: 'Delegação ativa A',
      itemNumber: 181,
      itemTitle: 'Delegação ativa A',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item191-deleg-a',
      workspaceId: 'ws-ui191-deleg-a'
    }),
    createWorker(delegExec, {
      dispatchId: 'ctx_ui191_deleg_b',
      startedAtMs: minutesAgo(5),
      lastOutputAtMs: secondsAgo(10),
      title: 'Delegação ativa B',
      fullTitle: 'Delegação ativa B',
      itemNumber: 182,
      itemTitle: 'Delegação ativa B',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item191-deleg-b',
      workspaceId: 'ws-ui191-deleg-b'
    })
  ]
  const delegItemA = createItem({
    number: 181,
    title: 'Delegação ativa A',
    bot: delegTwoOwner,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 35,
    nextStepLabel: 'Executar delegação A',
    linkedDispatches: ['ctx_ui191_deleg_a'],
    createdAtMs: minutesAgo(9),
    updatedAtMs: minutesAgo(1)
  })
  delegItemA.assigneeBotName = 'Vis-Executor-Dois'
  const delegItemB = createItem({
    number: 182,
    title: 'Delegação ativa B',
    bot: delegTwoOwner,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 45,
    nextStepLabel: 'Executar delegação B',
    linkedDispatches: ['ctx_ui191_deleg_b'],
    createdAtMs: minutesAgo(8),
    updatedAtMs: minutesAgo(1)
  })
  delegItemB.assigneeBotName = 'Vis-Executor-Dois'

  const toolEmptyHomeId = 'a1910002-0000-4000-8000-000000000001'
  const toolEmptyBot = createBot({
    id: 'bot-vis-tool-empty',
    folder: 'vis-tool-empty',
    name: 'Vis-Tool-Vazia',
    roleLabel: 'Visibilidade · Tool input vazio',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#7c3aed',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(20)),
    chatUsageId: toolEmptyHomeId,
    telemetryChat: homeChatRef(toolEmptyHomeId, minutesAgo(20)),
    latestChat: homeChatRef(toolEmptyHomeId, minutesAgo(20)),
    lastActivityAtMs: secondsAgo(5)
  })
  toolEmptyBot.activeWorkers = [
    createWorker(toolEmptyBot, {
      dispatchId: 'ctx_ui191_tool_empty',
      startedAtMs: minutesAgo(2),
      lastOutputAtMs: secondsAgo(5),
      title: 'Ajustar tool pill vazia',
      fullTitle: 'Ajustar tool pill vazia',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item191-tool-empty',
      workspaceId: 'ws-ui191-tool-empty',
      toolName: 'edit_file',
      toolInput: '{}',
      fullToolText: 'edit_file: {}'
    })
  ]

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
      retornoBot,
      delegTwoOwner,
      delegExec,
      toolEmptyBot
    ],
    items: [
      item,
      multiItem101,
      multiItem102,
      localItem,
      waitingItem,
      retornoItem,
      delegItemA,
      delegItemB
    ],
    edges
  }
}
