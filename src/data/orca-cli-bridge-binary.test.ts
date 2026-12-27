import { execFile } from 'node:child_process'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import {
  assertSafeArg,
  buildCmdCommandLine,
  createBridge,
  electronCliCandidates,
  resolveOrcaCommand,
  siblingExe
} from './orca-cli-bridge'

const USER_DIR = path.join('C:\\Users\\user', '.orca', 'cli', 'bin')

const USER_EXE = path.join(USER_DIR, 'orca.exe')

const USER_CMD = path.join(USER_DIR, 'orca.cmd')

const GUI_EXE = path.join('C:\\Users\\user\\AppData\\Local', 'Programs', 'Orca', 'orca.exe')

const BUNDLED_CLI_EXE = path.join(
  'C:\\Users\\user\\AppData\\Local',
  'Programs',
  'Orca',
  'resources',
  'bin',
  'orca.exe'
)

function existsAmong(...present: string[]) {
  return (candidate: string) => present.includes(candidate)
}

function probeFiles(files: Record<string, number>) {
  return {
    exists: (candidate: string) => Object.prototype.hasOwnProperty.call(files, candidate),
    fileSize: (candidate: string) => (candidate in files ? files[candidate] : null)
  }
}

const APP_ROOT = path.join('C:\\Users\\user\\AppData\\Local', 'Programs', 'Orca')

const APP_EXE = path.join(APP_ROOT, 'Orca.exe')

const APP_CLI = path.join(APP_ROOT, 'resources', 'app.asar.unpacked', 'out', 'cli', 'index.js')

const BROKEN_EXE = path.join(APP_ROOT, 'resources', 'bin', 'orca.exe')

const BROKEN_CMD = path.join(APP_ROOT, 'resources', 'bin', 'orca.cmd')

test('resolveOrcaCommand(win32): prefere .exe da CLI e ignora o binário GUI Programs/Orca/orca.exe', () => {
  const env = { USERPROFILE: 'C:\\Users\\user', LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' }
  // `fileSize` injetado: o teste não depende do tamanho real dos arquivos desta máquina.
  const unknownSize = () => null
  assert.equal(
    resolveOrcaCommand('win32', env, existsAmong(USER_EXE, USER_CMD, GUI_EXE), unknownSize),
    USER_EXE
  )
  assert.equal(
    resolveOrcaCommand('win32', env, existsAmong(GUI_EXE, BUNDLED_CLI_EXE, USER_CMD), unknownSize),
    BUNDLED_CLI_EXE
  )
  assert.equal(
    resolveOrcaCommand('win32', env, existsAmong(GUI_EXE, USER_CMD), unknownSize),
    USER_CMD,
    'nunca deve escolher o binário GUI Electron Programs/Orca/orca.exe'
  )
})

test('resolveOrcaCommand(win32): cai no PATH só quando não há local padrão', () => {
  const dir = 'C:\\Ferramentas\\orca'
  const p = path.join(dir, 'orca.cmd')
  assert.equal(
    resolveOrcaCommand('win32', { PATH: dir }, existsAmong(p)),
    p
  )
})

test('siblingExe acha o .exe irmão e ignora não-scripts', () => {
  const cmd = path.join('C:\\Tools', 'orca.cmd')
  const exe = path.join('C:\\Tools', 'orca.exe')
  assert.equal(siblingExe(cmd, existsAmong(exe)), exe)
  assert.equal(siblingExe(cmd, existsAmong()), null)
  assert.equal(siblingExe('orca', existsAmong(exe)), null)
})

test('buildCmdCommandLine cita argumentos com espaço', () => {
  assert.equal(
    buildCmdCommandLine('orca.cmd', ['bot', 'item', 'list', '--bot', 'Lead Bot', '--json']),
    'orca.cmd bot item list --bot "Lead Bot" --json'
  )
})

test('assertSafeArg aceita nomes reais e rejeita metacaracteres do cmd', () => {
  for (const value of ['Lead Bot', 'Profile Bot', 'paired-env', 'ctx_abc:1@x/y\\z']) {
    assert.equal(assertSafeArg(value, 'teste'), undefined)
  }
  assert.throws(() => assertSafeArg('evil&calc', 'bot'), /inválido/)
  assert.throws(() => assertSafeArg('x|y', 'bot'), /inválido/)
  assert.throws(() => assertSafeArg('100%', 'bot'), /inválido/)
})

test('bridge(win32) roda .cmd via cmd.exe /d /s /c, sem shell:true', async () => {
  const calls: { file: string; args: string[]; options: Record<string, unknown> }[] = []
  const exec = ((file: string, args: string[], options: Record<string, unknown>, cb: Function) => {
    calls.push({ file, args, options })
    cb(null, '{"ok":true,"result":{"items":[]}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'win32',
    command: 'C:\\Tools\\orca.cmd',
    env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
    exists: () => false,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  const result = await bridge.botItems('Lead Bot', true)
  assert.deepEqual(result, [])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].file, 'C:\\Windows\\System32\\cmd.exe')
  assert.deepEqual(calls[0].args.slice(0, 3), ['/d', '/s', '/c'])
  assert.match(calls[0].args[3], /orca\.cmd bot item list --bot "Lead Bot" --json/)
  assert.equal(calls[0].options.shell, false)
  assert.equal(calls[0].options.windowsVerbatimArguments, true)
})

test('bridge(win32) prefere o .exe irmão e não usa cmd.exe', async () => {
  const calls: { file: string; args: string[] }[] = []
  const exec = ((file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push({ file, args })
    cb(null, '{"ok":true,"result":{"items":[]}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'win32',
    command: 'C:\\Tools\\orca.cmd',
    env: {},
    exists: (candidate) => candidate === 'C:\\Tools\\orca.exe',
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await bridge.botItems('Frontend Bot', true)
  assert.equal(calls[0].file, 'C:\\Tools\\orca.exe')
  assert.deepEqual(calls[0].args.slice(-1), ['--json'])
})

test('falha EINVAL: loga uma vez (throttle), vira diagnostics e limpa no sucesso', async () => {
  const logs: string[] = []
  let failing = true
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    if (failing) {
      const error = Object.assign(new Error('spawn EINVAL'), { code: 'EINVAL' })
      cb(error, '', '')
      return
    }
    cb(null, '{"ok":true,"result":{"workers":[]}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'win32',
    command: 'C:\\Tools\\orca.cmd',
    env: {},
    exists: () => false,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false,
    now: () => 1_000
  })
  bridge.setLogger((line) => logs.push(line))
  await assert.rejects(bridge.botItems('Frontend Bot', true))
  assert.equal(logs.length, 1)
  assert.match(logs[0], /CLI: EINVAL \(orca\.cmd; fallback cmd\.exe\)/)
  assert.match(bridge.diagnostics() ?? '', /EINVAL/)

  await assert.rejects(bridge.workerList(true))
  assert.equal(logs.length, 1, 'throttle não repete o log dentro de 60s')

  failing = false
  await bridge.workerList(true)
  assert.match(bridge.diagnostics() ?? '', /EINVAL/, 'sucesso de outra fonte não apaga a falha de botItems')
  await bridge.botItems('Frontend Bot', true)
  assert.equal(bridge.diagnostics(), undefined, 'sucesso da própria fonte limpa o diagnostics')
})

test('argumento dinâmico fora da allowlist é rejeitado e logado', async () => {
  const logs: string[] = []
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    cb(null, '{"ok":true,"result":{"items":[]}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'win32',
    command: 'C:\\Tools\\orca.cmd',
    env: {},
    exists: () => false,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  bridge.setLogger((line) => logs.push(line))
  await assert.rejects(bridge.botItems('evil&name', true), /inválido/)
  assert.equal(logs.length, 1)
  assert.match(logs[0], /argumento-invalido/)
})

test('resolveOrcaCommand(win32): ignora orca.exe de 0 bytes e orca.cmd com irmão zerado', () => {
  const env = { USERPROFILE: 'C:\\Users\\user', LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' }
  const probe = probeFiles({
    [USER_EXE]: 0,
    [USER_CMD]: 665,
    [BUNDLED_CLI_EXE]: 1_200_000
  })
  assert.equal(
    resolveOrcaCommand('win32', env, probe.exists, probe.fileSize),
    BUNDLED_CLI_EXE,
    'pula o exe zerado e o .cmd cujo irmão está zerado'
  )
})

test('resolveOrcaCommand(win32): ignora candidato vazio no PATH (System32\\orca de 0 bytes)', () => {
  const dir = 'C:\\Windows\\System32'
  const exe = path.join(dir, 'orca.exe')
  const probe = probeFiles({ [exe]: 0 })
  assert.equal(resolveOrcaCommand('win32', { PATH: dir }, probe.exists, probe.fileSize), 'orca.cmd')
})

test('siblingExe ignora o .exe irmão de 0 bytes', () => {
  const cmd = path.join('C:\\Tools', 'orca.cmd')
  const exe = path.join('C:\\Tools', 'orca.exe')
  const zero = probeFiles({ [cmd]: 665, [exe]: 0 })
  assert.equal(siblingExe(cmd, zero.exists, zero.fileSize), null)
  const ok = probeFiles({ [exe]: 1024 })
  assert.equal(siblingExe(cmd, ok.exists, ok.fileSize), exe)
})

test('bridge(win32): cai no Electron-as-Node quando orca.exe está zerado', async () => {
  const calls: { file: string; args: string[]; options: Record<string, unknown> }[] = []
  const exec = ((
    file: string,
    args: string[],
    options: Record<string, unknown>,
    cb: Function
  ) => {
    calls.push({ file, args, options })
    cb(null, '{"ok":true,"result":{"items":[]}}', '')
  }) as unknown as typeof execFile
  const probe = probeFiles({
    [BROKEN_EXE]: 0,
    [BROKEN_CMD]: 665,
    [APP_EXE]: 180_000_000,
    [APP_CLI]: 5_000_000
  })
  const bridge = createBridge({
    platform: 'win32',
    command: BROKEN_CMD,
    env: {
      LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local',
      NODE_OPTIONS: '--inspect=9229',
      NODE_REPL_EXTERNAL_MODULE: 'C:\\hook.js'
    },
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await bridge.botItems('Lead Bot', true)

  assert.equal(calls.length, 1, 'orca.cmd nem é tentado quando o irmão está zerado')
  assert.equal(calls[0].file, APP_EXE)
  assert.equal(calls[0].args[0], APP_CLI)
  assert.deepEqual(calls[0].args.slice(1), [
    'bot',
    'item',
    'list',
    '--bot',
    'Lead Bot',
    '--json'
  ])
  assert.equal(calls[0].options.shell, false)
  assert.equal(calls[0].options.windowsHide, true)
  const env = calls[0].options.env as Record<string, string | undefined>
  assert.equal(env.ELECTRON_RUN_AS_NODE, '1')
  assert.equal(env.ORCA_CLI_COMMAND, 'orca')
  assert.equal(env.NODE_OPTIONS, undefined)
  assert.equal(env.ORCA_NODE_OPTIONS, '--inspect=9229')
  assert.equal(env.NODE_REPL_EXTERNAL_MODULE, undefined)
  assert.equal(env.ORCA_NODE_REPL_EXTERNAL_MODULE, 'C:\\hook.js')
})

test('exec cai para a próxima invocação após EFTYPE/EACCES e limpa o diagnostics', async () => {
  const primary = path.join('C:\\Tools', 'orca.exe')
  const calls: string[] = []
  const exec = ((file: string, _args: string[], _options: unknown, cb: Function) => {
    calls.push(path.win32.basename(file))
    if (file === primary) {
      cb(Object.assign(new Error('spawn EFTYPE'), { code: 'EFTYPE' }), '', '')
      return
    }
    cb(null, '{"ok":true,"result":{"workers":[]}}', '')
  }) as unknown as typeof execFile
  const probe = probeFiles({ [primary]: 1024, [APP_EXE]: 180_000_000, [APP_CLI]: 5_000_000 })
  const logs: string[] = []
  const bridge = createBridge({
    platform: 'win32',
    command: primary,
    env: { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' },
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  bridge.setLogger((line) => logs.push(line))

  await bridge.workerList(true)
  assert.deepEqual(calls, ['orca.exe', 'Orca.exe'])
  assert.equal(bridge.diagnostics(), undefined, 'sucesso no fallback limpa o lastFailure')
  assert.equal(logs.length, 0, 'nenhum noteFailure quando um fallback funciona')
})

test('exec só registra noteFailure quando todas as invocações falham', async () => {
  const primary = path.join('C:\\Tools', 'orca.exe')
  const exec = ((file: string, _args: string[], _options: unknown, cb: Function) => {
    const code = file === primary ? 'EFTYPE' : 'EACCES'
    cb(Object.assign(new Error(`spawn ${code}`), { code }), '', '')
  }) as unknown as typeof execFile
  const probe = probeFiles({ [primary]: 1024, [APP_EXE]: 180_000_000, [APP_CLI]: 5_000_000 })
  const logs: string[] = []
  const bridge = createBridge({
    platform: 'win32',
    command: primary,
    env: { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' },
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  bridge.setLogger((line) => logs.push(line))

  await assert.rejects(bridge.workerList(true))
  assert.match(bridge.diagnostics() ?? '', /CLI: EACCES \(Orca\.exe; Electron-as-Node CLI\)/)
  assert.equal(logs.length, 1)
})

test('resolveOrcaCommand(win32): ORCA_CLI_COMMAND com .exe de 0 bytes é rejeitado', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local', ORCA_CLI_COMMAND: BROKEN_EXE }
  const probe = probeFiles({ [BROKEN_EXE]: 0, [BROKEN_CMD]: 665 })
  const resolved = resolveOrcaCommand('win32', env, probe.exists, probe.fileSize)
  assert.notEqual(resolved, BROKEN_EXE, 'o .exe zerado configurado não pode ser aceito')
  assert.notEqual(resolved, BROKEN_CMD, '.cmd com irmão .exe zerado também é rejeitado')
})

test('bridge(win32): ORCA_CLI_COMMAND em resources\\bin\\orca.exe zerado usa a pista e acha Electron-as-Node', async () => {
  const calls: { file: string; args: string[] }[] = []
  const exec = ((file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push({ file, args })
    cb(null, '{"ok":true,"result":{"items":[]}}', '')
  }) as unknown as typeof execFile
  const probe = probeFiles({
    [BROKEN_EXE]: 0,
    [BROKEN_CMD]: 665,
    [APP_EXE]: 180_000_000,
    [APP_CLI]: 5_000_000
  })
  const bridge = createBridge({
    platform: 'win32',
    env: { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local', ORCA_CLI_COMMAND: BROKEN_EXE },
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await bridge.botItems('Lead Bot', true)
  assert.equal(calls.length, 1, 'nenhum .exe/.cmd zerado é tentado')
  assert.equal(calls[0].file, APP_EXE)
  assert.equal(calls[0].args[0], APP_CLI)
})

test('resolveOrcaCommand(win32): nome curto só com .exe zerado no PATH é rejeitado', () => {
  const binDir = 'C:\\BinQuebrado'
  const exe = path.join(binDir, 'orca.exe')
  const probe = probeFiles({ [exe]: 0 })
  const env = {
    PATH: binDir,
    LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local',
    ORCA_CLI_COMMAND: 'orca.exe'
  }
  const resolved = resolveOrcaCommand('win32', env, probe.exists, probe.fileSize)
  assert.notEqual(resolved, 'orca.exe', 'nome curto não pode voltar cru')
  assert.notEqual(resolved, exe, 'não pode resolver para o .exe zerado')
})

test('bridge(win32): nome curto orca.exe que resolve em 0 bytes não é spawnado; cai em Electron-as-Node', async () => {
  const binDir = 'C:\\BinQuebrado'
  const exe = path.join(binDir, 'orca.exe')
  const cmd = path.join(binDir, 'orca.cmd')
  const calls: { file: string; args: string[] }[] = []
  const exec = ((file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push({ file, args })
    cb(null, '{"ok":true,"result":{"items":[]}}', '')
  }) as unknown as typeof execFile
  const probe = probeFiles({
    [exe]: 0,
    [cmd]: 665,
    [APP_EXE]: 180_000_000,
    [APP_CLI]: 5_000_000
  })
  const bridge = createBridge({
    platform: 'win32',
    command: 'orca.exe',
    env: { PATH: binDir, LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' },
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await bridge.botItems('Lead Bot', true)
  assert.equal(calls.length, 1, 'o .exe zerado do PATH não é tentado')
  assert.equal(calls[0].file, APP_EXE)
})

test('buildInvocations(win32) nunca gera spawn de .exe zerado nem de .cmd com irmão zerado', async () => {
  const calls: string[] = []
  const exec = ((file: string, _args: string[], _options: unknown, cb: Function) => {
    calls.push(file)
    cb(null, '{"ok":true,"result":{"workers":[]}}', '')
  }) as unknown as typeof execFile
  const probe = probeFiles({ [BROKEN_EXE]: 0, [BROKEN_CMD]: 665 })

  const exeBridge = createBridge({
    platform: 'win32',
    command: BROKEN_EXE,
    env: {},
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await assert.rejects(exeBridge.workerList(true))
  assert.equal(calls.length, 0, 'o .exe de 0 bytes nunca é spawnado')

  const cmdBridge = createBridge({
    platform: 'win32',
    command: BROKEN_CMD,
    env: {},
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await assert.rejects(cmdBridge.workerList(true))
  assert.equal(calls.length, 0, 'o .cmd com .exe irmão zerado nunca é spawnado')
})

test('electronCliCandidates(win32) cobre Programs\\Orca, Programs\\orca e o pai de ORCA_CLI_COMMAND', () => {
  const lowerRoot = path.join('C:\\Users\\user\\AppData\\Local', 'Programs', 'orca')
  const lowerExe = path.join(lowerRoot, 'Orca.exe')
  const lowerCli = path.join(
    lowerRoot,
    'resources',
    'app.asar.unpacked',
    'out',
    'cli',
    'index.js'
  )
  const probe = probeFiles({
    [APP_EXE]: 1,
    [APP_CLI]: 1,
    [lowerExe]: 1,
    [lowerCli]: 1
  })
  const candidates = electronCliCandidates(
    { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' },
    BROKEN_EXE,
    probe.exists,
    probe.fileSize
  )
  const exes = candidates.map((candidate) => candidate.electronExe)
  assert(exes.includes(APP_EXE), 'descobre a raiz Programs\\Orca')
  assert(exes.includes(lowerExe), 'descobre a raiz Programs\\orca')
})

test('exec cai para Electron-as-Node quando o .exe falha com loader CJS (exit 1) e limpa o diagnostics', async () => {
  const primary = path.join('C:\\Tools', 'orca.exe')
  const calls: string[] = []
  const exec = ((file: string, _args: string[], _options: unknown, cb: Function) => {
    calls.push(path.win32.basename(file))
    if (file === primary) {
      cb(
        Object.assign(new Error('node:internal/modules/cjs/loader:1587'), { code: 1 }),
        '',
        'node:internal/modules/cjs/loader:1587\nCannot find module ...'
      )
      return
    }
    cb(null, '{"ok":true,"result":{"workers":[]}}', '')
  }) as unknown as typeof execFile
  const probe = probeFiles({ [primary]: 1024, [APP_EXE]: 180_000_000, [APP_CLI]: 5_000_000 })
  const bridge = createBridge({
    platform: 'win32',
    command: primary,
    env: { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' },
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await bridge.workerList(true)
  assert.deepEqual(calls, ['orca.exe', 'Orca.exe'])
  assert.equal(bridge.diagnostics(), undefined, 'sucesso no fallback limpa o lastFailure')
})

test('exec não mascara erro legítimo da CLI (exit 1 sem loader CJS) e não faz fallback', async () => {
  const primary = path.join('C:\\Tools', 'orca.exe')
  const calls: string[] = []
  const exec = ((file: string, _args: string[], _options: unknown, cb: Function) => {
    calls.push(path.win32.basename(file))
    cb(
      Object.assign(new Error('argumento inválido'), { code: 1 }),
      '',
      'erro: argumento inválido para --bot'
    )
  }) as unknown as typeof execFile
  const probe = probeFiles({ [primary]: 1024, [APP_EXE]: 180_000_000, [APP_CLI]: 5_000_000 })
  const bridge = createBridge({
    platform: 'win32',
    command: primary,
    env: { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' },
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await assert.rejects(bridge.workerList(true))
  assert.deepEqual(calls, ['orca.exe'], 'não tenta Electron-as-Node após erro legítimo')
  assert.match(bridge.diagnostics() ?? '', /CLI: 1 \(orca\.exe\)/)
})

test('exec(win32) cai para Electron-as-Node quando há [single-instance] (exit 3) e limpa o diagnostics', async () => {
  const primary = path.join('C:\\Tools', 'orca.exe')
  const calls: string[] = []
  const exec = ((file: string, _args: string[], _options: unknown, cb: Function) => {
    calls.push(path.win32.basename(file))
    if (file === primary) {
      cb(
        Object.assign(new Error('exit 3'), { code: 3 }),
        '',
        '[single-instance] Another Orca instance is already running for this userData profile'
      )
      return
    }
    cb(null, '{"ok":true,"result":{"workers":[]}}', '')
  }) as unknown as typeof execFile
  const probe = probeFiles({ [primary]: 1024, [APP_EXE]: 180_000_000, [APP_CLI]: 5_000_000 })
  const logs: string[] = []
  const bridge = createBridge({
    platform: 'win32',
    command: primary,
    env: { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' },
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false,
    now: () => 1_000
  })
  bridge.setLogger((line) => logs.push(line))

  await bridge.workerList(true)
  assert.deepEqual(calls, ['orca.exe', 'Orca.exe'], 'cai para Electron-as-Node após [single-instance]')
  assert.equal(bridge.diagnostics(), undefined, 'sucesso no fallback limpa o lastFailure')
  assert.equal(logs.length, 0, 'nenhum noteFailure quando o fallback funciona')
})

test('exec(win32) não mascara erro legítimo com exit 3 sem [single-instance] e não faz fallback', async () => {
  const primary = path.join('C:\\Tools', 'orca.exe')
  const calls: string[] = []
  const exec = ((file: string, _args: string[], _options: unknown, cb: Function) => {
    calls.push(path.win32.basename(file))
    cb(
      Object.assign(new Error('falha da CLI'), { code: 3 }),
      '',
      '{"ok":false,"error":"comando falhou"}'
    )
  }) as unknown as typeof execFile
  const probe = probeFiles({ [primary]: 1024, [APP_EXE]: 180_000_000, [APP_CLI]: 5_000_000 })
  const bridge = createBridge({
    platform: 'win32',
    command: primary,
    env: { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' },
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await assert.rejects(bridge.workerList(true))
  assert.deepEqual(calls, ['orca.exe'], 'erro legítimo não tenta Electron-as-Node')
  assert.match(bridge.diagnostics() ?? '', /CLI: 3 \(orca\.exe\)/, 'preserva o erro original')
})

test('bridge(win32) detecta raiz GUI por app.asar.unpacked/icudtl.dat/locales e prioriza Electron-as-Node', async () => {
  const guiRoot = path.join('C:\\Users\\user\\AppData\\Local', 'Programs', 'orca')
  const guiExe = path.join(guiRoot, 'Orca.exe')
  const guiWrapper = path.join(guiRoot, 'orca.exe')
  const guiCli = path.join(
    guiRoot,
    'resources',
    'app.asar.unpacked',
    'out',
    'cli',
    'index.js'
  )
  const icudtl = path.join(guiRoot, 'icudtl.dat')
  const locales = path.join(guiRoot, 'locales')
  const calls: { file: string; args: string[] }[] = []
  const exec = ((file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push({ file, args })
    cb(null, '{"ok":true,"result":{"items":[]}}', '')
  }) as unknown as typeof execFile
  const probe = probeFiles({
    [guiExe]: 180_000_000,
    [guiWrapper]: 180_000_000,
    [guiCli]: 5_000_000,
    [icudtl]: 1024,
    [locales]: 1024
  })
  const bridge = createBridge({
    platform: 'win32',
    command: guiWrapper,
    env: { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' },
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await bridge.botItems('Lead Bot', true)

  assert.equal(calls.length, 1, 'o wrapper GUI não é tentado como CLI direto')
  assert.equal(calls[0].file, guiExe, 'usa Orca.exe via Electron-as-Node')
  assert.equal(calls[0].args[0], guiCli)
  assert.deepEqual(calls[0].args.slice(1), [
    'bot',
    'item',
    'list',
    '--bot',
    'Lead Bot',
    '--json'
  ])
})

test('bridge(win32) reconhece daemon-host-profiles como raiz GUI e não usa orca.exe direto', async () => {
  const profilesRoot = path.join(
    'C:\\Users\\user\\AppData\\Roaming',
    'orca',
    'daemon-host-profiles',
    'p1'
  )
  const profilesExe = path.join(profilesRoot, 'Orca.exe')
  const profilesCli = path.join(
    profilesRoot,
    'resources',
    'app.asar.unpacked',
    'out',
    'cli',
    'index.js'
  )
  const icudtl = path.join(profilesRoot, 'icudtl.dat')
  const locales = path.join(profilesRoot, 'locales')
  const calls: { file: string; args: string[]; options: Record<string, unknown> }[] = []
  const exec = ((
    file: string,
    args: string[],
    options: Record<string, unknown>,
    cb: Function
  ) => {
    calls.push({ file, args, options })
    cb(null, '{"ok":true,"result":{"items":[]}}', '')
  }) as unknown as typeof execFile
  const probe = probeFiles({
    [profilesExe]: 180_000_000,
    [profilesCli]: 5_000_000,
    [icudtl]: 1024,
    [locales]: 1024
  })
  const bridge = createBridge({
    platform: 'win32',
    command: profilesExe,
    env: {},
    exists: probe.exists,
    fileSize: probe.fileSize,
    execFile: exec,
    execPath: profilesExe,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  await bridge.botItems('Lead Bot', true)

  assert.equal(calls.length, 1)
  assert.equal(calls[0].file, profilesExe)
  assert.equal(calls[0].args[0], profilesCli)
  const env = calls[0].options.env as Record<string, string | undefined>
  assert.equal(env.ELECTRON_RUN_AS_NODE, '1')
})
