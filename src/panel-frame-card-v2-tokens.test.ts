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

test('Card v2: chip only-icon do agente usa PNG oficial/glifo neutro e não exibe texto de provedor', () => {
  const symbolBlock = frame.slice(
    frame.indexOf('function engineShortPill'),
    frame.indexOf('function botModelPill')
  )
  assert.ok(symbolBlock.includes('class="pill sym"'))
  assert.ok(symbolBlock.includes('agentIconFor(raw || bot.agent)'))
  assert.ok(symbolBlock.includes('<img src="${esc(assetUrl(src))}" alt=""'))
  assert.ok(symbolBlock.includes('class="sym-fallback"') && symbolBlock.includes('⚙'))
  assert.equal(symbolBlock.includes('engineLabel('), false)
  assert.equal(symbolBlock.includes('engineIconTag('), false)
  assert.equal(symbolBlock.includes('oc">'), false)
  assert.equal(symbolBlock.includes('ag">'), false)
  assert.ok(symbolBlock.includes('title="${esc(title)}"'))
  assert.equal(agentIconFor('opencode'), 'assets/agent-icons/opencode.png')
  assert.equal(agentIconFor('claude'), 'assets/agent-icons/openclaude.png')
  assert.equal(agentIconFor('copilot'), 'assets/agent-icons/copilot.png')
  assert.equal(agentIconFor('cursor'), 'assets/agent-icons/cursor.png')
  assert.equal(agentIconFor('gemini'), 'assets/agent-icons/gemini.png')
  assert.equal(agentIconFor('antigravity'), 'assets/agent-icons/antigravity.png')
  assert.equal(agentIconFor('grok'), 'assets/agent-icons/grok.png')
  assert.equal(agentIconFor('kimi'), 'assets/agent-icons/kimi.png')
  assert.equal(agentIconFor('agente-desconhecido'), null)
  const threadBlock = frame.slice(
    frame.indexOf('function workerThread'),
    frame.indexOf('function botCountSummary')
  )
  assert.ok(threadBlock.includes('worker-icon-fallback'))
  assert.ok(css.includes('.worker-icon-fallback'))
  assert.match(
    css,
    /\.pill\.sym\s*\{[^}]*width:\s*28px;[^}]*height:\s*28px;[^}]*border-radius:\s*50%;[^}]*background:\s*#e6ebf0;[^}]*border:\s*1px solid #5a6570;/s
  )
  assert.match(
    css,
    /\.pill\.sym img\s*\{[^}]*width:\s*17px;[^}]*height:\s*17px;[^}]*object-fit:\s*contain;/s
  )
})

test('Card v2: modelo curto v4.1 Flash/v4 Pro no card e na linha e id desconhecido mantém id cru', () => {
  const modelBlock = frame.slice(
    frame.indexOf('function botModelPill'),
    frame.indexOf('function botEffortPill')
  )
  assert.ok(modelBlock.includes('const display = shortModelDisplayName(model) || model'))
  assert.ok(modelBlock.includes('esc(display)'))
  const displayBlock = frame.slice(
    frame.indexOf('function workerModelDisplay'),
    frame.indexOf('function workerModelHtml')
  )
  assert.ok(displayBlock.includes('const mapped = shortModelDisplayName(compact)'))
  assert.ok(
    displayBlock.includes(
      'mapped || (isHomeSession(worker) ? compact : shortModelName(compact) || compact)'
    )
  )
  const helpers = readModuleSource('data/view-helpers')
  assert.ok(helpers.includes("'deepseek-v4.1-flash': 'v4.1 Flash'"))
  assert.ok(helpers.includes("'deepseek-v4-pro': 'v4 Pro'"))
  assert.ok(helpers.includes('export function shortModelDisplayName'))
})

test('Card v2: pill de esforço neutra/vermelha no card e mini pill na linha, oculta sem dado', () => {
  const effortBlock = frame.slice(
    frame.indexOf('function effortPillTitle'),
    frame.indexOf('function statusPill')
  )
  assert.ok(effortBlock.includes('const effort = classifyEffort(bot.effort)'))
  assert.ok(effortBlock.includes("if (!effort) return ''"))
  assert.ok(effortBlock.includes('class="pill eff-neutral pa-effort"'))
  assert.ok(effortBlock.includes('class="pill eff-warn pa-effort"'))
  assert.ok(effortBlock.includes('EFFORT_WARN_SVG'))
  assert.ok(effortBlock.includes('bot.effortSource'))
  assert.equal(effortBlock.includes('eff-ok'), false)
  const miniBlock = frame.slice(
    frame.indexOf('function effortMiniPillHtml'),
    frame.indexOf('function workerModelHtml')
  )
  assert.ok(miniBlock.includes('const info = classifyEffort(effort)'))
  assert.ok(miniBlock.includes("if (!info) return ''"))
  assert.ok(miniBlock.includes('class="mini-neutral"'))
  assert.ok(miniBlock.includes('class="mini-warn"'))
  assert.ok(miniBlock.includes('effortSource'))
  assert.equal(miniBlock.includes('mini-ok'), false)
  const htmlBlock = frame.slice(
    frame.indexOf('function workerModelHtml'),
    frame.indexOf('function workerHostDiffers')
  )
  assert.ok(htmlBlock.includes('effortMiniPillHtml(worker.effort, worker.effortSource)'))
  assert.ok(htmlBlock.includes('class="thread-model-group"'))
  assert.ok(frame.includes('class="pill eff-warn pa-effort"') && frame.includes('EFFORT_WARN_SVG'))
  assert.ok(frame.includes('viewBox="0 0 16 16" fill="currentColor"'))
  assert.equal(frame.includes('launchEffort'), false)
  assert.equal(css.includes('.pill.eff-ok'), false)
  assert.equal(css.includes('.mini-ok'), false)
  assert.match(
    css,
    /\.pill\.eff-neutral\s*\{[^}]*border:\s*1px solid #55606b;[^}]*color:\s*#c9d1d9;[^}]*background:\s*#151a1f;[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;[^}]*letter-spacing:\s*\.4px;[^}]*text-transform:\s*uppercase;/s
  )
  assert.match(
    css,
    /\.pill\.eff-warn\s*\{[^}]*border:\s*1px solid #e03131;[^}]*color:\s*#ff7b7b;[^}]*background:\s*#2a1213;[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;[^}]*letter-spacing:\s*\.4px;[^}]*text-transform:\s*uppercase;/s
  )
  assert.match(css, /\.pill\.eff-warn svg\s*\{[^}]*width:\s*10px;[^}]*height:\s*10px;/s)
  assert.match(
    css,
    /\.mini-neutral\s*\{[^}]*border:\s*1px solid #6b7480;[^}]*color:\s*#c9d1d9;[^}]*background:\s*#151a1f;[^}]*border-radius:\s*999px;[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;[^}]*letter-spacing:\s*\.4px;[^}]*text-transform:\s*uppercase;/s
  )
  assert.match(
    css,
    /\.mini-warn\s*\{[^}]*border:\s*1px solid #e03131;[^}]*color:\s*#ff7b7b;[^}]*background:\s*#2a1213;[^}]*border-radius:\s*999px;[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;[^}]*letter-spacing:\s*\.4px;[^}]*text-transform:\s*uppercase;[^}]*gap:\s*4px;[^}]*flex:\s*0 0 auto;/s
  )
  assert.match(css, /\.mini-warn svg\s*\{[^}]*width:\s*10px;[^}]*height:\s*10px;/s)
})

test('Card v2: esforço DEFAULT cru e valor efetivo com effortSource default usam pill neutra e tooltip de padrão', () => {
  const helpers = readModuleSource('data/view-helpers')
  assert.ok(helpers.includes("value === 'default'"))
  assert.ok(helpers.includes("tone: 'neutral'"))
  const titleBlock = frame.slice(
    frame.indexOf('function effortPillTitle'),
    frame.indexOf('function botEffortPill')
  )
  assert.ok(titleBlock.includes("source === 'default'"))
  assert.ok(titleBlock.includes('(padrão do modelo)'))
  assert.ok(titleBlock.includes('abaixo do esperado'))
  assert.ok(frame.includes('effortPillTitle(effort, bot.effortSource)'))
  assert.ok(frame.includes('effortPillTitle(info, effortSource)'))
  assert.ok(css.includes('.pill.eff-neutral'))
  assert.ok(css.includes('.mini-neutral'))
})

test('Card v2 Opção C: ferramenta do worker em linha própria abaixo do modelo+esforço, sem encavalamento', () => {
  const threadBlock = frame.slice(
    frame.indexOf('function workerThread'),
    frame.indexOf('function botCountSummary')
  )
  assert.ok(threadBlock.includes('const headToolLineHtml = headToolHtml'))
  assert.ok(threadBlock.includes('<div class="thread-tool-line">${headToolHtml}</div>'))
  assert.ok(threadBlock.includes('<div class="thread-row thread-row-3">'))
  assert.ok(threadBlock.includes('const row3ToolHtml = isSession ? \'\' : headToolLineHtml'))
  assert.ok(threadBlock.includes('${workerModelHtml(worker)}'))
  assert.ok(threadBlock.includes('${row3ToolHtml}'))
  assert.equal(threadBlock.includes('${workerModelHtml(worker)}${headToolHtml}'), false)
  assert.ok(threadBlock.includes('thread-subline-session') === false)
  assert.match(
    css,
    /\.thread-tool-line\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*margin-top:\s*0;[^}]*overflow:\s*hidden;/s
  )
  assert.match(
    css,
    /\.thread-tool-line\s+\.thread-head-tool\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s
  )
  assert.match(
    css,
    /\.thread-row-3 \.thread-tool-line\s*\{[^}]*flex:\s*1 1 0;[^}]*min-width:\s*0;[^}]*margin-top:\s*0;[^}]*overflow:\s*hidden;/s
  )
  assert.match(
    css,
    /\.thread-row-3 \.thread-model-group\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;/s
  )
  assert.match(
    css,
    /\.thread-row-3 \.thread-model\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*none;/s
  )
  assert.equal(css.includes('.thread-subline'), false)
  assert.match(
    css,
    /\.tool-pill\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s
  )
  assert.match(css, /\.mini-neutral\s*\{[^}]*flex:\s*0 0 auto;/s)
  assert.match(css, /\.mini-warn\s*\{[^}]*flex:\s*0 0 auto;/s)
})

test('Opção B: card do bot usa pílula de tokens com separadores, ctx por teto real, barras e sem 250k/escala comum', () => {
  const tokensFn = frame.slice(
    frame.indexOf('function botTokensPill'),
    frame.indexOf('function botContextHealthLabel')
  )
  assert.ok(tokensFn.includes('botTokenUsageParts(tokens)'))
  assert.ok(tokensFn.includes('bot-tokens'))
  assert.ok(tokensFn.includes('Tokens acumulados da sessão ${scopeLabel} atual'))
  assert.equal(tokensFn.includes('formatTokenUsageWithCache'), false)
  const barsFn = frame.slice(
    frame.indexOf('function roundBarsHtml'),
    frame.indexOf('function botScopeLabel')
  )
  assert.ok(barsFn.includes('class="rounds-bars ${kind}"'))
  assert.ok(barsFn.includes('class="rr-bar${borderClass}"'))
  assert.ok(barsFn.includes('rr-bar-new'))
  assert.ok(barsFn.includes('formatRoundTooltip'))
  assert.ok(barsFn.includes('ctx-border-'))
  assert.ok(barsFn.includes('formatBrasiliaHourMinute(round.atMs)'))
  assert.ok(barsFn.includes('role="img"'))
  const ringFn = frame.slice(
    frame.indexOf('function botContextRingHtml'),
    frame.indexOf('function botMissBadge')
  )
  assert.ok(ringFn.includes('contextRingToneClass(ring.tier)'))
  assert.ok(ringFn.includes('contextRingDashArray(ring)'))
  assert.ok(ringFn.includes('bot-ctx-ring-progress'))
  assert.ok(ringFn.includes('bot-ctx-ring-val'))
  assert.ok(ringFn.includes('data-ctx-ring="${esc(bot.id)}"'))
  assert.ok(ringFn.includes('data-ctx-tier="${ring.tier ?? \'neutral\'}"'))
  assert.ok(ringFn.includes('data-ctx-has-data="${ring.hasData ? \'1\' : \'0\'}"'))
  assert.equal(ringFn.includes('ctx-recycle'), false)
  assert.equal(ringFn.includes('BOT_CONTEXT_ORANGE_TOKENS'), false)
  assert.equal(ringFn.includes('reciclar'), false)
  assert.equal(ringFn.includes('250k'), false)
  const threadTelemetryFn = frame.slice(
    frame.indexOf('function workerTelemetryHtml'),
    frame.indexOf('function workerHostDiffers')
  )
  assert.ok(threadTelemetryFn.includes('formatBotContextSummary(lastContext, cap)'))
  assert.ok(threadTelemetryFn.includes('botContextHealth(lastContext, cap)'))
  assert.ok(threadTelemetryFn.includes('ctx-tone-${health}'))
  assert.ok(threadTelemetryFn.includes('ctx-k'))
  assert.equal(frame.includes('function botHbarHtml'), false)
  assert.equal(frame.includes('bot-hbar-wrap'), false)
  const chartFn = frame.slice(
    frame.indexOf('function botChartHtml'),
    frame.indexOf('function botsLegendHtml')
  )
  assert.ok(chartFn.includes('bot-chart-area'))
  assert.ok(chartFn.includes('formatCapLabel(effectiveCap)'))
  assert.equal(chartFn.includes('bot-ref-line'), false)
  assert.equal(chartFn.includes('bot-ref-tag'), false)
  assert.equal(chartFn.includes('escala comum'), false)
  assert.equal(chartFn.includes('bot-chart-meta'), false)
  assert.ok(chartFn.includes('bot-seg-miss'))
  assert.ok(chartFn.includes('bot-seg-base'))
  assert.ok(chartFn.includes('bot-seg-delta'))
  assert.ok(chartFn.includes('formatBaseDeltaRoundTooltip'))
  assert.ok(chartFn.includes('cacheMiss'))
  assert.ok(chartFn.includes('firstTurn: roundNumber === 1'))
  assert.ok(chartFn.includes('formatRoundCount(series.total)'))
  assert.ok(chartFn.includes('med ${esc(formatRoundToken(series.medianContext))}'))
  assert.ok(chartFn.includes('pico ${esc(formatRoundToken(series.peakContext))}'))
  assert.ok(chartFn.includes('últimas ${shown}'))
  assert.ok(chartFn.includes('formatBrasiliaShortDateTime(round.atMs)'))
  assert.ok(chartFn.includes('${botsLegendHtml(true)}'))
  const legendFn = frame.slice(
    frame.indexOf('function botsLegendHtml'),
    frame.indexOf('function statusPill')
  )
  assert.ok(legendFn.includes('base'))
  assert.ok(legendFn.includes('+Δ novo'))
  assert.ok(legendFn.includes('cache miss'))
  assert.ok(legendFn.includes('bot-swatch base'))
  assert.ok(legendFn.includes('bot-swatch miss'))
  assert.equal(legendFn.includes('alerta 250k'), false)
  assert.equal(legendFn.includes('bot-swatch ref'), false)
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(frame.includes('botEffectiveContextCap(bot)'))
  assert.ok(cardBlock.includes('buildContextRingModel(bot.chatRounds, effectiveCap)'))
  assert.ok(frame.includes('botContextRingHtml(bot, contextRing, contextTitle)'))
  assert.ok(frame.includes('pa-ctx-readout'))
  assert.equal(cardBlock.includes('botContextPill'), false)
  assert.equal(cardBlock.includes('botModelCapPill'), false)
  assert.equal(cardBlock.includes('model-cap'), false)
  assert.equal(cardBlock.includes('showRealWindow'), false)
  assert.equal(cardBlock.includes('botHbarHtml(lastContext, effectiveCap, health, recency.stale)'), false)
  assert.ok(cardBlock.includes('botChartHtml(bot, series, effectiveCap, recency.stale, {'))
  assert.ok(cardBlock.includes('botEmptyTelemetryTag(bot)'))
  assert.ok(frame.includes('botMissBadge(bot.chatRounds)'))
  const botsSectionBlock = frame.slice(frame.indexOf('function botsSection'), frame.indexOf('function currentViewKey'))
  assert.equal(botsSectionBlock.includes('botsLegendHtml'), false)
  assert.equal(botsSectionBlock.includes('contextLimit'), false)
  assert.equal(botsSectionBlock.includes('chartScale'), false)
  assert.equal(botsSectionBlock.includes('computeSharedChartScale'), false)
  assert.equal(botsSectionBlock.includes('bots-scale-caption'), false)
  assert.equal(frame.includes('contextLimitControlHtml'), false)
  assert.equal(frame.includes('CTX PADRÃO'), false)
  assert.equal(frame.includes('data-context-limit'), false)
  assert.equal(frame.includes('CONTEXT_LIMIT_OPTIONS'), false)
  assert.equal(frame.includes('loadSavedContextLimit'), false)
  assert.equal(frame.includes('saveContextLimit'), false)
  assert.equal(frame.includes('let contextLimit'), false)
  assert.equal(frame.includes('250k'), false)
  assert.equal(frame.includes('150k'), false)
  assert.equal(frame.includes('reciclar'), false)
  assert.equal(frame.includes('escala comum'), false)
  assert.equal(frame.includes('botContextHealthLabel(health)'), true)
  assert.match(frame, /function botContextHealthLabel\(health: BotContextHealth\): string \{[\s\S]*?if \(health === 'red'\) return 'crítico'[\s\S]*?if \(health === 'orange'\) return 'alerta'[\s\S]*?if \(health === 'yellow'\) return 'atenção'/)
  assert.ok(css.includes('--tf-token-cache: #b39bfa;'))
  assert.ok(css.includes('--tf-token-new: #5aa7ff;'))
  assert.ok(css.includes('--tf-ctx-yellow: #fbbf24;'))
  assert.ok(css.includes('--tf-ctx-orange: #fb923c;'))
  assert.match(css, /\.ctx-pill\.ctx-tone-green\s*\{[^}]*color:\s*var\(--tf-ctx-ok-ink\)/s)
  assert.match(css, /\.ctx-pill\.ctx-tone-yellow\s*\{[^}]*color:\s*var\(--tf-ctx-yellow-ink\)/s)
  assert.match(css, /\.ctx-pill\.ctx-tone-orange\s*\{[^}]*color:\s*var\(--tf-ctx-orange-ink\)/s)
  assert.match(css, /\.ctx-pill\.ctx-tone-red\s*\{[^}]*color:\s*var\(--tf-ctx-bad-ink\)/s)
  assert.equal(css.includes('.ctx-fill-red'), false)
  assert.ok(css.includes('.bot-seg-miss'))
  assert.ok(css.includes('--tf-ctx-bar-miss: var(--tf-token-miss);'))
  assert.equal(css.includes('.bot-scale-tag'), false)
  assert.equal(css.includes('.bot-ref-line'), false)
  assert.equal(css.includes('.bot-hbar-mark'), false)
  assert.equal(css.includes('.bot-hbar-wrap'), false)
  assert.equal(css.includes('.bot-hbar-label'), false)
  assert.equal(css.includes('.ctx-recycle'), false)
  assert.equal(css.includes('.ctx-limit-seg'), false)
  assert.ok(css.includes('.bots-legend'))
  assert.ok(css.includes('.bot-provider-badge'))
  assert.ok(css.includes('.bot-tokens'))
  assert.ok(css.includes('.bot-metrics-dim'))
})

test('Rodada a rodada: worker do Drawer exibe barras, ♻, contagem e mediana/pico coloridos', () => {
  const dispatchBlock = frame.slice(
    frame.indexOf('function dispatchUsageHtml'),
    frame.indexOf('function drawerUsageSummaryHtml')
  )
  assert.ok(dispatchBlock.includes('const series = usage.rounds'))
  assert.ok(dispatchBlock.includes('formatTokenUsageWithCache(tokens)'))
  assert.ok(dispatchBlock.includes('formatRoundCount(series.total)'))
  assert.ok(dispatchBlock.includes('const workerCap = effectiveContextCap(workerContextLimit ?? usage.modelContextLimit)'))
  assert.ok(dispatchBlock.includes('roundBarsHtml(series, workerCap, DEFAULT_ROUND_BARS, \'worker\')'))
  assert.ok(dispatchBlock.includes('contextTier(series.medianContext, workerCap)'))
  assert.ok(dispatchBlock.includes('contextTier(series.peakContext, workerCap)'))
  assert.equal(dispatchBlock.includes('DEFAULT_CONTEXT_LIMIT'), false)
  const execRowBlock = frame.slice(
    frame.indexOf('function drawerExecutionRow'),
    frame.indexOf('function drawerExecutions')
  )
  assert.ok(execRowBlock.includes('activeWorker?.modelContextLimit'))
  assert.ok(execRowBlock.includes('node?.modelContextLimit ?? dispatchUsage?.modelContextLimit'))
  assert.ok(execRowBlock.includes('dispatchUsageHtml(dispatchUsage, workerContextLimit)'))
  assert.ok(dispatchBlock.includes('exec-rounds'))
  assert.ok(dispatchBlock.includes('rr-stats'))
  assert.ok(dispatchBlock.includes('mediana'))
  assert.ok(dispatchBlock.includes('pico'))
  assert.ok(dispatchBlock.includes('ctx-text-${medianTier}'))
  assert.ok(dispatchBlock.includes('ctx-text-${peakTier}'))
  assert.ok(dispatchBlock.includes('ctx-tone-${peakTier}'))
  assert.ok(dispatchBlock.includes('contextTierLabel(peakTier)'))
  assert.ok(dispatchBlock.includes('formatContextPercent(series.peakContext, workerCap)'))
  assert.equal(dispatchBlock.includes('contextLimit'), false)
  assert.ok(css.includes('.exec-rounds'))
  assert.ok(css.includes('.rr-stats'))
  assert.ok(css.includes('.rounds-bars.worker'))
})

test('Refresh preserva UI aberta: reconciliacao de DOM em root/drawer/popover e chaves estaveis', () => {
  const renderBlock = frame.slice(frame.indexOf('function render(): void'), frame.indexOf('type InspectorIconName'))
  assert.ok(renderBlock.includes('patchContainerHtml('))
  assert.equal(renderBlock.includes('root.innerHTML ='), false)
  assert.ok(renderBlock.includes('if (selectedItem !== null || selectedDoneItem !== null) renderDrawer()'))
  const drawerBlock = frame.slice(
    frame.indexOf('function renderDrawer'),
    frame.indexOf('function closeDrawer')
  )
  assert.ok(drawerBlock.includes('patchContainerHtml('))
  assert.equal(drawerBlock.includes('drawer.innerHTML ='), false)
  assert.ok(drawerBlock.includes('drawer.hidden = false'))
  const popoverBlock = frame.slice(
    frame.indexOf('function patchTelemetryDom'),
    frame.indexOf('function render(): void')
  )
  assert.ok(popoverBlock.includes('morphElement(popover, next)'))
  assert.ok(frame.includes('data-dom-key="bot:${esc(bot.id)}"'))
  assert.ok(frame.includes('data-dom-key="thread:${esc(worker.dispatchId)}"'))
  assert.ok(frame.includes('data-dom-key="thread-body:${esc(worker.dispatchId)}"'))
  assert.ok(frame.includes('data-dom-key="thread-legend:${esc(worker.dispatchId)}"'))
  assert.ok(frame.includes('data-dom-key="thread-chart-panel:${esc(worker.dispatchId)}"'))
  assert.equal(frame.includes('data-dom-key="thread-telemetry:${esc(worker.dispatchId)}"'), false)
  assert.ok(frame.includes('data-dom-key="exec:${esc(id || \'unknown\')}"'))
  assert.ok(frame.includes('expandedThreads.has(worker.dispatchId)'))
  assert.ok(frame.includes('selectedItem = target.dataset.openItem'))
  assert.ok(frame.includes('boundHoverGrids.has(grid)'))
})

test('Item 121: Home sem subcard, 1 timer, status do item condicional, últimas só com total > 16 e hover de handoff', () => {
  const threadBlock = frame.slice(frame.indexOf('function workerThread'), frame.indexOf('function botCountSummary'))
  assert.ok(frame.includes('function isOwnHomeSession'))
  assert.ok(frame.includes('worker.homeChat === true'))
  assert.ok(frame.includes('function botParallelSubcards'))
  assert.ok(frame.includes('botParallelSubcards(bot)'))
  assert.ok(frame.includes('function botHomeLivePill'))
  assert.ok(frame.includes('function botHomePromptLine'))
  assert.ok(frame.includes('homeLivePill ||'))
  assert.ok(frame.includes('${homePromptLine}'))
  assert.ok(frame.includes('function botScopePill'))
  assert.equal(frame.includes('Somente Home'), false)
  assert.ok(frame.includes("workers === 1 ? 'worker ativo' : 'workers ativos'"))
  assert.ok(frame.includes("chats === 1 ? 'chat paralelo' : 'chats paralelos'"))
  assert.ok(threadBlock.includes('const activelyExecuting ='))
  assert.ok(threadBlock.includes('worker.state === \'working\' && !worker.permissionBlocked && attentionKind === \'ok\''))
  assert.ok(threadBlock.includes('reviewStatus && !activelyExecuting'))
  assert.ok(threadBlock.includes("Item #${linkedItem.number} · ${taskStatusLabel(linkedItem.status)}"))
  assert.equal(threadBlock.includes('workerUsageTimePill'), false)
  assert.ok(threadBlock.includes('totalDuration'))
  const modelBlock = frame.slice(frame.indexOf('function workerModelHtml'), frame.indexOf('function isThreadExpanded'))
  assert.equal(modelBlock.includes('compactPills'), false)
  assert.equal(modelBlock.includes('workerMetricsToggleHtml'), false)
  assert.equal(modelBlock.includes('workerUsageTokensPill'), false)
  const chartBlock = frame.slice(frame.indexOf('function botChartHtml'), frame.indexOf('function botsLegendHtml'))
  assert.ok(chartBlock.includes('const truncated = series.total > DEFAULT_ROUND_BARS'))
  assert.ok(chartBlock.includes('options.hideScopePrefix'))
  assert.ok(chartBlock.includes('options.rightLabel'))
  assert.ok(frame.includes('hideScopePrefix: true'))
  assert.ok(frame.includes('function updateHandoffHighlight'))
  assert.ok(frame.includes("root.addEventListener('mouseover'"))
  assert.ok(frame.includes("root.addEventListener('mouseout'"))
  assert.ok(frame.includes('card.classList.toggle(\'handoff-highlight\''))
})

test('Pilulas de tokens neutras e consistentes no drawer, no subcard e no CSS', () => {
  assert.match(css, /\.exec-tokens\s*\{[^}]*border:\s*1px solid #26303a;[^}]*color:\s*#c9d1d9;[^}]*background:\s*#121920;/s)
  assert.match(css, /\.mini-tokens\s*\{[^}]*border:\s*1px solid #26303a;[^}]*color:\s*#c9d1d9;[^}]*background:\s*#121920;/s)
  assert.match(css, /\.pill\.tks\s*\{[^}]*color:\s*#c9d1d9;[^}]*background:\s*#121920;[^}]*border:\s*1px solid #26303a;/s)
  assert.match(css, /\.usage-tokens\s*\{[^}]*border:\s*1px solid #26303a;[^}]*color:\s*#c9d1d9;[^}]*background:\s*#121920;/s)
  assert.equal(css.includes('tokens-warn'), false)
  assert.equal(css.includes('.usage-tokens.is-partial'), false)
  assert.equal(frame.includes('tokens-warn'), false)
  assert.equal(frame.includes('usage-tokens'), false)
  const itemBlock = frame.slice(frame.indexOf('function itemTokensValueHtml'), frame.indexOf('function drawerUsageSummaryHtml'))
  assert.ok(itemBlock.includes('renderItemTokensCostHtml(item, panelStrings(snapshot))'))
  assert.ok(frame.includes('function renderItemTokensCostHtml'))
  assert.ok(frame.includes('class="exec-tokens"'))
  assert.equal(itemBlock.includes('is-partial'), false)
  const badgeBlock = frame.slice(frame.indexOf('function drawerTelemetryBadgeHtml'), frame.indexOf('function itemTimeValueHtml'))
  assert.ok(badgeBlock.includes('class="pill usage-partial"'))
  assert.ok(badgeBlock.includes('itemTelemetryState(usage)'))
  assert.ok(badgeBlock.includes('drawer-telemetry-badge'))
  const dispatchBlock = frame.slice(frame.indexOf('function dispatchUsageHtml'), frame.indexOf('function drawerUsageSummaryHtml'))
  assert.ok(dispatchBlock.includes('class="exec-tokens"'))
  const principalBlock = frame.slice(frame.indexOf('function drawerPrincipalRowHtml'), frame.indexOf('function findActiveWorkerForDispatch'))
  assert.ok(principalBlock.includes('class="exec-tokens"'))
  const handoffBlock = frame.slice(frame.indexOf('function drawerDelegatedSessionRow'), frame.indexOf('function drawerDelegatedSessionsHtml'))
  assert.ok(handoffBlock.includes('class="exec-tokens"'))
  const workerPillBlock = frame.slice(frame.indexOf('function workerUsageTokensPill'), frame.indexOf('function workerTotalDurationText'))
  assert.ok(workerPillBlock.includes('class="mini-tokens"'))
  assert.ok(css.includes('.ctx-pill.ctx-tone-yellow'))
  assert.ok(css.includes('.ctx-pill.ctx-tone-green'))
  assert.ok(css.includes('.ctx-pill.ctx-tone-orange'))
  assert.ok(css.includes('.ctx-pill.ctx-tone-red'))
  assert.ok(css.includes('.usage-partial'))
  assert.ok(css.includes('.pill.miss-alert'))
  assert.ok(css.includes('.bot-tokens'))
})

test('Opção B: pílula do bot exibe só o modelo e mantém provedor · modelo no title', () => {
  assert.equal(shortProviderModelLabel('OpenCode Go · deepseek-v4.1-flash'), 'deepseek-v4.1-flash')
  assert.equal(shortProviderModelLabel('Antigravity · gemini-4-neon'), 'gemini-4-neon')
  assert.equal(shortProviderModelLabel('OpenCode Go — deepseek-v4.1-flash'), 'deepseek-v4.1-flash')
  assert.equal(shortProviderModelLabel('OpenCode Go'), 'OpenCode Go')
  assert.equal(shortProviderModelLabel(''), '')
  assert.equal(shortProviderModelLabel(null), '')
  const providerBlock = frame.slice(
    frame.indexOf('function botProviderBadgeHtml'),
    frame.indexOf('function isAntigravityProviderLabel')
  )
  assert.ok(providerBlock.includes('const shortLabel = shortProviderModelLabel(label) || label'))
  assert.ok(providerBlock.includes('Provedor e modelo selecionados agora no chat ${botScopeLabel(bot)}: ${label}'))
  assert.ok(providerBlock.includes('<span class="bot-provider-label">${esc(shortLabel)}</span>'))
  assert.equal(providerBlock.includes('<span class="bot-provider-label">${esc(label)}</span>'), false)
  assert.match(
    css,
    /\.bot-provider-badge\s*\{[^}]*padding:\s*2px 7px;[^}]*border-radius:\s*6px;[^}]*font-size:\s*10\.5px;[^}]*line-height:\s*1\.35;/s
  )
  assert.match(css, /\.bot-provider-icon\s*\{[^}]*width:\s*13px;[^}]*height:\s*13px;/s)
  assert.match(css, /\.bot-provider-icon\s+\.engine-icon\s*\{[^}]*width:\s*12px;[^}]*height:\s*12px;/s)
})

test('Opção B: esforço segue em pílula separada e compacta no bot e no worker; rótulo do worker em 10.5px', () => {
  const cardBlock = frame.slice(frame.indexOf('function botCard('), frame.indexOf('function orderedBotsForDisplay'))
  assert.ok(cardBlock.includes('${providerBadge}${effortPill}'))
  const modelHtmlBlock = frame.slice(
    frame.indexOf('function workerModelHtml'),
    frame.indexOf('function isThreadExpanded')
  )
  assert.ok(modelHtmlBlock.includes('</span>${effortMiniPillHtml(worker.effort, worker.effortSource)}</span>'))
  assert.match(css, /\.thread-model\s*\{[^}]*font-size:\s*10\.5px;[^}]*line-height:\s*1\.35;/s)
  assert.match(
    css,
    /\.pill\.eff-neutral\s*\{[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;/s
  )
  assert.match(
    css,
    /\.mini-neutral\s*\{[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;/s
  )
  assert.match(
    css,
    /\.mini-warn\s*\{[^}]*font-size:\s*9\.5px;[^}]*padding:\s*1\.5px 6px;[^}]*line-height:\s*1\.35;/s
  )
})

test('Opção B sem regressão: cards sem esforço ou sem modelo continuam sem pílulas vazias', () => {
  const effortBlock = frame.slice(frame.indexOf('function botEffortPill'), frame.indexOf('function botContextHealthLabel'))
  assert.ok(effortBlock.includes("if (!effort) return ''"))
  const miniBlock = frame.slice(
    frame.indexOf('function effortMiniPillHtml'),
    frame.indexOf('function shortBrtTime')
  )
  assert.ok(miniBlock.includes("if (!info) return ''"))
  const providerBlock = frame.slice(
    frame.indexOf('function botProviderDisplay'),
    frame.indexOf('function botProviderBadgeHtml')
  )
  assert.ok(providerBlock.includes('const label = modelLabel || engineLabel(rawAgent || bot.agent)'))
  const badgeBlock = frame.slice(
    frame.indexOf('function botProviderBadgeHtml'),
    frame.indexOf('function isAntigravityProviderLabel')
  )
  assert.ok(badgeBlock.includes('const shortLabel = shortProviderModelLabel(label) || label'))
})
