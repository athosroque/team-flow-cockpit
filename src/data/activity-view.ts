import type {
  ActivityFeedCategory,
  ActivityFeedEvent,
  ActivityFeedEventKind,
  ActivityFeedOutcome,
  BotNode,
  TelemetrySnapshot,
  WorkerExecution
} from '../types'
import { formatBrtClockParts } from './brt-time'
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
  reply: 'Resposta',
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

const ACTIVITY_OUTCOME_LABELS: Record<ActivityFeedOutcome, string> = {
  done: 'Concluído',
  canceled: 'Cancelado',
  error: 'Erro'
}

export type ActivityBadgeTone =
  | 'handoff'
  | 'done'
  | 'canceled'
  | 'error'
  | 'question'
  | 'reply'
  | 'worker'
  | 'item'
  | 'neutral'

const ACTIVITY_OUTCOME_TONES: Record<ActivityFeedOutcome, ActivityBadgeTone> = {
  done: 'done',
  canceled: 'canceled',
  error: 'error'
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

function windowedActivityFeed(
  feed: readonly ActivityFeedEvent[] | undefined
): ActivityFeedEvent[] {
  return [...(feed ?? [])].slice(0, MAX_ACTIVITY_FEED_RENDERED)
}

export function filterActivityFeed(
  feed: readonly ActivityFeedEvent[] | undefined,
  filter: ActivityFilter
): ActivityFeedEvent[] {
  const events = windowedActivityFeed(feed)
  if (filter === 'all') return events
  return events.filter((event) => event.category === filter)
}

export interface ActivityFilterCounts {
  all: number
  handoffs: number
  workers: number
  items: number
}

export function countActivityFilters(
  feed: readonly ActivityFeedEvent[] | undefined
): ActivityFilterCounts {
  const events = windowedActivityFeed(feed)
  const counts: ActivityFilterCounts = { all: events.length, handoffs: 0, workers: 0, items: 0 }
  for (const event of events) {
    if (event.category === 'handoffs') counts.handoffs += 1
    else if (event.category === 'workers') counts.workers += 1
    else if (event.category === 'items') counts.items += 1
  }
  return counts
}

export function activityKindLabel(kind: ActivityFeedEventKind): string {
  return ACTIVITY_KIND_LABELS[kind] ?? String(kind)
}

export function activityOutcomeLabel(outcome: ActivityFeedOutcome | undefined): string | undefined {
  return outcome ? ACTIVITY_OUTCOME_LABELS[outcome] : undefined
}

export function activityBadgeLabel(
  event: Pick<ActivityFeedEvent, 'kind' | 'outcome'>
): string {
  return activityOutcomeLabel(event.outcome) ?? activityKindLabel(event.kind)
}

export function activityBadgeTone(
  event: Pick<ActivityFeedEvent, 'category' | 'kind' | 'outcome'>
): ActivityBadgeTone {
  if (event.outcome) return ACTIVITY_OUTCOME_TONES[event.outcome]
  if (event.kind === 'worker_done') return 'done'
  if (event.kind === 'handoff') return 'handoff'
  if (event.kind === 'question') return 'question'
  if (event.kind === 'reply') return 'reply'
  if (event.kind === 'worker_start' || event.kind === 'worker_finish') return 'worker'
  if (
    event.kind === 'item_created' ||
    event.kind === 'item_status' ||
    event.kind === 'item_closed'
  ) {
    return 'item'
  }
  if (event.category === 'workers') return 'worker'
  if (event.category === 'handoffs') return 'handoff'
  if (event.category === 'items') return 'item'
  return 'neutral'
}

export function activityEventTone(category: ActivityFeedCategory): 'handoff' | 'worker' | 'item' {
  if (category === 'handoffs') return 'handoff'
  if (category === 'workers') return 'worker'
  return 'item'
}

export interface ActivityActorParts {
  actor: string
  target: string
  hasTarget: boolean
  targetTruncatable: boolean
}

export type ActivityActorEvent = Pick<ActivityFeedEvent, 'actorLabel' | 'targetLabel'> & {
  kind?: ActivityFeedEventKind
}

export function activityActorParts(event: ActivityActorEvent): ActivityActorParts {
  const actor = event.actorLabel ?? ''
  const target = event.targetLabel ?? ''
  const actorTrim = actor.trim()
  const targetTrim = target.trim()
  if (!actorTrim && !targetTrim) {
    return { actor: '', target: '', hasTarget: false, targetTruncatable: false }
  }
  if (!actorTrim) {
    return { actor: target, target: '', hasTarget: false, targetTruncatable: false }
  }
  const hasTarget = Boolean(targetTrim) && targetTrim !== actorTrim
  const targetTruncatable =
    hasTarget && (event.kind === 'worker_start' || event.kind === 'worker_finish')
  return { actor, target: hasTarget ? target : '', hasTarget, targetTruncatable }
}

export function activityActorsText(event: ActivityActorEvent): string {
  const parts = activityActorParts(event)
  return parts.hasTarget ? `${parts.actor} → ${parts.target}` : parts.actor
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

const DATE_BRT_PATTERN = /^(\d{2})\/(\d{2})\/(\d{4})$/

function cleanText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function previousDateBrt(dateBrt: string): string | undefined {
  const match = DATE_BRT_PATTERN.exec(dateBrt.trim())
  if (!match) return undefined
  const day = Number(match[1])
  const month = Number(match[2])
  const year = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day - 1))
  if (!Number.isFinite(date.getTime())) return undefined
  return `${pad2(date.getUTCDate())}/${pad2(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`
}

export function activityDateDividerLabel(dateBrt: string, nowMs: number = Date.now()): string {
  const raw = (dateBrt ?? '').trim()
  const match = DATE_BRT_PATTERN.exec(raw)
  if (!match) return raw
  const today = Number.isFinite(nowMs) ? formatBrtClockParts(nowMs).dateBrt : ''
  if (!DATE_BRT_PATTERN.test(today)) return raw
  const dayMonth = `${match[1]}/${match[2]}`
  if (raw === today) return `Hoje · ${dayMonth}`
  if (raw === previousDateBrt(today)) return `Ontem · ${dayMonth}`
  if (match[3] === today.slice(6)) return dayMonth
  return raw
}

export function formatActivityFullDateTimeBrt(
  event: Pick<ActivityFeedEvent, 'dateBrt' | 'timeBrt'>
): string {
  const date = (event.dateBrt ?? '').trim().replace(/\s*BRT$/i, '').trim()
  const time = (event.timeBrt ?? '').trim().replace(/\s*BRT$/i, '').trim()
  const parts = [date, time].filter(Boolean)
  return parts.length > 0 ? `${parts.join(' ')} BRT` : ''
}

export type ActivityEventOpenTarget =
  | {
      kind: 'workspace'
      workspaceId: string
      identityKey?: string
      branch?: string
      hostId?: string
      agentSessionId?: string
      label: string
    }
  | {
      kind: 'bot'
      botId: string
      botName?: string
      folder?: string
      chatId?: string
      hostId?: string
      label: string
    }

type ActivityOpenEventFields = Partial<
  Pick<
    ActivityFeedEvent,
    | 'workspaceId'
    | 'worktreeBranch'
    | 'worktreeIdentityKey'
    | 'hostId'
    | 'workerLabel'
    | 'dispatchId'
    | 'botId'
    | 'chatId'
    | 'sessionId'
    | 'itemOwnerBotId'
    | 'itemNumber'
    | 'itemKey'
  >
>

function findSnapshotWorker(
  snapshot: Pick<TelemetrySnapshot, 'bots'> | null | undefined,
  dispatchId: string
): { bot: BotNode; worker: WorkerExecution } | undefined {
  const target = dispatchId.trim().toLowerCase()
  if (!target) return undefined
  for (const bot of snapshot?.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      if ((worker.dispatchId ?? '').trim().toLowerCase() === target) return { bot, worker }
    }
  }
  return undefined
}

function findSessionBotRef(
  snapshot: Pick<TelemetrySnapshot, 'sessionBots'> | null | undefined,
  sessionId: string
): { botId: string; botName?: string } | undefined {
  const entries = Object.entries(snapshot?.sessionBots ?? {})
  const target = sessionId.trim().toLowerCase()
  const direct = entries.find(([key]) => key.trim().toLowerCase() === target)?.[1]
  const botId = cleanText(direct?.botId)
  if (!botId) return undefined
  return { botId, botName: cleanText(direct?.botName) }
}

export function resolveActivityEventOpenTarget(
  event: ActivityOpenEventFields,
  snapshot:
    | (Pick<TelemetrySnapshot, 'bots' | 'sessionBots'> & Partial<Pick<TelemetrySnapshot, 'items'>>)
    | null
    | undefined
): ActivityEventOpenTarget | null {
  const workerEntry = event.dispatchId ? findSnapshotWorker(snapshot, event.dispatchId) : undefined
  const worker = workerEntry?.worker
  const workspaceId = cleanText(event.workspaceId) ?? cleanText(worker?.workspaceId)
  if (workspaceId) {
    const identityKey =
      cleanText(event.worktreeIdentityKey) ?? cleanText(worker?.worktreeIdentityKey)
    const branch = cleanText(event.worktreeBranch) ?? cleanText(worker?.worktreeBranch)
    const workspaceHostId = cleanText(event.hostId) ?? cleanText(worker?.hostId)
    const agentSessionId =
      cleanText(worker?.agentSessionId) ?? cleanText(event.sessionId)
    return {
      kind: 'workspace',
      workspaceId,
      ...(identityKey ? { identityKey } : {}),
      ...(branch ? { branch } : {}),
      ...(workspaceHostId ? { hostId: workspaceHostId } : {}),
      ...(agentSessionId ? { agentSessionId } : {}),
      label:
        cleanText(event.workerLabel) ??
        cleanText(worker?.title) ??
        cleanText(worker?.workspaceLabel) ??
        workspaceId
    }
  }

  const sessionId = cleanText(event.sessionId)
  const chatId = cleanText(event.chatId)
  const sessionRef =
    (sessionId ? findSessionBotRef(snapshot, sessionId) : undefined) ??
    (chatId ? findSessionBotRef(snapshot, chatId) : undefined)
  let itemOwnerBotId = cleanText(event.itemOwnerBotId)
  let itemChatId: string | undefined
  if (
    !itemOwnerBotId &&
    typeof event.itemNumber === 'number' &&
    Number.isFinite(event.itemNumber)
  ) {
    const item = (snapshot?.items ?? []).find(
      (candidate) =>
        candidate.number === event.itemNumber &&
        (!event.itemKey || itemCompositeKey(candidate, snapshot?.bots ?? []) === event.itemKey)
    )
    if (item) {
      itemOwnerBotId = item.ownerBotId
      itemChatId = cleanText(item.chatId)
    }
  }
  if (!itemOwnerBotId && chatId) {
    const chatKey = chatId.toLowerCase()
    const itemByChat = (snapshot?.items ?? []).find(
      (candidate) => cleanText(candidate.chatId)?.toLowerCase() === chatKey
    )
    if (itemByChat) {
      itemOwnerBotId = itemByChat.ownerBotId
      itemChatId = cleanText(itemByChat.chatId)
    }
  }
  const botId =
    cleanText(event.botId) ??
    sessionRef?.botId ??
    cleanText(worker?.parentBotId) ??
    cleanText(workerEntry?.bot.id) ??
    itemOwnerBotId
  if (!botId) return null
  const bot = (snapshot?.bots ?? []).find((candidate) => candidate.id === botId)
  const botName =
    cleanText(bot?.name) ??
    (sessionRef?.botId === botId ? cleanText(sessionRef?.botName) : undefined)
  const resolvedChatId = chatId ?? itemChatId ?? cleanText(worker?.chatId)
  const hostId = cleanText(event.hostId) ?? cleanText(bot?.hostId) ?? cleanText(worker?.hostId)
  return {
    kind: 'bot',
    botId,
    ...(botName ? { botName } : {}),
    ...(cleanText(bot?.folder) ? { folder: cleanText(bot?.folder) } : {}),
    ...(resolvedChatId ? { chatId: resolvedChatId } : {}),
    ...(hostId ? { hostId } : {}),
    label: cleanText(event.workerLabel) ?? botName ?? botId
  }
}
