// Critério objetivo e transparente do Modo Foco (browser-safe, puro, sem node:*).
import type {
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerAttentionKind
} from '../types'
import {
  deriveBotCardActivity,
  isRunningExecution,
  sanitizeBotCardInlineText,
  type BotCardActivity
} from './bot-card-activity'
import { isBotWorking, resolveBotVisualState } from './bot-view'
import { countUniqueActiveItemsForBot } from './chat-parent'
import { getPanelStrings, type PanelLocale } from './i18n'
import { workerAttentionKind } from './view-helpers'

export type FocusBotBucket = 'running' | 'pending' | 'resting'

export interface FocusBucketCounts {
  running: number
  pending: number
  resting: number
}

export interface FocusBotsPartition {
  running: BotNode[]
  pending: BotNode[]
  resting: BotNode[]
  counts: FocusBucketCounts
}

export interface FocusModeContext {
  snapshot?: TelemetrySnapshot | null
  items?: readonly TaskFlowItem[]
  selectedBotId?: string | null
  nowMs?: number
  locale?: PanelLocale
  attentionKinds?: ReadonlySet<WorkerAttentionKind>
}

const CLOSED_ITEM_STATUSES = new Set(['done', 'cancelled', 'canceled'])

function isOpenItemStatus(status: unknown): boolean {
  const key = String(status ?? '').trim().toLowerCase()
  return !CLOSED_ITEM_STATUSES.has(key)
}

export function focusAttentionKindsForBot(bot: BotNode): Set<WorkerAttentionKind> {
  const kinds = new Set<WorkerAttentionKind>()
  for (const worker of bot.activeWorkers ?? []) {
    const kind = workerAttentionKind(worker)
    if (kind !== 'ok') kinds.add(kind)
  }
  return kinds
}

export function resolveFocusBotOpenItemCount(
  bot: BotNode,
  snapshot?: TelemetrySnapshot | null,
  items?: readonly TaskFlowItem[]
): number {
  const list = items ?? snapshot?.items ?? []
  return countUniqueActiveItemsForBot(bot, list, snapshot)
}

export function resolveFocusBotActivity(
  bot: BotNode,
  context: FocusModeContext = {}
): BotCardActivity {
  const snapshot = context.snapshot ?? null
  const bots = snapshot?.bots && snapshot.bots.length > 0 ? snapshot.bots : [bot]
  const nowMs =
    typeof context.nowMs === 'number' && Number.isFinite(context.nowMs)
      ? context.nowMs
      : Date.now()
  const locale: PanelLocale = context.locale ?? 'pt-BR'
  return deriveBotCardActivity({
    bot,
    workers: bot.activeWorkers,
    bots,
    nowMs,
    locale
  })
}

/** Classificação objetiva: running > pending (itens abertos) > resting; selecionado nunca repousa. */
export function classifyBotForFocusMode(
  bot: BotNode,
  context: FocusModeContext = {}
): FocusBotBucket {
  const snapshot = context.snapshot ?? null
  const items = context.items ?? snapshot?.items ?? []
  const nowMs =
    typeof context.nowMs === 'number' && Number.isFinite(context.nowMs)
      ? context.nowMs
      : Date.now()
  const activity = resolveFocusBotActivity(bot, { ...context, nowMs })
  const attentionKinds = context.attentionKinds ?? focusAttentionKindsForBot(bot)
  const visual = resolveBotVisualState(bot, {
    items,
    attentionKinds,
    now: nowMs
  })
  const openItemCount = resolveFocusBotOpenItemCount(bot, snapshot, items)
  const selected = Boolean(context.selectedBotId && context.selectedBotId === bot.id)
  const activeWorkers = bot.activeWorkers ?? []
  const hasRunningWorker = activeWorkers.some((worker) =>
    isRunningExecution(worker, activeWorkers)
  )
  const hasOpenActionItem = items.some((item) => {
    if (item.ownerBotId !== bot.id) return false
    const status = String(item.status ?? '').trim().toLowerCase()
    return status === 'needs-you' || status === 'blocked'
  })
  const running =
    activity.priorityTone !== 'idle' ||
    hasRunningWorker ||
    isBotWorking(bot) ||
    visual.isExecuting ||
    bot.needsYouCount > 0 ||
    bot.liveState === 'blocked' ||
    bot.liveState === 'needs-you' ||
    attentionKinds.size > 0 ||
    visual.key === 'blocked' ||
    visual.key === 'needs' ||
    hasOpenActionItem
  if (running) return 'running'
  if (openItemCount > 0) return 'pending'
  if (selected) return 'pending'
  return 'resting'
}

export function partitionBotsForFocusMode(
  bots: readonly BotNode[],
  context: FocusModeContext = {}
): FocusBotsPartition {
  const snapshot = context.snapshot ?? null
  const items = context.items ?? snapshot?.items ?? []
  const nowMs =
    typeof context.nowMs === 'number' && Number.isFinite(context.nowMs)
      ? context.nowMs
      : Date.now()
  const locale: PanelLocale = context.locale ?? 'pt-BR'
  const partition: FocusBotsPartition = {
    running: [],
    pending: [],
    resting: [],
    counts: { running: 0, pending: 0, resting: 0 }
  }
  for (const bot of bots) {
    const bucket = classifyBotForFocusMode(bot, {
      ...context,
      snapshot,
      items,
      nowMs,
      locale
    })
    partition[bucket].push(bot)
    partition.counts[bucket] += 1
  }
  return partition
}

/** Compatibilidade: `true` somente para bot em repouso (oculto na grade do Modo Foco). */
export function isHiddenByFocusMode(bot: BotNode, context: FocusModeContext = {}): boolean {
  return classifyBotForFocusMode(bot, context) === 'resting'
}

export function formatFocusSectionSummary(
  counts: FocusBucketCounts,
  locale: PanelLocale
): string {
  const str = getPanelStrings(locale)
  const running = Math.max(0, Math.trunc(counts.running || 0))
  const pending = Math.max(0, Math.trunc(counts.pending || 0))
  const resting = Math.max(0, Math.trunc(counts.resting || 0))
  const parts: string[] = []
  if (running > 0) parts.push(str.focusSummaryRunning(running))
  if (pending > 0) parts.push(str.focusSummaryPending(pending))
  if (resting > 0) parts.push(str.focusSummaryResting(resting))
  return parts.length > 0 ? parts.join(' · ') : str.focusSummaryEmpty
}

export function formatFocusRestDrawerSummary(
  restingBots: readonly Pick<BotNode, 'name'>[],
  locale: PanelLocale,
  maxNames = 3
): string {
  const str = getPanelStrings(locale)
  const total = restingBots.length
  const header = str.focusRestCount(total)
  if (total === 0) return header
  const limit = Math.max(0, Math.trunc(maxNames))
  if (limit === 0) return header
  const names = restingBots
    .map((bot) => {
      const raw = typeof bot?.name === 'string' ? bot.name.replace(/\s+/g, ' ').trim() : ''
      return raw
    })
    .filter(Boolean)
  const shown = names.slice(0, limit)
  if (shown.length === 0) return header
  const extra = Math.max(0, total - Math.min(limit, names.length))
  const namesText =
    extra > 0
      ? `${shown.join(', ')} ${str.focusRestMore(extra)}`
      : shown.join(', ')
  return `${header} · ${namesText}`
}

/** Resumo de 1 linha da pendência: título sanitizado do recente ou do item aberto mais recente. */
export function resolveFocusPendingSummary(
  bot: BotNode,
  snapshot?: TelemetrySnapshot | null
): string {
  const recentTitle = sanitizeBotCardInlineText(bot.recentNonHomeChat?.title, 120)
  if (recentTitle) return recentTitle
  const botKeys = new Set(
    [bot.id, bot.name, bot.folder]
      .map((value) => String(value ?? '').trim().toLowerCase())
      .filter(Boolean)
  )
  const belongsToBot = (value: unknown): boolean => {
    const key = String(value ?? '').trim().toLowerCase()
    return Boolean(key && botKeys.has(key))
  }
  const items = snapshot?.items ?? []
  const openItems = items
    .filter((item) => {
      if (!isOpenItemStatus(item.status)) return false
      return (
        belongsToBot(item.ownerBotId) ||
        belongsToBot(item.handoffTargetBotId) ||
        belongsToBot(item.assigneeBotName) ||
        belongsToBot(item.handoffTargetName)
      )
    })
    .sort(
      (left, right) =>
        (right.updatedAtMs ?? 0) - (left.updatedAtMs ?? 0) ||
        (right.number ?? 0) - (left.number ?? 0)
    )
  for (const item of openItems) {
    const title = sanitizeBotCardInlineText(item.title, 120)
    if (title) return title
  }
  return ''
}
