// Testes da ponte CLI: montagem de `--environment` por subcomando, resolução do executável
// no Windows e JSON tolerante. Não executa o CLI real.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import {
  assertSafeArg,
  botServerLabel,
  buildCmdCommandLine,
  CLI_CONCURRENCY,
  createBridge,
  electronCliCandidates,
  environmentArgs,
  extractStdoutFailureDetail,
  ITEM_HISTORY_TTL_MS,
  mapWithConcurrency,
  MAX_BRIDGE_STATE_ENTRIES,
  MAX_ITEM_HISTORY_PAGES,
  parseCliJson,
  pruneStateMap,
  resolveOrcaCommand,
  siblingExe,
  TTL
} from './orca-cli-bridge'
import { mergeBotRecords, resolveAvatarSource } from './bot-fs-reader'
import type { BotFsRecord, BotMeta } from '../types'

const TARGET = 'paired-env'

test('environmentArgs: alvo pareado vira --environment; local/vazio não passa nada', () => {
  assert.deepEqual(environmentArgs(TARGET), ['--environment', TARGET])
  assert.deepEqual(environmentArgs('local'), [])
  assert.deepEqual(environmentArgs('  '), [])
  assert.deepEqual(environmentArgs(undefined), [])
})

test('diagnosticsMemory: local sem --environment e Remote com --environment (nunca --on)', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    const remote = args.includes('--environment')
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          totalMemory: remote ? 1000 : 2000,
          collectedAt: Date.UTC(2026, 11, 15, 14, 25, 10)
        }
      }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET
  })
  const [local, remote] = await Promise.all([
    bridge.diagnosticsMemory(null),
    bridge.diagnosticsMemory(TARGET)
  ])
  assert.deepEqual(calls[0], ['diagnostics', 'memory', '--json'])
  assert.deepEqual(calls[1], ['diagnostics', 'memory', '--environment', TARGET, '--json'])
  assert.equal(calls.some((args) => args.includes('--on')), false)
  assert.equal(local.totalMemoryBytes, 2000)
  assert.equal(remote.totalMemoryBytes, 1000)
  assert.equal(local.collectedAtBrt, '11:25:10 BRT')
})

test('os comandos recebem --environment na posição do subcomando', () => {
  const cases: { base: string[]; expected: string[] }[] = [
    { base: ['bot', 'list'], expected: ['bot', 'list', '--environment', TARGET] },
    {
      base: ['bot', 'chats', '--bot', 'Lead Bot'],
      expected: ['bot', 'chats', '--bot', 'Lead Bot', '--environment', TARGET]
    },
    {
      base: ['bot', 'item', 'list', '--bot', 'Lead Bot'],
      expected: ['bot', 'item', 'list', '--bot', 'Lead Bot', '--environment', TARGET]
    },
    {
      base: ['orchestration', 'worker-list', '--limit', '25'],
      expected: ['orchestration', 'worker-list', '--limit', '25', '--environment', TARGET]
    },
    {
      base: ['orchestration', 'run-list'],
      expected: ['orchestration', 'run-list', '--environment', TARGET]
    },
    {
      base: ['orchestration', 'worker-show', '--dispatch', 'ctx_1', '--full'],
      expected: ['orchestration', 'worker-show', '--dispatch', 'ctx_1', '--full', '--environment', TARGET]
    },
    {
      base: ['worktree', 'ps', '--since', '7d'],
      expected: ['worktree', 'ps', '--since', '7d', '--environment', TARGET]
    }
  ]
  for (const entry of cases) {
    assert.deepEqual([...entry.base, ...environmentArgs(TARGET)], entry.expected)
  }
})

test('botChats usa --all + --environment, tolera model/effort e respeita cache curto e force', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    cb(
      null,
      '{"ok":true,"result":{"chats":[{"id":"c1","title":"Home","lastActivityAt":1,"model":"opencode-go/glm-5.3","effort":"HIGH","effortSource":" default "},{"id":"c2","title":"Fechado","closed":true,"model":"opencode-go/deepseek-v4.1-flash","effort":" MAX ","effortSource":"  explicit  "},{"id":"c3","title":"Sem modelo","model":null,"effort":null,"effortSource":null},{"id":"c4","title":"Ausente"}]}}',
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  const first = await bridge.botChats('Lead Bot')
  assert.equal(first[0].id, 'c1')
  assert.equal(first[0].model, 'opencode-go/glm-5.3')
  assert.equal(first[0].effort, 'HIGH')
  assert.equal(first[1].model, 'opencode-go/deepseek-v4.1-flash')
  assert.equal(first[1].effort, 'MAX')
  assert.equal(first[2].model, null)
  assert.equal(first[2].effort, null)
  assert.equal(first[3].model, null)
  assert.equal(first[3].effort, null)
  assert.equal(first[0].effortSource, 'default')
  assert.equal(first[1].effortSource, 'explicit')
  assert.equal(first[2].effortSource, null)
  assert.equal(first[3].effortSource, null)
  await bridge.botChats('Lead Bot')
  assert.equal(calls.length, 1, 'segunda chamada sem force vem do cache')
  await bridge.botChats('Lead Bot', true)
  assert.equal(calls.length, 2, 'force ignora o cache')
  assert.deepEqual(calls[0], [
    'bot',
    'chats',
    '--all',
    '--bot',
    'Lead Bot',
    '--environment',
    TARGET,
    '--json'
  ])
})

test('agentList lê model/effort por orcaSessionId, tolera null e mantém o registro local rico no dedupeBy', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    const remote = args.includes('--environment')
    const agents = remote
      ? [
          { orcaSessionId: 'sess-dup', agent: 'opencode', model: null, effort: null },
          {
            orcaSessionId: 'sess-remote',
            agent: 'opencode',
            model: 'opencode-go/glm-5.3',
            effort: 'HIGH',
            effortSource: ' default '
          },
          {
            orcaSessionId: 'sess-effort-local',
            agent: 'opencode',
            model: 'opencode-go/glm-5.3',
            effort: null
          },
          {
            orcaSessionId: 'sess-effort-remote',
            agent: 'opencode',
            model: 'opencode-go/glm-5.3',
            effort: 'LOW'
          },
          {
            orcaSessionId: 'sess-src-local',
            agent: 'opencode',
            model: 'opencode-go/glm-5.3',
            effort: 'MAX',
            effortSource: null
          },
          {
            orcaSessionId: 'sess-src-remote',
            agent: 'opencode',
            model: 'opencode-go/glm-5.3',
            effort: 'MAX',
            effortSource: 'default'
          }
        ]
      : [
          { orcaSessionId: 'sess-dup', agent: 'opencode', model: 'opencode-go/glm-5.3', effort: 'MAX' },
          {
            orcaSessionId: 'sess-null',
            agent: 'opencode',
            model: null,
            effort: null,
            effortSource: null
          },
          { orcaSessionId: 'sess-absent', agent: 'opencode' },
          {
            orcaSessionId: 'sess-effort-local',
            agent: 'opencode',
            model: 'opencode-go/glm-5.3',
            effort: 'MEDIUM'
          },
          {
            orcaSessionId: 'sess-effort-remote',
            agent: 'opencode',
            model: 'opencode-go/glm-5.3',
            effort: null
          },
          {
            orcaSessionId: 'sess-src-local',
            agent: 'opencode',
            model: 'opencode-go/glm-5.3',
            effort: 'MAX',
            effortSource: 'default'
          },
          {
            orcaSessionId: 'sess-src-remote',
            agent: 'opencode',
            model: 'opencode-go/glm-5.3',
            effort: 'MAX',
            effortSource: null
          }
        ]
    cb(null, JSON.stringify({ ok: true, result: { agents } }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
  const agents = await bridge.agentList()
  const byId = new Map(agents.map((agent) => [agent.orcaSessionId, agent]))
  assert.equal(byId.get('sess-dup')?.model, 'opencode-go/glm-5.3')
  assert.equal(byId.get('sess-dup')?.effort, 'MAX')
  assert.equal(byId.get('sess-remote')?.model, 'opencode-go/glm-5.3')
  assert.equal(byId.get('sess-remote')?.effort, 'HIGH')
  assert.equal(byId.get('sess-effort-local')?.effort, 'MEDIUM')
  assert.equal(byId.get('sess-effort-remote')?.effort, 'LOW')
  assert.equal(byId.get('sess-null')?.model, null)
  assert.equal(byId.get('sess-null')?.effort, null)
  assert.equal(byId.get('sess-absent')?.model, undefined)
  assert.equal(byId.get('sess-absent')?.effort, undefined)
  assert.equal(byId.get('sess-dup')?.effortSource, null)
  assert.equal(byId.get('sess-remote')?.effortSource, 'default')
  assert.equal(byId.get('sess-null')?.effortSource, null)
  assert.equal(byId.get('sess-absent')?.effortSource, null)
  assert.equal(byId.get('sess-src-local')?.effortSource, 'default')
  assert.equal(byId.get('sess-src-remote')?.effortSource, 'default')
  const remoteCall = calls.find((args) => args.includes('--environment'))
  const localCall = calls.find((args) => !args.includes('--environment'))
  assert.deepEqual(remoteCall?.slice(0, 5), ['agent', 'list', '--environment', TARGET, '--json'])
  assert.deepEqual(localCall, ['agent', 'list', '--json'])
})

test('resolveOrcaCommand: linux/mac usa orca, Windows prefere orca.cmd', () => {
  assert.equal(resolveOrcaCommand('linux', {}), 'orca')
  assert.equal(resolveOrcaCommand('darwin', {}), 'orca')
  assert.equal(resolveOrcaCommand('win32', { PATH: 'C:\\nao-existe' }), 'orca.cmd')
  assert.equal(resolveOrcaCommand('linux', { ORCA_CLI_COMMAND: '/opt/orca' }), '/opt/orca')
})

test('parseCliJson aceita BOM, espaços e ruído em volta do objeto', () => {
  assert.deepEqual(parseCliJson('{"ok":true,"result":{"bots":[]}}'), {
    ok: true,
    result: { bots: [] }
  })
  assert.deepEqual(parseCliJson('\uFEFF  {"ok":true}  '), { ok: true })
  assert.deepEqual(parseCliJson('aviso\n{"ok":true,"result":1}\nfim'), {
    ok: true,
    result: 1
  })
})

test('bots do CLI sem pasta local caem em mascote determinístico por hash do id', () => {
  const metas: BotMeta[] = [
    { id: '00000000-0000-4000-8000-000000000001', name: 'Lead Bot', agent: 'antigravity' },
    { id: '00000000-0000-4000-8000-000000000009', name: 'Repo Bot', agent: 'opencode' },
    { id: '00000000-0000-4000-8000-000000000022', name: 'Web Bot', agent: 'opencode' },
    { id: '00000000-0000-4000-8000-000000000006', name: 'Crawler Bot', agent: 'opencode' },
    { id: '00000000-0000-4000-8000-000000000023', name: 'Dev Bot', agent: 'opencode' },
    { id: '00000000-0000-4000-8000-000000000012', name: 'Profile Bot', agent: 'opencode' }
  ]
  const records = mergeBotRecords([], metas)
  const byName = new Map(records.map((record) => [record.name, record]))

  for (const name of ['Lead Bot', 'Repo Bot', 'Web Bot', 'Crawler Bot', 'Dev Bot']) {
    assert.equal(byName.get(name)?.avatar.kind, 'asset')
    assert.match(byName.get(name)?.avatar.src ?? '', /^assets\/bot-mascots\/[A-Z0-9]+\.svg$/)
  }
  assert.equal(byName.get('Profile Bot')?.folder, 'profile-bot')
  // Bot novo/remoto sem asset empacotado ganha mascote determinístico, não iniciais no cinza.
  const profileBot = byName.get('Profile Bot')
  assert.equal(profileBot?.avatar.kind, 'asset')
  assert.match(profileBot?.avatar.src ?? '', /^assets\/bot-mascots\/[A-Z0-9]+\.svg$/)
  assert.notEqual(profileBot?.avatarColor, '#475569')
})

test('mergeBotRecords: motor vivo do CLI vence o bot.json local antigo', () => {
  const disk: BotFsRecord[] = [
    {
      folder: 'frontend-bot',
      id: 'bot-fe',
      name: 'Frontend Bot',
      agent: 'other',
      avatarRaw: null,
      avatarColor: null,
      generatedOverMascot: null,
      avatarRevision: null,
      avatarPngPath: null,
      avatarMtimeMs: null,
      avatarSize: null,
      avatar: { kind: 'fallback', src: null }
    }
  ]
  const merged = mergeBotRecords(disk, [
    { id: 'bot-fe', name: 'Frontend Bot', agent: 'claude' }
  ])
  assert.equal(merged.length, 1)
  assert.equal(merged[0].agent, 'claude')
})

test('mergeBotRecords: avatar/cor opcionais do CLI preenchem bot local sem avatar local', () => {
  const disk: BotFsRecord[] = [
    {
      folder: 'frontend-bot',
      id: 'bot-fe',
      name: 'Frontend Bot',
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
  ]
  const merged = mergeBotRecords(disk, [
    { id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode', avatar: 'mascot:A1', avatarColor: '#123456' }
  ])
  assert.equal(merged[0].avatar.src, 'assets/bot-mascots/A1.svg')
  assert.equal(merged[0].avatarColor, '#123456')
})

test('mergeBotRecords: bot sem pasta local recebe mascote e cor determinísticos pelo id', () => {
  const meta: BotMeta = { id: 'novo-bot-remoto', name: 'Bot Remoto Novo', agent: 'gemini' }
  const first = mergeBotRecords([], [meta])[0]
  const second = mergeBotRecords([], [meta])[0]
  assert.deepEqual(first.avatar, second.avatar)
  assert.equal(first.avatar.kind, 'asset')
  assert.match(first.avatar.src ?? '', /^assets\/bot-mascots\/[A-Z0-9]+\.svg$/)
  assert.match(first.avatarColor ?? '', /^#[0-9a-f]{6}$/i)
  assert.notEqual(first.avatarColor, '#475569')
})

test('avatar local (~/.orca/bots) vence o fallback sem assets privados empacotados', () => {
  const local = resolveAvatarSource(
    { avatar: 'upload:abc' },
    'data:image/png;base64,AAA',
    'studio-bot'
  )
  assert.deepEqual(local, { kind: 'data', src: 'data:image/png;base64,AAA' })
  const fallback = resolveAvatarSource({}, null, 'studio-bot')
  assert.deepEqual(fallback, { kind: 'fallback', src: null })
})

test('mergeBotRecords não duplica bot local que já veio do CLI e não sobrescreve o disco', () => {
  const existing = mergeBotRecords([], [
    { id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }
  ])
  const merged = mergeBotRecords(existing, [
    { id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }
  ])
  assert.equal(merged.length, 1)
})

// --- Bug 2: resolução do executável e execução de .cmd no Windows -------------------------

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

// --- Bug: orca.exe zerado (EFTYPE) e fallback Electron-as-Node no Windows -----------------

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

// --- ORCA_CLI_COMMAND inválido/zerado, nomes curtos e fallback de loader CJS ---------------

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

// --- [single-instance] do Electron GUI (exit 3) e raízes GUI sem app.asar ----------------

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

// --- hostId canônico do ambiente pareado (Host API 1.11) --------------------------------

function hostListExec(hosts: unknown[]) {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    cb(null, JSON.stringify({ ok: true, result: { hosts } }), '')
  }) as unknown as typeof execFile
  return { exec, calls }
}

test('remoteHostId resolve runtime:<id> a partir de orca host list --json', async () => {
  const { exec, calls } = hostListExec([
    { kind: 'local', name: 'este-pc', id: 'local', selector: '' },
    { kind: 'environment', name: TARGET, id: 'abc-123', selector: `--environment ${TARGET}` }
  ])
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(), 'runtime:abc-123')
  assert.deepEqual(calls[0], ['host', 'list', '--json'])
})

test('remoteHostId retorna local quando targetEnvironment é local, sem chamar o CLI', async () => {
  const { exec, calls } = hostListExec([])
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(), 'local')
  assert.equal(calls.length, 0)
})

test('remoteHostId retorna null quando o host não é encontrado', async () => {
  const { exec } = hostListExec([
    { kind: 'environment', name: 'outro-ambiente', id: 'zzz', selector: '--environment outro-ambiente' }
  ])
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(), null)
})

test('remoteHostId retorna null quando a consulta falha', async () => {
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    cb(Object.assign(new Error('boom'), { code: 'EIO' }), '', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(), null)
})

test('remoteHostId mantém id já prefixado (runtime:/ssh:) e normaliza uuid puro', async () => {
  const { exec } = hostListExec([
    { kind: 'environment', name: TARGET, id: 'runtime:pre', selector: `--environment ${TARGET}` }
  ])
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(), 'runtime:pre')
})

test('rastreia escopo de bots, workers e worktrees por id e por nome', async () => {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const remote = args.includes('--environment')
    if (args.includes('bot') && args.includes('list')) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: remote
              ? [{ id: 'r1', name: 'RemoteBot', agent: 'opencode' }]
              : [{ id: 'l1', name: 'LocalBot', agent: 'opencode' }]
          }
        }),
        ''
      )
      return
    }
    if (args.includes('worker-list')) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { workers: [{ dispatchId: remote ? 'd-remote' : 'd-local', taskId: 't', state: 'working' }] }
        }),
        ''
      )
      return
    }
    if (args.includes('worktree') && args.includes('ps')) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { worktrees: [{ worktreeId: remote ? 'wt-remote' : 'wt-local', bot: 'x' }] }
        }),
        ''
      )
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
  await bridge.botList(true)
  await bridge.workerList(true)
  await bridge.worktreePs(true)
  assert.equal(bridge.botScopeFor('LocalBot'), 'local')
  assert.equal(bridge.botScopeFor('RemoteBot'), 'remote')
  assert.equal(bridge.botScopeFor('desconhecido', 'l1'), 'local')
  assert.equal(bridge.botScopeFor('desconhecido', 'r1'), 'remote')
  assert.equal(bridge.workerScopeFor('d-local'), 'local')
  assert.equal(bridge.workerScopeFor('d-remote'), 'remote')
  assert.equal(bridge.worktreeScopeFor('wt-local'), 'local')
  assert.equal(bridge.worktreeScopeFor('wt-remote'), 'remote')
})

test('workerList prefere o registro local completo ao stub remoto do mesmo dispatch e grava workerScope local', async () => {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const remote = args.includes('--environment')
    if (args.includes('worker-list')) {
      const workers = remote
        ? [
            {
              dispatchId: 'ctx_dup',
              taskId: 'task-dup',
              state: 'working',
              host: 'remote'
            },
            { dispatchId: 'ctx_remote_only', taskId: 'task-r', state: 'working', host: 'local' }
          ]
        : [
            {
              dispatchId: 'ctx_dup',
              taskId: 'task-dup',
              state: 'working',
              agent: 'opencode',
              workspace: 'wt-remote',
              host: 'local',
              terminal: 'term-1',
              coordinatedFrom: 'backend'
            }
          ]
      cb(null, JSON.stringify({ ok: true, result: { workers } }), '')
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
  const workers = await bridge.workerList(true)
  const merged = workers.find((worker) => worker.dispatchId === 'ctx_dup')
  assert.equal(workers.filter((worker) => worker.dispatchId === 'ctx_dup').length, 1)
  assert.equal(merged?.agent, 'opencode')
  assert.equal(merged?.workspace, 'wt-remote')
  assert.equal(merged?.host, 'local')
  assert.equal(bridge.workerScopeFor('ctx_dup'), 'local')
  assert.equal(bridge.workerScopeFor('ctx_remote_only'), 'remote')
})

// --- Robustez do CLI remoto: pool de concorrência, timeout e stale-while-error ----------

test('mapWithConcurrency respeita o teto de spawns simultâneos e mantém a ordem', async () => {
  let active = 0
  let maxActive = 0
  const values = Array.from({ length: 12 }, (_, index) => index)
  const result = await mapWithConcurrency(values, 4, async (value) => {
    active += 1
    maxActive = Math.max(maxActive, active)
    await new Promise((resolve) => setTimeout(resolve, 5))
    active -= 1
    return value * 2
  })
  assert.equal(maxActive, 4, 'nunca passa de 4 execuções simultâneas')
  assert.deepEqual(result, values.map((value) => value * 2))
})

test('CLI_CONCURRENCY fica no intervalo de 3 a 4 spawns simultâneos', () => {
  assert.ok(CLI_CONCURRENCY >= 3 && CLI_CONCURRENCY <= 4)
})

test('chamadas remotas usam timeout maior que as locais', async () => {
  const timeouts: (number | undefined)[] = []
  const exec = ((_file: string, _args: string[], options: { timeout?: number }, cb: Function) => {
    timeouts.push(options?.timeout)
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false,
    timeoutMs: 8000,
    remoteTimeoutMs: 15000
  })
  await bridge.workerList(true)
  await bridge.hostList(true)
  assert.equal(timeouts[0], 15000, 'workerList remoto usa o timeout remoto')
  assert.equal(timeouts[1], 8000, 'host list local mantém o timeout curto')
})

test('botItems preserva a esteira em falha transitória e avisa nos diagnostics', async () => {
  let failing = false
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    if (failing) {
      cb(
        Object.assign(new Error('remote_runtime_unavailable'), {
          code: 'EIO',
          stderr: ''
        }),
        '',
        ''
      )
      return
    }
    cb(null, JSON.stringify({ ok: true, result: { items: [{ number: 1, title: 'Entregar' }] } }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })

  const first = await bridge.botItems('Dev Bot', true)
  assert.equal(first.length, 1)

  failing = true
  const stale = await bridge.botItems('Dev Bot', true)
  assert.equal(stale.length, 1, 'falha transitória não apaga os itens da esteira')
  assert.match(bridge.diagnostics() ?? '', /dados em cache \(degradados\)/)
  assert.match(bridge.diagnostics() ?? '', /CLI: EIO/)
})

test('resposta vazia bem-sucedida atualiza o cache e não fica presa no stale', async () => {
  let payload = { items: [{ number: 1, title: 'Entregar' }] }
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    cb(null, JSON.stringify({ ok: true, result: payload }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })

  assert.equal((await bridge.botItems('Dev Bot', true)).length, 1)
  payload = { items: [] }
  assert.equal(
    (await bridge.botItems('Dev Bot', true)).length,
    0,
    'lista vazia legítima substitui o último snapshot válido'
  )
  assert.doesNotMatch(bridge.diagnostics() ?? '', /dados em cache/)
})

test('workerList e worktreePs preservam workers/worktrees válidos em falha remota', async () => {
  let failing = false
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (failing) {
      cb(Object.assign(new Error('remote_runtime_unavailable'), { code: 'EIO' }), '', '')
      return
    }
    if (args.includes('worker-list')) {
      cb(
        null,
        JSON.stringify({ ok: true, result: { workers: [{ dispatchId: 'd-1', taskId: 't', state: 'working' }] } })
      )
      return
    }
    cb(
      null,
      JSON.stringify({ ok: true, result: { worktrees: [{ worktreeId: 'wt-1', bot: 'Dev Bot' }] } })
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })

  assert.equal((await bridge.workerList(true)).length, 1)
  assert.equal((await bridge.worktreePs(true)).length, 1)

  failing = true
  assert.equal((await bridge.workerList(true)).length, 1, 'workers válidos preservados')
  assert.equal((await bridge.worktreePs(true)).length, 1, 'worktrees válidas preservadas')
  assert.match(bridge.diagnostics() ?? '', /dados em cache \(degradados\)/)
})

test('remoteHostId preserva o hostId canônico quando o host list falha', async () => {
  let failing = false
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    if (failing) {
      cb(Object.assign(new Error('remote_runtime_unavailable'), { code: 'EIO' }), '', '')
      return
    }
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          hosts: [{ kind: 'environment', name: TARGET, id: 'abc', selector: `--environment ${TARGET}` }]
        }
      })
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })

  assert.equal(await bridge.remoteHostId(true), 'runtime:abc')
  failing = true
  assert.equal(await bridge.remoteHostId(true), 'runtime:abc', 'hostId válido preservado na falha')
})

// --- Diagnóstico: erro do CLI no stdout com stderr vazio -------------------------------

test('extractStdoutFailureDetail lê JSON ok:false, texto puro e stdout vazio', () => {
  assert.equal(
    extractStdoutFailureDetail(
      '{"ok":false,"error":{"code":"remote_runtime_unavailable","message":"Could not connect to the remote Orca runtime."}}'
    ),
    'remote_runtime_unavailable: Could not connect to the remote Orca runtime.'
  )
  assert.equal(extractStdoutFailureDetail('{"ok":false,"error":"argumento inválido"}'), 'argumento inválido')
  assert.equal(
    extractStdoutFailureDetail('erro: remote_runtime_unavailable: Could not connect'),
    'erro: remote_runtime_unavailable: Could not connect'
  )
  assert.equal(extractStdoutFailureDetail('   \n '), undefined)
})

test('stderr vazio + stdout JSON ok:false registra código e mensagem no diagnostics', async () => {
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    const error = Object.assign(new Error('exit 1'), { code: 1 })
    cb(
      error,
      '{"ok":false,"error":{"code":"remote_runtime_unavailable","message":"Could not connect to the remote Orca runtime."}}',
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  await assert.rejects(bridge.workerList(true))
  const diagnostics = bridge.diagnostics() ?? ''
  assert.match(diagnostics, /CLI: 1/)
  assert.match(diagnostics, /remote_runtime_unavailable/)
  assert.match(diagnostics, /Could not connect to the remote Orca runtime\./)
})

test('stderr vazio + stdout texto simples registra a linha útil no diagnostics', async () => {
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    const error = Object.assign(new Error('exit 1'), { code: 1 })
    cb(error, 'erro: remote_runtime_unavailable: falha no túnel remota', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: false
  })
  await assert.rejects(bridge.workerList(true))
  assert.match(bridge.diagnostics() ?? '', /falha no túnel remota/)
})

// --- Bots zumbis de disco, escopo local explícito e volume de chamadas -------------------

function disco(
  overrides: Partial<BotFsRecord> & { name: string; folder: string }
): BotFsRecord {
  return {
    id: overrides.id ?? overrides.folder,
    agent: 'opencode',
    avatarRaw: null,
    avatarColor: null,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar: { kind: 'fallback', src: null },
    ...overrides
  }
}

test('mergeBotRecords: com bot list válido, bots só do disco (zumbis) não entram', () => {
  const discoRecords = [
    disco({ name: 'Profile Bot', folder: 'profile-bot', id: 'l1' }),
    disco({ name: 'Fantasma', folder: 'fantasma', id: 'z1' }),
    disco({ name: 'Unreviewed agent work', folder: 'unreviewed-agent-work', id: 'u1' })
  ]
  const metas: BotMeta[] = [{ id: 'l1', name: 'Profile Bot', agent: 'opencode' }]
  const merged = mergeBotRecords(discoRecords, metas, { botListOk: true })

  assert.deepEqual(
    merged.map((record) => record.name),
    ['Profile Bot'],
    'só o bot que existe no CLI permanece; zumbis e bot interno são ignorados'
  )
})

test('mergeBotRecords: bot do CLI é enriquecido pelo avatar do disco', () => {
  const discoRecords = [
    disco({
      name: 'Frontend Bot',
      folder: 'frontend-bot',
      id: 'bot-fe',
      avatar: { kind: 'data', src: 'data:image/png;base64,AAA' }
    })
  ]
  const merged = mergeBotRecords(discoRecords, [
    { id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }
  ])
  assert.equal(merged.length, 1)
  assert.deepEqual(merged[0].avatar, { kind: 'data', src: 'data:image/png;base64,AAA' })
})

test('mergeBotRecords: falha total do bot list usa o disco, menos o unreviewed', () => {
  const discoRecords = [
    disco({ name: 'Fantasma', folder: 'fantasma', id: 'z1' }),
    disco({ name: 'Profile Bot', folder: 'profileBot', id: 'l1' }),
    disco({ name: 'Unreviewed agent work', folder: 'unreviewed-agent-work', id: 'u1' })
  ]
  const merged = mergeBotRecords(discoRecords, [], { botListOk: false })
  assert.deepEqual(
    merged.map((record) => record.name),
    ['Fantasma', 'Profile Bot'],
    'fallback de disco preserva bots reais e oculta o unreviewed'
  )
})

test('botScopeFor: escopo explícito local vence o padrão remoto', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    cb(null, '{"ok":true,"result":{"items":[]}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })

  assert.equal(bridge.botScopeFor('Fantasma', undefined, 'local'), 'local')
  assert.equal(bridge.botScopeFor('fantasma', undefined), 'remote')

  await bridge.botItems('Fantasma', false, 'local')
  assert.ok(
    !calls[0].includes('--environment'),
    'bot exclusivamente local nunca consulta o Remote (sem --environment)'
  )
})

test('botList lança em falha total (sem último válido) para o worker cair no disco', async () => {
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    cb(Object.assign(new Error('remote_runtime_unavailable'), { code: 'EIO' }), '', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
  await assert.rejects(bridge.botList(true), /bot list indisponível/)
})

function botListBridge(remoteBots: unknown[], localBots: unknown[]) {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const remote = args.includes('--environment')
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(null, JSON.stringify({ ok: true, result: { bots: remote ? remoteBots : localBots } }), '')
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  return createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
}

test('botList suprime homônimo pausado de id distinto quando há ativo com o mesmo nome', async () => {
  const localActive = botListBridge(
    [{ id: 'r-orca', name: 'Dev Bot', agent: 'opencode', paused: true }],
    [{ id: 'l-orca', name: 'Dev Bot', agent: 'opencode', paused: false }]
  )
  const localBots = await localActive.botList(true)
  assert.deepEqual(localBots.map((bot) => bot.id), ['l-orca'])
  assert.equal(localBots[0].paused, false)
  assert.equal(localActive.botScopeFor('Dev Bot'), 'local')
  assert.equal(localActive.botScopeFor('Dev Bot', 'l-orca'), 'local')
  assert.equal(localActive.botScopeFor('Dev Bot', 'r-orca'), 'local')
  assert.equal(localActive.botEnvironmentFor('Dev Bot'), null)

  const remoteActive = botListBridge(
    [{ id: 'r-orca', name: 'Dev Bot', agent: 'opencode' }],
    [{ id: 'l-orca', name: 'Dev Bot', agent: 'opencode', paused: true }]
  )
  const remoteBots = await remoteActive.botList(true)
  assert.deepEqual(remoteBots.map((bot) => bot.id), ['r-orca'])
  assert.equal(remoteActive.botScopeFor('Dev Bot'), 'remote')
  assert.equal(remoteActive.botScopeFor('Dev Bot', 'l-orca'), 'remote')
  assert.equal(remoteActive.botEnvironmentFor('Dev Bot'), TARGET)
})

test('botList preserva homônimos ativos locais e remotos com ids distintos e mantém escopo por id', async () => {
  const bridge = botListBridge(
    [{ id: 'r-orca', name: 'Dev Bot', agent: 'opencode' }],
    [{ id: 'l-orca', name: 'Dev Bot', agent: 'opencode' }]
  )

  const bots = await bridge.botList(true)
  const orcaDevs = bots.filter((bot) => bot.name === 'Dev Bot')
  assert.equal(orcaDevs.length, 2)
  assert.deepEqual(orcaDevs.map((bot) => bot.id).sort(), ['l-orca', 'r-orca'])
  assert.equal(bridge.botScopeFor('Dev Bot', 'l-orca'), 'local')
  assert.equal(bridge.botScopeFor('Dev Bot', 'r-orca'), 'remote')
})

test('botList mantém visível bot pausado sem homônimo ativo com o mesmo nome', async () => {
  const bridge = botListBridge(
    [],
    [{ id: 'p-orca', name: 'Dev Bot', agent: 'opencode', paused: true }]
  )

  const bots = await bridge.botList(true)
  assert.equal(bots.length, 1)
  assert.equal(bots[0].id, 'p-orca')
  assert.equal(bots[0].paused, true)
  assert.equal(bridge.botScopeFor('Dev Bot'), 'local')
})

test('botList com mesmo id em escopos prefere o ativo local ao pausado remoto e atualiza o escopo', async () => {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const remote = args.includes('--environment')
    if (args[0] === 'bot' && args[1] === 'list') {
      const bots = remote
        ? [{ id: 'same-id', name: 'Dev Bot', agent: 'opencode', paused: true }]
        : [{ id: 'same-id', name: 'Dev Bot', agent: 'opencode' }]
      cb(null, JSON.stringify({ ok: true, result: { bots } }), '')
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })

  const bots = await bridge.botList(true)
  assert.equal(bots.length, 1)
  assert.equal(bots[0].paused, undefined)
  assert.equal(bridge.botScopeFor('Dev Bot', 'same-id'), 'local')
  assert.equal(bridge.botScopeFor('Dev Bot'), 'local')
})

test('botListLocalFailed: falha local com remoto OK expõe fallback e limpa ao recuperar/invalidar', async () => {
  let localFails = true
  const clock = { now: 1_000 }
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const remote = args.includes('--environment')
    if (args[0] === 'bot' && args[1] === 'list') {
      if (!remote && localFails) {
        cb(Object.assign(new Error('timeout no cli local'), { code: 'ETIMEDOUT' }), '', '')
        return
      }
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: remote
              ? [
                  { id: 'remote-bot-1', name: 'Remote Bot One', agent: 'opencode' },
                  { id: 'remote-paused-1', name: 'Local Bot One', agent: 'opencode', paused: true }
                ]
              : [{ id: 'local-bot-1', name: 'Local Bot One', agent: 'opencode' }]
          }
        }),
        ''
      )
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'remote-host-a',
    includeLocalBots: true,
    now: () => clock.now
  })

  assert.equal(bridge.botListLocalFailed(), false)
  const bots = await bridge.botList(true)
  assert.equal(bridge.botListLocalFailed(), true)
  assert.deepEqual(
    bots.map((bot) => bot.id).sort(),
    ['remote-bot-1', 'remote-paused-1']
  )
  const diagnostics = bridge.diagnostics() ?? ''
  assert.match(diagnostics, /@ local/)
  assert.doesNotMatch(diagnostics, /@ remote-host-a/)

  localFails = false
  clock.now += 1_000
  await bridge.botList(true)
  assert.equal(bridge.botListLocalFailed(), false)

  clock.now += TTL.bots + 1
  localFails = true
  const stale = await bridge.botList(true)
  assert.equal(
    bridge.botListLocalFailed(),
    true,
    'falha local com último valor válido (stale) ainda conta como falha do ciclo'
  )
  assert.ok(stale.some((bot) => bot.id === 'local-bot-1'), 'stale local preserva o bot local')
  assert.equal(stale.some((bot) => bot.id === 'remote-paused-1'), false)

  bridge.invalidate()
  assert.equal(bridge.botListLocalFailed(), false)

  const remoteOnly = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'remote-host-a',
    includeLocalBots: false,
    now: () => clock.now
  })
  await remoteOnly.botList(true)
  assert.equal(remoteOnly.botListLocalFailed(), false)
})

test('botList local descobre bots ativos com server sem opt-in e roteia cada ambiente pareado', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: [
              { id: 'l1', name: 'Local Bot', agent: 'opencode', paused: false, chats: { count: 1 } },
              {
                id: 'r1',
                name: 'Studio Bot',
                agent: 'opencode',
                paused: false,
                server: { name: 'remote-studio', on: 'studio-env' }
              },
              {
                id: 'r2',
                name: 'Runner Bot',
                agent: 'antigravity',
                server: { name: 'eu-runner', on: 'runner-id' }
              },
              {
                id: 'r-paused',
                name: 'Legacy Paused',
                agent: 'opencode',
                paused: true,
                server: { name: 'remote-studio', on: 'studio-env' }
              }
            ]
          }
        }),
        ''
      )
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: true
  })

  const bots = await bridge.botList(true)
  assert.deepEqual(bots.map((bot) => bot.id), ['l1', 'r1', 'r2'])
  assert.equal(
    calls.filter((args) => args[0] === 'bot' && args[1] === 'list').length,
    1,
    'descoberta local usa só o bot list sem --environment'
  )
  assert.equal(calls.some((args) => args.includes('--environment')), false)
  assert.equal(bridge.botScopeFor('Local Bot', 'l1'), 'local')
  assert.equal(bridge.botEnvironmentFor('Local Bot', 'l1'), null)
  assert.equal(bridge.botScopeFor('Studio Bot', 'r1'), 'remote')
  assert.equal(bridge.botEnvironmentFor('Studio Bot', 'r1'), 'studio-env')
  assert.equal(bridge.botScopeFor('Runner Bot', 'r2'), 'remote')
  assert.equal(bridge.botEnvironmentFor('Runner Bot', 'r2'), 'runner-id')
  assert.equal(bots.find((bot) => bot.id === 'r1')?.server?.name, 'remote-studio')
})

test('botList local: homônimo remoto pausado nunca sobrescreve, duplica ou corrompe bot local ativo', async () => {
  const localActiveWithRemotePaused = (shareId: boolean) => {
    const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
      if (args[0] === 'bot' && args[1] === 'list') {
        cb(
          null,
          JSON.stringify({
            ok: true,
            result: {
              bots: [
                { id: shareId ? 'same-id' : 'l1', name: 'Shared Bot', agent: 'opencode', paused: false },
                {
                  id: shareId ? 'same-id' : 'r-paused',
                  name: 'Shared Bot',
                  agent: 'opencode',
                  paused: true,
                  server: { name: 'remote-studio', on: 'studio-env' }
                }
              ]
            }
          }),
          ''
        )
        return
      }
      cb(null, '{"ok":true,"result":{}}', '')
    }) as unknown as typeof execFile
    return createBridge({
      platform: 'linux',
      command: 'orca',
      execFile: exec,
      targetEnvironment: 'local',
      includeLocalBots: true
    })
  }

  for (const shareId of [false, true]) {
    const bridge = localActiveWithRemotePaused(shareId)
    const bots = await bridge.botList(true)
    assert.equal(bots.length, 1, `shareId=${shareId}: só o bot local ativo permanece`)
    const local = bots[0]
    assert.equal(local.name, 'Shared Bot')
    assert.equal(local.paused, false)
    assert.equal(local.server, undefined, 'bot local não pode herdar server do remoto pausado')
    assert.equal(bridge.botScopeFor('Shared Bot', local.id), 'local')
    assert.equal(bridge.botScopeFor('Shared Bot'), 'local')
    assert.equal(bridge.botEnvironmentFor('Shared Bot', local.id), null)
  }
})

test('botList local preserva bot remoto ativo sem nome de ambiente como ssh fallback (sem hostId privado)', async () => {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: [
              { id: 'r-unnamed', name: 'Unnamed Bot', agent: 'opencode', server: {} },
              {
                id: 'r-name-only',
                name: 'Name Only Bot',
                agent: 'opencode',
                server: { name: 'gpu-cloud', on: '' }
              }
            ]
          }
        }),
        ''
      )
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: true
  })

  const bots = await bridge.botList(true)
  assert.deepEqual(bots.map((bot) => bot.id), ['r-unnamed', 'r-name-only'])
  assert.equal(bridge.botScopeFor('Unnamed Bot', 'r-unnamed'), 'remote')
  assert.equal(bridge.botEnvironmentFor('Unnamed Bot', 'r-unnamed'), null)
  assert.equal(bridge.botScopeFor('Name Only Bot', 'r-name-only'), 'remote')
  assert.equal(bridge.botEnvironmentFor('Name Only Bot', 'r-name-only'), 'gpu-cloud')
  assert.equal(botServerLabel({ server: { name: 'remote-studio', on: 'studio-env' } }), 'remote-studio')
  assert.equal(botServerLabel({ server: { name: '', on: 'eu-runner' } }), 'eu-runner')
  assert.equal(botServerLabel({ server: {} }), null)
  assert.equal(botServerLabel(null), null)
})

test('noteFailure: chamada local não culpa o ambiente remoto configurado no diagnostics', async () => {
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    cb(Object.assign(new Error('falha sintetica'), { code: 'EIO' }), '', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'remote-host-a',
    includeLocalBots: true
  })

  await assert.rejects(bridge.botItems('local-bot-1', true, 'local'))
  const localDiagnostics = bridge.diagnostics() ?? ''
  assert.match(localDiagnostics, /@ local/)
  assert.doesNotMatch(localDiagnostics, /@ remote-host-a/)
  assert.match(localDiagnostics, /falha sintetica/)

  bridge.invalidate()
  await assert.rejects(bridge.botItems('remote-bot-1', true, 'remote'))
  const remoteDiagnostics = bridge.diagnostics() ?? ''
  assert.match(remoteDiagnostics, /@ remote-host-a/)
  assert.doesNotMatch(remoteDiagnostics, /@ local/)
})

test('TTL: itens 60s, bots 120s, worktree/workers 5s (atualização mais rápida)', () => {
  assert.equal(TTL.items, 60_000)
  assert.equal(TTL.bots, 120_000)
  assert.equal(TTL.runs, 60_000)
  assert.equal(TTL.worktree, 5_000)
  assert.equal(TTL.workers, 5_000)
})

test('refresh padrão de 15s permanece no manifesto', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../../orca-plugin.json', import.meta.url), 'utf8')
  ) as {
    contributes: { settings: { key: string; default: number; minimum: number; maximum: number }[] }
  }
  const setting = manifest.contributes.settings.find(
    (entry) => entry.key === 'refreshIntervalSeconds'
  )
  assert.ok(setting, 'setting refreshIntervalSeconds deveria existir')
  assert.equal(setting?.default, 15)
  assert.equal(setting?.minimum, 5)
  assert.equal(setting?.maximum, 120)
})

// --- Eficiência: chamadas por minuto em ciclos simulados --------------------------------

interface ExecLog {
  args: string[]
  remote: boolean
}

interface SimSeed {
  activeWorkers: number
}

function respostaCli(args: string[], seed: SimSeed): unknown {
  const remote = args.includes('--environment')
  if (args[0] === 'bot' && args[1] === 'list') {
    return {
      bots: remote
        ? Array.from({ length: 10 }, (_, i) => ({
            id: `r${i + 1}`,
            name: `Bot ${i + 1}`,
            agent: 'opencode'
          }))
        : [{ id: 'l1', name: 'Profile Bot', agent: 'opencode' }]
    }
  }
  if (args[0] === 'bot' && args[1] === 'item') return { items: [] }
  if (args[0] === 'bot' && args[1] === 'chats') return { chats: [] }
  if (args.includes('worker-list')) {
    return {
      workers: remote
        ? Array.from({ length: seed.activeWorkers }, (_, i) => ({
            dispatchId: `d${i + 1}`,
            taskId: `t${i + 1}`,
            state: 'working'
          }))
        : []
    }
  }
  if (args.includes('worktree') && args.includes('ps')) {
    return {
      worktrees: remote
        ? Array.from({ length: seed.activeWorkers }, (_, i) => ({
            worktreeId: `wt${i + 1}`,
            bot: `Bot ${i + 1}`,
            status: 'working'
          }))
        : []
    }
  }
  if (args.includes('worker-show')) return { dispatch: {}, projection: {} }
  if (args[0] === 'host' && args[1] === 'list') {
    return {
      hosts: [{ kind: 'environment', name: TARGET, id: 'abc', selector: `--environment ${TARGET}` }]
    }
  }
  return {}
}

interface SimResult {
  minutos: number
  workersAtivos: number
  chamadasTotais: number
  chamadasRemote: number
  concorrenciaMaxima: number
}

async function simularCiclos(minutos: number, seed: SimSeed): Promise<SimResult> {
  const clock = { now: 0 }
  const calls: ExecLog[] = []
  let active = 0
  let maxActive = 0
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    active += 1
    maxActive = Math.max(maxActive, active)
    calls.push({ args, remote: args.includes('--environment') })
    setImmediate(() => {
      active -= 1
      cb(null, JSON.stringify({ ok: true, result: respostaCli(args, seed) }), '')
    })
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true,
    now: () => clock.now
  })

  const bots = [
    ...Array.from({ length: 10 }, (_, i) => ({ name: `Bot ${i + 1}`, scope: 'remote' as const })),
    { name: 'Profile Bot', scope: 'local' as const }
  ]
  const workingBots = bots.slice(0, seed.activeWorkers)
  const dispatchIds = Array.from({ length: seed.activeWorkers }, (_, i) => `d${i + 1}`)
  const tickSegundos = 30
  const ciclos = Math.floor((minutos * 60) / tickSegundos)

  for (let ciclo = 0; ciclo < ciclos; ciclo += 1) {
    clock.now = ciclo * tickSegundos * 1000
    await Promise.all([
      bridge.botList(),
      bridge.workerList(),
      bridge.worktreePs(),
      bridge.remoteHostId()
    ])
    await mapWithConcurrency(workingBots, CLI_CONCURRENCY, (bot) =>
      bridge.botChats(bot.name, false, bot.scope)
    )
    await mapWithConcurrency(bots, CLI_CONCURRENCY, (bot) =>
      bridge.botItems(bot.name, false, bot.scope)
    )
    await Promise.all(dispatchIds.map((id) => bridge.workerShow(id)))
  }

  return {
    minutos,
    workersAtivos: seed.activeWorkers,
    chamadasTotais: calls.length,
    chamadasRemote: calls.filter((call) => call.remote).length,
    concorrenciaMaxima: maxActive
  }
}

test('eficiência: chamadas totais e ao Remote em 1 min e 5 min, ocioso vs 2 workers', async () => {
  const ocioso1 = await simularCiclos(1, { activeWorkers: 0 })
  const ocioso5 = await simularCiclos(5, { activeWorkers: 0 })
  const ativo1 = await simularCiclos(1, { activeWorkers: 2 })
  const ativo5 = await simularCiclos(5, { activeWorkers: 2 })
  console.log(
    'EFICIENCIA ' +
      JSON.stringify({ ocioso1, ocioso5, ativo1, ativo5 }, null, 2)
  )

  assert.equal(ocioso1.chamadasTotais, 22, 'ocioso 1 min: 22 chamadas totais')
  assert.equal(ocioso1.chamadasRemote, 15, 'ocioso 1 min: 15 chamadas ao Remote')
  assert.equal(ocioso5.chamadasTotais, 104, 'ocioso 5 min: 104 chamadas totais')
  assert.equal(ocioso5.chamadasRemote, 73, 'ocioso 5 min: 73 chamadas ao Remote')
  assert.equal(ativo1.chamadasTotais, 30, '2 workers 1 min: 30 chamadas totais')
  assert.equal(ativo1.chamadasRemote, 23, '2 workers 1 min: 23 chamadas ao Remote')
  assert.equal(ativo5.chamadasTotais, 144, '2 workers 5 min: 144 chamadas totais')
  assert.equal(ativo5.chamadasRemote, 113, '2 workers 5 min: 113 chamadas ao Remote')
  // Pico no primeiro ciclo: bot list + worker-list + worktree ps (2 escopos cada = 6)
  // mais host list local (1) disparados juntos, antes de itens/chats/worker-show.
  assert.equal(
    Math.max(
      ocioso1.concorrenciaMaxima,
      ocioso5.concorrenciaMaxima,
      ativo1.concorrenciaMaxima,
      ativo5.concorrenciaMaxima
    ),
    7,
    'concorrência máxima observada na coleta paralela do topo do ciclo'
  )
})

test('worktreePs mantém worktreeScope remote quando dedupeBy retém registro remote repetido no escopo local', async () => {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const remote = args.includes('--environment')
    if (args.includes('worktree') && args.includes('ps')) {
      const worktrees = remote
        ? [
            {
              worktreeId: 'folder:00000000-0000-4000-8000-000000000014',
              bot: 'Dev Bot',
              hostId: 'local',
              displayName: 'Dev Bot',
              status: 'working'
            }
          ]
        : [
            {
              worktreeId: 'folder:00000000-0000-4000-8000-000000000014',
              bot: 'Dev Bot',
              hostId: 'local',
              displayName: 'Dev Bot',
              status: 'working'
            },
            {
              worktreeId: 'wt-local-only',
              bot: 'Profile Bot',
              hostId: 'local',
              status: 'working'
            },
            {
              worktreeId: 'wt-local-com-host-remoto',
              bot: 'Repo Bot',
              hostId: 'runtime:remote-1',
              status: 'working'
            }
          ]
      cb(null, JSON.stringify({ ok: true, result: { worktrees } }), '')
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
  const worktrees = await bridge.worktreePs(true)
  assert.equal(
    worktrees.filter((tree) => tree.worktreeId === 'folder:00000000-0000-4000-8000-000000000014').length,
    1
  )
  assert.equal(
    bridge.worktreeScopeFor('folder:00000000-0000-4000-8000-000000000014'),
    'remote',
    'escopo local repetido não pode sobrescrever o registro remote retido por dedupeBy'
  )
  assert.equal(bridge.worktreeScopeFor('wt-local-only'), 'local')
  assert.equal(
    bridge.worktreeScopeFor('wt-local-com-host-remoto'),
    'remote',
    'hostId remoto (!== local) deve preservar escopo remote mesmo vindo do escopo local'
  )
})

// --- Resolução cross-OS (cliPath, macOS, Linux orca-ide, Windows execPath, listPairedServers) ---

test('resolveOrcaCommand cross-OS: cliPath explícito com ~ vence auto-detecção', () => {
  const posix = resolveOrcaCommand(
    'linux',
    { HOME: '/home/dev', PATH: '/usr/bin' },
    () => false,
    () => null,
    { cliPath: '~/bin/orca-custom', homeDir: '/home/dev' }
  )
  assert.equal(posix.replace(/\\/g, '/'), '/home/dev/bin/orca-custom')

  const winExe = 'C:\\Users\\dev\\.orca\\custom\\orca.exe'
  const win = resolveOrcaCommand(
    'win32',
    { USERPROFILE: 'C:\\Users\\dev', PATH: '' },
    (candidate) => candidate.replace(/\\/g, '/') === winExe.replace(/\\/g, '/'),
    () => 4096,
    { cliPath: '~\\.orca\\custom\\orca.exe', homeDir: 'C:\\Users\\dev' }
  )
  assert.equal(win.replace(/\\/g, '/'), winExe.replace(/\\/g, '/'))
})

test('resolveOrcaCommand cross-OS: detecta CLI do host Orca via execPath em macOS, Linux e Windows', () => {
  const macCli = '/Applications/Orca.app/Contents/Resources/bin/orca'
  assert.equal(
    resolveOrcaCommand(
      'darwin',
      { HOME: '/Users/dev', PATH: '' },
      (candidate) => candidate === macCli,
      () => 2048,
      { execPath: '/Applications/Orca.app/Contents/MacOS/Orca', homeDir: '/Users/dev' }
    ),
    macCli
  )

  const linuxIde = '/opt/orca/resources/bin/orca-ide'
  assert.equal(
    resolveOrcaCommand(
      'linux',
      { HOME: '/home/dev', PATH: '' },
      (candidate) => candidate === linuxIde,
      () => 2048,
      { execPath: '/opt/orca/orca', homeDir: '/home/dev' }
    ),
    linuxIde
  )

  const winCli = 'D:\\Apps\\Orca\\resources\\bin\\orca.exe'
  assert.equal(
    resolveOrcaCommand(
      'win32',
      { USERPROFILE: 'C:\\Users\\dev', PATH: '' },
      (candidate) => candidate.replace(/\\/g, '/') === winCli.replace(/\\/g, '/'),
      () => 4096,
      { execPath: 'D:\\Apps\\Orca\\Orca.exe', homeDir: 'C:\\Users\\dev' }
    ).replace(/\\/g, '/'),
    winCli.replace(/\\/g, '/')
  )
})

test('bridge(linux): auto-detecção faz fallback de orca para orca-ide sempre com shell: false', async () => {
  const calls: Array<{ file: string; shell: unknown }> = []
  const exec = ((file: string, _args: string[], options: { shell?: unknown }, cb: Function) => {
    calls.push({ file, shell: options.shell })
    if (file === 'orca') {
      cb(Object.assign(new Error('spawn orca ENOENT'), { code: 'ENOENT' }), '', '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: { bots: [] } }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    env: { HOME: '/home/dev', PATH: '' },
    exists: () => false,
    execFile: exec,
    targetEnvironment: 'local'
  })
  const bots = await bridge.botList(true)
  assert.deepEqual(bots, [])
  assert.deepEqual(
    calls.map((entry) => entry.file),
    ['orca', 'orca-ide']
  )
  for (const call of calls) {
    assert.equal(call.shell, false)
  }
})

test('bridge.configure atualiza cliPath em runtime e listPairedServers filtra apenas hosts remotos', async () => {
  const seenFiles: string[] = []
  const exec = ((file: string, args: string[], options: { shell?: unknown }, cb: Function) => {
    assert.equal(options.shell, false)
    seenFiles.push(file)
    if (args[0] === 'host' && args[1] === 'list') {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            hosts: [
              { kind: 'local', id: 'local', name: 'Local' },
              { kind: 'environment', id: 'env-1', name: 'Workstation', selector: '--environment workstation' },
              { kind: 'environment', id: 'env-1', name: 'Workstation', selector: '--environment workstation' }
            ]
          }
        }),
        ''
      )
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    env: { HOME: '/home/dev', PATH: '' },
    exists: () => false,
    execFile: exec,
    targetEnvironment: 'local'
  })
  bridge.configure('local', true, '/custom/bin/orca')
  const servers = await bridge.listPairedServers(true)
  assert.deepEqual(seenFiles, ['/custom/bin/orca'])
  assert.deepEqual(servers, [{ id: 'env-1', name: 'Workstation', selector: 'workstation' }])
})

// --- Bloco A: cursor Base64 no cmd.exe, escopo worker-list e poda de mapas de estado -------

test('bridge(win32): --cursor aceita Base64/URL-safe no fallback cmd.exe e rejeita metacaracteres', async () => {
  const cursor = 'YWJj+ZGVm/==_-'
  const calls: Array<{ file: string; args: string[] }> = []
  const exec = ((file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push({ file, args })
    const line = args[args.length - 1] ?? ''
    if (line.includes(`--cursor ${cursor}`)) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            workers: [{ dispatchId: 'd2', taskId: 't2', state: 'working' }],
            nextCursor: null
          }
        }),
        ''
      )
      return
    }
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          workers: [{ dispatchId: 'd1', taskId: 't1', state: 'working' }],
          nextCursor: cursor
        }
      }),
      ''
    )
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
  const workers = await bridge.workerList(true)
  assert.deepEqual(
    workers.map((worker) => worker.dispatchId),
    ['d1', 'd2']
  )
  assert.equal(calls.length, 2)
  assert.equal(calls[0].file, 'C:\\Windows\\System32\\cmd.exe')
  assert.match(calls[1].args[3], /--cursor YWJj\+ZGVm\/==_-/)

  for (const malicious of ['bad&calc', 'x|y', '100%', 'a^b', 'a(b)', 'a!b', 'a\nb', 'a"b']) {
    const spawned: string[][] = []
    const maliciousExec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
      spawned.push(args)
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { workers: [], nextCursor: malicious }
        }),
        ''
      )
    }) as unknown as typeof execFile
    const maliciousBridge = createBridge({
      platform: 'win32',
      command: 'C:\\Tools\\orca.cmd',
      env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
      exists: () => false,
      execFile: maliciousExec,
      targetEnvironment: 'local',
      includeLocalBots: false
    })
    await assert.rejects(maliciousBridge.workerList(true), /inválido/)
    assert.equal(spawned.length, 1, `cursor malicioso "${malicious}" não pode spawnar 2ª página`)
  }
})

test('workerList: consulta local omite --include-remote com escopo remoto ativo e respeita raw.host', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args.includes('worker-list')) {
      const remote = args.includes('--environment')
      const workers = remote
        ? [{ dispatchId: 'd-remote', taskId: 't', state: 'working', host: 'remote-host-x' }]
        : [
            {
              dispatchId: 'd-local',
              taskId: 't',
              state: 'working',
              host: 'local',
              coordinatedFrom: 'backend'
            },
            { dispatchId: 'd-leak', taskId: 't', state: 'working', host: 'remote-host-y' }
          ]
      cb(null, JSON.stringify({ ok: true, result: { workers } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
  const workers = await bridge.workerList(true)
  assert.equal(workers.length, 3)
  const localCall = calls.find((args) => !args.includes('--environment'))
  const remoteCall = calls.find((args) => args.includes('--environment'))
  assert.ok(localCall)
  assert.equal(
    localCall.includes('--include-remote'),
    false,
    'consulta local não duplica workers remotos quando o escopo remote roda à parte'
  )
  assert.ok(remoteCall?.includes('--include-remote'))
  assert.equal(bridge.workerScopeFor('d-local'), 'local')
  assert.equal(bridge.workerScopeFor('d-remote'), 'remote')
  assert.equal(
    bridge.workerScopeFor('d-leak'),
    'remote',
    'raw.host remoto com escopo remote ativo registra workerScope remote'
  )
})

test('pruneStateMap limita entradas mantendo as mais recentes', () => {
  const map = new Map<number, number>()
  for (let index = 0; index < MAX_BRIDGE_STATE_ENTRIES + 10; index += 1) {
    map.set(index, index)
  }
  pruneStateMap(map)
  assert.equal(map.size, MAX_BRIDGE_STATE_ENTRIES)
  assert.equal(map.has(0), false)
  assert.equal(map.has(9), false)
  assert.equal(map.has(10), true)
  assert.equal(map.has(MAX_BRIDGE_STATE_ENTRIES + 9), true)
})

test('workerScope/worktreeScope são podados acima do teto de estado', async () => {
  let round = 0
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (args.includes('worker-list')) {
      const remote = args.includes('--environment')
      const base = round * 300
      const workers = remote
        ? []
        : Array.from({ length: 300 }, (_, index) => ({
            dispatchId: `d-local-${base + index}`,
            taskId: 't',
            state: 'working',
            host: 'local'
          }))
      cb(null, JSON.stringify({ ok: true, result: { workers } }), '')
      return
    }
    if (args.includes('worktree') && args.includes('ps')) {
      const remote = args.includes('--environment')
      const base = round * 300
      const worktrees = remote
        ? []
        : Array.from({ length: 300 }, (_, index) => ({
            worktreeId: `wt-local-${base + index}`,
            bot: 'b',
            hostId: 'local',
            status: 'working'
          }))
      cb(null, JSON.stringify({ ok: true, result: { worktrees } }), '')
      return
    }
    cb(null, '{"ok":true,"result":{}}', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: TARGET,
    includeLocalBots: true
  })
  await bridge.workerList(true)
  await bridge.worktreePs(true)
  round = 1
  await bridge.workerList(true)
  await bridge.worktreePs(true)
  // 600 entradas > 512: as 88 mais antigas saem e voltam ao default remoto.
  assert.equal(bridge.workerScopeFor('d-local-0'), 'remote')
  assert.equal(bridge.workerScopeFor('d-local-599'), 'local')
  assert.equal(bridge.worktreeScopeFor('wt-local-0'), 'remote')
  assert.equal(bridge.worktreeScopeFor('wt-local-599'), 'local')
})

test('lastValid é podado acima do teto e perde o fallback das chaves mais antigas', async () => {
  let fail = false
  const clock = { now: 1_000 }
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (fail) {
      cb(Object.assign(new Error('falha sintética'), { code: 'EIO' }), '', '')
      return
    }
    const botIndex = args.indexOf('--bot')
    const botName = botIndex >= 0 ? args[botIndex + 1] : '?'
    cb(
      null,
      JSON.stringify({ ok: true, result: { items: [{ number: 1, title: `Item ${botName}` }] } }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true,
    now: () => clock.now
  })
  const total = MAX_BRIDGE_STATE_ENTRIES + 8
  for (let index = 0; index < total; index += 1) {
    await bridge.botItems(`Bot ${index}`, true)
  }
  fail = true
  clock.now += TTL.items + 1
  await assert.rejects(bridge.botItems('Bot 0', true))
  const stale = await bridge.botItems(`Bot ${total - 1}`, true)
  assert.equal(stale.length, 1, 'chave recente ainda usa o último valor válido')
})

test('logTimes é podado acima do teto e volta a logar a falha antiga sem esperar o throttle', async () => {
  const logs: string[] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const botIndex = args.indexOf('--bot')
    const botName = botIndex >= 0 ? args[botIndex + 1] : '?'
    cb(Object.assign(new Error(`falha ${botName}`), { code: 'EIO' }), '', '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true,
    now: () => 5_000
  })
  bridge.setLogger((line) => logs.push(line))
  const total = MAX_BRIDGE_STATE_ENTRIES + 8
  for (let index = 0; index < total; index += 1) {
    await bridge.botItems(`Bot ${index}`, true).catch(() => undefined)
  }
  assert.equal(logs.length, total)
  await bridge.botItems('Bot 0', true).catch(() => undefined)
  assert.equal(logs.length, total + 1, 'chave antiga podada deve logar de novo')
  assert.match(logs[logs.length - 1] ?? '', /Bot 0/)
  await bridge.botItems(`Bot ${total - 1}`, true).catch(() => undefined)
  assert.equal(logs.length, total + 1, 'chave recente continua throttada no mesmo instante')
})

// --- Bloco B1: coleta sob demanda do histórico de finalizados (`botItemsAll`) ----------------

test('botItemsAll pagina com --cursor, combina páginas e deduplica por number', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    const cursorIndex = args.indexOf('--cursor')
    const cursor = cursorIndex >= 0 ? args[cursorIndex + 1] : null
    if (!cursor) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            items: [
              { number: 1, title: 'Primeiro', status: 'done' },
              { number: 2, title: 'Segundo', status: 'done' }
            ],
            nextCursor: 'page-2'
          }
        }),
        ''
      )
      return
    }
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          items: [
            { number: 2, title: 'Segundo repetido', status: 'done' },
            { number: 3, title: 'Terceiro', status: 'cancelled' }
          ],
          next_cursor: null
        }
      }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  const result = await bridge.botItemsAll('Dev Bot')
  assert.equal(result.cached, false)
  assert.equal(result.truncated, false)
  assert.deepEqual(
    result.items.map((item) => item.number),
    [1, 2, 3]
  )
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0], ['bot', 'item', 'list', '--all', '--bot', 'Dev Bot', '--json'])
  assert.deepEqual(calls[1], [
    'bot',
    'item',
    'list',
    '--all',
    '--bot',
    'Dev Bot',
    '--cursor',
    'page-2',
    '--json'
  ])
})

test('botItemsAll marca truncated ao atingir MAX_ITEM_HISTORY_PAGES com nextCursor pendente', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    const cursorIndex = args.indexOf('--cursor')
    const page =
      cursorIndex >= 0 ? Number(String(args[cursorIndex + 1]).replace('page-', '')) : 1
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          items: [{ number: page, title: `Página ${page}`, status: 'done' }],
          nextCursor: `page-${page + 1}`
        }
      }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  const result = await bridge.botItemsAll('Dev Bot')
  assert.equal(MAX_ITEM_HISTORY_PAGES, 5)
  assert.equal(result.truncated, true)
  assert.equal(result.cached, false)
  assert.equal(calls.length, MAX_ITEM_HISTORY_PAGES)
  assert.deepEqual(
    result.items.map((item) => item.number),
    [1, 2, 3, 4, 5]
  )
})

test('botItemsAll cacheia 5 min em chave items-all isolada de items: e force fura o cache', async () => {
  const calls: string[][] = []
  const clock = { now: 1_000_000 }
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args.includes('--all')) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            items: [{ number: 7, title: 'Finalizado', status: 'done' }],
            nextCursor: null
          }
        }),
        ''
      )
      return
    }
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          items: [{ number: 99, title: 'Ativo', status: 'in-progress' }],
          nextCursor: null
        }
      }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true,
    now: () => clock.now
  })
  assert.equal(ITEM_HISTORY_TTL_MS, 300_000)

  const first = await bridge.botItemsAll('Dev Bot')
  assert.equal(first.cached, false)
  assert.deepEqual(
    first.items.map((item) => item.number),
    [7]
  )
  assert.equal(calls.length, 1)

  const active = await bridge.botItems('Dev Bot')
  assert.deepEqual(
    active.map((item) => item.number),
    [99],
    'botItems não herda os itens do histórico'
  )
  assert.equal(calls.length, 2)
  await bridge.botItems('Dev Bot', true)
  assert.equal(calls.length, 3)

  clock.now += ITEM_HISTORY_TTL_MS - 1
  const cached = await bridge.botItemsAll('Dev Bot')
  assert.equal(cached.cached, true)
  assert.equal(cached.truncated, false)
  assert.deepEqual(
    cached.items.map((item) => item.number),
    [7]
  )
  assert.equal(calls.length, 3, 'cache de 5 min evita novo CLI')

  bridge.invalidateEventCaches('agent.status.changed', ['bot-items'])
  const afterEvent = await bridge.botItemsAll('Dev Bot')
  assert.equal(afterEvent.cached, true)
  assert.equal(calls.length, 3, 'invalidation de bot-items não derruba items-all')

  clock.now += 2
  const refreshed = await bridge.botItemsAll('Dev Bot')
  assert.equal(refreshed.cached, false)
  assert.equal(calls.length, 4, 'TTL dedicado expirado refaz a coleta')

  const forced = await bridge.botItemsAll('Dev Bot', true)
  assert.equal(forced.cached, false)
  assert.equal(calls.length, 5, 'force fura o cache de items-all')
})

test('botItemsAll ignora cursor inseguro fora de SAFE_CURSOR_ARG sem spawnar outra página', async () => {
  for (const malicious of ['bad&calc', 'x|y', '100%', 'a^b', 'a(b)', 'a!b', 'bad cursor', 'a"b']) {
    const calls: string[][] = []
    const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
      calls.push(args)
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: { items: [{ number: 1, title: 'Item', status: 'done' }], nextCursor: malicious }
        }),
        ''
      )
    }) as unknown as typeof execFile
    const bridge = createBridge({
      platform: 'linux',
      command: 'orca',
      execFile: exec,
      targetEnvironment: '',
      includeLocalBots: true
    })
    const result = await bridge.botItemsAll('Dev Bot')
    assert.equal(result.truncated, false)
    assert.deepEqual(
      result.items.map((item) => item.number),
      [1],
      `cursor malicioso "${malicious}" não pode virar item inválido`
    )
    assert.equal(calls.length, 1, `cursor malicioso "${malicious}" não pode spawnar 2ª página`)
  }
})
