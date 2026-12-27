import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import type { LocalUsageDbPaths } from './local-runtime'

export const T = (h: number, m: number, s: number, ms = 0): number =>
  Date.UTC(2026, 11, 23, h, m, s, ms)

export const sqlUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 19).replace('T', ' ')

export const isoUtc = (ms: number): string => new Date(ms).toISOString()

export const roundPct = (ms: number, totalMs: number): number =>
  Math.round((ms / totalMs) * 1000) / 10

export function createFixture(options: { withOpencode?: boolean } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-item-insights-'))
  const paths: LocalUsageDbPaths = {
    orchestrationDb: path.join(dir, 'orchestration.db'),
    botItemsDb: path.join(dir, 'bot-items.sqlite'),
    agentSessionDomainDb: path.join(dir, 'agent-session-domain.db'),
    opencodeDb: path.join(dir, 'opencode.db')
  }
  const botItemsDb = new DatabaseSync(paths.botItemsDb)
  botItemsDb.exec(`
    CREATE TABLE items (
      uid TEXT PRIMARY KEY,
      number INTEGER NOT NULL UNIQUE,
      owner_bot_id TEXT NOT NULL,
      chat_id TEXT,
      title TEXT,
      description TEXT,
      done_means TEXT,
      status TEXT,
      created_at INTEGER,
      updated_at INTEGER,
      closed_at INTEGER,
      last_activity_at INTEGER,
      close_note TEXT
    );
    CREATE TABLE item_links (
      item_uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      added_event INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (item_uid, kind, ref)
    );
    CREATE TABLE item_events (
      id INTEGER PRIMARY KEY,
      item_uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      actor TEXT,
      data TEXT,
      mail TEXT,
      action INTEGER,
      created_at INTEGER NOT NULL
    );
  `)
  const orchDb = new DatabaseSync(paths.orchestrationDb)
  orchDb.exec(`
    CREATE TABLE dispatch_contexts (
      id TEXT PRIMARY KEY,
      task_id TEXT,
      assignee_handle TEXT,
      assignee_orca_session_id TEXT,
      creator_orca_session_id TEXT,
      status TEXT,
      dispatched_at TEXT,
      completed_at TEXT,
      created_at TEXT,
      origin_ref TEXT,
      for_message_id TEXT,
      progress_note TEXT
    );
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      task_title TEXT,
      display_name TEXT,
      spec TEXT,
      status TEXT,
      created_at TEXT,
      completed_at TEXT
    );
    CREATE TABLE worker_dock_facts (
      dispatch_id TEXT PRIMARY KEY,
      state TEXT,
      model TEXT
    );
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      from_handle TEXT NOT NULL,
      to_handle TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'status',
      thread_id TEXT,
      reply_to TEXT,
      created_at TEXT NOT NULL DEFAULT '',
      sequence INTEGER
    );
    CREATE TABLE worker_dispatches (
      dispatch_id TEXT PRIMARY KEY,
      state TEXT,
      worktree_id TEXT
    );
    CREATE TABLE worker_dock_delegations (
      source TEXT,
      target TEXT,
      last_at INTEGER,
      message_id TEXT
    );
    CREATE TABLE worker_terminal_resources (
      origin_dispatch_id TEXT,
      owner_dispatch_id TEXT,
      worktree_id TEXT
    );
  `)
  const domainDb = new DatabaseSync(paths.agentSessionDomainDb)
  domainDb.exec(`
    CREATE TABLE agent_session_records (
      session_id TEXT PRIMARY KEY,
      record_json TEXT NOT NULL
    );
    CREATE TABLE journal_chat_state (
      session_id TEXT NOT NULL,
      epoch INTEGER NOT NULL,
      queue_clear_sequence INTEGER,
      PRIMARY KEY (session_id, epoch)
    );
    CREATE TABLE journal_items (
      session_id TEXT NOT NULL,
      epoch INTEGER NOT NULL,
      ordinal INTEGER NOT NULL,
      sequence INTEGER NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0,
      kind TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (session_id, epoch, ordinal)
    );
  `)
  let opencodeDb: DatabaseSync | null = null
  if (options.withOpencode !== false) {
    opencodeDb = new DatabaseSync(paths.opencodeDb)
    opencodeDb.exec(`
      CREATE TABLE session (
        id TEXT PRIMARY KEY,
        directory TEXT,
        title TEXT,
        model TEXT
      );
      CREATE TABLE message (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        time_created INTEGER NOT NULL,
        data TEXT NOT NULL
      );
      CREATE TABLE part (
        id TEXT PRIMARY KEY,
        message_id TEXT,
        session_id TEXT NOT NULL,
        time_created INTEGER NOT NULL,
        data TEXT NOT NULL
      );
    `)
  }
  return {
    dir,
    paths,
    botItemsDb,
    orchDb,
    domainDb,
    opencodeDb,
    close() {
      for (const db of [opencodeDb, domainDb, orchDb, botItemsDb]) {
        try {
          db?.close()
        } catch {}
      }
    }
  }
}

export type Fixture = ReturnType<typeof createFixture>

export function insertItem(
  fx: Fixture,
  item: {
    uid: string
    number: number
    ownerBotId?: string
    chatId?: string
    title?: string
    description?: string
    doneMeans?: string
    status?: string
    createdAtMs?: number
    updatedAtMs?: number
    closedAtMs?: number
    lastActivityAtMs?: number
    closeNote?: string
  }
): void {
  fx.botItemsDb
    .prepare(
      'INSERT INTO items (uid, number, owner_bot_id, chat_id, title, description, done_means, status, created_at, updated_at, closed_at, last_activity_at, close_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      item.uid,
      item.number,
      item.ownerBotId ?? 'bot-team-lead',
      item.chatId ?? 'chat-main',
      item.title ?? 'Item de teste',
      item.description ?? null,
      item.doneMeans ?? null,
      item.status ?? 'working',
      item.createdAtMs ?? T(10, 0, 0),
      item.updatedAtMs ?? item.lastActivityAtMs ?? T(10, 5, 0),
      item.closedAtMs ?? null,
      item.lastActivityAtMs ?? T(10, 5, 0),
      item.closeNote ?? null
    )
}

export function insertEvent(
  fx: Fixture,
  event: { id: number; uid: string; kind: string; data?: unknown; createdAtMs?: number }
): void {
  fx.botItemsDb
    .prepare(
      'INSERT INTO item_events (id, item_uid, kind, data, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(
      event.id,
      event.uid,
      event.kind,
      JSON.stringify(event.data ?? {}),
      event.createdAtMs ?? T(10, 0, 0)
    )
}

export function insertLink(fx: Fixture, uid: string, kind: string, ref: string): void {
  fx.botItemsDb
    .prepare('INSERT INTO item_links (item_uid, kind, ref) VALUES (?, ?, ?)')
    .run(uid, kind, ref)
}

export function insertTask(
  fx: Fixture,
  task: { id: string; title?: string; spec?: string; createdAtMs?: number; completedAtMs?: number }
): void {
  fx.orchDb
    .prepare(
      'INSERT INTO tasks (id, task_title, display_name, spec, status, created_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      task.id,
      task.title ?? null,
      null,
      task.spec ?? '',
      'completed',
      task.createdAtMs !== undefined ? isoUtc(task.createdAtMs) : null,
      task.completedAtMs !== undefined ? isoUtc(task.completedAtMs) : null
    )
}

export function insertContext(
  fx: Fixture,
  context: {
    id: string
    taskId?: string
    sessionId?: string
    creatorSessionId?: string
    status?: string
    dispatchedAtMs?: number
    completedAtMs?: number
    originRef?: string
  }
): void {
  fx.orchDb
    .prepare(
      'INSERT INTO dispatch_contexts (id, task_id, assignee_handle, assignee_orca_session_id, creator_orca_session_id, status, dispatched_at, completed_at, origin_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      context.id,
      context.taskId ?? null,
      `structworker_${context.id}`,
      context.sessionId ?? null,
      context.creatorSessionId ?? null,
      context.status ?? 'completed',
      context.dispatchedAtMs !== undefined ? sqlUtc(context.dispatchedAtMs) : null,
      context.completedAtMs !== undefined ? isoUtc(context.completedAtMs) : null,
      context.originRef ?? null
    )
}

export function insertFacts(fx: Fixture, dispatchId: string, model: string, state = 'succeeded'): void {
  fx.orchDb
    .prepare('INSERT INTO worker_dock_facts (dispatch_id, state, model) VALUES (?, ?, ?)')
    .run(dispatchId, state, model)
}

export function insertDomainRecord(fx: Fixture, sessionId: string, record: Record<string, unknown>): void {
  fx.domainDb
    .prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)')
    .run(sessionId, JSON.stringify(record))
}

export function insertWorkerDispatch(
  fx: Fixture,
  dispatchId: string,
  worktreeId: string,
  state = 'running'
): void {
  fx.orchDb
    .prepare('INSERT INTO worker_dispatches (dispatch_id, state, worktree_id) VALUES (?, ?, ?)')
    .run(dispatchId, state, worktreeId)
}

export function insertDelegation(
  fx: Fixture,
  edge: { source: string; target: string; messageId: string; lastAtMs?: number }
): void {
  fx.orchDb
    .prepare(
      'INSERT INTO worker_dock_delegations (source, target, last_at, message_id) VALUES (?, ?, ?, ?)'
    )
    .run(edge.source, edge.target, edge.lastAtMs ?? T(10, 0, 0), edge.messageId)
}

export function insertBotRecord(
  fx: Fixture,
  bot: { folder: string; id: string; name: string; hostId?: string }
): void {
  const dir = path.join(fx.dir, '.orca', 'bots', bot.folder)
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    path.join(dir, 'bot.json'),
    JSON.stringify({ id: bot.id, name: bot.name, ...(bot.hostId ? { hostId: bot.hostId } : {}) }),
    'utf8'
  )
}

export function insertMessage(
  fx: Fixture,
  message: {
    id: string
    from: string
    to: string
    subject: string
    body?: string
    type: string
    createdAtMs: number
    threadId?: string
    replyTo?: string
    sequence?: number
  }
): void {
  fx.orchDb
    .prepare(
      'INSERT INTO messages (id, from_handle, to_handle, subject, body, type, thread_id, reply_to, created_at, sequence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      message.id,
      message.from,
      message.to,
      message.subject,
      message.body ?? '',
      message.type,
      message.threadId ?? null,
      message.replyTo ?? null,
      sqlUtc(message.createdAtMs),
      message.sequence ?? null
    )
}

export function insertSessionTaskChecklist(
  fx: Fixture,
  args: {
    sessionId: string
    toolName?: 'update_steps' | 'todowrite'
    input: Record<string, unknown>
    observedAtMs?: number
    sequence?: number
  }
): void {
  const sessionId = args.sessionId.trim().toLowerCase()
  fx.domainDb
    .prepare(
      'INSERT OR IGNORE INTO journal_chat_state (session_id, epoch, queue_clear_sequence) VALUES (?, 0, 0)'
    )
    .run(sessionId)
  const row = fx.domainDb
    .prepare(
      'SELECT COALESCE(MAX(ordinal), 0) AS maxOrdinal FROM journal_items WHERE session_id = ? AND epoch = 0'
    )
    .get(sessionId) as { maxOrdinal?: number | bigint } | undefined
  const ordinal = Number(row?.maxOrdinal ?? 0) + 1
  const toolName = args.toolName ?? 'todowrite'
  const payload = {
    observedAt: args.observedAtMs ?? T(10, 0, 0),
    body: { name: toolName, input: args.input }
  }
  fx.domainDb
    .prepare(
      'INSERT INTO journal_items (session_id, epoch, ordinal, sequence, hidden, kind, payload_json) VALUES (?, 0, ?, ?, 0, ?, ?)'
    )
    .run(sessionId, ordinal, args.sequence ?? ordinal, 'tool-call', JSON.stringify(payload))
}

export function insertOpencodeSession(
  fx: Fixture,
  id: string,
  model: Record<string, unknown>
): void {
  fx.opencodeDb!
    .prepare('INSERT INTO session (id, directory, title, model) VALUES (?, ?, ?, ?)')
    .run(id, 'C:/work/repo', `Sessão ${id}`, JSON.stringify(model))
}

export function insertOpencodeMessage(
  fx: Fixture,
  id: string,
  sessionId: string,
  createdAtMs: number,
  tokensTotal: number
): void {
  const data = {
    role: 'assistant',
    tokens: {
      total: tokensTotal,
      input: Math.floor(tokensTotal / 4),
      output: 1000,
      reasoning: 0,
      cache: { read: tokensTotal - Math.floor(tokensTotal / 4) - 1000, write: 0 }
    }
  }
  fx.opencodeDb!
    .prepare('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)')
    .run(id, sessionId, createdAtMs, JSON.stringify(data))
}

export function insertOpencodePart(
  fx: Fixture,
  id: string,
  sessionId: string,
  createdAtMs: number,
  data: Record<string, unknown>
): void {
  fx.opencodeDb!
    .prepare('INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)')
    .run(id, `msg_${id}`, sessionId, createdAtMs, JSON.stringify(data))
}

export const MANIFESTO_TABLE = `## Manifesto de Divisão — Item #142 (Perfil M → 3 Estágios Sequenciais na Mesma Worktree)

**Mapa Vivo:** \`docs/CODEBASE_MAP.md\` cobre 100% da área → **Scout dispensado**.

| Estágio | Modo / Modelo | Arquivos permitidos | Skills \`vudovn\` | Status |
|---|---|---|---|---|
| **Estágio 1 — Markup, Estado & Interação** | \`opencode\` → \`opencode-go/deepseek-v4.1-flash\` (\`#max\`) | src/panel-frame.ts | \`clean-code\`, \`frontend-design\` | 🔄 Em andamento |
| **Estágio 2 — Estilos Precision Ops** | \`opencode\` → \`opencode-go/deepseek-v4.1-flash\` (\`#high\`) | src/panel.css | \`frontend-design\`, \`testing-patterns\` | ⏳ Aguardando Estágio 1 |
| **Estágio 3 — Testes e PR** | \`opencode\` → \`opencode-go/deepseek-v4.1-flash\` (\`#max\`) | src/data/* | \`testing-patterns\`, \`verify-changes\` | ⏳ Aguardando Estágio 2 |`

export const MANIFESTO_UPDATE = `Atualização do Manifesto (Item #142):
- Estágio 1 — Markup: ✅ concluído em 19:09 BRT.
- Estágio 2 — Estilos: 🔄 em andamento.
- Estágio 3 — Testes: ⏳ aguardando Estágio 2.`
