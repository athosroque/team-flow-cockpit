import { NOW_MS, NARROW_WIDTH, DRAWER_MID_WIDTH, WIDE_WIDTH, DEFAULT_CONTEXT_LIMIT, minutesAgo, hoursAgo, cleanHomeSeries, homeChatRef, taskChecklist, workerRoundUsage, createBot, createItem, createSnapshot, scenarioBase } from './shared.mjs'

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
  const validatorBot = createBot({
    id: 'bot-orca-validador',
    folder: 'orca-validador',
    name: 'Orca-Validador',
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
      reasoning: 0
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
        targetBotName: 'Orca-Validador',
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
        targetBotName: 'Orca-Validador',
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
      windowStartMs: minutesAgo(50),
      windowEndMs: NOW_MS,
      totalMs: 3_000_000,
      executionDurationMs: 94 * 60_000,
      queueDurationMs: (17 * 60 + 8) * 60_000,
      toolActiveDurationMs: 45 * 60_000,
      workersCompletedMs: 1_980_000,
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
    ownerBotName: 'Orca-Insights',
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
          targetBotName: 'Orca-Validador',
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
          targetBotName: 'Orca-Validador',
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
    ownerBotName: 'Orca-Insights',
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
    ownerBotName: 'Orca-Insights',
    flow: {
      ownerBotId: 'bot-orca-insights',
      ownerBotName: 'Orca-Insights',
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
    time: {
      windowStartMs: doneCreatedAtMs,
      windowEndMs: doneClosedAtMs,
      totalMs: 5_400_000,
      executionDurationMs: 5_400_000,
      toolActiveDurationMs: 3_000_000,
      workersCompletedMs: 3_000_000,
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
    ...scenarioBase(
      'drawer-item-insights',
      'Drawer redesenhado: Grafo DAG interativo, Fluxo, Handoff, Tarefas, Pronto quando e Auditoria (420/560/920px)',
      'Item #143 com Grafo DAG vertical SVG (Bot principal → Coordenador Orca-Dev → R1 Worker #1 → Validador (R1) → R2 Worker #4 → Validador (R2) → R3/R4), nomes completos, nó delegado com ctx% real, Validador real clicável, painel inspetor completo, toggle Grafo | Lista, checklist Tarefas (1/2), cache hit no topo, cadeia de participantes Dono → Executor → Validador, fatiamento compacto sem manifesto, leituras longas deduplicadas (×2), tempo separado com Em curso/Pendentes e blocos PRONTO QUANDO e Auditoria, Skills & Tempo colapsáveis. Fase secundária audita Finalizados em 12h (sem 30d/Todos), pilha de avatares/duração e Drawer de item concluído 4·Concluído (4/4), PR MERGED sem “checks: pendentes”, grid 2 colunas e Grafo R1→Validador→R2 sem colisão. Geometria auditada em 420, 560 e 920px.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: {
      ...createSnapshot({
        language: 'pt-BR',
        bots: [bot, handoffBot, validatorBot],
        items: [item]
      }),
      assetsVersion: 's5-ui143'
    },
    assets: {
      assetsVersion: 's5-ui143',
      bots: {
        'bot-orca-insights': { avatar: 'assets/bot-mascots/D1.svg' },
        'bot-orca-dev': { avatar: 'assets/bot-mascots/B1.svg' },
        'bot-orca-validador': { avatar: 'assets/bot-mascots/E1.svg' }
      }
    },
    itemInsights,
    itemInsightsByNumber: { '172': doneInsights },
    doneHistoryItems,
    drawerViewports: [NARROW_WIDTH, 440, 520, DRAWER_MID_WIDTH, WIDE_WIDTH],
    setup: {
      clickAfterProbes: ['[data-toggle-drawer-done="1"]', '[data-toggle-drawer-audit="1"]']
    },
    secondaryPhases: [
      {
        id: 'drawer-list-validators',
        clicks: ['.drawer [data-exec-view="list"]'],
        waitFor: '.drawer .exec-list .exec-delegated-session[data-delegated-session="sess-ui143-val-r1"]',
        checks: [
          {
            id: 'drawer-list-validator-r1',
            selector: '.drawer .exec-list .exec-delegated-session[data-delegated-session="sess-ui143-val-r1"]',
            count: 1,
            textIncludes: ['Handoff', 'nível 2', 'msg-ui143-val-r1'],
            attrs: { 'data-delegated-msg': 'msg-ui143-val-r1' }
          },
          {
            id: 'drawer-list-validator-r2',
            selector: '.drawer .exec-list .exec-delegated-session[data-delegated-session="sess-ui143-val-r2"]',
            count: 1,
            textIncludes: ['nível 2', 'msg-ui143-val-r2']
          },
          {
            id: 'drawer-list-validator-no-worker-shortcut',
            selector: '.drawer .exec-list .exec-delegated-session[data-delegated-session="sess-ui143-val-r1"] [data-open-item]',
            maxCount: 0
          }
        ]
      },
      {
        id: 'drawer-list-back-to-graph',
        clicks: ['.drawer [data-exec-view="graph"]'],
        waitFor: '.drawer [data-exec-graph] [data-exec-gantt="1"]',
        checks: [
          {
            id: 'drawer-list-back-to-graph-count',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            attrs: {
              'data-exec-graph-count': '8',
              'data-exec-graph-selected': 'worker:ctx_ui143_orca_insights_w3',
              'data-exec-graph-view': 'chain-gantt'
            }
          }
        ]
      },
      {
        id: 'gantt-threshold-w1-cache-miss',
        clicks: ['.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w1"]'],
        waitFor: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w1"]',
        checks: [
          {
            id: 'inspector-w1-cache-miss-amber-badge',
            selector:
              '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w1"] .rr-badge',
            count: 1,
            attrIncludes: { class: 'ctx-tone-amber' },
            textIncludes: ['alerta'],
            textNotIncludes: ['ok']
          },
          {
            id: 'inspector-w1-no-false-300k',
            selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w1"]',
            count: 1,
            textNotIncludes: ['> 300k']
          }
        ]
      },
      {
        id: 'gantt-threshold-w2-healthy',
        clicks: ['.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w2"]'],
        waitFor: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w2"]',
        checks: [
          {
            id: 'inspector-w2-34pct-green-badge',
            selector:
              '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w2"] .rr-badge',
            count: 1,
            attrIncludes: { class: 'ctx-tone-green' },
            textIncludes: ['ok'],
            textNotIncludes: ['alerta']
          },
          {
            id: 'inspector-w2-no-false-300k-or-alert',
            selector: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w2"]',
            count: 1,
            textNotIncludes: ['> 300k', 'alerta']
          }
        ]
      },
      {
        id: 'gantt-threshold-w4-50pct',
        clicks: ['.drawer [data-exec-graph-node="worker:ctx_ui143_orca_insights_w4"]'],
        waitFor: '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w4"]',
        checks: [
          {
            id: 'inspector-w4-52pct-amber-badge',
            selector:
              '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w4"] .rr-badge',
            count: 1,
            attrIncludes: { class: 'ctx-tone-amber' },
            textIncludes: ['alerta'],
            textNotIncludes: ['ok']
          }
        ]
      },
      {
        id: 'finalizados',
        clicks: ['[data-close-drawer="1"]', '[data-items-tab="completed"]'],
        waitFor: '.done-history-list .done-row',
        checks: [
          {
            id: 'finalizados-toolbar-12h',
            selector: '.history-window',
            count: 3,
            textIncludes: ['12h', '24h', '7d'],
            textNotIncludes: ['30d', 'Todos']
          },
          {
            id: 'finalizados-window-12h-active',
            selector: '.history-window[data-history-window="12h"]',
            count: 1,
            attrs: { 'aria-pressed': 'true' },
            textIncludes: ['12h']
          },
          {
            id: 'finalizados-no-30d',
            selector: '.history-window[data-history-window="30d"]',
            maxCount: 0
          },
          {
            id: 'finalizados-row-count-12h',
            selector: '.done-history-list .done-row',
            count: 1
          },
          {
            id: 'finalizados-done-row',
            selector: '.done-row[data-dom-key="done:bot-orca-insights#172"]',
            count: 1,
            textIncludes: [
              '#172',
              'Finalizados 12h com participantes',
              'Concluído',
              'PR #172 · Mergeado'
            ],
            textNotIncludes: ['checks: pendentes']
          },
          {
            id: 'finalizados-participants-stack',
            selector: '.done-participant-stack[data-done-participants="3"]',
            count: 1,
            attrIncludes: {
              title:
                'Bots participantes: Orca-Insights (dono) · Orca-Dev (executor) · Orca-Validador (validador)'
            }
          },
          {
            id: 'finalizados-participants-owner',
            selector: '.done-participant-avatar[data-participant-role="owner"]',
            count: 1,
            attrs: { 'data-participant-tone': 'blue' },
            attrIncludes: { title: 'Orca-Insights (dono)' }
          },
          {
            id: 'finalizados-participants-executor',
            selector: '.done-participant-avatar[data-participant-role="executor"]',
            count: 1,
            attrs: { 'data-participant-tone': 'green' },
            attrIncludes: { title: 'Orca-Dev (executor)' }
          },
          {
            id: 'finalizados-participants-validator',
            selector: '.done-participant-avatar[data-participant-role="validator"]',
            count: 1,
            attrs: { 'data-participant-tone': 'purple' },
            attrIncludes: { title: 'Orca-Validador (validador)' }
          },
          {
            id: 'finalizados-duration',
            selector: '.done-row-duration[data-done-duration="1"]',
            count: 1,
            textIncludes: ['1h30m']
          }
        ]
      },
      {
        id: 'done-drawer',
        clicks: ['[data-open-done-item="bot-orca-insights#172"]'],
        waitFor: '.drawer:not([hidden]) .drawer-stage-stepper[data-drawer-progress="4/4"]',
        checks: [
          {
            id: 'done-drawer-stepper-4-4',
            selector: '.drawer .drawer-stage-stepper',
            count: 1,
            attrs: {
              'data-drawer-progress': '4/4',
              'data-drawer-active-step': '4'
            },
            attrIncludes: { 'aria-label': '4·Concluído (4/4)' },
            textIncludes: ['1·Aberto', '2·Execução', '3·Revisão', '4·Concluído']
          },
          {
            id: 'done-drawer-stepper-steps',
            selector: '.drawer .drawer-stage-step',
            count: 4,
            attrs: { 'data-drawer-step-state': 'done' }
          },
          {
            id: 'done-drawer-stepper-no-pending',
            selector: '.drawer .drawer-stage-step.is-pending',
            maxCount: 0
          },
          {
            id: 'done-drawer-meta-grid',
            selector: '.drawer .drawer-meta-grid .drawer-meta-cell',
            count: 4
          },
          {
            id: 'done-drawer-pr-merged-ci',
            selector: '.drawer .drawer-meta-pr',
            count: 1,
            textIncludes: ['PR #172 · Mergeado', '✓ CI aprovado'],
            textNotIncludes: ['checks: pendentes', '… checks']
          },
          {
            id: 'done-drawer-pr-ci-pill',
            selector: '.drawer .drawer-meta-pr .ci-pill.is-passing',
            count: 1,
            attrs: { 'data-ci-health': 'passed', 'data-ci-normalized': '1' }
          },
          {
            id: 'done-drawer-participants-cell',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:flow:Bots participantes"]',
            count: 1,
            textIncludes: [
              'Bots participantes',
              'Orca-Insights',
              '→',
              'Orca-Dev',
              'Orca-Validador'
            ]
          },
          {
            id: 'done-drawer-participants-chain',
            selector: '.drawer .drawer-participants[data-participant-count="3"]',
            count: 1
          },
          {
            id: 'done-drawer-participants-step-wrappers',
            selector:
              '.drawer .drawer-participants[data-participant-count="3"] > .drawer-participant-step',
            count: 3
          },
          {
            id: 'done-drawer-participants-arrows',
            selector:
              '.drawer .drawer-participants[data-participant-count="3"] > .drawer-participant-step > .drawer-participant-arrow',
            count: 2,
            textIncludes: ['→']
          },
          {
            id: 'done-drawer-participants-no-trailing-arrow',
            selector:
              '.drawer .drawer-participants .drawer-participant-step > .drawer-participant-arrow:last-child',
            maxCount: 0
          },
          {
            id: 'done-drawer-participants-arrow-coupled-chip',
            selector:
              '.drawer .drawer-participants .drawer-participant-step > .drawer-participant-arrow + .drawer-participant',
            count: 2
          },
          {
            id: 'done-drawer-participants-avatars',
            selector: '.drawer .drawer-participants .avatar img',
            count: 3,
            attrIncludes: { src: 'assets/bot-mascots/' }
          },
          {
            id: 'done-drawer-participant-validator',
            selector: '.drawer .drawer-participant[data-participant-role="validator"]',
            count: 1,
            attrs: { 'data-participant-tone': 'purple' },
            attrIncludes: { title: 'Orca-Validador (validador)' }
          },
          {
            id: 'done-drawer-time-brt',
            selector: '.drawer .drawer-meta-time',
            count: 1,
            textIncludes: ['1h30m', 'BRT'],
            textNotIncludes: ['UTC']
          },
          {
            id: 'done-drawer-exec-graph',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            attrs: { 'data-exec-graph-count': '6', 'data-exec-graph-view': 'chain-gantt' }
          },
          {
            id: 'done-drawer-exec-graph-chain',
            selector: '.drawer [data-exec-graph] [data-exec-graph-chain="1"]',
            count: 1,
            textIncludes: ['Orca-Insights', 'Orca-Dev', 'Orca-Validador']
          },
          {
            id: 'done-drawer-exec-graph-gantt',
            selector: '.drawer [data-exec-graph] [data-exec-gantt="1"]',
            count: 1,
            attrs: { 'data-exec-gantt-rows': '4', 'data-exec-gantt-pause': '0' },
            textIncludes: ['BRT', 'R1 · Onda 1A', 'R2 · Validador'],
            textNotIncludes: ['4..', 'Concluído · Concluído']
          },
          {
            id: 'done-drawer-gantt-tooltip',
            selector: '.drawer .exec-graph-gantt > .exec-gantt-tooltip[data-exec-gantt-tooltip="1"]',
            count: 1,
            attrs: { role: 'status', 'aria-live': 'polite' },
            textIncludes: ['Concluído', 'BRT', 'Contexto pico:'],
            textNotIncludes: ['Concluído · Concluído']
          },
          {
            id: 'done-drawer-gantt-label-short',
            selector: '.drawer .exec-graph-gantt .exec-graph-gantt-label',
            count: 4,
            textIncludes: ['R1 · Onda 1A', 'R2 · Validador', 'Orca-Validador'],
            textNotIncludes: ['4..', 'Validar R1', 'Validar R2']
          },
          {
            id: 'done-drawer-gantt-no-native-title',
            selector: '.drawer .exec-graph-gantt [title], .drawer .exec-graph-gantt[title]',
            maxCount: 0
          },
          {
            id: 'done-drawer-exec-graph-nodes',
            selector: '.drawer [data-exec-graph-node]',
            count: 7
          },
          {
            id: 'done-drawer-exec-graph-chain-chips',
            selector: '.drawer [data-exec-graph-chain-chip="1"]',
            count: 3
          },
          {
            id: 'done-drawer-exec-graph-gantt-rows',
            selector: '.drawer [data-exec-gantt-row]',
            count: 4
          },
          {
            id: 'done-drawer-exec-graph-validators',
            selector: '.drawer [data-exec-node-kind="validator"]',
            count: 3,
            textIncludes: ['Orca-Validador']
          },
          {
            id: 'done-drawer-chain-validator-role',
            selector: '.drawer .exec-graph-chain-chip[data-exec-node-kind="validator"]',
            count: 1,
            attrs: { 'data-exec-node-role': 'Validador (R1)', 'data-tone': 'green' }
          },
          {
            id: 'done-drawer-gantt-validator-r1',
            selector: '.drawer [data-exec-gantt-row="validator:sess-done-val-r1"]',
            count: 1,
            attrs: { 'data-exec-node-role': 'Validador (R1)', 'data-tone': 'purple' }
          },
          {
            id: 'done-drawer-gantt-validator-r2',
            selector: '.drawer [data-exec-gantt-row="validator:sess-done-val-r2"]',
            count: 1,
            attrs: { 'data-exec-node-role': 'Validador (R2)', 'data-tone': 'purple' }
          },
          {
            id: 'done-drawer-exec-graph-full-names',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            textIncludes: [
              'Orca-Insights',
              'Orca-Dev',
              'Orca-Validador',
              'R1 · Onda 1A',
              'R2 · Validador'
            ],
            textNotIncludes: ['4..', 'Concluído · Concluído']
          },
          {
            id: 'done-drawer-exec-graph-delegated-ctx',
            selector: '.drawer .exec-graph-chain-chip[data-exec-graph-node="handoff:sess-done-dev"]',
            count: 1,
            attrs: {
              'data-exec-node-kind': 'handoff',
              'data-exec-node-role': 'Coordenador',
              'data-tone': 'purple'
            },
            attrIncludes: {
              'aria-label': 'Orca-Dev · Handoff · Delegar entrega do Item 172',
              title: 'Coordenador · Handoff · 42% · 4 rodadas'
            },
            textIncludes: ['Orca-Dev']
          },
          {
            id: 'done-drawer-exec-graph-s5-avatars',
            selector: '.drawer .exec-graph-chain-chip .exec-graph-chain-avatar img',
            count: 3,
            attrIncludes: { src: '../assets/bot-mascots/' }
          },
          {
            id: 'done-drawer-exec-graph-s5-owner-avatar',
            selector: '.drawer .exec-graph-chain-chip[data-exec-graph-node="root"] .exec-graph-chain-avatar img',
            count: 1,
            attrs: { src: '../assets/bot-mascots/D1.svg' }
          },
          {
            id: 'done-drawer-exec-graph-s5-no-data-uri',
            selector: '.drawer [data-exec-graph] img[src^="data:image"]',
            maxCount: 0
          },
          {
            id: 'done-drawer-no-next-step',
            selector: '.drawer .drawer-next-banner, .drawer [data-dom-key="drawer-next"]',
            maxCount: 0
          },
          {
            id: 'done-drawer-no-proximo-passo',
            selector: '.drawer:not([hidden])',
            count: 1,
            textNotIncludes: ['Próximo passo', 'Next step']
          },
          {
            id: 'done-drawer-no-live-badge',
            selector:
              '.drawer [data-telemetry-badge="live"], .drawer .drawer-telemetry-badge.is-live, .drawer [data-drawer-live-chip], .drawer .exec-inspector-telemetry.is-live',
            maxCount: 0
          },
          {
            id: 'done-drawer-no-ao-vivo',
            selector: '.drawer:not([hidden])',
            count: 1,
            textNotIncludes: ['ao vivo']
          },
          {
            id: 'done-drawer-s5-owner-avatar',
            selector: '.drawer .drawer-participant[data-participant-role="owner"] .avatar img',
            count: 1,
            attrs: { src: '../assets/bot-mascots/D1.svg' }
          },
          {
            id: 'done-drawer-s5-executor-avatar',
            selector: '.drawer .drawer-participant[data-participant-role="executor"] .avatar img',
            count: 1,
            attrs: { src: '../assets/bot-mascots/B1.svg' }
          },
          {
            id: 'done-drawer-s5-validator-avatar',
            selector: '.drawer .drawer-participant[data-participant-role="validator"] .avatar img',
            count: 1,
            attrs: { src: '../assets/bot-mascots/E1.svg' }
          },
          {
            id: 'done-drawer-edge-r1-validator',
            selector:
              '.drawer [data-exec-graph-edge^="worker:ctx_ui172_done_w1->validator:sess-done-val-r1"]',
            count: 1,
            attrs: { 'data-edge-kind': 'validation' }
          },
          {
            id: 'done-drawer-edge-validator-r2',
            selector:
              '.drawer [data-exec-graph-edge^="validator:sess-done-val-r1->worker:ctx_ui172_done_w2"]',
            count: 1
          },
          {
            id: 'done-drawer-edge-r2-validator',
            selector:
              '.drawer [data-exec-graph-edge^="worker:ctx_ui172_done_w2->validator:sess-done-val-r2"]',
            count: 1,
            attrs: { 'data-edge-kind': 'validation' }
          },
          {
            id: 'done-drawer-edge-no-worker-shortcut',
            selector:
              '.drawer [data-exec-graph-edge^="worker:ctx_ui172_done_w1->worker:ctx_ui172_done_w2"]',
            maxCount: 0
          }
        ]
      },
      {
        id: 'done-drawer-insights',
        clicks: ['[data-toggle-drawer-audit="1"]'],
        waitFor: '.drawer .insights-time',
        checks: [
          {
            id: 'done-insights-audit-head',
            selector: '.drawer .insights-audit-head',
            count: 1,
            textIncludes: [
              'Auditoria, Skills & Tempo',
              '1h30m corridos (50m em workers)'
            ],
            textNotIncludes: ['ativo em tools', 'tempo 1h30m']
          },
          {
            id: 'done-insights-pending-no-ci',
            selector: '.drawer .insights-time-pending',
            count: 1,
            textIncludes: ['Pendentes: Validador'],
            textNotIncludes: ['CI']
          },
          {
            id: 'done-insights-time-no-ci',
            selector: '.drawer [data-dom-key="drawer-insights-time"]',
            count: 1,
            textIncludes: [
              'Distribuição de tempo',
              'Workers concluídos',
              'Coordenação',
              '55,6%',
              '44,4%'
            ],
            textNotIncludes: ['Pendentes: CI', 'Pendentes: Validador · CI', 'CI']
          },
          {
            id: 'done-insights-skills-no-false-positives',
            selector: '.drawer [data-dom-key="drawer-insights-skills"]',
            count: 1,
            textNotIncludes: ['grep', 'rg']
          }
        ]
      },
      {
        id: 'done-validator-click',
        clicks: ['.drawer [data-exec-graph-node="validator:sess-done-val-r1"]'],
        waitFor: '.drawer [data-exec-inspector-node="validator:sess-done-val-r1"]',
        checks: [
          {
            id: 'done-drawer-validator-selected',
            selector: '.drawer [data-exec-graph]',
            count: 1,
            attrs: { 'data-exec-graph-selected': 'validator:sess-done-val-r1' }
          },
          {
            id: 'done-drawer-validator-inspector',
            selector:
              '.drawer [data-exec-inspector-node="validator:sess-done-val-r1"][data-exec-inspector-kind="validator"]',
            count: 1,
            textIncludes: [
              'Inspetor',
              'Validador (R1)',
              'Orca-Validador',
              'Abrir chat ↗',
              'mediana',
              'pico'
            ]
          },
          {
            id: 'done-drawer-validator-open-chat',
            selector: '.drawer [data-exec-validator="validator:sess-done-val-r1"] [data-open-bot="bot-orca-validador"]',
            count: 1,
            attrIncludes: { 'data-chat-id': 'sess-done-val-r1' }
          },
          {
            id: 'done-drawer-validator-no-live',
            selector:
              '.drawer [data-telemetry-badge="live"], .drawer .drawer-telemetry-badge.is-live, .drawer .exec-inspector-telemetry.is-live',
            maxCount: 0
          },
          {
            id: 'done-drawer-validator-no-ao-vivo',
            selector: '.drawer:not([hidden])',
            count: 1,
            textNotIncludes: ['ao vivo']
          }
        ]
      }
    ],
    expectedBotIds: ['bot-orca-insights', 'bot-orca-dev', 'bot-orca-validador'],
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
        id: 'drawer-stage-stepper',
        selector: '.drawer .drawer-stage-stepper',
        count: 1,
        attrs: {
          'data-drawer-progress': '3/4',
          'data-drawer-active-step': '3',
          'data-flow-stage': 'auditor'
        },
        attrIncludes: { 'aria-label': '3·Revisão (3/4)' },
        textIncludes: ['1·Aberto', '2·Execução', '3·Revisão', '4·Concluído']
      },
      {
        id: 'drawer-meta-grid',
        selector: '.drawer .drawer-meta-grid .drawer-meta-cell',
        count: 4
      },
      {
        id: 'drawer-participants-cell',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:flow:Bots participantes"]',
        count: 1,
        textIncludes: ['Bots participantes', 'Orca-Insights', '→', 'Orca-Dev', 'Orca-Validador']
      },
      {
        id: 'drawer-participants-chain',
        selector: '.drawer .drawer-participants[data-participant-count="3"]',
        count: 1
      },
      {
        id: 'drawer-participants-step-wrappers',
        selector:
          '.drawer .drawer-participants[data-participant-count="3"] > .drawer-participant-step',
        count: 3
      },
      {
        id: 'drawer-participants-arrows',
        selector:
          '.drawer .drawer-participants[data-participant-count="3"] > .drawer-participant-step > .drawer-participant-arrow',
        count: 2,
        textIncludes: ['→']
      },
      {
        id: 'drawer-participants-no-trailing-arrow',
        selector:
          '.drawer .drawer-participants .drawer-participant-step > .drawer-participant-arrow:last-child',
        maxCount: 0
      },
      {
        id: 'drawer-participants-first-step-no-arrow',
        selector:
          '.drawer .drawer-participants .drawer-participant-step:first-child > .drawer-participant-arrow',
        maxCount: 0
      },
      {
        id: 'drawer-participants-arrow-coupled-chip',
        selector:
          '.drawer .drawer-participants .drawer-participant-step > .drawer-participant-arrow + .drawer-participant',
        count: 2
      },
      {
        id: 'drawer-flow-avatars',
        selector: '.drawer .drawer-participants .avatar img',
        count: 3,
        attrIncludes: { src: 'assets/bot-mascots/' }
      },
      {
        id: 'drawer-tokens-cache-hit',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"] .item-cache-hit',
        count: 1,
        textIncludes: ['cache hit ~96,8% · 17,9M lidos']
      },
      {
        id: 'drawer-tokens-cache-read-not-duplicated',
        selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Tokens do item"]',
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
        id: 'drawer-next-banner',
        selector: '.drawer .drawer-next-banner[data-dom-key="drawer-next"]',
        count: 1,
        attrs: { 'data-next-tone': 'handoff' },
        textIncludes: ['Próximo passo', 'Validar Drawer em 420/560/920px no harness', 'ao vivo']
      },
      {
        id: 'drawer-done-expanded',
        selector: '.drawer [data-dom-key="drawer-done"]',
        count: 1,
        attrs: { 'data-drawer-done-state': 'expanded', 'data-open': 'true' },
        textIncludes: [
          'Pronto quando (3 critérios)',
          'Entrega do Drawer (Onda 2):',
          'Drawer validado em 420/560/920px',
          'Sem overflow ou colisão geométrica'
        ],
        textNotIncludes: ['Próximo passo', '(1)', '(2)', '(3)', '4 critérios']
      },
      {
        id: 'drawer-done-intro-unbadged',
        selector: '.drawer [data-dom-key="drawer-done"] .done-intro[data-done-intro="1"]',
        count: 1,
        textIncludes: ['Entrega do Drawer (Onda 2):'],
        textNotIncludes: ['(1)', '(2)', '(3)']
      },
      {
        id: 'drawer-done-intro-no-num',
        selector: '.drawer [data-dom-key="drawer-done"] .done-intro .done-num',
        maxCount: 0
      },
      {
        id: 'drawer-done-title-criteria-count',
        selector: '.drawer [data-dom-key="drawer-done"] .drawer-done-title',
        count: 1,
        textIncludes: ['Pronto quando (3 critérios)'],
        textNotIncludes: ['4 critérios']
      },
      {
        id: 'drawer-done-preview-hidden-expanded',
        selector: '.drawer [data-dom-key="drawer-done"] .drawer-done-preview',
        maxCount: 0
      },
      {
        id: 'drawer-done-criteria-numbered',
        selector: '.drawer [data-dom-key="drawer-done"] .done-num',
        count: 3
      },
      {
        id: 'drawer-telemetry-badge-live',
        selector: '.drawer .drawer-telemetry-badge[data-telemetry-badge="live"]',
        count: 2,
        textIncludes: ['ao vivo']
      },
      {
        id: 'drawer-no-false-partial',
        selector: '.drawer .drawer-meta .usage-partial, .drawer .drawer-meta [data-telemetry-badge="partial"]',
        maxCount: 0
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
          'data-exec-graph-count': '8',
          'data-exec-graph-view': 'chain-gantt'
        }
      },
      {
        id: 'drawer-exec-graph-chain',
        selector: '.drawer [data-exec-graph] [data-exec-graph-chain="1"]',
        count: 1,
        attrs: { role: 'group' },
        textIncludes: ['Orca-Insights', 'Orca-Dev', 'Orca-Validador']
      },
      {
        id: 'drawer-exec-graph-chain-chips',
        selector: '.drawer [data-exec-graph-chain-chip="1"]',
        count: 3
      },
      {
        id: 'drawer-exec-graph-gantt',
        selector: '.drawer [data-exec-graph] [data-exec-gantt="1"]',
        count: 1,
        attrs: {
          'data-exec-gantt-rows': '6',
          'data-exec-gantt-pause': '0',
          'data-exec-gantt-window': '14:10 → 15:00 BRT'
        },
        textIncludes: ['BRT', 'R1 · Onda 1A', 'R2 · Frente B', 'R3 · Onda 2', 'R4 · Micro-fix'],
        textNotIncludes: ['4..']
      },
      {
        id: 'drawer-exec-graph-gantt-axis',
        selector: '.drawer [data-exec-gantt-axis="1"] .exec-graph-gantt-tick',
        count: 5,
        textIncludes: ['14:10', '14:35', '15:00']
      },
      {
        id: 'drawer-exec-graph-gantt-rows',
        selector: '.drawer [data-exec-gantt-row]',
        count: 6
      },
      {
        id: 'drawer-gantt-tooltip-csp-safe',
        selector: '.drawer .exec-graph-gantt > .exec-gantt-tooltip[data-exec-gantt-tooltip="1"]',
        count: 1,
        attrs: {
          role: 'status',
          'aria-live': 'polite',
          'data-tooltip-node': 'worker:ctx_ui143_orca_insights_w3'
        },
        textIncludes: ['R4 · Micro-fix', '● Executando', '→ agora', 'Contexto pico:', 'cache hit'],
        textNotIncludes: ['Concluído · Concluído']
      },
      {
        id: 'drawer-gantt-tooltip-templates',
        selector: '.drawer .exec-graph-gantt > template[data-exec-gantt-tooltip-template]',
        count: 6
      },
      {
        id: 'drawer-gantt-labels-short',
        selector: '.drawer .exec-graph-gantt .exec-graph-gantt-label',
        count: 6,
        textIncludes: ['R1 · Onda 1A', 'R2 · Frente B', 'R3 · Onda 2', 'R4 · Micro-fix'],
        textNotIncludes: ['4..']
      },
      {
        id: 'drawer-gantt-narrow-bars-no-text',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w4"] .exec-graph-gantt-bar-text, .drawer [data-exec-gantt-row="validator:sess-ui143-val-r1"] .exec-graph-gantt-bar-text, .drawer [data-exec-gantt-row="validator:sess-ui143-val-r2"] .exec-graph-gantt-bar-text',
        maxCount: 0
      },
      {
        id: 'drawer-gantt-wide-bar-text',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w1"] .exec-graph-gantt-bar-text',
        count: 1,
        textIncludes: ['13%']
      },
      {
        id: 'drawer-gantt-no-native-title',
        selector: '.drawer .exec-graph-gantt [title], .drawer .exec-graph-gantt[title]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph-phases-outside-window',
        selector: '.drawer [data-exec-graph-phase]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph-nodes',
        selector: '.drawer [data-exec-graph-node]',
        count: 9
      },
      {
        id: 'drawer-exec-graph-worker-nodes',
        selector: '.drawer [data-exec-graph-node^="worker:"]',
        count: 4
      },
      {
        id: 'drawer-exec-graph-worker-agent-icons',
        selector: '.drawer [data-exec-graph-node^="worker:"] .exec-graph-node-agent-icon',
        count: 4,
        attrIncludes: { src: '../assets/agent-icons/opencode.png' }
      },
      {
        id: 'drawer-exec-graph-worker-no-owner-avatar',
        selector:
          '.drawer [data-exec-graph-node^="worker:"] [src*="bot-mascots"], .drawer [data-exec-graph-node^="worker:"] [src^="data:image"]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph-s5-root-avatar',
        selector: '.drawer .exec-graph-chain-chip[data-exec-graph-node="root"] .exec-graph-chain-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'drawer-exec-graph-s5-handoff-avatar',
        selector:
          '.drawer .exec-graph-chain-chip[data-exec-graph-node="handoff:handoff-ui143"] .exec-graph-chain-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/B1.svg' }
      },
      {
        id: 'drawer-exec-graph-s5-validator-avatar',
        selector:
          '.drawer .exec-graph-chain-chip[data-exec-node-kind="validator"] .exec-graph-chain-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/E1.svg' }
      },
      {
        id: 'drawer-exec-graph-s5-no-data-uri',
        selector: '.drawer [data-exec-graph] img[src^="data:image"]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph-validator-nodes',
        selector: '.drawer [data-exec-node-kind="validator"]',
        count: 3,
        textIncludes: ['Orca-Validador']
      },
      {
        id: 'drawer-exec-graph-validator-row-r1',
        selector: '.drawer [data-exec-gantt-row="validator:sess-ui143-val-r1"]',
        count: 1,
        attrs: { 'data-exec-node-role': 'Validador (R1)', 'data-tone': 'purple' }
      },
      {
        id: 'drawer-exec-graph-validator-row-r2',
        selector: '.drawer [data-exec-gantt-row="validator:sess-ui143-val-r2"]',
        count: 1,
        attrs: { 'data-exec-node-role': 'Validador (R2)', 'data-tone': 'purple' }
      },
      {
        id: 'drawer-exec-graph-full-names',
        selector: '.drawer [data-exec-graph]',
        count: 1,
        textIncludes: [
          'Orca-Insights',
          'Orca-Dev',
          'Orca-Validador',
          'R1 · Onda 1A',
          'R2 · Frente B',
          'R3 · Onda 2',
          'R4 · Micro-fix'
        ],
        textNotIncludes: ['4..', 'Concluído · Concluído']
      },
      {
        id: 'drawer-exec-edge-r1-validator',
        selector:
          '.drawer [data-exec-graph-edge^="worker:ctx_ui143_orca_insights_w1->validator:sess-ui143-val-r1"]',
        count: 1,
        attrs: { 'data-edge-kind': 'validation' }
      },
      {
        id: 'drawer-exec-edge-validator-r2',
        selector:
          '.drawer [data-exec-graph-edge^="validator:sess-ui143-val-r1->worker:ctx_ui143_orca_insights_w4"]',
        count: 1
      },
      {
        id: 'drawer-exec-edge-r2-validator',
        selector:
          '.drawer [data-exec-graph-edge^="worker:ctx_ui143_orca_insights_w4->validator:sess-ui143-val-r2"]',
        count: 1,
        attrs: { 'data-edge-kind': 'validation' }
      },
      {
        id: 'drawer-exec-edge-no-worker-shortcut',
        selector:
          '.drawer [data-exec-graph-edge^="worker:ctx_ui143_orca_insights_w1->worker:ctx_ui143_orca_insights_w4"]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-graph-real-chain-edges',
        selector: '.drawer [data-exec-graph-edge][data-edge-kind="validation"]',
        count: 2
      },
      {
        id: 'drawer-exec-graph-legend',
        selector: '.drawer .exec-graph-legend-item',
        count: 5,
        textIncludes: ['Bot principal', 'Handoff', 'Saudável', 'Alerta', 'Ocioso']
      },
      {
        id: 'drawer-exec-handoff-card',
        selector: '.drawer .exec-graph-chain-chip[data-exec-graph-node="handoff:handoff-ui143"]',
        count: 1,
        attrs: {
          'data-exec-node-kind': 'handoff',
          'data-exec-node-role': 'Coordenador',
          'data-tone': 'purple'
        },
        attrIncludes: {
          'aria-label': 'Orca-Dev · Handoff · Delegar UI Audit do Drawer',
          title: 'Coordenador · Handoff · 42% · 4 rodadas'
        },
        textIncludes: ['Orca-Dev']
      },
      {
        id: 'drawer-exec-handoff-gantt-row',
        selector: '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w1"]',
        count: 1,
        attrs: {
          'data-exec-node-kind': 'worker',
          'data-tone': 'amber',
          'data-ctx-measured': 'true'
        },
        attrIncludes: { class: 'tone-amber' },
        textIncludes: ['R1 · Onda 1A', '14m0s']
      },
      {
        id: 'drawer-gantt-row-w1-cache-miss-bar',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w1"] .exec-graph-gantt-bar.tone-amber.is-alert',
        count: 1
      },
      {
        id: 'drawer-gantt-row-w2-healthy-green',
        selector: '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w2"]',
        count: 1,
        attrs: { 'data-tone': 'green' },
        attrIncludes: { class: 'tone-green' }
      },
      {
        id: 'drawer-gantt-row-w2-green-bar-no-alert',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w2"] .exec-graph-gantt-bar.tone-green:not(.is-alert)',
        count: 1
      },
      {
        id: 'drawer-gantt-row-w3-running-green',
        selector: '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w3"]',
        count: 1,
        attrs: { 'data-tone': 'green' },
        attrIncludes: { class: 'tone-green' }
      },
      {
        id: 'drawer-gantt-row-w4-52pct-amber',
        selector: '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w4"]',
        count: 1,
        attrs: { 'data-tone': 'amber' },
        attrIncludes: { class: 'tone-amber' }
      },
      {
        id: 'drawer-gantt-row-w4-amber-bar-alert',
        selector:
          '.drawer [data-exec-gantt-row="worker:ctx_ui143_orca_insights_w4"] .exec-graph-gantt-bar.tone-amber.is-alert',
        count: 1
      },
      {
        id: 'drawer-exec-graph-root-node',
        selector: '.drawer [data-exec-graph-node="root"]',
        count: 1,
        attrs: { 'data-exec-node-kind': 'root', 'data-tone': 'blue' },
        textIncludes: ['Orca-Insights']
      },
      {
        id: 'drawer-exec-graph-s5-participant-owner-avatar',
        selector: '.drawer .drawer-participant[data-participant-role="owner"] .avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'drawer-exec-graph-s5-participant-executor-avatar',
        selector: '.drawer .drawer-participant[data-participant-role="executor"] .avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/B1.svg' }
      },
      {
        id: 'drawer-exec-graph-s5-participant-validator-avatar',
        selector: '.drawer .drawer-participant[data-participant-role="validator"] .avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/E1.svg' }
      },
      {
        id: 'drawer-meta-time-effective',
        selector: '.drawer .drawer-meta-time',
        count: 1,
        textIncludes: ['Tempo em execução', '1h34m', 'desde', '+ 17h08m em fila'],
        textNotIncludes: ['6h16m']
      },
      {
        id: 'drawer-meta-time-queue',
        selector: '.drawer .drawer-time-queue[data-time-queue="1"]',
        count: 1,
        textIncludes: ['+ 17h08m em fila', 'criado']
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
        id: 'drawer-exec-inspector-token-segments',
        selector:
          '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .exec-token-seg',
        count: 4,
        textIncludes: ['↑', '↻', '↓', 'rodadas']
      },
      {
        id: 'drawer-exec-inspector-token-separators',
        selector:
          '.drawer [data-exec-inspector-node="worker:ctx_ui143_orca_insights_w3"] .exec-token-sep',
        count: 3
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
        textIncludes: [
          'Auditoria, Skills & Tempo',
          '4 estágios',
          '4 skills',
          '2 leituras longas',
          '1h34m corridos (45m em workers)'
        ],
        textNotIncludes: ['ativo em tools', 'tempo 1h34m']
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
          'Fatiamento: 4 estágios detectados · 4 workers acionados · sem manifesto formal'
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
        ],
        textNotIncludes: ['grep', 'rg']
      },
      {
        id: 'drawer-insights-skill-names',
        selector: '.drawer .insights-skill-list .insights-skill-name',
        count: 4,
        textIncludes: ['clean-code', 'verify-changes', 'design-review', 'extra-docs'],
        textNotIncludes: ['grep', 'rg']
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
          '66,0%',
          '24,0%',
          '10,0%',
          'Pendentes: Validador · CI',
          'Sobreposições resolvidas por união de intervalos'
        ],
        textNotIncludes: ['— sem dados', 'ativo em tools']
      },
      {
        id: 'drawer-insights-time-total-100',
        selector: '.drawer .insights-time-legend .insights-time-row',
        count: 3,
        textIncludes: ['66,0%', '24,0%', '10,0%']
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
