// Tabela de preços públicos oficiais (USD por 1M de tokens) para estimar custo somente
// quando a fonte não reporta custo real. Browser-safe: zero `node:*`.
// Regra anti-informação falsa: apenas tarifas oficiais verificáveis; modelos sem tabela
// pública oficial (ex.: aliases internos do Antigravity) devolvem `null` e nunca `$0,00`.
import type { TokenUsageSummary } from '../types'

export const MODEL_PRICING_VERIFIED_AT = '2026-12-27'

export interface ModelPricingRate {
  /** USD por 1M de tokens de entrada nova (`input`). */
  input: number
  /** USD por 1M de tokens de saída (`output`). */
  output: number
  /** USD por 1M de tokens de cache lido (`cacheRead`). */
  cacheRead?: number
  /** USD por 1M de tokens de cache escrito (`cacheWrite`). */
  cacheWrite?: number
  /** USD por 1M de tokens de raciocínio (`reasoning`) quando tarifado fora de `output`. */
  reasoning?: number
}

export type ModelPricingProvider = 'anthropic' | 'openai' | 'google' | 'deepseek'

export interface VerifiedModelPricing extends ModelPricingRate {
  /** Id canônico da tabela oficial. */
  modelId: string
  /** Aliases públicos exatos do mesmo modelo/tarifa. */
  aliases?: readonly string[]
  provider: ModelPricingProvider
  /** URL pública oficial de onde a tarifa foi verificada. */
  sourceUrl: string
  /** Data (ISO `YYYY-MM-DD`) da verificação da tarifa. */
  verifiedAt: string
  /** Tarifa variante por esforço (`effort`/`variant`), quando a tabela oficial diferir. */
  effortPricing?: Readonly<Record<string, ModelPricingRate>>
  /** Limite de contexto (tokens) acima do qual a faixa `longContext` se aplica. */
  longContextThresholdTokens?: number
  /** Tarifa da faixa de contexto longo (`> longContextThresholdTokens`). */
  longContext?: ModelPricingRate
  notes?: readonly string[]
}

const ANTHROPIC_PRICING_URL = 'https://docs.anthropic.com/en/docs/about-claude/pricing'
const OPENAI_PRICING_URL = 'https://openai.com/api/pricing'
const GOOGLE_GEMINI_PRICING_URL = 'https://ai.google.dev/gemini-api/docs/pricing'
const DEEPSEEK_PRICING_URL = 'https://api-docs.deepseek.com/quick_start/pricing'

export const VERIFIED_MODEL_PRICING: readonly VerifiedModelPricing[] = [
  {
    modelId: 'claude-opus-5-6',
    aliases: ['claude-opus-5-5'],
    provider: 'anthropic',
    sourceUrl: ANTHROPIC_PRICING_URL,
    verifiedAt: MODEL_PRICING_VERIFIED_AT,
    input: 4,
    output: 20,
    cacheRead: 0.2,
    cacheWrite: 5
  },
  {
    modelId: 'claude-sonnet-5-6',
    aliases: ['claude-sonnet-5-5'],
    provider: 'anthropic',
    sourceUrl: ANTHROPIC_PRICING_URL,
    verifiedAt: MODEL_PRICING_VERIFIED_AT,
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2.5
  },
  {
    modelId: 'claude-haiku-5-5',
    provider: 'anthropic',
    sourceUrl: ANTHROPIC_PRICING_URL,
    verifiedAt: MODEL_PRICING_VERIFIED_AT,
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125
  },
  {
    modelId: 'gpt-4o',
    provider: 'openai',
    sourceUrl: OPENAI_PRICING_URL,
    verifiedAt: MODEL_PRICING_VERIFIED_AT,
    input: 2.5,
    output: 10,
    cacheRead: 1.25
  },
  {
    modelId: 'gemini-3.1-pro',
    aliases: ['gemini-3.1-pro-preview'],
    provider: 'google',
    sourceUrl: GOOGLE_GEMINI_PRICING_URL,
    verifiedAt: MODEL_PRICING_VERIFIED_AT,
    input: 2,
    output: 12,
    cacheRead: 0.2,
    longContextThresholdTokens: 200_000,
    longContext: { input: 4, output: 18, cacheRead: 0.4 },
    notes: ['Raciocínio incluído em `output`. Faixa longContext acima de 200k tokens de contexto.']
  },
  {
    modelId: 'deepseek-flash',
    aliases: ['deepseek-v4.1-flash'],
    provider: 'deepseek',
    sourceUrl: DEEPSEEK_PRICING_URL,
    verifiedAt: MODEL_PRICING_VERIFIED_AT,
    input: 0.3,
    output: 1.2,
    cacheRead: 0.006,
    notes: ['Tarifa padrão/peak; off-peak documentado com 50% de desconto.']
  },
  {
    modelId: 'deepseek-v4-pro',
    aliases: ['deepseek-v4-pro-0813'],
    provider: 'deepseek',
    sourceUrl: DEEPSEEK_PRICING_URL,
    verifiedAt: MODEL_PRICING_VERIFIED_AT,
    input: 1.32,
    output: 3.96,
    cacheRead: 0.044
  }
]

const PRICING_BY_MODEL_ID = new Map<string, VerifiedModelPricing>()
for (const entry of VERIFIED_MODEL_PRICING) {
  PRICING_BY_MODEL_ID.set(entry.modelId, entry)
  for (const alias of entry.aliases ?? []) PRICING_BY_MODEL_ID.set(alias, entry)
}

const PROVIDER_PREFIXES: ReadonlySet<string> = new Set([
  'opencode-go',
  'opencode',
  'anthropic',
  'google',
  'openai',
  'deepseek',
  'antigravity',
  'gemini'
])

export interface NormalizedModelReference {
  modelId: string
  effort?: string
}

/**
 * Normalização estrita de referência de modelo: remove sufixo de esforço (`#high`/`#max`)
 * e prefixos de provedor conhecidos (`opencode-go/`, `anthropic/`, `google/`, ...).
 * Não faz fuzzy match, substring nem heurística de alias.
 */
export function normalizeModelReference(
  model: string | null | undefined,
  effort?: string | null
): NormalizedModelReference | null {
  let text = typeof model === 'string' ? model.trim().toLowerCase() : ''
  if (!text) return null
  let suffixEffort: string | undefined
  const hashIndex = text.indexOf('#')
  if (hashIndex >= 0) {
    const suffix = text.slice(hashIndex + 1).trim()
    if (suffix) suffixEffort = suffix
    text = text.slice(0, hashIndex).trim()
  }
  while (true) {
    const slashIndex = text.indexOf('/')
    if (slashIndex <= 0) break
    const prefix = text.slice(0, slashIndex).trim()
    if (!PROVIDER_PREFIXES.has(prefix)) break
    text = text.slice(slashIndex + 1).trim()
  }
  if (!text) return null
  const explicitEffort =
    typeof effort === 'string' && effort.trim() ? effort.trim().toLowerCase() : undefined
  const resolvedEffort = suffixEffort ?? explicitEffort
  return {
    modelId: text,
    ...(resolvedEffort ? { effort: resolvedEffort } : {})
  }
}

/** Busca tarifa pública oficial verificável; qualquer modelo sem tabela oficial retorna `null`. */
export function lookupVerifiedModelPricing(
  model: string | null | undefined,
  effort?: string | null
): VerifiedModelPricing | null {
  const normalized = normalizeModelReference(model, effort)
  if (!normalized) return null
  const entry = PRICING_BY_MODEL_ID.get(normalized.modelId)
  if (!entry) return null
  const effortKey = normalized.effort
  const effortRate = effortKey ? entry.effortPricing?.[effortKey] : undefined
  if (!effortRate) return entry
  return { ...entry, ...effortRate }
}

export interface EstimateTokenCostInput {
  model?: string | null
  effort?: string | null
  tokens: Partial<
    Pick<TokenUsageSummary, 'input' | 'output' | 'cacheRead' | 'cacheWrite' | 'reasoning'>
  >
  /** Contexto da rodada; acima de `longContextThresholdTokens` aplica a faixa `longContext`. */
  roundContextTokens?: number | null
}

export interface EstimatedTokenCost {
  costUsd: number
  pricing: VerifiedModelPricing
  usedLongContext: boolean
}

function positiveCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

/**
 * Estima o custo (USD) de tokens por tarifa pública oficial verificável.
 * Retorna `null` quando o modelo não tem tarifa oficial (nunca inventa `$0,00`).
 */
export function estimateTokenCostUsd(input: EstimateTokenCostInput): EstimatedTokenCost | null {
  const pricing = lookupVerifiedModelPricing(input.model, input.effort)
  if (!pricing) return null
  const contextTokens = input.roundContextTokens
  const usedLongContext =
    pricing.longContext !== undefined &&
    typeof pricing.longContextThresholdTokens === 'number' &&
    typeof contextTokens === 'number' &&
    Number.isFinite(contextTokens) &&
    contextTokens > pricing.longContextThresholdTokens
  const rate: ModelPricingRate =
    usedLongContext && pricing.longContext ? pricing.longContext : pricing
  const tokens = input.tokens ?? {}
  const inputTokens = positiveCount(tokens.input)
  const outputTokens = positiveCount(tokens.output)
  const cacheReadTokens = positiveCount(tokens.cacheRead)
  const cacheWriteTokens = positiveCount(tokens.cacheWrite)
  const reasoningTokens = positiveCount(tokens.reasoning)
  const reasoningRate = rate.reasoning !== undefined ? rate.reasoning : rate.output
  const totalUsdPerMillion =
    inputTokens * rate.input +
    outputTokens * rate.output +
    cacheReadTokens * positiveCount(rate.cacheRead) +
    cacheWriteTokens * positiveCount(rate.cacheWrite) +
    reasoningTokens * reasoningRate
  return {
    costUsd: roundUsd(totalUsdPerMillion / 1_000_000),
    pricing,
    usedLongContext
  }
}
