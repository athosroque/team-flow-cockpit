import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import type { LocalUsageDbPaths } from './local-usage'
import {
  composeWorkerToolLog,
  mergeLiveActionIntoToolLog,
  parseAntigravityToolTranscript,
  parseOpencodeToolParts,
  readWorkerToolLogs,
  truncateToolTarget,
  type OpencodePartRow
} from './worker-tool-log'

const T = (hourUtc: number, minute: number, second = 0) =>
  Date.UTC(2026, 11, 22, hourUtc, minute, second)

function opcodePart(
  sessionId: string,
  timeCreated: number,
  tool: string,
  status: string,
  input: Record<string, unknown>,
  extra: Record<string, unknown> = {}
): OpencodePartRow & { sessionId: string } {
  return {
    sessionId,
    time_created: timeCreated,
    data: JSON.stringify({
      type: 'tool',
      tool,
      callID: `call_${timeCreated}`,
      state: {
        status,
        input,
        time: { start: timeCreated },
        ...extra
      }
    })
  }
}

function createFixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-tools-'))
  const paths: LocalUsageDbPaths = {
    orchestrationDb: path.join(dir, 'orchestration.db'),
    botItemsDb: path.join(dir, 'bot-items.sqlite'),
    agentSessionDomainDb: path.join(dir, 'agent-session-domain.db'),
    opencodeDb: path.join(dir, 'opencode.db')
  }
  const orch = new DatabaseSync(paths.orchestrationDb)
  orch.exec(`
    CREATE TABLE dispatch_contexts (
      id TEXT PRIMARY KEY,
      assignee_orca_session_id TEXT,
      dispatched_at TEXT
    );
  `)
  const insertContext = orch.prepare(
    'INSERT INTO dispatch_contexts (id, assignee_orca_session_id, dispatched_at) VALUES (?, ?, ?)'
  )
  insertContext.run('ctx_oc', 'sess-oc', '2026-12-22 12:00:00')
  insertContext.run('ctx_ag', 'sess-ag', '2026-12-22 12:00:00')
  insertContext.run('ctx_ag_false', 'sess-ag', '2026-12-22 12:00:00')
  insertContext.run('ctx_ag_missing', 'sess-ag-missing', '2026-12-22 12:00:00')
  insertContext.run('ctx_nodispatch', 'sess-oc', null)

  const domain = new DatabaseSync(paths.agentSessionDomainDb)
  domain.exec(`
    CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
  `)
  const insertDomain = domain.prepare(
    'INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)'
  )
  const chain = (provider: string, nativeId: string) =>
    JSON.stringify({
      provider,
      providerHandleChain: [{ handle: { transport: 'acp', nativeId } }]
    })
  insertDomain.run('sess-oc', chain('opencode', 'ses_native_oc'))
  insertDomain.run('sess-ag', chain('antigravity', 'ag-native-1'))
  insertDomain.run('sess-ag-missing', chain('antigravity', 'ag-missing'))

  const oc = new DatabaseSync(paths.opencodeDb)
  oc.exec(`
    CREATE TABLE part (
      id TEXT PRIMARY KEY,
      message_id TEXT,
      session_id TEXT,
      time_created INTEGER,
      data TEXT
    );
  `)
  const insertPart = oc.prepare(
    'INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)'
  )
  const start = T(12, 0)
  const rows: (OpencodePartRow & { sessionId: string })[] = [
    opcodePart('ses_native_oc', start - 1_000, 'bash', 'completed', { command: 'old command' }),
    opcodePart('ses_native_oc', start + 1_000, 'bash', 'completed', { command: '  npm \n test  ' }),
    opcodePart('ses_native_oc', start + 2_000, 'bash', 'completed', { command: 'npm test' }),
    opcodePart('ses_native_oc', start + 3_000, 'read', 'completed', {
      filePath: 'C:/repo/src/a.ts'
    }),
    opcodePart(
      'ses_native_oc',
      start + 4_000,
      'edit',
      'error',
      { filePath: 'C:/repo/src/b.ts' },
      { error: 'oldString not found' }
    ),
    opcodePart('ses_native_oc', start + 5_000, 'write', 'completed', {
      filePath: 'C:/repo/src/c.ts'
    }),
    opcodePart('ses_native_oc', start + 6_000, 'bash', 'running', { command: 'sleep 60' }),
    opcodePart('ses_native_oc', start + 7_000, 'grep', 'completed', { pattern: 'foo' }),
    opcodePart('ses_native_oc', T(12, 11), 'bash', 'completed', { command: 'future event' })
  ]
  rows.forEach((row, index) => {
    insertPart.run(`prt_${index}`, `msg_${index}`, row.sessionId, row.time_created, row.data)
  })
  insertPart.run(
    'prt_non_tool',
    'msg_x',
    'ses_native_oc',
    start + 7_500,
    JSON.stringify({ type: 'text', text: 'ignorar' })
  )

  const agySessionsDir = path.join(dir, 'agy-sessions')
  const transcriptDir = path.join(
    agySessionsDir,
    'hash-1',
    'brain',
    'ag-native-1',
    '.system_generated',
    'logs'
  )
  mkdirSync(transcriptDir, { recursive: true })
  const transcriptPath = path.join(transcriptDir, 'transcript.jsonl')
  const transcriptLines = [
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-22T11:59:00Z',
      tool_calls: [{ name: 'run_command', args: { CommandLine: '"echo before"' } }]
    },
    {
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      exit_code: 0,
      created_at: '2026-12-22T11:59:01Z',
      content: 'ok'
    },
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-22T12:00:01Z',
      tool_calls: [
        { name: 'run_command', args: { CommandLine: '"echo hi"' } },
        { name: 'read_file', args: { Path: '"C:/repo/x.ts"' } }
      ]
    },
    {
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      exit_code: 0,
      created_at: '2026-12-22T12:00:01Z',
      content: 'hi'
    },
    {
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      exit_code: 1,
      created_at: '2026-12-22T12:00:02Z',
      content: 'not found'
    },
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-22T12:00:03Z',
      tool_calls: [{ name: 'run_command', args: { CommandLine: '"npm run lint"' } }]
    },
    {
      source: 'MODEL',
      type: 'GENERIC',
      status: 'ERROR',
      error: 'boom',
      created_at: '2026-12-22T12:00:03Z',
      content: 'erro'
    },
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-22T12:00:04Z',
      tool_calls: [{ name: 'run_command', args: { CommandLine: '"sem resultado"' } }]
    },
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: 'invalid',
      tool_calls: [{ name: 'run_command', args: { CommandLine: '"sem timestamp"' } }]
    }
  ]
  writeFileSync(
    transcriptPath,
    `${transcriptLines.map((line) => JSON.stringify(line)).join('\n')}\n`,
    'utf8'
  )

  return {
    dir,
    paths,
    agySessionsDir,
    start,
    close() {
      orch.close()
      domain.close()
      oc.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('mini-log: parse OpenCode + compose aplica janela, dedupe consecutivo, teto 5 e BRT', () => {
  const events = parseOpencodeToolParts([
    {
      time_created: T(12, 0, 1),
      data: JSON.stringify({
        type: 'tool',
        tool: 'bash',
        state: { status: 'completed', input: { command: `  npm   test\n${'x'.repeat(100)}` } }
      })
    },
    {
      time_created: T(12, 0, 2),
      data: JSON.stringify({
        type: 'tool',
        tool: 'read',
        state: { status: 'completed', input: { filePath: 'C:/repo/a.ts' } }
      })
    },
    {
      time_created: T(12, 0, 3),
      data: JSON.stringify({
        type: 'tool',
        tool: 'edit',
        state: { status: 'error', input: { filePath: 'C:/repo/b.ts' }, error: 'fail' }
      })
    },
    {
      time_created: T(12, 0, 4),
      data: JSON.stringify({
        type: 'tool',
        tool: 'bash',
        state: { status: 'running', input: { command: 'sleep 1' } }
      })
    },
    {
      time_created: T(12, 0, 5),
      data: JSON.stringify({ type: 'text', text: 'não é tool' })
    },
    {
      time_created: T(12, 0, 6),
      data: JSON.stringify({
        type: 'tool',
        tool: 'grep',
        state: { status: 'completed', input: { pattern: 'foo' } }
      })
    }
  ])
  assert.equal(events.length, 4)
  assert.equal(events[0]?.target.length, 70)
  assert.equal(events[0]?.target.includes('\n'), false)
  assert.equal(events[0]?.status, 'ok')
  assert.equal(events[2]?.status, 'error')

  const log = composeWorkerToolLog({
    telemetryAvailable: true,
    events,
    startMs: T(12, 0, 0),
    nowMs: T(12, 1, 0)
  })
  assert.equal(log.telemetryAvailable, true)
  assert.equal(log.entries.length, 4)
  assert.deepEqual(
    log.entries.map((entry) => [entry.tool, entry.status]),
    [
      ['grep', 'ok'],
      ['edit', 'error'],
      ['read', 'ok'],
      ['bash', 'ok']
    ]
  )
  assert.equal(log.entries[0]?.timeBrt, '09:00:06')
  assert.equal(log.entries[0]?.timestampMs, T(12, 0, 6))

  const beforeStart = composeWorkerToolLog({
    telemetryAvailable: true,
    events,
    startMs: T(12, 0, 2),
    nowMs: T(12, 0, 10)
  })
  assert.deepEqual(
    beforeStart.entries.map((entry) => entry.tool),
    ['grep', 'edit', 'read']
  )
  const afterNow = composeWorkerToolLog({
    telemetryAvailable: true,
    events,
    startMs: T(12, 0, 0),
    nowMs: T(12, 0, 2)
  })
  assert.deepEqual(
    afterNow.entries.map((entry) => entry.tool),
    ['read', 'bash']
  )

  const duplicate = composeWorkerToolLog({
    telemetryAvailable: true,
    startMs: T(12, 0, 0),
    nowMs: T(12, 0, 10),
    events: [
      { timestampMs: T(12, 0, 1), tool: 'bash', target: 'npm test', status: 'ok' },
      { timestampMs: T(12, 0, 2), tool: 'bash', target: 'npm test', status: 'ok' },
      { timestampMs: T(12, 0, 3), tool: 'read', target: 'a.ts', status: 'ok' },
      { timestampMs: T(12, 0, 4), tool: 'bash', target: 'npm test', status: 'ok' }
    ]
  })
  assert.deepEqual(
    duplicate.entries.map((entry) => [entry.tool, entry.timestampMs]),
    [
      ['bash', T(12, 0, 4)],
      ['read', T(12, 0, 3)],
      ['bash', T(12, 0, 2)]
    ]
  )

  const cap = composeWorkerToolLog({
    telemetryAvailable: true,
    startMs: T(12, 0, 0),
    nowMs: T(12, 0, 20),
    events: Array.from({ length: 7 }, (_, index) => ({
      timestampMs: T(12, 0, index + 1),
      tool: 'bash',
      target: `cmd ${index}`,
      status: 'ok' as const
    }))
  })
  assert.equal(cap.entries.length, 5)
  assert.equal(cap.entries[0]?.target, 'cmd 6')
  assert.equal(cap.entries[4]?.target, 'cmd 2')
})

test('mini-log: Antigravity parseia tool_calls reais e status do resultado; sem resultado não inventa', () => {
  const raw = [
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-22T12:00:01Z',
      tool_calls: [
        { name: 'run_command', args: { CommandLine: '"echo hi"' } },
        { name: 'read_file', args: { Path: '"C:/repo/x.ts"' } }
      ]
    },
    { source: 'MODEL', type: 'GENERIC', status: 'DONE', exit_code: 0, created_at: '2026-12-22T12:00:01Z' },
    { source: 'MODEL', type: 'GENERIC', status: 'DONE', exit_code: 2, created_at: '2026-12-22T12:00:02Z' },
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-22T12:00:03Z',
      tool_calls: [{ name: 'run_command', args: { CommandLine: '"npm run lint"' } }]
    },
    { source: 'SYSTEM', type: 'ERROR_MESSAGE', status: 'DONE', created_at: '2026-12-22T12:00:03Z' },
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-22T12:00:04Z',
      tool_calls: [{ name: 'run_command', args: { CommandLine: '"pendente"' } }]
    }
  ]
    .map((line) => JSON.stringify(line))
    .join('\n')
  const events = parseAntigravityToolTranscript(raw, {
    startMs: T(12, 0, 0),
    endMs: T(12, 1, 0)
  })
  assert.deepEqual(
    events.map((event) => [event.tool, event.target, event.status]),
    [
      ['run_command', 'echo hi', 'ok'],
      ['read_file', 'C:/repo/x.ts', 'error'],
      ['run_command', 'npm run lint', 'error']
    ]
  )
})

test('mini-log: mergeLiveAction usa live do worktree ps sem apagar indisponibilidade', () => {
  const state = {
    telemetryAvailable: true,
    entries: [
      { timestampMs: T(12, 0, 5), timeBrt: '09:00:05', tool: 'read', target: 'a.ts', status: 'ok' as const },
      { timestampMs: T(12, 0, 4), timeBrt: '09:00:04', tool: 'bash', target: 'npm test', status: 'ok' as const }
    ]
  }
  const merged = mergeLiveActionIntoToolLog(
    state,
    { toolName: 'bash', toolInput: 'git status', timestampMs: T(12, 0, 6) },
    { startMs: T(12, 0, 0), nowMs: T(12, 0, 10) }
  )
  assert.equal(merged.telemetryAvailable, true)
  assert.deepEqual(
    merged.entries.map((entry) => [entry.tool, entry.status]),
    [
      ['bash', 'live'],
      ['read', 'ok'],
      ['bash', 'ok']
    ]
  )
  assert.equal(merged.entries[0]?.timeBrt, '09:00:06')

  const unavailable = mergeLiveActionIntoToolLog(
    undefined,
    { toolName: 'bash', toolInput: 'pwd', timestampMs: T(12, 0, 6) },
    { nowMs: T(12, 0, 10) }
  )
  assert.equal(unavailable.telemetryAvailable, false)
  assert.equal(unavailable.entries.length, 1)
  assert.equal(unavailable.entries[0]?.status, 'live')
  assert.equal(
    mergeLiveActionIntoToolLog(undefined, undefined, { nowMs: T(12, 0, 10) }).entries.length,
    0
  )
  const outOfWindow = mergeLiveActionIntoToolLog(
    state,
    { toolName: 'bash', toolInput: 'antigo', timestampMs: T(11, 59, 0) },
    { startMs: T(12, 0, 0), nowMs: T(12, 0, 10) }
  )
  assert.equal(outOfWindow.entries.some((entry) => entry.status === 'live'), false)
  assert.equal(truncateToolTarget(`a\nb ${'c'.repeat(80)}`).length, 70)
})

test('mini-log: readWorkerToolLogs lê OpenCode/Antigravity read-only com janela e indisponibilidade explícita', async () => {
  const fx = createFixture()
  try {
    const now = T(12, 10)
    const states = await readWorkerToolLogs({
      now,
      paths: fx.paths,
      antigravitySessionsDir: fx.agySessionsDir,
      workers: [
        { dispatchId: 'ctx_oc', agent: 'opencode' },
        { dispatchId: 'ctx_ag', agent: 'antigravity', chatTelemetryAvailable: true },
        { dispatchId: 'ctx_ag_false', agent: 'antigravity', chatTelemetryAvailable: false },
        { dispatchId: 'ctx_ag_missing', agent: 'antigravity', chatTelemetryAvailable: true },
        { dispatchId: 'ctx_nodispatch', agent: 'opencode' },
        {
          dispatchId: 'ctx_live_only',
          agent: 'opencode',
          liveAction: { toolName: 'bash', toolInput: 'git status', timestampMs: now }
        }
      ]
    })

    assert.deepEqual(
      Object.keys(states).sort(),
      ['ctx_ag', 'ctx_ag_false', 'ctx_ag_missing', 'ctx_live_only', 'ctx_nodispatch', 'ctx_oc'].sort()
    )

    const oc = states.ctx_oc
    assert.equal(oc?.telemetryAvailable, true)
    assert.deepEqual(
      oc?.entries.map((entry) => [entry.tool, entry.status, entry.target]),
      [
        ['grep', 'ok', 'foo'],
        ['write', 'ok', 'C:/repo/src/c.ts'],
        ['edit', 'error', 'C:/repo/src/b.ts'],
        ['read', 'ok', 'C:/repo/src/a.ts'],
        ['bash', 'ok', 'npm test']
      ]
    )
    assert.equal(oc?.entries[0]?.timeBrt, '09:00:07')
    assert.equal(oc?.entries[0]?.timestampMs, T(12, 0, 7))
    assert.equal(oc?.entries.every((entry) => entry.timestampMs >= fx.start && entry.timestampMs <= now), true)
    assert.equal(oc?.entries.some((entry) => entry.target.includes('sleep 60')), false)

    const ocWithLive = await readWorkerToolLogs({
      now,
      paths: fx.paths,
      workers: [
        {
          dispatchId: 'ctx_oc',
          agent: 'opencode',
          liveAction: { toolName: 'bash', toolInput: 'git diff', timestampMs: now - 200 }
        }
      ]
    })
    const liveEntries = ocWithLive.ctx_oc?.entries ?? []
    assert.equal(liveEntries.length, 5)
    assert.equal(liveEntries[0]?.status, 'live')
    assert.equal(liveEntries[0]?.target, 'git diff')
    assert.equal(liveEntries.some((entry) => entry.tool === 'grep'), true)

    const ag = states.ctx_ag
    assert.equal(ag?.telemetryAvailable, true)
    assert.deepEqual(
      ag?.entries.map((entry) => [entry.tool, entry.status, entry.target]),
      [
        ['run_command', 'error', 'npm run lint'],
        ['read_file', 'error', 'C:/repo/x.ts'],
        ['run_command', 'ok', 'echo hi']
      ]
    )
    assert.equal(ag?.entries[0]?.timeBrt, '09:00:03')
    assert.equal(ag?.entries.some((entry) => entry.target === 'echo before'), false)
    assert.equal(ag?.entries.some((entry) => entry.target === 'pendente'), false)

    const agFalse = states.ctx_ag_false
    assert.equal(agFalse?.telemetryAvailable, false)
    assert.deepEqual(agFalse?.entries, [])
    const agMissing = states.ctx_ag_missing
    assert.equal(agMissing?.telemetryAvailable, false)
    assert.deepEqual(agMissing?.entries, [])
    const noDispatch = states.ctx_nodispatch
    assert.equal(noDispatch?.telemetryAvailable, false)
    assert.deepEqual(noDispatch?.entries, [], 'sem dispatched_at não vaza histórico da sessão')

    const liveOnly = states.ctx_live_only
    assert.equal(liveOnly?.telemetryAvailable, false)
    assert.deepEqual(
      liveOnly?.entries.map((entry) => [entry.tool, entry.status, entry.timeBrt]),
      [['bash', 'live', '09:10:00']]
    )
  } finally {
    fx.close()
  }
})

test('mini-log: banco ausente degrada para telemetria indisponível sem lançar', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-tools-empty-'))
  try {
    const states = await readWorkerToolLogs({
      now: T(12, 10),
      paths: {
        orchestrationDb: path.join(dir, 'missing-orch.db'),
        botItemsDb: path.join(dir, 'missing-items.db'),
        agentSessionDomainDb: path.join(dir, 'missing-domain.db'),
        opencodeDb: path.join(dir, 'missing-oc.db')
      },
      antigravitySessionsDir: path.join(dir, 'missing-agy'),
      workers: [
        { dispatchId: 'ctx_x', agent: 'opencode' },
        {
          dispatchId: 'ctx_y',
          agent: 'antigravity',
          liveAction: { toolName: 'read', toolInput: 'a.ts', timestampMs: T(12, 9) }
        }
      ]
    })
    assert.equal(states.ctx_x?.telemetryAvailable, false)
    assert.deepEqual(states.ctx_x?.entries, [])
    assert.equal(states.ctx_y?.telemetryAvailable, false)
    assert.equal(states.ctx_y?.entries[0]?.status, 'live')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
