import type { ItemInsights, ItemTimelineNode, TaskFlowItem } from '../../types'
import { findBotByIdentity, type ItemParticipantBot } from '../item-flow'
import { formatDurationCoarse, itemDurationMs } from '../usage-format'
import { effectiveContextCap } from '../usage-rounds'
import { taskStatusLabel } from '../view-helpers'
import { buildExecutionGantt, buildMacroChain, emptyExecutionGantt, phaseGanttInterval } from './gantt'
import {
  baseNode,
  BOTTOM_PADDING,
  CENTER_X,
  cleanText,
  compareWorkers,
  createDelegatedBadge,
  createRootBadge,
  estimateTextWidth,
  executionGraphContextAlert,
  EXEC_GRAPH_MAX_COLUMNS,
  EXEC_GRAPH_NODE_HEIGHT,
  EXEC_GRAPH_NODE_WIDTH,
  EXEC_GRAPH_ROW_GAP,
  EXEC_GRAPH_WIDTH,
  finiteNonNegative,
  finiteTimestamp,
  formatExecutionPeakContext,
  groupBatches,
  isAuditorIdentity,
  LEFT_X,
  MAX_FULL_NAME_CHARS,
  NODE_BADGE_MAX_WIDTH,
  NODE_NAME_AVAILABLE,
  NODE_NAME_FONT,
  NODE_NAME_X,
  NODE_PADDING_X,
  NODE_ROLE_FONT,
  NODE_SUB_FONT,
  NODE_SUBTITLE_MAX_WIDTH,
  normKey,
  normalizeState,
  participantFor,
  RIGHT_X,
  rootStatusTone,
  roundSeriesHasCacheMiss,
  safeCoord,
  shortId,
  TOP_PADDING,
  truncateGraphText,
  type EdgeDraft,
  type ExecutionGraph,
  type ExecutionGraphBotRef,
  type ExecutionGraphCounts,
  type ExecutionGraphEdge,
  type ExecutionGraphEdgeKind,
  type ExecutionGraphNode
} from './model'

export interface FinalizeExecutionGraphArgs {
  item: TaskFlowItem
  nowMs: number
  localize: (text: string) => string
  ownerBot?: ExecutionGraphBotRef
  insights?: ItemInsights
  bots: readonly ExecutionGraphBotRef[]
  participants: readonly ItemParticipantBot[]
  timelineValidatorEntries: Array<{
    participant: ItemParticipantBot
    timeline: ItemTimelineNode
  }>
  matchesNamedToken: (text: string, name: string) => boolean
  coordinatorNodes: ExecutionGraphNode[]
  validatorNodes: ExecutionGraphNode[]
  allDelegatedNodes: ExecutionGraphNode[]
  sortedWorkers: ExecutionGraphNode[]
  sortedValidators: ExecutionGraphNode[]
  validatorValidatedWorkers: Map<string, ExecutionGraphNode[]>
  assignValidatedWorkers: (validator: ExecutionGraphNode) => void
  validatorTime: (node: ExecutionGraphNode) => number | undefined
  claimedCountByNode: Map<string, number>
  registerValidatorDispatchIds: (nodeId: string, ids: Array<string | undefined>) => void
}

export function finalizeExecutionGraph(args: FinalizeExecutionGraphArgs): ExecutionGraph {
  const {
    item,
    nowMs,
    localize,
    ownerBot,
    insights,
    bots,
    participants,
    timelineValidatorEntries,
    matchesNamedToken,
    coordinatorNodes,
    validatorNodes,
    allDelegatedNodes,
    sortedWorkers,
    sortedValidators,
    validatorValidatedWorkers,
    assignValidatedWorkers,
    validatorTime,
    claimedCountByNode,
    registerValidatorDispatchIds
  } = args
  const usage = item.usage
  const hasRoot = Boolean(usage?.principal) || allDelegatedNodes.length > 0 || sortedWorkers.length > 0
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
    localize,
    ...(insights ? { insights } : {})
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
