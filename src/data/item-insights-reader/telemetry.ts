import type {
  ItemInsightHandoff,
  ItemInsightLongRead,
  ItemInsightReadSkill
} from '../types'
import type { ItemInsightReaderRef } from '../../types/items-flow-insights'
import { readAntigravityTranscript } from '../antigravity-telemetry'
import { normalizeDelegationSessionId, parseModelWithEffort, type DelegationMessageRef } from '../item-delegations'
import {
  classifyOpencodeReadPart,
  type ItemInsightEventInput,
  type TimeInterval
} from '../item-insights-parser'
import { parseUtcTimestampMs } from '../local-runtime'
import {
  OPENCODE_MESSAGE_LIMIT,
  OPENCODE_PART_LIMIT,
  OPENCODE_SESSION_LIMIT,
  WINDOW_PAD_MS,
  finiteNumber,
  isRecord,
  nonEmptyString,
  parseJsonObject,
  positiveMs,
  queryRows,
  selectColumnsSql,
  type DomainRecordInfo,
  type ItemInsightsReadOptions,
  type SqliteDatabase,
  type ValidatorMessage,
  type WorkerDraft
} from './store'

function positiveTokenCount(value: unknown): number {
  const n = finiteNumber(value)
  return n !== undefined && n > 0 ? n : 0
}

function queryMessageRows(
  db: SqliteDatabase | null,
  columns: readonly string[],
  whereSql: string,
  params: unknown[]
): Record<string, unknown>[] {
  if (!db) return []
  const rows: Record<string, unknown>[] = []
  for (const table of ['messages', 'agent_messages']) {
    const selected = selectColumnsSql(db, table, columns)
    if (!selected) continue
    rows.push(...queryRows<Record<string, unknown>>(db, `SELECT ${selected} FROM ${table} WHERE ${whereSql}`, params))
  }
  return rows
}

function parseOpencodeSessionModel(raw: unknown): { model?: string; effort?: string } {
  const text = nonEmptyString(raw)
  if (!text) return {}
  if (text.startsWith('{')) {
    const parsed = parseJsonObject(text)
    if (!parsed) return {}
    const id = nonEmptyString(parsed.id)
    if (!id) return {}
    const providerId = nonEmptyString(parsed.providerID)
    const variant = nonEmptyString(parsed.variant)
    return {
      model: providerId ? `${providerId}/${id}` : id,
      ...(variant && variant.toLowerCase() !== 'default' ? { effort: variant } : {})
    }
  }
  return parseModelWithEffort(text)
}

function isAntigravityProvider(provider: string | undefined): boolean {
  const clean = (provider ?? '').trim().toLowerCase()
  return clean === 'antigravity' || clean.startsWith('antigravity/') || clean.startsWith('antigravity-')
}

function isValidatorLaunchDirectory(value: string | undefined): boolean {
  if (!value) return false
  const normalized = value.trim().replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase()
  return normalized.endsWith('validador-entregas')
}

function isValidatorFolder(value: string | undefined): boolean {
  const normalized = (value ?? '').trim().replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase()
  if (!normalized) return false
  return (
    normalized === 'validador-entregas' ||
    normalized.endsWith('/validador-entregas') ||
    normalized === 'validador' ||
    normalized.endsWith('/validador')
  )
}

function isValidatorIdentity(value: string | undefined): boolean {
  const clean = (value ?? '').trim().toLowerCase()
  if (!clean) return false
  return /\bvalidad(?:or|ora|ores|oras)\b/.test(clean) || /\bvalidator\b/.test(clean)
}

function isValidatorSessionRecord(domain: DomainRecordInfo | undefined): boolean {
  if (!domain) return false
  return (
    isValidatorLaunchDirectory(domain.launchDirectory) ||
    isValidatorFolder(domain.botFolder) ||
    isValidatorIdentity(domain.botName)
  )
}
function collectOpencodeTelemetry(
  opencodeDb: SqliteDatabase | null,
  nativeIds: readonly string[],
  dispatchId: string,
  windowStartMs: number,
  windowEndMs: number,
  readSkills: ItemInsightReadSkill[],
  longReads: ItemInsightLongRead[],
  reader?: ItemInsightReaderRef
): {
  model?: string
  effort?: string
  peakContextTokens?: number
  tokensTotal?: number
} {
  if (!opencodeDb || nativeIds.length === 0) return {}
  const result: {
    model?: string
    effort?: string
    peakContextTokens?: number
    tokensTotal?: number
  } = {}
  const sessionIds = nativeIds.slice(0, OPENCODE_SESSION_LIMIT)
  const placeholders = sessionIds.map(() => '?').join(', ')
  const sessionRows = queryRows<{ id?: unknown; model?: unknown }>(
    opencodeDb,
    `SELECT id, model FROM session WHERE id IN (${placeholders})`,
    sessionIds
  )
  const modelsById = new Map<string, { model?: string; effort?: string }>()
  for (const row of sessionRows) {
    const id = nonEmptyString(row.id)
    if (id) modelsById.set(id, parseOpencodeSessionModel(row.model))
  }
  for (const nativeId of [...sessionIds].reverse()) {
    const parsed = modelsById.get(nativeId)
    if (!parsed) continue
    if (parsed.model) result.model = parsed.model
    if (parsed.effort) result.effort = parsed.effort
    if (result.model) break
  }
  const messageRows = queryRows<{ time_created?: unknown; data?: unknown }>(
    opencodeDb,
    `SELECT time_created, data FROM message
      WHERE session_id IN (${placeholders}) AND time_created >= ? AND time_created <= ?
      ORDER BY time_created ASC LIMIT ${OPENCODE_MESSAGE_LIMIT}`,
    [...sessionIds, windowStartMs, windowEndMs]
  )
  let peak: number | undefined
  let tokensTotal = 0
  let hasTokens = false
  for (const row of messageRows) {
    const data = parseJsonObject(row.data)
    const tokens = isRecord(data?.tokens) ? data.tokens : undefined
    if (!tokens) continue
    const cache = isRecord(tokens.cache) ? tokens.cache : undefined
    const hasGranular =
      tokens.input !== undefined ||
      tokens.output !== undefined ||
      tokens.reasoning !== undefined ||
      cache?.read !== undefined ||
      cache?.write !== undefined
    let context: number
    let total: number
    if (hasGranular) {
      const input = positiveTokenCount(tokens.input)
      const output = positiveTokenCount(tokens.output)
      const reasoning = positiveTokenCount(tokens.reasoning)
      const cacheRead = positiveTokenCount(cache?.read)
      const cacheWrite = positiveTokenCount(cache?.write)
      context = input + cacheRead + cacheWrite
      total = context + output + reasoning
    } else {
      const reportedTotal = finiteNumber(tokens.total)
      if (reportedTotal === undefined || reportedTotal < 0) continue
      context = reportedTotal
      total = reportedTotal
    }
    hasTokens = true
    tokensTotal += total
    if (peak === undefined || context > peak) peak = context
  }
  if (hasTokens) {
    if (peak !== undefined) result.peakContextTokens = peak
    result.tokensTotal = tokensTotal
  }
  const partRows = queryRows<{ session_id?: unknown; time_created?: unknown; data?: unknown }>(
    opencodeDb,
    `SELECT session_id, time_created, data FROM part
      WHERE session_id IN (${placeholders}) AND time_created >= ? AND time_created <= ?
      ORDER BY time_created ASC LIMIT ${OPENCODE_PART_LIMIT}`,
    [...sessionIds, windowStartMs, windowEndMs]
  )
  for (const row of partRows) {
    const sessionId = nonEmptyString(row.session_id)
    if (!sessionId) continue
    const createdAtMs = finiteNumber(row.time_created)
    const classified = classifyOpencodeReadPart(row.data, sessionId, dispatchId, createdAtMs)
    if (!classified) continue
    if (classified.readSkill) {
      readSkills.push(
        reader ? { ...classified.readSkill, reader: { ...reader } } : classified.readSkill
      )
    }
    if (classified.longRead) {
      longReads.push(
        reader ? { ...classified.longRead, readers: [{ ...reader }] } : classified.longRead
      )
    }
  }
  return result
}

function collectAntigravityTelemetry(
  nativeIds: readonly string[],
  options: ItemInsightsReadOptions,
  nowMs: number,
  windowStartMs: number | undefined,
  windowEndMs: number | undefined
): { peakContextTokens?: number; tokensTotal?: number; transcriptUnavailable?: boolean } {
  let peak: number | undefined
  let totalSum = 0
  let hasRounds = false
  let anyReadable = false
  for (const nativeId of nativeIds.slice(0, 8)) {
    const transcript = readAntigravityTranscript(nativeId, {
      ...(options.antigravitySessionsDir ? { sessionsDir: options.antigravitySessionsDir } : {}),
      ...(options.homedir ? { homedir: options.homedir } : {}),
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.env ? { env: options.env } : {}),
      ...(options.orcaDataDir ? { orcaDataDir: options.orcaDataDir } : {}),
      now: nowMs
    })
    if (!transcript) continue
    anyReadable = true
    for (const round of transcript.rounds) {
      const atMs = finiteNumber(round.atMs)
      if (atMs === undefined) continue
      if (windowStartMs !== undefined && atMs < windowStartMs - WINDOW_PAD_MS) continue
      if (windowEndMs !== undefined && atMs > windowEndMs + WINDOW_PAD_MS) continue
      const context = (round.input ?? 0) + (round.cacheRead ?? 0)
      const total = context + (round.output ?? 0)
      if (!Number.isFinite(total) || total <= 0) continue
      hasRounds = true
      totalSum += total
      if (peak === undefined || context > peak) peak = context
    }
  }
  const transcriptUnavailable = !anyReadable
  if (!hasRounds) return transcriptUnavailable ? { transcriptUnavailable: true } : {}
  return {
    ...(peak !== undefined ? { peakContextTokens: peak } : {}),
    tokensTotal: totalSum,
    ...(transcriptUnavailable ? { transcriptUnavailable: true } : {})
  }
}

function messageReferencesItem(
  text: string,
  itemNumber: number,
  prNumbers: readonly string[],
  citedMessageIds: ReadonlySet<string>
): boolean {
  const itemRe = new RegExp(`\\bitem\\s*#\\s*${itemNumber}(?!\\d)`, 'i')
  if (itemRe.test(text)) return true
  for (const pr of prNumbers) {
    const prRe = new RegExp(`\\b(?:PR|pull)\\s*#\\s*${pr}(?!\\d)`, 'i')
    if (prRe.test(text)) return true
  }
  for (const cited of citedMessageIds) {
    if (text.toLowerCase().includes(cited)) return true
  }
  return false
}

function collectValidatorIntervals(
  orchDb: SqliteDatabase | null,
  domainRecords: ReadonlyMap<string, DomainRecordInfo>,
  itemNumber: number,
  prNumbers: readonly string[],
  citedMessageIds: ReadonlySet<string>
): TimeInterval[] {
  const validatorHandles = new Set<string>()
  for (const info of domainRecords.values()) {
    if (isValidatorSessionRecord(info)) {
      validatorHandles.add(`orca_session_id:${info.sessionId.toLowerCase()}`)
    }
  }
  if (validatorHandles.size === 0 || !orchDb) return []
  const columns = [
    'id',
    'from_handle',
    'to_handle',
    'subject',
    'body',
    'type',
    'thread_id',
    'reply_to',
    'created_at',
    'sequence'
  ]
  const selected = selectColumnsSql(orchDb, 'messages', columns)
  if (!selected && !selectColumnsSql(orchDb, 'agent_messages', columns)) return []
  const handles = [...validatorHandles]
  const placeholders = handles.map(() => '?').join(', ')
  const toMessage = (row: Record<string, unknown>): ValidatorMessage | undefined => {
    const id = nonEmptyString(row.id)
    const fromHandle = nonEmptyString(row.from_handle)
    const toHandle = nonEmptyString(row.to_handle)
    if (!id || !fromHandle || !toHandle) return undefined
    const replyTo = nonEmptyString(row.reply_to)
    const threadId = nonEmptyString(row.thread_id)
    const createdAtMs = parseUtcTimestampMs(row.created_at)
    const sequence = finiteNumber(row.sequence)
    return {
      id,
      fromHandle: fromHandle.toLowerCase(),
      toHandle: toHandle.toLowerCase(),
      subject: typeof row.subject === 'string' ? row.subject : '',
      body: typeof row.body === 'string' ? row.body : '',
      ...(replyTo ? { replyTo } : {}),
      ...(threadId ? { threadId } : {}),
      ...(createdAtMs !== undefined ? { createdAtMs } : {}),
      ...(sequence !== undefined ? { sequence } : {})
    }
  }
  const questionRows = queryMessageRows(
    orchDb,
    columns,
    `type = 'question' AND LOWER(to_handle) IN (${placeholders})`,
    handles
  )
  const responseRows = queryMessageRows(
    orchDb,
    columns,
    `LOWER(from_handle) IN (${placeholders})`,
    handles
  )
  const questions = questionRows
    .map(toMessage)
    .filter((msg): msg is ValidatorMessage => Boolean(msg))
  const responses = responseRows
    .map(toMessage)
    .filter((msg): msg is ValidatorMessage => Boolean(msg))
  const responsesByKey = new Map<string, ValidatorMessage[]>()
  const addResponse = (key: string, message: ValidatorMessage): void => {
    const list = responsesByKey.get(key) ?? []
    list.push(message)
    responsesByKey.set(key, list)
  }
  for (const response of responses) {
    if (response.replyTo) addResponse(`r:${response.replyTo}`, response)
    if (response.threadId) addResponse(`t:${response.threadId}`, response)
  }
  const intervals: TimeInterval[] = []
  for (const question of questions) {
    const candidates = [
      ...(responsesByKey.get(`r:${question.id}`) ?? []),
      ...(responsesByKey.get(`t:${question.id}`) ?? [])
    ]
    const uniqueById = new Map<string, ValidatorMessage>()
    for (const candidate of candidates) {
      if (candidate.fromHandle !== question.toHandle) continue
      if (candidate.id === question.id) continue
      if (!uniqueById.has(candidate.id)) uniqueById.set(candidate.id, candidate)
    }
    const orderedResponses = [...uniqueById.values()].sort((a, b) => {
      const aMs = a.createdAtMs ?? Number.POSITIVE_INFINITY
      const bMs = b.createdAtMs ?? Number.POSITIVE_INFINITY
      if (aMs !== bMs) return aMs - bMs
      const aSeq = a.sequence ?? Number.POSITIVE_INFINITY
      const bSeq = b.sequence ?? Number.POSITIVE_INFINITY
      if (aSeq !== bSeq) return aSeq - bSeq
      return a.id.localeCompare(b.id)
    })
    const response = orderedResponses[0]
    if (!response) continue
    const combinedText = `${question.subject}\n${question.body}\n${response.subject}\n${response.body}`
    const citedSelf =
      citedMessageIds.has(question.id.toLowerCase()) ||
      citedMessageIds.has(response.id.toLowerCase())
    if (!citedSelf && !messageReferencesItem(combinedText, itemNumber, prNumbers, citedMessageIds)) {
      continue
    }
    const startMs = question.createdAtMs
    const endMs = response.createdAtMs
    if (startMs === undefined || endMs === undefined || endMs <= startMs) continue
    intervals.push({ startMs, endMs })
  }
  return intervals
}

function readValidatorMessageActivity(
  orchDb: SqliteDatabase | null,
  handles: readonly string[],
  windowStartMs: number | undefined,
  windowEndMs: number | undefined
): { minMs?: number; maxMs?: number } {
  if (!orchDb || handles.length === 0) return {}
  const unique = [...new Set(handles.map((handle) => handle.trim().toLowerCase()).filter(Boolean))]
  if (unique.length === 0) return {}
  const placeholders = unique.map(() => '?').join(', ')
  const rows = queryMessageRows(
    orchDb,
    ['from_handle', 'to_handle', 'created_at'],
    `LOWER(from_handle) IN (${placeholders}) OR LOWER(to_handle) IN (${placeholders})`,
    [...unique, ...unique]
  )
  let minMs: number | undefined
  let maxMs: number | undefined
  for (const row of rows) {
    const atMs = parseUtcTimestampMs(row.created_at)
    if (atMs === undefined) continue
    if (windowStartMs !== undefined && atMs < windowStartMs) continue
    if (windowEndMs !== undefined && atMs > windowEndMs) continue
    if (minMs === undefined || atMs < minMs) minMs = atMs
    if (maxMs === undefined || atMs > maxMs) maxMs = atMs
  }
  return {
    ...(minMs !== undefined ? { minMs } : {}),
    ...(maxMs !== undefined ? { maxMs } : {})
  }
}

function readValidatorOpencodeActivity(
  opencodeDb: SqliteDatabase | null,
  nativeIds: readonly string[],
  windowStartMs: number | undefined,
  windowEndMs: number | undefined
): { minMs?: number; maxMs?: number } {
  if (!opencodeDb) return {}
  const ids = [...new Set(nativeIds.map((id) => id.trim()).filter(Boolean))].slice(0, 8)
  if (ids.length === 0) return {}
  const placeholders = ids.map(() => '?').join(', ')
  const lower = windowStartMs !== undefined ? windowStartMs - WINDOW_PAD_MS : 0
  const upper = windowEndMs !== undefined ? windowEndMs + WINDOW_PAD_MS : Number.MAX_SAFE_INTEGER
  const rows = queryRows<{ time_created?: unknown }>(
    opencodeDb,
    `SELECT time_created FROM message WHERE session_id IN (${placeholders}) AND time_created >= ? AND time_created <= ? ORDER BY time_created ASC LIMIT ${OPENCODE_MESSAGE_LIMIT}`,
    [...ids, lower, upper]
  )
  let minMs: number | undefined
  let maxMs: number | undefined
  for (const row of rows) {
    const atMs = finiteNumber(row.time_created)
    if (atMs === undefined) continue
    if (minMs === undefined || atMs < minMs) minMs = atMs
    if (maxMs === undefined || atMs > maxMs) maxMs = atMs
  }
  return {
    ...(minMs !== undefined ? { minMs } : {}),
    ...(maxMs !== undefined ? { maxMs } : {})
  }
}

function isValidatorHandoff(
  handoff: ItemInsightHandoff,
  domainRecords: ReadonlyMap<string, DomainRecordInfo>
): boolean {
  if (handoff.role === 'validator') return true
  const sessionId = nonEmptyString(handoff.sessionId ?? handoff.chatId)
  const domain = sessionId ? domainRecords.get(sessionId.toLowerCase()) : undefined
  return (
    isValidatorSessionRecord(domain) ||
    isValidatorFolder(handoff.targetBotFolder) ||
    isValidatorIdentity(handoff.targetBotName) ||
    isValidatorIdentity(handoff.targetBotFolder)
  )
}

export interface ValidatorSessionParticipation {
  sessionId: string
  domain?: DomainRecordInfo
  startMs?: number
  endMs?: number
  messageId?: string
  subject?: string
  sourceSessionId?: string
}

function handleSessionId(handle: string | undefined): string | undefined {
  if (!handle) return undefined
  return normalizeDelegationSessionId(handle)
}

function collectValidatorParticipations(args: {
  orchDb: SqliteDatabase | null
  opencodeDb: SqliteDatabase | null
  domainRecords: ReadonlyMap<string, DomainRecordInfo>
  itemNumber: number
  prNumbers: readonly string[]
  citedMessageIds: ReadonlySet<string>
  windowStartMs: number | undefined
  windowEndMs: number | undefined
  extraSessions?: readonly { sessionId: string; domain?: DomainRecordInfo }[]
}): ValidatorSessionParticipation[] {
  const sessions = new Map<string, DomainRecordInfo | undefined>()
  for (const info of args.domainRecords.values()) {
    if (isValidatorSessionRecord(info)) {
      sessions.set(info.sessionId.toLowerCase(), info)
    }
  }
  for (const extra of args.extraSessions ?? []) {
    const normalized = handleSessionId(extra.sessionId)
    if (normalized && !sessions.has(normalized)) sessions.set(normalized, extra.domain)
  }
  if (sessions.size === 0) return []
  if (!args.orchDb) {
    return [...sessions.entries()].map(([sessionId, domain]) => ({
      sessionId: domain?.sessionId ?? sessionId,
      ...(domain ? { domain } : {})
    }))
  }
  const columns = [
    'id',
    'from_handle',
    'to_handle',
    'subject',
    'body',
    'type',
    'thread_id',
    'reply_to',
    'created_at',
    'sequence'
  ]
  const result: ValidatorSessionParticipation[] = []
  for (const [sessionKey, domain] of sessions) {
    const sessionId = domain?.sessionId ?? sessionKey
    const handles = [`orca_session_id:${sessionKey}`, sessionKey]
    const placeholders = handles.map(() => '?').join(', ')
    const rows = queryMessageRows(
      args.orchDb,
      columns,
      `LOWER(from_handle) IN (${placeholders}) OR LOWER(to_handle) IN (${placeholders})`,
      [...handles, ...handles]
    )
    const messages: ValidatorMessage[] = []
    for (const row of rows) {
      const id = nonEmptyString(row.id)
      const fromHandle = nonEmptyString(row.from_handle)
      const toHandle = nonEmptyString(row.to_handle)
      if (!id || !fromHandle || !toHandle) continue
      const replyTo = nonEmptyString(row.reply_to)
      const threadId = nonEmptyString(row.thread_id)
      const createdAtMs = parseUtcTimestampMs(row.created_at)
      const sequence = finiteNumber(row.sequence)
      if (createdAtMs !== undefined) {
        if (args.windowStartMs !== undefined && createdAtMs < args.windowStartMs) continue
        if (args.windowEndMs !== undefined && createdAtMs > args.windowEndMs) continue
      }
      messages.push({
        id,
        fromHandle: fromHandle.toLowerCase(),
        toHandle: toHandle.toLowerCase(),
        subject: typeof row.subject === 'string' ? row.subject : '',
        body: typeof row.body === 'string' ? row.body : '',
        ...(replyTo ? { replyTo } : {}),
        ...(threadId ? { threadId } : {}),
        ...(createdAtMs !== undefined ? { createdAtMs } : {}),
        ...(sequence !== undefined ? { sequence } : {})
      })
    }
    if (messages.length === 0) continue
    const handleSet = new Set(handles)
    const fromValidator = (message: ValidatorMessage): boolean => handleSet.has(message.fromHandle)
    const toValidator = (message: ValidatorMessage): boolean => handleSet.has(message.toHandle)
    const referencedByItem = (message: ValidatorMessage): boolean => {
      if (args.citedMessageIds.has(message.id.toLowerCase())) return true
      const text = `${message.subject}\n${message.body}`
      return messageReferencesItem(text, args.itemNumber, args.prNumbers, args.citedMessageIds)
    }
    const relevantIds = new Set<string>()
    const questions = messages.filter((message) => toValidator(message) && !fromValidator(message))
    const responsesByKey = new Map<string, ValidatorMessage[]>()
    for (const response of messages.filter(fromValidator)) {
      if (response.replyTo) {
        const list = responsesByKey.get(response.replyTo.toLowerCase()) ?? []
        list.push(response)
        responsesByKey.set(response.replyTo.toLowerCase(), list)
      }
      if (response.threadId) {
        const list = responsesByKey.get(response.threadId.toLowerCase()) ?? []
        list.push(response)
        responsesByKey.set(response.threadId.toLowerCase(), list)
      }
    }
    for (const question of questions) {
      const related = [
        ...(responsesByKey.get(question.id.toLowerCase()) ?? [])
      ].filter((response) => response.fromHandle === question.toHandle)
      const combined = [
        question.subject,
        question.body,
        ...related.flatMap((response) => [response.subject, response.body])
      ].join('\n')
      const cited =
        args.citedMessageIds.has(question.id.toLowerCase()) ||
        related.some((response) => args.citedMessageIds.has(response.id.toLowerCase()))
      const references =
        cited ||
        messageReferencesItem(combined, args.itemNumber, args.prNumbers, args.citedMessageIds)
      if (references || referencedByItem(question)) {
        relevantIds.add(question.id)
        for (const response of related) relevantIds.add(response.id)
      }
    }
    for (const message of messages) {
      if (referencedByItem(message)) relevantIds.add(message.id)
    }
    if (relevantIds.size === 0) continue
    const relevant = messages
      .filter((message) => relevantIds.has(message.id))
      .sort((a, b) => {
        const aMs = a.createdAtMs ?? Number.POSITIVE_INFINITY
        const bMs = b.createdAtMs ?? Number.POSITIVE_INFINITY
        if (aMs !== bMs) return aMs - bMs
        return (a.sequence ?? Number.POSITIVE_INFINITY) - (b.sequence ?? Number.POSITIVE_INFINITY)
      })
    const times = relevant
      .map((message) => message.createdAtMs)
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    const inbound = relevant.find((message) => toValidator(message) && !fromValidator(message))
    const firstMessage = inbound ?? relevant[0]
    const sourceSessionId = firstMessage ? handleSessionId(firstMessage.fromHandle) : undefined
    const opencodeActivity = readValidatorOpencodeActivity(
      args.opencodeDb,
      domain?.nativeIds ?? [],
      args.windowStartMs,
      args.windowEndMs
    )
    const allTimes = [...times]
    if (opencodeActivity.minMs !== undefined) allTimes.push(opencodeActivity.minMs)
    if (opencodeActivity.maxMs !== undefined) allTimes.push(opencodeActivity.maxMs)
    if (allTimes.length === 0) continue
    const startMs = Math.min(...allTimes)
    const endMs = Math.max(...allTimes)
    result.push({
      sessionId,
      ...(domain ? { domain } : {}),
      startMs,
      endMs,
      ...(firstMessage ? { messageId: firstMessage.id } : {}),
      ...(firstMessage?.subject ? { subject: firstMessage.subject } : {}),
      ...(sourceSessionId ? { sourceSessionId } : {})
    })
  }
  return result.sort((a, b) => (a.startMs ?? Number.POSITIVE_INFINITY) - (b.startMs ?? Number.POSITIVE_INFINITY))
}

function collectValidatorSessionIntervals(args: {
  orchDb: SqliteDatabase | null
  opencodeDb: SqliteDatabase | null
  domainRecords: ReadonlyMap<string, DomainRecordInfo>
  handoffs: readonly ItemInsightHandoff[]
  messagesById: ReadonlyMap<string, DelegationMessageRef>
  windowStartMs: number | undefined
  windowEndMs: number | undefined
}): { intervals: TimeInterval[]; participated: boolean } {
  const validatorHandoffs = args.handoffs.filter((handoff) =>
    isValidatorHandoff(handoff, args.domainRecords)
  )
  const intervals: TimeInterval[] = []
  for (const handoff of validatorHandoffs) {
    const sessionId = nonEmptyString(handoff.sessionId ?? handoff.chatId)
    const domain = sessionId ? args.domainRecords.get(sessionId.toLowerCase()) : undefined
    const handles = sessionId
      ? [`orca_session_id:${sessionId.toLowerCase()}`, sessionId.toLowerCase()]
      : []
    const messageActivity = readValidatorMessageActivity(
      args.orchDb,
      handles,
      args.windowStartMs,
      args.windowEndMs
    )
    const opencodeActivity = readValidatorOpencodeActivity(
      args.opencodeDb,
      domain?.nativeIds ?? [],
      args.windowStartMs,
      args.windowEndMs
    )
    const handoffMessage = handoff.messageId
      ? args.messagesById.get(handoff.messageId.trim().toLowerCase())
      : undefined
    const starts = [
      handoff.createdAtMs,
      handoffMessage?.createdAtMs,
      messageActivity.minMs,
      opencodeActivity.minMs
    ].filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    const ends = [messageActivity.maxMs, opencodeActivity.maxMs].filter(
      (value): value is number => typeof value === 'number' && Number.isFinite(value)
    )
    if (starts.length === 0 || ends.length === 0) continue
    const startMs = Math.min(...starts)
    const endMs = Math.max(...ends)
    if (endMs <= startMs) continue
    intervals.push({ startMs, endMs })
  }
  return { intervals, participated: validatorHandoffs.length > 0 }
}

function collectCiIntervals(events: readonly ItemInsightEventInput[]): TimeInterval[] {
  const linkedByAutomation = new Map<string, number>()
  const waitEndedById = new Map<string, number>()
  for (const event of events) {
    const kind = (event.kind ?? '').trim().toLowerCase()
    const data = parseJsonObject(event.data)
    const createdAtMs = event.createdAtMs
    if (kind === 'linked' && data) {
      const automations = Array.isArray(data.automations) ? data.automations : []
      for (const automation of automations) {
        if (!isRecord(automation)) continue
        const id = nonEmptyString(automation.id)
        if (!id) continue
        const name = nonEmptyString(automation.name) ?? ''
        const onList = Array.isArray(automation.on) ? automation.on : []
        const hasGithub = onList.some((entry) => {
          if (!isRecord(entry)) return false
          const source = nonEmptyString(entry.source)?.toLowerCase()
          const eventName = nonEmptyString(entry.event)?.toLowerCase()
          return source === 'github' || (eventName?.includes('ci') ?? false)
        })
        const ciName = /\bci\b/i.test(name)
        if (!hasGithub && !ciName) continue
        if (createdAtMs !== undefined && !linkedByAutomation.has(id)) {
          linkedByAutomation.set(id, createdAtMs)
        }
      }
      continue
    }
    if (kind === 'wait_ended' && data) {
      const id = nonEmptyString(data.id)
      if (!id) continue
      const ending = isRecord(data.ending) ? data.ending : undefined
      const endingAtMs = positiveMs(ending?.at)
      const endMs = endingAtMs ?? createdAtMs
      if (endMs !== undefined) waitEndedById.set(id, endMs)
    }
  }
  const intervals: TimeInterval[] = []
  for (const [automationId, startMs] of linkedByAutomation) {
    const endMs = waitEndedById.get(automationId)
    if (endMs === undefined || endMs <= startMs) continue
    intervals.push({ startMs, endMs })
  }
  return intervals
}

function resolveContextLimit(
  draft: WorkerDraft,
  provided: Map<string, number> | undefined,
  catalogLimits: Record<string, number>
): number | undefined {
  for (const key of draft.modelKeys) {
    const fromProvided = provided?.get(key)
    if (fromProvided !== undefined && Number.isFinite(fromProvided) && fromProvided > 0) {
      return fromProvided
    }
  }
  for (const key of draft.modelKeys) {
    const value = catalogLimits[key]
    if (value !== undefined && Number.isFinite(value) && value > 0) return value
  }
  return undefined
}

export {
  parseOpencodeSessionModel,
  isAntigravityProvider,
  isValidatorLaunchDirectory,
  isValidatorFolder,
  isValidatorIdentity,
  isValidatorSessionRecord,
  collectOpencodeTelemetry,
  collectAntigravityTelemetry,
  messageReferencesItem,
  collectValidatorIntervals,
  readValidatorMessageActivity,
  readValidatorOpencodeActivity,
  isValidatorHandoff,
  collectValidatorSessionIntervals,
  collectValidatorParticipations,
  collectCiIntervals,
  resolveContextLimit
}
