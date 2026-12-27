// Separação de custo/tokens por provedor (OpenCode vs Antigravity vs outros) do item.
// Nunca inventa tarifa: custo estimado só com tabela pública oficial verificável
// (`model-pricing.ts`); modelos sem tabela caem em `unpricedTokens`/`unpricedModels`.
import type {
  CostPricingStatus,
  ItemCostBreakdown,
  ProviderTokenCostSlice,
  TokenUsageSummary
} from '../../types'
import { estimateTokenCostUsd } from '../model-pricing'
import { emptyTokens, type ParsedTokenRound } from './rounds-cache'

export type CostBreakdownProvider = 'opencode' | 'antigravity' | 'other'

export interface ItemCostBreakdownSource {
  /** Rodadas já deduplicadas do item (worker/dispatch, principal ou sessão delegada). */
  rounds: readonly ParsedTokenRound[]
  /** Modelo de fallback da fonte (dispatch/sessão) quando a rodada não traz modelo. */
  model?: string
  effort?: string
}

export interface BuildItemCostBreakdownInput {
  sources: readonly ItemCostBreakdownSource[]
  sharedHomeExcluded?: boolean
  excludedHomeCount?: number
}

interface ProviderAccumulator {
  tokens: TokenUsageSummary
  reportedCostUsd: number
  estimatedCostUsd: number
  pricedTokens: number
  unpricedTokens: number
  unpricedModels: Set<string>
  hasTokens: boolean
}

function createAccumulator(): ProviderAccumulator {
  return {
    tokens: emptyTokens(),
    reportedCostUsd: 0,
    estimatedCostUsd: 0,
    pricedTokens: 0,
    unpricedTokens: 0,
    unpricedModels: new Set<string>(),
    hasTokens: false
  }
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000_000) / 1_000_000_000
}

function roundProvider(
  entry: ParsedTokenRound,
  fallbackModel: string | undefined
): CostBreakdownProvider {
  if (
    entry.provider === 'opencode' ||
    entry.provider === 'antigravity' ||
    entry.provider === 'other'
  ) {
    return entry.provider
  }
  const model = (entry.model ?? fallbackModel ?? '').trim().toLowerCase()
  if (model.startsWith('antigravity') || model.startsWith('gemini')) return 'antigravity'
  return 'opencode'
}

function tokensOfRound(entry: ParsedTokenRound): TokenUsageSummary {
  return {
    input: entry.round.input,
    output: entry.round.output,
    cacheRead: entry.round.cacheRead,
    cacheWrite: entry.round.cacheWrite,
    reasoning: entry.reasoning
  }
}

function totalTokensOf(tokens: TokenUsageSummary): number {
  return (
    tokens.input +
    tokens.output +
    tokens.cacheRead +
    tokens.cacheWrite +
    tokens.reasoning
  )
}

function addTokens(target: TokenUsageSummary, source: TokenUsageSummary): void {
  target.input += source.input
  target.output += source.output
  target.cacheRead += source.cacheRead
  target.cacheWrite += source.cacheWrite
  target.reasoning += source.reasoning
}

function finalizeSlice(
  acc: ProviderAccumulator,
  isAntigravity: boolean
): ProviderTokenCostSlice | undefined {
  const tokens: TokenUsageSummary = {
    input: Math.round(acc.tokens.input),
    output: Math.round(acc.tokens.output),
    cacheRead: Math.round(acc.tokens.cacheRead),
    cacheWrite: Math.round(acc.tokens.cacheWrite),
    reasoning: Math.round(acc.tokens.reasoning)
  }
  const reportedCostUsd = roundUsd(acc.reportedCostUsd)
  const estimatedCostUsd = roundUsd(acc.estimatedCostUsd)
  const pricedTokens = Math.round(acc.pricedTokens)
  const unpricedTokens = Math.round(acc.unpricedTokens)
  if (
    pricedTokens + unpricedTokens <= 0 &&
    reportedCostUsd <= 0 &&
    estimatedCostUsd <= 0
  ) {
    return undefined
  }
  const hasReported = reportedCostUsd > 0
  const hasEstimated = estimatedCostUsd > 0
  const hasUnpriced = unpricedTokens > 0
  let pricingStatus: CostPricingStatus
  if (hasReported && !hasEstimated && !hasUnpriced) pricingStatus = 'reported'
  else if (!hasReported && hasEstimated && !hasUnpriced) pricingStatus = 'estimated'
  else if (!hasReported && !hasEstimated) pricingStatus = 'unpriced'
  else pricingStatus = 'mixed'
  const unpricedModels = [...acc.unpricedModels].sort()
  return {
    tokens,
    ...(hasReported ? { reportedCostUsd } : {}),
    ...(hasEstimated ? { estimatedCostUsd } : {}),
    pricedTokens,
    unpricedTokens,
    pricingStatus,
    ...(unpricedModels.length > 0 ? { unpricedModels } : {}),
    ...(isAntigravity && acc.hasTokens
      ? { missingFields: ['thinking', 'cacheWrite'] as Array<'thinking' | 'cacheWrite'> }
      : {})
  }
}

export function buildItemCostBreakdown(
  input: BuildItemCostBreakdownInput
): ItemCostBreakdown | undefined {
  const accumulators: Record<CostBreakdownProvider, ProviderAccumulator> = {
    opencode: createAccumulator(),
    antigravity: createAccumulator(),
    other: createAccumulator()
  }
  for (const source of input.sources) {
    for (const entry of source.rounds) {
      const provider = roundProvider(entry, source.model)
      const roundTokens = tokensOfRound(entry)
      const tokenCount = totalTokensOf(roundTokens)
      if (tokenCount <= 0 && !(entry.cost > 0)) continue
      const acc = accumulators[provider]
      addTokens(acc.tokens, roundTokens)
      if (tokenCount > 0) acc.hasTokens = true
      const model = entry.model?.trim() || source.model?.trim() || undefined
      if (provider === 'opencode') {
        if (entry.cost > 0) {
          acc.reportedCostUsd += entry.cost
          acc.pricedTokens += tokenCount
        } else {
          const estimate = estimateTokenCostUsd({
            model,
            effort: source.effort,
            tokens: roundTokens,
            roundContextTokens: entry.round.context
          })
          if (estimate) {
            acc.estimatedCostUsd += estimate.costUsd
            acc.pricedTokens += tokenCount
          } else {
            acc.unpricedTokens += tokenCount
            acc.unpricedModels.add(model ?? 'unknown')
          }
        }
      } else if (provider === 'antigravity') {
        const estimate = estimateTokenCostUsd({
          model,
          effort: source.effort,
          tokens: roundTokens,
          roundContextTokens: entry.round.context
        })
        if (estimate) {
          acc.estimatedCostUsd += estimate.costUsd
          acc.pricedTokens += tokenCount
        } else {
          acc.unpricedTokens += tokenCount
          acc.unpricedModels.add(model ?? 'unknown')
        }
      } else if (entry.cost > 0) {
        acc.reportedCostUsd += entry.cost
        acc.pricedTokens += tokenCount
      } else {
        acc.unpricedTokens += tokenCount
        acc.unpricedModels.add(model ?? 'unknown')
      }
    }
  }
  const breakdown: ItemCostBreakdown = {}
  const opencode = finalizeSlice(accumulators.opencode, false)
  if (opencode) breakdown.opencode = opencode
  const antigravity = finalizeSlice(accumulators.antigravity, true)
  if (antigravity) breakdown.antigravity = antigravity
  const other = finalizeSlice(accumulators.other, false)
  if (other) breakdown.other = other
  if (input.sharedHomeExcluded) {
    breakdown.sharedHomeExcluded = true
    breakdown.excludedHomeCount = Math.max(
      1,
      Math.max(0, Math.round(input.excludedHomeCount ?? 0))
    )
  }
  return Object.keys(breakdown).length > 0 ? breakdown : undefined
}
