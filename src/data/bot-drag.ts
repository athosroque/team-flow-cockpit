// Controle browser-safe do drag-and-drop dos cards de bot: o card só fica `draggable`
// quando o gesto começa no grip `⋮⋮`; texto comum permanece selecionável sem iniciar arraste.

export const BOT_CARD_DRAG_SELECTOR = '.bot-card[data-bot-card]'
export const BOT_DRAG_GRIP_SELECTOR = '.bot-drag-handle'

export interface BotDragCardLike {
  draggable: boolean
  dataset?: { botCard?: string }
}

export interface BotDragArmState {
  card: BotDragCardLike | null
  botId: string | null
}

interface ClosestLike {
  closest(selector: string): unknown
}

export function emptyBotDragArmState(): BotDragArmState {
  return { card: null, botId: null }
}

function asClosest(value: unknown): ClosestLike | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as { closest?: unknown }
  return typeof candidate.closest === 'function' ? (value as ClosestLike) : null
}

function asCard(value: unknown): BotDragCardLike | null {
  if (!value || typeof value !== 'object') return null
  return value as BotDragCardLike
}

/**
 * Habilita `draggable` apenas quando o alvo do pointerdown/mousedown é o grip do card.
 * Em modo bloqueado (ex.: ordenação por atividade), mantém todos os cards desarmados.
 */
export function armBotCardFromTarget(target: unknown, blocked = false): BotDragArmState {
  const targetClosest = asClosest(target)
  if (blocked) {
    const plainCard = asCard(targetClosest?.closest(BOT_CARD_DRAG_SELECTOR) ?? null)
    if (plainCard) plainCard.draggable = false
    return emptyBotDragArmState()
  }
  const grip = targetClosest?.closest(BOT_DRAG_GRIP_SELECTOR) ?? null
  const gripClosest = asClosest(grip)
  const card = asCard(gripClosest?.closest(BOT_CARD_DRAG_SELECTOR) ?? null)
  if (!grip || !card) {
    const plainCard = asCard(targetClosest?.closest(BOT_CARD_DRAG_SELECTOR) ?? null)
    if (plainCard) plainCard.draggable = false
    return emptyBotDragArmState()
  }
  card.draggable = true
  return { card, botId: card.dataset?.botCard ?? null }
}

/** Restaura `draggable = false` em todos os cards e limpa o estado armado. */
export function resetBotDragArmState(
  cards: ArrayLike<BotDragCardLike> | null | undefined,
  state: BotDragArmState
): BotDragArmState {
  if (state.card) state.card.draggable = false
  if (cards) {
    for (let index = 0; index < cards.length; index += 1) {
      const card = cards[index]
      if (card) card.draggable = false
    }
  }
  return emptyBotDragArmState()
}

/** `dragstart` só é aceito no card que foi armado pelo grip e com `draggable === true`. */
export function canStartBotDrag(
  card: BotDragCardLike | null | undefined,
  state: BotDragArmState,
  botId: string,
  blocked = false
): boolean {
  if (!card || !botId || blocked) return false
  if (state.card !== card || state.botId !== botId) return false
  return card.draggable === true
}
