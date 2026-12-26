// Feed Temporal read-only: projeta mensagens, workers e itens dos bancos locais
// (`orchestration.db`, `bot-items.sqlite`, `agent-session-domain.db`) para os últimos
// 25 eventos com timestamp real em BRT. Nunca usa "agora" como fallback de timestamp,
// nunca infere bot por pasta/horário e degrada para lista vazia se o DB faltar.
import { existsSync } from 'node:fs'
import type {
  ActivityFeedCategory,
  ActivityFeedEvent,
  ActivityFeedEventKind,
  ActivityFeedOutcome
} from '../types'
import { formatBrtClockParts } from './brt-time'
import { splitReturnSubjectBody, truncateWordBoundaryText } from './pedido-text'
import {
  MIN_VALID_TIMESTAMP_MS,
  parseUtcTimestampMs,
  resolveLocalUsagePaths,
  type LocalRuntimeReadOptions,
  type LocalUsageDbPaths
} from './local-runtime'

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

interface SqliteStatement {
  all(...params: unknown[]): unknown[]
}

interface SqliteDatabase {
  prepare(sql: string): SqliteStatement
  close(): void
}

interface SqliteModule {
  DatabaseSync: new (
    file: string,
    options?: { readOnly?: boolean; timeout?: number }
  ) => SqliteDatabase
}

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

interface BotIdentity {
  label?: string
  botId?: string
  chatId?: string
  folder?: string
  hostId?: string
}

interface ParsedTaskInfo {
  id: string
  title?: string
  displayName?: string
  spec?: string
  status?: string
}

interface ParsedDispatch {
  dispatchId: string
  taskId?: string
  assigneeHandle?: string
  assigneeSessionId?: string
  creatorSessionId?: string
  creatorHandle?: string
  originRef?: string
  itemUid?: string
  dispatchedAtMs?: number
  completedAtMs?: number
  status?: string
  progressNote?: string
  briefContext?: string
  lastFailure?: string
  terminationReason?: string
  taskTitle?: string
  taskSpec?: string
  taskStatus?: string
  workerState?: string
  workerStage?: string
  workerLastError?: string
  worktreeId?: string
  worktreeName?: string
  worktreeBranch?: string
  worktreeIdentityKey?: string
  hostId?: string
  metaLabel?: string
  ordinal?: number
  label: string
  item?: ParsedItemInfo
  ownerBot?: BotIdentity
  creatorBot?: BotIdentity
  botId?: string
  chatId?: string
  sessionId?: string
}

interface HandleResolver {
  resolve: (handle: string) => string
  resolveBotIdentity: (botId?: string, chatId?: string) => string
  resolveBotIdentityInfo: (botId?: string, chatId?: string) => BotIdentity
  resolveBotInfoForHandle: (handle: string) => BotIdentity
  resolveDispatch: (handle: string) => ParsedDispatch | undefined
  dispatchById: (dispatchId: string | undefined) => ParsedDispatch | undefined
  creatorLabel: (dispatch: ParsedDispatch) => string
  dispatchFields: (dispatch: ParsedDispatch | undefined) => Partial<ActivityFeedEvent>
  dispatchDetailLines: (dispatch: ParsedDispatch) => (string | undefined)[]
}

function hasIdentity(info: BotIdentity | undefined): info is BotIdentity {
  return Boolean(
    info &&
      (info.label || info.botId || info.chatId || info.folder || info.hostId)
  )
}

function pickIdentity(
  sources: readonly (BotIdentity | undefined)[],
  explicit: { botId?: string; chatId?: string } = {}
): BotIdentity {
  const result: BotIdentity = {}
  const label = sources.find((source) => source?.label)?.label
  if (label) result.label = label
  const botId = explicit.botId ?? sources.find((source) => source?.botId)?.botId
  if (botId) result.botId = botId
  const chatId = explicit.chatId ?? sources.find((source) => source?.chatId)?.chatId
  if (chatId) result.chatId = chatId
  const folder = sources.find((source) => source?.folder)?.folder
  if (folder) result.folder = folder
  const hostId = sources.find((source) => source?.hostId)?.hostId
  if (hostId) result.hostId = hostId
  return result
}

function worktreePathTail(value: string | undefined): string | undefined {
  const raw = (value ?? '').trim()
  if (!raw) return undefined
  if (raw.startsWith('folder:')) return 'Pasta'
  const separator = raw.indexOf('::')
  const pathPart = separator >= 0 ? raw.slice(separator + 2) : raw
  const tail = pathPart.split(/[\\/]/).filter(Boolean).pop()
  if (tail) return tail
  if (separator >= 0) return undefined
  return raw.length <= 60 && !/^[0-9a-f-]{16,}$/i.test(raw) ? raw : undefined
}

function shortWorkerName(value: unknown): string | undefined {
  const clean = truncateFeedText(value, MAX_WORKER_SHORT_NAME)
  return clean || undefined
}

function composeWorkerLabel(dispatch: ParsedDispatch): string | undefined {
  if (dispatch.metaLabel) return dispatch.metaLabel
  const itemTag = dispatch.item ? `(#${dispatch.item.number})` : undefined
  const taskName = shortWorkerName(dispatch.taskTitle)
  const worktreeName = shortWorkerName(dispatch.worktreeName ?? dispatch.worktreeBranch)
  const shortName = taskName ?? worktreeName
  if (dispatch.ordinal !== undefined) {
    if (itemTag) return `Worker #${dispatch.ordinal} ${itemTag}`
    return shortName ? `Worker #${dispatch.ordinal} · ${shortName}` : `Worker #${dispatch.ordinal}`
  }
  if (shortName) return itemTag ? `${shortName} ${itemTag}` : shortName
  if (itemTag) return `Worker ${itemTag}`
  const botLabel = dispatch.ownerBot?.label ?? dispatch.creatorBot?.label
  if (botLabel) return `Worker · ${botLabel}`
  return undefined
}

function sessionIdFromHandle(handle: string | undefined): string | undefined {
  const raw = (handle ?? '').trim()
  if (raw.toLowerCase().startsWith('orca_session_id:')) {
    return nonEmptyString(raw.slice('orca_session_id:'.length))
  }
  return undefined
}

function buildHandleResolver(
  data: ActivityFeedRawData,
  items: Map<string, ParsedItemInfo>,
  dispatchToItem: Map<string, string>
): HandleResolver {
  const sessionInfo = new Map<string, BotIdentity>()
  const botInfo = new Map<string, BotIdentity>()

  const mergeInfo = (
    map: Map<string, BotIdentity>,
    keyRaw: string | undefined,
    rawInfo: BotIdentity
  ): void => {
    const key = keyRaw?.trim().toLowerCase()
    if (!key) return
    const info = pickIdentity([rawInfo])
    const existing = map.get(key)
    if (!existing) {
      map.set(key, info)
      return
    }
    const merged: BotIdentity = { ...existing }
    if ((!merged.label || merged.label === merged.botId) && info.label) merged.label = info.label
    if (!merged.botId && info.botId) merged.botId = info.botId
    if (!merged.chatId && info.chatId) merged.chatId = info.chatId
    if (!merged.folder && info.folder) merged.folder = info.folder
    if (!merged.hostId && info.hostId) merged.hostId = info.hostId
    map.set(key, merged)
  }

  for (const [sessionId, ref] of Object.entries(data.sessionBots ?? {})) {
    const botId = nonEmptyString(ref?.botId)
    const label = nonEmptyString(ref?.botName) ?? botId
    if (!label && !botId) continue
    const info: BotIdentity = { ...(label ? { label } : {}), ...(botId ? { botId } : {}) }
    mergeInfo(sessionInfo, sessionId, info)
    if (botId) mergeInfo(botInfo, botId, info)
  }
  for (const bot of data.knownBots ?? []) {
    const botId = nonEmptyString(bot.id)
    const label = nonEmptyString(bot.name) ?? botId
    if (!label) continue
    const info: BotIdentity = {
      label,
      ...(botId ? { botId } : {}),
      ...(nonEmptyString(bot.chatId) ? { chatId: nonEmptyString(bot.chatId) } : {}),
      ...(nonEmptyString(bot.folder) ? { folder: nonEmptyString(bot.folder) } : {}),
      ...(nonEmptyString(bot.hostId) ? { hostId: nonEmptyString(bot.hostId) } : {})
    }
    if (botId) mergeInfo(botInfo, botId, info)
    mergeInfo(sessionInfo, nonEmptyString(bot.chatId), info)
    for (const sessionId of bot.sessionIds ?? []) mergeInfo(sessionInfo, sessionId, info)
  }

  const nativeToSession = new Map<string, string>()
  for (const row of data.domainRecords ?? []) {
    const sessionId = nonEmptyString(row.session_id)?.toLowerCase()
    if (!sessionId) continue
    const record = parseJsonRecord(row.record_json)
    const chain = record?.providerHandleChain
    if (!Array.isArray(chain)) continue
    for (const entry of chain) {
      if (!isRecord(entry) || !isRecord(entry.handle)) continue
      const handle = entry.handle
      const nativeId =
        nonEmptyString(handle.nativeId) ??
        nonEmptyString(handle.sessionId) ??
        nonEmptyString(handle.threadId)
      if (!nativeId) continue
      const key = nativeId.toLowerCase()
      if (!nativeToSession.has(key)) nativeToSession.set(key, sessionId)
    }
  }

  const resolveBotInfoForHandle = (handleRaw: string): BotIdentity => {
    const handle = (handleRaw ?? '').trim()
    if (!handle) return {}
    const explicit = nonEmptyString(data.resolveHandle?.(handle))
    if (explicit) return { label: explicit }
    const lowered = handle.toLowerCase()
    const direct = sessionInfo.get(lowered) ?? botInfo.get(lowered)
    if (direct) return direct
    if (lowered.startsWith('orca_session_id:')) {
      const token = handle.slice('orca_session_id:'.length).trim()
      const key = token.toLowerCase()
      const via = sessionInfo.get(key) ?? botInfo.get(key)
      if (via) return via
      const nativeSession = nativeToSession.get(key)
      if (nativeSession) {
        const fromNative = sessionInfo.get(nativeSession) ?? botInfo.get(nativeSession)
        if (fromNative) return fromNative
      }
    }
    if (lowered.startsWith('bot:')) {
      const key = handle.slice('bot:'.length).trim().toLowerCase()
      const via = botInfo.get(key) ?? sessionInfo.get(key)
      if (via) return via
    }
    const nativeSession = nativeToSession.get(lowered)
    if (nativeSession) {
      const fromNative = sessionInfo.get(nativeSession) ?? botInfo.get(nativeSession)
      if (fromNative) return fromNative
    }
    return {}
  }

  const resolveBotIdentityInfo = (botIdRaw?: string, chatIdRaw?: string): BotIdentity => {
    const botId = nonEmptyString(botIdRaw)
    const chatId = nonEmptyString(chatIdRaw)
    const chatKey = chatId?.toLowerCase()
    const botKey = botId?.toLowerCase()
    const sources = [
      chatKey ? sessionInfo.get(chatKey) ?? botInfo.get(chatKey) : undefined,
      botKey ? botInfo.get(botKey) : undefined,
      botKey ? sessionInfo.get(botKey) : undefined
    ]
    return pickIdentity(sources, {
      ...(botId ? { botId } : {}),
      ...(chatId ? { chatId } : {})
    })
  }

  const resolveBotIdentity = (botIdRaw?: string, chatIdRaw?: string): string => {
    const botId = nonEmptyString(botIdRaw)
    const chatId = nonEmptyString(chatIdRaw)
    const info = resolveBotIdentityInfo(botId, chatId)
    if (info.label) return info.label
    return unknownHandleLabel(botId ?? chatId ?? '')
  }

  const taskById = new Map<string, ParsedTaskInfo>()
  for (const row of data.tasks ?? []) {
    const id = nonEmptyString(row.id)
    if (!id) continue
    taskById.set(id, {
      id,
      ...(nonEmptyString(row.task_title) ? { title: nonEmptyString(row.task_title) } : {}),
      ...(nonEmptyString(row.display_name) ? { displayName: nonEmptyString(row.display_name) } : {}),
      ...(nonEmptyString(row.spec) ? { spec: nonEmptyString(row.spec) } : {}),
      ...(nonEmptyString(row.status) ? { status: nonEmptyString(row.status) } : {})
    })
  }

  const stateByDispatch = new Map<string, ActivityFeedWorkerStateRow>()
  const stateByTerminal = new Map<string, ActivityFeedWorkerStateRow>()
  for (const row of data.workerStates ?? []) {
    const dispatchId = nonEmptyString(row.dispatch_id)?.toLowerCase()
    if (dispatchId && !stateByDispatch.has(dispatchId)) stateByDispatch.set(dispatchId, row)
    const terminal = nonEmptyString(row.agent_terminal_handle)?.toLowerCase()
    if (terminal && !stateByTerminal.has(terminal)) stateByTerminal.set(terminal, row)
  }

  const metaByDispatch = new Map<string, ActivityFeedWorkerMeta>()
  for (const [dispatchId, meta] of Object.entries(data.workerMeta ?? {})) {
    const key = dispatchId.trim().toLowerCase()
    if (key && meta) metaByDispatch.set(key, meta)
  }
  const ordinalOverrides = new Map<string, number>()
  for (const [dispatchId, ordinal] of Object.entries(data.workerOrdinals ?? {})) {
    if (typeof ordinal === 'number' && Number.isFinite(ordinal) && ordinal > 0) {
      ordinalOverrides.set(dispatchId.trim().toLowerCase(), ordinal)
    }
  }

  const dispatchById = new Map<string, ParsedDispatch>()
  const dispatchByHandle = new Map<string, ParsedDispatch>()
  const dispatchBySession = new Map<string, ParsedDispatch>()

  for (const row of data.contexts ?? []) {
    const dispatchId = nonEmptyString(row.id)
    if (!dispatchId) continue
    const dispatchKey = dispatchId.toLowerCase()
    const assigneeHandle = nonEmptyString(row.assignee_handle)
    const stateRow =
      stateByDispatch.get(dispatchKey) ??
      (assigneeHandle ? stateByTerminal.get(assigneeHandle.toLowerCase()) : undefined)
    const meta = metaByDispatch.get(dispatchKey)
    const taskId = nonEmptyString(row.task_id)
    const task = taskId ? taskById.get(taskId) : undefined
    const originRef = nonEmptyString(row.origin_ref)
    const originItemUid =
      originRef?.startsWith('bot-item:')
        ? nonEmptyString(originRef.slice('bot-item:'.length))
        : undefined
    const itemUid =
      (originItemUid && items.has(originItemUid) ? originItemUid : undefined) ??
      dispatchToItem.get(dispatchId)
    const item = itemUid ? items.get(itemUid) : undefined
    const assigneeSessionId = nonEmptyString(row.assignee_orca_session_id)
    const creatorSessionId = nonEmptyString(row.creator_orca_session_id)
    const creatorHandle = nonEmptyString(row.creator_handle)
    const worktreeId =
      nonEmptyString(meta?.workspaceId) ??
      nonEmptyString(meta?.worktreeId) ??
      nonEmptyString(stateRow?.worktree_id)
    const worktreeName =
      nonEmptyString(meta?.worktreeName) ?? worktreePathTail(worktreeId)
    const worktreeBranch = nonEmptyString(meta?.worktreeBranch) ?? worktreePathTail(worktreeId)
    const taskTitle =
      nonEmptyString(task?.title) ??
      nonEmptyString(task?.displayName) ??
      nonEmptyString(meta?.taskTitle)
    const ownerBot = item ? resolveBotIdentityInfo(item.ownerBotId, item.chatId) : {}
    const creatorBot = pickIdentity([
      creatorSessionId ? resolveBotIdentityInfo(undefined, creatorSessionId) : undefined,
      creatorHandle ? resolveBotInfoForHandle(creatorHandle) : undefined,
      hasIdentity(ownerBot) ? ownerBot : undefined
    ])
    const dispatchedAtMs = parseUtcTimestampMs(row.dispatched_at)
    const completedAtMs = parseUtcTimestampMs(row.completed_at)
    const dispatch: ParsedDispatch = {
      dispatchId,
      ...(taskId ? { taskId } : {}),
      ...(assigneeHandle ? { assigneeHandle } : {}),
      ...(assigneeSessionId ? { assigneeSessionId } : {}),
      ...(creatorSessionId ? { creatorSessionId } : {}),
      ...(creatorHandle ? { creatorHandle } : {}),
      ...(originRef ? { originRef } : {}),
      ...(itemUid ? { itemUid } : {}),
      ...(dispatchedAtMs !== undefined ? { dispatchedAtMs } : {}),
      ...(completedAtMs !== undefined ? { completedAtMs } : {}),
      ...(nonEmptyString(row.status) ? { status: nonEmptyString(row.status) } : {}),
      ...(nonEmptyString(row.progress_note) ? { progressNote: nonEmptyString(row.progress_note) } : {}),
      ...(nonEmptyString(row.brief_context) ? { briefContext: nonEmptyString(row.brief_context) } : {}),
      ...(nonEmptyString(row.last_failure) ? { lastFailure: nonEmptyString(row.last_failure) } : {}),
      ...(nonEmptyString(row.termination_reason)
        ? { terminationReason: nonEmptyString(row.termination_reason) }
        : {}),
      ...(taskTitle ? { taskTitle } : {}),
      ...(nonEmptyString(task?.spec) ? { taskSpec: nonEmptyString(task?.spec) } : {}),
      ...(nonEmptyString(task?.status) ? { taskStatus: nonEmptyString(task?.status) } : {}),
      ...(workerStateValue(stateRow) ? { workerState: workerStateValue(stateRow) } : {}),
      ...(stateRow && nonEmptyString(stateRow.stage)
        ? { workerStage: nonEmptyString(stateRow.stage) }
        : {}),
      ...(stateRow && nonEmptyString(stateRow.last_error)
        ? { workerLastError: nonEmptyString(stateRow.last_error) }
        : {}),
      ...(worktreeId ? { worktreeId } : {}),
      ...(worktreeName ? { worktreeName } : {}),
      ...(worktreeBranch ? { worktreeBranch } : {}),
      ...(nonEmptyString(meta?.worktreeIdentityKey)
        ? { worktreeIdentityKey: nonEmptyString(meta?.worktreeIdentityKey) }
        : {}),
      ...(nonEmptyString(meta?.hostId) ? { hostId: nonEmptyString(meta?.hostId) } : {}),
      ...(nonEmptyString(meta?.label) ? { metaLabel: nonEmptyString(meta?.label) } : {}),
      ...(item ? { item } : {}),
      ...(hasIdentity(ownerBot) ? { ownerBot } : {}),
      ...(hasIdentity(creatorBot) ? { creatorBot } : {}),
      botId:
        item?.ownerBotId ??
        nonEmptyString(meta?.botId) ??
        creatorBot.botId ??
        ownerBot.botId,
      chatId:
        item?.chatId ??
        nonEmptyString(meta?.chatId) ??
        creatorBot.chatId ??
        ownerBot.chatId,
      sessionId: assigneeSessionId,
      label: ''
    }
    const explicitOrdinal =
      meta?.ordinal !== undefined ? meta.ordinal : ordinalOverrides.get(dispatchKey)
    if (typeof explicitOrdinal === 'number' && Number.isFinite(explicitOrdinal) && explicitOrdinal > 0) {
      dispatch.ordinal = explicitOrdinal
    }
    dispatchById.set(dispatchKey, dispatch)
    for (const key of [
      assigneeHandle,
      nonEmptyString(stateRow?.agent_terminal_handle),
      `dispatch:${dispatchId}`
    ]) {
      const lowered = key?.trim().toLowerCase()
      if (lowered && !dispatchByHandle.has(lowered)) dispatchByHandle.set(lowered, dispatch)
    }
    const sessionKey = assigneeSessionId?.toLowerCase()
    if (sessionKey && !dispatchBySession.has(sessionKey)) {
      dispatchBySession.set(sessionKey, dispatch)
    }
  }

  for (const row of data.workerStates ?? []) {
    const dispatchId = nonEmptyString(row.dispatch_id)
    if (!dispatchId) continue
    const dispatchKey = dispatchId.toLowerCase()
    if (dispatchById.has(dispatchKey)) continue
    const meta = metaByDispatch.get(dispatchKey)
    const terminalHandle = nonEmptyString(row.agent_terminal_handle)
    const worktreeId =
      nonEmptyString(meta?.workspaceId) ??
      nonEmptyString(meta?.worktreeId) ??
      nonEmptyString(row.worktree_id)
    const worktreeName = nonEmptyString(meta?.worktreeName) ?? worktreePathTail(worktreeId)
    const worktreeBranch = nonEmptyString(meta?.worktreeBranch) ?? worktreePathTail(worktreeId)
    const dispatch: ParsedDispatch = {
      dispatchId,
      ...(terminalHandle ? { assigneeHandle: terminalHandle } : {}),
      ...(workerStateValue(row) ? { workerState: workerStateValue(row) } : {}),
      ...(nonEmptyString(row.stage) ? { workerStage: nonEmptyString(row.stage) } : {}),
      ...(nonEmptyString(row.last_error) ? { workerLastError: nonEmptyString(row.last_error) } : {}),
      ...(worktreeId ? { worktreeId } : {}),
      ...(worktreeName ? { worktreeName } : {}),
      ...(worktreeBranch ? { worktreeBranch } : {}),
      ...(nonEmptyString(meta?.worktreeIdentityKey)
        ? { worktreeIdentityKey: nonEmptyString(meta?.worktreeIdentityKey) }
        : {}),
      ...(nonEmptyString(meta?.hostId) ? { hostId: nonEmptyString(meta?.hostId) } : {}),
      ...(nonEmptyString(meta?.label) ? { metaLabel: nonEmptyString(meta?.label) } : {}),
      ...(nonEmptyString(meta?.taskTitle) ? { taskTitle: nonEmptyString(meta?.taskTitle) } : {}),
      label: ''
    }
    const explicitOrdinal =
      meta?.ordinal !== undefined ? meta.ordinal : ordinalOverrides.get(dispatchKey)
    if (typeof explicitOrdinal === 'number' && Number.isFinite(explicitOrdinal) && explicitOrdinal > 0) {
      dispatch.ordinal = explicitOrdinal
    }
    dispatchById.set(dispatchKey, dispatch)
    for (const key of [terminalHandle, `dispatch:${dispatchId}`]) {
      const lowered = key?.trim().toLowerCase()
      if (lowered && !dispatchByHandle.has(lowered)) dispatchByHandle.set(lowered, dispatch)
    }
  }

  for (const dispatch of dispatchById.values()) {
    dispatch.label =
      composeWorkerLabel(dispatch) ??
      unknownHandleLabel(
        dispatch.assigneeHandle ?? dispatch.assigneeSessionId ?? dispatch.dispatchId
      )
  }

  const resolveDispatch = (handleRaw: string): ParsedDispatch | undefined => {
    const handle = (handleRaw ?? '').trim()
    if (!handle) return undefined
    const lowered = handle.toLowerCase()
    if (lowered.startsWith('dispatch:')) {
      return dispatchById.get(lowered.slice('dispatch:'.length).trim())
    }
    const byHandle = dispatchByHandle.get(lowered)
    if (byHandle) return byHandle
    const byId = dispatchById.get(lowered)
    if (byId) return byId
    if (lowered.startsWith('orca_session_id:')) {
      const token = lowered.slice('orca_session_id:'.length).trim()
      const bySession = dispatchBySession.get(token)
      if (bySession) return bySession
    }
    return dispatchBySession.get(lowered)
  }

  const dispatchByIdLookup = (dispatchId: string | undefined): ParsedDispatch | undefined => {
    const key = nonEmptyString(dispatchId)?.toLowerCase()
    return key ? dispatchById.get(key) : undefined
  }

  const creatorLabel = (dispatch: ParsedDispatch): string => {
    const label = dispatch.creatorBot?.label ?? dispatch.ownerBot?.label
    if (label) return label
    const fallbackId =
      dispatch.creatorSessionId ??
      dispatch.creatorHandle ??
      dispatch.ownerBot?.botId ??
      dispatch.item?.ownerBotId ??
      dispatch.botId ??
      ''
    return unknownHandleLabel(fallbackId)
  }

  const dispatchFields = (dispatch: ParsedDispatch | undefined): Partial<ActivityFeedEvent> => {
    if (!dispatch) return {}
    return {
      ...(dispatch.botId ? { botId: dispatch.botId } : {}),
      ...(dispatch.chatId ? { chatId: dispatch.chatId } : {}),
      ...(dispatch.sessionId ? { sessionId: dispatch.sessionId } : {}),
      ...(dispatch.worktreeId ? { workspaceId: dispatch.worktreeId } : {}),
      ...(dispatch.worktreeBranch ? { worktreeBranch: dispatch.worktreeBranch } : {}),
      ...(dispatch.worktreeIdentityKey
        ? { worktreeIdentityKey: dispatch.worktreeIdentityKey }
        : {}),
      ...(dispatch.hostId ? { hostId: dispatch.hostId } : {}),
      ...(dispatch.label ? { workerLabel: dispatch.label } : {}),
      ...(dispatch.item
        ? {
            itemUid: dispatch.item.uid,
            itemNumber: dispatch.item.number,
            itemOwnerBotId: dispatch.item.ownerBotId
          }
        : {})
    }
  }

  const dispatchDetailLines = (dispatch: ParsedDispatch): (string | undefined)[] => {
    const lines: (string | undefined)[] = [`Worker: ${dispatch.label}`]
    if (dispatch.taskTitle) lines.push(`Tarefa: ${dispatch.taskTitle}`)
    if (dispatch.item) lines.push(`Item #${dispatch.item.number}: ${dispatch.item.title}`)
    if (dispatch.worktreeName || dispatch.worktreeBranch) {
      const parts = [dispatch.worktreeName, dispatch.worktreeBranch].filter(
        (part, index, all): part is string =>
          Boolean(part) && all.indexOf(part) === index
      )
      lines.push(`Worktree: ${parts.join(' · ')}`)
    }
    if (dispatch.progressNote) lines.push(`Progresso: ${dispatch.progressNote}`)
    if (dispatch.briefContext) lines.push(`Contexto: ${dispatch.briefContext}`)
    const failure = dispatch.lastFailure ?? dispatch.workerLastError
    if (failure) lines.push(`Falha: ${failure}`)
    if (dispatch.terminationReason) lines.push(`Encerramento: ${dispatch.terminationReason}`)
    const hasNoteOrError = Boolean(
      dispatch.progressNote ||
        dispatch.briefContext ||
        dispatch.lastFailure ||
        dispatch.terminationReason ||
        dispatch.workerLastError
    )
    if (!hasNoteOrError && dispatch.taskSpec) {
      lines.push(`Spec: ${formatActivityDetail(dispatch.taskSpec, MAX_WORKER_SPEC_EXCERPT)}`)
    }
    return lines
  }

  const resolve = (handleRaw: string): string => {
    const handle = (handleRaw ?? '').trim()
    if (!handle) return unknownHandleLabel('')
    const explicit = nonEmptyString(data.resolveHandle?.(handle))
    if (explicit) return explicit
    const dispatch = resolveDispatch(handle)
    if (dispatch) return dispatch.label
    const bot = resolveBotInfoForHandle(handle)
    if (bot.label) return bot.label
    return unknownHandleLabel(handle)
  }

  return {
    resolve,
    resolveBotIdentity,
    resolveBotIdentityInfo,
    resolveBotInfoForHandle,
    resolveDispatch,
    dispatchById: dispatchByIdLookup,
    creatorLabel,
    dispatchFields,
    dispatchDetailLines
  }
}

interface ParsedItemInfo {
  uid: string
  number: number
  ownerBotId: string
  title: string
  chatId?: string
  createdAtMs?: number
  closedAtMs?: number
}

function parseItemRows(rows: readonly ActivityFeedItemRow[]): Map<string, ParsedItemInfo> {
  const items = new Map<string, ParsedItemInfo>()
  for (const row of rows) {
    const uid = nonEmptyString(row.uid)
    const number = finiteNumber(row.number)
    const ownerBotId = nonEmptyString(row.owner_bot_id)
    if (!uid || number === undefined || !ownerBotId) continue
    items.set(uid, {
      uid,
      number,
      ownerBotId,
      title: nonEmptyString(row.title) ?? `Item #${number}`,
      ...(nonEmptyString(row.chat_id) ? { chatId: nonEmptyString(row.chat_id) } : {}),
      ...(validMs(row.created_at) !== undefined ? { createdAtMs: validMs(row.created_at) } : {}),
      ...(validMs(row.closed_at) !== undefined ? { closedAtMs: validMs(row.closed_at) } : {})
    })
  }
  return items
}

function itemLinkFields(
  items: Map<string, ParsedItemInfo>,
  itemUid: string | undefined
): Pick<ActivityFeedEvent, 'itemUid' | 'itemNumber' | 'itemOwnerBotId'> {
  if (!itemUid) return {}
  const item = items.get(itemUid)
  if (!item) return {}
  return { itemUid: item.uid, itemNumber: item.number, itemOwnerBotId: item.ownerBotId }
}

function buildItemLinks(
  items: Map<string, ParsedItemInfo>,
  contexts: readonly ActivityFeedContextRow[],
  itemLinks: readonly ActivityFeedItemLinkRow[],
  itemEvents: readonly ActivityFeedItemEventRow[]
): { dispatchToItem: Map<string, string>; messageToItem: Map<string, string> } {
  const dispatchToItem = new Map<string, string>()
  const messageToItem = new Map<string, string>()

  const linkDispatch = (dispatchId: string | undefined, itemUid: string | undefined): void => {
    const cleanDispatch = nonEmptyString(dispatchId)
    if (!cleanDispatch || !itemUid || !items.has(itemUid)) return
    if (!dispatchToItem.has(cleanDispatch)) dispatchToItem.set(cleanDispatch, itemUid)
  }
  const linkMessage = (messageId: string | undefined, itemUid: string | undefined): void => {
    const cleanMessage = nonEmptyString(messageId)
    if (!cleanMessage || !itemUid || !items.has(itemUid)) return
    if (!messageToItem.has(cleanMessage)) messageToItem.set(cleanMessage, itemUid)
  }
  const collectRefs = (value: unknown, out: string[]): void => {
    if (typeof value === 'string') {
      out.push(value)
      return
    }
    if (Array.isArray(value)) {
      for (const entry of value) collectRefs(entry, out)
    }
  }

  for (const context of contexts) {
    const dispatchId = nonEmptyString(context.id)
    const originRef = nonEmptyString(context.origin_ref)
    const itemUid = originRef?.startsWith('bot-item:')
      ? originRef.slice('bot-item:'.length).trim()
      : undefined
    linkDispatch(dispatchId, itemUid)
  }
  for (const link of itemLinks) {
    const itemUid = nonEmptyString(link.item_uid)
    const ref = nonEmptyString(link.ref)
    if (!itemUid || !ref) continue
    const kind = (nonEmptyString(link.kind) ?? '').toLowerCase()
    if (kind === 'dispatch') {
      linkDispatch(ref.replace(/^dispatch:/i, ''), itemUid)
    }
    for (const match of ref.matchAll(/msg_[A-Za-z0-9]+/g)) {
      linkMessage(match[0], itemUid)
    }
  }
  for (const event of itemEvents) {
    const itemUid = nonEmptyString(event.item_uid)
    if (!itemUid) continue
    const kind = (nonEmptyString(event.kind) ?? '').toLowerCase()
    if (kind === 'linked') {
      const data = parseJsonRecord(event.data)
      const refs: string[] = []
      collectRefs(data?.links, refs)
      for (const ref of refs) {
        if (ref.startsWith('dispatch:')) {
          linkDispatch(ref.slice('dispatch:'.length), itemUid)
        }
        for (const match of ref.matchAll(/msg_[A-Za-z0-9]+/g)) {
          linkMessage(match[0], itemUid)
        }
      }
    }
  }
  for (const context of contexts) {
    const dispatchId = nonEmptyString(context.id)
    const forMessageId = nonEmptyString(context.for_message_id)
    if (!dispatchId || !forMessageId) continue
    linkMessage(forMessageId, dispatchToItem.get(dispatchId))
  }
  return { dispatchToItem, messageToItem }
}

interface FeedDraft {
  event: ActivityFeedEvent
}

function baseEvent(
  id: string,
  category: ActivityFeedCategory,
  kind: ActivityFeedEventKind,
  timestampMs: number,
  actorLabel: string,
  targetLabel: string,
  summary: string
): ActivityFeedEvent {
  const brt = formatBrtClockParts(timestampMs)
  return {
    id,
    category,
    kind,
    timestampMs,
    timeBrt: brt.timeBrt,
    dateBrt: brt.dateBrt,
    actorLabel,
    targetLabel,
    summary: truncateFeedText(summary, MAX_ACTIVITY_FEED_SUMMARY)
  }
}

function eventsFromMessages(
  rows: readonly ActivityFeedMessageRow[],
  items: Map<string, ParsedItemInfo>,
  resolver: HandleResolver,
  messageToItem: Map<string, string>
): ActivityFeedEvent[] {
  const events: ActivityFeedEvent[] = []
  for (const row of rows) {
    const id = nonEmptyString(row.id)
    if (!id) continue
    const typeRaw = nonEmptyString(row.type)?.toLowerCase()
    if (!typeRaw || EXCLUDED_MESSAGE_TYPES.has(typeRaw)) continue
    if (!INCLUDED_MESSAGE_TYPES.has(typeRaw as ActivityFeedEventKind)) continue
    const timestampMs = parseUtcTimestampMs(row.created_at)
    if (timestampMs === undefined) continue
    const payload = parseJsonRecord(row.payload) ?? jsonRecordFromText(row.body)
    const payloadDispatchId =
      nonEmptyString(payload?.dispatchId) ?? nonEmptyString(payload?.dispatch_id)
    const payloadDispatch = payloadDispatchId ? resolver.dispatchById(payloadDispatchId) : undefined
    const fromHandle = nonEmptyString(row.from_handle) ?? ''
    const toHandle = nonEmptyString(row.to_handle) ?? ''
    const actorDispatch =
      resolver.resolveDispatch(fromHandle) ??
      (payloadDispatch && (isWorkerHandle(fromHandle) || typeRaw === 'worker_done')
        ? payloadDispatch
        : undefined)
    const targetIsRun = toHandle.toLowerCase().startsWith('run:')
    const targetDispatch = targetIsRun ? undefined : resolver.resolveDispatch(toHandle)
    const category: ActivityFeedCategory =
      typeRaw === 'worker_done' ||
      Boolean(actorDispatch) ||
      Boolean(targetDispatch) ||
      Boolean(payloadDispatch) ||
      isWorkerHandle(fromHandle) ||
      isWorkerHandle(toHandle)
        ? 'workers'
        : 'handoffs'

    let actorLabel = ''
    let targetLabel = ''
    let fields: Partial<ActivityFeedEvent> = {}

    if (actorDispatch) {
      actorLabel = actorDispatch.label
      fields = resolver.dispatchFields(actorDispatch)
      if (targetIsRun) {
        targetLabel = resolver.creatorLabel(actorDispatch)
      } else if (targetDispatch) {
        targetLabel = targetDispatch.label
      } else {
        const targetInfo = resolver.resolveBotInfoForHandle(toHandle)
        targetLabel = targetInfo.label ?? resolver.resolve(toHandle)
      }
    } else if (targetDispatch) {
      const actorInfo = resolver.resolveBotInfoForHandle(fromHandle)
      actorLabel = actorInfo.label ?? resolver.resolve(fromHandle)
      targetLabel = targetDispatch.label
      const actorSession = sessionIdFromHandle(fromHandle)
      fields = {
        ...(actorInfo.botId ? { botId: actorInfo.botId } : {}),
        ...(actorInfo.chatId ? { chatId: actorInfo.chatId } : {}),
        ...(actorSession ? { sessionId: actorSession } : {}),
        ...(actorInfo.hostId ? { hostId: actorInfo.hostId } : {})
      }
    } else {
      const actorInfo = resolver.resolveBotInfoForHandle(fromHandle)
      actorLabel = actorInfo.label ?? resolver.resolve(fromHandle)
      if (targetIsRun) {
        targetLabel = resolver.resolve(toHandle)
      } else {
        const targetInfo = resolver.resolveBotInfoForHandle(toHandle)
        targetLabel = targetInfo.label ?? resolver.resolve(toHandle)
      }
      const actorSession = sessionIdFromHandle(fromHandle)
      fields = {
        ...(actorInfo.botId ? { botId: actorInfo.botId } : {}),
        ...(actorInfo.chatId ? { chatId: actorInfo.chatId } : {}),
        ...(actorSession ? { sessionId: actorSession } : {}),
        ...(actorInfo.hostId ? { hostId: actorInfo.hostId } : {})
      }
    }

    const splitReturn = splitReturnSubjectBody(row.subject, row.body)
    const subjectFull = splitReturn.subject
    const bodyFull = splitReturn.body
    const detail = [subjectFull, bodyFull].filter(Boolean).join('\n\n')
    const subject = truncateFeedText(subjectFull, MAX_ACTIVITY_FEED_SUMMARY)
    const summary = subject || typeRaw
    const outcome =
      typeRaw === 'worker_done'
        ? resolveWorkerOutcome({
            payload,
            ...dispatchOutcomeSources(actorDispatch ?? targetDispatch),
            subject: subjectFull,
            body: bodyFull
          }) ?? 'done'
        : undefined
    const linkUid =
      messageToItem.get(id) ??
      actorDispatch?.item?.uid ??
      targetDispatch?.item?.uid ??
      payloadDispatch?.item?.uid
    const event: ActivityFeedEvent = {
      ...baseEvent(
        `msg:${id}`,
        category,
        typeRaw as ActivityFeedEventKind,
        timestampMs,
        actorLabel,
        targetLabel,
        summary
      ),
      ...fields,
      ...itemLinkFields(items, linkUid),
      ...(outcome ? { outcome } : {})
    }
    events.push(withDetail(event, detail))
  }
  return events
}

function sessionLabel(
  sessionId: string | undefined,
  handle: string | undefined,
  resolver: HandleResolver
): string {
  const cleanSession = nonEmptyString(sessionId)
  if (cleanSession) return resolver.resolve(`orca_session_id:${cleanSession}`)
  const cleanHandle = nonEmptyString(handle)
  if (cleanHandle) return resolver.resolve(cleanHandle)
  return resolver.resolve('')
}

function workerTitleSuffix(workerLabel: string, taskTitle: string | undefined): string {
  if (!taskTitle) return ''
  const short = shortWorkerName(taskTitle)
  if (short) {
    const prefix = short.replace(/…$/, '').toLowerCase()
    if (prefix && workerLabel.toLowerCase().includes(prefix)) return ''
  }
  return ` · ${taskTitle}`
}

function eventsFromContexts(
  contexts: readonly ActivityFeedContextRow[],
  workerStates: readonly ActivityFeedWorkerStateRow[],
  tasks: readonly ActivityFeedTaskRow[],
  items: Map<string, ParsedItemInfo>,
  resolver: HandleResolver,
  dispatchToItem: Map<string, string>
): ActivityFeedEvent[] {
  const stateByDispatch = new Map<string, string>()
  for (const row of workerStates) {
    const dispatchId = nonEmptyString(row.dispatch_id)
    const state = workerStateValue(row)?.toLowerCase()
    if (dispatchId && state) stateByDispatch.set(dispatchId, state)
  }
  const titleByTask = new Map<string, string>()
  for (const row of tasks) {
    const taskId = nonEmptyString(row.id)
    const title = nonEmptyString(row.task_title) ?? nonEmptyString(row.display_name)
    if (taskId && title) titleByTask.set(taskId, title)
  }

  const events: ActivityFeedEvent[] = []
  for (const row of contexts) {
    const dispatchId = nonEmptyString(row.id)
    if (!dispatchId) continue
    const dispatch = resolver.dispatchById(dispatchId)
    const taskTitle = titleByTask.get(nonEmptyString(row.task_id) ?? '')
    const creatorLabel = dispatch
      ? resolver.creatorLabel(dispatch)
      : sessionLabel(nonEmptyString(row.creator_orca_session_id), undefined, resolver)
    const assigneeLabel = dispatch
      ? dispatch.label
      : sessionLabel(
          nonEmptyString(row.assignee_orca_session_id),
          nonEmptyString(row.assignee_handle),
          resolver
        )
    const link = itemLinkFields(items, dispatchToItem.get(dispatchId))
    const titleSuffix = workerTitleSuffix(assigneeLabel, taskTitle)
    const detail = dispatch ? feedDetailFromLines(resolver.dispatchDetailLines(dispatch)) : undefined
    const sharedFields: Partial<ActivityFeedEvent> = {
      dispatchId,
      ...link,
      ...(dispatch ? resolver.dispatchFields(dispatch) : {})
    }

    const dispatchedAtMs = parseUtcTimestampMs(row.dispatched_at)
    if (dispatchedAtMs !== undefined) {
      events.push(
        withDetail(
          {
            ...baseEvent(
              `worker:start:${dispatchId}`,
              'workers',
              'worker_start',
              dispatchedAtMs,
              creatorLabel,
              assigneeLabel,
              `Worker iniciado · ${assigneeLabel}${titleSuffix}`
            ),
            ...sharedFields
          },
          detail
        )
      )
    }

    const completedAtMs = parseUtcTimestampMs(row.completed_at)
    const state = stateByDispatch.get(dispatchId)
    if (completedAtMs !== undefined && state !== 'stop_unknown') {
      const stateSuffix = state ? ` (${state})` : ''
      const outcome =
        resolveWorkerOutcome({
          ...dispatchOutcomeSources(dispatch),
          workerState: dispatch?.workerState ?? state,
          body: nonEmptyString(row.progress_note)
        }) ?? 'done'
      events.push(
        withDetail(
          {
            ...baseEvent(
              `worker:finish:${dispatchId}`,
              'workers',
              'worker_finish',
              completedAtMs,
              creatorLabel,
              assigneeLabel,
              `Worker finalizado${stateSuffix} · ${assigneeLabel}${titleSuffix}`
            ),
            ...sharedFields,
            outcome
          },
          detail
        )
      )
    }
  }
  return events
}

interface ActivityActorInfo {
  label?: string
  botId?: string
  chatId?: string
  sessionId?: string
  hostId?: string
}

function actorInfoFromEventData(
  rawActor: unknown,
  resolver: HandleResolver
): ActivityActorInfo | undefined {
  if (typeof rawActor === 'string' && !rawActor.trim().startsWith('{')) {
    const clean = rawActor.trim()
    if (!clean) return undefined
    const info = resolver.resolveBotInfoForHandle(clean)
    const sessionId = sessionIdFromHandle(clean)
    return {
      label: info.label ?? resolver.resolve(clean),
      ...(info.botId ? { botId: info.botId } : {}),
      ...(info.chatId ? { chatId: info.chatId } : {}),
      ...(sessionId ? { sessionId } : {}),
      ...(info.hostId ? { hostId: info.hostId } : {})
    }
  }
  const actor = parseJsonRecord(rawActor)
  if (!actor) return undefined
  const botId = nonEmptyString(actor.botId)
  const chatId = nonEmptyString(actor.chatId)
  if (!botId && !chatId) {
    const sessionId = nonEmptyString(actor.sessionId) ?? nonEmptyString(actor.session_id)
    return sessionId
      ? { label: resolver.resolve(`orca_session_id:${sessionId}`), sessionId }
      : undefined
  }
  const info = resolver.resolveBotIdentityInfo(botId, chatId)
  const resolvedBotId = info.botId ?? botId
  const resolvedChatId = info.chatId ?? chatId
  return {
    label: info.label ?? resolver.resolveBotIdentity(botId, chatId),
    ...(resolvedBotId ? { botId: resolvedBotId } : {}),
    ...(resolvedChatId ? { chatId: resolvedChatId } : {}),
    ...(info.hostId ? { hostId: info.hostId } : {})
  }
}

function statusLabel(value: string | undefined): string {
  return truncateFeedText(value ?? '?', 32)
}

function itemOwnerInfo(
  info: ParsedItemInfo,
  resolver: HandleResolver
): { label: string; botId?: string; chatId?: string; hostId?: string } {
  const owner = resolver.resolveBotIdentityInfo(info.ownerBotId, info.chatId)
  return {
    label: owner.label ?? resolver.resolveBotIdentity(info.ownerBotId, info.chatId),
    botId: owner.botId ?? info.ownerBotId,
    ...(owner.chatId ?? info.chatId ? { chatId: owner.chatId ?? info.chatId } : {}),
    ...(owner.hostId ? { hostId: owner.hostId } : {})
  }
}

function itemEventFields(
  link: Pick<ActivityFeedEvent, 'itemUid' | 'itemNumber' | 'itemOwnerBotId'>,
  owner: { botId?: string; chatId?: string; hostId?: string },
  actor: ActivityActorInfo | undefined
): Partial<ActivityFeedEvent> {
  const botId = actor?.botId ?? owner.botId
  const chatId = actor?.chatId ?? owner.chatId
  const hostId = actor?.hostId ?? owner.hostId
  return {
    ...link,
    ...(botId ? { botId } : {}),
    ...(chatId ? { chatId } : {}),
    ...(actor?.sessionId ? { sessionId: actor.sessionId } : {}),
    ...(hostId ? { hostId } : {})
  }
}

function eventsFromItems(
  rows: readonly ActivityFeedItemRow[],
  itemEvents: readonly ActivityFeedItemEventRow[],
  items: Map<string, ParsedItemInfo>,
  resolver: HandleResolver
): ActivityFeedEvent[] {
  const events: ActivityFeedEvent[] = []
  const eventsByItem = new Map<string, ActivityFeedItemEventRow[]>()
  for (const row of itemEvents) {
    const itemUid = nonEmptyString(row.item_uid)
    if (!itemUid || !items.has(itemUid)) continue
    const list = eventsByItem.get(itemUid) ?? []
    list.push(row)
    eventsByItem.set(itemUid, list)
  }

  for (const item of rows) {
    const uid = nonEmptyString(item.uid)
    if (!uid) continue
    const info = items.get(uid)
    if (!info) continue
    const itemEventsForUid = eventsByItem.get(uid) ?? []
    const sortedEvents = [...itemEventsForUid].sort((a, b) => {
      const at = validMs(a.created_at) ?? 0
      const bt = validMs(b.created_at) ?? 0
      return at - bt || (finiteNumber(a.id) ?? 0) - (finiteNumber(b.id) ?? 0)
    })
    const link = itemLinkFields(items, uid)
    const owner = itemOwnerInfo(info, resolver)
    const ownerLabel = owner.label
    const titleLine = `Item #${info.number}: ${info.title}`

    let madeEvent: ActivityFeedItemEventRow | undefined
    let hasCloseEvent = false
    for (const eventRow of sortedEvents) {
      const kind = (nonEmptyString(eventRow.kind) ?? '').toLowerCase()
      const hasValidTimestamp = validMs(eventRow.created_at) !== undefined
      if (kind === 'made' && !madeEvent && hasValidTimestamp) madeEvent = eventRow
      if (kind === 'closed' && hasValidTimestamp) hasCloseEvent = true
      if (kind === 'status' && hasValidTimestamp) {
        const data = parseJsonRecord(eventRow.data)
        const to = nonEmptyString(data?.to)?.toLowerCase()
        if (to && CLOSING_ITEM_STATUSES.has(to)) hasCloseEvent = true
      }
    }

    const madeTimestamp = madeEvent ? validMs(madeEvent.created_at) : undefined
    if (madeEvent && madeTimestamp !== undefined) {
      const actor = actorInfoFromEventData(madeEvent.actor, resolver)
      const actorLabel = actor?.label ?? ownerLabel
      events.push(
        withDetail(
          {
            ...baseEvent(
              `item:made:${finiteNumber(madeEvent.id) ?? uid}`,
              'items',
              'item_created',
              madeTimestamp,
              actorLabel,
              ownerLabel,
              `Item #${info.number} criado: ${info.title}`
            ),
            ...itemEventFields(link, owner, actor)
          },
          titleLine
        )
      )
    } else if (info.createdAtMs !== undefined) {
      events.push(
        withDetail(
          {
            ...baseEvent(
              `item:created:${uid}`,
              'items',
              'item_created',
              info.createdAtMs,
              ownerLabel,
              ownerLabel,
              `Item #${info.number} criado: ${info.title}`
            ),
            ...itemEventFields(link, owner, undefined)
          },
          titleLine
        )
      )
    }

    for (const eventRow of sortedEvents) {
      const kind = (nonEmptyString(eventRow.kind) ?? '').toLowerCase()
      const timestampMs = validMs(eventRow.created_at)
      if (timestampMs === undefined) continue
      const actor = actorInfoFromEventData(eventRow.actor, resolver)
      const actorLabel = actor?.label ?? ownerLabel
      const eventId = finiteNumber(eventRow.id) ?? `${uid}:${timestampMs}`
      const fields = itemEventFields(link, owner, actor)
      if (kind === 'status') {
        const data = parseJsonRecord(eventRow.data)
        const fromRaw = nonEmptyString(data?.from)
        const toRaw = nonEmptyString(data?.to)
        const toLower = toRaw?.toLowerCase()
        const noteRaw = typeof data?.note === 'string' ? data.note.trim() : ''
        const noteSummary = truncateFeedText(noteRaw, MAX_ACTIVITY_FEED_SUMMARY)
        if (toLower && CLOSING_ITEM_STATUSES.has(toLower)) {
          events.push(
            withDetail(
              {
                ...baseEvent(
                  `item:event:${eventId}`,
                  'items',
                  'item_closed',
                  timestampMs,
                  actorLabel,
                  ownerLabel,
                  `Item #${info.number} fechado (${statusLabel(toRaw)})${noteSummary ? ` · ${noteSummary}` : ''}`
                ),
                ...fields
              },
              feedDetailFromLines([
                titleLine,
                `Fechado (${toRaw ?? fromRaw ?? 'done'})`,
                noteRaw ? `Nota: ${noteRaw}` : undefined
              ])
            )
          )
        } else {
          events.push(
            withDetail(
              {
                ...baseEvent(
                  `item:event:${eventId}`,
                  'items',
                  'item_status',
                  timestampMs,
                  actorLabel,
                  ownerLabel,
                  `Item #${info.number}: ${statusLabel(fromRaw)} → ${statusLabel(toRaw)}${noteSummary ? ` · ${noteSummary}` : ''}`
                ),
                ...fields
              },
              feedDetailFromLines([
                titleLine,
                `Status: ${fromRaw ?? '—'} → ${toRaw ?? '—'}`,
                noteRaw ? `Nota: ${noteRaw}` : undefined
              ])
            )
          )
        }
      } else if (kind === 'closed') {
        const data = parseJsonRecord(eventRow.data)
        const noteRaw = typeof data?.note === 'string' ? data.note.trim() : ''
        const noteSummary = truncateFeedText(noteRaw, MAX_ACTIVITY_FEED_SUMMARY)
        events.push(
          withDetail(
            {
              ...baseEvent(
                `item:event:${eventId}`,
                'items',
                'item_closed',
                timestampMs,
                actorLabel,
                ownerLabel,
                `Item #${info.number} fechado${noteSummary ? ` · ${noteSummary}` : ''}`
              ),
              ...fields
            },
            feedDetailFromLines([
              titleLine,
              'Fechado',
              noteRaw ? `Nota: ${noteRaw}` : undefined
            ])
          )
        )
      }
    }

    if (!hasCloseEvent && info.closedAtMs !== undefined) {
      events.push(
        withDetail(
          {
            ...baseEvent(
              `item:closed:${uid}`,
              'items',
              'item_closed',
              info.closedAtMs,
              ownerLabel,
              ownerLabel,
              `Item #${info.number} fechado: ${info.title}`
            ),
            ...itemEventFields(link, owner, undefined)
          },
          titleLine
        )
      )
    }
  }
  return events
}

/** Projeta o feed puro a partir das linhas cruas; determinístico e limitado a 25 eventos. */
export function buildActivityFeed(data: ActivityFeedRawData): ActivityFeedEvent[] {
  const items = parseItemRows(data.items ?? [])
  const contexts = data.contexts ?? []
  const itemEvents = data.itemEvents ?? []
  const itemLinks = data.itemLinks ?? []
  const { dispatchToItem, messageToItem } = buildItemLinks(items, contexts, itemLinks, itemEvents)
  const resolver = buildHandleResolver(data, items, dispatchToItem)

  const drafts: FeedDraft[] = [
    ...eventsFromMessages(data.messages ?? [], items, resolver, messageToItem),
    ...eventsFromContexts(
      contexts,
      data.workerStates ?? [],
      data.tasks ?? [],
      items,
      resolver,
      dispatchToItem
    ),
    ...eventsFromItems(data.items ?? [], itemEvents, items, resolver)
  ].map((event) => ({ event }))

  const byId = new Map<string, ActivityFeedEvent>()
  for (const draft of drafts) {
    const event = draft.event
    if (!Number.isFinite(event.timestampMs) || event.timestampMs < MIN_VALID_TIMESTAMP_MS) continue
    if (!byId.has(event.id)) byId.set(event.id, event)
  }
  const sorted = [...byId.values()]
    .sort((a, b) => b.timestampMs - a.timestampMs || a.id.localeCompare(b.id))
    .slice(0, MAX_ACTIVITY_FEED_EVENTS)
  return applyActivityDetailBudget(sorted)
}

async function loadSqliteModule(): Promise<SqliteModule | null> {
  try {
    const specifier = ['node', 'sqlite'].join(':')
    const mod = (await import(specifier)) as Partial<SqliteModule> | null
    return mod && typeof mod.DatabaseSync === 'function' ? (mod as SqliteModule) : null
  } catch {
    return null
  }
}

function openReadOnly(sqlite: SqliteModule | null, file: string | undefined): SqliteDatabase | null {
  if (!sqlite || !file) return null
  try {
    if (!existsSync(file)) return null
    return new sqlite.DatabaseSync(file, { readOnly: true, timeout: 1000 })
  } catch {
    return null
  }
}

function closeQuietly(db: SqliteDatabase | null): void {
  if (!db) return
  try {
    db.close()
  } catch {
    // banco já fechado/indisponível
  }
}

function queryRows<T>(db: SqliteDatabase | null, sql: string): T[] {
  if (!db) return []
  try {
    return db.prepare(sql).all() as T[]
  } catch {
    return []
  }
}

function tableColumns(db: SqliteDatabase | null, table: string): Set<string> {
  const rows = queryRows<{ name?: unknown }>(db, `PRAGMA table_info(${table})`)
  const columns = new Set<string>()
  for (const row of rows) {
    const name = nonEmptyString(row.name)
    if (name) columns.add(name.toLowerCase())
  }
  return columns
}

function selectRows<T>(
  db: SqliteDatabase | null,
  table: string,
  columns: readonly string[],
  options: { orderBy?: string; limit?: number } = {}
): T[] {
  const available = tableColumns(db, table)
  if (available.size === 0) return []
  const selected = columns
    .map((column) => (available.has(column.toLowerCase()) ? column : `NULL AS ${column}`))
    .join(', ')
  let sql = `SELECT ${selected} FROM ${table}`
  const orderColumn = options.orderBy?.toLowerCase()
  if (orderColumn && available.has(orderColumn)) sql += ` ORDER BY ${options.orderBy} DESC`
  if (options.limit && Number.isFinite(options.limit) && options.limit > 0) {
    sql += ` LIMIT ${Math.round(options.limit)}`
  }
  return queryRows<T>(db, sql)
}

async function readRawDataFromDatabases(
  options: ActivityFeedReadOptions
): Promise<ActivityFeedRawData> {
  const sqlite = await loadSqliteModule()
  if (!sqlite) return {}
  const paths = resolveLocalUsagePaths(options)
  const orchestrationDb = openReadOnly(sqlite, paths.orchestrationDb)
  const botItemsDb = openReadOnly(sqlite, paths.botItemsDb)
  const domainDb = openReadOnly(sqlite, paths.agentSessionDomainDb)
  try {
    return {
      messages: selectRows<ActivityFeedMessageRow>(
        orchestrationDb,
        'messages',
        ['id', 'from_handle', 'to_handle', 'type', 'subject', 'body', 'run_id', 'created_at', 'payload'],
        { orderBy: 'created_at', limit: 600 }
      ),
      contexts: selectRows<ActivityFeedContextRow>(
        orchestrationDb,
        'dispatch_contexts',
        [
          'id',
          'task_id',
          'assignee_handle',
          'assignee_orca_session_id',
          'creator_orca_session_id',
          'creator_handle',
          'dispatched_at',
          'completed_at',
          'status',
          'origin_ref',
          'for_message_id',
          'progress_note',
          'brief_context',
          'last_failure',
          'termination_reason'
        ],
        { limit: 1_500 }
      ),
      workerStates: selectRows<ActivityFeedWorkerStateRow>(
        orchestrationDb,
        'worker_dispatches',
        ['dispatch_id', 'state', 'status', 'agent_terminal_handle', 'worktree_id', 'stage', 'last_error'],
        { limit: 1_500 }
      ),
      tasks: selectRows<ActivityFeedTaskRow>(
        orchestrationDb,
        'tasks',
        ['id', 'task_title', 'display_name', 'spec', 'status'],
        { limit: 1_500 }
      ),
      items: selectRows<ActivityFeedItemRow>(
        botItemsDb,
        'items',
        ['uid', 'number', 'owner_bot_id', 'chat_id', 'title', 'status', 'created_at', 'closed_at', 'updated_at'],
        { orderBy: 'updated_at', limit: 2_000 }
      ),
      itemEvents: selectRows<ActivityFeedItemEventRow>(
        botItemsDb,
        'item_events',
        ['id', 'item_uid', 'kind', 'actor', 'data', 'created_at'],
        { orderBy: 'id', limit: 5_000 }
      ),
      itemLinks: selectRows<ActivityFeedItemLinkRow>(
        botItemsDb,
        'item_links',
        ['item_uid', 'kind', 'ref'],
        { limit: 5_000 }
      ),
      domainRecords: selectRows<ActivityFeedDomainRecordRow>(
        domainDb,
        'agent_session_records',
        ['session_id', 'record_json'],
        { limit: 5_000 }
      ),
      knownBots: options.knownBots,
      sessionBots: options.sessionBots,
      workerMeta: options.workerMeta,
      workerOrdinals: options.workerOrdinals,
      resolveHandle: options.resolveHandle
    }
  } finally {
    closeQuietly(orchestrationDb)
    closeQuietly(botItemsDb)
    closeQuietly(domainDb)
  }
}

/** Lê os bancos locais em modo estritamente read-only; qualquer falha degrada para `[]`. */
export async function readActivityFeed(
  options: ActivityFeedReadOptions = {}
): Promise<ActivityFeedEvent[]> {
  try {
    const raw = await readRawDataFromDatabases(options)
    return buildActivityFeed(raw)
  } catch {
    return []
  }
}
