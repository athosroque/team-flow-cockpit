import { assert, test } from 'orca/testing'
import { readPanelCss } from './panel-css-helper'
import { resolveExecutionNodeIdForReader } from './panel/execution-graph'
import type { ExecutionGraph } from './data/execution-graph'
import type { BotNode, ItemInsights, TaskFlowItem, WorkerExecution } from './types'
import { NOW, makeBot, makeItem, LONG_TITLE, worker, makeInsights201, prepareTest, findItem, clickDrawer, keyDrawer } from './panel-frame-exec-graph-dom-test-helpers'

function validationGraphFixture(): {
  bots: BotNode[]
  item: TaskFlowItem
  insights: ItemInsights
} {
  const teamLead = makeBot('bot-team', 'Team lead', 'team-lead', 'assets/bot-mascots/A1.svg')
  const orcaDev = makeBot('bot-dev', 'Orca-Dev', 'orca-dev', 'data:image/png;base64,AAAA')
  const validator = makeBot(
    'bot-val',
    'Validador-Entregas',
    'validador-entregas',
    'assets/bot-mascots/B1.svg'
  )
  const w1 = worker('ctx_v1', 1, 'Preparar entrega', {
    stageLabel: 'R1 · Execução',
    startedAtMs: NOW - 900_000,
    completedAtMs: NOW - 800_000,
    durationMs: 100_000
  })
  const w2 = worker('ctx_v2', 2, 'Corrigir retrabalho', {
    stageLabel: 'R2 · Retrabalho',
    startedAtMs: NOW - 600_000,
    completedAtMs: NOW - 500_000,
    durationMs: 100_000
  })
  const insights: ItemInsights = {
    itemNumber: 301,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 2, highContextCount: 0, items: [w1, w2] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  const item = makeItem(301, 'Item com validação real R1 e R2', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    linkedDispatches: ['ctx_v1', 'ctx_v2'],
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 1_000_000,
      closedAtMs: NOW - 400_000,
      delegatedSessions: [
        {
          sessionId: 'sess-dev',
          messageId: 'msg-dev',
          chatId: 'sess-dev',
          depth: 1,
          createdAtMs: NOW - 950_000,
          targetBotId: 'bot-dev',
          targetBotName: 'Orca-Dev',
          model: 'deepseek-v4.1-flash',
          modelContextLimit: 1_000_000,
          workerDispatchIds: ['ctx_v1', 'ctx_v2'],
          tokens: { input: 40_000, output: 3_000, cacheRead: 160_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 940_000, input: 10_000, cacheRead: 40_000, cacheWrite: 0, context: 200_000, output: 700 },
              { atMs: NOW - 930_000, input: 10_000, cacheRead: 60_000, cacheWrite: 0, context: 420_000, output: 800 }
            ],
            total: 4,
            medianContext: 300_000,
            peakContext: 420_000,
            peakRound: 4,
            lastContext: 420_000
          }
        },
        {
          sessionId: 'sess-val-r1',
          messageId: 'msg-val-r1',
          chatId: 'sess-val-r1',
          depth: 2,
          createdAtMs: NOW - 780_000,
          targetBotId: 'bot-val',
          targetBotName: 'Validador-Entregas',
          model: 'deepseek-v4.1-flash',
          modelContextLimit: 1_000_000,
          workerDispatchIds: ['ctx_v1'],
          tokens: { input: 8_000, output: 1_000, cacheRead: 30_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 775_000, input: 8_000, cacheRead: 30_000, cacheWrite: 0, context: 120_000, output: 1_000 }
            ],
            total: 2,
            medianContext: 100_000,
            peakContext: 120_000,
            peakRound: 2,
            lastContext: 120_000
          }
        },
        {
          sessionId: 'sess-val-r2',
          messageId: 'msg-val-r2',
          chatId: 'sess-val-r2',
          depth: 2,
          createdAtMs: NOW - 480_000,
          targetBotId: 'bot-val',
          targetBotName: 'Validador-Entregas',
          workerDispatchIds: ['ctx_v2']
        }
      ]
    }
  })
  return {
    bots: [teamLead, orcaDev, validator],
    item,
    insights
  }
}

test('Drawer Grafo DAG: Inspetor começa fechado com dica; clique e teclado em nós atualizam inspetor e estado selecionado', async () => {
  const harness = await prepareTest()
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph="1"'))
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal((html.match(/data-exec-graph-node="/g) ?? []).length, 5)
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  assert.ok(html.includes('Clique em um bot ou barra para abrir o Inspetor'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.equal(html.includes('exec-gantt-tooltip'), false)
  assert.equal(html.includes('data-exec-gantt-tooltip'), false)
  assert.ok(!/NaN|Infinity/.test(html))

  clickDrawer(harness, { execGraphNode: 'worker:ctx_w1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w1"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))
  assert.ok(html.includes('class="pill exec-state st-done"'))
  assert.ok(html.includes('Inspetor'))
  assert.ok(html.includes('Preparar base do grafo'))
  assert.ok(html.includes('exec-rounds'))
  assert.ok(html.includes('cache hit'))
  assert.ok(html.includes('data-toggle-worker-report="ctx_w1"'))
  assert.equal(html.includes('data-exec-inspector-hint" data-inspector-open="true"'), false)
  assert.ok(html.includes('data-exec-inspector-hint="1" data-inspector-open="true"'))

  clickDrawer(harness, { execGraphNode: 'worker:ctx_w3' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w3"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w3"'))
  assert.ok(html.includes('class="pill exec-state st-work"'))
  assert.ok(html.includes('● Executando'))
  assert.ok(html.includes('mediana'))
  assert.ok(html.includes('pico'))
  assert.ok(html.includes('data-toggle-worker-report="ctx_w3"'))
  assert.ok(html.includes(LONG_TITLE))

  const requestsBefore = harness.requests.length
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w1"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))
  assert.ok(html.includes('class="pill exec-state st-done"'))
  assert.ok(html.includes('Preparar base do grafo'))
  assert.ok(html.includes('data-exec-graph-node="worker:ctx_w1"'))
  assert.ok(html.includes('data-selected="true"'))
  assert.equal(harness.requests.length, requestsBefore, 'clique em nó não dispara navegação/RPC')

  const enterPrevented = keyDrawer(harness, 'Enter', { execGraphNode: 'handoff:h1' })
  assert.equal(enterPrevented, true)
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="handoff:h1"'))
  assert.ok(html.includes('data-exec-inspector-node="handoff:h1"'))
  assert.ok(html.includes('class="pill exec-state st-rev"'))
  assert.ok(html.includes('Handoff → Exec-Bot') === false)
  assert.ok(html.includes('Exec-Bot'))
  assert.ok(html.includes('Coordenador'))
  assert.ok(html.includes('data-open-bot="bot-exec"'))
  assert.ok(html.includes('data-chat-id="chat-handoff-201"'))
  assert.ok(html.includes('Abrir chat ↗'))

  const spacePrevented = keyDrawer(harness, ' ', { execGraphNode: 'root' })
  assert.equal(spacePrevented, true)
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="root"'))
  assert.ok(html.includes('data-exec-inspector-node="root"'))
  assert.ok(html.includes('class="pill exec-state st-work"'))
  assert.ok(html.includes('Bot principal · Owner-Bot'))
  assert.ok(html.includes('data-open-bot="bot-owner"'))
  assert.ok(html.includes('data-chat-id="chat-root-201"'))
  assert.ok(html.includes('data-dom-key="principal:201"'))

  // Clicar no nó já selecionado recolhe o Inspetor e volta a dica de abrir
  clickDrawer(harness, { execGraphNode: 'root' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.ok(html.includes('Clique em um bot ou barra para abrir o Inspetor'))

  harness.closeDrawer()
})

test('Drawer Grafo DAG: toggle Grafo | Lista alterna visões e preserva modo e nó selecionado após refresh in-place', async () => {
  const harness = await prepareTest()
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="graph"'))
  assert.ok(html.includes('data-exec-view="graph" aria-pressed="true"'))
  assert.ok(html.includes('data-exec-view="list" aria-pressed="false"'))
  assert.ok(html.includes('data-exec-graph'))
  assert.equal(html.includes('class="exec-list"'), false)

  clickDrawer(harness, { execView: 'list' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  assert.ok(html.includes('data-exec-view="list" aria-pressed="true"'))
  assert.ok(html.includes('class="exec-list"'))
  assert.equal((html.match(/data-exec-dispatch="ctx_w/g) ?? []).length >= 3, true)
  assert.equal(html.includes('data-exec-graph="1"'), false)
  assert.equal(html.includes('data-exec-inspector'), false)

  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  assert.ok(html.includes('class="exec-list"'))
  assert.equal(html.includes('data-exec-graph="1"'), false)

  clickDrawer(harness, { execView: 'graph' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="graph"'))
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.ok(html.includes('Clique em um bot ou barra para abrir o Inspetor'))

  clickDrawer(harness, { execGraphNode: 'worker:ctx_w2' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w2"'))
  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="graph"'))
  assert.ok(html.includes('data-exec-graph-selected="worker:ctx_w2"'))
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w2"'))

  clickDrawer(harness, { execView: 'list' })
  await harness.updateSnapshot({})
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="list"'))
  assert.ok(html.includes('class="exec-list"'))
  clickDrawer(harness, { execView: 'graph' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)

  harness.closeDrawer()
})

test('Drawer Grafo DAG: troca de item fecha o Inspetor e item sem execuções degrada limpo', async () => {
  const harness = await prepareTest()
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w1' })
  assert.ok(harness.drawer.innerHTML.includes('data-exec-inspector-node="worker:ctx_w1"'))

  harness.openItem(findItem(harness, 203))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  assert.equal((html.match(/data-exec-graph-node="/g) ?? []).length, 1)
  assert.ok(html.includes('data-exec-graph-node="root"'))
  clickDrawer(harness, { execGraphNode: 'root' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="root"'))
  assert.ok(html.includes('data-exec-inspector-node="root"'))
  assert.ok(html.includes('Bot principal · Owner-Bot'))

  harness.openItem(findItem(harness, 201))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)

  harness.openItem(findItem(harness, 202))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-view-active="graph"'))
  assert.ok(html.includes('data-exec-graph-empty="1"'))
  assert.ok(html.includes('Nenhuma execução registrada ainda'))
  assert.ok(html.includes('data-exec-view="list"'))
  assert.equal(html.includes('data-exec-graph-node'), false)
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.equal(/NaN|Infinity/.test(html), false)

  harness.closeDrawer()
})

test('Drawer Grafo DAG: EN i18n, tema via variáveis CSS e conformidade CSP sem handlers inline', async () => {
  const harness = await prepareTest()
  await harness.updateSnapshot({ language: 'en' })
  harness.responders.set(201, () => makeInsights201())
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  let html = harness.drawer.innerHTML
  for (const expected of [
    'Executions',
    'Graph',
    'List',
    'Inspector',
    'Click a bot or bar to open the Inspector',
    'Main bot',
    'Handoff',
    'Healthy',
    'Alert',
    'Idle',
    'Macro chain',
    'Workers Gantt',
    'chronological, BRT'
  ]) {
    assert.ok(html.includes(expected), `EN ausente no grafo: ${expected}`)
  }
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w3' })
  html = harness.drawer.innerHTML
  for (const expected of ['● Working', 'median', 'peak', '× Close']) {
    assert.ok(html.includes(expected), `EN ausente no inspetor: ${expected}`)
  }
  for (const leaked of [
    'Execuções',
    'Executando',
    'rodadas',
    'mediana',
    'Abrir chat ↗',
    'Bot principal',
    'Saudável',
    'Ocioso',
    '× Fechar',
    'Clique em um bot'
  ]) {
    assert.equal(html.includes(leaked), false, `string PT vazou no grafo EN: ${leaked}`)
  }
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'handler inline proibido por CSP')
  assert.equal(/javascript:/i.test(html), false)
  assert.ok(html.includes('role="button"'))
  assert.ok(html.includes('tabindex="0"'))
  assert.ok(html.includes('aria-pressed="true"'))

  const css = readPanelCss()
  assert.match(css, /\.exec-graph-chain-chip\[data-tone="blue"\][^{]*\{[^}]*var\(--tf-bot-chat\)/s)
  assert.match(css, /\.exec-graph-gantt-phase\[data-tone="purple"\][^{]*\{[^}]*var\(--tf-bot-handoff\)/s)
  assert.match(css, /\.exec-graph-gantt-row\[data-tone="green"\][^{]*\{[^}]*var\(--tf-bot-green\)/s)
  assert.match(css, /\.exec-graph-gantt-row\[data-tone="amber"\][^{]*\{[^}]*var\(--tf-needs\)/s)
  assert.match(css, /\.exec-graph-gantt-row\[data-tone="idle"\][^{]*\{[^}]*var\(--tf-bot-idle\)/s)
  assert.match(css, /\.exec-graph-gantt\s*\{[^}]*background:\s*var\(--tf-card\)/s)
  assert.match(css, /\.exec-graph-gantt\s*\{[^}]*border:\s*1px solid var\(--tf-border\)/s)
  assert.match(css, /\.exec-graph-chain\s*\{[^}]*background:\s*var\(--tf-card\)/s)
  assert.equal(css.includes('.exec-graph-svg'), false)
  assert.equal(css.includes('.exec-graph-node-box'), false)

  harness.closeDrawer()
})

test('Drawer Grafo DAG: pílula exec-state sempre recebe classe st-* válida no inspetor', async () => {
  const harness = await prepareTest()
  const failedInsights = makeInsights201()
  failedInsights.workers.items.push(worker('ctx_fail', 4, 'Falhar validação', { status: 'failed' }))
  harness.responders.set(201, () => failedInsights)
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  clickDrawer(harness, { execGraphNode: 'worker:ctx_fail' })
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_fail"'))
  assert.ok(html.includes('class="pill exec-state st-error"'))
  harness.closeDrawer()

  const rootCases: Array<[TaskFlowItem['status'], string]> = [
    ['needs-you', 'st-needs'],
    ['waiting', 'st-wait'],
    ['planned', 'st-idle']
  ]
  for (const [status, tone] of rootCases) {
    const snapshot = harness.currentSnapshot()
    await harness.updateSnapshot({
      items: snapshot.items.map((item) => (item.number === 203 ? { ...item, status } : item))
    })
    harness.openItem(findItem(harness, 203))
    await harness.flush()
    clickDrawer(harness, { execGraphNode: 'root' })
    html = harness.drawer.innerHTML
    assert.ok(html.includes('data-exec-inspector-node="root"'))
    assert.ok(
      html.includes(`class="pill exec-state ${tone}"`),
      `pílula do inspetor deveria usar ${tone} para status ${status}`
    )
    harness.closeDrawer()
  }
  const snapshot = harness.currentSnapshot()
  await harness.updateSnapshot({
    items: snapshot.items.map((item) =>
      item.number === 203 ? { ...item, status: 'in-progress' as const } : item
    )
  })
})

test('Drawer Item 172: fluxo R1→R2 com validador real, nomes completos, avatar SVG, ctx real e clique no validador', async () => {
  const harness = await prepareTest()
  const fixture = validationGraphFixture()
  await harness.updateSnapshot({
    bots: fixture.bots,
    items: [...harness.currentSnapshot().items.filter((entry) => entry.number !== 301), fixture.item],
    language: 'pt-BR'
  })
  harness.responders.set(301, () => fixture.insights)
  harness.openItem(findItem(harness, 301))
  await harness.flush()
  let html = harness.drawer.innerHTML

  assert.ok(html.includes('data-exec-graph="1"'))
  assert.ok(html.includes('data-exec-graph-view="chain-gantt"'))
  assert.ok(html.includes('data-exec-graph-chain="1"'))
  assert.ok(html.includes('data-exec-gantt="1"'))
  assert.equal((html.match(/data-exec-graph-chain-chip="1"/g) ?? []).length, 3)
  assert.equal((html.match(/data-exec-gantt-row="/g) ?? []).length, 4)
  assert.equal((html.match(/data-exec-node-kind="validator"/g) ?? []).length, 3)
  assert.ok(html.includes('>Team lead<'))
  assert.ok(html.includes('>Orca-Dev<'))
  assert.ok(html.includes('>Validador-Entregas<'))
  assert.ok(html.includes('W1 · Worker #1'))
  assert.ok(html.includes('W2 · Worker #2'))
  assert.ok(html.includes('Validador (W1)'))
  assert.ok(html.includes('Validador (W2)'))
  assert.ok(html.includes('Coordenador'))
  assert.ok(html.includes('exec-graph-chain-chip tone-blue'), 'raiz/coordenação azul na cadeia')
  assert.ok(html.includes('exec-graph-chain-chip tone-purple'), 'handoff/validador roxo na cadeia')
  assert.equal(html.includes('exec-graph-chain-chip tone-green'), false)
  const ganttRows = [
    ...html.matchAll(
      /<div class="exec-graph-gantt-row tone-(\w+)"[^>]*data-exec-gantt-row="([^"]+)"[^>]*data-exec-node-kind="([^"]+)"[^>]*data-tone="(\w+)"/g
    )
  ]
  assert.ok(ganttRows.length >= 4)
  for (const row of ganttRows) {
    const [, tone, nodeId, kind, dataTone] = row
    assert.equal(tone, dataTone, `tom coerente em ${nodeId}`)
    if (kind === 'validator' || kind === 'handoff') {
      assert.equal(tone, 'purple', `${nodeId} deve ser roxo`)
    }
    if (kind === 'worker' && dataTone !== 'amber') {
      assert.equal(tone, 'green', `${nodeId} deve ser verde`)
    }
  }
  const workerRowStart = html.indexOf('data-exec-gantt-row="worker:ctx_v1"')
  const workerRowOpen = html.slice(
    html.lastIndexOf('<div', workerRowStart),
    html.indexOf('>', workerRowStart) + 1
  )
  assert.ok(workerRowOpen.includes('tone-green'))
  assert.ok(html.includes('42%'))
  assert.ok(html.includes('4 rodadas'))
  assert.equal(html.includes('Handoff →'), false)
  assert.equal(html.includes('Bot princip...'), false)
  assert.equal(html.includes('Bot princip…'), false)
  assert.ok(html.includes('src="data:image/png;base64,AAAA"'))
  for (const workerId of ['worker:ctx_v1', 'worker:ctx_v2']) {
    const start = html.indexOf(`data-exec-gantt-row="${workerId}"`)
    assert.ok(start >= 0, `linha Gantt do worker ausente: ${workerId}`)
    const nodeHtml = html.slice(start, html.indexOf('</div>', start))
    assert.ok(
      nodeHtml.includes('exec-graph-node-agent-icon'),
      `worker ${workerId} deve exibir ícone do agente/worker`
    )
    assert.ok(
      nodeHtml.includes('src="../assets/agent-icons/opencode.png"'),
      `worker ${workerId} deve exibir ícone OpenCode (agente real ou fallback)`
    )
    assert.equal(nodeHtml.includes('data:image/png;base64,AAAA'), false)
    assert.equal(nodeHtml.includes('A1.svg'), false)
  }
  assert.ok(html.includes('data-ctx-measured="true"'))
  assert.ok(html.includes('data-ctx-measured="false"'))

  assert.equal(html.includes('H · Handoff'), false)
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  const edges = [...html.matchAll(/data-exec-graph-edge="([^"]+)"/g)].map((match) =>
    match[1].replace(/&gt;/g, '>')
  )
  assert.equal(edges.some((edge) => edge.startsWith('worker:ctx_v1->worker:ctx_v2')), false)
  assert.ok(edges.some((edge) => edge.startsWith('worker:ctx_v1->validator:sess-val-r1')))
  assert.ok(edges.some((edge) => edge.startsWith('validator:sess-val-r1->worker:ctx_v2')))
  assert.ok(edges.some((edge) => edge.startsWith('worker:ctx_v2->validator:sess-val-r2')))

  clickDrawer(harness, { execGraphNode: 'validator:sess-val-r1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="validator:sess-val-r1"'))
  assert.ok(html.includes('data-exec-validator="validator:sess-val-r1"'))
  assert.ok(html.includes('data-exec-inspector-kind="validator"'))
  assert.ok(html.includes('Validador (W1)'))
  assert.ok(html.includes('Validador-Entregas'))
  assert.ok(html.includes('12%'))
  assert.ok(html.includes('data-open-bot="bot-val"'))
  assert.ok(html.includes('data-chat-id="sess-val-r1"'))
  assert.ok(html.includes('Abrir chat ↗'))
  assert.ok(html.includes('data-exec-graph-selected="validator:sess-val-r1"'))
  assert.ok(html.includes('mediana'))
  assert.ok(html.includes('pico'))

  clickDrawer(harness, { execView: 'list' })
  await harness.updateSnapshot({})
  clickDrawer(harness, { execView: 'graph' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  clickDrawer(harness, { execGraphNode: 'validator:sess-val-r1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="validator:sess-val-r1"'))
  assert.ok(html.includes('data-exec-inspector-node="validator:sess-val-r1"'))

  await harness.updateSnapshot({ language: 'en' })
  harness.openItem(findItem(harness, 301))
  await harness.flush()
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  clickDrawer(harness, { execGraphNode: 'validator:sess-val-r1' })
  html = harness.drawer.innerHTML
  for (const expected of ['Graph', 'List', 'Inspector', 'Coordinator', 'Validator', 'Validator (W1)']) {
    assert.ok(html.includes(expected), `EN ausente no grafo com validador: ${expected}`)
  }
  for (const leaked of ['Validador (W1)', 'Coordenador', 'Handoff →', 'Bot princip']) {
    assert.equal(html.includes(leaked), false, `PT vazou no grafo EN: ${leaked}`)
  }
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'handler inline proibido por CSP')
  assert.equal(/javascript:/i.test(html), false)

  await harness.updateSnapshot({ language: 'pt-BR' })
  harness.closeDrawer()
})

test('Drawer Item 172: sem validador real não cria nó/aresta de validação nem atalho Worker #1 → Worker #2', async () => {
  const harness = await prepareTest()
  await harness.updateSnapshot({ language: 'pt-BR' })
  const existing = harness.currentSnapshot()
  const item = makeItem(302, 'Item com 2 workers sequenciais sem validador', {
    ownerBotId: 'bot-owner',
    ownerBotName: 'Owner-Bot',
    linkedDispatches: ['ctx_s1', 'ctx_s2'],
    handoffTargetName: 'Exec-Bot',
    handoffTargetBotId: 'bot-exec',
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 700_000,
      closedAtMs: NOW - 100_000,
      delegatedSessions: [
        {
          sessionId: 'sess-exec',
          messageId: 'msg-exec',
          chatId: 'sess-exec',
          depth: 1,
          createdAtMs: NOW - 650_000,
          targetBotId: 'bot-exec',
          targetBotName: 'Exec-Bot',
          workerDispatchIds: ['ctx_s1', 'ctx_s2']
        }
      ]
    }
  })
  const s1 = worker('ctx_s1', 1, 'Primeira rodada', {
    startedAtMs: NOW - 600_000,
    completedAtMs: NOW - 500_000,
    durationMs: 100_000
  })
  const s2 = worker('ctx_s2', 2, 'Segunda rodada', {
    startedAtMs: NOW - 400_000,
    completedAtMs: NOW - 200_000,
    durationMs: 200_000
  })
  const insights: ItemInsights = {
    itemNumber: 302,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 2, highContextCount: 0, items: [s1, s2] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  await harness.updateSnapshot({
    items: [...existing.items.filter((entry) => entry.number !== 302), item]
  })
  harness.responders.set(302, () => insights)
  harness.openItem(findItem(harness, 302))
  await harness.flush()
  const html = harness.drawer.innerHTML
  assert.equal(html.includes('data-exec-node-kind="validator"'), false)
  assert.equal(/data-edge-kind="validation"/.test(html), false)
  const edges = [...html.matchAll(/data-exec-graph-edge="([^"]+)"/g)].map((match) =>
    match[1].replace(/&gt;/g, '>')
  )
  assert.equal(edges.some((edge) => edge.startsWith('worker:ctx_s1->worker:ctx_s2')), false)
  assert.ok(edges.some((edge) => edge.startsWith('handoff:sess-exec->worker:ctx_s1')))
  assert.ok(edges.some((edge) => edge.startsWith('handoff:sess-exec->worker:ctx_s2')))
  assert.ok(html.includes('W1 · Worker #1'))
  assert.ok(html.includes('W2 · Worker #2'))
  const graphStart = html.indexOf('data-exec-graph="1"')
  const auditStart = html.indexOf('data-dom-key="drawer-insights"', graphStart)
  const graphBlock = html.slice(graphStart, auditStart > graphStart ? auditStart : undefined)
  assert.equal(graphBlock.includes('Validador'), false)
  assert.equal(graphBlock.includes('validator:'), false)
  harness.closeDrawer()
})

test('Drawer Item 176: SVG de nós worker nunca usa avatar da Team lead e usa ícone OpenCode/agente com fallback', async () => {
  const harness = await prepareTest()
  const teamLead = makeBot('bot-team', 'Team lead', 'team-lead', 'data:image/png;base64,TEAMLEAD')
  const orcaDev = makeBot('bot-dev', 'Orca-Dev', 'orca-dev', 'data:image/png;base64,ORCADEV')
  const w1 = worker('ctx_i1', 1, 'Worker com agente opencode')
  const w2 = worker('ctx_i2', 2, 'Worker sem agente')
  const item = makeItem(303, 'Item 176 ícones de worker no grafo', {
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    linkedDispatches: ['ctx_i1', 'ctx_i2'],
    timelineNodes: [
      {
        id: 'worker:ctx_i1',
        kind: 'worker',
        order: 0,
        title: 'Worker com agente opencode',
        subtitle: 'Worker com agente opencode · Concluído',
        badge: 'Concluído',
        tone: 'worker',
        agent: 'opencode',
        agentIconSrc: null,
        dispatchId: 'ctx_i1'
      },
      {
        id: 'worker:ctx_i2',
        kind: 'worker',
        order: 1,
        title: 'Worker sem agente',
        subtitle: 'Worker sem agente · Concluído',
        badge: 'Concluído',
        tone: 'worker',
        dispatchId: 'ctx_i2'
      }
    ],
    usage: {
      timeStatus: 'closed',
      createdAtMs: NOW - 1_000_000,
      closedAtMs: NOW - 400_000,
      delegatedSessions: [
        {
          sessionId: 'sess-dev',
          messageId: 'msg-dev',
          chatId: 'sess-dev',
          depth: 1,
          createdAtMs: NOW - 950_000,
          targetBotId: 'bot-dev',
          targetBotName: 'Orca-Dev',
          workerDispatchIds: ['ctx_i1', 'ctx_i2']
        }
      ]
    }
  })
  const insights: ItemInsights = {
    itemNumber: 303,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 2, highContextCount: 0, items: [w1, w2] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false }
  }
  await harness.updateSnapshot({
    bots: [teamLead, orcaDev],
    items: [...harness.currentSnapshot().items.filter((entry) => entry.number !== 303), item],
    language: 'pt-BR'
  })
  harness.responders.set(303, () => insights)
  harness.openItem(findItem(harness, 303))
  await harness.flush()
  const html = harness.drawer.innerHTML
  for (const workerId of ['worker:ctx_i1', 'worker:ctx_i2']) {
    const start = html.indexOf(`data-exec-gantt-row="${workerId}"`)
    assert.ok(start >= 0, `worker ausente: ${workerId}`)
    const nodeHtml = html.slice(start, html.indexOf('</div>', start))
    assert.ok(nodeHtml.includes('exec-graph-node-agent-icon'))
    assert.ok(nodeHtml.includes('src="../assets/agent-icons/opencode.png"'))
    assert.equal(nodeHtml.includes('data:image/png;base64,TEAMLEAD'), false)
    assert.equal(nodeHtml.includes('data:image/png;base64,ORCADEV'), false)
  }
  assert.ok(html.includes('src="data:image/png;base64,ORCADEV"'), 'handoff mantém avatar do bot destino')
  harness.closeDrawer()
})

test('Drawer Grafo DAG Item 178: inspetor mostra badge ao vivo neutro, tokens com espaçamento e linha ⚡ Agora só enquanto executa', async () => {
  const harness = await prepareTest()
  const snapshot = harness.currentSnapshot()
  const item201 = snapshot.items.find((entry) => entry.number === 201)!
  const liveUsage = { ...item201.usage, tokensPartial: undefined }
  const liveItem: TaskFlowItem = { ...item201, usage: liveUsage }
  const owner = snapshot.bots.find((bot) => bot.id === 'bot-owner') ?? makeBot('bot-owner', 'Owner-Bot', 'owner', 'assets/bot-mascots/A1.svg')
  const runningWorker: WorkerExecution = {
    dispatchId: 'ctx_w3',
    taskId: 'task-ctx_w3',
    parentBotId: 'bot-owner',
    parentBotName: 'Owner-Bot',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'deepseek-v4.1-flash',
    host: 'Local',
    workspaceLabel: 'worktree',
    state: 'working',
    startedAtMs: NOW - 45_000,
    currentTool: 'Terminal · npx vitest run src/panel/charts.test.ts'
  }
  await harness.updateSnapshot({
    items: snapshot.items.map((entry) => (entry.number === 201 ? liveItem : entry)),
    bots: [
      ...snapshot.bots.filter((bot) => bot.id !== 'bot-owner'),
      { ...owner, activeWorkers: [runningWorker] }
    ]
  })
  harness.responders.set(201, () => makeInsights201())
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  clickDrawer(harness, { execGraphNode: 'worker:ctx_w3' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w3"'))
  assert.ok(html.includes('data-telemetry-state="live"'))
  assert.ok(html.includes('>ao vivo<'))
  assert.equal(html.includes('exec-inspector-telemetry is-partial'), false)
  assert.equal(html.includes('data-telemetry-state="partial"'), false)
  assert.ok(html.includes('⚡ Agora: Terminal · npx vitest run src/panel/charts.test.ts'))
  const stripped = html.replace(/<[^>]*>/g, '')
  assert.ok(stripped.includes('↑ 8,0k · ↻ 50,0k · ↓ 1,0k · 2 rodadas'))
  assert.equal(/(\d|k|M)[↻↓]/.test(stripped), false, '↻/↓ nunca podem ficar colados ao número anterior')
  assert.equal(html.includes('exec-inspector-live-tool'), true)

  clickDrawer(harness, { execGraphNode: 'worker:ctx_w1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-inspector-node="worker:ctx_w1"'))
  assert.equal(html.includes('⚡ Agora:'), false)
  assert.equal(html.includes('exec-inspector-live-tool'), false)
  assert.equal(html.includes('data-telemetry-state="live"'), false)
  assert.equal(html.includes('exec-inspector-telemetry is-live'), false)

  await harness.updateSnapshot({
    items: harness.currentSnapshot().items.map((entry) =>
      entry.number === 201 ? { ...entry, usage: { ...entry.usage, tokensPartial: true } } : entry
    )
  })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-telemetry-state="partial"'))
  assert.ok(html.includes('exec-inspector-telemetry is-partial'))
  assert.ok(html.includes('>parcial<'))
  assert.equal(html.includes('exec-inspector-telemetry is-live'), false)
  assert.equal(html.includes('data-telemetry-state="live"'), false)
  harness.closeDrawer()
})

test('Item 188: resolveExecutionNodeIdForReader tenta nodeId -> dispatch -> session -> bot -> root/label', () => {
  const graph = {
    rootId: 'root',
    nodes: [
      { id: 'root', kind: 'root', botId: 'bot-team', botName: 'Team lead' },
      { id: 'handoff:h1', kind: 'handoff', botId: 'bot-dev', botName: 'Orca-Dev', sessionId: 'sess-1' },
      { id: 'worker:ctx_1', kind: 'worker', dispatchId: 'ctx_1', label: 'R1 · Worker #1', insight: { ordinal: 1 } }
    ]
  } as unknown as ExecutionGraph
  assert.equal(resolveExecutionNodeIdForReader(graph, { label: 'x', kind: 'handoff', nodeId: 'handoff:h1' }), 'handoff:h1')
  assert.equal(resolveExecutionNodeIdForReader(graph, { label: 'W#1', kind: 'worker', dispatchId: 'ctx_1' }), 'worker:ctx_1')
  assert.equal(resolveExecutionNodeIdForReader(graph, { label: 'Orca-Dev', kind: 'handoff', sessionId: 'sess-1' }), 'handoff:h1')
  assert.equal(resolveExecutionNodeIdForReader(graph, { label: 'Orca-Dev', kind: 'handoff', botId: 'bot-dev' }), 'handoff:h1')
  assert.equal(resolveExecutionNodeIdForReader(graph, { label: 'Team lead', kind: 'principal' }), 'root')
  assert.equal(resolveExecutionNodeIdForReader(graph, { label: 'W#1', kind: 'worker' }), 'worker:ctx_1')
  assert.equal(resolveExecutionNodeIdForReader(graph, { label: 'desconhecido', kind: 'worker' }), null)
  assert.equal(resolveExecutionNodeIdForReader(graph, null), null)
})

test('Item 188: pílula da Cadeia Macro abre/fecha o Inspetor e × Fechar recolhe', async () => {
  const harness = await prepareTest()
  harness.openItem(findItem(harness, 201))
  await harness.flush()
  let html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-chain-chip="1"'))
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  clickDrawer(harness, { execNodeId: 'handoff:h1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected="handoff:h1"'))
  assert.ok(html.includes('data-exec-inspector-node="handoff:h1"'))
  clickDrawer(harness, { execNodeId: 'handoff:h1' })
  html = harness.drawer.innerHTML
  assert.ok(html.includes('data-exec-graph-selected=""'))
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  clickDrawer(harness, { execGanttRow: 'worker:ctx_w1' })
  assert.ok(harness.drawer.innerHTML.includes('data-exec-inspector-node="worker:ctx_w1"'))
  clickDrawer(harness, { closeExecInspector: '1' })
  html = harness.drawer.innerHTML
  assert.equal(html.includes('data-exec-inspector="1"'), false)
  assert.ok(html.includes('data-exec-inspector-hint="1"'))
  assert.ok(html.includes('Clique em um bot ou barra para abrir o Inspetor'))
  harness.closeDrawer()
})
