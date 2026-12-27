import { assert, test } from 'orca/testing'
import {
  buildExecutionGraph,
  EXEC_GRAPH_WIDTH,
  selectInitialExecutionNodeId,
  type ExecutionGraph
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
  assert.equal(first.label, 'W1 · Worker #1')
  assert.equal(second.label, 'W2 · Worker #2')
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
  assert.ok(validators.some((node) => node.roleTag?.includes('(W1)')))
  assert.ok(validators.some((node) => node.roleTag?.includes('(W2)')))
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
