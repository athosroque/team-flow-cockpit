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

test('formatUtcTimesToBrasilia aplicado em nextStepLabel/waitingReason/question do snapshot', () => {
  const snap = buildSnapshot({
    now: Date.UTC(2026, 11, 14, 18, 0, 0),
    showDoneHours: 72,
    bots: [
      {
        folder: 'frontend-bot',
        id: 'frontend-bot',
        name: 'Frontend Bot',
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
    ],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        {
          number: 77,
          title: 'Item com horário UTC',
          status: 'waiting',
          question: 'Revisar às 18:00 UTC',
          wait: { text: 'Janela 2026-12-14 18:00 UTC' },
          updatedAt: Date.UTC(2026, 11, 14, 12, 0, 0)
        }
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const item = snap.items.find((it) => it.number === 77)
  assert.ok(item)
  assert.equal(item?.question, 'Revisar às 15:00 BRT')
  assert.equal(item?.waitText?.includes('14/12/2026 15:00 BRT'), true)
  assert.equal(item?.waitingReason?.includes('14/12/2026 15:00 BRT'), true)
  assert.equal((item?.nextStepLabel ?? '').includes('UTC'), false)
})

test('WorkerExecution não usa worktreeAgent.taskTitle como fallback de progressHint', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [
      { dispatchId: 'ctx_no_prog', taskId: 't1', state: 'working', workspace: 'wt-1', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-1',
        bot: 'Frontend Bot',
        hostId: 'local',
        agents: [{ state: 'working', agentType: 'opencode', taskTitle: 'Implementar sub-card' }]
      }
    ],
    workerShows: {}
  })
  const worker = snap.bots[0].activeWorkers[0]
  assert.equal(worker.title, 'Implementar sub-card')
  assert.equal(worker.progressHint, undefined)
  assert.equal(worker.fullProgressHint, undefined)
})

test('WorkerExecution prioriza agentSource com / e não herda parent.agent quando sem metadado', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    ownerName: 'Alice',
    bots: [
      record({ folder: 'studio-bot', id: 'bot-lead', name: 'Lead Bot', agent: 'antigravity' }),
      record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {
      'Lead Bot': [
        item({
          number: 201,
          title: 'Item com link específico',
          status: 'in-progress',
          links: [
            {
              kind: 'dispatch',
              ref: 'ctx_spec',
              state: 'working',
              agent: 'opencode/opencode-go/deepseek-v4.1-flash'
            }
          ]
        })
      ]
    },
    workers: [
      { dispatchId: 'ctx_spec', taskId: 't-spec', state: 'working', agent: 'opencode', workspace: 'wt-spec', host: 'local' },
      { dispatchId: 'ctx_neutral', taskId: 't-neut', state: 'working', agent: null, workspace: 'wt-neut', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-spec',
        bot: 'Lead Bot',
        hostId: 'local',
        agents: [{ state: 'working', agentType: 'opencode' }]
      },
      {
        worktreeId: 'wt-neut',
        bot: 'Lead Bot',
        hostId: 'local',
        agents: [{ state: 'working' }]
      },
      {
        worktreeId: 'wt-sess',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working' }]
      }
    ],
    workerShows: {}
  })
  const lead = snap.bots.find((b) => b.name === 'Lead Bot')!
  const specWorker = lead.activeWorkers.find((w) => w.dispatchId === 'ctx_spec')!
  assert.equal(specWorker.modelLabel, 'OpenCode Go · deepseek-v4.1-flash')
  assert.equal(specWorker.agentIconSrc, 'assets/agent-icons/opencode.png')

  const neutralWorker = lead.activeWorkers.find((w) => w.dispatchId === 'ctx_neutral')!
  assert.equal(neutralWorker.agent, 'other')
  assert.equal(neutralWorker.agentIconSrc, '')
  assert.equal(neutralWorker.modelLabel, 'Worker')

  const fe = snap.bots.find((b) => b.name === 'Frontend Bot')!
  const session = fe.activeWorkers.find((w) => w.kind === 'session')!
  assert.equal(session.agent, 'opencode')
  assert.equal(session.agentIconSrc, 'assets/agent-icons/opencode.png')
})

test('buildItemTimeline não atribui motor do bot dono a worker sem metadado de agente', () => {
  const timeline = buildItemTimeline({
    item: item({
      number: 96,
      title: 'Worker sem agente',
      status: 'in-progress',
      links: [{ kind: 'dispatch', ref: 'ctx_no_agent', state: 'completed' }]
    }),
    status: 'reviewing',
    stage: 'autor',
    nextStepLabel: 'Validando',
    ownerBotName: 'Lead Bot',
    ownerEngine: 'antigravity',
    workers: [{ dispatchId: 'ctx_no_agent', taskId: 't', state: 'succeeded', agent: null }],
    worktrees: [],
    workerShows: {}
  })
  const workerNode = timeline.nodes.find((node) => node.kind === 'worker')
  assert.equal(workerNode?.agent, 'other')
  assert.equal(workerNode?.agentIconSrc, null)
  assert.equal(workerNode?.title, 'Worker · ctx_no_agent')
})

test('buildSnapshot preserva campos integrais para tooltips quando textos são encurtados', () => {
  const longTitle = `Título completo ${'x'.repeat(230)}`
  const longProgress = `Progresso completo ${'y'.repeat(230)}`
  const longMsg = `Mensagem completa ${'z'.repeat(200)}`
  const longToolInput = `node --test ${'a'.repeat(160)}`
  const longQuestion = `Pergunta longa ${'q'.repeat(260)}`
  const longDesc = `Descrição longa ${'d'.repeat(340)}`
  const longDone = `Critério longo ${'c'.repeat(340)}`

  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 505,
          title: 'Item com textos longos',
          status: 'needs-you',
          question: longQuestion,
          description: longDesc,
          doneMeans: longDone,
          links: [{ kind: 'dispatch', ref: 'ctx_long', state: 'working', title: longTitle }]
        })
      ]
    },
    workers: [
      { dispatchId: 'ctx_long', taskId: 't-long', state: 'working', agent: 'opencode', workspace: 'wt-long', host: 'local' }
    ],
    worktrees: [
      {
        worktreeId: 'wt-long',
        bot: 'Frontend Bot',
        hostId: 'local',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            toolName: 'bash',
            toolInput: longToolInput,
            lastAssistantMessage: longMsg
          }
        ]
      }
    ],
    workerShows: {
      ctx_long: { dispatchId: 'ctx_long', progressNote: longProgress }
    }
  })

  const it = snap.items.find((entry) => entry.number === 505)!
  assert.ok(it.nextStepLabel.length <= 280)
  assert.ok((it.fullNextStepLabel ?? '').includes(longQuestion))
  assert.equal(it.description?.length, 300)
  assert.equal(it.fullDescription, longDesc)
  assert.equal(it.doneMeans?.length, 300)
  assert.equal(it.fullDoneMeans, longDone)

  const w = snap.bots[0].activeWorkers[0]
  assert.equal(w.title?.length, 200)
  assert.equal(w.fullTitle, longTitle)
  assert.equal(w.progressHint?.length, 200)
  assert.equal(w.fullProgressHint, longProgress)
  assert.equal(w.lastMessage?.length, 160)
  assert.equal(w.fullLastMessage, longMsg)
  assert.equal(w.toolInput?.length, 120)
  assert.equal(w.fullToolText, `bash: ${longToolInput}`)
})

test('buildLiveSessions preserva host SSH do bot quando worktree não informa hostId/hostLabel', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'dev-bot', id: 'bot-dev', name: 'Dev Bot', agent: 'opencode' })],
    botMeta: [
      {
        id: 'bot-dev',
        name: 'Dev Bot',
        agent: 'opencode',
        hostId: 'runtime:remote-1',
        hostKind: 'ssh',
        hostDetail: 'paired-env'
      }
    ],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'folder:00000000-0000-4000-8000-000000000014',
        bot: 'Dev Bot',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })

  const dev = snap.bots[0]
  assert.equal(dev.hostKind, 'ssh')
  assert.equal(dev.hostId, 'runtime:remote-1')
  assert.equal(dev.activeWorkers.length, 1)
  const session = dev.activeWorkers[0]
  assert.equal(session.kind, 'session')
  assert.equal(session.host, 'SSH')
  assert.equal(session.hostKind, 'ssh')
  assert.equal(session.hostId, 'runtime:remote-1')
  assert.equal(session.hostDetail, 'paired-env')
})

test('itens e chats indexados por bot.id e por escopo:nome não colidem entre homônimos', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'dev-bot', id: 'bot-local', name: 'Dev Bot', agent: 'opencode' }),
      record({ folder: 'dev-bot', id: 'bot-remote', name: 'Dev Bot', agent: 'opencode' })
    ],
    botMeta: [
      { id: 'bot-local', name: 'Dev Bot', agent: 'opencode', hostId: 'local', hostKind: 'local' },
      {
        id: 'bot-remote',
        name: 'Dev Bot',
        agent: 'opencode',
        paused: true,
        hostId: 'runtime:remote-1',
        hostKind: 'ssh'
      }
    ],
    itemsByBotName: {
      'bot-local': [item({ number: 501, title: 'Item local', status: 'in-progress' })],
      'remote:Dev Bot': [item({ number: 502, title: 'Item remoto', status: 'waiting' })]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const local = snap.bots.find((bot) => bot.id === 'bot-local')
  const remote = snap.bots.find((bot) => bot.id === 'bot-remote')
  assert.equal(local?.openItemsCount, 1)
  assert.equal(remote?.openItemsCount, 1)
  assert.deepEqual(
    snap.items.filter((entry) => entry.ownerBotId === 'bot-local').map((entry) => entry.number),
    [501]
  )
  assert.deepEqual(
    snap.items.filter((entry) => entry.ownerBotId === 'bot-remote').map((entry) => entry.number),
    [502]
  )
})

test('chats por bot.id alimentam a sessão viva correta entre homônimos', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({ folder: 'dev-bot', id: 'bot-local', name: 'Dev Bot', agent: 'opencode' }),
      record({ folder: 'dev-bot', id: 'bot-remote', name: 'Dev Bot', agent: 'opencode' })
    ],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-local',
        bot: 'Dev Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {},
    botChats: {
      'bot-local': [{ id: 'chat-local', title: 'Chat local', lastActivityAt: NOW }]
    }
  })
  const local = snap.bots.find((bot) => bot.id === 'bot-local')
  const remote = snap.bots.find((bot) => bot.id === 'bot-remote')
  assert.equal(local?.activeWorkers[0]?.chatId, 'chat-local')
  assert.equal(remote?.activeWorkers.length, 1)
  assert.notEqual(remote?.activeWorkers[0]?.chatId, 'chat-local')
})

test('worktree.identity.key propaga para worker, timeline e linkedWorkspace do item', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 503,
          title: 'Abrir worktree local',
          status: 'in-progress',
          links: [{ kind: 'dispatch', ref: 'ctx_identity', state: 'working', startedAt: NOW - 1_000 }]
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_identity',
        taskId: 'task-identity',
        state: 'working',
        workspace: 'wt-identity',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-identity',
        bot: 'Frontend Bot',
        hostId: 'local',
        branch: 'refs/heads/fix/identity',
        identity: { key: 'repo-1::/work/ui' },
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', stateStartedAt: NOW - 1_000 }]
      }
    ],
    workerShows: {}
  })
  const worker = snap.bots[0].activeWorkers[0]
  assert.equal(worker.worktreeIdentityKey, 'repo-1::/work/ui')
  const flowItem = snap.items.find((entry) => entry.number === 503)
  assert.equal(flowItem?.linkedWorkspaceIdentityKey, 'repo-1::/work/ui')
  const workerNode = flowItem?.timelineNodes?.find((node) => node.kind === 'worker')
  assert.equal(workerNode?.worktreeIdentityKey, 'repo-1::/work/ui')
})

test('Bloco B: próximo passo em 1·Autor só cita PR/CI com PR real linkado (sem chute por regex)', () => {
  const plain = item({ number: 601, title: 'Implementar refinamentos', status: 'in-progress' })
  assert.equal(
    deriveNextStep(plain, 'in-progress', 'autor', 'ctx_a'),
    'Worker ctx_a executando'
  )
  assert.equal(
    deriveNextStep(plain, 'in-progress', 'autor', 'ctx_a', 240, {
      currentTool: 'bash',
      ownerBotName: 'Frontend Bot'
    }),
    'Worker ctx_a executando (bash) · aguardando revisão do Frontend Bot'
  )

  const linkedPr = item({
    number: 602,
    title: 'Abrir PR da feature',
    status: 'in-progress',
    links: [{ kind: 'pr', ref: 'https://github.com/acme/repo/pull/7' }]
  })
  assert.match(
    deriveNextStep(linkedPr, 'in-progress', 'autor', 'ctx_b'),
    /Worker ctx_b executando · abrir PR \/ aguardar CI/
  )

  const mentionedPr = item({
    number: 603,
    title: 'Ajustes finais do PR',
    status: 'in-progress',
    doneMeans: 'PR aprovado e CI verde.'
  })
  assert.equal(
    deriveNextStep(mentionedPr, 'in-progress', 'autor', 'ctx_c'),
    'Worker ctx_c executando'
  )
  assert.equal(
    deriveNextStep(mentionedPr, 'in-progress', 'autor', 'ctx_c', 240, {
      ownerBotName: 'Frontend Bot'
    }),
    'Worker ctx_c executando · aguardando revisão do Frontend Bot'
  )

  const linkedPrNumber = item({
    number: 606,
    title: 'Ajustes finais',
    status: 'in-progress',
    links: [{ kind: 'pr', pr: { number: 42, state: 'open' } }]
  })
  assert.equal(
    deriveNextStep(linkedPrNumber, 'in-progress', 'autor', 'ctx_f'),
    'Worker ctx_f executando · abrir PR / aguardar CI'
  )

  const withWait = item({
    number: 604,
    title: 'Aguardando revisão',
    status: 'in-progress',
    wait: { text: 'revisão do Lead Bot' }
  })
  assert.equal(
    deriveNextStep(withWait, 'in-progress', 'autor', 'ctx_d'),
    'Aguardando revisão do Lead Bot'
  )

  const withQuestion = item({
    number: 605,
    title: 'Decisão',
    status: 'in-progress',
    question: 'Qual caminho seguir?'
  })
  assert.equal(
    deriveNextStep(withQuestion, 'in-progress', 'autor', 'ctx_e'),
    'Aguardando sua decisão: Qual caminho seguir?'
  )

  assert.equal(
    byNumber(3).nextStepLabel.includes('abrir PR / aguardar CI'),
    false
  )
  assert.ok(byNumber(3).nextStepLabel.includes('aguardando revisão do Frontend Bot'))
})

test('Bloco B: sessão Home expõe prompt do agente com fallback para chat.lastAsked', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-session',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            prompt: 'Pedido longo da sessão Home para organizar os cards',
            lastAssistantMessage: 'ok'
          }
        ]
      }
    ],
    workerShows: {},
    botChats: {
      'Frontend Bot': [
        {
          id: 'chat-home',
          title: 'Home',
          home: true,
          lastAsked: 'Pergunta alternativa do chat'
        }
      ]
    }
  })
  const session = snap.bots[0].activeWorkers[0]
  assert.equal(session.kind, 'session')
  assert.equal(session.prompt, 'Pedido longo da sessão Home para organizar os cards')
  assert.equal(session.fullPrompt, 'Pedido longo da sessão Home para organizar os cards')

  const fallback = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    worktrees: [
      {
        worktreeId: 'wt-session-2',
        bot: 'Frontend Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode', prompt: '   ' }]
      }
    ],
    workerShows: {},
    botChats: {
      'Frontend Bot': [
        {
          id: 'chat-home-2',
          title: 'Home',
          home: true,
          lastAsked: 'Pedido vindo do lastAsked do chat'
        }
      ]
    }
  })
  const sessionFallback = fallback.bots[0].activeWorkers[0]
  assert.equal(sessionFallback.prompt, 'Pedido vindo do lastAsked do chat')
  assert.equal(sessionFallback.fullPrompt, 'Pedido vindo do lastAsked do chat')
})

test('bug value?.trim: question objeto em needs-you extrai texto limpo e formata BRT', () => {
  const snap = buildSnapshot({
    now: Date.UTC(2026, 11, 14, 18, 0, 0),
    showDoneHours: 24,
    bots: [record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Repo Bot': [
        item({
          number: 285,
          title: 'Decidir estratégia de backup',
          status: 'needs-you',
          question: {
            eventId: 'e2650',
            text: '  Revisar às 18:00 UTC  ',
            gist: 'gist não deve vencer text'
          },
          updatedAt: Date.UTC(2026, 11, 14, 12, 0, 0)
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const entry = snap.items.find((candidate) => candidate.number === 285)
  assert.ok(entry)
  assert.equal(entry?.question, 'Revisar às 15:00 BRT')
  assert.equal(entry?.nextStepLabel, 'Aguardando sua decisão: Revisar às 15:00 BRT')
  assert.equal(JSON.stringify(entry).includes('[object Object]'), false)
})

test('bug value?.trim: question objeto em in-progress com worker/stage review-local não lança erro', () => {
  const questionObject = {
    eventId: 'e2651',
    text: '  Validar plano de migração?  ',
    gist: 'gist alternativo'
  }
  const raw = item({
    number: 286,
    title: 'Migrar banco',
    status: 'in-progress',
    question: questionObject,
    links: [{ kind: 'dispatch', ref: 'ctx_review', state: 'working', startedAt: NOW - 1_000 }]
  })
  assert.equal(
    deriveNextStep(raw, 'in-progress', 'review-local', 'ctx_review'),
    'Aguardando sua decisão: Validar plano de migração?'
  )
  assert.equal(
    deriveNextStep(raw, 'needs-you', 'human-gate'),
    'Aguardando sua decisão: Validar plano de migração?'
  )

  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: { 'Repo Bot': [raw] },
    workers: [
      {
        dispatchId: 'ctx_review',
        taskId: 'task-review',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-review',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-review',
        bot: 'Repo Bot',
        hostId: 'local',
        status: 'working',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const entry = snap.items.find((candidate) => candidate.number === 286)
  assert.ok(entry)
  assert.equal(entry?.question, 'Validar plano de migração?')
  assert.equal(
    entry?.nextStepLabel,
    'Worker ctx_review executando · aguardando revisão do Repo Bot'
  )
  assert.equal(entry?.nextStepLabel.includes('[object Object]'), false)
})

test('question objeto usa gist como fallback quando text está ausente ou em branco', () => {
  assert.equal(
    deriveNextStep(
      item({ number: 287, title: 'Fallback gist', status: 'needs-you', question: { eventId: 'e1', text: '   ', gist: '  Usar gist?  ' } }),
      'needs-you',
      'human-gate'
    ),
    'Aguardando sua decisão: Usar gist?'
  )
  assert.equal(
    deriveNextStep(
      item({ number: 288, title: 'Sem pergunta', status: 'needs-you', question: { eventId: 'e2' } }),
      'needs-you',
      'human-gate'
    ),
    'Aguardando sua decisão'
  )
})

test('resiliência: campos inesperados (objeto/número) não quebram cleanText/extractPrInfo nem o snapshot', () => {
  const malformed = item({
    number: 289,
    title: 'Entrada hostil',
    status: 'needs-you',
    question: {
      eventId: 'e3',
      text: { invalido: true } as unknown as string,
      gist: 42 as unknown as string
    },
    wait: { text: { texto: 'objeto' } as unknown as string },
    description: 123 as unknown as string,
    doneMeans: { criterio: 'objeto' } as unknown as string
  })
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'integration', id: 'bot-repo', name: 'Repo Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: { 'Repo Bot': [malformed] },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const entry = snap.items.find((candidate) => candidate.number === 289)
  assert.ok(entry)
  assert.equal(entry?.question, undefined)
  assert.equal(entry?.description, undefined)
  assert.equal(entry?.doneMeans, undefined)
  assert.equal(entry?.nextStepLabel, 'Aguardando sua decisão')
  assert.equal(JSON.stringify(entry).includes('[object Object]'), false)

  assert.equal(
    deriveNextStep(
      item({ number: 290, title: 'Espera hostil', status: 'waiting', wait: { text: 99 as unknown as string } }),
      'waiting',
      'autor'
    ),
    'Aguardando liberação externa'
  )

  const hostilePr = extractPrInfo(
    item({
      number: 291,
      title: 'PR hostil',
      status: 'waiting',
      links: [
        {
          kind: 'pr',
          pr: {
            ref: 7 as unknown as string,
            url: { href: 'x' } as unknown as string,
            state: { nome: 'open' } as unknown as string,
            checks: 1 as unknown as string,
            worktreeId: ['wt'] as unknown as string
          }
        }
      ]
    })
  )
  assert.equal(hostilePr, undefined)

  const stringPr = extractPrInfo(
    item({
      number: 292,
      title: 'PR com estado hostil',
      status: 'waiting',
      links: [
        {
          kind: 'pr',
          pr: 'https://github.com/acme/repo/pull/292',
          state: { nome: 'open' } as unknown as string
        }
      ]
    })
  )
  assert.deepEqual(stringPr, {
    url: 'https://github.com/acme/repo/pull/292',
    number: 292
  })
})
