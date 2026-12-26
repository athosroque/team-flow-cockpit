import { DatabaseSync } from 'node:sqlite'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  RoundDetailsMemoryCache,
  TranscriptIndexCache,
  readAntigravityRoundDetails,
  readOpenCodeRoundDetails,
  readOpenCodeSessionWatermark,
  readRoundDetails,
  type RoundDetailsResponse
} from './round-details-reader'

interface OpenCodeFixture {
  dir: string
  db: DatabaseSync
  close(): void
}

function createOpenCodeFixture(): OpenCodeFixture {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-round-details-'))
  const dbPath = path.join(dir, 'opencode.db')
  const db = new DatabaseSync(dbPath)
  db.exec(`
    CREATE TABLE session (
      id TEXT PRIMARY KEY,
      time_updated INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE message (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      time_created INTEGER NOT NULL,
      time_updated INTEGER NOT NULL,
      data TEXT NOT NULL
    );
    CREATE TABLE part (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL,
      session_id TEXT,
      time_created INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL
    );
  `)
  return {
    dir,
    db,
    close() {
      try {
        db.close()
      } catch {
        // já fechado
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

function insertMessage(
  db: DatabaseSync,
  id: string,
  sessionId: string,
  timeCreated: number,
  timeUpdated: number,
  role: string
): void {
  db.prepare(
    'INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?)'
  ).run(id, sessionId, timeCreated, timeUpdated, JSON.stringify({ role }))
}

function insertToolPart(
  db: DatabaseSync,
  id: string,
  messageId: string,
  sessionId: string,
  data: Record<string, unknown>
): void {
  db.prepare(
    'INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)'
  ).run(id, messageId, sessionId, 0, JSON.stringify(data))
}

function toolPart(tool: string, state: Record<string, unknown>): Record<string, unknown> {
  return { type: 'tool', tool, state }
}

function jsonLine(record: Record<string, unknown>): string {
  return `${JSON.stringify(record)}\n`
}

test('OpenCode: messageId retorna 6 tools paralelas, durMs, status, alvo truncado e sem vazar state.output', () => {
  const fx = createOpenCodeFixture()
  try {
    insertMessage(fx.db, 'msg-1', 'ses-1', 1_000, 1_000, 'assistant')
    const longTarget = `C:/repo/${'a'.repeat(200)}.ts`
    insertToolPart(
      fx.db,
      'p1',
      'msg-1',
      'ses-1',
      toolPart('bash', {
        status: 'completed',
        title: longTarget,
        time: { start: 1_000, end: 1_250 }
      })
    )
    insertToolPart(
      fx.db,
      'p2',
      'msg-1',
      'ses-1',
      toolPart('read', {
        status: 'completed',
        input: { filePath: '/repo/a.ts' },
        time: { start: 2_000, end: 2_100 }
      })
    )
    insertToolPart(
      fx.db,
      'p3',
      'msg-1',
      'ses-1',
      toolPart('bash', {
        status: 'error',
        input: { command: 'npm test' },
        time: { start: 3_000, end: 3_300 },
        error: `falhou: ${'x'.repeat(400)}`
      })
    )
    insertToolPart(
      fx.db,
      'p4',
      'msg-1',
      'ses-1',
      toolPart('bash', {
        status: 'running',
        input: { command: 'sleep 99' },
        time: { start: 4_000 },
        output: `SECRET_OUTPUT_MARKER ${'y'.repeat(100_000)}`
      })
    )
    insertToolPart(
      fx.db,
      'p5',
      'msg-1',
      'ses-1',
      toolPart('edit', { status: 'pending', input: { path: '/repo/b.ts' } })
    )
    insertToolPart(
      fx.db,
      'p6',
      'msg-1',
      'ses-1',
      toolPart('glob', {
        status: 'completed',
        input: { pattern: '**/*.ts' },
        time: { start: 5_000, end: 5_500 }
      })
    )

    const res = readOpenCodeRoundDetails(fx.db, {
      sessionId: 'ses-1',
      roundIndex: 0,
      messageId: 'msg-1'
    })
    assert.equal(res.ok, true)
    assert.equal(res.provider, 'opencode')
    assert.equal(res.sessionId, 'ses-1')
    assert.equal(res.roundIndex, 0)
    assert.equal(res.messageId, 'msg-1')
    assert.equal(res.durationResolution, 'ms')
    assert.equal(res.partial, true)
    assert.equal(res.tools.length, 6)
    assert.deepEqual(
      res.tools.map((tool) => tool.id),
      ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']
    )
    assert.deepEqual(
      res.tools.map((tool) => tool.status),
      ['completed', 'completed', 'error', 'running', 'pending', 'completed']
    )
    assert.deepEqual(
      res.tools.map((tool) => tool.tool),
      ['bash', 'read', 'bash', 'bash', 'edit', 'glob']
    )
    const first = res.tools[0]
    assert.ok(first)
    assert.equal(first.durMs, 250)
    assert.ok(first.target.startsWith('C:/repo/'))
    assert.ok(first.target.length <= 120)
    assert.ok(first.target.endsWith('…'))
    assert.equal(res.tools[1]?.target, '/repo/a.ts')
    assert.equal(res.tools[1]?.durMs, 100)
    const errored = res.tools[2]
    assert.ok(errored)
    assert.equal(errored.target, 'npm test')
    assert.equal(errored.durMs, 300)
    assert.ok(errored.error?.startsWith('falhou:'))
    assert.ok((errored.error ?? '').length <= 160)
    assert.ok((errored.error ?? '').endsWith('…'))
    assert.equal(res.tools[3]?.status, 'running')
    assert.equal(res.tools[3]?.durMs, undefined)
    assert.equal('durMs' in (res.tools[3] ?? {}), false)
    assert.equal(res.tools[4]?.status, 'pending')
    assert.equal(res.tools[4]?.durMs, undefined)
    assert.equal(res.tools[5]?.durMs, 500)
    assert.equal(res.tools[5]?.target, '**/*.ts')
    const serialized = JSON.stringify(res)
    assert.equal(serialized.includes('SECRET_OUTPUT_MARKER'), false)
    assert.equal(serialized.includes('yyyy'), false)
  } finally {
    fx.close()
  }
})

test('OpenCode: fallback por roundIndex e watermark detecta mudança sem session.time_updated', () => {
  const fx = createOpenCodeFixture()
  try {
    fx.db.prepare('INSERT INTO session (id, time_updated) VALUES (?, ?)').run('ses-2', 500)
    insertMessage(fx.db, 'u1', 'ses-2', 100, 100, 'user')
    insertMessage(fx.db, 'a1', 'ses-2', 200, 200, 'assistant')
    insertMessage(fx.db, 'a2', 'ses-2', 300, 300, 'assistant')
    insertToolPart(
      fx.db,
      'pa1',
      'a1',
      'ses-2',
      toolPart('read', {
        status: 'completed',
        input: { filePath: '/r/1.ts' },
        time: { start: 200, end: 260 }
      })
    )
    insertToolPart(
      fx.db,
      'pa2',
      'a2',
      'ses-2',
      toolPart('bash', {
        status: 'completed',
        input: { command: 'ls' },
        time: { start: 300, end: 350 }
      })
    )

    const wm0 = readOpenCodeSessionWatermark(fx.db, 'ses-2')
    assert.deepEqual(wm0, { count: 3, maxTimeUpdated: 300, maxRowId: 3 })

    const first = readOpenCodeRoundDetails(fx.db, { sessionId: 'ses-2', roundIndex: 0 })
    assert.equal(first.ok, true)
    assert.equal(first.messageId, 'a1')
    assert.equal(first.partial, undefined)
    assert.equal(first.tools.length, 1)
    assert.equal(first.tools[0]?.target, '/r/1.ts')

    const second = readOpenCodeRoundDetails(fx.db, { sessionId: 'ses-2', roundIndex: 1 })
    assert.equal(second.ok, true)
    assert.equal(second.messageId, 'a2')
    assert.equal(second.tools[0]?.tool, 'bash')

    insertMessage(fx.db, 'a3', 'ses-2', 400, 400, 'assistant')
    const sessionRow = fx.db
      .prepare('SELECT time_updated FROM session WHERE id = ?')
      .all('ses-2')[0] as { time_updated?: number }
    assert.equal(sessionRow.time_updated, 500)
    const wm1 = readOpenCodeSessionWatermark(fx.db, 'ses-2')
    assert.equal(wm1.count, 4)
    assert.equal(wm1.maxTimeUpdated, 400)
    assert.ok(wm1.maxRowId > wm0.maxRowId)

    fx.db.prepare('UPDATE message SET time_updated = ? WHERE id = ?').run(999, 'u1')
    const wm2 = readOpenCodeSessionWatermark(fx.db, 'ses-2')
    assert.equal(wm2.count, 4)
    assert.equal(wm2.maxTimeUpdated, 999)
    assert.ok(wm2.maxRowId >= wm1.maxRowId)
  } finally {
    fx.close()
  }
})

test('Antigravity: seek indexado pareia 4 tools paralelas, truncated_fields, durSecApprox e exitCode/error', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-round-details-ag-'))
  try {
    const planner: Record<string, unknown> = {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-22T12:00:00.000Z',
      truncated_fields: ['tool_calls'],
      tool_calls: [
        { name: 'run_command', args: { CommandLine: '"npm test"' } },
        { name: 'read_file', args: { Path: '"C:/repo/src/a.ts"' } },
        { name: 'grep', args: { query: '"needle"' } },
        { name: 'run_command', args: { CommandLine: '"npm run lint"' } }
      ]
    }
    const lines: Array<Record<string, unknown>> = [
      {
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: '2026-12-22T11:59:59.000Z',
        content: 'faz ai'
      },
      planner,
      {
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        exit_code: 0,
        created_at: '2026-12-22T12:00:02.000Z',
        content: 'ok'
      },
      {
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        exit_code: 0,
        created_at: '2026-12-22T12:00:01.000Z',
        content: 'ok'
      },
      {
        source: 'MODEL',
        type: 'GENERIC',
        status: 'ERROR',
        exit_code: 1,
        error: 'lint failed',
        created_at: '2026-12-22T12:00:04.000Z',
        content: 'erro'
      },
      {
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        exit_code: 0,
        created_at: '2026-12-22T12:00:05.000Z',
        content: 'ok'
      }
    ]
    const file = path.join(dir, 'transcript.jsonl')
    writeFileSync(file, lines.map(jsonLine).join(''), 'utf8')
    const cache = new TranscriptIndexCache()
    const index = cache.getIndex(file)
    assert.ok(index)
    assert.equal(index?.roundOffsets.length, 1)
    assert.equal(
      index?.roundOffsets[0]?.plannerByteOffset,
      Buffer.byteLength(jsonLine(lines[0] ?? {}))
    )
    assert.equal(index?.roundOffsets[0]?.blockEndByteOffset, index?.size)

    const res = readAntigravityRoundDetails(cache, {
      sessionId: 'ag-1',
      roundIndex: 0,
      transcriptPath: file
    })
    assert.equal(res.ok, true)
    assert.equal(res.provider, 'antigravity')
    assert.equal(res.sessionId, 'ag-1')
    assert.equal(res.roundIndex, 0)
    assert.equal(res.durationResolution, 'sec')
    assert.equal(res.partial, undefined)
    assert.equal(res.tools.length, 4)
    assert.deepEqual(
      res.tools.map((tool) => tool.tool),
      ['run_command', 'read_file', 'grep', 'run_command']
    )
    assert.deepEqual(
      res.tools.map((tool) => tool.status),
      ['completed', 'completed', 'error', 'completed']
    )
    assert.deepEqual(
      res.tools.map((tool) => tool.target),
      ['npm test', 'C:/repo/src/a.ts', 'needle', 'npm run lint']
    )
    assert.deepEqual(
      res.tools.map((tool) => tool.durSecApprox),
      [2, 1, 4, 5]
    )
    for (const tool of res.tools) {
      assert.equal('durMs' in tool, false)
      assert.equal(tool.durMs, undefined)
    }
    assert.equal(res.tools[0]?.exitCode, 0)
    assert.equal(res.tools[2]?.exitCode, 1)
    assert.equal(res.tools[2]?.error, 'lint failed')
    assert.equal(res.tools[0]?.error, undefined)

    const viaDispatcher = readRoundDetails(
      {
        provider: 'antigravity',
        sessionId: 'ag-1',
        roundIndex: 0,
        transcriptPath: file
      },
      { transcriptIndexCache: cache }
    )
    assert.equal(viaDispatcher.ok, true)
    assert.equal(viaDispatcher.tools.length, 4)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Antigravity: tail incremental cresce por GENERIC/nova rodada e truncamento reconstrói índice', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-round-details-tail-'))
  try {
    const file = path.join(dir, 'transcript.jsonl')
    const planner = (
      at: string,
      toolCalls: Array<Record<string, unknown>>
    ): Record<string, unknown> => ({
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: at,
      tool_calls: toolCalls
    })
    const generic = (
      status: string,
      at: string,
      extra: Record<string, unknown> = {}
    ): Record<string, unknown> => ({
      source: 'MODEL',
      type: 'GENERIC',
      status,
      created_at: at,
      ...extra
    })

    const planner0 = planner('2026-12-22T12:00:00.000Z', [
      { name: 'read_file', args: { Path: '"/a.ts"' } },
      { name: 'run_command', args: { CommandLine: '"ls"' } }
    ])
    writeFileSync(
      file,
      jsonLine(planner0) + jsonLine(generic('DONE', '2026-12-22T12:00:01.000Z')),
      'utf8'
    )
    const cache = new TranscriptIndexCache()
    const indexA = cache.getIndex(file)
    assert.ok(indexA)
    assert.equal(indexA?.roundOffsets.length, 1)
    assert.equal(cache.getIndex(file), indexA)
    const partialRes = readAntigravityRoundDetails(cache, {
      sessionId: 'ag',
      roundIndex: 0,
      transcriptPath: file
    })
    assert.equal(partialRes.ok, true)
    assert.equal(partialRes.tools.length, 2)
    assert.equal(partialRes.tools[1]?.status, 'running')
    assert.equal(partialRes.partial, true)

    appendFileSync(file, jsonLine(generic('DONE', '2026-12-22T12:00:02.000Z')), 'utf8')
    const indexB = cache.getIndex(file)
    assert.ok(indexB)
    assert.notEqual(indexB, indexA)
    assert.equal(indexB?.roundOffsets.length, 1)
    assert.ok(
      (indexB?.roundOffsets[0]?.blockEndByteOffset ?? 0) >
        (indexA?.roundOffsets[0]?.blockEndByteOffset ?? 0)
    )
    const doneRes = readAntigravityRoundDetails(cache, {
      sessionId: 'ag',
      roundIndex: 0,
      transcriptPath: file
    })
    assert.equal(doneRes.ok, true)
    assert.equal(doneRes.tools[1]?.status, 'completed')
    assert.equal(doneRes.tools[1]?.durSecApprox, 2)
    assert.equal(doneRes.partial, undefined)

    appendFileSync(
      file,
      jsonLine(
        planner('2026-12-22T12:00:03.000Z', [{ name: 'grep', args: { query: '"todo"' } }])
      ) + jsonLine(generic('DONE', '2026-12-22T12:00:04.000Z')),
      'utf8'
    )
    const indexC = cache.getIndex(file)
    assert.ok(indexC)
    assert.equal(indexC?.roundOffsets.length, 2)
    assert.equal(
      indexC?.roundOffsets[0]?.blockEndByteOffset,
      indexC?.roundOffsets[1]?.plannerByteOffset
    )
    const round1 = readAntigravityRoundDetails(cache, {
      sessionId: 'ag',
      roundIndex: 1,
      transcriptPath: file
    })
    assert.equal(round1.ok, true)
    assert.equal(round1.tools.length, 1)
    assert.equal(round1.tools[0]?.target, 'todo')
    assert.equal(round1.tools[0]?.durSecApprox, 1)

    const rotatedContent =
      jsonLine(
        planner('2026-12-22T13:00:00.000Z', [
          { name: 'run_command', args: { CommandLine: '"echo rotated"' } }
        ])
      ) +
      jsonLine(
        generic('DONE', '2026-12-22T13:00:01.000Z', { exit_code: 0 })
      )
    assert.ok(Buffer.byteLength(rotatedContent) < (indexC?.size ?? 0))
    writeFileSync(file, rotatedContent, 'utf8')
    const indexD = cache.getIndex(file)
    assert.ok(indexD)
    assert.equal(indexD?.roundOffsets.length, 1)
    assert.equal(indexD?.roundOffsets[0]?.plannerByteOffset, 0)
    assert.equal(indexD?.size, Buffer.byteLength(rotatedContent))
    const rotatedRes = readAntigravityRoundDetails(cache, {
      sessionId: 'ag',
      roundIndex: 0,
      transcriptPath: file
    })
    assert.equal(rotatedRes.ok, true)
    assert.equal(rotatedRes.tools[0]?.target, 'echo rotated')
    assert.equal(rotatedRes.tools[0]?.durSecApprox, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Antigravity: linha parcial/JSON truncado no EOF não derruba e pode ser completado depois', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-round-details-eof-'))
  try {
    const file = path.join(dir, 'transcript.jsonl')
    const planner0 = {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-22T12:00:00.000Z',
      tool_calls: [{ name: 'run_command', args: { CommandLine: '"ls"' } }]
    }
    const generic0 = {
      source: 'MODEL',
      type: 'GENERIC',
      status: 'DONE',
      created_at: '2026-12-22T12:00:01.000Z'
    }
    const planner1 = {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-22T12:00:05.000Z',
      tool_calls: [{ name: 'read_file', args: { Path: '"C:/repo/b.ts"' } }]
    }
    const prefix = jsonLine(planner0) + jsonLine(generic0)
    const fullPlanner1 = JSON.stringify(planner1)
    const cut = Math.floor(fullPlanner1.length / 2)
    writeFileSync(file, prefix + fullPlanner1.slice(0, cut), 'utf8')

    const cache = new TranscriptIndexCache()
    const index = cache.getIndex(file)
    assert.ok(index)
    assert.equal(index?.roundOffsets.length, 1)
    const round0 = readAntigravityRoundDetails(cache, {
      sessionId: 'ag',
      roundIndex: 0,
      transcriptPath: file
    })
    assert.equal(round0.ok, true)
    assert.equal(round0.tools[0]?.status, 'completed')
    const missing = readAntigravityRoundDetails(cache, {
      sessionId: 'ag',
      roundIndex: 1,
      transcriptPath: file
    })
    assert.equal(missing.ok, false)
    assert.deepEqual(missing.tools, [])
    assert.ok(missing.error)

    appendFileSync(
      file,
      fullPlanner1.slice(cut) +
        '\n' +
        JSON.stringify({
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: '2026-12-22T12:00:06.000Z'
        }) +
        '\n',
      'utf8'
    )
    const nextIndex = cache.getIndex(file)
    assert.ok(nextIndex)
    assert.equal(nextIndex?.roundOffsets.length, 2)
    const round1 = readAntigravityRoundDetails(cache, {
      sessionId: 'ag',
      roundIndex: 1,
      transcriptPath: file
    })
    assert.equal(round1.ok, true)
    assert.equal(round1.tools[0]?.target, 'C:/repo/b.ts')
    assert.equal(round1.tools[0]?.status, 'completed')
    assert.equal(round1.tools[0]?.durSecApprox, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('negativos: roundIndex inválido/fora do intervalo, arquivo ou messageId inexistente retornam ok:false sem lançar', () => {
  const fx = createOpenCodeFixture()
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-round-details-neg-'))
  try {
    insertMessage(fx.db, 'm-ok', 'ses-neg', 1_000, 1_000, 'assistant')

    const negative = readOpenCodeRoundDetails(fx.db, { sessionId: 'ses-neg', roundIndex: -1 })
    assert.equal(negative.ok, false)
    assert.deepEqual(negative.tools, [])
    assert.ok(negative.error)

    const fractional = readOpenCodeRoundDetails(fx.db, {
      sessionId: 'ses-neg',
      roundIndex: 0.5
    })
    assert.equal(fractional.ok, false)

    const outOfRange = readOpenCodeRoundDetails(fx.db, {
      sessionId: 'ses-neg',
      roundIndex: 3
    })
    assert.equal(outOfRange.ok, false)
    assert.deepEqual(outOfRange.tools, [])
    assert.ok(outOfRange.error)

    const badMessage = readOpenCodeRoundDetails(fx.db, {
      sessionId: 'ses-neg',
      roundIndex: 0,
      messageId: 'does-not-exist'
    })
    assert.equal(badMessage.ok, false)
    assert.deepEqual(badMessage.tools, [])
    assert.ok(badMessage.error)

    const wrongSession = readOpenCodeRoundDetails(fx.db, {
      sessionId: 'other',
      roundIndex: 0,
      messageId: 'm-ok'
    })
    assert.equal(wrongSession.ok, false)

    const nullDb = readOpenCodeRoundDetails(null, { sessionId: 'ses-neg', roundIndex: 0 })
    assert.equal(nullDb.ok, false)
    assert.deepEqual(nullDb.tools, [])
    assert.deepEqual(readOpenCodeSessionWatermark(null, 'ses-neg'), {
      count: 0,
      maxTimeUpdated: 0,
      maxRowId: 0
    })

    const cache = new TranscriptIndexCache()
    const missingFile = path.join(dir, 'nope.jsonl')
    const missing = readAntigravityRoundDetails(cache, {
      sessionId: 'ag',
      roundIndex: 0,
      transcriptPath: missingFile
    })
    assert.equal(missing.ok, false)
    assert.deepEqual(missing.tools, [])
    assert.ok(missing.error)
    assert.equal(cache.getIndex(missingFile), null)

    const file = path.join(dir, 'transcript.jsonl')
    writeFileSync(
      file,
      jsonLine({
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-22T12:00:00.000Z',
        tool_calls: []
      }),
      'utf8'
    )
    const negativeRound = readAntigravityRoundDetails(cache, {
      sessionId: 'ag',
      roundIndex: -1,
      transcriptPath: file
    })
    assert.equal(negativeRound.ok, false)
    assert.deepEqual(negativeRound.tools, [])
    assert.ok(negativeRound.error)
    const pastEnd = readAntigravityRoundDetails(cache, {
      sessionId: 'ag',
      roundIndex: 2,
      transcriptPath: file
    })
    assert.equal(pastEnd.ok, false)
    assert.deepEqual(pastEnd.tools, [])
    assert.ok(pastEnd.error)
  } finally {
    fx.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('RoundDetailsMemoryCache: só armazena ok && !partial, LRU limita entradas e não cacheia rodada em andamento', () => {
  const fx = createOpenCodeFixture()
  try {
    insertMessage(fx.db, 'm-done', 'ses-cache', 1_000, 1_000, 'assistant')
    insertMessage(fx.db, 'm-run', 'ses-cache', 2_000, 2_000, 'assistant')
    insertToolPart(
      fx.db,
      'p-done',
      'm-done',
      'ses-cache',
      toolPart('read', {
        status: 'completed',
        input: { filePath: '/done.ts' },
        time: { start: 1_000, end: 1_100 }
      })
    )
    insertToolPart(
      fx.db,
      'p-run',
      'm-run',
      'ses-cache',
      toolPart('bash', {
        status: 'running',
        input: { command: 'sleep' },
        time: { start: 2_000 }
      })
    )

    const memory = new RoundDetailsMemoryCache(2)
    const deps = { opencodeDb: fx.db, memoryCache: memory }
    const runningRequest = {
      provider: 'opencode' as const,
      sessionId: 'ses-cache',
      roundIndex: 1
    }
    const runningResponse = readRoundDetails(runningRequest, deps)
    assert.equal(runningResponse.ok, true)
    assert.equal(runningResponse.partial, true)
    assert.equal(memory.set(runningRequest, runningResponse), false)
    assert.equal(memory.get(runningRequest), undefined)
    readRoundDetails(runningRequest, deps)
    assert.equal(memory.size, 0)

    const doneRequest = {
      provider: 'opencode' as const,
      sessionId: 'ses-cache',
      roundIndex: 0
    }
    const first = readRoundDetails(doneRequest, deps)
    assert.equal(first.ok, true)
    assert.equal(first.partial, undefined)
    assert.equal(memory.size, 1)
    const second = readRoundDetails(doneRequest, deps)
    assert.equal(second, first)

    const reqA = { provider: 'opencode' as const, sessionId: 's', roundIndex: 1 }
    const reqB = { provider: 'opencode' as const, sessionId: 's', roundIndex: 2 }
    const reqC = { provider: 'opencode' as const, sessionId: 's', roundIndex: 3 }
    const makeResponse = (roundIndex: number): RoundDetailsResponse => ({
      ok: true,
      provider: 'opencode',
      sessionId: 's',
      roundIndex,
      tools: [],
      durationResolution: 'ms'
    })
    assert.equal(memory.set(reqA, makeResponse(1)), true)
    assert.ok(memory.get(doneRequest))
    assert.equal(memory.set(reqB, makeResponse(2)), true)
    assert.equal(memory.get(reqA), undefined)
    assert.ok(memory.get(doneRequest))
    assert.ok(memory.get(reqB))
    assert.equal(memory.set(reqC, makeResponse(3)), true)
    assert.equal(memory.size, 2)

    const failedRequest = {
      provider: 'antigravity' as const,
      sessionId: 'x',
      roundIndex: 0
    }
    assert.equal(
      memory.set(failedRequest, {
        ok: false,
        provider: 'antigravity',
        sessionId: 'x',
        roundIndex: 0,
        tools: [],
        durationResolution: 'sec',
        error: 'nope'
      }),
      false
    )
    assert.equal(memory.get(failedRequest), undefined)
    memory.clear()
    assert.equal(memory.size, 0)
  } finally {
    fx.close()
  }
})
