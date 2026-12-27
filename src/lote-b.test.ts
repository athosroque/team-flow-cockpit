// Testes dedicados do Lote B (P1-6..P1-12, P1-14 e CARD-1..CARD-4).
// Fixtures 100% sintéticas, sem CLI/SSH/rede reais.
import { assert, test } from 'orca/testing'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { readPanelSource } from './panel-source-helper'
import { readPanelCss } from './panel-css-helper'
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
  return readPanelCss()
}

function readWorkerSource(): string {
  const dir = resolve(import.meta.dirname, 'worker')
  return [
    readFileSync(resolve(import.meta.dirname, 'worker.ts'), 'utf8'),
    ...readdirSync(dir)
      .filter((name) => name.endsWith('.ts'))
      .sort()
      .map((name) => readFileSync(resolve(dir, name), 'utf8'))
  ].join('\n')
}

// --- P1-6 -------------------------------------------------------------------------------

test('P1-6: findAgentMailSenderBot resolve por senderSessionId + sessionBots e card não usa Pedido', () => {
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
  assert.equal(frame.includes('findAgentMailSenderBot'), false)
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

  const frameWorker = readWorkerSource()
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
