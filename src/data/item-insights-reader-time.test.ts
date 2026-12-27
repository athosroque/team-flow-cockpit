import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import type { LocalUsageDbPaths } from './local-runtime'
import {
  buildSkillsComparison,
  classifyOpencodeReadPart,
  cleanItemInsightTaskTitle,
  computeItemTimeBreakdown,
  consolidateLongReads,
  countDetectedStages,
  extractPrescribedSkillsFromText,
  extractStageLabel,
  mergeTimeIntervals,
  normalizeLongReadPathKey,
  parseManifestoFromEvents,
  subtractTimeIntervals
} from './item-insights-parser'
import { readItemInsights } from './item-insights-reader'
import { T, createFixture, insertBotRecord, insertContext, insertDelegation, insertDomainRecord, insertEvent, insertFacts, insertItem, insertLink, insertMessage, insertOpencodeMessage, insertOpencodePart, insertOpencodeSession, insertTask, roundPct } from './item-insights-reader-test-helpers'

test('item-insights-reader: deduplica leituras longas por worker e por arquivo no fluxo real', async () => {
  const fx = createFixture()
  try {
    const s1 = '11111111-aaaa-4111-8111-111111111111'
    const s2 = '22222222-bbbb-4222-8222-222222222222'
    insertItem(fx, {
      uid: 'uid-dedupe',
      number: 164,
      title: 'Dedupe leituras',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(11, 0, 0),
      lastActivityAtMs: T(11, 0, 0)
    })
    insertContext(fx, {
      id: 'ctx_w1',
      sessionId: s1,
      dispatchedAtMs: T(10, 0, 0),
      completedAtMs: T(10, 30, 0),
      originRef: 'bot-item:uid-dedupe'
    })
    insertContext(fx, {
      id: 'ctx_w2',
      sessionId: s2,
      dispatchedAtMs: T(10, 10, 0),
      completedAtMs: T(10, 50, 0),
      originRef: 'bot-item:uid-dedupe'
    })
    insertDomainRecord(fx, s1, {
      provider: 'opencode',
      providerHandleChain: [{ handle: { nativeId: 'ses_w1' } }]
    })
    insertDomainRecord(fx, s2, {
      provider: 'opencode',
      providerHandleChain: [{ handle: { nativeId: 'ses_w2' } }]
    })
    insertOpencodeSession(fx, 'ses_w1', { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' })
    insertOpencodeSession(fx, 'ses_w2', { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' })
    insertOpencodePart(fx, 'p_a1', 'ses_w1', T(10, 5, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: 'C:\\Repo\\Docs\\BIG_A.md' },
        output: 'a'.repeat(33 * 1024),
        metadata: { truncated: false }
      }
    })
    insertOpencodePart(fx, 'p_a2', 'ses_w1', T(10, 6, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: 'c:/repo/docs/big_a.md' },
        output: 'b'.repeat(34 * 1024),
        metadata: { truncated: false }
      }
    })
    insertOpencodePart(fx, 'p_b1', 'ses_w1', T(10, 7, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: 'C:\\Repo\\Docs\\BIG_B.md' },
        output: 'c'.repeat(36 * 1024),
        metadata: { truncated: false }
      }
    })
    insertOpencodePart(fx, 'p_b2', 'ses_w2', T(10, 20, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: 'C:/Repo/docs/big_b.md' },
        output: 'd'.repeat(35 * 1024),
        metadata: { truncated: false }
      }
    })

    const result = await readItemInsights(
      { itemNumber: 164 },
      { paths: fx.paths, nowMs: T(11, 0, 0), bots: [] }
    )
    assert.equal(result.workers.total, 2)
    assert.equal(result.workers.items[0].dispatchId, 'ctx_w1')
    assert.equal(result.workers.items[0].ordinal, 1)
    assert.equal(result.workers.items[1].dispatchId, 'ctx_w2')
    assert.equal(result.workers.items[1].ordinal, 2)
    const longReads = result.skills.longReads
    assert.equal(longReads.length, 2)
    const bigA = longReads.find((entry) => entry.path.includes('BIG_A.md'))
    assert.ok(bigA)
    assert.equal(bigA?.path, 'C:\\Repo\\Docs\\BIG_A.md')
    assert.equal(bigA?.count, 2)
    assert.equal(bigA?.outputBytes, 34 * 1024)
    assert.deepEqual(bigA?.sources, ['W#1'])
    const bigB = longReads.find((entry) => entry.path.includes('BIG_B.md'))
    assert.ok(bigB)
    assert.equal(bigB?.count, 2)
    assert.equal(bigB?.outputBytes, 36 * 1024)
    assert.deepEqual(bigB?.sources, ['W#1', 'W#2'])
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('item-insights-reader: distribuição de tempo não absorve worker em curso na coordenação', async () => {
  const fx = createFixture()
  try {
    const createdAt = T(9, 50, 0)
    const now = T(11, 0, 0)
    insertItem(fx, {
      uid: 'uid-time',
      number: 165,
      title: 'Tempo em curso',
      createdAtMs: createdAt,
      updatedAtMs: now,
      lastActivityAtMs: now
    })
    insertContext(fx, {
      id: 'ctx_done',
      status: 'completed',
      dispatchedAtMs: T(10, 0, 0),
      completedAtMs: T(10, 20, 0),
      originRef: 'bot-item:uid-time'
    })
    insertContext(fx, {
      id: 'ctx_run',
      status: 'dispatched',
      dispatchedAtMs: T(10, 15, 0),
      originRef: 'bot-item:uid-time'
    })

    const result = await readItemInsights(
      { itemNumber: 165 },
      { paths: fx.paths, nowMs: now, bots: [] }
    )
    assert.equal(result.found, true)
    assert.equal(result.time.totalMs, now - createdAt)
    assert.equal(result.time.workersCompletedMs, 20 * 60 * 1000)
    assert.equal(result.time.inProgressMs, 40 * 60 * 1000)
    assert.equal(result.time.coordinationMs, 10 * 60 * 1000)
    assert.deepEqual(result.time.pendingPhases, ['validator', 'ci'])
    const bucket = (key: string) => result.time.buckets.find((entry) => entry.key === key)
    assert.equal(bucket('workers')?.ms, 20 * 60 * 1000)
    assert.equal(bucket('inProgress')?.ms, 40 * 60 * 1000)
    assert.equal(bucket('coordination')?.ms, 10 * 60 * 1000)
    assert.equal(result.workers.items.find((w) => w.dispatchId === 'ctx_done')?.inProgress, undefined)
    assert.equal(result.workers.items.find((w) => w.dispatchId === 'ctx_run')?.inProgress, true)
    assert.equal(
      result.time.buckets.every(
        (entry) => entry.ms === undefined || (Number.isFinite(entry.ms) && entry.ms >= 0)
      ),
      true
    )
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 179 edge 1: tempo efetivo real exclui pausa em Planned e conta ondas reais', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    const start = T(0, 0, 0)
    insertItem(fx, {
      uid: 'uid-168',
      number: 168,
      title: 'Ciclo com pausa em Planned',
      createdAtMs: start,
      updatedAtMs: T(18, 42, 0),
      closedAtMs: T(18, 42, 0),
      lastActivityAtMs: T(18, 42, 0)
    })
    insertEvent(fx, {
      id: 1,
      uid: 'uid-168',
      kind: 'status',
      data: { from: 'Planned', to: 'In Progress' },
      createdAtMs: T(12, 25, 0)
    })
    insertEvent(fx, {
      id: 2,
      uid: 'uid-168',
      kind: 'status',
      data: { from: 'In Progress', to: 'Planned' },
      createdAtMs: T(12, 29, 0)
    })
    insertEvent(fx, {
      id: 3,
      uid: 'uid-168',
      kind: 'status',
      data: { from: 'Planned', to: 'In Progress' },
      createdAtMs: T(17, 12, 0)
    })
    insertEvent(fx, {
      id: 4,
      uid: 'uid-168',
      kind: 'status',
      data: { from: 'In Progress', to: 'Done' },
      createdAtMs: T(18, 42, 0)
    })
    insertTask(fx, { id: 'task_w1', title: 'Tarefa A', createdAtMs: T(12, 25, 0) })
    insertTask(fx, { id: 'task_w2', title: 'Tarefa B', createdAtMs: T(17, 12, 0) })
    insertContext(fx, {
      id: 'ctx_w1',
      taskId: 'task_w1',
      status: 'completed',
      dispatchedAtMs: T(12, 25, 0),
      completedAtMs: T(12, 29, 0),
      originRef: 'bot-item:uid-168'
    })
    insertContext(fx, {
      id: 'ctx_w2',
      taskId: 'task_w2',
      status: 'completed',
      dispatchedAtMs: T(17, 12, 0),
      completedAtMs: T(18, 42, 0),
      originRef: 'bot-item:uid-168'
    })

    const result = await readItemInsights(
      { itemNumber: 168 },
      { paths: fx.paths, nowMs: T(20, 0, 0), bots: [] }
    )
    assert.equal(result.found, true)
    assert.equal(result.time.executionDurationMs, 94 * 60_000)
    assert.equal(result.time.queueDurationMs, (12 * 60 + 25 + 4 * 60 + 43) * 60_000)
    assert.equal(result.time.totalMs, (18 * 60 + 42) * 60_000)
    assert.equal(result.time.toolActiveDurationMs, 94 * 60_000)
    assert.equal(result.time.executionStartedAtMs, T(12, 25, 0))
    assert.equal(result.time.executionEndedAtMs, T(18, 42, 0))
    assert.equal(result.triage.found, false)
    assert.ok((result.triage.detectedStagesCount ?? 0) > 1)
    assert.equal(result.triage.detectedStagesCount, 2)
    assert.equal(result.triage.detectedWorkersCount, 2)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('item-insights-reader: Item #182 distribui tempo sobre executionDurationMs efetivo sem somar fila Planned', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    const start = T(0, 0, 0)
    const insertedAt = T(0, 34, 0)
    const closedAt = T(0, 90, 0)
    insertItem(fx, {
      uid: 'uid-181',
      number: 181,
      title: 'Item com fila em Planned',
      status: 'done',
      createdAtMs: start,
      updatedAtMs: closedAt,
      closedAtMs: closedAt,
      lastActivityAtMs: closedAt
    })
    insertEvent(fx, {
      id: 1,
      uid: 'uid-181',
      kind: 'status',
      data: { from: 'Planned', to: 'In Progress' },
      createdAtMs: insertedAt
    })
    insertEvent(fx, {
      id: 2,
      uid: 'uid-181',
      kind: 'status',
      data: { from: 'In Progress', to: 'Done' },
      createdAtMs: closedAt
    })
    insertContext(fx, {
      id: 'ctx_w181',
      status: 'completed',
      dispatchedAtMs: T(0, 36, 0),
      completedAtMs: T(0, 78, 0),
      originRef: 'bot-item:uid-181'
    })
    const validatorSession = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
    insertDomainRecord(fx, validatorSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\athos\\.orca\\bots\\validador-entregas' }
    })
    const coord = 'orca_session_id:eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'
    const validator = `orca_session_id:${validatorSession}`
    insertMessage(fx, {
      id: 'msg_q181',
      from: coord,
      to: validator,
      subject: 'Validar Item #181',
      body: 'Item #181 pronto para revisão',
      type: 'question',
      createdAtMs: T(0, 79, 0)
    })
    insertMessage(fx, {
      id: 'msg_r181',
      from: validator,
      to: coord,
      subject: 'Re: Validar Item #181',
      body: 'Ok',
      type: 'status',
      threadId: 'msg_q181',
      replyTo: 'msg_q181',
      createdAtMs: T(0, 82, 0)
    })

    const result = await readItemInsights(
      { itemNumber: 181 },
      { paths: fx.paths, nowMs: T(2, 0, 0), bots: [] }
    )
    assert.equal(result.found, true)
    const executionMs = 56 * 60_000
    assert.equal(result.time.totalMs, 90 * 60_000)
    assert.equal(result.time.executionDurationMs, executionMs)
    assert.equal(result.time.queueDurationMs, 34 * 60_000)
    assert.equal(result.time.executionStartedAtMs, insertedAt)
    assert.equal(result.time.executionEndedAtMs, closedAt)
    const bucket = (key: string) => result.time.buckets.find((entry) => entry.key === key)
    const workersBucket = bucket('workers')
    const validatorBucket = bucket('validator')
    const coordBucket = bucket('coordination')
    assert.equal(workersBucket?.ms, 42 * 60_000)
    assert.equal(workersBucket?.pct, 75)
    assert.equal(validatorBucket?.ms, 3 * 60_000)
    assert.equal(validatorBucket?.pct, 5.4)
    assert.equal(coordBucket?.ms, 11 * 60_000)
    assert.equal(coordBucket?.pct, 19.6)
    assert.equal(result.time.coordinationMs, 11 * 60_000)
    const bucketMsSum = result.time.buckets.reduce((sum, entry) => sum + (entry.ms ?? 0), 0)
    assert.equal(bucketMsSum, executionMs)
    assert.notEqual(bucketMsSum, 88 * 60_000)
    assert.notEqual(coordBucket?.ms, 43 * 60_000)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 185: Validador via sessão/handoff com 1m aparece na distribuição e não fica Pendente', async () => {
  const fx = createFixture()
  try {
    const ownerSession = '11111111-1111-4111-8111-111111111111'
    const valSession = '99999999-9999-4999-8999-999999999999'
    const handoffMsg = 'msg_val185'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team Lead' })
    insertBotRecord(fx, {
      folder: 'validador-entregas',
      id: 'bot-val',
      name: 'Validador Entregas'
    })
    insertItem(fx, {
      uid: 'uid-185',
      number: 185,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Validador curto no tempo',
      status: 'working',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(11, 0, 0),
      lastActivityAtMs: T(11, 0, 0)
    })
    insertTask(fx, { id: 'task_w185', title: 'Estágio 1 — Executar entrega' })
    insertContext(fx, {
      id: 'ctx_w185',
      taskId: 'task_w185',
      dispatchedAtMs: T(10, 5, 0),
      completedAtMs: T(10, 25, 0),
      originRef: 'bot-item:uid-185'
    })
    insertFacts(fx, 'ctx_w185', 'opencode-go/deepseek-v4.1-flash#high')
    insertLink(fx, 'uid-185', 'file', `file:${handoffMsg}`)
    insertMessage(fx, {
      id: handoffMsg,
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${valSession}`,
      subject: 'Validar entrega — Item #185',
      type: 'handoff',
      createdAtMs: T(10, 30, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: valSession,
      messageId: handoffMsg,
      lastAtMs: T(10, 30, 0)
    })
    insertDomainRecord(fx, valSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\validador-entregas' },
      providerHandleChain: [{ handle: { nativeId: 'ses_val185' } }]
    })
    insertOpencodeMessage(fx, 'msg_val185_a', 'ses_val185', T(10, 30, 0), 40_000)
    insertOpencodeMessage(fx, 'msg_val185_b', 'ses_val185', T(10, 31, 0), 45_000)

    const result = await readItemInsights(
      { itemNumber: 185 },
      { paths: fx.paths, nowMs: T(11, 0, 0), homedir: fx.dir }
    )
    assert.equal(result.found, true)
    const bucket = (key: string) => result.time.buckets.find((entry) => entry.key === key)
    const validatorBucket = bucket('validator')
    assert.equal(validatorBucket?.unavailable, undefined)
    assert.equal(validatorBucket?.ms, 60_000)
    assert.equal(validatorBucket?.intervalCount, 1)
    assert.equal(validatorBucket?.pct, roundPct(60_000, 60 * 60_000))
    assert.equal(bucket('workers')?.ms, 20 * 60_000)
    assert.equal(result.time.coordinationMs, 39 * 60_000)
    assert.equal(result.time.pendingPhases?.includes('validator'), false)
    assert.equal(result.time.pendingPhases?.includes('ci'), true)
    const pctSum = result.time.buckets.reduce((sum, entry) => sum + (entry.pct ?? 0), 0)
    assert.ok(pctSum >= 99.999 && pctSum <= 100.001, `soma de pct inesperada: ${pctSum}`)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 185: item em andamento com handoff ao Validador sem intervalo medido não marca Pendentes: Validador', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    const ownerSession = '12121212-1212-4212-8212-121212121212'
    const valSession = '34343434-3434-4434-8434-343434343434'
    const handoffMsg = 'msg_val186'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team Lead' })
    insertBotRecord(fx, {
      folder: 'validador-entregas',
      id: 'bot-val',
      name: 'Validador Entregas'
    })
    insertItem(fx, {
      uid: 'uid-186',
      number: 186,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Validador só com handoff',
      status: 'working',
      createdAtMs: T(12, 0, 0),
      updatedAtMs: T(12, 30, 0),
      lastActivityAtMs: T(12, 30, 0)
    })
    insertLink(fx, 'uid-186', 'file', `file:${handoffMsg}`)
    insertMessage(fx, {
      id: handoffMsg,
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${valSession}`,
      subject: 'Validar entrega — Item #186',
      type: 'handoff',
      createdAtMs: T(12, 10, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: valSession,
      messageId: handoffMsg,
      lastAtMs: T(12, 10, 0)
    })
    insertDomainRecord(fx, valSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\validador-entregas' }
    })

    const result = await readItemInsights(
      { itemNumber: 186 },
      { paths: fx.paths, nowMs: T(12, 30, 0), homedir: fx.dir }
    )
    assert.equal(result.found, true)
    const validatorBucket = result.time.buckets.find((entry) => entry.key === 'validator')
    assert.equal(validatorBucket?.unavailable, true)
    assert.equal(result.time.pendingPhases?.includes('validator'), false)
    assert.equal(result.time.pendingPhases?.includes('ci'), true)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})
