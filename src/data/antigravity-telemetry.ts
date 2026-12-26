// Leitura somente leitura do transcript local do Antigravity
// (`agy-sessions/<hash>/brain/<nativeId>/.system_generated/logs/transcript.jsonl`).
// Cache em memória por nativeId guarda o caminho resolvido e o carimbo `mtimeMs:size`,
// evitando reescanear as subpastas de `agy-sessions` e reler arquivos inalterados.
import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync
} from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const MIN_VALID_MS = Date.UTC(2020, 0, 1)
const NEGATIVE_CACHE_TTL_MS = 5_000

export interface AntigravityTranscriptRound {
  atMs: number
  input: number
  cacheRead: number
  output: number
  model?: string
}

export interface AntigravityTranscript {
  filePath: string
  rounds: AntigravityTranscriptRound[]
}

export interface AntigravityStatResult {
  mtimeMs?: number
  mtimeNs?: bigint | number
  size: number | bigint
}

export interface AntigravityFsOps {
  readdirSync(dir: string): string[]
  statSync(file: string, options?: { bigint?: boolean }): AntigravityStatResult
  readFileSync(file: string, encoding: 'utf8'): string
  /** Leitura incremental opcional de uma fatia do arquivo (bytes -> UTF-8). */
  readSliceSync?(file: string, start: number, length: number): string | null
}

export interface AntigravityLocationOptions {
  homedir?: string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  orcaDataDir?: string
  sessionsDir?: string
}

export interface AntigravityTranscriptOptions extends AntigravityLocationOptions {
  now?: number
  fs?: AntigravityFsOps
}

const defaultFs: AntigravityFsOps = {
  readdirSync: (dir) => readdirSync(dir),
  statSync: (file, options) => {
    if (options?.bigint) {
      const stat = statSync(file, { bigint: true })
      return { mtimeNs: stat.mtimeNs, size: stat.size }
    }
    const stat = statSync(file)
    return { mtimeMs: stat.mtimeMs, size: stat.size }
  },
  readFileSync: (file, encoding) => readFileSync(file, encoding),
  readSliceSync: (file, start, length) => {
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(length) ||
      start < 0 ||
      length < 0
    ) {
      return null
    }
    if (length === 0) return ''
    let fd: number | undefined
    try {
      fd = openSync(file, 'r')
      const buffer = Buffer.allocUnsafe(length)
      let filled = 0
      while (filled < length) {
        const bytesRead = readSync(fd, buffer, filled, length - filled, start + filled)
        if (bytesRead <= 0) break
        filled += bytesRead
      }
      return buffer.subarray(0, filled).toString('utf8')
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
}

interface TranscriptCacheEntry {
  filePath: string | null
  checkedAt: number
  stamp?: string
  size?: number
  consumedBytes?: number
  rounds?: AntigravityTranscriptRound[]
}

const transcriptCache = new Map<string, TranscriptCacheEntry>()

export function clearAntigravityTelemetryCache(): void {
  transcriptCache.clear()
}

export function resolveAntigravitySessionsDir(options: AntigravityLocationOptions = {}): string {
  const explicit = options.sessionsDir?.trim()
  if (explicit) return explicit
  const homedir = options.homedir?.trim() || os.homedir()
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const candidates: string[] = []
  const orcaDataDir = options.orcaDataDir?.trim()
  if (orcaDataDir) candidates.push(path.join(orcaDataDir, 'agy-sessions'))
  if (platform === 'win32') {
    const appData = env.APPDATA?.trim() || path.join(homedir, 'AppData', 'Roaming')
    candidates.push(
      path.join(appData, 'orca', 'agy-sessions'),
      path.join(appData, 'Orca', 'agy-sessions')
    )
  } else if (platform === 'darwin') {
    candidates.push(
      path.join(homedir, 'Library', 'Application Support', 'orca', 'agy-sessions'),
      path.join(homedir, 'Library', 'Application Support', 'Orca', 'agy-sessions')
    )
  }
  const xdgConfig = env.XDG_CONFIG_HOME?.trim() || path.join(homedir, '.config')
  const xdgData = env.XDG_DATA_HOME?.trim() || path.join(homedir, '.local', 'share')
  candidates.push(
    path.join(xdgConfig, 'orca', 'agy-sessions'),
    path.join(xdgConfig, 'Orca', 'agy-sessions'),
    path.join(xdgData, 'orca', 'agy-sessions'),
    path.join(homedir, '.orca', 'agy-sessions')
  )
  const unique = [...new Set(candidates)]
  for (const candidate of unique) {
    try {
      if (existsSync(candidate)) return candidate
    } catch {
      // diretório inacessível: segue para o próximo candidato
    }
  }
  return unique[0] ?? ''
}

function safeNativeId(value: string): string | null {
  const clean = (value ?? '').trim()
  if (!clean || clean === '.' || clean === '..') return null
  if (clean.includes('/') || clean.includes('\\') || clean.includes('\0') || clean.includes('..')) {
    return null
  }
  return clean
}

function parseTranscriptTimestampMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value >= MIN_VALID_MS ? value : undefined
  }
  if (typeof value !== 'string') return undefined
  const raw = value.trim()
  if (!raw) return undefined
  let candidate = raw
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(raw)) {
    candidate = `${raw.replace(' ', 'T')}Z`
  }
  const ms = Date.parse(candidate)
  return Number.isFinite(ms) && ms >= MIN_VALID_MS ? ms : undefined
}

function nonNegativeCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0
}

/**
 * Parseia o JSONL do transcript do Antigravity: cada linha `source === "MODEL"`,
 * `type === "PLANNER_RESPONSE"` e `input_tokens` numérico vira uma rodada.
 */
export function parseAntigravityTranscript(raw: string): AntigravityTranscriptRound[] {
  if (!raw) return []
  const parsedRounds: Array<{ round: AntigravityTranscriptRound; index: number }> = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      continue
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue
    const record = parsed as Record<string, unknown>
    if (record.source !== 'MODEL' || record.type !== 'PLANNER_RESPONSE') continue
    const inputRaw = record.input_tokens
    if (typeof inputRaw !== 'number' || !Number.isFinite(inputRaw) || inputRaw < 0) continue
    const atMs = parseTranscriptTimestampMs(record.created_at)
    if (atMs === undefined) continue
    const model =
      typeof record.model === 'string' && record.model.trim() ? record.model.trim() : undefined
    parsedRounds.push({
      round: {
        atMs,
        input: Math.round(inputRaw),
        cacheRead: nonNegativeCount(record.cache_read_tokens),
        output: nonNegativeCount(record.output_tokens),
        ...(model ? { model } : {})
      },
      index: parsedRounds.length
    })
  }
  parsedRounds.sort(
    (a, b) => a.round.atMs - b.round.atMs || a.index - b.index
  )
  return parsedRounds.map((entry) => entry.round)
}

function scanTranscriptPath(
  sessionsDir: string,
  nativeId: string,
  fsOps: AntigravityFsOps
): string | null {
  let dirs: string[]
  try {
    dirs = fsOps.readdirSync(sessionsDir)
  } catch {
    return null
  }
  for (const hashDir of dirs) {
    const candidate = path.join(
      sessionsDir,
      hashDir,
      'brain',
      nativeId,
      '.system_generated',
      'logs',
      'transcript.jsonl'
    )
    try {
      const stat = fsOps.statSync(candidate)
      const size = typeof stat?.size === 'bigint' ? Number(stat.size) : stat?.size
      const mtimeOk =
        Boolean(stat) &&
        ((typeof stat?.mtimeMs === 'number' && Number.isFinite(stat.mtimeMs)) ||
          typeof stat?.mtimeNs === 'bigint' ||
          (typeof stat?.mtimeNs === 'number' && Number.isFinite(stat.mtimeNs)))
      if (
        mtimeOk &&
        typeof size === 'number' &&
        Number.isFinite(size) &&
        size >= 0
      ) {
        return candidate
      }
    } catch {
      continue
    }
  }
  return null
}

interface TranscriptStamp {
  key: string
  size: number
}

function statStampOf(stat: AntigravityStatResult | undefined): TranscriptStamp | null {
  if (!stat) return null
  const rawSize = typeof stat.size === 'bigint' ? Number(stat.size) : stat.size
  if (typeof rawSize !== 'number' || !Number.isFinite(rawSize) || rawSize < 0) return null
  const mtimeKey = stat.mtimeNs !== undefined ? stat.mtimeNs : stat.mtimeMs
  if (mtimeKey === undefined) return null
  if (typeof mtimeKey === 'number' && !Number.isFinite(mtimeKey)) return null
  return { key: String(mtimeKey), size: rawSize }
}

function completeTranscriptChunk(text: string): { text: string; bytes: number } {
  if (!text) return { text: '', bytes: 0 }
  if (text.endsWith('\n')) return { text, bytes: Buffer.byteLength(text, 'utf8') }
  const lastNewline = text.lastIndexOf('\n')
  const tail = lastNewline >= 0 ? text.slice(lastNewline + 1) : text
  if (tail.trim()) {
    try {
      JSON.parse(tail)
      return { text, bytes: Buffer.byteLength(text, 'utf8') }
    } catch {
      // linha final parcial: não consome até completar no próximo crescimento
    }
  }
  if (lastNewline >= 0) {
    const complete = text.slice(0, lastNewline + 1)
    return { text: complete, bytes: Buffer.byteLength(complete, 'utf8') }
  }
  return { text: '', bytes: 0 }
}

/**
 * Lê as rodadas do transcript de um `nativeId`. Devolve `null` somente quando o
 * arquivo não existe ou não pôde ser lido; arquivo legível sem rodadas devolve `rounds: []`.
 * Cache por `(transcriptPath, mtimeNs, size)`: inalterado = 0 bytes lidos; cresceu = tail
 * incremental; diminuiu ou trocou conteúdo = rebuild completo.
 */
export function readAntigravityTranscript(
  nativeIdRaw: string,
  options: AntigravityTranscriptOptions = {}
): AntigravityTranscript | null {
  const nativeId = safeNativeId(nativeIdRaw)
  if (!nativeId) return null
  const sessionsDir = resolveAntigravitySessionsDir(options)
  if (!sessionsDir) return null
  const now =
    typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now()
  const fsOps = options.fs ?? defaultFs
  const cacheKey = `${sessionsDir}\u0000${nativeId}`
  let entry = transcriptCache.get(cacheKey)
  if (!entry?.filePath) {
    if (entry && now - entry.checkedAt < NEGATIVE_CACHE_TTL_MS) return null
    const filePath = scanTranscriptPath(sessionsDir, nativeId, fsOps)
    entry = { filePath, checkedAt: now }
    transcriptCache.set(cacheKey, entry)
  }
  const filePath = entry.filePath
  if (!filePath) return null
  let stat: AntigravityStatResult | undefined
  try {
    stat = fsOps.statSync(filePath, { bigint: true })
  } catch {
    return null
  }
  const stampInfo = statStampOf(stat)
  if (!stampInfo) return null
  const stamp = `${stampInfo.key}:${stampInfo.size}`
  if (
    entry.rounds &&
    entry.stamp === stamp &&
    entry.size === stampInfo.size &&
    entry.consumedBytes !== undefined
  ) {
    return { filePath, rounds: entry.rounds }
  }

  if (
    entry.rounds &&
    entry.size !== undefined &&
    entry.consumedBytes !== undefined &&
    entry.filePath === filePath &&
    stampInfo.size > entry.size &&
    typeof fsOps.readSliceSync === 'function'
  ) {
    const start = Math.min(entry.consumedBytes, entry.size)
    const tail = fsOps.readSliceSync(filePath, start, stampInfo.size - start)
    if (tail !== null) {
      const complete = completeTranscriptChunk(tail)
      const added = complete.text ? parseAntigravityTranscript(complete.text) : []
      const rounds =
        added.length > 0
          ? [...entry.rounds, ...added].sort((a, b) => a.atMs - b.atMs)
          : entry.rounds
      const consumedBytes = start + complete.bytes
      entry.filePath = filePath
      entry.checkedAt = now
      entry.stamp = stamp
      entry.size = stampInfo.size
      entry.consumedBytes = consumedBytes
      entry.rounds = rounds
      return { filePath, rounds }
    }
  }

  let raw: string
  try {
    raw = fsOps.readFileSync(filePath, 'utf8')
  } catch {
    return null
  }
  const rounds = parseAntigravityTranscript(raw)
  const complete = completeTranscriptChunk(raw)
  entry.filePath = filePath
  entry.checkedAt = now
  entry.stamp = stamp
  entry.size = stampInfo.size
  entry.consumedBytes = complete.bytes
  entry.rounds = rounds
  return { filePath, rounds }
}
