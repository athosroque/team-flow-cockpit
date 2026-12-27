// Testes da ponte CLI: montagem de `--environment` por subcomando, resolução do executável
// no Windows e JSON tolerante. Não executa o CLI real.

import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import {
  createBridge,
  environmentArgs,
  parseCliJson,
  resolveOrcaCommand,
  TTL
} from './orca-cli-bridge'
import { mergeBotRecords, resolveAvatarSource } from './bot-fs-reader'
import type { BotFsRecord, BotMeta } from '../types'

const TARGET = 'paired-env'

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
