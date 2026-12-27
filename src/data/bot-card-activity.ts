// Modelo puro (browser-safe) de atividade por canal do card de bot:
// Worker (verde) > Novo chat (azul) > Home (verde) > Ocioso (neutro).
import type {
  BotNode,
  RecentNonHomeChat,
  SessionTaskChecklist,
  TokenRoundSeries,
  WorkerExecution
} from '../types'
import { CHAT_ORIGIN_FALLBACK_SUBJECT, resolveChatOrigin, type ChatOriginSource } from './chat-origin'
import { chatParentKindFor } from './chat-parent'
import { getPanelStrings, type PanelLocale } from './i18n'
import { buildContextRingModel, effectiveContextCap } from './usage-rounds'
import { isWorkerFinishedByReturn, workerDoneReturnDispatchIds, workerTerminalOutcome } from './view-helpers'

export type BotCardLocale = PanelLocale
export type BotCardPriorityTone = 'worker' | 'chat' | 'handoff' | 'home' | 'idle'
export type BotCardActiveChatKind = 'handoff' | 'chat'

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
  /** Bots reais do snapshot para resolver remetente de handoff pelo título do chat ativo. */
  bots?: readonly BotNode[]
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
  activeChatKind: BotCardActiveChatKind | null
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

export function normalizeBotCardLocale(locale: BotCardLocale | undefined): BotCardLocale {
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

export function sanitizeBotCardInlineText(value: unknown, maxChars: number): string {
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

/** `true` quando existe atividade local (Home ativa, chat paralelo ou worker rodando). */
export function hasLocalBotCardActivity(
  activity: Pick<BotCardActivity, 'priorityTone'>
): boolean {
  return activity.priorityTone !== 'idle'
}

export function isRunningExecution(
  worker: WorkerExecution,
  relatedWorkers?: readonly WorkerExecution[]
): boolean {
  if (!worker || typeof worker !== 'object') return false
  if (worker.permissionBlocked === true || worker.interrupted === true) return false
  if (workerTerminalOutcome(worker)) return false
  if (isWorkerFinishedByReturn(worker, relatedWorkers)) return false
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
  const childIds = new Set<string>()
  for (const chat of collectNonHomeChats(bot)) {
    addIdKey(childIds, chat.chatId)
    addIdKey(childIds, chat.sessionId)
  }
  if (chatId && childIds.has(chatId)) return false
  const dispatchId = worker.dispatchId.trim().toLowerCase()
  if (dispatchId === `session:${bot.id.trim().toLowerCase()}:home`) return true
  const title = sanitizeBotCardInlineText(worker.title, 200).toLowerCase()
  return title === 'home' || title === sanitizeBotCardInlineText(`${bot.name} · Home`, 200).toLowerCase()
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

function collectNonHomeChats(bot: BotNode): RecentNonHomeChat[] {
  const chats: RecentNonHomeChat[] = []
  const seenObjects = new Set<RecentNonHomeChat>()
  const seenIds = new Set<string>()
  const push = (chat: RecentNonHomeChat | undefined): void => {
    if (!chat || typeof chat !== 'object' || seenObjects.has(chat)) return
    seenObjects.add(chat)
    const ids = [normalizeIdKey(chat.chatId), normalizeIdKey(chat.sessionId)].filter(Boolean)
    if (ids.length > 0 && ids.some((id) => seenIds.has(id))) return
    ids.forEach((id) => seenIds.add(id))
    chats.push(chat)
  }
  push(bot.recentNonHomeChat)
  for (const chat of bot.activeNonHomeChats ?? []) push(chat)
  return chats
}

function activeChatKindOf(
  bot: BotNode,
  runningRecents: readonly RecentNonHomeChat[],
  runningSessions: readonly WorkerExecution[],
  bots: readonly BotNode[] | undefined,
  locale: BotCardLocale
): BotCardActiveChatKind | null {
  if (runningRecents.length === 0 && runningSessions.length === 0) return null
  const botIdKey = normalizeIdKey(bot.id)
  const list = (bots ?? []).filter((candidate) => normalizeIdKey(candidate.id) !== botIdKey)
  const candidates: ChatOriginSource[] = []
  for (const recent of runningRecents) {
    candidates.push({ ...(recent as unknown as ChatOriginSource), title: recent.title ?? '' })
  }
  for (const session of runningSessions) {
    const title = session.title ?? session.fullTitle ?? ''
    candidates.push({ ...(session as unknown as ChatOriginSource), title })
  }
  for (const candidate of candidates) {
    const origin = resolveChatOrigin(candidate, list, locale)
    if (chatParentKindFor(origin, candidate.title) === 'handoff') return 'handoff'
  }
  return 'chat'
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
    sanitizeBotCardInlineText(runningRecent?.chatId, 200) ||
    sanitizeBotCardInlineText(runningRecent?.sessionId, 200) ||
    sanitizeBotCardInlineText(session?.chatId, 200) ||
    null
  const sessionId =
    sanitizeBotCardInlineText(runningRecent?.sessionId, 200) ||
    sanitizeBotCardInlineText(session?.chatId, 200) ||
    chatId
  const title =
    sanitizeBotCardInlineText(runningRecent?.title, 200) ||
    sanitizeBotCardInlineText(session?.title, 200) ||
    sanitizeBotCardInlineText(session?.fullTitle, 200) ||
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
    const text = sanitizeBotCardInlineText(candidate, MAX_WORKER_DESCRIPTION_CHARS)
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
  const locale = normalizeBotCardLocale(input.locale)
  const strings = getPanelStrings(locale)
  const nowMs = input.nowMs
  const nowValid = typeof nowMs === 'number' && Number.isFinite(nowMs)
  const executions = collectBotExecutions(bot, input.workers)
  const sessions = executions.filter(isSessionExecution)
  const homeSessions = sessions.filter((worker) => isOwnHomeSession(bot, worker))
  const childSessions = sessions.filter((worker) => !isOwnHomeSession(bot, worker))
  // Home ativa exige sessão Home real (homeChat/ids) em execução. Em snapshots do
  // graph-builder, `bot.liveState === 'working'` só existe com worker/sessão viva em
  // `activeWorkers`; `liveState` sozinho nunca ativa a Home (evita falso positivo com
  // worker ou `--chat new` rodando e fixtures legadas sem sessão).
  const homeActive = homeSessions.some((worker) => isRunningExecution(worker))
  const runningChildSessions = childSessions.filter((worker) => isRunningExecution(worker))
  const nonHomeChats = collectNonHomeChats(bot)
  const runningRecents = nonHomeChats.filter((chat) => chat.isRunning === true)
  const recent = bot.recentNonHomeChat
  const nonHomeChatActive = runningRecents.length > 0 || runningChildSessions.length > 0
  const activeChat = nonHomeChatActive
    ? buildActiveChat(runningRecents[0] ?? recent, runningChildSessions, nowMs, nowValid, strings)
    : null
  const activeChatKind = nonHomeChatActive
    ? activeChatKindOf(bot, runningRecents, runningChildSessions, input.bots, locale)
    : null

  const displayedChatIds = new Set<string>()
  for (const chat of nonHomeChats) {
    addIdKey(displayedChatIds, chat.chatId)
    addIdKey(displayedChatIds, chat.sessionId)
  }
  for (const session of childSessions) addIdKey(displayedChatIds, session.chatId)

  const returnDoneIds = workerDoneReturnDispatchIds(executions)
  const activeWorkers = executions
    .filter((worker) => !isSessionExecution(worker))
    .filter((worker) => !returnDoneIds.has(worker.dispatchId.trim().toLowerCase()))
    .filter((worker) => isRunningExecution(worker))
    .map((worker) => summarizeWorker(worker, nowMs, nowValid, strings, displayedChatIds))

  const priorityTone: BotCardPriorityTone =
    activeWorkers.length > 0
      ? 'worker'
      : nonHomeChatActive
        ? (activeChatKind ?? 'chat')
        : homeActive
          ? 'home'
          : 'idle'

  const headerPills: BotCardHeaderPill[] = []
  if (homeActive) {
    headerPills.push({ tone: 'home', kind: 'home', text: strings.botCardHomeActive })
  }
  if (nonHomeChatActive && activeWorkers.length === 0) {
    const chatKind = activeChatKind ?? 'chat'
    headerPills.push({
      tone: chatKind,
      kind: chatKind,
      text: chatKind === 'handoff' ? strings.botCardHandoffActive : strings.botCardChatActive
    })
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
    activeChatKind,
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
  const strings = getPanelStrings(normalizeBotCardLocale(locale))
  const prefix = strings.botCardHomeScopePrefix
  let text = typeof readoutText === 'string' ? readoutText.replace(/\s+/g, ' ').trim() : ''
  while (HOME_PREFIX_RE.test(text)) {
    text = text.replace(HOME_PREFIX_RE, '').trim()
  }
  text = text.replace(/^·\s*|\s*·$/g, '').trim()
  if (!text || text.toLowerCase() === prefix.toLowerCase()) return prefix
  return `${prefix} · ${text}`
}

const MAX_RECENT_CHAT_TITLE_CHARS = 48

export interface BotCardRecentCollapseInput {
  bot: BotNode
  activity: BotCardActivity
  /** Checklist de Tarefas exibido no card (Home/chat). Ausente → `bot.recentNonHomeChat?.tasks ?? bot.homeTasks`. */
  taskChecklist?: SessionTaskChecklist | null
  /** Bots do snapshot para limpar prefixo `<Bot>:` via `resolveChatOrigin`; default `[bot]`. */
  bots?: readonly BotNode[]
  nowMs: number
  locale?: BotCardLocale
}

export interface BotCardRecentCollapse {
  hasCollapsedRecent: boolean
  collapseInactiveChat: boolean
  collapseCompletedTasks: boolean
  completedTasksCountText: string | null
  chatAgeText: string | null
  chatTitle: string | null
  summaryText: string | null
}

function normalizeChecklistProgress(
  checklist: SessionTaskChecklist | null | undefined
): { done: number; total: number } | null {
  if (!checklist || typeof checklist !== 'object') return null
  const total =
    typeof checklist.total === 'number' && Number.isFinite(checklist.total) && checklist.total > 0
      ? Math.round(checklist.total)
      : 0
  if (total <= 0) return null
  const done =
    typeof checklist.done === 'number' && Number.isFinite(checklist.done) ? Math.round(checklist.done) : 0
  return { done: Math.max(0, Math.min(total, done)), total }
}

function formatRecentAgeLabel(diffMs: number, strings: ReturnType<typeof getPanelStrings>): string {
  const totalMinutes = Math.floor(Math.max(0, diffMs) / 60_000)
  if (totalMinutes < 1) return strings.botCardAgeNow
  if (totalMinutes < 60) return strings.botCardAgeAgo(`${totalMinutes}m`)
  const totalHours = Math.floor(totalMinutes / 60)
  if (totalHours < 24) return strings.botCardAgeAgo(`${totalHours}h`)
  return strings.botCardAgeAgo(`${Math.floor(totalHours / 24)}d`)
}

function resolveRecentChatTitle(
  recent: RecentNonHomeChat,
  bots: readonly BotNode[] | undefined,
  bot: BotNode,
  strings: ReturnType<typeof getPanelStrings>,
  locale: BotCardLocale
): string {
  const list = bots && bots.length > 0 ? bots : [bot]
  const origin = resolveChatOrigin({ title: recent.title ?? '' }, list, locale)
  const subject =
    origin.subject === CHAT_ORIGIN_FALLBACK_SUBJECT ? strings.botCardRecentUntitledChat : origin.subject
  return (
    sanitizeBotCardInlineText(subject, MAX_RECENT_CHAT_TITLE_CHARS) ||
    strings.botCardRecentUntitledChat
  )
}

/** Melhoria 1: recolhe chat encerrado (sem worker vinculado) e Tarefas 100% concluídas em 1 linha. */
export function deriveBotCardRecentCollapse(
  input: BotCardRecentCollapseInput
): BotCardRecentCollapse {
  const bot = input.bot
  const activity = input.activity
  const locale = normalizeBotCardLocale(input.locale)
  const strings = getPanelStrings(locale)
  const recentChat = bot.recentNonHomeChat
  const hasRecentChat = Boolean(recentChat && typeof recentChat === 'object')
  const hasLinkedWorker = activity.activeWorkers.some((worker) => worker.linkedToDisplayedChat)
  const collapseInactiveChat = hasRecentChat && !activity.nonHomeChatActive && !hasLinkedWorker

  let chatTitle: string | null = null
  let chatAgeText: string | null = null
  if (recentChat) {
    chatTitle = resolveRecentChatTitle(recentChat, input.bots, bot, strings, locale)
    const atMs = latestValidTimestamp([
      recentChat.lastActivityAtMs,
      recentChat.activityAtMs,
      parseBrtDateTimeMs(recentChat.activityAt)
    ])
    const nowValid = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs)
    if (atMs !== null && nowValid) {
      chatAgeText = formatRecentAgeLabel(Math.max(0, input.nowMs - atMs), strings)
    }
  }

  const checklist =
    input.taskChecklist !== undefined
      ? input.taskChecklist
      : (recentChat?.tasks ?? bot.homeTasks ?? null)
  const progress = normalizeChecklistProgress(checklist)
  const collapseCompletedTasks = Boolean(progress && progress.done >= progress.total)
  const completedTasksCountText =
    collapseCompletedTasks && progress ? `${progress.done}/${progress.total}` : null

  const parts: string[] = []
  if (collapseInactiveChat) {
    if (chatTitle) parts.push(chatTitle)
    if (chatAgeText) parts.push(chatAgeText)
  }
  if (collapseCompletedTasks && completedTasksCountText) {
    if (collapseInactiveChat) parts.push(completedTasksCountText)
    else parts.push(strings.botCardTasksCount(completedTasksCountText))
  }
  const hasCollapsedRecent = collapseInactiveChat || collapseCompletedTasks
  const summaryText =
    hasCollapsedRecent && parts.length > 0
      ? `${strings.botCardRecentPrefix} ${parts.join(' · ')}`
      : null

  return {
    hasCollapsedRecent,
    collapseInactiveChat,
    collapseCompletedTasks,
    completedTasksCountText,
    chatAgeText,
    chatTitle,
    summaryText
  }
}

export interface BotCardHomeCollapseRing {
  percentText: string
  summaryText: string
  clean?: boolean
  hasData?: boolean
  isEmpty?: boolean
}

export interface BotCardHomeCollapseInput {
  bot: BotNode
  activity: BotCardActivity
  /** Anel/leitura de contexto da Home (`buildContextRingModel`); ausente → derivado de `bot.chatRounds`. */
  contextRing?: BotCardHomeCollapseRing | null
  locale?: BotCardLocale
}

export interface BotCardHomeCollapse {
  shouldCollapseHome: boolean
  suppressHeaderCacheMiss: boolean
  collapsedSummaryText: string | null
}

function localizeDecimalComma(text: string, locale: BotCardLocale): string {
  return locale === 'en' ? text.replace(/,/g, '.') : text
}

function homeRingPercentText(
  ring: BotCardHomeCollapseRing | null | undefined,
  locale: BotCardLocale
): string | null {
  const raw = typeof ring?.percentText === 'string' ? ring.percentText.trim() : ''
  if (!raw || raw === '—' || !raw.includes('%')) return null
  return localizeDecimalComma(raw, locale)
}

function homeRingTokensText(
  ring: BotCardHomeCollapseRing | null | undefined,
  locale: BotCardLocale
): string | null {
  const raw = typeof ring?.summaryText === 'string' ? ring.summaryText.trim() : ''
  if (!raw || raw === '—') return null
  return localizeDecimalComma(raw, locale)
}

/** Melhoria 3 / Item 187: recolhe a Home ociosa em 1 linha em todos os bots inativos; expansão sob demanda. */
export function deriveBotCardHomeCollapse(
  input: BotCardHomeCollapseInput
): BotCardHomeCollapse {
  const bot = input.bot
  const activity = input.activity
  const shouldCollapseHome = !activity.homeActive
  if (!shouldCollapseHome) {
    return { shouldCollapseHome: false, suppressHeaderCacheMiss: false, collapsedSummaryText: null }
  }
  const locale = normalizeBotCardLocale(input.locale)
  const strings = getPanelStrings(locale)
  const ring =
    input.contextRing ??
    buildContextRingModel(bot.chatRounds, effectiveContextCap(bot.modelContextLimit))
  const parts: string[] = [strings.botCardHomeIdleCollapsed]
  const percent = homeRingPercentText(ring, locale)
  if (percent) parts.push(percent)
  const tokens = homeRingTokensText(ring, locale)
  if (tokens) parts.push(tokens)
  const roundsTotal =
    bot.chatRounds &&
    typeof bot.chatRounds.total === 'number' &&
    Number.isFinite(bot.chatRounds.total) &&
    bot.chatRounds.total > 0
      ? Math.round(bot.chatRounds.total)
      : 0
  if (roundsTotal > 0) parts.push(strings.botCardRoundsCount(roundsTotal))
  return {
    shouldCollapseHome: true,
    suppressHeaderCacheMiss: true,
    collapsedSummaryText: parts.join(' · ')
  }
}
