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
} from '../types'
import { findBotByIdentity } from './item-flow'
import { insightWorkerDisplay } from './item-insights-view'
import { friendlyDispatchLabel, type WorkerOrdinalIndex } from './subcard-view'
import {
  dispatchDurationMs,
  formatDispatchDuration,
  formatDurationCoarse,
  formatDurationPrecise,
  itemDurationMs
} from './usage-format'
import { effectiveContextCap } from './usage-rounds'
import {
  resolveExecutionModel,
  shortModelDisplayName,
  shortModelName,
  taskStatusLabel,
  workerStateLabel,
  workerStateTone
} from './view-helpers'

export const EXEC_GRAPH_WIDTH = 360
export const EXEC_GRAPH_NODE_WIDTH = 164
export const EXEC_GRAPH_NODE_HEIGHT = 56
export const EXEC_GRAPH_ROW_GAP = 34
export const EXEC_GRAPH_MAX_COLUMNS = 2

const HORIZONTAL_PADDING = 12
const COLUMN_GAP = 8
const LEFT_X = HORIZONTAL_PADDING
const RIGHT_X = LEFT_X + EXEC_GRAPH_NODE_WIDTH + COLUMN_GAP
const CENTER_X = (EXEC_GRAPH_WIDTH - EXEC_GRAPH_NODE_WIDTH) / 2
const TOP_PADDING = 10
const BOTTOM_PADDING = 12
const NODE_PADDING_X = 10
const NODE_LABEL_X = 24
const NODE_NAME_FONT = 10
const NODE_SUB_FONT = 9
const NODE_BADGE_FONT = 8.5
const NODE_BADGE_MAX_WIDTH = 66
const NODE_SUBTITLE_MAX_WIDTH = EXEC_GRAPH_NODE_WIDTH - NODE_PADDING_X * 2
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

export type ExecutionGraphNodeKind = 'root' | 'handoff' | 'worker'
export type ExecutionGraphTone = 'blue' | 'purple' | 'green' | 'amber' | 'idle'
export type ExecutionGraphEdgeKind = 'handoff' | 'worker' | 'sequential'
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
  avatar?: AvatarSource
  accentHex?: string
  modelContextLimit?: number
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
  dispatchId?: string
  handoffId?: string
  sessionId?: string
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
  durationMs?: number
  inProgress?: boolean
  peakContextTokens?: number
  contextLimit?: number
  peakPct?: number
  contextAlert?: boolean
  tokensTotal?: number
  failureSummary?: string
  rawFailure?: string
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

export interface ExecutionGraph {
  nodes: ExecutionGraphNode[]
  edges: ExecutionGraphEdge[]
  width: number
  height: number
  isEmpty: boolean
  rootId: string | null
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
  const series = usage?.rounds
  if (!series) return false
  if (typeof series.missCount === 'number' && Number.isFinite(series.missCount) && series.missCount > 0) {
    return true
  }
  return Array.isArray(series.rounds) && series.rounds.some((round) => round?.cacheMiss === true)
}

function sessionBotRef(
  sessionBots: ExecutionGraphInput['sessionBots'],
  chatId: string,
  sessionId: string
): { botId?: string; botName?: string } | undefined {
  if (!sessionBots) return undefined
  const keys = [chatId, sessionId].map(normKey).filter(Boolean)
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
  const ref = sessionBotRef(input.sessionBots, chatId, sessionId)
  const matched = findBotByIdentity(
    input.bots ?? [],
    targetId || cleanText(ref?.botId),
    targetName || cleanText(ref?.botName)
  )
  const botId = cleanText(matched?.id) || targetId || cleanText(ref?.botId)
  const botName = cleanText(matched?.name) || targetName || cleanText(ref?.botName)
  const folder =
    cleanText(matched?.folder) || cleanText(handoff?.targetBotFolder) || cleanText(session?.targetBotFolder)
  const hostId =
    cleanText(matched?.hostId) ||
    cleanText(handoff?.targetBotHostId) ||
    cleanText(session?.targetBotHostId) ||
    cleanText(handoff?.hostId)
  return {
    botId,
    botName,
    folder,
    hostId,
    ...(matched?.avatar ? { avatar: matched.avatar } : {}),
    ...(matched?.accentHex ? { accentHex: matched.accentHex } : {})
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

export function buildExecutionGraph(input: ExecutionGraphInput): ExecutionGraph {
  const localize = input.localize ?? ((text: string) => text)
  const item = input.item
  const ownerBot = input.ownerBot
  const insights = input.insights
  const usage = item.usage
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now()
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
  const activeWorkers = Array.isArray(ownerBot?.activeWorkers) ? ownerBot.activeWorkers : []
  const activeByKey = new Map<string, (typeof activeWorkers)[number]>()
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

  const handoffNodes: ExecutionGraphNode[] = []
  const claimedParent = new Map<string, string>()
  const sessionToHandoff = new Map<string, ExecutionGraphNode>()
  const registerSessionKeys = (node: ExecutionGraphNode, keys: Array<string | undefined>): void => {
    for (const raw of keys) {
      const key = normKey(raw)
      if (key && !sessionToHandoff.has(key)) sessionToHandoff.set(key, node)
    }
  }
  const claimWorker = (workerId: string | undefined, nodeId: string): void => {
    const key = normKey(workerId)
    if (key && !claimedParent.has(key)) claimedParent.set(key, nodeId)
  }

  const buildHandoffNode = (
    handoffId: string,
    handoff: ItemInsightHandoff | undefined,
    session: DelegatedSessionUsage | undefined
  ): ExecutionGraphNode => {
    const target = resolveHandoffBot(input, handoff, session)
    const node = baseNode(`handoff:${handoffId}`, 'handoff', 'root')
    const subject = cleanText(handoff?.subject ?? session?.subject)
    const chatId = cleanText(
      handoff?.chatId ?? handoff?.sessionId ?? session?.chatId ?? session?.sessionId
    )
    const sessionId = cleanText(handoff?.sessionId ?? session?.sessionId ?? chatId)
    const messageId = cleanText(
      handoff?.messageId ?? handoff?.handoffMessageId ?? session?.messageId ?? session?.handoffMessageId
    )
    const name = target.botName || target.botId
    node.label = localize(name ? `Handoff → ${name}` : 'Handoff')
    node.subtitle =
      subject || (chatId ? `chat ${shortId(chatId)}` : '') || messageId || localize('Handoff')
    node.badge = 'Handoff'
    node.tone = 'purple'
    node.statusLabel = localize('Handoff')
    node.statusTone = 'st-rev'
    node.statusTitle = localize('Handoff')
    node.handoffId = handoff?.id ?? session?.messageId ?? handoffId
    node.sessionId = sessionId || undefined
    node.chatId = chatId || undefined
    node.messageId = messageId || undefined
    node.botId = target.botId || undefined
    node.botName = target.botName || undefined
    node.botFolder = target.folder || undefined
    node.hostId = target.hostId || undefined
    if (target.avatar) node.avatar = target.avatar
    if (target.accentHex) node.accentHex = target.accentHex
    const workspaceId = cleanText(handoff?.workspaceId ?? session?.workspaceId)
    if (workspaceId) node.workspaceId = workspaceId
    if (subject) node.subject = subject
    const startedAtMs =
      finiteTimestamp(handoff?.createdAtMs) ?? finiteTimestamp(session?.createdAtMs)
    if (startedAtMs !== undefined) node.startedAtMs = startedAtMs
    if (session) node.delegatedSession = session
    return node
  }

  for (const handoff of insightHandoffs) {
    const handoffId =
      cleanText(handoff.id) ||
      cleanText(handoff.sessionId) ||
      cleanText(handoff.chatId) ||
      `insight-${handoffNodes.length}`
    const node = buildHandoffNode(handoffId, handoff, undefined)
    handoffNodes.push(node)
    registerSessionKeys(node, [
      handoff.sessionId,
      handoff.chatId,
      handoff.id,
      handoff.messageId,
      handoff.handoffMessageId
    ])
    for (const id of Array.isArray(handoff.workerDispatchIds) ? handoff.workerDispatchIds : []) {
      claimWorker(id, node.id)
    }
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) {
      claimWorker(worker?.dispatchId, node.id)
    }
  }

  const delegatedSessions = Array.isArray(usage?.delegatedSessions) ? usage.delegatedSessions : []
  for (const session of delegatedSessions) {
    const keys = [
      session.sessionId,
      session.chatId,
      session.messageId,
      session.handoffMessageId
    ]
    const matched = keys
      .map((key) => sessionToHandoff.get(normKey(key)))
      .find((candidate): candidate is ExecutionGraphNode => Boolean(candidate))
    if (matched) {
      if (!matched.delegatedSession) matched.delegatedSession = session
      registerSessionKeys(matched, keys)
      if (!matched.chatId) matched.chatId = cleanText(session.chatId ?? session.sessionId) || undefined
      if (!matched.sessionId) matched.sessionId = cleanText(session.sessionId) || undefined
      if (!matched.messageId) matched.messageId = cleanText(session.messageId ?? session.handoffMessageId) || undefined
      for (const id of Array.isArray(session.workerDispatchIds) ? session.workerDispatchIds : []) {
        claimWorker(id, matched.id)
      }
      continue
    }
    const handoffId =
      cleanText(session.sessionId) ||
      cleanText(session.messageId) ||
      `delegated-${handoffNodes.length}`
    const node = buildHandoffNode(handoffId, undefined, session)
    handoffNodes.push(node)
    registerSessionKeys(node, keys)
    for (const id of Array.isArray(session.workerDispatchIds) ? session.workerDispatchIds : []) {
      claimWorker(id, node.id)
    }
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
    const resolvedModel = resolveExecutionModel([
      { agent, modelLabel, modelStatus }
    ])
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
    const peakContextTokens =
      finiteNonNegative(insight?.peakContextTokens) ??
      finiteNonNegative(dispatchUsage?.rounds?.peakContext)
    const contextLimit = effectiveContextCap(
      insight?.contextLimit ?? dispatchUsage?.modelContextLimit ?? timelineNode?.modelContextLimit
    )
    const peakPct =
      peakContextTokens !== undefined && contextLimit > 0
        ? (peakContextTokens / contextLimit) * 100
        : undefined
    const contextAlert =
      insight?.contextAlert === true || (peakPct !== undefined && peakPct >= 50)
    const usageDuration = dispatchUsage ? formatDispatchDuration(dispatchUsage, nowMs) : '—'
    let durationLabel = usageDuration !== '—' ? usageDuration : ''
    let durationMs =
      dispatchUsage ? dispatchDurationMs(dispatchUsage, nowMs) : undefined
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
      status.failed || contextAlert || hasRelevantCacheMiss(dispatchUsage)
        ? 'amber'
        : status.semantic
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
    node.dispatchId = dispatchId
    if (timelineNode) node.timelineNode = timelineNode
    if (insight) node.insight = insight
    if (dispatchUsage) node.usage = dispatchUsage
    if (startedAtMs !== undefined) node.startedAtMs = startedAtMs
    if (completedAtMs !== undefined) node.completedAtMs = completedAtMs
    if (durationMs !== undefined) node.durationMs = durationMs
    node.inProgress = inProgress
    if (peakContextTokens !== undefined) node.peakContextTokens = peakContextTokens
    node.contextLimit = contextLimit
    if (peakPct !== undefined) node.peakPct = peakPct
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
    if (workspaceId) node.workspaceId = workspaceId
    if (worktreeBranch) node.worktreeBranch = worktreeBranch
    if (worktreeIdentityKey) node.worktreeIdentityKey = worktreeIdentityKey
    const hostId = cleanText(timelineNode?.hostId ?? activeWorker?.hostId)
    if (hostId) node.hostId = hostId
    if (host) node.host = host
    if (hostDetail) node.hostDetail = hostDetail
    if (agent) node.agent = agent
    if (agentIconSrc !== undefined && agentIconSrc !== null) node.agentIconSrc = agentIconSrc
    if (modelLabel) node.modelLabel = modelLabel
    if (modelStatus) node.modelStatus = modelStatus
    if (modelShort) node.modelShort = modelShort
    if (timelineNode?.timestampMs !== undefined) node.timestampMs = timelineNode.timestampMs
    node.executionActive = Boolean(activeWorker)
    workers.push(node)
  }

  const hasRoot = Boolean(usage?.principal) || handoffNodes.length > 0 || workers.length > 0
  if (!hasRoot) {
    return {
      nodes: [],
      edges: [],
      width: EXEC_GRAPH_WIDTH,
      height: 0,
      isEmpty: true,
      rootId: null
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
  const rootPeak = finiteNonNegative(principal?.rounds?.peakContext)
  const rootLimit = effectiveContextCap(principal?.modelContextLimit ?? ownerBot?.modelContextLimit)
  const rootPeakPct =
    rootPeak !== undefined && rootLimit > 0 ? (rootPeak / rootLimit) * 100 : undefined
  const rootDurationMs = itemDurationMs(usage, nowMs)
  const rootDurationLabel =
    rootDurationMs !== undefined ? formatDurationCoarse(rootDurationMs) : ''
  const rootChatPart = rootChatId ? ` · chat ${shortId(rootChatId)}` : ''
  rootNode.label = localize('Bot principal')
  rootNode.subtitle = `${ownerName}${rootChatPart}`
  rootNode.badge =
    rootPeakPct !== undefined
      ? createWorkerBadge(rootPeakPct, rootDurationLabel)
      : rootDurationLabel || (rootChatId ? `chat ${shortId(rootChatId)}` : '—')
  rootNode.tone = 'blue'
  rootNode.statusLabel = rootStatusLabel
  rootNode.statusTone = rootStatusTone(item.status)
  rootNode.statusTitle = localize(`Status do item: ${rootStatusLabel}`)
  rootNode.botId = cleanText(ownerBot?.id) || cleanText(item.ownerBotId) || undefined
  rootNode.botName = ownerName
  rootNode.botFolder = cleanText(ownerBot?.folder) || cleanText(insights?.ownerBotFolder) || undefined
  const rootHostId = cleanText(ownerBot?.hostId) || cleanText(item.linkedWorkspaceHostId)
  if (rootHostId) rootNode.hostId = rootHostId
  if (ownerBot?.avatar) rootNode.avatar = ownerBot.avatar
  if (ownerBot?.accentHex) rootNode.accentHex = ownerBot.accentHex
  if (rootChatId) rootNode.chatId = rootChatId
  if (principal?.tokens) rootNode.tokens = principal.tokens
  if (principal?.rounds) rootNode.rounds = principal.rounds
  if (usage?.tokensPartial !== undefined) rootNode.tokensPartial = usage.tokensPartial
  if (principal?.modelContextLimit !== undefined) rootNode.modelContextLimit = principal.modelContextLimit
  if (finiteTimestamp(usage?.createdAtMs) !== undefined) rootNode.startedAtMs = usage?.createdAtMs
  if (finiteTimestamp(usage?.closedAtMs) !== undefined) rootNode.completedAtMs = usage?.closedAtMs
  if (rootDurationMs !== undefined) rootNode.durationMs = rootDurationMs
  rootNode.inProgress = usage?.timeStatus === 'running'
  if (rootPeak !== undefined) rootNode.peakContextTokens = rootPeak
  rootNode.contextLimit = rootLimit
  if (rootPeakPct !== undefined) rootNode.peakPct = rootPeakPct
  rootNode.contextAlert = rootPeakPct !== undefined && rootPeakPct >= 50
  if (usage?.timeStatus === 'closed') rootNode.timingStatus = 'completed'
  else if (usage?.timeStatus === 'running') rootNode.timingStatus = 'running'

  const nodes = [rootNode, ...handoffNodes, ...workers]
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const edgeDrafts: EdgeDraft[] = []
  const addEdge = (from: string, to: string, kind: ExecutionGraphEdgeKind, label?: string): void => {
    if (!from || !to || from === to) return
    edgeDrafts.push(label ? { from, to, kind, label } : { from, to, kind })
  }
  const placeNode = (node: ExecutionGraphNode, row: number, x: number, col: number): void => {
    node.row = row
    node.col = col
    node.x = x
    node.y = TOP_PADDING + row * (EXEC_GRAPH_NODE_HEIGHT + EXEC_GRAPH_ROW_GAP)
    node.width = EXEC_GRAPH_NODE_WIDTH
    node.height = EXEC_GRAPH_NODE_HEIGHT
  }
  const placeGrid = (batch: ExecutionGraphNode[], startRow: number): number => {
    let rowsUsed = 0
    for (let index = 0; index < batch.length; index += 2) {
      const chunk = batch.slice(index, index + 2)
      const row = startRow + rowsUsed
      if (chunk.length === 1) {
        placeNode(chunk[0], row, CENTER_X, 2)
      } else {
        placeNode(chunk[0], row, LEFT_X, 0)
        placeNode(chunk[1], row, RIGHT_X, 1)
      }
      rowsUsed += 1
    }
    return rowsUsed
  }
  const layoutWorkerChildren = (
    parentNode: ExecutionGraphNode,
    children: ExecutionGraphNode[],
    startRow: number
  ): number => {
    if (children.length === 0) return startRow
    const batches = groupBatches(children, nowMs)
    let cursor = startRow
    let previous: ExecutionGraphNode[] = []
    for (let batchIndex = 0; batchIndex < batches.length; batchIndex += 1) {
      const batch = batches[batchIndex]
      const sources =
        batchIndex === 0 ? [parentNode] : previous.length === 1 ? previous : [parentNode]
      const rowsUsed = placeGrid(batch, cursor)
      for (const child of batch) {
        for (const source of sources) {
          if (source.id === child.id) continue
          const kind: ExecutionGraphEdgeKind =
            source.kind === 'worker' ? 'sequential' : 'worker'
          addEdge(source.id, child.id, kind)
        }
      }
      cursor += rowsUsed
      previous = batch
    }
    return cursor
  }

  placeNode(rootNode, 0, CENTER_X, 2)
  let cursorRow = 1
  const directWorkers = workers.filter((node) => node.parentId === 'root')
  const workersByParent = new Map<string, ExecutionGraphNode[]>()
  for (const node of workers) {
    if (!node.parentId || node.parentId === 'root') continue
    const list = workersByParent.get(node.parentId) ?? []
    list.push(node)
    workersByParent.set(node.parentId, list)
  }
  if (directWorkers.length > 0) {
    cursorRow = layoutWorkerChildren(rootNode, directWorkers, cursorRow)
  }
  if (handoffNodes.length > 0) {
    const handoffRows = placeGrid(handoffNodes, cursorRow)
    for (const handoff of handoffNodes) addEdge(rootNode.id, handoff.id, 'handoff', 'handoff')
    cursorRow += handoffRows
    for (const handoff of handoffNodes) {
      cursorRow = layoutWorkerChildren(handoff, workersByParent.get(handoff.id) ?? [], cursorRow)
    }
  }
  for (const node of nodes) {
    if (node.row < 0 || !Number.isFinite(node.row)) {
      placeNode(node, cursorRow, CENTER_X, 2)
      cursorRow += 1
    }
  }

  for (const node of nodes) {
    const badgeText = truncateGraphText(node.badge, NODE_BADGE_MAX_WIDTH, NODE_BADGE_FONT)
    node.badgeText = badgeText
    const badgeWidth = estimateTextWidth(badgeText, NODE_BADGE_FONT)
    const labelAvailable = Math.max(
      24,
      EXEC_GRAPH_NODE_WIDTH - NODE_LABEL_X - NODE_PADDING_X - badgeWidth - (badgeText ? 6 : 0)
    )
    node.labelText = truncateGraphText(node.label, labelAvailable, NODE_NAME_FONT)
    node.subtitleText = truncateGraphText(node.subtitle, NODE_SUBTITLE_MAX_WIDTH, NODE_SUB_FONT)
    node.contextBarPct =
      node.peakPct === undefined || !Number.isFinite(node.peakPct)
        ? 0
        : Math.max(0, Math.min(100, Math.round(node.peakPct * 100) / 100))
    node.x = safeCoord(node.x)
    node.y = safeCoord(node.y)
    node.width = EXEC_GRAPH_NODE_WIDTH
    node.height = EXEC_GRAPH_NODE_HEIGHT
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
  return {
    nodes,
    edges,
    width: EXEC_GRAPH_WIDTH,
    height: Number.isFinite(height) ? Math.max(0, height) : 0,
    isEmpty: nodes.length === 0,
    rootId: nodes.length > 0 ? 'root' : null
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
  const root = graph.nodes.find((node) => node.kind === 'root')
  return root?.id ?? graph.nodes[0].id
}
