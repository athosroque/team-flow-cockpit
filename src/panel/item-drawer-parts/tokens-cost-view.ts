import type { PanelStrings } from '../../data/i18n'
import { formatItemCacheHitLabel, formatTokenCount, hasTokenUsage, itemCacheHitSummary } from '../../data/usage-format'
import type { CostPricingStatus, ItemCostBreakdown, ProviderTokenCostSlice, TaskFlowItem, TokenUsageSummary } from '../../types'
import { esc } from '../shared'

const MICRO_COST_THRESHOLD = 0.005
const EXACT_MICRO_THRESHOLD = 0.01

type CostLocale = 'pt-BR' | 'en'
type ProviderKey = 'opencode' | 'antigravity' | 'other'

interface SliceInfo {
  key: ProviderKey
  label: string
  slice: ProviderTokenCostSlice
  reported?: number
  estimated?: number
  tokensTotal: number
  pricedTokens: number
  unpricedTokens: number
  unpricedModels: string[]
  missingFields: Array<'thinking' | 'cacheWrite'>
  showsUnpriced: boolean
}

function positiveCost(cost: number | null | undefined): number | undefined {
  return typeof cost === 'number' && Number.isFinite(cost) && cost > 0 ? cost : undefined
}

function nonNegativeFinite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/** Custo para o card: `~$0,35` / `~$0.35`; micro-custos viram `< $0,01` / `< $0.01` (nunca `~$0,00`). */
export function formatUsdDisplay(cost: number | null | undefined, locale: CostLocale): string | undefined {
  const value = positiveCost(cost)
  if (value === undefined) return undefined
  if (value < MICRO_COST_THRESHOLD) return locale === 'en' ? '< $0.01' : '< $0,01'
  const fixed = value.toFixed(2)
  return `~$${locale === 'en' ? fixed : fixed.replace('.', ',')}`
}

/** Custo exato para tooltip: 4 casas abaixo de um centavo (`US$ 0,0023` / `$0.0023`), 2 casas acima. */
export function formatUsdExact(cost: number | null | undefined, locale: CostLocale): string | undefined {
  const value = positiveCost(cost)
  if (value === undefined) return undefined
  const digits = value < EXACT_MICRO_THRESHOLD ? 4 : 2
  const fixed = value.toFixed(digits)
  return locale === 'en' ? `$${fixed}` : `US$ ${fixed.replace('.', ',')}`
}

function tokenTotal(tokens: TokenUsageSummary | null | undefined): number {
  if (!tokens) return 0
  const fields = [tokens.input, tokens.output, tokens.cacheRead, tokens.cacheWrite, tokens.reasoning]
  return fields.reduce(
    (sum, value) => sum + (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0),
    0
  )
}

function groupThousands(value: number, locale: CostLocale): string {
  const rounded = Math.max(0, Math.round(Number.isFinite(value) ? value : 0))
  const text = String(rounded)
  return locale === 'en'
    ? text.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    : text.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

function localizedTokenCount(value: number, locale: CostLocale): string {
  const text = formatTokenCount(value)
  return locale === 'en' ? text.replace(/,/g, '.') : text
}

function providerLabel(key: ProviderKey, str: PanelStrings): string {
  if (key === 'opencode') return 'OpenCode'
  if (key === 'antigravity') return 'Antigravity'
  return str.tokensCostProviderOther
}

function describeSlice(
  key: ProviderKey,
  slice: ProviderTokenCostSlice | undefined,
  str: PanelStrings
): SliceInfo | undefined {
  if (!slice) return undefined
  const reported = positiveCost(slice.reportedCostUsd)
  const estimated = positiveCost(slice.estimatedCostUsd)
  const tokensTotal = tokenTotal(slice.tokens)
  const pricedRaw = nonNegativeFinite(slice.pricedTokens)
  const unpricedRaw = nonNegativeFinite(slice.unpricedTokens)
  const pricedTokens =
    pricedRaw ?? (reported !== undefined || estimated !== undefined ? tokensTotal : 0)
  const unpricedTokens = unpricedRaw ?? Math.max(0, tokensTotal - pricedTokens)
  const unpricedModels = Array.isArray(slice.unpricedModels)
    ? slice.unpricedModels.map((model) => String(model ?? '').trim()).filter(Boolean)
    : []
  const missingFields = Array.isArray(slice.missingFields)
    ? slice.missingFields.filter(
        (field): field is 'thinking' | 'cacheWrite' => field === 'thinking' || field === 'cacheWrite'
      )
    : []
  const showsUnpriced =
    slice.pricingStatus === 'unpriced' ||
    unpricedTokens > 0 ||
    (slice.pricingStatus === 'mixed' && reported === undefined && estimated === undefined)
  return {
    key,
    label: providerLabel(key, str),
    slice,
    reported,
    estimated,
    tokensTotal,
    pricedTokens,
    unpricedTokens,
    unpricedModels,
    missingFields,
    showsUnpriced
  }
}

function describeBreakdown(breakdown: ItemCostBreakdown, str: PanelStrings): SliceInfo[] {
  const entries: Array<[ProviderKey, ProviderTokenCostSlice | undefined]> = [
    ['opencode', breakdown.opencode],
    ['antigravity', breakdown.antigravity],
    ['other', breakdown.other]
  ]
  const slices: SliceInfo[] = []
  for (const [key, slice] of entries) {
    const info = describeSlice(key, slice, str)
    if (info) slices.push(info)
  }
  return slices
}

function computeCoveragePct(slices: SliceInfo[], itemTokens: TokenUsageSummary): number | null {
  const sliceTokens = slices.reduce((sum, info) => sum + info.tokensTotal, 0)
  const denominator = sliceTokens > 0 ? sliceTokens : tokenTotal(itemTokens)
  if (!(denominator > 0)) return null
  const priced = slices.reduce((sum, info) => sum + Math.max(0, info.pricedTokens), 0)
  const pct = Math.round((Math.min(priced, denominator) / denominator) * 100)
  return Math.max(0, Math.min(100, pct))
}

function costStatusOf(slices: SliceInfo[]): CostPricingStatus {
  const hasReported = slices.some((info) => info.reported !== undefined)
  const hasEstimated = slices.some((info) => info.estimated !== undefined)
  if (!hasReported && !hasEstimated) return 'unpriced'
  const hasUnpriced = slices.some((info) => info.showsUnpriced)
  if (hasUnpriced || (hasReported && hasEstimated)) return 'mixed'
  return hasReported ? 'reported' : 'estimated'
}

function breakdownText(
  tokens: TokenUsageSummary | null | undefined,
  locale: CostLocale,
  str: PanelStrings
): string {
  return str.tokensBreakdownLine(
    groupThousands(tokens?.input ?? 0, locale),
    groupThousands(tokens?.output ?? 0, locale),
    groupThousands(tokens?.cacheRead ?? 0, locale),
    groupThousands(tokens?.cacheWrite ?? 0, locale),
    groupThousands(tokens?.reasoning ?? 0, locale)
  )
}

function missingFieldsText(fields: Array<'thinking' | 'cacheWrite'>): string {
  return fields.map((field) => (field === 'cacheWrite' ? 'cache_write' : field)).join('/')
}

/** Conteúdo do card TOKENS & CUSTO do Drawer, com custo real, estimado, sem tarifa e Home excluída. */
export function renderItemTokensCostHtml(item: TaskFlowItem, str: PanelStrings): string {
  const locale = str.locale
  const usage = item.usage
  const tokens = usage?.tokens
  const breakdown = usage?.costBreakdown
  const sharedHomeExcluded =
    breakdown?.sharedHomeExcluded === true || usage?.principal?.excludedSharedHome === true

  if (!usage || !tokens || !hasTokenUsage(tokens)) {
    if (sharedHomeExcluded) {
      return `<span class="drawer-kpi-main"><span class="muted" title="${esc(str.tokensSharedHomeExcludedTooltip)}">—</span></span><span class="drawer-kpi-sub"><span class="prop-note item-home-excluded" data-shared-home-excluded="1" title="${esc(str.tokensSharedHomeExcludedTooltip)}">${esc(str.tokensSharedHomeExcludedEmpty)}</span></span>`
    }
    return `<span class="muted" title="${esc(str.tokensNoLocalTokensTitle)}">—</span>`
  }

  const slices = breakdown ? describeBreakdown(breakdown, str) : []
  const coveragePct =
    breakdown && slices.length > 0 ? computeCoveragePct(slices, tokens) : null
  const costStatus = breakdown && slices.length > 0 ? costStatusOf(slices) : null
  const fallbackCost = positiveCost(tokens.cost)

  const tooltipParts: string[] = [breakdownText(tokens, locale, str)]
  if (usage.principal?.chatId) {
    tooltipParts.push(str.tokensTooltipPrincipalChat(usage.principal.chatId))
  }
  if (usage.principal?.tokens && hasTokenUsage(usage.principal.tokens)) {
    const principalTokens = usage.principal.tokens
    const inline = `↑${localizedTokenCount(principalTokens.input, locale)} ↓${localizedTokenCount(principalTokens.output, locale)}`
    tooltipParts.push(str.tokensTooltipPrincipalTokens(inline))
  }
  const handoffCount = Array.isArray(usage.delegatedSessions) ? usage.delegatedSessions.length : 0
  if (handoffCount > 0) tooltipParts.push(str.tokensTooltipHandoffCount(handoffCount))

  if (breakdown && slices.length > 0) {
    for (const info of slices) {
      tooltipParts.push(
        str.tokensProviderTokensLabel(info.label, breakdownText(info.slice.tokens, locale, str))
      )
      if (info.reported !== undefined) {
        const exact = formatUsdExact(info.reported, locale)
        if (exact) tooltipParts.push(str.tokensCostReportedLine(info.label, exact))
      }
      if (info.estimated !== undefined) {
        const exact = formatUsdExact(info.estimated, locale)
        if (exact) tooltipParts.push(str.tokensCostEstimatedLine(info.label, exact))
      }
      if (info.showsUnpriced || info.unpricedModels.length > 0) {
        tooltipParts.push(str.tokensCostUnpricedLine(info.label, info.unpricedModels.join(', ')))
      }
      if (info.key === 'antigravity' && info.missingFields.length > 0) {
        tooltipParts.push(
          str.tokensAntigravityMissingFieldsNote(missingFieldsText(info.missingFields))
        )
      }
    }
    if (costStatus === 'reported') {
      const reportedLabels = slices.filter((info) => info.reported !== undefined).map((info) => info.label)
      if (reportedLabels.length === 1) {
        tooltipParts.push(str.tokensCostReportedTooltip(reportedLabels[0], coveragePct))
      }
    } else if (costStatus === 'estimated') {
      const estimatedLabels = slices.filter((info) => info.estimated !== undefined).map((info) => info.label)
      if (estimatedLabels.length === 1) {
        tooltipParts.push(str.tokensCostEstimatedTooltip(estimatedLabels[0], coveragePct))
      }
    }
    if (coveragePct !== null) tooltipParts.push(str.tokensCostCoverageNote(coveragePct))
  } else if (fallbackCost !== undefined) {
    const exact = formatUsdExact(fallbackCost, locale)
    if (exact) tooltipParts.push(str.tokensCostFallbackReportedLine(exact))
  }
  if (sharedHomeExcluded) tooltipParts.push(str.tokensSharedHomeExcludedTooltip)
  const tooltip = tooltipParts.join(' · ')

  const sharedAttr = sharedHomeExcluded ? ' data-shared-home-excluded="1"' : ''
  const coverageAttr = coveragePct !== null ? ` data-cost-coverage-pct="${coveragePct}"` : ''
  let costHtml = ''
  if (breakdown && slices.length > 0 && costStatus !== null) {
    if (costStatus === 'unpriced') {
      costHtml = `<span class="drawer-cost drawer-cost-unpriced" data-cost-status="unpriced"${coverageAttr}${sharedAttr} title="${esc(tooltip)}">${esc(str.tokensCostUnpriced)}</span>`
    } else {
      const slicesWithCost = slices.filter(
        (info) => info.reported !== undefined || info.estimated !== undefined
      )
      const unpricedSlices = slices.filter((info) => info.showsUnpriced)
      const anyEstimated = slices.some((info) => info.estimated !== undefined)
      const needsProviderLabel = slicesWithCost.length > 1 || unpricedSlices.length > 0
      const costParts: string[] = []
      for (const info of slicesWithCost) {
        const fragments: string[] = []
        if (info.reported !== undefined) {
          const display = formatUsdDisplay(info.reported, locale)
          if (display) {
            fragments.push(`${display}${anyEstimated ? ` ${str.tokensCostActualTag}` : ''}`)
          }
        }
        if (info.estimated !== undefined) {
          const display = formatUsdDisplay(info.estimated, locale)
          if (display) fragments.push(`${display} ${str.tokensCostEstimatedTag}`)
        }
        if (fragments.length === 0) continue
        const text = fragments.map((fragment) => esc(fragment)).join(' · ')
        if (needsProviderLabel) {
          costParts.push(`<span class="drawer-cost-provider">${esc(info.label)} ${text}</span>`)
        } else {
          costParts.push(text)
        }
      }
      for (const info of unpricedSlices) {
        costParts.push(
          `<span class="drawer-cost-unpriced">${esc(str.tokensCostProviderUnpriced(info.label))}</span>`
        )
      }
      const sep = '<span class="drawer-cost-sep" aria-hidden="true"> · </span>'
      costHtml = `<span class="drawer-cost" data-cost-status="${costStatus}"${coverageAttr}${sharedAttr} title="${esc(tooltip)}">${costParts.join(sep)}</span>`
    }
  } else if (fallbackCost !== undefined) {
    const display = formatUsdDisplay(fallbackCost, locale)
    if (display) {
      costHtml = `<span class="drawer-cost" data-cost-status="reported"${sharedAttr} title="${esc(tooltip)}">${esc(display)}</span>`
    }
  }

  const tokenSeparator = '<span class="exec-token-sep" aria-hidden="true"> · </span>'
  const tokenSegments = [
    `<span class="exec-token-seg">${esc(`↑ ${localizedTokenCount(tokens.input, locale)}`)}</span>`,
    `<span class="exec-token-seg">${esc(`↓ ${localizedTokenCount(tokens.output, locale)}`)}</span>`
  ].join(tokenSeparator)
  const tokensHtml = `<span class="exec-tokens" title="${esc(tooltip)}">${tokenSegments}</span>`

  const cacheHitLabel = formatItemCacheHitLabel(itemCacheHitSummary(tokens), locale)
  const subParts: string[] = []
  if (cacheHitLabel) {
    subParts.push(
      `<span class="prop-note item-cache-hit" title="${esc(cacheHitLabel)}">${esc(cacheHitLabel)}</span>`
    )
  }
  if (!cacheHitLabel && Number.isFinite(tokens.cacheRead) && tokens.cacheRead > 0) {
    const label = str.tokensCacheReadLabel(localizedTokenCount(tokens.cacheRead, locale))
    subParts.push(`<span class="prop-note">${esc(label)}</span>`)
  }
  if (Number.isFinite(tokens.cacheWrite) && tokens.cacheWrite > 0) {
    const label = str.tokensCacheWrittenNote(localizedTokenCount(tokens.cacheWrite, locale))
    subParts.push(`<span class="prop-note">${esc(label)}</span>`)
  }
  if (Number.isFinite(tokens.reasoning) && tokens.reasoning > 0) {
    const label = str.tokensReasoningLabel(localizedTokenCount(tokens.reasoning, locale))
    subParts.push(
      `<span class="prop-note item-reasoning-note" title="${esc(str.tokensReasoningTooltip)}">${esc(label)}</span>`
    )
  }
  if (sharedHomeExcluded) {
    subParts.push(
      `<span class="prop-note item-home-excluded" data-shared-home-excluded="1" title="${esc(str.tokensSharedHomeExcludedTooltip)}">${esc(str.tokensSharedHomeExcludedShort)}</span>`
    )
  }
  const subHtml =
    subParts.length > 0 ? `<span class="drawer-kpi-sub">${subParts.join('')}</span>` : ''
  return `<span class="drawer-kpi-main">${tokensHtml}${costHtml}</span>${subHtml}`
}
