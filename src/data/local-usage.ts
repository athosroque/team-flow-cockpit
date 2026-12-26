// Leitura somente leitura das fontes locais de tempo e tokens do Orca/OpenCode.
// Nunca usa `orca-opencode-usage.json` nem percentuais de cota; cada recorte de tokens
// é feito por janela (`message.time_created`) para não atribuir a sessão inteira a um worker.
import { existsSync } from 'node:fs'
import type {
  ActivityFeedEvent,
  DelegatedSessionUsage,
  DispatchTimingStatus,
  ItemPrincipalUsage,
  LocalDispatchUsageRecord,
  LocalItemUsageRecord,
  LocalUsageSnapshot,
  SessionModelInfo,
  TokenRound,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerToolLogState
} from '../types'
import {
  createItemDelegationResolver,
  modelLabelForModelSource,
  normalizeDelegationSessionId,
  parseModelWithEffort,
  type DelegationEdgeRef,
  type DelegationMessageRef
} from './item-delegations'
import { hasTokenUsage } from './usage-format'
import { detectCacheMissRound } from './usage-rounds'
import {
  readAntigravityTranscript,
  resolveAntigravitySessionsDir,
  type AntigravityTranscriptRound
} from './antigravity-telemetry'
import {
  readActivityFeed,
  type ActivityFeedKnownBot,
  type ActivityFeedSessionBotRef,
  type ActivityFeedWorkerMeta
} from './activity-feed'
import {
  readWorkerToolLogs,
  type WorkerToolLogInput
} from './worker-tool-log'
import { readSessionTaskChecklistsFromDatabase } from './session-tasks'
import { normalizeOrcaSessionId } from './orca-session'
import {
  MIN_VALID_TIMESTAMP_MS as MIN_VALID_MS,
  parseUtcTimestampMs,
  resolveLocalUsagePaths,
  type LocalRuntimeReadOptions,
  type LocalUsageDbPaths
} from './local-runtime'
import {
  computeItemExecutionTimeline,
  extractItemStatusTransitions,
  type ItemInsightEventInput
} from './item-insights-parser'
import {
  readOpenCodeSessionWatermark,
  type OpenCodeSessionWatermark,
  type RoundDetailsSqliteDatabase
} from './round-details-reader'

export { parseUtcTimestampMs, resolveLocalUsagePaths } from './local-runtime'
export type { LocalUsageDbPaths } from './local-runtime'

/** Teto de rodadas enviadas por escopo no snapshot (o resumo cobre todas as rodadas). */
export const MAX_ROUNDS_PAYLOAD = 32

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

export interface LocalUsageReadOptions extends LocalRuntimeReadOptions {
  now?: number
  /** Override do diretório raiz de `agy-sessions` (Antigravity); default resolvido por SO. */
  antigravitySessionsDir?: string
  /** Restringe as séries de rodadas de chat a estes chatIds (vazio = nenhuma; ausente = todas). */
  chatIds?: readonly string[]
  /** Bots conhecidos (snapshot) para resolver handles do Feed Temporal por vínculo real. */
  knownBots?: readonly ActivityFeedKnownBot[]
  /** Mapa `sessionId -> bot` (snapshot) para resolver handles do Feed Temporal. */
  sessionBots?: Record<string, ActivityFeedSessionBotRef>
  /** Metadados de worktree/branch/ordinal por dispatchId para o Feed Temporal. */
  workerMeta?: Record<string, ActivityFeedWorkerMeta>
  /** Ordinais explícitos `dispatchId -> N` vindos do snapshot/worker. */
  workerOrdinals?: Record<string, number>
  /** Workers ativos cujo mini-log de tools será coletado; vazio/ausente = nenhum. */
  activeWorkers?: readonly WorkerToolLogInput[]
  /** Sessões adicionais relevantes para checklists (chats/workers/itens além dos já lidos). */
  taskSessionIds?: readonly string[]
  /** Desliga a projeção do Feed Temporal (default: ligada). */
  includeActivityFeed?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function creatorSessionOf(value: unknown): string | undefined {
  const raw = nonEmptyString(value)
  if (!raw) return undefined
  return normalizeOrcaSessionId(raw) ?? raw
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') {
    const asNumber = Number(value)
    return Number.isFinite(asNumber) ? asNumber : undefined
  }
  return undefined
}

export function emptyLocalUsageSnapshot(): LocalUsageSnapshot {
  return {
    sessionModels: {},
    chatTokens: {},
    chatRounds: {},
    dispatches: {},
    itemsByUid: {},
    itemsByKey: {}
  }
}

async function loadSqliteModule(): Promise<SqliteModule | null> {
  try {
    // Especificador dinâmico evita exigir typings de `node:sqlite` em builds antigos.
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

interface ItemDbRow {
  uid?: unknown
  number?: unknown
  owner_bot_id?: unknown
  chat_id?: unknown
  status?: unknown
  created_at?: unknown
  closed_at?: unknown
}

interface ContextDbRow {
  id?: unknown
  task_id?: unknown
  assignee_orca_session_id?: unknown
  creator_orca_session_id?: unknown
  dispatched_at?: unknown
  completed_at?: unknown
  status?: unknown
  origin_ref?: unknown
  for_message_id?: unknown
}

interface ItemEventDbRow {
  item_uid?: unknown
  kind?: unknown
  data?: unknown
}

interface ItemStatusEventDbRow {
  item_uid?: unknown
  kind?: unknown
  data?: unknown
  created_at?: unknown
}

interface ItemLinkDbRow {
  item_uid?: unknown
  ref?: unknown
  kind?: unknown
}

interface WorkerDockDelegationDbRow {
  source?: unknown
  target?: unknown
  last_at?: unknown
  message_id?: unknown
}

interface MessageDbRow {
  id?: unknown
  from_handle?: unknown
  to_handle?: unknown
  type?: unknown
  subject?: unknown
  created_at?: unknown
}

interface WorkerDockFactDbRow {
  dispatch_id?: unknown
  state?: unknown
  model?: unknown
  changed_at?: unknown
}

interface WorkerPresenceDbRow {
  dispatch_id?: unknown
  presence?: unknown
  updated_at?: unknown
}

interface TaskTitleDbRow {
  id?: unknown
  task_title?: unknown
  display_name?: unknown
}

interface WorkerDispatchDbRow {
  dispatch_id?: unknown
  state?: unknown
}

interface DomainDbRow {
  session_id?: unknown
  record_json?: unknown
}

interface SessionTotalsDbRow {
  tokens_input?: unknown
  tokens_output?: unknown
  tokens_reasoning?: unknown
  tokens_cache_read?: unknown
  tokens_cache_write?: unknown
  cost?: unknown
}

interface ParsedItemRow {
  uid: string
  number: number
  ownerBotId: string
  chatId?: string
  status: string
  createdAtMs?: number
  closedAtMs?: number
}

function readItems(db: SqliteDatabase | null): ParsedItemRow[] {
  const rows = queryRows<ItemDbRow>(
    db,
    'SELECT uid, number, owner_bot_id, chat_id, status, created_at, closed_at FROM items'
  )
  const items: ParsedItemRow[] = []
  for (const row of rows) {
    const uid = nonEmptyString(row.uid)
    const number = finiteNumber(row.number)
    const ownerBotId = nonEmptyString(row.owner_bot_id)
    if (!uid || number === undefined || !ownerBotId) continue
    const createdAtRaw = finiteNumber(row.created_at)
    const closedAtRaw = finiteNumber(row.closed_at)
    const createdAtMs =
      createdAtRaw !== undefined && createdAtRaw >= MIN_VALID_MS ? createdAtRaw : undefined
    const closedAtMs =
      closedAtRaw !== undefined && closedAtRaw >= MIN_VALID_MS ? closedAtRaw : undefined
    items.push({
      uid,
      number,
      ownerBotId,
      ...(nonEmptyString(row.chat_id) ? { chatId: nonEmptyString(row.chat_id) } : {}),
      status: (nonEmptyString(row.status) ?? '').toLowerCase(),
      ...(createdAtMs !== undefined ? { createdAtMs } : {}),
      ...(closedAtMs !== undefined ? { closedAtMs } : {})
    })
  }
  return items
}

function readContexts(db: SqliteDatabase | null): ContextDbRow[] {
  const columns = tableColumns(db, 'dispatch_contexts')
  const select = [
    'id',
    'task_id',
    'assignee_orca_session_id',
    'creator_orca_session_id',
    'dispatched_at',
    'completed_at',
    'status',
    'origin_ref',
    'for_message_id'
  ]
    .map((column) => (columns.has(column) ? column : `NULL AS ${column}`))
    .join(', ')
  return queryRows<ContextDbRow>(db, `SELECT ${select} FROM dispatch_contexts`)
}

/** Vínculos explícitos `orca bot item link` (`kind='dispatch'`); schema ausente degrada para vazio. */
function readDispatchItemLinks(db: SqliteDatabase | null): Map<string, string[]> {
  const rows = queryRows<ItemLinkDbRow>(
    db,
    "SELECT item_uid, ref FROM item_links WHERE kind = 'dispatch'"
  )
  const links = new Map<string, string[]>()
  for (const row of rows) {
    const itemUid = nonEmptyString(row.item_uid)
    const dispatchId = nonEmptyString(row.ref)
    if (!itemUid || !dispatchId) continue
    const list = links.get(itemUid) ?? []
    if (!list.includes(dispatchId)) list.push(dispatchId)
    links.set(itemUid, list)
  }
  return links
}

/** Todos os refs de `item_links` por item (`kind:ref`), inclusive `file:msg_...` e `dispatch:ctx_...`. */
function readAllItemLinkRefs(db: SqliteDatabase | null): Map<string, string[]> {
  const rows = queryRows<ItemLinkDbRow>(db, 'SELECT item_uid, kind, ref FROM item_links')
  const links = new Map<string, string[]>()
  for (const row of rows) {
    const itemUid = nonEmptyString(row.item_uid)
    const ref = nonEmptyString(row.ref)
    if (!itemUid || !ref) continue
    const kind = (nonEmptyString(row.kind) ?? '').toLowerCase()
    let value = ref
    if (kind === 'dispatch') {
      value = /^dispatch:/i.test(ref) ? ref : `dispatch:${ref}`
    } else if (!/^dispatch:/i.test(ref) && !/\bmsg_/i.test(ref)) {
      // Outros kinds (pr/url/file/automation) não viram vínculo de dispatch por conter ctx_ solto.
      continue
    }
    const list = links.get(itemUid) ?? []
    if (!list.includes(value)) list.push(value)
    links.set(itemUid, list)
  }
  return links
}

function collectJsonStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 5 || out.length >= 80) return
  if (typeof value === 'string') {
    const text = value.trim()
    if (text) out.push(text)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectJsonStrings(item, out, depth + 1)
    return
  }
  if (!isRecord(value)) return
  for (const entry of Object.values(value)) collectJsonStrings(entry, out, depth + 1)
}

/** Textos de eventos/comentários/notas (`item_events.data`) por item, em ordem cronológica. */
function readItemEventTexts(db: SqliteDatabase | null): Map<string, string[]> {
  const rows = queryRows<ItemEventDbRow>(
    db,
    'SELECT item_uid, kind, data FROM item_events ORDER BY id ASC'
  )
  const texts = new Map<string, string[]>()
  for (const row of rows) {
    const itemUid = nonEmptyString(row.item_uid)
    if (!itemUid) continue
    const collected: string[] = []
    if (typeof row.data === 'string') {
      try {
        collectJsonStrings(JSON.parse(row.data), collected)
      } catch {
        collected.push(row.data)
      }
    } else if (isRecord(row.data)) {
      collectJsonStrings(row.data, collected)
    }
    if (collected.length === 0) continue
    const list = texts.get(itemUid) ?? []
    list.push(...collected)
    texts.set(itemUid, list)
  }
  return texts
}

/** Transições reais de status (`item_events`) em lote por item, sem N+1 de consulta. */
function readItemStatusEvents(db: SqliteDatabase | null): Map<string, ItemInsightEventInput[]> {
  const columns = tableColumns(db, 'item_events')
  if (columns.size === 0 || !columns.has('created_at')) return new Map()
  const orderBy = columns.has('id') ? 'created_at ASC, id ASC' : 'created_at ASC'
  const rows = queryRows<ItemStatusEventDbRow>(
    db,
    `SELECT item_uid, kind, data, created_at FROM item_events
     WHERE lower(kind) IN ('status', 'status_changed', 'status-changed')
     ORDER BY ${orderBy}`
  )
  const eventsByUid = new Map<string, ItemInsightEventInput[]>()
  for (const row of rows) {
    const itemUid = nonEmptyString(row.item_uid)
    const kind = nonEmptyString(row.kind)
    const rawAt = finiteNumber(row.created_at)
    if (!itemUid || !kind || rawAt === undefined || rawAt < MIN_VALID_MS) continue
    const list = eventsByUid.get(itemUid) ?? []
    list.push({ kind, data: row.data, createdAtMs: rawAt })
    eventsByUid.set(itemUid, list)
  }
  return eventsByUid
}

function readWorkerDockDelegations(db: SqliteDatabase | null): DelegationEdgeRef[] {
  const rows = queryRows<WorkerDockDelegationDbRow>(
    db,
    'SELECT source, target, last_at, message_id FROM worker_dock_delegations'
  )
  const edges: DelegationEdgeRef[] = []
  for (const row of rows) {
    const source = nonEmptyString(row.source)
    const target = nonEmptyString(row.target)
    const messageId = nonEmptyString(row.message_id)
    if (!source || !target || !messageId) continue
    const lastAt = finiteNumber(row.last_at)
    edges.push({
      source,
      target,
      messageId,
      ...(lastAt !== undefined ? { lastAtMs: lastAt } : {})
    })
  }
  return edges
}

function readDelegationMessages(db: SqliteDatabase | null): DelegationMessageRef[] {
  const rows = queryRows<MessageDbRow>(
    db,
    'SELECT id, from_handle, to_handle, type, subject, created_at FROM messages'
  )
  const messages: DelegationMessageRef[] = []
  for (const row of rows) {
    const id = nonEmptyString(row.id)
    if (!id) continue
    const createdAtMs = parseUtcTimestampMs(row.created_at)
    messages.push({
      id,
      ...(nonEmptyString(row.from_handle) ? { fromHandle: nonEmptyString(row.from_handle) } : {}),
      ...(nonEmptyString(row.to_handle) ? { toHandle: nonEmptyString(row.to_handle) } : {}),
      ...(nonEmptyString(row.type) ? { type: nonEmptyString(row.type) } : {}),
      ...(nonEmptyString(row.subject) ? { subject: nonEmptyString(row.subject) } : {}),
      ...(createdAtMs !== undefined ? { createdAtMs } : {})
    })
  }
  return messages
}

interface WorkerDockFactInfo {
  state?: string
  model?: string
}

function readWorkerDockFacts(db: SqliteDatabase | null): Map<string, WorkerDockFactInfo> {
  const rows = queryRows<WorkerDockFactDbRow>(
    db,
    'SELECT dispatch_id, state, model FROM worker_dock_facts'
  )
  const facts = new Map<string, WorkerDockFactInfo>()
  for (const row of rows) {
    const dispatchId = nonEmptyString(row.dispatch_id)
    if (!dispatchId) continue
    facts.set(dispatchId, {
      ...(nonEmptyString(row.state) ? { state: nonEmptyString(row.state) } : {}),
      ...(nonEmptyString(row.model) ? { model: nonEmptyString(row.model) } : {})
    })
  }
  return facts
}

function readWorkerPresences(db: SqliteDatabase | null): Map<string, string> {
  const rows = queryRows<WorkerPresenceDbRow>(
    db,
    'SELECT dispatch_id, presence FROM worker_presence'
  )
  const presences = new Map<string, string>()
  for (const row of rows) {
    const dispatchId = nonEmptyString(row.dispatch_id)
    const presence = nonEmptyString(row.presence)
    if (dispatchId && presence) presences.set(dispatchId, presence)
  }
  return presences
}

function readTaskTitles(db: SqliteDatabase | null): Map<string, string> {
  const rows = queryRows<TaskTitleDbRow>(
    db,
    'SELECT id, task_title, display_name FROM tasks'
  )
  const titles = new Map<string, string>()
  for (const row of rows) {
    const id = nonEmptyString(row.id)
    if (!id) continue
    const title = nonEmptyString(row.task_title) ?? nonEmptyString(row.display_name)
    if (title) titles.set(id, title)
  }
  return titles
}

function readTaskTexts(db: SqliteDatabase | null): Map<string, string> {
  const columns = tableColumns(db, 'tasks')
  if (columns.size === 0) return new Map()
  const select = ['id', 'task_title', 'display_name', 'spec']
    .map((column) => (columns.has(column) ? column : `NULL AS ${column}`))
    .join(', ')
  const rows = queryRows<Record<string, unknown>>(db, `SELECT ${select} FROM tasks`)
  const texts = new Map<string, string>()
  for (const row of rows) {
    const id = nonEmptyString(row.id)
    if (!id) continue
    const text = [row.task_title, row.display_name, row.spec]
      .map((value) => nonEmptyString(value))
      .filter((value): value is string => Boolean(value))
      .join('\n')
    if (text) texts.set(id, text)
  }
  return texts
}

function readDispatchWorkspaces(db: SqliteDatabase | null): Map<string, string> {
  const map = new Map<string, string>()
  const rows = queryRows<{ dispatch_id?: unknown; worktree_id?: unknown }>(
    db,
    'SELECT dispatch_id, worktree_id FROM worker_dispatches'
  )
  for (const row of rows) {
    const dispatchId = nonEmptyString(row.dispatch_id)?.toLowerCase()
    const worktreeId = nonEmptyString(row.worktree_id)
    if (dispatchId && worktreeId) map.set(dispatchId, worktreeId)
  }
  const terminalRows = queryRows<{
    origin_dispatch_id?: unknown
    owner_dispatch_id?: unknown
    worktree_id?: unknown
  }>(db, 'SELECT origin_dispatch_id, owner_dispatch_id, worktree_id FROM worker_terminal_resources')
  for (const row of terminalRows) {
    const worktreeId = nonEmptyString(row.worktree_id)
    if (!worktreeId) continue
    for (const raw of [row.origin_dispatch_id, row.owner_dispatch_id]) {
      const dispatchId = nonEmptyString(raw)?.toLowerCase()
      if (dispatchId && !map.has(dispatchId)) map.set(dispatchId, worktreeId)
    }
  }
  return map
}

function readWorkerStates(db: SqliteDatabase | null): Map<string, string> {
  const rows = queryRows<WorkerDispatchDbRow>(db, 'SELECT dispatch_id, state FROM worker_dispatches')
  const states = new Map<string, string>()
  for (const row of rows) {
    const dispatchId = nonEmptyString(row.dispatch_id)
    const state = nonEmptyString(row.state)
    if (dispatchId && state) states.set(dispatchId, state)
  }
  return states
}

interface HandleChainEntry {
  nativeId: string
  fence?: number
  agent?: string
}

interface ContextBoundary {
  afterFence: number
  clearedAtMs?: number
}

function isAntigravityProvider(value: string | undefined): boolean {
  const clean = (value ?? '').trim().toLowerCase()
  if (!clean) return false
  return (
    clean === 'antigravity' ||
    clean.startsWith('antigravity/') ||
    clean === 'gemini' ||
    clean.startsWith('gemini/') ||
    clean.startsWith('gemini-')
  )
}

function extractHandleEntries(record: Record<string, unknown>): HandleChainEntry[] {
  const chain = record.providerHandleChain
  if (!Array.isArray(chain)) return []
  const entries: HandleChainEntry[] = []
  for (const entry of chain) {
    if (!isRecord(entry)) continue
    const handle = entry.handle
    if (!isRecord(handle)) continue
    const nativeId = nonEmptyString(handle.nativeId)
    if (!nativeId) continue
    const fence = finiteNumber(entry.mintedAtFence)
    const agent = nonEmptyString(handle.agent)
    entries.push({
      nativeId,
      ...(fence !== undefined ? { fence } : {}),
      ...(agent ? { agent } : {})
    })
  }
  return entries
}

function uniqueNativeIds(entries: readonly HandleChainEntry[]): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    if (seen.has(entry.nativeId)) continue
    seen.add(entry.nativeId)
    ids.push(entry.nativeId)
  }
  return ids
}

/** `providerContextBoundary` real do Orca: `{ operationId, afterFence, clearedAt }`. */
function parseContextBoundary(value: unknown): ContextBoundary | undefined {
  if (!isRecord(value)) return undefined
  const afterFenceRaw = finiteNumber(value.afterFence)
  const afterFence =
    afterFenceRaw !== undefined && afterFenceRaw >= 0 ? afterFenceRaw : undefined
  const clearedAtRaw = finiteNumber(value.clearedAt)
  const clearedAtMs =
    clearedAtRaw !== undefined && clearedAtRaw >= MIN_VALID_MS ? clearedAtRaw : undefined
  if (afterFence === undefined && clearedAtMs === undefined) return undefined
  return {
    afterFence: afterFence ?? -1,
    ...(clearedAtMs !== undefined ? { clearedAtMs } : {})
  }
}

interface CardSessionChain {
  activeNativeIds: string[]
  preBoundaryNativeIds: ReadonlySet<string>
  clearedAtMs?: number
  hasBoundary: boolean
  provider?: string
}

interface DomainRecordsRead {
  nativeMap: Map<string, string[]>
  cardChainMap: Map<string, CardSessionChain>
  sessionModels: Record<string, SessionModelInfo>
  antigravityNativeIds: ReadonlySet<string>
  antigravitySessionIdsByNative: Map<string, string[]>
}

function readDomainRecords(db: SqliteDatabase | null): DomainRecordsRead {
  const nativeMap = new Map<string, string[]>()
  const cardChainMap = new Map<string, CardSessionChain>()
  const sessionModels: Record<string, SessionModelInfo> = {}
  const antigravityNativeIds = new Set<string>()
  const antigravitySessionIdsByNative = new Map<string, string[]>()
  const rememberAntigravityOwner = (nativeId: string, sessionId: string): void => {
    const owners = antigravitySessionIdsByNative.get(nativeId) ?? []
    if (!owners.includes(sessionId)) owners.push(sessionId)
    antigravitySessionIdsByNative.set(nativeId, owners)
  }
  const rows = queryRows<DomainDbRow>(
    db,
    'SELECT session_id, record_json FROM agent_session_records'
  )
  for (const row of rows) {
    const sessionId = nonEmptyString(row.session_id)?.toLowerCase()
    if (!sessionId) continue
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
    const natives = uniqueNativeIds(entries)
    if (natives.length > 0) nativeMap.set(sessionId, natives)
    const provider = nonEmptyString(parsed.provider)
    if (isAntigravityProvider(provider)) {
      for (const nativeId of natives) {
        antigravityNativeIds.add(nativeId)
        rememberAntigravityOwner(nativeId, sessionId)
      }
    } else {
      for (const entry of entries) {
        if (isAntigravityProvider(entry.agent)) {
          antigravityNativeIds.add(entry.nativeId)
          rememberAntigravityOwner(entry.nativeId, sessionId)
        }
      }
    }
    const boundary = parseContextBoundary(parsed.providerContextBoundary)
    if (boundary) {
      const activeNativeIds = uniqueNativeIds(
        entries.filter((entry) => entry.fence !== undefined && entry.fence > boundary.afterFence)
      )
      const preBoundaryNativeIds = new Set(
        entries
          .filter((entry) => entry.fence === undefined || entry.fence <= boundary.afterFence)
          .map((entry) => entry.nativeId)
      )
      cardChainMap.set(sessionId, {
        activeNativeIds,
        preBoundaryNativeIds,
        ...(boundary.clearedAtMs !== undefined ? { clearedAtMs: boundary.clearedAtMs } : {}),
        hasBoundary: true,
        ...(provider ? { provider } : {})
      })
    } else if (natives.length > 0 || provider) {
      cardChainMap.set(sessionId, {
        activeNativeIds: natives,
        preBoundaryNativeIds: new Set<string>(),
        hasBoundary: false,
        ...(provider ? { provider } : {})
      })
    }
    const options = isRecord(parsed.options) ? parsed.options : undefined
    const model = nonEmptyString(options?.model)
    const effort = nonEmptyString(options?.effort)
    const effortSource = nonEmptyString(options?.effortSource)
    const lastTurn = isRecord(parsed.lastTurn) ? parsed.lastTurn : undefined
    const lastTurnRaw = finiteNumber(lastTurn?.at)
    const lastTurnAtMs =
      lastTurnRaw !== undefined && lastTurnRaw >= MIN_VALID_MS ? lastTurnRaw : undefined
    if (provider || model || effort || lastTurnAtMs !== undefined) {
      sessionModels[sessionId] = {
        ...(provider ? { provider } : {}),
        ...(model ? { model } : {}),
        ...(effort ? { effort } : {}),
        ...(effortSource ? { effortSource } : {}),
        ...(lastTurnAtMs !== undefined ? { lastTurnAtMs } : {})
      }
    }
  }
  return {
    nativeMap,
    cardChainMap,
    sessionModels,
    antigravityNativeIds,
    antigravitySessionIdsByNative
  }
}

interface OpencodeSessionModelRow {
  model?: unknown
}

function parseOpencodeSessionModel(
  raw: unknown
): { model: string; effort?: string } | undefined {
  const text = nonEmptyString(raw)
  if (!text) return undefined
  if (text.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(text)
      if (!isRecord(parsed)) return undefined
      const id = nonEmptyString(parsed.id)
      if (!id) return undefined
      const providerId = nonEmptyString(parsed.providerID)
      const variant = nonEmptyString(parsed.variant)
      return {
        model: providerId ? `${providerId}/${id}` : id,
        ...(variant && variant.toLowerCase() !== 'default' ? { effort: variant } : {})
      }
    } catch {
      return undefined
    }
  }
  return { model: text }
}

function readOpencodeSessionModel(
  stmt: SqliteStatement | null,
  nativeIds: readonly string[]
): { model: string; effort?: string } | undefined {
  if (!stmt) return undefined
  for (const nativeId of [...nativeIds].reverse()) {
    try {
      const row = stmt.get(nativeId) as OpencodeSessionModelRow | undefined
      const parsed = parseOpencodeSessionModel(row?.model)
      if (parsed) return parsed
    } catch {
      continue
    }
  }
  return undefined
}

function emptyTokens(): TokenUsageSummary {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
}

function sanitizeCount(value: unknown): number {
  const n = finiteNumber(value)
  return n !== undefined && n > 0 ? n : 0
}

function addTokenTotals(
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

function finalizeTokens(totals: TokenUsageSummary): TokenUsageSummary | undefined {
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

function sessionTokensFromRow(row: SessionTotalsDbRow | undefined): TokenUsageSummary | undefined {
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

interface ParsedTokenRound {
  id: string
  round: TokenRound
  reasoning: number
  cost: number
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

function rememberAntigravityTranscriptPath(sessionId: string, filePath: string): void {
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
    parsedRounds.push({
      id: `${atMs}:${idKey}`,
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

function getOpenCodeSessionRounds(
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

function tokensFromRounds(rounds: readonly ParsedTokenRound[]): TokenUsageSummary | undefined {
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

function buildCleanRoundSeries(options: {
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

function buildRoundSeries(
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

function lookupNatives(map: Map<string, string[]>, sessionId: unknown): string[] {
  const key = nonEmptyString(sessionId)?.toLowerCase()
  if (!key) return []
  return map.get(key) ?? []
}

function resolveDispatchTiming(input: {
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

function nextDispatchStartMs(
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

/**
 * Lê os quatro bancos locais (somente leitura) e devolve tempo/tokens recortados por janela.
 * Qualquer banco ausente, ilegível ou schema divergente degrada para "sem dado" (nunca lança).
 */
export async function readLocalUsage(
  options: LocalUsageReadOptions = {}
): Promise<LocalUsageSnapshot> {
  const snapshot = emptyLocalUsageSnapshot()
  const sqlite = await loadSqliteModule()
  if (!sqlite) return snapshot
  const now =
    typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now()
  const paths = resolveLocalUsagePaths(options)
  lastLocalUsagePaths = paths
  const chatIdFilter = Array.isArray(options.chatIds)
    ? new Set(
        options.chatIds
          .map((chatId) => (typeof chatId === 'string' ? chatId.trim().toLowerCase() : ''))
          .filter(Boolean)
      )
    : null

  const botItemsDb = openReadOnly(sqlite, paths.botItemsDb)
  const orchestrationDb = openReadOnly(sqlite, paths.orchestrationDb)
  const domainDb = openReadOnly(sqlite, paths.agentSessionDomainDb)
  const opencodeDb = openReadOnly(sqlite, paths.opencodeDb)

  try {
    const items = readItems(botItemsDb)
    const itemsByUid = new Map<string, ParsedItemRow>()
    for (const item of items) itemsByUid.set(item.uid, item)
    const dispatchLinksByItemUid = readDispatchItemLinks(botItemsDb)
    const allLinksByItemUid = readAllItemLinkRefs(botItemsDb)
    const itemEventTextsByUid = readItemEventTexts(botItemsDb)
    const itemStatusEventsByUid = readItemStatusEvents(botItemsDb)

    const contexts = readContexts(orchestrationDb)
    const taskSessionIds: string[] = []
    const seenTaskSessionIds = new Set<string>()
    const addTaskSessionId = (value: string | undefined): void => {
      const clean = value?.trim()
      if (!clean) return
      const key = clean.toLowerCase()
      if (seenTaskSessionIds.has(key)) return
      seenTaskSessionIds.add(key)
      taskSessionIds.push(clean)
    }
    for (const chatId of chatIdFilter ?? []) addTaskSessionId(chatId)
    for (const item of items) addTaskSessionId(item.chatId)
    for (const context of contexts) {
      addTaskSessionId(nonEmptyString(context.assignee_orca_session_id))
      addTaskSessionId(creatorSessionOf(context.creator_orca_session_id))
    }
    for (const sessionId of options.taskSessionIds ?? []) {
      if (typeof sessionId === 'string') addTaskSessionId(sessionId)
    }
    if (taskSessionIds.length > 0) {
      const tasks = readSessionTaskChecklistsFromDatabase(domainDb, taskSessionIds)
      if (Object.keys(tasks).length > 0) snapshot.sessionTasks = tasks
    }
    const workerStates = readWorkerStates(orchestrationDb)
    const dispatchWorkspacesByLower = readDispatchWorkspaces(orchestrationDb)
    const dockFacts = readWorkerDockFacts(orchestrationDb)
    const presences = readWorkerPresences(orchestrationDb)
    const taskTitles = readTaskTitles(orchestrationDb)
    const taskTexts = readTaskTexts(orchestrationDb)
    const dockDelegations = readWorkerDockDelegations(orchestrationDb)
    const delegationMessages = readDelegationMessages(orchestrationDb)
    const {
      nativeMap,
      cardChainMap,
      sessionModels,
      antigravityNativeIds,
      antigravitySessionIdsByNative
    } = readDomainRecords(domainDb)
    snapshot.sessionModels = sessionModels
    const antigravitySessionsDir = resolveAntigravitySessionsDir({
      homedir: options.homedir,
      platform: options.platform,
      env: options.env,
      orcaDataDir: options.orcaDataDir,
      sessionsDir: options.antigravitySessionsDir
    })
    if (antigravitySessionsDir) lastAntigravitySessionsDir = antigravitySessionsDir
    const antigravityTranscriptFor = (nativeId: string) => {
      try {
        const transcript = readAntigravityTranscript(nativeId, {
          sessionsDir: antigravitySessionsDir,
          now
        })
        if (transcript?.filePath) {
          for (const sessionId of antigravitySessionIdsByNative.get(nativeId) ?? []) {
            rememberAntigravityTranscriptPath(sessionId, transcript.filePath)
          }
          rememberAntigravityTranscriptPath(nativeId, transcript.filePath)
        }
        return transcript
      } catch {
        return null
      }
    }
    const toParsedAntigravityRounds = (
      nativeId: string,
      rounds: readonly AntigravityTranscriptRound[],
      fromMs: number,
      endMs: number,
      inclusiveEnd = false
    ): ParsedTokenRound[] => {
      const parsed: ParsedTokenRound[] = []
      for (let index = 0; index < rounds.length; index += 1) {
        const round = rounds[index]
        if (round.atMs < fromMs) continue
        if (inclusiveEnd ? round.atMs > endMs : round.atMs >= endMs) continue
        parsed.push({
          id: `ag:${nativeId}:${round.atMs}:${index}`,
          round: {
            atMs: round.atMs,
            input: round.input,
            cacheRead: round.cacheRead,
            cacheWrite: 0,
            context: round.input + round.cacheRead,
            output: round.output
          },
          reasoning: 0,
          cost: 0
        })
      }
      return parsed
    }
    const parseRoundsInRange = (
      nativeIds: readonly string[],
      fromMs: number,
      endExclusiveMs: number
    ): ParsedTokenRound[] => {
      if (nativeIds.length === 0) return []
      const ocNatives: string[] = []
      const agNatives: string[] = []
      for (const nativeId of nativeIds) {
        if (antigravityNativeIds.has(nativeId)) agNatives.push(nativeId)
        else ocNatives.push(nativeId)
      }
      const rounds: ParsedTokenRound[] = []
      if (
        opencodeDb &&
        ocNatives.length > 0 &&
        Number.isFinite(fromMs) &&
        Number.isFinite(endExclusiveMs) &&
        endExclusiveMs > fromMs
      ) {
        const seen = new Set<string>()
        for (const nativeId of ocNatives) {
          for (const entry of getOpenCodeSessionRounds(
            opencodeDb,
            paths.opencodeDb,
            nativeId
          )) {
            if (entry.round.atMs < fromMs || entry.round.atMs >= endExclusiveMs) continue
            if (seen.has(entry.id)) continue
            seen.add(entry.id)
            rounds.push(entry)
          }
        }
      }
      for (const nativeId of agNatives) {
        const transcript = antigravityTranscriptFor(nativeId)
        if (!transcript) continue
        rounds.push(
          ...toParsedAntigravityRounds(nativeId, transcript.rounds, fromMs, endExclusiveMs)
        )
      }
      rounds.sort((a, b) => a.round.atMs - b.round.atMs || a.id.localeCompare(b.id))
      return rounds
    }
    const windowTokensForNatives = (
      nativeIds: readonly string[],
      fromMs: number,
      toMs: number
    ): TokenUsageSummary | undefined => {
      if (nativeIds.length === 0) return undefined
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) return undefined
      const ocNatives: string[] = []
      const agNatives: string[] = []
      for (const nativeId of nativeIds) {
        if (antigravityNativeIds.has(nativeId)) agNatives.push(nativeId)
        else ocNatives.push(nativeId)
      }
      const totals = emptyTokens()
      let any = false
      if (opencodeDb && ocNatives.length > 0) {
        const ocRounds: ParsedTokenRound[] = []
        const seen = new Set<string>()
        for (const nativeId of ocNatives) {
          for (const entry of getOpenCodeSessionRounds(
            opencodeDb,
            paths.opencodeDb,
            nativeId
          )) {
            if (entry.round.atMs < fromMs || entry.round.atMs > toMs) continue
            if (seen.has(entry.id)) continue
            seen.add(entry.id)
            ocRounds.push(entry)
          }
        }
        const ocTokens = tokensFromRounds(ocRounds)
        if (ocTokens) {
          addTokenTotals(totals, ocTokens)
          any = true
        }
      }
      if (agNatives.length > 0) {
        const agRounds: ParsedTokenRound[] = []
        for (const nativeId of agNatives) {
          const transcript = antigravityTranscriptFor(nativeId)
          if (!transcript) continue
          agRounds.push(
            ...toParsedAntigravityRounds(nativeId, transcript.rounds, fromMs, toMs, true)
          )
        }
        const agTokens = tokensFromRounds(agRounds)
        if (agTokens) {
          addTokenTotals(totals, agTokens)
          any = true
        }
      }
      if (!any) return undefined
      return finalizeTokens(totals)
    }

    // 1) Tokens acumulados da sessão nativa por chat Orca (Home/chat aberto).
    const sessionStmt = opencodeDb
      ? (() => {
          try {
            return opencodeDb.prepare(
              'SELECT tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write, cost FROM session WHERE id = ?'
            )
          } catch {
            return null
          }
        })()
      : null
    const sessionTotalsCache = new Map<string, TokenUsageSummary | undefined>()
    const sessionTotalsFor = (nativeId: string): TokenUsageSummary | undefined => {
      if (sessionTotalsCache.has(nativeId)) return sessionTotalsCache.get(nativeId)
      if (!sessionStmt) {
        sessionTotalsCache.set(nativeId, undefined)
        return undefined
      }
      let tokens: TokenUsageSummary | undefined
      try {
        const row = sessionStmt.get(nativeId) as SessionTotalsDbRow | undefined
        tokens = sessionTokensFromRow(row)
      } catch {
        tokens = undefined
      }
      sessionTotalsCache.set(nativeId, tokens)
      return tokens
    }
    const opencodeModelStmt = opencodeDb
      ? (() => {
          try {
            return opencodeDb.prepare('SELECT model FROM session WHERE id = ?')
          } catch {
            return null
          }
        })()
      : null
    const setChatTelemetryAvailable = (chatId: string, available: boolean): void => {
      snapshot.chatTelemetryAvailable = {
        ...(snapshot.chatTelemetryAvailable ?? {}),
        [chatId]: available
      }
    }
    const markCleanChat = (
      chatId: string,
      boundary: { contextBoundary?: boolean; clearedAtMs?: number } = {}
    ): void => {
      setChatTelemetryAvailable(chatId, true)
      if (chatIdFilter && !chatIdFilter.has(chatId)) return
      snapshot.chatRounds[chatId] = buildCleanRoundSeries(boundary)
    }
    for (const [chatId, card] of cardChainMap) {
      const activeNativeIds = card.activeNativeIds
      const existingModel = snapshot.sessionModels?.[chatId]
      if (!existingModel?.model) {
        const fallback = readOpencodeSessionModel(opencodeModelStmt, activeNativeIds)
        if (fallback) {
          snapshot.sessionModels = {
            ...(snapshot.sessionModels ?? {}),
            [chatId]: {
              provider: existingModel?.provider ?? 'opencode',
              model: fallback.model,
              ...(existingModel?.effort
                ? { effort: existingModel.effort }
                : fallback.effort
                  ? { effort: fallback.effort }
                  : {}),
              ...(existingModel?.effortSource
                ? { effortSource: existingModel.effortSource }
                : fallback.effort
                  ? { effortSource: 'saved' }
                  : {}),
              ...(existingModel?.lastTurnAtMs !== undefined
                ? { lastTurnAtMs: existingModel.lastTurnAtMs }
                : {})
            }
          }
        }
      }
      const cardProvider = snapshot.sessionModels?.[chatId]?.provider ?? card.provider
      const cardIsAntigravity =
        isAntigravityProvider(cardProvider) ||
        activeNativeIds.some((nativeId) => antigravityNativeIds.has(nativeId)) ||
        [...card.preBoundaryNativeIds].some((nativeId) => antigravityNativeIds.has(nativeId))
      const boundaryOptions = {
        contextBoundary: card.hasBoundary,
        ...(card.clearedAtMs !== undefined ? { clearedAtMs: card.clearedAtMs } : {})
      }
      if (cardIsAntigravity) {
        const fromMs = card.hasBoundary ? (card.clearedAtMs ?? 0) : 0
        let available = false
        const parsedAntigravityRounds: ParsedTokenRound[] = []
        for (const nativeId of activeNativeIds) {
          const transcript = antigravityTranscriptFor(nativeId)
          if (!transcript) continue
          available = true
          parsedAntigravityRounds.push(
            ...toParsedAntigravityRounds(nativeId, transcript.rounds, fromMs, now + 1)
          )
        }
        if (!available) {
          for (const nativeId of card.preBoundaryNativeIds) {
            if (!antigravityTranscriptFor(nativeId)) continue
            available = true
            break
          }
        }
        // Pós-/clear sem rodadas novas, Home virgem (sem handle) ou fonte legível sem rodadas: limpo.
        if (
          parsedAntigravityRounds.length === 0 &&
          (card.hasBoundary || activeNativeIds.length === 0 || available)
        ) {
          markCleanChat(chatId, boundaryOptions)
          continue
        }
        setChatTelemetryAvailable(chatId, available)
        if (!available) continue
        parsedAntigravityRounds.sort(
          (a, b) => a.round.atMs - b.round.atMs || a.id.localeCompare(b.id)
        )
        const derivedTokens = tokensFromRounds(parsedAntigravityRounds)
        if (derivedTokens) snapshot.chatTokens[chatId] = derivedTokens
        if (chatIdFilter && !chatIdFilter.has(chatId)) continue
        const chatSeries = buildRoundSeries(
          parsedAntigravityRounds,
          card.hasBoundary,
          card.clearedAtMs
        )
        if (chatSeries) snapshot.chatRounds[chatId] = chatSeries
        continue
      }
      // Sem handle nativo pós-boundary ou Home virgem (chain vazia/ausente): sessão limpa.
      if (activeNativeIds.length === 0) {
        markCleanChat(chatId, boundaryOptions)
        continue
      }
      const fromMs = card.hasBoundary ? (card.clearedAtMs ?? 0) : 0
      const reusesPreBoundaryNative =
        card.hasBoundary &&
        activeNativeIds.some((nativeId) => card.preBoundaryNativeIds.has(nativeId))
      let parsedRounds: ParsedTokenRound[] | undefined
      if (reusesPreBoundaryNative) {
        // Mesma sessão nativa sobreviveu ao clear: totais acumulados misturariam o pré-clear.
        parsedRounds = parseRoundsInRange(activeNativeIds, fromMs, now + 1)
        const derived = tokensFromRounds(parsedRounds)
        if (!derived) {
          if (card.hasBoundary && parsedRounds.length === 0) markCleanChat(chatId, boundaryOptions)
          continue
        }
        snapshot.chatTokens[chatId] = derived
      } else {
        const totals = emptyTokens()
        let any = false
        for (const nativeId of activeNativeIds) {
          const tokens = sessionTotalsFor(nativeId)
          if (!tokens) continue
          any = true
          addTokenTotals(totals, tokens)
        }
        const finalized = any ? finalizeTokens(totals) : undefined
        if (!finalized) {
          if (card.hasBoundary) markCleanChat(chatId, boundaryOptions)
          continue
        }
        snapshot.chatTokens[chatId] = finalized
      }
      if (chatIdFilter && !chatIdFilter.has(chatId)) continue
      const chatSeries = buildRoundSeries(
        parsedRounds ?? parseRoundsInRange(activeNativeIds, fromMs, now + 1),
        card.hasBoundary,
        card.clearedAtMs
      )
      if (chatSeries) snapshot.chatRounds[chatId] = chatSeries
    }

    // 2) Índice de janelas de despacho: inícios por sessão nativa para limitar trechos abertos.
    const parsedContexts = contexts.map((row) => {
      const dispatchId = nonEmptyString(row.id)
      const originRef = nonEmptyString(row.origin_ref)
      const itemUid = originRef?.startsWith('bot-item:')
        ? originRef.slice('bot-item:'.length).trim() || undefined
        : undefined
      return {
        dispatchId,
        itemUid,
        taskId: nonEmptyString(row.task_id),
        assigneeSessionId: nonEmptyString(row.assignee_orca_session_id),
        creatorSessionId: creatorSessionOf(row.creator_orca_session_id),
        forMessageId: nonEmptyString(row.for_message_id),
        dispatchedAtMs: parseUtcTimestampMs(row.dispatched_at),
        completedAtMs: parseUtcTimestampMs(row.completed_at),
        dispatchStatus: nonEmptyString(row.status),
        originRef
      }
    })
    const startsByNative = new Map<string, number[]>()
    for (const ctx of parsedContexts) {
      if (!ctx.dispatchId || ctx.dispatchedAtMs === undefined) continue
      const natives = lookupNatives(nativeMap, ctx.assigneeSessionId)
      for (const nativeId of natives) {
        const starts = startsByNative.get(nativeId) ?? []
        starts.push(ctx.dispatchedAtMs)
        startsByNative.set(nativeId, starts)
      }
    }
    for (const starts of startsByNative.values()) starts.sort((a, b) => a - b)

    // 3) Tempo e tokens de cada worker, recortados pela janela do despacho.
    interface ItemContextEntry {
      dispatchId: string
      creatorSessionId?: string
      dispatchedAtMs?: number
      completedAtMs?: number
    }
    const contextsByItemUid = new Map<string, ItemContextEntry[]>()
    const contextsById = new Map<string, ItemContextEntry>()
    for (const ctx of parsedContexts) {
      if (!ctx.dispatchId) continue
      const item = ctx.itemUid ? itemsByUid.get(ctx.itemUid) : undefined
      const itemClosed = Boolean(item?.closedAtMs !== undefined)
      const workerState = workerStates.get(ctx.dispatchId)
      const timingStatus = resolveDispatchTiming({
        dispatchedAtMs: ctx.dispatchedAtMs,
        completedAtMs: ctx.completedAtMs,
        workerState,
        dispatchStatus: ctx.dispatchStatus,
        itemClosed
      })
      const assigneeNatives = lookupNatives(nativeMap, ctx.assigneeSessionId)
      let windowTokens: TokenUsageSummary | undefined
      let windowRounds: TokenRoundSeries | undefined
      if (ctx.dispatchedAtMs !== undefined && assigneeNatives.length > 0) {
        const nextStart = nextDispatchStartMs(
          startsByNative,
          assigneeNatives,
          ctx.dispatchedAtMs
        )
        // Recorte contratado: `[dispatched_at, início do próximo despacho da mesma nativa)`
        // ou até agora; nunca o total da sessão e sem corte estrito em `completed_at`.
        const endExclusiveMs = nextStart !== undefined ? nextStart : now + 1
        if (endExclusiveMs > ctx.dispatchedAtMs) {
          const parsedRounds = parseRoundsInRange(
            assigneeNatives,
            ctx.dispatchedAtMs,
            endExclusiveMs
          )
          windowTokens = tokensFromRounds(parsedRounds)
          windowRounds = buildRoundSeries(parsedRounds)
        }
      }
      const tokensPartial = Boolean(windowTokens) && timingStatus !== 'completed'
      const facts = dockFacts.get(ctx.dispatchId)
      const dockModel = parseModelWithEffort(facts?.model)
      const presence = presences.get(ctx.dispatchId)
      const taskTitle = ctx.taskId ? taskTitles.get(ctx.taskId) : undefined
      const record: LocalDispatchUsageRecord = {
        dispatchId: ctx.dispatchId,
        ...(ctx.taskId ? { taskId: ctx.taskId } : {}),
        ...(ctx.itemUid ? { itemUid: ctx.itemUid } : {}),
        ...(item ? { itemNumber: item.number } : {}),
        ...(ctx.creatorSessionId ? { creatorSessionId: ctx.creatorSessionId } : {}),
        ...(ctx.dispatchedAtMs !== undefined ? { dispatchedAtMs: ctx.dispatchedAtMs } : {}),
        ...(ctx.completedAtMs !== undefined ? { completedAtMs: ctx.completedAtMs } : {}),
        timingStatus,
        ...(workerState ? { workerState } : {}),
        ...(ctx.dispatchStatus ? { dispatchStatus: ctx.dispatchStatus } : {}),
        ...(facts?.state ? { dockState: facts.state } : {}),
        ...(presence ? { presence } : {}),
        ...(dockModel.model ? { model: dockModel.model } : {}),
        ...(dockModel.effort ? { effort: dockModel.effort } : {}),
        ...(taskTitle ? { taskTitle } : {}),
        ...(windowTokens ? { tokens: windowTokens } : {}),
        ...(windowRounds ? { rounds: windowRounds } : {}),
        ...(tokensPartial ? { tokensPartial: true } : {})
      }
      snapshot.dispatches[ctx.dispatchId] = record
      const entry: ItemContextEntry = {
        dispatchId: ctx.dispatchId,
        ...(ctx.creatorSessionId ? { creatorSessionId: ctx.creatorSessionId } : {}),
        ...(ctx.dispatchedAtMs !== undefined ? { dispatchedAtMs: ctx.dispatchedAtMs } : {}),
        ...(ctx.completedAtMs !== undefined ? { completedAtMs: ctx.completedAtMs } : {})
      }
      contextsById.set(ctx.dispatchId, entry)
      if (ctx.itemUid) {
        const list = contextsByItemUid.get(ctx.itemUid) ?? []
        list.push(entry)
        contextsByItemUid.set(ctx.itemUid, list)
      }
    }

    const assigneeNativesByDispatch = new Map<string, string[]>()
    for (const ctx of parsedContexts) {
      if (!ctx.dispatchId) continue
      const natives = lookupNatives(nativeMap, ctx.assigneeSessionId)
      if (natives.length > 0) assigneeNativesByDispatch.set(ctx.dispatchId, natives)
    }
    const delegationResolver = createItemDelegationResolver({
      contexts: parsedContexts
        .filter((ctx) => Boolean(ctx.dispatchId))
        .map((ctx) => {
          const taskText = ctx.taskId ? taskTexts.get(ctx.taskId) : undefined
          return {
            id: ctx.dispatchId as string,
            ...(ctx.taskId ? { taskId: ctx.taskId } : {}),
            ...(ctx.creatorSessionId ? { creatorSessionId: ctx.creatorSessionId } : {}),
            ...(ctx.assigneeSessionId ? { assigneeSessionId: ctx.assigneeSessionId } : {}),
            ...(ctx.dispatchStatus ? { status: ctx.dispatchStatus } : {}),
            ...(ctx.forMessageId ? { forMessageId: ctx.forMessageId } : {}),
            ...(ctx.originRef ? { originRef: ctx.originRef } : {}),
            ...(taskText ? { taskText } : {}),
            ...(ctx.dispatchedAtMs !== undefined ? { dispatchedAtMs: ctx.dispatchedAtMs } : {}),
            ...(ctx.completedAtMs !== undefined ? { completedAtMs: ctx.completedAtMs } : {})
          }
        }),
      delegations: dockDelegations,
      messages: delegationMessages
    })
    // Sessões que já são alvo de alguma delegação nunca contam como raiz do item:
    // o criador de um dispatch delegado (ex.: Orca-Dev) não pode virar "principal".
    const delegationTargetIds = new Set<string>()
    for (const edge of dockDelegations) {
      const target = normalizeDelegationSessionId(edge.target)
      if (target) delegationTargetIds.add(target)
    }
    for (const message of delegationMessages) {
      const target = normalizeDelegationSessionId(message.toHandle)
      if (target) delegationTargetIds.add(target)
    }

    // 4) Tempo/tokens do item: workers (diretos + delegados por msg) + bot principal + handoffs.
    for (const item of items) {
      let timeStatus: LocalItemUsageRecord['timeStatus'] = 'unknown'
      if (item.createdAtMs !== undefined && item.closedAtMs !== undefined) timeStatus = 'closed'
      else if (
        item.createdAtMs !== undefined &&
        item.status !== 'done' &&
        item.status !== 'canceled'
      ) {
        timeStatus = 'running'
      }
      // Vínculo direto: origin_ref ∪ item_links(kind='dispatch'). Depois: refs explícitos
      // (ctx_/dispatch:) e cadeia determinística msg_<id> -> handoff -> dispatch_contexts.
      const directContexts = new Map<string, ItemContextEntry>()
      for (const entry of contextsByItemUid.get(item.uid) ?? []) {
        directContexts.set(entry.dispatchId, entry)
      }
      for (const dispatchId of dispatchLinksByItemUid.get(item.uid) ?? []) {
        if (directContexts.has(dispatchId)) continue
        const entry = contextsById.get(dispatchId)
        if (entry) directContexts.set(dispatchId, entry)
      }
      const directCreators: string[] = []
      const seenDirectCreators = new Set<string>()
      for (const entry of directContexts.values()) {
        const creator = entry.creatorSessionId?.trim()
        if (!creator) continue
        const key = creator.toLowerCase()
        if (seenDirectCreators.has(key)) continue
        seenDirectCreators.add(key)
        directCreators.push(creator)
      }
      const ownerRootSessions: string[] = []
      const seenOwnerRoots = new Set<string>()
      const addOwnerRoot = (sessionId: string | undefined): void => {
        const clean = sessionId?.trim()
        if (!clean) return
        const key = clean.toLowerCase()
        if (seenOwnerRoots.has(key)) return
        seenOwnerRoots.add(key)
        ownerRootSessions.push(clean)
      }
      addOwnerRoot(item.chatId)
      for (const creator of directCreators) {
        const normalized = normalizeDelegationSessionId(creator)
        if (normalized && delegationTargetIds.has(normalized)) continue
        addOwnerRoot(creator)
      }
      const resolved = delegationResolver({
        linkRefs: allLinksByItemUid.get(item.uid) ?? [],
        eventTexts: itemEventTextsByUid.get(item.uid) ?? [],
        rootSessions: ownerRootSessions,
        itemNumber: item.number,
        itemUid: item.uid,
        linkedDispatchIds: dispatchLinksByItemUid.get(item.uid) ?? [],
        ...(item.createdAtMs !== undefined ? { windowStartMs: item.createdAtMs } : {}),
        windowEndMs: item.closedAtMs ?? now
      })
      const delegatedSessionIds = new Set(
        resolved.delegatedSessions.map((session) => session.sessionId.toLowerCase())
      )
      const rootSessionIds = new Set(
        [...(item.chatId ? [item.chatId] : []), ...directCreators].map((session) =>
          session.toLowerCase()
        )
      )
      const delegatedDispatchIdSet = new Set(resolved.delegatedDispatchIds)
      const mergedContexts = new Map<string, ItemContextEntry>(directContexts)
      for (const dispatchId of resolved.explicitDispatchIds) {
        if (mergedContexts.has(dispatchId) || delegatedDispatchIdSet.has(dispatchId)) continue
        const entry = contextsById.get(dispatchId)
        if (!entry) continue
        // Menção solta a `ctx_<id>` em comentário de outro item não puxa worker alheio:
        // só entra se o criador for a sessão-raiz do item ou uma sessão delegada por msg.
        const creator = entry.creatorSessionId?.trim().toLowerCase()
        if (creator && !rootSessionIds.has(creator) && !delegatedSessionIds.has(creator)) continue
        mergedContexts.set(dispatchId, entry)
      }
      for (const dispatchId of resolved.delegatedDispatchIds) {
        if (mergedContexts.has(dispatchId)) continue
        const entry = contextsById.get(dispatchId)
        if (entry) mergedContexts.set(dispatchId, entry)
      }
      const itemContexts = [...mergedContexts.values()].sort(
        (a, b) =>
          (a.dispatchedAtMs ?? Number.POSITIVE_INFINITY) -
            (b.dispatchedAtMs ?? Number.POSITIVE_INFINITY) ||
          a.dispatchId.localeCompare(b.dispatchId)
      )
      const dispatchIds = itemContexts.map((entry) => entry.dispatchId)
      const dispatchNativeIds = new Set<string>()
      for (const dispatchId of dispatchIds) {
        for (const nativeId of assigneeNativesByDispatch.get(dispatchId) ?? []) {
          dispatchNativeIds.add(nativeId)
        }
      }
      const totalTokens = emptyTokens()
      let hasAnyTokens = false
      let dispatchTelemetryIncomplete = false
      for (const dispatchId of dispatchIds) {
        const dispatch = snapshot.dispatches[dispatchId]
        if (!dispatch) continue
        if (dispatch.tokens) {
          addTokenTotals(totalTokens, dispatch.tokens)
          hasAnyTokens = true
        }
        if (dispatch.timingStatus === 'no-end' && dispatch.dispatchedAtMs !== undefined) {
          dispatchTelemetryIncomplete = true
        }
        const natives = assigneeNativesByDispatch.get(dispatchId) ?? []
        if (!dispatch.tokens && natives.length === 0) dispatchTelemetryIncomplete = true
      }

      const principalChatIds: string[] = []
      const seenPrincipal = new Set<string>()
      const addPrincipal = (chatId: string | undefined): void => {
        const clean = chatId?.trim()
        if (!clean) return
        const key = clean.toLowerCase()
        if (seenPrincipal.has(key)) return
        seenPrincipal.add(key)
        principalChatIds.push(clean)
      }
      const isDelegatedCreator = (creator: string): boolean => {
        if (delegatedSessionIds.has(creator.toLowerCase())) return true
        const normalized = normalizeDelegationSessionId(creator)
        return Boolean(normalized && delegationTargetIds.has(normalized))
      }
      // Preserva a semântica existente: criadores dos despachos diretos são o bot principal,
      // exceto sessões reconhecidas como delegadas (nunca atribuir chat de outro bot ao dono).
      for (const entry of directContexts.values()) {
        const creator = entry.creatorSessionId?.trim()
        if (!creator) continue
        if (isDelegatedCreator(creator)) continue
        addPrincipal(creator)
      }
      if (principalChatIds.length === 0) {
        for (const entry of itemContexts) {
          const creator = entry.creatorSessionId?.trim()
          if (!creator) continue
          if (isDelegatedCreator(creator)) continue
          addPrincipal(creator)
        }
      }
      // Item delegado só por handoff (sem despacho direto): o bot dono entra pelo chat do item.
      if (
        principalChatIds.length === 0 &&
        (dispatchIds.length > 0 || resolved.delegatedSessions.length > 0)
      ) {
        addPrincipal(item.chatId)
      }
      const claimedSessionNatives = new Set<string>()
      const principalTelemetryMissing = principalChatIds.some((chatId) => {
        const natives = lookupNatives(nativeMap, chatId)
        return natives.length === 0 && !sessionModels[chatId.toLowerCase()]
      })
      let principal: ItemPrincipalUsage | undefined
      if (principalChatIds.length > 0) {
        principal = { chatId: principalChatIds[0] }
        if (item.createdAtMs !== undefined) {
          const windowEnd = item.closedAtMs ?? now
          if (windowEnd >= item.createdAtMs) {
            const principalNatives: string[] = []
            for (const chatId of principalChatIds) {
              for (const nativeId of lookupNatives(nativeMap, chatId)) {
                if (claimedSessionNatives.has(nativeId) || dispatchNativeIds.has(nativeId)) {
                  continue
                }
                claimedSessionNatives.add(nativeId)
                principalNatives.push(nativeId)
              }
            }
            const tokens = windowTokensForNatives(principalNatives, item.createdAtMs, windowEnd)
            if (tokens) {
              principal.tokens = tokens
              addTokenTotals(totalTokens, tokens)
              hasAnyTokens = true
            }
            // Rodadas reais do chat principal na mesma janela do item (OpenCode e Antigravity),
            // sem herdar séries de outros chats; 0 rodadas/sem telemetria degrada sem série.
            const principalRounds = buildRoundSeries(
              parseRoundsInRange(principalNatives, item.createdAtMs, windowEnd + 1)
            )
            if (principalRounds) principal.rounds = principalRounds
          }
        }
      }

      const delegatedSessions: DelegatedSessionUsage[] = []
      const delegatedWindowEnd = item.closedAtMs ?? now
      let delegatedTelemetryMissing = false
      for (const resolvedSession of resolved.delegatedSessions) {
        const sessionId = resolvedSession.sessionId
        const key = sessionId.toLowerCase()
        if (seenPrincipal.has(key)) continue
        const natives: string[] = []
        for (const nativeId of lookupNatives(nativeMap, sessionId)) {
          if (claimedSessionNatives.has(nativeId) || dispatchNativeIds.has(nativeId)) continue
          claimedSessionNatives.add(nativeId)
          natives.push(nativeId)
        }
        const sessionModel = sessionModels[key]
        const telemetryKnown = natives.length > 0 || Boolean(sessionModel)
        if (timeStatus === 'running' && !telemetryKnown) delegatedTelemetryMissing = true
        const fromMs = resolvedSession.createdAtMs ?? item.createdAtMs
        let sessionTokens: TokenUsageSummary | undefined
        let sessionRounds: TokenRoundSeries | undefined
        if (fromMs !== undefined && delegatedWindowEnd >= fromMs && natives.length > 0) {
          sessionTokens = windowTokensForNatives(natives, fromMs, delegatedWindowEnd)
          if (sessionTokens) {
            // Rodadas reais do chat de handoff na mesma janela (OpenCode e Antigravity),
            // independentes do filtro de chats dos cards; 0 rodadas degrada sem série.
            sessionRounds = buildRoundSeries(
              parseRoundsInRange(natives, fromMs, delegatedWindowEnd + 1)
            )
            addTokenTotals(totalTokens, sessionTokens)
            hasAnyTokens = true
          }
        }
        const parsedSessionModel = parseModelWithEffort(sessionModel?.model)
        const modelLabel = modelLabelForModelSource(sessionModel?.model)
        const effort = parsedSessionModel.effort ?? sessionModel?.effort
        const handoffWorkspaceId = resolvedSession.workerDispatchIds
          .map((dispatchId) => dispatchWorkspacesByLower.get(dispatchId.trim().toLowerCase()))
          .find((workspaceId): workspaceId is string => Boolean(workspaceId))
        delegatedSessions.push({
          sessionId,
          messageId: resolvedSession.messageId,
          chatId: sessionId,
          handoffMessageId: resolvedSession.messageId,
          ...(resolvedSession.sourceSessionId
            ? {
                sourceSessionId: resolvedSession.sourceSessionId,
                parentSessionId: resolvedSession.sourceSessionId
              }
            : {}),
          ...(handoffWorkspaceId ? { workspaceId: handoffWorkspaceId } : {}),
          ...(resolvedSession.subject ? { subject: resolvedSession.subject } : {}),
          depth: resolvedSession.depth,
          ...(resolvedSession.createdAtMs !== undefined
            ? { createdAtMs: resolvedSession.createdAtMs }
            : {}),
          ...(parsedSessionModel.model ? { model: parsedSessionModel.model } : {}),
          ...(effort ? { effort } : {}),
          ...(modelLabel ? { modelLabel } : {}),
          ...(sessionTokens ? { tokens: sessionTokens } : {}),
          ...(sessionRounds ? { rounds: sessionRounds } : {}),
          ...(timeStatus === 'running' && !telemetryKnown ? { tokensPartial: true } : {}),
          ...(resolvedSession.workerDispatchIds.length > 0
            ? { workerDispatchIds: resolvedSession.workerDispatchIds }
            : {})
        })
      }

      const executionCandidates: number[] = []
      for (const resolvedSession of resolved.delegatedSessions) {
        if (
          typeof resolvedSession.createdAtMs === 'number' &&
          Number.isFinite(resolvedSession.createdAtMs)
        ) {
          executionCandidates.push(resolvedSession.createdAtMs)
        }
      }
      for (const entry of itemContexts) {
        if (typeof entry.dispatchedAtMs === 'number' && Number.isFinite(entry.dispatchedAtMs)) {
          executionCandidates.push(entry.dispatchedAtMs)
        }
      }
      const earliestExecutionMs =
        executionCandidates.length > 0 ? Math.min(...executionCandidates) : undefined
      const fallbackExecutionStartedAtMs =
        earliestExecutionMs === undefined
          ? undefined
          : item.createdAtMs !== undefined
            ? Math.max(item.createdAtMs, earliestExecutionMs)
            : earliestExecutionMs
      const statusTransitions = extractItemStatusTransitions(
        itemStatusEventsByUid.get(item.uid)
      )
      const timeline =
        statusTransitions.length > 0 && item.createdAtMs !== undefined
          ? computeItemExecutionTimeline({
              windowStartMs: item.createdAtMs,
              windowEndMs: item.closedAtMs ?? now,
              initialStatus: item.status || undefined,
              transitions: statusTransitions
            })
          : undefined
      const usedTimeline = timeline?.usedTransitions === true ? timeline : undefined
      const executionStartedAtMs =
        usedTimeline?.executionStartedAtMs !== undefined
          ? item.createdAtMs !== undefined
            ? Math.max(item.createdAtMs, usedTimeline.executionStartedAtMs)
            : usedTimeline.executionStartedAtMs
          : fallbackExecutionStartedAtMs
      const tokensPartial =
        dispatchTelemetryIncomplete ||
        (timeStatus === 'running' && (principalTelemetryMissing || delegatedTelemetryMissing))
      const finalizedTotal = hasAnyTokens ? finalizeTokens(totalTokens) : undefined
      const record: LocalItemUsageRecord = {
        uid: item.uid,
        number: item.number,
        ownerBotId: item.ownerBotId,
        ...(item.chatId ? { chatId: item.chatId } : {}),
        ...(item.createdAtMs !== undefined ? { createdAtMs: item.createdAtMs } : {}),
        ...(item.closedAtMs !== undefined ? { closedAtMs: item.closedAtMs } : {}),
        ...(executionStartedAtMs !== undefined ? { executionStartedAtMs } : {}),
        ...(usedTimeline?.executionDurationMs !== undefined
          ? { executionDurationMs: usedTimeline.executionDurationMs }
          : {}),
        ...(usedTimeline?.queueDurationMs !== undefined
          ? { queueDurationMs: usedTimeline.queueDurationMs }
          : {}),
        timeStatus,
        ...(principal ? { principal } : {}),
        ...(finalizedTotal ? { tokens: finalizedTotal } : {}),
        ...(tokensPartial && finalizedTotal ? { tokensPartial: true } : {}),
        ...(dispatchIds.length > 0 ? { dispatchIds } : {}),
        ...(delegatedSessions.length > 0 ? { delegatedSessions } : {})
      }
      snapshot.itemsByUid[item.uid] = record
      snapshot.itemsByKey[`${item.ownerBotId.toLowerCase()}#${item.number}`] = record
    }
  } catch {
    // schema divergente/erro parcial: mantém o que já foi agregado e segue para o feed/tools
  } finally {
    closeQuietly(botItemsDb)
    closeQuietly(orchestrationDb)
    closeQuietly(domainDb)
    closeQuietly(opencodeDb)
  }
  try {
    if (options.includeActivityFeed !== false) {
      const feed: ActivityFeedEvent[] = await readActivityFeed({
        ...options,
        paths
      })
      if (feed.length > 0) snapshot.activityFeed = feed
    }
    const activeWorkers = options.activeWorkers ?? []
    if (activeWorkers.length > 0) {
      const toolLogs: Record<string, WorkerToolLogState> = await readWorkerToolLogs({
        ...options,
        paths,
        now,
        workers: activeWorkers
      })
      snapshot.workerToolLogs = toolLogs
    }
  } catch {
    // leitura complementar (feed/mini-log) nunca derruba o snapshot local
  }
  return snapshot
}
