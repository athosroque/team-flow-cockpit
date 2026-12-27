import { agentIconFor } from '../../data/agent-icons'
import { deterministicAccentFor } from '../../data/bot-registry'
import { executionGraphContextTone, roundSeriesHasCacheMiss } from '../../data/execution-graph'
import type { PanelStrings } from '../../data/i18n'
import { insightWorkerDisplay, insightWorkerMetaHtml } from '../../data/item-insights-view'
import { friendlyDispatchLabel, technicalIdCopyTitle, type WorkerOrdinalIndex } from '../../data/subcard-view'
import { formatDispatchDuration, formatDurationCoarse, formatItemCacheHitLabel, formatItemDuration, formatTokenCount, formatTokenUsageBreakdown, formatTokenUsageInline, formatCostUsdApprox, hasTokenUsage, itemCacheHitSummary, itemCostUsd, itemExecutionElapsedMs, itemExecutionStartedAtMs, itemQueueWaitMs, itemTelemetryState, summarizeDispatchDurations } from '../../data/usage-format'
import { DEFAULT_ROUND_BARS, cacheHitRate, contextTier, effectiveContextCap, formatContextPercent, formatRoundCount, formatRoundToken, formatSeriesSummary, formatTokenUsageWithCache } from '../../data/usage-rounds'
import { engineLabel, formatBrasiliaDateTime, formatBrasiliaHourMinute, formatBrasiliaShortDateTime, isValidTimestampMs, resolveExecutionModel, shortModelDisplayName, shortModelName, workerAttentionKind, workerStateLabel, workerStateTone } from '../../data/view-helpers'
import { type BotNode, type DelegatedSessionUsage, type DispatchUsage, type ItemInsightWorker, type ItemTimelineNode, type ItemUsage, type TaskFlowItem, type TokenUsageSummary } from '../../types'
import { cacheHitPillHtml, dispatchUsageHtml, roundBarsHtml, type RoundDetailContext } from '../charts'
import { activePanelLocale, assetUrl, avatarHtml, currentDrawerItemKey, esc, relativeNow } from '../shared'
import { panelState } from '../state'
import { relativeAgo } from '../time-format'
import { findActiveWorkerForDispatch } from '../worker-lookup'
import { drawerBotAvatar, drawerExecutionState } from './header-participants'

/** Ícone do nó do Grafo: usa o ícone real vindo do worker quando presente. */
export function timelineAgentIcon(node: Pick<ItemTimelineNode, 'agent' | 'agentIconSrc'>): string | null {
  if (node.agentIconSrc) return node.agentIconSrc
  return agentIconFor(node.agent ?? undefined)
}

export function latestDispatchIdOf(item: TaskFlowItem): string {
  const last = item.linkedDispatches[item.linkedDispatches.length - 1]
  if (last) return last
  const workerNodes = (item.timelineNodes ?? []).filter(
    (node) => node.kind === 'worker' && node.dispatchId
  )
  return workerNodes[workerNodes.length - 1]?.dispatchId ?? ''
}



export function itemUsageStamps(usage: ItemUsage): string {
  const parts: string[] = []
  if (typeof usage.createdAtMs === 'number' && usage.createdAtMs > 0) {
    parts.push(`criado ${formatBrasiliaShortDateTime(usage.createdAtMs)}`)
  }
  if (typeof usage.closedAtMs === 'number' && usage.closedAtMs > 0) {
    parts.push(`fechado ${formatBrasiliaShortDateTime(usage.closedAtMs)}`)
  }
  return parts.join(' → ')
}

export function drawerTelemetryBadgeHtml(
  usage: ItemUsage | null | undefined,
  str: PanelStrings,
  options: { terminal?: boolean } = {}
): string {
  const state = itemTelemetryState(usage)
  if (state === 'live' && options.terminal) return ''
  if (state === 'live') {
    return `<span class="drawer-telemetry-badge is-live" data-telemetry-badge="live" title="${esc(str.drawerTelemetryLiveTitle)}">${esc(str.drawerTelemetryLive)}</span>`
  }
  if (state === 'partial') {
    return `<span class="pill usage-partial" data-telemetry-badge="partial" title="${esc(str.drawerTelemetryPartialTitle)}">${esc(str.drawerTelemetryPartial)}</span>`
  }
  return ''
}

export function itemTimeValueHtml(item: TaskFlowItem): string {
  const usage = item.usage
  if (usage && usage.timeStatus !== 'unknown' && typeof usage.createdAtMs === 'number') {
    const now = relativeNow()
    const startedAtMs = itemExecutionStartedAtMs(usage)
    const elapsedMs = itemExecutionElapsedMs(usage, now)
    const queueMs = itemQueueWaitMs(usage)
    const queueHtml =
      queueMs > 0
        ? `<span class="drawer-kpi-sub drawer-time-queue" data-time-queue="1">+ ${esc(formatDurationCoarse(queueMs))} em fila (criado ${esc(formatBrasiliaShortDateTime(usage.createdAtMs))})</span>`
        : ''
    if (usage.timeStatus === 'running') {
      if (startedAtMs !== undefined && elapsedMs !== undefined) {
        const title = `Em execução · desde ${formatBrasiliaDateTime(startedAtMs)} (criado ${formatBrasiliaDateTime(usage.createdAtMs)})`
        return `<span class="drawer-kpi-main"><span class="usage-duration" data-usage-duration="item-running" data-usage-start="${startedAtMs}" title="${esc(title)}">${esc(formatDurationCoarse(elapsedMs))}</span><span class="prop-note">desde ${esc(formatBrasiliaHourMinute(startedAtMs))}</span></span>${queueHtml}`
      }
      const duration = formatItemDuration(usage, now)
      const title = `Em andamento · criado ${formatBrasiliaDateTime(usage.createdAtMs)}`
      const fallbackStart = isValidTimestampMs(usage.createdAtMs) ? usage.createdAtMs : undefined
      const runningAttrs =
        fallbackStart !== undefined
          ? ` data-usage-duration="item-running" data-usage-start="${fallbackStart}"`
          : ''
      return `<span class="drawer-kpi-main"><span class="usage-duration"${runningAttrs} title="${esc(title)}">${esc(duration)}</span><span class="prop-note">criado ${esc(formatBrasiliaShortDateTime(usage.createdAtMs))}</span></span>${queueHtml}`
    }
    if (usage.timeStatus !== 'closed' || typeof usage.closedAtMs !== 'number') {
      return '<span class="muted" title="Sem dado local de fechamento">—</span>'
    }
    const duration =
      startedAtMs !== undefined && elapsedMs !== undefined
        ? formatDurationCoarse(elapsedMs)
        : formatItemDuration(usage, now)
    if (duration === '—') {
      return '<span class="muted" title="Sem dado local de fechamento">—</span>'
    }
    const stamps =
      startedAtMs !== undefined
        ? `desde ${formatBrasiliaHourMinute(startedAtMs)} → fechado ${formatBrasiliaShortDateTime(usage.closedAtMs)}`
        : itemUsageStamps(usage)
    return `<span class="drawer-kpi-main"><span class="usage-duration" title="${esc(`Finalizado · ${stamps}`)}">${esc(duration)}</span></span>${stamps ? `<span class="drawer-kpi-sub">${esc(stamps)}</span>` : ''}${queueHtml}`
  }
  if (item.status === 'done' && typeof item.createdAtMs === 'number' && isValidTimestampMs(item.createdAtMs)) {
    const end =
      typeof item.closedAtMs === 'number' && isValidTimestampMs(item.closedAtMs)
        ? item.closedAtMs
        : typeof item.updatedAtMs === 'number' && isValidTimestampMs(item.updatedAtMs)
          ? item.updatedAtMs
          : undefined
    if (end !== undefined && end >= item.createdAtMs) {
      const stamps = `criado ${formatBrasiliaShortDateTime(item.createdAtMs)} → fechado ${formatBrasiliaShortDateTime(end)}`
      return `<span class="drawer-kpi-main"><span class="usage-duration" title="${esc(`Finalizado · ${stamps}`)}">${esc(formatDurationCoarse(end - item.createdAtMs))}</span></span><span class="drawer-kpi-sub">${esc(stamps)}</span>`
    }
  }
  return '<span class="muted" title="Sem dado local de criação/fechamento">—</span>'
}

export function usageCacheVisibleNote(
  tokens: TokenUsageSummary,
  options: { omitCacheRead?: boolean } = {}
): string {
  const locale = activePanelLocale()
  const parts: string[] = []
  if (!options.omitCacheRead && Number.isFinite(tokens.cacheRead) && tokens.cacheRead > 0) {
    parts.push(
      `${locale === 'en' ? 'cache read' : 'cache lido'} ${formatTokenCount(tokens.cacheRead)}`
    )
  }
  if (Number.isFinite(tokens.cacheWrite) && tokens.cacheWrite > 0) {
    parts.push(
      `${locale === 'en' ? 'cache written' : 'cache escrito'} ${formatTokenCount(tokens.cacheWrite)}`
    )
  }
  return parts.join(' · ')
}

export function itemTokensValueHtml(item: TaskFlowItem): string {
  const usage = item.usage
  const tokens = usage?.tokens
  if (!usage || !tokens || !hasTokenUsage(tokens)) {
    return '<span class="muted" title="Sem tokens locais para este item">—</span>'
  }
  const titleParts = [formatTokenUsageBreakdown(tokens)]
  if (usage.principal?.chatId) titleParts.push(`bot principal: chat ${usage.principal.chatId}`)
  if (usage.principal?.tokens && hasTokenUsage(usage.principal.tokens)) {
    titleParts.push(`bot principal: ${formatTokenUsageInline(usage.principal.tokens)}`)
  }
  const handoffCount = Array.isArray(usage.delegatedSessions)
    ? usage.delegatedSessions.length
    : 0
  if (handoffCount > 0) {
    titleParts.push(`${handoffCount} sessão(ões) de handoff incluída(s) no total, sem duplicação`)
  }
  const cacheHitLabel = formatItemCacheHitLabel(
    itemCacheHitSummary(tokens),
    activePanelLocale()
  )
  const cacheNote = usageCacheVisibleNote(tokens, { omitCacheRead: Boolean(cacheHitLabel) })
  const costLabel = formatCostUsdApprox(itemCostUsd(usage))
  const tokenSeparator = '<span class="exec-token-sep" aria-hidden="true"> · </span>'
  const tokenSegments = [
    `<span class="exec-token-seg">${esc(`↑ ${formatTokenCount(tokens.input)}`)}</span>`,
    `<span class="exec-token-seg">${esc(`↓ ${formatTokenCount(tokens.output)}`)}</span>`
  ].join(tokenSeparator)
  const mainParts = [
    `<span class="exec-tokens" title="${esc(titleParts.join(' · '))}">${tokenSegments}</span>`
  ]
  if (costLabel) {
    mainParts.push(
      `<span class="drawer-cost" title="${esc(`Custo estimado do item: ${costLabel}`)}">${esc(costLabel)}</span>`
    )
  }
  const subParts: string[] = []
  if (cacheHitLabel) {
    subParts.push(
      `<span class="prop-note item-cache-hit" title="${esc(cacheHitLabel)}">${esc(cacheHitLabel)}</span>`
    )
  }
  if (cacheNote) subParts.push(`<span class="prop-note">${esc(cacheNote)}</span>`)
  return `<span class="drawer-kpi-main">${mainParts.join('')}</span>${subParts.length > 0 ? `<span class="drawer-kpi-sub">${subParts.join('')}</span>` : ''}`
}

export function drawerUsageSummaryHtml(item: TaskFlowItem): string {
  const dispatches = item.usage?.dispatches
  if (!dispatches) return ''
  const summary = summarizeDispatchDurations(Object.values(dispatches))
  const total = summary.completedCount + summary.runningCount + summary.noEndCount
  if (total === 0) return ''
  const parts: string[] = [`${total} worker(s)`]
  if (summary.completedCount > 0) {
    parts.push(
      `${summary.completedCount} concluído(s) (${formatDurationCoarse(summary.completedMs)} somados)`
    )
  }
  if (summary.runningCount > 0) parts.push(`${summary.runningCount} em andamento (parcial)`)
  if (summary.noEndCount > 0) {
    parts.push(`${summary.noEndCount} sem fim registrado (não soma tempo)`)
  }
  return `<div class="exec-summary" title="A soma dos workers é exibida separada do tempo total do item">${esc(parts.join(' · '))}</div>`
}

function drawerRoundDetailContext(
  scopeKey: string,
  providerSource: unknown,
  sessionId: unknown
): RoundDetailContext {
  const raw = String(providerSource ?? '').toLowerCase()
  const provider: 'opencode' | 'antigravity' =
    raw.includes('antigravity') || raw.includes('gemini') ? 'antigravity' : 'opencode'
  return { provider, sessionId: String(sessionId ?? '').trim(), scopeKey }
}

export function drawerPrincipalRowHtml(item: TaskFlowItem, ownerBot: BotNode | undefined): string {
  const usage = item.usage
  const principal = usage?.principal
  if (!usage || !principal) return ''
  const tokens = principal.tokens
  const series =
    principal.rounds && principal.rounds.total > 0 && principal.rounds.rounds.length > 0
      ? principal.rounds
      : undefined
  const principalCap = effectiveContextCap(
    principal.modelContextLimit ??
      (typeof ownerBot?.modelContextLimit === 'number' &&
      Number.isFinite(ownerBot.modelContextLimit) &&
      ownerBot.modelContextLimit > 0
        ? ownerBot.modelContextLimit
        : undefined)
  )
  const countLabel = series ? ` · ${formatRoundCount(series.total)}` : ''
  const tokensHtml =
    tokens && hasTokenUsage(tokens)
      ? `<span class="exec-tokens" title="${esc(`Tokens do bot principal na janela do item: ${formatTokenUsageBreakdown(tokens)}`)}">${esc(`${formatTokenUsageWithCache(tokens)}${countLabel}`)}</span>`
      : '<span class="muted exec-time" title="Sem sessão nativa/tokens do bot principal nesta janela">—</span>'
  const cacheHitHtml = series
    ? cacheHitPillHtml(
        cacheHitRate(tokens, {
          roundCount: series.total,
          partial: usage.tokensPartial === true
        }),
        tokens,
        'Cache hit do bot principal na janela do item'
      )
    : ''
  let roundsHtml = ''
  if (series) {
    const medianTier = contextTier(series.medianContext, principalCap)
    const peakPct = principalCap > 0 ? (series.peakContext / principalCap) * 100 : undefined
    const peakTone = executionGraphContextTone(peakPct, roundSeriesHasCacheMiss(series))
    const peakLabel = peakTone === 'amber' ? 'alerta' : 'ok'
    const summary = formatSeriesSummary(series, principalCap)
    const principalRoundDetail = drawerRoundDetailContext(
      `drawer:principal:${item.number}:${principal.chatId ?? ''}`,
      ownerBot?.liveProvider ?? ownerBot?.rawAgent ?? ownerBot?.agent,
      principal.chatId
    )
    const barsHtml = roundBarsHtml(
      series,
      principalCap,
      DEFAULT_ROUND_BARS,
      'worker',
      principalRoundDetail
    )
    roundsHtml = `<span class="exec-rounds" title="${esc(`Contexto por rodada do bot principal: ${summary}`)}">${barsHtml}<span class="rr-stats">mediana <b class="ctx-text-${medianTier}">${esc(formatRoundToken(series.medianContext))}</b> · pico <b class="ctx-text-${peakTone}">${esc(formatRoundToken(series.peakContext))} · ${esc(formatContextPercent(series.peakContext, principalCap))}</b> <span class="rr-badge ctx-tone-${peakTone}">${esc(peakLabel)}</span></span></span>`
  }
  const start =
    typeof usage.createdAtMs === 'number' ? formatBrasiliaShortDateTime(usage.createdAtMs) : ''
  const end =
    typeof usage.closedAtMs === 'number'
      ? formatBrasiliaShortDateTime(usage.closedAtMs)
      : 'agora'
  const windowLabel = start ? `${start} → ${end}` : ''
  const chatId = principal.chatId ?? ''
  const shortChat = chatId.length > 8 ? chatId.slice(0, 8) : chatId
  const ownerName = ownerBot?.name ?? item.ownerBotName
  const principalBotId = ownerBot?.id ?? item.ownerBotId
  const principalBotFolder = ownerBot?.folder ?? ''
  const principalHostId = ownerBot?.hostId ?? item.linkedWorkspaceHostId
  const principalChatButton = chatId
    ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(principalBotId)}" data-bot-name="${esc(ownerName)}" data-bot-folder="${esc(principalBotFolder)}" data-chat-id="${esc(chatId)}"${principalHostId ? ` data-host-id="${esc(principalHostId)}"` : ''} title="Abrir chat ${esc(chatId)} de ${esc(ownerName)} no Orca">Abrir chat ↗</button>`
    : ''
  return `<div class="exec-row exec-principal" data-dom-key="principal:${esc(item.number)}">
    <span class="exec-icon-slot" title="Bot principal que tocou o item"><span class="exec-bot-dot" aria-hidden="true"></span></span>
    <span class="exec-principal-name" title="Bot principal · ${esc(ownerName)}">Bot principal · ${esc(ownerName)}</span>
    <span class="exec-sub" title="${esc(chatId ? `Chat ${chatId}` : 'Chat sem sessão nativa')}">${chatId ? `chat ${esc(shortChat)}` : 'chat sem sessão'}</span>
    <span class="exec-actions">${principalChatButton}</span>
    <span class="exec-usage">${tokensHtml}${cacheHitHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(`Janela do item em BRT: ${start} → ${end}`)}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

export function delegatedSessionBotTarget(sessionId: string): {
  botId: string
  botName: string
  folder: string
  accentHex?: string
  hostId?: string
} | undefined {
  const key = (sessionId ?? '').trim().toLowerCase()
  if (!key) return undefined
  const ref = panelState.snapshot?.sessionBots?.[key]
  const bot = ref ? panelState.snapshot?.bots?.find((candidate) => candidate.id === ref.botId) : undefined
  const botName = (ref?.botName ?? bot?.name ?? '').trim()
  if (!ref?.botId || !botName) return undefined
  const hostId = (bot?.hostId ?? '').trim()
  const accentHex = (bot?.accentHex ?? ref?.accentHex ?? '').trim()
  return {
    botId: ref.botId,
    botName,
    folder: bot?.folder ?? '',
    ...(accentHex ? { accentHex } : {}),
    ...(hostId ? { hostId } : {})
  }
}

export function delegatedSessionBotName(sessionId: string): string | undefined {
  const key = (sessionId ?? '').trim().toLowerCase()
  if (!key) return undefined
  const ref = panelState.snapshot?.sessionBots?.[key]
  const name = (ref?.botName ?? '').trim()
  return name || undefined
}

export function drawerDelegatedSessionRow(
  session: DelegatedSessionUsage,
  item: TaskFlowItem,
  now: number,
  ownerBot?: BotNode
): string {
  const sessionId = (session.sessionId ?? '').trim()
  const shortId = sessionId.length > 8 ? sessionId.slice(0, 8) : sessionId
  const botName = delegatedSessionBotName(sessionId)
  const label = botName ? `Handoff · ${botName}` : 'Handoff'
  const depth = typeof session.depth === 'number' && session.depth > 1 ? `nível ${session.depth}` : ''
  const subject = (session.subject ?? '').trim()
  const modelLabel = (session.modelLabel ?? session.model ?? '').trim()
  const resolvedModel = resolveExecutionModel(
    modelLabel ? [{ modelLabel, modelStatus: 'standard' }] : []
  )
  const modelShort = resolvedModel.label
    ? shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)
    : ''
  const tokens = session.tokens
  const series =
    session.rounds && session.rounds.total > 0 && session.rounds.rounds.length > 0
      ? session.rounds
      : undefined
  const sessionCap = effectiveContextCap(
    session.modelContextLimit ??
      (typeof ownerBot?.modelContextLimit === 'number' &&
      Number.isFinite(ownerBot.modelContextLimit) &&
      ownerBot.modelContextLimit > 0
        ? ownerBot.modelContextLimit
        : undefined)
  )
  const countLabel = series ? ` · ${formatRoundCount(series.total)}` : ''
  const tokensHtml =
    tokens && hasTokenUsage(tokens)
      ? `<span class="exec-tokens" title="${esc(`Tokens do chat de handoff na janela do item: ${formatTokenUsageBreakdown(tokens)}`)}">${esc(`${formatTokenUsageWithCache(tokens)}${countLabel}`)}</span>`
      : '<span class="muted exec-time" title="Sem tokens locais desta sessão de handoff">—</span>'
  const cacheHitHtml = series
    ? cacheHitPillHtml(
        cacheHitRate(tokens, {
          roundCount: series.total,
          partial: session.tokensPartial === true
        }),
        tokens,
        'Cache hit do chat de handoff na janela do item'
      )
    : ''
  let roundsHtml = ''
  if (series) {
    const medianTier = contextTier(series.medianContext, sessionCap)
    const peakPct = sessionCap > 0 ? (series.peakContext / sessionCap) * 100 : undefined
    const peakTone = executionGraphContextTone(peakPct, roundSeriesHasCacheMiss(series))
    const peakLabel = peakTone === 'amber' ? 'alerta' : 'ok'
    const summary = formatSeriesSummary(series, sessionCap)
    const sessionRoundDetail = drawerRoundDetailContext(
      `drawer:handoff:${sessionId}`,
      ownerBot?.liveProvider ?? ownerBot?.rawAgent ?? ownerBot?.agent,
      sessionId
    )
    const sessionBarsHtml = sessionId
      ? roundBarsHtml(series, sessionCap, DEFAULT_ROUND_BARS, 'worker', sessionRoundDetail)
      : roundBarsHtml(series, sessionCap, DEFAULT_ROUND_BARS, 'worker')
    roundsHtml = `<span class="exec-rounds" title="${esc(`Contexto por rodada do chat de handoff: ${summary}`)}">${sessionBarsHtml}<span class="rr-stats">mediana <b class="ctx-text-${medianTier}">${esc(formatRoundToken(series.medianContext))}</b> · pico <b class="ctx-text-${peakTone}">${esc(formatRoundToken(series.peakContext))} · ${esc(formatContextPercent(series.peakContext, sessionCap))}</b> <span class="rr-badge ctx-tone-${peakTone}">${esc(peakLabel)}</span></span></span>`
  }
  const startMs =
    typeof session.createdAtMs === 'number' ? session.createdAtMs : item.usage?.createdAtMs
  const endMs = typeof item.usage?.closedAtMs === 'number' ? item.usage.closedAtMs : now
  const windowLabel =
    typeof startMs === 'number' && startMs > 0
      ? `${formatBrasiliaShortDateTime(startMs)} → ${formatBrasiliaShortDateTime(endMs)}`
      : ''
  const subParts = [
    session.messageId,
    shortId ? `chat ${shortId}` : '',
    depth
  ].filter(Boolean)
  const subTitle = [subject, session.messageId, sessionId, depth].filter(Boolean).join(' · ')
  const target = delegatedSessionBotTarget(sessionId)
  const targetAvatar = target
    ? avatarHtml(
        drawerBotAvatar(target.botId, target.botName),
        target.accentHex ?? deterministicAccentFor(target.botId || target.botName),
        target.botName,
        'xs'
      )
    : ''
  const iconSlot = targetAvatar
    ? `<span class="exec-icon-slot" title="${esc(depth || 'Chat de handoff delegado')}">${targetAvatar}</span>`
    : `<span class="exec-icon-slot" title="${esc(depth || 'Chat de handoff delegado')}"><span class="exec-bot-dot" aria-hidden="true"></span></span>`
  const chatButton = target
    ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(target.botId)}" data-bot-name="${esc(target.botName)}" data-bot-folder="${esc(target.folder)}" data-chat-id="${esc(sessionId)}"${target.hostId ? ` data-host-id="${esc(target.hostId)}"` : ''} title="Abrir chat ${esc(sessionId)} de ${esc(target.botName)} no Orca">Abrir chat ↗</button>`
    : ''
  return `<div class="exec-row exec-principal exec-delegated-session" data-dom-key="delegated:${esc(sessionId)}" data-delegated-session="${esc(sessionId)}" data-delegated-msg="${esc(session.messageId)}">
    ${iconSlot}
    <span class="exec-principal-name" title="${esc(`${label}${subject ? ` · ${subject}` : ''}`)}">${esc(label)}</span>
    <span class="exec-sub" title="${esc(subTitle)}">${esc(subParts.join(' · ') || 'handoff')}</span>
    <span class="pill exec-state st-rev" title="${esc(`Sessão de handoff delegada${subject ? `: ${subject}` : ''}`)}">Handoff</span>
    <span class="exec-actions">${chatButton}</span>
    <span class="exec-usage">${modelShort ? `<span class="exec-window exec-model" title="${esc(`Modelo da sessão: ${resolvedModel.label}`)}">${esc(modelShort)}</span>` : ''}${tokensHtml}${cacheHitHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(`Janela do handoff em BRT: ${windowLabel}`)}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

export function drawerDelegatedSessionsHtml(
  item: TaskFlowItem,
  now: number,
  ownerBot?: BotNode
): string {
  const sessions = item.usage?.delegatedSessions
  if (!Array.isArray(sessions) || sessions.length === 0) return ''
  return sessions
    .map((session) => drawerDelegatedSessionRow(session, item, now, ownerBot))
    .join('')
}

export function drawerExecutionRow(
  node: ItemTimelineNode | undefined,
  dispatchId: string,
  ownerBot: BotNode | undefined,
  now: number,
  failureNode: ItemTimelineNode | undefined,
  dispatchUsage?: DispatchUsage,
  ordinals?: WorkerOrdinalIndex,
  insightWorker?: ItemInsightWorker,
  strings?: PanelStrings,
  nested = false
): string {
  const activeWorker = findActiveWorkerForDispatch(dispatchId, ownerBot)
  const iconSource = node ?? activeWorker
  const iconSrc = iconSource ? timelineAgentIcon(iconSource) : null
  const iconHtml = iconSrc
    ? `<img class="exec-icon" src="${esc(assetUrl(iconSrc))}" alt="" loading="lazy" draggable="false" />`
    : '<span class="exec-icon exec-icon-fallback" title="Motor desconhecido" aria-hidden="true">⚙</span>'
  const failed =
    Boolean(failureNode) ||
    node?.tone === 'failure' ||
    activeWorker?.state === 'failed' ||
    (activeWorker ? workerAttentionKind(activeWorker) === 'error' : false)
  const state =
    node || activeWorker || !insightWorker
      ? drawerExecutionState(node, failed, activeWorker?.state)
      : drawerInsightExecutionState(insightWorker)
  const resolvedModel = resolveExecutionModel([
    { agent: node?.agent, modelLabel: node?.modelLabel, modelStatus: node?.modelStatus },
    {
      agent: activeWorker?.agent,
      modelLabel: activeWorker?.modelLabel,
      modelStatus: activeWorker?.modelStatus
    }
  ])
  const modelLabel = resolvedModel.label
  const modelShort = resolvedModel.label
    ? shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)
    : ''
  const workerContextLimit =
    typeof activeWorker?.modelContextLimit === 'number' &&
    Number.isFinite(activeWorker.modelContextLimit) &&
    activeWorker.modelContextLimit > 0
      ? activeWorker.modelContextLimit
      : node?.modelContextLimit ?? dispatchUsage?.modelContextLimit
  const host = node?.host ?? activeWorker?.host ?? ''
  const hostDetail = node?.hostDetail ?? activeWorker?.hostDetail ?? ''
  const timestampMs = node?.timestampMs
  const timeRel = timestampMs ? relativeAgo(timestampMs, now) : ''
  const id = dispatchId || node?.dispatchId || ''
  const baseLabel = friendlyDispatchLabel(id, ordinals)
  const insightDisplay = insightWorker ? insightWorkerDisplay(insightWorker, baseLabel) : null
  const friendlyLabel = insightDisplay?.label || baseLabel
  const stageLabel = insightDisplay?.stageLabel ?? ''
  const taskTitle = insightDisplay?.title ?? ''
  const workerLabelText = stageLabel ? `${friendlyLabel} · ${stageLabel}` : friendlyLabel
  const subParts: string[] = []
  if (taskTitle) subParts.push(esc(taskTitle))
  if (modelShort) subParts.push(esc(modelShort))
  if (host) subParts.push(esc(host))
  if (timestampMs) {
    subParts.push(`<span data-relative-at="${timestampMs}">${esc(timeRel)}</span>`)
  }
  const subTitle = [
    modelLabel ? `Modelo: ${modelLabel}` : '',
    host ? `Host: ${host}${hostDetail ? ` · ${hostDetail}` : ''}` : '',
    timestampMs ? formatBrasiliaDateTime(timestampMs) : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const workspaceId = node?.workspaceId ?? activeWorker?.workspaceId
  const worktreeBranch = node?.worktreeBranch ?? activeWorker?.worktreeBranch ?? ''
  const identityKey = node?.worktreeIdentityKey ?? activeWorker?.worktreeIdentityKey
  const hostId = node?.hostId ?? activeWorker?.hostId
  const workspaceLabel = node?.workspaceLabel ?? activeWorker?.workspaceLabel ?? ''
  const agentSessionId = (activeWorker?.agentSessionId ?? '').trim()
  const agentSessionAttr = agentSessionId
    ? `data-agent-session-id="${esc(agentSessionId)}"`
    : ''
  const copyTitle = technicalIdCopyTitle(id)
  const executionActive = Boolean(activeWorker)
  const reportOpen =
    Boolean(id) &&
    panelState.openWorkerReport?.dispatchId === id &&
    panelState.openWorkerReport.itemKey === currentDrawerItemKey()
  const showWorktree = Boolean(workspaceId) && executionActive
  const workspaceDetail = [workspaceLabel || workspaceId, worktreeBranch ? `branch: ${worktreeBranch}` : '']
    .filter(Boolean)
    .join(' · ')
  const workspaceOpenTitle = `Abrir worktree da execução no Orca — execução ativa${id ? ` (${id})` : ''}${workspaceDetail ? ` · ${workspaceDetail}` : ''}`
  const openWorkspace = showWorktree
    ? `<button type="button" class="mini-btn exec-open drawer-open-btn" data-open-workspace="${esc(workspaceId)}" data-workspace-branch="${esc(worktreeBranch)}" ${identityKey ? `data-workspace-identity="${esc(identityKey)}"` : ''} ${hostId ? `data-workspace-host="${esc(hostId)}"` : ''} ${agentSessionAttr} data-open-dispatch="${esc(id)}" data-open-exec-state="active" title="${esc(workspaceOpenTitle)}">Worktree ↗</button>`
    : ''
  const workerDetail = [taskTitle, workspaceDetail].filter(Boolean).join(' · ')
  const workerNameControl =
    executionActive && workspaceId
      ? `<button type="button" class="exec-worker-name exec-worker-open" data-open-workspace="${esc(workspaceId)}" data-workspace-branch="${esc(worktreeBranch)}" ${identityKey ? `data-workspace-identity="${esc(identityKey)}"` : ''} ${hostId ? `data-workspace-host="${esc(hostId)}"` : ''} ${agentSessionAttr} data-open-dispatch="${esc(id)}" data-open-exec-state="active" title="${esc(`Abrir/focar sessão do ${workerLabelText} no Orca${workerDetail ? ` · ${workerDetail}` : ''}`)}">${esc(workerLabelText)}</button>`
      : `<button type="button" class="exec-worker-name exec-worker-open" data-toggle-worker-report="${esc(id)}" aria-expanded="${reportOpen ? 'true' : 'false'}" title="${esc(`Abrir relatório final do ${workerLabelText}${id ? ` (${id})` : ''}${taskTitle ? ` · ${taskTitle}` : ''}`)}">${esc(workerLabelText)}</button>`
  const failSummary =
    failureNode?.subtitle || failureNode?.reasonSummary || node?.reasonSummary || ''
  const failTitle = failureNode?.title || ''
  const failTitleAttr = [failTitle, failureNode?.reasonRaw].filter(Boolean).join(' · ') || failSummary
  const failHtml = failed
    ? `<div class="exec-fail" title="${esc(failTitleAttr)}">⚠ ${esc(failSummary || failTitle || 'Falha no dispatch')}</div>`
    : ''
  const rawDetails =
    failed && failureNode?.reasonRaw && failureNode.reasonRaw !== failureNode.subtitle
      ? `<details class="exec-raw"><summary title="${esc(failureNode.reasonRaw)}">Mensagem técnica</summary><code title="${esc(failureNode.reasonRaw)}">${esc(failureNode.reasonRaw)}</code></details>`
      : ''
  const dispatchDurationShown =
    Boolean(dispatchUsage) && formatDispatchDuration(dispatchUsage, relativeNow()) !== '—'
  const dispatchPeakShown = Boolean(
    dispatchUsage?.rounds && dispatchUsage.rounds.rounds.length > 0
  )
  const insightMetaHtml =
    insightWorker && strings
      ? insightWorkerMetaHtml(insightWorker, strings, {
          omitModel: Boolean(modelShort),
          omitDuration: dispatchDurationShown,
          omitPeakContext: dispatchPeakShown
        })
      : ''
  const fullTitle = insightDisplay?.fullTitle || node?.title || friendlyLabel
  const rowTitle = [taskTitle, subTitle].filter(Boolean).join(' · ')
  const execSessionId = activeWorker?.chatId ?? activeWorker?.agentSessionId ?? ''
  const dispatchRoundDetail = dispatchUsage && execSessionId
    ? drawerRoundDetailContext(
        `drawer:exec:${id}`,
        activeWorker?.agent ?? node?.agent,
        execSessionId
      )
    : undefined
  return `<div class="exec-row${failed ? ' is-failed' : ''}${nested ? ' is-nested' : ''}" data-dom-key="exec:${esc(id || 'unknown')}" data-exec-dispatch="${esc(id)}"${nested ? ' data-exec-nested="1"' : ''}>
    <span class="exec-icon-slot" title="${esc(engineLabel(node?.agent ?? activeWorker?.agent))}">${iconHtml}</span>
    <span class="exec-id exec-worker-id" title="${esc(fullTitle)}" data-exec-dispatch="${esc(id)}">${workerNameControl}${id ? `<button type="button" class="exec-copy-id" data-copy-dispatch-id="${esc(id)}" title="${esc(copyTitle)}" aria-label="${esc(copyTitle)}">⧉</button>` : ''}</span>
    <span class="exec-sub"${rowTitle ? ` title="${esc(rowTitle)}"` : ''}>${subParts.join(' · ') || '<span class="muted">—</span>'}</span>
    <span class="pill exec-state ${state.tone}" title="${esc(state.title)}">${esc(state.label)}</span>
    <span class="exec-actions">${openWorkspace}</span>
    ${dispatchRoundDetail ? dispatchUsageHtml(dispatchUsage, workerContextLimit, dispatchRoundDetail) : dispatchUsageHtml(dispatchUsage, workerContextLimit)}
    ${insightMetaHtml ? `<span class="exec-usage exec-usage-insights">${insightMetaHtml}</span>` : ''}
    ${failHtml}
    ${rawDetails}
  </div>`
}

export function drawerInsightExecutionState(worker: ItemInsightWorker): {
  label: string
  tone: string
  title: string
} {
  if (worker.inProgress === true) {
    return { label: '● Executando', tone: 'st-work', title: 'Estado do worker: Executando' }
  }
  const raw = (worker.status ?? '').trim()
  if (!raw) return { label: '—', tone: 'st-idle', title: 'Estado do worker desconhecido' }
  const label = workerStateLabel(raw)
  return { label, tone: `st-${workerStateTone(raw)}`, title: `Estado do worker: ${label}` }
}
