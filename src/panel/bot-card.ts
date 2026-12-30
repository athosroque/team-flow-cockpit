import { deriveBotCardHomeCollapse, isRunningExecution, type BotCardActivity, type BotCardPriorityTone } from '../data/bot-card-activity'
import { buildChatHierarchy, chatParentMetaForWorker, countUniqueActiveItemsForBot, partitionChatParentChildren, type ChatParentGroup } from '../data/chat-parent'
import { resolveChatOrigin } from '../data/chat-origin'
import { HOST_FILTER_ALL, HOST_FILTER_FALLBACK_LABEL, HOST_FILTER_LOCAL_LABEL, HOST_FILTER_SSH, buildHostFilterOptions, filterBotsByHost, filterBotsByState, isBotWorking, resolveDisplayedBots, shouldShowResetBotOrder, type BotVisualState, type HostFilterOption, type HostFilterOptions } from '../data/bot-view'
import { formatInlinePlain } from '../data/drawer-text'
import {
  formatFocusRestDrawerSummary,
  formatFocusSectionSummary,
  isHiddenByFocusMode as isHiddenByFocusModeWithContext,
  partitionBotsForFocusMode,
  resolveFocusPendingSummary,
  type FocusBotBucket
} from '../data/focus-mode'
import { translateUiTextToEnglish, type PanelStrings } from '../data/i18n'
import { friendlyWorkerLabel } from '../data/subcard-view'
import { buildContextRingModel, cacheHitRate } from '../data/usage-rounds'
import { formatBrasiliaDateTime, formatBrasiliaShortDateTime, formatRoundRecency } from '../data/view-helpers'
import { type BotNode, type TelemetrySnapshot, type WorkerExecution } from '../types'
import { botActiveDelegationFor, botContextColHtml, botContextTitle, botDelegationDropdownSlotHtml, botDelegationPillSlotHtml, botEffectiveContextCap, botEmptyTelemetryTag, botHomeCollapseSlotHtml, botHomeIsClean, botHomePromptLine, botHomeSession, botLastActivityMs, botMissBadge, botParallelSubcards, botProviderBadgeHtml, botRecencyTitle, botRecentCollapseSlotHtml, botRecentCollapseStateFor, botScopeSpanHtml, botScopeSummary, botTokensPill, botVisualStateFor, cardActivitiesByBotIdFor, cardActivityFor, chatGroupCollapseOptions, nonHomeChatBarHtml, recentNonHomeChatHtml, recentNonHomeChatSlotHtml } from './bot-card-activity'
import { botActiveWorkerLinesHtml, botCardHeaderPillsHtml, botHomeTaskChecklistSlotHtml, effectiveCardVisual, homeLivePillHtml, workerDispatchKey } from './bot-card-workers'
import { chatParentOriginKind } from './chat-parent'
import { botChartHtml, botChartSeries, botRoundDetailContext, botScopeLabel, cacheHitPillHtml } from './charts'
import { activePanelLocale, avatarHtml, botAttentionKinds, botEffortPill, botFilterLabel, botHostBadgeHtml, botsInScope, currentWorkerOrdinalIndex, esc, itemOpenKey, needsYouGlyphHtml, needsYouItemForBot, openItemsOf, ownerDisplayName, panelStrings, realBotModelText, relativeNow } from './shared'
import { panelState } from './state'
import { relativeAgo } from './time-format'
import { isHomeSession, isOwnHomeSession, workerThread, workerTreeTone } from './worker-thread'

export { botActiveWorkerLinesHtml, botHomeTaskChecklistSlotHtml, effectiveCardVisual, workerDispatchKey }
export { botCardHeaderPillsHtml, botChatTaskChecklistSlotHtml, botRecentChatHasWorkerChildren, botWorkerDescriptionTitle, botWorkerLinesBlockHtml, botWorkerSubLineHtml } from './bot-card-workers'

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
  return homeLivePillHtml(homeSession, now)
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

/** Compatibilidade: `true` somente para bot em repouso pelo critério objetivo do Modo Foco. */
export function isHiddenByFocusMode(bot: BotNode): boolean {
  return isHiddenByFocusModeWithContext(bot, {
    snapshot: panelState.snapshot,
    items: panelState.snapshot?.items ?? [],
    selectedBotId: panelState.selectedBotId,
    nowMs: relativeNow(),
    locale: activePanelLocale()
  })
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
  const homeCollapse = deriveBotCardHomeCollapse({
    bot,
    activity,
    contextRing: buildContextRingModel(bot.chatRounds, botEffectiveContextCap(bot)),
    locale
  })
  const homeCollapseSlot = botHomeCollapseSlotHtml(bot, activity, now, locale, homeCollapse)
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
      ${homeCollapseSlot}
      ${recentNonHomeChatSlotHtml(bot, now)}
      ${workerLines.linked}
      ${workerLines.unlinked}
      ${homeChecklistSlot}
      ${recentCollapseSlot}
    </div>`
}

/** Linha compacta de 1 linha para bot em pendência no Modo Foco (sem Home ociosa/modelo repetidos). */
export function botFocusPendingCompactCard(
  bot: BotNode,
  hasSelectedBot: boolean,
  allowDrag: boolean,
  _ownerLabel = 'você'
): string {
  const isSelected = panelState.selectedBotId === bot.id
  const dimmed = hasSelectedBot && !isSelected ? ' dimmed' : ''
  const now = relativeNow()
  const str = panelStrings()
  const locale = activePanelLocale()
  const activity = cardActivityFor(bot, now, locale)
  const attentionKinds = botAttentionKinds(bot)
  const delegation = botActiveDelegationFor(bot, panelState.snapshot, now, locale)
  const visual = effectiveCardVisual(
    botVisualStateFor(bot, attentionKinds, now),
    activity,
    delegation
  )
  const cardTone = visual.tone
  const tone = activity.priorityTone
  const session = botHomeSession(bot)
  const nameButton = botHomeNameButton(bot, session)
  const openCount = countUniqueActiveItemsForBot(
    bot,
    panelState.snapshot?.items ?? [],
    panelState.snapshot
  )
  const itemLabel = str.focusItemCount(openCount)
  const itemPill =
    openCount > 0
      ? `<span class="bot-meta-text bot-items pa-items-tag" title="${esc(`${itemLabel} de ${bot.name}`)}">${esc(itemLabel)}</span>`
      : ''
  const summary = resolveFocusPendingSummary(bot, panelState.snapshot) || formatInlinePlain(bot.roleLabel || '')
  const summaryHtml = summary
    ? `<span class="bot-focus-pending-summary" title="${esc(summary)}">${esc(summary)}</span>`
    : '<span class="bot-focus-pending-summary" aria-hidden="true"></span>'
  const latestOpenItemAtMs = (panelState.snapshot?.items ?? [])
    .filter((item) => {
      if (item.ownerBotId !== bot.id) return false
      const status = String(item.status ?? '').trim().toLowerCase()
      return status !== 'done' && status !== 'cancelled' && status !== 'canceled'
    })
    .reduce(
      (latest, item) =>
        Math.max(latest, item.updatedAtMs ?? 0, item.createdAtMs ?? 0),
      0
    )
  const lastAtMs = botLastActivityMs(bot) ?? (latestOpenItemAtMs > 0 ? latestOpenItemAtMs : undefined)
  const rawTimeLabel = relativeAgo(lastAtMs, now)
  const timeLabel =
    locale === 'en' && rawTimeLabel ? translateUiTextToEnglish(rawTimeLabel) : rawTimeLabel
  const timeTitle = lastAtMs
    ? `Última atividade: ${formatBrasiliaDateTime(lastAtMs)}`
    : 'Sem atividade registrada'
  const needsAvatarClass = bot.needsYouCount > 0 ? ' bot-avatar-needs' : ''
  const dragHandle = allowDrag
    ? `<span class="bot-drag-handle" data-select-bot="${esc(bot.id)}" title="Clique para filtrar por este bot · arraste para reordenar" aria-hidden="true">⋮⋮</span>`
    : ''
  return `
    <div class="bot-card bot-card-compact bot-focus-pending-row pa-row pa-row-compact bot-row-precision bot-state-${cardTone}${bot.needsYouCount > 0 ? ' needs' : ''}${isSelected ? ' selected' : ''}${dimmed} bot-activity-${tone}" data-dom-key="bot:${esc(bot.id)}" data-bot-card="${esc(bot.id)}" data-bot-id="${esc(bot.id)}" data-focus-pending-row="${esc(bot.id)}" data-focus-density="compact" data-activity-tone="${tone}">
      <div class="bot-compact-row bot-focus-pending-line">
        <span class="bot-avatar-hit bot-activity-${tone}${needsAvatarClass}" data-select-bot="${esc(bot.id)}" title="Clique para filtrar por este bot" data-activity-tone="${tone}">
          ${avatarHtml(bot.avatar, bot.accentHex, bot.name, 'sm')}
          ${botStatusDotHtml(visual, false, tone)}
          ${botNeedsYouSeloHtml(bot)}
        </span>
        ${nameButton}
        ${botNeedsYouBadgeHtml(bot)}
        ${itemPill}
        ${summaryHtml}
        <span class="bot-meta-text bot-focus-pending-time" data-relative-at="${lastAtMs ?? ''}" title="${esc(timeTitle)}">${esc(timeLabel)}</span>
        <button type="button" class="bot-focus-pending-toggle" data-toggle-focus-pending="${esc(bot.id)}" data-dom-key="focus-pending-toggle:${esc(bot.id)}" aria-expanded="false" aria-label="${esc(`${str.focusPendingExpandTitle}: ${bot.name}`)}" title="${esc(str.focusPendingExpandTitle)}">▸</button>
        ${dragHandle}
      </div>
    </div>`
}

export function botCard(
  bot: BotNode,
  hasSelectedBot: boolean,
  allowDrag: boolean,
  ownerLabel = 'você',
  focusBucket: FocusBotBucket | null = null
): string {
  const now = relativeNow()
  const str = panelStrings()
  const locale = activePanelLocale()
  const idleClean = isIdleCleanBot(bot)
  const focusFullCard = focusBucket === 'running' || focusBucket === 'pending'
  if (idleClean && !focusFullCard && !panelState.expandedIdleBots.has(bot.id)) {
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
  const focusPendingCollapseButton =
    focusBucket === 'pending'
      ? `<button type="button" class="mini-btn bot-collapse bot-focus-pending-collapse" data-toggle-focus-pending="${esc(bot.id)}" data-dom-key="focus-pending-toggle:${esc(bot.id)}" aria-expanded="true" title="${esc(str.focusPendingCollapseTitle)}">${esc(str.focusPendingCollapseLabel)}</button>`
      : ''
  const idleCollapseButton = idleClean
    ? `<button type="button" class="mini-btn bot-collapse" data-toggle-idle-bot="${esc(bot.id)}" data-dom-key="bot-idle-toggle-expanded:${esc(bot.id)}" aria-expanded="true" title="Recolher para linha compacta">Recolher ▴</button>`
    : ''
  const collapseButton =
    focusBucket === 'pending' ? focusPendingCollapseButton : idleCollapseButton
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
    recent: bot.recentNonHomeChat,
    recents: bot.activeNonHomeChats
  })
  const ordinals = currentWorkerOrdinalIndex()
  const doneWavePreview = (worker: WorkerExecution): string => {
    const label = friendlyWorkerLabel(worker, ordinals)
    const meta = chatParentMetaForWorker(worker)
    const pct =
      typeof meta.contextPct === 'number' && Number.isFinite(meta.contextPct) && meta.contextPct >= 0
        ? `${Math.round(meta.contextPct)}%`
        : ''
    const raw = pct ? `${label} · ${pct}` : label
    return raw.length <= 48 ? raw : `${raw.slice(0, 47)}…`
  }
  const chatKindForWorker = (worker: WorkerExecution): 'handoff' | 'chat' => {
    const title = worker.title ?? worker.fullTitle ?? ''
    return chatParentOriginKind(resolveChatOrigin({ title }, bots, locale), title)
  }
  const chatChildrenHtml = (
    group: ChatParentGroup,
    kind: 'handoff' | 'chat',
    collapseOpts?: { collapseKey: string; collapsed: boolean }
  ): string => {
    if (group.children.length === 0) return ''
    if (collapseOpts?.collapsed) return ''
    const partition = partitionChatParentChildren(group.children, bot.activeWorkers)
    const renderChild = (
      worker: WorkerExecution,
      index: number,
      total: number,
      extraClass = ''
    ): string => {
      const tone = workerTreeTone(worker)
      const lastClass = index === total - 1 ? ' is-last' : ''
      return `<div class="bot-chat-child${lastClass}${extraClass}" data-chat-child="${esc(worker.dispatchId)}" data-dom-key="chat-child:${esc(worker.dispatchId)}" data-tree-tone="${tone}">${workerThread(worker, now, bot, true)}<span class="bot-chat-dot" data-tree-dot="${tone}" data-dom-key="chat-dot:${esc(worker.dispatchId)}" aria-hidden="true"></span></div>`
    }
    let childHtml = ''
    if (
      kind === 'handoff' &&
      collapseOpts &&
      partition.active.length > 0 &&
      partition.done.length > 0
    ) {
      const activeHtml = partition.active
        .map((worker, index) => renderChild(worker, index, partition.active.length + 1))
        .join('')
      const doneExpanded = panelState.expandedHandoffDone.has(collapseOpts.collapseKey)
      const doneRowKey = `chat-done-toggle:${esc(collapseOpts.collapseKey)}`
      if (!doneExpanded) {
        const firstDone = partition.done[0]
        const summary = str.chatParentDoneWavesSummary(
          partition.done.length,
          firstDone ? doneWavePreview(firstDone) : undefined
        )
        childHtml = `${activeHtml}<div class="bot-chat-child is-last bot-chat-done-row" data-dom-key="${doneRowKey}"><button type="button" class="bot-chat-done-toggle" data-toggle-handoff-done="${esc(collapseOpts.collapseKey)}" aria-expanded="false"><span class="bot-chat-done-label">▸ ${esc(summary)}</span><span class="bot-chat-done-action">${esc(str.chatParentDoneWavesShow)} ▾</span></button></div>`
      } else {
        const doneHtml = partition.done
          .map((worker, index) =>
            renderChild(worker, index, partition.done.length + 1, ' is-done-wave')
          )
          .join('')
        const toggle = `<div class="bot-chat-child is-last bot-chat-done-row" data-dom-key="${doneRowKey}"><button type="button" class="bot-chat-done-toggle is-expanded" data-toggle-handoff-done="${esc(collapseOpts.collapseKey)}" aria-expanded="true"><span class="bot-chat-done-label">▾ ${esc(str.chatParentDoneWavesHide(partition.done.length))}</span><span class="bot-chat-done-action">${esc(str.chatParentDoneWavesCollapse)}</span></button></div>`
        childHtml = `${activeHtml}${doneHtml}${toggle}`
      }
    } else {
      childHtml = group.children
        .map((worker, index) => renderChild(worker, index, group.children.length))
        .join('')
    }
    return `<div class="bot-chat-children" data-chat-children="${esc(group.parent.key)}" data-chat-kind="${kind}">${childHtml}</div>`
  }
  const sessionNodes = hierarchy.groups
    .filter((group) => group.parent.source === 'session' && group.parent.session)
    .map((group) => {
      const session = group.parent.session!
      const kind = chatKindForWorker(session)
      const collapseOpts = chatGroupCollapseOptions(bot, group, kind)
      const childrenHtml = chatChildrenHtml(group, kind, {
        collapseKey: collapseOpts.collapseKey,
        collapsed: collapseOpts.collapsed
      })
      const chatParentCollapse = {
        collapsible: collapseOpts.collapsible,
        collapsed: collapseOpts.collapsed,
        collapseKey: collapseOpts.collapseKey,
        activeWorkerCount: collapseOpts.activeWorkerCount,
        totalWorkerCount: collapseOpts.totalWorkerCount
      }
      return `<div class="bot-chat-node" data-chat-node="${esc(group.parent.key)}" data-chat-kind="${kind}" data-chat-source="session"${collapseOpts.collapsed ? ' data-chat-collapsed="1"' : ''}>${workerThread(session, now, bot, false, group.children.length > 0, childrenHtml, chatParentCollapse)}</div>`
    })
    .join('')
  let recentRendered = false
  const recentNodes = hierarchy.groups
    .filter((group) => group.parent.source === 'recent' && group.parent.recent)
    .map((group) => {
      const recent = group.parent.recent!
      const visible =
        group.children.length > 0 ||
        recent.isRunning === true ||
        !recentState.collapseInactiveChat
      if (!visible) return ''
      recentRendered = true
      const kind = chatParentOriginKind(resolveChatOrigin(recent, bots, locale), recent.title)
      const collapseOpts = chatGroupCollapseOptions(bot, group, kind)
      const chatKey = group.parent.ids[0] ?? ''
      const barHtml = nonHomeChatBarHtml(bot, recent, now, bots, collapseOpts)
      const childrenHtml = chatChildrenHtml(group, kind, {
        collapseKey: collapseOpts.collapseKey,
        collapsed: collapseOpts.collapsed
      })
      return `<div class="bot-chat-node" data-chat-node="${esc(group.parent.key)}" data-chat-kind="${kind}" data-chat-source="recent"${collapseOpts.collapsed ? ' data-chat-collapsed="1"' : ''}><div class="bot-recent-chat-slot" data-recent-chat-slot="${esc(bot.id)}"${chatKey ? ` data-recent-chat-key="${esc(chatKey)}"` : ''}>${barHtml}</div>${childrenHtml}</div>`
    })
    .join('')
  const orphanNodes = hierarchy.orphanWorkers
    .map((worker) => workerThread(worker, now, bot, false))
    .join('')
  const treeHtml = `${sessionNodes}${recentNodes}${orphanNodes}`
  const threads = treeHtml ? `<div class="threads" data-bot-chat-tree="${esc(bot.id)}">${treeHtml}</div>` : ''
  const recentStandalone = recentRendered ? '' : recentNonHomeChatSlotHtml(bot, now)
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
  const openCount = countUniqueActiveItemsForBot(
    bot,
    panelState.snapshot?.items ?? [],
    panelState.snapshot
  )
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
  const focusClass =
    focusBucket === 'running'
      ? ' bot-focus-running'
      : focusBucket === 'pending'
        ? ' bot-focus-pending-expanded'
        : ''
  const focusAttr = focusBucket ? ` data-focus-bucket="${focusBucket}"` : ''
  return `
    <div class="bot-card pa-row bot-row-precision bot-state-${cardTone}${activeAccent ? ' active-accent' : ''}${focusClass} ${bot.needsYouCount > 0 ? 'needs' : ''} ${isSelected ? 'selected' : ''} ${dimmed} ${recency.stale ? 'bot-inactive' : ''}${idleClean ? ' bot-card-idle-expanded' : ''} bot-activity-${tone}" data-dom-key="bot:${esc(bot.id)}" data-bot-card="${esc(bot.id)}" data-bot-id="${esc(bot.id)}"${focusAttr} data-activity-tone="${tone}" data-idle-expanded="${idleClean ? '1' : '0'}" data-bot-visual-state="${esc(visual.key)}">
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
      ${homeChecklistSlot}
      ${recentCollapseSlot}
    </div>`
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
    activity.homeActive && homeExecuting && homeSession ? homeLivePillHtml(homeSession, now) : ''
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

export function focusModeSwitchHtml(str: PanelStrings, active: boolean): string {
  const label = active ? str.focusToggleOn : str.focusToggleOff
  return `<button type="button" class="focus-switch${active ? ' is-on' : ''}" data-toggle-focus-mode="1" data-dom-key="focus-toggle" role="switch" aria-checked="${active ? 'true' : 'false'}" title="${esc(str.focusToggleTitle)}"><span class="focus-switch-track" aria-hidden="true"><span class="focus-switch-thumb"></span></span><span class="focus-switch-label">${esc(label)}</span></button>`
}

export function botsSection(snap: TelemetrySnapshot): string {
  const str = panelStrings(snap)
  const locale = activePanelLocale(snap)
  const now = relativeNow(snap)
  const { visible, hostOptions } = botsFilterContext(snap)
  const visibleBotIds = new Set(visible.map((bot) => bot.id))
  const focusPartition = panelState.focusMode
    ? partitionBotsForFocusMode(visible, {
        snapshot: snap,
        items: snap.items,
        selectedBotId: panelState.selectedBotId,
        nowMs: now,
        locale
      })
    : null
  const displayedBots = focusPartition
    ? [...focusPartition.running, ...focusPartition.pending]
    : visible
  const openItemsCount = snap.items.filter(
    (item) => item.status !== 'done' && visibleBotIds.has(item.ownerBotId)
  ).length
  const botsSummary =
    panelState.focusMode && focusPartition
      ? formatFocusSectionSummary(focusPartition.counts, locale)
      : `${displayedBots.length} de ${snap.bots.length} visíveis · ${openItemsCount} itens abertos`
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
  const focusSwitch = focusModeSwitchHtml(str, panelState.focusMode)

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
    <span>${esc(str.focusEmptyNoActive)}</span>
  </div>`

  const emptyState = `<div class="empty-hint bots-empty">
    <span>Nenhum bot corresponde ao filtro atual.</span>
    ${panelState.botStateFilter !== 'all' ? '<button class="mini-btn" data-bot-filter="all">Mostrar todos os bots</button>' : ''}
    ${hasActiveFilters ? '<button class="mini-btn" data-filter="all">Limpar filtros</button>' : ''}
  </div>`

  const previousActivities = panelState.activeCardActivitiesByBotId
  panelState.activeCardActivitiesByBotId = cardActivitiesByBotIdFor(snap)
  const allowDrag = panelState.botOrderMode === 'manual'
  const ownerName = ownerDisplayName(snap)
  let cards = ''
  let focusRestDrawer = ''
  try {
    if (panelState.focusMode && focusPartition) {
      const cardHtml: string[] = []
      for (const bot of focusPartition.running) {
        cardHtml.push(botCard(bot, hasActiveBotSelection, allowDrag, ownerName, 'running'))
      }
      for (const bot of focusPartition.pending) {
        if (
          panelState.expandedFocusPendingBots.has(bot.id) ||
          panelState.selectedBotId === bot.id
        ) {
          cardHtml.push(botCard(bot, hasActiveBotSelection, allowDrag, ownerName, 'pending'))
        } else {
          cardHtml.push(botFocusPendingCompactCard(bot, hasActiveBotSelection, allowDrag, ownerName))
        }
      }
      cards = cardHtml.join('')
      if (focusPartition.resting.length > 0) {
        const resting = focusPartition.resting
        const drawerOpen = panelState.focusRestDrawerOpen
        const summary = formatFocusRestDrawerSummary(resting, locale)
        const actionLabel = drawerOpen ? str.focusRestHide : str.focusRestShow
        const avatars = resting
          .slice(0, 4)
          .map((bot) => avatarHtml(bot.avatar, bot.accentHex, bot.name, 'xs'))
          .join('')
        const bodyHtml = drawerOpen
          ? `<div class="focus-rest-drawer-body pa-bot-list" data-focus-rest-drawer-body="1">${resting
              .map((bot) => botCard(bot, hasActiveBotSelection, allowDrag, ownerName))
              .join('')}</div>`
          : ''
        focusRestDrawer = `<div class="focus-rest-drawer" data-focus-rest-drawer="1" data-dom-key="focus-rest-drawer">
          <button type="button" class="focus-rest-drawer-toggle" data-toggle-focus-rest-drawer="1" aria-expanded="${drawerOpen ? 'true' : 'false'}" aria-label="${esc(`${summary} · ${actionLabel}`)}" title="${esc(str.focusRestDrawerAria)}">
            <span class="focus-rest-avatars" aria-hidden="true">${avatars}</span>
            <span class="focus-rest-drawer-summary">${esc(summary)}</span>
            <span class="focus-rest-drawer-action">${esc(actionLabel)}</span>
          </button>
          ${bodyHtml}
        </div>`
      }
    } else {
      cards = visible
        .map((bot) => botCard(bot, hasActiveBotSelection, allowDrag, ownerName))
        .join('')
    }
  } finally {
    panelState.activeCardActivitiesByBotId = previousActivities
  }
  const focusAllResting = Boolean(
    panelState.focusMode &&
      focusPartition &&
      focusPartition.counts.running === 0 &&
      focusPartition.counts.pending === 0 &&
      focusPartition.counts.resting > 0
  )
  return `
    <div class="panel-box" data-dom-key="bots-section">
      <div class="section-head bots-head pa-sec-head">
        <div class="bots-head-row pa-sec-head-main">
          <div class="bots-title-row pa-sec-title">
            <div class="section-title pa-sec-title-text">Bots do time</div>
            <span class="sub bots-counter pa-sec-summary">${botsSummary}</span>
          </div>
          <div class="bots-head-actions">
            <div class="bots-toolbar pa-sec-actions">
              ${orderModeControl}
              <span class="bots-toolbar-divider" aria-hidden="true"></span>
              ${hostFilterControl}
              ${resetOrderButton}
            </div>
            ${focusSwitch}
          </div>
        </div>
      </div>
      ${selectionWarning}
      <div class="bots-grid bots-grid-mode-${panelState.botOrderMode} pa-bot-list" data-dom-key="bots-grid" data-bot-order-current="${panelState.botOrderMode}">${cards || (focusAllResting ? focusEmptyState : emptyState)}</div>
      ${focusRestDrawer}
    </div>`
}
