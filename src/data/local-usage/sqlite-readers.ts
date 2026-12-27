import { existsSync } from 'node:fs'
import type { LocalUsageSnapshot, SessionModelInfo } from '../../types'
import type {
  ActivityFeedKnownBot,
  ActivityFeedSessionBotRef,
  ActivityFeedWorkerMeta
} from '../activity-feed'
import type { DelegationEdgeRef, DelegationMessageRef } from '../item-delegations'
import type { ItemInsightEventInput } from '../item-insights-parser'
import { normalizeOrcaSessionId } from '../orca-session'
import {
  MIN_VALID_TIMESTAMP_MS as MIN_VALID_MS,
  parseUtcTimestampMs,
  type LocalRuntimeReadOptions
} from '../local-runtime'
import type { WorkerToolLogInput } from '../worker-tool-log'

/** Teto de rodadas enviadas por escopo no snapshot (o resumo cobre todas as rodadas). */
export const MAX_ROUNDS_PAYLOAD = 32

export interface SqliteStatement {
  all(...params: unknown[]): unknown[]
  get(...params: unknown[]): unknown
}

export interface SqliteDatabase {
  prepare(sql: string): SqliteStatement
  close(): void
}

export interface SqliteModule {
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
  /** Chats `Home` compartilhados do bot (excluídos da soma dos itens para evitar contaminação). */
  homeChatIds?: readonly string[]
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

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

export function creatorSessionOf(value: unknown): string | undefined {
  const raw = nonEmptyString(value)
  if (!raw) return undefined
  return normalizeOrcaSessionId(raw) ?? raw
}

export function finiteNumber(value: unknown): number | undefined {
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

export async function loadSqliteModule(): Promise<SqliteModule | null> {
  try {
    // Especificador dinâmico evita exigir typings de `node:sqlite` em builds antigos.
    const specifier = ['node', 'sqlite'].join(':')
    const mod = (await import(specifier)) as Partial<SqliteModule> | null
    return mod && typeof mod.DatabaseSync === 'function' ? (mod as SqliteModule) : null
  } catch {
    return null
  }
}

export function openReadOnly(sqlite: SqliteModule | null, file: string | undefined): SqliteDatabase | null {
  if (!sqlite || !file) return null
  try {
    if (!existsSync(file)) return null
    return new sqlite.DatabaseSync(file, { readOnly: true, timeout: 1000 })
  } catch {
    return null
  }
}

export function closeQuietly(db: SqliteDatabase | null): void {
  if (!db) return
  try {
    db.close()
  } catch {
    // banco já fechado/indisponível: nada a fazer
  }
}

export function queryRows<T>(db: SqliteDatabase | null, sql: string, params: unknown[] = []): T[] {
  if (!db) return []
  try {
    return db.prepare(sql).all(...params) as T[]
  } catch {
    return []
  }
}

export function tableColumns(db: SqliteDatabase | null, table: string): Set<string> {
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

export interface DomainDbRow {
  session_id?: unknown
  record_json?: unknown
}

export interface SessionTotalsDbRow {
  tokens_input?: unknown
  tokens_output?: unknown
  tokens_reasoning?: unknown
  tokens_cache_read?: unknown
  tokens_cache_write?: unknown
  cost?: unknown
}

export interface ParsedItemRow {
  uid: string
  number: number
  ownerBotId: string
  chatId?: string
  status: string
  createdAtMs?: number
  closedAtMs?: number
}

export function readItems(db: SqliteDatabase | null): ParsedItemRow[] {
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

export function readContexts(db: SqliteDatabase | null): ContextDbRow[] {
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
export function readDispatchItemLinks(db: SqliteDatabase | null): Map<string, string[]> {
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
export function readAllItemLinkRefs(db: SqliteDatabase | null): Map<string, string[]> {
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
export function readItemEventTexts(db: SqliteDatabase | null): Map<string, string[]> {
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
export function readItemStatusEvents(db: SqliteDatabase | null): Map<string, ItemInsightEventInput[]> {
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

export function readWorkerDockDelegations(db: SqliteDatabase | null): DelegationEdgeRef[] {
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

export function readDelegationMessages(db: SqliteDatabase | null): DelegationMessageRef[] {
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

export interface WorkerDockFactInfo {
  state?: string
  model?: string
}

export function readWorkerDockFacts(db: SqliteDatabase | null): Map<string, WorkerDockFactInfo> {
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

export function readWorkerPresences(db: SqliteDatabase | null): Map<string, string> {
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

export function readTaskTitles(db: SqliteDatabase | null): Map<string, string> {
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

export function readTaskTexts(db: SqliteDatabase | null): Map<string, string> {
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

export function readDispatchWorkspaces(db: SqliteDatabase | null): Map<string, string> {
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

export function readWorkerStates(db: SqliteDatabase | null): Map<string, string> {
  const rows = queryRows<WorkerDispatchDbRow>(db, 'SELECT dispatch_id, state FROM worker_dispatches')
  const states = new Map<string, string>()
  for (const row of rows) {
    const dispatchId = nonEmptyString(row.dispatch_id)
    const state = nonEmptyString(row.state)
    if (dispatchId && state) states.set(dispatchId, state)
  }
  return states
}

export interface HandleChainEntry {
  nativeId: string
  fence?: number
  agent?: string
}

interface ContextBoundary {
  afterFence: number
  clearedAtMs?: number
}

export function isAntigravityProvider(value: string | undefined): boolean {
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

export function extractHandleEntries(record: Record<string, unknown>): HandleChainEntry[] {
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

export function uniqueNativeIds(entries: readonly HandleChainEntry[]): string[] {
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

export interface CardSessionChain {
  activeNativeIds: string[]
  preBoundaryNativeIds: ReadonlySet<string>
  clearedAtMs?: number
  hasBoundary: boolean
  provider?: string
}

export interface DomainRecordsRead {
  nativeMap: Map<string, string[]>
  cardChainMap: Map<string, CardSessionChain>
  sessionModels: Record<string, SessionModelInfo>
  antigravityNativeIds: ReadonlySet<string>
  antigravitySessionIdsByNative: Map<string, string[]>
  /** Sessões marcadas como `Home` no `record_json` (lowercase). */
  homeSessionIds: ReadonlySet<string>
}

function isHomeDomainRecord(record: Record<string, unknown>): boolean {
  if (record.isHome === true || record.home === true) return true
  const sessionKind = nonEmptyString(record.sessionKind)?.toLowerCase()
  const kind = nonEmptyString(record.kind)?.toLowerCase()
  if (sessionKind === 'home' || kind === 'home') return true
  const title = nonEmptyString(record.title)?.toLowerCase()
  return title === 'home' || title === 'home chat'
}

export function readDomainRecords(db: SqliteDatabase | null): DomainRecordsRead {
  const nativeMap = new Map<string, string[]>()
  const cardChainMap = new Map<string, CardSessionChain>()
  const sessionModels: Record<string, SessionModelInfo> = {}
  const antigravityNativeIds = new Set<string>()
  const antigravitySessionIdsByNative = new Map<string, string[]>()
  const homeSessionIds = new Set<string>()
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
    if (isHomeDomainRecord(parsed)) homeSessionIds.add(sessionId)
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
    antigravitySessionIdsByNative,
    homeSessionIds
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

export function readOpencodeSessionModel(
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
