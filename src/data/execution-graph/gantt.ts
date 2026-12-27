import type { ItemInsights, TaskFlowItem, TokenRoundSeries, TokenUsageSummary } from '../../types'
import { formatBrtClockParts } from '../brt-time'
import { formatDurationCoarse, formatDurationPrecise } from '../usage-format'
import { cacheHitRate, formatRoundCount, type CacheHitTone } from '../usage-rounds'
import { normalizeStatusKey, stripRedundantItemTitlePrefix } from '../view-helpers'
import {
  cleanDisplayLabel,
  cleanExecutionLabel,
  cleanText,
  executionGraphContextAlert,
  EXEC_GANTT_DEFAULT_PHASE_MS,
  EXEC_GANTT_LONG_GAP_MIN_MS,
  EXEC_GANTT_LONG_GAP_RATIO,
  EXEC_GANTT_MAX_INFER_PHASE_MS,
  EXEC_GANTT_MIN_BAR_PCT,
  EXEC_GANTT_MIN_CTX_LABEL_PCT,
  EXEC_GANTT_TICK_COUNT,
  finiteNonNegative,
  finiteTimestamp,
  normKey,
  resolveExecutionNodePeakContext,
  type ExecutionGraph,
  type ExecutionGraphChainChip,
  type ExecutionGraphEdge,
  type ExecutionGraphEdgeKind,
  type ExecutionGraphGantt,
  type ExecutionGraphGanttAxisTick,
  type ExecutionGraphGanttPhase,
  type ExecutionGraphGanttRow,
  type ExecutionGraphGanttStatusTone,
  type ExecutionGraphGanttTone,
  type ExecutionGraphNode,
  type ExecutionGraphTone
} from './model'

export function emptyExecutionGantt(): ExecutionGraphGantt {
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

export function buildMacroChain(nodes: ExecutionGraphNode[], item: TaskFlowItem): ExecutionGraphChainChip[] {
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
  const clean = cleanExecutionLabel(value).replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const separatorIndex = clean.search(/[:—–]/)
  const head = separatorIndex > 0 ? clean.slice(0, separatorIndex).trim() : clean
  const source = cleanExecutionLabel(head) || clean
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
    if (stripped) return cleanExecutionLabel(stripped) || stripped
  }
  const cleanedFallback = cleanExecutionLabel(fallback) || cleanText(fallback)
  if (cleanedFallback) return cleanedFallback
  return cleanExecutionLabel(node.label) || cleanText(node.label)
}

function ganttShortLabel(
  node: ExecutionGraphNode,
  fullTitle: string,
  fallbackLabel: string
): string {
  const round = cleanExecutionLabel(node.roundLabel)
  const rawTitle = cleanText(node.taskTitle)
  const marker = ganttWaveMarker(fullTitle)
  if (node.kind !== 'worker') {
    const botLabel =
      cleanExecutionLabel(node.botName) ||
      cleanExecutionLabel(fallbackLabel) ||
      cleanExecutionLabel(node.label)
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
  const roundNumber = Number(round.replace(/^W/i, ''))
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

export function phaseGanttInterval(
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

export function buildExecutionGantt(args: {
  nodes: ExecutionGraphNode[]
  edges: ExecutionGraphEdge[]
  item: TaskFlowItem
  nowMs: number
  claimedCountByNode: Map<string, number>
  localize: (text: string) => string
  insights?: ItemInsights
}): ExecutionGraphGantt {
  const { nodes, edges, item, nowMs, claimedCountByNode, localize, insights } = args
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
      ? cleanDisplayLabel(
          node.kind === 'validator'
            ? node.label || node.roleTag || localize('Validador')
            : node.botName || node.label || node.roleTag || localize('Handoff')
        )
      : cleanDisplayLabel(node.label) || node.label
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
    if (node.kind === 'handoff') {
      const claimed = claimedCountByNode.get(node.id) ?? 0
      const hasRealWindow = finiteTimestamp(node.completedAtMs) !== undefined
      if (claimed === 0 || hasRealWindow) {
        const interval = phaseGanttInterval(node, nodes, item, nowMs)
        if (interval) addRawRow(node, index, interval)
      }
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
  const closureEndMs = Math.max(
    finiteTimestamp(item.closedAtMs) ?? 0,
    finiteTimestamp(item.usage?.closedAtMs) ?? 0,
    finiteTimestamp(insights?.time?.windowEndMs) ?? 0,
    finiteTimestamp(insights?.time?.executionEndedAtMs) ?? 0,
    ...sorted.map((row) => row.endedAtMs)
  )
  const focusStartMs = main.startMs
  const focusEndMs = Math.max(main.endMs, closureEndMs)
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
    const subtitleLabel = cleanDisplayLabel(node.subtitle)
    const title = uniqueJoin([
      row.label,
      roleLabel,
      statusLabel,
      timeWindowLabel,
      durationLabel,
      subtitleLabel
    ])
    const peakView = resolveExecutionNodePeakContext(node)
    const peakTokensLabel = peakView && peakView.tokens > 0 ? peakView.tokensText : ''
    const peakPctLabel =
      peakView && peakView.tokens > 0 && peakView.pctText !== '—' ? peakView.pctText : ''
    const peakPct =
      peakView && peakView.tokens > 0 && typeof peakView.pct === 'number' && Number.isFinite(peakView.pct)
        ? peakView.pct
        : null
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
      peakTokensLabel,
      peakPctLabel,
      peakPct,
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
      const phase = toPhase(row)
      const peakPct =
        phase.peakPct !== null && Number.isFinite(phase.peakPct)
          ? roundPct(clampPct(phase.peakPct, 0, 100))
          : null
      const rawBarPctText =
        phase.peakPctLabel && /\d/.test(phase.peakPctLabel)
          ? phase.peakPctLabel
          : `${Math.round(peakPct ?? 0)}%`
      const candidateBarText =
        row.contextMeasured && peakPct !== null
          ? /^ctx\b/i.test(rawBarPctText.trim())
            ? rawBarPctText.trim()
            : `ctx ${rawBarPctText.trim()}`
          : ''
      const requiredBarPct = candidateBarText
        ? Math.max(EXEC_GANTT_MIN_CTX_LABEL_PCT, 4.7 + candidateBarText.length * 2.94)
        : Number.POSITIVE_INFINITY
      const barText = candidateBarText && widthPct >= requiredBarPct ? candidateBarText : ''
      return {
        ...phase,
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
