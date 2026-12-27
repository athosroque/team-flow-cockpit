// Testes unitários de normalização de worktrees locais/SSH no worker.
import { execFile } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { buildSnapshot } from './data/graph-builder'
import { emptyLocalUsageSnapshot } from './data/local-usage'
import { getPanelStrings } from './data/i18n'
import { doneHistoryRowHtml } from './panel/board-views'
import { createBridge, OrcaCliBridge, type BotListEntry } from './data/orca-cli-bridge'
import { WorkerAlertTracker } from './data/worker-alerts'
import { snapshotStructuralSignature } from './data/view-helpers'
import activate, {
  collectDoneHistory,
  deactivate,
  degradationWarningLines,
  gather,
  getWorkerLifecycleState,
  MAX_POST_BYTES,
  normalizeLocalWorktree,
  publishSnapshot,
  readSettings,
  resolveEffectiveTargetEnvironment,
  signatureOf,
  workingBotNames,
  type Settings
} from './worker'
import type {
  AlertsSnoozeState,
  BotFsRecord,
  BotNode,
  DoneHistoryResult,
  LocalUsageSnapshot,
  RawWorker,
  RawWorktree,
  SnapshotDegradation,
  TaskFlowItem,
  TelemetrySnapshot
} from './types'

test('normalizeLocalWorktree(win32): caminho POSIX em /home/ ou /root/ classifica como SSH sem hostId local', () => {
  const homeTree = normalizeLocalWorktree(
    {
      worktreeId: 'folder:00000000-0000-4000-8000-000000000014',
      bot: 'Dev Bot',
      path: '/home/user/.orca/bots/dev-bot'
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
  const snapshotFor = (overrides: Partial<BotFsRecord>, model?: string | null) =>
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
      workerShows: {},
      ...(model !== undefined
        ? {
            botChats: {
              'bot-x': [{ id: 'chat-x', title: 'Home', home: true, model }]
            }
          }
        : {})
    })

  const base = snapshotFor({})
  const engineChanged = snapshotFor({ agent: 'claude', rawAgent: 'claude' })
  const modelA = snapshotFor({ agent: 'opencode', rawAgent: 'opencode' }, 'opencode-go/deepseek-v4.1-flash')
  const modelB = snapshotFor({ agent: 'opencode', rawAgent: 'opencode' }, 'opencode/big-pickle')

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

test('gather: card usa model do chat Home e linha de subagente usa model vivo do agent list', async () => {
  const sessionId = '44444444-4444-4444-8444-444444444444'
  const bridge = {
    configure: () => undefined,
    botList: async () => [{ id: 'bot-lead', name: 'Team lead-3D', agent: 'opencode' }],
    botListLocalFailed: () => false,
    botScopeFor: () => 'local',
    botEnvironmentFor: () => null,
    workerList: async () => [
      {
        dispatchId: 'ctx_live',
        taskId: 'task-live',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-live',
        host: 'local'
      }
    ],
    worktreePs: async () => [
      {
        worktreeId: 'wt-live',
        bot: 'Team lead-3D',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: sessionId,
            address: `orca_session_id:${sessionId}`
          }
        ]
      }
    ],
    workerScopeFor: () => 'local',
    worktreeScopeFor: () => 'local',
    remoteHostId: async () => 'local',
    botChats: async () => [
      {
        id: 'home-chat',
        title: 'Home',
        home: true,
        lastActivityAt: Date.now() - 1_000,
        model: 'opencode-go/glm-5.3',
        effort: 'HIGH',
        effortSource: 'default'
      }
    ],
    agentList: async () => [
      {
        orcaSessionId: sessionId,
        agent: 'opencode',
        model: 'opencode-go/deepseek-v4.1-flash',
        effort: 'MAX',
        effortSource: 'default'
      }
    ],
    botItems: async () => [
      {
        number: 1,
        title: 'Tarefa com worker',
        status: 'in-progress',
        links: [{ kind: 'dispatch', ref: 'ctx_live', state: 'working' }]
      }
    ],
    botItemsAll: async () => ({ items: [], cached: false, truncated: false }),
    workerShow: async () => null,
    workerListPaginationWarning: () => null,
    diagnostics: () => undefined,
    degradation: () => ({ degraded: false, sources: [] }),
    listPairedServers: async () => []
  } as unknown as ReturnType<typeof createBridge>
  const snapshot = await gather({} as OrcaWorkerApi, baseSettings(), true, {
    bridge,
    loadBotRecords: async () => [],
    loadRemoteBotRecords: async () => [],
    loadLocalOverlay: async () => ({}),
    readOpencodeGlobalModel: async () => 'opencode-go/modelo-global-errado'
  })
  const bot = snapshot.bots.find((entry) => entry.name === 'Team lead-3D')
  assert.equal(bot?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(bot?.modelStatus, 'standard')
  assert.equal(bot?.effort, 'HIGH')
  assert.equal(bot?.effortSource, 'default')
  const worker = bot?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_live')
  assert.equal(worker?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(worker?.modelStatus, 'standard')
  assert.equal(worker?.effort, 'MAX')
  assert.equal(worker?.effortSource, 'default')
})

test('gather: modelo/provedor selecionado no chat Home vem do banco local sem nova mensagem e aplica teto real', async () => {
  const now = 1_800_000_000_000
  const makeBridge = (): ReturnType<typeof createBridge> =>
    ({
      configure: () => undefined,
      botList: async () => [{ id: 'bot-x', name: 'Team lead-3D', agent: 'opencode' }],
      botListLocalFailed: () => false,
      botScopeFor: () => 'local',
      botEnvironmentFor: () => null,
      workerList: async () => [],
      worktreePs: async () => [],
      workerScopeFor: () => 'local',
      worktreeScopeFor: () => 'local',
      remoteHostId: async () => 'local',
      botChats: async () => [
        {
          id: 'home-chat',
          title: 'Home',
          home: true,
          lastActivityAt: now - 60_000
        }
      ],
      agentList: async () => [],
      botItems: async () => [],
      botItemsAll: async () => ({ items: [], cached: false, truncated: false }),
      workerShow: async () => null,
      workerListPaginationWarning: () => null,
      diagnostics: () => undefined,
      degradation: () => ({ degraded: false, sources: [] }),
      listPairedServers: async () => []
    }) as unknown as ReturnType<typeof createBridge>

  const runGather = async (sessionModels: Record<string, unknown>) => {
    const requestedSources: string[][] = []
    const snapshot = await gather({} as OrcaWorkerApi, baseSettings(), true, {
      bridge: makeBridge(),
      loadBotRecords: async () => [],
      loadRemoteBotRecords: async () => [],
      loadLocalOverlay: async () => ({}),
      readOpencodeGlobalModel: async () => null,
      now: () => now,
      readLocalUsage: async () => ({
        sessionModels: sessionModels as any,
        chatTokens: {},
        chatRounds: {},
        dispatches: {},
        itemsByUid: {},
        itemsByKey: {}
      }),
      resolveModelContextLimits: (sources) => {
        requestedSources.push([...sources])
        const limits: Record<string, number> = {}
        for (const source of sources) {
          if (source === 'opencode/claude-haiku-4-5') limits[source] = 200_000
          if (source === 'opencode/opencode-go/deepseek-v4.1-flash') limits[source] = 1_000_000
        }
        return limits
      }
    })
    return { snapshot, requestedSources }
  }

  const first = await runGather({
    'home-chat': {
      provider: 'opencode',
      model: 'opencode/claude-haiku-4-5',
      effort: 'high',
      effortSource: 'saved',
      lastTurnAtMs: now - 90_000
    }
  })
  const bot = first.snapshot.bots.find((entry) => entry.name === 'Team lead-3D')
  assert.deepEqual(first.requestedSources, [['opencode/claude-haiku-4-5']])
  assert.equal(bot?.modelLabel, 'OpenCode · claude-haiku-4-5')
  assert.equal(bot?.modelStatus, 'standard')
  assert.equal(bot?.liveProvider, 'opencode')
  assert.equal(bot?.effort, 'high')
  assert.equal(bot?.effortSource, 'saved')
  assert.equal(bot?.modelContextLimit, 200_000)
  assert.equal(bot?.chatScopeLabel, 'Home')
  assert.equal(bot?.chatLastActivityAtMs, now - 90_000)

  const second = await runGather({
    'home-chat': {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      lastTurnAtMs: now - 30_000
    }
  })
  const switched = second.snapshot.bots.find((entry) => entry.name === 'Team lead-3D')
  assert.equal(switched?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(switched?.modelContextLimit, 1_000_000)
  assert.notEqual(signatureOf(first.snapshot), signatureOf(second.snapshot))
})

test('gather: telemetria multi-chat lê todos os chats (Home + --chat new), ancora o primário na Home e expõe o chat novo separado', async () => {
  const now = 1_800_000_000_000
  const capturedChatIds: string[][] = []
  const bridge = {
    configure: () => undefined,
    botList: async () => [{ id: 'bot-x', name: 'Orca-Dev', agent: 'antigravity' }],
    botListLocalFailed: () => false,
    botScopeFor: () => 'local',
    botEnvironmentFor: () => null,
    workerList: async () => [],
    worktreePs: async () => [],
    workerScopeFor: () => 'local',
    worktreeScopeFor: () => 'local',
    remoteHostId: async () => 'local',
    botChats: async () => [
      { id: 'chat-home', title: 'Home', home: true, lastActivityAt: now - 43 * 3_600_000 },
      { id: 'chat-new', title: 'Nova sessão', home: false, lastActivityAt: now - 5_000 },
      { id: 'chat-closed', title: 'Fechado', closed: true, lastActivityAt: now - 90 * 3_600_000 }
    ],
    agentList: async () => [],
    botItems: async () => [],
    botItemsAll: async () => ({ items: [], cached: false, truncated: false }),
    workerShow: async () => null,
    workerListPaginationWarning: () => null,
    diagnostics: () => undefined,
    degradation: () => ({ degraded: false, sources: [] }),
    listPairedServers: async () => []
  } as unknown as ReturnType<typeof createBridge>
  const localUsage: LocalUsageSnapshot = {
    sessionModels: {},
    chatTokens: {
      'chat-new': { input: 12_000, output: 900, cacheRead: 40_000, cacheWrite: 0, reasoning: 100 }
    },
    chatRounds: {
      'chat-new': {
        rounds: [
          {
            atMs: now - 12_000,
            input: 12_000,
            cacheRead: 40_000,
            cacheWrite: 0,
            context: 52_000,
            output: 900
          }
        ],
        total: 1,
        medianContext: 52_000,
        peakContext: 52_000,
        peakRound: 1,
        lastContext: 52_000,
        missCount: 0
      }
    },
    chatTelemetryAvailable: { 'chat-home': false, 'chat-new': true, 'chat-closed': false },
    dispatches: {},
    itemsByUid: {},
    itemsByKey: {}
  }
  const snapshot = await gather({} as OrcaWorkerApi, baseSettings(), true, {
    bridge,
    loadBotRecords: async () => [],
    loadRemoteBotRecords: async () => [],
    loadLocalOverlay: async () => ({}),
    readOpencodeGlobalModel: async () => null,
    readLocalUsage: async (options) => {
      capturedChatIds.push([...(options?.chatIds ?? [])])
      return localUsage
    },
    now: () => now
  })
  assert.ok(capturedChatIds[0]?.includes('chat-home'))
  assert.ok(capturedChatIds[0]?.includes('chat-new'))
  assert.ok(capturedChatIds[0]?.includes('chat-closed'))
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-x')
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home')
  assert.equal(bot?.telemetryChat?.isHome, true)
  assert.equal(bot?.telemetryChat?.hasLocalTelemetry, false)
  assert.equal(bot?.hasLocalTelemetry, true)
  assert.equal(bot?.chatTelemetryAvailable, false)
  assert.equal(bot?.chatScopeLabel, 'Home')
  assert.equal(bot?.chatUsageId, undefined)
  assert.equal(bot?.chatTokens, undefined)
  assert.equal(bot?.chatRounds, undefined)
  assert.equal(bot?.recentNonHomeChat?.sessionId, 'chat-new')
  assert.equal(bot?.recentNonHomeChat?.title, 'Nova sessão')
  assert.equal(bot?.recentNonHomeChat?.contextTokens, 52_000)
  assert.equal(bot?.recentNonHomeChat?.roundsCount, 1)
  assert.equal(bot?.recentNonHomeChat?.activityAtMs, now - 5_000)
  assert.equal(bot?.recentNonHomeChat?.isActive, true)
  assert.equal(bot?.lastActivityAtMs, now - 5_000)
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

// --- Bloco A: assinatura estável, waiting, heurística SSH, Needs you e avatares ----------

const NOW = 1_800_000_000_000

function fakeWorkerOrca(options: { notifyOnNeedsYou?: boolean } = {}): {
  orca: OrcaWorkerApi
  posts: TelemetrySnapshot[]
  notifications: Array<{ title?: string; body?: string }>
  logs: string[]
} {
  const posts: TelemetrySnapshot[] = []
  const notifications: Array<{ title?: string; body?: string }> = []
  const logs: string[] = []
  const orca = {
    log: (line: string) => {
      logs.push(line)
    },
    panels: {
      post: (event: string, payload: TelemetrySnapshot) => {
        if (event === 'snapshot') posts.push(payload)
      },
      handle: () => ({ dispose: () => undefined })
    },
    host: {
      call: async (method: string, payload: Record<string, unknown>) => {
        if (method === 'notifications.show') notifications.push(payload)
        return undefined
      }
    },
    settings: { get: async () => ({ notifyOnNeedsYou: options.notifyOnNeedsYou !== false }) },
    commands: { register: () => ({ dispose: () => undefined }) },
    events: { on: () => ({ dispose: () => undefined }) }
  } as unknown as OrcaWorkerApi
  return { orca, posts, notifications, logs }
}

function degradedSnapshot(ageMs: number, extra: Partial<TelemetrySnapshot> = {}): TelemetrySnapshot {
  const degradation: SnapshotDegradation = {
    degraded: true,
    sources: [
      {
        key: 'items:local:Bot Alfa',
        state: 'degraded',
        ageMs,
        maxAgeMs: 120_000,
        ttlMs: 60_000
      },
      {
        key: 'worktree-ps:local',
        state: 'expired',
        ageMs,
        maxAgeMs: 10_000,
        ttlMs: 5_000
      }
    ]
  }
  return {
    generatedAtMs: NOW + ageMs,
    revision: 0,
    bots: [],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: degradationWarningLines(degradation),
    degradation,
    ...extra
  }
}

// --- Bloco 5A: limiares configuráveis e handlers de terminal/reset-cache ---------------

function baseSettings(overrides: Partial<Settings> = {}): Settings {
  return {
    refreshIntervalSeconds: 15,
    notifyOnNeedsYou: false,
    showDoneHours: 24,
    targetEnvironment: 'local',
    includeLocalBots: true,
    remoteLabel: '',
    ownerName: '',
    localOverlayPath: '',
    ...overrides
  }
}

function emptyGatherBridge(): ReturnType<typeof createBridge> {
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(null, JSON.stringify({ ok: true, result: { bots: [] } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: { workers: [], worktrees: [], hosts: [] } }), '')
  }) as unknown as typeof execFile
  return createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'local'
  })
}

function fastFailingCliPath(): string {
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
    return path.join(systemRoot, 'System32', 'where.exe')
  }
  return '/bin/false'
}

test('item 157: gather local descobre bots ativos de servidores pareados do bot list e expõe host/ambiente', async () => {
  const calls: string[][] = []
  let remoteLoaderCalls = 0
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            bots: [
              { id: 'local-1', name: 'Local Bot', agent: 'opencode', paused: false, chats: { count: 1 } },
              {
                id: 'studio-1',
                name: 'Studio Bot',
                agent: 'opencode',
                server: { name: 'remote-studio', on: 'studio-env' }
              },
              {
                id: 'runner-1',
                name: 'Runner Bot',
                agent: 'opencode',
                server: { name: 'eu-runner', on: 'runner-env' }
              },
              { id: 'unnamed-1', name: 'Unnamed Bot', agent: 'opencode', server: {} },
              {
                id: 'paused-1',
                name: 'Local Bot',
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
    if (args[0] === 'bot' && args[1] === 'chats') {
      const botIndex = args.indexOf('--bot')
      const botName = botIndex >= 0 ? args[botIndex + 1] : ''
      const envIndex = args.indexOf('--environment')
      const environment = envIndex >= 0 ? args[envIndex + 1] : null
      if (botName === 'Studio Bot' && environment === 'studio-env') {
        cb(
          null,
          JSON.stringify({
            ok: true,
            result: {
              chats: [
                {
                  id: 'chat-studio',
                  title: 'Home',
                  home: true,
                  lastActivityAt: NOW - 60_000,
                  model: 'opencode-go/deepseek-v4.1-flash'
                }
              ]
            }
          }),
          ''
        )
        return
      }
      if (botName === 'Local Bot' && environment === null) {
        cb(
          null,
          JSON.stringify({
            ok: true,
            result: {
              chats: [
                {
                  id: 'chat-local',
                  title: 'Home',
                  home: true,
                  lastActivityAt: NOW - 120_000,
                  model: 'opencode-go/deepseek-v4.1-flash'
                }
              ]
            }
          }),
          ''
        )
        return
      }
      cb(null, JSON.stringify({ ok: true, result: { chats: [] } }), '')
      return
    }
    if (args[0] === 'bot' && args[1] === 'item') {
      const botIndex = args.indexOf('--bot')
      const botName = botIndex >= 0 ? args[botIndex + 1] : ''
      const envIndex = args.indexOf('--environment')
      const environment = envIndex >= 0 ? args[envIndex + 1] : null
      if (botName === 'Studio Bot' && environment === 'studio-env') {
        cb(
          null,
          JSON.stringify({
            ok: true,
            result: {
              items: [
                {
                  number: 157,
                  title: 'Item remoto descoberto',
                  status: 'in-progress',
                  updatedAt: NOW - 1_000,
                  owner: { botId: 'studio-1', name: 'Studio Bot' }
                }
              ]
            }
          }),
          ''
        )
        return
      }
      cb(null, JSON.stringify({ ok: true, result: { items: [] } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'local',
    includeLocalBots: true
  })
  const localRecord = localDiskBot('local-1', 'Local Bot')
  localRecord.folder = 'local-bot'

  const snapshot = await gather({} as OrcaWorkerApi, baseSettings(), true, {
    bridge,
    loadBotRecords: async () => [localRecord],
    loadRemoteBotRecords: async () => {
      remoteLoaderCalls += 1
      return [] as BotFsRecord[]
    },
    loadLocalOverlay: async () => ({}),
    readOpencodeGlobalModel: async () => null,
    readLocalUsage: async () => emptyLocalUsageSnapshot(),
    resolveModelContextLimits: async () => ({}),
    alertTracker: new WorkerAlertTracker(),
    now: () => NOW
  })

  assert.deepEqual(
    snapshot.bots.map((bot) => bot.id).sort(),
    ['local-1', 'runner-1', 'studio-1', 'unnamed-1']
  )
  const byId = new Map(snapshot.bots.map((bot) => [bot.id, bot]))
  const local = byId.get('local-1')
  assert.equal(local?.name, 'Local Bot')
  assert.equal(local?.folder, 'local-bot', 'bot local ativo preserva o disco intacto')
  assert.equal(local?.paused, undefined)
  assert.equal(local?.hostKind, 'local')
  assert.equal(local?.hostId, 'local')
  assert.equal(local?.hostDetail, undefined)
  assert.equal(local?.hostEnvironment, undefined)

  const studio = byId.get('studio-1')
  assert.equal(studio?.hostKind, 'ssh')
  assert.equal(studio?.hostEnvironment, 'remote-studio')
  assert.equal(studio?.hostDetail, 'remote-studio')
  assert.equal(studio?.hostId, 'runtime:studio-env')
  assert.equal(studio?.activeChatsCount, 0)
  assert.equal(studio?.modelStatus, 'standard')
  assert.ok(studio?.modelLabel.includes('deepseek-v4.1-flash'))
  assert.equal(studio?.recentNonHomeChat, undefined)

  const runner = byId.get('runner-1')
  assert.equal(runner?.hostKind, 'ssh')
  assert.equal(runner?.hostEnvironment, 'eu-runner')
  assert.equal(runner?.hostDetail, 'eu-runner')
  assert.equal(runner?.hostId, 'runtime:runner-env')

  const unnamed = byId.get('unnamed-1')
  assert.equal(unnamed?.hostKind, 'ssh')
  assert.equal(unnamed?.hostEnvironment, undefined)
  assert.equal(unnamed?.hostDetail, undefined)
  assert.equal(unnamed?.hostId, undefined, 'nunca marca hostId local em bot remoto')
  assert.equal(unnamed?.modelStatus, 'unspecified')
  assert.equal(unnamed?.modelLabel.includes('DeepSeek'), false)

  assert.equal(
    snapshot.bots.filter((bot) => bot.name === 'Local Bot').length,
    1,
    'homônimo remoto pausado não duplica nem sobrescreve o bot local'
  )
  assert.equal(remoteLoaderCalls, 0, 'modo local não dispara leitura remota por SSH')
  assert.equal(
    calls.some((args) => args.includes('--environment') && args[0] === 'bot' && args[1] === 'list'),
    false,
    'bot list remoto não é chamado para descobrir os pareados'
  )
  assert.ok(
    calls.some(
      (args) =>
        args[0] === 'bot' &&
        args[1] === 'chats' &&
        args[args.indexOf('--bot') + 1] === 'Studio Bot' &&
        args[args.indexOf('--environment') + 1] === 'studio-env'
    ),
    'chats do bot pareado usam o seletor do próprio servidor'
  )
  const remoteItems = snapshot.items.filter((item) => item.number === 157)
  assert.equal(remoteItems.length, 1)
  assert.equal(remoteItems[0].ownerBotId, 'studio-1')
})
