import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import {
  ORCA_TEST_REGISTER_ENV,
  buildNodeTestArgs,
  candidateRegisterPaths,
  validateTestFiles
} from './test-file.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const SCRIPT_PATH = path.join(SCRIPT_DIR, 'test-file.mjs')
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..')

function runScript(args, env = {}) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...env }
  })
}

function withTempDir(callback) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tfc-test-file-'))
  try {
    return callback(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('test-file: arquivo .test.ts verde em os.tmpdir() retorna exit code 0', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'verde.test.ts')
    writeFileSync(
      file,
      [
        "import { test } from 'node:test'",
        "import assert from 'node:assert/strict'",
        'const value: number = 2',
        "test('verde', () => { assert.equal(value, 2) })",
        ''
      ].join('\n'),
      'utf8'
    )
    const result = runScript([file])
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  })
})

test('test-file: arquivo .test.ts que falha intencionalmente retorna exit code != 0', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'vermelho.test.ts')
    writeFileSync(
      file,
      [
        "import { test } from 'node:test'",
        "import assert from 'node:assert/strict'",
        "test('falha intencional', () => { assert.equal(1, 2) })",
        ''
      ].join('\n'),
      'utf8'
    )
    const result = runScript([file])
    assert.notEqual(result.status, 0)
  })
})

test('test-file: sem argumentos retorna exit code != 0 e imprime uso', () => {
  const result = runScript([])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /informe ao menos um arquivo/)
})

test('test-file: --help retorna exit code 0 e imprime uso', () => {
  const result = runScript(['--help'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /uso: node scripts\/test-file\.mjs/)
})

test('test-file: register ausente via override falha com erro claro e dica', () => {
  const missing = path.join(os.tmpdir(), 'orca-test-register-inexistente.mjs')
  const result = runScript(['src/data/i18n.test.ts'], {
    [ORCA_TEST_REGISTER_ENV]: missing
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /orca-test-register\.mjs não encontrado/)
  assert.ok(result.stderr.includes(missing))
  assert.ok(result.stderr.includes(ORCA_TEST_REGISTER_ENV))
})

test('test-file: validateTestFiles rejeita arquivo inválido, ausente e opção desconhecida', () => {
  withTempDir((dir) => {
    const missing = path.join(dir, 'sumiu.test.ts')
    assert.throws(() => validateTestFiles([missing]), /não encontrado/)
    assert.throws(() => validateTestFiles(['src/data/i18n.ts']), /arquivo de teste inválido/)
    assert.throws(() => validateTestFiles(['--watch']), /opção desconhecida/)
  })
})

test('test-file: buildNodeTestArgs usa --enable-source-maps --test --import com file URL', () => {
  const args = buildNodeTestArgs('/tmp/orca-test-register.mjs', ['/tmp/a.test.ts'])
  assert.deepEqual(args.slice(0, 3), ['--enable-source-maps', '--test', '--import'])
  assert.match(args[3], /^file:\/\/\//)
  assert.equal(args[4], '/tmp/a.test.ts')
})

test('test-file: candidateRegisterPaths descobre a partir de LOCALAPPDATA/ProgramFiles sem caminho fixo', () => {
  const candidates = candidateRegisterPaths({
    platform: 'win32',
    env: { LOCALAPPDATA: 'C:\\Dados\\AppData\\Local', ProgramFiles: 'C:\\Program Files' },
    homedir: 'C:\\Dados',
    executables: ['C:\\Programas\\orca\\resources\\bin\\orca.exe'],
    realpath: (target) => target
  })
  assert.ok(candidates.includes(path.join('C:\\Programas\\orca\\resources', 'app.asar.unpacked', 'resources', 'plugins', 'declarative', 'orca-test-register.mjs')))
  assert.ok(candidates.some((candidate) => candidate.includes('Program Files')))
  assert.ok(candidates.every((candidate) => candidate.endsWith('orca-test-register.mjs')))
})
