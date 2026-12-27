import { assert, test } from 'orca/testing'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  clearAvatarCache,
  loadBotRecords
} from './data/bot-fs-reader'
import {
  clearOpencodeConfigCache,
  opencodeConfigPaths,
  readOpencodeGlobalModel
} from './data/opencode-config'
import { buildSnapshot } from './data/graph-builder'
import { createBridge } from './data/orca-cli-bridge'
import { itemCompositeKey } from './data/view-helpers'
import activate, {
  deactivate,
  gather,
  getWorkerLifecycleState,
  type Settings
} from './worker'
import type {
  BotFsRecord,
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from './types'

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0)
const PRE_2020 = Date.UTC(2019, 11, 31, 23, 59, 0)

interface FakeTimer {
  id: { unref: () => void }
  callback: () => void
  delay: number | undefined
}

function installFakeTimers(): {
  scheduled: FakeTimer[]
  cleared: Set<unknown>
  restore: () => void
} {
  const globals = globalThis as unknown as {
    setTimeout: typeof setTimeout
    clearTimeout: typeof clearTimeout
  }
  const originalSetTimeout = globals.setTimeout
  const originalClearTimeout = globals.clearTimeout
  const scheduled: FakeTimer[] = []
  const cleared = new Set<unknown>()
  globals.setTimeout = ((callback: (...args: any[]) => void, delay?: number, ...args: any[]) => {
    const id = { unref: () => undefined }
    scheduled.push({
      id,
      callback: () => callback(...args),
      delay
    })
    return id
  }) as unknown as typeof setTimeout
  globals.clearTimeout = ((id: unknown) => {
    cleared.add(id)
  }) as unknown as typeof clearTimeout
  return {
    scheduled,
    cleared,
    restore: () => {
      globals.setTimeout = originalSetTimeout
      globals.clearTimeout = originalClearTimeout
    }
  }
}

function lifecycleOrca(settingsGet: () => Promise<unknown>): {
  orca: OrcaWorkerApi
  handlers: Map<string, (...args: any[]) => any>
} {
  const handlers = new Map<string, (...args: any[]) => any>()
  const orca = {
    log: () => undefined,
    settings: { get: settingsGet },
    host: { call: async () => undefined },
    panels: {
      post: () => undefined,
      handle: (name: string, handler: (...args: any[]) => any) => {
        handlers.set(`panel:${name}`, handler)
        return { dispose: () => undefined }
      }
    },
    commands: {
      register: (id: string, handler: (...args: any[]) => any) => {
        handlers.set(`cmd:${id}`, handler)
        return { dispose: () => undefined }
      }
    },
    events: {
      on: (name: string, handler: (...args: any[]) => any) => {
        handlers.set(`event:${name}`, handler)
        return { dispose: () => undefined }
      }
    }
  } as unknown as OrcaWorkerApi
  return { orca, handlers }
}

test('Lote C worker: callback do debounceTimer é ignorado após deactivate()', async () => {
  deactivate()
  const timers = installFakeTimers()
  try {
    let settingsReads = 0
    const { orca, handlers } = lifecycleOrca(async () => {
      settingsReads += 1
      return {}
    })
    activate(orca)
    handlers.get('event:agent.status.changed')?.()
    const debounce = timers.scheduled.find((entry) => entry.delay === 350)
    assert.ok(debounce)
    deactivate()
    assert.equal(timers.cleared.has(debounce?.id), true)
    debounce?.callback()
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(settingsReads, 0)
    assert.equal(getWorkerLifecycleState().refreshing, false)
  } finally {
    timers.restore()
    deactivate()
  }
})

test('Lote C worker: refresh limpa forcePending e pendingEventRefresh quando o loop lança erro', async () => {
  deactivate()
  const timers = installFakeTimers()
  try {
    let deferFirstSettings = true
    let releaseSettings: (value: unknown) => void = () => undefined
    const pendingSettings = new Promise<unknown>((resolve) => {
      releaseSettings = resolve
    })
    const { orca, handlers } = lifecycleOrca(() => {
      if (deferFirstSettings) {
        deferFirstSettings = false
        return pendingSettings
      }
      return Promise.resolve({})
    })
    activate(orca)
    const refreshHandler = handlers.get('panel:snapshot:refresh')
    assert.ok(refreshHandler)
    const inFlight = refreshHandler?.({ force: false }) as Promise<unknown>
    const concurrent = refreshHandler?.({ force: true }) as Promise<unknown>
    void concurrent.catch(() => undefined)
    assert.equal(getWorkerLifecycleState().forcePending, true)
    handlers.get('event:agent.status.changed')?.()
    const debounce = timers.scheduled.find((entry) => entry.delay === 350)
    assert.ok(debounce)
    debounce?.callback()
    assert.equal(getWorkerLifecycleState().pendingEventRefresh, true)
    const hostileSettings = Object.defineProperty({}, 'refreshIntervalSeconds', {
      get() {
        throw new Error('settings boom')
      }
    })
    releaseSettings(hostileSettings)
    await assert.rejects(inFlight, /settings boom/)
    await Promise.resolve()
    const state = getWorkerLifecycleState()
    assert.equal(state.forcePending, false)
    assert.equal(state.pendingEventRefresh, false)
    assert.equal(state.refreshing, false)
  } finally {
    timers.restore()
    deactivate()
  }
})

function fakeGatherExec(): typeof execFile {
  return ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (args[0] === 'bot' && args[1] === 'list') {
      cb(null, JSON.stringify({ ok: true, result: { bots: [] } }), '')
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
      cb(null, JSON.stringify({ ok: true, result: { worktrees: [] } }), '')
      return
    }
    if (args[0] === 'host' && args[1] === 'list') {
      cb(null, JSON.stringify({ ok: true, result: { hosts: [] } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
}

function gatherSettings(): Settings {
  return {
    refreshIntervalSeconds: 15,
    notifyOnNeedsYou: true,
    showDoneHours: 24,
    targetEnvironment: '',
    includeLocalBots: true,
    remoteLabel: '',
    ownerName: '',
    localConfigPath: ''
  }
}

test('Lote C worker: deactivate reseta systemMetrics e limpa cache do OpenCode', async () => {
  deactivate()
  try {
    const bridge = createBridge({
      platform: 'linux',
      command: 'orca',
      execFile: fakeGatherExec(),
      targetEnvironment: '',
      includeLocalBots: true
    })
    const deps = {
      bridge,
      loadBotRecords: async () => [] as BotFsRecord[],
      loadRemoteBotRecords: async () => [] as BotFsRecord[],
      loadLocalOverlay: async () => ({}),
      readOpencodeGlobalModel: async () => null
    }
    const first = await gather({} as OrcaWorkerApi, gatherSettings(), true, deps)
    assert.equal(first.systemMetrics?.worker.cpuPercent, null)
    await new Promise((resolve) => setTimeout(resolve, 20))
    const second = await gather({} as OrcaWorkerApi, gatherSettings(), true, deps)
    assert.equal(typeof second.systemMetrics?.worker.cpuPercent, 'number')
    deactivate()
    const afterReset = await gather({} as OrcaWorkerApi, gatherSettings(), true, deps)
    assert.equal(afterReset.systemMetrics?.worker.cpuPercent, null)

    clearOpencodeConfigCache()
    const configPath = opencodeConfigPaths('/home/lote-c-clear')[0]
    let modelReads = 0
    const readFile = async (file: string) => {
      modelReads += 1
      return file === configPath ? '{ "model": "modelo-ficticio" }' : null
    }
    assert.equal(
      await readOpencodeGlobalModel({
        homeDir: '/home/lote-c-clear',
        readFile,
        now: 50_000
      }),
      'modelo-ficticio'
    )
    assert.equal(
      await readOpencodeGlobalModel({
        homeDir: '/home/lote-c-clear',
        readFile,
        now: 50_001
      }),
      'modelo-ficticio'
    )
    assert.equal(modelReads, 1)
    deactivate()
    assert.equal(
      await readOpencodeGlobalModel({
        homeDir: '/home/lote-c-clear',
        readFile,
        now: 50_002
      }),
      'modelo-ficticio'
    )
    assert.equal(modelReads, 2)
  } finally {
    deactivate()
  }
})

test('Lote C worker: deactivate limpa o cache de avatares do bot-fs-reader', async () => {
  deactivate()
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'tf-lote-c-avatar-'))
  const originalReadFile = fs.readFile
  try {
    const folder = 'bot-teste-avatar'
    const botDir = path.join(tempRoot, folder)
    await fs.mkdir(botDir, { recursive: true })
    await fs.writeFile(
      path.join(botDir, 'bot.json'),
      JSON.stringify({
        id: folder,
        name: 'Bot Teste Avatar',
        agent: 'opencode',
        avatar: 'upload:ficticio'
      }),
      'utf8'
    )
    await fs.writeFile(path.join(botDir, 'avatar.png'), Buffer.from('nao-e-png'))
    let avatarReads = 0
    const mutableFs = fs as unknown as {
      readFile: (...args: any[]) => Promise<any>
    }
    mutableFs.readFile = async (...args: any[]) => {
      const target = String(args[0])
      if (target.endsWith('avatar.png')) avatarReads += 1
      return (originalReadFile as (...input: any[]) => Promise<any>)(...args)
    }
    clearAvatarCache()
    await loadBotRecords(tempRoot)
    await loadBotRecords(tempRoot)
    assert.equal(avatarReads, 1)
    deactivate()
    await loadBotRecords(tempRoot)
    assert.equal(avatarReads, 2)
  } finally {
    ;(fs as unknown as { readFile: typeof fs.readFile }).readFile = originalReadFile
    await fs.rm(tempRoot, { recursive: true, force: true })
    deactivate()
  }
})

test('Lote C bot-fs-reader: avatarCache limita a 64 entradas e clearAvatarCache limpa', async () => {
  clearAvatarCache()
  const tempBase = await fs.mkdtemp(path.join(os.tmpdir(), 'tf-lote-c-limit-'))
  const originalReadFile = fs.readFile
  const roots: string[] = []
  try {
    for (let index = 0; index < 65; index += 1) {
      const root = path.join(tempBase, `root-${index}`)
      const folder = `bot-${String(index).padStart(2, '0')}`
      const botDir = path.join(root, folder)
      await fs.mkdir(botDir, { recursive: true })
      await fs.writeFile(
        path.join(botDir, 'bot.json'),
        JSON.stringify({
          id: folder,
          name: `Bot ${index}`,
          agent: 'opencode',
          avatar: 'upload:ficticio'
        }),
        'utf8'
      )
      await fs.writeFile(path.join(botDir, 'avatar.png'), Buffer.from('nao-e-png'))
      roots.push(root)
    }
    let avatarReads = 0
    const mutableFs = fs as unknown as {
      readFile: (...args: any[]) => Promise<any>
    }
    mutableFs.readFile = async (...args: any[]) => {
      const target = String(args[0])
      if (target.endsWith('avatar.png')) avatarReads += 1
      return (originalReadFile as (...input: any[]) => Promise<any>)(...args)
    }
    clearAvatarCache()
    for (const root of roots) await loadBotRecords(root)
    assert.equal(avatarReads, 65)
    await loadBotRecords(roots[0])
    assert.equal(avatarReads, 66)
    await loadBotRecords(roots[1])
    assert.equal(avatarReads, 67)
    await loadBotRecords(roots[0])
    await loadBotRecords(roots[64])
    assert.equal(avatarReads, 67)
    clearAvatarCache()
    await loadBotRecords(roots[64])
    assert.equal(avatarReads, 68)
  } finally {
    ;(fs as unknown as { readFile: typeof fs.readFile }).readFile = originalReadFile
    await fs.rm(tempBase, { recursive: true, force: true })
    clearAvatarCache()
  }
})

test('Lote C opencode-config: cache limpa expirados e limita a 16 entradas', async () => {
  clearOpencodeConfigCache()
  try {
    const counts = new Map<string, number>()
    const read = async (file: string) => {
      counts.set(file, (counts.get(file) ?? 0) + 1)
      return file.endsWith('opencode.jsonc') ? '{ "model": "modelo-ficticio" }' : null
    }
    for (let index = 0; index < 17; index += 1) {
      const homeDir = `/home/lote-c-limit-${index}`
      assert.equal(
        await readOpencodeGlobalModel({ homeDir, readFile: read, now: 1_000 }),
        'modelo-ficticio'
      )
    }
    const oldest = opencodeConfigPaths('/home/lote-c-limit-0')[0]
    const second = opencodeConfigPaths('/home/lote-c-limit-1')[0]
    assert.equal(counts.get(oldest), 1)
    assert.equal(counts.get(second), 1)
    await readOpencodeGlobalModel({
      homeDir: '/home/lote-c-limit-1',
      readFile: read,
      now: 1_001
    })
    assert.equal(counts.get(second), 1)
    await readOpencodeGlobalModel({
      homeDir: '/home/lote-c-limit-0',
      readFile: read,
      now: 1_002
    })
    assert.equal(counts.get(oldest), 2)

    clearOpencodeConfigCache()
    const expiredCounts = new Map<string, number>()
    const readExpired = async (file: string) => {
      expiredCounts.set(file, (expiredCounts.get(file) ?? 0) + 1)
      return file.endsWith('opencode.jsonc') ? '{ "model": "modelo-ficticio" }' : null
    }
    for (let index = 0; index < 8; index += 1) {
      await readOpencodeGlobalModel({
        homeDir: `/home/lote-c-valid-${index}`,
        readFile: readExpired,
        now: 10_000,
        ttlMs: 1_000_000
      })
    }
    for (let index = 0; index < 8; index += 1) {
      await readOpencodeGlobalModel({
        homeDir: `/home/lote-c-short-${index}`,
        readFile: readExpired,
        now: 10_001,
        ttlMs: 1
      })
    }
    for (let index = 0; index < 8; index += 1) {
      await readOpencodeGlobalModel({
        homeDir: `/home/lote-c-new-${index}`,
        readFile: readExpired,
        now: 20_000,
        ttlMs: 1_000_000
      })
    }
    const validKey = opencodeConfigPaths('/home/lote-c-valid-0')[0]
    const shortKey = opencodeConfigPaths('/home/lote-c-short-0')[0]
    assert.equal(expiredCounts.get(validKey), 1)
    await readOpencodeGlobalModel({
      homeDir: '/home/lote-c-valid-0',
      readFile: readExpired,
      now: 20_001,
      ttlMs: 1_000_000
    })
    assert.equal(expiredCounts.get(validKey), 1)
    await readOpencodeGlobalModel({
      homeDir: '/home/lote-c-short-0',
      readFile: readExpired,
      now: 20_002,
      ttlMs: 1_000_000
    })
    assert.equal(expiredCounts.get(shortKey), 2)
  } finally {
    clearOpencodeConfigCache()
  }
})

function syntheticBotRecord(): BotFsRecord {
  return {
    folder: 'bot-teste',
    id: 'bot-teste',
    name: 'Bot Teste',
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

test('Lote C graph-builder: rejeita timestamps pré-2020 em latestTimestamp/executionRichness e startedAtMs', () => {
  const workerSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [syntheticBotRecord()],
    botMeta: [],
    itemsByBotName: {
      'Bot Teste': [
        {
          number: 1,
          title: 'Item fictício',
          status: 'in-progress',
          updatedAt: NOW,
          links: [
            {
              kind: 'dispatch',
              ref: 'ctx_pre_2020',
              state: 'working',
              startedAt: PRE_2020
            }
          ]
        }
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_pre_2020',
        taskId: 'task-pre-2020',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-pre-2020',
        host: 'local',
        startedAt: PRE_2020
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-pre-2020',
        bot: 'Bot Teste',
        hostId: 'local',
        status: 'working',
        displayName: 'feat/pre-2020',
        lastActivityAt: PRE_2020,
        lastOutputAt: PRE_2020,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            startedAt: PRE_2020,
            stateStartedAt: PRE_2020,
            updatedAt: PRE_2020
          }
        ]
      }
    ],
    workerShows: {}
  })
  const worker = workerSnap.bots[0]?.activeWorkers.find(
    (entry) => entry.dispatchId === 'ctx_pre_2020'
  )
  assert.ok(worker)
  assert.equal(worker?.startedAtMs, 0)
  assert.equal(worker?.stateStartedAtMs, undefined)
  assert.equal(worker?.lastOutputAtMs, undefined)

  const sessionSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [syntheticBotRecord()],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-session-pre-2020',
        bot: 'Bot Teste',
        hostId: 'local',
        status: 'working',
        displayName: 'feat/session-pre-2020',
        lastActivityAt: PRE_2020,
        lastOutputAt: PRE_2020,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            startedAt: PRE_2020,
            stateStartedAt: PRE_2020,
            updatedAt: PRE_2020
          }
        ]
      }
    ],
    workerShows: {}
  })
  const session = sessionSnap.bots[0]?.activeWorkers.find((entry) => entry.kind === 'session')
  assert.ok(session)
  assert.equal(session?.startedAtMs, 0)
  assert.equal(session?.stateStartedAtMs, undefined)
  assert.equal(session?.lastOutputAtMs, undefined)
})
