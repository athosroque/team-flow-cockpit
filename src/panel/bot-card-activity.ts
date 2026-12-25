import { deriveBotCardActivity, deriveBotCardHomeCollapse, deriveBotCardRecentCollapse, formatHomeDonutScopeText, type BotCardActivity, type BotCardHomeCollapse, type BotCardRecentCollapse } from '../data/bot-card-activity'
import { deriveBotActiveDelegations, type BotActiveDelegationSummary, type BotDelegationDropdownEntry, type BotDelegationLiveLine, type BotDelegationTargetSummary } from '../data/bot-card-delegation'
import { resolveBotVisualState } from '../data/bot-view'
import { resolveChatOrigin } from '../data/chat-origin'
import { escapeHtml, formatInlinePlain } from '../data/drawer-text'
import { getPanelStrings, type PanelLocale } from '../data/i18n'
import { cleanPedidoTooltip, selectPedidoText, truncatePedidoText } from '../data/pedido-text'
import { hasTaskChecklist, taskChecklistKey } from '../data/task-checklist-view'
import { formatTokenUsageBreakdown, hasTokenUsage } from '../data/usage-format'
import { CONTEXT_RING_CENTER, CONTEXT_RING_RADIUS, CONTEXT_RING_SIZE, botContextHealth, botTokenUsageParts, buildContextRingModel, cacheHitRate, contextRingDashArray, contextRingToneClass, effectiveContextCap, formatBotContextSummary, formatCapLabel, formatContextPercent, formatRoundCount, formatRoundToken, type ContextRingModel } from '../data/usage-rounds'
import { BOT_INACTIVE_HOURS, classifyEffort, engineLabel, formatBrasiliaDateTime, formatRoundRecency, shortProviderModelLabel, type RoundRecency } from '../data/view-helpers'
import { type BotNode, type RecentNonHomeChat, type SessionTaskChecklist, type TelemetrySnapshot, type TokenRoundSeries, type WorkerAttentionKind, type WorkerExecution } from '../types'
import { botChartHtml, botChartScopeInfo, botChartSeries, botScopeLabel, cacheHitPillHtml } from './charts'
import { activePanelLocale, assetUrl, botAttentionKinds, botContextHealthLabel, chatOriginAvatarHtml, engineIconTag, esc, initials, modelStatusHint, realBotModelText, relativeNow } from './shared'
import { panelState } from './state'
import { taskChecklistSlotHtml } from './task-checklist'
import { isHomeSession, isOwnHomeSession } from './worker-thread'

/** `true` quando a série da Home é explicitamente limpa (pós-`/clear` ou sessão virgem). */
export function botCleanHome(bot: Pick<BotNode, 'chatRounds'>): boolean {
  return bot.chatRounds?.clean === true
}

export function botScopeSummary(bot: BotNode): { summary: string; title: string } {
  if (botCleanHome(bot)) return { summary: '', title: '' }
  const scopeInfo = botChartScopeInfo(bot)
  const roundsTotal =
    bot.chatRounds && Number.isFinite(bot.chatRounds.total) && bot.chatRounds.total > 0
      ? bot.chatRounds.total
      : null
  if (roundsTotal !== null) {
    return {
      summary: `${scopeInfo.label} · ${formatRoundCount(roundsTotal)}`,
      title: `Escopo ${scopeInfo.label}${scopeInfo.detail ? ` (${scopeInfo.detail})` : ''} · ${formatRoundCount(roundsTotal)}`
    }
  }
  return {
    summary: scopeInfo.label,
    title: `Escopo ${scopeInfo.label}${scopeInfo.detail ? ` (${scopeInfo.detail})` : ''}`
  }
}

export function botScopeSpanHtml(scope: { summary: string; title: string }): string {
  return scope.summary
    ? `<span class="bot-chart-scope pa-row-scope" title="${esc(scope.title)}">${esc(scope.summary)}</span>`
    : ''
}

/** Contexto e rodadas factuais do chat secundário `--chat new` (nunca NaN/undefined/separador órfão). */
export function recentNonHomeChatMeta(chat: RecentNonHomeChat): string {
  const rawRounds = chat.roundsCount
  const rounds =
    typeof rawRounds === 'number' && Number.isFinite(rawRounds) && rawRounds > 0
      ? Math.round(rawRounds)
      : 0
  const roundsPart = `${rounds}r`
  const pct = chat.contextPct
  if (typeof pct === 'number' && Number.isFinite(pct) && pct >= 0) {
    return `${Math.round(pct)}% · ${roundsPart}`
  }
  const contextTokens = chat.contextTokens
  if (
    typeof contextTokens === 'number' &&
    Number.isFinite(contextTokens) &&
    contextTokens >= 0
  ) {
    return `ctx ${formatRoundToken(contextTokens)} · ${roundsPart}`
  }
  return roundsPart
}

export function botChannelActivityFor(
  bot: BotNode,
  now: number,
  locale: PanelLocale = activePanelLocale()
): BotCardActivity {
  return deriveBotCardActivity({ bot, workers: bot.activeWorkers, nowMs: now, locale })
}

export function cardActivitiesByBotIdFor(
  snap: TelemetrySnapshot,
  now: number = relativeNow(snap),
  locale: PanelLocale = activePanelLocale(snap)
): Map<string, BotCardActivity> {
  const map = new Map<string, BotCardActivity>()
  for (const bot of snap.bots) {
    map.set(bot.id, deriveBotCardActivity({ bot, workers: bot.activeWorkers, nowMs: now, locale }))
  }
  return map
}

export function cardActivityFor(bot: BotNode, now: number, locale: PanelLocale): BotCardActivity {
  return (
    panelState.activeCardActivitiesByBotId?.get(bot.id) ?? botChannelActivityFor(bot, now, locale)
  )
}

export function recentChatActivityMs(chat: RecentNonHomeChat): number | undefined {
  const value = chat.lastActivityAtMs ?? chat.activityAtMs
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

export function chatAgoText(atMs: number | undefined, now: number): string {
  if (typeof atMs !== 'number' || !Number.isFinite(atMs) || atMs <= 0) return 'Sem atividade'
  const minutes = Math.floor(Math.max(0, now - atMs) / 60_000)
  if (minutes < 1) return 'Agora'
  if (minutes < 60) return `Há ${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Há ${hours}h`
  return `Há ${Math.floor(hours / 24)}d`
}

export function chatAgoPillText(atMs: number | undefined, now: number): string {
  return `○ ${chatAgoText(atMs, now)}`
}

export function chatAgoStateText(chat: RecentNonHomeChat, now: number): string {
  return chatAgoPillText(recentChatActivityMs(chat), now)
}

export function sameChatId(left: string | null | undefined, right: string | null | undefined): boolean {
  const first = (left ?? '').trim().toLowerCase()
  const second = (right ?? '').trim().toLowerCase()
  return Boolean(first && second && first === second)
}

export function chatMatchesActiveChat(
  chat: RecentNonHomeChat,
  sessionId: string,
  activeChat: BotCardActivity['activeChat']
): boolean {
  if (!activeChat) return false
  const activeIds = [activeChat.chatId, activeChat.sessionId].filter(
    (id): id is string => typeof id === 'string' && Boolean(id.trim())
  )
  const chatIds = [chat.chatId, chat.sessionId, sessionId].filter(
    (id): id is string => typeof id === 'string' && Boolean(id.trim())
  )
  return chatIds.some((chatId) => activeIds.some((activeId) => sameChatId(chatId, activeId)))
}

export function recentChatListedInSubcards(bot: BotNode, chatId: string): boolean {
  const key = chatId.trim().toLowerCase()
  if (!key) return false
  const sessionDispatch = `session:${bot.id}:${key}`.toLowerCase()
  return botParallelSubcards(bot).some((worker) => {
    if ((worker.chatId ?? '').trim().toLowerCase() === key) return true
    return worker.dispatchId.trim().toLowerCase() === sessionDispatch
  })
}

export function recentNonHomeChatHtml(
  bot: BotNode,
  now: number = relativeNow(),
  bots: readonly BotNode[] = panelState.snapshot?.bots ?? []
): string {
  const locale = activePanelLocale(panelState.snapshot)
  const activity = botChannelActivityFor(bot, now, locale)
  const recentChat = bot.recentNonHomeChat
  const activeChat = activity.nonHomeChatActive ? activity.activeChat : null
  const syntheticChat: RecentNonHomeChat | undefined =
    !recentChat && activeChat
      ? {
          sessionId: activeChat.sessionId ?? activeChat.chatId ?? '',
          chatId: activeChat.chatId ?? activeChat.sessionId ?? '',
          title: activeChat.title ?? undefined,
          hostId: bot.hostId,
          roundsCount: 0,
          activityAtMs: activeChat.activityAtMs ?? undefined,
          lastActivityAtMs: activeChat.activityAtMs ?? undefined,
          isActive: true,
          isRunning: true,
          status: 'active'
        }
      : undefined
  const chat = recentChat ?? syntheticChat
  if (!chat) return ''
  const sessionId = (
    recentChat
      ? recentChat.chatId || recentChat.sessionId || ''
      : activeChat?.chatId || activeChat?.sessionId || ''
  ).trim()
  if (sessionId && recentChatListedInSubcards(bot, sessionId)) return ''
  if (!recentChat && activeChat) {
    const activeIds = [activeChat.chatId, activeChat.sessionId].filter(
      (id): id is string => typeof id === 'string' && Boolean(id.trim())
    )
    if (activeIds.some((id) => recentChatListedInSubcards(bot, id))) return ''
  }
  const origin = resolveChatOrigin(chat, bots, activePanelLocale(panelState.snapshot))
  const displayTitle = origin.subject
  const meta = recentChat ? recentNonHomeChatMeta(recentChat) : ''
  const atMs = recentChatActivityMs(chat)
  const activeForRow = Boolean(
    activeChat &&
      activity.nonHomeChatActive &&
      (chat.isRunning === true || chatMatchesActiveChat(chat, sessionId, activeChat))
  )
  const activeAtMs = activeForRow ? activeChat?.activityAtMs ?? atMs : atMs
  const isRunning = activeForRow || chat.isRunning === true
  const hostId = (chat.hostId ?? bot.hostId ?? '').trim()
  const stateLabel = activeForRow
    ? activity.activeChatStatusLabel ?? activeChat?.statusLabel ?? chatAgoStateText(chat, now)
    : chatAgoStateText(chat, now)
  const stateClass = activeForRow
    ? 'pill bot-secondary-chat-state is-chat-active'
    : `pill bot-secondary-chat-state${isRunning ? ' st-work' : ''}`
  const stateAttrs = activeForRow
    ? `${activeAtMs ? ` data-relative-at="${activeAtMs}" data-relative-kind="chat-active"` : ''} data-chat-running="1"`
    : atMs
      ? ` data-relative-at="${atMs}" data-relative-kind="chat-ago" data-chat-running="${isRunning ? '1' : '0'}"`
      : ` data-chat-running="${isRunning ? '1' : '0'}"`
  const stateTitle = activeForRow
    ? stateLabel
    : atMs
      ? `Última atividade real do chat: ${formatBrasiliaDateTime(atMs)}`
      : 'Sem atividade registrada para este chat'
  const tooltip = [
    origin.sentByLabel,
    `Abrir chat de ${bot.name}: ${displayTitle}`,
    meta,
    chat.activityAt
      ? `última atividade ${chat.activityAt}`
      : atMs
        ? `última atividade ${formatBrasiliaDateTime(atMs)}`
        : '',
    chat.modelLabel ? `modelo ${chat.modelLabel}` : '',
    sessionId ? `sessão ${sessionId}` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const avatar = chatOriginAvatarHtml(origin)
  const titleSpan = `<span class="bot-secondary-chat-title" title="${escapeHtml(displayTitle)}">${escapeHtml(displayTitle)}</span>`
  const metaSpan = meta
    ? `<span class="bot-secondary-chat-meta" title="${esc(meta)}">${esc(meta)}</span>`
    : ''
  const stateSpan = `<span class="${stateClass}"${stateAttrs} title="${esc(stateTitle)}">${esc(stateLabel)}</span>`
  const rowKey = sessionId ? `recent-chat:${esc(sessionId)}` : `recent-chat:${esc(bot.id)}`
  const rowClass = activeForRow
    ? 'bot-secondary-chat-row is-chat-active'
    : 'bot-secondary-chat-row'
  if (!sessionId) {
    return `<div class="${rowClass} bot-secondary-chat-row-static" data-dom-key="${rowKey}">
        <span class="bot-secondary-chat-main bot-secondary-chat-static" title="${escapeHtml(origin.sentByLabel || displayTitle)}">
          ${avatar}
          ${titleSpan}
          ${metaSpan}
        </span>
        ${stateSpan}
      </div>`
  }
  const openAttrs = [
    `data-open-bot="${esc(bot.id)}"`,
    `data-bot-name="${esc(bot.name)}"`,
    `data-bot-folder="${esc(bot.folder)}"`,
    `data-chat-id="${esc(sessionId)}"`,
    hostId ? `data-host-id="${esc(hostId)}"` : '',
    `data-open-recent-chat="${esc(sessionId)}"`
  ]
    .filter(Boolean)
    .join(' ')
  return `<div class="${rowClass}" data-dom-key="${rowKey}" data-recent-chat-row="${esc(sessionId)}">
        <button type="button" class="bot-secondary-chat-main bot-secondary-chat-link" ${openAttrs} title="${escapeHtml(tooltip)}" aria-label="${escapeHtml(tooltip)}">
          ${avatar}
          ${titleSpan}
          <span class="bot-secondary-chat-arrow" aria-hidden="true">↗</span>
          ${metaSpan}
        </button>
        ${stateSpan}
      </div>`
}

export function botHomeChecklistFor(bot: BotNode): SessionTaskChecklist | null {
  return !botHomeIsClean(bot) && hasTaskChecklist(bot.homeTasks) ? bot.homeTasks : null
}

export function botChatChecklistFor(bot: BotNode): SessionTaskChecklist | null {
  const chat = bot.recentNonHomeChat
  if (!chat) return null
  const chatId = (chat.chatId || chat.sessionId || '').trim()
  if (!chatId || recentChatListedInSubcards(bot, chatId)) return null
  return hasTaskChecklist(chat.tasks) ? chat.tasks : null
}

export interface BotRecentCollapseState {
  recent: BotCardRecentCollapse
  homeChecklist: SessionTaskChecklist | null
  chatChecklist: SessionTaskChecklist | null
  homeChecklistCollapsed: boolean
  chatChecklistCollapsed: boolean
  collapseInactiveChat: boolean
  hasCollapsedRecent: boolean
  summaryText: string | null
}

export function botRecentCollapseStateFor(
  bot: BotNode,
  activity: BotCardActivity,
  now: number,
  locale: PanelLocale,
  bots: readonly BotNode[]
): BotRecentCollapseState {
  const homeChecklist = botHomeChecklistFor(bot)
  const chatChecklist = botChatChecklistFor(bot)
  const base = { bot, activity, bots, nowMs: now, locale }
  const homeTasksCollapse = deriveBotCardRecentCollapse({ ...base, taskChecklist: homeChecklist })
  const chatTasksCollapse = deriveBotCardRecentCollapse({ ...base, taskChecklist: chatChecklist })
  const idleChatCollapse = deriveBotCardRecentCollapse({ ...base, taskChecklist: null })
  const recent = chatTasksCollapse.collapseCompletedTasks
    ? chatTasksCollapse
    : homeTasksCollapse.collapseCompletedTasks
      ? homeTasksCollapse
      : idleChatCollapse
  const hasCollapsedRecent = recent.hasCollapsedRecent && Boolean(recent.summaryText)
  return {
    recent,
    homeChecklist,
    chatChecklist,
    homeChecklistCollapsed: homeTasksCollapse.collapseCompletedTasks,
    chatChecklistCollapsed: chatTasksCollapse.collapseCompletedTasks,
    collapseInactiveChat: recent.collapseInactiveChat,
    hasCollapsedRecent,
    summaryText: hasCollapsedRecent ? recent.summaryText : null
  }
}

export function botRecentCollapseHtmlInner(
  bot: BotNode,
  now: number,
  locale: PanelLocale,
  bots: readonly BotNode[],
  state: BotRecentCollapseState
): string {
  if (!state.hasCollapsedRecent || !state.summaryText) return ''
  const expanded = panelState.expandedBotRecent.has(bot.id)
  const chevron = expanded ? '▾' : '▸'
  const toggle = `<button type="button" class="bot-recent-collapse-toggle" data-bot-recent-collapse-toggle="${esc(bot.id)}" aria-expanded="${expanded ? 'true' : 'false'}" title="${esc(state.summaryText)}">${chevron} ${esc(state.summaryText)}</button>`
  if (!expanded) return toggle
  const str = getPanelStrings(locale)
  const chatRow = state.collapseInactiveChat ? recentNonHomeChatHtml(bot, now, bots) : ''
  const chatKey = taskChecklistKey('bot-chat', bot.recentNonHomeChat?.chatId || bot.id)
  const chatSlot =
    state.chatChecklistCollapsed && state.chatChecklist
      ? taskChecklistSlotHtml('bot-chat', bot.id, chatKey, state.chatChecklist, false, true, str, 'recent')
      : ''
  const homeKey = taskChecklistKey('bot-home', bot.id)
  const homeSlot =
    state.homeChecklistCollapsed && state.homeChecklist
      ? taskChecklistSlotHtml('bot-home', bot.id, homeKey, state.homeChecklist, false, true, str, 'recent')
      : ''
  return `${toggle}<div class="bot-recent-collapse-body">${chatRow}${chatSlot}${homeSlot}</div>`
}

export function botRecentCollapseSlotHtml(
  bot: BotNode,
  activity: BotCardActivity,
  now: number,
  locale: PanelLocale,
  bots: readonly BotNode[],
  state?: BotRecentCollapseState
): string {
  const resolved = state ?? botRecentCollapseStateFor(bot, activity, now, locale, bots)
  const inner = botRecentCollapseHtmlInner(bot, now, locale, bots, resolved)
  return inner
    ? `<div class="bot-recent-collapse" data-dom-key="bot-recent-collapse:${esc(bot.id)}" data-bot-recent-collapse-slot="${esc(bot.id)}">${inner}</div>`
    : ''
}

export function recentNonHomeChatSlotHtml(bot: BotNode, now: number = relativeNow()): string {
  const bots = panelState.snapshot?.bots ?? [bot]
  const locale = activePanelLocale(panelState.snapshot)
  const activity = cardActivityFor(bot, now, locale)
  const state = botRecentCollapseStateFor(bot, activity, now, locale, bots)
  const inner = state.collapseInactiveChat ? '' : recentNonHomeChatHtml(bot, now, bots)
  return `<div class="bot-recent-chat-slot" data-recent-chat-slot="${esc(bot.id)}">${inner}</div>`
}

export function botHomeCollapseStateFor(
  bot: BotNode,
  activity: BotCardActivity,
  locale: PanelLocale,
  contextRing?: ContextRingModel
): BotCardHomeCollapse {
  const cap = botEffectiveContextCap(bot)
  const ring = contextRing ?? buildContextRingModel(bot.chatRounds, cap)
  return deriveBotCardHomeCollapse({ bot, activity, contextRing: ring, locale })
}

export function botRowFootSlotHtml(bot: BotNode, now: number): string {
  return `<div class="pa-row-foot bot-row-foot" data-bot-row-foot="${esc(bot.id)}">${botFootInnerHtml(bot, now)}</div>`
}

export function botChartSlotHtml(bot: BotNode, now: number): string {
  return `<div class="bot-chart-slot" data-bot-chart-slot="${esc(bot.id)}">${botChartAreaForPatch(bot, now)}</div>`
}

export function botHomePromptLineFor(bot: BotNode, now: number): string {
  const attentionKinds = botAttentionKinds(bot)
  const visual = botVisualStateFor(bot, attentionKinds, now)
  const lastAtMs = botLastActivityMs(bot)
  const recency = formatRoundRecency(lastAtMs, now, {
    activeNow: visual.isExecuting,
    inactiveHours: visual.isInactive ? undefined : Number.MAX_SAFE_INTEGER
  })
  return botHomePromptLine(bot, botHomeSession(bot), recency.stale)
}

export function botHomeCollapseSlotInnerHtml(
  bot: BotNode,
  activity: BotCardActivity,
  now: number,
  locale: PanelLocale,
  homeCollapse: BotCardHomeCollapse,
  promptHtml?: string
): string {
  if (!homeCollapse.shouldCollapseHome || !homeCollapse.collapsedSummaryText) return ''
  const summary = homeCollapse.collapsedSummaryText
  const expanded = panelState.expandedIdleHomes.has(bot.id)
  const toggle = `<button type="button" class="bot-home-collapse-toggle" data-bot-home-collapse-toggle="${esc(bot.id)}" aria-expanded="${expanded ? 'true' : 'false'}">${expanded ? '▾' : '▸'} ${esc(summary)}</button>`
  if (!expanded) return toggle
  const cap = botEffectiveContextCap(bot)
  const ring = buildContextRingModel(bot.chatRounds, cap)
  const title = botContextTitle(bot, cap)
  const miss = bot.chatRounds ? botMissBadge(bot.chatRounds) : ''
  const prompt = promptHtml ?? botHomePromptLineFor(bot, now)
  return `${toggle}
    <div class="bot-home-collapse-body">
      ${botContextColHtml(bot, ring, title, locale)}
      <div class="bot-home-collapse-miss" data-bot-home-miss="${esc(bot.id)}">${miss}</div>
      ${botRowFootSlotHtml(bot, now)}
      ${botChartSlotHtml(bot, now)}
      ${prompt}
    </div>`
}

export function botHomeCollapseSlotHtml(
  bot: BotNode,
  activity: BotCardActivity,
  now: number,
  locale: PanelLocale,
  homeCollapse: BotCardHomeCollapse,
  promptHtml?: string
): string {
  const inner = botHomeCollapseSlotInnerHtml(bot, activity, now, locale, homeCollapse, promptHtml)
  return inner
    ? `<div class="bot-home-collapse" data-dom-key="bot-home-collapse:${esc(bot.id)}" data-bot-home-collapse-slot="${esc(bot.id)}">${inner}</div>`
    : ''
}

export function botActiveDelegationFor(
  bot: BotNode,
  snap: TelemetrySnapshot | null,
  now: number,
  locale: PanelLocale
): BotActiveDelegationSummary {
  if (!snap) {
    const strings = getPanelStrings(locale)
    return {
      hasActiveDelegation: false,
      targets: [],
      visibleTargets: [],
      overflowTargetCount: 0,
      entries: [],
      bannerPrefixText: strings.botCardDelegationBannerPrefix,
      pillAriaLabel: '',
      pillMultipleText: strings.botCardDelegationPillMultiple(0),
      pillLiveShortText: strings.botCardDelegationPillChatShort,
      pillLiveTone: 'chat'
    }
  }
  return deriveBotActiveDelegations({
    senderBot: bot,
    snapshot: snap,
    nowMs: now,
    locale,
    activitiesByBotId: panelState.activeCardActivitiesByBotId ?? undefined
  })
}

export function botDelegationAvatarHtml(target: BotDelegationTargetSummary): string {
  const src = target.avatarSrc || target.mascot
  return `<span class="avatar xs bot-delegation-avatar" data-delegation-target="${esc(target.botId)}" style="background:${esc(target.accent)}" data-fallback="${esc(initials(target.botName))}" title="${esc(target.botName)}" aria-hidden="true"><img src="${esc(assetUrl(src))}" alt="" loading="lazy" draggable="false" /></span>`
}

export function botDelegationPillTargetsHtml(delegation: BotActiveDelegationSummary): string {
  if (delegation.targets.length > 1) {
    const avatars = delegation.visibleTargets.map((target) => botDelegationAvatarHtml(target)).join('')
    return `<span class="bot-delegation-avatars">${avatars}</span><span class="bot-delegation-multi-label">${esc(delegation.pillMultipleText)}</span>`
  }
  const target = delegation.visibleTargets[0]
  if (!target) return ''
  return `<span class="bot-delegation-target" data-delegation-target="${esc(target.botId)}">${botDelegationAvatarHtml(target)}<span class="bot-delegation-target-name" title="${esc(target.botName)}">${esc(target.botName)}</span></span>`
}

export function botDelegationPillInnerHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  if (!delegation.hasActiveDelegation) return ''
  const expanded = panelState.expandedBotDelegations.has(bot.id)
  return `<button type="button" class="bot-delegation-toggle" data-bot-delegation-toggle="${esc(bot.id)}" aria-expanded="${expanded ? 'true' : 'false'}" aria-label="${esc(delegation.pillAriaLabel)}" title="${esc(delegation.pillAriaLabel)}">
      <span class="bot-delegation-arrow" aria-hidden="true">↗</span>
      ${botDelegationPillTargetsHtml(delegation)}
      <span class="bot-delegation-sep" aria-hidden="true">·</span>
      <span class="bot-delegation-live-short bot-delegation-live-short-${delegation.pillLiveTone}">${esc(delegation.pillLiveShortText)}</span>
      <span class="bot-delegation-chevron" aria-hidden="true">${expanded ? '▴' : '▾'}</span>
    </button>`
}

export function botDelegationPillSlotHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  const inner = botDelegationPillInnerHtml(bot, delegation)
  return inner
    ? `<span class="bot-delegation-pill-slot" data-dom-key="bot-delegation-pill:${esc(bot.id)}" data-bot-delegation-slot="${esc(bot.id)}">${inner}</span>`
    : ''
}

export function botDelegationLiveLineHtml(line: BotDelegationLiveLine): string {
  const statusLabel = line.statusLabel
  const statusIndex = statusLabel ? line.text.lastIndexOf(statusLabel) : -1
  const statusHtml =
    statusIndex >= 0
      ? `${esc(line.text.slice(0, statusIndex))}<span class="bot-delegation-live-status bot-delegation-live-status-${line.liveTone}">${esc(statusLabel)}</span>`
      : esc(line.text)
  return `<div class="bot-delegation-live-line bot-delegation-live-line-${line.liveTone}" data-delegation-live-tone="${line.liveTone}" title="${esc(line.text)}">${statusHtml}</div>`
}

export function botDelegationEntryHtml(entry: BotDelegationDropdownEntry): string {
  const titleText = `${entry.itemNumberLabel ? `${entry.itemNumberLabel} · ` : ''}${entry.title}`
  const itemHtml =
    entry.canOpenDrawer && entry.itemId
      ? `<button type="button" class="bot-delegation-item-link" data-open-item="${esc(entry.itemId)}" title="${esc(titleText)}">${esc(titleText)} ↗</button>`
      : `<div class="bot-delegation-item-static" title="${esc(titleText)}">${esc(titleText)}</div>`
  const lines = entry.targetLines.map(botDelegationLiveLineHtml).join('')
  return `<div class="bot-delegation-entry">${itemHtml}${lines}</div>`
}

export function botDelegationDropdownInnerHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  if (!delegation.hasActiveDelegation || !panelState.expandedBotDelegations.has(bot.id)) return ''
  const entries = delegation.entries.map((entry) => botDelegationEntryHtml(entry)).join('')
  return entries ? `<div class="bot-delegation-dropdown">${entries}</div>` : ''
}

export function botDelegationDropdownSlotHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  const inner = botDelegationDropdownInnerHtml(bot, delegation)
  return inner
    ? `<div class="bot-delegation-dropdown-slot" data-dom-key="bot-delegation-dropdown:${esc(bot.id)}" data-bot-delegation-dropdown-slot="${esc(bot.id)}">${inner}</div>`
    : ''
}

export function botStateSlotHtml(bot: BotNode): string {
  if (botCleanHome(bot)) return ''
  const roundsTotal =
    bot.chatRounds && Number.isFinite(bot.chatRounds.total) && bot.chatRounds.total > 0
      ? bot.chatRounds.total
      : null
  return roundsTotal === null ? botEmptyTelemetryTag(bot) : ''
}

export function parseBrtDateTimeMs(value: string | undefined): number | undefined {
  const match = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})(?: BRT)?$/.exec((value ?? '').trim())
  if (!match) return undefined
  const stamp = Date.UTC(
    Number(match[3]),
    Number(match[2]) - 1,
    Number(match[1]),
    Number(match[4]) + 3,
    Number(match[5])
  )
  return Number.isFinite(stamp) ? stamp : undefined
}

export function botLastActivityMs(bot: BotNode): number | undefined {
  const candidates = [
    bot.lastActivityAtMs,
    parseBrtDateTimeMs(bot.lastActivityAt),
    bot.latestChat?.lastActivityAtMs,
    parseBrtDateTimeMs(bot.latestChat?.lastActivityAt),
    bot.telemetryChat?.lastActivityAtMs,
    parseBrtDateTimeMs(bot.telemetryChat?.lastActivityAt),
    bot.chatLastActivityAtMs
  ]
  let latest = 0
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > latest) {
      latest = candidate
    }
  }
  const series = bot.chatRounds
  const lastRound = series?.rounds?.[series.rounds.length - 1]
  if (lastRound && Number.isFinite(lastRound.atMs) && lastRound.atMs > latest) latest = lastRound.atMs
  return latest > 0 ? latest : undefined
}

export function botProviderDisplay(bot: BotNode): { rawAgent: string; label: string } {
  const liveProvider = (bot.liveProvider ?? '').trim()
  const rawAgent = liveProvider || (bot.rawAgent ?? '').trim() || bot.agent
  const modelLabel = formatInlinePlain((bot.modelLabel ?? '').trim())
  const label = modelLabel || engineLabel(rawAgent || bot.agent)
  return { rawAgent, label }
}

export function botProviderBadgeHtml(bot: BotNode): string {
  const { rawAgent, label } = botProviderDisplay(bot)
  const shortLabel = shortProviderModelLabel(label) || label
  const effort = classifyEffort(bot.effort)
  const model = realBotModelText(bot)
  const title = [
    `Provedor e modelo selecionados agora no chat ${botScopeLabel(bot)}: ${label}`,
    ...(effort ? [`esforço: ${effort.text}`] : []),
    model ? 'modelo real informado pelo host' : modelStatusHint(bot.modelStatus)
  ].join(' · ')
  const icon = engineIconTag(rawAgent)
  const iconHtml = icon
    ? `<span class="bot-provider-icon" aria-hidden="true">${icon}</span>`
    : '<span class="bot-provider-icon bot-provider-fallback" aria-hidden="true">⚙</span>'
  return `<span class="bot-provider-badge" title="${esc(title)}">${iconHtml}<span class="bot-provider-label">${esc(shortLabel)}</span></span>`
}

export function isAntigravityProviderLabel(value: string): boolean {
  const clean = value.trim().toLowerCase()
  return (
    clean === 'antigravity' ||
    clean.startsWith('antigravity/') ||
    clean === 'gemini' ||
    clean.startsWith('gemini/') ||
    clean.startsWith('gemini-')
  )
}

export function botSupportsLocalTelemetry(bot: BotNode): boolean {
  const { rawAgent } = botProviderDisplay(bot)
  return rawAgent.trim().toLowerCase().startsWith('opencode') || isAntigravityProviderLabel(rawAgent)
}

export function botHasTelemetryEvidence(bot: BotNode): boolean {
  if (bot.hasLocalTelemetry === true) return true
  if (bot.chatTelemetryAvailable === true) return true
  if (bot.telemetryChat?.hasLocalTelemetry === true) return true
  if (bot.latestChat?.hasLocalTelemetry === true) return true
  const series = bot.chatRounds
  if (series && (series.clean === true || (series.total ?? 0) > 0 || (series.rounds?.length ?? 0) > 0)) return true
  return Boolean(bot.chatTokens && hasTokenUsage(bot.chatTokens))
}

export function botLocalTelemetryAbsent(bot: BotNode): boolean {
  if (botHasTelemetryEvidence(bot)) return false
  if (bot.hasLocalTelemetry === false) return true
  if (!botSupportsLocalTelemetry(bot)) return true
  const { rawAgent } = botProviderDisplay(bot)
  return isAntigravityProviderLabel(rawAgent) && bot.chatTelemetryAvailable !== true
}

export function botHasTokensOnly(bot: BotNode): boolean {
  return Boolean(bot.chatTokens && hasTokenUsage(bot.chatTokens))
}

export function botEmptyTelemetryTag(bot: BotNode): string {
  if (botCleanHome(bot)) return ''
  const { rawAgent } = botProviderDisplay(bot)
  const providerLabel = engineLabel(rawAgent || bot.agent)
  if (botLocalTelemetryAbsent(bot)) {
    const title = isAntigravityProviderLabel(rawAgent)
      ? 'Nenhum chat/sessão do bot tem telemetria local legível (transcript.jsonl ausente ou ilegível)'
      : 'Nenhum chat/sessão do bot expõe rodadas/tokens na telemetria local (bancos do OpenCode)'
    return `<span class="bot-meta-text bot-state-tag state-muted" title="${esc(title)}">${esc(`${providerLabel} · sem telemetria local`)}</span>`
  }
  if (botHasTokensOnly(bot)) return ''
  if (botSupportsLocalTelemetry(bot)) {
    const emptyLabel =
      bot.telemetryChat?.isHome === false
        ? 'Último chat limpo · 0 rodadas'
        : 'Home limpo · 0 rodadas'
    return `<span class="bot-meta-text bot-state-tag state-muted" title="Chat sem rodadas registradas na sessão nativa atual">${esc(emptyLabel)}</span>`
  }
  return `<span class="bot-meta-text bot-state-tag state-muted" title="Este provedor não expõe rodadas/tokens na telemetria local (bancos do OpenCode)">${esc(`${providerLabel} · sem telemetria local`)}</span>`
}

export function botRecencyTitle(recency: RoundRecency, scopeLabel: string): string {
  const when = recency.lastAtMs ? formatBrasiliaDateTime(recency.lastAtMs) : ''
  if (recency.activeNow) {
    return when
      ? `Atividade em andamento agora · última atividade do bot (chat ${scopeLabel}): ${when}`
      : `Atividade em andamento agora no chat ${scopeLabel}`
  }
  if (!recency.lastAtMs) return 'Sem atividade registrada para este bot'
  const suffix = recency.stale ? ` · inativa há ${BOT_INACTIVE_HOURS}h ou mais` : ''
  return `Última atividade real do bot: ${when}${suffix}`
}

export function botTokensPill(bot: BotNode, scopeLabel = botScopeLabel(bot)): string {
  const tokens = bot.chatTokens
  if (!tokens || !hasTokenUsage(tokens)) return ''
  const parts = botTokenUsageParts(tokens)
  const rounds = bot.chatRounds?.total
  const sessionPart =
    typeof rounds === 'number' && rounds > 0
      ? ` · ${rounds} ${rounds === 1 ? 'rodada' : 'rodadas'}`
      : ''
  const title = `Tokens acumulados da sessão ${scopeLabel} atual${sessionPart}: ${formatTokenUsageBreakdown(tokens)}`
  return `<span class="bot-tokens" title="${esc(title)}"><span class="t-up">↑ ${esc(parts.up)}</span> <span class="sep">·</span> <span class="t-cache">↻ ${esc(parts.cache)}</span> <span class="sep">·</span> <span class="t-down">↓ ${esc(parts.down)}</span></span>`
}

export function botEffectiveContextCap(bot: BotNode): number {
  const modelCap =
    typeof bot.modelContextLimit === 'number' &&
    Number.isFinite(bot.modelContextLimit) &&
    bot.modelContextLimit > 0
      ? bot.modelContextLimit
      : undefined
  return effectiveContextCap(modelCap)
}

export function botContextTitle(bot: BotNode, effectiveCap: number): string {
  const scopeLabel = botScopeLabel(bot)
  const series = bot.chatRounds
  const lastAt = botLastActivityMs(bot)
  const lastPart = lastAt ? [`última rodada ${formatBrasiliaDateTime(lastAt)}`] : []
  if (botCleanHome(bot)) {
    return [
      `Contexto da última rodada (sessão ${scopeLabel} atual): 0% do teto efetivo ${formatCapLabel(effectiveCap)} · 0 rodadas`,
      ...lastPart
    ].join(' · ')
  }
  const context = series?.lastContext
  const hasContext = Boolean(
    series &&
      Number.isFinite(series.total) &&
      series.total > 0 &&
      typeof context === 'number' &&
      Number.isFinite(context) &&
      context >= 0
  )
  if (!hasContext || !series || typeof context !== 'number') {
    return [
      `Contexto da última rodada (sessão ${scopeLabel} atual): sem dados de contexto para exibir`,
      `teto efetivo ${formatCapLabel(effectiveCap)}`,
      ...lastPart
    ].join(' · ')
  }
  const health = botContextHealth(context, effectiveCap)
  return [
    `Contexto da última rodada (sessão ${scopeLabel} atual) vs teto efetivo ${formatCapLabel(effectiveCap)}: ${formatBotContextSummary(context, effectiveCap)}`,
    `mediana ${formatRoundToken(series.medianContext)} · pico ${formatRoundToken(series.peakContext)} (#${series.peakRound} · ${formatContextPercent(series.peakContext, effectiveCap)} do teto)`,
    `saúde ${botContextHealthLabel(health)}`,
    ...lastPart
  ].join(' · ')
}

export function botContextRingHtml(bot: BotNode, ring: ContextRingModel, title: string): string {
  const classes = [
    'pill',
    'ctx-pill',
    contextRingToneClass(ring.tier),
    'pc-ring-wrap',
    'pa-ctx-ring',
    'bot-ctx-ring',
    ring.clean ? 'is-clean' : '',
    ring.tier === null ? 'is-neutral' : '',
    ring.isEmpty ? 'is-empty' : ''
  ]
    .filter(Boolean)
    .join(' ')
  const dash = contextRingDashArray(ring)
  return `<div class="${classes}" data-dom-key="ctx-ring" data-ctx-ring="${esc(bot.id)}" data-ctx-tier="${ring.tier ?? 'neutral'}" data-ctx-has-data="${ring.hasData ? '1' : '0'}" data-ctx-clean="${ring.clean ? '1' : '0'}" title="${esc(title)}" role="img" aria-label="${esc(title)}">
      <svg class="pc-ring-svg bot-ctx-ring-svg" width="${CONTEXT_RING_SIZE}" height="${CONTEXT_RING_SIZE}" viewBox="0 0 ${CONTEXT_RING_SIZE} ${CONTEXT_RING_SIZE}" aria-hidden="true" focusable="false">
        <circle class="pc-ring-track bot-ctx-ring-track" cx="${CONTEXT_RING_CENTER}" cy="${CONTEXT_RING_CENTER}" r="${CONTEXT_RING_RADIUS}" fill="none" stroke="currentColor" stroke-width="4"></circle>
        <circle class="pc-ring-progress bot-ctx-ring-progress" cx="${CONTEXT_RING_CENTER}" cy="${CONTEXT_RING_CENTER}" r="${CONTEXT_RING_RADIUS}" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-dasharray="${dash}" transform="rotate(-90 ${CONTEXT_RING_CENTER} ${CONTEXT_RING_CENTER})"></circle>
      </svg>
      <span class="pc-ring-val bot-ctx-ring-val">${esc(ring.percentText)}</span>
    </div>`
}

export function botMissBadge(series: TokenRoundSeries): string {
  if (series.clean === true) return ''
  const missCount = typeof series.missCount === 'number' ? series.missCount : 0
  if (missCount <= 0) return ''
  return `<span class="pill miss-alert" title="Queda de prompt cache em ${missCount} rodada${missCount === 1 ? '' : 's'} (> 1) ao longo da sessão: contexto reenviado como entrada nova (marcadas em âmbar quando exibidas nas últimas rodadas)">⚠ ${missCount}× cache miss</span>`
}

/** Estado visual unificado: bolinha, borda, rótulo e recolhimento do gráfico. */
export function botVisualStateFor(bot: BotNode, attentionKinds: Set<WorkerAttentionKind>, now: number) {
  return resolveBotVisualState(bot, {
    items: panelState.snapshot?.items ?? [],
    attentionKinds,
    lastActivityAtMs: botLastActivityMs(bot),
    now
  })
}

export function botHomeSession(bot: BotNode): WorkerExecution | undefined {
  return bot.activeWorkers.find((worker) => isOwnHomeSession(worker, bot))
}

/** Subcards renderizados abaixo do card: workers primeiro, chats/handoffs paralelos depois, nunca a Home. */
export function botParallelSubcards(bot: BotNode): WorkerExecution[] {
  const subcards = bot.activeWorkers.filter((worker) => !isOwnHomeSession(worker, bot))
  const workers = subcards.filter((worker) => !isHomeSession(worker))
  const chats = subcards.filter((worker) => isHomeSession(worker))
  return [...workers, ...chats]
}

/** Linha compacta e discreta do último pedido ativo/recente da Home, abaixo do gráfico. */
export function botHomePromptLine(
  bot: BotNode,
  homeSession: WorkerExecution | undefined,
  stale: boolean
): string {
  if (stale) return ''
  const prompt = cleanPedidoTooltip(
    selectPedidoText([homeSession?.fullPrompt, homeSession?.prompt, bot.chatLastAsked])
  )
  if (!prompt) return ''
  const plain = truncatePedidoText(
    formatInlinePlain(prompt).replace(/\s+/g, ' ').trim() || prompt.replace(/\s+/g, ' ')
  )
  return `<div class="bot-home-prompt" data-dom-key="bot-home-prompt" title="${esc(prompt)}"><span class="k">Pedido:</span> <span class="bot-home-prompt-text">${esc(plain)}</span></div>`
}

/** Home limpo: sem rodadas/contexto ativo e sem telemetria ausente que impeça afirmar isso. */
export function botHomeIsClean(bot: BotNode): boolean {
  if (bot.hasLocalTelemetry === false) return false
  const series = bot.chatRounds
  if (
    series &&
    ((series.total ?? 0) > 0 ||
      (series.rounds?.length ?? 0) > 0 ||
      (series.lastContext ?? 0) > 0)
  ) {
    return false
  }
  if (bot.chatTokens && hasTokenUsage(bot.chatTokens)) return false
  if (!botSupportsLocalTelemetry(bot)) return false
  const { rawAgent } = botProviderDisplay(bot)
  if (isAntigravityProviderLabel(rawAgent) && bot.chatTelemetryAvailable !== true) return false
  return true
}

export function botContextColHtml(
  bot: BotNode,
  contextRing: ContextRingModel,
  contextTitle: string,
  locale: PanelLocale
): string {
  const readout = formatHomeDonutScopeText(contextRing.readoutText, locale)
  return `<div class="pa-ctx-col bot-ctx-col">
      ${botContextRingHtml(bot, contextRing, contextTitle)}
      <span class="pa-ctx-readout bot-ctx-readout mono" data-ctx-readout="${esc(bot.id)}" title="${esc(contextTitle)}">${esc(readout)}</span>
    </div>`
}

export function botFootInnerHtml(bot: BotNode, now: number): string {
  const scope = botScopeSummary(bot)
  const series = botChartSeries(bot)
  const chartExpanded = panelState.expandedBotCharts.has(bot.id)
  const chartToggle = series
    ? `<button type="button" class="bot-chart-toggle tf-btn ghost pa-chart-toggle${chartExpanded ? ' active' : ''}" data-bot-chart-toggle="${esc(bot.id)}" aria-expanded="${chartExpanded ? 'true' : 'false'}" title="${chartExpanded ? 'Recolher gráfico de rodadas do chat' : 'Expandir gráfico de rodadas do chat'}">${chartExpanded ? '▾ Ocultar gráfico' : '▸ Gráfico'}</button>`
    : ''
  const scopeHtml = botScopeSpanHtml(scope)
  return `${scopeHtml}${chartToggle}`
}

export function botChartAreaForPatch(bot: BotNode, now: number): string {
  const attentionKinds = botAttentionKinds(bot)
  const visual = botVisualStateFor(bot, attentionKinds, now)
  const lastAtMs = botLastActivityMs(bot)
  const recency = formatRoundRecency(lastAtMs, now, {
    activeNow: visual.isExecuting,
    inactiveHours: visual.isInactive ? undefined : Number.MAX_SAFE_INTEGER
  })
  const effectiveCap = botEffectiveContextCap(bot)
  const series = botChartSeries(bot)
  if (!series) return ''
  const chartExpanded = panelState.expandedBotCharts.has(bot.id)
  if (!chartExpanded) return ''
  const scopeLabel = botScopeLabel(bot)
  const cacheHit = cacheHitRate(bot.chatTokens, {
    roundCount: series.total,
    telemetryAvailable: bot.chatTelemetryAvailable,
    afterContextBoundary: series.contextBoundary === true
  })
  const chartTelemetryHtml = `${cacheHitPillHtml(cacheHit, bot.chatTokens, `Cache hit da sessão ${scopeLabel}`)}${botTokensPill(bot, scopeLabel)}`
  return botChartHtml(bot, series, effectiveCap, recency.stale, {
    telemetryHtml: chartTelemetryHtml
  })
}
