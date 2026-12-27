// Melhoria 2 (Estilo 2A): delegação ativa do bot remetente para bots destino.
// Módulo puro browser-safe: só deriva dos dados reais do snapshot, sem inventar vínculos.
import type {
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from '../types'
import {
  deriveBotCardActivity,
  normalizeBotCardLocale,
  sanitizeBotCardInlineText,
  type BotCardActivity,
  type BotCardLocale
} from './bot-card-activity'
import { deterministicAccentFor, mascotAssetFor } from './bot-registry'
import { CHAT_ORIGIN_FALLBACK_SUBJECT, resolveChatOrigin } from './chat-origin'
import { buildHandoffCards, type HandoffCard } from './handoff-view'
import { getPanelStrings } from './i18n'
import {
  buildWorkerOrdinalIndex,
  friendlyDispatchLabel,
  friendlyWorkerLabel,
  resolveLinkedItemForWorker,
  type WorkerOrdinalIndex
} from './subcard-view'
import { formatDurationCoarse, itemEffectiveTime, type ItemEffectiveTime } from './usage-format'
import { formatBrasiliaHourMinute, itemCompositeKey } from './view-helpers'

export const MAX_VISIBLE_DELEGATION_TARGETS = 2

const MAX_DELEGATION_TITLE_CHARS = 120
const MAX_DELEGATION_DESCRIPTION_CHARS = 100
const ACTIVE_DELEGATION_ITEM_STATUSES = new Set<string>([
  'needs-you',
  'in-progress',
  'reviewing',
  'waiting',
  'blocked'
])

export type BotDelegationLiveTone = 'worker' | 'chat'

export interface BotDelegationTargetSummary {
  botId: string
  botName: string
  avatarSrc: string | null
  /** Asset relativo do mascote determinístico do bot destino. */
  mascot: string
  accent: string
  liveTone: BotDelegationLiveTone
  livePillText: string
  activeWorkerCount: number
  nonHomeChatActive: boolean
}

export interface BotDelegationLiveLine {
  targetBotId: string
  targetBotName: string
  workerLabel: string | null
  description: string | null
  statusLabel: string
  elapsedLabel: string | null
  liveTone: BotDelegationLiveTone
  /** Linha pronta: `↳ <Bot> · <Worker #N/Chat> · <atividade> · <status>`, sem `·` órfão. */
  text: string
}

export interface BotDelegationDropdownEntry {
  itemId: string | null
  itemNumberLabel: string | null
  title: string
  canOpenDrawer: boolean
  targetLines: BotDelegationLiveLine[]
  /** Tempo efetivo total da delegação no item (mesma fonte do Drawer). */
  elapsedLabel: string | null
  elapsedTitle: string | null
  elapsedStartAtMs: number | null
  elapsedMs: number | null
  elapsedLive: boolean
  workerCount: number | null
}

export interface BotActiveDelegationSummary {
  hasActiveDelegation: boolean
  targets: BotDelegationTargetSummary[]
  visibleTargets: BotDelegationTargetSummary[]
  overflowTargetCount: number
  entries: BotDelegationDropdownEntry[]
  bannerPrefixText: string
  pillAriaLabel: string
  pillMultipleText: string
  /** Quantidade de delegações ativas (entradas) no card do bot remetente. */
  delegationCount: number
  /** Contador curto `N deleg.` somente com 2+ delegações; `null` para 0/1. */
  pillDelegationCountText: string | null
  pillLiveShortText: string
  pillLiveTone: BotDelegationLiveTone
  /** Tempo efetivo total da delegação (máximo entre entradas; início mínimo). */
  totalElapsedLabel: string | null
  totalElapsedTitle: string | null
  totalStartedAtMs: number | null
  totalElapsedMs: number | null
  totalElapsedLive: boolean
  totalWorkerCount: number | null
}

export interface BotCardDelegationInput {
  senderBot: BotNode
  snapshot: TelemetrySnapshot
  nowMs: number
  locale?: BotCardLocale
  /** Atividades já derivadas por `bot.id` (Map ou Record); ausente → recalcula no snapshot. */
  activitiesByBotId?:
    | ReadonlyMap<string, BotCardActivity>
    | Readonly<Record<string, BotCardActivity>>
}

interface DelegationSignal {
  realItem: TaskFlowItem | null
  itemId: string | null
  itemNumberLabel: string | null
  title: string
  titlePriority: number
  canOpenDrawer: boolean
  chatId: string | null
  preferLinkedChat: boolean
}

interface DelegationContext {
  senderBot: BotNode
  snapshot: TelemetrySnapshot
  bots: BotNode[]
  items: TaskFlowItem[]
  itemsByKey: Map<string, TaskFlowItem>
  originBots: BotNode[]
  locale: BotCardLocale
  strings: ReturnType<typeof getPanelStrings>
  ordinalIndex: WorkerOrdinalIndex
  cards: HandoffCard[]
}

interface EntryDraft {
  itemId: string | null
  itemNumberLabel: string | null
  title: string
  titlePriority: number
  canOpenDrawer: boolean
  realItem: TaskFlowItem | null
  lines: BotDelegationLiveLine[]
  lineKeys: Set<string>
}

function idKey(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function sameId(left: unknown, right: unknown): boolean {
  const key = idKey(left)
  return Boolean(key) && key === idKey(right)
}

function isSessionExecution(worker: WorkerExecution): boolean {
  return worker.kind === 'session' || (worker.dispatchId ?? '').trim().toLowerCase().startsWith('session:')
}

function isActiveDelegationItem(item: TaskFlowItem): boolean {
  return ACTIVE_DELEGATION_ITEM_STATUSES.has((item.status ?? '').trim().toLowerCase())
}

function activityFromSource(
  source: BotCardDelegationInput['activitiesByBotId'],
  botId: string
): BotCardActivity | undefined {
  if (!source) return undefined
  if (typeof (source as ReadonlyMap<string, BotCardActivity>).get === 'function') {
    const map = source as ReadonlyMap<string, BotCardActivity>
    return map.get(botId) ?? map.get(botId.trim().toLowerCase())
  }
  const record = source as Readonly<Record<string, BotCardActivity>>
  if (record[botId]) return record[botId]
  const key = Object.keys(record).find((candidate) => sameId(candidate, botId))
  return key ? record[key] : undefined
}

function originMatchesSender(
  origin: ReturnType<typeof resolveChatOrigin>,
  senderBot: BotNode
): boolean {
  if (!origin.matched || !origin.sender) return false
  const originId = idKey(origin.sender.id)
  const senderId = idKey(senderBot.id)
  if (originId && senderId) return originId === senderId
  const originName = idKey(origin.sender.name)
  const senderName = idKey(senderBot.name)
  return Boolean(originName && senderName && originName === senderName)
}

function chatSubjectFor(origin: ReturnType<typeof resolveChatOrigin>, strings: ReturnType<typeof getPanelStrings>): string {
  const subject =
    origin.subject === CHAT_ORIGIN_FALLBACK_SUBJECT ? strings.botCardRecentUntitledChat : origin.subject
  return sanitizeBotCardInlineText(subject, MAX_DELEGATION_TITLE_CHARS) || strings.botCardRecentUntitledChat
}

function workerTitleOf(worker: WorkerExecution | null | undefined): string | null {
  if (!worker) return null
  for (const candidate of [worker.title, worker.fullTitle, worker.usage?.taskTitle]) {
    const clean = sanitizeBotCardInlineText(candidate, MAX_DELEGATION_DESCRIPTION_CHARS)
    if (clean) return clean
  }
  return null
}

function pickTitle(candidates: Array<readonly [string | null | undefined, number]>): {
  title: string
  priority: number
} | null {
  for (const [value, priority] of candidates) {
    const clean = sanitizeBotCardInlineText(value, MAX_DELEGATION_TITLE_CHARS)
    if (clean) return { title: clean, priority }
  }
  return null
}

function matchingItemForCard(
  card: HandoffCard,
  items: readonly TaskFlowItem[],
  itemsByKey: ReadonlyMap<string, TaskFlowItem>
): TaskFlowItem | null {
  if (card.itemOpenKey) {
    const byKey = itemsByKey.get(card.itemOpenKey)
    if (byKey) return byKey
  }
  if (card.itemNumber == null) return null
  const candidates = items.filter((item) => item.number === card.itemNumber)
  return (
    candidates.find((item) => sameId(item.ownerBotId, card.toBotId)) ??
    candidates.find((item) => sameId(item.ownerBotId, card.fromBotId)) ??
    candidates[0] ??
    null
  )
}

function assigneeMatchesTarget(item: TaskFlowItem, targetBot: BotNode): boolean {
  const targetKeys = new Set(
    [idKey(targetBot.id), idKey(targetBot.name), idKey(targetBot.folder)].filter(Boolean)
  )
  if (targetKeys.size === 0) return false
  for (const raw of [item.assigneeBotName, item.handoffTargetName]) {
    const key = idKey(raw)
    if (key && targetKeys.has(key)) return true
  }
  return false
}

function workerDispatchIdOfCard(card: HandoffCard): string {
  const prefix = 'worker:'
  if (card.id.startsWith(prefix)) {
    const id = card.id.slice(prefix.length).trim()
    if (id) return id
  }
  const first = (card.label ?? '').split('·')[0]?.trim() ?? ''
  return /^ctx_/i.test(first) ? first : ''
}

function workerMatchesRealItem(
  raw: WorkerExecution,
  realItem: TaskFlowItem,
  snapshot: TelemetrySnapshot
): boolean {
  const linked = resolveLinkedItemForWorker(raw, snapshot)
  if (linked) {
    return linked.number === realItem.number && sameId(linked.ownerBotId, realItem.ownerBotId)
  }
  return typeof raw.itemNumber === 'number' && raw.itemNumber === realItem.number
}

function targetHasWorkerLinkedToItem(
  targetBot: BotNode,
  targetActivity: BotCardActivity,
  realItem: TaskFlowItem,
  snapshot: TelemetrySnapshot
): boolean {
  const activeIds = new Set(targetActivity.activeWorkers.map((worker) => idKey(worker.dispatchId)).filter(Boolean))
  if (activeIds.size === 0) return false
  return (targetBot.activeWorkers ?? []).some((raw) => {
    if (isSessionExecution(raw)) return false
    if (!activeIds.has(idKey(raw.dispatchId))) return false
    return workerMatchesRealItem(raw, realItem, snapshot)
  })
}

function makeItemSignal(
  ctx: DelegationContext,
  targetBot: BotNode,
  realItem: TaskFlowItem | null,
  card: HandoffCard | null,
  worker: WorkerExecution | null
): DelegationSignal {
  const itemId = realItem ? itemCompositeKey(realItem, ctx.bots) : null
  const canOpenDrawer = Boolean(realItem && itemId && ctx.itemsByKey.has(itemId))
  const picked = pickTitle([
    [realItem?.title, 0],
    [card?.itemTitle, 1],
    [workerTitleOf(worker), 2],
    [card?.label, 3],
    [targetBot.name, 5]
  ])
  return {
    realItem,
    itemId,
    itemNumberLabel: realItem ? `Item #${realItem.number}` : null,
    title: picked?.title || targetBot.name?.trim() || targetBot.id || '—',
    titlePriority: picked?.priority ?? 9,
    canOpenDrawer,
    chatId: null,
    preferLinkedChat: false
  }
}

function makeChatSignal(
  ctx: DelegationContext,
  title: string | null | undefined,
  chatId: string | null | undefined
): DelegationSignal | null {
  const origin = resolveChatOrigin({ title: title ?? '' }, ctx.originBots, ctx.locale)
  if (!originMatchesSender(origin, ctx.senderBot)) return null
  return {
    realItem: null,
    itemId: null,
    itemNumberLabel: null,
    title: chatSubjectFor(origin, ctx.strings),
    titlePriority: 4,
    canOpenDrawer: false,
    chatId: idKey(chatId) ? (chatId as string).trim() : null,
    preferLinkedChat: true
  }
}

function chatSignalsForTarget(
  ctx: DelegationContext,
  targetBot: BotNode,
  targetActivity: BotCardActivity
): DelegationSignal[] {
  const signals: DelegationSignal[] = []
  const recent = targetBot.recentNonHomeChat
  const linkedWorker = targetActivity.activeWorkers.some((worker) => worker.linkedToDisplayedChat)
  const recentLive = Boolean(recent && (targetActivity.nonHomeChatActive || linkedWorker))
  if (recent && recentLive) {
    const signal = makeChatSignal(ctx, recent.title, recent.chatId || recent.sessionId)
    if (signal) signals.push(signal)
  }
  if (targetActivity.nonHomeChatActive && targetActivity.activeChat) {
    const activeChat = targetActivity.activeChat
    const signal = makeChatSignal(ctx, activeChat.title, activeChat.chatId || activeChat.sessionId)
    if (signal) signals.push(signal)
  }
  return signals
}

function workerHintForCard(
  ctx: DelegationContext,
  targetBot: BotNode,
  card: HandoffCard,
  realItem: TaskFlowItem | null
): WorkerExecution | null {
  const dispatchId = workerDispatchIdOfCard(card)
  if (dispatchId) {
    const raw = (targetBot.activeWorkers ?? []).find((worker) => sameId(worker.dispatchId, dispatchId))
    if (raw) return raw
  }
  if (!realItem) return null
  return (
    (targetBot.activeWorkers ?? []).find(
      (worker) => !isSessionExecution(worker) && workerMatchesRealItem(worker, realItem, ctx.snapshot)
    ) ?? null
  )
}

function cardSignalsForTarget(
  ctx: DelegationContext,
  targetBot: BotNode,
  targetActivity: BotCardActivity
): DelegationSignal[] {
  const signals: DelegationSignal[] = []
  for (const card of ctx.cards) {
    if (!card.active) continue
    if (!sameId(card.fromBotId, ctx.senderBot.id)) continue
    if (!sameId(card.toBotId, targetBot.id)) continue
    if (sameId(card.fromBotId, card.toBotId)) continue
    const realItem = matchingItemForCard(card, ctx.items, ctx.itemsByKey)
    if (realItem && !isActiveDelegationItem(realItem)) continue
    if (card.kind === 'worker-delegation') {
      const dispatchId = workerDispatchIdOfCard(card)
      const activeWorkerMatch =
        Boolean(dispatchId) &&
        targetActivity.activeWorkers.some((worker) => sameId(worker.dispatchId, dispatchId))
      const linkedWorkerMatch = realItem
        ? targetHasWorkerLinkedToItem(targetBot, targetActivity, realItem, ctx.snapshot)
        : false
      if (!activeWorkerMatch && !linkedWorkerMatch) continue
    }
    signals.push(
      makeItemSignal(ctx, targetBot, realItem, card, workerHintForCard(ctx, targetBot, card, realItem))
    )
  }
  return signals
}

function assignedItemSignalsForTarget(
  ctx: DelegationContext,
  targetBot: BotNode
): DelegationSignal[] {
  const signals: DelegationSignal[] = []
  for (const item of ctx.items) {
    if (!isActiveDelegationItem(item)) continue
    if (!sameId(item.ownerBotId, ctx.senderBot.id)) continue
    if (!assigneeMatchesTarget(item, targetBot)) continue
    const worker =
      (targetBot.activeWorkers ?? []).find(
        (raw) => !isSessionExecution(raw) && workerMatchesRealItem(raw, item, ctx.snapshot)
      ) ?? null
    signals.push(makeItemSignal(ctx, targetBot, item, null, worker))
  }
  return signals
}

function workerItemSignalsForTarget(
  ctx: DelegationContext,
  targetBot: BotNode,
  targetActivity: BotCardActivity
): DelegationSignal[] {
  const signals: DelegationSignal[] = []
  const activeIds = new Set(
    targetActivity.activeWorkers.map((worker) => idKey(worker.dispatchId)).filter(Boolean)
  )
  if (activeIds.size === 0) return signals
  for (const raw of targetBot.activeWorkers ?? []) {
    if (isSessionExecution(raw)) continue
    if (!activeIds.has(idKey(raw.dispatchId))) continue
    const linked = resolveLinkedItemForWorker(raw, ctx.snapshot)
    if (!linked || !isActiveDelegationItem(linked)) continue
    if (!sameId(linked.ownerBotId, ctx.senderBot.id)) continue
    signals.push(makeItemSignal(ctx, targetBot, linked, null, raw))
  }
  return signals
}

function signalKey(signal: DelegationSignal): string {
  if (signal.itemId) return `item:${signal.itemId}`
  if (signal.chatId) return `chat:${idKey(signal.chatId)}`
  return `title:${idKey(signal.title)}`
}

function mergeSignal(into: DelegationSignal, next: DelegationSignal): DelegationSignal {
  return {
    realItem: into.realItem ?? next.realItem,
    itemId: into.itemId ?? next.itemId,
    itemNumberLabel: into.itemNumberLabel ?? next.itemNumberLabel,
    title: next.titlePriority < into.titlePriority ? next.title : into.title,
    titlePriority: Math.min(into.titlePriority, next.titlePriority),
    canOpenDrawer: into.canOpenDrawer || next.canOpenDrawer,
    chatId: into.chatId ?? next.chatId,
    preferLinkedChat: into.preferLinkedChat || next.preferLinkedChat
  }
}

function rawWorkerForSummary(targetBot: BotNode, dispatchId: string): WorkerExecution | null {
  const key = idKey(dispatchId)
  if (!key) return null
  return (targetBot.activeWorkers ?? []).find((worker) => idKey(worker.dispatchId) === key) ?? null
}

function rawSessionForChat(
  targetBot: BotNode,
  activeChat: NonNullable<BotCardActivity['activeChat']>
): WorkerExecution | null {
  const ids = new Set([idKey(activeChat.chatId), idKey(activeChat.sessionId)].filter(Boolean))
  if (ids.size === 0) return null
  for (const worker of targetBot.activeWorkers ?? []) {
    if (!isSessionExecution(worker)) continue
    const chatKey = idKey(worker.chatId)
    if (chatKey && ids.has(chatKey)) return worker
    const dispatchId = idKey(worker.dispatchId)
    for (const id of ids) {
      if (dispatchId.endsWith(`:${id}`)) return worker
    }
  }
  return null
}

function liveLine(
  targetBot: BotNode,
  targetBotName: string,
  workerLabel: string | null,
  description: string | null,
  statusLabel: string,
  elapsedLabel: string | null,
  liveTone: BotDelegationLiveTone
): BotDelegationLiveLine {
  const text = [`↳ ${targetBotName}`, workerLabel, description, statusLabel]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
  return {
    targetBotId: targetBot.id,
    targetBotName,
    workerLabel,
    description,
    statusLabel,
    elapsedLabel,
    liveTone,
    text
  }
}

function buildTargetLines(
  ctx: DelegationContext,
  targetBot: BotNode,
  targetActivity: BotCardActivity,
  realItem: TaskFlowItem | null,
  preferLinkedChat: boolean
): BotDelegationLiveLine[] {
  const targetBotName = targetBot.name?.trim() || targetBot.id
  const workers = targetActivity.activeWorkers
  let chosen = workers
  if (workers.length > 0) {
    if (realItem) {
      const linked = workers.filter((summary) => {
        const raw = rawWorkerForSummary(targetBot, summary.dispatchId)
        return raw ? workerMatchesRealItem(raw, realItem, ctx.snapshot) : false
      })
      if (linked.length > 0) chosen = linked
    } else if (preferLinkedChat) {
      const linked = workers.filter((summary) => summary.linkedToDisplayedChat)
      if (linked.length > 0) chosen = linked
    }
  }
  const lines = chosen.map((summary) => {
    const raw = rawWorkerForSummary(targetBot, summary.dispatchId)
    let workerLabel: string | null = null
    if (raw) workerLabel = friendlyWorkerLabel(raw, ctx.ordinalIndex)
    else if (summary.dispatchId) workerLabel = friendlyDispatchLabel(summary.dispatchId, ctx.ordinalIndex)
    const description = sanitizeBotCardInlineText(summary.description, MAX_DELEGATION_DESCRIPTION_CHARS) || null
    return liveLine(
      targetBot,
      targetBotName,
      workerLabel,
      description,
      summary.statusLabel,
      summary.elapsedLabel || null,
      'worker'
    )
  })
  if (lines.length > 0) return lines
  if (!targetActivity.nonHomeChatActive || !targetActivity.activeChat) return []
  const activeChat = targetActivity.activeChat
  const rawChatTitle = typeof activeChat.title === 'string' ? activeChat.title.trim() : ''
  const origin = rawChatTitle
    ? resolveChatOrigin({ title: rawChatTitle }, ctx.originBots, ctx.locale)
    : null
  const handoffChat = Boolean(origin && originMatchesSender(origin, ctx.senderBot))
  const rawSession = rawSessionForChat(targetBot, activeChat)
  const workerLabel = handoffChat
    ? ctx.strings.botCardHandoffChatLabel
    : rawSession
      ? friendlyWorkerLabel(rawSession, ctx.ordinalIndex, { linkedItem: Boolean(realItem) })
      : null
  const description =
    handoffChat || !origin
      ? null
      : sanitizeBotCardInlineText(
          chatSubjectFor(origin, ctx.strings),
          MAX_DELEGATION_DESCRIPTION_CHARS
        ) || null
  const statusLabel = targetActivity.activeChatStatusLabel ?? activeChat.statusLabel
  return [
    liveLine(
      targetBot,
      targetBotName,
      workerLabel,
      description,
      statusLabel,
      activeChat.elapsedLabel || null,
      'chat'
    )
  ]
}

function summarizeTarget(
  bot: BotNode,
  activity: BotCardActivity,
  strings: ReturnType<typeof getPanelStrings>
): BotDelegationTargetSummary {
  const key = bot.id?.trim() || bot.name?.trim() || 'bot'
  const botName = bot.name?.trim() || bot.id
  const activeWorkerCount = activity.activeWorkers.length
  const liveTone: BotDelegationLiveTone = activeWorkerCount > 0 ? 'worker' : 'chat'
  const livePillText =
    activeWorkerCount > 0
      ? strings.botCardDelegationWorkerPill(activeWorkerCount)
      : strings.botCardDelegationChatPill
  const avatarSrc =
    typeof bot.avatar?.src === 'string' && bot.avatar.src.trim() ? bot.avatar.src.trim() : null
  return {
    botId: bot.id,
    botName,
    avatarSrc,
    mascot: mascotAssetFor(key),
    accent: (bot.accentHex ?? '').trim() || deterministicAccentFor(key),
    liveTone,
    livePillText,
    activeWorkerCount,
    nonHomeChatActive: activity.nonHomeChatActive
  }
}

function compareTargets(a: BotDelegationTargetSummary, b: BotDelegationTargetSummary): number {
  const toneRank = (tone: BotDelegationLiveTone): number => (tone === 'worker' ? 0 : 1)
  const byTone = toneRank(a.liveTone) - toneRank(b.liveTone)
  if (byTone !== 0) return byTone
  if (a.activeWorkerCount !== b.activeWorkerCount) return b.activeWorkerCount - a.activeWorkerCount
  const byName = a.botName.localeCompare(b.botName)
  if (byName !== 0) return byName
  return a.botId.localeCompare(b.botId)
}

function lineKey(line: BotDelegationLiveLine): string {
  return [line.targetBotId, line.workerLabel ?? '', line.description ?? '', line.statusLabel].join('|')
}

function makeEntryDraft(signal: DelegationSignal, lines: BotDelegationLiveLine[]): EntryDraft {
  const lineKeys = new Set<string>()
  for (const line of lines) lineKeys.add(lineKey(line))
  return {
    itemId: signal.itemId,
    itemNumberLabel: signal.itemNumberLabel,
    title: signal.title,
    titlePriority: signal.titlePriority,
    canOpenDrawer: signal.canOpenDrawer,
    realItem: signal.realItem,
    lines: lines.slice(),
    lineKeys
  }
}

function draftsShareExecution(left: EntryDraft, right: EntryDraft): boolean {
  if (
    left.itemNumberLabel &&
    right.itemNumberLabel &&
    left.itemNumberLabel !== right.itemNumberLabel
  ) {
    return false
  }
  if (left.lineKeys.size > 0 && right.lineKeys.size > 0) {
    for (const key of left.lineKeys) {
      if (right.lineKeys.has(key)) return true
    }
    return false
  }
  return Boolean(
    left.itemNumberLabel && right.itemNumberLabel && left.itemNumberLabel === right.itemNumberLabel
  )
}

function mergeEntryDraft(into: EntryDraft, from: EntryDraft): void {
  if (!into.itemId && from.itemId) {
    into.itemId = from.itemId
    into.itemNumberLabel = from.itemNumberLabel
    into.canOpenDrawer = from.canOpenDrawer
  }
  if (!into.realItem && from.realItem) into.realItem = from.realItem
  if (from.titlePriority < into.titlePriority) {
    into.title = from.title
    into.titlePriority = from.titlePriority
  }
  for (const line of from.lines) {
    const key = lineKey(line)
    if (into.lineKeys.has(key)) continue
    into.lineKeys.add(key)
    into.lines.push(line)
  }
}

function deriveContext(input: BotCardDelegationInput): DelegationContext {
  const locale = normalizeBotCardLocale(input.locale)
  const bots = Array.isArray(input.snapshot.bots) ? input.snapshot.bots : []
  const items = Array.isArray(input.snapshot.items) ? input.snapshot.items : []
  const itemsByKey = new Map<string, TaskFlowItem>()
  for (const item of items) itemsByKey.set(itemCompositeKey(item, bots), item)
  const senderInBots = bots.some((bot) => bot === input.senderBot || sameId(bot.id, input.senderBot.id))
  const originBots = senderInBots ? bots : [input.senderBot, ...bots]
  return {
    senderBot: input.senderBot,
    snapshot: input.snapshot,
    bots,
    items,
    itemsByKey,
    originBots,
    locale,
    strings: getPanelStrings(locale),
    ordinalIndex: buildWorkerOrdinalIndex(input.snapshot),
    cards: buildHandoffCards(input.snapshot)
  }
}

function itemWorkerCountFor(
  item: TaskFlowItem | null,
  lines: readonly BotDelegationLiveLine[]
): number | null {
  const ids = new Set<string>()
  const add = (value: unknown): void => {
    if (typeof value !== 'string') return
    const key = value.trim().toLowerCase()
    if (key && !key.startsWith('session:')) ids.add(key)
  }
  for (const raw of item?.linkedDispatches ?? []) add(raw)
  for (const raw of Object.keys(item?.usage?.dispatches ?? {})) add(raw)
  for (const session of item?.usage?.delegatedSessions ?? []) {
    for (const raw of session.workerDispatchIds ?? []) add(raw)
  }
  if (ids.size > 0) return ids.size
  const active = lines.filter((line) => line.liveTone === 'worker').length
  return active > 0 ? active : null
}

function entryElapsedFields(
  realItem: TaskFlowItem | null,
  lines: readonly BotDelegationLiveLine[],
  nowMs: number,
  strings: ReturnType<typeof getPanelStrings>
): {
  effective: ItemEffectiveTime | undefined
  elapsedLabel: string | null
  elapsedTitle: string | null
  workerCount: number | null
} {
  const effective = itemEffectiveTime(realItem, nowMs)
  const workerCount = itemWorkerCountFor(realItem, lines)
  if (!effective) {
    return { effective: undefined, elapsedLabel: null, elapsedTitle: null, workerCount }
  }
  const since = formatBrasiliaHourMinute(effective.startedAtMs)
  return {
    effective,
    elapsedLabel: formatDurationCoarse(effective.elapsedMs),
    elapsedTitle: strings.botCardDelegationEntryElapsedTitle(since, workerCount ?? 0),
    workerCount
  }
}

export function deriveBotActiveDelegations(
  input: BotCardDelegationInput
): BotActiveDelegationSummary {
  const fallbackStrings = getPanelStrings(normalizeBotCardLocale(input?.locale))
  const empty = (): BotActiveDelegationSummary => ({
    hasActiveDelegation: false,
    targets: [],
    visibleTargets: [],
    overflowTargetCount: 0,
    entries: [],
    bannerPrefixText: fallbackStrings.botCardDelegationBannerPrefix,
    pillAriaLabel: '',
    pillMultipleText: fallbackStrings.botCardDelegationPillMultiple(0),
    delegationCount: 0,
    pillDelegationCountText: null,
    pillLiveShortText: fallbackStrings.botCardDelegationPillChatShort,
    pillLiveTone: 'chat',
    totalElapsedLabel: null,
    totalElapsedTitle: null,
    totalStartedAtMs: null,
    totalElapsedMs: null,
    totalElapsedLive: false,
    totalWorkerCount: null
  })
  if (!input || !input.senderBot || !input.snapshot) return empty()
  const ctx = deriveContext(input)
  const resolved = new Map<string, BotCardActivity>()
  const activityFor = (bot: BotNode): BotCardActivity => {
    const provided = activityFromSource(input.activitiesByBotId, bot.id)
    if (provided) return provided
    const cached = resolved.get(bot.id)
    if (cached) return cached
    const derived = deriveBotCardActivity({
      bot,
      workers: bot.activeWorkers,
      bots: input.snapshot.bots,
      nowMs: input.nowMs,
      locale: ctx.locale
    })
    resolved.set(bot.id, derived)
    return derived
  }

  const targets: BotDelegationTargetSummary[] = []
  const entriesByKey = new Map<string, EntryDraft>()

  for (const targetBot of ctx.bots) {
    if (!targetBot || targetBot === ctx.senderBot) continue
    if (sameId(targetBot.id, ctx.senderBot.id)) continue
    const targetActivity = activityFor(targetBot)
    if (targetActivity.activeWorkers.length === 0 && !targetActivity.nonHomeChatActive) continue

    const combined = new Map<string, DelegationSignal>()
    const allSignals = [
      ...chatSignalsForTarget(ctx, targetBot, targetActivity),
      ...cardSignalsForTarget(ctx, targetBot, targetActivity),
      ...assignedItemSignalsForTarget(ctx, targetBot),
      ...workerItemSignalsForTarget(ctx, targetBot, targetActivity)
    ]
    for (const signal of allSignals) {
      const key = signalKey(signal)
      const existing = combined.get(key)
      combined.set(key, existing ? mergeSignal(existing, signal) : signal)
    }
    if (combined.size === 0) continue

    const targetSummary = summarizeTarget(targetBot, targetActivity, ctx.strings)
    targets.push(targetSummary)

    const resolved: Array<{ key: string; draft: EntryDraft }> = []
    for (const [key, signal] of combined) {
      const lines = buildTargetLines(
        ctx,
        targetBot,
        targetActivity,
        signal.realItem,
        signal.preferLinkedChat
      )
      const draft = makeEntryDraft(signal, lines)
      const duplicate = resolved.find((entry) => draftsShareExecution(entry.draft, draft))
      if (duplicate) mergeEntryDraft(duplicate.draft, draft)
      else resolved.push({ key, draft })
    }
    for (const { key, draft } of resolved) {
      const entryKey = draft.itemId ? `item:${draft.itemId}` : key
      const existing = entriesByKey.get(entryKey)
      if (!existing) {
        entriesByKey.set(entryKey, draft)
        continue
      }
      mergeEntryDraft(existing, draft)
    }
  }

  if (targets.length === 0) return empty()
  const sortedTargets = targets.slice().sort(compareTargets)
  const visibleTargets = sortedTargets.slice(0, MAX_VISIBLE_DELEGATION_TARGETS)
  let totalElapsedMs: number | null = null
  let totalStartedAtMs: number | null = null
  let totalElapsedLive = false
  let totalWorkerCount = 0
  const entries: BotDelegationDropdownEntry[] = [...entriesByKey.values()].map((draft) => {
    const elapsed = entryElapsedFields(draft.realItem, draft.lines, input.nowMs, ctx.strings)
    if (elapsed.workerCount !== null) totalWorkerCount += elapsed.workerCount
    if (elapsed.effective) {
      totalElapsedMs =
        totalElapsedMs === null ? elapsed.effective.elapsedMs : Math.max(totalElapsedMs, elapsed.effective.elapsedMs)
      totalStartedAtMs =
        totalStartedAtMs === null
          ? elapsed.effective.startedAtMs
          : Math.min(totalStartedAtMs, elapsed.effective.startedAtMs)
      totalElapsedLive = totalElapsedLive || elapsed.effective.running
    }
    return {
      itemId: draft.itemId,
      itemNumberLabel: draft.itemNumberLabel,
      title: draft.title,
      canOpenDrawer: draft.canOpenDrawer,
      targetLines: draft.lines,
      elapsedLabel: elapsed.elapsedLabel,
      elapsedTitle: elapsed.elapsedTitle,
      elapsedStartAtMs: elapsed.effective ? elapsed.effective.startedAtMs : null,
      elapsedMs: elapsed.effective ? elapsed.effective.elapsedMs : null,
      elapsedLive: elapsed.effective ? elapsed.effective.running : false,
      workerCount: elapsed.workerCount
    }
  })
  const totalActiveWorkers = sortedTargets.reduce(
    (sum, target) => sum + target.activeWorkerCount,
    0
  )
  const pillLiveTone: BotDelegationLiveTone = totalActiveWorkers > 0 ? 'worker' : 'chat'
  const pillLiveShortText =
    pillLiveTone === 'worker'
      ? ctx.strings.botCardDelegationPillWorkerShort(totalActiveWorkers)
      : ctx.strings.botCardDelegationPillChatShort
  const pillMultipleText = ctx.strings.botCardDelegationPillMultiple(sortedTargets.length)
  const delegationCount = entries.length
  const pillDelegationCountText =
    delegationCount >= 2 ? ctx.strings.botCardDelegationCountShort(delegationCount) : null
  const ariaSummary = sortedTargets
    .map((target) => `${target.botName} (${target.livePillText})`)
    .join(' · ')
  const pillAriaLabel = ctx.strings.botCardDelegationPillAria(
    pillDelegationCountText ? `${ariaSummary} · ${pillDelegationCountText}` : ariaSummary
  )
  const resolvedWorkerCount =
    totalWorkerCount > 0 ? totalWorkerCount : totalActiveWorkers > 0 ? totalActiveWorkers : null
  const totalElapsedLabel = totalElapsedMs !== null ? formatDurationCoarse(totalElapsedMs) : null
  const totalElapsedTitle =
    totalElapsedMs !== null && totalStartedAtMs !== null
      ? ctx.strings.botCardDelegationElapsedTitle(
          formatBrasiliaHourMinute(totalStartedAtMs),
          resolvedWorkerCount ?? 0
        )
      : null
  return {
    hasActiveDelegation: true,
    targets: sortedTargets,
    visibleTargets,
    overflowTargetCount: Math.max(0, sortedTargets.length - visibleTargets.length),
    entries,
    bannerPrefixText: ctx.strings.botCardDelegationBannerPrefix,
    pillAriaLabel,
    pillMultipleText,
    delegationCount,
    pillDelegationCountText,
    pillLiveShortText,
    pillLiveTone,
    totalElapsedLabel,
    totalElapsedTitle,
    totalStartedAtMs,
    totalElapsedMs,
    totalElapsedLive,
    totalWorkerCount: resolvedWorkerCount
  }
}
