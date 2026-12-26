import { NOW_MS, NARROW_WIDTH, DRAWER_MID_WIDTH, WIDE_WIDTH, DEFAULT_CONTEXT_LIMIT, minutesAgo, cleanHomeSeries, homeChatRef, taskChecklist, workerRoundUsage, createBot, createItem, createSnapshot, scenarioBase } from './shared.mjs'

export function buildDrawerItemInsights() {
  const homeId = 'a1430000-0000-4000-8000-000000000001'
  const itemTitle = 'Drawer com insights de workers, triagem, skills e tempo'
  const dispatchW1 = 'ctx_ui143_orca_insights_w1'
  const dispatchW2 = 'ctx_ui143_orca_insights_w2'
  const dispatchW3 = 'ctx_ui143_orca_insights_w3'
  const dispatchW4 = 'ctx_ui143_orca_insights_w4'
  const handoffChatId = 'a1610000-0000-4000-8000-000000000001'
  const handoffHomeId = 'a1610000-0000-4000-8000-000000000002'
  const workerStartedW1 = minutesAgo(50)
  const workerCompletedW1 = minutesAgo(36)
  const workerStartedW2 = minutesAgo(35)
  const workerCompletedW2 = minutesAgo(13)
  const workerStartedW3 = minutesAgo(12)
  const workerStartedW4 = minutesAgo(49)
  const workerCompletedW4 = minutesAgo(37)
  const w1Usage = workerRoundUsage({
    nowMs: workerCompletedW1,
    total: 4,
    startContext: 86_000,
    endContext: 128_000,
    stepMinutes: 2
  })
  const w2Usage = workerRoundUsage({
    nowMs: workerCompletedW2,
    total: 5,
    startContext: 120_000,
    endContext: 342_000,
    stepMinutes: 3
  })
  const w3Usage = workerRoundUsage({
    nowMs: NOW_MS,
    total: 3,
    startContext: 40_000,
    endContext: 64_000,
    stepMinutes: 3
  })
  const w4Usage = workerRoundUsage({
    nowMs: workerCompletedW4,
    total: 3,
    startContext: 62_000,
    endContext: 110_000,
    stepMinutes: 2
  })
  const itemTasks = taskChecklist({
    currentTitle: 'Fechar UI Audit 420/560/920px',
    source: 'update_steps',
    steps: [
      { title: 'Implementar leitor read-only e RPC action:item-insights', status: 'done' },
      { title: 'Fechar UI Audit 420/560/920px', status: 'in_progress' }
    ]
  })
  const bot = createBot({
    id: 'bot-orca-insights',
    folder: 'orca-insights',
    name: 'Orca-Insights',
    roleLabel: 'Dev · Insights do Drawer',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#0284c7',
    liveState: 'idle',
    openItemsCount: 1,
    chatRounds: cleanHomeSeries(minutesAgo(20)),
    chatUsageId: homeId,
    telemetryChat: homeChatRef(homeId, minutesAgo(20)),
    latestChat: homeChatRef(homeId, minutesAgo(20)),
    lastActivityAtMs: minutesAgo(1)
  })
  const handoffBot = createBot({
    id: 'bot-orca-dev',
    folder: 'orca-dev',
    name: 'Orca-Dev',
    roleLabel: 'Dev · Implementação do Drawer',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(18)),
    chatUsageId: handoffHomeId,
    telemetryChat: homeChatRef(handoffHomeId, minutesAgo(18)),
    latestChat: homeChatRef(handoffHomeId, minutesAgo(18)),
    lastActivityAtMs: minutesAgo(1)
  })
  const item = createItem({
    number: 143,
    title: itemTitle,
    bot,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 62,
    nextStepLabel: 'Validar Drawer em 420/560/920px no harness',
    linkedDispatches: [dispatchW1, dispatchW2, dispatchW3, dispatchW4],
    createdAtMs: minutesAgo(52),
    updatedAtMs: minutesAgo(2),
    prNumber: 143,
    prChecks: 'pending',
    tasks: itemTasks
  })
  item.handoffTargetName = 'Orca-Dev'
  item.handoffTargetBotId = 'bot-orca-dev'
  item.assigneeBotName = 'Orca-Dev'
  item.doneMeans =
    'Drawer validado em 420/560/920px; Sem overflow ou colisão geométrica; PR consolidado aberto com checklist marcado'
  item.fullDoneMeans = item.doneMeans
  item.usage = {
    tokens: {
      input: 590_000,
      output: 12_000,
      cacheRead: 17_900_000,
      cacheWrite: 0,
      reasoning: 0
    },
    tokensPartial: false,
    timeStatus: 'running',
    createdAtMs: minutesAgo(52),
    dispatches: {
      [dispatchW1]: {
        dispatchedAtMs: workerStartedW1,
        completedAtMs: workerCompletedW1,
        timingStatus: 'completed',
        workerState: 'succeeded',
        taskTitle: 'Ler bancos Orca e expor RPC sob demanda',
        model: 'deepseek-v4.1-flash',
        tokens: w1Usage.tokens,
        rounds: w1Usage.series,
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      },
      [dispatchW2]: {
        dispatchedAtMs: workerStartedW2,
        completedAtMs: workerCompletedW2,
        timingStatus: 'completed',
        workerState: 'succeeded',
        taskTitle: 'Renderizar os 4 blocos de insights',
        model: 'deepseek-v4.1-flash',
        tokens: w2Usage.tokens,
        rounds: w2Usage.series,
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      },
      [dispatchW3]: {
        dispatchedAtMs: workerStartedW3,
        timingStatus: 'running',
        workerState: 'working',
        taskTitle: 'Auditar Drawer em 420/560/920px',
        model: 'deepseek-v4.1-flash',
        tokens: w3Usage.tokens,
        tokensPartial: true,
        rounds: w3Usage.series,
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      },
      [dispatchW4]: {
        dispatchedAtMs: workerStartedW4,
        completedAtMs: workerCompletedW4,
        timingStatus: 'completed',
        workerState: 'succeeded',
        taskTitle: 'Revisar acessibilidade do grafo',
        model: 'deepseek-v4.1-flash',
        tokens: w4Usage.tokens,
        rounds: w4Usage.series,
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      }
    }
  }
  const workers = [
    {
      dispatchId: dispatchW1,
      taskId: 'task-ui143-w1',
      ordinal: 1,
      workerLabel: 'Worker #1',
      stageLabel: 'Estágio 1 · Leitor read-only',
      cleanTitle: 'Ler bancos Orca e expor RPC sob demanda',
      title: 'Ler bancos Orca e expor RPC sob demanda',
      model: 'deepseek-v4.1-flash',
      effort: 'HIGH',
      status: 'succeeded',
      startedAtMs: workerStartedW1,
      completedAtMs: workerCompletedW1,
      durationMs: 872_000,
      peakContextTokens: 128_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: false,
      tokensTotal: 420_000,
      source: 'item-link'
    },
    {
      dispatchId: dispatchW2,
      taskId: 'task-ui143-w2',
      ordinal: 2,
      workerLabel: 'Worker #2',
      stageLabel: 'Estágio 2 · Render no Drawer',
      cleanTitle: 'Renderizar os 4 blocos de insights',
      title: 'Renderizar os 4 blocos de insights',
      model: 'deepseek-v4.1-flash',
      effort: 'MAX',
      status: 'succeeded',
      startedAtMs: workerStartedW2,
      completedAtMs: workerCompletedW2,
      durationMs: 1_345_000,
      peakContextTokens: 342_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: true,
      tokensTotal: 1_180_000,
      source: 'delegation'
    },
    {
      dispatchId: dispatchW3,
      taskId: 'task-ui143-w3',
      ordinal: 3,
      workerLabel: 'Worker #3',
      stageLabel: 'Estágio 3 · UI Audit Harness',
      cleanTitle: 'Auditar Drawer em 420/560/920px',
      title: 'Auditar Drawer em 420/560/920px',
      model: 'deepseek-v4.1-flash',
      effort: 'HIGH',
      status: 'working',
      inProgress: true,
      startedAtMs: workerStartedW3,
      durationMs: 720_000,
      peakContextTokens: 64_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: false,
      tokensTotal: 96_000,
      source: 'delegation'
    },
    {
      dispatchId: dispatchW4,
      taskId: 'task-ui143-w4',
      ordinal: 4,
      workerLabel: 'Worker #4',
      stageLabel: 'Estágio 4 · Revisão paralela',
      cleanTitle: 'Revisar acessibilidade do grafo',
      title: 'Revisar acessibilidade do grafo',
      model: 'deepseek-v4.1-flash',
      effort: 'HIGH',
      status: 'succeeded',
      startedAtMs: workerStartedW4,
      completedAtMs: workerCompletedW4,
      durationMs: 720_000,
      peakContextTokens: 110_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: false,
      tokensTotal: 300_000,
      source: 'item-link'
    }
  ]
  const itemInsights = {
    itemNumber: 143,
    found: true,
    generatedAtMs: NOW_MS,
    ownerBotId: 'bot-orca-insights',
    ownerBotName: 'Orca-Insights',
    flow: {
      ownerBotId: 'bot-orca-insights',
      ownerBotName: 'Orca-Insights',
      executorBotId: 'bot-orca-dev',
      executorBotName: 'Orca-Dev',
      hasHandoff: true
    },
    handoffs: [
      {
        id: 'handoff-ui143',
        sessionId: handoffChatId,
        chatId: handoffChatId,
        messageId: 'msg_ui143_handoff',
        handoffMessageId: 'msg_ui143_handoff',
        subject: 'Delegar UI Audit do Drawer',
        targetBotId: 'bot-orca-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        botId: 'bot-orca-dev',
        workspaceId: 'ws-ui143-handoff',
        workerDispatchIds: [dispatchW2, dispatchW3],
        workers: [workers[1], workers[2]]
      }
    ],
    workers: {
      total: 4,
      highContextCount: 1,
      items: workers
    },
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 3,
      detectedWorkersCount: 4,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    },
    skills: {
      prescribed: [
        { name: 'clean-code', path: 'skills/clean-code/SKILL.md', source: 'manifesto' },
        { name: 'verify-changes', path: 'skills/verify-changes/SKILL.md', source: 'manifesto' },
        { name: 'design-review', path: 'skills/design-review/SKILL.md', source: 'task-spec' }
      ],
      read: [
        {
          sessionId: 'a1430001-0000-4000-8000-000000000001',
          dispatchId: dispatchW1,
          name: 'clean-code',
          path: 'skills/clean-code/SKILL.md',
          readAtMs: minutesAgo(48),
          outputBytes: 18_432,
          truncated50k: false,
          partial: false,
          sourceTool: 'read'
        },
        {
          sessionId: 'a1430001-0000-4000-8000-000000000002',
          dispatchId: dispatchW2,
          name: 'verify-changes',
          path: 'skills/verify-changes/SKILL.md',
          readAtMs: minutesAgo(30),
          outputBytes: 61_440,
          truncated50k: true,
          partial: false,
          sourceTool: 'skill'
        },
        {
          sessionId: 'a1430001-0000-4000-8000-000000000003',
          dispatchId: dispatchW2,
          name: 'extra-docs',
          path: 'docs/checklist-revisao.md',
          readAtMs: minutesAgo(26),
          outputBytes: 28_672,
          truncated50k: false,
          partial: true,
          sourceTool: 'read'
        }
      ],
      comparison: [
        {
          name: 'clean-code',
          status: 'read',
          prescribedBy: ['manifesto'],
          readCount: 2,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 18_432,
          sourceTools: ['read']
        },
        {
          name: 'verify-changes',
          status: 'read',
          prescribedBy: ['manifesto'],
          readCount: 1,
          truncated50k: true,
          partial: false,
          maxOutputBytes: 61_440,
          sourceTools: ['skill']
        },
        {
          name: 'design-review',
          status: 'unread',
          prescribedBy: ['task-spec'],
          readCount: 0,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 0,
          sourceTools: []
        },
        {
          name: 'extra-docs',
          status: 'extra',
          prescribedBy: [],
          readCount: 1,
          truncated50k: false,
          partial: true,
          maxOutputBytes: 28_672,
          sourceTools: ['read']
        }
      ],
      longReads: [
        {
          sessionId: 'a1430001-0000-4000-8000-000000000001',
          dispatchId: dispatchW1,
          path: 'docs/relatorio-estagio1-insights.md',
          outputBytes: 36_864,
          truncated50k: false,
          readAtMs: minutesAgo(44),
          count: 2,
          sources: ['W#1', 'W#2']
        },
        {
          sessionId: 'a1430001-0000-4000-8000-000000000002',
          dispatchId: dispatchW2,
          path: 'docs/manual-render-drawer-insights.md',
          outputBytes: 52_480,
          truncated50k: true,
          readAtMs: minutesAgo(22),
          count: 1,
          sources: ['W#2']
        }
      ]
    },
    time: {
      windowStartMs: minutesAgo(52),
      windowEndMs: NOW_MS,
      totalMs: 20_000_000,
      workersCompletedMs: 11_680_000,
      inProgressMs: 900_000,
      coordinationMs: 7_420_000,
      pendingPhases: ['validator', 'ci'],
      buckets: [
        { key: 'workers', ms: 11_680_000, pct: 58.4, intervalCount: 2, unavailable: false },
        { key: 'inProgress', ms: 900_000, pct: 4.5, intervalCount: 1, unavailable: false },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', ms: 7_420_000, pct: 37.1, intervalCount: 1, unavailable: false }
      ],
      overlapsResolvedByUnion: true
    }
  }
  return {
    ...scenarioBase(
      'drawer-item-insights',
      'Drawer redesenhado: Grafo DAG interativo, Fluxo, Handoff, Tarefas, Pronto quando e Auditoria (420/560/920px)',
      'Item #143 com Grafo DAG vertical SVG (Bot principal → Handoff → Orca-Dev com workers sequenciais e workers paralelos na raiz), painel inspetor completo, toggle Grafo | Lista, checklist Tarefas (1/2), cache hit no topo, fluxo Dono → Executor, fatiamento compacto sem manifesto, leituras longas deduplicadas (×2), tempo separado com Em curso/Pendentes e blocos PRONTO QUANDO e Auditoria, Skills & Tempo colapsáveis. Geometria auditada em 420, 560 e 920px.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [bot, handoffBot],
      items: [item]
    }),
    itemInsights,
    drawerViewports: [NARROW_WIDTH, DRAWER_MID_WIDTH, WIDE_WIDTH],
    setup: {
      clickAfterProbes: ['[data-toggle-drawer-done="1"]', '[data-toggle-drawer-audit="1"]']
    },
    expectedBotIds: ['bot-orca-insights', 'bot-orca-dev'],
    checks: [
      {
        id: 'drawer-open',
        selector: '.drawer:not([hidden])',
        count: 1
      },
      {
        id: 'drawer-title',
        selector: '.drawer .drawer-title',
        count: 1,
        textIncludes: ['Drawer com insights de workers, triagem, skills e tempo']
      },
      {
        id: 'drawer-flow-row',
        selector: '.drawer .prop-row[data-dom-key="prop:flow:Fluxo"]',
        count: 1,
        textIncludes: ['Fluxo', 'Orca-Insights', '→', 'Orca-Dev']
      },
      {
        id: 'drawer-flow-avatars',
        selector: '.drawer .drawer-flow .avatar img',
        count: 2,
        attrIncludes: { src: 'assets/bot-mascots/' }
      },
      {
        id: 'drawer-tokens-cache-hit',
        selector: '.drawer .prop-row[data-dom-key="prop:tokens:Tokens do item"] .item-cache-hit',
        count: 1,
        textIncludes: ['cache hit ~96,8% · 17,9M lidos']
      },
      {
        id: 'drawer-tokens-cache-read-not-duplicated',
        selector: '.drawer .prop-row[data-dom-key="prop:tokens:Tokens do item"]',
        count: 1,
        textNotIncludes: ['cache lido']
      },
      {
        id: 'drawer-task-checklist',
        selector: '.drawer .task-checklist-card',
        count: 1,
        textIncludes: ['Tarefas', '1/2', 'Fechar UI Audit 420/560/920px']
      },
      {
        id: 'drawer-task-progress',
        selector: '.drawer .task-checklist-progress[role="progressbar"]',
        count: 1,
        attrs: {
          'aria-valuenow': '1',
          'aria-valuemax': '2',
          'aria-valuetext': '1/2'
        }
      },
      {
        id: 'drawer-task-progress-fill',
        selector: '.drawer .task-checklist-progress-fill',
        count: 1,
        attrIncludes: { style: 'width:50%' }
      },
      {
        id: 'drawer-done-expanded',
        selector: '.drawer [data-dom-key="drawer-done"]',
        count: 1,
        attrs: { 'data-drawer-done-state': 'expanded' },
        textIncludes: [
          'Pronto quando',
          'Próximo passo',
          'Drawer validado em 420/560/920px',
          'Sem overflow ou colisão geométrica'
        ]
      },
      {
        id: 'drawer-exec-block',
        selector: '.drawer [data-dom-key="exec-block:143"]',
        count: 1,
        textIncludes: ['Execuções', 'Grafo', 'Lista', 'Inspetor']
      },
      {
        id: 'drawer-exec-no-workers-block',
        selector: '.drawer [data-dom-key="drawer-insights-workers"]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-no-insights-worker-row',
        selector: '.drawer .insights-worker-row',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph',
        selector: '.drawer [data-exec-graph]',
        count: 1,
        attrs: {
          'data-exec-graph-selected': 'worker:ctx_ui143_orca_insights_w3',
          'data-exec-graph-count': '6'
        }
      },
      {
        id: 'drawer-exec-graph-svg',
        selector: '.drawer [data-exec-graph] svg.exec-graph-svg',
        count: 1,
        attrIncludes: { viewBox: '0 0 360' }
      },
      {
        id: 'drawer-exec-graph-nodes',
        selector: '.drawer [data-exec-graph-node]',
        count: 6
      },
      {
        id: 'drawer-exec-graph-worker-nodes',
        selector: '.drawer [data-exec-graph-node^="worker:"]',
        count: 4
      },
      {
        id: 'drawer-exec-graph-legend',
        selector: '.drawer .exec-graph-legend-item',
        count: 5,
        textIncludes: ['Bot principal', 'Handoff', 'Saudável', 'Alerta', 'Ocioso']
      },
      {
        id: 'drawer-exec-handoff-card',
        selector: '.drawer [data-exec-graph-node="handoff:handoff-ui143"]',
        count: 1,
        attrs: { 'data-exec-node-kind': 'handoff', 'data-tone': 'purple' },
        attrIncludes: { 'aria-label': 'Handoff → Orca-Dev' }
      },
      {
        id: 'drawer-exec-graph-root-node',
        selector: '.drawer [data-exec-graph-node="root"]',
        count: 1,
        attrs: { 'data-exec-node-kind': 'root', 'data-tone': 'blue' }
      },
      {
        id: 'drawer-exec-inspector',
        selector: '.drawer [data-exec-inspector]',
        count: 1,
        attrs: {
          'data-exec-inspector-node': 'worker:ctx_ui143_orca_insights_w3',
          'data-exec-inspector-kind': 'worker'
        },
        textIncludes: [
          'Inspetor',
          'Worker #3 · Estágio 3 · UI Audit Harness',
          '● Executando',
          'em andamento',
          'rodada',
          'cache hit',
          'mediana',
          'pico'
        ]
      },
      {
        id: 'drawer-exec-worker-dedupe-w1',
        selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w1"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-dedupe-w2',
        selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w2"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-dedupe-w3',
        selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w3"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-dedupe-w4',
        selector: '.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w4"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-no-duplicate-peak',
        selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .insights-ctx-pill',
        maxCount: 0
      },
      {
        id: 'drawer-exec-worker-rounds-peak',
        selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .exec-rounds',
        count: 1,
        textIncludes: ['pico']
      },
      {
        id: 'drawer-exec-worker-duration',
        selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .exec-time',
        count: 1,
        textIncludes: ['12m']
      },
      {
        id: 'drawer-exec-worker-no-duplicate-duration',
        selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .insights-duration',
        maxCount: 0
      },
      {
        id: 'drawer-insights-section',
        selector: '.drawer .insights-section[data-dom-key="drawer-insights"]',
        count: 1,
        attrs: { 'data-insights-audit-expanded': 'true' }
      },
      {
        id: 'drawer-insights-audit-head',
        selector: '.drawer [data-dom-key="drawer-insights"] .insights-audit-head',
        count: 1,
        textIncludes: ['Auditoria, Skills & Tempo', '3 estágios', '4 skills', '2 leituras longas']
      },
      {
        id: 'drawer-insights-audit-toggle',
        selector: '.drawer [data-toggle-drawer-audit="1"]',
        count: 1,
        attrs: { 'aria-expanded': 'true' },
        textIncludes: ['▾ Recolher']
      },
      {
        id: 'drawer-insights-triage-block',
        selector: '.drawer [data-dom-key="drawer-insights-triage"]',
        count: 1,
        textIncludes: [
          'Triagem / Fatiamento',
          'Fatiamento: 3 estágios detectados · 4 workers acionados · sem manifesto formal'
        ],
        textNotIncludes: ['Sem Manifesto de Divisão registrado']
      },
      {
        id: 'drawer-insights-skills-block',
        selector: '.drawer [data-dom-key="drawer-insights-skills"]',
        count: 1,
        textIncludes: [
          'Skills (Prescritas vs. Lidas)',
          'Lida ✓',
          'Não lida ○',
          'Extra',
          'Truncado > 50 KB',
          'Parcial'
        ]
      },
      {
        id: 'drawer-insights-skill-rows',
        selector: '.drawer .insights-skill-row',
        count: 4
      },
      {
        id: 'drawer-insights-long-reads',
        selector: '.drawer .insights-long-row',
        count: 2,
        textIncludes: ['36 KB', '51 KB', '> 50 KB (truncado)']
      },
      {
        id: 'drawer-insights-long-reads-dedupe',
        selector: '.drawer .insights-long-count',
        count: 1,
        textIncludes: ['×2']
      },
      {
        id: 'drawer-insights-long-reads-sources',
        selector: '.drawer .insights-long-sources',
        count: 1,
        textIncludes: ['(W#1, W#2)']
      },
      {
        id: 'drawer-insights-time-block',
        selector: '.drawer [data-dom-key="drawer-insights-time"]',
        count: 1,
        textIncludes: [
          'Distribuição de tempo',
          'Workers concluídos',
          'Em curso',
          'Coordenação',
          '58,4%',
          '4,5%',
          '37,1%',
          'Pendentes: Validador · CI',
          'Sobreposições resolvidas por união de intervalos'
        ],
        textNotIncludes: ['— sem dados']
      },
      {
        id: 'drawer-insights-time-pending',
        selector: '.drawer .insights-time-pending',
        count: 1,
        textIncludes: ['Pendentes: Validador · CI']
      },
      {
        id: 'drawer-insights-time-bar-segments',
        selector: '.drawer .insights-time-bar .insights-time-seg',
        count: 3
      },
      {
        id: 'drawer-insights-time-bar-in-progress',
        selector: '.drawer .insights-time-seg.is-inProgress',
        count: 1
      },
      {
        id: 'drawer-insights-time-bar-no-ci',
        selector: '.drawer .insights-time-seg.is-ci',
        maxCount: 0
      }
    ]
  }
}
