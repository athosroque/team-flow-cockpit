// Formatação browser-safe de tempo/tokens do cockpit. Sem `node:*`, sem runtime Node.
import type { DispatchUsage, ItemUsage, TaskFlowItem, TokenUsageSummary } from '../types'
import { cacheHitRate, formatCacheHitPercent, type CacheHitTone } from './usage-rounds'

const MIN_VALID_MS = Date.UTC(2020, 0, 1)

function validMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= MIN_VALID_MS
}

function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function groupThousands(value: number): string {
  const rounded = Math.max(0, Math.round(value))
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

function decimalComma(value: number, digits: number): string {
  return value.toFixed(digits).replace('.', ',')
}

/** Compacta contagens de tokens como na prévia: `3,31M`, `224,0k`, `999`. */
export function formatTokenCount(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—'
  if (value >= 1_000_000_000) {
    const digits = value >= 10_000_000_000 ? 1 : 2
    return `${decimalComma(value / 1_000_000_000, digits)}B`
  }
  if (value >= 1_000_000) {
    const digits = value >= 10_000_000 ? 1 : 2
    return `${decimalComma(value / 1_000_000, digits)}M`
  }
  if (value >= 1_000) return `${decimalComma(value / 1_000, 1)}k`
  return String(Math.round(value))
}

/** `true` quando há qualquer token real (entrada, saída, cache ou raciocínio) maior que zero. */
export function hasTokenUsage(tokens?: TokenUsageSummary | null): tokens is TokenUsageSummary {
  if (!tokens) return false
  return (
    (Number.isFinite(tokens.input) && tokens.input > 0) ||
    (Number.isFinite(tokens.output) && tokens.output > 0) ||
    (Number.isFinite(tokens.cacheRead) && tokens.cacheRead > 0) ||
    (Number.isFinite(tokens.cacheWrite) && tokens.cacheWrite > 0) ||
    (Number.isFinite(tokens.reasoning) && tokens.reasoning > 0)
  )
}

/** Linha curta de tokens: `↑3,31M ↓93,3k` (entrada nova e saída). */
export function formatTokenUsageInline(tokens: TokenUsageSummary): string {
  return `↑${formatTokenCount(tokens.input)} ↓${formatTokenCount(tokens.output)}`
}

/** Detalhamento para tooltip: entrada/saída, cache lido/escrito, raciocínio e custo. */
export function formatTokenUsageBreakdown(tokens: TokenUsageSummary): string {
  const parts = [
    `Entrada nova: ${groupThousands(tokens.input)}`,
    `Saída: ${groupThousands(tokens.output)}`,
    `Cache lido: ${groupThousands(tokens.cacheRead)}`,
    `Cache escrito: ${groupThousands(tokens.cacheWrite)}`,
    `Raciocínio: ${groupThousands(tokens.reasoning)}`
  ]
  if (typeof tokens.cost === 'number' && Number.isFinite(tokens.cost) && tokens.cost > 0) {
    parts.push(`Custo: US$ ${tokens.cost.toFixed(4).replace('.', ',')}`)
  }
  return parts.join(' · ')
}

/** Nota de cache/raciocínio separada de entrada/saída (`cache lido 116,5M · ...`). */
export function formatTokenCacheNote(tokens: TokenUsageSummary): string {
  const parts: string[] = []
  if (Number.isFinite(tokens.cacheRead) && tokens.cacheRead > 0) {
    parts.push(`cache lido ${formatTokenCount(tokens.cacheRead)}`)
  }
  if (Number.isFinite(tokens.cacheWrite) && tokens.cacheWrite > 0) {
    parts.push(`cache escrito ${formatTokenCount(tokens.cacheWrite)}`)
  }
  if (Number.isFinite(tokens.reasoning) && tokens.reasoning > 0) {
    parts.push(`raciocínio ${formatTokenCount(tokens.reasoning)}`)
  }
  return parts.join(' · ')
}

/** Duração com segundos (arredonda para o segundo mais próximo): `1h23m42s`, `35m46s`. */
export function formatDurationPrecise(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—'
  const totalSeconds = Math.round(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours}h${minutes}m${seconds}s`
  if (minutes > 0) return `${minutes}m${seconds}s`
  return `${seconds}s`
}

/** Duração compacta por minuto (piso): `1h52m`, `2h46m`, `10h58m`, `4m`, `42s`. */
export function formatDurationCoarse(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—'
  const totalSeconds = Math.floor(ms / 1000)
  if (totalSeconds < 60) return `${totalSeconds}s`
  const totalMinutes = Math.floor(totalSeconds / 60)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes > 0 ? `${hours}h${String(minutes).padStart(2, '0')}m` : `${hours}h`
}

/** Duração de um dispatch: fixa quando há `completed_at`; ao vivo (`agora - dispatched_at`) se em andamento; `—` sem fim. */
export function dispatchDurationMs(
  usage: DispatchUsage | null | undefined,
  now: number
): number | undefined {
  if (!usage) return undefined
  if (
    usage.timingStatus === 'completed' &&
    validMs(usage.dispatchedAtMs) &&
    validMs(usage.completedAtMs)
  ) {
    return Math.max(0, usage.completedAtMs - usage.dispatchedAtMs)
  }
  if (usage.timingStatus === 'running' && validMs(usage.dispatchedAtMs) && Number.isFinite(now)) {
    return Math.max(0, now - usage.dispatchedAtMs)
  }
  return undefined
}

function isSuccessfulDispatch(usage: DispatchUsage): boolean {
  const state = (usage.workerState ?? '').trim().toLowerCase()
  if (state) return state === 'succeeded' || state === 'completed'
  const status = (usage.dispatchStatus ?? '').trim().toLowerCase()
  return status === 'completed' || status === 'succeeded'
}

/**
 * Duração exibida de um worker: sucesso concluído mostra segundos (`1h23m42s`);
 * em andamento, parada/falha ou demais casos usam minutos (`2h46m`, `1h13m`);
 * sem fim registrado (ex.: `stop_unknown`) devolve `—`.
 */
export function formatDispatchDuration(
  usage: DispatchUsage | null | undefined,
  now: number
): string {
  const ms = dispatchDurationMs(usage, now)
  if (ms === undefined) return '—'
  if (usage?.timingStatus === 'completed' && isSuccessfulDispatch(usage)) {
    return formatDurationPrecise(ms)
  }
  return formatDurationCoarse(ms)
}

/** Duração do item: `closed_at - created_at` quando finalizado; `agora - created_at` em andamento. */
export function itemDurationMs(
  usage: ItemUsage | null | undefined,
  now: number
): number | undefined {
  if (!usage) return undefined
  if (usage.timeStatus === 'closed' && validMs(usage.createdAtMs) && validMs(usage.closedAtMs)) {
    return Math.max(0, usage.closedAtMs - usage.createdAtMs)
  }
  if (usage.timeStatus === 'running' && validMs(usage.createdAtMs) && Number.isFinite(now)) {
    return Math.max(0, now - usage.createdAtMs)
  }
  return undefined
}

/** Tempo do item em formato compacto (`1h52m`, `10h58m`, `—`). */
export function formatItemDuration(
  usage: ItemUsage | null | undefined,
  now: number
): string {
  const ms = itemDurationMs(usage, now)
  return ms === undefined ? '—' : formatDurationCoarse(ms)
}

/** Fila só é exibida pela UI quando a espera antes da execução for relevante (>= 60s). */
export const QUEUE_WAIT_MIN_VISIBLE_MS = 60_000

/** Início efetivo da execução, nunca anterior a `createdAtMs`. */
export function itemExecutionStartedAtMs(
  usage: ItemUsage | null | undefined
): number | undefined {
  if (!usage) return undefined
  if (validMs(usage.executionStartedAtMs)) {
    if (validMs(usage.createdAtMs)) {
      return Math.max(usage.createdAtMs, usage.executionStartedAtMs)
    }
    return usage.executionStartedAtMs
  }
  if (
    finiteNonNegative(usage.executionDurationMs) !== undefined &&
    validMs(usage.createdAtMs)
  ) {
    return usage.createdAtMs
  }
  return undefined
}

function runningExecutionDurationMs(
  usage: ItemUsage,
  explicitMs: number,
  now: number
): number {
  if (usage.timeStatus !== 'running') return explicitMs
  const queueMs = finiteNonNegative(usage.queueDurationMs)
  if (queueMs === undefined || !validMs(usage.createdAtMs) || !Number.isFinite(now)) {
    return explicitMs
  }
  const measuredEndMs = usage.createdAtMs + explicitMs + queueMs
  if (!Number.isFinite(measuredEndMs)) return explicitMs
  const liveDeltaMs = now - measuredEndMs
  return liveDeltaMs > 0 ? explicitMs + liveDeltaMs : explicitMs
}

/** Tempo efetivo de execução (intervalos ativos) ou, sem histórico, desde o início até o fim/agora. */
export function itemExecutionElapsedMs(
  usage: ItemUsage | null | undefined,
  now: number
): number | undefined {
  if (!usage) return undefined
  const explicitMs = finiteNonNegative(usage.executionDurationMs)
  if (explicitMs !== undefined) {
    return runningExecutionDurationMs(usage, explicitMs, now)
  }
  const startedAtMs = itemExecutionStartedAtMs(usage)
  if (startedAtMs === undefined) return undefined
  const endMs = validMs(usage.closedAtMs)
    ? usage.closedAtMs
    : Number.isFinite(now)
      ? now
      : undefined
  if (endMs === undefined || endMs < startedAtMs) return 0
  return endMs - startedAtMs
}

export interface ItemEffectiveTime {
  startedAtMs: number
  elapsedMs: number
  running: boolean
}

/**
 * Tempo efetivo do item (mesma fonte do Drawer/ItemInsights/GraphBuilder):
 * `itemExecutionStartedAtMs` + `itemExecutionElapsedMs` quando ambos existem.
 */
export function itemEffectiveTime(
  item: Pick<TaskFlowItem, 'usage'> | null | undefined,
  nowMs: number
): ItemEffectiveTime | undefined {
  const usage = item?.usage
  if (!usage || typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return undefined
  const startedAtMs = itemExecutionStartedAtMs(usage)
  const elapsedMs = itemExecutionElapsedMs(usage, nowMs)
  if (startedAtMs === undefined || elapsedMs === undefined || !Number.isFinite(elapsedMs)) {
    return undefined
  }
  return { startedAtMs, elapsedMs: Math.max(0, elapsedMs), running: usage.timeStatus === 'running' }
}

/**
 * Tempo em fila/pausa (`queueDurationMs` real ou `executionStartedAtMs - createdAtMs`), nunca negativo.
 * Devolve `0` quando ausente ou quando abaixo de `minVisibleMs` (default 60s).
 * Passe `minVisibleMs = 0` para obter o valor bruto.
 */
export function itemQueueWaitMs(
  usage: ItemUsage | null | undefined,
  minVisibleMs = QUEUE_WAIT_MIN_VISIBLE_MS
): number {
  const threshold =
    typeof minVisibleMs === 'number' && Number.isFinite(minVisibleMs)
      ? Math.max(0, minVisibleMs)
      : QUEUE_WAIT_MIN_VISIBLE_MS
  const explicitMs = finiteNonNegative(usage?.queueDurationMs)
  if (explicitMs !== undefined) return explicitMs >= threshold ? explicitMs : 0
  const startedAtMs = itemExecutionStartedAtMs(usage)
  if (startedAtMs === undefined || !usage || !validMs(usage.createdAtMs)) return 0
  const raw = Math.max(0, startedAtMs - usage.createdAtMs)
  return raw >= threshold ? raw : 0
}

/**
 * Estado de telemetria derivado sem inflar payload:
 * - `live`: item em andamento com telemetria conhecida dos participantes presente;
 * - `partial`: telemetria realmente incompleta (participante sem leitura/ausente);
 * - `complete`: item encerrado com telemetria completa;
 * - `undefined`: sem `timeStatus` conhecido.
 */
export function itemTelemetryState(
  usage: ItemUsage | null | undefined
): 'live' | 'partial' | 'complete' | undefined {
  if (!usage) return undefined
  if (usage.tokensPartial === true) return 'partial'
  if (usage.timeStatus === 'running') {
    const hasKnownTelemetry =
      Boolean(usage.tokens) ||
      Boolean(usage.principal?.tokens) ||
      Object.values(usage.dispatches ?? {}).some((dispatch) => Boolean(dispatch?.tokens)) ||
      (usage.delegatedSessions ?? []).some((session) => Boolean(session.tokens))
    return hasKnownTelemetry ? 'live' : 'partial'
  }
  if (usage.timeStatus === 'closed') return 'complete'
  return undefined
}

/** Custo real agregado (`usage.tokens.cost`), quando > 0. */
export function itemCostUsd(usage: Pick<ItemUsage, 'tokens'> | null | undefined): number | undefined {
  const cost = usage?.tokens?.cost
  return typeof cost === 'number' && Number.isFinite(cost) && cost > 0 ? cost : undefined
}

function formatUsdFixed(cost: number, digits: number, locale: 'pt-BR' | 'en'): string {
  const fixed = cost.toFixed(digits)
  return locale === 'en' ? fixed : fixed.replace('.', ',')
}

/**
 * Custo aproximado pronto para exibição (`~$0,34`); `undefined` quando ausente/zero.
 * Micro-custos (`0 < cost < 0.005`) nunca viram `~$0,00`: exibem `< $0,01` (PT-BR) / `< $0.01` (EN).
 */
export function formatCostUsdApprox(
  cost: number | null | undefined,
  locale: 'pt-BR' | 'en' = 'pt-BR'
): string | undefined {
  if (typeof cost !== 'number' || !Number.isFinite(cost) || cost <= 0) return undefined
  if (cost < 0.005) return locale === 'en' ? '< $0.01' : '< $0,01'
  return `~$${formatUsdFixed(cost, 2, locale)}`
}

/**
 * Custo exato formatado: 4 casas para micro-custos (`0 < cost < 0.01`) e 2 casas acima disso.
 * Ex.: `US$ 0,0023` (pt-BR) / `$0.0023` (en); `US$ 0,34` / `$0.34`.
 */
export function formatCostUsdExact(
  cost: number | null | undefined,
  locale: 'pt-BR' | 'en' = 'pt-BR'
): string | undefined {
  if (typeof cost !== 'number' || !Number.isFinite(cost) || cost <= 0) return undefined
  const digits = cost < 0.01 ? 4 : 2
  const value = formatUsdFixed(cost, digits, locale)
  return locale === 'en' ? `$${value}` : `US$ ${value}`
}

export interface DispatchDurationSummary {
  completedMs: number
  completedCount: number
  runningCount: number
  noEndCount: number
}

/**
 * Soma apenas workers com fim registrado (`completed`): em andamento e `stop_unknown`
 * (`no-end`) nunca entram na soma de tempo. Conta também os parciais para rotulagem.
 */
export function summarizeDispatchDurations(
  usages: Iterable<DispatchUsage | null | undefined>,
  now = 0
): DispatchDurationSummary {
  let completedMs = 0
  let completedCount = 0
  let runningCount = 0
  let noEndCount = 0
  for (const usage of usages) {
    if (!usage) continue
    if (usage.timingStatus === 'completed') {
      const ms = dispatchDurationMs(usage, now)
      if (ms !== undefined) {
        completedMs += ms
        completedCount += 1
      }
      continue
    }
    if (usage.timingStatus === 'running') runningCount += 1
    else noEndCount += 1
  }
  return { completedMs, completedCount, runningCount, noEndCount }
}

export interface ItemCacheHitSummary {
  /** Percentual consolidado `cacheRead / (input + cacheRead) * 100` (mesma fórmula de `cacheHitRate`). */
  percent: number
  /** Percentual formatado em pt-BR (`96,8%`, `100%`). */
  percentText: string
  input: number
  cacheRead: number
  /** Cache lido formatado (`17,9M`). */
  cacheReadText: string
  tone: CacheHitTone
}

function formatCacheReadForLocale(cacheRead: number, locale: 'pt-BR' | 'en'): string {
  const text = formatTokenCount(cacheRead)
  return locale === 'en' ? text.replace(',', '.') : text
}

/**
 * Cache hit consolidado de um objeto de tokens/uso do item (`cacheRead` vs entrada nova),
 * reutilizando `cacheHitRate` (que ignora `cacheWrite`). Retorna `null` sem leitura de
 * cache (`cacheRead <= 0`) ou sem divisor válido (`input + cacheRead <= 0`).
 */
export function itemCacheHitSummary(
  tokens: Pick<TokenUsageSummary, 'input' | 'cacheRead'> | null | undefined
): ItemCacheHitSummary | null {
  if (!tokens) return null
  const cacheRead = Number(tokens.cacheRead)
  const input = Number(tokens.input)
  if (!Number.isFinite(cacheRead) || cacheRead <= 0) return null
  if (!Number.isFinite(input)) return null
  const base = cacheHitRate({ input, cacheRead })
  if (!base) return null
  return {
    percent: base.percent,
    percentText: formatCacheHitPercent(base.percent, 'pt-BR'),
    input,
    cacheRead,
    cacheReadText: formatCacheReadForLocale(cacheRead, 'pt-BR'),
    tone: base.tone
  }
}

/** Rótulo limpo do cache hit consolidado: `cache hit ~96,8% · 17,9M lidos` (EN: `... read`). */
export function formatItemCacheHitLabel(
  summary: ItemCacheHitSummary | null | undefined,
  locale: 'pt-BR' | 'en' = 'pt-BR'
): string {
  if (!summary) return ''
  const percentText = formatCacheHitPercent(summary.percent, locale)
  const cacheReadText = formatCacheReadForLocale(summary.cacheRead, locale)
  const readLabel = locale === 'en' ? 'read' : 'lidos'
  return `cache hit ~${percentText} · ${cacheReadText} ${readLabel}`
}
