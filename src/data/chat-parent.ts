import type {
  BotNode,
  RecentNonHomeChat,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from '../types'
import type { ChatOriginResult } from './chat-origin'
import { getPanelStrings, type PanelLocale } from './i18n'
import { resolveLinkedItemForWorker } from './subcard-view'
import { effectiveContextCap, formatRoundToken } from './usage-rounds'
import { isWorkerFinishedByReturn, itemCompositeKey, workerTerminalOutcome } from './view-helpers'

export type ChatParentKind = 'handoff' | 'chat'
export type ChatParentSource = 'session' | 'recent'

export function normalizeChatParentKey(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
    .trim()
    .replace(/^(?:orca_session_id:)+/i, '')
    .trim()
    .toLowerCase()
}

export function sessionChatIdOf(
  dispatchId: string | null | undefined,
  chatId: string | null | undefined,
  botId: string | null | undefined
): string {
  const direct = (chatId ?? '').trim()
  if (direct) return direct
  const dispatch = (dispatchId ?? '').trim()
  const botKey = (botId ?? '').trim()
  if (!dispatch || !botKey) return ''
  const prefix = `session:${botKey}:`
  if (!dispatch.toLowerCase().startsWith(prefix.toLowerCase())) return ''
  const suffix = dispatch.slice(prefix.length).trim()
  return suffix && suffix.toLowerCase() !== 'home' ? suffix : ''
}

function parentIdsForSession(botId: string, session: WorkerExecution): string[] {
  const ids = new Set<string>()
  for (const raw of [session.chatId, sessionChatIdOf(session.dispatchId, session.chatId, botId)]) {
    const key = normalizeChatParentKey(raw)
    if (key) ids.add(key)
  }
  const suffix = sessionChatIdOf(session.dispatchId, '', botId)
  const suffixKey = normalizeChatParentKey(suffix)
  if (suffixKey) ids.add(suffixKey)
  return [...ids]
}

function parentIdsForRecent(recent: RecentNonHomeChat): string[] {
  const ids = new Set<string>()
  for (const raw of [recent.chatId, recent.sessionId]) {
    const key = normalizeChatParentKey(raw)
    if (key) ids.add(key)
  }
  return [...ids]
}

export interface ChatParentRef {
  key: string
  source: ChatParentSource
  ids: string[]
  session?: WorkerExecution
  recent?: RecentNonHomeChat
}

export interface ChatParentGroup {
  parent: ChatParentRef
  children: WorkerExecution[]
}

export interface ChatHierarchy {
  groups: ChatParentGroup[]
  orphanWorkers: WorkerExecution[]
  recentDisplayed: boolean
  recentGroup: ChatParentGroup | null
}

export interface ChatHierarchyInput {
  botId: string
  /** Sessões de chat do bot (já sem a Home do próprio bot). */
  sessions: readonly WorkerExecution[]
  /** Workers do bot (sem sessões e sem a Home do próprio bot). */
  workers: readonly WorkerExecution[]
  recent?: RecentNonHomeChat
  /** Todos os chats não-Home ativos/vinculados (ex.: `bot.activeNonHomeChats`). */
  recents?: readonly RecentNonHomeChat[]
}

function workerLinksToParent(worker: WorkerExecution, parentIds: readonly string[]): boolean {
  if (parentIds.length === 0) return false
  for (const raw of [worker.creatorSessionId, worker.chatId]) {
    const key = normalizeChatParentKey(raw)
    if (key && parentIds.includes(key)) return true
  }
  return false
}

/** Correlaciona cada chat-pai (sessão viva ou chat recente) aos workers filhos reais do snapshot. */
export function buildChatHierarchy(input: ChatHierarchyInput): ChatHierarchy {
  const groups: ChatParentGroup[] = []
  const claimed = new Set<WorkerExecution>()
  const sessionIdKeys = new Set<string>()
  for (const session of input.sessions) {
    const ids = parentIdsForSession(input.botId, session)
    ids.forEach((id) => sessionIdKeys.add(id))
    groups.push({
      parent: { key: session.dispatchId, source: 'session', ids, session },
      children: []
    })
  }
  const recentInputs: RecentNonHomeChat[] = []
  const seenRecentObjects = new Set<RecentNonHomeChat>()
  const pushRecent = (recent: RecentNonHomeChat | undefined | null): void => {
    if (!recent || typeof recent !== 'object' || seenRecentObjects.has(recent)) return
    seenRecentObjects.add(recent)
    recentInputs.push(recent)
  }
  for (const recent of input.recents ?? []) pushRecent(recent)
  pushRecent(input.recent)

  const seenRecentIds = new Set<string>()
  let recentGroup: ChatParentGroup | null = null
  let recentGroupCount = 0
  for (const recent of recentInputs) {
    const ids = parentIdsForRecent(recent)
    if (ids.some((id) => sessionIdKeys.has(id))) continue
    if (ids.length > 0 && ids.some((id) => seenRecentIds.has(id))) continue
    ids.forEach((id) => seenRecentIds.add(id))
    const primaryId = ids[0]
    const key =
      recentGroupCount === 0
        ? `recent:${input.botId}`
        : `recent:${input.botId}:${primaryId ?? recentGroupCount}`
    const group: ChatParentGroup = {
      parent: { key, source: 'recent', ids, recent },
      children: []
    }
    if (!recentGroup) recentGroup = group
    recentGroupCount += 1
    groups.push(group)
  }
  const workers = input.workers
  for (const group of groups) {
    for (const worker of workers) {
      if (claimed.has(worker)) continue
      if (!workerLinksToParent(worker, group.parent.ids)) continue
      group.children.push(worker)
      claimed.add(worker)
    }
  }
  return {
    groups,
    orphanWorkers: workers.filter((worker) => !claimed.has(worker)),
    recentDisplayed: Boolean(recentGroup),
    recentGroup
  }
}

export interface ChatParentChildrenPartition {
  active: WorkerExecution[]
  done: WorkerExecution[]
}

/**
 * Separa filhos concluídos (`succeeded`/retorno `worker_done`) dos ativos.
 * `working`, `waiting`, `failed`, `stopped`, `permissionBlocked` e `interrupted`
 * permanecem em `active` (nunca esconder erro/permissão/aguardando em ondas concluídas).
 */
export function partitionChatParentChildren(
  children: readonly WorkerExecution[],
  relatedWorkers?: readonly WorkerExecution[]
): ChatParentChildrenPartition {
  const active: WorkerExecution[] = []
  const done: WorkerExecution[] = []
  for (const child of children ?? []) {
    if (!child || typeof child !== 'object') continue
    const terminal = workerTerminalOutcome(child)
    const finished =
      terminal === 'succeeded' ||
      child.state === 'succeeded' ||
      isWorkerFinishedByReturn(child, relatedWorkers)
    if (finished) done.push(child)
    else active.push(child)
  }
  return { active, done }
}

const CLOSED_BOARD_ITEM_STATUSES = new Set(['done', 'cancelled', 'canceled'])

function isOpenBoardItem(item: TaskFlowItem | null | undefined): item is TaskFlowItem {
  if (!item || typeof item !== 'object') return false
  const status = String(item.status ?? '').trim().toLowerCase()
  return !CLOSED_BOARD_ITEM_STATUSES.has(status)
}

function itemIdKey(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function isHomeExecutionForBot(bot: BotNode, worker: WorkerExecution): boolean {
  if (!worker || typeof worker !== 'object') return false
  if (worker.homeChat === true) return true
  if (worker.homeChat === false) return false
  const dispatchId = (worker.dispatchId ?? '').trim()
  const isSession =
    worker.kind === 'session' || dispatchId.toLowerCase().startsWith('session:')
  if (!isSession) return false
  if (dispatchId.toLowerCase() === `session:${bot.id.trim().toLowerCase()}:home`) return true
  if (String(worker.title ?? '').trim().toLowerCase() === 'home') return true
  const homeId =
    bot.telemetryChat?.isHome === true ? itemIdKey(bot.telemetryChat.sessionId) : ''
  return Boolean(homeId && itemIdKey(worker.chatId) === homeId)
}

/**
 * Contador real de itens abertos do bot: próprios (`ownerBotId`), delegados/handoff
 * para este bot (`handoffTargetBotId`/`assigneeBotName`/`handoffTargetName`), ligados a
 * workers/sessões ativas (excluindo Home) ou referenciados por `usage.delegatedSessions`
 * de chats ativos/vinculados. União deduplicada por `itemCompositeKey` (nunca soma 2×).
 */
export function countUniqueActiveItemsForBot(
  bot: BotNode,
  items: readonly TaskFlowItem[],
  snapshot?: TelemetrySnapshot | null
): number {
  if (!bot || typeof bot !== 'object') return 0
  const openItems = (Array.isArray(items) ? items : []).filter(isOpenBoardItem)
  if (openItems.length === 0) return 0
  const botsForKeys = snapshot?.bots && snapshot.bots.length > 0 ? snapshot.bots : [bot]
  const counted = new Set<string>()
  const addItem = (item: TaskFlowItem | null | undefined): void => {
    if (!isOpenBoardItem(item)) return
    counted.add(itemCompositeKey(item, botsForKeys))
  }

  const botKey = itemIdKey(bot.id)
  const targetKeys = new Set([bot.id, bot.name, bot.folder].map(itemIdKey).filter(Boolean))
  const workerExecutions = (Array.isArray(bot.activeWorkers) ? bot.activeWorkers : []).filter(
    (worker) => worker && typeof worker === 'object' && !isHomeExecutionForBot(bot, worker)
  )
  const chatKeys = new Set<string>()
  const addChatKey = (value: unknown): void => {
    const key = itemIdKey(value)
    if (key) chatKeys.add(key)
  }
  for (const worker of workerExecutions) {
    addChatKey(worker.chatId)
    addChatKey(worker.creatorSessionId)
    addChatKey(sessionChatIdOf(worker.dispatchId, worker.chatId, bot.id))
  }
  const addNonHomeChat = (chat: RecentNonHomeChat | undefined, requireActive: boolean): void => {
    if (!chat || typeof chat !== 'object') return
    const ids = [itemIdKey(chat.chatId), itemIdKey(chat.sessionId)].filter(Boolean)
    if (ids.length === 0) return
    if (requireActive) {
      const linked = workerExecutions.some((worker) => {
        const workerIds = [itemIdKey(worker.chatId), itemIdKey(worker.creatorSessionId)]
        return workerIds.some((id) => Boolean(id) && ids.includes(id))
      })
      const active = chat.isActive === true || chat.isRunning === true || linked
      if (!active) return
    }
    ids.forEach((id) => chatKeys.add(id))
  }
  for (const chat of bot.activeNonHomeChats ?? []) addNonHomeChat(chat, false)
  addNonHomeChat(bot.recentNonHomeChat, true)

  for (const item of openItems) {
    let matched = itemIdKey(item.ownerBotId) === botKey
    if (!matched) matched = itemIdKey(item.handoffTargetBotId) === botKey
    if (!matched) {
      for (const raw of [item.assigneeBotName, item.handoffTargetName]) {
        const key = itemIdKey(raw)
        if (key && targetKeys.has(key)) {
          matched = true
          break
        }
      }
    }
    if (!matched && chatKeys.size > 0) {
      matched = (item.usage?.delegatedSessions ?? []).some((session) => {
        if (!session || typeof session !== 'object') return false
        const ids = [itemIdKey(session.sessionId), itemIdKey(session.chatId)]
        return ids.some((id) => Boolean(id) && chatKeys.has(id))
      })
    }
    if (matched) addItem(item)
  }

  for (const worker of workerExecutions) {
    const linked = snapshot ? resolveLinkedItemForWorker(worker, snapshot) : undefined
    if (linked && isOpenBoardItem(linked)) {
      addItem(linked)
      continue
    }
    if (typeof worker.itemNumber === 'number' && Number.isFinite(worker.itemNumber)) {
      const sameNumber = openItems.filter((item) => item.number === worker.itemNumber)
      if (sameNumber.length === 0) continue
      const preferred =
        sameNumber.find(
          (item) => itemIdKey(item.ownerBotId) === itemIdKey(worker.parentBotId)
        ) ?? (sameNumber.length === 1 ? sameNumber[0] : undefined)
      if (preferred) addItem(preferred)
    }
  }

  return counted.size
}

/** Handoff quando o remetente é resolvido contra os bots reais ou o título declara handoff. */
export function chatParentKindFor(
  origin: ChatOriginResult | null | undefined,
  title?: string | null
): ChatParentKind {
  if (origin?.matched) return 'handoff'
  if (/\bhandoff\b/i.test(title ?? '')) return 'handoff'
  return 'chat'
}

export interface ChatParentMetaInput {
  contextPct?: number | null
  contextTokens?: number | null
  rounds?: number | null
}

/** Pílula `ctx X% · Nr` sempre rotulada; degrada sem NaN/undefined/número solto. */
export function chatParentContextLabel(input: ChatParentMetaInput): string {
  const pct =
    typeof input.contextPct === 'number' && Number.isFinite(input.contextPct) && input.contextPct >= 0
      ? Math.round(input.contextPct)
      : null
  const tokens =
    typeof input.contextTokens === 'number' &&
    Number.isFinite(input.contextTokens) &&
    input.contextTokens >= 0
      ? input.contextTokens
      : null
  const rounds =
    typeof input.rounds === 'number' && Number.isFinite(input.rounds) && input.rounds > 0
      ? Math.round(input.rounds)
      : null
  if (pct === null && tokens === null && rounds === null) return ''
  const parts: string[] = []
  if (pct !== null) parts.push(`ctx ${pct}%`)
  else if (tokens !== null) parts.push(`ctx ${formatRoundToken(tokens)}`)
  else parts.push('ctx —')
  if (rounds !== null) parts.push(`${rounds}r`)
  return parts.join(' · ')
}

export function chatParentMetaForRecent(recent: RecentNonHomeChat | undefined): ChatParentMetaInput {
  if (!recent) return {}
  return {
    contextPct: recent.contextPct,
    contextTokens: recent.contextTokens,
    rounds: recent.roundsCount
  }
}

export function chatParentMetaForWorker(worker: WorkerExecution): ChatParentMetaInput {
  const series = worker.rounds ?? worker.usage?.rounds
  if (!series || series.clean === true) return {}
  const total =
    typeof series.total === 'number' && Number.isFinite(series.total) && series.total > 0
      ? series.total
      : 0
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
  if (total <= 0 && contextTokens === null) return {}
  let limit = effectiveContextCap()
  for (const candidate of [worker.modelContextLimit, worker.usage?.modelContextLimit]) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
      limit = effectiveContextCap(candidate)
      break
    }
  }
  const contextPct =
    contextTokens !== null && limit > 0 ? (contextTokens / limit) * 100 : null
  return {
    contextPct,
    contextTokens,
    rounds: total > 0 ? total : null
  }
}

export interface ChatParentTimeOptions {
  atMs?: number | null
  nowMs: number
  locale: PanelLocale
  activeNow?: boolean
}

function formatChatParentAge(diffMs: number): string {
  const totalMinutes = Math.floor(Math.max(0, diffMs) / 60_000)
  if (totalMinutes < 1) return ''
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

/** Tempo discreto do chat-pai: `· agora` / `· há 5m` (nunca `○` solto). */
export function chatParentTimeLabel(options: ChatParentTimeOptions): string {
  const strings = getPanelStrings(options.locale)
  const at = options.atMs
  const valid = typeof at === 'number' && Number.isFinite(at) && at > 0
  if (!valid) {
    return `· ${options.activeNow ? strings.chatParentTimeNow : strings.chatParentTimeNoActivity}`
  }
  const nowValid = typeof options.nowMs === 'number' && Number.isFinite(options.nowMs)
  if (!nowValid) return `· ${strings.chatParentTimeNoActivity}`
  const age = formatChatParentAge(options.nowMs - at)
  if (!age) return `· ${strings.chatParentTimeNow}`
  return `· ${strings.chatParentTimeAgo(age)}`
}

export function chatParentActivityAtMs(session: WorkerExecution | undefined, recent: RecentNonHomeChat | undefined): number | null {
  const candidates: unknown[] = [
    recent?.lastActivityAtMs,
    recent?.activityAtMs,
    session?.lastOutputAtMs,
    session?.stateStartedAtMs,
    session?.startedAtMs
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) return candidate
  }
  return null
}

export type ChatParentBot = Pick<BotNode, 'id' | 'name' | 'folder'>
