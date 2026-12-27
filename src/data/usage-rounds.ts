// Helpers browser-safe para o gráfico rodada a rodada: limite de contexto, faixas de cor,
// formatação das pills/tooltips e persistência local da preferência (mesmo padrão do bot-view).
import type { TokenRound, TokenRoundSeries, TokenUsageSummary } from '../types'

export const DEFAULT_CONTEXT_LIMIT = 1_000_000
export const DEFAULT_ROUND_BARS = 16
export const CONTEXT_RING_SIZE = 46
export const CONTEXT_RING_CENTER = 23
export const CONTEXT_RING_RADIUS = 18
export const CONTEXT_RING_CIRCUMFERENCE = 2 * Math.PI * CONTEXT_RING_RADIUS
export type BotContextHealth = 'green' | 'yellow' | 'orange' | 'red'
export type ContextTier = BotContextHealth
export const BOT_CONTEXT_GREEN_MAX_PCT = 45
export const BOT_CONTEXT_YELLOW_MAX_PCT = 60
export const BOT_CONTEXT_ORANGE_MAX_PCT = 90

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

/** Faixas unificadas (card, subcard e Drawer): verde <=45%, amarelo <=60%, laranja <=90%, vermelho >90%. */
export function contextTier(context: number, limit: number): ContextTier {
  return botContextHealth(context, limit)
}

export function contextTierLabel(tier: ContextTier): string {
  if (tier === 'red') return 'crítico'
  if (tier === 'orange') return 'alerta'
  if (tier === 'yellow') return 'atenção'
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
  return `${formatRoundToken(context)} / ${formatCapLabel(limit)} · ${formatContextPercent(context, limit)}`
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
    `pico ${formatRoundToken(series.peakContext)} (#${series.peakRound} · ${formatContextPercent(series.peakContext, limit)} de ${formatCapLabel(limit)})`,
    `última ${formatRoundToken(series.lastContext)} (${formatContextPercent(series.lastContext, limit)})`
  ].join(' · ')
}

/** Tooltip de uma barra: `#N`, horário BRT, ctx, ↑ novo, ↻ cache, ↓ saída e faixa. */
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
    `ctx: ${formatRoundToken(round.context)} (${formatContextPercent(round.context, limit)} de ${formatCapLabel(limit)}) · ${contextTierLabel(tier)}`,
    `↑ novo: ${formatRoundToken(round.input)} · ↻ cache: ${formatRoundToken(round.cacheRead)} · ↓ saída: ${formatRoundToken(round.output)}`,
    ...(round.cacheMiss ? ['⚠ cache miss: contexto reenviado como entrada nova (cache anterior não reaproveitado).'] : []),
    ...(roundNumber === 1 ? ['1ª rodada da sessão (normal não ter cache ainda).'] : [])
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

/** Teto real do card: janela do modelo quando conhecida; 1M como padrão. */
export function effectiveContextCap(modelContextLimit?: number | null): number {
  if (
    typeof modelContextLimit === 'number' &&
    Number.isFinite(modelContextLimit) &&
    modelContextLimit > 0
  ) {
    return modelContextLimit
  }
  return DEFAULT_CONTEXT_LIMIT
}

/** Saúde prática de contexto por % do teto real: verde <=45%, amarelo <=60%, laranja <=90%, vermelho >90%. */
export function botContextHealth(
  context: number,
  effectiveCap: number
): BotContextHealth {
  if (
    !Number.isFinite(context) ||
    context < 0 ||
    !Number.isFinite(effectiveCap) ||
    effectiveCap <= 0
  ) {
    return 'green'
  }
  if (context * 100 > effectiveCap * BOT_CONTEXT_ORANGE_MAX_PCT) return 'red'
  if (context * 100 > effectiveCap * BOT_CONTEXT_YELLOW_MAX_PCT) return 'orange'
  if (context * 100 > effectiveCap * BOT_CONTEXT_GREEN_MAX_PCT) return 'yellow'
  return 'green'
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

export interface ContextRingModel {
  hasData: boolean
  isEmpty: boolean
  /** `true` quando a série é uma sessão limpa (pós-`/clear` ou virgem): `0%`, 0 rodadas. */
  clean: boolean
  /** `providerContextBoundary.clearedAt` (ms UTC) quando a limpeza veio de `/clear`. */
  clearedAtMs?: number
  tier: ContextTier | null
  percent: number
  dash: number
  circumference: number
  percentText: string
  readoutText: string
  summaryText: string
}

export function contextRingToneClass(tier: ContextTier | null): string {
  return tier ? `ctx-tone-${tier}` : 'ctx-tone-neutral'
}

export function contextRingDashArray(
  model: Pick<ContextRingModel, 'dash' | 'circumference'>
): string {
  const circumference =
    Number.isFinite(model.circumference) && model.circumference > 0
      ? model.circumference
      : CONTEXT_RING_CIRCUMFERENCE
  const rawDash = Number.isFinite(model.dash) ? model.dash : 0
  const dash = Math.min(circumference, Math.max(0, rawDash))
  return `${dash.toFixed(1)} ${circumference.toFixed(1)}`
}

/**
 * Modelo do anel radial de contexto (Opção C): usa apenas dados reais da série.
 * Sem dados/teto inválido cai em estado neutro (`—`) e nunca produz NaN no `stroke-dasharray`.
 */
export function buildContextRingModel(
  series:
    | (Pick<TokenRoundSeries, 'total' | 'lastContext'> &
        Partial<Pick<TokenRoundSeries, 'clean' | 'clearedAtMs' | 'contextBoundary'>>)
    | null
    | undefined,
  limit: number | null | undefined
): ContextRingModel {
  const circumference = CONTEXT_RING_CIRCUMFERENCE
  const cap = typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? limit : null
  const rawContext = series?.lastContext
  const clearedAtMs =
    typeof series?.clearedAtMs === 'number' && Number.isFinite(series.clearedAtMs)
      ? series.clearedAtMs
      : undefined
  if (series?.clean === true) {
    const summary = cap === null ? '0 / —' : `0 / ${formatCapLabel(cap)}`
    return {
      hasData: true,
      isEmpty: false,
      clean: true,
      ...(clearedAtMs !== undefined ? { clearedAtMs } : {}),
      tier: 'green',
      percent: 0,
      dash: 0,
      circumference,
      percentText: '0%',
      readoutText: `ctx ${summary}`,
      summaryText: summary
    }
  }
  const hasSeries = Boolean(series && Number.isFinite(series.total) && series.total > 0)
  const context =
    hasSeries && typeof rawContext === 'number' && Number.isFinite(rawContext) && rawContext >= 0
      ? rawContext
      : null
  if (context === null) {
    return {
      hasData: false,
      isEmpty: true,
      clean: false,
      ...(clearedAtMs !== undefined ? { clearedAtMs } : {}),
      tier: null,
      percent: 0,
      dash: 0,
      circumference,
      percentText: '—',
      readoutText: 'ctx —',
      summaryText: '—'
    }
  }
  if (cap === null) {
    const used = formatRoundToken(context)
    return {
      hasData: true,
      isEmpty: true,
      clean: false,
      ...(clearedAtMs !== undefined ? { clearedAtMs } : {}),
      tier: null,
      percent: 0,
      dash: 0,
      circumference,
      percentText: '—',
      readoutText: `ctx ${used} / —`,
      summaryText: `${used} / —`
    }
  }
  const summary = `${formatRoundToken(context)} / ${formatCapLabel(cap)}`
  if (context <= 0) {
    return {
      hasData: true,
      isEmpty: true,
      clean: false,
      ...(clearedAtMs !== undefined ? { clearedAtMs } : {}),
      tier: null,
      percent: 0,
      dash: 0,
      circumference,
      percentText: formatContextPercent(context, cap),
      readoutText: `ctx ${summary}`,
      summaryText: summary
    }
  }
  const percentRaw = (context / cap) * 100
  const percent = Math.min(100, Math.max(0, percentRaw))
  const visualPercent = Math.max(3, percent)
  return {
    hasData: true,
    isEmpty: false,
    clean: false,
    ...(clearedAtMs !== undefined ? { clearedAtMs } : {}),
    tier: contextTier(context, cap),
    percent,
    dash: (visualPercent / 100) * circumference,
    circumference,
    percentText: formatContextPercent(context, cap),
    readoutText: `ctx ${summary}`,
    summaryText: summary
  }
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

/** Tooltip de uma barra do card: `#N`, BRT, ctx/teto, ↑ novo, ↻ cache, ↓ saída, cache miss/1ª rodada. */
export function formatBotRoundTooltip(
  botName: string,
  roundNumber: number,
  round: Pick<TokenRound, 'input' | 'cacheRead' | 'cacheWrite' | 'context' | 'output'>,
  effectiveCap: number,
  options: BotRoundTooltipOptions = {}
): string {
  const when = options.timeText ? ` · ${options.timeText}` : ''
  const health = botContextHealth(round.context, effectiveCap)
  const lines = [
    `${botName} · Rodada #${roundNumber}${when}`,
    `ctx: ${formatRoundToken(round.context)} (${formatContextPercent(round.context, effectiveCap)} de ${formatCapLabel(effectiveCap)}) · ${contextTierLabel(health)}`,
    `↑ novo: ${formatRoundToken(round.input)} · ↻ cache: ${formatRoundToken(round.cacheRead)} · ↓ saída: ${formatRoundToken(round.output)}`,
    ...(round.cacheWrite > 0 ? [`Cache escrito: ${formatRoundToken(round.cacheWrite)}`] : [])
  ]
  if (options.cacheMiss) {
    lines.push('⚠ cache miss: contexto reenviado como entrada nova (cache anterior não reaproveitado).')
  } else if (options.firstTurn) {
    lines.push('1ª rodada da sessão (normal não ter cache ainda).')
  }
  return lines.join('\n')
}

export interface RoundBaseDelta {
  roundNumber: number
  context: number
  base: number
  delta: number
  isDrop: boolean
  cachePercent: string | null
  firstRound?: number
  lastRound?: number
  label?: string
  cacheMiss?: boolean
  alert?: boolean
  peakContext?: number
  round?: TokenRound
}

function safeContext(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

/** Formata Δ real da rodada: `+38,2k`, `-12,0k`, `+0`. Nunca NaN/undefined. */
export function formatRoundDelta(delta: number): string {
  if (typeof delta !== 'number' || !Number.isFinite(delta) || delta === 0) return '+0'
  const magnitude = formatRoundToken(Math.abs(delta))
  return delta > 0 ? `+${magnitude}` : `-${magnitude}`
}

/** % de cache real da própria rodada (`cacheRead / (input + cacheRead)`); `null` sem denominador. */
export function formatRoundCachePercent(
  round: Pick<TokenRound, 'input' | 'cacheRead'>
): string | null {
  const input = Number(round.input)
  const cacheRead = Number(round.cacheRead)
  if (!Number.isFinite(input) || !Number.isFinite(cacheRead) || input < 0 || cacheRead < 0) {
    return null
  }
  const denominator = input + cacheRead
  if (denominator <= 0) return null
  return formatCacheHitPercent((cacheRead / denominator) * 100)
}

/**
 * Barras `Base + Δ` por rodada usando só números reais da série:
 * base = contexto herdado da rodada anterior (`min(ctx[i], ctx[i-1])`, 0 na 1ª);
 * Δ = novo adicionado (`max(0, ctx[i] - ctx[i-1])`);
 * queda/compactação (`ctx[i] < ctx[i-1]`): base = `ctx[i]` e Δ negativo na leitura.
 */
export function roundBaseDeltaAt(series: TokenRoundSeries, index: number): RoundBaseDelta {
  const round = series.rounds[index]
  const roundNumber = roundNumberAt(series, index)
  const context = safeContext(round?.context)
  const previous = index > 0 ? series.rounds[index - 1] : undefined
  const cachePercent = round ? formatRoundCachePercent(round) : null
  if (!previous) {
    return {
      roundNumber,
      context,
      base: 0,
      delta: context,
      isDrop: false,
      cachePercent
    }
  }
  const previousContext = safeContext(previous.context)
  if (context < previousContext) {
    return {
      roundNumber,
      context,
      base: context,
      delta: context - previousContext,
      isDrop: true,
      cachePercent
    }
  }
  return {
    roundNumber,
    context,
    base: previousContext,
    delta: context - previousContext,
    isDrop: false,
    cachePercent
  }
}

export function buildRoundBaseDeltaBars(
  series: TokenRoundSeries,
  startIndex: number,
  endIndex: number
): RoundBaseDelta[] {
  const bars: RoundBaseDelta[] = []
  const from = Math.max(0, Math.trunc(startIndex))
  const to = Math.min(series.rounds.length, Math.max(from, Math.trunc(endIndex)))
  for (let index = from; index < to; index += 1) {
    bars.push(roundBaseDeltaAt(series, index))
  }
  return bars
}

export const MAX_BASE_DELTA_BUCKETS = DEFAULT_ROUND_BARS

function seriesCacheMissFlags(series: TokenRoundSeries): boolean[] {
  const flags: boolean[] = []
  let previousWasMiss = false
  for (let index = 0; index < series.rounds.length; index += 1) {
    const round = series.rounds[index]
    const roundNumber = roundNumberAt(series, index)
    let miss = false
    if (roundNumber > 1 && round) {
      if (round.cacheMiss === true) miss = true
      else if (round.cacheMiss === false) miss = false
      else {
        miss = detectCacheMissRound(
          round,
          index > 0 ? series.rounds[index - 1] : undefined,
          roundNumber,
          previousWasMiss
        )
      }
    }
    flags.push(miss)
    previousWasMiss = miss
  }
  return flags
}

export function buildSampledBaseDeltaBars(
  series: TokenRoundSeries,
  effectiveCap: number,
  maxBuckets = MAX_BASE_DELTA_BUCKETS
): RoundBaseDelta[] {
  const rounds = Array.isArray(series?.rounds) ? series.rounds : []
  const count = rounds.length
  if (count === 0) return []
  const cap = Number.isFinite(effectiveCap) && effectiveCap > 0 ? effectiveCap : 0
  const limit =
    typeof maxBuckets === 'number' && Number.isFinite(maxBuckets) && maxBuckets >= 1
      ? Math.min(count, Math.trunc(maxBuckets))
      : Math.min(count, MAX_BASE_DELTA_BUCKETS)
  const flags = seriesCacheMissFlags(series)
  const bars: RoundBaseDelta[] = []
  for (let bucket = 0; bucket < limit; bucket += 1) {
    const start = Math.floor((bucket * count) / limit)
    const end = Math.min(count, Math.max(start + 1, Math.floor(((bucket + 1) * count) / limit)))
    if (start >= count) break
    const firstRound = roundNumberAt(series, start)
    const lastRound = roundNumberAt(series, end - 1)
    const previousContext = start > 0 ? safeContext(rounds[start - 1]?.context) : 0
    let peakContext = 0
    let cacheMiss = false
    for (let index = start; index < end; index += 1) {
      const value = safeContext(rounds[index]?.context)
      if (value > peakContext) peakContext = value
      if (flags[index]) cacheMiss = true
    }
    const lastRoundData = rounds[end - 1]
    const context = safeContext(lastRoundData?.context)
    const isDrop = start > 0 && context < previousContext
    const base = isDrop ? context : previousContext
    const delta = isDrop ? context - previousContext : Math.max(0, context - previousContext)
    const alert = cacheMiss || (cap > 0 && peakContext * 100 >= cap * 50)
    const roundTag = firstRound === lastRound ? `R${firstRound}` : `R${firstRound}–R${lastRound}`
    bars.push({
      roundNumber: lastRound,
      context,
      base,
      delta,
      isDrop,
      cachePercent: lastRoundData ? formatRoundCachePercent(lastRoundData) : null,
      firstRound,
      lastRound,
      label: `${roundTag} · ${formatRoundToken(context)} (${formatRoundDelta(delta)})`,
      cacheMiss,
      alert,
      peakContext,
      round: lastRoundData
    })
  }
  return bars
}

export interface BaseDeltaTooltipOptions {
  cacheMiss?: boolean
  firstTurn?: boolean
  timeText?: string
}

/** Tooltip real da barra `Base + Δ`: só números presentes no snapshot, sem texto ilustrativo. */
export function formatBaseDeltaRoundTooltip(
  botName: string,
  bar: RoundBaseDelta,
  round: Pick<TokenRound, 'input' | 'cacheRead' | 'cacheWrite' | 'context' | 'output'>,
  effectiveCap: number,
  options: BaseDeltaTooltipOptions = {}
): string {
  const when = options.timeText ? ` · ${options.timeText}` : ''
  const health = botContextHealth(bar.context, effectiveCap)
  const deltaText = formatRoundDelta(bar.delta)
  const cachePart = bar.cachePercent ? ` · cache ${bar.cachePercent}` : ''
  const rangeTag =
    typeof bar.firstRound === 'number' &&
    typeof bar.lastRound === 'number' &&
    bar.lastRound > bar.firstRound
      ? `R${bar.firstRound}–R${bar.lastRound}`
      : `R${bar.roundNumber}`
  const lines = [
    `${botName} · ${rangeTag}${when} · ctx ${formatRoundToken(bar.context)} (${deltaText})${cachePart}`,
    `ctx: ${formatRoundToken(bar.context)} (${formatContextPercent(bar.context, effectiveCap)} de ${formatCapLabel(effectiveCap)}) · ${contextTierLabel(health)}`,
    `↑ novo: ${formatRoundToken(round.input)} · ↻ cache: ${formatRoundToken(round.cacheRead)} · ↓ saída: ${formatRoundToken(round.output)}`,
    ...(bar.isDrop ? [`Compactação: contexto caiu ${formatRoundToken(Math.abs(bar.delta))} vs rodada anterior.`] : []),
    ...(round.cacheWrite > 0 ? [`Cache escrito: ${formatRoundToken(round.cacheWrite)}`] : [])
  ]
  if (options.cacheMiss) {
    lines.push('⚠ cache miss: contexto reenviado como entrada nova (cache anterior não reaproveitado).')
  } else if (options.firstTurn) {
    lines.push('1ª rodada da sessão (normal não ter cache ainda).')
  }
  return lines.join('\n')
}

export interface CacheHitRateOptions {
  /** Total de rodadas do escopo; `<= 1` oculta (1ª rodada/sem cache ainda, nunca 0% falso). */
  roundCount?: number | null
  /** `false` quando a fonte de telemetria local não está disponível (ex.: transcript ausente). */
  telemetryAvailable?: boolean | null
  /** `true` quando a série foi recortada por `/clear` (`providerContextBoundary`). */
  afterContextBoundary?: boolean
  /** `true` quando os tokens cobrem trecho parcial (em andamento ou `stop_unknown`). */
  partial?: boolean
}

export type CacheHitTone = 'ok' | 'warn' | 'bad'

export interface CacheHitRate {
  percent: number
  text: string
  partial: boolean
  tone: CacheHitTone
}

export function cacheHitTone(percent: number): CacheHitTone {
  if (!Number.isFinite(percent)) return 'bad'
  if (percent >= 80) return 'ok'
  if (percent >= 50) return 'warn'
  return 'bad'
}

export function formatCacheHitPercent(
  percent: number,
  locale: 'pt-BR' | 'en' = 'pt-BR'
): string {
  if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0) return '—'
  if (percent >= 100) return '100%'
  if (percent === 0) return '0%'
  const nearest = Math.round(percent)
  if (Math.abs(percent - nearest) < 0.05) return `${nearest}%`
  const fixed = percent.toFixed(1)
  return `${locale === 'en' ? fixed : fixed.replace('.', ',')}%`
}

/**
 * `%` de cache hit contratado: `cacheRead / (input + cacheRead)`.
 * `cacheWrite` nunca entra (nem no numerador nem no denominador). Retorna `null`
 * (oculto) na 1ª rodada, pós-`/clear` sem rodada seguinte, sem telemetria confiável
 * ou sem denominador válido.
 */
export function cacheHitRate(
  tokens: Pick<TokenUsageSummary, 'input' | 'cacheRead'> | null | undefined,
  options: CacheHitRateOptions = {}
): CacheHitRate | null {
  if (!tokens) return null
  if (options.telemetryAvailable === false) return null
  const input = Number(tokens.input)
  const cacheRead = Number(tokens.cacheRead)
  if (!Number.isFinite(input) || !Number.isFinite(cacheRead) || input < 0 || cacheRead < 0) {
    return null
  }
  const denominator = input + cacheRead
  if (denominator <= 0) return null
  const rounds = options.roundCount
  if (rounds !== undefined && rounds !== null) {
    if (!Number.isFinite(rounds) || rounds <= 1) return null
  } else if (options.afterContextBoundary === true) {
    return null
  }
  const percent = (cacheRead / denominator) * 100
  return {
    percent,
    text: formatCacheHitPercent(percent),
    partial: options.partial === true,
    tone: cacheHitTone(percent)
  }
}

/** Rótulo curto com aviso explícito de parcial: `cache hit 72% · parcial`. */
export function formatCacheHitLabel(info: CacheHitRate | null | undefined): string {
  if (!info) return ''
  return `cache hit ${info.text}${info.partial ? ' · parcial' : ''}`
}

/** Tooltip factual com a fórmula explícita (sem `cacheWrite`) e o aviso de parcial. */
export function formatCacheHitTooltip(
  info: CacheHitRate | null | undefined,
  tokens: Pick<TokenUsageSummary, 'input' | 'cacheRead'> | null | undefined,
  scopeLabel = 'Cache hit'
): string {
  if (!info || !tokens) return ''
  const base = `${scopeLabel}: ${info.text} = cache lido ${formatRoundToken(tokens.cacheRead)} / (novo ${formatRoundToken(tokens.input)} + cache lido ${formatRoundToken(tokens.cacheRead)})`
  return info.partial ? `${base} · parcial (em andamento ou sem fim registrado)` : base
}
