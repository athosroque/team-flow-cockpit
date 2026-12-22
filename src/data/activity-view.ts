import type {
  ActivityFeedCategory,
  ActivityFeedEvent,
  ActivityFeedEventKind,
  TelemetrySnapshot
} from '../types'
import type { StorageLike } from './bot-view'
import { itemCompositeKey } from './view-helpers'

export type ActivityFilter = 'all' | ActivityFeedCategory

export const ACTIVITY_FILTER_STORAGE_KEY = 'team-flow-cockpit:activity-filter:v1'
export const DEFAULT_ACTIVITY_FILTER: ActivityFilter = 'all'
export const MAX_ACTIVITY_FEED_RENDERED = 25

export const ACTIVITY_FILTERS: readonly { id: ActivityFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'handoffs', label: 'Handoffs' },
  { id: 'workers', label: 'Workers' },
  { id: 'items', label: 'Itens' }
]

const ACTIVITY_KIND_LABELS: Record<ActivityFeedEventKind, string> = {
  handoff: 'Handoff',
  question: 'Pergunta',
  worker_done: 'Concluído',
  escalation: 'Escalação',
  decision_gate: 'Decisão',
  merge_ready: 'Merge',
  worker_start: 'Worker',
  worker_finish: 'Worker',
  item_created: 'Item',
  item_status: 'Item',
  item_closed: 'Item fechado'
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis === 'undefined') return null
    const candidate = (globalThis as { localStorage?: StorageLike }).localStorage
    if (
      !candidate ||
      typeof candidate.getItem !== 'function' ||
      typeof candidate.setItem !== 'function'
    ) {
      return null
    }
    return candidate
  } catch {
    return null
  }
}

export function normalizeActivityFilter(value: unknown): ActivityFilter {
  return value === 'handoffs' || value === 'workers' || value === 'items' ? value : 'all'
}

export function loadSavedActivityFilter(storage?: StorageLike | null): ActivityFilter {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return DEFAULT_ACTIVITY_FILTER
  try {
    return normalizeActivityFilter(target.getItem(ACTIVITY_FILTER_STORAGE_KEY))
  } catch {
    return DEFAULT_ACTIVITY_FILTER
  }
}

export function saveActivityFilter(
  filter: ActivityFilter,
  storage?: StorageLike | null
): boolean {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return false
  try {
    target.setItem(ACTIVITY_FILTER_STORAGE_KEY, normalizeActivityFilter(filter))
    return true
  } catch {
    return false
  }
}

export function filterActivityFeed(
  feed: readonly ActivityFeedEvent[] | undefined,
  filter: ActivityFilter
): ActivityFeedEvent[] {
  const events = [...(feed ?? [])].slice(0, MAX_ACTIVITY_FEED_RENDERED)
  if (filter === 'all') return events
  return events.filter((event) => event.category === filter)
}

export function activityKindLabel(kind: ActivityFeedEventKind): string {
  return ACTIVITY_KIND_LABELS[kind] ?? String(kind)
}

export function activityEventTone(category: ActivityFeedCategory): 'handoff' | 'worker' | 'item' {
  if (category === 'handoffs') return 'handoff'
  if (category === 'workers') return 'worker'
  return 'item'
}

export function activityActorsText(
  event: Pick<ActivityFeedEvent, 'actorLabel' | 'targetLabel'>
): string {
  const actor = event.actorLabel ?? ''
  const target = event.targetLabel ?? ''
  const actorTrim = actor.trim()
  const targetTrim = target.trim()
  if (!targetTrim || targetTrim === actorTrim) return actor
  return actorTrim ? `${actor} → ${target}` : target
}

export function resolveActivityEventItemKey(
  event: Pick<ActivityFeedEvent, 'itemKey' | 'itemNumber' | 'itemOwnerBotId'>,
  snapshot: Pick<TelemetrySnapshot, 'items' | 'bots'> | null | undefined
): string | undefined {
  const items = snapshot?.items ?? []
  const bots = snapshot?.bots ?? []
  const explicitKey = (event.itemKey ?? '').trim()
  if (explicitKey) {
    if (items.length === 0) return explicitKey
    if (items.some((item) => itemCompositeKey(item, bots) === explicitKey)) return explicitKey
  }
  if (typeof event.itemNumber !== 'number' || !Number.isFinite(event.itemNumber)) return undefined
  const match = items.find(
    (item) =>
      item.number === event.itemNumber &&
      (!event.itemOwnerBotId || item.ownerBotId === event.itemOwnerBotId)
  )
  if (!match) return undefined
  return itemCompositeKey(match, bots)
}
