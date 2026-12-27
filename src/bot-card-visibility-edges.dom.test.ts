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
import { HOME_CAP, HOUR, NOW, assertActivityTone, cardOf, cleanSeries, clickElement, createDom, edge, homeRef, homeSession, item160, makeBot, makeSnapshot, mountPanelFrame, recentChat, roundsSeries, worker } from './bot-card-visibility-test-helpers'
import type { MockNode } from './bot-card-visibility-mock-dom'
import type { PanelDom } from './bot-card-visibility-test-helpers'

function edgeChartSnapshot(): TelemetrySnapshot {
  const homeId = 'chat-home-bot-edge-chart'
  const home = homeRef(homeId, NOW - 60_000)
  const sessionSeries: TokenRoundSeries = {
    rounds: [
      {
        atMs: NOW - 20_000,
        input: 1_000,
        cacheRead: 49_000,
        cacheWrite: 0,
        context: 50_000,
        output: 100
      }
    ],
    total: 1,
    medianContext: 50_000,
    peakContext: 50_000,
    peakRound: 1,
    lastContext: 50_000,
    missCount: 0
  }
  const chartBot = makeBot({
    id: 'bot-edge-chart',
    name: 'Bot Edge Chart',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: roundsSeries(3, 50_000, NOW - 30_000),
    modelContextLimit: HOME_CAP,
    activeWorkers: [
      homeSession('bot-edge-chart', 'Bot Edge Chart', { chatId: homeId }),
      worker('session:bot-edge-chart:handoff-chat', {
        parentBotId: 'bot-edge-chart',
        parentBotName: 'Bot Edge Chart',
        kind: 'session',
        chatId: 'handoff-chat',
        homeChat: false,
        state: 'working',
        rawState: 'working',
        title: 'Dev: Handoff em execução',
        fullTitle: 'Dev: Handoff em execução',
        startedAtMs: NOW - 60_000,
        stateStartedAtMs: NOW - 60_000,
        rounds: sessionSeries
      })
    ]
  })
  return makeSnapshot([chartBot])
}

test('Item 162 edge 2: gráfico interno de thread/chat inicia recolhido, abre no clique e recolhe em visibilitychange/pagehide junto com o da Home', async () => {
  const dom = createDom(edgeChartSnapshot())
  try {
    dom.setVisibility('visible', false)
    await mountPanelFrame(dom, 'edge-thread-chart')
    const threadKey = 'session:bot-edge-chart:handoff-chat'
    let card = cardOf(dom, 'bot-edge-chart')
    const homeToggle = card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')
    assert.ok(homeToggle)
    assert.equal(homeToggle!.getAttribute('aria-expanded'), 'false')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 0)

    const threadPillSelector = `.thread[data-thread-key="${threadKey}"] [data-toggle-thread-chart="${threadKey}"]`
    assert.ok(card.querySelector(threadPillSelector))
    assert.equal(card.querySelector(threadPillSelector)!.getAttribute('aria-expanded'), 'false')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 0)
    assert.equal(card.querySelector(`.thread[data-thread-key="${threadKey}"] .worker-telemetry`), null)

    clickElement(dom, card.querySelector(threadPillSelector)!)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(card.querySelector(threadPillSelector)!.getAttribute('aria-expanded'), 'true')
    assert.ok(card.querySelector(`.thread[data-thread-key="${threadKey}"] .thread-chart-panel`))
    assert.ok(
      card.querySelector(`.thread[data-thread-key="${threadKey}"] .thread-chart-telemetry`)
    )
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 1)
    assert.equal(card.querySelector(`.thread[data-thread-key="${threadKey}"] .worker-telemetry`), null)

    clickElement(dom, card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(
      card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!.getAttribute('aria-expanded'),
      'true'
    )
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 2)

    dom.setVisibility('hidden', true)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(
      card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!.getAttribute('aria-expanded'),
      'false'
    )
    assert.equal(card.querySelector(threadPillSelector)!.getAttribute('aria-expanded'), 'false')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 0)

    dom.setVisibility('visible', true)
    card = cardOf(dom, 'bot-edge-chart')
    clickElement(dom, card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!)
    card = cardOf(dom, 'bot-edge-chart')
    clickElement(dom, card.querySelector(threadPillSelector)!)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 2)

    // patchTelemetryDom (mesma revisão) reconcilia in-place sem fechar o painel do Gráfico.
    const sameRevision = JSON.parse(JSON.stringify(edgeChartSnapshot())) as TelemetrySnapshot
    dom.emitSnapshot(sameRevision)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 2)
    assert.equal(card.querySelector(threadPillSelector)!.getAttribute('aria-expanded'), 'true')
    assert.ok(card.querySelector(`.thread[data-thread-key="${threadKey}"] .thread-chart-panel`))

    dom.emitPageHide()
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 0)
    assert.equal(
      card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!.getAttribute('aria-expanded'),
      'false'
    )
    assert.equal(card.querySelector(threadPillSelector)!.getAttribute('aria-expanded'), 'false')

    const next = JSON.parse(JSON.stringify(edgeChartSnapshot())) as TelemetrySnapshot
    next.revision = 2
    next.generatedAtMs = NOW + 1_000
    dom.emitSnapshot(next)
    card = cardOf(dom, 'bot-edge-chart')
    assert.equal(card.querySelectorAll('.bot-chart-area').length, 0)
    assert.equal(
      card.querySelector('[data-bot-chart-toggle="bot-edge-chart"]')!.getAttribute('aria-expanded'),
      'false'
    )
    const refreshedThreadPill = card.querySelector(threadPillSelector)
    if (refreshedThreadPill) {
      assert.equal(refreshedThreadPill.getAttribute('aria-expanded'), 'false')
    }
  } finally {
    dom.setVisibility('hidden', true)
    dom.dispose()
  }
})

function edgePolishSnapshot(): TelemetrySnapshot {
  const longPedido =
    'Revisar o pedido do card com reticências limpas sem cortar palavra ao meio no meio do texto exibido, mantendo o restante do contexto para garantir que o truncamento aconteça de forma legível no card do bot FIM-PEDIDO'
  const shortPedido = 'Ajustar o card do bot'
  const externalHome = homeRef('chat-home-edge-external', NOW - 15 * HOUR)
  const externalSender = makeBot({
    id: 'bot-edge-external',
    name: 'Edge Externo',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: externalHome,
    latestChat: externalHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    modelContextLimit: HOME_CAP,
    openItemsCount: 1,
    lastActivityAtMs: NOW - 15 * HOUR
  })
  const externalTarget = makeBot({
    id: 'bot-edge-ext-target',
    name: 'Alvo-Edge',
    folder: 'alvo-edge',
    liveState: 'working',
    activeWorkers: [
      worker('ctx_edge_170', {
        parentBotId: 'bot-edge-ext-target',
        parentBotName: 'Alvo-Edge',
        itemNumber: 170,
        title: 'Executar item 170 no alvo',
        state: 'working',
        startedAtMs: NOW - 60_000
      })
    ]
  })
  const externalItem = item160({
    number: 170,
    title: 'Item delegado externo',
    ownerBotId: 'bot-edge-external',
    ownerBotName: 'Edge Externo',
    assigneeBotName: 'Alvo-Edge',
    linkedDispatches: ['ctx_edge_170']
  })

  const localHome = homeRef('chat-home-edge-local', NOW - 15 * HOUR)
  const localSender = makeBot({
    id: 'bot-edge-local',
    name: 'Edge Local',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: localHome,
    latestChat: localHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    modelContextLimit: HOME_CAP,
    openItemsCount: 1,
    lastActivityAtMs: NOW - 20_000,
    activeWorkers: [
      worker('ctx_edge_local', {
        parentBotId: 'bot-edge-local',
        parentBotName: 'Edge Local',
        title: 'Worker local edge',
        state: 'working',
        startedAtMs: NOW - 60_000
      })
    ]
  })
  const localTarget = makeBot({
    id: 'bot-edge-local-target',
    name: 'Alvo-Local-Edge',
    folder: 'alvo-local-edge',
    liveState: 'working',
    activeWorkers: [
      worker('ctx_edge_171', {
        parentBotId: 'bot-edge-local-target',
        parentBotName: 'Alvo-Local-Edge',
        itemNumber: 171,
        title: 'Executar item 171 no alvo',
        state: 'working',
        startedAtMs: NOW - 60_000
      })
    ]
  })
  const localItem = item160({
    number: 171,
    title: 'Item local com delegação',
    ownerBotId: 'bot-edge-local',
    ownerBotName: 'Edge Local',
    assigneeBotName: 'Alvo-Local-Edge',
    linkedDispatches: ['ctx_edge_171']
  })

  const longHome = homeRef('chat-home-edge-long', NOW - 30 * 60_000)
  const longBot = makeBot({
    id: 'bot-edge-long',
    name: 'Edge Longo',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: longHome,
    latestChat: longHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    modelContextLimit: HOME_CAP,
    chatLastAsked: longPedido,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-edge-long',
      chatId: 'chat-edge-long',
      title: 'Chat antigo longo'
    }),
    lastActivityAtMs: NOW - 30 * 60_000
  })
  const shortHome = homeRef('chat-home-edge-short', NOW - 30 * 60_000)
  const shortBot = makeBot({
    id: 'bot-edge-short',
    name: 'Edge Curto',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    telemetryChat: shortHome,
    latestChat: shortHome,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatRounds: cleanSeries(NOW - HOUR),
    modelContextLimit: HOME_CAP,
    chatLastAsked: shortPedido,
    recentNonHomeChat: recentChat({
      sessionId: 'chat-edge-short',
      chatId: 'chat-edge-short',
      title: 'Chat antigo curto'
    }),
    lastActivityAtMs: NOW - 30 * 60_000
  })

  const edges: FlowEdge[] = [
    edge({
      id: 'stage:local:bot-edge-external:170:autor',
      fromBotId: 'bot-edge-external',
      toBotId: 'bot-edge-ext-target',
      itemNumber: 170
    }),
    edge({
      id: 'worker:ctx_edge_170',
      fromBotId: 'bot-edge-external',
      toBotId: 'bot-edge-ext-target',
      itemNumber: 170,
      kind: 'worker-delegation',
      label: 'ctx_edge_170 · Local'
    }),
    edge({
      id: 'stage:local:bot-edge-local:171:autor',
      fromBotId: 'bot-edge-local',
      toBotId: 'bot-edge-local-target',
      itemNumber: 171
    }),
    edge({
      id: 'worker:ctx_edge_171',
      fromBotId: 'bot-edge-local',
      toBotId: 'bot-edge-local-target',
      itemNumber: 171,
      kind: 'worker-delegation',
      label: 'ctx_edge_171 · Local'
    })
  ]
  return makeSnapshot(
    [externalSender, externalTarget, localSender, localTarget, longBot, shortBot],
    { items: [externalItem, localItem], edges }
  )
}

test('Item 162 edge 3: avatar neutro só com delegação externa, ativo com worker local, Pedido curto/longo e tag única ⚡ WORKER #N', async () => {
  const dom = createDom(edgePolishSnapshot())
  try {
    await mountPanelFrame(dom, 'edge-polish')

    const external = cardOf(dom, 'bot-edge-external')
    assertActivityTone(external, 'idle')
    assert.equal(external.querySelector('.bot-status-dot.st-idle') !== null, true)
    assert.equal(external.querySelector('.bot-status-dot.st-work'), null)
    assert.equal(external.querySelector('.bot-status-dot.st-rev'), null)
    assert.equal(external.querySelector('.bot-status-dot.st-wait'), null)
    assert.equal(external.getAttribute('data-bot-visual-state'), 'idle')
    assert.ok(external.querySelector('.bot-name-line .bot-delegation-toggle'))
    const externalToggle = external.querySelector('.bot-delegation-toggle')!
    assert.ok(externalToggle.textContent.includes('Alvo-Edge'))
    assert.ok(externalToggle.textContent.includes('⚡ 1w'))
    assert.equal(externalToggle.textContent.includes('Em execução via'), false)
    assert.equal(external.querySelectorAll('.bot-state-work').length, 0)

    const local = cardOf(dom, 'bot-edge-local')
    assertActivityTone(local, 'worker')
    assert.ok(local.querySelector('.bot-status-dot.st-work'))
    assert.ok(local.querySelector('.bot-name-line .bot-delegation-toggle'))
    const localToggle = local.querySelector('.bot-delegation-toggle')!
    assert.ok(localToggle.textContent.includes('Alvo-Local-Edge'))
    assert.ok(localToggle.textContent.includes('⚡ 1w'))
    assert.equal(localToggle.textContent.includes('Em execução via'), false)
    const localThread = local.querySelector('.thread.is-worker-active.st-worker-active')
    assert.ok(localThread)
    assert.equal(localThread!.querySelectorAll('.bot-worker-sub-tag').length, 1)
    assert.equal(localThread!.querySelector('.bot-worker-sub-tag')!.textContent, '⚡ WORKER #1')
    assert.equal(localThread!.textContent.includes('⚙ Worker'), false)

    const longCard = cardOf(dom, 'bot-edge-long')
    const longToggle = longCard.querySelector('[data-bot-home-collapse-toggle="bot-edge-long"]')
    assert.ok(longToggle)
    assert.equal(
      longCard.querySelector('.bot-home-prompt-text'),
      null,
      'Home recolhida por padrão não deve expor o Pedido antes da expansão'
    )
    clickElement(dom, longToggle!)
    const longExpanded = cardOf(dom, 'bot-edge-long')
    const longText = longExpanded.querySelector('.bot-home-prompt-text')!.textContent
    assert.equal(longText.endsWith('…'), true)
    assert.equal(Array.from(longText).length <= 120, true)
    assert.equal(longText.includes('FIM-PEDIDO'), false)
    assert.equal(longText.startsWith('Revisar o pedido do card'), true)
    assert.ok(
      (longExpanded.querySelector('.bot-home-prompt')!.getAttribute('title') ?? '').includes('FIM-PEDIDO')
    )

    const shortCard = cardOf(dom, 'bot-edge-short')
    const shortToggle = shortCard.querySelector('[data-bot-home-collapse-toggle="bot-edge-short"]')
    assert.ok(shortToggle)
    clickElement(dom, shortToggle!)
    const shortExpanded = cardOf(dom, 'bot-edge-short')
    const shortText = shortExpanded.querySelector('.bot-home-prompt-text')!.textContent
    assert.equal(shortText, 'Ajustar o card do bot')
    assert.equal(shortText.includes('…'), false)
  } finally {
    dom.dispose()
  }
})

function evaluateScenarioChecks(
  dom: PanelDom,
  checks: Array<Record<string, any>>
): Array<{ id: string; ok: boolean; issues: string[] }> {
  return checks.map((check) => {
    const issues: string[] = []
    let scopeEl: MockNode | null = null
    if (check.scopeBot) {
      scopeEl = dom.root.querySelector(`.bot-card[data-bot-card="${check.scopeBot}"]`)
      if (!scopeEl) issues.push(`card do bot ausente: ${check.scopeBot}`)
    }
    const searchRoot = check.scopeBot ? scopeEl : dom.root
    let nodes: MockNode[] = []
    if (searchRoot) {
      nodes = searchRoot.querySelectorAll(String(check.selector))
      if (scopeEl && scopeEl.matches(String(check.selector))) nodes.unshift(scopeEl)
    }
    const count = nodes.length
    const texts = nodes.map((node) => node.textContent.replace(/\s+/g, ' ').trim())
    const combined = texts.join(' | ')
    if (check.count !== undefined && count !== check.count) {
      issues.push(`count ${count} !== ${check.count}`)
    }
    if (check.minCount !== undefined && count < check.minCount) {
      issues.push(`count ${count} < ${check.minCount}`)
    }
    if (check.maxCount !== undefined && count > check.maxCount) {
      issues.push(`count ${count} > ${check.maxCount}`)
    }
    for (const needle of (check.textIncludes ?? []) as string[]) {
      if (!combined.includes(needle)) issues.push(`texto não contém "${needle}"`)
    }
    for (const needle of (check.textNotIncludes ?? []) as string[]) {
      if (combined.includes(needle)) issues.push(`texto contém "${needle}"`)
    }
    for (const [name, value] of Object.entries(
      (check.attrs ?? {}) as Record<string, string>
    )) {
      if (!nodes.some((node) => node.getAttribute(name) === value)) {
        issues.push(`atributo ${name} !== ${value}`)
      }
    }
    for (const [name, needle] of Object.entries(
      (check.attrIncludes ?? {}) as Record<string, string>
    )) {
      if (!nodes.some((node) => (node.getAttribute(name) ?? '').includes(needle))) {
        issues.push(`atributo ${name} não contém "${needle}"`)
      }
    }
    for (const [name, needle] of Object.entries(
      (check.attrNotIncludes ?? {}) as Record<string, string>
    )) {
      if (nodes.some((node) => (node.getAttribute(name) ?? '').includes(needle))) {
        issues.push(`atributo ${name} contém "${needle}"`)
      }
    }
    return { id: String(check.id ?? check.selector), ok: issues.length === 0, issues }
  })
}

const HANDOFF_DONE_STRUCTURE_CHECK_IDS = new Set([
  'clean-tree-two-children',
  'clean-tree-alert-child-amber-dot',
  'clean-tree-single-last-child',
  'retorno-same-worktree-two-children'
])

test('UI Audit fixtures: cenários e checks anti-regressão renderizam sem falhas no painel real', async () => {
  const scenarios = loadScenarios()
  const validatedIds = [
    'clean-home-idle',
    'worker-plus-chat-running',
    'parallel-chat-running',
    'home-active-with-chart',
    'narrow-vs-wide',
    'light-theme-and-en',
    'bot-card-visibility'
  ]
  const realDateNow = Date.now
  for (const scenario of scenarios) {
    if (!validatedIds.includes(scenario.id)) continue
    const dom = createDom(scenario.snapshot as unknown as TelemetrySnapshot, {
      roundDetailsBySession: scenario.roundDetailsBySession as
        | Record<string, unknown>
        | undefined
    })
    Date.now = () => scenario.nowMs
    try {
      await mountPanelFrame(dom, `fixture-${scenario.id}`)
      for (const dispatchId of scenario.setup?.expandThreads ?? []) {
        const toggle = dom.root.querySelector(
          `.thread[data-thread-key="${dispatchId}"] .thread-toggle`
        )
        assert.ok(toggle, `${scenario.id}: toggle da thread ausente para ${dispatchId}`)
        clickElement(dom, toggle!)
      }
      for (const probe of getClickProbes(scenario.id) as Array<Record<string, any>>) {
        if (probe.kind !== 'static' && probe.kind !== 'toggle') continue
        const el = dom.root.querySelector(String(probe.selector))
        assert.ok(el, `${scenario.id}: probe ${probe.id} não encontrou ${probe.selector}`)
        clickElement(dom, el!)
      }
      for (const botId of scenario.setup?.expandCharts ?? []) {
        const toggle = dom.root.querySelector(
          `.bot-card[data-bot-card="${botId}"] [data-bot-chart-toggle]`
        )
        assert.ok(toggle, `${scenario.id}: toggle de gráfico ausente para ${botId}`)
        clickElement(dom, toggle!)
      }
      for (const selector of scenario.setup?.clickAfterProbes ?? []) {
        if (String(selector).includes('[data-toggle-thread-tasks]')) continue
        const el = dom.root.querySelector(String(selector))
        assert.ok(el, `${scenario.id}: alvo pós-probes ausente para ${selector}`)
        clickElement(dom, el!)
      }
      for (const probe of getRoundDetailProbes(scenario.id)) {
        const el = dom.root.querySelector(String(probe.selector))
        assert.ok(el, `${scenario.id}: probe ${probe.id} não encontrou ${probe.selector}`)
        clickElement(dom, el!)
        for (
          let turn = 0;
          turn < 12 && !dom.root.querySelector('.round-tools-popover .round-tool-row');
          turn += 1
        ) {
          await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
        }
      }
      if (scenario.id === 'bot-card-visibility') {
        const doneKeys = Array.from(
          new Set(
            dom.root
              .querySelectorAll('[data-toggle-handoff-done]')
              .map((el) => el.getAttribute('data-toggle-handoff-done') ?? '')
              .filter(Boolean)
          )
        )
        for (const key of doneKeys) {
          const toggle = dom.root.querySelector(`[data-toggle-handoff-done="${key}"]`)
          if (toggle) clickElement(dom, toggle)
        }
        assert.equal(
          dom.root.querySelectorAll('.bot-chat-done-toggle.is-expanded').length,
          doneKeys.length,
          'bot-card-visibility: ondas concluídas devem expandir no clique'
        )
      }
      const results = evaluateScenarioChecks(dom, scenario.checks as Array<Record<string, any>>)
        .filter(
          (result) =>
            !(
              scenario.id === 'bot-card-visibility' &&
              HANDOFF_DONE_STRUCTURE_CHECK_IDS.has(result.id)
            )
        )
      const failed = results.filter((result) => !result.ok)
      assert.equal(
        failed.length,
        0,
        `${scenario.id}: checks falharam: ${failed
          .map((failure) => `${failure.id} [${failure.issues.join('; ')}]`)
          .join(' | ')}`
      )
      for (const botId of scenario.expectedBotIds as string[]) {
        assert.ok(dom.root.querySelector(`[data-bot-card="${botId}"]`), `${scenario.id}: bot ${botId} ausente`)
      }
      if (scenario.id === 'bot-card-visibility') {
        for (const selector of BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS) {
          assert.ok(dom.root.querySelector(selector), `bot-card-visibility: elemento ${selector} ausente`)
        }
      }
      assert.equal(
        /Home limpa|Clean Home|bot-clean-home/.test(dom.root.innerHTML),
        false,
        `${scenario.id}: legado Home limpa reapareceu`
      )
    } finally {
      Date.now = realDateNow
      dom.dispose()
    }
  }
})
