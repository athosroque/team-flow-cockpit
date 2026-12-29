import { assert, test } from 'orca/testing'
import type { BotNode, TaskFlowItem, TelemetrySnapshot, WorkerExecution } from './types'
import { panelState } from './panel/state'
import { FOCUS_KEY, NOW, clickDom, createDom, makeBot, mountPanelFrameFresh, rounds, sliceCard, tokens } from './panel-frame-dom-test-helpers'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

function worker(botId: string, botName: string, dispatchId: string): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    parentBotId: botId,
    parentBotName: botName,
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceId: `ws-${dispatchId}`,
    workspaceLabel: `ws-${dispatchId}`,
    state: 'working',
    startedAtMs: NOW - 60_000,
    lastOutputAtMs: NOW - 5_000
  }
}

function item(
  number: number,
  ownerBotId: string,
  title: string,
  status: TaskFlowItem['status'],
  updatedAtMs = NOW - 60_000
): TaskFlowItem {
  return {
    number,
    title,
    ownerBotId,
    ownerBotName: 'Bot do time',
    currentStage: 'autor',
    nextStepLabel: 'Seguir fluxo',
    status,
    progressPct: 30,
    linkedDispatches: [],
    updatedAtMs,
    createdAtMs: updatedAtMs
  }
}

function baseSnapshot(): TelemetrySnapshot {
  const runBot = makeBot({
    id: 'bot-run',
    name: 'Bot Alfa',
    liveState: 'working',
    activeWorkers: [worker('bot-run', 'Bot Alfa', 'ctx_run')],
    chatLastActivityAtMs: NOW - 10_000,
    lastActivityAtMs: NOW - 10_000
  })
  const pendingRecent = makeBot({
    id: 'bot-pend-1',
    name: 'Bot Beta',
    liveState: 'idle',
    recentNonHomeChat: {
      sessionId: 'chat-pend-1',
      chatId: 'chat-pend-1',
      title: '  Revisar <b>layout</b> & testes\u0000  ',
      hostId: 'local',
      roundsCount: 2,
      activityAtMs: NOW - 4 * 60_000,
      lastActivityAtMs: NOW - 4 * 60_000,
      isActive: true,
      status: 'recent'
    },
    chatLastActivityAtMs: NOW - 4 * 60_000,
    lastActivityAtMs: NOW - 4 * 60_000
  })
  const pendingItem = makeBot({
    id: 'bot-pend-2',
    name: 'Bot Gama',
    liveState: 'idle',
    chatLastActivityAtMs: NOW - 2 * HOUR_MS,
    lastActivityAtMs: NOW - 2 * HOUR_MS
  })
  const restingOld = makeBot({
    id: 'bot-rest-old',
    name: 'Bot Delta',
    liveState: 'idle',
    chatLastActivityAtMs: NOW - 5 * DAY_MS,
    lastActivityAtMs: NOW - 5 * DAY_MS
  })
  const restingDone = makeBot({
    id: 'bot-rest-done',
    name: 'Bot Épsilon',
    liveState: 'idle',
    chatLastActivityAtMs: NOW - 3 * HOUR_MS,
    lastActivityAtMs: NOW - 3 * HOUR_MS
  })
  const restingHistory = makeBot({
    id: 'bot-rest-history',
    name: 'Bot Zeta',
    liveState: 'idle',
    chatScopeLabel: 'Home',
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatTokens: tokens({ input: 1_000, output: 200, cacheRead: 4_000 }),
    chatRounds: rounds([30_000, 32_000], NOW - 2 * DAY_MS),
    modelContextLimit: 200_000,
    chatLastActivityAtMs: NOW - 2 * DAY_MS,
    lastActivityAtMs: NOW - 2 * DAY_MS
  })
  return {
    generatedAtMs: NOW,
    revision: 1,
    language: 'pt-BR',
    ownerName: 'Operador',
    bots: [runBot, pendingRecent, pendingItem, restingOld, restingDone, restingHistory],
    sessionBots: {},
    items: [
      item(201, 'bot-pend-1', 'Item aberto Beta', 'in-progress', NOW - 8 * 60_000),
      item(202, 'bot-pend-2', 'Ajustar contrato do painel', 'waiting', NOW - 30_000),
      item(203, 'bot-pend-2', 'Item concluído antigo', 'done', NOW - 9 * HOUR_MS),
      item(204, 'bot-rest-done', 'Item somente concluído', 'done', NOW - 2 * DAY_MS),
      item(
        205,
        'bot-rest-done',
        'Item cancelado',
        'cancelled' as unknown as TaskFlowItem['status'],
        NOW - DAY_MS
      )
    ],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 1,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

test('Modo Foco DOM: switch no cabeçalho, duas densidades, linha compacta expansível, gaveta de repouso e EN', async () => {
  const dom = createDom(baseSnapshot())
  try {
    await mountPanelFrameFresh('focus-mode')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    let html = dom.root.innerHTML
    assert.ok(html.includes('cockpit'))

    // 1) Modo Foco desligado: lista completa normal, switch desligado e sem gaveta.
    assert.ok(html.includes('data-toggle-focus-mode="1"'))
    assert.ok(html.includes('data-dom-key="focus-toggle"'))
    assert.ok(html.includes('role="switch"'))
    assert.ok(html.includes('aria-checked="false"'))
    assert.ok(html.includes('>Modo Foco</span>'))
    assert.equal(html.includes('data-bot-card="bot-run"'), true)
    assert.equal(html.includes('data-bot-card="bot-pend-1"'), true)
    assert.equal(html.includes('data-bot-card="bot-pend-2"'), true)
    assert.equal(html.includes('data-bot-card="bot-rest-old"'), true)
    assert.equal(html.includes('data-bot-card="bot-rest-done"'), true)
    assert.equal(html.includes('data-bot-card="bot-rest-history"'), true)
    assert.equal(html.includes('data-focus-rest-drawer="1"'), false)
    assert.equal(html.includes('focus-hidden-count'), false)
    assert.ok(sliceCard(html, 'bot-rest-old').includes('data-idle-compact="1"'))
    assert.ok(html.includes('6 de 6 visíveis'))

    // 2) Ligar Modo Foco: running full, pending compacto, resting fora da grade e na gaveta.
    clickDom(dom, { toggleFocusMode: '1' })
    html = dom.root.innerHTML
    assert.equal(panelState.focusMode, true)
    assert.equal(dom.storage.get(FOCUS_KEY), '1')
    assert.ok(html.includes('aria-checked="true"'))
    assert.ok(html.includes('Modo Foco · Ativos + Itens'))
    assert.ok(html.includes('Ativos + Itens'))
    assert.ok(html.includes('1 rodando · 2 com pendência · 3 em repouso'))
    assert.ok(html.includes('role="switch"'))

    const runningCard = sliceCard(html, 'bot-run')
    assert.ok(runningCard.includes('bot-focus-running'))
    assert.ok(runningCard.includes('bot-head'))
    assert.equal(runningCard.includes('data-focus-pending-row='), false)

    const pendingRecentCard = sliceCard(html, 'bot-pend-1')
    assert.ok(pendingRecentCard.includes('bot-focus-pending-row'))
    assert.ok(pendingRecentCard.includes('data-focus-pending-row="bot-pend-1"'))
    assert.ok(pendingRecentCard.includes('data-focus-density="compact"'))
    assert.ok(pendingRecentCard.includes('data-open-bot="bot-pend-1"'))
    assert.ok(pendingRecentCard.includes('1 item'))
    assert.ok(pendingRecentCard.includes('Revisar &lt;b&gt;layout&lt;/b&gt; &amp; testes'))
    assert.equal(pendingRecentCard.includes('<b>layout</b>'), false)
    assert.ok(pendingRecentCard.includes('data-relative-at="'))
    assert.ok(pendingRecentCard.includes('data-toggle-focus-pending="bot-pend-1"'))
    assert.ok(pendingRecentCard.includes('aria-expanded="false"'))
    assert.ok(pendingRecentCard.includes('▸'))
    assert.equal(pendingRecentCard.includes('Home (ociosa)'), false)
    assert.equal(pendingRecentCard.includes('deepseek-v4.1-flash'), false)
    assert.equal(pendingRecentCard.includes('bot-compact-model'), false)

    const pendingItemCard = sliceCard(html, 'bot-pend-2')
    assert.ok(pendingItemCard.includes('data-focus-pending-row="bot-pend-2"'))
    assert.ok(pendingItemCard.includes('Ajustar contrato do painel'))
    assert.ok(pendingItemCard.includes('1 item'))
    assert.equal(pendingItemCard.includes('Home (ociosa)'), false)

    assert.equal(html.includes('data-bot-card="bot-rest-old"'), false)
    assert.equal(html.includes('data-bot-card="bot-rest-done"'), false)
    assert.equal(html.includes('data-bot-card="bot-rest-history"'), false)
    assert.ok(html.includes('data-focus-rest-drawer="1"'))
    assert.ok(html.includes('data-dom-key="focus-rest-drawer"'))
    assert.ok(html.includes('3 bots em repouso'))
    assert.ok(html.includes('Mostrar ▾'))
    assert.ok(html.includes('focus-rest-avatars'))
    assert.equal(html.includes('2 ocultos'), false)

    // 3) Expandir linha compacta pelo caret e recolher no segundo clique mantendo Modo Foco ligado.
    clickDom(dom, { toggleFocusPending: 'bot-pend-1' })
    html = dom.root.innerHTML
    assert.equal(panelState.focusMode, true)
    assert.equal(panelState.expandedFocusPendingBots.has('bot-pend-1'), true)
    assert.equal(dom.storage.get(FOCUS_KEY), '1')
    assert.ok(html.includes('aria-checked="true"'))
    const expandedPending = sliceCard(html, 'bot-pend-1')
    assert.ok(expandedPending.includes('bot-focus-pending-expanded'))
    assert.equal(expandedPending.includes('data-focus-density="compact"'), false)
    assert.equal(expandedPending.includes('data-focus-pending-row='), false)
    assert.ok(expandedPending.includes('bot-head'))
    assert.ok(expandedPending.includes('Recolher ▴'))
    assert.ok(expandedPending.includes('data-toggle-focus-pending="bot-pend-1"'))
    assert.ok(expandedPending.includes('aria-expanded="true"'))
    assert.ok(html.includes('1 rodando · 2 com pendência · 3 em repouso'))

    clickDom(dom, { toggleFocusPending: 'bot-pend-1' })
    html = dom.root.innerHTML
    const collapsedAgain = sliceCard(html, 'bot-pend-1')
    assert.ok(collapsedAgain.includes('bot-focus-pending-row'))
    assert.ok(collapsedAgain.includes('data-focus-density="compact"'))
    assert.ok(collapsedAgain.includes('aria-expanded="false"'))
    assert.equal(panelState.focusMode, true)
    assert.equal(panelState.expandedFocusPendingBots.has('bot-pend-1'), false)
    assert.equal(dom.storage.get(FOCUS_KEY), '1')

    // Clique na linha compacta (fora de botão/seleção) também expande e recolhe.
    clickDom(dom, { focusPendingRow: 'bot-pend-2' })
    html = dom.root.innerHTML
    const rowExpanded = sliceCard(html, 'bot-pend-2')
    assert.equal(panelState.focusMode, true)
    assert.equal(panelState.expandedFocusPendingBots.has('bot-pend-2'), true)
    assert.ok(rowExpanded.includes('bot-focus-pending-expanded'))
    assert.ok(rowExpanded.includes('Recolher ▴'))
    assert.equal(dom.storage.get(FOCUS_KEY), '1')
    clickDom(dom, { toggleFocusPending: 'bot-pend-2' })
    html = dom.root.innerHTML
    assert.ok(sliceCard(html, 'bot-pend-2').includes('bot-focus-pending-row'))

    // 4) Gaveta de repouso abre/fecha inline sem desligar o Modo Foco.
    clickDom(dom, { toggleFocusRestDrawer: '1' })
    html = dom.root.innerHTML
    assert.equal(panelState.focusMode, true)
    assert.equal(panelState.focusRestDrawerOpen, true)
    assert.equal(dom.storage.get(FOCUS_KEY), '1')
    assert.ok(html.includes('aria-checked="true"'))
    assert.ok(html.includes('Ocultar ▴'))
    assert.ok(html.includes('data-focus-rest-drawer-body="1"'))
    assert.ok(html.includes('data-bot-card="bot-rest-old"'))
    assert.ok(html.includes('data-bot-card="bot-rest-done"'))
    assert.ok(html.includes('data-bot-card="bot-rest-history"'))
    assert.ok(html.includes('1 rodando · 2 com pendência · 3 em repouso'))
    clickDom(dom, { toggleFocusRestDrawer: '1' })
    html = dom.root.innerHTML
    assert.equal(panelState.focusMode, true)
    assert.equal(panelState.focusRestDrawerOpen, false)
    assert.equal(dom.storage.get(FOCUS_KEY), '1')
    assert.ok(html.includes('Mostrar ▾'))
    assert.equal(html.includes('data-focus-rest-drawer-body="1"'), false)
    assert.equal(html.includes('data-bot-card="bot-rest-old"'), false)

    // 5) Desligar Modo Foco limpa expansões/gaveta e volta à lista completa normal.
    clickDom(dom, { toggleFocusPending: 'bot-pend-1' })
    clickDom(dom, { toggleFocusRestDrawer: '1' })
    clickDom(dom, { toggleFocusMode: '1' })
    html = dom.root.innerHTML
    assert.equal(panelState.focusMode, false)
    assert.equal(panelState.expandedFocusPendingBots.size, 0)
    assert.equal(panelState.focusRestDrawerOpen, false)
    assert.equal(dom.storage.get(FOCUS_KEY), '0')
    assert.ok(html.includes('aria-checked="false"'))
    assert.ok(html.includes('6 de 6 visíveis'))
    assert.equal(html.includes('data-focus-rest-drawer="1"'), false)
    assert.equal(html.includes('bot-focus-pending-row'), false)
    assert.ok(sliceCard(html, 'bot-rest-old').includes('data-idle-compact="1"'))
    assert.ok(sliceCard(html, 'bot-pend-1').includes('Home (ociosa)'))
    assert.ok(html.includes('data-bot-card="bot-rest-history"'))

    // Religar começa limpo (pendências recolhidas e gaveta fechada).
    clickDom(dom, { toggleFocusMode: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('aria-checked="true"'))
    assert.ok(html.includes('data-focus-density="compact"'))
    assert.equal(html.includes('data-focus-rest-drawer-body="1"'), false)
    assert.ok(html.includes('Mostrar ▾'))

    // 6) Estado tudo em repouso: vazio discreto no grid + gaveta expansível inline.
    const onlyRest = baseSnapshot()
    onlyRest.revision = 2
    onlyRest.bots = onlyRest.bots.filter((bot) => bot.id === 'bot-rest-old' || bot.id === 'bot-rest-done')
    onlyRest.items = onlyRest.items.filter((entry) => entry.ownerBotId === 'bot-rest-done')
    dom.emitSnapshot(onlyRest)
    html = dom.root.innerHTML
    assert.ok(html.includes('2 em repouso'))
    assert.ok(html.includes('Nenhum bot rodando ou com pendência no momento.'))
    assert.ok(html.includes('data-focus-rest-drawer="1"'))
    assert.ok(html.includes('2 bots em repouso'))
    assert.ok(html.includes('Mostrar ▾'))
    assert.equal(html.includes('data-bot-card="bot-rest-old"'), false)
    clickDom(dom, { toggleFocusRestDrawer: '1' })
    html = dom.root.innerHTML
    assert.equal(dom.storage.get(FOCUS_KEY), '1')
    assert.ok(html.includes('aria-checked="true"'))
    assert.ok(html.includes('Ocultar ▴'))
    assert.ok(html.includes('data-focus-rest-drawer-body="1"'))
    assert.ok(html.includes('data-bot-card="bot-rest-old"'))
    assert.ok(html.includes('data-bot-card="bot-rest-done"'))
    assert.ok(html.includes('Nenhum bot rodando ou com pendência no momento.'))
    clickDom(dom, { toggleFocusRestDrawer: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('Mostrar ▾'))

    // 7) Locale en: critério, resumos, rótulos e relativo sem vazamento de pt-BR.
    const enSnapshot = baseSnapshot()
    enSnapshot.revision = 3
    enSnapshot.language = 'en'
    enSnapshot.ownerName = 'Operator'
    dom.emitSnapshot(enSnapshot)
    html = dom.root.innerHTML
    assert.equal(dom.storage.get(FOCUS_KEY), '1')
    assert.ok(html.includes('aria-checked="true"'))
    assert.ok(html.includes('Focus Mode · Active + Items'))
    assert.ok(html.includes('1 running · 2 with pending · 3 resting'))
    assert.ok(html.includes('3 bots resting'))
    assert.ok(html.includes('Show ▾'))
    assert.ok(html.includes('1 item'))
    const enPending = sliceCard(html, 'bot-pend-1')
    assert.ok(enPending.includes('ago'))
    assert.equal(enPending.includes('há '), false)
    clickDom(dom, { toggleFocusPending: 'bot-pend-1' })
    html = dom.root.innerHTML
    assert.ok(sliceCard(html, 'bot-pend-1').includes('Collapse ▴'))
  } finally {
    dom.dispose()
  }
})
