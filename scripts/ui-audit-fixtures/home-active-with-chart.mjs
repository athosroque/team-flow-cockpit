import { NOW_MS, NARROW_WIDTH, ANTIGRAVITY, daysAgo, minutesAgo, secondsAgo, recentChat, taskChecklist, chartFields, createBot, createWorker, createSnapshot, scenarioBase } from './shared.mjs'

export function buildHomeActiveWithChart() {
  const homeId = 'a1530004-0000-4000-8000-000000000001'
  const endedChatId = 'a1530004-0000-4000-8000-000000000002'
  const chart = chartFields({
    homeChatId: homeId,
    nowMs: NOW_MS,
    total: 40,
    payload: 16,
    startContext: 92_000,
    endContext: 140_000,
    missRound: 33,
    stepMinutes: 4
  })
  const endedAtMs = daysAgo(2)
  const longHomeTask = 'Revisar o relatório do PR #44 e o handoff ativo no painel Team Flow Cockpit, validando tarefas longas de 145 caracteres sem truncar e o bloco expandido'.slice(0, 145)
  const homeTasks = taskChecklist({
    source: 'todowrite',
    steps: [
      { title: longHomeTask, status: 'done' },
      { title: 'Extrair dados dos bancos Orca', status: 'done' },
      { title: 'Enviar resposta ao Team lead-3D', status: 'done' },
      { title: 'Validar layout no tema claro', status: 'done' },
      { title: 'Atualizar Mapa Vivo do repositório', status: 'done' },
      { title: 'Reportar worker_done ao coordenador', status: 'done' }
    ]
  })
  const bot = createBot({
    id: 'bot-team-lead-3d',
    folder: 'team-lead-3d',
    name: 'Team lead-3D',
    roleLabel: 'Coordenação · Planejamento · Release',
    provider: ANTIGRAVITY,
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#6d28d9',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    homeTasks,
    ...chart,
    recentNonHomeChat: recentChat({
      chatId: endedChatId,
      title: 'Auditoria de release v1.3',
      atMs: endedAtMs,
      roundsCount: 6,
      contextPct: 18,
      modelLabel: ANTIGRAVITY.modelLabel
    }),
    lastActivityAtMs: NOW_MS
  })
  const homeSession = createWorker(bot, {
    dispatchId: `session:${bot.id}:home`,
    kind: 'session',
    chatId: homeId,
    homeChat: true,
    state: 'working',
    startedAtMs: minutesAgo(8),
    lastOutputAtMs: secondsAgo(5),
    title: 'Home',
    fullTitle: 'Home'
  })
  bot.activeWorkers = [homeSession]
  return {
    ...scenarioBase(
      'home-active-with-chart',
      'Home preenchida com gráfico expandido',
      'Bot Team lead-3D com Home (~14%, 40 rodadas, cache miss real na rodada #33), gráfico expandido com barras, cache hit, ↑/↻/↓ e legenda inline; chat encerrado antigo como barra compacta Chat (· há 2d, sem ○).',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [bot],
      items: []
    }),
    setup: { expandCharts: ['bot-team-lead-3d'] },
    geometryViewports: [420, 520, 560, 920],
    roundDetailsBySession: {
      [homeId]: {
        tools: [
          { tool: 'read_file', status: 'completed', target: 'src/panel/charts.ts', durSecApprox: 2 },
          {
            tool: 'run_command',
            status: 'completed',
            target: 'npm run test:file -- src/ui-audit.test.ts',
            durSecApprox: 5
          },
          {
            tool: 'grep',
            status: 'error',
            target: 'rounds:details lazy RPC',
            durSecApprox: 1,
            error: 'not found'
          },
          { tool: 'bash', status: 'running', target: 'src/panel/actions.ts' }
        ]
      }
    },
    expectedBotIds: ['bot-team-lead-3d'],
    checks: [
      {
        id: 'chart-scope-40-rounds',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-scope',
        count: 1,
        textIncludes: ['Home · 40 rodadas']
      },
      {
        id: 'chart-expanded-block',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-block',
        count: 1
      },
      {
        id: 'chart-has-16-bars',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-area .bot-bar-col',
        count: 16
      },
      {
        id: 'chart-miss-bar-round-33',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-bar-col[data-round="33"] .bot-seg-miss',
        count: 1
      },
      {
        id: 'miss-badge',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-miss-slot .miss-alert',
        count: 1,
        textIncludes: ['1× cache miss']
      },
      {
        id: 'cache-hit-pill',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-telemetry .cache-hit-pill',
        count: 1,
        textIncludes: ['cache hit']
      },
      {
        id: 'tokens-pill-arrows',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-telemetry .bot-tokens',
        count: 1,
        textIncludes: ['↑', '↻', '↓']
      },
      {
        id: 'inline-legend',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-block .bots-legend.bots-legend-inline',
        count: 1,
        textIncludes: ['base', '+Δ novo', 'cache miss']
      },
      {
        id: 'context-ring-14pct',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-ctx-ring-val',
        count: 1,
        textIncludes: ['14%']
      },
      {
        id: 'context-readout',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-ctx-readout',
        count: 1,
        textIncludes: ['/ 1M']
      },
      {
        id: 'old-ended-chat-ago',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-row .bot-secondary-chat-state',
        count: 1,
        textIncludes: ['· há 2d'],
        textNotIncludes: ['○']
      },
      {
        id: 'old-ended-chat-direct-parent',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-row[data-chat-kind="chat"]',
        count: 1,
        textIncludes: ['Chat', 'Auditoria de release v1.3', 'ctx 18% · 6r', '· há 2d'],
        textNotIncludes: ['○']
      },
      {
        id: 'old-ended-chat-title',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-title',
        count: 1,
        textIncludes: ['Auditoria de release v1.3'],
        textNotIncludes: ['💬']
      },
      {
        id: 'old-ended-chat-fallback-avatar',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-link .chat-origin-avatar-fallback',
        count: 1,
        textIncludes: ['💬']
      },
      {
        id: 'old-ended-chat-link-no-sender',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-link',
        count: 1,
        attrNotIncludes: {
          title: 'Passado por',
          'aria-label': 'Passado por'
        }
      },
      {
        id: 'old-ended-chat-open-button-absent',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-open, .thread-chat-open',
        maxCount: 0
      },
      {
        id: 'home-task-checklist-card',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-card[data-bot-card="bot-team-lead-3d"] .task-checklist-card[data-task-checklist-context="bot-home"]',
        count: 1,
        textIncludes: ['Tarefas', '6/6'],
        attrs: { 'data-task-checklist-progress': '6/6' }
      },
      {
        id: 'home-task-long-title-preserved',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-card[data-bot-card="bot-team-lead-3d"] .task-checklist-text',
        count: 6,
        textIncludes: [longHomeTask],
        attrIncludes: { title: longHomeTask }
      },
      {
        id: 'home-task-checklist-collapsed',
        scopeBot: 'bot-team-lead-3d',
        selector:
          '.bot-card[data-bot-card="bot-team-lead-3d"] .task-checklist-card.is-collapsed .task-checklist-head[aria-expanded="false"]',
        count: 1
      },
      {
        id: 'recent-collapse-toggle-home-tasks',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recente:', 'Auditoria de release v1.3', '2d', '6/6'],
        textNotIncludes: ['Home limpa']
      },
      {
        id: 'team-lead-card-no-clean-legacy-text',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'round-detail-popover-open',
        scopeBot: 'bot-team-lead-3d',
        selector: '.round-tools-popover[data-round-tools-popover="bot:bot-team-lead-3d"]',
        count: 1,
        textIncludes: ['tools', 'read_file', 'run_command', 'grep', 'bash'],
        textNotIncludes: ['Não foi possível carregar']
      },
      {
        id: 'round-detail-popover-rows',
        scopeBot: 'bot-team-lead-3d',
        selector: '.round-tools-popover .round-tool-row',
        count: 4,
        textIncludes: [
          'completed',
          'error',
          'running',
          'src/panel/charts.ts',
          'npm run test:file -- src/ui-audit.test.ts',
          '~2s',
          '~5s'
        ]
      },
      {
        id: 'round-detail-bar-selected',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-bar-col.is-last[aria-expanded="true"]',
        count: 1
      }
    ]
  }
}
