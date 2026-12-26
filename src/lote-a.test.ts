// Testes dedicados do Lote A (Confiabilidade e Performance): P0-1, P1-1..P1-5 e P1-13.
// Fixtures 100% sintéticas, sem CLI/SSH/rede reais.
import { assert, test } from 'orca/testing'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { readPanelSource } from './panel-source-helper'
import {
  buildSnapshot,
  compactSnapshotToByteBudget,
  MAX_FULL_FIELD_CHARS,
  utf8ByteLength
} from './data/graph-builder'
import {
  formatBrasiliaClock,
  formatBrasiliaDateTime,
  formatBrasiliaFooterStamps,
  formatBrasiliaHourMinute,
  formatBrasiliaShortDateTime,
  formatUtcTimesToBrasilia,
  isValidTimestampMs,
  MIN_VALID_TIMESTAMP_MS,
  snapshotStructuralSignature
} from './data/view-helpers'
import {
  cacheGroupsForEvent,
  createBridge,
  STALE_MAX_AGE_FACTOR,
  TTL
} from './data/orca-cli-bridge'
import {
  clearRemoteBotAvatarCache,
  loadRemoteBotRecords
} from './data/remote-bot-avatars'
import activate, {
  computeEventDeadline,
  deactivate,
  degradationWarningLines,
  getWorkerLifecycleState,
  MAX_POST_BYTES,
  pendingRefreshDecision,
  prepareSnapshotCandidate,
  publishSnapshot,
  signatureOf
} from './worker'
import type {
  BotFsRecord,
  RawItem,
  TelemetrySnapshot
} from './types'

const NOW = Date.UTC(2026, 11, 14, 12, 0, 0)

function botRecord(overrides: Partial<BotFsRecord> = {}): BotFsRecord {
  return {
    folder: 'bot-alfa',
    id: 'bot-alfa',
    name: 'Bot Alfa',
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

function rawItem(overrides: Partial<RawItem> & { number: number; title: string; status: string }): RawItem {
  return {
    updatedAt: NOW - 60_000,
    links: [],
    ...overrides
  }
}

function baseSnapshot(overrides: Partial<TelemetrySnapshot> = {}): TelemetrySnapshot {
  return {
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
    warnings: [],
    ...overrides
  }
}

function fakeWorkerOrca(): {
  orca: OrcaWorkerApi
  logs: string[]
  posts: TelemetrySnapshot[]
  hostCalls: string[]
} {
  const logs: string[] = []
  const posts: TelemetrySnapshot[] = []
  const hostCalls: string[] = []
  const orca = {
    log: (line: string) => {
      logs.push(line)
    },
    panels: {
      post: (_event: string, payload: TelemetrySnapshot) => {
        posts.push(payload)
      },
      handle: () => ({ dispose: () => undefined })
    },
    host: {
      call: async (method: string) => {
        hostCalls.push(method)
        return undefined
      }
    },
    settings: {
      get: async () => ({})
    },
    commands: {
      register: () => ({ dispose: () => undefined })
    },
    events: {
      on: () => ({ dispose: () => undefined })
    }
  } as unknown as OrcaWorkerApi
  return { orca, logs, posts, hostCalls }
}

// --- P0-1 --------------------------------------------------------------------------------

test('P0-1: buildSnapshot limita campos full*/prompts/descrições/notes muito grandes', () => {
  const huge = (label: string) => `${label} ${'x'.repeat(12_000)}`
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord()],
    botMeta: [],
    itemsByBotName: {
      'Bot Alfa': [
        rawItem({
          number: 1,
          title: 'Item com textos enormes',
          status: 'needs-you',
          question: huge('Pergunta'),
          description: huge('Descrição'),
          doneMeans: huge('Critério'),
          links: [
            {
              kind: 'dispatch',
              ref: 'ctx_huge',
              state: 'working',
              title: huge('Tarefa')
            }
          ]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_huge',
        taskId: 'task-huge',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-huge',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-huge',
        bot: 'Bot Alfa',
        hostId: 'local',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            toolInput: huge('Entrada'),
            lastAssistantMessage: huge('Mensagem')
          }
        ]
      }
    ],
    workerShows: {
      ctx_huge: { dispatchId: 'ctx_huge', progressNote: huge('Progresso') }
    }
  })
  const item = snap.items.find((entry) => entry.number === 1)
  assert.ok(item)
  assert.ok((item.fullDescription ?? '').length <= MAX_FULL_FIELD_CHARS)
  assert.ok((item.fullDoneMeans ?? '').length <= MAX_FULL_FIELD_CHARS)
  assert.ok((item.fullNextStepLabel ?? '').length <= MAX_FULL_FIELD_CHARS)
  assert.ok((item.question ?? '').length <= MAX_FULL_FIELD_CHARS)
  const worker = snap.bots[0].activeWorkers[0]
  assert.ok(worker)
  assert.ok((worker.fullTitle ?? '').length <= MAX_FULL_FIELD_CHARS)
  assert.ok((worker.fullProgressHint ?? '').length <= MAX_FULL_FIELD_CHARS)
  assert.ok((worker.fullLastMessage ?? '').length <= MAX_FULL_FIELD_CHARS)
  assert.ok((worker.fullToolText ?? '').length <= MAX_FULL_FIELD_CHARS)
})

test('P0-1: budget progressivo compacta snapshot grande e mede bytes UTF-8, nunca UTF-16', () => {
  const items = Array.from({ length: 120 }, (_, index) =>
    rawItem({
      number: index + 1,
      title: `Item ${index + 1}`,
      status: 'in-progress',
      description: `Descrição ${'é'.repeat(3_500)}`,
      doneMeans: `Critério ${'ç'.repeat(3_500)}`
    })
  )
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord()],
    botMeta: [],
    itemsByBotName: { 'Bot Alfa': items },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const originalBytes = utf8ByteLength(JSON.stringify(snap))
  assert.ok(originalBytes > MAX_POST_BYTES, 'fixture precisa estourar o limite antes da compactação')
  const result = compactSnapshotToByteBudget(snap, MAX_POST_BYTES)
  assert.equal(result.withinBudget, true)
  assert.equal(result.compacted, true)
  assert.ok(result.bytes <= MAX_POST_BYTES)
  assert.equal(result.bytes, utf8ByteLength(JSON.stringify(result.snapshot)))

  const multiByte = baseSnapshot({
    warnings: [`Aviso ${'é'.repeat(150_000)}`]
  })
  assert.ok((multiByte.warnings[0] ?? '').length < MAX_POST_BYTES)
  assert.ok(utf8ByteLength(JSON.stringify(multiByte)) > MAX_POST_BYTES)
  const prepared = prepareSnapshotCandidate(multiByte, MAX_POST_BYTES)
  assert.equal(prepared.withinBudget, true)
  assert.ok(prepared.bytes <= MAX_POST_BYTES)
})

test('P0-1: publishSnapshot não marca snapshot descartado por exceder limite e expõe aviso', async () => {
  deactivate()
  const hugeItems = Array.from({ length: 2_500 }, (_, index) => ({
    number: index + 1,
    title: `Tarefa sintética ${index + 1} ${'x'.repeat(220)}`,
    ownerBotId: 'bot-alfa',
    ownerBotName: 'Bot Alfa',
    currentStage: 'autor' as const,
    nextStepLabel: `Próximo passo ${'y'.repeat(120)}`,
    status: 'in-progress' as const,
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: NOW
  }))
  const huge = baseSnapshot({ items: hugeItems })
  assert.equal(compactSnapshotToByteBudget(huge, MAX_POST_BYTES).withinBudget, false)

  const { orca, logs, posts } = fakeWorkerOrca()
  await publishSnapshot(orca, huge)
  assert.equal(posts.length, 0, 'snapshot acima do limite não pode ser publicado')
  assert.equal(getWorkerLifecycleState().lastSignature, '', 'lastSignature não pode marcar descartado')
  assert.equal(getWorkerLifecycleState().cached, false, 'cached não pode marcar descartado')
  assert.equal(getWorkerLifecycleState().revision, 0)
  assert.ok(logs.some((line) => line.includes('excede o limite')))
  assert.ok(getWorkerLifecycleState().pendingWarnings.length > 0)

  const small = baseSnapshot({
    items: [
      {
        number: 9,
        title: 'Item pequeno',
        ownerBotId: 'bot-alfa',
        ownerBotName: 'Bot Alfa',
        currentStage: 'autor',
        nextStepLabel: 'Aguardando',
        status: 'in-progress',
        progressPct: 40,
        linkedDispatches: [],
        updatedAtMs: NOW
      }
    ]
  })
  await publishSnapshot(orca, small)
  assert.equal(posts.length, 1)
  assert.equal(getWorkerLifecycleState().cached, true)
  assert.notEqual(getWorkerLifecycleState().lastSignature, '')
  assert.equal(getWorkerLifecycleState().revision, 1)
  assert.equal(getWorkerLifecycleState().pendingWarnings.length, 0)
  const posted = posts[0]
  assert.ok(utf8ByteLength(JSON.stringify(posted)) <= MAX_POST_BYTES)
  assert.ok(posted.warnings.some((line) => line.includes('excede o limite')))
})

// --- P1-1 --------------------------------------------------------------------------------

test('P1-1: staleCached expira lastValid depois de 2x TTL e expõe metadado de degradação/idade', async () => {
  let now = 1_800_000_000_000
  let fail = false
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    if (fail) {
      cb(Object.assign(new Error('remote_runtime_unavailable'), { code: 'EIO' }), '', '')
      return
    }
    cb(
      null,
      JSON.stringify({ ok: true, result: { items: [{ number: 1, title: 'Entregar' }] } }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true,
    now: () => now
  })
  const t0 = now
  const first = await bridge.botItems('Bot Alfa', true)
  assert.equal(first.length, 1)
  assert.equal(bridge.degradation().degraded, false)

  fail = true
  now = t0 + TTL.items + 1
  const stale = await bridge.botItems('Bot Alfa', true)
  assert.equal(stale.length, 1)
  const degraded = bridge.degradation()
  assert.equal(degraded.degraded, true)
  assert.equal(degraded.sources.length, 1)
  const source = degraded.sources[0]
  assert.equal(source.key, 'items:local:Bot Alfa')
  assert.equal(source.state, 'degraded')
  assert.equal(source.ageMs, TTL.items + 1)
  assert.equal(source.maxAgeMs, TTL.items * STALE_MAX_AGE_FACTOR)
  assert.equal(source.ttlMs, TTL.items)
  assert.match(bridge.diagnostics() ?? '', /dados em cache \(degradados\)/)

  now = t0 + TTL.items * STALE_MAX_AGE_FACTOR + 1
  await assert.rejects(bridge.botItems('Bot Alfa', true))
  const expired = bridge.degradation()
  assert.equal(expired.degraded, true)
  assert.ok(expired.sources.some((entry) => entry.state === 'expired'))
  assert.match(bridge.diagnostics() ?? '', /expirada/)

  fail = false
  now += 1_000
  await bridge.botItems('Bot Alfa', true)
  assert.equal(bridge.degradation().degraded, false)
  assert.deepEqual(bridge.degradation().sources, [])
})

test('P1-1: worker converte metadado de degradação em warnings visíveis por fonte/idade', () => {
  const lines = degradationWarningLines({
    degraded: true,
    sources: [
      {
        key: 'items:local:Bot Alfa',
        state: 'degraded',
        ageMs: 65_000,
        maxAgeMs: 120_000,
        ttlMs: 60_000
      },
      {
        key: 'worktree-ps:local',
        state: 'expired',
        ageMs: 15_000,
        maxAgeMs: 10_000,
        ttlMs: 5_000
      }
    ]
  })
  assert.equal(lines.length, 2)
  assert.ok(lines[0].includes('items:local:Bot Alfa'))
  assert.ok(lines[0].includes('65s'))
  assert.ok(lines[1].includes('worktree-ps:local'))
  assert.ok(lines[1].includes('expiradas'))
  assert.deepEqual(degradationWarningLines({ degraded: false, sources: [] }), [])
})

// --- P1-2 --------------------------------------------------------------------------------

interface PendingExecCall {
  args: string[]
  resolve: (value: unknown) => void
  reject: (error: unknown) => void
}

function deferredExec(): {
  calls: PendingExecCall[]
  exec: typeof execFile
} {
  const calls: PendingExecCall[] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push({
      args,
      resolve: (value) =>
        cb(null, JSON.stringify({ ok: true, result: value }), ''),
      reject: (error) => cb(error, '', '')
    })
  }) as unknown as typeof execFile
  return { calls, exec }
}

test('P1-2: force em voo não é apagado pelo finally do spawn antigo e o mais novo vence o cache', async () => {
  const { calls, exec } = deferredExec()
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  const first = bridge.botItems('Bot Alfa', false)
  assert.equal(calls.length, 1)
  const forced = bridge.botItems('Bot Alfa', true)
  assert.equal(calls.length, 2)
  const third = bridge.botItems('Bot Alfa', false)
  assert.equal(calls.length, 2, 'chamada normal deve coalescer no force em voo')

  calls[0].resolve({ items: [{ number: 1, title: 'Antigo' }] })
  await first
  calls[1].resolve({ items: [{ number: 2, title: 'Novo' }] })
  const forcedValue = await forced
  const thirdValue = await third
  assert.equal((forcedValue as { number: number }[])[0].number, 2)
  assert.equal((thirdValue as { number: number }[])[0].number, 2)

  const cachedValue = await bridge.botItems('Bot Alfa', false)
  assert.equal(calls.length, 2, 'resultado novo ficou em cache; antigo não sobrescreveu')
  assert.equal((cachedValue as { number: number }[])[0].number, 2)
})

test('P1-2: invalidate() troca geração, limpa inflight/lastRemoteHostId/cache remoto e bloqueia resposta antiga', async () => {
  const { calls, exec } = deferredExec()
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'env-a',
    includeLocalBots: false
  })
  const oldCall = bridge.botItems('Bot Alfa', false)
  assert.equal(calls.length, 1)

  const remoteCalls: string[][] = []
  clearRemoteBotAvatarCache()
  const remoteExec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    remoteCalls.push(args)
    cb(null, '[]', '')
  }) as unknown as typeof execFile
  await loadRemoteBotRecords('env-a', { execFile: remoteExec, platform: 'linux', now: () => NOW })
  assert.equal(remoteCalls.length, 1)

  bridge.configure('env-b', false)
  const newCall = bridge.botItems('Bot Alfa', false)
  assert.equal(calls.length, 2, 'geração nova consulta de novo')
  calls[0].resolve({ items: [{ number: 1, title: 'Antigo' }] })
  await oldCall
  calls[1].resolve({ items: [{ number: 2, title: 'Novo' }] })
  const result = await newCall
  assert.equal((result as { number: number }[])[0].number, 2)

  const cachedValue = await bridge.botItems('Bot Alfa', false)
  assert.equal(calls.length, 2)
  assert.equal((cachedValue as { number: number }[])[0].number, 2)

  await loadRemoteBotRecords('env-a', { execFile: remoteExec, platform: 'linux', now: () => NOW })
  assert.equal(remoteCalls.length, 2, 'invalidate() limpou o cache de remote-bot-avatars')
})

test('P1-2: clearRemoteBotAvatarCache impede resposta SSH antiga em voo de repopular o cache', async () => {
  clearRemoteBotAvatarCache()
  const pending: Array<{ cb: Function }> = []
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    pending.push({ cb })
  }) as unknown as typeof execFile
  const target = 'env-avatar'
  const oldLoad = loadRemoteBotRecords(target, {
    execFile: exec,
    platform: 'linux',
    now: () => NOW,
    force: true
  })
  assert.equal(pending.length, 1)
  clearRemoteBotAvatarCache()
  pending[0].cb(
    null,
    JSON.stringify([
      {
        folder: 'bot-alfa',
        id: 'bot-alfa',
        name: 'Bot Alfa',
        agent: 'opencode',
        mtimeMs: null,
        size: null
      }
    ]),
    ''
  )
  await oldLoad

  const newLoad = loadRemoteBotRecords(target, {
    execFile: exec,
    platform: 'linux',
    now: () => NOW
  })
  assert.equal(pending.length, 2, 'cache limpo força nova consulta SSH')
  pending[1].cb(null, JSON.stringify([]), '')
  const records = await newLoad
  assert.deepEqual(records, [])
})

test('P1-2: worker tem decisão de refresh pendente e marca force em voo', () => {
  assert.deepEqual(pendingRefreshDecision(false, false), { run: false, force: false })
  assert.deepEqual(pendingRefreshDecision(true, false), { run: true, force: true })
  assert.deepEqual(pendingRefreshDecision(false, true), { run: true, force: false })
  assert.deepEqual(pendingRefreshDecision(true, true), { run: true, force: true })
  const source = readFileSync(resolve(import.meta.dirname, 'worker.ts'), 'utf8')
  assert.ok(source.includes('if (force) forcePending = true'))
  assert.ok(source.includes('pendingRefreshDecision(forcePending, pendingEventRefresh)'))
})

// --- P1-3 --------------------------------------------------------------------------------

test('P1-3: throttle de eventos agenda +350ms e limita deadline a 4s do primeiro evento da janela', () => {
  const first = computeEventDeadline(null, 1_000)
  assert.equal(first.windowStartedAt, 1_000)
  assert.equal(first.deadlineAt, 1_350)
  assert.equal(first.delayMs, 350)

  const afterOne = computeEventDeadline(first.windowStartedAt, 1_100)
  assert.equal(afterOne.deadlineAt, 1_450)

  const nearLimit = computeEventDeadline(first.windowStartedAt, 4_800)
  assert.equal(nearLimit.deadlineAt, 5_000, 'não pode passar de first + 4s')
  const atLimit = computeEventDeadline(first.windowStartedAt, 5_000)
  assert.equal(atLimit.deadlineAt, 5_000)
  assert.equal(atLimit.delayMs, 0)

  const source = readFileSync(resolve(import.meta.dirname, 'worker.ts'), 'utf8')
  assert.ok(source.includes('const EVENT_COALESCE_MS = 4_000'))
  assert.ok(source.includes('bridge.invalidateEventCaches(eventName)'))
})

test('P1-3: evento real invalida seletivamente bot list, bot item list e worktree ps', async () => {
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (args.includes('list') && args.includes('bot') && args[1] === 'list') {
      cb(null, JSON.stringify({ ok: true, result: { bots: [] } }), '')
      return
    }
    if (args[0] === 'bot' && args[1] === 'item') {
      cb(null, JSON.stringify({ ok: true, result: { items: [] } }), '')
      return
    }
    if (args[0] === 'worktree') {
      cb(null, JSON.stringify({ ok: true, result: { worktrees: [] } }), '')
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true,
    now: () => NOW
  })

  await bridge.botList(false)
  await bridge.botItems('Bot Alfa', false)
  await bridge.worktreePs(false)
  const afterWarm = calls.length
  assert.equal(afterWarm, 3)

  await bridge.botList(false)
  await bridge.botItems('Bot Alfa', false)
  await bridge.worktreePs(false)
  assert.equal(calls.length, 3, 'cache quente evita novos spawns')

  const groups = cacheGroupsForEvent('agent.status.changed')
  assert.ok(groups.includes('bot-list'))
  assert.ok(groups.includes('bot-items'))
  assert.ok(groups.includes('worktrees'))
  bridge.invalidateEventCaches('agent.status.changed')

  await bridge.botList(false)
  await bridge.botItems('Bot Alfa', false)
  await bridge.worktreePs(false)
  assert.equal(calls.length, 6, 'itens/bots/worktrees consultam de novo após evento')
})

// --- P1-4 --------------------------------------------------------------------------------

test('P1-4: deactivate limpa timers/estado, descarta listeners e incrementa generation', () => {
  deactivate()
  const disposed: string[] = []
  const handlers = new Map<string, () => void>()
  const fake = {
    log: () => undefined,
    settings: { get: async () => ({}) },
    host: { call: async () => undefined },
    panels: {
      handle: (name: string) => {
        handlers.set(`panel:${name}`, () => undefined)
        return { dispose: () => disposed.push(`panel:${name}`) }
      },
      post: () => undefined
    },
    commands: {
      register: (id: string) => {
        handlers.set(`cmd:${id}`, () => undefined)
        return { dispose: () => disposed.push(`cmd:${id}`) }
      }
    },
    events: {
      on: (name: string, handler: () => void) => {
        handlers.set(`event:${name}`, handler)
        return { dispose: () => disposed.push(`event:${name}`) }
      }
    }
  } as unknown as OrcaWorkerApi

  activate(fake)
  const afterActivate = getWorkerLifecycleState()
  assert.ok(afterActivate.listeners > 0)
  const generationAfterActivate = afterActivate.generation
  handlers.get('event:agent.status.changed')?.()
  const afterEvent = getWorkerLifecycleState()
  assert.equal(afterEvent.timerStarted, true)
  assert.equal(afterEvent.timerActive, true)
  assert.equal(afterEvent.debounceActive, true)

  deactivate()
  const afterDeactivate = getWorkerLifecycleState()
  assert.equal(afterDeactivate.generation, generationAfterActivate + 1)
  assert.equal(afterDeactivate.timerStarted, false)
  assert.equal(afterDeactivate.timerActive, false)
  assert.equal(afterDeactivate.debounceActive, false)
  assert.equal(afterDeactivate.cached, false)
  assert.equal(afterDeactivate.lastSignature, '')
  assert.equal(afterDeactivate.previousNeedsYou, null)
  assert.equal(afterDeactivate.refreshing, false)
  assert.equal(afterDeactivate.forcePending, false)
  assert.equal(afterDeactivate.pendingEventRefresh, false)
  assert.equal(afterDeactivate.listeners, 0)
  assert.deepEqual(afterDeactivate.pendingWarnings, [])
  for (const eventName of ['agent.status.changed', 'workspace.created', 'workspace.removed', 'workspace.changed']) {
    assert.ok(disposed.includes(`event:${eventName}`))
  }
  assert.ok(disposed.includes('panel:snapshot:initial'))
  assert.ok(disposed.includes('cmd:team-flow.refresh'))
})

// --- P1-5 --------------------------------------------------------------------------------

test('P1-5: signatureOf ignora systemMetrics.atMs/relógio e reage a mudanças reais', () => {
  const base = baseSnapshot({
    systemMetrics: {
      atMs: NOW,
      worker: { rssBytes: 1_000, cpuPercent: 5 },
      host: {
        totalMemBytes: 8_000,
        freeMemBytes: 4_000,
        usedMemBytes: 4_000,
        memoryUsagePercent: 50,
        cpuPercent: 10,
        cpuCount: 4
      }
    }
  })
  const later = baseSnapshot({
    generatedAtMs: NOW + 15_000,
    revision: 9,
    systemMetrics: {
      atMs: NOW + 15_000,
      worker: { rssBytes: 1_000, cpuPercent: 5 },
      host: {
        totalMemBytes: 8_000,
        freeMemBytes: 4_000,
        usedMemBytes: 4_000,
        memoryUsagePercent: 50,
        cpuPercent: 10,
        cpuCount: 4
      }
    }
  })
  assert.equal(signatureOf(base), signatureOf(later))
  const changedMetrics = baseSnapshot({
    systemMetrics: {
      ...base.systemMetrics!,
      atMs: NOW + 30_000,
      host: { ...base.systemMetrics!.host, memoryUsagePercent: 75 }
    }
  })
  assert.notEqual(signatureOf(base), signatureOf(changedMetrics))
  const changedData = baseSnapshot({
    systemMetrics: base.systemMetrics,
    warnings: ['mudou']
  })
  assert.notEqual(signatureOf(base), signatureOf(changedData))
})

test('P1-5: painel usa assinatura estrutural/revision e patch de telemetria sem innerHTML completo', () => {
  const base = baseSnapshot({
    systemMetrics: {
      atMs: NOW,
      worker: { rssBytes: 1_000, cpuPercent: 5 },
      host: {
        totalMemBytes: 8_000,
        freeMemBytes: 4_000,
        usedMemBytes: 4_000,
        memoryUsagePercent: 50,
        cpuPercent: 10,
        cpuCount: 4
      }
    }
  })
  const telemetryOnly = {
    ...base,
    generatedAtMs: NOW + 15_000,
    revision: 2,
    systemMetrics: {
      ...base.systemMetrics!,
      atMs: NOW + 15_000,
      host: { ...base.systemMetrics!.host, memoryUsagePercent: 80 }
    }
  }
  assert.equal(
    snapshotStructuralSignature(base),
    snapshotStructuralSignature(telemetryOnly),
    'métricas/relógio/revisão não mudam a assinatura estrutural'
  )
  const dataChanged = baseSnapshot({ warnings: ['mudança real'], systemMetrics: base.systemMetrics })
  assert.notEqual(snapshotStructuralSignature(base), snapshotStructuralSignature(dataChanged))

  const frame = readPanelSource()
  assert.ok(frame.includes('snapshotStructuralSignature'))
  assert.ok(frame.includes('lastRenderedViewKey:'))
  assert.ok(frame.includes('function patchTelemetryDom'))
  assert.ok(frame.includes('if (viewKey === lastRenderedViewKey && root.firstElementChild)'))
  assert.ok(frame.includes('patchTelemetryDom(snap)'))
  assert.ok(frame.includes('snapshot.revision === previousRevision'))
  assert.ok(frame.includes('applyIncomingSnapshot(snapshot)'))
  assert.ok(frame.includes('chip.querySelector<HTMLElement>(\'.sys-chip-full\')'))
})

// --- P1-13 -------------------------------------------------------------------------------

test('P1-13: timestamp 0/NaN/pré-2020 é ausente nos formatadores BRT (nunca 31/12 21:00)', () => {
  assert.equal(MIN_VALID_TIMESTAMP_MS, Date.UTC(2020, 0, 1))
  assert.equal(isValidTimestampMs(0), false)
  assert.equal(isValidTimestampMs(-1), false)
  assert.equal(isValidTimestampMs(Number.NaN), false)
  assert.equal(isValidTimestampMs(Date.UTC(2019, 11, 31, 23, 59)), false)
  assert.equal(isValidTimestampMs(Date.UTC(2020, 0, 1)), true)
  assert.equal(isValidTimestampMs(NOW), true)

  const bad = [0, -10, Number.NaN, Date.UTC(1969, 11, 31, 23, 0), Date.UTC(2019, 11, 31, 12, 0)]
  for (const value of bad) {
    assert.equal(formatBrasiliaDateTime(value), '—')
    assert.equal(formatBrasiliaClock(value), '—')
    assert.equal(formatBrasiliaShortDateTime(value), '—')
    assert.equal(formatBrasiliaHourMinute(value), '—')
  }
  assert.equal(formatBrasiliaFooterStamps(0, 0), 'Atualizado —')
  assert.equal(formatBrasiliaFooterStamps(Date.UTC(2019, 11, 31, 12, 0), 0), 'Atualizado —')
  const valid = Date.UTC(2026, 11, 14, 18, 30, 0)
  assert.equal(
    formatBrasiliaFooterStamps(Date.UTC(2019, 11, 31, 12, 0), valid),
    'Atualizado 14/12 15:30 BRT'
  )
  assert.equal(formatBrasiliaFooterStamps(valid, valid), 'Criado 14/12 15:30 BRT · Atualizado 14/12 15:30 BRT')
})

test('P1-13: formatUtcTimesToBrasilia exige referência válida para HH:MM UTC e não converte 1970', () => {
  for (const invalidRef of [undefined, 0, -1, Number.NaN, Date.UTC(2019, 0, 1)]) {
    assert.equal(
      formatUtcTimesToBrasilia('Janela às 18:00 UTC', invalidRef),
      'Janela às 18:00 UTC'
    )
  }
  assert.equal(
    formatUtcTimesToBrasilia('Janela às 18:00 UTC', NOW),
    'Janela às 15:00 BRT'
  )
  assert.equal(
    formatUtcTimesToBrasilia('1970-01-01T00:30:00Z'),
    '1970-01-01T00:30:00Z',
    'ISO pré-2020 não vira data BRT formatada'
  )
  assert.equal(
    formatUtcTimesToBrasilia('1970-01-01 00:30 UTC'),
    '1970-01-01 00:30 UTC'
  )
})

test('P1-13: graph-builder não propaga timestamps 0 e usa data explícita válida nas conversões UTC', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord()],
    botMeta: [],
    itemsByBotName: {
      'Bot Alfa': [
        rawItem({
          number: 42,
          title: 'Item sem data',
          status: 'waiting',
          question: 'Revisar às 18:00 UTC',
          wait: { text: 'Janela 2026-12-14 18:00 UTC' },
          updatedAt: 0,
          createdAt: 0,
          links: [
            {
              kind: 'dispatch',
              ref: 'ctx_sem_data',
              state: 'working',
              startedAt: 0,
              settledAt: 0
            }
          ]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_sem_data',
        taskId: 'task-sem-data',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-sem-data',
        host: 'local'
      }
    ],
    worktrees: [],
    workerShows: {}
  })
  const item = snap.items.find((entry) => entry.number === 42)
  assert.ok(item)
  assert.equal(item.question, 'Revisar às 15:00 BRT')
  assert.equal(item.createdAtMs, undefined)
  assert.equal(item.updatedAtMs, 0)
  for (const node of item.timelineNodes ?? []) {
    assert.equal(node.timestampMs, undefined)
  }
  assert.equal(JSON.stringify(snap).includes('31/12'), false)
})
