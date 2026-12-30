// Eventos e ações de DOM do painel (delegação via addEventListener, sem handlers inline).
import { normalizeActivityFilter, saveActivityFilter } from '../data/activity-view'
import { armBotCardFromTarget, canStartBotDrag, resetBotDragArmState, type BotDragCardLike } from '../data/bot-drag'
import { HOST_FILTER_ALL, HOST_FILTER_LOCAL, applyBotOrder, clearSavedBotOrder, normalizeHostFilterValue, reorderBotIds, resolveDropSide, sanitizeHostFilter, saveBotOrder, saveBotOrderMode, type BotOrderMode, type BotStateFilter } from '../data/bot-view'
import { normalizeDoneHistoryWindow } from '../data/done-history'
import { handoffRelatedBotIds } from '../data/handoff-view'
import { savePipelineViewMode, type PipelineViewMode } from '../data/kanban-esteira'
import { type DoneHistoryOutcome } from '../types'
import type { ItemInsightReaderKind, ItemInsightReaderRef } from '../types/items-flow-insights'
import { activatePairedServer, applyIncomingSnapshot, closeRoundDetail, closeTerminalPeek, copyCommand, copyTechnicalId, focusTerminal, handleImageError, hideToast, loadActivityDetail, loadDoneHistory, loadTerminalPeek, manualRefresh, measureMemory, openExternalUrl, runOpenBot, runOpenWorkspace, snoozeAlerts, toggleRoundDetail } from './actions'
import { resolveExecutionNodeIdForReader, setDrawerExecutionSelection, setDrawerExecutionView, toggleDrawerExecutionSelection } from './execution-graph'
import { closeDrawer, currentDrawerExecutionGraph, renderDrawer, resetItemInsightsLoading, toggleWorkerReport } from './item-drawer'
import { collapseBotChartsOnTabLeave, refreshRelativeTimes, render, startRelativeTicker, stopRelativeTicker } from './render'
import { applyItemBacklogAction, currentDrawerItemKey, esteiraActiveCount, isHostChipActive, isSnapshotPayload, itemOpenKey, topSshHostFilterTarget } from './shared'
import { nextEsteiraVisibilityOnToggle, panelState, saveCollapsedChatParents, saveEsteiraVisibility, saveFocusMode } from './state'
import { handleTaskChecklistToggle, toggleThreadTaskPanel } from './task-checklist'
import { patchTelemetryDom } from './telemetry-dom'

export function bindPanelEvents(): void {
  function handleBacklogActionTarget(target: HTMLElement, event: Event): boolean {
    const action = target.dataset.backlogAction
    if (!action) return false
    event.stopPropagation?.()
    panelState.kanbanMenuOpenKey = null
    const key = target.dataset.backlogKey ?? ''
    const item = key && panelState.snapshot ? panelState.snapshot.items.find((candidate) => itemOpenKey(candidate, panelState.snapshot) === key) : undefined
    if (!item) return true
    applyItemBacklogAction(item, action === 'active' ? 'active' : 'backlog')
    render()
    return true
  }

  function toggleCollapsedChatParent(rawKey: string | undefined): void {
    const key = (rawKey ?? '').trim()
    if (!key) return
    if (panelState.collapsedChatParents.has(key)) panelState.collapsedChatParents.delete(key)
    else panelState.collapsedChatParents.add(key)
    saveCollapsedChatParents(panelState.collapsedChatParents)
    render()
  }

  function toggleActivityExpanded(id: string): void {
    if (!id) return
    if (panelState.expandedActivityIds.has(id)) {
      panelState.expandedActivityIds.delete(id)
      render()
      return
    }
    panelState.expandedActivityIds.add(id)
    const event = panelState.snapshot?.activityFeed?.find((candidate) => candidate.id === id)
    const needsDetail =
      event?.hasDetail === true &&
      !event.detailText &&
      !panelState.activityDetailsCache.has(id)
    if (needsDetail) void loadActivityDetail(id)
    render()
  }

  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden' || document.hidden
    if (hidden) {
      stopRelativeTicker()
      collapseBotChartsOnTabLeave()
    } else {
      startRelativeTicker()
      refreshRelativeTimes()
    }
  })

  window.addEventListener('pagehide', () => {
    stopRelativeTicker()
    collapseBotChartsOnTabLeave()
  })

  panelState.root.addEventListener('error', handleImageError, true)

  panelState.drawer.addEventListener('error', handleImageError, true)

  const DRAG_START_BLOCK_SELECTOR =
    'button, a, input, select, textarea, code, .thread-body, [data-open-item], [data-open-bot], [data-open-workspace], [data-open-worker-workspace], [data-toggle-thread], [data-toggle-chat-parent], [data-toggle-handoff-done], [data-toggle-focus-pending], [data-toggle-focus-rest-drawer]'

  function resetBotCardDraggable(): void {
    panelState.dragArmState = resetBotDragArmState(
      panelState.root.querySelectorAll<HTMLElement>('.bot-card[data-bot-card]'),
      panelState.dragArmState
    )
  }

  function updateDragOriginAndArm(event: Event): void {
    const el = event.target as HTMLElement | null
    panelState.dragOriginBlocked = Boolean(el?.closest(DRAG_START_BLOCK_SELECTOR)) || panelState.botOrderMode !== 'manual'
    resetBotCardDraggable()
    panelState.dragArmState = armBotCardFromTarget(event.target, panelState.botOrderMode !== 'manual')
  }

  function clearDragClasses(): void {
    panelState.currentDropTargetId = null
    for (const el of panelState.root.querySelectorAll('.bot-card.dragging, .bot-card.drop-target, .bot-card.drop-before, .bot-card.drop-after')) {
      el.classList.remove('dragging', 'drop-target', 'drop-before', 'drop-after')
    }
  }

  function orderedAllBotIds(): string[] {
    if (!panelState.snapshot) return []
    return applyBotOrder(panelState.snapshot.bots, panelState.customBotOrder).map((bot) => bot.id)
  }

  panelState.root.addEventListener('pointerdown', updateDragOriginAndArm)

  panelState.root.addEventListener('mousedown', updateDragOriginAndArm)

  for (const releaseEvent of ['mouseup', 'pointerup', 'pointercancel'] as const) {
    document.addEventListener(releaseEvent, resetBotCardDraggable)
  }

  panelState.root.addEventListener('dragstart', (event) => {
    const target = event.target as HTMLElement | null
    const card = target?.closest<HTMLElement>('.bot-card[data-bot-card]')
    if (!card) return
    const botId = card.dataset.botCard ?? ''
    const blocked =
      panelState.dragOriginBlocked ||
      panelState.botOrderMode !== 'manual' ||
      Boolean(target?.closest(DRAG_START_BLOCK_SELECTOR))
    if (
      !canStartBotDrag(
        card as unknown as BotDragCardLike,
        panelState.dragArmState,
        botId,
        blocked
      )
    ) {
      event.preventDefault()
      resetBotCardDraggable()
      return
    }
    panelState.draggingBotId = botId
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', botId)
    }
    requestAnimationFrame(() => {
      if (panelState.draggingBotId === botId) card.classList.add('dragging')
    })
  })

  panelState.root.addEventListener('dragover', (event) => {
    if (!panelState.draggingBotId) return
    const targetCard = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '.bot-card[data-bot-card]'
    )
    const targetId = targetCard?.dataset.botCard ?? ''
    if (!targetCard || !targetId || targetId === panelState.draggingBotId) {
      if (panelState.currentDropTargetId !== null) {
        panelState.currentDropTargetId = null
        for (const el of panelState.root.querySelectorAll('.bot-card.drop-target, .bot-card.drop-before, .bot-card.drop-after')) {
          el.classList.remove('drop-target', 'drop-before', 'drop-after')
        }
      }
      return
    }
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    if (panelState.currentDropTargetId === targetId) return
    for (const el of panelState.root.querySelectorAll('.bot-card.drop-target, .bot-card.drop-before, .bot-card.drop-after')) {
      el.classList.remove('drop-target', 'drop-before', 'drop-after')
    }
    panelState.currentDropTargetId = targetId
    const side = resolveDropSide(orderedAllBotIds(), panelState.draggingBotId, targetId)
    targetCard.classList.add('drop-target')
    if (side) targetCard.classList.add(`drop-${side}`)
  })

  panelState.root.addEventListener('drop', (event) => {
    if (panelState.botOrderMode !== 'manual') {
      panelState.draggingBotId = null
      panelState.dragOriginBlocked = false
      resetBotCardDraggable()
      clearDragClasses()
      return
    }
    if (!panelState.draggingBotId && !event.dataTransfer?.getData('text/plain')) return
    const targetCard = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '.bot-card[data-bot-card]'
    )
    const targetId = targetCard?.dataset.botCard ?? ''
    const draggedId = panelState.draggingBotId ?? event.dataTransfer?.getData('text/plain') ?? ''
    event.preventDefault()
    panelState.draggingBotId = null
    panelState.dragOriginBlocked = false
    resetBotCardDraggable()
    clearDragClasses()
    if (!panelState.snapshot || !draggedId || !targetId || draggedId === targetId) return
    panelState.customBotOrder = reorderBotIds(orderedAllBotIds(), draggedId, targetId)
    saveBotOrder(panelState.customBotOrder, undefined, panelState.botOrderMode)
    panelState.lastDragEndAt = Date.now()
    if (panelState.pendingSnapshot) {
      const pending = panelState.pendingSnapshot
      panelState.pendingSnapshot = null
      if (applyIncomingSnapshot(pending)) render()
    }
  })

  panelState.root.addEventListener('dragend', () => {
    panelState.draggingBotId = null
    panelState.dragOriginBlocked = false
    resetBotCardDraggable()
    panelState.lastDragEndAt = Date.now()
    clearDragClasses()
    if (panelState.pendingSnapshot) {
      const pending = panelState.pendingSnapshot
      panelState.pendingSnapshot = null
      if (applyIncomingSnapshot(pending)) render()
    }
  })

  function closestElementFromTarget(
    target: EventTarget | null,
    selector: string
  ): HTMLElement | null {
    const candidate = target as (HTMLElement & { closest?: (query: string) => Element | null }) | null
    if (!candidate || typeof candidate.closest !== 'function') return null
    return (candidate.closest(selector) as HTMLElement | null) ?? null
  }

  function closeKanbanMenuIfOutside(target: EventTarget | null): void {
    if (panelState.kanbanMenuOpenKey === null) return
    if (closestElementFromTarget(target, '.kb-menu-wrap')) return
    panelState.kanbanMenuOpenKey = null
    render()
  }

  /** Hover na pílula de handoff destaca os dois cards de bot envolvidos (origem e destino). */
  function updateHandoffHighlight(target: EventTarget | null): void {
    const pill = closestElementFromTarget(target, '[data-handoff-from]')
    const related = handoffRelatedBotIds({
      fromBotId: pill?.dataset.handoffFrom ?? '',
      toBotId: pill?.dataset.handoffTo ?? ''
    })
    for (const card of panelState.root.querySelectorAll<HTMLElement>('.bot-card[data-bot-card]')) {
      const botId = card.dataset.botCard ?? ''
      card.classList.toggle('handoff-highlight', related.includes(botId))
    }
  }

  panelState.root.addEventListener('mouseover', (event) => updateHandoffHighlight(event.target))

  panelState.root.addEventListener('mouseout', (event) =>
    updateHandoffHighlight((event as MouseEvent).relatedTarget ?? null)
  )

  panelState.root.addEventListener('keydown', (event) => {
    const key = (event as KeyboardEvent).key
    const isSpace = key === ' ' || key === 'Spacebar' || key === 'Space'
    if (key !== 'Enter' && !isSpace) return
    const roundTrigger = closestElementFromTarget(event.target, '[data-round-detail-trigger]')
    if (roundTrigger) {
      event.preventDefault?.()
      event.stopPropagation?.()
      void toggleRoundDetail(roundTrigger)
      return
    }
    const backlogAction = closestElementFromTarget(event.target, '[data-backlog-action]')
    if (backlogAction) return
    const kbMenuToggle = closestElementFromTarget(event.target, '[data-toggle-kb-menu]')
    if (kbMenuToggle) return
    const activityToggle = closestElementFromTarget(event.target, '[data-toggle-activity]')
    if (activityToggle) {
      if (isSpace) event.preventDefault()
      toggleActivityExpanded(activityToggle.dataset.toggleActivity ?? '')
      return
    }
    const target = closestElementFromTarget(event.target, '[data-open-item]')
    const openItem = target?.dataset.openItem
    if (!target || !openItem) return
    // Botões/links nativos já disparam click no Enter: só deixa o clique abrir uma vez.
    const nativeInteractive = Boolean(target.closest('button, a'))
    if (key === 'Enter' && nativeInteractive) return
    if (isSpace) event.preventDefault()
    panelState.selectedItem = openItem
    panelState.selectedDoneItem = null
    panelState.openWorkerReport = null
    setDrawerExecutionSelection(null)
    resetItemInsightsLoading()
    panelState.descriptionExpanded = false
    panelState.drawerMenuOpen = false
    renderDrawer()
  })

  const SYS_POPOVER_CLOSED = false

  function closeSysPopover(): void {
    if (!panelState.sysPopoverOpen) return
    panelState.sysPopoverOpen = SYS_POPOVER_CLOSED
    render()
  }

  document.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key !== 'Escape') return
    if (panelState.drawerMenuOpen) {
      panelState.drawerMenuOpen = false
      renderDrawer()
      return
    }
    if (panelState.kanbanMenuOpenKey !== null) {
      panelState.kanbanMenuOpenKey = null
      render()
      return
    }
    if (panelState.sysPopoverOpen) {
      closeSysPopover()
    }
    if (panelState.selectedItem !== null || panelState.selectedDoneItem !== null) closeDrawer()
  })

  document.addEventListener('click', (event) => {
    closeKanbanMenuIfOutside(event.target)
    if (!panelState.drawerMenuOpen) return
    const menuTarget = closestElementFromTarget(event.target, '.inspector-menu-wrap')
    if (menuTarget) return
    panelState.drawerMenuOpen = false
    renderDrawer()
  })

  document.addEventListener('click', (event) => {
    if (!panelState.sysPopoverOpen) return
    const sysTarget = closestElementFromTarget(
      event.target,
      '#tac-sys-popover, .sys-popover, [data-toggle-sys]'
    )
    if (sysTarget) return
    panelState.sysPopoverOpen = SYS_POPOVER_CLOSED
    render()
  })

  panelState.root.addEventListener('click', (event) => {
    const checklistToggle = closestElementFromTarget(event.target, '[data-task-checklist-toggle]')
    if (checklistToggle) {
      handleTaskChecklistToggle(checklistToggle, event)
      return
    }
    const roundClose = closestElementFromTarget(event.target, '[data-round-detail-close]')
    if (roundClose) {
      event.stopPropagation?.()
      closeRoundDetail(roundClose.dataset.roundDetailClose ?? '')
      return
    }
    const roundTrigger = closestElementFromTarget(event.target, '[data-round-detail-trigger]')
    if (roundTrigger) {
      event.stopPropagation?.()
      void toggleRoundDetail(roundTrigger)
      return
    }
    const chatParentToggle = closestElementFromTarget(event.target, '[data-toggle-chat-parent]')
    if (chatParentToggle) {
      event.stopPropagation?.()
      toggleCollapsedChatParent(chatParentToggle.dataset.toggleChatParent)
      return
    }
    const handoffDoneToggle = closestElementFromTarget(event.target, '[data-toggle-handoff-done]')
    if (handoffDoneToggle) {
      event.stopPropagation?.()
      const key = (handoffDoneToggle.dataset.toggleHandoffDone ?? '').trim()
      if (key) {
        if (panelState.expandedHandoffDone.has(key)) panelState.expandedHandoffDone.delete(key)
        else panelState.expandedHandoffDone.add(key)
        render()
      }
      return
    }
    const chatParentZone = closestElementFromTarget(event.target, '[data-chat-parent-toggle-zone]')
    if (chatParentZone) {
      const interactive = closestElementFromTarget(
        event.target,
        'button, a, input, select, textarea, [data-open-bot], [data-open-origin-chat], [data-toggle-thread-chart], [data-toggle-task-checklist]'
      )
      if (!interactive) {
        event.stopPropagation?.()
        toggleCollapsedChatParent(chatParentZone.dataset.chatParentToggleZone)
        return
      }
    }
    if (Date.now() - panelState.lastDragEndAt < 150) return
    const pendingRow = closestElementFromTarget(event.target, '[data-focus-pending-row]')
    if (pendingRow) {
      const interactive = closestElementFromTarget(
        event.target,
        'button, a, input, select, textarea, [data-open-bot], [data-open-item], [data-select-bot], [data-toggle-focus-pending]'
      )
      if (!interactive) {
        event.stopPropagation?.()
        const pendingBotId = pendingRow.dataset.focusPendingRow ?? ''
        if (pendingBotId) {
          if (panelState.expandedFocusPendingBots.has(pendingBotId)) {
            panelState.expandedFocusPendingBots.delete(pendingBotId)
          } else {
            panelState.expandedFocusPendingBots.add(pendingBotId)
          }
          render()
        }
        return
      }
    }
    const target = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-filter],[data-quick],[data-host-filter],[data-host-chip],[data-bot-filter],[data-clear-bot],[data-clear-state],[data-reset-bot-order],[data-bot-order-mode],[data-toggle-focus-mode],[data-toggle-focus-pending],[data-toggle-focus-rest-drawer],[data-toggle-filters],[data-toggle-esteira],[data-toggle-idle-bot],[data-bot-chart-toggle],[data-thread-chart-toggle],[data-toggle-thread-chart],[data-toggle-thread-tasks],[data-bot-home-collapse-toggle],[data-bot-recent-collapse-toggle],[data-bot-delegation-toggle],[data-toggle-empty-belt],[data-belt-backlog-shortcut],[data-select-bot],[data-refresh],[data-toggle-sys],[data-measure-mem],[data-open-item],[data-open-done-item],[data-open-external],[data-open-bot],[data-open-workspace],[data-open-worker-workspace],[data-copy-command],[data-copy-text],[data-copy-dispatch-id],[data-dismiss-toast],[data-toggle-thread],[data-activate-paired],[data-peek-terminal],[data-focus-terminal],[data-close-peek],[data-items-tab],[data-pipe-view],[data-activity-filter],[data-toggle-activity],[data-toggle-tool-log],[data-history-window],[data-history-outcome],[data-refresh-history],[data-alerts-snooze],[data-backlog-action],[data-toggle-kb-menu],[data-kb-menu]'
    )
    if (!target) return
    if (target.dataset.backlogAction !== undefined) {
      handleBacklogActionTarget(target, event)
      return
    }
    if (target.dataset.toggleThreadTasks) {
      toggleThreadTaskPanel(target.dataset.toggleThreadTasks, event)
      render()
      return
    }
    if (target.dataset.toggleKbMenu !== undefined) {
      event.stopPropagation?.()
      const key = target.dataset.toggleKbMenu
      panelState.kanbanMenuOpenKey = panelState.kanbanMenuOpenKey === key ? null : key
      render()
      return
    }
    if (target.hasAttribute('data-kb-menu')) {
      event.stopPropagation?.()
      return
    }
    if (target.dataset.peekTerminal !== undefined) {
      void loadTerminalPeek(target.dataset.peekTerminal, target.dataset.peekHost ?? null)
      return
    }
    if (target.dataset.focusTerminal) {
      const peekEl = target.closest<HTMLElement>('.terminal-peek')
      const workspaceId = peekEl?.dataset.peekWorkspace ?? ''
      const state = workspaceId ? panelState.openTerminalPeeks.get(workspaceId) : undefined
      void focusTerminal(
        target.dataset.focusTerminal,
        workspaceId || (state?.workspaceId ?? ''),
        state?.hostId ?? null
      )
      return
    }
    if (target.dataset.closePeek !== undefined) {
      closeTerminalPeek(target.dataset.closePeek)
      return
    }
    if (target.hasAttribute('data-toggle-focus-mode')) {
      panelState.focusMode = !panelState.focusMode
      if (!panelState.focusMode) {
        panelState.expandedFocusPendingBots.clear()
        panelState.focusRestDrawerOpen = false
      }
      saveFocusMode(panelState.focusMode)
      render()
      return
    }
    if (target.dataset.toggleFocusPending !== undefined) {
      const pendingBotId = target.dataset.toggleFocusPending
      if (pendingBotId) {
        if (panelState.expandedFocusPendingBots.has(pendingBotId)) {
          panelState.expandedFocusPendingBots.delete(pendingBotId)
        } else {
          panelState.expandedFocusPendingBots.add(pendingBotId)
        }
        render()
      }
      return
    }
    if (target.hasAttribute('data-toggle-focus-rest-drawer')) {
      panelState.focusRestDrawerOpen = !panelState.focusRestDrawerOpen
      render()
      return
    }
    if (target.hasAttribute('data-toggle-filters')) {
      panelState.filtersDrawerOpen = !panelState.filtersDrawerOpen
      render()
      return
    }
    if (target.hasAttribute('data-toggle-esteira')) {
      const activeCount = panelState.snapshot ? esteiraActiveCount(panelState.snapshot) : 0
      const next = nextEsteiraVisibilityOnToggle(activeCount, panelState.esteiraVisibility)
      panelState.esteiraVisibility = next
      saveEsteiraVisibility(next)
      render()
      return
    }
    if (target.dataset.toggleIdleBot) {
      const botId = target.dataset.toggleIdleBot
      if (panelState.expandedIdleBots.has(botId)) panelState.expandedIdleBots.delete(botId)
      else panelState.expandedIdleBots.add(botId)
      render()
      return
    }
    if (target.dataset.botChartToggle) {
      const botId = target.dataset.botChartToggle
      if (panelState.expandedBotCharts.has(botId)) panelState.expandedBotCharts.delete(botId)
      else panelState.expandedBotCharts.add(botId)
      render()
      return
    }
    if (target.dataset.threadChartToggle) {
      const dispatchId = target.dataset.threadChartToggle
      if (panelState.expandedThreadCharts.has(dispatchId)) panelState.expandedThreadCharts.delete(dispatchId)
      else panelState.expandedThreadCharts.add(dispatchId)
      render()
      return
    }
    if (target.dataset.toggleThreadChart) {
      event.preventDefault?.()
      event.stopPropagation?.()
      const dispatchId = target.dataset.toggleThreadChart
      if (panelState.expandedThreadCharts.has(dispatchId)) panelState.expandedThreadCharts.delete(dispatchId)
      else panelState.expandedThreadCharts.add(dispatchId)
      render()
      return
    }
    if (target.dataset.botHomeCollapseToggle) {
      const botId = target.dataset.botHomeCollapseToggle
      if (panelState.expandedIdleHomes.has(botId)) panelState.expandedIdleHomes.delete(botId)
      else panelState.expandedIdleHomes.add(botId)
      render()
      return
    }
    if (target.dataset.botRecentCollapseToggle) {
      const botId = target.dataset.botRecentCollapseToggle
      if (panelState.expandedBotRecent.has(botId)) panelState.expandedBotRecent.delete(botId)
      else panelState.expandedBotRecent.add(botId)
      render()
      return
    }
    if (target.dataset.botDelegationToggle) {
      const botId = target.dataset.botDelegationToggle
      if (panelState.expandedBotDelegations.has(botId)) panelState.expandedBotDelegations.delete(botId)
      else panelState.expandedBotDelegations.add(botId)
      render()
      return
    }
    if (target.hasAttribute('data-toggle-empty-belt')) {
      panelState.beltExpandedEmpty = !panelState.beltExpandedEmpty
      render()
      return
    }
    if (target.hasAttribute('data-belt-backlog-shortcut')) {
      panelState.itemsTab = 'backlog'
      panelState.beltExpandedEmpty = false
      panelState.kanbanMenuOpenKey = null
      render()
      return
    }
    if (target.dataset.pipeView) {
      const rawView = target.dataset.pipeView
      const next: PipelineViewMode =
        rawView === 'kanban' ? 'kanban' : rawView === 'activity' ? 'activity' : 'list'
      if (next !== panelState.pipelineViewMode) {
        panelState.pipelineViewMode = next
        panelState.beltExpandedEmpty = false
        panelState.kanbanMenuOpenKey = null
        savePipelineViewMode(next)
        render()
      }
      return
    }
    if (target.dataset.activityFilter) {
      const next = normalizeActivityFilter(target.dataset.activityFilter)
      if (next !== panelState.activityFilter) {
        panelState.activityFilter = next
        saveActivityFilter(next)
        render()
      }
      return
    }
    if (target.dataset.toggleToolLog) {
      const key = target.dataset.toggleToolLog
      if (panelState.expandedToolLogs.has(key)) panelState.expandedToolLogs.delete(key)
      else panelState.expandedToolLogs.add(key)
      render()
      return
    }
    if (target.dataset.itemsTab) {
      const nextTab: 'active' | 'backlog' | 'completed' =
        target.dataset.itemsTab === 'completed'
          ? 'completed'
          : target.dataset.itemsTab === 'backlog'
            ? 'backlog'
            : 'active'
      panelState.itemsTab = nextTab
      panelState.beltExpandedEmpty = false
      panelState.kanbanMenuOpenKey = null
      if (nextTab === 'completed') {
        panelState.doneHistoryWindow = normalizeDoneHistoryWindow(panelState.doneHistoryWindow)
      }
      if (nextTab === 'completed' && panelState.doneHistoryLoadedWindow !== panelState.doneHistoryWindow) {
        void loadDoneHistory(false)
      } else {
        render()
      }
      return
    }
    if (target.dataset.historyWindow) {
      const nextWindow = normalizeDoneHistoryWindow(target.dataset.historyWindow)
      if (nextWindow !== panelState.doneHistoryWindow) {
        panelState.doneHistoryWindow = nextWindow
        void loadDoneHistory(false)
      }
      return
    }
    if (target.dataset.historyOutcome) {
      const nextOutcome = target.dataset.historyOutcome as DoneHistoryOutcome
      panelState.doneHistoryOutcome = panelState.doneHistoryOutcome === nextOutcome ? 'all' : nextOutcome
      render()
      return
    }
    if (target.dataset.refreshHistory) {
      void loadDoneHistory(true)
      return
    }
    if (target.dataset.alertsSnooze !== undefined) {
      void snoozeAlerts(Number(target.dataset.alertsSnooze) || 0)
      return
    }
    if (target.dataset.activatePaired) {
      void activatePairedServer(
        target.dataset.activatePaired,
        target.dataset.pairedName ?? target.dataset.activatePaired
      )
      return
    }
    if (target.dataset.botOrderMode) {
      const next: BotOrderMode = target.dataset.botOrderMode === 'manual' ? 'manual' : 'activity'
      if (next !== panelState.botOrderMode) {
        panelState.botOrderMode = next
        panelState.botsGridHovered = false
        panelState.frozenBotOrderIds = null
        saveBotOrderMode(next)
        render()
      }
      return
    }
    if (target.hasAttribute('data-toggle-sys')) {
      panelState.sysPopoverOpen = !panelState.sysPopoverOpen
      render()
      return
    }
    if (target.hasAttribute('data-measure-mem')) {
      void measureMemory()
      return
    }
    if (target.dataset.toggleThread) {
      event.preventDefault?.()
      event.stopPropagation?.()
      const id = target.dataset.toggleThread
      if (panelState.expandedThreads.has(id)) panelState.expandedThreads.delete(id)
      else panelState.expandedThreads.add(id)
      render()
      return
    }
    if (target.dataset.toggleActivity !== undefined) {
      event.stopPropagation?.()
      toggleActivityExpanded(target.dataset.toggleActivity)
      return
    }
    if (target.dataset.openBot) {
      event.preventDefault?.()
      event.stopPropagation?.()
      void runOpenBot(target)
      return
    }
    if (target.dataset.openWorkspace !== undefined && target.dataset.openWorkspace !== null && target.hasAttribute('data-open-workspace')) {
      event.preventDefault?.()
      event.stopPropagation?.()
      void runOpenWorkspace(target)
      return
    }
    if (target.dataset.openWorkerWorkspace !== undefined && target.hasAttribute('data-open-worker-workspace')) {
      event.preventDefault?.()
      event.stopPropagation?.()
      void runOpenWorkspace(target)
      return
    }
    if (target.dataset.copyDispatchId) {
      event.preventDefault?.()
      event.stopPropagation?.()
      void copyTechnicalId(target, target.dataset.copyDispatchId)
      return
    }
    if (target.dataset.copyCommand || target.dataset.copyText) {
      void copyCommand(target.dataset.copyText ?? target.dataset.copyCommand ?? '')
      return
    }
    if (target.hasAttribute('data-dismiss-toast')) {
      hideToast()
      return
    }
    if (target.dataset.refresh) {
      void manualRefresh()
      return
    }
    if (target.hasAttribute('data-clear-state')) {
      panelState.botStateFilter = 'all'
      panelState.quickFilter = 'all'
      panelState.engineFilter = 'all'
      panelState.hostFilter = HOST_FILTER_ALL
      panelState.selectedBotId = null
      render()
      return
    }
    if (target.hasAttribute('data-clear-bot')) {
      panelState.selectedBotId = null
      render()
      return
    }
    if (target.hasAttribute('data-reset-bot-order')) {
      panelState.customBotOrder = []
      clearSavedBotOrder()
      saveBotOrderMode(panelState.botOrderMode)
      render()
      return
    }
    if (target.dataset.hostChip) {
      const key =
        target.dataset.hostChip === 'local' ? HOST_FILTER_LOCAL : topSshHostFilterTarget(panelState.snapshot)
      const active =
        target.dataset.hostChip === 'local' ? panelState.hostFilter === HOST_FILTER_LOCAL : isHostChipActive('ssh')
      panelState.hostFilter = active ? HOST_FILTER_ALL : key
      render()
      return
    }
    if (target.dataset.hostFilter !== undefined) {
      const next = normalizeHostFilterValue(target.dataset.hostFilter)
      panelState.hostFilter = next === HOST_FILTER_ALL || panelState.hostFilter === next ? HOST_FILTER_ALL : next
      render()
      return
    }
    if (target.dataset.botFilter) {
      const next = target.dataset.botFilter as BotStateFilter
      panelState.botStateFilter = next === 'all' || panelState.botStateFilter === next ? 'all' : next
      render()
      return
    }
    if (target.dataset.filter) {
      const next = target.dataset.filter as typeof panelState.engineFilter
      if (next === 'all') {
        panelState.engineFilter = 'all'
        panelState.quickFilter = 'all'
        panelState.botStateFilter = 'all'
        panelState.hostFilter = HOST_FILTER_ALL
        panelState.selectedBotId = null
      } else {
        panelState.engineFilter = panelState.engineFilter === next ? 'all' : next
      }
      render()
    } else if (target.dataset.quick) {
      const next = target.dataset.quick as typeof panelState.quickFilter
      const activating = panelState.quickFilter !== next
      panelState.quickFilter = activating ? next : 'all'
      if (activating && next === 'needs') {
        panelState.esteiraVisibility = 'open'
        saveEsteiraVisibility('open')
        panelState.itemsTab = 'active'
      }
      render()
      if (activating && next === 'needs') {
        const esteiraEl =
          typeof panelState.root.querySelector === 'function'
            ? panelState.root.querySelector<HTMLElement>('#tac-esteira')
            : null
        if (typeof esteiraEl?.scrollIntoView === 'function') {
          esteiraEl.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }
    } else if (target.dataset.selectBot) {
      const botId = target.dataset.selectBot
      panelState.selectedBotId = panelState.selectedBotId === botId ? null : botId
      render()
    } else if (target.dataset.openDoneItem) {
      const doneKey = target.dataset.openDoneItem
      const doneItem = panelState.doneHistoryItems.find((entry) => entry.key === doneKey)
      if (doneItem) {
        panelState.selectedItem = null
        panelState.selectedDoneItem = doneItem
        panelState.openWorkerReport = null
        setDrawerExecutionSelection(null)
        resetItemInsightsLoading()
        panelState.descriptionExpanded = false
        panelState.drawerMenuOpen = false
        renderDrawer()
      }
    } else if (target.dataset.openItem) {
      event.preventDefault?.()
      event.stopPropagation?.()
      panelState.kanbanMenuOpenKey = null
      panelState.selectedItem = target.dataset.openItem
      panelState.selectedDoneItem = null
      panelState.openWorkerReport = null
      setDrawerExecutionSelection(null)
      resetItemInsightsLoading()
      panelState.descriptionExpanded = false
      panelState.drawerMenuOpen = false
      renderDrawer()
    } else if (target.dataset.openExternal) {
      openExternalUrl(target.dataset.openExternal)
    }
  })

  function readerKindFromDataset(raw: string | undefined): ItemInsightReaderKind {
    return raw === 'handoff' || raw === 'principal' || raw === 'validator' ? raw : 'worker'
  }

  function focusExecutionNodeFromAuditBadge(target: HTMLElement): void {
    const graph = currentDrawerExecutionGraph()
    if (!graph || graph.nodes.length === 0) return
    const focusAttr = (target.dataset.auditFocusNode ?? '').trim()
    const botToken = (target.dataset.auditReaderBot ?? '').trim()
    const botName = (target.dataset.auditReaderBotName ?? '').trim()
    const ref: ItemInsightReaderRef = {
      label: (target.dataset.auditReaderLabel ?? '').trim(),
      kind: readerKindFromDataset(target.dataset.auditReaderKind),
      ...(focusAttr ? { nodeId: focusAttr } : {}),
      ...(target.dataset.auditReaderDispatch
        ? { dispatchId: target.dataset.auditReaderDispatch }
        : {}),
      ...(target.dataset.auditReaderSession
        ? { sessionId: target.dataset.auditReaderSession }
        : {}),
      ...(botToken ? { botId: botToken } : {}),
      ...(botToken || botName ? { botName: botName || botToken } : {})
    }
    const nodeId = resolveExecutionNodeIdForReader(graph, ref)
    if (!nodeId) return
    if (panelState.execGraphView === 'list') setDrawerExecutionView('graph')
    setDrawerExecutionSelection(nodeId)
    renderDrawer()
    const inspectorEl = panelState.drawer.querySelector?.('.exec-inspector') as
      | HTMLElement
      | null
      | undefined
    inspectorEl?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
  }

  panelState.drawer.addEventListener('click', (event) => {
    const checklistToggle = closestElementFromTarget(event.target, '[data-task-checklist-toggle]')
    if (checklistToggle) {
      handleTaskChecklistToggle(checklistToggle, event)
      return
    }
    const roundClose = closestElementFromTarget(event.target, '[data-round-detail-close]')
    if (roundClose) {
      event.stopPropagation?.()
      closeRoundDetail(roundClose.dataset.roundDetailClose ?? '')
      return
    }
    const roundTrigger = closestElementFromTarget(event.target, '[data-round-detail-trigger]')
    if (roundTrigger) {
      event.stopPropagation?.()
      void toggleRoundDetail(roundTrigger)
      return
    }
    const target = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-close-drawer],[data-open-external],[data-open-bot],[data-open-workspace],[data-copy-command],[data-copy-text],[data-copy-dispatch-id],[data-toggle-description],[data-toggle-drawer-done],[data-toggle-drawer-audit],[data-toggle-worker-report],[data-close-worker-report],[data-backlog-action],[data-toggle-drawer-menu],[data-exec-view],[data-close-exec-inspector],[data-audit-focus-node],[data-exec-graph-node],[data-exec-node-id],[data-exec-gantt-row]'
    )
    if (!target) return
    if (target.dataset.execView !== undefined) {
      event.stopPropagation?.()
      setDrawerExecutionView(target.dataset.execView === 'list' ? 'list' : 'graph')
      renderDrawer()
      return
    }
    if (target.hasAttribute('data-close-exec-inspector')) {
      event.stopPropagation?.()
      setDrawerExecutionSelection(null)
      renderDrawer()
      return
    }
    if (target.hasAttribute('data-audit-focus-node')) {
      event.stopPropagation?.()
      focusExecutionNodeFromAuditBadge(target)
      return
    }
    const graphNodeId =
      target.dataset.execGraphNode ?? target.dataset.execNodeId ?? target.dataset.execGanttRow
    if (graphNodeId !== undefined) {
      event.stopPropagation?.()
      toggleDrawerExecutionSelection(graphNodeId)
      renderDrawer()
      return
    }
    if (target.dataset.toggleDrawerDone !== undefined) {
      event.stopPropagation?.()
      const key = currentDrawerItemKey()
      if (!key) return
      if (panelState.expandedDrawerDone.has(key)) panelState.expandedDrawerDone.delete(key)
      else panelState.expandedDrawerDone.add(key)
      renderDrawer()
      return
    }
    if (target.dataset.toggleDrawerAudit !== undefined) {
      event.stopPropagation?.()
      const key = currentDrawerItemKey()
      if (!key) return
      if (panelState.collapsedDrawerAudit.has(key)) panelState.collapsedDrawerAudit.delete(key)
      else panelState.collapsedDrawerAudit.add(key)
      renderDrawer()
      return
    }
    if (target.dataset.toggleDrawerMenu !== undefined) {
      event.stopPropagation?.()
      panelState.drawerMenuOpen = !panelState.drawerMenuOpen
      renderDrawer()
      return
    }
    if (target.dataset.backlogAction !== undefined) {
      panelState.drawerMenuOpen = false
      handleBacklogActionTarget(target, event)
      return
    }
    if (target.dataset.toggleDescription) {
      panelState.descriptionExpanded = !panelState.descriptionExpanded
      renderDrawer()
    } else if (target.dataset.toggleWorkerReport) {
      event.stopPropagation?.()
      toggleWorkerReport(target.dataset.toggleWorkerReport)
    } else if (target.hasAttribute('data-close-worker-report')) {
      event.stopPropagation?.()
      panelState.openWorkerReport = null
      renderDrawer()
    } else if (target.dataset.closeDrawer) closeDrawer()
    else if (target.dataset.openBot) void runOpenBot(target)
    else if (target.hasAttribute('data-open-workspace')) void runOpenWorkspace(target)
    else if (target.dataset.copyDispatchId) {
      event.stopPropagation?.()
      void copyTechnicalId(target, target.dataset.copyDispatchId)
    } else if (target.dataset.copyCommand || target.dataset.copyText) {
      void copyCommand(target.dataset.copyText ?? target.dataset.copyCommand ?? '')
    } else if (target.dataset.openExternal) {
      openExternalUrl(target.dataset.openExternal)
    }
  })

  panelState.drawer.addEventListener('keydown', (event) => {
    const key = (event as KeyboardEvent).key
    const isSpace = key === ' ' || key === 'Spacebar' || key === 'Space'
    if (key !== 'Enter' && !isSpace) return
    const roundTrigger = closestElementFromTarget(event.target, '[data-round-detail-trigger]')
    if (roundTrigger) {
      event.preventDefault?.()
      event.stopPropagation?.()
      void toggleRoundDetail(roundTrigger)
      return
    }
    const node = closestElementFromTarget(
      event.target,
      '[data-exec-graph-node],[data-exec-node-id],[data-exec-gantt-row]'
    )
    if (!node) return
    event.preventDefault?.()
    event.stopPropagation?.()
    const nodeId =
      node.dataset.execGraphNode ?? node.dataset.execNodeId ?? node.dataset.execGanttRow ?? ''
    toggleDrawerExecutionSelection(nodeId)
    renderDrawer()
  })

  panelState.backdrop.addEventListener('click', closeDrawer)

  orca.on('theme', () => {
    // As variáveis --orca-* mudam in place; nada a repintar manualmente.
  })

  orca.plugin.on('snapshot', (payload) => {
    if (!isSnapshotPayload(payload)) return
    if (panelState.draggingBotId !== null) {
      if (!panelState.pendingSnapshot || payload.revision >= panelState.pendingSnapshot.revision) panelState.pendingSnapshot = payload
      return
    }
    const snapshot = payload
    const previousRevision = panelState.snapshot?.revision
    if (!applyIncomingSnapshot(snapshot)) return
    panelState.hostFilter = sanitizeHostFilter(panelState.hostFilter, payload.bots)
    if (previousRevision !== undefined && snapshot.revision === previousRevision) {
      if (panelState.snapshot) patchTelemetryDom(panelState.snapshot)
      startRelativeTicker()
      return
    }
    render()
    startRelativeTicker()
  })

}
