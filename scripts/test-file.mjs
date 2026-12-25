import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..')
const REGISTER_FILE_NAME = 'orca-test-register.mjs'
const TEST_FILE_PATTERN = /\.test\.[cm]?[jt]sx?$/i

export const ORCA_TEST_REGISTER_ENV = 'ORCA_TEST_REGISTER'

export const REGISTER_RELATIVE_PATHS = [
  path.join('app.asar.unpacked', 'resources', 'plugins', 'declarative', REGISTER_FILE_NAME),
  path.join('plugins', 'declarative', REGISTER_FILE_NAME),
  path.join('app.asar.unpacked', 'plugins', 'declarative', REGISTER_FILE_NAME),
  path.join('resources', 'plugins', 'declarative', REGISTER_FILE_NAME)
]

export const USAGE = [
  'uso: node scripts/test-file.mjs <arquivo.test.ts> [outro.test.ts ...]',
  '',
  'Executa um ou mais arquivos de teste diretamente com o runner do Orca.',
  `Defina ${ORCA_TEST_REGISTER_ENV} para apontar o ${REGISTER_FILE_NAME} manualmente.`
].join('\n')

function safeRealpath(target) {
  try {
    return realpathSync(target)
  } catch {
    return target
  }
}

function defaultRun(command, args) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true
  })
}

export function discoverOrcaExecutables({
  platform = process.platform,
  env = process.env,
  run = defaultRun
} = {}) {
  const commands =
    platform === 'win32'
      ? [
          ['where.exe', ['orca']],
          ['where.exe', ['orca.exe']]
        ]
      : [
          ['which', ['orca']],
          ['which', ['orca-ide']]
        ]
  const found = []
  for (const [command, args] of commands) {
    try {
      const output = run(command, args)
      for (const line of String(output ?? '').split(/\r?\n/)) {
        const trimmed = line.trim()
        if (trimmed) found.push(trimmed)
      }
    } catch {
      // command ausente ou sem resultados
    }
  }
  if (env.ORCA_CLI_COMMAND) found.push(env.ORCA_CLI_COMMAND)
  return [...new Set(found)]
}

export function resourceRootsFromExecutable(executablePath, { realpath = safeRealpath } = {}) {
  const resolved = realpath(executablePath)
  const roots = []
  const exeDir = path.dirname(resolved)
  roots.push(exeDir, path.dirname(exeDir))
  let current = exeDir
  for (let depth = 0; depth < 6; depth += 1) {
    if (path.basename(current).toLowerCase() === 'resources') {
      roots.push(current, path.join(current, 'app.asar.unpacked', 'resources'))
      break
    }
    const parent = path.dirname(current)
    if (parent === current) break
    current = parent
  }
  return [...new Set(roots)]
}

function standardResourceRoots({ platform = process.platform, env = process.env, homedir = os.homedir() } = {}) {
  const roots = []
  const add = (...parts) => {
    if (parts.every(Boolean)) roots.push(path.join(...parts))
  }
  if (platform === 'win32') {
    const bases = [
      env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Programs') : null,
      env.ProgramFiles,
      env.ProgramW6432,
      env['ProgramFiles(x86)']
    ]
    for (const base of bases) {
      if (!base) continue
      add(base, 'orca', 'resources')
      add(base, 'Orca', 'resources')
    }
  } else if (platform === 'darwin') {
    for (const appName of ['Orca.app', 'orca.app']) {
      add('/Applications', appName, 'Contents', 'Resources')
      add(homedir, 'Applications', appName, 'Contents', 'Resources')
    }
  } else {
    for (const appRoot of ['/usr/lib/orca', '/usr/share/orca', '/opt/orca', '/usr/local/lib/orca']) {
      add(appRoot, 'resources')
      add(appRoot)
    }
    add(homedir, '.local', 'share', 'orca', 'resources')
    add(homedir, '.local', 'opt', 'orca', 'resources')
    add(homedir, '.local', 'share', 'orca')
  }
  return roots
}

export function candidateRegisterPaths({
  env = process.env,
  platform = process.platform,
  homedir = os.homedir(),
  executables = [],
  realpath = safeRealpath
} = {}) {
  const roots = []
  for (const executable of executables) {
    roots.push(...resourceRootsFromExecutable(executable, { realpath }))
  }
  roots.push(...standardResourceRoots({ platform, env, homedir }))
  const candidates = []
  for (const root of roots) {
    for (const relativePath of REGISTER_RELATIVE_PATHS) {
      candidates.push(path.join(root, relativePath))
    }
  }
  return [...new Set(candidates)]
}

export function resolveTestRegister({
  env = process.env,
  platform = process.platform,
  homedir = os.homedir(),
  run = defaultRun,
  exists = existsSync,
  realpath = safeRealpath
} = {}) {
  const override = String(env[ORCA_TEST_REGISTER_ENV] ?? '').trim()
  if (override) {
    const resolved = path.resolve(override)
    if (exists(resolved)) return { path: resolved, source: 'env', checked: [resolved] }
    return { path: null, source: 'env', checked: [resolved] }
  }
  const executables = discoverOrcaExecutables({ platform, env, run })
  const checked = candidateRegisterPaths({ env, platform, homedir, executables, realpath })
  const found = checked.find((candidate) => exists(candidate))
  return { path: found ?? null, source: 'auto', checked }
}

export function validateTestFiles(argv, { cwd = process.cwd(), exists = existsSync } = {}) {
  if (argv.length === 0) throw new Error('informe ao menos um arquivo .test.ts')
  const files = []
  for (const arg of argv) {
    if (arg.startsWith('-')) throw new Error(`opção desconhecida: ${arg}`)
    const resolved = path.resolve(cwd, arg)
    if (!TEST_FILE_PATTERN.test(resolved)) {
      throw new Error(`arquivo de teste inválido (esperado *.test.ts, *.test.mjs ou *.test.js): ${arg}`)
    }
    if (!exists(resolved)) throw new Error(`arquivo de teste não encontrado: ${arg}`)
    files.push(resolved)
  }
  return files
}

export function buildNodeTestArgs(registerPath, testFiles) {
  return [
    '--enable-source-maps',
    '--test',
    '--import',
    pathToFileURL(registerPath).href,
    ...testFiles
  ]
}

function reportMissingRegister(checked) {
  console.error(`test-file: ${REGISTER_FILE_NAME} não encontrado.`)
  console.error('Caminhos verificados:')
  for (const candidate of checked) console.error(`  - ${candidate}`)
  console.error(`Dica: defina ${ORCA_TEST_REGISTER_ENV} com o caminho absoluto do ${REGISTER_FILE_NAME}.`)
}

export function runTestFile(argv = process.argv.slice(2), options = {}) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE)
    return 0
  }
  if (argv.length === 0) {
    console.error(`test-file: informe ao menos um arquivo .test.ts\n\n${USAGE}`)
    return 1
  }
  let testFiles
  try {
    testFiles = validateTestFiles(argv, options)
  } catch (error) {
    console.error(`test-file: ${error instanceof Error ? error.message : String(error)}`)
    console.error(USAGE)
    return 1
  }
  const register = resolveTestRegister(options)
  if (!register.path) {
    reportMissingRegister(register.checked)
    return 1
  }
  const env = {
    ...process.env,
    ...(options.env ?? {}),
    ORCA_PLUGIN_TEST_ROOT: options.repoRoot ?? REPO_ROOT
  }
  delete env.NODE_TEST_CONTEXT
  const result = spawnSync(process.execPath, buildNodeTestArgs(register.path, testFiles), {
    stdio: 'inherit',
    env
  })
  if (result.error) {
    console.error(`test-file: falha ao executar o runner: ${result.error.message}`)
    return 1
  }
  if (result.signal) {
    console.error(`test-file: runner encerrado pelo sinal ${result.signal}`)
    return 1
  }
  return typeof result.status === 'number' ? result.status : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = runTestFile(process.argv.slice(2))
}
