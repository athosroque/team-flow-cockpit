import { NOW_MS, NARROW_WIDTH, minutesAgo, secondsAgo, cleanHomeSeries, homeChatRef, recentChat, taskChecklist, workerRoundSeries, createBot, createSessionWorker, createSnapshot, scenarioBase } from './shared.mjs'

export function buildParallelChatRunning() {
  const homeId = 'a1530003-0000-4000-8000-000000000001'
  const chatId = 'a1530003-0000-4000-8000-000000000002'
  const clearedAtMs = minutesAgo(18)
  const activityAtMs = secondsAgo(5)
  const startedAt = minutesAgo(4)
  const parallelTasks = taskChecklist({
    currentTitle: 'Validar entregas do lote 153 em paralelo',
    source: 'todowrite',
    steps: [
      { title: 'Conferir lote 153 no painel', status: 'done' },
      { title: 'Validar entregas do lote 153 em paralelo', status: 'in_progress' },
      { title: 'Registrar validação no item', status: 'pending' }
    ]
  })
  const bot = createBot({
    id: 'bot-validador-entregas',
    folder: 'validador-entregas',
    name: 'Validador-Entregas',
    roleLabel: 'Validação · Entregas',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 2,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(clearedAtMs),
    chatUsageId: homeId,
    telemetryChat: homeChatRef(homeId, clearedAtMs),
    latestChat: homeChatRef(homeId, clearedAtMs),
    recentNonHomeChat: recentChat({
      chatId,
      title: 'Validar entregas do lote 153 em paralelo',
      atMs: activityAtMs,
      roundsCount: 3,
      contextPct: 11,
      isRunning: true
    }),
    lastActivityAtMs: activityAtMs
  })
  bot.activeWorkers = [
    createSessionWorker(bot, {
      chatId,
      state: 'working',
      startedAtMs: startedAt,
      lastOutputAtMs: activityAtMs,
      title: 'Validar entregas do lote 153 em paralelo',
      fullTitle: 'Validar entregas do lote 153 em paralelo',
      prompt: 'Validar as entregas do lote 153 enquanto a Home permanece limpa',
      fullPrompt: 'Validar as entregas do lote 153 enquanto a Home permanece limpa',
      tasks: parallelTasks,
      rounds: workerRoundSeries({
        nowMs: NOW_MS,
        total: 3,
        payload: 3,
        startContext: 90_000,
        endContext: 110_000,
        stepMinutes: 2
      })
    })
  ]
  return {
    ...scenarioBase(
      'parallel-chat-running',
      'Home limpa + chat paralelo em execução',
      'Bot Validador-Entregas com Home limpa e chat paralelo executando em subcard session; a linha secundária é suprimida (zero duplicação) e o título do chat carrega data-chat-id para o clique direto abrir o chat.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [bot],
      items: []
    }),
    setup: {},
    expectedBotIds: ['bot-validador-entregas'],
    checks: [
      {
        id: 'clean-home-label-absent',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'clean-home-scope-absent',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-chart-scope',
        maxCount: 0
      },
      {
        id: 'clean-home-readout-zero',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-ctx-readout',
        count: 1,
        textIncludes: ['ctx 0 / 1M']
      },
      {
        id: 'running-chat-subcard-title',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .thread-chat-title',
        count: 1,
        textIncludes: ['Validar entregas do lote 153 em paralelo'],
        textNotIncludes: ['Abrir chat'],
        attrs: { 'data-chat-id': 'a1530003-0000-4000-8000-000000000002' }
      },
      {
        id: 'running-chat-subcard-active-blue',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session.is-chat-active.st-chat-active',
        count: 1,
        textIncludes: ['Chat', 'Validar entregas do lote 153 em paralelo', 'ctx 11% · 3r', '· agora'],
        textNotIncludes: ['Executando', '○']
      },
      {
        id: 'running-chat-parent-blue-bar',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-secondary-chat-row[data-chat-kind="chat"][data-chat-source="session"]',
        count: 1,
        textIncludes: ['Chat', 'ctx 11% · 3r', '· agora']
      },
      {
        id: 'running-chat-parent-no-children',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-chat-children',
        maxCount: 0
      },
      {
        id: 'running-chat-subcard-no-green-st-work',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session.st-work',
        maxCount: 0
      },
      {
        id: 'running-chat-header-pill-single',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['● Novo chat ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'running-chat-no-scope-pill',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'running-chat-subcard-fallback-avatar',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .thread-chat-title .chat-origin-avatar-fallback',
        count: 1,
        textIncludes: ['💬']
      },
      {
        id: 'running-chat-subcard-open-button-absent',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .thread-chat-open, .bot-secondary-chat-open',
        maxCount: 0
      },
      {
        id: 'zero-duplication-with-secondary-row',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-secondary-chat-row[data-chat-source="recent"]',
        maxCount: 0
      },
      {
        id: 'clean-home-no-chart',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-chart-block',
        maxCount: 0
      },
      {
        id: 'running-chat-task-checklist',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .bot-chat-parent-tasks',
        count: 1,
        textIncludes: ['Tarefas', '1/3'],
        attrs: { 'data-task-checklist-progress': '1/3' }
      },
      {
        id: 'running-chat-task-checklist-collapsed',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .task-checklist-card.is-collapsed',
        maxCount: 0
      },
      {
        id: 'running-chat-task-checklist-card-absent',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .task-checklist-card',
        maxCount: 0
      },
      {
        id: 'running-chat-tasks-not-below-workers',
        scopeBot: 'bot-validador-entregas',
        selector:
          '.thread-session-details .task-checklist-slot, .thread-session-details .task-checklist-card, .thread-session-details .bot-chat-parent-tasks, .thread.session .thread-tasks-toggle',
        maxCount: 0
      },
      {
        id: 'home-collapse-toggle-clean-zero',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'home-expanded-clean-ring-zero',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-home-collapse-body .bot-ctx-ring-val',
        count: 1,
        textIncludes: ['0%']
      },
      {
        id: 'home-expanded-clean-miss-empty',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-miss-slot .miss-alert, .bot-clean-home',
        maxCount: 0
      },
      {
        id: 'parallel-card-no-clean-legacy-text',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      }
    ]
  }
}
