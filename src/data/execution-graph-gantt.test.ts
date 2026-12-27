import { assert, test } from 'orca/testing'
import {
  buildExecutionGraph,
  executionNodePeakContextTokens,
  executionNodePeakSeries,
  EXEC_GANTT_MIN_CTX_LABEL_PCT,
  EXEC_GRAPH_WIDTH,
  formatExecutionPeakContext,
  resolveExecutionNodePeakContext,
  selectInitialExecutionNodeId,
  type ExecutionGraph
} from './execution-graph'
import type { ItemInsightWorker, ItemInsights, TaskFlowItem } from '../types'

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
