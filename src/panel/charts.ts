import { formatInlinePlain } from '../data/drawer-text'
import { formatDispatchDuration, formatTokenUsageBreakdown, hasTokenUsage } from '../data/usage-format'
import { DEFAULT_ROUND_BARS, botContextHealth, buildSampledBaseDeltaBars, cacheHitRate, contextTier, contextTierLabel, detectCacheMissRound, effectiveContextCap, formatBaseDeltaRoundTooltip, formatCacheHitLabel, formatCacheHitTooltip, formatCapLabel, formatContextPercent, formatRoundCount, formatRoundToken, formatRoundTooltip, formatSeriesSummary, formatTokenUsageWithCache, roundNumberAt, type CacheHitRate } from '../data/usage-rounds'
import { formatBrasiliaDateTime, formatBrasiliaHourMinute, formatBrasiliaShortDateTime } from '../data/view-helpers'
import { type BotNode, type DispatchUsage, type RoundDetailsResponse, type RoundToolDetail, type TokenRoundSeries, type TokenUsageSummary } from '../types'
import { brtTimeRangeText, dumpPartialTitle, esc, panelStrings, relativeNow } from './shared'
import { panelState } from './state'

export interface RoundDetailContext {
  provider: 'opencode' | 'antigravity'
  sessionId: string
  scopeKey: string
}

export function roundDetailCacheKeyOf(context: RoundDetailContext, roundIndex: number): string {
  return `${context.provider}:${context.sessionId.trim().toLowerCase()}:${roundIndex}`
}

export function botRoundDetailContext(
  bot: Pick<BotNode, 'id' | 'liveProvider' | 'rawAgent' | 'agent' | 'chatUsageId'>
): RoundDetailContext {
  const raw = String(bot.liveProvider ?? bot.rawAgent ?? bot.agent ?? '').toLowerCase()
  const provider: 'opencode' | 'antigravity' =
    raw.includes('antigravity') || raw.includes('gemini') ? 'antigravity' : 'opencode'
  return {
    provider,
    sessionId: (bot.chatUsageId ?? '').trim(),
    scopeKey: `bot:${bot.id}`
  }
}

function roundDetailTriggerAttrs(
  context: RoundDetailContext,
  roundNumber: number,
  selectedClass = false
): { attrs: string; isOpen: boolean } {
  const roundIndex = Math.max(0, roundNumber - 1)
  const cacheKey = roundDetailCacheKeyOf(context, roundIndex)
  const open = panelState?.openRoundDetail?.get(context.scopeKey)
  const isOpen = Boolean(open && open.cacheKey === cacheKey)
  const attrs = ` data-round-detail-trigger="1" data-round-provider="${context.provider}" data-round-session-id="${esc(context.sessionId)}" data-round-index="${roundIndex}" data-round-scope-key="${esc(context.scopeKey)}" role="button" tabindex="0" aria-expanded="${isOpen ? 'true' : 'false'}"`
  return { attrs: selectedClass ? `${attrs} data-round-selected="${isOpen ? '1' : '0'}"` : attrs, isOpen }
}

function roundToolDurationText(tool: RoundToolDetail, resolution: 'ms' | 'sec'): string {
  if (resolution === 'sec') {
    const seconds = tool.durSecApprox
    return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
      ? `~${seconds}s`
      : '—'
  }
  const ms = tool.durMs
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—'
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`
}

function roundToolStatusClass(status: string): string {
  if (status === 'completed') return 'is-completed'
  if (status === 'error') return 'is-error'
  if (status === 'running') return 'is-running'
  return 'is-neutral'
}

function roundToolsRowsHtml(state: RoundDetailsResponse, str: ReturnType<typeof panelStrings>): string {
  if (!state.ok) {
    return `<div class="round-tools-state is-error" role="alert">${esc(str.roundToolsError(state.error || 'erro'))}</div>`
  }
  const tools = Array.isArray(state.tools) ? state.tools : []
  if (tools.length === 0) {
    return `<div class="round-tools-state is-empty">${esc(str.roundToolsEmpty)}</div>`
  }
  return `<ul class="round-tools-list">${tools
    .map((tool) => {
      const status = typeof tool.status === 'string' ? tool.status : 'unknown'
      const target = (tool.target || tool.error || '—').trim() || '—'
      const duration = roundToolDurationText(tool, state.durationResolution)
      return `<li class="round-tool-row"><span class="round-tool-name">${esc(tool.tool || 'tool')}</span><span class="round-tool-status ${roundToolStatusClass(status)}">${esc(status)}</span><span class="round-tool-target" title="${esc(target)}">${esc(target)}</span><span class="round-tool-duration">${esc(duration)}</span></li>`
    })
    .join('')}</ul>`
}

export function roundToolsPopoverHtml(scopeKey: string): string {
  if (!scopeKey) return ''
  const open = panelState?.openRoundDetail?.get(scopeKey)
  if (!open) return ''
  const str = panelStrings(panelState?.snapshot ?? null)
  const state = panelState?.roundDetailsCache?.get(open.cacheKey)
  const loading = panelState?.loadingRoundDetailKey === open.cacheKey
  const pending = loading || !state || state.partial === true
  const titleCount =
    state && state.ok && Array.isArray(state.tools) ? state.tools.length : undefined
  const titleText =
    titleCount === undefined
      ? `R${open.roundNumber}`
      : str.roundToolsTitle(open.roundNumber, titleCount)
  const body = pending
    ? `<div class="round-tools-state is-loading" role="status">${esc(str.roundToolsLoading(open.roundNumber))}</div>`
    : roundToolsRowsHtml(state, str)
  return `<div class="round-tools-popover" data-dom-key="round-tools:${esc(scopeKey)}" data-round-tools-popover="${esc(scopeKey)}" role="region" aria-label="${esc(titleText)}"><div class="round-tools-head"><span class="round-tools-title">${esc(titleText)}</span><button type="button" class="round-tools-close" data-round-detail-close="${esc(scopeKey)}" aria-label="${esc(str.roundToolsClose)}" title="${esc(str.roundToolsClose)}">×</button></div>${body}</div>`
}

export function roundBarsHtml(
  series: TokenRoundSeries,
  limit: number,
  maxBars: number,
  kind: 'chat' | 'worker',
  roundDetail?: RoundDetailContext
): string {
  if (!series || series.total <= 0 || series.rounds.length === 0) return ''
  const context: RoundDetailContext = roundDetail ?? {
    provider: 'opencode',
    sessionId: '',
    scopeKey: `rounds:${kind}`
  }
  const visible = series.rounds.slice(-maxBars)
  const firstIndex = series.rounds.length - visible.length
  const maxContext = Math.max(...visible.map((round) => round.context), 1)
  const maxHeight = kind === 'chat' ? 34 : 22
  const bars = visible
    .map((round, offset) => {
      const index = firstIndex + offset
      const number = roundNumberAt(series, index)
      const tier = contextTier(round.context, limit)
      const height = Math.max(4, Math.round((round.context / maxContext) * maxHeight))
      const newRatio = round.context > 0 ? round.input / round.context : 0
      const newHeight =
        round.input > 0 ? Math.max(1, Math.round(height * Math.min(1, newRatio))) : 0
      const title = formatRoundTooltip(
        number,
        round,
        limit,
        formatBrasiliaHourMinute(round.atMs)
      )
      const borderClass = tier === 'green' ? '' : ` ctx-border-${tier}`
      const trigger = roundDetailTriggerAttrs(context, number, true)
      const barClass = trigger.isOpen
        ? `class="rr-bar${borderClass} is-selected"`
        : `class="rr-bar${borderClass}"`
      return `<span ${barClass}${trigger.attrs} data-round="${number}" data-ctx-tier="${tier}" style="height:${height}px" title="${esc(title)}"><span class="rr-bar-new" style="height:${newHeight}px"></span></span>`
    })
    .join('')
  const summary = formatSeriesSummary(series, limit)
  const title = `${formatRoundCount(series.total)} (exibindo últimas ${visible.length}) · ${summary}`
  const popover = roundToolsPopoverHtml(context.scopeKey)
  return `<span class="rounds-bars ${kind}" role="img" aria-label="${esc(`${formatRoundCount(series.total)}: ${summary}`)}" title="${esc(title)}">${bars}</span>${popover}`
}

export function botScopeLabel(bot: Pick<BotNode, 'chatScopeLabel'>): string {
  return (bot.chatScopeLabel ?? '').trim() || 'Home'
}

export function botChartSeries(bot: BotNode): TokenRoundSeries | undefined {
  return bot.chatRounds &&
    bot.chatRounds.clean !== true &&
    Number.isFinite(bot.chatRounds.total) &&
    bot.chatRounds.total > 0 &&
    bot.chatRounds.rounds.length > 0
    ? bot.chatRounds
    : undefined
}

export function cacheHitPillHtml(
  info: CacheHitRate | null,
  tokens: Pick<TokenUsageSummary, 'input' | 'cacheRead'> | null | undefined,
  scopeLabel: string
): string {
  if (!info) return ''
  const label = formatCacheHitLabel(info)
  const title = formatCacheHitTooltip(info, tokens, scopeLabel)
  return `<span class="bot-meta-text cache-hit-pill is-${info.tone}${info.partial ? ' is-partial' : ''}" title="${esc(title)}">${esc(label)}</span>`
}

export function botRoundCacheMiss(series: TokenRoundSeries, index: number): boolean {
  const round = series.rounds[index]
  if (!round) return false
  const roundNumber = roundNumberAt(series, index)
  if (roundNumber <= 1) return false
  if (round.cacheMiss === true) return true
  if (round.cacheMiss === false) return false
  const previous = index > 0 ? series.rounds[index - 1] : undefined
  const previousWasMiss = index > 0 ? botRoundCacheMiss(series, index - 1) : false
  return detectCacheMissRound(round, previous, roundNumber, previousWasMiss)
}

export interface BotChartOptions {
  hideScopePrefix?: boolean
  rightLabel?: string
  showToggle?: boolean
  collapsed?: boolean
  toggleId?: string
  toggleAttribute?: string
  telemetryHtml?: string
  roundDetail?: RoundDetailContext
}

export type BotChartBotRef = Pick<BotNode, 'name' | 'chatScopeLabel'> &
  Partial<Pick<BotNode, 'id' | 'telemetryChat'>>

export function botChartScopeInfo(
  bot: Pick<BotNode, 'chatScopeLabel' | 'telemetryChat' | 'chatRounds'>
): {
  label: string
  detail: string
} {
  const chat = bot.telemetryChat
  if (chat && chat.isHome === false) {
    const title = formatInlinePlain(chat.title ?? '').trim()
    const when =
      chat.lastActivityAt?.trim() ||
      (typeof chat.lastActivityAtMs === 'number' && Number.isFinite(chat.lastActivityAtMs)
        ? formatBrasiliaDateTime(chat.lastActivityAtMs)
        : '')
    const detail = [
      title ? `chat ${title}` : '',
      when ? `última atividade ${when}` : ''
    ]
      .filter(Boolean)
      .join(' · ')
    return { label: 'Último chat', detail }
  }
  return { label: botScopeLabel(bot), detail: '' }
}

export function botChartHtml(
  bot: BotChartBotRef,
  series: TokenRoundSeries,
  effectiveCap: number,
  inactive: boolean,
  options: BotChartOptions = {}
): string {
  const scope = botChartScopeInfo(bot)
  const scopeLabel = scope.label
  const scopeDetail = scope.detail ? ` (${scope.detail})` : ''
  const toggleTarget = options.toggleAttribute
    ? `${options.toggleAttribute}="${esc(options.toggleId)}"`
    : `data-bot-chart-toggle="${esc(options.toggleId)}"`
  const toggleHtml =
    options.showToggle && options.toggleId
      ? `<button type="button" class="bot-chart-toggle" ${toggleTarget} aria-expanded="${options.collapsed ? 'false' : 'true'}" title="${options.collapsed ? 'Expandir gráfico de rodadas do chat' : 'Recolher gráfico de rodadas do chat'}">${options.collapsed ? '▸ Gráfico' : '▾ Gráfico'}</button>`
      : ''
  if (options.collapsed) {
    const collapsedSummary = options.hideScopePrefix
      ? ''
      : `<span class="bot-chart-scope" title="${esc(`Escopo ${scopeLabel}${scopeDetail} · ${formatRoundCount(series.total)}`)}">${esc(scopeLabel)} · ${esc(formatRoundCount(series.total))}</span>`
    return `<div class="bot-chart-block bot-chart-collapsed" data-dom-key="bot-chart">${collapsedSummary}${toggleHtml}</div>`
  }
  const visible = series.rounds.slice(-DEFAULT_ROUND_BARS)
  const barModels = buildSampledBaseDeltaBars(series, effectiveCap, DEFAULT_ROUND_BARS)
  const roundDetailContext: RoundDetailContext = options.roundDetail ?? {
    provider: 'opencode',
    sessionId: '',
    scopeKey: `chart:${bot.id ?? bot.name}`
  }
  const visualMax = Math.max(...barModels.map((bar) => Math.max(0, bar.context)), 1)
  const bars = barModels
    .map((bar, offset) => {
      const roundNumber = bar.firstRound ?? bar.roundNumber
      const lastRound = bar.lastRound ?? bar.roundNumber
      const round = bar.round ?? series.rounds[series.rounds.length - 1]
      const total = Math.max(0, bar.context)
      const health = botContextHealth(total, effectiveCap)
      const heightPct = total <= 0 ? 6 : Math.max(6, Math.min(100, (total / visualMax) * 100))
      const cacheMiss = bar.cacheMiss === true
      const alert = bar.alert === true
      const isLast = offset === barModels.length - 1
      let stackInner: string
      if (cacheMiss) {
        stackInner = '<div class="bot-seg-miss" style="height:100%"></div>'
      } else {
        const added = Math.max(0, bar.delta)
        const denominator = bar.base + added
        const baseShare = denominator > 0 ? (bar.base / denominator) * 100 : 100
        const deltaShare = denominator > 0 ? (added / denominator) * 100 : 0
        stackInner = `${added > 0 ? `<div class="bot-seg-delta" style="height:${deltaShare.toFixed(1)}%"></div>` : ''}<div class="bot-seg-base" style="height:${baseShare.toFixed(1)}%"></div>`
      }
      const tooltip = formatBaseDeltaRoundTooltip(bot.name, bar, round, effectiveCap, {
        cacheMiss,
        firstTurn: roundNumber === 1,
        timeText: formatBrasiliaShortDateTime(round.atMs)
      })
      const ariaLabel = `${bot.name} · ${bar.label ?? `R${roundNumber} · ctx ${formatRoundToken(bar.context)}`}`
      const trigger = roundDetailTriggerAttrs(roundDetailContext, lastRound)
      const stateClass = `${cacheMiss ? ' is-miss' : ''}${alert ? ' warn' : ''}${bar.isDrop ? ' is-drop' : ''}${trigger.isOpen ? ' is-selected' : ''}`
      return `<div class="bot-bar-col ctx-bar-${health}${isLast ? ' is-last' : ''}${stateClass}"${trigger.attrs} data-round="${roundNumber}" data-round-start="${roundNumber}" data-round-end="${lastRound}" data-ctx-tier="${health}" data-base="${bar.base}" data-delta="${bar.delta}" data-cache-miss="${cacheMiss ? '1' : '0'}" data-alert="${alert ? '1' : '0'}" title="${esc(tooltip)}" aria-label="${esc(ariaLabel)}"><div class="bot-bar-stack" style="height:${heightPct.toFixed(1)}%">${stackInner}</div></div>`
    })
    .join('')
  const shown = Math.min(DEFAULT_ROUND_BARS, series.rounds.length)
  const medianPart = `med ${esc(formatRoundToken(series.medianContext))} · pico ${esc(formatRoundToken(series.peakContext))} (${esc(formatContextPercent(series.peakContext, effectiveCap))})`
  const footerLeft = options.hideScopePrefix
    ? `<strong>${esc(formatRoundCount(series.total))}</strong> · ${medianPart}`
    : `<strong>${esc(scopeLabel)} · ${esc(formatRoundCount(series.total))}</strong> · ${medianPart}`
  const truncated = series.total > DEFAULT_ROUND_BARS
  const firstBar = barModels[0]
  const lastBar = barModels[barModels.length - 1]
  const grouped = barModels.length < visible.length || series.rounds.length > DEFAULT_ROUND_BARS
  const rangeText =
    firstBar && lastBar
      ? `R${firstBar.firstRound ?? firstBar.roundNumber}–R${lastBar.lastRound ?? lastBar.roundNumber}`
      : ''
  const footerRight = truncated
    ? grouped && rangeText
      ? `${barModels.length} faixas · ${rangeText}`
      : `últimas ${shown} ${shown === 1 ? 'rodada' : 'rodadas'}`
    : options.rightLabel ?? ''
  const footerLeftTitle = options.hideScopePrefix
    ? `${series.total} rodadas · mediana ${formatRoundToken(series.medianContext)} · pico ${formatRoundToken(series.peakContext)} (${formatContextPercent(series.peakContext, effectiveCap)} do teto ${formatCapLabel(effectiveCap)})`
    : `Escopo ${scopeLabel}${scopeDetail} · ${series.total} rodadas · mediana ${formatRoundToken(series.medianContext)} · pico ${formatRoundToken(series.peakContext)} (${formatContextPercent(series.peakContext, effectiveCap)} do teto ${formatCapLabel(effectiveCap)})`
  const footerRightTitle = truncated
    ? grouped
      ? `Exibindo ${barModels.length} faixas agrupadas (${rangeText}) de ${series.total} rodadas da sessão ${scopeLabel}`
      : `Exibindo as últimas ${shown} rodadas de ${series.total} da sessão ${scopeLabel}`
    : footerRight
  const chartTitle = `Evolução Base + Δ em ${barModels.length} barras (${rangeText || `últimas ${visible.length} rodadas`}) · autoescala pelo pico ${formatRoundToken(visualMax)} · teto real ${formatCapLabel(effectiveCap)} · sessão ${scopeLabel}${scopeDetail}`
  const telemetryHtml = options.telemetryHtml
    ? `<div class="bot-chart-telemetry">${options.telemetryHtml}</div>`
    : ''
  return `<div class="bot-chart-block${inactive ? ' bot-metrics-dim' : ''}" data-dom-key="bot-chart">
      ${toggleHtml}
      ${telemetryHtml}
      ${botsLegendHtml(true)}
      <div class="bot-chart-area" role="img" aria-label="${esc(chartTitle)}">
        ${bars}
      </div>
      ${roundToolsPopoverHtml(roundDetailContext.scopeKey)}
      <div class="bot-chart-foot">
        <span class="bot-chart-summary" title="${esc(footerLeftTitle)}">${footerLeft}</span>
        <span class="bot-chart-count"${footerRightTitle ? ` title="${esc(footerRightTitle)}"` : ''}>${esc(footerRight)}</span>
      </div>
    </div>`
}

export function botsLegendHtml(inline = false): string {
  return `<div class="bots-legend${inline ? ' bots-legend-inline' : ''}" aria-label="Legenda única das barras">
      <span class="bot-legend-item"><span class="bot-swatch base" aria-hidden="true"></span>base</span>
      <span class="bot-legend-item"><span class="bot-swatch new" aria-hidden="true"></span>+Δ novo</span>
      <span class="bot-legend-item"><span class="bot-swatch miss" aria-hidden="true"></span>cache miss</span>
    </div>`
}

export function dispatchUsageHtml(
  usage: DispatchUsage | undefined,
  workerContextLimit?: number,
  roundDetail?: RoundDetailContext
): string {
  if (!usage) return ''
  const now = relativeNow()
  const duration = formatDispatchDuration(usage, now)
  const windowText = brtTimeRangeText(usage)
  const title = dumpPartialTitle(usage, 'Tempo do worker')
  const liveAttrs =
    usage.timingStatus === 'running' && typeof usage.dispatchedAtMs === 'number'
      ? ` data-usage-duration="dispatch-running" data-usage-start="${usage.dispatchedAtMs}"`
      : ''
  const timeClass = usage.timingStatus === 'no-end' ? ' is-dim' : ''
  const timeHtml = `<span class="exec-time${timeClass}"${liveAttrs} title="${esc(title)}">${esc(duration)}</span>`
  const tokens = usage.tokens
  const series = usage.rounds
  let tokensHtml = ''
  if (tokens && hasTokenUsage(tokens)) {
    const warn = usage.timingStatus === 'no-end'
    const scope = warn || usage.tokensPartial ? 'Tokens do worker (parciais)' : 'Tokens do worker'
    const countLabel = series && series.total > 0 ? ` · ${formatRoundCount(series.total)}` : ''
    tokensHtml = `<span class="exec-tokens" title="${esc(`${scope} (janela do worker): ${formatTokenUsageBreakdown(tokens)}`)}">${esc(`${formatTokenUsageWithCache(tokens)}${countLabel}`)}</span>`
  }
  const cacheHitHtml = series && series.rounds.length > 0
    ? cacheHitPillHtml(
        cacheHitRate(tokens, {
          roundCount: series.total,
          partial: usage.tokensPartial === true
        }),
        tokens,
        'Cache hit do worker (janela do worker)'
      )
    : ''
  let roundsHtml = ''
  if (series && series.rounds.length > 0) {
    const workerCap = effectiveContextCap(workerContextLimit ?? usage.modelContextLimit)
    const medianTier = contextTier(series.medianContext, workerCap)
    const peakTier = contextTier(series.peakContext, workerCap)
    const summary = formatSeriesSummary(series, workerCap)
    const barsHtml = roundDetail
      ? roundBarsHtml(series, workerCap, DEFAULT_ROUND_BARS, 'worker', roundDetail)
      : roundBarsHtml(series, workerCap, DEFAULT_ROUND_BARS, 'worker')
    roundsHtml = `<span class="exec-rounds" title="${esc(`Contexto por rodada do worker: ${summary}`)}">${barsHtml}<span class="rr-stats">mediana <b class="ctx-text-${medianTier}">${esc(formatRoundToken(series.medianContext))}</b> · pico <b class="ctx-text-${peakTier}">${esc(formatRoundToken(series.peakContext))} · ${esc(formatContextPercent(series.peakContext, workerCap))}</b> <span class="rr-badge ctx-tone-${peakTier}">${esc(contextTierLabel(peakTier))}</span></span></span>`
  }
  return `<span class="exec-usage">${timeHtml}<span class="exec-window" title="${esc(dumpPartialTitle(usage, 'Janela'))}">${esc(windowText)}</span>${tokensHtml}${cacheHitHtml}${roundsHtml}</span>`
}
