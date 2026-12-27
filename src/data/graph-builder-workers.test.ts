// Testes do agregador/derivações: status, estágio, progresso, próximo passo, resumo,
// filtro de concluídos e ordenação. Tudo com fixtures determinísticas (sem CLI nem disco).
import { assert, test } from 'orca/testing'
import {
  MAX_TASK_CHECKLIST_BLOCK_BYTES,
  SAFE_SNAPSHOT_BYTES,
  buildItemTimeline,
  buildSnapshot,
  compactSnapshotToByteBudget,
  enforceTaskChecklistBudget,
  taskChecklistBlockBytes,
  ageBand,
  classifyWorkerAttention,
  deriveItemOrigin,
  deriveNextStep,
  deriveProgress,
  deriveStage,
  deriveStatus,
  extractPrInfo,
  formatAgeCompact,
  formatPrLabel,
  humanizeFailureReason,
  isRedundantNextStep,
  lastWorkspaceWorkerIndices,
  planTimelineRows,
  extractRawQuestionText,
  normalizeStatusKey,
  prLabelForItem,
  prStateLabel,
  prStateTone,
  questionPreviewText,
  resolveHostDisplay,
  sortItems,
  stageLongLabel,
  stageShortLabel,
  summarize,
  summarizeReason,
  taskStatusLabel,
  taskStatusPillLabel,
  translatePrChecks,
  utf8ByteLength,
  workerStateLabel,
  workerStateTone
} from './graph-builder'
import { resolveAvatarSource, modelLabelFor } from './bot-fs-reader'
import { toJsonSnapshot } from './json-snapshot'
import { encodePng } from './png'
import { MAX_POST_BYTES, prepareSnapshotCandidate } from '../worker'
import type {
  BotFsRecord,
  BotNode,
  ItemTimelineNode,
  LocalUsageSnapshot,
  RawItem,
  RawWorker,
  RawWorktree,
  SessionTaskChecklist,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerExecution
} from '../types'

const NOW = 1_800_000_000_000

function record(overrides: Partial<BotFsRecord> & { folder: string; id: string; name: string; agent: string }): BotFsRecord {
  return {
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

function item(overrides: Partial<RawItem> & { number: number; title: string; status: string }): RawItem {
  return {
    updatedAt: NOW - 60_000,
    links: [],
    ...overrides
  }
}

const bots: BotFsRecord[] = [
  record({ folder: 'studio-bot', id: 'bot-lead', name: 'Lead Bot', agent: 'antigravity' }),
  record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }),
  record({ folder: 'review-bot-folder', id: 'bot-aud', name: 'Review Bot', agent: 'antigravity' }),
  record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })
]

const itemsByBotName: Record<string, RawItem[]> = {
  'Frontend Bot': [
    item({
      number: 1,
      title: 'Escolher modelo de imagem',
      status: 'needs-you',
      question: 'FLUX 3.1 ou Nano Banana?'
    }),
    item({
      number: 2,
      title: 'Aguardar CI do PR',
      status: 'waiting',
      wait: { text: 'CI do PR #65647' }
    }),
    item({
      number: 3,
      title: 'Implementar card',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_live',
          state: 'working',
          startedAt: NOW - 30_000
        }
      ]
    }),
    item({
      number: 6,
      title: 'Auditar envelope',
      status: 'in-progress',
      assignee: { kind: 'bot', botId: 'bot-aud', name: 'Review Bot' },
      links: [{ kind: 'pr', ref: 'https://github.com/acme/repo/pull/9' }]
    }),
    item({
      number: 7,
      title: 'Entrega recém concluída',
      status: 'done',
      updatedAt: NOW - 3_600_000
    }),
    item({
      number: 8,
      title: 'Entrega antiga',
      status: 'done',
      updatedAt: NOW - 48 * 3_600_000
    }),
    item({ number: 9, title: 'Próxima da fila', status: 'planned' })
  ],
  'Lead Bot': [
    item({
      number: 4,
      title: 'Validar diff do worker',
      status: 'in-progress',
      links: [
        { kind: 'dispatch', ref: 'ctx_done', state: 'completed', settledAt: NOW - 120_000 }
      ]
    }),
    item({
      number: 5,
      title: 'Corrigir falha do worker',
      status: 'in-progress',
      links: [{ kind: 'dispatch', ref: 'ctx_fail', state: 'failed', reason: 'OOM' }]
    })
  ]
}

const workers: RawWorker[] = [
  {
    dispatchId: 'ctx_live',
    taskId: 'task-live',
    state: 'ready',
    liveness: 'live',
    agent: 'opencode',
    workspace: 'wt-1',
    host: 'local'
  }
]

const worktrees: RawWorktree[] = [
  {
    worktreeId: 'wt-1',
    bot: 'Frontend Bot',
    hostId: 'local',
    branch: 'feat/ui-card',
    displayName: 'feat/ui-card',
    agents: [{ state: 'working', agentType: 'opencode', lastAssistantMessage: 'rodando tsc' }]
  }
]

const snapshot = buildSnapshot({
  now: NOW,
  showDoneHours: 24,
  bots,
  botMeta: [],
  itemsByBotName,
  workers,
  worktrees,
  workerShows: {}
})

function byNumber(number: number): TaskFlowItem {
  const found = snapshot.items.find((candidate) => candidate.number === number)
  assert.ok(found, `item #${number} deveria existir`)
  return found as TaskFlowItem
}

test('Item 174: originSessionId do chat-pai de Handoff vem da sessão remetente real', () => {
  const targetSessionId = '11111111-1111-4111-8111-111111111111'
  const sourceSessionId = '22222222-2222-4222-8222-222222222222'
  const localUsage: LocalUsageSnapshot = {
    sessionModels: {},
    chatTokens: {},
    chatRounds: {},
    dispatches: {},
    itemsByUid: {
      'uid-174': {
        uid: 'uid-174',
        number: 174,
        ownerBotId: 'bot-dev',
        chatId: 'chat-home-174',
        delegatedSessions: [
          {
            sessionId: targetSessionId,
            messageId: 'msg_174',
            sourceSessionId,
            parentSessionId: sourceSessionId
          }
        ]
      }
    },
    itemsByKey: {}
  }
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-dev': [
        {
          id: 'chat-home-174',
          title: 'Home',
          home: true,
          closed: false,
          lastActivityAt: NOW - 10_000,
          provider: 'opencode',
          model: 'opencode-go/deepseek-v4.1-flash'
        },
        {
          id: targetSessionId,
          title: 'Team lead-3D: Item 174: Polir handoff',
          home: false,
          closed: false,
          lastActivityAt: NOW - 1_000,
          provider: 'opencode',
          model: 'opencode-go/deepseek-v4.1-flash'
        }
      ]
    },
    localUsage
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-dev')
  assert.equal(bot?.recentNonHomeChat?.sessionId, targetSessionId)
  assert.equal(bot?.recentNonHomeChat?.originSessionId, sourceSessionId)
})

test('Item 174: worker recebe agentSessionId real do agente do worktree para foco direto', () => {
  const agentSessionId = '33333333-3333-4333-8333-333333333333'
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'orca-dev', id: 'bot-dev', name: 'Orca-Dev', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      {
        dispatchId: 'ctx_agent_focus',
        taskId: 'task-agent-focus',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-agent-focus',
        host: 'local',
        startedAt: NOW - 5_000
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-agent-focus',
        bot: 'Orca-Dev',
        hostId: 'local',
        status: 'working',
        displayName: 'agent-focus',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: agentSessionId,
            address: `orca_session_id:${agentSessionId}`,
            startedAt: NOW - 5_000
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {}
  })
  const worker = snap.bots
    .find((entry) => entry.id === 'bot-dev')
    ?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_agent_focus')
  assert.equal(worker?.agentSessionId, agentSessionId)
})

test('worker dispatch e sessão Home casam effort pelo orcaSessionId/chatId no mapa do model', () => {
  const workerSessionId = '44444444-4444-4444-8444-444444444444'
  const chatSessionId = '55555555-5555-4555-8555-555555555555'
  const mapSessionId = '66666666-6666-4666-8666-666666666666'
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }),
      record({ folder: 'lead-bot', id: 'bot-lead', name: 'Lead Bot', agent: 'opencode' }),
      record({ folder: 'repo-bot', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Lead Bot': [
        item({
          number: 95,
          title: 'Worker com effort vivo',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_effort', state: 'working' }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_effort',
        taskId: 'task-effort',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-effort',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-effort',
        bot: 'Lead Bot',
        hostId: 'local',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: workerSessionId,
            address: `orca_session_id:${workerSessionId}`
          }
        ]
      },
      {
        worktreeId: 'wt-home-effort',
        bot: 'Frontend Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: chatSessionId,
            address: `orca_session_id:${chatSessionId}`
          }
        ]
      },
      {
        worktreeId: 'wt-map-effort',
        bot: 'Repo Bot',
        botHome: true,
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: mapSessionId,
            address: `orca_session_id:${mapSessionId}`
          }
        ]
      }
    ],
    workerShows: {},
    orcaAgents: [
      {
        orcaSessionId: workerSessionId,
        agent: 'opencode',
        model: 'opencode-go/deepseek-v4.1-flash',
        effort: 'HIGH',
        effortSource: 'default'
      },
      {
        orcaSessionId: mapSessionId,
        agent: 'opencode',
        effort: 'LOW'
      }
    ],
    botChats: {
      'bot-fe': [
        {
          id: chatSessionId,
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 1_000,
          model: 'opencode-go/deepseek-v4-pro',
          effort: 'MAX',
          effortSource: 'default'
        }
      ],
      'bot-repo': [
        {
          id: mapSessionId,
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 1_000,
          model: 'opencode-go/deepseek-v4.1-flash'
        }
      ]
    }
  })

  const lead = snap.bots.find((bot) => bot.id === 'bot-lead')
  const worker = lead?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_effort')
  assert.equal(worker?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(worker?.effort, 'HIGH')
  assert.equal(worker?.effortSource, 'default')
  assert.equal(worker?.agentIconSrc, 'assets/agent-icons/opencode.png')

  const frontend = snap.bots.find((bot) => bot.id === 'bot-fe')
  const chatSession = frontend?.activeWorkers.find((entry) => entry.kind === 'session')
  assert.equal(chatSession?.modelLabel, 'OpenCode Go · deepseek-v4-pro')
  assert.equal(chatSession?.effort, 'MAX')
  assert.equal(chatSession?.effortSource, 'default')
  assert.equal(frontend?.modelLabel, 'OpenCode Go · deepseek-v4-pro')
  assert.equal(frontend?.effort, 'MAX')
  assert.equal(frontend?.effortSource, 'default')

  const repo = snap.bots.find((bot) => bot.id === 'bot-repo')
  const mapSession = repo?.activeWorkers.find((entry) => entry.kind === 'session')
  assert.equal(mapSession?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(mapSession?.effort, 'LOW')
  assert.equal(mapSession?.effortSource, undefined)
  assert.equal(repo?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  // Topo do card lê só o chat Home: effort do agent list não vaza para o topo.
  assert.equal(repo?.effort, undefined)
  assert.equal(repo?.effortSource, undefined)
})

test('WorkerExecution usa provider/model real do worker-show quando worker-list só informa o motor', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 80,
          title: 'Worker com modelo real no worker-show',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_show', state: 'working' }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_show',
        taskId: 'task-show',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-show',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-show',
        bot: 'Frontend Bot',
        hostId: 'local',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {
      ctx_show: {
        dispatchId: 'ctx_show',
        providerModel: 'opencode/opencode-go/deepseek-v4.1-flash'
      }
    }
  })
  const worker = snap.bots
    .find((bot) => bot.name === 'Frontend Bot')
    ?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_show')
  assert.equal(worker?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(worker?.modelStatus, 'standard')
})

test('WorkerExecution usa modelo explícito do worker-list como standard', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 81,
          title: 'Worker caiu no modelo gratuito',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_free', state: 'working' }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_free',
        taskId: 'task-free',
        state: 'working',
        agent: 'opencode/big-pickle',
        workspace: 'wt-free',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-free',
        bot: 'Frontend Bot',
        hostId: 'local',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const worker = snap.bots
    .find((bot) => bot.name === 'Frontend Bot')
    ?.activeWorkers.find((entry) => entry.dispatchId === 'ctx_free')
  assert.equal(worker?.modelLabel, 'OpenCode · big-pickle')
  assert.equal(worker?.modelStatus, 'standard')
})

test('sessão viva exibe metadado real do agente do worktree e rótulo honesto quando ausente', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }),
      record({ folder: 'build-bot', id: 'bot-cost', name: 'Build Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-session-free',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            agent: 'opencode/big-pickle'
          }
        ]
      },
      {
        worktreeId: 'wt-session-unknown',
        bot: 'Build Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const sessionFree = snap.bots
    .find((bot) => bot.name === 'Frontend Bot')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(sessionFree?.modelLabel, 'OpenCode · big-pickle')
  assert.equal(sessionFree?.modelStatus, 'standard')

  const sessionUnknown = snap.bots
    .find((bot) => bot.name === 'Build Bot')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(sessionUnknown?.modelLabel, 'OpenCode · modelo não especificado (padrão)')
  assert.equal(sessionUnknown?.modelStatus, 'unspecified')
  assert.equal(sessionUnknown?.modelLabel.includes('DeepSeek'), false)
})

test('sessão Home sem model no chat ignora model global do opencode.jsonc e fica neutra', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home-global',
        bot: 'Repo Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {},
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const session = snap.bots
    .find((bot) => bot.name === 'Repo Bot')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(session?.modelLabel, 'OpenCode · modelo não especificado (padrão)')
  assert.equal(session?.modelStatus, 'unspecified')
  assert.equal(session?.modelLabel.includes('deepseek'), false)
})

test('sessão Home usa model do chat (liveModel) e ignora global/launch mesmo quando divergem', () => {
  const sessionId = '11111111-1111-4111-8111-111111111111'
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'integration',
        id: 'bot-repo',
        name: 'Repo Bot',
        agent: 'opencode',
        launchModel: 'opencode-go/deepseek-v4.1-flash'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-home-live',
        bot: 'Repo Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: sessionId,
            address: `orca_session_id:${sessionId}`
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-repo': [
        {
          id: sessionId,
          title: 'Home',
          home: true,
          lastActivityAt: NOW - 1_000,
          model: 'opencode-go/glm-5.3'
        }
      ]
    },
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const bot = snap.bots.find((entry) => entry.name === 'Repo Bot')
  const session = bot?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(session?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(session?.modelStatus, 'standard')
  assert.equal(session?.chatId, sessionId)
  assert.equal(bot?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(bot?.modelStatus, 'standard')
})

test('sessão viva usa model de agent list e cai em neutro quando chat/sessão não informam', () => {
  const sessionId = '22222222-2222-4222-8222-222222222222'
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-agent-list',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: sessionId,
            address: `orca_session_id:${sessionId}`
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-fe': [
        { id: sessionId, title: 'Home', home: true, lastActivityAt: NOW - 1_000, model: null }
      ]
    },
    orcaAgents: [
      {
        orcaSessionId: sessionId,
        agent: 'opencode',
        model: 'opencode-go/glm-5.3'
      }
    ]
  })
  const session = snap.bots
    .find((bot) => bot.name === 'Frontend Bot')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(session?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(session?.modelStatus, 'standard')
})

test('linha de subagente usa model vivo da sessão em agent list e fica neutra sem model', () => {
  const liveSessionId = '33333333-3333-4333-8333-333333333333'
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 90,
          title: 'Subagente com modelo vivo',
          status: 'in-progress',
          links: [
            { kind: 'dispatch', ref: 'ctx_live', state: 'working' },
            { kind: 'dispatch', ref: 'ctx_unknown', state: 'working' }
          ]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_live',
        taskId: 'task-live',
        state: 'working',
        agent: 'opencode/opencode-go/deepseek-v4.1-flash',
        workspace: 'wt-live',
        host: 'local'
      },
      {
        dispatchId: 'ctx_unknown',
        taskId: 'task-unknown',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-unknown',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-live',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            orcaSessionId: liveSessionId,
            address: `orca_session_id:${liveSessionId}`
          }
        ]
      },
      {
        worktreeId: 'wt-unknown',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {
      ctx_live: {
        dispatchId: 'ctx_live',
        providerModel: 'opencode/opencode-go/deepseek-v4.1-flash'
      }
    },
    orcaAgents: [
      {
        orcaSessionId: liveSessionId,
        agent: 'opencode',
        model: 'opencode-go/glm-5.3'
      }
    ],
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const workers = snap.bots.find((bot) => bot.name === 'Frontend Bot')?.activeWorkers ?? []
  const live = workers.find((worker) => worker.dispatchId === 'ctx_live')
  assert.equal(live?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(live?.modelStatus, 'standard')

  const unknown = workers.find((worker) => worker.dispatchId === 'ctx_unknown')
  assert.equal(unknown?.modelLabel, modelLabelFor('opencode'))
  assert.equal(unknown?.modelStatus, 'unspecified')
  assert.equal(unknown?.modelLabel.includes('deepseek'), false)
})

test('modelo global do opencode.jsonc nunca sobrescreve worker supervisionado nem sessão com modelo explícito', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' }),
      record({ folder: 'build-bot', id: 'bot-cost', name: 'Build Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 85,
          title: 'Worker supervisionado sem modelo explícito',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_no_model', state: 'working' }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_no_model',
        taskId: 'task-no-model',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-ctx',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-ctx',
        bot: 'Frontend Bot',
        hostId: 'local',
        agents: [{ state: 'working', agentType: 'opencode' }]
      },
      {
        worktreeId: 'wt-home-explicit-free',
        bot: 'Build Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', agent: 'opencode/big-pickle' }]
      }
    ],
    workerShows: {},
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const supervised = snap.bots
    .find((bot) => bot.name === 'Frontend Bot')
    ?.activeWorkers.find((worker) => worker.dispatchId === 'ctx_no_model')
  assert.equal(supervised?.modelLabel, modelLabelFor('opencode'))
  assert.equal(supervised?.modelStatus, 'unspecified')

  const explicitFree = snap.bots
    .find((bot) => bot.name === 'Build Bot')
    ?.activeWorkers.find((worker) => worker.kind === 'session')
  assert.equal(explicitFree?.modelLabel, 'OpenCode · big-pickle')
  assert.equal(explicitFree?.modelStatus, 'standard')
})

test('buildItemTimeline propaga modelLabel/modelStatus do worker real', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 82,
      title: 'Worker com modelo real',
      status: 'in-progress',
      links: [
        {
          kind: 'dispatch',
          ref: 'ctx_timeline_model',
          state: 'working',
          agent: 'opencode/opencode-go/deepseek-v4.1-flash'
        }
      ]
    }),
    status: 'in-progress',
    stage: 'autor',
    nextStepLabel: 'Executando',
    ownerBotName: 'Frontend Bot',
    ownerEngine: 'opencode',
    workers: [
      {
        dispatchId: 'ctx_timeline_model',
        taskId: 'task-timeline',
        state: 'working',
        agent: null
      }
    ],
    worktrees: [],
    workerShows: {}
  })
  const node = timeline.nodes.find((entry) => entry.kind === 'worker')
  assert.equal(node?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(node?.modelStatus, 'standard')
})

test('buildItemTimeline resolve modelo real de worker concluído via metadados do worktree', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 83,
      title: 'Worker concluído com metadados',
      status: 'reviewing',
      links: [{ kind: 'dispatch', ref: 'ctx_done_model', state: 'succeeded', agent: 'opencode' }]
    }),
    status: 'reviewing',
    stage: 'auditor',
    nextStepLabel: 'Revisando',
    ownerBotName: 'Frontend Bot',
    ownerEngine: 'opencode',
    workers: [
      {
        dispatchId: 'ctx_done_model',
        taskId: 'task-done',
        state: 'succeeded',
        agent: 'opencode',
        workspace: 'wt-done-model'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-done-model',
        bot: 'Frontend Bot',
        agents: [
          { state: 'done', agentType: 'opencode', provider: 'opencode-go', model: 'deepseek-v4.1-flash' }
        ]
      }
    ],
    workerShows: {}
  })
  const node = timeline.nodes.find((entry) => entry.kind === 'worker')
  assert.equal(node?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(node?.modelStatus, 'standard')
})

test('buildItemTimeline não grava rótulo de modelo não especificado quando só há o motor', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 84,
      title: 'Worker sem modelo registrado',
      status: 'reviewing',
      links: [{ kind: 'dispatch', ref: 'ctx_done_plain', state: 'succeeded' }]
    }),
    status: 'reviewing',
    stage: 'auditor',
    nextStepLabel: 'Revisando',
    ownerBotName: 'Frontend Bot',
    ownerEngine: 'opencode',
    workers: [
      {
        dispatchId: 'ctx_done_plain',
        taskId: 'task-done-plain',
        state: 'succeeded',
        agent: 'opencode'
      }
    ],
    worktrees: [],
    workerShows: {}
  })
  const node = timeline.nodes.find((entry) => entry.kind === 'worker')
  assert.equal(node?.agent, 'opencode')
  assert.equal(node?.modelLabel, undefined)
  assert.equal(node?.modelStatus, 'unspecified')
  assert.equal(node?.modelLabel?.includes('modelo não especificado') ?? false, false)
})
