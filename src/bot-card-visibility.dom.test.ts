import { assert, test } from 'orca/testing'
import { copyFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadScenarios } from '../scripts/ui-audit-fixtures.mjs'
import {
  BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS,
  getClickProbes,
  getRoundDetailProbes
} from '../scripts/ui-audit-checks.mjs'
import { formatBrasiliaDateTime } from './data/view-helpers'
import type {
  BotNode,
  FlowEdge,
  RecentNonHomeChat,
  SessionTaskChecklist,
  TaskChecklistStepStatus,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from './types'
import { HOME_CAP, HOUR, NOW, assertActivityTone, assertNoLegacyArtifacts, brt, cardOf, clickElement, createDom, home501Bot, home501Rounds, homeRef, homeSession, idleZeroBot, makeBot, makeSnapshot, mountPanelFrame, pillTexts, recentChat, roundsSeries, taskChecklist, worker } from './bot-card-visibility-test-helpers'

function baseIdleSnapshot(): TelemetrySnapshot {
  return makeSnapshot([idleZeroBot()])
}

test('Opção A base: bot ocioso tem ponto neutro, cabeçalho Home · há 15h (inativa), Home recolhida em 1 linha e zero workers/delegação', async () => {
  const dom = createDom(baseIdleSnapshot())
  try {
    await mountPanelFrame(dom, 'base-idle')
    const card = cardOf(dom, 'bot-idle-zero')
    assertActivityTone(card, 'idle')
    const head = card.querySelector('[data-bot-activity-head="bot-idle-zero"]')
    assert.ok(head)
    assert.ok(head!.querySelector('[data-bot-activity-idle="bot-idle-zero"]'))
    assert.equal(head!.textContent, 'Home · há 15h (inativa)')
    assert.equal(pillTexts(card).length, 0)
    const homeToggle = card.querySelector('[data-bot-home-collapse-toggle="bot-idle-zero"]')
    assert.ok(homeToggle)
    assert.equal(homeToggle!.textContent, '▸ Home (ociosa) · 0% · 0 / 1,05M')
    assert.equal(homeToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(card.querySelector('[data-ctx-readout="bot-idle-zero"]'), null)
    assert.equal(card.querySelector('[data-ctx-ring="bot-idle-zero"]'), null)
    assert.equal(card.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(card.querySelectorAll('.bot-worker-sub-line').length, 0)
    assert.equal(card.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(card.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)
    assert.equal(card.querySelectorAll('.bot-delegation-toggle').length, 0)
    assert.equal(card.querySelectorAll('[data-bot-home-collapse-toggle]').length, 1)
    assert.equal(card.querySelectorAll('[data-bot-recent-collapse-toggle]').length, 0)
    assertNoLegacyArtifacts(dom.root, 'ocioso 0%')

    clickElement(dom, homeToggle!)
    const expandedCard = cardOf(dom, 'bot-idle-zero')
    assert.equal(
      expandedCard.querySelector('[data-bot-home-collapse-toggle="bot-idle-zero"]')!.getAttribute('aria-expanded'),
      'true'
    )
    const readout = expandedCard.querySelector('[data-ctx-readout="bot-idle-zero"]')
    assert.ok(readout)
    assert.equal(readout!.textContent, 'Home · ctx 0 / 1,05M')
    const ring = expandedCard.querySelector('[data-ctx-ring="bot-idle-zero"]')
    assert.ok(ring)
    assert.equal(ring!.getAttribute('data-ctx-clean'), '1')
    assert.equal(ring!.getAttribute('data-ctx-tier'), 'green')
  } finally {
    dom.dispose()
  }
})

function tonesSnapshot(): TelemetrySnapshot {
  const toneWorkerHome = homeRef('chat-home-tone-worker', NOW - 4 * 60_000)
  const toneWorker = makeBot({
    id: 'bot-tone-worker',
    name: 'Bot Worker',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: toneWorkerHome,
    latestChat: toneWorkerHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: roundsSeries(4, 40_000, NOW - 5 * 60_000),
    modelContextLimit: 200_000,
    activeWorkers: [
      homeSession('bot-tone-worker', 'Bot Worker'),
      worker('ctx_tone_worker', {
        parentBotId: 'bot-tone-worker',
        parentBotName: 'Bot Worker',
        title: 'Worker tonal',
        creatorSessionId: 'chat-tone'
      })
    ],
    recentNonHomeChat: recentChat({
      sessionId: 'chat-tone',
      chatId: 'chat-tone',
      title: 'Chat tonal',
      contextPct: 12,
      roundsCount: 3,
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    }),
    lastActivityAtMs: NOW - 30_000,
    lastActivityAt: brt(NOW - 30_000)
  })
  const toneChatHome = homeRef('chat-home-tone-chat', NOW - 15 * HOUR)
  const toneChat = makeBot({
    id: 'bot-tone-chat',
    name: 'Bot Chat',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: toneChatHome,
    latestChat: toneChatHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-tone-only',
      chatId: 'chat-tone-only',
      title: 'Chat ativo',
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    })
  })
  const toneHomeRef = homeRef('chat-home-tone-home', NOW - 60_000)
  const toneHome = home501Bot('bot-tone-home', 'Bot Home', {
    liveState: 'working',
    telemetryChat: toneHomeRef,
    latestChat: toneHomeRef,
    activeWorkers: [homeSession('bot-tone-home', 'Bot Home')]
  })
  const toneTwoWorkersHome = homeRef('chat-home-tone-two', NOW - 15 * HOUR)
  const toneTwoWorkers = home501Bot('bot-tone-two-workers', 'Bot Dois Workers', {
    liveState: 'working',
    telemetryChat: toneTwoWorkersHome,
    latestChat: toneTwoWorkersHome,
    activeWorkers: [
      worker('ctx_tone_two_a', {
        parentBotId: 'bot-tone-two-workers',
        parentBotName: 'Bot Dois Workers',
        title: 'Worker A'
      }),
      worker('ctx_tone_two_b', {
        parentBotId: 'bot-tone-two-workers',
        parentBotName: 'Bot Dois Workers',
        title: 'Worker B',
        startedAtMs: NOW - 35_000
      })
    ]
  })
  return makeSnapshot([toneWorker, toneChat, toneHome, toneTwoWorkers, idleZeroBot()])
}

test('Opção A base: prioridade estrita de tom no avatar/ponto (worker > chat > home > idle) e pílulas combináveis', async () => {
  const dom = createDom(tonesSnapshot())
  try {
    await mountPanelFrame(dom, 'base-tones')

    const toneWorker = cardOf(dom, 'bot-tone-worker')
    assertActivityTone(toneWorker, 'worker')
    assert.deepEqual(pillTexts(toneWorker), ['● Home ativa', '⚡ 1 worker ativo'])
    assert.equal(pillTexts(toneWorker, 'home').length, 1)
    assert.equal(pillTexts(toneWorker, 'worker').length, 1)
    assert.equal(pillTexts(toneWorker, 'chat').length, 0)
    assert.ok(toneWorker.querySelector('.pill.bot-activity-pill-worker.bot-activity-pill-pulse'))
    assert.equal(
      toneWorker.querySelector('[data-bot-activity-head="bot-tone-worker"]')!.textContent.includes('Home · há'),
      false
    )
    assert.equal(toneWorker.querySelectorAll('[data-bot-home-collapse-toggle]').length, 0)

    const toneChat = cardOf(dom, 'bot-tone-chat')
    assertActivityTone(toneChat, 'chat')
    assert.deepEqual(pillTexts(toneChat), ['● Novo chat ativo'])
    assert.equal(toneChat.querySelectorAll('[data-bot-home-collapse-toggle]').length, 1)
    assert.ok(
      toneChat
        .querySelector('[data-bot-home-collapse-toggle="bot-tone-chat"]')!
        .textContent.startsWith('▸ Home (ociosa)')
    )

    const toneHome = cardOf(dom, 'bot-tone-home')
    assertActivityTone(toneHome, 'home')
    assert.deepEqual(pillTexts(toneHome), ['● Home ativa'])
    assert.equal(toneHome.querySelectorAll('[data-bot-home-collapse-toggle]').length, 0)
    assert.ok(toneHome.querySelector('[data-ctx-readout="bot-tone-home"]')!.textContent.startsWith('Home · ctx '))

    const toneIdle = cardOf(dom, 'bot-idle-zero')
    assertActivityTone(toneIdle, 'idle')
    assert.equal(pillTexts(toneIdle).length, 0)

    const twoWorkers = cardOf(dom, 'bot-tone-two-workers')
    assertActivityTone(twoWorkers, 'worker')
    assert.deepEqual(pillTexts(twoWorkers), ['⚡ 2 workers ativos'])
    const activeWorkerThreads = twoWorkers.querySelectorAll('.thread.is-worker-active.st-worker-active')
    assert.equal(activeWorkerThreads.length, 2)
    assert.equal(twoWorkers.querySelectorAll('.bot-worker-sub-line').length, 0)
    assert.equal(twoWorkers.querySelectorAll('.bot-worker-lines').length, 0)
    for (const thread of activeWorkerThreads) {
      assert.match(thread.querySelector('.bot-worker-sub-tag')!.textContent, /^⚡ WORKER #\d+$/)
      assert.equal(thread.querySelectorAll('.bot-worker-sub-tag').length, 1)
      assert.equal(thread.querySelector('.thread-worker-name')!.textContent.includes('⚙ Worker'), false)
      assert.ok(thread.querySelector('.thread-state.st-worker-active'))
      assert.match(thread.querySelector('.thread-state')!.textContent, /^● rodando/)
      assert.equal(thread.textContent.includes('Executando'), false)
    }
    assert.equal(twoWorkers.querySelectorAll('[data-bot-home-collapse-toggle]').length, 1)
  } finally {
    dom.dispose()
  }
})

function chatAndWorkerSnapshot(): TelemetrySnapshot {
  const chatHome = homeRef('chat-home-active-blue', NOW - 15 * HOUR)
  const activeChatBot = makeBot({
    id: 'bot-active-chat',
    name: 'Bot Chat Azul',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: chatHome,
    latestChat: chatHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-blue',
      chatId: 'chat-blue',
      title: 'Chat azul ativo',
      contextPct: 18,
      roundsCount: 4,
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    })
  })
  const posHome = homeRef('chat-home-pos', NOW - 15 * HOUR)
  const positionsBot = makeBot({
    id: 'bot-worker-positions',
    name: 'Bot Posições',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: posHome,
    latestChat: posHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_pos_linked', {
        parentBotId: 'bot-worker-positions',
        parentBotName: 'Bot Posições',
        title: 'Worker vinculado',
        creatorSessionId: 'chat-pos',
        rounds: roundsSeries(2, 50_000, NOW - 30_000),
        modelContextLimit: 200_000
      }),
      worker('ctx_pos_unlinked', {
        parentBotId: 'bot-worker-positions',
        parentBotName: 'Bot Posições',
        title: 'Worker solto'
      })
    ],
    homeTasks: taskChecklist(2, 7),
    recentNonHomeChat: recentChat({
      sessionId: 'chat-pos',
      chatId: 'chat-pos',
      title: 'Chat vinculado',
      isActive: true,
      isRunning: true,
      status: 'active',
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000)
    })
  })
  const linkedInactiveHome = homeRef('chat-home-linked-inactive', NOW - 15 * HOUR)
  const linkedInactive = makeBot({
    id: 'bot-linked-inactive-chat',
    name: 'Bot Chat Inativo Vinculado',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: linkedInactiveHome,
    latestChat: linkedInactiveHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_linked_inactive', {
        parentBotId: 'bot-linked-inactive-chat',
        parentBotName: 'Bot Chat Inativo Vinculado',
        title: 'Worker do chat inativo',
        creatorSessionId: 'chat-linked-inactive'
      })
    ],
    recentNonHomeChat: recentChat({
      sessionId: 'chat-linked-inactive',
      chatId: 'chat-linked-inactive',
      title: 'Chat inativo vinculado',
      isActive: false,
      isRunning: false,
      status: 'recent',
      activityAtMs: NOW - 16 * HOUR,
      lastActivityAtMs: NOW - 16 * HOUR,
      activityAt: brt(NOW - 16 * HOUR)
    })
  })
  return makeSnapshot([activeChatBot, positionsBot, linkedInactive])
}

test('Opção A base: chat filho ativo em azul, ocioso recolhido e sub-linhas ⚡ WORKER (%, status e posição)', async () => {
  const dom = createDom(chatAndWorkerSnapshot())
  try {
    await mountPanelFrame(dom, 'base-chat-worker')

    const activeChat = cardOf(dom, 'bot-active-chat')
    assertActivityTone(activeChat, 'chat')
    const activeSlot = activeChat.querySelector('[data-recent-chat-slot="bot-active-chat"]')
    assert.ok(activeSlot)
    const activeRow = activeSlot!.querySelector('.bot-secondary-chat-row')
    assert.ok(activeRow)
    assert.ok(activeRow!.classList.contains('is-chat-active'))
    const activeState = activeRow!.querySelector('.bot-secondary-chat-state')
    assert.ok(activeState)
    assert.ok(activeState!.classList.contains('is-chat-active'))
    assert.equal(activeState!.textContent, '· há 2m')
    assert.equal(activeState!.textContent.includes('○'), false)
    assert.equal(activeRow!.getAttribute('data-chat-kind'), 'chat')
    assert.equal(activeRow!.querySelector('.bot-secondary-chat-tag')!.textContent, 'Chat')
    assert.equal(activeRow!.querySelector('.bot-secondary-chat-title')!.textContent, 'Chat azul ativo')
    assert.equal(activeRow!.querySelector('.bot-secondary-chat-meta')!.textContent, 'ctx 18% · 4r')
    assert.ok(activeRow!.querySelector('button.bot-secondary-chat-link[data-open-bot="bot-active-chat"]'))
    assert.equal(activeChat.querySelectorAll('.bot-recent-collapse').length, 0)
    assert.ok(activeChat.querySelector('[data-bot-home-collapse-toggle="bot-active-chat"]'))

    const positions = cardOf(dom, 'bot-worker-positions')
    assertActivityTone(positions, 'worker')
    assert.equal(positions.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(positions.querySelectorAll('.bot-worker-sub-line').length, 0)
    const activeThreads = positions.querySelectorAll('.thread.is-worker-active.st-worker-active')
    assert.equal(activeThreads.length, 2)
    assert.ok(activeThreads[0].classList.contains('is-worker-linked'))
    assert.equal(activeThreads[1].classList.contains('is-worker-linked'), false)
    assert.match(activeThreads[0].querySelector('.bot-worker-sub-tag')!.textContent, /^⚡ WORKER #\d+$/)
    assert.ok(activeThreads[0].querySelector('.thread-state.st-worker-active'))
    assert.match(activeThreads[0].querySelector('.thread-state')!.textContent, /^● rodando · 1m/)
    assert.equal(activeThreads[0].textContent.includes('Executando'), false)
    assert.equal(activeThreads[0].querySelectorAll('.bot-worker-sub-tag').length, 1)
    assert.match(activeThreads[1].querySelector('.bot-worker-sub-tag')!.textContent, /^⚡ WORKER #\d+$/)
    assert.match(activeThreads[1].querySelector('.thread-state')!.textContent, /^● rodando · 1m/)
    assert.equal(activeThreads[1].textContent.includes('Executando'), false)
    assert.equal(activeThreads[1].querySelectorAll('.bot-worker-sub-tag').length, 1)
    const html = positions.innerHTML
    const threadsPos = html.indexOf('class="threads"')
    const recentSlotPos = html.indexOf('data-recent-chat-slot="bot-worker-positions"')
    const tasksPos = html.indexOf('data-task-checklist-slot="bot-home:bot-worker-positions"')
    assert.ok(threadsPos >= 0 && threadsPos < recentSlotPos, 'threads unificadas vêm antes do chat vinculado')
    assert.ok(recentSlotPos < tasksPos, 'Tarefas permanece após o chat vinculado')
    assert.equal(html.includes('data-bot-worker-lines'), false)
    assert.ok(
      positions
        .querySelector('[data-task-checklist-slot="bot-home:bot-worker-positions"]')!
        .textContent.includes('2/7')
    )
    assert.equal(positions.querySelectorAll('[data-bot-recent-collapse-toggle]').length, 0)

    const linkedInactive = cardOf(dom, 'bot-linked-inactive-chat')
    const mainSlot = linkedInactive.querySelector('[data-recent-chat-slot="bot-linked-inactive-chat"]')
    assert.ok(mainSlot)
    const inactiveRow = mainSlot!.querySelector('.bot-secondary-chat-row')
    assert.ok(inactiveRow, 'chat inativo com worker vinculado não deve recolher')
    assert.equal(inactiveRow!.querySelector('.bot-secondary-chat-state')!.textContent, '· há 16h')
    assert.equal(linkedInactive.querySelectorAll('[data-bot-recent-collapse-toggle]').length, 0)
    const linkedOnly = linkedInactive.querySelector('.thread.is-worker-active.is-worker-linked')
    assert.ok(linkedOnly)
    assert.equal(linkedInactive.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(linkedInactive.querySelectorAll('.bot-worker-sub-line').length, 0)
  } finally {
    dom.dispose()
  }
})

function recentCollapseSnapshot(): TelemetrySnapshot {
  const collapseBot = home501Bot('bot-recent-collapse', 'Bot Recente', {
    recentNonHomeChat: recentChat({
      sessionId: 'chat-recent',
      chatId: 'chat-recent',
      title: 'Revisar fila',
      tasks: taskChecklist(5, 5)
    })
  })
  const pendingBot = home501Bot('bot-pending-tasks', 'Bot Pendente', {
    liveState: 'working',
    activeWorkers: [
      worker('ctx_pending', {
        parentBotId: 'bot-pending-tasks',
        parentBotName: 'Bot Pendente',
        title: 'Worker pendente'
      })
    ],
    homeTasks: taskChecklist(2, 7)
  })
  return makeSnapshot([collapseBot, pendingBot])
}

test('Melhoria 1: chat inativo + Tarefas 5/5 recolhem em ▸ Recente, expandem com avatar/link e barra funcional; 2/7 ficam na superfície', async () => {
  const dom = createDom(recentCollapseSnapshot())
  try {
    await mountPanelFrame(dom, 'recent-collapse')

    const collapseBot = cardOf(dom, 'bot-recent-collapse')
    const toggle = collapseBot.querySelector('[data-bot-recent-collapse-toggle="bot-recent-collapse"]')
    assert.ok(toggle)
    assert.equal(toggle!.textContent, '▸ Recente: Revisar fila · Há 16h · 5/5')
    assert.equal(toggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(collapseBot.querySelector('[data-recent-chat-slot="bot-recent-collapse"]')!.childNodes.length, 0)
    assert.equal(collapseBot.querySelector('[data-task-checklist-slot="bot-chat:chat-recent"]'), null)
    assert.equal(collapseBot.querySelectorAll('.task-checklist-card').length, 0)
    assert.equal(collapseBot.querySelectorAll('[data-task-checklist-surface="recent"]').length, 0)
    assert.equal(collapseBot.querySelector('.bot-recent-collapse-body'), null)

    clickElement(dom, toggle!)
    const expandedCard = cardOf(dom, 'bot-recent-collapse')
    const expandedToggle = expandedCard.querySelector(
      '[data-bot-recent-collapse-toggle="bot-recent-collapse"]'
    )
    assert.ok(expandedToggle)
    assert.equal(expandedToggle!.textContent, '▾ Recente: Revisar fila · Há 16h · 5/5')
    assert.equal(expandedToggle!.getAttribute('aria-expanded'), 'true')
    const body = expandedCard.querySelector('.bot-recent-collapse-body')
    assert.ok(body)
    const row = body!.querySelector('.bot-secondary-chat-row')
    assert.ok(row)
    const link = row!.querySelector('button.bot-secondary-chat-link')
    assert.ok(link)
    assert.equal(link!.getAttribute('data-open-bot'), 'bot-recent-collapse')
    assert.equal(link!.getAttribute('data-chat-id'), 'chat-recent')
    assert.equal(link!.getAttribute('data-open-recent-chat'), 'chat-recent')
    assert.ok(row!.querySelector('.chat-origin-avatar-fallback'))
    assert.equal(row!.querySelector('.bot-secondary-chat-title')!.textContent, 'Revisar fila')
    assert.equal(row!.querySelector('.bot-secondary-chat-state')!.textContent, '· há 16h')
    assert.ok(link!.querySelector('.bot-secondary-chat-arrow'))
    assert.equal(row!.textContent.includes('Abrir chat'), false)

    const taskSlot = body!.querySelector(
      '[data-task-checklist-slot="bot-chat:chat-recent"][data-task-checklist-surface="recent"]'
    )
    assert.ok(taskSlot)
    const taskCard = taskSlot!.querySelector('.task-checklist-card')
    assert.ok(taskCard)
    assert.ok(taskCard!.classList.contains('is-collapsed'))
    assert.ok(taskSlot!.textContent.includes('Tarefas'))
    assert.ok(taskSlot!.textContent.includes('5/5'))
    const taskHead = taskSlot!.querySelector('[data-task-checklist-toggle="bot-chat:chat-recent"]')
    assert.ok(taskHead)
    assert.equal(taskHead!.getAttribute('aria-expanded'), 'false')
    clickElement(dom, taskHead!)
    const expandedTaskCard = taskSlot!.querySelector('.task-checklist-card')
    assert.equal(expandedTaskCard!.classList.contains('is-collapsed'), false)
    assert.equal(taskHead!.getAttribute('aria-expanded'), 'true')
    assert.equal(taskHead!.getAttribute('title'), 'Recolher tarefas')
    assert.equal(taskSlot!.querySelectorAll('.task-checklist-item').length, 5)
    assert.equal(taskSlot!.querySelectorAll('.task-checklist-item.is-done').length, 5)

    dom.requests.length = 0
    const titleSpan = link!.querySelector('.bot-secondary-chat-title')
    assert.ok(titleSpan)
    clickElement(dom, titleSpan!)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const openRequest = dom.requests.find((request) => request.name === 'action:open-bot')
    assert.ok(openRequest, 'clique no chat do corpo Recente deveria abrir via action:open-bot')
    assert.deepEqual(openRequest!.input, {
      botId: 'bot-recent-collapse',
      botName: 'Bot Recente',
      folder: 'bot-recent-collapse',
      chatId: 'chat-recent',
      hostId: 'local'
    })
    assert.equal(
      cardOf(dom, 'bot-recent-collapse')
        .querySelector('[data-bot-recent-collapse-toggle="bot-recent-collapse"]')!
        .getAttribute('aria-expanded'),
      'true'
    )

    const pending = cardOf(dom, 'bot-pending-tasks')
    assert.equal(pending.querySelectorAll('[data-bot-recent-collapse-toggle]').length, 0)
    assert.ok(pending.querySelector('[data-bot-home-collapse-toggle="bot-pending-tasks"]'))
    const pendingSlot = pending.querySelector('[data-task-checklist-slot="bot-home:bot-pending-tasks"]')
    assert.ok(pendingSlot)
    assert.equal(pendingSlot!.getAttribute('data-task-checklist-surface'), null)
    assert.ok(pendingSlot!.textContent.includes('Tarefas'))
    assert.ok(pendingSlot!.textContent.includes('2/7'))
    assert.equal(pending.querySelectorAll('[data-task-checklist-surface="recent"]').length, 0)
  } finally {
    dom.dispose()
  }
})
