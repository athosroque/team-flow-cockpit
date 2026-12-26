import type { AvatarSource, BotNode, FlowEdge, TaskFlowItem, TelemetrySnapshot } from '../types'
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
  fromAvatar?: AvatarSource
  fromAccent?: string
  toAvatar?: AvatarSource
  toAccent?: string
  fromFolder?: string
  toFolder?: string
  fromHostId?: string
  toHostId?: string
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
    const fromNode = bots.find((bot) => bot.id === fromBotId)
    const toNode = bots.find((bot) => bot.id === toBotId)
    cards.push({
      id: edge.id,
      fromBotId,
      fromBot: botDisplayName(bots, fromBotId),
      toBotId,
      toBot: botDisplayName(bots, toBotId),
      kind: edge.kind,
      active: edge.active === true,
      label: edge.label ?? '',
      ...(fromNode?.avatar ? { fromAvatar: fromNode.avatar } : {}),
      ...(fromNode?.accentHex ? { fromAccent: fromNode.accentHex } : {}),
      ...(toNode?.avatar ? { toAvatar: toNode.avatar } : {}),
      ...(toNode?.accentHex ? { toAccent: toNode.accentHex } : {}),
      ...(fromNode?.folder ? { fromFolder: fromNode.folder } : {}),
      ...(toNode?.folder ? { toFolder: toNode.folder } : {}),
      ...(fromNode?.hostId ? { fromHostId: fromNode.hostId } : {}),
      ...(toNode?.hostId ? { toHostId: toNode.hostId } : {}),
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

function initials(name: string): string {
  const parts = name
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 2)
  return parts.map((part) => part.charAt(0).toUpperCase()).join('') || '?'
}

function assetUrl(src: string | null | undefined): string {
  if (!src) return ''
  if (/^(data:|https?:)/.test(src)) return src
  return `../${src.replace(/^\.\//, '')}`
}

function handoffAvatarHtml(
  avatar: AvatarSource | undefined,
  accent: string | undefined,
  name: string,
  extraClass: string
): string {
  const bg = accent || '#475569'
  const fallback = escapeHandoffHtml(initials(name))
  const cls = `avatar xs ${extraClass}`.trim()
  if (avatar?.src) {
    return `<span class="${cls}" style="background:${escapeHandoffHtml(bg)}" data-fallback="${fallback}"><img src="${escapeHandoffHtml(assetUrl(avatar.src))}" alt="" loading="lazy" draggable="false" /></span>`
  }
  return `<span class="${cls}" style="background:${escapeHandoffHtml(bg)}">${fallback}</span>`
}

/** Pílula compacta da coluna VÍNCULO: `<sigla remetente> → <sigla destino> <nome destino>`. */
export function renderHandoffLinkPillHtml(card: HandoffCard): string {
  const titleParts = [
    `${card.fromBot} → ${card.toBot}`,
    card.itemNumber != null ? `#${card.itemNumber}` : '',
    card.itemTitle ?? '',
    card.label
  ]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
  const title = escapeHandoffHtml(titleParts.join(' · '))
  const fromAvatar = handoffAvatarHtml(card.fromAvatar, card.fromAccent, card.fromBot, 'handoff-mini-avatar')
  const toAvatar = handoffAvatarHtml(card.toAvatar, card.toAccent, card.toBot, 'handoff-mini-avatar')
  return `<span class="handoff-link-pill" data-handoff-from="${escapeHandoffHtml(card.fromBotId)}" data-handoff-to="${escapeHandoffHtml(card.toBotId)}" title="${title}">${fromAvatar}<span class="handoff-arrow" aria-hidden="true">→</span>${toAvatar}<span class="handoff-link-name">${escapeHandoffHtml(card.toBot)}</span></span>`
}

export function findActiveHandoffForItem(
  handoffs: readonly HandoffCard[],
  item: Pick<TaskFlowItem, 'number' | 'ownerBotId'>,
  itemKey?: string
): HandoffCard | undefined {
  const active = (handoffs ?? []).filter((card) => card.active)
  if (itemKey) {
    const byKey = active.find((card) => card.itemOpenKey === itemKey)
    if (byKey) return byKey
  }
  return active.find(
    (card) =>
      card.itemNumber === item.number &&
      (card.fromBotId === item.ownerBotId || card.toBotId === item.ownerBotId)
  )
}

export function handoffRelatedBotIds(card: Pick<HandoffCard, 'fromBotId' | 'toBotId'>): string[] {
  const ids: string[] = []
  if (card.fromBotId) ids.push(card.fromBotId)
  if (card.toBotId && card.toBotId !== card.fromBotId) ids.push(card.toBotId)
  return ids
}
