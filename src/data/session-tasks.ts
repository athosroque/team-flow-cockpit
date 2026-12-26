// Leitura somente leitura dos checklists de tarefas das sessões do Orca
// (`update_steps`/`todowrite` em `agent-session-domain.db`), pós-`/clear` e sem ressuscitar dados.
import { existsSync } from 'node:fs'
import type {
  SessionTaskChecklist,
  TaskChecklistSource,
  TaskChecklistStep,
  TaskChecklistStepStatus
} from '../types'
import {
  parseUtcTimestampMs,
  resolveLocalUsagePaths,
  type LocalRuntimeReadOptions
} from './local-runtime'
import { normalizeOrcaSessionId } from './orca-session'

export const MAX_TASK_CHECKLIST_STEPS = 12
export const MAX_TASK_TITLE_CHARS = 200
export const MAX_TASK_CHECKLIST_BLOCK_BYTES = 32 * 1024

export const TASK_CHECKLIST_SQL = `SELECT
  j.ordinal,
  j.sequence,
  json_extract(j.payload_json, '$.observedAt') AS observed_at_ms,
  json_extract(j.payload_json, '$.body.name')  AS tool_name,
  json_extract(j.payload_json, '$.body.input') AS input_json
FROM journal_chat_state c
JOIN journal_items j
  ON j.session_id = c.session_id
 AND j.epoch = c.epoch
WHERE c.session_id = ?
  AND j.hidden = 0
  AND j.kind = 'tool-call'
  AND j.sequence >= COALESCE(c.queue_clear_sequence, 0)
  AND json_extract(j.payload_json, '$.body.name') IN ('update_steps', 'todowrite')
ORDER BY j.ordinal DESC
LIMIT 1`

const ALLOWED_STATUSES = new Set<TaskChecklistStepStatus>([
  'done',
  'in_progress',
  'pending',
  'skipped',
  'failed'
])
const TOOL_SOURCES = new Set<TaskChecklistSource>(['update_steps', 'todowrite'])

export interface TaskChecklistRow {
  tool?: unknown
  toolName?: unknown
  tool_name?: unknown
  name?: unknown
  input?: unknown
  input_json?: unknown
  inputJson?: unknown
  observedAtMs?: unknown
  observed_at_ms?: unknown
  observedAt?: unknown
  observed?: unknown
  payload_json?: unknown
  payload?: unknown
  body?: unknown
}

export interface SessionTaskChecklistDb {
  prepare(sql: string): { get(...params: unknown[]): unknown }
}

interface SqliteStatement {
  get(...params: unknown[]): unknown
}

interface SqliteDatabase extends SessionTaskChecklistDb {
  prepare(sql: string): SqliteStatement
  close(): void
}

interface SqliteModule {
  DatabaseSync: new (
    file: string,
    options?: { readOnly?: boolean; timeout?: number }
  ) => SqliteDatabase
}

export interface SessionTasksReadOptions extends LocalRuntimeReadOptions {
  /** Sessões candidatas (Home, chats paralelos, workers e itens); normalizadas/deduplicadas. */
  sessionIds?: readonly string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function parseMaybeJson(value: unknown, depth = 0): unknown {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (!text) return undefined
  try {
    const parsed = JSON.parse(text) as unknown
    if (typeof parsed === 'string' && depth < 2) return parseMaybeJson(parsed, depth + 1)
    return parsed
  } catch {
    return undefined
  }
}

function firstNonEmptyString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (trimmed) return trimmed
  }
  return undefined
}

function sourceToolOf(value: unknown): TaskChecklistSource | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()
  return TOOL_SOURCES.has(normalized as TaskChecklistSource)
    ? (normalized as TaskChecklistSource)
    : undefined
}

function normalizeTaskStepStatus(value: unknown): TaskChecklistStepStatus {
  if (typeof value !== 'string') return 'pending'
  const normalized = value.trim().toLowerCase()
  if (normalized === 'completed') return 'done'
  return ALLOWED_STATUSES.has(normalized as TaskChecklistStepStatus)
    ? (normalized as TaskChecklistStepStatus)
    : 'pending'
}

function cleanTaskTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const cleaned = value.replace(/\s+/g, ' ').trim()
  return cleaned ? cleaned : undefined
}

function truncateTaskTitle(title: string, maxChars = MAX_TASK_TITLE_CHARS): string {
  if (!Number.isFinite(maxChars) || maxChars <= 0) return title
  if (title.length <= maxChars) return title
  return `${title.slice(0, Math.max(0, maxChars - 1))}…`
}

function parseObservedAtMs(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : undefined
  }
  if (typeof value === 'bigint') {
    const numeric = Number(value)
    return Number.isFinite(numeric) && numeric > 0 ? Math.trunc(numeric) : undefined
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return undefined
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const numeric = Number(trimmed)
      return Number.isFinite(numeric) && numeric > 0 ? Math.trunc(numeric) : undefined
    }
    return parseUtcTimestampMs(trimmed)
  }
  return undefined
}

/**
 * Normaliza a tool-call `update_steps`/`todowrite` no contrato `SessionTaskChecklist`.
 * Aceita `(toolName, input, observedAtMs?)` ou um objeto de linha (`tool_name`/`input_json`/`observed_at_ms`).
 * Nunca lança: entrada inválida/sem etapas devolve `undefined`.
 */
export function parseSessionTaskChecklist(
  toolNameOrRow: string | TaskChecklistRow | undefined,
  input?: unknown,
  observedAt?: unknown
): SessionTaskChecklist | undefined {
  try {
    let toolName: unknown = toolNameOrRow
    let rawInput: unknown = input
    let rawObserved: unknown = observedAt
    if (isRecord(toolNameOrRow) && input === undefined) {
      const row = toolNameOrRow
      const payload = parseMaybeJson(row.payload_json ?? row.payload ?? row.body)
      const payloadRecord = isRecord(payload) ? payload : undefined
      const bodyRecord = isRecord(payloadRecord?.body) ? payloadRecord.body : payloadRecord
      toolName = firstNonEmptyString(
        row.tool,
        row.toolName,
        row.tool_name,
        row.name,
        bodyRecord?.name,
        bodyRecord?.toolName,
        bodyRecord?.tool_name
      )
      rawInput =
        row.input ??
        row.input_json ??
        row.inputJson ??
        bodyRecord?.input ??
        bodyRecord?.input_json
      rawObserved =
        row.observedAtMs ??
        row.observed_at_ms ??
        row.observedAt ??
        row.observed ??
        payloadRecord?.observedAt
    }
    const source = sourceToolOf(toolName)
    if (!source) return undefined
    const parsedInput = parseMaybeJson(rawInput)
    if (!isRecord(parsedInput)) return undefined
    const rawList = parseMaybeJson(source === 'update_steps' ? parsedInput.steps : parsedInput.todos)
    if (!Array.isArray(rawList)) return undefined

    const normalized: { title: string; status: TaskChecklistStepStatus }[] = []
    for (const entry of rawList) {
      if (!isRecord(entry)) continue
      const rawTitle =
        source === 'todowrite'
          ? (entry.content ?? entry.title)
          : (entry.title ?? entry.content)
      const title = cleanTaskTitle(rawTitle)
      if (!title) continue
      normalized.push({ title, status: normalizeTaskStepStatus(entry.status) })
    }
    const total = normalized.length
    if (total === 0) return undefined
    const done = normalized.filter((step) => step.status === 'done').length
    const currentInProgress = normalized.find((step) => step.status === 'in_progress')
    const currentTitle = currentInProgress
      ? truncateTaskTitle(currentInProgress.title)
      : undefined
    const steps: TaskChecklistStep[] = normalized
      .slice(0, MAX_TASK_CHECKLIST_STEPS)
      .map((step) => ({ title: truncateTaskTitle(step.title), status: step.status }))
    const updatedAtMs = parseObservedAtMs(rawObserved)
    return {
      done,
      total,
      ...(currentTitle ? { currentTitle } : {}),
      steps,
      ...(total > MAX_TASK_CHECKLIST_STEPS ? { truncated: true } : {}),
      ...(updatedAtMs !== undefined ? { updatedAtMs } : {}),
      source
    }
  } catch {
    return undefined
  }
}

/** Normaliza o id da sessão para a chave lowercase usada em `localUsage.sessionTasks`. */
export function normalizeTaskSessionId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = normalizeOrcaSessionId(value)
  if (normalized) return normalized
  const trimmed = value.trim().toLowerCase()
  return trimmed || undefined
}

function normalizeSessionIds(sessionIds: readonly unknown[] | undefined): string[] {
  if (!Array.isArray(sessionIds)) return []
  const ids: string[] = []
  const seen = new Set<string>()
  for (const value of sessionIds) {
    const id = normalizeTaskSessionId(value)
    if (!id || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

/**
 * Consulta os checklists das sessões usando uma conexão SQLite já aberta (prepare 1x, sem lançar).
 * Retorna mapa `sessionId lowercase -> SessionTaskChecklist` somente com sessões que têm checklist.
 */
export function readSessionTaskChecklistsFromDatabase(
  db: SessionTaskChecklistDb | null | undefined,
  sessionIds: readonly unknown[] | undefined
): Record<string, SessionTaskChecklist> {
  const result: Record<string, SessionTaskChecklist> = {}
  const ids = normalizeSessionIds(sessionIds)
  if (!db || ids.length === 0) return result
  try {
    const statement = db.prepare(TASK_CHECKLIST_SQL)
    for (const sessionId of ids) {
      try {
        const row = statement.get(sessionId)
        if (!isRecord(row)) continue
        const checklist = parseSessionTaskChecklist({
          tool_name: row.tool_name,
          input_json: row.input_json,
          observed_at_ms: row.observed_at_ms
        })
        if (checklist) result[sessionId] = checklist
      } catch {
        // linha/sessão problemática: ignora e segue para as demais
      }
    }
  } catch {
    return {}
  }
  return result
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

/**
 * Lê os checklists das sessões relevantes uma única vez por coleta: abre `agent-session-domain.db`
 * read-only, prepara o statement 1x, consulta apenas ids normalizados/deduplicados e fecha em `finally`.
 * Ausência de `node:sqlite`/DB/tabela ou JSON inválido degrada para mapa vazio sem lançar.
 */
export async function readSessionTaskChecklists(
  options: SessionTasksReadOptions = {}
): Promise<Record<string, SessionTaskChecklist>> {
  const ids = normalizeSessionIds(options.sessionIds)
  if (ids.length === 0) return {}
  const sqlite = await loadSqliteModule()
  if (!sqlite) return {}
  let db: SqliteDatabase | null = null
  try {
    const paths = resolveLocalUsagePaths(options)
    const file = paths.agentSessionDomainDb
    if (!file || !existsSync(file)) return {}
    db = new sqlite.DatabaseSync(file, { readOnly: true, timeout: 1000 })
  } catch {
    return {}
  }
  try {
    return readSessionTaskChecklistsFromDatabase(db, ids)
  } catch {
    return {}
  } finally {
    if (db) {
      try {
        db.close()
      } catch {
        // banco já fechado/indisponível: nada a fazer
      }
    }
  }
}
