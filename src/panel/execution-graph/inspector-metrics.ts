import { agentIconFor } from '../../data/agent-icons'
import {
  executionGraphContextTone,
  formatExecutionPeakContext,
  resolveExecutionNodePeakContext,
  roundSeriesHasCacheMiss,
  type ExecutionGraphContextTone,
  type ExecutionGraphNode,
  type ExecutionGraphPeakContext
} from '../../data/execution-graph'
import { translateUiTextToEnglish, type PanelLocale, type PanelStrings } from '../../data/i18n'
import { insightWorkerMetaHtml } from '../../data/item-insights-view'
import { technicalIdCopyTitle } from '../../data/subcard-view'
import { formatDispatchDuration, formatTokenUsageBreakdown, hasTokenUsage } from '../../data/usage-format'
import {
  cacheHitRate,
  contextTier,
  DEFAULT_ROUND_BARS,
  effectiveContextCap,
  formatCacheHitTooltip,
  formatContextPercent,
  formatRoundCount,
  formatRoundToken
} from '../../data/usage-rounds'
import { formatBrasiliaDateTime } from '../../data/view-helpers'
import type { TokenRoundSeries, TokenUsageSummary } from '../../types'
import { roundBarsHtml } from '../charts'
import { assetUrl, currentDrawerItemKey, esc } from '../shared'
import { panelState } from '../state'
import { relativeAgo, shortBrtTime } from '../time-format'

export function localizeText(text: string, locale: PanelLocale): string {
  if (!text) return ''
  return locale === 'en' ? translateUiTextToEnglish(text) : text
}

export function shortId(value: string, size = 8): string {
  const clean = (value ?? '').trim()
  return clean.length > size ? clean.slice(0, size) : clean
}

function roundCountLabel(count: number, locale: PanelLocale): string {
  const safe = Number.isFinite(count) && count > 0 ? Math.round(count) : 0
  if (locale === 'en') return `${safe} ${safe === 1 ? 'round' : 'rounds'}`
  return formatRoundCount(safe)
}

function contextAlertToneLabel(tone: ExecutionGraphContextTone, locale: PanelLocale): string {
  if (tone !== 'amber') return 'ok'
  return locale === 'en' ? 'alert' : 'alerta'
}

export function renderCacheHitHtml(
  tokens: TokenUsageSummary | undefined,
  series: TokenRoundSeries | undefined,
  partial: boolean,
  locale: PanelLocale,
  scopeLabel: string
): string {
  if (!series || series.rounds.length === 0) return ''
  const info = cacheHitRate(tokens, { roundCount: series.total, partial })
  if (!info) return ''
  const label = `cache hit ${info.text}${info.partial ? ` · ${locale === 'en' ? 'partial' : 'parcial'}` : ''}`
  const title =
    locale === 'en'
      ? `${scopeLabel}: ${info.text} = cache reused ${formatRoundToken(tokens?.cacheRead ?? 0)} / (new ${formatRoundToken(tokens?.input ?? 0)} + cache reused ${formatRoundToken(tokens?.cacheRead ?? 0)})${info.partial ? ' · partial (running or no recorded end)' : ''}`
      : formatCacheHitTooltip(info, tokens, scopeLabel)
  return `<span class="bot-meta-text cache-hit-pill is-${info.tone}${info.partial ? ' is-partial' : ''}" title="${esc(title)}">${esc(label)}</span>`
}

function localizeRoundBarsHtml(html: string, locale: PanelLocale): string {
  if (locale !== 'en') return html
  return html
    .replace(/Rodada #/g, 'Round #')
    .replace(/\brodadas\b/g, 'rounds')
    .replace(/\brodada\b/g, 'round')
    .replace(/exibindo últimas/g, 'showing last')
    .replace(/mediana/g, 'median')
    .replace(/\bpico\b/g, 'peak')
    .replace(/atenção/g, 'attention')
    .replace(/\balerta\b/g, 'alert')
    .replace(/crítico/g, 'critical')
    .replace(/novo:/g, 'new:')
    .replace(/saída:/g, 'output:')
    .replace(
      /1ª rodada da sessão \(normal não ter cache ainda\)\./g,
      '1st round of the session (normally no cache yet).'
    )
    .replace(
      /cache miss: contexto reenviado como entrada nova \(cache anterior não reaproveitado\)\./g,
      'cache miss: context resent as new input (previous cache not reused).'
    )
}

export function renderRoundsHtml(
  series: TokenRoundSeries,
  cap: number,
  locale: PanelLocale,
  scopeLabel: string,
  peakView?: ExecutionGraphPeakContext
): string {
  const medianTier = contextTier(series.medianContext, cap)
  const resolvedPeak = peakView ?? formatExecutionPeakContext(series.peakContext, cap)
  const peakTokens = resolvedPeak?.tokens ?? series.peakContext
  const peakTokensText = resolvedPeak?.tokensText ?? formatRoundToken(peakTokens)
  const peakPctText =
    resolvedPeak?.pctText && resolvedPeak.pctText !== '—'
      ? resolvedPeak.pctText
      : formatContextPercent(peakTokens, cap)
  const peakPct =
    resolvedPeak?.pct ?? (cap > 0 ? (peakTokens / cap) * 100 : undefined)
  const peakTone = executionGraphContextTone(peakPct, roundSeriesHasCacheMiss(series))
  const medianWord = locale === 'en' ? 'median' : 'mediana'
  const peakWord = locale === 'en' ? 'peak' : 'pico'
  const lastWord = locale === 'en' ? 'last' : 'última'
  const summary = [
    roundCountLabel(series.total, locale),
    `${medianWord} ${formatRoundToken(series.medianContext)}`,
    `${peakWord} ${peakTokensText} (#${series.peakRound} · ${peakPctText})`,
    `${lastWord} ${formatRoundToken(series.lastContext)} (${formatContextPercent(series.lastContext, cap)})`
  ].join(' · ')
  const bars = localizeRoundBarsHtml(
    roundBarsHtml(series, cap, DEFAULT_ROUND_BARS, 'worker'),
    locale
  )
  return `<span class="exec-rounds" title="${esc(`${scopeLabel}: ${summary}`)}">${bars}<span class="rr-stats">${esc(medianWord)} <b class="ctx-text-${medianTier}">${esc(formatRoundToken(series.medianContext))}</b> · ${esc(peakWord)} <b class="ctx-text-${peakTone}">${esc(peakTokensText)} · ${esc(peakPctText)}</b> <span class="rr-badge ctx-tone-${peakTone}">${esc(contextAlertToneLabel(peakTone, locale))}</span></span></span>`
}

export function renderTokensHtml(
  tokens: TokenUsageSummary | undefined,
  series: TokenRoundSeries | undefined,
  locale: PanelLocale,
  scopeLabel: string
): string {
  if (!tokens || !hasTokenUsage(tokens)) return ''
  const countLabel = series && series.total > 0 ? roundCountLabel(series.total, locale) : ''
  const breakdown = locale === 'en'
    ? `${scopeLabel}: input ${formatRoundToken(tokens.input)} · reused ${formatRoundToken(tokens.cacheRead)} · output ${formatRoundToken(tokens.output)}`
    : `${scopeLabel}: ${formatTokenUsageBreakdown(tokens)}`
  const parts = [
    `↑ ${formatRoundToken(tokens.input)}`,
    `↻ ${formatRoundToken(tokens.cacheRead)}`,
    `↓ ${formatRoundToken(tokens.output)}`
  ]
  if (countLabel) parts.push(countLabel)
  const separator = '<span class="exec-token-sep" aria-hidden="true"> · </span>'
  const segments = parts
    .map((part) => `<span class="exec-token-seg">${esc(part)}</span>`)
    .join(separator)
  return `<span class="exec-tokens" title="${esc(breakdown)}">${segments}</span>`
}

function renderDispatchWindow(usage: NonNullable<ExecutionGraphNode['usage']>, locale: PanelLocale): string {
  const start = shortBrtTime(usage.dispatchedAtMs)
  if (usage.timingStatus === 'completed') {
    return `${start} → ${shortBrtTime(usage.completedAtMs)} BRT`
  }
  if (usage.timingStatus === 'running') {
    return `${start} → ${locale === 'en' ? 'running' : 'em andamento'}`
  }
  const state = usage.workerState ? ` (${usage.workerState})` : ''
  return `${start} → ${locale === 'en' ? 'no recorded end' : 'sem fim registrado'}${state}`
}

function renderWorkerUsageHtml(
  node: ExecutionGraphNode,
  str: PanelStrings,
  now: number
): string {
  const usage = node.usage
  if (!usage) return ''
  const locale = str.locale
  const parts: string[] = []
  const duration = formatDispatchDuration(usage, now)
  const timeClass = usage.timingStatus === 'no-end' ? ' is-dim' : ''
  const liveAttrs =
    usage.timingStatus === 'running' && typeof usage.dispatchedAtMs === 'number'
      ? ` data-usage-duration="dispatch-running" data-usage-start="${usage.dispatchedAtMs}"`
      : ''
  const endText =
    usage.timingStatus === 'completed'
      ? shortBrtTime(usage.completedAtMs)
      : usage.timingStatus === 'running'
        ? locale === 'en'
          ? 'running (partial)'
          : 'em andamento (parcial)'
        : locale === 'en'
          ? 'no recorded end'
          : 'sem fim registrado'
  const durationTitle = localizeText(
    `Tempo do worker: ${shortBrtTime(usage.dispatchedAtMs)} → ${endText}`,
    locale
  )
  parts.push(
    `<span class="exec-time${timeClass}"${liveAttrs} title="${esc(durationTitle)}">${esc(duration)}</span>`
  )
  const windowText = renderDispatchWindow(usage, locale)
  const windowTitle =
    locale === 'en'
      ? `BRT window: ${windowText}`
      : `Janela em BRT: ${windowText}`
  parts.push(
    `<span class="exec-window" title="${esc(windowTitle)}">${esc(windowText)}</span>`
  )
  const tokens = usage.tokens
  const series = usage.rounds
  const tokensHtml = renderTokensHtml(tokens, series, locale, locale === 'en' ? 'Worker tokens (worker window)' : 'Tokens do worker (janela do worker)')
  if (tokensHtml) parts.push(tokensHtml)
  if (series && series.rounds.length > 0) {
    const cacheHtml = renderCacheHitHtml(
      tokens,
      series,
      usage.tokensPartial === true,
      locale,
      locale === 'en' ? 'Worker cache hit (worker window)' : 'Cache hit do worker (janela do worker)'
    )
    if (cacheHtml) parts.push(cacheHtml)
    const cap = effectiveContextCap(node.modelContextLimit ?? node.contextLimit ?? usage.modelContextLimit)
    parts.push(
      renderRoundsHtml(
        series,
        cap,
        locale,
        locale === 'en' ? 'Worker context per round' : 'Contexto por rodada do worker',
        resolveExecutionNodePeakContext(node)
      )
    )
  }
  return `<span class="exec-usage">${parts.join('')}</span>`
}

export function renderWorkerInspectorRow(
  node: ExecutionGraphNode,
  str: PanelStrings,
  now: number
): string {
  const locale = str.locale
  const id = node.dispatchId ?? ''
  const iconSrc = node.agentIconSrc ?? agentIconFor(node.agent ?? node.timelineNode?.agent ?? undefined)
  const iconHtml = iconSrc
    ? `<img class="exec-icon" src="${esc(assetUrl(iconSrc))}" alt="" loading="lazy" draggable="false" />`
    : `<span class="exec-icon exec-icon-fallback" title="${esc(localizeText('Motor desconhecido', locale))}" aria-hidden="true">⚙</span>`
  const workerLabelText = node.stageLabel ? `${node.label} · ${node.stageLabel}` : node.label
  const taskTitle = node.taskTitle ?? ''
  const modelShort = node.modelShort ?? ''
  const host = node.host ?? ''
  const timestampMs = node.timestampMs
  const timeRel = timestampMs ? localizeText(relativeAgo(timestampMs, now), locale) : ''
  const subParts: string[] = []
  if (taskTitle) subParts.push(esc(taskTitle))
  if (modelShort) subParts.push(esc(modelShort))
  if (host) subParts.push(esc(host))
  if (timestampMs) {
    subParts.push(`<span data-relative-at="${timestampMs}">${esc(timeRel)}</span>`)
  }
  const subTitle = [
    node.modelLabel ? `${locale === 'en' ? 'Model' : 'Modelo'}: ${node.modelLabel}` : '',
    host ? `Host: ${host}${node.hostDetail ? ` · ${node.hostDetail}` : ''}` : '',
    timestampMs ? formatBrasiliaDateTime(timestampMs) : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const executionActive = node.executionActive === true
  const workspaceId = node.workspaceId ?? ''
  const branch = node.worktreeBranch ?? ''
  const identityKey = node.worktreeIdentityKey
  const hostId = node.hostId
  const agentSessionId = (node.agentSessionId ?? '').trim()
  const agentSessionAttr = agentSessionId
    ? `data-agent-session-id="${esc(agentSessionId)}"`
    : ''
  const showWorktree = Boolean(workspaceId) && executionActive
  const workspaceDetail = [workspaceId, branch ? `branch: ${branch}` : ''].filter(Boolean).join(' · ')
  const workspaceOpenTitle = localizeText(
    `Abrir worktree da execução no Orca — execução ativa${id ? ` (${id})` : ''}${workspaceDetail ? ` · ${workspaceDetail}` : ''}`,
    locale
  )
  const openWorkspace = showWorktree
    ? `<button type="button" class="mini-btn exec-open drawer-open-btn" data-open-workspace="${esc(workspaceId)}" data-workspace-branch="${esc(branch)}" ${identityKey ? `data-workspace-identity="${esc(identityKey)}"` : ''} ${hostId ? `data-workspace-host="${esc(hostId)}"` : ''} ${agentSessionAttr} data-open-dispatch="${esc(id)}" data-open-exec-state="active" title="${esc(workspaceOpenTitle)}">Worktree ↗</button>`
    : ''
  const reportOpen =
    Boolean(id) &&
    panelState.openWorkerReport?.dispatchId === id &&
    panelState.openWorkerReport.itemKey === currentDrawerItemKey()
  const workerOpenTitle = localizeText(
    `Abrir/focar sessão do ${workerLabelText} no Orca${workspaceDetail ? ` · ${workspaceDetail}` : ''}`,
    locale
  )
  const reportTitle = localizeText(
    `Abrir relatório final do ${workerLabelText}${id ? ` (${id})` : ''}${taskTitle ? ` · ${taskTitle}` : ''}`,
    locale
  )
  const workerNameControl =
    executionActive && workspaceId
      ? `<button type="button" class="exec-worker-name exec-worker-open" data-open-workspace="${esc(workspaceId)}" data-workspace-branch="${esc(branch)}" ${identityKey ? `data-workspace-identity="${esc(identityKey)}"` : ''} ${hostId ? `data-workspace-host="${esc(hostId)}"` : ''} ${agentSessionAttr} data-open-dispatch="${esc(id)}" data-open-exec-state="active" title="${esc(workerOpenTitle)}">${esc(workerLabelText)}</button>`
      : `<button type="button" class="exec-worker-name exec-worker-open" data-toggle-worker-report="${esc(id)}" aria-expanded="${reportOpen ? 'true' : 'false'}" title="${esc(reportTitle)}">${esc(workerLabelText)}</button>`
  const copyTitle = localizeText(technicalIdCopyTitle(id), locale)
  const copyButton = id
    ? `<button type="button" class="exec-copy-id" data-copy-dispatch-id="${esc(id)}" title="${esc(copyTitle)}" aria-label="${esc(copyTitle)}">⧉</button>`
    : ''
  const failed = node.statusTone === 'st-error'
  const failHtml =
    failed && node.failureSummary
      ? `<div class="exec-fail" title="${esc(node.failureSummary)}">⚠ ${esc(node.failureSummary)}</div>`
      : ''
  const rawDetails =
    node.rawFailure && node.rawFailure !== node.failureSummary
      ? `<details class="exec-raw"><summary title="${esc(node.rawFailure)}">${esc(localizeText('Mensagem técnica', locale))}</summary><code title="${esc(node.rawFailure)}">${esc(node.rawFailure)}</code></details>`
      : ''
  const usageHtml = renderWorkerUsageHtml(node, str, now)
  const dispatchDurationShown =
    Boolean(node.usage) && formatDispatchDuration(node.usage, now) !== '—'
  const dispatchPeakShown = Boolean(node.usage?.rounds && node.usage.rounds.rounds.length > 0)
  const insightSource = node.insight
  const insight =
    insightSource && insightSource.contextAlert !== node.contextAlert
      ? { ...insightSource, contextAlert: node.contextAlert }
      : insightSource
  const insightMeta = insight
    ? insightWorkerMetaHtml(insight, str, {
        omitModel: Boolean(modelShort),
        omitDuration: dispatchDurationShown,
        omitPeakContext: dispatchPeakShown
      })
    : ''
  const insightMetaHtml = insightMeta
    ? `<span class="exec-usage exec-usage-insights">${insightMeta}</span>`
    : ''
  const workerRunning =
    node.inProgress === true ||
    node.statusTone === 'st-work' ||
    /executando|working|running/i.test(node.statusLabel)
  const currentTool = (node.currentTool ?? '').trim()
  const liveToolText =
    workerRunning && currentTool
      ? `${locale === 'en' ? '⚡ Now' : '⚡ Agora'}: ${currentTool}`
      : ''
  const liveToolHtml = liveToolText
    ? `<div class="exec-inspector-live-tool" title="${esc(locale === 'en' ? `Tool running now: ${currentTool}` : `Ferramenta em execução agora: ${currentTool}`)}">${esc(liveToolText)}</div>`
    : ''
  const rowHtml = `<div class="exec-row${failed ? ' is-failed' : ''}" data-dom-key="exec:${esc(id || 'unknown')}" data-exec-dispatch="${esc(id)}" data-exec-inspector-row="1">
    <span class="exec-icon-slot" title="${esc(localizeText('Motor', locale))}">${iconHtml}</span>
    <span class="exec-id exec-worker-id" title="${esc(node.label)}" data-exec-dispatch="${esc(id)}">${workerNameControl}${copyButton}</span>
    <span class="exec-sub"${subTitle ? ` title="${esc(subTitle)}"` : ''}>${subParts.join(' · ') || '<span class="muted">—</span>'}</span>
    <span class="exec-actions">${openWorkspace}</span>
    ${usageHtml}
    ${insightMetaHtml}
    ${failHtml}
    ${rawDetails}
  </div>`
  return `${rowHtml}${liveToolHtml}`
}
