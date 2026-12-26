import { patchContainerHtml } from '../data/dom-patch'
import { doneHistoryItemToDrawerItem } from '../data/done-history'
import { translatePanelDomToEnglish, type PanelStrings } from '../data/i18n'
import { renderItemInsightsHtml } from '../data/item-insights-view'
import { buildPrCiContext, classifyItemPrCi, prChecksUrlFor } from '../data/pr-ci-filters'
import { friendlyDispatchLabel, humanizeDispatchText, type WorkerOrdinalIndex } from '../data/subcard-view'
import { taskChecklistKey } from '../data/task-checklist-view'
import { formatBrasiliaDateTime, formatUtcTimesToBrasilia, hostDisplayOfBot, hostKindOf, isRedundantNextStep, prLabelForItem, prStateTone, stageLongLabel, translatePrChecks, workerStateLabel, workerStateTone } from '../data/view-helpers'
import { renderWorkerReportHtml } from '../data/worker-report-view'
import { type BotNode, type ItemInsights, type ItemInsightsInput, type ItemTimelineNode, type TaskFlowItem, type WorkerReportDetails, type WorkerReportInput } from '../types'
import { descriptionBlock, descriptionHeading, descriptionOriginBadge, dispatchNodeFor, drawerDoneBlockHtml, drawerExecutions, drawerFlowRowHtml, drawerFooter, itemTimeValueHtml, itemTokensValueHtml, originBadgeHtml, ownerDisplayHtml, propRow, sessionValueHtml } from './item-drawer-parts'
import { activePanelLocale, backlogActionButtonHtml, backlogDecisionOfItem, cleanBranchRef, currentDrawerItem, currentDrawerItemKey, currentWorkerOrdinalIndexForItem, effectiveItem, esc, flowStepperHtml, hostPill, itemOpenKey, panelStrings, statusPill, workerHostKind } from './shared'
import { panelState } from './state'
import { itemTaskChecklist, taskChecklistSlotHtml } from './task-checklist'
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
  return {
    itemNumber: item.number,
    ...(item.ownerBotId ? { ownerBotId: item.ownerBotId } : {}),
    ...(item.linkedDispatches && item.linkedDispatches.length > 0
      ? { linkedDispatches: [...item.linkedDispatches] }
      : {}),
    ...(item.chatId ? { chatId: item.chatId } : {}),
    ...(updatedAtMs !== undefined ? { updatedAtMs } : {}),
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
  const auditExpanded = panelState.expandedDrawerAudit.has(currentDrawerItemKey())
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
  str: PanelStrings
): string {
  const owner = currentDrawerItemKey() || String(item.number)
  const key = taskChecklistKey('drawer', owner)
  return taskChecklistSlotHtml('drawer', owner, key, itemTaskChecklist(item, bot), true, false, str)
}

export function renderDrawer(): void {
  if (!panelState.snapshot || (panelState.selectedItem === null && panelState.selectedDoneItem === null)) {
    panelState.drawer.hidden = true
    panelState.backdrop.hidden = true
    return
  }
  const activeItem =
    panelState.selectedItem === null
      ? undefined
      : panelState.snapshot.items.find(
          (candidate) => itemOpenKey(candidate, panelState.snapshot) === panelState.selectedItem
        )
  const doneItem = activeItem ? null : panelState.selectedDoneItem
  const item = doneItem
    ? doneHistoryItemToDrawerItem(doneItem, panelState.snapshot.bots)
    : activeItem
      ? effectiveItem(activeItem, panelState.snapshot)
      : undefined
  if (!item) {
    closeDrawer()
    return
  }
  const drawerBacklogDecision = !doneItem && activeItem ? backlogDecisionOfItem(activeItem, panelState.snapshot) : null
  const str = panelStrings(panelState.snapshot)
  const drawerKey = currentDrawerItemKey()
  const freshInsights = freshDrawerInsights(item)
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
        hostId: item.linkedWorkspaceHostId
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
          hostId: activeItemWorker.hostId
        }
      : undefined)
  const workspaceBranchClean = cleanBranchRef(workspaceTarget?.branch)
  const workspaceTitleDetail = workspaceTarget?.label
    ? [workspaceTarget.label, workspaceTarget.branch ? `branch: ${workspaceTarget.branch}` : ''].filter(Boolean).join(' · ')
    : workspaceBranchClean
  const itemChatIsHome = Boolean(
    item.chatId && (item.chatIsHome === true || item.chatId === sessionChat)
  )
  const workspaceTopButton = workspaceTarget && itemHasActiveTerminal && item.linkedWorkspaceExists !== false
    ? `<button class="mini-btn" data-open-workspace="${esc(workspaceTarget.workspaceId)}" data-workspace-branch="${esc(workspaceTarget.branch ?? '')}" ${workspaceTarget.identityKey ? `data-workspace-identity="${esc(workspaceTarget.identityKey)}"` : ''} ${workspaceTarget.hostId ? `data-workspace-host="${esc(workspaceTarget.hostId)}"` : ''} title="Abrir worktree vinculada no Orca — abre a worktree/terminal; para o chat do bot use Home ↗${workspaceTitleDetail ? ` (${esc(workspaceTitleDetail)})` : ''}">Abrir Worktree ↗</button>`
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
  const dispatches = item.linkedDispatches.length
    ? `<span class="chip-list">${item.linkedDispatches
        .map((id) => {
          const node = dispatchNodeFor(item, id)
          const activeWorker = findActiveWorkerForDispatch(id, bot)
          const activeWorkspaceId = activeWorker?.workspaceId ?? node?.workspaceId
          const activeBranch = activeWorker?.worktreeBranch ?? node?.worktreeBranch ?? ''
          const activeIdentity = activeWorker?.worktreeIdentityKey ?? node?.worktreeIdentityKey
          const activeHostId = activeWorker?.hostId ?? node?.hostId
          const label = friendlyDispatchLabel(id, dispatchOrdinals)
          const command = `orca orchestration worker-show --dispatch ${id}`
          const copyButton = `<button type="button" class="chip-copy" data-copy-text="${esc(command)}" title="Copiar: ${esc(command)}">⎘</button>`
          if (activeWorker && activeWorkspaceId) {
            return `<span class="chip-group" data-dom-key="dispatch-chip:${esc(id)}"><button type="button" class="chip-cmd" data-open-workspace="${esc(activeWorkspaceId)}" data-workspace-branch="${esc(activeBranch)}" ${node?.worktreeIdentityKey ? `data-workspace-identity="${esc(node.worktreeIdentityKey)}"` : activeIdentity ? `data-workspace-identity="${esc(activeIdentity)}"` : ''} ${activeHostId ? `data-workspace-host="${esc(activeHostId)}"` : ''} data-dispatch-id="${esc(id)}" data-open-dispatch="${esc(id)}" data-open-exec-state="active" title="Abrir/focar sessão de ${esc(label)} no Orca (${esc(id)})">${esc(label)}</button>${copyButton}</span>`
          }
          const reportOpen =
            panelState.openWorkerReport?.dispatchId === id &&
            panelState.openWorkerReport.itemKey === currentDrawerItemKey()
          return `<span class="chip-group" data-dom-key="dispatch-chip:${esc(id)}"><button type="button" class="chip-cmd" data-toggle-worker-report="${esc(id)}" aria-expanded="${reportOpen ? 'true' : 'false'}" data-dispatch-id="${esc(id)}" title="Abrir relatório final de ${esc(label)} (${esc(id)})">${esc(label)}</button>${copyButton}</span>`
        })
        .join('')}</span>`
    : '<span class="muted">—</span>'
  const prLabel = prLabelForItem(item)
  const checksNote = item.linkedPrChecks
    ? ` <span class="prop-note" title="${esc(item.linkedPrChecks)}">checks: ${esc(translatePrChecks(item.linkedPrChecks))}</span>`
    : ''
  const checksUrl = prChecksUrlFor(item.linkedPrUrl)
  const prCiContext = buildPrCiContext(panelState.snapshot.bots, panelState.snapshot.items)
  const prCiState = classifyItemPrCi(item, prCiContext)
  const prCiNote =
    prCiState === 'failing'
      ? str.prCiFailing
      : prCiState === 'ready'
        ? str.prCiReady
        : prCiState === 'pending'
          ? str.prCiPending
          : ''
  const checksLink = checksUrl
    ? `<a class="mini-btn pr-checks-link" data-open-external="${esc(checksUrl)}" title="${esc(prCiNote ? `${str.openChecks} · ${prCiNote}` : str.openChecks)}">${esc(str.openChecks)}</a>`
    : ''
  const prValue = item.linkedPrUrl
    ? `<a class="pr-pill ${prStateTone(item.linkedPrState)}" data-open-external="${esc(item.linkedPrUrl)}" title="${esc(item.linkedPrUrl)}">${esc(prLabel || 'PR')} ↗</a>${checksNote}${checksLink}`
    : prLabel
      ? `<span class="pr-pill ${prStateTone(item.linkedPrState)}" title="${esc(prLabel)}">${esc(prLabel)}</span>${checksNote}`
      : '<span class="muted">—</span>'
  const lastWorker = item.lastWorkerState
    ? `<span class="pill st-${workerStateTone(item.lastWorkerState)}" title="Estado do último worker: ${esc(item.lastWorkerState)}">${esc(workerStateLabel(item.lastWorkerState))}</span>`
    : '<span class="muted">—</span>'
  const ownerValue = ownerDisplayHtml(item, bot)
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
  const doneMeansText = item.fullDoneMeans ?? item.doneMeans ?? ''
  const doneBlockHtml = drawerDoneBlockHtml(
    item,
    str,
    doneExpanded,
    nextStepText,
    fullNextStepText,
    doneMeansText
  )
  const flowRowHtml = drawerFlowRowHtml(item, freshInsights, str)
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
      <div class="prop-table" data-dom-key="drawer-props" role="table" aria-label="Propriedades do item">
        ${propRow('status', 'Status', `${statusPill(item.status)} ${flowStepperHtml(item, panelState.snapshot.stageLabels)}`)}
        ${propRow('stage', 'Estágio', `<span class="pill stage-pill" title="${esc(stageLongLabel(item.currentStage, panelState.snapshot.stageLabels))}">${esc(stageLongLabel(item.currentStage, panelState.snapshot.stageLabels))}</span>`)}
        ${propRow('clock', 'Tempo do item', itemTimeValueHtml(item))}
        ${propRow('tokens', 'Tokens do item', itemTokensValueHtml(item))}
        ${propRow('owner', 'Dono', ownerValue)}
        ${flowRowHtml}
        ${item.assigneeBotName ? propRow('owner', 'Atribuído a', `<span class="pill st-idle" title="${esc(item.assigneeBotName)}">${esc(item.assigneeBotName)}</span>`) : ''}
        ${propRow('pr', 'Pull Request', prValue)}
        ${propRow('dispatch', 'Dispatches', dispatches)}
        ${propRow('worker', 'Último worker', lastWorker)}
        ${item.chatId ? propRow('chat', 'Sessão', sessionValueHtml(item)) : ''}
        ${item.linkedIssueUrl ? propRow('issue', 'Issue', `<a class="link" data-open-external="${esc(item.linkedIssueUrl)}" title="${esc(item.linkedIssueUrl)}">${esc(item.linkedIssueUrl)}</a>`) : ''}
      </div>
      ${drawerTaskChecklistSlotHtml(item, bot, str)}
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
      ${drawerFooter(item)}
    </div>`
  )
  if (activePanelLocale(panelState.snapshot) === 'en') translatePanelDomToEnglish(panelState.drawer)
  panelState.drawer.hidden = false
  panelState.backdrop.hidden = false
}

export function closeDrawer(): void {
  const closingKey = currentDrawerItemKey()
  if (closingKey) {
    panelState.expandedDrawerDone.delete(closingKey)
    panelState.expandedDrawerAudit.delete(closingKey)
  }
  panelState.selectedItem = null
  panelState.selectedDoneItem = null
  panelState.execGraphSelectedNodeId = null
  panelState.execGraphSelectionItemKey = null
  panelState.execGraphSelectionSettled = false
  panelState.openWorkerReport = null
  resetItemInsightsLoading()
  panelState.itemInsightsCache.clear()
  panelState.descriptionExpanded = false
  panelState.drawerMenuOpen = false
  panelState.drawer.hidden = true
  panelState.backdrop.hidden = true
}
