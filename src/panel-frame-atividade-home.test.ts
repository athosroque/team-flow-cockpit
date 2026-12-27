import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  combineSeverityClass,
  cpuSeverityClass,
  formatBrasiliaClock,
  formatBrasiliaFooterStamps,
  formatBrasiliaHourMinute,
  formatBrasiliaShortDateTime,
  formatCpuNumber,
  formatCpuPercent,
  formatLoadAverage,
  formatRelativeAgoMinute,
  formatSystemBytes,
  formatSystemPercent,
  hostDisplayOfBot,
  isRedundantWorkspaceBranch,
  memorySeverityClass,
  shortProviderModelLabel,
  titlesEquivalentForUi
} from './data/view-helpers'
import {
  doneHistoryItemToDrawerItem,
  filterDoneHistoryItems
} from './data/done-history'
import {
  buildPrCiContext,
  classifyItemPrCi,
  countPrCiFilters,
  matchesPrCiFilter,
  prChecksUrlFor
} from './data/pr-ci-filters'
import {
  getPanelStrings,
  translatePanelDomToEnglish,
  translateUiTextToEnglish
} from './data/i18n'
import { resolveBotVisualState } from './data/bot-view'
import { BOT_CARD_DRAG_SELECTOR, BOT_DRAG_GRIP_SELECTOR } from './data/bot-drag'
import { agentIconFor } from './data/agent-icons'
import type {
  BotNode,
  DoneHistoryItem,
  PrCiFilter,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from './types'
import { readPanelSource } from './panel-source-helper'
import { readPanelCss } from './panel-css-helper'

const frame = readPanelSource()
const css = readPanelCss()

test('Estágio 2: i18n do chat mais recente/gráfico, estado visual único e toggle preservado', () => {
  assert.equal(translateUiTextToEnglish('Último chat · 1 rodada'), 'Latest chat · 1 round')
  assert.equal(translateUiTextToEnglish('Último chat · 3 rodadas'), 'Latest chat · 3 rounds')
  assert.equal(translateUiTextToEnglish('Home · 2 rodadas'), 'Home · 2 rounds')
  assert.equal(translateUiTextToEnglish('▸ Gráfico'), '▸ Chart')
  assert.equal(translateUiTextToEnglish('▾ Gráfico'), '▾ Chart')
  assert.ok(frame.includes('expandedBotCharts: new Set<string>()'))
  assert.ok(frame.includes('[...expandedBotCharts].sort()'))
  assert.ok(frame.includes('data-bot-chart-toggle="${esc(options.toggleId)}"'))
  assert.ok(frame.includes('expandedBotCharts.has(bot.id)'))
  assert.ok(frame.includes('resolveBotVisualState(bot'))
  assert.ok(frame.includes('const hostBadge = botHostBadgeHtml(bot)'))
  assert.ok(frame.includes('resolveBotHostEnvironment(bot)'))
  assert.ok(frame.includes("bot.telemetryChat?.isHome === false"))
  assert.ok(css.includes('.bot-chart-toggle'))
  assert.ok(css.includes('.bot-chart-collapsed'))
  assert.ok(css.includes('.bot-chart-scope'))

  const baseBot: BotNode = {
    id: 'bot-visual',
    folder: 'bot-visual',
    name: 'Bot Visual',
    roleLabel: 'Bot do time',
    fullRoleLabel: 'Bot do time',
    agent: 'opencode',
    rawAgent: 'opencode',
    liveProvider: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#1f6feb',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
  const now = Date.UTC(2026, 11, 23, 12, 0, 0)
  const inactive = resolveBotVisualState(
    { ...baseBot, liveState: 'waiting' },
    { lastActivityAtMs: now - 20 * 3_600_000, now }
  )
  assert.equal(inactive.key, 'inactive')
  assert.equal(inactive.tone, 'idle')
  assert.equal(inactive.dotClass, 'st-idle')
  assert.equal(inactive.stateLabel, 'Inativa')
  assert.equal(inactive.isInactive, true)
  assert.equal(inactive.collapseChartByDefault, true)
  assert.equal(inactive.tone === 'wait' || inactive.dotClass === 'st-wait', false)

  const executing = resolveBotVisualState(
    {
      ...baseBot,
      activeWorkers: [
        {
          dispatchId: 'ctx_visual',
          taskId: 'task-visual',
          parentBotId: baseBot.id,
          parentBotName: baseBot.name,
          agent: 'opencode',
          agentIconSrc: null,
          modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
          host: 'Local',
          workspaceLabel: 'ws',
          state: 'working',
          startedAtMs: now - 10_000
        }
      ]
    },
    { lastActivityAtMs: now - 5_000, now }
  )
  assert.equal(executing.key, 'active')
  assert.equal(executing.tone, 'work')
  assert.equal(executing.dotClass, 'st-work')
  assert.equal(executing.stateLabel, 'Ativo')
  assert.equal(executing.isExecuting, true)
  assert.equal(executing.isActive, true)
  assert.equal(executing.collapseChartByDefault, false)

  const idleRecent = resolveBotVisualState(
    { ...baseBot, liveState: 'idle' },
    { lastActivityAtMs: now - 60_000, now }
  )
  assert.equal(idleRecent.key, 'idle')
  assert.equal(idleRecent.tone, 'idle')
  assert.equal(idleRecent.dotClass, 'st-idle')
  assert.equal(idleRecent.stateLabel, 'Ocioso')
  assert.equal(idleRecent.isInactive, false)
  assert.equal(idleRecent.collapseChartByDefault, true)
})

test('Item 141: cache hit e contadores saem da linha principal e entram no bloco expandido do Gráfico', () => {
  const chartFn = frame.slice(frame.indexOf('function botChartHtml'), frame.indexOf('function botsLegendHtml'))
  assert.ok(frame.includes('telemetryHtml?: string'))
  assert.ok(chartFn.includes('options.telemetryHtml'))
  assert.ok(chartFn.includes('class="bot-chart-telemetry"'))
  const collapsedBranch = chartFn.slice(
    chartFn.indexOf('if (options.collapsed) {'),
    chartFn.indexOf('const visible = series.rounds.slice')
  )
  assert.equal(collapsedBranch.includes('telemetryHtml'), false)
  assert.equal(collapsedBranch.includes('botsLegendHtml'), false)
  assert.ok(
    chartFn.indexOf('${toggleHtml}') < chartFn.indexOf('${telemetryHtml}'),
    'métricas devem ficar abaixo do toggle do gráfico'
  )
  assert.ok(
    chartFn.indexOf('${telemetryHtml}') < chartFn.indexOf('${botsLegendHtml(true)}'),
    'legenda inline deve ficar junto da telemetria dentro do gráfico'
  )
  assert.ok(
    chartFn.indexOf('${botsLegendHtml(true)}') < chartFn.indexOf('class="bot-chart-area"'),
    'legenda inline deve ficar acima das barras do gráfico'
  )
  assert.ok(
    chartFn.indexOf('${telemetryHtml}') < chartFn.indexOf('class="bot-chart-area"'),
    'métricas devem ficar acima das barras do gráfico'
  )

  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(cardBlock.includes('const chartTelemetryHtml = series'))
  assert.ok(cardBlock.includes('cacheHitPillHtml(cacheHit, bot.chatTokens'))
  assert.ok(cardBlock.includes('${botTokensPill(bot, scopeLabel)}'))
  assert.ok(cardBlock.includes('telemetryHtml: chartTelemetryHtml'))
  const metaLine = cardBlock.slice(
    cardBlock.indexOf('<div class="bot-chips bot-meta-row'),
    cardBlock.indexOf('<div class="pa-ctx-col')
  )
  assert.ok(metaLine.includes('${missBadge}'))
  assert.equal(metaLine.includes('cacheHitPill'), false)
  assert.equal(metaLine.includes('botTokensPill'), false)
  assert.equal(metaLine.includes('botContextPill'), false)
  assert.equal(cardBlock.includes('const telemetryPills = series'), false)

  const telemetryRule = /\.bot-chart-telemetry\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(telemetryRule.includes('display: flex;'))
  assert.ok(telemetryRule.includes('flex-wrap: wrap;'))
  assert.ok(telemetryRule.includes('align-items: center;'))
  assert.ok(telemetryRule.includes('min-width: 0;'))
})

test('Estágio 3: CSS Precision Ops, anel radial transparente, legenda inline e responsividade', () => {
  for (const selector of [
    '.pa-top-wrap',
    '.pa-filterbar',
    '.pa-belt-empty-inline',
    '.pa-belt-manual-bar',
    '.pc-ring-wrap.bot-ctx-ring',
    '.bot-ctx-ring-progress',
    '.bot-ctx-ring-val',
    '.pa-ctx-readout',
    '.bots-legend.bots-legend-inline',
    '.pa-row'
  ]) {
    assert.ok(css.includes(selector), `CSS deveria conter ${selector}`)
  }
  for (const tone of ['green', 'yellow', 'orange', 'red', 'neutral']) {
    assert.match(
      css,
      new RegExp(`\\.bot-ctx-ring\\.ctx-tone-${tone}\\s*\\{[^}]*background:\\s*transparent;[^}]*border:\\s*none;`, 's'),
      `anel ${tone} deveria ter fundo/borda transparentes`
    )
  }
  assert.match(css, /\.tac-bar\.pa-top-wrap\s*\{[^}]*background:\s*transparent;[^}]*border:\s*0;/s)
  assert.match(css, /\.pa-filterbar \.pa-seg\s*\{[^}]*border:\s*1px solid transparent;[^}]*background:\s*transparent;[^}]*color:/s)
  assert.match(css, /\.pa-belt-empty-inline\s*\{[^}]*display:\s*flex;[^}]*border-top:\s*1px solid/s)
  assert.match(css, /\.pa-bot-list \.bots-legend\.bots-legend-inline\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;/s)
  assert.ok(css.includes('@container cockpit (max-width: 600px)'))
  assert.ok(css.includes('@container cockpit (max-width: 440px)'))
})

test('Estágio 3: drag-and-drop manual e rodapé ? Legenda · Diagnóstico removidos sem resíduos', () => {
  assert.equal(BOT_CARD_DRAG_SELECTOR, '.bot-card[data-bot-card]')
  assert.equal(BOT_DRAG_GRIP_SELECTOR, '.bot-drag-handle')
  assert.ok(frame.includes('class="bot-card pa-row bot-row-precision'))
  assert.ok(frame.includes('data-bot-card="${esc(bot.id)}"'))
  assert.ok(frame.includes('class="bot-drag-handle"'))
  assert.ok(frame.includes('armBotCardFromTarget'))
  assert.ok(frame.includes('canStartBotDrag'))
  assert.ok(frame.includes('data-toggle-empty-belt'))
  assert.ok(frame.includes('data-belt-backlog-shortcut'))
  assert.equal(frame.includes('? Legenda'), false)
  assert.equal(frame.includes('data-toggle-diag'), false)
  assert.equal(frame.includes('diag-footer'), false)
  assert.equal('diagBarLabel' in getPanelStrings('pt-BR'), false)
})

test('Esteira responsiva 520–640px: oculta cabeçalho e empilha linha em 2 faixas sem colisão', () => {
  assert.ok(css.includes('@container cockpit (max-width: 519px)'))
  const block = /@container cockpit \(min-width: 520px\) and \(max-width: 640px\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
  assert.ok(block.includes('.pipe-head { display: none; }'))
  assert.match(block, /\.pipe-row\s*\{[^}]*grid-template-columns:\s*auto minmax\(0,\s*1fr\) auto;/s)
  assert.match(block, /\.pipe-row\s*\{[^}]*grid-template-areas:\s*"stage item action"\s*"owner link age";/s)
  assert.match(block, /\.pipe-title\s*\{[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*anywhere;/s)
})

test('Item 148 Opção C / Item 155: Home limpa sem rótulo/ícone/tooltip, chat secundário worker-like, anti-duplicação e i18n', () => {
  assert.equal(translateUiTextToEnglish('Home limpa'), 'Home limpa')
  assert.equal(translateUiTextToEnglish('○ Agora'), '○ Just now')
  assert.equal(translateUiTextToEnglish('○ Há 5m'), '○ 5m ago')
  assert.equal(translateUiTextToEnglish('○ Há 2h'), '○ 2h ago')
  assert.equal(translateUiTextToEnglish('○ Há 1d'), '○ 1d ago')
  assert.equal(translateUiTextToEnglish('○ Sem atividade'), '○ No activity')
  assert.equal(translateUiTextToEnglish('42% · 12r'), '42% · 12r')
  assert.equal(translateUiTextToEnglish('ctx 32,0k · 2r'), 'ctx 32,0k · 2r')
  assert.equal(
    translateUiTextToEnglish('pós-/clear em 23/12/2026 18:00 BRT'),
    'pós-/clear em 23/12/2026 18:00 BRT'
  )
  assert.equal(
    translateUiTextToEnglish(
      'Abrir chat de Bot: Título · 42% · 12r · última atividade 23/12/2026 18:00 BRT · modelo OpenCode · sessão chat-1'
    ),
    'Open chat of Bot: Título · 42% · 12r · last activity 23/12/2026 18:00 BRT · model OpenCode · session chat-1'
  )

  const cleanBlock = frame.slice(frame.indexOf('function botCleanHome('), frame.indexOf('function parseBrtDateTimeMs'))
  assert.ok(cleanBlock.includes('bot.chatRounds?.clean === true'))
  assert.equal(cleanBlock.includes('botCleanHomeDetail'), false)
  assert.equal(cleanBlock.includes('pós-/clear em'), false)
  assert.equal(cleanBlock.includes('Home limpa'), false)
  assert.ok(cleanBlock.includes("if (botCleanHome(bot)) return { summary: '', title: '' }"))
  assert.ok(cleanBlock.includes('function botScopeSummary'))
  assert.ok(cleanBlock.includes('function botScopeSpanHtml'))
  assert.ok(frame.includes('function botChartSeries'))
  assert.ok(cleanBlock.includes('function recentNonHomeChatMeta'))
  assert.ok(cleanBlock.includes('`${rounds}r`'))
  assert.equal(cleanBlock.includes('Chat ativo'), false)
  assert.equal(cleanBlock.includes('bot-secondary-chat-btn'), false)
  assert.ok(cleanBlock.includes('function recentChatListedInSubcards'))
  assert.ok(cleanBlock.includes("if (sessionId && recentChatListedInSubcards(bot, sessionId)) return ''"))
  assert.ok(cleanBlock.includes('function chatAgoText'))
  assert.ok(cleanBlock.includes('chatParentTimeLabel('))
  assert.ok(cleanBlock.includes('chatParentBarHtml('))
  assert.ok(cleanBlock.includes('data-open-bot="${esc(bot.id)}"'))
  assert.ok(cleanBlock.includes('data-chat-id="${esc(sessionId)}"'))
  assert.ok(cleanBlock.includes('data-open-recent-chat="${esc(sessionId)}"'))
  assert.ok(cleanBlock.includes('resolveChatOrigin(chat, bots, locale)'))
  assert.ok(frame.includes('bot-secondary-chat-link'))
  assert.equal(cleanBlock.includes('bot-secondary-chat-open'), false)
  assert.equal(cleanBlock.includes('bot-secondary-chat-title-btn'), false)
  assert.ok(cleanBlock.includes('data-recent-chat-slot="${esc(bot.id)}"'))

  const chartFn = frame.slice(frame.indexOf('function botChartHtml'), frame.indexOf('function botsLegendHtml'))
  assert.equal(chartFn.includes('series.clean === true'), false)
  assert.equal(chartFn.includes('bot-chart-clean-state'), false)
  assert.equal(chartFn.includes('Home limpa · 0 rodadas'), false)

  const scopeFn = frame.slice(frame.indexOf('function botChartScopeInfo'), frame.indexOf('function botChartHtml'))
  assert.equal(scopeFn.includes('Home limpa'), false)
  assert.ok(scopeFn.includes('chat.isHome === false'))
  assert.ok(scopeFn.includes("label: 'Último chat'"))

  const ringFn = frame.slice(frame.indexOf('function botContextRingHtml'), frame.indexOf('function botMissBadge'))
  assert.ok(ringFn.includes('data-ctx-clean="${ring.clean ? \'1\' : \'0\'}"'))
  assert.ok(ringFn.includes('ring.clean ? \'is-clean\' : \'\''))

  const emptyFn = frame.slice(frame.indexOf('function botEmptyTelemetryTag'), frame.indexOf('function botRecencyTitle'))
  assert.ok(emptyFn.includes("if (botCleanHome(bot)) return ''"))
  assert.equal(emptyFn.includes('data-clean-home'), false)
  assert.equal(emptyFn.includes('Home limpa · 0 rodadas'), false)
  assert.ok(emptyFn.includes('Home limpo · 0 rodadas'))

  const patchBlock = frame.slice(frame.indexOf('function patchTelemetryDom'), frame.indexOf('function render(): void'))
  assert.ok(patchBlock.includes('updateTelemetrySlotsDom(snap)'))
  assert.ok(frame.includes("root.querySelectorAll<HTMLElement>('[data-recent-chat-slot]')"))
  assert.ok(frame.includes("root.querySelectorAll<HTMLElement>('[data-bot-state-slot]')"))
  assert.ok(frame.includes("root.querySelectorAll<HTMLElement>('[data-bot-miss-slot]')"))
  assert.ok(frame.includes("root.querySelectorAll<HTMLElement>('[data-bot-row-foot]')"))
  assert.ok(frame.includes("root.querySelectorAll<HTMLElement>('[data-bot-chart-slot]')"))
  assert.ok(frame.includes('function patchSlotHtml(slot: HTMLElement, html: string, translate = false): void'))
  assert.ok(frame.includes('const patchedSlotHtml = new WeakMap<object, string>()'))
  assert.ok(frame.includes('recentNonHomeChatHtml(bot, now)'))
  assert.ok(frame.includes('translatePanelDomToEnglish(slot)'))

  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(cardBlock.includes('data-bot-miss-slot="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('data-bot-state-slot="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('data-bot-row-foot="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('data-bot-chart-slot="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('recentNonHomeChatSlotHtml(bot, now)'))
  assert.equal(cardBlock.includes('bot-clean-home'), false)
  assert.ok(cardBlock.includes('botScopeSpanHtml(scope)'))
  assert.equal(cardBlock.includes('pós-/clear em'), false)
  const compactBlock = frame.slice(frame.indexOf('function botCompactCard'), frame.indexOf('function botCard('))
  assert.ok(compactBlock.includes('recentNonHomeChatSlotHtml(bot, now)'))

  const cssWithoutGanttPhase = css
    .replace(/\.exec-graph-gantt-phase\s*\{[^}]*\}/gs, '')
    .replace(/\.bot-chat-done-toggle\s*\{[^}]*\}/gs, '')
  assert.equal(cssWithoutGanttPhase.includes('dashed'), false)
  assert.ok(css.includes('.bot-chat-done-toggle'))
  assert.equal(css.includes('.bot-secondary-chat-btn'), false)
  assert.equal(css.includes('.bot-chart-clean-state'), false)
  assert.ok(css.includes('.bot-secondary-chat-row'))
  assert.ok(css.includes('.bot-secondary-chat-link:focus-visible'))
  assert.equal(css.includes('.bot-secondary-chat-title-btn'), false)
  assert.equal(css.includes('.bot-secondary-chat-open'), false)
  assert.ok(css.includes('.bot-secondary-chat-title'))
  assert.ok(css.includes('.bot-secondary-chat-tag'))
  assert.ok(css.includes('.bot-secondary-chat-meta'))
  assert.ok(css.includes('.bot-secondary-chat-state'))
  assert.ok(css.includes('.bot-secondary-chat-time'))
  assert.ok(css.includes('.bot-chat-children[data-chat-kind="handoff"]'))
  assert.ok(css.includes('.bot-chat-children[data-chat-kind="chat"]'))
  assert.ok(css.includes('.chat-origin-avatar'))
  assert.ok(css.includes('.chat-origin-avatar-fallback'))
  assert.equal(css.includes('.bot-clean-home'), false)
  assert.ok(css.includes('.bot-recent-chat-slot:empty'))
  assert.ok(css.includes('.bot-state-slot:empty, .bot-miss-slot:empty, .bot-chart-slot:empty, .bot-recent-chat-slot:empty, .pa-row-foot:empty { display: none; }'))
  const titleRule = /(?:^|\n)\.bot-secondary-chat-title\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(titleRule.includes('min-width: 0;'))
  assert.ok(titleRule.includes('overflow: hidden;'))
  assert.ok(titleRule.includes('text-overflow: ellipsis;'))
  assert.ok(titleRule.includes('white-space: nowrap;'))
  const buttonRule = /\.bot-secondary-chat-row\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(buttonRule.includes('display: flex;'))
  assert.ok(buttonRule.includes('max-width: 100%;'))
  assert.ok(buttonRule.includes('min-width: 0;'))
  assert.equal(/position:\s*(absolute|fixed)/.test(buttonRule), false)
  const slotRule = /\.pa-bot-list \.bot-recent-chat-slot\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(slotRule.includes('min-width: 0;'))
  assert.ok(slotRule.includes('margin-left: 0;'))
  const metaRule = /\.bot-secondary-chat-meta\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(metaRule.includes('border-radius: 999px;'))
  assert.ok(metaRule.includes('border: 1px solid var(--tf-border);'))
  const map = readFileSync(resolve(import.meta.dirname, '..', 'docs', 'CODEBASE_MAP.md'), 'utf8')
  assert.ok(map.includes('recentNonHomeChat'))
  assert.ok(map.includes('Opção C'))
  assert.ok(map.includes('Home limpa'))
  assert.ok(map.includes('Passado por'))
  assert.ok(map.includes('Sent by'))
  assert.ok(map.includes('bot-secondary-chat-link'))
})

test('Item 170: legenda Worker/branch fora do dropdown sem thread-foot, chat-pai compacto e título clicável', () => {
  const threadBlock = frame.slice(frame.indexOf('function workerThread'), frame.indexOf('function botCountSummary'))
  assert.ok(threadBlock.includes('class="thread-legend"'))
  assert.ok(threadBlock.includes('data-dom-key="thread-legend:${esc(worker.dispatchId)}"'))
  assert.ok(threadBlock.includes('thread-title-row'))
  assert.ok(threadBlock.includes('thread-open-arrow'))
  assert.ok(threadBlock.includes('class="thread-title thread-title-link"'))
  assert.ok(threadBlock.includes('thread-chat-title'))
  assert.ok(threadBlock.includes('chatOpenTarget.attrs'))
  assert.equal(threadBlock.includes('Abrir chat ↗</button>'), false)
  assert.equal(threadBlock.includes('thread-chat-open'), false)
  assert.ok(threadBlock.includes('copyableWorkerDispatchId(worker.dispatchId)'))
  assert.ok(threadBlock.indexOf('${legendHtml}') < threadBlock.indexOf('${body}'))
  assert.equal(threadBlock.includes('thread-foot'), false)
  assert.equal(threadBlock.includes('workspaceFoot'), false)
  assert.ok(frame.includes('/^ctx_/i.test(id)'))
  const chatFn = frame.slice(frame.indexOf('function recentNonHomeChatHtml'), frame.indexOf('function recentNonHomeChatSlotHtml'))
  assert.equal(chatFn.includes('bot-secondary-chat-title-btn'), false)
  assert.equal(chatFn.includes('bot-secondary-chat-open'), false)
  assert.equal(chatFn.includes('Abrir chat ↗</button>'), false)
  assert.ok(chatFn.includes('chatParentBarHtml('))
  assert.ok(chatFn.includes('resolveChatOrigin('))
  assert.ok(chatFn.includes('data-open-recent-chat'))
  assert.equal(chatFn.includes('<button type="button" class="bot-secondary-chat-row"'), false)
  assert.ok(frame.includes('function chatParentBarHtml('))
  assert.ok(frame.includes('bot-secondary-chat-link'))
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(cardBlock.includes('buildChatHierarchy('))
  assert.ok(cardBlock.includes('bot-chat-children'))
  assert.ok(cardBlock.indexOf('${threads}') < cardBlock.indexOf('${recentStandalone}'))
  const parallelFn = frame.slice(frame.indexOf('function botParallelSubcards'), frame.indexOf('function botScopePill'))
  assert.ok(parallelFn.includes('return [...workers, ...chats]'))
  assert.ok(css.includes('.thread-legend'))
  assert.ok(css.includes('.thread-legend-sep'))
  assert.ok(css.includes('.thread-title-row'))
  assert.ok(css.includes('.thread-open-arrow'))
  assert.equal(css.includes('.thread-chat-open'), false)
  assert.equal(css.includes('.bot-secondary-chat-title-btn'), false)
  assert.ok(css.includes('.bot-secondary-chat-link:focus-visible'))
  assert.equal(css.includes('.thread-foot'), false)
  assert.equal(css.includes('.bot-secondary-chat-row:hover'), false)
})

test('Item 154: bot-home-name abre a Home sem herdar chatId de chat paralelo', () => {
  const compactBlock = frame.slice(frame.indexOf('function botCompactCard'), frame.indexOf('function botCard('))
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(compactBlock.includes('const session = botHomeSession(bot)'))
  assert.ok(compactBlock.includes('const nameButton = botHomeNameButton(bot, session)'))
  assert.ok(cardBlock.includes('const session = homeSession'))
  assert.ok(cardBlock.includes('const nameButton = botHomeNameButton(bot, session)'))
  assert.equal(compactBlock.includes("bot.activeWorkers.find((worker) => worker.kind === 'session')"), false)
  assert.equal(cardBlock.includes("bot.activeWorkers.find((worker) => worker.kind === 'session')"), false)
  assert.equal(frame.includes("const session = botHomeSession(bot) ?? bot.activeWorkers.find"), false)
  const attrsBlock = frame.slice(frame.indexOf('function botHomeOpenDataAttrs'), frame.indexOf('function botHomeNameButton'))
  assert.ok(attrsBlock.includes('const homeSession = session && isOwnHomeSession(session, bot) ? session : undefined'))
  assert.ok(attrsBlock.includes('homeSession?.chatId ? `data-chat-id="${esc(homeSession.chatId)}"` : \'\''))
  assert.ok(frame.includes('function isOwnHomeSession'))
  assert.ok(frame.includes('class="bot-name pa-name bot-home-name" ${botHomeOpenDataAttrs(bot, session)}'))
})

test('Item 154: pipe-row em 420px reserva coluna auto para a acao e preserva o layout padrao', () => {
  const narrowBlock =
    /@container cockpit \(max-width: 519px\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
  assert.ok(narrowBlock.includes('.pipe-row { grid-template-columns: 122px minmax(0, 1fr) auto max-content; gap: 6px; }'))
  assert.equal(narrowBlock.includes('48px'), false)
  assert.ok(narrowBlock.includes('.pipe-owner, .pipe-link { display: none; }'))
  assert.ok(css.includes('grid-template-columns: 122px minmax(0, 1fr) 128px 118px 92px auto;'))
  assert.ok(css.includes('.pipe-backlog-btn, .kb-backlog-btn, .backlog-bring-btn, .drawer-backlog-btn {'))
})

test('Item 152: regra única de clique e deduplicação de notas no workerThread', () => {
  const noteBlock = frame.slice(frame.indexOf('function normalizeWorkerNoteText'), frame.indexOf('function sessionChatIdOf'))
  assert.ok(noteBlock.includes('replace(/\\s+/g'))
  assert.ok(noteBlock.includes('{3,}'))
  assert.ok(noteBlock.includes('|…'))
  assert.ok(noteBlock.includes('))+$'))
  assert.ok(noteBlock.includes('if (progressNorm === messageNorm || messageNorm.includes(progressNorm)) return { message }'))
  assert.ok(noteBlock.includes('if (progressNorm.includes(messageNorm)) return { message: progress }'))
  assert.ok(noteBlock.includes('return { message, progress }'))
  const sessionBlock = frame.slice(frame.indexOf('function sessionChatIdOf'), frame.indexOf('function copyableWorkerDispatchId'))
  assert.ok(sessionBlock.includes("suffix.toLowerCase() !== 'home'"))
  const clickHandler = frame.slice(frame.indexOf("root.addEventListener('click'"))
  assert.match(clickHandler, /if \(target\.dataset\.toggleThread\) \{\s*event\.preventDefault\?\.\(\)\s*event\.stopPropagation\?\.\(\)/s)
  assert.match(clickHandler, /if \(target\.dataset\.openBot\) \{\s*event\.preventDefault\?\.\(\)\s*event\.stopPropagation\?\.\(\)/s)
  assert.match(clickHandler, /if \(target\.dataset\.openWorkspace[^\n]*\{\s*event\.preventDefault\?\.\(\)\s*event\.stopPropagation\?\.\(\)/s)
  assert.match(clickHandler, /if \(target\.dataset\.copyDispatchId\) \{\s*event\.preventDefault\?\.\(\)\s*event\.stopPropagation\?\.\(\)/s)
  assert.match(clickHandler, /else if \(target\.dataset\.openItem\) \{\s*event\.preventDefault\?\.\(\)\s*event\.stopPropagation\?\.\(\)/s)
})

test('Item 157: hostFilter segmentado na bots-toolbar, badge remoto universal, sanitização, i18n e aparência', () => {
  assert.ok(frame.includes('buildHostFilterOptions'))
  assert.ok(frame.includes('filterBotsByHost'))
  assert.ok(frame.includes('sanitizeHostFilter'))
  assert.ok(frame.includes('resolveBotHostEnvironment'))
  assert.ok(frame.includes('hostFilter: HOST_FILTER_ALL'))
  assert.ok(frame.includes('hostFilter = sanitizeHostFilter(hostFilter, snap.bots)'))
  assert.ok(frame.includes('hostFilter = sanitizeHostFilter(hostFilter, next.bots)'))
  assert.ok((frame.match(/sanitizeHostFilter\(hostFilter,/g) ?? []).length >= 3)
  assert.equal(frame.includes('botMatchesHostQuickFilter'), false)
  assert.equal(/quickFilter === 'local'|quickFilter === 'ssh'/.test(frame), false)

  // Controle segmentado ao lado da ordenação, com divisor e opções dinâmicas.
  const sectionBlock = frame.slice(frame.indexOf('function botsSection'), frame.indexOf('function currentViewKey'))
  assert.ok(sectionBlock.includes('const hostFilterControl = hostFilterGroupHtml(hostOptions, str)'))
  assert.ok(sectionBlock.includes('<span class="bots-toolbar-divider" aria-hidden="true"></span>'))
  assert.ok(sectionBlock.indexOf('${orderModeControl}') < sectionBlock.indexOf('${hostFilterControl}'))
  const controlBlock = frame.slice(frame.indexOf('function botHostFilterOptionIcon'), frame.indexOf('function botsFilterContext'))
  assert.ok(controlBlock.includes('data-host-filter="${esc(option.value)}"'))
  assert.ok(controlBlock.includes('data-host-filter-group="1"'))
  assert.ok(controlBlock.includes('aria-pressed="${active ? \'true\' : \'false\'}"'))
  assert.ok(controlBlock.includes('title="${esc(title)}" aria-label="${esc(title)}"'))
  assert.ok(controlBlock.includes('bots-host-btn-label'))
  assert.ok(controlBlock.includes('bots-host-btn-count'))
  assert.ok(controlBlock.includes("option.hostKind === 'local' ? '🖥' : '🌐'"))
  assert.ok(controlBlock.includes('str.hostFilterGroupLabel'))
  assert.ok(controlBlock.includes('str.hostFilterAllTitle'))
  assert.ok(controlBlock.includes('str.hostFilterEnvTitle(option.label)'))
  assert.ok(controlBlock.includes('str.hostFilterSshTitle'))

  // Composição AND: demais filtros antes do hostFilter; contadores refletem o recorte atual.
  const contextBlock = frame.slice(frame.indexOf('function botsFilterContext'), frame.indexOf('function botsSection'))
  assert.ok(contextBlock.includes('filterBotsByState(botsInScope(orderedBots), snap.items, botStateFilter)'))
  assert.ok(contextBlock.includes('visible: filterBotsByHost(scopedBots, hostFilter)'))
  assert.ok(contextBlock.includes('hostOptions: buildHostFilterOptions(orderedBots, scopedBots)'))
  assert.ok(contextBlock.includes('return botsFilterContext(snap).visible'))
  assert.ok(frame.includes('updateHostFilterDom(snap)'))
  assert.ok(frame.includes('patchSlotHtml(\n    group,\n    hostFilterButtonsHtml(hostOptions, panelStrings(snap))'))
  assert.ok(frame.includes('hostFilter,'))

  // Badge de host remoto usa nome universal/fallback e Local permanece oculto.
  const badgeBlock = frame.slice(frame.indexOf('function botHostBadgeHtml'), frame.indexOf('function isHostChipActive'))
  assert.ok(badgeBlock.includes('const host = resolveBotHostEnvironment(bot)'))
  assert.ok(badgeBlock.includes("if (host.hostKind !== 'ssh') return ''"))
  assert.ok(badgeBlock.includes('title="${esc(host.fullLabel)}"'))
  assert.ok(badgeBlock.includes('<span class="host-meta-name">${esc(host.label)}</span>'))
  assert.ok(badgeBlock.includes('class="bot-meta-text host-meta ssh"'))
  const compactBlock = frame.slice(frame.indexOf('function botCompactCard'), frame.indexOf('function botCard('))
  assert.ok(compactBlock.includes('const hostBadge = botHostBadgeHtml(bot)'))
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(cardBlock.includes('const hostBadge = botHostBadgeHtml(bot)'))

  // Chips superiores sincronizam hostFilter sem disputar quickFilter; limpar filtros reseta.
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.ok(topBlock.includes('const globalHostOptions = buildHostFilterOptions(orderedBots, orderedBots)'))
  assert.ok(topBlock.includes('data-host-chip="${key}"'))
  assert.ok(topBlock.includes('isHostChipActive(key)'))
  assert.ok(frame.includes('function topSshHostFilterTarget'))
  assert.ok(frame.includes('hostOptions.environmentCount === 1 && !hostOptions.hasFallbackSsh'))
  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.ok(clickBlock.includes('[data-host-filter],[data-host-chip]'))
  assert.ok(clickBlock.includes('topSshHostFilterTarget(snapshot)'))
  assert.ok(clickBlock.includes('hostFilter = active ? HOST_FILTER_ALL : key'))
  assert.ok(clickBlock.includes('normalizeHostFilterValue(target.dataset.hostFilter)'))
  assert.ok(clickBlock.includes('hostFilter = HOST_FILTER_ALL'))
  assert.ok(sectionBlock.includes('hostFilter !== HOST_FILTER_ALL'))
  assert.ok(sectionBlock.includes('hasActiveFilters'))

  // CSS responsivo e limpo na linguagem de .bot-order-mode.
  assert.ok(css.includes('.bots-toolbar-divider'))
  assert.ok(css.includes('.bots-host-filter'))
  assert.ok(css.includes('.bots-host-btn'))
  assert.ok(css.includes('.bots-host-btn-label'))
  assert.ok(css.includes('.host-meta-name'))
  assert.ok(css.includes('.pa-sec-actions .bots-host-filter'))
  assert.ok(css.includes('.pa-sec-actions .bots-host-btn'))
  const hostLabelRule = /\.bots-host-btn-label\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(hostLabelRule.includes('min-width: 0;'))
  assert.ok(hostLabelRule.includes('overflow: hidden;'))
  assert.ok(hostLabelRule.includes('text-overflow: ellipsis;'))
  assert.ok(hostLabelRule.includes('white-space: nowrap;'))
  const hostMetaRule = /\.host-meta-name\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(hostMetaRule.includes('max-width:'))
  assert.ok(hostMetaRule.includes('text-overflow: ellipsis;'))
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*600px\)\s*\{[\s\S]*?\.bots-toolbar-divider\s*\{\s*display:\s*none;\s*\}/s)
  assert.match(css, /@container\s+cockpit\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.pa-sec-actions\s+\.bots-host-btn\s*\{[^}]*padding:\s*2px 6px;[^}]*font-size:\s*10px;[^}]*max-width:\s*132px;/s)

  // Invariantes: sem Exportar MD, sem alerta de modelo e ícones preservados.
  assert.equal(frame.includes('Exportar MD'), false)
  assert.equal(frame.includes('model-nonstandard'), false)
  assert.equal(frame.includes('model-unspecified'), false)
  assert.equal(css.includes('model-nonstandard'), false)
  assert.ok(frame.includes('engineIconTag'))
  assert.ok(agentIconFor('opencode') === 'assets/agent-icons/opencode.png')
  assert.ok(agentIconFor('antigravity') === 'assets/agent-icons/antigravity.png')
})
