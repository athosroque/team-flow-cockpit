import type {
  DispatchTimingStatus,
  TokenRound,
  TokenRoundSeries,
  TokenUsageSummary
} from '../../types'
import {
  readAntigravityTranscript,
  resolveAntigravitySessionsDir
} from '../antigravity-telemetry'
import {
  MIN_VALID_TIMESTAMP_MS as MIN_VALID_MS,
  resolveLocalUsagePaths,
  type LocalUsageDbPaths
} from '../local-runtime'
import { normalizeOrcaSessionId } from '../orca-session'
import {
  readOpenCodeSessionWatermark,
  type OpenCodeSessionWatermark,
  type RoundDetailsSqliteDatabase
} from '../round-details-reader'
import { hasTokenUsage } from '../usage-format'
import { detectCacheMissRound } from '../usage-rounds'
import {
  MAX_ROUNDS_PAYLOAD,
  closeQuietly,
  extractHandleEntries,
  finiteNumber,
  isRecord,
  loadSqliteModule,
  nonEmptyString,
  openReadOnly,
  queryRows,
  uniqueNativeIds,
  type DomainDbRow,
  type LocalUsageReadOptions,
  type SessionTotalsDbRow,
  type SqliteDatabase,
  type SqliteStatement
} from './sqlite-readers'

export function emptyTokens(): TokenUsageSummary {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
}

export function sanitizeCount(value: unknown): number {
  const n = finiteNumber(value)
  return n !== undefined && n > 0 ? n : 0
}

export function addTokenTotals(
  target: TokenUsageSummary,
  source: TokenUsageSummary
): TokenUsageSummary {
  target.input += source.input
  target.output += source.output
  target.cacheRead += source.cacheRead
  target.cacheWrite += source.cacheWrite
  target.reasoning += source.reasoning
  if (typeof source.cost === 'number' && Number.isFinite(source.cost) && source.cost > 0) {
    target.cost = (target.cost ?? 0) + source.cost
  }
  return target
}

export function finalizeTokens(totals: TokenUsageSummary): TokenUsageSummary | undefined {
  if (!hasTokenUsage(totals)) return undefined
  const result: TokenUsageSummary = {
    input: Math.round(totals.input),
    output: Math.round(totals.output),
    cacheRead: Math.round(totals.cacheRead),
    cacheWrite: Math.round(totals.cacheWrite),
    reasoning: Math.round(totals.reasoning)
  }
  if (typeof totals.cost === 'number' && Number.isFinite(totals.cost) && totals.cost > 0) {
    result.cost = totals.cost
  }
  return result
}

export function sessionTokensFromRow(row: SessionTotalsDbRow | undefined): TokenUsageSummary | undefined {
  if (!row) return undefined
  const totals = emptyTokens()
  totals.input = sanitizeCount(row.tokens_input)
  totals.output = sanitizeCount(row.tokens_output)
  totals.reasoning = sanitizeCount(row.tokens_reasoning)
  totals.cacheRead = sanitizeCount(row.tokens_cache_read)
  totals.cacheWrite = sanitizeCount(row.tokens_cache_write)
  const cost = finiteNumber(row.cost)
  if (cost !== undefined && cost > 0) totals.cost = cost
  return finalizeTokens(totals)
}

interface MessageRoundDbRow {
  id?: unknown
  time_created?: unknown
  data?: unknown
}

export interface ParsedTokenRound {
  id: string
  round: TokenRound
  reasoning: number
  cost: number
  provider?: 'opencode' | 'antigravity' | 'other'
  model?: string
}

interface OpenCodeSessionRoundsCacheEntry {
  watermark: OpenCodeSessionWatermark
  rounds: ParsedTokenRound[]
  messageIds: string[]
}

const MAX_OPENCODE_SESSION_CACHE_ENTRIES = 256
const MAX_OPCODE_MESSAGE_ID_SESSIONS = 512
const MAX_ANTIGRAVITY_PATH_SESSIONS = 512

const opencodeSessionRoundsCache = new Map<string, OpenCodeSessionRoundsCacheEntry>()
const opencodeMessageIdsBySession = new Map<string, string[]>()
const antigravityTranscriptPathBySession = new Map<string, string>()

let lastLocalUsagePaths: LocalUsageDbPaths | null = null
let lastAntigravitySessionsDir: string | null = null

export function rememberLocalUsagePaths(paths: LocalUsageDbPaths): void {
  lastLocalUsagePaths = paths
}

export function rememberAntigravitySessionsDir(dir: string): void {
  lastAntigravitySessionsDir = dir
}

function rememberBounded<T>(
  map: Map<string, T>,
  key: string,
  value: T,
  maxEntries: number
): void {
  if (!key) return
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  while (map.size > maxEntries) {
    const oldest = map.keys().next()
    if (oldest.done) break
    map.delete(oldest.value)
  }
}

function sameOpenCodeWatermark(
  left: OpenCodeSessionWatermark,
  right: OpenCodeSessionWatermark
): boolean {
  return (
    left.count === right.count &&
    left.maxTimeUpdated === right.maxTimeUpdated &&
    left.maxRowId === right.maxRowId
  )
}

function sessionLookupKeys(sessionId: string): string[] {
  const raw = (sessionId ?? '').trim().toLowerCase()
  if (!raw) return []
  const keys = [raw]
  const normalized = normalizeOrcaSessionId(raw)
  if (normalized) {
    const clean = normalized.trim().toLowerCase()
    if (clean && !keys.includes(clean)) keys.push(clean)
  }
  return keys
}

function rememberOpencodeMessageIds(sessionId: string, messageIds: readonly string[]): void {
  const ids = [...messageIds]
  for (const key of sessionLookupKeys(sessionId)) {
    rememberBounded(opencodeMessageIdsBySession, key, ids, MAX_OPCODE_MESSAGE_ID_SESSIONS)
  }
}

export function rememberAntigravityTranscriptPath(sessionId: string, filePath: string): void {
  if (!filePath) return
  for (const key of sessionLookupKeys(sessionId)) {
    rememberBounded(
      antigravityTranscriptPathBySession,
      key,
      filePath,
      MAX_ANTIGRAVITY_PATH_SESSIONS
    )
  }
}

/** Remove os caches incrementais em memória (útil em testes/deactivate). */
export function clearLocalUsageCaches(): void {
  opencodeSessionRoundsCache.clear()
  opencodeMessageIdsBySession.clear()
  antigravityTranscriptPathBySession.clear()
  lastLocalUsagePaths = null
  lastAntigravitySessionsDir = null
}

/** `messageId` da rodada `roundIndex` (assistant) da sessão OpenCode, se já cacheada. */
export function getCachedOpenCodeMessageId(
  sessionId: string,
  roundIndex: number
): string | undefined {
  if (!Number.isInteger(roundIndex) || roundIndex < 0) return undefined
  for (const key of sessionLookupKeys(sessionId)) {
    const ids = opencodeMessageIdsBySession.get(key)
    const id = ids?.[roundIndex]
    if (typeof id === 'string' && id) return id
  }
  return undefined
}

/** Caminho do `transcript.jsonl` resolvido via `providerHandleChain` para a sessão. */
export function getCachedAntigravityTranscriptPath(sessionId: string): string | undefined {
  for (const key of sessionLookupKeys(sessionId)) {
    const filePath = antigravityTranscriptPathBySession.get(key)
    if (filePath) return filePath
  }
  return undefined
}

function preferExistingPath(requested: string, fallback: string | undefined): string {
  try {
    if (requested && existsSync(requested)) return requested
  } catch {
    // caminho inacessível: tenta o fallback
  }
  try {
    if (fallback && existsSync(fallback)) return fallback
  } catch {
    // fallback também inacessível
  }
  return requested || fallback || ''
}

/** Abre o `opencode.db` em `mode=ro` para leitura sob demanda de detalhes de rodada. */
export async function openLocalOpencodeReadOnly(
  options: LocalUsageReadOptions = {}
): Promise<{ db: RoundDetailsSqliteDatabase | null; close(): void }> {
  const sqlite = await loadSqliteModule()
  if (!sqlite) return { db: null, close: () => undefined }
  const paths = resolveLocalUsagePaths(options)
  const explicit = Boolean(options.paths || options.opencodeDbPath)
  const file = explicit
    ? preferExistingPath(paths.opencodeDb, lastLocalUsagePaths?.opencodeDb)
    : preferExistingPath(lastLocalUsagePaths?.opencodeDb ?? '', paths.opencodeDb)
  const db = openReadOnly(sqlite, file)
  return {
    db: db as unknown as RoundDetailsSqliteDatabase | null,
    close: () => closeQuietly(db)
  }
}

/**
 * Resolve o `transcript.jsonl` do Antigravity para uma sessão Orca via `providerHandleChain`
 * em `agent-session-domain.db` (`mode=ro`), atualizando o cache `sessionId -> path`.
 */
export async function resolveAntigravityTranscriptPath(
  sessionId: string,
  options: LocalUsageReadOptions = {}
): Promise<string | undefined> {
  const cached = getCachedAntigravityTranscriptPath(sessionId)
  if (cached) return cached
  const keys = sessionLookupKeys(sessionId)
  if (keys.length === 0) return undefined
  const sqlite = await loadSqliteModule()
  if (!sqlite) return undefined
  const paths = resolveLocalUsagePaths(options)
  const explicit = Boolean(options.paths)
  const domainPath = explicit
    ? preferExistingPath(
        paths.agentSessionDomainDb,
        lastLocalUsagePaths?.agentSessionDomainDb
      )
    : preferExistingPath(
        lastLocalUsagePaths?.agentSessionDomainDb ?? '',
        paths.agentSessionDomainDb
      )
  const domainDb = openReadOnly(sqlite, domainPath)
  if (!domainDb) return undefined
  try {
    const sessionsDir =
      options.antigravitySessionsDir?.trim() ||
      lastAntigravitySessionsDir ||
      resolveAntigravitySessionsDir({
        homedir: options.homedir,
        platform: options.platform,
        env: options.env,
        orcaDataDir: options.orcaDataDir
      })
    if (!sessionsDir) return undefined
    const now =
      typeof options.now === 'number' && Number.isFinite(options.now)
        ? options.now
        : Date.now()
    const targetKeys = new Set(keys)
    const rows = queryRows<DomainDbRow>(
      domainDb,
      'SELECT session_id, record_json FROM agent_session_records'
    )
    for (const row of rows) {
      const rowSession = nonEmptyString(row.session_id)?.toLowerCase()
      if (!rowSession || !targetKeys.has(rowSession)) continue
      let parsed: unknown = row.record_json
      if (typeof row.record_json === 'string') {
        try {
          parsed = JSON.parse(row.record_json)
        } catch {
          continue
        }
      }
      if (!isRecord(parsed)) continue
      const entries = extractHandleEntries(parsed)
      for (const nativeId of uniqueNativeIds(entries)) {
        const transcript = readAntigravityTranscript(nativeId, {
          sessionsDir,
          now,
          ...(options.homedir ? { homedir: options.homedir } : {}),
          ...(options.platform ? { platform: options.platform } : {}),
          ...(options.env ? { env: options.env } : {}),
          ...(options.orcaDataDir ? { orcaDataDir: options.orcaDataDir } : {})
        })
        if (!transcript?.filePath) continue
        rememberAntigravityTranscriptPath(rowSession, transcript.filePath)
        rememberAntigravityTranscriptPath(nativeId, transcript.filePath)
        rememberAntigravityTranscriptPath(sessionId, transcript.filePath)
        return transcript.filePath
      }
    }
    return undefined
  } catch {
    return undefined
  } finally {
    closeQuietly(domainDb)
  }
}

/**
 * Lê todas as rodadas (`message.data.role === 'assistant'` com tokens > 0) de uma sessão
 * nativa; chamado apenas quando o watermark (`count`, `MAX(time_updated)`, `MAX(rowid)`) muda.
 */
function queryOpenCodeSessionRoundsUncached(
  db: SqliteDatabase,
  nativeId: string
): { rounds: ParsedTokenRound[]; messageIds: string[] } {
  let statement: SqliteStatement
  try {
    statement = db.prepare(
      `SELECT id, time_created, data
       FROM message
       WHERE session_id = ? AND json_valid(data)
         AND json_extract(data, '$.role') = 'assistant'
         AND (
           CAST(COALESCE(json_extract(data, '$.tokens.total'), 0) AS INTEGER) > 0
           OR (
             CAST(COALESCE(json_extract(data, '$.tokens.input'), 0) AS INTEGER)
             + CAST(COALESCE(json_extract(data, '$.tokens.output'), 0) AS INTEGER)
             + CAST(COALESCE(json_extract(data, '$.tokens.reasoning'), 0) AS INTEGER)
             + CAST(COALESCE(json_extract(data, '$.tokens.cache.read'), 0) AS INTEGER)
             + CAST(COALESCE(json_extract(data, '$.tokens.cache.write'), 0) AS INTEGER)
           ) > 0
         )
       ORDER BY time_created ASC, id ASC`
    )
  } catch {
    return { rounds: [], messageIds: [] }
  }
  let rows: MessageRoundDbRow[]
  try {
    rows = statement.all(nativeId) as MessageRoundDbRow[]
  } catch {
    return { rounds: [], messageIds: [] }
  }
  const parsedRounds: ParsedTokenRound[] = []
  const messageIds: string[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    const atMs = finiteNumber(row.time_created)
    if (atMs === undefined || atMs < MIN_VALID_MS) continue
    let parsed: unknown = row.data
    if (typeof row.data === 'string') {
      try {
        parsed = JSON.parse(row.data)
      } catch {
        continue
      }
    }
    if (!isRecord(parsed) || nonEmptyString(parsed.role) !== 'assistant') continue
    const tokens = isRecord(parsed.tokens) ? parsed.tokens : undefined
    if (!tokens) continue
    const cache = isRecord(tokens.cache) ? tokens.cache : undefined
    const input = sanitizeCount(tokens.input)
    const output = sanitizeCount(tokens.output)
    const reasoning = sanitizeCount(tokens.reasoning)
    const cacheRead = sanitizeCount(cache?.read)
    const cacheWrite = sanitizeCount(cache?.write)
    const reportedTotal = sanitizeCount(tokens.total)
    if (reportedTotal <= 0 && input + output + reasoning + cacheRead + cacheWrite <= 0) {
      continue
    }
    const rowId = nonEmptyString(row.id)
    const idKey = rowId ?? `${nativeId}:${atMs}:${parsedRounds.length}`
    if (seen.has(idKey)) continue
    seen.add(idKey)
    const rawCost = finiteNumber(parsed.cost)
    const providerId = nonEmptyString(parsed.providerID)
    const modelId = nonEmptyString(parsed.modelID)
    const flatModel = nonEmptyString(parsed.model)
    const roundModel = modelId
      ? providerId
        ? `${providerId}/${modelId}`
        : modelId
      : flatModel
    parsedRounds.push({
      id: `${atMs}:${idKey}`,
      provider: 'opencode',
      ...(roundModel ? { model: roundModel } : {}),
      round: {
        atMs,
        input,
        cacheRead,
        cacheWrite,
        context: input + cacheRead + cacheWrite,
        output
      },
      reasoning,
      cost: rawCost !== undefined && rawCost > 0 ? rawCost : 0
    })
    messageIds.push(rowId ?? '')
  }
  return { rounds: parsedRounds, messageIds }
}

export function getOpenCodeSessionRounds(
  db: SqliteDatabase | null,
  dbPath: string,
  nativeId: string
): ParsedTokenRound[] {
  if (!db || !nativeId) return []
  const cacheKey = `${dbPath}\u0000${nativeId}`
  const watermark = readOpenCodeSessionWatermark(
    db as unknown as RoundDetailsSqliteDatabase,
    nativeId
  )
  const cached = opencodeSessionRoundsCache.get(cacheKey)
  if (cached && sameOpenCodeWatermark(cached.watermark, watermark)) {
    rememberOpencodeMessageIds(nativeId, cached.messageIds)
    return cached.rounds
  }
  const fresh = queryOpenCodeSessionRoundsUncached(db, nativeId)
  const entry: OpenCodeSessionRoundsCacheEntry = {
    watermark,
    rounds: fresh.rounds,
    messageIds: fresh.messageIds
  }
  if (!opencodeSessionRoundsCache.has(cacheKey)) {
    while (opencodeSessionRoundsCache.size >= MAX_OPENCODE_SESSION_CACHE_ENTRIES) {
      const oldest = opencodeSessionRoundsCache.keys().next()
      if (oldest.done) break
      opencodeSessionRoundsCache.delete(oldest.value)
    }
  }
  opencodeSessionRoundsCache.set(cacheKey, entry)
  rememberOpencodeMessageIds(nativeId, fresh.messageIds)
  return fresh.rounds
}

export function tokensFromRounds(rounds: readonly ParsedTokenRound[]): TokenUsageSummary | undefined {
  if (rounds.length === 0) return undefined
  const totals = emptyTokens()
  for (const entry of rounds) {
    totals.input += entry.round.input
    totals.output += entry.round.output
    totals.cacheRead += entry.round.cacheRead
    totals.cacheWrite += entry.round.cacheWrite
    totals.reasoning += entry.reasoning
    if (entry.cost > 0) totals.cost = (totals.cost ?? 0) + entry.cost
  }
  return finalizeTokens(totals)
}

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle]
  return (sorted[middle - 1] + sorted[middle]) / 2
}

export function buildCleanRoundSeries(options: {
  contextBoundary?: boolean
  clearedAtMs?: number
} = {}): TokenRoundSeries {
  return {
    rounds: [],
    total: 0,
    medianContext: 0,
    peakContext: 0,
    peakRound: 0,
    lastContext: 0,
    missCount: 0,
    clean: true,
    ...(options.contextBoundary ? { contextBoundary: true } : {}),
    ...(options.clearedAtMs !== undefined ? { clearedAtMs: options.clearedAtMs } : {})
  }
}

export function buildRoundSeries(
  parsedRounds: readonly ParsedTokenRound[],
  contextBoundary = false,
  clearedAtMs?: number
): TokenRoundSeries | undefined {
  if (parsedRounds.length === 0) return undefined
  const contexts = parsedRounds.map((entry) => entry.round.context)
  let peakContext = contexts[0]
  let peakRound = 1
  for (let index = 1; index < contexts.length; index += 1) {
    if (contexts[index] > peakContext) {
      peakContext = contexts[index]
      peakRound = index + 1
    }
  }
  const lastRound = parsedRounds[parsedRounds.length - 1].round
  const cacheMissFlags: boolean[] = new Array(parsedRounds.length).fill(false)
  let missCount = 0
  for (let index = 1; index < parsedRounds.length; index += 1) {
    const previous = parsedRounds[index - 1].round
    const current = parsedRounds[index].round
    if (detectCacheMissRound(current, previous, index + 1, cacheMissFlags[index - 1])) {
      cacheMissFlags[index] = true
      missCount += 1
    }
  }
  const payloadStart = Math.max(0, parsedRounds.length - MAX_ROUNDS_PAYLOAD)
  const rounds = parsedRounds.slice(payloadStart).map((entry, offset) => {
    const flagged = cacheMissFlags[payloadStart + offset]
    return flagged ? { ...entry.round, cacheMiss: true } : { ...entry.round }
  })
  return {
    rounds,
    total: parsedRounds.length,
    medianContext: medianOf(contexts),
    peakContext,
    peakRound,
    lastContext: lastRound.context,
    missCount,
    ...(contextBoundary ? { contextBoundary: true } : {}),
    ...(contextBoundary && clearedAtMs !== undefined ? { clearedAtMs } : {})
  }
}

export function lookupNatives(map: Map<string, string[]>, sessionId: unknown): string[] {
  const key = nonEmptyString(sessionId)?.toLowerCase()
  if (!key) return []
  return map.get(key) ?? []
}

export function resolveDispatchTiming(input: {
  dispatchedAtMs?: number
  completedAtMs?: number
  workerState?: string
  dispatchStatus?: string
  itemClosed: boolean
}): DispatchTimingStatus {
  const { dispatchedAtMs, completedAtMs } = input
  if (
    dispatchedAtMs !== undefined &&
    completedAtMs !== undefined &&
    completedAtMs >= dispatchedAtMs
  ) {
    return 'completed'
  }
  if (dispatchedAtMs === undefined) return 'no-end'
  if (input.itemClosed) return 'no-end'
  const status = (input.dispatchStatus ?? '').trim().toLowerCase()
  const state = (input.workerState ?? '').trim().toLowerCase()
  const activeContext = status === '' || status === 'pending' || status === 'dispatched'
  const terminalState =
    state === 'succeeded' ||
    state === 'failed' ||
    state === 'stopped' ||
    state === 'abandoned' ||
    state === 'stop_unknown' ||
    state === 'start_unknown'
  if (activeContext && !terminalState) return 'running'
  return 'no-end'
}

export function nextDispatchStartMs(
  startsByNative: Map<string, number[]>,
  nativeIds: readonly string[],
  dispatchedAtMs: number
): number | undefined {
  let next: number | undefined
  for (const nativeId of nativeIds) {
    const starts = startsByNative.get(nativeId)
    if (!starts) continue
    for (const start of starts) {
      if (start > dispatchedAtMs && (next === undefined || start < next)) next = start
    }
  }
  return next
}
