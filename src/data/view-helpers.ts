// Funções puras de apresentação e formatação compartilhadas pelos painéis (browser-safe).
// Este módulo roda no renderer do Orca Desktop (iframe de `panel.html` e painel components):
// só pode importar tipos — zero `node:*`, zero runtime de `bot-fs-reader`, `graph-builder`,
// `orca-cli-bridge` ou `png`. `graph-builder.ts` reexporta tudo daqui para consumidores Node.
import type { AgentEngine, CockpitThresholds, LocalOverlay, ModelStatus, TokenRoundSeries } from '../types'
export * from './view-helpers/status-titles'
export * from './view-helpers/metrics-attention'


const BRT_TZ = 'America/Sao_Paulo'
const BRT_OFFSET_MS = -3 * 60 * 60 * 1000
/** Timestamps anteriores a 2020 (inclusive 0/1970) são tratados como ausentes. */
export const MIN_VALID_TIMESTAMP_MS = Date.UTC(2020, 0, 1)

/** `true` somente para timestamps plausíveis (não zero, NaN, finitos e >= 2020-01-01). */
export function isValidTimestampMs(ms: number | null | undefined): ms is number {
  return ms != null && Number.isFinite(ms) && ms > 0 && ms >= MIN_VALID_TIMESTAMP_MS
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function formatFixedBrt(ms: number): string {
  const d = new Date(ms + BRT_OFFSET_MS)
  return `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} BRT`
}

/** Formata um timestamp em horário de Brasília (GMT-3), com fallback seguro. */
export function formatBrasiliaDateTime(ms: number | undefined | null): string {
  if (!isValidTimestampMs(ms)) return '—'
  try {
    const parts = new Intl.DateTimeFormat('pt-BR', {
      timeZone: BRT_TZ,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date(ms))
    const get = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((p) => p.type === type)?.value ?? ''
    const dd = get('day')
    const mm = get('month')
    const yyyy = get('year')
    const hh = get('hour')
    const mi = get('minute')
    if (dd && mm && yyyy && hh && mi) return `${dd}/${mm}/${yyyy} ${hh}:${mi} BRT`
    return formatFixedBrt(ms)
  } catch {
    return formatFixedBrt(ms)
  }
}

function formatFixedBrtClock(ms: number): string {
  const d = new Date(ms + BRT_OFFSET_MS)
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())} BRT`
}

export function formatBrasiliaClock(ms: number | undefined | null): string {
  if (!isValidTimestampMs(ms)) return '—'
  try {
    const parts = new Intl.DateTimeFormat('pt-BR', {
      timeZone: BRT_TZ,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date(ms))
    const get = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((p) => p.type === type)?.value ?? ''
    const hh = get('hour')
    const mi = get('minute')
    const ss = get('second')
    if (hh && mi && ss) return `${hh}:${mi}:${ss} BRT`
  } catch {
    return formatFixedBrtClock(ms)
  }
  return formatFixedBrtClock(ms)
}

export function formatSystemBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  if (unit === 0) return `${Math.round(value)} B`
  const rounded =
    value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, '').replace('.', ',')
  return `${rounded} ${units[unit]}`
}

export function formatSystemPercent(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${Math.round(Math.max(0, Math.min(100, value)))}%`
}

export function formatCpuNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const rounded = Math.round(value * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',')
}

export function formatCpuPercent(value: number | null | undefined): string {
  const formatted = formatCpuNumber(value)
  return formatted === '—' ? '—' : `${formatted}%`
}

export function formatLoadAverage(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return value.toFixed(2).replace('.', ',')
}

export const DEFAULT_THRESHOLDS: CockpitThresholds = {
  memoryWarnPct: 75,
  memoryDangerPct: 88,
  staleOutputSeconds: 180
}

function firstFiniteThreshold(...values: readonly (number | null | undefined)[]): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return undefined
}

function clampThreshold(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function resolveThresholds(
  settings?: Partial<CockpitThresholds> | null,
  overlay?: Pick<LocalOverlay, 'memoryWarnPct' | 'memoryDangerPct' | 'staleOutputSeconds'> | null
): CockpitThresholds {
  const rawWarn =
    firstFiniteThreshold(
      settings?.memoryWarnPct,
      overlay?.memoryWarnPct,
      DEFAULT_THRESHOLDS.memoryWarnPct
    ) ?? DEFAULT_THRESHOLDS.memoryWarnPct
  const rawDanger =
    firstFiniteThreshold(
      settings?.memoryDangerPct,
      overlay?.memoryDangerPct,
      DEFAULT_THRESHOLDS.memoryDangerPct
    ) ?? DEFAULT_THRESHOLDS.memoryDangerPct
  const rawStale =
    firstFiniteThreshold(
      settings?.staleOutputSeconds,
      overlay?.staleOutputSeconds,
      DEFAULT_THRESHOLDS.staleOutputSeconds
    ) ?? DEFAULT_THRESHOLDS.staleOutputSeconds
  const memoryWarnPct = clampThreshold(rawWarn, 50, 94)
  const memoryDangerPct = clampThreshold(Math.max(rawDanger, memoryWarnPct + 5), 60, 99)
  const staleOutputSeconds = clampThreshold(rawStale, 30, 1800)
  return { memoryWarnPct, memoryDangerPct, staleOutputSeconds }
}

export function memorySeverityClass(
  value: number | null | undefined,
  thresholds?: Partial<CockpitThresholds> | null
): '' | 'is-warn' | 'is-danger' {
  if (value == null || !Number.isFinite(value)) return ''
  const resolved = resolveThresholds(thresholds)
  if (value >= resolved.memoryDangerPct) return 'is-danger'
  if (value >= resolved.memoryWarnPct) return 'is-warn'
  return ''
}

/** Severidade do uso de CPU do host: laranja a partir de 70%, vermelho a partir de 88%. */
export function cpuSeverityClass(
  value: number | null | undefined
): '' | 'is-warn' | 'is-danger' {
  if (value == null || !Number.isFinite(value)) return ''
  if (value >= 88) return 'is-danger'
  if (value >= 70) return 'is-warn'
  return ''
}

/** Maior severidade entre classes: `is-danger` > `is-warn` > neutro. */
export function combineSeverityClass(
  ...classes: ReadonlyArray<'' | 'is-warn' | 'is-danger' | null | undefined>
): '' | 'is-warn' | 'is-danger' {
  if (classes.includes('is-danger')) return 'is-danger'
  if (classes.includes('is-warn')) return 'is-warn'
  return ''
}

function formatFixedBrtShort(ms: number): string {
  const d = new Date(ms + BRT_OFFSET_MS)
  return `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} BRT`
}

/** Formata um timestamp em `DD/MM HH:MM BRT` (America/Sao_Paulo, GMT-3). */
export function formatBrasiliaShortDateTime(ms: number | undefined | null): string {
  if (!isValidTimestampMs(ms)) return '—'
  try {
    const parts = new Intl.DateTimeFormat('pt-BR', {
      timeZone: BRT_TZ,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date(ms))
    const get = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((p) => p.type === type)?.value ?? ''
    const dd = get('day')
    const mm = get('month')
    const hh = get('hour')
    const mi = get('minute')
    if (dd && mm && hh && mi) return `${dd}/${mm} ${hh}:${mi} BRT`
    return formatFixedBrtShort(ms)
  } catch {
    return formatFixedBrtShort(ms)
  }
}

/** Rótulo do micro-rodapé do Drawer (`Criado ... · Atualizado ... BRT`). */
export function formatBrasiliaFooterStamps(
  createdAtMs?: number | null,
  updatedAtMs?: number | null
): string {
  const parts: string[] = []
  if (isValidTimestampMs(createdAtMs)) {
    parts.push(`Criado ${formatBrasiliaShortDateTime(createdAtMs)}`)
  }
  parts.push(
    isValidTimestampMs(updatedAtMs)
      ? `Atualizado ${formatBrasiliaShortDateTime(updatedAtMs)}`
      : 'Atualizado —'
  )
  return parts.join(' · ')
}

function parseReferenceDate(referenceMs?: number): Date | null {
  if (!isValidTimestampMs(referenceMs)) return null
  const d = new Date(referenceMs)
  return Number.isFinite(d.getTime()) ? d : null
}

/** Formata um timestamp em `HH:MM BRT` (America/Sao_Paulo, GMT-3), com fallback seguro. */
export function formatBrasiliaHourMinute(ms: number | undefined | null): string {
  if (!isValidTimestampMs(ms)) return '—'
  try {
    const parts = new Intl.DateTimeFormat('pt-BR', {
      timeZone: BRT_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date(ms))
    const get = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((p) => p.type === type)?.value ?? ''
    const hh = get('hour')
    const mi = get('minute')
    if (hh && mi) return `${hh}:${mi} BRT`
  } catch {
    // fallback below
  }
  const d = new Date(ms + BRT_OFFSET_MS)
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} BRT`
}

function parseUtcDateTimeParts(
  y: string,
  mo: string,
  d: string,
  hh: string,
  mi: string
): number | null {
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mi))
  return Number.isFinite(ms) ? ms : null
}

/**
 * Converte strings de data/hora em UTC para horário de Brasília (GMT-3).
 * Suporta: `YYYY-MM-DD HH:MM UTC`, `YYYY-MM-DDTHH:MM:SSZ`, `YYYY-MM-DDTHH:MM:SS.sssZ`, `HH:MM UTC`.
 */
export function formatUtcTimesToBrasilia(text?: string | null, referenceMs?: number): string {
  if (text == null) return ''
  let out = String(text)

  // ISO com Z (com ou sem milissegundos/segundos)
  out = out.replace(
    /\b(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?Z\b/g,
    (_m, y, mo, d, hh, mi, ss) => {
      const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mi), Number(ss ?? '0'))
      if (!isValidTimestampMs(ms)) return _m
      return formatBrasiliaDateTime(ms)
    }
  )

  // YYYY-MM-DD HH:MM(:SS)? UTC
  out = out.replace(
    /\b(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?\s*UTC\b/gi,
    (_m, y, mo, d, hh, mi) => {
      const ms = parseUtcDateTimeParts(y, mo, d, hh, mi)
      if (!isValidTimestampMs(ms)) return _m
      return formatBrasiliaDateTime(ms)
    }
  )

  // HH:MM UTC (sem data): exige uma referência explícita válida (nunca referenceMs = 0/1970).
  out = out.replace(/\b(\d{1,2}):(\d{2})\s*UTC\b/gi, (_m, hh, mi) => {
    const ref = parseReferenceDate(referenceMs)
    if (!ref) return _m
    const hours = Number(hh)
    const minutes = Number(mi)
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) {
      return _m
    }
    const ms = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate(), hours, minutes)
    if (!isValidTimestampMs(ms)) return _m
    return formatBrasiliaHourMinute(ms)
  })

  return out
}

/** Idade compacta desde a criação (`<1m`, `12m`, `9h`, `32h`, `7d`). */
export function formatAgeCompact(atMs: number | undefined, now: number): string {
  if (atMs == null || !Number.isFinite(atMs) || atMs <= 0) return ''
  const diff = Math.max(0, now - atMs)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 72) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

export function formatRelativeAgoMinute(atMs: number | undefined, now: number): string {
  const compact = formatAgeCompact(atMs, now)
  return compact ? `há ${compact}` : ''
}

export const BOT_INACTIVE_HOURS = 12
export type RoundRecencyTone = 'live' | 'idle' | 'stale' | 'none'

export interface RoundRecency {
  label: string
  tone: RoundRecencyTone
  stale: boolean
  activeNow: boolean
  lastAtMs?: number
}

/** Recência da última rodada: `ativo agora`, `há 4 min`, `há 19h (inativa)`, `sem atividade recente`. */
export function formatRoundRecency(
  lastAtMs: number | null | undefined,
  now: number,
  options: { activeNow?: boolean; inactiveHours?: number } = {}
): RoundRecency {
  const valid = isValidTimestampMs(lastAtMs)
  if (options.activeNow === true) {
    return {
      label: 'ativo agora',
      tone: 'live',
      stale: false,
      activeNow: true,
      ...(valid ? { lastAtMs } : {})
    }
  }
  if (!valid) {
    return { label: 'sem atividade recente', tone: 'none', stale: false, activeNow: false }
  }
  const diff = Math.max(0, now - lastAtMs)
  const minutes = Math.floor(diff / 60_000)
  const hours = diff / 3_600_000
  const threshold =
    typeof options.inactiveHours === 'number' && options.inactiveHours > 0
      ? options.inactiveHours
      : BOT_INACTIVE_HOURS
  const stale = hours >= threshold
  let label: string
  if (minutes < 1) label = 'ativo agora'
  else if (minutes < 60) label = `há ${minutes} min`
  else if (hours < 72) label = `há ${Math.floor(hours)}h`
  else label = `há ${Math.floor(hours / 24)}d`
  if (stale) label += ' (inativa)'
  const tone: RoundRecencyTone = minutes < 1 ? 'live' : stale ? 'stale' : 'idle'
  return { label, tone, stale, activeNow: minutes < 1, lastAtMs }
}

export interface WorkerActivityTimestamps {
  lastOutputAtMs?: number | null
  lastRoundAtMs?: number | null
  lastToolAtMs?: number | null
  sessionUpdatedAtMs?: number | null
  rounds?: TokenRoundSeries | null
  usage?: { rounds?: TokenRoundSeries | null } | null
  toolLog?: { entries?: readonly { timestampMs?: number | null }[] | null } | null
  tasks?: { updatedAtMs?: number | null } | null
}

export interface StaleOutputSubject extends WorkerActivityTimestamps {
  state?: string
  structuredHostOwned?: boolean
}

/** Último timestamp real de uma série de rodadas (`rounds[].atMs`), quando válido. */
export function roundSeriesLastTimestampMs(
  series: TokenRoundSeries | null | undefined
): number | undefined {
  if (!series || series.clean === true || !Array.isArray(series.rounds)) return undefined
  let latest: number | undefined
  for (const round of series.rounds) {
    const at = round?.atMs
    if (!isValidTimestampMs(at)) continue
    if (latest === undefined || at > latest) latest = at
  }
  return latest
}

/** Último timestamp real de uma entrada de tool log, quando válido. */
export function toolLogLastTimestampMs(
  toolLog: { entries?: readonly { timestampMs?: number | null }[] | null } | null | undefined
): number | undefined {
  let latest: number | undefined
  for (const entry of toolLog?.entries ?? []) {
    const at = entry?.timestampMs
    if (!isValidTimestampMs(at)) continue
    if (latest === undefined || at > latest) latest = at
  }
  return latest
}

/**
 * Última atividade real do worker/sessão: máximo entre saída PTY, última rodada
 * estruturada, última tool, atualização da sessão e checklist (ctx).
 */
export function workerLastActivityAtMs(
  worker: WorkerActivityTimestamps | null | undefined
): number | undefined {
  if (!worker) return undefined
  let latest: number | undefined
  const push = (value: number | null | undefined): void => {
    if (!isValidTimestampMs(value)) return
    if (latest === undefined || value > latest) latest = value
  }
  push(worker.lastOutputAtMs)
  push(worker.lastRoundAtMs)
  push(worker.lastToolAtMs)
  push(worker.sessionUpdatedAtMs)
  push(roundSeriesLastTimestampMs(worker.rounds))
  push(roundSeriesLastTimestampMs(worker.usage?.rounds))
  push(toolLogLastTimestampMs(worker.toolLog))
  push(worker.tasks?.updatedAtMs)
  return latest
}

/**
 * Silêncio real de atividade: só vale para execuções em `working` sem stream
 * estruturado host-owned. Considera saída PTY, rodadas, tools e sessão (OpenCode).
 */
export function isStaleOutput(
  worker: StaleOutputSubject,
  now: number,
  thresholdMs = 180_000
): boolean {
  if (worker.state !== 'working') return false
  if (worker.structuredHostOwned === true) return false
  const lastActivityAtMs = workerLastActivityAtMs(worker)
  if (!lastActivityAtMs) return false
  return now - lastActivityAtMs > thresholdMs
}

/** Faixa de idade usada na barra discreta da coluna `Aberto há`. */
export function ageBand(atMs: number | undefined, now: number): 'fresh' | 'medium' | 'old' | 'none' {
  if (atMs == null || !Number.isFinite(atMs) || atMs <= 0) return 'none'
  const hours = Math.max(0, now - atMs) / 3_600_000
  if (hours < 24) return 'fresh'
  if (hours < 72) return 'medium'
  return 'old'
}

/** Rótulo curto do motor na UI (`Antigravity` / `OpenCode Go` / nome real dos demais). */
export function engineLabel(engine?: AgentEngine | string | null): string {
  const value = (engine ?? '').trim().toLowerCase()
  if (!value || value === 'other' || value === 'motor') return 'Motor'
  if (value === 'opencode' || value.startsWith('opencode')) return 'OpenCode Go'
  if (value === 'antigravity' || value.startsWith('antigravity')) return 'Antigravity'
  if (value === 'gemini' || value.startsWith('gemini/') || value.startsWith('gemini-')) return 'Gemini'
  if (value.startsWith('claude') || value.startsWith('openclaude') || value.startsWith('anthropic')) {
    return 'Claude'
  }
  if (value.startsWith('codex')) return 'Codex'
  if (value.startsWith('copilot')) return 'Copilot'
  if (value.startsWith('cursor')) return 'Cursor'
  if (value.startsWith('dsh')) return 'DSH'
  if (value.startsWith('muse')) return 'Muse'
  if (value.startsWith('zcode')) return 'ZCode'
  const base = value.split('/')[0] || value
  return base.charAt(0).toUpperCase() + base.slice(1)
}

const UNSPECIFIED_MODEL_LABEL = /modelo\s+n[ãa]o\s+especificad[oa]|sem\s+--model/i

/** Nome curto e minúsculo do motor (`opencode` / `antigravity`), usado quando não há modelo real. */
export function shortEngineName(engine?: AgentEngine | string | null): string {
  const value = (engine ?? '').trim().toLowerCase()
  if (value === 'antigravity' || value === 'opencode') return value
  if (!value || value === 'other' || value === 'motor') return ''
  return value
}

/** Compacta `Provider · model` em `provider/model`; vazio quando não há modelo real registrado. */
export function compactModelLabel(label?: string | null): string {
  const clean = (label ?? '').trim()
  if (!clean || UNSPECIFIED_MODEL_LABEL.test(clean)) return ''
  const sep = clean.indexOf(' · ')
  if (sep > 0) {
    const provider = clean.slice(0, sep).trim().toLowerCase().replace(/\s+/g, '-')
    const model = clean.slice(sep + 3).trim()
    if (!provider || !model || UNSPECIFIED_MODEL_LABEL.test(model)) return ''
    return `${provider}/${model}`
  }
  return clean.includes('/') ? clean : ''
}

/** Nome curto do modelo na pílula do card: remove o prefixo `Provedor · ` (provedor fica no ícone e no tooltip). */
export function shortProviderModelLabel(label?: string | null): string {
  const clean = (label ?? '').trim()
  if (!clean) return ''
  const match = /^(.+?)\s*(?:·|—)\s+(.+)$/.exec(clean)
  const model = match?.[2]?.trim()
  return model || clean
}

const MODEL_SHORT_NAMES: Record<string, string> = {
  'deepseek-v4.1-flash': 'v4.1 Flash',
  'deepseek-v4-pro': 'v4 Pro'
}

/** Nome curto de exibição para model ids conhecidos (com/sem prefixo, case-insensitive); vazio se desconhecido. */
export function shortModelDisplayName(label?: string | null): string {
  const clean = (label ?? '').trim()
  if (!clean) return ''
  const compact = compactModelLabel(clean) || clean
  const lastSlash = compact.lastIndexOf('/')
  const bare = (lastSlash >= 0 ? compact.slice(lastSlash + 1) : compact).trim()
  if (!bare) return ''
  return MODEL_SHORT_NAMES[bare.toLowerCase()] ?? ''
}

export type EffortTone = 'neutral' | 'warn'

export interface ClassifiedEffort {
  text: string
  tone: EffortTone
}

/** Classifica o esforço vindo do CLI: LOW alerta; HIGH/MAX/MEDIUM/XHIGH/DEFAULT neutro; resto oculto. */
export function classifyEffort(effort?: string | null): ClassifiedEffort | null {
  const value = (effort ?? '').trim().toLowerCase()
  if (value === 'low') return { text: 'LOW', tone: 'warn' }
  if (
    value === 'high' ||
    value === 'max' ||
    value === 'medium' ||
    value === 'xhigh' ||
    value === 'default'
  ) {
    return { text: value.toUpperCase(), tone: 'neutral' }
  }
  return null
}

export interface ModelDisplaySource {
  agent?: AgentEngine | string | null
  modelLabel?: string | null
  modelStatus?: ModelStatus
}

export interface ResolvedExecutionModel {
  short: string
  label: string
}

/** Resolve o modelo curto de uma execução: prioriza provider/model real; senão só o motor curto. */
export function resolveExecutionModel(sources: readonly ModelDisplaySource[]): ResolvedExecutionModel {
  for (const source of sources) {
    if (!source || source.modelStatus === 'unspecified') continue
    const clean = (source.modelLabel ?? '').trim()
    const short = compactModelLabel(clean)
    if (clean && short) return { short, label: clean }
  }
  for (const source of sources) {
    const engine = shortEngineName(source?.agent)
    if (engine) return { short: engine, label: '' }
  }
  return { short: '', label: '' }
}
