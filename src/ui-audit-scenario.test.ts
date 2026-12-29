import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { loadScenarios } from '../scripts/ui-audit-fixtures.mjs'
import { parseArgs, selectScenarios } from '../scripts/ui-audit.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const UI_AUDIT_PATH = path.join(REPO_ROOT, 'scripts', 'ui-audit.mjs')

const SCENARIO_IDS = [
  'clean-home-idle',
  'worker-plus-chat-running',
  'parallel-chat-running',
  'home-active-with-chart',
  'narrow-vs-wide',
  'light-theme-and-en',
  'drawer-item-insights',
  'bot-card-visibility',
  'focus-mode-idle',
  'focus-mode-running'
]

test('ui-audit --scenario: ausente seleciona todos os 10 cenários e mantém mosaico', () => {
  const scenarios = loadScenarios()
  assert.deepEqual(scenarios.map((scenario) => scenario.id), SCENARIO_IDS)
  const args = parseArgs([], SCENARIO_IDS)
  assert.equal(args.scenario, null)
  assert.deepEqual(selectScenarios(scenarios, args.scenario), scenarios)
})

test('ui-audit --scenario <id> e --scenario=<id> selecionam apenas o cenário pedido', () => {
  const scenarios = loadScenarios()
  for (const argv of [
    ['--scenario', 'drawer-item-insights'],
    ['--scenario=drawer-item-insights'],
    ['--out-dir', '.tmp/custom', '--scenario', 'bot-card-visibility'],
    ['--scenario=bot-card-visibility', '--out-dir=.tmp/custom']
  ]) {
    const args = parseArgs(argv, SCENARIO_IDS)
    assert.ok(SCENARIO_IDS.includes(args.scenario))
    const selected = selectScenarios(scenarios, args.scenario)
    assert.equal(selected.length, 1)
    assert.equal(selected[0].id, args.scenario)
  }
})

test('ui-audit --scenario: id inexistente ou valor ausente falha com lista de ids válidos', () => {
  assert.throws(
    () => parseArgs(['--scenario', 'nao-existe'], SCENARIO_IDS),
    (error) => /cenário desconhecido: nao-existe/.test(error.message) && SCENARIO_IDS.every((id) => error.message.includes(id))
  )
  assert.throws(
    () => parseArgs(['--scenario='], SCENARIO_IDS),
    (error) => /--scenario exige um id/.test(error.message) && error.message.includes('drawer-item-insights')
  )
  assert.throws(
    () => parseArgs(['--scenario'], SCENARIO_IDS),
    /--scenario exige um id/
  )
  assert.throws(
    () => parseArgs(['--scenario', '--out-dir', '.tmp/x'], SCENARIO_IDS),
    /--scenario exige um id/
  )
  assert.throws(
    () => selectScenarios(loadScenarios(), 'nao-existe'),
    /cenário desconhecido: nao-existe/
  )
})

test('ui-audit --scenario: id inválido ou ausente sai com exit code != 0', () => {
  for (const argv of [['--scenario', 'nao-existe'], ['--scenario='], ['--scenario']]) {
    const result = spawnSync(process.execPath, [UI_AUDIT_PATH, ...argv], {
      cwd: REPO_ROOT,
      encoding: 'utf8'
    })
    assert.notEqual(result.status, 0, `${argv.join(' ')} deveria falhar`)
    assert.match(result.stderr, /ui-audit: /)
  }
})
