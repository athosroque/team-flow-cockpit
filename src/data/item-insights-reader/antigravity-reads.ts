import { readdirSync, readFileSync, statSync } from 'node:fs'
import * as path from 'node:path'
import type { ItemInsightReadSkill } from '../../types'
import type { ItemInsightReaderRef } from '../../types/items-flow-insights'
import { resolveAntigravitySessionsDir } from '../antigravity-telemetry'
import { parseUtcTimestampMs } from '../local-runtime'
import {
  WINDOW_PAD_MS,
  isRecord,
  nonEmptyString,
  type ItemInsightsReadOptions
} from './store'

export interface AntigravityReadActor {
  reader: ItemInsightReaderRef
  nativeIds: readonly string[]
}

export interface AntigravitySkillReadCollection {
  reads: ItemInsightReadSkill[]
  transcriptUnavailable: boolean
}

const READ_TOOL_NAMES = new Set(['read_file', 'view_file', 'read', 'readfile'])
const SKILL_FILE_RE = /(?:^|[\\/])SKILL\.md$/i

function safeNativeId(value: string): string | undefined {
  const clean = (value ?? '').trim()
  if (!clean || clean === '.' || clean === '..') return undefined
  if (clean.includes('/') || clean.includes('\\') || clean.includes('\0') || clean.includes('..')) {
    return undefined
  }
  return clean
}

function scanTranscriptPath(sessionsDir: string, nativeId: string): string | undefined {
  let dirs: string[]
  try {
    dirs = readdirSync(sessionsDir)
  } catch {
    return undefined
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
      const stat = statSync(candidate)
      if (stat.isFile()) return candidate
    } catch {
      continue
    }
  }
  return undefined
}

function readTranscriptRaw(filePath: string): string | undefined {
  try {
    return readFileSync(filePath, 'utf8')
  } catch {
    return undefined
  }
}

function unquoteToolPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  let value = raw.trim()
  if (!value) return undefined
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      const parsed = JSON.parse(value) as unknown
      if (typeof parsed === 'string') value = parsed.trim()
    } catch {
      value = value.slice(1, -1).trim()
    }
  }
  return value || undefined
}

function toolCallPath(args: unknown): string | undefined {
  let value = args
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.startsWith('{')) {
      try {
        value = JSON.parse(trimmed) as unknown
      } catch {
        value = args
      }
    }
  }
  if (!isRecord(value)) return undefined
  for (const [key, raw] of Object.entries(value)) {
    const normalizedKey = key.toLowerCase()
    if (normalizedKey !== 'path' && normalizedKey !== 'filepath') continue
    const clean = unquoteToolPath(raw)
    if (clean) return clean
  }
  return undefined
}

function skillNameFromPath(filePath: string): string | undefined {
  const clean = filePath.trim()
  if (!SKILL_FILE_RE.test(clean)) return undefined
  const segments = clean.split(/[\\/]+/).filter(Boolean)
  if (segments.length < 2) return undefined
  const parent = segments[segments.length - 2]
  if (!parent || parent === '.' || parent === '..') return undefined
  return parent
}

function collectSkillReadsFromRaw(
  raw: string,
  actor: AntigravityReadActor,
  sessionId: string,
  windowStartMs: number | undefined,
  windowEndMs: number | undefined
): ItemInsightReadSkill[] {
  const reads: ItemInsightReadSkill[] = []
  const lower = windowStartMs !== undefined ? windowStartMs - WINDOW_PAD_MS : undefined
  const upper = windowEndMs !== undefined ? windowEndMs + WINDOW_PAD_MS : undefined
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed) as unknown
    } catch {
      continue
    }
    if (!isRecord(parsed)) continue
    if (parsed.source !== 'MODEL' || parsed.type !== 'PLANNER_RESPONSE') continue
    const toolCalls = Array.isArray(parsed.tool_calls) ? parsed.tool_calls : []
    if (toolCalls.length === 0) continue
    const atMs = parseUtcTimestampMs(parsed.created_at)
    if (atMs === undefined) continue
    if (lower !== undefined && atMs < lower) continue
    if (upper !== undefined && atMs > upper) continue
    for (const call of toolCalls) {
      if (!isRecord(call)) continue
      const toolName = (nonEmptyString(call.name) ?? '').toLowerCase()
      if (!READ_TOOL_NAMES.has(toolName)) continue
      const filePath = toolCallPath(call.args)
      if (!filePath) continue
      const name = skillNameFromPath(filePath)
      if (!name) continue
      reads.push({
        sessionId,
        name,
        path: filePath,
        readAtMs: atMs,
        outputBytes: 0,
        truncated50k: false,
        partial: false,
        sourceTool: 'read',
        reader: { ...actor.reader }
      })
    }
  }
  return reads
}

export function collectAntigravitySkillReads(
  actors: readonly AntigravityReadActor[],
  options: ItemInsightsReadOptions,
  windowStartMs: number | undefined,
  windowEndMs: number | undefined
): AntigravitySkillReadCollection {
  const reads: ItemInsightReadSkill[] = []
  if (actors.length === 0) return { reads, transcriptUnavailable: false }
  const sessionsDir = resolveAntigravitySessionsDir({
    ...(options.antigravitySessionsDir ? { sessionsDir: options.antigravitySessionsDir } : {}),
    ...(options.homedir ? { homedir: options.homedir } : {}),
    ...(options.platform ? { platform: options.platform } : {}),
    ...(options.env ? { env: options.env } : {}),
    ...(options.orcaDataDir ? { orcaDataDir: options.orcaDataDir } : {})
  })
  let transcriptUnavailable = false
  for (const actor of actors) {
    const nativeIds = actor.nativeIds
      .map((id) => safeNativeId(id))
      .filter((id): id is string => Boolean(id))
      .slice(0, 8)
    if (!sessionsDir || nativeIds.length === 0) {
      transcriptUnavailable = true
      continue
    }
    let actorReadable = false
    for (const nativeId of nativeIds) {
      const filePath = scanTranscriptPath(sessionsDir, nativeId)
      if (!filePath) continue
      const raw = readTranscriptRaw(filePath)
      if (raw === undefined) continue
      actorReadable = true
      const sessionId = nonEmptyString(actor.reader.sessionId) ?? nativeId
      reads.push(
        ...collectSkillReadsFromRaw(raw, actor, sessionId, windowStartMs, windowEndMs)
      )
    }
    if (!actorReadable) transcriptUnavailable = true
  }
  return { reads, transcriptUnavailable }
}
