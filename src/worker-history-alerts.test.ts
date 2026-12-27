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
