// Testes dedicados do Lote B (P1-6..P1-12, P1-14 e CARD-1..CARD-4).
// Fixtures 100% sintéticas, sem CLI/SSH/rede reais.
import { assert, test } from 'orca/testing'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { readPanelSource } from './panel-source-helper'
import {
  buildItemTimeline,
  buildSessionBotMap,
  buildSnapshot,
  cleanDecorativeTitle,
  deriveStatus,
  isActiveWorker,
  itemCompositeKey,
  resolveHostDisplay
} from './data/graph-builder'
import {
  hostKindOf,
  hostLabelOf,
  visibleItems,
  workerReadableTitle
} from './data/view-helpers'
import {
  findAgentMailSenderBot,
  parseAgentMail
} from './data/agent-mail'
import {
  extractOrcaSessionId,
  extractOrcaSessionIds,
  normalizeOrcaSessionId
} from './data/orca-session'
import { resolveHomeDir } from './data/opencode-config'
import { loadBotRecords, mergeBotRecords } from './data/bot-fs-reader'
import { createBridge, parseCliJson } from './data/orca-cli-bridge'
import {
  clearRemoteBotAvatarCache,
  isSafeSshTarget,
  loadRemoteBotRecords,
  parseRemoteBotMetadata,
  REMOTE_CACHE_TTL_MS,
  remoteSshExecutable
} from './data/remote-bot-avatars'
import { encodePng, pngToDataUrl } from './data/png'
import {
  deactivate,
  getWorkerLifecycleState,
  MAX_BOT_CHATS,
  MAX_WORKER_SHOWS,
  publishSnapshot,
  readSettings,
  recordMatchesBotKeys,
  workingBotNames,
  workerCapWarnings
} from './worker'
import type {
  BotFsRecord,
  BotNode,
  BotSessionRef,
  RawItem,
  RawWorker,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from './types'

const NOW = 1_800_000_000_000
const UUID_A = '00000000-0000-4000-8000-0000000000a1'
const UUID_B = '00000000-0000-4000-8000-0000000000b2'
const UUID_C = '00000000-0000-4000-8000-0000000000c3'

function botRecord(overrides: Partial<BotFsRecord> = {}): BotFsRecord {
  return {
    folder: 'bot-alfa',
    id: 'bot-alfa',
    name: 'Bot Alfa',
    agent: 'opencode',
    avatarRaw: null,
    avatarColor: null,
    generatedOverMascot: null,
    avatarRevision: null,
    avatarPngPath: null,
    avatarMtimeMs: null,
    avatarSize: null,
    avatar: { kind: 'fallback', src: null },
    ...overrides
  }
}

function rawItem(overrides: Partial<RawItem> & { number: number; title: string; status: string }): RawItem {
  return {
    updatedAt: NOW - 60_000,
    links: [],
    ...overrides
  }
}

function botNode(overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-alfa',
    folder: 'bot-alfa',
    name: 'Bot Alfa',
    roleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#475569',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function flowItem(overrides: Partial<TaskFlowItem> & { number: number; title: string; ownerBotId: string }): TaskFlowItem {
  return {
    ownerBotName: 'Bot Alfa',
    currentStage: 'autor',
    nextStepLabel: 'Aguardando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: NOW,
    ...overrides
  }
}

function workerExecution(overrides: Partial<WorkerExecution> = {}): WorkerExecution {
  return {
    dispatchId: 'ctx_synth',
    taskId: 'task-synth',
    parentBotId: 'bot-alfa',
    parentBotName: 'Bot Alfa',
    parentBotAvatar: { kind: 'fallback', src: null },
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go',
    host: 'Local',
    workspaceLabel: 'wt-synth',
    state: 'working',
    startedAtMs: NOW - 60_000,
    kind: 'worker',
    ...overrides
  }
}

function readFrame(): string {
  return readPanelSource()
}

function readCss(): string {
  return readFileSync(resolve(import.meta.dirname, 'panel.css'), 'utf8')
}

// --- P1-6 -------------------------------------------------------------------------------

test('P1-6: findAgentMailSenderBot resolve por senderSessionId + sessionBots e painel passa os 5 args', () => {
  const bots = [botNode({ id: 'bot-fe', name: 'Frontend Bot', folder: 'frontend-bot' })]
  const sessionBots: Record<string, BotSessionRef> = {
    [UUID_A]: {
      botId: 'bot-fe',
      botName: 'Frontend Bot',
      avatar: { kind: 'fallback', src: null },
      accentHex: '#0f766e'
    }
  }
  const mail = parseAgentMail(
    `From: Agente Orca (ORCA_SESSION_ID:${UUID_A}) (handoff)\n─\nSubject: Ajustar painel\n`
  )
  assert.ok(mail)
  assert.equal(mail?.senderSessionId, UUID_A)
  assert.equal(
    findAgentMailSenderBot(mail?.senderName ?? '', bots, mail?.senderBotId, mail?.senderSessionId, sessionBots)?.name,
    'Frontend Bot'
  )
  const frame = readFrame()
  assert.ok(
    frame.includes(
      'findAgentMailSenderBot(mail.senderName, snapshot?.bots ?? [], mail.senderBotId, mail.senderSessionId, snapshot?.sessionBots)'
    )
  )
})

test('P1-6: extractOrcaSessionId/normalize validam UUID real e parseAgentMail tolera preâmbulo longo', () => {
  assert.equal(extractOrcaSessionId(`ORCA_SESSION_ID:${UUID_A.toUpperCase()}`), UUID_A)
  assert.equal(extractOrcaSessionId('ORCA_SESSION_ID:agente-solto'), undefined)
  assert.equal(extractOrcaSessionId('ORCA_SESSION_ID:1234'), undefined)
  assert.equal(normalizeOrcaSessionId('agente-solto'), undefined)
  assert.equal(normalizeOrcaSessionId(UUID_B.toUpperCase()), UUID_B)
  assert.deepEqual(extractOrcaSessionIds(`orca_session_id:${UUID_A} e orca_session_id:${UUID_C}`), [UUID_A, UUID_C])

  const longPrefix = '─'.repeat(2500)
  const mail = parseAgentMail(
    `${longPrefix}\nFrom: Bot Alfa (handoff)\nSubject: Tarefa sintética\n`
  )
  assert.ok(mail)
  assert.equal(mail?.senderName, 'Bot Alfa')

  const lineBreakFrom = parseAgentMail('From:\nBot Alfa (handoff)\nSubject: não é mail\n')
  assert.equal(lineBreakFrom, null)
})

test('P1-6: tree.bot casa por id, nome e pasta em workingBotNames/liveWorktreeFor', () => {
  for (const treeBot of ['bot-alfa', 'Bot Alfa', 'bot-alfa-folder']) {
    const names = workingBotNames([
      {
        worktreeId: 'wt-synth',
        bot: treeBot,
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ])
    assert.equal(names.has(treeBot.toLowerCase()), true)
    const record = botRecord({ id: 'bot-alfa', folder: 'bot-alfa-folder', name: 'Bot Alfa' })
    assert.equal(recordMatchesBotKeys(record, names), true)
  }
  const idle = workingBotNames([
    { worktreeId: 'wt-synth', bot: 'Bot Alfa', status: 'inactive', agents: [{ state: 'done' }] }
  ])
  assert.equal(idle.size, 0)
  assert.equal(MAX_WORKER_SHOWS, 6)
  assert.ok(MAX_BOT_CHATS >= 12)
})

test('P1-6: buildSessionBotMap reaproveita sessões conhecidas sem novos spawns', () => {
  const bots = [botNode({ id: 'bot-fe', name: 'Frontend Bot', folder: 'frontend-bot' })]
  const map = buildSessionBotMap(bots, {
    worktrees: [],
    botChats: {},
    previousSessionBots: {
      [UUID_A]: {
        botId: 'bot-fe',
        botName: 'Frontend Bot',
        avatar: { kind: 'fallback', src: null },
        accentHex: '#475569'
      }
    }
  })
  assert.equal(map[UUID_A]?.botId, 'bot-fe')
  assert.equal(map[UUID_C], undefined)

  const frameWorker = readFileSync(resolve(import.meta.dirname, 'worker.ts'), 'utf8')
  assert.ok(frameWorker.includes('previousSessionBots'))
  assert.ok(frameWorker.includes('workingTargets'))
  assert.ok(frameWorker.includes('MAX_BOT_CHATS'))
})

// --- P1-7 -------------------------------------------------------------------------------

test('P1-7: sessão Home viva aparece junto de worker paralelo em worktree distinto', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        rawItem({
          number: 21,
          title: 'Item em execução paralela',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_par', state: 'working', startedAt: NOW - 30_000 }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_par',
        taskId: 'task-par',
        state: 'working',
        workspace: 'wt-par',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-par',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', stateStartedAt: NOW - 30_000 }]
      },
      {
        worktreeId: 'wt-home',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', stateStartedAt: NOW - 90_000 }]
      }
    ],
    workerShows: {},
    botChats: { 'bot-fe': [{ id: 'chat-home', title: 'Home', lastActivityAt: NOW - 5_000 }] }
  })
  const bot = snap.bots[0]
  assert.equal(bot.activeWorkers.some((worker) => worker.kind === 'worker'), true)
  assert.equal(bot.activeWorkers.some((worker) => worker.kind === 'session'), true)

  const shared = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      { dispatchId: 'ctx_par', taskId: 'task-par', state: 'working', workspace: 'wt-shared', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-shared',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  assert.equal(
    shared.bots[0].activeWorkers.some((worker) => worker.kind === 'session'),
    false,
    'worktree compartilhado não duplica sessão Home sobre o worker'
  )
})

test('P1-7: isWorktreeLive considera permission e agentes ativos; chat fechado não vira título de sessão', () => {
  const permissionSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-perm',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'local',
        status: 'permission',
        agents: [{ state: 'done', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const session = permissionSnap.bots[0].activeWorkers[0]
  assert.equal(session?.kind, 'session')
  assert.equal(session?.state, 'waiting')

  const runningAgentSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-running',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'local',
        status: 'idle',
        agents: [{ state: 'running', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  assert.equal(runningAgentSnap.bots[0].activeWorkers[0]?.kind, 'session')

  const closedChatSnap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-chat',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-fe': [{ id: 'chat-old', title: 'Chat fechado antigo', closed: true, lastActivityAt: NOW }]
    }
  })
  const closedSession = closedChatSnap.bots[0].activeWorkers[0]
  assert.equal(closedSession?.kind, 'session')
  assert.equal(closedSession?.title, 'Frontend Bot · Home')
  assert.equal(closedSession?.chatId, undefined)
})

test('P1-7: cronômetro de sessão usa stateStartedAt/startedAt estável em vez da última mensagem', () => {
  const started = NOW - 120_000
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-timer',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', stateStartedAt: started, startedAt: NOW - 10_000 }]
      }
    ],
    workerShows: {},
    botChats: { 'bot-fe': [{ id: 'chat-timer', title: 'Home', lastActivityAt: NOW - 1_000 }] }
  })
  const session = snap.bots[0].activeWorkers[0]
  assert.equal(session?.startedAtMs, started)
  assert.equal(session?.stateStartedAtMs, started)
})

test('P1-7: host remoto/SSH não herda opencode.jsonc local e resolveHomeDir prioriza USERPROFILE no win32', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      botRecord({
        folder: 'frontend-bot',
        id: 'bot-fe',
        name: 'Frontend Bot',
        hostKind: 'ssh'
      })
    ],
    botMeta: [
      {
        id: 'bot-fe',
        name: 'Frontend Bot',
        agent: 'opencode',
        hostKind: 'ssh',
        hostId: 'runtime:paired-env'
      }
    ],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-remote-home',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'runtime:paired-env',
        hostLabel: 'SSH',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {},
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const session = snap.bots[0].activeWorkers[0]
  assert.equal(session?.hostKind, 'ssh')
  assert.equal(session?.modelStatus, 'unspecified')
  assert.equal((session?.modelLabel ?? '').includes('deepseek'), false)

  assert.equal(
    resolveHomeDir({ HOME: 'C:\\home\\inconsistente', USERPROFILE: 'C:\\Users\\sintetico' }, 'C:\\fallback', 'win32'),
    'C:\\Users\\sintetico'
  )
  assert.equal(
    resolveHomeDir({ HOME: '/home/sintetico', USERPROFILE: '/perfil' }, '/fallback', 'linux'),
    '/home/sintetico'
  )
})

// --- P1-8 -------------------------------------------------------------------------------

test('P1-8: deriveStatus mapeia blocked/reviewing antes do fallback e in-progress sem worker não fica working', () => {
  const baseCtx = { activeDispatches: new Set<string>(), ownerEngine: 'opencode' as const }
  assert.equal(deriveStatus(rawItem({ number: 1, title: 'B', status: 'blocked' }), baseCtx), 'blocked')
  assert.equal(deriveStatus(rawItem({ number: 2, title: 'R', status: 'reviewing' }), baseCtx), 'reviewing')

  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [rawItem({ number: 3, title: 'Em progresso sem worker', status: 'in-progress' })]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const bot = snap.bots[0]
  assert.equal(bot.activeWorkers.length, 0)
  assert.equal(bot.liveState, 'idle')
})

test('P1-8: workers waiting/permission entram no conjunto ativo e liveState não vira Ocioso', () => {
  for (const state of ['working', 'running', 'ready', 'waiting', 'permission', 'active']) {
    assert.equal(isActiveWorker({ dispatchId: 'ctx', taskId: 't', state } as RawWorker), true, state)
  }
  assert.equal(isActiveWorker({ dispatchId: 'ctx', taskId: 't', state: 'succeeded' } as RawWorker), false)

  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      {
        dispatchId: 'ctx_wait',
        taskId: 'task-wait',
        state: 'waiting',
        workspace: 'wt-wait',
        host: 'local'
      },
      {
        dispatchId: 'ctx_perm',
        taskId: 'task-perm',
        state: 'permission',
        workspace: 'wt-perm',
        host: 'local'
      }
    ],
    worktrees: [
      { worktreeId: 'wt-wait', bot: 'Frontend Bot', hostId: 'local' },
      { worktreeId: 'wt-perm', bot: 'Frontend Bot', hostId: 'local' }
    ],
    workerShows: {}
  })
  const bot = snap.bots[0]
  assert.equal(bot.activeWorkers.length, 2)
  assert.notEqual(bot.liveState, 'idle')
  assert.ok(bot.activeWorkers.some((worker) => worker.dispatchId === 'ctx_wait'))
  assert.ok(bot.activeWorkers.some((worker) => worker.dispatchId === 'ctx_perm'))
})

test('P1-8: worker resolve dono por worktree.bot (id/folder) e por item.links; tetos geram avisos', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' }),
      botRecord({ folder: 'build-bot', id: 'bot-build', name: 'Build Bot' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Build Bot': [
        rawItem({
          number: 44,
          title: 'Item vinculado por dispatch',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_link_only', state: 'working' }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_by_folder',
        taskId: 'task-f',
        state: 'working',
        workspace: 'wt-folder',
        host: 'local'
      },
      {
        dispatchId: 'ctx_link_only',
        taskId: 'task-l',
        state: 'working',
        workspace: 'wt-sem-worktree',
        host: 'local'
      }
    ],
    worktrees: [
      { worktreeId: 'wt-folder', bot: 'frontend-bot', hostId: 'local' }
    ],
    workerShows: {}
  })
  const fe = snap.bots.find((bot) => bot.id === 'bot-fe')
  const build = snap.bots.find((bot) => bot.id === 'bot-build')
  assert.ok(fe?.activeWorkers.some((worker) => worker.dispatchId === 'ctx_by_folder'))
  assert.ok(build?.activeWorkers.some((worker) => worker.dispatchId === 'ctx_link_only'))

  const warnings = workerCapWarnings(25, 7)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /worker-show limitado a 6 de 7/)
  const capped = workerCapWarnings(500, 7, true)
  assert.equal(capped.length, 2)
  assert.match(capped[1], /teto de paginação/)
  assert.deepEqual(workerCapWarnings(2, 2), [])
})

// --- P1-9 -------------------------------------------------------------------------------

test('P1-9: drawerExecutionState checa failed antes de Aguardando e usa activeWorker.state no fallback', () => {
  const frame = readFrame()
  const stateBlock = frame.slice(
    frame.indexOf('function drawerExecutionState'),
    frame.indexOf('function drawerExecutionRow')
  )
  assert.ok(stateBlock.includes("badge === 'Falhou'"))
  const failedIdx = stateBlock.indexOf('if (failed)')
  const waitingIdx = stateBlock.indexOf("badge === 'Aguardando'")
  assert.ok(failedIdx > 0 && failedIdx < waitingIdx)
  assert.ok(stateBlock.includes('workerStateLabel(workerState)'))
  assert.ok(stateBlock.includes('workerStateTone(workerState)'))
  const rowBlock = frame.slice(
    frame.indexOf('function drawerExecutionRow'),
    frame.indexOf('function drawerExecutions')
  )
  assert.ok(rowBlock.includes('drawerExecutionState(node, failed, activeWorker?.state)'))
})

test('P1-9: timeline prioriza estado mais recente entre worker-list e link do item', () => {
  const baseTimelineInput = {
    item: rawItem({
      number: 61,
      title: 'Item com dispatch',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_state',
          state: 'working',
          startedAt: NOW - 100_000,
          settledAt: NOW - 10_000,
          reason: 'falha sintética'
        }
      ]
    }),
    status: 'in-progress' as const,
    stage: 'autor' as const,
    nextStepLabel: 'Executando',
    ownerBotName: 'Frontend Bot',
    ownerEngine: 'opencode' as const,
    worktrees: [],
    workerShows: {}
  }
  const latestLinkFailed = buildItemTimeline({
    ...baseTimelineInput,
    item: rawItem({
      number: 61,
      title: 'Item com dispatch',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_state',
          state: 'failed',
          startedAt: NOW - 100_000,
          settledAt: NOW - 10_000,
          reason: 'falha sintética'
        }
      ]
    }),
    workers: [
      {
        dispatchId: 'ctx_state',
        taskId: 'task-state',
        state: 'working',
        startedAt: NOW - 200_000
      }
    ]
  })
  const failedNode = latestLinkFailed.nodes.find(
    (node) => node.kind === 'worker' && node.dispatchId === 'ctx_state'
  )
  assert.equal(failedNode?.badge, 'Falhou')

  const latestWorkerSucceeded = buildItemTimeline({
    ...baseTimelineInput,
    item: rawItem({
      number: 62,
      title: 'Item com dispatch novo',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_state',
          state: 'working',
          startedAt: NOW - 10_000
        }
      ]
    }),
    workers: [
      {
        dispatchId: 'ctx_state',
        taskId: 'task-state',
        state: 'succeeded',
        startedAt: NOW - 5_000
      }
    ]
  })
  const succeededNode = latestWorkerSucceeded.nodes.find(
    (node) => node.kind === 'worker' && node.dispatchId === 'ctx_state'
  )
  assert.equal(succeededNode?.badge, 'Concluído')
})

test('P1-9: drawer não usa sessão Home como actionWorker/workspaceTarget e prioriza linkedWorkspace', () => {
  const frame = readFrame()
  const drawerBlock = frame.slice(
    frame.indexOf('function renderDrawer'),
    frame.indexOf('function closeDrawer')
  )
  assert.ok(drawerBlock.includes("worker.kind !== 'session' && item.linkedDispatches.includes(worker.dispatchId)"))
  assert.equal(/const actionWorker =[\s\S]*?\?\?\s*sessionWorker/.test(drawerBlock), false)
  assert.ok(drawerBlock.includes('linkedWorkspace ??'))
  assert.ok(drawerBlock.includes('item.linkedWorkspaceIdentityKey'))
})

// --- P1-10 ------------------------------------------------------------------------------

test('P1-10: itens de ambientes diferentes com mesmo número não colidem', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      botRecord({ folder: 'bot-local', id: 'bot-local', name: 'Bot Local' }),
      botRecord({ folder: 'bot-remote', id: 'bot-remote', name: 'Bot Remoto' })
    ],
    botMeta: [
      { id: 'bot-local', name: 'Bot Local', agent: 'opencode', hostId: 'local', hostKind: 'local' },
      {
        id: 'bot-remote',
        name: 'Bot Remoto',
        agent: 'opencode',
        hostId: 'runtime:paired-env',
        hostKind: 'ssh'
      }
    ],
    itemsByBotName: {
      'local:Bot Local': [rawItem({ number: 77, title: 'Item local 77', status: 'in-progress' })],
      'remote:Bot Remoto': [rawItem({ number: 77, title: 'Item remoto 77', status: 'waiting' })]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(snap.items.filter((item) => item.number === 77).length, 2)
  assert.deepEqual(
    snap.items.filter((item) => item.number === 77).map((item) => item.ownerBotId).sort(),
    ['bot-local', 'bot-remote']
  )

  const keyLocal = itemCompositeKey(snap.items.find((item) => item.ownerBotId === 'bot-local') as TaskFlowItem, snap.bots)
  const keyRemote = itemCompositeKey(snap.items.find((item) => item.ownerBotId === 'bot-remote') as TaskFlowItem, snap.bots)
  assert.notEqual(keyLocal, keyRemote)
})

test('P1-10: needs-you usa chave composta e previousNeedsYou atualiza mesmo com notificação desligada', async () => {
  deactivate()
  const notifications: Array<{ title?: string; body?: string }> = []
  let settings: Record<string, unknown> = { notifyOnNeedsYou: false }
  const orca = {
    log: () => undefined,
    panels: {
      post: () => undefined,
      handle: () => ({ dispose: () => undefined })
    },
    host: {
      call: async (method: string, payload: Record<string, unknown>) => {
        if (method === 'notifications.show') notifications.push(payload)
        return undefined
      }
    },
    settings: { get: async () => settings },
    commands: { register: () => ({ dispose: () => undefined }) },
    events: { on: () => ({ dispose: () => undefined }) }
  } as unknown as OrcaWorkerApi

  const botLocal = botNode({
    id: 'bot-local',
    name: 'Bot Local',
    hostId: 'local',
    hostKind: 'local',
    liveState: 'needs-you',
    needsYouCount: 1
  })
  const botRemote = botNode({
    id: 'bot-remote',
    name: 'Bot Remoto',
    hostId: 'runtime:paired-env',
    hostKind: 'ssh',
    liveState: 'needs-you',
    needsYouCount: 1
  })
  const localNeeds = flowItem({
    number: 70,
    title: 'Decisão local',
    ownerBotId: 'bot-local',
    ownerBotName: 'Bot Local',
    status: 'needs-you'
  })
  const remoteNeeds = flowItem({
    number: 70,
    title: 'Decisão remota',
    ownerBotId: 'bot-remote',
    ownerBotName: 'Bot Remoto',
    status: 'needs-you'
  })
  const snapshot = (items: TaskFlowItem[]): TelemetrySnapshot => ({
    generatedAtMs: NOW,
    revision: 0,
    bots: [botLocal, botRemote],
    sessionBots: {},
    items,
    edges: [],
    summary: {
      needsYou: items.length,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  })

  await publishSnapshot(orca, snapshot([localNeeds]))
  assert.equal(notifications.length, 0)
  const seenAfterFirst = getWorkerLifecycleState().previousNeedsYou ?? []
  assert.equal(seenAfterFirst.some((key) => key.endsWith(':70') && key.includes('local')), true)

  settings = { notifyOnNeedsYou: true }
  await publishSnapshot(orca, snapshot([localNeeds, remoteNeeds]))
  assert.equal(notifications.length, 1, 'apenas o #70 do outro ambiente notifica')
  assert.ok((notifications[0].body ?? '').includes('Bot Remoto'))

  const localSecond = flowItem({
    number: 71,
    title: 'Nova decisão local',
    ownerBotId: 'bot-local',
    ownerBotName: 'Bot Local',
    status: 'needs-you'
  })
  await publishSnapshot(orca, snapshot([localNeeds, remoteNeeds, localSecond]))
  assert.equal(notifications.length, 2)
  assert.equal(notifications[1].title, 'Pendência humana: #71')
  deactivate()
})

// --- P1-11 ------------------------------------------------------------------------------

test('P1-11: esteira exclui done e aplica botStateFilter como o grid', () => {
  const bots = [
    botNode({
      id: 'bot-work',
      name: 'Worker Bot',
      liveState: 'working',
      openItemsCount: 2,
      activeWorkers: [workerExecution({ parentBotId: 'bot-work' })]
    }),
    botNode({ id: 'bot-idle', name: 'Idle Bot', liveState: 'idle', openItemsCount: 1 })
  ]
  const items = [
    flowItem({ number: 1, title: 'Done', ownerBotId: 'bot-work', status: 'done' }),
    flowItem({ number: 2, title: 'Executando', ownerBotId: 'bot-work', status: 'in-progress' }),
    flowItem({ number: 3, title: 'Fila ociosa', ownerBotId: 'bot-idle', status: 'waiting' })
  ]
  assert.deepEqual(
    visibleItems(items, bots, { excludeDone: true }).map((item) => item.number),
    [2, 3]
  )
  assert.deepEqual(
    visibleItems(items, bots, { excludeDone: true, botStateFilter: 'working' }).map((item) => item.number),
    [2]
  )
  const frame = readFrame()
  const visibleBlock = frame.slice(frame.indexOf('function visibleItems'), frame.indexOf('function botMatchesErrorQuickFilter'))
  assert.ok(visibleBlock.includes('botStateFilter'))
  assert.ok(visibleBlock.includes('excludeDone: true'))
})

test('P1-11: contagens do topo/filtros usam mesmo escopo, openItemsCount respeita filtro e botCountSummary tem ramos alcançáveis', () => {
  const frame = readFrame()
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.ok(topBlock.includes('botMatchesErrorQuickFilter(bot)'))
  assert.ok(topBlock.includes('const globalHostOptions = buildHostFilterOptions(orderedBots, orderedBots)'))
  assert.ok(topBlock.includes('const localCount = globalHostOptions.localCount'))
  assert.ok(topBlock.includes('const sshCount = globalHostOptions.sshCount'))
  assert.ok(topBlock.includes("chip('working', 'work', counts.working"))
  assert.ok(topBlock.includes('Ativos (${counts.working})'))
  assert.equal(topBlock.includes('snap.summary.activeWorkersLocal'), false)
  assert.equal(topBlock.includes('snap.summary.inProgress'), false)

  const scopeBlock = frame.slice(frame.indexOf('function botsInScope'), frame.indexOf('function botFilterLabel'))
  assert.ok(scopeBlock.includes('botMatchesErrorQuickFilter(bot)'))
  assert.equal(scopeBlock.includes('botMatchesHostQuickFilter'), false)
  const contextBlock = frame.slice(frame.indexOf('function botsFilterContext'), frame.indexOf('function botsSection'))
  assert.ok(contextBlock.includes('filterBotsByHost(scopedBots, hostFilter)'))

  const secBlock = frame.slice(frame.indexOf('function botsSection'), frame.indexOf('function currentViewKey'))
  assert.ok(secBlock.includes('visibleBotIds.has(item.ownerBotId)'))

  const summaryBlock = frame.slice(
    frame.indexOf('function botCountSummary'),
    frame.indexOf('function botSubtitle')
  )
  const needsIdx = summaryBlock.indexOf('bot.needsYouCount > 0')
  const waitingIdx = summaryBlock.indexOf('waiting > 0')
  const activeIdx = summaryBlock.indexOf('active > 0')
  const plannedIdx = summaryBlock.indexOf('planned > 0')
  assert.ok(needsIdx > 0 && waitingIdx > needsIdx && activeIdx > waitingIdx && plannedIdx > activeIdx)
  assert.ok(summaryBlock.includes("open.filter((item) => item.status !== 'planned')"))
})

// --- P1-12 ------------------------------------------------------------------------------

test('P1-12: resolveHostDisplay, hostKindOf e hostLabelOf são coerentes', () => {
  const cases = ['local', '', 'runtime:paired-env', 'ssh:remote', 'ambiente-pareado', 'SSH']
  for (const value of cases) {
    const display = resolveHostDisplay({ hostId: value })
    assert.equal(display.hostKind, hostKindOf(undefined, value), value)
    assert.equal(display.host, hostLabelOf(value), value)
  }
  assert.equal(hostKindOf(undefined, 'ambiente-pareado'), 'ssh')
  assert.equal(hostLabelOf('ambiente-pareado'), 'SSH')
  assert.equal(resolveHostDisplay({ hostLabel: 'SSH' }).hostKind, 'ssh')
  assert.equal(resolveHostDisplay({ hostLabel: 'Local', host: 'ambiente-pareado' }).hostKind, 'ssh')
  assert.equal(resolveHostDisplay({ hostId: 'local', hostLabel: 'SSH' }).hostKind, 'local')
})

test('P1-12: ok:false lógico do CLI entra no diagnostics e some no próximo sucesso', async () => {
  let fail = true
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    if (fail) {
      cb(
        null,
        JSON.stringify({
          ok: false,
          error: { code: 'synth_denied', message: 'permissao negada sintetica' }
        }),
        ''
      )
      return
    }
    cb(null, JSON.stringify({ ok: true, result: { workers: [] } }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  await assert.rejects(bridge.workerList(true))
  const diagnostics = bridge.diagnostics() ?? ''
  assert.match(diagnostics, /CLI: erro/)
  assert.match(diagnostics, /synth_denied/)
  assert.match(diagnostics, /permissao negada sintetica/)

  fail = false
  await bridge.workerList(true)
  assert.equal(bridge.diagnostics(), undefined)
})

test('P1-12: parseCliJson tolera múltiplos objetos/logs e escolhe o último envelope', () => {
  const parsed = parseCliJson(
    'aviso {quebrado\n{"ok":true,"result":{"versao":1}}\n{"ok":true,"result":{"versao":2}}\nfim'
  ) as { ok?: boolean; result?: { versao?: number } }
  assert.equal(parsed.result?.versao, 2)
  assert.deepEqual(parseCliJson('log\n[{"a":1}]\ntrailer'), [{ a: 1 }])
  assert.throws(() => parseCliJson('   '))
})

test('P1-12: remote-bot-avatars valida SSH, tolera banner/MOTD e não estende fetchedAt em falha', async () => {
  assert.equal(remoteSshExecutable('win32', () => false), 'ssh.exe')
  assert.equal(
    remoteSshExecutable('win32', (candidate) => candidate.endsWith('OpenSSH\\ssh.exe')),
    'C:\\Windows\\System32\\OpenSSH\\ssh.exe'
  )
  assert.equal(remoteSshExecutable('linux', () => false), 'ssh')
  assert.equal(isSafeSshTarget('-oProxyCommand=calc'), false)
  assert.equal(isSafeSshTarget('--option'), false)
  assert.equal(isSafeSshTarget('usuario@host-sintetico'), true)
  assert.equal(isSafeSshTarget('host com espaco'), false)

  const entries = parseRemoteBotMetadata(
    'Last login: synthetic\nMOTD {quebrado\n[{"folder":"alpha-bot","id":"' +
      UUID_A +
      '","name":"Alpha Bot"}]\nTrailer'
  )
  assert.equal(entries.length, 1)
  assert.equal(entries[0].folder, 'alpha-bot')
  assert.equal(entries[0].name, 'Alpha Bot')

  clearRemoteBotAvatarCache()
  const target = 'env-synth-retry'
  let now = 10_000
  let fail = false
  const calls: string[][] = []
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    calls.push(args)
    if (fail) {
      cb(Object.assign(new Error('ssh sintético falhou'), { code: 'EIO' }), '', '')
      return
    }
    const command = args[args.length - 1] ?? ''
    if (/\| base64 -d\)" ([A-Za-z0-9+/=]+);/.test(command)) {
      cb(null, '[]', '')
      return
    }
    cb(
      null,
      JSON.stringify([{ folder: 'alpha-bot', id: UUID_A, name: 'Alpha Bot', agent: 'opencode' }]),
      ''
    )
  }) as unknown as typeof execFile
  const options = {
    execFile: exec,
    platform: 'linux' as const,
    now: () => now
  }
  const first = await loadRemoteBotRecords(target, options)
  assert.equal(calls.length, 1)
  assert.equal(first[0]?.name, 'Alpha Bot')

  fail = true
  now += REMOTE_CACHE_TTL_MS + 1
  const stale = await loadRemoteBotRecords(target, options)
  assert.equal(stale[0]?.name, 'Alpha Bot')
  const callsAfterFailure = calls.length
  assert.ok(callsAfterFailure >= 2)

  fail = false
  now += 1
  const retried = await loadRemoteBotRecords(target, options)
  assert.equal(retried[0]?.name, 'Alpha Bot')
  assert.equal(calls.length > callsAfterFailure, true, 'fetchedAt não pode avançar na falha de SSH')

  const maliciousCalls: string[][] = []
  const maliciousExec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    maliciousCalls.push(args)
    cb(null, '[]', '')
  }) as unknown as typeof execFile
  assert.deepEqual(
    await loadRemoteBotRecords('-oProxyCommand=calc', {
      execFile: maliciousExec,
      platform: 'linux',
      now: () => 1
    }),
    []
  )
  assert.equal(maliciousCalls.length, 0)
})

test('P1-12: falha no download do PNG preserva metadados novos e re-tenta o avatar no próximo ciclo', async () => {
  clearRemoteBotAvatarCache()
  const target = 'env-synth-png'
  let now = 2_000
  let failPng = false
  const pngA = encodePng({
    width: 4,
    height: 4,
    data: new Uint8Array(4 * 4 * 4).fill(180)
  })
  const pngB = encodePng({
    width: 4,
    height: 4,
    data: new Uint8Array(4 * 4 * 4).fill(60)
  })
  let metadataName = 'Alpha Bot'
  let revision = 1
  let mtimeMs = 100
  let png = pngA
  const avatarRequests: string[] = []
  function requestedFolders(args: string[]): string[] | null {
    const command = args[args.length - 1] ?? ''
    const match = command.match(/\| base64 -d\)" ([A-Za-z0-9+/=]+);/)
    if (!match) return null
    return JSON.parse(Buffer.from(match[1], 'base64').toString('utf8')) as string[]
  }
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    const requested = requestedFolders(args)
    if (!requested) {
      cb(
        null,
        JSON.stringify([
          {
            folder: 'alpha-bot',
            id: UUID_A,
            name: metadataName,
            agent: 'opencode',
            avatar: 'upload:synth',
            avatarRevision: revision,
            mtimeMs,
            size: 10
          }
        ]),
        ''
      )
      return
    }
    avatarRequests.push(...requested)
    if (failPng) {
      cb(Object.assign(new Error('download PNG falhou'), { code: 'EIO' }), '', '')
      return
    }
    cb(null, JSON.stringify(requested.map((folder) => ({ folder, data: png.toString('base64') }))), '')
  }) as unknown as typeof execFile
  const options = { execFile: exec, platform: 'linux' as const, now: () => now }

  const initial = await loadRemoteBotRecords(target, options)
  assert.equal(initial[0]?.name, 'Alpha Bot')
  assert.equal(initial[0]?.avatar.src, pngToDataUrl(pngA, 64))

  metadataName = 'Alpha Bot Nova'
  revision = 2
  mtimeMs = 200
  png = pngB
  failPng = true
  const degraded = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(degraded[0]?.name, 'Alpha Bot Nova')
  assert.equal(degraded[0]?.avatar.src, pngToDataUrl(pngA, 64))

  failPng = false
  const recovered = await loadRemoteBotRecords(target, { ...options, force: true })
  assert.equal(recovered[0]?.name, 'Alpha Bot Nova')
  assert.equal(recovered[0]?.avatar.src, pngToDataUrl(pngB, 64))
  assert.ok(avatarRequests.length >= 2)
})

// --- P1-14 ------------------------------------------------------------------------------

test('P1-14: loadBotRecords ignora bot.json null/não-objeto sem lançar exceção', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cockpit-lote-b-'))
  try {
    const configs: Record<string, string> = {
      'bot-null': 'null',
      'bot-array': '[]',
      'bot-primitive': '"texto"',
      'bot-invalido': '{ quebrado',
      'bot-valido': JSON.stringify({ name: 'Bot Válido', agent: 'opencode' })
    }
    for (const [folder, content] of Object.entries(configs)) {
      await mkdir(join(root, folder))
      await writeFile(join(root, folder, 'bot.json'), content, 'utf8')
    }
    const records = await loadBotRecords(root)
    assert.equal(records.length, 1)
    assert.equal(records[0].name, 'Bot Válido')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('P1-14: respostas CLI com tipos inesperados viram listas vazias/null sem exceção', async () => {
  const exec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    cb(
      null,
      JSON.stringify({
        ok: true,
        result: {
          hosts: 'nao-array',
          bots: null,
          items: 42,
          chats: { a: 1 },
          workers: false,
          runs: 'x',
          worktrees: 'x'
        }
      }),
      ''
    )
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  assert.deepEqual(await bridge.hostList(true), [])
  assert.deepEqual(await bridge.botList(true), [])
  assert.deepEqual(await bridge.botItems('Bot Alfa', true), [])
  assert.deepEqual(await bridge.botChats('Bot Alfa', true), [])
  assert.deepEqual(await bridge.workerList(true), [])
  assert.deepEqual(await bridge.runList(true), [])
  assert.deepEqual(await bridge.worktreePs(true), [])

  const nullExec = ((_file: string, _args: string[], _options: unknown, cb: Function) => {
    cb(null, JSON.stringify({ ok: true, result: null }), '')
  }) as unknown as typeof execFile
  const nullBridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: nullExec,
    targetEnvironment: '',
    includeLocalBots: true
  })
  assert.equal(await nullBridge.workerShow('ctx_synth', true), null)
  assert.deepEqual(await nullBridge.botList(true), [])
})

test('P1-14: readSettings tolera orca.settings.get null/array/primitivo', async () => {
  for (const value of [null, [], 'texto', 42]) {
    const orca = {
      settings: { get: async () => value }
    } as unknown as OrcaWorkerApi
    const settings = await readSettings(orca)
    assert.equal(settings.refreshIntervalSeconds, 15)
    assert.equal(settings.notifyOnNeedsYou, true)
    assert.equal(settings.showDoneHours, 24)
    assert.equal(settings.targetEnvironment, 'local')
    assert.equal(settings.includeLocalBots, true)
    assert.equal(settings.localOverlayPath, '')
    assert.equal(settings.cliPath, '')
    assert.equal(settings.language, 'auto')
  }
})

test('P1-14: painel valida payload snapshot, protege manualRefresh e impede load antigo sobrescrever revision', () => {
  const frame = readFrame()
  assert.ok(frame.includes('function isSnapshotPayload(value: unknown): value is TelemetrySnapshot'))
  assert.ok(frame.includes('if (!isSnapshotPayload(payload)) return'))
  assert.ok(frame.includes('if (!isSnapshotPayload(initial)) throw new Error'))
  const applyBlock = frame.slice(
    frame.indexOf('function applyIncomingSnapshot'),
    frame.indexOf('async function manualRefresh')
  )
  assert.ok(applyBlock.includes('next.revision < snapshot.revision'))
  const loadBlock = frame.slice(frame.indexOf('async function load'), frame.indexOf("orca.plugin.on('snapshot'"))
  assert.ok(loadBlock.includes('applyIncomingSnapshot(initial)'))
  const refreshBlock = frame.slice(frame.indexOf('async function manualRefresh'))
  assert.ok(refreshBlock.includes('try {'))
  assert.ok(refreshBlock.includes('if (!isSnapshotPayload(next)) throw new Error'))
  assert.ok(refreshBlock.includes('catch (error)'))
  assert.ok(refreshBlock.includes('showToast(`Falha ao atualizar o snapshot: ${message}`)'))
  assert.ok(refreshBlock.includes('applyIncomingSnapshot(next)'))
})

test('P1-14: mergeBotRecords preserva id/hostKind/paused/linked autoritativos do CLI ao casar por nome', () => {
  const disk = [
    botRecord({
      folder: 'bot-pasta',
      id: 'id-antigo-disco',
      name: 'Bot Alfa',
      avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' }
    })
  ]
  // Bloco B1: `meta` local casa por nome com o disco local e mantém a pasta do disco.
  const localMerged = mergeBotRecords(
    disk,
    [
      {
        id: 'id-cli-novo',
        name: 'bot alfa',
        agent: 'opencode',
        hostKind: 'local',
        paused: true,
        linked: ['GitHub', 'Agenda']
      }
    ],
    { botListOk: true, remoteRecords: [] }
  )
  assert.equal(localMerged.length, 1)
  assert.equal(localMerged[0].id, 'id-cli-novo')
  assert.equal(localMerged[0].folder, 'bot-pasta')
  assert.equal(localMerged[0].hostKind, 'local')
  assert.equal(localMerged[0].paused, true)
  assert.deepEqual(localMerged[0].linked, ['GitHub', 'Agenda'])

  // Bloco B1: `meta` ssh casa por nome só com `remoteRecords` e nunca consome
  // o `diskRecords` local (nem quando há homônimo local do mesmo nome).
  const remoteRecords = [
    botRecord({
      folder: 'bot-remoto',
      id: 'id-antigo-remoto',
      name: 'Bot Beta',
      avatar: { kind: 'asset', src: 'assets/bot-mascots/B2.svg' }
    })
  ]
  const sshMerged = mergeBotRecords(
    disk,
    [
      {
        id: 'id-cli-ssh',
        name: 'bot beta',
        agent: 'opencode',
        hostKind: 'ssh',
        paused: true,
        linked: ['GitHub', 'Agenda']
      },
      {
        id: 'id-cli-ssh-homonimo',
        name: 'bot alfa',
        agent: 'opencode',
        hostKind: 'ssh'
      }
    ],
    { botListOk: true, remoteRecords }
  )
  const sshBeta = sshMerged.find((record) => record.id === 'id-cli-ssh')
  assert.equal(sshBeta?.folder, 'bot-remoto')
  assert.equal(sshBeta?.hostKind, 'ssh')
  assert.equal(sshBeta?.paused, true)
  assert.deepEqual(sshBeta?.linked, ['GitHub', 'Agenda'])
  const sshAlfa = sshMerged.find((record) => record.id === 'id-cli-ssh-homonimo')
  assert.equal(sshAlfa?.folder, 'bot-alfa')
  assert.notEqual(sshAlfa?.folder, 'bot-pasta')
  assert.equal(sshAlfa?.hostKind, 'ssh')
})

test('P1-14: lastRemoteHostId preservado quando host list falha temporariamente', async () => {
  let fail = false
  const exec = ((_file: string, args: string[], _options: unknown, cb: Function) => {
    if (args[0] === 'host' && args[1] === 'list') {
      if (fail) {
        cb(Object.assign(new Error('host list indisponível'), { code: 'EIO' }), '', '')
        return
      }
      cb(
        null,
        JSON.stringify({
          ok: true,
          result: {
            hosts: [
              {
                kind: 'environment',
                name: 'paired-env',
                id: 'abc-123',
                selector: '--environment paired-env'
              }
            ]
          }
        }),
        ''
      )
      return
    }
    cb(null, JSON.stringify({ ok: true, result: {} }), '')
  }) as unknown as typeof execFile
  const bridge = createBridge({
    platform: 'linux',
    command: 'orca',
    execFile: exec,
    targetEnvironment: 'paired-env',
    includeLocalBots: false
  })
  assert.equal(await bridge.remoteHostId(true), 'runtime:abc-123')
  fail = true
  assert.equal(await bridge.remoteHostId(true), 'runtime:abc-123')
})

// --- CARD-1..CARD-3 ---------------------------------------------------------------------

test('CARD-1: badge do worker é compacto por container do próprio card e tooltip traz status + tempo', () => {
  const frame = readFrame()
  const css = readCss()
  const threadBlock = frame.slice(
    frame.indexOf('function workerThread'),
    frame.indexOf('function botCountSummary')
  )
  assert.ok(threadBlock.includes('● <span class="thread-state-verb">${esc(threadStatusLabel(worker))} · </span>'))
  const stateTitleBlock = threadBlock.slice(
    threadBlock.indexOf('const stateTitle ='),
    threadBlock.indexOf('const hasTool')
  )
  assert.ok(stateTitleBlock.includes('threadStatusTitle(worker)'))
  assert.ok(stateTitleBlock.includes('elapsed'))
  assert.ok(threadBlock.includes('title="${esc(stateTitle)}"'))
  assert.match(css, /\.bot-card\s*\{[^}]*container-type:\s*inline-size;[^}]*container-name:\s*botcard;/s)
  assert.match(css, /\.thread-state-verb\s*\{\s*display:\s*none;\s*\}/s)
  assert.match(
    css,
    /@container\s+botcard\s+\(min-width:\s*520px\)\s*\{\s*\.thread-state-verb\s*\{\s*display:\s*inline;\s*\}\s*\}/s
  )
  assert.equal(/@container\s+cockpit\s+\(min-width:\s*720px\)\s*\{\s*\.thread-state-verb/.test(css), false)
})

test('CARD-2: cleanDecorativeTitle limpa marcadores e prefere título do item quando a 1ª linha é decorativa', () => {
  assert.equal(cleanDecorativeTitle('=== Entrega final ==='), 'Entrega final')
  assert.equal(cleanDecorativeTitle('### **Ajustar painel**'), 'Ajustar painel')
  assert.equal(cleanDecorativeTitle('---'), '')
  assert.equal(cleanDecorativeTitle('---\nTarefa real'), 'Tarefa real')
  assert.equal(cleanDecorativeTitle('===', 'Título do item'), 'Título do item')
  assert.equal(cleanDecorativeTitle('**Título**'), 'Título')
  assert.equal(cleanDecorativeTitle('### Título ###'), 'Título')
  assert.equal(cleanDecorativeTitle(undefined, 'Fallback limpo'), 'Fallback limpo')

  assert.equal(
    workerReadableTitle({
      title: '=== Tarefa decorativa ===',
      workspaceLabel: 'wt-synth',
      worktreeBranch: 'feat/x',
      dispatchId: 'ctx_synth'
    }),
    'Tarefa decorativa'
  )
  assert.equal(
    workerReadableTitle({
      title: '---',
      itemTitle: 'Item vinculado',
      workspaceLabel: 'wt-synth',
      worktreeBranch: 'feat/x',
      dispatchId: 'ctx_synth'
    }),
    'Item vinculado'
  )
})

test('CARD-2: graph-builder limpa título decorativo do worker e do timeline', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        rawItem({
          number: 81,
          title: 'Título limpo do item',
          status: 'in-progress',
          links: [
            { kind: 'dispatch', ref: 'ctx_dec', state: 'working', title: '=== Entrega decorativa ===' }
          ]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_dec',
        taskId: 'task-dec',
        state: 'working',
        workspace: 'wt-dec',
        host: 'local'
      }
    ],
    worktrees: [{ worktreeId: 'wt-dec', bot: 'Frontend Bot', hostId: 'local' }],
    workerShows: {}
  })
  const worker = snap.bots[0].activeWorkers.find((entry) => entry.dispatchId === 'ctx_dec')
  assert.equal(worker?.title, 'Entrega decorativa')
  const node = snap.items[0].timelineNodes?.find(
    (entry) => entry.kind === 'worker' && entry.dispatchId === 'ctx_dec'
  )
  assert.equal(node?.taskTitle, 'Entrega decorativa')
})

test('CARD-3: linha secundária dá respiro ao modelo curto e à ferramenta atual', () => {
  const frame = readFrame()
  const css = readCss()
  const threadBlock = frame.slice(
    frame.indexOf('function workerThread'),
    frame.indexOf('function botCountSummary')
  )
  assert.ok(threadBlock.includes('<div class="thread-row thread-row-3">'))
  assert.ok(threadBlock.includes('const row3ToolHtml = isSession ? \'\' : headToolLineHtml'))
  assert.ok(threadBlock.includes('<div class="thread-tool-line">${headToolHtml}</div>'))
  assert.equal(css.includes('.thread-subline'), false)
  assert.match(
    css,
    /\.thread-row-3 \.thread-model-group\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;/s
  )
  assert.match(
    css,
    /\.thread-row-3 \.thread-model\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*none;/s
  )
  assert.match(css, /\.thread-tool-line\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*margin-top:\s*0;[^}]*overflow:\s*hidden;/s)
  assert.match(css, /\.thread-row-3 \.thread-tool-line\s*\{[^}]*flex:\s*1 1 0;[^}]*min-width:\s*0;[^}]*margin-top:\s*0;[^}]*overflow:\s*hidden;/s)
  assert.match(css, /\.thread-tool-line\s+\.thread-head-tool\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s)
  assert.match(css, /\.thread-head-tool\s*\{[^}]*flex:\s*1 1 auto;/s)
})

// --- CARD-4 -----------------------------------------------------------------------------

test('CARD-4: sessão executa no chat mais antigo e pareia título/chatId/Pedido pelo orcaSessionId do agente', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-pair',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: UUID_A,
            stateStartedAt: NOW - 300_000
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-fe': [
        {
          id: UUID_A,
          title: 'Chat antigo em execução',
          lastActivityAt: NOW - 240_000,
          lastAsked: 'Pedido do chat em execução'
        },
        {
          id: UUID_B,
          title: 'Chat recente paralelo',
          lastActivityAt: NOW - 5_000,
          lastAsked: 'Pedido do chat recente'
        }
      ]
    }
  })
  const session = snap.bots[0].activeWorkers[0]
  assert.equal(session?.kind, 'session')
  assert.equal(session?.chatId, UUID_A)
  assert.equal(session?.title, 'Chat antigo em execução')
  assert.equal(session?.prompt, 'Pedido do chat em execução')
  assert.equal(session?.dispatchId, `session:bot-fe:${UUID_A}`)
})

test('CARD-4: sem sessão correspondente mantém o chat aberto mais recente como fallback', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [botRecord({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-fallback',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: UUID_C,
            stateStartedAt: NOW - 300_000
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-fe': [
        {
          id: UUID_A,
          title: 'Chat aberto antigo',
          lastActivityAt: NOW - 240_000,
          lastAsked: 'Pedido antigo'
        },
        {
          id: UUID_B,
          title: 'Chat aberto mais recente',
          lastActivityAt: NOW - 5_000,
          lastAsked: 'Pedido mais recente'
        }
      ]
    }
  })
  const session = snap.bots[0].activeWorkers[0]
  assert.equal(session?.kind, 'session')
  assert.equal(session?.chatId, UUID_B)
  assert.equal(session?.title, 'Chat aberto mais recente')
  assert.equal(session?.prompt, 'Pedido mais recente')
  assert.equal(session?.dispatchId, `session:bot-fe:${UUID_B}`)
})
