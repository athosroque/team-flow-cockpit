// Leitura somente leitura do relatório final e metadados de um worker no orchestration.db
// (dispatch_contexts, worker_dispatches, worker_dock_facts, messages, tasks) e no bot-items.sqlite.
// Nunca lança: ausência de banco/schema degrada para o fallback com comando worker-show.
import { existsSync, readFileSync, statSync } from 'node:fs'
import * as path from 'node:path'
import type { WorkerReportDetails, WorkerReportInput } from '../types'
import { modelLabelForModelSource, parseModelWithEffort } from './item-delegations'
import { parseUtcTimestampMs, resolveLocalUsagePaths } from './local-usage'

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

export interface WorkerReportReadOptions {
  now?: number
  homedir?: string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  paths?: Partial<import('./local-usage').LocalUsageDbPaths>
  orcaDataDir?: string
  pathExists?: (candidate: string) => boolean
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
    // banco já fechado/indisponível: nada a fazer
  }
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

function queryFirst(
  db: SqliteDatabase | null,
  table: string,
  wantedColumns: readonly string[],
  where: string,
  params: unknown[]
): Record<string, unknown> | undefined {
  const available = tableColumns(db, table)
  if (available.size === 0) return undefined
  const selected = wantedColumns
    .map((column) => (available.has(column.toLowerCase()) ? column : `NULL AS ${column}`))
    .join(', ')
  const rows = queryRows<Record<string, unknown>>(
    db,
    `SELECT ${selected} FROM ${table} WHERE ${where} LIMIT 1`,
    params
  )
  return rows[0]
}

function parseJsonObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    const parsed = JSON.parse(trimmed) as unknown
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function worktreePathFromId(value: string | null | undefined): string {
  const raw = (value ?? '').trim()
  if (!raw) return ''
  const sep = raw.indexOf('::')
  if (sep >= 0) return raw.slice(sep + 2).trim()
  return /^[A-Za-z]:[\\/]|^\//.test(raw) ? raw : ''
}

function safePathExists(candidate: string): boolean {
  try {
    return Boolean(candidate) && existsSync(candidate)
  } catch {
    return false
  }
}

function isLocalHostId(hostId: string | null | undefined): boolean {
  const value = (hostId ?? '').trim().toLowerCase()
  return value === '' || value === 'local'
}

function readGitBranch(worktreePath: string): string | undefined {
  try {
    if (!worktreePath) return undefined
    const dotGit = path.join(worktreePath, '.git')
    if (!existsSync(dotGit)) return undefined
    let gitDir = dotGit
    if (statSync(dotGit).isFile()) {
      const content = readFileSync(dotGit, 'utf8')
      const match = /^gitdir:\s*(.+)$/m.exec(content)
      if (!match) return undefined
      gitDir = path.resolve(worktreePath, match[1].trim())
    }
    const head = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim()
    const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(head)
    return ref ? ref[1].trim() : undefined
  } catch {
    return undefined
  }
}

function prUrlFromRef(ref: string | undefined): string | undefined {
  if (!ref) return undefined
  if (/^https?:\/\//i.test(ref)) return ref
  const match = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(ref)
  return match ? `https://github.com/${match[1]}/${match[2]}/pull/${match[3]}` : undefined
}

function isTerminalWorkerState(state: string | undefined): boolean {
  const value = (state ?? '').trim().toLowerCase()
  return (
    value === 'succeeded' ||
    value === 'failed' ||
    value === 'stopped' ||
    value === 'abandoned' ||
    value === 'stop_unknown' ||
    value === 'start_unknown' ||
    value === 'completed' ||
    value === 'circuit_broken'
  )
}

function messageColumns(): string[] {
  return ['id', 'subject', 'body', 'type', 'created_at', 'from_handle']
}

function readReportMessage(
  db: SqliteDatabase | null,
  dispatch: Record<string, unknown> | undefined,
  ctx: Record<string, unknown> | undefined,
  facts: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  const reportId = nonEmptyString(facts?.report_id)
  if (reportId) {
    const row = queryFirst(db, 'messages', messageColumns(), 'id = ?', [reportId])
    if (row) return row
  }
  const handle =
    nonEmptyString(dispatch?.agent_terminal_handle) ?? nonEmptyString(ctx?.assignee_handle)
  if (handle) {
    const available = tableColumns(db, 'messages')
    if (available.size > 0) {
      const selected = messageColumns()
        .map((column) => (available.has(column) ? column : `NULL AS ${column}`))
        .join(', ')
      const rows = queryRows<Record<string, unknown>>(
        db,
        `SELECT ${selected} FROM messages
         WHERE from_handle = ? AND type = 'worker_done'
         ORDER BY created_at DESC, sequence DESC LIMIT 1`,
        [handle]
      )
      if (rows[0]) return rows[0]
    }
  }
  const provenance = queryFirst(
    db,
    'message_dispatch_provenance',
    ['message_id'],
    'dispatch_id = ?',
    [nonEmptyString(ctx?.id) ?? nonEmptyString(dispatch?.dispatch_id) ?? '']
  )
  const messageId = nonEmptyString(provenance?.message_id)
  if (messageId) {
    const row = queryFirst(db, 'messages', messageColumns(), 'id = ?', [messageId])
    if (row) return row
  }
  return undefined
}

export async function readWorkerReport(
  input: WorkerReportInput,
  options: WorkerReportReadOptions = {}
): Promise<WorkerReportDetails> {
  const dispatchId = (input?.dispatchId ?? '').trim()
  const base: WorkerReportDetails = {
    dispatchId,
    found: false,
    ...(input?.workerLabel ? { workerLabel: input.workerLabel } : {}),
    ...(typeof input?.itemNumber === 'number' ? { itemNumber: input.itemNumber } : {}),
    ...(input?.itemTitle ? { itemTitle: input.itemTitle } : {}),
    ...(input?.title ? { title: input.title } : {}),
    ...(input?.model ? { model: input.model } : {}),
    ...(input?.modelLabel ? { modelLabel: input.modelLabel } : {}),
    ...(input?.status ? { statusRaw: input.status } : {}),
    ...(typeof input?.startedAtMs === 'number' ? { startedAtMs: input.startedAtMs } : {}),
    ...(typeof input?.completedAtMs === 'number' ? { completedAtMs: input.completedAtMs } : {}),
    ...(input?.workspaceId ? { worktreeId: input.workspaceId } : {}),
    ...(input?.worktreeBranch ? { branch: input.worktreeBranch } : {}),
    ...(input?.prUrl ? { prUrl: input.prUrl } : {}),
    ...(input?.prLabel ? { prLabel: input.prLabel } : {})
  }
  if (!dispatchId) return { ...base, error: 'dispatch não informado' }

  const sqlite = await loadSqliteModule()
  if (!sqlite) return base
  const paths = resolveLocalUsagePaths(options)
  const orchDb = openReadOnly(sqlite, paths.orchestrationDb)
  const itemsDb = openReadOnly(sqlite, paths.botItemsDb)
  try {
    const ctx = queryFirst(
      orchDb,
      'dispatch_contexts',
      [
        'id',
        'task_id',
        'assignee_handle',
        'assignee_orca_session_id',
        'dispatched_at',
        'completed_at',
        'status',
        'origin_ref',
        'progress_note'
      ],
      'id = ?',
      [dispatchId]
    )
    const dispatch = queryFirst(
      orchDb,
      'worker_dispatches',
      [
        'dispatch_id',
        'state',
        'stage',
        'worktree_id',
        'agent_terminal_handle',
        'start_options',
        'last_error',
        'created_at',
        'updated_at'
      ],
      'dispatch_id = ?',
      [dispatchId]
    )
    const facts = queryFirst(
      orchDb,
      'worker_dock_facts',
      ['dispatch_id', 'state', 'report_id', 'model', 'reason', 'changed_at', 'settlement'],
      'dispatch_id = ?',
      [dispatchId]
    )
    const terminal = queryFirst(
      orchDb,
      'worker_terminal_resources',
      ['worktree_id', 'terminal_handle', 'ownership_state', 'origin_dispatch_id'],
      'origin_dispatch_id = ? OR owner_dispatch_id = ?',
      [dispatchId, dispatchId]
    )
    const taskId = nonEmptyString(ctx?.task_id)
    const task = taskId
      ? queryFirst(
          orchDb,
          'tasks',
          ['id', 'task_title', 'display_name', 'status', 'result', 'created_at', 'completed_at'],
          'id = ?',
          [taskId]
        )
      : undefined
    const reportRow = readReportMessage(orchDb, dispatch, ctx, facts)

    const originRef = nonEmptyString(ctx?.origin_ref)
    const originUid = originRef?.startsWith('bot-item:')
      ? originRef.slice('bot-item:'.length).trim()
      : ''
    let itemNumber = typeof input?.itemNumber === 'number' ? input.itemNumber : undefined
    let prUrl = nonEmptyString(input?.prUrl)
    let prLabel = nonEmptyString(input?.prLabel)
    if (originUid) {
      const itemRow = queryFirst(itemsDb, 'items', ['uid', 'number'], 'uid = ?', [originUid])
      if (itemNumber === undefined) itemNumber = finiteNumber(itemRow?.number)
      const linkRows = queryRows<Record<string, unknown>>(
        itemsDb,
        "SELECT ref FROM item_links WHERE item_uid = ? AND kind = 'pr' ORDER BY added_event ASC",
        [originUid]
      )
      for (const row of linkRows) {
        const ref = nonEmptyString(row.ref)
        if (!ref) continue
        if (!prLabel) prLabel = ref
        if (!prUrl) prUrl = prUrlFromRef(ref)
        if (prUrl) break
      }
    }

    const worktreeId =
      nonEmptyString(dispatch?.worktree_id) ??
      nonEmptyString(terminal?.worktree_id) ??
      nonEmptyString(input?.workspaceId)
    const worktreePath =
      worktreePathFromId(worktreeId) || worktreePathFromId(input?.workspaceId)
    let worktreeExists: boolean | undefined
    if (worktreePath && isLocalHostId(input?.hostId)) {
      const check = options.pathExists ?? safePathExists
      worktreeExists = check(worktreePath)
    }
    const branch =
      nonEmptyString(input?.worktreeBranch) ??
      (worktreePath ? readGitBranch(worktreePath) : undefined)

    const startOptions = parseJsonObject(dispatch?.start_options)
    const launch = isRecord(startOptions?.launch) ? startOptions.launch : undefined
    const effective = isRecord(launch?.effective) ? launch.effective : undefined
    const requested = isRecord(launch?.requested) ? launch.requested : undefined
    const modelRaw =
      nonEmptyString(facts?.model) ??
      nonEmptyString(effective?.model) ??
      nonEmptyString(requested?.model) ??
      nonEmptyString(input?.model)
    const parsedModel = parseModelWithEffort(modelRaw)
    const model = parsedModel.model ?? modelRaw
    const modelLabel =
      (model ? modelLabelForModelSource(model) : undefined) ?? nonEmptyString(input?.modelLabel)

    const workerState = nonEmptyString(dispatch?.state)
    const dispatchStatus = nonEmptyString(ctx?.status)
    const dockState = nonEmptyString(facts?.state)
    const statusRaw =
      dockState ?? workerState ?? dispatchStatus ?? nonEmptyString(input?.status)
    const outcome = nonEmptyString(facts?.settlement) ?? nonEmptyString(dispatch?.stage)

    const startedAtMs =
      parseUtcTimestampMs(ctx?.dispatched_at) ??
      parseUtcTimestampMs(dispatch?.created_at) ??
      (typeof input?.startedAtMs === 'number' ? input.startedAtMs : undefined)
    let completedAtMs =
      parseUtcTimestampMs(ctx?.completed_at) ??
      parseUtcTimestampMs(task?.completed_at)
    if (
      completedAtMs === undefined &&
      isTerminalWorkerState(workerState ?? dockState ?? dispatchStatus)
    ) {
      completedAtMs =
        parseUtcTimestampMs(dispatch?.updated_at) ??
        parseUtcTimestampMs(facts?.changed_at)
    }
    if (completedAtMs === undefined && typeof input?.completedAtMs === 'number') {
      completedAtMs = input.completedAtMs
    }
    const durationMs =
      startedAtMs !== undefined &&
      completedAtMs !== undefined &&
      completedAtMs >= startedAtMs
        ? completedAtMs - startedAtMs
        : undefined

    const title =
      nonEmptyString(input?.title) ??
      nonEmptyString(task?.task_title) ??
      nonEmptyString(task?.display_name) ??
      nonEmptyString(ctx?.progress_note)
    const subject = nonEmptyString(reportRow?.subject)
    const body = nonEmptyString(reportRow?.body)
    const reportMessageId = nonEmptyString(reportRow?.id)
    const reportType = nonEmptyString(reportRow?.type)
    const reportAtMs = parseUtcTimestampMs(reportRow?.created_at)
    const found = Boolean(ctx || dispatch || facts || terminal || task || reportRow)

    return {
      ...base,
      found,
      ...(itemNumber !== undefined ? { itemNumber } : {}),
      ...(title ? { title } : {}),
      ...(subject ? { subject } : {}),
      ...(body ? { body } : {}),
      ...(reportMessageId ? { reportMessageId } : {}),
      ...(reportType ? { reportType } : {}),
      ...(reportAtMs !== undefined ? { reportAtMs } : {}),
      ...(statusRaw ? { statusRaw } : {}),
      ...(workerState ? { workerState } : {}),
      ...(dispatchStatus ? { dispatchStatus } : {}),
      ...(dockState ? { dockState } : {}),
      ...(outcome ? { outcome } : {}),
      ...(model ? { model } : {}),
      ...(parsedModel.effort ? { effort: parsedModel.effort } : {}),
      ...(modelLabel ? { modelLabel } : {}),
      ...(startedAtMs !== undefined ? { startedAtMs } : {}),
      ...(completedAtMs !== undefined ? { completedAtMs } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(worktreeId ? { worktreeId } : {}),
      ...(worktreePath ? { worktreePath } : {}),
      ...(worktreeExists !== undefined ? { worktreeExists } : {}),
      ...(branch ? { branch } : {}),
      ...(prUrl ? { prUrl } : {}),
      ...(prLabel ? { prLabel } : {})
    }
  } catch (error) {
    return {
      ...base,
      error: error instanceof Error ? error.message : String(error)
    }
  } finally {
    closeQuietly(itemsDb)
    closeQuietly(orchDb)
  }
}
