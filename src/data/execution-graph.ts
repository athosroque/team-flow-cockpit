import type {
  AgentEngine,
  AvatarSource,
  BotNode,
  DelegatedSessionUsage,
  DispatchTimingStatus,
  DispatchUsage,
  ItemInsightHandoff,
  ItemInsightWorker,
  ItemInsights,
  ItemTimelineNode,
  ModelStatus,
  TaskFlowItem,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from '../types'
import { agentIconFor } from './agent-icons'
import { formatBrtClockParts } from './brt-time'
import {
  findBotByIdentity,
  matchBotByExactToken,
  resolveDelegatedSessionBotOwner,
  resolveHandoffTargetBot,
  resolveItemFlowBots,
  resolveItemParticipants,
  synthesizeItemParticipantSource,
  type ItemParticipantBot
} from './item-flow'
import { insightWorkerDisplay } from './item-insights-view'
import { friendlyDispatchLabel, type WorkerOrdinalIndex } from './subcard-view'
import {
  dispatchDurationMs,
  formatDispatchDuration,
  formatDurationCoarse,
  formatDurationPrecise,
  itemDurationMs
} from './usage-format'
import {
  cacheHitRate,
  effectiveContextCap,
  formatContextPercent,
  formatRoundCount,
  formatRoundToken,
  type CacheHitTone
} from './usage-rounds'
import {
  normalizeStatusKey,
  resolveExecutionModel,
  shortModelDisplayName,
  shortModelName,
  stripRedundantItemTitlePrefix,
  taskStatusLabel,
  workerStateLabel,
  workerStateTone
} from './view-helpers'

export const FALLBACK_WORKER_AGENT_ICON = 'assets/agent-icons/opencode.png'
export const EXEC_GRAPH_WIDTH = 432
export const EXEC_GRAPH_NODE_WIDTH = 198
export const EXEC_GRAPH_NODE_HEIGHT = 66
export const EXEC_GRAPH_ROW_GAP = 30
export const EXEC_GRAPH_MAX_COLUMNS = 2
export const EXEC_GANTT_LONG_GAP_RATIO = 0.45
export const EXEC_GANTT_LONG_GAP_MIN_MS = 20 * 60_000
export const EXEC_GANTT_MIN_BAR_PCT = 3
export const EXEC_GANTT_MIN_CTX_LABEL_PCT = 14
export const EXEC_GANTT_TICK_COUNT = 5
export const EXEC_GRAPH_CONTEXT_ALERT_PCT = 50
export type ExecutionGraphContextTone = 'green' | 'amber'

export function roundSeriesHasCacheMiss(series: TokenRoundSeries | undefined): boolean {
  if (!series) return false
  if (typeof series.missCount === 'number' && Number.isFinite(series.missCount) && series.missCount > 0) {
    return true
  }
  return Array.isArray(series.rounds) && series.rounds.some((round) => round?.cacheMiss === true)
}

/** Limiar único de alerta do Gantt/Inspetor: âmbar para pico >= 50% ou cache miss real. */
export function executionGraphContextAlert(
  peakPct: number | undefined,
  hasCacheMiss = false
): boolean {
  if (hasCacheMiss) return true
  return (
    typeof peakPct === 'number' &&
    Number.isFinite(peakPct) &&
    peakPct >= EXEC_GRAPH_CONTEXT_ALERT_PCT
  )
}

export function executionGraphContextTone(
  peakPct: number | undefined,
  hasCacheMiss = false
): ExecutionGraphContextTone {
  return executionGraphContextAlert(peakPct, hasCacheMiss) ? 'amber' : 'green'
}

export interface ExecutionGraphPeakContext {
  tokens: number
  pct?: number
  tokensText: string
  pctText: string
}

/** Formatação única do pico de contexto (Gantt + Inspetor): mesmo valor, mesmo texto e mesmo percentual. */
export function formatExecutionPeakContext(
  tokens: number | null | undefined,
  contextLimit: number | null | undefined
): ExecutionGraphPeakContext | undefined {
  const peak = finiteNonNegative(tokens)
  if (peak === undefined) return undefined
  const limit = finiteNonNegative(contextLimit)
  const pct = limit !== undefined && limit > 0 ? (peak / limit) * 100 : undefined
  return {
    tokens: peak,
    ...(pct !== undefined ? { pct } : {}),
    tokensText: formatRoundToken(peak),
    pctText: pct !== undefined && limit !== undefined ? formatContextPercent(peak, limit) : '—'
  }
}

export function executionNodePeakSeries(
  node: Pick<ExecutionGraphNode, 'rounds' | 'delegatedSession' | 'usage'>
): TokenRoundSeries | undefined {
  for (const series of [node.rounds, node.delegatedSession?.rounds, node.usage?.rounds]) {
    if (series && Array.isArray(series.rounds) && series.rounds.length > 0) return series
  }
  return undefined
}

/** Pico canônico de contexto do nó: contexto real das rodadas (`input+cache`) com fallback para insights. */
export function executionNodePeakContextTokens(
  node: Pick<ExecutionGraphNode, 'peakContextTokens' | 'rounds' | 'delegatedSession' | 'usage'>
): number | undefined {
  const series = executionNodePeakSeries(node)
  const seriesPeak = series ? finiteNonNegative(series.peakContext) : undefined
  if (seriesPeak !== undefined && seriesPeak > 0) return seriesPeak
  return finiteNonNegative(node.peakContextTokens) ?? seriesPeak
}

export function resolveExecutionNodePeakContext(
  node: Pick<
    ExecutionGraphNode,
    'peakContextTokens' | 'contextLimit' | 'rounds' | 'delegatedSession' | 'usage'
  >
): ExecutionGraphPeakContext | undefined {
  return formatExecutionPeakContext(executionNodePeakContextTokens(node), node.contextLimit)
}

const EXEC_GANTT_DEFAULT_PHASE_MS = 60_000
const EXEC_GANTT_MAX_INFER_PHASE_MS = 30 * 60_000

const HORIZONTAL_PADDING = 12
const COLUMN_GAP = 12
const LEFT_X = HORIZONTAL_PADDING
const RIGHT_X = LEFT_X + EXEC_GRAPH_NODE_WIDTH + COLUMN_GAP
const CENTER_X = (EXEC_GRAPH_WIDTH - EXEC_GRAPH_NODE_WIDTH) / 2
const TOP_PADDING = 10
const BOTTOM_PADDING = 12
const NODE_PADDING_X = 10
const NODE_NAME_X = 36
const NODE_NAME_AVAILABLE = EXEC_GRAPH_NODE_WIDTH - NODE_NAME_X - NODE_PADDING_X
const NODE_NAME_FONT = 9.5
const NODE_ROLE_FONT = 8.5
const NODE_SUB_FONT = 8.5
const NODE_SUBTITLE_MAX_WIDTH = EXEC_GRAPH_NODE_WIDTH - NODE_PADDING_X * 2
const NODE_BADGE_MAX_WIDTH = 108
const MAX_FULL_NAME_CHARS = 32
const TEXT_WIDTH_FACTOR = 0.56

const FAILED_STATES = new Set(['failed', 'error', 'errored', 'timeout', 'timed-out'])
const STOPPED_STATES = new Set([
  'stopped',
  'stop-unknown',
  'stop_unknown',
  'evicted',
  'abandoned',
  'interrupted',
  'cancelled',
  'canceled',
  'idle'
])
const WORKING_STATES = new Set([
  'working',
  'running',
  'ready',
  'active',
  'in-progress',
  'inprogress',
  'dispatched'
])

export type ExecutionGraphNodeKind = 'root' | 'handoff' | 'worker' | 'validator'
export type ExecutionGraphTone = 'blue' | 'purple' | 'green' | 'amber' | 'idle'
export type ExecutionGraphEdgeKind = 'handoff' | 'worker' | 'validation' | 'sequential'
export type ExecutionGraphStatusTone =
  | 'st-work'
  | 'st-done'
  | 'st-rev'
  | 'st-wait'
  | 'st-needs'
  | 'st-error'
  | 'st-idle'

export interface ExecutionGraphBotRef {
  id?: string
  name?: string
  folder?: string
  hostId?: string
  roleLabel?: string
  fullRoleLabel?: string
  avatar?: AvatarSource
  accentHex?: string
  modelContextLimit?: number
  chatRounds?: TokenRoundSeries
  chatUsageId?: string
  activeWorkers?: BotNode['activeWorkers']
}

export interface ExecutionGraphInput {
  item: TaskFlowItem
  ownerBot?: ExecutionGraphBotRef
  insights?: ItemInsights
  bots?: readonly ExecutionGraphBotRef[]
  sessionBots?: Record<string, { botId?: string; botName?: string }>
  ordinals?: WorkerOrdinalIndex
  nowMs: number
  localize?: (text: string) => string
}

export interface ExecutionGraphNode {
  id: string
  kind: ExecutionGraphNodeKind
  parentId: string | null
  label: string
  subtitle: string
  badge: string
  tone: ExecutionGraphTone
  statusLabel: string
  statusTone: ExecutionGraphStatusTone
  statusTitle: string
  roleTag?: string
  roleText: string
  labelCondensed: boolean
  roundLabel?: string
  roundCount?: number
  dispatchId?: string
  handoffId?: string
  sessionId?: string
  agentSessionId?: string
  messageId?: string
  chatId?: string
  botId?: string
  botName?: string
  botFolder?: string
  hostId?: string
  avatar?: AvatarSource
  accentHex?: string
  workspaceId?: string
  worktreeBranch?: string
  worktreeIdentityKey?: string
  host?: string
  hostDetail?: string
  agent?: AgentEngine
  agentIconSrc?: string | null
  modelLabel?: string
  modelStatus?: ModelStatus
  modelShort?: string
  stageLabel?: string
  taskTitle?: string
  subject?: string
  timestampMs?: number
  startedAtMs?: number
  completedAtMs?: number
  windowStartedAtMs?: number
  windowEndedAtMs?: number
  durationMs?: number
  durationLabel?: string
  inProgress?: boolean
  peakContextTokens?: number
  contextLimit?: number
  peakPct?: number
  contextAlert?: boolean
  contextMeasured: boolean
  tokensTotal?: number
  failureSummary?: string
  rawFailure?: string
  currentTool?: string
  executionActive?: boolean
  delegatedSession?: DelegatedSessionUsage
  usage?: DispatchUsage
  insight?: ItemInsightWorker
  timelineNode?: ItemTimelineNode
  tokens?: TokenUsageSummary
  rounds?: TokenRoundSeries
  tokensPartial?: boolean
  timingStatus?: DispatchTimingStatus
  row: number
  col: number
  x: number
  y: number
  width: number
  height: number
  contextBarPct: number
  labelText: string
  subtitleText: string
  badgeText: string
}

export interface ExecutionGraphEdge {
  id: string
  from: string
  to: string
  kind: ExecutionGraphEdgeKind
  label?: string
  tone: ExecutionGraphTone
  path: string
  arrowPoints: string
  labelX: number
  labelY: number
}

export type ExecutionGraphGanttTone = 'green' | 'amber' | 'purple' | 'idle'
export type ExecutionGraphGanttStatusTone = 'ok' | 'run' | 'warn' | 'err' | 'idle' | 'handoff'

export interface ExecutionGraphChainChip {
  id: string
  nodeId: string
  kind: ExecutionGraphNodeKind
  label: string
  roleLabel: string
  tone: ExecutionGraphTone
  statusLabel: string
  statusTone: ExecutionGraphStatusTone
  statusTitle: string
  botId?: string
  botName?: string
  botFolder?: string
  avatar?: AvatarSource
  accentHex?: string
  startedAtMs?: number
  durationLabel?: string
  ariaLabel: string
  title: string
}

export interface ExecutionGraphGanttPhase {
  nodeId: string
  kind: ExecutionGraphNodeKind
  label: string
  shortLabel: string
  fullTitle: string
  roleLabel: string
  tone: ExecutionGraphGanttTone
  statusLabel: string
  statusTone: ExecutionGraphGanttStatusTone
  statusTitle: string
  contextAlert?: boolean
  timeWindowLabel: string
  roundsLabel: string
  peakTokensLabel: string
  peakPctLabel: string
  cacheHitPct: number | null
  cacheHitTone: CacheHitTone | null
  botId?: string
  botName?: string
  botFolder?: string
  avatar?: AvatarSource
  accentHex?: string
  agentIconSrc?: string | null
  iconKind: 'agent' | 'bot'
  startedAtMs: number
  endedAtMs: number
  durationMs: number
  durationLabel: string
  rangeLabel: string
  ariaLabel: string
  title: string
  incomingEdgeId?: string
  incomingEdgeKind?: ExecutionGraphEdgeKind
}

export interface ExecutionGraphGanttRow extends ExecutionGraphGanttPhase {
  leftPct: number
  widthPct: number
  barText: string
  contextMeasured: boolean
  peakPct: number | null
  contextAlert: boolean
  inProgress: boolean
}

export interface ExecutionGraphGanttAxisTick {
  atMs: number
  leftPct: number
  label: string
}

export interface ExecutionGraphGantt {
  rows: ExecutionGraphGanttRow[]
  previousPhases: ExecutionGraphGanttPhase[]
  followingPhases: ExecutionGraphGanttPhase[]
  focusStartMs: number | null
  focusEndMs: number | null
  spanMs: number
  totalSpanMs: number
  axisTicks: ExecutionGraphGanttAxisTick[]
  hasLongPause: boolean
  gapMs: number
  gapLabel: string
  windowLabel: string
  rowCount: number
}

export interface ExecutionGraph {
  nodes: ExecutionGraphNode[]
  edges: ExecutionGraphEdge[]
  width: number
  height: number
  isEmpty: boolean
  rootId: string | null
  macroChain: ExecutionGraphChainChip[]
  gantt: ExecutionGraphGantt
}

export interface ExecutionGraphCounts {
  workers: number
  principal: number
  handoffs: number
}

interface EdgeDraft {
  from: string
  to: string
  kind: ExecutionGraphEdgeKind
  label?: string
}

interface WorkerStatusInfo {
  label: string
  tone: ExecutionGraphStatusTone
  title: string
  semantic: ExecutionGraphTone
  failed: boolean
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function normKey(value: unknown): string {
  return cleanText(value).toLowerCase()
}

function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function finiteTimestamp(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function shortId(value: string, size = 8): string {
  const clean = cleanText(value)
  return clean.length > size ? clean.slice(0, size) : clean
}

function safeCoord(value: number): number {
  if (!Number.isFinite(value)) return 0
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

function estimateTextWidth(text: string, fontSize: number): number {
  return text.length * fontSize * TEXT_WIDTH_FACTOR
}

/** Ícone real do agente/worker (nunca o mascote do bot dono/coordenador); fallback OpenCode. */
export function resolveWorkerAgentIconSrc(source: {
  agentIconSrc?: string | null
  agent?: AgentEngine | string | null
  model?: string | null
}): string {
  return (
    cleanText(source.agentIconSrc) ||
    agentIconFor(source.agent ?? undefined) ||
    agentIconFor(source.model ?? undefined) ||
    FALLBACK_WORKER_AGENT_ICON
  )
}

export function truncateGraphText(
  value: string,
  maxWidthPx: number,
  fontSizePx: number
): string {
  const clean = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return ''
  const charWidth = Math.max(1, fontSizePx * TEXT_WIDTH_FACTOR)
  const maxChars = Math.max(1, Math.floor(maxWidthPx / charWidth))
  if (clean.length <= maxChars) return clean
  if (maxChars <= 1) return '…'
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`
}

function normalizeState(value?: string | null): string {
  return cleanText(value).toLowerCase()
}

function baseNode(id: string, kind: ExecutionGraphNodeKind, parentId: string | null): ExecutionGraphNode {
  return {
    id,
    kind,
    parentId,
    label: '',
    subtitle: '',
    badge: '',
    tone: 'idle',
    statusLabel: '—',
    statusTone: 'st-idle',
    statusTitle: '',
    roleText: '',
    labelCondensed: false,
    contextMeasured: false,
    row: -1,
    col: 0,
    x: 0,
    y: 0,
    width: EXEC_GRAPH_NODE_WIDTH,
    height: EXEC_GRAPH_NODE_HEIGHT,
    contextBarPct: 0,
    labelText: '',
    subtitleText: '',
    badgeText: ''
  }
}

function resolveWorkerStatus(
  timelineNode: ItemTimelineNode | undefined,
  activeState: string | undefined,
  usageState: string | undefined,
  insight: ItemInsightWorker | undefined,
  failureNode: ItemTimelineNode | undefined
): WorkerStatusInfo {
  const badge = cleanText(timelineNode?.badge)
  const rawState = normalizeState(activeState) || normalizeState(usageState) || normalizeState(insight?.status)
  const failed =
    Boolean(failureNode) ||
    timelineNode?.tone === 'failure' ||
    badge === 'Falhou' ||
    badge === 'Erro' ||
    FAILED_STATES.has(rawState)
  let label = '—'
  let tone: ExecutionGraphStatusTone = 'st-idle'
  let semantic: ExecutionGraphTone = 'idle'
  if (badge === 'Executando') {
    label = '● Executando'
    tone = 'st-work'
    semantic = 'green'
  } else if (badge === 'Concluído' || badge === 'Concluido') {
    label = 'Concluído'
    tone = 'st-done'
    semantic = 'green'
  } else if (badge === 'Interrompido') {
    label = 'Interrompido'
    tone = 'st-error'
    semantic = 'idle'
  } else if (badge === 'Falhou' || badge === 'Erro') {
    label = 'Falhou'
    tone = 'st-error'
    semantic = 'amber'
  } else if (failed) {
    label = 'Falhou'
    tone = 'st-error'
    semantic = 'amber'
  } else if (badge === 'Aguardando') {
    label = 'Aguardando'
    tone = 'st-wait'
    semantic = 'idle'
  } else if (!badge && rawState) {
    if (FAILED_STATES.has(rawState)) {
      label = 'Falhou'
      tone = 'st-error'
      semantic = 'amber'
    } else if (STOPPED_STATES.has(rawState)) {
      label = workerStateLabel(rawState)
      tone = `st-${workerStateTone(rawState)}`
      semantic = 'idle'
    } else if (WORKING_STATES.has(rawState) || (insight?.inProgress === true && !activeState && !usageState)) {
      label = `● ${workerStateLabel(rawState || 'working')}`
      tone = 'st-work'
      semantic = 'green'
    } else if (rawState === 'blocked') {
      label = workerStateLabel(rawState)
      tone = 'st-wait'
      semantic = 'amber'
    } else if (rawState === 'waiting' || rawState === 'pending' || rawState === 'queued') {
      label = workerStateLabel(rawState)
      tone = `st-${workerStateTone(rawState)}`
      semantic = 'idle'
    } else if (
      rawState === 'succeeded' ||
      rawState === 'completed' ||
      rawState === 'success' ||
      rawState === 'done'
    ) {
      label = workerStateLabel(rawState)
      tone = 'st-done'
      semantic = 'green'
    } else {
      label = cleanText(usageState) || cleanText(activeState) || cleanText(insight?.status) || '—'
      tone = 'st-idle'
      semantic = 'idle'
    }
  } else if (!timelineNode && !activeState && insight) {
    if (insight.inProgress === true) {
      label = '● Executando'
      tone = 'st-work'
      semantic = 'green'
    } else {
      label = workerStateLabel(insight.status)
      tone = `st-${workerStateTone(insight.status)}`
      semantic = FAILED_STATES.has(normalizeState(insight.status))
        ? 'amber'
        : STOPPED_STATES.has(normalizeState(insight.status))
          ? 'idle'
          : semantic
    }
  } else if (badge) {
    label = badge
    tone = 'st-idle'
    semantic = 'idle'
  }
  if (failed) {
    label = 'Falhou'
    tone = 'st-error'
    semantic = 'amber'
  }
  const title = label === '—' ? 'Estado do worker desconhecido' : `Estado do worker: ${label}`
  return { label, tone, title, semantic, failed }
}

function rootStatusTone(status: TaskFlowItem['status']): ExecutionGraphStatusTone {
  if (status === 'needs-you') return 'st-needs'
  if (status === 'in-progress') return 'st-work'
  if (status === 'reviewing') return 'st-rev'
  if (status === 'waiting') return 'st-wait'
  if (status === 'blocked') return 'st-error'
  if (status === 'done') return 'st-done'
  return 'st-idle'
}

function hasRelevantCacheMiss(usage: DispatchUsage | undefined): boolean {
  return roundSeriesHasCacheMiss(usage?.rounds)
}

function sessionBotRef(
  sessionBots: ExecutionGraphInput['sessionBots'],
  chatId: string,
  sessionId: string,
  messageId = ''
): { botId?: string; botName?: string } | undefined {
  if (!sessionBots) return undefined
  for (const key of [sessionId, chatId, messageId]) {
    const owner = resolveDelegatedSessionBotOwner(sessionBots, key)
    if (owner) return owner
  }
  const keys = [chatId, sessionId, messageId].map(normKey).filter(Boolean)
  for (const key of keys) {
    const direct = sessionBots[key]
    if (direct) return direct
    const matched = Object.entries(sessionBots).find(([candidate]) => normKey(candidate) === key)
    if (matched) return matched[1]
  }
  return undefined
}

function resolveHandoffBot(
  input: ExecutionGraphInput,
  handoff?: ItemInsightHandoff,
  session?: DelegatedSessionUsage
): {
  botId: string
  botName: string
  folder: string
  hostId: string
  avatar?: AvatarSource
  accentHex?: string
} {
  const targetId = cleanText(handoff?.targetBotId || handoff?.botId || session?.targetBotId || session?.botId)
  const targetName = cleanText(handoff?.targetBotName || session?.targetBotName)
  const chatId = cleanText(handoff?.chatId || handoff?.sessionId || session?.chatId || session?.sessionId)
  const sessionId = cleanText(handoff?.sessionId || session?.sessionId)
  const messageId = cleanText(
    handoff?.messageId || handoff?.handoffMessageId || session?.messageId || session?.handoffMessageId
  )
  const folderHint = cleanText(handoff?.targetBotFolder || session?.targetBotFolder)
  const bots = input.bots ?? []
  const ref = sessionBotRef(input.sessionBots, chatId, sessionId, messageId)
  const explicitId = targetId || cleanText(ref?.botId)
  const explicitName = targetName || cleanText(ref?.botName)
  const flow = resolveItemFlowBots(input.item, bots)
  let matched = findBotByIdentity(bots, explicitId, explicitName)
  if (!matched) {
    matched = resolveHandoffTargetBot(bots, {
      sessionBot: ref ?? null,
      messageToHandle: explicitName || explicitId || null,
      launchDirectory: folderHint ? `/.orca/bots/${folderHint}` : null
    })
  }
  if (!matched && folderHint) matched = matchBotByExactToken(bots, folderHint)
  if (!matched && !explicitId && !explicitName) {
    const executor = flow.executor
    if (executor) {
      matched =
        findBotByIdentity(bots, executor.botId, executor.botName) ??
        matchBotByExactToken(bots, executor.botName || executor.botId || null)
    }
    if (!matched) {
      for (const token of [
        input.item.handoffTargetBotId,
        input.item.handoffTargetName,
        input.item.assigneeBotName
      ]) {
        const found = matchBotByExactToken(bots, token)
        if (found) {
          matched = found
          break
        }
      }
    }
  }
  const fallbackExecutor = !explicitId && !explicitName ? flow.executor : undefined
  const itemTargetId = !explicitId && !explicitName ? cleanText(input.item.handoffTargetBotId) : ''
  const itemTargetName =
    !explicitId && !explicitName
      ? cleanText(input.item.handoffTargetName) || cleanText(input.item.assigneeBotName)
      : ''
  const botId = cleanText(matched?.id) || explicitId || cleanText(fallbackExecutor?.botId) || itemTargetId
  const botName =
    cleanText(matched?.name) ||
    explicitName ||
    cleanText(fallbackExecutor?.botName) ||
    itemTargetName ||
    botId
  const folder =
    cleanText(matched?.folder) ||
    folderHint ||
    cleanText(fallbackExecutor?.folder)
  const hostId =
    cleanText(matched?.hostId) ||
    cleanText(handoff?.targetBotHostId) ||
    cleanText(session?.targetBotHostId) ||
    cleanText(handoff?.hostId) ||
    cleanText(fallbackExecutor?.hostId)
  const avatar = matched?.avatar ?? fallbackExecutor?.avatar
  const accentHex = cleanText(matched?.accentHex) || cleanText(fallbackExecutor?.accentHex)
  return {
    botId,
    botName,
    folder,
    hostId,
    ...(avatar ? { avatar } : {}),
    ...(accentHex ? { accentHex } : {})
  }
}

function compareWorkers(a: ExecutionGraphNode, b: ExecutionGraphNode): number {
  const aStart = finiteTimestamp(a.startedAtMs)
  const bStart = finiteTimestamp(b.startedAtMs)
  if (aStart !== undefined && bStart !== undefined && aStart !== bStart) return aStart - bStart
  if (aStart !== undefined && bStart === undefined) return -1
  if (aStart === undefined && bStart !== undefined) return 1
  const aOrdinal = a.insight?.ordinal
  const bOrdinal = b.insight?.ordinal
  if (
    typeof aOrdinal === 'number' &&
    typeof bOrdinal === 'number' &&
    Number.isFinite(aOrdinal) &&
    Number.isFinite(bOrdinal) &&
    aOrdinal !== bOrdinal
  ) {
    return aOrdinal - bOrdinal
  }
  const aOrder = a.timelineNode?.order
  const bOrder = b.timelineNode?.order
  if (
    typeof aOrder === 'number' &&
    typeof bOrder === 'number' &&
    Number.isFinite(aOrder) &&
    Number.isFinite(bOrder) &&
    aOrder !== bOrder
  ) {
    return aOrder - bOrder
  }
  return a.id.localeCompare(b.id)
}

function groupBatches(children: ExecutionGraphNode[], nowMs: number): ExecutionGraphNode[][] {
  const sorted = children.slice().sort(compareWorkers)
  const batches: ExecutionGraphNode[][] = []
  let current: ExecutionGraphNode[] | null = null
  let currentMaxEnd = -Infinity
  for (const child of sorted) {
    const start = finiteTimestamp(child.startedAtMs)
    if (start === undefined) {
      current = null
      batches.push([child])
      continue
    }
    const completed = finiteTimestamp(child.completedAtMs)
    const duration = finiteNonNegative(child.durationMs)
    const inferredEnd =
      completed !== undefined
        ? completed
        : child.inProgress === true
          ? Math.max(start + 1, nowMs)
          : start + Math.max(1, duration ?? 1)
    const end = Math.max(start + 1, inferredEnd)
    if (current && start < currentMaxEnd) {
      current.push(child)
      currentMaxEnd = Math.max(currentMaxEnd, end)
    } else {
      current = [child]
      batches.push(current)
      currentMaxEnd = end
    }
  }
  return batches
}

function createWorkerBadge(peakPct: number | undefined, durationLabel: string): string {
  const peakText = peakPct !== undefined ? `${Math.round(peakPct)}%` : ''
  if (peakText && durationLabel) return `${peakText} · ${durationLabel}`
  if (peakText) return `${peakText} · —`
  if (durationLabel) return durationLabel
  return '—'
}

function createRootBadge(
  peakPct: number | undefined,
  roundCount: number | undefined,
  durationLabel: string,
  localize: (text: string) => string
): string {
  const peakText = peakPct !== undefined ? `${Math.round(peakPct)}%` : ''
  const roundText =
    typeof roundCount === 'number' && roundCount > 0
      ? localize(formatRoundCount(roundCount))
      : ''
  if (peakText && roundText) return `${peakText} · ${roundText}`
  if (peakText && durationLabel) return `${peakText} · ${durationLabel}`
  if (peakText) return `${peakText} · —`
  if (roundText) return roundText
  if (durationLabel) return durationLabel
  return '—'
}

function createDelegatedBadge(
  node: ExecutionGraphNode,
  localize: (text: string) => string
): string {
  const peakText =
    node.contextMeasured && node.peakPct !== undefined ? `${Math.round(node.peakPct)}%` : ''
  const roundCount = node.roundCount ?? 0
  const roundText = roundCount > 0 ? localize(formatRoundCount(roundCount)) : ''
  if (peakText && roundText) return `${peakText} · ${roundText}`
  if (peakText) return peakText
  if (roundText) return roundText
  if (node.startedAtMs !== undefined && node.completedAtMs !== undefined && node.completedAtMs >= node.startedAtMs) {
    return formatDurationPrecise(node.completedAtMs - node.startedAtMs)
  }
  return '—'
}

function participantFor(
  participants: readonly ItemParticipantBot[],
  botId: string | undefined,
  botName: string | undefined
): ItemParticipantBot | undefined {
  const id = normKey(botId)
  const name = normKey(botName)
  return participants.find(
    (participant) =>
      (id && normKey(participant.botId) === id) ||
      (name && normKey(participant.botName) === name)
  )
}

function participantCorpus(participant: ItemParticipantBot | undefined): string {
  return participant ? `${participant.botName} ${participant.folder ?? ''}`.toLowerCase() : ''
}

function isAuditorIdentity(name: string, folder: string, participant?: ItemParticipantBot): boolean {
  return /auditor|audit/i.test(`${name} ${folder} ${participantCorpus(participant)}`)
}

function applySessionTelemetry(
  node: ExecutionGraphNode,
  session: DelegatedSessionUsage,
  ownerBot: ExecutionGraphBotRef | undefined,
  bots: readonly ExecutionGraphBotRef[]
): void {
  node.delegatedSession = session
  if (!node.sessionId) node.sessionId = cleanText(session.sessionId) || undefined
  if (!node.chatId) node.chatId = cleanText(session.chatId ?? session.sessionId) || undefined
  if (!node.messageId) {
    node.messageId = cleanText(session.messageId ?? session.handoffMessageId) || undefined
  }
  if (!node.subject) node.subject = cleanText(session.subject) || undefined
  if (node.startedAtMs === undefined) node.startedAtMs = finiteTimestamp(session.createdAtMs)
  if (session.tokens) node.tokens = session.tokens
  const series =
    session.rounds && session.rounds.total > 0 && session.rounds.rounds.length > 0
      ? session.rounds
      : undefined
  if (series) {
    node.rounds = series
    node.roundCount = series.total > 0 ? series.total : series.rounds.length
  }
  const matchedBot = findBotByIdentity(
    bots,
    session.targetBotId ?? session.botId,
    session.targetBotName
  )
  const cap = effectiveContextCap(
    session.modelContextLimit ?? matchedBot?.modelContextLimit ?? ownerBot?.modelContextLimit
  )
  node.contextLimit = cap
  const peakView = formatExecutionPeakContext(
    series ? finiteNonNegative(series.peakContext) : undefined,
    cap
  )
  if (peakView?.pct !== undefined) {
    node.peakContextTokens = peakView.tokens
    node.peakPct = peakView.pct
    node.contextAlert = executionGraphContextAlert(node.peakPct, roundSeriesHasCacheMiss(series))
    node.contextMeasured = true
  }
}

function sessionKeysForHandoff(handoff: ItemInsightHandoff | undefined): Array<string | undefined> {
  if (!handoff) return []
  return [handoff.sessionId, handoff.chatId, handoff.id, handoff.messageId, handoff.handoffMessageId]
}

function sessionKeysForSession(session: DelegatedSessionUsage): Array<string | undefined> {
  return [session.sessionId, session.chatId, session.messageId, session.handoffMessageId]
}

export function buildExecutionGraph(input: ExecutionGraphInput): ExecutionGraph {
  const localize = input.localize ?? ((text: string) => text)
  const item = input.item
  const delegatedSessions = Array.isArray(item.usage?.delegatedSessions)
    ? item.usage.delegatedSessions
    : []
  const ownerBot = input.ownerBot
  const insights = input.insights
  const usage = item.usage
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now()
  const bots = input.bots ?? []
  const dispatchUsages = usage?.dispatches ?? {}
  const usageEntries = Object.entries(dispatchUsages)

  const insightByKey = new Map<string, ItemInsightWorker>()
  const registerInsight = (worker: ItemInsightWorker | undefined): void => {
    const key = normKey(worker?.dispatchId)
    if (key && worker && !insightByKey.has(key)) insightByKey.set(key, worker)
  }
  const insightWorkers = Array.isArray(insights?.workers?.items) ? insights.workers.items : []
  for (const worker of insightWorkers) registerInsight(worker)
  const insightHandoffs = Array.isArray(insights?.handoffs) ? insights.handoffs : []
  for (const handoff of insightHandoffs) {
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) registerInsight(worker)
  }

  const participants = resolveItemParticipants(
    synthesizeItemParticipantSource(item, insightHandoffs),
    bots,
    input.sessionBots ?? null
  )
  const findValidatorParticipant = (botId: string | undefined, botName: string | undefined): ItemParticipantBot | undefined => {
    const participant = participantFor(participants, botId, botName)
    return participant?.role === 'validator' ? participant : undefined
  }
  const timelineValidatorEntries: Array<{
    participant: ItemParticipantBot
    timeline: ItemTimelineNode
  }> = []
  const timelineValidatorSeen = new Set<string>()
  const matchesNamedToken = (text: string, name: string): boolean => {
    const token = normKey(name)
    if (!token) return false
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text)
  }
  for (const timeline of item.timelineNodes ?? []) {
    if (timeline.kind === 'worker' || timeline.kind === 'failure-branch') continue
    const corpus = normalizeState(
      `${timeline.title ?? ''} ${timeline.subtitle ?? ''} ${timeline.badge ?? ''} ${timeline.taskTitle ?? ''}`
    )
    if (!corpus) continue
    for (const bot of bots) {
      const name = cleanText(bot.name)
      if (!name || !matchesNamedToken(corpus, name)) continue
      const key = normKey(cleanText(bot.id) || name)
      if (timelineValidatorSeen.has(key)) continue
      const synthetic = resolveItemParticipants(
        {
          ownerBotId: item.ownerBotId,
          ownerBotName: item.ownerBotName,
          assigneeBotName: name,
          handoffTargetBotId: cleanText(bot.id) || null,
          handoffTargetName: name,
          usage: { delegatedSessions: [] }
        },
        bots,
        input.sessionBots ?? null
      )
      const validator = synthetic.find(
        (participant) => participant.role === 'validator' && normKey(participant.botName) === normKey(name)
      )
      if (!validator) continue
      timelineValidatorSeen.add(key)
      timelineValidatorEntries.push({ participant: validator, timeline })
    }
  }

  const timelineWorkers = (item.timelineNodes ?? []).filter((node) => node.kind === 'worker')
  const failureNodes = (item.timelineNodes ?? []).filter((node) => node.kind === 'failure-branch')
  const timelineByKey = new Map<string, ItemTimelineNode>()
  for (const node of timelineWorkers) {
    const key = normKey(node.dispatchId)
    if (key && !timelineByKey.has(key)) timelineByKey.set(key, node)
  }
  const usageByKey = new Map<string, { id: string; usage: DispatchUsage }>()
  for (const [id, entry] of usageEntries) {
    const key = normKey(id)
    if (key && entry && !usageByKey.has(key)) usageByKey.set(key, { id, usage: entry })
  }
  const activeWorkers: WorkerExecution[] = []
  const seenActiveWorkers = new Set<string>()
  const addActiveWorkers = (list: readonly WorkerExecution[] | undefined): void => {
    for (const worker of list ?? []) {
      const key = normKey(worker?.dispatchId)
      if (!key || !worker || seenActiveWorkers.has(key)) continue
      seenActiveWorkers.add(key)
      activeWorkers.push(worker)
    }
  }
  addActiveWorkers(ownerBot?.activeWorkers)
  for (const bot of input.bots ?? []) addActiveWorkers(bot.activeWorkers)
  const activeByKey = new Map<string, WorkerExecution>()
  for (const worker of activeWorkers) {
    const key = normKey(worker?.dispatchId)
    if (key && worker && !activeByKey.has(key)) activeByKey.set(key, worker)
  }

  const rawIdByKey = new Map<string, string>()
  const workerKeys: string[] = []
  const workerSeen = new Set<string>()
  const registerWorkerKey = (rawId: string | null | undefined): string => {
    const raw = cleanText(rawId)
    const key = normKey(raw)
    if (!key) return ''
    if (!rawIdByKey.has(key)) rawIdByKey.set(key, raw)
    if (!workerSeen.has(key)) {
      workerSeen.add(key)
      workerKeys.push(key)
    }
    return key
  }
  for (const id of item.linkedDispatches ?? []) registerWorkerKey(id)
  for (const worker of insightWorkers) registerWorkerKey(worker.dispatchId)
  for (const handoff of insightHandoffs) {
    for (const id of Array.isArray(handoff.workerDispatchIds) ? handoff.workerDispatchIds : []) {
      registerWorkerKey(id)
    }
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) {
      registerWorkerKey(worker?.dispatchId)
    }
  }
  for (const [id] of usageEntries) registerWorkerKey(id)
  for (const node of timelineWorkers) registerWorkerKey(node.dispatchId)

  const coordinatorNodes: ExecutionGraphNode[] = []
  const validatorNodes: ExecutionGraphNode[] = []
  const allDelegatedNodes: ExecutionGraphNode[] = []
  const claimedParent = new Map<string, string>()
  const claimedCountByNode = new Map<string, number>()
  const sessionToNode = new Map<string, ExecutionGraphNode>()
  const validatorExplicitDispatchIds = new Map<string, Set<string>>()
  const registerSessionKeys = (node: ExecutionGraphNode, keys: Array<string | undefined>): void => {
    for (const raw of keys) {
      const key = normKey(raw)
      if (key && !sessionToNode.has(key)) sessionToNode.set(key, node)
    }
  }
  const claimCoordinatorWorker = (workerId: string | undefined, nodeId: string): void => {
    const key = normKey(workerId)
    if (!key) return
    if (!claimedParent.has(key)) {
      claimedParent.set(key, nodeId)
      claimedCountByNode.set(nodeId, (claimedCountByNode.get(nodeId) ?? 0) + 1)
    }
  }
  const registerValidatorDispatchIds = (nodeId: string, ids: Array<string | undefined>): void => {
    let set = validatorExplicitDispatchIds.get(nodeId)
    if (!set) {
      set = new Set<string>()
      validatorExplicitDispatchIds.set(nodeId, set)
    }
    for (const raw of ids) {
      const key = normKey(raw)
      if (key) set.add(key)
    }
  }

  const buildDelegatedNode = (
    kind: 'handoff' | 'validator',
    nodeId: string,
    handoff: ItemInsightHandoff | undefined,
    session: DelegatedSessionUsage | undefined
  ): ExecutionGraphNode => {
    const matchingSession =
      session ??
      (handoff
        ? delegatedSessions.find((candidate) => {
            const handoffKeys = sessionKeysForHandoff(handoff).map(normKey).filter(Boolean)
            if (handoffKeys.length === 0) return false
            return sessionKeysForSession(candidate).some((key) => {
              const norm = normKey(key)
              return Boolean(norm) && handoffKeys.includes(norm)
            })
          })
        : undefined)
    const target = resolveHandoffBot(input, handoff, matchingSession)
    const participant = findValidatorParticipant(target.botId, target.botName) ?? participantFor(participants, target.botId, target.botName)
    const name = cleanText(target.botName) || cleanText(participant?.botName) || cleanText(target.botId)
    const subject = cleanText(handoff?.subject ?? matchingSession?.subject)
    const chatId = cleanText(
      handoff?.chatId ?? handoff?.sessionId ?? matchingSession?.chatId ?? matchingSession?.sessionId
    )
    const sessionId = cleanText(handoff?.sessionId ?? matchingSession?.sessionId ?? chatId)
    const messageId = cleanText(
      handoff?.messageId ?? handoff?.handoffMessageId ?? matchingSession?.messageId ?? matchingSession?.handoffMessageId
    )
    const node = baseNode(nodeId, kind, 'root')
    node.subtitle =
      subject ||
      (chatId ? `chat ${shortId(chatId)}` : '') ||
      messageId ||
      localize(kind === 'validator' ? 'Validação' : 'Coordenação')
    node.tone = 'purple'
    node.handoffId = handoff?.id ?? session?.messageId ?? handoff?.id
    node.sessionId = sessionId || undefined
    node.chatId = chatId || undefined
    node.messageId = messageId || undefined
    node.botId = cleanText(target.botId) || cleanText(participant?.botId) || undefined
    node.botName = name || undefined
    node.botFolder = cleanText(target.folder) || cleanText(participant?.folder) || undefined
    node.hostId = cleanText(target.hostId) || cleanText(participant?.hostId) || undefined
    const avatar = target.avatar ?? participant?.avatar
    if (avatar) node.avatar = avatar
    const accentHex = cleanText(target.accentHex) || cleanText(participant?.accentHex)
    if (accentHex) node.accentHex = accentHex
    const workspaceId = cleanText(handoff?.workspaceId ?? session?.workspaceId)
    if (workspaceId) node.workspaceId = workspaceId
    if (subject) node.subject = subject
    const startedAtMs =
      finiteTimestamp(handoff?.createdAtMs) ?? finiteTimestamp(matchingSession?.createdAtMs)
    if (startedAtMs !== undefined) node.startedAtMs = startedAtMs
    if (kind === 'validator') {
      const auditor = isAuditorIdentity(name, node.botFolder ?? '', participant)
      const roleLabel = localize(auditor ? 'Auditor' : 'Validador')
      node.roleTag = roleLabel
      node.label = name || roleLabel
      node.statusLabel = roleLabel
      node.statusTitle = localize(
        `${auditor ? 'Sessão de auditoria' : 'Sessão de validação'}${name ? ` de ${name}` : ''}`
      )
    } else {
      node.roleTag = localize('Coordenador')
      node.label = name || localize('Handoff')
      node.statusLabel = localize('Handoff')
      node.statusTitle = localize('Handoff')
    }
    node.statusTone = 'st-rev'
    node.badge = '—'
    return node
  }

  for (const handoff of insightHandoffs) {
    const handoffId =
      cleanText(handoff.id) ||
      cleanText(handoff.sessionId) ||
      cleanText(handoff.chatId) ||
      `insight-${allDelegatedNodes.length}`
    const target = resolveHandoffBot(input, handoff, undefined)
    const isValidator = Boolean(findValidatorParticipant(target.botId, target.botName))
    const kind = isValidator ? 'validator' : 'handoff'
    const nodeId = isValidator ? `validator:${handoffId}` : `handoff:${handoffId}`
    const node = buildDelegatedNode(kind, nodeId, handoff, undefined)
    registerSessionKeys(node, sessionKeysForHandoff(handoff))
    const dispatchIds = [
      ...(Array.isArray(handoff.workerDispatchIds) ? handoff.workerDispatchIds : []),
      ...(Array.isArray(handoff.workers) ? handoff.workers.map((worker) => worker?.dispatchId) : [])
    ]
    if (isValidator) {
      registerValidatorDispatchIds(node.id, dispatchIds)
      validatorNodes.push(node)
    } else {
      for (const dispatchId of dispatchIds) claimCoordinatorWorker(dispatchId, node.id)
      coordinatorNodes.push(node)
    }
    allDelegatedNodes.push(node)
  }

  for (const session of delegatedSessions) {
    const keys = sessionKeysForSession(session)
    const matched = keys
      .map((key) => sessionToNode.get(normKey(key)))
      .find((candidate): candidate is ExecutionGraphNode => Boolean(candidate))
    if (matched) {
      const sessionBot = resolveHandoffBot(input, undefined, session)
      if (!cleanText(matched.botId) && sessionBot.botId) matched.botId = sessionBot.botId
      if (!cleanText(matched.botName) && sessionBot.botName) matched.botName = sessionBot.botName
      const genericLabel = localize('Handoff')
      if (
        sessionBot.botName &&
        (!cleanText(matched.label) || matched.label === genericLabel || matched.label === matched.botId)
      ) {
        matched.label = sessionBot.botName
      }
      if (!matched.botFolder && sessionBot.folder) matched.botFolder = sessionBot.folder
      if (!matched.hostId && sessionBot.hostId) matched.hostId = sessionBot.hostId
      if (!matched.avatar && sessionBot.avatar) matched.avatar = sessionBot.avatar
      if (!matched.accentHex && sessionBot.accentHex) matched.accentHex = sessionBot.accentHex
      if (!matched.delegatedSession) applySessionTelemetry(matched, session, ownerBot, bots)
      registerSessionKeys(matched, keys)
      if (!matched.chatId) matched.chatId = cleanText(session.chatId ?? session.sessionId) || undefined
      if (!matched.sessionId) matched.sessionId = cleanText(session.sessionId) || undefined
      if (!matched.messageId) matched.messageId = cleanText(session.messageId ?? session.handoffMessageId) || undefined
      const dispatchIds = Array.isArray(session.workerDispatchIds) ? session.workerDispatchIds : []
      if (matched.kind === 'validator') {
        registerValidatorDispatchIds(matched.id, dispatchIds)
      } else {
        for (const id of dispatchIds) claimCoordinatorWorker(id, matched.id)
      }
      continue
    }
    const target = resolveHandoffBot(input, undefined, session)
    const isValidator = Boolean(findValidatorParticipant(target.botId, target.botName))
    const handoffId =
      cleanText(session.sessionId) ||
      cleanText(session.messageId) ||
      `delegated-${allDelegatedNodes.length}`
    const nodeId = isValidator ? `validator:${handoffId}` : `handoff:${handoffId}`
    const node = buildDelegatedNode(isValidator ? 'validator' : 'handoff', nodeId, undefined, session)
    applySessionTelemetry(node, session, ownerBot, bots)
    registerSessionKeys(node, keys)
    const dispatchIds = Array.isArray(session.workerDispatchIds) ? session.workerDispatchIds : []
    if (isValidator) {
      registerValidatorDispatchIds(node.id, dispatchIds)
      validatorNodes.push(node)
    } else {
      for (const id of dispatchIds) claimCoordinatorWorker(id, node.id)
      coordinatorNodes.push(node)
    }
    allDelegatedNodes.push(node)
  }

  const workers: ExecutionGraphNode[] = []
  for (const key of workerKeys) {
    const insight = insightByKey.get(key)
    const timelineNode = timelineByKey.get(key)
    const usageEntry = usageByKey.get(key)
    const activeWorker = activeByKey.get(key)
    const rawId =
      cleanText(insight?.dispatchId) ||
      cleanText(timelineNode?.dispatchId) ||
      cleanText(usageEntry?.id) ||
      rawIdByKey.get(key) ||
      key
    const dispatchId = rawId || key
    const dispatchUsage = usageEntry?.usage
    const failureNode =
      failureNodes.find((failure) => normKey(failure.dispatchId) === key) ??
      (timelineNode?.tone === 'failure'
        ? failureNodes.find((failure) => !cleanText(failure.dispatchId))
        : undefined)
    const display = insight ? insightWorkerDisplay(insight, friendlyDispatchLabel(dispatchId, input.ordinals)) : null
    const stageLabel = localize(display?.stageLabel ?? '')
    const taskTitle =
      cleanText(display?.title) ||
      cleanText(timelineNode?.taskTitle) ||
      cleanText(timelineNode?.title) ||
      cleanText(dispatchUsage?.taskTitle)
    const host = cleanText(timelineNode?.host ?? activeWorker?.host)
    const hostDetail = cleanText(timelineNode?.hostDetail ?? activeWorker?.hostDetail)
    const agent = timelineNode?.agent ?? activeWorker?.agent
    const agentIconSrc = timelineNode?.agentIconSrc ?? activeWorker?.agentIconSrc
    const modelStatus = timelineNode?.modelStatus ?? activeWorker?.modelStatus
    let modelLabel = cleanText(timelineNode?.modelLabel ?? activeWorker?.modelLabel)
    const resolvedModel = resolveExecutionModel([{ agent, modelLabel, modelStatus }])
    let modelShort = ''
    if (resolvedModel.label) {
      modelLabel = resolvedModel.label
      modelShort = shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)
    } else if (cleanText(dispatchUsage?.model)) {
      modelLabel = `${cleanText(dispatchUsage?.model)}${cleanText(dispatchUsage?.effort) ? `#${cleanText(dispatchUsage?.effort)}` : ''}`
      modelShort =
        shortModelDisplayName(modelLabel) || shortModelName(cleanText(dispatchUsage?.model)) || cleanText(dispatchUsage?.model)
    } else if (cleanText(insight?.model)) {
      modelLabel = `${cleanText(insight?.model)}${cleanText(insight?.effort) ? `#${cleanText(insight?.effort)}` : ''}`
      modelShort =
        shortModelDisplayName(modelLabel) || shortModelName(cleanText(insight?.model)) || cleanText(insight?.model)
    }
    const startedAtMs =
      finiteTimestamp(dispatchUsage?.dispatchedAtMs) ??
      finiteTimestamp(insight?.startedAtMs) ??
      finiteTimestamp(activeWorker?.startedAtMs) ??
      finiteTimestamp(timelineNode?.timestampMs)
    const completedAtMs =
      finiteTimestamp(dispatchUsage?.completedAtMs) ?? finiteTimestamp(insight?.completedAtMs)
    const activeState = normalizeState(activeWorker?.state)
    const usageState = normalizeState(dispatchUsage?.workerState ?? dispatchUsage?.dispatchStatus ?? dispatchUsage?.dockState)
    const status = resolveWorkerStatus(timelineNode, activeState, usageState, insight, failureNode)
    const inProgress =
      insight?.inProgress === true ||
      dispatchUsage?.timingStatus === 'running' ||
      WORKING_STATES.has(activeState) ||
      WORKING_STATES.has(usageState) ||
      cleanText(timelineNode?.badge) === 'Executando'
    const roundsPeak = finiteNonNegative(dispatchUsage?.rounds?.peakContext)
    const insightPeak = finiteNonNegative(insight?.peakContextTokens)
    const peakContextTokens =
      roundsPeak !== undefined && roundsPeak > 0 ? roundsPeak : insightPeak ?? roundsPeak
    const contextLimit = effectiveContextCap(
      insight?.contextLimit ?? dispatchUsage?.modelContextLimit ?? timelineNode?.modelContextLimit
    )
    const peakView = formatExecutionPeakContext(peakContextTokens, contextLimit)
    const peakPct = peakView?.pct
    const cacheMiss = hasRelevantCacheMiss(dispatchUsage)
    const contextAlert = executionGraphContextAlert(peakPct, cacheMiss) || status.failed
    const usageDuration = dispatchUsage ? formatDispatchDuration(dispatchUsage, nowMs) : '—'
    let durationLabel = usageDuration !== '—' ? usageDuration : ''
    let durationMs = dispatchUsage ? dispatchDurationMs(dispatchUsage, nowMs) : undefined
    if (!durationLabel) {
      const insightDuration = finiteNonNegative(insight?.durationMs)
      const insightStart = finiteTimestamp(insight?.startedAtMs)
      const insightEnd = finiteTimestamp(insight?.completedAtMs)
      const fallbackMs =
        insightDuration ??
        (insightStart !== undefined && insightEnd !== undefined && insightEnd >= insightStart
          ? insightEnd - insightStart
          : undefined)
      if (fallbackMs !== undefined) {
        durationMs = fallbackMs
        durationLabel = formatDurationPrecise(fallbackMs)
      }
    }
    const semantic: ExecutionGraphTone =
      status.failed || contextAlert || cacheMiss ? 'amber' : status.semantic
    const node = baseNode(`worker:${dispatchId}`, 'worker', claimedParent.get(key) ?? 'root')
    node.label = display?.label || friendlyDispatchLabel(dispatchId, input.ordinals)
    node.stageLabel = stageLabel || undefined
    node.taskTitle = taskTitle || undefined
    node.subtitle =
      [stageLabel, taskTitle].filter(Boolean).join(' · ') ||
      modelShort ||
      host ||
      dispatchId ||
      localize('—')
    node.badge = createWorkerBadge(peakPct, durationLabel)
    node.tone = semantic
    node.statusLabel = localize(status.label)
    node.statusTone = status.tone
    node.statusTitle = localize(status.title)
    node.roleTag = localize(status.label)
    node.dispatchId = dispatchId
    if (timelineNode) node.timelineNode = timelineNode
    if (insight) node.insight = insight
    if (dispatchUsage) node.usage = dispatchUsage
    if (startedAtMs !== undefined) node.startedAtMs = startedAtMs
    if (completedAtMs !== undefined) node.completedAtMs = completedAtMs
    if (durationMs !== undefined) node.durationMs = durationMs
    node.durationLabel =
      durationLabel ||
      (durationMs !== undefined ? formatDurationPrecise(durationMs) : undefined)
    node.inProgress = inProgress
    if (peakContextTokens !== undefined) node.peakContextTokens = peakContextTokens
    node.contextLimit = contextLimit
    if (peakPct !== undefined) {
      node.peakPct = peakPct
      node.contextMeasured = true
    }
    node.contextAlert = contextAlert
    if (typeof insight?.tokensTotal === 'number' && Number.isFinite(insight.tokensTotal)) {
      node.tokensTotal = insight.tokensTotal
    }
    const failureSummary = cleanText(
      failureNode?.subtitle ||
        failureNode?.reasonSummary ||
        timelineNode?.reasonSummary
    )
    const rawFailure = cleanText(failureNode?.reasonRaw || timelineNode?.reasonRaw)
    if (failureSummary) node.failureSummary = failureSummary
    if (rawFailure) node.rawFailure = rawFailure
    const workspaceId = cleanText(timelineNode?.workspaceId ?? activeWorker?.workspaceId)
    const worktreeBranch = cleanText(timelineNode?.worktreeBranch ?? activeWorker?.worktreeBranch)
    const worktreeIdentityKey = cleanText(
      timelineNode?.worktreeIdentityKey ?? activeWorker?.worktreeIdentityKey
    )
    const agentSessionId = cleanText(activeWorker?.agentSessionId)
    if (workspaceId) node.workspaceId = workspaceId
    if (worktreeBranch) node.worktreeBranch = worktreeBranch
    if (worktreeIdentityKey) node.worktreeIdentityKey = worktreeIdentityKey
    if (agentSessionId) node.agentSessionId = agentSessionId
    const hostId = cleanText(timelineNode?.hostId ?? activeWorker?.hostId)
    if (hostId) node.hostId = hostId
    if (host) node.host = host
    if (hostDetail) node.hostDetail = hostDetail
    if (agent) node.agent = agent
    node.agentIconSrc = resolveWorkerAgentIconSrc({
      agentIconSrc,
      agent: agent ?? undefined,
      model: dispatchUsage?.model
    })
    if (modelLabel) node.modelLabel = modelLabel
    if (modelStatus) node.modelStatus = modelStatus
    if (modelShort) node.modelShort = modelShort
    if (timelineNode?.timestampMs !== undefined) node.timestampMs = timelineNode.timestampMs
    const runningWorker = inProgress || status.tone === 'st-work'
    const currentTool = runningWorker ? cleanText(activeWorker?.currentTool) : ''
    if (currentTool) node.currentTool = currentTool.slice(0, 90)
    node.executionActive = Boolean(activeWorker)
    workers.push(node)
  }

  const sortedWorkers = workers.slice().sort(compareWorkers)
  const workerRoundIndex = new Map<string, number>()
  sortedWorkers.forEach((worker, index) => {
    workerRoundIndex.set(worker.id, index + 1)
    worker.roundLabel = `R${index + 1}`
    worker.label = `${worker.roundLabel} · ${worker.label}`
  })

  const workersByDispatchKey = new Map<string, ExecutionGraphNode>()
  for (const worker of sortedWorkers) {
    const key = normKey(worker.dispatchId)
    if (key && !workersByDispatchKey.has(key)) workersByDispatchKey.set(key, worker)
  }

  const validatorValidatedWorkers = new Map<string, ExecutionGraphNode[]>()
  const validatorTime = (node: ExecutionGraphNode): number | undefined =>
    finiteTimestamp(node.startedAtMs) ?? finiteTimestamp(node.delegatedSession?.createdAtMs)
  const workerEnd = (worker: ExecutionGraphNode): number => {
    const completed = finiteTimestamp(worker.completedAtMs)
    if (completed !== undefined) return completed
    if (worker.inProgress === true) return Number.POSITIVE_INFINITY
    return finiteTimestamp(worker.startedAtMs) ?? Number.NEGATIVE_INFINITY
  }
  const sortedValidators = validatorNodes
    .slice()
    .sort((a, b) => {
      const aTime = validatorTime(a)
      const bTime = validatorTime(b)
      if (aTime !== undefined && bTime !== undefined && aTime !== bTime) return aTime - bTime
      if (aTime !== undefined && bTime === undefined) return -1
      if (aTime === undefined && bTime !== undefined) return 1
      return a.id.localeCompare(b.id)
    })
  const assignValidatedWorkers = (validator: ExecutionGraphNode): void => {
    const explicit = validatorExplicitDispatchIds.get(validator.id)
    let validated: ExecutionGraphNode[] = []
    if (explicit && explicit.size > 0) {
      validated = sortedWorkers.filter((worker) => explicit.has(normKey(worker.dispatchId)))
    }
    if (validated.length === 0) {
      const time = validatorTime(validator)
      if (time === undefined) {
        validated = sortedWorkers.slice()
      } else {
        validated = sortedWorkers.filter((worker) => workerEnd(worker) <= time)
        if (validated.length === 0) {
          validated = sortedWorkers.filter((worker) => {
            const start = finiteTimestamp(worker.startedAtMs)
            return start !== undefined && start <= time
          })
        }
      }
    }
    validatorValidatedWorkers.set(validator.id, validated)
    if (validated.length === 1) {
      const round = workerRoundIndex.get(validated[0].id)
      if (round) {
        validator.roundLabel = `R${round}`
        const baseRole = (validator.roleTag ?? localize('Validador')).replace(/\s*\(R\d+\)$/, '')
        validator.roleTag = `${baseRole} (${validator.roundLabel})`
      }
    }
  }
  for (const validator of sortedValidators) assignValidatedWorkers(validator)

  const hasRoot = Boolean(usage?.principal) || allDelegatedNodes.length > 0 || workers.length > 0
  if (!hasRoot) {
    return {
      nodes: [],
      edges: [],
      width: EXEC_GRAPH_WIDTH,
      height: 0,
      isEmpty: true,
      rootId: null,
      macroChain: [],
      gantt: emptyExecutionGantt()
    }
  }

  const principal = usage?.principal
  const rootChatId = cleanText(item.chatId ?? principal?.chatId)
  const ownerName =
    cleanText(item.ownerBotName) ||
    cleanText(ownerBot?.name) ||
    cleanText(insights?.ownerBotName) ||
    localize('Bot principal')
  const rootNode = baseNode('root', 'root', null)
  const rootStatusLabel = localize(taskStatusLabel(item.status))
  const rootLimit = effectiveContextCap(principal?.modelContextLimit ?? ownerBot?.modelContextLimit)
  const rootPeakView = formatExecutionPeakContext(
    finiteNonNegative(principal?.rounds?.peakContext),
    rootLimit
  )
  const rootPeak = rootPeakView?.tokens
  const rootPeakPct = rootPeakView?.pct
  const rootDurationMs = itemDurationMs(usage, nowMs)
  const rootDurationLabel =
    rootDurationMs !== undefined ? formatDurationCoarse(rootDurationMs) : ''
  const rootRoundCount =
    principal?.rounds && principal.rounds.total > 0
      ? principal.rounds.total
      : principal?.rounds && principal.rounds.rounds.length > 0
        ? principal.rounds.rounds.length
        : undefined
  const rootChatPart = rootChatId ? `chat ${shortId(rootChatId)}` : localize('Coordenação do item')
  rootNode.label = ownerName
  rootNode.roleTag = localize('Bot principal')
  rootNode.subtitle = rootChatPart
  rootNode.badge =
    rootPeakPct !== undefined || rootRoundCount !== undefined
      ? createRootBadge(rootPeakPct, rootRoundCount, rootDurationLabel, localize)
      : rootDurationLabel || (rootChatId ? `chat ${shortId(rootChatId)}` : '—')
  rootNode.tone = 'blue'
  rootNode.statusLabel = rootStatusLabel
  rootNode.statusTone = rootStatusTone(item.status)
  rootNode.statusTitle = localize(`Status do item: ${rootStatusLabel}`)
  rootNode.botId = cleanText(ownerBot?.id) || cleanText(item.ownerBotId) || undefined
  rootNode.botName = ownerName
  rootNode.botFolder = cleanText(ownerBot?.folder) || cleanText(insights?.ownerBotFolder) || undefined
  const ownerParticipant = participantFor(participants, rootNode.botId, ownerName)
  const rootHostId = cleanText(ownerBot?.hostId) || cleanText(item.linkedWorkspaceHostId)
  if (rootHostId) rootNode.hostId = rootHostId
  if (ownerBot?.avatar ?? ownerParticipant?.avatar) rootNode.avatar = ownerBot?.avatar ?? ownerParticipant?.avatar
  if (ownerBot?.accentHex ?? ownerParticipant?.accentHex) {
    rootNode.accentHex = cleanText(ownerBot?.accentHex) || cleanText(ownerParticipant?.accentHex)
  }
  if (rootChatId) rootNode.chatId = rootChatId
  if (principal?.tokens) rootNode.tokens = principal.tokens
  if (principal?.rounds) rootNode.rounds = principal.rounds
  if (rootRoundCount !== undefined) rootNode.roundCount = rootRoundCount
  if (usage?.tokensPartial !== undefined) rootNode.tokensPartial = usage.tokensPartial
  if (principal?.modelContextLimit !== undefined) rootNode.modelContextLimit = principal.modelContextLimit
  if (finiteTimestamp(usage?.createdAtMs) !== undefined) rootNode.startedAtMs = usage?.createdAtMs
  if (finiteTimestamp(usage?.closedAtMs) !== undefined) rootNode.completedAtMs = usage?.closedAtMs
  if (rootDurationMs !== undefined) rootNode.durationMs = rootDurationMs
  rootNode.inProgress = usage?.timeStatus === 'running'
  if (rootPeak !== undefined) rootNode.peakContextTokens = rootPeak
  rootNode.contextLimit = rootLimit
  if (rootPeakPct !== undefined) {
    rootNode.peakPct = rootPeakPct
    rootNode.contextMeasured = true
  }
  rootNode.contextAlert = executionGraphContextAlert(
    rootPeakPct,
    roundSeriesHasCacheMiss(principal?.rounds)
  )
  if (usage?.timeStatus === 'closed') rootNode.timingStatus = 'completed'
  else if (usage?.timeStatus === 'running') rootNode.timingStatus = 'running'

  for (const node of coordinatorNodes) {
    node.roleTag = (claimedCountByNode.get(node.id) ?? 0) > 0 ? localize('Coordenador') : localize('Executor')
  }

  const applyBotFallbackTelemetry = (node: ExecutionGraphNode): void => {
    if (node.rounds) return
    const matched = findBotByIdentity(bots, node.botId, node.botName)
    if (!matched) return
    const series =
      matched.chatRounds && matched.chatRounds.rounds.length > 0 ? matched.chatRounds : undefined
    if (!series) return
    const usageId = normKey(matched.chatUsageId)
    const nodeKeys = [node.sessionId, node.chatId, node.handoffId, node.messageId]
      .map(normKey)
      .filter(Boolean)
    if (usageId && !nodeKeys.includes(usageId)) return
    if (!usageId && !node.chatId && !node.sessionId && !node.delegatedSession) return
    node.rounds = series
    node.roundCount = series.total > 0 ? series.total : series.rounds.length
    const cap = effectiveContextCap(node.contextLimit ?? matched.modelContextLimit ?? ownerBot?.modelContextLimit)
    node.contextLimit = cap
    const peakView = formatExecutionPeakContext(
      series ? finiteNonNegative(series.peakContext) : undefined,
      cap
    )
    if (peakView?.pct !== undefined) {
      node.peakContextTokens = peakView.tokens
      node.peakPct = peakView.pct
      node.contextAlert = executionGraphContextAlert(node.peakPct, roundSeriesHasCacheMiss(series))
      node.contextMeasured = true
    }
  }

  for (const node of [...coordinatorNodes, ...sortedValidators]) {
    applyBotFallbackTelemetry(node)
    node.badge = createDelegatedBadge(node, localize)
    if (node.kind === 'validator' && !node.label) node.label = node.roleTag ?? localize('Validador')
  }

  const ensureValidatorParticipants = (): void => {
    const entries: Array<{ participant: ItemParticipantBot; timeline?: ItemTimelineNode }> = [
      ...participants
        .filter((participant) => participant.role === 'validator')
        .map((participant) => ({ participant })),
      ...timelineValidatorEntries
    ]
    const seenEntry = new Set<string>()
    for (const entry of entries) {
      const participant = entry.participant
      const entryKey = normKey(participant.botId) || normKey(participant.botName)
      if (entryKey && seenEntry.has(entryKey)) continue
      if (entryKey) seenEntry.add(entryKey)
      const represented = sortedValidators.some(
        (node) =>
          (normKey(participant.botId) && normKey(node.botId) === normKey(participant.botId)) ||
          (normKey(participant.botName) && normKey(node.botName) === normKey(participant.botName)) ||
          (normKey(participant.sessionId) && normKey(node.sessionId) === normKey(participant.sessionId))
      )
      if (represented) continue
      const matchedTimeline =
        entry.timeline ??
        (item.timelineNodes ?? []).find((timeline) => {
          if (timeline.kind === 'worker' || timeline.kind === 'failure-branch') return false
          const corpus = normalizeState(`${timeline.title} ${timeline.subtitle} ${timeline.badge}`)
          return matchesNamedToken(corpus, participant.botName)
        })
      const auditor = isAuditorIdentity(participant.botName, participant.folder ?? '', participant)
      const roleLabel = localize(auditor ? 'Auditor' : 'Validador')
      const nodeId = `validator:bot:${cleanText(participant.botId) || cleanText(participant.botName)}`
      if (allDelegatedNodes.some((node) => node.id === nodeId)) continue
      const node = baseNode(nodeId, 'validator', 'root')
      node.label = participant.botName || roleLabel
      node.roleTag = roleLabel
      node.statusLabel = roleLabel
      node.statusTitle = localize(
        `${auditor ? 'Sessão de auditoria' : 'Sessão de validação'}${participant.botName ? ` de ${participant.botName}` : ''}`
      )
      node.statusTone = 'st-rev'
      node.tone = 'purple'
      node.botId = participant.botId || undefined
      node.botName = participant.botName || undefined
      node.botFolder = participant.folder || undefined
      node.hostId = participant.hostId || undefined
      node.avatar = participant.avatar
      node.accentHex = participant.accentHex
      node.sessionId = participant.sessionId || undefined
      node.chatId = participant.chatId || participant.sessionId || undefined
      node.dispatchId = participant.dispatchId || undefined
      if (participant.dispatchId) registerValidatorDispatchIds(node.id, [participant.dispatchId])
      if (matchedTimeline) {
        node.timelineNode = matchedTimeline
        node.timestampMs = finiteTimestamp(matchedTimeline.timestampMs)
        node.startedAtMs = finiteTimestamp(matchedTimeline.timestampMs)
        node.subtitle = cleanText(matchedTimeline.title) || node.subtitle
        if (matchedTimeline.host) node.host = matchedTimeline.host
      }
      node.badge = createDelegatedBadge(node, localize)
      validatorNodes.push(node)
      sortedValidators.push(node)
      allDelegatedNodes.push(node)
    }
  }
  ensureValidatorParticipants()
  for (const validator of validatorNodes) {
    if (!validatorValidatedWorkers.has(validator.id)) assignValidatedWorkers(validator)
  }

  const nodes = [rootNode, ...coordinatorNodes, ...validatorNodes, ...sortedWorkers]
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const edgeDrafts: EdgeDraft[] = []
  const edgeSeen = new Set<string>()
  const addEdge = (from: string, to: string, kind: ExecutionGraphEdgeKind): void => {
    if (!from || !to || from === to) return
    if (!nodeById.has(from) || !nodeById.has(to)) return
    const key = `${from}>${to}`
    if (edgeSeen.has(key)) return
    edgeSeen.add(key)
    edgeDrafts.push({ from, to, kind })
  }

  const primaryCoordinator = coordinatorNodes[0]
  const primarySourceId = primaryCoordinator?.id ?? rootNode.id
  for (const coordinator of coordinatorNodes) {
    addEdge(rootNode.id, coordinator.id, 'handoff')
  }

  for (const validator of validatorNodes) {
    const validated = validatorValidatedWorkers.get(validator.id) ?? []
    if (validated.length > 0) {
      for (const worker of validated) addEdge(worker.id, validator.id, 'validation')
    } else {
      addEdge(primarySourceId, validator.id, 'validation')
    }
  }

  const batches = groupBatches(sortedWorkers, nowMs)
  const batchIndexOfWorker = new Map<string, number>()
  batches.forEach((batch, index) => {
    for (const worker of batch) batchIndexOfWorker.set(worker.id, index)
  })
  const sourceForWorker = (worker: ExecutionGraphNode): string => {
    const claimed = worker.parentId
    if (claimed && claimed !== 'root' && nodeById.get(claimed)?.kind === 'handoff') return claimed
    return primarySourceId
  }
  const batchMinStart = (batch: ExecutionGraphNode[]): number | undefined => {
    const starts = batch
      .map((worker) => finiteTimestamp(worker.startedAtMs))
      .filter((value): value is number => value !== undefined)
    return starts.length > 0 ? Math.min(...starts) : undefined
  }
  for (let batchIndex = 0; batchIndex < batches.length; batchIndex += 1) {
    const batch = batches[batchIndex]
    let reworkSource: string | undefined
    if (batchIndex > 0) {
      const minStart = batchMinStart(batch)
      if (minStart !== undefined) {
        let latestTime = Number.NEGATIVE_INFINITY
        for (const validator of sortedValidators) {
          const time = validatorTime(validator)
          if (time === undefined || time > minStart || time <= latestTime) continue
          const validated = validatorValidatedWorkers.get(validator.id) ?? []
          const validatedPrevious = validated.some((worker) => {
            const index = batchIndexOfWorker.get(worker.id)
            return index !== undefined && index < batchIndex
          })
          if (!validatedPrevious) continue
          latestTime = time
          reworkSource = validator.id
        }
      }
    }
    for (const worker of batch) {
      addEdge(reworkSource ?? sourceForWorker(worker), worker.id, 'worker')
    }
  }

  const rank = new Map<string, number>()
  rank.set(rootNode.id, 0)
  const relaxRanks = (): void => {
    for (let pass = 0; pass < nodes.length + 1; pass += 1) {
      let changed = false
      for (const edge of edgeDrafts) {
        const fromRank = rank.get(edge.from)
        if (fromRank === undefined) continue
        const candidate = fromRank + 1
        const current = rank.get(edge.to)
        if (current === undefined || candidate > current) {
          rank.set(edge.to, candidate)
          changed = true
        }
      }
      if (!changed) break
    }
  }
  relaxRanks()
  let previousBatchRank = -1
  for (const batch of batches) {
    const batchRanks = batch
      .map((worker) => rank.get(worker.id))
      .filter((value): value is number => value !== undefined)
    const batchRank = Math.max(
      previousBatchRank + 1,
      ...(batchRanks.length > 0 ? batchRanks : [1])
    )
    for (const worker of batch) rank.set(worker.id, batchRank)
    previousBatchRank = batchRank
  }
  relaxRanks()
  for (const node of nodes) {
    if (!rank.has(node.id)) rank.set(node.id, node.id === rootNode.id ? 0 : 1)
  }

  const rowsByRank = new Map<number, ExecutionGraphNode[]>()
  for (const node of nodes) {
    const nodeRank = rank.get(node.id) ?? 1
    const list = rowsByRank.get(nodeRank) ?? []
    list.push(node)
    rowsByRank.set(nodeRank, list)
  }
  const orderedRanks = [...rowsByRank.keys()].sort((a, b) => a - b)
  let cursorRow = 0
  for (const nodeRank of orderedRanks) {
    const list = (rowsByRank.get(nodeRank) ?? []).slice()
    list.sort((a, b) => {
      if (a.id === rootNode.id) return -1
      if (b.id === rootNode.id) return 1
      if (a.kind === 'handoff' && b.kind !== 'handoff') return -1
      if (b.kind === 'handoff' && a.kind !== 'handoff') return 1
      return compareWorkers(a, b)
    })
    for (let index = 0; index < list.length; index += EXEC_GRAPH_MAX_COLUMNS) {
      const chunk = list.slice(index, index + EXEC_GRAPH_MAX_COLUMNS)
      if (chunk.length === 1) {
        const node = chunk[0]
        node.row = cursorRow
        node.col = 2
        node.x = CENTER_X
      } else {
        const left = chunk[0]
        const right = chunk[1]
        left.row = cursorRow
        left.col = 0
        left.x = LEFT_X
        right.row = cursorRow
        right.col = 1
        right.x = RIGHT_X
      }
      cursorRow += 1
    }
  }

  for (const node of nodes) {
    if (node.row < 0) {
      node.row = cursorRow
      node.col = 2
      node.x = CENTER_X
      cursorRow += 1
    }
    node.y = TOP_PADDING + node.row * (EXEC_GRAPH_NODE_HEIGHT + EXEC_GRAPH_ROW_GAP)
    node.width = EXEC_GRAPH_NODE_WIDTH
    node.height = EXEC_GRAPH_NODE_HEIGHT
    node.contextBarPct =
      node.peakPct === undefined || !Number.isFinite(node.peakPct)
        ? 0
        : Math.max(0, Math.min(100, Math.round(node.peakPct * 100) / 100))
    node.x = safeCoord(node.x)
    node.y = safeCoord(node.y)
    const rawLabel = String(node.label ?? '').trim()
    if (rawLabel.length <= MAX_FULL_NAME_CHARS) {
      node.labelText = rawLabel
      node.labelCondensed = estimateTextWidth(rawLabel, NODE_NAME_FONT) > NODE_NAME_AVAILABLE
    } else {
      node.labelText = truncateGraphText(rawLabel, NODE_NAME_AVAILABLE, NODE_NAME_FONT)
      node.labelCondensed = false
    }
    node.badgeText = truncateGraphText(node.badge, NODE_BADGE_MAX_WIDTH, NODE_ROLE_FONT)
    const badgeWidth = estimateTextWidth(node.badgeText, NODE_ROLE_FONT)
    const roleAvailable = Math.max(
      18,
      EXEC_GRAPH_NODE_WIDTH - NODE_NAME_X - NODE_PADDING_X - badgeWidth - (node.badgeText ? 4 : 0)
    )
    node.roleText = truncateGraphText(node.roleTag ?? '', roleAvailable, NODE_ROLE_FONT)
    node.subtitleText = truncateGraphText(node.subtitle, NODE_SUBTITLE_MAX_WIDTH, NODE_SUB_FONT)
  }

  const edges: ExecutionGraphEdge[] = []
  for (let index = 0; index < edgeDrafts.length; index += 1) {
    const draft = edgeDrafts[index]
    const from = nodeById.get(draft.from)
    const to = nodeById.get(draft.to)
    if (!from || !to) continue
    const sx = from.x + from.width / 2
    const sy = from.y + from.height
    const tx = to.x + to.width / 2
    const ty = to.y
    const endY = Math.max(sy + 1, ty - 7)
    const span = Math.max(1, endY - sy)
    const control = Math.max(18, Math.min(span * 0.45, 60))
    const path = `M ${safeCoord(sx)} ${safeCoord(sy)} C ${safeCoord(sx)} ${safeCoord(sy + control)} ${safeCoord(tx)} ${safeCoord(endY - control)} ${safeCoord(tx)} ${safeCoord(endY)}`
    const arrowPoints = `${safeCoord(tx)},${safeCoord(ty - 1.5)} ${safeCoord(tx - 3.5)},${safeCoord(ty - 7.5)} ${safeCoord(tx + 3.5)},${safeCoord(ty - 7.5)}`
    edges.push({
      id: `${draft.from}->${draft.to}:${index}`,
      from: draft.from,
      to: draft.to,
      kind: draft.kind,
      ...(draft.label ? { label: draft.label } : {}),
      tone: to.tone,
      path,
      arrowPoints,
      labelX: safeCoord(tx),
      labelY: safeCoord(ty - 11)
    })
  }

  const maxRow = nodes.reduce((max, node) => Math.max(max, node.row), 0)
  const height =
    TOP_PADDING +
    (maxRow + 1) * (EXEC_GRAPH_NODE_HEIGHT + EXEC_GRAPH_ROW_GAP) -
    EXEC_GRAPH_ROW_GAP +
    BOTTOM_PADDING
  for (const node of nodes) {
    if (node.kind !== 'handoff' && node.kind !== 'validator') continue
    const interval = phaseGanttInterval(node, nodes, item, nowMs)
    if (!interval) continue
    node.windowStartedAtMs = interval.startedAtMs
    node.windowEndedAtMs = interval.endedAtMs
  }
  const macroChain = buildMacroChain(nodes, item)
  const gantt = buildExecutionGantt({
    nodes,
    edges,
    item,
    nowMs,
    claimedCountByNode,
    localize
  })
  return {
    nodes,
    edges,
    width: EXEC_GRAPH_WIDTH,
    height: Number.isFinite(height) ? Math.max(0, height) : 0,
    isEmpty: nodes.length === 0,
    rootId: nodes.length > 0 ? 'root' : null,
    macroChain,
    gantt
  }
}

export function executionGraphCounts(graph: ExecutionGraph): ExecutionGraphCounts {
  let workers = 0
  let handoffs = 0
  for (const node of graph.nodes) {
    if (node.kind === 'worker') workers += 1
    else if (node.kind === 'handoff') handoffs += 1
  }
  return { workers, principal: graph.rootId ? 1 : 0, handoffs }
}

function emptyExecutionGantt(): ExecutionGraphGantt {
  return {
    rows: [],
    previousPhases: [],
    followingPhases: [],
    focusStartMs: null,
    focusEndMs: null,
    spanMs: 0,
    totalSpanMs: 0,
    axisTicks: [],
    hasLongPause: false,
    gapMs: 0,
    gapLabel: '',
    windowLabel: '',
    rowCount: 0
  }
}

function formatClockHm(ms: number): string {
  if (!Number.isFinite(ms)) return ''
  const { timeBrt } = formatBrtClockParts(ms)
  return timeBrt ? timeBrt.slice(0, 5) : ''
}

function roundPct(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(value * 100) / 100
}

function clampPct(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function isTerminalItemStatusKey(status: unknown): boolean {
  const key = normalizeStatusKey(status)
  return key === 'done' || key === 'cancelled'
}

function chainChipTone(node: ExecutionGraphNode, item: TaskFlowItem): ExecutionGraphTone {
  if (node.kind === 'root') return 'blue'
  if (
    node.kind === 'validator' &&
    (isTerminalItemStatusKey(item.status) || node.statusTone === 'st-done')
  ) {
    return 'green'
  }
  if (node.kind === 'handoff' || node.kind === 'validator') return 'purple'
  return node.tone
}

function buildMacroChain(nodes: ExecutionGraphNode[], item: TaskFlowItem): ExecutionGraphChainChip[] {
  const indexById = new Map(nodes.map((node, index) => [node.id, index]))
  const root = nodes.find((node) => node.kind === 'root')
  const delegated = nodes
    .filter((node) => node.kind === 'handoff' || node.kind === 'validator')
    .slice()
    .sort((a, b) => {
      const aStart = finiteTimestamp(a.startedAtMs) ?? Number.POSITIVE_INFINITY
      const bStart = finiteTimestamp(b.startedAtMs) ?? Number.POSITIVE_INFINITY
      if (aStart !== bStart) return aStart - bStart
      return (indexById.get(a.id) ?? 0) - (indexById.get(b.id) ?? 0)
    })
  const seenBots = new Set<string>()
  const dedupedDelegated: ExecutionGraphNode[] = []
  for (const node of delegated) {
    const key = normKey(node.botId) || normKey(node.botName) || `node:${node.id}`
    if (seenBots.has(key)) continue
    seenBots.add(key)
    dedupedDelegated.push(node)
  }
  const ordered = root ? [root, ...dedupedDelegated] : dedupedDelegated
  return ordered.map((node) => {
    const tone = chainChipTone(node, item)
    const label = node.label || node.botName || node.roleTag || node.id
    const roleLabel = node.roleTag ?? ''
    const ariaLabel = [node.label, node.statusLabel, node.subtitle].filter(Boolean).join(' · ')
    const title = [node.label, node.roleTag, node.statusLabel, node.badge, node.subtitle]
      .filter(Boolean)
      .join(' · ')
    return {
      id: `chain:${node.id}`,
      nodeId: node.id,
      kind: node.kind,
      label,
      roleLabel,
      tone,
      statusLabel: node.statusLabel,
      statusTone: node.statusTone,
      statusTitle: node.statusTitle,
      ...(node.botId ? { botId: node.botId } : {}),
      ...(node.botName ? { botName: node.botName } : {}),
      ...(node.botFolder ? { botFolder: node.botFolder } : {}),
      ...(node.avatar ? { avatar: node.avatar } : {}),
      ...(node.accentHex ? { accentHex: node.accentHex } : {}),
      ...(node.startedAtMs !== undefined ? { startedAtMs: node.startedAtMs } : {}),
      ...(node.durationLabel ? { durationLabel: node.durationLabel } : {}),
      ariaLabel,
      title
    }
  })
}

function ganttToneFor(node: ExecutionGraphNode): ExecutionGraphGanttTone {
  if (node.kind === 'validator' || node.kind === 'handoff') {
    return node.statusTone === 'st-error' ? 'amber' : 'purple'
  }
  if (
    node.contextAlert === true ||
    executionGraphContextAlert(node.peakPct) ||
    node.tone === 'amber' ||
    node.statusTone === 'st-error'
  ) {
    return 'amber'
  }
  if (node.tone === 'idle' || node.statusTone === 'st-idle' || node.statusTone === 'st-wait') {
    return 'idle'
  }
  return 'green'
}

function ganttStatusTone(node: ExecutionGraphNode): ExecutionGraphGanttStatusTone {
  if (node.kind === 'handoff') return 'handoff'
  switch (node.statusTone) {
    case 'st-work':
      return 'run'
    case 'st-done':
      return 'ok'
    case 'st-error':
      return 'err'
    case 'st-needs':
    case 'st-wait':
    case 'st-rev':
      return 'warn'
    default:
      return 'idle'
  }
}

const GANTT_SHORT_LABEL_MAX_CHARS = 16
const GANTT_BOT_LABEL_MAX_CHARS = 24

function shortenGanttSubtitle(value: string, maxChars: number): string {
  const clean = value.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const separatorIndex = clean.search(/[:—–]/)
  const head = separatorIndex > 0 ? clean.slice(0, separatorIndex).trim() : clean
  const source = head || clean
  if (source.length <= maxChars) return source
  if (maxChars <= 1) return source.slice(0, Math.max(0, maxChars))
  return `${source.slice(0, maxChars - 1).trimEnd()}…`
}

function ganttWaveMarker(value: string): string {
  const clean = value.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const onda = /\bonda\s*(\d+)\s*([a-z])?\b/i.exec(clean)
  if (onda) return `Onda ${Number(onda[1])}${onda[2] ? onda[2].toUpperCase() : ''}`
  const frente = /\bfrente\s+([a-z]|\d+)\b/i.exec(clean)
  if (frente) return `Frente ${frente[1].toUpperCase()}`
  const estagio = /\best[aá]gio\s+(\d+)(?:\s*\/\s*\d+)?/i.exec(clean)
  if (estagio) return `Estágio ${Number(estagio[1])}`
  if (/\bmicro[-\s]?fix\b/i.test(clean)) return 'Micro-fix'
  if (/\bintegrador\b/i.test(clean)) return 'Integrador'
  if (/\bscout\b/i.test(clean)) return 'Scout'
  if (/\bvalidador\b/i.test(clean)) return 'Validador'
  return ''
}

function stripItemPrefixDeep(value: string, itemNumber: number | undefined): string {
  let current = cleanText(value)
  for (let pass = 0; pass < 3; pass += 1) {
    const next = stripRedundantItemTitlePrefix(current, itemNumber)
    if (!next || next === current) break
    current = next
  }
  return current
}

function ganttFullTitle(node: ExecutionGraphNode, item: TaskFlowItem, fallback: string): string {
  for (const candidate of [node.taskTitle, node.subject]) {
    const raw = cleanText(candidate)
    if (!raw) continue
    const stripped = stripItemPrefixDeep(raw, item.number)
    if (stripped) return stripped
  }
  return cleanText(fallback) || cleanText(node.label)
}

function ganttShortLabel(
  node: ExecutionGraphNode,
  fullTitle: string,
  fallbackLabel: string
): string {
  const round = cleanText(node.roundLabel)
  const rawTitle = cleanText(node.taskTitle)
  const marker = ganttWaveMarker(fullTitle)
  if (node.kind !== 'worker') {
    const botLabel = cleanText(node.botName) || cleanText(fallbackLabel) || cleanText(node.label)
    return (
      shortenGanttSubtitle(botLabel, GANTT_BOT_LABEL_MAX_CHARS) ||
      shortenGanttSubtitle(node.roleTag ?? '', GANTT_SHORT_LABEL_MAX_CHARS) ||
      '—'
    )
  }
  const prefix = round ? `${round} · ` : ''
  if (marker) return `${prefix}${marker}`
  const generic =
    !rawTitle ||
    /^worker(?:\s*#?\s*\d+)?$/i.test(rawTitle) ||
    (Boolean(node.dispatchId) && rawTitle.toLowerCase() === (node.dispatchId ?? '').toLowerCase())
  if (!generic) {
    const budget = Math.max(4, GANTT_SHORT_LABEL_MAX_CHARS - prefix.length)
    const subtitle = shortenGanttSubtitle(fullTitle, budget)
    if (subtitle) return `${prefix}${subtitle}`
  }
  const roundNumber = Number(round.replace(/^R/i, ''))
  const ordinal =
    node.insight?.ordinal ??
    (Number.isInteger(roundNumber) && roundNumber > 0 ? roundNumber : 1)
  const fallback = `Worker #${ordinal}`
  return prefix ? `${prefix}${fallback}` : fallback
}

function ganttTimeWindowLabel(row: RawGanttRow): string {
  const start = formatClockHm(row.startedAtMs)
  if (row.inProgress) return `${start} → agora`
  return `${start} → ${formatClockHm(row.endedAtMs)} BRT`
}

function ganttRoundCount(node: ExecutionGraphNode): number | undefined {
  const series = node.rounds ?? node.delegatedSession?.rounds ?? node.usage?.rounds
  const count =
    node.roundCount ??
    (series && series.total > 0 ? series.total : series ? series.rounds.length : undefined)
  return typeof count === 'number' && Number.isFinite(count) && count > 0
    ? Math.trunc(count)
    : undefined
}

function ganttRoundsLabel(node: ExecutionGraphNode, localize: (text: string) => string): string {
  const count = ganttRoundCount(node)
  return count !== undefined ? localize(formatRoundCount(count)) : ''
}

function ganttPeakTokensLabel(node: ExecutionGraphNode): string {
  const view = resolveExecutionNodePeakContext(node)
  return view && view.tokens > 0 ? view.tokensText : ''
}

function ganttPeakPctLabel(node: ExecutionGraphNode): string {
  const view = resolveExecutionNodePeakContext(node)
  return view && view.tokens > 0 && view.pctText !== '—' ? view.pctText : ''
}

function ganttCacheHitInfo(node: ExecutionGraphNode): { pct: number; tone: CacheHitTone } | null {
  let tokens: TokenUsageSummary | undefined
  let series: TokenRoundSeries | undefined
  let partial = false
  if (node.kind === 'worker') {
    const usage = node.usage
    tokens = usage?.tokens
    series =
      usage?.rounds && usage.rounds.total > 0 && usage.rounds.rounds.length > 0
        ? usage.rounds
        : undefined
    partial = usage?.tokensPartial === true
  } else if (node.kind === 'root') {
    tokens = node.tokens
    series =
      node.rounds && node.rounds.total > 0 && node.rounds.rounds.length > 0
        ? node.rounds
        : undefined
    partial = node.tokensPartial === true
  } else {
    const session = node.delegatedSession
    tokens = session?.tokens
    series =
      session?.rounds && session.rounds.total > 0 && session.rounds.rounds.length > 0
        ? session.rounds
        : undefined
    partial = session?.tokensPartial === true
  }
  if (!series) return null
  const info = cacheHitRate(tokens, { roundCount: series.total, partial })
  if (!info || !Number.isFinite(info.percent)) return null
  return {
    pct: Math.max(0, Math.min(100, Math.round(info.percent))),
    tone: info.tone
  }
}

function uniqueJoin(parts: ReadonlyArray<string | undefined | null>, separator = ' · '): string {
  const result: string[] = []
  const seen = new Set<string>()
  for (const part of parts) {
    const clean = cleanText(part)
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(clean)
  }
  return result.join(separator)
}

interface RawGanttRow {
  node: ExecutionGraphNode
  order: number
  label: string
  roleLabel: string
  iconKind: 'agent' | 'bot'
  tone: ExecutionGraphGanttTone
  startedAtMs: number
  endedAtMs: number
  durationMs: number
  durationLabel: string
  contextMeasured: boolean
  peakPct?: number
  contextAlert: boolean
  inProgress: boolean
  incomingEdgeId?: string
  incomingEdgeKind?: ExecutionGraphEdgeKind
}

interface RawGanttInterval {
  startedAtMs: number
  endedAtMs: number
  durationMs: number
}

function workerGanttInterval(node: ExecutionGraphNode, nowMs: number): RawGanttInterval {
  const explicitStart =
    finiteTimestamp(node.startedAtMs) ??
    finiteTimestamp(node.timestampMs) ??
    finiteTimestamp(node.usage?.dispatchedAtMs) ??
    finiteTimestamp(node.delegatedSession?.createdAtMs)
  const durationHint = finiteNonNegative(node.durationMs)
  const started = explicitStart ?? Math.max(0, nowMs - Math.max(1, durationHint ?? EXEC_GANTT_DEFAULT_PHASE_MS))
  const completed = finiteTimestamp(node.completedAtMs)
  let ended: number | undefined
  if (completed !== undefined && completed >= started) ended = completed
  if (ended === undefined && node.inProgress === true) ended = Math.max(started + 1, nowMs)
  if (ended === undefined && durationHint !== undefined && durationHint > 0) ended = started + durationHint
  if (ended === undefined) ended = started + EXEC_GANTT_DEFAULT_PHASE_MS
  if (ended < started) ended = started + 1
  return {
    startedAtMs: started,
    endedAtMs: ended,
    durationMs: Math.max(0, ended - started)
  }
}

function phaseGanttInterval(
  node: ExecutionGraphNode,
  allNodes: ExecutionGraphNode[],
  item: TaskFlowItem,
  nowMs: number
): RawGanttInterval | null {
  if (
    typeof node.windowStartedAtMs === 'number' &&
    Number.isFinite(node.windowStartedAtMs) &&
    typeof node.windowEndedAtMs === 'number' &&
    Number.isFinite(node.windowEndedAtMs) &&
    node.windowEndedAtMs >= node.windowStartedAtMs
  ) {
    return {
      startedAtMs: node.windowStartedAtMs,
      endedAtMs: node.windowEndedAtMs,
      durationMs: Math.max(0, node.windowEndedAtMs - node.windowStartedAtMs)
    }
  }
  const session = node.delegatedSession
  const roundTimes = [
    ...((node.rounds?.rounds ?? []).map((round) => finiteTimestamp(round?.atMs))),
    ...((session?.rounds?.rounds ?? []).map((round) => finiteTimestamp(round?.atMs)))
  ].filter((value): value is number => value !== undefined)
  const started =
    finiteTimestamp(node.startedAtMs) ??
    finiteTimestamp(session?.createdAtMs) ??
    (roundTimes.length > 0 ? Math.min(...roundTimes) : undefined)
  if (started === undefined) return null
  const completed = finiteTimestamp(node.completedAtMs)
  const lastRound = roundTimes.length > 0 ? Math.max(...roundTimes) : undefined
  const timestamp = finiteTimestamp(node.timestampMs)
  const evidence = [completed, lastRound, timestamp, node.inProgress === true ? nowMs : undefined]
    .filter((value): value is number => value !== undefined && value > started)
  let ended: number | undefined = evidence.length > 0 ? Math.max(...evidence) : undefined
  if (ended === undefined) {
    const nextStart = allNodes
      .map((candidate) =>
        candidate.id === node.id ? undefined : finiteTimestamp(candidate.startedAtMs)
      )
      .filter((value): value is number => value !== undefined && value > started)
      .sort((a, b) => a - b)[0]
    const closed = finiteTimestamp(item.usage?.closedAtMs)
    const future = [nextStart, closed !== undefined && closed > started ? closed : undefined]
      .filter((value): value is number => value !== undefined)
      .sort((a, b) => a - b)[0]
    if (future !== undefined && future - started <= EXEC_GANTT_MAX_INFER_PHASE_MS) ended = future
  }
  if (ended === undefined || ended <= started) ended = started + EXEC_GANTT_DEFAULT_PHASE_MS
  return {
    startedAtMs: started,
    endedAtMs: ended,
    durationMs: Math.max(0, ended - started)
  }
}

function buildExecutionGantt(args: {
  nodes: ExecutionGraphNode[]
  edges: ExecutionGraphEdge[]
  item: TaskFlowItem
  nowMs: number
  claimedCountByNode: Map<string, number>
  localize: (text: string) => string
}): ExecutionGraphGantt {
  const { nodes, edges, item, nowMs, claimedCountByNode, localize } = args
  const workerNodes = nodes.filter((node) => node.kind === 'worker')
  if (workerNodes.length === 0) return emptyExecutionGantt()
  const incomingByNodeId = new Map<string, ExecutionGraphEdge>()
  for (const edge of edges) {
    if (!incomingByNodeId.has(edge.to)) incomingByNodeId.set(edge.to, edge)
  }
  const rawRows: RawGanttRow[] = []
  const addRawRow = (node: ExecutionGraphNode, order: number, interval: RawGanttInterval): void => {
    const incoming = incomingByNodeId.get(node.id)
    const isWorker = node.kind === 'worker'
    const phaseLabel = !isWorker
      ? node.kind === 'validator'
        ? node.label || node.roleTag || localize('Validador')
        : node.botName || node.label || node.roleTag || localize('Handoff')
      : node.label
    rawRows.push({
      node,
      order,
      label: phaseLabel,
      roleLabel: node.roleTag ?? node.statusLabel ?? '',
      iconKind: isWorker ? 'agent' : 'bot',
      tone: ganttToneFor(node),
      startedAtMs: interval.startedAtMs,
      endedAtMs: interval.endedAtMs,
      durationMs: interval.durationMs,
      durationLabel: isWorker
        ? node.durationLabel || formatDurationPrecise(interval.durationMs)
        : formatDurationCoarse(interval.durationMs),
      contextMeasured: node.contextMeasured === true,
      ...(node.peakPct !== undefined && Number.isFinite(node.peakPct)
        ? { peakPct: node.peakPct }
        : {}),
      contextAlert: node.contextAlert === true,
      inProgress:
        node.inProgress === true ||
        (isWorker && (node.statusTone === 'st-work' || /executando|working|running/i.test(node.statusLabel))),
      ...(incoming ? { incomingEdgeId: incoming.id, incomingEdgeKind: incoming.kind } : {})
    })
  }
  nodes.forEach((node, index) => {
    if (node.kind === 'worker') {
      addRawRow(node, index, workerGanttInterval(node, nowMs))
      return
    }
    if (node.kind === 'validator') {
      const interval = phaseGanttInterval(node, nodes, item, nowMs)
      if (interval) addRawRow(node, index, interval)
      return
    }
    if (node.kind === 'handoff' && (claimedCountByNode.get(node.id) ?? 0) === 0) {
      const interval = phaseGanttInterval(node, nodes, item, nowMs)
      if (interval) addRawRow(node, index, interval)
    }
  })
  if (rawRows.length === 0) return emptyExecutionGantt()

  const sorted = rawRows
    .slice()
    .sort((a, b) => a.startedAtMs - b.startedAtMs || a.order - b.order)
  const overallStart = sorted[0].startedAtMs
  const overallEnd = sorted.reduce((max, row) => Math.max(max, row.endedAtMs), sorted[0].endedAtMs)
  const totalSpanMs = Math.max(1, overallEnd - overallStart)
  const longGapThreshold = Math.max(
    EXEC_GANTT_LONG_GAP_MIN_MS,
    totalSpanMs * EXEC_GANTT_LONG_GAP_RATIO
  )
  const clusters: Array<{ startMs: number; endMs: number; rows: RawGanttRow[] }> = []
  for (const row of sorted) {
    const current = clusters[clusters.length - 1]
    if (!current || row.startedAtMs - current.endMs >= longGapThreshold) {
      clusters.push({
        startMs: row.startedAtMs,
        endMs: row.endedAtMs,
        rows: [row]
      })
      continue
    }
    current.rows.push(row)
    current.endMs = Math.max(current.endMs, row.endedAtMs)
  }
  let mainIndex = 0
  let bestWorkers = -1
  let bestCovered = -1
  let bestStart = Number.NEGATIVE_INFINITY
  clusters.forEach((cluster, index) => {
    const workerCount = cluster.rows.filter((row) => row.node.kind === 'worker').length
    const covered = cluster.endMs - cluster.startMs
    if (
      workerCount > bestWorkers ||
      (workerCount === bestWorkers && covered > bestCovered) ||
      (workerCount === bestWorkers && covered === bestCovered && cluster.startMs > bestStart)
    ) {
      mainIndex = index
      bestWorkers = workerCount
      bestCovered = covered
      bestStart = cluster.startMs
    }
  })
  const main = clusters[mainIndex]
  const focusStartMs = main.startMs
  const focusEndMs = main.endMs
  const spanMs = Math.max(1, focusEndMs - focusStartMs)

  const toPhase = (row: RawGanttRow, coarseDuration = false): ExecutionGraphGanttPhase => {
    const node = row.node
    const rangeLabel = `${formatClockHm(row.startedAtMs)}–${formatClockHm(row.endedAtMs)}`
    const durationLabel = coarseDuration ? formatDurationCoarse(row.durationMs) : row.durationLabel
    const fullTitle = ganttFullTitle(node, item, row.label)
    const shortLabel = ganttShortLabel(node, fullTitle, row.label)
    const timeWindowLabel = ganttTimeWindowLabel(row)
    const cacheInfo = ganttCacheHitInfo(node)
    const rawStatusLabel = cleanText(node.statusLabel)
    const statusLabel =
      !rawStatusLabel || rawStatusLabel === '—'
        ? ''
        : rawStatusLabel.replace(/^[●•]\s*/, '').trim()
    const roleKey = cleanText(row.roleLabel).replace(/^[●•]\s*/, '').toLowerCase()
    const roleLabel =
      row.roleLabel && roleKey && roleKey !== statusLabel.toLowerCase() ? row.roleLabel : ''
    const ariaLabel = uniqueJoin([row.label, statusLabel, timeWindowLabel, durationLabel])
    const title = uniqueJoin([
      row.label,
      roleLabel,
      statusLabel,
      timeWindowLabel,
      durationLabel,
      node.subtitle
    ])
    return {
      nodeId: node.id,
      kind: node.kind,
      label: row.label,
      shortLabel,
      fullTitle,
      roleLabel: row.roleLabel,
      tone: row.tone,
      statusLabel,
      statusTone: ganttStatusTone(node),
      statusTitle: node.statusTitle,
      contextAlert: row.contextAlert,
      timeWindowLabel,
      roundsLabel: ganttRoundsLabel(node, localize),
      peakTokensLabel: ganttPeakTokensLabel(node),
      peakPctLabel: ganttPeakPctLabel(node),
      cacheHitPct: cacheInfo?.pct ?? null,
      cacheHitTone: cacheInfo?.tone ?? null,
      ...(node.botId ? { botId: node.botId } : {}),
      ...(node.botName ? { botName: node.botName } : {}),
      ...(node.botFolder ? { botFolder: node.botFolder } : {}),
      ...(node.avatar ? { avatar: node.avatar } : {}),
      ...(node.accentHex ? { accentHex: node.accentHex } : {}),
      ...(node.agentIconSrc !== undefined ? { agentIconSrc: node.agentIconSrc } : {}),
      iconKind: row.iconKind,
      startedAtMs: row.startedAtMs,
      endedAtMs: row.endedAtMs,
      durationMs: row.durationMs,
      durationLabel,
      rangeLabel,
      ariaLabel,
      title,
      ...(row.incomingEdgeId ? { incomingEdgeId: row.incomingEdgeId } : {}),
      ...(row.incomingEdgeKind ? { incomingEdgeKind: row.incomingEdgeKind } : {})
    }
  }

  const mainRows: ExecutionGraphGanttRow[] = main.rows
    .slice()
    .sort((a, b) => a.startedAtMs - b.startedAtMs || a.order - b.order)
    .map((row) => {
      const leftPct = clampPct(
        roundPct(((row.startedAtMs - focusStartMs) / spanMs) * 100),
        0,
        99.5
      )
      const rawWidth = roundPct((row.durationMs / spanMs) * 100)
      let widthPct = Math.max(EXEC_GANTT_MIN_BAR_PCT, rawWidth)
      if (leftPct + widthPct > 100) widthPct = Math.max(0.5, roundPct(100 - leftPct))
      const peakPct =
        typeof row.peakPct === 'number' && Number.isFinite(row.peakPct)
          ? roundPct(clampPct(row.peakPct, 0, 100))
          : null
      const barText =
        row.contextMeasured &&
        peakPct !== null &&
        widthPct >= EXEC_GANTT_MIN_CTX_LABEL_PCT
          ? `${Math.round(peakPct)}%`
          : ''
      return {
        ...toPhase(row),
        leftPct,
        widthPct,
        barText,
        contextMeasured: row.contextMeasured,
        peakPct,
        contextAlert: row.contextAlert,
        inProgress: row.inProgress
      }
    })

  const previousPhases = clusters
    .slice(0, mainIndex)
    .flatMap((cluster) => cluster.rows)
    .sort((a, b) => a.startedAtMs - b.startedAtMs || a.order - b.order)
    .map((row) => toPhase(row, true))
  const followingPhases = clusters
    .slice(mainIndex + 1)
    .flatMap((cluster) => cluster.rows)
    .sort((a, b) => a.startedAtMs - b.startedAtMs || a.order - b.order)
    .map((row) => toPhase(row, true))

  const axisTicks: ExecutionGraphGanttAxisTick[] = []
  if (mainRows.length > 1) {
    for (let index = 0; index < EXEC_GANTT_TICK_COUNT; index += 1) {
      const ratio = EXEC_GANTT_TICK_COUNT > 1 ? index / (EXEC_GANTT_TICK_COUNT - 1) : 0
      const atMs = Math.round(focusStartMs + spanMs * ratio)
      axisTicks.push({
        atMs,
        leftPct: roundPct(ratio * 100),
        label: formatClockHm(atMs)
      })
    }
  }
  let gapMs = 0
  if (previousPhases.length > 0) {
    const latestPreviousEnd = Math.max(...previousPhases.map((phase) => phase.endedAtMs))
    gapMs = Math.max(0, focusStartMs - latestPreviousEnd)
  } else if (followingPhases.length > 0) {
    const nextStart = Math.min(...followingPhases.map((phase) => phase.startedAtMs))
    gapMs = Math.max(0, nextStart - focusEndMs)
  }
  const gapLabel = gapMs > 0 ? formatDurationCoarse(gapMs) : ''
  return {
    rows: mainRows,
    previousPhases,
    followingPhases,
    focusStartMs,
    focusEndMs,
    spanMs,
    totalSpanMs,
    axisTicks,
    hasLongPause: clusters.length > 1,
    gapMs,
    gapLabel,
    windowLabel: `${formatClockHm(focusStartMs)} → ${formatClockHm(focusEndMs)} BRT`,
    rowCount: mainRows.length
  }
}

function isWorkerRunning(node: ExecutionGraphNode): boolean {
  if (node.kind !== 'worker') return false
  return (
    node.inProgress === true ||
    node.statusTone === 'st-work' ||
    /executando|working|running/i.test(node.statusLabel)
  )
}

export function selectInitialExecutionNodeId(graph: ExecutionGraph): string | null {
  if (graph.nodes.length === 0) return null
  const firstGanttRow = graph.gantt?.rows?.[0]?.nodeId
  if (firstGanttRow && graph.nodes.some((node) => node.id === firstGanttRow)) {
    return firstGanttRow
  }
  const workers = graph.nodes.filter((node) => node.kind === 'worker')
  const byLatestStart = (a: ExecutionGraphNode, b: ExecutionGraphNode): number => {
    const aStart = finiteTimestamp(a.startedAtMs) ?? -Infinity
    const bStart = finiteTimestamp(b.startedAtMs) ?? -Infinity
    if (aStart !== bStart) return bStart - aStart
    return graph.nodes.indexOf(a) - graph.nodes.indexOf(b)
  }
  const inProgress = workers.filter(isWorkerRunning).sort(byLatestStart)
  if (inProgress.length > 0) return inProgress[0].id
  const alertWorkers = workers.filter(
    (node) =>
      node.contextAlert === true ||
      node.tone === 'amber' ||
      (node.peakPct !== undefined && node.peakPct >= 50)
  )
  const peakValue = (node: ExecutionGraphNode): number => {
    const tokens = finiteNonNegative(node.peakContextTokens)
    if (tokens !== undefined) return tokens
    const pct = finiteNonNegative(node.peakPct)
    if (pct !== undefined) return pct
    return -1
  }
  const pickHighestPeak = (list: ExecutionGraphNode[]): ExecutionGraphNode | undefined => {
    let best: ExecutionGraphNode | undefined
    for (const node of list) {
      if (!best || peakValue(node) > peakValue(best)) best = node
    }
    return best
  }
  if (alertWorkers.length > 0) {
    return pickHighestPeak(alertWorkers)!.id
  }
  const withPeak = workers.filter((node) => peakValue(node) >= 0)
  if (withPeak.length > 0) {
    return pickHighestPeak(withPeak)!.id
  }
  if (workers.length > 0) {
    const executed = workers.slice().sort((a, b) => {
      const aTime = finiteTimestamp(a.completedAtMs) ?? finiteTimestamp(a.startedAtMs) ?? -Infinity
      const bTime = finiteTimestamp(b.completedAtMs) ?? finiteTimestamp(b.startedAtMs) ?? -Infinity
      if (aTime !== bTime) return bTime - aTime
      return graph.nodes.indexOf(b) - graph.nodes.indexOf(a)
    })
    return executed[0].id
  }
  const handoff = graph.nodes.find((node) => node.kind === 'handoff')
  if (handoff) return handoff.id
  const validator = graph.nodes.find((node) => node.kind === 'validator')
  if (validator) return validator.id
  const root = graph.nodes.find((node) => node.kind === 'root')
  return root?.id ?? graph.nodes[0].id
}
