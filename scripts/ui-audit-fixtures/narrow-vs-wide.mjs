import { NOW_MS, WIDE_WIDTH, minutesAgo, secondsAgo, hoursAgo, cleanHomeSeries, homeChatRef, recentChat, taskChecklist, workerRoundSeries, chartFields, createBot, createWorker, createSessionWorker, createItem, createSnapshot, scenarioBase } from './shared.mjs'

export function buildNarrowVsWide() {
  const arquitetoHomeId = 'a1530005-0000-4000-8000-000000000001'
  const arquitetoEndedId = 'a1530005-0000-4000-8000-000000000002'
  const analistaHomeId = 'a1530005-0000-4000-8000-000000000003'
  const integradorHomeId = 'a1530005-0000-4000-8000-000000000004'
  const integradorChatId = 'a1530005-0000-4000-8000-000000000005'
  const arquitetoHomeTasks = taskChecklist({
    source: 'todowrite',
    steps: [
      { title: 'Revisar topologia de filas', status: 'done' },
      { title: 'Migrar filas para worker pool', status: 'done' },
      { title: 'Validar contrato da API v2', status: 'done' },
      { title: 'Rodar testes de carga no pool', status: 'done' },
      { title: 'Atualizar documentação de filas', status: 'done' },
      { title: 'Reportar entrega ao coordenador', status: 'done' }
    ]
  })
  const arquitetoWorkerTasks = taskChecklist({
    currentTitle: 'Migrar filas para worker pool',
    source: 'update_steps',
    steps: [
      { title: 'Mapear filas atuais do worker pool', status: 'done' },
      { title: 'Extrair métricas de vazão por fila', status: 'done' },
      { title: 'Ajustar contrato do pool de workers', status: 'done' },
      { title: 'Migrar filas para worker pool', status: 'in_progress' },
      { title: 'Rodar suíte de integração do worker pool', status: 'pending' },
      { title: 'Reportar evidências do PR #301', status: 'pending' }
    ]
  })
  const arquitetoItemTasks = taskChecklist({
    currentTitle: 'Rodar suíte de integração do worker pool',
    source: 'update_steps',
    steps: [
      { title: 'Mapear filas atuais do worker pool', status: 'done' },
      { title: 'Migrar filas para worker pool', status: 'in_progress' },
      { title: 'Rodar suíte de integração do worker pool', status: 'pending' },
      { title: 'Abrir PR e acompanhar checks', status: 'pending' }
    ]
  })

  const arquiteto = createBot({
    id: 'bot-arquiteto-cloud',
    folder: 'arquiteto-cloud',
    name: 'Arquiteto-Cloud',
    roleLabel: 'Arquitetura · Cloud',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 1,
    homeTasks: arquitetoHomeTasks,
    ...chartFields({
      homeChatId: arquitetoHomeId,
      nowMs: NOW_MS,
      total: 22,
      payload: 12,
      startContext: 180_000,
      endContext: 320_000,
      missRound: 16,
      stepMinutes: 5
    }),
    recentNonHomeChat: recentChat({
      chatId: arquitetoEndedId,
      title: 'Revisar topologia de filas',
      atMs: minutesAgo(40),
      roundsCount: 8,
      contextPct: 21
    }),
    lastActivityAtMs: NOW_MS
  })
  const arquitetoWorker = createWorker(arquiteto, {
    dispatchId: 'ctx_ui153_arquiteto_w1',
    agentSessionId: 'a1530005-0000-4000-8000-0000000000aa',
    startedAtMs: minutesAgo(15),
    lastOutputAtMs: secondsAgo(12),
    title: 'Migrar filas para worker pool',
    fullTitle: 'Migrar filas para worker pool',
    itemNumber: 301,
    itemTitle: 'Migrar filas para worker pool',
    workspaceLabel: 'infra-cloud',
    worktreeBranch: 'feat/worker-pool',
    workspaceId: 'ws-ui153-infra',
    toolName: 'bash',
    toolInput: 'npm test -- worker-pool',
    lastMessage: 'Pool de workers ajustado e testes rodando',
    fullLastMessage: 'Pool de workers ajustado e testes rodando',
    tasks: arquitetoWorkerTasks,
    rounds: workerRoundSeries({
      nowMs: NOW_MS,
      total: 4,
      payload: 4,
      startContext: 52_000,
      endContext: 96_000,
      stepMinutes: 3
    })
  })
  arquiteto.activeWorkers = [arquitetoWorker]

  const analista = createBot({
    id: 'bot-analista-qa',
    folder: 'analista-qa',
    name: 'Analista-QA',
    roleLabel: 'QA · Regressão',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'idle',
    openItemsCount: 1,
    needsYouCount: 1,
    chatRounds: cleanHomeSeries(hoursAgo(1)),
    chatUsageId: analistaHomeId,
    telemetryChat: homeChatRef(analistaHomeId, hoursAgo(1)),
    latestChat: homeChatRef(analistaHomeId, hoursAgo(1)),
    lastActivityAtMs: hoursAgo(1)
  })

  const integrador = createBot({
    id: 'bot-integrador-api',
    folder: 'integrador-api',
    name: 'Integrador-API',
    roleLabel: 'Integrações · API',
    avatarSrc: 'assets/bot-mascots/F1.svg',
    accentHex: '#ea580c',
    liveState: 'working',
    activeChatsCount: 2,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(25)),
    chatUsageId: integradorHomeId,
    telemetryChat: homeChatRef(integradorHomeId, minutesAgo(25)),
    latestChat: homeChatRef(integradorHomeId, minutesAgo(25)),
    recentNonHomeChat: recentChat({
      chatId: integradorChatId,
      title: 'Validar contrato da API v2',
      atMs: secondsAgo(10),
      roundsCount: 2,
      contextPct: 6,
      isRunning: true
    }),
    lastActivityAtMs: secondsAgo(10)
  })
  integrador.activeWorkers = [
    createSessionWorker(integrador, {
      chatId: integradorChatId,
      state: 'working',
      startedAtMs: minutesAgo(6),
      lastOutputAtMs: secondsAgo(10),
      title: 'Arquiteto-Cloud: Validar contrato da API v2',
      fullTitle: 'Arquiteto-Cloud: Validar contrato da API v2',
      prompt: 'Validar o contrato da API v2 em paralelo',
      fullPrompt: 'Validar o contrato da API v2 em paralelo',
      rounds: workerRoundSeries({
        nowMs: NOW_MS,
        total: 2,
        payload: 2,
        startContext: 50_000,
        endContext: 60_000,
        stepMinutes: 2
      })
    })
  ]

  const remoteStudio = createBot({
    id: 'bot-remote-studio',
    folder: 'remote-studio',
    name: 'Estúdio-Remoto',
    roleLabel: 'Mídia · Render',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#7c3aed',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    hostId: 'runtime:remote-studio',
    hostKind: 'ssh',
    hostDetail: 'remote-studio',
    hostEnvironment: 'remote-studio',
    lastActivityAtMs: NOW_MS
  })
  remoteStudio.activeWorkers = [
    createWorker(remoteStudio, {
      dispatchId: 'ctx_ui157_remote_studio_w1',
      startedAtMs: minutesAgo(12),
      lastOutputAtMs: secondsAgo(15),
      host: 'SSH',
      hostId: 'runtime:remote-studio',
      hostKind: 'ssh',
      hostDetail: 'remote-studio',
      state: 'working',
      title: 'Renderizar cenas do estúdio',
      fullTitle: 'Renderizar cenas do estúdio',
      workspaceLabel: 'remote-studio-render'
    })
  ]

  const euRunner = createBot({
    id: 'bot-eu-runner',
    folder: 'eu-runner',
    name: 'Runner-EU',
    roleLabel: 'Builds · Runner',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'idle',
    hostId: 'runtime:eu-runner-long-environment-name',
    hostKind: 'ssh',
    hostDetail: 'eu-runner-long-environment-name',
    hostEnvironment: 'eu-runner-long-environment-name',
    chatRounds: cleanHomeSeries(hoursAgo(3)),
    chatUsageId: 'a1570001-0000-4000-8000-000000000001',
    telemetryChat: homeChatRef('a1570001-0000-4000-8000-000000000001', hoursAgo(3)),
    latestChat: homeChatRef('a1570001-0000-4000-8000-000000000001', hoursAgo(3)),
    lastActivityAtMs: hoursAgo(3)
  })

  const fallbackSsh = createBot({
    id: 'bot-fallback-ssh',
    folder: 'fallback-ssh',
    name: 'Bot Remoto Genérico',
    roleLabel: 'Apoio · Remoto',
    avatarSrc: 'assets/bot-mascots/F1.svg',
    accentHex: '#b45309',
    liveState: 'idle',
    hostKind: 'ssh',
    chatRounds: cleanHomeSeries(hoursAgo(4)),
    chatUsageId: 'a1570001-0000-4000-8000-000000000002',
    telemetryChat: homeChatRef('a1570001-0000-4000-8000-000000000002', hoursAgo(4)),
    latestChat: homeChatRef('a1570001-0000-4000-8000-000000000002', hoursAgo(4)),
    lastActivityAtMs: hoursAgo(4)
  })

  const item = createItem({
    number: 301,
    title: 'Migrar filas para worker pool',
    bot: arquiteto,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 72,
    nextStepLabel: 'Rodar suíte de integração do worker pool',
    linkedDispatches: ['ctx_ui153_arquiteto_w1'],
    createdAtMs: minutesAgo(50),
    updatedAtMs: minutesAgo(2),
    prNumber: 301,
    prChecks: 'passed',
    tasks: arquitetoItemTasks
  })
  const needsItem = createItem({
    number: 302,
    title: 'Confirmar janela de manutenção do worker pool',
    bot: analista,
    stage: 'human-gate',
    status: 'needs-you',
    progressPct: 60,
    nextStepLabel: 'Aguardar decisão humana',
    createdAtMs: minutesAgo(20),
    updatedAtMs: minutesAgo(3),
    question: 'Aprovar a janela de manutenção para a migração do worker pool?',
    questionPreview: 'Aprovar a janela de manutenção para a migração do worker pool?'
  })

  return {
    ...scenarioBase(
      'narrow-vs-wide',
      'Largura larga (920px) com múltiplos bots',
      'Render em 920px com bot ativo (worker + gráfico + chat encerrado), bot limpo compacto e bot com chat paralelo rodando; narrowWidth=420 e wideWidth=920 ficam expostos para o Estágio 2 auditar overflow/colisão nas duas larguras.',
      WIDE_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [arquiteto, analista, integrador, remoteStudio, euRunner, fallbackSsh],
      items: [item, needsItem]
    }),
    setup: { expandCharts: ['bot-arquiteto-cloud'] },
    geometryViewports: [420, 520, 560, 920],
    expectedBotIds: [
      'bot-arquiteto-cloud',
      'bot-analista-qa',
      'bot-integrador-api',
      'bot-remote-studio',
      'bot-eu-runner',
      'bot-fallback-ssh'
    ],
    checks: [
      {
        id: 'wide-bot-count',
        selector: '.bots-grid .bot-card[data-bot-card]',
        count: 6
      },
      {
        id: 'host-filter-divider',
        selector: '.bots-toolbar .bots-toolbar-divider',
        count: 1
      },
      {
        id: 'host-filter-control',
        selector: '.bots-toolbar .bots-host-filter .bots-host-btn',
        count: 5,
        textIncludes: ['Todos (6)', 'Local (3)', 'remote-studio (1)', 'SSH (3)']
      },
      {
        id: 'host-filter-local-icon',
        selector: '.bots-toolbar .bots-host-filter [data-host-filter="local"]',
        count: 1,
        textIncludes: ['🖥 Local (3)']
      },
      {
        id: 'host-filter-env-options',
        selector: '.bots-toolbar .bots-host-filter [data-host-filter^="env:"]',
        count: 2,
        textIncludes: ['remote-studio (1)', 'eu-runner-long-environment-name (1)']
      },
      {
        id: 'host-filter-fallback-ssh',
        selector: '.bots-toolbar .bots-host-filter [data-host-filter="ssh"]',
        count: 1,
        textIncludes: ['🌐 SSH (3)']
      },
      {
        id: 'remote-bot-host-badge',
        scopeBot: 'bot-remote-studio',
        selector: '.host-meta.ssh .host-meta-name',
        count: 1,
        textIncludes: ['remote-studio']
      },
      {
        id: 'fallback-ssh-host-badge',
        scopeBot: 'bot-fallback-ssh',
        selector: '.host-meta.ssh .host-meta-name',
        count: 1,
        textIncludes: ['SSH']
      },
      {
        id: 'arquiteto-worker-subcard',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .thread-legend',
        count: 1,
        textIncludes: ['⚡ WORKER #1', 'feat/worker-pool'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'arquiteto-chart-expanded',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-chart-block .bot-bar-col',
        minCount: 1
      },
      {
        id: 'arquiteto-chart-scope',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-chart-scope',
        count: 1,
        textIncludes: ['Home · 22 rodadas']
      },
      {
        id: 'arquiteto-ended-chat',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-secondary-chat-row[data-chat-kind="chat"] .bot-secondary-chat-state',
        count: 1,
        textIncludes: ['· há 40m'],
        textNotIncludes: ['○']
      },
      {
        id: 'arquiteto-ended-chat-direct-parent',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-secondary-chat-row[data-chat-kind="chat"]',
        count: 1,
        textIncludes: ['Chat', 'Revisar topologia de filas', 'ctx 21% · 8r', '· há 40m']
      },
      {
        id: 'arquiteto-worker-title-session',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .thread-title-link',
        count: 1,
        attrs: {
          'data-open-workspace': 'ws-ui153-infra',
          'data-agent-session-id': 'a1530005-0000-4000-8000-0000000000aa'
        }
      },
      {
        id: 'arquiteto-worker-without-parent-chat',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-chat-children',
        maxCount: 0
      },
      {
        id: 'arquiteto-ended-chat-fallback-avatar',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-secondary-chat-link .chat-origin-avatar-fallback',
        count: 1,
        textIncludes: ['💬']
      },
      {
        id: 'arquiteto-worker-static-controls',
        scopeBot: 'bot-arquiteto-cloud',
        selector:
          '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .worker-icon-btn, .thread[data-thread-key="ctx_ui153_arquiteto_w1"] button.thread-worker-name, .thread[data-thread-key="ctx_ui153_arquiteto_w1"] .worker-icon[data-open-workspace], .thread[data-thread-key="ctx_ui153_arquiteto_w1"] .thread-worker-name[data-open-workspace]',
        maxCount: 0
      },
      {
        id: 'analista-compact',
        scopeBot: 'bot-analista-qa',
        selector: '[data-idle-compact="1"]',
        count: 1
      },
      {
        id: 'integrador-running-chat',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session .bot-secondary-chat-main',
        count: 1,
        textIncludes: ['Validar contrato da API v2'],
        textNotIncludes: ['Handoff ·', 'Arquiteto-Cloud:', '💬']
      },
      {
        id: 'integrador-running-chat-title-link',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session .thread-chat-title',
        count: 1,
        attrIncludes: { title: 'Abrir chat do bot', 'aria-label': 'Abrir chat do bot' },
        attrs: { 'data-chat-id': 'a1530005-0000-4000-8000-000000000005' }
      },
      {
        id: 'integrador-handoff-parent-purple-bar',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"][data-chat-source="session"]',
        count: 1,
        textIncludes: ['ctx 6% · 2r', '· agora'],
        textNotIncludes: ['○', 'Handoff ·']
      },
      {
        id: 'integrador-running-chat-avatar',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session .bot-secondary-chat-origin-static .chat-origin-avatar',
        count: 1,
        attrs: { 'data-chat-origin-bot': 'bot-arquiteto-cloud' }
      },
      {
        id: 'integrador-running-chat-avatar-src',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session .bot-secondary-chat-origin-static .chat-origin-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'integrador-no-duplicate-row',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-secondary-chat-row[data-chat-source="recent"]',
        maxCount: 0
      },
      {
        id: 'integrador-no-empty-connector',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-chat-children',
        maxCount: 0
      },
      {
        id: 'no-redundant-open-buttons-wide',
        selector: '.thread-chat-open, .bot-secondary-chat-open',
        maxCount: 0
      },
      {
        id: 'arquiteto-worker-task-checklist',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .thread-tasks-toggle',
        count: 1,
        textIncludes: ['▸ ☑ 3/6'],
        attrs: { 'aria-expanded': 'false' }
      },
      {
        id: 'arquiteto-worker-task-card-absent',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .task-checklist-card',
        maxCount: 0
      },
      {
        id: 'arquiteto-home-task-checklist',
        scopeBot: 'bot-arquiteto-cloud',
        selector:
          '.bot-card[data-bot-card="bot-arquiteto-cloud"] .task-checklist-card[data-task-checklist-context="bot-home"]',
        count: 1,
        textIncludes: ['Tarefas', '6/6'],
        attrs: { 'data-task-checklist-progress': '6/6' }
      },
      {
        id: 'arquiteto-home-collapse-toggle',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '32%', '320,0k / 1M', '22 rodadas'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'arquiteto-recent-collapse-toggle',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recente:', 'Revisar topologia de filas', '40m', '6/6'],
        textNotIncludes: ['Home limpa']
      },
      {
        id: 'arquiteto-worker-sub-line',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Migrar filas para worker pool', '● rodando'],
        textNotIncludes: ['Executando']
      },
      {
        id: 'arquiteto-worker-no-duplicate-sub-line',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'arquiteto-worker-no-green-st-work',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'arquiteto-header-pill-single',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'arquiteto-no-scope-pill',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'integrador-running-chat-blue',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session.is-chat-active.st-chat-active',
        count: 1,
        textIncludes: ['· agora'],
        textNotIncludes: ['Executando', '○']
      },
      {
        id: 'integrador-running-chat-no-green',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session.st-work',
        maxCount: 0
      },
      {
        id: 'integrador-header-pill-single',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['● Handoff ativo'],
        textNotIncludes: ['ativo agora', 'Novo chat ativo']
      },
      {
        id: 'integrador-header-handoff-purple-tone',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-card[data-bot-card="bot-integrador-api"]',
        count: 1,
        attrs: { 'data-activity-tone': 'handoff' }
      },
      {
        id: 'integrador-header-handoff-purple-pill',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-activity-head .bot-activity-pill-handoff[data-activity-pill-tone="handoff"]',
        count: 1,
        textIncludes: ['● Handoff ativo']
      },
      {
        id: 'integrador-no-scope-pill',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'arquiteto-card-no-clean-legacy-text',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'integrador-home-collapse-toggle',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'integrador-card-no-clean-legacy-text',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'needs-topbar-chip-dark-pt',
        selector: '[data-quick="needs"]',
        count: 1,
        textIncludes: ['? 1 Você'],
        attrs: { 'data-needs-count': '1' },
        attrIncludes: { title: 'Itens que dependem de Operador · clique para filtrar/focar Needs you' }
      },
      {
        id: 'needs-row-list-dark-pt',
        selector: '.pipe-row.needs[data-open-item="local:bot-analista-qa:302"]',
        count: 1,
        textIncludes: ['? Precisa de você', 'Decisão humana']
      },
      {
        id: 'needs-human-gate-card-absent-dark-pt',
        selector: '.human-gate, .gate-card, .gate-list, [data-dom-key="human-gate"]',
        maxCount: 0
      },
      {
        id: 'needs-analista-compact-badge',
        scopeBot: 'bot-analista-qa',
        selector: '[data-bot-needs-badge="bot-analista-qa"]',
        count: 1,
        textIncludes: ['? 1'],
        attrIncludes: { title: 'Precisa de você: 1 item · clique para abrir o item em Needs you' }
      },
      {
        id: 'needs-analista-compact-ring',
        scopeBot: 'bot-analista-qa',
        selector: '.bot-avatar-hit.bot-avatar-needs .avatar',
        count: 1
      },
      {
        id: 'needs-analista-compact-selo',
        scopeBot: 'bot-analista-qa',
        selector: '[data-bot-needs-selo="bot-analista-qa"]',
        count: 1,
        textIncludes: ['?']
      },
      {
        id: 'needs-zero-bot-no-indicator-dark-pt',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '[data-bot-needs-badge], [data-bot-needs-selo], .bot-avatar-needs',
        maxCount: 0
      }
    ]
  }
}
