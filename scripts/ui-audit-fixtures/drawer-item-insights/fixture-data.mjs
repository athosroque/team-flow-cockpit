import {
  NOW_MS,
  DEFAULT_CONTEXT_LIMIT,
  minutesAgo,
  hoursAgo,
  cleanHomeSeries,
  homeChatRef,
  taskChecklist,
  workerRoundUsage,
  createBot,
  createItem
} from '../shared.mjs'

export function buildDrawerItemInsightsData() {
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
  const workerStartedW2 = minutesAgo(26)
  const workerCompletedW2 = minutesAgo(13)
  const workerStartedW3 = minutesAgo(12)
  const workerStartedW4 = minutesAgo(34)
  const workerCompletedW4 = minutesAgo(28)
  const w1Usage = workerRoundUsage({
    nowMs: workerCompletedW1,
    total: 4,
    startContext: 86_000,
    endContext: 128_000,
    missRound: 2,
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
    endContext: 520_000,
    stepMinutes: 2
  })
  const devDelegatedUsage = workerRoundUsage({
    nowMs: minutesAgo(13),
    total: 4,
    startContext: 180_000,
    endContext: 420_000,
    stepMinutes: 5
  })
  const valR1Usage = workerRoundUsage({
    nowMs: minutesAgo(35),
    total: 2,
    startContext: 80_000,
    endContext: 120_000,
    stepMinutes: 1
  })
  const valR2Usage = workerRoundUsage({
    nowMs: minutesAgo(27),
    total: 2,
    startContext: 90_000,
    endContext: 140_000,
    stepMinutes: 1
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
    name: 'Team lead',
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
  const validatorBot = createBot({
    id: 'bot-orca-validador',
    folder: 'orca-validador',
    name: 'Validador-Entregas',
    roleLabel: 'Validação · Auditoria',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'idle',
    activeChatsCount: 0,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(20)),
    chatUsageId: 'a1430000-0000-4000-8000-000000000003',
    telemetryChat: homeChatRef('a1430000-0000-4000-8000-000000000003', minutesAgo(20)),
    latestChat: homeChatRef('a1430000-0000-4000-8000-000000000003', minutesAgo(20)),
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
    'Entrega do Drawer (Onda 2): (1) Drawer validado em 420/560/920px; (2) Sem overflow ou colisão geométrica; (3) PR consolidado aberto com checklist marcado'
  item.fullDoneMeans = item.doneMeans
  item.usage = {
    tokens: {
      input: 590_000,
      output: 12_000,
      cacheRead: 17_900_000,
      cacheWrite: 0,
      reasoning: 42_000
    },
    costBreakdown: {
      opencode: {
        tokens: {
          input: 500_000,
          output: 12_000,
          cacheRead: 10_900_000,
          cacheWrite: 0,
          reasoning: 42_000
        },
        reportedCostUsd: 0.62,
        pricedTokens: 11_454_000,
        unpricedTokens: 0,
        pricingStatus: 'reported'
      },
      antigravity: {
        tokens: {
          input: 90_000,
          output: 0,
          cacheRead: 7_000_000,
          cacheWrite: 0,
          reasoning: 0
        },
        unpricedTokens: 7_090_000,
        pricingStatus: 'unpriced',
        unpricedModels: ['gemini-4-neon'],
        missingFields: ['thinking', 'cacheWrite']
      },
      sharedHomeExcluded: true,
      excludedHomeCount: 1
    },
    tokensPartial: false,
    timeStatus: 'running',
    createdAtMs: minutesAgo(52),
    executionDurationMs: 94 * 60_000,
    queueDurationMs: (17 * 60 + 8) * 60_000,
    delegatedSessions: [
      {
        sessionId: handoffChatId,
        messageId: 'msg_ui143_handoff',
        chatId: handoffChatId,
        subject: 'Delegar UI Audit do Drawer',
        depth: 1,
        createdAtMs: minutesAgo(51),
        targetBotId: 'bot-orca-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        model: 'deepseek-v4.1-flash',
        modelContextLimit: DEFAULT_CONTEXT_LIMIT,
        workerDispatchIds: [dispatchW1, dispatchW4, dispatchW2, dispatchW3],
        tokens: devDelegatedUsage.tokens,
        rounds: devDelegatedUsage.series
      },
      {
        sessionId: 'sess-ui143-val-r1',
        messageId: 'msg-ui143-val-r1',
        chatId: 'sess-ui143-val-r1',
        subject: 'Validar R1 · leitura read-only',
        depth: 2,
        createdAtMs: minutesAgo(35),
        targetBotId: 'bot-orca-validador',
        targetBotName: 'Validador-Entregas',
        targetBotFolder: 'orca-validador',
        model: 'deepseek-v4.1-flash',
        modelContextLimit: DEFAULT_CONTEXT_LIMIT,
        workerDispatchIds: [dispatchW1],
        tokens: valR1Usage.tokens,
        rounds: valR1Usage.series
      },
      {
        sessionId: 'sess-ui143-val-r2',
        messageId: 'msg-ui143-val-r2',
        chatId: 'sess-ui143-val-r2',
        subject: 'Validar R2 · revisão do grafo',
        depth: 2,
        createdAtMs: minutesAgo(27),
        targetBotId: 'bot-orca-validador',
        targetBotName: 'Validador-Entregas',
        targetBotFolder: 'orca-validador',
        model: 'deepseek-v4.1-flash',
        modelContextLimit: DEFAULT_CONTEXT_LIMIT,
        workerDispatchIds: [dispatchW4],
        tokens: valR2Usage.tokens,
        rounds: valR2Usage.series
      }
    ],
    dispatches: {
      [dispatchW1]: {
        dispatchedAtMs: workerStartedW1,
        completedAtMs: workerCompletedW1,
        timingStatus: 'completed',
        workerState: 'succeeded',
        taskTitle: 'Onda 1A: ler bancos Orca e expor RPC sob demanda',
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
        taskTitle: 'Onda 2: renderizar os 4 blocos de insights',
        model: 'deepseek-v4.1-flash',
        tokens: w2Usage.tokens,
        rounds: w2Usage.series,
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      },
      [dispatchW3]: {
        dispatchedAtMs: workerStartedW3,
        timingStatus: 'running',
        workerState: 'working',
        taskTitle: 'Micro-fix: auditar Drawer em 420/560/920px',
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
        taskTitle: 'Frente B: revisar acessibilidade do grafo',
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
      cleanTitle: 'Onda 1A: ler bancos Orca e expor RPC sob demanda',
      title: 'Onda 1A: ler bancos Orca e expor RPC sob demanda',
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
      cleanTitle: 'Onda 2: renderizar os 4 blocos de insights',
      title: 'Onda 2: renderizar os 4 blocos de insights',
      model: 'deepseek-v4.1-flash',
      effort: 'MAX',
      status: 'succeeded',
      startedAtMs: workerStartedW2,
      completedAtMs: workerCompletedW2,
      durationMs: 780_000,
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
      cleanTitle: 'Micro-fix: auditar Drawer em 420/560/920px',
      title: 'Micro-fix: auditar Drawer em 420/560/920px',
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
      cleanTitle: 'Frente B: revisar acessibilidade do grafo',
      title: 'Frente B: revisar acessibilidade do grafo',
      model: 'deepseek-v4.1-flash',
      effort: 'HIGH',
      status: 'succeeded',
      startedAtMs: workerStartedW4,
      completedAtMs: workerCompletedW4,
      durationMs: 360_000,
      peakContextTokens: 520_000,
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
    ownerBotName: 'Team lead',
    flow: {
      ownerBotId: 'bot-orca-insights',
      ownerBotName: 'Team lead',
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
      detectedWavesCount: 2,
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
          sourceTools: ['read'],
          readers: [
            { label: 'W#1', kind: 'worker', dispatchId: dispatchW1 },
            { label: 'W#2', kind: 'worker', dispatchId: dispatchW2 },
            { label: 'Orca-Dev', kind: 'handoff', botId: 'bot-orca-dev', botName: 'Orca-Dev' }
          ]
        },
        {
          name: 'verify-changes',
          status: 'read',
          prescribedBy: ['manifesto'],
          readCount: 1,
          truncated50k: true,
          partial: false,
          maxOutputBytes: 61_440,
          sourceTools: ['skill'],
          readers: [{ label: 'Orca-Dev', kind: 'handoff', botId: 'bot-orca-dev', botName: 'Orca-Dev' }]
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
          sourceTools: ['read'],
          readers: [{ label: 'W#2', kind: 'worker', dispatchId: dispatchW2 }]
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
          sources: ['W#1', 'W#2'],
          readers: [
            { label: 'W#1', kind: 'worker', dispatchId: dispatchW1 },
            { label: 'W#2', kind: 'worker', dispatchId: dispatchW2 }
          ]
        },
        {
          sessionId: 'a1430001-0000-4000-8000-000000000002',
          dispatchId: dispatchW2,
          path: 'docs/manual-render-drawer-insights.md',
          outputBytes: 52_480,
          truncated50k: true,
          readAtMs: minutesAgo(22),
          count: 1,
          sources: ['W#2'],
          readers: [{ label: 'W#2', kind: 'worker', dispatchId: dispatchW2 }]
        }
      ]
    },
    time: {
      windowStartMs: minutesAgo(50),
      windowEndMs: NOW_MS,
      totalMs: 3_000_000,
      executionDurationMs: 94 * 60_000,
      queueDurationMs: (17 * 60 + 8) * 60_000,
      toolActiveDurationMs: 45 * 60_000,
      workersCompletedMs: 1_980_000,
      workersEffortMs: 2_732_000,
      inProgressMs: 720_000,
      coordinationMs: 300_000,
      pendingPhases: ['validator', 'ci'],
      buckets: [
        { key: 'workers', ms: 1_980_000, pct: 66, intervalCount: 3, unavailable: false },
        { key: 'inProgress', ms: 720_000, pct: 24, intervalCount: 1, unavailable: false },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', ms: 300_000, pct: 10, intervalCount: 1, unavailable: false }
      ],
      overlapsResolvedByUnion: true
    }
  }
  const doneCreatedAtMs = minutesAgo(110)
  const doneClosedAtMs = minutesAgo(20)
  const doneW1Started = minutesAgo(105)
  const doneW1Completed = minutesAgo(85)
  const doneW2Started = minutesAgo(70)
  const doneW2Completed = minutesAgo(40)
  const doneW1Usage = workerRoundUsage({
    nowMs: doneW1Completed,
    total: 3,
    startContext: 60_000,
    endContext: 100_000,
    stepMinutes: 5
  })
  const doneW2Usage = workerRoundUsage({
    nowMs: doneW2Completed,
    total: 4,
    startContext: 90_000,
    endContext: 120_000,
    stepMinutes: 4
  })
  const doneDevUsage = workerRoundUsage({
    nowMs: doneClosedAtMs,
    total: 4,
    startContext: 180_000,
    endContext: 420_000,
    stepMinutes: 6
  })
  const donePrincipalUsage = workerRoundUsage({
    nowMs: doneClosedAtMs,
    total: 5,
    startContext: 120_000,
    endContext: 210_000,
    stepMinutes: 8
  })
  const doneItem = {
    key: 'bot-orca-insights#172',
    number: 172,
    title: 'Finalizados 12h com participantes, Drawer coerente e Grafo DAG real',
    status: 'done',
    ownerBotId: 'bot-orca-insights',
    ownerBotName: 'Team lead',
    hostKind: 'local',
    repoName: 'team-flow-cockpit',
    linkedPrUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/172',
    linkedPrNumber: 172,
    linkedPrState: 'MERGED',
    linkedPrChecks: 'pending',
    linkedPrRef: 'athosroque/team-flow-cockpit#172',
    description: 'Item concluído com 4/4 no stepper, PR mergeado coerente e cadeia de participantes reais.',
    doneMeans: 'Finalizados 12h com avatares e duração; Drawer 4/4; Grafo R1→Validador(R1)→R2→Validador(R2)',
    closeNote: 'Mergeado com CI aprovado.',
    assigneeBotName: 'Orca-Dev',
    chatId: homeId,
    chatTitle: 'Home',
    chatIsHome: true,
    linkedDispatches: ['ctx_ui172_done_w1', 'ctx_ui172_done_w2'],
    createdAtMs: doneCreatedAtMs,
    updatedAtMs: doneClosedAtMs,
    closedAtMs: doneClosedAtMs,
    usage: {
      tokens: donePrincipalUsage.tokens,
      tokensPartial: false,
      timeStatus: 'closed',
      createdAtMs: doneCreatedAtMs,
      closedAtMs: doneClosedAtMs,
      principal: {
        chatId: homeId,
        tokens: donePrincipalUsage.tokens,
        rounds: donePrincipalUsage.series,
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      },
      delegatedSessions: [
        {
          sessionId: 'sess-done-dev',
          messageId: 'msg-done-dev',
          chatId: 'sess-done-dev',
          subject: 'Delegar entrega do Item 172',
          depth: 1,
          createdAtMs: minutesAgo(108),
          targetBotId: 'bot-orca-dev',
          targetBotName: 'Orca-Dev',
          targetBotFolder: 'orca-dev',
          model: 'deepseek-v4.1-flash',
          modelContextLimit: DEFAULT_CONTEXT_LIMIT,
          workerDispatchIds: ['ctx_ui172_done_w1', 'ctx_ui172_done_w2'],
          tokens: doneDevUsage.tokens,
          rounds: doneDevUsage.series
        },
        {
          sessionId: 'sess-done-val-r1',
          messageId: 'msg-done-val-r1',
          chatId: 'sess-done-val-r1',
          subject: 'Validar R1 · finalizados 12h',
          depth: 2,
          createdAtMs: minutesAgo(84),
          targetBotId: 'bot-orca-validador',
          targetBotName: 'Validador-Entregas',
          targetBotFolder: 'orca-validador',
          model: 'deepseek-v4.1-flash',
          modelContextLimit: DEFAULT_CONTEXT_LIMIT,
          workerDispatchIds: ['ctx_ui172_done_w1'],
          tokens: valR1Usage.tokens,
          rounds: valR1Usage.series
        },
        {
          sessionId: 'sess-done-val-r2',
          messageId: 'msg-done-val-r2',
          chatId: 'sess-done-val-r2',
          subject: 'Validar R2 · Drawer e Grafo',
          depth: 2,
          createdAtMs: minutesAgo(39),
          targetBotId: 'bot-orca-validador',
          targetBotName: 'Validador-Entregas',
          targetBotFolder: 'orca-validador',
          model: 'deepseek-v4.1-flash',
          modelContextLimit: DEFAULT_CONTEXT_LIMIT,
          workerDispatchIds: ['ctx_ui172_done_w2'],
          tokens: valR2Usage.tokens,
          rounds: valR2Usage.series
        }
      ],
      dispatches: {
        ctx_ui172_done_w1: {
          dispatchedAtMs: doneW1Started,
          completedAtMs: doneW1Completed,
          timingStatus: 'completed',
          workerState: 'succeeded',
          taskTitle: 'Onda 1A: finalizar Finalizados 12h com participantes',
          model: 'deepseek-v4.1-flash',
          tokens: doneW1Usage.tokens,
          rounds: doneW1Usage.series,
          modelContextLimit: DEFAULT_CONTEXT_LIMIT
        },
        ctx_ui172_done_w2: {
          dispatchedAtMs: doneW2Started,
          completedAtMs: doneW2Completed,
          timingStatus: 'completed',
          workerState: 'succeeded',
          taskTitle: 'Redesenhar Grafo DAG com validador real',
          model: 'deepseek-v4.1-flash',
          tokens: doneW2Usage.tokens,
          rounds: doneW2Usage.series,
          modelContextLimit: DEFAULT_CONTEXT_LIMIT
        }
      }
    }
  }
  const olderDoneItem = {
    key: 'bot-orca-insights#168',
    number: 168,
    title: 'Item finalizado fora da janela de 12h',
    status: 'done',
    ownerBotId: 'bot-orca-insights',
    ownerBotName: 'Team lead',
    hostKind: 'local',
    createdAtMs: hoursAgo(22),
    updatedAtMs: hoursAgo(20),
    closedAtMs: hoursAgo(20)
  }
  const doneHistoryItems = [doneItem, olderDoneItem]
  const doneInsights = {
    itemNumber: 172,
    found: true,
    generatedAtMs: NOW_MS,
    ownerBotId: 'bot-orca-insights',
    ownerBotName: 'Team lead',
    flow: {
      ownerBotId: 'bot-orca-insights',
      ownerBotName: 'Team lead',
      hasHandoff: false
    },
    handoffs: [],
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 0,
      detectedWorkersCount: 0,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    resolvedPr: {
      url: 'https://github.com/athosroque/team-flow-cockpit/pull/172',
      number: 172,
      state: 'merged',
      ref: 'athosroque/team-flow-cockpit#172',
      checks: 'passed',
      source: 'close-note'
    },
    participants: [
      { id: 'bot-orca-insights', name: 'Team lead', folder: 'orca-insights' },
      { id: 'bot-orca-dev', name: 'Orca-Dev', folder: 'orca-dev' },
      { id: 'bot-orca-validador', name: 'Validador-Entregas', folder: 'orca-validador' }
    ],
    taskGroups: [
      {
        actorLabel: 'Team lead',
        actorKind: 'owner',
        phaseLabel: 'Abertura',
        tasks: taskChecklist({
          source: 'update_steps',
          steps: [{ title: 'Abrir entrega do Item 172', status: 'done' }]
        })
      },
      {
        actorLabel: 'Orca-Dev',
        actorKind: 'handoff',
        phaseLabel: 'Handoff',
        tasks: taskChecklist({
          source: 'update_steps',
          steps: [
            { title: 'Implementar resolvedPr e taskGroups', status: 'done' },
            { title: 'Ajustar Drawer 420/560/920', status: 'done' }
          ]
        })
      },
      {
        actorLabel: 'W1',
        actorKind: 'worker',
        phaseLabel: 'Execução',
        dispatchId: 'ctx_ui172_done_w1',
        tasks: taskChecklist({
          source: 'todowrite',
          steps: [
            { title: 'Integrar dados de PR resolvido', status: 'done' },
            { title: 'Conferir Gantt até fechamento', status: 'in_progress' }
          ]
        })
      },
      {
        actorLabel: 'Validador-Entregas',
        actorKind: 'validator',
        phaseLabel: 'Validação',
        tasks: taskChecklist({
          source: 'update_steps',
          steps: [
            { title: 'Revisar PR #172', status: 'done' },
            { title: 'Validar Rodapé Concluído', status: 'done' }
          ]
        })
      }
    ],
    time: {
      windowStartMs: doneCreatedAtMs,
      windowEndMs: doneClosedAtMs,
      totalMs: 5_400_000,
      executionDurationMs: 5_400_000,
      toolActiveDurationMs: 3_000_000,
      workersCompletedMs: 3_000_000,
      workersEffortMs: 3_000_000,
      inProgressMs: 0,
      coordinationMs: 2_400_000,
      pendingPhases: ['validator'],
      buckets: [
        { key: 'workers', ms: 3_000_000, pct: 55.6, intervalCount: 2, unavailable: false },
        { key: 'inProgress', ms: 0, pct: 0, intervalCount: 0, unavailable: false },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', ms: 2_400_000, pct: 44.4, intervalCount: 1, unavailable: false }
      ],
      overlapsResolvedByUnion: true
    }
  }
  return {
    bots: [bot, handoffBot, validatorBot],
    item,
    itemInsights,
    doneInsights,
    doneHistoryItems
  }
}
