// Feed Temporal read-only: projeta mensagens, workers e itens dos bancos locais
// (`orchestration.db`, `bot-items.sqlite`, `agent-session-domain.db`) para os últimos
// 25 eventos com timestamp real em BRT. Nunca usa "agora" como fallback de timestamp,
// nunca infere bot por pasta/horário e degrada para lista vazia se o DB faltar.
import { existsSync } from 'node:fs'
import type { ActivityFeedEvent } from '../types'
import { MIN_VALID_TIMESTAMP_MS, resolveLocalUsagePaths } from './local-runtime'
import {
  MAX_ACTIVITY_FEED_EVENTS,
  applyActivityDetailBudget,
  nonEmptyString,
  type ActivityFeedContextRow,
  type ActivityFeedItemEventRow,
  type ActivityFeedItemLinkRow,
  type ActivityFeedItemRow,
  type ActivityFeedMessageRow,
  type ActivityFeedRawData,
  type ActivityFeedReadOptions,
  type ActivityFeedTaskRow,
  type ActivityFeedWorkerStateRow
} from './activity-feed/outcomes'
import { buildHandleResolver, buildItemLinks, parseItemRows } from './activity-feed/resolver'
import { eventsFromContexts, eventsFromItems, eventsFromMessages } from './activity-feed/events'

export {
  MAX_ACTIVITY_FEED_EVENTS,
  MAX_ACTIVITY_FEED_SUMMARY,
  MAX_ACTIVITY_FEED_DETAIL,
  MAX_ACTIVITY_FEED_DETAIL_TOTAL_BYTES,
  truncateFeedText,
  formatActivityDetail,
  shortHandleId,
  unknownHandleLabel
} from './activity-feed/outcomes'
export type {
  ActivityFeedKnownBot,
  ActivityFeedSessionBotRef,
  ActivityFeedWorkerMeta,
  ActivityFeedMessageRow,
  ActivityFeedContextRow,
  ActivityFeedWorkerStateRow,
  ActivityFeedTaskRow,
  ActivityFeedItemRow,
  ActivityFeedItemEventRow,
  ActivityFeedItemLinkRow,
  ActivityFeedDomainRecordRow,
  ActivityFeedRawData,
  ActivityFeedReadOptions
} from './activity-feed/outcomes'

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

interface FeedDraft {
  event: ActivityFeedEvent
}

/** Projeta o feed puro a partir das linhas cruas; determinístico e limitado a 25 eventos. */
export function buildActivityFeed(data: ActivityFeedRawData): ActivityFeedEvent[] {
  const items = parseItemRows(data.items ?? [])
  const contexts = data.contexts ?? []
  const itemEvents = data.itemEvents ?? []
  const itemLinks = data.itemLinks ?? []
  const { dispatchToItem, messageToItem } = buildItemLinks(items, contexts, itemLinks, itemEvents)
  const resolver = buildHandleResolver(data, items, dispatchToItem)

  const drafts: FeedDraft[] = [
    ...eventsFromMessages(data.messages ?? [], items, resolver, messageToItem),
    ...eventsFromContexts(
      contexts,
      data.workerStates ?? [],
      data.tasks ?? [],
      items,
      resolver,
      dispatchToItem
    ),
    ...eventsFromItems(data.items ?? [], itemEvents, items, resolver)
  ].map((event) => ({ event }))

  const byId = new Map<string, ActivityFeedEvent>()
  for (const draft of drafts) {
    const event = draft.event
    if (!Number.isFinite(event.timestampMs) || event.timestampMs < MIN_VALID_TIMESTAMP_MS) continue
    if (!byId.has(event.id)) byId.set(event.id, event)
  }
  const sorted = [...byId.values()]
    .sort((a, b) => b.timestampMs - a.timestampMs || a.id.localeCompare(b.id))
    .slice(0, MAX_ACTIVITY_FEED_EVENTS)
  return applyActivityDetailBudget(sorted)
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

function queryRows<T>(db: SqliteDatabase | null, sql: string): T[] {
  if (!db) return []
  try {
    return db.prepare(sql).all() as T[]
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

function selectRows<T>(
  db: SqliteDatabase | null,
  table: string,
  columns: readonly string[],
  options: { orderBy?: string; limit?: number } = {}
): T[] {
  const available = tableColumns(db, table)
  if (available.size === 0) return []
  const selected = columns
    .map((column) => (available.has(column.toLowerCase()) ? column : `NULL AS ${column}`))
    .join(', ')
  let sql = `SELECT ${selected} FROM ${table}`
  const orderColumn = options.orderBy?.toLowerCase()
  if (orderColumn && available.has(orderColumn)) sql += ` ORDER BY ${options.orderBy} DESC`
  if (options.limit && Number.isFinite(options.limit) && options.limit > 0) {
    sql += ` LIMIT ${Math.round(options.limit)}`
  }
  return queryRows<T>(db, sql)
}

async function readRawDataFromDatabases(
  options: ActivityFeedReadOptions
): Promise<ActivityFeedRawData> {
  const sqlite = await loadSqliteModule()
  if (!sqlite) return {}
  const paths = resolveLocalUsagePaths(options)
  const orchestrationDb = openReadOnly(sqlite, paths.orchestrationDb)
  const botItemsDb = openReadOnly(sqlite, paths.botItemsDb)
  const domainDb = openReadOnly(sqlite, paths.agentSessionDomainDb)
  try {
    return {
      messages: selectRows<ActivityFeedMessageRow>(
        orchestrationDb,
        'messages',
        ['id', 'from_handle', 'to_handle', 'type', 'subject', 'body', 'run_id', 'created_at', 'payload'],
        { orderBy: 'created_at', limit: 600 }
      ),
      contexts: selectRows<ActivityFeedContextRow>(
        orchestrationDb,
        'dispatch_contexts',
        [
          'id',
          'task_id',
          'assignee_handle',
          'assignee_orca_session_id',
          'creator_orca_session_id',
          'creator_handle',
          'dispatched_at',
          'completed_at',
          'status',
          'origin_ref',
          'for_message_id',
          'progress_note',
          'brief_context',
          'last_failure',
          'termination_reason'
        ],
        { limit: 1_500 }
      ),
      workerStates: selectRows<ActivityFeedWorkerStateRow>(
        orchestrationDb,
        'worker_dispatches',
        ['dispatch_id', 'state', 'status', 'agent_terminal_handle', 'worktree_id', 'stage', 'last_error'],
        { limit: 1_500 }
      ),
      tasks: selectRows<ActivityFeedTaskRow>(
        orchestrationDb,
        'tasks',
        ['id', 'task_title', 'display_name', 'spec', 'status'],
        { limit: 1_500 }
      ),
      items: selectRows<ActivityFeedItemRow>(
        botItemsDb,
        'items',
        ['uid', 'number', 'owner_bot_id', 'chat_id', 'title', 'status', 'created_at', 'closed_at', 'updated_at'],
        { orderBy: 'updated_at', limit: 2_000 }
      ),
      itemEvents: selectRows<ActivityFeedItemEventRow>(
        botItemsDb,
        'item_events',
        ['id', 'item_uid', 'kind', 'actor', 'data', 'created_at'],
        { orderBy: 'id', limit: 5_000 }
      ),
      itemLinks: selectRows<ActivityFeedItemLinkRow>(
        botItemsDb,
        'item_links',
        ['item_uid', 'kind', 'ref'],
        { limit: 5_000 }
      ),
      domainRecords: selectRows<ActivityFeedDomainRecordRow>(
        domainDb,
        'agent_session_records',
        ['session_id', 'record_json'],
        { limit: 5_000 }
      ),
      knownBots: options.knownBots,
      sessionBots: options.sessionBots,
      workerMeta: options.workerMeta,
      workerOrdinals: options.workerOrdinals,
      resolveHandle: options.resolveHandle
    }
  } finally {
    closeQuietly(orchestrationDb)
    closeQuietly(botItemsDb)
    closeQuietly(domainDb)
  }
}

/** Lê os bancos locais em modo estritamente read-only; qualquer falha degrada para `[]`. */
export async function readActivityFeed(
  options: ActivityFeedReadOptions = {}
): Promise<ActivityFeedEvent[]> {
  try {
    const raw = await readRawDataFromDatabases(options)
    return buildActivityFeed(raw)
  } catch {
    return []
  }
}
