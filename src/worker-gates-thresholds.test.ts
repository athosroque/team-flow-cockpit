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

test('activate registra action:terminal-peek e action:terminal-focus sem bridge:reset-cache', async () => {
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
    assert.equal(fake.handlers.has('bridge:reset-cache'), false)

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
  } finally {
    deactivate()
  }
})
