import { existsSync, readdirSync, readFileSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type {
  ItemInsightBotIdentity,
  ItemInsightFlow,
  ItemInsightHandoff,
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
import {
  contextReferencesOtherItem,
  createItemDelegationResolver,
  extractDelegationRefs,
  MAX_DELEGATION_DEPTH,
  normalizeDelegationSessionId,
  parseModelWithEffort,
  type DelegationContextRef,
  type DelegationEdgeRef,
  type DelegationMessageRef,
  type ResolvedDelegatedSession
} from './item-delegations'
import {
  cleanItemInsightTaskTitle,
  buildSkillsComparison,
  classifyOpencodeReadPart,
  computeItemTimeBreakdown,
  consolidateLongReads,
  countDetectedStages,
  countWorkerWaves,
  extractItemStatusTransitions,
  extractPrescribedSkillsFromText,
  extractStageLabel,
  parseManifestoFromEvents,
  type ItemInsightEventInput,
  type TimeInterval
} from './item-insights-parser'
import {
  extractBotFolderFromPath,
  findBotByIdentity,
  matchBotByExactToken,
  resolveHandoffTargetBot
} from './item-flow'
import { parseUtcTimestampMs, resolveLocalUsagePaths, type LocalUsageDbPaths } from './local-runtime'
import { readModelContextLimits } from './model-context'
import { resolvePrChecksDisplay } from './pr-ci-filters'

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
  /** Bots existentes (sobrepõe a leitura local de `~/.orca/bots` quando informado). */
  bots?: readonly ItemInsightBotIdentity[]
  /** Mapa sessão -> bot (`snapshot.sessionBots`) para resolver chats de handoff. */
  sessionBots?: Record<string, { botId?: string; botName?: string }>
  /** Raiz alternativa dos bots (`<raiz>/<pasta>/bot.json`); padrão `~/.orca/bots`. */
  botsRoot?: string
}

/** Entrada do leitor com sinais opcionais do item/PR já resolvidos pelo snapshot. */
export interface ItemInsightsReaderInput extends ItemInsightsInput {
  status?: string
  linkedPrState?: string
  linkedPrChecks?: string
  prState?: string
  prChecks?: string
}

interface DomainRecordInfo {
  sessionId: string
  provider?: string
  modelRaw?: string
  effort?: string
  nativeIds: string[]
  launchDirectory?: string
  workspaceId?: string
  botId?: string
  botName?: string
  botFolder?: string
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
  cleanTitle?: string
  sessionId?: string
  creatorSessionId?: string
  workspaceId?: string
  model?: string
  effort?: string
  status?: string
  startedAtMs?: number
  completedAtMs?: number
  durationMs?: number
  inProgress?: boolean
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

const CLOSED_ITEM_STATUSES = new Set([
  'done',
  'completed',
  'closed',
  'canceled',
  'cancelled',
  'concluído',
  'concluido'
])

function isClosedItemStatus(value: unknown): boolean {
  const clean = nonEmptyString(value)?.toLowerCase()
  if (!clean) return false
  return CLOSED_ITEM_STATUSES.has(clean.replace(/[\s-]+/g, '_'))
}

function readPrSignals(
  input: ItemInsightsReaderInput,
  itemRow: Record<string, unknown> | undefined
): { state?: string; checks?: string } {
  const record = isRecord(input) ? (input as Record<string, unknown>) : {}
  const row = itemRow ?? {}
  const state =
    nonEmptyString(record.linkedPrState) ??
    nonEmptyString(record.prState) ??
    nonEmptyString(row.linked_pr_state) ??
    nonEmptyString(row.linkedPrState)
  const checks =
    nonEmptyString(record.linkedPrChecks) ??
    nonEmptyString(record.prChecks) ??
    nonEmptyString(row.linked_pr_checks) ??
    nonEmptyString(row.linkedPrChecks)
  return {
    ...(state ? { state } : {}),
    ...(checks ? { checks } : {})
  }
}

function eventsShowPrMerged(events: readonly ItemInsightEventInput[]): boolean {
  for (const event of events) {
    if ((event.kind ?? '').trim().toLowerCase() !== 'wait_ended') continue
    const data = parseMaybeJson(event.data)
    if (!isRecord(data)) continue
    const ending = isRecord(data.ending) ? data.ending : undefined
    const endingEvent = isRecord(ending?.event) ? ending.event : undefined
    const name = nonEmptyString(endingEvent?.event)?.toLowerCase()
    if (name === 'pr_merged' || name === 'merged') return true
  }
  return false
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
    handoffs: [],
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 0,
      detectedWorkersCount: 0,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: {
      buckets: [
        { key: 'workers', intervalCount: 0, unavailable: true },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', intervalCount: 0, unavailable: true }
      ],
      overlapsResolvedByUnion: false,
      pendingPhases: ['workers', 'validator', 'ci']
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
      nonEmptyString(location?.launchDirectory) ??
      nonEmptyString(location?.cwd) ??
      nonEmptyString(location?.directory) ??
      nonEmptyString(parsed.launchDirectory) ??
      nonEmptyString(parsed.cwd) ??
      nonEmptyString(parsed.directory)
    const workspaceId =
      nonEmptyString(parsed.workspaceId) ??
      nonEmptyString(parsed.worktreeId) ??
      nonEmptyString(location?.workspaceId) ??
      nonEmptyString(location?.worktreeId)
    const botId =
      nonEmptyString(parsed.botId) ??
      nonEmptyString(location?.botId) ??
      nonEmptyString(options?.botId)
    const botName =
      nonEmptyString(parsed.botName) ??
      nonEmptyString(location?.botName) ??
      nonEmptyString(options?.botName)
    const botFolder =
      nonEmptyString(parsed.botFolder) ??
      nonEmptyString(location?.botFolder) ??
      extractBotFolderFromPath(launchDirectory)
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
      ...(launchDirectory ? { launchDirectory } : {}),
      ...(workspaceId ? { workspaceId } : {}),
      ...(botId ? { botId } : {}),
      ...(botName ? { botName } : {}),
      ...(botFolder ? { botFolder } : {})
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
  texts: string[]
} {
  const dispatchIds: string[] = []
  const messageIds = new Set<string>()
  const texts: string[] = []
  for (const event of events) {
    const eventStrings: string[] = []
    collectNestedStrings(event.data, eventStrings)
    for (const text of eventStrings) {
      texts.push(text)
      for (const match of text.matchAll(/\bctx_[a-f0-9]+\b/gi)) {
        const id = match[0].toLowerCase()
        if (!dispatchIds.includes(id)) dispatchIds.push(id)
      }
      for (const match of text.matchAll(/\bmsg_[a-z0-9]+\b/gi)) {
        messageIds.add(match[0].toLowerCase())
      }
    }
  }
  return { dispatchIds, messageIds, texts }
}

const CONTEXT_COLUMNS = [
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

function readAllContextRows(orchDb: SqliteDatabase | null): Record<string, unknown>[] {
  const selected = selectColumnsSql(orchDb, 'dispatch_contexts', CONTEXT_COLUMNS)
  if (!selected) return []
  return queryRows<Record<string, unknown>>(orchDb, `SELECT ${selected} FROM dispatch_contexts`)
}

function contextRowToDelegationRef(row: Record<string, unknown>): DelegationContextRef | undefined {
  const id = normalizeDispatchId(row.id)
  if (!id) return undefined
  const taskId = nonEmptyString(row.task_id)
  const creatorSessionId = normalizeSessionKey(row.creator_orca_session_id)
  const assigneeSessionId = normalizeSessionKey(row.assignee_orca_session_id)
  const status = nonEmptyString(row.status)
  const forMessageId = nonEmptyString(row.for_message_id)
  const originRef = nonEmptyString(row.origin_ref)
  const dispatchedAtMs =
    parseUtcTimestampMs(row.dispatched_at) ?? parseUtcTimestampMs(row.created_at)
  const completedAtMs = parseUtcTimestampMs(row.completed_at)
  return {
    id,
    ...(taskId ? { taskId } : {}),
    ...(creatorSessionId ? { creatorSessionId } : {}),
    ...(assigneeSessionId ? { assigneeSessionId } : {}),
    ...(status ? { status } : {}),
    ...(forMessageId ? { forMessageId } : {}),
    ...(originRef ? { originRef } : {}),
    ...(dispatchedAtMs !== undefined ? { dispatchedAtMs } : {}),
    ...(completedAtMs !== undefined ? { completedAtMs } : {})
  }
}

function readDelegationEdges(orchDb: SqliteDatabase | null): DelegationEdgeRef[] {
  const selected = selectColumnsSql(orchDb, 'worker_dock_delegations', [
    'source',
    'target',
    'last_at',
    'message_id'
  ])
  if (!selected) return []
  const rows = queryRows<Record<string, unknown>>(
    orchDb,
    `SELECT ${selected} FROM worker_dock_delegations`
  )
  const edges: DelegationEdgeRef[] = []
  for (const row of rows) {
    const source = nonEmptyString(row.source)
    const target = nonEmptyString(row.target)
    const messageId = nonEmptyString(row.message_id)
    if (!source || !target || !messageId) continue
    const lastAtMs = parseUtcTimestampMs(row.last_at) ?? finiteNumber(row.last_at)
    edges.push({
      source,
      target,
      messageId,
      ...(lastAtMs !== undefined ? { lastAtMs } : {})
    })
  }
  return edges
}

function delegationMessageRefFromRow(
  row: Record<string, unknown>
): DelegationMessageRef | undefined {
  const id = nonEmptyString(row.id)
  if (!id) return undefined
  const fromHandle = nonEmptyString(row.from_handle)
  const toHandle = nonEmptyString(row.to_handle)
  const type = nonEmptyString(row.type)
  const subject = nonEmptyString(row.subject)
  const body = nonEmptyString(row.body)
  const metadata = nonEmptyString(row.metadata) ?? nonEmptyString(row.payload)
  const createdAtMs = parseUtcTimestampMs(row.created_at)
  return {
    id,
    ...(fromHandle ? { fromHandle } : {}),
    ...(toHandle ? { toHandle } : {}),
    ...(type ? { type } : {}),
    ...(subject ? { subject } : {}),
    ...(body ? { body } : {}),
    ...(metadata ? { metadata } : {}),
    ...(createdAtMs !== undefined ? { createdAtMs } : {})
  }
}

function readMessagesByIds(
  orchDb: SqliteDatabase | null,
  ids: readonly string[]
): Map<string, DelegationMessageRef> {
  const map = new Map<string, DelegationMessageRef>()
  const unique = [
    ...new Set(ids.map((id) => id.trim().toLowerCase()).filter((id) => Boolean(id)))
  ]
  if (unique.length === 0) return map
  const selected = selectColumnsSql(orchDb, 'messages', [
    'id',
    'from_handle',
    'to_handle',
    'type',
    'subject',
    'body',
    'metadata',
    'payload',
    'created_at'
  ])
  if (!selected) return map
  for (const chunk of chunkArray(unique, 50)) {
    const placeholders = chunk.map(() => '?').join(', ')
    const rows = queryRows<Record<string, unknown>>(
      orchDb,
      `SELECT ${selected} FROM messages WHERE LOWER(id) IN (${placeholders})`,
      chunk
    )
    for (const row of rows) {
      const message = delegationMessageRefFromRow(row)
      if (message) map.set(message.id.toLowerCase(), message)
    }
  }
  return map
}

function readOutgoingHandoffMessages(
  orchDb: SqliteDatabase | null,
  sessionIds: readonly string[]
): DelegationMessageRef[] {
  const senderHandles = [
    ...new Set(
      sessionIds
        .flatMap((sessionId) => {
          const clean = sessionId.trim().toLowerCase()
          return clean ? [`orca_session_id:${clean}`, clean] : []
        })
        .filter(Boolean)
    )
  ]
  if (senderHandles.length === 0) return []
  const selected = selectColumnsSql(orchDb, 'messages', [
    'id',
    'from_handle',
    'to_handle',
    'type',
    'subject',
    'body',
    'metadata',
    'payload',
    'created_at'
  ])
  if (!selected) return []
  const messages: DelegationMessageRef[] = []
  for (const chunk of chunkArray(senderHandles, 50)) {
    const placeholders = chunk.map(() => '?').join(', ')
    const rows = queryRows<Record<string, unknown>>(
      orchDb,
      `SELECT ${selected} FROM messages WHERE LOWER(from_handle) IN (${placeholders}) AND (LOWER(type) IN ('handoff', 'dispatch', 'question') OR TRIM(COALESCE(type, '')) = '')`,
      chunk
    )
    for (const row of rows) {
      const message = delegationMessageRefFromRow(row)
      if (message) messages.push(message)
    }
  }
  return messages
}

function readItemReferencingMessages(
  orchDb: SqliteDatabase | null,
  itemNumber: number,
  itemUid: string | undefined,
  windowStartMs: number | undefined,
  windowEndMs: number | undefined
): DelegationMessageRef[] {
  const selected = selectColumnsSql(orchDb, 'messages', [
    'id',
    'from_handle',
    'to_handle',
    'type',
    'subject',
    'body',
    'metadata',
    'payload',
    'created_at'
  ])
  if (!selected) return []
  const availableColumns = tableColumns(orchDb, 'messages')
  const textColumns = ['subject', 'body', 'metadata', 'payload'].filter((column) =>
    availableColumns.has(column)
  )
  if (textColumns.length === 0) return []
  const clauses: string[] = []
  const params: unknown[] = []
  const patterns = new Set<string>()
  if (itemUid) patterns.add(`%${itemUid.toLowerCase()}%`)
  if (Number.isInteger(itemNumber) && itemNumber > 0) {
    const number = String(itemNumber)
    patterns.add(`%item ${number}%`)
    patterns.add(`%item #${number}%`)
    patterns.add(`%item#${number}%`)
    patterns.add(`%item:${number}%`)
    patterns.add(`%#${number}%`)
  }
  for (const pattern of patterns) {
    for (const column of textColumns) {
      clauses.push(`LOWER(COALESCE(${column},'')) LIKE ?`)
      params.push(pattern)
    }
  }
  if (clauses.length === 0) return []
  const rows = queryRows<Record<string, unknown>>(
    orchDb,
    `SELECT ${selected} FROM messages WHERE (LOWER(COALESCE(type,'')) IN ('handoff', 'dispatch', 'question') OR TRIM(COALESCE(type,'')) = '') AND (${clauses.join(' OR ')}) LIMIT 200`,
    params
  )
  const result: DelegationMessageRef[] = []
  for (const row of rows) {
    const message = delegationMessageRefFromRow(row)
    if (!message) continue
    if (
      windowStartMs !== undefined &&
      message.createdAtMs !== undefined &&
      message.createdAtMs < windowStartMs
    ) {
      continue
    }
    if (
      windowEndMs !== undefined &&
      message.createdAtMs !== undefined &&
      message.createdAtMs > windowEndMs
    ) {
      continue
    }
    result.push(message)
  }
  return result
}

function readDispatchWorkspaceMap(orchDb: SqliteDatabase | null): Map<string, string> {
  const map = new Map<string, string>()
  const dispatchSelected = selectColumnsSql(orchDb, 'worker_dispatches', [
    'dispatch_id',
    'worktree_id'
  ])
  if (dispatchSelected) {
    const rows = queryRows<Record<string, unknown>>(
      orchDb,
      `SELECT ${dispatchSelected} FROM worker_dispatches`
    )
    for (const row of rows) {
      const dispatchId = nonEmptyString(row.dispatch_id)
      const worktreeId = nonEmptyString(row.worktree_id)
      if (dispatchId && worktreeId) map.set(dispatchId.toLowerCase(), worktreeId)
    }
  }
  const terminalSelected = selectColumnsSql(orchDb, 'worker_terminal_resources', [
    'origin_dispatch_id',
    'owner_dispatch_id',
    'worktree_id'
  ])
  if (terminalSelected) {
    const rows = queryRows<Record<string, unknown>>(
      orchDb,
      `SELECT ${terminalSelected} FROM worker_terminal_resources`
    )
    for (const row of rows) {
      const worktreeId = nonEmptyString(row.worktree_id)
      if (!worktreeId) continue
      for (const key of [row.origin_dispatch_id, row.owner_dispatch_id]) {
        const dispatchId = nonEmptyString(key)?.toLowerCase()
        if (dispatchId && !map.has(dispatchId)) map.set(dispatchId, worktreeId)
      }
    }
  }
  return map
}

function resolveBotsRoot(options: ItemInsightsReadOptions): string {
  const explicit = nonEmptyString(options.botsRoot)
  if (explicit) return explicit
  const homedir = nonEmptyString(options.homedir) ?? os.homedir()
  return path.join(homedir, '.orca', 'bots')
}

function readLocalBotIdentities(options: ItemInsightsReadOptions): ItemInsightBotIdentity[] {
  const root = resolveBotsRoot(options)
  let entries: string[]
  try {
    entries = readdirSync(root)
  } catch {
    return []
  }
  const bots: ItemInsightBotIdentity[] = []
  for (const folder of entries) {
    try {
      const raw = readFileSync(path.join(root, folder, 'bot.json'), 'utf8')
      const parsed = JSON.parse(raw) as unknown
      if (!isRecord(parsed)) continue
      const id = nonEmptyString(parsed.id) ?? nonEmptyString(parsed.name) ?? folder
      const name = nonEmptyString(parsed.name) ?? folder
      const folderName = nonEmptyString(parsed.folder) ?? folder
      const hostId = nonEmptyString(parsed.hostId)
      if (!id) continue
      bots.push({ id, name, folder: folderName, ...(hostId ? { hostId } : {}) })
    } catch {
      continue
    }
  }
  bots.sort((a, b) => a.id.localeCompare(b.id))
  return bots
}

function sanitizeBotIdentities(
  bots: readonly ItemInsightBotIdentity[] | null | undefined
): ItemInsightBotIdentity[] {
  const result: ItemInsightBotIdentity[] = []
  for (const bot of bots ?? []) {
    if (!isRecord(bot)) continue
    const id = nonEmptyString(bot.id) ?? nonEmptyString(bot.name)
    if (!id) continue
    const name = nonEmptyString(bot.name)
    const folder = nonEmptyString(bot.folder)
    const hostId = nonEmptyString(bot.hostId)
    result.push({
      id,
      ...(name ? { name } : {}),
      ...(folder ? { folder } : {}),
      ...(hostId ? { hostId } : {})
    })
  }
  return result
}

function resolveBotIdentities(
  input: ItemInsightsInput,
  options: ItemInsightsReadOptions
): ItemInsightBotIdentity[] {
  if (options.bots !== undefined) return sanitizeBotIdentities(options.bots)
  if (input.bots !== undefined) return sanitizeBotIdentities(input.bots)
  return readLocalBotIdentities(options)
}

function normalizeSessionBotMap(
  raw: unknown
): Record<string, { botId?: string; botName?: string }> {
  const result: Record<string, { botId?: string; botName?: string }> = {}
  if (!isRecord(raw)) return result
  for (const [key, value] of Object.entries(raw)) {
    const sessionKey = normalizeSessionKey(key)
    if (!sessionKey || !isRecord(value)) continue
    const botId = nonEmptyString(value.botId)
    const botName = nonEmptyString(value.botName)
    if (!botId && !botName) continue
    result[sessionKey] = {
      ...(botId ? { botId } : {}),
      ...(botName ? { botName } : {})
    }
  }
  return result
}

const TERMINAL_WORKER_STATUSES = new Set([
  'completed',
  'succeeded',
  'success',
  'done',
  'failed',
  'error',
  'stopped',
  'cancelled',
  'canceled',
  'abandoned',
  'stop_unknown',
  'start_unknown'
])

function isWorkerInProgress(
  startedAtMs: number | undefined,
  completedAtMs: number | undefined,
  status: string | undefined
): boolean {
  if (startedAtMs === undefined || completedAtMs !== undefined) return false
  const clean = (status ?? '').trim().toLowerCase()
  if (!clean) return true
  return !TERMINAL_WORKER_STATUSES.has(clean)
}

function buildInsightHandoffs(ctx: {
  delegatedSessions: readonly ResolvedDelegatedSession[]
  workers: readonly ItemInsightWorker[]
  domainRecords: ReadonlyMap<string, DomainRecordInfo>
  bots: readonly ItemInsightBotIdentity[]
  sessionBots: Readonly<Record<string, { botId?: string; botName?: string }>>
  messagesById: ReadonlyMap<string, DelegationMessageRef>
  dispatchWorkspaceByLower: ReadonlyMap<string, string>
}): ItemInsightHandoff[] {
  const workerByDispatch = new Map<string, ItemInsightWorker>()
  for (const worker of ctx.workers) {
    workerByDispatch.set(worker.dispatchId.trim().toLowerCase(), worker)
  }
  const handoffs: ItemInsightHandoff[] = []
  for (const session of ctx.delegatedSessions) {
    const sessionId = normalizeSessionKey(session.sessionId) ?? nonEmptyString(session.sessionId)
    const sessionKey = sessionId?.toLowerCase()
    const message = session.messageId
      ? ctx.messagesById.get(session.messageId.trim().toLowerCase())
      : undefined
    const domain = sessionKey ? ctx.domainRecords.get(sessionKey) : undefined
    const sessionBot = sessionKey ? ctx.sessionBots[sessionKey] : undefined
    const domainFolder =
      nonEmptyString(domain?.botFolder) ?? extractBotFolderFromPath(domain?.launchDirectory)
    const targetBot =
      resolveHandoffTargetBot(ctx.bots, {
        sessionBot,
        messageToHandle: message?.toHandle,
        launchDirectory: domain?.launchDirectory
      }) ??
      findBotByIdentity(ctx.bots, domain?.botId, domain?.botName) ??
      (domainFolder ? matchBotByExactToken(ctx.bots, domainFolder) : undefined) ??
      (sessionBot ? findBotByIdentity(ctx.bots, sessionBot.botId, sessionBot.botName) : undefined)
    const workerDispatchIds = session.workerDispatchIds
      .map((id) => id.trim())
      .filter((id) => Boolean(id))
    const nestedWorkers = workerDispatchIds
      .map((id) => workerByDispatch.get(id.toLowerCase()))
      .filter((worker): worker is ItemInsightWorker => Boolean(worker))
    const firstNestedWorkspace = nestedWorkers.find((worker) => worker.workspaceId)?.workspaceId
    const firstDispatchWorkspace = workerDispatchIds
      .map((id) => ctx.dispatchWorkspaceByLower.get(id.toLowerCase()))
      .find((workspaceId) => Boolean(workspaceId))
    const workspaceId = domain?.workspaceId ?? firstNestedWorkspace ?? firstDispatchWorkspace
    const sourceSessionId =
      normalizeSessionKey(session.sourceSessionId) ?? nonEmptyString(session.sourceSessionId)
    const targetBotId =
      nonEmptyString(targetBot?.id) ??
      nonEmptyString(domain?.botId) ??
      nonEmptyString(sessionBot?.botId)
    const targetBotName =
      nonEmptyString(targetBot?.name) ??
      nonEmptyString(domain?.botName) ??
      nonEmptyString(sessionBot?.botName) ??
      targetBotId
    const targetBotFolder = nonEmptyString(targetBot?.folder) ?? domainFolder
    const targetBotHostId = nonEmptyString(targetBot?.hostId)
    const messageId = nonEmptyString(session.messageId)
    const subject = nonEmptyString(session.subject)
    const id = sessionId || messageId || `handoff-${handoffs.length + 1}`
    const handoff: ItemInsightHandoff = {
      id,
      ...(sessionId ? { sessionId, chatId: sessionId } : {}),
      ...(messageId ? { messageId, handoffMessageId: messageId } : {}),
      ...(sourceSessionId
        ? { sourceSessionId, parentSessionId: sourceSessionId }
        : {}),
      ...(subject ? { subject } : {}),
      ...(typeof session.depth === 'number' ? { depth: session.depth } : {}),
      ...(session.createdAtMs !== undefined ? { createdAtMs: session.createdAtMs } : {}),
      ...(targetBotId ? { targetBotId, botId: targetBotId } : {}),
      ...(targetBotName ? { targetBotName } : {}),
      ...(targetBotFolder ? { targetBotFolder } : {}),
      ...(targetBotHostId ? { targetBotHostId } : {}),
      ...(workspaceId ? { workspaceId } : {}),
      ...(targetBotHostId ? { hostId: targetBotHostId } : {}),
      workerDispatchIds,
      workers: nestedWorkers
    }
    handoffs.push(handoff)
  }
  return handoffs.sort(
    (a, b) =>
      (a.createdAtMs ?? Number.POSITIVE_INFINITY) - (b.createdAtMs ?? Number.POSITIVE_INFINITY) ||
      (a.depth ?? 0) - (b.depth ?? 0) ||
      a.id.localeCompare(b.id)
  )
}

function buildInsightFlow(
  owner: Pick<ItemInsightFlow, 'ownerBotId' | 'ownerBotName' | 'ownerBotFolder'>,
  handoffs: readonly ItemInsightHandoff[]
): ItemInsightFlow {
  const ownerIdKey = (owner.ownerBotId ?? '').trim().toLowerCase()
  const ownerNameKey = (owner.ownerBotName ?? '').trim().toLowerCase()
  const target = [...handoffs]
    .reverse()
    .find((handoff) => {
      const targetIdKey = (handoff.targetBotId ?? '').trim().toLowerCase()
      const targetNameKey = (handoff.targetBotName ?? '').trim().toLowerCase()
      if (!targetIdKey && !targetNameKey) return false
      const sameId = Boolean(targetIdKey && ownerIdKey && targetIdKey === ownerIdKey)
      const sameName = Boolean(targetNameKey && ownerNameKey && targetNameKey === ownerNameKey)
      return !sameId && !sameName
    })
  const hasHandoff = Boolean(target)
  return {
    ...(owner.ownerBotId ? { ownerBotId: owner.ownerBotId } : {}),
    ...(owner.ownerBotName ? { ownerBotName: owner.ownerBotName } : {}),
    ...(owner.ownerBotFolder ? { ownerBotFolder: owner.ownerBotFolder } : {}),
    ...(target?.targetBotId ? { executorBotId: target.targetBotId } : {}),
    ...(target?.targetBotName ? { executorBotName: target.targetBotName } : {}),
    ...(target?.targetBotFolder ? { executorBotFolder: target.targetBotFolder } : {}),
    hasHandoff
  }
}

function parsePrNumber(ref: string): string | undefined {
  const pull = /\/pull\/(\d+)/i.exec(ref)
  if (pull) return pull[1]
  const hash = /#\s*(\d+)\s*$/.exec(ref.trim())
  if (hash) return hash[1]
  const plain = /^(\d+)$/.exec(ref.trim())
  return plain ? plain[1] : undefined
}

function taskTextFromRow(task: Record<string, unknown> | undefined): string {
  if (!task) return ''
  return [task.task_title, task.display_name, task.spec]
    .map((value) => nonEmptyString(value))
    .filter((value): value is string => Boolean(value))
    .join('\n')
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

function readValidatorMessageActivity(
  orchDb: SqliteDatabase | null,
  handles: readonly string[],
  windowStartMs: number | undefined,
  windowEndMs: number | undefined
): { minMs?: number; maxMs?: number } {
  if (!orchDb || handles.length === 0) return {}
  const selected = selectColumnsSql(orchDb, 'messages', ['from_handle', 'to_handle', 'created_at'])
  if (!selected) return {}
  const unique = [...new Set(handles.map((handle) => handle.trim().toLowerCase()).filter(Boolean))]
  if (unique.length === 0) return {}
  const placeholders = unique.map(() => '?').join(', ')
  const rows = queryRows<Record<string, unknown>>(
    orchDb,
    `SELECT ${selected} FROM messages WHERE LOWER(from_handle) IN (${placeholders}) OR LOWER(to_handle) IN (${placeholders})`,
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
  const sessionId = nonEmptyString(handoff.sessionId ?? handoff.chatId)
  const domain = sessionId ? domainRecords.get(sessionId.toLowerCase()) : undefined
  return (
    isValidatorSessionRecord(domain) ||
    isValidatorFolder(handoff.targetBotFolder) ||
    isValidatorIdentity(handoff.targetBotName) ||
    isValidatorIdentity(handoff.targetBotFolder)
  )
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

export async function readItemInsights(
  input: ItemInsightsReaderInput,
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
  input: ItemInsightsReaderInput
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
      'last_activity_at',
      'linked_pr_state',
      'linked_pr_checks'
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
  const closedAtMs = positiveMs(itemRow?.closed_at)
  const windowEndMs =
    closedAtMs ??
    positiveMs(itemRow?.last_activity_at) ??
    positiveMs(itemRow?.updated_at) ??
    nowMs
  // Itens abertos seguem até agora na expansão da cadeia: handoffs/workers recentes
  // não podem ser descartados por um `last_activity_at` defasado do board.
  const delegationWindowEndMs = closedAtMs ?? nowMs

  const linkRows = queryRows<{ kind?: unknown; ref?: unknown }>(
    botItemsDb,
    'SELECT kind, ref FROM item_links WHERE item_uid = ?',
    [uid]
  )
  const dispatchLinks: string[] = []
  const prNumbers: string[] = []
  const allLinkRefs: string[] = []
  for (const row of linkRows) {
    const kind = (nonEmptyString(row.kind) ?? '').toLowerCase()
    const ref = nonEmptyString(row.ref)
    if (!ref) continue
    if (kind === 'dispatch') {
      const dispatchId = normalizeDispatchId(ref)
      if (dispatchId) {
        dispatchLinks.push(dispatchId)
        allLinkRefs.push(`dispatch:${dispatchId}`)
      }
    } else if (kind === 'pr') {
      const prNumber = parsePrNumber(ref)
      if (prNumber && !prNumbers.includes(prNumber)) prNumbers.push(prNumber)
    } else if (/\bmsg_[a-z0-9_]+\b/i.test(ref)) {
      allLinkRefs.push(ref)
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
  const allContextRows = readAllContextRows(orchDb)
  const contextsById = new Map<string, Record<string, unknown>>()
  for (const row of allContextRows) {
    const id = normalizeDispatchId(row.id)?.toLowerCase()
    if (id) contextsById.set(id, row)
  }
  const allContextTaskIds = [
    ...new Set(
      allContextRows
        .map((row) => nonEmptyString(row.task_id))
        .filter((id): id is string => Boolean(id))
    )
  ]
  const allTasksById = readTaskRows(orchDb, allContextTaskIds)
  const originRows = allContextRows.filter(
    (row) => nonEmptyString(row.origin_ref) === `bot-item:${uid}`
  )
  for (const row of originRows) {
    const id = normalizeDispatchId(row.id)
    if (id) addCandidate(id, 'origin-ref')
  }
  for (const refId of eventRefs.dispatchIds) addCandidate(refId, 'event-ref')
  for (const refId of Array.isArray(input.linkedDispatches) ? input.linkedDispatches : []) {
    addCandidate(refId, 'input')
  }
  const itemChatId = nonEmptyString(itemRow?.chat_id) ?? nonEmptyString(input.chatId)
  const directCreators: string[] = []
  const directContextRows: Record<string, unknown>[] = [...originRows]
  const directDispatchIds = [
    ...dispatchLinks,
    ...(Array.isArray(input.linkedDispatches) ? input.linkedDispatches : [])
      .map((id) => normalizeDispatchId(id))
      .filter((id): id is string => Boolean(id))
  ]
  for (const dispatchId of directDispatchIds) {
    const row = contextsById.get(dispatchId.toLowerCase())
    if (row && !directContextRows.includes(row)) directContextRows.push(row)
  }
  for (const row of directContextRows) {
    const creator = normalizeSessionKey(row.creator_orca_session_id)
    if (creator && !directCreators.includes(creator)) directCreators.push(creator)
  }
  const delegationEdges = readDelegationEdges(orchDb)
  const referencedMessageIds = new Set<string>()
  for (const ref of allLinkRefs) {
    for (const id of extractDelegationRefs(ref).messageIds) referencedMessageIds.add(id)
  }
  for (const text of eventRefs.texts) {
    for (const id of extractDelegationRefs(text).messageIds) referencedMessageIds.add(id)
  }
  for (const edge of delegationEdges) {
    if (edge.messageId) referencedMessageIds.add(edge.messageId.toLowerCase())
  }
  const messagesById = readMessagesByIds(orchDb, [...referencedMessageIds])
  for (const message of readItemReferencingMessages(
    orchDb,
    itemNumber,
    uid,
    windowStartMs,
    delegationWindowEndMs
  )) {
    const key = message.id.toLowerCase()
    if (!messagesById.has(key)) messagesById.set(key, message)
  }
  const delegationContexts = allContextRows
    .map((row) => {
      const ref = contextRowToDelegationRef(row)
      if (!ref) return undefined
      const task = allTasksById.get(nonEmptyString(row.task_id) ?? '')
      const taskText = taskTextFromRow(task)
      return taskText ? { ...ref, taskText } : ref
    })
    .filter((entry): entry is DelegationContextRef => Boolean(entry))
  const delegationTargetIds = new Set<string>()
  for (const edge of delegationEdges) {
    const target = normalizeDelegationSessionId(edge.target)
    if (target) delegationTargetIds.add(target)
  }
  for (const message of messagesById.values()) {
    const target = normalizeDelegationSessionId(message.toHandle)
    if (target) delegationTargetIds.add(target)
  }
  const ownerRootSessions: string[] = []
  const seenOwnerRoots = new Set<string>()
  const addOwnerRoot = (sessionId: string | undefined): void => {
    const clean = nonEmptyString(sessionId)
    if (!clean) return
    const key = clean.toLowerCase()
    if (seenOwnerRoots.has(key)) return
    seenOwnerRoots.add(key)
    ownerRootSessions.push(clean)
  }
  addOwnerRoot(itemChatId)
  for (const creator of directCreators) {
    const normalized = normalizeDelegationSessionId(creator)
    if (normalized && delegationTargetIds.has(normalized)) continue
    addOwnerRoot(creator)
  }
  const linkedDispatchIds = [
    ...new Set([
      ...dispatchLinks,
      ...(Array.isArray(input.linkedDispatches) ? input.linkedDispatches : []),
      ...originRows
        .map((row) => normalizeDispatchId(row.id))
        .filter((id): id is string => Boolean(id)),
      ...eventRefs.dispatchIds
    ])
  ]
  const delegationInput = {
    linkRefs: allLinkRefs,
    eventTexts: eventRefs.texts,
    rootSessions: ownerRootSessions,
    itemNumber,
    itemUid: uid,
    linkedDispatchIds,
    ...(windowStartMs !== undefined ? { windowStartMs } : {}),
    windowEndMs: delegationWindowEndMs
  }
  let delegationResolver = createItemDelegationResolver({
    contexts: delegationContexts,
    delegations: delegationEdges,
    messages: [...messagesById.values()]
  })
  let resolvedDelegation = delegationResolver(delegationInput)
  const scannedDelegatedSessions = new Set<string>()
  for (let pass = 0; pass < MAX_DELEGATION_DEPTH; pass += 1) {
    const nextSessions = resolvedDelegation.delegatedSessions
      .map((session) => session.sessionId.trim().toLowerCase())
      .filter((sessionId) => Boolean(sessionId) && !scannedDelegatedSessions.has(sessionId))
    if (nextSessions.length === 0) break
    for (const sessionId of nextSessions) scannedDelegatedSessions.add(sessionId)
    let added = false
    for (const message of readOutgoingHandoffMessages(orchDb, nextSessions)) {
      const key = message.id.toLowerCase()
      if (messagesById.has(key)) continue
      messagesById.set(key, message)
      added = true
    }
    if (!added) break
    delegationResolver = createItemDelegationResolver({
      contexts: delegationContexts,
      delegations: delegationEdges,
      messages: [...messagesById.values()]
    })
    resolvedDelegation = delegationResolver(delegationInput)
  }
  for (const dispatchId of resolvedDelegation.delegatedDispatchIds) {
    addCandidate(dispatchId, 'delegation')
  }

  const explicitCandidateSources = new Set<DispatchCandidate['source']>([
    'item-link',
    'origin-ref',
    'input'
  ])
  const isCandidateOwnedByItem = (candidate: DispatchCandidate): boolean => {
    if (explicitCandidateSources.has(candidate.source)) return true
    const context = contextsById.get(candidate.dispatchId.toLowerCase())
    const taskId = nonEmptyString(context?.task_id)
    const task = taskId ? allTasksById.get(taskId) : undefined
    if (
      contextReferencesOtherItem(
        {
          originRef: nonEmptyString(context?.origin_ref),
          taskText: taskTextFromRow(task)
        },
        itemNumber,
        uid
      )
    ) {
      return false
    }
    const startedAtMs =
      parseUtcTimestampMs(context?.dispatched_at) ??
      parseUtcTimestampMs(task?.created_at) ??
      parseUtcTimestampMs(context?.created_at)
    if (startedAtMs !== undefined && startedAtMs < windowStartMs) return false
    return true
  }
  const candidateList = [...candidates.values()].filter(isCandidateOwnedByItem)
  const orderedCandidates = candidateList
    .slice()
    .sort((a, b) => {
      const aCtx = contextsById.get(a.dispatchId.toLowerCase())
      const bCtx = contextsById.get(b.dispatchId.toLowerCase())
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
  const tasksById = allTasksById
  const factsById = readFactsRows(
    orchDb,
    orderedCandidates.map((candidate) => candidate.dispatchId)
  )
  const domainRecords = parseDomainRecords(domainDb)
  const dispatchWorkspaceByLower = readDispatchWorkspaceMap(orchDb)
  const readSkills: ItemInsightReadSkill[] = []
  const longReads: ItemInsightLongRead[] = []
  const prescribedEntries: ItemInsightPrescribedSkill[] = []
  const drafts: WorkerDraft[] = []

  for (const candidate of orderedCandidates) {
    const dispatchId = candidate.dispatchId
    const context = contextsById.get(dispatchId.toLowerCase())
    const taskId = nonEmptyString(context?.task_id)
    const task = taskId ? tasksById.get(taskId) : undefined
    const facts = factsById.get(dispatchId)
    const sessionId = normalizeSessionKey(context?.assignee_orca_session_id)
    const creatorSessionId = normalizeSessionKey(context?.creator_orca_session_id)
    const workspaceId = dispatchWorkspaceByLower.get(dispatchId.toLowerCase())
    const domain = sessionId ? domainRecords.get(sessionId) : undefined
    const taskTitle =
      nonEmptyString(task?.task_title) ?? nonEmptyString(task?.display_name) ?? undefined
    const spec = nonEmptyString(task?.spec) ?? ''
    const stageLabel = extractStageLabel(taskTitle, spec)
    const cleanTitle = cleanItemInsightTaskTitle(taskTitle, stageLabel)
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
    const inProgress = isWorkerInProgress(startedAtMs, completedAtMs, status)
    const contextAlert =
      peakContextTokens !== undefined && peakContextTokens > CONTEXT_ALERT_TOKENS
    drafts.push({
      dispatchId,
      source: candidate.source,
      ...(taskId ? { taskId } : {}),
      ...(stageLabel ? { stageLabel } : {}),
      ...(taskTitle ? { title: truncateText(taskTitle, 180) } : {}),
      ...(cleanTitle ? { cleanTitle } : {}),
      ...(sessionId ? { sessionId } : {}),
      ...(creatorSessionId ? { creatorSessionId } : {}),
      ...(workspaceId ? { workspaceId } : {}),
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {}),
      ...(status ? { status: truncateText(status, 80) } : {}),
      ...(startedAtMs !== undefined ? { startedAtMs } : {}),
      ...(completedAtMs !== undefined ? { completedAtMs } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(inProgress ? { inProgress: true } : {}),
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
  const workers: ItemInsightWorker[] = drafts.map((draft, index) => {
    const contextLimit = resolveContextLimit(draft, options.contextLimits, catalogLimits)
    const ordinal = index + 1
    return {
      dispatchId: draft.dispatchId,
      ...(draft.taskId ? { taskId: draft.taskId } : {}),
      ...(draft.stageLabel ? { stageLabel: draft.stageLabel } : {}),
      ...(draft.title ? { title: draft.title } : {}),
      ...(draft.cleanTitle ? { cleanTitle: draft.cleanTitle } : {}),
      ordinal,
      workerLabel: `Worker #${ordinal}`,
      ...(draft.sessionId ? { sessionId: draft.sessionId } : {}),
      ...(draft.creatorSessionId ? { creatorSessionId: draft.creatorSessionId } : {}),
      ...(draft.workspaceId ? { workspaceId: draft.workspaceId } : {}),
      ...(draft.model ? { model: draft.model } : {}),
      ...(draft.effort ? { effort: draft.effort } : {}),
      ...(draft.status ? { status: draft.status } : {}),
      ...(draft.startedAtMs !== undefined ? { startedAtMs: draft.startedAtMs } : {}),
      ...(draft.completedAtMs !== undefined ? { completedAtMs: draft.completedAtMs } : {}),
      ...(draft.durationMs !== undefined ? { durationMs: draft.durationMs } : {}),
      ...(draft.inProgress ? { inProgress: true } : {}),
      ...(draft.peakContextTokens !== undefined
        ? { peakContextTokens: draft.peakContextTokens }
        : {}),
      ...(contextLimit !== undefined ? { contextLimit } : {}),
      contextAlert: draft.contextAlert,
      ...(draft.tokensTotal !== undefined ? { tokensTotal: draft.tokensTotal } : {}),
      source: draft.source
    }
  })
  const workerSourceByDispatch = new Map<string, string>()
  const workerSourceBySession = new Map<string, string>()
  for (const worker of workers) {
    workerSourceByDispatch.set(worker.dispatchId.trim().toLowerCase(), `W#${worker.ordinal ?? 1}`)
    if (worker.sessionId) {
      workerSourceBySession.set(worker.sessionId.toLowerCase(), `W#${worker.ordinal ?? 1}`)
    }
  }

  const parsedTriage = parseManifestoFromEvents(events)
  if (!parsedTriage.found) unavailable.add('manifesto')
  const labelStagesCount = parsedTriage.found
    ? parsedTriage.stages.length
    : countDetectedStages(drafts.map((draft) => draft.stageLabel))
  const workerWavesCount = countWorkerWaves(drafts, nowMs)
  const hasDelegatedChain = resolvedDelegation.delegatedSessions.length > 0
  const botPhasesCount = hasDelegatedChain
    ? resolvedDelegation.delegatedSessions.length +
      (nonEmptyString(itemRow?.owner_bot_id) || nonEmptyString(itemChatId) ? 1 : 0)
    : 0
  const triage: ItemInsightTriage = {
    ...parsedTriage,
    hasFormalManifesto: parsedTriage.found,
    detectedStagesCount: parsedTriage.found
      ? parsedTriage.stages.length
      : Math.max(labelStagesCount, workerWavesCount, botPhasesCount),
    detectedWorkersCount: workers.length
  }
  for (const stage of triage.stages) {
    for (const skillName of stage.skillsPrescribed) {
      prescribedEntries.push({ name: skillName, source: 'manifesto' })
    }
  }
  const prescribed = dedupePrescribedSkills(prescribedEntries)
  const read = dedupeReadSkills(readSkills)
  const longReadList = consolidateLongReads(longReads, {
    sourceOf: (entry) => {
      const byDispatch = entry.dispatchId
        ? workerSourceByDispatch.get(entry.dispatchId.trim().toLowerCase())
        : undefined
      if (byDispatch) return byDispatch
      return entry.sessionId
        ? workerSourceBySession.get(entry.sessionId.trim().toLowerCase())
        : undefined
    }
  })
    .slice(0, MAX_LONG_READS)
    .map((entry) => ({ ...entry, path: shortenPath(entry.path) }))
  const comparison = buildSkillsComparison(prescribed, read)

  const bots = resolveBotIdentities(input, options)
  const sessionBots = normalizeSessionBotMap(input.sessionBots ?? options.sessionBots)
  const ownerChatSessionBot = itemChatId ? sessionBots[itemChatId.toLowerCase()] : undefined
  const ownerBotId =
    nonEmptyString(itemRow?.owner_bot_id) ??
    nonEmptyString(input.ownerBotId) ??
    nonEmptyString(ownerChatSessionBot?.botId)
  const ownerMatched =
    matchBotByExactToken(bots, ownerBotId) ??
    resolveHandoffTargetBot(bots, { sessionBot: ownerChatSessionBot })
  const ownerBotName =
    nonEmptyString(ownerMatched?.name) ?? nonEmptyString(ownerChatSessionBot?.botName)
  const ownerBotFolder = nonEmptyString(ownerMatched?.folder)
  const handoffs = buildInsightHandoffs({
    delegatedSessions: resolvedDelegation.delegatedSessions,
    workers,
    domainRecords,
    bots,
    sessionBots,
    messagesById,
    dispatchWorkspaceByLower
  })
  const flow = buildInsightFlow(
    {
      ...(ownerBotId ? { ownerBotId } : {}),
      ...(ownerBotName ? { ownerBotName } : {}),
      ...(ownerBotFolder ? { ownerBotFolder } : {})
    },
    handoffs
  )

  const validatorMessageIntervals = collectValidatorIntervals(
    orchDb,
    domainRecords,
    itemNumber,
    prNumbers,
    eventRefs.messageIds
  )
  const validatorSessionTime = collectValidatorSessionIntervals({
    orchDb,
    opencodeDb,
    domainRecords,
    handoffs,
    messagesById,
    windowStartMs,
    windowEndMs: delegationWindowEndMs
  })
  const validatorIntervals = [...validatorMessageIntervals, ...validatorSessionTime.intervals]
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
  let effectiveWindowEndMs = windowEndMs
  if (closedAtMs === undefined) {
    const latestDraftActivityMs = Math.max(
      0,
      ...drafts.flatMap((draft) => [draft.startedAtMs ?? 0, draft.completedAtMs ?? 0]),
      ...resolvedDelegation.delegatedSessions.map((session) => session.createdAtMs ?? 0)
    )
    // Item aberto com worker/handoff mais novo que o último evento do board segue até agora.
    if (
      drafts.some((draft) => draft.inProgress === true) ||
      latestDraftActivityMs > windowEndMs
    ) {
      effectiveWindowEndMs = Math.max(nowMs, windowEndMs)
    }
  }
  const activeWindowEndMs = Math.min(nowMs, effectiveWindowEndMs)
  const workerInProgressIntervals: TimeInterval[] = drafts
    .filter((draft) => draft.inProgress === true && draft.startedAtMs !== undefined)
    .map((draft) => ({
      startMs: draft.startedAtMs as number,
      endMs: activeWindowEndMs
    }))
    .filter((interval) => interval.endMs > interval.startMs)
  const statusTransitions = extractItemStatusTransitions(events)
  const timeComputed: ItemInsightTime = computeItemTimeBreakdown({
    windowStartMs,
    windowEndMs: effectiveWindowEndMs,
    workerIntervals,
    workerInProgressIntervals,
    validatorIntervals,
    ciIntervals,
    statusTransitions,
    ...(statusTransitions.length > 0
      ? {}
      : { initialStatus: nonEmptyString(itemRow?.status) ?? undefined })
  })
  const prSignals = readPrSignals(input, itemRow)
  const prDisplay = resolvePrChecksDisplay(prSignals.state, prSignals.checks)
  const suppressCiPending =
    isClosedItemStatus(itemRow?.status) ||
    isClosedItemStatus(input.status) ||
    prDisplay.merged ||
    prDisplay.health === 'passed' ||
    eventsShowPrMerged(events)
  const suppressValidatorPending =
    validatorSessionTime.participated ||
    isClosedItemStatus(itemRow?.status) ||
    isClosedItemStatus(input.status) ||
    prDisplay.merged ||
    eventsShowPrMerged(events)
  const suppressPending = (phase: 'validator' | 'ci'): boolean =>
    phase === 'ci' ? suppressCiPending : suppressValidatorPending
  const timeResolved: ItemInsightTime =
    suppressCiPending || suppressValidatorPending
      ? {
          ...timeComputed,
          pendingPhases: (timeComputed.pendingPhases ?? []).filter((phase) => !suppressPending(phase))
        }
      : timeComputed
  const validatorBucket = timeResolved.buckets.find((bucket) => bucket.key === 'validator')
  if (validatorBucket?.unavailable) unavailable.add('validator')
  const ciBucket = timeResolved.buckets.find((bucket) => bucket.key === 'ci')
  if (ciBucket?.unavailable) unavailable.add('ci')

  const unavailableList = unavailable.list()
  return {
    itemNumber,
    found: true,
    generatedAtMs: nowMs,
    ...(unavailableList.length > 0 ? { unavailable: unavailableList } : {}),
    ...(ownerBotId ? { ownerBotId } : {}),
    ...(ownerBotName ? { ownerBotName } : {}),
    ...(ownerBotFolder ? { ownerBotFolder } : {}),
    ...(itemChatId ? { chatId: itemChatId } : {}),
    flow,
    handoffs,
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
    time: timeResolved
  }
}
