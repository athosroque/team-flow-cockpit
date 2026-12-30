import { assert, test } from 'orca/testing'
import { readdirSync, readFileSync } from 'node:fs'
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

function readModuleSource(base: string): string {
  const dir = resolve(import.meta.dirname, base)
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.ts'))
    .sort()
  return [
    readFileSync(resolve(import.meta.dirname, `${base}.ts`), 'utf8'),
    ...files.map((name) => readFileSync(resolve(dir, name), 'utf8'))
  ].join('\n')
}

test('PR1: escala única de 4 cores no card/subcard/Drawer e workerCap real no Drawer', () => {
  const barsFn = frame.slice(frame.indexOf('function roundBarsHtml'), frame.indexOf('function botScopeLabel'))
  assert.ok(barsFn.includes('const tier = contextTier(round.context, limit)'))
  assert.ok(barsFn.includes("const borderClass = tier === 'green' ? '' : ` ctx-border-${tier}`"))
  assert.ok(barsFn.includes('data-ctx-tier="${tier}"'))
  for (const tone of ['green', 'yellow', 'orange', 'red']) {
    assert.ok(css.includes(`.ctx-tone-${tone} {`), `CSS deveria ter .ctx-tone-${tone}`)
    assert.ok(css.includes(`.ctx-text-${tone} {`), `CSS deveria ter .ctx-text-${tone}`)
    assert.ok(css.includes(`.ctx-pill.ctx-tone-${tone}`), `CSS deveria ter .ctx-pill.ctx-tone-${tone}`)
    assert.equal(css.includes(`.ctx-fill-${tone}`), false, `CSS órfã .ctx-fill-${tone} deveria ter saído`)
  }
  assert.ok(css.includes('.rr-bar.ctx-border-yellow'))
  assert.ok(css.includes('.rr-bar.ctx-border-orange'))
  assert.ok(css.includes('.rr-bar.ctx-border-red'))
  assert.equal(css.includes('.ctx-border-warn'), false)
  assert.equal(css.includes('.ctx-border-bad'), false)
  const dispatchFn = frame.slice(
    frame.indexOf('function dispatchUsageHtml'),
    frame.indexOf('function drawerUsageSummaryHtml')
  )
  assert.ok(dispatchFn.includes('effectiveContextCap(workerContextLimit ?? usage.modelContextLimit)'))
  assert.equal(dispatchFn.includes('DEFAULT_CONTEXT_LIMIT'), false)
  assert.equal(frame.includes('DEFAULT_CONTEXT_LIMIT'), false)
  const roundsSource = readFileSync(resolve(import.meta.dirname, 'data/usage-rounds.ts'), 'utf8')
  assert.ok(roundsSource.includes('export type ContextTier = BotContextHealth'))
  assert.ok(roundsSource.includes('return botContextHealth(context, limit)'))
})

test('PR1: autoscale visual nas barras do card/subcard mantendo cor sobre effectiveCap e detalhes #N/BRT', () => {
  const chartFn = frame.slice(frame.indexOf('function botChartHtml'), frame.indexOf('function botsLegendHtml'))
  assert.ok(chartFn.includes('const visualMax = Math.max(...barModels.map((bar) => Math.max(0, bar.context)), 1)'))
  assert.ok(chartFn.includes('(total / visualMax) * 100'))
  assert.ok(chartFn.includes('const health = botContextHealth(total, effectiveCap)'))
  assert.ok(chartFn.includes('bot-bar-col ctx-bar-${health}'))
  assert.ok(chartFn.includes('data-ctx-tier="${health}"'))
  assert.ok(chartFn.includes('data-round="${roundNumber}"'))
  assert.ok(chartFn.includes('formatBaseDeltaRoundTooltip(bot.name, bar, round, effectiveCap'))
  assert.ok(chartFn.includes('formatCapLabel(effectiveCap)'))
  assert.equal(frame.includes('function botHbarHtml'), false)
  assert.equal(frame.includes('bot-hbar-wrap'), false)
  for (const tone of ['green', 'yellow', 'orange', 'red']) {
    assert.ok(css.includes(`.bot-bar-col.ctx-bar-${tone} .bot-bar-stack`), `CSS deveria colorir barra ${tone}`)
  }
  const roundsSource = readFileSync(resolve(import.meta.dirname, 'data/usage-rounds.ts'), 'utf8')
  assert.ok(roundsSource.includes('`Rodada #${roundNumber}${when}`'))
  assert.ok(roundsSource.includes('↑ novo:'))
  assert.ok(roundsSource.includes('↻ cache:'))
  assert.ok(roundsSource.includes('↓ saída:'))
  assert.ok(roundsSource.includes('cache miss'))
  assert.ok(roundsSource.includes('ctx: '))
})

test('PR1: % cache hit aplica fórmula e guardas no card, subcard e Drawer (telemetria, 1ª rodada, parcial)', () => {
  const frameImports = frame.slice(0, frame.indexOf('const LIVE_LABEL'))
  assert.ok(frameImports.includes('cacheHitRate'))
  assert.ok(frameImports.includes('formatCacheHitLabel'))
  assert.ok(frameImports.includes('formatCacheHitTooltip'))
  const helper = frame.slice(frame.indexOf('function cacheHitPillHtml'), frame.indexOf('function botTokensPill'))
  assert.ok(helper.includes('formatCacheHitLabel(info)'))
  assert.ok(helper.includes('formatCacheHitTooltip(info, tokens, scopeLabel)'))
  assert.ok(helper.includes('cache-hit-pill'))
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(cardBlock.includes('cacheHitRate(bot.chatTokens'))
  assert.ok(cardBlock.includes('roundCount: series.total'))
  assert.ok(cardBlock.includes('telemetryAvailable: bot.chatTelemetryAvailable'))
  assert.ok(cardBlock.includes('afterContextBoundary: series.contextBoundary === true'))
  assert.ok(cardBlock.includes('cacheHitPillHtml('))
  const telemetryBlock = frame.slice(frame.indexOf('function workerTelemetryHtml'), frame.indexOf('function workerHostDiffers'))
  assert.ok(telemetryBlock.includes('cacheHitRate(tokens'))
  assert.ok(telemetryBlock.includes('roundCount: series.total'))
  assert.ok(telemetryBlock.includes('partial: worker.usage?.tokensPartial === true'))
  assert.ok(telemetryBlock.includes('${cacheHitHtml}'))
  const dispatchFn = frame.slice(frame.indexOf('function dispatchUsageHtml'), frame.indexOf('function drawerUsageSummaryHtml'))
  assert.ok(dispatchFn.includes('cacheHitRate(tokens'))
  assert.ok(dispatchFn.includes('partial: usage.tokensPartial === true'))
  const principalFn = frame.slice(frame.indexOf('function drawerPrincipalRowHtml'), frame.indexOf('function findActiveWorkerForDispatch'))
  assert.ok(principalFn.includes('cacheHitPillHtml('))
  assert.ok(principalFn.includes('partial: usage.tokensPartial === true'))
  const handoffFn = frame.slice(frame.indexOf('function drawerDelegatedSessionRow'), frame.indexOf('function drawerDelegatedSessionsHtml'))
  assert.ok(handoffFn.includes('partial: session.tokensPartial === true'))
  assert.ok(css.includes('.cache-hit-pill'))
  const roundsSource = readFileSync(resolve(import.meta.dirname, 'data/usage-rounds.ts'), 'utf8')
  assert.ok(roundsSource.includes('const denominator = input + cacheRead'))
  assert.ok(roundsSource.includes('const percent = (cacheRead / denominator) * 100'))
  assert.equal(roundsSource.includes('cacheRead + cacheWrite'), false)
  assert.equal(roundsSource.includes('input + cacheWrite'), false)
  assert.ok(roundsSource.includes('if (options.telemetryAvailable === false) return null'))
  assert.ok(roundsSource.includes('if (!Number.isFinite(rounds) || rounds <= 1) return null'))
})

test('cache hit: classe visual segue o percentual e não o estado parcial (96% parcial não é âmbar)', () => {
  const helper = frame.slice(frame.indexOf('function cacheHitPillHtml'), frame.indexOf('function botTokensPill'))
  assert.ok(helper.includes('cache-hit-pill is-${info.tone}'))
  assert.ok(helper.includes("' is-partial'"))
  assert.match(css, /\.cache-hit-pill\.is-ok\s*\{[^}]*color:\s*var\(--tf-ctx-ok-ink\)/s)
  assert.match(css, /\.cache-hit-pill\.is-ok\s*\{[^}]*background:\s*color-mix\(in srgb, var\(--tf-ctx-ok\)/s)
  assert.match(css, /\.cache-hit-pill\.is-warn\s*\{[^}]*color:\s*var\(--tf-needs-ink\)/s)
  assert.match(css, /\.cache-hit-pill\.is-bad\s*\{[^}]*color:\s*var\(--tf-ctx-bad-ink\)/s)
  assert.equal(/\.cache-hit-pill[^{]*is-partial[^{]*\{[^}]*--tf-needs/s.test(css), false)
})

test('PR1: Drawer com topo em 1 linha, menu ⋯ Backlog discreto e fechamento por clique fora/Esc preservado', () => {
  const drawerBlock = frame.slice(frame.indexOf('function renderDrawer'), frame.indexOf('function closeDrawer'))
  assert.ok(drawerBlock.includes('<button class="close" data-close-drawer="1" title="Fechar" aria-label="Fechar">✕</button>'))
  assert.ok(drawerBlock.includes('data-toggle-drawer-menu="1"'))
  assert.ok(drawerBlock.includes('aria-expanded="${drawerMenuOpen ? \'true\' : \'false\'}"'))
  assert.ok(drawerBlock.includes('class="inspector-menu" role="menu" data-dom-key="drawer-menu"${drawerMenuOpen ? \'\' : \' hidden\'}'))
  assert.ok(drawerBlock.includes('${backlogButton}'))
  assert.ok(frame.includes('drawerMenuOpen: false'))
  assert.match(css, /\.inspector-top\s*\{[^}]*flex-wrap:\s*nowrap;/s)
  assert.match(css, /\.inspector-actions\s*\{[^}]*flex-wrap:\s*wrap;/s)
  assert.match(css, /\.drawer \.close\s*\{[^}]*flex:\s*0 0 auto;/s)
  const drawerClick = frame.slice(frame.indexOf("drawer.addEventListener('click'"), frame.indexOf("backdrop.addEventListener('click'"))
  assert.ok(drawerClick.includes('data-toggle-drawer-menu'))
  assert.ok(drawerClick.includes('drawerMenuOpen = !drawerMenuOpen'))
  assert.ok(drawerClick.includes('if (target.dataset.backlogAction !== undefined) {'))
  assert.match(frame, /document\.addEventListener\('keydown', \(event\) => \{\s*if \(\(event as KeyboardEvent\)\.key !== 'Escape'\) return\s*if \(drawerMenuOpen\) \{/)
  assert.ok(frame.includes("const menuTarget = closestElementFromTarget(event.target, '.inspector-menu-wrap')"))
  const footer = frame.slice(frame.indexOf('function drawerFooter'), frame.indexOf('function dispatchNodeFor'))
  assert.ok(footer.includes('⎘ ${esc(strings.drawerCopySummary)}'))
  assert.equal(footer.includes('Copiar worker-show'), false)
})

test('PR1: EXECUÇÕES conta todos os blocos renderizados, ações ↗ à direita e modelo curto sem inventar', () => {
  const execBlock = frame.slice(frame.indexOf('function executionCountsLabel'), frame.indexOf('function drawerFooter'))
  assert.ok(execBlock.includes('Workers (${counts.workers})'))
  assert.ok(execBlock.includes('Bot principal (${counts.principal})'))
  assert.ok(execBlock.includes('Handoffs (${counts.handoffs})'))
  assert.ok(execBlock.includes('<span class="k">Execuções</span>'))
  assert.ok(execBlock.includes('executionHeadHtml({ workers: 0, principal: principalCount, handoffs: handoffCount })'))
  assert.equal(execBlock.includes('Execuções (${sessionCount})'), false)
  const rowBlock = frame.slice(frame.indexOf('function drawerExecutionRow'), frame.indexOf('function drawerExecutions'))
  assert.ok(rowBlock.includes('<span class="exec-actions">${openWorkspace}</span>'))
  const principalFn = frame.slice(frame.indexOf('function drawerPrincipalRowHtml'), frame.indexOf('function findActiveWorkerForDispatch'))
  assert.ok(principalFn.includes('<span class="exec-actions">${principalChatButton}</span>'))
  const handoffBlock = frame.slice(frame.indexOf('function drawerDelegatedSessionRow'), frame.indexOf('function drawerDelegatedSessionsHtml'))
  assert.ok(handoffBlock.includes('<span class="exec-actions">${chatButton}</span>'))
  assert.ok(css.includes('.exec-actions { grid-column: 5; justify-self: end;'))
  assert.ok(rowBlock.includes('const modelShort = resolvedModel.label'))
  assert.ok(rowBlock.includes('shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)'))
  assert.equal(rowBlock.includes('const modelShort = resolvedModel.short'), false)
  assert.ok(handoffBlock.includes('shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)'))
})

test('PR1: PRÓXIMO PASSO mapeia ctx via índice do Drawer com fallback curto e sem regex de PR', () => {
  const renderBlock = frame.slice(frame.indexOf('function renderDrawer'), frame.indexOf('function closeDrawer'))
  assert.ok(renderBlock.includes('const dispatchOrdinals = currentWorkerOrdinalIndexForItem(item)'))
  assert.ok(renderBlock.includes('humanizeDispatchText('))
  assert.ok(renderBlock.includes('dispatchOrdinals'))
  const builder = readModuleSource('data/graph-builder')
  assert.ok(builder.includes('function itemHasPrReference(item: RawItem): boolean {'))
  assert.ok(builder.includes('return Boolean(pr.url || pr.number != null || pr.state)'))
  assert.equal(/pull\\s\*request/i.test(builder), false)
  assert.equal(builder.includes('item.doneMeans ??') && builder.includes('PR(?='), false)
})

test('PR2 Estágio 1 bloco 1: bot ocioso compacto, expansão estável, Modo Foco e localStorage seguro', () => {
  assert.ok(frame.includes("const FOCUS_MODE_STORAGE_KEY = 'team-flow-cockpit:focus-mode:v1'"))
  assert.ok(frame.includes('function focusModeStorage'))
  assert.ok(frame.includes('function loadSavedFocusMode'))
  assert.ok(frame.includes('function saveFocusMode'))
  assert.ok(frame.includes('focusMode: loadSavedFocusMode()'))
  assert.ok(frame.includes('expandedIdleBots: new Set<string>()'))
  const storageBlock = frame.slice(frame.indexOf('function focusModeStorage'), frame.indexOf('interface PanelState'))
  assert.ok((storageBlock.match(/try \{/g) ?? []).length >= 3)
  assert.ok((storageBlock.match(/catch \{/g) ?? []).length >= 3)
  assert.ok(storageBlock.includes('storage.getItem(FOCUS_MODE_STORAGE_KEY)'))
  assert.ok(storageBlock.includes("storage.setItem(FOCUS_MODE_STORAGE_KEY, enabled ? '1' : '0')"))
  assert.ok(storageBlock.includes("typeof candidate.getItem !== 'function'"))
  assert.ok(storageBlock.includes('return null'))

  const idleBlock = frame.slice(frame.indexOf('function botHasActiveWorker'), frame.indexOf('function botCard(')) + '\n' + frame.slice(frame.indexOf('function botHomeIsClean'), frame.indexOf('function botContextColHtml'))
  assert.ok(idleBlock.includes('botHasActiveWorker(bot)'))
  assert.ok(idleBlock.includes('isBotWorking(bot)'))
  assert.ok(idleBlock.includes('botHomeIsClean(bot)'))
  assert.ok(idleBlock.includes('series.total ?? 0'))
  assert.ok(idleBlock.includes('series.lastContext ?? 0'))
  assert.ok(idleBlock.includes('hasTokenUsage(bot.chatTokens)'))
  assert.ok(idleBlock.includes('function botCompactCard'))
  assert.ok(idleBlock.includes('data-idle-compact="1"'))
  assert.ok(idleBlock.includes('data-toggle-idle-bot="${esc(bot.id)}"'))
  assert.ok(idleBlock.includes('avatarHtml(bot.avatar, bot.accentHex, bot.name, \'sm\')'))
  assert.ok(idleBlock.includes('const model = realBotModelText(bot)'))
  assert.ok(idleBlock.includes('const modelHtml = model'))
  assert.ok(idleBlock.includes('formatBrasiliaShortDateTime(lastAtMs)'))
  assert.ok(idleBlock.includes('último acesso'))
  assert.equal(idleBlock.includes('Home ↗'), false)
  assert.equal(idleBlock.includes('mini-btn bot-home'), false)
  assert.ok(idleBlock.includes('botHomeNameButton(bot, session)'))
  assert.ok(idleBlock.includes('${nameButton}'))
  assert.ok(idleBlock.includes('bot-drag-handle'))

  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(cardBlock.includes('const idleClean = isIdleCleanBot(bot)'))
  assert.ok(cardBlock.includes('const focusFullCard = focusBucket === \'running\' || focusBucket === \'pending\''))
  assert.ok(cardBlock.includes('if (idleClean && !focusFullCard && !expandedIdleBots.has(bot.id))'))
  assert.ok(cardBlock.includes('return botCompactCard(bot, hasSelectedBot, allowDrag, ownerLabel)'))
  assert.ok(cardBlock.includes('const focusPendingCollapseButton'))
  assert.ok(cardBlock.includes('const idleCollapseButton = idleClean'))
  assert.ok(cardBlock.includes('Recolher ▴'))
  assert.ok(cardBlock.includes('data-toggle-idle-bot="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('data-toggle-focus-pending="${esc(bot.id)}"'))
  assert.ok(cardBlock.includes('data-idle-expanded="${idleClean ? \'1\' : \'0\'}"'))

  const botsBlock = frame.slice(frame.indexOf('function botsSection'), frame.indexOf('function currentViewKey'))
  assert.ok(botsBlock.includes('partitionBotsForFocusMode(visible'))
  assert.ok(botsBlock.includes('formatFocusSectionSummary(focusPartition.counts, locale)'))
  assert.ok(botsBlock.includes('formatFocusRestDrawerSummary(resting, locale)'))
  assert.ok(botsBlock.includes('data-focus-rest-drawer="1"'))
  assert.ok(frame.includes('data-focus-pending-row='))
  assert.ok(frame.includes('bot-focus-pending-row'))
  assert.equal(botsBlock.includes('focus-hidden-count'), false)
  assert.equal(botsBlock.includes('hiddenByFocusCount'), false)
  assert.ok(frame.includes('function focusModeSwitchHtml'))
  assert.ok(frame.includes('role="switch"'))
  assert.ok(frame.includes('aria-checked='))
  assert.ok(frame.includes('data-toggle-focus-mode="1"'))
  assert.ok(frame.includes('data-dom-key="focus-toggle"'))
  assert.ok(frame.includes('focusToggleOn'))
  assert.ok(frame.includes('focusToggleOff'))
  assert.ok(botsBlock.includes('data-bot-order-mode="activity"'))
  assert.ok(botsBlock.includes('data-bot-order-mode="manual"'))

  const viewKeyBlock = frame.slice(frame.indexOf('function currentViewKey'), frame.indexOf('function patchTelemetryDom'))
  assert.ok(viewKeyBlock.includes('focusMode,'))
  assert.ok(viewKeyBlock.includes('[...expandedFocusPendingBots].sort(),'))
  assert.ok(viewKeyBlock.includes('focusRestDrawerOpen,'))
  assert.ok(viewKeyBlock.includes('[...expandedIdleBots].sort(),'))
  assert.equal(viewKeyBlock.includes('legendPopoverOpen,'), false)
  assert.equal(viewKeyBlock.includes('diagPopoverOpen,'), false)

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.ok(clickBlock.includes('[data-toggle-focus-mode]'))
  assert.ok(clickBlock.includes('[data-toggle-focus-pending]'))
  assert.ok(clickBlock.includes('[data-toggle-focus-rest-drawer]'))
  assert.ok(clickBlock.includes('[data-toggle-idle-bot]'))
  assert.ok(clickBlock.includes('focusMode = !focusMode'))
  assert.ok(clickBlock.includes('expandedFocusPendingBots.clear()'))
  assert.ok(clickBlock.includes('focusRestDrawerOpen = false'))
  assert.ok(clickBlock.includes('saveFocusMode(focusMode)'))
  assert.ok(clickBlock.includes('expandedIdleBots.has(botId)'))
  assert.ok(clickBlock.includes('expandedIdleBots.delete(botId)'))
  assert.ok(clickBlock.includes('expandedIdleBots.add(botId)'))

  assert.ok(css.includes('.bot-card-compact'))
  assert.ok(css.includes('.bot-compact-row'))
  assert.ok(css.includes('.bot-compact-toggle'))
  assert.ok(css.includes('.bot-compact-model'))
  assert.ok(css.includes('.bot-compact-last-access'))
  assert.equal(css.includes('.focus-toggle'), false)
  assert.equal(css.includes('.focus-hidden'), false)
  assert.ok(css.includes('.focus-switch'))
  assert.ok(css.includes('.focus-rest-drawer'))
  assert.ok(css.includes('.bot-focus-pending-row'))
  assert.ok(css.includes('.bot-focus-running'))
  assert.match(css, /@container\s+cockpit\s+\(max-width:\s*560px\)\s*\{\s*\.bots-grid\s*\{\s*grid-template-columns:\s*1fr;\s*\}\s*\}/s)
  assert.ok(css.includes('.bots-grid-mode-activity .bot-drag-handle { display: none; }'))
})

test('PR2 Estágio 1 bloco 2: metadados sem borda de pílula em linha única e pílulas só em estado/alerta', () => {
  const hostBlock = frame.slice(frame.indexOf('function hostPill'), frame.indexOf('function workerHostKind'))
  assert.ok(hostBlock.includes('class="bot-meta-text host-meta ${kind}"'))
  assert.equal(hostBlock.includes('class="pill host'), false)
  const emptyBlock = frame.slice(frame.indexOf('function botEmptyTelemetryTag'), frame.indexOf('function botRecencyTitle'))
  assert.ok(emptyBlock.includes('class="bot-meta-text bot-state-tag state-muted"'))
  assert.equal(emptyBlock.includes('class="pill bot-state-tag'), false)
  assert.ok(emptyBlock.includes('Home limpo · 0 rodadas'))
  assert.ok(emptyBlock.includes('sem telemetria local'))

  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.equal(cardBlock.includes('bot-linked'), false)
  assert.equal(cardBlock.includes('GitHub'), false)
  assert.equal(cardBlock.includes('class="pill conn"'), false)
  assert.ok(cardBlock.includes('class="bot-meta-text bot-items pa-items-tag"'))
  assert.equal(cardBlock.includes('class="pill bot-items"'), false)
  assert.ok(cardBlock.includes('class="bot-meta-text bot-recency bot-recency-${recency.tone}"'))
  assert.equal(cardBlock.includes('class="pill bot-recency'), false)
  const scopeBlock = frame.slice(frame.indexOf('function botScopePill'), frame.indexOf('function botHomeLivePill'))
  assert.ok(scopeBlock.includes('class="bot-meta-text bot-scope-fixed bot-scope-count"'))
  assert.equal(scopeBlock.includes('class="pill bot-scope-fixed'), false)
  assert.equal(scopeBlock.includes('Somente Home'), false)
  const cacheBlock = frame.slice(frame.indexOf('function cacheHitPillHtml'), frame.indexOf('function botTokensPill'))
  assert.ok(cacheBlock.includes('bot-meta-text cache-hit-pill'))
  assert.equal(cacheBlock.includes('pill cache-hit-pill'), false)
  assert.ok(frame.includes('botContextRingHtml(bot, contextRing, contextTitle)'))
  assert.ok(frame.includes('botContextTitle(bot, effectiveCap)'))
  assert.ok(frame.includes('botMissBadge(bot.chatRounds)'))
  assert.ok(frame.includes('class="pill ctx-pill ctx-tone-${health}"'))
  assert.ok(frame.includes('class="pill miss-alert"'))
  assert.ok(cardBlock.includes('avatarHtml(bot.avatar, bot.accentHex, bot.name, \'sm\')'))
  assert.ok(frame.includes('engineIconTag(rawAgent)'))
  assert.ok(cardBlock.includes('providerBadge'))

  assert.match(css, /\.bot-meta-row\s*\{[^}]*flex-wrap:\s*wrap;[^}]*overflow:\s*visible;/s)
  assert.match(css, /\.bot-meta-text\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent;[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*anywhere;/s)
  assert.equal(/\.bot-meta-row\s*\{[^}]*flex-wrap:\s*nowrap;/s.test(css), false)
  assert.equal(/\.bot-meta-row\s*\{[^}]*overflow:\s*hidden;/s.test(css), false)
  assert.match(css, /\.bot-recency\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent;/s)
  assert.match(css, /\.bot-tokens\s*\{[^}]*border-radius:\s*0;[^}]*background:\s*transparent;[^}]*border:\s*0;/s)
  assert.match(css, /\.cache-hit-pill\.is-ok\s*\{[^}]*border:\s*1px solid/s)
  assert.match(css, /\.cache-hit-pill\.is-warn\s*\{[^}]*border:\s*1px solid/s)
  assert.match(css, /\.cache-hit-pill\.is-bad\s*\{[^}]*border:\s*1px solid/s)
  assert.match(css, /\.bot-provider-badge\s*\{[^}]*padding:\s*2px 7px;[^}]*border-radius:\s*6px;[^}]*font-size:\s*10\.5px;[^}]*line-height:\s*1\.35;/s)
  for (const tone of ['green', 'yellow', 'orange', 'red']) {
    assert.ok(css.includes(`.ctx-pill.ctx-tone-${tone}`))
  }
})

test('PR2 Estágio 1 bloco 3 / Item 157: header separa status e host com contadores globais e hostFilter independente', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.ok(topBlock.includes('const orderedBots = applyBotOrder(snap.bots, customBotOrder)'))
  assert.ok(topBlock.includes('const scopedBots = botsInScope(orderedBots)'))
  assert.ok(topBlock.includes('const globalHostOptions = buildHostFilterOptions(orderedBots, orderedBots)'))
  assert.ok(topBlock.includes('const localCount = globalHostOptions.localCount'))
  assert.ok(topBlock.includes('const sshCount = globalHostOptions.sshCount'))
  assert.equal(topBlock.includes('buildHostFilterOptions(scopedBots'), false)
  assert.ok(topBlock.includes("chip('local', 'host-local', localCount"))
  assert.ok(topBlock.includes("chip('ssh', 'host-ssh', sshCount"))
  assert.ok(topBlock.includes('tac-chip-group tac-chip-group-status'))
  assert.ok(topBlock.includes('tac-chip-group tac-chip-group-host'))
  assert.ok(topBlock.indexOf('tac-chip-group-host') < topBlock.indexOf('tac-chip-group-status'))
  assert.ok(topBlock.includes('data-host-chip="${key}"'))
  assert.ok(topBlock.includes('isHostChipActive(key)'))
  const scopeBlock = frame.slice(frame.indexOf('function botsInScope'), frame.indexOf('function botFilterLabel'))
  assert.equal(scopeBlock.includes('botMatchesHostQuickFilter'), false)
  assert.equal(scopeBlock.includes("quickFilter === 'local'"), false)
  const contextBlock = frame.slice(frame.indexOf('function botsFilterContext'), frame.indexOf('function botsSection'))
  assert.ok(contextBlock.includes('filterBotsByHost(scopedBots, hostFilter)'))
  assert.ok(contextBlock.includes('buildHostFilterOptions(orderedBots, scopedBots)'))
  assert.match(css, /\.tac-chip-group\s*\{[^}]*display:\s*inline-flex;[^}]*flex-wrap:\s*nowrap;/s)
  assert.match(css, /\.tac-chip-group-host\s*\{[^}]*border-left:\s*1px solid/s)
  assert.equal(css.includes('.tac-sep'), false)
  assert.equal(frame.includes('tac-sep'), false)
})

test('Item 187: rodapé ? Legenda/Diagnóstico removido sem faixa vazia e filtros preservados', () => {
  assert.equal(frame.includes('legendPopoverOpen'), false)
  assert.equal(frame.includes('diagPopoverOpen'), false)
  assert.equal(frame.includes('function legendPopoverHtml'), false)
  assert.equal(frame.includes('function legend('), false)
  assert.equal(frame.includes('function diagFooterHtml'), false)
  assert.equal(frame.includes('diag-footer'), false)
  assert.equal(frame.includes('footer-bar'), false)
  assert.equal(frame.includes('data-toggle-legend'), false)
  assert.equal(frame.includes('data-toggle-diag'), false)
  assert.equal(frame.includes('? Legenda'), false)
  assert.equal(frame.includes('renderDiagnosticsPopoverHtml'), false)

  const renderBlock = frame.slice(frame.indexOf('function render()'), frame.indexOf('type InspectorIconName'))
  assert.equal(renderBlock.includes('${legend(snap)}'), false)
  assert.equal(renderBlock.includes('diagFooterHtml'), false)
  assert.ok(renderBlock.includes('${topBar(snap)}'))
  assert.ok(renderBlock.includes('${bodyHtml}'))
  assert.equal(renderBlock.includes('noticeLines'), false)

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"), frame.indexOf('function emptyMemorySide'))
  assert.ok(clickBlock.includes('[data-quick]'))
  assert.ok(clickBlock.includes('[data-filter]'))

  const docClickStart = frame.indexOf("document.addEventListener('click'")
  const docClickBlock = frame.slice(docClickStart, frame.indexOf("root.addEventListener('click'", docClickStart))
  assert.equal(docClickBlock.includes('legend-popover'), false)
  assert.equal(docClickBlock.includes('diag-popover'), false)
  assert.ok(docClickBlock.includes('#tac-sys-popover'))
  assert.equal((docClickBlock.match(/render\(\)/g) ?? []).length, 1)

  const escapeStart = frame.indexOf("document.addEventListener('keydown'")
  const escapeBlock = frame.slice(escapeStart, frame.indexOf("document.addEventListener('click'", escapeStart))
  assert.equal(escapeBlock.includes('legendPopoverOpen'), false)
  assert.equal(escapeBlock.includes('diagPopoverOpen'), false)
  assert.ok(escapeBlock.includes('closeSysPopover()'))
  const keydownBlock = frame.slice(
    frame.indexOf("root.addEventListener('keydown'"),
    frame.indexOf('const SYS_POPOVER_CLOSED')
  )
  assert.equal(keydownBlock.includes('[data-toggle-legend]'), false)
  assert.equal(keydownBlock.includes('[data-toggle-diag]'), false)

  assert.equal(css.includes('.footer-bar'), false)
  assert.equal(css.includes('.footer-btn'), false)
  assert.equal(css.includes('.legend-popover'), false)
  assert.equal(css.includes('.diag-popover'), false)
  assert.equal(css.includes('.diag-footer'), false)
})

test('Atividade: badges semânticos, atores separados, contagens nas pills e chevron com contraste', () => {
  assert.ok(frame.includes('activityBadgeLabel(event)'))
  assert.ok(frame.includes('activityBadgeTone(event)'))
  assert.ok(frame.includes('activityActorParts(event)'))
  assert.ok(frame.includes('actorParts.targetTruncatable'))
  assert.ok(frame.includes("'act-actors act-actors-target-long'"))
  assert.ok(frame.includes('<span class="${actorsClass}" title="${esc(actors)}">${actorsHtml}</span>'))
  assert.equal(frame.includes('<span class="act-actors act-actors-target-long" title'), false)
  assert.ok(frame.includes('countActivityFilters(snap.activityFeed)'))
  assert.ok(frame.includes('<span class="act-badge act-${esc(tone)}">${esc(badgeLabel)}</span>'))
  assert.ok(frame.includes('<span class="act-actor-from">${esc(actorParts.actor)}</span>'))
  assert.ok(frame.includes('<span class="act-actor-to">→ ${esc(actorParts.target)}</span>'))
  assert.ok(frame.includes('data-activity-count="${count}"'))
  assert.ok(frame.includes('aria-label="${esc(`${option.label} (${count})`)}"'))
  assert.equal(frame.includes('activityEventTone(event.category)'), false)
  assert.equal(frame.includes('activityKindLabel(event.kind)'), false)

  const actorsRule = /\.act-actors\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(actorsRule.includes('display: inline-flex;'))
  assert.ok(actorsRule.includes('align-items: baseline;'))
  assert.ok(actorsRule.includes('min-width: 0;'))
  assert.ok(actorsRule.includes('max-width: 58%;'))
  assert.ok(actorsRule.includes('overflow: hidden;'))
  assert.equal(actorsRule.includes('max-width: 32%'), false)
  const actorFromRule = /\.act-actor-from\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(actorFromRule.includes('flex: 0 1 auto;'))
  assert.ok(actorFromRule.includes('min-width: 0;'))
  assert.ok(actorFromRule.includes('overflow: hidden;'))
  assert.ok(actorFromRule.includes('text-overflow: ellipsis;'))
  assert.ok(actorFromRule.includes('white-space: nowrap;'))
  const actorToRule = /\.act-actor-to\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(actorToRule.includes('flex-shrink: 0;'))
  assert.ok(actorToRule.includes('white-space: nowrap;'))
  const longFromRule =
    /\.act-actors-target-long\s+\.act-actor-from\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(longFromRule.includes('flex-shrink: 0;'))
  assert.ok(longFromRule.includes('white-space: nowrap;'))
  const longToRule =
    /\.act-actors-target-long\s+\.act-actor-to\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(longToRule.includes('flex: 0 1 auto;'))
  assert.ok(longToRule.includes('min-width: 0;'))
  assert.ok(longToRule.includes('overflow: hidden;'))
  assert.ok(longToRule.includes('text-overflow: ellipsis;'))
  assert.ok(longToRule.includes('white-space: nowrap;'))
  const headRule = /\.act-row-head\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.ok(headRule.includes('display: flex;'))
  assert.ok(headRule.includes('align-items: center;'))
  assert.ok(headRule.includes('min-width: 0;'))
  assert.ok(headRule.includes('overflow: hidden;'))
  const summaryRule = /\.act-summary\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.match(summaryRule, /flex:\s*1 1 /)
  assert.ok(summaryRule.includes('min-width: 0;'))
  assert.ok(summaryRule.includes('overflow: hidden;'))
  assert.ok(summaryRule.includes('text-overflow: ellipsis;'))
  assert.ok(summaryRule.includes('white-space: nowrap;'))

  for (const tone of ['handoff', 'done', 'canceled', 'error', 'question', 'reply']) {
    assert.match(css, new RegExp(`--tf-act-${tone}:\\s*#[0-9a-fA-F]{6};`))
    assert.match(
      css,
      new RegExp(
        `--tf-act-${tone}-ink:\\s*color-mix\\(in srgb, var\\(--tf-act-${tone}\\) [^;]*var\\(--tf-fg\\)\\);`
      )
    )
    assert.match(css, new RegExp(`\\.act-badge\\.act-${tone}\\s*\\{[^}]*var\\(--tf-act-${tone}-ink`))
  }
  for (const cls of ['worker', 'item', 'neutral']) {
    assert.match(css, new RegExp(`\\.act-badge\\.act-${cls}\\s*\\{`))
  }
  assert.match(css, /\.act-filter::after\s*\{[^}]*content:\s*" \(" attr\(data-activity-count\) "\)";/s)
  const caretRule = /\.act-caret\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
  assert.match(caretRule, /color:\s*color-mix\(in srgb, var\(--tf-fg\)/)
  assert.match(
    css,
    /\.act-row-link:hover \.act-caret,\s*\.act-row-expanded \.act-caret\s*\{[^}]*color:\s*var\(--tf-fg\);/s
  )
})
