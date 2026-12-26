import { deriveBotCardHomeCollapse, hasLocalBotCardActivity, isRunningExecution, type BotCardActiveWorkerSummary, type BotCardActivity, type BotCardPriorityTone } from '../data/bot-card-activity'
import type { BotActiveDelegationSummary } from '../data/bot-card-delegation'
import { buildChatHierarchy, type ChatParentGroup } from '../data/chat-parent'
import { resolveChatOrigin } from '../data/chat-origin'
import { HOST_FILTER_ALL, HOST_FILTER_FALLBACK_LABEL, HOST_FILTER_LOCAL_LABEL, HOST_FILTER_SSH, buildHostFilterOptions, filterBotsByHost, filterBotsByState, isBotWorking, resolveDisplayedBots, shouldShowResetBotOrder, type BotVisualState, type HostFilterOption, type HostFilterOptions } from '../data/bot-view'
import { formatInlinePlain } from '../data/drawer-text'
import { getPanelStrings, type PanelLocale, type PanelStrings } from '../data/i18n'
import { friendlyWorkerTag } from '../data/subcard-view'
import { hasTaskChecklist, taskChecklistKey } from '../data/task-checklist-view'
import { buildContextRingModel, cacheHitRate } from '../data/usage-rounds'
import { formatBrasiliaDateTime, formatBrasiliaShortDateTime, formatRoundRecency } from '../data/view-helpers'
import { type BotNode, type TelemetrySnapshot, type WorkerExecution } from '../types'
import { botActiveDelegationFor, botContextColHtml, botContextTitle, botDelegationDropdownSlotHtml, botDelegationPillSlotHtml, botEffectiveContextCap, botEmptyTelemetryTag, botHomeCollapseSlotHtml, botHomeIsClean, botHomePromptLine, botHomeSession, botLastActivityMs, botMissBadge, botParallelSubcards, botProviderBadgeHtml, botRecencyTitle, botRecentCollapseSlotHtml, botRecentCollapseStateFor, botScopeSpanHtml, botScopeSummary, botTokensPill, botVisualStateFor, cardActivitiesByBotIdFor, cardActivityFor, recentChatListedInSubcards, recentNonHomeChatHtml, recentNonHomeChatSlotHtml } from './bot-card-activity'
import { chatParentOriginKind } from './chat-parent'
import { botChartHtml, botChartSeries, botRoundDetailContext, botScopeLabel, cacheHitPillHtml } from './charts'
import { activePanelLocale, avatarHtml, botAttentionKinds, botEffortPill, botFilterLabel, botHostBadgeHtml, botsInScope, currentWorkerOrdinalIndex, dumpPartialTitle, engineIconTag, esc, isHostChipActive, itemOpenKey, needsYouGlyphHtml, needsYouItemForBot, openItemsOf, ownerDisplayName, panelStrings, realBotModelText, relativeNow } from './shared'
import { panelState } from './state'
import { taskChecklistSlotHtml } from './task-checklist'
import { elapsedCompact } from './time-format'
import { isHomeSession, isOwnHomeSession, workerThread, workerTreeTone, workerWorkspaceTarget } from './worker-thread'

export function botHomeTaskChecklistSlotHtml(bot: BotNode, str: PanelStrings): string {
  const owner = bot.id
  const key = taskChecklistKey('bot-home', owner)
  const checklist =
    !botHomeIsClean(bot) && hasTaskChecklist(bot.homeTasks) ? bot.homeTasks : undefined
  return taskChecklistSlotHtml('bot-home', owner, key, checklist, false, true, str)
}

export function botRecentChatHasWorkerChildren(bot: BotNode): boolean {
  const subcards = botParallelSubcards(bot)
  const hierarchy = buildChatHierarchy({
    botId: bot.id,
    sessions: subcards.filter((worker) => isHomeSession(worker)),
    workers: subcards.filter((worker) => !isHomeSession(worker)),
    recent: bot.recentNonHomeChat
  })
  return Boolean(hierarchy.recentGroup && hierarchy.recentGroup.children.length > 0)
}

export function botChatTaskChecklistSlotHtml(bot: BotNode, str: PanelStrings): string {
  const owner = bot.id
  const chat = bot.recentNonHomeChat
  const chatId = (chat?.chatId || chat?.sessionId || '').trim()
  const key = taskChecklistKey('bot-chat', chat?.chatId || bot.id)
  const listed = chat ? recentChatListedInSubcards(bot, chatId) : false
  const checklist =
    chat && chatId && !listed && hasTaskChecklist(chat.tasks) ? chat.tasks : undefined
  const aligned = botRecentChatHasWorkerChildren(bot) ? 'bot-chat-tasks-aligned' : ''
  return taskChecklistSlotHtml('bot-chat', owner, key, checklist, false, true, str, undefined, aligned)
}

/** Resumo compacto de itens/espera para o subtítulo do card do bot. */
export function botCountSummary(bot: BotNode): string {
  const open = openItemsOf(bot)
  const waiting = open.filter((item) => item.status === 'waiting').length
  const planned = open.filter((item) => item.status === 'planned').length
  const active = open.filter((item) => item.status !== 'planned').length
  if (bot.needsYouCount > 0) return `${bot.needsYouCount} needs you`
  if (waiting > 0) return `${waiting} espera`
  if (active > 0) return `${active} ${active === 1 ? 'item' : 'itens'}`
  if (planned > 0) return `${planned} planejado${planned === 1 ? '' : 's'}`
  return ''
}

export function botSubtitle(bot: BotNode): string {
  const counts = botCountSummary(bot)
  return counts ? `${bot.roleLabel} · ${counts}` : bot.roleLabel
}

export function botSubtitleTitle(bot: BotNode): string {
  const role = (bot.fullRoleLabel ?? bot.roleLabel ?? '').trim() || bot.roleLabel
  const counts = botCountSummary(bot)
  return counts ? `${role} · ${counts}` : role
}

export function botStatusDotHtml(
  visual: ReturnType<typeof botVisualStateFor>,
  hiddenFromA11y = true,
  activityTone: BotCardPriorityTone = 'idle'
): string {
  return `<span class="bot-status-dot ${visual.dotClass} bot-activity-${activityTone}" data-activity-tone="${activityTone}" title="Estado: ${esc(visual.stateLabel)}"${hiddenFromA11y ? ' aria-hidden="true"' : ''}></span>`
}

/** Delegação externa sozinha (Home inativa, sem chat/worker local) não pinta o avatar. */
export function effectiveCardVisual(
  visual: BotVisualState,
  activity: BotCardActivity,
  delegation: BotActiveDelegationSummary
): BotVisualState {
  const onlyExternalDelegation =
    delegation.hasActiveDelegation && !hasLocalBotCardActivity(activity)
  if (!onlyExternalDelegation) return visual
  if (visual.key === 'idle' && visual.tone === 'idle' && visual.dotClass === 'st-idle') return visual
  return {
    ...visual,
    key: 'idle',
    tone: 'idle',
    dotClass: 'st-idle',
    stateLabel: 'Ocioso',
    isExecuting: false,
    isActive: false,
    isIdle: true,
    collapseChartByDefault: true
  }
}

export function workerDispatchKey(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .replace(/^(?:orca_session_id:)+/i, '')
    .trim()
    .toLowerCase()
}

export function botScopePill(
  subcards: readonly WorkerExecution[],
  relatedWorkers: readonly WorkerExecution[] = subcards
): string {
  let workers = 0
  let chats = 0
  for (const worker of subcards) {
    if (!isRunningExecution(worker, relatedWorkers)) continue
    if (isHomeSession(worker)) chats += 1
    else workers += 1
  }
  if (workers === 0 && chats === 0) return ''
  const parts: string[] = []
  if (workers > 0) parts.push(`${workers} ${workers === 1 ? 'worker ativo' : 'workers ativos'}`)
  if (chats > 0) parts.push(`${chats} ${chats === 1 ? 'chat paralelo' : 'chats paralelos'}`)
  const label = parts.join(' · ')
  return `<span class="bot-meta-text bot-scope-fixed bot-scope-count" title="${esc(`Subcards paralelos do bot: ${label}`)}">${esc(label)}</span>`
}

/** Pílula viva da Home executando: substitui `ativo agora` e mostra o timer da execução atual. */
export function botHomeLivePill(homeSession: WorkerExecution, now: number): string {
  const startedAt = homeSession.stateStartedAtMs ?? homeSession.startedAtMs
  const elapsed = elapsedCompact(startedAt, now)
  const title = [
    `Home executando${homeSession.toolName ? ` · ferramenta: ${homeSession.toolName}` : ''}`,
    startedAt ? `início: ${formatBrasiliaDateTime(startedAt)}` : '',
    homeSession.usage ? dumpPartialTitle(homeSession.usage, 'Tempo total') : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const timer =
    startedAt && elapsed
      ? ` · <span data-relative-at="${startedAt}" data-relative-kind="elapsed">${esc(elapsed)}</span>`
      : ''
  return `<span class="pill bot-home-live st-work" data-bot-home-live="1" title="${esc(title)}">● Executando${timer}</span>`
}

export function botHasActiveWorker(bot: BotNode): boolean {
  return bot.activeWorkers.length > 0
}

/** Critério exato de bot ocioso compacto: sem worker ativo e com Home limpo. */
export function isIdleCleanBot(bot: BotNode): boolean {
  if (botHasActiveWorker(bot)) return false
  if (isBotWorking(bot)) return false
  if (bot.recentNonHomeChat) return false
  return botHomeIsClean(bot)
}

/** Modo Foco oculta inativos/ociosos sem atividade recente, mesmo com telemetria histórica. */
export function isHiddenByFocusMode(bot: BotNode): boolean {
  if (panelState.selectedBotId === bot.id) return false
  if (botHasActiveWorker(bot) || isBotWorking(bot)) return false
  if (bot.needsYouCount > 0 || bot.liveState === 'blocked') return false
  const attentionKinds = botAttentionKinds(bot)
  if (attentionKinds.size > 0) return false
  const now = relativeNow()
  const visual = botVisualStateFor(bot, attentionKinds, now)
  if (visual.isInactive) return true
  if (
    visual.key === 'blocked' ||
    visual.key === 'needs' ||
    visual.key === 'active' ||
    visual.key === 'reviewing' ||
    visual.key === 'waiting'
  ) {
    return false
  }
  const lastAtMs = botLastActivityMs(bot)
  if (!lastAtMs) return true
  return formatRoundRecency(lastAtMs, now).stale
}

export function needsYouBadgeTitle(bot: BotNode): string {
  const count = bot.needsYouCount
  const unit = count === 1 ? 'item' : 'itens'
  return `Precisa de você: ${count} ${unit} · clique para abrir o item em Needs you`
}

/** Badge compacto `? N` âmbar na linha do título do bot (clicável abre o Drawer do item). */
export function botNeedsYouBadgeHtml(bot: BotNode): string {
  if (!(bot.needsYouCount > 0)) return ''
  const snap = panelState.snapshot
  const item = needsYouItemForBot(bot, snap)
  const openKey = item ? itemOpenKey(item, snap) : ''
  return `<button type="button" class="pill st-needs bot-needs-count" data-bot-needs-badge="${esc(bot.id)}"${openKey ? ` data-open-item="${esc(openKey)}"` : ''} title="${esc(needsYouBadgeTitle(bot))}">${needsYouGlyphHtml()} ${bot.needsYouCount}</button>`
}

/** Selo circular `?` âmbar no canto do avatar do bot (somente com N > 0). */
export function botNeedsYouSeloHtml(bot: BotNode): string {
  if (!(bot.needsYouCount > 0)) return ''
  return `<span class="bot-needs-selo" data-bot-needs-selo="${esc(bot.id)}" title="${esc(`Precisa de você: ${bot.needsYouCount}`)}" aria-hidden="true">?</span>`
}

export function botCompactAlertsHtml(bot: BotNode, _ownerLabel: string): string {
  const pills = [
    bot.paused === true
      ? '<span class="pill st-idle" title="Bot pausado no Orca">⏸ Pausado</span>'
      : ''
  ].filter(Boolean)
  return pills.join('')
}

export function botHomeOpenDataAttrs(bot: BotNode, session: WorkerExecution | undefined): string {
  const homeSession = session && isOwnHomeSession(session, bot) ? session : undefined
  const hostId = bot.hostId ?? homeSession?.hostId
  return [
    `data-open-bot="${esc(bot.id)}"`,
    `data-bot-name="${esc(bot.name)}"`,
    `data-bot-folder="${esc(bot.folder)}"`,
    homeSession?.chatId ? `data-chat-id="${esc(homeSession.chatId)}"` : '',
    hostId ? `data-host-id="${esc(hostId)}"` : ''
  ]
    .filter(Boolean)
    .join(' ')
}

export function botHomeNameButton(bot: BotNode, session: WorkerExecution | undefined): string {
  const label = `Abrir Home de ${bot.name}`
  return `<button type="button" class="bot-name pa-name bot-home-name" ${botHomeOpenDataAttrs(bot, session)} title="${esc(label)}" aria-label="${esc(label)}">${esc(bot.name)}</button>`
}

export function botCompactCard(
  bot: BotNode,
  hasSelectedBot: boolean,
  allowDrag: boolean,
  ownerLabel = 'você'
): string {
  const isSelected = panelState.selectedBotId === bot.id
  const dimmed = hasSelectedBot && !isSelected ? 'dimmed' : ''
  const now = relativeNow()
  const str = panelStrings()
  const locale = activePanelLocale()
  const bots = panelState.snapshot?.bots ?? [bot]
  const activity = cardActivityFor(bot, now, locale)
  const recentState = botRecentCollapseStateFor(bot, activity, now, locale, bots)
  const workerLines = botActiveWorkerLinesHtml(
    bot,
    activity,
    !recentState.collapseInactiveChat && recentNonHomeChatHtml(bot, now) !== '',
    locale
  )
  const tone = activity.priorityTone
  const delegation = botActiveDelegationFor(bot, panelState.snapshot, now, locale)
  const attentionKinds = botAttentionKinds(bot)
  const visual = effectiveCardVisual(botVisualStateFor(bot, attentionKinds, now), activity, delegation)
  const cardTone = visual.tone
  const hostBadge = botHostBadgeHtml(bot)
  const roleTitle = formatInlinePlain(botSubtitleTitle(bot)) || formatInlinePlain(bot.roleLabel || '')
  const session = botHomeSession(bot)
  const nameButton = botHomeNameButton(bot, session)
  const model = realBotModelText(bot)
  const modelHtml = model
    ? `<span class="bot-compact-model" title="${esc(`Modelo real: ${bot.modelLabel}`)}">${esc(model)}</span>`
    : ''
  const lastAtMs = botLastActivityMs(bot)
  const lastAccess = formatBrasiliaShortDateTime(lastAtMs)
  const lastAccessTitle = lastAtMs
    ? `Última atividade real do bot (BRT): ${formatBrasiliaDateTime(lastAtMs)}`
    : 'Sem atividade registrada para este bot'
  const toggleTitle = panelState.focusMode && roleTitle ? roleTitle : `Expandir card de ${bot.name}`
  const delegationPill = botDelegationPillSlotHtml(bot, delegation)
  const delegationDropdown = botDelegationDropdownSlotHtml(bot, delegation)
  const chatChecklistSlot = recentState.chatChecklistCollapsed
    ? ''
    : botChatTaskChecklistSlotHtml(bot, str)
  const homeChecklistSlot = recentState.homeChecklistCollapsed
    ? ''
    : botHomeTaskChecklistSlotHtml(bot, str)
  const recentCollapseSlot = botRecentCollapseSlotHtml(bot, activity, now, locale, bots, recentState)
  const needsAvatarClass = bot.needsYouCount > 0 ? ' bot-avatar-needs' : ''
  return `
    <div class="bot-card bot-card-compact pa-row pa-row-compact bot-row-precision bot-state-${cardTone} ${bot.needsYouCount > 0 ? 'needs' : ''} ${isSelected ? 'selected' : ''} ${dimmed} bot-activity-${tone}" data-dom-key="bot:${esc(bot.id)}" data-bot-card="${esc(bot.id)}" data-bot-id="${esc(bot.id)}" data-activity-tone="${tone}" data-idle-compact="1" data-toggle-idle-bot="${esc(bot.id)}">
      <div class="bot-compact-row">
        <span class="bot-avatar-hit bot-activity-${tone}${needsAvatarClass}" data-activity-tone="${tone}">
          ${avatarHtml(bot.avatar, bot.accentHex, bot.name, 'sm')}
          ${botStatusDotHtml(visual, false, tone)}
          ${botNeedsYouSeloHtml(bot)}
        </span>
        ${nameButton}
        ${botNeedsYouBadgeHtml(bot)}
        ${delegationPill}
        <button type="button" class="bot-compact-toggle" data-toggle-idle-bot="${esc(bot.id)}" data-dom-key="bot-idle-toggle:${esc(bot.id)}" aria-expanded="false" title="${esc(toggleTitle)}">
          ${modelHtml}
          ${hostBadge}
          ${botCompactAlertsHtml(bot, ownerLabel)}
          <span class="bot-meta-text bot-compact-last-access" title="${esc(lastAccessTitle)}">último acesso ${esc(lastAccess)}</span>
        </button>
        ${allowDrag ? `<span class="bot-drag-handle" data-select-bot="${esc(bot.id)}" title="Clique para filtrar por este bot · arraste para reordenar" aria-hidden="true">⋮⋮</span>` : ''}
      </div>
      ${delegationDropdown}
      ${recentNonHomeChatSlotHtml(bot, now)}
      ${workerLines.linked}
      ${workerLines.unlinked}
      ${chatChecklistSlot}
      ${homeChecklistSlot}
      ${recentCollapseSlot}
    </div>`
}

export function botCard(
  bot: BotNode,
  hasSelectedBot: boolean,
  allowDrag: boolean,
  ownerLabel = 'você'
): string {
  const now = relativeNow()
  const str = panelStrings()
  const locale = activePanelLocale()
  const idleClean = isIdleCleanBot(bot)
  if (idleClean && !panelState.expandedIdleBots.has(bot.id)) {
    return botCompactCard(bot, hasSelectedBot, allowDrag, ownerLabel)
  }
  const bots = panelState.snapshot?.bots ?? [bot]
  const activity = cardActivityFor(bot, now, locale)
  const recentState = botRecentCollapseStateFor(bot, activity, now, locale, bots)
  const subcards = botParallelSubcards(bot)
  const renderedThreadKeys = new Set(
    subcards.map((worker) => workerDispatchKey(worker.dispatchId)).filter(Boolean)
  )
  const workerLines = botActiveWorkerLinesHtml(
    bot,
    activity,
    !recentState.collapseInactiveChat && recentNonHomeChatHtml(bot, now) !== '',
    locale,
    renderedThreadKeys
  )
  const isSelected = panelState.selectedBotId === bot.id
  const dimmed = hasSelectedBot && !isSelected ? 'dimmed' : ''
  const delegation = botActiveDelegationFor(bot, panelState.snapshot, now, locale)
  const attentionKinds = botAttentionKinds(bot)
  const visual = effectiveCardVisual(botVisualStateFor(bot, attentionKinds, now), activity, delegation)
  const cardTone = visual.tone
  const homeSession = botHomeSession(bot)
  const session = homeSession
  const nameButton = botHomeNameButton(bot, session)
  const collapseButton = idleClean
    ? `<button type="button" class="mini-btn bot-collapse" data-toggle-idle-bot="${esc(bot.id)}" data-dom-key="bot-idle-toggle-expanded:${esc(bot.id)}" aria-expanded="true" title="Recolher para linha compacta">Recolher ▴</button>`
    : ''
  const badges = [
    attentionKinds.has('permission')
      ? '<span class="pill st-error" title="Worker aguardando permissão no Terminal">🔐 Permissão</span>'
      : '',
    attentionKinds.has('credit')
      ? '<span class="pill st-error" title="Worker parou por falta de crédito/cota">💳 Sem crédito</span>'
      : '',
    attentionKinds.has('error')
      ? '<span class="pill st-error" title="Worker com erro/falha">⚠ Erro</span>'
      : '',
    bot.paused === true ? '<span class="pill st-idle" title="Bot pausado no Orca">⏸ Pausado</span>' : ''
  ]
    .filter(Boolean)
    .join('')
  const sessionSubcards = subcards.filter((worker) => isHomeSession(worker))
  const workerSubcards = subcards.filter((worker) => !isHomeSession(worker))
  const hierarchy = buildChatHierarchy({
    botId: bot.id,
    sessions: sessionSubcards,
    workers: workerSubcards,
    recent: bot.recentNonHomeChat
  })
  const recentInTree = Boolean(
    hierarchy.recentDisplayed &&
      (!recentState.collapseInactiveChat || (hierarchy.recentGroup?.children.length ?? 0) > 0)
  )
  const chatKindForWorker = (worker: WorkerExecution): 'handoff' | 'chat' => {
    const title = worker.title ?? worker.fullTitle ?? ''
    return chatParentOriginKind(resolveChatOrigin({ title }, bots, locale), title)
  }
  const recentChatKind = bot.recentNonHomeChat
    ? chatParentOriginKind(
        resolveChatOrigin(bot.recentNonHomeChat, bots, locale),
        bot.recentNonHomeChat.title
      )
    : 'chat'
  const chatChildrenHtml = (group: ChatParentGroup, kind: 'handoff' | 'chat'): string => {
    if (group.children.length === 0) return ''
    const lastIndex = group.children.length - 1
    const childHtml = group.children
      .map((worker, index) => {
        const tone = workerTreeTone(worker)
        const lastClass = index === lastIndex ? ' is-last' : ''
        return `<div class="bot-chat-child${lastClass}" data-chat-child="${esc(worker.dispatchId)}" data-dom-key="chat-child:${esc(worker.dispatchId)}" data-tree-tone="${tone}">${workerThread(worker, now, bot, true)}<span class="bot-chat-dot" data-tree-dot="${tone}" data-dom-key="chat-dot:${esc(worker.dispatchId)}" aria-hidden="true"></span></div>`
      })
      .join('')
    return `<div class="bot-chat-children" data-chat-children="${esc(group.parent.key)}" data-chat-kind="${kind}">${childHtml}</div>`
  }
  const sessionNodes = hierarchy.groups
    .filter((group) => group.parent.source === 'session' && group.parent.session)
    .map((group) => {
      const session = group.parent.session!
      const kind = chatKindForWorker(session)
      const childrenHtml = chatChildrenHtml(group, kind)
      return `<div class="bot-chat-node" data-chat-node="${esc(group.parent.key)}" data-chat-kind="${kind}" data-chat-source="session">${workerThread(session, now, bot, false, group.children.length > 0, childrenHtml)}</div>`
    })
    .join('')
  const recentNode = recentInTree
    ? `<div class="bot-chat-node" data-chat-node="recent:${esc(bot.id)}" data-chat-kind="${recentChatKind}" data-chat-source="recent"><div class="bot-recent-chat-slot" data-recent-chat-slot="${esc(bot.id)}">${recentNonHomeChatHtml(bot, now, bots)}</div>${chatChildrenHtml(hierarchy.recentGroup ?? { parent: { key: `recent:${bot.id}`, source: 'recent', ids: [] }, children: [] }, recentChatKind)}</div>`
    : ''
  const orphanNodes = hierarchy.orphanWorkers
    .map((worker) => workerThread(worker, now, bot, false))
    .join('')
  const treeHtml = `${sessionNodes}${recentNode}${orphanNodes}`
  const threads = treeHtml ? `<div class="threads" data-bot-chat-tree="${esc(bot.id)}">${treeHtml}</div>` : ''
  const recentStandalone = recentInTree ? '' : recentNonHomeChatSlotHtml(bot, now)
  const series = botChartSeries(bot)
  const scopeLabel = botScopeLabel(bot)
  const effectiveCap = botEffectiveContextCap(bot)
  const contextRing = buildContextRingModel(bot.chatRounds, effectiveCap)
  const contextTitle = botContextTitle(bot, effectiveCap)
  const lastAtMs = botLastActivityMs(bot)
  const workingNow = visual.isExecuting
  const recency = formatRoundRecency(lastAtMs, now, {
    activeNow: workingNow,
    inactiveHours: visual.isInactive ? undefined : Number.MAX_SAFE_INTEGER
  })
  const openCount = openItemsOf(bot).length
  const itemPill =
    openCount > 0
      ? `<span class="bot-meta-text bot-items pa-items-tag" title="${esc(`${openCount} ${openCount === 1 ? 'item aberto' : 'itens abertos'} de ${bot.name}`)}">${openCount} ${openCount === 1 ? 'item' : 'itens'}</span>`
      : ''
  const scopeFixedPill =
    activity.priorityTone !== 'idle' && activity.headerPills.length === 0
      ? botScopePill(subcards, bot.activeWorkers)
      : ''
  const homePromptLine = botHomePromptLine(bot, homeSession, recency.stale)
  const homeCollapse = deriveBotCardHomeCollapse({
    bot,
    activity,
    contextRing,
    locale
  })
  const delegationPill = botDelegationPillSlotHtml(bot, delegation)
  const delegationDropdown = botDelegationDropdownSlotHtml(bot, delegation)
  const providerBadge = botProviderBadgeHtml(bot)
  const effortPill = botEffortPill(bot)
  const hostBadge = botHostBadgeHtml(bot)
  const chartExpanded = panelState.expandedBotCharts.has(bot.id)
  const cacheHit = series
    ? cacheHitRate(bot.chatTokens, {
        roundCount: series.total,
        telemetryAvailable: bot.chatTelemetryAvailable,
        afterContextBoundary: series.contextBoundary === true
      })
    : null
  const chartTelemetryHtml = series
    ? `${cacheHitPillHtml(cacheHit, bot.chatTokens, `Cache hit da sessão ${scopeLabel}`)}${botTokensPill(bot, scopeLabel)}`
    : ''
  const chartHtml =
    series && chartExpanded
      ? botChartHtml(bot, series, effectiveCap, recency.stale, {
          telemetryHtml: chartTelemetryHtml,
          roundDetail: botRoundDetailContext(bot)
        })
      : ''
  const scope = botScopeSummary(bot)
  const chartToggle = series
    ? `<button type="button" class="bot-chart-toggle tf-btn ghost pa-chart-toggle${chartExpanded ? ' active' : ''}" data-bot-chart-toggle="${esc(bot.id)}" aria-expanded="${chartExpanded ? 'true' : 'false'}" title="${chartExpanded ? 'Recolher gráfico de rodadas do chat' : 'Expandir gráfico de rodadas do chat'}">${chartExpanded ? '▾ Ocultar gráfico' : '▸ Gráfico'}</button>`
    : ''
  const scopeHtml = botScopeSpanHtml(scope)
  const missBadge =
    bot.chatRounds && !homeCollapse.suppressHeaderCacheMiss ? botMissBadge(bot.chatRounds) : ''
  const contextColHtml = homeCollapse.shouldCollapseHome
    ? ''
    : botContextColHtml(bot, contextRing, contextTitle, locale)
  const homeBlockHtml = homeCollapse.shouldCollapseHome
    ? ''
    : `<div class="pa-row-foot bot-row-foot" data-bot-row-foot="${esc(bot.id)}">${scopeHtml}${chartToggle}</div>
      <div class="bot-chart-slot" data-bot-chart-slot="${esc(bot.id)}">${chartHtml}</div>
      ${homePromptLine}`
  const homeCollapseSlot = botHomeCollapseSlotHtml(
    bot,
    activity,
    now,
    locale,
    homeCollapse,
    homePromptLine
  )
  const chatChecklistSlot = recentState.chatChecklistCollapsed
    ? ''
    : botChatTaskChecklistSlotHtml(bot, str)
  const homeChecklistSlot = recentState.homeChecklistCollapsed
    ? ''
    : botHomeTaskChecklistSlotHtml(bot, str)
  const recentCollapseSlot = botRecentCollapseSlotHtml(bot, activity, now, locale, bots, recentState)
  const emptyTelemetryTag =
    bot.chatRounds && Number.isFinite(bot.chatRounds.total) && bot.chatRounds.total > 0
      ? ''
      : botEmptyTelemetryTag(bot)
  const roleText = formatInlinePlain(bot.roleLabel || bot.fullRoleLabel || '')
  const roleTitle = formatInlinePlain(botSubtitleTitle(bot))
  const focusNameTitle = formatInlinePlain((bot.fullRoleLabel ?? '').trim() || bot.roleLabel || '')
  const headerTitle = panelState.focusMode ? roleTitle || focusNameTitle || roleText || bot.name : ''
  const descriptionHtml = panelState.focusMode
    ? ''
    : `<span class="bot-role bot-desc pa-role" title="${esc(roleTitle)}">${esc(roleText)}</span>`
  const activeAccent = workingNow || isSelected
  const tone = activity.priorityTone
  const needsAvatarClass = bot.needsYouCount > 0 ? ' bot-avatar-needs' : ''
  const needsBadge = botNeedsYouBadgeHtml(bot)
  return `
    <div class="bot-card pa-row bot-row-precision bot-state-${cardTone}${activeAccent ? ' active-accent' : ''} ${bot.needsYouCount > 0 ? 'needs' : ''} ${isSelected ? 'selected' : ''} ${dimmed} ${recency.stale ? 'bot-inactive' : ''}${idleClean ? ' bot-card-idle-expanded' : ''} bot-activity-${tone}" data-dom-key="bot:${esc(bot.id)}" data-bot-card="${esc(bot.id)}" data-bot-id="${esc(bot.id)}" data-activity-tone="${tone}" data-idle-expanded="${idleClean ? '1' : '0'}" data-bot-visual-state="${esc(visual.key)}">
      <div class="bot-head pa-row-main">
        <div class="pa-id">
          <span class="bot-avatar-hit bot-activity-${tone}${needsAvatarClass}" data-select-bot="${esc(bot.id)}" title="Clique para filtrar por este bot" data-activity-tone="${tone}">
            ${avatarHtml(bot.avatar, bot.accentHex, bot.name, 'sm')}
            ${botStatusDotHtml(visual, true, tone)}
            ${botNeedsYouSeloHtml(bot)}
          </span>
          <div class="bot-head-text pa-name-wrap"${headerTitle ? ` title="${esc(headerTitle)}"` : ''}>
            <div class="bot-name-line pa-name-line">
              ${nameButton}
              ${badges}
              ${isSelected ? '<span class="pill selected-pill" title="Filtro ativo neste bot">filtro ativo</span>' : ''}
              ${itemPill}
              ${needsBadge}
              ${delegationPill}
              <span class="bot-activity-head" data-bot-activity-head="${esc(bot.id)}">${botCardActivityHeadInnerHtml(bot, activity, now)}</span>
              ${hostBadge}
              ${scopeFixedPill}
            </div>
            <div class="bot-chips bot-meta-row">
              ${providerBadge}${effortPill}<div class="bot-miss-slot" data-bot-miss-slot="${esc(bot.id)}">${missBadge}</div><div class="bot-state-slot" data-bot-state-slot="${esc(bot.id)}">${emptyTelemetryTag}</div>${descriptionHtml}
            </div>
          </div>
        </div>
        ${contextColHtml}
        <div class="bot-actions pa-actions">
          ${collapseButton}
          ${allowDrag ? `<span class="bot-drag-handle" data-select-bot="${esc(bot.id)}" title="Clique para filtrar por este bot · arraste para reordenar" aria-hidden="true">⋮⋮</span>` : ''}
        </div>
      </div>
      ${delegationDropdown}
      ${homeCollapseSlot}
      ${homeBlockHtml}
      ${threads}
      ${recentStandalone}
      ${workerLines.linked}
      ${workerLines.unlinked}
      ${chatChecklistSlot}
      ${homeChecklistSlot}
      ${recentCollapseSlot}
    </div>`
}

export function botCardHeaderPillsHtml(activity: BotCardActivity): string {
  if (activity.priorityTone === 'idle' || activity.headerPills.length === 0) return ''
  return activity.headerPills
    .map((pill) => {
      const pulse = pill.tone === 'worker' ? ' bot-activity-pill-pulse' : ''
      return `<span class="pill bot-activity-pill bot-activity-pill-${pill.tone}${pulse}" data-bot-activity-pill="${pill.kind}" data-activity-pill-tone="${pill.tone}" title="${esc(pill.text)}">${esc(pill.text)}</span>`
    })
    .join('')
}

export function botCardActivityHeadInnerHtml(
  bot: BotNode,
  activity: BotCardActivity,
  now: number
): string {
  const attentionKinds = botAttentionKinds(bot)
  const visual = botVisualStateFor(bot, attentionKinds, now)
  const lastAtMs = botLastActivityMs(bot)
  const workingNow = visual.isExecuting
  const recency = formatRoundRecency(lastAtMs, now, {
    activeNow: workingNow,
    inactiveHours: visual.isInactive ? undefined : Number.MAX_SAFE_INTEGER
  })
  const recencyTitle = botRecencyTitle(recency, botScopeLabel(bot))
  const homeSession = botHomeSession(bot)
  const homeExecuting = Boolean(
    homeSession && homeSession.state === 'working' && !homeSession.permissionBlocked
  )
  const homeLivePill =
    activity.homeActive && homeExecuting && homeSession ? botHomeLivePill(homeSession, now) : ''
  const idleHeaderText = activity.idleHeaderText
  const headerPillsHtml = botCardHeaderPillsHtml(activity)
  const recencyPill = idleHeaderText
    ? `<span class="bot-meta-text bot-recency bot-recency-idle" data-bot-activity-idle="${esc(bot.id)}" title="${esc(idleHeaderText)}">${esc(idleHeaderText)}</span>`
    : homeLivePill ||
      (activity.headerPills.length > 0
        ? ''
        : `<span class="bot-meta-text bot-recency bot-recency-${recency.tone}" data-bot-recency-at="${lastAtMs ?? ''}" data-bot-recency-active="${workingNow ? '1' : '0'}" title="${esc(recencyTitle)}">${esc(recency.label)}</span>`)
  return `${headerPillsHtml}${recencyPill}`
}

export function botWorkerDescriptionTitle(
  execution: WorkerExecution | undefined,
  summary: BotCardActiveWorkerSummary
): string {
  const raw =
    execution?.fullTitle ||
    execution?.title ||
    execution?.usage?.taskTitle ||
    summary.description ||
    summary.dispatchId
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return cleaned || summary.description
}

export function botWorkerSubLineHtml(
  bot: BotNode,
  summary: BotCardActiveWorkerSummary,
  locale: PanelLocale
): string {
  const str = getPanelStrings(locale)
  const description = summary.description || summary.dispatchId
  const execution = bot.activeWorkers.find(
    (worker) =>
      worker.dispatchId.trim().toLowerCase() === summary.dispatchId.trim().toLowerCase()
  )
  const descriptionTitle = botWorkerDescriptionTitle(execution, summary)
  const pctHtml =
    summary.contextPct !== null
      ? `<span class="bot-worker-sub-pct" title="${esc(`${summary.contextPct}%`)}">${summary.contextPct}%</span>`
      : ''
  const workspaceTarget = execution ? workerWorkspaceTarget(execution) : undefined
  const workspaceId =
    workspaceTarget?.workspaceId ?? (execution ? '' : summary.workspaceId ?? '')
  const branch = workspaceTarget?.branch ?? execution?.worktreeBranch ?? ''
  const identityKey = workspaceTarget?.identityKey ?? execution?.worktreeIdentityKey ?? ''
  const hostId = workspaceTarget?.hostId ?? execution?.hostId ?? ''
  const agentSessionId = (workspaceTarget?.agentSessionId ?? execution?.agentSessionId ?? '').trim()
  const workspaceAttrs = workspaceId
    ? [
        `data-open-worker-workspace="${esc(workspaceId)}"`,
        branch ? `data-workspace-branch="${esc(branch)}"` : '',
        identityKey ? `data-workspace-identity="${esc(identityKey)}"` : '',
        hostId ? `data-workspace-host="${esc(hostId)}"` : '',
        agentSessionId ? `data-agent-session-id="${esc(agentSessionId)}"` : '',
        `data-open-dispatch="${esc(summary.dispatchId)}"`,
        'data-open-exec-state="active"'
      ]
        .filter(Boolean)
        .join(' ')
    : ''
  const openTitle = `Abrir workspace do worker: ${description}`
  const workspaceOpenHtml = workspaceAttrs
    ? `<button type="button" class="bot-worker-sub-open" ${workspaceAttrs} title="${esc(openTitle)}" aria-label="${esc(openTitle)}">↗</button>`
    : ''
  const workerTag = friendlyWorkerTag(
    { dispatchId: summary.dispatchId, kind: 'worker' },
    currentWorkerOrdinalIndex(),
    str.botCardWorkerTag
  )
  return `<div class="bot-worker-sub-line" data-dom-key="worker-sub:${esc(summary.id || summary.dispatchId)}" data-worker-dispatch="${esc(summary.id)}">
      <span class="bot-worker-sub-tag">${esc(workerTag)}</span>
      <span class="bot-worker-sub-desc" title="${esc(descriptionTitle)}">${esc(description)}</span>
      ${pctHtml}
      ${workspaceOpenHtml}
      <span class="bot-worker-sub-status" title="${esc(summary.statusLabel)}">${esc(summary.statusLabel)}</span>
    </div>`
}

export function botWorkerLinesBlockHtml(
  bot: BotNode,
  workers: readonly BotCardActiveWorkerSummary[],
  kind: 'linked' | 'unlinked',
  locale: PanelLocale
): string {
  if (workers.length === 0) return ''
  const lines = workers.map((worker) => botWorkerSubLineHtml(bot, worker, locale)).join('')
  return `<div class="bot-worker-lines bot-worker-lines-${kind}" data-dom-key="bot-worker-lines:${esc(bot.id)}:${kind}" data-bot-worker-lines="${kind}">${lines}</div>`
}

export function botActiveWorkerLinesHtml(
  bot: BotNode,
  activity: BotCardActivity,
  chatRowDisplayed: boolean,
  locale: PanelLocale,
  renderedThreadKeys: ReadonlySet<string> = new Set()
): { linked: string; unlinked: string } {
  const available = activity.activeWorkers.filter((worker) => {
    const dispatchKey = workerDispatchKey(worker.dispatchId)
    const idKey = workerDispatchKey(worker.id)
    return (
      !(dispatchKey && renderedThreadKeys.has(dispatchKey)) &&
      !(idKey && renderedThreadKeys.has(idKey))
    )
  })
  if (available.length === 0) return { linked: '', unlinked: '' }
  const linkedWorkers = available.filter(
    (worker) => chatRowDisplayed && worker.linkedToDisplayedChat
  )
  const unlinkedWorkers = available.filter(
    (worker) => !(chatRowDisplayed && worker.linkedToDisplayedChat)
  )
  return {
    linked: botWorkerLinesBlockHtml(bot, linkedWorkers, 'linked', locale),
    unlinked: botWorkerLinesBlockHtml(bot, unlinkedWorkers, 'unlinked', locale)
  }
}

export interface LegendState {
  color: string
  label: string
  quick: Exclude<QuickFilter, 'all'>
  title: string
}

export interface LegendChip {
  color: string
  label: string
  title: string
  quick?: Exclude<QuickFilter, 'all'>
  filter?: 'antigravity' | 'opencode'
  host?: 'local' | 'ssh'
  icon?: 'antigravity' | 'opencode'
}

export function legend(snap: TelemetrySnapshot): string {
  const states: LegendState[] = [
    {
      color: 'var(--tf-needs)',
      label: 'Needs you',
      quick: 'needs',
      title: `Itens que dependem de ${ownerDisplayName(snap)}`
    },
    {
      color: 'var(--tf-error)',
      label: 'Bloqueio / Erro',
      quick: 'error',
      title: 'Itens bloqueados ou bots com erro/permissão/sem crédito'
    },
    {
      color: 'var(--tf-work)',
      label: 'Executando agora',
      quick: 'working',
      title: 'Itens em execução (workers ativos)'
    },
    {
      color: 'var(--tf-review)',
      label: 'Revisão',
      quick: 'reviewing',
      title: 'Itens ou bots em revisão'
    },
    {
      color: 'var(--tf-wait)',
      label: 'Aguardando externo (PR/CI)',
      quick: 'waiting',
      title: 'Itens aguardando PR/CI ou liberação externa'
    }
  ]
  const engines: LegendChip[] = [
    {
      color: 'var(--tf-engine-ag)',
      label: 'Antigravity',
      icon: 'antigravity',
      title: 'Filtrar pelos bots/workers do motor Antigravity',
      filter: 'antigravity'
    },
    {
      color: 'var(--tf-engine-oc)',
      label: 'OpenCode Go',
      icon: 'opencode',
      title: 'Filtrar pelos bots/workers do motor OpenCode Go',
      filter: 'opencode'
    }
  ]
  const hosts: LegendChip[] = [
    {
      color: 'var(--tf-host-remote)',
      label: '🖥 Local',
      title: 'Runtime local (onde o Orca Desktop roda)',
      host: 'local'
    },
    {
      color: 'var(--tf-host-nb)',
      label: '🌐 SSH',
      title: 'Host remoto pareado via SSH',
      host: 'ssh'
    }
  ]
  const stateItem = (entry: LegendState): string =>
    `<button type="button" class="leg-item ${panelState.quickFilter === entry.quick ? 'active' : ''}" data-quick="${entry.quick}" title="${esc(`${entry.title} · clique para filtrar`)}"><span class="dot" style="background:${entry.color}"></span>${esc(entry.label)}</button>`
  const chip = (entry: LegendChip): string => {
    const active = entry.filter
      ? panelState.engineFilter === entry.filter
      : entry.host
        ? isHostChipActive(entry.host)
        : panelState.quickFilter === entry.quick
    const attr = entry.filter
      ? `data-filter="${entry.filter}"`
      : entry.host
        ? `data-host-filter="${entry.host}"`
        : `data-quick="${entry.quick}"`
    return `<button type="button" class="leg-chip ${active ? 'active' : ''}" style="--chip:${entry.color}" ${attr} title="${esc(`${entry.title} · clique para filtrar`)}">${entry.icon ? engineIconTag(entry.icon) : ''}${esc(entry.label)}</button>`
  }
  return `<div class="legend" data-dom-key="legend">
    <div class="leg-group">${states.map(stateItem).join('')}</div>
    <div class="leg-group leg-engines">${engines.map(chip).join('')}</div>
    <div class="leg-group leg-hosts">${hosts.map(chip).join('')}</div>
  </div>`
}

export function legendPopoverHtml(snap: TelemetrySnapshot): string {
  return `<div class="legend-popover" id="tac-legend-popover" data-legend-popover="1" role="region" aria-label="Legenda e filtros rápidos">${legend(snap)}</div>`
}

export function orderedBotsForDisplay(snap: TelemetrySnapshot): BotNode[] {
  const frozen =
    panelState.botOrderMode === 'activity' && panelState.botsGridHovered ? panelState.frozenBotOrderIds : null
  return resolveDisplayedBots(snap.bots, snap.items, panelState.customBotOrder, panelState.botOrderMode, frozen)
}

export function botHostFilterOptionIcon(option: HostFilterOption): string {
  if (option.value === HOST_FILTER_ALL) return ''
  return option.hostKind === 'local' ? '🖥' : '🌐'
}

export function botHostFilterOptionLabel(option: HostFilterOption, str: PanelStrings): string {
  if (option.value === HOST_FILTER_ALL) return str.allLabel
  if (option.hostKind === 'local') return HOST_FILTER_LOCAL_LABEL
  if (option.value === HOST_FILTER_SSH) return HOST_FILTER_FALLBACK_LABEL
  return option.label
}

export function botHostFilterOptionTitle(option: HostFilterOption, str: PanelStrings): string {
  if (option.value === HOST_FILTER_ALL) return str.hostFilterAllTitle
  if (option.hostKind === 'local') return str.hostFilterLocalTitle
  if (option.value === HOST_FILTER_SSH) return str.hostFilterSshTitle
  return str.hostFilterEnvTitle(option.label)
}

export function hostFilterButtonsHtml(hostOptions: HostFilterOptions, str: PanelStrings): string {
  return hostOptions.options
    .map((option) => {
      const active = panelState.hostFilter === option.value
      const icon = botHostFilterOptionIcon(option)
      const label = botHostFilterOptionLabel(option, str)
      const title = botHostFilterOptionTitle(option, str)
      const iconHtml = icon
        ? `<span class="bots-host-icon" aria-hidden="true">${icon}</span> `
        : ''
      return `<button type="button" class="bots-host-btn${active ? ' active' : ''}" data-host-filter="${esc(option.value)}" aria-pressed="${active ? 'true' : 'false'}" title="${esc(title)}" aria-label="${esc(title)}">${iconHtml}<span class="bots-host-btn-label">${esc(label)}</span> <span class="bots-host-btn-count">(${option.count})</span></button>`
    })
    .join('')
}

export function hostFilterGroupHtml(hostOptions: HostFilterOptions, str: PanelStrings): string {
  return `<div class="bots-host-filter" role="group" aria-label="${esc(str.hostFilterGroupLabel)}" data-host-filter-group="1">${hostFilterButtonsHtml(hostOptions, str)}</div>`
}

export interface BotsFilterContext {
  visible: BotNode[]
  hostOptions: HostFilterOptions
}

export function botsFilterContext(snap: TelemetrySnapshot): BotsFilterContext {
  const orderedBots = orderedBotsForDisplay(snap)
  const scopedBots = filterBotsByState(botsInScope(orderedBots), snap.items, panelState.botStateFilter)
  return {
    visible: filterBotsByHost(scopedBots, panelState.hostFilter),
    hostOptions: buildHostFilterOptions(orderedBots, scopedBots)
  }
}

export function visibleBotsForFilters(snap: TelemetrySnapshot): BotNode[] {
  return botsFilterContext(snap).visible
}

export function currentDisplayedBotIds(): string[] {
  const ids: string[] = []
  for (const card of panelState.root.querySelectorAll<HTMLElement>('.bots-grid .bot-card[data-bot-card]')) {
    const id = card.dataset.botCard
    if (id) ids.push(id)
  }
  return ids
}

export function botsSection(snap: TelemetrySnapshot): string {
  const str = panelStrings(snap)
  const { visible, hostOptions } = botsFilterContext(snap)
  const visibleBotIds = new Set(visible.map((bot) => bot.id))
  const focusHiddenIds = panelState.focusMode
    ? new Set(visible.filter((bot) => isHiddenByFocusMode(bot)).map((bot) => bot.id))
    : new Set<string>()
  const displayedBots = visible.filter((bot) => !focusHiddenIds.has(bot.id))
  const hiddenByFocusCount = focusHiddenIds.size
  const openItemsCount = snap.items.filter(
    (item) => item.status !== 'done' && visibleBotIds.has(item.ownerBotId)
  ).length
  const resetOrderVisible = shouldShowResetBotOrder(panelState.botOrderMode, snap.bots, panelState.customBotOrder)
  const selectedBot = panelState.selectedBotId ? snap.bots.find((bot) => bot.id === panelState.selectedBotId) : undefined
  const selectedHidden = Boolean(selectedBot && !visible.some((bot) => bot.id === selectedBot.id))
  const hasActiveBotSelection = Boolean(selectedBot)
  const hasActiveFilters =
    panelState.engineFilter !== 'all' ||
    panelState.quickFilter !== 'all' ||
    panelState.botStateFilter !== 'all' ||
    panelState.hostFilter !== HOST_FILTER_ALL ||
    panelState.selectedBotId !== null

  const orderModeControl = `<div class="bot-order-mode pa-sec-controls" role="group" aria-label="Ordenação dos bots">
      <button type="button" class="bot-order-mode-btn${panelState.botOrderMode === 'activity' ? ' active' : ''}" data-bot-order-mode="activity" aria-pressed="${panelState.botOrderMode === 'activity' ? 'true' : 'false'}" title="Ordenar por atividade: executando, aguardando você, recém-ativos e ociosos">⚡ Atividade</button>
      <button type="button" class="bot-order-mode-btn${panelState.botOrderMode === 'manual' ? ' active' : ''}" data-bot-order-mode="manual" aria-pressed="${panelState.botOrderMode === 'manual' ? 'true' : 'false'}" title="Ordenação manual: arraste pelo grip ⋮⋮ para reordenar">⋮⋮ Manual</button>
    </div>`
  const hostFilterControl = hostFilterGroupHtml(hostOptions, str)

  const focusToggle = `<button type="button" class="fbtn focus-toggle${panelState.focusMode ? ' active' : ''}" data-toggle-focus-mode="1" data-dom-key="focus-toggle" aria-pressed="${panelState.focusMode ? 'true' : 'false'}" title="Modo Foco: oculta bots ociosos/inativos sem atividade recente">Modo Foco</button>`

  const focusHiddenLabel = `${hiddenByFocusCount} ${hiddenByFocusCount === 1 ? 'oculto' : 'ocultos'}`
  const focusHiddenTitle = panelState.focusMode
    ? `${focusHiddenLabel} pelo Modo Foco · clique para mostrar`
    : `${focusHiddenLabel} · Modo Foco desligado · clique para ativar`
  const focusHiddenCounter = `<button type="button" class="fbtn subtle focus-hidden pa-hidden-count${panelState.focusMode ? '' : ' is-zero'}" data-toggle-focus-mode="1" data-dom-key="focus-hidden-count" title="${esc(focusHiddenTitle)}">${focusHiddenLabel}</button>`

  const resetOrderButton = resetOrderVisible
    ? `<button class="fbtn subtle" data-reset-bot-order="1" title="Voltar para a ordem padrão dos bots">↺ Resetar</button>`
    : ''

  const selectionWarning =
    selectedBot && selectedHidden
      ? `<div class="bots-selection-bar warn" data-dom-key="bots-selection-warning">
          <span>⚠ O bot selecionado (<strong>${esc(selectedBot.name)}</strong>) está oculto pelo filtro “${esc(botFilterLabel(panelState.botStateFilter))}”.</span>
          <div class="bots-selection-actions">
            <button class="mini-btn" data-clear-bot="1">Limpar seleção</button>
            ${panelState.botStateFilter !== 'all' ? '<button class="mini-btn" data-bot-filter="all">Mostrar todos os bots</button>' : ''}
          </div>
        </div>`
      : ''

  const focusEmptyState = `<div class="empty-hint bots-empty focus-empty">
    <span>${hiddenByFocusCount} ${hiddenByFocusCount === 1 ? 'bot ocioso oculto' : 'bots ociosos ocultos'} pelo Modo Foco.</span>
    <button class="mini-btn" data-toggle-focus-mode="1">Mostrar todos os bots</button>
    ${hasActiveFilters ? '<button class="mini-btn" data-filter="all">Limpar filtros</button>' : ''}
  </div>`

  const emptyState = `<div class="empty-hint bots-empty">
    <span>Nenhum bot corresponde ao filtro atual.</span>
    ${panelState.botStateFilter !== 'all' ? '<button class="mini-btn" data-bot-filter="all">Mostrar todos os bots</button>' : ''}
    ${hasActiveFilters ? '<button class="mini-btn" data-filter="all">Limpar filtros</button>' : ''}
  </div>`

  const previousActivities = panelState.activeCardActivitiesByBotId
  panelState.activeCardActivitiesByBotId = cardActivitiesByBotIdFor(snap)
  let cards = ''
  try {
    cards = displayedBots
      .map((bot) =>
        botCard(bot, hasActiveBotSelection, panelState.botOrderMode === 'manual', ownerDisplayName(snap))
      )
      .join('')
  } finally {
    panelState.activeCardActivitiesByBotId = previousActivities
  }
  return `
    <div class="panel-box" data-dom-key="bots-section">
      <div class="section-head bots-head pa-sec-head">
        <div class="bots-head-row pa-sec-head-main">
          <div class="bots-title-row pa-sec-title">
            <div class="section-title pa-sec-title-text">Bots do time</div>
            <span class="sub bots-counter pa-sec-summary">${displayedBots.length} de ${snap.bots.length} visíveis · ${openItemsCount} itens abertos</span>
          </div>
          <div class="bots-toolbar pa-sec-actions">
            ${orderModeControl}
            <span class="bots-toolbar-divider" aria-hidden="true"></span>
            ${hostFilterControl}
            ${focusToggle}
            ${focusHiddenCounter}
            ${resetOrderButton}
          </div>
        </div>
      </div>
      ${selectionWarning}
      <div class="bots-grid bots-grid-mode-${panelState.botOrderMode} pa-bot-list" data-dom-key="bots-grid" data-bot-order-current="${panelState.botOrderMode}">${cards || (panelState.focusMode && hiddenByFocusCount > 0 ? focusEmptyState : emptyState)}</div>
    </div>`
}
