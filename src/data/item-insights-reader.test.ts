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

const T = (h: number, m: number, s: number, ms = 0): number =>
  Date.UTC(2026, 11, 23, h, m, s, ms)
const sqlUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 19).replace('T', ' ')
const isoUtc = (ms: number): string => new Date(ms).toISOString()
const roundPct = (ms: number, totalMs: number): number =>
  Math.round((ms / totalMs) * 1000) / 10

function createFixture(options: { withOpencode?: boolean } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-item-insights-'))
  const paths: LocalUsageDbPaths = {
    orchestrationDb: path.join(dir, 'orchestration.db'),
    botItemsDb: path.join(dir, 'bot-items.sqlite'),
    agentSessionDomainDb: path.join(dir, 'agent-session-domain.db'),
    opencodeDb: path.join(dir, 'opencode.db')
  }
  const botItemsDb = new DatabaseSync(paths.botItemsDb)
  botItemsDb.exec(`
    CREATE TABLE items (
      uid TEXT PRIMARY KEY,
      number INTEGER NOT NULL UNIQUE,
      owner_bot_id TEXT NOT NULL,
      chat_id TEXT,
      title TEXT,
      description TEXT,
      done_means TEXT,
      status TEXT,
      created_at INTEGER,
      updated_at INTEGER,
      closed_at INTEGER,
      last_activity_at INTEGER
    );
    CREATE TABLE item_links (
      item_uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      added_event INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (item_uid, kind, ref)
    );
    CREATE TABLE item_events (
      id INTEGER PRIMARY KEY,
      item_uid TEXT NOT NULL,
      kind TEXT NOT NULL,
      actor TEXT,
      data TEXT,
      mail TEXT,
      action INTEGER,
      created_at INTEGER NOT NULL
    );
  `)
  const orchDb = new DatabaseSync(paths.orchestrationDb)
  orchDb.exec(`
    CREATE TABLE dispatch_contexts (
      id TEXT PRIMARY KEY,
      task_id TEXT,
      assignee_handle TEXT,
      assignee_orca_session_id TEXT,
      creator_orca_session_id TEXT,
      status TEXT,
      dispatched_at TEXT,
      completed_at TEXT,
      created_at TEXT,
      origin_ref TEXT,
      for_message_id TEXT,
      progress_note TEXT
    );
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      task_title TEXT,
      display_name TEXT,
      spec TEXT,
      status TEXT,
      created_at TEXT,
      completed_at TEXT
    );
    CREATE TABLE worker_dock_facts (
      dispatch_id TEXT PRIMARY KEY,
      state TEXT,
      model TEXT
    );
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      from_handle TEXT NOT NULL,
      to_handle TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'status',
      thread_id TEXT,
      reply_to TEXT,
      created_at TEXT NOT NULL DEFAULT '',
      sequence INTEGER
    );
    CREATE TABLE worker_dispatches (
      dispatch_id TEXT PRIMARY KEY,
      state TEXT,
      worktree_id TEXT
    );
    CREATE TABLE worker_dock_delegations (
      source TEXT,
      target TEXT,
      last_at INTEGER,
      message_id TEXT
    );
    CREATE TABLE worker_terminal_resources (
      origin_dispatch_id TEXT,
      owner_dispatch_id TEXT,
      worktree_id TEXT
    );
  `)
  const domainDb = new DatabaseSync(paths.agentSessionDomainDb)
  domainDb.exec(`
    CREATE TABLE agent_session_records (
      session_id TEXT PRIMARY KEY,
      record_json TEXT NOT NULL
    );
  `)
  let opencodeDb: DatabaseSync | null = null
  if (options.withOpencode !== false) {
    opencodeDb = new DatabaseSync(paths.opencodeDb)
    opencodeDb.exec(`
      CREATE TABLE session (
        id TEXT PRIMARY KEY,
        directory TEXT,
        title TEXT,
        model TEXT
      );
      CREATE TABLE message (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        time_created INTEGER NOT NULL,
        data TEXT NOT NULL
      );
      CREATE TABLE part (
        id TEXT PRIMARY KEY,
        message_id TEXT,
        session_id TEXT NOT NULL,
        time_created INTEGER NOT NULL,
        data TEXT NOT NULL
      );
    `)
  }
  return {
    dir,
    paths,
    botItemsDb,
    orchDb,
    domainDb,
    opencodeDb,
    close() {
      for (const db of [opencodeDb, domainDb, orchDb, botItemsDb]) {
        try {
          db?.close()
        } catch {}
      }
    }
  }
}

type Fixture = ReturnType<typeof createFixture>

function insertItem(
  fx: Fixture,
  item: {
    uid: string
    number: number
    ownerBotId?: string
    chatId?: string
    title?: string
    status?: string
    createdAtMs?: number
    updatedAtMs?: number
    closedAtMs?: number
    lastActivityAtMs?: number
  }
): void {
  fx.botItemsDb
    .prepare(
      'INSERT INTO items (uid, number, owner_bot_id, chat_id, title, status, created_at, updated_at, closed_at, last_activity_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      item.uid,
      item.number,
      item.ownerBotId ?? 'bot-team-lead',
      item.chatId ?? 'chat-main',
      item.title ?? 'Item de teste',
      item.status ?? 'working',
      item.createdAtMs ?? T(10, 0, 0),
      item.updatedAtMs ?? item.lastActivityAtMs ?? T(10, 5, 0),
      item.closedAtMs ?? null,
      item.lastActivityAtMs ?? T(10, 5, 0)
    )
}

function insertEvent(
  fx: Fixture,
  event: { id: number; uid: string; kind: string; data?: unknown; createdAtMs?: number }
): void {
  fx.botItemsDb
    .prepare(
      'INSERT INTO item_events (id, item_uid, kind, data, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(
      event.id,
      event.uid,
      event.kind,
      JSON.stringify(event.data ?? {}),
      event.createdAtMs ?? T(10, 0, 0)
    )
}

function insertLink(fx: Fixture, uid: string, kind: string, ref: string): void {
  fx.botItemsDb
    .prepare('INSERT INTO item_links (item_uid, kind, ref) VALUES (?, ?, ?)')
    .run(uid, kind, ref)
}

function insertTask(
  fx: Fixture,
  task: { id: string; title?: string; spec?: string; createdAtMs?: number; completedAtMs?: number }
): void {
  fx.orchDb
    .prepare(
      'INSERT INTO tasks (id, task_title, display_name, spec, status, created_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      task.id,
      task.title ?? null,
      null,
      task.spec ?? '',
      'completed',
      task.createdAtMs !== undefined ? isoUtc(task.createdAtMs) : null,
      task.completedAtMs !== undefined ? isoUtc(task.completedAtMs) : null
    )
}

function insertContext(
  fx: Fixture,
  context: {
    id: string
    taskId?: string
    sessionId?: string
    creatorSessionId?: string
    status?: string
    dispatchedAtMs?: number
    completedAtMs?: number
    originRef?: string
  }
): void {
  fx.orchDb
    .prepare(
      'INSERT INTO dispatch_contexts (id, task_id, assignee_handle, assignee_orca_session_id, creator_orca_session_id, status, dispatched_at, completed_at, origin_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      context.id,
      context.taskId ?? null,
      `structworker_${context.id}`,
      context.sessionId ?? null,
      context.creatorSessionId ?? null,
      context.status ?? 'completed',
      context.dispatchedAtMs !== undefined ? sqlUtc(context.dispatchedAtMs) : null,
      context.completedAtMs !== undefined ? isoUtc(context.completedAtMs) : null,
      context.originRef ?? null
    )
}

function insertFacts(fx: Fixture, dispatchId: string, model: string, state = 'succeeded'): void {
  fx.orchDb
    .prepare('INSERT INTO worker_dock_facts (dispatch_id, state, model) VALUES (?, ?, ?)')
    .run(dispatchId, state, model)
}

function insertDomainRecord(fx: Fixture, sessionId: string, record: Record<string, unknown>): void {
  fx.domainDb
    .prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)')
    .run(sessionId, JSON.stringify(record))
}

function insertWorkerDispatch(
  fx: Fixture,
  dispatchId: string,
  worktreeId: string,
  state = 'running'
): void {
  fx.orchDb
    .prepare('INSERT INTO worker_dispatches (dispatch_id, state, worktree_id) VALUES (?, ?, ?)')
    .run(dispatchId, state, worktreeId)
}

function insertDelegation(
  fx: Fixture,
  edge: { source: string; target: string; messageId: string; lastAtMs?: number }
): void {
  fx.orchDb
    .prepare(
      'INSERT INTO worker_dock_delegations (source, target, last_at, message_id) VALUES (?, ?, ?, ?)'
    )
    .run(edge.source, edge.target, edge.lastAtMs ?? T(10, 0, 0), edge.messageId)
}

function insertBotRecord(
  fx: Fixture,
  bot: { folder: string; id: string; name: string; hostId?: string }
): void {
  const dir = path.join(fx.dir, '.orca', 'bots', bot.folder)
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    path.join(dir, 'bot.json'),
    JSON.stringify({ id: bot.id, name: bot.name, ...(bot.hostId ? { hostId: bot.hostId } : {}) }),
    'utf8'
  )
}

function insertMessage(
  fx: Fixture,
  message: {
    id: string
    from: string
    to: string
    subject: string
    body?: string
    type: string
    createdAtMs: number
    threadId?: string
    replyTo?: string
    sequence?: number
  }
): void {
  fx.orchDb
    .prepare(
      'INSERT INTO messages (id, from_handle, to_handle, subject, body, type, thread_id, reply_to, created_at, sequence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      message.id,
      message.from,
      message.to,
      message.subject,
      message.body ?? '',
      message.type,
      message.threadId ?? null,
      message.replyTo ?? null,
      sqlUtc(message.createdAtMs),
      message.sequence ?? null
    )
}

function insertOpencodeSession(
  fx: Fixture,
  id: string,
  model: Record<string, unknown>
): void {
  fx.opencodeDb!
    .prepare('INSERT INTO session (id, directory, title, model) VALUES (?, ?, ?, ?)')
    .run(id, 'C:/work/repo', `Sessão ${id}`, JSON.stringify(model))
}

function insertOpencodeMessage(
  fx: Fixture,
  id: string,
  sessionId: string,
  createdAtMs: number,
  tokensTotal: number
): void {
  const data = {
    role: 'assistant',
    tokens: {
      total: tokensTotal,
      input: Math.floor(tokensTotal / 4),
      output: 1000,
      reasoning: 0,
      cache: { read: tokensTotal - Math.floor(tokensTotal / 4) - 1000, write: 0 }
    }
  }
  fx.opencodeDb!
    .prepare('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)')
    .run(id, sessionId, createdAtMs, JSON.stringify(data))
}

function insertOpencodePart(
  fx: Fixture,
  id: string,
  sessionId: string,
  createdAtMs: number,
  data: Record<string, unknown>
): void {
  fx.opencodeDb!
    .prepare('INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)')
    .run(id, `msg_${id}`, sessionId, createdAtMs, JSON.stringify(data))
}

const MANIFESTO_TABLE = `## Manifesto de Divisão — Item #142 (Perfil M → 3 Estágios Sequenciais na Mesma Worktree)

**Mapa Vivo:** \`docs/CODEBASE_MAP.md\` cobre 100% da área → **Scout dispensado**.

| Estágio | Modo / Modelo | Arquivos permitidos | Skills \`vudovn\` | Status |
|---|---|---|---|---|
| **Estágio 1 — Markup, Estado & Interação** | \`opencode\` → \`opencode-go/deepseek-v4.1-flash\` (\`#max\`) | src/panel-frame.ts | \`clean-code\`, \`frontend-design\` | 🔄 Em andamento |
| **Estágio 2 — Estilos Precision Ops** | \`opencode\` → \`opencode-go/deepseek-v4.1-flash\` (\`#high\`) | src/panel.css | \`frontend-design\`, \`testing-patterns\` | ⏳ Aguardando Estágio 1 |
| **Estágio 3 — Testes e PR** | \`opencode\` → \`opencode-go/deepseek-v4.1-flash\` (\`#max\`) | src/data/* | \`testing-patterns\`, \`verify-changes\` | ⏳ Aguardando Estágio 2 |`

const MANIFESTO_UPDATE = `Atualização do Manifesto (Item #142):
- Estágio 1 — Markup: ✅ concluído em 19:09 BRT.
- Estágio 2 — Estilos: 🔄 em andamento.
- Estágio 3 — Testes: ⏳ aguardando Estágio 2.`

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
    assert.equal(w1.workerLabel, 'Worker #1')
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
    assert.equal(w1.peakContextTokens, 310_000)
    assert.equal(w1.tokensTotal, 430_000)
    assert.equal(w1.contextAlert, true)
    assert.equal(w1.contextLimit, 1_000_000)
    assert.equal(w2.dispatchId, 'ctx_b2')
    assert.equal(w2.source, 'origin-ref')
    assert.equal(w2.effort, 'high')
    assert.equal(w2.peakContextTokens, 82_000)
    assert.equal(w2.contextAlert, false)
    assert.equal(w3.dispatchId, 'ctx_c3')
    assert.equal(w3.source, 'event-ref')
    assert.equal(w3.stageLabel, 'Micro-fix')
    assert.equal(w3.ordinal, 3)
    assert.equal(w3.workerLabel, 'Worker #3')
    assert.equal(w4.dispatchId, 'ctx_d4')
    assert.equal(w4.source, 'input')
    assert.equal(w4.stageLabel, 'Paralelo A')
    assert.equal(w4.ordinal, 4)
    assert.equal(w4.cleanTitle, 'documentação')
    assert.equal(result.handoffs?.length, 0)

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
      assert.deepEqual(entry.sources, ['W#1'])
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

test('item-insights-parser: manifesto em bullets com atualização e em lista numerada', () => {
  const bullets = `## Manifesto de Divisão — Perfil M (2 estágios sequenciais na mesma worktree, sem Scout)

- **Mapa Vivo consultado:** \`docs/CODEBASE_MAP.md\` (Scout dispensado).
- **Estratégia:** 1 PR consolidado com 2 estágios sequenciais.

### Estágio 1 — Dados, desfecho e helpers (\`🔄\` em andamento)
- **Modelo:** \`opencode\` / \`opencode-go/deepseek-v4.1-flash\` (\`#max\` padrão)
- **Skills:** \`clean-code\`, \`testing-patterns\`
- **Status:** Em andamento

### Estágio 2 — UI e testes
- **Modelo:** \`opencode\` / \`opencode-go/deepseek-v4.1-flash\` (\`#high\`)
- **Skills obrigatórias:**
  - \`C:\\Users\\athos\\.agents\\skills\\clean-code\\SKILL.md\`
  - \`C:\\Users\\athos\\.agents\\skills\\testing-patterns\\SKILL.md\``
  const parsed = parseManifestoFromEvents([
    { id: 1, kind: 'commented', data: { text: bullets }, createdAtMs: 1000 },
    {
      id: 2,
      kind: 'commented',
      data: {
        text: 'Atualização do Manifesto (Item #142):\n- Estágio 1 — Dados: ✅ concluído.\n- Estágio 2 — UI: 🔄 em andamento.'
      },
      createdAtMs: 2000
    }
  ])
  assert.equal(parsed.found, true)
  assert.equal(parsed.profile, 'M')
  assert.equal(parsed.scout, 'skipped')
  assert.equal(parsed.strategy, '1 PR consolidado com 2 estágios sequenciais.')
  assert.deepEqual(parsed.sourceEventIds, [1, 2])
  assert.equal(parsed.stages.length, 2)
  assert.equal(parsed.stages[0].title, 'Estágio 1 — Dados, desfecho e helpers')
  assert.equal(parsed.stages[0].model, 'opencode-go/deepseek-v4.1-flash')
  assert.equal(parsed.stages[0].effort, 'max')
  assert.deepEqual(parsed.stages[0].skillsPrescribed, ['clean-code', 'testing-patterns'])
  assert.equal(parsed.stages[0].status, 'concluído')
  assert.equal(parsed.stages[1].effort, 'high')
  assert.deepEqual(parsed.stages[1].skillsPrescribed, ['clean-code', 'testing-patterns'])
  assert.equal(parsed.stages[1].status, 'em andamento')

  const numbered = parseManifestoFromEvents([
    {
      id: 10,
      kind: 'commented',
      data: {
        text: `24/12/2026 13:12 BRT — Manifesto de Divisão e Frentes Paralelas disparadas:

1. **Mapa Vivo \`homelab/docs/CODEBASE_MAP.md\` (Perfil P — Docs, 1 worker OpenCode \`#high\`):**
   - Worktree descartável: \`docs-codebase-map-homelab\`
   - Skill indicada: \`clean-code/SKILL.md\` (opcional, <= 20 KB)
2. **Propagação anti-item-espelho (\`--type question --chat new\`):**
   - \`Frontend-3D\` ... \`msg_653e4555157f\`
   - Skill indicada: \`testing-patterns/SKILL.md\``
      },
      createdAtMs: 10
    }
  ])
  assert.equal(numbered.found, true)
  assert.equal(numbered.profile, 'P')
  assert.equal(numbered.scout, 'unknown')
  assert.equal(numbered.stages.length, 2)
  assert.equal(numbered.stages[0].index, 1)
  assert.equal(numbered.stages[0].title.includes('Mapa Vivo'), true)
  assert.equal(numbered.stages[0].effort, 'high')
  assert.deepEqual(numbered.stages[0].skillsPrescribed, ['clean-code'])
  assert.equal(numbered.stages[1].index, 2)
  assert.deepEqual(numbered.stages[1].skillsPrescribed, ['testing-patterns'])
})

test('item-insights-parser: ignora falsos positivos de Manifesto (made e comentário solto)', () => {
  const parsed = parseManifestoFromEvents([
    { id: 1, kind: 'made', data: { doneMeans: 'Manifesto de Divisão do item' }, createdAtMs: 1 },
    {
      id: 2,
      kind: 'commented',
      data: {
        text: 'Anotação em memória: lembrar que o Manifesto de Divisão do item foi revisado antes do merge.'
      },
      createdAtMs: 2
    },
    {
      id: 3,
      kind: 'commented',
      data: { text: 'Manifesto de Divisão não será usado neste item.' },
      createdAtMs: 3
    },
    {
      id: 4,
      kind: 'commented',
      data: { text: 'Discussão sobre Perfil P sem estrutura de manifesto.' },
      createdAtMs: 4
    }
  ])
  assert.equal(parsed.found, false)
  assert.deepEqual(parsed.sourceEventIds, [])
  assert.deepEqual(parsed.stages, [])
  assert.equal(parsed.scout, 'unknown')
  assert.equal(parsed.profile, undefined)
})

test('item-insights-parser: citações negativas de skills não entram como prescritas', () => {
  const spec = `- **Skills obrigatórias a ler antes de editar:** apenas as liberadas.
  - \`C:\\Users\\athos\\.agents\\skills\\clean-code\\SKILL.md\`
  - \`C:\\Users\\athos\\.agents\\skills\\testing-patterns\\SKILL.md\`
- **NÃO leia \`frontend-design/SKILL.md\`.**
- **NÃO usar a skill \`web-design-guidelines\` nesta etapa.**
- Skill **NÃO** usar \`i18n-localization\`.
- **NÃO ler:**
  - \`C:\\Users\\athos\\.agents\\skills\\seo-fundamentals\\SKILL.md\`
- Skills indicadas: clean-code, verify-changes`
  const entries = extractPrescribedSkillsFromText(spec, 'task-spec')
  const names = entries.map((entry) => entry.name).sort()
  assert.deepEqual(names, ['clean-code', 'testing-patterns', 'verify-changes'])
  const cleanCode = entries.find((entry) => entry.name === 'clean-code')
  assert.ok(cleanCode?.path?.endsWith('clean-code\\SKILL.md'))
  const negatives = extractPrescribedSkillsFromText(
    'NÃO leia frontend-design/SKILL.md. NÃO usar a skill `web-design-guidelines`. Nunca prescrever `i18n-localization`.',
    'task-spec'
  )
  assert.deepEqual(negatives, [])
})

test('item-insights-parser: classifyOpencodeReadPart distingue cap 50 KB, parcial e leitura longa', () => {
  const full = classifyOpencodeReadPart(
    {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: 'C:\\Users\\athos\\.agents\\skills\\clean-code\\SKILL.md' },
        output: 'x'.repeat(15_000),
        metadata: { truncated: false }
      }
    },
    'ses_1',
    'ctx_1',
    1000
  )
  assert.equal(full?.readSkill?.name, 'clean-code')
  assert.equal(full?.readSkill?.sourceTool, 'read')
  assert.equal(full?.readSkill?.outputBytes, 15_000)
  assert.equal(full?.readSkill?.truncated50k, false)
  assert.equal(full?.readSkill?.partial, false)
  assert.equal(full?.longRead, undefined)

  const partial = classifyOpencodeReadPart(
    JSON.stringify({
      type: 'tool',
      tool: 'read',
      state: {
        input: { filepath: 'C:\\x\\clean-code\\SKILL.md', offset: 10, limit: 20 },
        output: 'partial content',
        metadata: { truncated: true }
      }
    }),
    'ses_1',
    undefined,
    2000
  )
  assert.equal(partial?.readSkill?.partial, true)
  assert.equal(partial?.readSkill?.truncated50k, false)
  assert.equal(partial?.longRead, undefined)

  const cappedOutput = `${'y'.repeat(52_000)}\n(Output capped at 50 KB. Showing lines 1-605. Use offset=606 to continue.)`
  const capped = classifyOpencodeReadPart(
    {
      type: 'tool',
      tool: 'read',
      state: {
        input: { filePath: '/home/a/.agents/skills/frontend-design/SKILL.md' },
        output: cappedOutput,
        metadata: { truncated: true }
      }
    },
    'ses_1',
    'ctx_1',
    3000
  )
  assert.equal(capped?.readSkill?.truncated50k, true)
  assert.equal(capped?.readSkill?.partial, false)
  assert.equal(capped?.longRead?.truncated50k, true)
  assert.equal((capped?.longRead?.outputBytes ?? 0) >= 32 * 1024, true)

  const longDoc = classifyOpencodeReadPart(
    {
      type: 'tool',
      tool: 'read',
      state: {
        input: { path: 'C:\\repo\\docs\\CODEBASE_MAP.md' },
        output: 'z'.repeat(33 * 1024),
        metadata: { truncated: false }
      }
    },
    'ses_2',
    'ctx_2',
    4000
  )
  assert.equal(longDoc?.readSkill, undefined)
  assert.equal(longDoc?.longRead?.path, 'C:\\repo\\docs\\CODEBASE_MAP.md')
  assert.equal(longDoc?.longRead?.truncated50k, false)
  assert.equal((longDoc?.longRead?.outputBytes ?? 0) >= 32 * 1024, true)

  const skillTool = classifyOpencodeReadPart(
    {
      type: 'tool',
      tool: 'skill',
      state: { input: { name: 'orca-cli' }, output: '<skill_content name="orca-cli">' }
    },
    'ses_1',
    'ctx_1',
    5000
  )
  assert.equal(skillTool?.readSkill?.name, 'orca-cli')
  assert.equal(skillTool?.readSkill?.sourceTool, 'skill')
  assert.equal(skillTool?.readSkill?.path, 'skill:orca-cli')
  assert.equal(skillTool?.readSkill?.truncated50k, false)
  assert.equal(skillTool?.longRead, undefined)

  const ignored = classifyOpencodeReadPart(
    { type: 'tool', tool: 'bash', state: { input: { command: 'ls' }, output: 'x' } },
    'ses_1',
    'ctx_1',
    6000
  )
  assert.equal(ignored, null)
  assert.equal(classifyOpencodeReadPart('not-json', 'ses_1'), null)
})

test('item-insights-parser: buildSkillsComparison cruza prescritas e lidas por nome normalizado', () => {
  const comparison = buildSkillsComparison(
    [
      { name: 'Clean-Code', source: 'task-spec' },
      { name: 'clean-code', source: 'manifesto' },
      { name: 'verify-changes', source: 'task-spec' }
    ],
    [
      {
        sessionId: 's1',
        name: 'clean-code',
        path: '/a/clean-code/SKILL.md',
        outputBytes: 1000,
        truncated50k: true,
        partial: false,
        sourceTool: 'read'
      },
      {
        sessionId: 's2',
        name: 'clean-code',
        path: 'skill:clean-code',
        outputBytes: 200,
        truncated50k: false,
        partial: true,
        sourceTool: 'skill'
      },
      {
        sessionId: 's2',
        name: 'verify-changes',
        path: 'skill:verify-changes',
        outputBytes: 500,
        truncated50k: false,
        partial: false,
        sourceTool: 'skill'
      },
      {
        sessionId: 's1',
        name: 'orca-cli',
        path: 'skill:orca-cli',
        outputBytes: 300,
        truncated50k: false,
        partial: false,
        sourceTool: 'skill'
      }
    ]
  )
  const cleanCode = comparison.find((entry) => entry.name === 'Clean-Code')
  assert.ok(cleanCode)
  assert.equal(cleanCode?.status, 'read')
  assert.deepEqual(cleanCode?.prescribedBy, ['task-spec', 'manifesto'])
  assert.equal(cleanCode?.readCount, 2)
  assert.equal(cleanCode?.truncated50k, true)
  assert.equal(cleanCode?.partial, true)
  assert.equal(cleanCode?.maxOutputBytes, 1000)
  assert.deepEqual(cleanCode?.sourceTools, ['read', 'skill'])
  const verify = comparison.find((entry) => entry.name === 'verify-changes')
  assert.equal(verify?.status, 'read')
  assert.equal(verify?.readCount, 1)
  const extra = comparison.find((entry) => entry.name === 'orca-cli')
  assert.equal(extra?.status, 'extra')
  assert.deepEqual(extra?.prescribedBy, [])
  assert.deepEqual(extra?.sourceTools, ['skill'])
})

test('item-insights-parser: mergeTimeIntervals e computeItemTimeBreakdown com união e degradação', () => {
  const intervals = [
    { startMs: 0, endMs: 10 },
    { startMs: 5, endMs: 15 },
    { startMs: 20, endMs: 25 },
    { startMs: 25, endMs: 30 },
    { startMs: 5, endMs: 3 },
    { startMs: Number.NaN, endMs: 10 }
  ]
  const snapshot = JSON.parse(JSON.stringify(intervals))
  const merged = mergeTimeIntervals(intervals)
  assert.deepEqual(merged, [
    { startMs: 0, endMs: 15 },
    { startMs: 20, endMs: 30 }
  ])
  assert.deepEqual(JSON.parse(JSON.stringify(intervals)), snapshot)
  assert.deepEqual(mergeTimeIntervals([]), [])
  assert.deepEqual(mergeTimeIntervals(null), [])

  const breakdown = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 100,
    workerIntervals: [
      { startMs: 0, endMs: 40 },
      { startMs: 30, endMs: 50 }
    ],
    validatorIntervals: [{ startMs: 40, endMs: 60 }],
    ciIntervals: [{ startMs: 70, endMs: 80 }]
  })
  const buckets = (key: string) => breakdown.buckets.find((entry) => entry.key === key)
  assert.equal(breakdown.totalMs, 100)
  assert.equal(breakdown.overlapsResolvedByUnion, true)
  assert.equal(buckets('workers')?.ms, 50)
  assert.equal(buckets('workers')?.pct, 50)
  assert.equal(buckets('workers')?.intervalCount, 2)
  assert.equal(buckets('validator')?.ms, 10)
  assert.equal(buckets('validator')?.unavailable, undefined)
  assert.equal(buckets('ci')?.ms, 10)
  assert.equal(buckets('coordination')?.ms, 30)
  assert.equal(buckets('coordination')?.pct, 30)

  const missingSources = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 100,
    workerIntervals: [],
    validatorIntervals: [],
    ciIntervals: []
  })
  for (const key of ['workers', 'validator', 'ci']) {
    const bucket = missingSources.buckets.find((entry) => entry.key === key)
    assert.equal(bucket?.unavailable, true)
    assert.equal(bucket?.intervalCount, 0)
    assert.equal('ms' in (bucket ?? {}), false)
    assert.equal('pct' in (bucket ?? {}), false)
  }
  assert.equal(missingSources.overlapsResolvedByUnion, false)

  const invalidWindow = computeItemTimeBreakdown({
    windowStartMs: 100,
    windowEndMs: 50,
    workerIntervals: [{ startMs: 60, endMs: 70 }],
    validatorIntervals: [{ startMs: 60, endMs: 70 }],
    ciIntervals: [{ startMs: 60, endMs: 70 }]
  })
  assert.equal(invalidWindow.totalMs, undefined)
  for (const bucket of invalidWindow.buckets) {
    assert.equal(bucket.unavailable, true)
    assert.equal(bucket.intervalCount, 0)
    assert.equal('ms' in bucket, false)
    assert.equal('pct' in bucket, false)
  }
  assert.equal(invalidWindow.overlapsResolvedByUnion, false)
})

test('item-insights-parser: extractStageLabel extrai rótulos reais sem inventar', () => {
  assert.equal(extractStageLabel('Estagio 1/3: Markup e estado', ''), 'Estágio 1/3')
  assert.equal(extractStageLabel('Estágio 2 — UI', undefined), 'Estágio 2')
  assert.equal(extractStageLabel('Scout do Item #143: insights do Drawer', ''), 'Scout')
  assert.equal(extractStageLabel('Micro-fix pós-Validador', ''), 'Micro-fix')
  assert.equal(extractStageLabel('Frente Paralela A: docs', ''), 'Paralelo A')
  assert.equal(extractStageLabel('Tarefa comum', '## Estágio 2 — UI\nconteúdo'), 'Estágio 2')
  assert.equal(extractStageLabel('Tarefa comum', 'Prompt sem cabeçalho de estágio'), undefined)
  assert.equal(extractStageLabel('Documentação paralela', ''), undefined)
  assert.equal(extractStageLabel(null, null), undefined)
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

test('item-insights-parser: deduplica leituras longas por caminho normalizado e consolida contagem/origens', () => {
  const reads = [
    {
      sessionId: 's1',
      dispatchId: 'ctx_a1',
      path: 'C:\\Repo\\Docs\\CODEBASE_MAP.md',
      outputBytes: 34_000,
      truncated50k: false,
      readAtMs: 1
    },
    {
      sessionId: 's2',
      dispatchId: 'ctx_b2',
      path: 'c:/repo/docs/codebase_map.md',
      outputBytes: 52_000,
      truncated50k: true,
      readAtMs: 2
    },
    {
      sessionId: 's1',
      dispatchId: 'ctx_a1',
      path: 'C:\\Repo\\Docs\\CODEBASE_MAP.md',
      outputBytes: 40_000,
      truncated50k: false,
      readAtMs: 3
    },
    {
      sessionId: 's3',
      dispatchId: 'ctx_c3',
      path: 'C:\\Repo\\Docs\\other.md',
      outputBytes: 33_000,
      truncated50k: false
    },
    {
      sessionId: 's4',
      dispatchId: 'ctx_d4',
      path: '/srv/repo/Docs/OTHER.md',
      outputBytes: 34_000,
      truncated50k: false
    }
  ]
  const sourcesByDispatch: Record<string, string> = {
    ctx_a1: 'W#1',
    ctx_b2: 'W#2',
    ctx_c3: 'W#2',
    ctx_d4: 'W#1'
  }
  const consolidated = consolidateLongReads(reads, {
    sourceOf: (entry) => sourcesByDispatch[entry.dispatchId ?? '']
  })
  assert.equal(consolidated.length, 3)
  const mapEntry = consolidated.find((entry) => entry.path.includes('CODEBASE_MAP.md'))
  assert.ok(mapEntry)
  assert.equal(mapEntry?.path, 'C:\\Repo\\Docs\\CODEBASE_MAP.md')
  assert.equal(mapEntry?.count, 3)
  assert.equal(mapEntry?.outputBytes, 52_000)
  assert.equal(mapEntry?.truncated50k, true)
  assert.deepEqual(mapEntry?.sources, ['W#1', 'W#2'])
  const windowsOther = consolidated.find((entry) => entry.path.includes('other.md'))
  assert.equal(windowsOther?.count, 1)
  assert.deepEqual(windowsOther?.sources, ['W#2'])
  const posixOther = consolidated.find((entry) => entry.path === '/srv/repo/Docs/OTHER.md')
  assert.equal(posixOther?.count, 1)
  assert.deepEqual(posixOther?.sources, ['W#1'])
  assert.equal(
    normalizeLongReadPathKey('C:\\Repo\\Docs\\CODEBASE_MAP.md'),
    normalizeLongReadPathKey('c:/repo/docs/codebase_map.md')
  )
  assert.notEqual(
    normalizeLongReadPathKey('/srv/repo/Docs/OTHER.md'),
    normalizeLongReadPathKey('/srv/repo/docs/other.md')
  )

  const sameWorker = consolidateLongReads(
    [
      {
        sessionId: 's1',
        dispatchId: 'ctx_a1',
        path: 'C:\\Repo\\Docs\\same.md',
        outputBytes: 33_000,
        truncated50k: false,
        readAtMs: 1
      },
      {
        sessionId: 's1',
        dispatchId: 'ctx_a1',
        path: 'c:/repo/docs/same.md',
        outputBytes: 35_000,
        truncated50k: false,
        readAtMs: 2
      }
    ],
    { sourceOf: () => 'W#1' }
  )
  assert.equal(sameWorker.length, 1)
  assert.equal(sameWorker[0].count, 2)
  assert.equal(sameWorker[0].outputBytes, 35_000)
  assert.deepEqual(sameWorker[0].sources, ['W#1'])
})

test('item-insights-parser: estágios detectados sem manifesto e título limpo do worker', () => {
  assert.equal(countDetectedStages([]), 0)
  assert.equal(countDetectedStages([null, undefined, '']), 0)
  assert.equal(countDetectedStages(['Estágio 1/3', 'Estágio 2/3']), 3)
  assert.equal(countDetectedStages(['Estágio 1/2: Dados', 'Estágio 2/2: UI']), 2)
  assert.equal(countDetectedStages(['Estágio 1', 'Estágio 2', 'Estágio 3']), 3)
  assert.equal(countDetectedStages(['Paralelo A']), 1)
  assert.equal(
    cleanItemInsightTaskTitle('Estagio 1/3: Markup, estado e interação', 'Estágio 1/3'),
    'Markup, estado e interação'
  )
  assert.equal(cleanItemInsightTaskTitle('**Estágio 2 — Estilos**', 'Estágio 2'), 'Estilos')
  assert.equal(cleanItemInsightTaskTitle('Paralelo A: documentação', 'Paralelo A'), 'documentação')
  assert.equal(
    cleanItemInsightTaskTitle('Micro-fix pós-Validador', 'Micro-fix'),
    'Micro-fix pós-Validador'
  )
  assert.equal(cleanItemInsightTaskTitle(undefined, undefined), undefined)
})

test('item-insights-parser: tempo separa concluídos, em curso e coordenação sem vazar worker ativo', () => {
  const breakdown = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 100,
    workerIntervals: [{ startMs: 0, endMs: 40 }],
    workerInProgressIntervals: [{ startMs: 30, endMs: 70 }],
    validatorIntervals: [],
    ciIntervals: []
  })
  assert.equal(breakdown.totalMs, 100)
  assert.equal(breakdown.workersCompletedMs, 40)
  assert.equal(breakdown.inProgressMs, 30)
  assert.equal(breakdown.coordinationMs, 30)
  assert.deepEqual(breakdown.pendingPhases, ['validator', 'ci'])
  const inProgressBucket = breakdown.buckets.find((entry) => entry.key === 'inProgress')
  assert.equal(inProgressBucket?.ms, 30)
  assert.equal(inProgressBucket?.pct, 30)
  assert.equal(
    breakdown.buckets.every(
      (entry) =>
        entry.ms === undefined || (Number.isFinite(entry.ms) && entry.ms >= 0)
    ),
    true
  )
  assert.equal(
    breakdown.buckets.every(
      (entry) =>
        entry.pct === undefined || (Number.isFinite(entry.pct) && entry.pct >= 0)
    ),
    true
  )

  const overlapped = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 100,
    workerIntervals: [{ startMs: 0, endMs: 50 }],
    workerInProgressIntervals: [{ startMs: 10, endMs: 40 }]
  })
  assert.equal(overlapped.workersCompletedMs, 50)
  assert.equal(overlapped.inProgressMs, 0)
  assert.equal(overlapped.coordinationMs, 50)

  const empty = computeItemTimeBreakdown({ windowStartMs: 0, windowEndMs: 1000 })
  assert.equal(empty.workersCompletedMs, 0)
  assert.equal(empty.inProgressMs, 0)
  assert.equal(empty.coordinationMs, 1000)
  assert.deepEqual(empty.pendingPhases, ['workers', 'validator', 'ci'])

  const invalid = computeItemTimeBreakdown({
    windowStartMs: 10,
    windowEndMs: 5,
    workerIntervals: [{ startMs: 0, endMs: 20 }]
  })
  assert.equal(invalid.workersCompletedMs, undefined)
  assert.equal(invalid.inProgressMs, undefined)
  assert.equal(invalid.coordinationMs, undefined)
  assert.deepEqual(invalid.pendingPhases, ['workers', 'validator', 'ci'])

  assert.deepEqual(
    subtractTimeIntervals(
      [{ startMs: 0, endMs: 100 }],
      [
        { startMs: 20, endMs: 30 },
        { startMs: 90, endMs: 120 }
      ]
    ),
    [
      { startMs: 0, endMs: 20 },
      { startMs: 30, endMs: 90 }
    ]
  )
})

test('item-insights-parser: skills ignora comandos CLI em backticks e aceita skills reais por caminho', () => {
  const spec = `Usar a tool nativa \`grep\` (já que \`rg\` não existe no Windows) com as skills reais:
- \`clean-code/SKILL.md\`
- \`web-design-guidelines/SKILL.md\`
- \`verify-changes/SKILL.md\`
- usar a tool nativa \`grep\` (já que \`rg\` não existe no Windows)`
  const names = extractPrescribedSkillsFromText(spec, 'task-spec')
    .map((entry) => entry.name)
    .sort()
  assert.deepEqual(names, ['clean-code', 'verify-changes', 'web-design-guidelines'])
  const cliSpec = `Skills: \`git\`, \`gh\`, \`orca\`, \`node\`, \`npm\`, \`npx\`, \`pnpm\`, \`yarn\`, \`vitest\`, \`pwsh\`, \`powershell\`, \`cmd\`, \`sed\`, \`awk\`, \`bash\`, \`sh\`, \`curl\`, \`python\`, \`python3\`, \`pip\`, \`pytest\`, \`tsc\`, \`eslint\`, \`oxlint\`, \`oxfmt\`, \`ls\`, \`cat\`, \`head\`, \`tail\`, \`find\`, \`jq\`, \`ssh\`, \`scp\`, \`docker\`, \`playwright\`, \`code\`, \`rg.exe\`, \`git.exe\`
Use a tool nativa \`grep\` (já que \`rg\` não existe no Windows).`
  assert.deepEqual(extractPrescribedSkillsFromText(cliSpec, 'task-spec'), [])
  const singles = extractPrescribedSkillsFromText(
    'Skills:\n- `skills/debug/SKILL.md`\n- `skills/plan/SKILL.md`',
    'manifesto'
  ).map((entry) => entry.name)
  assert.deepEqual(singles.sort(), ['debug', 'plan'])
})

test('Item 185: skills prescritas só entram em contexto explícito e CI nunca é skill', () => {
  const namesOf = (text: string): string[] =>
    extractPrescribedSkillsFromText(text, 'task-spec')
      .map((entry) => entry.name)
      .sort()
  const handoff = `Handoff Item #185 — revisão
- CI verde no GitHub Actions
- debug do problema
- plan de testes
- status do PR
- test unitário
- verify no final
- skills/clean-code/SKILL.md
Skills: tdd-workflow, web-design-guidelines, verify-changes`
  assert.deepEqual(namesOf(handoff), [
    'clean-code',
    'tdd-workflow',
    'verify-changes',
    'web-design-guidelines'
  ])
  assert.deepEqual(namesOf('Skills: debug, plan'), ['debug', 'plan'])
  assert.deepEqual(namesOf('skills/systematic-debugging/SKILL.md'), ['systematic-debugging'])
  assert.deepEqual(namesOf('Skills: CI, debug, plan'), ['debug', 'plan'])
  assert.deepEqual(namesOf('Riscos e skills: CI, debug, plan, status, test, verify.'), [])
  assert.deepEqual(namesOf('debug do problema; plan de testes; CI verde no GitHub Actions'), [])
  assert.deepEqual(namesOf('Use a skill `debug` para investigar; carregar skill plan.'), [
    'debug',
    'plan'
  ])
  assert.deepEqual(namesOf('Prescribed skills: tdd-workflow, verify-changes'), [
    'tdd-workflow',
    'verify-changes'
  ])
})

test('Item 185: exemplos de edge case com caminhos SKILL.md em prosa não viram skills prescritas', () => {
  const spec = `# Item 999 — Onda 1
- **Leitura inicial obrigatória (1ª chamada):** leia \`docs/CODEBASE_MAP.md\` e as skills:
  - \`C:\\Users\\dev\\.agents\\skills\\clean-code\\SKILL.md\`
  - \`C:\\Users\\dev\\.agents\\skills\\tdd-workflow\\SKILL.md\`
1. **Eliminar falsos positivos de skills:**
   - **Edge cases obrigatórios nos testes:**
     - Spec mencionando \`clean-code/SKILL.md\`, \`web-design-guidelines/SKILL.md\` e \`verify-changes/SKILL.md\` → retorna exatamente 3 skills.
     - Skill real de 1 palavra referenciada por caminho explícito \`skills/debug/SKILL.md\` ou \`skills/plan/SKILL.md\` → capturada corretamente.`
  const names = extractPrescribedSkillsFromText(spec, 'task-spec')
    .map((entry) => entry.name)
    .sort()
  assert.deepEqual(names, ['clean-code', 'tdd-workflow'])
  assert.deepEqual(
    extractPrescribedSkillsFromText(
      'Skills:\n- `skills/debug/SKILL.md`\n- `skills/plan/SKILL.md`',
      'task-spec'
    ).map((entry) => entry.name),
    ['debug', 'plan']
  )
  assert.deepEqual(
    extractPrescribedSkillsFromText('- Skill indicada: `clean-code/SKILL.md` (opcional)', 'task-spec').map(
      (entry) => entry.name
    ),
    ['clean-code']
  )
})

test('item-insights-parser: distribuição de tempo usa união de intervalos e nunca excede o tempo efetivo', () => {
  const MIN = 60_000
  const parallel = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 50 * MIN,
    workerIntervals: [
      { startMs: 0, endMs: 30 * MIN },
      { startMs: 10 * MIN, endMs: 40 * MIN }
    ]
  })
  assert.equal(parallel.workersCompletedMs, 40 * MIN)
  assert.equal(parallel.coordinationMs, 10 * MIN)
  const parallelWorkers = parallel.buckets.find((entry) => entry.key === 'workers')
  const parallelCoord = parallel.buckets.find((entry) => entry.key === 'coordination')
  assert.equal(parallelWorkers?.ms, 40 * MIN)
  assert.equal(parallelWorkers?.pct, 80)
  assert.equal(parallelCoord?.ms, 10 * MIN)
  assert.equal(parallelCoord?.pct, 20)
  assert.equal(
    parallel.buckets.reduce((total, entry) => total + (entry.ms ?? 0), 0),
    50 * MIN
  )

  const withValidator = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 56 * MIN,
    workerIntervals: [{ startMs: 2 * MIN, endMs: 44 * MIN }],
    validatorIntervals: [{ startMs: 45 * MIN, endMs: 48 * MIN }]
  })
  assert.equal(withValidator.workersCompletedMs, 42 * MIN)
  assert.equal(withValidator.coordinationMs, 11 * MIN)
  const validatorBucket = withValidator.buckets.find((entry) => entry.key === 'validator')
  assert.equal(validatorBucket?.ms, 3 * MIN)
  assert.equal(validatorBucket?.pct, roundPct(3 * MIN, 56 * MIN))
  const coordBucket = withValidator.buckets.find((entry) => entry.key === 'coordination')
  assert.equal(coordBucket?.ms, 11 * MIN)
  assert.equal(coordBucket?.pct, roundPct(11 * MIN, 56 * MIN))
  assert.equal(
    withValidator.buckets.reduce((total, entry) => total + (entry.ms ?? 0), 0),
    56 * MIN
  )
  assert.ok(
    withValidator.buckets.reduce((total, entry) => total + (entry.pct ?? 0), 0) <= 100.001
  )

  const skewed = computeItemTimeBreakdown({
    windowStartMs: 1_000,
    windowEndMs: 1_000 + 50 * MIN,
    workerIntervals: [{ startMs: 0, endMs: 1_000 + 60 * MIN }],
    validatorIntervals: [{ startMs: 1_000 + 45 * MIN, endMs: 1_000 + 90 * MIN }],
    ciIntervals: [{ startMs: 1_000 + 50 * MIN, endMs: 1_000 + 70 * MIN }]
  })
  const skewedWorkers = skewed.buckets.find((entry) => entry.key === 'workers')
  assert.equal(skewedWorkers?.ms, 50 * MIN)
  assert.equal(skewed.coordinationMs, 0)
  assert.equal(
    skewed.buckets.reduce((total, entry) => total + (entry.ms ?? 0), 0),
    50 * MIN
  )
  for (const bucket of skewed.buckets) {
    if (bucket.ms !== undefined) {
      assert.ok(bucket.ms >= 0 && bucket.ms <= 50 * MIN)
    }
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

test('Item 185: Validador curto (45s) entra na distribuição de tempo com união preservada e soma 100%', () => {
  const breakdown = computeItemTimeBreakdown({
    windowStartMs: 0,
    windowEndMs: 600_000,
    workerIntervals: [{ startMs: 0, endMs: 300_000 }],
    validatorIntervals: [{ startMs: 300_000, endMs: 345_000 }],
    initialStatus: 'working'
  })
  const bucket = (key: string) => breakdown.buckets.find((entry) => entry.key === key)
  const validator = bucket('validator')
  assert.equal(validator?.ms, 45_000)
  assert.equal(validator?.pct, 7.5)
  assert.equal(validator?.intervalCount, 1)
  assert.equal(validator?.unavailable, undefined)
  assert.equal(breakdown.pendingPhases?.includes('validator'), false)
  assert.equal(bucket('coordination')?.ms, 255_000)
  assert.equal(
    breakdown.buckets.reduce((sum, entry) => sum + (entry.ms ?? 0), 0),
    600_000
  )
  const pctSum = breakdown.buckets.reduce((sum, entry) => sum + (entry.pct ?? 0), 0)
  assert.ok(pctSum >= 99.999 && pctSum <= 100.001, `soma de pct inesperada: ${pctSum}`)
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