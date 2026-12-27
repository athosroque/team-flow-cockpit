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
import { HOME_CAP, HOUR, NOW, assertActivityTone, assertNoLegacyArtifacts, brt, cardOf, cleanSeries, clickElement, createDom, home501Bot, home501Rounds, homeRef, homeSession, idleZeroBot, makeBot, makeSnapshot, mountPanelFrame, pillTexts, recentChat, worker } from './bot-card-visibility-test-helpers'

function homeCollapseSnapshot(): TelemetrySnapshot {
  const collapsedWorker = home501Bot('bot-home-collapsed', 'Bot Home Recolhida', {
    liveState: 'working',
    activeWorkers: [
      worker('ctx_collapsed_worker', {
        parentBotId: 'bot-home-collapsed',
        parentBotName: 'Bot Home Recolhida',
        title: 'Worker ativo'
      })
    ]
  })
  const activeHomeRef = homeRef('chat-home-active-hc', NOW - 60_000)
  const activeHome = home501Bot('bot-home-active-hc', 'Bot Home Ativa', {
    liveState: 'working',
    telemetryChat: activeHomeRef,
    latestChat: activeHomeRef,
    activeWorkers: [
      homeSession('bot-home-active-hc', 'Bot Home Ativa'),
      worker('ctx_home_active_worker', {
        parentBotId: 'bot-home-active-hc',
        parentBotName: 'Bot Home Ativa',
        title: 'Worker paralelo'
      })
    ]
  })
  const allIdle = home501Bot('bot-home-idle', 'Bot Home Ociosa')
  return makeSnapshot([collapsedWorker, activeHome, allIdle])
}

test('Melhoria 3 / Item 187: Home ociosa recolhe com resumo em todos os bots inativos e suprime cache miss no cabeçalho; Home ativa mantém card padrão', async () => {
  const dom = createDom(homeCollapseSnapshot())
  try {
    await mountPanelFrame(dom, 'home-collapse')

    const collapsed = cardOf(dom, 'bot-home-collapsed')
    assertActivityTone(collapsed, 'worker')
    assert.deepEqual(pillTexts(collapsed), ['⚡ 1 worker ativo'])
    const toggle = collapsed.querySelector('[data-bot-home-collapse-toggle="bot-home-collapsed"]')
    assert.ok(toggle)
    assert.equal(toggle!.textContent, '▸ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas')
    assert.equal(toggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(collapsed.querySelector('[data-bot-miss-slot="bot-home-collapsed"]')!.textContent, '')
    assert.equal(collapsed.querySelector('[data-bot-home-miss]'), null)
    assert.equal(collapsed.querySelector('.bot-ctx-col'), null)
    assert.equal(collapsed.querySelector('.bot-ctx-ring'), null)
    assert.equal(collapsed.textContent.includes('cache miss'), false)
    assert.equal(collapsed.textContent.includes('⚠'), false)

    clickElement(dom, toggle!)
    const expanded = cardOf(dom, 'bot-home-collapsed')
    const expandedToggle = expanded.querySelector('[data-bot-home-collapse-toggle="bot-home-collapsed"]')
    assert.ok(expandedToggle)
    assert.equal(expandedToggle!.textContent, '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas')
    assert.equal(expandedToggle!.getAttribute('aria-expanded'), 'true')
    const body = expanded.querySelector('.bot-home-collapse-body')
    assert.ok(body)
    const ring = body!.querySelector('[data-ctx-ring="bot-home-collapsed"]')
    assert.ok(ring)
    assert.equal(ring!.getAttribute('data-ctx-tier'), 'green')
    assert.equal(ring!.querySelector('.bot-ctx-ring-val')!.textContent, '5,1%')
    assert.equal(
      body!.querySelector('[data-ctx-readout="bot-home-collapsed"]')!.textContent,
      'Home · ctx 53,2k / 1,05M'
    )
    const homeMiss = body!.querySelector('[data-bot-home-miss="bot-home-collapsed"]')
    assert.ok(homeMiss)
    assert.equal(homeMiss!.textContent, '⚠ 3× cache miss')
    assert.equal(expanded.querySelector('[data-bot-miss-slot="bot-home-collapsed"]')!.textContent, '')
    const collapsedChartToggle = body!.querySelector('[data-bot-chart-toggle="bot-home-collapsed"]')
    assert.ok(collapsedChartToggle)
    assert.equal(collapsedChartToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(body!.querySelector('.bot-chart-area'), null)
    clickElement(dom, collapsedChartToggle!)
    const expandedChartCard = cardOf(dom, 'bot-home-collapsed')
    const chartBody = expandedChartCard.querySelector('.bot-home-collapse-body')
    assert.ok(chartBody)
    assert.equal(
      chartBody!.querySelector('[data-bot-chart-toggle="bot-home-collapsed"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.ok(chartBody!.querySelector('.bot-chart-area'))
    assert.ok(
      chartBody!
        .querySelector('[data-bot-row-foot="bot-home-collapsed"]')!
        .textContent.includes('Home · 13 rodadas')
    )

    const active = cardOf(dom, 'bot-home-active-hc')
    assertActivityTone(active, 'worker')
    assert.deepEqual(pillTexts(active), ['● Home ativa', '⚡ 1 worker ativo'])
    assert.equal(active.querySelectorAll('[data-bot-home-collapse-toggle]').length, 0)
    assert.equal(active.querySelectorAll('[data-bot-home-collapse-slot]').length, 0)
    assert.equal(
      active.querySelector('[data-ctx-readout="bot-home-active-hc"]')!.textContent,
      'Home · ctx 53,2k / 1,05M'
    )
    assert.equal(
      active.querySelector('[data-bot-miss-slot="bot-home-active-hc"]')!.textContent,
      '⚠ 3× cache miss'
    )
    assert.equal(active.querySelector('[data-bot-home-miss]'), null)

    const idle = cardOf(dom, 'bot-home-idle')
    assertActivityTone(idle, 'idle')
    assert.equal(idle.querySelectorAll('[data-bot-home-collapse-toggle]').length, 1)
    const idleToggle = idle.querySelector('[data-bot-home-collapse-toggle="bot-home-idle"]')
    assert.ok(idleToggle)
    assert.equal(idleToggle!.textContent, '▸ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas')
    assert.equal(idleToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(
      idle.querySelector('[data-bot-activity-head="bot-home-idle"]')!.textContent,
      'Home · há 15h (inativa)'
    )
    assert.equal(idle.querySelector('[data-ctx-readout="bot-home-idle"]'), null)
    assert.equal(idle.querySelector('[data-bot-miss-slot="bot-home-idle"]')!.textContent, '')
    assert.equal(idle.querySelector('[data-bot-home-miss]'), null)
    assert.equal(idle.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(idle.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(idle.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)

    clickElement(dom, idleToggle!)
    const idleExpanded = cardOf(dom, 'bot-home-idle')
    assert.equal(
      idleExpanded.querySelector('[data-bot-home-collapse-toggle="bot-home-idle"]')!.textContent,
      '▾ Home (ociosa) · 5,1% · 53,2k / 1,05M · 13 rodadas'
    )
    assert.equal(
      idleExpanded.querySelector('[data-ctx-readout="bot-home-idle"]')!.textContent,
      'Home · ctx 53,2k / 1,05M'
    )
    assert.equal(
      idleExpanded.querySelector('[data-bot-home-miss="bot-home-idle"]')!.textContent,
      '⚠ 3× cache miss'
    )
    assert.equal(idleExpanded.querySelector('[data-bot-miss-slot="bot-home-idle"]')!.textContent, '')
  } finally {
    dom.dispose()
  }
})

function antiRegressionSnapshot(): TelemetrySnapshot {
  const zeroWorkerHome = homeRef('chat-home-zero-worker', NOW - 15 * HOUR)
  const zeroWorker = makeBot({
    id: 'bot-zero-worker',
    name: 'Bot Zero Worker',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: zeroWorkerHome,
    latestChat: zeroWorkerHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_zero_worker', {
        parentBotId: 'bot-zero-worker',
        parentBotName: 'Bot Zero Worker',
        title: 'Worker em Home zerada'
      })
    ],
    lastActivityAtMs: NOW - 15 * HOUR
  })
  const zeroIdle = idleZeroBot('bot-zero-idle', 'Bot Zero Ocioso')
  const fiveOneExpanded = home501Bot('bot-five-one-worker', 'Bot Cinco Um', {
    liveState: 'working',
    activeWorkers: [
      worker('ctx_five_one', {
        parentBotId: 'bot-five-one-worker',
        parentBotName: 'Bot Cinco Um',
        title: 'Worker cinco um'
      })
    ]
  })
  return makeSnapshot([zeroIdle, zeroWorker, fiveOneExpanded])
}

test('Anti-regressão Item 155/PR 52: sem Home limpa, Clean Home, bot-clean-home, pós-/clear, Exportar MD, alerta de modelo ou Xeon', async () => {
  const dom = createDom(antiRegressionSnapshot())
  try {
    await mountPanelFrame(dom, 'anti-regression')
    const zeroIdle = cardOf(dom, 'bot-zero-idle')
    const zeroIdleToggle = zeroIdle.querySelector('[data-bot-home-collapse-toggle="bot-zero-idle"]')
    assert.ok(zeroIdleToggle)
    assert.equal(zeroIdleToggle!.textContent, '▸ Home (ociosa) · 0% · 0 / 1,05M')
    assert.equal(zeroIdleToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(zeroIdle.querySelector('[data-bot-miss-slot="bot-zero-idle"]')!.textContent, '')
    assert.equal(zeroIdle.querySelector('[data-ctx-readout="bot-zero-idle"]'), null)
    assert.equal(zeroIdle.querySelectorAll('.bot-worker-lines').length, 0)
    assert.equal(zeroIdle.querySelectorAll('.bot-delegation-pill-slot').length, 0)
    assert.equal(zeroIdle.querySelectorAll('.bot-delegation-dropdown-slot').length, 0)
    assertNoLegacyArtifacts(zeroIdle, 'ocioso 0% pós-/clear')

    clickElement(dom, zeroIdleToggle!)
    const zeroIdleExpanded = cardOf(dom, 'bot-zero-idle')
    assert.equal(
      zeroIdleExpanded.querySelector('[data-ctx-readout="bot-zero-idle"]')!.textContent,
      'Home · ctx 0 / 1,05M'
    )
    const zeroIdleRing = zeroIdleExpanded.querySelector('[data-ctx-ring="bot-zero-idle"]')
    assert.ok(zeroIdleRing)
    assert.equal(zeroIdleRing!.getAttribute('data-ctx-clean'), '1')
    assert.equal(zeroIdleRing!.querySelector('.bot-ctx-ring-val')!.textContent, '0%')
    assert.equal((zeroIdleRing!.getAttribute('title') ?? '').includes('pós-/clear'), false)
    assert.equal((zeroIdleRing!.getAttribute('title') ?? '').includes('Home limpa'), false)
    assertNoLegacyArtifacts(zeroIdleExpanded, 'ocioso 0% pós-/clear expandido')

    const zeroWorker = cardOf(dom, 'bot-zero-worker')
    const toggle = zeroWorker.querySelector('[data-bot-home-collapse-toggle="bot-zero-worker"]')
    assert.ok(toggle)
    assert.equal(toggle!.textContent, '▸ Home (ociosa) · 0% · 0 / 1,05M')
    assert.equal(toggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(zeroWorker.querySelector('[data-bot-home-miss]'), null)
    assertNoLegacyArtifacts(zeroWorker, 'Home ociosa 0% + worker recolhida')

    clickElement(dom, toggle!)
    const expandedZeroWorker = cardOf(dom, 'bot-zero-worker')
    const body = expandedZeroWorker.querySelector('.bot-home-collapse-body')
    assert.ok(body)
    const ring = body!.querySelector('[data-ctx-ring="bot-zero-worker"]')
    assert.ok(ring)
    assert.equal(ring!.getAttribute('data-ctx-clean'), '1')
    assert.equal(ring!.getAttribute('data-ctx-tier'), 'green')
    assert.equal(ring!.querySelector('.bot-ctx-ring-val')!.textContent, '0%')
    assert.equal(
      body!.querySelector('[data-ctx-readout="bot-zero-worker"]')!.textContent,
      'Home · ctx 0 / 1,05M'
    )
    assert.equal(body!.querySelector('[data-bot-home-miss="bot-zero-worker"]')!.textContent, '')
    assert.equal(expandedZeroWorker.textContent.includes('⚠'), false)
    assert.equal(expandedZeroWorker.querySelector('[data-bot-miss-slot="bot-zero-worker"]')!.textContent, '')
    const workerThread = expandedZeroWorker.querySelector(
      '.thread[data-thread-key="ctx_zero_worker"].is-worker-active.st-worker-active'
    )
    assert.ok(workerThread)
    assert.equal(workerThread!.querySelector('.thread-state')!.textContent, '● rodando · 1m')
    assert.equal(expandedZeroWorker.querySelectorAll('.bot-worker-sub-line').length, 0)
    assert.equal((ring!.getAttribute('title') ?? '').includes('pós-/clear'), false)
    assert.equal((ring!.getAttribute('title') ?? '').includes('Home limpa'), false)
    assertNoLegacyArtifacts(expandedZeroWorker, 'Home ociosa 0% + worker expandida')

    const fiveOne = cardOf(dom, 'bot-five-one-worker')
    clickElement(dom, fiveOne.querySelector('[data-bot-home-collapse-toggle="bot-five-one-worker"]')!)
    const expandedFiveOne = cardOf(dom, 'bot-five-one-worker')
    assert.ok(
      expandedFiveOne
        .querySelector('[data-bot-home-miss="bot-five-one-worker"]')!
        .textContent.includes('⚠ 3× cache miss')
    )
    assertNoLegacyArtifacts(expandedFiveOne, 'Home ociosa 5,1% expandida')

    assertNoLegacyArtifacts(dom.root, 'página completa')
    assert.equal(/xeon/i.test(dom.root.innerHTML), false)
  } finally {
    dom.dispose()
  }
})

test('Regressão Desvio 1: worker concluído não vira "1 worker ativo" e pílula de escopo não duplica o cabeçalho', async () => {
  const doneHome = homeRef('chat-home-reg-done', NOW - 19 * HOUR)
  const doneBot = makeBot({
    id: 'bot-reg-done',
    name: 'Bot Concluído',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: doneHome,
    latestChat: doneHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_reg_done', {
        parentBotId: 'bot-reg-done',
        parentBotName: 'Bot Concluído',
        state: 'succeeded',
        title: 'Worker concluído'
      })
    ],
    lastActivityAtMs: NOW - 19 * HOUR,
    lastActivityAt: brt(NOW - 19 * HOUR)
  })
  const activeHome = homeRef('chat-home-reg-active', NOW - 15 * HOUR)
  const activeBot = makeBot({
    id: 'bot-reg-active',
    name: 'Bot Worker Ativo',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: activeHome,
    latestChat: activeHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      worker('ctx_reg_active', {
        parentBotId: 'bot-reg-active',
        parentBotName: 'Bot Worker Ativo',
        state: 'working',
        title: 'Worker ativo',
        startedAtMs: NOW - 65_000
      })
    ],
    lastActivityAtMs: NOW - 30_000
  })
  const chatHome = homeRef('chat-home-reg-chat', NOW - 15 * HOUR)
  const chatBot = makeBot({
    id: 'bot-reg-chat',
    name: 'Bot Chat Ativo',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: chatHome,
    latestChat: chatHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: home501Rounds(0),
    modelContextLimit: HOME_CAP,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-reg',
      chatId: 'chat-reg',
      title: 'Chat ativo',
      activityAtMs: NOW - 2 * 60_000,
      lastActivityAtMs: NOW - 2 * 60_000,
      activityAt: brt(NOW - 2 * 60_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    })
  })
  const dom = createDom(makeSnapshot([doneBot, activeBot, chatBot]))
  try {
    await mountPanelFrame(dom, 'regressao-desvio-1')

    const doneCard = cardOf(dom, 'bot-reg-done')
    assert.equal(
      doneCard.querySelector('[data-bot-activity-head="bot-reg-done"]')!.textContent,
      'Home · há 19h (inativa)'
    )
    assert.equal(doneCard.textContent.includes('1 worker ativo'), false)
    assert.equal(doneCard.textContent.includes('ativo agora'), false)
    assert.equal(doneCard.querySelectorAll('.bot-scope-count, .bot-scope-fixed').length, 0)
    assert.ok(doneCard.querySelector('.thread.st-done'))

    const activeCard = cardOf(dom, 'bot-reg-active')
    assert.equal(activeCard.querySelector('[data-bot-activity-head="bot-reg-active"]')!.textContent, '⚡ 1 worker ativo')
    assert.equal((activeCard.textContent.match(/1 worker ativo/g) ?? []).length, 1)
    assert.equal(activeCard.textContent.includes('ativo agora'), false)
    assert.equal(activeCard.querySelectorAll('.bot-scope-count, .bot-scope-fixed').length, 0)

    const chatCard = cardOf(dom, 'bot-reg-chat')
    assert.equal(chatCard.querySelector('[data-bot-activity-head="bot-reg-chat"]')!.textContent, '● Novo chat ativo')
    assert.equal(chatCard.textContent.includes('ativo agora'), false)
    assert.equal(chatCard.textContent.includes('1 chat paralelo'), false)
    assert.equal(chatCard.querySelectorAll('.bot-scope-count, .bot-scope-fixed').length, 0)
  } finally {
    dom.dispose()
  }
})

test('Regressão Desvio 2: chat-pai ativo usa tom azul, tempo discreto sem ○ e nunca st-work verde', async () => {
  const buildSnapshotFor = (language: 'pt-BR' | 'en'): TelemetrySnapshot => {
    const home = homeRef('chat-home-reg-child', NOW - 15 * HOUR)
    const bot = makeBot({
      id: 'bot-reg-child',
      name: 'Bot Chat Filho',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: home,
      latestChat: home,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: home501Rounds(0),
      modelContextLimit: HOME_CAP,
      activeWorkers: [
        worker('session:bot-reg-child:chat-filho', {
          parentBotId: 'bot-reg-child',
          parentBotName: 'Bot Chat Filho',
          kind: 'session',
          state: 'working',
          chatId: 'chat-filho',
          title: 'Chat filho ativo',
          fullTitle: 'Chat filho ativo',
          startedAtMs: NOW - 65_000,
          stateStartedAtMs: NOW - 65_000
        })
      ]
    })
    return makeSnapshot([bot], { language })
  }

  for (const [language, expectedLabel, expectedPill] of [
    ['pt-BR', '· há 1m', '● Novo chat ativo'],
    ['en', '· 1m ago', '● Active chat']
  ] as const) {
    const dom = createDom(buildSnapshotFor(language))
    try {
      await mountPanelFrame(dom, `regressao-desvio-2-${language}`)
      const card = cardOf(dom, 'bot-reg-child')
      const thread = card.querySelector('.thread.session.is-chat-active.st-chat-active')
      assert.ok(thread, `${language}: thread.session ativo deveria ter classes azuis`)
      assert.equal(thread!.classList.contains('st-work'), false)
      const state = thread!.querySelector('.bot-secondary-chat-state.bot-secondary-chat-time')
      assert.ok(state)
      assert.equal(state!.classList.contains('is-chat-active'), true)
      assert.equal(state!.textContent, expectedLabel)
      assert.equal(state!.textContent.includes('○'), false)
      assert.equal(thread!.querySelector('.bot-secondary-chat-row')!.getAttribute('data-chat-kind'), 'chat')
      assert.equal(thread!.textContent.includes('Executando'), false)
      assert.equal(thread!.textContent.includes('Working'), false)
      assert.equal(card.querySelectorAll('.thread.session.st-work').length, 0)
      assert.equal(card.querySelector('[data-bot-activity-head="bot-reg-child"]')!.textContent, expectedPill)
      assert.equal(card.textContent.includes('ativo agora'), false)
    } finally {
      dom.dispose()
    }
  }
})

test('Regressão Desvio 3: worker ativo usa tom verde saudável, ⚡ WORKER + ● rodando/● running e não duplica em .bot-worker-sub-line', async () => {
  const buildSnapshotFor = (language: 'pt-BR' | 'en'): TelemetrySnapshot => {
    const home = homeRef('chat-home-reg-worker', NOW - 15 * HOUR)
    const bot = makeBot({
      id: 'bot-reg-worker',
      name: 'Bot Worker',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: home,
      latestChat: home,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: home501Rounds(0),
      modelContextLimit: HOME_CAP,
      activeWorkers: [
        worker('ctx_reg_worker', {
          parentBotId: 'bot-reg-worker',
          parentBotName: 'Bot Worker',
          state: 'working',
          title: 'Worker ativo unificado',
          startedAtMs: NOW - 65_000
        })
      ]
    })
    return makeSnapshot([bot], { language })
  }

  for (const [language, expectedLabel] of [
    ['pt-BR', '● rodando · 1m'],
    ['en', '● running · 1m']
  ] as const) {
    const dom = createDom(buildSnapshotFor(language))
    try {
      await mountPanelFrame(dom, `regressao-desvio-3-${language}`)
      const card = cardOf(dom, 'bot-reg-worker')
      const thread = card.querySelector('.thread.is-worker-active.st-worker-active')
      assert.ok(thread, `${language}: thread de worker ativo deveria ter classes verdes saudáveis`)
      const cardTone = card.getAttribute('data-activity-tone')
      assert.equal(cardTone, 'worker')
      const avatar = card.querySelector('.bot-avatar-hit')
      assert.ok(avatar)
      assert.equal(avatar!.getAttribute('data-activity-tone'), 'worker')
      const dot = card.querySelector('.bot-status-dot')
      assert.ok(dot)
      assert.equal(dot!.getAttribute('data-activity-tone'), 'worker')
      assert.equal(thread!.classList.contains('st-work'), false)
      assert.equal(thread!.querySelector('.bot-worker-sub-tag')!.textContent, '⚡ WORKER #1')
      assert.equal(thread!.querySelectorAll('.bot-worker-sub-tag').length, 1)
      assert.equal(thread!.textContent.includes('⚙ Worker'), false)
      const state = thread!.querySelector('.thread-state.st-worker-active')
      assert.ok(state)
      assert.equal(state!.textContent, expectedLabel)
      assert.equal(thread!.textContent.includes('Executando'), false)
      assert.equal(thread!.textContent.includes('Working'), false)
      assert.equal(card.querySelectorAll('.bot-worker-sub-line').length, 0)
      assert.equal(card.querySelectorAll('.bot-worker-lines').length, 0)
      assert.equal(card.querySelectorAll('.thread.st-work').length, 0)
    } finally {
      dom.dispose()
    }
  }
})
