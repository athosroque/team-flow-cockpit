// Renderização do cockpit HTML (barra tática, pendências, esteira em tabela, bots em grade
// densa + drawer Inspector). Sem rede e sem bibliotecas: só DOM, CSS local e assets do plugin.
import './protocol'
import {
  findAgentMailSenderBot,
  isStructWorkerHandle,
  parseAgentMail,
  resolveAgentMailSenderSession,
  resolveAgentMailSenderWorker,
  type AgentMailWorkerTarget,
  type ParsedAgentMail
} from './data/agent-mail'
import {
  armBotCardFromTarget,
  canStartBotDrag,
  emptyBotDragArmState,
  resetBotDragArmState,
  type BotDragArmState,
  type BotDragCardLike
} from './data/bot-drag'
import {
  HOST_FILTER_ALL,
  HOST_FILTER_ENV_PREFIX,
  HOST_FILTER_FALLBACK_LABEL,
  HOST_FILTER_LOCAL,
  HOST_FILTER_LOCAL_LABEL,
  HOST_FILTER_SSH,
  applyBotOrder,
  buildHostFilterOptions,
  clearSavedBotOrder,
  countBotStateFilters,
  filterBotsByHost,
  filterBotsByState,
  isBotWorking,
  loadSavedBotMode,
  loadSavedBotOrder,
  normalizeHostFilterValue,
  reorderBotIds,
  resolveBotHostEnvironment,
  resolveBotVisualState,
  resolveDisplayedBots,
  resolveDropSide,
  sanitizeHostFilter,
  saveBotOrder,
  saveBotOrderMode,
  shouldShowResetBotOrder,
  type BotOrderMode,
  type BotStateFilter,
  type BotVisualState,
  type HostFilterOption,
  type HostFilterOptions,
  type HostFilterValue
} from './data/bot-view'
import {
  ACTIVITY_FILTERS,
  activityActorParts,
  activityActorsText,
  activityBadgeLabel,
  activityBadgeTone,
  activityDateDividerLabel,
  countActivityFilters,
  filterActivityFeed,
  formatActivityFullDateTimeBrt,
  loadSavedActivityFilter,
  normalizeActivityFilter,
  resolveActivityEventItemKey,
  resolveActivityEventOpenTarget,
  saveActivityFilter,
  type ActivityEventOpenTarget,
  type ActivityFilter
} from './data/activity-view'
import { buildDemoSnapshot } from './data/demo-fixture'
import { agentIconFor } from './data/agent-icons'
import {
  deriveBotActiveDelegations,
  type BotActiveDelegationSummary,
  type BotDelegationTargetSummary,
  type BotDelegationDropdownEntry,
  type BotDelegationLiveLine
} from './data/bot-card-delegation'
import {
  deriveBotCardActivity,
  deriveBotCardHomeCollapse,
  deriveBotCardRecentCollapse,
  formatHomeDonutScopeText,
  hasLocalBotCardActivity,
  isRunningExecution,
  type BotCardActivity,
  type BotCardActiveWorkerSummary,
  type BotCardHomeCollapse,
  type BotCardPriorityTone,
  type BotCardRecentCollapse
} from './data/bot-card-activity'
import {
  KANBAN_STAGE_ORDER,
  groupItemsByStage,
  loadSavedPipelineViewMode,
  needsYouItems,
  savePipelineViewMode,
  type KanbanStageColumn,
  type PipelineViewMode
} from './data/kanban-esteira'
import {
  classifyTaskFlowItem,
  withEffectiveStage,
  type EsteiraClassification
} from './data/esteira-classificacao'
import {
  bringItemToActive,
  decideBacklogPlacement,
  loadBacklogState,
  moveItemToBacklog,
  reconcileBacklogState,
  saveBacklogState,
  type BacklogDecision,
  type BacklogKind
} from './data/backlog-esteira'
import {
  cleanPedidoText,
  cleanPedidoTooltip,
  selectPedidoText,
  truncatePedidoText
} from './data/pedido-text'
import { morphElement, patchContainerHtml } from './data/dom-patch'
import {
  buildWorkerOrdinalIndex,
  friendlyDispatchLabel,
  friendlyWorkerLabel,
  friendlyWorkerTag,
  humanizeDispatchText,
  resolveLinkedItemForWorker,
  reviewStatusForItem,
  technicalIdCopyTitle,
  workerOrdinalFor,
  type WorkerOrdinalIndex
} from './data/subcard-view'
import {
  insightWorkerDisplay,
  insightWorkerMetaHtml,
  renderItemInsightsHtml
} from './data/item-insights-view'
import { findBotByIdentity, resolveItemFlowBots } from './data/item-flow'
import { deterministicAccentFor, mascotAssetFor } from './data/bot-registry'
import { renderWorkerReportHtml } from './data/worker-report-view'
import {
  hasTaskChecklist,
  renderTaskChecklistHtml,
  resolveTaskChecklistExpanded,
  taskChecklistKey,
  toggleTaskChecklistKey,
  type TaskChecklistRenderOptions,
  type TaskChecklistScope
} from './data/task-checklist-view'
import {
  buildSanitizedDiagnosticsJson,
  renderDiagnosticsPopoverHtml
} from './data/diagnostics-export'
import {
  doneHistoryItemToDrawerItem,
  filterDoneHistoryItems
} from './data/done-history'
import {
  buildHandoffCards,
  findActiveHandoffForItem,
  handoffRelatedBotIds,
  renderHandoffLinkPillHtml,
  renderHandoffsBarHtml,
  type HandoffCard
} from './data/handoff-view'
import {
  getPanelStrings,
  resolvePanelLocale,
  translatePanelDomToEnglish,
  translateUiTextToEnglish,
  type PanelLocale,
  type PanelStrings
} from './data/i18n'
import { resolveChatOrigin, type ChatOriginResult, type ChatOriginSource } from './data/chat-origin'
import {
  isTerminalCapabilityError,
  shouldOfferTerminalPeek,
  renderTerminalPeekHtml,
  type TerminalPeekViewState
} from './data/terminal-peek-view'
import {
  buildPrCiContext,
  classifyItemPrCi,
  prChecksUrlFor,
  type PrCiContext
} from './data/pr-ci-filters'
import {
  escapeHtml,
  formatInlinePlain,
  renderDescriptionHtml,
  renderDoneMeans,
  renderNextStepFlow,
  resolveDescriptionOrigin
} from './data/drawer-text'
import {
  formatDispatchDuration,
  formatDurationCoarse,
  formatItemCacheHitLabel,
  formatItemDuration,
  formatTokenCount,
  formatTokenUsageBreakdown,
  formatTokenUsageInline,
  hasTokenUsage,
  itemCacheHitSummary,
  summarizeDispatchDurations
} from './data/usage-format'
import {
  CONTEXT_RING_CENTER,
  CONTEXT_RING_RADIUS,
  CONTEXT_RING_SIZE,
  DEFAULT_ROUND_BARS,
  botContextHealth,
  botTokenUsageParts,
  buildContextRingModel,
  cacheHitRate,
  contextRingDashArray,
  contextRingToneClass,
  contextTier,
  contextTierLabel,
  detectCacheMissRound,
  effectiveContextCap,
  formatBotContextSummary,
  formatBotRoundTooltip,
  formatCacheHitLabel,
  formatCacheHitTooltip,
  formatCapLabel,
  formatContextPercent,
  formatRoundCount,
  formatRoundToken,
  formatRoundTooltip,
  formatSeriesSummary,
  formatTokenUsageWithCache,
  roundNumberAt,
  type BotContextHealth,
  type CacheHitRate,
  type ContextRingModel
} from './data/usage-rounds'
import {
  openErrorFeedback,
  openFailureFeedback,
  workspaceEndedExecutionNotice
} from './data/open-feedback'
import {
  BOT_INACTIVE_HOURS,
  ageBand,
  classifyEffort,
  formatRoundRecency,
  type ClassifiedEffort,
  type RoundRecency,
  classifyWorkerAttention,
  cleanDecorativeTitle,
  combineSeverityClass,
  cpuSeverityClass,
  engineLabel,
  formatAgeCompact,
  formatBrasiliaClock,
  formatBrasiliaDateTime,
  formatBrasiliaFooterStamps,
  formatBrasiliaHourMinute,
  formatBrasiliaShortDateTime,
  formatCpuPercent,
  formatLoadAverage,
  formatRelativeAgoMinute,
  formatSystemBytes,
  formatSystemPercent,
  formatUtcTimesToBrasilia,
  hostDisplayOfBot,
  hostKindOf,
  isRedundantNextStep,
  itemCompositeKey,
  isRedundantWorkspaceBranch,
  isStaleOutput,
  memorySeverityClass,
  prLabelForItem,
  prStateTone,
  resolveExecutionModel,
  resolveThresholds,
  shortModelDisplayName,
  shortModelName,
  shortProviderModelLabel,
  snapshotStructuralSignature,
  stageLongLabel,
  taskStatusLabel,
  taskStatusPillLabel,
  translatePrChecks,
  visibleItems as filterVisibleItems,
  workerAttentionKind,
  workerReadableTitle,
  workerStateLabel,
  workerStateTone
} from './data/view-helpers'
import type {
  ActivityFeedEvent,
  AvatarSource,
  BotNode,
  DelegatedSessionUsage,
  DispatchUsage,
  DoneHistoryItem,
  DoneHistoryOutcome,
  DoneHistoryWindow,
  ItemInsightHandoff,
  ItemInsights,
  ItemInsightsInput,
  ItemInsightWorker,
  ItemTimelineNode,
  ItemUsage,
  MemoryDiagnosticsResult,
  MemoryDiagnosticsSide,
  RecentNonHomeChat,
  SessionTaskChecklist,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerAttentionKind,
  WorkerExecution,
  WorkerReportDetails,
  WorkerReportInput,
  WorkerToolLogEntry,
  WorkerToolLogStatus
} from './types'

/** Paleta semântica: verde=execução saudável, azul=chat ativo, roxo=handoff, âmbar=alerta humano, vermelho=erro. */
const LIVE_LABEL: Record<string, string> = {
  working: 'Ativo',
  reviewing: 'Revisando',
  waiting: 'Aguardando',
  'needs-you': 'Needs you',
  blocked: 'Bloqueado',
  idle: 'Disponível'
}

const LIVE_CLASS: Record<string, string> = {
  working: 'st-work',
  reviewing: 'st-rev',
  waiting: 'st-wait',
  'needs-you': 'st-needs',
  blocked: 'st-error',
  idle: 'st-idle'
}

const root = document.getElementById('root') as HTMLElement
const drawer = document.getElementById('drawer') as HTMLElement
const backdrop = document.getElementById('drawer-backdrop') as HTMLElement

const STARTER_TEAM_LEAD_COMMAND =
  "orca bot create --offer --name 'Team Lead' --purpose 'Coordinate tasks, keep items organized with clear done criteria, and propose specialist bots on demand via orca bot create --offer.'"

type QuickFilter =
  | 'all'
  | 'needs'
  | 'working'
  | 'reviewing'
  | 'waiting'
  | 'error'

const FOCUS_MODE_STORAGE_KEY = 'team-flow-cockpit:focus-mode:v1'

interface FocusModeStorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function focusModeStorage(): FocusModeStorageLike | null {
  try {
    if (typeof globalThis === 'undefined') return null
    const candidate = (globalThis as { localStorage?: Partial<FocusModeStorageLike> }).localStorage
    if (
      !candidate ||
      typeof candidate.getItem !== 'function' ||
      typeof candidate.setItem !== 'function'
    ) {
      return null
    }
    return candidate as FocusModeStorageLike
  } catch {
    return null
  }
}

function loadSavedFocusMode(): boolean {
  const storage = focusModeStorage()
  if (!storage) return false
  try {
    const raw = storage.getItem(FOCUS_MODE_STORAGE_KEY)
    return raw === '1' || raw === 'true'
  } catch {
    return false
  }
}

function saveFocusMode(enabled: boolean): void {
  const storage = focusModeStorage()
  if (!storage) return
  try {
    storage.setItem(FOCUS_MODE_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    return
  }
}

let snapshot: TelemetrySnapshot | null = null
let engineFilter: 'all' | 'antigravity' | 'opencode' = 'all'
let quickFilter: QuickFilter = 'all'
let botStateFilter: BotStateFilter = 'all'
let hostFilter: HostFilterValue = HOST_FILTER_ALL
let selectedBotId: string | null = null
/** Chave composta do item selecionado no Drawer (`itemCompositeKey`), não só o número. */
let selectedItem: string | null = null
let activatingPairedServer: string | null = null
let descriptionExpanded = false
let drawerMenuOpen = false
let refreshing = false
let sysPopoverOpen = false
let sysMeasureResult: MemoryDiagnosticsResult | null = null
let sysMeasuring = false
let diagPopoverOpen = false
let legendPopoverOpen = false
let focusMode = loadSavedFocusMode()
const expandedIdleBots = new Set<string>()
const expandedBotCharts = new Set<string>()
const expandedThreadCharts = new Set<string>()
const expandedBotRecent = new Set<string>()
const expandedBotDelegations = new Set<string>()
const expandedIdleHomes = new Set<string>()
let itemsTab: 'active' | 'backlog' | 'completed' = 'active'
let pipelineViewMode: PipelineViewMode = loadSavedPipelineViewMode()
let beltExpandedEmpty = false
let activityFilter: ActivityFilter = loadSavedActivityFilter()
/** Card do Kanban com o menu ⋯ aberto (chave composta estável do item) ou null. */
let kanbanMenuOpenKey: string | null = null
const expandedToolLogs = new Set<string>()
const expandedActivityIds = new Set<string>()
/** Backlog manual + overrides de `planned` trazidos para Ativos (persistidos em localStorage). */
const backlogState = loadBacklogState()
let doneHistoryWindow: DoneHistoryWindow = '7d'
let doneHistoryOutcome: DoneHistoryOutcome = 'all'
let doneHistoryItems: DoneHistoryItem[] = []
let doneHistoryLoading = false
let doneHistoryError: string | null = null
let doneHistoryTruncated = false
let doneHistoryLoadedWindow: DoneHistoryWindow | null = null
let doneHistorySeq = 0
let selectedDoneItem: DoneHistoryItem | null = null
const openTerminalPeeks = new Map<string, TerminalPeekViewState>()
const terminalPeekReqSeq = new Map<string, number>()
let openWorkerReport: { itemKey: string; dispatchId: string } | null = null
const workerReportCache = new Map<string, WorkerReportDetails>()
const workerReportLoading = new Map<string, number>()
let workerReportSeq = 0
const ITEM_INSIGHTS_TTL_MS = 20_000
interface ItemInsightsCacheEntry {
  fetchedAtMs: number
  updatedAtMs?: number
  data: ItemInsights
}
const itemInsightsCache = new Map<string, ItemInsightsCacheEntry>()
let itemInsightsLoadingKey: string | null = null
let itemInsightsReqSeq = 0
let customBotOrder: string[] = loadSavedBotOrder()
let botOrderMode: BotOrderMode = loadSavedBotMode()
let botsGridHovered = false
let frozenBotOrderIds: string[] | null = null
let draggingBotId: string | null = null
let dragArmState: BotDragArmState = emptyBotDragArmState()
let currentDropTargetId: string | null = null
let dragOriginBlocked = false
let lastDragEndAt = 0
let pendingSnapshot: TelemetrySnapshot | null = null
/** Chave estrutural do último render completo; evita `root.innerHTML` redundante. */
let lastRenderedViewKey = ''
let lastStructuralSnapshot: TelemetrySnapshot | null = null
let lastStructuralSignature = ''
/** Threads expandidas manualmente; as demais começam recolhidas. */
const expandedThreads = new Set<string>()
const expandedTaskChecklists = new Set<string>()
const collapsedTaskChecklists = new Set<string>()
const expandedDrawerDone = new Set<string>()
const expandedDrawerAudit = new Set<string>()
const RELATIVE_TICK_MS = 15_000
let relativeTicker: ReturnType<typeof setInterval> | null = null
let ordinalIndexSnapshot: TelemetrySnapshot | null = null
let ordinalIndexCache: WorkerOrdinalIndex = buildWorkerOrdinalIndex(null)
const boundHoverGrids = new WeakSet<HTMLElement>()

/** Numeracao Worker #N estavel por snapshot (item/bot, ordem cronologica; ctx_ intacto). */
function currentWorkerOrdinalIndex(): WorkerOrdinalIndex {
  if (ordinalIndexSnapshot !== snapshot) {
    ordinalIndexSnapshot = snapshot
    ordinalIndexCache = buildWorkerOrdinalIndex(snapshot)
  }
  return ordinalIndexCache
}

/** Inclui o item aberto no Drawer (ex.: Finalizados fora do snapshot) na numeracao Worker #N. */
function currentWorkerOrdinalIndexForItem(item?: TaskFlowItem | null): WorkerOrdinalIndex {
  const base = currentWorkerOrdinalIndex()
  if (!item || !snapshot) return base
  const ids: string[] = []
  for (const id of item.linkedDispatches ?? []) ids.push(id)
  for (const id of Object.keys(item.usage?.dispatches ?? {})) ids.push(id)
  for (const node of item.timelineNodes ?? []) {
    if (node.kind === 'worker' && node.dispatchId) ids.push(node.dispatchId)
  }
  for (const session of item.usage?.delegatedSessions ?? []) {
    for (const id of session.workerDispatchIds ?? []) ids.push(id)
  }
  const missing = ids.some((id) => id.trim() && workerOrdinalFor(base, id) === undefined)
  if (!missing) return base
  const items = [
    ...(snapshot.items ?? []).filter(
      (candidate) => !(candidate.number === item.number && candidate.ownerBotId === item.ownerBotId)
    ),
    item
  ]
  return buildWorkerOrdinalIndex({ ...snapshot, items })
}

function currentDrawerItem(): TaskFlowItem | null {
  if (!snapshot) return null
  const activeItem =
    selectedItem === null
      ? undefined
      : snapshot.items.find((candidate) => itemOpenKey(candidate, snapshot) === selectedItem)
  if (activeItem) return activeItem
  return selectedDoneItem ? doneHistoryItemToDrawerItem(selectedDoneItem, snapshot.bots) : null
}

function currentDrawerItemKey(): string {
  if (selectedItem !== null) return selectedItem
  return selectedDoneItem ? `done:${selectedDoneItem.key}` : ''
}

function workerReportInputFor(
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

async function loadWorkerReport(dispatchId: string, input: WorkerReportInput): Promise<void> {
  const seq = ++workerReportSeq
  workerReportLoading.set(dispatchId, seq)
  renderDrawer()
  try {
    const result = await orca.plugin.request('action:worker-report', input)
    if (result && typeof result === 'object') {
      workerReportCache.set(dispatchId, result as WorkerReportDetails)
    }
  } catch (error) {
    workerReportCache.set(dispatchId, {
      ...input,
      dispatchId,
      found: false,
      error: error instanceof Error ? error.message : String(error)
    })
  } finally {
    if (workerReportLoading.get(dispatchId) === seq) workerReportLoading.delete(dispatchId)
    if (openWorkerReport?.dispatchId === dispatchId) renderDrawer()
  }
}

function toggleWorkerReport(dispatchIdRaw: string): void {
  const dispatchId = (dispatchIdRaw ?? '').trim()
  if (!dispatchId || !snapshot) return
  const item = currentDrawerItem()
  if (!item) return
  const itemKey = currentDrawerItemKey()
  if (openWorkerReport?.dispatchId === dispatchId && openWorkerReport.itemKey === itemKey) {
    openWorkerReport = null
    renderDrawer()
    return
  }
  openWorkerReport = { itemKey, dispatchId }
  const ordinals = currentWorkerOrdinalIndexForItem(item)
  const node = dispatchNodeFor(item, dispatchId)
  const ownerBot = snapshot.bots.find((candidate) => candidate.id === item.ownerBotId)
  const input = workerReportInputFor(item, dispatchId, ownerBot, ordinals, node)
  renderDrawer()
  void loadWorkerReport(dispatchId, input)
}

function workerReportBlockHtml(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  ordinals: WorkerOrdinalIndex
): string {
  if (!openWorkerReport) return ''
  if (openWorkerReport.itemKey !== currentDrawerItemKey()) return ''
  const dispatchId = openWorkerReport.dispatchId
  const node = dispatchNodeFor(item, dispatchId)
  const input = workerReportInputFor(item, dispatchId, ownerBot, ordinals, node)
  const details = workerReportCache.get(dispatchId)
  const loading = workerReportLoading.has(dispatchId)
  return renderWorkerReportHtml(details, input, { loading })
}

function itemInsightsKeyFor(item: TaskFlowItem): string {
  return `${item.ownerBotId ?? ''}:${item.number}`
}

function itemInsightsUpdatedAtMs(item: TaskFlowItem): number | undefined {
  return typeof item.updatedAtMs === 'number' && Number.isFinite(item.updatedAtMs)
    ? item.updatedAtMs
    : undefined
}

function itemInsightsInputFor(item: TaskFlowItem): ItemInsightsInput {
  const updatedAtMs = itemInsightsUpdatedAtMs(item)
  const bots = (snapshot?.bots ?? []).map((bot) => ({
    id: bot.id,
    ...(bot.name ? { name: bot.name } : {}),
    ...(bot.folder ? { folder: bot.folder } : {}),
    ...(bot.hostId ? { hostId: bot.hostId } : {})
  }))
  const sessionBots =
    snapshot?.sessionBots && Object.keys(snapshot.sessionBots).length > 0
      ? snapshot.sessionBots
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

function emptyItemInsightsFallback(item: TaskFlowItem, error?: string): ItemInsights {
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

function isItemInsightsPayload(value: unknown): value is ItemInsights {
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

function itemInsightsCacheIsFresh(
  entry: ItemInsightsCacheEntry | undefined,
  item: TaskFlowItem
): boolean {
  if (!entry) return false
  if (Date.now() - entry.fetchedAtMs > ITEM_INSIGHTS_TTL_MS) return false
  return entry.updatedAtMs === itemInsightsUpdatedAtMs(item)
}

function resetItemInsightsLoading(): void {
  itemInsightsReqSeq += 1
  itemInsightsLoadingKey = null
}

async function ensureItemInsightsLoaded(item: TaskFlowItem): Promise<void> {
  const key = itemInsightsKeyFor(item)
  if (itemInsightsCacheIsFresh(itemInsightsCache.get(key), item)) return
  if (itemInsightsLoadingKey === key) return
  const seq = ++itemInsightsReqSeq
  itemInsightsLoadingKey = key
  const input = itemInsightsInputFor(item)
  const updatedAtMs = input.updatedAtMs
  const storeFallback = (error?: string): void => {
    itemInsightsCache.set(key, {
      fetchedAtMs: Date.now(),
      ...(updatedAtMs !== undefined ? { updatedAtMs } : {}),
      data: emptyItemInsightsFallback(item, error)
    })
  }
  try {
    // Cede o turno para não reentrar em renderDrawer() se o request lançar de forma síncrona.
    await Promise.resolve()
    if (itemInsightsReqSeq !== seq || itemInsightsLoadingKey !== key) return
    const result = await orca.plugin.request('action:item-insights', input)
    if (itemInsightsReqSeq !== seq || itemInsightsLoadingKey !== key) return
    if (isItemInsightsPayload(result)) {
      itemInsightsCache.set(key, {
        fetchedAtMs: Date.now(),
        ...(updatedAtMs !== undefined ? { updatedAtMs } : {}),
        data: result
      })
    } else {
      storeFallback()
    }
  } catch (error) {
    if (itemInsightsReqSeq !== seq || itemInsightsLoadingKey !== key) return
    storeFallback(error instanceof Error ? error.message : String(error))
  } finally {
    if (itemInsightsReqSeq === seq && itemInsightsLoadingKey === key) {
      itemInsightsLoadingKey = null
      const drawerItem = currentDrawerItem()
      if (drawerItem && itemInsightsKeyFor(drawerItem) === key) renderDrawer()
    }
  }
}

function freshDrawerInsights(item: TaskFlowItem): ItemInsights | undefined {
  const entry = itemInsightsCache.get(itemInsightsKeyFor(item))
  return itemInsightsCacheIsFresh(entry, item) ? entry?.data : undefined
}

function drawerItemInsightsHtml(item: TaskFlowItem, str: PanelStrings): string {
  const key = itemInsightsKeyFor(item)
  const entry = itemInsightsCache.get(key)
  const fresh = itemInsightsCacheIsFresh(entry, item)
  if (!fresh && itemInsightsLoadingKey !== key) void ensureItemInsightsLoaded(item)
  const loading = !fresh && itemInsightsLoadingKey === key
  const auditExpanded = expandedDrawerAudit.has(currentDrawerItemKey())
  return renderItemInsightsHtml(
    {
      loading,
      ...(fresh && entry ? { insights: entry.data } : {}),
      auditExpanded
    },
    str
  )
}

/** `generatedAtMs` fica só no carimbo "atualizado em"; tempos relativos usam o relógio local. */
function relativeNow(snap: TelemetrySnapshot | null = snapshot): number {
  return Math.max(Date.now(), snap?.generatedAtMs ?? 0)
}

function itemOpenKey(
  item: Pick<TaskFlowItem, 'number' | 'ownerBotId' | 'linkedWorkspaceHostId'>,
  snap: TelemetrySnapshot | null = snapshot
): string {
  return itemCompositeKey(item, snap?.bots ?? [])
}

function classificationOfItem(
  item: TaskFlowItem,
  snap: TelemetrySnapshot | null = snapshot
): EsteiraClassification {
  return classifyTaskFlowItem(item, {
    bots: snap?.bots ?? [],
    edges: snap?.edges ?? []
  })
}

function effectiveItem(item: TaskFlowItem, snap: TelemetrySnapshot | null = snapshot): TaskFlowItem {
  return withEffectiveStage(item, { bots: snap?.bots ?? [], edges: snap?.edges ?? [] })
}

function backlogDecisionOfItem(
  item: TaskFlowItem,
  snap: TelemetrySnapshot | null = snapshot
): BacklogDecision {
  const classification = classificationOfItem(item, snap)
  return decideBacklogPlacement(
    {
      status: item.status,
      key: itemOpenKey(item, snap),
      activeWorkerNow: classification.hasActiveWorker
    },
    backlogState
  )
}

/** Reconcilia o Backlog com o snapshot: fechados somem e itens urgentes/ativos voltam para Ativos. */
function syncBacklogState(snap: TelemetrySnapshot | null = snapshot): void {
  if (!snap) return
  const entries = snap.items.map((item) => ({
    key: itemOpenKey(item, snap),
    status: item.status,
    activeWorkerNow: classificationOfItem(item, snap).hasActiveWorker
  }))
  if (reconcileBacklogState(backlogState, entries)) {
    saveBacklogState(backlogState)
  }
}

function backlogActionButtonHtml(
  item: TaskFlowItem,
  key: string,
  inBacklog: boolean,
  className: string,
  compact = false
): string {
  const action = inBacklog ? 'active' : 'backlog'
  const label = inBacklog ? 'Trazer p/ Ativos' : compact ? 'Backlog' : 'Mover p/ Backlog'
  const title = inBacklog
    ? 'Trazer para Ativos (Backlog local do cockpit; não altera o status do item no Orca)'
    : compact
      ? 'Mover para o Backlog local do cockpit (não altera o status do item no Orca)'
      : 'Mover para o Backlog local do cockpit (some da aba Ativos; não altera o status do item no Orca)'
  return `<button type="button" class="${esc(className)}" data-backlog-action="${action}" data-backlog-key="${esc(key)}" title="${esc(title)}">${esc(label)}</button>`
}

function applyItemBacklogAction(item: TaskFlowItem, action: 'backlog' | 'active'): boolean {
  const key = itemOpenKey(item, snapshot)
  const changed =
    action === 'backlog'
      ? moveItemToBacklog(backlogState, key)
      : bringItemToActive(backlogState, key, item.status)
  if (changed) saveBacklogState(backlogState)
  return changed
}

function handleBacklogActionTarget(target: HTMLElement, event: Event): boolean {
  const action = target.dataset.backlogAction
  if (!action) return false
  event.stopPropagation?.()
  kanbanMenuOpenKey = null
  const key = target.dataset.backlogKey ?? ''
  const item = key && snapshot ? snapshot.items.find((candidate) => itemOpenKey(candidate, snapshot) === key) : undefined
  if (!item) return true
  applyItemBacklogAction(item, action === 'active' ? 'active' : 'backlog')
  render()
  return true
}

function workerItemOpenKey(worker: WorkerExecution, parentBot: BotNode): string {
  if (snapshot && worker.itemNumber != null) {
    const linked = snapshot.items.find(
      (candidate) =>
        candidate.number === worker.itemNumber &&
        (candidate.ownerBotId === parentBot.id ||
          candidate.linkedDispatches.includes(worker.dispatchId))
    )
    if (linked) return itemCompositeKey(linked, snapshot.bots)
  }
  return itemOpenKey({
    number: worker.itemNumber ?? 0,
    ownerBotId: worker.parentBotId || parentBot.id,
    linkedWorkspaceHostId: worker.hostId ?? parentBot.hostId
  })
}

/** Guarda runtime do payload vindo do worker (evento `snapshot` ou resposta IPC). */
function isSnapshotPayload(value: unknown): value is TelemetrySnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.revision === 'number' &&
    Number.isFinite(record.revision) &&
    typeof record.generatedAtMs === 'number' &&
    Array.isArray(record.bots) &&
    Array.isArray(record.items) &&
    Boolean(record.sessionBots && typeof record.sessionBots === 'object')
  )
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function assetUrl(src: string | null): string {
  if (!src) return ''
  if (/^(data:|https?:)/.test(src)) return src
  return `../${src.replace(/^\.\//, '')}`
}

function initials(name: string): string {
  const parts = name
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 2)
  return parts.map((part) => part.charAt(0).toUpperCase()).join('') || '?'
}

function avatarHtml(
  avatar: AvatarSource,
  accent: string,
  name: string,
  size: 'sm' | 'xs' | ''
): string {
  const cls = `avatar${size ? ` ${size}` : ''}`
  const fallbackText = esc(initials(name))
  if (avatar.src) {
    return `<span class="${cls}" style="background:${esc(accent)}" data-fallback="${fallbackText}"><img src="${esc(assetUrl(avatar.src))}" alt="" loading="lazy" draggable="false" /></span>`
  }
  return `<span class="${cls}" style="background:${esc(accent)}">${fallbackText}</span>`
}

function chatOriginAvatarHtml(origin: ChatOriginResult): string {
  if (origin.sender) {
    return `<span class="avatar chat-origin-avatar" style="background:${esc(origin.sender.accentHex)}" title="${esc(origin.sentByLabel)}" aria-hidden="true" data-chat-origin-bot="${esc(origin.sender.id)}"><img src="${esc(assetUrl(origin.sender.avatarSrc))}" alt="" loading="lazy" draggable="false" /></span>`
  }
  return '<span class="avatar chat-origin-avatar chat-origin-avatar-fallback" aria-hidden="true">💬</span>'
}

function modelStatusHint(status?: string): string {
  if (status === 'unspecified') return 'Host não informou provider/model; usando o padrão do motor'
  return 'Modelo real informado pelo host'
}

/** Ícone oficial do agente (opencode, antigravity, claude e demais agentes com ícone). */
function engineIconTag(agent: string | undefined): string {
  const src = agentIconFor(agent)
  if (!src) return ''
  return `<img class="engine-icon" src="${esc(assetUrl(src))}" alt="" loading="lazy" draggable="false" />`
}

/** Nome real do motor para exibição: nunca devolve `"other"` cru. */
function botEngineName(bot: BotNode): string {
  const raw = (bot.rawAgent ?? '').trim()
  return engineLabel(raw || bot.agent)
}

/** Modelo real confirmado do bot; `null` quando não há modelo real (nunca inventa). */
function realBotModelText(bot: BotNode): string | null {
  if (!bot.modelStatus || bot.modelStatus === 'unspecified') return null
  const compact = compactModelLabel(bot.modelLabel)
  const short = compact ? shortModelName(compact) : ''
  const candidate = (short || (bot.modelLabel ?? '').trim()).trim()
  if (!candidate) return null
  if (/modelo\s+n[ãa]o\s+especificad/i.test(candidate)) return null
  return candidate
}

function botEngineTitle(bot: BotNode): string {
  const model = realBotModelText(bot)
  const effort = classifyEffort(bot.effort)
  if (model) {
    return `Motor ${botEngineName(bot)} · ${bot.modelLabel}${effort ? ` · esforço: ${effort.text}` : ''} · ${modelStatusHint(bot.modelStatus)}`
  }
  return `Motor ${botEngineName(bot)} · ${modelStatusHint(bot.modelStatus)}`
}

function enginePill(bot: BotNode): string {
  const title = botEngineTitle(bot)
  const cls = `pill ${bot.agent === 'antigravity' ? 'ag' : bot.agent === 'opencode' ? 'oc' : 'other'}`
  const raw = (bot.rawAgent ?? '').trim()
  const label = raw
    ? `${engineIconTag(raw)}${esc(engineLabel(raw))}`
    : `${engineIconTag(bot.agent)}${esc(engineLabel(bot.agent))}`
  return `<span class="${cls}" title="${esc(title)}">${label}</span>`
}

function engineShortPill(bot: BotNode): string {
  const title = botEngineTitle(bot)
  const raw = (bot.rawAgent ?? '').trim()
  const src = agentIconFor(raw || bot.agent)
  const glyph = src
    ? `<img src="${esc(assetUrl(src))}" alt="" loading="lazy" draggable="false" />`
    : '<span class="sym-fallback" aria-hidden="true">⚙</span>'
  return `<span class="pill sym" title="${esc(title)}">${glyph}</span>`
}

const EFFORT_WARN_SVG =
  '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.3 15.2 14H0.8L8 1.3zm-.75 4.7v4h1.5V6h-1.5zm0 5.2v1.5h1.5v-1.5h-1.5z"/></svg>'

function botModelPill(bot: BotNode): string {
  const model = realBotModelText(bot)
  if (!model) return ''
  const display = shortModelDisplayName(model) || model
  const effort = classifyEffort(bot.effort)
  const title = `Modelo real: ${bot.modelLabel}${effort ? ` · esforço: ${effort.text}` : ''}`
  return `<span class="pill bot-model model is-default" title="${esc(title)}">${esc(display)}</span>`
}

function effortPillTitle(effort: ClassifiedEffort, effortSource?: string | null): string {
  if (effort.tone === 'warn') {
    return `Esforço: ${effort.text} — abaixo do esperado`
  }
  const source = (effortSource ?? '').trim().toLowerCase()
  return source === 'default'
    ? `Esforço: ${effort.text} (padrão do modelo)`
    : `Esforço: ${effort.text}`
}

function botEffortPill(bot: BotNode): string {
  const effort = classifyEffort(bot.effort)
  if (!effort) return ''
  const title = effortPillTitle(effort, bot.effortSource)
  if (effort.tone === 'warn') {
    return `<span class="pill eff-warn pa-effort" title="${esc(title)}">${EFFORT_WARN_SVG}${esc(effort.text)}</span>`
  }
  return `<span class="pill eff-neutral pa-effort" title="${esc(title)}">${esc(effort.text)}</span>`
}

function roundBarsHtml(
  series: TokenRoundSeries,
  limit: number,
  maxBars: number,
  kind: 'chat' | 'worker'
): string {
  if (!series || series.total <= 0 || series.rounds.length === 0) return ''
  const visible = series.rounds.slice(-maxBars)
  const firstIndex = series.rounds.length - visible.length
  const maxContext = Math.max(...visible.map((round) => round.context), 1)
  const maxHeight = kind === 'chat' ? 34 : 22
  const bars = visible
    .map((round, offset) => {
      const index = firstIndex + offset
      const number = roundNumberAt(series, index)
      const tier = contextTier(round.context, limit)
      const height = Math.max(4, Math.round((round.context / maxContext) * maxHeight))
      const newRatio = round.context > 0 ? round.input / round.context : 0
      const newHeight =
        round.input > 0 ? Math.max(1, Math.round(height * Math.min(1, newRatio))) : 0
      const title = formatRoundTooltip(
        number,
        round,
        limit,
        formatBrasiliaHourMinute(round.atMs)
      )
      const borderClass = tier === 'green' ? '' : ` ctx-border-${tier}`
      return `<span class="rr-bar${borderClass}" data-round="${number}" data-ctx-tier="${tier}" style="height:${height}px" title="${esc(title)}"><span class="rr-bar-new" style="height:${newHeight}px"></span></span>`
    })
    .join('')
  const summary = formatSeriesSummary(series, limit)
  const title = `${formatRoundCount(series.total)} (exibindo últimas ${visible.length}) · ${summary}`
  return `<span class="rounds-bars ${kind}" role="img" aria-label="${esc(`${formatRoundCount(series.total)}: ${summary}`)}" title="${esc(title)}">${bars}</span>`
}

function botScopeLabel(bot: Pick<BotNode, 'chatScopeLabel'>): string {
  return (bot.chatScopeLabel ?? '').trim() || 'Home'
}

/** `true` quando a série da Home é explicitamente limpa (pós-`/clear` ou sessão virgem). */
function botCleanHome(bot: Pick<BotNode, 'chatRounds'>): boolean {
  return bot.chatRounds?.clean === true
}

function botScopeSummary(bot: BotNode): { summary: string; title: string } {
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

function botScopeSpanHtml(scope: { summary: string; title: string }): string {
  return scope.summary
    ? `<span class="bot-chart-scope pa-row-scope" title="${esc(scope.title)}">${esc(scope.summary)}</span>`
    : ''
}

function botChartSeries(bot: BotNode): TokenRoundSeries | undefined {
  return bot.chatRounds &&
    bot.chatRounds.clean !== true &&
    Number.isFinite(bot.chatRounds.total) &&
    bot.chatRounds.total > 0 &&
    bot.chatRounds.rounds.length > 0
    ? bot.chatRounds
    : undefined
}

/** Contexto e rodadas factuais do chat secundário `--chat new` (nunca NaN/undefined/separador órfão). */
function recentNonHomeChatMeta(chat: RecentNonHomeChat): string {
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

function botChannelActivityFor(
  bot: BotNode,
  now: number,
  locale: PanelLocale = activePanelLocale()
): BotCardActivity {
  return deriveBotCardActivity({ bot, workers: bot.activeWorkers, nowMs: now, locale })
}

let activeCardActivitiesByBotId: ReadonlyMap<string, BotCardActivity> | null = null

function cardActivitiesByBotIdFor(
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

function cardActivityFor(bot: BotNode, now: number, locale: PanelLocale): BotCardActivity {
  return (
    activeCardActivitiesByBotId?.get(bot.id) ?? botChannelActivityFor(bot, now, locale)
  )
}

function recentChatActivityMs(chat: RecentNonHomeChat): number | undefined {
  const value = chat.lastActivityAtMs ?? chat.activityAtMs
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function chatAgoText(atMs: number | undefined, now: number): string {
  if (typeof atMs !== 'number' || !Number.isFinite(atMs) || atMs <= 0) return 'Sem atividade'
  const minutes = Math.floor(Math.max(0, now - atMs) / 60_000)
  if (minutes < 1) return 'Agora'
  if (minutes < 60) return `Há ${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Há ${hours}h`
  return `Há ${Math.floor(hours / 24)}d`
}

function chatAgoPillText(atMs: number | undefined, now: number): string {
  return `○ ${chatAgoText(atMs, now)}`
}

function chatAgoStateText(chat: RecentNonHomeChat, now: number): string {
  return chatAgoPillText(recentChatActivityMs(chat), now)
}

function sameChatId(left: string | null | undefined, right: string | null | undefined): boolean {
  const first = (left ?? '').trim().toLowerCase()
  const second = (right ?? '').trim().toLowerCase()
  return Boolean(first && second && first === second)
}

function chatMatchesActiveChat(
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

function recentChatListedInSubcards(bot: BotNode, chatId: string): boolean {
  const key = chatId.trim().toLowerCase()
  if (!key) return false
  const sessionDispatch = `session:${bot.id}:${key}`.toLowerCase()
  return botParallelSubcards(bot).some((worker) => {
    if ((worker.chatId ?? '').trim().toLowerCase() === key) return true
    return worker.dispatchId.trim().toLowerCase() === sessionDispatch
  })
}

function recentNonHomeChatHtml(
  bot: BotNode,
  now: number = relativeNow(),
  bots: readonly BotNode[] = snapshot?.bots ?? []
): string {
  const locale = activePanelLocale(snapshot)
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
  const origin = resolveChatOrigin(chat, bots, activePanelLocale(snapshot))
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

function botHomeChecklistFor(bot: BotNode): SessionTaskChecklist | null {
  return !botHomeIsClean(bot) && hasTaskChecklist(bot.homeTasks) ? bot.homeTasks : null
}

function botChatChecklistFor(bot: BotNode): SessionTaskChecklist | null {
  const chat = bot.recentNonHomeChat
  if (!chat) return null
  const chatId = (chat.chatId || chat.sessionId || '').trim()
  if (!chatId || recentChatListedInSubcards(bot, chatId)) return null
  return hasTaskChecklist(chat.tasks) ? chat.tasks : null
}

interface BotRecentCollapseState {
  recent: BotCardRecentCollapse
  homeChecklist: SessionTaskChecklist | null
  chatChecklist: SessionTaskChecklist | null
  homeChecklistCollapsed: boolean
  chatChecklistCollapsed: boolean
  collapseInactiveChat: boolean
  hasCollapsedRecent: boolean
  summaryText: string | null
}

function botRecentCollapseStateFor(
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

function botRecentCollapseHtmlInner(
  bot: BotNode,
  now: number,
  locale: PanelLocale,
  bots: readonly BotNode[],
  state: BotRecentCollapseState
): string {
  if (!state.hasCollapsedRecent || !state.summaryText) return ''
  const expanded = expandedBotRecent.has(bot.id)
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

function botRecentCollapseSlotHtml(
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

function recentNonHomeChatSlotHtml(bot: BotNode, now: number = relativeNow()): string {
  const bots = snapshot?.bots ?? [bot]
  const locale = activePanelLocale(snapshot)
  const activity = cardActivityFor(bot, now, locale)
  const state = botRecentCollapseStateFor(bot, activity, now, locale, bots)
  const inner = state.collapseInactiveChat ? '' : recentNonHomeChatHtml(bot, now, bots)
  return `<div class="bot-recent-chat-slot" data-recent-chat-slot="${esc(bot.id)}">${inner}</div>`
}

function botHomeCollapseStateFor(
  bot: BotNode,
  activity: BotCardActivity,
  locale: PanelLocale,
  contextRing?: ContextRingModel
): BotCardHomeCollapse {
  const cap = botEffectiveContextCap(bot)
  const ring = contextRing ?? buildContextRingModel(bot.chatRounds, cap)
  return deriveBotCardHomeCollapse({ bot, activity, contextRing: ring, locale })
}

function botRowFootSlotHtml(bot: BotNode, now: number): string {
  return `<div class="pa-row-foot bot-row-foot" data-bot-row-foot="${esc(bot.id)}">${botFootInnerHtml(bot, now)}</div>`
}

function botChartSlotHtml(bot: BotNode, now: number): string {
  return `<div class="bot-chart-slot" data-bot-chart-slot="${esc(bot.id)}">${botChartAreaForPatch(bot, now)}</div>`
}

function botHomePromptLineFor(bot: BotNode, now: number): string {
  const attentionKinds = botAttentionKinds(bot)
  const visual = botVisualStateFor(bot, attentionKinds, now)
  const lastAtMs = botLastActivityMs(bot)
  const recency = formatRoundRecency(lastAtMs, now, {
    activeNow: visual.isExecuting,
    inactiveHours: visual.isInactive ? undefined : Number.MAX_SAFE_INTEGER
  })
  return botHomePromptLine(bot, botHomeSession(bot), recency.stale)
}

function botHomeCollapseSlotInnerHtml(
  bot: BotNode,
  activity: BotCardActivity,
  now: number,
  locale: PanelLocale,
  homeCollapse: BotCardHomeCollapse,
  promptHtml?: string
): string {
  if (!homeCollapse.shouldCollapseHome || !homeCollapse.collapsedSummaryText) return ''
  const summary = homeCollapse.collapsedSummaryText
  const expanded = expandedIdleHomes.has(bot.id)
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

function botHomeCollapseSlotHtml(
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

function botActiveDelegationFor(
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
    activitiesByBotId: activeCardActivitiesByBotId ?? undefined
  })
}

function botDelegationAvatarHtml(target: BotDelegationTargetSummary): string {
  const src = target.avatarSrc || target.mascot
  return `<span class="avatar xs bot-delegation-avatar" data-delegation-target="${esc(target.botId)}" style="background:${esc(target.accent)}" data-fallback="${esc(initials(target.botName))}" title="${esc(target.botName)}" aria-hidden="true"><img src="${esc(assetUrl(src))}" alt="" loading="lazy" draggable="false" /></span>`
}

function botDelegationPillTargetsHtml(delegation: BotActiveDelegationSummary): string {
  if (delegation.targets.length > 1) {
    const avatars = delegation.visibleTargets.map((target) => botDelegationAvatarHtml(target)).join('')
    return `<span class="bot-delegation-avatars">${avatars}</span><span class="bot-delegation-multi-label">${esc(delegation.pillMultipleText)}</span>`
  }
  const target = delegation.visibleTargets[0]
  if (!target) return ''
  return `<span class="bot-delegation-target" data-delegation-target="${esc(target.botId)}">${botDelegationAvatarHtml(target)}<span class="bot-delegation-target-name" title="${esc(target.botName)}">${esc(target.botName)}</span></span>`
}

function botDelegationPillInnerHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  if (!delegation.hasActiveDelegation) return ''
  const expanded = expandedBotDelegations.has(bot.id)
  return `<button type="button" class="bot-delegation-toggle" data-bot-delegation-toggle="${esc(bot.id)}" aria-expanded="${expanded ? 'true' : 'false'}" aria-label="${esc(delegation.pillAriaLabel)}" title="${esc(delegation.pillAriaLabel)}">
      <span class="bot-delegation-arrow" aria-hidden="true">↗</span>
      ${botDelegationPillTargetsHtml(delegation)}
      <span class="bot-delegation-sep" aria-hidden="true">·</span>
      <span class="bot-delegation-live-short bot-delegation-live-short-${delegation.pillLiveTone}">${esc(delegation.pillLiveShortText)}</span>
      <span class="bot-delegation-chevron" aria-hidden="true">${expanded ? '▴' : '▾'}</span>
    </button>`
}

function botDelegationPillSlotHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  const inner = botDelegationPillInnerHtml(bot, delegation)
  return inner
    ? `<span class="bot-delegation-pill-slot" data-dom-key="bot-delegation-pill:${esc(bot.id)}" data-bot-delegation-slot="${esc(bot.id)}">${inner}</span>`
    : ''
}

function botDelegationLiveLineHtml(line: BotDelegationLiveLine): string {
  const statusLabel = line.statusLabel
  const statusIndex = statusLabel ? line.text.lastIndexOf(statusLabel) : -1
  const statusHtml =
    statusIndex >= 0
      ? `${esc(line.text.slice(0, statusIndex))}<span class="bot-delegation-live-status bot-delegation-live-status-${line.liveTone}">${esc(statusLabel)}</span>`
      : esc(line.text)
  return `<div class="bot-delegation-live-line bot-delegation-live-line-${line.liveTone}" data-delegation-live-tone="${line.liveTone}" title="${esc(line.text)}">${statusHtml}</div>`
}

function botDelegationEntryHtml(entry: BotDelegationDropdownEntry): string {
  const titleText = `${entry.itemNumberLabel ? `${entry.itemNumberLabel} · ` : ''}${entry.title}`
  const itemHtml =
    entry.canOpenDrawer && entry.itemId
      ? `<button type="button" class="bot-delegation-item-link" data-open-item="${esc(entry.itemId)}" title="${esc(titleText)}">${esc(titleText)} ↗</button>`
      : `<div class="bot-delegation-item-static" title="${esc(titleText)}">${esc(titleText)}</div>`
  const lines = entry.targetLines.map(botDelegationLiveLineHtml).join('')
  return `<div class="bot-delegation-entry">${itemHtml}${lines}</div>`
}

function botDelegationDropdownInnerHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  if (!delegation.hasActiveDelegation || !expandedBotDelegations.has(bot.id)) return ''
  const entries = delegation.entries.map((entry) => botDelegationEntryHtml(entry)).join('')
  return entries ? `<div class="bot-delegation-dropdown">${entries}</div>` : ''
}

function botDelegationDropdownSlotHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  const inner = botDelegationDropdownInnerHtml(bot, delegation)
  return inner
    ? `<div class="bot-delegation-dropdown-slot" data-dom-key="bot-delegation-dropdown:${esc(bot.id)}" data-bot-delegation-dropdown-slot="${esc(bot.id)}">${inner}</div>`
    : ''
}

function botStateSlotHtml(bot: BotNode): string {
  if (botCleanHome(bot)) return ''
  const roundsTotal =
    bot.chatRounds && Number.isFinite(bot.chatRounds.total) && bot.chatRounds.total > 0
      ? bot.chatRounds.total
      : null
  return roundsTotal === null ? botEmptyTelemetryTag(bot) : ''
}

function parseBrtDateTimeMs(value: string | undefined): number | undefined {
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

function botLastActivityMs(bot: BotNode): number | undefined {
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

function botProviderDisplay(bot: BotNode): { rawAgent: string; label: string } {
  const liveProvider = (bot.liveProvider ?? '').trim()
  const rawAgent = liveProvider || (bot.rawAgent ?? '').trim() || bot.agent
  const modelLabel = formatInlinePlain((bot.modelLabel ?? '').trim())
  const label = modelLabel || engineLabel(rawAgent || bot.agent)
  return { rawAgent, label }
}

function botProviderBadgeHtml(bot: BotNode): string {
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

function isAntigravityProviderLabel(value: string): boolean {
  const clean = value.trim().toLowerCase()
  return (
    clean === 'antigravity' ||
    clean.startsWith('antigravity/') ||
    clean === 'gemini' ||
    clean.startsWith('gemini/') ||
    clean.startsWith('gemini-')
  )
}

function botSupportsLocalTelemetry(bot: BotNode): boolean {
  const { rawAgent } = botProviderDisplay(bot)
  return rawAgent.trim().toLowerCase().startsWith('opencode') || isAntigravityProviderLabel(rawAgent)
}

function botHasTelemetryEvidence(bot: BotNode): boolean {
  if (bot.hasLocalTelemetry === true) return true
  if (bot.chatTelemetryAvailable === true) return true
  if (bot.telemetryChat?.hasLocalTelemetry === true) return true
  if (bot.latestChat?.hasLocalTelemetry === true) return true
  const series = bot.chatRounds
  if (series && (series.clean === true || (series.total ?? 0) > 0 || (series.rounds?.length ?? 0) > 0)) return true
  return Boolean(bot.chatTokens && hasTokenUsage(bot.chatTokens))
}

function botLocalTelemetryAbsent(bot: BotNode): boolean {
  if (botHasTelemetryEvidence(bot)) return false
  if (bot.hasLocalTelemetry === false) return true
  if (!botSupportsLocalTelemetry(bot)) return true
  const { rawAgent } = botProviderDisplay(bot)
  return isAntigravityProviderLabel(rawAgent) && bot.chatTelemetryAvailable !== true
}

function botHasTokensOnly(bot: BotNode): boolean {
  return Boolean(bot.chatTokens && hasTokenUsage(bot.chatTokens))
}

function botEmptyTelemetryTag(bot: BotNode): string {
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

function botRecencyTitle(recency: RoundRecency, scopeLabel: string): string {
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

function cacheHitPillHtml(
  info: CacheHitRate | null,
  tokens: Pick<TokenUsageSummary, 'input' | 'cacheRead'> | null | undefined,
  scopeLabel: string
): string {
  if (!info) return ''
  const label = formatCacheHitLabel(info)
  const title = formatCacheHitTooltip(info, tokens, scopeLabel)
  return `<span class="bot-meta-text cache-hit-pill is-${info.tone}${info.partial ? ' is-partial' : ''}" title="${esc(title)}">${esc(label)}</span>`
}

function botTokensPill(bot: BotNode, scopeLabel = botScopeLabel(bot)): string {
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

function botContextHealthLabel(health: BotContextHealth): string {
  if (health === 'red') return 'crítico'
  if (health === 'orange') return 'alerta'
  if (health === 'yellow') return 'atenção'
  return 'ok'
}

function botEffectiveContextCap(bot: BotNode): number {
  const modelCap =
    typeof bot.modelContextLimit === 'number' &&
    Number.isFinite(bot.modelContextLimit) &&
    bot.modelContextLimit > 0
      ? bot.modelContextLimit
      : undefined
  return effectiveContextCap(modelCap)
}

function botContextTitle(bot: BotNode, effectiveCap: number): string {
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

function botContextRingHtml(bot: BotNode, ring: ContextRingModel, title: string): string {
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

function botMissBadge(series: TokenRoundSeries): string {
  if (series.clean === true) return ''
  const missCount = typeof series.missCount === 'number' ? series.missCount : 0
  if (missCount <= 0) return ''
  return `<span class="pill miss-alert" title="Queda de prompt cache em ${missCount} rodada${missCount === 1 ? '' : 's'} (> 1) ao longo da sessão: contexto reenviado como entrada nova (marcadas em âmbar quando exibidas nas últimas rodadas)">⚠ ${missCount}× cache miss</span>`
}

function botRoundCacheMiss(series: TokenRoundSeries, index: number): boolean {
  const round = series.rounds[index]
  if (!round) return false
  const roundNumber = roundNumberAt(series, index)
  if (roundNumber <= 1) return false
  if (round.cacheMiss === true) return true
  if (round.cacheMiss === false) return false
  const previous = index > 0 ? series.rounds[index - 1] : undefined
  const previousWasMiss = index > 0 ? botRoundCacheMiss(series, index - 1) : false
  return detectCacheMissRound(round, previous, roundNumber, previousWasMiss)
}

interface BotChartOptions {
  hideScopePrefix?: boolean
  rightLabel?: string
  showToggle?: boolean
  collapsed?: boolean
  toggleId?: string
  toggleAttribute?: string
  telemetryHtml?: string
}

type BotChartBotRef = Pick<BotNode, 'name' | 'chatScopeLabel'> &
  Partial<Pick<BotNode, 'id' | 'telemetryChat'>>

function botChartScopeInfo(
  bot: Pick<BotNode, 'chatScopeLabel' | 'telemetryChat' | 'chatRounds'>
): {
  label: string
  detail: string
} {
  const chat = bot.telemetryChat
  if (chat && chat.isHome === false) {
    const title = formatInlinePlain(chat.title ?? '').trim()
    const when =
      chat.lastActivityAt?.trim() ||
      (typeof chat.lastActivityAtMs === 'number' && Number.isFinite(chat.lastActivityAtMs)
        ? formatBrasiliaDateTime(chat.lastActivityAtMs)
        : '')
    const detail = [
      title ? `chat ${title}` : '',
      when ? `última atividade ${when}` : ''
    ]
      .filter(Boolean)
      .join(' · ')
    return { label: 'Último chat', detail }
  }
  return { label: botScopeLabel(bot), detail: '' }
}

function botChartHtml(
  bot: BotChartBotRef,
  series: TokenRoundSeries,
  effectiveCap: number,
  inactive: boolean,
  options: BotChartOptions = {}
): string {
  const scope = botChartScopeInfo(bot)
  const scopeLabel = scope.label
  const scopeDetail = scope.detail ? ` (${scope.detail})` : ''
  const toggleTarget = options.toggleAttribute
    ? `${options.toggleAttribute}="${esc(options.toggleId)}"`
    : `data-bot-chart-toggle="${esc(options.toggleId)}"`
  const toggleHtml =
    options.showToggle && options.toggleId
      ? `<button type="button" class="bot-chart-toggle" ${toggleTarget} aria-expanded="${options.collapsed ? 'false' : 'true'}" title="${options.collapsed ? 'Expandir gráfico de rodadas do chat' : 'Recolher gráfico de rodadas do chat'}">${options.collapsed ? '▸ Gráfico' : '▾ Gráfico'}</button>`
      : ''
  if (options.collapsed) {
    const collapsedSummary = options.hideScopePrefix
      ? ''
      : `<span class="bot-chart-scope" title="${esc(`Escopo ${scopeLabel}${scopeDetail} · ${formatRoundCount(series.total)}`)}">${esc(scopeLabel)} · ${esc(formatRoundCount(series.total))}</span>`
    return `<div class="bot-chart-block bot-chart-collapsed" data-dom-key="bot-chart">${collapsedSummary}${toggleHtml}</div>`
  }
  const visible = series.rounds.slice(-DEFAULT_ROUND_BARS)
  const startIndex = series.rounds.length - visible.length
  // Autoescala visual pelo pico das rodadas visíveis; cor/faixa segue sempre sobre o teto real.
  const visualMax = Math.max(...visible.map((round) => Math.max(0, round.context)), 1)
  const bars = visible
    .map((round, offset) => {
      const index = startIndex + offset
      const roundNumber = roundNumberAt(series, index)
      const total = Math.max(0, round.context)
      const health = botContextHealth(total, effectiveCap)
      const heightPct = total <= 0 ? 6 : Math.max(6, Math.min(100, (total / visualMax) * 100))
      const cacheMiss = botRoundCacheMiss(series, index)
      const isLast = offset === visible.length - 1
      let stackInner: string
      if (cacheMiss) {
        stackInner = '<div class="bot-seg-miss" style="height:100%"></div>'
      } else {
        const newPct = total > 0 ? Math.min(100, Math.max(0, (round.input / total) * 100)) : 0
        const cachePct = 100 - newPct
        stackInner = `<div class="bot-seg-new" style="height:${newPct.toFixed(1)}%"></div><div class="bot-seg-cache" style="height:${cachePct.toFixed(1)}%"></div>`
      }
      const tooltip = formatBotRoundTooltip(bot.name, roundNumber, round, effectiveCap, {
        cacheMiss,
        firstTurn: roundNumber === 1,
        timeText: formatBrasiliaShortDateTime(round.atMs)
      })
      return `<div class="bot-bar-col ctx-bar-${health}${isLast ? ' is-last' : ''}" data-round="${roundNumber}" data-ctx-tier="${health}" title="${esc(tooltip)}"><div class="bot-bar-stack" style="height:${heightPct.toFixed(1)}%">${stackInner}</div></div>`
    })
    .join('')
  const shown = Math.min(DEFAULT_ROUND_BARS, series.rounds.length)
  const medianPart = `med ${esc(formatRoundToken(series.medianContext))} · pico ${esc(formatRoundToken(series.peakContext))} (${esc(formatContextPercent(series.peakContext, effectiveCap))})`
  const footerLeft = options.hideScopePrefix
    ? `<strong>${esc(formatRoundCount(series.total))}</strong> · ${medianPart}`
    : `<strong>${esc(scopeLabel)} · ${esc(formatRoundCount(series.total))}</strong> · ${medianPart}`
  const truncated = series.total > DEFAULT_ROUND_BARS
  const footerRight = truncated
    ? `últimas ${shown} ${shown === 1 ? 'rodada' : 'rodadas'}`
    : options.rightLabel ?? ''
  const footerLeftTitle = options.hideScopePrefix
    ? `${series.total} rodadas · mediana ${formatRoundToken(series.medianContext)} · pico ${formatRoundToken(series.peakContext)} (${formatContextPercent(series.peakContext, effectiveCap)} do teto ${formatCapLabel(effectiveCap)})`
    : `Escopo ${scopeLabel}${scopeDetail} · ${series.total} rodadas · mediana ${formatRoundToken(series.medianContext)} · pico ${formatRoundToken(series.peakContext)} (${formatContextPercent(series.peakContext, effectiveCap)} do teto ${formatCapLabel(effectiveCap)})`
  const footerRightTitle = truncated
    ? `Exibindo as últimas ${shown} rodadas de ${series.total} da sessão ${scopeLabel}`
    : footerRight
  const chartTitle = `Últimas ${visible.length} rodadas · autoescala pelo pico ${formatRoundToken(visualMax)} · teto real ${formatCapLabel(effectiveCap)} · sessão ${scopeLabel}${scopeDetail}`
  const telemetryHtml = options.telemetryHtml
    ? `<div class="bot-chart-telemetry">${options.telemetryHtml}</div>`
    : ''
  return `<div class="bot-chart-block${inactive ? ' bot-metrics-dim' : ''}" data-dom-key="bot-chart">
      ${toggleHtml}
      ${telemetryHtml}
      ${botsLegendHtml(true)}
      <div class="bot-chart-area" role="img" aria-label="${esc(chartTitle)}">
        ${bars}
      </div>
      <div class="bot-chart-foot">
        <span class="bot-chart-summary" title="${esc(footerLeftTitle)}">${footerLeft}</span>
        <span class="bot-chart-count"${footerRightTitle ? ` title="${esc(footerRightTitle)}"` : ''}>${esc(footerRight)}</span>
      </div>
    </div>`
}

function botsLegendHtml(inline = false): string {
  return `<div class="bots-legend${inline ? ' bots-legend-inline' : ''}" aria-label="Legenda única das barras">
      <span class="bot-legend-item"><span class="bot-swatch cache" aria-hidden="true"></span>cache (reaproveitado)</span>
      <span class="bot-legend-item"><span class="bot-swatch new" aria-hidden="true"></span>novo</span>
      <span class="bot-legend-item"><span class="bot-swatch miss" aria-hidden="true"></span>cache miss</span>
    </div>`
}

function statusPill(status: string): string {
  const cls =
    status === 'needs-you'
      ? 'st-needs'
      : status === 'in-progress'
        ? 'st-work'
        : status === 'reviewing'
          ? 'st-rev'
          : status === 'waiting'
            ? 'st-wait'
            : status === 'blocked'
              ? 'st-error'
              : status === 'done'
                ? 'st-done'
                : 'st-idle'
  return `<span class="pill ${cls}" title="Status do item: ${esc(taskStatusLabel(status))}">${esc(taskStatusLabel(status))}</span>`
}

/** Coluna 1 da esteira: status semântico (Opção A) com o estágio preservado no tooltip. */
function statusStageBadge(item: TaskFlowItem, stageLabels?: Record<string, string>): string {
  const tone =
    item.status === 'needs-you'
      ? 'needs'
      : item.status === 'blocked'
        ? 'error'
        : item.status === 'reviewing'
          ? 'rev'
          : item.status === 'waiting'
            ? 'wait'
            : item.status === 'in-progress'
              ? 'work'
              : item.status === 'done'
                ? 'done'
                : 'idle'
  const title = `Status: ${taskStatusLabel(item.status)} · Estágio: ${stageLongLabel(item.currentStage, stageLabels)}`
  return `<span class="stage-badge sb-${tone}" title="${esc(title)}">${esc(taskStatusPillLabel(item.status))}</span>`
}

interface FlowStepperStep {
  label: string
  stages: string[]
}

const FLOW_STEPPER_STATE_LABELS: Record<'done' | 'current' | 'pending', string> = {
  done: 'concluído',
  current: 'atual',
  pending: 'pendente'
}

/** Passos do stepper derivados dos estágios reais do domínio, agrupados pelo rótulo do funil. */
function flowStepperSteps(stageLabels?: Record<string, string>): FlowStepperStep[] {
  const steps: FlowStepperStep[] = []
  const byLabel = new Map<string, FlowStepperStep>()
  for (const stage of KANBAN_STAGE_ORDER) {
    const label = stageLongLabel(stage, stageLabels)
    const existing = byLabel.get(label)
    if (existing) {
      existing.stages.push(stage)
      continue
    }
    const step: FlowStepperStep = { label, stages: [stage] }
    steps.push(step)
    byLabel.set(label, step)
  }
  return steps
}

/** Stepper visual compacto do estágio real do item (concluído / atual / pendente). */
function flowStepperHtml(item: TaskFlowItem, stageLabels?: Record<string, string>): string {
  const currentStage = String(item.currentStage ?? '')
  const includeHumanGate = currentStage === 'human-gate' || item.status === 'needs-you'
  const steps = flowStepperSteps(stageLabels).filter(
    (step) => includeHumanGate || !step.stages.includes('human-gate')
  )
  let currentIndex = steps.findIndex((step) => step.stages.includes(currentStage))
  if (currentIndex < 0) {
    steps.push({ label: stageLongLabel(item.currentStage, stageLabels), stages: [currentStage] })
    currentIndex = steps.length - 1
  }
  const currentLabel = steps[currentIndex]?.label ?? stageLongLabel(item.currentStage, stageLabels)
  const ariaLabel = `Estágio atual: ${currentLabel} (${currentIndex + 1} de ${steps.length})`
  const segments = steps
    .map((step, index) => {
      const state = index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'pending'
      const stepTitle = `${step.label} · ${FLOW_STEPPER_STATE_LABELS[state]}`
      return `<span class="flow-step is-${state}" data-flow-step="${index + 1}" data-flow-step-state="${state}" title="${esc(stepTitle)}" aria-hidden="true"></span>`
    })
    .join('')
  return `<span class="flow-stepper" role="img" data-dom-key="drawer-stage-stepper" data-flow-stepper="1" data-flow-stage="${esc(currentStage)}" aria-label="${esc(ariaLabel)}" title="${esc(ariaLabel)}">${segments}</span>`
}

function prLabelShort(item: TaskFlowItem): string {
  if (item.linkedPrNumber != null) return `PR #${item.linkedPrNumber}`
  return prLabelForItem(item) || 'PR'
}

/** Pílula de PR clicável; `full` inclui o estado (`PR #67413 · Aberto`), nunca o objeto bruto. */
function prPill(item: TaskFlowItem, full = false): string {
  if (item.linkedPrNumber == null && !item.linkedPrRef && !item.linkedPrUrl) return ''
  const label = full ? prLabelForItem(item) || prLabelShort(item) : prLabelShort(item)
  const tone = prStateTone(item.linkedPrState)
  const title = item.linkedPrUrl ?? label
  if (!item.linkedPrUrl) return `<span class="pr-pill ${tone}" title="${esc(title)}">${esc(label)}</span>`
  return `<a class="pr-pill ${tone}" data-open-external="${esc(item.linkedPrUrl)}" title="${esc(title)}">${esc(label)}${full ? ' ↗' : ''}</a>`
}

function hostPill(host: string, hostDetail?: string, hostKind?: 'local' | 'ssh'): string {
  const kind = hostKind ?? hostKindOf(undefined, host)
  const icon = kind === 'ssh' ? '🌐' : '🖥'
  const title =
    kind === 'ssh'
      ? `Host SSH (remoto pareado)${hostDetail ? ` · ${hostDetail}` : ''}`
      : 'Runtime local (onde o Orca Desktop roda)'
  return `<span class="bot-meta-text host-meta ${kind}" title="${esc(title)}">${icon} ${esc(host)}</span>`
}

function botHostBadgeHtml(bot: BotNode): string {
  const host = resolveBotHostEnvironment(bot)
  if (host.hostKind !== 'ssh') return ''
  return `<span class="bot-meta-text host-meta ssh" title="${esc(host.fullLabel)}"><span class="host-meta-icon" aria-hidden="true">🌐</span> <span class="host-meta-name">${esc(host.label)}</span></span>`
}

function isHostChipActive(key: 'local' | 'ssh'): boolean {
  if (key === 'local') return hostFilter === HOST_FILTER_LOCAL
  return hostFilter === HOST_FILTER_SSH || hostFilter.startsWith(HOST_FILTER_ENV_PREFIX)
}

function topSshHostFilterTarget(snap: TelemetrySnapshot | null): HostFilterValue {
  if (!snap) return HOST_FILTER_SSH
  const hostOptions = buildHostFilterOptions(snap.bots, snap.bots)
  if (hostOptions.environmentCount === 1 && !hostOptions.hasFallbackSsh) {
    const envOption = hostOptions.options.find(
      (option) => option.hostKind === 'ssh' && !option.isFallbackSsh && option.envKey
    )
    if (envOption) return envOption.value
  }
  return HOST_FILTER_SSH
}

/** Tipo de host de um worker (`hostKind` explícito ou inferido do rótulo legado). */
function workerHostKind(worker: WorkerExecution): 'local' | 'ssh' {
  return hostKindOf(worker.hostKind, worker.hostId ?? worker.host)
}

function workerAttentionSummary(worker: WorkerExecution): string {
  if (worker.failureSummary) return normalizeWorkerAlertText(worker.failureSummary)
  return normalizeWorkerAlertText(
    classifyWorkerAttention({
      state: worker.state,
      attentionCategories: worker.attentionCategories,
      permissionBlocked: worker.permissionBlocked,
      interrupted: worker.interrupted,
      lastMessage: worker.lastMessage
    }).summary ?? ''
  )
}

function botAttentionKinds(bot: BotNode): Set<WorkerAttentionKind> {
  const kinds = new Set<WorkerAttentionKind>()
  for (const worker of bot.activeWorkers) {
    const kind = workerAttentionKind(worker)
    if (kind !== 'ok') kinds.add(kind)
  }
  return kinds
}

function openItemsOf(bot: BotNode): TaskFlowItem[] {
  return (snapshot?.items ?? []).filter(
    (item) => item.ownerBotId === bot.id && item.status !== 'done'
  )
}

function activePanelLocale(snap: TelemetrySnapshot | null = snapshot): PanelLocale {
  return resolvePanelLocale(snap?.language)
}

function visibleItems(items: TaskFlowItem[], bots: BotNode[]): TaskFlowItem[] {
  return filterVisibleItems(items, bots, {
    selectedBotId,
    engineFilter,
    quickFilter,
    botStateFilter,
    excludeDone: true
  })
}

function botMatchesErrorQuickFilter(bot: BotNode): boolean {
  const kinds = botAttentionKinds(bot)
  const hasBlockedItem = openItemsOf(bot).some((item) => item.status === 'blocked')
  return kinds.size > 0 || hasBlockedItem || bot.liveState === 'blocked'
}

function botsInScope(bots: BotNode[]): BotNode[] {
  return bots.filter((bot) => {
    if (engineFilter === 'antigravity' && bot.agent !== 'antigravity') return false
    if (engineFilter === 'opencode' && bot.agent !== 'opencode') return false
    if (quickFilter === 'needs' && bot.needsYouCount === 0) return false
    if (quickFilter === 'working' && !isBotWorking(bot)) return false
    if (quickFilter === 'reviewing') {
      const hasReview =
        bot.liveState === 'reviewing' ||
        openItemsOf(bot).some((item) => item.status === 'reviewing')
      if (!hasReview) return false
    }
    if (
      quickFilter === 'waiting' &&
      bot.liveState !== 'waiting' &&
      !openItemsOf(bot).some((item) => item.status === 'waiting')
    ) {
      return false
    }
    if (quickFilter === 'error' && !botMatchesErrorQuickFilter(bot)) return false
    return true
  })
}

function botFilterLabel(filter: BotStateFilter): string {
  switch (filter) {
    case 'working':
      return 'Trabalhando'
    case 'waiting-review':
      return 'Aguardando revisão'
    case 'non-idle':
      return 'Não ociosos'
    case 'all':
    default:
      return 'Todos'
  }
}

function alertsSnoozeControlHtml(snap: TelemetrySnapshot, str: PanelStrings): string {
  const alertsState = snap.alertsState
  if (!alertsState || (!alertsState.failureOptIn && !alertsState.staleOptIn)) return ''
  const snoozed =
    alertsState.snoozedUntilMs != null && alertsState.snoozedUntilMs > Date.now()
  if (snoozed) {
    return `<div class="tac-group tac-group-alerts" role="group" aria-label="${esc(str.alertsSnooze30m)}"><button type="button" class="fbtn subtle alerts-snooze is-snoozed" data-alerts-snooze="0" data-snoozed-until="${alertsState.snoozedUntilMs}" title="${esc(str.alertsResume)}">${esc(str.alertsResume)}</button></div>`
  }
  return `<div class="tac-group tac-group-alerts" role="group" aria-label="${esc(str.alertsSnooze30m)}"><button type="button" class="fbtn subtle alerts-snooze" data-alerts-snooze="30" title="${esc(str.alertsSnooze30m)}">${esc(str.alertsSnooze30m)}</button></div>`
}

function systemMetricsTitle(snap: TelemetrySnapshot): string {
  const metrics = snap.systemMetrics
  if (!metrics) return 'Sistema — aguardando primeira leitura'
  const { host, worker, atMs } = metrics
  return [
    `Host local: RAM ${formatSystemBytes(host.usedMemBytes)} / ${formatSystemBytes(host.totalMemBytes)} (${formatSystemPercent(host.memoryUsagePercent)})`,
    `CPU host: ${formatSystemPercent(host.cpuPercent)} (${host.cpuCount} núcleos)`,
    `Worker Orca: RSS ${formatSystemBytes(worker.rssBytes)} · CPU ${formatSystemPercent(worker.cpuPercent)}`,
    `Leitura: ${formatBrasiliaClock(atMs)}`
  ].join(' · ')
}

function sysChipMetricSpans(
  ramPct: string,
  cpuPct: string,
  ramTone: string,
  cpuTone: string,
  labeled: boolean
): string {
  const ramText = labeled ? `RAM ${esc(ramPct)}` : esc(ramPct)
  const cpuText = labeled ? `CPU ${esc(cpuPct)}` : esc(cpuPct)
  return `<span class="sys-chip-metric${ramTone ? ` ${ramTone}` : ''}">${ramText}</span> · <span class="sys-chip-metric${cpuTone ? ` ${cpuTone}` : ''}">${cpuText}</span>`
}

function sysChip(snap: TelemetrySnapshot): string {
  const thresholds = resolveThresholds(snap.thresholds)
  const metrics = snap.systemMetrics
  const hasHost = Boolean(metrics && metrics.host.totalMemBytes > 0)
  const ramTone = hasHost
    ? memorySeverityClass(metrics?.host.memoryUsagePercent, thresholds)
    : ''
  const cpuTone = hasHost ? cpuSeverityClass(metrics?.host.cpuPercent) : ''
  const tone = combineSeverityClass(ramTone, cpuTone)
  const toneClass = tone ? ` ${tone}` : ''
  const ramPct = formatSystemPercent(metrics?.host.memoryUsagePercent)
  const cpuPct = formatSystemPercent(metrics?.host.cpuPercent)
  const full = hasHost
    ? sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, true)
    : 'Sys'
  const compact = hasHost
    ? sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, false)
    : 'Sys'
  return `<button class="fbtn sys-chip pa-hud-metrics mono${sysPopoverOpen ? ' is-open' : ''}${toneClass}" data-toggle-sys="1" aria-expanded="${sysPopoverOpen ? 'true' : 'false'}" aria-controls="tac-sys-popover" title="${esc(systemMetricsTitle(snap))}"><span class="sys-chip-full">${full}</span><span class="sys-chip-short">${compact}</span></button>`
}

function sysMeasureResultHtml(snap: TelemetrySnapshot): string {
  if (!sysMeasureResult) return ''
  const thresholds = resolveThresholds(snap.thresholds)
  const result = sysMeasureResult
  const now = relativeNow()
  const measuredAgo = formatRelativeAgoMinute(result.measuredAtMs, now)
  const measuredClock = formatBrasiliaHourMinute(result.measuredAtMs)
  const measuredTitle = `${measuredAgo} · ${formatBrasiliaDateTime(result.measuredAtMs)}`
  const localValue = result.local.ok
    ? `RAM ${formatSystemBytes(result.local.totalMemoryBytes)} · CPU ${formatCpuPercent(result.local.totalCpu)}`
    : result.local.error ?? 'Orca local indisponível'
  const remoteHost = result.remote.host
  const remoteTone = memorySeverityClass(remoteHost?.memoryUsagePercent, thresholds)
  const remotePct =
    remoteHost && remoteHost.totalMemoryBytes != null
      ? `<span class="sys-pct${remoteTone ? ` ${remoteTone}` : ''}">${esc(formatSystemPercent(remoteHost.memoryUsagePercent))}</span>`
      : ''
  const remoteRam =
    remoteHost && remoteHost.totalMemoryBytes != null
      ? `${esc(formatSystemBytes(remoteHost.usedMemoryBytes))} / ${esc(formatSystemBytes(remoteHost.totalMemoryBytes))} (${remotePct})`
      : esc(formatSystemBytes(result.remote.totalMemoryBytes))
  const remoteName = snap.remoteLabel?.trim() || result.remoteEnvironment || 'Remoto'
  const remoteValue = result.remote.ok
    ? `RAM ${remoteRam} · load 1m ${esc(formatLoadAverage(remoteHost?.loadAverage1m))}`
    : esc(result.remote.error ?? `${remoteName} indisponível`)
  const remoteRow = result.remoteEnvironment
    ? `<div class="sys-meter sys-result-line${result.remote.ok ? '' : ' is-offline'}" data-sys-remote="1"><span class="sys-meter-label">${esc(remoteName)}</span><span class="sys-meter-value">${remoteValue}</span></div>`
    : ''
  return `<div class="sys-result" data-sys-result="1">
      <div class="sys-result-head">
        <span class="sys-result-title">Medição sob demanda</span>
        <span class="sys-result-when" data-sys-measure-at="${result.measuredAtMs}" data-sys-measure-brt="${esc(result.measuredAtBrt)}" title="${esc(measuredTitle)}"><span data-relative-at="${result.measuredAtMs}" data-relative-kind="measure">${esc(measuredAgo)}</span> <span class="sys-result-at">(${esc(measuredClock)})</span></span>
      </div>
      <div class="sys-meter sys-result-line${result.local.ok ? '' : ' is-offline'}" data-sys-local="1"><span class="sys-meter-label">Orca local</span><span class="sys-meter-value">${esc(localValue)}</span></div>
      ${remoteRow}
    </div>`
}

function sysPopoverHtml(snap: TelemetrySnapshot): string {
  const thresholds = resolveThresholds(snap.thresholds)
  const metrics = snap.systemMetrics
  const lastReading = metrics ? formatBrasiliaClock(metrics.atMs) : '—'
  const pluginLine = metrics
    ? esc(`RSS ${formatSystemBytes(metrics.worker.rssBytes)} · CPU ${formatSystemPercent(metrics.worker.cpuPercent)}`)
    : 'Sem leitura ainda'
  const hostRamTone = metrics
    ? memorySeverityClass(metrics.host.memoryUsagePercent, thresholds)
    : ''
  const hostCpuTone = metrics ? cpuSeverityClass(metrics.host.cpuPercent) : ''
  const hostLine = metrics
    ? `RAM ${esc(formatSystemBytes(metrics.host.usedMemBytes))} / ${esc(formatSystemBytes(metrics.host.totalMemBytes))} (<span class="sys-pct${hostRamTone ? ` ${hostRamTone}` : ''}">${esc(formatSystemPercent(metrics.host.memoryUsagePercent))}</span>) · CPU <span class="sys-pct${hostCpuTone ? ` ${hostCpuTone}` : ''}">${esc(formatSystemPercent(metrics.host.cpuPercent))}</span> (${esc(String(metrics.host.cpuCount))} núcleos)`
    : 'Sem leitura ainda'
  const remoteName = snap.remoteLabel?.trim() ?? ''
  const measureLabel = remoteName ? `Medir Orca & ${remoteName}` : 'Medir Orca'
  const measureHint = sysMeasuring
    ? remoteName
      ? `Consultando Orca local e ${remoteName}…`
      : 'Consultando Orca local…'
    : remoteName
      ? 'Sob demanda, fora do polling'
      : 'Sem ambiente remoto configurado — somente host local'
  return `
    <div class="sys-popover" id="tac-sys-popover" data-sys-popover="1" role="region" aria-label="Sistema: plugin e host">
      <div class="sys-popover-head">
        <span class="sys-popover-title">Plugin + Host local</span>
        <span class="sys-popover-at">Última leitura ${esc(lastReading)}</span>
      </div>
      <div class="sys-meter"><span class="sys-meter-label">Plugin</span><span class="sys-meter-value">${pluginLine}</span></div>
      <div class="sys-meter"><span class="sys-meter-label">Host local</span><span class="sys-meter-value">${hostLine}</span></div>
      <div class="sys-measure-row">
        <button class="fbtn sys-measure" data-measure-mem="1" ${sysMeasuring ? 'disabled' : ''}>${sysMeasuring ? 'Medindo…' : esc(measureLabel)}</button>
        <span class="sys-measure-hint">${esc(measureHint)}</span>
      </div>
      ${sysMeasureResultHtml(snap)}
    </div>`
}

function panelStrings(snap: TelemetrySnapshot | null = snapshot): PanelStrings {
  return getPanelStrings(activePanelLocale(snap))
}

function topBar(snap: TelemetrySnapshot): string {
  const str = panelStrings(snap)
  const orderedBots = applyBotOrder(snap.bots, customBotOrder)
  const scopedBots = botsInScope(orderedBots)
  const total = scopedBots.length
  const counts = countBotStateFilters(scopedBots, snap.items)
  const blockedCount = scopedBots.filter((bot) => botMatchesErrorQuickFilter(bot)).length
  const scopedBotIds = new Set(scopedBots.map((bot) => bot.id))
  const scopedItems = snap.items.filter((item) => scopedBotIds.has(item.ownerBotId))
  const needsCount = scopedItems.filter((item) => item.status === 'needs-you').length
  const waitingCount = scopedItems.filter((item) => item.status === 'waiting').length
  const globalHostOptions = buildHostFilterOptions(orderedBots, orderedBots)
  const localCount = globalHostOptions.localCount
  const sshCount = globalHostOptions.sshCount
  const stateAllActive =
    botStateFilter === 'all' &&
    selectedBotId === null &&
    quickFilter === 'all' &&
    engineFilter === 'all' &&
    hostFilter === HOST_FILTER_ALL
  const updatedAgo = snap.generatedAtMs ? relativeAgo(snap.generatedAtMs, relativeNow(snap)) : ''
  const liveTitle = `Tempo real · atualizado ${updatedAgo || 'agora'}`
  const chip = (
    key: 'needs' | 'working' | 'waiting' | 'local' | 'ssh',
    cls: string,
    count: number,
    text: string,
    title: string
  ): string => {
    const isHost = key === 'local' || key === 'ssh'
    const stateClass = isHost
      ? `${count === 0 ? ' is-zero' : ''}`
      : `${count > 0 ? ' has-count' : ' is-zero'}`
    const base = isHost ? 'pa-hud-chip tac-chip mono' : 'pa-seg tac-chip'
    const localClass = key === 'local' ? ' blue' : ''
    if (isHost) {
      const active = isHostChipActive(key)
      return `<button type="button" class="${base} ${cls}${localClass}${stateClass}${active ? ' active' : ''}" data-host-chip="${key}" aria-pressed="${active ? 'true' : 'false'}" title="${esc(title)}">${text}</button>`
    }
    return `<button type="button" class="${base} ${cls}${localClass}${stateClass} ${quickFilter === key ? 'active' : ''}" data-quick="${key}" title="${esc(title)}">${text}</button>`
  }
  return `
    <div class="tac-bar pa-top-wrap">
      <div class="tac-row tac-row-1 pa-top">
        <div class="tac-brand pa-brand" title="${esc(liveTitle)}">
          <span class="live-dot pa-live-dot"></span>
          <span class="tac-title">Team Flow</span>
        </div>
        <div class="pa-hud tac-actions">
          <div class="pa-hud-group tac-chip-group tac-chip-group-host" role="group" aria-label="Host">
            ${chip('local', 'host-local', localCount, `Local ${localCount}`, 'Bots no runtime local (contagem global do snapshot)')}
            ${chip('ssh', 'host-ssh', sshCount, `SSH ${sshCount}`, 'Bots em host remoto pareado via SSH (contagem global do snapshot)')}
          </div>
          <span class="pa-hud-sep" aria-hidden="true">|</span>
          ${sysChip(snap)}
          ${alertsSnoozeControlHtml(snap, str)}
          <button class="fbtn refresh pa-refresh ${refreshing ? 'spinning' : ''}" data-refresh="1" title="Atualizar agora" aria-label="Atualizar agora" ${refreshing ? 'disabled' : ''}>↻</button>
        </div>
      </div>
      ${sysPopoverOpen ? sysPopoverHtml(snap) : ''}
      <div class="tac-row tac-row-2 open pa-filterbar" id="tac-filters" data-dom-key="top-filters">
        <div class="pa-segs pa-segs-queue tac-chip-group tac-chip-group-status" role="group" aria-label="Resumo do fluxo; clique para filtrar">
          ${chip('needs', 'needs', needsCount, `${needsCount} Você`, `Itens que dependem de ${ownerDisplayName(snap)}`)}
          ${chip('working', 'work', counts.working, `${counts.working} Ativo`, 'Bots trabalhando agora (mesmo escopo dos filtros)')}
          ${chip('waiting', 'wait', waitingCount, `${waitingCount} Espera`, 'Itens aguardando externo (PR/CI)')}
        </div>
        <span class="pa-filter-sep" aria-hidden="true">|</span>
        <div class="pa-segs pa-segs-state tac-group" role="group" aria-label="Filtros de estado">
          <button type="button" class="fbtn pa-seg tac-chip${stateAllActive ? ' active' : ''}" data-clear-state="1" title="Mostrar todos os bots (${total}) e limpar filtros de estado, motor e seleção">Todos (${total})</button>
          <button type="button" class="fbtn pa-seg tac-chip${botStateFilter === 'working' ? ' active' : ''}" data-bot-filter="working" title="Bots trabalhando agora (${counts.working}) · clique para filtrar">Ativos (${counts.working})</button>
          <button type="button" class="fbtn pa-seg tac-chip${botStateFilter === 'waiting-review' ? ' active' : ''}" data-bot-filter="waiting-review" title="Bots aguardando revisão (${counts['waiting-review']}) · clique para filtrar">Revisão (${counts['waiting-review']})</button>
          <button type="button" class="fbtn pa-seg tac-chip${botStateFilter === 'non-idle' ? ' active' : ''}" data-bot-filter="non-idle" title="Bots não ociosos, com fila ou próximo passo (${counts['non-idle']}) · clique para filtrar">Não ociosos (${counts['non-idle']})</button>
          <button type="button" class="fbtn pa-seg tac-chip${quickFilter === 'error' ? ' active' : ''}" data-quick="error" title="Bots bloqueados ou com erro, permissão ou sem crédito (${blockedCount}) · clique para filtrar">Bloq. (${blockedCount})</button>
        </div>
        <span class="pa-filter-sep" aria-hidden="true">|</span>
        <div class="pa-segs pa-segs-engine tac-group" role="group" aria-label="Filtros de motor">
          <button type="button" class="fbtn pa-seg tac-chip eng-ag${engineFilter === 'antigravity' ? ' active' : ''}" data-filter="antigravity" title="Filtrar pelo motor Antigravity">${engineIconTag('antigravity')}Antigravity</button>
          <button type="button" class="fbtn pa-seg tac-chip eng-oc${engineFilter === 'opencode' ? ' active' : ''}" data-filter="opencode" title="Filtrar pelo motor OpenCode Go">${engineIconTag('opencode')}OpenCode Go</button>
        </div>
      </div>
    </div>`
}

/** Banner global do filtro por bot: deixa claro que os demais itens estão ocultos. */
function botFilterBanner(snap: TelemetrySnapshot): string {
  if (!selectedBotId) return ''
  const bot = snap.bots.find((candidate) => candidate.id === selectedBotId)
  if (!bot) return ''
  return `
    <div class="bot-filter-banner" data-dom-key="bot-filter-banner" role="status">
      <span class="dot" style="background:${esc(bot.accentHex)}" title="Cor de destaque do bot"></span>
      <span>Filtrando por <strong>${esc(bot.name)}</strong></span>
      <button class="mini-btn" data-clear-bot="1">Limpar filtro</button>
    </div>`
}

function diagFooterHtml(snap: TelemetrySnapshot, noticeLines: string[]): string {
  const activeLocale = activePanelLocale(snap)
  const str = getPanelStrings(activeLocale)
  const noticeText = noticeLines.join(' · ')
  const hasNotices = noticeLines.length > 0
  const label = hasNotices ? noticeText : str.diagBarLabel
  const title = hasNotices ? noticeText : str.diagBarTitle
  return `<div class="diag-footer" data-dom-key="diag-footer">
      <div class="footer-bar" data-dom-key="footer-bar">
        <button type="button" class="footer-btn legend-toggle${legendPopoverOpen ? ' active' : ''}" data-toggle-legend="1" data-dom-key="legend-toggle" aria-expanded="${legendPopoverOpen ? 'true' : 'false'}" aria-controls="tac-legend-popover" title="Abrir legenda e filtros rápidos">? Legenda</button>
        <span class="footer-sep" aria-hidden="true">·</span>
        <div class="diag-area" data-dom-key="diag-area">
          <button type="button" class="footer-btn diag${diagPopoverOpen ? ' active' : ''}" data-toggle-diag="1" data-dom-key="diag-toggle" role="button" aria-expanded="${diagPopoverOpen ? 'true' : 'false'}" title="${esc(title)}">${esc(label)}</button>
        </div>
      </div>
      ${legendPopoverOpen ? legendPopoverHtml(snap) : ''}
      ${diagPopoverOpen ? renderDiagnosticsPopoverHtml(snap, activeLocale) : ''}
    </div>`
}

function ownerDisplayName(snap: TelemetrySnapshot): string {
  return snap.ownerName?.trim() || 'você'
}

function humanGate(snap: TelemetrySnapshot): string {
  const needs = snap.items.filter((item) => item.status === 'needs-you')
  if (needs.length === 0) return ''
  const cards = needs
    .map((item) => {
      const bot = snap.bots.find((candidate) => candidate.id === item.ownerBotId)
      const accent = bot?.accentHex ?? 'var(--tf-needs)'
      const avatar = bot?.avatar ?? { kind: 'fallback', src: null }
      const openKey = itemOpenKey(item, snap)
      return `
        <div class="gate-card" data-dom-key="gate:${esc(openKey)}" data-open-item="${esc(openKey)}" role="button" tabindex="0">
          <div class="gate-top">
            <div class="gate-bot">
              ${avatarHtml(avatar, accent, item.ownerBotName, 'sm')}
              ${esc(item.ownerBotName)} · #${item.number}
            </div>
            ${statusPill(item.status)}
          </div>
          <div class="gate-title" title="${esc(item.title)}">${esc(item.title)}</div>
          <div class="gate-desc" title="${esc(formatUtcTimesToBrasilia(item.question ?? item.fullWaitText ?? item.waitText ?? 'Decisão humana necessária', item.updatedAtMs))}">${esc(formatUtcTimesToBrasilia(item.question ?? item.waitText ?? 'Decisão humana necessária', item.updatedAtMs))}</div>
          <div class="gate-next" title="${esc(formatUtcTimesToBrasilia(item.fullNextStepLabel ?? item.nextStepLabel, item.updatedAtMs))}">Próximo passo: ${esc(formatUtcTimesToBrasilia(item.nextStepLabel, item.updatedAtMs))}</div>
        </div>`
    })
    .join('')
  return `
    <div class="human-gate" data-dom-key="human-gate">
      <div class="section-head">
        <div class="section-title" style="color:var(--tf-needs)">● Pendências que dependem de ${esc(ownerDisplayName(snap))}</div>
        <span class="pill st-needs">Ação humana</span>
      </div>
      <div class="gate-list">${cards}</div>
    </div>`
}

function pipelineRow(
  item: TaskFlowItem,
  snap: TelemetrySnapshot,
  handoffs: readonly HandoffCard[]
): string {
  const bot = snap.bots.find((candidate) => candidate.id === item.ownerBotId)
  const stageLabel = stageLongLabel(item.currentStage, snap.stageLabels)
  const openKey = itemOpenKey(item, snap)
  const prHtml = prPill(item)
  const activeHandoff = findActiveHandoffForItem(handoffs, item, openKey)
  const handoffPillHtml = activeHandoff ? renderHandoffLinkPillHtml(activeHandoff) : ''
  const link =
    prHtml || handoffPillHtml
      ? `${prHtml}${handoffPillHtml}`
      : `<span class="pipe-empty-link" title="${esc(stageLabel)}">${esc(stageLabel)}</span>`
  const inlinePr = prPill(item)
  const stateClass =
    item.status === 'needs-you' ? ' needs' : item.status === 'blocked' ? ' blocked' : ''
  const now = relativeNow(snap)
  const createdMs = item.createdAtMs ?? item.updatedAtMs
  const age = formatAgeCompact(createdMs, now)
  const band = ageBand(createdMs, now)
  const ageTitle = `${createdMs ? `Criado em ${formatBrasiliaDateTime(createdMs)}` : 'Data de criação desconhecida'} · Estágio: ${stageLabel}`
  const backlogBtn = backlogActionButtonHtml(item, openKey, false, 'pipe-backlog-btn')
  return `
    <div class="pipe-row${stateClass}" data-open-item="${esc(openKey)}" role="button" tabindex="0" data-dom-key="pipe:${esc(openKey)}" title="${esc(formatUtcTimesToBrasilia(item.fullNextStepLabel ?? item.nextStepLabel, item.updatedAtMs))}">
      <span class="pipe-stage">${statusStageBadge(item, snap.stageLabels)}</span>
      <span class="pipe-item">
        <span class="pipe-num">#${item.number}</span>
        <span class="pipe-title" title="${esc(item.title)}">${esc(item.title)}</span>
        ${inlinePr ? `<span class="pipe-pr-inline">${inlinePr}</span>` : ''}
      </span>
      <span class="pipe-owner">
        ${bot ? avatarHtml(bot.avatar, bot.accentHex, bot.name, 'xs') : ''}
        <span class="pipe-owner-name" title="${esc(item.ownerBotName)}">${esc(item.ownerBotName)}</span>
      </span>
      <span class="pipe-link">${link}</span>
      <span class="pipe-age age-${band}" data-pipe-age="${createdMs ?? ''}" title="${esc(ageTitle)}">
        <span class="pipe-age-text" data-relative-at="${createdMs ?? ''}" data-relative-kind="compact">${esc(age || '—')}</span>
        <span class="age-bar"><span class="age-fill"></span></span>
      </span>
      <span class="pipe-action">${backlogBtn}</span>
    </div>`
}

function doneHistoryRowHtml(
  item: DoneHistoryItem,
  snap: TelemetrySnapshot,
  str: PanelStrings,
  now: number
): string {
  const bot = snap.bots.find((candidate) => candidate.id === item.ownerBotId)
  const outcomeLabel = item.status === 'done' ? str.statusDone : str.statusCancelled
  const outcomeClass = item.status === 'done' ? 'is-done' : 'is-cancelled'
  const drawerItem = doneHistoryItemToDrawerItem(item, snap.bots)
  const prLabel = prLabelForItem(drawerItem)
  const prHtml = prLabel
    ? `<span class="pr-pill ${prStateTone(drawerItem.linkedPrState)}">${esc(prLabel)}</span>`
    : ''
  const timestampMs = item.closedAtMs ?? item.updatedAtMs
  const timeHtml =
    timestampMs && timestampMs > 0
      ? `<span class="done-row-time" title="${esc(formatBrasiliaDateTime(timestampMs))}"><span data-relative-at="${timestampMs}">${esc(relativeAgo(timestampMs, now))}</span> · ${esc(formatBrasiliaShortDateTime(timestampMs))}</span>`
      : ''
  const repoHtml = item.repoName
    ? `<span class="done-row-repo" title="Repositório: ${esc(item.repoName)}">${esc(item.repoName)}</span>`
    : ''
  const noteHtml = item.closeNote
    ? `<span class="done-row-note" title="${esc(item.closeNote)}">${esc(item.closeNote)}</span>`
    : ''
  const ownerAvatar = bot ? avatarHtml(bot.avatar, bot.accentHex, bot.name, 'xs') : ''
  const rowTitle = `#${item.number} · ${item.title}`
  return `<button type="button" class="done-row" data-dom-key="done:${esc(item.key)}" data-open-done-item="${esc(item.key)}" title="${esc(rowTitle)}">
        <span class="done-row-main">
          <span class="done-row-num">#${item.number}</span>
          <span class="done-row-title">${esc(item.title)}</span>
          <span class="pill done-outcome ${outcomeClass}">${esc(outcomeLabel)}</span>
        </span>
        <span class="done-row-meta">
          <span class="done-row-owner">${ownerAvatar}${esc(item.ownerBotName)}</span>
          ${repoHtml}
          ${prHtml}
          ${timeHtml}
        </span>
        ${noteHtml}
      </button>`
}

function doneHistoryPanelHtml(snap: TelemetrySnapshot, str: PanelStrings): string {
  const filtered = filterDoneHistoryItems(doneHistoryItems, {
    window: doneHistoryWindow,
    outcome: doneHistoryOutcome,
    botId: selectedBotId,
    now: Date.now()
  })
  const displayNow = relativeNow(snap)
  const refreshButton = `<button type="button" class="fbtn history-refresh${doneHistoryLoading ? ' spinning' : ''}" data-refresh-history="1" title="${esc(str.refreshButton)}" aria-busy="${doneHistoryLoading ? 'true' : 'false'}"><span class="refresh-glyph" aria-hidden="true">↻</span> ${esc(str.refreshButton)}</button>`
  let stateHtml = ''
  if (doneHistoryLoading) {
    stateHtml = `<div class="empty-hint history-loading">${esc(str.historyLoading)}</div>`
  } else if (doneHistoryError) {
    stateHtml = `<div class="empty-hint history-error" role="alert">${esc(str.historyError(doneHistoryError))}</div>`
  } else if (filtered.length === 0) {
    stateHtml = `<div class="empty-hint history-empty">${esc(str.historyEmpty)}</div>`
  } else {
    stateHtml = `<div class="done-history-list" role="list">${filtered
      .map((item) => doneHistoryRowHtml(item, snap, str, displayNow))
      .join('')}</div>`
  }
  const truncatedHtml = doneHistoryTruncated
    ? `<div class="history-truncated" role="status">${esc(str.historyTruncated)}</div>`
    : ''
  return `
    <div class="history-toolbar" role="group" aria-label="${esc(str.tabCompleted)}">
      <div class="history-control-group" role="group" aria-label="${esc(str.historyWindowAll)}">
        <button type="button" class="fbtn history-window${doneHistoryWindow === '24h' ? ' active' : ''}" data-history-window="24h" aria-pressed="${doneHistoryWindow === '24h' ? 'true' : 'false'}">${esc(str.historyWindow24h)}</button>
        <button type="button" class="fbtn history-window${doneHistoryWindow === '7d' ? ' active' : ''}" data-history-window="7d" aria-pressed="${doneHistoryWindow === '7d' ? 'true' : 'false'}">${esc(str.historyWindow7d)}</button>
        <button type="button" class="fbtn history-window${doneHistoryWindow === '30d' ? ' active' : ''}" data-history-window="30d" aria-pressed="${doneHistoryWindow === '30d' ? 'true' : 'false'}">${esc(str.historyWindow30d)}</button>
        <button type="button" class="fbtn history-window${doneHistoryWindow === 'all' ? ' active' : ''}" data-history-window="all" aria-pressed="${doneHistoryWindow === 'all' ? 'true' : 'false'}">${esc(str.historyWindowAll)}</button>
      </div>
      <div class="history-control-group" role="group" aria-label="${esc(str.historyOutcomeAll)}">
        <button type="button" class="fbtn history-outcome${doneHistoryOutcome === 'done' ? ' active' : ''}" data-history-outcome="done" aria-pressed="${doneHistoryOutcome === 'done' ? 'true' : 'false'}">${esc(str.historyOutcomeDone)}</button>
        <button type="button" class="fbtn history-outcome${doneHistoryOutcome === 'cancelled' ? ' active' : ''}" data-history-outcome="cancelled" aria-pressed="${doneHistoryOutcome === 'cancelled' ? 'true' : 'false'}">${esc(str.historyOutcomeCancelled)}</button>
      </div>
      ${refreshButton}
    </div>
    ${truncatedHtml}
    ${stateHtml}`
}

function kanbanStatusTone(status: string): string {
  return status === 'needs-you'
    ? 'needs'
    : status === 'blocked'
      ? 'error'
      : status === 'reviewing'
        ? 'rev'
        : status === 'waiting'
          ? 'wait'
          : status === 'in-progress'
            ? 'work'
            : status === 'done'
              ? 'done'
              : 'idle'
}

function kanbanPrCiInfo(
  item: TaskFlowItem,
  prCiContext: PrCiContext
): { tone: string; glyph: string; label: string } {
  const state = classifyItemPrCi(item, prCiContext)
  const checksLabel = translatePrChecks(item.linkedPrChecks)
  if (state === 'failing') return { tone: 'fail', glyph: '✗', label: checksLabel || 'falharam' }
  if (state === 'pending') return { tone: 'pending', glyph: '…', label: checksLabel || 'pendentes' }
  if (state === 'closed') return { tone: 'closed', glyph: '—', label: checksLabel || 'encerrado' }
  if (state === 'ready') return { tone: 'ok', glyph: '✓', label: checksLabel || 'aprovados' }
  if (checksLabel === 'falharam') return { tone: 'fail', glyph: '✗', label: checksLabel }
  if (checksLabel === 'pendentes' || checksLabel === 'na fila' || checksLabel === 'em andamento') {
    return { tone: 'pending', glyph: '…', label: checksLabel }
  }
  if (checksLabel === 'aprovados') return { tone: 'ok', glyph: '✓', label: checksLabel }
  return { tone: 'unknown', glyph: '?', label: checksLabel || 'sem status' }
}

/** Pílula compacta `PR #N · CI <estado>` lida só do snapshot (sem polling). */
function kanbanPrCiPill(item: TaskFlowItem, prCiContext: PrCiContext): string {
  if (item.linkedPrNumber == null && !item.linkedPrRef && !item.linkedPrUrl) return ''
  const prShort = prLabelShort(item)
  const prFull = prLabelForItem(item) || prShort
  const info = kanbanPrCiInfo(item, prCiContext)
  const title = `${prFull} · CI: ${info.label}`
  return `<span class="kb-pill kb-pill-pr kb-pr-ci ${prStateTone(item.linkedPrState)} ci-${info.tone}" title="${esc(title)}" aria-label="${esc(`${prShort} · CI ${info.label}`)}">${esc(prShort)} · CI ${esc(info.glyph)}</span>`
}

function kanbanCard(
  item: TaskFlowItem,
  snap: TelemetrySnapshot,
  ownerBot: BotNode | undefined,
  now: number,
  prCiContext: PrCiContext
): string {
  const openKey = itemOpenKey(item, snap)
  const activeWorker = findActiveWorkerForItem(item, ownerBot)
  const liveWorker =
    activeWorker && activeWorker.state === 'working' && !activeWorker.permissionBlocked
      ? activeWorker
      : undefined
  const createdMs = item.createdAtMs ?? item.updatedAtMs
  const tokens = item.usage?.tokens
  const tokenUsage = tokens && hasTokenUsage(tokens) ? tokens : undefined
  let timeHtml = ''
  if (liveWorker) {
    const ordinals = currentWorkerOrdinalIndex()
    const label = friendlyDispatchLabel(liveWorker.dispatchId, ordinals)
    const startedMs = liveWorker.startedAtMs
    const durationHtml =
      typeof startedMs === 'number' && Number.isFinite(startedMs) && startedMs > 0
        ? ` · <span data-relative-at="${startedMs}" data-relative-kind="elapsed">${esc(elapsedCompact(startedMs, now))}</span>`
        : ''
    timeHtml = `<span class="kb-live-pill" title="${esc(`Worker rodando ao vivo · ${label}`)}">● ${esc(label)}${durationHtml}</span>`
  } else {
    const age = formatAgeCompact(createdMs, now)
    const timePart = `<span class="kb-card-time" data-relative-at="${createdMs ?? ''}" data-relative-kind="compact" title="${esc(createdMs ? `Criado em ${formatBrasiliaDateTime(createdMs)}` : 'Tempo do item')}">${esc(age || '—')}</span>`
    if (tokenUsage) {
      const upTokens = tokenUsage.input > 0 ? tokenUsage.input : tokenUsage.output
      timeHtml = `<span class="kb-card-summary" title="${esc(`Tokens do item: ${formatTokenUsageBreakdown(tokenUsage)}`)}"><span class="kb-card-tokens">↑${esc(formatTokenCount(upTokens))}</span><span class="kb-sum-sep"> · </span>${timePart}</span>`
    } else {
      timeHtml = `<span class="kb-card-summary">${timePart}</span>`
    }
  }
  const meta: string[] = []
  const prCiPill = kanbanPrCiPill(item, prCiContext)
  if (prCiPill) meta.push(prCiPill)
  if (!(item.status === 'in-progress' && liveWorker)) {
    meta.push(
      `<span class="stage-badge sb-${kanbanStatusTone(item.status)}" title="${esc(`Status do item: ${taskStatusLabel(item.status)}`)}">${esc(taskStatusPillLabel(item.status))}</span>`
    )
  }
  const hostKind = ownerBot
    ? hostDisplayOfBot(ownerBot).hostKind
    : hostKindOf(undefined, item.linkedWorkspaceHostId)
  const host: { host: 'Local' | 'SSH'; hostKind: 'local' | 'ssh'; hostDetail?: string } = ownerBot
    ? hostDisplayOfBot(ownerBot)
    : {
        host: hostKind === 'ssh' ? 'SSH' : 'Local',
        hostKind,
        ...(item.linkedWorkspaceHostId ? { hostDetail: item.linkedWorkspaceHostId } : {})
      }
  const avatar = ownerBot ? avatarHtml(ownerBot.avatar, ownerBot.accentHex, ownerBot.name, 'xs') : ''
  const accentClass =
    item.status === 'needs-you' ? ' kb-card-needs' : liveWorker ? ' kb-card-live' : ''
  const menuOpen = kanbanMenuOpenKey === openKey
  const backlogBtn = backlogActionButtonHtml(item, openKey, false, 'kb-backlog-btn kb-menu-item', true)
  const backlogMenu = `<div class="kb-menu-wrap" data-dom-key="kb-menu-wrap:${esc(openKey)}"><button type="button" class="kb-menu-toggle" data-toggle-kb-menu="${esc(openKey)}" aria-haspopup="menu" aria-expanded="${menuOpen ? 'true' : 'false'}" title="Mais ações do item" aria-label="Mais ações do item">⋯</button><div class="kb-menu" role="menu" data-kb-menu="1" data-dom-key="kb-menu:${esc(openKey)}"${menuOpen ? '' : ' hidden'}>${backlogBtn}</div></div>`
  const worktreeDetails = [
    item.repoName ? `Repositório: ${item.repoName}` : '',
    item.linkedWorkspaceLabel ? `Worktree: ${item.linkedWorkspaceLabel}` : '',
    item.linkedWorkspaceBranch ? `Branch: ${item.linkedWorkspaceBranch}` : ''
  ].filter(Boolean)
  const cardTitle = [item.title, ...worktreeDetails, 'Clique para abrir o Drawer'].join(' · ')
  const ownerTitle = [item.ownerBotName, host.host, host.hostDetail].filter(Boolean).join(' · ')
  return `
    <div class="kb-card${accentClass}" data-dom-key="kb-card:${esc(openKey)}" data-open-item="${esc(openKey)}" data-kb-item="${esc(openKey)}" role="button" tabindex="0" title="${esc(cardTitle)}">
      <div class="kb-card-top">
        <span class="kb-card-id">#${item.number}</span>
        ${timeHtml}
      </div>
      <div class="kb-card-title" title="${esc(item.title)}">${esc(item.title)}</div>
      <div class="kb-card-meta">${meta.join('')}</div>
      <div class="kb-card-foot">
        <span class="kb-owner" title="${esc(ownerTitle)}">${avatar}<span class="kb-owner-name" title="${esc(item.ownerBotName)}">${esc(item.ownerBotName)}</span></span>
        ${backlogMenu}
      </div>
    </div>`
}

function kanbanNeedsStrip(needs: readonly TaskFlowItem[], snap: TelemetrySnapshot): string {
  if (needs.length === 0) return ''
  const rows = needs
    .map((item) => {
      const openKey = itemOpenKey(item, snap)
      const summary = `#${item.number} · ${item.title}`
      return `<div class="kb-needs-row" data-dom-key="kb-needs:${esc(openKey)}" data-open-item="${esc(openKey)}" role="button" tabindex="0" title="${esc(summary)}">
        <span class="kb-needs-text">#${item.number} · ${esc(item.title)}</span>
        <span class="kb-needs-cta">Decidir ↗</span>
      </div>`
    })
    .join('')
  return `<div class="kb-needs-strip" data-dom-key="kb-needs-strip" data-kb-needs-strip="1" role="region" aria-label="Needs you">
      <div class="kb-needs-head">
        <span class="kb-needs-badge">Needs you · ${needs.length}</span>
      </div>
      <div class="kb-needs-list">${rows}</div>
    </div>`
}

function kanbanFunnel(columns: readonly KanbanStageColumn[]): string {
  const chips = columns
    .filter((column) => {
      const isHumanGate = column.stage === 'human-gate' || column.stages.includes('human-gate')
      return !isHumanGate || column.items.length > 0
    })
    .map((column) => {
      const count = column.items.length
      const state = count > 0 ? 'has' : 'empty'
      const countLabel = `${count} ${count === 1 ? 'item' : 'itens'}`
      return `<span class="kb-funnel-chip ${state}" data-dom-key="kb-funnel:${esc(column.id)}" data-kb-funnel="${esc(column.id)}" data-kb-funnel-count="${count}" role="listitem" aria-label="${esc(`${column.label} ${count}`)}" title="${esc(`${column.label} · ${countLabel}`)}"><span class="kb-dot kb-dot-${column.tone}" aria-hidden="true"></span><span class="kb-funnel-label">${esc(column.label)}</span><span class="kb-funnel-count">${count}</span></span>`
    })
    .join('')
  return `<div class="kb-funnel-strip" data-dom-key="kb-funnel" data-kb-funnel-strip="1" role="list" aria-label="Funil da esteira">${chips}</div>`
}

function kanbanColumn(
  column: KanbanStageColumn,
  snap: TelemetrySnapshot,
  ownerByBotId: Map<string, BotNode>,
  now: number,
  prCiContext: PrCiContext
): string {
  const count = column.items.length
  const countLabel = `${count} ${count === 1 ? 'item' : 'itens'}`
  const titleAttr = `${column.label} · ${countLabel}`
  const cards = column.items
    .map((item) => kanbanCard(item, snap, ownerByBotId.get(item.ownerBotId), now, prCiContext))
    .join('')
  const headContent = `<span class="kb-col-title" title="${esc(titleAttr)}"><span class="kb-dot kb-dot-${column.tone}" aria-hidden="true"></span><span class="kb-col-label">${esc(column.label)}</span></span><span class="kb-col-count">${count}</span>`
  return `<div class="kb-col kb-tone-${column.tone}" data-dom-key="kb-col:${esc(column.id)}" data-kb-col="${esc(column.id)}" data-kb-count="${count}">
        <div class="kb-col-head">${headContent}</div>
        <div class="kb-col-body">${cards}</div>
      </div>`
}

function kanbanBoard(filtered: readonly TaskFlowItem[], snap: TelemetrySnapshot): string {
  const needs = needsYouItems(filtered)
  const columns = groupItemsByStage(filtered, snap.stageLabels)
  const activeColumns = columns.filter((column) => column.items.length > 0)
  const ownerByBotId = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const now = relativeNow(snap)
  const prCiContext = buildPrCiContext(snap.bots, snap.items)
  const emptyHint =
    filtered.length === 0
      ? '<div class="empty-hint kb-empty">Sem itens no filtro atual.</div>'
      : ''
  return `<div class="kb-wrap" data-dom-key="kb-wrap">
      ${kanbanNeedsStrip(needs, snap)}
      ${kanbanFunnel(columns)}
      ${emptyHint}
      <div class="kb-board" data-dom-key="kb-board" role="list" aria-label="Kanban da esteira">
        ${activeColumns.map((column) => kanbanColumn(column, snap, ownerByBotId, now, prCiContext)).join('')}
      </div>
    </div>`
}

interface BacklogEntry {
  item: TaskFlowItem
  decision: BacklogDecision
}

function backlogKindLabel(kind: BacklogKind | null): string {
  return kind === 'planned' ? 'Planejado' : 'Estacionado'
}

function backlogKindTitle(kind: BacklogKind | null): string {
  return kind === 'planned'
    ? 'Status nativo planejado: entra automaticamente no Backlog enquanto não há worker ativo'
    : 'Estacionado manualmente no Backlog'
}

function backlogRowHtml(
  entry: BacklogEntry,
  snap: TelemetrySnapshot,
  now: number
): string {
  const item = entry.item
  const bot = snap.bots.find((candidate) => candidate.id === item.ownerBotId)
  const openKey = itemOpenKey(item, snap)
  const kindLabel = backlogKindLabel(entry.decision.kind)
  const kindClass = entry.decision.kind === 'planned' ? 'is-planned' : 'is-stalled'
  const avatar = bot ? avatarHtml(bot.avatar, bot.accentHex, bot.name, 'xs') : ''
  const age = formatAgeCompact(item.createdAtMs ?? item.updatedAtMs, now)
  const bringButton = backlogActionButtonHtml(item, openKey, true, 'mini-btn backlog-bring-btn')
  const rowTitle = `#${item.number} · ${item.title}`
  return `<div class="backlog-row" data-dom-key="backlog:${esc(openKey)}" data-open-item="${esc(openKey)}" data-backlog-item="${esc(openKey)}" role="button" tabindex="0" title="${esc(rowTitle)}">
        <span class="backlog-num">#${item.number}</span>
        <span class="backlog-title" title="${esc(item.title)}">${esc(item.title)}</span>
        <span class="pill backlog-kind ${kindClass}" title="${esc(backlogKindTitle(entry.decision.kind))}">${esc(kindLabel)}</span>
        <span class="backlog-owner">${avatar}<span class="backlog-owner-name" title="${esc(item.ownerBotName)}">${esc(item.ownerBotName)}</span></span>
        <span class="backlog-age">${esc(age || '—')}</span>
        ${bringButton}
      </div>`
}

function backlogPanelHtml(entries: readonly BacklogEntry[], snap: TelemetrySnapshot): string {
  if (entries.length === 0) {
    return `<div class="backlog-panel" data-dom-key="backlog-panel" role="list"><div class="empty-hint backlog-empty" data-dom-key="backlog-empty">Nenhum item no backlog.</div></div>`
  }
  const now = relativeNow(snap)
  return `<div class="backlog-panel" data-dom-key="backlog-panel" role="list">${entries
    .map((entry) => backlogRowHtml(entry, snap, now))
    .join('')}</div>`
}

function pipeline(snap: TelemetrySnapshot): string {
  const str = panelStrings(snap)
  const visible = visibleItems(snap.items, snap.bots)
  const classified = visible.map((item) => {
    const classification = classificationOfItem(item, snap)
    const placement = decideBacklogPlacement(
      {
        status: item.status,
        key: itemOpenKey(item, snap),
        activeWorkerNow: classification.hasActiveWorker
      },
      backlogState
    )
    const effective =
      item.currentStage === classification.stage
        ? item
        : { ...item, currentStage: classification.stage }
    return { item: effective, classification, placement }
  })
  const activeItems = classified.filter((entry) => !entry.placement.inBacklog).map((entry) => entry.item)
  const backlogEntries: BacklogEntry[] = classified
    .filter((entry) => entry.placement.inBacklog)
    .map((entry) => ({ item: entry.item, decision: entry.placement }))
  const handoffs = buildHandoffCards(snap)
  const rows = activeItems.map((item) => pipelineRow(item, snap, handoffs)).join('')
  const activeTab = itemsTab === 'active'
  const backlogTab = itemsTab === 'backlog'
  const activityTab = activeTab && pipelineViewMode === 'activity'
  const activityEvents = activityTab ? filterActivityFeed(snap.activityFeed, activityFilter) : []
  const activeTable = `<div class="table-pipe" role="table" aria-label="Esteira de engenharia">
        <div class="pipe-head" role="row">
          <span role="columnheader">Status</span>
          <span role="columnheader">Item</span>
          <span role="columnheader">Dono</span>
          <span role="columnheader">Vínculo</span>
          <span role="columnheader">Aberto há</span>
          <span role="columnheader">Backlog</span>
        </div>
        ${rows || '<div class="empty-hint">Sem itens no filtro atual.</div>'}
      </div>`
  const tabGroup = `<div class="items-tab-group" role="group" aria-label="${esc(str.tabActive)} / Backlog / ${esc(str.tabCompleted)}">
          <button type="button" class="fbtn items-tab${activeTab ? ' active' : ''}" data-items-tab="active" aria-pressed="${activeTab ? 'true' : 'false'}">${esc(str.tabActive)} (${activeItems.length})</button>
          <button type="button" class="fbtn items-tab${backlogTab ? ' active' : ''}" data-items-tab="backlog" aria-pressed="${backlogTab ? 'true' : 'false'}">Backlog (${backlogEntries.length})</button>
          <button type="button" class="fbtn items-tab${itemsTab === 'completed' ? ' active' : ''}" data-items-tab="completed" aria-pressed="${itemsTab === 'completed' ? 'true' : 'false'}">${esc(str.tabCompleted)}</button>
        </div>`
  const viewToggle = activeTab
    ? `<div class="pipe-view-toggle" data-dom-key="pipe-view-toggle" role="group" aria-label="Modo de visualização">
          <button type="button" class="pipe-view-btn${pipelineViewMode === 'list' ? ' active' : ''}" data-pipe-view="list" aria-pressed="${pipelineViewMode === 'list' ? 'true' : 'false'}">Lista</button>
          <button type="button" class="pipe-view-btn${pipelineViewMode === 'kanban' ? ' active' : ''}" data-pipe-view="kanban" aria-pressed="${pipelineViewMode === 'kanban' ? 'true' : 'false'}">Kanban</button>
          <button type="button" class="pipe-view-btn${pipelineViewMode === 'activity' ? ' active' : ''}" data-pipe-view="activity" aria-pressed="${pipelineViewMode === 'activity' ? 'true' : 'false'}">Atividade</button>
        </div>`
    : ''
  const activeContent = activeTab
    ? pipelineViewMode === 'activity'
      ? activityFeedHtml(snap, activityEvents)
      : pipelineViewMode === 'kanban'
        ? kanbanBoard(activeItems, snap)
        : activeTable
    : backlogTab
      ? backlogPanelHtml(backlogEntries, snap)
      : doneHistoryPanelHtml(snap, str)
  const sectionTitle = activeTab
    ? pipelineViewMode === 'activity'
      ? 'Atividade recente (BRT)'
      : 'Itens ativos na esteira'
    : backlogTab
      ? 'Itens no backlog'
      : str.tabCompleted
  const activeEmpty = activeTab && pipelineViewMode !== 'activity' && activeItems.length === 0
  const backlogEmpty = backlogTab && backlogEntries.length === 0
  const collapsibleEmpty = activeEmpty || backlogEmpty
  const beltCollapsed = collapsibleEmpty && !beltExpandedEmpty
  const emptyStripText = activeEmpty
    ? str.emptyBeltActive(activeItems.length)
    : str.emptyBeltBacklog(backlogEntries.length)
  const backlogShortcut =
    activeEmpty && backlogEntries.length > 0
      ? `<button type="button" class="fbtn subtle tf-btn ghost pa-belt-link" data-items-tab="backlog" data-belt-backlog-shortcut="1" title="${esc(str.openBacklogShortcut(backlogEntries.length))}">${esc(str.openBacklogShortcut(backlogEntries.length))}</button>`
      : ''
  const collapsedFunnel =
    beltCollapsed && activeEmpty && pipelineViewMode === 'kanban'
      ? kanbanFunnel(groupItemsByStage(activeItems, snap.stageLabels))
      : ''
  const beltCollapsedBar = beltCollapsed
    ? `<div class="pa-belt-empty-inline" data-dom-key="belt-empty-inline" data-belt-empty-collapsed="1" role="status"${backlogEmpty ? ' title="Nenhum item no backlog."' : ''}>
        <span class="pa-belt-empty-text">${esc(emptyStripText)}</span>
        <div class="pa-belt-empty-actions">
          ${backlogShortcut}
          <button type="button" class="fbtn subtle tf-btn ghost pa-belt-expand" data-toggle-empty-belt="1" aria-expanded="false" title="Expandir a esteira vazia mostrando colunas e cabeçalho">${esc(str.expandColumns)}</button>
        </div>
      </div>${collapsedFunnel}`
    : ''
  const manualEmptyBar =
    collapsibleEmpty && beltExpandedEmpty
      ? `<div class="pa-belt-manual-bar" data-dom-key="belt-manual-bar">
          <span class="pa-belt-manual-count">${esc(activeEmpty ? `${activeItems.length} ${str.openCountSuffix}` : `${backlogEntries.length} no backlog`)}</span>
          <button type="button" class="fbtn subtle tf-btn ghost pa-belt-collapse" data-toggle-empty-belt="1" aria-expanded="true" title="Recolher a esteira vazia para uma faixa compacta">${esc(str.collapseEmptyBelt)}</button>
        </div>`
      : ''
  const sideCount = activeTab
    ? pipelineViewMode === 'activity'
      ? `<span class="sub">${activityEvents.length} evento${activityEvents.length === 1 ? '' : 's'}</span>`
      : `<span class="sub">${activeItems.length} aberto(s)</span>`
    : backlogTab
      ? `<span class="sub">${backlogEntries.length} no backlog</span>`
      : ''
  return `
    <div class="panel-box table-pipe-box pa-belt" data-dom-key="pipeline" data-belt-empty-collapsed="${beltCollapsed ? '1' : '0'}" data-belt-tab="${itemsTab}" data-belt-view="${pipelineViewMode}">
      <div class="section-head items-head pa-belt-bar">
        <div class="items-head-main">
          <div class="section-title">${esc(sectionTitle)}</div>
          ${activityTab ? '' : tabGroup}
        </div>
        <div class="items-head-side">
          ${viewToggle}
          ${sideCount}
        </div>
      </div>
      ${beltCollapsedBar}
      ${beltCollapsed ? '' : `<div class="pa-belt-body pa-belt-table">${manualEmptyBar}${activeContent}</div>`}
    </div>`
}

function relativeAgo(atMs: number | undefined, now: number): string {
  if (!atMs) return ''
  const diff = Math.max(0, now - atMs)
  const seconds = Math.floor(diff / 1000)
  if (seconds < 60) return `há ${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `há ${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `há ${hours}h`
  return `há ${Math.floor(hours / 24)}d`
}

function activityTimeText(event: ActivityFeedEvent): string {
  const time = (event.timeBrt ?? '').trim()
  if (!time) return ''
  return /brt/i.test(time) ? time : `${time} BRT`
}

function activityTimeTitle(event: ActivityFeedEvent): string {
  const date = (event.dateBrt ?? '').trim()
  const time = activityTimeText(event)
  if (date && time) return `${date} ${time}`
  return date || time
}

function toggleActivityExpanded(id: string): void {
  if (!id) return
  if (expandedActivityIds.has(id)) expandedActivityIds.delete(id)
  else expandedActivityIds.add(id)
  render()
}

function activityLinkedItemNumber(
  event: ActivityFeedEvent,
  snap: TelemetrySnapshot,
  openKey: string | undefined
): number | undefined {
  if (typeof event.itemNumber === 'number' && Number.isFinite(event.itemNumber)) {
    return event.itemNumber
  }
  if (!openKey) return undefined
  const match = (snap.items ?? []).find(
    (item) => itemCompositeKey(item, snap.bots ?? []) === openKey
  )
  return match?.number
}

function activityOpenTargetButtonHtml(target: ActivityEventOpenTarget | null): string {
  if (!target) return ''
  if (target.kind === 'workspace') {
    const attrs = [
      `data-open-workspace="${esc(target.workspaceId)}"`,
      `data-workspace-branch="${esc(target.branch ?? '')}"`,
      ...(target.identityKey ? [`data-workspace-identity="${esc(target.identityKey)}"`] : []),
      ...(target.hostId ? [`data-workspace-host="${esc(target.hostId)}"`] : [])
    ].join(' ')
    return `<button type="button" class="act-detail-btn" ${attrs} title="Abrir workspace/worker no Orca">Abrir worker/chat ↗</button>`
  }
  const attrs = [
    `data-open-bot="${esc(target.botId)}"`,
    `data-bot-name="${esc(target.botName ?? '')}"`,
    `data-bot-folder="${esc(target.folder ?? '')}"`,
    ...(target.chatId ? [`data-chat-id="${esc(target.chatId)}"`] : []),
    ...(target.hostId ? [`data-host-id="${esc(target.hostId)}"`] : [])
  ].join(' ')
  return `<button type="button" class="act-detail-btn" ${attrs} title="Abrir bot/chat no Orca">Abrir worker/chat ↗</button>`
}

function activityDetailMetaHtml(
  event: ActivityFeedEvent,
  actors: string,
  target: ActivityEventOpenTarget | null
): string {
  const parts: string[] = []
  const fullDateTime = formatActivityFullDateTimeBrt(event)
  if (fullDateTime) {
    parts.push(`<span class="act-detail-time">${esc(fullDateTime)}</span>`)
  }
  if (actors) {
    parts.push(`<span class="act-detail-actors">${esc(actors)}</span>`)
  }
  if (event.workerLabel) {
    parts.push(`<span class="act-detail-meta">Worker: ${esc(event.workerLabel)}</span>`)
  }
  const branch =
    event.worktreeBranch ?? (target?.kind === 'workspace' ? target.branch : undefined)
  if (branch) {
    parts.push(`<span class="act-detail-meta">Branch: <code>${esc(branch)}</code></span>`)
  }
  const workspaceId =
    event.workspaceId ?? (target?.kind === 'workspace' ? target.workspaceId : undefined)
  if (workspaceId) {
    parts.push(
      `<span class="act-detail-meta">Workspace: <code>${esc(workspaceId)}</code></span>`
    )
  }
  return parts.join('')
}

function activityEventHtml(event: ActivityFeedEvent, snap: TelemetrySnapshot): string {
  const openKey = resolveActivityEventItemKey(event, snap)
  const tone = activityBadgeTone(event)
  const badgeLabel = activityBadgeLabel(event)
  const actors = activityActorsText(event)
  const actorParts = activityActorParts(event)
  const actorsClass = actorParts.targetTruncatable
    ? 'act-actors act-actors-target-long'
    : 'act-actors'
  const actorFrom = actorParts.actor
    ? `<span class="act-actor-from">${esc(actorParts.actor)}</span>`
    : ''
  const actorTo = actorParts.hasTarget
    ? `<span class="act-actor-to">→ ${esc(actorParts.target)}</span>`
    : ''
  const actorsHtml = actorFrom || actorTo ? `${actorFrom}${actorTo}` : ''
  const summary = event.summary ?? ''
  const timeText = activityTimeText(event)
  const timeTitle = activityTimeTitle(event)
  const isExpanded = expandedActivityIds.has(event.id)
  const detailText = (event.detailText ?? '').trim() || summary
  const domKey = `act:${esc(event.id)}`
  const head = `<div class="act-row-head act-row-link" data-toggle-activity="${esc(event.id)}" role="button" tabindex="0" aria-expanded="${isExpanded ? 'true' : 'false'}" title="${esc(isExpanded ? 'Recolher detalhes do evento' : 'Expandir detalhes do evento')}">
      <span class="act-caret" aria-hidden="true">${isExpanded ? '▾' : '▸'}</span>
      <span class="act-time" title="${esc(timeTitle)}">${esc(timeText)}</span>
      <span class="act-badge act-${esc(tone)}">${esc(badgeLabel)}</span>
      <span class="${actorsClass}" title="${esc(actors)}">${actorsHtml}</span>
      <span class="act-summary" title="${esc(summary)}">${esc(summary)}</span>
    </div>`
  if (!isExpanded) {
    return `<div class="act-row" data-dom-key="${domKey}" data-activity-id="${esc(event.id)}">${head}</div>`
  }
  const openNumber = activityLinkedItemNumber(event, snap, openKey)
  const openTarget = resolveActivityEventOpenTarget(event, snap)
  const openItemButton = openKey
    ? `<button type="button" class="act-detail-btn" data-open-item="${esc(openKey)}" title="Abrir item no Drawer">${esc(openNumber !== undefined ? `Abrir Item #${openNumber}` : 'Abrir Item')}</button>`
    : ''
  const openTargetButton = activityOpenTargetButtonHtml(openTarget)
  const actions =
    openItemButton || openTargetButton
      ? `<div class="act-detail-actions">${openItemButton}${openTargetButton}</div>`
      : ''
  const detail = `<div class="act-detail" data-dom-key="act-detail:${esc(event.id)}">
      <div class="act-detail-text">${esc(detailText)}</div>
      <div class="act-detail-meta">${activityDetailMetaHtml(event, actors, openTarget)}</div>
      ${actions}
    </div>`
  return `<div class="act-row act-row-expanded" data-dom-key="${domKey}" data-activity-id="${esc(event.id)}">${head}${detail}</div>`
}

function activityFeedHtml(
  snap: TelemetrySnapshot,
  events: readonly ActivityFeedEvent[]
): string {
  const counts = countActivityFilters(snap.activityFeed)
  const filterButtons = ACTIVITY_FILTERS.map((option) => {
    const count = counts[option.id]
    const active = activityFilter === option.id
    return `<button type="button" class="act-filter${active ? ' active' : ''}" data-activity-count="${count}" aria-label="${esc(`${option.label} (${count})`)}" data-activity-filter="${esc(option.id)}" aria-pressed="${active ? 'true' : 'false'}">${esc(option.label)}</button>`
  }).join('')
  const now = relativeNow()
  let lastDateBrt = ''
  const rows = events
    .map((event) => {
      const dateBrt = (event.dateBrt ?? '').trim()
      let separator = ''
      if (dateBrt && dateBrt !== lastDateBrt) {
        const label = activityDateDividerLabel(dateBrt, now)
        separator = `<div class="act-date-sep" role="separator" aria-label="${esc(label)}"><span>${esc(label)}</span></div>`
        lastDateBrt = dateBrt
      }
      return `${separator}${activityEventHtml(event, snap)}`
    })
    .join('')
  const content = rows
    ? `<div class="activity-list" data-dom-key="activity-list">${rows}</div>`
    : `<div class="empty-hint activity-empty" data-dom-key="activity-empty">Nenhum evento recente neste filtro.</div>`
  return `<div class="activity-feed" data-dom-key="activity-feed" data-activity-filter-active="${esc(activityFilter)}">
      <div class="activity-filters" data-dom-key="activity-filters" role="group" aria-label="Filtros do feed de atividade">${filterButtons}</div>
      ${content}
    </div>`
}

function activeChatAgeLabel(atMs: number | undefined, now: number): string {
  if (typeof atMs !== 'number' || !Number.isFinite(atMs) || atMs <= 0) return ''
  const totalSeconds = Math.max(0, Math.floor((now - atMs) / 1000))
  if (totalSeconds < 60) return '< 1m'
  const totalMinutes = Math.floor(totalSeconds / 60)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
}

/** Duração compacta decorrida desde `atMs` (`37s`, `5m`, `2h`, `3d`). */
function elapsedCompact(atMs: number | undefined, now: number): string {
  if (!atMs) return ''
  const diff = Math.max(0, now - atMs)
  const seconds = Math.floor(diff / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

/** Atualiza só os textos de tempo relativo no DOM, preservando foco, scroll e cards abertos. */
function refreshRelativeTimes(): void {
  if (!snapshot) return
  const now = relativeNow()
  for (const container of [root, drawer]) {
    for (const el of container.querySelectorAll<HTMLElement>('[data-relative-at]')) {
      const at = Number(el.dataset.relativeAt)
      if (!Number.isFinite(at) || at <= 0) continue
      const kind = el.dataset.relativeKind
      if (kind === 'chat-ago') {
        const label = chatAgoPillText(at, now)
        el.textContent =
          activePanelLocale() === 'en' ? translateUiTextToEnglish(label) : label
        continue
      }
      if (kind === 'chat-active') {
        const age = activeChatAgeLabel(at, now)
        const label =
          activePanelLocale() === 'en'
            ? `● active${age ? ` · ${age}` : ''}`
            : `● ativo${age ? ` · ${age}` : ''}`
        el.textContent = label
        continue
      }
      el.textContent =
        kind === 'compact'
          ? formatAgeCompact(at, now) || '—'
          : kind === 'elapsed'
            ? elapsedCompact(at, now) || '—'
            : kind === 'measure'
              ? formatRelativeAgoMinute(at, now) || '—'
              : relativeAgo(at, now)
    }
    for (const el of container.querySelectorAll<HTMLElement>('[data-sys-measure-at]')) {
      const at = Number(el.dataset.sysMeasureAt)
      if (!Number.isFinite(at) || at <= 0) continue
      const ago = formatRelativeAgoMinute(at, now)
      const fullDate = formatBrasiliaDateTime(at)
      el.title = ago ? `${ago} · ${fullDate}` : fullDate
    }
    for (const el of container.querySelectorAll<HTMLElement>('.pipe-age[data-pipe-age]')) {
      const at = Number(el.dataset.pipeAge)
      if (!Number.isFinite(at) || at <= 0) continue
      const band = ageBand(at, now)
      el.classList.remove('age-fresh', 'age-medium', 'age-old', 'age-none')
      el.classList.add(`age-${band}`)
    }
    for (const el of container.querySelectorAll<HTMLElement>('[data-usage-duration]')) {
      const start = Number(el.dataset.usageStart)
      if (!Number.isFinite(start) || start <= 0) continue
      const kind = el.dataset.usageDuration
      if (kind === 'dispatch-running' || kind === 'item-running') {
        el.textContent = formatDurationCoarse(now - start)
      }
    }
    for (const el of container.querySelectorAll<HTMLElement>('[data-stale-at]')) {
      const at = Number(el.dataset.staleAt)
      if (!Number.isFinite(at) || at <= 0) continue
      const configured = Number(el.dataset.staleMs)
      const thresholdMs = Number.isFinite(configured) && configured > 0 ? configured : 180_000
      el.hidden = now - at <= thresholdMs
    }
    for (const el of container.querySelectorAll<HTMLElement>('[data-bot-recency-at]')) {
      const rawAt = Number(el.dataset.botRecencyAt)
      const activeNow = el.dataset.botRecencyActive === '1'
      const recency = formatRoundRecency(
        Number.isFinite(rawAt) && rawAt > 0 ? rawAt : undefined,
        now,
        { activeNow }
      )
      el.textContent =
        resolvePanelLocale(snapshot?.language) === 'en' ? translateUiTextToEnglish(recency.label) : recency.label
      el.classList.remove(
        'bot-recency-live',
        'bot-recency-idle',
        'bot-recency-stale',
        'bot-recency-none'
      )
      el.classList.add(`bot-recency-${recency.tone}`)
      const card = el.closest<HTMLElement>('.bot-card')
      if (card) card.classList.toggle('bot-inactive', recency.stale)
    }
  }
}

function stopRelativeTicker(): void {
  if (relativeTicker !== null) clearInterval(relativeTicker)
  relativeTicker = null
}

function startRelativeTicker(): void {
  if (relativeTicker !== null || document.hidden) return
  relativeTicker = setInterval(() => {
    if (document.hidden) return
    refreshRelativeTimes()
  }, RELATIVE_TICK_MS)
}

function collapseBotChartsOnTabLeave(): void {
  if (expandedBotCharts.size === 0 && expandedThreadCharts.size === 0) return
  expandedBotCharts.clear()
  expandedThreadCharts.clear()
  if (snapshot) render()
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

function threadStatusLabel(worker: WorkerExecution): string {
  const kind = workerAttentionKind(worker)
  if (kind === 'permission') return '🔐 Permissão'
  if (kind === 'credit') return '💳 Sem crédito'
  if (kind === 'error') return '⚠ Erro'
  if (worker.state === 'working') return 'Executando'
  if (worker.state === 'waiting') return 'Aguardando'
  if (worker.state === 'succeeded') return 'Concluído'
  if (worker.state === 'failed') return 'Falhou'
  return workerStateLabel(worker.state)
}

function normalizeWorkerAlertText(value: string): string {
  return value.replace(/\b(?:in[_\s-]?progress)\b/gi, 'Executando')
}

function threadStatusClass(worker: WorkerExecution, isHomeThread = false): string {
  if (workerAttentionKind(worker) !== 'ok') return 'st-error'
  if (isRunningExecution(worker)) {
    if (isHomeThread) return 'st-work'
    return isHomeSession(worker) ? 'st-chat-active' : 'st-worker-active'
  }
  if (worker.state === 'working') return 'st-work'
  if (worker.state === 'waiting') return 'st-wait'
  if (worker.state === 'succeeded') return 'st-done'
  if (worker.state === 'failed') return 'st-error'
  return 'st-idle'
}

function threadStatusTitle(worker: WorkerExecution): string {
  const kind = workerAttentionKind(worker)
  if (kind === 'ok') return threadStatusLabel(worker)
  const summary = workerAttentionSummary(worker)
  return summary ? `${threadStatusLabel(worker)} · ${summary}` : threadStatusLabel(worker)
}

function staleHint(worker: WorkerExecution, now: number): string {
  if (worker.state !== 'working' || !worker.lastOutputAtMs) return ''
  // Sessões/workers estruturados sem PTY não têm stream de saída contínuo: o alerta de
  // saída parada fica reservado a terminais PTY com saída, evitando falso positivo em OpenCode.
  if (worker.structuredHostOwned === true) return ''
  const thresholds = resolveThresholds(snapshot?.thresholds)
  const staleThresholdMs = thresholds.staleOutputSeconds * 1000
  const stale = isStaleOutput(worker, now, staleThresholdMs)
  return `<span class="thread-stale" data-stale-at="${worker.lastOutputAtMs}" data-stale-ms="${staleThresholdMs}"${stale ? '' : ' hidden'} title="Última saída em ${esc(formatBrasiliaDateTime(worker.lastOutputAtMs))}">⏱ Sem saída <span data-relative-at="${worker.lastOutputAtMs}">${esc(relativeAgo(worker.lastOutputAtMs, now))}</span></span>`
}

/** Sub-nós recuados na linha vertical da thread (subagentes aninhados). */
function childrenHtml(worker: WorkerExecution): string {
  if (!worker.children || worker.children.length === 0) return ''
  const nodes = worker.children
    .map(
      (child) => `
      <div class="thread-child">
        <span class="thread-child-dot"></span>
        <span class="thread-child-name" title="${esc(child.fullName ?? child.name)}">${esc(child.name)}</span>
        <span class="pill st-idle" title="${esc(child.agent)}">${esc(child.agent)}</span>
        <span class="thread-child-state">${esc(child.state)}</span>
        ${
          child.toolName
            ? `<span class="thread-child-tool" title="${esc(child.fullToolText ?? `${child.toolName}${child.toolInput ? `: ${child.toolInput}` : ''}`)}">${esc(child.toolName)}${child.toolInput ? `: ${esc(child.toolInput)}` : ''}</span>`
            : ''
        }
      </div>`
    )
    .join('')
  return `<div class="thread-children" data-dom-key="thread-children:${esc(worker.dispatchId)}">${nodes}</div>`
}

/** Uma execução renderizada como thread: linha vertical + cabeçalho compacto + corpo recolhível. */
function cleanBranchRef(branch?: string): string {
  return (branch ?? '').trim().replace(/^refs\/heads\//, '')
}

function shortTarget(value: string, max = 56): string {
  const clean = value.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  if (clean.length <= max) return clean
  if (!/\s/.test(clean)) {
    const tail = clean.split(/[\\/]/).filter(Boolean).pop() ?? clean
    if (tail.length <= max) return tail
  }
  return `${clean.slice(0, max - 1)}…`
}

function toolPillHtml(toolName?: string, toolInput?: string, fullText?: string): string {
  const rawName = (toolName ?? '').trim()
  const name = rawName.toLowerCase()
  const input = (toolInput ?? '').trim()
  let icon = '🔧'
  let action = rawName || 'Ferramenta'
  if (
    name.includes('terminal') ||
    name === 'bash' ||
    name === 'shell' ||
    name === 'exec_command' ||
    name === 'run_command' ||
    name === 'powershell' ||
    name === 'cmd'
  ) {
    icon = '⚙'; action = 'Terminal'
  } else if (name.includes('read') || name.includes('cat') || name.includes('view')) {
    icon = '📄'; action = 'Lendo'
  } else if (name.includes('edit') || name.includes('write') || name.includes('replace') || name.includes('patch')) {
    icon = '✏️'; action = 'Editando'
  } else if (name.includes('search') || name.includes('grep') || name.includes('glob') || name.includes('find')) {
    icon = '🔎'; action = 'Buscando'
  } else if (name.includes('web') || name.includes('fetch') || name.includes('http') || name.includes('browser')) {
    icon = '🌐'; action = 'Web'
  } else if (name.includes('agent') || name.includes('task') || name.includes('dispatch') || name.includes('subagent')) {
    icon = '🤖'; action = 'Subagente'
  }
  const target = shortTarget(input, 56)
  const label = target ? `${action} · ${target}` : action
  const title = fullText || (input ? `${rawName || 'tool'}: ${input}` : (rawName || action))
  return `<span class="tool-pill" title="${esc(title)}"><span class="tool-pill-icon" aria-hidden="true">${icon}</span><span class="tool-pill-text">${esc(label)}</span></span>`
}

/** Converte o rótulo do modelo (`OpenCode Go · deepseek-v4.1-flash`) em `provider/model`. */
function compactModelLabel(label: string): string {
  const clean = (label ?? '').trim()
  if (!clean) return ''
  const sep = clean.indexOf(' · ')
  if (sep < 0) return clean
  const provider = clean.slice(0, sep).trim().toLowerCase().replace(/\s+/g, '-')
  const model = clean.slice(sep + 3).trim()
  return model ? `${provider}/${model}` : provider
}

interface WorkerModelDisplay {
  text: string
  className: string
  title: string
}

/** Sessão Home (`session:`) não é worker supervisionado (`ctx_...`). */
function isHomeSession(worker: WorkerExecution): boolean {
  return worker.kind === 'session' || worker.dispatchId.startsWith('session:')
}

/** Subtítulo monoespaçado do modelo real, sempre em tom neutro (sem alerta visual de modelo). */
function workerModelDisplay(worker: WorkerExecution): WorkerModelDisplay {
  const status = worker.modelStatus
  const compact = status === 'unspecified' ? '' : compactModelLabel(worker.modelLabel)
  if (!compact) {
    if (worker.agent === 'antigravity') {
      return {
        text: 'antigravity · padrão',
        className: 'is-default',
        title: `Modelo: Antigravity · padrão do motor (${modelStatusHint(status)})`
      }
    }
    if (worker.agent === 'opencode') {
      return {
        text: 'opencode · padrão',
        className: 'is-default',
        title: `Modelo: OpenCode · padrão do motor (${modelStatusHint(status)})`
      }
    }
    const fallbackCompact = compactModelLabel(worker.modelLabel) || engineLabel(worker.agent)
    const fallbackText = isHomeSession(worker)
      ? fallbackCompact
      : shortModelName(fallbackCompact) || fallbackCompact
    return {
      text: fallbackText,
      className: 'is-default',
      title: `Modelo: ${fallbackText} · ${modelStatusHint(status)}`
    }
  }
  const mapped = shortModelDisplayName(compact)
  const display = mapped || (isHomeSession(worker) ? compact : shortModelName(compact) || compact)
  return {
    text: display,
    className: 'is-default',
    title: `Modelo real: ${worker.modelLabel}`
  }
}

function effortMiniPillHtml(
  effort: string | null | undefined,
  effortSource?: string | null
): string {
  const info = classifyEffort(effort)
  if (!info) return ''
  const title = effortPillTitle(info, effortSource)
  if (info.tone === 'warn') {
    return `<span class="mini-warn" title="${esc(title)}">${EFFORT_WARN_SVG}${esc(info.text)}</span>`
  }
  return `<span class="mini-neutral" title="${esc(title)}">${esc(info.text)}</span>`
}

function shortBrtTime(ms: number | undefined): string {
  const formatted = formatBrasiliaHourMinute(ms)
  return formatted.endsWith(' BRT') ? formatted.slice(0, -4) : formatted
}

function brtTimeRangeText(usage: DispatchUsage): string {
  if (usage.timingStatus === 'completed') {
    return `${shortBrtTime(usage.dispatchedAtMs)} → ${shortBrtTime(usage.completedAtMs)} BRT`
  }
  if (usage.timingStatus === 'running') {
    return `${shortBrtTime(usage.dispatchedAtMs)} → em andamento`
  }
  const state = usage.workerState ? ` (${usage.workerState})` : ''
  return `${shortBrtTime(usage.dispatchedAtMs)} → sem fim registrado${state}`
}

function dumpPartialTitle(usage: DispatchUsage, prefix: string): string {
  const state = usage.workerState ?? ''
  if (usage.timingStatus === 'completed') {
    return `${prefix}: ${formatBrasiliaHourMinute(usage.dispatchedAtMs)} → ${formatBrasiliaHourMinute(usage.completedAtMs)}${state ? ` · estado ${state}` : ''}`
  }
  if (usage.timingStatus === 'running') {
    return `${prefix}: ${formatBrasiliaHourMinute(usage.dispatchedAtMs)} → em andamento (parcial)${state ? ` · estado ${state}` : ''}`
  }
  return `${prefix}: ${formatBrasiliaHourMinute(usage.dispatchedAtMs)} → sem fim registrado${state ? ` (${state})` : ''} — não soma tempo`
}

function workerUsageTokensPill(worker: WorkerExecution): string {
  const tokens = workerIsolatedTokens(worker)
  if (!tokens || !hasTokenUsage(tokens)) return ''
  const partialWarn = worker.usage?.timingStatus === 'no-end'
  const partialLabel =
    partialWarn || worker.usage?.tokensPartial ? ' (parciais)' : ''
  const scope = isHomeSession(worker) ? 'Tokens do chat' : 'Tokens do worker'
  const title = `${scope}${partialLabel}: ${formatTokenUsageBreakdown(tokens)}`
  return `<span class="mini-tokens" title="${esc(title)}">${esc(formatTokenUsageInline(tokens))}</span>`
}

/** Duração total da sessão/worker (fica só no tooltip do timer e no canto do gráfico expandido). */
function workerTotalDurationText(worker: WorkerExecution): string {
  if (isHomeSession(worker) || !worker.usage) return ''
  const duration = formatDispatchDuration(worker.usage, relativeNow())
  return duration && duration !== '—' ? `total ${duration}` : ''
}

function workerModelHtml(worker: WorkerExecution): string {
  const display = workerModelDisplay(worker)
  const expanded = isThreadExpanded(worker)
  const compactPills = expanded
    ? ''
    : `${workerMetricsToggleHtml(worker)}${workerMissCompactHtml(worker)}${workerUsageTokensPill(worker)}`
  return `<span class="thread-model-group"><span class="thread-model ${display.className}" title="${esc(display.title)}">${esc(display.text)}</span>${effortMiniPillHtml(worker.effort, worker.effortSource)}</span>${compactPills}`
}

/** Estado compartilhado do subcard (chevron e pílula `ctx … ▾` alternam o mesmo id). */
function isThreadExpanded(worker: WorkerExecution): boolean {
  return (
    expandedThreads.has(worker.dispatchId) ||
    Boolean(worker.permissionBlocked) ||
    Boolean(worker.interrupted)
  )
}

/** Série isolada da execução (nunca herda `bot.chatRounds` nem outra execução). */
function workerIsolatedSeries(worker: WorkerExecution): TokenRoundSeries | undefined {
  const series = worker.rounds ?? worker.usage?.rounds
  if (!series || series.total <= 0 || series.rounds.length === 0) return undefined
  return series
}

function workerIsolatedTokens(worker: WorkerExecution): TokenUsageSummary | undefined {
  return worker.tokens ?? worker.usage?.tokens
}

function workerIsolatedMisses(
  worker: WorkerExecution,
  series: TokenRoundSeries | undefined
): number {
  if (typeof worker.cacheMisses === 'number' && Number.isFinite(worker.cacheMisses)) {
    return worker.cacheMisses
  }
  return typeof series?.missCount === 'number' && Number.isFinite(series.missCount)
    ? series.missCount
    : 0
}

function workerContextCap(worker: WorkerExecution): number {
  const cap = worker.modelContextLimit
  return effectiveContextCap(
    typeof cap === 'number' && Number.isFinite(cap) && cap > 0 ? cap : undefined
  )
}

/** Pílula de saúde clicável do subcard: `ctx 275,0k · 28% · 64r ▾`. */
function workerMetricsToggleHtml(worker: WorkerExecution): string {
  const series = workerIsolatedSeries(worker)
  if (!series) return ''
  const cap = workerContextCap(worker)
  const health = botContextHealth(series.lastContext, cap)
  const expanded = isThreadExpanded(worker)
  const label = `ctx ${formatRoundToken(series.lastContext)} · ${formatContextPercent(series.lastContext, cap)} · ${series.total}r`
  const kindLabel = isHomeSession(worker) ? 'Chat' : 'Worker'
  const title = [
    `${kindLabel} · métricas isoladas desta execução (${formatSeriesSummary(series, cap)})`,
    `saúde ${botContextHealthLabel(health)}`,
    expanded ? 'Clique para recolher' : 'Clique para expandir o bloco completo'
  ].join(' · ')
  return `<button type="button" class="pill metrics-dd-btn ctx-pill ctx-tone-${health}" data-toggle-thread="${esc(worker.dispatchId)}" aria-expanded="${expanded ? 'true' : 'false'}" title="${esc(title)}">${esc(label)} <span class="metrics-dd-caret" aria-hidden="true">▾</span></button>`
}

/** Badge compacto de cache miss só no subcard fechado (aberto usa o bloco completo). */
function workerMissCompactHtml(worker: WorkerExecution): string {
  const series = workerIsolatedSeries(worker)
  if (!series || isThreadExpanded(worker)) return ''
  const misses = workerIsolatedMisses(worker, series)
  if (misses <= 0) return ''
  const title = `Queda de prompt cache em ${misses} rodada${misses === 1 ? '' : 's'} desta execução: contexto reenviado como entrada nova`
  return `<span class="pill miss-alert worker-miss-badge" title="${esc(title)}">⚠ ${misses}×</span>`
}

function workerTokensBreakdownPill(tokens: TokenUsageSummary, kindLabel: string): string {
  if (!hasTokenUsage(tokens)) return ''
  const parts = botTokenUsageParts(tokens)
  const title = `Tokens isolados ${kindLabel}: ${formatTokenUsageBreakdown(tokens)}`
  return `<span class="bot-tokens" title="${esc(title)}"><span class="t-up">↑ ${esc(parts.up)}</span> <span class="sep">·</span> <span class="t-cache">↻ ${esc(parts.cache)}</span> <span class="sep">·</span> <span class="t-down">↓ ${esc(parts.down)}</span></span>`
}

/** Bloco completo de telemetria integrado ao subcard aberto (mesmo componente visual do topo). */
function workerTelemetryHtml(worker: WorkerExecution, friendlyLabel?: string): string {
  const series = workerIsolatedSeries(worker)
  const tokens = workerIsolatedTokens(worker)
  const hasTokens = Boolean(tokens && hasTokenUsage(tokens))
  const kindLabel = isHomeSession(worker) ? 'Chat' : 'Worker'
  const chartLabel = friendlyLabel || kindLabel
  if (!series) {
    if (!hasTokens || !tokens) return ''
    return `<div class="worker-telemetry" data-dom-key="thread-telemetry:${esc(worker.dispatchId)}"><div class="worker-telemetry-row">${workerTokensBreakdownPill(tokens, kindLabel)}</div></div>`
  }
  const cap = workerContextCap(worker)
  const lastContext = series.lastContext
  const health = botContextHealth(lastContext, cap)
  const misses = workerIsolatedMisses(worker, series)
  const lastAt = series.rounds.length > 0 ? series.rounds[series.rounds.length - 1]?.atMs : undefined
  const ctxTitle = [
    `Contexto da última rodada (${kindLabel} isolado) vs teto efetivo ${formatCapLabel(cap)}: ${formatBotContextSummary(lastContext, cap)}`,
    `mediana ${formatRoundToken(series.medianContext)} · pico ${formatRoundToken(series.peakContext)} (#${series.peakRound} · ${formatContextPercent(series.peakContext, cap)} do teto)`,
    `saúde ${botContextHealthLabel(health)}`,
    ...(lastAt ? [`última rodada ${formatBrasiliaDateTime(lastAt)}`] : [])
  ].join(' · ')
  const ctxPill = `<span class="pill ctx-pill ctx-tone-${health}" title="${esc(ctxTitle)}"><span class="ctx-k">ctx</span> <span class="ctx-value">${esc(formatBotContextSummary(lastContext, cap))}</span></span>`
  const tokensPill = hasTokens && tokens ? workerTokensBreakdownPill(tokens, kindLabel) : ''
  const cacheHitHtml = cacheHitPillHtml(
    cacheHitRate(tokens, {
      roundCount: series.total,
      partial: worker.usage?.tokensPartial === true
    }),
    tokens,
    `Cache hit do ${kindLabel} isolado`
  )
  const missPill =
    misses > 0
      ? `<span class="pill miss-alert" title="${esc(`Queda de prompt cache em ${misses} rodada${misses === 1 ? '' : 's'} desta execução (> 1) ao longo da série: contexto reenviado como entrada nova`)}">⚠ ${misses}× cache miss</span>`
      : ''
  return `<div class="worker-telemetry" data-dom-key="thread-telemetry:${esc(worker.dispatchId)}">
      <div class="worker-telemetry-row">${ctxPill}${tokensPill}${cacheHitHtml}${missPill}</div>
      ${botChartHtml({ name: chartLabel, chatScopeLabel: chartLabel }, series, cap, false, {
        hideScopePrefix: true,
        rightLabel: workerTotalDurationText(worker),
        showToggle: true,
        toggleId: worker.dispatchId,
        toggleAttribute: 'data-thread-chart-toggle',
        collapsed: !expandedThreadCharts.has(worker.dispatchId)
      })}
    </div>`
}

/** Só repete o badge de host na thread quando ele difere do host do bot. */
function workerHostDiffers(worker: WorkerExecution, bot: BotNode): boolean {
  const botHost = hostDisplayOfBot(bot)
  if (bot.hostId && worker.hostId) return bot.hostId !== worker.hostId
  return workerHostKind(worker) !== botHost.hostKind
}

function agentMailSenderBot(
  mail: ParsedAgentMail
): Pick<BotNode, 'name' | 'avatar' | 'accentHex'> | undefined {
  if (mail.senderKind === 'owner-item' || mail.senderKind === 'worker') return undefined
  const sessionTarget = resolveAgentMailSenderSession(
    mail.senderSessionId,
    snapshot?.sessionBots,
    snapshot?.bots ?? []
  )
  if (sessionTarget) {
    return {
      name: sessionTarget.name,
      avatar: sessionTarget.avatar ?? { kind: 'fallback', src: null },
      accentHex: sessionTarget.accentHex ?? '#475569'
    }
  }
  return findAgentMailSenderBot(mail.senderName, snapshot?.bots ?? [], mail.senderBotId, mail.senderSessionId, snapshot?.sessionBots)
}

function agentMailWorkerTarget(mail: ParsedAgentMail): AgentMailWorkerTarget | undefined {
  if (mail.senderKind !== 'worker') return undefined
  const workers = (snapshot?.bots ?? []).flatMap((bot) => bot.activeWorkers ?? [])
  return resolveAgentMailSenderWorker(mail.senderWorkerId, workers)
}

function agentMailOwnerName(): string {
  return snapshot?.ownerName?.trim() || 'Você'
}

function agentMailSenderName(mail: ParsedAgentMail): string {
  if (mail.senderKind === 'owner-item') return agentMailOwnerName()
  if (mail.senderKind === 'worker') {
    const targetName = agentMailWorkerTarget(mail)?.name?.trim()
    if (targetName) return targetName
    const parsed = mail.senderName?.trim()
    return parsed && !isStructWorkerHandle(parsed) ? parsed : 'Worker'
  }
  const botName = agentMailSenderBot(mail)?.name?.trim()
  return botName || mail.senderName
}

function agentMailAvatarHtml(mail: ParsedAgentMail): string {
  if (mail.senderKind === 'owner-item') {
    const ownerLabel = agentMailOwnerName()
    return `<span class="pedido-mail-avatar-fallback" aria-hidden="true">${esc(initials(ownerLabel).slice(0, 1))}</span>`
  }
  if (mail.senderKind === 'worker') {
    return `<span class="pedido-mail-avatar-fallback" aria-hidden="true">WK</span>`
  }
  const senderBot = agentMailSenderBot(mail)
  if (senderBot) return avatarHtml(senderBot.avatar, senderBot.accentHex, senderBot.name, 'xs')
  return `<span class="pedido-mail-avatar-fallback" aria-hidden="true">${esc(initials(mail.senderName))}</span>`
}

function agentMailPedidoHtml(mail: ParsedAgentMail, domKey?: string): string {
  const str = panelStrings()
  const keyAttr = domKey ? ` data-dom-key="${esc(domKey)}"` : ''
  const ownerItem = mail.senderKind === 'owner-item'
  const workerReturn = mail.mailType === 'worker_done'
  const blockLabel = workerReturn ? str.mailWorkerReturnLabel : str.mailRequestLabel
  const blockTitle = workerReturn ? str.mailWorkerReturnTitle : str.mailRequestLabel
  const typeLabel = ownerItem
    ? mail.itemNumber != null
      ? `Item #${mail.itemNumber}`
      : 'Item'
    : mail.mailType
  const typeTitle = ownerItem
    ? `Notificação de item do dono${mail.itemNumber != null ? ` #${mail.itemNumber}` : ''}`
    : `Tipo de mensagem: ${mail.mailType}`
  const typeChip = typeLabel
    ? `<span class="pedido-mail-type" title="${esc(typeTitle)}">${esc(typeLabel)}</span>`
    : ''
  const senderName = cleanPedidoTooltip(agentMailSenderName(mail)) ?? 'Agente'
  const subjectFull = cleanPedidoTooltip(mail.subject) || senderName
  const subject = truncatePedidoText(subjectFull)
  const tooltip =
    cleanPedidoTooltip(`${senderName}${typeLabel ? ` (${typeLabel})` : ''}: ${subjectFull}`) ?? senderName
  return `<div class="thread-line pedido-mail-line"${keyAttr}><span class="k" title="${esc(blockTitle)}">${esc(blockLabel)}</span><div class="pedido-mail"><div class="pedido-mail-sender"><span class="pedido-mail-avatar-slot">${agentMailAvatarHtml(mail)}</span><span class="pedido-mail-name" title="${esc(senderName)}">${esc(senderName)}</span>${typeChip}</div><span class="pedido-mail-subject" title="${esc(tooltip)}">${esc(subject)}</span></div></div>`
}

interface WorkerWorkspaceTarget {
  workspaceId: string
  branch: string
  identityKey?: string
  hostId?: string
}

/** Workspace abrível do subcard: exige execução ativa e worktree válida (nunca encerrado/removido). */
function workerWorkspaceTarget(worker: WorkerExecution): WorkerWorkspaceTarget | undefined {
  const workspaceId = (worker.workspaceId ?? '').trim()
  if (!workspaceId) return undefined
  if (worker.state === 'succeeded' || worker.state === 'failed') return undefined
  if (worker.worktreeExists === false) return undefined
  return {
    workspaceId,
    branch: worker.worktreeBranch ?? '',
    ...(worker.worktreeIdentityKey ? { identityKey: worker.worktreeIdentityKey } : {}),
    ...(worker.hostId ? { hostId: worker.hostId } : {})
  }
}

function workerWorkspaceDataAttrs(worker: WorkerExecution, target: WorkerWorkspaceTarget): string {
  return [
    `data-open-workspace="${esc(target.workspaceId)}"`,
    `data-workspace-branch="${esc(target.branch)}"`,
    ...(target.identityKey ? [`data-workspace-identity="${esc(target.identityKey)}"`] : []),
    ...(target.hostId ? [`data-workspace-host="${esc(target.hostId)}"`] : []),
    `data-open-dispatch="${esc(worker.dispatchId)}"`,
    'data-open-exec-state="active"'
  ].join(' ')
}

function hasWorkerToolLog(worker: WorkerExecution): boolean {
  if (worker.kind !== 'worker') return false
  return worker.state === 'working' || worker.state === 'waiting'
}

function workerToolLogKey(worker: WorkerExecution): string {
  const dispatchId = typeof worker.dispatchId === 'string' ? worker.dispatchId.trim() : ''
  if (dispatchId) return dispatchId
  const legacyId = (worker as unknown as { id?: unknown }).id
  return typeof legacyId === 'string' ? legacyId.trim() : ''
}

function toolLogStatusLabel(status: WorkerToolLogStatus): string {
  if (status === 'live') return 'vivo'
  if (status === 'error') return 'erro'
  return 'ok'
}

function toolLogEntryTimeText(entry: WorkerToolLogEntry): string {
  const time = (entry.timeBrt ?? '').trim()
  if (!time) return ''
  return /brt/i.test(time) ? time : `${time} BRT`
}

function toolLogEntryHtml(entry: WorkerToolLogEntry, workerKey: string, index: number): string {
  const targetRaw = entry.target ?? ''
  const targetShort = shortTarget(targetRaw, 42)
  const statusLabel = toolLogStatusLabel(entry.status)
  return `<div class="tool-log-entry" data-dom-key="tool-log-entry:${esc(workerKey)}:${index}" data-tool-log-status="${esc(entry.status)}">
      <span class="tool-log-time">${esc(toolLogEntryTimeText(entry))}</span>
      <span class="tool-log-tool" title="${esc(entry.tool)}">${esc(entry.tool)}</span>
      <span class="tool-log-target" title="${esc(targetRaw)}">${esc(targetShort || '—')}</span>
      <span class="tool-log-status is-${esc(entry.status)}">${esc(statusLabel)}</span>
    </div>`
}

function workerToolLogToggleHtml(worker: WorkerExecution): string {
  if (!hasWorkerToolLog(worker)) return ''
  const key = workerToolLogKey(worker)
  if (!key) return ''
  const expanded = expandedToolLogs.has(key)
  const arrow = expanded ? '▾' : '▸'
  const title = expanded
    ? 'Recolher mini-log das últimas tools'
    : 'Expandir mini-log das últimas 5 tools'
  return `<div class="thread-tool-log-line" data-dom-key="thread-tool-log-line:${esc(key)}"><button type="button" class="thread-tool-log-toggle" data-toggle-tool-log="${esc(key)}" aria-expanded="${expanded ? 'true' : 'false'}" title="${esc(title)}">${arrow} Tools</button></div>`
}

function workerToolLogPanelHtml(worker: WorkerExecution): string {
  if (!hasWorkerToolLog(worker)) return ''
  const key = workerToolLogKey(worker)
  if (!key || !expandedToolLogs.has(key)) return ''
  const toolLog = worker.toolLog
  const entries = Array.isArray(toolLog?.entries) ? toolLog.entries.slice(0, 5) : []
  let body: string
  if (!toolLog || toolLog.telemetryAvailable === false) {
    const liveEntries = entries.filter((entry) => entry.status === 'live')
    const liveHtml = liveEntries.length
      ? `<div class="tool-log-entries">${liveEntries.map((entry, index) => toolLogEntryHtml(entry, key, index)).join('')}</div>`
      : ''
    body = `<div class="tool-log-warn" data-dom-key="tool-log-warn:${esc(key)}">Sem telemetria local de histórico de tools</div>${liveHtml}`
  } else if (entries.length === 0) {
    body = `<div class="tool-log-empty" data-dom-key="tool-log-empty:${esc(key)}">Nenhuma tool registrada neste despacho ainda</div>`
  } else {
    body = `<div class="tool-log-entries">${entries.map((entry, index) => toolLogEntryHtml(entry, key, index)).join('')}</div>`
  }
  return `<div class="thread-tool-log" data-dom-key="thread-tool-log:${esc(key)}" data-tool-log-worker="${esc(key)}">${body}</div>`
}

interface WorkerNoteBlock {
  text: string
  full: string
}

interface WorkerNoteBlocks {
  message?: WorkerNoteBlock
  progress?: WorkerNoteBlock
}

/** Normaliza texto de nota para comparar sem ruído de espaços/reticências/caixa. */
function normalizeWorkerNoteText(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:\s*(?:\.{3,}|…))+$/u, '')
    .trim()
    .toLowerCase()
}

/** Elimina `Progresso` redundante e mantém a versão mais completa em `Última mensagem`. */
function resolveWorkerNoteBlocks(worker: WorkerExecution): WorkerNoteBlocks {
  const messageText = (worker.lastMessage ?? '').trim()
  const messageFull = (worker.fullLastMessage || messageText).trim()
  const progressText = (worker.progressHint ?? '').trim()
  const progressFull = (worker.fullProgressHint || progressText).trim()
  const taskShort = (worker.title ?? '').trim()
  const taskFull = (worker.fullTitle ?? (worker.title ?? '')).trim()
  const progressShown =
    Boolean(progressText) &&
    progressText !== taskShort &&
    (!taskFull || progressFull !== taskFull)
  const message = messageText ? { text: messageText, full: messageFull || messageText } : undefined
  if (!progressShown) return message ? { message } : {}
  const progress = { text: progressText, full: progressFull || progressText }
  if (!message) return { progress }
  const messageNorm = normalizeWorkerNoteText(message.full)
  const progressNorm = normalizeWorkerNoteText(progress.full)
  if (!progressNorm) return { message }
  if (!messageNorm) return { progress }
  if (progressNorm === messageNorm || messageNorm.includes(progressNorm)) return { message }
  if (progressNorm.includes(messageNorm)) return { message: progress }
  return { message, progress }
}

function sessionChatIdOf(worker: WorkerExecution, bot: BotNode): string {
  const direct = (worker.chatId ?? '').trim()
  if (direct) return direct
  const dispatchId = (worker.dispatchId ?? '').trim()
  const prefix = `session:${bot.id}:`
  if (!dispatchId.toLowerCase().startsWith(prefix.toLowerCase())) return ''
  const suffix = dispatchId.slice(prefix.length).trim()
  return suffix && suffix.toLowerCase() !== 'home' ? suffix : ''
}

function workerChatOpenTarget(
  worker: WorkerExecution,
  bot: BotNode
): { chatId: string; attrs: string } | undefined {
  const chatId = sessionChatIdOf(worker, bot)
  if (!chatId) return undefined
  const hostId = (worker.hostId ?? bot.hostId ?? '').trim()
  const attrs = [
    `data-open-bot="${esc(bot.id)}"`,
    `data-bot-name="${esc(bot.name)}"`,
    `data-bot-folder="${esc(bot.folder)}"`,
    `data-chat-id="${esc(chatId)}"`,
    hostId ? `data-host-id="${esc(hostId)}"` : ''
  ]
    .filter(Boolean)
    .join(' ')
  return { chatId, attrs }
}

function copyableWorkerDispatchId(dispatchId: string | undefined): string {
  const id = (dispatchId ?? '').trim()
  return /^ctx_/i.test(id) ? id : ''
}

function taskChecklistRenderOptions(
  scope: TaskChecklistScope,
  key: string,
  defaultExpanded: boolean,
  compact: boolean,
  str: PanelStrings
): TaskChecklistRenderOptions {
  return {
    key,
    context: scope,
    expanded: resolveTaskChecklistExpanded(
      key,
      defaultExpanded,
      expandedTaskChecklists,
      collapsedTaskChecklists
    ),
    compact,
    progressBar: scope === 'drawer',
    label: str.tasksTitle,
    expandLabel: str.tasksExpand,
    collapseLabel: str.tasksCollapse,
    summaryOnlyLabel: str.tasksSummaryOnlyHint,
    moreStepsLabel: str.tasksMoreSteps
  }
}

function taskChecklistSlotHtml(
  scope: TaskChecklistScope,
  owner: string,
  key: string,
  checklist: SessionTaskChecklist | null | undefined,
  defaultExpanded: boolean,
  compact: boolean,
  str: PanelStrings,
  surface?: 'recent'
): string {
  const card = renderTaskChecklistHtml(
    checklist,
    taskChecklistRenderOptions(scope, key, defaultExpanded, compact, str)
  )
  const surfaceAttr = surface === 'recent' ? ' data-task-checklist-surface="recent"' : ''
  return `<div class="task-checklist-slot" data-task-checklist-slot="${esc(key)}"${surfaceAttr} data-task-checklist-scope="${esc(scope)}" data-task-checklist-owner="${esc(owner)}" data-task-checklist-default="${defaultExpanded ? 'expanded' : 'collapsed'}" data-task-checklist-compact="${compact ? '1' : '0'}">${card}</div>`
}

function workerChecklistOwnerId(worker: WorkerExecution): string {
  const compat = worker as WorkerExecution & { sessionId?: unknown; id?: unknown }
  const sessionId = typeof compat.sessionId === 'string' ? compat.sessionId.trim() : ''
  const id = typeof compat.id === 'string' ? compat.id.trim() : ''
  return sessionId || id || worker.dispatchId
}

function workerTaskChecklistSlotHtml(worker: WorkerExecution, str: PanelStrings): string {
  const owner = workerChecklistOwnerId(worker)
  const key = taskChecklistKey('worker', owner)
  return taskChecklistSlotHtml('worker', owner, key, worker.tasks, false, true, str)
}

function botHomeTaskChecklistSlotHtml(bot: BotNode, str: PanelStrings): string {
  const owner = bot.id
  const key = taskChecklistKey('bot-home', owner)
  const checklist =
    !botHomeIsClean(bot) && hasTaskChecklist(bot.homeTasks) ? bot.homeTasks : undefined
  return taskChecklistSlotHtml('bot-home', owner, key, checklist, false, true, str)
}

function botChatTaskChecklistSlotHtml(bot: BotNode, str: PanelStrings): string {
  const owner = bot.id
  const chat = bot.recentNonHomeChat
  const chatId = (chat?.chatId || chat?.sessionId || '').trim()
  const key = taskChecklistKey('bot-chat', chat?.chatId || bot.id)
  const listed = chat ? recentChatListedInSubcards(bot, chatId) : false
  const checklist =
    chat && chatId && !listed && hasTaskChecklist(chat.tasks) ? chat.tasks : undefined
  return taskChecklistSlotHtml('bot-chat', owner, key, checklist, false, true, str)
}

function itemTaskChecklist(
  item: TaskFlowItem,
  bot: BotNode | undefined
): SessionTaskChecklist | undefined {
  if (hasTaskChecklist(item.tasks)) return item.tasks
  const candidates: SessionTaskChecklist[] = []
  const linked = new Set((item.linkedDispatches ?? []).filter(Boolean))
  for (const worker of bot?.activeWorkers ?? []) {
    const workerChatId = (worker.chatId ?? '').trim()
    const linkedToItem =
      linked.has(worker.dispatchId) ||
      (worker.kind === 'session' && Boolean(item.chatId) && workerChatId === item.chatId)
    if (linkedToItem && hasTaskChecklist(worker.tasks)) candidates.push(worker.tasks)
  }
  const chat = bot?.recentNonHomeChat
  if (
    chat &&
    item.chatId &&
    (chat.chatId === item.chatId || chat.sessionId === item.chatId) &&
    hasTaskChecklist(chat.tasks)
  ) {
    candidates.push(chat.tasks)
  }
  let best: SessionTaskChecklist | undefined
  let bestMs = -Infinity
  for (const candidate of candidates) {
    const ms =
      typeof candidate.updatedAtMs === 'number' && Number.isFinite(candidate.updatedAtMs)
        ? candidate.updatedAtMs
        : -Infinity
    if (!best || ms > bestMs) {
      best = candidate
      bestMs = ms
    }
  }
  return best
}

function drawerTaskChecklistSlotHtml(
  item: TaskFlowItem,
  bot: BotNode | undefined,
  str: PanelStrings
): string {
  const owner = currentDrawerItemKey() || String(item.number)
  const key = taskChecklistKey('drawer', owner)
  return taskChecklistSlotHtml('drawer', owner, key, itemTaskChecklist(item, bot), true, false, str)
}

function taskChecklistKeyForScope(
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

function findTaskChecklistForSlot(
  snap: TelemetrySnapshot,
  scope: TaskChecklistScope,
  owner: string,
  embeddedInRecent = false
): SessionTaskChecklist | undefined {
  if (scope === 'drawer') {
    if (!snapshot || currentDrawerItemKey() !== owner) return undefined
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

function updateTaskChecklistDom(snap: TelemetrySnapshot): void {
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
    const html = renderTaskChecklistHtml(
      checklist,
      taskChecklistRenderOptions(scope, key, defaultExpanded, compact, str)
    )
    patchSlotHtml(slot, html, translate)
  }
  for (const slot of root.querySelectorAll<HTMLElement>('[data-task-checklist-slot]')) {
    updateSlot(slot)
  }
  if (!drawer.hidden) {
    for (const slot of drawer.querySelectorAll<HTMLElement>('[data-task-checklist-slot]')) {
      updateSlot(slot)
    }
  }
}

function handleTaskChecklistToggle(toggle: HTMLElement, event: Event): void {
  event.preventDefault?.()
  event.stopPropagation?.()
  const card = toggle.closest<HTMLElement>('.task-checklist-card')
  const key =
    toggle.dataset.taskChecklistToggle ?? card?.dataset.taskChecklistKey ?? ''
  if (!key) return
  const slot = toggle.closest<HTMLElement>('[data-task-checklist-slot]')
  const current = toggle.getAttribute('aria-expanded') === 'true'
  const defaultExpanded = slot?.dataset.taskChecklistDefault
    ? slot.dataset.taskChecklistDefault === 'expanded'
    : current
  const next = toggleTaskChecklistKey(
    key,
    defaultExpanded,
    expandedTaskChecklists,
    collapsedTaskChecklists
  )
  if (card) card.classList.toggle('is-collapsed', !next)
  toggle.setAttribute('aria-expanded', next ? 'true' : 'false')
  const str = panelStrings()
  const label = next ? str.tasksCollapse : str.tasksExpand
  toggle.setAttribute('aria-label', label)
  toggle.setAttribute('title', label)
}

function workerThread(
  worker: WorkerExecution,
  now: number,
  parentBot: BotNode,
  linkedToDisplayedChat = false
): string {
  const activeLocale = activePanelLocale(snapshot)
  const str = getPanelStrings(activeLocale)
  const thresholds = resolveThresholds(snapshot?.thresholds)
  const staleThresholdMs = thresholds.staleOutputSeconds * 1000
  const workspaceTarget = workerWorkspaceTarget(worker)
  const workspaceAttrs = workspaceTarget
    ? workerWorkspaceDataAttrs(worker, workspaceTarget)
    : ''
  const workspaceOpenTitle = 'Abrir workspace do worker'
  const iconTitle = worker.modelLabel || engineLabel(worker.agent)
  const icon = worker.agentIconSrc
    ? `<img class="worker-icon" src="${esc(assetUrl(worker.agentIconSrc))}" alt="${esc(worker.modelLabel)}" title="${esc(iconTitle)}" loading="lazy" draggable="false" />`
    : `<span class="worker-icon worker-icon-fallback" title="${esc(iconTitle)}" aria-hidden="true">⚙</span>`
  const isSession = worker.kind === 'session'
  const isOwnHomeThread = isOwnHomeSession(worker, parentBot)
  const attentionKind = workerAttentionKind(worker)
  const activeChatSession =
    isSession && !isOwnHomeThread && isRunningExecution(worker) && attentionKind === 'ok'
  const activeWorkerThread =
    !isSession && isRunningExecution(worker) && attentionKind === 'ok'
  const activeThread = activeChatSession || activeWorkerThread
  const originBots = snapshot?.bots ?? []
  const sessionTitleRaw = worker.title ?? worker.fullTitle ?? 'Sessão viva'
  const sessionFullTitleRaw = worker.fullTitle ?? worker.title ?? 'Sessão viva'
  const chatOrigin = isSession
    ? resolveChatOrigin(
        { ...(worker as unknown as ChatOriginSource), title: sessionTitleRaw },
        originBots,
        activeLocale
      )
    : undefined
  const chatOriginFull =
    isSession && sessionFullTitleRaw !== sessionTitleRaw
      ? resolveChatOrigin(
          { ...(worker as unknown as ChatOriginSource), title: sessionFullTitleRaw },
          originBots,
          activeLocale
        )
      : chatOrigin
  const sessionSubject = chatOrigin?.subject ?? sessionTitleRaw
  const sessionSubjectFull = chatOriginFull?.subject ?? sessionFullTitleRaw
  const rawBranch = (worker.worktreeBranch ?? '').trim()
  const branch = cleanBranchRef(rawBranch)
  const wsLabelDisplay = cleanBranchRef(worker.workspaceLabel)
  const workerFallbackTitle = workerReadableTitle(worker)
  const workerTitleFullRaw = (worker.fullTitle ?? worker.title ?? '').trim() || workerFallbackTitle
  const title = isSession ? '' : esc(workerFallbackTitle)
  const titleText = isSession
    ? `<span class="thread-title-text">${esc(sessionSubject)}</span>`
    : `<span class="thread-title-text">${title}</span>`
  const titleFull = isSession
    ? sessionSubjectFull
    : workerTitleFullRaw === worker.dispatchId
      ? worker.dispatchId
      : `${workerTitleFullRaw} · ${worker.dispatchId}`
  const expanded = isThreadExpanded(worker)
  const arrow = expanded ? '▾' : '▸'
  const ordinals = currentWorkerOrdinalIndex()
  const linkedItem = resolveLinkedItemForWorker(worker, snapshot)
  const linkedItemKey = linkedItem ? itemOpenKey(linkedItem, snapshot) : ''
  const friendlyLabel = friendlyWorkerLabel(worker, ordinals, { linkedItem: Boolean(linkedItem) })
  const copyableDispatchId = isSession ? '' : copyableWorkerDispatchId(worker.dispatchId)
  const technicalCopyTitle = copyableDispatchId ? technicalIdCopyTitle(copyableDispatchId) : ''
  const chatOpenTarget = isSession ? workerChatOpenTarget(worker, parentBot) : undefined
  const startedAt = worker.stateStartedAtMs ?? worker.startedAtMs
  const elapsed = elapsedCompact(startedAt, now)
  const totalDuration = workerTotalDurationText(worker)
  const activeStateLabel = activeChatSession
    ? str.botCardChatStatus('')
    : activeWorkerThread
      ? str.botCardWorkerStatus('')
      : ''
  const activeStateVerb = activeStateLabel.replace(/^●\s*/, '')
  const stateTitle = activeThread
    ? `${activeStateVerb}${elapsed ? ` · ${elapsed}` : ''}${totalDuration ? ` · ${totalDuration}` : ''}`
    : `${threadStatusTitle(worker)}${elapsed ? ` · ${elapsed}` : ''}${totalDuration ? ` · ${totalDuration}` : ''}`
  const stateStartTitle = startedAt ? `Início: ${formatBrasiliaDateTime(startedAt)}` : ''
  const hasTool = Boolean(worker.toolName || worker.toolInput)
  const headToolHtml =
    !isSession && hasTool
      ? `<span class="thread-head-tool">${toolPillHtml(worker.toolName, worker.toolInput, worker.fullToolText)}</span>`
      : ''
  const headToolLineHtml = headToolHtml
    ? `<div class="thread-tool-line">${headToolHtml}</div>`
    : ''
  const toolLogToggleHtml = isSession ? '' : workerToolLogToggleHtml(worker)
  const toolLogPanelHtml = isSession ? '' : workerToolLogPanelHtml(worker)
  const toolLine =
    isSession && hasTool
      ? `<div class="thread-line" data-dom-key="thread-tool:${esc(worker.dispatchId)}"><span class="k">Ferramenta</span>${toolPillHtml(worker.toolName, worker.toolInput, worker.fullToolText)}</div>`
      : ''
  const stateTimeHtml = elapsed
    ? `<span data-relative-at="${startedAt}" data-relative-kind="elapsed"${stateStartTitle ? ` title="${esc(stateStartTitle)}"` : ''}>${esc(elapsed)}</span>`
    : ''
  const stateBody = activeThread
    ? `${esc(activeStateLabel)}${stateTimeHtml ? ` · ${stateTimeHtml}` : ''}`
    : isSession
      ? `● ${esc(threadStatusLabel(worker))}${elapsed ? ` · <span data-relative-at="${startedAt}" data-relative-kind="elapsed"${stateStartTitle ? ` title="${esc(stateStartTitle)}"` : ''}>${esc(elapsed)}</span>` : ''}`
      : elapsed
        ? `● <span class="thread-state-verb">${esc(threadStatusLabel(worker))} · </span>${stateTimeHtml}`
        : `● ${esc(threadStatusLabel(worker))}`
  const messageFull = worker.fullLastMessage ?? worker.lastMessage ?? ''
  const noteBlocks = resolveWorkerNoteBlocks(worker)
  const messageLine = noteBlocks.message
    ? `<div class="thread-line" data-dom-key="thread-message:${esc(worker.dispatchId)}"><span class="k">Última mensagem</span><span title="${esc(noteBlocks.message.full)}">${esc(noteBlocks.message.text)}</span></div>`
    : ''
  const activelyExecuting =
    worker.state === 'working' && !worker.permissionBlocked && attentionKind === 'ok'
  const attentionSummary = workerAttentionSummary(worker)
  const alertTitle = attentionSummary || messageFull
  const attentionAlert =
    attentionKind === 'permission'
      ? `<div class="thread-alert" data-dom-key="thread-attention:${esc(worker.dispatchId)}" title="${esc(alertTitle || 'Esperando permissão no Terminal')}">🔐 Esperando permissão no Terminal${worker.interrupted ? ' · interrompido' : ''}</div>`
      : attentionKind === 'credit'
        ? `<div class="thread-alert" data-dom-key="thread-attention:${esc(worker.dispatchId)}" title="${esc(alertTitle || 'Sem crédito')}">💳 Sem crédito${attentionSummary ? ` · ${esc(attentionSummary)}` : ''}</div>`
        : attentionKind === 'error'
          ? `<div class="thread-alert" data-dom-key="thread-attention:${esc(worker.dispatchId)}" title="${esc(alertTitle || 'Erro')}">⚠ Erro${attentionSummary ? ` · ${esc(attentionSummary)}` : ''}</div>`
          : ''
  const branchRedundant = isRedundantWorkspaceBranch(wsLabelDisplay, branch)
  const wsTitle = [
    wsLabelDisplay ? `Worktree: ${wsLabelDisplay}` : '',
    rawBranch ? `Branch: ${rawBranch}` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const showHost = workerHostDiffers(worker, parentBot)
  const reviewStatus = linkedItem ? reviewStatusForItem(linkedItem, worker) : null
  const itemBadgeTitle = linkedItem
    ? `Item #${linkedItem.number} · ${taskStatusLabel(linkedItem.status)}${linkedItem.title ? ` · ${linkedItem.title}` : ''}`
    : ''
  const titleAvatar = isSession && chatOrigin ? chatOriginAvatarHtml(chatOrigin) : ''
  const titleInner = `${titleAvatar}${titleText}<span class="thread-open-arrow" aria-hidden="true">↗</span>`
  const chatOpenTitle = chatOpenTarget
    ? `${chatOrigin?.sentByLabel ? `${chatOrigin.sentByLabel} · ` : ''}Abrir chat de ${parentBot.name}: ${titleFull}`
    : ''
  const chatTitleStaticTitle = chatOrigin?.sentByLabel
    ? `${chatOrigin.sentByLabel} · ${worker.parentBotName} · ${titleFull}`
    : `${worker.parentBotName} · ${titleFull}`
  const titleHtml = isSession
    ? chatOpenTarget
      ? `<button type="button" class="thread-title thread-title-link thread-chat-title" ${chatOpenTarget.attrs} title="${esc(chatOpenTitle)}" aria-label="${esc(chatOpenTitle)}">${titleInner}</button>`
      : `<span class="thread-title thread-title-static" title="${esc(chatTitleStaticTitle)}">${titleAvatar}${titleText}</span>`
    : workspaceTarget
      ? `<button type="button" class="thread-title thread-title-link" ${workspaceAttrs} title="${esc(`${workspaceOpenTitle}: ${titleFull}`)}" aria-label="${esc(`${workspaceOpenTitle}: ${titleFull}`)}">${titleInner}</button>`
      : `<span class="thread-title" title="${esc(`${worker.parentBotName} · ${titleFull}`)}">${title}</span>`
  const itemButtonHtml = linkedItem
    ? `<button type="button" class="mini-btn thread-item-link" data-open-item="${esc(linkedItemKey)}" title="${esc(`${itemBadgeTitle} · Abrir drawer do item`)}" aria-label="${esc(`Abrir Item #${linkedItem.number} no drawer`)}">Item #${esc(linkedItem.number)}</button>`
    : ''
  const workerIdentityHtml = isSession
    ? `<span class="thread-worker-name" title="${esc(linkedItem ? 'Chat de handoff vinculado ao item' : 'Chat')}">💬 ${esc(friendlyLabel)}</span>`
    : activeWorkerThread
      ? `<span class="thread-worker-name bot-worker-sub-tag" title="${esc(friendlyLabel)}">${esc(friendlyWorkerTag(worker, ordinals, str.botCardWorkerTag))}</span>`
      : `<span class="thread-worker-name">⚙ ${esc(friendlyLabel)}</span>`
  const copyButtonHtml = copyableDispatchId
    ? `<button type="button" class="thread-copy-id" data-copy-dispatch-id="${esc(copyableDispatchId)}" title="${esc(technicalCopyTitle)}" aria-label="${esc(technicalCopyTitle)}">⧉</button>`
    : ''
  const worktreeInline = wsLabelDisplay || branch
    ? `<span class="thread-legend-sep" aria-hidden="true">·</span><span class="thread-ws" title="${esc(wsTitle || worker.workspaceId || wsLabelDisplay)}">🌿 <span class="thread-ws-name">${esc(wsLabelDisplay || branch || '—')}</span>${branch && !branchRedundant ? ` <code title="${esc(rawBranch)}">${esc(branch)}</code>` : ''}</span>`
    : ''
  const legendHtml = `<div class="thread-legend" data-dom-key="thread-legend:${esc(worker.dispatchId)}">${workerIdentityHtml}${copyButtonHtml}${worktreeInline}</div>`
  const reviewStatusHtml =
    reviewStatus && !activelyExecuting
      ? `<span class="pill thread-review-status ${reviewStatus.tone}" title="${esc(reviewStatus.title)}">${esc(reviewStatus.label)}</span>`
      : ''
  const headBadgesHtml = reviewStatusHtml
    ? `<div class="thread-head-badges" data-dom-key="thread-badges:${esc(worker.dispatchId)}">${reviewStatusHtml}</div>`
    : ''
  const promptFull = (worker.fullPrompt ?? worker.prompt ?? '').trim()
  const showPedido = Boolean(isSession && worker.state === 'working' && promptFull)
  const pedidoMail = showPedido ? parseAgentMail(promptFull) : null
  const pedidoTitle = showPedido && !pedidoMail ? cleanPedidoTooltip(promptFull) : undefined
  const rawPedido = showPedido
    ? (cleanPedidoText(worker.prompt) ?? cleanPedidoText(promptFull))
    : undefined
  const pedidoVisible = rawPedido ? truncatePedidoText(rawPedido) : undefined
  const pedidoLine = showPedido
    ? pedidoMail
      ? agentMailPedidoHtml(pedidoMail, `thread-pedido:${worker.dispatchId}`)
      : pedidoVisible && pedidoTitle
        ? `<div class="thread-line" data-dom-key="thread-pedido:${esc(worker.dispatchId)}"><span class="k">Pedido</span><span class="pedido-text" title="${esc(pedidoTitle)}">${esc(pedidoVisible)}</span></div>`
        : ''
    : ''
  const progressLine = noteBlocks.progress
    ? `<div class="thread-line" data-dom-key="thread-progress:${esc(worker.dispatchId)}"><span class="k">Progresso</span><span title="${esc(noteBlocks.progress.full)}">${esc(noteBlocks.progress.text)}</span></div>`
    : ''
  const telemetryHtml = expanded ? workerTelemetryHtml(worker, friendlyLabel) : ''
  const body = expanded
    ? `<div class="thread-body" data-dom-key="thread-body:${esc(worker.dispatchId)}">
        ${telemetryHtml}
        ${attentionAlert}
        ${pedidoLine}
        ${toolLine}
        ${messageLine}
        ${progressLine}
        ${childrenHtml(worker)}
      </div>`
    : ''
  const peekState = worker.workspaceId ? openTerminalPeeks.get(worker.workspaceId) : undefined
  const peekButton = shouldOfferTerminalPeek(worker, now, staleThresholdMs)
    ? `<div class="thread-peek-trigger"><button type="button" class="mini-btn thread-peek-btn" data-peek-terminal="${esc(worker.workspaceId)}" data-peek-host="${esc(worker.hostId ?? '')}" title="${esc(getPanelStrings(activeLocale).terminalPeekTitle)}">Terminal</button></div>`
    : ''
  const peekHtml = peekState
    ? `<div class="thread-peek-slot">${renderTerminalPeekHtml(peekState, activeLocale)}</div>`
    : ''
  const threadStateClass = threadStatusClass(worker, isOwnHomeThread)
  const activeThreadClass = activeChatSession
    ? ' is-chat-active'
    : activeWorkerThread
      ? ` is-worker-active${linkedToDisplayedChat ? ' is-worker-linked' : ''}`
      : ''
  const threadClass = `${threadStateClass}${attentionKind !== 'ok' ? ' permission' : ''}${isSession ? ' session' : ''}${activeThreadClass}`
  return `
    <div class="thread ${threadClass}" data-dom-key="thread:${esc(worker.dispatchId)}" data-thread-key="${esc(worker.dispatchId)}">
      <div class="thread-head">
        <button class="thread-toggle" data-toggle-thread="${esc(worker.dispatchId)}" aria-expanded="${expanded ? 'true' : 'false'}" title="${expanded ? 'Recolher' : 'Expandir'} thread">${arrow}</button>
        ${icon}
        <div class="thread-head-main">
          ${headBadgesHtml}
          <div class="thread-title-row">
            ${titleHtml}
            ${itemButtonHtml}
          </div>
          ${legendHtml}
          ${
            isSession
              ? `<div class="thread-subline thread-subline-session">${workerModelHtml(worker)}</div>`
              : `<div class="thread-subline">${workerModelHtml(worker)}</div>${headToolLineHtml}${toolLogToggleHtml}`
          }
        </div>
        <div class="thread-head-meta">
          ${showHost ? hostPill(worker.host, worker.hostDetail, workerHostKind(worker)) : ''}
          <span class="pill thread-state ${threadStateClass}" title="${esc(stateTitle)}">${stateBody}</span>
          ${staleHint(worker, now)}
        </div>
      </div>
      ${workerTaskChecklistSlotHtml(worker, str)}
      ${peekButton}
      ${toolLogPanelHtml}
      ${body}
    </div>
    ${peekHtml}`
}

/** Resumo compacto de itens/espera para o subtítulo do card do bot. */
function botCountSummary(bot: BotNode): string {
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

function botSubtitle(bot: BotNode): string {
  const counts = botCountSummary(bot)
  return counts ? `${bot.roleLabel} · ${counts}` : bot.roleLabel
}

function botSubtitleTitle(bot: BotNode): string {
  const role = (bot.fullRoleLabel ?? bot.roleLabel ?? '').trim() || bot.roleLabel
  const counts = botCountSummary(bot)
  return counts ? `${role} · ${counts}` : role
}

/** Estado visual unificado: bolinha, borda, rótulo e recolhimento do gráfico. */
function botVisualStateFor(bot: BotNode, attentionKinds: Set<WorkerAttentionKind>, now: number) {
  return resolveBotVisualState(bot, {
    items: snapshot?.items ?? [],
    attentionKinds,
    lastActivityAtMs: botLastActivityMs(bot),
    now
  })
}

function botStatusDotHtml(
  visual: ReturnType<typeof botVisualStateFor>,
  hiddenFromA11y = true,
  activityTone: BotCardPriorityTone = 'idle'
): string {
  return `<span class="bot-status-dot ${visual.dotClass} bot-activity-${activityTone}" data-activity-tone="${activityTone}" title="Estado: ${esc(visual.stateLabel)}"${hiddenFromA11y ? ' aria-hidden="true"' : ''}></span>`
}

/** Delegação externa sozinha (Home inativa, sem chat/worker local) não pinta o avatar. */
function effectiveCardVisual(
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

/** Sessão Home do próprio bot: já aparece no topo do card e nunca vira subcard duplicado. */
function isOwnHomeSession(worker: WorkerExecution, bot: BotNode): boolean {
  if (!isHomeSession(worker)) return false
  if (worker.homeChat === true) return true
  if (worker.dispatchId === `session:${bot.id}:home`) return true
  if (bot.chatUsageId && worker.chatId && worker.chatId === bot.chatUsageId) return true
  const title = (worker.title ?? '').trim()
  return title === 'Home' || title === `${bot.name} · Home`
}

function botHomeSession(bot: BotNode): WorkerExecution | undefined {
  return bot.activeWorkers.find((worker) => isOwnHomeSession(worker, bot))
}

/** Subcards renderizados abaixo do card: workers primeiro, chats/handoffs paralelos depois, nunca a Home. */
function botParallelSubcards(bot: BotNode): WorkerExecution[] {
  const subcards = bot.activeWorkers.filter((worker) => !isOwnHomeSession(worker, bot))
  const workers = subcards.filter((worker) => !isHomeSession(worker))
  const chats = subcards.filter((worker) => isHomeSession(worker))
  return [...workers, ...chats]
}

function workerDispatchKey(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .replace(/^(?:orca_session_id:)+/i, '')
    .trim()
    .toLowerCase()
}

function botScopePill(subcards: readonly WorkerExecution[]): string {
  let workers = 0
  let chats = 0
  for (const worker of subcards) {
    if (!isRunningExecution(worker)) continue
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
function botHomeLivePill(homeSession: WorkerExecution, now: number): string {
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

/** Linha compacta e discreta do último pedido ativo/recente da Home, abaixo do gráfico. */
function botHomePromptLine(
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

function botHasActiveWorker(bot: BotNode): boolean {
  return bot.activeWorkers.length > 0
}

/** Home limpo: sem rodadas/contexto ativo e sem telemetria ausente que impeça afirmar isso. */
function botHomeIsClean(bot: BotNode): boolean {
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

/** Critério exato de bot ocioso compacto: sem worker ativo e com Home limpo. */
function isIdleCleanBot(bot: BotNode): boolean {
  if (botHasActiveWorker(bot)) return false
  if (isBotWorking(bot)) return false
  if (bot.recentNonHomeChat) return false
  return botHomeIsClean(bot)
}

/** Modo Foco oculta inativos/ociosos sem atividade recente, mesmo com telemetria histórica. */
function isHiddenByFocusMode(bot: BotNode): boolean {
  if (selectedBotId === bot.id) return false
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

function botCompactAlertsHtml(bot: BotNode, ownerLabel: string): string {
  const pills = [
    bot.needsYouCount > 0
      ? `<span class="pill st-needs" title="Itens que dependem de ${esc(ownerLabel)}">${bot.needsYouCount} needs you</span>`
      : '',
    bot.paused === true
      ? '<span class="pill st-idle" title="Bot pausado no Orca">⏸ Pausado</span>'
      : ''
  ].filter(Boolean)
  return pills.join('')
}

function botHomeOpenDataAttrs(bot: BotNode, session: WorkerExecution | undefined): string {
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

function botHomeNameButton(bot: BotNode, session: WorkerExecution | undefined): string {
  const label = `Abrir Home de ${bot.name}`
  return `<button type="button" class="bot-name pa-name bot-home-name" ${botHomeOpenDataAttrs(bot, session)} title="${esc(label)}" aria-label="${esc(label)}">${esc(bot.name)}</button>`
}

function botCompactCard(
  bot: BotNode,
  hasSelectedBot: boolean,
  allowDrag: boolean,
  ownerLabel = 'você'
): string {
  const isSelected = selectedBotId === bot.id
  const dimmed = hasSelectedBot && !isSelected ? 'dimmed' : ''
  const now = relativeNow()
  const str = panelStrings()
  const locale = activePanelLocale()
  const bots = snapshot?.bots ?? [bot]
  const activity = cardActivityFor(bot, now, locale)
  const recentState = botRecentCollapseStateFor(bot, activity, now, locale, bots)
  const workerLines = botActiveWorkerLinesHtml(
    bot,
    activity,
    !recentState.collapseInactiveChat && recentNonHomeChatHtml(bot, now) !== '',
    locale
  )
  const tone = activity.priorityTone
  const delegation = botActiveDelegationFor(bot, snapshot, now, locale)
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
  const toggleTitle = focusMode && roleTitle ? roleTitle : `Expandir card de ${bot.name}`
  const delegationPill = botDelegationPillSlotHtml(bot, delegation)
  const delegationDropdown = botDelegationDropdownSlotHtml(bot, delegation)
  const chatChecklistSlot = recentState.chatChecklistCollapsed
    ? ''
    : botChatTaskChecklistSlotHtml(bot, str)
  const homeChecklistSlot = recentState.homeChecklistCollapsed
    ? ''
    : botHomeTaskChecklistSlotHtml(bot, str)
  const recentCollapseSlot = botRecentCollapseSlotHtml(bot, activity, now, locale, bots, recentState)
  return `
    <div class="bot-card bot-card-compact pa-row pa-row-compact bot-row-precision bot-state-${cardTone} ${bot.needsYouCount > 0 ? 'needs' : ''} ${isSelected ? 'selected' : ''} ${dimmed} bot-activity-${tone}" data-dom-key="bot:${esc(bot.id)}" data-bot-card="${esc(bot.id)}" data-bot-id="${esc(bot.id)}" data-activity-tone="${tone}" data-idle-compact="1" data-toggle-idle-bot="${esc(bot.id)}">
      <div class="bot-compact-row">
        <span class="bot-avatar-hit bot-activity-${tone}" data-activity-tone="${tone}">
          ${avatarHtml(bot.avatar, bot.accentHex, bot.name, 'sm')}
          ${botStatusDotHtml(visual, false, tone)}
        </span>
        ${nameButton}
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

function botCard(
  bot: BotNode,
  hasSelectedBot: boolean,
  allowDrag: boolean,
  ownerLabel = 'você'
): string {
  const now = relativeNow()
  const str = panelStrings()
  const locale = activePanelLocale()
  const idleClean = isIdleCleanBot(bot)
  if (idleClean && !expandedIdleBots.has(bot.id)) {
    return botCompactCard(bot, hasSelectedBot, allowDrag, ownerLabel)
  }
  const bots = snapshot?.bots ?? [bot]
  const activity = cardActivityFor(bot, now, locale)
  const recentState = botRecentCollapseStateFor(bot, activity, now, locale, bots)
  const subcards = botParallelSubcards(bot)
  const renderedThreadKeys = new Set(
    subcards.map((worker) => workerDispatchKey(worker.dispatchId)).filter(Boolean)
  )
  const linkedWorkerKeys = new Set(
    activity.activeWorkers
      .filter((worker) => worker.linkedToDisplayedChat)
      .map((worker) => workerDispatchKey(worker.dispatchId))
      .filter(Boolean)
  )
  const workerLines = botActiveWorkerLinesHtml(
    bot,
    activity,
    !recentState.collapseInactiveChat && recentNonHomeChatHtml(bot, now) !== '',
    locale,
    renderedThreadKeys
  )
  const isSelected = selectedBotId === bot.id
  const dimmed = hasSelectedBot && !isSelected ? 'dimmed' : ''
  const delegation = botActiveDelegationFor(bot, snapshot, now, locale)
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
    bot.needsYouCount > 0
      ? `<span class="pill st-needs" title="Itens que dependem de ${esc(ownerLabel)}">${bot.needsYouCount} needs you</span>`
      : '',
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
  const threads =
    subcards.length > 0
      ? `<div class="threads">${subcards
          .map((worker) =>
            workerThread(worker, now, bot, linkedWorkerKeys.has(workerDispatchKey(worker.dispatchId)))
          )
          .join('')}</div>`
      : ''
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
      ? botScopePill(subcards)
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
  const chartExpanded = expandedBotCharts.has(bot.id)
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
          telemetryHtml: chartTelemetryHtml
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
  const headerTitle = focusMode ? roleTitle || focusNameTitle || roleText || bot.name : ''
  const descriptionHtml = focusMode
    ? ''
    : `<span class="bot-role bot-desc pa-role" title="${esc(roleTitle)}">${esc(roleText)}</span>`
  const activeAccent = workingNow || isSelected
  const tone = activity.priorityTone
  return `
    <div class="bot-card pa-row bot-row-precision bot-state-${cardTone}${activeAccent ? ' active-accent' : ''} ${bot.needsYouCount > 0 ? 'needs' : ''} ${isSelected ? 'selected' : ''} ${dimmed} ${recency.stale ? 'bot-inactive' : ''}${idleClean ? ' bot-card-idle-expanded' : ''} bot-activity-${tone}" data-dom-key="bot:${esc(bot.id)}" data-bot-card="${esc(bot.id)}" data-bot-id="${esc(bot.id)}" data-activity-tone="${tone}" data-idle-expanded="${idleClean ? '1' : '0'}" data-bot-visual-state="${esc(visual.key)}">
      <div class="bot-head pa-row-main">
        <div class="pa-id">
          <span class="bot-avatar-hit bot-activity-${tone}" data-select-bot="${esc(bot.id)}" title="Clique para filtrar por este bot" data-activity-tone="${tone}">
            ${avatarHtml(bot.avatar, bot.accentHex, bot.name, 'sm')}
            ${botStatusDotHtml(visual, true, tone)}
          </span>
          <div class="bot-head-text pa-name-wrap"${headerTitle ? ` title="${esc(headerTitle)}"` : ''}>
            <div class="bot-name-line pa-name-line">
              ${nameButton}
              ${badges}
              ${isSelected ? '<span class="pill selected-pill" title="Filtro ativo neste bot">filtro ativo</span>' : ''}
              ${itemPill}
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
      ${recentNonHomeChatSlotHtml(bot, now)}
      ${workerLines.linked}
      ${workerLines.unlinked}
      ${chatChecklistSlot}
      ${homeChecklistSlot}
      ${recentCollapseSlot}
    </div>`
}

function botContextColHtml(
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

function botCardHeaderPillsHtml(activity: BotCardActivity): string {
  if (activity.priorityTone === 'idle' || activity.headerPills.length === 0) return ''
  return activity.headerPills
    .map((pill) => {
      const pulse = pill.tone === 'worker' ? ' bot-activity-pill-pulse' : ''
      return `<span class="pill bot-activity-pill bot-activity-pill-${pill.tone}${pulse}" data-bot-activity-pill="${pill.kind}" data-activity-pill-tone="${pill.tone}" title="${esc(pill.text)}">${esc(pill.text)}</span>`
    })
    .join('')
}

function botCardActivityHeadInnerHtml(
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

function botWorkerDescriptionTitle(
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

function botWorkerSubLineHtml(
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
  const workspaceAttrs = workspaceId
    ? [
        `data-open-worker-workspace="${esc(workspaceId)}"`,
        branch ? `data-workspace-branch="${esc(branch)}"` : '',
        identityKey ? `data-workspace-identity="${esc(identityKey)}"` : '',
        hostId ? `data-workspace-host="${esc(hostId)}"` : '',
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

function botWorkerLinesBlockHtml(
  bot: BotNode,
  workers: readonly BotCardActiveWorkerSummary[],
  kind: 'linked' | 'unlinked',
  locale: PanelLocale
): string {
  if (workers.length === 0) return ''
  const lines = workers.map((worker) => botWorkerSubLineHtml(bot, worker, locale)).join('')
  return `<div class="bot-worker-lines bot-worker-lines-${kind}" data-dom-key="bot-worker-lines:${esc(bot.id)}:${kind}" data-bot-worker-lines="${kind}">${lines}</div>`
}

function botActiveWorkerLinesHtml(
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

interface LegendState {
  color: string
  label: string
  quick: Exclude<QuickFilter, 'all'>
  title: string
}

interface LegendChip {
  color: string
  label: string
  title: string
  quick?: Exclude<QuickFilter, 'all'>
  filter?: 'antigravity' | 'opencode'
  host?: 'local' | 'ssh'
  icon?: 'antigravity' | 'opencode'
}

function legend(snap: TelemetrySnapshot): string {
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
    `<button type="button" class="leg-item ${quickFilter === entry.quick ? 'active' : ''}" data-quick="${entry.quick}" title="${esc(`${entry.title} · clique para filtrar`)}"><span class="dot" style="background:${entry.color}"></span>${esc(entry.label)}</button>`
  const chip = (entry: LegendChip): string => {
    const active = entry.filter
      ? engineFilter === entry.filter
      : entry.host
        ? isHostChipActive(entry.host)
        : quickFilter === entry.quick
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

function legendPopoverHtml(snap: TelemetrySnapshot): string {
  return `<div class="legend-popover" id="tac-legend-popover" data-legend-popover="1" role="region" aria-label="Legenda e filtros rápidos">${legend(snap)}</div>`
}

function orderedBotsForDisplay(snap: TelemetrySnapshot): BotNode[] {
  const frozen =
    botOrderMode === 'activity' && botsGridHovered ? frozenBotOrderIds : null
  return resolveDisplayedBots(snap.bots, snap.items, customBotOrder, botOrderMode, frozen)
}

function botHostFilterOptionIcon(option: HostFilterOption): string {
  if (option.value === HOST_FILTER_ALL) return ''
  return option.hostKind === 'local' ? '🖥' : '🌐'
}

function botHostFilterOptionLabel(option: HostFilterOption, str: PanelStrings): string {
  if (option.value === HOST_FILTER_ALL) return str.allLabel
  if (option.hostKind === 'local') return HOST_FILTER_LOCAL_LABEL
  if (option.value === HOST_FILTER_SSH) return HOST_FILTER_FALLBACK_LABEL
  return option.label
}

function botHostFilterOptionTitle(option: HostFilterOption, str: PanelStrings): string {
  if (option.value === HOST_FILTER_ALL) return str.hostFilterAllTitle
  if (option.hostKind === 'local') return str.hostFilterLocalTitle
  if (option.value === HOST_FILTER_SSH) return str.hostFilterSshTitle
  return str.hostFilterEnvTitle(option.label)
}

function hostFilterButtonsHtml(hostOptions: HostFilterOptions, str: PanelStrings): string {
  return hostOptions.options
    .map((option) => {
      const active = hostFilter === option.value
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

function hostFilterGroupHtml(hostOptions: HostFilterOptions, str: PanelStrings): string {
  return `<div class="bots-host-filter" role="group" aria-label="${esc(str.hostFilterGroupLabel)}" data-host-filter-group="1">${hostFilterButtonsHtml(hostOptions, str)}</div>`
}

interface BotsFilterContext {
  visible: BotNode[]
  hostOptions: HostFilterOptions
}

function botsFilterContext(snap: TelemetrySnapshot): BotsFilterContext {
  const orderedBots = orderedBotsForDisplay(snap)
  const scopedBots = filterBotsByState(botsInScope(orderedBots), snap.items, botStateFilter)
  return {
    visible: filterBotsByHost(scopedBots, hostFilter),
    hostOptions: buildHostFilterOptions(orderedBots, scopedBots)
  }
}

function visibleBotsForFilters(snap: TelemetrySnapshot): BotNode[] {
  return botsFilterContext(snap).visible
}

function currentDisplayedBotIds(): string[] {
  const ids: string[] = []
  for (const card of root.querySelectorAll<HTMLElement>('.bots-grid .bot-card[data-bot-card]')) {
    const id = card.dataset.botCard
    if (id) ids.push(id)
  }
  return ids
}

function handleBotsGridEnter(): void {
  if (botsGridHovered) return
  botsGridHovered = true
  if (botOrderMode === 'activity') frozenBotOrderIds = currentDisplayedBotIds()
}

function handleBotsGridLeave(): void {
  if (!botsGridHovered) return
  botsGridHovered = false
  const hadFrozen = frozenBotOrderIds !== null
  frozenBotOrderIds = null
  if (botOrderMode === 'activity' && hadFrozen) render()
}

function bindBotsGridHover(): void {
  const grid = root.querySelector<HTMLElement>('.bots-grid')
  if (!grid) {
    botsGridHovered = false
    frozenBotOrderIds = null
    return
  }
  if (botsGridHovered && typeof grid.matches === 'function' && !grid.matches(':hover')) {
    // O innerHTML de render() destruiu o grid anterior sem disparar mouseleave:
    // solta o congelamento para botsGridHovered não ficar preso em true.
    botsGridHovered = false
    frozenBotOrderIds = null
    render()
    return
  }
  if (!boundHoverGrids.has(grid)) {
    boundHoverGrids.add(grid)
    grid.addEventListener('mouseenter', handleBotsGridEnter)
    grid.addEventListener('pointerenter', handleBotsGridEnter)
    grid.addEventListener('mouseleave', handleBotsGridLeave)
    grid.addEventListener('pointerleave', handleBotsGridLeave)
  }
}

function botsSection(snap: TelemetrySnapshot): string {
  const str = panelStrings(snap)
  const { visible, hostOptions } = botsFilterContext(snap)
  const visibleBotIds = new Set(visible.map((bot) => bot.id))
  const focusHiddenIds = focusMode
    ? new Set(visible.filter((bot) => isHiddenByFocusMode(bot)).map((bot) => bot.id))
    : new Set<string>()
  const displayedBots = visible.filter((bot) => !focusHiddenIds.has(bot.id))
  const hiddenByFocusCount = focusHiddenIds.size
  const openItemsCount = snap.items.filter(
    (item) => item.status !== 'done' && visibleBotIds.has(item.ownerBotId)
  ).length
  const resetOrderVisible = shouldShowResetBotOrder(botOrderMode, snap.bots, customBotOrder)
  const selectedBot = selectedBotId ? snap.bots.find((bot) => bot.id === selectedBotId) : undefined
  const selectedHidden = Boolean(selectedBot && !visible.some((bot) => bot.id === selectedBot.id))
  const hasActiveBotSelection = Boolean(selectedBot)
  const hasActiveFilters =
    engineFilter !== 'all' ||
    quickFilter !== 'all' ||
    botStateFilter !== 'all' ||
    hostFilter !== HOST_FILTER_ALL ||
    selectedBotId !== null

  const orderModeControl = `<div class="bot-order-mode pa-sec-controls" role="group" aria-label="Ordenação dos bots">
      <button type="button" class="bot-order-mode-btn${botOrderMode === 'activity' ? ' active' : ''}" data-bot-order-mode="activity" aria-pressed="${botOrderMode === 'activity' ? 'true' : 'false'}" title="Ordenar por atividade: executando, aguardando você, recém-ativos e ociosos">⚡ Atividade</button>
      <button type="button" class="bot-order-mode-btn${botOrderMode === 'manual' ? ' active' : ''}" data-bot-order-mode="manual" aria-pressed="${botOrderMode === 'manual' ? 'true' : 'false'}" title="Ordenação manual: arraste pelo grip ⋮⋮ para reordenar">⋮⋮ Manual</button>
    </div>`
  const hostFilterControl = hostFilterGroupHtml(hostOptions, str)

  const focusToggle = `<button type="button" class="fbtn focus-toggle${focusMode ? ' active' : ''}" data-toggle-focus-mode="1" data-dom-key="focus-toggle" aria-pressed="${focusMode ? 'true' : 'false'}" title="Modo Foco: oculta bots ociosos/inativos sem atividade recente">Modo Foco</button>`

  const focusHiddenLabel = `${hiddenByFocusCount} ${hiddenByFocusCount === 1 ? 'oculto' : 'ocultos'}`
  const focusHiddenTitle = focusMode
    ? `${focusHiddenLabel} pelo Modo Foco · clique para mostrar`
    : `${focusHiddenLabel} · Modo Foco desligado · clique para ativar`
  const focusHiddenCounter = `<button type="button" class="fbtn subtle focus-hidden pa-hidden-count${focusMode ? '' : ' is-zero'}" data-toggle-focus-mode="1" data-dom-key="focus-hidden-count" title="${esc(focusHiddenTitle)}">${focusHiddenLabel}</button>`

  const resetOrderButton = resetOrderVisible
    ? `<button class="fbtn subtle" data-reset-bot-order="1" title="Voltar para a ordem padrão dos bots">↺ Resetar</button>`
    : ''

  const selectionWarning =
    selectedBot && selectedHidden
      ? `<div class="bots-selection-bar warn" data-dom-key="bots-selection-warning">
          <span>⚠ O bot selecionado (<strong>${esc(selectedBot.name)}</strong>) está oculto pelo filtro “${esc(botFilterLabel(botStateFilter))}”.</span>
          <div class="bots-selection-actions">
            <button class="mini-btn" data-clear-bot="1">Limpar seleção</button>
            ${botStateFilter !== 'all' ? '<button class="mini-btn" data-bot-filter="all">Mostrar todos os bots</button>' : ''}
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
    ${botStateFilter !== 'all' ? '<button class="mini-btn" data-bot-filter="all">Mostrar todos os bots</button>' : ''}
    ${hasActiveFilters ? '<button class="mini-btn" data-filter="all">Limpar filtros</button>' : ''}
  </div>`

  const previousActivities = activeCardActivitiesByBotId
  activeCardActivitiesByBotId = cardActivitiesByBotIdFor(snap)
  let cards = ''
  try {
    cards = displayedBots
      .map((bot) =>
        botCard(bot, hasActiveBotSelection, botOrderMode === 'manual', ownerDisplayName(snap))
      )
      .join('')
  } finally {
    activeCardActivitiesByBotId = previousActivities
  }
  const handoffs = buildHandoffCards(snap, visibleBotIds)
  const handoffsBar = renderHandoffsBarHtml(handoffs, activePanelLocale(snap))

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
      ${handoffsBar}
      <div class="bots-grid bots-grid-mode-${botOrderMode} pa-bot-list" data-dom-key="bots-grid" data-bot-order-current="${botOrderMode}">${cards || (focusMode && hiddenByFocusCount > 0 ? focusEmptyState : emptyState)}</div>
    </div>`
}

function currentViewKey(snap: TelemetrySnapshot): string {
  if (snap !== lastStructuralSnapshot) {
    lastStructuralSnapshot = snap
    lastStructuralSignature = snapshotStructuralSignature(snap)
  }
  return JSON.stringify([
    lastStructuralSignature,
    selectedBotId,
    selectedItem,
    selectedDoneItem?.key ?? null,
    itemsTab,
    pipelineViewMode,
    activityFilter,
    [...backlogState.stalled].sort(),
    [...backlogState.activeOverrides].sort(),
    doneHistoryWindow,
    doneHistoryOutcome,
    doneHistoryItems.map((item) => [
      item.key,
      item.status,
      item.closedAtMs ?? item.updatedAtMs
    ]),
    doneHistoryLoading,
    doneHistoryError,
    doneHistoryTruncated,
    doneHistoryLoadedWindow,
    snap.alertsState?.failureOptIn ?? false,
    snap.alertsState?.staleOptIn ?? false,
    snap.alertsState?.snoozedUntilMs ?? null,
    engineFilter,
    quickFilter,
    botStateFilter,
    hostFilter,
    focusMode,
    [...expandedIdleBots].sort(),
    [...expandedBotCharts].sort(),
    [...expandedThreadCharts].sort(),
    [...expandedBotRecent].sort(),
    [...expandedBotDelegations].sort(),
    [...expandedIdleHomes].sort(),
    kanbanMenuOpenKey,
    beltExpandedEmpty,
    descriptionExpanded,
    sysPopoverOpen,
    sysMeasuring,
    sysMeasureResult,
    diagPopoverOpen,
    legendPopoverOpen,
    [...openTerminalPeeks.entries()].map(([workspaceId, state]) => [
      workspaceId,
      state.loading === true,
      state.result ?? null
    ]),
    customBotOrder,
    botOrderMode,
    botsGridHovered,
    frozenBotOrderIds,
    activatingPairedServer,
    snap.language ?? '',
    snap.pairedServers ?? [],
    [...expandedThreads].sort(),
    [...expandedToolLogs].sort(),
    [...expandedActivityIds].sort()
  ])
}

const CONTEXT_TONE_CLASSES = [
  'ctx-tone-green',
  'ctx-tone-yellow',
  'ctx-tone-orange',
  'ctx-tone-red',
  'ctx-tone-neutral'
]

function syncContextRingClasses(el: HTMLElement, ring: ContextRingModel): void {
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

function syncContextRingNode(el: HTMLElement, ring: ContextRingModel, title: string): void {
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

function botFootInnerHtml(bot: BotNode, now: number): string {
  const scope = botScopeSummary(bot)
  const series = botChartSeries(bot)
  const chartExpanded = expandedBotCharts.has(bot.id)
  const chartToggle = series
    ? `<button type="button" class="bot-chart-toggle tf-btn ghost pa-chart-toggle${chartExpanded ? ' active' : ''}" data-bot-chart-toggle="${esc(bot.id)}" aria-expanded="${chartExpanded ? 'true' : 'false'}" title="${chartExpanded ? 'Recolher gráfico de rodadas do chat' : 'Expandir gráfico de rodadas do chat'}">${chartExpanded ? '▾ Ocultar gráfico' : '▸ Gráfico'}</button>`
    : ''
  const scopeHtml = botScopeSpanHtml(scope)
  return `${scopeHtml}${chartToggle}`
}

function botChartAreaForPatch(bot: BotNode, now: number): string {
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
  const chartExpanded = expandedBotCharts.has(bot.id)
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

const patchedSlotHtml = new WeakMap<object, string>()

function patchSlotHtml(slot: HTMLElement, html: string, translate = false): void {
  if (patchedSlotHtml.get(slot) === html) return
  patchContainerHtml(slot, html)
  patchedSlotHtml.set(slot, html)
  if (translate) translatePanelDomToEnglish(slot)
}

function createCardElement(html: string): HTMLElement | null {
  const trimmed = html.trim()
  if (!trimmed) return null
  const holder = document.createElement('div')
  holder.innerHTML = trimmed
  return (holder.firstElementChild as HTMLElement | null) ?? null
}

function directCardChild(
  card: HTMLElement,
  matcher: (el: Element) => boolean
): HTMLElement | null {
  for (const child of Array.from(card.children ?? [])) {
    if (matcher(child)) return child as HTMLElement
  }
  return null
}

function insertAfterElement(anchor: Element, node: HTMLElement): void {
  const target = anchor as HTMLElement
  if (typeof target.insertAdjacentElement === 'function') {
    target.insertAdjacentElement('afterend', node)
    return
  }
  const parent = anchor.parentElement
  if (parent) parent.insertBefore(node, anchor.nextSibling)
}

function findHeaderContextCol(card: HTMLElement): HTMLElement | null {
  const head = directCardChild(card, (el) => el.classList.contains('bot-head'))
  if (!head) return null
  for (const child of Array.from(head.children ?? [])) {
    if (child.classList.contains('pa-ctx-col')) return child as HTMLElement
  }
  return null
}

function ensureStandardHomeBlock(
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

function reconcileHomeCollapseForCard(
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
      const head = directCardChild(card, (el) => el.classList.contains('bot-head'))
      if (head) insertAfterElement(head, slot)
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

function reconcileRecentCollapseForCard(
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

function reconcileBotChecklistSlotsForCard(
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

function reconcileDelegationForCard(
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

function updateBotCardCollapseDom(snap: TelemetrySnapshot): void {
  const botsById = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const now = relativeNow(snap)
  const locale = activePanelLocale(snap)
  const translate = locale === 'en'
  const str = getPanelStrings(locale)
  for (const card of root.querySelectorAll<HTMLElement>('[data-bot-card]')) {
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
function updateTelemetrySlotsDom(snap: TelemetrySnapshot): void {
  const botsById = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const now = relativeNow(snap)
  const locale = activePanelLocale(snap)
  const translate = locale === 'en'
  for (const el of root.querySelectorAll<HTMLElement>('[data-bot-state-slot]')) {
    const bot = botsById.get(el.getAttribute('data-bot-state-slot') ?? '')
    if (!bot) continue
    patchSlotHtml(el, botStateSlotHtml(bot), translate)
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-bot-miss-slot]')) {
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
  for (const el of root.querySelectorAll<HTMLElement>('[data-bot-home-miss]')) {
    const bot = botsById.get(el.getAttribute('data-bot-home-miss') ?? '')
    if (!bot) continue
    patchSlotHtml(el, bot.chatRounds ? botMissBadge(bot.chatRounds) : '', translate)
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-bot-row-foot]')) {
    const bot = botsById.get(el.getAttribute('data-bot-row-foot') ?? '')
    if (!bot) continue
    patchSlotHtml(el, botFootInnerHtml(bot, now), translate)
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-recent-chat-slot]')) {
    const bot = botsById.get(el.getAttribute('data-recent-chat-slot') ?? '')
    if (!bot) continue
    const activity = cardActivityFor(bot, now, locale)
    const recentState = botRecentCollapseStateFor(bot, activity, now, locale, snap.bots)
    const recentHtml = recentNonHomeChatHtml(bot, now, snap.bots)
    patchSlotHtml(el, recentState.collapseInactiveChat ? '' : recentHtml, translate)
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-bot-chart-slot]')) {
    const bot = botsById.get(el.getAttribute('data-bot-chart-slot') ?? '')
    if (!bot) continue
    patchSlotHtml(el, botChartAreaForPatch(bot, now), translate)
  }
}

function updateContextRingsDom(snap: TelemetrySnapshot): void {
  const botsById = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const now = relativeNow(snap)
  const locale = activePanelLocale(snap)
  for (const ringEl of root.querySelectorAll<HTMLElement>('[data-ctx-ring]')) {
    const bot = botsById.get(ringEl.dataset.ctxRing ?? '')
    if (!bot) continue
    const cap = botEffectiveContextCap(bot)
    const ring = buildContextRingModel(bot.chatRounds, cap)
    syncContextRingNode(ringEl, ring, botContextTitle(bot, cap))
  }
  for (const readout of root.querySelectorAll<HTMLElement>('[data-ctx-readout]')) {
    const bot = botsById.get(readout.dataset.ctxReadout ?? '')
    if (!bot) continue
    const cap = botEffectiveContextCap(bot)
    const ring = buildContextRingModel(bot.chatRounds, cap)
    const title = botContextTitle(bot, cap)
    const readoutText = formatHomeDonutScopeText(ring.readoutText, locale)
    if (readout.textContent !== readoutText) readout.textContent = readoutText
    if (readout.getAttribute('title') !== title) readout.setAttribute('title', title)
  }
  for (const toggle of root.querySelectorAll<HTMLElement>('[data-bot-home-collapse-toggle]')) {
    const botId =
      toggle.dataset.botHomeCollapseToggle ??
      toggle.getAttribute('data-bot-home-collapse-toggle') ??
      ''
    const bot = botsById.get(botId)
    if (!bot) continue
    const activity = cardActivityFor(bot, now, locale)
    const homeCollapse = botHomeCollapseStateFor(bot, activity, locale)
    if (!homeCollapse.shouldCollapseHome || !homeCollapse.collapsedSummaryText) continue
    const expanded = expandedIdleHomes.has(bot.id)
    const text = `${expanded ? '▾' : '▸'} ${homeCollapse.collapsedSummaryText}`
    if (toggle.textContent !== text) toggle.textContent = text
    const aria = expanded ? 'true' : 'false'
    if (toggle.getAttribute('aria-expanded') !== aria) toggle.setAttribute('aria-expanded', aria)
  }
}

const BOT_ACTIVITY_TONES: readonly BotCardPriorityTone[] = ['idle', 'home', 'chat', 'worker']
const BOT_CARD_VISUAL_CLASSES = [
  'bot-state-work',
  'bot-state-wait',
  'bot-state-needs',
  'bot-state-blocked',
  'bot-state-idle'
]
const BOT_DOT_VISUAL_CLASSES = ['st-work', 'st-rev', 'st-wait', 'st-needs', 'st-error', 'st-idle']

function syncActivityTone(el: HTMLElement, tone: BotCardPriorityTone): void {
  if (el.getAttribute('data-activity-tone') !== tone) el.setAttribute('data-activity-tone', tone)
  for (const candidate of BOT_ACTIVITY_TONES) {
    const className = `bot-activity-${candidate}`
    const active = candidate === tone
    if (el.classList.contains(className) !== active) el.classList.toggle(className, active)
  }
}

function syncBotCardVisualDom(card: HTMLElement, visual: BotVisualState): void {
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

function updateBotWorkerLinesForCard(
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

function updateBotCardActivityDom(snap: TelemetrySnapshot): void {
  const botsById = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const now = relativeNow(snap)
  const locale = activePanelLocale(snap)
  const translate = locale === 'en'
  for (const card of root.querySelectorAll<HTMLElement>('[data-bot-card]')) {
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

function updateHostFilterDom(snap: TelemetrySnapshot): void {
  const group = root.querySelector<HTMLElement>('[data-host-filter-group]')
  if (!group) return
  const { hostOptions } = botsFilterContext(snap)
  patchSlotHtml(
    group,
    hostFilterButtonsHtml(hostOptions, panelStrings(snap)),
    activePanelLocale(snap) === 'en'
  )
}

/** Atualiza só o micro-chip/popover de telemetria sem repintar o DOM inteiro. */
function patchTelemetryDom(snap: TelemetrySnapshot): void {
  const previousActivities = activeCardActivitiesByBotId
  activeCardActivitiesByBotId = cardActivitiesByBotIdFor(snap)
  try {
    updateBotCardCollapseDom(snap)
    updateContextRingsDom(snap)
    updateTelemetrySlotsDom(snap)
    updateBotCardActivityDom(snap)
    updateTaskChecklistDom(snap)
    updateHostFilterDom(snap)
  } finally {
    activeCardActivitiesByBotId = previousActivities
  }
  const chip = root.querySelector<HTMLElement>('[data-toggle-sys]')
  if (chip) {
    const thresholds = resolveThresholds(snap.thresholds)
    const metrics = snap.systemMetrics
    const hasHost = Boolean(metrics && metrics.host.totalMemBytes > 0)
    const ramTone = hasHost
      ? memorySeverityClass(metrics?.host.memoryUsagePercent, thresholds)
      : ''
    const cpuTone = hasHost ? cpuSeverityClass(metrics?.host.cpuPercent) : ''
    const tone = combineSeverityClass(ramTone, cpuTone)
    chip.className = `fbtn sys-chip pa-hud-metrics mono${sysPopoverOpen ? ' is-open' : ''}${tone ? ` ${tone}` : ''}`
    chip.setAttribute('aria-expanded', sysPopoverOpen ? 'true' : 'false')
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
  if (!sysPopoverOpen) return
  const popover = root.querySelector<HTMLElement>('#tac-sys-popover')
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

function render(): void {
  if (!snapshot) return
  const snap = snapshot
  hostFilter = sanitizeHostFilter(hostFilter, snap.bots)
  if (selectedBotId && !snap.bots.some((bot) => bot.id === selectedBotId)) {
    selectedBotId = null
  }
  syncBacklogState(snap)
  const viewKey = currentViewKey(snap)
  if (viewKey === lastRenderedViewKey && root.firstElementChild) {
    patchTelemetryDom(snap)
    refreshRelativeTimes()
    if (selectedItem !== null || selectedDoneItem !== null) renderDrawer()
    return
  }
  lastRenderedViewKey = viewKey
  const noticeLines = [
    ...(snap.warnings ?? []),
    ...(snap.diagnostics ? [snap.diagnostics] : [])
  ].filter(Boolean)
  const hideHumanGate = pipelineViewMode === 'kanban' && itemsTab === 'active'
  const bodyHtml =
    snap.bots.length === 0
      ? emptyOnboardingCard(snap)
      : `
      ${botFilterBanner(snap)}
      ${hideHumanGate ? '' : humanGate(snap)}
      ${pipeline(snap)}
      ${botsSection(snap)}`
  patchContainerHtml(
    root,
    `
    <div class="cockpit">
      ${topBar(snap)}
      ${bodyHtml}
      ${diagFooterHtml(snap, noticeLines)}
    </div>`
  )
  if (resolvePanelLocale(snap.language) === 'en') {
    translatePanelDomToEnglish(root)
  }
  bindBotsGridHover()
  if (selectedItem !== null || selectedDoneItem !== null) renderDrawer()
}

type InspectorIconName =
  | 'status'
  | 'stage'
  | 'owner'
  | 'pr'
  | 'dispatch'
  | 'worker'
  | 'chat'
  | 'issue'
  | 'clock'
  | 'tokens'
  | 'file'
  | 'target'
  | 'external'
  | 'flow'

const INSPECTOR_ICONS: Record<InspectorIconName, string> = {
  status: '<path d="M2 8h3l1.5-3 2 6L10 8h4"/>',
  stage: '<path d="M4 14V2.5"/><path d="M4 3h7l-1.5 2.5L11 8H4"/>',
  owner:
    '<circle cx="8" cy="5.5" r="2.5"/><path d="M3.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4"/>',
  pr: '<circle cx="4.5" cy="4" r="1.5"/><circle cx="4.5" cy="12" r="1.5"/><circle cx="11.5" cy="6" r="1.5"/><path d="M4.5 5.5v5M11.5 7.5c0 2-1.5 3-4 3H6"/>',
  dispatch: '<path d="M3 4.5 5.5 7 3 9.5"/><path d="M8 10.5h5"/>',
  worker: '<path d="M3 8.5 6 11.5 13 4.5"/>',
  chat: '<path d="M3 3.5h10v7H8l-3 2.5v-2.5H3z"/>',
  issue:
    '<circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 4.5V8l2.5 1.5"/>',
  tokens: '<ellipse cx="8" cy="5" rx="4.5" ry="2.2"/><path d="M3.5 5v3c0 1.2 2 2.2 4.5 2.2s4.5-1 4.5-2.2V5"/><path d="M3.5 8v3c0 1.2 2 2.2 4.5 2.2s4.5-1 4.5-2.2V8"/>',
  file: '<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3"/>',
  target: '<circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="2.5"/>',
  external: '<path d="M6.5 3.5h-3v9h9v-3"/><path d="M9 3.5h4v4M13 3.5 7.5 9"/>',
  flow: '<path d="M2.5 5h8.5"/><path d="M9 3l2 2-2 2"/><path d="M13.5 11H5"/><path d="M7 9l-2 2 2 2"/>'
}

function inspectorIcon(name: InspectorIconName): string {
  return `<span class="prop-icon" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${INSPECTOR_ICONS[name]}</svg></span>`
}

function propRow(name: InspectorIconName, label: string, value: string): string {
  return `<div class="prop-row" data-dom-key="prop:${esc(name)}:${esc(label)}" role="row">${inspectorIcon(name)}<span class="prop-label" role="cell">${esc(label)}</span><span class="prop-value" role="cell">${value}</span></div>`
}

function descriptionOrigin(item: TaskFlowItem): { requester?: string; via?: string } {
  return resolveDescriptionOrigin(item.originRequester, item.originVia, item.ownerBotName)
}

function descriptionHeading(item: TaskFlowItem): string {
  const { requester } = descriptionOrigin(item)
  if (requester) return `Descrição · Pedido de ${requester}`
  if (item.originDirect) return 'Descrição · Pedido direto'
  return 'Descrição'
}

function descriptionOriginBadge(item: TaskFlowItem): string {
  const { via } = descriptionOrigin(item)
  if (!via) return ''
  return `<span class="pill desc-origin" title="Delegado via ${esc(via)}">↗ Via ${esc(via)}</span>`
}

function descriptionBlock(
  description?: string,
  heading = 'Descrição',
  originBadge = '',
  expanded = false
): string {
  if (!description) return ''
  const previewText = formatInlinePlain(description)
  const long = description.length > 180
  const head = `<div class="desc-head"><span class="k">${esc(heading)}</span>${originBadge}</div>`
  if (!long) {
    return `<div class="block desc-block" data-dom-key="drawer-description">${head}<div class="desc-full desc-short">${renderDescriptionHtml(description)}</div></div>`
  }
  const body = expanded
    ? `<div class="desc-full">${renderDescriptionHtml(description)}</div>`
    : `<p class="desc-preview" title="${esc(previewText)}">${esc(previewText)}</p>`
  const toggle = `<button type="button" class="desc-toggle" data-toggle-description="1" aria-expanded="${expanded ? 'true' : 'false'}" title="${esc(previewText)}">${expanded ? 'Recolher descrição ▴' : 'Ver descrição completa ▾'}</button>`
  return `<div class="block desc-block" data-dom-key="drawer-description">${head}${body}${toggle}</div>`
}

function originBadgeHtml(item: TaskFlowItem): string {
  if (item.originRequester) {
    const via =
      item.originVia && item.originVia.toLowerCase() !== item.originRequester.toLowerCase()
        ? ` via ${esc(item.originVia)}`
        : ''
    return `<span class="pill drawer-badge origin" title="Origem: ${esc(item.originLabel ?? `Pedido de ${item.originRequester}`)}">👤 Pedido de ${esc(item.originRequester)}${via}</span>`
  }
  if (item.originDirect) {
    const via = item.originVia ? ` via ${esc(item.originVia)}` : ''
    return `<span class="pill drawer-badge origin" title="Origem: ${esc(item.originLabel ?? 'Pedido direto')}">👤 Pedido direto${via}</span>`
  }
  if (item.originVia) {
    return `<span class="pill drawer-badge origin" title="Origem: Via ${esc(item.originVia)}">↗ Via ${esc(item.originVia)}</span>`
  }
  return ''
}

function ownerDisplayHtml(item: TaskFlowItem, bot: BotNode | undefined): string {
  if (!bot) return esc(item.ownerBotName)
  const rawEngine = (bot.rawAgent ?? '').trim()
  const engineBadge = rawEngine
    ? `${engineIconTag(rawEngine)}${esc(engineLabel(rawEngine))}`
    : `${engineIconTag(bot.agent)}${esc(engineLabel(bot.agent))}`
  const modelText = realBotModelText(bot)
  const effort = classifyEffort(bot.effort)
  const title = modelText
    ? `Motor ${botEngineName(bot)} · ${bot.modelLabel}${effort ? ` · esforço: ${effort.text}` : ''} · ${modelStatusHint(bot.modelStatus)}`
    : `Motor ${botEngineName(bot)} · ${modelStatusHint(bot.modelStatus)}`
  const cls = bot.agent === 'antigravity' ? 'ag' : bot.agent === 'opencode' ? 'oc' : 'other'
  const modelHtml = modelText
    ? `<div class="owner-model is-default" title="${esc(`Modelo real: ${bot.modelLabel}${effort ? ` · esforço: ${effort.text}` : ''}`)}">${esc(modelText)}</div>`
    : ''
  return `<span class="owner-chip">${avatarHtml(bot.avatar, bot.accentHex, bot.name, 'xs')}<span class="owner-ident"><span class="owner-name" title="${esc(bot.fullRoleLabel ?? bot.roleLabel)}">${esc(item.ownerBotName)}</span>${modelHtml}</span><span class="pill owner-engine ${cls}" title="${esc(title)}">${engineBadge}</span></span>`
}

function sessionValueHtml(item: TaskFlowItem): string {
  const chatId = item.chatId ?? ''
  if (!chatId) return ''
  const title = (item.chatTitle ?? '').trim()
  const fallbackLabel = item.chatIsHome !== false ? 'Home Chat' : 'Chat dedicado'
  const friendly = title || fallbackLabel
  const label = friendly.startsWith('💬') ? friendly : `💬 ${friendly}`
  const shortId = chatId.length > 8 ? chatId.slice(0, 8) : chatId
  return `<span class="session-name" title="${esc(label)}">${esc(label)}</span><button type="button" class="chip-copy session-copy" data-copy-text="${esc(chatId)}" title="Copiar ID completo: ${esc(chatId)}">${esc(shortId)} ⎘</button>`
}

/** Ícone do nó do Grafo: usa o ícone real vindo do worker quando presente. */
function timelineAgentIcon(node: Pick<ItemTimelineNode, 'agent' | 'agentIconSrc'>): string | null {
  if (node.agentIconSrc) return node.agentIconSrc
  return agentIconFor(node.agent ?? undefined)
}

function latestDispatchIdOf(item: TaskFlowItem): string {
  const last = item.linkedDispatches[item.linkedDispatches.length - 1]
  if (last) return last
  const workerNodes = (item.timelineNodes ?? []).filter(
    (node) => node.kind === 'worker' && node.dispatchId
  )
  return workerNodes[workerNodes.length - 1]?.dispatchId ?? ''
}

function drawerExecutionState(
  node: ItemTimelineNode | undefined,
  failed: boolean,
  workerState?: string | null
): { label: string; tone: string; title: string } {
  const badge = (node?.badge ?? '').trim()
  if (badge === 'Executando') {
    return { label: '● Executando', tone: 'st-work', title: 'Estado do worker: Executando' }
  }
  if (badge === 'Concluído' || badge === 'Concluido') {
    return { label: 'Concluído', tone: 'st-done', title: 'Estado do worker: Concluído' }
  }
  if (badge === 'Interrompido') {
    return { label: 'Interrompido', tone: 'st-error', title: 'Estado do worker: Interrompido' }
  }
  if (badge === 'Falhou' || badge === 'Erro') {
    return { label: 'Falhou', tone: 'st-error', title: 'Estado do worker: Falhou' }
  }
  // Falha explícita vence um badge genérico de espera (link já liquidado/falho).
  if (failed) return { label: 'Falhou', tone: 'st-error', title: 'Estado do worker: Falhou' }
  if (badge === 'Aguardando') {
    return { label: 'Aguardando', tone: 'st-wait', title: 'Estado do worker: Aguardando' }
  }
  if (!badge && workerState?.trim()) {
    const normalized = workerState.trim().toLowerCase()
    const label = workerStateLabel(workerState)
    return {
      label: normalized === 'working' || normalized === 'running' ? `● ${label}` : label,
      tone: `st-${workerStateTone(workerState)}`,
      title: `Estado do worker: ${label}`
    }
  }
  return {
    label: badge || '—',
    tone: 'st-idle',
    title: badge ? `Estado do worker: ${badge}` : 'Estado do worker desconhecido'
  }
}

function itemUsageStamps(usage: ItemUsage): string {
  const parts: string[] = []
  if (typeof usage.createdAtMs === 'number' && usage.createdAtMs > 0) {
    parts.push(`criado ${formatBrasiliaShortDateTime(usage.createdAtMs)}`)
  }
  if (typeof usage.closedAtMs === 'number' && usage.closedAtMs > 0) {
    parts.push(`fechado ${formatBrasiliaShortDateTime(usage.closedAtMs)}`)
  }
  return parts.join(' → ')
}

function itemTimeValueHtml(item: TaskFlowItem): string {
  const usage = item.usage
  if (!usage || usage.timeStatus === 'unknown' || typeof usage.createdAtMs !== 'number') {
    return '<span class="muted" title="Sem dado local de criação/fechamento">—</span>'
  }
  const now = relativeNow()
  const duration = formatItemDuration(usage, now)
  if (usage.timeStatus === 'running') {
    const title = `Em andamento (parcial) · criado ${formatBrasiliaDateTime(usage.createdAtMs)}`
    return `<span class="usage-duration" data-usage-duration="item-running" data-usage-start="${usage.createdAtMs}" title="${esc(title)}">${esc(duration)}</span><span class="prop-note">criado ${esc(formatBrasiliaShortDateTime(usage.createdAtMs))}</span><span class="pill usage-partial" title="Tempo parcial: item ainda em andamento">parcial</span>`
  }
  if (usage.timeStatus !== 'closed' || typeof usage.closedAtMs !== 'number') {
    return '<span class="muted" title="Sem dado local de fechamento">—</span>'
  }
  const stamps = itemUsageStamps(usage)
  return `<span class="usage-duration" title="${esc(`Finalizado · ${stamps}`)}">${esc(duration)}</span><span class="prop-note">${esc(stamps)}</span>`
}

function usageCacheVisibleNote(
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

function itemTokensValueHtml(item: TaskFlowItem): string {
  const usage = item.usage
  const tokens = usage?.tokens
  if (!usage || !tokens || !hasTokenUsage(tokens)) {
    return '<span class="muted" title="Sem tokens locais para este item">—</span>'
  }
  const partial = usage.tokensPartial === true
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
  return `<span class="exec-tokens" title="${esc(titleParts.join(' · '))}">${esc(formatTokenUsageInline(tokens))}</span>${cacheNote ? `<span class="prop-note">${esc(cacheNote)}</span>` : ''}${cacheHitLabel ? `<span class="prop-note item-cache-hit" title="${esc(cacheHitLabel)}">${esc(cacheHitLabel)}</span>` : ''}${partial ? '<span class="pill usage-partial" title="Inclui trecho parcial (worker em andamento ou sem fim registrado)">parcial</span>' : ''}`
}

function dispatchUsageHtml(
  usage: DispatchUsage | undefined,
  workerContextLimit?: number
): string {
  if (!usage) return ''
  const now = relativeNow()
  const duration = formatDispatchDuration(usage, now)
  const windowText = brtTimeRangeText(usage)
  const title = dumpPartialTitle(usage, 'Tempo do worker')
  const liveAttrs =
    usage.timingStatus === 'running' && typeof usage.dispatchedAtMs === 'number'
      ? ` data-usage-duration="dispatch-running" data-usage-start="${usage.dispatchedAtMs}"`
      : ''
  const timeClass = usage.timingStatus === 'no-end' ? ' is-dim' : ''
  const timeHtml = `<span class="exec-time${timeClass}"${liveAttrs} title="${esc(title)}">${esc(duration)}</span>`
  const tokens = usage.tokens
  const series = usage.rounds
  let tokensHtml = ''
  if (tokens && hasTokenUsage(tokens)) {
    const warn = usage.timingStatus === 'no-end'
    const scope = warn || usage.tokensPartial ? 'Tokens do worker (parciais)' : 'Tokens do worker'
    const countLabel = series && series.total > 0 ? ` · ${formatRoundCount(series.total)}` : ''
    tokensHtml = `<span class="exec-tokens" title="${esc(`${scope} (janela do worker): ${formatTokenUsageBreakdown(tokens)}`)}">${esc(`${formatTokenUsageWithCache(tokens)}${countLabel}`)}</span>`
  }
  const cacheHitHtml = series && series.rounds.length > 0
    ? cacheHitPillHtml(
        cacheHitRate(tokens, {
          roundCount: series.total,
          partial: usage.tokensPartial === true
        }),
        tokens,
        'Cache hit do worker (janela do worker)'
      )
    : ''
  let roundsHtml = ''
  if (series && series.rounds.length > 0) {
    const workerCap = effectiveContextCap(workerContextLimit ?? usage.modelContextLimit)
    const medianTier = contextTier(series.medianContext, workerCap)
    const peakTier = contextTier(series.peakContext, workerCap)
    const summary = formatSeriesSummary(series, workerCap)
    roundsHtml = `<span class="exec-rounds" title="${esc(`Contexto por rodada do worker: ${summary}`)}">${roundBarsHtml(series, workerCap, DEFAULT_ROUND_BARS, 'worker')}<span class="rr-stats">mediana <b class="ctx-text-${medianTier}">${esc(formatRoundToken(series.medianContext))}</b> · pico <b class="ctx-text-${peakTier}">${esc(formatRoundToken(series.peakContext))} · ${esc(formatContextPercent(series.peakContext, workerCap))}</b> <span class="rr-badge ctx-tone-${peakTier}">${esc(contextTierLabel(peakTier))}</span></span></span>`
  }
  return `<span class="exec-usage">${timeHtml}<span class="exec-window" title="${esc(dumpPartialTitle(usage, 'Janela'))}">${esc(windowText)}</span>${tokensHtml}${cacheHitHtml}${roundsHtml}</span>`
}

function drawerUsageSummaryHtml(item: TaskFlowItem): string {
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

function drawerPrincipalRowHtml(item: TaskFlowItem, ownerBot: BotNode | undefined): string {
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
    const peakTier = contextTier(series.peakContext, principalCap)
    const summary = formatSeriesSummary(series, principalCap)
    roundsHtml = `<span class="exec-rounds" title="${esc(`Contexto por rodada do bot principal: ${summary}`)}">${roundBarsHtml(series, principalCap, DEFAULT_ROUND_BARS, 'worker')}<span class="rr-stats">mediana <b class="ctx-text-${medianTier}">${esc(formatRoundToken(series.medianContext))}</b> · pico <b class="ctx-text-${peakTier}">${esc(formatRoundToken(series.peakContext))} · ${esc(formatContextPercent(series.peakContext, principalCap))}</b> <span class="rr-badge ctx-tone-${peakTier}">${esc(contextTierLabel(peakTier))}</span></span></span>`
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

function findActiveWorkerForDispatch(
  dispatchId: string,
  ownerBot: BotNode | undefined
): WorkerExecution | undefined {
  const direct = ownerBot?.activeWorkers.find(
    (worker) => worker.kind !== 'session' && worker.dispatchId === dispatchId
  )
  if (direct) return direct
  for (const bot of snapshot?.bots ?? []) {
    if (bot.id === ownerBot?.id) continue
    const found = bot.activeWorkers.find(
      (worker) => worker.kind !== 'session' && worker.dispatchId === dispatchId
    )
    if (found) return found
  }
  return undefined
}

function itemDispatchIds(item: TaskFlowItem): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  const add = (value: string | null | undefined): void => {
    const clean = (value ?? '').trim()
    if (!clean || seen.has(clean)) return
    seen.add(clean)
    ids.push(clean)
  }
  for (const id of item.linkedDispatches ?? []) add(id)
  for (const node of item.timelineNodes ?? []) {
    if (node.kind === 'worker') add(node.dispatchId)
  }
  for (const id of Object.keys(item.usage?.dispatches ?? {})) add(id)
  for (const session of item.usage?.delegatedSessions ?? []) {
    for (const id of session.workerDispatchIds ?? []) add(id)
  }
  return ids
}

function findActiveWorkerForItem(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined
): WorkerExecution | undefined {
  for (const dispatchId of itemDispatchIds(item)) {
    const worker = findActiveWorkerForDispatch(dispatchId, ownerBot)
    if (worker) return worker
  }
  return undefined
}

function delegatedSessionBotTarget(sessionId: string): {
  botId: string
  botName: string
  folder: string
  hostId?: string
} | undefined {
  const key = (sessionId ?? '').trim().toLowerCase()
  if (!key) return undefined
  const ref = snapshot?.sessionBots?.[key]
  const bot = ref ? snapshot?.bots?.find((candidate) => candidate.id === ref.botId) : undefined
  const botName = (ref?.botName ?? bot?.name ?? '').trim()
  if (!ref?.botId || !botName) return undefined
  const hostId = (bot?.hostId ?? '').trim()
  return {
    botId: ref.botId,
    botName,
    folder: bot?.folder ?? '',
    ...(hostId ? { hostId } : {})
  }
}

function delegatedSessionBotName(sessionId: string): string | undefined {
  const key = (sessionId ?? '').trim().toLowerCase()
  if (!key) return undefined
  const ref = snapshot?.sessionBots?.[key]
  const name = (ref?.botName ?? '').trim()
  return name || undefined
}

function drawerDelegatedSessionRow(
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
    const peakTier = contextTier(series.peakContext, sessionCap)
    const summary = formatSeriesSummary(series, sessionCap)
    roundsHtml = `<span class="exec-rounds" title="${esc(`Contexto por rodada do chat de handoff: ${summary}`)}">${roundBarsHtml(series, sessionCap, DEFAULT_ROUND_BARS, 'worker')}<span class="rr-stats">mediana <b class="ctx-text-${medianTier}">${esc(formatRoundToken(series.medianContext))}</b> · pico <b class="ctx-text-${peakTier}">${esc(formatRoundToken(series.peakContext))} · ${esc(formatContextPercent(series.peakContext, sessionCap))}</b> <span class="rr-badge ctx-tone-${peakTier}">${esc(contextTierLabel(peakTier))}</span></span></span>`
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
  const chatButton = target
    ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(target.botId)}" data-bot-name="${esc(target.botName)}" data-bot-folder="${esc(target.folder)}" data-chat-id="${esc(sessionId)}"${target.hostId ? ` data-host-id="${esc(target.hostId)}"` : ''} title="Abrir chat ${esc(sessionId)} de ${esc(target.botName)} no Orca">Abrir chat ↗</button>`
    : ''
  return `<div class="exec-row exec-principal exec-delegated-session" data-dom-key="delegated:${esc(sessionId)}" data-delegated-session="${esc(sessionId)}" data-delegated-msg="${esc(session.messageId)}">
    <span class="exec-icon-slot" title="${esc(depth || 'Chat de handoff delegado')}"><span class="exec-bot-dot" aria-hidden="true"></span></span>
    <span class="exec-principal-name" title="${esc(`${label}${subject ? ` · ${subject}` : ''}`)}">${esc(label)}</span>
    <span class="exec-sub" title="${esc(subTitle)}">${esc(subParts.join(' · ') || 'handoff')}</span>
    <span class="pill exec-state st-rev" title="${esc(`Sessão de handoff delegada${subject ? `: ${subject}` : ''}`)}">Handoff</span>
    <span class="exec-actions">${chatButton}</span>
    <span class="exec-usage">${modelShort ? `<span class="exec-window exec-model" title="${esc(`Modelo da sessão: ${resolvedModel.label}`)}">${esc(modelShort)}</span>` : ''}${tokensHtml}${cacheHitHtml}${roundsHtml}${windowLabel ? `<span class="exec-window" title="${esc(`Janela do handoff em BRT: ${windowLabel}`)}">${esc(windowLabel)}</span>` : ''}</span>
  </div>`
}

function drawerDelegatedSessionsHtml(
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

function drawerExecutionRow(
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
  const copyTitle = technicalIdCopyTitle(id)
  const executionActive = Boolean(activeWorker)
  const reportOpen =
    Boolean(id) &&
    openWorkerReport?.dispatchId === id &&
    openWorkerReport.itemKey === currentDrawerItemKey()
  const showWorktree = Boolean(workspaceId) && executionActive
  const workspaceDetail = [workspaceLabel || workspaceId, worktreeBranch ? `branch: ${worktreeBranch}` : '']
    .filter(Boolean)
    .join(' · ')
  const workspaceOpenTitle = `Abrir worktree da execução no Orca — execução ativa${id ? ` (${id})` : ''}${workspaceDetail ? ` · ${workspaceDetail}` : ''}`
  const openWorkspace = showWorktree
    ? `<button type="button" class="mini-btn exec-open drawer-open-btn" data-open-workspace="${esc(workspaceId)}" data-workspace-branch="${esc(worktreeBranch)}" ${identityKey ? `data-workspace-identity="${esc(identityKey)}"` : ''} ${hostId ? `data-workspace-host="${esc(hostId)}"` : ''} data-open-dispatch="${esc(id)}" data-open-exec-state="active" title="${esc(workspaceOpenTitle)}">Worktree ↗</button>`
    : ''
  const workerDetail = [taskTitle, workspaceDetail].filter(Boolean).join(' · ')
  const workerNameControl =
    executionActive && workspaceId
      ? `<button type="button" class="exec-worker-name exec-worker-open" data-open-workspace="${esc(workspaceId)}" data-workspace-branch="${esc(worktreeBranch)}" ${identityKey ? `data-workspace-identity="${esc(identityKey)}"` : ''} ${hostId ? `data-workspace-host="${esc(hostId)}"` : ''} data-open-dispatch="${esc(id)}" data-open-exec-state="active" title="${esc(`Abrir/focar sessão do ${workerLabelText} no Orca${workerDetail ? ` · ${workerDetail}` : ''}`)}">${esc(workerLabelText)}</button>`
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
  return `<div class="exec-row${failed ? ' is-failed' : ''}${nested ? ' is-nested' : ''}" data-dom-key="exec:${esc(id || 'unknown')}" data-exec-dispatch="${esc(id)}"${nested ? ' data-exec-nested="1"' : ''}>
    <span class="exec-icon-slot" title="${esc(engineLabel(node?.agent ?? activeWorker?.agent))}">${iconHtml}</span>
    <span class="exec-id exec-worker-id" title="${esc(fullTitle)}" data-exec-dispatch="${esc(id)}">${workerNameControl}${id ? `<button type="button" class="exec-copy-id" data-copy-dispatch-id="${esc(id)}" title="${esc(copyTitle)}" aria-label="${esc(copyTitle)}">⧉</button>` : ''}</span>
    <span class="exec-sub"${rowTitle ? ` title="${esc(rowTitle)}"` : ''}>${subParts.join(' · ') || '<span class="muted">—</span>'}</span>
    <span class="pill exec-state ${state.tone}" title="${esc(state.title)}">${esc(state.label)}</span>
    <span class="exec-actions">${openWorkspace}</span>
    ${dispatchUsageHtml(dispatchUsage, workerContextLimit)}
    ${insightMetaHtml ? `<span class="exec-usage exec-usage-insights">${insightMetaHtml}</span>` : ''}
    ${failHtml}
    ${rawDetails}
  </div>`
}

interface ExecutionSectionCounts {
  workers: number
  principal: number
  handoffs: number
}

/** Contagem factual coerente com todos os blocos renderizados (workers, principal e handoffs). */
function executionCountsLabel(counts: ExecutionSectionCounts): string {
  const parts: string[] = []
  if (counts.workers > 0) parts.push(`Workers (${counts.workers})`)
  if (counts.principal > 0) parts.push(`Bot principal (${counts.principal})`)
  if (counts.handoffs > 0) parts.push(`Handoffs (${counts.handoffs})`)
  return parts.join(' · ')
}

function executionHeadHtml(counts: ExecutionSectionCounts): string {
  const summary = executionCountsLabel(counts)
  return `<div class="exec-head"><span class="k">Execuções</span>${summary ? `<span class="exec-counts" title="Blocos renderizados nesta seção">${esc(summary)}</span>` : ''}</div>`
}

interface DrawerWorkerEntry {
  dispatchId: string
  node?: ItemTimelineNode
  usage?: DispatchUsage
  insight?: ItemInsightWorker
}

interface DrawerHandoffTarget {
  botId: string
  botName: string
  displayName: string
  folder: string
  hostId?: string
  avatar: AvatarSource
  accentHex: string
}

function drawerHandoffTargetBot(handoff: ItemInsightHandoff): DrawerHandoffTarget {
  const botId = (handoff.targetBotId ?? handoff.botId ?? '').trim()
  const botName = (handoff.targetBotName ?? '').trim()
  const matched = findBotByIdentity(snapshot?.bots ?? [], botId || undefined, botName || undefined)
  const resolvedId = matched?.id ?? botId
  const resolvedName = matched?.name ?? botName
  const folder = matched?.folder ?? (handoff.targetBotFolder ?? '').trim()
  const hostId = matched?.hostId ?? handoff.targetBotHostId ?? handoff.hostId
  const key = resolvedId || resolvedName || handoff.id
  return {
    botId: resolvedId,
    botName: resolvedName,
    displayName: resolvedName || resolvedId,
    folder,
    ...(hostId ? { hostId } : {}),
    avatar: matched?.avatar ?? { kind: 'asset', src: mascotAssetFor(key) },
    accentHex: matched?.accentHex ?? deterministicAccentFor(key)
  }
}

function drawerExecutions(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  insights?: ItemInsights
): string {
  const nodes = item.timelineNodes ?? []
  const workerNodes = nodes
    .filter((node) => node.kind === 'worker')
    .slice()
    .sort((a, b) => (b.timestampMs ?? 0) - (a.timestampMs ?? 0) || b.order - a.order)
  const failureNodes = nodes.filter((node) => node.kind === 'failure-branch')
  const now = relativeNow()
  const ordinals = currentWorkerOrdinalIndexForItem(item)
  const dispatchUsages = item.usage?.dispatches ?? {}
  const summaryHtml = drawerUsageSummaryHtml(item)
  const principalHtml = drawerPrincipalRowHtml(item, ownerBot)
  const str = panelStrings(snapshot)

  const insightWorkersByDispatch = new Map<string, ItemInsightWorker>()
  const registerInsightWorker = (worker: ItemInsightWorker | undefined): void => {
    const key = (worker?.dispatchId ?? '').trim().toLowerCase()
    if (key && worker && !insightWorkersByDispatch.has(key)) {
      insightWorkersByDispatch.set(key, worker)
    }
  }
  for (const worker of Array.isArray(insights?.workers?.items) ? insights.workers.items : []) {
    registerInsightWorker(worker)
  }
  const handoffs = Array.isArray(insights?.handoffs) ? insights.handoffs : []
  for (const handoff of handoffs) {
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) {
      registerInsightWorker(worker)
    }
  }
  const insightWorkerFor = (dispatchId: string): ItemInsightWorker | undefined =>
    insightWorkersByDispatch.get((dispatchId ?? '').trim().toLowerCase())

  const claimedDispatchIds = new Set<string>()
  for (const handoff of handoffs) {
    for (const dispatchId of Array.isArray(handoff.workerDispatchIds)
      ? handoff.workerDispatchIds
      : []) {
      const key = (dispatchId ?? '').trim().toLowerCase()
      if (key) claimedDispatchIds.add(key)
    }
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) {
      const key = (worker?.dispatchId ?? '').trim().toLowerCase()
      if (key) claimedDispatchIds.add(key)
    }
  }
  const isClaimed = (dispatchId: string): boolean =>
    claimedDispatchIds.has((dispatchId ?? '').trim().toLowerCase())

  const findUsage = (dispatchId: string): DispatchUsage | undefined => {
    if (dispatchUsages[dispatchId]) return dispatchUsages[dispatchId]
    const key = dispatchId.trim().toLowerCase()
    return Object.entries(dispatchUsages).find(([id]) => id.trim().toLowerCase() === key)?.[1]
  }

  const renderWorkerRow = (entry: DrawerWorkerEntry, nested: boolean): string => {
    const dispatchId = entry.dispatchId
    const failureNode =
      failureNodes.find((failure) => failure.dispatchId === dispatchId) ??
      (entry.node?.tone === 'failure'
        ? failureNodes.find((failure) => !failure.dispatchId)
        : undefined)
    return drawerExecutionRow(
      entry.node,
      dispatchId,
      ownerBot,
      now,
      failureNode,
      entry.usage ?? findUsage(dispatchId),
      ordinals,
      entry.insight,
      str,
      nested
    )
  }

  const handoffBlocks: string[] = []
  const coveredSessionIds = new Set<string>()
  const renderedNestedIds = new Set<string>()
  let nestedWorkerCount = 0
  for (const handoff of handoffs) {
    const target = drawerHandoffTargetBot(handoff)
    const chatId = (handoff.chatId ?? handoff.sessionId ?? '').trim()
    if (handoff.sessionId) coveredSessionIds.add(handoff.sessionId.trim().toLowerCase())
    if (handoff.chatId) coveredSessionIds.add(handoff.chatId.trim().toLowerCase())
    if (handoff.id) coveredSessionIds.add(handoff.id.trim().toLowerCase())
    const label = target.displayName ? `Handoff → ${target.displayName}` : 'Handoff'
    const chatOpen =
      target.botId && target.botName && chatId
        ? `<button type="button" class="mini-btn exec-open" data-open-bot="${esc(target.botId)}" data-bot-name="${esc(target.botName)}" data-bot-folder="${esc(target.folder)}" data-chat-id="${esc(chatId)}"${target.hostId ? ` data-host-id="${esc(target.hostId)}"` : ''} title="${esc(`${str.drawerOpenChat} · ${target.botName}`)}">${esc(str.drawerOpenChat)}</button>`
        : ''
    const avatar = avatarHtml(target.avatar, target.accentHex, target.displayName || 'Bot', 'xs')
    const shortChat = chatId.length > 8 ? chatId.slice(0, 8) : chatId
    const subject = (handoff.subject ?? '').trim()
    const metaParts = [subject, shortChat ? `chat ${shortChat}` : ''].filter(Boolean)
    const metaTitle = [subject, handoff.messageId, chatId].filter(Boolean).join(' · ')
    const nestedIds: string[] = []
    const nestedSeen = new Set<string>()
    const addNestedId = (value: string | undefined): void => {
      const clean = (value ?? '').trim()
      const key = clean.toLowerCase()
      if (!clean || nestedSeen.has(key) || renderedNestedIds.has(key)) return
      nestedSeen.add(key)
      renderedNestedIds.add(key)
      nestedIds.push(clean)
    }
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) {
      addNestedId(worker?.dispatchId)
    }
    for (const dispatchId of Array.isArray(handoff.workerDispatchIds)
      ? handoff.workerDispatchIds
      : []) {
      addNestedId(dispatchId)
    }
    const nestedRows = nestedIds
      .map((dispatchId) => {
        const matchedNode = workerNodes.find(
          (node) => (node.dispatchId ?? '').trim().toLowerCase() === dispatchId.toLowerCase()
        )
        return renderWorkerRow(
          {
            dispatchId,
            node: matchedNode,
            usage: findUsage(dispatchId),
            insight: insightWorkerFor(dispatchId)
          },
          true
        )
      })
      .join('')
    nestedWorkerCount += nestedIds.length
    const nestedHtml = nestedRows
      ? `<div class="exec-handoff-workers" data-handoff-workers="${esc(handoff.id)}">${nestedRows}</div>`
      : ''
    handoffBlocks.push(`<div class="exec-handoff" data-dom-key="handoff:${esc(handoff.id)}" data-exec-handoff="${esc(handoff.id)}" data-handoff-target="${esc(target.botId || target.displayName)}">
      <div class="exec-row exec-handoff-head">
        <span class="exec-icon-slot" title="${esc(target.displayName || 'Handoff')}">${avatar}</span>
        <span class="exec-principal-name exec-handoff-name" title="${esc([label, subject].filter(Boolean).join(' · '))}">${esc(label)}</span>
        <span class="exec-sub"${metaTitle ? ` title="${esc(metaTitle)}"` : ''}>${esc(metaParts.join(' · ') || 'handoff')}</span>
        <span class="pill exec-state st-rev" title="Handoff">Handoff</span>
        <span class="exec-actions">${chatOpen}</span>
      </div>
      ${nestedHtml}
    </div>`)
  }

  const allDelegated = Array.isArray(item.usage?.delegatedSessions)
    ? item.usage.delegatedSessions
    : []
  const remainingDelegated = allDelegated.filter((session) => {
    const key = (session.sessionId ?? '').trim().toLowerCase()
    return key ? !coveredSessionIds.has(key) : true
  })
  const legacySessionRows = remainingDelegated
    .map((session) => drawerDelegatedSessionRow(session, item, now, ownerBot))
    .join('')
  const handoffHtml = `${handoffBlocks.join('')}${legacySessionRows}`
  const handoffCount = handoffs.length + remainingDelegated.length

  const insightOnlyEntries: DrawerWorkerEntry[] = []
  for (const worker of insightWorkersByDispatch.values()) {
    const key = worker.dispatchId.trim().toLowerCase()
    if (!key || isClaimed(worker.dispatchId)) continue
    const knownInTimeline = workerNodes.some(
      (node) => (node.dispatchId ?? '').trim().toLowerCase() === key
    )
    const knownInUsage = Object.keys(dispatchUsages).some((id) => id.trim().toLowerCase() === key)
    if (knownInTimeline || knownInUsage) continue
    insightOnlyEntries.push({ dispatchId: worker.dispatchId, insight: worker })
  }
  insightOnlyEntries.sort((a, b) => {
    const aOrd = a.insight?.ordinal ?? Number.MAX_SAFE_INTEGER
    const bOrd = b.insight?.ordinal ?? Number.MAX_SAFE_INTEGER
    return aOrd - bOrd || a.dispatchId.localeCompare(b.dispatchId)
  })

  const principalCount = principalHtml ? 1 : 0

  // Execuções presentes em `usage.dispatches` mas ausentes de `timelineNodes` (ex.: worker
  // `stop_unknown` sem `completed_at`, que não entra no timeline) também precisam aparecer;
  // deduplica pelos dispatchIds já representados nos nós do timeline.
  const timelineDispatchIds = new Set(
    workerNodes.map((node) => (node.dispatchId ?? '').trim().toLowerCase()).filter(Boolean)
  )
  const usageOnlyDispatches = Object.entries(dispatchUsages)
    .filter(([dispatchId]) => {
      const id = dispatchId.trim().toLowerCase()
      return Boolean(id) && !timelineDispatchIds.has(id)
    })
    .sort((a, b) => {
      const aMs = typeof a[1]?.dispatchedAtMs === 'number' ? a[1].dispatchedAtMs : 0
      const bMs = typeof b[1]?.dispatchedAtMs === 'number' ? b[1].dispatchedAtMs : 0
      return bMs - aMs || a[0].localeCompare(b[0])
    })
  const usageOnlyMap = new Map(usageOnlyDispatches)

  if (workerNodes.length === 0) {
    const fallbackIds = item.linkedDispatches.filter(Boolean).slice().reverse()
    const fallbackSeen = new Set(fallbackIds.map((id) => id.trim().toLowerCase()))
    for (const [dispatchId] of usageOnlyDispatches) {
      const key = dispatchId.trim().toLowerCase()
      if (fallbackSeen.has(key)) continue
      fallbackSeen.add(key)
      fallbackIds.push(dispatchId)
    }
    const visibleFallbackIds = fallbackIds.filter((dispatchId) => !isClaimed(dispatchId))
    for (const entry of insightOnlyEntries) {
      const key = entry.dispatchId.trim().toLowerCase()
      if (fallbackSeen.has(key)) continue
      fallbackSeen.add(key)
      visibleFallbackIds.push(entry.dispatchId)
    }
    if (visibleFallbackIds.length === 0 && nestedWorkerCount === 0) {
      if (!principalHtml && !handoffHtml) {
        return '<div class="exec-empty muted">Nenhuma execução registrada ainda</div>'
      }
      return `<div class="block exec-block" data-dom-key="exec-block:${esc(item.number)}">
      ${executionHeadHtml({ workers: 0, principal: principalCount, handoffs: handoffCount })}
      ${summaryHtml}
      <div class="exec-list">${handoffHtml}${principalHtml}</div>
    </div>`
    }
    const rows = visibleFallbackIds
      .map((dispatchId) => {
        const usage = dispatchUsages[dispatchId] ?? usageOnlyMap.get(dispatchId) ?? findUsage(dispatchId)
        return renderWorkerRow(
          {
            dispatchId,
            usage,
            insight: insightWorkerFor(dispatchId)
          },
          false
        )
      })
      .join('')
    const executionCount = visibleFallbackIds.length + nestedWorkerCount
    return `<div class="block exec-block" data-dom-key="exec-block:${esc(item.number)}">
      ${executionHeadHtml({ workers: executionCount, principal: principalCount, handoffs: handoffCount })}
      ${summaryHtml}
      <div class="exec-list">${rows}${handoffHtml}${principalHtml}</div>
    </div>`
  }
  const visibleWorkerNodes = workerNodes.filter((node) => !isClaimed(node.dispatchId ?? ''))
  const rows = visibleWorkerNodes
    .map((node) => {
      const dispatchId = node.dispatchId ?? ''
      return renderWorkerRow(
        {
          dispatchId,
          node,
          usage: dispatchUsages[dispatchId],
          insight: insightWorkerFor(dispatchId)
        },
        false
      )
    })
    .join('')
  const visibleUsageOnly = usageOnlyDispatches.filter(([dispatchId]) => !isClaimed(dispatchId))
  const usageOnlyRows = visibleUsageOnly
    .map(([dispatchId, dispatchUsage]) =>
      renderWorkerRow(
        { dispatchId, usage: dispatchUsage, insight: insightWorkerFor(dispatchId) },
        false
      )
    )
    .join('')
  const insightOnlyRows = insightOnlyEntries
    .map((entry) => renderWorkerRow(entry, false))
    .join('')
  const executionCount =
    visibleWorkerNodes.length + visibleUsageOnly.length + insightOnlyEntries.length + nestedWorkerCount
  return `<div class="block exec-block" data-dom-key="exec-block:${esc(item.number)}">
    ${executionHeadHtml({ workers: executionCount, principal: principalCount, handoffs: handoffCount })}
    ${summaryHtml}
    <div class="exec-list">${rows}${usageOnlyRows}${insightOnlyRows}${handoffHtml}${principalHtml}</div>
  </div>`
}

function drawerFooter(item: TaskFlowItem): string {
  const stamps = formatBrasiliaFooterStamps(item.createdAtMs, item.updatedAtMs)
  const dispatchId = latestDispatchIdOf(item)
  const command = dispatchId ? `orca orchestration worker-show --dispatch ${dispatchId}` : ''
  const copyButton = command
    ? `<button type="button" class="ghost-btn" data-copy-command="${esc(command)}" title="Copiar ${esc(command)}">⎘ Copiar worker-show</button>`
    : ''
  return `<div class="drawer-footer" data-dom-key="drawer-footer"><span class="drawer-stamps">${esc(stamps)}</span>${copyButton}</div>`
}

interface DrawerFlowBotRef {
  botId?: string
  botName?: string
  folder?: string
  hostId?: string
  avatar?: AvatarSource
  accentHex?: string
}

function drawerFlowBotRef(ref: DrawerFlowBotRef | undefined): DrawerFlowBotRef | undefined {
  if (!ref) return undefined
  const botId = (ref.botId ?? '').trim()
  const botName = (ref.botName ?? '').trim()
  const folder = (ref.folder ?? '').trim()
  if (!botId && !botName && !folder) return undefined
  const matched = findBotByIdentity(snapshot?.bots ?? [], botId || undefined, botName || undefined)
  const key = matched?.id || botId || botName || folder
  const hostId = matched?.hostId ?? ref.hostId
  return {
    ...(matched?.id || botId ? { botId: matched?.id ?? botId } : {}),
    ...(matched?.name || botName ? { botName: matched?.name ?? botName } : {}),
    ...(matched?.folder || folder ? { folder: matched?.folder ?? folder } : {}),
    ...(hostId ? { hostId } : {}),
    avatar: matched?.avatar ?? ref.avatar ?? { kind: 'asset', src: mascotAssetFor(key) },
    accentHex: matched?.accentHex ?? ref.accentHex ?? deterministicAccentFor(key)
  }
}

function flowBotsSame(a: DrawerFlowBotRef, b: DrawerFlowBotRef): boolean {
  const tokensA = [a.botId, a.botName, a.folder]
    .map((value) => (value ?? '').trim().toLowerCase())
    .filter(Boolean)
  const tokensB = new Set(
    [b.botId, b.botName, b.folder]
      .map((value) => (value ?? '').trim().toLowerCase())
      .filter(Boolean)
  )
  return tokensA.some((token) => tokensB.has(token))
}

function drawerFlowFor(
  item: TaskFlowItem,
  insights: ItemInsights | undefined
): { owner: DrawerFlowBotRef; executor: DrawerFlowBotRef } | undefined {
  const base = resolveItemFlowBots(item, snapshot?.bots ?? [])
  const insightFlow = insights?.flow
  let owner = drawerFlowBotRef(
    base.owner
      ? {
          botId: base.owner.botId,
          botName: base.owner.botName,
          folder: base.owner.folder,
          hostId: base.owner.hostId,
          avatar: base.owner.avatar,
          accentHex: base.owner.accentHex
        }
      : undefined
  )
  let executor = drawerFlowBotRef(
    base.executor
      ? {
          botId: base.executor.botId,
          botName: base.executor.botName,
          folder: base.executor.folder,
          hostId: base.executor.hostId,
          avatar: base.executor.avatar,
          accentHex: base.executor.accentHex
        }
      : undefined
  )
  if (!owner && insightFlow && (insightFlow.ownerBotId || insightFlow.ownerBotName)) {
    owner = drawerFlowBotRef({
      botId: insightFlow.ownerBotId,
      botName: insightFlow.ownerBotName,
      folder: insightFlow.ownerBotFolder
    })
  }
  if (
    !executor &&
    insightFlow?.hasHandoff === true &&
    (insightFlow.executorBotId || insightFlow.executorBotName)
  ) {
    executor = drawerFlowBotRef({
      botId: insightFlow.executorBotId,
      botName: insightFlow.executorBotName,
      folder: insightFlow.executorBotFolder
    })
  }
  if (!owner || !executor || flowBotsSame(owner, executor)) return undefined
  return { owner, executor }
}

function drawerFlowBotHtml(ref: DrawerFlowBotRef, role: string, str: PanelStrings): string {
  const name = ref.botName || ref.botId || '—'
  const avatar = avatarHtml(
    ref.avatar ?? { kind: 'asset', src: mascotAssetFor(name) },
    ref.accentHex ?? deterministicAccentFor(name),
    name,
    'xs'
  )
  return `<span class="drawer-flow-bot" title="${esc(`${role} · ${name}`)}">${avatar}<span class="drawer-flow-name">${esc(name)}</span></span>`
}

function drawerFlowRowHtml(
  item: TaskFlowItem,
  insights: ItemInsights | undefined,
  str: PanelStrings
): string {
  const flow = drawerFlowFor(item, insights)
  if (!flow) return ''
  return propRow(
    'flow',
    str.drawerFlowLabel,
    `<span class="drawer-flow" data-dom-key="drawer-flow">${drawerFlowBotHtml(flow.owner, str.drawerFlowOwner, str)}<span class="next-arrow" aria-hidden="true">→</span>${drawerFlowBotHtml(flow.executor, str.drawerFlowExecutor, str)}</span>`
  )
}

function drawerCollapseToggleLabel(expanded: boolean, str: PanelStrings): string {
  return `${expanded ? '▾' : '▸'} ${expanded ? str.drawerCollapse : str.drawerExpand}`
}

function drawerDoneBlockHtml(
  item: TaskFlowItem,
  str: PanelStrings,
  expanded: boolean,
  nextStepText: string,
  fullNextStepText: string,
  doneMeansText: string
): string {
  const summarySource = doneMeansText || nextStepText || fullNextStepText
  const summaryPlain = formatInlinePlain(
    formatUtcTimesToBrasilia(summarySource, item.updatedAtMs)
  )
    .replace(/\s+/g, ' ')
    .trim()
  if (!summaryPlain && !nextStepText && !doneMeansText) return ''
  const summaryShort =
    summaryPlain.length > 220 ? `${summaryPlain.slice(0, 219).trimEnd()}…` : summaryPlain
  const toggleLabel = drawerCollapseToggleLabel(expanded, str)
  const nextHtml = nextStepText
    ? `<div class="drawer-next-inner" data-dom-key="drawer-next" title="${esc(fullNextStepText)}"><span class="k">${esc(str.drawerNextStepTitle)}</span>${renderNextStepFlow(nextStepText)}</div>`
    : ''
  const doneHtml = doneMeansText
    ? `<div class="drawer-done-criteria" data-dom-key="drawer-done-criteria">${renderDoneMeans(doneMeansText, item.status)}</div>`
    : ''
  return `<div class="block done-block drawer-done${expanded ? ' is-expanded' : ' is-collapsed'}" data-dom-key="drawer-done" data-drawer-done-state="${expanded ? 'expanded' : 'collapsed'}">
    <div class="drawer-done-head">
      <span class="k drawer-done-title">${esc(str.drawerDoneTitle)}</span>
      <button type="button" class="drawer-collapse-toggle" data-toggle-drawer-done="1" aria-expanded="${expanded ? 'true' : 'false'}" aria-label="${esc(toggleLabel)}" title="${esc(toggleLabel)}">${esc(toggleLabel)}</button>
    </div>
    <p class="drawer-done-summary" title="${esc(summaryPlain)}">${esc(summaryShort)}</p>
    <div class="drawer-done-body" data-dom-key="drawer-done-body"${expanded ? '' : ' hidden'}>${nextHtml}${doneHtml}</div>
  </div>`
}

function drawerInsightExecutionState(worker: ItemInsightWorker): {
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

function dispatchNodeFor(item: TaskFlowItem, dispatchId: string): ItemTimelineNode | undefined {
  return (item.timelineNodes ?? []).find(
    (node) => node.kind === 'worker' && node.dispatchId === dispatchId
  )
}

function renderDrawer(): void {
  if (!snapshot || (selectedItem === null && selectedDoneItem === null)) {
    drawer.hidden = true
    backdrop.hidden = true
    return
  }
  const activeItem =
    selectedItem === null
      ? undefined
      : snapshot.items.find(
          (candidate) => itemOpenKey(candidate, snapshot) === selectedItem
        )
  const doneItem = activeItem ? null : selectedDoneItem
  const item = doneItem
    ? doneHistoryItemToDrawerItem(doneItem, snapshot.bots)
    : activeItem
      ? effectiveItem(activeItem, snapshot)
      : undefined
  if (!item) {
    closeDrawer()
    return
  }
  const drawerBacklogDecision = !doneItem && activeItem ? backlogDecisionOfItem(activeItem, snapshot) : null
  const str = panelStrings(snapshot)
  const drawerKey = currentDrawerItemKey()
  const freshInsights = freshDrawerInsights(item)
  const doneExpanded = expandedDrawerDone.has(drawerKey)
  const doneCloseNote = doneItem ? (doneItem.closeNote ?? item.closeNote ?? '').trim() : ''
  const hasRealDoneDescription = Boolean(
    (doneItem?.fullDescription ?? doneItem?.description ?? '').trim()
  )
  const bot = snapshot.bots.find((candidate) => candidate.id === item.ownerBotId)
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
        itemOpenKey(item, snapshot),
        drawerBacklogDecision?.inBacklog === true,
        'mini-btn drawer-backlog-btn inspector-menu-item'
      )
    : ''
  const backlogMenu = !doneItem
    ? `<div class="inspector-menu-wrap" data-dom-key="drawer-menu-wrap"><button type="button" class="mini-btn inspector-menu-toggle" data-toggle-drawer-menu="1" aria-haspopup="menu" aria-expanded="${drawerMenuOpen ? 'true' : 'false'}" title="Mais ações do item" aria-label="Mais ações do item">⋯</button><div class="inspector-menu" role="menu" data-dom-key="drawer-menu"${drawerMenuOpen ? '' : ' hidden'}>${backlogButton}</div></div>`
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
            openWorkerReport?.dispatchId === id &&
            openWorkerReport.itemKey === currentDrawerItemKey()
          return `<span class="chip-group" data-dom-key="dispatch-chip:${esc(id)}"><button type="button" class="chip-cmd" data-toggle-worker-report="${esc(id)}" aria-expanded="${reportOpen ? 'true' : 'false'}" data-dispatch-id="${esc(id)}" title="Abrir relatório final de ${esc(label)} (${esc(id)})">${esc(label)}</button>${copyButton}</span>`
        })
        .join('')}</span>`
    : '<span class="muted">—</span>'
  const prLabel = prLabelForItem(item)
  const checksNote = item.linkedPrChecks
    ? ` <span class="prop-note" title="${esc(item.linkedPrChecks)}">checks: ${esc(translatePrChecks(item.linkedPrChecks))}</span>`
    : ''
  const checksUrl = prChecksUrlFor(item.linkedPrUrl)
  const prCiContext = buildPrCiContext(snapshot.bots, snapshot.items)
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
    drawer,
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
        ${propRow('status', 'Status', `${statusPill(item.status)} ${flowStepperHtml(item, snapshot.stageLabels)}`)}
        ${propRow('stage', 'Estágio', `<span class="pill stage-pill" title="${esc(stageLongLabel(item.currentStage, snapshot.stageLabels))}">${esc(stageLongLabel(item.currentStage, snapshot.stageLabels))}</span>`)}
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
        descriptionExpanded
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
  if (activePanelLocale(snapshot) === 'en') translatePanelDomToEnglish(drawer)
  drawer.hidden = false
  backdrop.hidden = false
}

function closeDrawer(): void {
  const closingKey = currentDrawerItemKey()
  if (closingKey) {
    expandedDrawerDone.delete(closingKey)
    expandedDrawerAudit.delete(closingKey)
  }
  selectedItem = null
  selectedDoneItem = null
  openWorkerReport = null
  resetItemInsightsLoading()
  itemInsightsCache.clear()
  descriptionExpanded = false
  drawerMenuOpen = false
  drawer.hidden = true
  backdrop.hidden = true
}

/** Card de onboarding exibido quando 0 bots são descobertos no ambiente local. */
function emptyOnboardingCard(snap: TelemetrySnapshot): string {
  const str = panelStrings(snap)
  const paired = snap.pairedServers ?? []
  const pairedButtons = paired
    .map((server) => {
      const busy = activatingPairedServer === server.selector
      return `<button type="button" class="mini-btn onboarding-paired-btn" data-activate-paired="${esc(server.selector)}" data-paired-name="${esc(server.name)}" ${busy ? 'disabled' : ''}>🌐 ${esc(str.emptyStep2Activate(server.name))}</button>`
    })
    .join('')
  const step2Body =
    paired.length > 0
      ? `<p class="onboarding-desc">${esc(str.emptyStep2DescPaired)}</p><div class="onboarding-actions">${pairedButtons}<button type="button" class="mini-btn" data-refresh="1">↻ ${esc(str.emptyStep2Reload)}</button></div>`
      : `<p class="onboarding-desc">${esc(str.emptyStep2DescReload)}</p><div class="onboarding-actions"><button type="button" class="mini-btn" data-refresh="1">↻ ${esc(str.emptyStep2Reload)}</button></div>`

  return `
    <div class="panel-box onboarding-card" data-dom-key="onboarding" data-empty-onboarding="1" role="region" aria-label="${esc(str.emptyTitle)}">
      <div class="onboarding-head">
        <h2 class="onboarding-title">${esc(str.emptyTitle)}</h2>
        <p class="onboarding-sub">${esc(str.emptySubtitle)}</p>
      </div>
      <div class="onboarding-grid">
        <div class="onboarding-step">
          <div class="onboarding-step-title">${esc(str.emptyStep1Title)}</div>
          <p class="onboarding-desc">${esc(str.emptyStep1Desc)}</p>
          <code class="onboarding-cmd" title="${esc(STARTER_TEAM_LEAD_COMMAND)}">${esc(STARTER_TEAM_LEAD_COMMAND)}</code>
          <div class="onboarding-actions">
            <button type="button" class="mini-btn onboarding-primary" data-copy-command="${esc(STARTER_TEAM_LEAD_COMMAND)}">⎘ ${esc(str.emptyStep1Copy)}</button>
          </div>
        </div>
        <div class="onboarding-step">
          <div class="onboarding-step-title">${esc(str.emptyStep2Title)}</div>
          ${step2Body}
        </div>
      </div>
    </div>`
}

async function activatePairedServer(selector: string, name: string): Promise<void> {
  if (!selector || activatingPairedServer) return
  const str = panelStrings(snapshot)
  activatingPairedServer = selector
  render()
  try {
    const result = await orca.plugin.request('settings:activate-paired-server', { selector })
    if (!result.ok) {
      showToast(str.emptyPairedFailed(result.error ?? 'error'))
      return
    }
    showToast(str.emptyPairedActivated(name || selector))
    await manualRefresh()
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    showToast(str.emptyPairedFailed(msg))
  } finally {
    activatingPairedServer = null
    render()
  }
}

let toastEl: HTMLElement | null = null
let toastTimer: ReturnType<typeof setTimeout> | null = null

function hideToast(): void {
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = null
  if (toastEl) {
    toastEl.remove()
    toastEl = null
  }
}

function showToast(message: string, fallbackCommand?: string): void {
  hideToast()
  const el = document.createElement('div')
  el.className = 'action-toast'
  const copy = fallbackCommand
    ? `<button class="mini-btn" data-copy-command="${esc(fallbackCommand)}">Copiar comando</button>`
    : ''
  const code = fallbackCommand ? `<code>${esc(fallbackCommand)}</code>` : ''
  el.innerHTML = `<div>${esc(message)}</div>${code}<div class="toast-actions">${copy}<button class="mini-btn" data-dismiss-toast="1">Fechar</button></div>`
  el.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-copy-command],[data-dismiss-toast]'
    )
    if (!button) return
    if (button.dataset.copyCommand) void copyCommand(button.dataset.copyCommand)
    else hideToast()
  })
  document.body.appendChild(el)
  toastEl = el
  toastTimer = setTimeout(hideToast, 12000)
}

/** Feedback transitório no próprio botão, sem popover sobreposto. */
function setControlOpening(control: HTMLElement, opening: boolean): void {
  if (opening) {
    if (control.dataset.opening === '1') return
    control.dataset.opening = '1'
    control.dataset.idleLabel = control.textContent ?? ''
    if (control.firstElementChild) control.dataset.idleHtml = control.innerHTML
    control.setAttribute('aria-busy', 'true')
    control.classList.add('is-opening')
    if ('disabled' in control) (control as HTMLButtonElement).disabled = true
    control.textContent = 'Abrindo…'
    return
  }
  if (control.dataset.opening !== '1') return
  control.dataset.opening = ''
  control.removeAttribute('aria-busy')
  control.classList.remove('is-opening')
  if ('disabled' in control) (control as HTMLButtonElement).disabled = false
  if (control.dataset.idleHtml !== undefined) {
    control.innerHTML = control.dataset.idleHtml
    delete control.dataset.idleHtml
    return
  }
  if (control.dataset.idleLabel !== undefined) control.textContent = control.dataset.idleLabel
}

async function runOpenBot(target: HTMLElement): Promise<void> {
  const botId = target.dataset.openBot ?? ''
  if (!botId || target.dataset.opening === '1') return
  setControlOpening(target, true)
  try {
    const result = await orca.plugin.request('action:open-bot', {
      botId,
      botName: target.dataset.botName ?? '',
      folder: target.dataset.botFolder ?? null,
      chatId: target.dataset.chatId ?? null,
      hostId: target.dataset.hostId ?? null
    })
    if (!result.ok) {
      const feedback = openFailureFeedback('bot', result)
      showToast(feedback.message, feedback.command)
    }
  } catch (error) {
    showToast(openErrorFeedback('bot', error).message)
  } finally {
    setControlOpening(target, false)
  }
}

async function runOpenWorkspace(target: HTMLElement): Promise<void> {
  const workspaceId = target.dataset.openWorkspace ?? target.dataset.openWorkerWorkspace ?? ''
  if (!workspaceId) {
    showToast('Este item não tem workspace vinculado para abrir.')
    return
  }
  if (target.dataset.opening === '1') return
  setControlOpening(target, true)
  try {
    const result = await orca.plugin.request('action:open-workspace', {
      workspaceId,
      identityKey: target.dataset.workspaceIdentity || null,
      branch: target.dataset.workspaceBranch || null,
      hostId: target.dataset.workspaceHost || null
    })
    if (!result.ok) {
      const feedback = openFailureFeedback('workspace', result)
      showToast(feedback.message, feedback.command)
    } else {
      const dispatchId = target.dataset.openDispatch ?? ''
      if (target.dataset.openExecState === 'ended' && dispatchId) {
        showToast(workspaceEndedExecutionNotice(dispatchId))
      }
    }
  } catch (error) {
    showToast(openErrorFeedback('workspace', error).message)
  } finally {
    setControlOpening(target, false)
  }
}

async function loadTerminalPeek(
  workspaceIdRaw: string,
  hostIdRaw?: string | null
): Promise<void> {
  const workspaceId = (workspaceIdRaw ?? '').trim()
  if (!workspaceId) return
  const reqSeq = (terminalPeekReqSeq.get(workspaceId) ?? 0) + 1
  terminalPeekReqSeq.set(workspaceId, reqSeq)
  const existing = openTerminalPeeks.get(workspaceId)
  const hostId = (hostIdRaw ?? existing?.hostId ?? '').trim()
  openTerminalPeeks.set(workspaceId, {
    workspaceId,
    hostId: hostId || null,
    loading: true,
    result: existing?.result ?? null
  })
  render()
  try {
    const result = await orca.plugin.request('action:terminal-peek', { workspaceId, hostId: hostId || null })
    if (terminalPeekReqSeq.get(workspaceId) !== reqSeq || !openTerminalPeeks.has(workspaceId)) return
    openTerminalPeeks.set(workspaceId, {
      workspaceId,
      hostId: hostId || null,
      loading: false,
      result
    })
  } catch (error) {
    if (terminalPeekReqSeq.get(workspaceId) !== reqSeq || !openTerminalPeeks.has(workspaceId)) return
    const message = error instanceof Error ? error.message : String(error)
    const capabilityDenied = isTerminalCapabilityError(error)
    openTerminalPeeks.set(workspaceId, {
      workspaceId,
      hostId: hostId || null,
      loading: false,
      result: {
        ok: false,
        lines: [],
        capturedAtMs: Date.now(),
        ...(capabilityDenied
          ? { capabilityDenied: true, error: 'Leitura de terminal indisponível neste Orca.' }
          : { error: message })
      }
    })
  }
  render()
}

async function focusTerminal(
  terminalId: string,
  workspaceId: string,
  hostId: string | null
): Promise<void> {
  if (!terminalId) return
  const str = panelStrings(snapshot)
  try {
    const res = await orca.plugin.request('action:terminal-focus', { terminalId, workspaceId, hostId })
    if (!res.ok) {
      showToast(str.terminalFocusFailed(res.error ?? 'erro'))
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    showToast(str.terminalFocusFailed(message))
  }
}

async function loadDoneHistory(force = false): Promise<void> {
  if (!snapshot) return
  const requestedWindow = doneHistoryWindow
  if (!force && doneHistoryLoadedWindow === requestedWindow && !doneHistoryError) {
    render()
    return
  }
  doneHistorySeq += 1
  const seq = doneHistorySeq
  doneHistoryLoading = true
  doneHistoryError = null
  if (doneHistoryLoadedWindow !== requestedWindow) {
    doneHistoryItems = []
    doneHistoryTruncated = false
  }
  render()
  try {
    const result = await orca.plugin.request('action:items-history', {
      window: requestedWindow,
      force
    })
    if (seq !== doneHistorySeq) return
    doneHistoryLoading = false
    if (!result || result.ok === false) {
      doneHistoryError = result?.error ?? 'erro ao carregar finalizados'
      render()
      return
    }
    doneHistoryItems = Array.isArray(result.items) ? result.items : []
    doneHistoryTruncated = result.truncated === true
    doneHistoryLoadedWindow = requestedWindow
    render()
  } catch (error) {
    if (seq !== doneHistorySeq) return
    doneHistoryLoading = false
    doneHistoryError = error instanceof Error ? error.message : String(error)
    render()
  }
}

async function snoozeAlerts(minutes: number): Promise<void> {
  try {
    const result = await orca.plugin.request('action:alerts-snooze', { minutes })
    if (snapshot?.alertsState) {
      snapshot.alertsState.snoozedUntilMs = result?.snoozedUntilMs ?? null
    }
    render()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    showToast(`Falha ao atualizar alertas: ${message}`)
  }
}

function closeTerminalPeek(workspaceId: string): void {
  const id = (workspaceId ?? '').trim()
  if (!id) return
  terminalPeekReqSeq.set(id, (terminalPeekReqSeq.get(id) ?? 0) + 1)
  openTerminalPeeks.delete(id)
  render()
}

async function saveExportFile(
  filename: string,
  mimeType: string,
  data: string
): Promise<'saved' | 'cancelled' | 'unavailable' | 'failed'> {
  try {
    if (typeof orca === 'undefined' || typeof orca.files?.saveAs !== 'function') {
      return 'unavailable'
    }
    const result = await orca.files?.saveAs({
      suggestedName: filename,
      mimeType,
      data
    })
    if (!result) return 'unavailable'
    return result.status === 'saved' ? 'saved' : 'cancelled'
  } catch {
    return 'failed'
  }
}

async function exportDiagnosticsJson(): Promise<void> {
  const snap = snapshot
  if (!snap) return
  const str = panelStrings(snap)
  const data = buildSanitizedDiagnosticsJson(snap, sysMeasureResult)
  const outcome = await saveExportFile(
    'team-flow-diagnostics.json',
    'application/json',
    data
  )
  if (outcome === 'saved') showToast(str.diagExported)
  else if (outcome === 'cancelled') showToast(str.exportCancelled)
  else if (outcome === 'unavailable') showToast(str.exportUnavailable)
  else showToast(str.exportFailed)
}

async function resetBridgeCache(): Promise<void> {
  const str = panelStrings(snapshot)
  try {
    const next = await orca.plugin.request('bridge:reset-cache')
    if (isSnapshotPayload(next)) {
      applyIncomingSnapshot(next)
    }
    diagPopoverOpen = false
    render()
    showToast(str.bridgeCacheReset)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    showToast(str.bridgeCacheResetFailed(message))
  }
}

/** Fallback síncrono de cópia: `<textarea>` fora da tela + `execCommand('copy')`. */
function legacyCopy(command: string): boolean {
  try {
    const textarea = document.createElement('textarea')
    textarea.value = command
    textarea.setAttribute('readonly', 'readonly')
    textarea.style.position = 'fixed'
    textarea.style.top = '0'
    textarea.style.left = '-9999px'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    const selection = document.getSelection()
    const previous = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    textarea.select()
    textarea.setSelectionRange(0, command.length)
    const ok = document.execCommand('copy')
    textarea.remove()
    if (previous && selection) {
      selection.removeAllRanges()
      selection.addRange(previous)
    }
    return ok
  } catch {
    return false
  }
}

/** Copia com `navigator.clipboard` e cai no fallback do iframe (sandbox bloqueia a API). */
async function copyCommand(command: string): Promise<void> {
  if (!command) return
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(command)
      showToast('Comando copiado.')
      return
    }
  } catch {
    // Sandbox do iframe pode rejeitar a Clipboard API; tenta o fallback abaixo.
  }
  if (legacyCopy(command)) {
    showToast('Comando copiado.')
    return
  }
  showToast('Não foi possível copiar; selecione o comando abaixo.', command)
}

/** Só abre links externos http(s); outros esquemas são bloqueados com aviso. */
async function copyTechnicalIdText(value: string): Promise<boolean> {
  if (!value) return false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // Sandbox do iframe pode rejeitar a Clipboard API; tenta o fallback abaixo.
  }
  return legacyCopy(value)
}

/** Copia o ID tecnico (`ctx_...`) real sem trocar chaves internas; feedback breve no proprio botao. */
async function copyTechnicalId(control: HTMLElement, dispatchId: string): Promise<void> {
  if (!dispatchId) return
  const copied = await copyTechnicalIdText(dispatchId)
  if (!copied) {
    showToast('Não foi possível copiar o ID técnico.', dispatchId)
    return
  }
  if (control.dataset.copyBusy === '1') return
  control.dataset.copyBusy = '1'
  const idleLabel = control.textContent ?? '⧉'
  control.textContent = '✓'
  control.classList.add('is-copied')
  setTimeout(() => {
    if (control.textContent === '✓') control.textContent = idleLabel
    control.classList.remove('is-copied')
    control.dataset.copyBusy = ''
  }, 1100)
}

function openExternalUrl(url: string | null | undefined): void {
  const target = (url ?? '').trim()
  if (!/^https?:\/\//i.test(target)) {
    showToast('Link externo bloqueado: apenas endereços http(s) são permitidos.')
    return
  }
  void orca.host.call('shell.openExternal', { url: target }).catch(() => undefined)
}

function handleImageError(event: Event): void {
  const img = event.target
  if (img instanceof HTMLImageElement) {
    const parent = img.parentElement
    if (parent && parent.dataset.fallback) {
      parent.textContent = parent.dataset.fallback
    } else {
      img.remove()
    }
  }
}

root.addEventListener('error', handleImageError, true)
drawer.addEventListener('error', handleImageError, true)

const DRAG_START_BLOCK_SELECTOR =
  'button, a, input, select, textarea, code, .thread-body, [data-open-item], [data-open-bot], [data-open-workspace], [data-open-worker-workspace], [data-toggle-thread]'

function resetBotCardDraggable(): void {
  dragArmState = resetBotDragArmState(
    root.querySelectorAll<HTMLElement>('.bot-card[data-bot-card]'),
    dragArmState
  )
}

function updateDragOriginAndArm(event: Event): void {
  const el = event.target as HTMLElement | null
  dragOriginBlocked = Boolean(el?.closest(DRAG_START_BLOCK_SELECTOR)) || botOrderMode !== 'manual'
  resetBotCardDraggable()
  dragArmState = armBotCardFromTarget(event.target, botOrderMode !== 'manual')
}

function clearDragClasses(): void {
  currentDropTargetId = null
  for (const el of root.querySelectorAll('.bot-card.dragging, .bot-card.drop-target, .bot-card.drop-before, .bot-card.drop-after')) {
    el.classList.remove('dragging', 'drop-target', 'drop-before', 'drop-after')
  }
}

function orderedAllBotIds(): string[] {
  if (!snapshot) return []
  return applyBotOrder(snapshot.bots, customBotOrder).map((bot) => bot.id)
}

root.addEventListener('pointerdown', updateDragOriginAndArm)
root.addEventListener('mousedown', updateDragOriginAndArm)
for (const releaseEvent of ['mouseup', 'pointerup', 'pointercancel'] as const) {
  document.addEventListener(releaseEvent, resetBotCardDraggable)
}

root.addEventListener('dragstart', (event) => {
  const target = event.target as HTMLElement | null
  const card = target?.closest<HTMLElement>('.bot-card[data-bot-card]')
  if (!card) return
  const botId = card.dataset.botCard ?? ''
  const blocked =
    dragOriginBlocked ||
    botOrderMode !== 'manual' ||
    Boolean(target?.closest(DRAG_START_BLOCK_SELECTOR))
  if (
    !canStartBotDrag(
      card as unknown as BotDragCardLike,
      dragArmState,
      botId,
      blocked
    )
  ) {
    event.preventDefault()
    resetBotCardDraggable()
    return
  }
  draggingBotId = botId
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', botId)
  }
  requestAnimationFrame(() => {
    if (draggingBotId === botId) card.classList.add('dragging')
  })
})

root.addEventListener('dragover', (event) => {
  if (!draggingBotId) return
  const targetCard = (event.target as HTMLElement | null)?.closest<HTMLElement>(
    '.bot-card[data-bot-card]'
  )
  const targetId = targetCard?.dataset.botCard ?? ''
  if (!targetCard || !targetId || targetId === draggingBotId) {
    if (currentDropTargetId !== null) {
      currentDropTargetId = null
      for (const el of root.querySelectorAll('.bot-card.drop-target, .bot-card.drop-before, .bot-card.drop-after')) {
        el.classList.remove('drop-target', 'drop-before', 'drop-after')
      }
    }
    return
  }
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  if (currentDropTargetId === targetId) return
  for (const el of root.querySelectorAll('.bot-card.drop-target, .bot-card.drop-before, .bot-card.drop-after')) {
    el.classList.remove('drop-target', 'drop-before', 'drop-after')
  }
  currentDropTargetId = targetId
  const side = resolveDropSide(orderedAllBotIds(), draggingBotId, targetId)
  targetCard.classList.add('drop-target')
  if (side) targetCard.classList.add(`drop-${side}`)
})

root.addEventListener('drop', (event) => {
  if (botOrderMode !== 'manual') {
    draggingBotId = null
    dragOriginBlocked = false
    resetBotCardDraggable()
    clearDragClasses()
    return
  }
  if (!draggingBotId && !event.dataTransfer?.getData('text/plain')) return
  const targetCard = (event.target as HTMLElement | null)?.closest<HTMLElement>(
    '.bot-card[data-bot-card]'
  )
  const targetId = targetCard?.dataset.botCard ?? ''
  const draggedId = draggingBotId ?? event.dataTransfer?.getData('text/plain') ?? ''
  event.preventDefault()
  draggingBotId = null
  dragOriginBlocked = false
  resetBotCardDraggable()
  clearDragClasses()
  if (!snapshot || !draggedId || !targetId || draggedId === targetId) return
  customBotOrder = reorderBotIds(orderedAllBotIds(), draggedId, targetId)
  saveBotOrder(customBotOrder, undefined, botOrderMode)
  lastDragEndAt = Date.now()
  if (pendingSnapshot) {
    snapshot = pendingSnapshot
    pendingSnapshot = null
  }
  render()
})

root.addEventListener('dragend', () => {
  draggingBotId = null
  dragOriginBlocked = false
  resetBotCardDraggable()
  lastDragEndAt = Date.now()
  clearDragClasses()
  if (pendingSnapshot) {
    snapshot = pendingSnapshot
    pendingSnapshot = null
    render()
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
  if (kanbanMenuOpenKey === null) return
  if (closestElementFromTarget(target, '.kb-menu-wrap')) return
  kanbanMenuOpenKey = null
  render()
}

/** Hover na pílula de handoff destaca os dois cards de bot envolvidos (origem e destino). */
function updateHandoffHighlight(target: EventTarget | null): void {
  const pill = closestElementFromTarget(target, '[data-handoff-from]')
  const related = handoffRelatedBotIds({
    fromBotId: pill?.dataset.handoffFrom ?? '',
    toBotId: pill?.dataset.handoffTo ?? ''
  })
  for (const card of root.querySelectorAll<HTMLElement>('.bot-card[data-bot-card]')) {
    const botId = card.dataset.botCard ?? ''
    card.classList.toggle('handoff-highlight', related.includes(botId))
  }
}

root.addEventListener('mouseover', (event) => updateHandoffHighlight(event.target))
root.addEventListener('mouseout', (event) =>
  updateHandoffHighlight((event as MouseEvent).relatedTarget ?? null)
)

root.addEventListener('keydown', (event) => {
  const key = (event as KeyboardEvent).key
  const isSpace = key === ' ' || key === 'Spacebar' || key === 'Space'
  if (key !== 'Enter' && !isSpace) return
  const diagToggle = closestElementFromTarget(event.target, '[data-toggle-diag]')
  if (diagToggle) {
    if (isSpace) event.preventDefault()
    diagPopoverOpen = !diagPopoverOpen
    render()
    return
  }
  const legendToggle = closestElementFromTarget(event.target, '[data-toggle-legend]')
  if (legendToggle) {
    if (isSpace) event.preventDefault()
    legendPopoverOpen = !legendPopoverOpen
    render()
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
  selectedItem = openItem
  selectedDoneItem = null
  openWorkerReport = null
  resetItemInsightsLoading()
  descriptionExpanded = false
  drawerMenuOpen = false
  renderDrawer()
})

const SYS_POPOVER_CLOSED = false

function closeSysPopover(): void {
  if (!sysPopoverOpen) return
  sysPopoverOpen = SYS_POPOVER_CLOSED
  render()
}

document.addEventListener('keydown', (event) => {
  if ((event as KeyboardEvent).key !== 'Escape') return
  if (drawerMenuOpen) {
    drawerMenuOpen = false
    renderDrawer()
    return
  }
  if (kanbanMenuOpenKey !== null) {
    kanbanMenuOpenKey = null
    render()
    return
  }
  const hadLegend = legendPopoverOpen
  const hadDiag = diagPopoverOpen
  if (legendPopoverOpen) legendPopoverOpen = false
  if (diagPopoverOpen) diagPopoverOpen = false
  if ((hadLegend || hadDiag) && !sysPopoverOpen) render()
  if (sysPopoverOpen) {
    closeSysPopover()
  }
  if (selectedItem !== null || selectedDoneItem !== null) closeDrawer()
})

document.addEventListener('click', (event) => {
  closeKanbanMenuIfOutside(event.target)
  if (!drawerMenuOpen) return
  const menuTarget = closestElementFromTarget(event.target, '.inspector-menu-wrap')
  if (menuTarget) return
  drawerMenuOpen = false
  renderDrawer()
})

document.addEventListener('click', (event) => {
  if (!sysPopoverOpen && !diagPopoverOpen && !legendPopoverOpen) return
  const sysTarget = closestElementFromTarget(
    event.target,
    '#tac-sys-popover, .sys-popover, [data-toggle-sys]'
  )
  const diagTarget = closestElementFromTarget(event.target, '.diag-popover, [data-toggle-diag]')
  const legendTarget = closestElementFromTarget(
    event.target,
    '.legend-popover, .legend, [data-toggle-legend], .leg-item, .leg-chip'
  )
  const closesSys = sysPopoverOpen && !sysTarget
  const closesDiag = diagPopoverOpen && !diagTarget
  const closesLegend = legendPopoverOpen && !legendTarget
  if (!closesSys && !closesDiag && !closesLegend) return
  if (closesSys) sysPopoverOpen = SYS_POPOVER_CLOSED
  if (closesDiag) diagPopoverOpen = false
  if (closesLegend) legendPopoverOpen = false
  render()
})

root.addEventListener('click', (event) => {
  const checklistToggle = closestElementFromTarget(event.target, '[data-task-checklist-toggle]')
  if (checklistToggle) {
    handleTaskChecklistToggle(checklistToggle, event)
    return
  }
  if (Date.now() - lastDragEndAt < 150) return
  const target = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-filter],[data-quick],[data-host-filter],[data-host-chip],[data-bot-filter],[data-clear-bot],[data-clear-state],[data-reset-bot-order],[data-bot-order-mode],[data-toggle-focus-mode],[data-toggle-idle-bot],[data-bot-chart-toggle],[data-thread-chart-toggle],[data-bot-home-collapse-toggle],[data-bot-recent-collapse-toggle],[data-bot-delegation-toggle],[data-toggle-empty-belt],[data-belt-backlog-shortcut],[data-select-bot],[data-refresh],[data-toggle-sys],[data-measure-mem],[data-open-item],[data-open-done-item],[data-open-external],[data-open-bot],[data-open-workspace],[data-open-worker-workspace],[data-copy-command],[data-copy-text],[data-copy-dispatch-id],[data-dismiss-toast],[data-toggle-thread],[data-activate-paired],[data-peek-terminal],[data-focus-terminal],[data-close-peek],[data-toggle-legend],[data-toggle-diag],[data-close-diag],[data-reset-bridge-cache],[data-export-diag],[data-items-tab],[data-pipe-view],[data-activity-filter],[data-toggle-activity],[data-toggle-tool-log],[data-history-window],[data-history-outcome],[data-refresh-history],[data-alerts-snooze],[data-backlog-action],[data-toggle-kb-menu],[data-kb-menu]'
  )
  if (!target) return
  if (target.dataset.backlogAction !== undefined) {
    handleBacklogActionTarget(target, event)
    return
  }
  if (target.dataset.toggleKbMenu !== undefined) {
    event.stopPropagation?.()
    const key = target.dataset.toggleKbMenu
    kanbanMenuOpenKey = kanbanMenuOpenKey === key ? null : key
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
    const state = workspaceId ? openTerminalPeeks.get(workspaceId) : undefined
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
  if (target.hasAttribute('data-toggle-legend')) {
    legendPopoverOpen = !legendPopoverOpen
    render()
    return
  }
  if (target.hasAttribute('data-toggle-focus-mode')) {
    focusMode = !focusMode
    saveFocusMode(focusMode)
    render()
    return
  }
  if (target.dataset.toggleIdleBot) {
    const botId = target.dataset.toggleIdleBot
    if (expandedIdleBots.has(botId)) expandedIdleBots.delete(botId)
    else expandedIdleBots.add(botId)
    render()
    return
  }
  if (target.dataset.botChartToggle) {
    const botId = target.dataset.botChartToggle
    if (expandedBotCharts.has(botId)) expandedBotCharts.delete(botId)
    else expandedBotCharts.add(botId)
    render()
    return
  }
  if (target.dataset.threadChartToggle) {
    const dispatchId = target.dataset.threadChartToggle
    if (expandedThreadCharts.has(dispatchId)) expandedThreadCharts.delete(dispatchId)
    else expandedThreadCharts.add(dispatchId)
    render()
    return
  }
  if (target.dataset.botHomeCollapseToggle) {
    const botId = target.dataset.botHomeCollapseToggle
    if (expandedIdleHomes.has(botId)) expandedIdleHomes.delete(botId)
    else expandedIdleHomes.add(botId)
    render()
    return
  }
  if (target.dataset.botRecentCollapseToggle) {
    const botId = target.dataset.botRecentCollapseToggle
    if (expandedBotRecent.has(botId)) expandedBotRecent.delete(botId)
    else expandedBotRecent.add(botId)
    render()
    return
  }
  if (target.dataset.botDelegationToggle) {
    const botId = target.dataset.botDelegationToggle
    if (expandedBotDelegations.has(botId)) expandedBotDelegations.delete(botId)
    else expandedBotDelegations.add(botId)
    render()
    return
  }
  if (target.hasAttribute('data-toggle-empty-belt')) {
    beltExpandedEmpty = !beltExpandedEmpty
    render()
    return
  }
  if (target.hasAttribute('data-belt-backlog-shortcut')) {
    itemsTab = 'backlog'
    beltExpandedEmpty = false
    kanbanMenuOpenKey = null
    render()
    return
  }
  if (target.hasAttribute('data-toggle-diag')) {
    diagPopoverOpen = !diagPopoverOpen
    render()
    return
  }
  if (target.hasAttribute('data-close-diag')) {
    diagPopoverOpen = false
    render()
    return
  }
  if (target.hasAttribute('data-reset-bridge-cache')) {
    void resetBridgeCache()
    return
  }
  if (target.hasAttribute('data-export-diag')) {
    void exportDiagnosticsJson()
    return
  }
  if (target.dataset.pipeView) {
    const rawView = target.dataset.pipeView
    const next: PipelineViewMode =
      rawView === 'kanban' ? 'kanban' : rawView === 'activity' ? 'activity' : 'list'
    if (next !== pipelineViewMode) {
      pipelineViewMode = next
      beltExpandedEmpty = false
      kanbanMenuOpenKey = null
      savePipelineViewMode(next)
      render()
    }
    return
  }
  if (target.dataset.activityFilter) {
    const next = normalizeActivityFilter(target.dataset.activityFilter)
    if (next !== activityFilter) {
      activityFilter = next
      saveActivityFilter(next)
      render()
    }
    return
  }
  if (target.dataset.toggleToolLog) {
    const key = target.dataset.toggleToolLog
    if (expandedToolLogs.has(key)) expandedToolLogs.delete(key)
    else expandedToolLogs.add(key)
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
    itemsTab = nextTab
    beltExpandedEmpty = false
    kanbanMenuOpenKey = null
    if (nextTab === 'completed' && doneHistoryLoadedWindow !== doneHistoryWindow) {
      void loadDoneHistory(false)
    } else {
      render()
    }
    return
  }
  if (target.dataset.historyWindow) {
    const nextWindow = target.dataset.historyWindow as DoneHistoryWindow
    if (nextWindow !== doneHistoryWindow) {
      doneHistoryWindow = nextWindow
      void loadDoneHistory(false)
    }
    return
  }
  if (target.dataset.historyOutcome) {
    const nextOutcome = target.dataset.historyOutcome as DoneHistoryOutcome
    doneHistoryOutcome = doneHistoryOutcome === nextOutcome ? 'all' : nextOutcome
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
    if (next !== botOrderMode) {
      botOrderMode = next
      botsGridHovered = false
      frozenBotOrderIds = null
      saveBotOrderMode(next)
      render()
    }
    return
  }
  if (target.hasAttribute('data-toggle-sys')) {
    sysPopoverOpen = !sysPopoverOpen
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
    if (expandedThreads.has(id)) expandedThreads.delete(id)
    else expandedThreads.add(id)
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
    botStateFilter = 'all'
    quickFilter = 'all'
    engineFilter = 'all'
    hostFilter = HOST_FILTER_ALL
    selectedBotId = null
    render()
    return
  }
  if (target.hasAttribute('data-clear-bot')) {
    selectedBotId = null
    render()
    return
  }
  if (target.hasAttribute('data-reset-bot-order')) {
    customBotOrder = []
    clearSavedBotOrder()
    saveBotOrderMode(botOrderMode)
    render()
    return
  }
  if (target.dataset.hostChip) {
    const key =
      target.dataset.hostChip === 'local' ? HOST_FILTER_LOCAL : topSshHostFilterTarget(snapshot)
    const active =
      target.dataset.hostChip === 'local' ? hostFilter === HOST_FILTER_LOCAL : isHostChipActive('ssh')
    hostFilter = active ? HOST_FILTER_ALL : key
    render()
    return
  }
  if (target.dataset.hostFilter !== undefined) {
    const next = normalizeHostFilterValue(target.dataset.hostFilter)
    hostFilter = next === HOST_FILTER_ALL || hostFilter === next ? HOST_FILTER_ALL : next
    render()
    return
  }
  if (target.dataset.botFilter) {
    const next = target.dataset.botFilter as BotStateFilter
    botStateFilter = next === 'all' || botStateFilter === next ? 'all' : next
    render()
    return
  }
  if (target.dataset.filter) {
    const next = target.dataset.filter as typeof engineFilter
    if (next === 'all') {
      engineFilter = 'all'
      quickFilter = 'all'
      botStateFilter = 'all'
      hostFilter = HOST_FILTER_ALL
      selectedBotId = null
    } else {
      engineFilter = engineFilter === next ? 'all' : next
    }
    render()
  } else if (target.dataset.quick) {
    const next = target.dataset.quick as typeof quickFilter
    quickFilter = quickFilter === next ? 'all' : next
    render()
  } else if (target.dataset.selectBot) {
    const botId = target.dataset.selectBot
    selectedBotId = selectedBotId === botId ? null : botId
    render()
  } else if (target.dataset.openDoneItem) {
    const doneKey = target.dataset.openDoneItem
    const doneItem = doneHistoryItems.find((entry) => entry.key === doneKey)
    if (doneItem) {
      selectedItem = null
      selectedDoneItem = doneItem
      openWorkerReport = null
      resetItemInsightsLoading()
      descriptionExpanded = false
      drawerMenuOpen = false
      renderDrawer()
    }
  } else if (target.dataset.openItem) {
    event.preventDefault?.()
    event.stopPropagation?.()
    kanbanMenuOpenKey = null
    selectedItem = target.dataset.openItem
    selectedDoneItem = null
    openWorkerReport = null
    resetItemInsightsLoading()
    descriptionExpanded = false
    drawerMenuOpen = false
    renderDrawer()
  } else if (target.dataset.openExternal) {
    openExternalUrl(target.dataset.openExternal)
  }
})

function emptyMemorySide(ok: boolean, error?: string): MemoryDiagnosticsSide {
  return {
    ok,
    ...(error ? { error } : {}),
    appMemoryBytes: null,
    appPrivateMemoryBytes: null,
    appCpu: null,
    totalMemoryBytes: null,
    totalPrivateMemoryBytes: null,
    totalCpu: null,
    host: null,
    worktreesCount: null,
    collectedAtMs: null,
    collectedAtBrt: null
  }
}

function fallbackMeasureResult(error: unknown): MemoryDiagnosticsResult {
  const atMs = Date.now()
  const message = error instanceof Error ? error.message : String(error)
  const reason = `Falha ao medir: ${message.replace(/\s+/g, ' ').trim().slice(0, 70)}`
  return {
    measuredAtMs: atMs,
    measuredAtBrt: formatBrasiliaClock(atMs),
    local: emptyMemorySide(false, reason),
    remote: emptyMemorySide(false, 'Ambiente remoto indisponível'),
    remoteEnvironment: ''
  }
}

async function measureMemory(): Promise<void> {
  if (sysMeasuring) return
  sysMeasuring = true
  render()
  try {
    sysMeasureResult = await orca.plugin.request('action:diagnostics-memory')
  } catch (error) {
    sysMeasureResult = fallbackMeasureResult(error)
  } finally {
    sysMeasuring = false
    render()
  }
}

function applyIncomingSnapshot(next: TelemetrySnapshot): boolean {
  if (snapshot && next.revision < snapshot.revision) return false
  snapshot = next
  hostFilter = sanitizeHostFilter(hostFilter, next.bots)
  return true
}

async function manualRefresh(): Promise<void> {
  if (refreshing) return
  refreshing = true
  render()
  try {
    const next = await orca.plugin.request('snapshot:refresh', { force: true })
    if (!isSnapshotPayload(next)) throw new Error('resposta inválida do worker')
    if (draggingBotId !== null) {
      if (!pendingSnapshot || next.revision >= pendingSnapshot.revision) pendingSnapshot = next
    } else {
      applyIncomingSnapshot(next)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    showToast(`Falha ao atualizar o snapshot: ${message}`)
  } finally {
    refreshing = false
    if (draggingBotId === null) render()
  }
}

drawer.addEventListener('click', (event) => {
  const checklistToggle = closestElementFromTarget(event.target, '[data-task-checklist-toggle]')
  if (checklistToggle) {
    handleTaskChecklistToggle(checklistToggle, event)
    return
  }
  const target = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-close-drawer],[data-open-external],[data-open-bot],[data-open-workspace],[data-copy-command],[data-copy-text],[data-copy-dispatch-id],[data-toggle-description],[data-toggle-drawer-done],[data-toggle-drawer-audit],[data-toggle-worker-report],[data-close-worker-report],[data-backlog-action],[data-toggle-drawer-menu]'
  )
  if (!target) return
  if (target.dataset.toggleDrawerDone !== undefined) {
    event.stopPropagation?.()
    const key = currentDrawerItemKey()
    if (!key) return
    if (expandedDrawerDone.has(key)) expandedDrawerDone.delete(key)
    else expandedDrawerDone.add(key)
    renderDrawer()
    return
  }
  if (target.dataset.toggleDrawerAudit !== undefined) {
    event.stopPropagation?.()
    const key = currentDrawerItemKey()
    if (!key) return
    if (expandedDrawerAudit.has(key)) expandedDrawerAudit.delete(key)
    else expandedDrawerAudit.add(key)
    renderDrawer()
    return
  }
  if (target.dataset.toggleDrawerMenu !== undefined) {
    event.stopPropagation?.()
    drawerMenuOpen = !drawerMenuOpen
    renderDrawer()
    return
  }
  if (target.dataset.backlogAction !== undefined) {
    drawerMenuOpen = false
    handleBacklogActionTarget(target, event)
    return
  }
  if (target.dataset.toggleDescription) {
    descriptionExpanded = !descriptionExpanded
    renderDrawer()
  } else if (target.dataset.toggleWorkerReport) {
    event.stopPropagation?.()
    toggleWorkerReport(target.dataset.toggleWorkerReport)
  } else if (target.hasAttribute('data-close-worker-report')) {
    event.stopPropagation?.()
    openWorkerReport = null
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

backdrop.addEventListener('click', closeDrawer)

orca.on('theme', () => {
  // As variáveis --orca-* mudam in place; nada a repintar manualmente.
})

function applyDemoTheme(theme: string | null): void {
  const style = document.documentElement.style
  if (theme === 'dark') {
    style.setProperty('--orca-background', '#0f1117')
    style.setProperty('--orca-card', '#161a23')
    style.setProperty('--orca-foreground', '#e5e7eb')
    style.setProperty('--orca-muted-foreground', '#9ca3af')
    style.setProperty('--orca-border', '#272e3f')
  } else if (theme === 'light') {
    style.setProperty('--orca-background', '#ffffff')
    style.setProperty('--orca-card', '#f8f9fb')
    style.setProperty('--orca-foreground', '#171717')
    style.setProperty('--orca-muted-foreground', '#6b7280')
    style.setProperty('--orca-border', '#e5e7eb')
  }
}

async function load(): Promise<void> {
  const params =
    typeof window !== 'undefined' && window.location?.search
      ? new URLSearchParams(window.location.search)
      : null
  if (params?.get('demo') === '1') {
    applyDemoTheme(params.get('theme'))
    const demoLang = params.get('lang') === 'pt-BR' ? 'pt-BR' : 'en'
    snapshot = buildDemoSnapshot(demoLang)
    render()
    return
  }
  try {
    const initial = await orca.plugin.request('snapshot:initial')
    if (!isSnapshotPayload(initial)) throw new Error('resposta inválida do worker')
    if (!applyIncomingSnapshot(initial)) {
      render()
      startRelativeTicker()
      return
    }
    render()
    startRelativeTicker()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    root.innerHTML = `<div class="cockpit"><div class="empty-hint">Não foi possível carregar o snapshot: ${esc(message)}</div></div>`
  }
}

orca.plugin.on('snapshot', (payload) => {
  if (!isSnapshotPayload(payload)) return
  if (draggingBotId !== null) {
    if (!pendingSnapshot || payload.revision >= pendingSnapshot.revision) pendingSnapshot = payload
    return
  }
  if (snapshot && payload.revision < snapshot.revision) return
  if (snapshot && payload.revision === snapshot.revision) {
    snapshot = payload
    hostFilter = sanitizeHostFilter(hostFilter, payload.bots)
    patchTelemetryDom(payload)
    startRelativeTicker()
    return
  }
  snapshot = payload
  hostFilter = sanitizeHostFilter(hostFilter, payload.bots)
  render()
  startRelativeTicker()
})

void load()
