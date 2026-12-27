import { assert, test } from 'orca/testing'
import type { RecentNonHomeChat, TelemetrySnapshot, WorkerExecution } from './types'
import { NOW, brt, MockElement, tokens, rounds, makeBot, stage2Snapshot, sliceCard, createDom, clickDom, mountPanelFrameFresh, item145HomeRef, item145Worker, parsedSlot, sliceThread } from './panel-frame-dom-test-helpers'

function item158RecentChat(
  overrides: Partial<RecentNonHomeChat> & Pick<RecentNonHomeChat, 'sessionId' | 'chatId' | 'title'>
): RecentNonHomeChat {
  return {
    hostId: 'local',
    contextTokens: 20_000,
    contextLimit: 200_000,
    contextPct: 10,
    roundsCount: 2,
    activityAtMs: NOW - 60_000,
    lastActivityAtMs: NOW - 60_000,
    activityAt: brt(NOW - 60_000),
    isActive: false,
    status: 'recent',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    ...overrides
  }
}

function item158Snapshot(language: 'pt-BR' | 'en' = 'pt-BR'): TelemetrySnapshot {
  const home = item145HomeRef('chat-home-158', NOW - 30_000)
  const senderData = makeBot({
    id: 'bot-dev',
    name: 'Dev',
    avatar: { kind: 'data', src: 'data:image/png;base64,QUJD' },
    accentHex: '#0f766e'
  })
  const senderMascot = makeBot({
    id: 'bot-lia',
    name: 'Lia QA',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0284c7'
  })
  const staticWorker: WorkerExecution = {
    ...item145Worker('bot-owner', 'Orca-Dev', 'ctx_w_158', 'opencode', 'Executar subcard estático'),
    itemNumber: 158,
    workspaceId: 'ws-w-158',
    workspaceLabel: 'ws-w-158',
    worktreeBranch: 'feat/item158',
    agentIconSrc: 'assets/agent-icons/opencode.png'
  }
  const runningSession: WorkerExecution = {
    ...item145Worker('bot-owner', 'Orca-Dev', 'session:bot-owner:chat-run', 'opencode', 'Dev: Revisar PR em execução'),
    kind: 'session',
    chatId: 'chat-run',
    state: 'working',
    rawState: 'working',
    startedAtMs: NOW - 120_000,
    stateStartedAtMs: NOW - 120_000
  }
  const owner = makeBot({
    id: 'bot-owner',
    name: 'Orca-Dev',
    liveState: 'working',
    chatScopeLabel: 'Home',
    telemetryChat: home,
    latestChat: home,
    hasLocalTelemetry: true,
    chatTelemetryAvailable: true,
    chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
    chatRounds: rounds([20_000, 30_000], NOW - 30_000),
    modelContextLimit: 200_000,
    activeWorkers: [staticWorker, runningSession],
    recentNonHomeChat: item158RecentChat({
      sessionId: 'chat-sender',
      chatId: 'chat-sender',
      title: 'Dev: Ajustar layout do painel'
    }),
    lastActivityAtMs: NOW - 30_000,
    lastActivityAt: brt(NOW - 30_000)
  })
  const noId = makeBot({
    id: 'bot-noid',
    name: 'Bot Sem Id',
    liveState: 'working',
    recentNonHomeChat: item158RecentChat({
      sessionId: '',
      chatId: '',
      title: 'Dev: Sem identificador'
    })
  })
  return {
    generatedAtMs: NOW,
    revision: 158,
    language,
    bots: [owner, senderData, senderMascot, noId],
    sessionBots: {},
    items: [
      {
        number: 158,
        title: 'Item 158 subcard estático e avatar de origem',
        ownerBotId: 'bot-owner',
        ownerBotName: 'Orca-Dev',
        currentStage: 'autor',
        nextStepLabel: 'Validar item 158',
        status: 'in-progress',
        progressPct: 50,
        linkedDispatches: ['ctx_w_158'],
        createdAtMs: NOW,
        updatedAtMs: NOW,
        repoName: 'team-flow-cockpit'
      }
    ],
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
}

function item158RowHtml(slotHtml: string): string {
  const match = /<div class="bot-secondary-chat-row[^"]*"[^>]*>[\s\S]*?bot-secondary-chat-time[\s\S]*?<\/span><\/div>/.exec(slotHtml)
  assert.ok(match, 'linha do chat de origem deveria existir')
  return match![0]
}

test('Item 174: remove prefixo Item N: no subcard e barra de Handoff e preserva texto limpo no patchTelemetryDom', async () => {
  const snapshot = JSON.parse(JSON.stringify(item158Snapshot())) as TelemetrySnapshot
  const owner = snapshot.bots.find((bot) => bot.id === 'bot-owner')!
  owner.recentNonHomeChat = item158RecentChat({
    sessionId: 'chat-sender',
    chatId: 'chat-sender',
    title: 'Dev: Item 158: Ajustar layout do painel'
  })
  const worker = owner.activeWorkers.find((entry) => entry.dispatchId === 'ctx_w_158')!
  worker.title = 'Item 158: Entregar subcard estático'
  worker.fullTitle = 'Item 158: Entregar subcard estático'
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item174-titles')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const workerHtml = sliceThread(html, 'ctx_w_158')
    assert.ok(workerHtml.includes('thread-title-text">Entregar subcard estático</span>'))
    assert.equal(workerHtml.includes('Item 158: Entregar'), false)
    assert.ok(workerHtml.includes('Item #158</button>'))
    const row = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.ok(row.includes('title="Ajustar layout do painel">Ajustar layout do painel</span>'))
    assert.equal(row.includes('Item 158:'), false)

    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    next.generatedAtMs = NOW + 1_000
    next.bots.find((bot) => bot.id === 'bot-owner')!.recentNonHomeChat = item158RecentChat({
      sessionId: 'chat-sender',
      chatId: 'chat-sender',
      title: 'Dev: Item 158: Ajustar layout do painel v2'
    })
    dom.emitSnapshot(next)
    const patchedRow = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.ok(patchedRow.includes('title="Ajustar layout do painel v2">Ajustar layout do painel v2</span>'))
    assert.equal(patchedRow.includes('Item 158:'), false)

    // Fallback: título só com o prefixo não fica vazio; Item no meio da frase permanece intacto.
    const fallback = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    fallback.generatedAtMs = NOW + 2_000
    fallback.bots.find((bot) => bot.id === 'bot-owner')!.recentNonHomeChat = item158RecentChat({
      sessionId: 'chat-sender',
      chatId: 'chat-sender',
      title: 'Dev: Item #158:'
    })
    dom.emitSnapshot(fallback)
    const fallbackRow = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.ok(fallbackRow.includes('title="Item #158:">Item #158:</span>'))

    const midSentence = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    midSentence.generatedAtMs = NOW + 3_000
    midSentence.bots.find((bot) => bot.id === 'bot-owner')!.recentNonHomeChat = item158RecentChat({
      sessionId: 'chat-sender',
      chatId: 'chat-sender',
      title: 'Dev: Corrigir Item 158 no drawer'
    })
    dom.emitSnapshot(midSentence)
    const midRow = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.ok(midRow.includes('title="Corrigir Item 158 no drawer">Corrigir Item 158 no drawer</span>'))
  } finally {
    dom.dispose()
  }
})

test('Item 174: barra-pai de Handoff tem 2 alvos distintos (origem por originSessionId vs chat do bot)', async () => {
  const originSessionId = '11111111-1111-4111-8111-111111111111'
  const liveOriginSessionId = '22222222-2222-4222-8222-222222222222'
  const snapshot = JSON.parse(JSON.stringify(item158Snapshot())) as TelemetrySnapshot
  const owner = snapshot.bots.find((bot) => bot.id === 'bot-owner')!
  owner.recentNonHomeChat = item158RecentChat({
    sessionId: 'chat-sender',
    chatId: 'chat-sender',
    title: 'Dev: Ajustar layout do painel',
    originSessionId
  })
  const running = owner.activeWorkers.find((entry) => entry.dispatchId === 'session:bot-owner:chat-run')!
  running.originSessionId = liveOriginSessionId
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item174-handoff-split')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const row = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.equal((row.match(/<button/g) ?? []).length, 2)
    assert.ok(row.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-link"'))
    assert.ok(row.includes('data-open-bot="bot-dev"'))
    assert.ok(row.includes('data-bot-folder="bot-dev"'))
    assert.ok(row.includes('data-chat-id="11111111-1111-4111-8111-111111111111"'))
    assert.ok(row.includes('title="Abrir chat de origem: Dev"'))
    assert.ok(row.includes('class="bot-secondary-chat-link"'))
    assert.ok(row.includes('data-open-bot="bot-owner"'))
    assert.ok(row.includes('data-open-recent-chat="chat-sender"'))
    assert.ok(row.includes('title="Abrir chat do bot"'))
    const originBtn = /<button[^>]*class="bot-secondary-chat-origin bot-secondary-chat-origin-link"[^>]*>([\s\S]*?)<\/button>/.exec(row)
    assert.ok(originBtn)
    assert.ok(originBtn![1].includes('chat-origin-avatar'))
    assert.equal(originBtn![1].includes('bot-secondary-chat-tag'), false)
    assert.equal(originBtn![1].includes('Handoff'), false)
    assert.equal(originBtn![1].includes('Ajustar layout do painel'), false)
    const titleBtn = /<button[^>]*class="bot-secondary-chat-link"[^>]*>([\s\S]*?)<\/button>/.exec(row)
    assert.ok(titleBtn)
    assert.equal(titleBtn![1].includes('chat-origin-avatar'), false)
    assert.ok(titleBtn![1].includes('Ajustar layout do painel'))

    // Barra da sessão viva de handoff também separa os 2 alvos.
    const session = sliceThread(html, 'session:bot-owner:chat-run')
    assert.equal((session.match(/<button/g) ?? []).length, 2) // origin + title
    assert.equal(session.includes('thread-session-toggle'), false)
    assert.equal(session.includes('thread-session-extra'), false)
    assert.ok(session.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-link"'))
    assert.ok(session.includes('data-open-bot="bot-dev"'))
    assert.ok(session.includes('data-chat-id="22222222-2222-4222-8222-222222222222"'))
    assert.ok(session.includes('title="Abrir chat de origem: Dev"'))
    assert.ok(session.includes('class="bot-secondary-chat-link thread-title-link thread-chat-title"'))
    assert.ok(session.includes('data-open-bot="bot-owner"'))
    assert.ok(session.includes('data-chat-id="chat-run"'))
    assert.ok(session.includes('title="Abrir chat do bot"'))

    dom.requests.length = 0
    const originTarget = new MockElement({
      dataset: {
        openBot: 'bot-dev',
        botName: 'Dev',
        botFolder: 'bot-dev',
        chatId: originSessionId,
        hostId: 'local',
        openOriginChat: '1'
      }
    })
    dom.root.dispatch('click', { target: originTarget, preventDefault: () => undefined, stopPropagation: () => undefined })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const originRequests = dom.requests.filter((request) => request.name === 'action:open-bot')
    assert.equal(originRequests.length, 1)
    assert.deepEqual(originRequests[0].input, {
      botId: 'bot-dev',
      botName: 'Dev',
      folder: 'bot-dev',
      chatId: originSessionId,
      hostId: 'local'
    })

    dom.requests.length = 0
    const titleTarget = new MockElement({
      dataset: {
        openBot: 'bot-owner',
        botName: 'Orca-Dev',
        botFolder: 'bot-owner',
        chatId: 'chat-sender',
        hostId: 'local',
        openRecentChat: 'chat-sender'
      }
    })
    dom.root.dispatch('click', { target: titleTarget, preventDefault: () => undefined, stopPropagation: () => undefined })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const titleRequests = dom.requests.filter((request) => request.name === 'action:open-bot')
    assert.equal(titleRequests.length, 1)
    assert.deepEqual(titleRequests[0].input, {
      botId: 'bot-owner',
      botName: 'Orca-Dev',
      folder: 'bot-owner',
      chatId: 'chat-sender',
      hostId: 'local'
    })
  } finally {
    dom.dispose()
  }
})

test('Item 174: barra-pai de Handoff em EN usa tooltips i18n dos 2 alvos distintos', async () => {
  const originSessionId = '11111111-1111-4111-8111-111111111111'
  const snapshot = JSON.parse(JSON.stringify(item158Snapshot('en'))) as TelemetrySnapshot
  snapshot.bots.find((bot) => bot.id === 'bot-owner')!.recentNonHomeChat = item158RecentChat({
    sessionId: 'chat-sender',
    chatId: 'chat-sender',
    title: 'Dev: Item 158: Ajustar layout do painel',
    originSessionId
  })
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item174-handoff-en')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const row = item158RowHtml(parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-owner').innerHTML)
    assert.ok(row.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-link"'))
    assert.ok(row.includes('title="Open origin chat: Dev"'))
    assert.ok(row.includes('aria-label="Open origin chat: Dev"'))
    assert.equal(row.includes('bot-secondary-chat-tag'), false)
    assert.equal(row.includes('Handoff ·'), false)
    assert.ok(row.includes('title="Open bot chat"'))
    assert.ok(row.includes('aria-label="Open bot chat"'))
    assert.ok(row.includes('title="Ajustar layout do painel">Ajustar layout do painel</span>'))
    assert.equal(row.includes('Item 158:'), false)
    assert.equal(row.includes('Abrir chat'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 174: clique no título do worker envia agentSessionId para focar a aba direto', async () => {
  const agentSessionId = '33333333-3333-4333-8333-333333333333'
  const snapshot = JSON.parse(JSON.stringify(item158Snapshot())) as TelemetrySnapshot
  const owner = snapshot.bots.find((bot) => bot.id === 'bot-owner')!
  owner.activeWorkers.find((entry) => entry.dispatchId === 'ctx_w_158')!.agentSessionId = agentSessionId
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item174-worker-focus')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const worker = sliceThread(dom.root.innerHTML, 'ctx_w_158')
    assert.ok(worker.includes(`data-agent-session-id="${agentSessionId}"`))
    assert.ok(worker.includes('class="thread-title thread-title-link"'))
    dom.requests.length = 0
    const titleTarget = new MockElement({
      dataset: {
        openWorkspace: 'ws-w-158',
        workspaceBranch: 'feat/item158',
        workspaceHost: 'local',
        agentSessionId,
        openDispatch: 'ctx_w_158',
        openExecState: 'active'
      }
    })
    dom.root.dispatch('click', { target: titleTarget })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const request = dom.requests.find((entry) => entry.name === 'action:open-workspace')
    assert.ok(request)
    const input = request!.input as Record<string, unknown>
    assert.equal(input.workspaceId, 'ws-w-158')
    assert.equal(input.sessionId, agentSessionId)
  } finally {
    dom.dispose()
  }
})

test('Item 174: header do bot antigravity não herda modelo legado e mantém opencode normal', async () => {
  const snapshot = JSON.parse(JSON.stringify(item158Snapshot())) as TelemetrySnapshot
  snapshot.bots = [
    makeBot({
      id: 'bot-ag-model',
      name: 'Telemetria-Orca',
      folder: 'telemetria-orca',
      agent: 'antigravity',
      rawAgent: 'antigravity',
      liveProvider: 'antigravity',
      modelLabel: 'Antigravity · gemini-helium',
      modelStatus: 'standard',
      effort: 'HIGH',
      effortSource: 'saved',
      liveState: 'working'
    }),
    makeBot({
      id: 'bot-ag-empty',
      name: 'Telemetria-Orca Sem Chat',
      folder: 'telemetria-orca-empty',
      agent: 'antigravity',
      rawAgent: 'antigravity',
      liveProvider: undefined,
      modelLabel: 'Antigravity · modelo não especificado (padrão)',
      modelStatus: 'unspecified',
      effort: undefined,
      effortSource: undefined,
      liveState: 'working'
    }),
    makeBot({
      id: 'bot-oc-normal',
      name: 'Orca-Dev',
      folder: 'orca-dev',
      agent: 'opencode',
      rawAgent: 'opencode',
      liveProvider: 'opencode',
      modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
      modelStatus: 'standard',
      liveState: 'working'
    })
  ]
  snapshot.items = []
  snapshot.edges = []
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item174-provider-header')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const html = dom.root.innerHTML
    const agModel = sliceCard(html, 'bot-ag-model')
    assert.ok(agModel.includes('src="../assets/agent-icons/antigravity.png"'))
    assert.ok(agModel.includes('gemini-helium'))
    assert.ok(agModel.includes('>HIGH</span>'))
    assert.equal(agModel.includes('deepseek'), false)
    assert.equal(agModel.includes('opencode.png'), false)

    const agEmpty = sliceCard(html, 'bot-ag-empty')
    assert.ok(agEmpty.includes('src="../assets/agent-icons/antigravity.png"'))
    assert.equal(agEmpty.includes('deepseek'), false)
    assert.equal(agEmpty.includes('gemini'), false)
    assert.equal(agEmpty.includes('bot-model'), false)

    const ocNormal = sliceCard(html, 'bot-oc-normal')
    assert.ok(ocNormal.includes('src="../assets/agent-icons/opencode.png"'))
    assert.ok(ocNormal.includes('deepseek-v4.1-flash'))
    assert.equal(ocNormal.includes('antigravity.png'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 161: gráfico de bot inicia recolhido, expande no clique, preserva no patch visível e recolhe ao sair da aba', async () => {
  const snapshot = stage2Snapshot()
  const dom = createDom(snapshot)
  try {
    dom.setVisibility('visible', false)
    await mountPanelFrameFresh('item161-chart-reset')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    let idleCard = sliceCard(html, 'bot-home-only')
    const activeCard = sliceCard(html, 'bot-home-active')
    assert.ok(idleCard.includes('▸ Home (ociosa) · 11% · 22,0k / 200k · 2 rodadas'))
    assert.equal(idleCard.includes('data-bot-chart-toggle="bot-home-only"'), false)
    assert.equal(idleCard.includes('bot-chart-area'), false)
    clickDom(dom, { botHomeCollapseToggle: 'bot-home-only' })
    html = dom.root.innerHTML
    idleCard = sliceCard(html, 'bot-home-only')
    assert.ok(idleCard.includes('▸ Gráfico'))
    assert.ok(idleCard.includes('data-bot-chart-toggle="bot-home-only" aria-expanded="false"'))
    assert.equal(idleCard.includes('bot-chart-area'), false)
    assert.ok(activeCard.includes('▸ Gráfico'))
    assert.ok(activeCard.includes('data-bot-chart-toggle="bot-home-active" aria-expanded="false"'))
    assert.equal(activeCard.includes('bot-chart-area'), false)

    clickDom(dom, { botChartToggle: 'bot-home-active' })
    html = dom.root.innerHTML
    let active = sliceCard(html, 'bot-home-active')
    assert.ok(active.includes('▾ Ocultar gráfico'))
    assert.ok(active.includes('aria-expanded="true"'))
    assert.ok(active.includes('bot-chart-area'))

    // Documento visível: patchTelemetryDom preserva o gráfico aberto manualmente.
    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    next.revision = snapshot.revision
    next.generatedAtMs = NOW + 5_000
    next.systemMetrics = {
      ...next.systemMetrics!,
      atMs: NOW + 5_000,
      host: { ...next.systemMetrics!.host, memoryUsagePercent: 61, cpuPercent: 3 }
    }
    dom.emitSnapshot(next)
    html = dom.root.innerHTML
    active = sliceCard(html, 'bot-home-active')
    assert.ok(active.includes('▾ Ocultar gráfico'))
    assert.ok(active.includes('aria-expanded="true"'))
    assert.ok(active.includes('bot-chart-area'))
    assert.equal(
      [...dom.storage.keys()].some((key) => /chart/i.test(key)),
      false,
      'estado do gráfico não pode ser persistido em storage'
    )

    // Sair da aba (visibilitychange hidden) recolhe imediatamente; voltar mantém recolhido.
    dom.setVisibility('hidden', true)
    html = dom.root.innerHTML
    active = sliceCard(html, 'bot-home-active')
    assert.ok(active.includes('▸ Gráfico'))
    assert.ok(active.includes('aria-expanded="false"'))
    assert.equal(active.includes('bot-chart-area'), false)
    dom.setVisibility('visible', true)
    html = dom.root.innerHTML
    active = sliceCard(html, 'bot-home-active')
    assert.ok(active.includes('▸ Gráfico'))
    assert.ok(active.includes('aria-expanded="false"'))
    assert.equal(active.includes('bot-chart-area'), false)

    // Abrir manualmente e sair pela página (pagehide) também recolhe.
    clickDom(dom, { botChartToggle: 'bot-home-active' })
    html = dom.root.innerHTML
    assert.ok(sliceCard(html, 'bot-home-active').includes('bot-chart-area'))
    dom.emitPageHide()
    html = dom.root.innerHTML
    active = sliceCard(html, 'bot-home-active')
    assert.ok(active.includes('▸ Gráfico'))
    assert.ok(active.includes('aria-expanded="false"'))
    assert.equal(active.includes('bot-chart-area'), false)
  } finally {
    dom.setVisibility('hidden', true)
    dom.dispose()
  }
})
