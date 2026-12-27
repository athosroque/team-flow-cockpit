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
  TokenUsageSummary
} from '../../types'
import { agentIconFor } from '../agent-icons'
import {
  findBotByIdentity,
  matchBotByExactToken,
  resolveDelegatedSessionBotOwner,
  resolveHandoffTargetBot,
  resolveItemFlowBots,
  type ItemParticipantBot
} from '../item-flow'
import type { WorkerOrdinalIndex } from '../subcard-view'
import { formatDurationPrecise } from '../usage-format'
import {
  effectiveContextCap,
  formatContextPercent,
  formatRoundCount,
  formatRoundToken,
  type CacheHitTone
} from '../usage-rounds'
import { workerStateLabel, workerStateTone } from '../view-helpers'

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

export const EXEC_GANTT_DEFAULT_PHASE_MS = 60_000
export const EXEC_GANTT_MAX_INFER_PHASE_MS = 30 * 60_000

const HORIZONTAL_PADDING = 12
const COLUMN_GAP = 12
export const LEFT_X = HORIZONTAL_PADDING
export const RIGHT_X = LEFT_X + EXEC_GRAPH_NODE_WIDTH + COLUMN_GAP
export const CENTER_X = (EXEC_GRAPH_WIDTH - EXEC_GRAPH_NODE_WIDTH) / 2
export const TOP_PADDING = 10
export const BOTTOM_PADDING = 12
export const NODE_PADDING_X = 10
export const NODE_NAME_X = 36
export const NODE_NAME_AVAILABLE = EXEC_GRAPH_NODE_WIDTH - NODE_NAME_X - NODE_PADDING_X
export const NODE_NAME_FONT = 9.5
export const NODE_ROLE_FONT = 8.5
export const NODE_SUB_FONT = 8.5
export const NODE_SUBTITLE_MAX_WIDTH = EXEC_GRAPH_NODE_WIDTH - NODE_PADDING_X * 2
export const NODE_BADGE_MAX_WIDTH = 108
export const MAX_FULL_NAME_CHARS = 32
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
export const WORKING_STATES = new Set([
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
  peakPct: number | null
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

export interface EdgeDraft {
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

export function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function cleanDisplayLabel(value: unknown): string {
  const raw = cleanText(value).replace(/\s+/g, ' ').trim()
  if (!raw) return ''
  let text = raw.replace(/\s*[·•]\s*/g, ' · ')
  text = text.replace(/(?:\s*·\s*)+/g, ' · ')
  text = text.replace(/^(?:\s*·\s*)+|(?:\s*·\s*)+$/g, '').trim()
  return text.replace(/^(?:\s*[·•:\-–—]\s*)+/, '').trim()
}

export function cleanExecutionLabel(value: unknown): string {
  const normalized = cleanDisplayLabel(value)
  if (!normalized) return ''
  const withoutCode = normalized
    .replace(/^(?:(?:R\d+|W#?\d+|Worker\s*#?\d+)\s*·\s*)+/i, '')
    .trim()
  return cleanDisplayLabel(withoutCode)
}

export function normKey(value: unknown): string {
  return cleanText(value).toLowerCase()
}

export function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

export function finiteTimestamp(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

export function shortId(value: string, size = 8): string {
  const clean = cleanText(value)
  return clean.length > size ? clean.slice(0, size) : clean
}

export function safeCoord(value: number): number {
  if (!Number.isFinite(value)) return 0
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

export function estimateTextWidth(text: string, fontSize: number): number {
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

export function normalizeState(value?: string | null): string {
  return cleanText(value).toLowerCase()
}

export function baseNode(id: string, kind: ExecutionGraphNodeKind, parentId: string | null): ExecutionGraphNode {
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

export function resolveWorkerStatus(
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

export function rootStatusTone(status: TaskFlowItem['status']): ExecutionGraphStatusTone {
  if (status === 'needs-you') return 'st-needs'
  if (status === 'in-progress') return 'st-work'
  if (status === 'reviewing') return 'st-rev'
  if (status === 'waiting') return 'st-wait'
  if (status === 'blocked') return 'st-error'
  if (status === 'done') return 'st-done'
  return 'st-idle'
}

export function hasRelevantCacheMiss(usage: DispatchUsage | undefined): boolean {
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

export function resolveHandoffBot(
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

export function compareWorkers(a: ExecutionGraphNode, b: ExecutionGraphNode): number {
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

export function groupBatches(children: ExecutionGraphNode[], nowMs: number): ExecutionGraphNode[][] {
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

export function createWorkerBadge(peakPct: number | undefined, durationLabel: string): string {
  const peakText = peakPct !== undefined ? `${Math.round(peakPct)}%` : ''
  if (peakText && durationLabel) return `${peakText} · ${durationLabel}`
  if (peakText) return `${peakText} · —`
  if (durationLabel) return durationLabel
  return '—'
}

export function createRootBadge(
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

export function createDelegatedBadge(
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

export function participantFor(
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

export function isAuditorIdentity(name: string, folder: string, participant?: ItemParticipantBot): boolean {
  return /auditor|audit/i.test(`${name} ${folder} ${participantCorpus(participant)}`)
}

export function applySessionTelemetry(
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

export function sessionKeysForHandoff(handoff: ItemInsightHandoff | undefined): Array<string | undefined> {
  if (!handoff) return []
  return [handoff.sessionId, handoff.chatId, handoff.id, handoff.messageId, handoff.handoffMessageId]
}

export function sessionKeysForSession(session: DelegatedSessionUsage): Array<string | undefined> {
  return [session.sessionId, session.chatId, session.messageId, session.handoffMessageId]
}
