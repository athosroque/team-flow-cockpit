// Regressão dos helpers browser-safe de contexto/rodada (teto real, faixas e formatação).
import { assert, test } from 'orca/testing'
import type { TokenRound, TokenRoundSeries, TokenUsageSummary } from '../types'
import {
  DEFAULT_CONTEXT_LIMIT,
  DEFAULT_ROUND_BARS,
  botContextHealth,
  botTokenUsageParts,
  cacheHitRate,
  cacheHitTone,
  contextPercentValue,
  contextTier,
  contextTierLabel,
  detectCacheMissRound,
  effectiveContextCap,
  formatBotContextSummary,
  formatBotRoundTooltip,
  formatBotTokenUsage,
  formatCacheHitLabel,
  formatCacheHitTooltip,
  formatCapLabel,
  formatContextPercent,
  formatContextSummary,
  formatRoundCount,
  formatRoundToken,
  formatRoundTooltip,
  formatSeriesSummary,
  formatTokenUsageWithCache,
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
