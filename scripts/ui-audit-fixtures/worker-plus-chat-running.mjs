import { NOW_MS, NARROW_WIDTH, minutesAgo, secondsAgo, cleanHomeSeries, homeChatRef, recentChat, taskChecklist, workerRoundUsage, workerRoundSeries, createBot, createWorker, createSessionWorker, createItem, createSnapshot, scenarioBase } from './shared.mjs'

export function buildWorkerPlusChatRunning() {
  const homeId = 'a1530002-0000-4000-8000-000000000001'
  const chatId = 'a1530002-0000-4000-8000-000000000002'
  const clearedAtMs = minutesAgo(40)
  const lastMessage = 'Implementando o servidor local do harness de UI Audit com fixtures determinísticas'
  const progressHint = 'Implementando o servidor local do harness de UI Audit'
  const botPreview = {
    id: 'bot-orca-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev'
  }
  const workerStartedAt = minutesAgo(12)
  const sessionStartedAt = minutesAgo(8)
  const parallelActivityAt = secondsAgo(5)
  const workerUsage = workerRoundUsage({
    nowMs: NOW_MS,
    total: 5,
    payload: 5,
    startContext: 48_000,
    endContext: 72_000,
    missRound: 2,
    stepMinutes: 2
  })
  const workerToolLog = {
    telemetryAvailable: true,
    entries: [
      {
        timestampMs: secondsAgo(12),
        timeBrt: '14:59:48',
        tool: 'edit_file',
        target: 'scripts/ui-audit.mjs',
        status: 'live'
      },
      {
        timestampMs: secondsAgo(48),
        timeBrt: '14:59:12',
        tool: 'bash',
        target: 'node scripts/ui-audit.mjs --scenario worker-plus-chat-running',
        status: 'ok'
      },
      {
        timestampMs: secondsAgo(95),
        timeBrt: '14:58:25',
        tool: 'read_file',
        target: 'src/panel/worker-thread.ts',
        status: 'ok'
      }
    ]
  }
  const workerTasks = taskChecklist({
    currentTitle: 'Escrever testes unitários do harness',
    source: 'update_steps',
    steps: [
      { title: 'Ler CODEBASE_MAP e relatório do Estágio 1', status: 'done' },
      { title: 'Implementar leitor read-only em session-tasks.ts', status: 'done' },
      { title: 'Integrar teto de 32 KiB na compactação do snapshot', status: 'done' },
      { title: 'Escrever testes unitários do harness', status: 'in_progress' },
      { title: 'Validar payload abaixo de 256 KiB em carga pesada', status: 'pending' },
      { title: 'Commitar Estágio 2 e reportar worker_done', status: 'pending' }
    ]
  })
  const sessionTasks = taskChecklist({
    currentTitle: 'Revisar logs do harness em paralelo',
    source: 'todowrite',
    steps: [
      { title: 'Abrir logs do worker #2', status: 'done' },
      { title: 'Revisar logs do harness em paralelo', status: 'in_progress' },
      { title: 'Resumir achados para o coordenador', status: 'pending' }
    ]
  })
  const itemTasks = taskChecklist({
    currentTitle: 'Validar drawer do item com checklist',
    source: 'update_steps',
    steps: [
      { title: 'Montar harness de UI Audit', status: 'done' },
      { title: 'Integrar checklist no subcard do worker', status: 'done' },
      { title: 'Validar drawer do item com checklist', status: 'in_progress' },
      { title: 'Rodar auditoria final do Estágio 2', status: 'pending' },
      { title: 'Commitar e reportar worker_done', status: 'pending' }
    ]
  })
  const orcaDev = createBot({
    id: botPreview.id,
    folder: botPreview.folder,
    name: botPreview.name,
    roleLabel: 'Dev · Harness de UI',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 2,
    openItemsCount: 1,
    chatRounds: cleanHomeSeries(clearedAtMs),
    chatUsageId: homeId,
    telemetryChat: homeChatRef(homeId, clearedAtMs),
    latestChat: homeChatRef(homeId, clearedAtMs),
    recentNonHomeChat: recentChat({
      chatId,
      title: 'Revisar logs do harness em paralelo',
      atMs: parallelActivityAt,
      roundsCount: 2,
      contextPct: 7,
      isRunning: true
    }),
    lastActivityAtMs: parallelActivityAt
  })
  const worker = createWorker(orcaDev, {
    dispatchId: 'ctx_ui153_orca_dev_w2',
    taskId: 'task-ui153-orca-dev-w2',
    creatorSessionId: chatId,
    state: 'working',
    startedAtMs: workerStartedAt,
    lastOutputAtMs: secondsAgo(10),
    title: 'Montar harness de UI Audit',
    fullTitle: 'Montar harness de UI Audit',
    itemNumber: 201,
    itemTitle: 'Montar harness de UI Audit',
    workspaceLabel: 'team-flow-cockpit',
    worktreeBranch: 'athosroque/item153-ui-audit-harness',
    workspaceId: 'ws-ui153-team-flow',
    toolName: 'edit_file',
    toolInput: 'scripts/ui-audit.mjs',
    lastMessage,
    fullLastMessage: lastMessage,
    progressHint,
    fullProgressHint: progressHint,
    tasks: workerTasks,
    toolLog: workerToolLog,
    rounds: workerUsage.series,
    tokens: workerUsage.tokens
  })
  const session = createSessionWorker(orcaDev, {
    chatId,
    state: 'working',
    startedAtMs: sessionStartedAt,
    lastOutputAtMs: secondsAgo(5),
    title: 'Revisar logs do harness em paralelo',
    fullTitle: 'Revisar logs do harness em paralelo',
    prompt: 'Revisar os logs do worker #2 enquanto o harness roda em paralelo',
    fullPrompt: 'Revisar os logs do worker #2 enquanto o harness roda em paralelo',
    tasks: sessionTasks,
    rounds: workerRoundSeries({
      nowMs: NOW_MS,
      total: 2,
      payload: 2,
      startContext: 60_000,
      endContext: 70_000,
      stepMinutes: 2
    })
  })
  orcaDev.activeWorkers = [worker, session]
  const item = createItem({
    number: 201,
    title: 'Montar harness de UI Audit',
    bot: orcaDev,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 55,
    nextStepLabel: 'Concluir testes de clique e snapshot do harness',
    linkedDispatches: ['ctx_ui153_orca_dev_w1', 'ctx_ui153_orca_dev_w2'],
    createdAtMs: minutesAgo(35),
    updatedAtMs: minutesAgo(1),
    prNumber: 153,
    prChecks: 'pending',
    tasks: itemTasks,
    usage: {
      timeStatus: 'running',
      dispatches: {
        ctx_ui153_orca_dev_w1: {
          dispatchedAtMs: minutesAgo(30),
          completedAtMs: minutesAgo(18),
          timingStatus: 'completed',
          workerState: 'succeeded'
        },
        ctx_ui153_orca_dev_w2: {
          dispatchedAtMs: workerStartedAt,
          timingStatus: 'running',
          workerState: 'in_progress'
        }
      }
    }
  })
  return {
    ...scenarioBase(
      'worker-plus-chat-running',
      'Worker #2 + chat paralelo em execução',
      'Bot Orca-Dev com Worker #2 (ctx_..., branch real na legenda fora do dropdown) + chat paralelo em execução; Última mensagem e Progresso equivalentes provam a deduplicação. Dropdown do Worker #2 fechado no início e aberto pelos cliques reais antes da captura final.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [orcaDev],
      items: [item]
    }),
    setup: {
      clickAfterProbes: [
        '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .metrics-dd-btn'
      ]
    },
    expectedBotIds: ['bot-orca-dev'],
    checks: [
      {
        id: 'worker2-legend-visible-outside-body',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-head .thread-legend',
        count: 1,
        textIncludes: ['⚡ WORKER #2', 'team-flow-cockpit', 'athosroque/item153-ui-audit-harness']
      },
      {
        id: 'worker2-copy-dispatch-id',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-copy-id',
        count: 1,
        attrs: { 'data-copy-dispatch-id': 'ctx_ui153_orca_dev_w2' }
      },
      {
        id: 'worker2-no-orphan-caret-or-empty-body',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-toggle, .thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-body',
        maxCount: 0
      },
      {
        id: 'worker2-progress-deduplicated',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] [data-dom-key="thread-progress:ctx_ui153_orca_dev_w2"]',
        maxCount: 0
      },
      {
        id: 'session-subcard-running',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session[data-thread-key="session:bot-orca-dev:a1530002-0000-4000-8000-000000000002"] .thread-chat-title',
        count: 1,
        textIncludes: ['Chat', 'Revisar logs do harness em paralelo'],
        textNotIncludes: ['Abrir chat'],
        attrs: { 'data-chat-id': 'a1530002-0000-4000-8000-000000000002' }
      },
      {
        id: 'session-details-toggle-labeled',
        scopeBot: 'bot-orca-dev',
        selector: '.thread-session-details[data-thread-key="session:bot-orca-dev:a1530002-0000-4000-8000-000000000002"] .thread-session-toggle',
        count: 1,
        textIncludes: ['▸ Detalhes'],
        attrs: { 'aria-expanded': 'false' }
      },
      {
        id: 'chat-parent-bar-above-child-worker',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-chat-node[data-chat-node="session:bot-orca-dev:a1530002-0000-4000-8000-000000000002"] .bot-secondary-chat-row[data-chat-kind="chat"]',
        count: 1,
        textIncludes: ['Chat', 'Revisar logs do harness em paralelo', 'ctx 7% · 2r', '· agora'],
        textNotIncludes: ['○']
      },
      {
        id: 'chat-parent-vertical-connector-blue',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-chat-node[data-chat-node="session:bot-orca-dev:a1530002-0000-4000-8000-000000000002"] .bot-chat-children[data-chat-kind="chat"] .thread[data-thread-key="ctx_ui153_orca_dev_w2"]',
        count: 1,
        textIncludes: ['⚡ WORKER #2', 'Montar harness de UI Audit']
      },
      {
        id: 'chat-parent-before-child-worker',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-chat-node[data-chat-node="session:bot-orca-dev:a1530002-0000-4000-8000-000000000002"] .bot-secondary-chat-row',
        count: 1
      },
      {
        id: 'session-subcard-fallback-avatar',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session .thread-chat-title .chat-origin-avatar-fallback',
        count: 1,
        textIncludes: ['💬']
      },
      {
        id: 'session-subcard-open-button-absent',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session .thread-chat-open',
        maxCount: 0
      },
      {
        id: 'worker2-static-icon-visible',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-row-1 > .worker-icon',
        count: 1
      },
      {
        id: 'worker2-subcard-3-lines',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-head > .thread-row',
        count: 3
      },
      {
        id: 'worker2-no-duplicate-tokens-pill',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-head .bot-tokens, .thread[data-thread-key="ctx_ui153_orca_dev_w2"] [data-thread-chart-toggle], .thread[data-thread-key="ctx_ui153_orca_dev_w2"] .worker-telemetry',
        maxCount: 0
      },
      {
        id: 'worker2-chart-panel-telemetry-header',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-chart-panel .thread-chart-telemetry',
        count: 1,
        textIncludes: [
          'ctx 72,0k / 1M · 7,2%',
          '↑ 107,7k',
          '↻ 187,2k',
          '↓ 6,3k',
          'cache hit 63%',
          '⚠ 1× cache miss'
        ]
      },
      {
        id: 'worker2-chart-panel-cache-miss-bar',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-chart-panel .bot-bar-col[data-cache-miss="1"] .bot-seg-miss',
        count: 1
      },
      {
        id: 'worker2-chart-panel-bars-base-delta',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-chart-panel .bot-chart-area .bot-bar-col',
        minCount: 1,
        attrIncludes: { title: 'ctx' }
      },
      {
        id: 'worker2-chart-panel-segments',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-chart-panel .bot-seg-base, .thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-chart-panel .bot-seg-delta',
        minCount: 1
      },
      {
        id: 'worker2-tools-toggle-visible',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-tool-log-toggle[data-toggle-tool-log="ctx_ui153_orca_dev_w2"]',
        count: 1,
        textIncludes: ['▸ Tools'],
        attrs: { 'aria-expanded': 'false' }
      },
      {
        id: 'worker2-tools-panel-closed',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-tool-log',
        maxCount: 0
      },
      {
        id: 'worker2-tasks-toggle-visible',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-tasks-toggle',
        count: 1,
        textIncludes: ['▸ ☑ 3/6']
      },
      {
        id: 'worker2-task-toggle-not-duplicated',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] [data-toggle-thread-tasks] ~ .task-checklist-card.is-collapsed, .thread[data-thread-key="ctx_ui153_orca_dev_w2"] .task-checklist-card.is-collapsed',
        maxCount: 0
      },
      {
        id: 'worker2-task-checklist-card-absent-when-collapsed',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .task-checklist-card',
        maxCount: 0
      },
      {
        id: 'session-tasks-toggle-visible',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session .bot-chat-parent-tasks',
        count: 1,
        textIncludes: ['Tarefas', '1/3'],
        attrs: { 'data-task-checklist-progress': '1/3' }
      },
      {
        id: 'session-task-toggle-not-duplicated',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session .task-checklist-card',
        maxCount: 0
      },
      {
        id: 'session-tasks-not-below-workers',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread-session-details .task-checklist-slot, .thread-session-details .task-checklist-card, .thread-session-details .bot-chat-parent-tasks, .thread.session .thread-tasks-toggle',
        maxCount: 0
      },
      {
        id: 'worker2-worker-label-static',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-legend .thread-worker-name',
        count: 1,
        textIncludes: ['⚡ WORKER #2'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'worker2-title-link-preserved',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-title-link',
        count: 1
      },
      {
        id: 'worker2-static-controls-not-clickable',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .worker-icon-btn, .thread[data-thread-key="ctx_ui153_orca_dev_w2"] button.thread-worker-name, .thread[data-thread-key="ctx_ui153_orca_dev_w2"] .worker-icon[data-open-workspace], .thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-worker-name[data-open-workspace], .thread-chat-open, .bot-secondary-chat-open',
        maxCount: 0
      },
      {
        id: 'no-duplicate-secondary-chat-row',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-secondary-chat-row[data-chat-source="recent"]',
        maxCount: 0
      },
      {
        id: 'no-scope-pill-duplicated',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'header-worker-pill-single',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'session-subcard-active-blue',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread.session.is-chat-active.st-chat-active[data-thread-key="session:bot-orca-dev:a1530002-0000-4000-8000-000000000002"]',
        count: 1,
        textIncludes: ['· agora'],
        textNotIncludes: ['Executando', '○']
      },
      {
        id: 'session-subcard-no-green-st-work',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session.st-work',
        maxCount: 0
      },
      {
        id: 'session-task-checklist-card-absent-when-collapsed',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session .task-checklist-card',
        maxCount: 0
      },
      {
        id: 'home-collapse-toggle-clean-zero',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'home-miss-suppressed-clean',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-miss-slot .miss-alert, .bot-clean-home',
        maxCount: 0
      },
      {
        id: 'worker-sub-line',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Montar harness de UI Audit', '● rodando'],
        textNotIncludes: ['Executando']
      },
      {
        id: 'worker-sub-line-no-duplicate',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'worker-sub-line-no-green-st-work',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'activity-head-worker-pill',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-activity-head .bot-activity-pill-worker',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'worker-card-no-clean-legacy-text',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      }
    ]
  }
}
