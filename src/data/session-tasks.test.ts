// Regressão da camada de checklists de tarefas das sessões (update_steps/todowrite):
// normalização, truncamento, pós-/clear real em SQLite e degradação silenciosa.
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import type { LocalUsageDbPaths } from './local-usage'
import { readLocalUsage } from './local-usage'
import {
  MAX_TASK_CHECKLIST_BLOCK_BYTES,
  MAX_TASK_CHECKLIST_STEPS,
  MAX_TASK_TITLE_CHARS,
  parseSessionTaskChecklist,
  readSessionTaskChecklists,
  readSessionTaskChecklistsFromDatabase
} from './session-tasks'

interface FixturePaths extends LocalUsageDbPaths {}

function fixturePaths(dir: string, domainFile = 'agent-session-domain.db'): FixturePaths {
  return {
    orchestrationDb: path.join(dir, 'orchestration.db'),
    botItemsDb: path.join(dir, 'bot-items.sqlite'),
    agentSessionDomainDb: path.join(dir, domainFile),
    opencodeDb: path.join(dir, 'opencode.db')
  }
}

function createDomainDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE IF NOT EXISTS journal_chat_state (
      session_id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT '',
      epoch TEXT,
      queue_clear_sequence INTEGER
    );
    CREATE TABLE IF NOT EXISTS journal_items (
      session_id TEXT NOT NULL,
      epoch TEXT NOT NULL,
      item_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      sequence INTEGER NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0,
      kind TEXT,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (session_id, epoch, item_id)
    );
  `)
  return db
}

function insertChatState(
  db: DatabaseSync,
  input: { sessionId: string; epoch: string; queueClearSequence?: number | null }
): void {
  db.prepare(
    'INSERT OR REPLACE INTO journal_chat_state (session_id, workspace_id, epoch, queue_clear_sequence) VALUES (?, ?, ?, ?)'
  ).run(input.sessionId, 'ws-test', input.epoch, input.queueClearSequence ?? null)
}

function insertToolCall(
  db: DatabaseSync,
  input: {
    sessionId: string
    epoch: string
    itemId: string
    ordinal: number
    sequence: number
    hidden?: boolean
    kind?: string
    toolName: string
    toolInput: unknown
    observedAt?: number | string | null
  }
): void {
  const payload = {
    itemId: input.itemId,
    revision: 1,
    ...(input.observedAt != null ? { observedAt: input.observedAt } : {}),
    body: {
      kind: input.kind ?? 'tool-call',
      callId: `call-${input.itemId}`,
      name: input.toolName,
      input: input.toolInput
    }
  }
  db.prepare(
    `INSERT INTO journal_items
       (session_id, epoch, item_id, ordinal, revision, sequence, hidden, kind, payload_json)
     VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`
  ).run(
    input.sessionId,
    input.epoch,
    input.itemId,
    input.ordinal,
    input.sequence,
    input.hidden ? 1 : 0,
    input.kind ?? 'tool-call',
    JSON.stringify(payload)
  )
}

test('session-tasks: todowrite mapeia content -> title, completed -> done e omite priority/output/metadata', () => {
  const parsed = parseSessionTaskChecklist(
    'todowrite',
    {
      todos: [
        {
          content: '  Revisar   PR\ncom calma  ',
          status: 'completed',
          priority: 'high',
          output: 'texto que não deve entrar',
          metadata: { secreto: true }
        },
        {
          content: 'Rodar testes finais',
          status: 'in_progress',
          priority: 'medium',
          output: 'saida',
          metadata: { id: 'm1' }
        },
        {
          content: 'Fechar item',
          status: 'pending',
          priority: 'low'
        }
      ]
    },
    1_700_000_000_500
  )
  assert.ok(parsed)
  assert.equal(parsed?.source, 'todowrite')
  assert.equal(parsed?.done, 1)
  assert.equal(parsed?.total, 3)
  assert.equal(parsed?.updatedAtMs, 1_700_000_000_500)
  assert.equal(parsed?.currentTitle, 'Rodar testes finais')
  assert.equal(parsed?.truncated, undefined)
  assert.deepEqual(parsed?.steps, [
    { title: 'Revisar PR com calma', status: 'done' },
    { title: 'Rodar testes finais', status: 'in_progress' },
    { title: 'Fechar item', status: 'pending' }
  ])
  const serialized = JSON.stringify(parsed)
  assert.equal(serialized.includes('priority'), false)
  assert.equal(serialized.includes('output'), false)
  assert.equal(serialized.includes('metadata'), false)
  assert.equal(serialized.includes('secreto'), false)
  assert.deepEqual(Object.keys(parsed?.steps?.[0] ?? {}).sort(), ['status', 'title'])

  const serializedInput = parseSessionTaskChecklist(
    'todowrite',
    JSON.stringify({
      todos: JSON.stringify([
        { content: 'Entrada serializada', status: 'completed' }
      ])
    }),
    '1700000001000'
  )
  assert.equal(serializedInput?.done, 1)
  assert.equal(serializedInput?.total, 1)
  assert.equal(serializedInput?.updatedAtMs, 1_700_000_001_000)
  assert.equal(serializedInput?.steps?.[0]?.title, 'Entrada serializada')
})

test('session-tasks: update_steps preserva os 5 status e status desconhecido vira pending', () => {
  const parsed = parseSessionTaskChecklist(
    'update_steps',
    {
      steps: [
        { title: 'Etapa concluída', status: 'done' },
        { title: 'Etapa ativa', status: 'in_progress' },
        { title: 'Etapa pendente', status: 'pending' },
        { title: 'Etapa pulada', status: 'skipped' },
        { title: 'Etapa falhou', status: 'failed' },
        { title: 'Status estranho', status: 'qualquer-coisa' },
        { title: 'Sem status' },
        { title: 'Completada legado', status: 'completed' }
      ]
    },
    1_700_000_002_000
  )
  assert.ok(parsed)
  assert.equal(parsed?.source, 'update_steps')
  assert.equal(parsed?.total, 8)
  assert.equal(parsed?.done, 2)
  assert.equal(parsed?.currentTitle, 'Etapa ativa')
  assert.deepEqual(
    parsed?.steps?.map((step) => step.status),
    ['done', 'in_progress', 'pending', 'skipped', 'failed', 'pending', 'pending', 'done']
  )
  assert.equal(parsed?.steps?.[0]?.title, 'Etapa concluída')

  const fromRow = parseSessionTaskChecklist({
    tool_name: 'update_steps',
    input_json: JSON.stringify({
      steps: [{ title: 'Via linha SQL', status: 'in_progress' }]
    }),
    observed_at_ms: 1_700_000_003_000
  })
  assert.equal(fromRow?.currentTitle, 'Via linha SQL')
  assert.equal(fromRow?.updatedAtMs, 1_700_000_003_000)
})

test('session-tasks: pós-/clear real em SQLite respeita queue_clear_sequence, epoch, hidden e ordem por ordinal', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-tasks-clear-'))
  const paths = fixturePaths(dir)
  const db = createDomainDb(paths.agentSessionDomainDb)
  const sessionA = '11111111-1111-4111-8111-111111111111'
  const sessionB = '22222222-2222-4222-8222-222222222222'
  const sessionC = '33333333-3333-4333-8333-333333333333'
  try {
    // A: checklist antigo antes do /clear não pode ressuscitar; o pós-/clear mais recente vence.
    insertChatState(db, { sessionId: sessionA, epoch: 'epoch-a', queueClearSequence: 100 })
    insertToolCall(db, {
      sessionId: sessionA,
      epoch: 'epoch-a',
      itemId: 'pre-clear',
      ordinal: 9,
      sequence: 90,
      toolName: 'todowrite',
      toolInput: { todos: [{ content: 'Antigo pré-clear', status: 'completed' }] },
      observedAt: 1_700_000_000_000
    })
    insertToolCall(db, {
      sessionId: sessionA,
      epoch: 'epoch-a',
      itemId: 'post-clear-old',
      ordinal: 2,
      sequence: 100,
      toolName: 'todowrite',
      toolInput: { todos: [{ content: 'Pós-clear ordinal 2', status: 'pending' }] },
      observedAt: 1_700_000_001_000
    })
    insertToolCall(db, {
      sessionId: sessionA,
      epoch: 'epoch-a',
      itemId: 'post-clear-new',
      ordinal: 3,
      sequence: 120,
      toolName: 'update_steps',
      toolInput: {
        steps: [
          { title: 'Pós-clear atual', status: 'in_progress' },
          { title: 'Próxima', status: 'pending' }
        ]
      },
      observedAt: 1_700_000_002_000
    })
    // B: só existe checklist anterior ao /clear -> ausente.
    insertChatState(db, { sessionId: sessionB, epoch: 'epoch-b', queueClearSequence: 500 })
    insertToolCall(db, {
      sessionId: sessionB,
      epoch: 'epoch-b',
      itemId: 'b-pre',
      ordinal: 50,
      sequence: 499,
      toolName: 'todowrite',
      toolInput: { todos: [{ content: 'Não deve aparecer', status: 'completed' }] }
    })
    // C: epoch antigo com ordinal maior não pode vencer o epoch atual; hidden também não.
    insertChatState(db, { sessionId: sessionC, epoch: 'epoch-current', queueClearSequence: null })
    insertToolCall(db, {
      sessionId: sessionC,
      epoch: 'epoch-old',
      itemId: 'c-old-epoch',
      ordinal: 99,
      sequence: 30,
      toolName: 'todowrite',
      toolInput: { todos: [{ content: 'Epoch errado', status: 'completed' }] }
    })
    insertToolCall(db, {
      sessionId: sessionC,
      epoch: 'epoch-current',
      itemId: 'c-hidden',
      ordinal: 10,
      sequence: 31,
      hidden: true,
      toolName: 'todowrite',
      toolInput: { todos: [{ content: 'Oculto', status: 'done' }] }
    })
    insertToolCall(db, {
      sessionId: sessionC,
      epoch: 'epoch-current',
      itemId: 'c-current',
      ordinal: 1,
      sequence: 10,
      toolName: 'todowrite',
      toolInput: { todos: [{ content: 'Epoch atual', status: 'pending' }] }
    })
    insertToolCall(db, {
      sessionId: sessionC,
      epoch: 'epoch-current',
      itemId: 'c-not-tool',
      ordinal: 20,
      sequence: 32,
      kind: 'message',
      toolName: 'todowrite',
      toolInput: { todos: [{ content: 'Não é tool-call', status: 'done' }] }
    })

    const result = await readSessionTaskChecklists({
      paths,
      sessionIds: [
        `ORCA_SESSION_ID:${sessionA.toUpperCase()}`,
        sessionA,
        sessionB,
        sessionC
      ]
    })
    assert.deepEqual(Object.keys(result).sort(), [sessionA, sessionC].sort())
    assert.equal(result[sessionA]?.source, 'update_steps')
    assert.equal(result[sessionA]?.currentTitle, 'Pós-clear atual')
    assert.equal(result[sessionA]?.updatedAtMs, 1_700_000_002_000)
    assert.equal(result[sessionA]?.total, 2)
    assert.equal(result[sessionA]?.done, 0)
    assert.equal(result[sessionB], undefined)
    assert.equal(result[sessionC]?.source, 'todowrite')
    assert.equal(result[sessionC]?.steps?.[0]?.title, 'Epoch atual')
    assert.equal(result[sessionC]?.done, 0)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('session-tasks: truncamento em 12 etapas calcula done/total exatos e currentTitle após o corte', () => {
  const longTitle = (index: number) => `Etapa ${index + 1} ${'x'.repeat(260)}`
  const steps = Array.from({ length: 16 }, (_, index) => ({
    title: longTitle(index),
    status: index < 3 ? 'done' : index === 14 ? 'in_progress' : 'pending'
  }))
  const parsed = parseSessionTaskChecklist('update_steps', { steps }, 1_700_000_004_000)
  assert.ok(parsed)
  assert.equal(parsed?.done, 3)
  assert.equal(parsed?.total, 16)
  assert.equal(parsed?.steps?.length, MAX_TASK_CHECKLIST_STEPS)
  assert.equal(parsed?.steps?.length, 12)
  assert.equal(parsed?.truncated, true)
  assert.equal(parsed?.currentTitle?.length, MAX_TASK_TITLE_CHARS)
  assert.equal(parsed?.currentTitle?.endsWith('…'), true)
  assert.equal(parsed?.currentTitle?.startsWith('Etapa 15 '), true)
  assert.equal(parsed?.steps?.[0]?.title.length, MAX_TASK_TITLE_CHARS)
  assert.equal(parsed?.steps?.[0]?.title.endsWith('…'), true)
  assert.equal(parsed?.steps?.[11]?.title.startsWith('Etapa 12 '), true)

  const exact = parseSessionTaskChecklist('update_steps', {
    steps: Array.from({ length: 12 }, (_, index) => ({
      title: `Curta ${index + 1}`,
      status: index === 11 ? 'in_progress' : 'pending'
    }))
  })
  assert.equal(exact?.total, 12)
  assert.equal(exact?.steps?.length, 12)
  assert.equal(exact?.truncated, undefined)
  assert.equal(exact?.currentTitle, 'Curta 12')
  assert.equal(MAX_TASK_CHECKLIST_BLOCK_BYTES, 32 * 1024)
})

test('session-tasks: edge cases negativos degradam sem lançar', async () => {
  assert.equal(parseSessionTaskChecklist('todowrite', { todos: [] }), undefined)
  assert.equal(parseSessionTaskChecklist('todowrite', { todos: 'não é json' }), undefined)
  assert.equal(parseSessionTaskChecklist('todowrite', { todos: {} }), undefined)
  assert.equal(parseSessionTaskChecklist('outra_tool', { todos: [{ content: 'x' }] }), undefined)
  assert.equal(parseSessionTaskChecklist('todowrite', undefined), undefined)
  assert.equal(parseSessionTaskChecklist(undefined), undefined)
  assert.equal(
    parseSessionTaskChecklist('todowrite', {
      todos: [{ content: '   ', status: 'done' }, { content: '', status: 'done' }, null, 42]
    }),
    undefined
  )
  const filtered = parseSessionTaskChecklist('todowrite', {
    todos: [
      { content: '   ', status: 'done' },
      { content: 'Válida', status: 'desconhecido', priority: 'high' }
    ]
  })
  assert.equal(filtered?.total, 1)
  assert.equal(filtered?.steps?.[0]?.status, 'pending')

  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-tasks-edge-'))
  try {
    const missing = await readSessionTaskChecklists({
      paths: fixturePaths(dir, 'missing.db'),
      sessionIds: ['sess-1']
    })
    assert.deepEqual(missing, {})

    const corruptFile = path.join(dir, 'corrupt.db')
    writeFileSync(corruptFile, 'isto não é um banco sqlite')
    const corrupt = await readSessionTaskChecklists({
      paths: fixturePaths(dir, 'corrupt.db'),
      sessionIds: ['sess-1']
    })
    assert.deepEqual(corrupt, {})

    const noTablesFile = path.join(dir, 'no-tables.db')
    const noTablesDb = new DatabaseSync(noTablesFile)
    noTablesDb.exec('CREATE TABLE outra_coisa (id TEXT)')
    noTablesDb.close()
    const noTables = await readSessionTaskChecklists({
      paths: fixturePaths(dir, 'no-tables.db'),
      sessionIds: ['sess-1']
    })
    assert.deepEqual(noTables, {})

    const malformedFile = path.join(dir, 'malformed.db')
    const malformedDb = createDomainDb(malformedFile)
    insertChatState(malformedDb, { sessionId: 'sess-input', epoch: 'e1' })
    insertToolCall(malformedDb, {
      sessionId: 'sess-input',
      epoch: 'e1',
      itemId: 'bad-input',
      ordinal: 1,
      sequence: 1,
      toolName: 'todowrite',
      toolInput: '{isto não é json'
    })
    insertChatState(malformedDb, { sessionId: 'sess-ok', epoch: 'e1' })
    insertToolCall(malformedDb, {
      sessionId: 'sess-ok',
      epoch: 'e1',
      itemId: 'ok',
      ordinal: 1,
      sequence: 1,
      toolName: 'todowrite',
      toolInput: { todos: [{ content: 'OK mesmo com vizinho ruim', status: 'completed' }] }
    })
    const malformed = await readSessionTaskChecklists({
      paths: fixturePaths(dir, 'malformed.db'),
      sessionIds: ['sess-input', 'sess-ok', 'sess-inexistente']
    })
    assert.equal(malformed['sess-input'], undefined)
    assert.equal(malformed['sess-inexistente'], undefined)
    assert.equal(malformed['sess-ok']?.done, 1)
    assert.equal(malformed['sess-ok']?.total, 1)
    assert.deepEqual(
      readSessionTaskChecklistsFromDatabase(malformedDb, ['sess-ok', 'sess-ok'])['sess-ok']?.done,
      1
    )
    malformedDb.close()
    assert.deepEqual(readSessionTaskChecklistsFromDatabase(null, ['sess-ok']), {})
    assert.deepEqual(await readSessionTaskChecklists({ paths: fixturePaths(dir), sessionIds: [] }), {})
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('session-tasks: readLocalUsage integra sessionTasks das sessões relevantes (chats/itens/contextos)', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-tasks-usage-'))
  const paths = fixturePaths(dir)
  const db = createDomainDb(paths.agentSessionDomainDb)
  const chatId = 'chat-home'
  const workerSessionId = 'sess-worker-1'
  try {
    insertChatState(db, { sessionId: chatId, epoch: 'e1' })
    insertToolCall(db, {
      sessionId: chatId,
      epoch: 'e1',
      itemId: 'home-1',
      ordinal: 1,
      sequence: 1,
      toolName: 'todowrite',
      toolInput: {
        todos: [
          { content: 'Primeira', status: 'completed' },
          { content: 'Segunda', status: 'in_progress' }
        ]
      },
      observedAt: 1_700_000_000_000
    })
    insertChatState(db, { sessionId: workerSessionId, epoch: 'e2' })
    insertToolCall(db, {
      sessionId: workerSessionId,
      epoch: 'e2',
      itemId: 'worker-1',
      ordinal: 1,
      sequence: 1,
      toolName: 'update_steps',
      toolInput: {
        steps: [
          { title: 'Worker etapa 1', status: 'done' },
          { title: 'Worker etapa 2', status: 'in_progress' }
        ]
      },
      observedAt: 1_700_000_005_000
    })
    const usage = await readLocalUsage({
      now: 1_700_000_010_000,
      paths,
      chatIds: [chatId],
      taskSessionIds: [workerSessionId],
      includeActivityFeed: false
    })
    assert.equal(usage.sessionTasks?.[chatId]?.done, 1)
    assert.equal(usage.sessionTasks?.[chatId]?.total, 2)
    assert.equal(usage.sessionTasks?.[chatId]?.source, 'todowrite')
    assert.equal(usage.sessionTasks?.[workerSessionId]?.currentTitle, 'Worker etapa 2')
    assert.equal(usage.sessionTasks?.[workerSessionId]?.source, 'update_steps')

    const missingUsage = await readLocalUsage({
      now: 1_700_000_010_000,
      paths: fixturePaths(dir, 'missing-domain.db'),
      chatIds: [chatId],
      includeActivityFeed: false
    })
    assert.equal(missingUsage.sessionTasks, undefined)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('session-tasks: MAX_TASK_TITLE_CHARS 200 preserva 145 chars e trunca apenas acima de 200 com …', () => {
  assert.equal(MAX_TASK_TITLE_CHARS, 200)
  const title145 = `Validar integração completa do card de bot com handoff ativo, tarefas de 200 caracteres e remoção do caret órfão no painel ${'x'.repeat(20)}`.padEnd(145, 'x').slice(0, 145)
  assert.equal(title145.length, 145)
  const parsed145 = parseSessionTaskChecklist('update_steps', {
    steps: [
      { title: title145, status: 'in_progress' },
      { title: 'Etapa curta', status: 'pending' }
    ]
  }, 1_700_000_004_000)
  assert.ok(parsed145)
  assert.equal(parsed145?.steps?.[0]?.title, title145)
  assert.equal(parsed145?.steps?.[0]?.title?.includes('…'), false)
  assert.equal(parsed145?.currentTitle, title145)

  const title250 = `${title145}${'z'.repeat(105)}`
  assert.equal(title250.length, 250)
  const parsed250 = parseSessionTaskChecklist('todowrite', {
    todos: [{ content: title250, status: 'in_progress' }]
  }, 1_700_000_004_000)
  assert.ok(parsed250)
  assert.equal(parsed250?.steps?.[0]?.title?.length, 200)
  assert.equal(parsed250?.steps?.[0]?.title?.endsWith('…'), true)
  assert.equal(parsed250?.currentTitle?.length, 200)
  assert.equal(parsed250?.currentTitle?.endsWith('…'), true)
})
