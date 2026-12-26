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
