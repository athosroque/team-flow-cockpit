import type { BotNode, FlowEdge, TaskFlowItem, TelemetrySnapshot } from '../types'
import type { PanelLocale } from './i18n'
import { itemCompositeKey } from './view-helpers'

export interface HandoffCard {
  id: string
  fromBotId: string
  fromBot: string
  toBotId: string
  toBot: string
  kind: FlowEdge['kind']
  active: boolean
  label: string
  itemNumber?: number
  itemTitle?: string
  itemOpenKey?: string
}

const EDGE_KIND_PRIORITY: Record<FlowEdge['kind'], number> = {
  handoff: 0,
  'return-review': 1,
  'release-trigger': 2,
  'worker-delegation': 3
}

function botDisplayName(bots: readonly BotNode[], botId: string): string {
  const bot = bots.find((candidate) => candidate.id === botId)
  const name = (bot?.name ?? '').trim()
  return name || botId
}

function findItemForEdge(edge: FlowEdge, items: readonly TaskFlowItem[]): TaskFlowItem | undefined {
  if (edge.itemNumber == null) return undefined
  const candidates = items.filter((item) => item.number === edge.itemNumber)
  return (
    candidates.find((item) => item.ownerBotId === edge.toBotId) ??
    candidates.find((item) => item.ownerBotId === edge.fromBotId) ??
    candidates[0]
  )
}

function compareHandoffCards(a: HandoffCard, b: HandoffCard): number {
  if (a.active !== b.active) return a.active ? -1 : 1
  const kindA = EDGE_KIND_PRIORITY[a.kind] ?? Number.MAX_SAFE_INTEGER
  const kindB = EDGE_KIND_PRIORITY[b.kind] ?? Number.MAX_SAFE_INTEGER
  if (kindA !== kindB) return kindA - kindB
  if (a.itemNumber !== b.itemNumber) {
    if (a.itemNumber == null) return 1
    if (b.itemNumber == null) return -1
    return b.itemNumber - a.itemNumber
  }
  if (a.id < b.id) return -1
  if (a.id > b.id) return 1
  return 0
}

export function buildHandoffCards(
  snapshot: Pick<TelemetrySnapshot, 'edges' | 'bots' | 'items'>,
  visibleBotIds?: ReadonlySet<string> | readonly string[] | null
): HandoffCard[] {
  const visible = visibleBotIds == null ? null : new Set<string>(visibleBotIds)
  if (visible && visible.size === 0) return []
  const bots = snapshot.bots ?? []
  const items = snapshot.items ?? []
  const cards: HandoffCard[] = []
  for (const edge of snapshot.edges ?? []) {
    if (!edge) continue
    const fromBotId = edge.fromBotId ?? ''
    const toBotId = edge.toBotId ?? ''
    if (!fromBotId.trim() || !toBotId.trim()) continue
    if (visible && !visible.has(fromBotId) && !visible.has(toBotId)) continue
    const item = findItemForEdge(edge, items)
    cards.push({
      id: edge.id,
      fromBotId,
      fromBot: botDisplayName(bots, fromBotId),
      toBotId,
      toBot: botDisplayName(bots, toBotId),
      kind: edge.kind,
      active: edge.active === true,
      label: edge.label ?? '',
      ...(edge.itemNumber != null ? { itemNumber: edge.itemNumber } : {}),
      ...(item
        ? { itemTitle: item.title, itemOpenKey: itemCompositeKey(item, bots) }
        : {})
    })
  }
  return cards.sort(compareHandoffCards)
}

function escapeHandoffHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderHandoffPillHtml(card: HandoffCard): string {
  const route = `${escapeHandoffHtml(card.fromBot)} → ${escapeHandoffHtml(card.toBot)}`
  const numberSuffix = card.itemNumber != null ? ` · #${escapeHandoffHtml(card.itemNumber)}` : ''
  const itemDetail = card.itemTitle
    ? card.itemNumber != null
      ? `#${card.itemNumber} · ${card.itemTitle}`
      : card.itemTitle
    : card.itemNumber != null
      ? `#${card.itemNumber}`
      : ''
  const titleSource = [card.label, itemDetail]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' · ')
  const title = escapeHandoffHtml(titleSource || `${card.fromBot} → ${card.toBot}`)
  const activeClass = card.active ? ' is-active' : ''
  if (card.itemOpenKey) {
    return `<button type="button" class="handoff-pill${activeClass}" data-open-item="${escapeHandoffHtml(card.itemOpenKey)}" title="${title}">${route}${numberSuffix}</button>`
  }
  return `<span class="handoff-pill${activeClass}" title="${title}">${route}${numberSuffix}</span>`
}

export function renderHandoffsStripHtml(
  handoffs: readonly HandoffCard[],
  locale: PanelLocale = 'pt-BR'
): string {
  if (!handoffs || handoffs.length === 0) return ''
  const activeCount = handoffs.filter((card) => card.active).length
  const isEnglish = locale === 'en'
  const label =
    activeCount > 0
      ? isEnglish
        ? `Active handoffs (${activeCount})`
        : `Handoffs ativos (${activeCount})`
      : `Handoffs (${handoffs.length})`
  const pills = handoffs.map(renderHandoffPillHtml).join('')
  return `<div class="handoffs-strip"><span class="handoffs-strip-label">${escapeHandoffHtml(label)}</span>${pills}</div>`
}
