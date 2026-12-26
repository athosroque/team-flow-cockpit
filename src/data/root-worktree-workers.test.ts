// Item #146: worker ativo em worktree raiz/sem Item entra no card do bot pelo
// `creator_orca_session_id` normalizado cruzado com `buildSessionBotMap` (match exato).
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { assert, test } from 'orca/testing'
import { buildSnapshot } from './graph-builder'
import { readLocalUsage } from './local-usage'
import type {
  BotFsRecord,
  LocalUsageSnapshot,
  RawBotChat,
  RawWorker,
  RawWorktree
} from '../types'

const NOW = 1_800_000_000_000
const BOT_ID = 'bot-orca-dev'
const BOT_NAME = 'Orca-Dev'
const HOME_SESSION = '11111111-1111-4111-8111-111111111111'
const PARALLEL_SESSION = '22222222-2222-4222-8222-222222222222'
const HUMAN_SESSION = '33333333-3333-4333-8333-333333333333'
const ROOT_WORKTREE = 'wt-root-main'

function botRecord(): BotFsRecord {
  return {
    folder: 'orca-dev',
    id: BOT_ID,
    name: BOT_NAME,
    agent: 'opencode',
    avatarRaw: null,
    avatarColor: null,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar: { kind: 'fallback', src: null }
  }
}

function activeWorker(dispatchId: string, taskId: string, workspace: string): RawWorker {
  return {
    dispatchId,
    taskId,
    state: 'ready',
    liveness: 'live',
    agent: 'opencode',
    workspace,
    host: 'local'
  }
}

function rootWorktree(displayName = 'main'): RawWorktree {
  return {
    worktreeId: ROOT_WORKTREE,
    hostId: 'local',
    branch: displayName,
    displayName,
    agents: []
  }
}

function botChats(): Record<string, RawBotChat[]> {
  return {
    [BOT_ID]: [
      { id: HOME_SESSION, title: 'Home', home: true, lastActivityAt: NOW - 5_000 },
      { id: PARALLEL_SESSION, title: 'Chat paralelo', lastActivityAt: NOW - 10_000 }
    ]
  }
}

function usageWith(
  entries: Record<string, { taskId?: string; creatorSessionId?: string }>
): LocalUsageSnapshot {
  const dispatches: LocalUsageSnapshot['dispatches'] = {}
  for (const [dispatchId, entry] of Object.entries(entries)) {
    dispatches[dispatchId] = { dispatchId, ...entry }
  }
  return {
    sessionModels: {},
    chatTokens: {},
    chatRounds: {},
    dispatches,
    itemsByUid: {},
    itemsByKey: {}
  }
}

function snapshotWith(input: {
  workers: RawWorker[]
  worktrees?: RawWorktree[]
  localUsage?: LocalUsageSnapshot
  chats?: Record<string, RawBotChat[]>
}) {
  return buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord()],
    botMeta: [],
    itemsByBotName: {},
    workers: input.workers,
    worktrees: input.worktrees ?? [rootWorktree()],
    workerShows: {},
    botChats: input.chats ?? botChats(),
    ...(input.localUsage ? { localUsage: input.localUsage } : {})
  })
}

test('worker em worktree raiz disparado pela Home ou por chat paralelo entra no card do bot', () => {
  for (const [dispatchId, creator, label] of [
    ['ctx_home', HOME_SESSION, 'Home'],
    ['ctx_parallel', PARALLEL_SESSION, 'chat paralelo --chat new']
  ] as const) {
    const snap = snapshotWith({
      workers: [activeWorker(dispatchId, `task_${label}`, ROOT_WORKTREE)],
      localUsage: usageWith({
        [dispatchId]: { taskId: `task_${label}`, creatorSessionId: creator }
      })
    })
    const bot = snap.bots.find((candidate) => candidate.id === BOT_ID)
    assert.ok(bot, 'bot deveria existir')
    assert.equal(bot.activeWorkers.length, 1, `${label} deveria ter 1 worker ativo`)
    const worker = bot.activeWorkers[0]
    assert.equal(worker.dispatchId, dispatchId)
    assert.equal(worker.parentBotId, BOT_ID)
    assert.equal(worker.workspaceLabel, 'main')
    assert.equal(snap.summary.activeWorkersLocal, 1)
    assert.equal(snap.sessionBots[creator]?.botId, BOT_ID)
  }
})

test('worker em worktree raiz + worker em worktree filho do mesmo bot somam 2 ativos sem duplicação', () => {
  const childTree: RawWorktree = {
    worktreeId: 'wt-child-item146',
    bot: BOT_NAME,
    hostId: 'local',
    branch: 'feat/item146',
    displayName: 'feat/item146',
    status: 'working',
    agents: [{ state: 'working', agentType: 'opencode', startedAt: NOW - 60_000 }]
  }
  const snap = snapshotWith({
    workers: [
      activeWorker('ctx_root', 'task_root', ROOT_WORKTREE),
      activeWorker('ctx_child', 'task_child', childTree.worktreeId)
    ],
    worktrees: [rootWorktree(), childTree],
    localUsage: usageWith({
      ctx_root: { taskId: 'task_root', creatorSessionId: HOME_SESSION }
    })
  })
  const bot = snap.bots.find((candidate) => candidate.id === BOT_ID)
  assert.ok(bot, 'bot deveria existir')
  assert.equal(bot.activeWorkers.length, 2)
  const ids = bot.activeWorkers.map((worker) => worker.dispatchId)
  assert.equal(new Set(ids).size, 2, 'nenhum worker pode aparecer duplicado')
  assert.equal(ids.filter((id) => id === 'ctx_root').length, 1)
  assert.equal(ids.filter((id) => id === 'ctx_child').length, 1)
  assert.equal(bot.activeWorkers.every((worker) => worker.parentBotId === BOT_ID), true)
  assert.equal(snap.summary.activeWorkersLocal, 2)
})

test('taskId determinístico também associa o worker quando o dispatchId não está no mapa local', () => {
  const snap = snapshotWith({
    workers: [activeWorker('ctx_retry', 'task_root', ROOT_WORKTREE)],
    localUsage: usageWith({
      ctx_original: { taskId: 'task_root', creatorSessionId: HOME_SESSION }
    })
  })
  const bot = snap.bots.find((candidate) => candidate.id === BOT_ID)
  assert.equal(bot?.activeWorkers.length, 1)
  assert.equal(bot?.activeWorkers[0]?.dispatchId, 'ctx_retry')
  assert.equal(snap.summary.activeWorkersLocal, 1)
})

test('sessão humana fora de sessionBotMap ou sem creator não é atribuída a nenhum bot', () => {
  const snap = snapshotWith({
    workers: [
      activeWorker('ctx_human', 'task_human', ROOT_WORKTREE),
      activeWorker('ctx_missing', 'task_missing', ROOT_WORKTREE),
      activeWorker('ctx_no_field', 'task_no_field', ROOT_WORKTREE)
    ],
    worktrees: [rootWorktree(BOT_NAME)],
    localUsage: usageWith({
      ctx_human: { taskId: 'task_human', creatorSessionId: HUMAN_SESSION },
      ctx_missing: { taskId: 'task_missing' }
    })
  })
  const bot = snap.bots.find((candidate) => candidate.id === BOT_ID)
  assert.ok(bot, 'bot deveria existir')
  assert.equal(bot.activeWorkers.length, 0)
  assert.equal(snap.summary.activeWorkersLocal, 0)
  assert.equal(snap.summary.activeWorkersSsh, 0)
  assert.equal(snap.sessionBots[HUMAN_SESSION], undefined)
})

test('Item 168: dois workers na mesma worktree não compartilham título, tool, tempo nem sessão', () => {
  const uuidA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const uuidB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const sharedTree: RawWorktree = {
    worktreeId: 'wt-shared-168',
    bot: BOT_NAME,
    hostId: 'local',
    branch: 'feat/shared',
    displayName: 'feat/shared',
    status: 'working',
    lastOutputAt: NOW - 1_000,
    agents: [
      {
        state: 'working',
        agentType: 'opencode',
        orcaSessionId: uuidB,
        address: `orca_session_id:${uuidB}`,
        terminal: `orca_session_id:${uuidB}`,
        taskTitle: 'Novo worker B',
        toolName: 'read_file',
        toolInput: 'SKILL.md',
        startedAt: NOW - 5_000,
        updatedAt: NOW - 1_000
      }
    ]
  }
  const doneA: RawWorker = {
    dispatchId: 'ctx_a',
    taskId: 'task_a',
    state: 'succeeded',
    liveness: 'live',
    agent: 'opencode',
    workspace: 'wt-shared-168',
    host: 'local',
    terminal: `orca_session_id:${uuidA}`,
    handle: `structworker_${uuidA}`,
    startedAt: NOW - 60_000,
    finishedAt: NOW - 30_000
  }
  const workingB: RawWorker = {
    dispatchId: 'ctx_b',
    taskId: 'task_b',
    state: 'working',
    liveness: 'live',
    agent: 'opencode',
    workspace: 'wt-shared-168',
    host: 'local',
    terminal: `orca_session_id:${uuidB}`,
    handle: `structworker_${uuidB}`,
    startedAt: NOW - 5_000
  }
  const snap = snapshotWith({
    workers: [doneA, workingB],
    worktrees: [sharedTree]
  })
  const bot = snap.bots.find((candidate) => candidate.id === BOT_ID)
  assert.ok(bot, 'bot deveria existir')
  const a = bot.activeWorkers.find((worker) => worker.dispatchId === 'ctx_a')
  const b = bot.activeWorkers.find((worker) => worker.dispatchId === 'ctx_b')
  assert.ok(a, 'worker concluído A deveria existir')
  assert.ok(b, 'worker ativo B deveria existir')
  assert.equal(a.state, 'succeeded')
  assert.equal(a.title, undefined)
  assert.equal(a.progressHint, undefined)
  assert.equal(a.lastMessage, undefined)
  assert.equal(a.toolName, undefined)
  assert.equal(a.toolInput, undefined)
  assert.equal(a.currentTool, undefined)
  assert.equal(a.agentSessionId, uuidA)
  assert.equal(a.startedAtMs, NOW - 60_000)
  assert.equal(a.lastOutputAtMs, undefined)
  assert.equal(a.worktreeBranch, 'feat/shared')
  assert.equal(b.title, 'Novo worker B')
  assert.equal(b.toolName, 'read_file')
  assert.equal(b.toolInput, 'SKILL.md')
  assert.equal(b.agentSessionId, uuidB)
  assert.equal(b.startedAtMs, NOW - 5_000)
  assert.ok(b.currentTool?.includes('SKILL.md'))
})

test('readLocalUsage normaliza creator_orca_session_id e preserva taskId do dispatch', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-item146-'))
  const orchestrationDb = path.join(dir, 'orchestration.db')
  const db = new DatabaseSync(orchestrationDb)
  db.exec(`
    CREATE TABLE dispatch_contexts (
      id TEXT PRIMARY KEY,
      task_id TEXT,
      assignee_orca_session_id TEXT,
      creator_orca_session_id TEXT,
      dispatched_at TEXT,
      completed_at TEXT,
      status TEXT,
      origin_ref TEXT
    )
  `)
  db.prepare(
    'INSERT INTO dispatch_contexts (id, task_id, assignee_orca_session_id, creator_orca_session_id, dispatched_at, completed_at, status, origin_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    'ctx_root',
    'task_root',
    '44444444-4444-4444-8444-444444444444',
    `ORCA_SESSION_ID:${HOME_SESSION.toUpperCase()}`,
    '2026-12-24 15:20:39',
    null,
    'dispatched',
    null
  )
  db.close()
  try {
    const usage = await readLocalUsage({
      now: NOW,
      antigravitySessionsDir: path.join(dir, 'agy-sessions'),
      includeActivityFeed: false,
      paths: {
        orchestrationDb,
        botItemsDb: path.join(dir, 'missing-bot-items.sqlite'),
        agentSessionDomainDb: path.join(dir, 'missing-domain.db'),
        opencodeDb: path.join(dir, 'missing-opencode.db')
      }
    })
    const dispatch = usage.dispatches.ctx_root
    assert.ok(dispatch, 'dispatch deveria ser lido')
    assert.equal(dispatch.dispatchId, 'ctx_root')
    assert.equal(dispatch.taskId, 'task_root')
    assert.equal(dispatch.creatorSessionId, HOME_SESSION)
    assert.equal(dispatch.dispatchedAtMs, Date.UTC(2026, 11, 24, 15, 20, 39))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('banco ausente, corrompido ou schema sem creator_orca_session_id degrada em silêncio', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tfc-item146-legacy-'))
  const orchestrationDb = path.join(dir, 'orchestration.db')
  const baseOptions = {
    now: NOW,
    antigravitySessionsDir: path.join(dir, 'agy-sessions'),
    includeActivityFeed: false
  }
  try {
    const missing = await readLocalUsage({
      ...baseOptions,
      paths: {
        orchestrationDb: path.join(dir, 'does-not-exist.db'),
        botItemsDb: path.join(dir, 'missing-bot-items.sqlite'),
        agentSessionDomainDb: path.join(dir, 'missing-domain.db'),
        opencodeDb: path.join(dir, 'missing-opencode.db')
      }
    })
    assert.deepEqual(missing.dispatches, {})

    const legacyDb = new DatabaseSync(orchestrationDb)
    legacyDb.exec(`
      CREATE TABLE dispatch_contexts (
        id TEXT PRIMARY KEY,
        task_id TEXT,
        assignee_orca_session_id TEXT,
        dispatched_at TEXT,
        completed_at TEXT,
        status TEXT,
        origin_ref TEXT
      )
    `)
    legacyDb
      .prepare(
        'INSERT INTO dispatch_contexts (id, task_id, assignee_orca_session_id, dispatched_at, completed_at, status, origin_ref) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run('ctx_legacy', 'task_legacy', null, '2026-12-24 15:20:39', null, 'dispatched', null)
    legacyDb.close()

    const legacy = await readLocalUsage({
      ...baseOptions,
      paths: {
        orchestrationDb,
        botItemsDb: path.join(dir, 'missing-bot-items.sqlite'),
        agentSessionDomainDb: path.join(dir, 'missing-domain.db'),
        opencodeDb: path.join(dir, 'missing-opencode.db')
      }
    })
    assert.equal(legacy.dispatches.ctx_legacy?.dispatchId, 'ctx_legacy')
    assert.equal(legacy.dispatches.ctx_legacy?.taskId, 'task_legacy')
    assert.equal(legacy.dispatches.ctx_legacy?.creatorSessionId, undefined)

    writeFileSync(orchestrationDb, 'not a sqlite database', 'utf8')
    const corrupted = await readLocalUsage({
      ...baseOptions,
      paths: {
        orchestrationDb,
        botItemsDb: path.join(dir, 'missing-bot-items.sqlite'),
        agentSessionDomainDb: path.join(dir, 'missing-domain.db'),
        opencodeDb: path.join(dir, 'missing-opencode.db')
      }
    })
    assert.deepEqual(corrupted.dispatches, {})
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
