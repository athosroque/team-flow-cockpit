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
import { normalizeStatusKey } from '../data/view-helpers'
import type {
  AvatarSource,
  BotStaticAssetsPayload,
  BotStaticAssetEntry,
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
const ESTEIRA_VISIBILITY_STORAGE_KEY = 'team-flow-cockpit:esteira-visibility:v1'
const COLLAPSED_CHAT_PARENTS_STORAGE_KEY = 'team-flow-cockpit:collapsed-chat-parents:v1'
const MAX_COLLAPSED_CHAT_PARENTS = 100

export type EsteiraVisibility = 'auto' | 'open' | 'collapsed'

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

function normalizeEsteiraVisibility(raw: string | null): EsteiraVisibility {
  return raw === 'open' || raw === 'collapsed' || raw === 'auto' ? raw : 'auto'
}

export function loadSavedEsteiraVisibility(): EsteiraVisibility {
  const storage = focusModeStorage()
  if (!storage) return 'auto'
  try {
    return normalizeEsteiraVisibility(storage.getItem(ESTEIRA_VISIBILITY_STORAGE_KEY))
  } catch {
    return 'auto'
  }
}

export function saveEsteiraVisibility(visibility: EsteiraVisibility): void {
  const storage = focusModeStorage()
  if (!storage) return
  try {
    storage.setItem(ESTEIRA_VISIBILITY_STORAGE_KEY, visibility)
  } catch {
    return
  }
}

export function loadSavedCollapsedChatParents(): Set<string> {
  const storage = focusModeStorage()
  if (!storage) return new Set<string>()
  try {
    const raw = storage.getItem(COLLAPSED_CHAT_PARENTS_STORAGE_KEY)
    if (!raw) return new Set<string>()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set<string>()
    const ids = parsed
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim())
    return new Set(ids.slice(-MAX_COLLAPSED_CHAT_PARENTS))
  } catch {
    return new Set<string>()
  }
}

export function saveCollapsedChatParents(ids: ReadonlySet<string>): void {
  const storage = focusModeStorage()
  if (!storage) return
  try {
    const list = [...ids]
      .filter((id) => typeof id === 'string' && id.trim().length > 0)
      .map((id) => id.trim())
      .slice(0, MAX_COLLAPSED_CHAT_PARENTS)
    storage.setItem(COLLAPSED_CHAT_PARENTS_STORAGE_KEY, JSON.stringify(list))
  } catch {
    return
  }
}

export function resolveEsteiraOpen(activeCount: number, visibility: EsteiraVisibility): boolean {
  if (visibility === 'open') return true
  if (visibility === 'collapsed') return false
  return activeCount > 0
}

export function nextEsteiraVisibilityOnToggle(
  activeCount: number,
  visibility: EsteiraVisibility
): EsteiraVisibility {
  const isOpen = resolveEsteiraOpen(activeCount, visibility)
  if (isOpen) return activeCount > 0 ? 'collapsed' : 'auto'
  return activeCount === 0 ? 'open' : 'auto'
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
  descriptionExpanded: boolean
  drawerMenuOpen: boolean
  refreshing: boolean
  sysPopoverOpen: boolean
  sysMeasureResult: MemoryDiagnosticsResult | null
  sysMeasuring: boolean
  focusMode: boolean
  expandedFocusPendingBots: Set<string>
  focusRestDrawerOpen: boolean
  filtersDrawerOpen: boolean
  esteiraVisibility: EsteiraVisibility
  expandedIdleBots: Set<string>
  expandedBotCharts: Set<string>
  expandedThreadCharts: Set<string>
  expandedBotRecent: Set<string>
  expandedBotDelegations: Set<string>
  expandedIdleHomes: Set<string>
  collapsedChatParents: Set<string>
  expandedHandoffDone: Set<string>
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
  collapsedDrawerAudit: Set<string>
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
    descriptionExpanded: false,
    drawerMenuOpen: false,
    refreshing: false,
    sysPopoverOpen: false,
    sysMeasureResult: null,
    sysMeasuring: false,
    focusMode: loadSavedFocusMode(),
    expandedFocusPendingBots: new Set<string>(),
    focusRestDrawerOpen: false,
    filtersDrawerOpen: false,
    esteiraVisibility: loadSavedEsteiraVisibility(),
    expandedIdleBots: new Set<string>(),
    expandedBotCharts: new Set<string>(),
    expandedThreadCharts: new Set<string>(),
    expandedBotRecent: new Set<string>(),
    expandedBotDelegations: new Set<string>(),
    expandedIdleHomes: new Set<string>(),
    collapsedChatParents: loadSavedCollapsedChatParents(),
    expandedHandoffDone: new Set<string>(),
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
    collapsedDrawerAudit: new Set<string>(),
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

export function isTerminalItemStatus(status: unknown): boolean {
  const key = normalizeStatusKey(status)
  return key === 'done' || key === 'cancelled'
}

function avatarSourceFromCacheValue(value: unknown): AvatarSource | undefined {
  if (typeof value === 'string') {
    const src = value.trim()
    if (!src) return undefined
    return { kind: src.startsWith('data:') ? 'data' : 'asset', src }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const src = typeof record.src === 'string' ? record.src.trim() : ''
  if (src) {
    const kindRaw = typeof record.kind === 'string' ? record.kind : ''
    const kind: AvatarSource['kind'] =
      kindRaw === 'data' || kindRaw === 'asset' || kindRaw === 'fallback'
        ? kindRaw
        : src.startsWith('data:')
          ? 'data'
          : 'asset'
    return { kind, src }
  }
  return avatarSourceFromCacheValue(record.avatar)
}

function lookupAssetRecord(
  record: Record<string, unknown> | undefined,
  key: string
): unknown {
  if (!record || !key) return undefined
  if (Object.prototype.hasOwnProperty.call(record, key)) return record[key]
  const needle = key.trim().toLowerCase()
  if (!needle) return undefined
  for (const [entryKey, value] of Object.entries(record)) {
    if (entryKey.trim().toLowerCase() === needle) return value
  }
  return undefined
}

/**
 * Avatar real do bot no cache S5 (`assets:bots`), resolvido por id e depois por nome.
 * Pode ser consumido por qualquer componente do Drawer (e pela Onda 2 / execution-graph).
 */
export function resolveS5BotAvatar(
  botId?: string | null,
  botName?: string | null
): AvatarSource | undefined {
  const state: PanelState | undefined = typeof panelState === 'undefined' ? undefined : panelState
  const cleanId = typeof botId === 'string' ? botId.trim() : ''
  const cleanName = typeof botName === 'string' ? botName.trim() : ''
  const needleId = cleanId.toLowerCase()
  const needleName = cleanName.toLowerCase()
  const snapshotBot = state?.snapshot?.bots?.find((bot) => {
    const id = (bot.id ?? '').trim().toLowerCase()
    const name = (bot.name ?? '').trim().toLowerCase()
    return Boolean((needleId && id === needleId) || (needleName && name === needleName))
  })
  const keys: string[] = []
  for (const candidate of [cleanId, cleanName, snapshotBot?.id, snapshotBot?.name]) {
    const key = (candidate ?? '').trim()
    if (key && !keys.some((existing) => existing.toLowerCase() === key.toLowerCase())) {
      keys.push(key)
    }
  }
  const payload = state?.botAssets?.payload
  if (payload) {
    const entries: Array<Record<string, unknown> | undefined> = [
      payload.bots as Record<string, unknown> | undefined,
      payload.botStaticMeta as Record<string, unknown> | undefined
    ]
    for (const key of keys) {
      const alias = lookupAssetRecord(payload.avatars as Record<string, unknown> | undefined, key)
      const aliasAvatar = avatarSourceFromCacheValue(alias)
      if (aliasAvatar) return aliasAvatar
      for (const map of entries) {
        const entry = lookupAssetRecord(map, key)
        if (entry && typeof entry === 'object') {
          const fromEntry = avatarSourceFromCacheValue((entry as BotStaticAssetEntry).avatar)
          if (fromEntry) return fromEntry
        }
      }
    }
  }
  const snapshotAvatar = snapshotBot?.avatar
  if (snapshotAvatar && typeof snapshotAvatar.src === 'string' && snapshotAvatar.src.trim()) {
    return snapshotAvatar
  }
  return undefined
}
