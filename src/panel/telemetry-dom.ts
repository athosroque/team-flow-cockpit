import { deriveBotCardHomeCollapse, formatHomeDonutScopeText, type BotCardActivity, type BotCardHomeCollapse, type BotCardPriorityTone } from '../data/bot-card-activity'
import type { BotActiveDelegationSummary } from '../data/bot-card-delegation'
import type { BotVisualState } from '../data/bot-view'
import { morphElement, patchContainerHtml } from '../data/dom-patch'
import { getPanelStrings, translatePanelDomToEnglish, type PanelLocale, type PanelStrings } from '../data/i18n'
import { hasTaskChecklist, taskChecklistKey, type TaskChecklistScope } from '../data/task-checklist-view'
import { buildContextRingModel, contextRingDashArray, contextRingToneClass, type ContextRingModel } from '../data/usage-rounds'
import { combineSeverityClass, cpuSeverityClass, formatSystemPercent, memorySeverityClass, resolveThresholds, snapshotStructuralSignature } from '../data/view-helpers'
import { type BotNode, type SessionTaskChecklist, type TelemetrySnapshot } from '../types'
import { botActiveWorkerLinesHtml, botCardActivityHeadInnerHtml, botChatTaskChecklistSlotHtml, botHomeTaskChecklistSlotHtml, botNeedsYouBadgeHtml, botNeedsYouSeloHtml, botsFilterContext, effectiveCardVisual, hostFilterButtonsHtml, workerDispatchKey } from './bot-card'
import { botActiveDelegationFor, botChartAreaForPatch, botChartSlotHtml, botContextColHtml, botContextTitle, botDelegationDropdownInnerHtml, botDelegationDropdownSlotHtml, botDelegationPillInnerHtml, botDelegationPillSlotHtml, botEffectiveContextCap, botFootInnerHtml, botHomeCollapseSlotInnerHtml, botHomeCollapseStateFor, botHomePromptLineFor, botMissBadge, botRecentCollapseHtmlInner, botRecentCollapseStateFor, botRowFootSlotHtml, botStateSlotHtml, botVisualStateFor, cardActivitiesByBotIdFor, cardActivityFor, recentNonHomeChatHtml, type BotRecentCollapseState } from './bot-card-activity'
import { kanbanQuestionPreviewHtml, kanbanStatusBadgeHtml } from './board-views'
import { activePanelLocale, botAttentionKinds, currentDrawerItem, currentDrawerItemKey, currentWorkerOrdinalIndex, esc, itemOpenKey, panelStrings, relativeNow } from './shared'
import { friendlyWorkerLabel, resolveLinkedItemForWorker } from '../data/subcard-view'
import { workerTelemetryHtml } from './worker-thread'
import { isTerminalItemStatus, panelState } from './state'
import { itemTaskChecklist, taskChecklistCardHtml } from './task-checklist'
import { syncTopBarNeedsChipDom, sysChipMetricSpans, sysPopoverHtml, systemMetricsTitle } from './top-bar'

export function taskChecklistKeyForScope(
  snap: TelemetrySnapshot,
  scope: TaskChecklistScope,
  owner: string
): string {
  if (scope === 'bot-chat') {
    const bot = snap.bots.find((candidate) => candidate.id === owner)
    return taskChecklistKey('bot-chat', bot?.recentNonHomeChat?.chatId || owner)
  }
  return taskChecklistKey(scope, owner)
}

export function findTaskChecklistForSlot(
  snap: TelemetrySnapshot,
  scope: TaskChecklistScope,
  owner: string,
  embeddedInRecent = false
): SessionTaskChecklist | undefined {
  if (scope === 'drawer') {
    if (!panelState.snapshot || currentDrawerItemKey() !== owner) return undefined
    const drawerItem = currentDrawerItem()
    if (!drawerItem) return undefined
    const bot = snap.bots.find((candidate) => candidate.id === drawerItem.ownerBotId)
    return itemTaskChecklist(drawerItem, bot)
  }
  if (scope === 'worker') {
    for (const bot of snap.bots) {
      const worker = bot.activeWorkers.find((candidate) => candidate.dispatchId === owner)
      if (worker) return hasTaskChecklist(worker.tasks) ? worker.tasks : undefined
    }
    return undefined
  }
  if (scope !== 'bot-home' && scope !== 'bot-chat') return undefined
  const bot = snap.bots.find((candidate) => candidate.id === owner)
  if (!bot) return undefined
  const now = relativeNow(snap)
  const locale = activePanelLocale(snap)
  const activity = cardActivityFor(bot, now, locale)
  const recentState = botRecentCollapseStateFor(bot, activity, now, locale, snap.bots)
  if (scope === 'bot-home') {
    if (!embeddedInRecent && recentState.homeChecklistCollapsed) return undefined
    return recentState.homeChecklist ?? undefined
  }
  if (!embeddedInRecent && recentState.chatChecklistCollapsed) return undefined
  return recentState.chatChecklist ?? undefined
}

export function updateTaskChecklistDom(snap: TelemetrySnapshot): void {
  const locale = activePanelLocale(snap)
  const str = getPanelStrings(locale)
  const translate = locale === 'en'
  const updateSlot = (slot: HTMLElement): void => {
    const scope = slot.dataset.taskChecklistScope as TaskChecklistScope | undefined
    const owner = slot.dataset.taskChecklistOwner ?? ''
    if (!scope || !owner) return
    const defaultExpanded = slot.dataset.taskChecklistDefault === 'expanded'
    const compact = slot.dataset.taskChecklistCompact === '1'
    const embeddedInRecent = slot.dataset.taskChecklistSurface === 'recent'
    const checklist = findTaskChecklistForSlot(snap, scope, owner, embeddedInRecent)
    const key = taskChecklistKeyForScope(snap, scope, owner)
    const html = taskChecklistCardHtml(scope, key, checklist, defaultExpanded, compact, str)
    patchSlotHtml(slot, html, translate)
  }
  for (const slot of panelState.root.querySelectorAll<HTMLElement>('[data-task-checklist-slot]')) {
    updateSlot(slot)
  }
  if (!panelState.drawer.hidden) {
    for (const slot of panelState.drawer.querySelectorAll<HTMLElement>('[data-task-checklist-slot]')) {
      updateSlot(slot)
    }
  }
}

export function currentViewKey(snap: TelemetrySnapshot): string {
  if (snap !== panelState.lastStructuralSnapshot) {
    panelState.lastStructuralSnapshot = snap
    panelState.lastStructuralSignature = snapshotStructuralSignature(snap)
  }
  return JSON.stringify([
    panelState.lastStructuralSignature,
    panelState.selectedBotId,
    panelState.selectedItem,
    panelState.selectedDoneItem?.key ?? null,
    panelState.itemsTab,
    panelState.pipelineViewMode,
    panelState.activityFilter,
    [...panelState.backlogState.stalled].sort(),
    [...panelState.backlogState.activeOverrides].sort(),
    panelState.doneHistoryWindow,
    panelState.doneHistoryOutcome,
    panelState.doneHistoryItems.map((item) => [
      item.key,
      item.status,
      item.closedAtMs ?? item.updatedAtMs
    ]),
    panelState.doneHistoryLoading,
    panelState.doneHistoryError,
    panelState.doneHistoryTruncated,
    panelState.doneHistoryLoadedWindow,
    snap.alertsState?.failureOptIn ?? false,
    snap.alertsState?.staleOptIn ?? false,
    snap.alertsState?.snoozedUntilMs ?? null,
    panelState.engineFilter,
    panelState.quickFilter,
    panelState.botStateFilter,
    panelState.hostFilter,
    panelState.focusMode,
    panelState.filtersDrawerOpen,
    panelState.esteiraVisibility,
    [...panelState.expandedIdleBots].sort(),
    [...panelState.expandedBotCharts].sort(),
    [...panelState.expandedThreadCharts].sort(),
    [...panelState.expandedBotRecent].sort(),
    [...panelState.expandedBotDelegations].sort(),
    [...panelState.expandedIdleHomes].sort(),
    panelState.kanbanMenuOpenKey,
    panelState.beltExpandedEmpty,
    panelState.descriptionExpanded,
    panelState.sysPopoverOpen,
    panelState.sysMeasuring,
    panelState.sysMeasureResult,
    [...panelState.openTerminalPeeks.entries()].map(([workspaceId, state]) => [
      workspaceId,
      state.loading === true,
      state.result ?? null
    ]),
    panelState.customBotOrder,
    panelState.botOrderMode,
    panelState.botsGridHovered,
    panelState.frozenBotOrderIds,
    panelState.activatingPairedServer,
    snap.language ?? '',
    snap.pairedServers ?? [],
    [...panelState.expandedThreads].sort(),
    [...panelState.expandedToolLogs].sort(),
    [...panelState.expandedTaskChecklists].sort(),
    [...panelState.collapsedTaskChecklists].sort(),
    [...panelState.expandedActivityIds].sort(),
    [...panelState.openRoundDetail.entries()].map(([scopeKey, detail]) => [scopeKey, detail.cacheKey]),
    panelState.loadingRoundDetailKey,
    [...panelState.roundDetailsCache.entries()].map(([key, entry]) => [
      key,
      entry.ok,
      entry.partial === true,
      Array.isArray(entry.tools) ? entry.tools.length : 0,
      entry.error ?? ''
    ]),
    [...panelState.activityDetailsCache.entries()],
    [...panelState.activityDetailsLoading].sort()
  ])
}

export const CONTEXT_TONE_CLASSES = [
  'ctx-tone-green',
  'ctx-tone-yellow',
  'ctx-tone-orange',
  'ctx-tone-red',
  'ctx-tone-neutral'
]

export function syncContextRingClasses(el: HTMLElement, ring: ContextRingModel): void {
  const toneClass = contextRingToneClass(ring.tier)
  if (!el.classList.contains(toneClass)) {
    for (const cls of CONTEXT_TONE_CLASSES) el.classList.remove(cls)
    el.classList.add(toneClass)
  }
  const neutral = ring.tier === null
  if (el.classList.contains('is-neutral') !== neutral) el.classList.toggle('is-neutral', neutral)
  if (el.classList.contains('is-empty') !== ring.isEmpty) el.classList.toggle('is-empty', ring.isEmpty)
  if (el.classList.contains('is-clean') !== ring.clean) el.classList.toggle('is-clean', ring.clean)
  const tier = ring.tier ?? 'neutral'
  if (el.getAttribute('data-ctx-tier') !== tier) el.setAttribute('data-ctx-tier', tier)
  const hasData = ring.hasData ? '1' : '0'
  if (el.getAttribute('data-ctx-has-data') !== hasData) el.setAttribute('data-ctx-has-data', hasData)
  const cleanAttr = ring.clean ? '1' : '0'
  if (el.getAttribute('data-ctx-clean') !== cleanAttr) el.setAttribute('data-ctx-clean', cleanAttr)
}

export function syncContextRingNode(el: HTMLElement, ring: ContextRingModel, title: string): void {
  syncContextRingClasses(el, ring)
  if (el.getAttribute('title') !== title) el.setAttribute('title', title)
  if (el.getAttribute('aria-label') !== title) el.setAttribute('aria-label', title)
  const progress = el.querySelector<SVGCircleElement>('.bot-ctx-ring-progress')
  if (progress) {
    const dash = contextRingDashArray(ring)
    if (progress.getAttribute('stroke-dasharray') !== dash) {
      progress.setAttribute('stroke-dasharray', dash)
    }
  }
  const value = el.querySelector<HTMLElement>('.bot-ctx-ring-val')
  if (value && value.textContent !== ring.percentText) value.textContent = ring.percentText
}

export const patchedSlotHtml = new WeakMap<object, string>()

export function patchSlotHtml(slot: HTMLElement, html: string, translate = false): void {
  if (patchedSlotHtml.get(slot) === html) return
  patchContainerHtml(slot, html)
  patchedSlotHtml.set(slot, html)
  if (translate) translatePanelDomToEnglish(slot)
}

export function createCardElement(html: string): HTMLElement | null {
  const trimmed = html.trim()
  if (!trimmed) return null
  const holder = document.createElement('div')
  holder.innerHTML = trimmed
  return (holder.firstElementChild as HTMLElement | null) ?? null
}

export function directCardChild(
  card: HTMLElement,
  matcher: (el: Element) => boolean
): HTMLElement | null {
  for (const child of Array.from(card.children ?? [])) {
    if (matcher(child)) return child as HTMLElement
  }
  return null
}

export function insertAfterElement(anchor: Element, node: HTMLElement): void {
  const target = anchor as HTMLElement
  if (typeof target.insertAdjacentElement === 'function') {
    target.insertAdjacentElement('afterend', node)
    return
  }
  const parent = anchor.parentElement
  if (parent) parent.insertBefore(node, anchor.nextSibling)
}

export function findHeaderContextCol(card: HTMLElement): HTMLElement | null {
  const head = directCardChild(card, (el) => el.classList.contains('bot-head'))
  if (!head) return null
  for (const child of Array.from(head.children ?? [])) {
    if (child.classList.contains('pa-ctx-col')) return child as HTMLElement
  }
  return null
}

export function ensureStandardHomeBlock(
  card: HTMLElement,
  bot: BotNode,
  now: number,
  locale: PanelLocale,
  translate: boolean
): void {
  const head = directCardChild(card, (el) => el.classList.contains('bot-head'))
  if (!head) return
  if (!findHeaderContextCol(card)) {
    const cap = botEffectiveContextCap(bot)
    const ring = buildContextRingModel(bot.chatRounds, cap)
    const node = createCardElement(
      botContextColHtml(bot, ring, botContextTitle(bot, cap), locale)
    )
    if (node) {
      const actions = Array.from(head.children ?? []).find((child) =>
        child.classList.contains('pa-actions')
      )
      if (actions) head.insertBefore(node, actions)
      else head.appendChild(node)
      if (translate) translatePanelDomToEnglish(node)
    }
  }
  let cursor: Element = head
  const rowFoot = directCardChild(card, (el) => el.hasAttribute('data-bot-row-foot'))
  if (rowFoot) {
    cursor = rowFoot
  } else {
    const node = createCardElement(botRowFootSlotHtml(bot, now))
    if (node) {
      insertAfterElement(cursor, node)
      cursor = node
      if (translate) translatePanelDomToEnglish(node)
    }
  }
  const chartSlot = directCardChild(card, (el) => el.hasAttribute('data-bot-chart-slot'))
  if (chartSlot) {
    cursor = chartSlot
  } else {
    const node = createCardElement(botChartSlotHtml(bot, now))
    if (node) {
      insertAfterElement(cursor, node)
      cursor = node
      if (translate) translatePanelDomToEnglish(node)
    }
  }
  const promptHtml = botHomePromptLineFor(bot, now)
  const prompt = directCardChild(card, (el) => el.classList.contains('bot-home-prompt'))
  if (!promptHtml) {
    if (prompt) prompt.remove()
  } else if (!prompt) {
    const node = createCardElement(promptHtml)
    if (node) {
      insertAfterElement(cursor, node)
      if (translate) translatePanelDomToEnglish(node)
    }
  }
}

export function reconcileHomeCollapseForCard(
  card: HTMLElement,
  bot: BotNode,
  activity: BotCardActivity,
  now: number,
  locale: PanelLocale,
  homeCollapse: BotCardHomeCollapse,
  translate: boolean
): void {
  const existing = directCardChild(card, (el) => el.hasAttribute('data-bot-home-collapse-slot'))
  if (!homeCollapse.shouldCollapseHome) {
    if (existing) existing.remove()
    ensureStandardHomeBlock(card, bot, now, locale, translate)
    return
  }
  const inner = botHomeCollapseSlotInnerHtml(bot, activity, now, locale, homeCollapse)
  if (!inner) return
  let slot = existing
  if (!slot) {
    slot = createCardElement(
      `<div class="bot-home-collapse" data-dom-key="bot-home-collapse:${esc(bot.id)}" data-bot-home-collapse-slot="${esc(bot.id)}"></div>`
    )
    if (slot) {
      const anchor = directCardChild(
        card,
        (el) => el.classList.contains('bot-head') || el.classList.contains('bot-compact-row')
      )
      if (anchor) insertAfterElement(anchor, slot)
      else card.appendChild(slot)
    }
  }
  if (slot) patchSlotHtml(slot, inner, translate)
  const headerCol = findHeaderContextCol(card)
  if (headerCol) headerCol.remove()
  for (const child of Array.from(card.children ?? [])) {
    if (child === slot) continue
    if (
      child.hasAttribute('data-bot-row-foot') ||
      child.hasAttribute('data-bot-chart-slot') ||
      child.classList.contains('bot-home-prompt')
    ) {
      child.remove()
    }
  }
}

export function reconcileRecentCollapseForCard(
  card: HTMLElement,
  bot: BotNode,
  now: number,
  locale: PanelLocale,
  bots: readonly BotNode[],
  translate: boolean,
  state: BotRecentCollapseState
): void {
  const slot = directCardChild(card, (el) => el.hasAttribute('data-bot-recent-collapse-slot'))
  const inner = botRecentCollapseHtmlInner(bot, now, locale, bots, state)
  if (!inner) {
    if (slot) slot.remove()
    return
  }
  if (slot) {
    patchSlotHtml(slot, inner, translate)
    return
  }
  const node = createCardElement(
    `<div class="bot-recent-collapse" data-dom-key="bot-recent-collapse:${esc(bot.id)}" data-bot-recent-collapse-slot="${esc(bot.id)}">${inner}</div>`
  )
  if (!node) return
  card.appendChild(node)
  if (translate) translatePanelDomToEnglish(node)
}

export function reconcileBotChecklistSlotsForCard(
  card: HTMLElement,
  bot: BotNode,
  str: PanelStrings,
  state: BotRecentCollapseState
): void {
  const recentSlot = directCardChild(card, (el) => el.hasAttribute('data-bot-recent-collapse-slot'))
  const homeKey = taskChecklistKey('bot-home', bot.id)
  const chatKey = taskChecklistKey('bot-chat', bot.recentNonHomeChat?.chatId || bot.id)
  for (const child of Array.from(card.children ?? [])) {
    if (!child.hasAttribute('data-task-checklist-slot')) continue
    const scope = child.getAttribute('data-task-checklist-scope')
    const owner = child.getAttribute('data-task-checklist-owner')
    if (owner !== bot.id) continue
    const key = child.getAttribute('data-task-checklist-slot')
    if ((scope === 'bot-chat' && key !== chatKey) || (scope === 'bot-home' && key !== homeKey)) {
      child.remove()
    }
  }
  const findMain = (key: string): HTMLElement | null =>
    directCardChild(
      card,
      (el) =>
        el.hasAttribute('data-task-checklist-slot') &&
        el.getAttribute('data-task-checklist-slot') === key
    )
  const existingChat = findMain(chatKey)
  if (state.chatChecklistCollapsed) {
    if (existingChat) existingChat.remove()
  } else if (!existingChat) {
    const node = createCardElement(botChatTaskChecklistSlotHtml(bot, str))
    if (node) {
      const anchor = findMain(homeKey) ?? recentSlot
      if (anchor) card.insertBefore(node, anchor)
      else card.appendChild(node)
    }
  }
  const existingHome = findMain(homeKey)
  if (state.homeChecklistCollapsed) {
    if (existingHome) existingHome.remove()
  } else if (!existingHome) {
    const node = createCardElement(botHomeTaskChecklistSlotHtml(bot, str))
    if (node) {
      if (recentSlot) card.insertBefore(node, recentSlot)
      else card.appendChild(node)
    }
  }
}

export function reconcileDelegationForCard(
  card: HTMLElement,
  bot: BotNode,
  delegation: BotActiveDelegationSummary,
  translate: boolean
): void {
  const pillInner = botDelegationPillInnerHtml(bot, delegation)
  const pillSlot = card.querySelector<HTMLElement>('[data-bot-delegation-slot]')
  if (!pillInner) {
    if (pillSlot) pillSlot.remove()
  } else if (pillSlot) {
    patchSlotHtml(pillSlot, pillInner, translate)
  } else {
    const node = createCardElement(botDelegationPillSlotHtml(bot, delegation))
    const nameLine = card.querySelector<HTMLElement>('.bot-name-line')
    const compactRow = card.querySelector<HTMLElement>('.bot-compact-row')
    const container = nameLine ?? compactRow
    if (node && container) {
      if (nameLine) {
        const itemPill = nameLine.querySelector<HTMLElement>('.pa-items-tag')
        const activityHead = nameLine.querySelector<HTMLElement>('[data-bot-activity-head]')
        if (itemPill) insertAfterElement(itemPill, node)
        else if (activityHead) nameLine.insertBefore(node, activityHead)
        else nameLine.appendChild(node)
      } else {
        const compactToggle = compactRow!.querySelector<HTMLElement>('.bot-compact-toggle')
        if (compactToggle) compactRow!.insertBefore(node, compactToggle)
        else compactRow!.appendChild(node)
      }
      if (translate) translatePanelDomToEnglish(node)
    }
  }

  const dropdownInner = botDelegationDropdownInnerHtml(bot, delegation)
  const dropdownSlot = directCardChild(card, (el) =>
    el.hasAttribute('data-bot-delegation-dropdown-slot')
  )
  if (!dropdownInner) {
    if (dropdownSlot) dropdownSlot.remove()
    return
  }
  if (dropdownSlot) {
    patchSlotHtml(dropdownSlot, dropdownInner, translate)
    return
  }
  const dropdownNode = createCardElement(botDelegationDropdownSlotHtml(bot, delegation))
  if (!dropdownNode) return
  const header = directCardChild(
    card,
    (el) => el.classList.contains('bot-head') || el.classList.contains('bot-compact-row')
  )
  if (header) insertAfterElement(header, dropdownNode)
  else card.appendChild(dropdownNode)
  if (translate) translatePanelDomToEnglish(dropdownNode)
}

export function updateBotCardCollapseDom(snap: TelemetrySnapshot): void {
  const botsById = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const now = relativeNow(snap)
  const locale = activePanelLocale(snap)
  const translate = locale === 'en'
  const str = getPanelStrings(locale)
  for (const card of panelState.root.querySelectorAll<HTMLElement>('[data-bot-card]')) {
    const bot = botsById.get(card.dataset.botCard ?? '')
    if (!bot) continue
    const activity = cardActivityFor(bot, now, locale)
    const contextRing = buildContextRingModel(bot.chatRounds, botEffectiveContextCap(bot))
    const homeCollapse = deriveBotCardHomeCollapse({ bot, activity, contextRing, locale })
    reconcileHomeCollapseForCard(card, bot, activity, now, locale, homeCollapse, translate)
    const recentState = botRecentCollapseStateFor(bot, activity, now, locale, snap.bots)
    reconcileRecentCollapseForCard(card, bot, now, locale, snap.bots, translate, recentState)
    reconcileBotChecklistSlotsForCard(card, bot, str, recentState)
    const delegation = botActiveDelegationFor(bot, snap, now, locale)
    reconcileDelegationForCard(card, bot, delegation, translate)
  }
}

/** Atualiza estado limpo, selo de miss, rodapé, gráfico e chat secundário sem repintar o card. */
export function updateTelemetrySlotsDom(snap: TelemetrySnapshot): void {
  const botsById = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const now = relativeNow(snap)
  const locale = activePanelLocale(snap)
  const translate = locale === 'en'
  for (const el of panelState.root.querySelectorAll<HTMLElement>('[data-bot-state-slot]')) {
    const bot = botsById.get(el.getAttribute('data-bot-state-slot') ?? '')
    if (!bot) continue
    patchSlotHtml(el, botStateSlotHtml(bot), translate)
  }
  for (const el of panelState.root.querySelectorAll<HTMLElement>('[data-bot-miss-slot]')) {
    const bot = botsById.get(el.getAttribute('data-bot-miss-slot') ?? '')
    if (!bot) continue
    const activity = cardActivityFor(bot, now, locale)
    const homeCollapse = botHomeCollapseStateFor(bot, activity, locale)
    const html = homeCollapse.suppressHeaderCacheMiss
      ? ''
      : bot.chatRounds
        ? botMissBadge(bot.chatRounds)
        : ''
    patchSlotHtml(el, html, translate)
  }
  for (const el of panelState.root.querySelectorAll<HTMLElement>('[data-bot-home-miss]')) {
    const bot = botsById.get(el.getAttribute('data-bot-home-miss') ?? '')
    if (!bot) continue
    patchSlotHtml(el, bot.chatRounds ? botMissBadge(bot.chatRounds) : '', translate)
  }
  for (const el of panelState.root.querySelectorAll<HTMLElement>('[data-bot-row-foot]')) {
    const bot = botsById.get(el.getAttribute('data-bot-row-foot') ?? '')
    if (!bot) continue
    patchSlotHtml(el, botFootInnerHtml(bot, now), translate)
  }
  for (const el of panelState.root.querySelectorAll<HTMLElement>('[data-recent-chat-slot]')) {
    const bot = botsById.get(el.getAttribute('data-recent-chat-slot') ?? '')
    if (!bot) continue
    const activity = cardActivityFor(bot, now, locale)
    const recentState = botRecentCollapseStateFor(bot, activity, now, locale, snap.bots)
    const recentHtml = recentNonHomeChatHtml(bot, now, snap.bots)
    patchSlotHtml(el, recentState.collapseInactiveChat ? '' : recentHtml, translate)
  }
  for (const el of panelState.root.querySelectorAll<HTMLElement>('[data-bot-chart-slot]')) {
    const bot = botsById.get(el.getAttribute('data-bot-chart-slot') ?? '')
    if (!bot) continue
    patchSlotHtml(el, botChartAreaForPatch(bot, now), translate)
  }
  const ordinals = currentWorkerOrdinalIndex()
  for (const el of panelState.root.querySelectorAll<HTMLElement>('[data-thread-chart-slot]')) {
    const dispatchId = el.getAttribute('data-thread-chart-slot') ?? ''
    if (!dispatchId) continue
    let worker: (typeof snap.bots)[number]['activeWorkers'][number] | undefined
    for (const bot of snap.bots) {
      worker = bot.activeWorkers.find((candidate) => candidate.dispatchId === dispatchId)
      if (worker) break
    }
    if (!worker) continue
    const label = friendlyWorkerLabel(worker, ordinals, {
      linkedItem: Boolean(resolveLinkedItemForWorker(worker, snap))
    })
    patchSlotHtml(el, workerTelemetryHtml(worker, label), translate)
  }
}

export function updateContextRingsDom(snap: TelemetrySnapshot): void {
  const botsById = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const now = relativeNow(snap)
  const locale = activePanelLocale(snap)
  for (const ringEl of panelState.root.querySelectorAll<HTMLElement>('[data-ctx-ring]')) {
    const bot = botsById.get(ringEl.dataset.ctxRing ?? '')
    if (!bot) continue
    const cap = botEffectiveContextCap(bot)
    const ring = buildContextRingModel(bot.chatRounds, cap)
    syncContextRingNode(ringEl, ring, botContextTitle(bot, cap))
  }
  for (const readout of panelState.root.querySelectorAll<HTMLElement>('[data-ctx-readout]')) {
    const bot = botsById.get(readout.dataset.ctxReadout ?? '')
    if (!bot) continue
    const cap = botEffectiveContextCap(bot)
    const ring = buildContextRingModel(bot.chatRounds, cap)
    const title = botContextTitle(bot, cap)
    const readoutText = formatHomeDonutScopeText(ring.readoutText, locale)
    if (readout.textContent !== readoutText) readout.textContent = readoutText
    if (readout.getAttribute('title') !== title) readout.setAttribute('title', title)
  }
  for (const toggle of panelState.root.querySelectorAll<HTMLElement>('[data-bot-home-collapse-toggle]')) {
    const botId =
      toggle.dataset.botHomeCollapseToggle ??
      toggle.getAttribute('data-bot-home-collapse-toggle') ??
      ''
    const bot = botsById.get(botId)
    if (!bot) continue
    const activity = cardActivityFor(bot, now, locale)
    const homeCollapse = botHomeCollapseStateFor(bot, activity, locale)
    if (!homeCollapse.shouldCollapseHome || !homeCollapse.collapsedSummaryText) continue
    const expanded = panelState.expandedIdleHomes.has(bot.id)
    const text = `${expanded ? '▾' : '▸'} ${homeCollapse.collapsedSummaryText}`
    if (toggle.textContent !== text) toggle.textContent = text
    const aria = expanded ? 'true' : 'false'
    if (toggle.getAttribute('aria-expanded') !== aria) toggle.setAttribute('aria-expanded', aria)
  }
}

export const BOT_ACTIVITY_TONES: readonly BotCardPriorityTone[] = ['idle', 'home', 'chat', 'handoff', 'worker']

export const BOT_CARD_VISUAL_CLASSES = [
  'bot-state-work',
  'bot-state-wait',
  'bot-state-needs',
  'bot-state-blocked',
  'bot-state-idle'
]

export const BOT_DOT_VISUAL_CLASSES = ['st-work', 'st-rev', 'st-wait', 'st-needs', 'st-error', 'st-idle']

export function syncActivityTone(el: HTMLElement, tone: BotCardPriorityTone): void {
  if (el.getAttribute('data-activity-tone') !== tone) el.setAttribute('data-activity-tone', tone)
  for (const candidate of BOT_ACTIVITY_TONES) {
    const className = `bot-activity-${candidate}`
    const active = candidate === tone
    if (el.classList.contains(className) !== active) el.classList.toggle(className, active)
  }
}

export function syncBotCardVisualDom(card: HTMLElement, visual: BotVisualState): void {
  if (card.getAttribute('data-bot-visual-state') !== visual.key) {
    card.setAttribute('data-bot-visual-state', visual.key)
  }
  const stateClass = `bot-state-${visual.tone}`
  for (const candidate of BOT_CARD_VISUAL_CLASSES) {
    const active = candidate === stateClass
    if (card.classList.contains(candidate) !== active) card.classList.toggle(candidate, active)
  }
  if (card.classList.contains('active-accent') !== (visual.isExecuting || card.classList.contains('selected'))) {
    card.classList.toggle('active-accent', visual.isExecuting || card.classList.contains('selected'))
  }
  const dot = card.querySelector<HTMLElement>('.bot-status-dot')
  if (!dot) return
  for (const candidate of BOT_DOT_VISUAL_CLASSES) {
    const active = candidate === visual.dotClass
    if (dot.classList.contains(candidate) !== active) dot.classList.toggle(candidate, active)
  }
}

export function updateBotWorkerLinesForCard(
  card: HTMLElement,
  bot: BotNode,
  activity: BotCardActivity,
  now: number,
  snap: TelemetrySnapshot,
  translate: boolean
): void {
  const locale = activePanelLocale(snap)
  const recentState = botRecentCollapseStateFor(bot, activity, now, locale, snap.bots)
  const chatRowDisplayed =
    !recentState.collapseInactiveChat && recentNonHomeChatHtml(bot, now, snap.bots) !== ''
  const renderedThreadKeys = new Set(
    Array.from(card.querySelectorAll<HTMLElement>('.thread'))
      .map((thread) => workerDispatchKey(thread.dataset.threadKey))
      .filter(Boolean)
  )
  const blocks = botActiveWorkerLinesHtml(bot, activity, chatRowDisplayed, locale, renderedThreadKeys)
  for (const kind of ['linked', 'unlinked'] as const) {
    const html = kind === 'linked' ? blocks.linked : blocks.unlinked
    const existing = card.querySelector<HTMLElement>(`[data-bot-worker-lines="${kind}"]`)
    if (!html) {
      if (existing) existing.remove()
      continue
    }
    if (existing) {
      patchSlotHtml(existing, html, translate)
      continue
    }
    const holder = document.createElement('div')
    holder.innerHTML = html.trim()
    const node = holder.firstElementChild as HTMLElement | null
    if (!node) continue
    if (kind === 'linked') {
      const anchor = card.querySelector<HTMLElement>('[data-recent-chat-slot]')
      if (anchor && typeof anchor.insertAdjacentElement === 'function') {
        anchor.insertAdjacentElement('afterend', node)
      } else {
        card.appendChild(node)
      }
    } else {
      const anchor = card.querySelector<HTMLElement>('.task-checklist-slot')
      if (anchor && typeof anchor.insertAdjacentElement === 'function') {
        anchor.insertAdjacentElement('beforebegin', node)
      } else {
        card.appendChild(node)
      }
    }
    if (translate) translatePanelDomToEnglish(node)
  }
}

function insertNodeAfter(anchor: Element, node: HTMLElement): void {
  const target = anchor as HTMLElement
  if (typeof target.insertAdjacentElement === 'function') {
    target.insertAdjacentElement('afterend', node)
    return
  }
  const parent = anchor.parentNode
  if (parent) parent.insertBefore(node, anchor.nextSibling)
}

function ensureBotNeedsNode(
  card: HTMLElement,
  bot: BotNode,
  translate: boolean
): void {
  const needs = bot.needsYouCount > 0
  for (const avatarHit of card.querySelectorAll<HTMLElement>('.bot-avatar-hit')) {
    if (avatarHit.classList.contains('bot-avatar-needs') !== needs) {
      avatarHit.classList.toggle('bot-avatar-needs', needs)
    }
    const selo = avatarHit.querySelector<HTMLElement>('[data-bot-needs-selo]')
    if (!needs) {
      if (selo) selo.remove()
      continue
    }
    if (!selo) {
      const next = createCardElement(botNeedsYouSeloHtml(bot))
      if (next) avatarHit.appendChild(next)
    }
  }
  const existingBadge = card.querySelector<HTMLElement>('[data-bot-needs-badge]')
  if (!needs) {
    if (existingBadge) existingBadge.remove()
    return
  }
  const next = createCardElement(botNeedsYouBadgeHtml(bot))
  if (!next) return
  if (translate) translatePanelDomToEnglish(next)
  if (existingBadge) {
    if (existingBadge.outerHTML !== next.outerHTML) existingBadge.replaceWith(next)
    return
  }
  const nameLine = card.querySelector<HTMLElement>('.bot-name-line')
  if (nameLine) {
    const itemPill = nameLine.querySelector<HTMLElement>('.pa-items-tag')
    const anchor = itemPill ?? nameLine.querySelector<HTMLElement>('.bot-home-name')
    if (anchor) insertNodeAfter(anchor, next)
    else nameLine.appendChild(next)
    return
  }
  const compactRow = card.querySelector<HTMLElement>('.bot-compact-row')
  if (!compactRow) return
  const anchor = compactRow.querySelector<HTMLElement>('.bot-home-name')
  if (anchor) insertNodeAfter(anchor, next)
  else compactRow.appendChild(next)
}

export function updateNeedsYouDom(snap: TelemetrySnapshot): void {
  syncTopBarNeedsChipDom(snap)
  const locale = activePanelLocale(snap)
  const translate = locale === 'en'
  const botsById = new Map(snap.bots.map((bot) => [bot.id, bot]))
  for (const card of panelState.root.querySelectorAll<HTMLElement>('[data-bot-card]')) {
    const bot = botsById.get(card.dataset.botCard ?? '')
    if (!bot) continue
    ensureBotNeedsNode(card, bot, translate)
  }
  const itemsByKey = new Map(
    (snap.items ?? []).map((item) => [itemOpenKey(item, snap), item] as const)
  )
  for (const card of panelState.root.querySelectorAll<HTMLElement>('[data-kb-item]')) {
    const key = card.dataset.kbItem ?? ''
    const item = itemsByKey.get(key)
    if (!item) continue
    const needs = item.status === 'needs-you'
    if (card.classList.contains('kb-card-needs') !== needs) {
      card.classList.toggle('kb-card-needs', needs)
    }
    card.setAttribute('data-kb-needs', needs ? '1' : '0')
    card.setAttribute('data-kb-status', item.status)
    const meta = card.querySelector<HTMLElement>('.kb-card-meta')
    const existingBadge = card.querySelector<HTMLElement>('[data-kb-status-badge]')
    const shouldBadge = !(item.status === 'in-progress' && card.querySelector('.kb-live-pill'))
    if (!shouldBadge) {
      if (existingBadge) existingBadge.remove()
    } else {
      const badgeHtml = kanbanStatusBadgeHtml(item)
      if (!existingBadge && meta) {
        const node = createCardElement(badgeHtml)
        if (node) {
          if (translate) translatePanelDomToEnglish(node)
          if (typeof meta.insertAdjacentElement === 'function') {
            meta.insertAdjacentElement('afterbegin', node)
          } else {
            meta.appendChild(node)
          }
        }
      } else if (existingBadge && existingBadge.outerHTML !== badgeHtml) {
        const node = createCardElement(badgeHtml)
        if (node) {
          if (translate) translatePanelDomToEnglish(node)
          existingBadge.replaceWith(node)
        }
      }
    }
    const existingPreview = card.querySelector<HTMLElement>('[data-kb-question-preview]')
    const previewHtml = kanbanQuestionPreviewHtml(item, key)
    if (!previewHtml) {
      if (existingPreview) existingPreview.remove()
    } else if (existingPreview) {
      if (existingPreview.outerHTML !== previewHtml) {
        const node = createCardElement(previewHtml)
        if (node) {
          if (translate) translatePanelDomToEnglish(node)
          existingPreview.replaceWith(node)
        }
      }
    } else {
      const node = createCardElement(previewHtml)
      const title = card.querySelector<HTMLElement>('.kb-card-title')
      if (node && title) {
        if (translate) translatePanelDomToEnglish(node)
        insertNodeAfter(title, node)
      }
    }
  }
}

export function updateBotCardActivityDom(snap: TelemetrySnapshot): void {
  const botsById = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const now = relativeNow(snap)
  const locale = activePanelLocale(snap)
  const translate = locale === 'en'
  for (const card of panelState.root.querySelectorAll<HTMLElement>('[data-bot-card]')) {
    const bot = botsById.get(card.dataset.botCard ?? '')
    if (!bot) continue
    const activity = cardActivityFor(bot, now, locale)
    const delegation = botActiveDelegationFor(bot, snap, now, locale)
    const visual = effectiveCardVisual(
      botVisualStateFor(bot, botAttentionKinds(bot), now),
      activity,
      delegation
    )
    syncActivityTone(card, activity.priorityTone)
    for (const target of card.querySelectorAll<HTMLElement>('[data-activity-tone]')) {
      syncActivityTone(target, activity.priorityTone)
    }
    syncBotCardVisualDom(card, visual)
    const head = card.querySelector<HTMLElement>('[data-bot-activity-head]')
    if (head) {
      patchSlotHtml(head, botCardActivityHeadInnerHtml(bot, activity, now), translate)
    }
    updateBotWorkerLinesForCard(card, bot, activity, now, snap, translate)
  }
}

export function updateHostFilterDom(snap: TelemetrySnapshot): void {
  const group = panelState.root.querySelector<HTMLElement>('[data-host-filter-group]')
  if (!group) return
  const { hostOptions } = botsFilterContext(snap)
  patchSlotHtml(
    group,
    hostFilterButtonsHtml(hostOptions, panelStrings(snap)),
    activePanelLocale(snap) === 'en'
  )
}

/** Preserva o estado expandido/recolhido de "Pronto quando" no Drawer durante refreshes ao vivo. */
export function syncDrawerDoneStateDom(): void {
  if (panelState.drawer.hidden) return
  const key = currentDrawerItemKey()
  if (!key) return
  const expanded = panelState.expandedDrawerDone.has(key)
  const box = panelState.drawer.querySelector<HTMLElement>('[data-dom-key="drawer-done"]')
  if (!box) return
  const state = expanded ? 'expanded' : 'collapsed'
  if (box.getAttribute('data-drawer-done-state') !== state) {
    box.setAttribute('data-drawer-done-state', state)
  }
  box.classList.toggle('is-expanded', expanded)
  box.classList.toggle('is-collapsed', !expanded)
  const open = expanded ? 'true' : 'false'
  if (box.getAttribute('data-open') !== open) box.setAttribute('data-open', open)
  const toggle = box.querySelector<HTMLElement>('[data-toggle-drawer-done="1"]')
  if (toggle && toggle.getAttribute('aria-expanded') !== open) {
    toggle.setAttribute('aria-expanded', open)
  }
  const preview = box.querySelector<HTMLElement>('[data-done-preview]')
  if (preview) {
    const previewState = expanded ? '0' : '1'
    if (preview.getAttribute('data-done-preview') !== previewState) {
      preview.setAttribute('data-done-preview', previewState)
    }
    if (expanded) preview.setAttribute('hidden', '')
    else preview.removeAttribute('hidden')
    if (preview.hidden !== expanded) preview.hidden = expanded
  }
  const body = box.querySelector<HTMLElement>('[data-dom-key="drawer-done-body"]')
  if (body && body.hidden !== !expanded) body.hidden = !expanded
}

/** Remove selos `ao vivo` obsoletos do Drawer quando o item/nó selecionado já encerrou. */
export function syncDrawerLiveStateDom(): void {
  if (panelState.drawer.hidden) return
  const item = currentDrawerItem()
  const terminal = Boolean(item && isTerminalItemStatus(item.status))
  const metaLive = panelState.drawer.querySelectorAll<HTMLElement>(
    '[data-telemetry-badge="live"], [data-drawer-live-chip]'
  )
  if (terminal) {
    for (const node of Array.from(metaLive)) node.remove()
  }
  const inspectorLive = panelState.drawer.querySelectorAll<HTMLElement>(
    '.exec-inspector-telemetry.is-live'
  )
  if (inspectorLive.length === 0) return
  const inspector = panelState.drawer.querySelector<HTMLElement>('[data-exec-inspector]')
  const statePill = inspector?.querySelector<HTMLElement>('.exec-inspector-head .exec-state')
  const selectedRunning = /\bst-work\b/.test(String(statePill?.className ?? ''))
  if (!terminal && selectedRunning) return
  for (const node of Array.from(inspectorLive)) node.remove()
}

/** Atualiza só o micro-chip/popover de telemetria sem repintar o DOM inteiro. */
export function patchTelemetryDom(snap: TelemetrySnapshot): void {
  const previousActivities = panelState.activeCardActivitiesByBotId
  panelState.activeCardActivitiesByBotId = cardActivitiesByBotIdFor(snap)
  try {
    updateBotCardCollapseDom(snap)
    updateContextRingsDom(snap)
    updateTelemetrySlotsDom(snap)
    updateBotCardActivityDom(snap)
    updateNeedsYouDom(snap)
    updateTaskChecklistDom(snap)
    updateHostFilterDom(snap)
    syncDrawerDoneStateDom()
    syncDrawerLiveStateDom()
  } finally {
    panelState.activeCardActivitiesByBotId = previousActivities
  }
  const chip = panelState.root.querySelector<HTMLElement>('[data-toggle-sys]')
  if (chip) {
    const thresholds = resolveThresholds(snap.thresholds)
    const metrics = snap.systemMetrics
    const hasHost = Boolean(metrics && metrics.host.totalMemBytes > 0)
    const ramTone = hasHost
      ? memorySeverityClass(metrics?.host.memoryUsagePercent, thresholds)
      : ''
    const cpuTone = hasHost ? cpuSeverityClass(metrics?.host.cpuPercent) : ''
    const tone = combineSeverityClass(ramTone, cpuTone)
    chip.className = `fbtn sys-chip pa-hud-metrics mono${panelState.sysPopoverOpen ? ' is-open' : ''}${tone ? ` ${tone}` : ''}`
    chip.setAttribute('aria-expanded', panelState.sysPopoverOpen ? 'true' : 'false')
    chip.title = systemMetricsTitle(snap)
    const ramPct = formatSystemPercent(metrics?.host.memoryUsagePercent)
    const cpuPct = formatSystemPercent(metrics?.host.cpuPercent)
    const full = chip.querySelector<HTMLElement>('.sys-chip-full')
    if (full) {
      full.innerHTML = hasHost
        ? sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, true)
        : 'Sys'
    }
    const short = chip.querySelector<HTMLElement>('.sys-chip-short')
    if (short) {
      short.innerHTML = hasHost
        ? sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, false)
        : 'Sys'
    }
  }
  if (!panelState.sysPopoverOpen) return
  const popover = panelState.root.querySelector<HTMLElement>('#tac-sys-popover')
  if (!popover) return
  const active = document.activeElement
  const shouldRestoreMeasureFocus =
    active instanceof HTMLElement && popover.contains(active) && Boolean(active.dataset.measureMem)
  const holder = document.createElement('div')
  holder.innerHTML = sysPopoverHtml(snap).trim()
  const next = holder.firstElementChild as HTMLElement | null
  if (!next) return
  if (popover.tagName === next.tagName) {
    morphElement(popover, next)
    if (shouldRestoreMeasureFocus) {
      popover.querySelector<HTMLElement>('[data-measure-mem]')?.focus()
    }
    return
  }
  popover.replaceWith(next)
  if (shouldRestoreMeasureFocus) {
    next.querySelector<HTMLElement>('[data-measure-mem]')?.focus()
  }
}
