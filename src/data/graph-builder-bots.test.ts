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

test('item expõe description, doneMeans, snooze, assignee e issue', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 50,
          title: 'Item rico',
          status: 'needs-you',
          description: 'Descreve o trabalho em detalhe.',
          doneMeans: 'Entregue com testes verdes.',
          snoozedUntil: NOW + 60_000,
          assignee: { kind: 'bot', botId: 'bot-aud', name: 'Review Bot' },
          links: [{ kind: 'issue', url: 'https://github.com/acme/repo/issues/7' }]
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const rich = snap.items.find((entry) => entry.number === 50)
  assert.ok(rich)
  assert.equal(rich?.description, 'Descreve o trabalho em detalhe.')
  assert.equal(rich?.doneMeans, 'Entregue com testes verdes.')
  assert.equal(rich?.snoozedUntilMs, NOW + 60_000)
  assert.equal(rich?.assigneeBotName, 'Review Bot')
  assert.equal(rich?.linkedIssueUrl, 'https://github.com/acme/repo/issues/7')
})

test('assignee igual ao dono do bot não é exposto como assigneeBotName', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 51,
          title: 'Sem assignee extra',
          status: 'in-progress',
          assignee: { kind: 'bot', botId: 'bot-fe', name: 'Frontend Bot' }
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(snap.items.find((entry) => entry.number === 51)?.assigneeBotName, undefined)
})

test('bot expõe paused e linked vindos do bot list', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [
      { id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode', paused: true, linked: ['GitHub', 'Linear'] }
    ],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(snap.bots[0].paused, true)
  assert.deepEqual(snap.bots[0].linked, ['GitHub', 'Linear'])
})

test('BotNode expõe identidade de host/ambiente: local, remoto nomeado e fallback SSH sem inventar modelo', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'local-bot', id: 'bot-local', name: 'Local Bot', agent: 'opencode' }),
      record({
        folder: 'studio-bot',
        id: 'bot-studio',
        name: 'Studio Bot',
        agent: 'opencode',
        hostKind: 'ssh'
      }),
      record({
        folder: 'fallback-bot',
        id: 'bot-fallback',
        name: 'Fallback Bot',
        agent: 'opencode',
        hostKind: 'ssh'
      }),
      record({
        folder: 'detail-bot',
        id: 'bot-detail',
        name: 'Detail Bot',
        agent: 'opencode',
        hostKind: 'ssh'
      })
    ],
    botMeta: [
      {
        id: 'bot-local',
        name: 'Local Bot',
        agent: 'opencode',
        hostKind: 'local',
        hostId: 'local'
      },
      {
        id: 'bot-studio',
        name: 'Studio Bot',
        agent: 'opencode',
        hostKind: 'ssh',
        hostId: 'runtime:studio-env',
        hostDetail: 'remote-studio',
        hostEnvironment: 'remote-studio'
      },
      {
        id: 'bot-fallback',
        name: 'Fallback Bot',
        agent: 'opencode',
        hostKind: 'ssh'
      },
      {
        id: 'bot-detail',
        name: 'Detail Bot',
        agent: 'opencode',
        hostKind: 'ssh',
        hostDetail: 'eu-runner'
      }
    ],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const byId = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const local = byId.get('bot-local')
  assert.equal(local?.hostKind, 'local')
  assert.equal(local?.hostId, 'local')
  assert.equal(local?.hostDetail, undefined)
  assert.equal(local?.hostEnvironment, undefined)
  assert.equal(local?.modelStatus, 'unspecified')

  const studio = byId.get('bot-studio')
  assert.equal(studio?.hostKind, 'ssh')
  assert.equal(studio?.hostId, 'runtime:studio-env')
  assert.equal(studio?.hostDetail, 'remote-studio')
  assert.equal(studio?.hostEnvironment, 'remote-studio')
  assert.equal(studio?.modelStatus, 'unspecified')

  const fallback = byId.get('bot-fallback')
  assert.equal(fallback?.hostKind, 'ssh')
  assert.equal(fallback?.hostId, undefined)
  assert.equal(fallback?.hostDetail, undefined)
  assert.equal(fallback?.hostEnvironment, undefined)
  assert.equal(fallback?.modelStatus, 'unspecified')

  const detail = byId.get('bot-detail')
  assert.equal(detail?.hostKind, 'ssh')
  assert.equal(detail?.hostDetail, 'eu-runner')
  assert.equal(detail?.hostEnvironment, 'eu-runner', 'compatibilidade: hostDetail vira hostEnvironment')
})

test('BotNode.hostEnvironment sobrevive à compactação de snapshot', () => {
  const environments = ['remote-studio', 'eu-runner', 'gpu-cloud', 'remote-studio', 'eu-runner', 'gpu-cloud']
  const botRecords = environments.map((_, index) =>
    record({
      folder: `remote-bot-${index}`,
      id: `bot-remote-${index}`,
      name: `Remote Bot ${index}`,
      agent: 'opencode',
      hostKind: 'ssh',
      fullRoleLabel: 'Papel longo da automação '.repeat(200)
    })
  )
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: botRecords,
    botMeta: botRecords.map((bot, index) => ({
      id: bot.id,
      name: bot.name,
      agent: bot.agent,
      hostKind: 'ssh' as const,
      hostDetail: environments[index],
      hostEnvironment: environments[index]
    })),
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.ok(utf8ByteLength(JSON.stringify(snap)) > 16_384)
  const compacted = compactSnapshotToByteBudget(snap, 16_384)
  assert.equal(compacted.compacted, true)
  assert.equal(compacted.withinBudget, true)
  assert.equal(compacted.snapshot.bots.length, 6)
  const byId = new Map(compacted.snapshot.bots.map((bot) => [bot.id, bot]))
  botRecords.forEach((bot, index) => {
    assert.equal(byId.get(bot.id)?.hostEnvironment, environments[index])
  })
})

test('modelLabelFor extrai provider/model dinamicamente e não assume DeepSeek sem modelo real', () => {
  assert.equal(modelLabelFor('opencode/opencode-go/deepseek-v4.1-flash'), 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(modelLabelFor('opencode/opencode/claude-sonnet'), 'OpenCode · claude-sonnet')
  assert.equal(modelLabelFor('opencode/big-pickle'), 'OpenCode · big-pickle')
  assert.equal(modelLabelFor('opencode'), 'OpenCode · modelo não especificado (padrão)')
  assert.equal(modelLabelFor('opencode').includes('DeepSeek'), false)
  assert.equal(modelLabelFor('antigravity'), 'Antigravity · modelo não especificado (padrão)')
})

test('BotNode usa model do chat real (não launch.model) e preserva rawAgent/launchModel/effort', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'ag-bot',
        id: 'bot-ag',
        name: 'Ag Bot',
        agent: 'antigravity',
        launchModel: 'gemini-4-hydrogen',
        launchEffort: 'high'
      }),
      record({
        folder: 'claude-bot',
        id: 'bot-claude',
        name: 'Claude Bot',
        agent: 'claude',
        rawAgent: 'claude',
        launchModel: 'claude-opus-4-6'
      }),
      record({
        folder: 'codex-bot',
        id: 'bot-codex',
        name: 'Codex Bot',
        agent: 'codex',
        rawAgent: 'codex',
        launchModel: 'gpt-5.4'
      }),
      record({
        folder: 'oc-bot',
        id: 'bot-oc',
        name: 'OpenCode Bot',
        agent: 'opencode',
        launchModel: 'opencode-go/deepseek-v4.1-flash'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-ag': [{ id: 'chat-ag', title: 'Home', home: true, model: 'gemini-4-hydrogen' }],
      'bot-claude': [{ id: 'chat-claude', title: 'Home', home: true, model: 'claude-opus-4-6' }],
      'bot-codex': [{ id: 'chat-codex', title: 'Home', home: true, model: 'gpt-5.4' }],
      'bot-oc': [
        { id: 'chat-oc', title: 'Home', home: true, model: 'opencode-go/deepseek-v4.1-flash' }
      ]
    }
  })
  const byId = new Map(snap.bots.map((bot) => [bot.id, bot]))

  const ag = byId.get('bot-ag')
  assert.equal(ag?.agent, 'antigravity')
  assert.equal(ag?.rawAgent, 'antigravity')
  assert.equal(ag?.modelLabel, 'Antigravity · gemini-4-hydrogen')
  assert.equal(ag?.modelStatus, 'standard')
  assert.equal(ag?.launchModel, 'gemini-4-hydrogen')
  assert.equal(ag?.launchEffort, 'high')

  const claude = byId.get('bot-claude')
  assert.equal(claude?.agent, 'other')
  assert.equal(claude?.rawAgent, 'claude')
  assert.equal(claude?.modelLabel, 'Claude · claude-opus-4-6')
  assert.equal(claude?.modelStatus, 'standard')
  assert.equal(claude?.launchModel, 'claude-opus-4-6')

  const codex = byId.get('bot-codex')
  assert.equal(codex?.agent, 'other')
  assert.equal(codex?.rawAgent, 'codex')
  assert.equal(codex?.modelLabel, 'Codex · gpt-5.4')
  assert.equal(codex?.modelStatus, 'standard')

  const opencode = byId.get('bot-oc')
  assert.equal(opencode?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(opencode?.modelStatus, 'standard')
})

test('BotNode sem model no chat ignora launch.model/global do OpenCode e fica neutro', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'ag-bot', id: 'bot-ag', name: 'Ag Bot', agent: 'antigravity' }),
      record({
        folder: 'claude-bot',
        id: 'bot-claude',
        name: 'Claude Bot',
        agent: 'claude',
        rawAgent: 'claude',
        launchModel: 'claude-opus-4-6'
      }),
      record({
        folder: 'codex-bot',
        id: 'bot-codex',
        name: 'Codex Bot',
        agent: 'codex',
        rawAgent: 'codex'
      }),
      record({ folder: 'oc-local', id: 'bot-oc-local', name: 'OC Local', agent: 'opencode' }),
      record({
        folder: 'oc-remote',
        id: 'bot-oc-remote',
        name: 'OC Remote',
        agent: 'opencode',
        hostKind: 'ssh'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    opencodeGlobalModel: 'opencode-go/deepseek-v4.1-flash'
  })
  const byId = new Map(snap.bots.map((bot) => [bot.id, bot]))

  const ag = byId.get('bot-ag')
  assert.equal(ag?.modelStatus, 'unspecified')
  assert.equal(ag?.modelLabel?.includes('gemini-4-hydrogen') ?? false, false)
  assert.equal(ag?.launchModel, undefined)

  const claude = byId.get('bot-claude')
  assert.equal(claude?.rawAgent, 'claude')
  assert.equal(claude?.modelStatus, 'unspecified')
  assert.equal(claude?.modelLabel, 'Claude')
  assert.equal(claude?.modelLabel.includes('claude-opus-4-6'), false)
  assert.equal(claude?.launchModel, 'claude-opus-4-6')

  const codex = byId.get('bot-codex')
  assert.equal(codex?.rawAgent, 'codex')
  assert.equal(codex?.modelStatus, 'unspecified')
  assert.equal(codex?.modelLabel, 'Codex')

  const local = byId.get('bot-oc-local')
  assert.equal(local?.modelStatus, 'unspecified')
  assert.equal(local?.modelLabel, 'OpenCode · modelo não especificado (padrão)')
  assert.equal(local?.modelLabel?.includes('deepseek') ?? false, false)

  const remote = byId.get('bot-oc-remote')
  assert.equal(remote?.rawAgent, 'opencode')
  assert.equal(remote?.modelStatus, 'unspecified')
  assert.equal(remote?.modelLabel?.includes('deepseek') ?? false, false)
})

test('BotNode usa chat fechado com model salvo e oculta pill quando chat vem sem model', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'lead-3d', id: 'bot-lead3d', name: 'Team lead-3D', agent: 'opencode' }),
      record({ folder: 'weblab', id: 'bot-weblab', name: 'WebLab-3D', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-lead3d': [
        {
          id: 'chat-home-closed',
          title: 'Home',
          home: true,
          closed: true,
          model: 'opencode-go/glm-5.3'
        }
      ],
      'bot-weblab': [
        { id: 'chat-home-null', title: 'Home', home: true, model: null },
        { id: 'chat-other', title: 'Outra', home: false, model: 'opencode-go/deepseek-v4.1-flash' }
      ]
    }
  })
  const byId = new Map(snap.bots.map((bot) => [bot.id, bot]))
  const lead = byId.get('bot-lead3d')
  assert.equal(lead?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(lead?.modelStatus, 'standard')

  const weblab = byId.get('bot-weblab')
  assert.equal(weblab?.modelStatus, 'unspecified')
  assert.equal(weblab?.modelLabel?.includes('deepseek') ?? false, false)
  assert.equal(weblab?.modelLabel, 'OpenCode · modelo não especificado (padrão)')
})

test('card usa effort do mesmo chat do model (Home aberto > Home fechado salvo > aberto recente) e ignora launchEffort', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'open-home',
        id: 'bot-open-home',
        name: 'Open Home',
        agent: 'opencode',
        launchEffort: 'high'
      }),
      record({
        folder: 'closed-home',
        id: 'bot-closed-home',
        name: 'Closed Home',
        agent: 'opencode',
        launchEffort: 'high'
      }),
      record({
        folder: 'open-fallback',
        id: 'bot-open-fallback',
        name: 'Open Fallback',
        agent: 'opencode'
      }),
      record({
        folder: 'no-effort',
        id: 'bot-no-effort',
        name: 'No Effort',
        agent: 'opencode',
        launchEffort: 'high'
      }),
      record({
        folder: 'default-raw',
        id: 'bot-default-raw',
        name: 'Default Raw',
        agent: 'opencode'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-open-home': [
        {
          id: 'chat-open-home',
          title: 'Home',
          home: true,
          lastActivityAt: NOW,
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'MAX',
          effortSource: 'default'
        },
        {
          id: 'chat-other',
          title: 'Outro',
          home: false,
          lastActivityAt: NOW - 1_000,
          model: 'opencode-go/glm-5.3',
          effort: 'LOW'
        }
      ],
      'bot-closed-home': [
        {
          id: 'chat-home-closed',
          title: 'Home',
          home: true,
          closed: true,
          lastActivityAt: NOW - 5_000,
          model: 'opencode-go/deepseek-v4-pro',
          effort: 'HIGH'
        },
        {
          id: 'chat-open-newer',
          title: 'Aberto',
          lastActivityAt: NOW,
          model: 'opencode-go/glm-5.3',
          effort: 'LOW'
        }
      ],
      'bot-open-fallback': [
        {
          id: 'chat-a',
          title: 'A',
          lastActivityAt: NOW - 10_000,
          model: 'opencode-go/glm-5.3',
          effort: 'HIGH'
        },
        {
          id: 'chat-b',
          title: 'B',
          lastActivityAt: NOW,
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'medium'
        }
      ],
      'bot-no-effort': [
        {
          id: 'chat-no-effort',
          title: 'Home',
          home: true,
          lastActivityAt: NOW,
          model: 'opencode-go/glm-5.3',
          effortSource: 'default'
        }
      ],
      'bot-default-raw': [
        {
          id: 'chat-default-raw',
          title: 'Home',
          home: true,
          lastActivityAt: NOW,
          model: 'opencode-go/glm-5.3',
          effort: 'default'
        }
      ]
    }
  })
  const byId = new Map(snap.bots.map((bot) => [bot.id, bot]))

  const openHome = byId.get('bot-open-home')
  assert.equal(openHome?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(openHome?.effort, 'MAX')
  assert.equal(openHome?.effortSource, 'default')
  assert.equal(openHome?.launchEffort, 'high')

  const closedHome = byId.get('bot-closed-home')
  assert.equal(closedHome?.modelLabel, 'OpenCode Go · deepseek-v4-pro')
  assert.equal(closedHome?.effort, 'HIGH')
  assert.equal(closedHome?.effortSource, undefined)

  const openFallback = byId.get('bot-open-fallback')
  assert.equal(openFallback?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(openFallback?.effort, 'medium')
  assert.equal(openFallback?.effortSource, undefined)

  const noEffort = byId.get('bot-no-effort')
  assert.equal(noEffort?.modelLabel, 'OpenCode Go · glm-5.3')
  assert.equal(noEffort?.effort, undefined)
  assert.equal(noEffort?.effortSource, undefined)
  assert.equal(noEffort?.launchEffort, 'high')

  const defaultRaw = byId.get('bot-default-raw')
  assert.equal(defaultRaw?.effort, 'default')
  assert.equal(defaultRaw?.effortSource, undefined)
})

test('Item 174: bot antigravity ignora Home legada opencode e usa a sessão recente do mesmo provider', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'telemetria-orca',
        id: 'bot-telemetria',
        name: 'Telemetria-Orca',
        agent: 'antigravity',
        rawAgent: 'antigravity'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-telemetria': [
        {
          id: 'chat-home-legacy',
          title: 'Home',
          home: true,
          closed: false,
          lastActivityAt: NOW - 3_600_000,
          provider: 'opencode',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'MAX',
          effortSource: 'default'
        },
        {
          id: 'chat-handoff-ag',
          title: 'Team lead: Revisar item 174',
          home: false,
          closed: false,
          lastActivityAt: NOW - 60_000,
          provider: 'antigravity',
          model: 'gemini-helium',
          effort: 'HIGH',
          effortSource: 'saved'
        }
      ]
    }
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-telemetria')
  assert.ok(bot)
  assert.equal(bot?.agent, 'antigravity')
  assert.equal(bot?.rawAgent, 'antigravity')
  assert.equal(bot?.liveProvider, 'antigravity')
  assert.equal(bot?.modelLabel, 'Antigravity · gemini-helium')
  assert.equal(bot?.modelStatus, 'standard')
  assert.equal(bot?.effort, 'HIGH')
  assert.equal(bot?.effortSource, 'saved')
  assert.equal((bot?.modelLabel ?? '').toLowerCase().includes('deepseek'), false)
  // Telemetria principal continua ancorada na Home; só provider/model/effort do header respeitam o agent oficial.
  assert.equal(bot?.telemetryChat?.sessionId, 'chat-home-legacy')
})

test('Item 174: bot antigravity sem chat do provider novo não exibe modelo legado nem inventa modelo', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'telemetria-orca',
        id: 'bot-telemetria',
        name: 'Telemetria-Orca',
        agent: 'antigravity',
        rawAgent: 'antigravity'
      })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-telemetria': [
        {
          id: 'chat-home-legacy',
          title: 'Home',
          home: true,
          closed: false,
          lastActivityAt: NOW - 3_600_000,
          provider: 'opencode',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'MAX',
          effortSource: 'default'
        }
      ]
    }
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-telemetria')
  assert.ok(bot)
  assert.equal(bot?.agent, 'antigravity')
  assert.equal(bot?.liveProvider, undefined)
  assert.equal(bot?.modelLabel, 'Antigravity · modelo não especificado (padrão)')
  assert.equal(bot?.modelStatus, 'unspecified')
  assert.equal(bot?.effort, undefined)
  assert.equal((bot?.modelLabel ?? '').toLowerCase().includes('deepseek'), false)
  assert.equal((bot?.modelLabel ?? '').toLowerCase().includes('gemini'), false)
})

test('Item 174: bot opencode com Home opencode mantém provider/model/effort sem regressão', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'oc-bot', id: 'bot-oc', name: 'OpenCode Bot', agent: 'opencode', rawAgent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {},
    botChats: {
      'bot-oc': [
        {
          id: 'chat-home-oc',
          title: 'Home',
          home: true,
          closed: false,
          lastActivityAt: NOW - 10_000,
          provider: 'opencode',
          model: 'opencode-go/deepseek-v4.1-flash',
          effort: 'HIGH'
        }
      ]
    }
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-oc')
  assert.ok(bot)
  assert.equal(bot?.liveProvider, 'opencode')
  assert.equal(bot?.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(bot?.modelStatus, 'standard')
  assert.equal(bot?.effort, 'HIGH')
})
