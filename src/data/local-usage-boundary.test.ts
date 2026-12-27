import { assert, test } from 'orca/testing'
import { readLocalUsage } from './local-usage'
import { createFixture, t, handleEntry } from './local-usage-test-helpers'

test('sem providerContextBoundary mantém o comportamento atual de tokens/rodadas da chain', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    fx.insertDomainRecord('chat-noboundary', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [
        handleEntry('ses_old', 10, 'created'),
        handleEntry('ses_old', 12, 'resumed')
      ]
    })
    fx.insertSessionTotals('ses_old', { input: 900, output: 90, cacheRead: 3000 })
    fx.insertMessage('ses_old', t(9, 0), { input: 400, output: 40, cacheRead: 1000 })
    fx.insertMessage('ses_old', t(10, 0), { input: 500, output: 50, cacheRead: 2000 })

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-noboundary'], {
      input: 900,
      output: 90,
      reasoning: 0,
      cacheRead: 3000,
      cacheWrite: 0
    })
    assert.equal(usage.chatRounds['chat-noboundary']?.total, 2)
    assert.equal(usage.chatRounds['chat-noboundary']?.lastContext, 2500)
    assert.deepEqual(usage.sessionModels?.['chat-noboundary'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high'
    })
  } finally {
    fx.cleanup()
  }
})

test('providerContextBoundary sem handle pós-clear zera card imediatamente e preserva modelo vivo', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(10, 1)
    fx.insertDomainRecord('chat-home', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [
        handleEntry('ses_old', 99, 'created'),
        handleEntry('ses_old', 100, 'resumed')
      ],
      providerContextBoundary: { operationId: 'clear-op', afterFence: 100, clearedAt }
    })
    fx.insertSessionTotals('ses_old', { input: 5000, output: 500, cacheRead: 20_000 })
    fx.insertMessage('ses_old', t(8, 0), { input: 100, output: 10, cacheRead: 1000 })
    fx.insertMessage('ses_old', t(9, 0), { input: 120, output: 12, cacheRead: 1000 })

    // Handle pós-boundary já cunhado, mas sem totais/mensagens ainda: continua limpo.
    fx.insertDomainRecord('chat-home-nomsg', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' },
      providerHandleChain: [handleEntry('ses_fresh', 51, 'created')],
      providerContextBoundary: { operationId: 'clear-2', afterFence: 50, clearedAt }
    })

    // Outro chat sem boundary permanece ativo (sem regressão).
    fx.insertDomainRecord('chat-active', ['ses_active'], {
      provider: 'opencode',
      options: { model: 'opencode-go/glm-5.3', effort: 'high' }
    })
    fx.insertSessionTotals('ses_active', { input: 300, output: 30, cacheRead: 700 })
    fx.insertMessage('ses_active', t(9, 30), { input: 300, output: 30, cacheRead: 700 })

    const usage = await readLocalUsage(fx.options(now))
    assert.equal(usage.chatTokens['chat-home'], undefined)
    assert.deepEqual(usage.chatRounds['chat-home'], {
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
    assert.equal(usage.chatTelemetryAvailable?.['chat-home'], true)
    assert.deepEqual(usage.sessionModels?.['chat-home'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high'
    })
    assert.equal(usage.chatTokens['chat-home-nomsg'], undefined)
    assert.deepEqual(usage.chatRounds['chat-home-nomsg'], {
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
    assert.equal(usage.chatTelemetryAvailable?.['chat-home-nomsg'], true)
    assert.deepEqual(usage.sessionModels?.['chat-home-nomsg'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'max'
    })
    assert.deepEqual(usage.chatTokens['chat-active'], {
      input: 300,
      output: 30,
      reasoning: 0,
      cacheRead: 700,
      cacheWrite: 0
    })
    assert.equal(usage.chatRounds['chat-active']?.total, 1)
  } finally {
    fx.cleanup()
  }
})

test('múltiplos handles antes e depois do boundary: só a sessão pós-clear entra no card', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(12, 0)
    fx.insertDomainRecord('chat-multi', [], {
      provider: 'opencode',
      providerHandleChain: [
        handleEntry('ses_pre_a', 10, 'created'),
        handleEntry('ses_pre_a', 12, 'resumed'),
        handleEntry('ses_pre_b', 20, 'created'),
        handleEntry('ses_post_a', 21, 'created'),
        handleEntry('ses_post_a', 23, 'resumed')
      ],
      providerContextBoundary: { operationId: 'clear-3', afterFence: 20, clearedAt }
    })
    fx.insertSessionTotals('ses_pre_a', { input: 4000, output: 400, cacheRead: 40_000 })
    fx.insertSessionTotals('ses_pre_b', { input: 3000, output: 300, cacheRead: 30_000 })
    fx.insertSessionTotals('ses_post_a', { input: 150, output: 15, cacheRead: 600 })
    fx.insertMessage('ses_pre_a', t(9, 10), { input: 1000, output: 100, cacheRead: 10_000 })
    fx.insertMessage('ses_pre_b', t(9, 40), { input: 2000, output: 200, cacheRead: 20_000 })
    fx.insertMessage('ses_post_a', t(10, 5), { input: 100, output: 10, cacheRead: 400 })
    fx.insertMessage('ses_post_a', t(10, 6), { input: 50, output: 5, cacheRead: 200 })
    fx.enableSessionModelColumn()
    fx.setSessionModel('ses_pre_a', JSON.stringify({ id: 'modelo-antigo', providerID: 'x' }))
    fx.setSessionModel(
      'ses_post_a',
      JSON.stringify({ id: 'deepseek-v4.1-flash', providerID: 'opencode-go', variant: 'high' })
    )

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-multi'], {
      input: 150,
      output: 15,
      reasoning: 0,
      cacheRead: 600,
      cacheWrite: 0
    })
    const series = usage.chatRounds['chat-multi']
    assert.ok(series)
    assert.equal(series?.total, 2)
    assert.deepEqual(
      series?.rounds.map((round) => round.context),
      [500, 250]
    )
    assert.deepEqual(usage.sessionModels?.['chat-multi'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high',
      effortSource: 'saved'
    })
  } finally {
    fx.cleanup()
  }
})

test('sessão nativa reaproveitada após boundary conta só mensagens pós-clear', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(12, 0)
    fx.insertDomainRecord('chat-reuse', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [
        handleEntry('ses_same', 5, 'created'),
        handleEntry('ses_same', 6, 'resumed')
      ],
      providerContextBoundary: { operationId: 'clear-4', afterFence: 5, clearedAt }
    })
    fx.insertSessionTotals('ses_same', { input: 5000, output: 500, cacheRead: 20_000 })
    fx.insertMessage('ses_same', t(9, 50), { input: 4000, output: 400, cacheRead: 16_000 })
    fx.insertMessage('ses_same', t(10, 1), { input: 100, output: 10, cacheRead: 0 })
    fx.insertMessage('ses_same', t(10, 2), { input: 50, output: 5, cacheRead: 100 })

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-reuse'], {
      input: 150,
      output: 15,
      reasoning: 0,
      cacheRead: 100,
      cacheWrite: 0
    })
    const series = usage.chatRounds['chat-reuse']
    assert.equal(series?.total, 2)
    assert.deepEqual(
      series?.rounds.map((round) => round.context),
      [100, 150]
    )
    assert.deepEqual(usage.sessionModels?.['chat-reuse'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high'
    })
  } finally {
    fx.cleanup()
  }
})

test('providerContextBoundary malformado é ignorado defensivamente (mantém comportamento atual)', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    fx.insertDomainRecord('chat-badboundary', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [handleEntry('ses_ok', 7, 'created')],
      providerContextBoundary: { operationId: 'sem-fence' }
    })
    fx.insertSessionTotals('ses_ok', { input: 200, output: 20, cacheRead: 800 })
    fx.insertMessage('ses_ok', t(9, 0), { input: 200, output: 20, cacheRead: 800 })

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-badboundary'], {
      input: 200,
      output: 20,
      reasoning: 0,
      cacheRead: 800,
      cacheWrite: 0
    })
    assert.equal(usage.chatRounds['chat-badboundary']?.total, 1)
    assert.deepEqual(usage.sessionModels?.['chat-badboundary'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high'
    })
  } finally {
    fx.cleanup()
  }
})

test('providerContextBoundary zera só o Home e preserva rodadas/tokens do chat de handoff', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(11, 0)
    fx.insertDomainRecord('chat-home', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [handleEntry('ses_home_old', 10, 'created')],
      providerContextBoundary: { operationId: 'clear-home', afterFence: 10, clearedAt }
    })
    fx.insertSessionTotals('ses_home_old', { input: 900, output: 90, cacheRead: 9000 })
    fx.insertMessage('ses_home_old', t(9, 0), { input: 900, output: 90, cacheRead: 9000 })

    fx.insertDomainRecord('chat-handoff', ['ses_handoff'], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4-pro', effort: 'max' }
    })
    fx.insertSessionTotals('ses_handoff', { input: 300, output: 30, cacheRead: 700 })
    fx.insertMessage('ses_handoff', t(10, 5), { input: 100, output: 10, cacheRead: 200 })
    fx.insertMessage('ses_handoff', t(10, 6), { input: 200, output: 20, cacheRead: 500 })

    const usage = await readLocalUsage(fx.options(now))
    assert.equal(usage.chatTokens['chat-home'], undefined)
    assert.deepEqual(usage.chatRounds['chat-home'], {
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
    assert.equal(usage.chatTelemetryAvailable?.['chat-home'], true)
    assert.equal(usage.chatRounds['chat-handoff']?.total, 2)
    assert.equal(usage.chatRounds['chat-handoff']?.lastContext, 700)
    assert.equal(usage.chatRounds['chat-handoff']?.clean, undefined)
    assert.equal(usage.chatRounds['chat-handoff']?.contextBoundary, undefined)
    assert.deepEqual(usage.chatTokens['chat-handoff'], {
      input: 300,
      output: 30,
      reasoning: 0,
      cacheRead: 700,
      cacheWrite: 0
    })
  } finally {
    fx.cleanup()
  }
})

test('OpenCode: providerHandleChain vazio ou ausente é sessão virgem limpa (0 rodadas/0 contexto)', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    fx.insertDomainRecord('chat-virgin', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: []
    })
    fx.insertDomainRecord('chat-virgin-absent', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/glm-5.3' },
      providerHandleChain: undefined
    })

    const usage = await readLocalUsage(fx.options(now))
    for (const chatId of ['chat-virgin', 'chat-virgin-absent']) {
      assert.equal(usage.chatTelemetryAvailable?.[chatId], true)
      assert.equal(usage.chatTokens[chatId], undefined)
      assert.deepEqual(usage.chatRounds[chatId], {
        rounds: [],
        total: 0,
        medianContext: 0,
        peakContext: 0,
        peakRound: 0,
        lastContext: 0,
        missCount: 0,
        clean: true
      })
    }
    assert.deepEqual(usage.sessionModels?.['chat-virgin'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'high'
    })
    assert.deepEqual(usage.sessionModels?.['chat-virgin-absent'], {
      provider: 'opencode',
      model: 'opencode-go/glm-5.3'
    })
  } finally {
    fx.cleanup()
  }
})

test('OpenCode: pós-/clear sem afterFence lê clearedAt e marca Home limpa preservando o modelo', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(12, 0)
    fx.insertDomainRecord('chat-cleared', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'max' },
      providerHandleChain: [],
      providerContextBoundary: { operationId: 'clear-no-fence', clearedAt }
    })

    const usage = await readLocalUsage(fx.options(now))
    assert.equal(usage.chatTelemetryAvailable?.['chat-cleared'], true)
    assert.equal(usage.chatTokens['chat-cleared'], undefined)
    assert.deepEqual(usage.chatRounds['chat-cleared'], {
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
    assert.deepEqual(usage.sessionModels?.['chat-cleared'], {
      provider: 'opencode',
      model: 'opencode-go/deepseek-v4.1-flash',
      effort: 'max'
    })
  } finally {
    fx.cleanup()
  }
})

test('OpenCode: pós-/clear com novas rodadas mede só o pós-clear e não herda cache miss antigo', async () => {
  const fx = createFixture()
  try {
    const clearedAt = t(10, 0)
    const now = t(12, 0)
    fx.insertDomainRecord('chat-home', [], {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      providerHandleChain: [
        handleEntry('ses_old', 10, 'created'),
        handleEntry('ses_new', 11, 'created')
      ],
      providerContextBoundary: { operationId: 'clear-new-rounds', afterFence: 10, clearedAt }
    })
    // Pré-clear teria cache miss se fosse herdado (2ª rodada reenvia contexto como entrada nova).
    fx.insertSessionTotals('ses_old', { input: 90_000, output: 500, cacheRead: 20_000 })
    fx.insertMessage('ses_old', t(9, 0), { input: 300, output: 30, cacheRead: 90_000 })
    fx.insertMessage('ses_old', t(9, 30), { input: 80_000, output: 50, cacheRead: 500 })
    // Pós-clear: novas rodadas normais, sem cache miss residual.
    fx.insertSessionTotals('ses_new', { input: 300, output: 30, cacheRead: 300 })
    fx.insertMessage('ses_new', t(10, 1), { input: 100, output: 10, cacheRead: 0 })
    fx.insertMessage('ses_new', t(10, 2), { input: 200, output: 20, cacheRead: 300 })

    const usage = await readLocalUsage(fx.options(now))
    assert.deepEqual(usage.chatTokens['chat-home'], {
      input: 300,
      output: 30,
      reasoning: 0,
      cacheRead: 300,
      cacheWrite: 0
    })
    const series = usage.chatRounds['chat-home']
    assert.ok(series)
    assert.equal(series?.clean, undefined)
    assert.equal(series?.contextBoundary, true)
    assert.equal(series?.clearedAtMs, clearedAt)
    assert.equal(series?.total, 2)
    assert.equal(series?.missCount, 0)
    assert.deepEqual(
      series?.rounds.map((round) => round.context),
      [100, 500]
    )
    assert.equal(series?.rounds.some((round) => round.cacheMiss === true), false)
  } finally {
    fx.cleanup()
  }
})

test('antigravity: providerHandleChain vazio/ausente + clearedAt marca Home limpa com clearedAtMs', async () => {
  const fx = createFixture()
  try {
    const now = t(12, 0)
    const clearedEmpty = t(10, 0)
    const clearedAbsent = t(11, 0)
    fx.insertDomainRecord('chat-ag-empty', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-neon' },
      providerHandleChain: [],
      providerContextBoundary: { operationId: 'clear-empty', clearedAt: clearedEmpty }
    })
    fx.insertDomainRecord('chat-ag-absent', [], {
      provider: 'antigravity',
      options: { model: 'gemini-4-hydrogen' },
      providerHandleChain: undefined,
      providerContextBoundary: {
        operationId: 'clear-absent',
        afterFence: 4,
        clearedAt: clearedAbsent
      }
    })

    const usage = await readLocalUsage(fx.options(now))
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-empty'], true)
    assert.equal(usage.chatTokens['chat-ag-empty'], undefined)
    assert.deepEqual(usage.chatRounds['chat-ag-empty'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: clearedEmpty
    })
    assert.equal(usage.chatTelemetryAvailable?.['chat-ag-absent'], true)
    assert.equal(usage.chatTokens['chat-ag-absent'], undefined)
    assert.deepEqual(usage.chatRounds['chat-ag-absent'], {
      rounds: [],
      total: 0,
      medianContext: 0,
      peakContext: 0,
      peakRound: 0,
      lastContext: 0,
      missCount: 0,
      clean: true,
      contextBoundary: true,
      clearedAtMs: clearedAbsent
    })
    assert.deepEqual(usage.sessionModels?.['chat-ag-empty'], {
      provider: 'antigravity',
      model: 'gemini-4-neon'
    })
    assert.deepEqual(usage.sessionModels?.['chat-ag-absent'], {
      provider: 'antigravity',
      model: 'gemini-4-hydrogen'
    })
  } finally {
    fx.cleanup()
  }
})
