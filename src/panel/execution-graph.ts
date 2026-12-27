import { agentIconFor } from '../data/agent-icons'
import { deterministicAccentFor, mascotAssetFor } from '../data/bot-registry'
import {
  buildExecutionGraph,
  EXEC_GANTT_MIN_CTX_LABEL_PCT,
  executionGraphContextAlert,
  executionGraphContextTone,
  formatExecutionPeakContext,
  resolveExecutionNodePeakContext,
  resolveWorkerAgentIconSrc,
  roundSeriesHasCacheMiss,
  selectInitialExecutionNodeId,
  type ExecutionGraph,
  type ExecutionGraphChainChip,
  type ExecutionGraphContextTone,
  type ExecutionGraphGanttPhase,
  type ExecutionGraphGanttRow,
  type ExecutionGraphNode,
  type ExecutionGraphPeakContext
} from '../data/execution-graph'
import { translateUiTextToEnglish, type PanelLocale, type PanelStrings } from '../data/i18n'
import { insightWorkerMetaHtml } from '../data/item-insights-view'
import { technicalIdCopyTitle } from '../data/subcard-view'
import {
  formatTokenUsageBreakdown,
  formatDispatchDuration,
  hasTokenUsage,
  itemTelemetryState
} from '../data/usage-format'
import {
  cacheHitRate,
  contextTier,
  DEFAULT_ROUND_BARS,
  effectiveContextCap,
  formatCacheHitTooltip,
  formatContextPercent,
  formatRoundCount,
  formatRoundToken
} from '../data/usage-rounds'
import {
  formatBrasiliaDateTime,
  formatBrasiliaShortDateTime,
  resolveExecutionModel,
  shortModelDisplayName,
  shortModelName
} from '../data/view-helpers'
import type { AvatarSource, BotNode, ItemInsights, TaskFlowItem, TokenRoundSeries, TokenUsageSummary } from '../types'
import { roundBarsHtml } from './charts'
import {
  assetUrl,
  avatarHtml,
  currentDrawerItemKey,
  currentWorkerOrdinalIndexForItem,
  esc,
  panelStrings,
  relativeNow
} from './shared'
import { isTerminalItemStatus, panelState, resolveS5BotAvatar } from './state'
import { relativeAgo, shortBrtTime } from './time-format'

function localizeText(text: string, locale: PanelLocale): string {
  if (!text) return ''
  return locale === 'en' ? translateUiTextToEnglish(text) : text
}

function shortId(value: string, size = 8): string {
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

function renderCacheHitHtml(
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

function renderRoundsHtml(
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

function renderTokensHtml(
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

function renderWorkerInspectorRow(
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

function renderRootInspectorRow(
  node: ExecutionGraphNode,
  item: TaskFlowItem,
  str: PanelStrings,
  now: number
): string {
  const locale = str.locale
  const usage = item.usage
  const principal = usage?.principal
  const ownerName = node.botName || item.ownerBotName || localizeText('Bot principal', locale)
  const chatId = node.chatId ?? ''
  const hostId = node.hostId
  const ownerBotId = node.botId ?? item.ownerBotId
  const ownerFolder = node.botFolder ?? ''
  const chatButton = chatId
    ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(ownerBotId)}" data-bot-name="${esc(ownerName)}" data-bot-folder="${esc(ownerFolder)}" data-chat-id="${esc(chatId)}"${hostId ? ` data-host-id="${esc(hostId)}"` : ''} title="${esc(localizeText(`Abrir chat ${chatId} de ${ownerName} no Orca`, locale))}">${esc(str.drawerOpenChat)}</button>`
    : ''
  const tokens = principal?.tokens
  const series = principal?.rounds && principal.rounds.total > 0 && principal.rounds.rounds.length > 0 ? principal.rounds : undefined
  const cap = effectiveContextCap(
    principal?.modelContextLimit ??
      (typeof node.contextLimit === 'number' && Number.isFinite(node.contextLimit) && node.contextLimit > 0
        ? node.contextLimit
        : undefined)
  )
  const tokensHtml =
    tokens && hasTokenUsage(tokens)
      ? renderTokensHtml(tokens, series, locale, locale === 'en' ? 'Main bot tokens for the item window' : 'Tokens do bot principal na janela do item')
      : `<span class="muted exec-time" title="${esc(localizeText('Sem sessão nativa/tokens do bot principal nesta janela', locale))}">—</span>`
  const cacheHtml = series
    ? renderCacheHitHtml(
        tokens,
        series,
        usage?.tokensPartial === true,
        locale,
        locale === 'en' ? 'Main bot cache hit for the item window' : 'Cache hit do bot principal na janela do item'
      )
    : ''
  const roundsHtml = series
    ? renderRoundsHtml(
        series,
        cap,
        locale,
        locale === 'en' ? 'Main bot context per round' : 'Contexto por rodada do bot principal',
        resolveExecutionNodePeakContext(node)
      )
    : ''
  const startMs = usage?.createdAtMs
  const endMs = usage?.closedAtMs
  const start = typeof startMs === 'number' && Number.isFinite(startMs) && startMs > 0 ? formatBrasiliaShortDateTime(startMs) : ''
  const end = typeof endMs === 'number' && Number.isFinite(endMs) && endMs > 0
    ? formatBrasiliaShortDateTime(endMs)
    : locale === 'en'
      ? 'now'
      : 'agora'
  const windowLabel = start ? `${start} → ${end}` : ''
  const windowTitle = windowLabel
    ? localizeText(`Janela do item em BRT: ${windowLabel}`, locale)
    : ''
  const chatShort = shortId(chatId)
  const subText = chatId
    ? `chat ${esc(chatShort)}`
    : esc(localizeText('chat sem sessão', locale))
  const subTitle = chatId
    ? `Chat ${chatId}`
    : localizeText('Chat sem sessão nativa', locale)
  const nameLabel = `${localizeText('Bot principal', locale)} · ${ownerName}`
  return `<div class="exec-row exec-principal" data-dom-key="principal:${esc(item.number)}" data-exec-root-row="1">
    <span class="exec-icon-slot" title="${esc(localizeText('Bot principal que tocou o item', locale))}"><span class="exec-bot-dot" aria-hidden="true"></span></span>
    <span class="exec-principal-name" title="${esc(localizeText(`Bot principal · ${ownerName}`, locale))}">${esc(nameLabel)}</span>
    <span class="exec-sub" title="${esc(subTitle)}">${subText}</span>
    <span class="exec-actions">${chatButton}</span>
    <span class="exec-usage">${tokensHtml}${cacheHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(windowTitle)}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

function renderHandoffInspectorRow(
  node: ExecutionGraphNode,
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  str: PanelStrings,
  now: number
): string {
  const locale = str.locale
  const session = node.delegatedSession
  const botName = node.botName ?? ''
  const chatId = node.chatId ?? ''
  const targetBotId = node.botId ?? ''
  const targetFolder = node.botFolder ?? ''
  const hostId = node.hostId
  const chatButton =
    targetBotId && botName && chatId
      ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(targetBotId)}" data-bot-name="${esc(botName)}" data-bot-folder="${esc(targetFolder)}" data-chat-id="${esc(chatId)}"${hostId ? ` data-host-id="${esc(hostId)}"` : ''} title="${esc(localizeText(`${str.drawerOpenChat} · ${botName}`, locale))}">${esc(str.drawerOpenChat)}</button>`
      : ''
  if (!session) {
    const avatarSource = node.avatar ?? { kind: 'asset' as const, src: mascotAssetFor(targetBotId || botName || 'handoff') }
    const accent = node.accentHex ?? deterministicAccentFor(targetBotId || botName || 'handoff')
    const avatar = avatarHtml(avatarSource, accent, botName || 'Handoff', 'xs')
    const subject = node.subject ?? ''
    const subParts = [subject, chatId ? `chat ${shortId(chatId)}` : ''].filter(Boolean)
    const metaTitle = [subject, node.messageId, chatId].filter(Boolean).join(' · ')
    return `<div class="exec-row exec-principal exec-handoff-head" data-dom-key="handoff:${esc(node.handoffId || node.id)}" data-exec-handoff-row="1">
      <span class="exec-icon-slot" title="${esc(botName || 'Handoff')}">${avatar}</span>
      <span class="exec-principal-name exec-handoff-name" title="${esc([node.label, subject].filter(Boolean).join(' · '))}">${esc(node.label)}</span>
      <span class="exec-sub"${metaTitle ? ` title="${esc(metaTitle)}"` : ''}>${esc(subParts.join(' · ') || localizeText('Coordenação', locale))}</span>
      <span class="exec-actions">${chatButton}</span>
    </div>`
  }
  const sessionId = (session.sessionId ?? node.sessionId ?? '').trim()
  const shortChat = shortId(sessionId)
  const subject = (session.subject ?? node.subject ?? '').trim()
  const depth = typeof session.depth === 'number' && session.depth > 1
    ? locale === 'en'
      ? `level ${session.depth}`
      : `nível ${session.depth}`
    : ''
  const modelLabelRaw = (session.modelLabel ?? session.model ?? '').trim()
  const resolvedModel = resolveExecutionModel(
    modelLabelRaw ? [{ modelLabel: modelLabelRaw, modelStatus: 'standard' }] : []
  )
  const modelShort = resolvedModel.label
    ? shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)
    : ''
  const tokens = session.tokens
  const series = session.rounds && session.rounds.total > 0 && session.rounds.rounds.length > 0 ? session.rounds : undefined
  const cap = effectiveContextCap(
    session.modelContextLimit ??
      (typeof ownerBot?.modelContextLimit === 'number' &&
      Number.isFinite(ownerBot.modelContextLimit) &&
      ownerBot.modelContextLimit > 0
        ? ownerBot.modelContextLimit
        : undefined)
  )
  const tokensHtml = renderTokensHtml(
    tokens,
    series,
    locale,
    locale === 'en' ? 'Handoff chat tokens for the item window' : 'Tokens do chat de handoff na janela do item'
  ) || `<span class="muted exec-time" title="${esc(localizeText('Sem tokens locais desta sessão de handoff', locale))}">—</span>`
  const cacheHtml = series
    ? renderCacheHitHtml(
        tokens,
        series,
        session.tokensPartial === true,
        locale,
        locale === 'en' ? 'Handoff chat cache hit for the item window' : 'Cache hit do chat de handoff na janela do item'
      )
    : ''
  const roundsHtml = series
    ? renderRoundsHtml(
        series,
        cap,
        locale,
        locale === 'en' ? 'Handoff chat context per round' : 'Contexto por rodada do chat de handoff',
        resolveExecutionNodePeakContext(node)
      )
    : ''
  const startMs =
    node.windowStartedAtMs ??
    (typeof session.createdAtMs === 'number' && Number.isFinite(session.createdAtMs)
      ? session.createdAtMs
      : item.usage?.createdAtMs)
  const endMs =
    node.windowEndedAtMs ??
    (typeof item.usage?.closedAtMs === 'number' && Number.isFinite(item.usage.closedAtMs)
      ? item.usage.closedAtMs
      : now)
  const windowLabel =
    typeof startMs === 'number' && Number.isFinite(startMs) && startMs > 0
      ? `${formatBrasiliaShortDateTime(startMs)} → ${formatBrasiliaShortDateTime(endMs)}`
      : ''
  const subParts = [session.messageId, shortChat ? `chat ${shortChat}` : '', depth].filter(Boolean)
  const subTitle = [subject, session.messageId, sessionId, depth].filter(Boolean).join(' · ')
  const avatarSource = node.avatar ?? {
    kind: 'asset' as const,
    src: mascotAssetFor(targetBotId || botName || 'handoff')
  }
  const accent = node.accentHex ?? deterministicAccentFor(targetBotId || botName || 'handoff')
  const avatar = avatarHtml(avatarSource, accent, botName || 'Handoff', 'xs')
  const roleTagHtml = node.roleTag
    ? `<span class="exec-window exec-role-tag" title="${esc([node.roleTag, botName].filter(Boolean).join(' · '))}">${esc(node.roleTag)}</span>`
    : ''
  return `<div class="exec-row exec-principal exec-delegated-session" data-dom-key="delegated:${esc(sessionId)}" data-exec-inspector-row="1" data-delegated-session="${esc(sessionId)}" data-delegated-msg="${esc(session.messageId ?? '')}">
    <span class="exec-icon-slot" title="${esc(depth || localizeText('Chat de handoff delegado', locale))}">${avatar}</span>
    <span class="exec-principal-name" title="${esc([node.label, subject].filter(Boolean).join(' · '))}">${esc(node.label)}</span>
    <span class="exec-sub" title="${esc(subTitle)}">${esc(subParts.join(' · ') || localizeText('Coordenação', locale))}</span>
    <span class="exec-actions">${chatButton}</span>
    <span class="exec-usage">${roleTagHtml}${modelShort ? `<span class="exec-window exec-model" title="${esc(localizeText(`Modelo da sessão: ${resolvedModel.label}`, locale))}">${esc(modelShort)}</span>` : ''}${tokensHtml}${cacheHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(localizeText(`Janela do handoff em BRT: ${windowLabel}`, locale))}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

function renderValidatorInspectorRow(
  node: ExecutionGraphNode,
  item: TaskFlowItem,
  str: PanelStrings,
  now: number
): string {
  const locale = str.locale
  const session = node.delegatedSession
  const botName = node.botName || node.label
  const targetBotId = node.botId ?? ''
  const targetFolder = node.botFolder ?? ''
  const chatId = node.chatId ?? session?.chatId ?? session?.sessionId ?? ''
  const sessionId = node.sessionId ?? session?.sessionId ?? chatId
  const hostId = node.hostId
  const avatarSource = node.avatar ?? {
    kind: 'asset' as const,
    src: mascotAssetFor(targetBotId || botName || 'validator')
  }
  const accent = node.accentHex ?? deterministicAccentFor(targetBotId || botName || 'validator')
  const avatar = avatarHtml(avatarSource, accent, botName || str.execKindValidator, 'xs')
  const roleTitle = [node.roleTag, botName].filter(Boolean).join(' · ')
  const fallbackRole = localizeText('Validador', locale)
  const chatButton =
    targetBotId && botName && chatId
      ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(targetBotId)}" data-bot-name="${esc(botName)}" data-bot-folder="${esc(targetFolder)}" data-chat-id="${esc(chatId)}"${hostId ? ` data-host-id="${esc(hostId)}"` : ''} title="${esc(localizeText(`Abrir chat de ${botName} no Orca`, locale))}">${esc(str.drawerOpenChat)}</button>`
      : ''
  const roleTagHtml = node.roleTag
    ? `<span class="exec-window exec-role-tag" title="${esc(roleTitle)}">${esc(node.roleTag)}</span>`
    : ''
  if (!session) {
    const subject = node.subject ?? ''
    const subParts = [subject, chatId ? `chat ${shortId(chatId)}` : ''].filter(Boolean)
    const metaTitle = [subject, node.messageId, chatId, node.roleTag].filter(Boolean).join(' · ')
    return `<div class="exec-row exec-principal exec-validator" data-dom-key="validator:${esc(node.id)}" data-exec-inspector-row="1" data-exec-validator="${esc(node.id)}">
      <span class="exec-icon-slot" title="${esc(roleTitle)}">${avatar}</span>
      <span class="exec-principal-name" title="${esc(roleTitle)}">${esc(botName)}</span>
      <span class="exec-sub"${metaTitle ? ` title="${esc(metaTitle)}"` : ''}>${esc(subParts.join(' · ') || node.roleTag || fallbackRole)}</span>
      <span class="exec-actions">${chatButton}</span>
      ${roleTagHtml ? `<span class="exec-usage">${roleTagHtml}</span>` : ''}
    </div>`
  }
  const sessionIdResolved = (session.sessionId ?? sessionId ?? '').trim()
  const shortChat = shortId(sessionIdResolved)
  const subject = (session.subject ?? node.subject ?? '').trim()
  const depth =
    typeof session.depth === 'number' && session.depth > 1
      ? locale === 'en'
        ? `level ${session.depth}`
        : `nível ${session.depth}`
      : ''
  const modelLabelRaw = (session.modelLabel ?? session.model ?? '').trim()
  const resolvedModel = resolveExecutionModel(
    modelLabelRaw ? [{ modelLabel: modelLabelRaw, modelStatus: 'standard' }] : []
  )
  const modelShort = resolvedModel.label
    ? shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)
    : ''
  const tokens = session.tokens
  const series =
    session.rounds && session.rounds.total > 0 && session.rounds.rounds.length > 0
      ? session.rounds
      : undefined
  const cap = effectiveContextCap(
    session.modelContextLimit ??
      (typeof item.usage?.principal?.modelContextLimit === 'number' &&
      Number.isFinite(item.usage.principal.modelContextLimit) &&
      item.usage.principal.modelContextLimit > 0
        ? item.usage.principal.modelContextLimit
        : undefined)
  )
  const tokensHtml =
    renderTokensHtml(
      tokens,
      series,
      locale,
      locale === 'en' ? 'Validation chat tokens for the item window' : 'Tokens do chat de validação na janela do item'
    ) ||
    `<span class="muted exec-time" title="${esc(localizeText('Sem tokens locais desta sessão de validação', locale))}">—</span>`
  const cacheHtml = series
    ? renderCacheHitHtml(
        tokens,
        series,
        session.tokensPartial === true,
        locale,
        locale === 'en' ? 'Validation chat cache hit for the item window' : 'Cache hit do chat de validação na janela do item'
      )
    : ''
  const roundsHtml = series
    ? renderRoundsHtml(
        series,
        cap,
        locale,
        locale === 'en' ? 'Validation chat context per round' : 'Contexto por rodada do chat de validação',
        resolveExecutionNodePeakContext(node)
      )
    : ''
  const startMs =
    node.windowStartedAtMs ??
    (typeof session.createdAtMs === 'number' && Number.isFinite(session.createdAtMs)
      ? session.createdAtMs
      : item.usage?.createdAtMs)
  const endMs =
    node.windowEndedAtMs ??
    (typeof item.usage?.closedAtMs === 'number' && Number.isFinite(item.usage.closedAtMs)
      ? item.usage.closedAtMs
      : now)
  const windowLabel =
    typeof startMs === 'number' && Number.isFinite(startMs) && startMs > 0
      ? `${formatBrasiliaShortDateTime(startMs)} → ${formatBrasiliaShortDateTime(endMs)}`
      : ''
  const subParts = [session.messageId, shortChat ? `chat ${shortChat}` : '', depth].filter(Boolean)
  const subTitle = [subject, session.messageId, sessionIdResolved, depth, node.roleTag]
    .filter(Boolean)
    .join(' · ')
  return `<div class="exec-row exec-principal exec-delegated-session exec-validator" data-dom-key="validator:${esc(node.id)}" data-exec-inspector-row="1" data-exec-validator="${esc(node.id)}" data-delegated-session="${esc(sessionIdResolved)}" data-delegated-msg="${esc(session.messageId ?? '')}">
    <span class="exec-icon-slot" title="${esc(roleTitle)}">${avatar}</span>
    <span class="exec-principal-name" title="${esc(roleTitle)}">${esc(botName)}</span>
    <span class="exec-sub" title="${esc(subTitle)}">${esc(subParts.join(' · ') || node.roleTag || fallbackRole)}</span>
    <span class="exec-actions">${chatButton}</span>
    <span class="exec-usage">${roleTagHtml}${modelShort ? `<span class="exec-window exec-model" title="${esc(localizeText(`Modelo da sessão: ${resolvedModel.label}`, locale))}">${esc(modelShort)}</span>` : ''}${tokensHtml}${cacheHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(localizeText(`Janela da validação em BRT: ${windowLabel}`, locale))}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

function renderInspector(args: {
  node: ExecutionGraphNode
  item: TaskFlowItem
  ownerBot: BotNode | undefined
  str: PanelStrings
  now: number
}): string {
  const { node, item, ownerBot, str, now } = args
  const kindLabel =
    node.kind === 'worker'
      ? str.execKindWorker
      : node.kind === 'root'
        ? str.execKindRoot
        : node.kind === 'validator'
          ? node.roleTag || str.execKindValidator
          : node.roleTag || str.execKindHandoff
  const statusTitle =
    str.locale === 'en'
      ? `${node.kind === 'root' ? 'Item status' : node.kind === 'worker' ? 'Worker state' : kindLabel}: ${node.statusLabel}`
      : localizeText(node.statusTitle || node.statusLabel, str.locale)
  const body =
    node.kind === 'worker'
      ? renderWorkerInspectorRow(node, str, now)
      : node.kind === 'validator'
        ? renderValidatorInspectorRow(node, item, str, now)
        : node.kind === 'handoff'
          ? renderHandoffInspectorRow(node, item, ownerBot, str, now)
          : renderRootInspectorRow(node, item, str, now)
  const telemetryState = itemTelemetryState(item.usage)
  const nodeRunning =
    node.kind === 'worker'
      ? node.inProgress === true ||
        node.statusTone === 'st-work' ||
        /executando|working|running/i.test(node.statusLabel)
      : node.statusTone === 'st-work'
  const liveSuppressed = isTerminalItemStatus(item.status) || !nodeRunning
  const telemetryBadge =
    telemetryState === 'live' && !liveSuppressed
      ? `<span class="exec-inspector-telemetry is-live" data-telemetry-state="live" title="${esc(str.locale === 'en' ? 'Telemetry live while the item is running' : 'Telemetria ao vivo enquanto o item está em andamento')}">${str.locale === 'en' ? 'live' : 'ao vivo'}</span>`
      : telemetryState === 'partial'
        ? `<span class="exec-inspector-telemetry is-partial" data-telemetry-state="partial" title="${esc(str.locale === 'en' ? 'Partial telemetry: some participant has no reading' : 'Telemetria parcial: algum participante sem leitura')}">${str.locale === 'en' ? 'partial' : 'parcial'}</span>`
        : ''
  return `<div class="exec-inspector" data-exec-inspector="1" data-exec-inspector-node="${esc(node.id)}" data-exec-inspector-kind="${node.kind}" data-dom-key="exec-inspector:${esc(node.id)}">
    <div class="exec-inspector-head">
      <span class="k exec-inspector-title">${esc(str.execInspectorTitle)}</span>
      <span class="exec-inspector-kind">${esc(kindLabel)}</span>
      ${telemetryBadge}
      <span class="pill exec-state ${esc(node.statusTone)}" title="${esc(statusTitle)}">${esc(node.statusLabel)}</span>
    </div>
    <div class="exec-inspector-body">${body}</div>
  </div>`
}

function safeHexColor(value: string | undefined): string {
  const clean = (value ?? '').trim()
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(clean) ? clean : ''
}

function renderGraphLegend(str: PanelStrings): string {
  const items: Array<[string, string]> = [
    ['blue', str.execLegendRoot],
    ['purple', str.execLegendHandoff],
    ['green', str.execLegendOk],
    ['amber', str.execLegendWarn],
    ['idle', str.execLegendIdle]
  ]
  return `<div class="exec-graph-legend" role="list" aria-label="${esc(str.execLegendLabel)}">${items
    .map(
      ([tone, label]) =>
        `<span class="exec-graph-legend-item" role="listitem"><span class="exec-graph-legend-dot tone-${tone}" aria-hidden="true"></span>${esc(label)}</span>`
    )
    .join('')}</div>`
}

function resolveAvatarForNode(
  botId: string | undefined,
  botName: string | undefined,
  fallback: ExecutionGraphNode['avatar']
): AvatarSource {
  const cached = resolveS5BotAvatar(botId, botName)
  if (cached) return cached
  const src = typeof fallback?.src === 'string' ? fallback.src.trim() : ''
  if (src) {
    return {
      kind: fallback?.kind ?? (src.startsWith('data:') ? 'data' : 'asset'),
      src
    }
  }
  return { kind: 'fallback', src: null }
}

function nodeAccentHex(
  botId: string | undefined,
  botName: string | undefined,
  accentHex: string | undefined,
  fallbackKey: string | undefined
): string {
  const clean = safeHexColor(accentHex)
  if (clean) return clean
  return deterministicAccentFor(botId || botName || fallbackKey || 'bot')
}

function renderChainChipHtml(
  chip: ExecutionGraphChainChip,
  selectedId: string | null,
  str: PanelStrings
): string {
  const selected = chip.nodeId === selectedId
  const avatar = resolveAvatarForNode(chip.botId, chip.botName ?? chip.label, chip.avatar)
  const accent = nodeAccentHex(chip.botId, chip.botName, chip.accentHex, chip.nodeId)
  const avatarMarkup = avatarHtml(avatar, accent, chip.botName || chip.label || 'Bot', 'xs')
  const aria = localizeText(chip.ariaLabel, str.locale)
  const title = localizeText(chip.title, str.locale)
  return `<div class="exec-graph-chain-chip tone-${chip.tone}${selected ? ' is-selected' : ''}" data-exec-graph-node="${esc(chip.nodeId)}" data-exec-node-id="${esc(chip.nodeId)}" data-exec-graph-chain-chip="1" data-exec-node-kind="${chip.kind}" data-exec-node-role="${esc(chip.roleLabel)}" data-tone="${chip.tone}" data-selected="${selected ? 'true' : 'false'}" role="button" tabindex="0" aria-pressed="${selected ? 'true' : 'false'}" aria-label="${esc(aria)}" title="${esc(title)}"><span class="exec-graph-chain-avatar" aria-hidden="true">${avatarMarkup}</span><span class="exec-graph-chain-name">${esc(chip.label)}</span></div>`
}

function renderGanttIconHtml(entry: ExecutionGraphGanttPhase): string {
  if (entry.iconKind === 'agent') {
    const src = resolveWorkerAgentIconSrc({ agentIconSrc: entry.agentIconSrc })
    return `<img class="exec-icon exec-graph-node-agent-icon exec-graph-gantt-icon" src="${esc(assetUrl(src))}" alt="" loading="lazy" draggable="false" />`
  }
  const avatar = resolveAvatarForNode(entry.botId, entry.botName ?? entry.label, entry.avatar)
  const accent = nodeAccentHex(entry.botId, entry.botName, entry.accentHex, entry.nodeId)
  return avatarHtml(avatar, accent, entry.botName || entry.label || 'Bot', 'xs')
}

type GanttTooltipEntry = ExecutionGraphGanttPhase

function ganttTooltipTitle(entry: GanttTooltipEntry, str: PanelStrings): string {
  const shortLabel = localizeText(entry.shortLabel || entry.label, str.locale).trim()
  const fullTitle = localizeText(entry.fullTitle, str.locale).trim()
  if (!fullTitle) return shortLabel
  const subtitle = shortLabel.includes(' · ')
    ? shortLabel.split(' · ').slice(1).join(' · ').trim()
    : ''
  const normalizedFull = fullTitle.toLowerCase()
  if (
    normalizedFull === shortLabel.toLowerCase() ||
    (subtitle && normalizedFull === subtitle.toLowerCase())
  ) {
    return shortLabel
  }
  return `${shortLabel} — ${fullTitle}`
}

function ganttStatusToneClass(entry: GanttTooltipEntry): string {
  const tone = entry.statusTone
  return tone === 'ok' ||
    tone === 'run' ||
    tone === 'warn' ||
    tone === 'err' ||
    tone === 'idle' ||
    tone === 'handoff'
    ? tone
    : 'idle'
}

function renderGanttTooltipInnerHtml(entry: GanttTooltipEntry, str: PanelStrings): string {
  const title = ganttTooltipTitle(entry, str)
  const statusLabel = localizeText(entry.statusLabel, str.locale).trim()
  const statusTone = ganttStatusToneClass(entry)
  const statusHtml = statusLabel
    ? `<span class="exec-gantt-tooltip-status is-${statusTone}" data-tooltip-status="${statusTone}">● ${esc(statusLabel)}</span>`
    : ''
  const headHtml = `<div class="exec-gantt-tooltip-line exec-gantt-tooltip-head"><span class="exec-gantt-tooltip-title">${esc(title)}</span>${statusHtml}</div>`

  const windowLabel = localizeText(entry.timeWindowLabel, str.locale).trim()
  const durationLabel = localizeText(entry.durationLabel, str.locale).trim()
  const roundsLabel = localizeText(entry.roundsLabel, str.locale).trim()
  const metaParts: string[] = []
  if (windowLabel) {
    metaParts.push(`<span class="exec-gantt-tooltip-window">🕒 ${esc(windowLabel)}</span>`)
  }
  if (durationLabel) metaParts.push(`<strong class="exec-gantt-tooltip-dur">${esc(durationLabel)}</strong>`)
  if (roundsLabel) {
    metaParts.push(`<span class="exec-gantt-tooltip-rounds">${esc(roundsLabel)}</span>`)
  }
  const metaHtml = metaParts.length
    ? `<div class="exec-gantt-tooltip-line exec-gantt-tooltip-meta">${metaParts.join('<span class="exec-gantt-tooltip-sep" aria-hidden="true">·</span>')}</div>`
    : ''

  const rawPeakPct =
    typeof entry.peakPct === 'number' && Number.isFinite(entry.peakPct) ? entry.peakPct : null
  const peakTokensLabel = localizeText(entry.peakTokensLabel, str.locale).trim()
  const peakPctLabel = localizeText(entry.peakPctLabel, str.locale).trim()
  const parsedPctLabel = /^(\d+(?:[.,]\d+)?)%$/.exec(peakPctLabel)
  const peakPctNumber =
    rawPeakPct !== null
      ? rawPeakPct
      : parsedPctLabel
        ? Number(parsedPctLabel[1].replace(',', '.'))
        : null
  const peakPct =
    peakPctNumber !== null && Number.isFinite(peakPctNumber)
      ? Math.max(0, Math.min(100, peakPctNumber))
      : null
  const cacheHitPct =
    typeof entry.cacheHitPct === 'number' && Number.isFinite(entry.cacheHitPct)
      ? Math.max(0, Math.min(100, Math.round(entry.cacheHitPct)))
      : null
  let contextHtml = ''
  if (peakPct !== null || peakPctLabel || peakTokensLabel || cacheHitPct !== null) {
    const alert = entry.contextAlert === true || executionGraphContextAlert(peakPct ?? undefined)
    const tone = alert ? 'warn' : 'ok'
    const parts: string[] = [
      `<span class="exec-gantt-tooltip-context-label">${esc(str.execGanttPeakContext)}:</span>`
    ]
    if (peakPct !== null || peakPctLabel) {
      const width =
        peakPct !== null ? Math.round(peakPct * 10) / 10 : Math.round(Number(parsedPctLabel?.[1]?.replace(',', '.') ?? 0) * 10) / 10
      const pctDisplay = peakPctLabel || (peakPct !== null ? `${Math.round(peakPct)}%` : '')
      const pctText = `${pctDisplay}${peakTokensLabel ? ` (${peakTokensLabel})` : ''}`
      parts.push(
        `<span class="exec-gantt-tooltip-meter is-${tone}" data-peak-tone="${tone}" aria-hidden="true"><i class="exec-gantt-tooltip-meter-fill" style="width:${width}%"></i></span>`
      )
      parts.push(
        `<strong class="exec-gantt-tooltip-pct is-${tone}">${esc(pctText)}</strong>`
      )
    } else if (peakTokensLabel) {
      parts.push(`<strong class="exec-gantt-tooltip-pct">${esc(peakTokensLabel)}</strong>`)
    }
    if (cacheHitPct !== null) {
      parts.push('<span class="exec-gantt-tooltip-sep" aria-hidden="true">·</span>')
      const cacheTone = entry.cacheHitTone
      const cacheToneClass = cacheTone ? ` is-${cacheTone}` : ''
      parts.push(
        `<span class="exec-gantt-tooltip-cache${cacheToneClass}">${esc(str.execGanttCacheHit)} ${cacheHitPct}%</span>`
      )
    }
    contextHtml = `<div class="exec-gantt-tooltip-line exec-gantt-tooltip-context" data-gantt-context="1">${parts.join('')}</div>`
  }
  return `${headHtml}${metaHtml}${contextHtml}`
}

function renderGanttPhaseHtml(
  phase: ExecutionGraphGanttPhase,
  selectedId: string | null,
  str: PanelStrings,
  position: 'previous' | 'following'
): string {
  const selected = phase.nodeId === selectedId
  const aria = localizeText(phase.ariaLabel, str.locale)
  const edgeAttrs = phase.incomingEdgeId
    ? ` data-exec-graph-edge="${esc(phase.incomingEdgeId)}" data-edge-kind="${esc(phase.incomingEdgeKind ?? '')}"`
    : ''
  return `<div class="exec-graph-gantt-phase tone-${phase.tone}${selected ? ' is-selected' : ''}" data-exec-graph-node="${esc(phase.nodeId)}" data-exec-node-id="${esc(phase.nodeId)}" data-exec-graph-phase="${position}" data-exec-node-kind="${phase.kind}" data-exec-node-role="${esc(phase.roleLabel)}" data-tone="${phase.tone}" data-selected="${selected ? 'true' : 'false'}" role="button" tabindex="0" aria-pressed="${selected ? 'true' : 'false'}" aria-label="${esc(aria)}"${edgeAttrs}>${renderGanttIconHtml(phase)}<span class="exec-graph-gantt-phase-label">${esc(phase.label)}</span><span class="exec-graph-gantt-phase-range">${esc(phase.rangeLabel)}</span><span class="exec-graph-gantt-phase-dur">${esc(phase.durationLabel)}</span></div>`
}

function renderGanttRowHtml(
  row: ExecutionGraphGanttRow,
  selectedId: string | null,
  str: PanelStrings
): string {
  const selected = row.nodeId === selectedId
  const left = Number.isFinite(row.leftPct) ? Math.min(100, Math.max(0, row.leftPct)) : 0
  const width = Number.isFinite(row.widthPct) ? Math.min(100, Math.max(0, row.widthPct)) : 0
  const aria = localizeText(row.ariaLabel, str.locale)
  const shortLabel = localizeText(row.shortLabel || row.label, str.locale)
  const showBarText = Boolean(row.barText) && width >= EXEC_GANTT_MIN_CTX_LABEL_PCT
  const edgeAttrs = row.incomingEdgeId
    ? ` data-exec-graph-edge="${esc(row.incomingEdgeId)}" data-edge-kind="${esc(row.incomingEdgeKind ?? '')}"`
    : ''
  return `<div class="exec-graph-gantt-row tone-${row.tone}${selected ? ' is-selected' : ''}" data-exec-graph-node="${esc(row.nodeId)}" data-exec-node-id="${esc(row.nodeId)}" data-exec-gantt-row="${esc(row.nodeId)}" data-exec-node-kind="${row.kind}" data-exec-node-role="${esc(row.roleLabel)}" data-tone="${row.tone}" data-selected="${selected ? 'true' : 'false'}" data-ctx-measured="${row.contextMeasured ? 'true' : 'false'}" role="button" tabindex="0" aria-pressed="${selected ? 'true' : 'false'}" aria-label="${esc(aria)}"${edgeAttrs}><span class="exec-graph-gantt-name">${renderGanttIconHtml(row)}<span class="exec-graph-gantt-label">${esc(shortLabel)}</span></span><span class="exec-graph-gantt-track" data-exec-gantt-track="1"><span class="exec-graph-gantt-bar tone-${row.tone}${row.contextAlert ? ' is-alert' : ''}" data-exec-gantt-bar="1" style="left:${esc(String(left))}%;width:${esc(String(width))}%">${showBarText ? `<span class="exec-graph-gantt-bar-text">${esc(row.barText)}</span>` : ''}</span></span><span class="exec-graph-gantt-dur">${esc(row.durationLabel)}</span></div>`
}

function renderMacroChainHtml(
  graph: ExecutionGraph,
  selectedId: string | null,
  str: PanelStrings
): string {
  const chips = graph.macroChain
  if (!chips || chips.length === 0) return ''
  const arrow = '<span class="exec-graph-chain-arrow" aria-hidden="true">→</span>'
  return `<div class="exec-graph-chain" data-exec-graph-chain="1" role="group" aria-label="${esc(str.execChainAria(chips.length))}">${chips
    .map((chip) => renderChainChipHtml(chip, selectedId, str))
    .join(arrow)}</div>`
}

function renderGanttHtml(
  graph: ExecutionGraph,
  selectedId: string | null,
  str: PanelStrings
): string {
  const gantt = graph.gantt
  if (!gantt || gantt.rows.length === 0) return ''
  const pauseHtml =
    gantt.hasLongPause && gantt.gapMs > 0
      ? `<span class="exec-graph-gantt-pause" data-exec-gantt-pause="1">⏸ ${esc(str.execGanttPause(gantt.gapLabel))}</span>`
      : ''
  const previousHtml =
    gantt.previousPhases.length > 0
      ? `<div class="exec-graph-gantt-phases" data-exec-gantt-phases="previous" role="group" aria-label="${esc(str.execGanttPreviousPhase)}"><span class="exec-graph-gantt-phases-label">${esc(str.execGanttPreviousPhase)}</span>${gantt.previousPhases
          .map((phase) => renderGanttPhaseHtml(phase, selectedId, str, 'previous'))
          .join('')}${pauseHtml}</div>`
      : ''
  const followingHtml =
    gantt.followingPhases.length > 0
      ? `<div class="exec-graph-gantt-phases" data-exec-gantt-phases="following" role="group" aria-label="${esc(str.execGanttFollowingPhase)}"><span class="exec-graph-gantt-phases-label">${esc(str.execGanttFollowingPhase)}</span>${gantt.followingPhases
          .map((phase) => renderGanttPhaseHtml(phase, selectedId, str, 'following'))
          .join('')}${previousHtml ? '' : pauseHtml}</div>`
      : ''
  const showAxis = gantt.rows.length > 1 && gantt.axisTicks.length > 0
  const axis = showAxis
    ? `<div class="exec-graph-gantt-axis" data-exec-gantt-axis="1" role="group" aria-label="${esc(str.execGanttAxisLabel)}"><span class="exec-graph-gantt-axis-gutter" aria-hidden="true"></span><div class="exec-graph-gantt-axis-track">${gantt.axisTicks
        .map(
          (tick) =>
            `<span class="exec-graph-gantt-tick" data-exec-gantt-tick="1" style="left:${esc(String(tick.leftPct))}%">${esc(tick.label)}</span>`
        )
        .join('')}</div><span class="exec-graph-gantt-axis-unit">BRT</span></div>`
    : ''
  const rowsHtml = gantt.rows
    .map((row) => renderGanttRowHtml(row, selectedId, str))
    .join('')
  const tooltipEntries: GanttTooltipEntry[] = [
    ...gantt.rows,
    ...gantt.previousPhases,
    ...gantt.followingPhases
  ]
  const selectedEntry = tooltipEntries.find((entry) => entry.nodeId === selectedId)
  const tooltipEntry = selectedEntry ?? gantt.rows[0]
  const tooltipHtml = tooltipEntry
    ? `<div class="exec-gantt-tooltip" data-exec-gantt-tooltip="1" data-tooltip-node="${esc(tooltipEntry.nodeId)}" role="status" aria-live="polite">${renderGanttTooltipInnerHtml(tooltipEntry, str)}</div>`
    : ''
  const tooltipTemplates = tooltipEntries
    .map(
      (entry) =>
        `<template data-exec-gantt-tooltip-template="${esc(entry.nodeId)}">${renderGanttTooltipInnerHtml(entry, str)}</template>`
    )
    .join('')
  return `${previousHtml}<div class="exec-graph-gantt" data-exec-gantt="1" data-exec-gantt-rows="${gantt.rows.length}" data-exec-gantt-window="${esc(gantt.windowLabel)}" data-exec-gantt-pause="${gantt.hasLongPause ? '1' : '0'}" role="group" aria-label="${esc(str.execGanttAria(gantt.rows.length))}">${axis}${rowsHtml}${tooltipHtml}${tooltipTemplates}</div>${followingHtml}`
}

function graphInputFor(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  insights: ItemInsights | undefined
): ExecutionGraph {
  const snapshot = panelState.snapshot
  const str = panelStrings(snapshot)
  return buildExecutionGraph({
    item,
    ...(ownerBot ? { ownerBot } : {}),
    ...(insights ? { insights } : {}),
    bots: snapshot?.bots ?? [],
    ...(snapshot?.sessionBots ? { sessionBots: snapshot.sessionBots } : {}),
    ordinals: currentWorkerOrdinalIndexForItem(item),
    nowMs: relativeNow(snapshot),
    localize: (text: string) => localizeText(text, str.locale)
  })
}

export function buildDrawerExecutionGraph(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  insights: ItemInsights | undefined
): ExecutionGraph {
  return graphInputFor(item, ownerBot, insights)
}

function graphLooksRich(graph: ExecutionGraph): boolean {
  return graph.nodes.some(
    (node) =>
      node.kind === 'handoff' ||
      node.kind === 'validator' ||
      (node.kind === 'worker' && (node.insight || node.usage || node.timelineNode)) ||
      (node.kind === 'root' && (Boolean(node.tokens) || Boolean(node.rounds)))
  )
}

function resolveSelection(graph: ExecutionGraph): string | null {
  const itemKey = currentDrawerItemKey()
  const selected = panelState.execGraphSelectedNodeId
  const sameItem = panelState.execGraphSelectionItemKey === itemKey
  const selectedValid = Boolean(selected) && graph.nodes.some((node) => node.id === selected)
  const rich = graphLooksRich(graph)
  if (sameItem && selectedValid && (panelState.execGraphSelectionSettled || !rich)) {
    return selected
  }
  const next = selectInitialExecutionNodeId(graph)
  panelState.execGraphSelectedNodeId = next
  panelState.execGraphSelectionItemKey = itemKey
  panelState.execGraphSelectionSettled = rich
  return next
}

export function setDrawerExecutionSelection(nodeId: string): void {
  const clean = (nodeId ?? '').trim()
  if (!clean) return
  panelState.execGraphSelectedNodeId = clean
  panelState.execGraphSelectionItemKey = currentDrawerItemKey()
  panelState.execGraphSelectionSettled = true
}

export function setDrawerExecutionView(view: 'graph' | 'list'): void {
  panelState.execGraphView = view === 'list' ? 'list' : 'graph'
}

export function renderExecutionGraphBlockHtml(args: {
  item: TaskFlowItem
  ownerBot: BotNode | undefined
  graph: ExecutionGraph
  str: PanelStrings
  headHtml: string
}): string {
  const { item, ownerBot, graph, str, headHtml } = args
  const number = esc(item.number)
  if (graph.isEmpty) {
    return `<div class="block exec-block" data-dom-key="exec-block:${number}" data-exec-view-active="graph">${headHtml}<div class="exec-empty muted" data-exec-graph-empty="1">${esc(str.execGraphEmpty)}</div></div>`
  }
  const selectedId = resolveSelection(graph)
  const selectedNode = graph.nodes.find((node) => node.id === selectedId) ?? null
  const now = relativeNow()
  const chain = renderMacroChainHtml(graph, selectedId, str)
  const gantt = renderGanttHtml(graph, selectedId, str)
  const legend = graph.gantt.rows.length > 0 ? renderGraphLegend(str) : ''
  const inspector = selectedNode
    ? renderInspector({ node: selectedNode, item, ownerBot, str, now })
    : ''
  return `<div class="block exec-block" data-dom-key="exec-block:${number}" data-exec-view-active="graph">${headHtml}<div class="exec-dag" data-exec-graph="1" data-exec-graph-view="chain-gantt" data-exec-graph-selected="${esc(selectedId ?? '')}" data-exec-graph-count="${graph.nodes.length}">${chain}${gantt}${legend}${inspector}</div></div>`
}
