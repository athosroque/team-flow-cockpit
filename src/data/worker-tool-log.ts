// Mini-log read-only das últimas 5 tools de workers ativos:
// OpenCode (`opencode.db.part`) e Antigravity (`transcript.jsonl` via resolvedor local).
// Escopo estrito [dispatched_at, agora], dedupe consecutivo e teto de 5 entradas.
// Sem telemetria local devolve `telemetryAvailable: false` (nunca um "0 ações" falso).
import { existsSync, readFileSync } from 'node:fs'
import type { WorkerToolLogEntry, WorkerToolLogState, WorkerToolLogStatus } from '../types'
import {
  readAntigravityTranscript,
  resolveAntigravitySessionsDir
} from './antigravity-telemetry'
import { formatBrtClockParts } from './brt-time'
import {
  MIN_VALID_TIMESTAMP_MS,
  parseUtcTimestampMs,
  resolveLocalUsagePaths,
  type LocalRuntimeReadOptions,
  type LocalUsageDbPaths
} from './local-runtime'

export const MAX_WORKER_TOOL_LOG_ENTRIES = 5
export const MAX_TOOL_TARGET_CHARS = 70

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

export interface ToolLogEvent {
  timestampMs: number
  tool: string
  target: string
  status: WorkerToolLogStatus
}

export interface OpencodePartRow {
  time_created?: unknown
  data?: unknown
}

export interface AntigravityToolParseOptions {
  startMs?: number
  endMs?: number
}

export interface WorkerToolLogInput {
  dispatchId: string
  /** Dica de motor (`opencode`/`antigravity`); ausente/outro cai no provider do domínio. */
  agent?: string | null
  sessionId?: string | null
  nativeIds?: readonly string[]
  dispatchedAtMs?: number
  /** Flag explícita de telemetria Antigravity (`chatTelemetryAvailable === true`). */
  chatTelemetryAvailable?: boolean
  /** Ação ao vivo vinda do `worktree ps` (status `live`). */
  liveAction?: {
    toolName?: string | null
    toolInput?: string | null
    timestampMs?: number | null
  }
}

export interface WorkerToolLogReadOptions extends LocalRuntimeReadOptions {
  now?: number
  paths?: Partial<LocalUsageDbPaths>
  antigravitySessionsDir?: string
  workers: readonly WorkerToolLogInput[]
}

export interface ComposeWorkerToolLogInput {
  telemetryAvailable: boolean
  events?: readonly ToolLogEvent[]
  liveAction?: ToolLogEvent
  startMs?: number
  nowMs: number
  maxEntries?: number
}

export interface MergeLiveActionOptions {
  startMs?: number
  nowMs: number
  maxEntries?: number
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

/** Remove quebras de linha/espaços extras deixando 1 linha limpa. */
export function collapseToolText(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim()
}

const EMPTY_TOOL_INPUT_VALUES = new Set([
  '',
  '{}',
  '[]',
  '""',
  "''",
  'null',
  'undefined',
  '{ }',
  '[ ]'
])

/**
 * `true` quando o argumento/alvo é vazio ou placeholder (`{}`, `[]`, `""`, `null`,
 * `undefined`, `{ }`, `[ ]`, objeto vazio, array vazio ou `null`/`undefined`).
 */
export function isEmptyToolInputValue(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (Array.isArray(value)) {
    if (value.length === 0) return true
  } else if (typeof value === 'object') {
    if (Object.keys(value as Record<string, unknown>).length === 0) return true
  }
  return EMPTY_TOOL_INPUT_VALUES.has(String(value).replace(/\s+/g, ' ').trim())
}

function nonEmptyTargetString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (isEmptyToolInputValue(value)) return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

/** Trunca o alvo/argumento principal em até 70 chars (1 linha); vazio/placeholder → `''`. */
export function truncateToolTarget(
  value: unknown,
  maxChars = MAX_TOOL_TARGET_CHARS
): string {
  if (isEmptyToolInputValue(value)) return ''
  const clean = collapseToolText(value)
  if (maxChars <= 0) return ''
  if (clean.length <= maxChars) return clean
  if (maxChars === 1) return '…'
  return `${clean.slice(0, maxChars - 1)}…`
}

function unquoteAgyString(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') {
    if (isEmptyToolInputValue(value)) return ''
    const trimmed = value.trim()
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (typeof parsed === 'string') return isEmptyToolInputValue(parsed) ? '' : parsed
      } catch {
        const unquoted = trimmed.slice(1, -1)
        return isEmptyToolInputValue(unquoted) ? '' : unquoted
      }
    }
    return isEmptyToolInputValue(trimmed) ? '' : trimmed
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value) || isRecord(value)) {
    if (isEmptyToolInputValue(value)) return ''
    try {
      const serialized = JSON.stringify(value)
      return typeof serialized === 'string' && !isEmptyToolInputValue(serialized)
        ? serialized
        : ''
    } catch {
      return ''
    }
  }
  return ''
}

export function unquoteAgyArg(value: unknown): string {
  return unquoteAgyString(value)
}

function valueToTargetText(value: unknown): string {
  if (isEmptyToolInputValue(value)) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    const items = value
      .map((entry) => {
        if (isRecord(entry)) {
          return nonEmptyTargetString(entry.content) ?? nonEmptyTargetString(entry.title) ?? ''
        }
        return typeof entry === 'string' && !isEmptyToolInputValue(entry) ? entry : ''
      })
      .filter(Boolean)
    if (items.length > 0) return items[0]
    return ''
  }
  if (isRecord(value)) {
    for (const key of ['filePath', 'path', 'command', 'content', 'text']) {
      const candidate = nonEmptyTargetString(value[key])
      if (candidate) return candidate
    }
    try {
      const serialized = JSON.stringify(value)
      return typeof serialized === 'string' && !isEmptyToolInputValue(serialized)
        ? serialized
        : ''
    } catch {
      return ''
    }
  }
  return ''
}

function firstTargetFromRecord(
  input: unknown,
  priorityKeys: readonly string[]
): string {
  const record = isRecord(input) ? input : undefined
  if (!record) return truncateToolTarget(valueToTargetText(input))
  const byLowerKey = new Map<string, unknown>()
  for (const [key, value] of Object.entries(record)) {
    byLowerKey.set(key.toLowerCase(), value)
  }
  for (const key of priorityKeys) {
    const value = byLowerKey.get(key)
    if (value === undefined || value === null) continue
    if (typeof value === 'string' && !value.trim()) continue
    const target = truncateToolTarget(valueToTargetText(value))
    if (target) return target
  }
  for (const value of Object.values(record)) {
    if (value === undefined || value === null) continue
    const target = truncateToolTarget(valueToTargetText(value))
    if (target) return target
  }
  return ''
}

const OPENCODE_TARGET_KEYS = [
  'command',
  'filepath',
  'path',
  'pattern',
  'url',
  'query',
  'name',
  'title',
  'description',
  'prompt',
  'text',
  'todos',
  'content'
] as const

const ANTIGRAVITY_TARGET_KEYS = [
  'commandline',
  'command',
  'path',
  'filepath',
  'target_file',
  'query',
  'url',
  'prompt',
  'toolname',
  'action',
  'name',
  'pattern',
  'title',
  'steps',
  'description',
  'content',
  'arguments'
] as const

export function extractOpencodeToolTarget(input: unknown): string {
  return firstTargetFromRecord(input, OPENCODE_TARGET_KEYS)
}

export function extractAntigravityToolTarget(args: unknown): string {
  const record = isRecord(args) ? args : undefined
  if (!record) return truncateToolTarget(unquoteAgyString(args))
  const priority: string[] = [...ANTIGRAVITY_TARGET_KEYS]
  for (const key of priority) {
    const entry = Object.entries(record).find(
      ([candidate]) => candidate.toLowerCase() === key
    )
    if (!entry) continue
    const raw = unquoteAgyString(entry[1])
    if (!raw.trim()) continue
    const target = truncateToolTarget(raw)
    if (target) return target
  }
  for (const value of Object.values(record)) {
    const raw = unquoteAgyString(value)
    const target = truncateToolTarget(raw)
    if (target) return target
  }
  return ''
}

/** Parseia `part.data` (tipo `tool`) do OpenCode; só status `completed`/`error` entram. */
export function parseOpencodeToolParts(rows: readonly OpencodePartRow[]): ToolLogEvent[] {
  const events: ToolLogEvent[] = []
  for (const row of rows) {
    let parsed: unknown = row.data
    if (typeof row.data === 'string') {
      try {
        parsed = JSON.parse(row.data)
      } catch {
        continue
      }
    }
    if (!isRecord(parsed) || parsed.type !== 'tool') continue
    const tool = nonEmptyString(parsed.tool)
    if (!tool) continue
    const state = isRecord(parsed.state) ? parsed.state : undefined
    if (!state) continue
    const statusRaw = (nonEmptyString(state.status) ?? '').toLowerCase()
    const hasError = state.error !== undefined && state.error !== null && state.error !== ''
    let status: WorkerToolLogStatus | undefined
    if (statusRaw === 'error' || statusRaw === 'failed' || hasError) status = 'error'
    else if (statusRaw === 'completed' || statusRaw === 'complete' || statusRaw === 'done' || statusRaw === 'ok') status = 'ok'
    if (!status) continue
    const time = isRecord(state.time) ? state.time : undefined
    const timestampMs =
      validMs(row.time_created) ?? validMs(time?.start) ?? validMs(time?.end)
    if (timestampMs === undefined) continue
    events.push({
      timestampMs,
      tool,
      target: extractOpencodeToolTarget(state.input),
      status
    })
  }
  return events
}

/**
 * Parseia `transcript.jsonl` do Antigravity: cada `tool_calls[]` de `PLANNER_RESPONSE`
 * recebe o status real do `GENERIC`/`ERROR_MESSAGE` seguinte. Chamadas sem resultado
 * ainda não entram (a ação viva vem do `worktree ps` com status `live`).
 */
export function parseAntigravityToolTranscript(
  raw: string,
  options: AntigravityToolParseOptions = {}
): ToolLogEvent[] {
  if (!raw) return []
  const startMs = validMs(options.startMs)
  const endMs = validMs(options.endMs)
  const records: Record<string, unknown>[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (isRecord(parsed)) records.push(parsed)
    } catch {
      continue
    }
  }

  const events: ToolLogEvent[] = []
  const unresolved = new Set<number>()
  const pending: number[] = []
  const isResultRecord = (record: Record<string, unknown>): boolean => {
    const source = nonEmptyString(record.source)
    const type = nonEmptyString(record.type)
    return (
      (source === 'MODEL' && type === 'GENERIC') ||
      (source === 'SYSTEM' && type === 'ERROR_MESSAGE')
    )
  }
  const resultIsError = (record: Record<string, unknown>): boolean => {
    const status = (nonEmptyString(record.status) ?? '').toUpperCase()
    const type = nonEmptyString(record.type)
    const exitCode = finiteNumber(record.exit_code)
    if (status === 'ERROR' || status === 'CANCELED') return true
    if (type === 'ERROR_MESSAGE') return true
    if (record.error !== undefined && record.error !== null && record.error !== '') return true
    if (exitCode !== undefined && exitCode !== 0) return true
    return false
  }

  for (const record of records) {
    const source = nonEmptyString(record.source)
    const type = nonEmptyString(record.type)
    if (
      source === 'MODEL' &&
      type === 'PLANNER_RESPONSE' &&
      Array.isArray(record.tool_calls)
    ) {
      const recordStatus = (nonEmptyString(record.status) ?? '').toUpperCase()
      const recordFailed = recordStatus === 'ERROR' || recordStatus === 'CANCELED'
      const timestampMs = parseUtcTimestampMs(record.created_at)
      if (timestampMs === undefined) continue
      for (const call of record.tool_calls) {
        if (!isRecord(call)) continue
        const tool = nonEmptyString(call.name)
        if (!tool) continue
        const index = events.length
        events.push({
          timestampMs,
          tool,
          target: extractAntigravityToolTarget(call.args),
          status: recordFailed ? 'error' : 'ok'
        })
        if (!recordFailed) {
          unresolved.add(index)
          pending.push(index)
        }
      }
      continue
    }
    if (!isResultRecord(record) || pending.length === 0) continue
    const recordStatus = (nonEmptyString(record.status) ?? '').toUpperCase()
    if (recordStatus === 'RUNNING') continue
    const index = pending.shift()
    if (index === undefined) continue
    const targetEvent = events[index]
    if (!targetEvent) continue
    targetEvent.status = resultIsError(record) ? 'error' : 'ok'
    unresolved.delete(index)
  }

  return events.filter((event, index) => {
    if (unresolved.has(index)) return false
    if (startMs !== undefined && event.timestampMs < startMs) return false
    if (endMs !== undefined && event.timestampMs > endMs) return false
    return true
  })
}

interface OrderedEvent {
  event: ToolLogEvent
  order: number
}

function normalizeEvent(event: ToolLogEvent, order: number): OrderedEvent | null {
  const tool = nonEmptyString(event.tool)
  if (!tool) return null
  const timestampMs = validMs(event.timestampMs)
  if (timestampMs === undefined) return null
  const status: WorkerToolLogStatus =
    event.status === 'error' || event.status === 'live' ? event.status : 'ok'
  return {
    event: {
      timestampMs,
      tool,
      target: truncateToolTarget(event.target),
      status
    },
    order
  }
}

function dedupeAndCap(
  ordered: readonly OrderedEvent[],
  maxEntries: number
): ToolLogEvent[] {
  const sorted = [...ordered].sort(
    (a, b) => a.event.timestampMs - b.event.timestampMs || a.order - b.order
  )
  const collapsed: ToolLogEvent[] = []
  for (const entry of sorted) {
    const event = entry.event
    const last = collapsed[collapsed.length - 1]
    if (
      last &&
      last.tool === event.tool &&
      last.target === event.target &&
      last.status === event.status
    ) {
      collapsed[collapsed.length - 1] = event
      continue
    }
    collapsed.push(event)
  }
  return collapsed.slice(-maxEntries).reverse()
}

function toLogEntry(event: ToolLogEvent): WorkerToolLogEntry {
  return {
    timestampMs: event.timestampMs,
    timeBrt: formatBrtClockParts(event.timestampMs).timeBrt,
    tool: event.tool,
    target: event.target,
    status: event.status
  }
}

/**
 * Tempo ativo em tools observado: janela entre o 1º e o último evento real de tool no
 * recorte (ms). Distinto do tempo corrido do worker/item; `undefined` com < 2 eventos.
 */
export function toolActiveDurationMs(
  events: readonly Pick<ToolLogEvent, 'timestampMs'>[]
): number | undefined {
  let first: number | undefined
  let last: number | undefined
  let count = 0
  for (const event of events) {
    const timestampMs = validMs(event?.timestampMs)
    if (timestampMs === undefined) continue
    count += 1
    if (first === undefined || timestampMs < first) first = timestampMs
    if (last === undefined || timestampMs > last) last = timestampMs
  }
  if (count < 2 || first === undefined || last === undefined || last <= first) return undefined
  return last - first
}

/** Compõe o mini-log final (mais recente primeiro, dedupe consecutivo, teto 5). */
export function composeWorkerToolLog(input: ComposeWorkerToolLogInput): WorkerToolLogState {
  const nowMs = validMs(input.nowMs)
  const maxEntries =
    input.maxEntries && Number.isFinite(input.maxEntries) && input.maxEntries > 0
      ? Math.max(1, Math.floor(input.maxEntries))
      : MAX_WORKER_TOOL_LOG_ENTRIES
  if (nowMs === undefined) return { telemetryAvailable: false, entries: [] }
  const startMs = validMs(input.startMs)

  const ordered: OrderedEvent[] = []
  let order = 0
  for (const event of input.events ?? []) {
    if (!event) continue
    const timestampMs = validMs(event.timestampMs)
    if (timestampMs === undefined || timestampMs > nowMs) continue
    if (startMs === undefined || timestampMs < startMs) continue
    const normalized = normalizeEvent(event, order)
    order += 1
    if (normalized) ordered.push(normalized)
  }
  if (input.liveAction) {
    const liveTimestamp = validMs(input.liveAction.timestampMs)
    const liveValidWindow =
      liveTimestamp !== undefined &&
      liveTimestamp <= nowMs &&
      (startMs === undefined || liveTimestamp >= startMs)
    if (liveValidWindow) {
      const normalized = normalizeEvent({ ...input.liveAction, status: 'live' }, order)
      if (normalized) ordered.push(normalized)
    }
  }
  const activeMs = toolActiveDurationMs(ordered.map((entry) => entry.event))
  return {
    telemetryAvailable: input.telemetryAvailable === true,
    entries: dedupeAndCap(ordered, maxEntries).map(toLogEntry),
    ...(activeMs !== undefined ? { toolActiveDurationMs: activeMs } : {})
  }
}

/** Mescla a ação ao vivo do `worktree ps` (`live`) ao estado já coletado do worker. */
export function mergeLiveActionIntoToolLog(
  state: WorkerToolLogState | undefined,
  liveAction: WorkerToolLogInput['liveAction'],
  options: MergeLiveActionOptions
): WorkerToolLogState {
  const historyEvents: ToolLogEvent[] = []
  for (const entry of state?.entries ?? []) {
    historyEvents.push({
      timestampMs: entry.timestampMs,
      tool: entry.tool,
      target: entry.target,
      status: entry.status
    })
  }
  let liveEvent: ToolLogEvent | undefined
  const tool = nonEmptyString(liveAction?.toolName)
  const liveTimestamp = validMs(liveAction?.timestampMs)
  if (tool && liveTimestamp !== undefined) {
    liveEvent = {
      timestampMs: liveTimestamp,
      tool,
      target: truncateToolTarget(liveAction?.toolInput ?? ''),
      status: 'live'
    }
  }
  const fallbackStart = historyEvents.length
    ? Math.min(...historyEvents.map((event) => event.timestampMs))
    : undefined
  return composeWorkerToolLog({
    telemetryAvailable: state?.telemetryAvailable === true,
    events: historyEvents,
    liveAction: liveEvent,
    startMs: validMs(options.startMs) ?? fallbackStart,
    nowMs: options.nowMs,
    maxEntries: options.maxEntries
  })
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

function queryRows<T>(db: SqliteDatabase | null, sql: string, params: unknown[] = []): T[] | null {
  if (!db) return null
  try {
    return db.prepare(sql).all(...params) as T[]
  } catch {
    return null
  }
}

function safeTableRows<T>(
  db: SqliteDatabase | null,
  table: string,
  columns: readonly string[]
): T[] {
  if (!db) return []
  const info = queryRows<{ name?: unknown }>(db, `PRAGMA table_info(${table})`)
  if (!info || info.length === 0) return []
  const available = new Set(
    info.map((row) => nonEmptyString(row.name)?.toLowerCase()).filter(Boolean)
  )
  const selected = columns
    .map((column) =>
      available.has(column.toLowerCase()) ? column : `NULL AS ${column}`
    )
    .join(', ')
  return queryRows<T>(db, `SELECT ${selected} FROM ${table}`) ?? []
}

function normalizeEngine(
  agent: string | null | undefined,
  provider: string | undefined
): 'opencode' | 'antigravity' | 'other' {
  const classify = (value: string | undefined): 'opencode' | 'antigravity' | 'other' => {
    const clean = (value ?? '').trim().toLowerCase()
    if (!clean) return 'other'
    if (clean === 'antigravity' || clean.startsWith('antigravity/') || clean.startsWith('gemini')) {
      return 'antigravity'
    }
    if (clean === 'opencode' || clean.startsWith('opencode/')) return 'opencode'
    return 'other'
  }
  const fromAgent = classify(agent ?? undefined)
  if (fromAgent !== 'other') return fromAgent
  return classify(provider)
}

function liveEventFromInput(input: WorkerToolLogInput): ToolLogEvent | undefined {
  const tool = nonEmptyString(input.liveAction?.toolName)
  const timestampMs = validMs(input.liveAction?.timestampMs)
  if (!tool || timestampMs === undefined) return undefined
  return {
    timestampMs,
    tool,
    target: truncateToolTarget(input.liveAction?.toolInput ?? ''),
    status: 'live'
  }
}

function unavailableState(input: WorkerToolLogInput, nowMs: number): WorkerToolLogState {
  return composeWorkerToolLog({
    telemetryAvailable: false,
    events: [],
    liveAction: liveEventFromInput(input),
    nowMs
  })
}

interface ContextToolRow {
  id?: unknown
  assignee_orca_session_id?: unknown
  dispatched_at?: unknown
}

interface DomainToolRow {
  session_id?: unknown
  record_json?: unknown
}

function parseDomainToolSession(row: DomainToolRow): {
  provider?: string
  nativeIds: string[]
} {
  let parsed: unknown = row.record_json
  if (typeof row.record_json === 'string') {
    try {
      parsed = JSON.parse(row.record_json)
    } catch {
      return { nativeIds: [] }
    }
  }
  if (!isRecord(parsed)) return { nativeIds: [] }
  const provider = nonEmptyString(parsed.provider)
  const nativeIds: string[] = []
  const seen = new Set<string>()
  const chain = parsed.providerHandleChain
  if (Array.isArray(chain)) {
    for (const entry of chain) {
      if (!isRecord(entry) || !isRecord(entry.handle)) continue
      const handle = entry.handle
      const nativeId =
        nonEmptyString(handle.nativeId) ??
        nonEmptyString(handle.sessionId) ??
        nonEmptyString(handle.threadId)
      if (!nativeId) continue
      const key = nativeId.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      nativeIds.push(nativeId)
    }
  }
  return { ...(provider ? { provider } : {}), nativeIds }
}

function readOpencodeToolRows(
  db: SqliteDatabase | null,
  nativeIds: readonly string[],
  startMs: number,
  nowMs: number
): OpencodePartRow[] | null {
  if (!db || nativeIds.length === 0) return null
  const placeholders = nativeIds.map(() => '?').join(', ')
  const sql = `SELECT time_created, data FROM part
    WHERE session_id IN (${placeholders}) AND time_created >= ? AND time_created <= ?
    ORDER BY time_created DESC LIMIT 500`
  return queryRows<OpencodePartRow>(db, sql, [...nativeIds, startMs, nowMs])
}

/** Coleta o mini-log somente dos workers ativos informados; nunca lança. */
export async function readWorkerToolLogs(
  options: WorkerToolLogReadOptions
): Promise<Record<string, WorkerToolLogState>> {
  const workers = options.workers ?? []
  const nowMs =
    typeof options.now === 'number' && Number.isFinite(options.now)
      ? options.now
      : Date.now()
  const result: Record<string, WorkerToolLogState> = {}
  if (workers.length === 0) return result

  const sqlite = await loadSqliteModule()
  const paths = resolveLocalUsagePaths(options)
  const antigravitySessionsDir = resolveAntigravitySessionsDir({
    homedir: options.homedir,
    platform: options.platform,
    env: options.env,
    orcaDataDir: options.orcaDataDir,
    sessionsDir: options.antigravitySessionsDir
  })
  const orchestrationDb = openReadOnly(sqlite, paths.orchestrationDb)
  const domainDb = openReadOnly(sqlite, paths.agentSessionDomainDb)
  const opencodeDb = openReadOnly(sqlite, paths.opencodeDb)

  try {
    const contextRows = safeTableRows<ContextToolRow>(orchestrationDb, 'dispatch_contexts', [
      'id',
      'assignee_orca_session_id',
      'dispatched_at'
    ])
    const contexts = new Map<string, { sessionId?: string; dispatchedAtMs?: number }>()
    for (const row of contextRows) {
      const dispatchId = nonEmptyString(row.id)
      if (!dispatchId) continue
      contexts.set(dispatchId, {
        ...(nonEmptyString(row.assignee_orca_session_id)
          ? { sessionId: nonEmptyString(row.assignee_orca_session_id) }
          : {}),
        ...(parseUtcTimestampMs(row.dispatched_at) !== undefined
          ? { dispatchedAtMs: parseUtcTimestampMs(row.dispatched_at) }
          : {})
      })
    }

    const domainRows = safeTableRows<DomainToolRow>(domainDb, 'agent_session_records', [
      'session_id',
      'record_json'
    ])
    const domainBySession = new Map<string, { provider?: string; nativeIds: string[] }>()
    for (const row of domainRows) {
      const sessionId = nonEmptyString(row.session_id)?.toLowerCase()
      if (!sessionId) continue
      domainBySession.set(sessionId, parseDomainToolSession(row))
    }

    for (const worker of workers) {
      const dispatchId = nonEmptyString(worker.dispatchId)
      if (!dispatchId) continue
      const context = contexts.get(dispatchId)
      const sessionId =
        nonEmptyString(worker.sessionId) ?? context?.sessionId
      const dispatchedAtMs =
        validMs(worker.dispatchedAtMs) ?? context?.dispatchedAtMs
      const domain = sessionId ? domainBySession.get(sessionId.toLowerCase()) : undefined
      const engine = normalizeEngine(worker.agent, domain?.provider)
      const explicitNatives = (worker.nativeIds ?? [])
        .map((id) => nonEmptyString(id))
        .filter((id): id is string => Boolean(id))
      const nativeIds = explicitNatives.length > 0 ? [...new Set(explicitNatives)] : domain?.nativeIds ?? []
      const liveEvent = liveEventFromInput(worker)
      if (dispatchedAtMs === undefined || nativeIds.length === 0) {
        result[dispatchId] = unavailableState(worker, nowMs)
        continue
      }

      if (engine === 'opencode') {
        const rows = readOpencodeToolRows(opencodeDb, nativeIds, dispatchedAtMs, nowMs)
        if (rows === null) {
          result[dispatchId] = unavailableState(worker, nowMs)
          continue
        }
        const events = parseOpencodeToolParts(rows)
        result[dispatchId] = composeWorkerToolLog({
          telemetryAvailable: true,
          events,
          liveAction: liveEvent,
          startMs: dispatchedAtMs,
          nowMs
        })
        continue
      }

      if (engine === 'antigravity') {
        if (worker.chatTelemetryAvailable === false) {
          result[dispatchId] = unavailableState(worker, nowMs)
          continue
        }
        let transcript: ReturnType<typeof readAntigravityTranscript> = null
        for (const nativeId of nativeIds) {
          try {
            transcript = readAntigravityTranscript(nativeId, {
              sessionsDir: antigravitySessionsDir,
              now: nowMs
            })
          } catch {
            transcript = null
          }
          if (transcript) break
        }
        const resolvedFlag =
          typeof worker.chatTelemetryAvailable === 'boolean'
            ? worker.chatTelemetryAvailable
            : transcript !== null
        if (!transcript || resolvedFlag !== true) {
          result[dispatchId] = unavailableState(worker, nowMs)
          continue
        }
        let rawTranscript: string
        try {
          rawTranscript = readFileSync(transcript.filePath, 'utf8')
        } catch {
          result[dispatchId] = unavailableState(worker, nowMs)
          continue
        }
        const events = parseAntigravityToolTranscript(rawTranscript, {
          startMs: dispatchedAtMs,
          endMs: nowMs
        })
        result[dispatchId] = composeWorkerToolLog({
          telemetryAvailable: true,
          events,
          liveAction: liveEvent,
          startMs: dispatchedAtMs,
          nowMs
        })
        continue
      }

      result[dispatchId] = unavailableState(worker, nowMs)
    }
    return result
  } catch {
    for (const worker of workers) {
      const dispatchId = nonEmptyString(worker.dispatchId)
      if (dispatchId && !result[dispatchId]) result[dispatchId] = unavailableState(worker, nowMs)
    }
    return result
  } finally {
    closeQuietly(orchestrationDb)
    closeQuietly(domainDb)
    closeQuietly(opencodeDb)
  }
}
