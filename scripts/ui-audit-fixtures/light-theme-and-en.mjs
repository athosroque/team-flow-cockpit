import { NOW_MS, NARROW_WIDTH, minutesAgo, secondsAgo, hoursAgo, cleanHomeSeries, homeChatRef, recentChat, taskChecklist, workerRoundSeries, chartFields, createBot, createWorker, createSessionWorker, createItem, createSnapshot, scenarioBase } from './shared.mjs'

export function buildLightThemeAndEn() {
  const releaseHomeId = 'a1530006-0000-4000-8000-000000000001'
  const releaseEndedId = 'a1530006-0000-4000-8000-000000000002'
  const releaseOriginSessionId = 'a1530006-0000-4000-8000-000000000009'
  const platformHomeId = 'a1530006-0000-4000-8000-000000000003'
  const platformEndedId = 'a1530006-0000-4000-8000-000000000004'
  const validatorHomeId = 'a1530006-0000-4000-8000-000000000005'
  const validatorChatId = 'a1530006-0000-4000-8000-000000000006'
  const endedChatTasks = taskChecklist({
    currentTitle: 'Collect post-release telemetry',
    done: 2,
    total: 5,
    truncated: true,
    source: 'update_steps',
    steps: [
      { title: 'Confirm release notes', status: 'done' },
      { title: 'Archive deploy logs', status: 'done' },
      { title: 'Collect post-release telemetry', status: 'in_progress' },
      { title: 'Notify support channel', status: 'skipped' }
    ]
  })
  const platformWorkerTasks = taskChecklist({
    currentTitle: 'Run UI audit harness checks',
    source: 'update_steps',
    steps: [
      { title: 'Read CODEBASE_MAP and Stage 1 report', status: 'done' },
      { title: 'Build browser-safe task checklist view', status: 'done' },
      { title: 'Integrate collapsed cards in BOTS DO TIME', status: 'done' },
      { title: 'Run UI audit harness checks', status: 'in_progress' },
      { title: 'Validate payload below 256 KiB budget', status: 'pending' },
      { title: 'Commit Stage 2 and report worker_done', status: 'pending' }
    ]
  })
  const platformHomeTasks = taskChecklist({
    source: 'todowrite',
    steps: [
      { title: 'Read release checklist', status: 'done' },
      { title: 'Review retry telemetry', status: 'done' },
      { title: 'Run regression suite', status: 'done' },
      { title: 'Update release notes', status: 'done' },
      { title: 'Archive evidence bundle', status: 'done' },
      { title: 'Report completion to coordinator', status: 'done' }
    ]
  })
  const validatorChatTasks = taskChecklist({
    currentTitle: 'Validate release candidate 1.4',
    source: 'todowrite',
    steps: [
      { title: 'Open release candidate 1.4 pipeline', status: 'done' },
      { title: 'Validate release candidate 1.4', status: 'in_progress' },
      { title: 'Summarize validation gaps', status: 'pending' }
    ]
  })
  const platformItemTasks = taskChecklist({
    currentTitle: 'Verify retry budget under load',
    source: 'update_steps',
    steps: [
      { title: 'Implement retry budget guard', status: 'done' },
      { title: 'Run unit tests for retry policy', status: 'done' },
      { title: 'Verify retry budget under load', status: 'in_progress' },
      { title: 'Publish residual risk notes', status: 'pending' },
      { title: 'Report results to coordinator', status: 'pending' }
    ]
  })

  const releaseCaptain = createBot({
    id: 'bot-release-captain',
    folder: 'release-captain',
    name: 'Release Captain',
    roleLabel: 'Release · Coordination',
    avatarSrc: 'assets/bot-mascots/R3.svg',
    accentHex: '#7c3aed',
    liveState: 'idle',
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(20)),
    chatUsageId: releaseHomeId,
    telemetryChat: homeChatRef(releaseHomeId, minutesAgo(20)),
    latestChat: homeChatRef(releaseHomeId, minutesAgo(20)),
    recentNonHomeChat: recentChat({
      chatId: releaseEndedId,
      title: 'Platform Dev: Post-release checklist follow-up',
      originSessionId: releaseOriginSessionId,
      atMs: minutesAgo(10),
      roundsCount: 3,
      contextPct: 5,
      tasks: endedChatTasks
    }),
    lastActivityAtMs: minutesAgo(10)
  })

  const platformDev = createBot({
    id: 'bot-platform-dev',
    folder: 'platform-dev',
    name: 'Platform Dev',
    roleLabel: 'Platform · Telemetry',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 1,
    homeTasks: platformHomeTasks,
    ...chartFields({
      homeChatId: platformHomeId,
      nowMs: NOW_MS,
      total: 14,
      payload: 14,
      startContext: 120_000,
      endContext: 240_000,
      missRound: 9,
      stepMinutes: 4
    }),
    recentNonHomeChat: recentChat({
      chatId: platformEndedId,
      title: 'Nightly regression triage',
      atMs: hoursAgo(1),
      roundsCount: 6,
      contextPct: 14
    }),
    lastActivityAtMs: NOW_MS
  })
  platformDev.activeWorkers = [
    createWorker(platformDev, {
      dispatchId: 'ctx_ui153_platform_w1',
      startedAtMs: minutesAgo(7),
      lastOutputAtMs: secondsAgo(8),
      title: 'Harden telemetry pipeline retries',
      fullTitle: 'Harden telemetry pipeline retries',
      itemNumber: 401,
      itemTitle: 'Harden telemetry pipeline retries',
      workspaceLabel: 'telemetry-core',
      worktreeBranch: 'feat/retry-budget',
      workspaceId: 'ws-ui153-telemetry',
      toolName: 'edit_file',
      toolInput: 'src/retry.ts',
      lastMessage: 'Retry budget implemented and unit tests green',
      fullLastMessage: 'Retry budget implemented and unit tests green',
      tasks: platformWorkerTasks,
      rounds: workerRoundSeries({
        nowMs: NOW_MS,
        total: 4,
        payload: 4,
        startContext: 44_000,
        endContext: 88_000,
        stepMinutes: 2
      })
    })
  ]

  const lightTreeHomeId = 'a1530006-0000-4000-8000-000000000008'
  const lightTreeChatId = 'a1530006-0000-4000-8000-000000000007'
  const lightTreeBot = createBot({
    id: 'bot-light-tree',
    folder: 'light-tree',
    name: 'Light-Tree',
    roleLabel: 'Light · Clean tree',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#6d28d9',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(15)),
    chatUsageId: lightTreeHomeId,
    telemetryChat: homeChatRef(lightTreeHomeId, minutesAgo(15)),
    latestChat: homeChatRef(lightTreeHomeId, minutesAgo(15)),
    recentNonHomeChat: recentChat({
      chatId: lightTreeChatId,
      title: 'Light tree chat',
      atMs: secondsAgo(4),
      roundsCount: 2,
      contextPct: 7,
      isRunning: true
    }),
    lastActivityAtMs: secondsAgo(4)
  })
  lightTreeBot.activeWorkers = [
    createWorker(lightTreeBot, {
      dispatchId: 'ctx_ui173_light_healthy',
      startedAtMs: minutesAgo(3),
      lastOutputAtMs: secondsAgo(6),
      creatorSessionId: lightTreeChatId,
      title: 'Light tree child',
      fullTitle: 'Light tree child',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item173-light-tree',
      workspaceId: 'ws-ui173-light-tree',
      rounds: workerRoundSeries({
        nowMs: NOW_MS,
        total: 2,
        payload: 2,
        startContext: 30_000,
        endContext: 50_000,
        stepMinutes: 2
      })
    })
  ]

  const deliveryValidator = createBot({
    id: 'bot-delivery-validator',
    folder: 'delivery-validator',
    name: 'Delivery Validator',
    roleLabel: 'QA · Delivery Validation',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 2,
    openItemsCount: 1,
    needsYouCount: 1,
    chatRounds: cleanHomeSeries(minutesAgo(15)),
    chatUsageId: validatorHomeId,
    telemetryChat: homeChatRef(validatorHomeId, minutesAgo(15)),
    latestChat: homeChatRef(validatorHomeId, minutesAgo(15)),
    recentNonHomeChat: recentChat({
      chatId: validatorChatId,
      title: 'Validate release candidate 1.4',
      atMs: secondsAgo(5),
      roundsCount: 2,
      contextPct: 8,
      isRunning: true
    }),
    lastActivityAtMs: secondsAgo(5)
  })
  deliveryValidator.activeWorkers = [
    createSessionWorker(deliveryValidator, {
      chatId: validatorChatId,
      state: 'working',
      startedAtMs: minutesAgo(5),
      lastOutputAtMs: secondsAgo(5),
      title: 'Validate release candidate 1.4',
      fullTitle: 'Validate release candidate 1.4',
      prompt: 'Validate the release candidate 1.4 checklist',
      fullPrompt: 'Validate the release candidate 1.4 checklist',
      tasks: validatorChatTasks,
      rounds: workerRoundSeries({
        nowMs: NOW_MS,
        total: 2,
        payload: 2,
        startContext: 70_000,
        endContext: 80_000,
        stepMinutes: 2
      })
    })
  ]

  const item = createItem({
    number: 401,
    title: 'Harden telemetry pipeline retries',
    bot: platformDev,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 60,
    nextStepLabel: 'Verify retry budget under load',
    linkedDispatches: ['ctx_ui153_platform_w1'],
    createdAtMs: minutesAgo(25),
    updatedAtMs: minutesAgo(1),
    prNumber: 401,
    prChecks: 'pending',
    tasks: platformItemTasks,
    usage: {
      tokens: {
        input: 320_000,
        output: 8_000,
        cacheRead: 4_200_000,
        cacheWrite: 0,
        reasoning: 24_000
      },
      costBreakdown: {
        opencode: {
          tokens: {
            input: 120_000,
            output: 8_000,
            cacheRead: 2_000_000,
            cacheWrite: 0,
            reasoning: 24_000
          },
          reportedCostUsd: 0.28,
          pricedTokens: 2_152_000,
          unpricedTokens: 0,
          pricingStatus: 'reported'
        },
        antigravity: {
          tokens: {
            input: 200_000,
            output: 0,
            cacheRead: 2_200_000,
            cacheWrite: 0,
            reasoning: 0
          },
          unpricedTokens: 2_400_000,
          pricingStatus: 'unpriced',
          unpricedModels: ['gemini-4-neon'],
          missingFields: ['thinking', 'cacheWrite']
        },
        sharedHomeExcluded: true,
        excludedHomeCount: 1
      },
      tokensPartial: false
    }
  })
  const needsItem = createItem({
    number: 402,
    title: 'Approve release candidate 1.4 for production',
    bot: deliveryValidator,
    stage: 'human-gate',
    status: 'needs-you',
    progressPct: 60,
    nextStepLabel: 'Awaiting human decision',
    createdAtMs: minutesAgo(18),
    updatedAtMs: minutesAgo(2),
    question: 'Approve release candidate 1.4 for production?',
    questionPreview: 'Approve release candidate 1.4 for production?'
  })

  const insightsEn401 = {
    itemNumber: 401,
    found: true,
    generatedAtMs: NOW_MS,
    ownerBotId: 'bot-platform-dev',
    ownerBotName: 'Platform Dev',
    flow: {
      ownerBotId: 'bot-platform-dev',
      ownerBotName: 'Platform Dev',
      hasHandoff: false
    },
    handoffs: [],
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 1,
      detectedWorkersCount: 1,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    },
    skills: {
      prescribed: [
        { name: 'clean-code', path: 'skills/clean-code/SKILL.md', source: 'manifesto' },
        { name: 'verify-changes', path: 'skills/verify-changes/SKILL.md', source: 'manifesto' }
      ],
      read: [],
      comparison: [
        {
          name: 'clean-code',
          status: 'read',
          prescribedBy: ['manifesto'],
          readCount: 1,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 18_432,
          sourceTools: ['read'],
          readers: [{ label: 'W#1', kind: 'worker', dispatchId: 'ctx_ui153_platform_w1' }]
        },
        {
          name: 'verify-changes',
          status: 'unread',
          prescribedBy: ['manifesto'],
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
          partial: false,
          maxOutputBytes: 8_192,
          sourceTools: ['read'],
          readers: [{ label: 'W#1', kind: 'worker', dispatchId: 'ctx_ui153_platform_w1' }]
        }
      ],
      longReads: [
        {
          sessionId: 'a1530007-0000-4000-8000-000000000001',
          dispatchId: 'ctx_ui153_platform_w1',
          path: 'docs/CODEBASE_MAP.md',
          outputBytes: 53 * 1024,
          truncated50k: true,
          readAtMs: minutesAgo(12),
          readers: [{ label: 'W#1', kind: 'worker', dispatchId: 'ctx_ui153_platform_w1' }]
        },
        {
          sessionId: 'a1530007-0000-4000-8000-000000000002',
          dispatchId: 'ctx_ui153_platform_w1',
          path: 'src/retry.ts',
          outputBytes: 22 * 1024,
          truncated50k: false,
          readAtMs: minutesAgo(9),
          readers: [{ label: 'W#1', kind: 'worker', dispatchId: 'ctx_ui153_platform_w1' }]
        }
      ]
    },
    time: {
      windowStartMs: minutesAgo(25),
      windowEndMs: NOW_MS,
      totalMs: 1_500_000,
      executionDurationMs: 1_500_000,
      toolActiveDurationMs: 420_000,
      inProgressMs: 420_000,
      coordinationMs: 1_080_000,
      pendingPhases: ['validator', 'ci'],
      buckets: [
        { key: 'workers', intervalCount: 0, unavailable: true },
        { key: 'inProgress', ms: 420_000, pct: 28, intervalCount: 1, unavailable: false },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', ms: 1_080_000, pct: 72, intervalCount: 1, unavailable: false }
      ],
      overlapsResolvedByUnion: true
    }
  }

  return {
    ...scenarioBase(
      'light-theme-and-en',
      'Tema claro + idioma inglês (en)',
      'Tema claro (color-scheme: light e tokens --orca-* claros) com language=en cobrindo Home limpa, worker ativo, chat paralelo rodando, chat encerrado e gráfico; o Estágio 2 usa este cenário para contraste e vazamento de strings PT.',
      NARROW_WIDTH,
      'light',
      'en'
    ),
    snapshot: createSnapshot({
      language: 'en',
      bots: [releaseCaptain, platformDev, deliveryValidator, lightTreeBot],
      items: [item, needsItem]
    }),
    itemInsightsByNumber: { '401': insightsEn401 },
    setup: { expandCharts: ['bot-platform-dev'], clickAfterProbes: ['[data-pipe-view="kanban"]'] },
    geometryViewports: [NARROW_WIDTH, 520, 560, 920],
    drawerViewports: [NARROW_WIDTH, 520, 560, 920],
    secondaryPhases: [
      {
        id: 'drawer-insights-bento-en',
        clicks: ['[data-open-item="local:bot-platform-dev:401"]'],
        waitFor: '.drawer:not([hidden]) .insights-audit-body',
        checks: [
          {
            id: 'light-drawer-no-legacy-tooltip',
            selector:
              '.drawer .exec-gantt-tooltip, .drawer [data-exec-gantt-tooltip], .drawer [data-exec-gantt-tooltip-template]',
            maxCount: 0
          },
          {
            id: 'light-drawer-inspector-hint-closed',
            selector: '.drawer [data-exec-inspector-hint="1"]',
            count: 1,
            attrs: { 'data-inspector-open': 'false' },
            textIncludes: ['Click a bot or bar to open the Inspector']
          },
          {
            id: 'light-drawer-inspector-closed-default',
            selector: '.drawer [data-exec-inspector]',
            maxCount: 0
          },
          {
            id: 'light-drawer-audit-expanded',
            selector: '.drawer .insights-section[data-dom-key="drawer-insights"]',
            count: 1,
            attrs: { 'data-insights-audit-expanded': 'true' }
          },
          {
            id: 'light-drawer-audit-head-en',
            selector: '.drawer .insights-audit-head',
            count: 1,
            textIncludes: [
              'Audit, Skills & Time',
              '1 stage',
              '3 skills',
              '2 long reads',
              '25m elapsed (7m in workers)'
            ],
            textNotIncludes: ['em workers', 'corridos', 'active in tools', 'tempo ', 'Auditoria']
          },
          {
            id: 'light-drawer-kpi-cards-en',
            selector: '.drawer .insights-kpi-strip .insights-kpi-card',
            count: 3
          },
          {
            id: 'light-drawer-kpi-slicing-en',
            selector: '.drawer [data-dom-key="drawer-insights-triage"]',
            count: 1,
            textIncludes: ['Slicing', '1 stage · 1 worker', 'No formal manifesto'],
            textNotIncludes: ['Fatiamento']
          },
          {
            id: 'light-drawer-kpi-skills-en',
            selector: '.drawer [data-dom-key="drawer-insights-skills-kpi"]',
            count: 1,
            textIncludes: ['Skills', '1 / 2 read', '50% adherence · 1 reader'],
            textNotIncludes: ['aderência', 'lidas', 'lida']
          },
          {
            id: 'light-drawer-kpi-files-en',
            selector: '.drawer [data-dom-key="drawer-insights-files-kpi"]',
            count: 1,
            textIncludes: ['Files > 50 KB', '1 truncated', '2 long reads · OpenCode cutoff: 50 KB'],
            textNotIncludes: ['Arquivos', 'truncado', 'Corte']
          },
          {
            id: 'light-drawer-skills-en',
            selector: '.drawer [data-dom-key="drawer-insights-skills"]',
            count: 1,
            textIncludes: [
              'Skills (Prescribed vs. Read)',
              '✓ clean-code',
              '○ verify-changes',
              '✓ extra-docs',
              'Unread'
            ],
            textNotIncludes: ['grep', 'rg', 'Prescritas', 'Lidas', 'Read ✓', 'Unread ○']
          },
          {
            id: 'light-drawer-skill-names-en',
            selector: '.drawer .insights-skills-wrap .insights-skill-name',
            count: 3,
            textIncludes: ['clean-code', 'verify-changes', 'extra-docs'],
            textNotIncludes: ['grep', 'rg']
          },
          {
            id: 'light-drawer-reader-badges-en',
            selector: '.drawer [data-dom-key="drawer-insights-skills"] .insights-reader-badge.is-worker',
            count: 2,
            textIncludes: ['W#1'],
            attrs: { 'data-audit-reader-kind': 'worker' }
          },
          {
            id: 'light-drawer-long-reads-en',
            selector: '.drawer [data-dom-key="drawer-insights-long-reads"] .insights-long-row',
            count: 2,
            textIncludes: ['53 KB', '22 KB', 'Truncated', 'OK'],
            textNotIncludes: ['Truncado', 'truncado']
          },
          {
            id: 'light-drawer-time-en',
            selector: '.drawer [data-dom-key="drawer-insights-time"]',
            count: 1,
            textIncludes: [
              'Time distribution',
              '100% over effective time',
              'In progress',
              'Coordination',
              '28.0%',
              '72.0%',
              'Waiting:',
              'Validator',
              'CI'
            ],
            textNotIncludes: ['Pendentes', '— no data', 'em workers', 'Aguardando']
          },
          {
            id: 'light-drawer-gantt-label-en',
            selector: '.drawer .exec-graph-gantt .exec-graph-gantt-label',
            count: 1,
            textIncludes: ['R1 · Worker #1'],
            textNotIncludes: ['4..']
          },
          {
            id: 'light-drawer-gantt-row-green-en',
            selector: '.drawer [data-exec-gantt-row="worker:ctx_ui153_platform_w1"]',
            count: 1,
            attrs: { 'data-tone': 'green' },
            attrIncludes: { class: 'tone-green' }
          },
          {
            id: 'light-drawer-gantt-bar-green-en',
            selector:
              '.drawer [data-exec-gantt-row="worker:ctx_ui153_platform_w1"] .exec-graph-gantt-bar.tone-green:not(.is-alert)',
            count: 1
          },
          {
            id: 'light-drawer-gantt-no-native-title',
            selector: '.drawer .exec-graph-gantt [title], .drawer .exec-graph-gantt[title]',
            maxCount: 0
          }
        ]
      },
      {
        id: 'drawer-inspector-en',
        clicks: ['.drawer [data-exec-graph-node="worker:ctx_ui153_platform_w1"]'],
        waitFor: '.drawer [data-exec-inspector-node="worker:ctx_ui153_platform_w1"]',
        checks: [
          {
            id: 'light-drawer-inspector-hint-open',
            selector: '.drawer [data-exec-inspector-hint="1"]',
            count: 1,
            attrs: { 'data-inspector-open': 'true' }
          },
          {
            id: 'light-drawer-inspector-no-legacy-tooltip',
            selector:
              '.drawer .exec-gantt-tooltip, .drawer [data-exec-gantt-tooltip], .drawer [data-exec-gantt-tooltip-template]',
            maxCount: 0
          },
          {
            id: 'light-drawer-inspector-green-en',
            selector:
              '.drawer [data-exec-inspector-node="worker:ctx_ui153_platform_w1"]',
            count: 1,
            textIncludes: ['Inspector', 'R1 · Worker #1'],
            textNotIncludes: ['alert', 'alerta']
          },
          {
            id: 'light-drawer-tokens-cost-mixed-en',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost[data-cost-status="mixed"]',
            count: 1,
            attrs: {
              'data-cost-coverage-pct': '47',
              'data-shared-home-excluded': '1'
            },
            textIncludes: ['OpenCode ~$0.28', 'Antigravity unpriced'],
            textNotIncludes: ['~$0.00', '$0.00', 'sem tarifa', 'estimado']
          },
          {
            id: 'light-drawer-tokens-cost-tooltip-en',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost',
            count: 1,
            attrIncludes: { title: 'Cost covers 47% of tokens' }
          },
          {
            id: 'light-drawer-tokens-cost-tooltip-real-en',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost',
            count: 1,
            attrIncludes: { title: 'Actual cost reported (OpenCode): $0.28' }
          },
          {
            id: 'light-drawer-tokens-cost-tooltip-unpriced-en',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost',
            count: 1,
            attrIncludes: { title: 'No public pricing (Antigravity): gemini-4-neon' }
          },
          {
            id: 'light-drawer-tokens-cost-tooltip-home-excluded-en',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost',
            count: 1,
            attrIncludes: { title: 'The shared Home session was excluded from this item total' }
          },
          {
            id: 'light-drawer-tokens-cost-tooltip-antigravity-fields-en',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .drawer-cost',
            count: 1,
            attrIncludes: { title: 'Antigravity does not report thinking/cache_write in the transcript' }
          },
          {
            id: 'light-drawer-tokens-reasoning-en',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .item-reasoning-note',
            count: 1,
            textIncludes: ['reasoning 24.0k'],
            textNotIncludes: ['raciocínio']
          },
          {
            id: 'light-drawer-tokens-home-excluded-en',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"] .item-home-excluded[data-shared-home-excluded="1"]',
            count: 1,
            textIncludes: ['Shared Home excluded'],
            textNotIncludes: ['Home excluída']
          },
          {
            id: 'light-drawer-tokens-no-pt-leak-en',
            selector: '.drawer .drawer-meta-cell[data-dom-key="prop:tokens:Item tokens"]',
            count: 1,
            textIncludes: ['↑ 320.0k', '↓ 8.0k', 'cache hit ~92.9% · 4.20M read'],
            textNotIncludes: ['sem tarifa', 'Home excluída', 'raciocínio', 'cache hit ~92,9%', '4,2M']
          }
        ]
      }
    ],
    expectedBotIds: ['bot-release-captain', 'bot-platform-dev', 'bot-delivery-validator', 'bot-light-tree'],
    checks: [
      {
        id: 'release-clean-home-en-absent',
        scopeBot: 'bot-release-captain',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'release-clean-footer-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (idle)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear', 'rounds', 'rodadas']
      },
      {
        id: 'release-ended-chat-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-row .bot-secondary-chat-state',
        count: 1,
        textIncludes: ['· 10m ago'],
        textNotIncludes: ['Há', '○']
      },
      {
        id: 'release-ended-chat-handoff-parent-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"]',
        count: 1,
        textIncludes: ['Post-release checklist follow-up', 'ctx 5% · 3r', '· 10m ago'],
        textNotIncludes: ['Há', '○', 'Handoff ·']
      },
      {
        id: 'release-ended-chat-handoff-no-tag-pill-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-row[data-chat-kind="handoff"] .bot-secondary-chat-tag',
        maxCount: 0
      },
      {
        id: 'release-ended-chat-sent-by-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-link',
        count: 1,
        attrIncludes: {
          title: 'Open bot chat',
          'aria-label': 'Open bot chat'
        },
        attrNotIncludes: {
          title: 'Passado por',
          'aria-label': 'Passado por'
        },
        attrs: {
          'data-open-bot': 'bot-release-captain',
          'data-chat-id': 'a1530006-0000-4000-8000-000000000002'
        }
      },
      {
        id: 'release-ended-chat-origin-link-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-origin-link',
        count: 1,
        attrIncludes: {
          title: 'Open origin chat: Platform Dev',
          'aria-label': 'Open origin chat: Platform Dev'
        },
        attrNotIncludes: {
          title: 'Abrir chat de origem',
          'aria-label': 'Abrir chat de origem'
        },
        attrs: {
          'data-open-bot': 'bot-platform-dev',
          'data-chat-id': releaseOriginSessionId
        }
      },
      {
        id: 'release-ended-chat-sender-avatar-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-origin .chat-origin-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'release-ended-chat-clean-title-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-link .bot-secondary-chat-title',
        count: 1,
        textIncludes: ['Post-release checklist follow-up'],
        textNotIncludes: ['Platform Dev:', '💬']
      },
      {
        id: 'platform-chart-scope-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-chart-scope',
        count: 1,
        textIncludes: ['Home · 14 rounds'],
        textNotIncludes: ['rodadas']
      },
      {
        id: 'platform-chart-block',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-chart-block',
        count: 1
      },
      {
        id: 'platform-chart-bars',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-chart-area .bot-bar-col',
        count: 14
      },
      {
        id: 'platform-chart-miss-badge',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-home-collapse-miss .miss-alert',
        count: 1,
        textIncludes: ['1× cache miss']
      },
      {
        id: 'platform-chart-miss-suppressed-header',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-miss-slot .miss-alert',
        maxCount: 0
      },
      {
        id: 'platform-home-collapse-toggle-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (idle)', '24%', '240.0k / 1M', '14 rounds'],
        textNotIncludes: ['ociosa', 'rodadas', 'Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'platform-recent-collapse-toggle-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recent:', 'Nightly regression triage', '1h ago', '6/6'],
        textNotIncludes: ['Recente', 'Há', 'Home limpa']
      },
      {
        id: 'platform-card-no-clean-legacy-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear', 'Tarefas']
      },
      {
        id: 'platform-cache-hit',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-chart-telemetry .cache-hit-pill',
        count: 1,
        textIncludes: ['cache hit']
      },
      {
        id: 'platform-inline-legend-present',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-chart-block .bots-legend.bots-legend-inline',
        count: 1
      },
      {
        id: 'platform-worker-subcard',
        scopeBot: 'bot-platform-dev',
        selector: '.thread[data-thread-key="ctx_ui153_platform_w1"] .thread-legend',
        count: 1,
        textIncludes: ['⚡ WORKER #1', 'feat/retry-budget'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'platform-ended-chat-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-secondary-chat-row .bot-secondary-chat-state',
        count: 1,
        textIncludes: ['1h ago'],
        textNotIncludes: ['Há']
      },
      {
        id: 'platform-ended-chat-direct-parent-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-secondary-chat-row[data-chat-kind="chat"]',
        count: 1,
        textIncludes: ['Chat', 'Nightly regression triage', 'ctx 14% · 6r', '· 1h ago'],
        textNotIncludes: ['○']
      },
      {
        id: 'platform-ended-chat-no-sender-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-secondary-chat-link',
        count: 1,
        attrIncludes: {
          title: 'Open chat of Platform Dev',
          'aria-label': 'Open chat of Platform Dev'
        },
        attrNotIncludes: {
          title: 'Passado por',
          'aria-label': 'Sent by'
        }
      },
      {
        id: 'platform-ended-chat-fallback-avatar-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-secondary-chat-link .chat-origin-avatar-fallback',
        count: 1,
        textIncludes: ['💬']
      },
      {
        id: 'platform-worker-static-controls',
        scopeBot: 'bot-platform-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_platform_w1"] .worker-icon-btn, .thread[data-thread-key="ctx_ui153_platform_w1"] button.thread-worker-name, .thread[data-thread-key="ctx_ui153_platform_w1"] .worker-icon[data-open-workspace], .thread[data-thread-key="ctx_ui153_platform_w1"] .thread-worker-name[data-open-workspace]',
        maxCount: 0
      },
      {
        id: 'no-redundant-open-buttons-en',
        selector: '.thread-chat-open, .bot-secondary-chat-open',
        maxCount: 0
      },
      {
        id: 'validator-clean-home-en-absent',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'validator-clean-footer-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'validator-running-chat',
        scopeBot: 'bot-delivery-validator',
        selector: '.thread.session .thread-chat-title',
        count: 1,
        textIncludes: ['Validate release candidate 1.4'],
        attrs: { 'data-chat-id': 'a1530006-0000-4000-8000-000000000006' }
      },
      {
        id: 'validator-no-duplicate-row',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-secondary-chat-row[data-chat-source="recent"]',
        maxCount: 0
      },
      {
        id: 'theme-light-bot-count',
        selector: '.bots-grid .bot-card[data-bot-card]',
        count: 4
      },
      {
        id: 'light-clean-tree-chat-child',
        scopeBot: 'bot-light-tree',
        selector: '.bot-chat-node[data-chat-source="recent"] .bot-chat-children[data-chat-kind="chat"] .bot-chat-child.is-last[data-tree-tone="healthy"]',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Light tree child']
      },
      {
        id: 'light-clean-tree-green-dot',
        scopeBot: 'bot-light-tree',
        selector: '.bot-chat-child .bot-chat-dot[data-tree-dot="healthy"]',
        count: 1
      },
      {
        id: 'platform-worker-task-checklist-en',
        scopeBot: 'bot-platform-dev',
        selector: '.thread[data-thread-key="ctx_ui153_platform_w1"] .thread-tasks-toggle',
        count: 1,
        textIncludes: ['▸ ☑ 3/6'],
        textNotIncludes: ['Tarefas', 'etapas'],
        attrs: { 'aria-expanded': 'false' }
      },
      {
        id: 'platform-worker-task-card-absent-en',
        scopeBot: 'bot-platform-dev',
        selector: '.thread[data-thread-key="ctx_ui153_platform_w1"] .task-checklist-card',
        maxCount: 0
      },
      {
        id: 'platform-home-task-checklist-en',
        scopeBot: 'bot-platform-dev',
        selector:
          '.bot-card[data-bot-card="bot-platform-dev"] .task-checklist-card[data-task-checklist-context="bot-home"]',
        count: 1,
        textIncludes: ['Tasks', '6/6'],
        textNotIncludes: ['Tarefas'],
        attrs: { 'data-task-checklist-progress': '6/6' }
      },
      {
        id: 'validator-running-chat-task-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-card[data-bot-card="bot-delivery-validator"] .thread.session .bot-chat-parent-tasks',
        count: 1,
        textIncludes: ['Tasks', '1/3'],
        textNotIncludes: ['Tarefas'],
        attrs: { 'data-task-checklist-progress': '1/3' }
      },
      {
        id: 'validator-running-chat-task-card-absent-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-card[data-bot-card="bot-delivery-validator"] .thread.session .task-checklist-card',
        maxCount: 0
      },
      {
        id: 'validator-running-chat-tasks-not-below-workers-en',
        scopeBot: 'bot-delivery-validator',
        selector:
          '.thread.session .thread-tasks-toggle, .bot-chat-children .bot-chat-parent-tasks, .bot-chat-child .bot-chat-parent-tasks',
        maxCount: 0
      },
      {
        id: 'release-ended-chat-task-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-card[data-bot-card="bot-release-captain"] .bot-chat-parent-tasks',
        count: 1,
        textIncludes: ['Tasks', '2/5', 'Collect post-release telemetry', '+1 more steps'],
        textNotIncludes: ['Tarefas', 'etapas'],
        attrs: { 'data-task-checklist-progress': '2/5' }
      },
      {
        id: 'release-recent-collapse-toggle-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recent:', 'Post-release checklist follow-up', '10m ago'],
        textNotIncludes: ['Recente', 'Há', 'Home limpa']
      },
      {
        id: 'release-card-no-clean-legacy-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'platform-worker-active-green',
        scopeBot: 'bot-platform-dev',
        selector: '.thread[data-thread-key="ctx_ui153_platform_w1"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Harden telemetry pipeline retries', '● running'],
        textNotIncludes: ['Executando', 'Working', 'rodando']
      },
      {
        id: 'platform-worker-no-duplicate-sub-line',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'platform-worker-no-legacy-st-work',
        scopeBot: 'bot-platform-dev',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'platform-header-pill-single-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 active worker'],
        textNotIncludes: ['active now', 'worker ativo']
      },
      {
        id: 'platform-no-scope-pill',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'validator-running-chat-blue',
        scopeBot: 'bot-delivery-validator',
        selector: '.thread.session.is-chat-active.st-chat-active',
        count: 1,
        textIncludes: ['Chat', 'Validate release candidate 1.4', 'ctx 8% · 2r', '· now'],
        textNotIncludes: ['Executando', 'Working', 'rodando', '○']
      },
      {
        id: 'validator-running-chat-parent-bar-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-secondary-chat-row[data-chat-kind="chat"]',
        count: 1,
        textIncludes: ['Chat', '· now'],
        textNotIncludes: ['○', 'Há']
      },
      {
        id: 'validator-running-chat-no-children-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-chat-children',
        maxCount: 0
      },
      {
        id: 'validator-running-chat-no-legacy-st-work',
        scopeBot: 'bot-delivery-validator',
        selector: '.thread.session.st-work',
        maxCount: 0
      },
      {
        id: 'validator-header-pill-single-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['● Active chat'],
        textNotIncludes: ['active now', 'chat paralelo']
      },
      {
        id: 'validator-no-scope-pill',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'validator-home-collapse-toggle-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (idle)', '0%', '0 / 1M'],
        textNotIncludes: ['ociosa', 'Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'validator-card-no-clean-legacy-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'needs-topbar-chip-en',
        selector: '[data-quick="needs"]',
        count: 1,
        textIncludes: ['? 1 You'],
        textNotIncludes: ['Você'],
        attrs: { 'data-needs-count': '1' },
        attrIncludes: { title: 'Items waiting on Operator · click to filter/focus Needs you' }
      },
      {
        id: 'needs-bot-badge-en',
        scopeBot: 'bot-delivery-validator',
        selector: '[data-bot-needs-badge="bot-delivery-validator"]',
        count: 1,
        textIncludes: ['? 1'],
        attrIncludes: { title: 'Needs you: 1 item · click to open the item' }
      },
      {
        id: 'needs-bot-avatar-ring-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-avatar-hit.bot-avatar-needs .avatar',
        count: 1
      },
      {
        id: 'needs-bot-avatar-selo-en',
        scopeBot: 'bot-delivery-validator',
        selector: '[data-bot-needs-selo="bot-delivery-validator"]',
        count: 1,
        textIncludes: ['?']
      },
      {
        id: 'needs-zero-bot-no-indicator-en',
        scopeBot: 'bot-platform-dev',
        selector: '[data-bot-needs-badge], [data-bot-needs-selo], .bot-avatar-needs',
        maxCount: 0
      },
      {
        id: 'needs-kanban-card-en',
        selector: '.kb-card[data-kb-item="local:bot-delivery-validator:402"]',
        count: 1,
        textIncludes: ['? Needs you', '? Approve release candidate 1.4 for production?'],
        textNotIncludes: ['Precisa de você']
      },
      {
        id: 'needs-kanban-card-amber-en',
        selector: '.kb-card.kb-card-needs[data-kb-needs="1"] .kb-card-needs-badge.sb-needs',
        count: 1
      },
      {
        id: 'needs-kanban-question-preview-en',
        selector: '[data-kb-question-preview="local:bot-delivery-validator:402"] .kb-card-question-text',
        count: 1,
        textIncludes: ['Approve release candidate 1.4 for production?']
      }
    ]
  }
}
