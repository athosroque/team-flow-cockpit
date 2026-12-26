import { execFile } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import type { LocalUsageDbPaths } from './local-usage'
import { createBridge } from './orca-cli-bridge'
import { readWorkerReport } from './worker-report-reader'
import { renderWorkerReportHtml, workerShowCommand } from './worker-report-view'

function createFixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-worker-report-'))
  const paths: LocalUsageDbPaths = {
    orchestrationDb: path.join(dir, 'orchestration.db'),
    botItemsDb: path.join(dir, 'bot-items.sqlite'),
    agentSessionDomainDb: path.join(dir, 'agent-session-domain.db'),
    opencodeDb: path.join(dir, 'opencode.db')
  }
  const orchDb = new DatabaseSync(paths.orchestrationDb)
  orchDb.exec(`
    CREATE TABLE dispatch_contexts (
      id TEXT PRIMARY KEY,
      task_id TEXT,
      assignee_handle TEXT,
      assignee_orca_session_id TEXT,
      dispatched_at TEXT,
      completed_at TEXT,
      status TEXT,
      origin_ref TEXT,
      progress_note TEXT
    );
    CREATE TABLE worker_dispatches (
      dispatch_id TEXT PRIMARY KEY,
      state TEXT,
      stage TEXT,
      worktree_id TEXT,
      agent_terminal_handle TEXT,
      start_options TEXT,
      last_error TEXT,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE worker_dock_facts (
      dispatch_id TEXT PRIMARY KEY,
      state TEXT,
      report_id TEXT,
      model TEXT,
      reason TEXT,
      changed_at INTEGER,
      settlement TEXT
    );
    CREATE TABLE worker_terminal_resources (
      id TEXT PRIMARY KEY,
      origin_dispatch_id TEXT,
      owner_dispatch_id TEXT,
      worktree_id TEXT,
      terminal_handle TEXT,
      ownership_state TEXT
    );
    CREATE TABLE message_dispatch_provenance (
      message_id TEXT PRIMARY KEY,
      dispatch_id TEXT,
      task_id TEXT
    );
    CREATE TABLE messages (
      id TEXT NOT NULL UNIQUE,
      from_handle TEXT NOT NULL,
      to_handle TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'status',
      created_at TEXT NOT NULL DEFAULT '',
      sequence INTEGER PRIMARY KEY AUTOINCREMENT
    );
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      task_title TEXT,
      display_name TEXT,
      status TEXT,
      result TEXT,
      created_at TEXT,
      completed_at TEXT
    );
  `)
  const itemsDb = new DatabaseSync(paths.botItemsDb)
  itemsDb.exec(`
    CREATE TABLE items (
      uid TEXT PRIMARY KEY,
      number INTEGER NOT NULL,
      owner_bot_id TEXT NOT NULL
    );
    CREATE TABLE item_links (
      item_uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      added_event INTEGER NOT NULL DEFAULT 1
    );
  `)
  const worktreeDir = path.join(dir, 'release-v1.3.0')
  const gitDir = path.join(dir, 'git-worktrees', 'release-v1.3.0')
  mkdirSync(worktreeDir, { recursive: true })
  mkdirSync(gitDir, { recursive: true })
  writeFileSync(path.join(worktreeDir, '.git'), `gitdir: ${gitDir}\n`, 'utf8')
  writeFileSync(path.join(gitDir, 'HEAD'), 'ref: refs/heads/release-v1.3.0\n', 'utf8')
  return {
    dir,
    paths,
    worktreeDir,
    orchDb,
    itemsDb,
    insertReportDispatch() {
      orchDb
        .prepare(
          'INSERT INTO dispatch_contexts (id, task_id, assignee_handle, dispatched_at, completed_at, status, origin_ref, progress_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          'ctx_report',
          'task_report',
          'structworker_report',
          '2026-12-20 23:54:24',
          '2026-12-21T00:01:31.757Z',
          'completed',
          'bot-item:uid-119',
          'Relatório do worker'
        )
      orchDb
        .prepare(
          'INSERT INTO worker_dispatches (dispatch_id, state, stage, worktree_id, agent_terminal_handle, start_options, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          'ctx_report',
          'succeeded',
          'settled',
          `repo::${worktreeDir}`,
          'structworker_report',
          JSON.stringify({
            launch: {
              requested: { agent: 'opencode', model: 'opencode-go/deepseek-v4.1-flash#high' },
              effective: { agent: 'opencode', model: 'opencode-go/deepseek-v4.1-flash#high' }
            }
          }),
          '2026-12-20 23:54:24',
          '2026-12-21T00:01:31.758Z'
        )
      orchDb
        .prepare(
          'INSERT INTO worker_dock_facts (dispatch_id, state, report_id, model, changed_at, settlement) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(
          'ctx_report',
          'succeeded',
          'msg_report',
          'opencode-go/deepseek-v4.1-flash#high',
          Date.UTC(2026, 11, 21, 0, 1, 31),
          'succeeded'
        )
      orchDb
        .prepare(
          'INSERT INTO messages (id, from_handle, to_handle, subject, body, type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          'msg_report',
          'structworker_report',
          'run:run_1',
          'Release publicada',
          'Corpo **completo**\n\n- item 1',
          'worker_done',
          '2026-12-21 00:01:31'
        )
      orchDb
        .prepare(
          'INSERT INTO message_dispatch_provenance (message_id, dispatch_id, task_id) VALUES (?, ?, ?)'
        )
        .run('msg_report', 'ctx_report', 'task_report')
      itemsDb
        .prepare('INSERT INTO items (uid, number, owner_bot_id) VALUES (?, ?, ?)')
        .run('uid-119', 119, 'bot-team-lead')
      itemsDb
        .prepare('INSERT INTO item_links (item_uid, kind, ref) VALUES (?, ?, ?)')
        .run('uid-119', 'pr', 'athosroque/team-flow-cockpit#17')
    },
    insertNoReportDispatch() {
      orchDb
        .prepare(
          'INSERT INTO dispatch_contexts (id, task_id, assignee_handle, dispatched_at, completed_at, status, origin_ref, progress_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          'ctx_noreport',
          'task_noreport',
          'structworker_noreport',
          '2026-12-20 20:00:00',
          null,
          'dispatched',
          null,
          null
        )
      orchDb
        .prepare(
          'INSERT INTO worker_dispatches (dispatch_id, state, stage, worktree_id, agent_terminal_handle, start_options, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          'ctx_noreport',
          'stop_unknown',
          'process_stopped',
          'repo::C:/removed/worktree',
          'structworker_noreport',
          '{}',
          '2026-12-20 20:00:00',
          '2026-12-20 20:10:00'
        )
    },
    close() {
      itemsDb.close()
      orchDb.close()
    }
  }
}

test('worker-report-reader: lê worker_done, status, modelo, tempos BRT, worktree/branch e PR', async () => {
  const fx = createFixture()
  try {
    fx.insertReportDispatch()
    const details = await readWorkerReport(
      { dispatchId: 'ctx_report', workerLabel: 'Worker #1' },
      { paths: fx.paths }
    )
    assert.equal(details.found, true)
    assert.equal(details.workerLabel, 'Worker #1')
    assert.equal(details.subject, 'Release publicada')
    assert.equal(details.body, 'Corpo **completo**\n\n- item 1')
    assert.equal(details.reportMessageId, 'msg_report')
    assert.equal(details.reportType, 'worker_done')
    assert.equal(details.dockState, 'succeeded')
    assert.equal(details.workerState, 'succeeded')
    assert.equal(details.dispatchStatus, 'completed')
    assert.equal(details.model, 'opencode-go/deepseek-v4.1-flash')
    assert.equal(details.effort, 'high')
    assert.ok(details.modelLabel?.includes('deepseek-v4.1-flash'))
    assert.equal(details.startedAtMs, Date.UTC(2026, 11, 20, 23, 54, 24))
    assert.equal(details.completedAtMs, Date.UTC(2026, 11, 21, 0, 1, 31, 757))
    assert.equal(details.durationMs, Date.UTC(2026, 11, 21, 0, 1, 31, 757) - Date.UTC(2026, 11, 20, 23, 54, 24))
    assert.equal(details.worktreePath, fx.worktreeDir)
    assert.equal(details.worktreeExists, true)
    assert.equal(details.branch, 'release-v1.3.0')
    assert.equal(details.prUrl, 'https://github.com/athosroque/team-flow-cockpit/pull/17')
    assert.equal(details.prLabel, 'athosroque/team-flow-cockpit#17')
    assert.equal(details.itemNumber, 119)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('worker-report-view: renderiza relatório salvo com metadados e link do PR; worktree só com worker ativo e worktree existente', () => {
  const details = {
    dispatchId: 'ctx_report',
    found: true,
    workerLabel: 'Worker #1',
    itemNumber: 119,
    subject: 'Release publicada',
    body: 'Corpo **completo**\n\n- item 1',
    statusRaw: 'succeeded',
    dockState: 'succeeded',
    workerState: 'succeeded',
    dispatchStatus: 'completed',
    model: 'opencode-go/deepseek-v4.1-flash',
    effort: 'high',
    modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
    startedAtMs: Date.UTC(2026, 11, 20, 23, 54, 24),
    completedAtMs: Date.UTC(2026, 11, 21, 0, 1, 31, 757),
    durationMs: Date.UTC(2026, 11, 21, 0, 1, 31, 757) - Date.UTC(2026, 11, 20, 23, 54, 24),
    worktreeId: 'repo::C:/work/release-v1.3.0',
    worktreePath: 'C:/work/release-v1.3.0',
    worktreeExists: true,
    branch: 'release-v1.3.0',
    prUrl: 'https://github.com/athosroque/team-flow-cockpit/pull/17',
    prLabel: 'PR #17'
  }
  const input = {
    dispatchId: 'ctx_report',
    workerLabel: 'Worker #1',
    itemNumber: 119,
    workspaceLabel: 'release-v1.3.0',
    workspaceId: 'repo::C:/work/release-v1.3.0'
  }
  const html = renderWorkerReportHtml(details, input)
  assert.ok(html.includes('Relatório final · Worker #1'))
  assert.ok(html.includes('Release publicada'))
  assert.ok(html.includes('<strong>completo</strong>'))
  assert.ok(html.includes('Concluído'))
  assert.ok(html.includes('deepseek-v4.1-flash'))
  assert.ok(html.includes('20/12/2026 20:54 BRT'))
  assert.ok(html.includes('20/12/2026 21:01 BRT'))
  assert.ok(html.includes('duração 7m8s'))
  assert.ok(html.includes('release-v1.3.0'))
  assert.ok(html.includes('branch release-v1.3.0'))
  assert.ok(html.includes('https://github.com/athosroque/team-flow-cockpit/pull/17'))
  assert.equal(html.includes('>Worktree ↗</button>'), false)
  assert.equal(html.includes('data-open-workspace'), false)
  assert.ok(html.includes('data-copy-dispatch-id="ctx_report"'))
  assert.ok(html.includes('data-close-worker-report="1"'))

  const activeByState = renderWorkerReportHtml(
    { ...details, workerState: 'working', dockState: 'working', dispatchStatus: 'dispatched' },
    input
  )
  assert.ok(activeByState.includes('data-open-workspace="repo::C:/work/release-v1.3.0"'))
  assert.ok(activeByState.includes('>Worktree ↗</button>'))
  assert.ok(activeByState.includes('data-open-exec-state="active"'))

  const activeBySnapshot = renderWorkerReportHtml(details, { ...input, executionActive: true })
  assert.ok(activeBySnapshot.includes('>Worktree ↗</button>'))

  const endedBySnapshot = renderWorkerReportHtml(
    { ...details, workerState: 'working', dockState: 'working' },
    { ...input, executionActive: false }
  )
  assert.equal(endedBySnapshot.includes('>Worktree ↗</button>'), false)
  assert.equal(endedBySnapshot.includes('data-open-workspace'), false)

  const removed = renderWorkerReportHtml({ ...details, worktreeExists: false }, input)
  assert.equal(removed.includes('>Worktree ↗</button>'), false)
  assert.equal(removed.includes('data-open-workspace'), false)
  assert.ok(removed.includes('worktree removida do disco'))
})

test('worker-report-reader/view: sem relatório salvo mostra fallback claro e comando worker-show copiável', async () => {
  const fx = createFixture()
  try {
    fx.insertNoReportDispatch()
    const details = await readWorkerReport(
      { dispatchId: 'ctx_noreport', workerLabel: 'Worker #1' },
      { paths: fx.paths, pathExists: () => false }
    )
    assert.equal(details.found, true)
    assert.equal(details.subject, undefined)
    assert.equal(details.body, undefined)
    assert.equal(details.worktreeExists, false)
    const html = renderWorkerReportHtml(details, {
      dispatchId: 'ctx_noreport',
      workerLabel: 'Worker #1'
    })
    assert.ok(html.includes('Relatório final não registrado'))
    assert.ok(html.includes('orca orchestration worker-show --dispatch ctx_noreport'))
    assert.ok(
      html.includes(
        'data-copy-command="orca orchestration worker-show --dispatch ctx_noreport"'
      )
    )
    assert.equal(html.includes('>Worktree ↗</button>'), false)
    assert.equal(workerShowCommand('ctx_x'), 'orca orchestration worker-show --dispatch ctx_x')
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('worker-report-reader: dispatch ausente degrada para fallback sem lançar', async () => {
  const fx = createFixture()
  try {
    const details = await readWorkerReport(
      { dispatchId: 'ctx_missing', workerLabel: 'Worker #1' },
      { paths: fx.paths }
    )
    assert.equal(details.found, false)
    const html = renderWorkerReportHtml(details, {
      dispatchId: 'ctx_missing',
      workerLabel: 'Worker #1'
    })
    assert.ok(html.includes('Relatório final não registrado'))
    assert.ok(html.includes('orca orchestration worker-show --dispatch ctx_missing'))
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('worker-report-reader: handle reutilizado não herda worker_done de outro dispatch e usa fallback copiável', async () => {
  const fx = createFixture()
  try {
    const handle = 'structworker_shared'
    const insertCtx = fx.orchDb.prepare(
      'INSERT INTO dispatch_contexts (id, task_id, assignee_handle, dispatched_at, completed_at, status, origin_ref, progress_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    const insertDispatch = fx.orchDb.prepare(
      'INSERT INTO worker_dispatches (dispatch_id, state, stage, worktree_id, agent_terminal_handle, start_options, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    const insertFacts = fx.orchDb.prepare(
      'INSERT INTO worker_dock_facts (dispatch_id, state, report_id, model, changed_at, settlement) VALUES (?, ?, ?, ?, ?, ?)'
    )
    const insertMessage = fx.orchDb.prepare(
      'INSERT INTO messages (id, from_handle, to_handle, subject, body, type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    const insertProvenance = fx.orchDb.prepare(
      'INSERT INTO message_dispatch_provenance (message_id, dispatch_id, task_id) VALUES (?, ?, ?)'
    )

    for (const [id, taskId, state, status] of [
      ['ctx_reused_stopped', 'task_reused_stopped', 'stopped', 'failed'],
      ['ctx_reused_escalated', 'task_reused_escalated', 'failed', 'failed'],
      ['ctx_reused_provenance', 'task_reused_provenance', 'succeeded', 'completed']
    ] as const) {
      insertCtx.run(
        id,
        taskId,
        handle,
        '2026-12-21 01:27:30',
        '2026-12-21T01:29:24.842Z',
        status,
        null,
        null
      )
      insertDispatch.run(
        id,
        state,
        'settled',
        'repo::C:/reused/worktree',
        handle,
        '{}',
        '2026-12-21 01:27:30',
        '2026-12-21T01:29:24.841Z'
      )
    }
    insertCtx.run(
      'ctx_reused_owner',
      'task_reused_owner',
      handle,
      '2026-12-20 23:00:00',
      '2026-12-21T01:30:00Z',
      'completed',
      null,
      null
    )
    insertDispatch.run(
      'ctx_reused_owner',
      'succeeded',
      'settled',
      'repo::C:/reused/worktree',
      handle,
      '{}',
      '2026-12-20 23:00:00',
      '2026-12-21T01:30:00Z'
    )

    insertFacts.run(
      'ctx_reused_owner',
      'succeeded',
      'msg_owner_report',
      'opencode-go/deepseek-v4.1-flash',
      Date.UTC(2026, 11, 21, 1, 30, 0),
      null
    )
    insertFacts.run('ctx_reused_provenance', 'succeeded', null, null, Date.UTC(2026, 11, 21, 1, 10, 0), null)
    insertFacts.run('ctx_reused_stopped', 'stopped', null, null, Date.UTC(2026, 11, 21, 1, 29, 24), 'stopped')
    insertFacts.run('ctx_reused_escalated', 'failed', null, null, Date.UTC(2026, 11, 21, 1, 29, 24), 'failed')

    insertMessage.run(
      'msg_provenance_report',
      handle,
      'run:run_x',
      'Relatório próprio via provenance',
      'Corpo próprio do dispatch retomado',
      'worker_done',
      '2026-12-21 01:10:00'
    )
    insertProvenance.run('msg_provenance_report', 'ctx_reused_provenance', 'task_reused_provenance')
    insertMessage.run(
      'msg_reused_escalation',
      handle,
      'run:run_x',
      'Worker lost without reporting',
      'escalation do worker perdido',
      'escalation',
      '2026-12-21 01:29:20'
    )
    insertProvenance.run('msg_reused_escalation', 'ctx_reused_escalated', 'task_reused_escalated')
    insertMessage.run(
      'msg_owner_report',
      handle,
      'run:run_x',
      'PR #18 pronto com CI verde e plugin dev no ar',
      'Corpo do Worker #2',
      'worker_done',
      '2026-12-21 01:30:00'
    )
    insertProvenance.run('msg_owner_report', 'ctx_reused_owner', 'task_reused_owner')

    const stopped = await readWorkerReport(
      { dispatchId: 'ctx_reused_stopped', workerLabel: 'Worker #3' },
      { paths: fx.paths }
    )
    assert.equal(stopped.found, true)
    assert.equal(stopped.subject, undefined)
    assert.equal(stopped.body, undefined)
    assert.equal(stopped.reportMessageId, undefined)
    const stoppedHtml = renderWorkerReportHtml(stopped, {
      dispatchId: 'ctx_reused_stopped',
      workerLabel: 'Worker #3'
    })
    assert.ok(stoppedHtml.includes('Relatório final não registrado'))
    assert.ok(
      stoppedHtml.includes(
        'data-copy-command="orca orchestration worker-show --dispatch ctx_reused_stopped"'
      )
    )
    assert.equal(stoppedHtml.includes('PR #18 pronto com CI verde e plugin dev no ar'), false)
    assert.equal(stoppedHtml.includes('Corpo do Worker #2'), false)

    const escalated = await readWorkerReport(
      { dispatchId: 'ctx_reused_escalated', workerLabel: 'Worker #1' },
      { paths: fx.paths }
    )
    assert.equal(escalated.subject, undefined)
    assert.equal(escalated.body, undefined)
    assert.equal(escalated.reportMessageId, undefined)
    const escalatedHtml = renderWorkerReportHtml(escalated, {
      dispatchId: 'ctx_reused_escalated',
      workerLabel: 'Worker #1'
    })
    assert.ok(escalatedHtml.includes('Relatório final não registrado'))
    assert.ok(
      escalatedHtml.includes(
        'data-copy-command="orca orchestration worker-show --dispatch ctx_reused_escalated"'
      )
    )
    assert.equal(escalatedHtml.includes('Worker lost without reporting'), false)
    assert.equal(escalatedHtml.includes('PR #18 pronto com CI verde e plugin dev no ar'), false)

    const own = await readWorkerReport(
      { dispatchId: 'ctx_reused_provenance', workerLabel: 'Worker #1' },
      { paths: fx.paths }
    )
    assert.equal(own.subject, 'Relatório próprio via provenance')
    assert.equal(own.body, 'Corpo próprio do dispatch retomado')
    assert.equal(own.reportMessageId, 'msg_provenance_report')
    assert.equal(own.reportType, 'worker_done')

    const owner = await readWorkerReport(
      { dispatchId: 'ctx_reused_owner', workerLabel: 'Worker #2' },
      { paths: fx.paths }
    )
    assert.equal(owner.subject, 'PR #18 pronto com CI verde e plugin dev no ar')
    assert.equal(owner.body, 'Corpo do Worker #2')
    assert.equal(owner.reportMessageId, 'msg_owner_report')
    const ownerHtml = renderWorkerReportHtml(owner, {
      dispatchId: 'ctx_reused_owner',
      workerLabel: 'Worker #2'
    })
    assert.ok(ownerHtml.includes('PR #18 pronto com CI verde e plugin dev no ar'))
    assert.ok(ownerHtml.includes('Corpo do Worker #2'))
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 168: Retorno separa assunto colado ao corpo e não repete o assunto no corpo', () => {
  const html = renderWorkerReportHtml(
    {
      dispatchId: 'ctx_glue_168',
      found: true,
      subject: 'Entrega pronta',
      body: 'Entrega prontaCorpo detalhado do worker'
    },
    { dispatchId: 'ctx_glue_168' }
  )
  assert.ok(html.includes('Entrega pronta'))
  assert.ok(html.includes('Corpo detalhado do worker'))
  assert.equal(html.includes('Entrega prontaCorpo'), false)
})

test('bridge openBotChat abre o chat específico do bot local via CLI e devolve erro claro quando falha', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args.includes('fail-chat')) {
      cb(new Error('chat sumiu'), '', 'chat sumiu')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: { focused: true } }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'local'
  })
  const opened = await bridge.openBotChat('Orca-Dev', 'd11e1255-fe71-41ab-8814-15ad5ad36062')
  assert.deepEqual(opened, { ok: true })
  assert.deepEqual(calls[0], [
    'bot',
    'chats',
    'open',
    'd11e1255-fe71-41ab-8814-15ad5ad36062',
    '--bot',
    'Orca-Dev',
    '--focus',
    '--json'
  ])
  const failed = await bridge.openBotChat('Orca-Dev', 'fail-chat')
  assert.equal(failed.ok, false)
  assert.ok(failed.error && failed.error.includes('chat sumiu'))
  const invalid = await bridge.openBotChat('', '')
  assert.equal(invalid.ok, false)
})
