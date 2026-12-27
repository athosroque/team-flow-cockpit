import { assert, test } from 'orca/testing'
import { readPanelCss } from './panel-css-helper'
import { activityOpenTargetButtonHtml } from './panel/board-views'
import { botWorkerDescriptionTitle } from './panel/bot-card'
import { panelState } from './panel/state'
import { patchTelemetryDom } from './panel/telemetry-dom'
import type { ItemInsights, TaskFlowItem, WorkerExecution } from './types'
import { NOW, MockElement, makeBot, makeItem, worker, makeInsights201, prepareTest, findItem, clickDrawer, keyDrawer, ganttRowMarkup } from './panel-frame-exec-graph-dom-test-helpers'
import type { Harness } from './panel-frame-exec-graph-dom-test-helpers'

function inspectorBlockHtml(html: string, nodeId: string): string {
  const marker = `data-exec-inspector-node="${nodeId}"`
  const start = html.indexOf(marker)
  assert.ok(start >= 0, `inspetor ausente para ${nodeId}`)
  const blockStart = html.lastIndexOf('<div class="exec-inspector', start)
  const endMarker = html.indexOf('data-dom-key="drawer-insights"', start)
  return html.slice(blockStart >= 0 ? blockStart : 0, endMarker > start ? endMarker : undefined)
}

function makeWave410Fixture(): { item: TaskFlowItem; insights: ItemInsights } {
  const NOW = Date.now()
  const wave1 = worker('ctx_wave1', 1, 'Item 410 Onda 1A: leitor lazy RPC rounds:details', {
    startedAtMs: NOW - 300_000,
    completedAtMs: NOW - 180_000,
    durationMs: 120_000,
    status: 'succeeded',
    peakContextTokens: 110_000,
    contextLimit: 1_000_000,
    contextAlert: false
  })
  const wave2 = worker('ctx_wave2', 2, 'Frente B: remover Detalhes e Chat de handoff', {
    startedAtMs: NOW - 170_000,
    completedAtMs: undefined,
    durationMs: undefined,
    status: 'working',
    inProgress: true,
    peakContextTokens: 620_000,
    contextLimit: 1_000_000,
    contextAlert: true
  })
  const fillers = [3, 4, 5, 6].map((n) =>
    worker(`ctx_wave${n}`, n, `Onda ${n - 1}: etapa intermediaria`, {
      startedAtMs: NOW - (170 - (n - 2) * 10) * 1000 + 10_000,
      completedAtMs: NOW - (170 - (n - 2) * 10) * 1000 + 20_000,
      durationMs: 10_000,
      status: 'succeeded',
      peakContextTokens: 50_000,
      contextLimit: 1_000_000,
      contextAlert: false
    })
  )
  const wave7 = worker('ctx_wave7', 7, 'Micro-fix: isSnapshotPayload aceitar S5', {
    startedAtMs: NOW - 60_000,
    completedAtMs: NOW - 50_000,
    durationMs: 10_000,
    status: 'succeeded',
    peakContextTokens: 60_000,
    contextLimit: 1_000_000,
    contextAlert: false
  })
  const allWorkers = [wave1, wave2, ...fillers, wave7]
  const item = makeItem(410, 'Item com tooltip multi-ondas', {
    status: 'in-progress',
    linkedDispatches: ['ctx_wave1', 'ctx_wave2', ...fillers.map((entry) => entry.dispatchId), 'ctx_wave7'],
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 360_000,
      dispatches: {
        ctx_wave1: {
          dispatchedAtMs: NOW - 300_000,
          completedAtMs: NOW - 180_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          tokens: { input: 1_000, output: 500, cacheRead: 99_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 200_000, input: 1_000, cacheRead: 99_000, cacheWrite: 0, context: 110_000, output: 500 }
            ],
            total: 160,
            medianContext: 90_000,
            peakContext: 110_000,
            peakRound: 160,
            lastContext: 110_000
          },
          modelContextLimit: 1_000_000
        },
        ctx_wave2: {
          dispatchedAtMs: NOW - 170_000,
          timingStatus: 'running',
          workerState: 'working',
          tokens: { input: 3_000, output: 500, cacheRead: 97_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 100_000, input: 1_500, cacheRead: 48_500, cacheWrite: 0, context: 600_000, output: 250 },
              { atMs: NOW - 50_000, input: 1_500, cacheRead: 48_500, cacheWrite: 0, context: 620_000, output: 250 }
            ],
            total: 3,
            medianContext: 600_000,
            peakContext: 620_000,
            peakRound: 2,
            lastContext: 620_000
          },
          modelContextLimit: 1_000_000
        },
        ctx_wave7: {
          dispatchedAtMs: NOW - 60_000,
          completedAtMs: NOW - 50_000,
          timingStatus: 'completed',
          workerState: 'succeeded',
          tokens: { input: 500, output: 100, cacheRead: 49_500, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 55_000, input: 500, cacheRead: 49_500, cacheWrite: 0, context: 60_000, output: 100 }
            ],
            total: 21,
            medianContext: 50_000,
            peakContext: 60_000,
            peakRound: 21,
            lastContext: 60_000
          },
          modelContextLimit: 1_000_000
        }
      }
    }
  })
  const insights: ItemInsights = {
    itemNumber: 410,
    found: true,
    generatedAtMs: NOW,
    workers: { total: allWorkers.length, highContextCount: 1, items: allWorkers },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  return { item, insights }
}

function makeFallback411Fixture(): { item: TaskFlowItem; insights: ItemInsights } {
  const single = worker('ctx_fallback', 1, '', {
    startedAtMs: NOW - 120_000,
    completedAtMs: NOW - 60_000,
    durationMs: 60_000,
    status: 'succeeded',
    peakContextTokens: 0
  })
  const item = makeItem(411, 'Item com worker sem título real', {
    status: 'done',
    linkedDispatches: ['ctx_fallback']
  })
  const insights: ItemInsights = {
    itemNumber: 411,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 1, highContextCount: 0, items: [single] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  return { item, insights }
}

async function openWave410(harness: Harness, language: 'pt-BR' | 'en' = 'pt-BR'): Promise<{ item: TaskFlowItem; insights: ItemInsights }> {
  const fixture = makeWave410Fixture()
  await harness.updateSnapshot({
    language,
    items: [...harness.currentSnapshot().items.filter((entry) => entry.number !== 410), fixture.item]
  })
  harness.responders.set(410, () => fixture.insights)
  harness.openItem(findItem(harness, 410))
  await harness.flush()
  return fixture
}

test('Drawer Opção 3 edge 2: pausa longa de 4h43m isola a fase anterior e mantém paralelas 1A ∥ 1B legíveis na janela principal', async () => {
  const harness = await prepareTest()
  await harness.updateSnapshot({ language: 'pt-BR' })
  const day = Date.UTC(2026, 11, 26, 0, 0, 0)
  const brt = (hour: number, minute: number): number => day + (hour + 3) * 3_600_000 + minute * 60_000
  const disc = worker('ctx_disc', 1, 'Descoberta', {
    startedAtMs: brt(8, 27),
    completedAtMs: brt(8, 31),
    durationMs: 4 * 60_000,
    status: 'succeeded'
  })
  const implA = worker('ctx_1a', 2, 'Onda 1A', {
    startedAtMs: brt(13, 14),
    completedAtMs: brt(13, 17),
    durationMs: 3 * 60_000,
    status: 'succeeded',
    peakContextTokens: 110_000,
    contextLimit: 1_000_000,
    contextAlert: false
  })
  const implB = worker('ctx_1b', 3, 'Onda 1B', {
    startedAtMs: brt(13, 14),
    completedAtMs: brt(13, 30),
    durationMs: 16 * 60_000,
    status: 'succeeded',
    peakContextTokens: 620_000,
    contextLimit: 1_000_000,
    contextAlert: true
  })
  const item = makeItem(304, 'Item com pausa longa e workers paralelos', {
    status: 'done',
    linkedDispatches: ['ctx_disc', 'ctx_1a', 'ctx_1b'],
    usage: {
      timeStatus: 'closed',
      createdAtMs: brt(8, 20),
      closedAtMs: brt(14, 0)
    }
  })
  const insights: ItemInsights = {
    itemNumber: 304,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 3, highContextCount: 1, items: [disc, implA, implB] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({
    items: [...snapshot.items.filter((entry) => entry.number !== 304), item]
  })
  harness.responders.set(304, () => insights)
  harness.openItem(findItem(harness, 304))
  await harness.flush()
  const html = harness.drawer.innerHTML

  assert.ok(html.includes('data-exec-gantt="1"'))
  assert.ok(html.includes('data-exec-gantt-pause="1"'))
  assert.ok(html.includes('data-exec-gantt-rows="2"'))
  assert.ok(html.includes('data-exec-graph-phase="previous"'))
  assert.ok(html.includes('data-exec-graph-node="worker:ctx_disc"'))
  assert.ok(html.includes('⏸ Pausa de 4h43m'))
  assert.ok(html.includes('13:14'))
  assert.ok(html.includes('13:30'))
  assert.ok(html.includes('>BRT<'))

  const barMetrics = (nodeId: string) => {
    const start = html.indexOf(`data-exec-gantt-row="${nodeId}"`)
    assert.ok(start >= 0, `linha Gantt ausente: ${nodeId}`)
    const match = /style="left:([\d.]+)%;width:([\d.]+)%"/.exec(html.slice(start, start + 1600))
    assert.ok(match, `barra sem left/width: ${nodeId}`)
    return { left: Number(match[1]), width: Number(match[2]) }
  }
  const barA = barMetrics('worker:ctx_1a')
  const barB = barMetrics('worker:ctx_1b')
  assert.equal(barA.left, barB.left, 'workers paralelos compartilham o início na trilha')
  assert.ok(barA.width >= 6, `barra 1A presente na janela até o fechamento: ${barA.width}%`)
  assert.ok(barB.width > barA.width, '1B mais longa que 1A')
  assert.ok(barB.left + barB.width < 100, 'janela se estende até o fechamento real (closedAtMs)')

  clickDrawer(harness, { execGraphNode: 'worker:ctx_disc' })
  const afterClick = harness.drawer.innerHTML
  assert.ok(afterClick.includes('data-exec-inspector-node="worker:ctx_disc"'))
  assert.ok(afterClick.includes('data-exec-graph-selected="worker:ctx_disc"'))
  harness.closeDrawer()
})

test('Drawer Opção 3 edge 3: cadeia e Gantt selecionam nó, S5 hidrata avatares, ao vivo some em nó concluído e RN dispara rounds:details', async () => {
  const harness = await prepareTest()
  const snapshot = harness.currentSnapshot()
  const item201 = snapshot.items.find((entry) => entry.number === 201)!
  const liveItem: TaskFlowItem = {
    ...item201,
    usage: { ...item201.usage, tokensPartial: undefined }
  }
  await harness.updateSnapshot({
    language: 'pt-BR',
    items: snapshot.items.map((entry) => (entry.number === 201 ? liveItem : entry))
  })
  panelState.botAssets = {
    assetsVersion: 's5-edge3',
    payload: {
      assetsVersion: 's5-edge3',
      bots: {
        'bot-exec': { avatar: 'data:image/png;base64,S5EXEC' }
      }
    }
  }
  harness.responders.set(201, () => makeInsights201())
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  let html = harness.drawer.innerHTML

  assert.ok(html.includes('data-exec-graph-chain="1"'))
  assert.ok(html.includes('data-exec-gantt="1"'))
  assert.ok(html.includes('data-exec-graph-chain-chip="1"'))
  assert.ok(html.includes('data-exec-gantt-row="worker:ctx_w1"'))
  assert.ok(html.includes('data-exec-graph-node="root"'))
  assert.ok(html.includes('data-exec-graph-node="handoff:h1"'))
  assert.equal(html.includes('H · Handoff'), false)
  assert.ok(html.includes('src="data:image/png;base64,S5EXEC"'), 'avatar S5 no chip da cadeia macro')

  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  assert.equal(html.includes('exec-inspector-telemetry is-live'), false)
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w3' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w3"'))
  assert.ok(html.includes('exec-inspector-telemetry is-live'))
  assert.ok(html.includes('>ao vivo<'))

  clickDrawer(harness, { execGraphNode: 'handoff:h1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="handoff:h1"'))
  assert.ok(html.includes('data-exec-graph-selected="handoff:h1"'))
  assert.equal(html.includes('exec-inspector-telemetry is-live'), false)
  assert.equal(html.includes('data-telemetry-state="live"'), false)

  clickDrawer(harness, { execGraphNode: 'worker:ctx_w1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w1"'))
  assert.equal(html.includes('exec-inspector-telemetry is-live'), false)
  assert.equal(html.includes('data-telemetry-state="live"'), false)

  const requestsBefore = harness.requests.length
  clickDrawer(harness, {
    roundDetailTrigger: '1',
    roundProvider: 'opencode',
    roundSessionId: '',
    roundIndex: '0',
    roundScopeKey: 'rounds:worker'
  })
  await harness.flush()
  const roundsRequest = harness.requests
    .slice(requestsBefore)
    .find((entry) => entry.name === 'rounds:details')
  assert.ok(roundsRequest, 'clique na barra RN do inspetor deve disparar rounds:details')

  const enterPrevented = keyDrawer(harness, 'Enter', { execGraphNode: 'worker:ctx_w2' })
  assert.equal(enterPrevented, true)
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w2"'))
  const spacePrevented = keyDrawer(harness, ' ', { execGraphNode: 'root' })
  assert.equal(spacePrevented, true)
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="root"'))
  assert.ok(html.includes('data-exec-node-id="root"'))
  harness.closeDrawer()
})

test('Item 180: cliques de Worker no drawer/grafo/lista carregam data-agent-session-id do worktree', async () => {
  const harness = await prepareTest()
  const agentSessionId = '33333333-3333-4333-8333-333333333333'
  const activeWorker: WorkerExecution = {
    dispatchId: 'ctx_w3',
    taskId: 'task-ctx-w3',
    parentBotId: 'bot-owner',
    parentBotName: 'Owner-Bot',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go — deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'item180-worker-focus',
    workspaceId: 'ws-180',
    worktreeBranch: 'feat/worker',
    worktreeIdentityKey: 'wt2:local:abc',
    agentSessionId,
    state: 'working',
    kind: 'worker',
    startedAtMs: NOW - 45_000
  }
  const bots = harness
    .currentSnapshot()
    .bots.map((bot) =>
      bot.id === 'bot-owner' ? { ...bot, activeWorkers: [activeWorker] } : bot
    )
  await harness.updateSnapshot({ bots })
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w3' })

  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-open-workspace="ws-180"'))
  assert.ok(html.includes(`data-agent-session-id="${agentSessionId}"`))
  assert.ok(
    (html.match(new RegExp(`data-agent-session-id="${agentSessionId}"`, 'g')) ?? []).length >= 2,
    'grafo/inspetor/topo devem carregar o agentSessionId'
  )

  clickDrawer(harness, { execView: 'list' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  assert.ok(html.includes(`data-agent-session-id="${agentSessionId}"`))
  assert.ok(html.includes('data-open-workspace="ws-180"'))

  const activityButton = activityOpenTargetButtonHtml({
    kind: 'workspace',
    workspaceId: 'ws-180',
    identityKey: 'wt2:local:abc',
    branch: 'feat/worker',
    hostId: 'local',
    agentSessionId,
    label: 'Worker #1'
  })
  assert.ok(activityButton.includes(`data-agent-session-id="${agentSessionId}"`))
  assert.ok(activityButton.includes('data-open-workspace="ws-180"'))
})

test('Item 181/188 Gantt: Inspetor sob demanda unifica janela BRT, duração, rodadas, tokens, cache e pico sem card redundante', async () => {
  const harness = await prepareTest()
  await openWave410(harness)
  let html = harness.drawer.innerHTML

  assert.ok(html.includes('data-exec-gantt="1"'))
  assert.equal(html.includes('exec-gantt-tooltip'), false)
  assert.equal(html.includes('data-exec-gantt-tooltip'), false)
  assert.equal(html.includes('data-exec-gantt-tooltip-template'), false)
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  assert.ok(html.includes('Clique em um bot ou barra para abrir o Inspetor'))
  assert.ok(html.includes('<span class="exec-graph-gantt-label">W1 · Onda 1A</span>'))
  assert.ok(html.includes('<span class="exec-graph-gantt-label">W2 · Frente B</span>'))
  assert.ok(html.includes('<span class="exec-graph-gantt-label">W7 · Micro-fix</span>'))

  const wave1Row = ganttRowMarkup(html, 'worker:ctx_wave1')
  assert.ok(wave1Row.includes('<span class="exec-graph-gantt-bar-text">ctx 11%</span>'), wave1Row)
  assert.equal(wave1Row.includes('ctx ctx'), false)
  const wave7Row = ganttRowMarkup(html, 'worker:ctx_wave7')
  assert.ok(wave7Row.includes('data-exec-gantt-bar="1"'))
  assert.equal(wave7Row.includes('exec-graph-gantt-bar-text'), false)
  assert.equal(html.includes('4..'), false)

  clickDrawer(harness, { execGanttRow: 'worker:ctx_wave1' })
  html = harness.drawer.innerHTML
  const wave1Inspector = inspectorBlockHtml(html, 'worker:ctx_wave1')
  assert.ok(wave1Inspector.includes('data-exec-inspector="1"'))
  assert.ok(wave1Inspector.includes('W1 · Worker #1'))
  assert.ok(wave1Inspector.includes('Item 410 Onda 1A: leitor lazy RPC rounds:details'))
  assert.ok(wave1Inspector.includes('Concluído'))
  assert.equal((wave1Inspector.match(/Concluído/g) ?? []).length >= 1, true)
  assert.ok(wave1Inspector.includes('BRT'))
  assert.ok(wave1Inspector.includes('2m0s'))
  assert.ok(wave1Inspector.includes('160 rodadas'))
  assert.ok(wave1Inspector.includes('↑ 1,0k'))
  assert.ok(wave1Inspector.includes('↻ 99,0k'))
  assert.ok(wave1Inspector.includes('cache hit 99%'))
  assert.ok(wave1Inspector.includes('110,0k'))
  assert.ok(wave1Inspector.includes('11%'))
  assert.ok(wave1Inspector.includes('exec-rounds'))
  assert.ok(html.includes('data-exec-inspector-hint="1" data-inspector-open="true"'))

  clickDrawer(harness, { execGanttRow: 'worker:ctx_wave2' })
  html = harness.drawer.innerHTML
  const wave2Inspector = inspectorBlockHtml(html, 'worker:ctx_wave2')
  assert.ok(wave2Inspector.includes('W2 · Worker #2'))
  assert.ok(wave2Inspector.includes('Frente B: remover Detalhes e Chat de handoff'))
  assert.ok(wave2Inspector.includes('● Executando'))
  assert.ok(wave2Inspector.includes('→ em andamento'))
  assert.ok(wave2Inspector.includes('3 rodadas'))
  assert.ok(wave2Inspector.includes('↑ 3,0k'))
  assert.ok(wave2Inspector.includes('↻ 97,0k'))
  assert.ok(wave2Inspector.includes('620,0k'))
  assert.ok(wave2Inspector.includes('62%'))
  assert.ok(wave2Inspector.includes('cache hit 97%'))
  assert.ok(wave2Inspector.includes('ctx-tone-amber'))
  assert.ok(wave2Inspector.includes('alerta'))
  assert.ok(wave2Inspector.includes('data-close-exec-inspector="1"'))
  assert.ok(wave2Inspector.includes('× Fechar'))

  const css = readPanelCss()
  assert.equal(css.includes('.exec-gantt-tooltip'), false, 'CSS obsoleto .exec-gantt-tooltip deve ser removido')
  assert.match(css, /\.exec-graph-gantt-row:hover\s*\{[^}]*background:/s)
  assert.match(css, /\.exec-graph-inspector-hint\s*\{[^}]*color:\s*var\(--tf-muted\)/s)
  assert.match(css, /\.exec-inspector-close\s*\{[^}]*border:\s*1px solid var\(--tf-border\)/s)
  assert.match(css, /\.exec-inspector\.is-handoff,\s*\.exec-inspector\.is-validator\s*\{[^}]*var\(--tf-bot-handoff\)/s)
  harness.closeDrawer()
})

test('Item 181/183/188 Gantt: abre fechado; hover/foco não abrem nem trocam; clique alterna e × Fechar recolhe', async () => {
  const harness = await prepareTest()
  await openWave410(harness)
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.equal(panelState.execGraphSelectedNodeId, null)

  harness.drawer.dispatch('mouseenter', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_wave2' } })
  })
  harness.drawer.dispatch('mouseover', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_wave2' } })
  })
  harness.drawer.dispatch('focus', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_wave7' } })
  })
  html = harness.drawer.innerHTML
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.equal(panelState.execGraphSelectedNodeId, null)

  clickDrawer(harness, { execGanttRow: 'worker:ctx_wave2' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_wave2"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_wave2"'))

  harness.drawer.dispatch('mouseenter', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_wave1' } })
  })
  harness.drawer.dispatch('mouseover', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_wave1' } })
  })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_wave2"'), 'hover não pode trocar o Inspetor')
  assert.equal(panelState.execGraphSelectedNodeId, 'worker:ctx_wave2')

  const enterPrevented = keyDrawer(harness, 'Enter', { execGanttRow: 'worker:ctx_wave7' })
  assert.equal(enterPrevented, true)
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_wave7"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_wave7"'))

  clickDrawer(harness, { execGanttRow: 'worker:ctx_wave7' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.ok(html.includes('Clique em um bot ou barra para abrir o Inspetor'))
  assert.equal(panelState.execGraphSelectedNodeId, null)

  clickDrawer(harness, { execGanttRow: 'worker:ctx_wave1' })
  assert.ok(harness.drawer.innerHTML.includes('data-exec-inspector-node="worker:ctx_wave1"'))
  clickDrawer(harness, { closeExecInspector: '1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.ok(html.includes('data-exec-inspector-hint="1"'))

  harness.drawer.dispatch('mouseenter', {
    target: new MockElement({ dataset: { execGanttRow: 'worker:ctx_wave1' } })
  })
  patchTelemetryDom(harness.currentSnapshot())
  html = harness.drawer.innerHTML
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'handler inline proibido por CSP')
  harness.closeDrawer()
})

test('Item 181 Gantt: nenhum title nativo em linhas, barras ou container e fallback W1 · Worker #1', async () => {
  const harness = await prepareTest()
  await openWave410(harness)
  const html = harness.drawer.innerHTML
  assert.equal(/<div[^>]*data-exec-gantt-row="[^"]*"[^>]*\stitle=/.test(html), false)
  assert.equal(/<span[^>]*data-exec-gantt-bar="1"[^>]*\stitle=/.test(html), false)
  assert.equal(/<div[^>]*data-exec-gantt="1"[^>]*\stitle=/.test(html), false)
  assert.ok(html.includes('aria-label='))
  harness.closeDrawer()

  const fallback = makeFallback411Fixture()
  await harness.updateSnapshot({
    language: 'pt-BR',
    items: [...harness.currentSnapshot().items.filter((entry) => entry.number !== 411), fallback.item]
  })
  harness.responders.set(411, () => fallback.insights)
  harness.openItem(findItem(harness, 411))
  await harness.flush()
  const fallbackHtml = harness.drawer.innerHTML
  assert.ok(fallbackHtml.includes('<span class="exec-graph-gantt-label">W1 · Worker #1</span>'))
  assert.equal(fallbackHtml.includes('exec-gantt-tooltip'), false)
  clickDrawer(harness, { execGanttRow: 'worker:ctx_fallback' })
  const fallbackOpen = harness.drawer.innerHTML
  assert.ok(fallbackOpen.includes('data-exec-inspector-node="worker:ctx_fallback"'))
  assert.ok(fallbackOpen.includes('Worker #1'))
  harness.closeDrawer()
})

test('Item 181 painel: dois workers na mesma worktree exibem títulos reais e worker novo sem falso Sem saída há 22m', async () => {
  const harness = await prepareTest()
  const snapshot = harness.currentSnapshot()
  const owner = snapshot.bots.find((bot) => bot.id === 'bot-owner') ?? makeBot('bot-owner', 'Owner-Bot', 'owner', 'assets/bot-mascots/A1.svg')
  const shared = {
    taskId: 'task-181',
    parentBotId: 'bot-owner',
    parentBotName: 'Owner-Bot',
    agent: 'opencode' as const,
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local' as const,
    workspaceId: 'ws-181',
    workspaceLabel: 'item180-worker-focus',
    worktreeBranch: 'feat/worker-focus',
    state: 'working' as const,
    kind: 'worker' as const,
    title: 'worker-focus',
    fullTitle: 'worker-focus',
    itemNumber: 180
  }
  const now = Date.now()
  const workerA: WorkerExecution = {
    ...shared,
    dispatchId: 'ctx_181_a',
    startedAtMs: now - 120_000,
    lastOutputAtMs: now - 5_000,
    usage: { taskTitle: 'Item 180 Frente A: dados e isolamento' }
  }
  const workerB: WorkerExecution = {
    ...shared,
    dispatchId: 'ctx_181_b',
    startedAtMs: now - 60_000,
    stateStartedAtMs: now - 60_000,
    lastOutputAtMs: now - 22 * 60_000,
    structuredHostOwned: false,
    usage: { taskTitle: 'Item 180 Frente B: tooltip e gantt' }
  }
  await harness.updateSnapshot({
    bots: snapshot.bots.map((bot) =>
      bot.id === 'bot-owner'
        ? { ...owner, liveState: 'working', activeWorkers: [workerA, workerB] }
        : bot
    )
  })
  const html = harness.root.innerHTML
  const threadTitles = [...html.matchAll(/class="thread-title-text">([^<]*)</g)].map((match) => match[1])
  assert.ok(threadTitles.includes('Frente A: dados e isolamento'))
  assert.ok(threadTitles.includes('Frente B: tooltip e gantt'))
  assert.equal(threadTitles.includes('worker-focus'), false)
  const summary = {
    id: 'ctx_181_b',
    dispatchId: 'ctx_181_b',
    workspaceId: 'ws-181',
    description: 'worker-focus',
    contextPct: null,
    elapsedLabel: '',
    statusLabel: '',
    linkedToDisplayedChat: false
  }
  assert.equal(botWorkerDescriptionTitle(workerA, summary), 'Frente A: dados e isolamento')
  assert.equal(botWorkerDescriptionTitle(workerB, summary), 'Frente B: tooltip e gantt')
  assert.equal(html.includes(`data-stale-at="${now - 22 * 60_000}"`), false)
  assert.ok(html.includes(`data-stale-at="${now - 60_000}"`))
  assert.ok(
    html.includes(`class="thread-stale" data-stale-at="${now - 60_000}" data-stale-ms="180000" hidden`),
    html.slice(html.indexOf('thread-stale') - 120, html.indexOf('thread-stale') + 300)
  )
})

test('Item 181/188 Gantt EN: Inspetor sob demanda traduz contexto pico, em andamento, rodadas, cache hit e fechar', async () => {
  const harness = await prepareTest()
  await openWave410(harness, 'en')
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  assert.ok(html.includes('Click a bot or bar to open the Inspector'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  clickDrawer(harness, { execGanttRow: 'worker:ctx_wave2' })
  html = harness.drawer.innerHTML
  const inspector = inspectorBlockHtml(html, 'worker:ctx_wave2')
  assert.ok(inspector.includes('Peak context:') || inspector.includes('peak'))
  assert.ok(inspector.includes('cache hit 97%'))
  assert.ok(inspector.includes('→ running'))
  assert.ok(inspector.includes('3 rounds'))
  assert.ok(inspector.includes('● Working'))
  assert.ok(inspector.includes('× Close'))
  assert.equal(inspector.includes('Contexto pico'), false)
  assert.equal(inspector.includes('→ agora'), false)
  assert.equal(inspector.includes('rodadas'), false)
  assert.equal(inspector.includes('× Fechar'), false)
  harness.closeDrawer()
})
