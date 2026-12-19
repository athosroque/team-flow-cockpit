// Helpers browser-safe para o gráfico rodada a rodada: limite de contexto, faixas de cor,
// formatação das pills/tooltips e persistência local da preferência (mesmo padrão do bot-view).
import type { TokenRound, TokenRoundSeries, TokenUsageSummary } from '../types'
import type { StorageLike } from './bot-view'

export const CONTEXT_LIMIT_OPTIONS = [1_000_000, 512_000, 256_000] as const
export type ContextLimit = (typeof CONTEXT_LIMIT_OPTIONS)[number]
export const DEFAULT_CONTEXT_LIMIT: ContextLimit = 1_000_000
export const CONTEXT_LIMIT_STORAGE_KEY = 'team-flow-cockpit:context-limit:v1'
export const DEFAULT_ROUND_BARS = 16
export type ContextTier = 'ok' | 'warn' | 'bad'
export type BotContextHealth = 'green' | 'yellow' | 'orange'
export const BOT_CONTEXT_YELLOW_TOKENS = 150_000
export const BOT_CONTEXT_ORANGE_TOKENS = 250_000
export const BOT_CONTEXT_YELLOW_PCT = 60
export const BOT_CONTEXT_ORANGE_PCT = 75
export const BOT_REFERENCE_ALERT_TOKENS = 250_000
export const BOT_SHARED_SCALE_FLOOR_TOKENS = 260_000
export const BOT_SHARED_SCALE_MARGIN = 1.15

function defaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis === 'undefined') return null
    const candidate = (globalThis as { localStorage?: StorageLike }).localStorage
    if (
      !candidate ||
      typeof candidate.getItem !== 'function' ||
      typeof candidate.setItem !== 'function'
    ) {
      return null
    }
    return candidate
  } catch {
    return null
  }
}

function decimalComma(value: number, digits: number): string {
  return value.toFixed(digits).replace('.', ',')
}

/** Compactação da prévia: `43,96M`, `1,30M`, `1M` (múltiplo exato), `362,2k`, `999`. */
export function formatRoundToken(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—'
  if (value >= 1_000_000) {
    if (value % 1_000_000 === 0) return `${value / 1_000_000}M`
    return `${decimalComma(value / 1_000_000, 2)}M`
  }
  if (value >= 1_000) return `${decimalComma(value / 1_000, 1)}k`
  return String(Math.round(value))
}

export function normalizeContextLimit(value: unknown): ContextLimit {
  const numeric = typeof value === 'number' ? value : Number(value)
  for (const option of CONTEXT_LIMIT_OPTIONS) {
    if (numeric === option) return option
  }
  return DEFAULT_CONTEXT_LIMIT
}

export function contextLimitLabel(limit: number): string {
  if (limit === 1_000_000) return '1M'
  if (limit === 512_000) return '512k'
  if (limit === 256_000) return '256k'
  return formatRoundToken(limit)
}

export function loadSavedContextLimit(storage?: StorageLike | null): ContextLimit {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return DEFAULT_CONTEXT_LIMIT
  try {
    const raw = target.getItem(CONTEXT_LIMIT_STORAGE_KEY)
    if (!raw) return DEFAULT_CONTEXT_LIMIT
    return normalizeContextLimit(Number(raw))
  } catch {
    return DEFAULT_CONTEXT_LIMIT
  }
}

export function saveContextLimit(
  limit: number,
  storage?: StorageLike | null
): boolean {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return false
  try {
    target.setItem(CONTEXT_LIMIT_STORAGE_KEY, String(normalizeContextLimit(limit)))
    return true
  } catch {
    return false
  }
}

/** Faixas contratadas: `<50%` ok/verde, `>=50%` laranja, `>=75%` vermelho. */
export function contextTier(context: number, limit: number): ContextTier {
  if (
    !Number.isFinite(context) ||
    !Number.isFinite(limit) ||
    limit <= 0 ||
    context < 0
  ) {
    return 'ok'
  }
  if (context >= limit * 0.75) return 'bad'
  if (context >= limit * 0.5) return 'warn'
  return 'ok'
}

export function contextTierLabel(tier: ContextTier): string {
  if (tier === 'warn') return 'atenção'
  if (tier === 'bad') return 'crítico'
  return 'ok'
}

export function contextPercentValue(context: number, limit: number): number {
  if (
    !Number.isFinite(context) ||
    !Number.isFinite(limit) ||
    limit <= 0 ||
    context < 0
  ) {
    return 0
  }
  return (context / limit) * 100
}

/** Percentual do limite como na prévia: `37%`, `53%`, `104%`, `9,7%`. */
export function formatContextPercent(context: number, limit: number): string {
  if (!Number.isFinite(context) || !Number.isFinite(limit) || limit <= 0) return '—'
  const percent = contextPercentValue(context, limit)
  if (percent >= 100) return `${Math.round(percent)}%`
  const digits = percent >= 10 ? 0 : 1
  return `${percent.toFixed(digits).replace('.', ',')}%`
}

/** Texto do pill/medidor: `372,2k / 1M · 37%`. */
export function formatContextSummary(context: number, limit: number): string {
  return `${formatRoundToken(context)} / ${contextLimitLabel(limit)} · ${formatContextPercent(context, limit)}`
}

/** Pill de tokens com cache reaproveitado: `↑1,30M ♻43,96M ↓62,2k`. */
export function formatTokenUsageWithCache(tokens: TokenUsageSummary): string {
  return `↑${formatRoundToken(tokens.input)} ♻${formatRoundToken(tokens.cacheRead)} ↓${formatRoundToken(tokens.output)}`
}

export function formatRoundCount(count: number): string {
  const safe = Number.isFinite(count) && count > 0 ? Math.round(count) : 0
  return `${safe} ${safe === 1 ? 'rodada' : 'rodadas'}`
}

/** Número (1-based) no escopo completo, mesmo quando o payload traz só as últimas rodadas. */
export function roundNumberAt(series: TokenRoundSeries, index: number): number {
  return series.total - series.rounds.length + index + 1
}

/** Resumo do escopo para tooltip/expansão: mediana, pico, última e total de rodadas. */
export function formatSeriesSummary(series: TokenRoundSeries, limit: number): string {
  return [
    formatRoundCount(series.total),
    `mediana ${formatRoundToken(series.medianContext)}`,
    `pico ${formatRoundToken(series.peakContext)} (#${series.peakRound} · ${formatContextPercent(series.peakContext, limit)} de ${contextLimitLabel(limit)})`,
    `última ${formatRoundToken(series.lastContext)} (${formatContextPercent(series.lastContext, limit)})`
  ].join(' · ')
}

/** Tooltip de uma barra: rodada, horário BRT (quando informado), ♻, novo, contexto e saída. */
export function formatRoundTooltip(
  roundNumber: number,
  round: TokenRound,
  limit: number,
  timeText?: string
): string {
  const when = timeText ? ` · ${timeText}` : ''
  const tier = contextTier(round.context, limit)
  return [
    `Rodada #${roundNumber}${when}`,
    `♻ da rodada passada: ${formatRoundToken(round.cacheRead)}`,
    `+ novo: ${formatRoundToken(round.input)}`,
    `= contexto: ${formatRoundToken(round.context)} (${formatContextPercent(round.context, limit)} de ${contextLimitLabel(limit)}) · ${contextTierLabel(tier)}`,
    `↓ saída: ${formatRoundToken(round.output)}`
  ].join('\n')
}

/** Rótulo de teto/escala: `1M`, `512k`, `390k`, `200k`, `1,05M`. */
export function formatCapLabel(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '—'
  if (tokens >= 1_000_000) {
    const millions = tokens / 1_000_000
    if (Math.abs(millions - Math.round(millions)) < 0.005) return `${Math.round(millions)}M`
    return `${decimalComma(millions, millions >= 10 ? 1 : 2)}M`
  }
  const thousands = tokens / 1000
  if (Math.abs(thousands - Math.round(thousands)) < 0.05) return `${Math.round(thousands)}k`
  return `${decimalComma(thousands, 1)}k`
}

/** Teto efetivo do card: menor entre o CTX selecionado e a janela real do modelo. */
export function effectiveContextCap(
  selectedLimit: number,
  modelContextLimit?: number | null
): number {
  const base =
    Number.isFinite(selectedLimit) && selectedLimit > 0 ? selectedLimit : DEFAULT_CONTEXT_LIMIT
  if (
    typeof modelContextLimit === 'number' &&
    Number.isFinite(modelContextLimit) &&
    modelContextLimit > 0
  ) {
    return Math.min(base, modelContextLimit)
  }
  return base
}

/** Saúde prática de contexto: verde <150k e <60%; amarelo 150k–250k ou 60%–75%; laranja >=250k ou >=75%. */
export function botContextHealth(
  context: number,
  effectiveCap: number
): BotContextHealth {
  if (!Number.isFinite(context) || context < 0) return 'green'
  const pct =
    Number.isFinite(effectiveCap) && effectiveCap > 0 ? (context / effectiveCap) * 100 : 0
  if (context >= BOT_CONTEXT_ORANGE_TOKENS || pct >= BOT_CONTEXT_ORANGE_PCT) return 'orange'
  if (context >= BOT_CONTEXT_YELLOW_TOKENS || pct >= BOT_CONTEXT_YELLOW_PCT) return 'yellow'
  return 'green'
}

/** Referência de alerta: 250k ou 75% do teto real quando o teto é menor que 250k. */
export function contextReferenceThreshold(effectiveCap: number): number {
  const cap =
    Number.isFinite(effectiveCap) && effectiveCap > 0 ? effectiveCap : DEFAULT_CONTEXT_LIMIT
  return cap < BOT_REFERENCE_ALERT_TOKENS
    ? Math.round(cap * (BOT_CONTEXT_ORANGE_PCT / 100))
    : BOT_REFERENCE_ALERT_TOKENS
}

/** Escala comum dos mini-gráficos: piso 260k, ~15% acima do maior pico visível, arredondada para 10k, limitada ao CTX. */
export function computeSharedChartScale(
  peaks: readonly (number | null | undefined)[],
  selectedLimit: number
): number {
  const base =
    Number.isFinite(selectedLimit) && selectedLimit > 0 ? selectedLimit : DEFAULT_CONTEXT_LIMIT
  let maxPeak = BOT_SHARED_SCALE_FLOOR_TOKENS
  for (const peak of peaks) {
    if (typeof peak === 'number' && Number.isFinite(peak) && peak > maxPeak) maxPeak = peak
  }
  const rounded = Math.ceil((maxPeak * BOT_SHARED_SCALE_MARGIN) / 10_000) * 10_000
  return Math.min(base, rounded)
}

export interface BotTokenUsageParts {
  up: string
  cache: string
  down: string
}

export function botTokenUsageParts(tokens: TokenUsageSummary): BotTokenUsageParts {
  return {
    up: formatRoundToken(tokens.input),
    cache: formatRoundToken(tokens.cacheRead),
    down: formatRoundToken(tokens.output)
  }
}

/** Pílula de tokens do card: `↑ 302,0k · ↻ 5,27M · ↓ 25,0k`. */
export function formatBotTokenUsage(tokens: TokenUsageSummary): string {
  const parts = botTokenUsageParts(tokens)
  return `↑ ${parts.up} · ↻ ${parts.cache} · ↓ ${parts.down}`
}

/** Texto do pill/medidor do card: `138,0k / 200k · 69%`. */
export function formatBotContextSummary(context: number, effectiveCap: number): string {
  return `${formatRoundToken(context)} / ${formatCapLabel(effectiveCap)} · ${formatContextPercent(context, effectiveCap)}`
}

interface CacheMissRoundLike {
  input: number
  cacheRead: number
  context: number
}

/**
 * Cache miss real: rodada > 1 cujo contexto foi quase todo reenviado como entrada nova
 * e o cache_read caiu bruscamente (>=75% de queda sobre cache relevante) ou a rodada
 * anterior já era miss e o cache atual segue mínimo. Nunca marca a 1ª rodada.
 */
export function detectCacheMissRound(
  round: CacheMissRoundLike,
  previous: CacheMissRoundLike | undefined,
  roundNumber: number,
  previousWasMiss = false
): boolean {
  if (!Number.isFinite(roundNumber) || roundNumber <= 1 || !previous) return false
  if (!Number.isFinite(round.context) || round.context <= 0) return false
  if (!Number.isFinite(round.input) || !Number.isFinite(round.cacheRead)) return false
  const inputRatio = round.input / round.context
  const cacheRatio = round.cacheRead / round.context
  if (inputRatio < 0.6 || cacheRatio > 0.35) return false
  if (
    Number.isFinite(previous.cacheRead) &&
    previous.cacheRead >= 4096 &&
    round.cacheRead <= previous.cacheRead * 0.25
  ) {
    return true
  }
  return previousWasMiss && cacheRatio <= 0.15
}

export interface BotRoundTooltipOptions {
  cacheMiss?: boolean
  firstTurn?: boolean
  timeText?: string
}

/** Tooltip de uma barra do card: rodada, horário BRT, contexto/teto, cache, novo e explicação de cache miss. */
export function formatBotRoundTooltip(
  botName: string,
  roundNumber: number,
  round: Pick<TokenRound, 'input' | 'cacheRead' | 'cacheWrite' | 'context' | 'output'>,
  effectiveCap: number,
  options: BotRoundTooltipOptions = {}
): string {
  const when = options.timeText ? ` · ${options.timeText}` : ''
  const lines = [
    `${botName} · Rodada #${roundNumber}${when}`,
    `Contexto: ${formatRoundToken(round.context)} (${formatContextPercent(round.context, effectiveCap)} de ${formatCapLabel(effectiveCap)})`,
    [
      `Cache reaproveitado: ${formatRoundToken(round.cacheRead)}`,
      `Novo: ${formatRoundToken(round.input)}`,
      ...(round.cacheWrite > 0 ? [`Cache escrito: ${formatRoundToken(round.cacheWrite)}`] : []),
      `Saída: ${formatRoundToken(round.output)}`
    ].join(' · ')
  ]
  if (options.cacheMiss) {
    lines.push(
      '⚠ Cache miss: contexto reenviado como entrada nova (cache anterior não reaproveitado).'
    )
  } else if (options.firstTurn) {
    lines.push('1ª rodada da sessão (normal não ter cache ainda).')
  }
  return lines.join('\n')
}
