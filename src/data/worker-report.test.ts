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

test('worker-report-view: renderiza relatório salvo com metadados e link do PR; worktree só quando existe', () => {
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
  assert.ok(html.includes('data-open-workspace="repo::C:/work/release-v1.3.0"'))
  assert.ok(html.includes('>Worktree ↗</button>'))
  assert.ok(html.includes('data-copy-dispatch-id="ctx_report"'))
  assert.ok(html.includes('data-close-worker-report="1"'))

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
