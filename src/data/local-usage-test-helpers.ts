import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import type { LocalUsageDbPaths, LocalUsageReadOptions } from './local-usage'

export interface MessageTokenInput {
  input?: number
  output?: number
  reasoning?: number
  cacheRead?: number
  cacheWrite?: number
  cost?: number
}

export interface ContextInput {
  id: string
  taskId?: string
  assignee?: string
  creator?: string
  dispatchedAt: string
  completedAt?: string | null
  status?: string
  originRef?: string
  forMessageId?: string
  workerState?: string
}

export interface ItemInput {
  uid: string
  number: number
  ownerBotId: string
  chatId?: string
  status: string
  createdAt: number
  closedAt?: number | null
}

export function createFixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-usage-'))
  const paths: LocalUsageDbPaths = {
    orchestrationDb: path.join(dir, 'orchestration.db'),
    botItemsDb: path.join(dir, 'bot-items.sqlite'),
    agentSessionDomainDb: path.join(dir, 'agent-session-domain.db'),
    opencodeDb: path.join(dir, 'opencode.db')
  }
  const itemsDb = new DatabaseSync(paths.botItemsDb)
  itemsDb.exec(`
    CREATE TABLE items (
      uid TEXT PRIMARY KEY,
      number INTEGER NOT NULL UNIQUE,
      owner_bot_id TEXT NOT NULL,
      chat_id TEXT,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      closed_at INTEGER
    );
    CREATE TABLE item_links (
      item_uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      added_event INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (item_uid, kind, ref)
    );
    CREATE TABLE item_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT '',
      data TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT 0
    );
  `)
  const orchDb = new DatabaseSync(paths.orchestrationDb)
  orchDb.exec(`
    CREATE TABLE dispatch_contexts (
      id TEXT PRIMARY KEY,
      task_id TEXT,
      assignee_orca_session_id TEXT,
      creator_orca_session_id TEXT,
      dispatched_at TEXT,
      completed_at TEXT,
      status TEXT,
      origin_ref TEXT,
      for_message_id TEXT
    );
    CREATE TABLE worker_dispatches (
      dispatch_id TEXT PRIMARY KEY,
      state TEXT NOT NULL
    );
    CREATE TABLE worker_dock_facts (
      dispatch_id TEXT PRIMARY KEY,
      source TEXT,
      home TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL,
      changed_at INTEGER,
      report_id TEXT,
      settlement TEXT,
      result_lost_at INTEGER,
      model TEXT,
      reason TEXT
    );
    CREATE TABLE worker_presence (
      dispatch_id TEXT PRIMARY KEY,
      presence TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE worker_dock_delegations (
      source TEXT NOT NULL,
      target TEXT NOT NULL,
      last_at INTEGER NOT NULL,
      message_id TEXT NOT NULL,
      PRIMARY KEY (source, target)
    );
    CREATE TABLE messages (
      id TEXT NOT NULL PRIMARY KEY,
      from_handle TEXT NOT NULL,
      to_handle TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'status',
      created_at TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      task_title TEXT,
      display_name TEXT
    );
  `)
  const domainDb = new DatabaseSync(paths.agentSessionDomainDb)
  domainDb.exec(`
    CREATE TABLE agent_session_records (
      session_id TEXT PRIMARY KEY,
      record_json TEXT NOT NULL
    )
  `)
  const opencodeDb = new DatabaseSync(paths.opencodeDb)
  opencodeDb.exec(`
    CREATE TABLE session (
      id TEXT PRIMARY KEY,
      tokens_input INTEGER NOT NULL DEFAULT 0,
      tokens_output INTEGER NOT NULL DEFAULT 0,
      tokens_reasoning INTEGER NOT NULL DEFAULT 0,
      tokens_cache_read INTEGER NOT NULL DEFAULT 0,
      tokens_cache_write INTEGER NOT NULL DEFAULT 0,
      cost REAL NOT NULL DEFAULT 0
    );
    CREATE TABLE message (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      time_created INTEGER NOT NULL,
      time_updated INTEGER NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX message_session_time_created_id_idx ON message (session_id, time_created, id);
  `)
  let messageSeq = 0
  const antigravitySessionsDir = path.join(dir, 'agy-sessions')
  return {
    dir,
    antigravitySessionsDir,
    paths,
    options: (now: number): LocalUsageReadOptions => ({
      now,
      paths,
      antigravitySessionsDir
    }),
    insertAntigravityTranscript(
      hash: string,
      nativeId: string,
      rows: ReadonlyArray<string | Record<string, unknown>>
    ) {
      const file = path.join(
        antigravitySessionsDir,
        hash,
        'brain',
        nativeId,
        '.system_generated',
        'logs',
        'transcript.jsonl'
      )
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(
        file,
        `${rows.map((row) => (typeof row === 'string' ? row : JSON.stringify(row))).join('\n')}\n`,
        'utf8'
      )
    },
    insertItem(input: ItemInput) {
      itemsDb
        .prepare(
          'INSERT INTO items (uid, number, owner_bot_id, chat_id, status, created_at, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          input.uid,
          input.number,
          input.ownerBotId,
          input.chatId ?? null,
          input.status,
          input.createdAt,
          input.closedAt ?? null
        )
    },
    insertItemLink(itemUid: string, kind: string, ref: string) {
      itemsDb
        .prepare('INSERT INTO item_links (item_uid, kind, ref) VALUES (?, ?, ?)')
        .run(itemUid, kind, ref)
    },
    dropItemLinks() {
      itemsDb.exec('DROP TABLE item_links')
    },
    insertContext(input: ContextInput) {
      orchDb
        .prepare(
          'INSERT INTO dispatch_contexts (id, task_id, assignee_orca_session_id, creator_orca_session_id, dispatched_at, completed_at, status, origin_ref, for_message_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          input.id,
          input.taskId ?? `task-${input.id}`,
          input.assignee ?? null,
          input.creator ?? null,
          input.dispatchedAt,
          input.completedAt ?? null,
          input.status ?? 'completed',
          input.originRef ?? null,
          input.forMessageId ?? null
        )
      if (input.workerState) {
        orchDb
          .prepare('INSERT INTO worker_dispatches (dispatch_id, state) VALUES (?, ?)')
          .run(input.id, input.workerState)
      }
    },
    insertItemEvent(itemUid: string, kind: string, data: unknown, createdAt = 0) {
      itemsDb
        .prepare(
          'INSERT INTO item_events (item_uid, kind, actor, data, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(itemUid, kind, 'test', JSON.stringify(data), createdAt)
    },
    insertDelegation(source: string, target: string, messageId: string, lastAt = 0) {
      orchDb
        .prepare(
          'INSERT OR REPLACE INTO worker_dock_delegations (source, target, last_at, message_id) VALUES (?, ?, ?, ?)'
        )
        .run(source, target, lastAt, messageId)
    },
    insertMessageRecord(input: {
      id: string
      fromHandle: string
      toHandle: string
      type?: string
      subject?: string
      createdAt?: string
    }) {
      orchDb
        .prepare(
          'INSERT OR REPLACE INTO messages (id, from_handle, to_handle, subject, body, type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          input.id,
          input.fromHandle,
          input.toHandle,
          input.subject ?? '',
          '',
          input.type ?? 'handoff',
          input.createdAt ?? ''
        )
    },
    insertDockFact(dispatchId: string, state: string, model?: string) {
      orchDb
        .prepare(
          'INSERT OR REPLACE INTO worker_dock_facts (dispatch_id, state, model) VALUES (?, ?, ?)'
        )
        .run(dispatchId, state, model ?? null)
    },
    insertPresence(dispatchId: string, presence: string) {
      orchDb
        .prepare('INSERT OR REPLACE INTO worker_presence (dispatch_id, presence) VALUES (?, ?)')
        .run(dispatchId, presence)
    },
    insertTask(id: string, title: string) {
      orchDb
        .prepare('INSERT OR REPLACE INTO tasks (id, task_title, display_name) VALUES (?, ?, ?)')
        .run(id, title, title)
    },
    dropDelegationTables() {
      orchDb.exec(
        'DROP TABLE worker_dock_delegations; DROP TABLE messages; DROP TABLE worker_dock_facts; DROP TABLE worker_presence; DROP TABLE tasks;'
      )
      itemsDb.exec('DROP TABLE item_events;')
    },
    insertDomainRecord(
      orcaSessionId: string,
      nativeIds: string[],
      extra: Record<string, unknown> = {}
    ) {
      const record = {
        schemaVersion: 2,
        sessionId: orcaSessionId,
        providerHandleChain: nativeIds.map((nativeId) => ({
          linkId: `link-${nativeId}`,
          handle: { transport: 'acp', agent: 'opencode', nativeId }
        })),
        ...extra
      }
      domainDb
        .prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)')
        .run(orcaSessionId, JSON.stringify(record))
    },
    enableSessionModelColumn() {
      opencodeDb.exec('ALTER TABLE session ADD COLUMN model TEXT')
    },
    setSessionModel(id: string, model: string) {
      opencodeDb.prepare('UPDATE session SET model = ? WHERE id = ?').run(model, id)
    },
    insertSessionTotals(
      id: string,
      totals: {
        input?: number
        output?: number
        reasoning?: number
        cacheRead?: number
        cacheWrite?: number
        cost?: number
      }
    ) {
      opencodeDb
        .prepare(
          'INSERT INTO session (id, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write, cost) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          id,
          totals.input ?? 0,
          totals.output ?? 0,
          totals.reasoning ?? 0,
          totals.cacheRead ?? 0,
          totals.cacheWrite ?? 0,
          totals.cost ?? 0
        )
    },
    insertMessage(
      sessionId: string,
      atMs: number,
      tokenInput: MessageTokenInput,
      options: { role?: string; total?: number } = {}
    ) {
      messageSeq += 1
      const data = {
        role: options.role ?? 'assistant',
        tokens: {
          ...(options.total !== undefined ? { total: options.total } : {}),
          input: tokenInput.input ?? 0,
          output: tokenInput.output ?? 0,
          reasoning: tokenInput.reasoning ?? 0,
          cache: {
            read: tokenInput.cacheRead ?? 0,
            write: tokenInput.cacheWrite ?? 0
          }
        },
        cost: tokenInput.cost ?? 0
      }
      opencodeDb
        .prepare(
          'INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?)'
        )
        .run(`msg_${messageSeq}`, sessionId, atMs, atMs, JSON.stringify(data))
    },
    cleanup() {
      itemsDb.close()
      orchDb.close()
      domainDb.close()
      opencodeDb.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

export const t = (h: number, m: number, s = 0, ms = 0): number =>
  Date.UTC(2026, 11, 18, h, m, s, ms)

export function handleEntry(
  nativeId: string,
  mintedAtFence: number,
  origin: 'created' | 'resumed' = 'created'
) {
  return {
    linkId: `link-${mintedAtFence}-${nativeId}`,
    handle: { transport: 'acp', agent: 'opencode', nativeId },
    origin,
    mintedAtFence,
    observedAt: t(0, 0) + mintedAtFence
  }
}
