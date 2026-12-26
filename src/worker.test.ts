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
      botList: async () => [{ id: 'bot-x', name: 'Team lead-3D', agent: 'antigravity' }],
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

test('A1: signatureOf ignora ageMs e (Ns) de degradação sem mutar o texto dos warnings', () => {
  const earlier = degradedSnapshot(65_000)
  const later = degradedSnapshot(95_000)
  assert.equal(signatureOf(earlier), signatureOf(later))
  assert.ok(earlier.warnings.some((line) => line.includes('65s')))
  assert.ok(earlier.warnings.some((line) => line.includes('65s > 10s')))
  assert.ok(later.warnings.some((line) => line.includes('95s')))

  const changedSource = degradedSnapshot(65_000, {
    degradation: {
      degraded: true,
      sources: [
        {
          key: 'items:local:Outro Bot',
          state: 'degraded',
          ageMs: 65_000,
          maxAgeMs: 120_000,
          ttlMs: 60_000
        }
      ]
    }
  })
  assert.notEqual(signatureOf(earlier), signatureOf(changedSource))

  const changedState = degradedSnapshot(65_000, {
    degradation: {
      degraded: true,
      sources: [
        {
          key: 'items:local:Bot Alfa',
          state: 'expired',
          ageMs: 65_000,
          maxAgeMs: 120_000,
          ttlMs: 60_000
        }
      ]
    }
  })
  assert.notEqual(signatureOf(earlier), signatureOf(changedState))
})

test('A1: publishSnapshot não reenvia só pela idade e preserva o texto informativo enviado', async () => {
  deactivate()
  const { orca, posts } = fakeWorkerOrca({ notifyOnNeedsYou: false })
  await publishSnapshot(orca, degradedSnapshot(65_000))
  assert.equal(posts.length, 1)
  assert.ok(posts[0].warnings.some((line) => line.includes('65s')))

  await publishSnapshot(orca, degradedSnapshot(95_000))
  assert.equal(posts.length, 1, 'mudança só de idade não pode causar wipe de DOM')

  await publishSnapshot(orca, degradedSnapshot(95_000, { diagnostics: 'mudança real' }))
  assert.equal(posts.length, 2)
  assert.ok(posts[1].warnings.some((line) => line.includes('95s')))
  assert.ok(posts[1].warnings.some((line) => line.includes('95s > 10s')))
  deactivate()
})

test('A2: workingBotNames inclui sessão com agente em waiting', () => {
  const waiting = workingBotNames([
    {
      worktreeId: 'wt-wait',
      bot: 'Wait Bot',
      status: 'working',
      agents: [{ state: 'waiting', agentType: 'opencode' }]
    }
  ])
  assert.equal(waiting.has('wait bot'), true)

  const done = workingBotNames([
    {
      worktreeId: 'wt-done',
      bot: 'Done Bot',
      status: 'inactive',
      agents: [{ state: 'done', agentType: 'opencode' }]
    }
  ])
  assert.equal(done.size, 0)
})

test('A3: normalizeLocalWorktree(win32) não marca WSL local nem hostId local sem indicador remoto como SSH', () => {
  const wslTree = normalizeLocalWorktree(
    {
      worktreeId: 'wt-wsl',
      bot: 'WSL Bot',
      path: '\\\\wsl$\\Ubuntu\\home\\user\\projeto',
      hostId: 'local'
    },
    'win32',
    'runtime:remote-123',
    'paired-env'
  )
  assert.equal(wslTree.hostLabel, 'Local')
  assert.equal(wslTree.hostId, 'local')
  assert.equal(wslTree.hostDetail, undefined)

  const mntTree = normalizeLocalWorktree(
    {
      worktreeId: 'wt-mnt',
      bot: 'Mnt Bot',
      path: '/mnt/c/Users/user/projeto'
    },
    'win32',
    'runtime:remote-123',
    'paired-env'
  )
  assert.equal(mntTree.hostLabel, 'Local')
  assert.equal(mntTree.hostId, 'local')
  assert.equal(mntTree.hostDetail, undefined)

  const explicitLocalPosix = normalizeLocalWorktree(
    {
      worktreeId: 'wt-local-posix',
      bot: 'Local Posix',
      path: '/home/user/projeto',
      hostId: 'local'
    },
    'win32',
    'local',
    'paired-env'
  )
  assert.equal(explicitLocalPosix.hostLabel, 'Local')
  assert.equal(explicitLocalPosix.hostId, 'local')
  assert.equal(explicitLocalPosix.hostDetail, undefined, 'não herda remoteHostDetail sem indicador real')

  const remotePosix = normalizeLocalWorktree(
    {
      worktreeId: 'wt-remote-posix',
      bot: 'Remote Posix',
      path: '/home/user/projeto'
    },
    'win32',
    'runtime:remote-123',
    'paired-env'
  )
  assert.equal(remotePosix.hostLabel, 'SSH')
  assert.equal(remotePosix.hostId, 'runtime:remote-123')
  assert.equal(remotePosix.hostDetail, 'paired-env')

  const indicatorTree = normalizeLocalWorktree(
    {
      worktreeId: 'wt-indicador',
      bot: 'Indicador',
      path: '/home/user/projeto',
      hostId: 'local',
      hostDetail: 'runtime:abc'
    },
    'win32'
  )
  assert.equal(indicatorTree.hostLabel, 'SSH')
  assert.equal(indicatorTree.hostDetail, 'runtime:abc')
})

function localBotNode(): BotNode {
  return {
    id: 'bot-local',
    folder: 'bot-local',
    name: 'Bot Local',
    roleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#475569',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostId: 'local',
    hostKind: 'local'
  }
}

function needsYouItem(number: number, title: string): TaskFlowItem {
  return {
    number,
    title,
    ownerBotId: 'bot-local',
    ownerBotName: 'Bot Local',
    currentStage: 'autor',
    nextStepLabel: 'Aguardando',
    status: 'needs-you',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: NOW
  }
}

function needsYouSnapshot(
  items: TaskFlowItem[],
  degradation?: SnapshotDegradation,
  bots: BotNode[] = [localBotNode()]
): TelemetrySnapshot {
  return {
    generatedAtMs: NOW,
    revision: 0,
    bots,
    sessionBots: {},
    items,
    edges: [],
    summary: {
      needsYou: items.length,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: [],
    ...(degradation ? { degradation } : {})
  }
}

test('A4: fonte items:* expirada retém previousNeedsYou e evita notificação duplicada ao recuperar', async () => {
  deactivate()
  const { orca, notifications } = fakeWorkerOrca({ notifyOnNeedsYou: true })
  await publishSnapshot(orca, needsYouSnapshot([needsYouItem(70, 'Decisão antiga')]))
  assert.equal(notifications.length, 0, 'primeiro snapshot semeia a linha de base')

  const expired: SnapshotDegradation = {
    degraded: true,
    sources: [
      {
        key: 'items:local:Bot Local',
        state: 'expired',
        ageMs: 130_000,
        maxAgeMs: 120_000,
        ttlMs: 60_000
      }
    ]
  }
  await publishSnapshot(orca, needsYouSnapshot([], expired))
  assert.ok(
    (getWorkerLifecycleState().previousNeedsYou ?? []).some((key) => key.endsWith(':70')),
    'chave antiga do bot afetado deve ser retida durante a expiração'
  )

  await publishSnapshot(orca, needsYouSnapshot([needsYouItem(70, 'Decisão antiga')]))
  assert.equal(notifications.length, 0, 'item antigo não pode notificar de novo ao recuperar')

  await publishSnapshot(
    orca,
    needsYouSnapshot([needsYouItem(70, 'Decisão antiga'), needsYouItem(71, 'Decisão nova')])
  )
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].title, 'Pendência humana: #71')
  deactivate()
})

test('A4: degradação de items de outro bot não retém chaves de bot não afetado', async () => {
  deactivate()
  const { orca, notifications } = fakeWorkerOrca({ notifyOnNeedsYou: true })
  const outroBot: BotNode = {
    ...localBotNode(),
    id: 'bot-outro',
    folder: 'bot-outro',
    name: 'Outro Bot'
  }
  const bots = [localBotNode(), outroBot]
  await publishSnapshot(orca, needsYouSnapshot([needsYouItem(70, 'Decisão antiga')], undefined, bots))
  const otherDegraded: SnapshotDegradation = {
    degraded: true,
    sources: [
      {
        key: 'items:local:Outro Bot',
        state: 'degraded',
        ageMs: 65_000,
        maxAgeMs: 120_000,
        ttlMs: 60_000
      }
    ]
  }
  await publishSnapshot(orca, needsYouSnapshot([], otherDegraded, bots))
  // Bot Local não estava degradado: a chave antiga sai e o reaparecimento é tratado como novo.
  await publishSnapshot(orca, needsYouSnapshot([needsYouItem(70, 'Decisão antiga')], undefined, bots))
  assert.equal(notifications.length, 1)
  deactivate()
})

test('A3: hostId local explícito com ambiente remoto global configurado permanece Local sem herdar host remoto', () => {
  const wslLocal = normalizeLocalWorktree(
    {
      worktreeId: 'wt-wsl-local',
      path: '/home/user/proj',
      hostId: 'local'
    },
    'win32',
    'runtime:remote-1',
    'ssh:remote-1'
  )
  assert.equal(wslLocal.hostLabel, 'Local')
  assert.equal(wslLocal.hostId, 'local')
  assert.equal(wslLocal.hostDetail, undefined)
})

test('A7: gather conecta onError de avatares SSH ao orca.log com throttle por alvo/etapa', async () => {
  deactivate()
  const { orca, logs } = fakeWorkerOrca()
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(null, JSON.stringify({ ok: true, result: { bots: [] } }), '')
      return
    }
    if (args.includes('worker-list')) {
      cb(null, JSON.stringify({ ok: true, result: { workers: [] } }), '')
      return
    }
    if (args.includes('worktree') && args.includes('ps')) {
      cb(null, JSON.stringify({ ok: true, result: { worktrees: [] } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'remote-host-a',
    includeLocalBots: false
  })
  const settings: Settings = {
    refreshIntervalSeconds: 15,
    notifyOnNeedsYou: false,
    showDoneHours: 24,
    targetEnvironment: 'remote-host-a',
    includeLocalBots: false,
    remoteLabel: '',
    ownerName: '',
    localConfigPath: ''
  }
  let loaderCalls = 0
  const deps = {
    bridge,
    loadBotRecords: async () => [] as BotFsRecord[],
    loadRemoteBotRecords: async (
      _target: string,
      options: { force: boolean; onError?: (info: { target: string; stage: 'metadata' | 'avatars'; message: string }) => void }
    ) => {
      loaderCalls += 1
      assert.equal(typeof options.onError, 'function')
      options.onError?.({
        target: 'remote-host-a',
        stage: 'metadata',
        message: 'ssh timeout 1'
      })
      options.onError?.({
        target: 'remote-host-a',
        stage: 'metadata',
        message: 'ssh timeout 2'
      })
      options.onError?.({
        target: 'remote-host-a',
        stage: 'avatars',
        message: 'ssh png fail'
      })
      return [] as BotFsRecord[]
    },
    loadLocalOverlay: async () => ({}),
    readOpencodeGlobalModel: async () => null
  }

  await gather(orca, settings, true, deps)
  assert.equal(loaderCalls, 1)
  assert.equal(logs.length, 2, 'uma linha por alvo/etapa; repetição imediata é suprimida')
  assert.match(logs[0], /Avatares remotos \(remote-host-a · metadados\): ssh timeout 1/)
  assert.match(logs[1], /Avatares remotos \(remote-host-a · avatares\): ssh png fail/)

  await gather(orca, settings, true, deps)
  assert.equal(loaderCalls, 2)
  assert.equal(logs.length, 2, 'throttle impede spam entre ciclos no mesmo minuto')
  deactivate()
})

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

test('readSettings lê limiares quando presentes e deixa undefined quando ausentes ou inválidos', async () => {
  const absent = await readSettings({
    settings: { get: async () => ({}) }
  } as unknown as OrcaWorkerApi)
  assert.equal(absent.memoryWarnPct, undefined)
  assert.equal(absent.memoryDangerPct, undefined)
  assert.equal(absent.staleOutputSeconds, undefined)

  for (const invalid of [
    { memoryWarnPct: '75', memoryDangerPct: Number.POSITIVE_INFINITY, staleOutputSeconds: Number.NaN },
    { memoryWarnPct: null, memoryDangerPct: true, staleOutputSeconds: [] }
  ]) {
    const parsed = await readSettings({
      settings: { get: async () => invalid }
    } as unknown as OrcaWorkerApi)
    assert.equal(parsed.memoryWarnPct, undefined)
    assert.equal(parsed.memoryDangerPct, undefined)
    assert.equal(parsed.staleOutputSeconds, undefined)
  }

  const configured = await readSettings({
    settings: {
      get: async () => ({
        memoryWarnPct: 72,
        memoryDangerPct: 90,
        staleOutputSeconds: 240
      })
    }
  } as unknown as OrcaWorkerApi)
  assert.equal(configured.memoryWarnPct, 72)
  assert.equal(configured.memoryDangerPct, 90)
  assert.equal(configured.staleOutputSeconds, 240)
})

test('gather inclui thresholds resolvidos via resolveThresholds(settings, overlay)', async () => {
  const bridge = emptyGatherBridge()
  const deps = {
    bridge,
    loadBotRecords: async () => [] as BotFsRecord[],
    loadRemoteBotRecords: async () => [] as BotFsRecord[],
    readOpencodeGlobalModel: async () => null
  }

  const defaults = await gather({} as OrcaWorkerApi, baseSettings(), true, {
    ...deps,
    loadLocalOverlay: async () => ({})
  })
  assert.deepEqual(defaults.thresholds, {
    memoryWarnPct: 75,
    memoryDangerPct: 88,
    staleOutputSeconds: 180
  })

  const fromSettings = await gather(
    {} as OrcaWorkerApi,
    baseSettings({ memoryWarnPct: 62, memoryDangerPct: 84, staleOutputSeconds: 300 }),
    true,
    {
      ...deps,
      loadLocalOverlay: async () => ({
        memoryWarnPct: 55,
        memoryDangerPct: 70,
        staleOutputSeconds: 60
      })
    }
  )
  assert.deepEqual(fromSettings.thresholds, {
    memoryWarnPct: 62,
    memoryDangerPct: 84,
    staleOutputSeconds: 300
  })

  const fromOverlay = await gather({} as OrcaWorkerApi, baseSettings(), true, {
    ...deps,
    loadLocalOverlay: async () => ({
      memoryWarnPct: 70,
      memoryDangerPct: 90,
      staleOutputSeconds: 240
    })
  })
  assert.deepEqual(fromOverlay.thresholds, {
    memoryWarnPct: 70,
    memoryDangerPct: 90,
    staleOutputSeconds: 240
  })
})

interface ActivateTestOrca {
  orca: OrcaWorkerApi
  handlers: Map<string, (input?: unknown) => unknown>
  hostCalls: Array<{ method: string; params: unknown }>
  posts: TelemetrySnapshot[]
  settings: Record<string, unknown>
}

function fakeActivateOrca(initialSettings: Record<string, unknown>): ActivateTestOrca {
  const settings: Record<string, unknown> = { ...initialSettings }
  const handlers = new Map<string, (input?: unknown) => unknown>()
  const hostCalls: Array<{ method: string; params: unknown }> = []
  const posts: TelemetrySnapshot[] = []
  const methods = new Set([
    'workspace.list',
    'terminal.list',
    'terminal.read',
    'terminal.focus'
  ])
  const orca = {
    api: { major: 1, minor: 11 },
    log: () => undefined,
    panels: {
      post: (event: string, payload: TelemetrySnapshot) => {
        if (event === 'snapshot') posts.push(payload)
      },
      handle: (name: string, handler: (input?: unknown) => unknown) => {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      }
    },
    host: {
      has: (method: string) => methods.has(method),
      call: async (method: string, params: unknown) => {
        hostCalls.push({ method, params })
        if (method === 'workspace.list') {
          return { workspaces: [{ id: 'ws-1', name: 'Projeto', hostId: 'local' }] }
        }
        if (method === 'terminal.list') {
          return { terminals: [{ id: 'term-1', title: 'opencode', isActive: true }] }
        }
        if (method === 'terminal.read') {
          return { lines: ['\x1b[32mok\x1b[0m', '\x1b[31merro\x1b[0m'], truncated: false }
        }
        if (method === 'terminal.focus') return { focused: true }
        return undefined
      }
    },
    settings: { get: async () => ({ ...settings }) },
    commands: { register: () => ({ dispose: () => undefined }) },
    events: { on: () => ({ dispose: () => undefined }) }
  } as unknown as OrcaWorkerApi
  return { orca, handlers, hostCalls, posts, settings }
}

test('activate registra action:terminal-peek, action:terminal-focus e bridge:reset-cache', async () => {
  deactivate()
  const fake = fakeActivateOrca({
    notifyOnNeedsYou: false,
    localOverlayPath: path.join(os.tmpdir(), 'team-flow-b5a-missing-overlay.json'),
    cliPath: fastFailingCliPath(),
    memoryWarnPct: 68
  })
  activate(fake.orca)
  try {
    assert.equal(fake.handlers.has('action:terminal-peek'), true)
    assert.equal(fake.handlers.has('action:terminal-focus'), true)
    assert.equal(fake.handlers.has('bridge:reset-cache'), true)

    const peek = (await fake.handlers.get('action:terminal-peek')?.({ workspaceId: 'ws-1' })) as {
      ok: boolean
      terminalId?: string
      lines: string[]
      truncated?: boolean
    }
    assert.equal(peek.ok, true)
    assert.equal(peek.terminalId, 'term-1')
    assert.deepEqual(peek.lines, ['ok', 'erro'])
    assert.equal(peek.truncated, false)
    assert.ok(fake.hostCalls.some((call) => call.method === 'terminal.read'))

    const focus = await fake.handlers.get('action:terminal-focus')?.({ terminalId: 'term-1' })
    assert.deepEqual(focus, { ok: true, focused: true })
    assert.ok(fake.hostCalls.some((call) => call.method === 'terminal.focus'))

    const first = (await fake.handlers.get('snapshot:initial')?.()) as TelemetrySnapshot
    assert.equal(first.thresholds?.memoryWarnPct, 68)

    fake.settings.memoryWarnPct = 82
    const reset = (await fake.handlers.get('bridge:reset-cache')?.()) as TelemetrySnapshot
    assert.equal(reset.thresholds?.memoryWarnPct, 82)
    assert.equal(Array.isArray(reset.bots), true)
    assert.ok(reset.revision > first.revision)
  } finally {
    deactivate()
  }
})

// --- Bloco B4A: alertas opt-in de workers, snooze e histórico sob demanda -------------

function fakeAlertsGatherBridge(state: {
  workers: () => RawWorker[]
  worktrees: () => RawWorktree[]
  bots?: () => BotListEntry[]
}): {
  bridge: ReturnType<typeof createBridge>
  botItemsAllCalls: () => number
} {
  let botItemsAllCalls = 0
  const bridge = {
    configure: () => undefined,
    botList: async () =>
      state.bots ? state.bots() : [{ id: 'bot-1', name: 'Bot Um', agent: 'opencode' }],
    botListLocalFailed: () => false,
    botScopeFor: () => 'local',
    botEnvironmentFor: () => null,
    workerList: async () => state.workers(),
    worktreePs: async () => state.worktrees(),
    workerScopeFor: () => 'local',
    worktreeScopeFor: () => 'local',
    remoteHostId: async () => null,
    botChats: async () => [],
    botItems: async () => [],
    botItemsAll: async () => {
      botItemsAllCalls += 1
      return { items: [], cached: false, truncated: false }
    },
    workerShow: async () => null,
    workerListPaginationWarning: () => null,
    diagnostics: () => undefined,
    degradation: () => ({ degraded: false, sources: [] }),
    listPairedServers: async () => []
  } as unknown as ReturnType<typeof createBridge>
  return { bridge, botItemsAllCalls: () => botItemsAllCalls }
}

function rawGatherWorker(dispatchId: string, workerState: string): RawWorker {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    state: workerState,
    workspace: 'wt-1',
    host: 'local',
    startedAt: NOW - 1_000_000
  }
}

function rawGatherWorktree(
  status: string,
  extra: Partial<RawWorktree> = {}
): RawWorktree {
  return {
    worktreeId: 'wt-1',
    bot: 'Bot Um',
    hostId: 'local',
    status,
    displayName: 'feat-perm',
    branch: 'feat-perm',
    lastActivityAt: NOW - 10_000,
    ...extra
  }
}

function alertsGatherDeps(
  bridge: ReturnType<typeof createBridge>,
  tracker: WorkerAlertTracker,
  now: () => number
) {
  return {
    bridge,
    loadBotRecords: async () => [localDiskBot('bot-1', 'Bot Um')],
    loadRemoteBotRecords: async () => [] as BotFsRecord[],
    loadLocalOverlay: async () => ({}),
    readOpencodeGlobalModel: async () => null,
    alertTracker: tracker,
    now
  }
}

test('B4A: readSettings lê notifyOnWorkerFailure/notifyOnStaleWorker com default false estrito', async () => {
  const absent = await readSettings({
    settings: { get: async () => ({}) }
  } as unknown as OrcaWorkerApi)
  assert.equal(absent.notifyOnWorkerFailure, false)
  assert.equal(absent.notifyOnStaleWorker, false)

  const configured = await readSettings({
    settings: {
      get: async () => ({ notifyOnWorkerFailure: true, notifyOnStaleWorker: true })
    }
  } as unknown as OrcaWorkerApi)
  assert.equal(configured.notifyOnWorkerFailure, true)
  assert.equal(configured.notifyOnStaleWorker, true)

  const nonBoolean = await readSettings({
    settings: {
      get: async () => ({ notifyOnWorkerFailure: 'true', notifyOnStaleWorker: 1 })
    }
  } as unknown as OrcaWorkerApi)
  assert.equal(nonBoolean.notifyOnWorkerFailure, false)
  assert.equal(nonBoolean.notifyOnStaleWorker, false)
})

test('B4A: gather popula snapshot.alertsState e nunca chama botItemsAll no polling regular', async () => {
  deactivate()
  try {
    const tracker = new WorkerAlertTracker()
    let clock = NOW
    const { bridge, botItemsAllCalls } = fakeAlertsGatherBridge({
      workers: () => [],
      worktrees: () => []
    })
    const deps = alertsGatherDeps(bridge, tracker, () => clock)

    const optOut = await gather(
      fakeWorkerOrca({ notifyOnNeedsYou: false }).orca,
      baseSettings({ notifyOnWorkerFailure: false, notifyOnStaleWorker: false }),
      true,
      deps
    )
    assert.deepEqual(optOut.alertsState, {
      failureOptIn: false,
      staleOptIn: false,
      snoozedUntilMs: null
    })
    assert.equal(botItemsAllCalls(), 0)

    clock += 15_000
    const optIn = await gather(
      fakeWorkerOrca({ notifyOnNeedsYou: false }).orca,
      baseSettings({ notifyOnWorkerFailure: true, notifyOnStaleWorker: true }),
      true,
      deps
    )
    assert.deepEqual(optIn.alertsState, {
      failureOptIn: true,
      staleOptIn: true,
      snoozedUntilMs: null
    })
    assert.equal(botItemsAllCalls(), 0, 'polling regular nunca pode chamar botItemsAll')
  } finally {
    deactivate()
  }
})

test('B4A: gather notifica bloqueio de permissão só com opt-in e após o baseline', async () => {
  deactivate()
  try {
    const run = async (notifyOnWorkerFailure: boolean) => {
      const tracker = new WorkerAlertTracker()
      let clock = NOW
      let worktreeStatus = 'working'
      const { bridge } = fakeAlertsGatherBridge({
        workers: () => [rawGatherWorker('dispatch-perm', 'working')],
        worktrees: () => [rawGatherWorktree(worktreeStatus)]
      })
      const fake = fakeWorkerOrca({ notifyOnNeedsYou: false })
      const deps = alertsGatherDeps(bridge, tracker, () => clock)
      const settings = baseSettings({ notifyOnWorkerFailure })
      await gather(fake.orca, settings, true, deps)
      assert.equal(fake.notifications.length, 0, 'primeiro poll semeia o baseline')
      clock += 15_000
      worktreeStatus = 'permission'
      await gather(fake.orca, settings, true, deps)
      return fake.notifications
    }

    assert.equal((await run(false)).length, 0, 'opt-out não pode notificar')
    const optIn = await run(true)
    assert.equal(optIn.length, 1)
    assert.equal(optIn[0].title, 'Worker falhou ou bloqueou permissão')
    assert.match(String(optIn[0].body), /feat-perm/)
  } finally {
    deactivate()
  }
})

test('B4A: gather notifica worker parado só após 2 polls confirmáveis (>=10s) com opt-in', async () => {
  deactivate()
  try {
    const tracker = new WorkerAlertTracker()
    let clock = NOW
    // Saída fresca no baseline (170s < piso 180s) e acima do limiar já no 1º poll confirmável
    const staleOutputAt = NOW - 170_000
    const { bridge } = fakeAlertsGatherBridge({
      workers: () => [rawGatherWorker('dispatch-stale', 'working')],
      worktrees: () => [
        rawGatherWorktree('working', {
          displayName: 'feat-stale',
          branch: 'feat-stale',
          lastOutputAt: staleOutputAt,
          lastActivityAt: staleOutputAt
        })
      ]
    })
    const fake = fakeWorkerOrca({ notifyOnNeedsYou: false })
    const deps = alertsGatherDeps(bridge, tracker, () => clock)
    const settings = baseSettings({ notifyOnWorkerFailure: false, notifyOnStaleWorker: true })

    await gather(fake.orca, settings, true, deps)
    assert.equal(fake.notifications.length, 0)
    clock += 15_000
    await gather(fake.orca, settings, true, deps)
    assert.equal(fake.notifications.length, 0, '1º poll confirmável apenas arma a histerese')
    clock += 5_000
    await gather(fake.orca, settings, true, deps)
    assert.equal(fake.notifications.length, 0, '<10s desde o 1º poll não confirma')
    clock += 5_000
    await gather(fake.orca, settings, true, deps)
    assert.equal(fake.notifications.length, 1)
    assert.equal(fake.notifications[0].title, 'Worker travado sem saída')
    assert.match(String(fake.notifications[0].body), /feat-stale/)
  } finally {
    deactivate()
  }
})

test('B4A: signatureOf inclui alertsState e ignora relógio/revisão voláteis', () => {
  const base = needsYouSnapshot([])
  const optOut: TelemetrySnapshot = {
    ...base,
    alertsState: { failureOptIn: false, staleOptIn: false, snoozedUntilMs: null }
  }
  const optIn: TelemetrySnapshot = {
    ...base,
    alertsState: { failureOptIn: true, staleOptIn: false, snoozedUntilMs: null }
  }
  const snoozed: TelemetrySnapshot = {
    ...base,
    alertsState: { failureOptIn: false, staleOptIn: false, snoozedUntilMs: NOW + 1_800_000 }
  }
  assert.notEqual(signatureOf(optOut), signatureOf(optIn))
  assert.notEqual(signatureOf(optOut), signatureOf(snoozed))
  assert.equal(
    signatureOf(optOut),
    signatureOf({ ...optOut, generatedAtMs: NOW + 10_000, revision: 7 })
  )
})

test('B4A: activate registra items-history/snooze; items-history coleta, filtra janela e trata erro', async () => {
  deactivate()
  const originalBotList = OrcaCliBridge.prototype.botList
  const originalBotItemsAll = OrcaCliBridge.prototype.botItemsAll
  const calls: Array<{ name: string; force?: boolean; scope?: string; botId?: string }> = []
  const now = Date.now()
  const rawItems = [
    { number: 1, title: 'Recente concluído', status: 'done', updatedAt: now - 60_000 },
    { number: 2, title: 'Antigo concluído', status: 'done', updatedAt: now - 3 * 86_400_000 },
    { number: 3, title: 'Recente cancelado', status: 'cancelled', updatedAt: now - 120_000 }
  ]
  OrcaCliBridge.prototype.botList = (async () => [
    { id: 'bot-1', name: 'Bot Um', agent: 'opencode' }
  ]) as unknown as typeof originalBotList
  OrcaCliBridge.prototype.botItemsAll = (async function (
    _name: string,
    force?: boolean,
    scope?: string,
    botId?: string
  ) {
    calls.push({ name: _name, force, scope, botId })
    return { items: rawItems, cached: true, truncated: true }
  }) as unknown as typeof originalBotItemsAll
  const fake = fakeActivateOrca({
    notifyOnNeedsYou: false,
    notifyOnWorkerFailure: true,
    notifyOnStaleWorker: true,
    localOverlayPath: path.join(os.tmpdir(), 'team-flow-b4a-missing-overlay.json'),
    cliPath: fastFailingCliPath()
  })
  try {
    activate(fake.orca)
    assert.equal(fake.handlers.has('action:items-history'), true)
    assert.equal(fake.handlers.has('action:alerts-snooze'), true)

    const day = (await fake.handlers.get('action:items-history')?.({
      window: '24h',
      force: true
    })) as DoneHistoryResult
    assert.equal(day.ok, true)
    assert.equal(day.cached, true)
    assert.equal(day.truncated, true)
    assert.equal(typeof day.fetchedAtMs, 'number')
    assert.deepEqual(
      day.items.map((item) => item.number).sort((a, b) => a - b),
      [1, 3]
    )
    assert.equal(day.items.some((item) => item.title === 'Antigo concluído'), false)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].name, 'Bot Um')
    assert.equal(calls[0].force, true)
    assert.equal(calls[0].botId, 'bot-1')

    const week = (await fake.handlers.get('action:items-history')?.({
      window: '7d'
    })) as DoneHistoryResult
    assert.equal(week.ok, true)
    assert.equal(week.cached, true)
    assert.deepEqual(
      week.items.map((item) => item.number).sort((a, b) => a - b),
      [1, 2, 3]
    )
    assert.equal(calls.length, 2)
    assert.equal(calls[1].force, false)

    OrcaCliBridge.prototype.botList = (async () => [
      { id: 'bot-1', name: 'Bot Um', agent: 'opencode' },
      { id: 'bot-2', name: 'Bot Falha', agent: 'opencode' }
    ]) as unknown as typeof originalBotList
    OrcaCliBridge.prototype.botItemsAll = (async function (
      name: string,
      force?: boolean,
      scope?: string,
      botId?: string
    ) {
      if (name === 'Bot Falha') throw new Error('falha isolada')
      calls.push({ name, force, scope, botId })
      return { items: rawItems, cached: true, truncated: false }
    }) as unknown as typeof originalBotItemsAll
    const partial = (await fake.handlers.get('action:items-history')?.({
      window: '24h'
    })) as DoneHistoryResult
    assert.equal(partial.ok, true)
    assert.equal(partial.cached, true)
    assert.equal(partial.truncated, undefined)
    assert.deepEqual(
      partial.items.map((item) => item.number).sort((a, b) => a - b),
      [1, 3]
    )

    OrcaCliBridge.prototype.botItemsAll = (async () => {
      throw new Error('CLI indisponível')
    }) as unknown as typeof originalBotItemsAll
    const failed = (await fake.handlers.get('action:items-history')?.({
      window: '7d'
    })) as DoneHistoryResult
    assert.equal(failed.ok, false)
    assert.deepEqual(failed.items, [])
    assert.equal(failed.cached, false)
    assert.match(failed.error ?? '', /CLI indisponível/)
    assert.equal(typeof failed.fetchedAtMs, 'number')
  } finally {
    OrcaCliBridge.prototype.botList = originalBotList
    OrcaCliBridge.prototype.botItemsAll = originalBotItemsAll
    deactivate()
  }
})

test('B4A: collectDoneHistory usa bots do último snapshot sem chamar botList', async () => {
  const bot: BotNode = {
    ...localBotNode(),
    id: 'bot-snap',
    folder: 'bot-snap',
    name: 'Bot Snapshot'
  }
  let botListCalls = 0
  const collected: string[] = []
  const fakeBridge = {
    botList: async () => {
      botListCalls += 1
      return []
    },
    botItemsAll: async (name: string) => {
      collected.push(name)
      return {
        items: [
          {
            number: 9,
            title: 'Feito no snapshot',
            status: 'done',
            updatedAt: NOW - 1_000
          }
        ],
        cached: false,
        truncated: false
      }
    },
    botScopeFor: () => 'local'
  } as unknown as OrcaCliBridge
  const result = await collectDoneHistory(
    {} as OrcaWorkerApi,
    { window: '24h' },
    {
      bridge: fakeBridge,
      now: () => NOW,
      getSnapshot: () => needsYouSnapshot([], undefined, [bot])
    }
  )
  assert.equal(result.ok, true)
  assert.equal(botListCalls, 0)
  assert.deepEqual(collected, ['Bot Snapshot'])
  assert.equal(result.cached, false)
  assert.deepEqual(
    result.items.map((item) => item.number),
    [9]
  )
})

test('B4A: action:alerts-snooze silencia por 30m e minutes 0 reativa republicando alertsState', async () => {
  deactivate()
  const fake = fakeActivateOrca({
    notifyOnNeedsYou: false,
    notifyOnWorkerFailure: true,
    notifyOnStaleWorker: true,
    localOverlayPath: path.join(os.tmpdir(), 'team-flow-b4a-missing-overlay.json'),
    cliPath: fastFailingCliPath()
  })
  try {
    activate(fake.orca)
    await publishSnapshot(fake.orca, {
      generatedAtMs: NOW,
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
      warnings: []
    })
    assert.equal(fake.posts.length, 1)

    const before = Date.now()
    const snoozed = (await fake.handlers.get('action:alerts-snooze')?.({
      minutes: 30
    })) as AlertsSnoozeState
    const after = Date.now()
    assert.ok(
      typeof snoozed.snoozedUntilMs === 'number' &&
        snoozed.snoozedUntilMs >= before + 30 * 60_000 &&
        snoozed.snoozedUntilMs <= after + 30 * 60_000
    )
    assert.equal(fake.posts.length, 2)
    assert.deepEqual(fake.posts[1].alertsState, {
      failureOptIn: true,
      staleOptIn: true,
      snoozedUntilMs: snoozed.snoozedUntilMs
    })

    const resumed = (await fake.handlers.get('action:alerts-snooze')?.({
      minutes: 0
    })) as AlertsSnoozeState
    assert.equal(resumed.snoozedUntilMs, null)
    assert.equal(fake.posts.length, 3)
    assert.deepEqual(fake.posts[2].alertsState, {
      failureOptIn: true,
      staleOptIn: true,
      snoozedUntilMs: null
    })
  } finally {
    deactivate()
  }
})

test('item 149: publishSnapshot publica snapshot pesado dentro do teto sem overflow', async () => {
  deactivate()
  const fake = fakeWorkerOrca()
  const bots: BotFsRecord[] = Array.from({ length: 9 }, (_, index) => ({
    folder: `bot-folder-${index + 1}`,
    id: `bot-${index + 1}`,
    name: `Bot ${index + 1}`,
    agent: 'opencode',
    avatarRaw: null,
    avatarColor: null,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar: { kind: 'fallback' as const, src: null }
  }))
  const itemsByBotName: Record<string, Array<Record<string, unknown>>> = {}
  for (let index = 0; index < bots.length; index += 1) {
    const number = index + 1
    itemsByBotName[`bot-${number}`] = Array.from({ length: 12 }, (_, offset) => ({
      number: number * 100 + offset + 1,
      title: `Item pesado ${number}-${offset + 1}`,
      status: offset === 0 ? 'needs-you' : offset % 2 === 0 ? 'in-progress' : 'waiting',
      description: `Descrição longa ${'é'.repeat(2_500)}`,
      doneMeans: `Critério longo ${'ç'.repeat(2_500)}`,
      ...(offset === 0 ? { question: `Pergunta ${'ã'.repeat(1_500)}` } : {}),
      updatedAt: NOW - index * 10_000 - offset,
      createdAt: NOW - 3_600_000
    }))
  }
  const snapshot = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots,
    botMeta: [],
    itemsByBotName: itemsByBotName as never,
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const rawBytes = Buffer.byteLength(JSON.stringify(snapshot), 'utf8')
  assert.ok(rawBytes > MAX_POST_BYTES, `fixture precisa exceder o teto (${rawBytes})`)
  await publishSnapshot(fake.orca, snapshot)
  assert.equal(fake.posts.length, 1)
  const posted = fake.posts[0]
  const postedBytes = Buffer.byteLength(JSON.stringify(posted), 'utf8')
  assert.ok(postedBytes <= MAX_POST_BYTES)
  assert.equal(posted.bots.length, 9)
  assert.equal(posted.items.length, 108)
  assert.ok(posted.items.some((item) => item.status === 'needs-you'))
  assert.equal(fake.logs.some((line) => line.includes('excede o limite')), false)
  assert.equal(getWorkerLifecycleState().pendingWarnings.length, 0)
  assert.equal(getWorkerLifecycleState().cached, true)
  deactivate()
})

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

test('Item 172: items-history resolve targetBot real em delegatedSessions fora do sessionBots e Finalizados mostra 2+ avatares', async () => {
  const lead: BotNode = {
    ...localBotNode(),
    id: 'bot-lead',
    folder: 'team-lead',
    name: 'Team Lead'
  }
  const dev: BotNode = {
    ...localBotNode(),
    id: 'bot-dev',
    folder: 'orca-dev',
    name: 'Orca-Dev'
  }
  const snapshot = needsYouSnapshot([], undefined, [lead, dev])
  const localUsage: LocalUsageSnapshot = {
    ...emptyLocalUsageSnapshot(),
    itemsByKey: {
      'bot-lead#170': {
        uid: 'uid-170',
        number: 170,
        ownerBotId: 'bot-lead',
        createdAtMs: NOW - 10_000,
        closedAtMs: NOW - 1_000,
        timeStatus: 'closed',
        delegatedSessions: [
          {
            sessionId: 'sess-item172-hidden',
            messageId: 'msg-item172-hidden',
            depth: 1,
            createdAtMs: NOW - 9_000
          }
        ]
      },
      'bot-lead#171': {
        uid: 'uid-171',
        number: 171,
        ownerBotId: 'bot-lead',
        createdAtMs: NOW - 10_000,
        closedAtMs: NOW - 2_000,
        timeStatus: 'closed',
        delegatedSessions: [
          {
            sessionId: 'sess-item172-desconhecida',
            messageId: 'msg-item172-desconhecida',
            depth: 1,
            createdAtMs: NOW - 9_000
          }
        ]
      }
    }
  }
  const fakeBridge = {
    botList: async () => [],
    botScopeFor: () => 'local',
    botItemsAll: async (name: string) => {
      if (name !== 'Team Lead') return { items: [], cached: false, truncated: false }
      return {
        items: [
          { number: 170, title: 'Com handoff real', status: 'done', updatedAt: NOW - 1_000 },
          { number: 171, title: 'Delegacao desconhecida', status: 'done', updatedAt: NOW - 2_000 },
          { number: 172, title: 'Sem delegacao', status: 'done', updatedAt: NOW - 3_000 }
        ],
        cached: false,
        truncated: false
      }
    },
    botChats: async (name: string) => {
      if (name !== 'Orca-Dev') return []
      return [
        {
          id: 'sess-item172-hidden',
          orcaSessionId: 'orca_session_id:sess-item172-hidden',
          home: false
        }
      ]
    }
  } as unknown as OrcaCliBridge
  const result = await collectDoneHistory(
    {} as OrcaWorkerApi,
    { window: '24h' },
    {
      bridge: fakeBridge,
      now: () => NOW,
      getSnapshot: () => snapshot,
      readLocalUsage: async () => localUsage
    }
  )
  assert.equal(result.ok, true)
  const item170 = result.items.find((item) => item.number === 170)
  const item171 = result.items.find((item) => item.number === 171)
  const item172 = result.items.find((item) => item.number === 172)
  assert.ok(item170 && item171 && item172)
  assert.equal(item170.usage?.delegatedSessions?.[0]?.targetBotId, 'bot-dev')
  assert.equal(item170.usage?.delegatedSessions?.[0]?.targetBotName, 'Orca-Dev')
  assert.equal(item171.usage?.delegatedSessions?.[0]?.targetBotId, undefined)
  assert.equal(item171.usage?.delegatedSessions?.[0]?.targetBotName, undefined)
  assert.equal(item172.usage, undefined)

  const str = getPanelStrings('pt-BR')
  const row170 = doneHistoryRowHtml(item170, snapshot, str, NOW)
  assert.ok(row170.includes('data-done-participants="2"'))
  assert.ok(row170.includes('Orca-Dev'))
  assert.ok(row170.includes('Team Lead'))
  const row171 = doneHistoryRowHtml(item171, snapshot, str, NOW)
  assert.ok(row171.includes('data-done-participants="1"'))
  assert.equal(row171.includes('Orca-Dev'), false)
  const row172 = doneHistoryRowHtml(item172, snapshot, str, NOW)
  assert.ok(row172.includes('data-done-participants="1"'))
  assert.equal(row172.includes('Orca-Dev'), false)
})
