// Regressão dos helpers browser-safe de contexto/rodada (teto real, faixas e formatação).
import { assert, test } from 'orca/testing'
import type { TokenRound, TokenRoundSeries, TokenUsageSummary } from '../types'
import {
  CONTEXT_RING_CENTER,
  CONTEXT_RING_CIRCUMFERENCE,
  CONTEXT_RING_RADIUS,
  CONTEXT_RING_SIZE,
  DEFAULT_CONTEXT_LIMIT,
  DEFAULT_ROUND_BARS,
  MAX_BASE_DELTA_BUCKETS,
  botContextHealth,
  botTokenUsageParts,
  buildContextRingModel,
  buildRoundBaseDeltaBars,
  buildSampledBaseDeltaBars,
  cacheHitRate,
  cacheHitTone,
  contextPercentValue,
  contextRingDashArray,
  contextRingToneClass,
  contextTier,
  contextTierLabel,
  detectCacheMissRound,
  effectiveContextCap,
  formatBaseDeltaRoundTooltip,
  formatBotContextSummary,
  formatBotRoundTooltip,
  formatBotTokenUsage,
  formatCacheHitLabel,
  formatCacheHitPercent,
  formatCacheHitTooltip,
  formatCapLabel,
  formatContextPercent,
  formatContextSummary,
  formatRoundCachePercent,
  formatRoundCount,
  formatRoundDelta,
  formatRoundToken,
  formatRoundTooltip,
  formatSeriesSummary,
  formatTokenUsageWithCache,
  roundBaseDeltaAt,
  roundNumberAt
} from './usage-rounds'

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

test('contexto: teto padrão 1M e rótulos de escala pelo teto real', () => {
  assert.equal(DEFAULT_CONTEXT_LIMIT, 1_000_000)
  assert.equal(formatCapLabel(1_000_000), '1M')
  assert.equal(formatCapLabel(512_000), '512k')
  assert.equal(formatCapLabel(256_000), '256k')
  assert.equal(formatCapLabel(200_000), '200k')
})

test('faixas de contexto unificadas (4 cores): verde <=45%, amarelo <=60%, laranja <=90%, vermelho >90%', () => {
  assert.equal(contextTier(450_000, 1_000_000), 'green')
  assert.equal(contextTier(450_100, 1_000_000), 'yellow')
  assert.equal(contextTier(499_999, 1_000_000), 'yellow')
  assert.equal(contextTier(600_000, 1_000_000), 'yellow')
  assert.equal(contextTier(600_100, 1_000_000), 'orange')
  assert.equal(contextTier(749_999, 1_000_000), 'orange')
  assert.equal(contextTier(750_000, 1_000_000), 'orange')
  assert.equal(contextTier(900_000, 1_000_000), 'orange')
  assert.equal(contextTier(900_100, 1_000_000), 'red')
  assert.equal(contextTier(532_913, 1_000_000), 'yellow')
  assert.equal(contextTier(532_913, 512_000), 'red')
  assert.equal(contextTier(421_448, 1_000_000), 'green')
  assert.equal(contextTier(90_000, 200_000), 'green')
  assert.equal(contextTier(90_100, 200_000), 'yellow')
  assert.equal(contextTier(120_000, 200_000), 'yellow')
  assert.equal(contextTier(120_100, 200_000), 'orange')
  assert.equal(contextTier(180_000, 200_000), 'orange')
  assert.equal(contextTier(180_100, 200_000), 'red')
  assert.equal(contextTier(0, 1_000_000), 'green')
  assert.equal(contextTier(100, 0), 'green')
  assert.equal(contextTierLabel('green'), 'ok')
  assert.equal(contextTierLabel('yellow'), 'atenção')
  assert.equal(contextTierLabel('orange'), 'alerta')
  assert.equal(contextTierLabel('red'), 'crítico')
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
  assert.ok(tooltip.includes('ctx: 372,2k (37% de 1M) · ok'))
  assert.ok(tooltip.includes('↑ novo: 370,2k · ↻ cache: 2,0k · ↓ saída: 798'))
  assert.equal(tooltip.includes('1ª rodada'), false)
})

test('Opção B: teto real do modelo (1M padrão, janela real quando conhecida) e rótulo de teto', () => {
  assert.equal(formatCapLabel(1_000_000), '1M')
  assert.equal(formatCapLabel(512_000), '512k')
  assert.equal(formatCapLabel(390_000), '390k')
  assert.equal(formatCapLabel(200_000), '200k')
  assert.equal(formatCapLabel(1_048_576), '1,05M')
  assert.equal(formatCapLabel(0), '—')

  assert.equal(effectiveContextCap(undefined), 1_000_000)
  assert.equal(effectiveContextCap(null), 1_000_000)
  assert.equal(effectiveContextCap(200_000), 200_000)
  assert.equal(effectiveContextCap(1_048_576), 1_048_576)
  assert.equal(effectiveContextCap(0), 1_000_000)
  assert.equal(effectiveContextCap(-1), 1_000_000)
})

test('Opção B: saúde prática do ctx só por % do teto real (45/60/90)', () => {
  assert.equal(botContextHealth(450_000, 1_000_000), 'green')
  assert.equal(botContextHealth(450_100, 1_000_000), 'yellow')
  assert.equal(botContextHealth(600_000, 1_000_000), 'yellow')
  assert.equal(botContextHealth(600_100, 1_000_000), 'orange')
  assert.equal(botContextHealth(900_000, 1_000_000), 'orange')
  assert.equal(botContextHealth(900_100, 1_000_000), 'red')
  assert.equal(botContextHealth(90_000, 200_000), 'green')
  assert.equal(botContextHealth(90_100, 200_000), 'yellow')
  assert.equal(botContextHealth(120_000, 200_000), 'yellow')
  assert.equal(botContextHealth(120_100, 200_000), 'orange')
  assert.equal(botContextHealth(180_000, 200_000), 'orange')
  assert.equal(botContextHealth(180_100, 200_000), 'red')
  assert.equal(botContextHealth(138_000, 200_000), 'orange')
  assert.equal(botContextHealth(0, 200_000), 'green')
  assert.equal(botContextHealth(-1, 1_000_000), 'green')
  assert.equal(botContextHealth(100_000, 0), 'green')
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
  assert.ok(firstTooltip.includes('ctx: 37,4k (3,7% de 1M) · ok'))
  assert.ok(firstTooltip.includes('↑ novo: 35,6k · ↻ cache: 1,8k · ↓ saída: 24'))
  assert.ok(firstTooltip.includes('1ª rodada da sessão (normal não ter cache ainda).'))
  assert.equal(firstTooltip.includes('cache miss'), false)

  const missTooltip = formatBotRoundTooltip(
    'WebLab-3D',
    23,
    { input: 101_552, cacheRead: 1_792, cacheWrite: 0, context: 103_344, output: 97 },
    200_000,
    { cacheMiss: true, timeText: '15/12 13:25 BRT' }
  )
  assert.ok(missTooltip.includes('ctx: 103,3k (52% de 200k) · atenção'))
  assert.ok(missTooltip.includes('↑ novo: 101,6k · ↻ cache: 1,8k · ↓ saída: 97'))
  assert.ok(missTooltip.includes('⚠ cache miss: contexto reenviado como entrada nova'))
})

test('% cache hit: fórmula cacheRead / (input + cacheRead); cacheWrite nunca entra', () => {
  const hit = cacheHitRate({ input: 250, cacheRead: 750, cacheWrite: 9_000 }, { roundCount: 2 })
  assert.ok(hit)
  assert.equal(hit?.percent, 75)
  assert.equal(hit?.text, '75%')
  assert.equal(hit?.partial, false)
  const withWrite = cacheHitRate({ input: 250, cacheRead: 750, cacheWrite: 100_000 }, { roundCount: 5 })
  assert.equal(withWrite?.percent, 75)
  assert.equal(formatCacheHitLabel(hit), 'cache hit 75%')
  assert.equal(cacheHitRate({ input: 1000, cacheRead: 0 }, { roundCount: 2 })?.text, '0%')
  assert.equal(cacheHitRate({ input: 0, cacheRead: 0 }, { roundCount: 2 }), null)
  assert.equal(cacheHitRate({ input: -1, cacheRead: 50 }, { roundCount: 2 }), null)
  assert.equal(cacheHitRate({ input: 50, cacheRead: Number.NaN }, { roundCount: 2 }), null)
  assert.equal(cacheHitRate(undefined, { roundCount: 2 }), null)
})

test('% cache hit: 1ª rodada oculta (sem cache ainda, nunca 0% falso)', () => {
  assert.equal(cacheHitRate({ input: 1000, cacheRead: 0 }, { roundCount: 1 }), null)
  assert.equal(cacheHitRate({ input: 1000, cacheRead: 5 }, { roundCount: 1 }), null)
  assert.equal(cacheHitRate({ input: 1000, cacheRead: 500 }, { roundCount: 0 }), null)
})

test('% cache hit: chatTelemetryAvailable === false oculta mesmo com tokens e rodadas', () => {
  assert.equal(
    cacheHitRate(
      { input: 1000, cacheRead: 1000 },
      { roundCount: 3, telemetryAvailable: false }
    ),
    null
  )
  assert.equal(
    cacheHitRate(
      { input: 1000, cacheRead: 1000 },
      { roundCount: 3, telemetryAvailable: true }
    )?.text,
    '50%'
  )
})

test('% cache hit: tokensPartial === true rotula parcial explicitamente', () => {
  const partial = cacheHitRate(
    { input: 100, cacheRead: 900 },
    { roundCount: 4, partial: true }
  )
  assert.ok(partial)
  assert.equal(partial?.partial, true)
  assert.equal(partial?.text, '90%')
  assert.ok(formatCacheHitLabel(partial).includes('parcial'))
  assert.ok(formatCacheHitLabel(partial).includes('90%'))
  const tip = formatCacheHitTooltip(partial, { input: 100, cacheRead: 900 })
  assert.ok(tip.includes('cache lido 900 / (novo 100 + cache lido 900)'))
  assert.ok(tip.includes('parcial'))
  const closed = cacheHitRate({ input: 100, cacheRead: 900 }, { roundCount: 4 })
  assert.equal(formatCacheHitLabel(closed), 'cache hit 90%')
})

test('% cache hit: tom semântico segue o percentual (>=80 saudável, 50-79 atenção, <50 crítico) e não partial', () => {
  assert.equal(cacheHitTone(100), 'ok')
  assert.equal(cacheHitTone(80), 'ok')
  assert.equal(cacheHitTone(79), 'warn')
  assert.equal(cacheHitTone(50), 'warn')
  assert.equal(cacheHitTone(49), 'bad')
  assert.equal(cacheHitTone(0), 'bad')
  const healthyPartial = cacheHitRate(
    { input: 4, cacheRead: 96 },
    { roundCount: 3, partial: true }
  )
  assert.equal(healthyPartial?.tone, 'ok')
  assert.equal(healthyPartial?.partial, true)
  assert.equal(formatCacheHitLabel(healthyPartial), 'cache hit 96% · parcial')
  const warnClosed = cacheHitRate({ input: 28, cacheRead: 72 }, { roundCount: 3 })
  assert.equal(warnClosed?.tone, 'warn')
  assert.equal(warnClosed?.partial, false)
  assert.equal(formatCacheHitLabel(warnClosed), 'cache hit 72%')
  const warnPartial = cacheHitRate(
    { input: 28, cacheRead: 72 },
    { roundCount: 3, partial: true }
  )
  assert.equal(warnPartial?.tone, 'warn')
  assert.equal(formatCacheHitLabel(warnPartial), 'cache hit 72% · parcial')
  const critical = cacheHitRate({ input: 65, cacheRead: 35 }, { roundCount: 3 })
  assert.equal(critical?.tone, 'bad')
  assert.equal(critical?.partial, false)
  const criticalPartial = cacheHitRate(
    { input: 65, cacheRead: 35 },
    { roundCount: 3, partial: true }
  )
  assert.equal(criticalPartial?.tone, 'bad')
  assert.equal(cacheHitRate({ input: 4, cacheRead: 96 }, { roundCount: 1, partial: true }), null)
  assert.equal(
    cacheHitRate(
      { input: 4, cacheRead: 96 },
      { roundCount: 3, telemetryAvailable: false, partial: true }
    ),
    null
  )
})

test('% cache hit: pós-/clear (providerContextBoundary) oculta na 1ª rodada e calcula após a 2ª', () => {
  assert.equal(
    cacheHitRate(
      { input: 500, cacheRead: 0 },
      { roundCount: 1, afterContextBoundary: true }
    ),
    null
  )
  assert.equal(
    cacheHitRate(
      { input: 500, cacheRead: 500 },
      { roundCount: 2, afterContextBoundary: true }
    )?.percent,
    50
  )
  assert.equal(
    cacheHitRate({ input: 500, cacheRead: 500 }, { afterContextBoundary: true }),
    null
  )
})

function ringSeries(lastContext: number, total = 3): Pick<TokenRoundSeries, 'total' | 'lastContext'> {
  return { total, lastContext }
}

test('Anel radial de contexto: 4 faixas reais, percentuais e leitura lateral', () => {
  assert.equal(CONTEXT_RING_SIZE, 46)
  assert.equal(CONTEXT_RING_CENTER, 23)
  assert.equal(CONTEXT_RING_RADIUS, 18)
  assert.equal(Number(CONTEXT_RING_CIRCUMFERENCE.toFixed(4)), Number((2 * Math.PI * 18).toFixed(4)))

  const green = buildContextRingModel(ringSeries(96_500), 1_000_000)
  assert.equal(green.tier, 'green')
  assert.equal(green.percentText, '9,7%')
  assert.equal(green.readoutText, 'ctx 96,5k / 1M')
  assert.equal(green.hasData, true)
  assert.equal(green.isEmpty, false)
  assert.equal(contextRingToneClass(green.tier), 'ctx-tone-green')
  assert.equal(contextRingDashArray(green), '10.9 113.1')

  const greenWithRealCap = buildContextRingModel(ringSeries(101_500), 1_048_576)
  assert.equal(greenWithRealCap.tier, 'green')
  assert.equal(greenWithRealCap.percentText, '9,7%')
  assert.equal(greenWithRealCap.readoutText, 'ctx 101,5k / 1,05M')
  assert.equal(contextRingToneClass(greenWithRealCap.tier), 'ctx-tone-green')

  const small = buildContextRingModel(ringSeries(43_000), 1_048_576)
  assert.equal(small.tier, 'green')
  assert.equal(small.percentText, '4,1%')
  assert.equal(contextRingToneClass(small.tier), 'ctx-tone-green')
  assert.equal(contextRingDashArray(small).includes('NaN'), false)

  const exact15 = buildContextRingModel(ringSeries(150_000), 1_000_000)
  assert.equal(exact15.tier, 'green')
  assert.equal(exact15.percentText, '15%')
  assert.equal(exact15.readoutText, 'ctx 150,0k / 1M')
  assert.equal(contextRingToneClass(exact15.tier), 'ctx-tone-green')

  const yellow = buildContextRingModel(ringSeries(500_000), 1_000_000)
  assert.equal(yellow.tier, 'yellow')
  assert.equal(yellow.percentText, '50%')
  assert.equal(contextRingToneClass(yellow.tier), 'ctx-tone-yellow')
  assert.equal(contextRingDashArray(yellow), '56.5 113.1')

  const orange = buildContextRingModel(ringSeries(750_000), 1_000_000)
  assert.equal(orange.tier, 'orange')
  assert.equal(orange.percentText, '75%')
  assert.equal(contextRingToneClass(orange.tier), 'ctx-tone-orange')
  assert.equal(contextRingDashArray(orange), '84.8 113.1')

  const red = buildContextRingModel(ringSeries(950_000), 1_000_000)
  assert.equal(red.tier, 'red')
  assert.equal(red.percentText, '95%')
  assert.equal(contextRingToneClass(red.tier), 'ctx-tone-red')
  assert.equal(contextRingDashArray(red), '107.4 113.1')

  assert.equal(contextRingDashArray({ dash: 1, circumference: 100 }), '1.0 100.0')
  assert.equal(contextRingDashArray({ dash: 500, circumference: 100 }), '100.0 100.0')
  assert.equal(contextRingDashArray({ dash: -10, circumference: 100 }), '0.0 100.0')
})

test('Anel radial: sem dados, série vazia, teto inválido, contexto 0 ou NaN nunca geram NaN', () => {
  const emptyCases = [
    buildContextRingModel(null, 1_000_000),
    buildContextRingModel(undefined, 1_000_000),
    buildContextRingModel({ total: 0, lastContext: 100_000 }, 1_000_000),
    buildContextRingModel({ total: Number.NaN, lastContext: 100_000 }, 1_000_000),
    buildContextRingModel({ total: 2, lastContext: Number.NaN }, 1_000_000),
    buildContextRingModel({ total: 2, lastContext: -1 }, 1_000_000)
  ]
  for (const model of emptyCases) {
    assert.equal(model.hasData, false)
    assert.equal(model.isEmpty, true)
    assert.equal(model.tier, null)
    assert.equal(model.percent, 0)
    assert.equal(model.dash, 0)
    assert.equal(model.percentText, '—')
    assert.equal(model.readoutText, 'ctx —')
    assert.equal(model.summaryText, '—')
    assert.equal(contextRingToneClass(model.tier), 'ctx-tone-neutral')
    assert.equal(contextRingDashArray(model), '0.0 113.1')
    assert.equal(contextRingDashArray(model).includes('NaN'), false)
  }

  for (const limit of [null, undefined, 0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
    const model = buildContextRingModel(ringSeries(80_000), limit as number | null | undefined)
    assert.equal(model.hasData, true)
    assert.equal(model.isEmpty, true)
    assert.equal(model.tier, null)
    assert.equal(model.percent, 0)
    assert.equal(model.dash, 0)
    assert.equal(model.percentText, '—')
    assert.equal(model.readoutText, 'ctx 80,0k / —')
    assert.equal(contextRingToneClass(model.tier), 'ctx-tone-neutral')
    assert.equal(contextRingDashArray(model), '0.0 113.1')
  }

  const zero = buildContextRingModel(ringSeries(0), 1_000_000)
  assert.equal(zero.hasData, true)
  assert.equal(zero.isEmpty, true)
  assert.equal(zero.tier, null)
  assert.equal(zero.percent, 0)
  assert.equal(zero.dash, 0)
  assert.equal(zero.percentText, '0,0%')
  assert.equal(zero.readoutText, 'ctx 0 / 1M')
  assert.equal(contextRingToneClass(zero.tier), 'ctx-tone-neutral')
  assert.equal(contextRingDashArray(zero), '0.0 113.1')
  assert.equal(contextRingDashArray(zero).includes('NaN'), false)

  assert.equal(contextRingDashArray({ dash: Number.NaN, circumference: Number.NaN }), '0.0 113.1')
  assert.equal(contextRingDashArray({ dash: 10, circumference: Number.NaN }), '10.0 113.1')
  assert.equal(contextRingDashArray({ dash: Number.POSITIVE_INFINITY, circumference: 100 }), '0.0 100.0')
})

test('Anel radial: Home limpa (pós-/clear ou virgem) mostra 0% verde, 0 rodadas, sem cache miss residual', () => {
  const clearedAtMs = Date.UTC(2026, 11, 18, 12, 0, 0)
  const clean = buildContextRingModel(
    { total: 0, lastContext: 0, clean: true, contextBoundary: true, clearedAtMs },
    1_000_000
  )
  assert.equal(clean.hasData, true)
  assert.equal(clean.clean, true)
  assert.equal(clean.clearedAtMs, clearedAtMs)
  assert.equal(clean.isEmpty, false)
  assert.equal(clean.tier, 'green')
  assert.equal(clean.percent, 0)
  assert.equal(clean.dash, 0)
  assert.equal(clean.percentText, '0%')
  assert.equal(clean.readoutText, 'ctx 0 / 1M')
  assert.equal(clean.summaryText, '0 / 1M')
  assert.equal(contextRingToneClass(clean.tier), 'ctx-tone-green')
  assert.equal(contextRingDashArray(clean), '0.0 113.1')
  assert.equal(botContextHealth(0, 1_000_000), 'green')
  assert.equal(botContextHealth(0, 200_000), 'green')

  const cleanUnknownCap = buildContextRingModel({ total: 0, lastContext: 0, clean: true }, null)
  assert.equal(cleanUnknownCap.hasData, true)
  assert.equal(cleanUnknownCap.clean, true)
  assert.equal(cleanUnknownCap.tier, 'green')
  assert.equal(cleanUnknownCap.percentText, '0%')
  assert.equal(cleanUnknownCap.readoutText, 'ctx 0 / —')
  assert.equal(cleanUnknownCap.clearedAtMs, undefined)

  // Série vazia sem marcador `clean` continua neutra (não vira 0% falso).
  const emptyNeutral = buildContextRingModel({ total: 0, lastContext: 100_000 }, 1_000_000)
  assert.equal(emptyNeutral.hasData, false)
  assert.equal(emptyNeutral.clean, false)
  assert.equal(emptyNeutral.percentText, '—')
})

test('Home limpa: 1ª rodada pós-/clear nunca vira cache miss e cache hit fica oculto sem rodadas', () => {
  const hugeFirstPostClear = { input: 120_000, cacheRead: 0, context: 120_000 }
  assert.equal(detectCacheMissRound(hugeFirstPostClear, undefined, 1), false)
  assert.equal(
    detectCacheMissRound(hugeFirstPostClear, undefined, 1, true),
    false
  )
  const secondWithoutCache = { input: 120_000, cacheRead: 0, context: 120_000 }
  assert.equal(
    detectCacheMissRound(secondWithoutCache, hugeFirstPostClear, 2, false),
    false
  )
  assert.equal(cacheHitRate(undefined, { roundCount: 0, afterContextBoundary: true }), null)
  assert.equal(
    cacheHitRate({ input: 0, cacheRead: 0 }, { roundCount: 0, afterContextBoundary: true }),
    null
  )
})

test('Barras Base + Δ: R1 inicial, crescimento, queda/compactação sem NaN, lista vazia e única rodada', () => {
  const seriesOf = (rounds: TokenRound[]): TokenRoundSeries => ({
    rounds,
    total: rounds.length,
    medianContext: 0,
    peakContext: 0,
    peakRound: 0,
    lastContext: rounds.length ? rounds[rounds.length - 1].context : 0,
    missCount: 0
  })

  assert.deepEqual(buildRoundBaseDeltaBars(seriesOf([]), 0, 10), [])
  const single = seriesOf([round({ context: 10_000, input: 8_000, cacheRead: 2_000 })])
  assert.equal(buildRoundBaseDeltaBars(single, 0, 10).length, 1)
  const first = roundBaseDeltaAt(single, 0)
  assert.equal(first.roundNumber, 1)
  assert.equal(first.base, 0)
  assert.equal(first.delta, 10_000)
  assert.equal(first.isDrop, false)
  assert.equal(first.cachePercent, '20%')

  const growing = seriesOf([
    round({ context: 100_000, input: 10_000, cacheRead: 90_000 }),
    round({ context: 138_200, input: 12_000, cacheRead: 126_200 }),
    round({ context: 138_200, input: 0, cacheRead: 0 })
  ])
  const grown = buildRoundBaseDeltaBars(growing, 0, 3)
  assert.deepEqual(grown.map((bar) => [bar.base, bar.delta]), [
    [0, 100_000],
    [100_000, 38_200],
    [138_200, 0]
  ])
  assert.equal(formatRoundDelta(grown[1].delta), '+38,2k')
  assert.equal(formatRoundDelta(grown[2].delta), '+0')
  assert.equal(grown[2].cachePercent, null)

  const dropping = seriesOf([
    round({ context: 210_000, input: 10_000, cacheRead: 200_000 }),
    round({ context: 120_000, input: 5_000, cacheRead: 115_000 })
  ])
  const drop = roundBaseDeltaAt(dropping, 1)
  assert.equal(drop.base, 120_000)
  assert.equal(drop.delta, -90_000)
  assert.equal(drop.isDrop, true)
  assert.equal(formatRoundDelta(drop.delta), '-90,0k')
  assert.equal(Number.isFinite(drop.base), true)
  assert.equal(Number.isFinite(drop.delta), true)

  const invalid = seriesOf([round({ context: Number.NaN }), round({ context: -500 })])
  const nanBar = roundBaseDeltaAt(invalid, 0)
  assert.equal(nanBar.context, 0)
  assert.equal(nanBar.base, 0)
  assert.equal(nanBar.delta, 0)
  assert.equal(Number.isFinite(nanBar.delta), true)
  const negativeBar = roundBaseDeltaAt(invalid, 1)
  assert.equal(negativeBar.context, 0)
  assert.equal(Number.isFinite(negativeBar.base), true)
  assert.equal(Number.isFinite(negativeBar.delta), true)
  assert.equal(formatRoundCachePercent({ input: 0, cacheRead: 0 }), null)
  assert.equal(formatRoundCachePercent({ input: Number.NaN, cacheRead: 5 }), null)
  assert.equal(formatRoundDelta(Number.NaN), '+0')
})

test('Tooltip Base + Δ usa só números reais, Δ negativo e cache real; sem NaN nem números inventados', () => {
  const roundData = round({
    context: 210_300,
    input: 10_000,
    cacheRead: 200_300,
    output: 2_000,
    cacheWrite: 0
  })
  const bar = {
    roundNumber: 9,
    context: 210_300,
    base: 172_100,
    delta: 38_200,
    isDrop: false,
    cachePercent: formatRoundCachePercent(roundData)
  }
  const tooltip = formatBaseDeltaRoundTooltip('Worker #1', bar, roundData, 1_000_000, {
    timeText: '10/12/2026 14:00'
  })
  assert.ok(tooltip.includes('Worker #1 · R9 · 10/12/2026 14:00 · ctx 210,3k (+38,2k) · cache 95,2%'))
  assert.ok(tooltip.includes('↑ novo: 10,0k · ↻ cache: 200,3k · ↓ saída: 2,0k'))
  assert.equal(tooltip.includes('NaN'), false)
  assert.equal(tooltip.includes('undefined'), false)

  const dropRound = round({ context: 120_000, input: 5_000, cacheRead: 115_000, output: 500 })
  const dropTooltip = formatBaseDeltaRoundTooltip(
    'Worker #1',
    { roundNumber: 2, context: 120_000, base: 120_000, delta: -90_000, isDrop: true, cachePercent: '96%' },
    dropRound,
    1_000_000,
    { cacheMiss: true }
  )
  assert.ok(dropTooltip.includes('ctx 120,0k (-90,0k) · cache 96%'))
  assert.ok(dropTooltip.includes('Compactação: contexto caiu 90,0k'))
  assert.ok(dropTooltip.includes('cache miss'))

  const zeroCache = round({ context: 50_000, input: 0, cacheRead: 0, cacheWrite: 0, output: 0 })
  const noCacheTooltip = formatBaseDeltaRoundTooltip(
    'Worker #1',
    { roundNumber: 1, context: 50_000, base: 0, delta: 50_000, isDrop: false, cachePercent: null },
    zeroCache,
    1_000_000,
    { firstTurn: true }
  )
  assert.equal(noCacheTooltip.includes('NaN'), false)
  assert.equal(noCacheTooltip.includes('undefined'), false)
  assert.ok(noCacheTooltip.includes('R1 · ctx 50,0k (+50,0k)\n'))
  assert.equal(noCacheTooltip.includes('· cache '), false)
  assert.ok(noCacheTooltip.includes('1ª rodada'))
})

test('Amostragem Base + Δ: 167 rodadas (48k → 518k) vira <=16 buckets de R1 a R167 com alerta só >=50% ou miss', () => {
  const rounds: TokenRound[] = []
  for (let index = 0; index < 167; index += 1) {
    const context = Math.round(48_000 + ((518_000 - 48_000) * index) / 166)
    rounds.push(
      round({
        atMs: Date.UTC(2026, 11, 18, 12, 0, 0) + index * 60_000,
        context,
        input: Math.round(context * 0.02),
        cacheRead: Math.round(context * 0.98),
        output: 100,
        ...(index === 150 ? { cacheMiss: true } : {})
      })
    )
  }
  const series: TokenRoundSeries = {
    rounds,
    total: 167,
    medianContext: 283_000,
    peakContext: 518_000,
    peakRound: 167,
    lastContext: 518_000,
    missCount: 1
  }
  const bars = buildSampledBaseDeltaBars(series, 1_000_000)
  assert.ok(bars.length <= MAX_BASE_DELTA_BUCKETS)
  assert.ok(bars.length >= 12)
  assert.equal(bars[0].firstRound, 1)
  assert.equal(bars[bars.length - 1].lastRound, 167)
  assert.match(bars[0].label ?? '', /^R1–R\d+ · [\d,]+k \(\+[\d,]+k\)$/)
  assert.equal(bars[0].alert, false)
  assert.equal(bars[0].cacheMiss, false)
  for (const bar of bars) {
    assert.equal(Number.isFinite(bar.context), true)
    assert.equal(Number.isFinite(bar.base), true)
    assert.equal(Number.isFinite(bar.delta), true)
    assert.equal(bar.alert, bar.cacheMiss === true || (bar.peakContext ?? 0) >= 500_000)
    assert.equal(bar.base + Math.max(0, bar.delta), bar.context)
  }
  for (let index = 1; index < bars.length; index += 1) {
    assert.ok(bars[index].context >= bars[index - 1].context, 'crescimento deve ser progressivo')
  }
  const missBar = bars.find((bar) => bar.cacheMiss === true)
  assert.ok(missBar)
  assert.equal(missBar.alert, true)
  const alertBars = bars.filter((bar) => bar.alert)
  assert.ok(alertBars.length >= 1)
  assert.equal(alertBars.every((bar) => (bar.peakContext ?? 0) >= 500_000 || bar.cacheMiss === true), true)
  assert.equal(bars[0].alert, false)
  assert.equal(JSON.stringify(bars).includes('NaN'), false)
})

test('Amostragem Base + Δ: série curta mantém 1 bucket por rodada e queda pós-/clear nunca gera NaN', () => {
  const short: TokenRoundSeries = {
    rounds: [
      round({ context: 100_000, input: 10_000, cacheRead: 90_000 }),
      round({ context: 138_200, input: 12_000, cacheRead: 126_200 }),
      round({ context: 138_200, input: 0, cacheRead: 0 })
    ],
    total: 3,
    medianContext: 138_200,
    peakContext: 138_200,
    peakRound: 2,
    lastContext: 138_200,
    missCount: 0
  }
  const sampled = buildSampledBaseDeltaBars(short, 1_000_000)
  const direct = buildRoundBaseDeltaBars(short, 0, 3)
  assert.equal(sampled.length, 3)
  assert.deepEqual(
    sampled.map((bar) => [bar.firstRound, bar.lastRound, bar.base, bar.delta]),
    direct.map((bar, index) => [index + 1, index + 1, bar.base, bar.delta])
  )

  const clearedRounds: TokenRound[] = []
  for (let index = 0; index < 42; index += 1) {
    const context = index < 38 ? 50_000 + index * 12_000 : 20_000 + (index - 38) * 5_000
    clearedRounds.push(
      round({
        atMs: Date.UTC(2026, 11, 18, 13, 0, 0) + index * 60_000,
        context,
        input: Math.round(context * 0.1),
        cacheRead: Math.round(context * 0.9)
      })
    )
  }
  const cleared: TokenRoundSeries = {
    rounds: clearedRounds,
    total: 42,
    medianContext: 250_000,
    peakContext: 494_000,
    peakRound: 38,
    lastContext: 40_000,
    missCount: 0
  }
  const bars = buildSampledBaseDeltaBars(cleared, 1_000_000)
  assert.ok(bars.length <= MAX_BASE_DELTA_BUCKETS)
  assert.equal(bars.some((bar) => bar.isDrop), true)
  for (const bar of bars) {
    assert.equal(Number.isFinite(bar.context), true)
    assert.equal(Number.isFinite(bar.base), true)
    assert.equal(Number.isFinite(bar.delta), true)
    assert.equal(/NaN|undefined|Infinity/.test(bar.label ?? ''), false)
  }
  assert.equal(/NaN|undefined|Infinity/.test(JSON.stringify(bars)), false)
  const dropBar = bars.find((bar) => bar.isDrop)
  assert.ok(dropBar)
  const tooltip = formatBaseDeltaRoundTooltip('Worker #1', dropBar, dropBar.round ?? clearedRounds[0], 1_000_000)
  assert.equal(/NaN|undefined|Infinity/.test(tooltip), false)
  assert.ok(tooltip.includes('Compactação'))
})
