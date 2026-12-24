import { existsSync } from 'node:fs'
import type {
  ItemInsightLongRead,
  ItemInsightPrescribedSkill,
  ItemInsightReadSkill,
  ItemInsights,
  ItemInsightsInput,
  ItemInsightTime,
  ItemInsightTriage,
  ItemInsightWorker
} from '../types'
import { readAntigravityTranscript } from './antigravity-telemetry'
import { parseModelWithEffort } from './item-delegations'
import {
  buildSkillsComparison,
  classifyOpencodeReadPart,
  computeItemTimeBreakdown,
  extractPrescribedSkillsFromText,
  extractStageLabel,
  parseManifestoFromEvents,
  type ItemInsightEventInput,
  type TimeInterval
} from './item-insights-parser'
import { parseUtcTimestampMs, resolveLocalUsagePaths, type LocalUsageDbPaths } from './local-runtime'
import { readModelContextLimits } from './model-context'

interface SqliteStatement {
  all(...params: unknown[]): unknown[]
  get(...params: unknown[]): unknown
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

export interface ItemInsightsReadOptions {
  paths?: Partial<LocalUsageDbPaths>
  nowMs?: number
  contextLimits?: Map<string, number>
  homedir?: string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  orcaDataDir?: string
  antigravitySessionsDir?: string
}

interface DomainRecordInfo {
  sessionId: string
  provider?: string
  modelRaw?: string
  effort?: string
  nativeIds: string[]
  launchDirectory?: string
}

interface DispatchCandidate {
  dispatchId: string
  source: ItemInsightWorker['source']
}

interface WorkerDraft {
  dispatchId: string
  source: ItemInsightWorker['source']
  taskId?: string
  stageLabel?: string
  title?: string
  model?: string
  effort?: string
  status?: string
  startedAtMs?: number
  completedAtMs?: number
  durationMs?: number
  peakContextTokens?: number
  tokensTotal?: number
  modelKeys: string[]
  contextAlert: boolean
}

interface ValidatorMessage {
  id: string
  fromHandle: string
  toHandle: string
  subject: string
  body: string
  replyTo?: string
  threadId?: string
  createdAtMs?: number
  sequence?: number
}

const CONTEXT_ALERT_TOKENS = 300_000
const MAX_ITEM_WORKERS = 32
const MAX_SKILL_READS = 40
const MAX_LONG_READS = 20
const MAX_PATH_CHARS = 140
const OPENCODE_PART_LIMIT = 500
const OPENCODE_MESSAGE_LIMIT = 2000
const OPENCODE_SESSION_LIMIT = 24
const SQLITE_TIMEOUT_MS = 1500
const WINDOW_PAD_MS = 5_000

class UnavailableCollector {
  private readonly seen = new Set<string>()
  private readonly values: string[] = []

  add(token: string): void {
    if (!token || this.seen.has(token)) return
    this.seen.add(token)
    this.values.push(token)
  }

  list(): string[] {
    return [...this.values]
  }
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

function positiveMs(value: unknown): number | undefined {
  const ms = finiteNumber(value)
  return ms !== undefined && ms > 0 ? ms : undefined
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return value
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return value
  }
}

function parseJsonObject(value: unknown): Record<string, unknown> | undefined {
  const parsed = parseMaybeJson(value)
  return isRecord(parsed) ? parsed : undefined
}

function truncateText(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

function shortenPath(value: string): string {
  if (value.length <= MAX_PATH_CHARS) return value
  return `...${value.slice(-(MAX_PATH_CHARS - 3))}`
}

function normalizeSessionKey(value: unknown): string | undefined {
  const raw = nonEmptyString(value)
  if (!raw) return undefined
  return raw
    .replace(/^orca_session_id:/i, '')
    .trim()
    .toLowerCase()
}

function normalizeDispatchId(value: unknown): string | undefined {
  const raw = nonEmptyString(value)
  if (!raw) return undefined
  return raw
    .replace(/^dispatch:/i, '')
    .replace(/[.,;:)\]]+$/g, '')
    .trim()
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size))
  return chunks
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
    return new sqlite.DatabaseSync(file, { readOnly: true, timeout: SQLITE_TIMEOUT_MS })
  } catch {
    return null
  }
}

function closeQuietly(db: SqliteDatabase | null): void {
  if (!db) return
  try {
    db.close()
  } catch {}
}

function queryRows<T>(db: SqliteDatabase | null, sql: string, params: unknown[] = []): T[] {
  if (!db) return []
  try {
    return db.prepare(sql).all(...params) as T[]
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

function selectColumnsSql(db: SqliteDatabase | null, table: string, columns: readonly string[]): string | null {
  const available = tableColumns(db, table)
  if (available.size === 0) return null
  return columns
    .map((column) => (available.has(column.toLowerCase()) ? column : `NULL AS ${column}`))
    .join(', ')
}

function queryFirst(
  db: SqliteDatabase | null,
  table: string,
  columns: readonly string[],
  where: string,
  params: unknown[]
): Record<string, unknown> | undefined {
  const selected = selectColumnsSql(db, table, columns)
  if (!selected) return undefined
  const rows = queryRows<Record<string, unknown>>(
    db,
    `SELECT ${selected} FROM ${table} WHERE ${where} LIMIT 1`,
    params
  )
  return rows[0]
}

function buildBaseInsights(input: ItemInsightsInput, nowMs: number): ItemInsights {
  const itemNumber =
    typeof input?.itemNumber === 'number' && Number.isFinite(input.itemNumber)
      ? Math.trunc(input.itemNumber)
      : 0
  return {
    itemNumber,
    found: false,
    generatedAtMs: nowMs,
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: {
      buckets: [
        { key: 'workers', intervalCount: 0, unavailable: true },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', intervalCount: 0, unavailable: true }
      ],
      overlapsResolvedByUnion: false
    }
  }
}

function parseDomainRecords(db: SqliteDatabase | null): Map<string, DomainRecordInfo> {
  const map = new Map<string, DomainRecordInfo>()
  const rows = queryRows<{ session_id?: unknown; record_json?: unknown }>(
    db,
    'SELECT session_id, record_json FROM agent_session_records'
  )
  for (const row of rows) {
    const sessionId = nonEmptyString(row.session_id)
    if (!sessionId) continue
    const parsed = parseJsonObject(row.record_json)
    if (!parsed) continue
    const location = isRecord(parsed.location) ? parsed.location : undefined
    const options = isRecord(parsed.options) ? parsed.options : undefined
    const provider = nonEmptyString(parsed.provider)
    const modelRaw = nonEmptyString(options?.model)
    const effort = nonEmptyString(options?.effort)
    const launchDirectory =
      nonEmptyString(location?.launchDirectory) ?? nonEmptyString(parsed.launchDirectory)
    const nativeIds: string[] = []
    const chain = parsed.providerHandleChain
    if (Array.isArray(chain)) {
      for (const entry of chain) {
        if (!isRecord(entry) || !isRecord(entry.handle)) continue
        const handle = entry.handle
        const nativeId =
          nonEmptyString(handle.nativeId) ??
          nonEmptyString(handle.sessionId) ??
          nonEmptyString(handle.threadId)
        if (nativeId && !nativeIds.includes(nativeId)) nativeIds.push(nativeId)
      }
    }
    map.set(sessionId.toLowerCase(), {
      sessionId,
      ...(provider ? { provider } : {}),
      ...(modelRaw ? { modelRaw } : {}),
      ...(effort ? { effort } : {}),
      nativeIds,
      ...(launchDirectory ? { launchDirectory } : {})
    })
  }
  return map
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

function collectNestedStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 5 || out.length >= 120) return
  if (typeof value === 'string') {
    out.push(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectNestedStrings(item, out, depth + 1)
    return
  }
  if (!isRecord(value)) return
  for (const entry of Object.values(value)) collectNestedStrings(entry, out, depth + 1)
}

function extractEventRefs(events: readonly ItemInsightEventInput[]): {
  dispatchIds: string[]
  messageIds: Set<string>
} {
  const dispatchIds: string[] = []
  const messageIds = new Set<string>()
  const strings: string[] = []
  for (const event of events) collectNestedStrings(event.data, strings)
  for (const text of strings) {
    for (const match of text.matchAll(/\bctx_[a-f0-9]+\b/gi)) {
      const id = match[0].toLowerCase()
      if (!dispatchIds.includes(id)) dispatchIds.push(id)
    }
    for (const match of text.matchAll(/\bmsg_[a-z0-9]+\b/gi)) {
      messageIds.add(match[0].toLowerCase())
    }
  }
  return { dispatchIds, messageIds }
}

function parsePrNumber(ref: string): string | undefined {
  const pull = /\/pull\/(\d+)/i.exec(ref)
  if (pull) return pull[1]
  const hash = /#\s*(\d+)\s*$/.exec(ref.trim())
  if (hash) return hash[1]
  const plain = /^(\d+)$/.exec(ref.trim())
  return plain ? plain[1] : undefined
}

function readTaskRows(
  orchDb: SqliteDatabase | null,
  taskIds: readonly string[]
): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>()
  if (taskIds.length === 0) return map
  const selected = selectColumnsSql(orchDb, 'tasks', [
    'id',
    'task_title',
    'display_name',
    'spec',
    'status',
    'created_at',
    'completed_at'
  ])
  if (!selected) return map
  const placeholders = taskIds.map(() => '?').join(', ')
  const rows = queryRows<Record<string, unknown>>(
    orchDb,
    `SELECT ${selected} FROM tasks WHERE id IN (${placeholders})`,
    [...taskIds]
  )
  for (const row of rows) {
    const id = nonEmptyString(row.id)
    if (id) map.set(id, row)
  }
  return map
}

function readFactsRows(
  orchDb: SqliteDatabase | null,
  dispatchIds: readonly string[]
): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>()
  if (dispatchIds.length === 0) return map
  const selected = selectColumnsSql(orchDb, 'worker_dock_facts', ['dispatch_id', 'state', 'model'])
  if (!selected) return map
  const placeholders = dispatchIds.map(() => '?').join(', ')
  const rows = queryRows<Record<string, unknown>>(
    orchDb,
    `SELECT ${selected} FROM worker_dock_facts WHERE dispatch_id IN (${placeholders})`,
    [...dispatchIds]
  )
  for (const row of rows) {
    const id = nonEmptyString(row.dispatch_id)
    if (id) map.set(id, row)
  }
  return map
}

function lookupContextMapFor(
  orchDb: SqliteDatabase | null,
  candidates: readonly DispatchCandidate[],
  originRows: readonly Record<string, unknown>[]
): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>()
  for (const row of originRows) {
    const id = nonEmptyString(row.id)
    if (id) map.set(id, row)
  }
  const missing = candidates.map((c) => c.dispatchId).filter((id) => !map.has(id))
  const uniqueMissing = [...new Set(missing)]
  if (uniqueMissing.length === 0) return map
  const columns = [
    'id',
    'task_id',
    'assignee_handle',
    'assignee_orca_session_id',
    'creator_orca_session_id',
    'status',
    'dispatched_at',
    'completed_at',
    'created_at',
    'origin_ref',
    'for_message_id',
    'progress_note'
  ]
  const selected = selectColumnsSql(orchDb, 'dispatch_contexts', columns)
  if (!selected) return map
  for (const chunk of chunkArray(uniqueMissing, 50)) {
    const placeholders = chunk.map(() => '?').join(', ')
    const rows = queryRows<Record<string, unknown>>(
      orchDb,
      `SELECT ${selected} FROM dispatch_contexts WHERE id IN (${placeholders})`,
      chunk
    )
    for (const row of rows) {
      const id = nonEmptyString(row.id)
      if (id) map.set(id, row)
    }
  }
  return map
}

function dedupePrescribedSkills(
  entries: readonly ItemInsightPrescribedSkill[]
): ItemInsightPrescribedSkill[] {
  const result: ItemInsightPrescribedSkill[] = []
  const seen = new Map<string, ItemInsightPrescribedSkill>()
  for (const entry of entries) {
    const name = entry.name.trim().replace(/^['"`*]+|['"`*.,;:]+$/g, '')
    if (!name) continue
    const key = `${entry.source}:${name.toLowerCase()}`
    const existing = seen.get(key)
    if (existing) {
      if (entry.path && !existing.path) existing.path = entry.path
      continue
    }
    const copy: ItemInsightPrescribedSkill = {
      name,
      ...(entry.path ? { path: entry.path } : {}),
      source: entry.source
    }
    seen.set(key, copy)
    result.push(copy)
    if (result.length >= 48) break
  }
  return result
}

function dedupeReadSkills(entries: readonly ItemInsightReadSkill[]): ItemInsightReadSkill[] {
  const result: ItemInsightReadSkill[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    const key = `${entry.sessionId}\u0000${entry.readAtMs ?? ''}\u0000${entry.sourceTool}\u0000${entry.path}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({
      sessionId: entry.sessionId,
      ...(entry.dispatchId ? { dispatchId: entry.dispatchId } : {}),
      name: truncateText(entry.name, 64),
      path: shortenPath(entry.path),
      ...(entry.readAtMs !== undefined ? { readAtMs: entry.readAtMs } : {}),
      outputBytes: entry.outputBytes,
      truncated50k: entry.truncated50k,
      partial: entry.partial,
      sourceTool: entry.sourceTool
    })
    if (result.length >= MAX_SKILL_READS) break
  }
  return result
}

function dedupeLongReads(entries: readonly ItemInsightLongRead[]): ItemInsightLongRead[] {
  const result: ItemInsightLongRead[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    const key = `${entry.sessionId}\u0000${entry.readAtMs ?? ''}\u0000${entry.path}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({
      sessionId: entry.sessionId,
      ...(entry.dispatchId ? { dispatchId: entry.dispatchId } : {}),
      path: shortenPath(entry.path),
      outputBytes: entry.outputBytes,
      truncated50k: entry.truncated50k,
      ...(entry.readAtMs !== undefined ? { readAtMs: entry.readAtMs } : {})
    })
    if (result.length >= MAX_LONG_READS) break
  }
  return result
}

function collectOpencodeTelemetry(
  opencodeDb: SqliteDatabase | null,
  nativeIds: readonly string[],
  dispatchId: string,
  windowStartMs: number,
  windowEndMs: number,
  readSkills: ItemInsightReadSkill[],
  longReads: ItemInsightLongRead[]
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
    const total = finiteNumber(tokens?.total)
    if (total === undefined || total < 0) continue
    hasTokens = true
    tokensTotal += total
    if (peak === undefined || total > peak) peak = total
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
    if (classified.readSkill) readSkills.push(classified.readSkill)
    if (classified.longRead) longReads.push(classified.longRead)
  }
  return result
}

function collectAntigravityTelemetry(
  nativeIds: readonly string[],
  options: ItemInsightsReadOptions,
  nowMs: number,
  windowStartMs: number | undefined,
  windowEndMs: number | undefined
): { peakContextTokens?: number; tokensTotal?: number } {
  let peak: number | undefined
  let totalSum = 0
  let hasRounds = false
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
    for (const round of transcript.rounds) {
      const atMs = finiteNumber(round.atMs)
      if (atMs === undefined) continue
      if (windowStartMs !== undefined && atMs < windowStartMs - WINDOW_PAD_MS) continue
      if (windowEndMs !== undefined && atMs > windowEndMs + WINDOW_PAD_MS) continue
      const total = (round.input ?? 0) + (round.cacheRead ?? 0) + (round.output ?? 0)
      if (!Number.isFinite(total) || total <= 0) continue
      hasRounds = true
      totalSum += total
      if (peak === undefined || total > peak) peak = total
    }
  }
  if (!hasRounds) return {}
  return {
    ...(peak !== undefined ? { peakContextTokens: peak } : {}),
    tokensTotal: totalSum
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
    if (isValidatorLaunchDirectory(info.launchDirectory)) {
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
  if (!selected) return []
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
  const questionRows = queryRows<Record<string, unknown>>(
    orchDb,
    `SELECT ${selected} FROM messages WHERE type = 'question' AND LOWER(to_handle) IN (${placeholders})`,
    handles
  )
  const responseRows = queryRows<Record<string, unknown>>(
    orchDb,
    `SELECT ${selected} FROM messages WHERE LOWER(from_handle) IN (${placeholders})`,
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

export async function readItemInsights(
  input: ItemInsightsInput,
  options: ItemInsightsReadOptions = {}
): Promise<ItemInsights> {
  const nowMs =
    typeof options.nowMs === 'number' && Number.isFinite(options.nowMs) ? options.nowMs : Date.now()
  const base = buildBaseInsights(input, nowMs)
  const itemNumber = base.itemNumber
  if (!Number.isInteger(itemNumber) || itemNumber <= 0) {
    return { ...base, error: 'itemNumber inválido' }
  }
  try {
    const sqlite = await loadSqliteModule()
    if (!sqlite) return { ...base, unavailable: ['sqlite'] }
    const paths = resolveLocalUsagePaths({
      ...(options.homedir ? { homedir: options.homedir } : {}),
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.env ? { env: options.env } : {}),
      ...(options.orcaDataDir ? { orcaDataDir: options.orcaDataDir } : {}),
      ...(options.paths ? { paths: options.paths } : {})
    })
    const unavailable = new UnavailableCollector()
    const botItemsDb = openReadOnly(sqlite, paths.botItemsDb)
    if (!botItemsDb) unavailable.add('bot-items-db')
    const orchDb = openReadOnly(sqlite, paths.orchestrationDb)
    if (!orchDb) unavailable.add('orchestration-db')
    const domainDb = openReadOnly(sqlite, paths.agentSessionDomainDb)
    if (!domainDb) unavailable.add('agent-session-db')
    const opencodeDb = openReadOnly(sqlite, paths.opencodeDb)
    if (!opencodeDb) unavailable.add('opencode-db')
    try {
      return collectItemInsights({
        input,
        itemNumber,
        nowMs,
        options,
        unavailable,
        botItemsDb,
        orchDb,
        domainDb,
        opencodeDb,
        base
      })
    } catch (error) {
      return {
        ...base,
        ...(unavailable.list().length > 0 ? { unavailable: unavailable.list() } : {}),
        error: error instanceof Error ? error.message : String(error)
      }
    } finally {
      closeQuietly(opencodeDb)
      closeQuietly(domainDb)
      closeQuietly(orchDb)
      closeQuietly(botItemsDb)
    }
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : String(error) }
  }
}

function collectItemInsights(ctx: {
  input: ItemInsightsInput
  itemNumber: number
  nowMs: number
  options: ItemInsightsReadOptions
  unavailable: UnavailableCollector
  botItemsDb: SqliteDatabase | null
  orchDb: SqliteDatabase | null
  domainDb: SqliteDatabase | null
  opencodeDb: SqliteDatabase | null
  base: ItemInsights
}): ItemInsights {
  const {
    input,
    itemNumber,
    nowMs,
    options,
    unavailable,
    botItemsDb,
    orchDb,
    domainDb,
    opencodeDb,
    base
  } = ctx
  const itemRow = queryFirst(
    botItemsDb,
    'items',
    [
      'uid',
      'number',
      'owner_bot_id',
      'chat_id',
      'title',
      'description',
      'done_means',
      'status',
      'created_at',
      'updated_at',
      'closed_at',
      'last_activity_at'
    ],
    'number = ?',
    [itemNumber]
  )
  const uid = nonEmptyString(itemRow?.uid)
  if (!uid) {
    return {
      ...base,
      ...(unavailable.list().length > 0 ? { unavailable: unavailable.list() } : {})
    }
  }
  const windowStartMs =
    positiveMs(itemRow?.created_at) ??
    positiveMs(itemRow?.updated_at) ??
    parseUtcTimestampMs(itemRow?.created_at)
  const windowEndMs =
    positiveMs(itemRow?.closed_at) ??
    positiveMs(itemRow?.last_activity_at) ??
    positiveMs(itemRow?.updated_at) ??
    nowMs

  const linkRows = queryRows<{ kind?: unknown; ref?: unknown }>(
    botItemsDb,
    'SELECT kind, ref FROM item_links WHERE item_uid = ?',
    [uid]
  )
  const dispatchLinks: string[] = []
  const prNumbers: string[] = []
  for (const row of linkRows) {
    const kind = (nonEmptyString(row.kind) ?? '').toLowerCase()
    const ref = nonEmptyString(row.ref)
    if (!ref) continue
    if (kind === 'dispatch') {
      const dispatchId = normalizeDispatchId(ref)
      if (dispatchId) dispatchLinks.push(dispatchId)
    } else if (kind === 'pr') {
      const prNumber = parsePrNumber(ref)
      if (prNumber && !prNumbers.includes(prNumber)) prNumbers.push(prNumber)
    }
  }

  const rawEventRows = queryRows<{
    id?: unknown
    kind?: unknown
    data?: unknown
    created_at?: unknown
  }>(
    botItemsDb,
    'SELECT id, kind, data, created_at FROM item_events WHERE item_uid = ? ORDER BY created_at ASC, id ASC',
    [uid]
  )
  const events: ItemInsightEventInput[] = rawEventRows.map((row) => ({
    ...(finiteNumber(row.id) !== undefined ? { id: finiteNumber(row.id) } : {}),
    ...(nonEmptyString(row.kind) ? { kind: nonEmptyString(row.kind) } : {}),
    ...(row.data !== undefined ? { data: parseMaybeJson(row.data) } : {}),
    ...(finiteNumber(row.created_at) !== undefined
      ? { createdAtMs: finiteNumber(row.created_at) }
      : {})
  }))

  const eventRefs = extractEventRefs(events)
  const candidates = new Map<string, DispatchCandidate>()
  const addCandidate = (rawId: unknown, source: DispatchCandidate['source']): void => {
    const dispatchId = normalizeDispatchId(rawId)
    if (!dispatchId) return
    const key = dispatchId.toLowerCase()
    if (!candidates.has(key)) candidates.set(key, { dispatchId, source })
  }
  for (const dispatchId of dispatchLinks) addCandidate(dispatchId, 'item-link')
  const contextColumns = [
    'id',
    'task_id',
    'assignee_handle',
    'assignee_orca_session_id',
    'creator_orca_session_id',
    'status',
    'dispatched_at',
    'completed_at',
    'created_at',
    'origin_ref',
    'for_message_id',
    'progress_note'
  ]
  const originSelected = selectColumnsSql(orchDb, 'dispatch_contexts', contextColumns)
  const originRows = originSelected
    ? queryRows<Record<string, unknown>>(
        orchDb,
        `SELECT ${originSelected} FROM dispatch_contexts WHERE origin_ref = ?`,
        [`bot-item:${uid}`]
      )
    : []
  for (const row of originRows) {
    const id = normalizeDispatchId(row.id)
    if (id) addCandidate(id, 'origin-ref')
  }
  for (const refId of eventRefs.dispatchIds) addCandidate(refId, 'event-ref')
  for (const refId of Array.isArray(input.linkedDispatches) ? input.linkedDispatches : []) {
    addCandidate(refId, 'input')
  }

  const candidateList = [...candidates.values()]
  const contextsById = lookupContextMapFor(orchDb, candidateList, originRows)
  const orderedCandidates = candidateList
    .slice()
    .sort((a, b) => {
      const aCtx = contextsById.get(a.dispatchId)
      const bCtx = contextsById.get(b.dispatchId)
      const aMs =
        parseUtcTimestampMs(aCtx?.dispatched_at) ??
        parseUtcTimestampMs(aCtx?.created_at) ??
        Number.POSITIVE_INFINITY
      const bMs =
        parseUtcTimestampMs(bCtx?.dispatched_at) ??
        parseUtcTimestampMs(bCtx?.created_at) ??
        Number.POSITIVE_INFINITY
      if (aMs !== bMs) return aMs - bMs
      return a.dispatchId.localeCompare(b.dispatchId)
    })
    .slice(0, MAX_ITEM_WORKERS)
  const taskIds = [
    ...new Set(
      orderedCandidates
        .map((candidate) => nonEmptyString(contextsById.get(candidate.dispatchId)?.task_id))
        .filter((id): id is string => Boolean(id))
    )
  ]
  const tasksById = readTaskRows(orchDb, taskIds)
  const factsById = readFactsRows(
    orchDb,
    orderedCandidates.map((candidate) => candidate.dispatchId)
  )
  const domainRecords = parseDomainRecords(domainDb)
  const readSkills: ItemInsightReadSkill[] = []
  const longReads: ItemInsightLongRead[] = []
  const prescribedEntries: ItemInsightPrescribedSkill[] = []
  const drafts: WorkerDraft[] = []

  for (const candidate of orderedCandidates) {
    const dispatchId = candidate.dispatchId
    const context = contextsById.get(dispatchId)
    const taskId = nonEmptyString(context?.task_id)
    const task = taskId ? tasksById.get(taskId) : undefined
    const facts = factsById.get(dispatchId)
    const sessionId = normalizeSessionKey(context?.assignee_orca_session_id)
    const domain = sessionId ? domainRecords.get(sessionId) : undefined
    const taskTitle =
      nonEmptyString(task?.task_title) ?? nonEmptyString(task?.display_name) ?? undefined
    const spec = nonEmptyString(task?.spec) ?? ''
    const stageLabel = extractStageLabel(taskTitle, spec)
    if (spec) prescribedEntries.push(...extractPrescribedSkillsFromText(spec, 'task-spec'))
    const startedAtMs =
      parseUtcTimestampMs(context?.dispatched_at) ??
      parseUtcTimestampMs(task?.created_at) ??
      parseUtcTimestampMs(context?.created_at)
    const completedAtMs =
      parseUtcTimestampMs(context?.completed_at) ?? parseUtcTimestampMs(task?.completed_at)
    const durationMs =
      startedAtMs !== undefined &&
      completedAtMs !== undefined &&
      completedAtMs >= startedAtMs
        ? completedAtMs - startedAtMs
        : undefined
    const factsParsed = parseModelWithEffort(nonEmptyString(facts?.model))
    const domainParsed = parseModelWithEffort(domain?.modelRaw)
    let model = factsParsed.model ?? domainParsed.model
    let effort = factsParsed.effort ?? domainParsed.effort ?? domain?.effort
    const modelKeys: string[] = []
    const pushModelKey = (value: string | undefined): void => {
      const key = value?.trim()
      if (key && !modelKeys.includes(key)) modelKeys.push(key)
    }
    pushModelKey(nonEmptyString(facts?.model))
    pushModelKey(domain?.modelRaw)
    pushModelKey(model)
    pushModelKey(model && effort ? `${model}#${effort}` : undefined)
    let peakContextTokens: number | undefined
    let tokensTotal: number | undefined
    const nativeIds = domain?.nativeIds ?? []
    const provider = domain?.provider
    if (isAntigravityProvider(provider)) {
      unavailable.add('antigravity-skills')
      const telemetry = collectAntigravityTelemetry(
        nativeIds,
        options,
        nowMs,
        windowStartMs,
        windowEndMs
      )
      if (telemetry.peakContextTokens !== undefined) peakContextTokens = telemetry.peakContextTokens
      if (telemetry.tokensTotal !== undefined) tokensTotal = telemetry.tokensTotal
    } else if (nativeIds.length > 0 && opencodeDb) {
      const openWindowStart = Math.max(0, (startedAtMs ?? windowStartMs ?? nowMs) - WINDOW_PAD_MS)
      const openWindowEnd = Math.max(
        openWindowStart,
        completedAtMs !== undefined ? completedAtMs + WINDOW_PAD_MS : nowMs
      )
      const telemetry = collectOpencodeTelemetry(
        opencodeDb,
        nativeIds,
        dispatchId,
        openWindowStart,
        openWindowEnd,
        readSkills,
        longReads
      )
      if (!model && telemetry.model) model = telemetry.model
      if (!effort && telemetry.effort) effort = telemetry.effort
      if (telemetry.model) pushModelKey(telemetry.model)
      pushModelKey(model)
      pushModelKey(model && effort ? `${model}#${effort}` : undefined)
      if (telemetry.peakContextTokens !== undefined) {
        peakContextTokens = telemetry.peakContextTokens
      }
      if (telemetry.tokensTotal !== undefined) tokensTotal = telemetry.tokensTotal
    }
    const status =
      nonEmptyString(context?.status) ?? nonEmptyString(facts?.state) ?? undefined
    const contextAlert =
      peakContextTokens !== undefined && peakContextTokens > CONTEXT_ALERT_TOKENS
    drafts.push({
      dispatchId,
      source: candidate.source,
      ...(taskId ? { taskId } : {}),
      ...(stageLabel ? { stageLabel } : {}),
      ...(taskTitle ? { title: truncateText(taskTitle, 180) } : {}),
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {}),
      ...(status ? { status: truncateText(status, 80) } : {}),
      ...(startedAtMs !== undefined ? { startedAtMs } : {}),
      ...(completedAtMs !== undefined ? { completedAtMs } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(peakContextTokens !== undefined ? { peakContextTokens } : {}),
      ...(tokensTotal !== undefined ? { tokensTotal } : {}),
      modelKeys,
      contextAlert
    })
  }

  const uniqueModelKeys: string[] = []
  for (const draft of drafts) {
    for (const key of draft.modelKeys) {
      if (key && !uniqueModelKeys.includes(key)) uniqueModelKeys.push(key)
    }
  }
  let catalogLimits: Record<string, number> = {}
  if (uniqueModelKeys.length > 0) {
    try {
      catalogLimits = readModelContextLimits(uniqueModelKeys, {
        ...(options.homedir ? { homedir: options.homedir } : {}),
        ...(options.env ? { env: options.env } : {})
      })
    } catch {
      catalogLimits = {}
    }
  }
  const workers: ItemInsightWorker[] = drafts.map((draft) => {
    const contextLimit = resolveContextLimit(draft, options.contextLimits, catalogLimits)
    return {
      dispatchId: draft.dispatchId,
      ...(draft.taskId ? { taskId: draft.taskId } : {}),
      ...(draft.stageLabel ? { stageLabel: draft.stageLabel } : {}),
      ...(draft.title ? { title: draft.title } : {}),
      ...(draft.model ? { model: draft.model } : {}),
      ...(draft.effort ? { effort: draft.effort } : {}),
      ...(draft.status ? { status: draft.status } : {}),
      ...(draft.startedAtMs !== undefined ? { startedAtMs: draft.startedAtMs } : {}),
      ...(draft.completedAtMs !== undefined ? { completedAtMs: draft.completedAtMs } : {}),
      ...(draft.durationMs !== undefined ? { durationMs: draft.durationMs } : {}),
      ...(draft.peakContextTokens !== undefined
        ? { peakContextTokens: draft.peakContextTokens }
        : {}),
      ...(contextLimit !== undefined ? { contextLimit } : {}),
      contextAlert: draft.contextAlert,
      ...(draft.tokensTotal !== undefined ? { tokensTotal: draft.tokensTotal } : {}),
      source: draft.source
    }
  })

  const triage: ItemInsightTriage = parseManifestoFromEvents(events)
  if (!triage.found) unavailable.add('manifesto')
  for (const stage of triage.stages) {
    for (const skillName of stage.skillsPrescribed) {
      prescribedEntries.push({ name: skillName, source: 'manifesto' })
    }
  }
  const prescribed = dedupePrescribedSkills(prescribedEntries)
  const read = dedupeReadSkills(readSkills)
  const longReadList = dedupeLongReads(longReads)
  const comparison = buildSkillsComparison(prescribed, read)

  const validatorIntervals = collectValidatorIntervals(
    orchDb,
    domainRecords,
    itemNumber,
    prNumbers,
    eventRefs.messageIds
  )
  if (validatorIntervals.length === 0) unavailable.add('validator')
  const ciIntervals = collectCiIntervals(events)
  if (ciIntervals.length === 0) unavailable.add('ci')

  const workerIntervals: TimeInterval[] = drafts
    .filter(
      (draft) =>
        draft.startedAtMs !== undefined &&
        draft.completedAtMs !== undefined &&
        draft.completedAtMs > draft.startedAtMs
    )
    .map((draft) => ({
      startMs: draft.startedAtMs as number,
      endMs: draft.completedAtMs as number
    }))
  const timeComputed: ItemInsightTime = computeItemTimeBreakdown({
    windowStartMs,
    windowEndMs,
    workerIntervals,
    validatorIntervals,
    ciIntervals
  })
  const validatorBucket = timeComputed.buckets.find((bucket) => bucket.key === 'validator')
  if (validatorBucket?.unavailable) unavailable.add('validator')
  const ciBucket = timeComputed.buckets.find((bucket) => bucket.key === 'ci')
  if (ciBucket?.unavailable) unavailable.add('ci')

  const unavailableList = unavailable.list()
  return {
    itemNumber,
    found: true,
    generatedAtMs: nowMs,
    ...(unavailableList.length > 0 ? { unavailable: unavailableList } : {}),
    workers: {
      total: workers.length,
      highContextCount: workers.filter((worker) => worker.contextAlert).length,
      items: workers
    },
    triage,
    skills: {
      prescribed,
      read,
      comparison,
      longReads: longReadList
    },
    time: timeComputed
  }
}
