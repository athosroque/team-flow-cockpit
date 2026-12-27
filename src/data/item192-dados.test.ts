import { rmSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import type { ItemInsightWorker, ItemInsights, RawItem, TaskFlowItem } from '../types'
import { normalizeDoneHistoryItems } from './done-history'
import { buildExecutionGraph } from './execution-graph'
import { extractPrInfo } from './graph-builder/items-flow'
import { consolidateLongReads } from './item-insights-parser'
import { readItemInsights } from './item-insights-reader'
import { rehydrateCompactSnapshot } from './snapshot-codec'
import {
  T,
  createFixture,
  insertBotRecord,
  insertContext,
  insertDelegation,
  insertDomainRecord,
  insertEvent,
  insertFacts,
  insertItem,
  insertLink,
  insertMessage,
  insertSessionTaskChecklist,
  insertTask
} from './item-insights-reader-test-helpers'

function makeItem(overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return {
    number: 192,
    title: 'Item 192',
    ownerBotId: 'bot-team-lead',
    ownerBotName: 'Team lead',
    currentStage: 'autor',
    nextStepLabel: 'Validar',
    status: 'in-progress',
    progressPct: 50,
    linkedDispatches: [],
    updatedAtMs: T(10, 30, 0),
    createdAtMs: T(10, 0, 0),
    ...overrides
  }
}

function makeWorker(
  dispatchId: string,
  overrides: Partial<ItemInsightWorker> = {}
): ItemInsightWorker {
  return {
    dispatchId,
    workerLabel: 'W1',
    title: 'Tarefa',
    cleanTitle: 'Tarefa',
    status: 'succeeded',
    contextAlert: false,
    source: 'item-link',
    ...overrides
  }
}

function makeInsights(overrides: Partial<ItemInsights> = {}): ItemInsights {
  return {
    itemNumber: 192,
    found: true,
    generatedAtMs: T(11, 0, 0),
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: { found: false, sourceEventIds: [], scout: 'unknown', stages: [] },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: { buckets: [], overlapsResolvedByUnion: false },
    ...overrides
  }
}

test('Item 192 resolvedPr: item concluído sem links[].pr resolve PR #87 mergeado em closeNote/comentário sem falso positivo para #87 solto', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    insertItem(fx, {
      uid: 'uid-192-pr',
      number: 192,
      title: 'Entrega final',
      description: 'Repositório acme/demo-app',
      status: 'done',
      createdAtMs: T(10, 0, 0),
      closedAtMs: T(11, 0, 0),
      updatedAtMs: T(11, 0, 0),
      lastActivityAtMs: T(11, 0, 0),
      closeNote: 'PR #87 mergeado via squash merge'
    })
    const result = await readItemInsights(
      { itemNumber: 192 },
      { paths: fx.paths, nowMs: T(12, 0, 0), bots: [] }
    )
    assert.equal(result.found, true)
    assert.equal(result.resolvedPr?.url, 'https://github.com/acme/demo-app/pull/87')
    assert.equal(result.resolvedPr?.number, 87)
    assert.equal(result.resolvedPr?.state, 'merged')
    assert.equal(result.resolvedPr?.ref, 'acme/demo-app#87')

    insertItem(fx, {
      uid: 'uid-193-pr',
      number: 193,
      title: 'Entrega por comentário',
      description: 'Repo: acme/demo-app',
      status: 'done',
      createdAtMs: T(10, 0, 0),
      closedAtMs: T(11, 0, 0),
      updatedAtMs: T(11, 0, 0),
      lastActivityAtMs: T(11, 0, 0)
    })
    insertEvent(fx, {
      id: 1921,
      uid: 'uid-193-pr',
      kind: 'commented',
      data: { text: 'PR #88 fechado sem merge' },
      createdAtMs: T(10, 55, 0)
    })
    const commentResult = await readItemInsights(
      { itemNumber: 193 },
      { paths: fx.paths, nowMs: T(12, 0, 0), bots: [] }
    )
    assert.equal(commentResult.resolvedPr?.url, 'https://github.com/acme/demo-app/pull/88')
    assert.equal(commentResult.resolvedPr?.number, 88)
    assert.equal(commentResult.resolvedPr?.state, 'closed')
    assert.equal(commentResult.resolvedPr?.source, 'comment')

    insertItem(fx, {
      uid: 'uid-194-pr',
      number: 194,
      title: 'Sem contexto de PR',
      description: 'Comentário #87 solto, sem contexto de PR ou GitHub',
      status: 'done',
      createdAtMs: T(10, 0, 0),
      closedAtMs: T(11, 0, 0),
      updatedAtMs: T(11, 0, 0),
      lastActivityAtMs: T(11, 0, 0)
    })
    const noPrResult = await readItemInsights(
      { itemNumber: 194 },
      { paths: fx.paths, nowMs: T(12, 0, 0), bots: [] }
    )
    assert.equal(noPrResult.resolvedPr, undefined)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 192 resolvedPr: fallback em done-history e graph-builder quando o link formal não tem PR', () => {
  const items = normalizeDoneHistoryItems(
    {
      'bot-lead': [
        {
          number: 192,
          title: 'Entrega final',
          status: 'done',
          updatedAt: 2_000_000_000_000,
          closeNote: 'PR #87 mergeado',
          links: [{ kind: 'issue', url: 'https://github.com/acme/demo-app/issues/5' }]
        } as unknown as RawItem
      ]
    },
    []
  )
  const done = items[0]
  assert.equal(done?.linkedPrUrl, 'https://github.com/acme/demo-app/pull/87')
  assert.equal(done?.linkedPrNumber, 87)
  assert.equal(done?.linkedPrState, 'merged')
  assert.equal(done?.linkedPrRef, 'acme/demo-app#87')

  const raw = {
    number: 192,
    title: 'Entrega final',
    status: 'done',
    description: 'Repositório acme/demo-app',
    wait: { text: 'PR #87 mergeado' }
  } as unknown as RawItem
  const info = extractPrInfo(raw)
  assert.equal(info?.url, 'https://github.com/acme/demo-app/pull/87')
  assert.equal(info?.number, 87)
  assert.equal(info?.state, 'merged')
  assert.equal(info?.ref, 'acme/demo-app#87')
  assert.equal(
    extractPrInfo({
      number: 193,
      title: 'Sem PR',
      status: 'done',
      description: 'Comentário #87 sem contexto'
    } as RawItem),
    undefined
  )
})

test('Item 192 longReads: consolida mesmo arquivo entre worktrees/ondas com barras, drive e caminho relativo', () => {
  const consolidated = consolidateLongReads(
    [
      {
        sessionId: 's1',
        dispatchId: 'ctx_w1',
        path: 'C:\\work\\wt-1\\src\\data\\shared.ts',
        outputBytes: 32 * 1024,
        truncated50k: false
      },
      {
        sessionId: 's2',
        dispatchId: 'ctx_w2',
        path: 'c:/work/wt-2/src/data/shared.ts',
        outputBytes: 46 * 1024,
        truncated50k: true
      }
    ],
    {
      sourceOf: (entry) => (entry.dispatchId === 'ctx_w1' ? 'W1' : 'W2')
    }
  )
  assert.equal(consolidated.length, 1)
  assert.equal(consolidated[0]?.count, 2)
  assert.equal(consolidated[0]?.outputBytes, 46 * 1024)
  assert.equal(consolidated[0]?.truncated50k, true)
  assert.deepEqual(consolidated[0]?.sources, ['W1', 'W2'])

  const relative = consolidateLongReads(
    [
      {
        sessionId: 's1',
        dispatchId: 'ctx_w1',
        path: 'src/data/shared.ts',
        outputBytes: 33 * 1024,
        truncated50k: false
      },
      {
        sessionId: 's2',
        dispatchId: 'ctx_w2',
        path: 'C:\\Repo\\src\\data\\shared.ts',
        outputBytes: 35 * 1024,
        truncated50k: false
      }
    ],
    { sourceOf: (entry) => (entry.dispatchId === 'ctx_w1' ? 'W1' : 'W2') }
  )
  assert.equal(relative.length, 1)
  assert.equal(relative[0]?.count, 2)
  assert.equal(relative[0]?.outputBytes, 35 * 1024)
  assert.deepEqual(relative[0]?.sources, ['W1', 'W2'])
})

test('Item 192 edge 3: 2 workers paralelos + validador posterior; esforço, onda, participantes, grafo e Gantt até closedAtMs', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    const ownerSession = '11111111-1920-4111-8111-111111111111'
    const devSession = '22222222-1920-4222-8222-222222222222'
    const valSession = '33333333-1920-4333-8333-333333333333'
    const w1Session = '44444444-1920-4444-8444-444444444444'
    const w2Session = '55555555-1920-4555-8555-555555555555'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team lead' })
    insertBotRecord(fx, { folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev' })
    insertBotRecord(fx, {
      folder: 'validador-entregas',
      id: 'bot-val',
      name: 'Validador-Entregas'
    })
    insertItem(fx, {
      uid: 'uid-192-edge3',
      number: 192,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Onda paralela + validação',
      status: 'done',
      createdAtMs: T(10, 0, 0),
      closedAtMs: T(10, 30, 0),
      updatedAtMs: T(10, 30, 0),
      lastActivityAtMs: T(10, 30, 0)
    })
    insertLink(fx, 'uid-192-edge3', 'file', 'file:msg_handoff192')
    insertMessage(fx, {
      id: 'msg_handoff192',
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Delegar execução — Item #192',
      type: 'handoff',
      createdAtMs: T(10, 5, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: devSession,
      messageId: 'msg_handoff192',
      lastAtMs: T(10, 5, 0)
    })
    insertDomainRecord(fx, devSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\orca-dev' }
    })
    insertDomainRecord(fx, valSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\validador-entregas' }
    })
    insertTask(fx, { id: 'task_w192a', title: 'Onda 1A: Entrega A' })
    insertTask(fx, { id: 'task_w192b', title: 'Onda 1B: Entrega B' })
    insertContext(fx, {
      id: 'ctx_w192a',
      taskId: 'task_w192a',
      sessionId: w1Session,
      creatorSessionId: devSession,
      status: 'completed',
      dispatchedAtMs: T(10, 10, 0),
      completedAtMs: T(10, 20, 0),
      originRef: 'bot-item:uid-192-edge3'
    })
    insertContext(fx, {
      id: 'ctx_w192b',
      taskId: 'task_w192b',
      sessionId: w2Session,
      creatorSessionId: devSession,
      status: 'completed',
      dispatchedAtMs: T(10, 10, 0),
      completedAtMs: T(10, 20, 0),
      originRef: 'bot-item:uid-192-edge3'
    })
    insertFacts(fx, 'ctx_w192a', 'opencode-go/deepseek-v4.1-flash#high')
    insertFacts(fx, 'ctx_w192b', 'opencode-go/deepseek-v4.1-flash#high')
    insertMessage(fx, {
      id: 'msg_val192',
      from: `orca_session_id:${devSession}`,
      to: `orca_session_id:${valSession}`,
      subject: 'Validar entrega — Item #192',
      body: 'Item #192 pronto para revisão.',
      type: 'handoff',
      createdAtMs: T(10, 25, 0)
    })
    insertDelegation(fx, {
      source: devSession,
      target: valSession,
      messageId: 'msg_val192',
      lastAtMs: T(10, 25, 0)
    })
    insertMessage(fx, {
      id: 'msg_val192_r',
      from: `orca_session_id:${valSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Re: Validar entrega — Item #192',
      body: 'Ok',
      type: 'status',
      replyTo: 'msg_val192',
      threadId: 'msg_val192',
      createdAtMs: T(10, 30, 0)
    })

    const result = await readItemInsights(
      { itemNumber: 192 },
      { paths: fx.paths, nowMs: T(11, 0, 0), homedir: fx.dir }
    )
    assert.equal(result.found, true)
    assert.equal(result.time.workersEffortMs, 20 * 60_000)
    assert.equal(result.time.workersCompletedMs, 10 * 60_000)
    assert.equal(result.triage.detectedWavesCount, 1)
    assert.equal(result.triage.detectedWorkersCount, 2)
    assert.deepEqual(
      result.participants?.map((participant) => participant.name),
      ['Team lead', 'Orca-Dev', 'Validador-Entregas']
    )
    const devHandoff = result.handoffs?.find((handoff) => handoff.sessionId === devSession)
    assert.equal(devHandoff?.role, 'handoff')
    assert.deepEqual(devHandoff?.workerDispatchIds.slice().sort(), ['ctx_w192a', 'ctx_w192b'])
    const valHandoff = result.handoffs?.find((handoff) => handoff.sessionId === valSession)
    assert.equal(valHandoff?.role, 'validator')
    assert.equal(valHandoff?.createdAtMs, T(10, 25, 0))
    assert.equal(valHandoff?.completedAtMs, T(10, 30, 0))

    const bots = [
      {
        id: 'bot-team-lead',
        name: 'Team lead',
        folder: 'team-lead',
        hostId: 'local',
        activeWorkers: []
      },
      { id: 'bot-dev', name: 'Orca-Dev', folder: 'orca-dev', hostId: 'local' },
      { id: 'bot-val', name: 'Validador-Entregas', folder: 'validador-entregas', hostId: 'local' }
    ]
    const item = makeItem({
      number: 192,
      title: 'Onda paralela + validação',
      ownerBotId: 'bot-team-lead',
      ownerBotName: 'Team lead',
      chatId: ownerSession,
      status: 'done',
      linkedDispatches: ['ctx_w192a', 'ctx_w192b'],
      createdAtMs: T(10, 0, 0),
      closedAtMs: T(10, 30, 0),
      updatedAtMs: T(10, 30, 0)
    })
    const graph = buildExecutionGraph({
      item,
      ownerBot: bots[0],
      insights: result,
      bots,
      sessionBots: {
        [devSession]: { botId: 'bot-dev', botName: 'Orca-Dev' },
        [valSession]: { botId: 'bot-val', botName: 'Validador-Entregas' }
      },
      nowMs: T(11, 0, 0)
    })
    const root = graph.nodes.find((node) => node.kind === 'root')
    const coordinator = graph.nodes.find(
      (node) => node.kind === 'handoff' && node.botId === 'bot-dev'
    )
    const validator = graph.nodes.find(
      (node) => node.kind === 'validator' && node.botId === 'bot-val'
    )
    const workers = graph.nodes.filter((node) => node.kind === 'worker')
    assert.equal(root?.label, 'Team lead')
    assert.equal(coordinator?.label, 'Orca-Dev')
    assert.equal(validator?.label, 'Validador-Entregas')
    assert.equal(workers.length, 2)
    assert.equal(
      workers.every((worker) => worker.parentId === coordinator?.id),
      true
    )
    assert.ok(graph.edges.some((edge) => edge.from === root?.id && edge.to === coordinator?.id))
    assert.ok(
      graph.gantt.rows.some((row) => row.nodeId === validator?.id),
      'linha do validador no Gantt'
    )
    assert.ok((graph.gantt.focusEndMs ?? 0) >= T(10, 30, 0))
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 192 edge 4: sanitiza nome de worker com separadores duplicados e usa ctx explícito no barText', () => {
  const now = Date.UTC(2026, 11, 25, 15, 0, 0)
  const minute = 60_000
  const workers = [
    makeWorker('ctx_w1', {
      workerLabel: 'W1',
      ordinal: 1,
      cleanTitle: 'Etapa um',
      startedAtMs: now - 9 * minute,
      completedAtMs: now - 8 * minute,
      durationMs: minute
    }),
    makeWorker('ctx_w2', {
      workerLabel: 'W2',
      ordinal: 2,
      cleanTitle: 'Etapa dois',
      startedAtMs: now - 8 * minute,
      completedAtMs: now - 7 * minute,
      durationMs: minute
    }),
    makeWorker('ctx_w3', {
      workerLabel: 'W3',
      ordinal: 3,
      cleanTitle: 'Etapa três',
      startedAtMs: now - 7 * minute,
      completedAtMs: now - 6 * minute,
      durationMs: minute
    }),
    makeWorker('ctx_w4', {
      workerLabel: 'W4',
      ordinal: 4,
      title: 'R4 · · Sync com...',
      cleanTitle: 'R4 · · Sync com...',
      startedAtMs: now - 6 * minute,
      completedAtMs: now + 4 * minute,
      durationMs: 10 * minute,
      peakContextTokens: 400_000,
      contextLimit: 1_000_000
    })
  ]
  const graph = buildExecutionGraph({
    item: makeItem({
      number: 192,
      linkedDispatches: workers.map((worker) => worker.dispatchId),
      createdAtMs: now - 10 * minute,
      closedAtMs: now + 5 * minute,
      updatedAtMs: now + 5 * minute
    }),
    ownerBot: { id: 'bot-owner', name: 'Owner-Bot', folder: 'owner', activeWorkers: [] },
    insights: makeInsights({
      workers: { total: 4, highContextCount: 0, items: workers }
    }),
    nowMs: now + 6 * minute
  })
  const row = graph.gantt.rows.find((candidate) => candidate.nodeId === 'worker:ctx_w4')
  assert.ok(row)
  assert.equal(row?.shortLabel, 'W4 · Sync com...')
  assert.equal(row?.barText, 'ctx 40%')
  assert.equal(row?.fullTitle, 'Sync com...')
  assert.equal(row?.shortLabel.includes('· ·'), false)
})

test('Item 192 taskGroups: prioriza handoff, workers e validador sobre o checklist inicial do dono', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    const ownerSession = '11111111-1921-4111-8111-111111111111'
    const devSession = '22222222-1921-4222-8222-222222222222'
    const valSession = '33333333-1921-4333-8333-333333333333'
    const wSession = '44444444-1921-4444-8444-444444444444'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team lead' })
    insertBotRecord(fx, { folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev' })
    insertBotRecord(fx, {
      folder: 'validador-entregas',
      id: 'bot-val',
      name: 'Validador-Entregas'
    })
    insertItem(fx, {
      uid: 'uid-192-tasks',
      number: 195,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Checklists por ator',
      status: 'done',
      createdAtMs: T(10, 0, 0),
      closedAtMs: T(10, 40, 0),
      updatedAtMs: T(10, 40, 0),
      lastActivityAtMs: T(10, 40, 0)
    })
    insertLink(fx, 'uid-192-tasks', 'file', 'file:msg_handoff195')
    insertMessage(fx, {
      id: 'msg_handoff195',
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Delegar execução — Item #195',
      type: 'handoff',
      createdAtMs: T(10, 5, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: devSession,
      messageId: 'msg_handoff195',
      lastAtMs: T(10, 5, 0)
    })
    insertDomainRecord(fx, devSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\orca-dev' }
    })
    insertDomainRecord(fx, valSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\validador-entregas' }
    })
    insertTask(fx, { id: 'task_195', title: 'Onda 1A: Entrega' })
    insertContext(fx, {
      id: 'ctx_w195',
      taskId: 'task_195',
      sessionId: wSession,
      creatorSessionId: devSession,
      status: 'completed',
      dispatchedAtMs: T(10, 10, 0),
      completedAtMs: T(10, 20, 0),
      originRef: 'bot-item:uid-192-tasks'
    })
    insertMessage(fx, {
      id: 'msg_val195',
      from: `orca_session_id:${devSession}`,
      to: `orca_session_id:${valSession}`,
      subject: 'Validar entrega — Item #195',
      body: 'Item #195 pronto para revisão.',
      type: 'handoff',
      createdAtMs: T(10, 25, 0)
    })
    insertDelegation(fx, {
      source: devSession,
      target: valSession,
      messageId: 'msg_val195',
      lastAtMs: T(10, 25, 0)
    })
    insertSessionTaskChecklist(fx, {
      sessionId: ownerSession,
      toolName: 'todowrite',
      input: { todos: [{ content: 'Cadastrar item', status: 'completed' }] }
    })
    insertSessionTaskChecklist(fx, {
      sessionId: devSession,
      toolName: 'update_steps',
      input: { steps: [{ title: 'Coordenar execução', status: 'done' }] }
    })
    insertSessionTaskChecklist(fx, {
      sessionId: wSession,
      toolName: 'todowrite',
      input: {
        todos: [
          { content: 'Implementar dados', status: 'completed' },
          { content: 'Rodar testes', status: 'in_progress' }
        ]
      }
    })
    insertSessionTaskChecklist(fx, {
      sessionId: valSession,
      toolName: 'update_steps',
      input: { steps: [{ title: 'Validar entrega', status: 'done' }] }
    })

    const result = await readItemInsights(
      { itemNumber: 195 },
      { paths: fx.paths, nowMs: T(11, 0, 0), homedir: fx.dir }
    )
    assert.equal(result.found, true)
    assert.deepEqual(
      result.taskGroups?.map((group) => [group.actorKind, group.actorLabel, group.phaseLabel]),
      [
        ['handoff', 'Orca-Dev', 'Coordenação'],
        ['worker', 'W1', undefined],
        ['validator', 'Validador-Entregas', 'Validação'],
        ['owner', 'Team lead', 'Abertura']
      ]
    )
    const workerGroup = result.taskGroups?.find((group) => group.actorKind === 'worker')
    assert.equal(workerGroup?.sessionId, wSession)
    assert.equal(workerGroup?.dispatchId, 'ctx_w195')
    assert.equal(workerGroup?.tasks.total, 2)
    assert.equal(workerGroup?.tasks.done, 1)
    assert.equal(workerGroup?.tasks.source, 'todowrite')
    assert.equal(workerGroup?.tasks.steps?.length, 2)
    const ownerGroup = result.taskGroups?.find((group) => group.actorKind === 'owner')
    assert.equal(ownerGroup?.sessionId, ownerSession)
    assert.equal(ownerGroup?.tasks.source, 'todowrite')
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 192 bug 1: menções textuais a outros bots não contaminam participants nem handoffs', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    const ownerSession = '11111111-1922-4111-8111-111111111111'
    const devSession = '22222222-1922-4222-8222-222222222222'
    const valSession = '33333333-1922-4333-8333-333333333333'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team lead' })
    insertBotRecord(fx, { folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev' })
    insertBotRecord(fx, {
      folder: 'validador-entregas',
      id: 'bot-val',
      name: 'Validador-Entregas'
    })
    const citados = [
      { folder: 'frontend', id: 'bot-frontend', name: 'Frontend' },
      { folder: 'auditor', id: 'bot-auditor', name: 'Auditor' },
      { folder: 'weblab', id: 'bot-weblab', name: 'WebLab' },
      { folder: 'repo-xeon', id: 'bot-repo-xeon', name: 'Repo-Xeon' },
      { folder: 'curriculo', id: 'bot-curriculo', name: 'Currículo' },
      { folder: 'pentest-xeon', id: 'bot-pentest-xeon', name: 'Pentest-Xeon' }
    ]
    for (const bot of citados) insertBotRecord(fx, bot)
    const citadosText = citados.map((bot) => bot.name).join(', ')
    insertItem(fx, {
      uid: 'uid-192-bug1',
      number: 196,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Contaminação por menção',
      description: `Spec técnica citando ${citadosText} como exemplos de ambiente.`,
      closeNote: `Validação aprovada por Validador-Entregas. Contexto menciona ${citadosText}.`,
      status: 'done',
      createdAtMs: T(10, 0, 0),
      closedAtMs: T(10, 30, 0),
      updatedAtMs: T(10, 30, 0),
      lastActivityAtMs: T(10, 30, 0)
    })
    insertEvent(fx, {
      id: 19201,
      uid: 'uid-192-bug1',
      kind: 'commented',
      data: { text: `Comentário mencionando ${citadosText} sem vínculo factual.` },
      createdAtMs: T(10, 15, 0)
    })
    insertLink(fx, 'uid-192-bug1', 'file', 'file:msg_handoff196')
    insertMessage(fx, {
      id: 'msg_handoff196',
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Delegar execução — Item #196',
      body: `Não delegar para ${citadosText}.`,
      type: 'handoff',
      createdAtMs: T(10, 5, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: devSession,
      messageId: 'msg_handoff196',
      lastAtMs: T(10, 5, 0)
    })
    insertDomainRecord(fx, devSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\orca-dev' }
    })
    insertDomainRecord(fx, valSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\validador-entregas' }
    })
    insertMessage(fx, {
      id: 'msg_val196',
      from: `orca_session_id:${devSession}`,
      to: `orca_session_id:${valSession}`,
      subject: 'Validar entrega — Item #196',
      body: 'Pronto para revisão.',
      type: 'handoff',
      createdAtMs: T(10, 25, 0)
    })
    insertDelegation(fx, {
      source: devSession,
      target: valSession,
      messageId: 'msg_val196',
      lastAtMs: T(10, 25, 0)
    })

    const result = await readItemInsights(
      { itemNumber: 196 },
      { paths: fx.paths, nowMs: T(11, 0, 0), homedir: fx.dir }
    )
    assert.equal(result.found, true)
    assert.deepEqual(
      result.participants?.map((participant) => participant.name),
      ['Team lead', 'Orca-Dev', 'Validador-Entregas']
    )
    assert.equal(
      result.handoffs?.some((handoff) => handoff.id.startsWith('bot:')),
      false
    )
    for (const bot of citados) {
      assert.equal(
        result.participants?.some(
          (participant) =>
            participant.id === bot.id ||
            participant.name === bot.name ||
            participant.folder === bot.folder
        ),
        false
      )
      assert.equal(
        result.handoffs?.some(
          (handoff) =>
            handoff.targetBotId === bot.id ||
            handoff.targetBotName === bot.name ||
            handoff.targetBotFolder === bot.folder
        ),
        false
      )
    }
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 192 bug 2: taskGroups ignora sessões históricas de validador de outros itens', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    const ownerSession = '11111111-1923-4111-8111-111111111111'
    const devSession = '22222222-1923-4222-8222-222222222222'
    const valSession = '33333333-1923-4333-8333-333333333333'
    const wSession = '44444444-1923-4444-8444-444444444444'
    const historicValidators = [
      '55555555-1923-4555-8555-555555555555',
      '66666666-1923-4666-8666-666666666666',
      '77777777-1923-4777-8777-777777777777'
    ]
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team lead' })
    insertBotRecord(fx, { folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev' })
    insertBotRecord(fx, {
      folder: 'validador-entregas',
      id: 'bot-val',
      name: 'Validador-Entregas'
    })
    insertItem(fx, {
      uid: 'uid-192-bug2',
      number: 197,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Checklists históricos de validador',
      status: 'done',
      createdAtMs: T(10, 0, 0),
      closedAtMs: T(10, 40, 0),
      updatedAtMs: T(10, 40, 0),
      lastActivityAtMs: T(10, 40, 0)
    })
    insertLink(fx, 'uid-192-bug2', 'file', 'file:msg_handoff197')
    insertMessage(fx, {
      id: 'msg_handoff197',
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Delegar execução — Item #197',
      type: 'handoff',
      createdAtMs: T(10, 5, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: devSession,
      messageId: 'msg_handoff197',
      lastAtMs: T(10, 5, 0)
    })
    insertDomainRecord(fx, devSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\orca-dev' }
    })
    insertDomainRecord(fx, valSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\validador-entregas' }
    })
    for (const historic of historicValidators) {
      insertDomainRecord(fx, historic, {
        provider: 'opencode',
        location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\validador-entregas' }
      })
    }
    insertTask(fx, { id: 'task_197', title: 'Onda 1A: Entrega' })
    insertContext(fx, {
      id: 'ctx_w197',
      taskId: 'task_197',
      sessionId: wSession,
      creatorSessionId: devSession,
      status: 'completed',
      dispatchedAtMs: T(10, 10, 0),
      completedAtMs: T(10, 20, 0),
      originRef: 'bot-item:uid-192-bug2'
    })
    insertMessage(fx, {
      id: 'msg_val197',
      from: `orca_session_id:${devSession}`,
      to: `orca_session_id:${valSession}`,
      subject: 'Validar entrega — Item #197',
      body: 'Item #197 pronto para revisão.',
      type: 'handoff',
      createdAtMs: T(10, 25, 0)
    })
    insertDelegation(fx, {
      source: devSession,
      target: valSession,
      messageId: 'msg_val197',
      lastAtMs: T(10, 25, 0)
    })
    insertSessionTaskChecklist(fx, {
      sessionId: ownerSession,
      toolName: 'todowrite',
      input: { todos: [{ content: 'Cadastrar item', status: 'completed' }] }
    })
    insertSessionTaskChecklist(fx, {
      sessionId: devSession,
      toolName: 'update_steps',
      input: { steps: [{ title: 'Coordenar execução', status: 'done' }] }
    })
    insertSessionTaskChecklist(fx, {
      sessionId: wSession,
      toolName: 'todowrite',
      input: { todos: [{ content: 'Implementar dados', status: 'completed' }] }
    })
    insertSessionTaskChecklist(fx, {
      sessionId: valSession,
      toolName: 'update_steps',
      input: { steps: [{ title: 'Validar entrega', status: 'done' }] }
    })
    for (const [index, historic] of historicValidators.entries()) {
      insertSessionTaskChecklist(fx, {
        sessionId: historic,
        toolName: 'update_steps',
        input: { steps: [{ title: `Checklist histórico ${index + 1}`, status: 'done' }] }
      })
    }

    const result = await readItemInsights(
      { itemNumber: 197 },
      { paths: fx.paths, nowMs: T(11, 0, 0), homedir: fx.dir }
    )
    assert.equal(result.found, true)
    const validatorGroups = (result.taskGroups ?? []).filter(
      (group) => group.actorKind === 'validator'
    )
    assert.equal(validatorGroups.length, 1)
    assert.equal(validatorGroups[0]?.sessionId, valSession)
    assert.equal(validatorGroups[0]?.actorLabel, 'Validador-Entregas')
    for (const historic of historicValidators) {
      assert.equal(
        (result.taskGroups ?? []).some((group) => group.sessionId === historic),
        false
      )
    }
    assert.deepEqual(
      (result.taskGroups ?? []).map((group) => [group.actorKind, group.actorLabel, group.phaseLabel]),
      [
        ['handoff', 'Orca-Dev', 'Coordenação'],
        ['worker', 'W1', undefined],
        ['validator', 'Validador-Entregas', 'Validação'],
        ['owner', 'Team lead', 'Abertura']
      ]
    )
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 192 costBreakdown: sharedHomeExcluded/excludedHomeCount preservados pelo codec S5', () => {
  const breakdown = {
    opencode: {
      tokens: { input: 10, output: 2, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
      pricedTokens: 12,
      unpricedTokens: 0,
      pricingStatus: 'reported' as const,
      reportedCostUsd: 0.01
    },
    sharedHomeExcluded: true,
    excludedHomeCount: 2
  }
  const snapshot = {
    items: [
      {
        number: 1,
        title: 'Item',
        ownerBotId: 'bot-a',
        ownerBotName: 'Bot A',
        usage: { costBreakdown: breakdown }
      }
    ]
  }
  const rehydrated = rehydrateCompactSnapshot(snapshot, null)
  assert.deepEqual(rehydrated.items?.[0]?.usage?.costBreakdown, breakdown)
})
