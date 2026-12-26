// Leitura lazy read-only dos detalhes de tools de uma rodada:
// OpenCode (`opencode.db` em `mode=ro`) e Antigravity (`transcript.jsonl` compacto com seek indexado).
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { parseUtcTimestampMs } from './local-runtime'

export const MAX_ROUND_TOOL_TARGET_CHARS = 120
export const MAX_ROUND_TOOL_ERROR_CHARS = 160
export const MAX_ROUND_DETAILS_CACHE_ENTRIES = 256

const OPENCODE_WATERMARK_SQL = `
  SELECT COUNT(*) AS cnt,
         COALESCE(MAX(time_updated), 0) AS max_updated,
         COALESCE(MAX(rowid), 0) AS max_rowid
  FROM message
  WHERE session_id = ?
`

const OPENCODE_ROUND_MESSAGE_SQL = `
  SELECT id, time_created FROM message
  WHERE session_id = ? AND json_extract(data, '$.role') = 'assistant'
  ORDER BY time_created, id
  LIMIT 1 OFFSET ?
`

const OPENCODE_ROUND_TOOLS_SQL = `
  SELECT
    id,
    json_extract(data, '$.tool') AS tool,
    json_extract(data, '$.state.status') AS status,
    COALESCE(
      json_extract(data, '$.state.title'),
      json_extract(data, '$.state.input.filePath'),
      json_extract(data, '$.state.input.path'),
      json_extract(data, '$.state.input.command'),
      json_extract(data, '$.state.input.pattern')
    ) AS target,
    json_extract(data, '$.state.time.start') AS start_ms,
    json_extract(data, '$.state.time.end') AS end_ms,
    json_extract(data, '$.state.error') AS err
  FROM part
  WHERE message_id = ?
    AND json_extract(data, '$.type') = 'tool'
  ORDER BY id
`

export type RoundToolStatus = 'completed' | 'error' | 'running' | 'pending' | 'unknown'

export interface RoundToolDetail {
  id?: string
  tool: string
  status: RoundToolStatus
  target: string
  durMs?: number
  durSecApprox?: number
  exitCode?: number
  error?: string
}

export interface RoundDetailsRequest {
  provider: 'opencode' | 'antigravity'
  sessionId: string
  roundIndex: number
  messageId?: string
  transcriptPath?: string
}

export interface RoundDetailsResponse {
  ok: boolean
  provider: 'opencode' | 'antigravity'
  sessionId: string
  roundIndex: number
  messageId?: string
  tools: RoundToolDetail[]
  partial?: boolean
  durationResolution: 'ms' | 'sec'
  error?: string
}

export interface OpenCodeSessionWatermark {
  count: number
  maxTimeUpdated: number
  maxRowId: number
}

export interface TranscriptRoundOffset {
  roundIndex: number
  plannerByteOffset: number
  plannerByteLength: number
  blockEndByteOffset: number
}

export interface TranscriptRoundIndex {
  path: string
  mtimeNs: bigint
  size: number
  roundOffsets: TranscriptRoundOffset[]
}

export interface RoundDetailsSqliteStatement {
  all(...params: unknown[]): unknown[]
}

export interface RoundDetailsSqliteDatabase {
  prepare(sql: string): RoundDetailsSqliteStatement
}

export interface OpenCodeRoundDetailsInput {
  sessionId: string
  roundIndex: number
  messageId?: string
}

export interface AntigravityRoundDetailsInput {
  sessionId: string
  roundIndex: number
  transcriptPath: string
}

export interface RoundDetailsReadDeps {
  opencodeDb?: RoundDetailsSqliteDatabase | null
  transcriptIndexCache?: TranscriptIndexCache
  memoryCache?: RoundDetailsMemoryCache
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

function nonNegativeInt(value: unknown): number {
  const asNumber = finiteNumber(value)
  return asNumber !== undefined && asNumber >= 0 ? Math.round(asNumber) : 0
}

function safeJsonString(value: unknown): string {
  try {
    return JSON.stringify(value) ?? ''
  } catch {
    return ''
  }
}

/** Normaliza para uma única linha limpa (sem quebras/repetições de espaço). */
export function collapseRoundToolText(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text =
    typeof value === 'string'
      ? value
      : typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : safeJsonString(value)
  return text.replace(/\s+/g, ' ').trim()
}

/** Trunca texto de tool em `<= maxChars` (default 120), com `…` quando corta. */
export function truncateRoundToolText(
  value: unknown,
  maxChars = MAX_ROUND_TOOL_TARGET_CHARS
): string {
  const clean = collapseRoundToolText(value)
  if (maxChars <= 0) return ''
  if (clean.length <= maxChars) return clean
  if (maxChars === 1) return '…'
  return `${clean.slice(0, maxChars - 1)}…`
}

function optionalRoundText(value: unknown, maxChars: number): string | undefined {
  if (value === null || value === undefined) return undefined
  const text = truncateRoundToolText(value, maxChars)
  return text ? text : undefined
}

function shortError(error: unknown, fallback: string): string {
  if (error instanceof Error) return truncateRoundToolText(error.message || fallback, MAX_ROUND_TOOL_ERROR_CHARS)
  const text = truncateRoundToolText(error, MAX_ROUND_TOOL_ERROR_CHARS)
  return text || fallback
}

function opencodeFailure(
  sessionId: string,
  roundIndex: number,
  error: string
): RoundDetailsResponse {
  return {
    ok: false,
    provider: 'opencode',
    sessionId,
    roundIndex,
    tools: [],
    durationResolution: 'ms',
    error
  }
}

function antigravityFailure(
  sessionId: string,
  roundIndex: number,
  error: string
): RoundDetailsResponse {
  return {
    ok: false,
    provider: 'antigravity',
    sessionId,
    roundIndex,
    tools: [],
    durationResolution: 'sec',
    error
  }
}

export function readOpenCodeSessionWatermark(
  db: RoundDetailsSqliteDatabase | null | undefined,
  sessionId: string
): OpenCodeSessionWatermark {
  const empty: OpenCodeSessionWatermark = { count: 0, maxTimeUpdated: 0, maxRowId: 0 }
  if (!db || !nonEmptyString(sessionId)) return empty
  try {
    const rows = db.prepare(OPENCODE_WATERMARK_SQL).all(sessionId)
    const row = rows[0]
    if (!isRecord(row)) return empty
    return {
      count: nonNegativeInt(row.cnt),
      maxTimeUpdated: nonNegativeInt(row.max_updated),
      maxRowId: nonNegativeInt(row.max_rowid)
    }
  } catch {
    return empty
  }
}

function normalizeOpenCodeStatus(rawStatus: unknown, hasError: boolean): RoundToolStatus {
  const status = (nonEmptyString(rawStatus) ?? '').toLowerCase()
  if (status === 'completed' || status === 'complete' || status === 'done' || status === 'ok') {
    return 'completed'
  }
  if (status === 'error' || status === 'failed') return 'error'
  if (status === 'running' || status === 'in_progress') return 'running'
  if (status === 'pending') return 'pending'
  return hasError ? 'error' : 'unknown'
}

function buildOpenCodeToolDetail(row: Record<string, unknown>): RoundToolDetail {
  const id = nonEmptyString(row.id)
  const tool = nonEmptyString(row.tool)
  const errorText = optionalRoundText(row.err, MAX_ROUND_TOOL_ERROR_CHARS)
  const status = normalizeOpenCodeStatus(row.status, Boolean(errorText))
  const startMs = finiteNumber(row.start_ms)
  const endMs = finiteNumber(row.end_ms)
  const durMs =
    startMs !== undefined && endMs !== undefined
      ? Math.max(0, Math.round(endMs - startMs))
      : undefined
  return {
    ...(id ? { id } : {}),
    tool: tool ?? 'unknown',
    status,
    target: truncateRoundToolText(row.target, MAX_ROUND_TOOL_TARGET_CHARS),
    ...(durMs !== undefined ? { durMs } : {}),
    ...(status === 'error' && errorText ? { error: errorText } : {})
  }
}

export function readOpenCodeRoundDetails(
  db: RoundDetailsSqliteDatabase | null | undefined,
  input: OpenCodeRoundDetailsInput
): RoundDetailsResponse {
  const { sessionId, roundIndex } = input
  if (!Number.isInteger(roundIndex) || roundIndex < 0) {
    return opencodeFailure(sessionId, roundIndex, 'invalid roundIndex')
  }
  if (!nonEmptyString(sessionId)) {
    return opencodeFailure(sessionId, roundIndex, 'invalid sessionId')
  }
  if (!db) {
    return opencodeFailure(sessionId, roundIndex, 'opencode database unavailable')
  }
  try {
    let messageId = nonEmptyString(input.messageId)
    if (messageId) {
      const existing = db
        .prepare('SELECT id FROM message WHERE id = ? AND session_id = ? LIMIT 1')
        .all(messageId, sessionId)
      if (existing.length === 0) {
        return opencodeFailure(sessionId, roundIndex, 'message not found')
      }
    } else {
      const rows = db.prepare(OPENCODE_ROUND_MESSAGE_SQL).all(sessionId, roundIndex)
      const row = rows[0]
      const resolvedId = isRecord(row) ? nonEmptyString(row.id) : undefined
      if (!resolvedId) {
        return opencodeFailure(sessionId, roundIndex, 'round not found')
      }
      messageId = resolvedId
    }

    const toolRows = db.prepare(OPENCODE_ROUND_TOOLS_SQL).all(messageId)
    const tools: RoundToolDetail[] = []
    for (const raw of toolRows) {
      if (!isRecord(raw)) continue
      tools.push(buildOpenCodeToolDetail(raw))
    }
    const partial = tools.some(
      (tool) => tool.status === 'running' || tool.status === 'pending'
    )
    return {
      ok: true,
      provider: 'opencode',
      sessionId,
      roundIndex,
      messageId,
      tools,
      ...(partial ? { partial: true } : {}),
      durationResolution: 'ms'
    }
  } catch (error) {
    return opencodeFailure(sessionId, roundIndex, shortError(error, 'opencode read failed'))
  }
}

function tryParseRecord(line: Buffer): Record<string, unknown> | undefined {
  const text = line.toString('utf8').trim()
  if (!text) return undefined
  try {
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function readByteSlice(filePath: string, start: number, length: number): Buffer | null {
  if (!Number.isFinite(start) || !Number.isFinite(length) || start < 0 || length < 0) return null
  if (length === 0) return Buffer.alloc(0)
  let fd: number | undefined
  try {
    fd = openSync(filePath, 'r')
    const buffer = Buffer.allocUnsafe(length)
    let filled = 0
    while (filled < length) {
      const bytesRead = readSync(fd, buffer, filled, length - filled, start + filled)
      if (bytesRead <= 0) break
      filled += bytesRead
    }
    return filled === length ? buffer : buffer.subarray(0, filled)
  } catch {
    return null
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        // fd já fechado/indisponível
      }
    }
  }
}

function splitBufferLines(buffer: Buffer): Buffer[] {
  const lines: Buffer[] = []
  let start = 0
  for (let index = 0; index < buffer.length; index += 1) {
    if (buffer[index] !== 0x0a) continue
    let end = index
    if (end > start && buffer[end - 1] === 0x0d) end -= 1
    lines.push(buffer.subarray(start, end))
    start = index + 1
  }
  if (start < buffer.length) {
    let end = buffer.length
    if (end > start && buffer[end - 1] === 0x0d) end -= 1
    lines.push(buffer.subarray(start, end))
  }
  return lines
}

interface CachedTranscriptEntry {
  index: TranscriptRoundIndex
  consumedBytes: number
}

interface IndexScanResult {
  offsets: TranscriptRoundOffset[]
  consumedBytes: number
}

function updateOffsetsFromBuffer(
  existingOffsets: readonly TranscriptRoundOffset[],
  buffer: Buffer,
  baseOffset: number,
  eofOffset: number
): IndexScanResult {
  const offsets = existingOffsets.map((offset) => ({ ...offset }))
  let cursor = 0
  let consumedBytes = baseOffset
  while (cursor < buffer.length) {
    const newlineIndex = buffer.indexOf(0x0a, cursor)
    const isFinalWithoutNewline = newlineIndex === -1
    const lineEnd = isFinalWithoutNewline ? buffer.length : newlineIndex
    let contentEnd = lineEnd
    if (contentEnd > cursor && buffer[contentEnd - 1] === 0x0d) contentEnd -= 1
    const record = tryParseRecord(buffer.subarray(cursor, contentEnd))
    if (!record) {
      if (isFinalWithoutNewline) break
      cursor = newlineIndex + 1
      consumedBytes = baseOffset + cursor
      continue
    }
    const lineStart = baseOffset + cursor
    if (record.source === 'MODEL' && record.type === 'PLANNER_RESPONSE') {
      const previous = offsets[offsets.length - 1]
      if (previous) previous.blockEndByteOffset = lineStart
      offsets.push({
        roundIndex: offsets.length,
        plannerByteOffset: lineStart,
        plannerByteLength: contentEnd - cursor,
        blockEndByteOffset: eofOffset
      })
    }
    cursor = lineEnd === buffer.length ? buffer.length : lineEnd + 1
    consumedBytes = baseOffset + cursor
  }
  const last = offsets[offsets.length - 1]
  if (last) last.blockEndByteOffset = eofOffset
  return { offsets, consumedBytes }
}

export class TranscriptIndexCache {
  private readonly entries = new Map<string, CachedTranscriptEntry>()

  clear(): void {
    this.entries.clear()
  }

  get size(): number {
    return this.entries.size
  }

  getIndex(transcriptPath: string): TranscriptRoundIndex | null {
    if (!nonEmptyString(transcriptPath)) return null
    let mtimeNs: bigint
    let size: number
    try {
      const stat = statSync(transcriptPath, { bigint: true })
      mtimeNs = BigInt(stat.mtimeNs)
      size = Number(stat.size)
    } catch {
      return null
    }
    const cached = this.entries.get(transcriptPath)
    if (cached && cached.index.mtimeNs === mtimeNs && cached.index.size === size) {
      return cached.index
    }

    let offsets: TranscriptRoundOffset[] = []
    let consumedBytes = 0
    if (cached && size > cached.index.size) {
      offsets = cached.index.roundOffsets.map((offset) => ({ ...offset }))
      consumedBytes = cached.consumedBytes
      const tail = readByteSlice(transcriptPath, consumedBytes, size - consumedBytes)
      if (!tail) return null
      const scan = updateOffsetsFromBuffer(offsets, tail, consumedBytes, consumedBytes + tail.length)
      offsets = scan.offsets
      consumedBytes = scan.consumedBytes
    } else {
      const content = readByteSlice(transcriptPath, 0, size)
      if (!content) return null
      const scan = updateOffsetsFromBuffer([], content, 0, content.length)
      offsets = scan.offsets
      consumedBytes = scan.consumedBytes
    }

    const index: TranscriptRoundIndex = {
      path: transcriptPath,
      mtimeNs,
      size,
      roundOffsets: offsets
    }
    this.entries.set(transcriptPath, { index, consumedBytes })
    return index
  }
}

function unquoteAgyString(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (typeof parsed === 'string') return parsed
      } catch {
        return trimmed.slice(1, -1)
      }
    }
    return trimmed
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value) || isRecord(value)) return safeJsonString(value)
  return ''
}

const ANTIGRAVITY_TARGET_KEYS = [
  'path',
  'filepath',
  'commandline',
  'command',
  'query',
  'target',
  'url'
] as const

function extractAntigravityTarget(args: unknown): string {
  if (!isRecord(args)) {
    return truncateRoundToolText(unquoteAgyString(args), MAX_ROUND_TOOL_TARGET_CHARS)
  }
  const entries = Object.entries(args)
  for (const key of ANTIGRAVITY_TARGET_KEYS) {
    const entry = entries.find(([candidate]) => candidate.toLowerCase() === key)
    if (!entry) continue
    const raw = unquoteAgyString(entry[1])
    if (!raw.trim()) continue
    return truncateRoundToolText(raw, MAX_ROUND_TOOL_TARGET_CHARS)
  }
  const strings = entries
    .map(([, value]) => unquoteAgyString(value))
    .filter((value) => value.trim().length > 0)
  if (strings.length > 0) {
    return truncateRoundToolText(strings[0], MAX_ROUND_TOOL_TARGET_CHARS)
  }
  return ''
}

function normalizeAntigravityStatus(rawStatus: unknown, hasGeneric: boolean): RoundToolStatus {
  if (!hasGeneric) return 'running'
  const status = (nonEmptyString(rawStatus) ?? '').toUpperCase()
  if (status === 'DONE' || status === 'COMPLETED' || status === 'COMPLETE' || status === 'OK' || status === 'SUCCESS') {
    return 'completed'
  }
  if (status === 'ERROR' || status === 'FAILED' || status === 'CANCELED' || status === 'CANCELLED') {
    return 'error'
  }
  if (status === 'RUNNING' || status === 'IN_PROGRESS') return 'running'
  if (status === 'PENDING') return 'pending'
  return 'unknown'
}

function buildAntigravityToolDetails(
  planner: Record<string, unknown>,
  genericRecords: readonly Record<string, unknown>[]
): RoundToolDetail[] {
  const toolCalls = Array.isArray(planner.tool_calls) ? planner.tool_calls : []
  const plannerMs = parseUtcTimestampMs(planner.created_at)
  const tools: RoundToolDetail[] = []
  for (let index = 0; index < toolCalls.length; index += 1) {
    const call = toolCalls[index]
    if (!isRecord(call)) continue
    const generic = genericRecords[index]
    const status = normalizeAntigravityStatus(generic?.status, generic !== undefined)
    const genericMs = generic ? parseUtcTimestampMs(generic.created_at) : undefined
    const durSecApprox =
      plannerMs !== undefined && genericMs !== undefined
        ? Math.max(0, Math.round((genericMs - plannerMs) / 1000))
        : undefined
    const exitCode = generic ? finiteNumber(generic.exit_code) : undefined
    const errorText =
      status === 'error' && generic
        ? optionalRoundText(generic.error ?? generic.content, MAX_ROUND_TOOL_ERROR_CHARS)
        : undefined
    const id = nonEmptyString(call.id) ?? nonEmptyString(call.call_id)
    tools.push({
      ...(id ? { id } : {}),
      tool: nonEmptyString(call.name) ?? 'unknown',
      status,
      target: extractAntigravityTarget(call.args),
      ...(durSecApprox !== undefined ? { durSecApprox } : {}),
      ...(exitCode !== undefined ? { exitCode } : {}),
      ...(errorText ? { error: errorText } : {})
    })
  }
  return tools
}

export function readAntigravityRoundDetails(
  cache: TranscriptIndexCache,
  input: AntigravityRoundDetailsInput
): RoundDetailsResponse {
  const { sessionId, roundIndex, transcriptPath } = input
  if (!Number.isInteger(roundIndex) || roundIndex < 0) {
    return antigravityFailure(sessionId, roundIndex, 'invalid roundIndex')
  }
  if (!nonEmptyString(transcriptPath)) {
    return antigravityFailure(sessionId, roundIndex, 'transcript path missing')
  }
  try {
    const index = cache.getIndex(transcriptPath)
    if (!index) {
      return antigravityFailure(sessionId, roundIndex, 'transcript not found')
    }
    const offset = index.roundOffsets[roundIndex]
    if (!offset) {
      return antigravityFailure(sessionId, roundIndex, 'round not found')
    }
    const sliceLength = offset.blockEndByteOffset - offset.plannerByteOffset
    const block = readByteSlice(transcriptPath, offset.plannerByteOffset, sliceLength)
    if (!block) {
      return antigravityFailure(sessionId, roundIndex, 'transcript unreadable')
    }
    const lines = splitBufferLines(block)
    const planner = lines.length > 0 ? tryParseRecord(lines[0]) : undefined
    if (!planner || planner.source !== 'MODEL' || planner.type !== 'PLANNER_RESPONSE') {
      return antigravityFailure(sessionId, roundIndex, 'invalid planner line')
    }
    const genericRecords: Record<string, unknown>[] = []
    for (let index = 1; index < lines.length; index += 1) {
      const record = tryParseRecord(lines[index])
      if (!record) continue
      if (record.source === 'MODEL' && record.type === 'GENERIC') {
        genericRecords.push(record)
      }
    }
    const tools = buildAntigravityToolDetails(planner, genericRecords)
    const partial = tools.some(
      (tool) => tool.status === 'running' || tool.status === 'pending'
    )
    return {
      ok: true,
      provider: 'antigravity',
      sessionId,
      roundIndex,
      tools,
      ...(partial ? { partial: true } : {}),
      durationResolution: 'sec'
    }
  } catch (error) {
    return antigravityFailure(sessionId, roundIndex, shortError(error, 'antigravity read failed'))
  }
}

export class RoundDetailsMemoryCache {
  private readonly entries = new Map<string, RoundDetailsResponse>()
  readonly maxEntries: number

  constructor(maxEntries = MAX_ROUND_DETAILS_CACHE_ENTRIES) {
    this.maxEntries =
      typeof maxEntries === 'number' && Number.isFinite(maxEntries) && maxEntries > 0
        ? Math.floor(maxEntries)
        : MAX_ROUND_DETAILS_CACHE_ENTRIES
  }

  static keyFor(request: RoundDetailsRequest): string {
    return `${request.provider}:${request.sessionId}:${request.roundIndex}:${request.messageId ?? ''}`
  }

  get(request: RoundDetailsRequest): RoundDetailsResponse | undefined {
    const key = RoundDetailsMemoryCache.keyFor(request)
    const hit = this.entries.get(key)
    if (!hit) return undefined
    this.entries.delete(key)
    this.entries.set(key, hit)
    return hit
  }

  set(request: RoundDetailsRequest, response: RoundDetailsResponse): boolean {
    if (!response.ok || response.partial) return false
    const key = RoundDetailsMemoryCache.keyFor(request)
    this.entries.delete(key)
    this.entries.set(key, response)
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next()
      if (oldest.done) break
      this.entries.delete(oldest.value)
    }
    return true
  }

  get size(): number {
    return this.entries.size
  }

  clear(): void {
    this.entries.clear()
  }
}

export function readRoundDetails(
  request: RoundDetailsRequest,
  deps: RoundDetailsReadDeps = {}
): RoundDetailsResponse {
  const memory = deps.memoryCache
  if (memory) {
    const cached = memory.get(request)
    if (cached) return cached
  }
  let response: RoundDetailsResponse
  if (request.provider === 'opencode') {
    response = readOpenCodeRoundDetails(deps.opencodeDb ?? null, {
      sessionId: request.sessionId,
      roundIndex: request.roundIndex,
      ...(request.messageId ? { messageId: request.messageId } : {})
    })
  } else if (request.provider === 'antigravity') {
    const indexCache = deps.transcriptIndexCache ?? new TranscriptIndexCache()
    response = readAntigravityRoundDetails(indexCache, {
      sessionId: request.sessionId,
      roundIndex: request.roundIndex,
      transcriptPath: request.transcriptPath ?? ''
    })
  } else {
    response = {
      ok: false,
      provider: request.provider,
      sessionId: request.sessionId,
      roundIndex: request.roundIndex,
      tools: [],
      durationResolution: 'ms',
      error: 'unsupported provider'
    }
  }
  if (memory) memory.set(request, response)
  return response
}
