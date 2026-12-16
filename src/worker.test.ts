// Testes unitários de normalização de worktrees locais/SSH no worker.
import { execFile } from 'node:child_process'
import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { buildSnapshot } from './data/graph-builder'
import { createBridge } from './data/orca-cli-bridge'
import { snapshotStructuralSignature } from './data/view-helpers'
import {
  gather,
  normalizeLocalWorktree,
  readSettings,
  resolveEffectiveTargetEnvironment,
  signatureOf,
  type Settings
} from './worker'
import type { BotFsRecord } from './types'

test('normalizeLocalWorktree(win32): caminho POSIX em /home/ ou /root/ classifica como SSH sem hostId local', () => {
  const homeTree = normalizeLocalWorktree(
    {
      worktreeId: 'folder:00000000-0000-4000-8000-000000000014',
      bot: 'Dev Bot',
      path: '/home/user/.orca/bots/dev-bot',
      hostId: 'local'
    },
    'win32',
    'runtime:remote-123',
    'paired-env'
  )
  assert.equal(homeTree.hostLabel, 'SSH')
  assert.equal(homeTree.hostId, 'runtime:remote-123')
  assert.equal(homeTree.hostDetail, 'paired-env')

  const rootTree = normalizeLocalWorktree(
    {
      worktreeId: 'wt-root',
      bot: 'Infra Bot',
      path: '/root/projetos/orca'
    },
    'win32'
  )
  assert.equal(rootTree.hostLabel, 'SSH')
  assert.notEqual(rootTree.hostId, 'local')

  const compositeIdTree = normalizeLocalWorktree(
    {
      worktreeId: 'abc-123::/home/user/src/team-flow',
      bot: 'Frontend Bot',
      hostId: 'local'
    },
    'win32'
  )
  assert.equal(compositeIdTree.hostLabel, 'SSH')
  assert.equal(compositeIdTree.hostId, undefined)
})

test('normalizeLocalWorktree: preserva Local em caminho Windows no win32 e em /home/ no linux', () => {
  const winLocal = normalizeLocalWorktree(
    {
      worktreeId: 'folder:win-1',
      bot: 'Profile Bot',
      path: 'C:\\Users\\user\\.orca\\bots\\profileBot',
      hostId: 'local'
    },
    'win32'
  )
  assert.equal(winLocal.hostLabel, 'Local')
  assert.equal(winLocal.hostId, 'local')

  const linuxLocal = normalizeLocalWorktree(
    {
      worktreeId: 'folder:lin-1',
      bot: 'Dev Bot',
      path: '/home/user/.orca/bots/dev-bot',
      hostId: 'local'
    },
    'linux'
  )
  assert.equal(linuxLocal.hostLabel, 'Local')
  assert.equal(linuxLocal.hostId, 'local')
})

test('targetEnvironment do overlay ativa remoto só quando o setting está vazio e local explícito vence', () => {
  assert.equal(resolveEffectiveTargetEnvironment('', 'my-remote-host'), 'my-remote-host')
  assert.equal(resolveEffectiveTargetEnvironment('   ', '  my-remote-host  '), 'my-remote-host')
  assert.equal(resolveEffectiveTargetEnvironment('local', 'my-remote-host'), 'local')
  assert.equal(resolveEffectiveTargetEnvironment(' local ', 'my-remote-host'), 'local')
  assert.equal(resolveEffectiveTargetEnvironment('paired-env', 'my-remote-host'), 'paired-env')
  assert.equal(resolveEffectiveTargetEnvironment('', undefined), '')
  assert.equal(resolveEffectiveTargetEnvironment('', '   '), '')
})

test('normalizeLocalWorktree: hostId remoto preserva SSH e hostDetail coerente', () => {
  const remoteHost = normalizeLocalWorktree(
    {
      worktreeId: 'wt-rem',
      bot: 'Repo Bot',
      hostId: 'runtime:remote-1'
    },
    'linux'
  )
  assert.equal(remoteHost.hostLabel, 'SSH')
  assert.equal(remoteHost.hostId, 'runtime:remote-1')
  assert.equal(remoteHost.hostDetail, 'runtime:remote-1')
})

function localDiskBot(id: string, name: string): BotFsRecord {
  return {
    folder: id,
    id,
    name,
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
}

test('signatureOf e snapshotStructuralSignature detectam troca de motor ou modelo real do bot', () => {
  const NOW = 1_800_000_000_000
  const snapshotFor = (overrides: Partial<BotFsRecord>) =>
    buildSnapshot({
      now: NOW,
      showDoneHours: 24,
      bots: [
        {
          ...localDiskBot('bot-x', 'Bot X'),
          agent: 'antigravity',
          rawAgent: 'antigravity',
          ...overrides
        }
      ],
      botMeta: [],
      itemsByBotName: {},
      workers: [],
      worktrees: [],
      workerShows: {}
    })

  const base = snapshotFor({})
  const engineChanged = snapshotFor({ agent: 'claude', rawAgent: 'claude' })
  const modelA = snapshotFor({
    agent: 'opencode',
    rawAgent: 'opencode',
    launchModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const modelB = snapshotFor({
    agent: 'opencode',
    rawAgent: 'opencode',
    launchModel: 'opencode/big-pickle'
  })

  assert.equal(base.bots[0].modelStatus, 'unspecified')
  assert.notEqual(signatureOf(base), signatureOf(engineChanged))
  assert.notEqual(snapshotStructuralSignature(base), snapshotStructuralSignature(engineChanged))
  assert.notEqual(signatureOf(engineChanged), signatureOf(modelA))
  assert.notEqual(snapshotStructuralSignature(engineChanged), snapshotStructuralSignature(modelA))
  assert.notEqual(signatureOf(modelA), signatureOf(modelB))
  assert.notEqual(snapshotStructuralSignature(modelA), snapshotStructuralSignature(modelB))
})

test('gather: fallback local preserva bots do disco e consulta itens/chats sem --environment', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    const remote = args.includes('--environment')
    if (args[0] === 'bot' && args[1] === 'list') {
      if (!remote) {
        cb(Object.assign(new Error('local bot list timeout'), { code: 'ETIMEDOUT' }), '', '')
        return
      }
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: [
              { id: 'remote-bot-1', name: 'Remote Bot One', agent: 'opencode' },
              { id: 'remote-paused-1', name: 'Local Bot One', agent: 'opencode', paused: true }
            ]
          }
        }),
        ''
      )
      return
    }
    if (args[0] === 'bot' && args[1] === 'item') {
      cb(null, JSON.stringify({ ok: true, result: { items: [] } }), '')
      return
    }
    if (args[0] === 'bot' && args[1] === 'chats') {
      cb(null, JSON.stringify({ ok: true, result: { chats: [] } }), '')
      return
    }
    if (args.includes('worker-list')) {
      cb(null, JSON.stringify({ ok: true, result: { workers: [] } }), '')
      return
    }
    if (args.includes('worktree') && args.includes('ps')) {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            worktrees: remote
              ? []
              : [
                  {
                    worktreeId: 'wt-local-1',
                    bot: 'Local Bot One',
                    hostId: 'local',
                    status: 'working'
                  }
                ]
          }
        }),
        ''
      )
      return
    }
    if (args[0] === 'host' && args[1] === 'list') {
      cb(null, JSON.stringify({ ok: true, result: { hosts: [] } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'remote-host-a',
    includeLocalBots: true
  })
  const settings: Settings = {
    refreshIntervalSeconds: 15,
    notifyOnNeedsYou: true,
    showDoneHours: 24,
    targetEnvironment: 'remote-host-a',
    includeLocalBots: true,
    remoteLabel: '',
    ownerName: '',
    localConfigPath: ''
  }

  const snapshot = await gather({} as OrcaWorkerApi, settings, true, {
    bridge,
    loadBotRecords: async () => [
      localDiskBot('local-bot-1', 'Local Bot One'),
      localDiskBot('local-bot-2', 'Local Bot Two')
    ],
    loadRemoteBotRecords: async () => [],
    loadLocalOverlay: async () => ({}),
    readOpencodeGlobalModel: async () => null
  })

  assert.equal(bridge.botListLocalFailed(), true)
  assert.deepEqual(
    snapshot.bots.map((bot) => bot.name).sort(),
    ['Local Bot One', 'Local Bot Two', 'Remote Bot One']
  )
  assert.match(snapshot.diagnostics ?? '', /@ local/)
  assert.doesNotMatch(snapshot.diagnostics ?? '', /@ remote-host-a/)

  const botCalls = calls.filter(
    (args) => args[0] === 'bot' && (args[1] === 'item' || args[1] === 'chats')
  )
  const callsForBot = (name: string) =>
    botCalls.filter((args) => {
      const index = args.indexOf('--bot')
      return index >= 0 && args[index + 1] === name
    })

  const localOneCalls = callsForBot('Local Bot One')
  assert.ok(localOneCalls.some((args) => args[1] === 'item'))
  assert.ok(localOneCalls.some((args) => args[1] === 'chats'))
  for (const args of localOneCalls) {
    assert.equal(
      args.includes('--environment'),
      false,
      'bot local recuperado do disco roda sem --environment'
    )
  }

  const localTwoCalls = callsForBot('Local Bot Two')
  assert.ok(localTwoCalls.some((args) => args[1] === 'item'))
  for (const args of localTwoCalls) {
    assert.equal(args.includes('--environment'), false)
  }

  const remoteOneCalls = callsForBot('Remote Bot One')
  assert.ok(remoteOneCalls.some((args) => args[1] === 'item'))
  for (const args of remoteOneCalls) {
    assert.ok(args.includes('--environment'))
    assert.equal(args[args.indexOf('--environment') + 1], 'remote-host-a')
  }
})

test('readSettings lê cliPath, language, localOverlayPath e targetEnvironment padrão local', async () => {
  const empty = await readSettings({
    settings: { get: async () => ({}) }
  } as unknown as OrcaWorkerApi)
  assert.equal(empty.targetEnvironment, 'local')
  assert.equal(empty.cliPath, '')
  assert.equal(empty.language, 'auto')
  assert.equal(empty.localOverlayPath, '')

  const configured = await readSettings({
    settings: {
      get: async () => ({
        cliPath: '  ~/bin/orca  ',
        language: 'en',
        localOverlayPath: '  ~/.orca/team-flow-cockpit.local.json  ',
        targetEnvironment: 'paired-workstation'
      })
    }
  } as unknown as OrcaWorkerApi)
  assert.equal(configured.cliPath, '~/bin/orca')
  assert.equal(configured.language, 'en')
  assert.equal(configured.localOverlayPath, '~/.orca/team-flow-cockpit.local.json')
  assert.equal(configured.targetEnvironment, 'paired-workstation')
})

test('gather com 0 bots retorna pairedServers descobertos localmente para opt-in', async () => {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (args[0] === 'host' && args[1] === 'list') {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            hosts: [
              { kind: 'local', id: 'local', name: 'Local' },
              { kind: 'environment', id: 'env-lab', name: 'Workstation', selector: '--environment workstation' }
            ]
          }
        }),
        ''
      )
      return
    }
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(null, JSON.stringify({ ok: true, result: { bots: [] } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: { workers: [], worktrees: [] } }), '')
  }) as unknown as typeof execFile

  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'local'
  })
  const snapshot = await gather(
    {} as OrcaWorkerApi,
    {
      refreshIntervalSeconds: 15,
      notifyOnNeedsYou: false,
      showDoneHours: 24,
      targetEnvironment: 'local',
      includeLocalBots: true,
      remoteLabel: '',
      ownerName: '',
      localOverlayPath: '',
      language: 'en'
    },
    true,
    {
      bridge,
      loadBotRecords: async () => [],
      loadRemoteBotRecords: async () => [],
      loadLocalOverlay: async () => ({}),
      readOpencodeGlobalModel: async () => null
    }
  )
  assert.equal(snapshot.bots.length, 0)
  assert.equal(snapshot.language, 'en')
  assert.deepEqual(snapshot.pairedServers, [
    { id: 'env-lab', name: 'Workstation', selector: 'workstation' }
  ])
})
