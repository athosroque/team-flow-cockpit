import { assert, test } from 'orca/testing'
import {
  buildExecutionGraph,
  executionGraphCounts,
  executionNodePeakContextTokens,
  executionNodePeakSeries,
  EXEC_GANTT_MIN_CTX_LABEL_PCT,
  EXEC_GRAPH_WIDTH,
  formatExecutionPeakContext,
  resolveExecutionNodePeakContext,
  selectInitialExecutionNodeId,
  truncateGraphText,
  type ExecutionGraph,
  type ExecutionGraphNode
} from './execution-graph'
import type { ItemInsightWorker, ItemInsights, TaskFlowItem, WorkerExecution } from '../types'

const NOW = Date.UTC(2026, 11, 25, 15, 0, 0)

function makeItem(overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return {
    number: 169,
    title: 'Item com grafo DAG',
    ownerBotId: 'bot-owner',
    ownerBotName: 'Owner-Bot',
    currentStage: 'autor',
    nextStepLabel: 'Validar grafo',
    status: 'in-progress',
    progressPct: 50,
    linkedDispatches: [],
    updatedAtMs: NOW,
    createdAtMs: NOW - 3_600_000,
    ...overrides
  }
}

function makeWorker(
  dispatchId: string,
  overrides: Partial<ItemInsightWorker> = {}
): ItemInsightWorker {
  return {
    dispatchId,
    workerLabel: 'Worker #1',
    title: 'Tarefa',
    cleanTitle: 'Tarefa',
    status: 'succeeded',
    contextAlert: false,
    source: 'item-link',
    ...overrides
  }
}

function makeInsights(
  itemNumber: number,
  overrides: Partial<ItemInsights> = {}
): ItemInsights {
  return {
    itemNumber,
    found: true,
    generatedAtMs: NOW,
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false },
    ...overrides
  }
}

function makeOwner() {
  return {
    id: 'bot-owner',
    name: 'Owner-Bot',
    folder: 'owner',
    hostId: 'local',
    activeWorkers: []
  }
}

function rectsOverlap(a: ExecutionGraphNode, b: ExecutionGraphNode): boolean {
  const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return overlapX > 0.5 && overlapY > 0.5
}

function assertFiniteGraph(graph: ExecutionGraph): void {
  const serialized = JSON.stringify(graph)
  assert.equal(/NaN|Infinity|undefined/.test(serialized), false)
  for (const node of graph.nodes) {
    assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y))
    assert.ok(node.x >= 0 && node.x + node.width <= EXEC_GRAPH_WIDTH + 0.01)
    assert.ok(Number.isFinite(node.width) && node.width > 0)
    assert.ok(Number.isFinite(node.height) && node.height > 0)
    assert.ok(Number.isFinite(node.contextBarPct))
    assert.ok(node.contextBarPct >= 0 && node.contextBarPct <= 100)
  }
  for (const edge of graph.edges) {
    assert.equal(/NaN|Infinity|undefined/.test(`${edge.path} ${edge.arrowPoints}`), false)
    assert.ok(Number.isFinite(edge.labelX) && Number.isFinite(edge.labelY))
  }
}

test('execution-graph: layout DAG sequencial Raiz → Handoff → R1 → R2 com arestas e tons semânticos', () => {
  const worker1 = makeWorker('ctx_w1', {
    workerLabel: 'Worker #1',
    stageLabel: 'Estágio 1 · Preparar',
    cleanTitle: 'Preparar base',
    startedAtMs: NOW - 600_000,
    completedAtMs: NOW - 540_000,
    durationMs: 60_000,
    peakContextTokens: 120_000,
    contextLimit: 1_000_000
  })
  const worker2 = makeWorker('ctx_w2', {
    ordinal: 2,
    workerLabel: 'Worker #2',
    stageLabel: 'Estágio 2 · Finalizar',
    cleanTitle: 'Finalizar entrega',
    startedAtMs: NOW - 500_000,
    completedAtMs: NOW - 200_000,
    durationMs: 300_000,
    peakContextTokens: 620_000,
    contextLimit: 1_000_000,
    contextAlert: true
  })
  const insights = makeInsights(169, {
    workers: { total: 2, highContextCount: 1, items: [worker1, worker2] },
    handoffs: [
      {
        id: 'handoff-1',
        sessionId: 'chat-handoff-1',
        chatId: 'chat-handoff-1',
        subject: 'Delegar entrega',
        targetBotId: 'bot-exec',
        targetBotName: 'Exec-Bot',
        workerDispatchIds: ['ctx_w1', 'ctx_w2'],
        workers: [worker1, worker2]
      }
    ]
  })
  const item = makeItem({ linkedDispatches: ['ctx_w1', 'ctx_w2'] })
  const graph = buildExecutionGraph({
    item,
    ownerBot: makeOwner(),
    insights,
    bots: [
      { id: 'bot-owner', name: 'Owner-Bot', folder: 'owner' },
      { id: 'bot-exec', name: 'Exec-Bot', folder: 'exec' }
    ],
    nowMs: NOW
  })

  assert.deepEqual(
    graph.nodes.map((node) => node.id),
    ['root', 'handoff:handoff-1', 'worker:ctx_w1', 'worker:ctx_w2']
  )
  const root = graph.nodes[0]
  const handoff = graph.nodes[1]
  const first = graph.nodes[2]
  const second = graph.nodes[3]
  assert.equal(root.kind, 'root')
  assert.equal(root.tone, 'blue')
  assert.equal(root.label, 'Owner-Bot')
  assert.equal(root.roleTag, 'Bot principal')
  assert.equal(root.parentId, null)
  assert.equal(handoff.kind, 'handoff')
  assert.equal(handoff.tone, 'purple')
  assert.equal(handoff.label, 'Exec-Bot')
  assert.equal(handoff.roleTag, 'Coordenador')
  assert.equal(handoff.badge, '—')
  assert.equal(handoff.parentId, 'root')
  assert.equal(first.kind, 'worker')
  assert.equal(first.parentId, handoff.id)
  assert.equal(first.tone, 'green')
  assert.equal(first.label, 'R1 · Worker #1')
  assert.equal(first.roundLabel, 'R1')
  assert.equal(first.badge, '12% · 1m0s')
  assert.equal(first.contextBarPct, 12)
  assert.equal(second.parentId, handoff.id)
  assert.equal(second.tone, 'amber')
  assert.equal(second.label, 'R2 · Worker #2')
  assert.equal(second.roundLabel, 'R2')
  assert.equal(second.badge, '62% · 5m0s')
  assert.equal(second.contextBarPct, 62)
  assert.equal(root.row, 0)
  assert.equal(handoff.row, 1)
  assert.equal(first.row, 2)
  assert.equal(second.row, 3)
  assert.equal(handoff.x, first.x)
  assert.ok(first.y < second.y)

  const edgeByTo = new Map(graph.edges.map((edge) => [edge.to, edge]))
  assert.equal(edgeByTo.get(handoff.id)?.kind, 'handoff')
  assert.equal(edgeByTo.get(first.id)?.kind, 'worker')
  assert.equal(edgeByTo.get(first.id)?.from, handoff.id)
  assert.equal(edgeByTo.get(second.id)?.kind, 'worker')
  assert.equal(edgeByTo.get(second.id)?.from, handoff.id)
  assert.equal(
    graph.edges.some((edge) => edge.from === first.id && edge.to === second.id),
    false,
    'nunca criar aresta enganosa Worker #1 → Worker #2'
  )
  assert.equal(graph.edges.length, 3)
  assert.deepEqual(executionGraphCounts(graph), { workers: 2, principal: 1, handoffs: 1 })
  assertFiniteGraph(graph)
  assert.equal(graph.isEmpty, false)
  assert.equal(graph.rootId, 'root')
  assert.ok(graph.height > 0)
})

test('execution-graph: layout DAG paralelo em 2 colunas e grid para >2 workers sem sobreposição nem NaN', () => {
  const parallelA = makeWorker('ctx_a', {
    workerLabel: 'Worker #1',
    startedAtMs: NOW - 500_000,
    completedAtMs: NOW - 100_000,
    durationMs: 400_000,
    peakContextTokens: 200_000,
    contextLimit: 1_000_000
  })
  const parallelB = makeWorker('ctx_b', {
    ordinal: 2,
    workerLabel: 'Worker #2',
    startedAtMs: NOW - 300_000,
    completedAtMs: NOW - 50_000,
    durationMs: 250_000,
    peakContextTokens: 100_000,
    contextLimit: 1_000_000
  })
  const graphTwo = buildExecutionGraph({
    item: makeItem({ linkedDispatches: ['ctx_a', 'ctx_b'] }),
    ownerBot: makeOwner(),
    insights: makeInsights(169, {
      workers: { total: 2, highContextCount: 0, items: [parallelA, parallelB] }
    }),
    nowMs: NOW
  })
  assert.deepEqual(
    graphTwo.nodes.map((node) => node.id),
    ['root', 'worker:ctx_a', 'worker:ctx_b']
  )
  const [rootTwo, a, b] = graphTwo.nodes
  assert.equal(a.row, 1)
  assert.equal(b.row, 1)
  assert.notEqual(a.x, b.x)
  assert.ok(a.x < b.x)
  assert.equal(rectsOverlap(a, b), false)
  assert.equal(rootTwo.row, 0)
  assert.equal(graphTwo.edges.filter((edge) => edge.kind === 'worker').length, 2)
  assert.equal(graphTwo.edges.some((edge) => edge.kind === 'sequential'), false)
  assertFiniteGraph(graphTwo)

  const three = ['ctx_c', 'ctx_d', 'ctx_e'].map((id, index) =>
    makeWorker(id, {
      ordinal: index + 1,
      workerLabel: `Worker #${index + 1}`,
      startedAtMs: NOW - 900_000 + index * 60_000,
      completedAtMs: NOW - 100_000 - index * 10_000,
      durationMs: 600_000,
      peakContextTokens: 50_000 + index * 10_000,
      contextLimit: 1_000_000
    })
  )
  const graphThree = buildExecutionGraph({
    item: makeItem({ linkedDispatches: ['ctx_c', 'ctx_d', 'ctx_e'] }),
    ownerBot: makeOwner(),
    insights: makeInsights(169, {
      workers: { total: 3, highContextCount: 0, items: three }
    }),
    nowMs: NOW
  })
  const workersThree = graphThree.nodes.filter((node) => node.kind === 'worker')
  assert.equal(workersThree.length, 3)
  const firstRow = workersThree.filter((node) => node.row === 1)
  const secondRow = workersThree.filter((node) => node.row === 2)
  assert.equal(firstRow.length, 2)
  assert.equal(secondRow.length, 1)
  assert.equal(rectsOverlap(firstRow[0], firstRow[1]), false)
  for (let first = 0; first < workersThree.length; first += 1) {
    for (let second = first + 1; second < workersThree.length; second += 1) {
      assert.equal(rectsOverlap(workersThree[first], workersThree[second]), false)
    }
  }
  assert.equal(graphThree.edges.filter((edge) => edge.kind === 'worker').length, 3)
  assertFiniteGraph(graphThree)
})

test('execution-graph: degradação limpa com 1 nó (só bot principal) e 0 execuções sem NaN', () => {
  const empty = buildExecutionGraph({
    item: makeItem({ linkedDispatches: [] }),
    ownerBot: makeOwner(),
    insights: makeInsights(169),
    nowMs: NOW
  })
  assert.equal(empty.isEmpty, true)
  assert.deepEqual(empty.nodes, [])
  assert.deepEqual(empty.edges, [])
  assert.equal(empty.height, 0)
  assert.equal(empty.rootId, null)
  assert.equal(selectInitialExecutionNodeId(empty), null)
  assert.deepEqual(executionGraphCounts(empty), { workers: 0, principal: 0, handoffs: 0 })
  assertFiniteGraph(empty)

  const principalOnly = buildExecutionGraph({
    item: makeItem({
      linkedDispatches: [],
      chatId: 'chat-main-1234567890',
      usage: {
        timeStatus: 'running',
        createdAtMs: NOW - 60_000,
        tokensPartial: true,
        principal: {
          chatId: 'chat-main-1234567890',
          tokens: { input: 10_000, output: 1_000, cacheRead: 90_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: NOW - 10_000, input: 10_000, cacheRead: 90_000, cacheWrite: 0, context: 200_000, output: 1_000 }
            ],
            total: 1,
            medianContext: 200_000,
            peakContext: 200_000,
            peakRound: 1,
            lastContext: 200_000
          },
          modelContextLimit: 1_000_000
        }
      }
    }),
    ownerBot: makeOwner(),
    insights: makeInsights(169),
    nowMs: NOW
  })
  assert.equal(principalOnly.isEmpty, false)
  assert.equal(principalOnly.nodes.length, 1)
  assert.equal(principalOnly.edges.length, 0)
  const root = principalOnly.nodes[0]
  assert.equal(root.id, 'root')
  assert.equal(root.kind, 'root')
  assert.equal(root.tone, 'blue')
  assert.equal(root.parentId, null)
  assert.equal(root.label, 'Owner-Bot')
  assert.equal(root.roleTag, 'Bot principal')
  assert.ok(root.subtitle.includes('chat chat-mai'))
  assert.equal(root.badge, '20% · 1 rodada')
  assert.equal(root.contextBarPct, 20)
  assert.equal(root.contextMeasured, true)
  assert.equal(selectInitialExecutionNodeId(principalOnly), 'root')
  assert.deepEqual(executionGraphCounts(principalOnly), { workers: 0, principal: 1, handoffs: 0 })
  assertFiniteGraph(principalOnly)
})

test('execution-graph: worker sem pai explícito cai na raiz sem duplicar nem perder nó e sem métricas degrada limpo', () => {
  const worker = makeWorker('ctx_orphan', {
    workerLabel: 'Worker #1',
    title: 'Worker sem pai',
    status: 'succeeded',
    source: 'input'
  })
  const item = makeItem({
    linkedDispatches: ['ctx_orphan', 'ctx_orphan', ''],
    timelineNodes: [
      {
        id: 'tn-orphan',
        kind: 'worker',
        order: 1,
        title: 'Worker sem pai',
        subtitle: '',
        badge: '',
        tone: 'worker',
        dispatchId: 'ctx_orphan',
        timestampMs: NOW - 30_000
      }
    ],
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 120_000,
      dispatches: {
        ctx_orphan: {
          dispatchedAtMs: NOW - 60_000,
          timingStatus: 'no-end',
          workerState: 'succeeded'
        }
      }
    }
  })
  const graph = buildExecutionGraph({
    item,
    ownerBot: makeOwner(),
    insights: makeInsights(169, {
      workers: { total: 1, highContextCount: 0, items: [worker] }
    }),
    nowMs: NOW
  })
  const workers = graph.nodes.filter((node) => node.kind === 'worker')
  assert.equal(workers.length, 1)
  const only = workers[0]
  assert.equal(only.id, 'worker:ctx_orphan')
  assert.equal(only.parentId, 'root')
  assert.equal(graph.nodes.filter((node) => node.kind === 'root').length, 1)
  assert.equal(only.badge, '—')
  assert.equal(only.peakPct, undefined)
  assert.equal(only.contextBarPct, 0)
  assert.equal(only.subtitleText.length > 0, true)
  assert.ok(graph.edges.some((edge) => edge.from === 'root' && edge.to === only.id))
  assertFiniteGraph(graph)
})

test('execution-graph: subtítulo muito longo é truncado em 1 linha com reticências sem estourar a largura', () => {
  const longTitle = 'Auditar acessibilidade do grafo vertical com centenas de caracteres para validar o truncamento seguro em uma única linha sem sobreposição no Drawer estreito '.repeat(3)
  const worker = makeWorker('ctx_long', {
    workerLabel: 'Worker #1',
    title: longTitle,
    cleanTitle: longTitle,
    status: 'succeeded',
    peakContextTokens: 90_000,
    contextLimit: 1_000_000
  })
  const graph = buildExecutionGraph({
    item: makeItem({ linkedDispatches: ['ctx_long'] }),
    ownerBot: makeOwner(),
    insights: makeInsights(169, {
      workers: { total: 1, highContextCount: 0, items: [worker] }
    }),
    nowMs: NOW
  })
  const node = graph.nodes.find((entry) => entry.kind === 'worker')!
  assert.ok(node.subtitle.length > node.subtitleText.length)
  assert.ok(node.subtitleText.endsWith('…'))
  assert.ok(node.subtitleText.length * 8.5 * 0.56 <= 178)
  assert.ok(node.labelText.length * 9.5 * 0.56 <= 152 + 0.01)
  const direct = truncateGraphText('abcdefghijklmnopqrstuvwxyz', 40, 10)
  assert.ok(direct.endsWith('…'))
  assert.ok(direct.length * 10 * 0.56 <= 40 + 0.01)
  assert.equal(truncateGraphText('', 40, 10), '')
})

test('execution-graph Item 183: seleção inicial abre sempre na 1ª linha do Gantt e degrada para handoff/raiz sem workers', () => {
  const makeWorkerGraph = (
    workers: ItemInsightWorker[],
    extraInsights: Partial<ItemInsights> = {}
  ): ExecutionGraph =>
    buildExecutionGraph({
      item: makeItem({ linkedDispatches: workers.map((worker) => worker.dispatchId) }),
      ownerBot: makeOwner(),
      insights: makeInsights(169, {
        workers: { total: workers.length, highContextCount: 0, items: workers },
        ...extraInsights
      }),
      nowMs: NOW
    })

  const running = makeWorker('ctx_run', {
    workerLabel: 'Worker #3',
    status: 'working',
    inProgress: true,
    startedAtMs: NOW - 30_000
  })
  const alert = makeWorker('ctx_alert', {
    workerLabel: 'Worker #2',
    status: 'succeeded',
    startedAtMs: NOW - 200_000,
    completedAtMs: NOW - 100_000,
    peakContextTokens: 600_000,
    contextLimit: 1_000_000,
    contextAlert: true
  })
  const healthy = makeWorker('ctx_ok', {
    workerLabel: 'Worker #1',
    status: 'succeeded',
    startedAtMs: NOW - 400_000,
    completedAtMs: NOW - 300_000,
    peakContextTokens: 100_000,
    contextLimit: 1_000_000
  })
  const withRunning = makeWorkerGraph([healthy, alert, running])
  assert.equal(withRunning.gantt.rows[0]?.nodeId, 'worker:ctx_ok')
  assert.equal(selectInitialExecutionNodeId(withRunning), 'worker:ctx_ok')

  const withAlert = makeWorkerGraph([healthy, alert])
  assert.equal(withAlert.gantt.rows[0]?.nodeId, 'worker:ctx_ok')
  assert.equal(selectInitialExecutionNodeId(withAlert), 'worker:ctx_ok')

  const noAlertHighPeak = makeWorker('ctx_high', {
    workerLabel: 'Worker #2',
    status: 'succeeded',
    startedAtMs: NOW - 200_000,
    completedAtMs: NOW - 100_000,
    peakContextTokens: 450_000,
    contextLimit: 1_000_000
  })
  const lowPeak = makeWorker('ctx_low', {
    workerLabel: 'Worker #1',
    status: 'succeeded',
    startedAtMs: NOW - 400_000,
    completedAtMs: NOW - 300_000,
    peakContextTokens: 80_000,
    contextLimit: 1_000_000
  })
  assert.equal(selectInitialExecutionNodeId(makeWorkerGraph([lowPeak, noAlertHighPeak])), 'worker:ctx_low')

  const earlier = makeWorker('ctx_early', {
    workerLabel: 'Worker #1',
    status: 'succeeded',
    startedAtMs: NOW - 400_000,
    completedAtMs: NOW - 300_000
  })
  const later = makeWorker('ctx_late', {
    workerLabel: 'Worker #2',
    status: 'succeeded',
    startedAtMs: NOW - 200_000,
    completedAtMs: NOW - 50_000
  })
  assert.equal(selectInitialExecutionNodeId(makeWorkerGraph([earlier, later])), 'worker:ctx_early')

  const handoffOnly = buildExecutionGraph({
    item: makeItem({ linkedDispatches: [] }),
    ownerBot: makeOwner(),
    insights: makeInsights(169, {
      handoffs: [
        {
          id: 'h-only',
          targetBotId: 'bot-exec',
          targetBotName: 'Exec-Bot',
          workerDispatchIds: [],
          workers: []
        }
      ]
    }),
    nowMs: NOW
  })
  assert.equal(selectInitialExecutionNodeId(handoffOnly), 'handoff:h-only')
})

test('execution-graph: tons semânticos (falha/interrompido/alerta) e i18n injetada nos rótulos', () => {
  const failed = makeWorker('ctx_fail', {
    workerLabel: 'Worker #1',
    status: 'failed',
    startedAtMs: NOW - 100_000,
    completedAtMs: NOW - 50_000
  })
  const stopped = makeWorker('ctx_stop', {
    ordinal: 2,
    workerLabel: 'Worker #2',
    status: 'stopped',
    startedAtMs: NOW - 200_000,
    completedAtMs: NOW - 150_000
  })
  const alert = makeWorker('ctx_alert', {
    ordinal: 3,
    workerLabel: 'Worker #3',
    status: 'succeeded',
    startedAtMs: NOW - 300_000,
    completedAtMs: NOW - 250_000,
    peakContextTokens: 500_000,
    contextLimit: 1_000_000
  })
  const graph = buildExecutionGraph({
    item: makeItem({ linkedDispatches: ['ctx_fail', 'ctx_stop', 'ctx_alert'] }),
    ownerBot: makeOwner(),
    insights: makeInsights(169, {
      workers: { total: 3, highContextCount: 1, items: [failed, stopped, alert] }
    }),
    nowMs: NOW,
    localize: (text) => (text === 'Bot principal' ? 'Main bot' : text)
  })
  const root = graph.nodes.find((node) => node.kind === 'root')!
  assert.equal(root.roleTag, 'Main bot')
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  assert.equal(byId.get('worker:ctx_fail')?.tone, 'amber')
  assert.equal(byId.get('worker:ctx_fail')?.statusLabel, 'Falhou')
  assert.equal(byId.get('worker:ctx_stop')?.tone, 'idle')
  assert.equal(byId.get('worker:ctx_stop')?.statusLabel, 'Interrompido')
  assert.equal(byId.get('worker:ctx_alert')?.tone, 'amber')
  assert.equal(byId.get('worker:ctx_alert')?.contextAlert, true)
  assert.equal(byId.get('worker:ctx_alert')?.contextBarPct, 50)
  assertFiniteGraph(graph)
})

test('execution-graph: statusTone de todos os nós usa prefixo st- e conjunto válido', () => {
  const VALID_STATUS_TONES = new Set([
    'st-work',
    'st-done',
    'st-rev',
    'st-wait',
    'st-needs',
    'st-error',
    'st-idle'
  ])
  const rootCases: Array<[TaskFlowItem['status'], string]> = [
    ['needs-you', 'st-needs'],
    ['in-progress', 'st-work'],
    ['reviewing', 'st-rev'],
    ['waiting', 'st-wait'],
    ['blocked', 'st-error'],
    ['done', 'st-done'],
    ['planned', 'st-idle']
  ]
  for (const [status, expected] of rootCases) {
    const graph = buildExecutionGraph({
      item: makeItem({ status, linkedDispatches: [] }),
      ownerBot: makeOwner(),
      insights: makeInsights(169, { handoffs: [{ id: 'h-root', targetBotId: 'bot-exec', targetBotName: 'Exec-Bot' }] }),
      nowMs: NOW
    })
    const root = graph.nodes.find((node) => node.kind === 'root')!
    assert.equal(root.statusTone, expected, `statusTone da raiz para ${status}`)
    for (const node of graph.nodes) {
      assert.ok(node.statusTone.startsWith('st-'), `statusTone sem prefixo st- em ${node.id}`)
      assert.ok(VALID_STATUS_TONES.has(node.statusTone), `statusTone inválido em ${node.id}: ${node.statusTone}`)
    }
  }

  const workers = [
    makeWorker('ctx_run', { status: 'working', inProgress: true }),
    makeWorker('ctx_done', { status: 'succeeded' }),
    makeWorker('ctx_fail', { status: 'failed' }),
    makeWorker('ctx_wait', { status: 'waiting' }),
    makeWorker('ctx_idle', { status: 'unknown-state' })
  ]
  const graph = buildExecutionGraph({
    item: makeItem({
      linkedDispatches: workers.map((worker) => worker.dispatchId),
      timelineNodes: [
        {
          id: 'tn-run',
          kind: 'worker',
          order: 1,
          title: 'Worker em execução',
          subtitle: '',
          badge: 'Executando',
          tone: 'worker',
          dispatchId: 'ctx_run'
        },
        {
          id: 'tn-fail',
          kind: 'failure-branch',
          order: 2,
          title: 'Falha',
          subtitle: '',
          badge: 'Falhou',
          tone: 'failure',
          dispatchId: 'ctx_fail'
        }
      ]
    }),
    ownerBot: makeOwner(),
    insights: makeInsights(169, {
      workers: { total: workers.length, highContextCount: 0, items: workers },
      handoffs: [
        {
          id: 'h-status',
          targetBotId: 'bot-exec',
          targetBotName: 'Exec-Bot',
          workerDispatchIds: workers.map((worker) => worker.dispatchId),
          workers
        }
      ]
    }),
    nowMs: NOW
  })
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  assert.equal(byId.get('handoff:h-status')?.statusTone, 'st-rev')
  assert.equal(byId.get('worker:ctx_run')?.statusTone, 'st-work')
  assert.equal(byId.get('worker:ctx_done')?.statusTone, 'st-done')
  assert.equal(byId.get('worker:ctx_fail')?.statusTone, 'st-error')
  assert.equal(byId.get('worker:ctx_wait')?.statusTone, 'st-wait')
  assert.equal(byId.get('worker:ctx_idle')?.statusTone, 'st-idle')
  for (const node of graph.nodes) {
    assert.ok(node.statusTone.startsWith('st-'), `statusTone sem prefixo st- em ${node.id}`)
    assert.ok(VALID_STATUS_TONES.has(node.statusTone), `statusTone inválido em ${node.id}: ${node.statusTone}`)
  }
})

test('execution-graph Item 172: 2 workers sequenciais com coordenador e sem validador real nunca cria Worker #1 → Worker #2 nem Validador fictício', () => {
  const w1 = makeWorker('ctx_w1', {
    ordinal: 1,
    workerLabel: 'Worker #1',
    status: 'succeeded',
    startedAtMs: NOW - 600_000,
    completedAtMs: NOW - 500_000,
    durationMs: 100_000
  })
  const w2 = makeWorker('ctx_w2', {
    ordinal: 2,
    workerLabel: 'Worker #2',
    status: 'succeeded',
    startedAtMs: NOW - 400_000,
    completedAtMs: NOW - 200_000,
    durationMs: 200_000
  })
  const graph = buildExecutionGraph({
    item: makeItem({
      ownerBotName: 'Team lead',
      linkedDispatches: ['ctx_w1', 'ctx_w2'],
      handoffTargetName: 'Orca-Dev',
      handoffTargetBotId: 'bot-exec'
    }),
    ownerBot: { ...makeOwner(), name: 'Team lead' },
    insights: makeInsights(172, {
      workers: { total: 2, highContextCount: 0, items: [w1, w2] },
      handoffs: [
        {
          id: 'h-seq',
          sessionId: 'chat-seq',
          chatId: 'chat-seq',
          targetBotId: 'bot-exec',
          targetBotName: 'Orca-Dev',
          workerDispatchIds: ['ctx_w1', 'ctx_w2'],
          workers: [w1, w2]
        }
      ]
    }),
    bots: [
      { id: 'bot-owner', name: 'Team lead', folder: 'team-lead' },
      { id: 'bot-exec', name: 'Orca-Dev', folder: 'orca-dev' }
    ],
    nowMs: NOW
  })
  assert.equal(graph.nodes.some((node) => node.kind === 'validator'), false)
  const coordinator = graph.nodes.find((node) => node.kind === 'handoff')!
  const first = graph.nodes.find((node) => node.dispatchId === 'ctx_w1')!
  const second = graph.nodes.find((node) => node.dispatchId === 'ctx_w2')!
  assert.equal(coordinator.label, 'Orca-Dev')
  assert.equal(coordinator.roleTag, 'Coordenador')
  assert.equal(first.label, 'R1 · Worker #1')
  assert.equal(second.label, 'R2 · Worker #2')
  assert.equal(
    graph.edges.some((edge) => edge.from === first.id && edge.to === second.id),
    false
  )
  assert.ok(graph.edges.some((edge) => edge.from === coordinator.id && edge.to === first.id))
  assert.ok(graph.edges.some((edge) => edge.from === coordinator.id && edge.to === second.id))
  assert.equal(
    graph.edges.some((edge) => edge.kind === 'validation'),
    false
  )
  assertFiniteGraph(graph)
})

test('execution-graph Item 172: nomes completos sem truncamento, sem Handoff duplicado e ctx% real no nó delegado', () => {
  const ownerName = 'Team lead'
  const w1 = makeWorker('ctx_w1', {
    ordinal: 1,
    workerLabel: 'Worker #1',
    status: 'succeeded',
    startedAtMs: NOW - 800_000,
    completedAtMs: NOW - 600_000,
    durationMs: 200_000
  })
  const graph = buildExecutionGraph({
    item: makeItem({
      ownerBotName: ownerName,
      linkedDispatches: ['ctx_w1'],
      handoffTargetName: 'Orca-Dev',
      handoffTargetBotId: 'bot-dev',
      usage: {
        timeStatus: 'closed',
        createdAtMs: NOW - 900_000,
        closedAtMs: NOW - 100_000,
        delegatedSessions: [
          {
            sessionId: 'sess-dev',
            messageId: 'msg-dev',
            chatId: 'sess-dev',
            depth: 1,
            createdAtMs: NOW - 700_000,
            targetBotId: 'bot-dev',
            targetBotName: 'Orca-Dev',
            modelContextLimit: 1_000_000,
            workerDispatchIds: ['ctx_w1'],
            tokens: { input: 30_000, output: 2_000, cacheRead: 120_000, cacheWrite: 0, reasoning: 0 },
            rounds: {
              rounds: [
                { atMs: NOW - 690_000, input: 10_000, cacheRead: 20_000, cacheWrite: 0, context: 200_000, output: 500 },
                { atMs: NOW - 680_000, input: 10_000, cacheRead: 40_000, cacheWrite: 0, context: 420_000, output: 500 }
              ],
              total: 4,
              medianContext: 300_000,
              peakContext: 420_000,
              peakRound: 4,
              lastContext: 420_000
            }
          },
          {
            sessionId: 'sess-val',
            messageId: 'msg-val',
            chatId: 'sess-val',
            depth: 2,
            createdAtMs: NOW - 500_000,
            targetBotId: 'bot-val',
            targetBotName: 'Validador-Entregas',
            workerDispatchIds: ['ctx_w1']
          }
        ]
      }
    }),
    ownerBot: { ...makeOwner(), name: ownerName },
    insights: makeInsights(172, {
      workers: { total: 1, highContextCount: 0, items: [w1] },
      handoffs: [
        {
          id: 'h-dev',
          sessionId: 'sess-dev',
          chatId: 'sess-dev',
          targetBotId: 'bot-dev',
          targetBotName: 'Orca-Dev',
          workerDispatchIds: ['ctx_w1'],
          workers: [w1]
        }
      ]
    }),
    bots: [
      { id: 'bot-owner', name: ownerName, folder: 'team-lead' },
      {
        id: 'bot-dev',
        name: 'Orca-Dev',
        folder: 'orca-dev',
        avatar: { kind: 'data', src: 'data:image/png;base64,AAAA' }
      },
      { id: 'bot-val', name: 'Validador-Entregas', folder: 'validador-entregas' }
    ],
    nowMs: NOW
  })
  const root = graph.nodes.find((node) => node.kind === 'root')!
  const coordinator = graph.nodes.find((node) => node.kind === 'handoff')!
  const validator = graph.nodes.find((node) => node.kind === 'validator')!
  assert.equal(root.label, ownerName)
  assert.equal(root.labelText, ownerName)
  assert.equal(coordinator.label, 'Orca-Dev')
  assert.equal(coordinator.labelText, 'Orca-Dev')
  assert.equal(coordinator.roleTag, 'Coordenador')
  assert.equal(coordinator.contextMeasured, true)
  assert.equal(coordinator.contextBarPct, 42)
  assert.equal(coordinator.roundCount, 4)
  assert.ok(coordinator.badge.includes('42%'))
  assert.ok(coordinator.badge.includes('4 rodadas'))
  assert.deepEqual(coordinator.avatar, { kind: 'data', src: 'data:image/png;base64,AAAA' })
  assert.equal(validator.label, 'Validador-Entregas')
  assert.equal(validator.labelText, 'Validador-Entregas')
  assert.ok(validator.roleTag?.includes('Validador'))
  for (const node of graph.nodes) {
    assert.equal(node.label.includes('Handoff →'), false, `rótulo redundante em ${node.id}`)
    assert.equal(node.labelText.includes('Handoff →'), false)
    if (node.label.length <= 32) assert.equal(node.labelText, node.label, `nome truncado em ${node.id}`)
    if (node.kind === 'handoff' || node.kind === 'validator') {
      const handoffOnLine = `${node.labelText} ${node.roleText} ${node.badgeText}`
      assert.equal((handoffOnLine.match(/Handoff/gi) ?? []).length <= 1, true)
    }
  }
  assertFiniteGraph(graph)
})

test('execution-graph Item 172: fluxo R1 → Validador (R1) → R2 → Validador (R2) com arestas fiéis e sem atalho Worker #1 → Worker #2', () => {
  const w1 = makeWorker('ctx_w1', {
    ordinal: 1,
    workerLabel: 'Worker #1',
    status: 'succeeded',
    startedAtMs: NOW - 900_000,
    completedAtMs: NOW - 800_000,
    durationMs: 100_000
  })
  const w2 = makeWorker('ctx_w2', {
    ordinal: 2,
    workerLabel: 'Worker #2',
    status: 'succeeded',
    startedAtMs: NOW - 600_000,
    completedAtMs: NOW - 500_000,
    durationMs: 100_000
  })
  const graph = buildExecutionGraph({
    item: makeItem({
      ownerBotName: 'Team lead',
      linkedDispatches: ['ctx_w1', 'ctx_w2'],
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
            workerDispatchIds: ['ctx_w1', 'ctx_w2']
          },
          {
            sessionId: 'sess-val-r1',
            messageId: 'msg-val-r1',
            chatId: 'sess-val-r1',
            depth: 2,
            createdAtMs: NOW - 780_000,
            targetBotId: 'bot-val',
            targetBotName: 'Validador-Entregas',
            workerDispatchIds: ['ctx_w1']
          },
          {
            sessionId: 'sess-val-r2',
            messageId: 'msg-val-r2',
            chatId: 'sess-val-r2',
            depth: 2,
            createdAtMs: NOW - 480_000,
            targetBotId: 'bot-val',
            targetBotName: 'Validador-Entregas',
            workerDispatchIds: ['ctx_w2']
          }
        ]
      }
    }),
    ownerBot: { ...makeOwner(), name: 'Team lead' },
    insights: makeInsights(172, {
      workers: { total: 2, highContextCount: 0, items: [w1, w2] }
    }),
    bots: [
      { id: 'bot-owner', name: 'Team lead', folder: 'team-lead' },
      { id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev' },
      { id: 'bot-val', name: 'Validador-Entregas', folder: 'validador-entregas' }
    ],
    nowMs: NOW
  })
  const coordinator = graph.nodes.find((node) => node.kind === 'handoff')!
  const first = graph.nodes.find((node) => node.dispatchId === 'ctx_w1')!
  const second = graph.nodes.find((node) => node.dispatchId === 'ctx_w2')!
  const validators = graph.nodes.filter((node) => node.kind === 'validator')
  assert.equal(validators.length, 2)
  assert.ok(validators.some((node) => node.roleTag?.includes('(R1)')))
  assert.ok(validators.some((node) => node.roleTag?.includes('(R2)')))
  const valR1 = validators.find((node) => node.sessionId === 'sess-val-r1')!
  const valR2 = validators.find((node) => node.sessionId === 'sess-val-r2')!
  assert.equal(
    graph.edges.some((edge) => edge.from === first.id && edge.to === second.id),
    false
  )
  assert.ok(graph.edges.some((edge) => edge.from === coordinator.id && edge.to === first.id))
  assert.ok(graph.edges.some((edge) => edge.from === first.id && edge.to === valR1.id))
  assert.ok(graph.edges.some((edge) => edge.from === valR1.id && edge.to === second.id))
  assert.ok(graph.edges.some((edge) => edge.from === second.id && edge.to === valR2.id))
  assert.ok(valR1.row < second.row && second.row < valR2.row)
  assertFiniteGraph(graph)
})

test('execution-graph Item 172: workers paralelos lado a lado convergindo para Validador real', () => {
  const w1 = makeWorker('ctx_p1', {
    ordinal: 1,
    workerLabel: 'Worker #1',
    status: 'succeeded',
    startedAtMs: NOW - 900_000,
    completedAtMs: NOW - 600_000,
    durationMs: 300_000
  })
  const w2 = makeWorker('ctx_p2', {
    ordinal: 2,
    workerLabel: 'Worker #2',
    status: 'succeeded',
    startedAtMs: NOW - 850_000,
    completedAtMs: NOW - 550_000,
    durationMs: 300_000
  })
  const graph = buildExecutionGraph({
    item: makeItem({
      linkedDispatches: ['ctx_p1', 'ctx_p2'],
      usage: {
        timeStatus: 'closed',
        createdAtMs: NOW - 1_000_000,
        closedAtMs: NOW - 300_000,
        delegatedSessions: [
          {
            sessionId: 'sess-dev',
            messageId: 'msg-dev',
            chatId: 'sess-dev',
            depth: 1,
            createdAtMs: NOW - 950_000,
            targetBotId: 'bot-dev',
            targetBotName: 'Orca-Dev',
            workerDispatchIds: ['ctx_p1', 'ctx_p2']
          },
          {
            sessionId: 'sess-val',
            messageId: 'msg-val',
            chatId: 'sess-val',
            depth: 2,
            createdAtMs: NOW - 400_000,
            targetBotId: 'bot-val',
            targetBotName: 'Validador-Entregas',
            workerDispatchIds: ['ctx_p1', 'ctx_p2']
          }
        ]
      }
    }),
    ownerBot: { ...makeOwner(), name: 'Team lead' },
    insights: makeInsights(172, {
      workers: { total: 2, highContextCount: 0, items: [w1, w2] }
    }),
    bots: [
      { id: 'bot-owner', name: 'Team lead', folder: 'team-lead' },
      { id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev' },
      { id: 'bot-val', name: 'Validador-Entregas', folder: 'validador-entregas' }
    ],
    nowMs: NOW
  })
  const coordinator = graph.nodes.find((node) => node.kind === 'handoff')!
  const first = graph.nodes.find((node) => node.dispatchId === 'ctx_p1')!
  const second = graph.nodes.find((node) => node.dispatchId === 'ctx_p2')!
  const validator = graph.nodes.find((node) => node.kind === 'validator')!
  assert.equal(first.row, second.row)
  assert.notEqual(first.x, second.x)
  assert.ok(first.x < second.x)
  assert.equal(validator.roleTag, 'Validador')
  assert.ok(graph.edges.some((edge) => edge.from === coordinator.id && edge.to === first.id))
  assert.ok(graph.edges.some((edge) => edge.from === coordinator.id && edge.to === second.id))
  assert.ok(graph.edges.some((edge) => edge.from === first.id && edge.to === validator.id))
  assert.ok(graph.edges.some((edge) => edge.from === second.id && edge.to === validator.id))
  assert.equal(
    graph.edges.some((edge) => edge.from === first.id && edge.to === second.id),
    false
  )
  assertFiniteGraph(graph)
})

test('execution-graph Item 176: nós worker usam ícone do agente/worker (fallback OpenCode), nunca o avatar da Team lead', () => {
  const teamLeadAvatar = { kind: 'data' as const, src: 'data:image/png;base64,TEAMLEAD' }
  const w1 = makeWorker('ctx_w1', {
    ordinal: 1,
    workerLabel: 'Worker #1',
    startedAtMs: NOW - 900_000,
    completedAtMs: NOW - 800_000
  })
  const w2 = makeWorker('ctx_w2', {
    ordinal: 2,
    workerLabel: 'Worker #2',
    startedAtMs: NOW - 600_000,
    completedAtMs: NOW - 500_000
  })
  const graph = buildExecutionGraph({
    item: makeItem({
      ownerBotName: 'Team lead',
      linkedDispatches: ['ctx_w1', 'ctx_w2'],
      timelineNodes: [
        {
          id: 'worker:ctx_w1',
          kind: 'worker',
          order: 0,
          title: 'Preparar',
          subtitle: 'Preparar · Concluído',
          badge: 'Concluído',
          tone: 'worker',
          agent: 'opencode',
          agentIconSrc: null,
          dispatchId: 'ctx_w1'
        },
        {
          id: 'worker:ctx_w2',
          kind: 'worker',
          order: 1,
          title: 'Finalizar',
          subtitle: 'Finalizar · Concluído',
          badge: 'Concluído',
          tone: 'worker',
          dispatchId: 'ctx_w2'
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
            workerDispatchIds: ['ctx_w1', 'ctx_w2']
          }
        ]
      }
    }),
    ownerBot: {
      id: 'bot-team',
      name: 'Team lead',
      folder: 'team-lead',
      avatar: teamLeadAvatar,
      accentHex: '#ff0000',
      activeWorkers: []
    },
    insights: makeInsights(176, {
      workers: { total: 2, highContextCount: 0, items: [w1, w2] }
    }),
    bots: [
      { id: 'bot-team', name: 'Team lead', folder: 'team-lead', avatar: teamLeadAvatar, accentHex: '#ff0000' },
      { id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev' }
    ],
    nowMs: NOW
  })
  const root = graph.nodes.find((node) => node.kind === 'root')!
  assert.deepEqual(root.avatar, teamLeadAvatar)
  const workers = graph.nodes.filter((node) => node.kind === 'worker')
  assert.equal(workers.length, 2)
  for (const worker of workers) {
    assert.equal(worker.avatar, undefined, `worker ${worker.id} não pode herdar avatar do dono`)
    assert.equal(worker.avatar?.src === teamLeadAvatar.src, false)
    assert.equal(worker.agentIconSrc, 'assets/agent-icons/opencode.png')
  }
  const explicit = workers.find((node) => node.dispatchId === 'ctx_w1')!
  assert.equal(explicit.agent, 'opencode')
  assert.equal(explicit.accentHex, undefined)
  assertFiniteGraph(graph)
})

function activeWorker(
  dispatchId: string,
  state: WorkerExecution['state'],
  currentTool?: string
): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    parentBotId: 'bot-dev',
    parentBotName: 'Orca-Dev',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'deepseek-v4.1-flash',
    host: 'Local',
    workspaceLabel: 'worktree',
    state,
    startedAtMs: NOW - 900_000,
    ...(currentTool ? { currentTool } : {})
  }
}

test('execution-graph Item 178: item aberto renderiza cadeia real Team lead → Orca-Dev → Worker #1 com currentTool e telemetria própria', () => {
  const leadTokens = { input: 10_000, output: 1_000, cacheRead: 80_000, cacheWrite: 0, reasoning: 0 }
  const devTokens = { input: 4_000, output: 500, cacheRead: 30_000, cacheWrite: 0, reasoning: 0 }
  const workerTokens = { input: 8_000, output: 1_000, cacheRead: 50_000, cacheWrite: 0, reasoning: 0 }
  const item = makeItem({
    ownerBotId: 'bot-team',
    ownerBotName: 'Team lead',
    status: 'in-progress',
    chatId: 'chat-team-lead',
    linkedDispatches: ['ctx_w1'],
    usage: {
      timeStatus: 'running',
      createdAtMs: NOW - 3_600_000,
      principal: {
        chatId: 'chat-team-lead',
        tokens: leadTokens,
        modelContextLimit: 1_000_000,
        rounds: {
          rounds: [
            { atMs: NOW - 3_500_000, input: 4_000, cacheRead: 26_000, cacheWrite: 0, context: 60_000, output: 400 },
            { atMs: NOW - 3_400_000, input: 6_000, cacheRead: 54_000, cacheWrite: 0, context: 120_000, output: 600 }
          ],
          total: 14,
          medianContext: 90_000,
          peakContext: 120_000,
          peakRound: 14,
          lastContext: 120_000
        }
      },
      delegatedSessions: [
        {
          sessionId: 'sess-dev',
          messageId: 'msg-dev',
          chatId: 'sess-dev',
          depth: 1,
          createdAtMs: NOW - 3_000_000,
          targetBotId: 'bot-dev',
          targetBotName: 'Orca-Dev',
          modelContextLimit: 1_000_000,
          workerDispatchIds: ['ctx_w1'],
          tokens: devTokens,
          rounds: {
            rounds: [
              { atMs: NOW - 2_900_000, input: 2_000, cacheRead: 18_000, cacheWrite: 0, context: 40_000, output: 200 },
              { atMs: NOW - 2_800_000, input: 2_000, cacheRead: 12_000, cacheWrite: 0, context: 80_000, output: 300 }
            ],
            total: 8,
            medianContext: 50_000,
            peakContext: 80_000,
            peakRound: 8,
            lastContext: 80_000
          }
        }
      ],
      dispatches: {
        ctx_w1: {
          dispatchedAtMs: NOW - 900_000,
          timingStatus: 'running',
          workerState: 'working',
          model: 'deepseek-v4.1-flash',
          tokens: workerTokens,
          modelContextLimit: 1_000_000,
          rounds: {
            rounds: [
              { atMs: NOW - 800_000, input: 4_000, cacheRead: 20_000, cacheWrite: 0, context: 24_000, output: 500 },
              { atMs: NOW - 700_000, input: 4_000, cacheRead: 30_000, cacheWrite: 0, context: 34_000, output: 500 }
            ],
            total: 2,
            medianContext: 29_000,
            peakContext: 34_000,
            peakRound: 2,
            lastContext: 34_000
          }
        }
      }
    }
  })
  const graph = buildExecutionGraph({
    item,
    ownerBot: { ...makeOwner(), id: 'bot-team', name: 'Team lead', activeWorkers: [] },
    insights: makeInsights(178),
    bots: [
      { id: 'bot-team', name: 'Team lead', folder: 'team-lead' },
      {
        id: 'bot-dev',
        name: 'Orca-Dev',
        folder: 'orca-dev',
        activeWorkers: [activeWorker('ctx_w1', 'working', 'Terminal · npx vitest run src/panel/charts.ts')]
      }
    ],
    nowMs: NOW
  })
  const root = graph.nodes.find((node) => node.kind === 'root')!
  const coordinator = graph.nodes.find((node) => node.kind === 'handoff')!
  const workers = graph.nodes.filter((node) => node.kind === 'worker')
  assert.equal(workers.length, 1)
  const worker = workers[0]
  assert.equal(graph.nodes.length, 3)
  assert.equal(root.label, 'Team lead')
  assert.deepEqual(root.tokens, leadTokens)
  assert.equal(root.rounds?.total, 14)
  assert.equal(root.roundCount, 14)
  assert.equal(root.contextBarPct, 12)
  assert.ok(root.badge.includes('12%'))
  assert.ok(root.badge.includes('14 rodadas'))
  assert.equal(coordinator.label, 'Orca-Dev')
  assert.deepEqual(coordinator.tokens, devTokens)
  assert.equal(coordinator.rounds?.total, 8)
  assert.equal(coordinator.roundCount, 8)
  assert.equal(coordinator.contextBarPct, 8)
  assert.ok(coordinator.badge.includes('8%'))
  assert.ok(coordinator.badge.includes('8 rodadas'))
  assert.equal(worker.statusTone, 'st-work')
  assert.equal(worker.currentTool, 'Terminal · npx vitest run src/panel/charts.ts')
  assert.ok(graph.edges.some((edge) => edge.from === root.id && edge.to === coordinator.id))
  assert.ok(graph.edges.some((edge) => edge.from === coordinator.id && edge.to === worker.id))
  assert.equal(
    graph.edges.some((edge) => edge.from === root.id && edge.to === worker.id),
    false,
    'worker nunca recebe seta falsa direto do Team lead quando Orca-Dev coordenou'
  )
  assertFiniteGraph(graph)

  const completedGraph = buildExecutionGraph({
    item: {
      ...item,
      usage: {
        ...item.usage!,
        dispatches: {
          ctx_w1: {
            ...item.usage!.dispatches!.ctx_w1,
            timingStatus: 'completed',
            completedAtMs: NOW - 60_000,
            workerState: 'succeeded'
          }
        }
      }
    },
    ownerBot: { ...makeOwner(), id: 'bot-team', name: 'Team lead', activeWorkers: [] },
    insights: makeInsights(178),
    bots: [
      { id: 'bot-team', name: 'Team lead', folder: 'team-lead' },
      {
        id: 'bot-dev',
        name: 'Orca-Dev',
        folder: 'orca-dev',
        activeWorkers: [activeWorker('ctx_w1', 'succeeded', 'stale tool')]
      }
    ],
    nowMs: NOW
  })
  const completedWorker = completedGraph.nodes.find((node) => node.kind === 'worker')!
  assert.equal(completedWorker.statusTone, 'st-done')
  assert.equal(completedWorker.currentTool, undefined)
})

test('execution-graph Opção 3 edge 1: 0 workers mostra só a Cadeia Macro (sem Gantt vazio) e 1 worker tem trilha simples', () => {
  const principalOnly = buildExecutionGraph({
    item: makeItem({
      linkedDispatches: [],
      chatId: 'chat-main-0001',
      usage: {
        timeStatus: 'running',
        createdAtMs: NOW - 60_000,
        tokensPartial: true,
        principal: {
          chatId: 'chat-main-0001',
          tokens: { input: 1_000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
        }
      }
    }),
    ownerBot: makeOwner(),
    insights: makeInsights(180),
    nowMs: NOW
  })
  assert.equal(principalOnly.macroChain.length, 1)
  assert.equal(principalOnly.macroChain[0].nodeId, 'root')
  assert.equal(principalOnly.macroChain[0].kind, 'root')
  assert.equal(principalOnly.macroChain[0].tone, 'blue')
  assert.equal(principalOnly.gantt.rows.length, 0)
  assert.equal(principalOnly.gantt.rowCount, 0)
  assert.equal(principalOnly.gantt.previousPhases.length, 0)
  assert.equal(principalOnly.gantt.followingPhases.length, 0)
  assert.equal(principalOnly.gantt.axisTicks.length, 0)
  assert.equal(principalOnly.gantt.hasLongPause, false)
  assert.equal(principalOnly.gantt.focusStartMs, null)
  assert.equal(principalOnly.gantt.focusEndMs, null)

  const single = makeWorker('ctx_only', {
    ordinal: 1,
    workerLabel: 'Worker #1',
    startedAtMs: NOW - 300_000,
    completedAtMs: NOW - 240_000,
    durationMs: 60_000,
    status: 'succeeded',
    peakContextTokens: 100_000,
    contextLimit: 1_000_000
  })
  const singleGraph = buildExecutionGraph({
    item: makeItem({
      linkedDispatches: ['ctx_only'],
      usage: {
        timeStatus: 'running',
        createdAtMs: NOW - 600_000,
        dispatches: {
          ctx_only: {
            dispatchedAtMs: NOW - 300_000,
            completedAtMs: NOW - 240_000,
            timingStatus: 'completed',
            workerState: 'succeeded'
          }
        }
      }
    }),
    ownerBot: makeOwner(),
    insights: makeInsights(181, {
      workers: { total: 1, highContextCount: 0, items: [single] }
    }),
    nowMs: NOW
  })
  assert.equal(singleGraph.gantt.rows.length, 1)
  assert.equal(singleGraph.gantt.axisTicks.length, 0)
  assert.equal(singleGraph.gantt.previousPhases.length, 0)
  const row = singleGraph.gantt.rows[0]
  assert.equal(row.nodeId, 'worker:ctx_only')
  assert.equal(row.leftPct, 0)
  assert.equal(row.widthPct, 100)
  assert.equal(row.tone, 'green')
  assert.equal(row.barText, '10%')
  assert.equal(row.durationLabel, '1m0s')
  assertFiniteGraph(singleGraph)
})

test('execution-graph Opção 3 edge 2: pausa longa de 4h43m foca o Gantt na janela principal com 1A ∥ 1B legíveis', () => {
  const day = Date.UTC(2026, 11, 26, 0, 0, 0)
  const brt = (hour: number, minute: number): number => day + (hour + 3) * 3_600_000 + minute * 60_000
  const discovery = makeWorker('ctx_disc', {
    ordinal: 1,
    workerLabel: 'Worker #1',
    cleanTitle: 'Descoberta',
    startedAtMs: brt(8, 27),
    completedAtMs: brt(8, 31),
    durationMs: 4 * 60_000,
    status: 'succeeded'
  })
  const implA = makeWorker('ctx_1a', {
    ordinal: 2,
    workerLabel: 'Worker #2',
    cleanTitle: 'Onda 1A',
    startedAtMs: brt(13, 14),
    completedAtMs: brt(13, 17),
    durationMs: 3 * 60_000,
    status: 'succeeded',
    peakContextTokens: 110_000,
    contextLimit: 1_000_000
  })
  const implB = makeWorker('ctx_1b', {
    ordinal: 3,
    workerLabel: 'Worker #3',
    cleanTitle: 'Onda 1B',
    startedAtMs: brt(13, 14),
    completedAtMs: brt(13, 30),
    durationMs: 16 * 60_000,
    status: 'succeeded',
    peakContextTokens: 620_000,
    contextLimit: 1_000_000,
    contextAlert: true
  })
  const graph = buildExecutionGraph({
    item: makeItem({
      linkedDispatches: ['ctx_disc', 'ctx_1a', 'ctx_1b'],
      usage: {
        timeStatus: 'closed',
        createdAtMs: brt(8, 20),
        closedAtMs: brt(14, 0)
      }
    }),
    ownerBot: makeOwner(),
    insights: makeInsights(182, {
      workers: { total: 3, highContextCount: 1, items: [discovery, implA, implB] }
    }),
    nowMs: brt(15, 0)
  })
  const gantt = graph.gantt
  assert.equal(gantt.hasLongPause, true)
  assert.equal(gantt.gapMs, 4 * 3_600_000 + 43 * 60_000)
  assert.equal(gantt.gapLabel, '4h43m')
  assert.equal(gantt.previousPhases.length, 1)
  assert.equal(gantt.previousPhases[0].nodeId, 'worker:ctx_disc')
  assert.equal(gantt.previousPhases[0].durationLabel, '4m')
  assert.equal(gantt.rows.length, 2)
  assert.deepEqual(
    gantt.rows.map((row) => row.nodeId),
    ['worker:ctx_1a', 'worker:ctx_1b']
  )
  const [rowA, rowB] = gantt.rows
  assert.equal(rowA.leftPct, rowB.leftPct, 'workers paralelos começam no mesmo left%')
  assert.equal(rowA.leftPct, 0)
  assert.equal(rowA.widthPct, 18.75)
  assert.equal(rowB.widthPct, 100)
  assert.ok(rowA.widthPct > 10, 'barra curta continua legível')
  assert.equal(rowA.tone, 'green')
  assert.equal(rowB.tone, 'amber')
  assert.equal(rowA.barText, '11%')
  assert.equal(rowB.barText, '62%')
  assert.equal(gantt.axisTicks[0].label, '13:14')
  assert.equal(gantt.axisTicks[gantt.axisTicks.length - 1].label, '13:30')
  assert.ok(gantt.windowLabel.includes('13:14'))
  assert.ok(gantt.windowLabel.includes('13:30'))
  assert.ok(gantt.windowLabel.includes('BRT'))
  assertFiniteGraph(graph)
})

test('execution-graph Item 181: Gantt multi-ondas expõe shortLabel/fullTitle/status único e métricas limpas', () => {
  const day = Date.UTC(2026, 11, 26, 0, 0, 0)
  const brt = (hour: number, minute: number, second = 0): number =>
    day + (hour + 3) * 3_600_000 + minute * 60_000 + second * 1_000
  const titleByDispatch: Record<string, string> = {
    ctx_1: 'Item 180 Onda 1A',
    ctx_2: 'Item 180 Frente B',
    ctx_3: 'Frente C',
    ctx_4: 'Estágio 2',
    ctx_5: 'Scout',
    ctx_6: 'Validador',
    ctx_7: 'Micro-fix'
  }
  const workers = Object.keys(titleByDispatch).map((dispatchId, index) => {
    const ordinal = index + 1
    const startedAtMs = index === 0 ? brt(14, 56) : brt(15, index)
    const running = dispatchId === 'ctx_2'
    return makeWorker(dispatchId, {
      ordinal,
      workerLabel: `Worker #${ordinal}`,
      title: titleByDispatch[dispatchId],
      cleanTitle: titleByDispatch[dispatchId],
      startedAtMs,
      ...(running ? {} : { completedAtMs: startedAtMs + (dispatchId === 'ctx_1' ? 21 * 60_000 + 31_000 : dispatchId === 'ctx_6' ? 3 * 60_000 : 60_000) }),
      ...(running ? {} : { durationMs: dispatchId === 'ctx_1' ? 21 * 60_000 + 31_000 : dispatchId === 'ctx_6' ? 3 * 60_000 : 60_000 }),
      status: running ? 'working' : 'succeeded',
      ...(running ? { inProgress: true } : {}),
      ...(dispatchId === 'ctx_1'
        ? { peakContextTokens: 664_700, contextLimit: 1_000_000 }
        : dispatchId === 'ctx_6'
          ? { peakContextTokens: 100_000, contextLimit: 1_000_000 }
          : {})
    })
  })
  const graph = buildExecutionGraph({
    item: makeItem({
      number: 180,
      linkedDispatches: workers.map((worker) => worker.dispatchId),
      usage: {
        timeStatus: 'running',
        createdAtMs: brt(14, 50),
        dispatches: {
          ctx_1: {
            dispatchedAtMs: brt(14, 56),
            completedAtMs: brt(15, 17, 31),
            timingStatus: 'completed',
            workerState: 'succeeded',
            tokens: { input: 1_000, output: 500, cacheRead: 99_000, cacheWrite: 0, reasoning: 0 },
            rounds: {
              rounds: [
                { atMs: brt(15, 17), input: 1_000, cacheRead: 99_000, cacheWrite: 0, context: 664_700, output: 500 }
              ],
              total: 160,
              medianContext: 400_000,
              peakContext: 664_700,
              peakRound: 160,
              lastContext: 600_000
            }
          },
          ctx_2: {
            dispatchedAtMs: brt(15, 1),
            timingStatus: 'running',
            workerState: 'working'
          }
        }
      }
    }),
    ownerBot: makeOwner(),
    insights: makeInsights(180, {
      workers: { total: workers.length, highContextCount: 1, items: workers }
    }),
    nowMs: brt(15, 20)
  })
  assert.equal(EXEC_GANTT_MIN_CTX_LABEL_PCT, 14)
  const rows = new Map(graph.gantt.rows.map((row) => [row.nodeId, row]))
  const row1 = rows.get('worker:ctx_1')
  const row2 = rows.get('worker:ctx_2')
  const row6 = rows.get('worker:ctx_6')
  const row7 = rows.get('worker:ctx_7')
  assert.ok(row1)
  assert.ok(row2)
  assert.ok(row6)
  assert.ok(row7)
  assert.equal(row1?.shortLabel, 'R1 · Onda 1A')
  assert.equal(row1?.fullTitle, 'Onda 1A')
  assert.equal(row2?.shortLabel, 'R2 · Frente B')
  assert.equal(row2?.fullTitle, 'Frente B')
  assert.equal(row7?.shortLabel, 'R7 · Micro-fix')
  assert.equal(row7?.fullTitle, 'Micro-fix')
  assert.equal(row1?.statusLabel, 'Concluído')
  assert.equal(row1?.statusTone, 'ok')
  assert.equal(row2?.statusLabel, 'Executando')
  assert.equal(row2?.statusTone, 'run')
  assert.equal(row1?.timeWindowLabel, '14:56 → 15:17 BRT')
  assert.equal(row2?.timeWindowLabel, '15:01 → agora')
  assert.equal(row1?.roundsLabel, '160 rodadas')
  assert.equal(row1?.peakPct, 66.47)
  assert.equal(row1?.peakTokensLabel, '664,7k')
  assert.equal(row1?.cacheHitPct, 99)
  assert.equal((row1?.title.match(/Concluído/g) ?? []).length, 1)
  assert.equal((row1?.ariaLabel.match(/Concluído/g) ?? []).length, 1)
  assert.equal(row1?.title.includes('Concluído · Concluído'), false)
  assert.equal(row6?.barText, '')
  assert.equal(row7?.barText, '')

  const emptyTitleGraph = buildExecutionGraph({
    item: makeItem({ number: 180, linkedDispatches: ['ctx_only'] }),
    ownerBot: makeOwner(),
    insights: makeInsights(180, {
      workers: {
        total: 1,
        highContextCount: 0,
        items: [
          makeWorker('ctx_only', {
            ordinal: 1,
            workerLabel: 'Worker #1',
            title: '',
            cleanTitle: '',
            startedAtMs: brt(15, 0),
            completedAtMs: brt(15, 1),
            durationMs: 60_000,
            status: 'succeeded'
          })
        ]
      }
    }),
    nowMs: brt(15, 2)
  })
  assert.equal(emptyTitleGraph.gantt.rows[0]?.shortLabel, 'R1 · Worker #1')
})

test('execution-graph Item 182: limiar único de alerta (>=50% ou cache miss real) alinha Gantt e Inspetor', () => {
  const cases: Array<{
    id: string
    peak: number
    miss?: boolean
    insightAlert?: boolean
    tone: 'green' | 'amber'
    alert: boolean
  }> = [
    { id: 'ctx_35', peak: 350_000, insightAlert: true, tone: 'green', alert: false },
    { id: 'ctx_49', peak: 490_000, insightAlert: true, tone: 'green', alert: false },
    { id: 'ctx_50', peak: 500_000, tone: 'amber', alert: true },
    { id: 'ctx_62', peak: 620_000, tone: 'amber', alert: true },
    { id: 'ctx_30_miss', peak: 300_000, miss: true, tone: 'amber', alert: true }
  ]
  for (const entry of cases) {
    const worker = makeWorker(entry.id, {
      workerLabel: 'Worker #1',
      startedAtMs: NOW - 200_000,
      completedAtMs: NOW - 100_000,
      durationMs: 100_000,
      peakContextTokens: entry.peak,
      contextLimit: 1_000_000,
      contextAlert: entry.insightAlert === true
    })
    const graph = buildExecutionGraph({
      item: makeItem({
        number: 182,
        linkedDispatches: [entry.id],
        usage: {
          timeStatus: 'closed',
          createdAtMs: NOW - 300_000,
          closedAtMs: NOW - 60_000,
          dispatches: {
            [entry.id]: {
              dispatchedAtMs: NOW - 200_000,
              completedAtMs: NOW - 100_000,
              timingStatus: 'completed',
              workerState: 'succeeded',
              modelContextLimit: 1_000_000,
              rounds: {
                rounds: [
                  {
                    atMs: NOW - 150_000,
                    input: 1_000,
                    cacheRead: 99_000,
                    cacheWrite: 0,
                    context: entry.peak,
                    output: 100,
                    ...(entry.miss ? { cacheMiss: true } : {})
                  }
                ],
                total: 1,
                medianContext: entry.peak,
                peakContext: entry.peak,
                peakRound: 1,
                lastContext: entry.peak,
                missCount: entry.miss ? 1 : 0
              }
            }
          }
        }
      }),
      ownerBot: makeOwner(),
      insights: makeInsights(182, {
        workers: {
          total: 1,
          highContextCount: entry.insightAlert ? 1 : 0,
          items: [worker]
        }
      }),
      nowMs: NOW
    })
    const node = graph.nodes.find((candidate) => candidate.id === `worker:${entry.id}`)
    assert.ok(node, `nó do worker ${entry.id} ausente`)
    assert.equal(node.tone, entry.tone, `${entry.id}: tom do nó`)
    assert.equal(node.contextAlert, entry.alert, `${entry.id}: contextAlert do nó`)
    const row = graph.gantt.rows.find((candidate) => candidate.nodeId === `worker:${entry.id}`)
    assert.ok(row, `linha do Gantt ${entry.id} ausente`)
    assert.equal(row.tone, entry.tone, `${entry.id}: tom da barra do Gantt`)
    assert.equal(row.contextAlert, entry.alert, `${entry.id}: alerta da barra do Gantt`)
  }
})

test('execution-graph Item 183: handoff resolve bot real via sessionBots, título sem Item N duplicado, pílula roxa, cache e janela unificados', () => {
  const day = Date.UTC(2026, 11, 26, 0, 0, 0)
  const brt = (hour: number, minute: number, second = 0): number =>
    day + (hour + 3) * 3_600_000 + minute * 60_000 + second * 1_000
  const sessionId = 'sess-handoff-183'
  const worker = makeWorker('ctx_h183', {
    ordinal: 1,
    workerLabel: 'Worker #1',
    title: 'Item 182 Frente A: executar entrega',
    cleanTitle: 'Item 182 Frente A: executar entrega',
    startedAtMs: brt(19, 5),
    completedAtMs: brt(19, 9),
    durationMs: 4 * 60_000,
    peakContextTokens: 100_000,
    contextLimit: 1_000_000
  })
  const item = makeItem({
    number: 182,
    title: 'Item 182 — Micro-fix Handoff no Gantt',
    linkedDispatches: ['ctx_h183'],
    usage: {
      timeStatus: 'closed',
      createdAtMs: brt(18, 50),
      closedAtMs: brt(19, 10),
      delegatedSessions: [
        {
          sessionId,
          messageId: 'msg-h183',
          chatId: sessionId,
          subject: 'Item 182 — Validar handoff do Gantt',
          createdAtMs: brt(18, 58),
          tokens: { input: 22_000, output: 500, cacheRead: 78_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: brt(18, 59), input: 22_000, cacheRead: 78_000, cacheWrite: 0, context: 100_000, output: 500 },
              { atMs: brt(19, 0), input: 0, cacheRead: 0, cacheWrite: 0, context: 100_000, output: 0 }
            ],
            total: 4,
            medianContext: 100_000,
            peakContext: 100_000,
            peakRound: 4,
            lastContext: 100_000
          },
          workerDispatchIds: []
        }
      ],
      dispatches: {
        ctx_h183: {
          dispatchedAtMs: brt(19, 5),
          completedAtMs: brt(19, 9),
          timingStatus: 'completed',
          workerState: 'succeeded',
          modelContextLimit: 1_000_000,
          tokens: { input: 1_000, output: 500, cacheRead: 99_000, cacheWrite: 0, reasoning: 0 },
          rounds: {
            rounds: [
              { atMs: brt(19, 8), input: 1_000, cacheRead: 99_000, cacheWrite: 0, context: 100_000, output: 500 }
            ],
            total: 2,
            medianContext: 100_000,
            peakContext: 100_000,
            peakRound: 2,
            lastContext: 100_000
          }
        }
      }
    }
  })
  const graph = buildExecutionGraph({
    item,
    ownerBot: makeOwner(),
    insights: makeInsights(182, {
      handoffs: [
        {
          id: 'h183',
          sessionId,
          chatId: sessionId,
          messageId: 'msg-h183',
          subject: 'Item 182 — Validar handoff do Gantt',
          workerDispatchIds: []
        }
      ],
      workers: { total: 1, highContextCount: 0, items: [worker] }
    }),
    bots: [
      {
        id: 'bot-dev',
        name: 'Orca-Dev',
        folder: 'orca-dev',
        hostId: 'local',
        avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
        accentHex: '#0284c7'
      }
    ],
    sessionBots: {
      [`orca_session_id:${sessionId}`]: { botId: 'bot-dev', botName: 'Orca-Dev' }
    },
    nowMs: brt(19, 12)
  })

  const handoff = graph.nodes.find((node) => node.kind === 'handoff')
  assert.ok(handoff, 'nó de handoff ausente')
  assert.equal(handoff.label, 'Orca-Dev')
  assert.equal(handoff.botId, 'bot-dev')
  assert.equal(handoff.botName, 'Orca-Dev')
  assert.equal(handoff.avatar?.src, 'assets/bot-mascots/D1.svg')
  assert.equal(selectInitialExecutionNodeId(graph), handoff.id)

  const row = graph.gantt.rows.find((candidate) => candidate.nodeId === handoff.id)
  assert.ok(row, 'linha de handoff no Gantt ausente')
  assert.equal(graph.gantt.rows[0]?.nodeId, handoff.id)
  assert.equal(row.shortLabel, 'Orca-Dev')
  assert.equal(row.fullTitle, 'Validar handoff do Gantt')
  assert.equal(row.fullTitle.includes('Item 182'), false)
  assert.equal(row.tone, 'purple')
  assert.equal(row.statusTone, 'handoff')
  assert.equal(row.cacheHitPct, 78)
  assert.equal(row.cacheHitTone, 'warn')
  assert.equal(row.startedAtMs, brt(18, 58))
  assert.equal(row.endedAtMs, brt(19, 0))
  assert.equal(row.timeWindowLabel, '18:58 → 19:00 BRT')
  assert.equal(handoff.windowStartedAtMs, row.startedAtMs)
  assert.equal(handoff.windowEndedAtMs, row.endedAtMs)

  const chip = graph.macroChain.find((entry) => entry.nodeId === handoff.id)
  assert.ok(chip, 'chip do handoff ausente na Cadeia Macro')
  assert.equal(chip.label, 'Orca-Dev')
  assert.equal(chip.botName, 'Orca-Dev')
  assert.equal(chip.avatar?.src, 'assets/bot-mascots/D1.svg')
  assert.equal(chip.tone, 'purple')
})
test('execution-graph Item 185: pico de contexto unificado usa série de rodadas e mesmo texto no Gantt e no Inspetor', () => {
  const worker = makeWorker('ctx_185', {
    ordinal: 1,
    workerLabel: 'Worker #1',
    title: 'Onda 3',
    cleanTitle: 'Onda 3',
    startedAtMs: NOW - 300_000,
    completedAtMs: NOW - 60_000,
    durationMs: 240_000,
    peakContextTokens: 380_900,
    contextLimit: 1_000_000
  })
  const graph = buildExecutionGraph({
    item: makeItem({
      number: 185,
      linkedDispatches: ['ctx_185'],
      usage: {
        timeStatus: 'closed',
        createdAtMs: NOW - 400_000,
        closedAtMs: NOW - 40_000,
        dispatches: {
          ctx_185: {
            dispatchedAtMs: NOW - 300_000,
            completedAtMs: NOW - 60_000,
            timingStatus: 'completed',
            workerState: 'succeeded',
            modelContextLimit: 1_000_000,
            rounds: {
              rounds: [
                { atMs: NOW - 100_000, input: 1_000, cacheRead: 379_700, cacheWrite: 0, context: 380_700, output: 200 }
              ],
              total: 3,
              medianContext: 300_000,
              peakContext: 380_700,
              peakRound: 3,
              lastContext: 380_700
            }
          }
        }
      }
    }),
    ownerBot: makeOwner(),
    insights: makeInsights(185, {
      workers: { total: 1, highContextCount: 1, items: [worker] }
    }),
    nowMs: NOW
  })
  const node = graph.nodes.find((candidate) => candidate.id === 'worker:ctx_185')
  assert.ok(node)
  const row = graph.gantt.rows.find((candidate) => candidate.nodeId === 'worker:ctx_185')
  assert.ok(row)
  assert.equal(executionNodePeakSeries(node!)?.peakContext, 380_700)
  assert.equal(executionNodePeakContextTokens(node!), 380_700)
  assert.equal(node!.peakContextTokens, 380_700)
  assert.equal(node!.peakPct, 38.07)
  const unified = resolveExecutionNodePeakContext(node!)
  const inspector = formatExecutionPeakContext(node!.usage?.rounds?.peakContext, node!.contextLimit)
  assert.equal(unified?.tokensText, '380,7k')
  assert.equal(unified?.tokensText, row?.peakTokensLabel)
  assert.equal(unified?.tokensText, inspector?.tokensText)
  assert.equal(unified?.pctText, '38%')
  assert.equal(unified?.pctText, row?.peakPctLabel)
  assert.equal(unified?.pctText, inspector?.pctText)
  assert.equal(row?.peakPct, 38.07)

  const fallback = formatExecutionPeakContext(380_900, 1_000_000)
  assert.equal(fallback?.tokensText, '380,9k')
  assert.equal(fallback?.pctText, '38%')
  const capped = formatExecutionPeakContext(1_000_000, 1_000_000)
  assert.equal(capped?.tokensText, '1M')
  assert.equal(capped?.pctText, '100%')
})
