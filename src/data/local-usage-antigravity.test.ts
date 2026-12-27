import { appendFileSync } from 'node:fs'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import {
  clearLocalUsageCaches,
  getCachedAntigravityTranscriptPath,
  readLocalUsage,
  resolveAntigravityTranscriptPath
} from './local-usage'
import { createFixture, t } from './local-usage-test-helpers'

function agHandleEntry(nativeId: string, mintedAtFence: number) {
  return {
    linkId: `ag-link-${mintedAtFence}-${nativeId}`,
    handle: { transport: 'acp', agent: 'antigravity', nativeId },
    mintedAtFence,
    origin: 'created'
  }
}

function plannerRound(
  atMs: number,
  input: number,
  cacheRead: number,
  output: number,
  model = 'gemini-4-neon-high'
) {
  return {
    step_index: 1,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    status: 'DONE',
    created_at: new Date(atMs).toISOString(),
    model,
    input_tokens: input,
    cache_read_tokens: cacheRead,
    output_tokens: output
  }
}

const AG_NATIVE = '5b977d3c-3fbc-41e3-8ae2-fe3d7f504272'

test('antigravity: transcript local soma ctx=input+cache_read, totais ↑/↻/↓, cache miss e disponibilidade', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    fx.insertDomainRecord('chat-ag', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(AG_NATIVE, 7)]
    })
    fx.insertAntigravityTranscript('5e4e97750d4d6b84ff939c6d5b747b80', AG_NATIVE, [
      JSON.stringify({
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: new Date(t(10, 0)).toISOString(),
        content: 'quais itens estão pendentes?'
      }),
      plannerRound(t(10, 0), 27_251, 0, 621),
      plannerRound(t(10, 1), 3_148, 27_252, 317),
      plannerRound(t(10, 2), 90_000, 1_000, 200),
      plannerRound(t(10, 3), 600, 90_000, 250),
      '{broken'
    ])

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.sessionModels?.['chat-ag'], {
      provider: 'antigravity',
      model: 'gemini-4-neon'
    })
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag'], true)
    assert.deepEqual(usage.chatTokens['chat-ag'], {
      input: 120_999,
      output: 1_388,
      cacheRead: 118_252,
      cacheWrite: 0,
      reasoning: 0
    })
    const series = usage.chatRounds['chat-ag']
    assert.ok(series)
    assert.equal(series?.total, 4)
    assert.deepEqual(
      series?.rounds.map((round) => round.context),
      [27_251, 30_400, 91_000, 90_600]
    )
    assert.equal(series?.rounds[1]?.input, 3_148)
    assert.equal(series?.rounds[1]?.cacheRead, 27_252)
    assert.equal(series?.rounds[1]?.context, 3_148 + 27_252)
    assert.equal(series?.rounds[1]?.output, 317)
    assert.equal(series?.lastContext, 90_600)
    assert.equal(series?.medianContext, 60_500)
    assert.equal(series?.peakContext, 91_000)
    assert.equal(series?.peakRound, 3)
    assert.equal(series?.missCount, 1)
    assert.equal(series?.rounds[2]?.cacheMiss, true)
    assert.equal(series?.rounds[1]?.cacheMiss, undefined)
  } finally {
    fx.cleanup()
  }
})

test('antigravity: /clear respeita providerContextBoundary (Home limpo) e ausência de transcript cai em indisponível', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    const clearedAt = t(11, 0)
    fx.insertDomainRecord('chat-ag-clear', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(AG_NATIVE, 6)],
      providerContextBoundary: { operationId: 'clear-ag', afterFence: 5, clearedAt }
    })
    fx.insertAntigravityTranscript('hash-clear', AG_NATIVE, [
      plannerRound(t(9, 0), 40_000, 0, 500),
      plannerRound(t(10, 0), 2_000, 38_000, 300)
    ])

    const postNative = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    fx.insertDomainRecord('chat-ag-post', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-hydrogen' },
      providerHandleChain: [agHandleEntry(postNative, 8)],
      providerContextBoundary: { operationId: 'clear-ag-2', afterFence: 7, clearedAt: t(10, 30) }
    })
    fx.insertAntigravityTranscript('hash-post', postNative, [
      plannerRound(t(10, 0), 50_000, 0, 500),
      plannerRound(t(10, 40), 1_000, 49_000, 200),
      plannerRound(t(10, 50), 700, 50_000, 150)
    ])

    const missingNative = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    fx.insertDomainRecord('chat-ag-missing', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(missingNative, 9)]
    })

    // Pós-clear sem handle novo, mas com transcript pré-boundary legível: fonte disponível, 0 rodadas.
    const preOnlyNative = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    fx.insertDomainRecord('chat-ag-preonly', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(preOnlyNative, 10)],
      providerContextBoundary: { operationId: 'clear-ag-3', afterFence: 10, clearedAt: t(11, 30) }
    })
    fx.insertAntigravityTranscript('hash-preonly', preOnlyNative, [
      plannerRound(t(9, 0), 30_000, 0, 300)
    ])

    const usage = await readLocalUsage(fx.options(now))
    // Sessão pós-boundary sem rodadas válidas: Home limpo explícito (0 rodadas/0 ctx).
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-clear'], true)
    assert.equal(usage.chatTokens['chat-ag-clear'], undefined)
    assert.deepEqual(usage.chatRounds['chat-ag-clear'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: clearedAt
    })
    // Só as rodadas posteriores ao clearedAt entram no card (sem herdar nada do pré-clear).
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-post'], true)
    assert.equal(usage.chatRounds['chat-ag-post']?.total, 2)
    assert.equal(usage.chatRounds['chat-ag-post']?.clean, undefined)
    assert.equal(usage.chatRounds['chat-ag-post']?.contextBoundary, true)
    assert.equal(usage.chatRounds['chat-ag-post']?.clearedAtMs, t(10, 30))
    assert.deepEqual(
      usage.chatRounds['chat-ag-post']?.rounds.map((round) => round.context),
      [50_000, 50_700]
    )
    assert.deepEqual(usage.chatTokens['chat-ag-post'], {
      input: 1_700,
      output: 350,
      cacheRead: 99_000,
      cacheWrite: 0,
      reasoning: 0
    })
    // Sem transcript.jsonl e sem boundary: única condição para "sem telemetria local".
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-missing'], false)
    assert.equal(usage.chatTokens['chat-ag-missing'], undefined)
    assert.equal(usage.chatRounds['chat-ag-missing'], undefined)
    // Boundary com handle antigo no preBoundary e transcript existente: Home limpo, 0 rodadas.
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-preonly'], true)
    assert.deepEqual(usage.chatRounds['chat-ag-preonly'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: t(11, 30)
    })
  } finally {
    fx.cleanup()
  }
})

test('antigravity: recorte por janela em worker e chat principal filtra created_at (UTC) sem falsos positivos', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    const workerNative = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const creatorNative = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    fx.insertDomainRecord('chat-ag-worker', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(workerNative, 1)]
    })
    fx.insertAntigravityTranscript('hash-worker', workerNative, [
      plannerRound(t(10, 0), 9_000, 0, 90),
      plannerRound(t(10, 10), 100, 10_000, 10),
      plannerRound(t(10, 20), 200, 20_000, 20),
      plannerRound(t(11, 0), 300, 30_000, 30)
    ])
    fx.insertDomainRecord('chat-ag-creator', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(creatorNative, 2)]
    })
    fx.insertAntigravityTranscript('hash-creator', creatorNative, [
      plannerRound(t(10, 0), 5_000, 0, 50),
      plannerRound(t(10, 20), 400, 40_000, 40),
      plannerRound(t(10, 40), 500, 50_000, 50),
      plannerRound(t(11, 0), 6_000, 0, 60)
    ])
    fx.insertItem({
      uid: 'item-ag-1',
      number: 1,
      ownerBotId: 'bot-ag',
      chatId: 'chat-ag-worker',
      status: 'done',
      createdAt: t(10, 15),
      closedAt: t(10, 50)
    })
    fx.insertContext({
      id: 'ctx-ag-1',
      assignee: 'chat-ag-worker',
      creator: 'chat-ag-creator',
      dispatchedAt: new Date(t(10, 5)).toISOString(),
      completedAt: new Date(t(10, 25)).toISOString(),
      originRef: 'bot-item:item-ag-1'
    })
    fx.insertContext({
      id: 'ctx-ag-2',
      assignee: 'chat-ag-worker',
      creator: 'chat-ag-creator',
      dispatchedAt: new Date(t(10, 30)).toISOString(),
      completedAt: new Date(t(10, 55)).toISOString(),
      originRef: 'bot-item:item-ag-1'
    })

    const usage = await readLocalUsage(fx.options(now))
    const first = usage.dispatches['ctx-ag-1']
    assert.deepEqual(
      first?.rounds?.rounds.map((round) => round.context),
      [10_100, 20_200]
    )
    assert.equal(first?.rounds?.total, 2)
    assert.deepEqual(first?.tokens, {
      input: 300,
      output: 30,
      cacheRead: 30_000,
      cacheWrite: 0,
      reasoning: 0
    })
    const second = usage.dispatches['ctx-ag-2']
    assert.deepEqual(
      second?.rounds?.rounds.map((round) => round.context),
      [30_300]
    )
    assert.equal(second?.rounds?.total, 1)

    const item = usage.itemsByUid['item-ag-1']
    assert.deepEqual(item?.principal?.tokens, {
      input: 900,
      output: 90,
      cacheRead: 90_000,
      cacheWrite: 0,
      reasoning: 0
    })
    // Rodadas do chat principal Antigravity recortadas pela janela do item.
    assert.equal(item?.principal?.rounds?.total, 2)
    assert.deepEqual(
      item?.principal?.rounds?.rounds.map((round) => round.context),
      [40_400, 50_500]
    )
    assert.equal(item?.principal?.rounds?.medianContext, 45_450)
    assert.equal(item?.principal?.rounds?.peakContext, 50_500)
    assert.equal(item?.principal?.rounds?.peakRound, 2)
    assert.equal(item?.principal?.rounds?.lastContext, 50_500)
    assert.equal(item?.tokens?.input, 300 + 300 + 900)
    assert.equal(item?.tokens?.output, 30 + 30 + 90)
    assert.equal(item?.tokens?.cacheRead, 30_000 + 30_000 + 90_000)
  } finally {
    fx.cleanup()
  }
})

test('OpenCode não regride ao lado de sessões Antigravity', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    fx.insertDomainRecord('chat-oc', ['ses_oc'], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' }
    })
    fx.insertSessionTotals('ses_oc', { input: 300, output: 30, cacheRead: 700 })
    fx.insertMessage('ses_oc', t(10, 0), { input: 300, output: 30, cacheRead: 700 })
    fx.insertDomainRecord('chat-ag', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(AG_NATIVE, 1)]
    })
    fx.insertAntigravityTranscript('hash-ag', AG_NATIVE, [
      plannerRound(t(10, 0), 1_000, 9_000, 100)
    ])

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-oc'], {
      input: 300,
      output: 30,
      reasoning: 0,
      cacheRead: 700,
      cacheWrite: 0
    })
    assert.equal(usage.chatRounds['chat-oc']?.lastContext, 1_000)
    assert.equal(usage.chatTelemetryAvailable?.['chat-oc'], undefined)
    assert.deepEqual(usage.chatTokens['chat-ag'], {
      input: 1_000,
      output: 100,
      cacheRead: 9_000,
      cacheWrite: 0,
      reasoning: 0
    })
    assert.equal(usage.chatRounds['chat-ag']?.lastContext, 10_000)
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag'], true)
  } finally {
    fx.cleanup()
  }
})

test('cache incremental Antigravity: path via providerHandleChain, tail ao crescer e rebuild ao encolher', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const now = t(12, 0)
    const nativeId = 'a1b2c3d4-1111-4222-8333-444455556666'
    fx.insertDomainRecord('chat-ag-cache-168', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(nativeId, 1)]
    })
    fx.insertAntigravityTranscript('hash-cache-168', nativeId, [
      JSON.stringify({
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: new Date(t(9, 0)).toISOString()
      }),
      plannerRound(t(9, 1), 1_000, 0, 100)
    ])
    const expectedPath = path.join(
      fx.antigravitySessionsDir,
      'hash-cache-168',
      'brain',
      nativeId,
      '.system_generated',
      'logs',
      'transcript.jsonl'
    )

    const first = await readLocalUsage(fx.options(now))
    assert.equal(first.chatRounds['chat-ag-cache-168']?.total, 1)
    assert.equal(getCachedAntigravityTranscriptPath('chat-ag-cache-168'), expectedPath)

    const unchanged = await readLocalUsage(fx.options(now + 1_000))
    assert.equal(unchanged.chatRounds['chat-ag-cache-168']?.total, 1)
    assert.deepEqual(
      unchanged.chatRounds['chat-ag-cache-168']?.rounds,
      first.chatRounds['chat-ag-cache-168']?.rounds
    )

    appendFileSync(
      expectedPath,
      `${JSON.stringify(plannerRound(t(9, 2), 500, 1_000, 50))}\n`,
      'utf8'
    )
    const grown = await readLocalUsage(fx.options(now + 2_000))
    assert.equal(grown.chatRounds['chat-ag-cache-168']?.total, 2)
    assert.equal(grown.chatRounds['chat-ag-cache-168']?.lastContext, 1_500)

    fx.insertAntigravityTranscript('hash-cache-168', nativeId, [
      plannerRound(t(10, 0), 700, 300, 20)
    ])
    const shrunk = await readLocalUsage(fx.options(now + 3_000))
    assert.equal(shrunk.chatRounds['chat-ag-cache-168']?.total, 1)
    assert.equal(shrunk.chatRounds['chat-ag-cache-168']?.lastContext, 1_000)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})

test('resolveAntigravityTranscriptPath resolve transcript via providerHandleChain no domain db', async () => {
  clearLocalUsageCaches()
  const fx = createFixture()
  try {
    const now = t(12, 0)
    const nativeId = 'b2c3d4e5-2222-4333-8444-555566667777'
    fx.insertDomainRecord('chat-ag-resolve-168', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [agHandleEntry(nativeId, 2)]
    })
    fx.insertAntigravityTranscript('hash-resolve-168', nativeId, [
      plannerRound(t(9, 1), 1_000, 0, 100)
    ])
    const expectedPath = path.join(
      fx.antigravitySessionsDir,
      'hash-resolve-168',
      'brain',
      nativeId,
      '.system_generated',
      'logs',
      'transcript.jsonl'
    )
    assert.equal(getCachedAntigravityTranscriptPath('chat-ag-resolve-168'), undefined)
    const resolved = await resolveAntigravityTranscriptPath(
      'chat-ag-resolve-168',
      fx.options(now)
    )
    assert.equal(resolved, expectedPath)
    assert.equal(getCachedAntigravityTranscriptPath('chat-ag-resolve-168'), expectedPath)
  } finally {
    clearLocalUsageCaches()
    fx.cleanup()
  }
})
