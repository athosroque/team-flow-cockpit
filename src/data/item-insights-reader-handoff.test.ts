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
import { T, createFixture, insertBotRecord, insertContext, insertDelegation, insertDomainRecord, insertFacts, insertItem, insertLink, insertMessage, insertOpencodePart, insertOpencodeSession, insertTask, insertWorkerDispatch, isoUtc } from './item-insights-reader-test-helpers'

test('item-insights-reader: handoff resolve bot destino, alvo de abertura e workers filhos aninhados', async () => {
  const fx = createFixture()
  try {
    const ownerSession = '11111111-1111-4111-8111-111111111111'
    const targetSession = '22222222-2222-4222-8222-222222222222'
    const childSession = '33333333-3333-4333-8333-333333333333'
    const childDispatch = 'ctx_c0ffee'
    const handoffMsg = 'msg_handoff1'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team Lead' })
    insertBotRecord(fx, {
      folder: 'validador-entregas',
      id: 'bot-validador',
      name: 'Validador Entregas'
    })
    insertItem(fx, {
      uid: 'uid-161',
      number: 161,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Drawer item 161',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(12, 0, 0),
      lastActivityAtMs: T(12, 0, 0)
    })
    insertLink(fx, 'uid-161', 'file', `file:${handoffMsg}`)
    insertMessage(fx, {
      id: handoffMsg,
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${targetSession}`,
      subject: 'Revisar entrega do Item #161',
      type: 'handoff',
      createdAtMs: T(11, 0, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: targetSession,
      messageId: handoffMsg,
      lastAtMs: T(11, 0, 0)
    })
    insertDomainRecord(fx, targetSession, {
      provider: 'opencode',
      options: { model: 'opencode-go/deepseek-v4.1-flash#high' },
      location: { launchDirectory: 'C:\\Users\\athos\\.orca\\bots\\validador-entregas' }
    })
    insertTask(fx, {
      id: 'task_child',
      title: 'Estágio 1/2: Validar entrega',
      spec: 'Revisar PR #61.'
    })
    insertContext(fx, {
      id: childDispatch,
      taskId: 'task_child',
      sessionId: childSession,
      creatorSessionId: targetSession,
      dispatchedAtMs: T(11, 5, 0),
      completedAtMs: T(11, 35, 0)
    })
    insertFacts(fx, childDispatch, 'opencode-go/deepseek-v4.1-flash#high')
    insertWorkerDispatch(fx, childDispatch, 'repo::C:/work/validador')
    insertDomainRecord(fx, childSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:/work/repo' },
      providerHandleChain: [{ handle: { nativeId: 'ses_child' } }]
    })

    const result = await readItemInsights(
      { itemNumber: 161 },
      { paths: fx.paths, nowMs: T(12, 0, 0), homedir: fx.dir }
    )
    assert.equal(result.found, true)
    assert.equal(result.ownerBotId, 'bot-team-lead')
    assert.equal(result.ownerBotName, 'Team Lead')
    assert.equal(result.ownerBotFolder, 'team-lead')
    assert.equal(result.chatId, ownerSession)
    assert.equal(result.handoffs?.length, 1)
    const handoff = result.handoffs?.[0]
    assert.ok(handoff)
    assert.equal(handoff?.sessionId, targetSession)
    assert.equal(handoff?.chatId, targetSession)
    assert.equal(handoff?.messageId, handoffMsg)
    assert.equal(handoff?.handoffMessageId, handoffMsg)
    assert.equal(handoff?.parentSessionId, ownerSession)
    assert.equal(handoff?.sourceSessionId, ownerSession)
    assert.equal(handoff?.subject, 'Revisar entrega do Item #161')
    assert.equal(handoff?.depth, 1)
    assert.equal(handoff?.targetBotId, 'bot-validador')
    assert.equal(handoff?.botId, 'bot-validador')
    assert.equal(handoff?.targetBotName, 'Validador Entregas')
    assert.equal(handoff?.targetBotFolder, 'validador-entregas')
    assert.equal(handoff?.workspaceId, 'repo::C:/work/validador')
    assert.deepEqual(handoff?.workerDispatchIds, [childDispatch])
    assert.equal(handoff?.workers.length, 1)
    const child = handoff?.workers[0]
    assert.equal(child?.dispatchId, childDispatch)
    assert.equal(child?.ordinal, 1)
    assert.equal(child?.workerLabel, 'Worker #1')
    assert.equal(child?.stageLabel, 'Estágio 1/2')
    assert.equal(child?.cleanTitle, 'Validar entrega')
    assert.equal(child?.sessionId, childSession)
    assert.equal(child?.creatorSessionId, targetSession)
    assert.equal(child?.workspaceId, 'repo::C:/work/validador')
    assert.equal(child?.source, 'delegation')
    assert.equal(result.flow?.ownerBotId, 'bot-team-lead')
    assert.equal(result.flow?.ownerBotName, 'Team Lead')
    assert.equal(result.flow?.executorBotId, 'bot-validador')
    assert.equal(result.flow?.executorBotName, 'Validador Entregas')
    assert.equal(result.flow?.hasHandoff, true)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('item-insights-reader: 2º salto descobre Validador (edge) e Auditor (mensagem) a partir da sessão delegada', async () => {
  const fx = createFixture()
  try {
    const ownerSession = '11111111-1111-4111-8111-111111111111'
    const devSession = '22222222-2222-4222-8222-222222222222'
    const valSession = '33333333-3333-4333-8333-333333333333'
    const audSession = '44444444-4444-4444-8444-444444444444'
    const handoffMsg = 'msg_handoff176'
    const valMsg = 'msg_val176'
    const audMsg = 'msg_aud176'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team Lead' })
    insertBotRecord(fx, { folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev' })
    insertBotRecord(fx, {
      folder: 'validador-entregas',
      id: 'bot-val',
      name: 'Validador Entregas'
    })
    insertBotRecord(fx, { folder: 'auditor', id: 'bot-aud', name: 'Auditor' })
    insertItem(fx, {
      uid: 'uid-176',
      number: 176,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Handoff 2º salto',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(12, 0, 0),
      lastActivityAtMs: T(12, 0, 0)
    })
    insertLink(fx, 'uid-176', 'file', `file:${handoffMsg}`)
    insertMessage(fx, {
      id: handoffMsg,
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Delegar implementação',
      type: 'handoff',
      createdAtMs: T(11, 0, 0)
    })
    // Validador descoberto por edge de worker_dock_delegations.
    insertMessage(fx, {
      id: valMsg,
      from: `orca_session_id:${devSession}`,
      to: `orca_session_id:${valSession}`,
      subject: 'Validar entrega R1 — Item #176',
      type: 'handoff',
      createdAtMs: T(11, 20, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: devSession,
      messageId: handoffMsg,
      lastAtMs: T(11, 0, 0)
    })
    insertDelegation(fx, {
      source: devSession,
      target: valSession,
      messageId: valMsg,
      lastAtMs: T(11, 20, 0)
    })
    // Auditor descoberto só pela mensagem (type=question) saindo da sessão delegada.
    insertMessage(fx, {
      id: audMsg,
      from: `orca_session_id:${devSession}`,
      to: `orca_session_id:${audSession}`,
      subject: 'Auditar entrega R1 — Item #176',
      type: 'question',
      createdAtMs: T(11, 40, 0)
    })

    const result = await readItemInsights(
      { itemNumber: 176 },
      {
        paths: fx.paths,
        nowMs: T(12, 0, 0),
        homedir: fx.dir,
        sessionBots: {
          [devSession]: { botId: 'bot-dev', botName: 'Orca-Dev' },
          [valSession]: { botId: 'bot-val', botName: 'Validador Entregas' },
          [audSession]: { botId: 'bot-aud', botName: 'Auditor' }
        }
      }
    )
    assert.equal(result.found, true)
    const handoffs = result.handoffs ?? []
    assert.deepEqual(
      handoffs.map((handoff) => [
        handoff.sessionId,
        handoff.depth,
        handoff.messageId,
        handoff.sourceSessionId,
        handoff.targetBotName,
        handoff.createdAtMs
      ]),
      [
        [devSession, 1, handoffMsg, ownerSession, 'Orca-Dev', T(11, 0, 0)],
        [valSession, 2, valMsg, devSession, 'Validador Entregas', T(11, 20, 0)],
        [audSession, 2, audMsg, devSession, 'Auditor', T(11, 40, 0)]
      ]
    )
    const valHandoff = handoffs.find((handoff) => handoff.sessionId === valSession)
    const audHandoff = handoffs.find((handoff) => handoff.sessionId === audSession)
    assert.equal(valHandoff?.parentSessionId, devSession)
    assert.equal(valHandoff?.targetBotId, 'bot-val')
    assert.equal(audHandoff?.parentSessionId, devSession)
    assert.equal(audHandoff?.targetBotId, 'bot-aud')
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('item-insights-reader: handoff degrada sem inventar bot quando destino não existe em bots', async () => {
  const fx = createFixture()
  try {
    const ownerSession = 'aaaaaaaa-1111-4111-8111-111111111111'
    const targetSession = 'bbbbbbbb-2222-4222-8222-222222222222'
    const childSession = 'cccccccc-3333-4333-8333-333333333333'
    const childDispatch = 'ctx_fa11ba'
    const handoffMsg = 'msg_handoff2'
    insertItem(fx, {
      uid: 'uid-162',
      number: 162,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Handoff sem bot cadastrado',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(12, 0, 0),
      lastActivityAtMs: T(12, 0, 0)
    })
    insertLink(fx, 'uid-162', 'file', `file:${handoffMsg}`)
    insertMessage(fx, {
      id: handoffMsg,
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${targetSession}`,
      subject: 'Handoff para bot desconhecido',
      type: 'handoff',
      createdAtMs: T(11, 0, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: targetSession,
      messageId: handoffMsg,
      lastAtMs: T(11, 0, 0)
    })
    insertDomainRecord(fx, targetSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\athos\\.orca\\bots\\bot-inexistente' }
    })
    insertContext(fx, {
      id: childDispatch,
      sessionId: childSession,
      creatorSessionId: targetSession,
      dispatchedAtMs: T(11, 5, 0),
      completedAtMs: T(11, 35, 0)
    })

    const result = await readItemInsights(
      { itemNumber: 162 },
      { paths: fx.paths, nowMs: T(12, 0, 0), bots: [] }
    )
    assert.equal(result.ownerBotId, 'bot-team-lead')
    assert.equal(result.ownerBotName, undefined)
    assert.equal(result.handoffs?.length, 1)
    const handoff = result.handoffs?.[0]
    assert.equal(handoff?.sessionId, targetSession)
    assert.equal(handoff?.chatId, targetSession)
    assert.equal(handoff?.messageId, handoffMsg)
    assert.equal(handoff?.targetBotId, undefined)
    assert.equal(handoff?.targetBotName, undefined)
    assert.equal(handoff?.botId, undefined)
    assert.deepEqual(handoff?.workerDispatchIds, [childDispatch])
    assert.equal(handoff?.workers[0]?.dispatchId, childDispatch)
    assert.equal(result.flow?.hasHandoff, false)
    assert.equal(result.flow?.executorBotId, undefined)
    assert.equal(result.flow?.executorBotName, undefined)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 178: item aberto mantém cadeia handoff 2º salto mesmo com dispatch criado pelo bot delegado e separa tempo corrido/ativo', async () => {
  const fx = createFixture()
  try {
    const ownerSession = '11111111-1111-4111-8111-111111111111'
    const devSession = '22222222-2222-4222-8222-222222222222'
    const valSession = '33333333-3333-4333-8333-333333333333'
    const workerSession = '44444444-4444-4444-8444-444444444444'
    const handoffMsg = 'msg_handoff178'
    const valMsg = 'msg_val178'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team Lead' })
    insertBotRecord(fx, { folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev' })
    insertBotRecord(fx, { folder: 'validador-entregas', id: 'bot-val', name: 'Validador Entregas' })
    insertItem(fx, {
      uid: 'uid-177',
      number: 177,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Item aberto com cadeia real',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(11, 0, 0),
      lastActivityAtMs: T(11, 0, 0)
    })
    insertLink(fx, 'uid-177', 'file', `file:${handoffMsg}`)
    insertLink(fx, 'uid-177', 'dispatch', 'ctx_devwork177')
    insertMessage(fx, {
      id: handoffMsg,
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Delegar execução',
      type: 'handoff',
      createdAtMs: T(11, 10, 0)
    })
    insertMessage(fx, {
      id: valMsg,
      from: `orca_session_id:${devSession}`,
      to: `orca_session_id:${valSession}`,
      subject: 'Validar entrega — Item #177',
      type: 'handoff',
      createdAtMs: T(11, 40, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: devSession,
      messageId: handoffMsg,
      lastAtMs: T(11, 10, 0)
    })
    insertDelegation(fx, {
      source: devSession,
      target: valSession,
      messageId: valMsg,
      lastAtMs: T(11, 40, 0)
    })
    // Dispatch do item criado pelo próprio bot delegado (antes virava raiz e matava o handoff).
    insertContext(fx, {
      id: 'ctx_devwork177',
      sessionId: workerSession,
      creatorSessionId: devSession,
      dispatchedAtMs: T(11, 35, 0),
      completedAtMs: T(12, 20, 0),
      status: 'completed'
    })
    insertDomainRecord(fx, devSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\orca-dev' }
    })
    insertDomainRecord(fx, valSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\validador-entregas' }
    })

    const result = await readItemInsights(
      { itemNumber: 177 },
      {
        paths: fx.paths,
        nowMs: T(13, 0, 0),
        homedir: fx.dir,
        sessionBots: {
          [devSession]: { botId: 'bot-dev', botName: 'Orca-Dev' },
          [valSession]: { botId: 'bot-val', botName: 'Validador Entregas' }
        }
      }
    )
    assert.equal(result.found, true)
    const handoffs = result.handoffs ?? []
    assert.deepEqual(
      handoffs.map((handoff) => [handoff.sessionId, handoff.depth]),
      [
        [devSession, 1],
        [valSession, 2]
      ]
    )
    assert.equal(result.time.windowEndMs, T(13, 0, 0))
    assert.equal(result.time.totalMs, 3 * 3_600_000)
    assert.equal(result.time.toolActiveDurationMs, 45 * 60_000)
    assert.notEqual(result.time.totalMs, result.time.toolActiveDurationMs)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 179 edge 2: handoff paralelo de outro assunto é descartado no leitor', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    const ownerSession = '11111111-1111-4111-8111-111111111111'
    const devSession = '22222222-2222-4222-8222-222222222222'
    const intruderSession = '33333333-3333-4333-8333-333333333333'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team Lead' })
    insertBotRecord(fx, { folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev' })
    insertBotRecord(fx, { folder: 'outro-bot', id: 'bot-outro', name: 'Outro Bot' })
    insertItem(fx, {
      uid: 'uid-179',
      number: 179,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Filtro de handoff intruso',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(12, 0, 0),
      lastActivityAtMs: T(12, 0, 0)
    })
    insertLink(fx, 'uid-179', 'file', 'file:msg_root179')
    insertMessage(fx, {
      id: 'msg_root179',
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Delegar execução do Item #179',
      type: 'handoff',
      createdAtMs: T(11, 0, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: devSession,
      messageId: 'msg_root179',
      lastAtMs: T(11, 0, 0)
    })
    insertContext(fx, {
      id: 'ctx_dev179',
      sessionId: '44444444-4444-4444-8444-444444444444',
      creatorSessionId: devSession,
      status: 'completed',
      dispatchedAtMs: T(11, 1, 0),
      completedAtMs: T(11, 30, 0),
      originRef: 'bot-item:uid-179'
    })
    insertMessage(fx, {
      id: 'msg_intruder179',
      from: `orca_session_id:${devSession}`,
      to: `orca_session_id:${intruderSession}`,
      subject: 'Diretriz permanente do Athos: sempre responda em pt-BR',
      type: 'handoff',
      createdAtMs: T(11, 10, 0)
    })
    const result = await readItemInsights(
      { itemNumber: 179 },
      {
        paths: fx.paths,
        nowMs: T(12, 0, 0),
        homedir: fx.dir,
        sessionBots: {
          [devSession]: { botId: 'bot-dev', botName: 'Orca-Dev' },
          [intruderSession]: { botId: 'bot-outro', botName: 'Outro Bot' }
        }
      }
    )
    assert.equal(result.found, true)
    assert.deepEqual(
      (result.handoffs ?? []).map((handoff) => handoff.sessionId),
      [devSession]
    )
    assert.equal(result.workers.total, 1)
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 179 edge 3: sessão delegada sem nome no subject resolve bot real por path/id', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    const ownerSession = '11111111-1111-4111-8111-111111111111'
    const devSession = '22222222-2222-4222-8222-222222222222'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team Lead' })
    insertBotRecord(fx, { folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev' })
    insertItem(fx, {
      uid: 'uid-163',
      number: 163,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Identidade real do bot delegado',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(11, 0, 0),
      lastActivityAtMs: T(11, 0, 0)
    })
    insertLink(fx, 'uid-163', 'file', 'file:msg_botid')
    insertMessage(fx, {
      id: 'msg_botid',
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Handoff para execução',
      type: 'handoff',
      createdAtMs: T(10, 30, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: devSession,
      messageId: 'msg_botid',
      lastAtMs: T(10, 30, 0)
    })
    insertDomainRecord(fx, devSession, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\orca-dev' }
    })
    const result = await readItemInsights(
      { itemNumber: 163 },
      { paths: fx.paths, nowMs: T(11, 0, 0), homedir: fx.dir }
    )
    assert.equal(result.found, true)
    const handoff = result.handoffs?.[0]
    assert.ok(handoff)
    assert.equal(handoff?.targetBotId, 'bot-dev')
    assert.equal(handoff?.targetBotName, 'Orca-Dev')
    assert.equal(handoff?.targetBotFolder, 'orca-dev')
    assert.notEqual(handoff?.targetBotName, 'Handoff')
    assert.equal(result.flow?.executorBotName, 'Orca-Dev')
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 181 isolamento: itens #179 e #180 no mesmo Home Chat não vazam workers nem contagem para o #180', async () => {
  const fx = createFixture({ withOpencode: false })
  try {
    const ownerSession = '11111111-1111-4111-8111-111111111111'
    const devSession = '22222222-2222-4222-8222-222222222222'
    const workerSession = '44444444-4444-4444-8444-444444444444'
    insertItem(fx, {
      uid: 'uid-179',
      number: 179,
      chatId: ownerSession,
      title: 'Item anterior',
      createdAtMs: T(10, 0, 0),
      closedAtMs: T(12, 0, 0),
      updatedAtMs: T(12, 0, 0),
      lastActivityAtMs: T(12, 0, 0)
    })
    insertItem(fx, {
      uid: 'uid-180',
      number: 180,
      chatId: ownerSession,
      title: 'Item atual',
      createdAtMs: T(13, 0, 0),
      updatedAtMs: T(15, 0, 0),
      lastActivityAtMs: T(15, 0, 0)
    })
    insertLink(fx, 'uid-179', 'file', 'file:msg_root179')
    insertLink(fx, 'uid-180', 'file', 'file:msg_root180')
    insertMessage(fx, {
      id: 'msg_root179',
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Delegar Item #179',
      type: 'handoff',
      createdAtMs: T(10, 30, 0)
    })
    insertMessage(fx, {
      id: 'msg_root180',
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Delegar Item #180',
      type: 'handoff',
      createdAtMs: T(13, 5, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: devSession,
      messageId: 'msg_root179',
      lastAtMs: T(10, 30, 0)
    })
    insertDelegation(fx, {
      source: ownerSession,
      target: devSession,
      messageId: 'msg_root180',
      lastAtMs: T(13, 5, 0)
    })
    insertTask(fx, { id: 'task_179a', title: 'Item 179 Frente A: entregar' })
    insertTask(fx, { id: 'task_179b', title: 'Frente B: retoque antigo' })
    insertTask(fx, { id: 'task_179c', title: 'Item 179 Micro-fix' })
    insertTask(fx, { id: 'task_180a', title: 'Item 180 Frente A: executar dados' })
    insertContext(fx, {
      id: 'ctx_179a',
      taskId: 'task_179a',
      sessionId: workerSession,
      creatorSessionId: devSession,
      status: 'completed',
      dispatchedAtMs: T(10, 35, 0),
      completedAtMs: T(10, 50, 0),
      originRef: 'bot-item:uid-179'
    })
    insertContext(fx, {
      id: 'ctx_179b',
      taskId: 'task_179b',
      sessionId: workerSession,
      creatorSessionId: devSession,
      status: 'completed',
      dispatchedAtMs: T(11, 0, 0),
      completedAtMs: T(11, 20, 0)
    })
    insertContext(fx, {
      id: 'ctx_179c',
      taskId: 'task_179c',
      sessionId: workerSession,
      creatorSessionId: devSession,
      status: 'completed',
      dispatchedAtMs: T(13, 15, 0),
      completedAtMs: T(13, 25, 0)
    })
    insertContext(fx, {
      id: 'ctx_180a',
      taskId: 'task_180a',
      sessionId: workerSession,
      creatorSessionId: devSession,
      status: 'completed',
      dispatchedAtMs: T(13, 10, 0),
      completedAtMs: T(13, 30, 0),
      originRef: 'bot-item:uid-180'
    })

    const result = await readItemInsights(
      { itemNumber: 180 },
      { paths: fx.paths, nowMs: T(15, 0, 0), bots: [] }
    )
    assert.equal(result.found, true)
    assert.equal(result.workers.total, 1)
    assert.deepEqual(
      result.workers.items.map((worker) => worker.dispatchId),
      ['ctx_180a']
    )
    assert.equal(result.triage.detectedWorkersCount, 1)
    for (const handoff of result.handoffs ?? []) {
      assert.equal(handoff.workerDispatchIds.includes('ctx_179a'), false)
      assert.equal(handoff.workerDispatchIds.includes('ctx_179b'), false)
      assert.equal(handoff.workerDispatchIds.includes('ctx_179c'), false)
    }
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})

test('Item 188: readItemInsights preenche readers reais por skill e arquivo (workers OpenCode + bots Antigravity)', async () => {
  const fx = createFixture()
  try {
    const ownerSession = '11111111-1880-4111-8111-111111111111'
    const devSession = '22222222-1880-4222-8222-222222222222'
    const valSession = '33333333-1880-4333-8333-333333333333'
    const w1Session = '44444444-1880-4444-8444-444444444444'
    const w2Session = '55555555-1880-4555-8555-555555555555'
    const handoffMsg = 'msg_handoff188'
    const valMsg = 'msg_val188'
    insertBotRecord(fx, { folder: 'team-lead', id: 'bot-team-lead', name: 'Team lead' })
    insertBotRecord(fx, { folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev' })
    insertBotRecord(fx, { folder: 'validador-entregas', id: 'bot-val', name: 'Validador Entregas' })
    insertItem(fx, {
      uid: 'uid-188',
      number: 188,
      ownerBotId: 'bot-team-lead',
      chatId: ownerSession,
      title: 'Readers por skill',
      createdAtMs: T(10, 0, 0),
      updatedAtMs: T(12, 0, 0),
      lastActivityAtMs: T(12, 0, 0)
    })
    insertLink(fx, 'uid-188', 'file', `file:${handoffMsg}`)
    insertMessage(fx, {
      id: handoffMsg,
      from: `orca_session_id:${ownerSession}`,
      to: `orca_session_id:${devSession}`,
      subject: 'Delegar implementacao Item #188',
      type: 'handoff',
      createdAtMs: T(11, 0, 0)
    })
    insertMessage(fx, {
      id: valMsg,
      from: `orca_session_id:${devSession}`,
      to: `orca_session_id:${valSession}`,
      subject: 'Validar entrega — Item #188',
      type: 'handoff',
      createdAtMs: T(11, 20, 0)
    })
    insertDelegation(fx, { source: ownerSession, target: devSession, messageId: handoffMsg, lastAtMs: T(11, 0, 0) })
    insertDelegation(fx, { source: devSession, target: valSession, messageId: valMsg, lastAtMs: T(11, 20, 0) })
    insertDomainRecord(fx, ownerSession, {
      provider: 'antigravity',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\team-lead', botName: 'Team lead' },
      providerHandleChain: [{ handle: { nativeId: 'agy-owner-188' } }]
    })
    insertDomainRecord(fx, devSession, {
      provider: 'antigravity',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\orca-dev', botName: 'Orca-Dev' },
      providerHandleChain: [{ handle: { nativeId: 'agy-dev-188' } }]
    })
    insertDomainRecord(fx, valSession, {
      provider: 'antigravity',
      location: { launchDirectory: 'C:\\Users\\u\\.orca\\bots\\validador-entregas', botName: 'Validador Entregas' },
      providerHandleChain: [{ handle: { nativeId: 'agy-val-188' } }]
    })
    insertTask(fx, { id: 'task_188a', title: 'Estagio 1/2: Dados', spec: 'Implementar dados.' })
    insertTask(fx, { id: 'task_188b', title: 'Estagio 2/2: Testes', spec: 'Implementar testes.' })
    insertContext(fx, {
      id: 'ctx_r188a',
      taskId: 'task_188a',
      sessionId: w1Session,
      creatorSessionId: ownerSession,
      dispatchedAtMs: T(10, 2, 0),
      completedAtMs: T(10, 20, 0),
      originRef: 'bot-item:uid-188'
    })
    insertContext(fx, {
      id: 'ctx_r188b',
      taskId: 'task_188b',
      sessionId: w2Session,
      creatorSessionId: ownerSession,
      dispatchedAtMs: T(10, 25, 0),
      completedAtMs: T(10, 50, 0),
      originRef: 'bot-item:uid-188'
    })
    insertFacts(fx, 'ctx_r188a', 'opencode-go/deepseek-v4.1-flash#high')
    insertFacts(fx, 'ctx_r188b', 'opencode-go/deepseek-v4.1-flash#high')
    insertDomainRecord(fx, w1Session, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\work\\repo' },
      providerHandleChain: [{ handle: { nativeId: 'ses_r188_1' } }]
    })
    insertDomainRecord(fx, w2Session, {
      provider: 'opencode',
      location: { launchDirectory: 'C:\\work\\repo' },
      providerHandleChain: [{ handle: { nativeId: 'ses_r188_2' } }]
    })
    insertOpencodeSession(fx, 'ses_r188_1', { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' })
    insertOpencodeSession(fx, 'ses_r188_2', { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' })
    insertOpencodePart(fx, 'p_r188_1', 'ses_r188_1', T(10, 5, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: 'C:\\Users\\u\\.agents\\skills\\clean-code\\SKILL.md' },
        output: 'x'.repeat(15_000),
        metadata: { truncated: false }
      }
    })
    insertOpencodePart(fx, 'p_r188_2', 'ses_r188_2', T(10, 30, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: 'C:\\Users\\u\\.agents\\skills\\clean-code\\SKILL.md' },
        output: 'x'.repeat(12_000),
        metadata: { truncated: false }
      }
    })
    insertOpencodePart(fx, 'p_r188_3', 'ses_r188_1', T(10, 6, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: 'C:\\Repo\\Docs\\BIG_188.md' },
        output: 'a'.repeat(33 * 1024),
        metadata: { truncated: false }
      }
    })
    insertOpencodePart(fx, 'p_r188_4', 'ses_r188_2', T(10, 31, 0), {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: 'C:/repo/docs/big_188.md' },
        output: 'b'.repeat(34 * 1024),
        metadata: { truncated: false }
      }
    })
    const writeTranscript = (hash: string, nativeId: string, rows: Record<string, unknown>[]): void => {
      const file = path.join(fx.dir, 'agy-sessions', hash, 'brain', nativeId, '.system_generated', 'logs', 'transcript.jsonl')
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`, 'utf8')
    }
    writeTranscript('hash-owner', 'agy-owner-188', [
      {
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: isoUtc(T(10, 5, 0)),
        tool_calls: [{ name: 'read_file', args: { Path: 'C:\\Users\\u\\.agents\\skills\\clean-code\\SKILL.md' } }]
      },
      {
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: isoUtc(T(9, 0, 0)),
        tool_calls: [{ name: 'view_file', args: { path: '/home/u/.agents/skills/seo-fundamentals/SKILL.md' } }]
      },
      {
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: isoUtc(T(10, 6, 0)),
        tool_calls: [{ name: 'bash', args: { command: 'ls' } }]
      }
    ])
    writeTranscript('hash-dev', 'agy-dev-188', [
      {
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: isoUtc(T(11, 10, 0)),
        tool_calls: [{ name: 'read_file', args: { path: '"/home/u/.agents/skills/clean-code/SKILL.md"' } }]
      }
    ])
    writeTranscript('hash-val', 'agy-val-188', [
      {
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: isoUtc(T(11, 30, 0)),
        tool_calls: [{ name: 'view_file', args: { filePath: 'C:\\skills\\verify-changes\\SKILL.md' } }]
      }
    ])

    const result = await readItemInsights(
      { itemNumber: 188 },
      {
        paths: fx.paths,
        nowMs: T(13, 0, 0),
        homedir: fx.dir,
        antigravitySessionsDir: path.join(fx.dir, 'agy-sessions')
      }
    )
    assert.equal(result.found, true)
    assert.equal(result.unavailable?.includes('antigravity-skills') ?? false, false)
    assert.equal(result.workers.total, 2)
    const ownerRead = result.skills.read.find((entry) => entry.reader?.kind === 'principal')
    assert.deepEqual(ownerRead?.reader, {
      label: 'Team lead',
      kind: 'principal',
      nodeId: 'root',
      sessionId: ownerSession,
      botId: 'bot-team-lead',
      botName: 'Team lead'
    })
    assert.equal(ownerRead?.name, 'clean-code')
    assert.equal(ownerRead?.outputBytes, 0)
    assert.equal(ownerRead?.truncated50k, false)
    assert.equal(result.skills.read.some((entry) => entry.name === 'seo-fundamentals'), false)
    const devRead = result.skills.read.find((entry) => entry.reader?.kind === 'handoff')
    assert.deepEqual(devRead?.reader, {
      label: 'Orca-Dev',
      kind: 'handoff',
      nodeId: `handoff:${devSession}`,
      sessionId: devSession,
      botId: 'bot-dev',
      botName: 'Orca-Dev'
    })
    const valRead = result.skills.read.find((entry) => entry.reader?.kind === 'validator')
    assert.deepEqual(valRead?.reader, {
      label: 'Validador Entregas',
      kind: 'validator',
      nodeId: `validator:${valSession}`,
      sessionId: valSession,
      botId: 'bot-val',
      botName: 'Validador Entregas'
    })
    assert.equal(valRead?.name, 'verify-changes')
    const cleanCode = result.skills.comparison.find((entry) => entry.name === 'clean-code')
    assert.ok(cleanCode)
    assert.equal(cleanCode?.readCount, 4)
    assert.deepEqual(
      cleanCode?.readers?.map((entry) => [entry.kind, entry.label, entry.nodeId]),
      [
        ['worker', 'W#1', 'worker:ctx_r188a'],
        ['worker', 'W#2', 'worker:ctx_r188b'],
        ['principal', 'Team lead', 'root'],
        ['handoff', 'Orca-Dev', `handoff:${devSession}`]
      ]
    )
    const verify = result.skills.comparison.find((entry) => entry.name === 'verify-changes')
    assert.equal(verify?.status, 'extra')
    assert.deepEqual(verify?.readers?.map((entry) => [entry.kind, entry.label]), [
      ['validator', 'Validador Entregas']
    ])
    assert.equal(result.skills.longReads.length, 1)
    const bigRead = result.skills.longReads[0]
    assert.equal(bigRead.count, 2)
    assert.deepEqual(bigRead.sources, ['W#1', 'W#2'])
    assert.deepEqual(
      bigRead.readers?.map((entry) => [entry.label, entry.kind, entry.nodeId]),
      [
        ['W#1', 'worker', 'worker:ctx_r188a'],
        ['W#2', 'worker', 'worker:ctx_r188b']
      ]
    )
  } finally {
    fx.close()
    rmSync(fx.dir, { recursive: true, force: true })
  }
})
