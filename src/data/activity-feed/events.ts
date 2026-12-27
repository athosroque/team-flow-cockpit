import type {
  ActivityFeedCategory,
  ActivityFeedEvent,
  ActivityFeedEventKind
} from '../../types'
import { formatBrtClockParts } from '../brt-time'
import { parseUtcTimestampMs } from '../local-runtime'
import { splitReturnSubjectBody } from '../pedido-text'
import {
  CLOSING_ITEM_STATUSES,
  EXCLUDED_MESSAGE_TYPES,
  INCLUDED_MESSAGE_TYPES,
  MAX_ACTIVITY_FEED_SUMMARY,
  dispatchOutcomeSources,
  feedDetailFromLines,
  finiteNumber,
  isWorkerHandle,
  jsonRecordFromText,
  nonEmptyString,
  parseJsonRecord,
  resolveWorkerOutcome,
  truncateFeedText,
  validMs,
  withDetail,
  workerStateValue,
  type ActivityFeedContextRow,
  type ActivityFeedItemEventRow,
  type ActivityFeedItemRow,
  type ActivityFeedMessageRow,
  type ActivityFeedTaskRow,
  type ActivityFeedWorkerStateRow
} from './outcomes'
import {
  itemLinkFields,
  sessionIdFromHandle,
  shortWorkerName,
  type HandleResolver,
  type ParsedItemInfo
} from './resolver'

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
    const payload = parseJsonRecord(row.payload) ?? jsonRecordFromText(row.body)
    const payloadDispatchId =
      nonEmptyString(payload?.dispatchId) ?? nonEmptyString(payload?.dispatch_id)
    const payloadDispatch = payloadDispatchId ? resolver.dispatchById(payloadDispatchId) : undefined
    const fromHandle = nonEmptyString(row.from_handle) ?? ''
    const toHandle = nonEmptyString(row.to_handle) ?? ''
    const actorDispatch =
      resolver.resolveDispatch(fromHandle) ??
      (payloadDispatch && (isWorkerHandle(fromHandle) || typeRaw === 'worker_done')
        ? payloadDispatch
        : undefined)
    const targetIsRun = toHandle.toLowerCase().startsWith('run:')
    const targetDispatch = targetIsRun ? undefined : resolver.resolveDispatch(toHandle)
    const category: ActivityFeedCategory =
      typeRaw === 'worker_done' ||
      Boolean(actorDispatch) ||
      Boolean(targetDispatch) ||
      Boolean(payloadDispatch) ||
      isWorkerHandle(fromHandle) ||
      isWorkerHandle(toHandle)
        ? 'workers'
        : 'handoffs'

    let actorLabel = ''
    let targetLabel = ''
    let fields: Partial<ActivityFeedEvent> = {}

    if (actorDispatch) {
      actorLabel = actorDispatch.label
      fields = resolver.dispatchFields(actorDispatch)
      if (targetIsRun) {
        targetLabel = resolver.creatorLabel(actorDispatch)
      } else if (targetDispatch) {
        targetLabel = targetDispatch.label
      } else {
        const targetInfo = resolver.resolveBotInfoForHandle(toHandle)
        targetLabel = targetInfo.label ?? resolver.resolve(toHandle)
      }
    } else if (targetDispatch) {
      const actorInfo = resolver.resolveBotInfoForHandle(fromHandle)
      actorLabel = actorInfo.label ?? resolver.resolve(fromHandle)
      targetLabel = targetDispatch.label
      const actorSession = sessionIdFromHandle(fromHandle)
      fields = {
        ...(actorInfo.botId ? { botId: actorInfo.botId } : {}),
        ...(actorInfo.chatId ? { chatId: actorInfo.chatId } : {}),
        ...(actorSession ? { sessionId: actorSession } : {}),
        ...(actorInfo.hostId ? { hostId: actorInfo.hostId } : {})
      }
    } else {
      const actorInfo = resolver.resolveBotInfoForHandle(fromHandle)
      actorLabel = actorInfo.label ?? resolver.resolve(fromHandle)
      if (targetIsRun) {
        targetLabel = resolver.resolve(toHandle)
      } else {
        const targetInfo = resolver.resolveBotInfoForHandle(toHandle)
        targetLabel = targetInfo.label ?? resolver.resolve(toHandle)
      }
      const actorSession = sessionIdFromHandle(fromHandle)
      fields = {
        ...(actorInfo.botId ? { botId: actorInfo.botId } : {}),
        ...(actorInfo.chatId ? { chatId: actorInfo.chatId } : {}),
        ...(actorSession ? { sessionId: actorSession } : {}),
        ...(actorInfo.hostId ? { hostId: actorInfo.hostId } : {})
      }
    }

    const splitReturn = splitReturnSubjectBody(row.subject, row.body)
    const subjectFull = splitReturn.subject
    const bodyFull = splitReturn.body
    const detail = [subjectFull, bodyFull].filter(Boolean).join('\n\n')
    const subject = truncateFeedText(subjectFull, MAX_ACTIVITY_FEED_SUMMARY)
    const summary = subject || typeRaw
    const outcome =
      typeRaw === 'worker_done'
        ? resolveWorkerOutcome({
            payload,
            ...dispatchOutcomeSources(actorDispatch ?? targetDispatch),
            subject: subjectFull,
            body: bodyFull
          }) ?? 'done'
        : undefined
    const linkUid =
      messageToItem.get(id) ??
      actorDispatch?.item?.uid ??
      targetDispatch?.item?.uid ??
      payloadDispatch?.item?.uid
    const event: ActivityFeedEvent = {
      ...baseEvent(
        `msg:${id}`,
        category,
        typeRaw as ActivityFeedEventKind,
        timestampMs,
        actorLabel,
        targetLabel,
        summary
      ),
      ...fields,
      ...itemLinkFields(items, linkUid),
      ...(outcome ? { outcome } : {})
    }
    events.push(withDetail(event, detail))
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

function workerTitleSuffix(workerLabel: string, taskTitle: string | undefined): string {
  if (!taskTitle) return ''
  const short = shortWorkerName(taskTitle)
  if (short) {
    const prefix = short.replace(/…$/, '').toLowerCase()
    if (prefix && workerLabel.toLowerCase().includes(prefix)) return ''
  }
  return ` · ${taskTitle}`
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
    const state = workerStateValue(row)?.toLowerCase()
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
    const dispatch = resolver.dispatchById(dispatchId)
    const taskTitle = titleByTask.get(nonEmptyString(row.task_id) ?? '')
    const creatorLabel = dispatch
      ? resolver.creatorLabel(dispatch)
      : sessionLabel(nonEmptyString(row.creator_orca_session_id), undefined, resolver)
    const assigneeLabel = dispatch
      ? dispatch.label
      : sessionLabel(
          nonEmptyString(row.assignee_orca_session_id),
          nonEmptyString(row.assignee_handle),
          resolver
        )
    const link = itemLinkFields(items, dispatchToItem.get(dispatchId))
    const titleSuffix = workerTitleSuffix(assigneeLabel, taskTitle)
    const detail = dispatch ? feedDetailFromLines(resolver.dispatchDetailLines(dispatch)) : undefined
    const sharedFields: Partial<ActivityFeedEvent> = {
      dispatchId,
      ...link,
      ...(dispatch ? resolver.dispatchFields(dispatch) : {})
    }

    const dispatchedAtMs = parseUtcTimestampMs(row.dispatched_at)
    if (dispatchedAtMs !== undefined) {
      events.push(
        withDetail(
          {
            ...baseEvent(
              `worker:start:${dispatchId}`,
              'workers',
              'worker_start',
              dispatchedAtMs,
              creatorLabel,
              assigneeLabel,
              `Worker iniciado · ${assigneeLabel}${titleSuffix}`
            ),
            ...sharedFields
          },
          detail
        )
      )
    }

    const completedAtMs = parseUtcTimestampMs(row.completed_at)
    const state = stateByDispatch.get(dispatchId)
    if (completedAtMs !== undefined && state !== 'stop_unknown') {
      const stateSuffix = state ? ` (${state})` : ''
      const outcome =
        resolveWorkerOutcome({
          ...dispatchOutcomeSources(dispatch),
          workerState: dispatch?.workerState ?? state,
          body: nonEmptyString(row.progress_note)
        }) ?? 'done'
      events.push(
        withDetail(
          {
            ...baseEvent(
              `worker:finish:${dispatchId}`,
              'workers',
              'worker_finish',
              completedAtMs,
              creatorLabel,
              assigneeLabel,
              `Worker finalizado${stateSuffix} · ${assigneeLabel}${titleSuffix}`
            ),
            ...sharedFields,
            outcome
          },
          detail
        )
      )
    }
  }
  return events
}

interface ActivityActorInfo {
  label?: string
  botId?: string
  chatId?: string
  sessionId?: string
  hostId?: string
}

function actorInfoFromEventData(
  rawActor: unknown,
  resolver: HandleResolver
): ActivityActorInfo | undefined {
  if (typeof rawActor === 'string' && !rawActor.trim().startsWith('{')) {
    const clean = rawActor.trim()
    if (!clean) return undefined
    const info = resolver.resolveBotInfoForHandle(clean)
    const sessionId = sessionIdFromHandle(clean)
    return {
      label: info.label ?? resolver.resolve(clean),
      ...(info.botId ? { botId: info.botId } : {}),
      ...(info.chatId ? { chatId: info.chatId } : {}),
      ...(sessionId ? { sessionId } : {}),
      ...(info.hostId ? { hostId: info.hostId } : {})
    }
  }
  const actor = parseJsonRecord(rawActor)
  if (!actor) return undefined
  const botId = nonEmptyString(actor.botId)
  const chatId = nonEmptyString(actor.chatId)
  if (!botId && !chatId) {
    const sessionId = nonEmptyString(actor.sessionId) ?? nonEmptyString(actor.session_id)
    return sessionId
      ? { label: resolver.resolve(`orca_session_id:${sessionId}`), sessionId }
      : undefined
  }
  const info = resolver.resolveBotIdentityInfo(botId, chatId)
  const resolvedBotId = info.botId ?? botId
  const resolvedChatId = info.chatId ?? chatId
  return {
    label: info.label ?? resolver.resolveBotIdentity(botId, chatId),
    ...(resolvedBotId ? { botId: resolvedBotId } : {}),
    ...(resolvedChatId ? { chatId: resolvedChatId } : {}),
    ...(info.hostId ? { hostId: info.hostId } : {})
  }
}

function statusLabel(value: string | undefined): string {
  return truncateFeedText(value ?? '?', 32)
}

function itemOwnerInfo(
  info: ParsedItemInfo,
  resolver: HandleResolver
): { label: string; botId?: string; chatId?: string; hostId?: string } {
  const owner = resolver.resolveBotIdentityInfo(info.ownerBotId, info.chatId)
  return {
    label: owner.label ?? resolver.resolveBotIdentity(info.ownerBotId, info.chatId),
    botId: owner.botId ?? info.ownerBotId,
    ...(owner.chatId ?? info.chatId ? { chatId: owner.chatId ?? info.chatId } : {}),
    ...(owner.hostId ? { hostId: owner.hostId } : {})
  }
}

function itemEventFields(
  link: Pick<ActivityFeedEvent, 'itemUid' | 'itemNumber' | 'itemOwnerBotId'>,
  owner: { botId?: string; chatId?: string; hostId?: string },
  actor: ActivityActorInfo | undefined
): Partial<ActivityFeedEvent> {
  const botId = actor?.botId ?? owner.botId
  const chatId = actor?.chatId ?? owner.chatId
  const hostId = actor?.hostId ?? owner.hostId
  return {
    ...link,
    ...(botId ? { botId } : {}),
    ...(chatId ? { chatId } : {}),
    ...(actor?.sessionId ? { sessionId: actor.sessionId } : {}),
    ...(hostId ? { hostId } : {})
  }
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
    const owner = itemOwnerInfo(info, resolver)
    const ownerLabel = owner.label
    const titleLine = `Item #${info.number}: ${info.title}`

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
      const actor = actorInfoFromEventData(madeEvent.actor, resolver)
      const actorLabel = actor?.label ?? ownerLabel
      events.push(
        withDetail(
          {
            ...baseEvent(
              `item:made:${finiteNumber(madeEvent.id) ?? uid}`,
              'items',
              'item_created',
              madeTimestamp,
              actorLabel,
              ownerLabel,
              `Item #${info.number} criado: ${info.title}`
            ),
            ...itemEventFields(link, owner, actor)
          },
          titleLine
        )
      )
    } else if (info.createdAtMs !== undefined) {
      events.push(
        withDetail(
          {
            ...baseEvent(
              `item:created:${uid}`,
              'items',
              'item_created',
              info.createdAtMs,
              ownerLabel,
              ownerLabel,
              `Item #${info.number} criado: ${info.title}`
            ),
            ...itemEventFields(link, owner, undefined)
          },
          titleLine
        )
      )
    }

    for (const eventRow of sortedEvents) {
      const kind = (nonEmptyString(eventRow.kind) ?? '').toLowerCase()
      const timestampMs = validMs(eventRow.created_at)
      if (timestampMs === undefined) continue
      const actor = actorInfoFromEventData(eventRow.actor, resolver)
      const actorLabel = actor?.label ?? ownerLabel
      const eventId = finiteNumber(eventRow.id) ?? `${uid}:${timestampMs}`
      const fields = itemEventFields(link, owner, actor)
      if (kind === 'status') {
        const data = parseJsonRecord(eventRow.data)
        const fromRaw = nonEmptyString(data?.from)
        const toRaw = nonEmptyString(data?.to)
        const toLower = toRaw?.toLowerCase()
        const noteRaw = typeof data?.note === 'string' ? data.note.trim() : ''
        const noteSummary = truncateFeedText(noteRaw, MAX_ACTIVITY_FEED_SUMMARY)
        if (toLower && CLOSING_ITEM_STATUSES.has(toLower)) {
          events.push(
            withDetail(
              {
                ...baseEvent(
                  `item:event:${eventId}`,
                  'items',
                  'item_closed',
                  timestampMs,
                  actorLabel,
                  ownerLabel,
                  `Item #${info.number} fechado (${statusLabel(toRaw)})${noteSummary ? ` · ${noteSummary}` : ''}`
                ),
                ...fields
              },
              feedDetailFromLines([
                titleLine,
                `Fechado (${toRaw ?? fromRaw ?? 'done'})`,
                noteRaw ? `Nota: ${noteRaw}` : undefined
              ])
            )
          )
        } else {
          events.push(
            withDetail(
              {
                ...baseEvent(
                  `item:event:${eventId}`,
                  'items',
                  'item_status',
                  timestampMs,
                  actorLabel,
                  ownerLabel,
                  `Item #${info.number}: ${statusLabel(fromRaw)} → ${statusLabel(toRaw)}${noteSummary ? ` · ${noteSummary}` : ''}`
                ),
                ...fields
              },
              feedDetailFromLines([
                titleLine,
                `Status: ${fromRaw ?? '—'} → ${toRaw ?? '—'}`,
                noteRaw ? `Nota: ${noteRaw}` : undefined
              ])
            )
          )
        }
      } else if (kind === 'closed') {
        const data = parseJsonRecord(eventRow.data)
        const noteRaw = typeof data?.note === 'string' ? data.note.trim() : ''
        const noteSummary = truncateFeedText(noteRaw, MAX_ACTIVITY_FEED_SUMMARY)
        events.push(
          withDetail(
            {
              ...baseEvent(
                `item:event:${eventId}`,
                'items',
                'item_closed',
                timestampMs,
                actorLabel,
                ownerLabel,
                `Item #${info.number} fechado${noteSummary ? ` · ${noteSummary}` : ''}`
              ),
              ...fields
            },
            feedDetailFromLines([
              titleLine,
              'Fechado',
              noteRaw ? `Nota: ${noteRaw}` : undefined
            ])
          )
        )
      }
    }

    if (!hasCloseEvent && info.closedAtMs !== undefined) {
      events.push(
        withDetail(
          {
            ...baseEvent(
              `item:closed:${uid}`,
              'items',
              'item_closed',
              info.closedAtMs,
              ownerLabel,
              ownerLabel,
              `Item #${info.number} fechado: ${info.title}`
            ),
            ...itemEventFields(link, owner, undefined)
          },
          titleLine
        )
      )
    }
  }
  return events
}

export { baseEvent, eventsFromMessages, eventsFromContexts, eventsFromItems }
