import { existsSync } from 'node:fs'
import type {
  ItemInsightBotIdentity,
  ItemInsightsInput,
  ItemInsightWorker
} from '../types'
import type {
  DelegationContextRef,
  DelegationEdgeRef,
  DelegationMessageRef
} from '../item-delegations'
import type { ItemInsightEventInput } from '../item-insights-parser'
import { extractBotFolderFromPath } from '../item-flow'
import { parseUtcTimestampMs, type LocalUsageDbPaths } from '../local-runtime'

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
  linkedPrUrl?: string
  linkedPrNumber?: number
  linkedPrRef?: string
  repo?: string
  repoName?: string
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

function messageSelectByTable(db: SqliteDatabase | null): Array<{ db: SqliteDatabase; table: string; selected: string }> {
  if (!db) return []
  const result: Array<{ db: SqliteDatabase; table: string; selected: string }> = []
  for (const table of ['messages', 'agent_messages']) {
    const selected = selectColumnsSql(db, table, [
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
    if (selected) result.push({ db, table, selected })
  }
  return result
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
  const sources = messageSelectByTable(orchDb)
  if (sources.length === 0) return map
  for (const source of sources) {
    for (const chunk of chunkArray(unique, 50)) {
      const placeholders = chunk.map(() => '?').join(', ')
      const rows = queryRows<Record<string, unknown>>(
        source.db,
        `SELECT ${source.selected} FROM ${source.table} WHERE LOWER(id) IN (${placeholders})`,
        chunk
      )
      for (const row of rows) {
        const message = delegationMessageRefFromRow(row)
        if (message) map.set(message.id.toLowerCase(), message)
      }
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
  const sources = messageSelectByTable(orchDb)
  if (sources.length === 0) return []
  const messages: DelegationMessageRef[] = []
  const seen = new Set<string>()
  for (const source of sources) {
    for (const chunk of chunkArray(senderHandles, 50)) {
      const placeholders = chunk.map(() => '?').join(', ')
      const rows = queryRows<Record<string, unknown>>(
        source.db,
        `SELECT ${source.selected} FROM ${source.table} WHERE LOWER(from_handle) IN (${placeholders}) AND (LOWER(type) IN ('handoff', 'dispatch', 'question') OR TRIM(COALESCE(type, '')) = '')`,
        chunk
      )
      for (const row of rows) {
        const message = delegationMessageRefFromRow(row)
        if (!message) continue
        const key = message.id.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        messages.push(message)
      }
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
  const sources = messageSelectByTable(orchDb)
  if (sources.length === 0) return []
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
  if (patterns.size === 0) return []
  const result: DelegationMessageRef[] = []
  const seen = new Set<string>()
  for (const source of sources) {
    const availableColumns = tableColumns(source.db, source.table)
    const textColumns = ['subject', 'body', 'metadata', 'payload'].filter((column) =>
      availableColumns.has(column)
    )
    if (textColumns.length === 0) continue
    const tableClauses: string[] = []
    const tableParams: unknown[] = []
    for (const pattern of patterns) {
      for (const column of textColumns) {
        tableClauses.push(`LOWER(COALESCE(${column},'')) LIKE ?`)
        tableParams.push(pattern)
      }
    }
    if (tableClauses.length === 0) continue
    const rows = queryRows<Record<string, unknown>>(
      source.db,
      `SELECT ${source.selected} FROM ${source.table} WHERE (LOWER(COALESCE(type,'')) IN ('handoff', 'dispatch', 'question') OR TRIM(COALESCE(type,'')) = '') AND (${tableClauses.join(' OR ')}) LIMIT 200`,
      tableParams
    )
    for (const row of rows) {
      const message = delegationMessageRefFromRow(row)
      if (!message) continue
      const key = message.id.toLowerCase()
      if (seen.has(key)) continue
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
      seen.add(key)
      result.push(message)
    }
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


export type {
  DomainRecordInfo,
  DispatchCandidate,
  WorkerDraft,
  ValidatorMessage,
  SqliteStatement,
  SqliteDatabase,
  SqliteModule
}
export {
  UnavailableCollector,
  isRecord,
  nonEmptyString,
  finiteNumber,
  positiveMs,
  parseMaybeJson,
  parseJsonObject,
  truncateText,
  shortenPath,
  normalizeSessionKey,
  normalizeDispatchId,
  chunkArray,
  loadSqliteModule,
  openReadOnly,
  closeQuietly,
  queryRows,
  tableColumns,
  selectColumnsSql,
  queryFirst,
  parseDomainRecords,
  collectNestedStrings,
  extractEventRefs,
  CONTEXT_COLUMNS,
  readAllContextRows,
  contextRowToDelegationRef,
  readDelegationEdges,
  delegationMessageRefFromRow,
  readMessagesByIds,
  readOutgoingHandoffMessages,
  readItemReferencingMessages,
  readDispatchWorkspaceMap,
  CONTEXT_ALERT_TOKENS,
  MAX_ITEM_WORKERS,
  MAX_SKILL_READS,
  MAX_LONG_READS,
  MAX_PATH_CHARS,
  OPENCODE_PART_LIMIT,
  OPENCODE_MESSAGE_LIMIT,
  OPENCODE_SESSION_LIMIT,
  SQLITE_TIMEOUT_MS,
  WINDOW_PAD_MS
}
