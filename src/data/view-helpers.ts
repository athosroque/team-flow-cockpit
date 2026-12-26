// Funções puras de apresentação e formatação compartilhadas pelos painéis (browser-safe).
// Este módulo roda no renderer do Orca Desktop (iframe de `panel.html` e painel components):
// só pode importar tipos — zero `node:*`, zero runtime de `bot-fs-reader`, `graph-builder`,
// `orca-cli-bridge` ou `png`. `graph-builder.ts` reexporta tudo daqui para consumidores Node.
import type {
  AgentEngine,
  BotNode,
  CockpitThresholds,
  FlowStage,
  ItemTimelineNode,
  LocalOverlay,
  ModelStatus,
  TaskFlowItem,
  TaskStatus,
  TelemetrySnapshot,
  WorkerAttentionKind,
  WorkerExecution
} from '../types'
import { parseAgentMail, resolveAgentMailSenderWorker, type AgentMailWorkerCandidate } from './agent-mail'
import { matchesBotStateFilter, type BotStateFilter } from './bot-view'

export const PR_REF_PATTERN = /^([\w.-]+)\/([\w.-]+)#(\d+)$/
const PR_URL_NUMBER = /\/(?:pull|issues)\/(\d+)/

/** Inferido de URL/ref de PR; compartilhado com `extractPrInfo` no `graph-builder`. */
export function inferPrNumber(...values: (string | number | null | undefined)[]): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value !== 'string') continue
    const fromUrl = PR_URL_NUMBER.exec(value)
    if (fromUrl) return Number(fromUrl[1])
    const fromRef = PR_REF_PATTERN.exec(value.trim())
    if (fromRef) return Number(fromRef[3])
  }
  return undefined
}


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

/**
 * Assinatura estrutural do snapshot para o painel: ignora relógio, revisão, métricas de
 * sistema e metadados de degradação voláteis (inclusive idades `(NNNs)` nos warnings),
 * permitindo pular repinturas quando nada estrutural mudou.
 */
export function snapshotStructuralSignature(snapshot: TelemetrySnapshot): string {
  const {
    generatedAtMs: _generatedAtMs,
    revision: _revision,
    systemMetrics: _systemMetrics,
    degradation: _degradation,
    warnings,
    ...rest
  } = snapshot
  const normalizedWarnings = (warnings ?? []).map((warning) =>
    String(warning).replace(/\(\d+s(?:\s*>\s*\d+s)?\)/g, '(…s)')
  )
  return JSON.stringify({ ...rest, warnings: normalizedWarnings })
}
/** Rótulo pt-BR do estado de um PR (`open` -> `Aberto`, etc.). */
export function prStateLabel(state?: string | null): string {
  const value = (state ?? '').trim().toLowerCase()
  if (value === 'open' || value === 'opened') return 'Aberto'
  if (value === 'merged') return 'Mergeado'
  if (value === 'closed') return 'Fechado'
  if (value === 'draft') return 'Rascunho'
  return state?.trim() ?? ''
}

/** Entrada escalar de `formatPrLabel` (nunca o objeto bruto do JSON). */
export interface PrLabelInput {
  prNumber?: number
  ref?: string | null
  state?: string | null
  url?: string | null
}

/** Pílula limpa de PR: `PR #67413 · Aberto` (nunca `[object Object]`). */
export function formatPrLabel(pr?: PrLabelInput): string {
  if (!pr) return ''
  const ref = (pr.ref ?? '').trim()
  const refMatch = PR_REF_PATTERN.exec(ref) ?? (pr.url ? PR_REF_PATTERN.exec(pr.url) : null)
  const number = pr.prNumber ?? inferPrNumber(pr.url ?? undefined, ref)
  const id = number != null ? `#${number}` : refMatch ? `#${refMatch[3]}` : ''
  const base = id ? `PR ${id}` : 'PR'
  const state = prStateLabel(pr.state)
  return state ? `${base} · ${state}` : base
}

/** `formatPrLabel` a partir dos campos do `TaskFlowItem`. */
export function prLabelForItem(
  item: Pick<TaskFlowItem, 'linkedPrNumber' | 'linkedPrRef' | 'linkedPrState' | 'linkedPrUrl'>
): string {
  if (item.linkedPrNumber == null && !item.linkedPrRef && !item.linkedPrUrl) return ''
  return formatPrLabel({
    prNumber: item.linkedPrNumber,
    ref: item.linkedPrRef,
    state: item.linkedPrState,
    url: item.linkedPrUrl
  })
}

/** Tom visual do PR (classe `pr-pill <tone>` no painel). */
export function prStateTone(state?: string | null): 'open' | 'merged' | 'closed' | 'neutral' {
  const value = (state ?? '').trim().toLowerCase()
  if (value === 'open' || value === 'opened') return 'open'
  if (value === 'merged') return 'merged'
  if (value === 'closed') return 'closed'
  return 'neutral'
}

/** Texto comparável: sem espaços repetidos, caixa baixa e pontuação final. */
export function normalizeComparableText(text?: string | null): string {
  return (text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[.!?…]+$/g, '')
}

/**
 * Título normalizado para comparação tolerante (caixa, acentos, espaços, pontuação e
 * prefixos repetidos), usada para não repetir `Tarefa` quando ela é só o título do item.
 */
export function normalizeTitleForComparison(text?: string | null): string {
  let tokens = (text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  let changed = true
  while (changed && tokens.length > 1) {
    changed = false
    for (let size = Math.floor(tokens.length / 2); size >= 1; size -= 1) {
      const first = tokens.slice(0, size).join(' ')
      const second = tokens.slice(size, size * 2).join(' ')
      if (first && first === second) {
        tokens = tokens.slice(size)
        changed = true
        break
      }
    }
  }
  const labelPrefix = /^(?:pedido(?: direto)?|tarefa|item)(?: \d+)? /
  while (labelPrefix.test(tokens.join(' '))) {
    tokens = tokens.join(' ').replace(labelPrefix, '').split(' ').filter(Boolean)
  }
  return tokens.join(' ').trim()
}

const TITLE_STOPWORDS = new Set(['de', 'da', 'do', 'dos', 'das', 'em', 'no', 'na', 'via', 'para', 'com', 'e'])

function significantTitleTokens(normalized: string): string[] {
  return normalized
    .split(' ')
    .filter((token) => Boolean(token) && !TITLE_STOPWORDS.has(token))
}

/** `true` quando dois títulos são equivalentes ignorando caixa, pontuação, prefixos repetidos e stopwords. */
export function titlesEquivalentForUi(a?: string | null, b?: string | null): boolean {
  const left = normalizeTitleForComparison(a)
  const right = normalizeTitleForComparison(b)
  if (!left || !right) return false
  if (left === right) return true
  const leftTokens = new Set(significantTitleTokens(left))
  const rightTokens = new Set(significantTitleTokens(right))
  if (leftTokens.size === 0 || rightTokens.size === 0) return false
  let intersection = 0
  for (const token of leftTokens) {
    if (rightTokens.has(token)) intersection += 1
  }
  const union = leftTokens.size + rightTokens.size - intersection
  const jaccard = union > 0 ? intersection / union : 0
  const containment = intersection / Math.min(leftTokens.size, rightTokens.size)
  return jaccard >= 0.7 || containment >= 0.7
}

export function shortModelName(label?: string | null): string {
  const clean = (label ?? '').trim()
  if (!clean) return ''
  const slash = clean.indexOf('/')
  if (slash < 0) return clean
  return clean.slice(slash + 1).trim() || clean
}

const DECORATIVE_MARKER = '(?:={2,}|#{1,6}|\\*{2,}|-{2,}|_{2,}|~{2,}|`{3,})'
const LEADING_DECORATION_RE = new RegExp(`^${DECORATIVE_MARKER}\\s*`)
const TRAILING_DECORATION_RE = new RegExp(`\\s*${DECORATIVE_MARKER}$`)
const MEANINGFUL_TEXT_RE = /[\p{L}\p{N}]/u

function stripDecorativeMarkers(value: string): string {
  let current = value.trim()
  let changed = true
  while (changed && current) {
    changed = false
    const next = current
      .replace(LEADING_DECORATION_RE, '')
      .replace(TRAILING_DECORATION_RE, '')
      .trim()
    if (next !== current) {
      current = next
      changed = true
    }
  }
  return current
}

function stripDecorativeFirstLine(value: string | null | undefined): string {
  const lines = (value ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length === 0) return ''
  const cleaned = stripDecorativeMarkers(lines[0])
  return MEANINGFUL_TEXT_RE.test(cleaned) ? cleaned : ''
}

/**
 * Limpa prefixos/sufixos decorativos (`===`, `###`, `**`, `---`) do título do worker.
 * Quando a 1ª linha é apenas cabeçalho decorativo (sem texto útil), prefere o título
 * limpo do item vinculado; se não houver fallback útil, tenta a próxima linha.
 */
export function cleanDecorativeTitle(
  value?: string | null,
  fallback?: string | null
): string {
  const lines = (value ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const fallbackClean = stripDecorativeFirstLine(fallback)
  if (lines.length === 0) return fallbackClean
  const firstClean = stripDecorativeMarkers(lines[0])
  if (MEANINGFUL_TEXT_RE.test(firstClean)) return firstClean
  if (fallbackClean) return fallbackClean
  for (const line of lines.slice(1)) {
    const cleaned = stripDecorativeMarkers(line)
    if (MEANINGFUL_TEXT_RE.test(cleaned)) return cleaned
  }
  return ''
}

const REDUNDANT_ITEM_TITLE_PREFIX_RE = /^(?:item\s*#?|#)(\d+)(?=\s|\(|[:—–-]|$)/i
const ITEM_TITLE_SEPARATOR_RE = /^([:—–-])\s*/

function stripItemTitlePrefixTail(rest: string): string | undefined {
  const trimmed = rest.trim()
  if (!trimmed) return undefined
  if (trimmed.startsWith('(')) {
    const close = trimmed.indexOf(')')
    if (close <= 1) return undefined
    const qualifier = trimmed.slice(1, close).trim()
    const after = trimmed.slice(close + 1).trim()
    if (!qualifier) return undefined
    if (!after) return qualifier
    const separator = ITEM_TITLE_SEPARATOR_RE.exec(after)
    if (!separator) return `${qualifier} ${after}`.trim()
    const content = after.slice(separator[0].length).trim()
    if (!content) return qualifier
    return separator[1] === ':'
      ? `${qualifier}: ${content}`
      : `${qualifier} ${separator[1]} ${content}`
  }
  const separator = ITEM_TITLE_SEPARATOR_RE.exec(trimmed)
  if (!separator) return trimmed
  return trimmed.slice(separator[0].length).trim() || undefined
}

/**
 * Remove o prefixo redundante `Item N:` / `Item #N:` / `Item N ` / `#N:` (inclusive com
 * qualificador entre parênteses antes do separador) do início do título quando o número do
 * item já aparece em badge/contexto. Nunca devolve vazio: mantém o título original quando o
 * prefixo é o texto inteiro e não toca em `Item N` no meio da frase. Quando `itemNumber` é
 * informado, um prefixo com outro número é preservado.
 */
export function stripRedundantItemTitlePrefix(
  title?: string | null,
  itemNumber?: number | null
): string {
  const raw = (title ?? '').trim()
  if (!raw) return ''
  const match = REDUNDANT_ITEM_TITLE_PREFIX_RE.exec(raw)
  if (!match) return raw
  if (
    typeof itemNumber === 'number' &&
    Number.isFinite(itemNumber) &&
    Number(match[1]) !== itemNumber
  ) {
    return raw
  }
  const stripped = stripItemTitlePrefixTail(raw.slice(match[0].length))
  return stripped || raw
}

function workspaceSlugKey(value: string): string {
  const clean = cleanBranchValue(value).toLowerCase()
  const tail = clean.split('/').filter(Boolean).pop() ?? clean
  return tail.replace(/^item\d+[-_]+/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/** `true` quando o texto é apenas o slug da worktree/branch (ex.: `worker-focus`). */
export function looksLikeWorkspaceSlugTitle(
  text?: string | null,
  workspaceLabel?: string | null,
  worktreeBranch?: string | null
): boolean {
  const candidate = workspaceSlugKey(text ?? '')
  if (!candidate) return false
  for (const raw of [workspaceLabel, worktreeBranch]) {
    const clean = cleanBranchValue(raw ?? '')
    if (!clean) continue
    const variants = [
      clean,
      clean.split('/').filter(Boolean).pop() ?? '',
      clean.replace(/^item\d+[-_]+/i, '')
    ]
    for (const variant of variants) {
      if (variant && workspaceSlugKey(variant) === candidate) return true
    }
  }
  return false
}

export function workerReadableTitle(
  worker: Pick<WorkerExecution, 'title' | 'workspaceLabel' | 'worktreeBranch' | 'dispatchId'> & {
    itemTitle?: string | null
    fullTitle?: string | null
    usage?: { taskTitle?: string | null } | null
  }
): string {
  const titleCandidates = [
    cleanDecorativeTitle(worker.title, worker.itemTitle),
    cleanDecorativeTitle(worker.fullTitle, worker.itemTitle),
    cleanDecorativeTitle(worker.usage?.taskTitle, worker.itemTitle)
  ].filter(Boolean)
  const realTitle = titleCandidates.find(
    (candidate) => !looksLikeWorkspaceSlugTitle(candidate, worker.workspaceLabel, worker.worktreeBranch)
  )
  if (realTitle) return realTitle
  const cleanRaw = cleanDecorativeTitle(worker.itemTitle)
  if (cleanRaw && !looksLikeWorkspaceSlugTitle(cleanRaw, worker.workspaceLabel, worker.worktreeBranch)) {
    return cleanRaw
  }
  const workspace = cleanBranchValue(worker.workspaceLabel)
  if (workspace) return workspace
  const branch = cleanBranchValue(worker.worktreeBranch)
  if (branch) return branch
  return worker.dispatchId
}

function cleanBranchValue(branch?: string | null): string {
  return (branch ?? '').trim().replace(/^refs\/heads\//, '')
}

/** Branch apenas repete o slug/nome da worktree (ex.: `owner/feat-x` para `feat-x`). */
export function isRedundantWorkspaceBranch(
  worktreeName?: string | null,
  branch?: string | null
): boolean {
  const name = cleanBranchValue(worktreeName).toLowerCase()
  const branchName = cleanBranchValue(branch).toLowerCase()
  if (!name || !branchName) return false
  if (name === branchName || branchName.endsWith(`/${name}`)) return true
  const nameSlug = name.split('/').filter(Boolean).pop() ?? name
  const branchSlug = branchName.split('/').filter(Boolean).pop() ?? branchName
  const canonical = (value: string) => value.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return canonical(nameSlug) === canonical(branchSlug)
}

const NEXT_STEP_PREFIX = /^(aguardando|bloqueado(?: pelo worker)?|próximo passo:)\s*/

/** `waitText` e `nextStepLabel` praticamente iguais? Evita bloco duplicado no Drawer. */
export function isRedundantNextStep(
  waitText?: string | null,
  nextStepLabel?: string | null
): boolean {
  const wait = normalizeComparableText(waitText)
  const next = normalizeComparableText(nextStepLabel)
  if (!wait || !next) return false
  if (wait === next) return true
  const waitCore = normalizeComparableText(wait.replace(/^aguardando\s+/, ''))
  const nextCore = normalizeComparableText(next.replace(NEXT_STEP_PREFIX, ''))
  if (waitCore && nextCore && waitCore === nextCore) return true
  return wait.includes(next) || next.includes(wait)
}

const STAGE_SHORT: Record<FlowStage, string> = {
  spec: '1·EXE',
  autor: '1·EXE',
  'review-local': '1·EXE',
  auditor: '2·REV',
  integration: '3·INT',
  release: '4·VAL',
  'human-gate': 'GATE'
}

/** Badge curta de estágio usada na tabela compacta (`1·AUT`, `2·AUD`, ...). */
export function stageShortLabel(stage: FlowStage): string {
  return STAGE_SHORT[stage] ?? '—'
}

const STAGE_LONG: Record<FlowStage, string> = {
  spec: '1·Execução',
  autor: '1·Execução',
  'review-local': '1·Execução',
  auditor: '2·Revisão',
  integration: '3·Integração',
  release: '4·Validação',
  'human-gate': 'Decisão humana'
}

/** Rótulo legível de estágio usado no Drawer (com override opcional do overlay local). */
export function stageLongLabel(
  stage: FlowStage,
  labels?: Record<string, string>
): string {
  const custom = labels?.[stage]?.trim()
  return custom || STAGE_LONG[stage] || stage
}

const TASK_STATUS_ALIASES: Record<string, string> = {
  'needs-you': 'needs-you',
  needsyou: 'needs-you',
  needs: 'needs-you',
  'waiting-for-owner': 'needs-you',
  waitingforowner: 'needs-you',
  'waiting-on-owner': 'needs-you',
  'human-gate': 'needs-you',
  'in-progress': 'in-progress',
  inprogress: 'in-progress',
  working: 'in-progress',
  active: 'in-progress',
  running: 'in-progress',
  reviewing: 'reviewing',
  waiting: 'waiting',
  planned: 'planned',
  done: 'done',
  completed: 'done',
  blocked: 'blocked',
  cancelled: 'cancelled',
  canceled: 'cancelled'
}

/**
 * Normaliza status bruto do Orca (`needs_you`, `working`, `canceled`, camelCase/snake_case)
 * para a chave canônica hifenizada do painel. Nunca depende de texto de pergunta/descrição.
 */
export function normalizeStatusKey(value: unknown): string {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase()
  if (!raw) return ''
  const hyphen = raw.replace(/[\s_]+/g, '-')
  const compact = raw.replace(/[\s_-]+/g, '')
  return TASK_STATUS_ALIASES[hyphen] ?? TASK_STATUS_ALIASES[compact] ?? hyphen
}

export const QUESTION_PREVIEW_MAX_CHARS = 120

function questionInlineText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const clean = value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return clean || undefined
}

function questionFromCollection(value: unknown): string | undefined {
  const entries = Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : []
  for (const entry of entries) {
    if (typeof entry === 'string') {
      const text = questionInlineText(entry)
      if (text) return text
      continue
    }
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    for (const key of ['question', 'prompt', 'text', 'gist', 'label']) {
      const text = questionInlineText(record[key])
      if (text) return text
    }
  }
  return undefined
}

/**
 * Extrai a pergunta aberta real do `question` do Orca (`needs_you`): aceita string ou objeto
 * (`decisions[].question`, `questions[].prompt`, `text`, `gist`), sanitizando quebras de linha.
 */
export function extractRawQuestionText(question: unknown): string | undefined {
  if (typeof question === 'string') return questionInlineText(question)
  if (!question || typeof question !== 'object') return undefined
  const record = question as Record<string, unknown>
  const structured =
    questionFromCollection(record.decisions) ?? questionFromCollection(record.questions)
  if (structured) return structured
  for (const key of ['text', 'gist', 'question', 'prompt']) {
    const text = questionInlineText(record[key])
    if (text) return text
  }
  return undefined
}

/** Texto da prévia da pergunta em 1 linha, truncado em ~120 chars com `…`. */
export function questionPreviewText(value: unknown, max = QUESTION_PREVIEW_MAX_CHARS): string {
  const raw =
    typeof value === 'string' ? questionInlineText(value) : extractRawQuestionText(value)
  if (!raw) return ''
  if (!Number.isFinite(max) || max <= 0) return ''
  if (raw.length <= max) return raw
  return `${raw.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

/** Rótulo semântico pt-BR de status de item. */
export function taskStatusLabel(status: TaskStatus | string): string {
  const key = normalizeStatusKey(status)
  switch (key) {
    case 'needs-you':
      return 'Needs you'
    case 'in-progress':
      return 'Em execução'
    case 'reviewing':
      return 'Revisando'
    case 'waiting':
      return 'Aguardando'
    case 'planned':
      return 'Planejado'
    case 'done':
      return 'Concluído'
    case 'cancelled':
      return 'Cancelado'
    case 'blocked':
      return 'Bloqueado'
    case 'stopped':
    case 'stop-unknown':
    case 'interrupted':
    case 'abandoned':
    case 'evicted':
      return 'Interrompido'
    case 'failed':
    case 'error':
    case 'errored':
      return 'Falhou'
    default:
      return String(status ?? '')
  }
}

/**
 * Pílula semântica de status da coluna 1 da esteira (Opção A): legível e alinhada à legenda
 * do rodapé, em vez das siglas `1-AUT` / `2-AUD`. O estágio continua no tooltip e no Drawer.
 */
export function taskStatusPillLabel(status: TaskStatus | string): string {
  switch (normalizeStatusKey(status)) {
    case 'needs-you':
      return '? Precisa de você'
    case 'blocked':
      return '● Erro'
    case 'in-progress':
      return '● Ativo'
    case 'reviewing':
      return '● Revisão'
    case 'waiting':
      return '● Aguard.'
    case 'planned':
      return '○ Planej.'
    case 'done':
      return '● Feito'
    case 'cancelled':
      return '● Cancelado'
    default:
      return String(status ?? '')
  }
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

export interface StaleOutputSubject {
  state?: string
  lastOutputAtMs?: number
  structuredHostOwned?: boolean
}

/**
 * Silêncio real de saída: só vale para terminais/PTY em `working` com stream de saída.
 * Workers estruturados sem PTY (`structuredHostOwned: true`) não disparam o alerta de 3 min.
 */
export function isStaleOutput(
  worker: StaleOutputSubject,
  now: number,
  thresholdMs = 180_000
): boolean {
  if (worker.state !== 'working') return false
  if (worker.structuredHostOwned === true) return false
  if (!worker.lastOutputAtMs) return false
  return now - worker.lastOutputAtMs > thresholdMs
}

/** Faixa de idade usada na barra discreta da coluna `Aberto há`. */
export function ageBand(atMs: number | undefined, now: number): 'fresh' | 'medium' | 'old' | 'none' {
  if (atMs == null || !Number.isFinite(atMs) || atMs <= 0) return 'none'
  const hours = Math.max(0, now - atMs) / 3_600_000
  if (hours < 24) return 'fresh'
  if (hours < 72) return 'medium'
  return 'old'
}

/** Traduz o estado de checks de um PR para pt-BR (`pending` -> `pendentes`). */
export function translatePrChecks(checks?: string | null): string {
  const value = (checks ?? '').trim()
  if (!value) return ''
  const map: Record<string, string> = {
    pending: 'pendentes',
    queued: 'na fila',
    in_progress: 'em andamento',
    running: 'em andamento',
    success: 'aprovados',
    succeeded: 'aprovados',
    passed: 'aprovados',
    passing: 'aprovados',
    failure: 'falharam',
    failed: 'falharam',
    failing: 'falharam',
    error: 'falharam',
    cancelled: 'cancelados',
    canceled: 'cancelados',
    skipped: 'ignorados',
    neutral: 'neutros'
  }
  return map[value.toLowerCase()] ?? value
}

const EVICTION_PATTERN = /(evict|eviction|abandon)/i

/**
 * Humaniza mensagens cruas do daemon para o ramo de falha do grafo, mantendo a técnica
 * completa em `reasonRaw` (renderizada atrás de `<details>`). Exemplo:
 * `agent session eviction failed … Abandoned by …` -> `Sessão encerrada pelo coordenador`.
 */
export function humanizeFailureReason(reason?: string | null): string {
  const raw = trimmed(reason)
  if (!raw) return ''
  if (EVICTION_PATTERN.test(raw)) return 'Sessão encerrada pelo coordenador'
  return summarizeReason(raw)
}

/** Linha do grafo já planejada: um nó visível ou o atalho de etapas intermediárias. */
export type TimelinePlanRow =
  | { type: 'node'; index: number }
  | { type: 'collapsed'; run: TimelineCollapsedRun; expanded: boolean }

/** Sequência de workers concluídos recolhida no grafo (mantém o primeiro e o último). */
export interface TimelineCollapsedRun {
  key: string
  startIndex: number
  count: number
  middleCount: number
  firstIndex: number
  lastIndex: number
}

const COMPLETED_BADGE = /^(concluído|concluido|succeeded|completed|done|feito|✓)/i

function isCompletedWorkerNode(node: ItemTimelineNode | undefined): boolean {
  return Boolean(node && node.kind === 'worker' && COMPLETED_BADGE.test(node.badge.trim()))
}

/**
 * Índices dos workers que devem exibir o botão `Abrir ↗`: só o último de cada sequência que
 * aponta para o mesmo `workspaceId`, evitando botões repetidos em workers consecutivos.
 */
export function lastWorkspaceWorkerIndices(nodes: readonly ItemTimelineNode[]): Set<number> {
  const workerIndices: number[] = []
  for (let index = 0; index < nodes.length; index += 1) {
    if (nodes[index].kind === 'worker') workerIndices.push(index)
  }
  const show = new Set<number>()
  for (let position = 0; position < workerIndices.length; position += 1) {
    const index = workerIndices[position]
    const workspace = nodes[index].workspaceId
    if (!workspace) continue
    const next =
      position + 1 < workerIndices.length ? nodes[workerIndices[position + 1]] : undefined
    if (!next || next.workspaceId !== workspace) show.add(index)
  }
  return show
}

/**
 * Planeja as linhas do grafo: quando há mais de 3 workers concluídos em sequência (sem falha
 * no meio), esconde os intermediários e devolve uma linha clicável `+ N etapas…`. Com a chave
 * em `expandedKeys`, mostra tudo e uma linha `− … clique para recolher`.
 */
export function planTimelineRows(
  nodes: readonly ItemTimelineNode[],
  expandedKeys: ReadonlySet<string> = new Set(),
  minRun = 4
): TimelinePlanRow[] {
  const rows: TimelinePlanRow[] = []
  let index = 0
  while (index < nodes.length) {
    if (!isCompletedWorkerNode(nodes[index])) {
      rows.push({ type: 'node', index })
      index += 1
      continue
    }
    let end = index
    while (end < nodes.length && isCompletedWorkerNode(nodes[end])) end += 1
    const count = end - index
    if (count < minRun) {
      for (let node = index; node < end; node += 1) rows.push({ type: 'node', index: node })
      index = end
      continue
    }
    const run: TimelineCollapsedRun = {
      key: nodes[index].id,
      startIndex: index,
      count,
      middleCount: count - 2,
      firstIndex: index,
      lastIndex: end - 1
    }
    if (expandedKeys.has(run.key)) {
      for (let node = index; node < end; node += 1) rows.push({ type: 'node', index: node })
      rows.push({ type: 'collapsed', run, expanded: true })
    } else {
      rows.push({ type: 'node', index: run.firstIndex })
      rows.push({ type: 'collapsed', run, expanded: false })
      rows.push({ type: 'node', index: run.lastIndex })
    }
    index = end
  }
  return rows
}

/** Rótulo legível do último estado do worker (`succeeded` -> `Concluído`). */
export function workerStateLabel(state?: string | null): string {
  const value = normalizeStatusKey(state)
  if (!value) return '—'
  if (value === 'succeeded' || value === 'completed' || value === 'success' || value === 'done') {
    return 'Concluído'
  }
  if (
    value === 'stopped' ||
    value === 'stop-unknown' ||
    value === 'evicted' ||
    value === 'abandoned' ||
    value === 'interrupted'
  ) {
    return 'Interrompido'
  }
  if (
    value === 'failed' ||
    value === 'error' ||
    value === 'errored' ||
    value === 'timeout' ||
    value === 'timed-out'
  ) {
    return 'Falhou'
  }
  if (
    value === 'working' ||
    value === 'running' ||
    value === 'ready' ||
    value === 'active' ||
    value === 'in-progress' ||
    value === 'inprogress'
  ) {
    return 'Executando'
  }
  if (value === 'waiting' || value === 'pending' || value === 'blocked' || value === 'queued') {
    return 'Aguardando'
  }
  return state?.trim() || '—'
}

/** Tom semântico do estado do worker para classes `pill st-*`. */
export function workerStateTone(state?: string | null): 'done' | 'error' | 'work' | 'wait' | 'idle' {
  const value = normalizeStatusKey(state)
  if (value === 'succeeded' || value === 'completed' || value === 'success' || value === 'done') {
    return 'done'
  }
  if (
    value === 'failed' ||
    value === 'error' ||
    value === 'errored' ||
    value === 'timeout' ||
    value === 'timed-out'
  ) {
    return 'error'
  }
  if (
    value === 'stopped' ||
    value === 'stop-unknown' ||
    value === 'evicted' ||
    value === 'abandoned' ||
    value === 'interrupted'
  ) {
    return 'wait'
  }
  if (
    value === 'working' ||
    value === 'running' ||
    value === 'ready' ||
    value === 'active' ||
    value === 'in-progress' ||
    value === 'inprogress'
  ) {
    return 'work'
  }
  if (value === 'waiting' || value === 'pending' || value === 'blocked' || value === 'queued') {
    return 'wait'
  }
  return 'idle'
}

export type WorkerTerminalOutcome = 'succeeded' | 'failed' | 'stopped'

const WORKER_DONE_STATES = new Set([
  'succeeded',
  'success',
  'completed',
  'complete',
  'done',
  'finished',
  'worker-done'
])
const WORKER_FAILED_STATES = new Set(['failed', 'failure', 'error', 'errored', 'fatal', 'timeout', 'timed-out'])
const WORKER_STOPPED_STATES = new Set([
  'stopped',
  'stop-unknown',
  'cancelled',
  'canceled',
  'cancel',
  'abandoned',
  'evicted',
  'interrupted',
  'skipped'
])

function normalizeWorkerStateToken(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
}

function isFiniteFinishedAt(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0
  if (typeof value === 'string' && value.trim()) {
    const trimmed = value.trim()
    if (/^\d+$/.test(trimmed)) return Number(trimmed) > 0
    const parsed = Date.parse(trimmed)
    return Number.isFinite(parsed) && parsed > 0
  }
  return false
}

function outcomeForTerminalToken(token: string): WorkerTerminalOutcome | undefined {
  if (!token) return undefined
  if (WORKER_FAILED_STATES.has(token)) return 'failed'
  if (WORKER_STOPPED_STATES.has(token)) return 'stopped'
  if (WORKER_DONE_STATES.has(token)) return 'succeeded'
  return undefined
}

function outcomeForTerminalTokens(tokens: readonly unknown[]): WorkerTerminalOutcome | undefined {
  const normalized = tokens.map(normalizeWorkerStateToken).filter(Boolean)
  for (const token of normalized) {
    const outcome = outcomeForTerminalToken(token)
    if (outcome === 'failed' || outcome === 'stopped') return outcome
  }
  for (const token of normalized) {
    const outcome = outcomeForTerminalToken(token)
    if (outcome === 'succeeded') return outcome
  }
  return undefined
}

export interface WorkerTerminalSignal {
  state?: string | null
  rawState?: string | null
  liveness?: string | null
  status?: string | null
  outcome?: string | null
  terminalState?: string | null
  finishedAt?: number | string | null
  finishedAtMs?: number | string | null
  usage?: {
    dispatchStatus?: string
    workerState?: string
    dockState?: string
    timingStatus?: string
    completedAtMs?: number
    status?: unknown
  } | null
}

/**
 * Sinal real de término do worker: estado/rawState/status terminantes, `finishedAt` válido
 * ou dispatch usage concluído/falho/parado (`dispatchStatus`, `workerState`, `completedAtMs`).
 */
export function workerTerminalOutcome(worker: WorkerTerminalSignal): WorkerTerminalOutcome | undefined {
  if (!worker || typeof worker !== 'object') return undefined
  const own = outcomeForTerminalTokens([worker.state, worker.rawState])
  if (own) return own
  const explicit = outcomeForTerminalTokens([worker.status, worker.outcome, worker.terminalState])
  if (explicit) return explicit
  if (isFiniteFinishedAt(worker.finishedAt) || isFiniteFinishedAt(worker.finishedAtMs)) {
    return 'succeeded'
  }
  const usage = worker.usage
  if (usage) {
    const usageOutcome = outcomeForTerminalTokens([
      usage.dispatchStatus,
      usage.workerState,
      usage.dockState,
      usage.status
    ])
    if (usageOutcome) return usageOutcome
    if (
      normalizeWorkerStateToken(usage.timingStatus) === 'completed' ||
      (typeof usage.completedAtMs === 'number' &&
        Number.isFinite(usage.completedAtMs) &&
        usage.completedAtMs > 0)
    ) {
      return 'succeeded'
    }
  }
  if (normalizeWorkerStateToken(worker.liveness) === 'exited') return 'succeeded'
  return undefined
}

function isSessionWorkerEntry(worker: Pick<WorkerExecution, 'kind' | 'dispatchId'>): boolean {
  return worker.kind === 'session' || String(worker.dispatchId ?? '').trim().toLowerCase().startsWith('session:')
}

function normalizeWorkerDispatchKey(value: unknown): string {
  return String(value ?? '').trim().toLowerCase()
}

/**
 * DispatchIds de workers que já têm retorno `worker_done` no prompt de uma sessão/chat do
 * mesmo bot (casa `STRUCTWORKER_<uuid>` com `handle`/`terminal` reais do worker).
 */
export function workerDoneReturnDispatchIds(workers: readonly WorkerExecution[]): Set<string> {
  const done = new Set<string>()
  if (!Array.isArray(workers) || workers.length === 0) return done
  const candidates: AgentMailWorkerCandidate[] = []
  for (const worker of workers) {
    if (!worker || isSessionWorkerEntry(worker)) continue
    const dispatchId = String(worker.dispatchId ?? '').trim()
    if (!dispatchId) continue
    candidates.push({
      dispatchId,
      taskTitle: worker.title ?? worker.fullTitle ?? null,
      agent: worker.agent ?? null,
      terminal: worker.terminal ?? null,
      handle: worker.handle ?? null
    })
  }
  if (candidates.length === 0) return done
  for (const worker of workers) {
    if (!worker || !isSessionWorkerEntry(worker)) continue
    const prompt = String(worker.fullPrompt ?? worker.prompt ?? '').trim()
    if (!prompt) continue
    const mail = parseAgentMail(prompt)
    if (!mail || mail.senderKind !== 'worker') continue
    if (normalizeWorkerStateToken(mail.mailType) !== 'worker-done') continue
    const target = resolveAgentMailSenderWorker(mail.senderWorkerId, candidates)
    const dispatchKey = normalizeWorkerDispatchKey(target?.dispatchId)
    if (dispatchKey) done.add(dispatchKey)
  }
  return done
}

/** `true` quando o worker já tem retorno `worker_done` emitido numa sessão do mesmo grupo. */
export function isWorkerFinishedByReturn(
  worker: WorkerExecution,
  relatedWorkers: readonly WorkerExecution[] | undefined
): boolean {
  if (!worker || isSessionWorkerEntry(worker)) return false
  const key = normalizeWorkerDispatchKey(worker.dispatchId)
  if (!key || !relatedWorkers || relatedWorkers.length === 0) return false
  return workerDoneReturnDispatchIds(relatedWorkers).has(key)
}

/** Estado resolvido do worker (término real vence estado bruto ainda `working`/`live`). */
export function resolvedWorkerState(
  worker: WorkerExecution,
  relatedWorkers?: readonly WorkerExecution[]
): string {
  const terminal = workerTerminalOutcome(worker)
  if (terminal) return terminal
  if (isWorkerFinishedByReturn(worker, relatedWorkers)) return 'succeeded'
  return worker.state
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

/** Sinais usados para classificar a atenção de um worker/dispatch. */
export interface WorkerAttentionSignal {
  state?: string | null
  outcome?: string | null
  reason?: string | null
  attentionCategories?: readonly string[] | null
  permissionBlocked?: boolean
  interrupted?: boolean
  lastMessage?: string | null
}

export interface WorkerAttention {
  kind: WorkerAttentionKind
  /** Rótulo pronto para a UI (`🔐 Permissão`, `💳 Sem crédito`, `⚠ Erro` ou vazio). */
  label: string
  tone: WorkerAttentionKind
  /** Resumo curto do motivo, para tooltip e nó do grafo. */
  summary?: string
}

export const ATTENTION_LABEL: Record<WorkerAttentionKind, string> = {
  permission: '🔐 Permissão',
  credit: '💳 Sem crédito',
  error: '⚠ Erro',
  ok: ''
}

/**
 * Crédito/cota esgotada: nunca confundir com `🔐 Permissão` nem com erro genérico.
 * O código HTTP 402 só conta com limites de palavra (`402` isolado ou `http 402`),
 * nunca dentro de IDs/hashes (`ctx_4025784e6e4e`, SHAs e afins).
 */
const CREDIT_PATTERN =
  /(?:insufficient[\s_-]+(?:credits?|balance|funds|quota)|(?:credits?|cr[eé]ditos?)[\s_-]+(?:exhausted|depleted|limit|zero|esgotad[oa]s?)|quota[\s_-]+(?:exceeded|exhausted|depleted)|limit[\s_-]?exceeded|rate[\s_-]?limit|billing|saldo[\s_-]+(?:insuficiente|esgotado|zerado)|sem[\s_-]+cr[eé]ditos?|(?<![a-z0-9_])(?:http\s*)?402(?![a-z0-9_]))/i
const PERMISSION_PATTERN =
  /(permission|permiss[aã]o|(?:approv(?:al|e|ed)|aprova(?:[cç][aã]o|do|da)?)[\s\w-]{0,20}?(?:command|comando|tool|ferramenta|terminal|execu\w*|run|rodar)|(?:command|comando|tool|ferramenta|terminal|execu\w*|run|rodar)[\s\w-]{0,20}?(?:approv(?:al|e|ed)|aprova(?:[cç][aã]o|do|da)?))/i
const FAILURE_PATTERN =
  /(fail|failure|error|erro|evict|timeout|timed[\s_-]?out|abandon|crash|killed|dead|\boom\b)/i
const SUCCESS_OUTCOME_PATTERN = /^(succeeded|completed|success|done|ok)$/i

function trimmed(value?: string | null): string {
  return (value ?? '').trim()
}

/** Estados que representam uma falha real do worker (não uma sessão saudável). */
function isFailedState(state: string): boolean {
  return (
    state === 'failed' ||
    state === 'stopped' ||
    state === 'error' ||
    state === 'evicted' ||
    state === 'abandoned' ||
    state === 'timeout' ||
    state === 'timed_out'
  )
}

/** Resumo de uma linha para o motivo de falha, cortado em `max` chars. */
export function summarizeReason(reason?: string | null, max = 140): string {
  const clean = trimmed(reason).replace(/\s+/g, ' ')
  if (!clean) return ''
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`
}

/**
 * Classifica a atenção de um worker em `permission` | `credit` | `error` | `ok`.
 * A ordem importa: permissão explícita vence; crédito/cota vence erro genérico
 * (um dispatch `failed` com `insufficient credits` é `💳 Sem crédito`, não `⚠ Erro`).
 */
export function classifyWorkerAttention(signal?: WorkerAttentionSignal | null): WorkerAttention {
  const categories = (signal?.attentionCategories ?? [])
    .map((category) => trimmed(category).toLowerCase())
    .filter(Boolean)
  const state = trimmed(signal?.state).toLowerCase()
  const reason = trimmed(signal?.reason)
  const outcome = trimmed(signal?.outcome)
  const lastMessage = trimmed(signal?.lastMessage)
  const categoryText = categories.join(' ')

  const failedState = isFailedState(state)
  // Alinhado a `ACTIVE_WORKER_STATES`: estados saudáveis nunca viram permissão/erro
  // apenas por palavras soltas em `reason`/`outcome`/`lastMessage`.
  const healthyState =
    state === 'working' ||
    state === 'waiting' ||
    state === 'ready' ||
    state === 'running' ||
    state === 'active'
  const successfulOutcome = SUCCESS_OUTCOME_PATTERN.test(outcome)
  const outcomeFailure = Boolean(outcome) && !successfulOutcome
  const categoryFailure = categories.some(
    (category) => CREDIT_PATTERN.test(category) || FAILURE_PATTERN.test(category)
  )
  const explicitPermission =
    signal?.permissionBlocked === true ||
    state === 'permission' ||
    categories.some((category) => category.includes('permission'))
  // `PERMISSION_PATTERN` em `reason`/`outcome` só vale com sinal real de espera,
  // bloqueio ou falha — nunca em estado saudável sem `permissionBlocked`/categoria.
  const permissionSignal =
    failedState ||
    state === 'blocked' ||
    signal?.interrupted === true ||
    outcomeFailure ||
    categoryFailure ||
    (!state && !successfulOutcome && (Boolean(reason) || Boolean(outcome)))
  const textualPermission =
    !healthyState && permissionSignal && PERMISSION_PATTERN.test(`${reason} ${outcome}`)
  if (explicitPermission || textualPermission) {
    return {
      kind: 'permission',
      label: ATTENTION_LABEL.permission,
      tone: 'permission',
      ...(reason ? { summary: summarizeReason(reason) } : {})
    }
  }

  // `lastMessage` só pode classificar crédito/falha quando há uma falha real:
  // mensagem de uma sessão saudável em execução não vira `💳 Sem crédito`/`⚠ Erro`
  // só por conter palavras (por exemplo um ID `ctx_402...`) no texto.
  // `reason`/`outcome` isolados nunca viram falha enquanto o worker segue em execução/espera:
  // só um estado de falha, categoria de falha, interrupção explícita ou outcome não-bem-sucedido
  // liberam `CREDIT_PATTERN` sobre `lastMessage` e o ramo de erro por texto.
  const failureSignal =
    failedState ||
    categoryFailure ||
    signal?.interrupted === true ||
    (!healthyState && (outcomeFailure || (Boolean(reason) && !successfulOutcome)))

  const creditText = (
    failureSignal ? [reason, outcome, categoryText, lastMessage] : [categoryText]
  )
    .filter(Boolean)
    .join(' ')
  if (CREDIT_PATTERN.test(creditText)) {
    const summary = summarizeReason(reason || lastMessage || outcome)
    return {
      kind: 'credit',
      label: ATTENTION_LABEL.credit,
      tone: 'credit',
      ...(summary ? { summary } : {})
    }
  }

  const failureText = [reason, outcome, categoryText].filter(Boolean).join(' ')
  if (failedState || signal?.interrupted === true || (failureSignal && FAILURE_PATTERN.test(failureText))) {
    const summary = summarizeReason(reason || outcome || lastMessage)
    return {
      kind: 'error',
      label: ATTENTION_LABEL.error,
      tone: 'error',
      ...(summary ? { summary } : {})
    }
  }

  return { kind: 'ok', label: '', tone: 'ok' }
}

/** Classificação de atenção de uma execução já montada (`attentionKind` pronto ou re-classificado). */
export function workerAttentionKind(worker: WorkerExecution): WorkerAttentionKind {
  if (worker.attentionKind) return worker.attentionKind
  return classifyWorkerAttention({
    state: worker.state,
    attentionCategories: worker.attentionCategories,
    permissionBlocked: worker.permissionBlocked,
    interrupted: worker.interrupted,
    lastMessage: worker.lastMessage
  }).kind
}

/**
 * Filtro de erro da esteira: só os workers vinculados ao item (`linkedDispatches`) contam.
 * Um erro em outro worker do mesmo bot dono não pode marcar este item como bloqueado.
 */
export function itemHasAttentionError(item: TaskFlowItem, owner: BotNode | undefined): boolean {
  if (item.status === 'blocked') return true
  if (!owner) return false
  return owner.activeWorkers.some(
    (worker) =>
      item.linkedDispatches.includes(worker.dispatchId) &&
      ['error', 'permission', 'credit'].includes(workerAttentionKind(worker))
  )
}

export interface ItemVisibilityFilter {
  selectedBotId?: string | null
  engineFilter?: 'all' | 'antigravity' | 'opencode'
  quickFilter?: 'all' | 'needs' | 'working' | 'reviewing' | 'waiting' | 'error' | 'local' | 'ssh'
  /** Aplica o mesmo filtro de estado de bot usado no grid. */
  botStateFilter?: BotStateFilter
  /** Remove itens `done` (esteira de itens ativos). */
  excludeDone?: boolean
}

/**
 * Itens visíveis na esteira. No filtro `local`/`ssh`, o host do próprio item (workspace
 * vinculado ou workers em `linkedDispatches`) vence o host do bot dono: um item do bot SSH
 * que rodou num workspace local pertence ao filtro local.
 */
export function visibleItems(
  items: TaskFlowItem[],
  bots: BotNode[],
  filter: ItemVisibilityFilter = {}
): TaskFlowItem[] {
  const botById = new Map(bots.map((bot) => [bot.id, bot]))
  const selectedBotId = filter.selectedBotId ?? null
  const engineFilter = filter.engineFilter ?? 'all'
  const quickFilter = filter.quickFilter ?? 'all'
  const botStateFilter = filter.botStateFilter ?? 'all'
  return items.filter((item) => {
    const owner = botById.get(item.ownerBotId)
    if (filter.excludeDone && item.status === 'done') return false
    if (selectedBotId && item.ownerBotId !== selectedBotId) return false
    if (engineFilter === 'antigravity' && owner?.agent !== 'antigravity') return false
    if (engineFilter === 'opencode' && owner?.agent !== 'opencode') return false
    if (botStateFilter !== 'all' && (!owner || !matchesBotStateFilter(owner, items, botStateFilter))) {
      return false
    }
    if (quickFilter === 'needs' && item.status !== 'needs-you') return false
    if (quickFilter === 'working' && item.status !== 'in-progress' && item.status !== 'reviewing') {
      return false
    }
    if (quickFilter === 'reviewing' && item.status !== 'reviewing' && owner?.liveState !== 'reviewing') {
      return false
    }
    if (quickFilter === 'waiting' && item.status !== 'waiting') return false
    if (quickFilter === 'error' && !itemHasAttentionError(item, owner)) return false
    if (quickFilter === 'local' || quickFilter === 'ssh') {
      const kind = quickFilter
      const linkedWorkers = (owner?.activeWorkers ?? []).filter((worker) =>
        item.linkedDispatches.includes(worker.dispatchId)
      )
      const hasOwnHost = Boolean(item.linkedWorkspaceHostId) || linkedWorkers.length > 0
      if (hasOwnHost) {
        const matches =
          (item.linkedWorkspaceHostId
            ? hostKindMatches(item.linkedWorkspaceHostId, kind)
            : false) || linkedWorkers.some((worker) => workerHostKind(worker) === kind)
        if (!matches) return false
      } else {
        const ownerKind = owner
          ? owner.hostKind ?? (owner.hostId ? hostKindOf(undefined, owner.hostId) : undefined)
          : undefined
        const hasHost =
          ownerKind === kind ||
          Boolean(
            owner?.activeWorkers.some(
              (worker) => worker.state === 'working' && workerHostKind(worker) === kind
            )
          )
        if (!hasHost) return false
      }
    }
    return true
  })
}

/**
 * Chave composta estável de item: host/ambiente + bot dono + número. Evita colisão
 * quando bots/ambientes diferentes usam o mesmo `number` (UI, notificações e edges).
 */
export function itemCompositeKey(
  item: Pick<TaskFlowItem, 'number' | 'ownerBotId' | 'linkedWorkspaceHostId'>,
  bots: readonly Pick<BotNode, 'id' | 'hostKind' | 'hostId'>[]
): string {
  const bot = bots.find((candidate) => candidate.id === item.ownerBotId)
  const owner = (item.ownerBotId || bot?.id || 'unknown').trim().toLowerCase()
  const hostKey =
    (bot?.hostId ?? '').trim().toLowerCase() ||
    bot?.hostKind ||
    (item.linkedWorkspaceHostId ?? '').trim().toLowerCase() ||
    `bot:${owner}`
  return `${hostKey}:${owner}:${item.number}`
}

function hostKindMatches(value: string | null | undefined, kind: 'local' | 'ssh'): boolean {
  return hostKindOf(undefined, value) === kind
}

function workerHostKind(worker: WorkerExecution): 'local' | 'ssh' {
  return hostKindOf(worker.hostKind, worker.hostId ?? worker.host)
}

/**
 * Host exibido no card do bot: preserva o host próprio do bot (`hostKind` / `hostId`)
 * e só cai no primeiro worker ativo quando o bot ainda não tem host definido.
 */
export function hostDisplayOfBot(
  bot: Pick<BotNode, 'hostKind' | 'hostId' | 'hostDetail' | 'activeWorkers'>
): { host: 'Local' | 'SSH'; hostKind: 'local' | 'ssh'; hostDetail?: string } {
  if (bot.hostKind || bot.hostId) {
    const hostKind = hostKindOf(bot.hostKind, bot.hostId)
    const host = hostKind === 'ssh' ? 'SSH' : 'Local'
    return {
      host,
      hostKind,
      ...(bot.hostDetail ? { hostDetail: bot.hostDetail } : {})
    }
  }
  const worker = bot.activeWorkers[0]
  if (worker) {
    const kind = workerHostKind(worker)
    return {
      host: kind === 'ssh' ? 'SSH' : 'Local',
      hostKind: kind,
      ...(worker.hostDetail ? { hostDetail: worker.hostDetail } : {})
    }
  }
  return {
    host: 'Local',
    hostKind: 'local',
    ...(bot.hostDetail ? { hostDetail: bot.hostDetail } : {})
  }
}

/** Tipo de host de um worker (`hostKind` explícito ou inferido do rótulo/`hostId`). */
export function hostKindOf(
  hostKind?: string | null,
  host?: string | null
): 'local' | 'ssh' {
  const kind = trimmed(hostKind).toLowerCase()
  if (kind === 'ssh') return 'ssh'
  if (kind === 'local') return 'local'
  const value = trimmed(host).toLowerCase()
  if (!value || value === 'local') return 'local'
  // Qualquer id/rótulo não-local (runtime:, ssh:, uuid, nome do ambiente) é remoto.
  return 'ssh'
}

/** Rótulo genérico de host a partir do id canônico ou do valor bruto. */
export function hostLabelOf(value?: string | null): 'Local' | 'SSH' {
  return hostKindOf(undefined, value) === 'ssh' ? 'SSH' : 'Local'
}
