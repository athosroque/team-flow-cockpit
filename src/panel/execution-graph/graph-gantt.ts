import { deterministicAccentFor } from '../../data/bot-registry'
import {
  buildExecutionGraph,
  EXEC_GANTT_MIN_CTX_LABEL_PCT,
  resolveWorkerAgentIconSrc,
  type ExecutionGraph,
  type ExecutionGraphChainChip,
  type ExecutionGraphGanttPhase,
  type ExecutionGraphGanttRow,
  type ExecutionGraphNode
} from '../../data/execution-graph'
import type { PanelStrings } from '../../data/i18n'
import type { AvatarSource, BotNode, ItemInsights, TaskFlowItem } from '../../types'
import type { ItemInsightReaderKind, ItemInsightReaderRef } from '../../types/items-flow-insights'
import { assetUrl, avatarHtml, currentDrawerItemKey, currentWorkerOrdinalIndexForItem, esc, panelStrings, relativeNow } from '../shared'
import { panelState, resolveS5BotAvatar } from '../state'
import { localizeText } from './inspector-metrics'
import { renderInspector } from './inspector-rows'

function safeHexColor(value: string | undefined): string {
  const clean = (value ?? '').trim()
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(clean) ? clean : ''
}

type RoleTone = 'blue' | 'purple' | 'green' | 'amber' | 'idle'

function roleTone(kind: string | undefined, fallback: string | undefined): RoleTone {
  if (kind === 'root') return 'blue'
  if (kind === 'handoff' || kind === 'validator') return 'purple'
  if (fallback === 'amber') return 'amber'
  return 'green'
}

function sanitizeLabel(value: string | undefined): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s*·(?:\s*·)+\s*/g, ' · ')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .trim()
}

function localizedLabel(value: string | undefined, locale: PanelStrings['locale']): string {
  return sanitizeLabel(localizeText(value ?? '', locale))
}

function formatGanttBarText(value: string | undefined): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!text || !/\d/.test(text)) return text
  if (/[A-Za-zÀ-ÿ]/.test(text)) return text.replace(/^(ctx|tokens)(?:\s+\1)+\b/i, '$1')
  return `ctx ${text}`
}

function renderGraphLegend(str: PanelStrings, inspectorOpen: boolean, showLegend = true): string {
  const items: Array<[string, string]> = [
    ['blue', str.execLegendRoot],
    ['purple', str.execLegendHandoff],
    ['green', str.execLegendOk],
    ['amber', str.execLegendWarn],
    ['idle', str.execLegendIdle]
  ]
  const legend = showLegend
    ? `<div class="exec-graph-legend" role="list" aria-label="${esc(str.execLegendLabel)}">${items
        .map(
          ([tone, label]) =>
            `<span class="exec-graph-legend-item" role="listitem"><span class="exec-graph-legend-dot tone-${tone}" aria-hidden="true"></span>${esc(label)}</span>`
        )
        .join('')}</div>`
    : ''
  const hintText = inspectorOpen ? str.execInspectorHintOpenState : str.execInspectorHintOpen
  const hint = `<span class="exec-graph-inspector-hint" data-exec-inspector-hint="1" data-inspector-open="${inspectorOpen ? 'true' : 'false'}">${esc(hintText)}</span>`
  return `<div class="exec-graph-legend-row">${legend}${hint}</div>`
}

function resolveAvatarForNode(
  botId: string | undefined,
  botName: string | undefined,
  fallback: ExecutionGraphNode['avatar']
): AvatarSource {
  const cached = resolveS5BotAvatar(botId, botName)
  if (cached) return cached
  const src = typeof fallback?.src === 'string' ? fallback.src.trim() : ''
  if (src) {
    return {
      kind: fallback?.kind ?? (src.startsWith('data:') ? 'data' : 'asset'),
      src
    }
  }
  return { kind: 'fallback', src: null }
}

function nodeAccentHex(
  botId: string | undefined,
  botName: string | undefined,
  accentHex: string | undefined,
  fallbackKey: string | undefined
): string {
  const clean = safeHexColor(accentHex)
  if (clean) return clean
  return deterministicAccentFor(botId || botName || fallbackKey || 'bot')
}

function renderChainChipHtml(
  chip: ExecutionGraphChainChip,
  selectedId: string | null,
  str: PanelStrings
): string {
  const selected = chip.nodeId === selectedId
  const tone = roleTone(chip.kind, chip.tone)
  const label = sanitizeLabel(chip.label)
  const avatar = resolveAvatarForNode(chip.botId, chip.botName ?? chip.label, chip.avatar)
  const accent = nodeAccentHex(chip.botId, chip.botName, chip.accentHex, chip.nodeId)
  const avatarMarkup = avatarHtml(avatar, accent, chip.botName || chip.label || 'Bot', 'xs')
  const aria = localizedLabel(chip.ariaLabel, str.locale)
  const title = localizedLabel(chip.title, str.locale)
  return `<div class="exec-graph-chain-chip tone-${tone}${selected ? ' is-selected' : ''}" data-exec-graph-node="${esc(chip.nodeId)}" data-exec-node-id="${esc(chip.nodeId)}" data-exec-graph-chain-chip="1" data-exec-node-kind="${chip.kind}" data-exec-node-role="${esc(chip.roleLabel)}" data-tone="${tone}" data-selected="${selected ? 'true' : 'false'}" role="button" tabindex="0" aria-pressed="${selected ? 'true' : 'false'}" aria-label="${esc(aria)}" title="${esc(title)}"><span class="exec-graph-chain-avatar" aria-hidden="true">${avatarMarkup}</span><span class="exec-graph-chain-name">${esc(label)}</span></div>`
}

function renderGanttIconHtml(entry: ExecutionGraphGanttPhase): string {
  if (entry.iconKind === 'agent') {
    const src = resolveWorkerAgentIconSrc({ agentIconSrc: entry.agentIconSrc })
    return `<img class="exec-icon exec-graph-node-agent-icon exec-graph-gantt-icon" src="${esc(assetUrl(src))}" alt="" loading="lazy" draggable="false" />`
  }
  const avatar = resolveAvatarForNode(entry.botId, entry.botName ?? entry.label, entry.avatar)
  const accent = nodeAccentHex(entry.botId, entry.botName, entry.accentHex, entry.nodeId)
  return avatarHtml(avatar, accent, entry.botName || entry.label || 'Bot', 'xs')
}

function renderGanttPhaseHtml(
  phase: ExecutionGraphGanttPhase,
  selectedId: string | null,
  str: PanelStrings,
  position: 'previous' | 'following'
): string {
  const selected = phase.nodeId === selectedId
  const tone = roleTone(phase.kind, phase.tone)
  const label = sanitizeLabel(phase.label)
  const aria = localizedLabel(phase.ariaLabel, str.locale)
  const edgeAttrs = phase.incomingEdgeId
    ? ` data-exec-graph-edge="${esc(phase.incomingEdgeId)}" data-edge-kind="${esc(phase.incomingEdgeKind ?? '')}"`
    : ''
  return `<div class="exec-graph-gantt-phase tone-${tone}${selected ? ' is-selected' : ''}" data-exec-graph-node="${esc(phase.nodeId)}" data-exec-node-id="${esc(phase.nodeId)}" data-exec-graph-phase="${position}" data-exec-node-kind="${phase.kind}" data-exec-node-role="${esc(phase.roleLabel)}" data-tone="${tone}" data-selected="${selected ? 'true' : 'false'}" role="button" tabindex="0" aria-pressed="${selected ? 'true' : 'false'}" aria-label="${esc(aria)}"${edgeAttrs}>${renderGanttIconHtml(phase)}<span class="exec-graph-gantt-phase-label">${esc(label)}</span><span class="exec-graph-gantt-phase-range">${esc(phase.rangeLabel)}</span><span class="exec-graph-gantt-phase-dur">${esc(phase.durationLabel)}</span></div>`
}

function renderGanttRowHtml(
  row: ExecutionGraphGanttRow,
  selectedId: string | null,
  str: PanelStrings
): string {
  const selected = row.nodeId === selectedId
  const tone = roleTone(row.kind, row.tone)
  const left = Number.isFinite(row.leftPct) ? Math.min(100, Math.max(0, row.leftPct)) : 0
  const width = Number.isFinite(row.widthPct) ? Math.min(100, Math.max(0, row.widthPct)) : 0
  const aria = localizedLabel(row.ariaLabel, str.locale)
  const shortLabel = localizedLabel(row.shortLabel || row.label, str.locale)
  const barText = formatGanttBarText(row.barText)
  const showBarText = Boolean(barText) && width >= EXEC_GANTT_MIN_CTX_LABEL_PCT
  const edgeAttrs = row.incomingEdgeId
    ? ` data-exec-graph-edge="${esc(row.incomingEdgeId)}" data-edge-kind="${esc(row.incomingEdgeKind ?? '')}"`
    : ''
  return `<div class="exec-graph-gantt-row tone-${tone}${selected ? ' is-selected' : ''}" data-exec-graph-node="${esc(row.nodeId)}" data-exec-node-id="${esc(row.nodeId)}" data-exec-gantt-row="${esc(row.nodeId)}" data-exec-node-kind="${row.kind}" data-exec-node-role="${esc(row.roleLabel)}" data-tone="${tone}" data-selected="${selected ? 'true' : 'false'}" data-ctx-measured="${row.contextMeasured ? 'true' : 'false'}" role="button" tabindex="0" aria-pressed="${selected ? 'true' : 'false'}" aria-label="${esc(aria)}"${edgeAttrs}><span class="exec-graph-gantt-name">${renderGanttIconHtml(row)}<span class="exec-graph-gantt-label">${esc(shortLabel)}</span></span><span class="exec-graph-gantt-track" data-exec-gantt-track="1"><span class="exec-graph-gantt-bar tone-${tone}${row.contextAlert ? ' is-alert' : ''}" data-exec-gantt-bar="1" style="left:${esc(String(left))}%;width:${esc(String(width))}%">${showBarText ? `<span class="exec-graph-gantt-bar-text">${esc(barText)}</span>` : ''}</span></span><span class="exec-graph-gantt-dur">${esc(row.durationLabel)}</span></div>`
}

function renderMacroChainHtml(
  graph: ExecutionGraph,
  selectedId: string | null,
  str: PanelStrings
): string {
  const chips = graph.macroChain
  if (!chips || chips.length === 0) return ''
  const arrow = '<span class="exec-graph-chain-arrow" aria-hidden="true">→</span>'
  return `<div class="exec-graph-chain" data-exec-graph-chain="1" role="group" aria-label="${esc(str.execChainAria(chips.length))}">${chips
    .map((chip) => renderChainChipHtml(chip, selectedId, str))
    .join(arrow)}</div>`
}

function renderGanttHtml(
  graph: ExecutionGraph,
  selectedId: string | null,
  str: PanelStrings
): string {
  const gantt = graph.gantt
  if (!gantt || gantt.rows.length === 0) return ''
  const pauseHtml =
    gantt.hasLongPause && gantt.gapMs > 0
      ? `<span class="exec-graph-gantt-pause" data-exec-gantt-pause="1">⏸ ${esc(str.execGanttPause(gantt.gapLabel))}</span>`
      : ''
  const previousHtml =
    gantt.previousPhases.length > 0
      ? `<div class="exec-graph-gantt-phases" data-exec-gantt-phases="previous" role="group" aria-label="${esc(str.execGanttPreviousPhase)}"><span class="exec-graph-gantt-phases-label">${esc(str.execGanttPreviousPhase)}</span>${gantt.previousPhases
          .map((phase) => renderGanttPhaseHtml(phase, selectedId, str, 'previous'))
          .join('')}${pauseHtml}</div>`
      : ''
  const followingHtml =
    gantt.followingPhases.length > 0
      ? `<div class="exec-graph-gantt-phases" data-exec-gantt-phases="following" role="group" aria-label="${esc(str.execGanttFollowingPhase)}"><span class="exec-graph-gantt-phases-label">${esc(str.execGanttFollowingPhase)}</span>${gantt.followingPhases
          .map((phase) => renderGanttPhaseHtml(phase, selectedId, str, 'following'))
          .join('')}${previousHtml ? '' : pauseHtml}</div>`
      : ''
  const showAxis = gantt.rows.length > 1 && gantt.axisTicks.length > 0
  const axis = showAxis
    ? `<div class="exec-graph-gantt-axis" data-exec-gantt-axis="1" role="group" aria-label="${esc(str.execGanttAxisLabel)}"><span class="exec-graph-gantt-axis-gutter" aria-hidden="true"></span><div class="exec-graph-gantt-axis-track">${gantt.axisTicks
        .map(
          (tick) =>
            `<span class="exec-graph-gantt-tick" data-exec-gantt-tick="1" style="left:${esc(String(tick.leftPct))}%">${esc(tick.label)}</span>`
        )
        .join('')}</div><span class="exec-graph-gantt-axis-unit">BRT</span></div>`
    : ''
  const rowsHtml = gantt.rows
    .map((row) => renderGanttRowHtml(row, selectedId, str))
    .join('')
  return `${previousHtml}<div class="exec-graph-gantt" data-exec-gantt="1" data-exec-gantt-rows="${gantt.rows.length}" data-exec-gantt-window="${esc(gantt.windowLabel)}" data-exec-gantt-pause="${gantt.hasLongPause ? '1' : '0'}" role="group" aria-label="${esc(str.execGanttAria(gantt.rows.length))}">${axis}${rowsHtml}</div>${followingHtml}`
}

function graphInputFor(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  insights: ItemInsights | undefined
): ExecutionGraph {
  const snapshot = panelState.snapshot
  const str = panelStrings(snapshot)
  return buildExecutionGraph({
    item,
    ...(ownerBot ? { ownerBot } : {}),
    ...(insights ? { insights } : {}),
    bots: snapshot?.bots ?? [],
    ...(snapshot?.sessionBots ? { sessionBots: snapshot.sessionBots } : {}),
    ordinals: currentWorkerOrdinalIndexForItem(item),
    nowMs: relativeNow(snapshot),
    localize: (text: string) => localizeText(text, str.locale)
  })
}

export function buildDrawerExecutionGraph(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined,
  insights: ItemInsights | undefined
): ExecutionGraph {
  return graphInputFor(item, ownerBot, insights)
}

function cleanReaderToken(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nodeMatchesReaderKind(node: ExecutionGraphNode, kind: ItemInsightReaderKind): boolean {
  if (kind === 'principal') return node.kind === 'root'
  if (kind === 'validator') return node.kind === 'validator'
  if (kind === 'handoff') return node.kind === 'handoff'
  return node.kind === 'worker'
}

function pickReaderNode(
  matches: ExecutionGraphNode[],
  kind: ItemInsightReaderKind
): string | null {
  if (matches.length === 0) return null
  const preferred = matches.find((node) => nodeMatchesReaderKind(node, kind)) ?? matches[0]
  return preferred.id
}

/** Resolve o nó do ExecutionGraph correspondente a um leitor (nodeId -> dispatch -> session -> bot -> root). */
export function resolveExecutionNodeIdForReader(
  graph: ExecutionGraph,
  ref: ItemInsightReaderRef | null | undefined
): string | null {
  const nodes = graph?.nodes
  if (!ref || !Array.isArray(nodes) || nodes.length === 0) return null
  const kind: ItemInsightReaderKind =
    ref.kind === 'handoff' || ref.kind === 'principal' || ref.kind === 'validator'
      ? ref.kind
      : 'worker'
  const nodeId = cleanReaderToken(ref.nodeId)
  if (nodeId) {
    const exact = nodes.find((node) => node.id === nodeId)
    if (exact) return exact.id
    const lowered = nodeId.toLowerCase()
    const loose = nodes.find((node) => node.id.toLowerCase() === lowered)
    if (loose) return loose.id
  }
  const dispatchId = cleanReaderToken(ref.dispatchId)
  if (dispatchId) {
    const lower = dispatchId.toLowerCase()
    const matches = nodes.filter((node) => {
      const nodeDispatch = cleanReaderToken(node.dispatchId).toLowerCase()
      if (nodeDispatch && nodeDispatch === lower) return true
      const id = node.id.toLowerCase()
      return id === lower || id.endsWith(`:${lower}`)
    })
    const picked = pickReaderNode(matches, kind)
    if (picked) return picked
  }
  const sessionId = cleanReaderToken(ref.sessionId)
  if (sessionId) {
    const lower = sessionId.toLowerCase()
    const matches = nodes.filter((node) =>
      [node.sessionId, node.agentSessionId, node.chatId, node.delegatedSession?.sessionId]
        .map((value) => cleanReaderToken(value).toLowerCase())
        .some((value) => Boolean(value) && value === lower)
    )
    const picked = pickReaderNode(matches, kind)
    if (picked) return picked
  }
  const botTokens = [ref.botId, ref.botName]
    .map((value) => cleanReaderToken(value).toLowerCase())
    .filter(Boolean)
  if (botTokens.length > 0) {
    const matches = nodes.filter((node) => {
      const nodeTokens = [node.botId, node.botName]
        .map((value) => cleanReaderToken(value).toLowerCase())
        .filter(Boolean)
      return nodeTokens.some((token) => botTokens.includes(token))
    })
    const picked = pickReaderNode(matches, kind)
    if (picked) return picked
  }
  if (kind === 'principal') {
    const root =
      nodes.find((node) => node.id === graph.rootId) ?? nodes.find((node) => node.kind === 'root')
    if (root) return root.id
    if (nodes.some((node) => node.id === 'root')) return 'root'
  }
  const label = cleanReaderToken(ref.label)
  if (label) {
    const lower = label.toLowerCase()
    const direct = nodes.find((node) =>
      [node.label, node.insight?.workerLabel, node.botName].some(
        (candidate) => cleanReaderToken(candidate).toLowerCase() === lower
      )
    )
    if (direct) return direct.id
    const ordinalMatch =
      /^(?:w|worker)\s*#?\s*(\d+)$/i.exec(lower) ||
      /^r(\d+)$/i.exec(lower) ||
      /^#?(\d+)$/.exec(lower)
    if (ordinalMatch) {
      const ordinal = Number(ordinalMatch[1])
      const worker = nodes.find((node) => {
        if (node.kind !== 'worker') return false
        if (node.insight?.ordinal === ordinal) return true
        return new RegExp(`(?:worker\\s*#|w\\s*#|\\br|#)\\s*${ordinal}\\b`, 'i').test(node.label)
      })
      if (worker) return worker.id
      const anyKind = nodes.find((node) => node.insight?.ordinal === ordinal)
      if (anyKind) return anyKind.id
    }
  }
  return null
}

function resolveSelection(graph: ExecutionGraph): string | null {
  const selected = panelState.execGraphSelectedNodeId
  if (!selected) return null
  const itemKey = currentDrawerItemKey()
  const sameItem = panelState.execGraphSelectionItemKey === itemKey
  const exists = graph.nodes.some((node) => node.id === selected)
  if (!sameItem || !exists) {
    panelState.execGraphSelectedNodeId = null
    panelState.execGraphSelectionItemKey = null
    return null
  }
  return selected
}

export function setDrawerExecutionSelection(nodeId: string | null): void {
  const clean = (nodeId ?? '').trim()
  if (!clean) {
    panelState.execGraphSelectedNodeId = null
    panelState.execGraphSelectionItemKey = null
    return
  }
  panelState.execGraphSelectedNodeId = clean
  panelState.execGraphSelectionItemKey = currentDrawerItemKey()
}

export function toggleDrawerExecutionSelection(nodeId: string): void {
  const clean = (nodeId ?? '').trim()
  if (!clean) return
  const itemKey = currentDrawerItemKey()
  if (
    panelState.execGraphSelectedNodeId === clean &&
    panelState.execGraphSelectionItemKey === itemKey
  ) {
    setDrawerExecutionSelection(null)
    return
  }
  setDrawerExecutionSelection(clean)
}

export function setDrawerExecutionView(view: 'graph' | 'list'): void {
  const next = view === 'list' ? 'list' : 'graph'
  if (next === 'graph' && panelState.execGraphView === 'list') {
    setDrawerExecutionSelection(null)
  }
  panelState.execGraphView = next
}

export function renderExecutionGraphBlockHtml(args: {
  item: TaskFlowItem
  ownerBot: BotNode | undefined
  graph: ExecutionGraph
  str: PanelStrings
  headHtml: string
}): string {
  const { item, ownerBot, graph, str, headHtml } = args
  const number = esc(item.number)
  if (graph.isEmpty) {
    return `<div class="block exec-block" data-dom-key="exec-block:${number}" data-exec-view-active="graph">${headHtml}<div class="exec-empty muted" data-exec-graph-empty="1">${esc(str.execGraphEmpty)}</div></div>`
  }
  const selectedId = resolveSelection(graph)
  const selectedNode = selectedId ? graph.nodes.find((node) => node.id === selectedId) ?? null : null
  const now = relativeNow()
  const chain = renderMacroChainHtml(graph, selectedId, str)
  const gantt = renderGanttHtml(graph, selectedId, str)
  const legend = renderGraphLegend(str, selectedNode !== null, graph.gantt.rows.length > 0)
  const inspector = selectedNode
    ? renderInspector({ node: selectedNode, item, ownerBot, str, now })
    : ''
  return `<div class="block exec-block" data-dom-key="exec-block:${number}" data-exec-view-active="graph">${headHtml}<div class="exec-dag" data-exec-graph="1" data-exec-graph-view="chain-gantt" data-exec-graph-selected="${esc(selectedId ?? '')}" data-exec-graph-count="${graph.nodes.length}">${chain}${gantt}${legend}${inspector}</div></div>`
}
