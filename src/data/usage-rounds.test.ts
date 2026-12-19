// Regressão dos helpers browser-safe de contexto/rodada (limite, faixas, formatação e storage).
import { assert, test } from 'orca/testing'
import type { StorageLike } from './bot-view'
import type { TokenRound, TokenRoundSeries, TokenUsageSummary } from '../types'
import {
  CONTEXT_LIMIT_OPTIONS,
  CONTEXT_LIMIT_STORAGE_KEY,
  DEFAULT_CONTEXT_LIMIT,
  DEFAULT_ROUND_BARS,
  botContextHealth,
  botTokenUsageParts,
  computeSharedChartScale,
  contextLimitLabel,
  contextPercentValue,
  contextReferenceThreshold,
  contextTier,
  contextTierLabel,
  detectCacheMissRound,
  effectiveContextCap,
  formatBotContextSummary,
  formatBotRoundTooltip,
  formatBotTokenUsage,
  formatCapLabel,
  formatContextPercent,
  formatContextSummary,
  formatRoundCount,
  formatRoundToken,
  formatRoundTooltip,
  formatSeriesSummary,
  formatTokenUsageWithCache,
  loadSavedContextLimit,
  normalizeContextLimit,
  roundNumberAt,
  saveContextLimit
} from './usage-rounds'

function memoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
    removeItem: (key) => {
      data.delete(key)
    }
  }
}

function round(overrides: Partial<TokenRound> = {}): TokenRound {
  return {
    atMs: Date.UTC(2026, 11, 18, 22, 36, 13),
    input: 370_159,
    cacheRead: 2_048,
    cacheWrite: 0,
    context: 372_207,
    output: 798,
    ...overrides
  }
}

test('contexto: limite normalizável/persistido e rótulos 1M/512k/256k', () => {
  assert.deepEqual([...CONTEXT_LIMIT_OPTIONS], [1_000_000, 512_000, 256_000])
  assert.equal(DEFAULT_CONTEXT_LIMIT, 1_000_000)
  assert.equal(normalizeContextLimit(512_000), 512_000)
  assert.equal(normalizeContextLimit('256000'), 256_000)
  assert.equal(normalizeContextLimit(123), 1_000_000)
  assert.equal(normalizeContextLimit('abc'), 1_000_000)
  assert.equal(contextLimitLabel(1_000_000), '1M')
  assert.equal(contextLimitLabel(512_000), '512k')
  assert.equal(contextLimitLabel(256_000), '256k')

  const storage = memoryStorage()
  assert.equal(loadSavedContextLimit(storage), 1_000_000)
  assert.equal(saveContextLimit(512_000, storage), true)
  assert.equal(storage.getItem(CONTEXT_LIMIT_STORAGE_KEY), '512000')
  assert.equal(loadSavedContextLimit(storage), 512_000)
  // Valor inválido persistido degrada para o default sem lançar.
  const corrupted = memoryStorage({ [CONTEXT_LIMIT_STORAGE_KEY]: 'nope' })
  assert.equal(loadSavedContextLimit(corrupted), 1_000_000)
  const broken: StorageLike = {
    getItem: () => {
      throw new Error('blocked')
    },
    setItem: () => {
      throw new Error('blocked')
    }
  }
  assert.equal(loadSavedContextLimit(broken), 1_000_000)
  assert.equal(saveContextLimit(256_000, broken), false)
  assert.equal(saveContextLimit(256_000, null), false)
})

test('faixas de contexto: <50% ok/verde, >=50% laranja, >=75% vermelho', () => {
  assert.equal(contextTier(499_999, 1_000_000), 'ok')
  assert.equal(contextTier(500_000, 1_000_000), 'warn')
  assert.equal(contextTier(749_999, 1_000_000), 'warn')
  assert.equal(contextTier(750_000, 1_000_000), 'bad')
  assert.equal(contextTier(532_913, 1_000_000), 'warn')
  assert.equal(contextTier(532_913, 512_000), 'bad')
  assert.equal(contextTier(421_448, 1_000_000), 'ok')
  assert.equal(contextTier(0, 1_000_000), 'ok')
  assert.equal(contextTier(100, 0), 'ok')
  assert.equal(contextTierLabel('ok'), 'ok')
  assert.equal(contextTierLabel('warn'), 'atenção')
  assert.equal(contextTierLabel('bad'), 'crítico')
  assert.equal(contextPercentValue(372_207, 1_000_000), 37.2207)
})

test('formatação: pill ctx, percentual, tokens com ♻ e resumo de rodadas', () => {
  assert.equal(formatContextPercent(372_207, 1_000_000), '37%')
  assert.equal(formatContextPercent(532_913, 1_000_000), '53%')
  assert.equal(formatContextPercent(532_913, 512_000), '104%')
  assert.equal(formatContextPercent(96_500, 1_000_000), '9,7%')
  assert.equal(formatContextPercent(100, 0), '—')
  assert.equal(formatRoundToken(43_962_112), '43,96M')
  assert.equal(formatRoundToken(1_000_000), '1M')
  assert.equal(formatRoundToken(372_207), '372,2k')
  assert.equal(formatContextSummary(372_207, 1_000_000), '372,2k / 1M · 37%')
  assert.equal(formatContextSummary(280_000, 512_000), '280,0k / 512k · 55%')

  const tokens: TokenUsageSummary = {
    input: 1_303_798,
    output: 62_158,
    cacheRead: 43_962_112,
    cacheWrite: 0,
    reasoning: 111_197
  }
  assert.equal(formatTokenUsageWithCache(tokens), '↑1,30M ♻43,96M ↓62,2k')
  assert.equal(
    formatTokenUsageWithCache({
      input: 362_216,
      output: 78_490,
      cacheRead: 43_286_528,
      cacheWrite: 0,
      reasoning: 113_306
    }),
    '↑362,2k ♻43,29M ↓78,5k'
  )
  assert.equal(formatRoundCount(1), '1 rodada')
  assert.equal(formatRoundCount(114), '114 rodadas')
  assert.equal(DEFAULT_ROUND_BARS, 16)

  const series: TokenRoundSeries = {
    rounds: [round(), round({ input: 10, cacheRead: 0, context: 10, output: 2 })],
    total: 184,
    medianContext: 264_588,
    peakContext: 376_081,
    peakRound: 183,
    lastContext: 372_207
  }
  assert.equal(roundNumberAt(series, 0), 183)
  assert.equal(roundNumberAt(series, 1), 184)
  const summary = formatSeriesSummary(series, 1_000_000)
  assert.ok(summary.includes('184 rodadas'))
  assert.ok(summary.includes('mediana 264,6k'))
  assert.ok(summary.includes('pico 376,1k (#183 · 38% de 1M)'))
  assert.ok(summary.includes('última 372,2k (37%)'))
  const tooltip = formatRoundTooltip(184, round(), 1_000_000, '19:36 BRT')
  assert.ok(tooltip.includes('Rodada #184 · 19:36 BRT'))
  assert.ok(tooltip.includes('♻ da rodada passada: 2,0k'))
  assert.ok(tooltip.includes('+ novo: 370,2k'))
  assert.ok(tooltip.includes('= contexto: 372,2k (37% de 1M) · ok'))
  assert.ok(tooltip.includes('↓ saída: 798'))
})

test('Opção B: teto efetivo, rótulo de teto e saúde prática (verde/amarelo/laranja)', () => {
  assert.equal(formatCapLabel(1_000_000), '1M')
  assert.equal(formatCapLabel(512_000), '512k')
  assert.equal(formatCapLabel(390_000), '390k')
  assert.equal(formatCapLabel(200_000), '200k')
  assert.equal(formatCapLabel(1_048_576), '1,05M')
  assert.equal(formatCapLabel(0), '—')

  assert.equal(effectiveContextCap(1_000_000, undefined), 1_000_000)
  assert.equal(effectiveContextCap(1_000_000, 200_000), 200_000)
  assert.equal(effectiveContextCap(256_000, 1_000_000), 256_000)
  assert.equal(effectiveContextCap(512_000, 100_000), 100_000)

  assert.equal(botContextHealth(149_999, 1_000_000), 'green')
  assert.equal(botContextHealth(150_000, 1_000_000), 'yellow')
  assert.equal(botContextHealth(249_999, 1_000_000), 'yellow')
  assert.equal(botContextHealth(250_000, 1_000_000), 'orange')
  assert.equal(botContextHealth(90_000, 150_000), 'yellow')
  assert.equal(botContextHealth(89_999, 150_000), 'green')
  assert.equal(botContextHealth(119_999, 200_000), 'green')
  assert.equal(botContextHealth(120_000, 200_000), 'yellow')
  assert.equal(botContextHealth(149_000, 200_000), 'yellow')
  assert.equal(botContextHealth(150_000, 200_000), 'orange')
  assert.equal(botContextHealth(138_000, 200_000), 'yellow')
  assert.equal(botContextHealth(0, 200_000), 'green')

  assert.equal(contextReferenceThreshold(1_000_000), 250_000)
  assert.equal(contextReferenceThreshold(512_000), 250_000)
  assert.equal(contextReferenceThreshold(256_000), 250_000)
  assert.equal(contextReferenceThreshold(200_000), 150_000)
  assert.equal(contextReferenceThreshold(100_000), 75_000)
})

test('Opção B: escala comum dos mini-gráficos (piso 260k, ~15% acima do pico, arredondada e limitada ao CTX)', () => {
  assert.equal(computeSharedChartScale([], 1_000_000), 300_000)
  assert.equal(computeSharedChartScale([54_000, 129_434, 127_448], 1_000_000), 300_000)
  assert.equal(computeSharedChartScale([54_000, 129_434, 333_394], 1_000_000), 390_000)
  assert.equal(computeSharedChartScale([317_399], 1_000_000), 370_000)
  assert.equal(computeSharedChartScale([54_000, 333_394], 512_000), 390_000)
  assert.equal(computeSharedChartScale([54_000, 333_394], 256_000), 256_000)
  assert.equal(computeSharedChartScale([500_000], 1_000_000), 580_000)
})

test('Opção B: pílula de tokens com separadores e resumo de contexto pelo teto efetivo', () => {
  const tokens: TokenUsageSummary = {
    input: 302_006,
    output: 24_985,
    cacheRead: 5_273_474,
    cacheWrite: 0,
    reasoning: 12_782
  }
  assert.equal(formatBotTokenUsage(tokens), '↑ 302,0k · ↻ 5,27M · ↓ 25,0k')
  assert.deepEqual(botTokenUsageParts(tokens), {
    up: '302,0k',
    cache: '5,27M',
    down: '25,0k'
  })
  assert.equal(formatBotContextSummary(138_000, 200_000), '138,0k / 200k · 69%')
  assert.equal(formatBotContextSummary(333_394, 1_000_000), '333,4k / 1M · 33%')
  assert.equal(formatBotContextSummary(54_022, 1_000_000), '54,0k / 1M · 5,4%')
})

test('Opção B: cache miss real só em rodada > 1 com queda brusca de cache e contexto reenviado; 1ª rodada nunca', () => {
  const first = { input: 35_608, cacheRead: 1_792, context: 37_400 }
  const second = { input: 35_372, cacheRead: 10_240, context: 45_612 }
  assert.equal(detectCacheMissRound(first, undefined, 1), false)
  assert.equal(detectCacheMissRound(first, { input: 0, cacheRead: 5000, context: 5000 }, 1, true), false)
  // Genesys #2: cache até subiu (1.792 -> 10.240) e não havia cache relevante antes; não é miss.
  assert.equal(detectCacheMissRound(second, first, 2, false), false)

  const healthyPrev = { input: 458, cacheRead: 88_704, context: 89_162 }
  const weblabMiss = { input: 101_552, cacheRead: 1_792, context: 103_344 }
  assert.equal(detectCacheMissRound(weblabMiss, healthyPrev, 23, false), true)

  const missPrev = { input: 314_649, cacheRead: 1_792, context: 316_441 }
  const consecutiveMiss = { input: 305_111, cacheRead: 12_288, context: 317_399 }
  assert.equal(detectCacheMissRound(missPrev, healthyPrev, 93, false), true)
  assert.equal(detectCacheMissRound(consecutiveMiss, missPrev, 94, true), true)
  assert.equal(detectCacheMissRound(consecutiveMiss, missPrev, 94, false), false)

  const normal = { input: 2_000, cacheRead: 130_000, context: 132_000 }
  assert.equal(detectCacheMissRound(normal, healthyPrev, 24, false), false)
  // Queda parcial (<75%) não conta como cache miss.
  assert.equal(
    detectCacheMissRound({ input: 70_000, cacheRead: 30_000, context: 100_000 }, { input: 100, cacheRead: 100_000, context: 100_100 }, 25, false),
    false
  )
})

test('Opção B: tooltip da barra informa rodada, BRT, contexto/teto, cache, novo e explicação de 1ª rodada/miss', () => {
  const firstTooltip = formatBotRoundTooltip(
    'Genesys-Cloud',
    1,
    { input: 35_608, cacheRead: 1_792, cacheWrite: 0, context: 37_400, output: 24 },
    1_000_000,
    { firstTurn: true, timeText: '17/12 20:47 BRT' }
  )
  assert.ok(firstTooltip.includes('Genesys-Cloud · Rodada #1 · 17/12 20:47 BRT'))
  assert.ok(firstTooltip.includes('Contexto: 37,4k (3,7% de 1M)'))
  assert.ok(firstTooltip.includes('Cache reaproveitado: 1,8k'))
  assert.ok(firstTooltip.includes('Novo: 35,6k'))
  assert.ok(firstTooltip.includes('Saída: 24'))
  assert.ok(firstTooltip.includes('1ª rodada da sessão (normal não ter cache ainda).'))
  assert.equal(firstTooltip.includes('Cache miss:'), false)

  const missTooltip = formatBotRoundTooltip(
    'WebLab-3D',
    23,
    { input: 101_552, cacheRead: 1_792, cacheWrite: 0, context: 103_344, output: 97 },
    200_000,
    { cacheMiss: true, timeText: '15/12 13:25 BRT' }
  )
  assert.ok(missTooltip.includes('Contexto: 103,3k (52% de 200k)'))
  assert.ok(missTooltip.includes('⚠ Cache miss: contexto reenviado como entrada nova'))
})
