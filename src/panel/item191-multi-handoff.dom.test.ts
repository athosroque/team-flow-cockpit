import { assert, test } from 'orca/testing'
import type { BotNode, RecentNonHomeChat, TaskFlowItem, TelemetrySnapshot, WorkerExecution } from '../types'
import {
  HOUR,
  NOW,
  cardOf,
  clickElement,
  createDom,
  home501Rounds,
  homeRef,
  makeBot,
  makeSnapshot,
  mountPanelFrame,
  roundsSeries,
  worker
} from '../bot-card-visibility-test-helpers'
import { readPanelCss } from '../panel-css-helper'
import { initPanelState, panelState } from './state'
import { toolPillHtml } from './worker-thread/worker-line'

const CHAT_A = '11111111-1111-4111-8111-111111111111'
const CHAT_B = '22222222-2222-4222-8222-222222222222'
const ORIGIN_A = '33333333-3333-4333-8333-333333333333'
const ORIGIN_B = '44444444-4444-4444-8444-444444444444'
const COLLAPSED_KEY = 'team-flow-cockpit:collapsed-chat-parents:v1'

function leadBot(): BotNode {
  const home = homeRef('chat-home-lead-191', NOW - 15 * HOUR)
  return makeBot({
    id: 'bot-lead',
    name: 'Team lead',
    folder: 'team-lead',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(2),
    lastActivityAtMs: NOW - 15 * HOUR
  })
}

function devBot(
  activeWorkers: WorkerExecution[],
  activeNonHomeChats: RecentNonHomeChat[],
  recentNonHomeChat?: RecentNonHomeChat
): BotNode {
  return makeBot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    liveState: 'working',
    activeChatsCount: activeNonHomeChats.length,
    activeWorkers,
    activeNonHomeChats,
    ...(recentNonHomeChat ? { recentNonHomeChat } : {})
  })
}

function handoffChat(
  id: string,
  title: string,
  overrides: Partial<RecentNonHomeChat> = {}
): RecentNonHomeChat {
  return {
    sessionId: id,
    chatId: id,
    title,
    hostId: 'local',
    contextTokens: 40_000,
    contextLimit: 200_000,
    contextPct: 20,
    roundsCount: 4,
    activityAtMs: NOW - 60_000,
    lastActivityAtMs: NOW - 60_000,
    isActive: true,
    isRunning: true,
    status: 'active',
    ...overrides
  }
}

function handoffItem(
  number: number,
  title: string,
  chatIds: string[],
  startAt: number = NOW - 10 * 60_000,
  overrides: Partial<TaskFlowItem> = {}
): TaskFlowItem {
  const delegatedSessions = chatIds.map((chatId) => ({
    sessionId: chatId,
    messageId: `msg-${chatId}`,
    chatId,
    handoffMessageId: `msg-${chatId}`
  }))
  return {
    number,
    title,
    ownerBotId: 'bot-lead',
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: NOW - 10_000,
    createdAtMs: startAt,
    assigneeBotName: 'Orca-Dev',
    usage: {
      createdAtMs: startAt,
      executionStartedAtMs: startAt,
      queueDurationMs: 0,
      timeStatus: 'running',
      ...(delegatedSessions.length > 0 ? { delegatedSessions } : {})
    },
    ...overrides
  }
}

function handoffWorker(
  dispatchId: string,
  overrides: Partial<WorkerExecution> = {}
): WorkerExecution {
  return worker(dispatchId, {
    parentBotId: 'bot-dev',
    parentBotName: 'Orca-Dev',
    creatorSessionId: CHAT_A,
    itemNumber: 188,
    title: `Trabalho ${dispatchId}`,
    fullTitle: `Trabalho ${dispatchId}`,
    state: 'working',
    startedAtMs: NOW - 120_000,
    stateStartedAtMs: NOW - 120_000,
    lastOutputAtMs: NOW - 15_000,
    ...overrides
  })
}

function twoHandoffSnapshot(language?: 'pt-BR' | 'en'): TelemetrySnapshot {
  const chatA = handoffChat(CHAT_A, 'Team lead: Handoff do Item #188', {
    originSessionId: ORIGIN_A,
    contextPct: 24,
    roundsCount: 20
  })
  const chatB = handoffChat(CHAT_B, 'Team lead: Handoff do Item #189', {
    originSessionId: ORIGIN_B,
    contextPct: 11,
    roundsCount: 12
  })
  const workers = [
    handoffWorker('ctx_188', { creatorSessionId: CHAT_A, itemNumber: 188, title: 'Worker 188' }),
    handoffWorker('ctx_189_a', { creatorSessionId: CHAT_B, itemNumber: 189, title: 'Worker 189 A' }),
    handoffWorker('ctx_189_b', { creatorSessionId: CHAT_B, itemNumber: 189, title: 'Worker 189 B' })
  ]
  const items = [
    handoffItem(188, 'Handoff 188', [CHAT_A], NOW - 28 * 60_000),
    handoffItem(189, 'Handoff 189', [CHAT_B], NOW - 10 * 60_000)
  ]
  const dev = devBot(workers, [chatA, chatB], chatA)
  return makeSnapshot([leadBot(), dev], { items, ...(language ? { language } : {}) })
}

function singleHandoffSnapshot(
  workers: WorkerExecution[],
  language?: 'pt-BR' | 'en',
  chatOverrides: Partial<RecentNonHomeChat> = {}
): TelemetrySnapshot {
  const chat = handoffChat(CHAT_A, 'Team lead: Handoff do Item #188', {
    originSessionId: ORIGIN_A,
    ...chatOverrides
  })
  const dev = devBot(workers, [chat], chat)
  const items = [handoffItem(188, 'Handoff 188', [CHAT_A], NOW - 10 * 60_000)]
  return makeSnapshot([leadBot(), dev], { items, ...(language ? { language } : {}) })
}

function delegationSnapshot(count: 1 | 2, language?: 'pt-BR' | 'en'): TelemetrySnapshot {
  const startAt = NOW - 28 * 60_000
  const dev = makeBot({
    id: 'bot-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev',
    liveState: 'working',
    activeWorkers: [
      worker('ctx_deleg_a', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 188,
        title: 'Worker 188',
        startedAtMs: NOW - 120_000
      }),
      worker('ctx_deleg_b', {
        parentBotId: 'bot-dev',
        parentBotName: 'Orca-Dev',
        itemNumber: 189,
        title: 'Worker 189',
        startedAtMs: NOW - 90_000
      })
    ]
  })
  const items: TaskFlowItem[] = [
    handoffItem(188, 'Drawer — Inspetor sob demanda', [], startAt, {
      linkedDispatches: ['ctx_deleg_a']
    }),
    ...(count === 2
      ? [
          handoffItem(189, 'Fidelidade de Tokens e Custo', [], startAt + 60_000, {
            linkedDispatches: ['ctx_deleg_b']
          })
        ]
      : [])
  ]
  return makeSnapshot([leadBot(), dev], { items, ...(language ? { language } : {}) })
}

test('Item #191: 2 handoffs simultâneos no mesmo bot renderizam 2 barras-pai, 2 árvores, 0 órfãos e badge 2 itens', async () => {
  const dom = createDom(twoHandoffSnapshot())
  try {
    await mountPanelFrame(dom, 'item191-two-handoffs')
    const card = cardOf(dom, 'bot-dev')
    assert.equal(card.querySelectorAll('.bot-chat-parent-handoff').length, 2)
    assert.equal(card.querySelectorAll('.bot-chat-children').length, 2)
    assert.equal(card.querySelectorAll('.bot-chat-children [data-thread-key]').length, 3)
    assert.equal(card.querySelectorAll('[data-thread-key]').length, 3)
    assert.equal(card.querySelectorAll('.bot-worker-lines').length, 0)
    const badge = card.querySelector('.pa-items-tag')
    assert.ok(badge)
    assert.equal(badge!.textContent, '2 itens')
    assert.ok((badge!.getAttribute('title') ?? '').includes('2 itens abertos de Orca-Dev'))
    const toggles = card.querySelectorAll('[data-toggle-chat-parent]')
    assert.equal(toggles.length, 2)
    const keys = toggles.map((toggle) => toggle.getAttribute('data-toggle-chat-parent') ?? '')
    assert.notEqual(keys[0], keys[1])
    assert.equal(keys.every((key) => key.startsWith('bot-dev:')), true)
    assert.equal(card.querySelectorAll('[data-chat-parent-workers]').length, 2)
    assert.ok(card.querySelector('[data-chat-parent-workers="1"]'))
    assert.ok(card.querySelector('[data-chat-parent-workers="2"]'))
    const flat = card.innerHTML
    assert.equal((flat.match(/bot-chat-parent-handoff/g) ?? []).length >= 2, true)
  } finally {
    dom.dispose()
  }
})

test('Item #191: acordeão recolhe só o handoff clicado, preserva pílulas, ignora botões internos e persiste no localStorage', async () => {
  const dom = createDom(twoHandoffSnapshot())
  try {
    await mountPanelFrame(dom, 'item191-accordion')
    let card = cardOf(dom, 'bot-dev')
    let toggles = card.querySelectorAll('[data-toggle-chat-parent]')
    assert.equal(toggles.length, 2)
    assert.equal(toggles.every((toggle) => toggle.getAttribute('aria-expanded') === 'true'), true)
    assert.equal(toggles.every((toggle) => toggle.textContent === '▾'), true)
    assert.equal(card.querySelectorAll('.bot-chat-children').length, 2)
    const firstKey = toggles[0]!.getAttribute('data-toggle-chat-parent') ?? ''
    const secondKey = toggles[1]!.getAttribute('data-toggle-chat-parent') ?? ''
    assert.notEqual(firstKey, secondKey)

    clickElement(dom, toggles[0]!)
    card = cardOf(dom, 'bot-dev')
    toggles = card.querySelectorAll('[data-toggle-chat-parent]')
    assert.equal(toggles[0]!.getAttribute('aria-expanded'), 'false')
    assert.equal(toggles[0]!.textContent, '▸')
    assert.equal(toggles[1]!.getAttribute('aria-expanded'), 'true')
    assert.equal(card.querySelectorAll('.bot-chat-children').length, 1)
    const collapsedBar = card.querySelector('.bot-chat-parent.is-collapsed')
    assert.ok(collapsedBar)
    assert.equal(collapsedBar!.querySelector('.bot-chat-parent-workers')!.textContent, '⚡ 1w')
    assert.ok(collapsedBar!.querySelector('.bot-secondary-chat-meta'))
    assert.ok(collapsedBar!.textContent.includes('ctx 24% · 20r'))
    const elapsed = collapsedBar!.querySelector('.bot-chat-parent-elapsed')
    assert.ok(elapsed)
    assert.ok(elapsed!.textContent!.startsWith('⏱ '))
    assert.ok(collapsedBar!.querySelector('.bot-secondary-chat-time'))
    assert.ok(card.querySelector('.bot-chat-node[data-chat-collapsed="1"]'))
    assert.deepEqual(JSON.parse(dom.storage.get(COLLAPSED_KEY) ?? '[]'), [firstKey])

    const secondMain = card.querySelectorAll('.bot-chat-parent-main')[1]!
    clickElement(dom, secondMain)
    card = cardOf(dom, 'bot-dev')
    assert.equal(card.querySelectorAll('.bot-chat-children').length, 0)
    assert.deepEqual(
      (JSON.parse(dom.storage.get(COLLAPSED_KEY) ?? '[]') as string[]).slice().sort(),
      [firstKey, secondKey].sort()
    )

    clickElement(dom, card.querySelectorAll('.bot-chat-parent-main')[1]!)
    card = cardOf(dom, 'bot-dev')
    assert.equal(card.querySelectorAll('.bot-chat-children').length, 1)
    const expandedBar = card
      .querySelectorAll('.bot-chat-parent')
      .find((bar) => !bar.classList.contains('is-collapsed'))
    assert.ok(expandedBar)
    const originLink = expandedBar!.querySelector('.bot-secondary-chat-origin-link')
    assert.ok(originLink)
    clickElement(dom, originLink!)
    card = cardOf(dom, 'bot-dev')
    assert.equal(panelState.collapsedChatParents.has(secondKey), false)
    assert.equal(card.querySelectorAll('.bot-chat-children').length, 1)
    assert.equal(card.querySelectorAll('[data-chat-node][data-chat-collapsed="1"]').length, 1)

    const collapsedAgain = card
      .querySelectorAll('.bot-chat-parent')
      .find((bar) => bar.classList.contains('is-collapsed'))
    assert.ok(collapsedAgain)
    const collapsedTitleLink = collapsedAgain!.querySelector('.bot-secondary-chat-link')
    assert.ok(collapsedTitleLink)
    clickElement(dom, collapsedTitleLink!)
    card = cardOf(dom, 'bot-dev')
    assert.equal(panelState.collapsedChatParents.has(firstKey), true)
    assert.equal(card.querySelectorAll('.bot-chat-children').length, 1)

    initPanelState()
    assert.equal(panelState.collapsedChatParents.has(firstKey), true)
    assert.equal(panelState.collapsedChatParents.has(secondKey), false)
  } finally {
    dom.dispose()
  }
})

test('Item #191: ondas concluídas compactas expandem/recolhem e degradam limpo sem redundância', async () => {
  const mixed = singleHandoffSnapshot([
    handoffWorker('ctx_active'),
    handoffWorker('ctx_done', {
      state: 'succeeded',
      rawState: 'succeeded',
      startedAtMs: NOW - 300_000,
      rounds: roundsSeries(6, 98_000, NOW - 40_000),
      modelContextLimit: 200_000
    })
  ])
  const dom = createDom(mixed)
  try {
    await mountPanelFrame(dom, 'item191-done-waves')
    let card = cardOf(dom, 'bot-dev')
    assert.equal(
      card.querySelector('.bot-chat-parent-handoff .bot-chat-parent-workers')!.textContent,
      '⚡ 1w'
    )
    let tree = card.querySelector('.bot-chat-children')!
    assert.ok(tree.querySelector('[data-thread-key="ctx_active"]'))
    assert.equal(tree.querySelector('[data-thread-key="ctx_done"]'), null)
    let toggle = tree.querySelector('.bot-chat-done-toggle')
    assert.ok(toggle)
    assert.equal(toggle!.getAttribute('aria-expanded'), 'false')
    assert.ok(toggle!.textContent!.includes('▸ 1 onda concluída'))
    assert.ok(toggle!.textContent!.includes('Worker #'))
    assert.ok(toggle!.textContent!.includes('49%'))
    assert.ok(toggle!.textContent!.includes('Ver'))

    clickElement(dom, toggle!)
    card = cardOf(dom, 'bot-dev')
    tree = card.querySelector('.bot-chat-children')!
    assert.ok(tree.querySelector('[data-thread-key="ctx_active"]'))
    const doneChild = tree.querySelector('.bot-chat-child.is-done-wave')
    assert.ok(doneChild)
    assert.ok(doneChild!.querySelector('[data-thread-key="ctx_done"]'))
    toggle = tree.querySelector('.bot-chat-done-toggle')
    assert.equal(toggle!.getAttribute('aria-expanded'), 'true')
    assert.ok(toggle!.textContent!.includes('▾ Ocultar onda concluída'))
    assert.ok(toggle!.textContent!.includes('Recolher'))

    clickElement(dom, toggle!)
    card = cardOf(dom, 'bot-dev')
    assert.equal(card.querySelector('[data-thread-key="ctx_done"]'), null)
    assert.ok(card.querySelector('.bot-chat-done-toggle'))
  } finally {
    dom.dispose()
  }

  const onlyDone = createDom(
    singleHandoffSnapshot([
      handoffWorker('ctx_done_a', { state: 'succeeded', rawState: 'succeeded' }),
      handoffWorker('ctx_done_b', { state: 'succeeded', rawState: 'succeeded' })
    ])
  )
  try {
    await mountPanelFrame(onlyDone, 'item191-only-done')
    const card = cardOf(onlyDone, 'bot-dev')
    assert.equal(card.querySelector('.bot-chat-done-toggle'), null)
    assert.equal(card.querySelector('.bot-chat-parent-workers'), null)
    assert.ok(card.querySelector('.bot-chat-children [data-thread-key="ctx_done_a"]'))
    assert.ok(card.querySelector('.bot-chat-children [data-thread-key="ctx_done_b"]'))
  } finally {
    onlyDone.dispose()
  }

  const onlyActive = createDom(
    singleHandoffSnapshot([handoffWorker('ctx_active_a'), handoffWorker('ctx_active_b')])
  )
  try {
    await mountPanelFrame(onlyActive, 'item191-only-active')
    const card = cardOf(onlyActive, 'bot-dev')
    assert.equal(card.querySelector('.bot-chat-done-toggle'), null)
    assert.equal(
      card.querySelector('.bot-chat-parent-workers')!.textContent,
      '⚡ 2w'
    )
    assert.ok(card.querySelector('.bot-chat-children [data-thread-key="ctx_active_a"]'))
    assert.ok(card.querySelector('.bot-chat-children [data-thread-key="ctx_active_b"]'))
  } finally {
    onlyActive.dispose()
  }

  const errors = createDom(
    singleHandoffSnapshot([
      handoffWorker('ctx_running'),
      handoffWorker('ctx_failed', { state: 'failed', rawState: 'failed' }),
      handoffWorker('ctx_blocked', { state: 'working', permissionBlocked: true }),
      handoffWorker('ctx_done_err', { state: 'succeeded', rawState: 'succeeded' })
    ])
  )
  try {
    await mountPanelFrame(errors, 'item191-done-never-errors')
    const card = cardOf(errors, 'bot-dev')
    assert.equal(
      card.querySelector('.bot-chat-parent-workers')!.textContent,
      '⚡ 3w'
    )
    const tree = card.querySelector('.bot-chat-children')!
    assert.ok(tree.querySelector('[data-thread-key="ctx_running"]'))
    assert.ok(tree.querySelector('[data-thread-key="ctx_failed"]'))
    assert.ok(tree.querySelector('[data-thread-key="ctx_blocked"]'))
    assert.equal(tree.querySelector('[data-thread-key="ctx_done_err"]'), null)
    const toggle = tree.querySelector('.bot-chat-done-toggle')
    assert.ok(toggle)
    assert.ok(toggle!.textContent!.includes('1 onda concluída'))
  } finally {
    errors.dispose()
  }
})

test('Item #191: card roxo de delegação exibe contador só com 2+ itens e divisória CSS entre entradas', async () => {
  const two = createDom(delegationSnapshot(2))
  try {
    await mountPanelFrame(two, 'item191-delegation-two')
    const leadCard = cardOf(two, 'bot-lead')
    const slot = leadCard.querySelector('[data-bot-delegation-slot="bot-lead"]')
    assert.ok(slot)
    const count = slot!.querySelector('.bot-delegation-count')
    assert.ok(count)
    assert.equal(count!.textContent, '2 deleg.')
    assert.equal(count!.getAttribute('data-bot-delegation-count'), '2')
    const toggle = slot!.querySelector('[data-bot-delegation-toggle="bot-lead"]')
    assert.ok(toggle)
    assert.ok(toggle!.textContent!.includes('↗'))
    assert.ok(toggle!.textContent!.includes('2 deleg.'))
    assert.ok(toggle!.textContent!.includes('⚡ 2w'))
    clickElement(two, toggle!)
    const expandedLead = cardOf(two, 'bot-lead')
    assert.equal(expandedLead.querySelectorAll('.bot-delegation-entry').length, 2)
  } finally {
    two.dispose()
  }

  const one = createDom(delegationSnapshot(1))
  try {
    await mountPanelFrame(one, 'item191-delegation-one')
    const leadCard = cardOf(one, 'bot-lead')
    assert.equal(leadCard.querySelector('.bot-delegation-count'), null)
    const toggle = leadCard.querySelector('[data-bot-delegation-toggle="bot-lead"]')
    assert.ok(toggle)
    clickElement(one, toggle!)
    assert.equal(cardOf(one, 'bot-lead').querySelectorAll('.bot-delegation-entry').length, 1)
  } finally {
    one.dispose()
  }

  const css = readPanelCss()
  assert.match(
    css,
    /\.bot-delegation-entry\s*\+\s*\.bot-delegation-entry\s*\{[^}]*border-top:\s*1px solid[^}]*padding-top:\s*8px;[^}]*margin-top:\s*2px;/s
  )
  assert.ok(css.includes('.bot-delegation-count'))
  assert.ok(css.includes('.bot-chat-parent-toggle'))
  assert.ok(css.includes('.bot-chat-parent-workers'))
  assert.ok(css.includes('.bot-chat-done-toggle'))
})

test('Item #191: toolPillHtml elimina argumento vazio {} / [] / null do rótulo e do tooltip', () => {
  const cases: Array<[string, string, string]> = [
    ['edit', '{}', 'Editando'],
    ['edit', ' { } ', 'Editando'],
    ['write', '[]', 'Editando'],
    ['edit', '[ ]', 'Editando'],
    ['read', 'null', 'Lendo'],
    ['read', 'undefined', 'Lendo'],
    ['edit', '""', 'Editando']
  ]
  for (const [tool, input, label] of cases) {
    const html = toolPillHtml(tool, input)
    assert.equal(html.includes('{}'), false, `${tool} ${input} vazou {}`)
    assert.equal(html.includes('[]'), false, `${tool} ${input} vazou []`)
    assert.equal(html.includes('null'), false, `${tool} ${input} vazou null`)
    assert.equal(html.includes('undefined'), false, `${tool} ${input} vazou undefined`)
    assert.equal(html.includes('· {}'), false)
    assert.ok(html.includes(`<span class="tool-pill-text">${label}</span>`))
    assert.ok(html.includes(`title="${tool}"`))
  }
  const emptyFull = toolPillHtml('edit', '{}', 'edit: {}')
  assert.equal(emptyFull.includes('{}'), false)
  assert.ok(emptyFull.includes('title="edit"'))
  const real = toolPillHtml('edit', 'src/panel/bot-card.ts', 'Editando · src/panel/bot-card.ts')
  assert.ok(real.includes('title="Editando · src/panel/bot-card.ts"'))
  assert.ok(real.includes('<span class="tool-pill-text">Editando · src/panel/bot-card.ts</span>'))
})

test('Item #191: i18n EN exibe completed wave, Show, Collapse, 2 deleg. e ⚡ 1w sem vazar PT-BR', async () => {
  const dom = createDom(
    singleHandoffSnapshot(
      [
        handoffWorker('ctx_active'),
        handoffWorker('ctx_done', { state: 'succeeded', rawState: 'succeeded' })
      ],
      'en'
    )
  )
  try {
    await mountPanelFrame(dom, 'item191-en-done')
    let card = cardOf(dom, 'bot-dev')
    assert.equal(
      card.querySelector('.bot-chat-parent-handoff .bot-chat-parent-workers')!.textContent,
      '⚡ 1w'
    )
    let toggle = card.querySelector('.bot-chat-done-toggle')!
    assert.ok(toggle.textContent!.includes('1 completed wave'))
    assert.ok(toggle.textContent!.includes('Show'))
    assert.equal(toggle.textContent!.includes('onda concluída'), false)
    assert.equal(card.innerHTML.includes('Recolher'), false)
    clickElement(dom, toggle)
    card = cardOf(dom, 'bot-dev')
    toggle = card.querySelector('.bot-chat-done-toggle')!
    assert.ok(toggle.textContent!.includes('Hide completed wave'))
    assert.ok(toggle.textContent!.includes('Collapse'))
    assert.equal(toggle.textContent!.includes('Ocultar'), false)
  } finally {
    dom.dispose()
  }

  const deleg = createDom(delegationSnapshot(2, 'en'))
  try {
    await mountPanelFrame(deleg, 'item191-en-delegation')
    const leadCard = cardOf(deleg, 'bot-lead')
    assert.equal(leadCard.querySelector('.bot-delegation-count')!.textContent, '2 deleg.')
  } finally {
    deleg.dispose()
  }
})
