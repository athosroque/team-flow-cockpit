import {
  HOST_FILTER_ALL,
  loadSavedBotMode,
  loadSavedBotOrder,
  type BotOrderMode,
  type BotStateFilter,
  type HostFilterValue
} from '../data/bot-view'
import { emptyBotDragArmState, type BotDragArmState } from '../data/bot-drag'
import { loadSavedActivityFilter, type ActivityFilter } from '../data/activity-view'
import { loadSavedPipelineViewMode, type PipelineViewMode } from '../data/kanban-esteira'
import { loadBacklogState, type BacklogState } from '../data/backlog-esteira'
import { buildWorkerOrdinalIndex, type WorkerOrdinalIndex } from '../data/subcard-view'
import type { BotCardActivity } from '../data/bot-card-activity'
import type { TerminalPeekViewState } from '../data/terminal-peek-view'
import type {
  BotStaticAssetsPayload,
  DoneHistoryItem,
  DoneHistoryOutcome,
  DoneHistoryWindow,
  ItemDetailsPayload,
  ItemInsights,
  MemoryDiagnosticsResult,
  RoundDetailsResponse,
  TelemetrySnapshot,
  WorkerReportDetails
} from '../types'

export interface BotAssetsCacheEntry {
  assetsVersion: string
  payload: BotStaticAssetsPayload
}

export interface OpenRoundDetailState {
  scopeKey: string
  provider: 'opencode' | 'antigravity'
  sessionId: string
  roundIndex: number
  roundNumber: number
  cacheKey: string
}

export type QuickFilter =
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

export function saveFocusMode(enabled: boolean): void {
  const storage = focusModeStorage()
  if (!storage) return
  try {
    storage.setItem(FOCUS_MODE_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    return
  }
}

export interface PanelState {
  root: HTMLElement
  drawer: HTMLElement
  backdrop: HTMLElement
  snapshot: TelemetrySnapshot | null
  engineFilter: 'all' | 'antigravity' | 'opencode'
  quickFilter: QuickFilter
  botStateFilter: BotStateFilter
  hostFilter: HostFilterValue
  selectedBotId: string | null
  selectedItem: string | null
  activatingPairedServer: string | null
  execGraphView: 'graph' | 'list'
  execGraphSelectedNodeId: string | null
  execGraphSelectionItemKey: string | null
  execGraphSelectionSettled: boolean
  descriptionExpanded: boolean
  drawerMenuOpen: boolean
  refreshing: boolean
  sysPopoverOpen: boolean
  sysMeasureResult: MemoryDiagnosticsResult | null
  sysMeasuring: boolean
  diagPopoverOpen: boolean
  legendPopoverOpen: boolean
  focusMode: boolean
  expandedIdleBots: Set<string>
  expandedBotCharts: Set<string>
  expandedThreadCharts: Set<string>
  expandedBotRecent: Set<string>
  expandedBotDelegations: Set<string>
  expandedIdleHomes: Set<string>
  itemsTab: 'active' | 'backlog' | 'completed'
  pipelineViewMode: PipelineViewMode
  beltExpandedEmpty: boolean
  activityFilter: ActivityFilter
  kanbanMenuOpenKey: string | null
  expandedToolLogs: Set<string>
  expandedActivityIds: Set<string>
  backlogState: BacklogState
  doneHistoryWindow: DoneHistoryWindow
  doneHistoryOutcome: DoneHistoryOutcome
  doneHistoryItems: DoneHistoryItem[]
  doneHistoryLoading: boolean
  doneHistoryError: string | null
  doneHistoryTruncated: boolean
  doneHistoryLoadedWindow: DoneHistoryWindow | null
  doneHistorySeq: number
  selectedDoneItem: DoneHistoryItem | null
  openTerminalPeeks: Map<string, TerminalPeekViewState>
  terminalPeekReqSeq: Map<string, number>
  openWorkerReport: { itemKey: string; dispatchId: string } | null
  workerReportCache: Map<string, WorkerReportDetails>
  workerReportLoading: Map<string, number>
  workerReportSeq: number
  itemInsightsCache: Map<string, { fetchedAtMs: number; updatedAtMs?: number; data: ItemInsights }>
  itemInsightsLoadingKey: string | null
  itemInsightsReqSeq: number
  customBotOrder: string[]
  botOrderMode: BotOrderMode
  botsGridHovered: boolean
  frozenBotOrderIds: string[] | null
  draggingBotId: string | null
  dragArmState: BotDragArmState
  currentDropTargetId: string | null
  dragOriginBlocked: boolean
  lastDragEndAt: number
  pendingSnapshot: TelemetrySnapshot | null
  rawSnapshot: TelemetrySnapshot | null
  botAssets: BotAssetsCacheEntry | null
  botAssetsInFlightVersion: string | null
  botAssetsInFlight: Promise<void> | null
  activityDetailsCache: Map<string, string>
  activityDetailsLoading: Set<string>
  itemDetailsCache: Map<string, ItemDetailsPayload>
  itemDetailsLoading: Set<string>
  roundDetailsCache: Map<string, RoundDetailsResponse>
  loadingRoundDetailKey: string | null
  openRoundDetail: Map<string, OpenRoundDetailState>
  lastRenderedViewKey: string
  lastStructuralSnapshot: TelemetrySnapshot | null
  lastStructuralSignature: string
  expandedThreads: Set<string>
  expandedTaskChecklists: Set<string>
  collapsedTaskChecklists: Set<string>
  expandedDrawerDone: Set<string>
  expandedDrawerAudit: Set<string>
  relativeTicker: ReturnType<typeof setInterval> | null
  ordinalIndexSnapshot: TelemetrySnapshot | null
  ordinalIndexCache: WorkerOrdinalIndex
  boundHoverGrids: WeakSet<HTMLElement>
  activeCardActivitiesByBotId: ReadonlyMap<string, BotCardActivity> | null
  toastEl: HTMLElement | null
  toastTimer: ReturnType<typeof setTimeout> | null
}

function createPanelState(): PanelState {
  return {
    root: document.getElementById('root') as HTMLElement,
    drawer: document.getElementById('drawer') as HTMLElement,
    backdrop: document.getElementById('drawer-backdrop') as HTMLElement,
    snapshot: null,
    engineFilter: 'all',
    quickFilter: 'all',
    botStateFilter: 'all',
    hostFilter: HOST_FILTER_ALL,
    selectedBotId: null,
    selectedItem: null,
    activatingPairedServer: null,
    execGraphView: 'graph',
    execGraphSelectedNodeId: null,
    execGraphSelectionItemKey: null,
    execGraphSelectionSettled: false,
    descriptionExpanded: false,
    drawerMenuOpen: false,
    refreshing: false,
    sysPopoverOpen: false,
    sysMeasureResult: null,
    sysMeasuring: false,
    diagPopoverOpen: false,
    legendPopoverOpen: false,
    focusMode: loadSavedFocusMode(),
    expandedIdleBots: new Set<string>(),
    expandedBotCharts: new Set<string>(),
    expandedThreadCharts: new Set<string>(),
    expandedBotRecent: new Set<string>(),
    expandedBotDelegations: new Set<string>(),
    expandedIdleHomes: new Set<string>(),
    itemsTab: 'active',
    pipelineViewMode: loadSavedPipelineViewMode(),
    beltExpandedEmpty: false,
    activityFilter: loadSavedActivityFilter(),
    kanbanMenuOpenKey: null,
    expandedToolLogs: new Set<string>(),
    expandedActivityIds: new Set<string>(),
    backlogState: loadBacklogState(),
    doneHistoryWindow: '12h',
    doneHistoryOutcome: 'all',
    doneHistoryItems: [],
    doneHistoryLoading: false,
    doneHistoryError: null,
    doneHistoryTruncated: false,
    doneHistoryLoadedWindow: null,
    doneHistorySeq: 0,
    selectedDoneItem: null,
    openTerminalPeeks: new Map<string, TerminalPeekViewState>(),
    terminalPeekReqSeq: new Map<string, number>(),
    openWorkerReport: null,
    workerReportCache: new Map<string, WorkerReportDetails>(),
    workerReportLoading: new Map<string, number>(),
    workerReportSeq: 0,
    itemInsightsCache: new Map<string, { fetchedAtMs: number; updatedAtMs?: number; data: ItemInsights }>(),
    itemInsightsLoadingKey: null,
    itemInsightsReqSeq: 0,
    customBotOrder: loadSavedBotOrder(),
    botOrderMode: loadSavedBotMode(),
    botsGridHovered: false,
    frozenBotOrderIds: null,
    draggingBotId: null,
    dragArmState: emptyBotDragArmState(),
    currentDropTargetId: null,
    dragOriginBlocked: false,
    lastDragEndAt: 0,
    pendingSnapshot: null,
    rawSnapshot: null,
    botAssets: null,
    botAssetsInFlightVersion: null,
    botAssetsInFlight: null,
    activityDetailsCache: new Map<string, string>(),
    activityDetailsLoading: new Set<string>(),
    itemDetailsCache: new Map<string, ItemDetailsPayload>(),
    itemDetailsLoading: new Set<string>(),
    roundDetailsCache: new Map<string, RoundDetailsResponse>(),
    loadingRoundDetailKey: null,
    openRoundDetail: new Map<string, OpenRoundDetailState>(),
    lastRenderedViewKey: '',
    lastStructuralSnapshot: null,
    lastStructuralSignature: '',
    expandedThreads: new Set<string>(),
    expandedTaskChecklists: new Set<string>(),
    collapsedTaskChecklists: new Set<string>(),
    expandedDrawerDone: new Set<string>(),
    expandedDrawerAudit: new Set<string>(),
    relativeTicker: null,
    ordinalIndexSnapshot: null,
    ordinalIndexCache: buildWorkerOrdinalIndex(null),
    boundHoverGrids: new WeakSet<HTMLElement>(),
    activeCardActivitiesByBotId: null,
    toastEl: null,
    toastTimer: null
  }
}

export let panelState: PanelState

export function initPanelState(): PanelState {
  panelState = createPanelState()
  return panelState
}
