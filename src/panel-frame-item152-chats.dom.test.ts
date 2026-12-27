import { assert, test } from 'orca/testing'
import type { BotNode, TelemetrySnapshot, WorkerExecution } from './types'
import { NOW, brt, MockElement, tokens, rounds, makeBot, sliceCard, createDom, clickDom, mountPanelFrameFresh, item145CleanSeries, item145HomeRef, item145Worker, parsedSlot, sliceThread, legendOf } from './panel-frame-dom-test-helpers'

function item152Worker(
  botId: string,
  botName: string,
  dispatchId: string,
  title: string,
  overrides: Partial<WorkerExecution> = {}
): WorkerExecution {
  return {
    ...item145Worker(botId, botName, dispatchId, 'opencode', title),
    ...overrides
  }
}

function item152Snapshot(): TelemetrySnapshot {
  const dedupHome = item145HomeRef('chat-home-dedup', NOW - 30_000)
  const legendHome = item145HomeRef('chat-home-legend', NOW - 30_000)
  const clickHome = item145HomeRef('chat-home-click', NOW - 30_000)
  const bots: BotNode[] = [
    makeBot({
      id: 'bot-dedup',
      name: 'Bot Dedup',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: dedupHome,
      latestChat: dedupHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 200_000,
      activeWorkers: [
        item152Worker('bot-dedup', 'Bot Dedup', 'ctx_dedup_same', 'Worker dedup igual', {
          lastMessage: 'Rodando testes...',
          fullLastMessage: 'Rodando testes de regressão completos',
          progressHint: 'Rodando testes de regressão',
          fullProgressHint: 'Rodando testes de regressão completos…'
        }),
        item152Worker('bot-dedup', 'Bot Dedup', 'ctx_dedup_spaces', 'Worker dedup espaços', {
          lastMessage: 'Ajustando  o   parser',
          progressHint: 'Ajustando o parser…'
        }),
        item152Worker('bot-dedup', 'Bot Dedup', 'ctx_dedup_progress', 'Worker progresso completo', {
          lastMessage: 'Rodando testes',
          progressHint: 'Rodando testes de regressão completos'
        }),
        item152Worker('bot-dedup', 'Bot Dedup', 'ctx_dedup_message', 'Worker mensagem completa', {
          lastMessage: 'Ajustando parser de relatórios completo',
          progressHint: 'Ajustando parser'
        }),
        item152Worker('bot-dedup', 'Bot Dedup', 'ctx_dedup_distinct', 'Worker notas distintas', {
          lastMessage: 'Ajustando parser',
          progressHint: 'Executando build final'
        })
      ]
    }),
    makeBot({
      id: 'bot-legend',
      name: 'Bot Legenda',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: legendHome,
      latestChat: legendHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatRounds: item145CleanSeries(),
      modelContextLimit: 200_000,
      activeWorkers: [
        item152Worker('bot-legend', 'Bot Legenda', 'ctx_legend_full', 'Worker com branch', {
          workspaceId: 'ws-legend',
          workspaceLabel: 'ws-legend',
          worktreeBranch: 'refs/heads/feat/item152-legend',
          worktreeIdentityKey: 'id-legend'
        }),
        item152Worker('bot-legend', 'Bot Legenda', 'worker-legacy-1', 'Worker sem branch', {
          workspaceId: 'ws-legacy',
          workspaceLabel: '',
          worktreeBranch: undefined
        })
      ]
    }),
    makeBot({
      id: 'bot-click',
      name: 'Bot Clique',
      liveState: 'working',
      chatScopeLabel: 'Home',
      telemetryChat: clickHome,
      latestChat: clickHome,
      hasLocalTelemetry: true,
      chatTelemetryAvailable: true,
      chatTokens: tokens({ input: 3_000, output: 600, cacheRead: 8_000 }),
      chatRounds: rounds([20_000, 30_000], NOW - 30_000),
      modelContextLimit: 200_000,
      activeWorkers: [
        item152Worker('bot-click', 'Bot Clique', 'ctx_click_worker', 'Worker Clicável', {
          workspaceId: 'ws-click-worker',
          workspaceLabel: 'click-worker',
          worktreeBranch: 'feat/click-worker',
          itemNumber: 152
        }),
        item152Worker('bot-click', 'Bot Clique', 'session:bot-click:chat-running', 'Chat paralelo rodando', {
          kind: 'session',
          chatId: 'chat-running',
          workspaceId: '',
          workspaceLabel: '',
          rounds: rounds([32_000], NOW - 30_000)
        }),
        item152Worker('bot-click', 'Bot Clique', 'session:outro-bot:sem-chat', 'Chat paralelo sem id', {
          kind: 'session',
          chatId: undefined,
          workspaceId: '',
          workspaceLabel: ''
        })
      ],
      recentNonHomeChat: {
        sessionId: 'chat-closed',
        chatId: 'chat-closed',
        title: 'Chat encerrado no slot',
        hostId: 'local',
        contextTokens: 20_000,
        contextLimit: 200_000,
        contextPct: 10,
        roundsCount: 2,
        tokens: tokens({ input: 1_000, output: 200, cacheRead: 3_000 }),
        activityAtMs: NOW - 120_000,
        activityAt: brt(NOW - 120_000),
        isActive: false,
        status: 'recent'
      },
      lastActivityAtMs: NOW - 30_000,
      lastActivityAt: brt(NOW - 30_000)
    })
  ]
  return {
    generatedAtMs: NOW,
    revision: 152,
    bots,
    sessionBots: {},
    items: [
      {
        number: 152,
        title: 'Item 152 hierarquia',
        ownerBotId: 'bot-click',
        ownerBotName: 'Bot Clique',
        currentStage: 'autor',
        nextStepLabel: 'Validar testes',
        status: 'in-progress',
        progressPct: 50,
        linkedDispatches: ['ctx_click_worker'],
        updatedAtMs: NOW,
        createdAtMs: NOW
      }
    ],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 1,
      waiting: 0,
      activeWorkersLocal: 3,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

async function mountItem152(tag: string): Promise<ReturnType<typeof createDom>> {
  const dom = createDom(item152Snapshot())
  await mountPanelFrameFresh(tag)
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return dom
}

test('Item 152: deduplica Última mensagem vs Progresso (espaços, reticências, contido, progresso mais completo e distintos)', async () => {
  const dom = await mountItem152('item152-dedup')
  try {
    const dedupIds = ['ctx_dedup_same', 'ctx_dedup_spaces', 'ctx_dedup_progress', 'ctx_dedup_message', 'ctx_dedup_distinct']
    for (const id of dedupIds) clickDom(dom, { toggleThread: id })
    const html = dom.root.innerHTML
    const same = sliceThread(html, 'ctx_dedup_same')
    assert.ok(same.includes('thread-message:ctx_dedup_same'))
    assert.equal(same.includes('thread-progress:ctx_dedup_same'), false)
    const spaces = sliceThread(html, 'ctx_dedup_spaces')
    assert.ok(spaces.includes('thread-message:ctx_dedup_spaces'))
    assert.equal(spaces.includes('thread-progress:ctx_dedup_spaces'), false)
    const progressFull = sliceThread(html, 'ctx_dedup_progress')
    assert.ok(progressFull.includes('thread-message:ctx_dedup_progress'))
    assert.ok(progressFull.includes('Rodando testes de regressão completos'))
    assert.equal(progressFull.includes('thread-progress:ctx_dedup_progress'), false)
    const messageFull = sliceThread(html, 'ctx_dedup_message')
    assert.ok(messageFull.includes('thread-message:ctx_dedup_message'))
    assert.ok(messageFull.includes('Ajustando parser de relatórios completo'))
    assert.equal(messageFull.includes('thread-progress:ctx_dedup_message'), false)
    const distinct = sliceThread(html, 'ctx_dedup_distinct')
    assert.ok(distinct.includes('thread-message:ctx_dedup_distinct'))
    assert.ok(distinct.includes('thread-progress:ctx_dedup_distinct'))
    assert.ok(distinct.includes('Ajustando parser'))
    assert.ok(distinct.includes('Executando build final'))
  } finally {
    dom.dispose()
  }
})

test('Item 152: legenda Worker/branch fora do dropdown, cópia só de ctx_ e sem separador órfão', async () => {
  const dom = await mountItem152('item152-legend')
  try {
    const html = dom.root.innerHTML
    const fullThread = sliceThread(html, 'ctx_legend_full')
    assert.ok(fullThread.includes('thread-legend'))
    assert.ok(fullThread.includes('thread-title-link'))
    assert.equal(fullThread.includes('thread-body:ctx_legend_full'), false)
    assert.equal(fullThread.includes('thread-foot'), false)
    const legendFull = legendOf(html, 'ctx_legend_full')
    assert.ok(legendFull.includes('⚡'))
    assert.ok(legendFull.includes('⚡ WORKER #'))
    assert.equal(legendFull.includes('⚙ Worker'), false)
    assert.ok(legendFull.includes('thread-copy-id'))
    assert.ok(legendFull.includes('data-copy-dispatch-id="ctx_legend_full"'))
    assert.ok(legendFull.includes('thread-legend-sep'))
    assert.ok(legendFull.includes('🌿'))
    assert.ok(legendFull.includes('ws-legend'))
    assert.ok(legendFull.includes('feat/item152-legend'))
    const legacyLegend = legendOf(html, 'worker-legacy-1')
    assert.ok(legacyLegend.includes('thread-worker-name'))
    assert.equal(legacyLegend.includes('thread-legend-sep'), false)
    assert.equal(legacyLegend.includes('thread-ws'), false)
    assert.equal(legacyLegend.includes('thread-copy-id'), false)
    assert.equal(legacyLegend.includes('data-copy-dispatch-id'), false)

    dom.requests.length = 0
    let prevented = 0
    let stopped = 0
    const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: { writeText: async () => undefined } },
      configurable: true
    })
    try {
      const copyTarget = new MockElement({
        dataset: { copyDispatchId: 'ctx_legend_full', copyBusy: '1' }
      })
      dom.root.dispatch('click', {
        target: copyTarget,
        preventDefault: () => {
          prevented += 1
        },
        stopPropagation: () => {
          stopped += 1
        }
      })
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    } finally {
      if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator)
      else delete (globalThis as Record<string, unknown>).navigator
    }
    assert.equal(prevented, 1)
    assert.equal(stopped, 1)
    assert.equal(
      dom.requests.some((request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'),
      false
    )
    assert.equal(dom.root.innerHTML.includes('thread-body:ctx_legend_full'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 170: chats-pai acima e workers órfãos preservados; patchTelemetryDom preserva ordem, dropdown e gráfico', async () => {
  const dom = await mountItem152('item152-order')
  try {
    // Item 160: Home ociosa com worker/chat ativo nasce recolhida; expandir restaura gráfico/ordem.
    clickDom(dom, { botHomeCollapseToggle: 'bot-click' })
    clickDom(dom, { botChartToggle: 'bot-click' })
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-click')
    const workerPos = card.indexOf('data-thread-key="ctx_click_worker"')
    const runningPos = card.indexOf('data-thread-key="session:bot-click:chat-running"')
    const noIdPos = card.indexOf('data-thread-key="session:outro-bot:sem-chat"')
    const recentPos = card.indexOf('data-recent-chat-slot="bot-click"')
    assert.ok(runningPos >= 0 && runningPos < noIdPos)
    assert.ok(noIdPos < recentPos && recentPos < workerPos)
    assert.ok(card.indexOf('data-bot-chart-slot="bot-click"') < runningPos)
    assert.ok(card.includes('Chat encerrado no slot'))
    assert.equal(card.includes('data-bot-chat-children'), false)
    assert.ok(card.includes('data-bot-chart-toggle="bot-click" aria-expanded="true"'))
    const chartBefore = parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-click').innerHTML
    assert.ok(chartBefore.includes('bot-chart-area'))

    clickDom(dom, { toggleThread: 'ctx_click_worker' })
    const expandedHtml = dom.root.innerHTML
    assert.equal(expandedHtml.includes('data-toggle-thread="ctx_click_worker"'), false)
    assert.equal(expandedHtml.includes('thread-body:ctx_click_worker'), false)
    assert.ok(expandedHtml.includes('data-bot-chart-toggle="bot-click" aria-expanded="true"'))

    const next = JSON.parse(JSON.stringify(item152Snapshot())) as TelemetrySnapshot
    next.generatedAtMs = NOW + 5_000
    const nextBot = next.bots.find((bot) => bot.id === 'bot-click')!
    nextBot.recentNonHomeChat!.title = 'Chat encerrado atualizado'
    dom.emitSnapshot(next)
    const patchedHtml = dom.root.innerHTML
    assert.equal(patchedHtml, expandedHtml)
    assert.ok(patchedHtml.includes('data-bot-chart-toggle="bot-click" aria-expanded="true"'))
    const patchedCard = sliceCard(patchedHtml, 'bot-click')
    assert.ok(
      patchedCard.indexOf('data-recent-chat-slot="bot-click"') <
        patchedCard.indexOf('data-thread-key="ctx_click_worker"')
    )
    assert.equal(
      parsedSlot(dom, '[data-bot-chart-slot]', 'data-bot-chart-slot', 'bot-click').innerHTML,
      chartBefore
    )
    const updatedRecent = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-click').innerHTML
    assert.ok(updatedRecent.includes('Chat encerrado atualizado'))
    assert.equal(updatedRecent.includes('Chat encerrado no slot'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 152: chats paralelos, worker e Item clicáveis; seta e pílula ctx apenas alternam o dropdown', async () => {
  const dom = await mountItem152('item152-click')
  try {
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-click')
    const runningThread = sliceThread(html, 'session:bot-click:chat-running')
    assert.ok(runningThread.includes('class="bot-secondary-chat-main bot-secondary-chat-link thread-title-link thread-chat-title"'))
    assert.ok(runningThread.includes('bot-secondary-chat-arrow'))
    assert.equal(runningThread.includes('Abrir chat ↗</button>'), false)
    assert.equal(runningThread.includes('thread-chat-open'), false)
    assert.ok(runningThread.includes('data-chat-id="chat-running"'))
    assert.ok(runningThread.includes('metrics-dd-btn'))
    assert.equal(runningThread.includes('data-toggle-thread="session:bot-click:chat-running"'), false)
    assert.ok(runningThread.includes('chat-origin-avatar-fallback'))
    const noChatThread = sliceThread(html, 'session:outro-bot:sem-chat')
    assert.ok(noChatThread.includes('<span class="bot-secondary-chat-main bot-secondary-chat-static"'))
    assert.equal(noChatThread.includes('thread-chat-title'), false)
    assert.equal(noChatThread.includes('thread-chat-open'), false)
    assert.equal(noChatThread.includes('Abrir chat ↗'), false)
    const recentHtml = card.slice(card.indexOf('data-recent-chat-slot="bot-click"'))
    assert.ok(recentHtml.includes('<button type="button" class="bot-secondary-chat-main bot-secondary-chat-link" data-open-bot="bot-click"'))
    assert.equal(recentHtml.includes('bot-secondary-chat-open'), false)
    assert.equal(recentHtml.includes('Abrir chat ↗</button>'), false)
    assert.ok(recentHtml.includes('chat-origin-avatar-fallback'))
    const workerThread = sliceThread(html, 'ctx_click_worker')
    assert.ok(workerThread.includes('class="thread-title thread-title-link"'))
    assert.equal(workerThread.includes('thread-chat-title'), false)
    assert.ok(workerThread.includes('class="mini-btn thread-item-link"'))
    assert.ok(workerThread.includes('Item #152</button>'))
    assert.ok(workerThread.includes('thread-legend:ctx_click_worker'))
    assert.ok(workerThread.includes('data-copy-dispatch-id="ctx_click_worker"'))

    clickDom(dom, {
      openWorkspace: 'ws-click-worker',
      workspaceBranch: 'feat/click-worker',
      workspaceHost: 'local',
      openDispatch: 'ctx_click_worker',
      openExecState: 'active'
    })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const workspaceRequest = dom.requests.find((request) => request.name === 'action:open-workspace')
    assert.ok(workspaceRequest)
    assert.equal((workspaceRequest.input as { workspaceId: string }).workspaceId, 'ws-click-worker')
    assert.equal(dom.requests.some((request) => request.name === 'action:open-bot'), false)
    assert.equal(dom.root.innerHTML.includes('thread-body:ctx_click_worker'), false)

    dom.requests.length = 0
    const itemKey = /data-open-item="([^"]+)"/.exec(workerThread)?.[1] ?? ''
    assert.ok(itemKey)
    clickDom(dom, { openItem: itemKey })
    assert.equal(dom.drawer.hidden, false)
    assert.ok(dom.drawer.innerHTML.includes('ITEM #152'))
    assert.equal(dom.requests.some((request) => request.name === 'action:open-bot'), false)
    assert.equal(dom.requests.some((request) => request.name === 'action:open-workspace'), false)
    assert.equal(dom.root.innerHTML.includes('thread-body:ctx_click_worker'), false)

    const runningTarget = {
      openBot: 'bot-click',
      botName: 'Bot Clique',
      botFolder: 'bot-click',
      chatId: 'chat-running',
      hostId: 'local'
    }
    dom.requests.length = 0
    clickDom(dom, runningTarget)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const runningRequest = dom.requests.find((request) => request.name === 'action:open-bot')
    assert.ok(runningRequest)
    assert.deepEqual(runningRequest.input, {
      botId: 'bot-click',
      botName: 'Bot Clique',
      folder: 'bot-click',
      chatId: 'chat-running',
      hostId: 'local'
    })
    assert.equal(dom.requests.some((request) => request.name === 'action:open-workspace'), false)
    assert.equal(dom.root.innerHTML.includes('thread-body:session:bot-click:chat-running'), false)

    dom.requests.length = 0
    clickDom(dom, runningTarget)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    assert.ok(dom.requests.find((request) => request.name === 'action:open-bot'))

    const closedTarget = {
      openBot: 'bot-click',
      botName: 'Bot Clique',
      botFolder: 'bot-click',
      chatId: 'chat-closed',
      hostId: 'local',
      openRecentChat: 'chat-closed'
    }
    dom.requests.length = 0
    clickDom(dom, closedTarget)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    const closedRequest = dom.requests.find((request) => request.name === 'action:open-bot')
    assert.ok(closedRequest)
    assert.deepEqual(closedRequest.input, {
      botId: 'bot-click',
      botName: 'Bot Clique',
      folder: 'bot-click',
      chatId: 'chat-closed',
      hostId: 'local'
    })
    assert.equal(dom.requests.some((request) => request.name === 'action:open-workspace'), false)

    dom.requests.length = 0
    clickDom(dom, closedTarget)
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    assert.ok(dom.requests.find((request) => request.name === 'action:open-bot'))

    dom.requests.length = 0
    assert.equal(dom.root.innerHTML.includes('data-toggle-thread="ctx_click_worker"'), false)
    assert.equal(dom.root.innerHTML.includes('thread-body:ctx_click_worker'), false)
    assert.equal(
      dom.requests.some((request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'),
      false
    )

    dom.requests.length = 0
    const pillTarget = new MockElement({ dataset: { toggleThread: 'session:bot-click:chat-running' } })
    dom.root.dispatch('click', { target: pillTarget })
    assert.equal(dom.root.innerHTML.includes('thread-body:session:bot-click:chat-running'), false)
    assert.equal(
      dom.requests.some((request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'),
      false
    )

    clickDom(dom, { toggleThread: 'session:bot-click:chat-running' })
    assert.equal(dom.root.innerHTML.includes('thread-body:session:bot-click:chat-running'), false)
    assert.equal(
      dom.requests.some((request) => request.name === 'action:open-bot' || request.name === 'action:open-workspace'),
      false
    )
  } finally {
    dom.dispose()
  }
})
