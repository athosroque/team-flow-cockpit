// Regressão da leitura local (SQLite somente leitura): tempo/tokens por janela real.
import { DatabaseSync } from 'node:sqlite'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import type { LocalUsageDbPaths, LocalUsageReadOptions } from './local-usage'
import {
  clearLocalUsageCaches,
  getCachedAntigravityTranscriptPath,
  getCachedOpenCodeMessageId,
  parseUtcTimestampMs,
  readLocalUsage,
  resolveAntigravityTranscriptPath,
  resolveLocalUsagePaths
} from './local-usage'
import {
  formatCostUsdApprox,
  formatDispatchDuration,
  formatItemDuration,
  itemExecutionElapsedMs,
  itemExecutionStartedAtMs,
  itemQueueWaitMs,
  itemTelemetryState,
  summarizeDispatchDurations
} from './usage-format'
import { resolveItemParticipants } from './item-flow'
import { formatBrasiliaHourMinute } from './view-helpers'

interface MessageTokenInput {
  input?: number
  output?: number
  reasoning?: number
  cacheRead?: number
  cacheWrite?: number
  cost?: number
}

interface ContextInput {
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

interface ItemInput {
  uid: string
  number: number
  ownerBotId: string
  chatId?: string
  status: string
  createdAt: number
  closedAt?: number | null
}

function createFixture() {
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

const t = (h: number, m: number, s = 0, ms = 0): number =>
  Date.UTC(2026, 11, 18, h, m, s, ms)

function handleEntry(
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

test('UTC heterogêneo vira ms UTC e exibe em BRT (GMT-3)', () => {
  assert.equal(parseUtcTimestampMs('2026-12-18 03:08:19'), t(3, 8, 19))
  assert.equal(parseUtcTimestampMs('2026-12-18T04:32:01.332Z'), t(4, 32, 1, 332))
  assert.equal(parseUtcTimestampMs('2026-12-18T04:32:01'), t(4, 32, 1))
  assert.equal(parseUtcTimestampMs(''), undefined)
  assert.equal(parseUtcTimestampMs('1970-01-01 00:00:00'), undefined)
  assert.equal(parseUtcTimestampMs('invalid'), undefined)
  assert.equal(formatBrasiliaHourMinute(parseUtcTimestampMs('2026-12-18 03:08:19')), '00:08 BRT')
  assert.equal(formatBrasiliaHourMinute(parseUtcTimestampMs('2026-12-18 04:32:01.332Z')), '01:32 BRT')
})

test('sessão reaproveitada: recorte por janela separa workers e nunca usa o total da sessão', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const closed = t(3, 0)
    fx.insertItem({
      uid: 'item-90',
      number: 90,
      ownerBotId: 'bot-a',
      chatId: 'chat-main',
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertContext({
      id: 'ctx_w1',
      assignee: 'sess-worker',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T02:00:00.000Z',
      status: 'completed',
      originRef: 'bot-item:item-90',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_w2',
      assignee: 'sess-worker',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 02:10:00',
      completedAt: '2026-12-18T02:40:00.000Z',
      status: 'completed',
      originRef: 'bot-item:item-90',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord('sess-worker', ['ses_worker'])
    fx.insertDomainRecord('chat-main', ['ses_main'])
    fx.insertSessionTotals('ses_worker', { input: 9999, output: 999 })
    fx.insertSessionTotals('ses_main', {
      input: 1000,
      output: 200,
      reasoning: 50,
      cacheRead: 5000
    })
    // Mensagens da sessão reaproveitada: cada worker só leva sua janela.
    fx.insertMessage('ses_worker', t(1, 9, 59), { input: 1, output: 1 })
    fx.insertMessage('ses_worker', t(1, 10), {
      input: 100,
      output: 10,
      reasoning: 7,
      cacheRead: 1000,
      cacheWrite: 5,
      cost: 0.01
    })
    fx.insertMessage('ses_worker', t(1, 30), { input: 50, output: 5 })
    fx.insertMessage('ses_worker', t(1, 59, 59), { input: 25, output: 2 })
    fx.insertMessage('ses_worker', t(2, 5), { input: 500, output: 50 })
    fx.insertMessage('ses_worker', t(2, 10), { input: 70, output: 7 })
    fx.insertMessage('ses_worker', t(2, 40), { input: 30, output: 3 })
    fx.insertMessage('ses_worker', t(2, 40, 1), { input: 999, output: 999 })
    // Mensagens do bot principal na janela do item (created_at..closed_at inclusivo).
    fx.insertMessage('ses_main', t(0, 59, 59), { input: 1, output: 1 })
    fx.insertMessage('ses_main', t(1, 0), {
      input: 200,
      output: 20,
      reasoning: 3,
      cacheRead: 2000
    })
    fx.insertMessage('ses_main', t(2, 0), { input: 100, output: 10 })
    fx.insertMessage('ses_main', t(3, 0), { input: 300, output: 30 })
    fx.insertMessage('ses_main', t(3, 0, 1), { input: 400, output: 40 })

    const usage = await readLocalUsage(fx.options(closed + 60_000))

    const w1 = usage.dispatches.ctx_w1
    const w2 = usage.dispatches.ctx_w2
    assert.equal(w1?.dispatchedAtMs, t(1, 10))
    assert.equal(w1?.completedAtMs, t(2, 0))
    assert.equal(w1?.timingStatus, 'completed')
    assert.equal(w1?.workerState, 'succeeded')
    assert.equal(w1?.dispatchStatus, 'completed')
    // Recorte `[dispatched_at, início do próximo despacho da mesma nativa)` ou até agora:
    // w1 vai até 02:10 (inclui a chamada de 02:05) e w2 segue até agora (inclui 02:40:01).
    assert.deepEqual(w1?.tokens, {
      input: 675,
      output: 67,
      reasoning: 7,
      cacheRead: 1000,
      cacheWrite: 5,
      cost: 0.01
    })
    assert.equal(w1?.tokensPartial, undefined)
    assert.equal(w1?.rounds?.total, 4)
    assert.equal(w1?.rounds?.medianContext, 275)
    assert.equal(w1?.rounds?.peakContext, 1105)
    assert.equal(w1?.rounds?.peakRound, 1)
    assert.equal(w1?.rounds?.lastContext, 500)
    // Mesmo com a sessão total 9999, o segundo despacho recebe apenas sua janela.
    assert.deepEqual(w2?.tokens, {
      input: 1099,
      output: 1009,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(w2?.rounds?.total, 3)
    assert.equal(w2?.rounds?.medianContext, 70)
    assert.equal(w2?.rounds?.peakContext, 999)
    assert.equal(w2?.rounds?.peakRound, 3)

    const item = usage.itemsByKey['bot-a#90']
    assert.ok(item)
    assert.equal(item?.uid, 'item-90')
    assert.equal(item?.timeStatus, 'closed')
    assert.equal(item?.createdAtMs, created)
    assert.equal(item?.closedAtMs, closed)
    assert.equal(item?.principal?.chatId, 'chat-main')
    assert.deepEqual(item?.principal?.tokens, {
      input: 600,
      output: 60,
      reasoning: 3,
      cacheRead: 2000,
      cacheWrite: 0
    })
    // Rodadas do bot principal recortadas pela janela do item (não a sessão inteira).
    assert.equal(item?.principal?.rounds?.total, 3)
    assert.deepEqual(
      item?.principal?.rounds?.rounds.map((round) => round.context),
      [2200, 100, 300]
    )
    assert.equal(item?.principal?.rounds?.medianContext, 300)
    assert.equal(item?.principal?.rounds?.peakContext, 2200)
    assert.equal(item?.principal?.rounds?.peakRound, 1)
    assert.equal(item?.principal?.rounds?.lastContext, 300)
    assert.deepEqual(item?.tokens, {
      input: 2374,
      output: 1136,
      reasoning: 10,
      cacheRead: 3000,
      cacheWrite: 5,
      cost: 0.01
    })
    assert.equal(item?.tokensPartial, undefined)
    assert.deepEqual(item?.dispatchIds, ['ctx_w1', 'ctx_w2'])
    assert.equal(usage.itemsByUid['item-90'], item)

    // Chip do card do bot = acumulado da sessão nativa (não o recorte da janela).
    assert.deepEqual(usage.chatTokens['chat-main'], {
      input: 1000,
      output: 200,
      reasoning: 50,
      cacheRead: 5000,
      cacheWrite: 0
    })
    // Rodadas do card = mensagens assistant com tokens da sessão nativa atual do chat.
    assert.equal(usage.chatRounds['chat-main']?.total, 5)
    assert.equal(usage.chatRounds['chat-main']?.medianContext, 300)
    assert.equal(usage.chatRounds['chat-main']?.peakContext, 2200)
    assert.equal(usage.chatRounds['chat-main']?.peakRound, 2)
    assert.equal(usage.chatRounds['chat-main']?.lastContext, 400)
    assert.equal(formatItemDuration(item, closed + 60_000), '2h')
    assert.equal(formatDispatchDuration(w1, closed), '50m0s')
  } finally {
    fx.cleanup()
  }
})

test('stop_unknown não tem fim nem soma tempo; em andamento é parcial; tokens do trecho aparecem marcados', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const now = t(3, 0)
    fx.insertItem({
      uid: 'item-98',
      number: 98,
      ownerBotId: 'bot-a',
      chatId: 'chat-main',
      status: 'working',
      createdAt: created,
      closedAt: null
    })
    fx.insertContext({
      id: 'ctx_done',
      assignee: 'sess-done',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 01:05:00',
      completedAt: '2026-12-18T01:20:00.000Z',
      status: 'completed',
      originRef: 'bot-item:item-98',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_stop',
      assignee: 'sess-stop',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 01:30:00',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-98',
      workerState: 'stop_unknown'
    })
    fx.insertContext({
      id: 'ctx_later',
      assignee: 'sess-stop',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 02:30:00',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-98',
      workerState: 'ready'
    })
    fx.insertContext({
      id: 'ctx_run',
      assignee: 'sess-run',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 02:00:00',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-98',
      workerState: 'ready'
    })
    fx.insertDomainRecord('sess-done', ['ses_done'])
    fx.insertDomainRecord('sess-stop', ['ses_stop'])
    fx.insertDomainRecord('sess-run', ['ses_run'])
    fx.insertDomainRecord('chat-main', ['ses_main'])
    fx.insertMessage('ses_done', t(1, 10), { input: 100, output: 10 })
    fx.insertMessage('ses_stop', t(1, 40), { input: 400, output: 40 })
    // Mensagem depois do próximo despacho na mesma sessão: o trecho aberto de ctx_stop para em 02:30.
    fx.insertMessage('ses_stop', t(2, 35), { input: 50, output: 5 })
    fx.insertMessage('ses_run', t(2, 5), { input: 70, output: 7 })
    fx.insertMessage('ses_run', t(2, 55), { input: 20, output: 2 })
    fx.insertMessage('ses_main', t(1, 30), { input: 10, output: 1 })
    fx.insertMessage('ses_main', t(2, 59), { input: 5, output: 1 })

    const usage = await readLocalUsage(fx.options(now))
    const done = usage.dispatches.ctx_done
    const stop = usage.dispatches.ctx_stop
    const later = usage.dispatches.ctx_later
    const run = usage.dispatches.ctx_run

    assert.equal(done?.timingStatus, 'completed')
    assert.deepEqual(done?.tokens, {
      input: 100,
      output: 10,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(formatDispatchDuration(done, now), '15m0s')

    assert.equal(stop?.timingStatus, 'no-end')
    assert.equal(stop?.dispatchedAtMs, t(1, 30))
    assert.equal(stop?.completedAtMs, undefined)
    assert.equal(stop?.workerState, 'stop_unknown')
    assert.deepEqual(stop?.tokens, {
      input: 400,
      output: 40,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(stop?.rounds?.total, 1)
    assert.equal(stop?.rounds?.lastContext, 400)
    assert.equal(stop?.tokensPartial, true)
    assert.equal(formatDispatchDuration(stop, now), '—')

    assert.equal(later?.timingStatus, 'running')
    assert.deepEqual(later?.tokens, {
      input: 50,
      output: 5,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(later?.tokensPartial, true)
    assert.equal(formatDispatchDuration(later, now), '30m')

    assert.equal(run?.timingStatus, 'running')
    assert.deepEqual(run?.tokens, {
      input: 90,
      output: 9,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })

    const item = usage.itemsByKey['bot-a#98']
    assert.equal(item?.timeStatus, 'running')
    assert.equal(item?.createdAtMs, created)
    assert.equal(item?.closedAtMs, undefined)
    assert.equal(formatItemDuration(item, now), '2h')
    // Total inclui o trecho parcial de stop_unknown, mas o tempo somado dos workers não.
    assert.deepEqual(item?.tokens, {
      input: 655,
      output: 66,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(item?.tokensPartial, true)
    assert.equal(item?.principal?.chatId, 'chat-main')
    assert.deepEqual(item?.principal?.tokens, {
      input: 15,
      output: 2,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(item?.principal?.rounds?.total, 2)
    assert.equal(item?.principal?.rounds?.medianContext, 7.5)
    assert.equal(item?.principal?.rounds?.peakContext, 10)
    assert.equal(item?.principal?.rounds?.lastContext, 5)
    const itemUsages = (item?.dispatchIds ?? []).map((id) => usage.dispatches[id])
    const summary = summarizeDispatchDurations(itemUsages, now)
    assert.equal(summary.completedCount, 1)
    assert.equal(summary.runningCount, 2)
    assert.equal(summary.noEndCount, 1)
    assert.equal(summary.completedMs, 15 * 60_000)
  } finally {
    fx.cleanup()
  }
})

test('despacho ligado por item_links (kind=dispatch) soma worker + principal sem duplicar origin_ref', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const now = t(3, 0)
    for (const [uid, number] of [
      ['item-98', 98],
      ['item-100', 100]
    ] as const) {
      fx.insertItem({
        uid,
        number,
        ownerBotId: 'bot-a',
        chatId: 'chat-main',
        status: 'working',
        createdAt: created,
        closedAt: null
      })
    }
    fx.insertItem({
      uid: 'item-101',
      number: 101,
      ownerBotId: 'bot-a',
      chatId: 'chat-main',
      status: 'working',
      createdAt: created,
      closedAt: null
    })
    fx.insertItem({
      uid: 'item-102',
      number: 102,
      ownerBotId: 'bot-a',
      chatId: 'chat-main',
      status: 'done',
      createdAt: created,
      closedAt: t(2, 0)
    })
    // Despacho em andamento com origin_ref no item 98 e vínculo explícito no item 100.
    fx.insertContext({
      id: 'ctx_e0a8',
      assignee: 'sess-worker',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-98',
      workerState: 'ready'
    })
    fx.insertItemLink('item-98', 'dispatch', 'ctx_e0a8')
    fx.insertItemLink('item-100', 'dispatch', 'ctx_e0a8')
    // Vínculo que aponta para despacho inexistente em dispatch_contexts é ignorado.
    fx.insertItemLink('item-100', 'dispatch', 'ctx_inexistente')
    // Despacho concluído sem origin_ref, ligado só por item_links ao item 102.
    fx.insertContext({
      id: 'ctx_done2',
      assignee: 'sess-done',
      creator: 'chat-done',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:40:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertItemLink('item-102', 'dispatch', 'ctx_done2')
    // Despacho que só aparece em vínculos de outros kinds não deve entrar no item 101.
    fx.insertContext({
      id: 'ctx_pr',
      assignee: 'sess-pr',
      creator: 'chat-pr',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:20:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertItemLink('item-101', 'pr', 'ctx_pr')
    fx.insertItemLink('item-101', 'url', 'ctx_pr')
    fx.insertItemLink('item-101', 'file', 'ctx_pr')
    fx.insertItemLink('item-101', 'automation', 'ctx_pr')

    fx.insertDomainRecord('sess-worker', ['ses_worker'])
    fx.insertDomainRecord('chat-main', ['ses_main'])
    fx.insertDomainRecord('sess-done', ['ses_done'])
    fx.insertDomainRecord('chat-done', ['ses_chat_done'])
    fx.insertDomainRecord('sess-pr', ['ses_pr'])
    fx.insertMessage('ses_worker', t(0, 50), { input: 7, output: 7 })
    fx.insertMessage('ses_worker', t(1, 20), { input: 100, output: 20 })
    fx.insertMessage('ses_main', t(0, 59, 59), { input: 1, output: 1 })
    fx.insertMessage('ses_main', t(1, 30), { input: 30, output: 3 })
    fx.insertMessage('ses_main', t(2, 59), { input: 5, output: 1 })
    fx.insertMessage('ses_done', t(1, 20), { input: 50, output: 5 })
    fx.insertMessage('ses_done', t(2, 10), { input: 999, output: 999 })
    fx.insertMessage('ses_chat_done', t(1, 5), { input: 10, output: 1 })
    fx.insertMessage('ses_chat_done', t(2, 0), { input: 20, output: 2 })
    fx.insertMessage('ses_pr', t(1, 15), { input: 777, output: 77 })

    const usage = await readLocalUsage(fx.options(now))

    const worker = usage.dispatches.ctx_e0a8
    assert.deepEqual(worker?.tokens, {
      input: 100,
      output: 20,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(worker?.tokensPartial, true)
    assert.equal(worker?.itemUid, 'item-98')

    const expectedRunning = {
      input: 135,
      output: 24,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    }
    const origin = usage.itemsByKey['bot-a#98']
    const linked = usage.itemsByKey['bot-a#100']
    assert.ok(origin)
    assert.ok(linked)
    assert.deepEqual(linked?.tokens, expectedRunning)
    // Item ao vivo com telemetria conhecida dos participantes não vira "parcial" falso.
    assert.equal(linked?.tokensPartial, undefined)
    assert.equal(itemTelemetryState(linked), 'live')
    assert.equal(linked?.principal?.chatId, 'chat-main')
    assert.deepEqual(linked?.principal?.tokens, {
      input: 35,
      output: 4,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(linked?.principal?.rounds?.total, 2)
    assert.equal(linked?.principal?.rounds?.peakContext, 30)
    assert.equal(linked?.principal?.rounds?.lastContext, 5)
    assert.deepEqual(linked?.dispatchIds, ['ctx_e0a8'])
    // Item com origin_ref + item_links do mesmo despacho não duplica worker nem principal.
    assert.deepEqual(origin?.tokens, expectedRunning)
    assert.equal(origin?.tokensPartial, undefined)
    assert.equal(itemTelemetryState(origin), 'live')
    assert.equal(origin?.principal?.chatId, 'chat-main')
    assert.deepEqual(origin?.principal?.tokens, {
      input: 35,
      output: 4,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(origin?.principal?.rounds?.total, 2)
    assert.deepEqual(origin?.dispatchIds, ['ctx_e0a8'])

    const closedLinked = usage.itemsByKey['bot-a#102']
    // Sem próximo despacho na mesma nativa, o recorte vai até agora (inclui a chamada 30 min depois).
    assert.deepEqual(closedLinked?.tokens, {
      input: 1079,
      output: 1007,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(usage.dispatches.ctx_done2?.rounds?.total, 2)
    assert.equal(closedLinked?.tokensPartial, undefined)
    assert.equal(closedLinked?.principal?.chatId, 'chat-done')
    assert.deepEqual(closedLinked?.principal?.tokens, {
      input: 30,
      output: 3,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(closedLinked?.principal?.rounds?.total, 2)
    assert.equal(closedLinked?.principal?.rounds?.peakContext, 20)
    assert.equal(closedLinked?.principal?.rounds?.peakRound, 2)
    assert.deepEqual(closedLinked?.dispatchIds, ['ctx_done2'])

    const otherKinds = usage.itemsByKey['bot-a#101']
    assert.ok(otherKinds)
    assert.equal(otherKinds?.tokens, undefined)
    assert.equal(otherKinds?.principal, undefined)
    assert.equal(otherKinds?.dispatchIds, undefined)

    // Schema sem item_links degrada para "sem vínculos": origin_ref continua igual.
    fx.dropItemLinks()
    const withoutLinks = await readLocalUsage(fx.options(now))
    const linkedAfterDrop = withoutLinks.itemsByKey['bot-a#100']
    assert.ok(linkedAfterDrop)
    assert.equal(linkedAfterDrop?.tokens, undefined)
    assert.equal(linkedAfterDrop?.principal, undefined)
    assert.equal(linkedAfterDrop?.dispatchIds, undefined)
    assert.deepEqual(withoutLinks.itemsByKey['bot-a#98']?.tokens, expectedRunning)
    assert.deepEqual(withoutLinks.itemsByKey['bot-a#98']?.dispatchIds, ['ctx_e0a8'])
    assert.equal(withoutLinks.itemsByKey['bot-a#102']?.tokens, undefined)
  } finally {
    fx.cleanup()
  }
})

test('sem nativo no handle chain e sessão sem uso ficam ocultos (sem inventar zero); banco ausente degrada para sem dado', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const closed = t(2, 0)
    fx.insertItem({
      uid: 'item-87',
      number: 87,
      ownerBotId: 'bot-b',
      chatId: 'chat-old',
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertContext({
      id: 'ctx_old',
      assignee: 'sess-unknown',
      creator: 'chat-old',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:30:00.000Z',
      status: 'completed',
      originRef: 'bot-item:item-87',
      workerState: 'succeeded'
    })
    // Chat antigo: a cadeia atual só tem uma sessão nativa criada depois da janela do item.
    fx.insertDomainRecord('chat-old', ['ses_new'])
    fx.insertDomainRecord('chat-zero', ['ses_zero'])
    fx.insertSessionTotals('ses_new', { input: 500, output: 50 })
    fx.insertSessionTotals('ses_zero', { input: 0, output: 0 })
    fx.insertMessage('ses_new', t(5, 0), { input: 500, output: 50 })

    const usage = await readLocalUsage(fx.options(t(6, 0)))
    const item = usage.itemsByKey['bot-b#87']
    assert.ok(item)
    assert.equal(item?.timeStatus, 'closed')
    assert.equal(item?.tokens, undefined)
    assert.deepEqual(item?.principal, { chatId: 'chat-old' })
    const dispatch = usage.dispatches.ctx_old
    // Tempo real existe mesmo sem sessão nativa; tokens do worker ficam ocultos.
    assert.equal(dispatch?.timingStatus, 'completed')
    assert.deepEqual(dispatch?.tokens, undefined)
    assert.equal(formatDispatchDuration(dispatch, t(6, 0)), '20m0s')
    // Acumulado do chat usa a sessão atual; sessão sem uso não gera chip.
    assert.deepEqual(usage.chatTokens['chat-old'], {
      input: 500,
      output: 50,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(usage.chatRounds['chat-old']?.total, 1)
    assert.equal(usage.chatRounds['chat-old']?.lastContext, 500)
    assert.equal(usage.chatTokens['chat-zero'], undefined)
    assert.equal(usage.chatRounds['chat-zero'], undefined)

    // Sem o opencode.db: tempo continua vindo de bot-items/orchestration; tokens ficam ocultos.
    const noOpencode = await readLocalUsage({
      now: t(6, 0),
      paths: { ...fx.paths, opencodeDb: path.join(fx.dir, 'nao-existe.db') }
    })
    assert.equal(noOpencode.itemsByKey['bot-b#87']?.timeStatus, 'closed')
    assert.equal(noOpencode.itemsByKey['bot-b#87']?.tokens, undefined)
    assert.equal(noOpencode.dispatches.ctx_old?.tokens, undefined)
    assert.deepEqual(noOpencode.chatTokens, {})
    assert.deepEqual(noOpencode.chatRounds, {})

    // Arquivo inválido/schema quebrado nunca lança: devolve snapshot vazio.
    const invalidFile = path.join(fx.dir, 'broken.sqlite')
    writeFileSync(invalidFile, 'not a sqlite database')
    const broken = await readLocalUsage({
      now: t(6, 0),
      paths: {
        orchestrationDb: invalidFile,
        botItemsDb: invalidFile,
        agentSessionDomainDb: invalidFile,
        opencodeDb: path.join(fx.dir, 'missing.db')
      }
    })
    assert.deepEqual(broken, {
      sessionModels: {},
      chatTokens: {},
      chatRounds: {},
      dispatches: {},
      itemsByUid: {},
      itemsByKey: {}
    })
  } finally {
    fx.cleanup()
  }
})

test('sessões: modelo/provedor vivo vem de agent-session-domain.db e cai para session.model do OpenCode sem sobrescrever o registro', async () => {
  const fx = createFixture()
  try {
    const now = t(6, 0)
    fx.insertDomainRecord('chat-live', ['ses_live'], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      lastTurn: { state: 'settled', at: t(4, 0) }
    })
    fx.insertSessionTotals('ses_live', { input: 100, output: 10, cacheRead: 50 })
    fx.enableSessionModelColumn()
    fx.setSessionModel('ses_live', JSON.stringify({ id: 'outro/modelo', providerID: 'x' }))

    fx.insertDomainRecord('chat-antigravity', ['ses_ag'], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' }
    })

    fx.insertDomainRecord('chat-fallback', ['ses_fallback'], {
      provider: 'opencode',
      lastTurn: { state: 'settled', at: t(5, 0) }
    })
    fx.insertSessionTotals('ses_fallback', { input: 20, output: 5, cacheRead: 10 })
    fx.setSessionModel(
      'ses_fallback',
      JSON.stringify({ id: 'deepseek-v4.1-flash', providerID: 'opencode-go', variant: 'max' })
    )

    fx.insertDomainRecord('chat-sem-modelo', ['ses_sem'])

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.sessionModels?.['chat-live'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high',
      lastTurnAtMs: t(4, 0)
    })
    assert.deepEqual(usage.sessionModels?.['chat-antigravity'], {
      provider: 'antigravity',
      model: 'gemini-4-neon'
    })
    assert.deepEqual(usage.sessionModels?.['chat-fallback'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'max',
      effortSource: 'saved',
      lastTurnAtMs: t(5, 0)
    })
    assert.equal(usage.sessionModels?.['chat-sem-modelo'], undefined)
  } finally {
    fx.cleanup()
  }
})

test('cache miss: marca só rodadas > 1 com perda real de cache (inclusive além das 32 do payload) e nunca a 1ª rodada', async () => {
  const fx = createFixture()
  try {
    const now = t(6, 0)
    fx.insertDomainRecord('chat-miss', ['ses_miss'])
    fx.insertSessionTotals('ses_miss', { input: 500_000, output: 3_000, cacheRead: 500_000 })
    fx.insertMessage('ses_miss', t(1, 0), { input: 35_608, cacheRead: 1_792, output: 24 })
    fx.insertMessage('ses_miss', t(1, 1), { input: 35_372, cacheRead: 10_240, output: 212 })
    fx.insertMessage('ses_miss', t(1, 2), { input: 509, cacheRead: 46_592, output: 100 })
    fx.insertMessage('ses_miss', t(1, 3), { input: 101_552, cacheRead: 1_792, output: 97 })
    fx.insertMessage('ses_miss', t(1, 4), { input: 800, cacheRead: 101_000, output: 50 })
    fx.insertMessage('ses_miss', t(1, 5), { input: 106_000, cacheRead: 1_792, output: 60 })
    fx.insertMessage('ses_miss', t(1, 6), { input: 109_000, cacheRead: 12_288, output: 70 })

    fx.insertDomainRecord('chat-long', ['ses_long'])
    fx.insertSessionTotals('ses_long', { input: 900_000, output: 3_000, cacheRead: 900_000 })
    fx.insertMessage('ses_long', t(2, 0), { input: 30_000, cacheRead: 5_000, output: 20 })
    fx.insertMessage('ses_long', t(2, 1), { input: 50_000, cacheRead: 1_000, output: 30 })
    for (let index = 2; index < 35; index += 1) {
      fx.insertMessage('ses_long', t(2, 2 + index), {
        input: 500,
        cacheRead: 40_000 + index * 100,
        output: 10
      })
    }

    const usage = await readLocalUsage(fx.options(now))
    const series = usage.chatRounds['chat-miss']
    assert.ok(series)
    assert.equal(series.missCount, 3)
    assert.equal(series.total, 7)
    assert.equal(series.rounds[0]?.cacheMiss, undefined)
    assert.equal(series.rounds[1]?.cacheMiss, undefined)
    assert.equal(series.rounds[2]?.cacheMiss, undefined)
    assert.equal(series.rounds[3]?.cacheMiss, true)
    assert.equal(series.rounds[4]?.cacheMiss, undefined)
    assert.equal(series.rounds[5]?.cacheMiss, true)
    assert.equal(series.rounds[6]?.cacheMiss, true)

    const longSeries = usage.chatRounds['chat-long']
    assert.ok(longSeries)
    assert.equal(longSeries.total, 35)
    assert.equal(longSeries.rounds.length, 32)
    assert.equal(longSeries.missCount, 1)
    assert.equal(longSeries.rounds[0]?.cacheMiss, undefined)
  } finally {
    fx.cleanup()
  }
})

test('rodadas: assistant com tokens, contexto soma cache.write, reasoning fora de output e payload limitado', async () => {
  const fx = createFixture()
  try {
    const now = t(4, 0)
    fx.insertDomainRecord('chat-r', ['ses_rounds'])
    fx.insertSessionTotals('ses_rounds', { input: 130, output: 16, cacheRead: 1090, cacheWrite: 50 })
    // User com tokens e assistant sem tokens não viram rodada.
    fx.insertMessage(
      'ses_rounds',
      t(1, 0),
      { input: 999, output: 999 },
      { role: 'user', total: 1998 }
    )
    fx.insertMessage('ses_rounds', t(1, 1), { input: 0, output: 0 }, { total: 0 })
    // Contexto = input 100 + cache.read 1000 + cache.write 50 = 1150; reasoning 7 fica fora de output.
    fx.insertMessage(
      'ses_rounds',
      t(1, 2),
      { input: 100, output: 10, reasoning: 7, cacheRead: 1000, cacheWrite: 50, cost: 0.02 },
      { total: 1167 }
    )
    fx.insertMessage(
      'ses_rounds',
      t(1, 3),
      { input: 20, output: 4, cacheRead: 90 },
      { total: 114 }
    )
    fx.insertMessage(
      'ses_rounds',
      t(1, 4),
      { input: 10, output: 2, cacheRead: 0, cacheWrite: 0 },
      { total: 12 }
    )
    fx.insertDomainRecord('chat-many', ['ses_many'])
    fx.insertSessionTotals('ses_many', { input: 820, output: 40 })
    for (let index = 1; index <= 40; index += 1) {
      fx.insertMessage(
        'ses_many',
        t(2, 0, index),
        { input: index, output: 1 },
        { total: index + 1 }
      )
    }

    const usage = await readLocalUsage(fx.options(now))

    assert.deepEqual(usage.chatTokens['chat-r'], {
      input: 130,
      output: 16,
      reasoning: 0,
      cacheRead: 1090,
      cacheWrite: 50
    })
    const series = usage.chatRounds['chat-r']
    assert.ok(series)
    assert.equal(series?.total, 3)
    assert.deepEqual(
      series?.rounds.map((round) => round.context),
      [1150, 110, 10]
    )
    assert.equal(series?.rounds[0]?.cacheWrite, 50)
    assert.equal(series?.rounds[0]?.output, 10)
    assert.equal(series?.medianContext, 110)
    assert.equal(series?.peakContext, 1150)
    assert.equal(series?.peakRound, 1)
    assert.equal(series?.lastContext, 10)

    // Payload guarda as últimas 32 rodadas, mas o total/resumo cobrem as 40.
    const many = usage.chatRounds['chat-many']
    assert.ok(many)
    assert.equal(many?.total, 40)
    assert.equal(many?.rounds.length, 32)
    assert.equal(many?.rounds[0]?.input, 9)
    assert.equal(many?.rounds[31]?.input, 40)
    assert.equal(many?.lastContext, 40)
  } finally {
    fx.cleanup()
  }
})

test('sem providerContextBoundary mantém o comportamento atual de tokens/rodadas da chain', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    fx.insertDomainRecord('chat-noboundary', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [
        handleEntry('ses_old', 10, 'created'),
        handleEntry('ses_old', 12, 'resumed')
      ]
    })
    fx.insertSessionTotals('ses_old', { input: 900, output: 90, cacheRead: 3000 })
    fx.insertMessage('ses_old', t(9, 0), { input: 400, output: 40, cacheRead: 1000 })
    fx.insertMessage('ses_old', t(10, 0), { input: 500, output: 50, cacheRead: 2000 })

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-noboundary'], {
      input: 900,
      output: 90,
      reasoning: 0,
      cacheRead: 3000,
      cacheWrite: 0
    })
    assert.equal(usage.chatRounds['chat-noboundary']?.total, 2)
    assert.equal(usage.chatRounds['chat-noboundary']?.lastContext, 2500)
    assert.deepEqual(usage.sessionModels?.['chat-noboundary'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high'
    })
  } finally {
    fx.cleanup()
  }
})

test('providerContextBoundary sem handle pós-clear zera card imediatamente e preserva modelo vivo', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(10, 1)
    fx.insertDomainRecord('chat-home', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [
        handleEntry('ses_old', 99, 'created'),
        handleEntry('ses_old', 100, 'resumed')
      ],
      providerContextBoundary: { operationId: 'clear-op', afterFence: 100, clearedAt }
    })
    fx.insertSessionTotals('ses_old', { input: 5000, output: 500, cacheRead: 20_000 })
    fx.insertMessage('ses_old', t(8, 0), { input: 100, output: 10, cacheRead: 1000 })
    fx.insertMessage('ses_old', t(9, 0), { input: 120, output: 12, cacheRead: 1000 })

    // Handle pós-boundary já cunhado, mas sem totais/mensagens ainda: continua limpo.
    fx.insertDomainRecord('chat-home-nomsg', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' },
      providerHandleChain: [handleEntry('ses_fresh', 51, 'created')],
      providerContextBoundary: { operationId: 'clear-2', afterFence: 50, clearedAt }
    })

    // Outro chat sem boundary permanece ativo (sem regressão).
    fx.insertDomainRecord('chat-active', ['ses_active'], {
      provider: 'opencode',
      options: { model: 'opencode-go/glm-5.3', effort: 'high' }
    })
    fx.insertSessionTotals('ses_active', { input: 300, output: 30, cacheRead: 700 })
    fx.insertMessage('ses_active', t(9, 30), { input: 300, output: 30, cacheRead: 700 })

    const usage = await readLocalUsage(fx.options(now))
    assert.equal(usage.chatTokens['chat-home'], undefined)
    assert.deepEqual(usage.chatRounds['chat-home'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: clearedAt
    })
    assert.equal(usage.chatTelemetryAvailable?.['chat-home'], true)
    assert.deepEqual(usage.sessionModels?.['chat-home'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high'
    })
    assert.equal(usage.chatTokens['chat-home-nomsg'], undefined)
    assert.deepEqual(usage.chatRounds['chat-home-nomsg'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: clearedAt
    })
    assert.equal(usage.chatTelemetryAvailable?.['chat-home-nomsg'], true)
    assert.deepEqual(usage.sessionModels?.['chat-home-nomsg'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'max'
    })
    assert.deepEqual(usage.chatTokens['chat-active'], {
      input: 300,
      output: 30,
      reasoning: 0,
      cacheRead: 700,
      cacheWrite: 0
    })
    assert.equal(usage.chatRounds['chat-active']?.total, 1)
  } finally {
    fx.cleanup()
  }
})

test('múltiplos handles antes e depois do boundary: só a sessão pós-clear entra no card', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(12, 0)
    fx.insertDomainRecord('chat-multi', [], {
      provider: 'opencode',
      providerHandleChain: [
        handleEntry('ses_pre_a', 10, 'created'),
        handleEntry('ses_pre_a', 12, 'resumed'),
        handleEntry('ses_pre_b', 20, 'created'),
        handleEntry('ses_post_a', 21, 'created'),
        handleEntry('ses_post_a', 23, 'resumed')
      ],
      providerContextBoundary: { operationId: 'clear-3', afterFence: 20, clearedAt }
    })
    fx.insertSessionTotals('ses_pre_a', { input: 4000, output: 400, cacheRead: 40_000 })
    fx.insertSessionTotals('ses_pre_b', { input: 3000, output: 300, cacheRead: 30_000 })
    fx.insertSessionTotals('ses_post_a', { input: 150, output: 15, cacheRead: 600 })
    fx.insertMessage('ses_pre_a', t(9, 10), { input: 1000, output: 100, cacheRead: 10_000 })
    fx.insertMessage('ses_pre_b', t(9, 40), { input: 2000, output: 200, cacheRead: 20_000 })
    fx.insertMessage('ses_post_a', t(10, 5), { input: 100, output: 10, cacheRead: 400 })
    fx.insertMessage('ses_post_a', t(10, 6), { input: 50, output: 5, cacheRead: 200 })
    fx.enableSessionModelColumn()
    fx.setSessionModel('ses_pre_a', JSON.stringify({ id: 'modelo-antigo', providerID: 'x' }))
    fx.setSessionModel(
      'ses_post_a',
      JSON.stringify({ id: 'deepseek-v4.1-flash', providerID: 'opencode-go', variant: 'high' })
    )

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-multi'], {
      input: 150,
      output: 15,
      reasoning: 0,
      cacheRead: 600,
      cacheWrite: 0
    })
    const series = usage.chatRounds['chat-multi']
    assert.ok(series)
    assert.equal(series?.total, 2)
    assert.deepEqual(
      series?.rounds.map((round) => round.context),
      [500, 250]
    )
    assert.deepEqual(usage.sessionModels?.['chat-multi'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high',
      effortSource: 'saved'
    })
  } finally {
    fx.cleanup()
  }
})

test('sessão nativa reaproveitada após boundary conta só mensagens pós-clear', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(12, 0)
    fx.insertDomainRecord('chat-reuse', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [
        handleEntry('ses_same', 5, 'created'),
        handleEntry('ses_same', 6, 'resumed')
      ],
      providerContextBoundary: { operationId: 'clear-4', afterFence: 5, clearedAt }
    })
    fx.insertSessionTotals('ses_same', { input: 5000, output: 500, cacheRead: 20_000 })
    fx.insertMessage('ses_same', t(9, 50), { input: 4000, output: 400, cacheRead: 16_000 })
    fx.insertMessage('ses_same', t(10, 1), { input: 100, output: 10, cacheRead: 0 })
    fx.insertMessage('ses_same', t(10, 2), { input: 50, output: 5, cacheRead: 100 })

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-reuse'], {
      input: 150,
      output: 15,
      reasoning: 0,
      cacheRead: 100,
      cacheWrite: 0
    })
    const series = usage.chatRounds['chat-reuse']
    assert.equal(series?.total, 2)
    assert.deepEqual(
      series?.rounds.map((round) => round.context),
      [100, 150]
    )
    assert.deepEqual(usage.sessionModels?.['chat-reuse'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high'
    })
  } finally {
    fx.cleanup()
  }
})

test('providerContextBoundary malformado é ignorado defensivamente (mantém comportamento atual)', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    fx.insertDomainRecord('chat-badboundary', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [handleEntry('ses_ok', 7, 'created')],
      providerContextBoundary: { operationId: 'sem-fence' }
    })
    fx.insertSessionTotals('ses_ok', { input: 200, output: 20, cacheRead: 800 })
    fx.insertMessage('ses_ok', t(9, 0), { input: 200, output: 20, cacheRead: 800 })

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-badboundary'], {
      input: 200,
      output: 20,
      reasoning: 0,
      cacheRead: 800,
      cacheWrite: 0
    })
    assert.equal(usage.chatRounds['chat-badboundary']?.total, 1)
    assert.deepEqual(usage.sessionModels?.['chat-badboundary'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high'
    })
  } finally {
    fx.cleanup()
  }
})

test('providerContextBoundary zera só o Home e preserva rodadas/tokens do chat de handoff', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(11, 0)
    fx.insertDomainRecord('chat-home', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [handleEntry('ses_home_old', 10, 'created')],
      providerContextBoundary: { operationId: 'clear-home', afterFence: 10, clearedAt }
    })
    fx.insertSessionTotals('ses_home_old', { input: 900, output: 90, cacheRead: 9000 })
    fx.insertMessage('ses_home_old', t(9, 0), { input: 900, output: 90, cacheRead: 9000 })

    fx.insertDomainRecord('chat-handoff', ['ses_handoff'], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4-pro', effort: 'max' }
    })
    fx.insertSessionTotals('ses_handoff', { input: 300, output: 30, cacheRead: 700 })
    fx.insertMessage('ses_handoff', t(10, 5), { input: 100, output: 10, cacheRead: 200 })
    fx.insertMessage('ses_handoff', t(10, 6), { input: 200, output: 20, cacheRead: 500 })

    const usage = await readLocalUsage(fx.options(now))
    assert.equal(usage.chatTokens['chat-home'], undefined)
    assert.deepEqual(usage.chatRounds['chat-home'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: clearedAt
    })
    assert.equal(usage.chatTelemetryAvailable?.['chat-home'], true)
    assert.equal(usage.chatRounds['chat-handoff']?.total, 2)
    assert.equal(usage.chatRounds['chat-handoff']?.lastContext, 700)
    assert.equal(usage.chatRounds['chat-handoff']?.clean, undefined)
    assert.equal(usage.chatRounds['chat-handoff']?.contextBoundary, undefined)
    assert.deepEqual(usage.chatTokens['chat-handoff'], {
      input: 300,
      output: 30,
      reasoning: 0,
      cacheRead: 700,
      cacheWrite: 0
    })
  } finally {
    fx.cleanup()
  }
})

function agHandleEntry(nativeId: string, mintedAtFence: number) {
  return {
    linkId: `ag-link-${mintedAtFence}-${nativeId}`,
    handle: { transport: 'acp', agent: 'antigravity', nativeId },
    mintedAtFence,
    origin: 'created'
  }
}

function plannerRound(
  atMs: number,
  input: number,
  cacheRead: number,
  output: number,
  model = 'gemini-4-neon-high'
) {
  return {
    step_index: 1,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    status: 'DONE',
    created_at: new Date(atMs).toISOString(),
    model,
    input_tokens: input,
    cache_read_tokens: cacheRead,
    output_tokens: output
  }
}

const AG_NATIVE = '5b977d3c-3fbc-41e3-8ae2-fe3d7f504272'

test('antigravity: transcript local soma ctx=input+cache_read, totais ↑/↻/↓, cache miss e disponibilidade', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    fx.insertDomainRecord('chat-ag', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(AG_NATIVE, 7)]
    })
    fx.insertAntigravityTranscript('5e4e97750d4d6b84ff939c6d5b747b80', AG_NATIVE, [
      JSON.stringify({
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: new Date(t(10, 0)).toISOString(),
        content: 'quais itens estão pendentes?'
      }),
      plannerRound(t(10, 0), 27_251, 0, 621),
      plannerRound(t(10, 1), 3_148, 27_252, 317),
      plannerRound(t(10, 2), 90_000, 1_000, 200),
      plannerRound(t(10, 3), 600, 90_000, 250),
      '{broken'
    ])

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.sessionModels?.['chat-ag'], {
      provider: 'antigravity',
      model: 'gemini-4-neon'
    })
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag'], true)
    assert.deepEqual(usage.chatTokens['chat-ag'], {
      input: 120_999,
      output: 1_388,
      cacheRead: 118_252,
      cacheWrite: 0,
      reasoning: 0
    })
    const series = usage.chatRounds['chat-ag']
    assert.ok(series)
    assert.equal(series?.total, 4)
    assert.deepEqual(
      series?.rounds.map((round) => round.context),
      [27_251, 30_400, 91_000, 90_600]
    )
    assert.equal(series?.rounds[1]?.input, 3_148)
    assert.equal(series?.rounds[1]?.cacheRead, 27_252)
    assert.equal(series?.rounds[1]?.context, 3_148 + 27_252)
    assert.equal(series?.rounds[1]?.output, 317)
    assert.equal(series?.lastContext, 90_600)
    assert.equal(series?.medianContext, 60_500)
    assert.equal(series?.peakContext, 91_000)
    assert.equal(series?.peakRound, 3)
    assert.equal(series?.missCount, 1)
    assert.equal(series?.rounds[2]?.cacheMiss, true)
    assert.equal(series?.rounds[1]?.cacheMiss, undefined)
  } finally {
    fx.cleanup()
  }
})

test('antigravity: /clear respeita providerContextBoundary (Home limpo) e ausência de transcript cai em indisponível', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    const clearedAt = t(11, 0)
    fx.insertDomainRecord('chat-ag-clear', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(AG_NATIVE, 6)],
      providerContextBoundary: { operationId: 'clear-ag', afterFence: 5, clearedAt }
    })
    fx.insertAntigravityTranscript('hash-clear', AG_NATIVE, [
      plannerRound(t(9, 0), 40_000, 0, 500),
      plannerRound(t(10, 0), 2_000, 38_000, 300)
    ])

    const postNative = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    fx.insertDomainRecord('chat-ag-post', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-hydrogen' },
      providerHandleChain: [agHandleEntry(postNative, 8)],
      providerContextBoundary: { operationId: 'clear-ag-2', afterFence: 7, clearedAt: t(10, 30) }
    })
    fx.insertAntigravityTranscript('hash-post', postNative, [
      plannerRound(t(10, 0), 50_000, 0, 500),
      plannerRound(t(10, 40), 1_000, 49_000, 200),
      plannerRound(t(10, 50), 700, 50_000, 150)
    ])

    const missingNative = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    fx.insertDomainRecord('chat-ag-missing', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(missingNative, 9)]
    })

    // Pós-clear sem handle novo, mas com transcript pré-boundary legível: fonte disponível, 0 rodadas.
    const preOnlyNative = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    fx.insertDomainRecord('chat-ag-preonly', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(preOnlyNative, 10)],
      providerContextBoundary: { operationId: 'clear-ag-3', afterFence: 10, clearedAt: t(11, 30) }
    })
    fx.insertAntigravityTranscript('hash-preonly', preOnlyNative, [
      plannerRound(t(9, 0), 30_000, 0, 300)
    ])

    const usage = await readLocalUsage(fx.options(now))
    // Sessão pós-boundary sem rodadas válidas: Home limpo explícito (0 rodadas/0 ctx).
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-clear'], true)
    assert.equal(usage.chatTokens['chat-ag-clear'], undefined)
    assert.deepEqual(usage.chatRounds['chat-ag-clear'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: clearedAt
    })
    // Só as rodadas posteriores ao clearedAt entram no card (sem herdar nada do pré-clear).
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-post'], true)
    assert.equal(usage.chatRounds['chat-ag-post']?.total, 2)
    assert.equal(usage.chatRounds['chat-ag-post']?.clean, undefined)
    assert.equal(usage.chatRounds['chat-ag-post']?.contextBoundary, true)
    assert.equal(usage.chatRounds['chat-ag-post']?.clearedAtMs, t(10, 30))
    assert.deepEqual(
      usage.chatRounds['chat-ag-post']?.rounds.map((round) => round.context),
      [50_000, 50_700]
    )
    assert.deepEqual(usage.chatTokens['chat-ag-post'], {
      input: 1_700,
      output: 350,
      cacheRead: 99_000,
      cacheWrite: 0,
      reasoning: 0
    })
    // Sem transcript.jsonl e sem boundary: única condição para "sem telemetria local".
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-missing'], false)
    assert.equal(usage.chatTokens['chat-ag-missing'], undefined)
    assert.equal(usage.chatRounds['chat-ag-missing'], undefined)
    // Boundary com handle antigo no preBoundary e transcript existente: Home limpo, 0 rodadas.
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-preonly'], true)
    assert.deepEqual(usage.chatRounds['chat-ag-preonly'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: t(11, 30)
    })
  } finally {
    fx.cleanup()
  }
})

test('antigravity: recorte por janela em worker e chat principal filtra created_at (UTC) sem falsos positivos', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    const workerNative = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const creatorNative = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    fx.insertDomainRecord('chat-ag-worker', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(workerNative, 1)]
    })
    fx.insertAntigravityTranscript('hash-worker', workerNative, [
      plannerRound(t(10, 0), 9_000, 0, 90),
      plannerRound(t(10, 10), 100, 10_000, 10),
      plannerRound(t(10, 20), 200, 20_000, 20),
      plannerRound(t(11, 0), 300, 30_000, 30)
    ])
    fx.insertDomainRecord('chat-ag-creator', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(creatorNative, 2)]
    })
    fx.insertAntigravityTranscript('hash-creator', creatorNative, [
      plannerRound(t(10, 0), 5_000, 0, 50),
      plannerRound(t(10, 20), 400, 40_000, 40),
      plannerRound(t(10, 40), 500, 50_000, 50),
      plannerRound(t(11, 0), 6_000, 0, 60)
    ])
    fx.insertItem({
      uid: 'item-ag-1',
      number: 1,
      ownerBotId: 'bot-ag',
      chatId: 'chat-ag-worker',
      status: 'done',
      createdAt: t(10, 15),
      closedAt: t(10, 50)
    })
    fx.insertContext({
      id: 'ctx-ag-1',
      assignee: 'chat-ag-worker',
      creator: 'chat-ag-creator',
      dispatchedAt: new Date(t(10, 5)).toISOString(),
      completedAt: new Date(t(10, 25)).toISOString(),
      originRef: 'bot-item:item-ag-1'
    })
    fx.insertContext({
      id: 'ctx-ag-2',
      assignee: 'chat-ag-worker',
      creator: 'chat-ag-creator',
      dispatchedAt: new Date(t(10, 30)).toISOString(),
      completedAt: new Date(t(10, 55)).toISOString(),
      originRef: 'bot-item:item-ag-1'
    })

    const usage = await readLocalUsage(fx.options(now))
    const first = usage.dispatches['ctx-ag-1']
    assert.deepEqual(
      first?.rounds?.rounds.map((round) => round.context),
      [10_100, 20_200]
    )
    assert.equal(first?.rounds?.total, 2)
    assert.deepEqual(first?.tokens, {
      input: 300,
      output: 30,
      cacheRead: 30_000,
      cacheWrite: 0,
      reasoning: 0
    })
    const second = usage.dispatches['ctx-ag-2']
    assert.deepEqual(
      second?.rounds?.rounds.map((round) => round.context),
      [30_300]
    )
    assert.equal(second?.rounds?.total, 1)

    const item = usage.itemsByUid['item-ag-1']
    assert.deepEqual(item?.principal?.tokens, {
      input: 900,
      output: 90,
      cacheRead: 90_000,
      cacheWrite: 0,
      reasoning: 0
    })
    // Rodadas do chat principal Antigravity recortadas pela janela do item.
    assert.equal(item?.principal?.rounds?.total, 2)
    assert.deepEqual(
      item?.principal?.rounds?.rounds.map((round) => round.context),
      [40_400, 50_500]
    )
    assert.equal(item?.principal?.rounds?.medianContext, 45_450)
    assert.equal(item?.principal?.rounds?.peakContext, 50_500)
    assert.equal(item?.principal?.rounds?.peakRound, 2)
    assert.equal(item?.principal?.rounds?.lastContext, 50_500)
    assert.equal(item?.tokens?.input, 300 + 300 + 900)
    assert.equal(item?.tokens?.output, 30 + 30 + 90)
    assert.equal(item?.tokens?.cacheRead, 30_000 + 30_000 + 90_000)
  } finally {
    fx.cleanup()
  }
})

test('OpenCode não regride ao lado de sessões Antigravity', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    fx.insertDomainRecord('chat-oc', ['ses_oc'], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' }
    })
    fx.insertSessionTotals('ses_oc', { input: 300, output: 30, cacheRead: 700 })
    fx.insertMessage('ses_oc', t(10, 0), { input: 300, output: 30, cacheRead: 700 })
    fx.insertDomainRecord('chat-ag', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(AG_NATIVE, 1)]
    })
    fx.insertAntigravityTranscript('hash-ag', AG_NATIVE, [
      plannerRound(t(10, 0), 1_000, 9_000, 100)
    ])

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-oc'], {
      input: 300,
      output: 30,
      reasoning: 0,
      cacheRead: 700,
      cacheWrite: 0
    })
    assert.equal(usage.chatRounds['chat-oc']?.lastContext, 1_000)
    assert.equal(usage.chatTelemetryAvailable?.['chat-oc'], undefined)
    assert.deepEqual(usage.chatTokens['chat-ag'], {
      input: 1_000,
      output: 100,
      cacheRead: 9_000,
      cacheWrite: 0,
      reasoning: 0
    })
    assert.equal(usage.chatRounds['chat-ag']?.lastContext, 10_000)
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag'], true)
  } finally {
    fx.cleanup()
  }
})

test('item #115: msg_<id> -> handoff -> workers delegados soma tokens sem duplicação', async () => {
  const fx = createFixture()
  try {
    const OWNER_CHAT = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
    const DEV_CHAT = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
    const VAL_CHAT = 'db9aaa6a-8663-493c-aff2-57756c777f8e'
    const OTHER_CHAT = '11111111-2222-4333-8444-555555555555'
    const DEV_SESSION = 'ffdcea99-8775-43b3-819e-64626c4749dc'
    const VAL_SESSION = '99999999-8888-4777-8666-555555555555'
    const OTHER_SESSION = '00000000-1111-4222-8333-444444444444'
    const created = t(1, 0)
    const closed = t(3, 0)
    fx.insertItem({
      uid: 'item-115',
      number: 115,
      ownerBotId: 'bot-lead',
      chatId: OWNER_CHAT,
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertItemEvent('item-115', 'commented', {
      text: `Orca-Dev (msg_handoff_1) e Validador (msg_sub); msg_handoff_1 repetido; referência solta a worker de outro item ctx_outro.`
    })
    fx.insertItemEvent('item-115', 'status', {
      note: 'Aguardando Orca-Dev (msg_handoff_1) concluir.'
    })
    fx.insertMessageRecord({
      id: 'msg_handoff_1',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${DEV_CHAT}`,
      subject: 'Implementar telemetria',
      createdAt: '2026-12-18 01:10:00'
    })
    fx.insertMessageRecord({
      id: 'msg_sub',
      fromHandle: `orca_session_id:${DEV_CHAT}`,
      toHandle: `orca_session_id:${VAL_CHAT}`,
      subject: 'Validar PR',
      type: 'handoff',
      createdAt: '2026-12-18 01:40:00'
    })
    fx.insertMessageRecord({
      id: 'msg_nao_ligada_ignorada',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${OTHER_CHAT}`,
      subject: 'Outro handoff',
      createdAt: '2026-12-18 00:05:00'
    })
    // worker_dock_delegations guarda o último msg do par; o msg explícito do item
    // (msg_handoff_1) resolve pelo fallback da tabela `messages`.
    fx.insertDelegation(OWNER_CHAT, DEV_CHAT, 'msg_newer_do_par', t(2, 30))
    fx.insertDelegation(DEV_CHAT, VAL_CHAT, 'msg_sub', t(2, 10))
    fx.insertDelegation(OWNER_CHAT, OTHER_CHAT, 'msg_nao_ligada_ignorada', t(0, 5))
    fx.insertTask('task-ctx_47c6d9e7bae6', 'Telemetria no cockpit')
    fx.insertTask('task-ctx_valworker', 'Validar PR')
    fx.insertContext({
      id: 'ctx_47c6d9e7bae6',
      taskId: 'task-ctx_47c6d9e7bae6',
      assignee: DEV_SESSION,
      creator: DEV_CHAT,
      dispatchedAt: '2026-12-18 01:10:30',
      completedAt: '2026-12-18T01:30:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDockFact('ctx_47c6d9e7bae6', 'succeeded', 'opencode-go/deepseek-v4.1-flash#high')
    fx.insertPresence('ctx_47c6d9e7bae6', 'working')
    fx.insertContext({
      id: 'ctx_valworker',
      taskId: 'task-ctx_valworker',
      assignee: VAL_SESSION,
      creator: VAL_CHAT,
      dispatchedAt: '2026-12-18 01:40:30',
      completedAt: '2026-12-18T01:50:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDockFact('ctx_valworker', 'succeeded', 'opencode-go/deepseek-v4.1-flash')
    fx.insertPresence('ctx_valworker', 'gone')
    fx.insertContext({
      id: 'ctx_outro',
      assignee: OTHER_SESSION,
      creator: OTHER_CHAT,
      dispatchedAt: '2026-12-18 00:30:00',
      completedAt: '2026-12-18T00:40:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord(OWNER_CHAT, ['ses_owner'])
    fx.insertDomainRecord(DEV_CHAT, ['ses_devhandoff'], {
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' }
    })
    fx.insertDomainRecord(VAL_CHAT, ['ses_valhandoff'], {
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' }
    })
    fx.insertDomainRecord(DEV_SESSION, ['ses_worker47'])
    fx.insertDomainRecord(VAL_SESSION, ['ses_valworker'])
    fx.insertDomainRecord(OTHER_CHAT, ['ses_other'])
    fx.insertDomainRecord(OTHER_SESSION, ['ses_other_worker'])
    fx.insertMessage('ses_owner', t(0, 59, 59), { input: 999, output: 999 })
    fx.insertMessage('ses_owner', t(1, 30), { input: 100, output: 10, cacheRead: 1000 })
    fx.insertMessage('ses_devhandoff', t(1, 15), { input: 200, output: 20 })
    fx.insertMessage('ses_devhandoff', t(2, 0), { input: 30, output: 3 })
    fx.insertMessage('ses_valhandoff', t(1, 45), { input: 40, output: 4 })
    fx.insertMessage('ses_worker47', t(1, 10, 29), { input: 999, output: 999 })
    fx.insertMessage('ses_worker47', t(1, 11), { input: 50, output: 5 })
    fx.insertMessage('ses_valworker', t(1, 41), { input: 60, output: 6 })
    fx.insertMessage('ses_other', t(0, 10), { input: 700, output: 70 })
    fx.insertMessage('ses_other_worker', t(0, 31), { input: 800, output: 80 })

    const usage = await readLocalUsage(fx.options(closed + 60_000))
    const item = usage.itemsByKey['bot-lead#115']
    assert.ok(item)
    assert.deepEqual(item?.dispatchIds, ['ctx_47c6d9e7bae6', 'ctx_valworker'])
    assert.equal(item?.principal?.chatId, OWNER_CHAT)
    assert.deepEqual(item?.principal?.tokens, {
      input: 100,
      output: 10,
      reasoning: 0,
      cacheRead: 1000,
      cacheWrite: 0
    })

    const devDispatch = usage.dispatches['ctx_47c6d9e7bae6']
    assert.equal(devDispatch?.model, 'opencode-go/deepseek-v4.1-flash')
    assert.equal(devDispatch?.effort, 'high')
    assert.equal(devDispatch?.dockState, 'succeeded')
    assert.equal(devDispatch?.presence, 'working')
    assert.equal(devDispatch?.taskTitle, 'Telemetria no cockpit')
    assert.deepEqual(devDispatch?.tokens, {
      input: 50,
      output: 5,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(devDispatch?.tokensPartial, undefined)

    const delegated = item?.delegatedSessions ?? []
    assert.deepEqual(
      delegated.map((session) => [session.sessionId, session.depth, session.messageId]),
      [
        [DEV_CHAT, 1, 'msg_handoff_1'],
        [VAL_CHAT, 2, 'msg_sub']
      ]
    )
    assert.equal(delegated[0]?.model, 'opencode-go/deepseek-v4.1-flash')
    assert.equal(delegated[0]?.effort, 'high')
    assert.equal(delegated[0]?.modelLabel, 'OpenCode Go → deepseek-v4.1-flash')
    assert.equal(delegated[0]?.subject, 'Implementar telemetria')
    assert.equal(delegated[0]?.chatId, DEV_CHAT)
    assert.equal(delegated[0]?.handoffMessageId, 'msg_handoff_1')
    assert.deepEqual(delegated[0]?.tokens, {
      input: 230,
      output: 23,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(delegated[0]?.rounds?.total, 2)
    assert.deepEqual(
      delegated[0]?.rounds?.rounds.map((round) => round.context),
      [200, 30]
    )
    assert.equal(delegated[0]?.rounds?.medianContext, 115)
    assert.equal(delegated[0]?.rounds?.peakContext, 200)
    assert.equal(delegated[0]?.rounds?.lastContext, 30)
    assert.deepEqual(delegated[0]?.workerDispatchIds, ['ctx_47c6d9e7bae6'])
    assert.equal(delegated[1]?.effort, 'max')
    assert.deepEqual(delegated[1]?.tokens, {
      input: 40,
      output: 4,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(delegated[1]?.rounds?.total, 1)
    assert.equal(delegated[1]?.rounds?.lastContext, 40)
    assert.deepEqual(delegated[1]?.workerDispatchIds, ['ctx_valworker'])

    // O filtro de chats dos cards (ex.: chatIds: [] no histórico de finalizados) não
    // suprime as rodadas do chat principal nem as das sessões de handoff do item.
    const filteredUsage = await readLocalUsage({
      ...fx.options(closed + 60_000),
      chatIds: []
    })
    const filteredItem = filteredUsage.itemsByKey['bot-lead#115']
    assert.equal(filteredItem?.principal?.rounds?.total, 1)
    assert.equal(filteredItem?.delegatedSessions?.[0]?.rounds?.total, 2)
    assert.equal(filteredItem?.delegatedSessions?.[1]?.rounds?.total, 1)
    assert.equal(delegated.some((session) => session.sessionId === OTHER_CHAT), false)

    // Total = dono (100/10/1000) + handoffs (230/23 + 40/4) + workers (50/5 + 60/6).
    assert.deepEqual(item?.tokens, {
      input: 480,
      output: 48,
      reasoning: 0,
      cacheRead: 1000,
      cacheWrite: 0
    })
    assert.equal(item?.tokensPartial, undefined)
    // Dispatch não vinculado ao item não é somado nem tocado.
    assert.equal(item?.dispatchIds?.includes('ctx_outro'), false)
    assert.equal(usage.dispatches['ctx_outro']?.tokens?.input, 800)
  } finally {
    fx.cleanup()
  }
})

test('Item 176: 2º salto (Validador/Auditor) entra em delegatedSessions na janela do item mesmo sem msg explícita', async () => {
  const fx = createFixture()
  try {
    const OWNER_CHAT = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
    const DEV_CHAT = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
    const VAL_CHAT = 'db9aaa6a-8663-493c-aff2-57756c777f8e'
    const OTHER_CHAT = '11111111-2222-4333-8444-555555555555'
    const DEV_SESSION = 'ffdcea99-8775-43b3-819e-64626c4749dc'
    const VAL_SESSION = '99999999-8888-4777-8666-555555555555'
    const OTHER_SESSION = '00000000-1111-4222-8333-444444444444'
    const created = t(1, 0)
    const closed = t(3, 0)
    fx.insertItem({
      uid: 'item-176',
      number: 176,
      ownerBotId: 'bot-lead',
      chatId: OWNER_CHAT,
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertItemEvent('item-176', 'commented', {
      text: 'Orca-Dev (msg_root) iniciou a entrega.'
    })
    fx.insertMessageRecord({
      id: 'msg_root',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${DEV_CHAT}`,
      subject: 'Implementar item 176',
      createdAt: '2026-12-18 01:10:00'
    })
    fx.insertMessageRecord({
      id: 'msg_val',
      fromHandle: `orca_session_id:${DEV_CHAT}`,
      toHandle: `orca_session_id:${VAL_CHAT}`,
      subject: 'Validar entrega R1',
      type: 'question',
      createdAt: '2026-12-18 01:40:00'
    })
    fx.insertMessageRecord({
      id: 'msg_old',
      fromHandle: `orca_session_id:${DEV_CHAT}`,
      toHandle: `orca_session_id:${OTHER_CHAT}`,
      subject: 'Handoff de outro item antigo',
      type: 'handoff',
      createdAt: '2026-12-18 00:10:00'
    })
    fx.insertDelegation(OWNER_CHAT, DEV_CHAT, 'msg_root', t(1, 10))
    fx.insertDelegation(DEV_CHAT, OTHER_CHAT, 'msg_old', t(0, 30))
    fx.insertContext({
      id: 'ctx_176_dev',
      assignee: DEV_SESSION,
      creator: DEV_CHAT,
      dispatchedAt: '2026-12-18 01:10:30',
      completedAt: '2026-12-18T01:30:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_176_val',
      assignee: VAL_SESSION,
      creator: VAL_CHAT,
      dispatchedAt: '2026-12-18 01:40:30',
      completedAt: '2026-12-18T01:50:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_176_old',
      assignee: OTHER_SESSION,
      creator: OTHER_CHAT,
      dispatchedAt: '2026-12-18 00:30:00',
      completedAt: '2026-12-18T00:40:00.000Z',
      status: 'completed',
      workerState: 'succeeded'
    })

    const usage = await readLocalUsage(fx.options(closed + 60_000))
    const item = usage.itemsByKey['bot-lead#176']
    assert.ok(item)
    assert.deepEqual(
      (item?.delegatedSessions ?? []).map((session) => [
        session.sessionId,
        session.depth,
        session.messageId,
        session.sourceSessionId,
        session.parentSessionId,
        session.createdAtMs,
        session.workerDispatchIds
      ]),
      [
        [DEV_CHAT, 1, 'msg_root', OWNER_CHAT, OWNER_CHAT, t(1, 10), ['ctx_176_dev']],
        [VAL_CHAT, 2, 'msg_val', DEV_CHAT, DEV_CHAT, t(1, 40), ['ctx_176_val']]
      ]
    )
    assert.equal(
      (item?.delegatedSessions ?? []).some((session) => session.sessionId === OTHER_CHAT),
      false,
      'handoff fora da janela do item não pode entrar'
    )
    assert.equal(item?.dispatchIds?.includes('ctx_176_old'), false)
  } finally {
    fx.cleanup()
  }
})

test('leitura local degrada sem quebrar quando tabelas de delegação não existem', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const closed = t(2, 0)
    fx.insertItem({
      uid: 'item-old',
      number: 12,
      ownerBotId: 'bot-a',
      chatId: 'chat-main',
      status: 'done',
      createdAt: created,
      closedAt: closed
    })
    fx.insertContext({
      id: 'ctx_w1',
      assignee: 'sess-worker',
      creator: 'chat-main',
      dispatchedAt: '2026-12-18 01:10:00',
      completedAt: '2026-12-18T01:20:00.000Z',
      status: 'completed',
      originRef: 'bot-item:item-old',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord('sess-worker', ['ses_worker'])
    fx.insertDomainRecord('chat-main', ['ses_main'])
    fx.insertMessage('ses_worker', t(1, 15), { input: 10, output: 1 })
    fx.dropDelegationTables()
    const usage = await readLocalUsage(fx.options(closed + 60_000))
    assert.deepEqual(usage.itemsByUid['item-old']?.dispatchIds, ['ctx_w1'])
    assert.equal(usage.itemsByUid['item-old']?.tokens?.input, 10)
  } finally {
    fx.cleanup()
  }
})

test('OpenCode: providerHandleChain vazio ou ausente é sessão virgem limpa (0 rodadas/0 contexto)', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    fx.insertDomainRecord('chat-virgin', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: []
    })
    fx.insertDomainRecord('chat-virgin-absent', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/glm-5.3' },
      providerHandleChain: undefined
    })

    const usage = await readLocalUsage(fx.options(now))
    for (const chatId of ['chat-virgin', 'chat-virgin-absent']) {
      assert.equal(usage.chatTelemetryAvailable?.[chatId], true)
      assert.equal(usage.chatTokens[chatId], undefined)
      assert.deepEqual(usage.chatRounds[chatId], {
        rounds: [],
        total: 0,
        medianContext: 0,
        peakContext: 0,
        peakRound: 0,
        lastContext: 0,
        missCount: 0,
        clean: true
      })
    }
    assert.deepEqual(usage.sessionModels?.['chat-virgin'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high'
    })
    assert.deepEqual(usage.sessionModels?.['chat-virgin-absent'], {
      provider: 'opencode',
      model: 'opencode-go/glm-5.3'
    })
  } finally {
    fx.cleanup()
  }
})

test('OpenCode: pós-/clear sem afterFence lê clearedAt e marca Home limpa preservando o modelo', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(12, 0)
    fx.insertDomainRecord('chat-cleared', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' },
      providerHandleChain: [],
      providerContextBoundary: { operationId: 'clear-no-fence', clearedAt }
    })

    const usage = await readLocalUsage(fx.options(now))
    assert.equal(usage.chatTelemetryAvailable?.['chat-cleared'], true)
    assert.equal(usage.chatTokens['chat-cleared'], undefined)
    assert.deepEqual(usage.chatRounds['chat-cleared'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: clearedAt
    })
    assert.deepEqual(usage.sessionModels?.['chat-cleared'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'max'
    })
  } finally {
    fx.cleanup()
  }
})

test('OpenCode: pós-/clear com novas rodadas mede só o pós-clear e não herda cache miss antigo', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(12, 0)
    fx.insertDomainRecord('chat-home', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [
        handleEntry('ses_old', 10, 'created'),
        handleEntry('ses_new', 11, 'created')
      ],
      providerContextBoundary: { operationId: 'clear-new-rounds', afterFence: 10, clearedAt }
    })
    // Pré-clear teria cache miss se fosse herdado (2ª rodada reenvia contexto como entrada nova).
    fx.insertSessionTotals('ses_old', { input: 90_000, output: 500, cacheRead: 20_000 })
    fx.insertMessage('ses_old', t(9, 0), { input: 300, output: 30, cacheRead: 90_000 })
    fx.insertMessage('ses_old', t(9, 30), { input: 80_000, output: 50, cacheRead: 500 })
    // Pós-clear: novas rodadas normais, sem cache miss residual.
    fx.insertSessionTotals('ses_new', { input: 300, output: 30, cacheRead: 300 })
    fx.insertMessage('ses_new', t(10, 1), { input: 100, output: 10, cacheRead: 0 })
    fx.insertMessage('ses_new', t(10, 2), { input: 200, output: 20, cacheRead: 300 })

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-home'], {
      input: 300,
      output: 30,
      reasoning: 0,
      cacheRead: 300,
      cacheWrite: 0
    })
    const series = usage.chatRounds['chat-home']
    assert.ok(series)
    assert.equal(series?.clean, undefined)
    assert.equal(series?.contextBoundary, true)
    assert.equal(series?.clearedAtMs, clearedAt)
    assert.equal(series?.total, 2)
    assert.equal(series?.missCount, 0)
    assert.deepEqual(
      series?.rounds.map((round) => round.context),
      [100, 500]
    )
    assert.equal(series?.rounds.some((round) => round.cacheMiss === true), false)
  } finally {
    fx.cleanup()
  }
})

test('antigravity: providerHandleChain vazio/ausente + clearedAt marca Home limpa com clearedAtMs', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    const clearedEmpty = t(10, 0)
    const clearedAbsent = t(11, 0)
    fx.insertDomainRecord('chat-ag-empty', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [],
      providerContextBoundary: { operationId: 'clear-empty', clearedAt: clearedEmpty }
    })
    fx.insertDomainRecord('chat-ag-absent', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-hydrogen' },
      providerHandleChain: undefined,
      providerContextBoundary: {
        operationId: 'clear-absent',
        afterFence: 4,
        clearedAt: clearedAbsent
      }
    })

    const usage = await readLocalUsage(fx.options(now))
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-empty'], true)
    assert.equal(usage.chatTokens['chat-ag-empty'], undefined)
    assert.deepEqual(usage.chatRounds['chat-ag-empty'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: clearedEmpty
    })
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-absent'], true)
    assert.equal(usage.chatTokens['chat-ag-absent'], undefined)
    assert.deepEqual(usage.chatRounds['chat-ag-absent'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: clearedAbsent
    })
    assert.deepEqual(usage.sessionModels?.['chat-ag-empty'], {
      provider: 'antigravity',
      model: 'gemini-4-neon'
    })
    assert.deepEqual(usage.sessionModels?.['chat-ag-absent'], {
      provider: 'antigravity',
      model: 'gemini-4-hydrogen'
    })
  } finally {
    fx.cleanup()
  }
})

test('Item 178: item aberto waiting com handoff ativo para Orca-Dev mantém principal no dono, cadeia real, custo e live', async () => {
  const fx = createFixture()
  try {
    const OWNER_CHAT = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
    const DEV_CHAT = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
    const DEV_SESSION = 'ffdcea99-8775-43b3-819e-64626c4749dc'
    const created = t(1, 0)
    const now = t(3, 0)
    fx.insertItem({
      uid: 'item-178-open',
      number: 178,
      ownerBotId: 'bot-team-lead',
      chatId: OWNER_CHAT,
      status: 'waiting',
      createdAt: created,
      closedAt: null
    })
    fx.insertItemEvent('item-178-open', 'commented', {
      text: 'Handoff ativo para Orca-Dev (msg_handoff_open).'
    })
    fx.insertItemLink('item-178-open', 'dispatch', 'ctx_devwork')
    fx.insertMessageRecord({
      id: 'msg_handoff_open',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${DEV_CHAT}`,
      subject: 'Implementar item 178',
      createdAt: '2026-12-18 01:02:00'
    })
    fx.insertDelegation(OWNER_CHAT, DEV_CHAT, 'msg_handoff_open', t(1, 2))
    // Worker direto ligado ao item cujo criador é o bot delegado (não o dono).
    fx.insertContext({
      id: 'ctx_devwork',
      assignee: DEV_SESSION,
      creator: DEV_CHAT,
      dispatchedAt: '2026-12-18 01:03:00',
      completedAt: null,
      status: 'dispatched',
      workerState: 'ready'
    })
    fx.insertDomainRecord(OWNER_CHAT, ['ses_owner'])
    fx.insertDomainRecord(DEV_CHAT, ['ses_devhandoff'], {
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' }
    })
    fx.insertDomainRecord(DEV_SESSION, ['ses_worker178'])
    fx.insertMessage('ses_owner', t(1, 30), { input: 100, output: 10, cost: 0.1 })
    fx.insertMessage('ses_devhandoff', t(1, 10), { input: 200, output: 20, cost: 0.2 })
    fx.insertMessage('ses_devhandoff', t(2, 0), { input: 30, output: 3 })
    fx.insertMessage('ses_worker178', t(1, 5), { input: 50, output: 5, cost: 0.04 })

    const usage = await readLocalUsage(fx.options(now))
    const item = usage.itemsByKey['bot-team-lead#178']
    assert.ok(item)
    const delegated = item?.delegatedSessions ?? []
    assert.deepEqual(
      delegated.map((session) => [session.sessionId, session.depth]),
      [[DEV_CHAT, 1]]
    )
    // O chat do bot delegado nunca vira principal do dono, mesmo sendo mais recente.
    assert.equal(item?.principal?.chatId, OWNER_CHAT)
    assert.deepEqual(item?.principal?.tokens, {
      input: 100,
      output: 10,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0.1
    })
    // Custo real agregado: dono 0,10 + handoff 0,20 + worker 0,04.
    assert.equal(item?.tokens?.cost, 0.34)
    assert.equal(formatCostUsdApprox(item?.tokens?.cost), '~$0,34')
    assert.equal(item?.tokensPartial, undefined)
    assert.equal(itemTelemetryState(item), 'live')

    const participants = resolveItemParticipants(
      {
        ownerBotId: 'bot-team-lead',
        ownerBotName: 'Team Lead',
        chatId: OWNER_CHAT,
        usage: item
      },
      [
        { id: 'bot-team-lead', name: 'Team Lead', folder: 'team-lead' },
        { id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev' }
      ],
      { [DEV_CHAT]: { botId: 'bot-dev', botName: 'Orca-Dev' } }
    )
    assert.deepEqual(
      participants.map((participant) => [participant.botId, participant.botName]),
      [
        ['bot-team-lead', 'Team Lead'],
        ['bot-dev', 'Orca-Dev']
      ]
    )
    assert.equal(participants[0]?.chatId, OWNER_CHAT)
    assert.equal(participants[1]?.sessionId, DEV_CHAT)
  } finally {
    fx.cleanup()
  }
})

test('Item 178: item aberto com 2º salto mantém cadeia ordenada e principal no dono', async () => {
  const fx = createFixture()
  try {
    const OWNER_CHAT = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
    const DEV_CHAT = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
    const VAL_CHAT = 'db9aaa6a-8663-493c-aff2-57756c777f8e'
    const created = t(1, 0)
    const now = t(3, 0)
    fx.insertItem({
      uid: 'item-178-hop2',
      number: 179,
      ownerBotId: 'bot-team-lead',
      chatId: OWNER_CHAT,
      status: 'in-progress',
      createdAt: created,
      closedAt: null
    })
    fx.insertItemEvent('item-178-hop2', 'commented', {
      text: 'Orca-Dev (msg_root_open) iniciou; Validador em msg_val_open.'
    })
    fx.insertMessageRecord({
      id: 'msg_root_open',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${DEV_CHAT}`,
      subject: 'Implementar',
      createdAt: '2026-12-18 01:02:00'
    })
    fx.insertMessageRecord({
      id: 'msg_val_open',
      fromHandle: `orca_session_id:${DEV_CHAT}`,
      toHandle: `orca_session_id:${VAL_CHAT}`,
      subject: 'Validar R1',
      type: 'handoff',
      createdAt: '2026-12-18 01:40:00'
    })
    fx.insertDelegation(OWNER_CHAT, DEV_CHAT, 'msg_root_open', t(1, 2))
    fx.insertDomainRecord(OWNER_CHAT, ['ses_owner'])
    fx.insertDomainRecord(DEV_CHAT, ['ses_dev'])
    fx.insertMessage('ses_owner', t(1, 10), { input: 10, output: 1 })
    fx.insertMessage('ses_dev', t(1, 20), { input: 20, output: 2 })

    const usage = await readLocalUsage(fx.options(now))
    const item = usage.itemsByKey['bot-team-lead#179']
    assert.ok(item)
    assert.deepEqual(
      (item?.delegatedSessions ?? []).map((session) => [session.sessionId, session.depth]),
      [
        [DEV_CHAT, 1],
        [VAL_CHAT, 2]
      ]
    )
    assert.equal(item?.principal?.chatId, OWNER_CHAT)
    assert.equal(item?.executionStartedAtMs, t(1, 2))

    const participants = resolveItemParticipants(
      {
        ownerBotId: 'bot-team-lead',
        ownerBotName: 'Team Lead',
        chatId: OWNER_CHAT,
        usage: item
      },
      [
        { id: 'bot-team-lead', name: 'Team Lead', folder: 'team-lead' },
        { id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev' },
        { id: 'bot-validador', name: 'Validador Entregas', folder: 'validador-entregas' }
      ],
      {
        [DEV_CHAT]: { botId: 'bot-dev', botName: 'Orca-Dev' },
        [VAL_CHAT]: { botId: 'bot-validador', botName: 'Validador Entregas' }
      }
    )
    assert.deepEqual(
      participants.map((participant) => participant.botName),
      ['Team Lead', 'Orca-Dev', 'Validador Entregas']
    )
  } finally {
    fx.cleanup()
  }
})

test('Item 178: fila irrelevante zera queueWaitMs e executionStartedAtMs nunca antecede createdAtMs', async () => {
  const fx = createFixture()
  try {
    const created = t(1, 0)
    const now = t(3, 0)
    fx.insertItem({
      uid: 'item-180-a',
      number: 180,
      ownerBotId: 'bot-lead',
      chatId: 'chat-180-a',
      status: 'in-progress',
      createdAt: created,
      closedAt: null
    })
    fx.insertContext({
      id: 'ctx_180a',
      assignee: 'sess-180a',
      creator: 'chat-180-a',
      dispatchedAt: '2026-12-18 01:00:10',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-180-a'
    })
    fx.insertItem({
      uid: 'item-180-b',
      number: 181,
      ownerBotId: 'bot-lead',
      chatId: 'chat-180-b',
      status: 'waiting',
      createdAt: created,
      closedAt: null
    })
    fx.insertContext({
      id: 'ctx_180b',
      assignee: 'sess-180b',
      creator: 'chat-180-b',
      dispatchedAt: '2026-12-18 01:02:00',
      completedAt: null,
      status: 'dispatched',
      originRef: 'bot-item:item-180-b'
    })
    fx.insertItem({
      uid: 'item-180-c',
      number: 182,
      ownerBotId: 'bot-lead',
      chatId: 'chat-180-c',
      status: 'waiting',
      createdAt: created,
      closedAt: null
    })
    fx.insertItemEvent('item-180-c', 'commented', {
      text: 'Handoff anterior registrado em msg_before_created.'
    })
    fx.insertMessageRecord({
      id: 'msg_before_created',
      fromHandle: 'orca_session_id:11111111-1111-4111-8111-111111111111',
      toHandle: 'orca_session_id:22222222-2222-4222-8222-222222222222',
      subject: 'Handoff anterior',
      createdAt: '2026-12-18 00:59:00'
    })

    const usage = await readLocalUsage(fx.options(now))
    const a = usage.itemsByKey['bot-lead#180']
    assert.equal(a?.executionStartedAtMs, t(1, 0, 10))
    assert.equal(itemQueueWaitMs(a), 0)
    assert.equal(itemQueueWaitMs(a, 0), 10_000)
    assert.equal(itemExecutionElapsedMs(a, now), now - t(1, 0, 10))

    const b = usage.itemsByKey['bot-lead#181']
    assert.equal(b?.executionStartedAtMs, t(1, 2))
    assert.equal(itemQueueWaitMs(b), 120_000)
    assert.equal(itemQueueWaitMs(b, 0), 120_000)

    const c = usage.itemsByKey['bot-lead#182']
    assert.equal(itemExecutionStartedAtMs(c), created)
    assert.equal(itemQueueWaitMs(c, 0), 0)
  } finally {
    fx.cleanup()
  }
})

test('Item 178: participante esperado sem telemetria mantém partial real', async () => {
  const fx = createFixture()
  try {
    const OWNER_CHAT = '28c735de-83bd-47a0-b3aa-cf77d2bc1f7c'
    const DEV_CHAT = 'af7463c1-75ef-4e9f-9316-68f1a636da00'
    fx.insertItem({
      uid: 'item-178-partial',
      number: 183,
      ownerBotId: 'bot-team-lead',
      chatId: OWNER_CHAT,
      status: 'waiting',
      createdAt: t(1, 0),
      closedAt: null
    })
    fx.insertItemEvent('item-178-partial', 'commented', {
      text: 'Aguardando Orca-Dev (msg_handoff_partial).'
    })
    fx.insertMessageRecord({
      id: 'msg_handoff_partial',
      fromHandle: `orca_session_id:${OWNER_CHAT}`,
      toHandle: `orca_session_id:${DEV_CHAT}`,
      subject: 'Delegar',
      createdAt: '2026-12-18 01:02:00'
    })
    fx.insertDelegation(OWNER_CHAT, DEV_CHAT, 'msg_handoff_partial', t(1, 2))
    fx.insertDomainRecord(OWNER_CHAT, ['ses_owner'])
    fx.insertMessage('ses_owner', t(1, 10), { input: 10, output: 1 })

    const usage = await readLocalUsage(fx.options(t(3, 0)))
    const item = usage.itemsByKey['bot-team-lead#183']
    assert.ok(item)
    assert.equal((item?.delegatedSessions ?? []).length, 1)
    assert.equal(item?.tokensPartial, true)
    assert.equal(itemTelemetryState(item), 'partial')
  } finally {
    fx.cleanup()
  }
})

test('resolveLocalUsagePaths respeita override de diretórios e arquivos', () => {
  const paths = resolveLocalUsagePaths({
    homedir: '/home/teste',
    platform: 'linux',
    env: {},
    orcaDataDir: '/tmp/orca-data',
    opencodeDbPath: '/tmp/opencode/opencode.db'
  })
  assert.equal(paths.orchestrationDb, path.join('/tmp/orca-data', 'orchestration.db'))
  assert.equal(paths.botItemsDb, path.join('/tmp/orca-data', 'bot-items.sqlite'))
  assert.equal(paths.agentSessionDomainDb, path.join('/tmp/orca-data', 'agent-session-domain.db'))
  assert.equal(paths.opencodeDb, '/tmp/opencode/opencode.db')
})

test('cache incremental OpenCode: watermark por sessao e getCachedOpenCodeMessageId por roundIndex', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const now = t(4, 0)
    fx.insertDomainRecord('chat-cache-168', ['ses_cache_168'])
    fx.insertSessionTotals('ses_cache_168', { input: 35, output: 9 })
    fx.insertMessage(
      'ses_cache_168',
      t(0, 59),
      { input: 99, output: 99 },
      { role: 'user', total: 198 }
    )
    fx.insertMessage('ses_cache_168', t(1, 0), { input: 10, output: 2 })
    fx.insertMessage('ses_cache_168', t(1, 2), { input: 20, output: 4 })

    const first = await readLocalUsage(fx.options(now))
    assert.equal(first.chatRounds['chat-cache-168']?.total, 2)
    assert.equal(getCachedOpenCodeMessageId('ses_cache_168', 0), 'msg_2')
    assert.equal(getCachedOpenCodeMessageId('ses_cache_168', 1), 'msg_3')
    assert.equal(getCachedOpenCodeMessageId('ses_cache_168', 2), undefined)
    assert.equal(getCachedOpenCodeMessageId('ses_cache_168', -1), undefined)

    const unchanged = await readLocalUsage(fx.options(now))
    assert.deepEqual(
      unchanged.chatRounds['chat-cache-168']?.rounds,
      first.chatRounds['chat-cache-168']?.rounds
    )

    fx.insertMessage('ses_cache_168', t(1, 4), { input: 5, output: 3 })
    const grown = await readLocalUsage(fx.options(now))
    assert.equal(grown.chatRounds['chat-cache-168']?.total, 3)
    assert.equal(getCachedOpenCodeMessageId('ses_cache_168', 2), 'msg_4')
    assert.equal(grown.chatRounds['chat-cache-168']?.lastContext, 5)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('cache incremental Antigravity: path via providerHandleChain, tail ao crescer e rebuild ao encolher', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const now = t(12, 0)
    const nativeId = 'a1b2c3d4-1111-4222-8333-444455556666'
    fx.insertDomainRecord('chat-ag-cache-168', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(nativeId, 1)]
    })
    fx.insertAntigravityTranscript('hash-cache-168', nativeId, [
      JSON.stringify({
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: new Date(t(9, 0)).toISOString()
      }),
      plannerRound(t(9, 1), 1_000, 0, 100)
    ])
    const expectedPath = path.join(
      fx.antigravitySessionsDir,
      'hash-cache-168',
      'brain',
      nativeId,
      '.system_generated',
      'logs',
      'transcript.jsonl'
    )

    const first = await readLocalUsage(fx.options(now))
    assert.equal(first.chatRounds['chat-ag-cache-168']?.total, 1)
    assert.equal(getCachedAntigravityTranscriptPath('chat-ag-cache-168'), expectedPath)

    const unchanged = await readLocalUsage(fx.options(now + 1_000))
    assert.equal(unchanged.chatRounds['chat-ag-cache-168']?.total, 1)
    assert.deepEqual(
      unchanged.chatRounds['chat-ag-cache-168']?.rounds,
      first.chatRounds['chat-ag-cache-168']?.rounds
    )

    appendFileSync(
      expectedPath,
      `${JSON.stringify(plannerRound(t(9, 2), 500, 1_000, 50))}\n`,
      'utf8'
    )
    const grown = await readLocalUsage(fx.options(now + 2_000))
    assert.equal(grown.chatRounds['chat-ag-cache-168']?.total, 2)
    assert.equal(grown.chatRounds['chat-ag-cache-168']?.lastContext, 1_500)

    fx.insertAntigravityTranscript('hash-cache-168', nativeId, [
      plannerRound(t(10, 0), 700, 300, 20)
    ])
    const shrunk = await readLocalUsage(fx.options(now + 3_000))
    assert.equal(shrunk.chatRounds['chat-ag-cache-168']?.total, 1)
    assert.equal(shrunk.chatRounds['chat-ag-cache-168']?.lastContext, 1_000)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('resolveAntigravityTranscriptPath resolve transcript via providerHandleChain no domain db', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const now = t(12, 0)
    const nativeId = 'b2c3d4e5-2222-4333-8444-555566667777'
    fx.insertDomainRecord('chat-ag-resolve-168', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(nativeId, 2)]
    })
    fx.insertAntigravityTranscript('hash-resolve-168', nativeId, [
      plannerRound(t(9, 1), 1_000, 0, 100)
    ])
    const expectedPath = path.join(
      fx.antigravitySessionsDir,
      'hash-resolve-168',
      'brain',
      nativeId,
      '.system_generated',
      'logs',
      'transcript.jsonl'
    )
    assert.equal(getCachedAntigravityTranscriptPath('chat-ag-resolve-168'), undefined)
    const resolved = await resolveAntigravityTranscriptPath(
      'chat-ag-resolve-168',
      fx.options(now)
    )
    assert.equal(resolved, expectedPath)
    assert.equal(getCachedAntigravityTranscriptPath('chat-ag-resolve-168'), expectedPath)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('Item 181 isolamento: dispatches antigos/estranhos do mesmo Home Chat não entram em dispatchIds nem tokens do #180', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const home = '11111111-1111-4111-8111-111111111111'
    const dev = '22222222-2222-4222-8222-222222222222'
    const worker179 = '33333333-3333-4333-8333-333333333333'
    const worker180 = '44444444-4444-4444-8444-444444444444'
    const now = t(15, 0)
    fx.insertItem({
      uid: 'item-179',
      number: 179,
      ownerBotId: 'bot-a',
      chatId: home,
      status: 'done',
      createdAt: t(10, 0),
      closedAt: t(12, 0)
    })
    fx.insertItem({
      uid: 'item-180',
      number: 180,
      ownerBotId: 'bot-a',
      chatId: home,
      status: 'working',
      createdAt: t(13, 0),
      closedAt: null
    })
    fx.insertItemLink('item-179', 'file', 'file:msg_179')
    fx.insertItemLink('item-180', 'file', 'file:msg_180')
    fx.insertMessageRecord({
      id: 'msg_179',
      fromHandle: `orca_session_id:${home}`,
      toHandle: `orca_session_id:${dev}`,
      type: 'handoff',
      subject: 'Delegar Item #179',
      createdAt: '2026-12-18 10:30:00'
    })
    fx.insertMessageRecord({
      id: 'msg_180',
      fromHandle: `orca_session_id:${home}`,
      toHandle: `orca_session_id:${dev}`,
      type: 'handoff',
      subject: 'Delegar Item #180',
      createdAt: '2026-12-18 13:05:00'
    })
    fx.insertDelegation(home, dev, 'msg_179', t(10, 30))
    fx.insertDelegation(home, dev, 'msg_180', t(13, 5))
    fx.insertTask('task-179a', 'Item 179 Onda 1A')
    fx.insertTask('task-179b', 'Frente B antiga')
    fx.insertTask('task-179c', 'Item 179 Micro-fix')
    fx.insertTask('task-180a', 'Item 180 Frente A')
    fx.insertContext({
      id: 'ctx_179a',
      taskId: 'task-179a',
      assignee: worker179,
      creator: dev,
      dispatchedAt: '2026-12-18 10:35:00',
      completedAt: '2026-12-18 10:50:00',
      status: 'completed',
      originRef: 'bot-item:item-179',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_179b',
      taskId: 'task-179b',
      assignee: worker179,
      creator: dev,
      dispatchedAt: '2026-12-18 11:00:00',
      completedAt: '2026-12-18 11:20:00',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_179c',
      taskId: 'task-179c',
      assignee: worker179,
      creator: dev,
      dispatchedAt: '2026-12-18 13:15:00',
      completedAt: '2026-12-18 13:25:00',
      status: 'completed',
      workerState: 'succeeded'
    })
    fx.insertContext({
      id: 'ctx_180a',
      taskId: 'task-180a',
      assignee: worker180,
      creator: dev,
      dispatchedAt: '2026-12-18 13:10:00',
      completedAt: '2026-12-18 13:30:00',
      status: 'completed',
      originRef: 'bot-item:item-180',
      workerState: 'succeeded'
    })
    fx.insertDomainRecord(home, ['ses_home'])
    fx.insertDomainRecord(dev, ['ses_dev'])
    fx.insertDomainRecord(worker179, ['ses_worker_179'])
    fx.insertDomainRecord(worker180, ['ses_worker_180'])
    fx.insertMessage('ses_worker_179', t(10, 40), { input: 1_000, output: 100 })
    fx.insertMessage('ses_worker_179', t(11, 5), { input: 2_000, output: 200 })
    fx.insertMessage('ses_worker_179', t(13, 16), { input: 3_000, output: 300 })
    fx.insertMessage('ses_worker_180', t(13, 12), { input: 50, output: 5 })

    const usage = await readLocalUsage(fx.options(now))
    const item180 = usage.itemsByUid['item-180']
    assert.ok(item180)
    assert.deepEqual(item180?.dispatchIds, ['ctx_180a'])
    assert.deepEqual(item180?.tokens, {
      input: 50,
      output: 5,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0
    })
    assert.equal(item180?.dispatchIds?.includes('ctx_179a'), false)
    assert.equal(item180?.dispatchIds?.includes('ctx_179b'), false)
    assert.equal(item180?.dispatchIds?.includes('ctx_179c'), false)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})
