import { patchContainerHtml } from '../data/dom-patch'
import { doneHistoryItemToDrawerItem } from '../data/done-history'
import type { ExecutionGraph } from '../data/execution-graph'
import { translatePanelDomToEnglish, type PanelStrings } from '../data/i18n'
import { renderItemInsightsHtml } from '../data/item-insights-view'
import { buildPrCiContext, classifyItemPrCi, prChecksUrlFor, resolveItemPrChecksDisplay } from '../data/pr-ci-filters'
import { friendlyDispatchLabel, humanizeDispatchText, type WorkerOrdinalIndex } from '../data/subcard-view'
import { taskChecklistKey } from '../data/task-checklist-view'
import { itemTelemetryState } from '../data/usage-format'
import { formatBrasiliaDateTime, formatUtcTimesToBrasilia, hostDisplayOfBot, hostKindOf, isRedundantNextStep, prLabelForItem } from '../data/view-helpers'
import { renderWorkerReportHtml } from '../data/worker-report-view'
import { type BotNode, type ItemDetailsPayload, type ItemDetailsResponse, type ItemInsights, type ItemInsightsInput, type ItemTimelineNode, type ItemUsage, type TaskFlowItem, type WorkerReportDetails, type WorkerReportInput } from '../types'
import { descriptionBlock, descriptionHeading, descriptionOriginBadge, dispatchNodeFor, drawerDoneBlockHtml, drawerExecutions, drawerFooter, drawerMetaCell, drawerNextBannerHtml, drawerOperationalStatusHtml, drawerParticipantsFor, drawerParticipantsHtml, drawerPrChecksPillHtml, drawerStageIndex, drawerStageStepperHtml, drawerTelemetryBadgeHtml, hydrateDrawerSnapshotAvatars, itemTimeValueHtml, itemTokensValueHtml, originBadgeHtml, ownerDisplayHtml, resolveDrawerPr, sessionValueHtml } from './item-drawer-parts'
import { buildDrawerExecutionGraph } from './execution-graph'
import { activePanelLocale, backlogActionButtonHtml, backlogDecisionOfItem, cleanBranchRef, currentDrawerItem, currentDrawerItemKey, currentWorkerOrdinalIndexForItem, effectiveItem, esc, hostPill, itemOpenKey, panelStrings, workerHostKind } from './shared'
import { isTerminalItemStatus, panelState } from './state'
import { drawerTaskGroupsSlotHtml, itemTaskChecklist, taskChecklistSlotHtml } from './task-checklist'
import { findActiveWorkerForDispatch, findActiveWorkerForItem } from './worker-lookup'

export const ITEM_INSIGHTS_TTL_MS = 20_000

export interface ItemInsightsCacheEntry {
  fetchedAtMs: number
  updatedAtMs?: number
  data: ItemInsights
}

export function workerReportInputFor(
  item: TaskFlowItem,
  dispatchId: string,
  ownerBot: BotNode | undefined,
  ordinals: WorkerOrdinalIndex,
  node?: ItemTimelineNode
): WorkerReportInput {
  const activeWorker = findActiveWorkerForDispatch(dispatchId, ownerBot)
  const executionActive = Boolean(activeWorker)
  const usage = item.usage?.dispatches?.[dispatchId]
  const workspaceId =
    activeWorker?.workspaceId ?? node?.workspaceId ?? item.linkedWorkspaceId
  const branch =
    activeWorker?.worktreeBranch ?? node?.worktreeBranch ?? item.linkedWorkspaceBranch
  const identityKey =
    activeWorker?.worktreeIdentityKey ?? node?.worktreeIdentityKey ?? item.linkedWorkspaceIdentityKey
  const hostId = activeWorker?.hostId ?? node?.hostId ?? item.linkedWorkspaceHostId
  const prUrl = node?.prUrl ?? item.linkedPrUrl
  const prLabel = prLabelForItem(item)
  const title = node?.taskTitle ?? usage?.taskTitle
  const modelLabel = node?.modelLabel ?? activeWorker?.modelLabel
  const status = usage?.workerState ?? usage?.dockState ?? node?.badge
  const startedAtMs =
    typeof usage?.dispatchedAtMs === 'number'
      ? usage.dispatchedAtMs
      : typeof node?.timestampMs === 'number'
        ? node.timestampMs
        : undefined
  const workspaceLabel = node?.workspaceLabel ?? activeWorker?.workspaceLabel
  return {
    dispatchId,
    executionActive,
    workerLabel: friendlyDispatchLabel(dispatchId, ordinals),
    ...(Number.isFinite(item.number) ? { itemNumber: item.number } : {}),
    ...(item.title ? { itemTitle: item.title } : {}),
    ...(title ? { title } : {}),
    ...(usage?.model ? { model: usage.model } : {}),
    ...(modelLabel ? { modelLabel } : {}),
    ...(status ? { status } : {}),
    ...(startedAtMs !== undefined ? { startedAtMs } : {}),
    ...(typeof usage?.completedAtMs === 'number' ? { completedAtMs: usage.completedAtMs } : {}),
    ...(workspaceId ? { workspaceId } : {}),
    ...(workspaceLabel ? { workspaceLabel } : {}),
    ...(branch ? { worktreeBranch: branch } : {}),
    ...(identityKey ? { worktreeIdentityKey: identityKey } : {}),
    ...(hostId ? { hostId } : {}),
    ...(prUrl ? { prUrl } : {}),
    ...(prLabel ? { prLabel } : {})
  }
}

export async function loadWorkerReport(dispatchId: string, input: WorkerReportInput): Promise<void> {
  const seq = ++panelState.workerReportSeq
  panelState.workerReportLoading.set(dispatchId, seq)
  renderDrawer()
  try {
    const result = await orca.plugin.request('action:worker-report', input)
    if (result && typeof result === 'object') {
      panelState.workerReportCache.set(dispatchId, result as WorkerReportDetails)
    }
  } catch (error) {
    panelState.workerReportCache.set(dispatchId, {
      ...input,
      dispatchId,
      found: false,
      error: error instanceof Error ? error.message : String(error)
    })
  } finally {
    if (panelState.workerReportLoading.get(dispatchId) === seq) panelState.workerReportLoading.delete(dispatchId)
    if (panelState.openWorkerReport?.dispatchId === dispatchId) renderDrawer()
  }
}

export function toggleWorkerReport(dispatchIdRaw: string): void {
  const dispatchId = (dispatchIdRaw ?? '').trim()
  if (!dispatchId || !panelState.snapshot) return
  const item = currentDrawerItem()
  if (!item) return
  const itemKey = currentDrawerItemKey()
  if (panelState.openWorkerReport?.dispatchId === dispatchId && panelState.openWorkerReport.itemKey === itemKey) {
    panelState.openWorkerReport = null
    renderDrawer()
    return
  }
  panelState.openWorkerReport = { itemKey, dispatchId }
  const ordinals = currentWorkerOrdinalIndexForItem(item)
  const node = dispatchNodeFor(item, dispatchId)
  const ownerBot = panelState.snapshot.bots.find((candidate) => candidate.id === item.ownerBotId)
  const input = workerReportInputFor(item, dispatchId, ownerBot, ordinals, node)
  renderDrawer()
  void loadWorkerReport(dispatchId, input)
}

export function workerReportBlockHtml(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  ordinals: WorkerOrdinalIndex
): string {
  if (!panelState.openWorkerReport) return ''
  if (panelState.openWorkerReport.itemKey !== currentDrawerItemKey()) return ''
  const dispatchId = panelState.openWorkerReport.dispatchId
  const node = dispatchNodeFor(item, dispatchId)
  const input = workerReportInputFor(item, dispatchId, ownerBot, ordinals, node)
  const details = panelState.workerReportCache.get(dispatchId)
  const loading = panelState.workerReportLoading.has(dispatchId)
  return renderWorkerReportHtml(details, input, { loading })
}

export function itemInsightsKeyFor(item: TaskFlowItem): string {
  return `${item.ownerBotId ?? ''}:${item.number}`
}

export function itemInsightsUpdatedAtMs(item: TaskFlowItem): number | undefined {
  return typeof item.updatedAtMs === 'number' && Number.isFinite(item.updatedAtMs)
    ? item.updatedAtMs
    : undefined
}

export function itemInsightsInputFor(item: TaskFlowItem): ItemInsightsInput {
  const updatedAtMs = itemInsightsUpdatedAtMs(item)
  const bots = (panelState.snapshot?.bots ?? []).map((bot) => ({
    id: bot.id,
    ...(bot.name ? { name: bot.name } : {}),
    ...(bot.folder ? { folder: bot.folder } : {}),
    ...(bot.hostId ? { hostId: bot.hostId } : {})
  }))
  const sessionBots =
    panelState.snapshot?.sessionBots && Object.keys(panelState.snapshot.sessionBots).length > 0
      ? panelState.snapshot.sessionBots
      : undefined
  const linkedPrState = typeof item.linkedPrState === 'string' ? item.linkedPrState.trim() : ''
  const linkedPrChecks = typeof item.linkedPrChecks === 'string' ? item.linkedPrChecks.trim() : ''
  return {
    itemNumber: item.number,
    ...(item.ownerBotId ? { ownerBotId: item.ownerBotId } : {}),
    ...(item.linkedDispatches && item.linkedDispatches.length > 0
      ? { linkedDispatches: [...item.linkedDispatches] }
      : {}),
    ...(item.chatId ? { chatId: item.chatId } : {}),
    ...(updatedAtMs !== undefined ? { updatedAtMs } : {}),
    ...(linkedPrState ? { linkedPrState } : {}),
    ...(linkedPrChecks ? { linkedPrChecks } : {}),
    ...(bots.length > 0 ? { bots } : {}),
    ...(sessionBots ? { sessionBots } : {})
  }
}

export function emptyItemInsightsFallback(item: TaskFlowItem, error?: string): ItemInsights {
  return {
    itemNumber: item.number,
    found: false,
    generatedAtMs: Date.now(),
    ...(error ? { error } : {}),
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: {
      buckets: [
        { key: 'workers', intervalCount: 0, unavailable: true },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', intervalCount: 0, unavailable: true }
      ],
      overlapsResolvedByUnion: false
    }
  }
}

export function isItemInsightsPayload(value: unknown): value is ItemInsights {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<ItemInsights>
  return (
    typeof candidate.found === 'boolean' &&
    Boolean(candidate.workers && typeof candidate.workers === 'object') &&
    Boolean(candidate.triage && typeof candidate.triage === 'object') &&
    Boolean(candidate.skills && typeof candidate.skills === 'object') &&
    Boolean(candidate.time && typeof candidate.time === 'object')
  )
}

export function itemInsightsCacheIsFresh(
  entry: ItemInsightsCacheEntry | undefined,
  item: TaskFlowItem
): boolean {
  if (!entry) return false
  if (Date.now() - entry.fetchedAtMs > ITEM_INSIGHTS_TTL_MS) return false
  return entry.updatedAtMs === itemInsightsUpdatedAtMs(item)
}

export function resetItemInsightsLoading(): void {
  panelState.itemInsightsReqSeq += 1
  panelState.itemInsightsLoadingKey = null
}

export async function ensureItemInsightsLoaded(item: TaskFlowItem): Promise<void> {
  const key = itemInsightsKeyFor(item)
  if (itemInsightsCacheIsFresh(panelState.itemInsightsCache.get(key), item)) return
  if (panelState.itemInsightsLoadingKey === key) return
  const seq = ++panelState.itemInsightsReqSeq
  panelState.itemInsightsLoadingKey = key
  const input = itemInsightsInputFor(item)
  const updatedAtMs = input.updatedAtMs
  const storeFallback = (error?: string): void => {
    panelState.itemInsightsCache.set(key, {
      fetchedAtMs: Date.now(),
      ...(updatedAtMs !== undefined ? { updatedAtMs } : {}),
      data: emptyItemInsightsFallback(item, error)
    })
  }
  try {
    // Cede o turno para não reentrar em renderDrawer() se o request lançar de forma síncrona.
    await Promise.resolve()
    if (panelState.itemInsightsReqSeq !== seq || panelState.itemInsightsLoadingKey !== key) return
    const result = await orca.plugin.request('action:item-insights', input)
    if (panelState.itemInsightsReqSeq !== seq || panelState.itemInsightsLoadingKey !== key) return
    if (isItemInsightsPayload(result)) {
      panelState.itemInsightsCache.set(key, {
        fetchedAtMs: Date.now(),
        ...(updatedAtMs !== undefined ? { updatedAtMs } : {}),
        data: result
      })
    } else {
      storeFallback()
    }
  } catch (error) {
    if (panelState.itemInsightsReqSeq !== seq || panelState.itemInsightsLoadingKey !== key) return
    storeFallback(error instanceof Error ? error.message : String(error))
  } finally {
    if (panelState.itemInsightsReqSeq === seq && panelState.itemInsightsLoadingKey === key) {
      panelState.itemInsightsLoadingKey = null
      const drawerItem = currentDrawerItem()
      if (drawerItem && itemInsightsKeyFor(drawerItem) === key) renderDrawer()
    }
  }
}

export function freshDrawerInsights(item: TaskFlowItem): ItemInsights | undefined {
  const entry = panelState.itemInsightsCache.get(itemInsightsKeyFor(item))
  return itemInsightsCacheIsFresh(entry, item) ? entry?.data : undefined
}

export function drawerItemInsightsHtml(item: TaskFlowItem, str: PanelStrings): string {
  const key = itemInsightsKeyFor(item)
  const entry = panelState.itemInsightsCache.get(key)
  const fresh = itemInsightsCacheIsFresh(entry, item)
  if (!fresh && panelState.itemInsightsLoadingKey !== key) void ensureItemInsightsLoaded(item)
  const loading = !fresh && panelState.itemInsightsLoadingKey === key
  const auditExpanded = !panelState.collapsedDrawerAudit.has(currentDrawerItemKey())
  return renderItemInsightsHtml(
    {
      loading,
      ...(fresh && entry ? { insights: entry.data } : {}),
      auditExpanded
    },
    str
  )
}

export function drawerTaskChecklistSlotHtml(
  item: TaskFlowItem,
  bot: BotNode | undefined,
  str: PanelStrings,
  insights?: ItemInsights
): string {
  const owner = currentDrawerItemKey() || String(item.number)
  const key = taskChecklistKey('drawer', owner)
  const groups = drawerTaskGroupsSlotHtml(owner, key, insights, str)
  if (groups) return groups
  return taskChecklistSlotHtml('drawer', owner, key, itemTaskChecklist(item, bot), true, false, str)
}

export async function ensureItemDetailsLoaded(
  itemUidRaw: string,
  item: TaskFlowItem
): Promise<void> {
  const itemUid = (itemUidRaw ?? '').trim()
  if (!itemUid || panelState.itemDetailsCache.has(itemUid) || panelState.itemDetailsLoading.has(itemUid)) {
    return
  }
  panelState.itemDetailsLoading.add(itemUid)
  try {
    const result = (await orca.plugin.request('item:details', {
      itemUid,
      ...(Number.isFinite(item.number) ? { number: item.number } : {}),
      ...(item.ownerBotId ? { ownerBotId: item.ownerBotId } : {})
    })) as ItemDetailsResponse | undefined
    const payload: ItemDetailsPayload =
      result && result.ok !== false
        ? {
            ...(typeof result.fullDoneMeans === 'string' ? { fullDoneMeans: result.fullDoneMeans } : {}),
            ...(typeof result.fullDescription === 'string' ? { fullDescription: result.fullDescription } : {}),
            ...(typeof result.fullNextStepLabel === 'string' ? { fullNextStepLabel: result.fullNextStepLabel } : {}),
            ...(typeof result.fullWaitText === 'string' ? { fullWaitText: result.fullWaitText } : {}),
            ...(Array.isArray(result.timelineNodes) ? { timelineNodes: result.timelineNodes } : {})
          }
        : {}
    panelState.itemDetailsCache.set(itemUid, payload)
  } catch {
    panelState.itemDetailsCache.set(itemUid, {})
  } finally {
    panelState.itemDetailsLoading.delete(itemUid)
  }
  renderDrawer()
}

function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function finiteTimestamp(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function withDrawerInsightTime(
  item: TaskFlowItem,
  insights: ItemInsights | undefined
): TaskFlowItem {
  const time = insights?.time
  if (!time) return item
  const executionDurationMs =
    finiteNonNegative(item.usage?.executionDurationMs) ??
    finiteNonNegative(time.executionDurationMs)
  const queueDurationMs =
    finiteNonNegative(item.usage?.queueDurationMs) ?? finiteNonNegative(time.queueDurationMs)
  const executionStartedAtMs =
    finiteTimestamp(item.usage?.executionStartedAtMs) ?? finiteTimestamp(time.executionStartedAtMs)
  if (
    executionDurationMs === undefined &&
    queueDurationMs === undefined &&
    executionStartedAtMs === undefined
  ) {
    return item
  }
  const itemCreatedAtMs = finiteTimestamp(item.createdAtMs)
  const itemClosedAtMs = finiteTimestamp(item.closedAtMs)
  const baseUsage: ItemUsage | undefined =
    item.usage ??
    (itemCreatedAtMs !== undefined
      ? {
          createdAtMs: itemCreatedAtMs,
          ...(itemClosedAtMs !== undefined ? { closedAtMs: itemClosedAtMs } : {}),
          timeStatus: isTerminalItemStatus(item.status) ? 'closed' : 'running'
        }
      : undefined)
  if (!baseUsage) return item
  return {
    ...item,
    usage: {
      ...baseUsage,
      ...(executionDurationMs !== undefined ? { executionDurationMs } : {}),
      ...(queueDurationMs !== undefined ? { queueDurationMs } : {}),
      ...(executionStartedAtMs !== undefined ? { executionStartedAtMs } : {})
    }
  }
}

export function renderDrawer(): void {
  if (!panelState.snapshot || (panelState.selectedItem === null && panelState.selectedDoneItem === null)) {
    panelState.drawer.hidden = true
    panelState.backdrop.hidden = true
    return
  }
  hydrateDrawerSnapshotAvatars()
  const activeItem =
    panelState.selectedItem === null
      ? undefined
      : panelState.snapshot.items.find(
          (candidate) => itemOpenKey(candidate, panelState.snapshot) === panelState.selectedItem
        )
  const doneItem = activeItem ? null : panelState.selectedDoneItem
  let item = doneItem
    ? doneHistoryItemToDrawerItem(doneItem, panelState.snapshot.bots)
    : activeItem
      ? effectiveItem(activeItem, panelState.snapshot)
      : undefined
  if (!item) {
    closeDrawer()
    return
  }
  const drawerItemUid = itemOpenKey(item, panelState.snapshot)
  if (!doneItem && item.hasDetails === true && !panelState.itemDetailsCache.has(drawerItemUid)) {
    void ensureItemDetailsLoaded(drawerItemUid, item)
  }
  const itemDetails = panelState.itemDetailsCache.get(drawerItemUid)
  if (itemDetails) {
    item = {
      ...item,
      ...(itemDetails.fullDoneMeans !== undefined ? { fullDoneMeans: itemDetails.fullDoneMeans } : {}),
      ...(itemDetails.fullDescription !== undefined ? { fullDescription: itemDetails.fullDescription } : {}),
      ...(itemDetails.fullNextStepLabel !== undefined ? { fullNextStepLabel: itemDetails.fullNextStepLabel } : {}),
      ...(itemDetails.fullWaitText !== undefined ? { fullWaitText: itemDetails.fullWaitText } : {}),
      ...(itemDetails.timelineNodes !== undefined ? { timelineNodes: itemDetails.timelineNodes } : {})
    }
  }
  const drawerBacklogDecision = !doneItem && activeItem ? backlogDecisionOfItem(activeItem, panelState.snapshot) : null
  const str = panelStrings(panelState.snapshot)
  const drawerKey = currentDrawerItemKey()
  const freshInsights = freshDrawerInsights(item)
  item = withDrawerInsightTime(item, freshInsights)
  const doneExpanded = panelState.expandedDrawerDone.has(drawerKey)
  const doneCloseNote = doneItem ? (doneItem.closeNote ?? item.closeNote ?? '').trim() : ''
  const hasRealDoneDescription = Boolean(
    (doneItem?.fullDescription ?? doneItem?.description ?? '').trim()
  )
  const bot = panelState.snapshot.bots.find((candidate) => candidate.id === item.ownerBotId)
  const sessionWorker = (bot?.activeWorkers ?? []).find((worker) => worker.kind === 'session')
  const sessionChat = sessionWorker?.chatId
  const hostIdForBot = bot?.hostId ?? sessionWorker?.hostId
  const botId = bot?.id ?? item.ownerBotId
  const botName = bot?.name ?? item.ownerBotName
  const botFolder = bot?.folder ?? ''
  const botOpenButton = (label: string, chatId?: string | null, cls = ''): string =>
    `<button class="mini-btn${cls}" data-open-bot="${esc(botId)}" data-bot-name="${esc(botName)}" data-bot-folder="${esc(botFolder)}"${chatId ? ` data-chat-id="${esc(chatId)}"` : ''}${hostIdForBot ? ` data-host-id="${esc(hostIdForBot)}"` : ''} title="${esc(label)}">${esc(label)}</button>`
  const actionWorker = (bot?.activeWorkers ?? []).find(
    (worker) =>
      worker.kind !== 'session' && item.linkedDispatches.includes(worker.dispatchId)
  )
  const activeItemWorker = actionWorker ?? findActiveWorkerForItem(item, bot)
  const itemHasActiveTerminal = Boolean(activeItemWorker)
  const linkedWorkspace = item.linkedWorkspaceId
    ? {
        workspaceId: item.linkedWorkspaceId,
        label: item.linkedWorkspaceLabel,
        branch: item.linkedWorkspaceBranch,
        identityKey: item.linkedWorkspaceIdentityKey,
        hostId: item.linkedWorkspaceHostId,
        agentSessionId: activeItemWorker?.agentSessionId
      }
    : undefined
  // Workspace vinculado ao item vence o da sessão Home/worker; sem vínculo ativo,
  // nunca usar o workspace da sessão Home do bot como destino do botão Abrir.
  const workspaceTarget =
    linkedWorkspace ??
    (activeItemWorker?.workspaceId
      ? {
          workspaceId: activeItemWorker.workspaceId,
          label: activeItemWorker.workspaceLabel,
          branch: activeItemWorker.worktreeBranch,
          identityKey: activeItemWorker.worktreeIdentityKey,
          hostId: activeItemWorker.hostId,
          agentSessionId: activeItemWorker.agentSessionId
        }
      : undefined)
  const workspaceAgentSessionId = (
    workspaceTarget?.agentSessionId ??
    activeItemWorker?.agentSessionId ??
    ''
  ).trim()
  const workspaceBranchClean = cleanBranchRef(workspaceTarget?.branch)
  const workspaceTitleDetail = workspaceTarget?.label
    ? [workspaceTarget.label, workspaceTarget.branch ? `branch: ${workspaceTarget.branch}` : ''].filter(Boolean).join(' · ')
    : workspaceBranchClean
  const itemChatIsHome = Boolean(
    item.chatId && (item.chatIsHome === true || item.chatId === sessionChat)
  )
  const workspaceTopButton = workspaceTarget && itemHasActiveTerminal && item.linkedWorkspaceExists !== false
    ? `<button class="mini-btn" data-open-workspace="${esc(workspaceTarget.workspaceId)}" data-workspace-branch="${esc(workspaceTarget.branch ?? '')}" ${workspaceTarget.identityKey ? `data-workspace-identity="${esc(workspaceTarget.identityKey)}"` : ''} ${workspaceTarget.hostId ? `data-workspace-host="${esc(workspaceTarget.hostId)}"` : ''} ${workspaceAgentSessionId ? `data-agent-session-id="${esc(workspaceAgentSessionId)}"` : ''} title="Abrir worktree vinculada no Orca — abre a worktree/terminal; para o chat do bot use Home ↗${workspaceTitleDetail ? ` (${esc(workspaceTitleDetail)})` : ''}">Abrir Worktree ↗</button>`
    : ''
  const chatButton =
    item.chatId && !itemChatIsHome ? botOpenButton('Abrir Chat ↗', item.chatId) : ''
  const homeButton = bot || doneItem ? botOpenButton('Home ↗', sessionChat) : ''
  const backlogButton = !doneItem
    ? backlogActionButtonHtml(
        item,
        itemOpenKey(item, panelState.snapshot),
        drawerBacklogDecision?.inBacklog === true,
        'mini-btn drawer-backlog-btn inspector-menu-item'
      )
    : ''
  const backlogMenu = !doneItem
    ? `<div class="inspector-menu-wrap" data-dom-key="drawer-menu-wrap"><button type="button" class="mini-btn inspector-menu-toggle" data-toggle-drawer-menu="1" aria-haspopup="menu" aria-expanded="${panelState.drawerMenuOpen ? 'true' : 'false'}" title="Mais ações do item" aria-label="Mais ações do item">⋯</button><div class="inspector-menu" role="menu" data-dom-key="drawer-menu"${panelState.drawerMenuOpen ? '' : ' hidden'}>${backlogButton}</div></div>`
    : ''
  const topActions = `${workspaceTopButton}${chatButton}${homeButton}${backlogMenu}`
  const dispatchOrdinals = currentWorkerOrdinalIndexForItem(item)
  const prInfo = resolveDrawerPr(item, freshInsights, str)
  const prSourceItem = {
    ...item,
    linkedPrUrl: prInfo.url || undefined,
    linkedPrNumber: prInfo.number,
    linkedPrState: prInfo.state || undefined,
    linkedPrRef: prInfo.ref || undefined,
    linkedPrChecks: prInfo.checks || undefined
  }
  const prChecksDisplay = resolveItemPrChecksDisplay(prSourceItem)
  const checksNote = drawerPrChecksPillHtml(prChecksDisplay, str)
  const checksUrl = prChecksUrlFor(prInfo.url)
  const prCiContext = buildPrCiContext(panelState.snapshot.bots, panelState.snapshot.items)
  const prCiState = classifyItemPrCi(prSourceItem, prCiContext)
  const prCiNote =
    prCiState === 'failing'
      ? str.prCiFailing
      : prCiState === 'ready'
        ? str.prCiReady
        : prCiState === 'pending'
          ? str.prCiPending
          : prChecksDisplay.merged && prChecksDisplay.health === 'passed'
            ? str.prCiApproved
            : ''
  const checksLink = checksUrl
    ? `<a class="mini-btn pr-checks-link" data-open-external="${esc(checksUrl)}" title="${esc(prCiNote ? `${str.openChecks} · ${prCiNote}` : str.openChecks)}">${esc(str.openChecks)}</a>`
    : ''
  const issueLink = item.linkedIssueUrl
    ? `<a class="mini-btn pr-checks-link issue-link" data-open-external="${esc(item.linkedIssueUrl)}" title="${esc(item.linkedIssueUrl)}">Issue ↗</a>`
    : ''
  const stageLabelText = str.drawerStageOf(drawerStageIndex(item), 4)
  const activeWorkerCount =
    typeof item.activeWorkerCount === 'number' && item.activeWorkerCount > 0
      ? Math.floor(item.activeWorkerCount)
      : itemHasActiveTerminal
        ? 1
        : 0
  const prValue = prInfo.hasPr
    ? prInfo.url
      ? `<a class="pr-pill ${prInfo.tone}" data-open-external="${esc(prInfo.url)}" title="${esc(prInfo.url)}">${esc(prInfo.label || 'PR')} ↗</a>${checksNote}${checksLink}${issueLink}`
      : `<span class="pr-pill ${prInfo.tone}" title="${esc(prInfo.label)}">${esc(prInfo.label)}</span>${checksNote}${checksLink}${issueLink}`
    : `<span class="drawer-kpi-main"><span>${esc(
        activeWorkerCount > 0
          ? `${str.drawerWorkerActive(activeWorkerCount)} · ${str.drawerPrPending}`
          : `${stageLabelText} · ${str.drawerPrPending}`
      )}</span></span>${
        activeWorkerCount > 0
          ? `<span class="drawer-kpi-sub">${esc(stageLabelText)}</span>`
          : ''
      }${issueLink}`
  const ownerValue = ownerDisplayHtml(item, bot)
  const sessionValue = item.chatId ? sessionValueHtml(item) : ''
  const participants = drawerParticipantsFor(item, freshInsights)
  const participantsValue = drawerParticipantsHtml(item, bot, str, ownerValue, sessionValue, freshInsights)
  const telemetryState = itemTelemetryState(item.usage)
  const itemTerminal = isTerminalItemStatus(item.status)
  const telemetryBadge = drawerTelemetryBadgeHtml(item.usage, str, { terminal: itemTerminal })
  const hasLiveDelegation =
    (item.usage?.delegatedSessions?.length ?? 0) > 0 && item.usage?.timeStatus === 'running'
  const formalOpenStatus = item.status === 'waiting' || item.status === 'in-progress'
  const operationalRunning =
    formalOpenStatus &&
    (telemetryState === 'live' || hasLiveDelegation || itemHasActiveTerminal)
  const runningBotName =
    [...participants].reverse().find((participant) => !participant.isOwner)?.botName ??
    botName ??
    item.ownerBotName
  const hasHandoffContext =
    (item.usage?.delegatedSessions?.length ?? 0) > 0 ||
    Boolean(item.handoffTargetName || item.handoffTargetBotId)
  const nextBannerTone = hasHandoffContext && operationalRunning
    ? 'handoff'
    : operationalRunning || telemetryState === 'live'
      ? 'running'
      : 'neutral'
  const drawerHost: { host: 'Local' | 'SSH'; hostKind: 'local' | 'ssh'; hostDetail?: string } =
    actionWorker
    ? (() => {
        const kind = workerHostKind(actionWorker)
        return {
          host: kind === 'ssh' ? ('SSH' as const) : ('Local' as const),
          hostKind: kind,
          hostDetail: actionWorker.hostDetail
        }
      })()
    : item.linkedWorkspaceHostId
      ? (() => {
          const kind = hostKindOf(undefined, item.linkedWorkspaceHostId)
          return { host: kind === 'ssh' ? ('SSH' as const) : ('Local' as const), hostKind: kind }
        })()
      : bot
        ? hostDisplayOfBot(bot)
        : { host: 'Local' as const, hostKind: 'local' as const }
  const originBadge = originBadgeHtml(item)
  const repoBadge = item.repoName
    ? `<span class="pill drawer-badge repo" title="Repositório: ${esc(item.repoName)}">📦 ${esc(item.repoName)}</span>`
    : ''
  const drawerBadges = `<div class="drawer-badges" data-dom-key="drawer-badges">${originBadge}${repoBadge}${hostPill(drawerHost.host, drawerHost.hostDetail, drawerHost.hostKind)}</div>`
  const waitRedundant = isRedundantNextStep(item.waitText, item.nextStepLabel)
  const fullQuestionText = item.question ? formatUtcTimesToBrasilia(item.question, item.updatedAtMs) : ''
  const fullWaitText = item.waitText ? formatUtcTimesToBrasilia(item.fullWaitText ?? item.waitText, item.updatedAtMs) : ''
  const nextStepText = humanizeDispatchText(
    formatUtcTimesToBrasilia(item.nextStepLabel, item.updatedAtMs),
    dispatchOrdinals
  )
  const fullNextStepText = humanizeDispatchText(
    formatUtcTimesToBrasilia(item.fullNextStepLabel ?? item.nextStepLabel, item.updatedAtMs),
    dispatchOrdinals
  )
  const nextBannerHtml = drawerNextBannerHtml(str, nextStepText, fullNextStepText, {
    live: telemetryState === 'live' || operationalRunning,
    tone: nextBannerTone,
    terminal: itemTerminal
  })
  const doneMeansText = item.fullDoneMeans ?? item.doneMeans ?? ''
  const doneBlockHtml = drawerDoneBlockHtml(
    item,
    str,
    doneExpanded,
    doneMeansText
  )
  const stageStepperHtml = drawerStageStepperHtml(item, str)
  const stageStatusHtml = drawerOperationalStatusHtml(item, str, {
    running: operationalRunning,
    runningBotName,
    ownerName: botName,
    workerCount: activeWorkerCount
  })
  patchContainerHtml(
    panelState.drawer,
    `
    <div class="inspector-top" data-dom-key="drawer-inspector-top">
      <span class="inspector-label">ITEM #${item.number}</span>
      <div class="inspector-actions">
        ${topActions}
      </div>
      <button class="close" data-close-drawer="1" title="Fechar" aria-label="Fechar">✕</button>
    </div>
    <div class="drawer-content" data-dom-key="drawer-content">
      <h2 class="drawer-title" title="${esc(item.title)}">${esc(item.title)}</h2>
      ${drawerBadges}
      <div class="drawer-meta" data-dom-key="drawer-props" data-drawer-meta="1" role="region" aria-label="${esc(str.drawerMetaLabel)}">
        <div class="drawer-stage-head">
          ${stageStepperHtml}
          ${stageStatusHtml}
        </div>
        ${nextBannerHtml}
        <div class="drawer-meta-grid" data-dom-key="drawer-meta-grid">
          ${drawerMetaCell('clock', str.drawerTimeLabel, itemTimeValueHtml(item), { className: 'drawer-meta-time', heading: str.drawerTimeCardLabel, badgeHtml: telemetryBadge })}
          ${drawerMetaCell('tokens', str.drawerTokensLabel, itemTokensValueHtml(item), { className: 'drawer-meta-tokens', heading: str.drawerTokensCardLabel, title: str.drawerTokensTitle, badgeHtml: telemetryBadge })}
          ${drawerMetaCell('pr', str.drawerPrLabel, prValue, { className: 'drawer-meta-pr', heading: str.drawerStagesCardLabel })}
          ${drawerMetaCell('flow', str.drawerParticipantsLabel, participantsValue, { className: 'drawer-meta-participants', heading: `${str.drawerParticipantsLabel} (${participants.length})` })}
        </div>
      </div>
      ${drawerTaskChecklistSlotHtml(item, bot, str, freshInsights)}
      ${doneBlockHtml}
      ${
        item.question
          ? `<div class="block" data-dom-key="drawer-question" title="${esc(fullQuestionText)}"><span class="k">Pergunta para você</span><span>${esc(fullQuestionText)}</span></div>`
          : ''
      }
      ${
        doneItem && doneCloseNote
          ? `<div class="block done-close-note" data-dom-key="drawer-close-note" title="${esc(doneCloseNote)}"><span class="k">${esc(str.closeNoteLabel)}</span><span>${esc(doneCloseNote)}</span></div>`
          : ''
      }
      ${
        !doneItem && item.waitText && !waitRedundant
          ? `<div class="block" data-dom-key="drawer-wait" title="${esc(fullWaitText)}"><span class="k">Motivo da espera</span><span>${esc(formatUtcTimesToBrasilia(item.waitText, item.updatedAtMs))}</span></div>`
          : ''
      }
      ${descriptionBlock(
        doneItem && !hasRealDoneDescription && doneCloseNote
          ? undefined
          : item.fullDescription ?? item.description,
        descriptionHeading(item),
        descriptionOriginBadge(item),
        panelState.descriptionExpanded
      )}
      ${
        item.snoozedUntilMs
          ? `<div class="block" data-dom-key="drawer-snooze"><span class="k">Soneca até</span><span>${esc(formatBrasiliaDateTime(item.snoozedUntilMs))}</span></div>`
          : ''
      }
      ${drawerExecutions(item, bot, freshInsights)}
      ${drawerItemInsightsHtml(item, str)}
      ${workerReportBlockHtml(item, bot, dispatchOrdinals)}
      ${drawerFooter(item, str)}
    </div>`
  )
  if (activePanelLocale(panelState.snapshot) === 'en') translatePanelDomToEnglish(panelState.drawer)
  panelState.drawer.hidden = false
  panelState.backdrop.hidden = false
}

export function currentDrawerExecutionGraph(): ExecutionGraph | null {
  const snapshot = panelState.snapshot
  if (!snapshot) return null
  const base = currentDrawerItem()
  if (!base) return null
  const activeItem =
    panelState.selectedItem === null
      ? undefined
      : snapshot.items.find(
          (candidate) => itemOpenKey(candidate, snapshot) === panelState.selectedItem
        )
  const doneItem = activeItem ? null : panelState.selectedDoneItem
  let item = doneItem
    ? doneHistoryItemToDrawerItem(doneItem, snapshot.bots)
    : effectiveItem(base, snapshot)
  const details = panelState.itemDetailsCache.get(itemOpenKey(item, snapshot))
  if (details?.timelineNodes !== undefined) {
    item = { ...item, timelineNodes: details.timelineNodes }
  }
  const freshInsights = freshDrawerInsights(item)
  item = withDrawerInsightTime(item, freshInsights)
  const ownerBot = snapshot.bots.find((candidate) => candidate.id === item.ownerBotId)
  return buildDrawerExecutionGraph(item, ownerBot, freshInsights)
}

export function closeDrawer(): void {
  const closingKey = currentDrawerItemKey()
  if (closingKey) {
    panelState.expandedDrawerDone.delete(closingKey)
    panelState.collapsedDrawerAudit.delete(closingKey)
  }
  panelState.selectedItem = null
  panelState.selectedDoneItem = null
  panelState.execGraphSelectedNodeId = null
  panelState.execGraphSelectionItemKey = null
  panelState.openWorkerReport = null
  resetItemInsightsLoading()
  panelState.itemInsightsCache.clear()
  panelState.descriptionExpanded = false
  panelState.drawerMenuOpen = false
  panelState.drawer.hidden = true
  panelState.backdrop.hidden = true
}
