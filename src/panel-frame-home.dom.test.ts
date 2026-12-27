import { assert, test } from 'orca/testing'
import { readPanelCss } from './panel-css-helper'
import type { BotNode, RecentNonHomeChat, TelemetrySnapshot, WorkerExecution } from './types'
import { NOW, brt, MockElement, tokens, rounds, makeBot, sliceCard, createDom, clickDom, mountPanelFrameFresh, item145CleanSeries, item145HomeRef, item145Worker, parsedSlot } from './panel-frame-dom-test-helpers'

function item145Snapshot(): TelemetrySnapshot {
  const clearHome = item145HomeRef('chat-home-clear', NOW - 60_000)
  const virginHome = item145HomeRef('chat-home-virgin', NOW - 120_000)
  const parallelHome = item145HomeRef('chat-home-parallel', NOW - 90_000)
  const workersHome = item145HomeRef('chat-home-workers', NOW - 90_000)
  const activeZeroHome = item145HomeRef('chat-home-active-zero', NOW - 90_000)
  const xssHome = item145HomeRef('chat-home-xss', NOW - 90_000)
  const bots: BotNode[] = [
    makeBot({
      id: 'bot-clear',
      name: 'Bot Clear',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: clearHome,
      latestChat: clearHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(NOW - 60_000),
      modelContextLimit: 200_000,
      lastActivityAtMs: NOW - 60_000,
      lastActivityAt: brt(NOW - 60_000)
    }),
    makeBot({
      id: 'bot-virgin',
      name: 'Bot Virgem',
      agent: 'antigravity',
      rawAgent: 'antigravity',
      liveProvider: 'antigravity',
      modelLabel: 'Antigravity · gemini-4-neon',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: virginHome,
      latestChat: virginHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 1_048_576,
      lastActivityAtMs: NOW - 120_000,
      lastActivityAt: brt(NOW - 120_000)
    }),
    makeBot({
      id: 'bot-parallel',
      name: 'Bot Paralelo',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: parallelHome,
      latestChat: parallelHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(NOW - 90_000),
      modelContextLimit: 200_000,
      activeWorkers: [
        item145Worker('bot-parallel', 'Bot Paralelo', 'ctx_oc_parallel', 'opencode', 'Worker OpenCode independente'),
        item145Worker('bot-parallel', 'Bot Paralelo', 'ctx_ag_parallel', 'antigravity', 'Worker Antigravity independente')
      ],
      recentNonHomeChat: {
        sessionId: 'chat-side-42',
        chatId: 'chat-side-42',
        title: 'Investigar PR 67413',
        workspaceId: 'ws-side',
        hostId: 'local',
        contextTokens: 84_000,
        contextLimit: 200_000,
        contextPct: 42,
        roundsCount: 12,
        tokens: tokens({ input: 8_000, output: 1_200, cacheRead: 40_000 }),
        activityAtMs: NOW - 60_000,
        activityAt: brt(NOW - 60_000),
        isActive: true,
        status: 'active',
        modelLabel: 'OpenCode Go · deepseek-v4.1-flash'
      },
      lastActivityAtMs: NOW - 90_000,
      lastActivityAt: brt(NOW - 90_000)
    }),
    makeBot({
      id: 'bot-workers-only',
      name: 'Bot Workers',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: workersHome,
      latestChat: workersHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 200_000,
      activeWorkers: [
        item145Worker('bot-workers-only', 'Bot Workers', 'ctx_oc_only', 'opencode', 'Worker sem chat OC'),
        item145Worker('bot-workers-only', 'Bot Workers', 'ctx_ag_only', 'antigravity', 'Worker sem chat AG')
      ],
      lastActivityAtMs: NOW - 90_000,
      lastActivityAt: brt(NOW - 90_000)
    }),
    makeBot({
      id: 'bot-active-no-rounds',
      name: 'Bot Ativo Zero',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: activeZeroHome,
      latestChat: activeZeroHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 200_000,
      recentNonHomeChat: {
        sessionId: 'chat-active-zero',
        chatId: 'chat-active-zero',
        title: 'Chat ocioso sem rodadas',
        hostId: 'local',
        roundsCount: 0,
        isActive: true,
        status: 'active'
      },
      lastActivityAtMs: NOW - 90_000,
      lastActivityAt: brt(NOW - 90_000)
    }),
    makeBot({
      id: 'bot-xss',
      name: 'Bot XSS',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: xssHome,
      latestChat: xssHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 200_000,
      recentNonHomeChat: {
        sessionId: 'chat-xss',
        chatId: 'chat-xss',
        title: `Revisar <img src=x onerror="alert(1)"> & "fim" ${'T'.repeat(240)}`,
        hostId: 'local',
        contextTokens: 12_000,
        contextLimit: 200_000,
        contextPct: 6,
        roundsCount: 4,
        isActive: false,
        status: 'recent'
      },
      lastActivityAtMs: NOW - 90_000,
      lastActivityAt: brt(NOW - 90_000)
    })
  ]
  return {
    generatedAtMs: NOW,
    revision: 7,
    bots,
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 2,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function item145ReactSnapshot(): TelemetrySnapshot {
  const homeRef = item145HomeRef('chat-home-react', NOW - 30_000)
  return {
    generatedAtMs: NOW,
    revision: 9,
    bots: [
      makeBot({
        id: 'bot-react',
        name: 'Bot React',
        liveState: 'working',
        chatScopeLabel: 'Home',
        telemetryChat: homeRef,
        latestChat: homeRef,
        hasLocalTelemetry: true,
        chatTelemetryAvailable: true,
        chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
        chatRounds: { ...rounds([20_000, 30_000], NOW - 30_000), missCount: 2 },
        modelContextLimit: 200_000,
        activeWorkers: [
          item145Worker('bot-react', 'Bot React', 'ctx_react_worker', 'opencode', 'Worker do React')
        ],
        lastActivityAtMs: NOW - 30_000,
        lastActivityAt: brt(NOW - 30_000)
      })
    ],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

test('Item 145 Estágio 2 / Item 155: Home limpa pós-/clear e virgem exibem 0% sem rótulo, ícone ou tooltip e sem cache miss residual nem fallback', async () => {
  const dom = createDom(item145Snapshot())
  try {
    await mountPanelFrameFresh('item145-clean')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    const clearCollapsed = sliceCard(html, 'bot-clear')
    assert.ok(clearCollapsed.includes('▸ Home (ociosa) · 0% · 0 / 200k'))
    assert.equal(clearCollapsed.includes('data-ctx-ring="bot-clear"'), false)
    assert.equal(clearCollapsed.includes('bot-home-prompt'), false)
    clickDom(dom, { botHomeCollapseToggle: 'bot-clear' })
    html = dom.root.innerHTML
    const clearCard = sliceCard(html, 'bot-clear')
    assert.ok(clearCard.includes('data-ctx-ring="bot-clear"'))
    assert.ok(clearCard.includes('ctx-tone-green'))
    assert.ok(clearCard.includes('data-ctx-clean="1"'))
    assert.ok(clearCard.includes('stroke-dasharray="0.0 113.1"'))
    assert.ok(clearCard.includes('>0%</span>'))
    assert.ok(clearCard.includes('ctx 0 / 200k'))
    assert.equal(clearCard.includes('Home limpa'), false)
    assert.equal(clearCard.includes('Clean Home'), false)
    assert.equal(clearCard.includes('bot-clean-home'), false)
    assert.equal(clearCard.includes('bot-chart-scope'), false)
    assert.equal(clearCard.includes('bot-chart-clean-state'), false)
    assert.equal(clearCard.includes('bot-chart-block'), false)
    assert.equal(clearCard.includes('data-clean-home'), false)
    assert.ok(clearCard.includes('data-bot-state-slot="bot-clear"></div>'))
    assert.ok(clearCard.includes('data-bot-row-foot="bot-clear"></div>'))
    assert.equal(clearCard.includes('pós-/clear'), false)
    assert.equal(clearCard.includes('after /clear'), false)
    assert.ok(clearCard.includes('0% do teto efetivo 200k'))
    assert.equal(clearCard.includes('Último chat'), false)
    assert.equal(clearCard.includes('Somente Home'), false)
    assert.equal(clearCard.includes('cache-hit-pill'), false)
    assert.equal(clearCard.includes('miss-alert'), false)
    assert.equal(clearCard.includes('cache miss'), false)
    assert.equal(clearCard.includes('bot-tokens'), false)
    assert.equal(clearCard.includes('bot-chart-area'), false)
    assert.equal(clearCard.includes('bot-seg-miss'), false)
    assert.equal(clearCard.includes('bot-secondary-chat-row'), false)
    assert.equal(clearCard.includes('data-open-recent-chat'), false)
    assert.ok(clearCard.includes('data-recent-chat-slot="bot-clear"></div>'))

    assert.ok(sliceCard(html, 'bot-virgin').includes('▸ Home (ociosa) · 0% · 0 / 1,05M'))
    clickDom(dom, { botHomeCollapseToggle: 'bot-virgin' })
    html = dom.root.innerHTML
    const virginCard = sliceCard(html, 'bot-virgin')
    assert.ok(virginCard.includes('data-ctx-ring="bot-virgin"'))
    assert.ok(virginCard.includes('ctx-tone-green'))
    assert.ok(virginCard.includes('data-ctx-clean="1"'))
    assert.ok(virginCard.includes('>0%</span>'))
    assert.ok(virginCard.includes('ctx 0 / 1,05M'))
    assert.equal(virginCard.includes('Home limpa'), false)
    assert.equal(virginCard.includes('Clean Home'), false)
    assert.equal(virginCard.includes('bot-clean-home'), false)
    assert.equal(virginCard.includes('bot-chart-scope'), false)
    assert.ok(virginCard.includes('data-bot-row-foot="bot-virgin"></div>'))
    assert.equal(virginCard.includes('bot-chart-block'), false)
    assert.equal(virginCard.includes('pós-/clear'), false)
    assert.equal(virginCard.includes('after /clear'), false)
    assert.equal(virginCard.includes('Último chat'), false)
    assert.equal(virginCard.includes('cache-hit-pill'), false)
    assert.equal(virginCard.includes('miss-alert'), false)
    assert.equal(virginCard.includes('bot-tokens'), false)
    assert.equal(virginCard.includes('bot-secondary-chat-row'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 145 Estágio 2: Home limpa + recentNonHomeChat separado, título real, contexto/rodadas, clique real e workers preservados', async () => {
  const dom = createDom(item145Snapshot())
  try {
    await mountPanelFrameFresh('item145-secondary')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    // Item 160: Home ociosa com workers nasce recolhida; chat inativo nasce em `▸ Recente:`.
    // Expande ambos para preservar as garantias de anel limpo, linha clicável e ordem vertical.
    let html = dom.root.innerHTML
    const parallelCollapsed = sliceCard(html, 'bot-parallel')
    assert.ok(parallelCollapsed.includes('▸ Home (ociosa) · 0% · 0 / 200k'))
    assert.equal(parallelCollapsed.includes('data-ctx-ring="bot-parallel"'), false)
    assert.ok(parallelCollapsed.includes('▸ Recente: Investigar PR 67413 · Há 1m'))
    assert.equal(parallelCollapsed.includes('bot-secondary-chat-row'), false)
    clickDom(dom, { botHomeCollapseToggle: 'bot-parallel' })
    clickDom(dom, { botRecentCollapseToggle: 'bot-parallel' })
    html = dom.root.innerHTML
    const parallel = sliceCard(html, 'bot-parallel')
    assert.ok(parallel.includes('data-ctx-clean="1"'))
    assert.ok(parallel.includes('>0%</span>'))
    assert.ok(parallel.includes('ctx 0 / 200k'))
    assert.equal(parallel.includes('Home limpa'), false)
    assert.equal(parallel.includes('bot-clean-home'), false)
    assert.equal(parallel.includes('bot-chart-scope'), false)
    assert.equal(parallel.includes('pós-/clear'), false)
    assert.equal(parallel.includes('bot-chart-block'), false)
    assert.equal(parallel.includes('Último chat'), false)
    assert.ok(parallel.includes('data-recent-chat-slot="bot-parallel"></div>'))
    assert.ok(parallel.includes('bot-recent-collapse-body'))
    assert.ok(parallel.includes('<div class="bot-secondary-chat-row bot-chat-parent'))
    assert.ok(parallel.includes('bot-secondary-chat-link'))
    assert.equal(parallel.includes('bot-secondary-chat-title-btn'), false)
    assert.equal(parallel.includes('bot-secondary-chat-open'), false)
    assert.equal(parallel.includes('Abrir chat ↗</button>'), false)
    assert.ok(parallel.includes('chat-origin-avatar-fallback'))
    assert.equal(parallel.includes('Chat ativo'), false)
    assert.ok(parallel.includes('data-open-bot="bot-parallel"'))
    assert.ok(parallel.includes('data-bot-name="Bot Paralelo"'))
    assert.ok(parallel.includes('data-bot-folder="bot-parallel"'))
    assert.ok(parallel.includes('data-chat-id="chat-side-42"'))
    assert.ok(parallel.includes('data-host-id="local"'))
    assert.ok(parallel.includes('data-open-recent-chat="chat-side-42"'))
    assert.ok(parallel.includes('Investigar PR 67413'))
    assert.ok(parallel.includes('ctx 42% · 12r'))
    assert.ok(parallel.includes('· há 1m'))
    assert.ok(parallel.includes('↗'))
    assert.ok(parallel.includes('title="Abrir chat de Bot Paralelo: Investigar PR 67413 · ctx 42% · 12r'))
    assert.ok(parallel.includes('aria-label="Abrir chat de Bot Paralelo: Investigar PR 67413 · ctx 42% · 12r'))
    assert.ok(parallel.indexOf('data-bot-row-foot="bot-parallel"') < parallel.indexOf('data-bot-chart-slot="bot-parallel"'))
    assert.ok(parallel.indexOf('data-bot-chart-slot="bot-parallel"') < parallel.indexOf('class="threads"'))
    assert.ok(parallel.indexOf('class="threads"') < parallel.indexOf('data-recent-chat-slot="bot-parallel"'))
    assert.ok(parallel.includes('class="threads"'))
    assert.ok(parallel.includes('Worker OpenCode independente'))
    assert.ok(parallel.includes('Worker Antigravity independente'))
    assert.ok(parallel.indexOf('Worker OpenCode independente') < parallel.indexOf('Worker Antigravity independente'))

    const workersOnly = sliceCard(html, 'bot-workers-only')
    assert.equal(workersOnly.includes('bot-secondary-chat-row'), false)
    assert.equal(workersOnly.includes('data-open-recent-chat'), false)
    assert.ok(workersOnly.includes('data-recent-chat-slot="bot-workers-only"></div>'))
    assert.ok(workersOnly.includes('Worker sem chat OC'))
    assert.ok(workersOnly.includes('Worker sem chat AG'))

    assert.ok(sliceCard(html, 'bot-active-no-rounds').includes('▸ Recente: Chat ocioso sem rodadas'))
    clickDom(dom, { botRecentCollapseToggle: 'bot-active-no-rounds' })
    html = dom.root.innerHTML
    const activeZero = sliceCard(html, 'bot-active-no-rounds')
    assert.ok(activeZero.includes('Chat ocioso sem rodadas'))
    assert.equal(activeZero.includes('bot-secondary-chat-meta'), false)
    assert.equal(activeZero.includes('0r'), false)
    assert.ok(activeZero.includes('· sem atividade'))
    assert.equal(activeZero.includes('Chat ativo'), false)
    assert.equal(activeZero.includes('undefined'), false)
    assert.equal(activeZero.includes('NaN'), false)

    dom.requests.length = 0
    const target = new MockElement({
      dataset: {
        openBot: 'bot-parallel',
        botName: 'Bot Paralelo',
        botFolder: 'bot-parallel',
        chatId: 'chat-side-42',
        hostId: 'local',
        openRecentChat: 'chat-side-42'
      }
    })
    dom.root.dispatch('click', { target })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const openRequest = dom.requests.find((request) => request.name === 'action:open-bot')
    assert.ok(openRequest, 'clique do chat secundário deveria abrir via action:open-bot')
    assert.deepEqual(openRequest.input, {
      botId: 'bot-parallel',
      botName: 'Bot Paralelo',
      folder: 'bot-parallel',
      chatId: 'chat-side-42',
      hostId: 'local'
    })
  } finally {
    dom.dispose()
  }
})

test('Item 145 Estágio 2: título longo com HTML especial é escapado sem XSS e sem colisão geométrica', async () => {
  const dom = createDom(item145Snapshot())
  try {
    await mountPanelFrameFresh('item145-xss')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let card = sliceCard(dom.root.innerHTML, 'bot-xss')
    assert.equal(card.includes('<img src=x'), false)
    assert.equal(card.includes('onerror="alert(1)"'), false)
    assert.ok(card.includes('Revisar &lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;fim&quot;'))
    // Item 160: chat inativo recolhe em `▸ Recente:`; o corpo expandido mantém o escape XSS e o link.
    assert.ok(card.includes('bot-recent-collapse-toggle'))
    assert.equal(card.includes('<img src=x'), false)
    clickDom(dom, { botRecentCollapseToggle: 'bot-xss' })
    card = sliceCard(dom.root.innerHTML, 'bot-xss')
    assert.equal(card.includes('<img src=x'), false)
    assert.equal(card.includes('onerror="alert(1)"'), false)
    assert.ok(card.includes('title="Abrir chat de Bot XSS: Revisar &lt;img src=x'))
    assert.ok(card.includes('bot-secondary-chat-row'))
    assert.ok(card.includes('ctx 6% · 4r'))
    assert.ok(card.includes('· sem atividade'))
    assert.equal(card.includes('Chat ativo'), false)
    assert.equal(card.includes('Chat recente'), false)
    assert.equal(card.includes('dashed'), false)
    assert.ok(card.indexOf('data-bot-row-foot="bot-xss"') < card.indexOf('data-recent-chat-slot="bot-xss"'))

    const css = readPanelCss()
    const cssWithoutGanttPhase = css
      .replace(/\.exec-graph-gantt-phase\s*\{[^}]*\}/gs, '')
      .replace(/\.bot-chat-done-toggle\s*\{[^}]*\}/gs, '')
    assert.equal(cssWithoutGanttPhase.includes('dashed'), false)
    assert.ok(css.includes('.bot-chat-done-toggle'))
    assert.equal(css.includes('.bot-chart-clean-state'), false)
    assert.equal(css.includes('.bot-secondary-chat-btn'), false)
    const titleRule = /(?:^|\n)\.bot-secondary-chat-title\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
    assert.ok(titleRule.includes('min-width: 0;'))
    assert.ok(titleRule.includes('overflow: hidden;'))
    assert.ok(titleRule.includes('text-overflow: ellipsis;'))
    assert.ok(titleRule.includes('white-space: nowrap;'))
    const buttonRule = /\.bot-secondary-chat-row\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
    assert.ok(buttonRule.includes('display: flex;'))
    assert.ok(buttonRule.includes('max-width: 100%;'))
    assert.ok(buttonRule.includes('min-width: 0;'))
    assert.equal(/position:\s*(absolute|fixed)/.test(buttonRule), false)
    const slotRule = /\.pa-bot-list \.bot-recent-chat-slot\s*\{([^}]*)\}/s.exec(css)?.[1] ?? ''
    assert.ok(slotRule.includes('min-width: 0;'))
    assert.ok(slotRule.includes('margin-left: 0;'))
    const emptyRule =
      /\.bot-state-slot:empty,\s*\.bot-miss-slot:empty,\s*\.bot-chart-slot:empty,\s*\.bot-recent-chat-slot:empty,\s*\.pa-row-foot:empty\s*\{([^}]*)\}/s.exec(
        css
      )?.[1] ?? ''
    assert.ok(emptyRule.includes('display: none;'))
  } finally {
    dom.dispose()
  }
})

test('Item 148 Opção C: chat --chat new rodando não duplica na linha secundária e não exibe Chat ativo', async () => {
  const homeRef = item145HomeRef('chat-home-running', NOW - 60_000)
  const runningSession: WorkerExecution = {
    ...item145Worker(
      'bot-running-chat',
      'Bot Chat Rodando',
      'session:bot-running-chat:chat-running',
      'opencode',
      'Chat rodando'
    ),
    dispatchId: 'session:bot-running-chat:chat-running',
    kind: 'session',
    chatId: 'chat-running',
    state: 'working',
    startedAtMs: NOW - 4 * 60_000,
    stateStartedAtMs: NOW - 4 * 60_000
  }
  const snapshot: TelemetrySnapshot = {
    generatedAtMs: NOW,
    revision: 3,
    bots: [
      makeBot({
        id: 'bot-running-chat',
        name: 'Bot Chat Rodando',
        liveState: 'working',
        chatScopeLabel: 'Home',
        telemetryChat: homeRef,
        latestChat: homeRef,
        hasLocalTelemetry: true,
        chatTelemetryAvailable: true,
        chatRounds: item145CleanSeries(),
        modelContextLimit: 200_000,
        activeWorkers: [runningSession],
        recentNonHomeChat: {
          sessionId: 'chat-running',
          chatId: 'chat-running',
          title: 'Chat rodando',
          hostId: 'local',
          roundsCount: 2,
          contextTokens: 24_000,
          contextLimit: 200_000,
          contextPct: 12,
          activityAtMs: NOW - 30_000,
          lastActivityAtMs: NOW - 30_000,
          activityAt: brt(NOW - 30_000),
          isActive: true,
          isRunning: true,
          status: 'active'
        },
        lastActivityAtMs: NOW - 30_000,
        lastActivityAt: brt(NOW - 30_000)
      })
    ],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 1,
      activeWorkersSsh: 0
    },
    warnings: []
  }
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item148-running-chat')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const card = sliceCard(dom.root.innerHTML, 'bot-running-chat')
    assert.equal(card.includes('Home limpa'), false)
    assert.equal(card.includes('bot-clean-home'), false)
    assert.equal(card.includes('pós-/clear'), false)
    assert.ok(card.includes('data-recent-chat-slot="bot-running-chat"></div>'))
    assert.equal(card.includes('data-chat-source="recent"'), false)
    assert.equal(card.includes('data-open-recent-chat'), false)
    assert.equal(card.includes('Chat ativo'), false)
    assert.equal(card.includes('● Executando'), false)
    assert.ok(card.includes('class="thread st-chat-active session is-chat-active"'))
    assert.ok(card.includes('· agora'))
    assert.equal(card.includes('○ '), false)
    assert.equal(card.includes('thread st-work'), false)
    assert.equal(card.includes('● Novo chat ativo'), true)
    assert.equal(card.includes('ativo agora'), false)
    assert.equal(card.includes('bot-scope-count'), false)
    assert.ok(card.includes('data-chat-id="chat-running"'))
  } finally {
    dom.dispose()
  }
})

test('Item 145 Estágio 2: patchTelemetryDom atualiza Home limpa, anel/readout e recentNonHomeChat in-place sem fechar o gráfico', async () => {
  const initial = item145ReactSnapshot()
  const dom = createDom(initial)
  try {
    await mountPanelFrameFresh('item145-patch')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    // Item 160: Home ociosa com worker ativo nasce recolhida; expande e mantém o gráfico aberto no patch.
    const collapsedInitial = dom.root.innerHTML
    assert.ok(collapsedInitial.includes('▸ Home (ociosa)'))
    assert.equal(collapsedInitial.includes('data-ctx-ring="bot-react"'), false)
    assert.equal(collapsedInitial.includes('miss-alert'), false)
    clickDom(dom, { botHomeCollapseToggle: 'bot-react' })
    clickDom(dom, { botChartToggle: 'bot-react' })
    const htmlInitial = dom.root.innerHTML
    assert.ok(htmlInitial.includes('data-ctx-ring="bot-react"'))
    assert.ok(htmlInitial.includes('ctx 30,0k / 200k'))
    assert.ok(htmlInitial.includes('>15%</span>'))
    assert.ok(htmlInitial.includes('Home · 2 rodadas'))
    assert.ok(htmlInitial.includes('data-bot-chart-toggle="bot-react" aria-expanded="true"'))
    assert.ok(htmlInitial.includes('bot-chart-area'))
    assert.ok(htmlInitial.includes('data-bot-home-miss="bot-react"'))
    assert.ok(htmlInitial.includes('miss-alert'))
    // Cabeçalho principal suprime o cache miss quando a Home ociosa está recolhida.
    assert.ok(
      /data-bot-miss-slot="bot-react"><\/div>/.test(htmlInitial),
      'cache miss não deve aparecer no cabeçalho principal da Home ociosa'
    )
    assert.equal(htmlInitial.includes('bot-secondary-chat-row'), false)
    const chartBefore = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react').innerHTML
    assert.ok(chartBefore.includes('bot-chart-area'))
    assert.ok(chartBefore.includes('cache-hit-pill'))

    const recentChat = (
      title: string,
      sessionId: string,
      pct: number,
      count: number
    ): RecentNonHomeChat => ({
      sessionId,
      chatId: sessionId,
      title,
      hostId: 'local',
      contextTokens: pct * 2_000,
      contextLimit: 200_000,
      contextPct: pct,
      roundsCount: count,
      activityAtMs: NOW - 10_000,
      lastActivityAtMs: NOW - 10_000,
      activityAt: brt(NOW - 10_000),
      isActive: true,
      isRunning: true,
      status: 'active'
    })

    const next1 = JSON.parse(JSON.stringify(initial)) as TelemetrySnapshot
    next1.generatedAtMs = NOW + 5_000
    next1.bots[0].recentNonHomeChat = recentChat('Chat secundário A', 'chat-a', 42, 12)
    dom.emitSnapshot(next1)
    assert.equal(dom.root.innerHTML, htmlInitial)
    const slot1 = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react')
    assert.ok(slot1.innerHTML.includes('Chat secundário A'))
    assert.ok(slot1.innerHTML.includes('ctx 42% · 12r'))
    assert.ok(slot1.innerHTML.includes('is-chat-active'))
    assert.ok(slot1.innerHTML.includes('· agora'))
    assert.ok(slot1.innerHTML.includes('data-chat-id="chat-a"'))
    assert.equal(slot1.innerHTML.includes('Chat ativo'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react').innerHTML,
      chartBefore
    )
    assert.ok(dom.root.innerHTML.includes('aria-expanded="true"'))

    const next2 = JSON.parse(JSON.stringify(next1)) as TelemetrySnapshot
    next2.generatedAtMs = NOW + 10_000
    next2.bots[0].recentNonHomeChat = recentChat('Chat secundário B', 'chat-b', 55, 7)
    dom.emitSnapshot(next2)
    const updated = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react').innerHTML
    assert.ok(updated.includes('Chat secundário B'))
    assert.ok(updated.includes('ctx 55% · 7r'))
    assert.equal(updated.includes('Chat secundário A'), false)
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react').innerHTML,
      chartBefore
    )

    const next3 = JSON.parse(JSON.stringify(next2)) as TelemetrySnapshot
    next3.generatedAtMs = NOW + 15_000
    delete next3.bots[0].recentNonHomeChat
    dom.emitSnapshot(next3)
    assert.equal(
      parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react').innerHTML,
      ''
    )
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react').innerHTML,
      chartBefore
    )

    const next4 = JSON.parse(JSON.stringify(next3)) as TelemetrySnapshot
    next4.generatedAtMs = NOW + 20_000
    const bot4 = next4.bots[0]
    bot4.chatRounds = item145CleanSeries(NOW + 15_000)
    delete bot4.chatTokens
    bot4.chatTelemetryAvailable = true
    bot4.recentNonHomeChat = recentChat('Chat pós-clear', 'chat-clean', 10, 2)
    dom.emitSnapshot(next4)
    assert.equal(dom.root.innerHTML, htmlInitial)
    const ring = dom.root.querySelectorAll('[data-ctx-ring]')[0]
    assert.equal(ring.getAttribute('data-ctx-tier'), 'green')
    assert.equal(ring.getAttribute('data-ctx-clean'), '1')
    assert.equal(ring.classList.contains('ctx-tone-green'), true)
    const progress = ring.querySelector('.bot-ctx-ring-progress')
    const val = ring.querySelector('.bot-ctx-ring-val')
    assert.equal(progress!.getAttribute('stroke-dasharray'), '0.0 113.1')
    assert.equal(val!.textContent, '0%')
    assert.equal((ring.getAttribute('title') ?? '').includes('pós-/clear'), false)
    assert.ok((ring.getAttribute('title') ?? '').includes('0% do teto efetivo 200k'))
    assert.equal((ring.getAttribute('title') ?? '').includes('Home limpa'), false)
    const readout = dom.root.querySelectorAll('[data-ctx-readout]')[0]
    assert.equal(readout.textContent, 'Home · ctx 0 / 200k')
    const stateSlot = parsedSlot(dom, '[data-bot-state-slot]', 'data-bot-state-slot', 'bot-react')
    assert.equal(stateSlot.innerHTML, '')
    assert.equal(
      parsedSlot(dom, '[data-bot-miss-slot]', 'data-bot-miss-slot', 'bot-react').innerHTML,
      ''
    )
    const footSlot = parsedSlot(dom, '[data-bot-row-foot]', 'data-bot-row-foot', 'bot-react')
    assert.equal(footSlot.innerHTML, '')
    assert.equal(footSlot.innerHTML.includes('bot-clean-home'), false)
    assert.equal(footSlot.innerHTML.includes('Home limpa'), false)
    assert.equal(footSlot.innerHTML.includes('pós-/clear'), false)
    assert.equal(footSlot.innerHTML.includes('bot-chart-toggle'), false)
    const chartAfter = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react').innerHTML
    assert.equal(chartAfter, '')
    assert.ok(
      parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react').innerHTML.includes(
        'Chat pós-clear'
      )
    )
    const cleanRecent = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react').innerHTML
    assert.ok(cleanRecent.includes('ctx 10% · 2r'))
    assert.ok(cleanRecent.includes('is-chat-active'))
    assert.ok(cleanRecent.includes('· agora'))
    assert.equal(cleanRecent.includes('Chat ativo'), false)
    assert.ok(dom.root.innerHTML.includes('Worker do React'))

    const next5 = JSON.parse(JSON.stringify(next4)) as TelemetrySnapshot
    next5.generatedAtMs = NOW + 25_000
    const bot5 = next5.bots[0]
    bot5.chatRounds = { ...rounds([20_000, 30_000], NOW + 15_000), missCount: 0 }
    bot5.chatTokens = tokens({ input: 3_000, output: 600, cacheRead: 8_000 })
    delete bot5.recentNonHomeChat
    dom.emitSnapshot(next5)
    const footRestored = parsedSlot(dom, '[data-bot-row-foot]', 'data-bot-row-foot', 'bot-react')
    assert.ok(footRestored.innerHTML.includes('Home · 2 rodadas'))
    assert.equal(footRestored.innerHTML.includes('Home limpa'), false)
    assert.equal(footRestored.innerHTML.includes('bot-clean-home'), false)
    assert.equal(footRestored.innerHTML.includes('pós-/clear'), false)
    const chartRestored = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-react')
    assert.ok(chartRestored.innerHTML.includes('bot-chart-area'))
    const recentRestored = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-react')
    assert.equal(recentRestored.innerHTML, '')
  } finally {
    dom.dispose()
  }
})
