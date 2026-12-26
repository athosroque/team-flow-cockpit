import { test } from 'node:test'
import assert from 'node:assert/strict'
import type {
  BotStaticAssetsPayload,
  TelemetrySnapshot,
  TokenRound
} from '../types'
import {
  decodeRoundsFromTuples,
  encodeRoundsToTuples,
  rehydrateCompactSnapshot,
  type CompactRoundTuple
} from './snapshot-codec'
import {
  extractWireSnapshotAndColdStores,
  readActivityDetailResponse,
  readItemDetailsResponse
} from './graph-builder'
import { itemCompositeKey } from './view-helpers'

function makeRounds(count: number, baseAtMs = Date.UTC(2026, 11, 20, 12, 0, 0)): TokenRound[] {
  const rounds: TokenRound[] = []
  let atMs = baseAtMs
  for (let index = 0; index < count; index += 1) {
    if (index > 0) atMs += (index % 3 === 0 ? 7 : 3) * 1000
    const input = 300 + index * 7
    const cacheRead = index % 5 === 0 ? 0 : 4_000 + index * 11
    const cacheWrite = 20 + (index % 4)
    const context =
      index > 0 && index % 37 === 0
        ? Math.max(1, input + cacheWrite)
        : input + cacheRead + cacheWrite
    rounds.push({
      atMs,
      input,
      cacheRead,
      cacheWrite,
      context,
      output: index === 0 ? 120 : 40 + (index % 9),
      ...(index > 0 && index % 11 === 0 ? { cacheMiss: true } : {})
    })
  }
  return rounds
}

function compactSeries(rounds: readonly TokenRound[]) {
  const encoded = encodeRoundsToTuples(rounds)
  return {
    roundsTuples: encoded.tuples,
    roundsBaseAtMs: encoded.baseAtMs,
    total: rounds.length,
    medianContext: 4_500,
    peakContext: 9_999,
    peakRound: 1,
    lastContext: rounds[rounds.length - 1]?.context ?? 0
  }
}

function compactSnapshotFixture() {
  const botRounds = makeRounds(4, Date.UTC(2026, 11, 20, 12, 0, 0))
  const recentRounds = makeRounds(3, Date.UTC(2026, 11, 20, 12, 10, 0))
  const workerRounds = makeRounds(2, Date.UTC(2026, 11, 20, 12, 20, 0))
  const workerUsageRounds = makeRounds(2, Date.UTC(2026, 11, 20, 12, 25, 0))
  const dispatchRounds = makeRounds(3, Date.UTC(2026, 11, 20, 12, 30, 0))
  const delegatedRounds = makeRounds(2, Date.UTC(2026, 11, 20, 12, 35, 0))
  const snapshot = {
    generatedAtMs: 1_700_000_000_000,
    revision: 3,
    assetsVersion: 'v-test',
    bots: [
      {
        id: 'bot-1',
        name: 'Bot Um',
        agent: 'opencode',
        modelLabel: 'openai/gpt-test',
        accentHex: '#123456',
        liveState: 'working',
        activeChatsCount: 1,
        openItemsCount: 1,
        needsYouCount: 0,
        latestChat: { sessionId: 'ses-1', title: 'Home', isHome: true },
        telemetryChatSameAsLatest: true,
        chatRounds: compactSeries(botRounds),
        recentNonHomeChat: {
          sessionId: 'ses-recent',
          chatId: 'ses-recent',
          roundsCount: recentRounds.length,
          status: 'recent',
          isActive: false,
          rounds: compactSeries(recentRounds)
        },
        activeWorkers: [
          {
            dispatchId: 'ctx_1',
            taskId: 'task-1',
            parentBotId: 'bot-1',
            parentBotName: 'Bot Um',
            agent: 'opencode',
            agentIconSrc: null,
            modelLabel: 'openai/gpt-test',
            host: 'Local',
            workspaceLabel: 'ws-1',
            state: 'working',
            startedAtMs: 1_000,
            title: 'Título curto',
            prompt: 'Prompt curto',
            rounds: compactSeries(workerRounds),
            usage: { rounds: compactSeries(workerUsageRounds) }
          }
        ]
      },
      {
        id: 'bot-2',
        name: 'Bot Dois',
        agent: 'opencode',
        modelLabel: 'openai/gpt-test',
        accentHex: '#abcdef',
        liveState: 'idle',
        activeChatsCount: 0,
        activeWorkers: [],
        openItemsCount: 0,
        needsYouCount: 0
      }
    ],
    sessionBots: { 'ses-1': 'bot-1' },
    items: [
      {
        number: 42,
        title: 'Item compacto',
        ownerBotId: 'bot-1',
        ownerBotName: 'Bot Um',
        currentStage: 'autor',
        nextStepLabel: 'Próximo passo curto',
        status: 'in-progress',
        progressPct: 50,
        doneMeans: 'Feito quando X',
        linkedDispatches: ['ctx_1'],
        updatedAtMs: 2_000,
        usage: {
          principal: { chatId: 'ses-1' },
          principalRoundsFromBotId: 'bot-1',
          dispatches: {
            ctx_1: { dispatchId: 'ctx_1', rounds: compactSeries(dispatchRounds) }
          },
          delegatedSessions: [
            {
              sessionId: 'ses-del',
              messageId: 'msg_1',
              rounds: compactSeries(delegatedRounds)
            }
          ]
        }
      }
    ],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
  const botAssets: BotStaticAssetsPayload = {
    assetsVersion: 'v-test',
    bots: {
      'bot-1': {
        avatar: 'data:image/png;base64,AAAA',
        roleLabel: 'Dev',
        fullRoleLabel: 'Desenvolvedor Integral',
        folder: '/repo/bot-1',
        hostDetail: 'host-1',
        hostEnvironment: 'env-1'
      },
      'bot-2': {
        avatar: 'assets/bot-mascots/E1.svg',
        roleLabel: 'Revisor',
        fullRoleLabel: 'Revisor Integral',
        folder: '/repo/bot-2'
      }
    },
    sessionBots: {
      botIds: ['bot-1', 'bot-2'],
      sessions: { 'ses-2': 1, 'ses-3': 9, 'ses-4': 0 }
    }
  }
  return {
    snapshot,
    botAssets,
    rounds: {
      botRounds,
      recentRounds,
      workerRounds,
      workerUsageRounds,
      dispatchRounds,
      delegatedRounds
    }
  }
}

test('round-trip de tuplas preserva campos/timestamps e reduz >=60% do JSON em 100+ rodadas', () => {
  const rounds = makeRounds(140)
  const encoded = encodeRoundsToTuples(rounds)
  assert.equal(encoded.baseAtMs, rounds[0]?.atMs)
  assert.equal(encoded.tuples.length, rounds.length)
  const firstTuple = encoded.tuples[0]
  assert.ok(firstTuple)
  assert.equal(firstTuple[0], rounds[0]?.context)
  assert.equal(firstTuple[1], rounds[0]?.input)
  assert.equal(firstTuple[2], rounds[0]?.cacheRead)
  assert.equal(firstTuple[3], rounds[0]?.output)
  assert.equal(firstTuple[4], rounds[0]?.cacheWrite)
  assert.equal(firstTuple[5], 0)
  assert.equal(firstTuple[6], 0)
  const missTuple = encoded.tuples[11]
  assert.equal(missTuple?.[6], 1)

  const decoded = decodeRoundsFromTuples(encoded.tuples, encoded.baseAtMs)
  assert.deepEqual(decoded, rounds)
  const dropRound = decoded[37]
  assert.ok(dropRound)
  assert.ok((dropRound.context ?? 0) < (decoded[36]?.context ?? 0))

  const originalBytes = Buffer.byteLength(JSON.stringify(rounds), 'utf8')
  const compactBytes = Buffer.byteLength(JSON.stringify(encoded), 'utf8')
  const reduction = (originalBytes - compactBytes) / originalBytes
  assert.ok(reduction >= 0.6, `redução esperada >=60%, obtida ${(reduction * 100).toFixed(1)}%`)

  const legacyObjects = makeRounds(3)
  assert.equal(decodeRoundsFromTuples(legacyObjects, 123), legacyObjects)
})

test('rehydrateCompactSnapshot restaura assets, sessões compactas, deduplicações e séries em tuplas', () => {
  const { snapshot, botAssets, rounds } = compactSnapshotFixture()
  const result = rehydrateCompactSnapshot(
    snapshot as unknown as TelemetrySnapshot,
    botAssets
  )
  const bot1 = result.bots[0]
  const bot2 = result.bots[1]
  assert.ok(bot1)
  assert.ok(bot2)
  assert.deepEqual(bot1.avatar, {
    kind: 'data',
    src: 'data:image/png;base64,AAAA'
  })
  assert.deepEqual(bot2.avatar, { kind: 'asset', src: 'assets/bot-mascots/E1.svg' })
  assert.equal(bot1.roleLabel, 'Dev')
  assert.equal(bot1.fullRoleLabel, 'Desenvolvedor Integral')
  assert.equal(bot1.folder, '/repo/bot-1')
  assert.equal(bot1.hostDetail, 'host-1')
  assert.equal(bot1.hostEnvironment, 'env-1')
  assert.equal(bot2.roleLabel, 'Revisor')
  assert.equal(bot2.folder, '/repo/bot-2')

  assert.equal(bot1.telemetryChat, bot1.latestChat)
  assert.deepEqual(bot1.telemetryChat, {
    sessionId: 'ses-1',
    title: 'Home',
    isHome: true
  })

  assert.deepEqual(result.sessionBots, {
    'ses-1': { botId: 'bot-1', botName: 'Bot Um', accentHex: '#123456' },
    'ses-2': { botId: 'bot-2', botName: 'Bot Dois', accentHex: '#abcdef' },
    'ses-4': { botId: 'bot-1', botName: 'Bot Um', accentHex: '#123456' }
  })
  assert.equal('ses-3' in result.sessionBots, false)

  assert.deepEqual(bot1.chatRounds?.rounds, rounds.botRounds)
  assert.equal('roundsTuples' in (bot1.chatRounds ?? {}), false)
  assert.equal('roundsBaseAtMs' in (bot1.chatRounds ?? {}), false)
  assert.equal(bot1.chatRounds?.total, rounds.botRounds.length)
  assert.deepEqual(bot1.recentNonHomeChat?.rounds?.rounds, rounds.recentRounds)

  const worker = bot1.activeWorkers[0]
  assert.ok(worker)
  assert.equal(worker.fullPrompt, 'Prompt curto')
  assert.equal(worker.fullTitle, 'Título curto')
  assert.deepEqual(worker.rounds?.rounds, rounds.workerRounds)
  assert.deepEqual(worker.usage?.rounds?.rounds, rounds.workerUsageRounds)

  const item = result.items[0]
  assert.ok(item)
  assert.equal(item.fullNextStepLabel, 'Próximo passo curto')
  assert.equal(item.fullDoneMeans, 'Feito quando X')
  assert.equal(item.usage?.principal?.rounds, bot1.chatRounds)
  assert.deepEqual(
    item.usage?.principal?.rounds?.rounds,
    rounds.botRounds
  )
  assert.deepEqual(
    item.usage?.dispatches?.ctx_1?.rounds?.rounds,
    rounds.dispatchRounds
  )
  assert.deepEqual(
    item.usage?.delegatedSessions?.[0]?.rounds?.rounds,
    rounds.delegatedRounds
  )
  // Snapshot compacto de entrada não é mutado.
  const originalSeries = (snapshot.bots[0] as Record<string, unknown>).chatRounds as Record<string, unknown>
  assert.equal(Array.isArray(originalSeries.roundsTuples), true)
})

test('snapshot legado (sem tuplas/assetsVersion/botAssets) permanece semanticamente inalterado', () => {
  const rounds = makeRounds(2)
  const legacy: TelemetrySnapshot = {
    generatedAtMs: 1,
    revision: 1,
    bots: [
      {
        id: 'bot-1',
        folder: '/repo/bot',
        name: 'Bot',
        roleLabel: 'Dev',
        fullRoleLabel: 'Dev Full',
        agent: 'opencode',
        modelLabel: 'm',
        avatar: { kind: 'fallback', src: null },
        accentHex: '#111111',
        liveState: 'idle',
        activeChatsCount: 0,
        activeWorkers: [
          {
            dispatchId: 'ctx_1',
            taskId: 't1',
            parentBotId: 'bot-1',
            parentBotName: 'Bot',
            agent: 'opencode',
            agentIconSrc: null,
            modelLabel: 'm',
            host: 'Local',
            workspaceLabel: 'ws',
            state: 'working',
            startedAtMs: 10,
            title: 'T',
            fullTitle: 'T',
            prompt: 'P',
            fullPrompt: 'P',
            rounds: { rounds, total: 2, medianContext: 1, peakContext: 2, peakRound: 1, lastContext: 2 },
            usage: {
              rounds: { rounds, total: 2, medianContext: 1, peakContext: 2, peakRound: 1, lastContext: 2 }
            }
          }
        ],
        openItemsCount: 0,
        needsYouCount: 0,
        telemetryChat: { sessionId: 'ses-1', isHome: true },
        latestChat: { sessionId: 'ses-1', isHome: true },
        chatRounds: {
          rounds,
          total: 2,
          medianContext: 1,
          peakContext: 2,
          peakRound: 1,
          lastContext: 2
        }
      }
    ],
    sessionBots: {
      'ses-1': { botId: 'bot-1', botName: 'Bot', accentHex: '#111111' }
    },
    items: [
      {
        number: 1,
        title: 'Item legado',
        ownerBotId: 'bot-1',
        ownerBotName: 'Bot',
        currentStage: 'autor',
        nextStepLabel: 'Próximo',
        fullNextStepLabel: 'Próximo',
        status: 'in-progress',
        progressPct: 50,
        linkedDispatches: [],
        updatedAtMs: 10,
        doneMeans: 'Feito',
        fullDoneMeans: 'Feito',
        usage: {
          principal: {
            chatId: 'ses-1',
            rounds: {
              rounds,
              total: 2,
              medianContext: 1,
              peakContext: 2,
              peakRound: 1,
              lastContext: 2
            }
          },
          dispatches: {},
          delegatedSessions: []
        }
      }
    ],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
  const result = rehydrateCompactSnapshot(legacy, null)
  assert.deepEqual(result, legacy)
  assert.equal(result.bots[0]?.avatar.kind, 'fallback')
})

test('negativos: série vazia, rodada única pós-/clear, botAssets ausente/nulo e índice fora do array', () => {
  assert.deepEqual(encodeRoundsToTuples([]), { baseAtMs: 0, tuples: [] })
  assert.deepEqual(decodeRoundsFromTuples([], 0), [])

  const dropRounds: TokenRound[] = [
    {
      atMs: Date.UTC(2026, 11, 20, 12, 0, 0),
      input: 100,
      cacheRead: 5_000,
      cacheWrite: 50,
      context: 5_150,
      output: 80
    },
    {
      atMs: Date.UTC(2026, 11, 20, 12, 0, 4),
      input: 20,
      cacheRead: 0,
      cacheWrite: 0,
      context: 20,
      output: 12,
      cacheMiss: true
    }
  ]
  const encoded = encodeRoundsToTuples(dropRounds)
  assert.deepEqual(encoded.tuples[1], [20, 20, 0, 12, 0, 4, 1] as CompactRoundTuple)
  assert.deepEqual(decodeRoundsFromTuples(encoded.tuples, encoded.baseAtMs), dropRounds)

  const singleTuple: CompactRoundTuple[] = [[4_000, 10, 3_990, 25, 0, 0, 0]]
  const single = decodeRoundsFromTuples(singleTuple, 1_000)
  assert.deepEqual(single, [
    {
      atMs: 1_000,
      input: 10,
      cacheRead: 3_990,
      cacheWrite: 0,
      context: 4_000,
      output: 25
    }
  ])

  const { snapshot } = compactSnapshotFixture()
  const compact = snapshot as unknown as TelemetrySnapshot
  for (const missingAssets of [undefined, null] as const) {
    const result = rehydrateCompactSnapshot(compact, missingAssets)
    assert.deepEqual(result.bots[0]?.chatRounds?.rounds.length, 4)
    assert.deepEqual(result.bots[0]?.activeWorkers[0]?.rounds?.rounds.length, 2)
    assert.deepEqual(result.items[0]?.usage?.dispatches?.ctx_1?.rounds?.rounds.length, 3)
    assert.equal(result.sessionBots['ses-1']?.botId, 'bot-1')
  }

  const indexed = {
    ...snapshot,
    sessionBots: {
      botIds: ['bot-1', 'bot-2'],
      map: { 'ses-ok': 0, 'ses-bad-high': 9, 'ses-bad-negative': -1, 'ses-bad-float': 0.5 }
    }
  }
  const indexedResult = rehydrateCompactSnapshot(
    indexed as unknown as TelemetrySnapshot,
    null
  )
  assert.deepEqual(Object.keys(indexedResult.sessionBots), ['ses-ok'])
  assert.deepEqual(indexedResult.sessionBots['ses-ok'], {
    botId: 'bot-1',
    botName: 'Bot Um',
    accentHex: '#123456'
  })
})

test('rehydrateCompactSnapshot inicializa sessionBots vazio quando ausente sem botAssets', () => {
  const { snapshot } = compactSnapshotFixture()
  const withoutSessions = { ...(snapshot as Record<string, unknown>) }
  delete withoutSessions.sessionBots
  const rehydrated = rehydrateCompactSnapshot(withoutSessions as unknown as TelemetrySnapshot, null)
  assert.deepEqual(rehydrated.sessionBots, {})
  const rehydratedWithAssets = rehydrateCompactSnapshot(
    withoutSessions as unknown as TelemetrySnapshot,
    { assetsVersion: 'assets-test', bots: {} } satisfies BotStaticAssetsPayload
  )
  assert.deepEqual(rehydratedWithAssets.sessionBots, {})
})

function s5Rounds(
  count: number,
  baseAtMs: number,
  salt: number
): TokenRound[] {
  const rounds: TokenRound[] = []
  let atMs = baseAtMs
  for (let index = 0; index < count; index += 1) {
    if (index > 0) atMs += (index % 4 === 0 ? 11 : 3) * 1000
    const input = 200 + salt * 17 + index * 5
    const cacheRead = index % 6 === 0 ? 0 : 12_000 + index * 13 + salt * 31
    const cacheWrite = 10 + (index % 3)
    rounds.push({
      atMs,
      input,
      cacheRead,
      cacheWrite,
      context: input + cacheRead + cacheWrite,
      output: 30 + ((index * 7 + salt) % 17),
      ...(index > 0 && index % 13 === 0 ? { cacheMiss: true } : {})
    })
  }
  return rounds
}

function s5Series(rounds: TokenRound[]): {
  rounds: TokenRound[]
  total: number
  medianContext: number
  peakContext: number
  peakRound: number
  lastContext: number
  missCount: number
} {
  return {
    rounds: rounds.map((round) => ({ ...round })),
    total: rounds.length,
    medianContext: 15_000,
    peakContext: 21_000,
    peakRound: 7,
    lastContext: rounds[rounds.length - 1]?.context ?? 0,
    missCount: rounds.filter((round) => round.cacheMiss === true).length
  }
}

function s5RealisticFixture() {
  const baseNow = Date.UTC(2026, 11, 20, 12, 0, 0)
  const avatarPayload = 'A'.repeat(14_000)
  const avatars = Array.from(
    { length: 7 },
    (_, index) =>
      `data:image/png;base64,${Buffer.from(`png-s5-${index}`).toString('base64')}${avatarPayload}`
  )
  const bots = Array.from({ length: 13 }, (_, index) => {
    const id = `bot-${String(index + 1).padStart(2, '0')}`
    return {
      id,
      folder: `/repo/bots/${id}`,
      name: `Bot S5 ${String(index + 1).padStart(2, '0')}`,
      roleLabel: `Papel ${index + 1} com resumo curto`,
      fullRoleLabel: `Papel completo do bot ${index + 1} para tooltip com texto adicional`,
      agent: index % 2 === 0 ? 'opencode' : 'antigravity',
      modelLabel: `provider/model-${index + 1}`,
      avatar:
        index < 7
          ? { kind: 'data', src: avatars[index] }
          : { kind: 'fallback', src: null },
      accentHex: `#${(0x102030 + index * 0x010203).toString(16).slice(-6)}`,
      liveState: index % 3 === 0 ? 'working' : 'idle',
      activeChatsCount: index % 2,
      activeWorkers: [] as unknown[],
      openItemsCount: (index % 4) + 1,
      needsYouCount: index === 0 ? 1 : 0,
      hostId: index < 9 ? 'local' : `runtime:remote-${index}`,
      hostKind: index < 9 ? 'local' : 'ssh',
      ...(index >= 9 ? { hostDetail: `host-remoto-${index}` } : {}),
      ...(index >= 9 ? { hostEnvironment: `env-${index}` } : {})
    }
  })
  bots[0].chatRounds = s5Series(s5Rounds(20, baseNow, 1))
  bots[0].recentNonHomeChat = {
    sessionId: 'ses-recent-1',
    chatId: 'ses-recent-1',
    roundsCount: 12,
    status: 'recent',
    isActive: false,
    rounds: s5Series(s5Rounds(12, baseNow + 5_000_000, 2))
  }
  bots[0].activeWorkers = [
    {
      dispatchId: 'ctx_s5_worker_0',
      taskId: 'task-s5-0',
      parentBotId: bots[0].id,
      parentBotName: bots[0].name,
      agent: 'opencode',
      agentIconSrc: null,
      modelLabel: bots[0].modelLabel,
      host: 'Local',
      workspaceLabel: 'wt-s5-0',
      state: 'working',
      startedAtMs: baseNow,
      title: 'Título curto do worker 0',
      fullTitle: 'Título curto do worker 0',
      prompt: 'Prompt curto do worker 0',
      fullPrompt: 'Prompt curto do worker 0',
      rounds: s5Series(s5Rounds(10, baseNow + 8_000_000, 3)),
      usage: { rounds: s5Series(s5Rounds(8, baseNow + 9_000_000, 4)) }
    }
  ]
  bots[1].chatRounds = s5Series(s5Rounds(16, baseNow + 1_000_000, 5))
  bots[1].activeWorkers = [
    {
      dispatchId: 'ctx_s5_worker_1',
      taskId: 'task-s5-1',
      parentBotId: bots[1].id,
      parentBotName: bots[1].name,
      agent: 'antigravity',
      agentIconSrc: null,
      modelLabel: bots[1].modelLabel,
      host: 'Local',
      workspaceLabel: 'wt-s5-1',
      state: 'working',
      startedAtMs: baseNow + 1_000,
      title: 'Título curto do worker 1',
      fullTitle: 'Título integral divergente do worker 1',
      prompt: 'Prompt curto do worker 1',
      fullPrompt: 'Prompt integral divergente do worker 1',
      rounds: s5Series(s5Rounds(6, baseNow + 10_000_000, 6))
    }
  ]
  bots[0].latestChat = {
    sessionId: 'ses-home-0',
    chatId: 'ses-home-0',
    title: 'Home',
    isHome: true
  }
  bots[0].telemetryChat = {
    sessionId: 'ses-home-0',
    chatId: 'ses-home-0',
    title: 'Home',
    isHome: true
  }
  bots[1].latestChat = {
    sessionId: 'ses-home-1',
    chatId: 'ses-home-1',
    title: 'Home 1',
    isHome: true
  }
  bots[1].telemetryChat = {
    sessionId: 'ses-old-1',
    chatId: 'ses-old-1',
    title: 'Chat antigo 1',
    isHome: false
  }

  const sessionBots: Record<string, Record<string, unknown>> = {}
  for (let index = 0; index < 128; index += 1) {
    const bot = bots[index % bots.length]
    const sessionId = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
    sessionBots[sessionId] = {
      botId: bot.id,
      botName: bot.name,
      accentHex: bot.accentHex,
      lastSeenAtMs: baseNow - index * 1_000
    }
  }
  const firstSessionFor = (botId: string): string =>
    Object.keys(sessionBots).find((key) => sessionBots[key].botId === botId) ?? ''
  const firstSessionId = Object.keys(sessionBots)[0]

  const activityFeed = Array.from({ length: 25 }, (_, index) => {
    const prefix = `Detalhe completo do evento ${index} `
    return {
      id: `ev-s5-${index}`,
      category: index % 2 === 0 ? 'workers' : 'handoffs',
      kind: index % 2 === 0 ? 'worker_start' : 'handoff',
      timestampMs: baseNow - index * 1_500,
      timeBrt: '12:00:00',
      dateBrt: '20/12/2026',
      actorLabel: bots[index % bots.length].name,
      targetLabel: `Alvo ${index}`,
      summary: `Resumo factual do evento ${index}`,
      detailText: `${prefix}${'x'.repeat(Math.max(0, 600 - prefix.length))}`,
      ...(index === 0 ? { itemNumber: 1, itemOwnerBotId: bots[0].id } : {})
    }
  })

  const items = Array.from({ length: 12 }, (_, index) => {
    const owner = bots[index % bots.length]
    const nextStepLabel = `Próximo passo curto do item ${index + 1}`
    return {
      number: index + 1,
      title: `Entrega S5 ${index + 1}`,
      ownerBotId: owner.id,
      ownerBotName: owner.name,
      currentStage: 'autor',
      nextStepLabel,
      status: index % 3 === 0 ? 'needs-you' : 'in-progress',
      progressPct: 50,
      linkedDispatches: [] as string[],
      updatedAtMs: baseNow - index * 1_000,
      ...(index < 5
        ? {
            description: `Descrição resumida do item ${index + 1}`,
            waitText: `Aguardando resumo ${index + 1}`,
            fullDescription: `Descrição completa do item ${index + 1} ${'d'.repeat(1_800)}`,
            fullDoneMeans: `Critério completo do item ${index + 1} ${'c'.repeat(1_000)}`,
            fullWaitText: `Aguardando texto integral do item ${index + 1} ${'w'.repeat(400)}`,
            fullNextStepLabel:
              index < 3 ? nextStepLabel : `${nextStepLabel} com detalhe integral adicional`,
            timelineNodes: Array.from({ length: 8 }, (__, nodeIndex) => ({
              id: `node-${index}-${nodeIndex}`,
              kind: nodeIndex === 0 ? 'item' : 'worker',
              label: `Etapa ${nodeIndex} do item ${index + 1}`,
              detail: `Detalhe da etapa ${nodeIndex} ${'t'.repeat(260)}`,
              status: 'completed',
              timeBrt: '12:00:00'
            }))
          }
        : {})
    }
  })
  items[0].usage = {
    principal: {
      chatId: firstSessionId,
      rounds: JSON.parse(JSON.stringify(bots[0].chatRounds))
    },
    dispatches: {
      ctx_s5_dispatch_1: {
        dispatchId: 'ctx_s5_dispatch_1',
        rounds: s5Series(s5Rounds(12, baseNow + 12_000_000, 7))
      }
    },
    delegatedSessions: [
      {
        sessionId: 'ses-deleg-1',
        messageId: 'msg_s5_1',
        rounds: s5Series(s5Rounds(10, baseNow + 13_000_000, 8))
      }
    ]
  }
  items[1].usage = {
    principal: {
      chatId: 'ses-diferente',
      rounds: s5Series(s5Rounds(14, baseNow + 14_000_000, 99))
    }
  }
  items[2].usage = {
    principal: {
      chatId: firstSessionFor(bots[1].id),
      rounds: JSON.parse(JSON.stringify(bots[1].chatRounds))
    }
  }

  const snapshot = {
    generatedAtMs: baseNow,
    revision: 7,
    bots,
    sessionBots,
    items,
    edges: [],
    summary: {
      needsYou: 4,
      inProgress: 8,
      waiting: 0,
      activeWorkersLocal: 2,
      activeWorkersSsh: 0
    },
    warnings: [],
    activityFeed
  }
  return { snapshot, avatars, sessionBotsCount: Object.keys(sessionBots).length }
}

test('S5: extractWireSnapshotAndColdStores reduz snapshot realista (~190-200 KiB) para <70 KiB e mantém round-trip', () => {
  const { snapshot, avatars, sessionBotsCount } = s5RealisticFixture()
  const originalJson = JSON.stringify(snapshot)
  const originalBytes = Buffer.byteLength(originalJson, 'utf8')
  assert.ok(
    originalBytes >= 190 * 1024 && originalBytes <= 210 * 1024,
    `fixture deveria ter ~190-200 KiB, obtido ${originalBytes}`
  )
  const stores = extractWireSnapshotAndColdStores(
    snapshot as unknown as TelemetrySnapshot
  )
  const wire = stores.wireSnapshot as unknown as Record<string, unknown>
  const wireJson = JSON.stringify(stores.wireSnapshot)
  const wireBytes = Buffer.byteLength(wireJson, 'utf8')
  assert.ok(wireBytes < 70 * 1024, `wire deveria ficar <70 KiB, obtido ${wireBytes}`)
  const reduction = (originalBytes - wireBytes) / originalBytes
  console.log(
    `# S5 bytes: antes=${originalBytes} depois=${wireBytes} reducao=${(reduction * 100).toFixed(1)}%`
  )
  assert.ok(
    reduction >= 0.65,
    `redução esperada >=65%, obtida ${(reduction * 100).toFixed(1)}%`
  )
  assert.equal(JSON.stringify(snapshot), originalJson, 'snapshot original não pode ser mutado')

  assert.equal(wire.assetsVersion, stores.botAssets.assetsVersion)
  assert.equal(
    extractWireSnapshotAndColdStores(snapshot as unknown as TelemetrySnapshot).botAssets
      .assetsVersion,
    stores.botAssets.assetsVersion,
    'assetsVersion deve ser determinístico'
  )
  const assets = stores.botAssets.bots['bot-01']
  assert.equal(assets?.avatar, avatars[0])
  assert.equal(assets?.roleLabel, 'Papel 1 com resumo curto')
  assert.equal(assets?.fullRoleLabel, 'Papel completo do bot 1 para tooltip com texto adicional')
  assert.equal(assets?.folder, '/repo/bots/bot-01')
  assert.equal(assets?.hostDetail, undefined)
  const remoteAssets = stores.botAssets.bots['bot-10']
  assert.equal(remoteAssets?.hostDetail, 'host-remoto-9')
  assert.equal(remoteAssets?.hostEnvironment, 'env-9')
  const compactSessions = stores.botAssets.sessionBots
  assert.ok(compactSessions && 'botIds' in compactSessions)
  assert.equal(compactSessions.botIds.length, 13)
  assert.equal(Object.keys(compactSessions.sessions).length, sessionBotsCount)
  assert.equal('sessionBots' in wire, false)
  assert.equal(wireJson.includes('data:image'), false)
  assert.equal(wireJson.includes('"detailText"'), false)

  const wireBots = wire.bots as Array<Record<string, unknown>>
  assert.equal('avatar' in wireBots[0], false)
  assert.equal('roleLabel' in wireBots[0], false)
  assert.equal('folder' in wireBots[0], false)
  assert.equal(wireBots[0].telemetryChat, undefined)
  assert.equal(wireBots[0].telemetryChatSameAsLatest, true)
  assert.ok(wireBots[1].telemetryChat)
  assert.equal(wireBots[1].telemetryChatSameAsLatest, undefined)
  const worker0 = (wireBots[0].activeWorkers as Array<Record<string, unknown>>)[0]
  const worker1 = (wireBots[1].activeWorkers as Array<Record<string, unknown>>)[0]
  assert.equal('fullPrompt' in worker0, false)
  assert.equal('fullTitle' in worker0, false)
  assert.equal(worker1.fullPrompt, 'Prompt integral divergente do worker 1')
  assert.equal(worker1.fullTitle, 'Título integral divergente do worker 1')

  assert.equal(stores.activityDetailsById.size, 25)
  const wireFeed = wire.activityFeed as Array<Record<string, unknown>>
  assert.equal(
    wireFeed.every((event) => event.detailText === undefined && event.hasDetail === true),
    true
  )
  const wireItems = wire.items as Array<Record<string, unknown>>
  assert.equal(wireItems[0].fullDescription, undefined)
  assert.equal(wireItems[0].timelineNodes, undefined)
  assert.equal(wireItems[0].hasDetails, true)
  assert.equal('fullNextStepLabel' in wireItems[3], false)
  assert.ok(stores.itemDetailsByUid.size >= 5)
  const item0Key = itemCompositeKey(
    snapshot.items[0] as unknown as Parameters<typeof itemCompositeKey>[0],
    snapshot.bots as unknown as Parameters<typeof itemCompositeKey>[1]
  )
  const item0Details = stores.itemDetailsByUid.get(item0Key)
  assert.ok(item0Details)
  assert.equal(item0Details.fullNextStepLabel, undefined)
  assert.ok(item0Details.fullDescription?.includes('Descrição completa do item 1'))
  assert.equal(item0Details.timelineNodes?.length, 8)
  const item3Key = itemCompositeKey(
    snapshot.items[3] as unknown as Parameters<typeof itemCompositeKey>[0],
    snapshot.bots as unknown as Parameters<typeof itemCompositeKey>[1]
  )
  assert.ok(stores.itemDetailsByUid.get(item3Key)?.fullNextStepLabel?.includes('detalhe integral'))

  const usage0 = wireItems[0].usage as Record<string, unknown>
  assert.equal('rounds' in (usage0.principal as Record<string, unknown>), false)
  assert.equal(usage0.principalRoundsFromBotId, 'bot-01')
  const usage1 = wireItems[1].usage as Record<string, unknown>
  const principal1 = usage1.principal as Record<string, unknown>
  assert.ok(Array.isArray((principal1.rounds as Record<string, unknown>).roundsTuples))
  assert.equal(usage1.principalRoundsFromBotId, undefined)
  const usage2 = wireItems[2].usage as Record<string, unknown>
  assert.equal(usage2.principalRoundsFromBotId, 'bot-02')

  const rehydrated = rehydrateCompactSnapshot(stores.wireSnapshot, stores.botAssets)
  for (const event of rehydrated.activityFeed ?? []) {
    if (event.hasDetail) event.detailText = stores.activityDetailsById.get(event.id)
  }
  for (const item of rehydrated.items) {
    const details = stores.itemDetailsByUid.get(itemCompositeKey(item, rehydrated.bots))
    if (!details) continue
    if (details.fullDoneMeans !== undefined) item.fullDoneMeans = details.fullDoneMeans
    if (details.fullDescription !== undefined) item.fullDescription = details.fullDescription
    if (details.fullNextStepLabel !== undefined) {
      item.fullNextStepLabel = details.fullNextStepLabel
    }
    if (details.fullWaitText !== undefined) item.fullWaitText = details.fullWaitText
    if (details.timelineNodes !== undefined) item.timelineNodes = details.timelineNodes
  }
  const expected = JSON.parse(originalJson) as Record<string, unknown>
  const actual = JSON.parse(JSON.stringify(rehydrated)) as Record<string, unknown>
  delete actual.assetsVersion
  for (const bot of actual.bots as Array<Record<string, unknown>>) {
    delete bot.telemetryChatSameAsLatest
  }
  for (const event of (actual.activityFeed ?? []) as Array<Record<string, unknown>>) {
    delete event.hasDetail
  }
  for (const [index, item] of (actual.items as Array<Record<string, unknown>>).entries()) {
    delete item.hasDetails
    const expectedItem = (expected.items as Array<Record<string, unknown>>)[index]
    if (
      expectedItem &&
      !('fullNextStepLabel' in expectedItem) &&
      item.fullNextStepLabel === item.nextStepLabel
    ) {
      delete item.fullNextStepLabel
    }
  }
  const sessionProjection = (value: unknown): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(value as Record<string, Record<string, unknown>>).map(([key, ref]) => [
        key,
        { botId: ref.botId, botName: ref.botName, accentHex: ref.accentHex }
      ])
    )
  expected.sessionBots = sessionProjection(expected.sessionBots)
  actual.sessionBots = sessionProjection(actual.sessionBots)
  assert.deepEqual(actual, expected)
})

test('S5 negativos: principal divergente não deduplica, telemetryChat diferente não some e lookups ausentes retornam ok=false', () => {
  const botRounds = s5Series(s5Rounds(5, 1_700_000_000_000, 11))
  const otherRounds = s5Series(s5Rounds(5, 1_700_000_000_000, 12))
  const snapshot = {
    generatedAtMs: 1_700_000_000_000,
    revision: 1,
    bots: [
      {
        id: 'bot-neg',
        folder: '/repo/bot-neg',
        name: 'Bot Negativo',
        roleLabel: 'Dev',
        agent: 'opencode',
        modelLabel: 'm',
        avatar: { kind: 'fallback', src: null },
        accentHex: '#123456',
        liveState: 'idle',
        activeChatsCount: 0,
        activeWorkers: [],
        openItemsCount: 0,
        needsYouCount: 0,
        latestChat: { sessionId: 'ses-latest', isHome: true, title: 'Home' },
        telemetryChat: { sessionId: 'ses-outro', isHome: false, title: 'Outro' },
        chatRounds: botRounds
      }
    ],
    sessionBots: {
      'ses-latest': { botId: 'bot-neg', botName: 'Bot Negativo', accentHex: '#123456' }
    },
    items: [
      {
        number: 1,
        title: 'Item divergente',
        ownerBotId: 'bot-neg',
        ownerBotName: 'Bot Negativo',
        currentStage: 'autor',
        nextStepLabel: 'Aguardando',
        status: 'in-progress',
        progressPct: 10,
        linkedDispatches: [],
        updatedAtMs: 1_700_000_000_000,
        usage: {
          principal: { chatId: 'ses-outro', rounds: otherRounds }
        }
      }
    ],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
  const stores = extractWireSnapshotAndColdStores(snapshot as unknown as TelemetrySnapshot)
  const wire = stores.wireSnapshot as unknown as Record<string, unknown>
  const wireBot = (wire.bots as Array<Record<string, unknown>>)[0]
  assert.deepEqual(wireBot.telemetryChat, {
    sessionId: 'ses-outro',
    isHome: false,
    title: 'Outro'
  })
  assert.equal(wireBot.telemetryChatSameAsLatest, undefined)
  const wireItem = (wire.items as Array<Record<string, unknown>>)[0]
  const usage = wireItem.usage as Record<string, unknown>
  assert.equal(usage.principalRoundsFromBotId, undefined)
  const principal = usage.principal as Record<string, unknown>
  assert.ok(Array.isArray((principal.rounds as Record<string, unknown>).roundsTuples))

  const rehydrated = rehydrateCompactSnapshot(stores.wireSnapshot, stores.botAssets)
  assert.deepEqual(rehydrated.items[0]?.usage?.principal?.rounds?.rounds, otherRounds.rounds)
  assert.deepEqual(rehydrated.bots[0]?.chatRounds?.rounds, botRounds.rounds)

  assert.deepEqual(
    readActivityDetailResponse({ id: 'nao-existe' }, stores.activityDetailsById),
    { ok: false, id: 'nao-existe', detailText: '' }
  )
  assert.deepEqual(
    readItemDetailsResponse({ itemUid: 'nao-existe' }, stores.itemDetailsByUid),
    { ok: false, itemUid: 'nao-existe' }
  )
  assert.equal(readActivityDetailResponse(null, stores.activityDetailsById).ok, false)
  assert.equal(readItemDetailsResponse(undefined, stores.itemDetailsByUid).ok, false)
})