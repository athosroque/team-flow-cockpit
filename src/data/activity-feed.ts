// Feed Temporal read-only: projeta mensagens, workers e itens dos bancos locais
// (`orchestration.db`, `bot-items.sqlite`, `agent-session-domain.db`) para os últimos
// 25 eventos com timestamp real em BRT. Nunca usa "agora" como fallback de timestamp,
// nunca infere bot por pasta/horário e degrada para lista vazia se o DB faltar.
import { existsSync } from 'node:fs'
import type {
  ActivityFeedCategory,
  ActivityFeedEvent,
  ActivityFeedEventKind
} from '../types'
import { formatBrtClockParts } from './brt-time'
import {
  MIN_VALID_TIMESTAMP_MS,
  parseUtcTimestampMs,
  resolveLocalUsagePaths,
  type LocalRuntimeReadOptions,
  type LocalUsageDbPaths
} from './local-runtime'

export const MAX_ACTIVITY_FEED_EVENTS = 25
export const MAX_ACTIVITY_FEED_SUMMARY = 110

const EXCLUDED_MESSAGE_TYPES = new Set(['status', 'dispatch', 'heartbeat'])
const INCLUDED_MESSAGE_TYPES = new Set<ActivityFeedEventKind>([
  'handoff',
  'question',
  'worker_done',
  'escalation',
  'decision_gate',
  'merge_ready'
])
const CLOSING_ITEM_STATUSES = new Set(['done', 'canceled', 'cancelled'])

interface SqliteStatement {
  all(...params: unknown[]): unknown[]
}

interface SqliteDatabase {
  prepare(sql: string): SqliteStatement
  close(): void
}

interface SqliteModule {
  DatabaseSync: new (
    file: string,
    options?: { readOnly?: boolean; timeout?: number }
  ) => SqliteDatabase
}

export interface ActivityFeedKnownBot {
  id?: string
  name?: string
  chatId?: string
  sessionIds?: readonly string[]
}

export interface ActivityFeedSessionBotRef {
  botId?: string
  botName?: string
}

export interface ActivityFeedMessageRow {
  id?: unknown
  from_handle?: unknown
  to_handle?: unknown
  type?: unknown
  subject?: unknown
  created_at?: unknown
}

export interface ActivityFeedContextRow {
  id?: unknown
  task_id?: unknown
  assignee_handle?: unknown
  assignee_orca_session_id?: unknown
  creator_orca_session_id?: unknown
  dispatched_at?: unknown
  completed_at?: unknown
  status?: unknown
  origin_ref?: unknown
  for_message_id?: unknown
}

export interface ActivityFeedWorkerStateRow {
  dispatch_id?: unknown
  state?: unknown
  agent_terminal_handle?: unknown
}

export interface ActivityFeedTaskRow {
  id?: unknown
  task_title?: unknown
  display_name?: unknown
}

export interface ActivityFeedItemRow {
  uid?: unknown
  number?: unknown
  owner_bot_id?: unknown
  chat_id?: unknown
  title?: unknown
  status?: unknown
  created_at?: unknown
  closed_at?: unknown
  updated_at?: unknown
}

export interface ActivityFeedItemEventRow {
  id?: unknown
  item_uid?: unknown
  kind?: unknown
  actor?: unknown
  data?: unknown
  created_at?: unknown
}

export interface ActivityFeedItemLinkRow {
  item_uid?: unknown
  kind?: unknown
  ref?: unknown
}

export interface ActivityFeedDomainRecordRow {
  session_id?: unknown
  record_json?: unknown
}

export interface ActivityFeedRawData {
  messages?: readonly ActivityFeedMessageRow[]
  contexts?: readonly ActivityFeedContextRow[]
  workerStates?: readonly ActivityFeedWorkerStateRow[]
  tasks?: readonly ActivityFeedTaskRow[]
  items?: readonly ActivityFeedItemRow[]
  itemEvents?: readonly ActivityFeedItemEventRow[]
  itemLinks?: readonly ActivityFeedItemLinkRow[]
  domainRecords?: readonly ActivityFeedDomainRecordRow[]
  knownBots?: readonly ActivityFeedKnownBot[]
  sessionBots?: Record<string, ActivityFeedSessionBotRef>
  resolveHandle?: (handle: string) => string | undefined
}

export interface ActivityFeedReadOptions extends LocalRuntimeReadOptions {
  paths?: Partial<LocalUsageDbPaths>
  knownBots?: readonly ActivityFeedKnownBot[]
  sessionBots?: Record<string, ActivityFeedSessionBotRef>
  resolveHandle?: (handle: string) => string | undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') {
    const asNumber = Number(value)
    return Number.isFinite(asNumber) ? asNumber : undefined
  }
  return undefined
}

function validMs(value: unknown): number | undefined {
  const ms = finiteNumber(value)
  return ms !== undefined && ms >= MIN_VALID_TIMESTAMP_MS ? ms : undefined
}

function parseJsonRecord(value: unknown): Record<string, unknown> | undefined {
  if (isRecord(value)) return value
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

/** Colapsa quebras de linha/espaços e trunca em 1 linha limpa. */
export function truncateFeedText(value: unknown, maxChars = MAX_ACTIVITY_FEED_SUMMARY): string {
  const clean = (typeof value === 'string' ? value : '').replace(/\s+/g, ' ').trim()
  if (maxChars <= 0) return ''
  if (clean.length <= maxChars) return clean
  if (maxChars === 1) return '…'
  return `${clean.slice(0, maxChars - 1)}…`
}

export function shortHandleId(handle: string): string {
  const raw = handle.trim()
  if (!raw) return '???'
  const stripped = raw.replace(/^(?:orca_session_id:|structworker_|structworker:|bot:|run:|message:|worker:|dispatch:)+/i, '')
  const base = stripped || raw
  return base.slice(0, 8)
}

export function unknownHandleLabel(handle: string): string {
  return `desconhecido (${shortHandleId(handle)})`
}

interface HandleResolver {
  resolve: (handle: string) => string
  resolveBotIdentity: (botId?: string, chatId?: string) => string
}

function buildHandleResolver(data: ActivityFeedRawData): HandleResolver {
  const sessionLabels = new Map<string, string>()
  const botIdLabels = new Map<string, string>()

  const addSessionLabel = (sessionId: string | undefined, label: string | undefined): void => {
    const key = sessionId?.trim().toLowerCase()
    const cleanLabel = label?.trim()
    if (!key || !cleanLabel) return
    if (!sessionLabels.has(key)) sessionLabels.set(key, cleanLabel)
  }
  const addBotIdLabel = (botId: string | undefined, label: string | undefined): void => {
    const key = botId?.trim().toLowerCase()
    const cleanLabel = label?.trim()
    if (!key || !cleanLabel) return
    if (!botIdLabels.has(key)) botIdLabels.set(key, cleanLabel)
  }

  for (const [sessionId, ref] of Object.entries(data.sessionBots ?? {})) {
    addSessionLabel(sessionId, nonEmptyString(ref?.botName) ?? nonEmptyString(ref?.botId))
  }
  for (const bot of data.knownBots ?? []) {
    const label = nonEmptyString(bot.name) ?? nonEmptyString(bot.id)
    if (!label) continue
    addBotIdLabel(nonEmptyString(bot.id), label)
    addSessionLabel(nonEmptyString(bot.chatId), label)
    for (const sessionId of bot.sessionIds ?? []) addSessionLabel(sessionId, label)
  }

  const nativeToSession = new Map<string, string>()
  for (const row of data.domainRecords ?? []) {
    const sessionId = nonEmptyString(row.session_id)?.toLowerCase()
    if (!sessionId) continue
    const record = parseJsonRecord(row.record_json)
    const chain = record?.providerHandleChain
    if (!Array.isArray(chain)) continue
    for (const entry of chain) {
      if (!isRecord(entry) || !isRecord(entry.handle)) continue
      const handle = entry.handle
      const nativeId =
        nonEmptyString(handle.nativeId) ??
        nonEmptyString(handle.sessionId) ??
        nonEmptyString(handle.threadId)
      if (!nativeId) continue
      const key = nativeId.toLowerCase()
      if (!nativeToSession.has(key)) nativeToSession.set(key, sessionId)
    }
  }

  const handleToSession = new Map<string, string>()
  const dispatchSessions = new Map<string, string>()
  for (const context of data.contexts ?? []) {
    const dispatchId = nonEmptyString(context.id)
    const sessionId = nonEmptyString(context.assignee_orca_session_id)
    if (dispatchId && sessionId) dispatchSessions.set(dispatchId, sessionId)
    const assigneeHandle = nonEmptyString(context.assignee_handle)
    if (assigneeHandle && sessionId) {
      handleToSession.set(assigneeHandle.toLowerCase(), sessionId)
    }
  }
  for (const worker of data.workerStates ?? []) {
    const dispatchId = nonEmptyString(worker.dispatch_id)
    const sessionId = dispatchId ? dispatchSessions.get(dispatchId) : undefined
    const terminalHandle = nonEmptyString(worker.agent_terminal_handle)
    if (terminalHandle && sessionId) {
      handleToSession.set(terminalHandle.toLowerCase(), sessionId)
    }
  }

  const labelForSession = (sessionId: string | undefined): string | undefined => {
    const key = sessionId?.trim().toLowerCase()
    if (!key) return undefined
    return sessionLabels.get(key) ?? botIdLabels.get(key)
  }

  const resolveBotIdentity = (botIdRaw?: string, chatIdRaw?: string): string => {
    const chatId = nonEmptyString(chatIdRaw)
    const botId = nonEmptyString(botIdRaw)
    const label =
      labelForSession(chatId) ??
      (botId ? botIdLabels.get(botId.toLowerCase()) : undefined) ??
      labelForSession(botId)
    if (label) return label
    return unknownHandleLabel(botId ?? chatId ?? '')
  }

  const resolve = (handleRaw: string): string => {
    const handle = (handleRaw ?? '').trim()
    if (!handle) return unknownHandleLabel('')
    const explicit = data.resolveHandle?.(handle)
    const explicitClean = nonEmptyString(explicit)
    if (explicitClean) return explicitClean
    const lowered = handle.toLowerCase()
    const direct =
      sessionLabels.get(lowered) ??
      botIdLabels.get(lowered) ??
      labelForSession(lowered)
    if (direct) return direct
    if (lowered.startsWith('orca_session_id:')) {
      const sessionLabel = labelForSession(handle.slice('orca_session_id:'.length))
      if (sessionLabel) return sessionLabel
    }
    if (lowered.startsWith('bot:')) {
      const botLabel = botIdLabels.get(lowered.slice('bot:'.length))
      if (botLabel) return botLabel
    }
    const viaHandle = handleToSession.get(lowered)
    if (viaHandle) {
      const label = labelForSession(viaHandle)
      if (label) return label
    }
    const nativeSession = nativeToSession.get(lowered)
    if (nativeSession) {
      const label = labelForSession(nativeSession)
      if (label) return label
    }
    return unknownHandleLabel(handle)
  }

  return { resolve, resolveBotIdentity }
}

interface ParsedItemInfo {
  uid: string
  number: number
  ownerBotId: string
  title: string
  chatId?: string
  createdAtMs?: number
  closedAtMs?: number
}

function parseItemRows(rows: readonly ActivityFeedItemRow[]): Map<string, ParsedItemInfo> {
  const items = new Map<string, ParsedItemInfo>()
  for (const row of rows) {
    const uid = nonEmptyString(row.uid)
    const number = finiteNumber(row.number)
    const ownerBotId = nonEmptyString(row.owner_bot_id)
    if (!uid || number === undefined || !ownerBotId) continue
    items.set(uid, {
      uid,
      number,
      ownerBotId,
      title: nonEmptyString(row.title) ?? `Item #${number}`,
      ...(nonEmptyString(row.chat_id) ? { chatId: nonEmptyString(row.chat_id) } : {}),
      ...(validMs(row.created_at) !== undefined ? { createdAtMs: validMs(row.created_at) } : {}),
      ...(validMs(row.closed_at) !== undefined ? { closedAtMs: validMs(row.closed_at) } : {})
    })
  }
  return items
}

function itemLinkFields(
  items: Map<string, ParsedItemInfo>,
  itemUid: string | undefined
): Pick<ActivityFeedEvent, 'itemUid' | 'itemNumber' | 'itemOwnerBotId'> {
  if (!itemUid) return {}
  const item = items.get(itemUid)
  if (!item) return {}
  return { itemUid: item.uid, itemNumber: item.number, itemOwnerBotId: item.ownerBotId }
}

function buildItemLinks(
  items: Map<string, ParsedItemInfo>,
  contexts: readonly ActivityFeedContextRow[],
  itemLinks: readonly ActivityFeedItemLinkRow[],
  itemEvents: readonly ActivityFeedItemEventRow[]
): { dispatchToItem: Map<string, string>; messageToItem: Map<string, string> } {
  const dispatchToItem = new Map<string, string>()
  const messageToItem = new Map<string, string>()

  const linkDispatch = (dispatchId: string | undefined, itemUid: string | undefined): void => {
    const cleanDispatch = nonEmptyString(dispatchId)
    if (!cleanDispatch || !itemUid || !items.has(itemUid)) return
    if (!dispatchToItem.has(cleanDispatch)) dispatchToItem.set(cleanDispatch, itemUid)
  }
  const linkMessage = (messageId: string | undefined, itemUid: string | undefined): void => {
    const cleanMessage = nonEmptyString(messageId)
    if (!cleanMessage || !itemUid || !items.has(itemUid)) return
    if (!messageToItem.has(cleanMessage)) messageToItem.set(cleanMessage, itemUid)
  }
  const collectRefs = (value: unknown, out: string[]): void => {
    if (typeof value === 'string') {
      out.push(value)
      return
    }
    if (Array.isArray(value)) {
      for (const entry of value) collectRefs(entry, out)
    }
  }

  for (const context of contexts) {
    const dispatchId = nonEmptyString(context.id)
    const originRef = nonEmptyString(context.origin_ref)
    const itemUid = originRef?.startsWith('bot-item:')
      ? originRef.slice('bot-item:'.length).trim()
      : undefined
    linkDispatch(dispatchId, itemUid)
  }
  for (const link of itemLinks) {
    const itemUid = nonEmptyString(link.item_uid)
    const ref = nonEmptyString(link.ref)
    if (!itemUid || !ref) continue
    const kind = (nonEmptyString(link.kind) ?? '').toLowerCase()
    if (kind === 'dispatch') {
      linkDispatch(ref.replace(/^dispatch:/i, ''), itemUid)
    }
    for (const match of ref.matchAll(/msg_[A-Za-z0-9]+/g)) {
      linkMessage(match[0], itemUid)
    }
  }
  for (const event of itemEvents) {
    const itemUid = nonEmptyString(event.item_uid)
    if (!itemUid) continue
    const kind = (nonEmptyString(event.kind) ?? '').toLowerCase()
    if (kind === 'linked') {
      const data = parseJsonRecord(event.data)
      const refs: string[] = []
      collectRefs(data?.links, refs)
      for (const ref of refs) {
        if (ref.startsWith('dispatch:')) {
          linkDispatch(ref.slice('dispatch:'.length), itemUid)
        }
        for (const match of ref.matchAll(/msg_[A-Za-z0-9]+/g)) {
          linkMessage(match[0], itemUid)
        }
      }
    }
  }
  for (const context of contexts) {
    const dispatchId = nonEmptyString(context.id)
    const forMessageId = nonEmptyString(context.for_message_id)
    if (!dispatchId || !forMessageId) continue
    linkMessage(forMessageId, dispatchToItem.get(dispatchId))
  }
  return { dispatchToItem, messageToItem }
}

interface FeedDraft {
  event: ActivityFeedEvent
}

function baseEvent(
  id: string,
  category: ActivityFeedCategory,
  kind: ActivityFeedEventKind,
  timestampMs: number,
  actorLabel: string,
  targetLabel: string,
  summary: string
): ActivityFeedEvent {
  const brt = formatBrtClockParts(timestampMs)
  return {
    id,
    category,
    kind,
    timestampMs,
    timeBrt: brt.timeBrt,
    dateBrt: brt.dateBrt,
    actorLabel,
    targetLabel,
    summary: truncateFeedText(summary, MAX_ACTIVITY_FEED_SUMMARY)
  }
}

function eventsFromMessages(
  rows: readonly ActivityFeedMessageRow[],
  items: Map<string, ParsedItemInfo>,
  resolver: HandleResolver,
  messageToItem: Map<string, string>
): ActivityFeedEvent[] {
  const events: ActivityFeedEvent[] = []
  for (const row of rows) {
    const id = nonEmptyString(row.id)
    if (!id) continue
    const typeRaw = nonEmptyString(row.type)?.toLowerCase()
    if (!typeRaw || EXCLUDED_MESSAGE_TYPES.has(typeRaw)) continue
    if (!INCLUDED_MESSAGE_TYPES.has(typeRaw as ActivityFeedEventKind)) continue
    const timestampMs = parseUtcTimestampMs(row.created_at)
    if (timestampMs === undefined) continue
    const actorLabel = resolver.resolve(nonEmptyString(row.from_handle) ?? '')
    const targetLabel = resolver.resolve(nonEmptyString(row.to_handle) ?? '')
    const subject = truncateFeedText(row.subject, MAX_ACTIVITY_FEED_SUMMARY)
    const summary = subject || typeRaw
    const event: ActivityFeedEvent = {
      ...baseEvent(`msg:${id}`, 'handoffs', typeRaw as ActivityFeedEventKind, timestampMs, actorLabel, targetLabel, summary),
      ...itemLinkFields(items, messageToItem.get(id))
    }
    events.push(event)
  }
  return events
}

function sessionLabel(
  sessionId: string | undefined,
  handle: string | undefined,
  resolver: HandleResolver
): string {
  const cleanSession = nonEmptyString(sessionId)
  if (cleanSession) return resolver.resolve(`orca_session_id:${cleanSession}`)
  const cleanHandle = nonEmptyString(handle)
  if (cleanHandle) return resolver.resolve(cleanHandle)
  return resolver.resolve('')
}

function eventsFromContexts(
  contexts: readonly ActivityFeedContextRow[],
  workerStates: readonly ActivityFeedWorkerStateRow[],
  tasks: readonly ActivityFeedTaskRow[],
  items: Map<string, ParsedItemInfo>,
  resolver: HandleResolver,
  dispatchToItem: Map<string, string>
): ActivityFeedEvent[] {
  const stateByDispatch = new Map<string, string>()
  for (const row of workerStates) {
    const dispatchId = nonEmptyString(row.dispatch_id)
    const state = nonEmptyString(row.state)?.toLowerCase()
    if (dispatchId && state) stateByDispatch.set(dispatchId, state)
  }
  const titleByTask = new Map<string, string>()
  for (const row of tasks) {
    const taskId = nonEmptyString(row.id)
    const title = nonEmptyString(row.task_title) ?? nonEmptyString(row.display_name)
    if (taskId && title) titleByTask.set(taskId, title)
  }

  const events: ActivityFeedEvent[] = []
  for (const row of contexts) {
    const dispatchId = nonEmptyString(row.id)
    if (!dispatchId) continue
    const taskTitle = titleByTask.get(nonEmptyString(row.task_id) ?? '')
    const creatorLabel = sessionLabel(
      nonEmptyString(row.creator_orca_session_id),
      undefined,
      resolver
    )
    const assigneeLabel = sessionLabel(
      nonEmptyString(row.assignee_orca_session_id),
      nonEmptyString(row.assignee_handle),
      resolver
    )
    const link = itemLinkFields(items, dispatchToItem.get(dispatchId))
    const titleSuffix = taskTitle ? ` · ${taskTitle}` : ''

    const dispatchedAtMs = parseUtcTimestampMs(row.dispatched_at)
    if (dispatchedAtMs !== undefined) {
      events.push({
        ...baseEvent(
          `worker:start:${dispatchId}`,
          'workers',
          'worker_start',
          dispatchedAtMs,
          creatorLabel,
          assigneeLabel,
          `Worker iniciado · ${dispatchId}${titleSuffix}`
        ),
        dispatchId,
        ...link
      })
    }

    const completedAtMs = parseUtcTimestampMs(row.completed_at)
    const state = stateByDispatch.get(dispatchId)
    if (completedAtMs !== undefined && state !== 'stop_unknown') {
      const stateSuffix = state ? ` (${state})` : ''
      events.push({
        ...baseEvent(
          `worker:finish:${dispatchId}`,
          'workers',
          'worker_finish',
          completedAtMs,
          creatorLabel,
          assigneeLabel,
          `Worker finalizado${stateSuffix} · ${dispatchId}${titleSuffix}`
        ),
        dispatchId,
        ...link
      })
    }
  }
  return events
}

function actorLabelFromEventData(
  rawActor: unknown,
  resolver: HandleResolver
): string | undefined {
  if (typeof rawActor === 'string' && !rawActor.trim().startsWith('{')) {
    const clean = rawActor.trim()
    return clean ? resolver.resolve(clean) : undefined
  }
  const actor = parseJsonRecord(rawActor)
  if (!actor) return undefined
  const botId = nonEmptyString(actor.botId)
  const chatId = nonEmptyString(actor.chatId)
  if (!botId && !chatId) {
    const sessionId = nonEmptyString(actor.sessionId) ?? nonEmptyString(actor.session_id)
    return sessionId ? resolver.resolve(`orca_session_id:${sessionId}`) : undefined
  }
  return resolver.resolveBotIdentity(botId, chatId)
}

function statusLabel(value: string | undefined): string {
  return truncateFeedText(value ?? '?', 32)
}

function eventsFromItems(
  rows: readonly ActivityFeedItemRow[],
  itemEvents: readonly ActivityFeedItemEventRow[],
  items: Map<string, ParsedItemInfo>,
  resolver: HandleResolver
): ActivityFeedEvent[] {
  const events: ActivityFeedEvent[] = []
  const eventsByItem = new Map<string, ActivityFeedItemEventRow[]>()
  for (const row of itemEvents) {
    const itemUid = nonEmptyString(row.item_uid)
    if (!itemUid || !items.has(itemUid)) continue
    const list = eventsByItem.get(itemUid) ?? []
    list.push(row)
    eventsByItem.set(itemUid, list)
  }

  for (const item of rows) {
    const uid = nonEmptyString(item.uid)
    if (!uid) continue
    const info = items.get(uid)
    if (!info) continue
    const itemEventsForUid = eventsByItem.get(uid) ?? []
    const sortedEvents = [...itemEventsForUid].sort((a, b) => {
      const at = validMs(a.created_at) ?? 0
      const bt = validMs(b.created_at) ?? 0
      return at - bt || (finiteNumber(a.id) ?? 0) - (finiteNumber(b.id) ?? 0)
    })
    const link = itemLinkFields(items, uid)
    const ownerLabel = resolver.resolveBotIdentity(info.ownerBotId, info.chatId)

    let madeEvent: ActivityFeedItemEventRow | undefined
    let hasCloseEvent = false
    for (const eventRow of sortedEvents) {
      const kind = (nonEmptyString(eventRow.kind) ?? '').toLowerCase()
      const hasValidTimestamp = validMs(eventRow.created_at) !== undefined
      if (kind === 'made' && !madeEvent && hasValidTimestamp) madeEvent = eventRow
      if (kind === 'closed' && hasValidTimestamp) hasCloseEvent = true
      if (kind === 'status' && hasValidTimestamp) {
        const data = parseJsonRecord(eventRow.data)
        const to = nonEmptyString(data?.to)?.toLowerCase()
        if (to && CLOSING_ITEM_STATUSES.has(to)) hasCloseEvent = true
      }
    }

    const madeTimestamp = madeEvent ? validMs(madeEvent.created_at) : undefined
    if (madeEvent && madeTimestamp !== undefined) {
      const actor = actorLabelFromEventData(madeEvent.actor, resolver) ?? ownerLabel
      events.push({
        ...baseEvent(
          `item:made:${finiteNumber(madeEvent.id) ?? uid}`,
          'items',
          'item_created',
          madeTimestamp,
          actor,
          ownerLabel,
          `Item #${info.number} criado: ${info.title}`
        ),
        ...link
      })
    } else if (info.createdAtMs !== undefined) {
      events.push({
        ...baseEvent(
          `item:created:${uid}`,
          'items',
          'item_created',
          info.createdAtMs,
          ownerLabel,
          ownerLabel,
          `Item #${info.number} criado: ${info.title}`
        ),
        ...link
      })
    }

    for (const eventRow of sortedEvents) {
      const kind = (nonEmptyString(eventRow.kind) ?? '').toLowerCase()
      const timestampMs = validMs(eventRow.created_at)
      if (timestampMs === undefined) continue
      const actor = actorLabelFromEventData(eventRow.actor, resolver) ?? ownerLabel
      const eventId = finiteNumber(eventRow.id) ?? `${uid}:${timestampMs}`
      if (kind === 'status') {
        const data = parseJsonRecord(eventRow.data)
        const from = nonEmptyString(data?.from)
        const to = nonEmptyString(data?.to)
        const toLower = to?.toLowerCase()
        const note = truncateFeedText(data?.note, 70)
        if (toLower && CLOSING_ITEM_STATUSES.has(toLower)) {
          events.push({
            ...baseEvent(
              `item:event:${eventId}`,
              'items',
              'item_closed',
              timestampMs,
              actor,
              ownerLabel,
              `Item #${info.number} fechado (${statusLabel(to)})${note ? ` · ${note}` : ''}`
            ),
            ...link
          })
        } else {
          events.push({
            ...baseEvent(
              `item:event:${eventId}`,
              'items',
              'item_status',
              timestampMs,
              actor,
              ownerLabel,
              `Item #${info.number}: ${statusLabel(from)} → ${statusLabel(to)}${note ? ` · ${note}` : ''}`
            ),
            ...link
          })
        }
      } else if (kind === 'closed') {
        const data = parseJsonRecord(eventRow.data)
        const note = truncateFeedText(data?.note, 70)
        events.push({
          ...baseEvent(
            `item:event:${eventId}`,
            'items',
            'item_closed',
            timestampMs,
            actor,
            ownerLabel,
            `Item #${info.number} fechado${note ? ` · ${note}` : ''}`
          ),
          ...link
        })
      }
    }

    if (!hasCloseEvent && info.closedAtMs !== undefined) {
      events.push({
        ...baseEvent(
          `item:closed:${uid}`,
          'items',
          'item_closed',
          info.closedAtMs,
          ownerLabel,
          ownerLabel,
          `Item #${info.number} fechado: ${info.title}`
        ),
        ...link
      })
    }
  }
  return events
}

/** Projeta o feed puro a partir das linhas cruas; determinístico e limitado a 25 eventos. */
export function buildActivityFeed(data: ActivityFeedRawData): ActivityFeedEvent[] {
  const items = parseItemRows(data.items ?? [])
  const contexts = data.contexts ?? []
  const itemEvents = data.itemEvents ?? []
  const itemLinks = data.itemLinks ?? []
  const resolver = buildHandleResolver(data)
  const { dispatchToItem, messageToItem } = buildItemLinks(items, contexts, itemLinks, itemEvents)

  const drafts: FeedDraft[] = [
    ...eventsFromMessages(data.messages ?? [], items, resolver, messageToItem),
    ...eventsFromContexts(
      contexts,
      data.workerStates ?? [],
      data.tasks ?? [],
      items,
      resolver,
      dispatchToItem
    ),
    ...eventsFromItems(data.items ?? [], itemEvents, items, resolver)
  ].map((event) => ({ event }))

  const byId = new Map<string, ActivityFeedEvent>()
  for (const draft of drafts) {
    const event = draft.event
    if (!Number.isFinite(event.timestampMs) || event.timestampMs < MIN_VALID_TIMESTAMP_MS) continue
    if (!byId.has(event.id)) byId.set(event.id, event)
  }
  return [...byId.values()]
    .sort((a, b) => b.timestampMs - a.timestampMs || a.id.localeCompare(b.id))
    .slice(0, MAX_ACTIVITY_FEED_EVENTS)
}

async function loadSqliteModule(): Promise<SqliteModule | null> {
  try {
    const specifier = ['node', 'sqlite'].join(':')
    const mod = (await import(specifier)) as Partial<SqliteModule> | null
    return mod && typeof mod.DatabaseSync === 'function' ? (mod as SqliteModule) : null
  } catch {
    return null
  }
}

function openReadOnly(sqlite: SqliteModule | null, file: string | undefined): SqliteDatabase | null {
  if (!sqlite || !file) return null
  try {
    if (!existsSync(file)) return null
    return new sqlite.DatabaseSync(file, { readOnly: true, timeout: 1000 })
  } catch {
    return null
  }
}

function closeQuietly(db: SqliteDatabase | null): void {
  if (!db) return
  try {
    db.close()
  } catch {
    // banco já fechado/indisponível
  }
}

function queryRows<T>(db: SqliteDatabase | null, sql: string): T[] {
  if (!db) return []
  try {
    return db.prepare(sql).all() as T[]
  } catch {
    return []
  }
}

function tableColumns(db: SqliteDatabase | null, table: string): Set<string> {
  const rows = queryRows<{ name?: unknown }>(db, `PRAGMA table_info(${table})`)
  const columns = new Set<string>()
  for (const row of rows) {
    const name = nonEmptyString(row.name)
    if (name) columns.add(name.toLowerCase())
  }
  return columns
}

function selectRows<T>(
  db: SqliteDatabase | null,
  table: string,
  columns: readonly string[],
  options: { orderBy?: string; limit?: number } = {}
): T[] {
  const available = tableColumns(db, table)
  if (available.size === 0) return []
  const selected = columns
    .map((column) => (available.has(column.toLowerCase()) ? column : `NULL AS ${column}`))
    .join(', ')
  let sql = `SELECT ${selected} FROM ${table}`
  const orderColumn = options.orderBy?.toLowerCase()
  if (orderColumn && available.has(orderColumn)) sql += ` ORDER BY ${options.orderBy} DESC`
  if (options.limit && Number.isFinite(options.limit) && options.limit > 0) {
    sql += ` LIMIT ${Math.round(options.limit)}`
  }
  return queryRows<T>(db, sql)
}

async function readRawDataFromDatabases(
  options: ActivityFeedReadOptions
): Promise<ActivityFeedRawData> {
  const sqlite = await loadSqliteModule()
  if (!sqlite) return {}
  const paths = resolveLocalUsagePaths(options)
  const orchestrationDb = openReadOnly(sqlite, paths.orchestrationDb)
  const botItemsDb = openReadOnly(sqlite, paths.botItemsDb)
  const domainDb = openReadOnly(sqlite, paths.agentSessionDomainDb)
  try {
    return {
      messages: selectRows<ActivityFeedMessageRow>(
        orchestrationDb,
        'messages',
        ['id', 'from_handle', 'to_handle', 'type', 'subject', 'created_at'],
        { orderBy: 'created_at', limit: 600 }
      ),
      contexts: selectRows<ActivityFeedContextRow>(
        orchestrationDb,
        'dispatch_contexts',
        [
          'id',
          'task_id',
          'assignee_handle',
          'assignee_orca_session_id',
          'creator_orca_session_id',
          'dispatched_at',
          'completed_at',
          'status',
          'origin_ref',
          'for_message_id'
        ],
        { limit: 1_500 }
      ),
      workerStates: selectRows<ActivityFeedWorkerStateRow>(
        orchestrationDb,
        'worker_dispatches',
        ['dispatch_id', 'state', 'agent_terminal_handle'],
        { limit: 1_500 }
      ),
      tasks: selectRows<ActivityFeedTaskRow>(
        orchestrationDb,
        'tasks',
        ['id', 'task_title', 'display_name'],
        { limit: 1_500 }
      ),
      items: selectRows<ActivityFeedItemRow>(
        botItemsDb,
        'items',
        ['uid', 'number', 'owner_bot_id', 'chat_id', 'title', 'status', 'created_at', 'closed_at', 'updated_at'],
        { orderBy: 'updated_at', limit: 2_000 }
      ),
      itemEvents: selectRows<ActivityFeedItemEventRow>(
        botItemsDb,
        'item_events',
        ['id', 'item_uid', 'kind', 'actor', 'data', 'created_at'],
        { orderBy: 'id', limit: 5_000 }
      ),
      itemLinks: selectRows<ActivityFeedItemLinkRow>(
        botItemsDb,
        'item_links',
        ['item_uid', 'kind', 'ref'],
        { limit: 5_000 }
      ),
      domainRecords: selectRows<ActivityFeedDomainRecordRow>(
        domainDb,
        'agent_session_records',
        ['session_id', 'record_json'],
        { limit: 5_000 }
      ),
      knownBots: options.knownBots,
      sessionBots: options.sessionBots,
      resolveHandle: options.resolveHandle
    }
  } finally {
    closeQuietly(orchestrationDb)
    closeQuietly(botItemsDb)
    closeQuietly(domainDb)
  }
}

/** Lê os bancos locais em modo estritamente read-only; qualquer falha degrada para `[]`. */
export async function readActivityFeed(
  options: ActivityFeedReadOptions = {}
): Promise<ActivityFeedEvent[]> {
  try {
    const raw = await readRawDataFromDatabases(options)
    return buildActivityFeed(raw)
  } catch {
    return []
  }
}
