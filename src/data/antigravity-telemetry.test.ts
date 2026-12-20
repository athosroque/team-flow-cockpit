import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import {
  clearAntigravityTelemetryCache,
  parseAntigravityTranscript,
  readAntigravityTranscript,
  resolveAntigravitySessionsDir,
  type AntigravityFsOps
} from './antigravity-telemetry'

const NATIVE_ID = '5b977d3c-3fbc-41e3-8ae2-fe3d7f504272'

function plannerLine(input: Record<string, unknown>): string {
  return JSON.stringify({
    step_index: 1,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    status: 'DONE',
    created_at: '2026-12-20T21:01:39Z',
    model: 'gemini-4-neon-high',
    input_tokens: 27251,
    cache_read_tokens: 0,
    output_tokens: 621,
    ...input
  })
}

test('antigravity transcript: parseia só PLANNER_RESPONSE do MODEL com input_tokens numérico', () => {
  const raw = [
    JSON.stringify({
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      created_at: '2026-12-20T21:01:30Z',
      content: 'pergunta'
    }),
    plannerLine({}),
    plannerLine({
      created_at: '2026-12-20T21:01:49Z',
      input_tokens: 3148,
      cache_read_tokens: 27252,
      output_tokens: 317
    }),
    plannerLine({ type: 'GENERIC', input_tokens: 999 }),
    plannerLine({ source: 'SYSTEM', input_tokens: 888 }),
    JSON.stringify({
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-20T21:01:55Z',
      input_tokens: '123'
    }),
    plannerLine({ input_tokens: null }),
    plannerLine({ created_at: 'not-a-date' }),
    '{broken',
    ''
  ].join('\n')
  const rounds = parseAntigravityTranscript(raw)
  assert.equal(rounds.length, 2)
  assert.deepEqual(rounds[0], {
    atMs: Date.UTC(2026, 11, 20, 21, 1, 39),
    input: 27251,
    cacheRead: 0,
    output: 621,
    model: 'gemini-4-neon-high'
  })
  assert.deepEqual(rounds[1], {
    atMs: Date.UTC(2026, 11, 20, 21, 1, 49),
    input: 3148,
    cacheRead: 27252,
    output: 317,
    model: 'gemini-4-neon-high'
  })
  assert.deepEqual(parseAntigravityTranscript(''), [])
})

test('antigravity transcript: resolve nativeId em agy-sessions/<hash>/brain/<nativeId>/... e ignora arquivo ausente', () => {
  clearAntigravityTelemetryCache()
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-agy-'))
  try {
    const target = path.join(
      dir,
      '5e4e97750d4d6b84ff939c6d5b747b80',
      'brain',
      NATIVE_ID,
      '.system_generated',
      'logs',
      'transcript.jsonl'
    )
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, `${plannerLine({})}\n`, 'utf8')
    // Outras subpastas de agy-sessions não atrapalham a resolução pelo nativeId.
    for (const hash of ['012bac904624202d465ee605b16362c4', '047faed498300c5c12a7aafb82fb9b3e']) {
      mkdirSync(path.join(dir, hash, 'brain', 'outro-native'), { recursive: true })
    }
    assert.equal(resolveAntigravitySessionsDir({ sessionsDir: dir }), dir)
    const transcript = readAntigravityTranscript(NATIVE_ID, { sessionsDir: dir })
    assert.ok(transcript)
    assert.equal(transcript?.filePath, target)
    assert.equal(transcript?.rounds.length, 1)
    assert.equal(transcript?.rounds[0]?.input, 27251)
    assert.equal(readAntigravityTranscript('native-inexistente', { sessionsDir: dir }), null)
    assert.equal(readAntigravityTranscript('../escapando', { sessionsDir: dir }), null)
    assert.equal(readAntigravityTranscript('', { sessionsDir: dir }), null)
  } finally {
    clearAntigravityTelemetryCache()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('antigravity transcript: arquivo legível sem rodadas válidas devolve rounds vazio (não confundir com ausente)', () => {
  clearAntigravityTelemetryCache()
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-agy-empty-'))
  try {
    const target = path.join(
      dir,
      'hash',
      'brain',
      NATIVE_ID,
      '.system_generated',
      'logs',
      'transcript.jsonl'
    )
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, '{"source":"USER_EXPLICIT","type":"USER_INPUT"}\n', 'utf8')
    const transcript = readAntigravityTranscript(NATIVE_ID, { sessionsDir: dir })
    assert.ok(transcript)
    assert.deepEqual(transcript?.rounds, [])

    // Caminho existe mas não é legível como arquivo (diretório): trata como indisponível.
    const brokenId = '99999999-9999-4999-8999-999999999999'
    const brokenPath = path.join(
      dir,
      'hash2',
      'brain',
      brokenId,
      '.system_generated',
      'logs',
      'transcript.jsonl'
    )
    mkdirSync(brokenPath, { recursive: true })
    assert.equal(readAntigravityTranscript(brokenId, { sessionsDir: dir }), null)
  } finally {
    clearAntigravityTelemetryCache()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('antigravity transcript: cache por nativeId evita reescanear subpastas e reler arquivo inalterado', () => {
  clearAntigravityTelemetryCache()
  const sessionsDir = path.join(tmpdir(), 'tfc-agy-cache-virtual')
  const candidate = path.join(
    sessionsDir,
    'hashB',
    'brain',
    NATIVE_ID,
    '.system_generated',
    'logs',
    'transcript.jsonl'
  )
  const otherCandidate = path.join(
    sessionsDir,
    'hashA',
    'brain',
    NATIVE_ID,
    '.system_generated',
    'logs',
    'transcript.jsonl'
  )
  let raw = `${plannerLine({})}\n`
  let mtimeMs = 1000
  let readdirCalls = 0
  let readFileCalls = 0
  const fsOps: AntigravityFsOps = {
    readdirSync: () => {
      readdirCalls += 1
      return ['hashA', 'hashB']
    },
    statSync: (file) => {
      if (file === candidate) return { mtimeMs, size: raw.length }
      if (file === otherCandidate) throw new Error('ENOENT')
      throw new Error('ENOENT')
    },
    readFileSync: (file, encoding) => {
      assert.equal(encoding, 'utf8')
      if (file !== candidate) throw new Error('ENOENT')
      readFileCalls += 1
      return raw
    }
  }

  const first = readAntigravityTranscript(NATIVE_ID, { sessionsDir, now: 100, fs: fsOps })
  assert.equal(first?.filePath, candidate)
  assert.equal(first?.rounds.length, 1)
  assert.equal(readdirCalls, 1)
  assert.equal(readFileCalls, 1)

  const cached = readAntigravityTranscript(NATIVE_ID, { sessionsDir, now: 150, fs: fsOps })
  assert.equal(cached?.rounds.length, 1)
  assert.equal(readdirCalls, 1, 'caminho resolvido não reescaneia agy-sessions')
  assert.equal(readFileCalls, 1, 'arquivo com mesmo mtimeMs:size não é relido')

  raw = `${raw}${plannerLine({
    created_at: '2026-12-20T21:01:49Z',
    input_tokens: 3148,
    cache_read_tokens: 27252,
    output_tokens: 317
  })}\n`
  mtimeMs = 2000
  const changed = readAntigravityTranscript(NATIVE_ID, { sessionsDir, now: 200, fs: fsOps })
  assert.equal(changed?.rounds.length, 2)
  assert.equal(readdirCalls, 1)
  assert.equal(readFileCalls, 2)

  const missing = '00000000-0000-4000-8000-000000000000'
  assert.equal(
    readAntigravityTranscript(missing, { sessionsDir, now: 300, fs: fsOps }),
    null
  )
  assert.equal(
    readAntigravityTranscript(missing, { sessionsDir, now: 400, fs: fsOps }),
    null
  )
  assert.equal(readdirCalls, 2, 'ausência recente fica em cache negativo')
  assert.equal(
    readAntigravityTranscript(missing, { sessionsDir, now: 6_000, fs: fsOps }),
    null
  )
  assert.equal(readdirCalls, 3, 'após TTL curto volta a procurar')
  clearAntigravityTelemetryCache()
})

test('antigravity telemetry: diretório padrão segue o SO e aceita override', () => {
  assert.equal(
    resolveAntigravitySessionsDir({ sessionsDir: '/custom/agy' }),
    '/custom/agy'
  )
  assert.equal(
    resolveAntigravitySessionsDir({
      platform: 'win32',
      homedir: '/home/teste',
      env: { APPDATA: '/appdata' }
    }),
    path.join('/appdata', 'orca', 'agy-sessions')
  )
  assert.equal(
    resolveAntigravitySessionsDir({
      platform: 'linux',
      homedir: '/home/teste',
      env: {}
    }),
    path.join('/home/teste', '.config', 'orca', 'agy-sessions')
  )
  assert.equal(
    resolveAntigravitySessionsDir({
      orcaDataDir: '/tmp/orca-data',
      platform: 'linux',
      homedir: '/home/teste',
      env: {}
    }),
    path.join('/tmp/orca-data', 'agy-sessions')
  )
})
