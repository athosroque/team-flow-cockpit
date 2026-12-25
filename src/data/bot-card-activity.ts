// Modelo puro (browser-safe) de atividade por canal do card de bot:
// Worker (âmbar) > Novo chat (azul) > Home (verde) > Ocioso (neutro).
import type {
  BotNode,
  RecentNonHomeChat,
  TokenRoundSeries,
  WorkerExecution
} from '../types'
import { getPanelStrings, type PanelLocale } from './i18n'

export type BotCardLocale = PanelLocale
export type BotCardPriorityTone = 'worker' | 'chat' | 'home' | 'idle'

export interface BotCardHeaderPill {
  tone: Exclude<BotCardPriorityTone, 'idle'>
  kind: Exclude<BotCardPriorityTone, 'idle'>
  count?: number
  text: string
}

export interface BotCardActiveWorkerSummary {
  id: string
  dispatchId: string
  workspaceId: string | null
  description: string
  contextPct: number | null
  elapsedLabel: string
  statusLabel: string
  linkedToDisplayedChat: boolean
}

export interface BotCardActiveChatSummary {
  chatId: string | null
  sessionId: string | null
  title: string | null
  startedAtMs: number | null
  activityAtMs: number | null
  elapsedLabel: string
  statusLabel: string
}

export interface BotCardActivityInput {
  bot: BotNode
  /** Execuções adicionais/alternativas do bot (ex.: `snapshot.workers`); união deduplicada com `bot.activeWorkers`. */
  workers?: readonly WorkerExecution[]
  /** Relógio em ms UTC para durações/idades. */
  nowMs: number
  locale?: BotCardLocale
}

export interface BotCardActivity {
  priorityTone: BotCardPriorityTone
  homeActive: boolean
  homeLastActivityAtMs: number | null
  nonHomeChatActive: boolean
  activeChat: BotCardActiveChatSummary | null
  activeChatStatusLabel: string | null
  activeWorkers: BotCardActiveWorkerSummary[]
  headerPills: BotCardHeaderPill[]
  idleHeaderText: string | null
}

const MAX_WORKER_DESCRIPTION_CHARS = 100
const HOME_PREFIX_RE = /^Home\s*·\s*/i
const RUNNING_STATES = new Set([
  'working',
  'running',
  'active',
  'in_progress',
  'in-progress',
  'busy',
  'ready'
])
const NON_RUNNING_STATES = new Set([
  'succeeded',
  'completed',
  'done',
  'failed',
  'failure',
  'cancelled',
  'canceled',
  'cancel',
  'idle',
  'stopped',
  'stop_unknown',
  'stop-unknown',
  'aborted',
  'error',
  'errored',
  'waiting',
  'permission',
  'interrupted',
  'skipped',
  'paused'
])

function normalizeLocale(locale: BotCardLocale | undefined): BotCardLocale {
  return typeof locale === 'string' && locale.trim().toLowerCase().startsWith('en')
    ? 'en'
    : 'pt-BR'
}

function isValidTimestampMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function firstValidTimestamp(...values: unknown[]): number | null {
  for (const value of values) {
    if (isValidTimestampMs(value)) return value
  }
  return null
}

function latestValidTimestamp(values: unknown[]): number | null {
  let latest: number | null = null
  for (const value of values) {
    if (!isValidTimestampMs(value)) continue
    if (latest === null || value > latest) latest = value
  }
  return latest
}

function normalizeIdKey(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
    .trim()
    .replace(/^(?:orca_session_id:)+/i, '')
    .trim()
    .toLowerCase()
}

function sanitizeInlineText(value: unknown, maxChars: number): string {
  if (typeof value !== 'string') return ''
  let cleaned = value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const decorativePrefix = /^(?:💬|⚡|●|○|•|·)\s*/u
  while (decorativePrefix.test(cleaned)) {
    cleaned = cleaned.replace(decorativePrefix, '').trim()
  }
  if (!cleaned) return ''
  return cleaned.length > maxChars ? `${cleaned.slice(0, maxChars - 1)}…` : cleaned
}

function parseBrtDateTimeMs(value: string | undefined): number | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})(?: BRT)?$/.exec((value ?? '').trim())
  if (!match) return null
  const stamp = Date.UTC(
    Number(match[3]),
    Number(match[2]) - 1,
    Number(match[1]),
    Number(match[4]) + 3,
    Number(match[5])
  )
  return Number.isFinite(stamp) ? stamp : null
}

function roundSeriesLastAtMs(series: TokenRoundSeries | undefined): number | null {
  if (!series || series.clean === true || !Array.isArray(series.rounds)) return null
  return latestValidTimestamp(series.rounds.map((round) => round?.atMs))
}

function isRunningExecution(worker: WorkerExecution): boolean {
  if (!worker || typeof worker !== 'object') return false
  if (worker.permissionBlocked === true || worker.interrupted === true) return false
  const state = typeof worker.state === 'string' ? worker.state.trim().toLowerCase() : ''
  const rawState = typeof worker.rawState === 'string' ? worker.rawState.trim().toLowerCase() : ''
  if (rawState && NON_RUNNING_STATES.has(rawState)) return false
  if (state) return RUNNING_STATES.has(state)
  return RUNNING_STATES.has(rawState)
}

function isSessionExecution(worker: WorkerExecution): boolean {
  const dispatchId = typeof worker.dispatchId === 'string' ? worker.dispatchId.trim().toLowerCase() : ''
  return worker.kind === 'session' || dispatchId.startsWith('session:')
}

function isOwnHomeSession(bot: BotNode, worker: WorkerExecution): boolean {
  if (!isSessionExecution(worker)) return false
  if (worker.homeChat === true) return true
  if ((worker as { homeChat?: unknown }).homeChat === false) return false
  const telemetryChat = bot.telemetryChat
  if (telemetryChat?.isHome === false) return false
  const chatId = normalizeIdKey(worker.chatId)
  const homeId = telemetryChat?.isHome === true ? normalizeIdKey(telemetryChat.sessionId) : ''
  if (chatId && homeId) return chatId === homeId
  const usageId = normalizeIdKey(bot.chatUsageId)
  if (chatId && telemetryChat === undefined && usageId && chatId === usageId) return true
  const recent = bot.recentNonHomeChat
  const childIds = new Set(
    [normalizeIdKey(recent?.chatId), normalizeIdKey(recent?.sessionId)].filter(Boolean)
  )
  if (chatId && childIds.has(chatId)) return false
  const dispatchId = worker.dispatchId.trim().toLowerCase()
  if (dispatchId === `session:${bot.id.trim().toLowerCase()}:home`) return true
  const title = sanitizeInlineText(worker.title, 200).toLowerCase()
  return title === 'home' || title === sanitizeInlineText(`${bot.name} · Home`, 200).toLowerCase()
}

function homeLastActivityAtMsOf(bot: BotNode): number | null {
  const telemetryChat = bot.telemetryChat
  const scopeLabel = (bot.chatScopeLabel ?? '').trim().toLowerCase()
  const homeConfirmed =
    telemetryChat?.isHome === true ||
    (telemetryChat === undefined && (scopeLabel === '' || scopeLabel === 'home'))
  if (!homeConfirmed) return null
  const homeLatest = bot.latestChat?.isHome === true ? bot.latestChat : undefined
  return latestValidTimestamp([
    bot.chatLastActivityAtMs,
    telemetryChat?.lastActivityAtMs,
    parseBrtDateTimeMs(telemetryChat?.lastActivityAt),
    homeLatest?.lastActivityAtMs,
    parseBrtDateTimeMs(homeLatest?.lastActivityAt)
  ])
}

function collectBotExecutions(
  bot: BotNode,
  extra: readonly WorkerExecution[] | undefined
): WorkerExecution[] {
  const merged: WorkerExecution[] = []
  const seen = new Set<string>()
  const botKey = normalizeIdKey(bot.id)
  const add = (worker: WorkerExecution | undefined | null): void => {
    if (!worker || typeof worker !== 'object') return
    const parentKey = normalizeIdKey(worker.parentBotId)
    if (parentKey && botKey && parentKey !== botKey) return
    const dispatchKey = normalizeIdKey(worker.dispatchId)
    if (dispatchKey && seen.has(dispatchKey)) return
    if (dispatchKey) seen.add(dispatchKey)
    merged.push(worker)
  }
  for (const worker of bot.activeWorkers ?? []) add(worker)
  for (const worker of extra ?? []) add(worker)
  return merged
}

function formatAgeShort(diffMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(diffMs / 1000))
  if (totalSeconds < 60) return '< 1m'
  const totalMinutes = Math.floor(totalSeconds / 60)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
}

function formatIdleAge(diffMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(diffMs / 1000))
  if (totalSeconds < 60) return '<1m'
  const totalMinutes = Math.floor(totalSeconds / 60)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const totalHours = Math.floor(totalMinutes / 60)
  if (totalHours < 72) return `${totalHours}h`
  return `${Math.floor(totalHours / 24)}d`
}

function formatWorkerElapsed(diffMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(diffMs / 1000))
  const seconds = totalSeconds % 60
  const totalMinutes = Math.floor(totalSeconds / 60)
  const minutes = totalMinutes % 60
  const hours = Math.floor(totalMinutes / 60)
  if (hours > 0) {
    return `${hours}h${String(minutes).padStart(2, '0')}m${String(seconds).padStart(2, '0')}s`
  }
  if (totalMinutes > 0) return `${totalMinutes}m${String(seconds).padStart(2, '0')}s`
  return `${seconds}s`
}

function buildActiveChat(
  recent: RecentNonHomeChat | undefined,
  runningSessions: readonly WorkerExecution[],
  nowMs: number,
  nowValid: boolean,
  strings: ReturnType<typeof getPanelStrings>
): BotCardActiveChatSummary {
  const runningRecent = recent?.isRunning === true ? recent : undefined
  const session = runningSessions[0]
  const chatId =
    sanitizeInlineText(runningRecent?.chatId, 200) ||
    sanitizeInlineText(runningRecent?.sessionId, 200) ||
    sanitizeInlineText(session?.chatId, 200) ||
    null
  const sessionId =
    sanitizeInlineText(runningRecent?.sessionId, 200) ||
    sanitizeInlineText(session?.chatId, 200) ||
    chatId
  const title =
    sanitizeInlineText(runningRecent?.title, 200) ||
    sanitizeInlineText(session?.title, 200) ||
    sanitizeInlineText(session?.fullTitle, 200) ||
    null
  const startedAtMs = firstValidTimestamp(session?.stateStartedAtMs, session?.startedAtMs)
  const activityAtMs = latestValidTimestamp([
    runningRecent?.lastActivityAtMs,
    runningRecent?.activityAtMs,
    session?.lastOutputAtMs,
    roundSeriesLastAtMs(session?.rounds),
    startedAtMs
  ])
  const elapsedLabel =
    activityAtMs !== null && nowValid
      ? formatAgeShort(Math.max(0, nowMs - activityAtMs))
      : ''
  return {
    chatId,
    sessionId: sessionId || null,
    title,
    startedAtMs,
    activityAtMs,
    elapsedLabel,
    statusLabel: strings.botCardChatStatus(elapsedLabel)
  }
}

function describeWorker(worker: WorkerExecution): string {
  const candidates = [
    worker.title,
    worker.fullTitle,
    worker.usage?.taskTitle,
    worker.modelLabel,
    worker.agent
  ]
  for (const candidate of candidates) {
    const text = sanitizeInlineText(candidate, MAX_WORKER_DESCRIPTION_CHARS)
    if (text) return text
  }
  return ''
}

function contextPctForWorker(worker: WorkerExecution): number | null {
  const series = worker.rounds ?? worker.usage?.rounds
  if (!series || series.clean === true) return null
  const total = typeof series.total === 'number' && Number.isFinite(series.total) ? series.total : 0
  const rounds = Array.isArray(series.rounds) ? series.rounds : []
  let contextTokens: number | null = null
  if (
    total > 0 &&
    typeof series.lastContext === 'number' &&
    Number.isFinite(series.lastContext) &&
    series.lastContext >= 0
  ) {
    contextTokens = series.lastContext
  } else if (rounds.length > 0) {
    const last = rounds[rounds.length - 1]
    if (last && typeof last.context === 'number' && Number.isFinite(last.context) && last.context >= 0) {
      contextTokens = last.context
    }
  }
  if (contextTokens === null) return null
  let limit: number | null = null
  for (const candidate of [worker.modelContextLimit, worker.usage?.modelContextLimit]) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
      limit = candidate
      break
    }
  }
  if (limit === null) return null
  return Math.round((contextTokens / limit) * 100)
}

function linksToDisplayedChat(
  worker: WorkerExecution,
  displayedChatIds: ReadonlySet<string>
): boolean {
  if (displayedChatIds.size === 0) return false
  for (const raw of [worker.creatorSessionId, worker.chatId]) {
    const key = normalizeIdKey(raw)
    if (key && displayedChatIds.has(key)) return true
  }
  return false
}

function summarizeWorker(
  worker: WorkerExecution,
  nowMs: number,
  nowValid: boolean,
  strings: ReturnType<typeof getPanelStrings>,
  displayedChatIds: ReadonlySet<string>
): BotCardActiveWorkerSummary {
  const dispatchId = typeof worker.dispatchId === 'string' ? worker.dispatchId.trim() : ''
  const startedAtMs = firstValidTimestamp(
    worker.startedAtMs,
    worker.stateStartedAtMs,
    worker.usage?.dispatchedAtMs
  )
  const elapsedLabel =
    startedAtMs !== null && nowValid ? formatWorkerElapsed(Math.max(0, nowMs - startedAtMs)) : ''
  return {
    id: dispatchId,
    dispatchId,
    workspaceId:
      typeof worker.workspaceId === 'string' && worker.workspaceId.trim()
        ? worker.workspaceId.trim()
        : null,
    description: describeWorker(worker),
    contextPct: contextPctForWorker(worker),
    elapsedLabel,
    statusLabel: strings.botCardWorkerStatus(elapsedLabel),
    linkedToDisplayedChat: linksToDisplayedChat(worker, displayedChatIds)
  }
}

function addIdKey(target: Set<string>, value: unknown): void {
  const key = normalizeIdKey(value)
  if (key) target.add(key)
}

export function deriveBotCardActivity(input: BotCardActivityInput): BotCardActivity {
  const bot = input.bot
  const strings = getPanelStrings(normalizeLocale(input.locale))
  const nowMs = input.nowMs
  const nowValid = typeof nowMs === 'number' && Number.isFinite(nowMs)
  const executions = collectBotExecutions(bot, input.workers)
  const sessions = executions.filter(isSessionExecution)
  const homeSessions = sessions.filter((worker) => isOwnHomeSession(bot, worker))
  const childSessions = sessions.filter((worker) => !isOwnHomeSession(bot, worker))
  const homeActive = homeSessions.some(isRunningExecution)
  const runningChildSessions = childSessions.filter(isRunningExecution)
  const recent = bot.recentNonHomeChat
  const nonHomeChatActive = recent?.isRunning === true || runningChildSessions.length > 0
  const activeChat = nonHomeChatActive
    ? buildActiveChat(recent, runningChildSessions, nowMs, nowValid, strings)
    : null

  const displayedChatIds = new Set<string>()
  if (recent) {
    addIdKey(displayedChatIds, recent.chatId)
    addIdKey(displayedChatIds, recent.sessionId)
  }
  for (const session of childSessions) addIdKey(displayedChatIds, session.chatId)

  const activeWorkers = executions
    .filter((worker) => !isSessionExecution(worker))
    .filter(isRunningExecution)
    .map((worker) => summarizeWorker(worker, nowMs, nowValid, strings, displayedChatIds))

  const priorityTone: BotCardPriorityTone =
    activeWorkers.length > 0
      ? 'worker'
      : nonHomeChatActive
        ? 'chat'
        : homeActive
          ? 'home'
          : 'idle'

  const headerPills: BotCardHeaderPill[] = []
  if (homeActive) {
    headerPills.push({ tone: 'home', kind: 'home', text: strings.botCardHomeActive })
  }
  if (nonHomeChatActive && activeWorkers.length === 0) {
    headerPills.push({ tone: 'chat', kind: 'chat', text: strings.botCardChatActive })
  }
  if (activeWorkers.length > 0) {
    headerPills.push({
      tone: 'worker',
      kind: 'worker',
      count: activeWorkers.length,
      text: strings.botCardWorkerActive(activeWorkers.length)
    })
  }

  const homeLastActivityAtMs = homeLastActivityAtMsOf(bot)
  const idleHeaderText =
    priorityTone === 'idle'
      ? homeLastActivityAtMs !== null && nowValid
        ? strings.botCardHomeIdleWithAge(formatIdleAge(Math.max(0, nowMs - homeLastActivityAtMs)))
        : strings.botCardHomeIdleFallback
      : null

  return {
    priorityTone,
    homeActive,
    homeLastActivityAtMs,
    nonHomeChatActive,
    activeChat,
    activeChatStatusLabel: activeChat?.statusLabel ?? null,
    activeWorkers,
    headerPills,
    idleHeaderText
  }
}

export function formatHomeDonutScopeText(
  readoutText: string | null | undefined,
  locale?: BotCardLocale
): string {
  const strings = getPanelStrings(normalizeLocale(locale))
  const prefix = strings.botCardHomeScopePrefix
  let text = typeof readoutText === 'string' ? readoutText.replace(/\s+/g, ' ').trim() : ''
  while (HOME_PREFIX_RE.test(text)) {
    text = text.replace(HOME_PREFIX_RE, '').trim()
  }
  text = text.replace(/^·\s*|\s*·$/g, '').trim()
  if (!text || text.toLowerCase() === prefix.toLowerCase()) return prefix
  return `${prefix} · ${text}`
}
