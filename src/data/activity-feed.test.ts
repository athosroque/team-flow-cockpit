import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import { buildSnapshot, compactSnapshotToByteBudget, utf8ByteLength } from './graph-builder'
import { MAX_POST_BYTES, prepareSnapshotCandidate } from '../worker'
import { emptyLocalUsageSnapshot, type LocalUsageDbPaths } from './local-usage'
import {
  MAX_ACTIVITY_FEED_DETAIL,
  MAX_ACTIVITY_FEED_DETAIL_TOTAL_BYTES,
  buildActivityFeed,
  formatActivityDetail,
  readActivityFeed,
  truncateFeedText,
  type ActivityFeedKnownBot
} from './activity-feed'
import { activityBadgeLabel, activityBadgeTone } from './activity-view'
import type { ActivityFeedEvent, BotFsRecord, RawWorker, RawWorktree, TelemetrySnapshot } from '../types'

const T = (hourUtc: number, minute: number, second = 0, day = 22) =>
  Date.UTC(2026, 11, day, hourUtc, minute, second)

function createFixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-feed-'))
  const paths: LocalUsageDbPaths = {
    orchestrationDb: path.join(dir, 'orchestration.db'),
    botItemsDb: path.join(dir, 'bot-items.sqlite'),
    agentSessionDomainDb: path.join(dir, 'agent-session-domain.db'),
    opencodeDb: path.join(dir, 'opencode.db')
  }
  const orch = new DatabaseSync(paths.orchestrationDb)
  orch.exec(`
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      from_handle TEXT NOT NULL,
      to_handle TEXT NOT NULL,
      type TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      run_id TEXT,
      created_at TEXT
    );
    CREATE TABLE dispatch_contexts (
      id TEXT PRIMARY KEY,
      task_id TEXT,
      assignee_handle TEXT,
      assignee_orca_session_id TEXT,
      creator_orca_session_id TEXT,
      creator_handle TEXT,
      dispatched_at TEXT,
      completed_at TEXT,
      status TEXT,
      origin_ref TEXT,
      for_message_id TEXT,
      progress_note TEXT,
      brief_context TEXT,
      last_failure TEXT,
      termination_reason TEXT
    );
    CREATE TABLE worker_dispatches (
      dispatch_id TEXT PRIMARY KEY,
      state TEXT,
      agent_terminal_handle TEXT,
      worktree_id TEXT,
      stage TEXT,
      last_error TEXT
    );
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      task_title TEXT,
      display_name TEXT,
      spec TEXT,
      status TEXT
    );
  `)
  const items = new DatabaseSync(paths.botItemsDb)
  items.exec(`
    CREATE TABLE items (
      uid TEXT PRIMARY KEY,
      number INTEGER NOT NULL UNIQUE,
      owner_bot_id TEXT NOT NULL,
      chat_id TEXT,
      title TEXT NOT NULL,
      status TEXT,
      created_at INTEGER,
      closed_at INTEGER,
      updated_at INTEGER
    );
    CREATE TABLE item_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT '',
      data TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER
    );
    CREATE TABLE item_links (item_uid TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL);
  `)
  const domain = new DatabaseSync(paths.agentSessionDomainDb)
  domain.exec(`
    CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
  `)

  const actorJson = JSON.stringify({ kind: 'bot', botId: 'bot-lead', chatId: 'sess-lead' })

  orch
    .prepare('INSERT INTO tasks (id, task_title, display_name, spec, status) VALUES (?, ?, ?, ?, ?)')
    .run(
      'task-1',
      'Entrega principal',
      'display',
      'Spec longa da entrega principal\ncom passos detalhados',
      'completed'
    )
  const insertMessage = orch.prepare(
    'INSERT INTO messages (id, from_handle, to_handle, type, subject, body, run_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  )
  insertMessage.run(
    'msg_handoff01',
    'orca_session_id:sess-lead',
    'orca_session_id:sess-dev',
    'handoff',
    `Assunto muito longo\ncom quebra de linha ${'x'.repeat(200)}`,
    'Corpo do handoff\nSegunda linha útil',
    'run_handoff_1',
    '2026-12-22 12:30:00'
  )
  insertMessage.run(
    'msg_status01',
    'orca_session_id:sess-lead',
    'orca_session_id:sess-dev',
    'status',
    'Status automático ruidoso',
    'ruído',
    'run_status',
    '2026-12-22 12:29:00'
  )
  insertMessage.run(
    'msg_question01',
    'native-abc',
    'orca_session_id:deadbeef-1234-4abc-8def-1234567890ab',
    'question',
    'Pergunta real',
    'Qual caminho seguir?',
    'run_question',
    '2026-12-22T12:31:00.000Z'
  )
  insertMessage.run(
    'msg_badtime01',
    'orca_session_id:sess-lead',
    'orca_session_id:sess-dev',
    'handoff',
    'Sem timestamp válido',
    '',
    'run_bad',
    ''
  )
  insertMessage.run(
    'msg_worker_done01',
    'structworker_worker1-abcd',
    'run:run_worker_1',
    'worker_done',
    'Worker concluiu',
    'Entrega do worker concluída.',
    'run_worker_1',
    '2026-12-22 12:20:00'
  )
  insertMessage.run(
    'msg_link01',
    'orca_session_id:sess-lead',
    'orca_session_id:sess-dev',
    'handoff',
    'Handoff vinculado ao item 2',
    'Corpo do handoff vinculado',
    'run_link',
    '2026-12-22 12:10:00'
  )

  const insertContext = orch.prepare(
    `INSERT INTO dispatch_contexts
      (id, task_id, assignee_handle, assignee_orca_session_id, creator_orca_session_id, creator_handle, dispatched_at, completed_at, status, origin_ref, for_message_id, progress_note, brief_context, last_failure, termination_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  insertContext.run(
    'ctx_main',
    'task-1',
    'structworker_worker1-abcd',
    'sess-worker',
    'sess-lead',
    null,
    '2026-12-22 12:00:00',
    '2026-12-22T12:05:00.000Z',
    'completed',
    'bot-item:item-1',
    null,
    'Implementando feed e testes',
    'Contexto breve do dispatch',
    null,
    null
  )
  insertContext.run(
    'ctx_stop',
    'task-1',
    'structworker_worker2',
    'sess-stop',
    'sess-lead',
    null,
    '2026-12-22 12:02:00',
    '2026-12-22T12:08:00.000Z',
    'failed',
    'bot-item:item-1',
    null,
    null,
    null,
    'timeout no CI',
    'stopped'
  )
  insertContext.run(
    'ctx_open',
    'task-2',
    'structworker_worker3',
    'sess-open',
    'sess-lead',
    null,
    '2026-12-22 12:15:00',
    null,
    'dispatched',
    null,
    null,
    null,
    null,
    null,
    null
  )
  insertContext.run(
    'ctx_bad',
    'task-1',
    'structworker_worker4',
    'sess-bad',
    'sess-lead',
    null,
    'invalid-date',
    null,
    'dispatched',
    'bot-item:item-1',
    null,
    null,
    null,
    null,
    null
  )
  const insertWorker = orch.prepare(
    'INSERT INTO worker_dispatches (dispatch_id, state, agent_terminal_handle, worktree_id, stage, last_error) VALUES (?, ?, ?, ?, ?, ?)'
  )
  insertWorker.run(
    'ctx_main',
    'succeeded',
    'structworker_worker1-abcd',
    'wt-main::C:/repo/cockpit-pos-onda2-ux',
    'settled',
    null
  )
  insertWorker.run(
    'ctx_stop',
    'stop_unknown',
    'structworker_worker2',
    'wt-main::C:/repo/cockpit-pos-onda2-ux',
    'failed',
    'timeout no CI'
  )
  insertWorker.run('ctx_open', 'ready', 'structworker_worker3', null, 'input_accepted', null)
  insertWorker.run('ctx_bad', 'ready', 'structworker_worker4', null, null, null)

  const insertItem = items.prepare(
    `INSERT INTO items (uid, number, owner_bot_id, chat_id, title, status, created_at, closed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  insertItem.run(
    'item-1',
    1,
    'bot-lead',
    'sess-lead',
    'Time Flow: Feed Temporal',
    'done',
    T(10, 0),
    T(10, 0, 20),
    T(10, 0, 20)
  )
  insertItem.run(
    'item-2',
    2,
    'bot-lead',
    'sess-lead',
    'Item sem eventos',
    'done',
    T(10, 1),
    T(10, 1, 30),
    T(10, 1, 30)
  )
  insertItem.run(
    'item-3',
    3,
    'bot-lead',
    'sess-lead',
    'Item vinculado por links',
    'working',
    T(10, 2),
    null,
    T(10, 2)
  )
  const insertEvent = items.prepare(
    'INSERT INTO item_events (item_uid, kind, actor, data, created_at) VALUES (?, ?, ?, ?, ?)'
  )
  insertEvent.run('item-1', 'made', actorJson, JSON.stringify({ title: 'Time Flow: Feed Temporal' }), T(10, 0))
  insertEvent.run(
    'item-1',
    'status',
    actorJson,
    JSON.stringify({ from: 'planned', to: 'working' }),
    T(10, 0, 10)
  )
  insertEvent.run(
    'item-1',
    'status',
    actorJson,
    JSON.stringify({ from: 'waiting', to: 'done', note: 'PR mergeado' }),
    T(10, 0, 20)
  )
  insertEvent.run('item-1', 'commented', actorJson, JSON.stringify({ text: 'ruído' }), T(10, 0, 25))
  const insertLink = items.prepare('INSERT INTO item_links (item_uid, kind, ref) VALUES (?, ?, ?)')
  insertLink.run('item-3', 'dispatch', 'ctx_open')
  insertLink.run('item-2', 'file', 'msg_link01')

  domain
    .prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)')
    .run(
      'sess-ag',
      JSON.stringify({
        provider: 'antigravity',
        providerHandleChain: [
          { handle: { transport: 'acp', agent: 'antigravity', nativeId: 'native-abc' } }
        ]
      })
    )

  const knownBots: ActivityFeedKnownBot[] = [
    { id: 'bot-lead', name: 'Team lead-3D', sessionIds: ['sess-lead'] },
    { id: 'bot-dev', name: 'Orca-Dev', sessionIds: ['sess-dev'] },
    { id: 'bot-ag', name: 'Ag-Bot', sessionIds: ['sess-ag'] }
  ]
  return {
    dir,
    paths,
    knownBots,
    close() {
      orch.close()
      items.close()
      domain.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('feed: projeta mensagens/workers/itens em BRT com vínculo real, filtros e dedupe', async () => {
  const fx = createFixture()
  try {
    const events = await readActivityFeed({
      paths: fx.paths,
      knownBots: fx.knownBots,
      sessionBots: { 'sess-dev': { botId: 'bot-dev', botName: 'Orca-Dev' } }
    })

    const byId = new Map(events.map((event) => [event.id, event]))
    assert.equal(events.length <= 25, true)
    assert.deepEqual(
      events.map((event) => event.timestampMs),
      [...events].sort((a, b) => b.timestampMs - a.timestampMs || a.id.localeCompare(b.id)).map((event) => event.timestampMs)
    )

    const handoff = byId.get('msg:msg_handoff01')
    assert.ok(handoff)
    assert.equal(handoff?.category, 'handoffs')
    assert.equal(handoff?.kind, 'handoff')
    assert.equal(handoff?.timestampMs, T(12, 30))
    assert.equal(handoff?.timeBrt, '09:30:00')
    assert.equal(handoff?.dateBrt, '22/12/2026')
    assert.equal(handoff?.actorLabel, 'Team lead-3D')
    assert.equal(handoff?.targetLabel, 'Orca-Dev')
    assert.equal(handoff?.botId, 'bot-lead')
    assert.equal(handoff?.sessionId, 'sess-lead')
    assert.ok(handoff?.summary && handoff.summary.length <= 110)
    assert.equal(handoff?.summary.includes('\n'), false)
    assert.ok(handoff?.detailText?.includes('Corpo do handoff'))
    assert.ok(handoff?.detailText?.includes('Segunda linha útil'))
    assert.ok(handoff?.detailText?.includes('\n'))
    assert.ok((handoff?.detailText?.length ?? 0) <= 900)

    assert.equal(byId.has('msg:msg_status01'), false, 'mensagem status deve ser excluída')
    assert.equal(byId.has('msg:msg_badtime01'), false, 'timestamp inválido não vira evento nem usa agora')

    const question = byId.get('msg:msg_question01')
    assert.ok(question)
    assert.equal(question?.actorLabel, 'Ag-Bot')
    assert.equal(question?.targetLabel, 'desconhecido (deadbeef)')
    assert.equal(question?.timeBrt, '09:31:00')

    const workerDone = byId.get('msg:msg_worker_done01')
    assert.ok(workerDone)
    assert.equal(workerDone?.actorLabel, 'Entrega principal (#1)')
    assert.equal(workerDone?.targetLabel, 'Team lead-3D')
    assert.equal(workerDone?.workerLabel, 'Entrega principal (#1)')
    assert.equal(workerDone?.sessionId, 'sess-worker')
    assert.equal(workerDone?.workspaceId, 'wt-main::C:/repo/cockpit-pos-onda2-ux')
    assert.equal(workerDone?.worktreeBranch, 'cockpit-pos-onda2-ux')
    assert.equal(workerDone?.itemNumber, 1)
    assert.ok(workerDone?.detailText?.includes('Entrega do worker concluída.'))

    const linkedMessage = byId.get('msg:msg_link01')
    assert.equal(linkedMessage?.itemUid, 'item-2')
    assert.equal(linkedMessage?.itemNumber, 2)
    assert.equal(linkedMessage?.itemOwnerBotId, 'bot-lead')

    const start = byId.get('worker:start:ctx_main')
    assert.ok(start)
    assert.equal(start?.category, 'workers')
    assert.equal(start?.kind, 'worker_start')
    assert.equal(start?.timeBrt, '09:00:00')
    assert.equal(start?.actorLabel, 'Team lead-3D')
    assert.equal(start?.targetLabel, 'Entrega principal (#1)')
    assert.equal(start?.workerLabel, 'Entrega principal (#1)')
    assert.ok(start?.summary.includes('Entrega principal'))
    assert.equal(start?.summary.includes('ctx_main'), false)
    assert.equal(start?.detailText?.includes('Progresso: Implementando feed e testes'), true)
    assert.equal(start?.detailText?.includes('Contexto: Contexto breve do dispatch'), true)
    assert.equal(start?.detailText?.includes('Worktree: cockpit-pos-onda2-ux'), true)
    assert.equal(start?.itemNumber, 1)
    assert.equal(start?.itemUid, 'item-1')
    assert.equal(start?.dispatchId, 'ctx_main')
    assert.equal(start?.workspaceId, 'wt-main::C:/repo/cockpit-pos-onda2-ux')
    assert.equal(start?.worktreeBranch, 'cockpit-pos-onda2-ux')
    assert.equal(start?.sessionId, 'sess-worker')

    const finish = byId.get('worker:finish:ctx_main')
    assert.ok(finish)
    assert.equal(finish?.kind, 'worker_finish')
    assert.equal(finish?.timeBrt, '09:05:00')
    assert.ok(finish?.summary.includes('succeeded'))
    assert.ok(finish?.summary.includes('Entrega principal (#1)'))
    assert.equal(finish?.summary.includes('ctx_main'), false)
    assert.equal(finish?.itemNumber, 1)

    assert.ok(byId.has('worker:start:ctx_stop'))
    const stopStart = byId.get('worker:start:ctx_stop')
    assert.equal(stopStart?.targetLabel, 'Entrega principal (#1)')
    assert.ok(stopStart?.detailText?.includes('Falha: timeout no CI'))
    assert.ok(stopStart?.detailText?.includes('Encerramento: stopped'))
    assert.equal(stopStart?.summary.includes('ctx_stop'), false)
    assert.equal(byId.has('worker:finish:ctx_stop'), false, 'stop_unknown não inventa fim')
    assert.equal(byId.has('worker:finish:ctx_open'), false, 'completed_at nulo não inventa fim')
    assert.equal(byId.has('worker:start:ctx_bad'), false, 'dispatched_at inválido não vira evento')
    const openStart = byId.get('worker:start:ctx_open')
    assert.equal(openStart?.itemNumber, 3, 'vínculo via item_links kind=dispatch')
    assert.equal(openStart?.targetLabel, 'Worker (#3)')

    const created = events.filter((event) => event.kind === 'item_created' && event.itemUid === 'item-1')
    assert.equal(created.length, 1, 'criação de item não duplica made + created_at')
    assert.equal(created[0]?.id.startsWith('item:made:'), true)
    assert.equal(created[0]?.summary, 'Item #1 criado: Time Flow: Feed Temporal')
    assert.equal(created[0]?.detailText, 'Item #1: Time Flow: Feed Temporal')
    assert.equal(created[0]?.botId, 'bot-lead')
    assert.equal(created[0]?.chatId, 'sess-lead')
    const closedItem1 = events.filter((event) => event.kind === 'item_closed' && event.itemUid === 'item-1')
    assert.equal(closedItem1.length, 1, 'fechamento não duplica status done + closed_at')
    assert.ok(closedItem1[0]?.summary.includes('PR mergeado'))
    assert.ok(closedItem1[0]?.detailText?.includes('Nota: PR mergeado'))
    assert.ok(closedItem1[0]?.detailText?.includes('Time Flow: Feed Temporal'))
    assert.equal(byId.has('item:closed:item-1'), false)

    const statusEvent = events.find((event) => event.kind === 'item_status' && event.itemUid === 'item-1')
    assert.equal(statusEvent?.summary, 'Item #1: planned → working')
    assert.equal(statusEvent?.timeBrt, '07:00:10')
    assert.ok(statusEvent?.detailText?.includes('Status: planned → working'))
    assert.ok(statusEvent?.detailText?.includes('Time Flow: Feed Temporal'))

    assert.ok(byId.has('item:created:item-2'))
    assert.ok(byId.has('item:closed:item-2'))
    assert.equal(byId.has('item:created:item-3'), true)
    assert.equal(byId.has('item:closed:item-3'), false)
  } finally {
    fx.close()
  }
})

test('feed: resolução de handles é apenas por vínculo real; sem palpite por pasta/nome/horário', async () => {
  const fx = createFixture()
  try {
    const events = await readActivityFeed({
      paths: fx.paths,
      knownBots: fx.knownBots
    })
    const question = events.find((event) => event.id === 'msg:msg_question01')
    assert.equal(question?.actorLabel, 'Ag-Bot', 'nativeId do agent_session_records resolve via sessão -> bot')
    assert.equal(question?.targetLabel, 'desconhecido (deadbeef)')

    const pure = buildActivityFeed({
      messages: [
        {
          id: 'msg_x',
          from_handle: 'orca_session_id:orca-dev',
          to_handle: 'structworker_pasta-bot-sem-vinculo',
          type: 'handoff',
          subject: 'Teste',
          created_at: '2026-12-22 12:00:00'
        }
      ],
      knownBots: [{ id: 'bot-dev', name: 'Orca-Dev', sessionIds: ['sess-dev'] }]
    })
    assert.equal(pure.length, 1)
    assert.equal(pure[0]?.actorLabel, 'desconhecido (orca-dev)')
    assert.equal(pure[0]?.targetLabel, 'desconhecido (pasta-bo)')
  } finally {
    fx.close()
  }
})

test('feed: limite rígido de 25, ordem estável e resumo truncado em 110 chars', () => {
  const messages = Array.from({ length: 30 }, (_, index) => ({
    id: `msg_${String(index).padStart(3, '0')}`,
    from_handle: 'sess-a',
    to_handle: 'sess-b',
    type: 'handoff',
    subject: `Evento ${index}`,
    created_at: new Date(T(12, 0, index)).toISOString()
  }))
  const events = buildActivityFeed({ messages })
  assert.equal(events.length, 25)
  assert.equal(events[0]?.id, 'msg:msg_029')
  assert.equal(events[24]?.id, 'msg:msg_005')
  for (let index = 1; index < events.length; index += 1) {
    assert.ok((events[index - 1]?.timestampMs ?? 0) >= (events[index]?.timestampMs ?? 0))
  }

  const tie = buildActivityFeed({
    messages: [
      { id: 'msg_b', type: 'handoff', subject: 'B', created_at: '2026-12-22 12:00:00' },
      { id: 'msg_a', type: 'handoff', subject: 'A', created_at: '2026-12-22 12:00:00' }
    ]
  })
  assert.deepEqual(tie.map((event) => event.id), ['msg:msg_a', 'msg:msg_b'])

  const noTimestamp = buildActivityFeed({
    messages: [{ id: 'msg_none', type: 'handoff', subject: 'Sem hora', created_at: null }]
  })
  assert.deepEqual(noTimestamp, [])

  const long = truncateFeedText(`"${'a'.repeat(120)}\n b"`)
  assert.equal(long.length, 110)
  assert.equal(long.includes('\n'), false)
  assert.equal(long.endsWith('…'), true)
})

test('feed: DB ausente ou corrompido degrada para lista vazia (nunca lança)', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-feed-empty-'))
  try {
    const broken = path.join(dir, 'broken.db')
    writeFileSync(broken, 'not a sqlite database', 'utf8')
    const missing = await readActivityFeed({
      paths: {
        orchestrationDb: path.join(dir, 'missing-orch.db'),
        botItemsDb: path.join(dir, 'missing-items.db'),
        agentSessionDomainDb: path.join(dir, 'missing-domain.db'),
        opencodeDb: path.join(dir, 'missing-oc.db')
      }
    })
    assert.deepEqual(missing, [])
    const corrupt = await readActivityFeed({
      paths: {
        orchestrationDb: broken,
        botItemsDb: broken,
        agentSessionDomainDb: broken,
        opencodeDb: broken
      }
    })
    assert.deepEqual(corrupt, [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

function botRecord(id: string, name: string): BotFsRecord {
  return {
    folder: id,
    id,
    name,
    agent: 'opencode',
    avatarRaw: null,
    avatarColor: null,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar: { kind: 'fallback', src: null }
  }
}

test('snapshot: 25 eventos + vários workers ativos com 5 tools cabem folgados em 256KB', () => {
  const now = T(13, 0)
  const bot = botRecord('bot-1', 'Bot 1')
  const workers: RawWorker[] = Array.from({ length: 6 }, (_, index) => ({
    dispatchId: `ctx_${index}`,
    taskId: `task_${index}`,
    state: 'working',
    agent: 'opencode',
    workspace: 'wt-1',
    host: 'local',
    startedAt: now - 60_000
  }))
  const worktrees: RawWorktree[] = [
    {
      worktreeId: 'wt-1',
      bot: 'Bot 1',
      hostId: 'local',
      status: 'working',
      agents: [
        {
          state: 'working',
          agentType: 'opencode',
          toolName: 'bash',
          toolInput: 'npm test',
          updatedAt: now - 5_000,
          startedAt: now - 60_000
        }
      ]
    }
  ]
  const feed: ActivityFeedEvent[] = Array.from({ length: 25 }, (_, index) => ({
    id: `msg:feed_${index}`,
    category: index % 2 === 0 ? 'handoffs' : 'workers',
    kind: index % 2 === 0 ? 'handoff' : 'worker_start',
    timestampMs: now - index * 1_000,
    timeBrt: '09:59:55',
    dateBrt: '22/12/2026',
    actorLabel: 'Bot 1',
    targetLabel: 'Bot 2',
    summary: `Evento ${index} ${'x'.repeat(90)}`,
    ...(index === 0 ? { itemUid: 'item-1', itemNumber: 1, itemOwnerBotId: 'bot-1' } : {})
  }))
  const toolLogs = Object.fromEntries(
    workers.map((worker) => [
      worker.dispatchId,
      {
        telemetryAvailable: true,
        entries: Array.from({ length: 5 }, (_, index) => ({
          timestampMs: now - index * 1_000,
          timeBrt: '09:59:55',
          tool: 'bash',
          target: `npm run test -- ${index} ${'y'.repeat(40)}`,
          status: index === 0 ? ('live' as const) : ('ok' as const)
        }))
      }
    ])
  )
  const localUsage = {
    ...emptyLocalUsageSnapshot(),
    dispatches: Object.fromEntries(
      workers.map((worker) => [
        worker.dispatchId,
        { dispatchId: worker.dispatchId, dispatchedAtMs: now - 60_000 }
      ])
    ),
    activityFeed: feed,
    workerToolLogs: toolLogs
  }
  const snapshot = buildSnapshot({
    now,
    showDoneHours: 24,
    bots: [bot],
    botMeta: [],
    itemsByBotName: {
      'Bot 1': [
        {
          number: 1,
          title: 'Item vinculado',
          status: 'in-progress',
          updatedAt: now - 1_000,
          links: [{ kind: 'dispatch', ref: 'ctx_0', state: 'working' }]
        }
      ]
    },
    workers,
    worktrees,
    workerShows: {},
    localUsage
  })
  assert.equal(snapshot.activityFeed?.length, 25)
  assert.ok(snapshot.activityFeed?.[0]?.itemKey, 'evento vinculado recebe itemKey do Drawer')
  const active = snapshot.bots[0]?.activeWorkers ?? []
  assert.equal(active.length, 6)
  for (const worker of active) {
    assert.equal(worker.toolLog?.telemetryAvailable, true)
    assert.equal(worker.toolLog?.entries.length, 5)
    assert.equal(worker.toolLog?.entries[0]?.status, 'live')
  }
  const bytes = utf8ByteLength(JSON.stringify(snapshot))
  assert.ok(bytes < MAX_POST_BYTES / 4, `payload deveria ficar bem abaixo de 256KB (${bytes} bytes)`)
  const prepared = prepareSnapshotCandidate(snapshot, MAX_POST_BYTES)
  assert.equal(prepared.withinBudget, true)
  assert.equal(prepared.compacted, false)
  assert.ok(prepared.bytes < MAX_POST_BYTES)
})

test('snapshot: compactação de orçamento poda feed e mini-log de forma segura', () => {
  const now = T(13, 0)
  const bot = botRecord('bot-1', 'Bot 1')
  const worker: RawWorker = {
    dispatchId: 'ctx_0',
    taskId: 'task_0',
    state: 'working',
    agent: 'opencode',
    workspace: 'wt-1',
    host: 'local',
    startedAt: now - 60_000
  }
  const worktrees: RawWorktree[] = [
    { worktreeId: 'wt-1', bot: 'Bot 1', hostId: 'local', status: 'working', agents: [] }
  ]
  const feed: ActivityFeedEvent[] = Array.from({ length: 25 }, (_, index) => ({
    id: `msg:big_${index}`,
    category: 'handoffs',
    kind: 'handoff',
    timestampMs: now - index * 1_000,
    timeBrt: '09:59:55',
    dateBrt: '22/12/2026',
    actorLabel: 'Bot 1',
    targetLabel: 'Bot 2',
    summary: `Evento ${index} ${'z'.repeat(100)}`
  }))
  const localUsage = {
    ...emptyLocalUsageSnapshot(),
    dispatches: { ctx_0: { dispatchId: 'ctx_0', dispatchedAtMs: now - 60_000 } },
    activityFeed: feed,
    workerToolLogs: {
      ctx_0: {
        telemetryAvailable: true,
        entries: Array.from({ length: 5 }, (_, index) => ({
          timestampMs: now - index * 1_000,
          timeBrt: '09:59:55',
          tool: 'bash',
          target: `tool ${index} ${'w'.repeat(50)}`,
          status: 'ok' as const
        }))
      }
    }
  }
  const snapshot = buildSnapshot({
    now,
    showDoneHours: 24,
    bots: [bot],
    botMeta: [],
    itemsByBotName: {},
    workers: [worker],
    worktrees,
    workerShows: {},
    localUsage
  })
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  const budget = Math.max(5_000, Math.floor(rawBytes * 0.6))
  const prepared = prepareSnapshotCandidate(snapshot, budget)
  assert.equal(prepared.compacted, true)
  assert.equal(prepared.withinBudget, true)
  assert.ok(prepared.bytes <= budget)
  const compacted = prepared.snapshot as TelemetrySnapshot
  assert.ok((compacted.activityFeed?.length ?? 25) < 25)
  assert.ok((compacted.bots[0]?.activeWorkers[0]?.toolLog?.entries.length ?? 5) < 5)
  assert.ok(utf8ByteLength(JSON.stringify(compacted)) <= budget)

  const hugeWarnings: TelemetrySnapshot = { ...snapshot, warnings: [`Aviso ${'x'.repeat(300_000)}`] }
  const preparedHuge = prepareSnapshotCandidate(hugeWarnings, MAX_POST_BYTES)
  assert.equal(preparedHuge.compacted, true)
  assert.equal(preparedHuge.withinBudget, true)
  assert.ok(preparedHuge.bytes <= MAX_POST_BYTES)
})

test('feed: nome humano do worker prioriza ordinal, task, worktree, item e fallback real', () => {
  const events = buildActivityFeed({
    items: [
      {
        uid: 'iu-1',
        number: 7,
        owner_bot_id: 'bot-lead',
        chat_id: 'chat-lead',
        title: 'Item Alvo',
        status: 'in-progress'
      },
      {
        uid: 'iu-2',
        number: 9,
        owner_bot_id: 'bot-lead',
        title: 'Item Só',
        status: 'in-progress'
      }
    ],
    tasks: [
      {
        id: 't-1',
        task_title: 'Tarefa Útil',
        display_name: 'display ignorado',
        spec: 'Spec inicial do worker\nsegunda linha da spec',
        status: 'dispatched'
      }
    ],
    contexts: [
      {
        id: 'ctx_ord',
        task_id: 't-1',
        assignee_handle: 'structworker_ord',
        assignee_orca_session_id: 'ws-1',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:00:00',
        origin_ref: 'bot-item:iu-1',
        progress_note: 'Nota de progresso real',
        status: 'dispatched'
      },
      {
        id: 'ctx_task',
        task_id: 't-1',
        assignee_handle: 'structworker_task',
        assignee_orca_session_id: 'ws-2',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:01:00',
        status: 'dispatched'
      },
      {
        id: 'ctx_wt',
        assignee_handle: 'structworker_wt',
        assignee_orca_session_id: 'ws-3',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:02:00',
        status: 'dispatched'
      },
      {
        id: 'ctx_item',
        assignee_handle: 'structworker_item',
        assignee_orca_session_id: 'ws-4',
        creator_orca_session_id: 'sess-unknown-creator',
        dispatched_at: '2026-12-22 12:03:00',
        origin_ref: 'bot-item:iu-2',
        status: 'dispatched'
      },
      {
        id: 'ctx_none',
        assignee_handle: 'structworker_none',
        assignee_orca_session_id: 'ws-5',
        creator_orca_session_id: 'sess-unknown-creator',
        dispatched_at: '2026-12-22 12:04:00',
        status: 'dispatched'
      }
    ],
    workerStates: [
      {
        dispatch_id: 'ctx_wt',
        state: 'ready',
        agent_terminal_handle: 'structworker_wt',
        worktree_id: 'wt-9::C:/repo/cockpit-pos-onda2-ux'
      },
      {
        dispatch_id: 'ctx_orphan',
        state: 'succeeded',
        agent_terminal_handle: 'structworker_orphan',
        worktree_id: 'wt-o::C:/repo/so-worktree'
      }
    ],
    messages: [
      {
        id: 'msg_done',
        from_handle: 'structworker_item',
        to_handle: 'run:run_1',
        type: 'worker_done',
        subject: 'Concluído',
        body: 'corpo do worker',
        created_at: '2026-12-22 12:05:00'
      },
      {
        id: 'msg_orphan',
        from_handle: 'structworker_orphan',
        to_handle: 'run:run_2',
        type: 'worker_done',
        subject: 'Orfão concluído',
        body: 'worker sem contexto',
        created_at: '2026-12-22 12:06:00'
      }
    ],
    knownBots: [
      { id: 'bot-lead', name: 'Team lead-3D', chatId: 'sess-lead', sessionIds: ['sess-lead'] }
    ],
    workerMeta: {
      ctx_ord: {
        ordinal: 2,
        workspaceId: 'wt-1::C:/repo/alpha',
        worktreeBranch: 'feat/alpha',
        worktreeIdentityKey: 'id-alpha',
        hostId: 'local'
      }
    }
  })
  const byId = new Map(events.map((event) => [event.id, event]))
  const ordinal = byId.get('worker:start:ctx_ord')
  assert.equal(ordinal?.targetLabel, 'Worker #2 (#7)')
  assert.equal(ordinal?.workerLabel, 'Worker #2 (#7)')
  assert.equal(ordinal?.workspaceId, 'wt-1::C:/repo/alpha')
  assert.equal(ordinal?.worktreeBranch, 'feat/alpha')
  assert.equal(ordinal?.worktreeIdentityKey, 'id-alpha')
  assert.equal(ordinal?.hostId, 'local')
  assert.ok(ordinal?.detailText?.includes('Tarefa: Tarefa Útil'))
  assert.ok(ordinal?.detailText?.includes('Worktree: alpha · feat/alpha'))
  assert.ok(ordinal?.detailText?.includes('Progresso: Nota de progresso real'))
  assert.equal(ordinal?.detailText?.includes('Spec:'), false)

  const taskOnly = byId.get('worker:start:ctx_task')
  assert.equal(taskOnly?.targetLabel, 'Tarefa Útil')
  assert.ok(taskOnly?.detailText?.includes('Spec: Spec inicial do worker'))
  assert.ok(taskOnly?.detailText?.includes('segunda linha da spec'))

  const worktreeOnly = byId.get('worker:start:ctx_wt')
  assert.equal(worktreeOnly?.targetLabel, 'cockpit-pos-onda2-ux')
  assert.equal(worktreeOnly?.worktreeBranch, 'cockpit-pos-onda2-ux')

  const itemOnly = byId.get('worker:start:ctx_item')
  assert.equal(itemOnly?.targetLabel, 'Worker (#9)')

  const none = byId.get('worker:start:ctx_none')
  assert.equal(none?.targetLabel, 'desconhecido (none)')

  const workerDone = byId.get('msg:msg_done')
  assert.equal(workerDone?.actorLabel, 'Worker (#9)')
  assert.equal(workerDone?.targetLabel, 'Team lead-3D')
  assert.equal(workerDone?.workerLabel, 'Worker (#9)')
  assert.ok(workerDone?.detailText?.includes('corpo do worker'))

  const orphanDone = byId.get('msg:msg_orphan')
  assert.equal(orphanDone?.actorLabel, 'so-worktree')
  assert.equal(orphanDone?.workerLabel, 'so-worktree')
  assert.equal(orphanDone?.workspaceId, 'wt-o::C:/repo/so-worktree')
  assert.ok(orphanDone?.detailText?.includes('worker sem contexto'))
})

test('feed: detailText respeita 900 chars por evento, 20KB global e nota completa de item', () => {
  const messages = Array.from({ length: 25 }, (_, index) => ({
    id: `msg_detail_${String(index).padStart(2, '0')}`,
    type: 'handoff',
    subject: `Evento ${index}`,
    body: 'á'.repeat(1400),
    created_at: new Date(T(12, 0, index)).toISOString()
  }))
  const events = buildActivityFeed({ messages })
  assert.equal(events.length, 25)
  assert.equal(events[0]?.detailText?.length, MAX_ACTIVITY_FEED_DETAIL)
  assert.equal(events[0]?.detailText?.endsWith('…'), true)
  assert.ok(events.slice(0, 5).every((event) => event.detailText?.length === MAX_ACTIVITY_FEED_DETAIL))
  const totalBytes = events.reduce(
    (sum, event) => sum + (event.detailText ? utf8ByteLength(event.detailText) : 0),
    0
  )
  assert.ok(totalBytes <= MAX_ACTIVITY_FEED_DETAIL_TOTAL_BYTES)
  assert.ok((events[24]?.detailText?.length ?? 0) < MAX_ACTIVITY_FEED_DETAIL)

  const exact = formatActivityDetail('x'.repeat(900))
  assert.equal(exact.length, 900)
  assert.equal(exact.endsWith('…'), false)
  const capped = formatActivityDetail('x'.repeat(901))
  assert.equal(capped.length, 900)
  assert.equal(capped.endsWith('…'), true)

  const longNote = `Nota completa ${'n'.repeat(200)}`
  const itemEvents = buildActivityFeed({
    items: [
      {
        uid: 'iu-note',
        number: 42,
        owner_bot_id: 'bot-lead',
        chat_id: 'chat-note',
        title: 'Título completo do item para o detalhe',
        status: 'in-progress',
        created_at: T(10, 0),
        updated_at: T(10, 0)
      }
    ],
    itemEvents: [
      {
        id: 1,
        item_uid: 'iu-note',
        kind: 'status',
        actor: JSON.stringify({ kind: 'bot', botId: 'bot-lead', chatId: 'chat-note' }),
        data: JSON.stringify({ from: 'planned', to: 'in-progress', note: longNote }),
        created_at: T(10, 0, 5)
      }
    ],
    knownBots: [{ id: 'bot-lead', name: 'Team lead-3D', chatId: 'chat-note' }]
  })
  const statusEvent = itemEvents.find((event) => event.kind === 'item_status')
  assert.ok(statusEvent)
  assert.ok(statusEvent?.detailText?.includes(longNote))
  assert.ok(statusEvent?.detailText?.includes('Título completo do item para o detalhe'))
  assert.ok(statusEvent?.detailText?.includes('planned → in-progress'))
  assert.ok((statusEvent?.summary.length ?? 0) <= 110)
  assert.equal(statusEvent?.botId, 'bot-lead')
  assert.equal(statusEvent?.chatId, 'chat-note')
})

test('snapshot: compactação limita detailText nos níveis 1/2 e remove nos níveis 3/4', () => {
  const now = T(13, 0)
  const feed: ActivityFeedEvent[] = Array.from({ length: 25 }, (_, index) => ({
    id: `msg:detail_${index}`,
    category: 'handoffs',
    kind: 'handoff',
    timestampMs: now - index * 1_000,
    timeBrt: '09:59:55',
    dateBrt: '22/12/2026',
    actorLabel: 'Bot 1',
    targetLabel: 'Bot 2',
    summary: `Evento ${index}`,
    detailText: `Detalhe ${index} ${'á'.repeat(880)}`
  }))
  const snapshot = buildSnapshot({
    now,
    showDoneHours: 24,
    bots: [],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    localUsage: { ...emptyLocalUsageSnapshot(), activityFeed: feed }
  })
  const rawBytes = utf8ByteLength(JSON.stringify(snapshot))
  const level1 = compactSnapshotToByteBudget(snapshot, rawBytes - 1)
  assert.equal(level1.compacted, true)
  assert.equal(level1.withinBudget, true)
  const level1Details = (level1.snapshot.activityFeed ?? []).map((event) => event.detailText?.length ?? 0)
  assert.ok(Math.max(...level1Details) <= 600)
  assert.ok(Math.max(...level1Details) > 280)

  const aggressive = compactSnapshotToByteBudget(snapshot, 1)
  assert.equal(aggressive.withinBudget, false)
  assert.ok(aggressive.snapshot.activityFeed?.length)
  assert.ok((aggressive.snapshot.activityFeed ?? []).every((event) => event.detailText === undefined))
})

test('snapshot: WorkerExecution preserva rawState do worker parado/erro', () => {
  const now = T(13, 0)
  const snapshot = buildSnapshot({
    now,
    showDoneHours: 24,
    bots: [botRecord('bot-1', 'Bot 1')],
    botMeta: [],
    itemsByBotName: {
      'Bot 1': [
        {
          number: 1,
          title: 'Item parado',
          status: 'in-progress',
          updatedAt: now - 1_000,
          links: [{ kind: 'dispatch', ref: 'ctx_paused' }]
        }
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_paused',
        taskId: 'task_paused',
        state: 'stop_unknown',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-1',
        host: 'local',
        startedAt: now - 60_000
      }
    ],
    worktrees: [{ worktreeId: 'wt-1', bot: 'Bot 1', hostId: 'local', status: 'working', agents: [] }],
    workerShows: {}
  })
  const worker = snapshot.bots[0]?.activeWorkers.find((candidate) => candidate.dispatchId === 'ctx_paused')
  assert.ok(worker)
  assert.equal(worker?.rawState, 'stop_unknown')
})

test('feed: desfecho semântico de worker_done/worker_finish e categoria workers fora de handoffs', () => {
  const events = buildActivityFeed({
    knownBots: [
      { id: 'bot-lead', name: 'Team lead-3D', chatId: 'sess-lead', sessionIds: ['sess-lead'] },
      { id: 'bot-dev', name: 'Orca-Dev', chatId: 'sess-dev', sessionIds: ['sess-dev'] }
    ],
    contexts: [
      {
        id: 'ctx_ok',
        assignee_handle: 'structworker_ok',
        assignee_orca_session_id: 'sess-worker-ok',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:00:00',
        completed_at: '2026-12-22 12:05:00',
        status: 'completed'
      },
      {
        id: 'ctx_cancel',
        assignee_handle: 'structworker_cancel',
        assignee_orca_session_id: 'sess-worker-cancel',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:01:00',
        completed_at: '2026-12-22 12:06:00',
        status: 'failed',
        termination_reason: 'stopped'
      },
      {
        id: 'ctx_err',
        assignee_handle: 'structworker_err',
        assignee_orca_session_id: 'sess-worker-err',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:02:00',
        completed_at: '2026-12-22 12:07:00',
        status: 'failed',
        last_failure: 'timeout no CI'
      },
      {
        id: 'ctx_text',
        assignee_handle: 'structworker_text',
        assignee_orca_session_id: 'sess-worker-text',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:03:00',
        status: 'dispatched'
      },
      {
        id: 'ctx_text_cancel',
        assignee_handle: 'structworker_text_cancel',
        assignee_orca_session_id: 'sess-worker-tc',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-22 12:04:00',
        status: 'dispatched'
      }
    ],
    workerStates: [
      { dispatch_id: 'ctx_ok', state: 'succeeded', agent_terminal_handle: 'structworker_ok', stage: 'settled' },
      { dispatch_id: 'ctx_cancel', state: 'stopped', agent_terminal_handle: 'structworker_cancel', stage: 'process_stopped' },
      {
        dispatch_id: 'ctx_err',
        state: 'failed',
        agent_terminal_handle: 'structworker_err',
        stage: 'process_exited',
        last_error: 'timeout no CI'
      },
      { dispatch_id: 'ctx_text', state: 'ready', agent_terminal_handle: 'structworker_text', stage: 'input_accepted' },
      {
        dispatch_id: 'ctx_text_cancel',
        state: 'ready',
        agent_terminal_handle: 'structworker_text_cancel',
        stage: 'input_accepted'
      }
    ],
    messages: [
      {
        id: 'msg_done_ok',
        from_handle: 'structworker_ok',
        to_handle: 'run:run_ok',
        type: 'worker_done',
        subject: 'Cancelado a pedido do usuário',
        body: 'Corrigi erro de digitação; sem erros. O usuário pediu cancelamento do item 2.',
        payload: JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_ok' }),
        created_at: '2026-12-22 12:05:10'
      },
      {
        id: 'msg_done_cancel',
        from_handle: 'structworker_cancel',
        to_handle: 'run:run_cancel',
        type: 'worker_done',
        subject: 'Tarefa interrompida',
        body: 'Worker cancelado pelo operador antes de concluir.',
        payload: JSON.stringify({ outcome: 'cancelled', dispatchId: 'ctx_cancel' }),
        created_at: '2026-12-22 12:06:10'
      },
      {
        id: 'msg_done_error',
        from_handle: 'structworker_err',
        to_handle: 'run:run_err',
        type: 'worker_done',
        subject: 'Falha no build',
        body: 'Falhou ao rodar a suíte de testes.',
        payload: JSON.stringify({ outcome: 'failed', dispatchId: 'ctx_err' }),
        created_at: '2026-12-22 12:07:10'
      },
      {
        id: 'msg_done_text_error',
        from_handle: 'structworker_text',
        to_handle: 'run:run_text',
        type: 'worker_done',
        subject: 'Erro: suíte quebrou no CI',
        body: 'Falhou ao rodar os testes.',
        payload: JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_text' }),
        created_at: '2026-12-22 12:08:10'
      },
      {
        id: 'msg_done_build_failure',
        from_handle: 'structworker_text',
        to_handle: 'run:run_text',
        type: 'worker_done',
        subject: 'Falha no build',
        body: 'O build quebrou antes do deploy.',
        payload: JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_text' }),
        created_at: '2026-12-22 12:08:15'
      },
      {
        id: 'msg_done_text_cancel',
        from_handle: 'structworker_text_cancel',
        to_handle: 'run:run_tc',
        type: 'worker_done',
        subject: 'Interrompido pelo operador',
        body: 'Execução cancelada a pedido do usuário.',
        created_at: '2026-12-22 12:09:10'
      },
      {
        id: 'msg_done_text_success',
        from_handle: 'structworker_text',
        to_handle: 'run:run_text',
        type: 'worker_done',
        subject: 'Corrigi erro de digitação e abri o PR',
        body: 'Tudo verde, sem erros. Também tratei o cancelamento do item 2.',
        payload: JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_text' }),
        created_at: '2026-12-22 12:08:20'
      },
      {
        id: 'msg_bot_handoff',
        from_handle: 'orca_session_id:sess-lead',
        to_handle: 'orca_session_id:sess-dev',
        type: 'handoff',
        subject: 'Handoff bot a bot',
        body: 'Contexto',
        created_at: '2026-12-22 12:10:00'
      },
      {
        id: 'msg_bot_question',
        from_handle: 'orca_session_id:sess-dev',
        to_handle: 'orca_session_id:sess-lead',
        type: 'question',
        subject: 'Pergunta bot a bot',
        body: 'Qual caminho?',
        created_at: '2026-12-22 12:10:10'
      },
      {
        id: 'msg_bot_reply',
        from_handle: 'orca_session_id:sess-lead',
        to_handle: 'orca_session_id:sess-dev',
        type: 'reply',
        subject: 'Resposta bot a bot',
        body: 'Siga pelo caminho A.',
        created_at: '2026-12-22 12:10:20'
      },
      {
        id: 'msg_bot_escalation',
        from_handle: 'orca_session_id:sess-dev',
        to_handle: 'orca_session_id:sess-lead',
        type: 'escalation',
        subject: 'Escalação bot a bot',
        body: 'Preciso de decisão.',
        created_at: '2026-12-22 12:10:30'
      },
      {
        id: 'msg_worker_escalation',
        from_handle: 'structworker_err',
        to_handle: 'run:run_err',
        type: 'escalation',
        subject: 'Worker stopped on an error without reporting',
        body: 'Sem detalhes',
        payload: JSON.stringify({ turnOutcome: 'failure', dispatchId: 'ctx_err', error: 'boom' }),
        created_at: '2026-12-22 12:10:40'
      }
    ]
  })
  const byId = new Map(events.map((event) => [event.id, event]))
  const outcomeOf = (id: string) => byId.get(id)

  assert.ok(events.length <= 25)

  const canceledBySubject = outcomeOf('msg:msg_done_ok')
  assert.equal(canceledBySubject?.category, 'workers')
  assert.equal(canceledBySubject?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(canceledBySubject!), 'Cancelado')
  assert.equal(activityBadgeTone(canceledBySubject!), 'canceled')
  assert.ok(canceledBySubject?.summary.includes('Cancelado'), 'cancelamento explícito no texto prevalece sobre payload succeeded')

  const doneFinish = outcomeOf('worker:finish:ctx_ok')
  assert.equal(doneFinish?.category, 'workers')
  assert.equal(doneFinish?.outcome, 'done')
  assert.equal(activityBadgeLabel(doneFinish!), 'Concluído')
  assert.equal(activityBadgeTone(doneFinish!), 'done')

  const canceledMessage = outcomeOf('msg:msg_done_cancel')
  assert.equal(canceledMessage?.category, 'workers')
  assert.equal(canceledMessage?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(canceledMessage!), 'Cancelado')
  assert.equal(activityBadgeTone(canceledMessage!), 'canceled')

  const canceledFinish = outcomeOf('worker:finish:ctx_cancel')
  assert.equal(canceledFinish?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(canceledFinish!), 'Cancelado')
  assert.equal(activityBadgeTone(canceledFinish!), 'canceled')

  const errorMessage = outcomeOf('msg:msg_done_error')
  assert.equal(errorMessage?.category, 'workers')
  assert.equal(errorMessage?.outcome, 'error')
  assert.equal(activityBadgeLabel(errorMessage!), 'Erro')
  assert.equal(activityBadgeTone(errorMessage!), 'error')

  const errorFinish = outcomeOf('worker:finish:ctx_err')
  assert.equal(errorFinish?.outcome, 'error')
  assert.equal(activityBadgeLabel(errorFinish!), 'Erro')
  assert.equal(activityBadgeTone(errorFinish!), 'error')

  const textError = outcomeOf('msg:msg_done_text_error')
  assert.equal(textError?.outcome, 'error')
  assert.equal(activityBadgeLabel(textError!), 'Erro')
  assert.equal(activityBadgeTone(textError!), 'error')

  const buildError = outcomeOf('msg:msg_done_build_failure')
  assert.equal(buildError?.outcome, 'error')
  assert.equal(activityBadgeLabel(buildError!), 'Erro')
  assert.equal(activityBadgeTone(buildError!), 'error')

  const textCancel = outcomeOf('msg:msg_done_text_cancel')
  assert.equal(textCancel?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(textCancel!), 'Cancelado')

  const textSuccess = outcomeOf('msg:msg_done_text_success')
  assert.equal(textSuccess?.outcome, 'done')
  assert.equal(activityBadgeLabel(textSuccess!), 'Concluído')
  assert.equal(activityBadgeTone(textSuccess!), 'done')

  const start = outcomeOf('worker:start:ctx_ok')
  assert.equal(start?.category, 'workers')
  assert.equal(start?.outcome, undefined)
  assert.equal(activityBadgeLabel(start!), 'Worker')

  assert.equal(byId.get('msg:msg_bot_handoff')?.category, 'handoffs')
  assert.equal(byId.get('msg:msg_bot_handoff')?.actorLabel, 'Team lead-3D')
  assert.equal(byId.get('msg:msg_bot_handoff')?.targetLabel, 'Orca-Dev')
  assert.equal(byId.get('msg:msg_bot_question')?.category, 'handoffs')
  assert.equal(byId.get('msg:msg_bot_question')?.kind, 'question')
  assert.equal(byId.get('msg:msg_bot_reply')?.category, 'handoffs')
  assert.equal(byId.get('msg:msg_bot_reply')?.kind, 'reply')
  assert.equal(byId.get('msg:msg_bot_escalation')?.category, 'handoffs')
  assert.equal(byId.get('msg:msg_worker_escalation')?.category, 'workers')
  assert.equal(byId.get('msg:msg_worker_escalation')?.outcome, undefined)

  const handoffIds = events
    .filter((event) => event.category === 'handoffs')
    .map((event) => event.id)
    .sort()
  assert.deepEqual(handoffIds, [
    'msg:msg_bot_escalation',
    'msg:msg_bot_handoff',
    'msg:msg_bot_question',
    'msg:msg_bot_reply'
  ])
})

test('feed: readActivityFeed lê payload/outcome do banco real e mantém categoria workers', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-feed-payload-'))
  const paths: LocalUsageDbPaths = {
    orchestrationDb: path.join(dir, 'orchestration.db'),
    botItemsDb: path.join(dir, 'bot-items.sqlite'),
    agentSessionDomainDb: path.join(dir, 'agent-session-domain.db'),
    opencodeDb: path.join(dir, 'opencode.db')
  }
  const orch = new DatabaseSync(paths.orchestrationDb)
  try {
    orch.exec(`
      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        from_handle TEXT NOT NULL,
        to_handle TEXT NOT NULL,
        type TEXT NOT NULL,
        subject TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL DEFAULT '',
        run_id TEXT,
        created_at TEXT,
        payload TEXT
      );
    `)
    const insert = orch.prepare(
      'INSERT INTO messages (id, from_handle, to_handle, type, subject, body, run_id, created_at, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    insert.run(
      'msg_payload_failed',
      'structworker_payload1',
      'run:run_payload',
      'worker_done',
      'PR aberto e CI verde',
      'Tudo certo no texto, mas o envelope registra falha.',
      'run_payload',
      '2026-12-22 12:00:00',
      JSON.stringify({ outcome: 'failed', dispatchId: 'ctx_inexistente' })
    )
    insert.run(
      'msg_payload_success',
      'structworker_payload2',
      'run:run_payload',
      'worker_done',
      'Cancelado a pedido do usuario',
      'O usuario pediu cancelamento; sem erros no restante.',
      'run_payload',
      '2026-12-22 12:01:00',
      JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_inexistente' })
    )
    insert.run(
      'msg_payload_error_text',
      'structworker_payload3',
      'run:run_payload',
      'worker_done',
      'Falha no build',
      'CI quebrou no deploy.',
      'run_payload',
      '2026-12-22 12:01:20',
      JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_inexistente' })
    )
    insert.run(
      'msg_payload_done_positive',
      'structworker_payload4',
      'run:run_payload',
      'worker_done',
      'Corrigi erro de digitação e abri o PR',
      'Tudo verde, sem erros. Também tratei o cancelamento do item 2.',
      'run_payload',
      '2026-12-22 12:01:40',
      JSON.stringify({ outcome: 'succeeded', dispatchId: 'ctx_inexistente' })
    )
    insert.run(
      'msg_payload_handoff',
      'orca_session_id:sess-lead',
      'orca_session_id:sess-dev',
      'handoff',
      'Handoff entre bots',
      'Contexto bot a bot',
      'run_handoff',
      '2026-12-22 12:02:00',
      null
    )
    insert.run(
      'msg_payload_escalation',
      'structworker_payload1',
      'run:run_payload',
      'escalation',
      'Worker stopped on an error without reporting',
      'Sem detalhes',
      'run_payload',
      '2026-12-22 12:03:00',
      JSON.stringify({ turnOutcome: 'failure', dispatchId: 'ctx_inexistente' })
    )
    const events = await readActivityFeed({
      paths,
      knownBots: [
        { id: 'bot-lead', name: 'Team lead-3D', chatId: 'sess-lead', sessionIds: ['sess-lead'] },
        { id: 'bot-dev', name: 'Orca-Dev', chatId: 'sess-dev', sessionIds: ['sess-dev'] }
      ]
    })
    const byId = new Map(events.map((event) => [event.id, event]))
    const failed = byId.get('msg:msg_payload_failed')
    assert.equal(failed?.category, 'workers')
    assert.equal(failed?.outcome, 'error')
    assert.equal(activityBadgeLabel(failed!), 'Erro')
    const success = byId.get('msg:msg_payload_success')
    assert.equal(success?.category, 'workers')
    assert.equal(success?.outcome, 'canceled')
    assert.equal(activityBadgeLabel(success!), 'Cancelado')
    const errorText = byId.get('msg:msg_payload_error_text')
    assert.equal(errorText?.category, 'workers')
    assert.equal(errorText?.outcome, 'error')
    assert.equal(activityBadgeLabel(errorText!), 'Erro')
    const positiveDone = byId.get('msg:msg_payload_done_positive')
    assert.equal(positiveDone?.category, 'workers')
    assert.equal(positiveDone?.outcome, 'done')
    assert.equal(activityBadgeLabel(positiveDone!), 'Concluído')
    assert.equal(byId.get('msg:msg_payload_handoff')?.category, 'handoffs')
    assert.equal(byId.get('msg:msg_payload_escalation')?.category, 'workers')
  } finally {
    orch.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('feed: worker_done succeeded ignora cancelamento citado no body e respeita resumo no subject', () => {
  const events = buildActivityFeed({
    messages: [
      {
        id: 'msg_7f4783f72407',
        from_handle: 'structworker_desvio1',
        to_handle: 'run:run_desvio1',
        type: 'worker_done',
        subject: 'Desvios 1 e 2 corrigidos, CI verde e prova ao vivo',
        body: 'A prova ao vivo mostrou msg:msg_0b01f72fc751 com outcome canceled e resumo Cancelado a pedido do usuario.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:55:16'
      },
      {
        id: 'msg_desvio1_original',
        from_handle: 'structworker_original',
        to_handle: 'run:run_original',
        type: 'worker_done',
        subject: 'Cancelado a pedido do usuário',
        body: 'Detalhes do pedido.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:54:00'
      },
      {
        id: 'msg_empty_subject_body_cancel',
        from_handle: 'structworker_empty_cancel',
        to_handle: 'run:run_empty_cancel',
        type: 'worker_done',
        subject: '',
        body: 'Cancelado a pedido do usuário\nDetalhes...',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:53:00'
      },
      {
        id: 'msg_empty_subject_body_done',
        from_handle: 'structworker_empty_done',
        to_handle: 'run:run_empty_done',
        type: 'worker_done',
        subject: '',
        body: 'Tudo concluído.\nA prova mostrou Cancelado a pedido do usuario.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:52:00'
      },
      {
        id: 'msg_subject_error_build',
        from_handle: 'structworker_build',
        to_handle: 'run:run_build',
        type: 'worker_done',
        subject: 'Falha no build',
        body: 'O build quebrou antes do deploy.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:51:00'
      },
      {
        id: 'msg_subject_error_ci',
        from_handle: 'structworker_ci',
        to_handle: 'run:run_ci',
        type: 'worker_done',
        subject: 'Erro: suíte quebrou no CI',
        body: 'Falhou ao rodar os testes.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:50:00'
      },
      {
        id: 'msg_anti_falso_positivo',
        from_handle: 'structworker_fp',
        to_handle: 'run:run_fp',
        type: 'worker_done',
        subject: 'Corrigi erro de digitação e abri o PR',
        body: 'A prova mostrou outcome canceled e Cancelado a pedido do usuario; o CI teve erro citado.',
        payload: JSON.stringify({ outcome: 'succeeded' }),
        created_at: '2026-12-23 10:49:00'
      }
    ]
  })
  const byId = new Map(events.map((event) => [event.id, event]))

  const regression = byId.get('msg:msg_7f4783f72407')
  assert.equal(regression?.outcome, 'done')
  assert.equal(activityBadgeLabel(regression!), 'Concluído')
  assert.equal(activityBadgeTone(regression!), 'done')

  const original = byId.get('msg:msg_desvio1_original')
  assert.equal(original?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(original!), 'Cancelado')

  const emptySubjectCancel = byId.get('msg:msg_empty_subject_body_cancel')
  assert.equal(emptySubjectCancel?.outcome, 'canceled')
  assert.equal(activityBadgeLabel(emptySubjectCancel!), 'Cancelado')

  const emptySubjectDone = byId.get('msg:msg_empty_subject_body_done')
  assert.equal(emptySubjectDone?.outcome, 'done')
  assert.equal(activityBadgeLabel(emptySubjectDone!), 'Concluído')

  const subjectErrorBuild = byId.get('msg:msg_subject_error_build')
  assert.equal(subjectErrorBuild?.outcome, 'error')
  assert.equal(activityBadgeLabel(subjectErrorBuild!), 'Erro')

  const subjectErrorCi = byId.get('msg:msg_subject_error_ci')
  assert.equal(subjectErrorCi?.outcome, 'error')
  assert.equal(activityBadgeTone(subjectErrorCi!), 'error')

  const antiFalsePositive = byId.get('msg:msg_anti_falso_positivo')
  assert.equal(antiFalsePositive?.outcome, 'done')
  assert.equal(activityBadgeLabel(antiFalsePositive!), 'Concluído')
  assert.equal(activityBadgeTone(antiFalsePositive!), 'done')

  const finishEvents = buildActivityFeed({
    contexts: [
      {
        id: 'ctx_finish',
        assignee_handle: 'structworker_finish',
        creator_orca_session_id: 'sess-lead',
        dispatched_at: '2026-12-23 10:50:00',
        completed_at: '2026-12-23 10:55:00',
        status: 'completed',
        progress_note: 'Desvios 1 e 2 corrigidos.\nA prova mostrou Cancelado a pedido do usuario.'
      }
    ],
    workerStates: [
      {
        dispatch_id: 'ctx_finish',
        state: 'succeeded',
        agent_terminal_handle: 'structworker_finish'
      }
    ]
  })
  const finish = finishEvents.find((event) => event.id === 'worker:finish:ctx_finish')
  assert.equal(finish?.outcome, 'done')
  assert.equal(activityBadgeLabel(finish!), 'Concluído')
})
