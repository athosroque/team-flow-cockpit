// Testes do drag-and-drop restrito ao grip `⋮⋮`: texto comum não habilita o card,
// o grip arma/desarma o card e a reordenação persistida continua intacta.
import { assert, test } from 'orca/testing'
import {
  armBotCardFromTarget,
  canStartBotDrag,
  emptyBotDragArmState,
  resetBotDragArmState,
  type BotDragCardLike
} from './bot-drag'
import { loadSavedBotOrder, reorderBotIds, resolveDropSide, saveBotOrder, type StorageLike } from './bot-view'

interface FakeCard extends BotDragCardLike {
  dataset: { botCard: string }
}

function makeCard(id: string): FakeCard {
  return { draggable: false, dataset: { botCard: id } }
}

function makeTarget(card: FakeCard, onGrip: boolean): unknown {
  const grip = {
    closest(selector: string) {
      return selector === '.bot-card[data-bot-card]' ? card : null
    }
  }
  return {
    closest(selector: string) {
      if (selector === '.bot-drag-handle') return onGrip ? grip : null
      if (selector === '.bot-card[data-bot-card]') return card
      return null
    }
  }
}

function makeStorage(): StorageLike {
  const data = new Map<string, string>()
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
    removeItem: (key) => {
      data.delete(key)
    }
  }
}

test('pointerdown/mousedown em texto comum do card mantém draggable === false', () => {
  const card = makeCard('bot-a')
  let state = emptyBotDragArmState()
  for (const onGrip of [false, false]) {
    state = resetBotDragArmState([card], state)
    state = armBotCardFromTarget(makeTarget(card, onGrip))
    assert.equal(card.draggable, false)
    assert.equal(state.card, null)
    assert.equal(canStartBotDrag(card, state, 'bot-a'), false)
  }
})

test('pointerdown/mousedown no grip habilita draggable = true e mouseup/pointerup/pointercancel/dragend restauram false', () => {
  const card = makeCard('bot-a')
  const other = makeCard('bot-b')
  for (const release of ['mouseup', 'pointerup', 'pointercancel', 'dragend']) {
    let state = emptyBotDragArmState()
    state = resetBotDragArmState([card, other], state)
    state = armBotCardFromTarget(makeTarget(card, true))
    assert.equal(card.draggable, true, `${release}: grip deveria armar o card`)
    assert.equal(state.botId, 'bot-a')
    assert.equal(canStartBotDrag(card, state, 'bot-a'), true)
    assert.equal(canStartBotDrag(other, state, 'bot-b'), false)
    state = resetBotDragArmState([card, other], state)
    assert.equal(card.draggable, false, `${release}: reset deveria desarmar o card`)
    assert.equal(state.card, null)
    assert.equal(canStartBotDrag(card, state, 'bot-a'), false)
  }
})

test('dragstart sintético fora do grip é bloqueado mesmo com draggable forçado', () => {
  const card = makeCard('bot-a')
  card.draggable = true
  assert.equal(canStartBotDrag(card, emptyBotDragArmState(), 'bot-a'), false)
  const armed = armBotCardFromTarget(makeTarget(card, true))
  assert.equal(canStartBotDrag(card, armed, 'bot-a', true), false)
  assert.equal(canStartBotDrag(card, armed, 'bot-a'), true)
})

test('modo Por atividade bloqueia o braço do card mesmo no grip e impede dragstart', () => {
  const card = makeCard('bot-a')
  card.draggable = true
  const blocked = armBotCardFromTarget(makeTarget(card, true), true)
  assert.equal(card.draggable, false)
  assert.equal(blocked.card, null)
  assert.equal(canStartBotDrag(card, blocked, 'bot-a', true), false)
  assert.equal(canStartBotDrag(card, blocked, 'bot-a'), false)
})

test('fluxo grip -> dragstart -> dragover -> drop reordena e persiste a ordem', () => {
  const cards = ['bot-a', 'bot-b', 'bot-c'].map(makeCard)
  let state = emptyBotDragArmState()
  state = armBotCardFromTarget(makeTarget(cards[0], true))
  assert.equal(canStartBotDrag(cards[0], state, 'bot-a'), true)

  const orderedIds = cards.map((card) => card.dataset.botCard)
  assert.equal(resolveDropSide(orderedIds, 'bot-a', 'bot-c'), 'after')
  const next = reorderBotIds(orderedIds, 'bot-a', 'bot-c')
  assert.deepEqual(next, ['bot-b', 'bot-c', 'bot-a'])

  const storage = makeStorage()
  assert.equal(saveBotOrder(next, storage), true)
  assert.deepEqual(loadSavedBotOrder(storage), ['bot-b', 'bot-c', 'bot-a'])

  state = resetBotDragArmState(cards, state)
  assert.equal(cards.every((card) => card.draggable === false), true)
  assert.equal(state.card, null)
})
