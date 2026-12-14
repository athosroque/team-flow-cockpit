// Funções puras de visualização dos bots: filtros de estado ("Todos", "Trabalhando",
// "Aguardando revisão", "Não ociosos") e ordenação/persistência segura para drag-and-drop.
import type { BotNode, TaskFlowItem } from '../types'

export type BotStateFilter = 'all' | 'working' | 'waiting-review' | 'non-idle'

export const IDLE_NEXT_STEP_LABEL = 'Aguardando novo trabalho'
export const BOT_ORDER_STORAGE_KEY = 'team-flow-cockpit:bot-order:v1'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
}

interface StoredBotOrderV1 {
  version: 1
  order: string[]
}

export function openItemsForBot(botId: string, items: readonly TaskFlowItem[]): TaskFlowItem[] {
  return items.filter((item) => item.ownerBotId === botId && item.status !== 'done')
}

export function isBotWorking(bot: BotNode): boolean {
  if (bot.liveState === 'blocked') return false
  if (bot.liveState === 'working') return true
  return bot.activeWorkers.some(
    (worker) =>
      worker.state === 'working' ||
      Boolean(worker.permissionBlocked) ||
      (worker.kind === 'session' && worker.state !== 'succeeded' && worker.state !== 'failed')
  )
}

export function isBotWaitingReview(bot: BotNode, items: readonly TaskFlowItem[]): boolean {
  if (
    bot.liveState === 'reviewing' ||
    bot.liveState === 'waiting' ||
    bot.liveState === 'needs-you'
  ) {
    return true
  }
  if (bot.needsYouCount > 0) return true
  if (
    bot.activeWorkers.some(
      (worker) =>
        worker.state === 'waiting' ||
        Boolean(worker.permissionBlocked) ||
        (worker.attentionCategories ?? []).some((category) => category.toLowerCase() === 'permission')
    )
  ) {
    return true
  }
  return openItemsForBot(bot.id, items).some(
    (item) =>
      item.status === 'reviewing' ||
      item.status === 'waiting' ||
      item.status === 'needs-you' ||
      item.status === 'blocked'
  )
}

export function isBotNonIdle(bot: BotNode, items: readonly TaskFlowItem[]): boolean {
  if (bot.liveState !== 'idle') return true
  if (bot.needsYouCount > 0 || bot.openItemsCount > 0) return true
  if (isBotWorking(bot) || isBotWaitingReview(bot, items)) return true
  const open = openItemsForBot(bot.id, items)
  return open.some((item) => {
    const next = item.nextStepLabel.trim()
    return next !== IDLE_NEXT_STEP_LABEL
  })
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

export function loadSavedBotOrder(storage?: StorageLike | null): string[] {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return []
  try {
    const raw = target.getItem(BOT_ORDER_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Partial<StoredBotOrderV1> | null
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1 || !Array.isArray(parsed.order)) {
      return []
    }
    return normalizeBotOrderIds(parsed.order)
  } catch {
    return []
  }
}

export function saveBotOrder(order: readonly string[], storage?: StorageLike | null): boolean {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return false
  try {
    const payload: StoredBotOrderV1 = {
      version: 1,
      order: normalizeBotOrderIds(order)
    }
    target.setItem(BOT_ORDER_STORAGE_KEY, JSON.stringify(payload))
    return true
  } catch {
    return false
  }
}

export function clearSavedBotOrder(storage?: StorageLike | null): boolean {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return false
  try {
    if (typeof target.removeItem === 'function') {
      target.removeItem(BOT_ORDER_STORAGE_KEY)
    } else {
      target.setItem(BOT_ORDER_STORAGE_KEY, JSON.stringify({ version: 1, order: [] }))
    }
    return true
  } catch {
    return false
  }
}
