import type {
  ActivityFeedCategory,
  ActivityFeedEvent,
  ActivityFeedEventKind,
  ActivityFeedOutcome
} from '../../types'
import {
  MIN_VALID_TIMESTAMP_MS,
  type LocalRuntimeReadOptions,
  type LocalUsageDbPaths
} from '../local-runtime'
import { truncateWordBoundaryText } from '../pedido-text'

export const MAX_ACTIVITY_FEED_EVENTS = 25
export const MAX_ACTIVITY_FEED_SUMMARY = 110
export const MAX_ACTIVITY_FEED_DETAIL = 900
export const MAX_ACTIVITY_FEED_DETAIL_TOTAL_BYTES = 20_000
const MAX_WORKER_SHORT_NAME = 48
const MAX_WORKER_SPEC_EXCERPT = 500

const EXCLUDED_MESSAGE_TYPES = new Set(['status', 'dispatch', 'heartbeat'])
const INCLUDED_MESSAGE_TYPES = new Set<ActivityFeedEventKind>([
  'handoff',
  'question',
  'reply',
  'worker_done',
  'escalation',
  'decision_gate',
  'merge_ready'
])
const CLOSING_ITEM_STATUSES = new Set(['done', 'canceled', 'cancelled'])

export interface ActivityFeedKnownBot {
  id?: string
  name?: string
  chatId?: string
  folder?: string
  hostId?: string
  sessionIds?: readonly string[]
}

export interface ActivityFeedSessionBotRef {
  botId?: string
  botName?: string
}

export interface ActivityFeedWorkerMeta {
  ordinal?: number
  label?: string
  workspaceId?: string
  worktreeId?: string
  worktreeName?: string
  worktreeBranch?: string
  worktreeIdentityKey?: string
  hostId?: string
  botId?: string
  chatId?: string
  taskTitle?: string
}

export interface ActivityFeedMessageRow {
  id?: unknown
  from_handle?: unknown
  to_handle?: unknown
  type?: unknown
  subject?: unknown
  body?: unknown
  run_id?: unknown
  created_at?: unknown
  payload?: unknown
}

export interface ActivityFeedContextRow {
  id?: unknown
  task_id?: unknown
  assignee_handle?: unknown
  assignee_orca_session_id?: unknown
  creator_orca_session_id?: unknown
  creator_handle?: unknown
  dispatched_at?: unknown
  completed_at?: unknown
  status?: unknown
  origin_ref?: unknown
  for_message_id?: unknown
  progress_note?: unknown
  brief_context?: unknown
  last_failure?: unknown
  termination_reason?: unknown
}

export interface ActivityFeedWorkerStateRow {
  dispatch_id?: unknown
  state?: unknown
  status?: unknown
  agent_terminal_handle?: unknown
  worktree_id?: unknown
  stage?: unknown
  last_error?: unknown
}

export interface ActivityFeedTaskRow {
  id?: unknown
  task_title?: unknown
  display_name?: unknown
  spec?: unknown
  status?: unknown
}

export interface ActivityFeedItemRow {
  uid?: unknown
  number?: unknown
  owner_bot_id?: unknown
  chat_id?: unknown
  title?: unknown
  status?: unknown
  created_at?: unknown
  closed_at?: unknown
  updated_at?: unknown
}

export interface ActivityFeedItemEventRow {
  id?: unknown
  item_uid?: unknown
  kind?: unknown
  actor?: unknown
  data?: unknown
  created_at?: unknown
}

export interface ActivityFeedItemLinkRow {
  item_uid?: unknown
  kind?: unknown
  ref?: unknown
}

export interface ActivityFeedDomainRecordRow {
  session_id?: unknown
  record_json?: unknown
}

export interface ActivityFeedRawData {
  messages?: readonly ActivityFeedMessageRow[]
  contexts?: readonly ActivityFeedContextRow[]
  workerStates?: readonly ActivityFeedWorkerStateRow[]
  tasks?: readonly ActivityFeedTaskRow[]
  items?: readonly ActivityFeedItemRow[]
  itemEvents?: readonly ActivityFeedItemEventRow[]
  itemLinks?: readonly ActivityFeedItemLinkRow[]
  domainRecords?: readonly ActivityFeedDomainRecordRow[]
  knownBots?: readonly ActivityFeedKnownBot[]
  sessionBots?: Record<string, ActivityFeedSessionBotRef>
  workerMeta?: Record<string, ActivityFeedWorkerMeta>
  workerOrdinals?: Record<string, number>
  resolveHandle?: (handle: string) => string | undefined
}

export interface ActivityFeedReadOptions extends LocalRuntimeReadOptions {
  paths?: Partial<LocalUsageDbPaths>
  knownBots?: readonly ActivityFeedKnownBot[]
  sessionBots?: Record<string, ActivityFeedSessionBotRef>
  workerMeta?: Record<string, ActivityFeedWorkerMeta>
  workerOrdinals?: Record<string, number>
  resolveHandle?: (handle: string) => string | undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') {
    const asNumber = Number(value)
    return Number.isFinite(asNumber) ? asNumber : undefined
  }
  return undefined
}

function validMs(value: unknown): number | undefined {
  const ms = finiteNumber(value)
  return ms !== undefined && ms >= MIN_VALID_TIMESTAMP_MS ? ms : undefined
}

function parseJsonRecord(value: unknown): Record<string, unknown> | undefined {
  if (isRecord(value)) return value
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function jsonRecordFromText(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.startsWith('{') ? parseJsonRecord(trimmed) : undefined
}

function workerStateValue(row: ActivityFeedWorkerStateRow | undefined): string | undefined {
  if (!row) return undefined
  return nonEmptyString(row.state) ?? nonEmptyString(row.status)
}

const SUCCESS_OUTCOME_TOKENS = new Set([
  'succeeded',
  'success',
  'successful',
  'completed',
  'complete',
  'done',
  'ok',
  'finished'
])
const ERROR_OUTCOME_TOKENS = new Set([
  'failed',
  'fail',
  'failure',
  'errored',
  'error',
  'timeout',
  'timed_out',
  'timedout',
  'crashed',
  'exception'
])
const CANCELED_OUTCOME_TOKENS = new Set([
  'canceled',
  'cancelled',
  'cancel',
  'stopped',
  'aborted',
  'abort',
  'interrupted',
  'interrupt',
  'abandoned',
  'abandon',
  'evicted',
  'eviction',
  'stop_unknown',
  'start_unknown',
  'operator_close'
])

function normalizeOutcomeValue(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
}

function classifyOutcomeValue(value: unknown): ActivityFeedOutcome | undefined {
  const raw = nonEmptyString(value)
  if (!raw) return undefined
  const token = normalizeOutcomeValue(raw)
  if (SUCCESS_OUTCOME_TOKENS.has(token)) return 'done'
  if (ERROR_OUTCOME_TOKENS.has(token)) return 'error'
  if (CANCELED_OUTCOME_TOKENS.has(token)) return 'canceled'
  const words = token.replace(/_/g, ' ')
  if (/\b(?:failed|fail|failure|errored|error|timed? out|timeout|crashed|exception)\b/.test(words)) {
    return 'error'
  }
  if (
    /\b(?:cancel(?:l)?(?:ed)?|stopped|abort(?:ed)?|interrupt(?:ed)?|abandoned|evicted|stop unknown|start unknown|operator close)\b/.test(
      words
    )
  ) {
    return 'canceled'
  }
  if (/\b(?:succeeded|success|completed?|done|finished|ok)\b/.test(words)) return 'done'
  return undefined
}

function payloadOutcome(payload: Record<string, unknown> | undefined): ActivityFeedOutcome | undefined {
  if (!payload) return undefined
  for (const key of ['outcome', 'turnOutcome', 'status', 'state', 'result'] as const) {
    const outcome = classifyOutcomeValue(payload[key])
    if (outcome) return outcome
  }
  return nonEmptyString(payload.error) ? 'error' : undefined
}

interface WorkerOutcomeSources {
  payload?: Record<string, unknown> | undefined
  workerState?: string | undefined
  dispatchStatus?: string | undefined
  terminationReason?: string | undefined
  lastFailure?: string | undefined
  lastError?: string | undefined
  subject?: unknown
  body?: unknown
  text?: string | undefined
}

function dispatchOutcomeSources(dispatch: ParsedDispatch | undefined): WorkerOutcomeSources {
  if (!dispatch) return {}
  return {
    workerState: dispatch.workerState,
    dispatchStatus: dispatch.status,
    terminationReason: dispatch.terminationReason,
    lastFailure: dispatch.lastFailure,
    lastError: dispatch.workerLastError
  }
}

const OUTCOME_LABEL_LINE_RE =
  /\b(?:status|outcome|resultado|state|estado|result)\s*[:=]\s*([a-z][a-z0-9_-]*)/
const LEADING_FAILURE_RE =
  /^(?:(?:worker|tarefa|execucao|dispatch|job|run)\s+)?(?:failed|falhou|falha|failure|erros?|erro|error|errored|timeout|timed out|timed_out|tempo esgotado|excecao|exception)\b/
const LEADING_CANCELED_RE =
  /^(?:(?:worker|tarefa|execucao|dispatch|job|run)\s+)?(?:cancelad[oa]|cancel(?:l)?ed|interrompid[oa]|interrupted|abortad[oa]|aborted|parado|parada|stopped)\b/
const FAILURE_PHRASE_RE =
  /\b(?:worker|tarefa|execucao|dispatch|job)\s+(?:falhou|failed|errored|parou\s+com\s+(?:erro|falha)|terminou\s+com\s+(?:erro|falha)|finalizou\s+com\s+(?:erro|falha)|encerrou\s+com\s+(?:erro|falha)|stopped\s+on\s+an\s+error)\b|\bfalhou\s+ao\b|\bfailed\s+to\b|\b(?:terminou|finalizou|encerrou|acabou)\s+com\s+(?:erro|falha|timeout)\b/
const CANCELED_PHRASE_RE =
  /\b(?:worker|tarefa|execucao|dispatch|job)\s+(?:foi\s+)?(?:cancelad[oa]|cancel(?:l)?ed|interrompid[oa]|interrupted|abortad[oa]|aborted|parado|parada|stopped)\b|\b(?:cancelad[oa]|interrompid[oa]|abortad[oa]|parado|parada)\s+(?:pelo|pela|por)\s+(?:usuario|operador|operadora|sistema|solicitacao)\b|\b(?:cancel(?:l)?ed|aborted|interrupted|stopped)\s+by\s+(?:the\s+)?(?:user|operator|request|system)\b|\b(?:cancelad[oa]|interrompid[oa])\s+a\s+pedido\b/

function foldOutcomeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function neutralizeSuccessMentions(value: string): string {
  return value
    .replace(
      /\b(?:sem|without|no|zero|nenhum|nenhuma|nao houve|nao houveram)\s+(?:(?:nenhum|nenhuma|um|uma|any)\s+)?(?:erros?|falhas?|errors?|failures?|problemas?)\b/g,
      ' '
    )
    .replace(
      /\b(?:erros?|falhas?|errors?|failures?)\s+(?:corrigid[oa]s?|resolvid[oa]s?|fixed|resolved)\b/g,
      ' '
    )
    .replace(
      /\b(?:corrigid[oa]s?|resolvid[oa]s?|fixed|resolved)\s+(?:(?:os|as|the)\s+)?(?:erros?|falhas?|errors?|failures?)\b/g,
      ' '
    )
    .replace(
      /\bcorrig(?:i|u|mos|ndo)\b[^.;\n]{0,60}\b(?:erros?|falhas?|errors?|failures?)\b/g,
      ' '
    )
}

function classifyOutcomeText(value: string | undefined): ActivityFeedOutcome | undefined {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return undefined
  const folded = neutralizeSuccessMentions(foldOutcomeText(raw))
  const lines = folded
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
  for (const line of lines) {
    const labeled = OUTCOME_LABEL_LINE_RE.exec(line)
    if (labeled) {
      const outcome = classifyOutcomeValue(labeled[1])
      if (outcome) return outcome
    }
    if (LEADING_FAILURE_RE.test(line) || FAILURE_PHRASE_RE.test(line)) return 'error'
    if (LEADING_CANCELED_RE.test(line) || CANCELED_PHRASE_RE.test(line)) return 'canceled'
  }
  return undefined
}

function firstNonEmptyLine(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  for (const line of value.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed) return trimmed
  }
  return undefined
}

function summaryOutcomeSource(sources: WorkerOutcomeSources): string | undefined {
  const subject = nonEmptyString(sources.subject)
  if (subject) return subject
  return firstNonEmptyLine(sources.body) ?? firstNonEmptyLine(sources.text)
}

function fullOutcomeTextSources(sources: WorkerOutcomeSources): (string | undefined)[] {
  const subject = nonEmptyString(sources.subject)
  const body = typeof sources.body === 'string' && sources.body.trim() ? sources.body : undefined
  const text = typeof sources.text === 'string' && sources.text.trim() ? sources.text : undefined
  return [subject, body, text]
}

function resolveWorkerOutcome(sources: WorkerOutcomeSources): ActivityFeedOutcome | undefined {
  const structured: (ActivityFeedOutcome | undefined)[] = [
    payloadOutcome(sources.payload),
    classifyOutcomeValue(sources.workerState),
    classifyOutcomeValue(sources.terminationReason),
    classifyOutcomeValue(sources.dispatchStatus),
    nonEmptyString(sources.lastFailure) || nonEmptyString(sources.lastError) ? 'error' : undefined
  ]
  const failure = structured.find((outcome) => outcome === 'canceled' || outcome === 'error')
  if (failure) return failure
  if (structured.includes('done')) {
    return classifyOutcomeText(summaryOutcomeSource(sources)) ?? 'done'
  }
  for (const text of fullOutcomeTextSources(sources)) {
    const fromText = classifyOutcomeText(text)
    if (fromText) return fromText
  }
  return undefined
}

function isWorkerHandle(handle: string): boolean {
  return /^(?:structworker[_:.-]|dispatch:)/i.test(handle.trim())
}

/** Colapsa quebras de linha/espaços e trunca em 1 linha limpa, sempre com `…` em limite de palavra. */
export function truncateFeedText(value: unknown, maxChars = MAX_ACTIVITY_FEED_SUMMARY): string {
  const clean = (typeof value === 'string' ? value : '').replace(/\s+/g, ' ').trim()
  if (!clean || maxChars <= 0) return ''
  return truncateWordBoundaryText(clean, maxChars)
}

/** Limpa e trunca texto multilinha do detalhe, preservando quebras úteis. */
export function formatActivityDetail(
  value: unknown,
  maxChars = MAX_ACTIVITY_FEED_DETAIL
): string {
  const raw = typeof value === 'string' ? value : ''
  if (!raw.trim() || maxChars <= 0) return ''
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
  const kept: string[] = []
  for (const line of lines) {
    if (!line) {
      if (kept.length > 0 && kept[kept.length - 1] !== '') kept.push('')
      continue
    }
    kept.push(line)
  }
  while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop()
  const clean = kept.join('\n')
  if (clean.length <= maxChars) return clean
  if (maxChars === 1) return '…'
  let end = maxChars - 1
  const last = clean.charCodeAt(end - 1)
  if (last >= 0xd800 && last <= 0xdbff) end -= 1
  return `${clean.slice(0, end)}…`
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

function truncateUtf8(value: string, maxBytes: number): string | undefined {
  if (maxBytes <= 0) return undefined
  if (utf8ByteLength(value) <= maxBytes) return value
  const ellipsis = '…'
  const budget = maxBytes - utf8ByteLength(ellipsis)
  if (budget <= 0) return undefined
  let out = ''
  let used = 0
  for (const char of value) {
    const bytes = utf8ByteLength(char)
    if (used + bytes > budget) break
    out += char
    used += bytes
  }
  return out ? `${out}${ellipsis}` : undefined
}

function feedDetailFromLines(lines: readonly (string | undefined | null | false)[]): string | undefined {
  const text = lines.filter((line): line is string => typeof line === 'string' && line.trim() !== '').join('\n')
  const clean = formatActivityDetail(text)
  return clean || undefined
}

function withDetail(event: ActivityFeedEvent, detail: string | undefined): ActivityFeedEvent {
  const clean = formatActivityDetail(detail)
  return clean ? { ...event, detailText: clean } : event
}

function applyActivityDetailBudget(events: ActivityFeedEvent[]): ActivityFeedEvent[] {
  let usedBytes = 0
  return events.map((event) => {
    const detail = event.detailText
    if (!detail) return event
    const bytes = utf8ByteLength(detail)
    const remaining = MAX_ACTIVITY_FEED_DETAIL_TOTAL_BYTES - usedBytes
    if (bytes <= remaining) {
      usedBytes += bytes
      return event
    }
    const fitted = truncateUtf8(detail, remaining)
    if (!fitted) {
      const copy: ActivityFeedEvent = { ...event }
      delete copy.detailText
      return copy
    }
    usedBytes += utf8ByteLength(fitted)
    return { ...event, detailText: fitted }
  })
}

export function shortHandleId(handle: string): string {
  const raw = handle.trim()
  if (!raw) return '???'
  const stripped = raw.replace(/^(?:orca_session_id:|structworker_|structworker:|bot:|run:|message:|worker:|dispatch:)+/i, '')
  const base = stripped || raw
  return base.slice(0, 8)
}

export function unknownHandleLabel(handle: string): string {
  return `desconhecido (${shortHandleId(handle)})`
}


export {
  EXCLUDED_MESSAGE_TYPES,
  INCLUDED_MESSAGE_TYPES,
  CLOSING_ITEM_STATUSES,
  MAX_WORKER_SHORT_NAME,
  MAX_WORKER_SPEC_EXCERPT,
  isRecord,
  nonEmptyString,
  finiteNumber,
  validMs,
  parseJsonRecord,
  jsonRecordFromText,
  workerStateValue,
  isWorkerHandle,
  feedDetailFromLines,
  withDetail,
  applyActivityDetailBudget,
  resolveWorkerOutcome,
  dispatchOutcomeSources
}
