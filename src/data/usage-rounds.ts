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
