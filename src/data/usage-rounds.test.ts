// Regressão dos helpers browser-safe de contexto/rodada (limite, faixas, formatação e storage).
import { assert, test } from 'orca/testing'
import type { StorageLike } from './bot-view'
import type { TokenRound, TokenRoundSeries, TokenUsageSummary } from '../types'
import {
  CONTEXT_LIMIT_OPTIONS,
  CONTEXT_LIMIT_STORAGE_KEY,
  DEFAULT_CONTEXT_LIMIT,
  DEFAULT_ROUND_BARS,
  contextLimitLabel,
  contextPercentValue,
  contextTier,
  contextTierLabel,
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
