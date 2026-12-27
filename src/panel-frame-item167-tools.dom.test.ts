import { assert, test } from 'orca/testing'
import { readPanelCss } from './panel-css-helper'
import type { BotNode, TelemetrySnapshot, TokenRoundSeries, WorkerExecution } from './types'
import { NOW, brt, tokens, rounds, makeBot, sliceCard, createDom, clickDom, mountPanelFrameFresh, item145CleanSeries, item145HomeRef, item145Worker, parsedSlot, sliceThread, item151Checklist, taskChecklistSlotOf, item170Snapshot } from './panel-frame-dom-test-helpers'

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

function item167Snapshot(): TelemetrySnapshot {
  const snapshot = item152Snapshot()
  const bot = snapshot.bots.find((entry) => entry.id === 'bot-click')!
  const worker = bot.activeWorkers.find((entry) => entry.dispatchId === 'ctx_click_worker')!
  const seriesRounds: TokenRoundSeries = {
    rounds: [
      {
        atMs: NOW - 90_000,
        input: 10_000,
        cacheRead: 90_000,
        cacheWrite: 0,
        context: 100_000,
        output: 400
      },
      {
        atMs: NOW - 60_000,
        input: 12_000,
        cacheRead: 126_200,
        cacheWrite: 0,
        context: 138_200,
        output: 500
      },
      {
        atMs: NOW - 30_000,
        input: 86_000,
        cacheRead: 4_000,
        cacheWrite: 0,
        context: 90_000,
        output: 300,
        cacheMiss: true
      }
    ],
    total: 3,
    medianContext: 100_000,
    peakContext: 138_200,
    peakRound: 2,
    lastContext: 90_000,
    missCount: 1
  }
  worker.rounds = seriesRounds
  worker.tokens = {
    input: 108_000,
    cacheRead: 220_200,
    output: 1_200,
    cacheWrite: 0,
    reasoning: 0
  }
  worker.toolLog = {
    telemetryAvailable: true,
    entries: [
      {
        timestampMs: NOW - 5_000,
        timeBrt: '10:55:00',
        tool: 'bash',
        target: 'npm test -- worker-pool',
        status: 'ok'
      }
    ]
  }
  worker.tasks = item151Checklist([
    ['Abrir subcard', 'done'],
    ['Validar gráfico Base + Δ', 'in_progress'],
    ['Reportar evidência', 'pending']
  ])
  return snapshot
}

async function mountItem170(tag: string): Promise<ReturnType<typeof createDom>> {
  const dom = createDom(item170Snapshot())
  await mountPanelFrameFresh(tag)
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  return dom
}

test('Item 167: subcard worker em 3 linhas, pílula ctx abre Gráfico com telemetria interna, Tools limpo e Base + Δ real', async () => {
  const dom = createDom(item167Snapshot())
  await mountPanelFrameFresh('item167-subcard')
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  try {
    const workerKey = 'ctx_click_worker'
    const threadMarkup = () => sliceThread(dom.root.innerHTML, workerKey)
    let html = threadMarkup()
    assert.equal((html.match(/class="thread-row thread-row-\d/g) ?? []).length >= 3, true)
    assert.equal(html.includes('bot-tokens'), false, 'L2 não repete pílula ↑in ↓out')
    assert.equal(html.includes('Gráfico</button>'), false, 'não duplica botão Gráfico')
    assert.equal(html.includes('worker-telemetry'), false, 'sem caixa solta de telemetria')
    assert.ok(html.includes('ctx 90,0k · 9,0% · 3r'))
    assert.ok(html.includes('thread-tasks-toggle'))
    assert.ok(html.includes('▸ ☑ 1/3'))
    assert.equal(html.includes('task-checklist-card'), false, 'recolhido não renderiza 4ª linha')
    assert.ok(html.includes('data-toggle-tool-log="ctx_click_worker" aria-expanded="false"'))

    // Apenas Tools aberto: só o log de tools, sem telemetria/gráfico soltos.
    clickDom(dom, { toggleToolLog: workerKey })
    html = dom.root.innerHTML
    assert.ok(html.includes('thread-tool-log:ctx_click_worker'))
    assert.equal(html.includes('thread-body:ctx_click_worker'), false)
    assert.equal(html.includes('thread-chart-panel'), false)
    assert.equal(html.includes('worker-telemetry'), false)
    assert.ok(html.includes('thread-chart-telemetry') === false)

    // Pílula ctx abre o painel do Gráfico: faixa completa no topo + barras Base + Δ.
    clickDom(dom, { toggleThreadChart: workerKey })
    html = threadMarkup()
    assert.ok(html.includes('data-thread-chart-panel="ctx_click_worker"'))
    assert.ok(html.includes('data-toggle-thread-chart="ctx_click_worker" aria-expanded="true"'))
    const panelStart = html.indexOf('data-thread-chart-panel="ctx_click_worker"')
    const panelEnd = html.indexOf('class="thread-body"', panelStart)
    const panel = html.slice(panelStart, panelEnd > panelStart ? panelEnd : undefined)
    assert.ok(panel.includes('thread-chart-telemetry'))
    assert.ok(panel.indexOf('thread-chart-telemetry') < panel.indexOf('bot-chart-area'))
    assert.ok(panel.includes('90,0k / 1M · 9,0%'))
    assert.ok(panel.includes('↑ 108,0k'))
    assert.ok(panel.includes('↻ 220,2k'))
    assert.ok(panel.includes('↓ 1,2k'))
    assert.ok(panel.includes('cache hit 67,1%'))
    assert.equal(panel.includes('NaN'), false)
    assert.equal(panel.includes('height:-'), false)
    assert.ok(panel.includes('bot-seg-base'))
    assert.ok(panel.includes('bot-seg-delta'))
    assert.ok(panel.includes('bot-seg-miss'))
    assert.ok(panel.includes('data-base="100000" data-delta="38200"'))
    assert.ok(panel.includes('data-base="90000" data-delta="-48200"'))
    assert.ok(panel.includes('ctx-bar-green is-last is-miss'))
    assert.ok(panel.includes('R3') && panel.includes('(-48,2k)'))
    assert.ok(panel.includes('cache 4,4%'))
    assert.ok(panel.includes('⚠ 1× cache miss'))

    // Tarefas: toggle compacto da L3 expande o checklist sem barra redundante; refresh preserva aberto.
    const checklistKey = `worker:${workerKey}`
    clickDom(dom, { toggleThreadTasks: checklistKey })
    html = dom.root.innerHTML
    assert.ok(html.includes(`data-toggle-thread-tasks="${checklistKey}" aria-expanded="true"`))
    assert.ok(html.includes('▾ ☑ 1/3'))
    assert.ok(html.includes('thread-tool-log:ctx_click_worker'))
    assert.ok(html.includes('data-thread-chart-panel="ctx_click_worker"'))
    assert.ok(html.includes('thread-chart-telemetry'))
    assert.ok(html.includes(`data-task-checklist-slot="${checklistKey}"`))
    assert.equal(html.includes('task-checklist-card is-collapsed'), false)
    let taskSlotHtml = taskChecklistSlotOf(dom.root, checklistKey).innerHTML
    assert.ok(taskSlotHtml.includes('task-checklist-card'))
    assert.ok(taskSlotHtml.includes('task-checklist-list'))
    assert.ok(taskSlotHtml.includes('Abrir subcard'))
    assert.equal(taskSlotHtml.includes('task-checklist-head'), false)
    assert.equal(taskSlotHtml.includes('data-task-checklist-toggle'), false)
    assert.equal(taskSlotHtml.includes('is-collapsed'), false)

    const refreshed = JSON.parse(JSON.stringify(item167Snapshot())) as TelemetrySnapshot
    dom.emitSnapshot(refreshed)
    html = dom.root.innerHTML
    assert.ok(html.includes('thread-tool-log:ctx_click_worker'))
    assert.ok(html.includes('data-thread-chart-panel="ctx_click_worker"'))
    assert.ok(html.includes(`data-toggle-thread-tasks="${checklistKey}" aria-expanded="true"`))
    assert.equal(html.includes('task-checklist-card is-collapsed'), false)
    assert.ok(html.includes('▾ ☑ 1/3'))
    taskSlotHtml = taskChecklistSlotOf(dom.root, checklistKey).innerHTML
    assert.ok(taskSlotHtml.includes('task-checklist-card'))
    assert.ok(taskSlotHtml.includes('Abrir subcard'))

    clickDom(dom, { toggleThreadTasks: checklistKey })
    html = dom.root.innerHTML
    assert.ok(html.includes(`data-toggle-thread-tasks="${checklistKey}" aria-expanded="false"`))
    assert.ok(html.includes('▸ ☑ 1/3'))
    assert.equal(html.includes('task-checklist-card'), false)
    assert.equal(taskChecklistSlotOf(dom.root, checklistKey).innerHTML, '')

    // Sem tarefas registradas: sem toggle compacto e sem cartão de checklist.
    const sessionWithoutTasks = sliceThread(dom.root.innerHTML, 'session:bot-click:chat-running')
    assert.equal(sessionWithoutTasks.includes('thread-tasks-toggle'), false)
    assert.equal(sessionWithoutTasks.includes('task-checklist-card'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 167: summaryOnly ou steps vazio vira badge estático sem button, caret ou cartão de checklist', async () => {
  const snapshot = item167Snapshot()
  const worker = snapshot.bots
    .flatMap((bot) => bot.activeWorkers)
    .find((entry) => entry.dispatchId === 'ctx_click_worker')!
  worker.tasks = item151Checklist(
    [
      ['Abrir subcard', 'done'],
      ['Validar gráfico Base + Δ', 'in_progress'],
      ['Reportar evidência', 'pending']
    ],
    { summaryOnly: true }
  )
  const dom = createDom(snapshot)
  await mountPanelFrameFresh('item167-tasks-static')
  for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
  }
  try {
    let html = sliceThread(dom.root.innerHTML, 'ctx_click_worker')
    assert.equal(html.includes('data-toggle-thread-tasks'), false)
    assert.equal(html.includes('<button type="button" class="thread-tasks-toggle'), false)
    assert.equal(/class="thread-tasks-toggle is-static"[^>]*aria-expanded/.test(html), false)
    assert.ok(html.includes('class="thread-tasks-toggle is-static"'))
    assert.ok(html.includes('☑ 1/3'))
    assert.ok(html.includes('Resumo compactado pelo orçamento do snapshot'))
    assert.equal(html.includes('task-checklist-card'), false)

    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    next.revision = snapshot.revision + 1
    next.bots
      .flatMap((bot) => bot.activeWorkers)
      .find((entry) => entry.dispatchId === 'ctx_click_worker')!.tasks = {
      done: 0,
      total: 2,
      steps: []
    }
    dom.emitSnapshot(next)
    html = sliceThread(dom.root.innerHTML, 'ctx_click_worker')
    assert.equal(html.includes('data-toggle-thread-tasks'), false)
    assert.equal(html.includes('<button type="button" class="thread-tasks-toggle'), false)
    assert.equal(/class="thread-tasks-toggle is-static"[^>]*aria-expanded/.test(html), false)
    assert.ok(html.includes('☑ 0/2'))
    assert.ok(html.includes('Resumo compactado pelo orçamento do snapshot'))
    assert.equal(html.includes('task-checklist-card'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 170: chat-pai Handoff roxo acima de múltiplos workers filhos com conector vertical roxo', async () => {
  const dom = await mountItem170('item170-handoff-parent')
  try {
    const html = dom.root.innerHTML
    const card = sliceCard(html, 'bot-orca-dev')
    assert.ok(card.includes('data-chat-node="recent:bot-orca-dev" data-chat-kind="handoff" data-chat-source="recent"'))
    assert.ok(card.includes('bot-chat-parent-handoff'))
    assert.equal(card.includes('Handoff ·'), false)
    assert.equal(card.includes('bot-secondary-chat-tag'), false)
    assert.ok(card.includes('class="bot-secondary-chat-origin bot-secondary-chat-origin-static"'))
    assert.ok(card.includes('Revisar item 169'))
    assert.ok(card.includes('ctx 5% · 7r'))
    assert.ok(card.includes('· há 5m'))
    assert.equal(card.includes('○ '), false)
    assert.ok(card.includes('class="avatar chat-origin-avatar"'))
    assert.ok(card.includes('data-chat-origin-bot="bot-team-lead"'))
    assert.ok(card.includes('src="../assets/bot-mascots/A1.svg"'))
    assert.ok(card.includes('<div class="bot-chat-children" data-chat-children="recent:bot-orca-dev" data-chat-kind="handoff">'))
    const rowPos = card.indexOf('bot-secondary-chat-row')
    const connectorPos = card.indexOf('data-chat-children="recent:bot-orca-dev"')
    const childAPos = card.indexOf('data-thread-key="ctx_h1"')
    const childBPos = card.indexOf('data-thread-key="ctx_h2"')
    assert.ok(rowPos >= 0 && rowPos < connectorPos)
    assert.ok(connectorPos < childAPos && childAPos < childBPos)
    assert.equal((card.match(/data-thread-key="ctx_h1"/g) ?? []).length, 1)
    assert.equal((card.match(/data-thread-key="ctx_h2"/g) ?? []).length, 1)
    assert.equal((card.match(/class="bot-secondary-chat-row /g) ?? []).length, 1)
    assert.equal((card.match(/class="bot-chat-child[ "]/g) ?? []).length, 2)
    assert.ok(card.includes('<div class="bot-chat-child" data-chat-child="ctx_h1" data-dom-key="chat-child:ctx_h1" data-tree-tone="healthy">'))
    assert.ok(card.includes('<div class="bot-chat-child is-last" data-chat-child="ctx_h2" data-dom-key="chat-child:ctx_h2" data-tree-tone="alert">'))
    assert.ok(card.includes('<span class="bot-chat-dot" data-tree-dot="healthy" data-dom-key="chat-dot:ctx_h1" aria-hidden="true"></span>'))
    assert.ok(card.includes('<span class="bot-chat-dot" data-tree-dot="alert" data-dom-key="chat-dot:ctx_h2" aria-hidden="true"></span>'))
    assert.ok(card.includes('class="thread st-worker-active is-worker-active is-worker-linked" data-dom-key="thread:ctx_h1"'))
    const css = readPanelCss()
    assert.match(
      css,
      /\.bot-secondary-chat-row\[data-chat-kind="handoff"\] \.chat-origin-avatar\s*\{[^}]*var\(--tf-bot-handoff\)/s
    )
    assert.match(
      css,
      /\.bot-chat-children\[data-chat-kind="handoff"\]\s*\{[^}]*--tf-tree-wire: color-mix\(in srgb, var\(--tf-bot-handoff\) 55%, transparent\)/s
    )
    assert.match(
      css,
      /\.bot-secondary-chat-row\.bot-chat-parent-handoff\s*\{[^}]*border: 1px solid color-mix\(in srgb, var\(--tf-bot-handoff\) 38%, var\(--tf-border\)\)/s
    )
    assert.match(
      css,
      /\.bot-secondary-chat-row\.bot-chat-parent-chat\s*\{[^}]*border: 1px solid color-mix\(in srgb, var\(--tf-bot-chat\) 38%, var\(--tf-border\)\)/s
    )
    assert.match(css, /\.bot-chat-child::before\s*\{[^}]*width: 1\.5px;/s)
    assert.match(css, /\.bot-chat-child\.is-last::before\s*\{[^}]*height: 18px;/s)
    assert.match(css, /\.bot-chat-child::after\s*\{[^}]*width: 16px;/s)
    assert.match(css, /\.bot-chat-dot\s*\{[^}]*background: var\(--tf-tree-dot-color, var\(--tf-tree-dot-healthy\)\);/s)
  } finally {
    dom.dispose()
  }
})

test('Item 170: chat direto azul acima de worker filho com conector vertical azul', async () => {
  const dom = await mountItem170('item170-direct-parent')
  try {
    const card = sliceCard(dom.root.innerHTML, 'bot-direct-chat')
    assert.ok(card.includes('data-chat-kind="chat" data-chat-source="recent"'))
    assert.ok(card.includes('bot-chat-parent-chat'))
    assert.ok(card.includes('<span class="bot-secondary-chat-tag">Chat</span>'))
    assert.ok(card.includes('Nova tarefa direta'))
    assert.ok(card.includes('ctx 12% · 3r'))
    assert.ok(card.includes('· agora'))
    assert.equal(card.includes('○ '), false)
    assert.ok(card.includes('<div class="bot-chat-children" data-chat-children="recent:bot-direct-chat" data-chat-kind="chat">'))
    const connectorPos = card.indexOf('data-chat-children="recent:bot-direct-chat"')
    const childPos = card.indexOf('data-thread-key="ctx_d1"')
    assert.ok(connectorPos >= 0 && connectorPos < childPos)
    assert.equal((card.match(/data-thread-key="ctx_d1"/g) ?? []).length, 1)
    assert.ok(card.includes('<div class="bot-chat-child is-last" data-chat-child="ctx_d1" data-dom-key="chat-child:ctx_d1" data-tree-tone="healthy">'))
    assert.ok(card.includes('<span class="bot-chat-dot" data-tree-dot="healthy" data-dom-key="chat-dot:ctx_d1" aria-hidden="true"></span>'))
    assert.equal(card.includes('data-tree-tone="alert"'), false)
    const css = readPanelCss()
    assert.match(
      css,
      /\.bot-chat-children\[data-chat-kind="chat"\]\s*\{[^}]*--tf-tree-wire: color-mix\(in srgb, var\(--tf-bot-chat\) 55%, transparent\)/s
    )
  } finally {
    dom.dispose()
  }
})

test('Item 173: worker filho com cache miss acende dot âmbar e alerta o subcard mesmo com contexto baixo', async () => {
  const snapshot = item170Snapshot()
  const orcaDev = snapshot.bots.find((bot) => bot.id === 'bot-orca-dev')!
  const workerB = orcaDev.activeWorkers.find((worker) => worker.dispatchId === 'ctx_h2')!
  workerB.modelContextLimit = 1_000_000
  workerB.rounds = { ...rounds([30_000, 50_000], NOW - 60_000), missCount: 1 }
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('item173-cache-miss')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    const card = sliceCard(dom.root.innerHTML, 'bot-orca-dev')
    assert.ok(card.includes('<div class="bot-chat-child is-last" data-chat-child="ctx_h2" data-dom-key="chat-child:ctx_h2" data-tree-tone="alert">'))
    assert.ok(card.includes('<span class="bot-chat-dot" data-tree-dot="alert" data-dom-key="chat-dot:ctx_h2" aria-hidden="true"></span>'))
    assert.ok(card.includes('<div class="bot-chat-child" data-chat-child="ctx_h1" data-dom-key="chat-child:ctx_h1" data-tree-tone="healthy">'))
    assert.ok(card.includes('<span class="bot-chat-dot" data-tree-dot="healthy" data-dom-key="chat-dot:ctx_h1" aria-hidden="true"></span>'))
  } finally {
    dom.dispose()
  }
})

test('Item 170: worker da Home/sem chat-pai não cria barra-pai falsa nem conector vazio', async () => {
  const dom = await mountItem170('item170-orphan')
  try {
    const card = sliceCard(dom.root.innerHTML, 'bot-home-orphan')
    assert.ok(card.includes('data-thread-key="ctx_orphan"'))
    assert.ok(card.includes('Worker da Home'))
    assert.equal(card.includes('bot-secondary-chat-row'), false)
    assert.equal(card.includes('bot-chat-children'), false)
    assert.equal(card.includes('bot-chat-child'), false)
    assert.equal(card.includes('bot-chat-dot'), false)
    assert.equal(card.includes('data-tree-tone'), false)
    assert.equal(card.includes('data-tree-dot'), false)
    assert.equal(card.includes('data-chat-parent'), false)
    assert.equal(card.includes('data-chat-kind'), false)
    assert.ok(card.includes('data-recent-chat-slot="bot-home-orphan"></div>'))
  } finally {
    dom.dispose()
  }
})

test('Item 170: chats Handoff/diretos sem workers usam a mesma barra compacta sem conector vazio', async () => {
  const dom = await mountItem170('item170-no-children')
  try {
    const html = dom.root.innerHTML
    const handoffOnly = sliceCard(html, 'bot-handoff-only')
    assert.equal(handoffOnly.includes('Handoff ·'), false)
    assert.equal(handoffOnly.includes('bot-secondary-chat-tag'), false)
    assert.ok(handoffOnly.includes('bot-secondary-chat-origin-static'))
    assert.ok(handoffOnly.includes('Handoff sem workers'))
    assert.ok(handoffOnly.includes('ctx 8% · 2r'))
    assert.ok(handoffOnly.includes('· há 2m'))
    assert.equal(handoffOnly.includes('○ '), false)
    assert.equal(handoffOnly.includes('bot-chat-children'), false)
    assert.equal(handoffOnly.includes('bot-chat-child'), false)
    assert.equal(handoffOnly.includes('bot-chat-dot'), false)
    assert.equal((handoffOnly.match(/class="bot-secondary-chat-row /g) ?? []).length, 1)

    const fallback = sliceCard(html, 'bot-handoff-fallback')
    assert.ok(fallback.includes('data-chat-kind="handoff"'))
    assert.equal(fallback.includes('bot-secondary-chat-tag'), false)
    assert.equal(fallback.includes('Handoff ·'), false)
    assert.ok(fallback.includes('ctx 5%'))
    assert.equal(fallback.includes('4r'), false)
    assert.equal(fallback.includes('bot-chat-children'), false)
    assert.equal(fallback.includes('NaN'), false)
    assert.equal(fallback.includes('undefined'), false)

    const noMeta = sliceCard(html, 'bot-direct-nometa')
    assert.ok(noMeta.includes('data-chat-kind="chat"'))
    assert.ok(noMeta.includes('<span class="bot-secondary-chat-tag">Chat</span>'))
    assert.ok(noMeta.includes('· agora'))
    assert.equal(noMeta.includes('bot-secondary-chat-meta'), false)
    assert.equal(noMeta.includes('NaN'), false)
    assert.equal(noMeta.includes('undefined'), false)
    assert.equal(noMeta.includes('○ '), false)
    assert.equal(noMeta.includes('bot-chat-children'), false)
    assert.equal(/\b\d+r\b/.test(noMeta), false)

    const roundsOnly = sliceCard(html, 'bot-rounds-only')
    assert.ok(roundsOnly.includes('ctx — · 4r'))
    assert.equal(roundsOnly.includes('NaN'), false)
    assert.equal(roundsOnly.includes('undefined'), false)
    assert.equal(roundsOnly.includes('○ '), false)
    assert.equal(roundsOnly.includes('bot-chat-children'), false)
  } finally {
    dom.dispose()
  }
})

test('Item 170: patchTelemetryDom preserva Tools, ctx/Gráfico e Tarefas dos workers filhos', async () => {
  const initial = item170Snapshot()
  const dom = createDom(initial)
  try {
    await mountPanelFrameFresh('item170-patch')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    clickDom(dom, { toggleThreadChart: 'ctx_h1' })
    clickDom(dom, { toggleToolLog: 'ctx_h1' })
    clickDom(dom, { toggleThreadTasks: 'worker:ctx_h1' })
    const expandedHtml = dom.root.innerHTML
    assert.equal(expandedHtml.includes('data-toggle-thread="ctx_h1"'), false)
    assert.equal(sliceThread(expandedHtml, 'ctx_h1').includes('thread-body'), false)
    assert.ok(expandedHtml.includes('data-thread-chart-panel="ctx_h1"'))
    assert.ok(expandedHtml.includes('data-toggle-thread-chart="ctx_h1" aria-expanded="true"'))
    assert.ok(expandedHtml.includes('thread-tool-log:ctx_h1'))
    assert.ok(expandedHtml.includes('data-toggle-tool-log="ctx_h1" aria-expanded="true"'))
    assert.ok(expandedHtml.includes('data-toggle-thread-tasks="worker:ctx_h1" aria-expanded="true"'))
    assert.ok(expandedHtml.includes('data-chat-children="recent:bot-orca-dev"'))
    assert.ok(
      expandedHtml.indexOf('data-chat-children="recent:bot-orca-dev"') <
        expandedHtml.indexOf('data-thread-key="ctx_h1"')
    )

    const next = JSON.parse(JSON.stringify(initial)) as TelemetrySnapshot
    next.generatedAtMs = NOW + 5_000
    next.bots.find((bot) => bot.id === 'bot-orca-dev')!.recentNonHomeChat!.title =
      'Team lead: Revisar item 169 atualizado'
    dom.emitSnapshot(next)
    const patchedSlot = parsedSlot(dom, '[data-recent-chat-slot]', 'data-recent-chat-slot', 'bot-orca-dev').innerHTML
    assert.ok(patchedSlot.includes('Revisar item 169 atualizado'))
    assert.equal(patchedSlot.includes('Revisar item 169</span>'), false)
    assert.equal(patchedSlot.includes('Handoff ·'), false)
    assert.equal(patchedSlot.includes('bot-secondary-chat-tag'), false)
    assert.ok(patchedSlot.includes('bot-secondary-chat-origin-static'))
    assert.ok(patchedSlot.includes('ctx 5% · 7r'))
    const patched = sliceCard(dom.root.innerHTML, 'bot-orca-dev')
    assert.equal(dom.root.innerHTML, expandedHtml)
    assert.equal(patched.includes('data-toggle-thread="ctx_h1"'), false)
    assert.equal(sliceThread(patched, 'ctx_h1').includes('thread-body'), false)
    assert.ok(patched.includes('data-chat-children="recent:bot-orca-dev"'))
    assert.ok(patched.includes('data-thread-key="ctx_h1"'))
    assert.ok(patched.includes('data-thread-key="ctx_h2"'))
    assert.ok(patched.includes('data-thread-chart-panel="ctx_h1"'))
    assert.ok(patched.includes('data-toggle-thread-chart="ctx_h1" aria-expanded="true"'))
    assert.ok(patched.includes('thread-tool-log:ctx_h1'))
    assert.ok(patched.includes('data-toggle-tool-log="ctx_h1" aria-expanded="true"'))
    assert.ok(patched.includes('data-toggle-thread-tasks="worker:ctx_h1" aria-expanded="true"'))
    assert.ok(patched.includes('task-checklist-card'))
    assert.equal((patched.match(/data-thread-key="ctx_h1"/g) ?? []).length, 1)
    assert.equal((patched.match(/class="bot-secondary-chat-row /g) ?? []).length, 1)
  } finally {
    dom.dispose()
  }
})
