import { assert, test } from 'orca/testing'
import type { BotNode, TaskFlowItem, TelemetrySnapshot } from './types'
import { NOW, brt, tokens, rounds, makeBot, sliceCard, createDom, clickDom, mountPanelFrameFresh } from './panel-frame-dom-test-helpers'
import type { ParsedRingNode } from './panel-frame-dom-test-helpers'

function stage3TopSnapshot(): TelemetrySnapshot {
  const bots: BotNode[] = [
    makeBot({
      id: 'bot-top-local-work',
      name: 'Bot Top Trabalhando',
      liveState: 'working',
      hostId: 'local',
      hostKind: 'local',
      lastActivityAtMs: NOW - 10_000,
      lastActivityAt: brt(NOW - 10_000)
    }),
    makeBot({
      id: 'bot-top-local-review',
      name: 'Bot Top Revisão',
      liveState: 'reviewing',
      hostId: 'local',
      hostKind: 'local',
      lastActivityAtMs: NOW - 20_000,
      lastActivityAt: brt(NOW - 20_000)
    }),
    makeBot({
      id: 'bot-top-ssh-wait',
      name: 'Bot Top SSH',
      liveState: 'waiting',
      hostId: 'runtime:paired-env',
      hostKind: 'ssh',
      hostDetail: 'paired-env',
      lastActivityAtMs: NOW - 30_000,
      lastActivityAt: brt(NOW - 30_000)
    })
  ]
  const items: TaskFlowItem[] = [
    {
      number: 1,
      title: 'Pedido humano no topo',
      ownerBotId: 'bot-top-local-work',
      ownerBotName: 'Bot Top Trabalhando',
      currentStage: 'human-gate',
      nextStepLabel: 'Decidir pedido',
      status: 'needs-you',
      progressPct: 0,
      linkedDispatches: [],
      updatedAtMs: NOW,
      createdAtMs: NOW
    },
    {
      number: 2,
      title: 'Aguardando externo no topo',
      ownerBotId: 'bot-top-local-work',
      ownerBotName: 'Bot Top Trabalhando',
      currentStage: 'release',
      nextStepLabel: 'Aguardar CI',
      status: 'waiting',
      progressPct: 50,
      linkedDispatches: [],
      updatedAtMs: NOW,
      createdAtMs: NOW
    }
  ]
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots,
    sessionBots: {},
    items,
    edges: [],
    summary: {
      needsYou: 1,
      inProgress: 1,
      waiting: 1,
      activeWorkersLocal: 2,
      activeWorkersSsh: 1
    },
    warnings: [],
    systemMetrics: {
      atMs: NOW,
      worker: { rssBytes: 1024, cpuPercent: 0 },
      host: {
        totalMemBytes: 2048,
        freeMemBytes: 778,
        usedMemBytes: 1270,
        memoryUsagePercent: 62,
        cpuPercent: 13,
        cpuCount: 2
      }
    }
  }
}

function stage3BeltSnapshot(options: {
  planned: number
  active?: number
  revision?: number
}): TelemetrySnapshot {
  const items: TaskFlowItem[] = []
  for (let index = 1; index <= (options.active ?? 0); index += 1) {
    items.push({
      number: index,
      title: `Ativo ${index}`,
      ownerBotId: 'bot-belt',
      ownerBotName: 'Bot Esteira',
      currentStage: 'autor',
      nextStepLabel: 'Seguir fluxo',
      status: 'waiting',
      progressPct: 40,
      linkedDispatches: [],
      updatedAtMs: NOW - index * 1_000,
      createdAtMs: NOW - index * 1_000
    })
  }
  for (let index = 1; index <= options.planned; index += 1) {
    items.push({
      number: 100 + index,
      title: `Planejado ${index}`,
      ownerBotId: 'bot-belt',
      ownerBotName: 'Bot Esteira',
      currentStage: 'spec',
      nextStepLabel: 'Aguardando priorização',
      status: 'planned',
      progressPct: 0,
      linkedDispatches: [],
      updatedAtMs: NOW - index * 10_000,
      createdAtMs: NOW - index * 10_000
    })
  }
  return {
    generatedAtMs: NOW,
    revision: options.revision ?? 1,
    bots: [
      makeBot({
        id: 'bot-belt',
        name: 'Bot Esteira',
        liveState: 'idle',
        hostId: 'local',
        hostKind: 'local'
      })
    ],
    sessionBots: {},
    items,
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: options.active ?? 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function stage3RingSnapshot(): TelemetrySnapshot {
  const homeRef = {
    sessionId: 'chat-ring',
    title: 'Home',
    isHome: true,
    lastActivityAt: brt(NOW - 60_000),
    lastActivityAtMs: NOW - 60_000,
    hasLocalTelemetry: true
  }
  return {
    generatedAtMs: NOW,
    revision: 1,
    bots: [
      makeBot({
        id: 'bot-ring',
        name: 'Bot Anel',
        liveState: 'idle',
        chatScopeLabel: 'Home',
        telemetryChat: homeRef,
        latestChat: homeRef,
        hasLocalTelemetry: true,
        chatTokens: tokens({ input: 4_000, output: 500, cacheRead: 9_500 }),
        chatRounds: rounds([40_000, 96_500], NOW - 60_000),
        modelContextLimit: 1_000_000,
        lastActivityAtMs: NOW - 60_000,
        lastActivityAt: brt(NOW - 60_000)
      })
    ],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

test('Estágio 3: topo slim em 2 faixas com HUD, fila, Estado, Motor e popover de sistema', async () => {
  const dom = createDom(stage3TopSnapshot())
  try {
    await mountPanelFrameFresh('top')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    assert.ok(html.includes('class="tac-bar pa-top-wrap"'))
    const row1Start = html.indexOf('<div class="tac-row tac-row-1 pa-top">')
    assert.ok(row1Start >= 0)
    const row1End = Math.min(
      ...[
        'id="tac-filters"',
        'data-dom-key="pipeline"',
        'data-dom-key="bots-section"'
      ]
        .map((marker) => html.indexOf(marker, row1Start))
        .filter((index) => index > row1Start)
    )
    const row1 = html.slice(row1Start, row1End)
    assert.ok(row1.includes('live-dot pa-live-dot'))
    assert.ok(row1.includes('>Team Flow<'))
    assert.ok(row1.includes('Local 2'))
    assert.ok(row1.includes('SSH 1'))
    assert.ok(row1.includes('RAM 62%'))
    assert.ok(row1.includes('CPU 13%'))
    assert.ok(row1.includes('data-toggle-sys="1"'))
    assert.ok(row1.includes('aria-controls="tac-sys-popover"'))
    assert.equal(row1.includes('data-refresh="1"'), false)
    assert.equal(row1.includes('>↻</button>'), false)
    assert.equal(row1.includes('pa-refresh'), false)
    assert.ok(row1.includes('data-toggle-filters="1"'))
    assert.ok(row1.includes('data-toggle-esteira="1"'))
    assert.ok(row1.includes('⚙ Filtros'))
    assert.ok(row1.includes('📋 Esteira'))
    assert.ok(row1.includes('data-header-needs="1"'))
    assert.ok(row1.includes('data-needs-count="1"'))
    assert.equal(html.includes('class="tac-chips"'), false)
    assert.equal(html.includes('data-dom-key="human-gate"'), false)
    assert.equal(html.includes('class="gate-card"'), false)
    assert.match(
      html,
      /<div class="pipe-row needs"[^>]*data-open-item="[^"]+"[^>]*role="button" tabindex="0"/
    )
    assert.ok(html.includes('Precisa de você'))
    assert.ok(html.includes('Decisão humana'))
    assert.equal(html.includes('filtersExpanded'), false)
    assert.equal(html.includes('id="tac-filters"'), false)
    assert.equal(html.includes('data-filters-active="1"'), false)

    clickDom(dom, { toggleFilters: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('id="tac-filters"'))
    assert.ok(html.includes('data-toggle-filters="1" aria-expanded="true"'))
    assert.equal((html.match(/data-quick="needs"/g) ?? []).length, 2)
    const row2Start = html.indexOf('<div class="tac-row tac-row-2 open pa-filterbar"')
    assert.ok(row2Start > row1Start)
    const row2Ends = [
      'data-dom-key="pipeline"',
      'data-dom-key="bots-section"'
    ]
      .map((marker) => html.indexOf(marker, row2Start))
      .filter((index) => index > row2Start)
    const row2 = html.slice(row2Start, Math.min(...row2Ends))
    assert.ok(row2.includes('pa-segs-queue tac-chip-group tac-chip-group-status'))
    assert.ok(row2.includes('class="pa-seg tac-chip needs has-count'))
    assert.ok(row2.includes('class="pa-seg tac-chip work has-count'))
    assert.ok(row2.includes('class="pa-seg tac-chip wait has-count'))
    assert.ok(row2.includes('1 Você</button>'))
    assert.ok(row2.includes('tf-needs-q'))
    assert.ok(row2.includes('>1 Ativo</button>'))
    assert.ok(row2.includes('>1 Espera</button>'))
    assert.ok(row2.includes('>Todos (3)</button>'))
    assert.ok(row2.includes('>Ativos (1)</button>'))
    assert.ok(row2.includes('>Revisão (1)</button>'))
    assert.ok(row2.includes('>Não ociosos (3)</button>'))
    assert.ok(row2.includes('>Bloq. (0)</button>'))
    assert.ok(row2.includes('data-filter="antigravity"'))
    assert.ok(row2.includes('assets/agent-icons/antigravity.png'))
    assert.ok(row2.includes('Antigravity</button>'))
    assert.ok(row2.includes('data-filter="opencode"'))
    assert.ok(row2.includes('assets/agent-icons/opencode.png'))
    assert.ok(row2.includes('OpenCode Go</button>'))

    clickDom(dom, { toggleSys: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('id="tac-sys-popover"'))
    clickDom(dom, { toggleSys: '1' })
    assert.equal(dom.root.innerHTML.includes('id="tac-sys-popover"'), false)
  } finally {
    dom.dispose()
  }
})

test('Estágio 3: esteira elástica — colapso, atalho Backlog, expandir/recolher e edge cases', async () => {
  const dom = createDom(stage3BeltSnapshot({ planned: 4 }))
  try {
    await mountPanelFrameFresh('belt')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    assert.equal(html.includes('id="tac-esteira"'), false)
    assert.ok(html.includes('data-toggle-esteira="1"'))
    clickDom(dom, { toggleEsteira: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('id="tac-esteira"'))
    assert.ok(html.includes('class="panel-box table-pipe-box pa-belt"'))
    assert.ok(html.includes('data-belt-empty-collapsed="1"'))
    assert.ok(html.includes('class="pa-belt-empty-inline"'))
    assert.ok(html.includes('0 aberto(s) em Ativos · Sem itens no filtro atual.'))
    assert.ok(html.includes('data-belt-backlog-shortcut="1"'))
    assert.ok(html.includes('Abrir Backlog (4) →'))
    assert.ok(html.includes('data-toggle-empty-belt="1"'))
    assert.ok(html.includes('Expandir colunas'))
    assert.equal(html.includes('class="pipe-head"'), false)
    assert.equal(html.includes('class="table-pipe"'), false)

    clickDom(dom, { toggleEmptyBelt: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-empty-collapsed="0"'))
    assert.equal(html.includes('class="pa-belt-empty-inline"'), false)
    assert.ok(html.includes('class="pa-belt-manual-bar"'))
    assert.ok(html.includes('Recolher faixa vazia'))
    assert.ok(html.includes('class="pa-belt-body pa-belt-table"'))
    assert.ok(html.includes('class="table-pipe"'))
    assert.ok(html.includes('<div class="pipe-head" role="row">'))
    for (const column of ['Status', 'Item', 'Dono', 'Vínculo', 'Aberto há', 'Backlog']) {
      assert.ok(html.includes(`>${column}</span>`), `cabeçalho vazio deveria conter ${column}`)
    }

    clickDom(dom, { toggleEmptyBelt: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-empty-collapsed="1"'))
    assert.ok(html.includes('class="pa-belt-empty-inline"'))
    assert.equal(html.includes('class="pa-belt-manual-bar"'), false)

    clickDom(dom, { itemsTab: 'backlog', beltBacklogShortcut: '1' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-tab="backlog"'))
    assert.ok(html.includes('data-belt-empty-collapsed="0"'))
    assert.equal(html.includes('class="pa-belt-empty-inline"'), false)
    assert.ok(html.includes('data-dom-key="backlog-panel"'))
    assert.ok(html.includes('Planejado 1'))
    assert.ok(html.includes('Planejado 4'))

    clickDom(dom, { itemsTab: 'active' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-empty-collapsed="1"'))
    assert.ok(html.includes('data-belt-backlog-shortcut="1"'))
    dom.emitSnapshot(stage3BeltSnapshot({ planned: 0, revision: 2 }))
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-empty-collapsed="1"'))
    assert.ok(html.includes('class="pa-belt-empty-inline"'))
    assert.ok(html.includes('0 aberto(s) em Ativos · Sem itens no filtro atual.'))
    assert.equal(html.includes('data-belt-backlog-shortcut'), false)
    assert.equal(html.includes('Abrir Backlog (0) →'), false)

    dom.emitSnapshot(stage3BeltSnapshot({ planned: 0, active: 1, revision: 3 }))
    html = dom.root.innerHTML
    assert.equal(html.includes('class="pa-belt-empty-inline"'), false)
    assert.ok(html.includes('data-belt-empty-collapsed="0"'))
    assert.ok(html.includes('class="table-pipe"'))
    assert.ok(html.includes('Ativo 1'))

    clickDom(dom, { pipeView: 'activity' })
    html = dom.root.innerHTML
    assert.equal(html.includes('class="pa-belt-empty-inline"'), false)
    assert.ok(html.includes('data-dom-key="activity-feed"'))
    assert.ok(html.includes('data-dom-key="activity-empty"'))
    assert.equal(html.includes('data-toggle-empty-belt'), false)

    clickDom(dom, { itemsTab: 'completed' })
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    html = dom.root.innerHTML
    assert.ok(html.includes('data-belt-tab="completed"'))
    assert.equal(html.includes('class="pa-belt-empty-inline"'), false)
    for (const windowKey of ['12h', '24h', '7d']) {
      assert.ok(html.includes(`data-history-window="${windowKey}"`), `Finalizados deveria manter ${windowKey}`)
    }
    assert.equal(html.includes('data-history-window="30d"'), false)
    assert.equal(html.includes('data-history-window="all"'), false)
    assert.ok(html.includes('data-history-window="12h" aria-pressed="true"'))
    assert.equal(html.includes('data-toggle-empty-belt'), false)
  } finally {
    dom.dispose()
  }
})

test('Estágio 3: anel radial SVG atualiza in-place via patchTelemetryDom sem fechar o gráfico', async () => {
  const snapshot = stage3RingSnapshot()
  const dom = createDom(snapshot)
  try {
    await mountPanelFrameFresh('ring')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    assert.ok(html.includes('▸ Home (ociosa) · 9,7% · 96,5k / 1M · 2 rodadas'))
    assert.equal(html.includes('data-ctx-ring="bot-ring"'), false)
    clickDom(dom, { botHomeCollapseToggle: 'bot-ring' })
    html = dom.root.innerHTML
    assert.ok(html.includes('data-ctx-ring="bot-ring"'))
    assert.ok(html.includes('ctx-tone-green'))
    assert.ok(html.includes('stroke-dasharray="10.9 113.1"'))
    assert.ok(html.includes('>9,7%</span>'))
    assert.ok(html.includes('ctx 96,5k / 1M'))

    clickDom(dom, { botChartToggle: 'bot-ring' })
    html = dom.root.innerHTML
    assert.ok(html.includes('class="bot-chart-block"'))
    assert.ok(html.includes('data-bot-chart-toggle="bot-ring" aria-expanded="true"'))
    assert.ok(html.includes('bot-chart-telemetry'))
    assert.ok(html.includes('bots-legend bots-legend-inline'))
    assert.ok(html.includes('bot-chart-area'))
    const htmlWithOpenChart = html

    const ringsBefore = dom.root.querySelectorAll('[data-ctx-ring]') as unknown as ParsedRingNode[]
    const readoutsBefore = dom.root.querySelectorAll('[data-ctx-readout]') as unknown as ParsedRingNode[]
    assert.equal(ringsBefore.length, 1)
    assert.equal(readoutsBefore.length, 1)
    const ringBefore = ringsBefore[0]
    const readoutBefore = readoutsBefore[0]
    const progressBefore = ringBefore.querySelector('.bot-ctx-ring-progress')
    const valBefore = ringBefore.querySelector('.bot-ctx-ring-val')
    assert.ok(progressBefore && valBefore)
    assert.equal(progressBefore!.getAttribute('stroke-dasharray'), '10.9 113.1')
    assert.equal(ringBefore.getAttribute('data-ctx-tier'), 'green')
    assert.equal(ringBefore.getAttribute('data-ctx-has-data'), '1')
    assert.equal(ringBefore.classList.contains('ctx-tone-green'), true)
    assert.equal(valBefore!.textContent, '9,7%')
    assert.equal(readoutBefore.textContent, 'Home · ctx 96,5k / 1M')

    const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
    const nextBot = next.bots.find((bot) => bot.id === 'bot-ring')
    assert.ok(nextBot && nextBot.chatRounds)
    nextBot.chatRounds = rounds([96_500, 750_000], NOW - 30_000)
    dom.emitSnapshot(next)

    const ringsAfter = dom.root.querySelectorAll('[data-ctx-ring]') as unknown as ParsedRingNode[]
    const readoutsAfter = dom.root.querySelectorAll('[data-ctx-readout]') as unknown as ParsedRingNode[]
    assert.equal(ringsAfter.length, 1)
    assert.equal(readoutsAfter.length, 1)
    const ringAfter = ringsAfter[0]
    const readoutAfter = readoutsAfter[0]
    assert.equal(ringAfter, ringBefore, 'anel deveria ser atualizado in-place, sem recriar o nó')
    assert.equal(readoutAfter, readoutBefore, 'leitura lateral deveria ser atualizada in-place')
    const progressAfter = ringAfter.querySelector('.bot-ctx-ring-progress')
    const valAfter = ringAfter.querySelector('.bot-ctx-ring-val')
    assert.equal(progressAfter, progressBefore)
    assert.equal(valAfter, valBefore)
    assert.equal(ringAfter.getAttribute('data-ctx-tier'), 'orange')
    assert.equal(ringAfter.getAttribute('data-ctx-has-data'), '1')
    assert.equal(ringAfter.classList.contains('ctx-tone-orange'), true)
    assert.equal(ringAfter.classList.contains('ctx-tone-green'), false)
    assert.equal(progressAfter!.getAttribute('stroke-dasharray'), '84.8 113.1')
    assert.equal(progressAfter!.getAttribute('stroke-dasharray')!.includes('NaN'), false)
    assert.equal(valAfter!.textContent, '75%')
    assert.equal(readoutAfter.textContent, 'Home · ctx 750,0k / 1M')
    assert.ok((ringAfter.getAttribute('title') ?? '').includes('750,0k / 1M · 75%'))
    assert.ok((readoutAfter.getAttribute('title') ?? '').includes('750,0k / 1M · 75%'))

    assert.equal(dom.root.innerHTML, htmlWithOpenChart)
    assert.ok(dom.root.innerHTML.includes('data-bot-chart-toggle="bot-ring" aria-expanded="true"'))
    assert.ok(dom.root.innerHTML.includes('class="bot-chart-block"'))
    assert.ok(dom.root.innerHTML.includes('class="bot-chart-area"'))
  } finally {
    dom.dispose()
  }
})

test('Estágio 3: legenda fica dentro do dropdown Gráfico, ausente no cabeçalho e no card recolhido', async () => {
  const dom = createDom(stage3RingSnapshot())
  try {
    await mountPanelFrameFresh('legend')
    for (let turn = 0; turn < 10 && !dom.root.innerHTML.includes('cockpit'); turn += 1) {
      await new Promise((resolveTurn) => setTimeout(resolveTurn, 0))
    }
    let html = dom.root.innerHTML
    const headStart = html.indexOf('<div class="section-head bots-head pa-sec-head">')
    const gridStart = html.indexOf('data-dom-key="bots-grid"')
    assert.ok(headStart >= 0 && gridStart > headStart)
    const head = html.slice(headStart, gridStart)
    assert.equal(head.includes('bots-legend'), false)
    assert.equal(head.includes('+Δ novo'), false)
    assert.equal(head.includes('cache miss'), false)

    const cardBefore = sliceCard(html, 'bot-ring')
    assert.ok(cardBefore.includes('▸ Home (ociosa) · 9,7% · 96,5k / 1M · 2 rodadas'))
    assert.equal(cardBefore.includes('bots-legend'), false)
    assert.equal(cardBefore.includes('bot-chart-telemetry'), false)
    assert.equal(cardBefore.includes('+Δ novo'), false)
    assert.equal(cardBefore.includes('cache-hit-pill'), false)
    assert.equal(cardBefore.includes('bot-tokens'), false)
    assert.equal(cardBefore.includes('bot-chart-area'), false)

    clickDom(dom, { botHomeCollapseToggle: 'bot-ring' })
    clickDom(dom, { botChartToggle: 'bot-ring' })
    html = dom.root.innerHTML
    const cardAfter = sliceCard(html, 'bot-ring')
    assert.ok(cardAfter.includes('class="bot-chart-block"'))
    assert.ok(cardAfter.includes('bot-chart-telemetry'))
    assert.ok(cardAfter.includes('bots-legend bots-legend-inline'))
    assert.ok(cardAfter.includes('>base<'))
    assert.ok(cardAfter.includes('+Δ novo'))
    assert.ok(cardAfter.includes('cache miss'))
    assert.ok(cardAfter.includes('cache hit'))
    assert.ok(cardAfter.includes('↑ ') && cardAfter.includes('↻ ') && cardAfter.includes('↓ '))
    const blockStart = cardAfter.indexOf('class="bot-chart-block')
    const blockEnd = cardAfter.indexOf('class="bot-chart-foot', blockStart)
    const panel = cardAfter.slice(blockStart, blockEnd)
    assert.ok(panel.includes('bot-chart-telemetry'))
    assert.ok(panel.includes('cache-hit-pill'))
    assert.ok(panel.includes('bots-legend bots-legend-inline'))
    assert.ok(panel.includes('>base<') && panel.includes('+Δ novo') && panel.includes('cache miss'))
    assert.ok(panel.indexOf('bot-chart-telemetry') < panel.indexOf('bots-legend-inline'))
    assert.ok(panel.indexOf('bots-legend-inline') < panel.indexOf('bot-chart-area'))

    const headAfter = html.slice(
      html.indexOf('<div class="section-head bots-head pa-sec-head">'),
      html.indexOf('data-dom-key="bots-grid"')
    )
    assert.equal(headAfter.includes('bots-legend'), false)
    assert.equal(headAfter.includes('+Δ novo'), false)
  } finally {
    dom.dispose()
  }
})
