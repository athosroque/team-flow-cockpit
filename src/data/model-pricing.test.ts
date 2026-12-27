import { assert, test } from 'orca/testing'
import {
  MODEL_PRICING_VERIFIED_AT,
  VERIFIED_MODEL_PRICING,
  estimateTokenCostUsd,
  lookupVerifiedModelPricing,
  normalizeModelReference
} from './model-pricing'

test('Item 189 tabela verificável: entrada oficial com sourceUrl/verifiedAt e tarifas reais', () => {
  assert.equal(MODEL_PRICING_VERIFIED_AT, '2026-12-27')
  assert.ok(VERIFIED_MODEL_PRICING.length >= 7)
  for (const entry of VERIFIED_MODEL_PRICING) {
    assert.ok(entry.sourceUrl.startsWith('https://'))
    assert.equal(entry.verifiedAt, MODEL_PRICING_VERIFIED_AT)
    assert.ok(entry.input > 0 && entry.output > 0)
  }

  const opus = lookupVerifiedModelPricing('claude-opus-5-6')
  assert.equal(opus?.provider, 'anthropic')
  assert.equal(opus?.input, 4)
  assert.equal(opus?.output, 20)
  assert.equal(opus?.cacheRead, 0.2)
  assert.equal(opus?.cacheWrite, 5)
  assert.equal(opus?.sourceUrl, 'https://docs.anthropic.com/en/docs/about-claude/pricing')
  assert.equal(opus?.verifiedAt, MODEL_PRICING_VERIFIED_AT)
  assert.equal(lookupVerifiedModelPricing('claude-opus-5-5')?.input, 4)

  const sonnet = lookupVerifiedModelPricing('claude-sonnet-5-6')
  assert.equal(sonnet?.input, 2)
  assert.equal(sonnet?.output, 10)
  assert.equal(sonnet?.cacheRead, 0.1)
  assert.equal(sonnet?.cacheWrite, 2.5)
  assert.equal(lookupVerifiedModelPricing('claude-sonnet-5-5')?.output, 10)

  const haiku = lookupVerifiedModelPricing('claude-haiku-5-5')
  assert.equal(haiku?.input, 0.1)
  assert.equal(haiku?.output, 0.5)
  assert.equal(haiku?.cacheRead, 0.01)
  assert.equal(haiku?.cacheWrite, 0.125)

  const gpt = lookupVerifiedModelPricing('gpt-4o')
  assert.equal(gpt?.provider, 'openai')
  assert.equal(gpt?.input, 2.5)
  assert.equal(gpt?.output, 10)
  assert.equal(gpt?.cacheRead, 1.25)
  assert.equal(gpt?.sourceUrl, 'https://openai.com/api/pricing')

  const gemini = lookupVerifiedModelPricing('gemini-3.1-pro')
  assert.equal(gemini?.provider, 'google')
  assert.equal(gemini?.input, 2)
  assert.equal(gemini?.output, 12)
  assert.equal(gemini?.cacheRead, 0.2)
  assert.equal(gemini?.longContextThresholdTokens, 200_000)
  assert.deepEqual(gemini?.longContext, { input: 4, output: 18, cacheRead: 0.4 })
  assert.equal(gemini?.sourceUrl, 'https://ai.google.dev/gemini-api/docs/pricing')
  assert.equal(lookupVerifiedModelPricing('gemini-3.1-pro-preview')?.input, 2)

  const flash = lookupVerifiedModelPricing('deepseek-flash')
  assert.equal(flash?.provider, 'deepseek')
  assert.equal(flash?.input, 0.3)
  assert.equal(flash?.output, 1.2)
  assert.equal(flash?.cacheRead, 0.006)
  assert.equal(lookupVerifiedModelPricing('deepseek-v4.1-flash')?.input, 0.3)
  assert.ok((flash?.notes ?? []).some((note) => note.includes('50%')))
  assert.equal(flash?.sourceUrl, 'https://api-docs.deepseek.com/quick_start/pricing')

  const pro = lookupVerifiedModelPricing('deepseek-v4-pro')
  assert.equal(pro?.input, 1.32)
  assert.equal(pro?.output, 3.96)
  assert.equal(pro?.cacheRead, 0.044)
  assert.equal(lookupVerifiedModelPricing('deepseek-v4-pro-0813')?.output, 3.96)
})

test('Item 189 normalização estrita: remove prefixo de provedor e sufixo #high/#max sem fuzzy', () => {
  assert.deepEqual(normalizeModelReference('  opencode-go/deepseek-v4.1-flash#high '), {
    modelId: 'deepseek-v4.1-flash',
    effort: 'high'
  })
  assert.deepEqual(normalizeModelReference('anthropic/claude-opus-5-6#max'), {
    modelId: 'claude-opus-5-6',
    effort: 'max'
  })
  assert.equal(lookupVerifiedModelPricing('opencode-go/deepseek-v4.1-flash#high')?.output, 1.2)
  assert.equal(lookupVerifiedModelPricing('anthropic/claude-opus-5-6#max')?.output, 20)
  assert.equal(lookupVerifiedModelPricing('google/gemini-3.1-pro-preview')?.output, 12)
  assert.equal(lookupVerifiedModelPricing('openai/gpt-4o')?.input, 2.5)
  assert.equal(lookupVerifiedModelPricing('deepseek/deepseek-v4-pro')?.input, 1.32)
  assert.equal(lookupVerifiedModelPricing('antigravity/gemini-3.1-pro')?.input, 2)
  assert.equal(lookupVerifiedModelPricing('deepseek-v4.1-flash', 'high')?.input, 0.3)
  assert.equal(lookupVerifiedModelPricing(''), null)
  assert.equal(lookupVerifiedModelPricing(undefined), null)
})

test('Item 189 anti-informação falsa: aliases internos e modelos sem tabela oficial retornam null', () => {
  const unpriced = [
    'gemini-4-neon',
    'gemini-neon',
    'gemini-helium',
    'gemini-carbon',
    'gemini-hydrogen',
    'gemini-4-carbon',
    'gemini-4-hydrogen',
    'orchestrator',
    'antigravity/gemini-4-neon#high',
    'gemini-4-neon-high',
    'gemini-3.1-pro-extra',
    'gpt-4o-mini',
    'claude-opus-5-6-extra',
    'deepseek-flash-lite',
    'unknown/model',
    'foo/claude-opus-5-6',
    '',
    '   '
  ]
  for (const model of unpriced) {
    assert.equal(lookupVerifiedModelPricing(model), null, `${model} não pode ter tarifa inventada`)
    assert.equal(
      estimateTokenCostUsd({
        model,
        tokens: { input: 1_000_000, output: 1_000_000 },
        roundContextTokens: 1_000_000
      }),
      null,
      `${model} nunca pode estimar $0,00`
    )
  }
})

test('Item 189 estimativa: tarifas por 1M, reasoning em output e faixa longContext > 200k do Gemini', () => {
  const gpt = estimateTokenCostUsd({
    model: 'gpt-4o',
    tokens: { input: 1_000_000, output: 500_000, cacheRead: 1_000_000 }
  })
  assert.equal(gpt?.costUsd, 8.75)
  assert.equal(gpt?.usedLongContext, false)
  assert.equal(gpt?.pricing.sourceUrl, 'https://openai.com/api/pricing')

  const opus = estimateTokenCostUsd({
    model: 'opencode-go/claude-opus-5-6#max',
    tokens: {
      input: 1_000_000,
      output: 1_000_000,
      cacheRead: 1_000_000,
      cacheWrite: 1_000_000,
      reasoning: 1_000_000
    }
  })
  // reasoning sem tarifa distinta é cobrado como output (20/1M).
  assert.equal(opus?.costUsd, 49.2)

  const flash = estimateTokenCostUsd({
    model: 'deepseek-v4.1-flash',
    tokens: { input: 1_000_000, output: 500_000, cacheRead: 1_000_000 }
  })
  assert.equal(flash?.costUsd, 0.906)

  const geminiBase = estimateTokenCostUsd({
    model: 'gemini-3.1-pro',
    tokens: { input: 200_000, output: 10_000, cacheRead: 50_000 },
    roundContextTokens: 200_000
  })
  assert.equal(geminiBase?.usedLongContext, false)
  assert.equal(geminiBase?.costUsd, 0.53)

  const geminiLong = estimateTokenCostUsd({
    model: 'google/gemini-3.1-pro-preview#high',
    tokens: { input: 200_000, output: 10_000, cacheRead: 50_000 },
    roundContextTokens: 250_000
  })
  assert.equal(geminiLong?.usedLongContext, true)
  assert.equal(geminiLong?.costUsd, 1)
})
