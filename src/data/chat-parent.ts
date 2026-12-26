import type { BotNode, RecentNonHomeChat, WorkerExecution } from '../types'
import type { ChatOriginResult } from './chat-origin'
import { getPanelStrings, type PanelLocale } from './i18n'
import { effectiveContextCap, formatRoundToken } from './usage-rounds'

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
  let recentGroup: ChatParentGroup | null = null
  const recent = input.recent
  if (recent) {
    const ids = parentIdsForRecent(recent)
    const represented = ids.some((id) => sessionIdKeys.has(id))
    if (!represented) {
      recentGroup = {
        parent: { key: `recent:${input.botId}`, source: 'recent', ids, recent },
        children: []
      }
      groups.push(recentGroup)
    }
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

/** Handoff quando o remetente é resolvido contra os bots reais ou o título declara handoff. */
export function chatParentKindFor(
  origin: ChatOriginResult | null | undefined,
  title?: string | null
): ChatParentKind {
  if (origin?.matched) return 'handoff'
  if (/\bhandoff\b/i.test(title ?? '')) return 'handoff'
  return 'chat'
}

export function chatParentTagText(
  kind: ChatParentKind,
  senderName: string | null | undefined,
  locale: PanelLocale
): string {
  const strings = getPanelStrings(locale)
  if (kind === 'handoff') return strings.chatParentTagHandoff((senderName ?? '').trim())
  return strings.chatParentTagChat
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
