// Funções puras de visualização dos bots: filtros de estado ("Todos", "Trabalhando",
// "Aguardando revisão", "Não ociosos") e ordenação/persistência segura para drag-and-drop.
import type {
  BotNode,
  TaskFlowItem,
  WorkerAttentionKind,
  WorkerExecution
} from '../types'

export type BotStateFilter = 'all' | 'working' | 'waiting-review' | 'non-idle'
export type BotOrderMode = 'activity' | 'manual'

export const IDLE_NEXT_STEP_LABEL = 'Aguardando novo trabalho'
export const BOT_ORDER_STORAGE_KEY = 'team-flow-cockpit:bot-order:v1'
export const DEFAULT_BOT_ORDER_MODE: BotOrderMode = 'activity'

export function normalizeBotOrderMode(value: unknown): BotOrderMode {
  return value === 'manual' ? 'manual' : 'activity'
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
}

interface StoredBotOrderV1 {
  version: 1
  order: string[]
  mode?: BotOrderMode
}

interface StoredBotOrderState {
  order: string[]
  mode: BotOrderMode
}

export function openItemsForBot(botId: string, items: readonly TaskFlowItem[]): TaskFlowItem[] {
  return items.filter((item) => item.ownerBotId === botId && item.status !== 'done')
}

export function isBotWorking(bot: BotNode): boolean {
  if (bot.liveState === 'blocked') return false
  if (bot.liveState === 'working') return true
  return bot.activeWorkers.some(
    (worker) => worker.state === 'working' && !worker.permissionBlocked
  )
}

export type BotVisualTone = 'work' | 'wait' | 'needs' | 'blocked' | 'idle'
export type BotVisualDotClass =
  | 'st-work'
  | 'st-rev'
  | 'st-wait'
  | 'st-needs'
  | 'st-error'
  | 'st-idle'
export type BotVisualKey =
  | 'active'
  | 'reviewing'
  | 'waiting'
  | 'needs'
  | 'blocked'
  | 'paused'
  | 'inactive'
  | 'idle'

export interface BotVisualState {
  key: BotVisualKey
  tone: BotVisualTone
  dotClass: BotVisualDotClass
  stateLabel: string
  isExecuting: boolean
  isActive: boolean
  isIdle: boolean
  isInactive: boolean
  collapseChartByDefault: boolean
}

export interface ResolveBotVisualStateOptions {
  items?: readonly TaskFlowItem[]
  attentionKinds?: ReadonlySet<WorkerAttentionKind>
  lastActivityAtMs?: number
  now?: number
  inactiveHours?: number
}

/** Fonte de verdade única do estado visual do bot: bolinha, borda, rótulo e gráfico recolhido. */
export function resolveBotVisualState(
  bot: BotNode,
  options: ResolveBotVisualStateOptions = {}
): BotVisualState {
  const items = options.items ?? []
  const open = items.length > 0 ? openItemsForBot(bot.id, items) : []
  const attentionKinds =
    options.attentionKinds ??
    new Set(
      bot.activeWorkers
        .map((worker) => worker.attentionKind)
        .filter(
          (kind): kind is WorkerAttentionKind =>
            kind === 'permission' || kind === 'credit' || kind === 'error'
        )
    )
  const executing = isBotWorking(bot)
  const hasActiveWorker = bot.activeWorkers.length > 0
  const isIdle = !executing && !hasActiveWorker
  const now =
    typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now()
  const lastAt = options.lastActivityAtMs
  const inactiveHours =
    typeof options.inactiveHours === 'number' && options.inactiveHours > 0
      ? options.inactiveHours
      : 12
  const hasLast = typeof lastAt === 'number' && Number.isFinite(lastAt) && lastAt > 0
  const stale = hasLast && (now - (lastAt as number)) / 3_600_000 >= inactiveHours
  const blocked =
    bot.liveState === 'blocked' ||
    attentionKinds.size > 0 ||
    open.some((item) => item.status === 'blocked')
  const needs = bot.needsYouCount > 0 || bot.liveState === 'needs-you'

  let key: BotVisualKey
  let tone: BotVisualTone
  let dotClass: BotVisualDotClass
  let stateLabel: string
  if (blocked) {
    key = 'blocked'
    tone = 'blocked'
    dotClass = 'st-error'
    stateLabel = 'Bloqueado'
  } else if (needs) {
    key = 'needs'
    tone = 'needs'
    dotClass = 'st-needs'
    stateLabel = 'Needs you'
  } else if (bot.paused === true) {
    key = 'paused'
    tone = 'idle'
    dotClass = 'st-idle'
    stateLabel = 'Pausado'
  } else if (executing) {
    key = 'active'
    tone = 'work'
    dotClass = 'st-work'
    stateLabel = 'Ativo'
  } else if (isIdle && stale) {
    key = 'inactive'
    tone = 'idle'
    dotClass = 'st-idle'
    stateLabel = 'Inativa'
  } else if (bot.liveState === 'reviewing') {
    key = 'reviewing'
    tone = 'work'
    dotClass = 'st-rev'
    stateLabel = 'Revisando'
  } else if (bot.liveState === 'waiting' || open.some((item) => item.status === 'waiting')) {
    key = 'waiting'
    tone = 'wait'
    dotClass = 'st-wait'
    stateLabel = 'Aguardando'
  } else if (isIdle) {
    key = 'idle'
    tone = 'idle'
    dotClass = 'st-idle'
    stateLabel = 'Ocioso'
  } else {
    const hasWaitingWorker = bot.activeWorkers.some((worker) => worker.state === 'waiting')
    if (hasWaitingWorker) {
      key = 'waiting'
      tone = 'wait'
      dotClass = 'st-wait'
      stateLabel = 'Aguardando'
    } else {
      key = 'idle'
      tone = 'idle'
      dotClass = 'st-idle'
      stateLabel = 'Ocioso'
    }
  }

  return {
    key,
    tone,
    dotClass,
    stateLabel,
    isExecuting: executing,
    isActive: !isIdle,
    isIdle,
    isInactive: key === 'inactive',
    collapseChartByDefault: isIdle
  }
}

export function isBotWaitingReview(bot: BotNode, items: readonly TaskFlowItem[]): boolean {
  if (bot.liveState === 'reviewing') return true
  if (
    bot.activeWorkers.some(
      (worker) =>
        String(worker.state) === 'permission' ||
        Boolean(worker.permissionBlocked) ||
        worker.attentionKind === 'permission' ||
        (worker.attentionCategories ?? []).some(
          (category) => category.toLowerCase().includes('permission')
        )
    )
  ) {
    return true
  }
  return openItemsForBot(bot.id, items).some((item) => item.status === 'reviewing')
}

const NON_IDLE_ITEM_STATUSES = new Set<TaskFlowItem['status']>([
  'in-progress',
  'reviewing',
  'waiting',
  'blocked',
  'needs-you'
])

export function isBotNonIdle(bot: BotNode, items: readonly TaskFlowItem[]): boolean {
  if (bot.liveState !== 'idle') return true
  if (bot.needsYouCount > 0) return true
  if (isBotWorking(bot) || isBotWaitingReview(bot, items)) return true
  if (bot.activeWorkers.length > 0) return true
  const open = openItemsForBot(bot.id, items)
  return open.some((item) => NON_IDLE_ITEM_STATUSES.has(item.status))
}

export function matchesBotStateFilter(
  bot: BotNode,
  items: readonly TaskFlowItem[],
  filter: BotStateFilter
): boolean {
  switch (filter) {
    case 'all':
      return true
    case 'working':
      return isBotWorking(bot)
    case 'waiting-review':
      return isBotWaitingReview(bot, items)
    case 'non-idle':
      return isBotNonIdle(bot, items)
  }
}

export function filterBotsByState(
  bots: readonly BotNode[],
  items: readonly TaskFlowItem[],
  filter: BotStateFilter
): BotNode[] {
  if (filter === 'all') return [...bots]
  return bots.filter((bot) => matchesBotStateFilter(bot, items, filter))
}

export function countBotStateFilters(
  bots: readonly BotNode[],
  items: readonly TaskFlowItem[]
): Record<BotStateFilter, number> {
  return {
    all: bots.length,
    working: bots.filter((bot) => matchesBotStateFilter(bot, items, 'working')).length,
    'waiting-review': bots.filter((bot) => matchesBotStateFilter(bot, items, 'waiting-review')).length,
    'non-idle': bots.filter((bot) => matchesBotStateFilter(bot, items, 'non-idle')).length
  }
}

export function normalizeBotOrderIds(ids: readonly unknown[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const entry of ids) {
    if (typeof entry !== 'string') continue
    const id = entry.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    result.push(id)
  }
  return result
}

/**
 * Aplica a ordem persistida aos bots atuais:
 * - Bots existentes na ordem salva mantêm a posição customizada;
 * - Bots removidos do snapshot são ignorados sem quebrar a lista;
 * - Bots novos surgem ao final na ordem padrão do snapshot.
 */
export function applyBotOrder<T extends { id: string }>(
  bots: readonly T[],
  savedOrder: readonly string[]
): T[] {
  const order = normalizeBotOrderIds(savedOrder)
  if (order.length === 0) return [...bots]

  const byId = new Map<string, T>()
  for (const bot of bots) byId.set(bot.id, bot)

  const used = new Set<string>()
  const result: T[] = []
  for (const id of order) {
    const bot = byId.get(id)
    if (!bot || used.has(id)) continue
    used.add(id)
    result.push(bot)
  }
  for (const bot of bots) {
    if (!used.has(bot.id)) {
      used.add(bot.id)
      result.push(bot)
    }
  }
  return result
}

export function hasCustomBotOrder<T extends { id: string }>(
  bots: readonly T[],
  savedOrder: readonly string[]
): boolean {
  if (savedOrder.length === 0 || bots.length <= 1) return false
  const ordered = applyBotOrder(bots, savedOrder)
  return ordered.some((bot, index) => bot.id !== bots[index]?.id)
}

function maxTimestamp(values: readonly (number | undefined)[]): number {
  let latest = 0
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value) && value > latest) latest = value
  }
  return latest
}

function workerActivityAtMs(worker: WorkerExecution): number {
  return maxTimestamp([
    worker.lastOutputAtMs,
    worker.stateStartedAtMs,
    worker.startedAtMs,
    worker.usage?.dispatchedAtMs,
    worker.usage?.completedAtMs,
    ...(worker.toolLog?.entries ?? []).map((entry) => entry.timestampMs)
  ])
}

function roundSeriesActivityAtMs(series: { rounds?: { atMs?: number }[] } | undefined): number {
  return maxTimestamp((series?.rounds ?? []).map((round) => round.atMs))
}

function botChatActivityAtMs(bot: BotNode): number {
  return maxTimestamp([
    bot.lastActivityAtMs,
    bot.latestChat?.lastActivityAtMs,
    bot.telemetryChat?.lastActivityAtMs,
    bot.chatLastActivityAtMs,
    roundSeriesActivityAtMs(bot.chatRounds)
  ])
}

function isExecutingWorker(worker: WorkerExecution): boolean {
  return worker.state === 'working' && !worker.permissionBlocked
}

function isBotExecutingNow(bot: BotNode): boolean {
  return bot.liveState === 'working' || bot.activeWorkers.some(isExecutingWorker)
}

function latestBotActivityAtMs(bot: BotNode, items: readonly TaskFlowItem[]): number {
  let latest = botChatActivityAtMs(bot)
  for (const worker of bot.activeWorkers) latest = Math.max(latest, workerActivityAtMs(worker))
  for (const item of items) {
    if (item.ownerBotId !== bot.id || item.status === 'done') continue
    latest = Math.max(latest, maxTimestamp([item.updatedAtMs, item.createdAtMs]))
  }
  return latest
}

function needsYouCountForBot(bot: BotNode, items: readonly TaskFlowItem[]): number {
  let count = 0
  for (const item of items) {
    if (item.ownerBotId === bot.id && item.status === 'needs-you') count += 1
  }
  return Math.max(bot.needsYouCount, count)
}

interface BotActivityRank {
  bot: BotNode
  level: 1 | 2 | 3 | 4
  manualPosition: number
  needsYou: number
  activityAtMs: number
}

function manualOrderPositions(savedOrder: readonly string[]): Map<string, number> {
  const positions = new Map<string, number>()
  normalizeBotOrderIds(savedOrder).forEach((id, index) => positions.set(id, index))
  return positions
}

function compareBotIdentity(a: BotNode, b: BotNode): number {
  const nameA = a.name.trim().toLowerCase()
  const nameB = b.name.trim().toLowerCase()
  if (nameA !== nameB) return nameA < nameB ? -1 : 1
  if (a.name !== b.name) return a.name < b.name ? -1 : 1
  if (a.id !== b.id) return a.id < b.id ? -1 : 1
  return 0
}

function compareBotTieBreak(a: BotActivityRank, b: BotActivityRank): number {
  if (a.manualPosition !== b.manualPosition) {
    return a.manualPosition < b.manualPosition ? -1 : 1
  }
  return compareBotIdentity(a.bot, b.bot)
}

/**
 * Ordenação dinâmica em 4 níveis (sem mutar a entrada):
 * 1. Em execução agora (ordem estável: posição manual salva e depois nome/id,
 *    sem usar timestamps de atividade para evitar ping-pong entre bots ativos);
 * 2. Aguardando você (maior quantidade, depois atividade mais recente);
 * 3. Recém-ativos (atividade mais recente primeiro);
 * 4. Ociosos (atividade mais recente primeiro).
 * Empates preservam a posição da ordem manual salva e, sem ela, usam nome/id.
 */
export function sortBotsByActivity(
  bots: readonly BotNode[],
  items: readonly TaskFlowItem[],
  savedOrder: readonly string[] = []
): BotNode[] {
  const manualPositions = manualOrderPositions(savedOrder)
  const ranked: BotActivityRank[] = bots.map((bot) => {
    const needsYou = needsYouCountForBot(bot, items)
    const level: BotActivityRank['level'] = isBotExecutingNow(bot)
      ? 1
      : needsYou > 0
        ? 2
        : isBotNonIdle(bot, items)
          ? 3
          : 4
    return {
      bot,
      level,
      manualPosition: manualPositions.get(bot.id) ?? Number.POSITIVE_INFINITY,
      needsYou,
      activityAtMs: level === 1 ? 0 : latestBotActivityAtMs(bot, items)
    }
  })
  ranked.sort((a, b) => {
    if (a.level !== b.level) return a.level - b.level
    if (a.level >= 2) {
      if (a.level === 2 && b.needsYou !== a.needsYou) return b.needsYou - a.needsYou
      if (b.activityAtMs !== a.activityAtMs) return b.activityAtMs - a.activityAtMs
    }
    return compareBotTieBreak(a, b)
  })
  return ranked.map((entry) => entry.bot)
}

/**
 * Ordem exibida no grid: `manual` usa a ordem persistida; `activity` usa a
 * ordenação dinâmica e, quando há IDs congelados (hover no grid), preserva a
 * ordem visual atual enquanto os conteúdos continuam vindo do snapshot novo.
 */
export function resolveDisplayedBots(
  bots: readonly BotNode[],
  items: readonly TaskFlowItem[],
  savedOrder: readonly string[],
  mode: BotOrderMode,
  frozenIds: readonly string[] | null = null
): BotNode[] {
  if (normalizeBotOrderMode(mode) === 'manual') return applyBotOrder(bots, savedOrder)
  const sorted = sortBotsByActivity(bots, items, savedOrder)
  if (!frozenIds || frozenIds.length === 0) return sorted
  const byId = new Map<string, BotNode>()
  for (const bot of sorted) byId.set(bot.id, bot)
  const result: BotNode[] = []
  const used = new Set<string>()
  for (const raw of frozenIds) {
    if (typeof raw !== 'string') continue
    const id = raw.trim()
    if (!id || used.has(id)) continue
    const bot = byId.get(id)
    if (!bot) continue
    used.add(id)
    result.push(bot)
  }
  for (const bot of sorted) {
    if (!used.has(bot.id)) {
      used.add(bot.id)
      result.push(bot)
    }
  }
  return result
}

export function shouldShowResetBotOrder(
  mode: BotOrderMode,
  bots: readonly { id: string }[],
  savedOrder: readonly string[]
): boolean {
  return normalizeBotOrderMode(mode) === 'manual' && hasCustomBotOrder(bots, savedOrder)
}

export function resolveDropSide(
  orderedIds: readonly string[],
  draggedId: string,
  targetId: string
): 'before' | 'after' | null {
  if (!draggedId || !targetId || draggedId === targetId) return null
  const fromIndex = orderedIds.indexOf(draggedId)
  const toIndex = orderedIds.indexOf(targetId)
  if (fromIndex === -1 || toIndex === -1) return null
  return fromIndex < toIndex ? 'after' : 'before'
}

export function reorderBotIds(
  orderedIds: readonly string[],
  draggedId: string,
  targetId: string,
  placement: 'auto' | 'before' | 'after' = 'auto'
): string[] {
  const normalized = normalizeBotOrderIds(orderedIds)
  if (!draggedId || !targetId || draggedId === targetId) return normalized
  const fromIndex = normalized.indexOf(draggedId)
  const toIndex = normalized.indexOf(targetId)
  if (fromIndex === -1 || toIndex === -1) return normalized

  const side =
    placement === 'auto' ? (fromIndex < toIndex ? 'after' : 'before') : placement
  const next = normalized.filter((id) => id !== draggedId)
  const targetIndex = next.indexOf(targetId)
  if (targetIndex === -1) return normalized

  const insertAt = side === 'after' ? targetIndex + 1 : targetIndex
  next.splice(insertAt, 0, draggedId)
  return next
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis === 'undefined') return null
    const candidate = (globalThis as { localStorage?: StorageLike }).localStorage
    if (!candidate || typeof candidate.getItem !== 'function' || typeof candidate.setItem !== 'function') {
      return null
    }
    return candidate
  } catch {
    return null
  }
}

function readStoredBotOrderState(storage: StorageLike | null): StoredBotOrderState {
  const fallback: StoredBotOrderState = { order: [], mode: DEFAULT_BOT_ORDER_MODE }
  if (!storage) return fallback
  try {
    const raw = storage.getItem(BOT_ORDER_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<StoredBotOrderV1> | null
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.order)
    ) {
      return fallback
    }
    return {
      order: normalizeBotOrderIds(parsed.order),
      mode: normalizeBotOrderMode(parsed.mode)
    }
  } catch {
    return fallback
  }
}

function writeStoredBotOrderState(
  target: StorageLike,
  order: readonly string[],
  mode: BotOrderMode
): boolean {
  try {
    const payload: StoredBotOrderV1 = {
      version: 1,
      order: normalizeBotOrderIds(order),
      mode: normalizeBotOrderMode(mode)
    }
    target.setItem(BOT_ORDER_STORAGE_KEY, JSON.stringify(payload))
    return true
  } catch {
    return false
  }
}

export function loadSavedBotOrder(storage?: StorageLike | null): string[] {
  const target = storage === undefined ? defaultStorage() : storage
  return readStoredBotOrderState(target).order
}

export function loadSavedBotMode(storage?: StorageLike | null): BotOrderMode {
  const target = storage === undefined ? defaultStorage() : storage
  return readStoredBotOrderState(target).mode
}

export function saveBotOrder(
  order: readonly string[],
  storage?: StorageLike | null,
  mode?: BotOrderMode
): boolean {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return false
  const existing = readStoredBotOrderState(target)
  return writeStoredBotOrderState(
    target,
    order,
    mode === undefined ? existing.mode : normalizeBotOrderMode(mode)
  )
}

export function saveBotOrderMode(mode: BotOrderMode, storage?: StorageLike | null): boolean {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return false
  const existing = readStoredBotOrderState(target)
  return writeStoredBotOrderState(target, existing.order, mode)
}

export function clearSavedBotOrder(storage?: StorageLike | null): boolean {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return false
  const existing = readStoredBotOrderState(target)
  return writeStoredBotOrderState(target, [], existing.mode)
}
