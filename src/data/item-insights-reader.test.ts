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
import {
  collectAntigravityTelemetry,
  collectOpencodeTelemetry
} from './item-insights-reader/telemetry'
import { MANIFESTO_TABLE, MANIFESTO_UPDATE, T, createFixture, insertContext, insertDomainRecord, insertEvent, insertFacts, insertItem, insertLink, insertMessage, insertOpencodeMessage, insertOpencodePart, insertOpencodeSession, insertTask, roundPct } from './item-insights-reader-test-helpers'

test('item-insights-reader: fluxo completo com workers, manifesto, skills, validador, CI e união de tempos', async () => {
  const fx = createFixture()
  try {
    const createdAt = T(18, 51, 15)
    const lastActivity = T(20, 29, 2)
    insertItem(fx, {
      uid: 'uid-142',
      number: 142,
      title: 'Repaginação Team Flow',
      createdAtMs: createdAt,
      updatedAtMs: lastActivity,
      closedAtMs: lastActivity,
      lastActivityAtMs: lastActivity
    })
    insertLink(fx, 'uid-142', 'dispatch', 'ctx_a1')
    insertLink(fx, 'uid-142', 'pr', 'athosroque/team-flow-cockpit#42')

    insertTask(fx, {
      id: 'task_stage1',
      title: 'Estagio 1/3: Markup, estado e interação',
      spec: '- **Skills obrigatórias a ler antes de editar:**\n  - `C:\\Users\\athos\\.agents\\skills\\clean-code\\SKILL.md`\n  - `C:\\Users\\athos\\.agents\\skills\\testing-patterns\\SKILL.md`'
    })
    insertTask(fx, {
      id: 'task_stage2',
      title: 'Estagio 2/3: Estilos e acessibilidade',
      spec: '- **Skills obrigatórias:**\n  - `C:\\Users\\athos\\.agents\\skills\\frontend-design\\SKILL.md`\n  - `C:\\Users\\athos\\.agents\\skills\\testing-patterns\\SKILL.md`'
    })
    insertTask(fx, {
      id: 'task_stage3',
      title: 'Estagio 3/3: Testes e validação',
      spec: '- **Skills obrigatórias:**\n  - `C:\\Users\\athos\\.agents\\skills\\testing-patterns\\SKILL.md`\n  - `C:\\Users\\athos\\.agents\\skills\\verify-changes\\SKILL.md`'
    })
    insertTask(fx, {
      id: 'task_event',
      title: 'Micro-fix pós-Validador',
      spec: 'Ajustes pontuais no relatório.'
    })
    insertTask(fx, {
      id: 'task_input',
      title: 'Paralelo A: documentação',
      spec: 'Atualizar docs.'
    })

    const session1 = '11111111-1111-1111-1111-111111111111'
    const session2 = '22222222-2222-2222-2222-222222222222'
    insertContext(fx, {
      id: 'ctx_a1',
      taskId: 'task_stage1',
      sessionId: session1,
      dispatchedAtMs: T(18, 51, 15),
      completedAtMs: T(19, 9, 4, 397),
      originRef: 'bot-item:uid-142'
    })
    insertContext(fx, {
      id: 'ctx_b2',
      taskId: 'task_stage2',
      sessionId: session2,
      dispatchedAtMs: T(19, 10, 6),
      completedAtMs: T(19, 23, 40),
      originRef: 'bot-item:uid-142'
    })
    insertContext(fx, {
      id: 'ctx_c3',
      taskId: 'task_event',
      dispatchedAtMs: T(19, 24, 44),
      completedAtMs: T(19, 47, 33)
    })
    insertContext(fx, {
      id: 'ctx_d4',
      taskId: 'task_input',
      dispatchedAtMs: T(19, 48, 46),
      completedAtMs: T(19, 51, 30)
    })

    insertFacts(fx, 'ctx_a1', 'opencode-go/deepseek-v4.1-flash#max')
    insertFacts(fx, 'ctx_b2', 'opencode-go/deepseek-v4.1-flash#high')
    insertFacts(fx, 'ctx_c3', 'opencode-go/deepseek-v4.1-flash#high')
    insertFacts(fx, 'ctx_d4', 'opencode-go/deepseek-v4.1-flash#max')

    insertDomainRecord(fx, session1, {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash#max' },
      location: { launchDirectory: 'C:\\work\\repo' },
      providerHandleChain: [{ handle: { nativeId: 'ses_stage1' } }]
    })
    insertDomainRecord(fx, session2, {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash', effort: 'high' },
      location: { launchDirectory: 'C:\\work\\repo' },
      providerHandleChain: [{ handle: { nativeId: 'ses_stage2' } }]
    })
    const validatorSession = 'ffffffff-ffff-ffff-ffff-ffffffffffff'
    insertDomainRecord(fx, validatorSession, {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash#high' },
      location: { launchDirectory: 'C:\\Users\\athos\\.orca\\bots\\validador-entregas' },
      providerHandleChain: [{ handle: { nativeId: 'ses_val' } }]
    })

    insertOpencodeSession(fx, 'ses_stage1', {
      id: 'deepseek-v4.1-flash',
      providerID: 'opencode-go',
      variant: 'max'
    })
    insertOpencodeSession(fx, 'ses_stage2', {
      id: 'deepseek-v4.1-flash',
      providerID: 'opencode-go',
      variant: 'high'
    })
    insertOpencodeMessage(fx, 'msg_old', 'ses_stage1', T(18, 40, 0), 999_999)
    insertOpencodeMessage(fx, 'msg_1a', 'ses_stage1', T(18, 55, 0), 120_000)
    insertOpencodeMessage(fx, 'msg_1b', 'ses_stage1', T(18, 58, 0), 310_000)
    insertOpencodeMessage(fx, 'msg_2a', 'ses_stage2', T(19, 12, 0), 82_000)

    insertOpencodePart(fx, 'part_1', 'ses_stage1', T(18, 52, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        status: 'completed',
        input: { filePath: 'C:\\Users\\athos\\.agents\\skills\\clean-code\\SKILL.md' },
        output: 'x'.repeat(15_000),
        metadata: { truncated: false }
      }
    })
    insertOpencodePart(fx, 'part_2', 'ses_stage1', T(18, 53, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        status: 'completed',
        input: { filePath: 'C:\\Users\\athos\\.agents\\skills\\frontend-design\\SKILL.md' },
        output: `${'y'.repeat(52_000)}\n(Output capped at 50 KB. Showing lines 1-605. Use offset=606 to continue.)`,
        metadata: { truncated: true }
      }
    })
    insertOpencodePart(fx, 'part_3', 'ses_stage1', T(18, 54, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        status: 'completed',
        input: { filePath: 'C:\\work\\repo\\docs\\CODEBASE_MAP.md' },
        output: 'z'.repeat(34_000),
        metadata: { truncated: false }
      }
    })
    insertOpencodePart(fx, 'part_4', 'ses_stage1', T(18, 54, 30), {
      type: 'tool',
      tool: 'read',
      state: {
        status: 'completed',
        input: { filePath: 'C:\\work\\repo\\src\\data\\local-usage.ts', offset: 585, limit: 160 },
        output: `${'a'.repeat(10_000)}\n(Showing lines 585-744 of 1823. Use offset=745 to continue.)`,
        metadata: { truncated: true }
      }
    })
    insertOpencodePart(fx, 'part_5', 'ses_stage2', T(19, 12, 30), {
      type: 'tool',
      tool: 'read',
      state: {
        status: 'completed',
        input: { filePath: 'C:\\Users\\athos\\.agents\\skills\\clean-code\\SKILL.md', offset: 1, limit: 20 },
        output: 'b'.repeat(9_000),
        metadata: { truncated: true }
      }
    })
    const longTestingPath = `C:\\Users\\athos\\${'deep\\'.repeat(25)}testing-patterns\\SKILL.md`
    insertOpencodePart(fx, 'part_6', 'ses_stage2', T(19, 13, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        status: 'completed',
        input: { filePath: longTestingPath },
        output: 't'.repeat(12_000),
        metadata: { truncated: false }
      }
    })
    insertOpencodePart(fx, 'part_7', 'ses_stage1', T(18, 55, 30), {
      type: 'tool',
      tool: 'skill',
      state: {
        status: 'completed',
        input: { name: 'orca-cli' },
        output: '<skill_content name="orca-cli">ok</skill_content>'
      }
    })
    insertOpencodePart(fx, 'part_8', 'ses_stage1', T(18, 56, 0), {
      type: 'tool',
      tool: 'bash',
      state: { status: 'completed', input: { command: 'ls' }, output: 'files' }
    })

    insertEvent(fx, {
      id: 1600,
      uid: 'uid-142',
      kind: 'made',
      data: { title: 'Repaginação', status: 'planned', doneMeans: 'Seguir o Manifesto de Divisão.' },
      createdAtMs: T(18, 50, 0)
    })
    insertEvent(fx, {
      id: 1621,
      uid: 'uid-142',
      kind: 'commented',
      data: { text: MANIFESTO_TABLE },
      createdAtMs: T(19, 49, 0)
    })
    insertEvent(fx, {
      id: 1624,
      uid: 'uid-142',
      kind: 'made',
      data: { title: 'divisão', doneMeans: 'Manifesto de Divisão' },
      createdAtMs: T(19, 50, 0)
    })
    insertEvent(fx, {
      id: 1625,
      uid: 'uid-142',
      kind: 'commented',
      data: { text: MANIFESTO_UPDATE },
      createdAtMs: T(20, 19, 30)
    })
    insertEvent(fx, {
      id: 1626,
      uid: 'uid-142',
      kind: 'commented',
      data: {
        text: 'Anotação em memória: lembrar que o Manifesto de Divisão do item foi revisado antes do merge.'
      },
      createdAtMs: T(20, 20, 0)
    })
    insertEvent(fx, {
      id: 1633,
      uid: 'uid-142',
      kind: 'commented',
      data: {
        text: 'Handoff ao Validador-Entregas via msg_val_q1; dispatch ctx_c3 acionado e CI acompanhando.'
      },
      createdAtMs: T(20, 24, 0)
    })
    insertEvent(fx, {
      id: 1701,
      uid: 'uid-142',
      kind: 'linked',
      data: {
        links: ['automation:auto-ci-1'],
        automations: [
          {
            id: 'auto-ci-1',
            name: 'CI PR #42 (Item 142)',
            on: [{ source: 'github', event: 'ci_finished', subject: 'github:1:2:42' }]
          }
        ]
      },
      createdAtMs: T(19, 52, 24)
    })
    insertEvent(fx, {
      id: 1702,
      uid: 'uid-142',
      kind: 'wait_ended',
      data: {
        id: 'auto-ci-1',
        name: 'CI PR #42 (Item 142)',
        ending: { kind: 'event', at: T(19, 55, 51), event: { source: 'github', event: 'ci_finished' } }
      },
      createdAtMs: T(19, 55, 52)
    })
    insertEvent(fx, {
      id: 1703,
      uid: 'uid-142',
      kind: 'linked',
      data: {
        links: ['automation:auto-ci-2'],
        automations: [
          {
            id: 'auto-ci-2',
            name: 'CI PR #42 (Item 142)',
            on: [{ source: 'github', event: 'ci_finished', subject: 'github:1:2:42' }]
          }
        ]
      },
      createdAtMs: T(20, 23, 14)
    })
    insertEvent(fx, {
      id: 1704,
      uid: 'uid-142',
      kind: 'wait_ended',
      data: {
        id: 'auto-ci-2',
        name: 'CI PR #42 (Item 142)',
        ending: { kind: 'event', at: T(20, 26, 51), event: { source: 'github', event: 'ci_finished' } }
      },
      createdAtMs: T(20, 26, 52)
    })

    const coordHandle = 'orca_session_id:33333333-3333-3333-3333-333333333333'
    const validatorHandle = `orca_session_id:${validatorSession}`
    insertMessage(fx, {
      id: 'msg_val_q0',
      from: coordHandle,
      to: validatorHandle,
      subject: 'Validar Item #14',
      body: 'Validar item antigo',
      type: 'question',
      createdAtMs: T(18, 0, 0)
    })
    insertMessage(fx, {
      id: 'msg_val_r0',
      from: validatorHandle,
      to: coordHandle,
      subject: 'Re: Validar Item #14',
      body: 'ok',
      type: 'status',
      threadId: 'msg_val_q0',
      replyTo: 'msg_val_q0',
      createdAtMs: T(18, 5, 0)
    })
    insertMessage(fx, {
      id: 'msg_val_q1',
      from: coordHandle,
      to: validatorHandle,
      subject: 'Validar PR #42 (team-flow-cockpit)',
      body: 'Item #142 pronto para revisão.',
      type: 'question',
      createdAtMs: T(19, 55, 32)
    })
    insertMessage(fx, {
      id: 'msg_val_r1',
      from: validatorHandle,
      to: coordHandle,
      subject: 'Re: Validar PR #42',
      body: 'Aprovado com ressalvas.',
      type: 'status',
      threadId: 'msg_val_q1',
      replyTo: 'msg_val_q1',
      createdAtMs: T(20, 19, 12)
    })
    insertMessage(fx, {
      id: 'msg_val_q2',
      from: coordHandle,
      to: validatorHandle,
      subject: 'Revalidar entrega',
      body: 'PR #42 após micro-fix.',
      type: 'question',
      createdAtMs: T(20, 25, 56)
    })
    insertMessage(fx, {
      id: 'msg_val_r2',
      from: validatorHandle,
      to: coordHandle,
      subject: 'Re: Revalidar entrega',
      body: 'Ok.',
      type: 'status',
      threadId: 'msg_val_q2',
      replyTo: 'msg_val_q2',
      createdAtMs: T(20, 29, 2)
    })

    const result = await readItemInsights(
      { itemNumber: 142, ownerBotId: 'bot-team-lead', linkedDispatches: ['ctx_d4'] },
      {
        paths: fx.paths,
        nowMs: T(21, 0, 0),
        contextLimits: new Map([['opencode-go/deepseek-v4.1-flash', 1_000_000]])
      }
    )

    assert.equal(result.found, true)
    assert.equal(result.itemNumber, 142)
    assert.equal(result.unavailable, undefined)

    assert.equal(result.workers.total, 4)
    assert.equal(result.workers.highContextCount, 1)
    const [w1, w2, w3, w4] = result.workers.items
    assert.equal(w1.dispatchId, 'ctx_a1')
    assert.equal(w1.source, 'item-link')
    assert.equal(w1.ordinal, 1)
    assert.equal(w1.workerLabel, 'W1')
    assert.equal(w1.sessionId, session1)
    assert.equal(w1.cleanTitle, 'Markup, estado e interação')
    assert.equal(w1.inProgress, undefined)
    assert.equal(w1.stageLabel, 'Estágio 1/3')
    assert.equal(w1.model, 'opencode-go/deepseek-v4.1-flash')
    assert.equal(w1.effort, 'max')
    assert.equal(w1.status, 'completed')
    assert.equal(w1.startedAtMs, T(18, 51, 15))
    assert.equal(w1.completedAtMs, T(19, 9, 4, 397))
    assert.equal(w1.durationMs, T(19, 9, 4, 397) - T(18, 51, 15))
    assert.equal(w1.peakContextTokens, 309_000)
    assert.equal(w1.tokensTotal, 430_000)
    assert.equal(w1.contextAlert, true)
    assert.equal(w1.contextLimit, 1_000_000)
    assert.equal(w2.dispatchId, 'ctx_b2')
    assert.equal(w2.source, 'origin-ref')
    assert.equal(w2.effort, 'high')
    assert.equal(w2.peakContextTokens, 81_000)
    assert.equal(w2.contextAlert, false)
    assert.equal(w3.dispatchId, 'ctx_c3')
    assert.equal(w3.source, 'event-ref')
    assert.equal(w3.stageLabel, 'Micro-fix')
    assert.equal(w3.ordinal, 3)
    assert.equal(w3.workerLabel, 'W3')
    assert.equal(w4.dispatchId, 'ctx_d4')
    assert.equal(w4.source, 'input')
    assert.equal(w4.stageLabel, 'Paralelo A')
    assert.equal(w4.ordinal, 4)
    assert.equal(w4.cleanTitle, 'documentação')
    assert.equal(result.handoffs?.length, 1)
    assert.equal(result.handoffs?.[0]?.role, 'validator')

    assert.equal(result.triage.found, true)
    assert.equal(result.triage.hasFormalManifesto, true)
    assert.equal(result.triage.detectedStagesCount, 3)
    assert.equal(result.triage.detectedWorkersCount, 4)
    assert.equal(result.triage.profile, 'M')
    assert.equal(result.triage.scout, 'skipped')
    assert.equal(result.triage.stages.length, 3)
    assert.deepEqual(
      result.triage.sourceEventIds.slice().sort((a, b) => a - b),
      [1621, 1625]
    )
    assert.equal(result.triage.stages[0].model, 'opencode-go/deepseek-v4.1-flash')
    assert.equal(result.triage.stages[0].effort, 'max')
    assert.deepEqual(result.triage.stages[0].skillsPrescribed, ['clean-code', 'frontend-design'])
    assert.equal(result.triage.stages[0].status, 'concluído')
    assert.equal(result.triage.stages[1].effort, 'high')
    assert.equal(result.triage.stages[1].status, 'em andamento')
    assert.equal(result.triage.stages[2].status?.toLowerCase().startsWith('aguardando'), true)

    const prescribedNames = [...new Set(result.skills.prescribed.map((entry) => entry.name))].sort()
    assert.deepEqual(prescribedNames, [
      'clean-code',
      'frontend-design',
      'testing-patterns',
      'verify-changes'
    ])
    const cleanCode = result.skills.comparison.find((entry) => entry.name === 'clean-code')
    assert.ok(cleanCode)
    assert.equal(cleanCode?.status, 'read')
    assert.deepEqual(cleanCode?.prescribedBy, ['task-spec', 'manifesto'])
    assert.equal(cleanCode?.readCount, 2)
    assert.equal(cleanCode?.partial, true)
    assert.equal(cleanCode?.truncated50k, false)
    assert.equal(cleanCode?.maxOutputBytes, 15_000)
    assert.deepEqual(cleanCode?.sourceTools, ['read'])
    const frontend = result.skills.comparison.find((entry) => entry.name === 'frontend-design')
    assert.ok(frontend)
    assert.equal(frontend?.status, 'read')
    assert.equal(frontend?.truncated50k, true)
    assert.equal(frontend?.partial, false)
    assert.equal((frontend?.maxOutputBytes ?? 0) >= 50_000, true)
    const testing = result.skills.comparison.find((entry) => entry.name === 'testing-patterns')
    assert.ok(testing)
    assert.equal(testing?.status, 'read')
    assert.equal(testing?.readCount, 1)
    assert.equal(testing?.truncated50k, false)
    const verify = result.skills.comparison.find((entry) => entry.name === 'verify-changes')
    assert.ok(verify)
    assert.equal(verify?.status, 'unread')
    assert.equal(verify?.readCount, 0)
    assert.equal(verify?.maxOutputBytes, 0)
    assert.deepEqual(verify?.prescribedBy, ['manifesto'])
    const orcaCli = result.skills.comparison.find((entry) => entry.name === 'orca-cli')
    assert.ok(orcaCli)
    assert.equal(orcaCli?.status, 'extra')
    assert.deepEqual(orcaCli?.prescribedBy, [])
    assert.deepEqual(orcaCli?.sourceTools, ['skill'])
    assert.equal(result.skills.read.length, 5)
    for (const entry of result.skills.read) {
      assert.equal(entry.path.length <= 140, true)
    }
    const testingRead = result.skills.read.find((entry) => entry.name === 'testing-patterns')
    assert.ok(testingRead)
    assert.equal(testingRead?.path.endsWith('testing-patterns\\SKILL.md'), true)
    assert.equal(result.skills.longReads.length, 2)
    const longPaths = result.skills.longReads.map((entry) => entry.path).join('\n')
    assert.ok(longPaths.includes('CODEBASE_MAP.md'))
    assert.ok(longPaths.includes('frontend-design'))
    for (const entry of result.skills.longReads) {
      assert.equal(entry.count, 1)
      assert.deepEqual(entry.sources, ['W1'])
    }
    assert.ok(JSON.stringify(result).length < 30_000)

    const totalMs = lastActivity - createdAt
    assert.equal(result.time.windowStartMs, createdAt)
    assert.equal(result.time.windowEndMs, lastActivity)
    assert.equal(result.time.totalMs, totalMs)
    assert.equal(result.time.overlapsResolvedByUnion, true)
    const bucket = (key: string) => result.time.buckets.find((entry) => entry.key === key)
    const workersBucket = bucket('workers')
    const validatorBucket = bucket('validator')
    const ciBucket = bucket('ci')
    const coordBucket = bucket('coordination')
    assert.ok(workersBucket && validatorBucket && ciBucket && coordBucket)
    assert.equal(workersBucket?.unavailable, undefined)
    assert.equal(workersBucket?.ms, 3_416_397)
    assert.equal(workersBucket?.intervalCount, 4)
    assert.equal(workersBucket?.pct, roundPct(3_416_397, totalMs))
    assert.equal(validatorBucket?.ms, 1_606_000)
    assert.equal(validatorBucket?.intervalCount, 2)
    assert.equal(validatorBucket?.pct, roundPct(1_606_000, totalMs))
    assert.equal(ciBucket?.ms, 350_000)
    assert.equal(ciBucket?.intervalCount, 2)
    assert.equal(ciBucket?.pct, roundPct(350_000, totalMs))
    assert.equal(coordBucket?.ms, totalMs - 5_372_397)
    assert.equal(coordBucket?.pct, roundPct(totalMs - 5_372_397, totalMs))
    assert.equal(workersBucket?.pct, 58.2)
    assert.equal(validatorBucket?.pct, 27.4)
    assert.equal(ciBucket?.pct, 6)
    assert.equal(coordBucket?.pct, 8.4)
    assert.equal(result.time.workersCompletedMs, 3_416_397)
    assert.equal(result.time.inProgressMs, 0)
    assert.equal(result.time.coordinationMs, totalMs - 5_372_397)
    assert.deepEqual(result.time.pendingPhases, [])
    assert.equal(result.time.buckets.some((entry) => entry.key === 'inProgress'), false)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('item-insights-reader: item antigo degrada sem Manifesto, dispatches, opencode, CI ou Validador', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    insertItem(fx, {
      uid: 'uid-old',
      number: 10,
      title: 'Item antigo',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(10, 5, 0),
      lastActivityAtMs: T(10, 5, 0)
    })
    insertEvent(fx, {
      id: 1,
      uid: 'uid-old',
      kind: 'made',
      data: { doneMeans: 'Manifesto de Divisão do item' },
      createdAtMs: T(10, 0, 30)
    })
    insertEvent(fx, {
      id: 2,
      uid: 'uid-old',
      kind: 'commented',
      data: { text: 'Anotação em memória: o Manifesto de Divisão foi revisado.' },
      createdAtMs: T(10, 1, 0)
    })

    const result = await readItemInsights({ itemNumber: 10 }, { paths: fx.paths, nowMs: T(11, 0, 0) })
    assert.equal(result.found, true)
    assert.equal(result.workers.total, 0)
    assert.deepEqual(result.workers.items, [])
    assert.equal(result.triage.found, false)
    assert.equal(result.triage.hasFormalManifesto, false)
    assert.equal(result.triage.detectedStagesCount, 0)
    assert.equal(result.triage.detectedWorkersCount, 0)
    assert.deepEqual(result.triage.stages, [])
    assert.deepEqual(result.handoffs, [])
    assert.deepEqual(result.skills.prescribed, [])
    assert.deepEqual(result.skills.read, [])
    assert.deepEqual(result.skills.comparison, [])
    assert.deepEqual(result.skills.longReads, [])
    assert.ok(result.unavailable?.includes('opencode-db'))
    assert.ok(result.unavailable?.includes('manifesto'))
    assert.ok(result.unavailable?.includes('validator'))
    assert.ok(result.unavailable?.includes('ci'))
    assert.equal(result.time.totalMs, 5 * 60 * 1000)
    assert.equal(result.time.workersCompletedMs, 0)
    assert.equal(result.time.inProgressMs, 0)
    assert.equal(result.time.coordinationMs, 5 * 60 * 1000)
    assert.deepEqual(result.time.pendingPhases, ['workers', 'validator', 'ci'])
    for (const key of ['workers', 'validator', 'ci']) {
      const bucket = result.time.buckets.find((entry) => entry.key === key)
      assert.equal(bucket?.unavailable, true)
      assert.equal(bucket?.intervalCount, 0)
      assert.equal('ms' in (bucket ?? {}), false)
      assert.equal('pct' in (bucket ?? {}), false)
    }
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('item-insights-reader: boundary numérico do Validador não casa Item #14 com Item #142', async () => {
  const fx = createFixture()
  try {
    const validatorSession = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    insertDomainRecord(fx, validatorSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\athos\\.orca\\bots\\validador-entregas' }
    })
    const coord = 'orca_session_id:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
    const validator = `orca_session_id:${validatorSession}`
    insertMessage(fx, {
      id: 'msg_q142',
      from: coord,
      to: validator,
      subject: 'Validar Item #142',
      body: 'Item #142 pronto',
      type: 'question',
      createdAtMs: T(10, 10, 0)
    })
    insertMessage(fx, {
      id: 'msg_r142',
      from: validator,
      to: coord,
      subject: 'Re: Validar Item #142',
      body: 'ok',
      type: 'status',
      threadId: 'msg_q142',
      replyTo: 'msg_q142',
      createdAtMs: T(10, 15, 0)
    })
    insertItem(fx, {
      uid: 'uid-14',
      number: 14,
      title: 'Item 14',
      createdAtMs: T(10, 0, 0),
      lastActivityAtMs: T(10, 30, 0)
    })
    insertItem(fx, {
      uid: 'uid-142',
      number: 142,
      title: 'Item 142',
      createdAtMs: T(10, 0, 0),
      lastActivityAtMs: T(10, 30, 0)
    })

    const item14 = await readItemInsights({ itemNumber: 14 }, { paths: fx.paths, nowMs: T(10, 30, 0) })
    assert.equal(item14.found, true)
    assert.ok(item14.unavailable?.includes('validator'))
    const validator14 = item14.time.buckets.find((entry) => entry.key === 'validator')
    assert.equal(validator14?.unavailable, true)
    assert.equal('ms' in (validator14 ?? {}), false)

    const item142 = await readItemInsights(
      { itemNumber: 142 },
      { paths: fx.paths, nowMs: T(10, 30, 0) }
    )
    assert.equal(item142.found, true)
    assert.equal(item142.unavailable?.includes('validator') ?? false, false)
    const validator142 = item142.time.buckets.find((entry) => entry.key === 'validator')
    assert.equal(validator142?.unavailable, undefined)
    assert.equal(validator142?.ms, 5 * 60 * 1000)
    assert.equal(validator142?.intervalCount, 1)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('item-insights-reader: spec com citação negativa e provider Antigravity degradam corretamente', async () => {
  const fx = createFixture()
  try {
    insertItem(fx, {
      uid: 'uid-neg',
      number: 20,
      title: 'Item com spec negativa',
      createdAtMs: T(10, 0, 0),
      lastActivityAtMs: T(10, 30, 0)
    })
    insertTask(fx, {
      id: 'task_neg',
      title: 'Estágio 1 — Ajustes',
      spec: `**Skills obrigatórias:**
- \`C:\\Users\\athos\\.agents\\skills\\clean-code\\SKILL.md\`
- NÃO ler \`C:\\Users\\athos\\.agents\\skills\\frontend-design\\SKILL.md\`
- NÃO usar a skill \`testing-patterns\`
Skills indicadas: clean-code, verify-changes`
    })
    insertContext(fx, {
      id: 'ctx_neg',
      taskId: 'task_neg',
      sessionId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      dispatchedAtMs: T(10, 0, 0),
      completedAtMs: T(10, 10, 0),
      originRef: 'bot-item:uid-neg'
    })
    insertFacts(fx, 'ctx_neg', 'opencode-go/deepseek-v4.1-flash#high')
    insertDomainRecord(fx, 'cccccccc-cccc-cccc-cccc-cccccccccccc', {
      provider: 'antigravity',
      options: { model: 'antigravity/gemini-pro#high' },
      providerHandleChain: [{ handle: { nativeId: 'agy-native-1' } }]
    })
    const negative = await readItemInsights(
      { itemNumber: 20 },
      { paths: fx.paths, nowMs: T(10, 30, 0) }
    )
    assert.equal(negative.found, true)
    const prescribedNames = negative.skills.prescribed.map((entry) => entry.name).sort()
    assert.deepEqual(prescribedNames, ['clean-code', 'verify-changes'])
    assert.equal(negative.triage.found, false)
    assert.ok(negative.unavailable?.includes('antigravity-skills'))
    assert.ok(negative.unavailable?.includes('manifesto'))
    assert.equal(negative.skills.read.length, 0)
    assert.equal(negative.workers.total, 1)
    assert.equal(negative.workers.items[0].effort, 'high')
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('item-insights-reader: item inexistente e itemNumber inválido retornam estrutura válida', async () => {
  const fx = createFixture()
  try {
    const missing = await readItemInsights({ itemNumber: 999 }, { paths: fx.paths, nowMs: T(10, 0, 0) })
    assert.equal(missing.found, false)
    assert.equal(missing.itemNumber, 999)
    assert.equal(missing.workers.total, 0)
    assert.equal(missing.triage.found, false)
    assert.equal(missing.time.buckets.length, 4)
    const invalid = await readItemInsights(
      { itemNumber: 0 },
      { paths: fx.paths, nowMs: T(10, 0, 0) }
    )
    assert.equal(invalid.found, false)
    assert.ok(invalid.error)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('item-insights-reader: não lista CI pendente em item concluído ou PR MERGED/checks verdes', async () => {
  const fx = createFixture()
  try {
    insertItem(fx, {
      uid: 'uid-ci-done',
      number: 30,
      title: 'Concluído sem CI local',
      status: 'done',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(10, 30, 0),
      closedAtMs: T(10, 30, 0),
      lastActivityAtMs: T(10, 30, 0)
    })
    const done = await readItemInsights(
      { itemNumber: 30 },
      { paths: fx.paths, nowMs: T(10, 30, 0), bots: [] }
    )
    assert.equal(done.found, true)
    assert.equal(done.time.pendingPhases?.includes('ci'), false)
    assert.equal(done.time.pendingPhases?.includes('validator'), false)

    insertItem(fx, {
      uid: 'uid-ci-merged',
      number: 31,
      title: 'Em curso com PR merged',
      status: 'needs_you',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(10, 20, 0),
      lastActivityAtMs: T(10, 20, 0)
    })
    insertLink(fx, 'uid-ci-merged', 'pr', 'athosroque/team-flow-cockpit#31')
    const merged = await readItemInsights(
      { itemNumber: 31, linkedPrState: 'MERGED' },
      { paths: fx.paths, nowMs: T(10, 20, 0), bots: [] }
    )
    assert.equal(merged.time.pendingPhases?.includes('ci'), false)
    assert.equal(merged.time.pendingPhases?.includes('validator'), false)

    insertItem(fx, {
      uid: 'uid-ci-green',
      number: 32,
      title: 'Em curso com checks verdes',
      status: 'working',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(10, 20, 0),
      lastActivityAtMs: T(10, 20, 0)
    })
    insertLink(fx, 'uid-ci-green', 'pr', 'athosroque/team-flow-cockpit#32')
    const green = await readItemInsights(
      { itemNumber: 32, linkedPrState: 'open', linkedPrChecks: 'passed' },
      { paths: fx.paths, nowMs: T(10, 20, 0), bots: [] }
    )
    assert.equal(green.time.pendingPhases?.includes('ci'), false)

    insertItem(fx, {
      uid: 'uid-ci-run',
      number: 33,
      title: 'Em curso com CI rodando',
      status: 'working',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(10, 20, 0),
      lastActivityAtMs: T(10, 20, 0)
    })
    insertLink(fx, 'uid-ci-run', 'pr', 'athosroque/team-flow-cockpit#33')
    const running = await readItemInsights(
      { itemNumber: 33, linkedPrState: 'open', linkedPrChecks: 'pending' },
      { paths: fx.paths, nowMs: T(10, 20, 0), bots: [] }
    )
    assert.equal(running.time.pendingPhases?.includes('ci'), true)
    assert.equal(running.time.pendingPhases?.includes('validator'), true)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('item-insights-reader: triagem sem manifesto expõe estágios/workers reais sem falso vazio', async () => {
  const fx = createFixture()
  try {
    insertItem(fx, {
      uid: 'uid-frag',
      number: 166,
      title: 'Fatiamento sem manifesto',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(11, 0, 0),
      lastActivityAtMs: T(11, 0, 0)
    })
    insertTask(fx, {
      id: 'task_f1',
      title: 'Estagio 1/3: Dados e contratos',
      spec: 'Implementar a camada de dados.'
    })
    insertTask(fx, {
      id: 'task_f2',
      title: 'Estagio 2/3: UI e testes',
      spec: 'Atualizar renderização e testes.'
    })
    insertContext(fx, {
      id: 'ctx_f1',
      taskId: 'task_f1',
      dispatchedAtMs: T(10, 0, 0),
      completedAtMs: T(10, 20, 0),
      originRef: 'bot-item:uid-frag'
    })
    insertContext(fx, {
      id: 'ctx_f2',
      taskId: 'task_f2',
      dispatchedAtMs: T(10, 25, 0),
      completedAtMs: T(10, 50, 0),
      originRef: 'bot-item:uid-frag'
    })

    const result = await readItemInsights(
      { itemNumber: 166 },
      { paths: fx.paths, nowMs: T(11, 0, 0), bots: [] }
    )
    assert.equal(result.triage.found, false)
    assert.equal(result.triage.hasFormalManifesto, false)
    assert.equal(result.triage.detectedStagesCount, 3)
    assert.equal(result.triage.detectedWorkersCount, 2)
    assert.deepEqual(result.triage.stages, [])
    assert.ok(result.unavailable?.includes('manifesto'))
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 189 telemetria: peakContextTokens não soma output (OpenCode granular/fallback e Antigravity input+cacheRead)', () => {
  const fx = createFixture()
  try {
    const opencodeDb = fx.opencodeDb!
    insertOpencodeSession(fx, 'ses_telemetry_189', {
      id: 'deepseek-v4.1-flash',
      providerID: 'opencode-go'
    })
    const insertMsg = (id: string, atMs: number, tokens: Record<string, unknown>): void => {
      opencodeDb
        .prepare('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)')
        .run(id, 'ses_telemetry_189', atMs, JSON.stringify({ role: 'assistant', tokens }))
    }
    insertMsg('msg_t1', T(10, 0, 0), {
      total: 99_999,
      input: 100,
      output: 500,
      reasoning: 7,
      cache: { read: 900, write: 50 }
    })
    insertMsg('msg_t2', T(10, 1, 0), { total: 800 })
    insertMsg('msg_t3', T(10, 2, 0), {
      total: 1_010,
      input: 10,
      output: 1_000,
      reasoning: 0,
      cache: { read: 0, write: 0 }
    })

    const opencode = collectOpencodeTelemetry(
      opencodeDb as never,
      ['ses_telemetry_189'],
      'ctx_t',
      T(9, 59, 0),
      T(10, 3, 0),
      [],
      []
    )
    assert.equal(opencode.model, 'opencode-go/deepseek-v4.1-flash')
    assert.equal(opencode.peakContextTokens, 1050)
    assert.equal(opencode.tokensTotal, 1557 + 800 + 1010)

    const agDir = path.join(fx.dir, 'agy-telemetry-189')
    const nativeId = 'ag-tel-189'
    const file = path.join(
      agDir,
      'hash',
      'brain',
      nativeId,
      '.system_generated',
      'logs',
      'transcript.jsonl'
    )
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(
      file,
      `${[
        {
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: new Date(T(10, 0, 0)).toISOString(),
          input_tokens: 100,
          cache_read_tokens: 900,
          output_tokens: 500
        },
        {
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          created_at: new Date(T(10, 1, 0)).toISOString(),
          input_tokens: 200,
          cache_read_tokens: 100,
          output_tokens: 800
        }
      ]
        .map((row) => JSON.stringify(row))
        .join('\n')}\n`,
      'utf8'
    )
    const antigravity = collectAntigravityTelemetry(
      [nativeId],
      { antigravitySessionsDir: agDir },
      T(10, 3, 0),
      T(9, 59, 0),
      T(10, 2, 0)
    )
    assert.equal(antigravity.peakContextTokens, 1000)
    assert.equal(antigravity.tokensTotal, 1500 + 1100)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})
