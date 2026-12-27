import { deterministicAccentFor } from '../../data/bot-registry'
import {
  buildExecutionGraph,
  EXEC_GANTT_MIN_CTX_LABEL_PCT,
  executionGraphContextAlert,
  resolveWorkerAgentIconSrc,
  selectInitialExecutionNodeId,
  type ExecutionGraph,
  type ExecutionGraphChainChip,
  type ExecutionGraphGanttPhase,
  type ExecutionGraphGanttRow,
  type ExecutionGraphNode
} from '../../data/execution-graph'
import type { PanelStrings } from '../../data/i18n'
import type { AvatarSource, BotNode, ItemInsights, TaskFlowItem } from '../../types'
import { assetUrl, avatarHtml, currentDrawerItemKey, currentWorkerOrdinalIndexForItem, esc, panelStrings, relativeNow } from '../shared'
import { panelState, resolveS5BotAvatar } from '../state'
import { localizeText } from './inspector-metrics'
import { renderInspector } from './inspector-rows'

function safeHexColor(value: string | undefined): string {
  const clean = (value ?? '').trim()
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(clean) ? clean : ''
}

function renderGraphLegend(str: PanelStrings): string {
  const items: Array<[string, string]> = [
    ['blue', str.execLegendRoot],
    ['purple', str.execLegendHandoff],
    ['green', str.execLegendOk],
    ['amber', str.execLegendWarn],
    ['idle', str.execLegendIdle]
  ]
  return `<div class="exec-graph-legend" role="list" aria-label="${esc(str.execLegendLabel)}">${items
    .map(
      ([tone, label]) =>
        `<span class="exec-graph-legend-item" role="listitem"><span class="exec-graph-legend-dot tone-${tone}" aria-hidden="true"></span>${esc(label)}</span>`
    )
    .join('')}</div>`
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
  const avatar = resolveAvatarForNode(chip.botId, chip.botName ?? chip.label, chip.avatar)
  const accent = nodeAccentHex(chip.botId, chip.botName, chip.accentHex, chip.nodeId)
  const avatarMarkup = avatarHtml(avatar, accent, chip.botName || chip.label || 'Bot', 'xs')
  const aria = localizeText(chip.ariaLabel, str.locale)
  const title = localizeText(chip.title, str.locale)
  return `<div class="exec-graph-chain-chip tone-${chip.tone}${selected ? ' is-selected' : ''}" data-exec-graph-node="${esc(chip.nodeId)}" data-exec-node-id="${esc(chip.nodeId)}" data-exec-graph-chain-chip="1" data-exec-node-kind="${chip.kind}" data-exec-node-role="${esc(chip.roleLabel)}" data-tone="${chip.tone}" data-selected="${selected ? 'true' : 'false'}" role="button" tabindex="0" aria-pressed="${selected ? 'true' : 'false'}" aria-label="${esc(aria)}" title="${esc(title)}"><span class="exec-graph-chain-avatar" aria-hidden="true">${avatarMarkup}</span><span class="exec-graph-chain-name">${esc(chip.label)}</span></div>`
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

type GanttTooltipEntry = ExecutionGraphGanttPhase

function ganttTooltipTitle(entry: GanttTooltipEntry, str: PanelStrings): string {
  const shortLabel = localizeText(entry.shortLabel || entry.label, str.locale).trim()
  const fullTitle = localizeText(entry.fullTitle, str.locale).trim()
  if (!fullTitle) return shortLabel
  const subtitle = shortLabel.includes(' · ')
    ? shortLabel.split(' · ').slice(1).join(' · ').trim()
    : ''
  const normalizedFull = fullTitle.toLowerCase()
  if (
    normalizedFull === shortLabel.toLowerCase() ||
    (subtitle && normalizedFull === subtitle.toLowerCase())
  ) {
    return shortLabel
  }
  return `${shortLabel} — ${fullTitle}`
}

function ganttStatusToneClass(entry: GanttTooltipEntry): string {
  const tone = entry.statusTone
  return tone === 'ok' ||
    tone === 'run' ||
    tone === 'warn' ||
    tone === 'err' ||
    tone === 'idle' ||
    tone === 'handoff'
    ? tone
    : 'idle'
}

function renderGanttTooltipInnerHtml(entry: GanttTooltipEntry, str: PanelStrings): string {
  const title = ganttTooltipTitle(entry, str)
  const statusLabel = localizeText(entry.statusLabel, str.locale).trim()
  const statusTone = ganttStatusToneClass(entry)
  const statusHtml = statusLabel
    ? `<span class="exec-gantt-tooltip-status is-${statusTone}" data-tooltip-status="${statusTone}">● ${esc(statusLabel)}</span>`
    : ''
  const headHtml = `<div class="exec-gantt-tooltip-line exec-gantt-tooltip-head"><span class="exec-gantt-tooltip-title">${esc(title)}</span>${statusHtml}</div>`

  const windowLabel = localizeText(entry.timeWindowLabel, str.locale).trim()
  const durationLabel = localizeText(entry.durationLabel, str.locale).trim()
  const roundsLabel = localizeText(entry.roundsLabel, str.locale).trim()
  const metaParts: string[] = []
  if (windowLabel) {
    metaParts.push(`<span class="exec-gantt-tooltip-window">🕒 ${esc(windowLabel)}</span>`)
  }
  if (durationLabel) metaParts.push(`<strong class="exec-gantt-tooltip-dur">${esc(durationLabel)}</strong>`)
  if (roundsLabel) {
    metaParts.push(`<span class="exec-gantt-tooltip-rounds">${esc(roundsLabel)}</span>`)
  }
  const metaHtml = metaParts.length
    ? `<div class="exec-gantt-tooltip-line exec-gantt-tooltip-meta">${metaParts.join('<span class="exec-gantt-tooltip-sep" aria-hidden="true">·</span>')}</div>`
    : ''

  const rawPeakPct =
    typeof entry.peakPct === 'number' && Number.isFinite(entry.peakPct) ? entry.peakPct : null
  const peakTokensLabel = localizeText(entry.peakTokensLabel, str.locale).trim()
  const peakPctLabel = localizeText(entry.peakPctLabel, str.locale).trim()
  const parsedPctLabel = /^(\d+(?:[.,]\d+)?)%$/.exec(peakPctLabel)
  const peakPctNumber =
    rawPeakPct !== null
      ? rawPeakPct
      : parsedPctLabel
        ? Number(parsedPctLabel[1].replace(',', '.'))
        : null
  const peakPct =
    peakPctNumber !== null && Number.isFinite(peakPctNumber)
      ? Math.max(0, Math.min(100, peakPctNumber))
      : null
  const cacheHitPct =
    typeof entry.cacheHitPct === 'number' && Number.isFinite(entry.cacheHitPct)
      ? Math.max(0, Math.min(100, Math.round(entry.cacheHitPct)))
      : null
  let contextHtml = ''
  if (peakPct !== null || peakPctLabel || peakTokensLabel || cacheHitPct !== null) {
    const alert = entry.contextAlert === true || executionGraphContextAlert(peakPct ?? undefined)
    const tone = alert ? 'warn' : 'ok'
    const parts: string[] = [
      `<span class="exec-gantt-tooltip-context-label">${esc(str.execGanttPeakContext)}:</span>`
    ]
    if (peakPct !== null || peakPctLabel) {
      const width =
        peakPct !== null ? Math.round(peakPct * 10) / 10 : Math.round(Number(parsedPctLabel?.[1]?.replace(',', '.') ?? 0) * 10) / 10
      const pctDisplay = peakPctLabel || (peakPct !== null ? `${Math.round(peakPct)}%` : '')
      const pctText = `${pctDisplay}${peakTokensLabel ? ` (${peakTokensLabel})` : ''}`
      parts.push(
        `<span class="exec-gantt-tooltip-meter is-${tone}" data-peak-tone="${tone}" aria-hidden="true"><i class="exec-gantt-tooltip-meter-fill" style="width:${width}%"></i></span>`
      )
      parts.push(
        `<strong class="exec-gantt-tooltip-pct is-${tone}">${esc(pctText)}</strong>`
      )
    } else if (peakTokensLabel) {
      parts.push(`<strong class="exec-gantt-tooltip-pct">${esc(peakTokensLabel)}</strong>`)
    }
    if (cacheHitPct !== null) {
      parts.push('<span class="exec-gantt-tooltip-sep" aria-hidden="true">·</span>')
      const cacheTone = entry.cacheHitTone
      const cacheToneClass = cacheTone ? ` is-${cacheTone}` : ''
      parts.push(
        `<span class="exec-gantt-tooltip-cache${cacheToneClass}">${esc(str.execGanttCacheHit)} ${cacheHitPct}%</span>`
      )
    }
    contextHtml = `<div class="exec-gantt-tooltip-line exec-gantt-tooltip-context" data-gantt-context="1">${parts.join('')}</div>`
  }
  return `${headHtml}${metaHtml}${contextHtml}`
}

function renderGanttPhaseHtml(
  phase: ExecutionGraphGanttPhase,
  selectedId: string | null,
  str: PanelStrings,
  position: 'previous' | 'following'
): string {
  const selected = phase.nodeId === selectedId
  const aria = localizeText(phase.ariaLabel, str.locale)
  const edgeAttrs = phase.incomingEdgeId
    ? ` data-exec-graph-edge="${esc(phase.incomingEdgeId)}" data-edge-kind="${esc(phase.incomingEdgeKind ?? '')}"`
    : ''
  return `<div class="exec-graph-gantt-phase tone-${phase.tone}${selected ? ' is-selected' : ''}" data-exec-graph-node="${esc(phase.nodeId)}" data-exec-node-id="${esc(phase.nodeId)}" data-exec-graph-phase="${position}" data-exec-node-kind="${phase.kind}" data-exec-node-role="${esc(phase.roleLabel)}" data-tone="${phase.tone}" data-selected="${selected ? 'true' : 'false'}" role="button" tabindex="0" aria-pressed="${selected ? 'true' : 'false'}" aria-label="${esc(aria)}"${edgeAttrs}>${renderGanttIconHtml(phase)}<span class="exec-graph-gantt-phase-label">${esc(phase.label)}</span><span class="exec-graph-gantt-phase-range">${esc(phase.rangeLabel)}</span><span class="exec-graph-gantt-phase-dur">${esc(phase.durationLabel)}</span></div>`
}

function renderGanttRowHtml(
  row: ExecutionGraphGanttRow,
  selectedId: string | null,
  str: PanelStrings
): string {
  const selected = row.nodeId === selectedId
  const left = Number.isFinite(row.leftPct) ? Math.min(100, Math.max(0, row.leftPct)) : 0
  const width = Number.isFinite(row.widthPct) ? Math.min(100, Math.max(0, row.widthPct)) : 0
  const aria = localizeText(row.ariaLabel, str.locale)
  const shortLabel = localizeText(row.shortLabel || row.label, str.locale)
  const showBarText = Boolean(row.barText) && width >= EXEC_GANTT_MIN_CTX_LABEL_PCT
  const edgeAttrs = row.incomingEdgeId
    ? ` data-exec-graph-edge="${esc(row.incomingEdgeId)}" data-edge-kind="${esc(row.incomingEdgeKind ?? '')}"`
    : ''
  return `<div class="exec-graph-gantt-row tone-${row.tone}${selected ? ' is-selected' : ''}" data-exec-graph-node="${esc(row.nodeId)}" data-exec-node-id="${esc(row.nodeId)}" data-exec-gantt-row="${esc(row.nodeId)}" data-exec-node-kind="${row.kind}" data-exec-node-role="${esc(row.roleLabel)}" data-tone="${row.tone}" data-selected="${selected ? 'true' : 'false'}" data-ctx-measured="${row.contextMeasured ? 'true' : 'false'}" role="button" tabindex="0" aria-pressed="${selected ? 'true' : 'false'}" aria-label="${esc(aria)}"${edgeAttrs}><span class="exec-graph-gantt-name">${renderGanttIconHtml(row)}<span class="exec-graph-gantt-label">${esc(shortLabel)}</span></span><span class="exec-graph-gantt-track" data-exec-gantt-track="1"><span class="exec-graph-gantt-bar tone-${row.tone}${row.contextAlert ? ' is-alert' : ''}" data-exec-gantt-bar="1" style="left:${esc(String(left))}%;width:${esc(String(width))}%">${showBarText ? `<span class="exec-graph-gantt-bar-text">${esc(row.barText)}</span>` : ''}</span></span><span class="exec-graph-gantt-dur">${esc(row.durationLabel)}</span></div>`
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
  const tooltipEntries: GanttTooltipEntry[] = [
    ...gantt.rows,
    ...gantt.previousPhases,
    ...gantt.followingPhases
  ]
  const selectedEntry = tooltipEntries.find((entry) => entry.nodeId === selectedId)
  const tooltipEntry = selectedEntry ?? gantt.rows[0]
  const tooltipHtml = tooltipEntry
    ? `<div class="exec-gantt-tooltip" data-exec-gantt-tooltip="1" data-tooltip-node="${esc(tooltipEntry.nodeId)}" role="status" aria-live="polite">${renderGanttTooltipInnerHtml(tooltipEntry, str)}</div>`
    : ''
  const tooltipTemplates = tooltipEntries
    .map(
      (entry) =>
        `<template data-exec-gantt-tooltip-template="${esc(entry.nodeId)}">${renderGanttTooltipInnerHtml(entry, str)}</template>`
    )
    .join('')
  return `${previousHtml}<div class="exec-graph-gantt" data-exec-gantt="1" data-exec-gantt-rows="${gantt.rows.length}" data-exec-gantt-window="${esc(gantt.windowLabel)}" data-exec-gantt-pause="${gantt.hasLongPause ? '1' : '0'}" role="group" aria-label="${esc(str.execGanttAria(gantt.rows.length))}">${axis}${rowsHtml}${tooltipHtml}${tooltipTemplates}</div>${followingHtml}`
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

function graphLooksRich(graph: ExecutionGraph): boolean {
  return graph.nodes.some(
    (node) =>
      node.kind === 'handoff' ||
      node.kind === 'validator' ||
      (node.kind === 'worker' && (node.insight || node.usage || node.timelineNode)) ||
      (node.kind === 'root' && (Boolean(node.tokens) || Boolean(node.rounds)))
  )
}

function resolveSelection(graph: ExecutionGraph): string | null {
  const itemKey = currentDrawerItemKey()
  const selected = panelState.execGraphSelectedNodeId
  const sameItem = panelState.execGraphSelectionItemKey === itemKey
  const selectedValid = Boolean(selected) && graph.nodes.some((node) => node.id === selected)
  const rich = graphLooksRich(graph)
  if (sameItem && selectedValid && (panelState.execGraphSelectionSettled || !rich)) {
    return selected
  }
  const next = selectInitialExecutionNodeId(graph)
  panelState.execGraphSelectedNodeId = next
  panelState.execGraphSelectionItemKey = itemKey
  panelState.execGraphSelectionSettled = rich
  return next
}

export function setDrawerExecutionSelection(nodeId: string): void {
  const clean = (nodeId ?? '').trim()
  if (!clean) return
  panelState.execGraphSelectedNodeId = clean
  panelState.execGraphSelectionItemKey = currentDrawerItemKey()
  panelState.execGraphSelectionSettled = true
}

export function setDrawerExecutionView(view: 'graph' | 'list'): void {
  panelState.execGraphView = view === 'list' ? 'list' : 'graph'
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
  const selectedNode = graph.nodes.find((node) => node.id === selectedId) ?? null
  const now = relativeNow()
  const chain = renderMacroChainHtml(graph, selectedId, str)
  const gantt = renderGanttHtml(graph, selectedId, str)
  const legend = graph.gantt.rows.length > 0 ? renderGraphLegend(str) : ''
  const inspector = selectedNode
    ? renderInspector({ node: selectedNode, item, ownerBot, str, now })
    : ''
  return `<div class="block exec-block" data-dom-key="exec-block:${number}" data-exec-view-active="graph">${headHtml}<div class="exec-dag" data-exec-graph="1" data-exec-graph-view="chain-gantt" data-exec-graph-selected="${esc(selectedId ?? '')}" data-exec-graph-count="${graph.nodes.length}">${chain}${gantt}${legend}${inspector}</div></div>`
}
