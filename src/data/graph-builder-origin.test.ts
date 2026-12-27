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

test('Bloco B: item expõe origem, repositório, sessão amigável e host vem do worktree/bot', () => {
  const longDescription = `Pedido de Alice via Lead Bot: implementar os refinamentos do drawer com testes e validação completa. ${'Detalhe '.repeat(30)}`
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
      'Frontend Bot': [
        item({
          number: 701,
          title: 'Refinamentos do drawer',
          status: 'in-progress',
          description: longDescription,
          chat: { id: '00000000-0000-4000-8000-000000000015' },
          links: [{ kind: 'dispatch', ref: 'ctx_drawer', state: 'working', startedAt: NOW - 5_000 }]
        }),
        item({
          number: 702,
          title: 'Chat secundário',
          status: 'in-progress',
          chat: { id: 'chat-secondary-1234', title: 'Revisar deploy' }
        })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_drawer',
        taskId: 'task-drawer',
        state: 'working',
        agent: 'opencode',
        workspace: 'wt-drawer',
        host: 'local'
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-drawer',
        bot: 'Frontend Bot',
        hostId: 'local',
        path: '/home/user/src/team-flow-cockpit',
        branch: 'example-org/feat-cockpit-refinamentos-drawer',
        agents: [{ state: 'working', agentType: 'opencode', toolName: 'bash' }]
      }
    ],
    workerShows: {},
    botChats: {
      'Frontend Bot': [
        {
          id: '00000000-0000-4000-8000-000000000015',
          title: 'Home',
          home: true
        },
        {
          id: 'chat-secondary-1234',
          title: 'Revisar deploy',
          home: false
        }
      ]
    }
  })

  const main = snap.items.find((entry) => entry.number === 701)!
  assert.equal(main.originRequester, 'Alice')
  assert.equal(main.originVia, 'Lead Bot')
  assert.equal(main.originLabel, 'Pedido de Alice via Lead Bot')
  assert.equal(main.repoName, 'team-flow-cockpit')
  assert.equal(main.chatTitle, 'Home Chat')
  assert.equal(main.chatIsHome, true)
  assert.equal(main.nextStepLabel, 'Worker ctx_drawer executando (bash) · aguardando revisão do Frontend Bot')

  const secondary = snap.items.find((entry) => entry.number === 702)!
  assert.equal(secondary.chatTitle, 'Revisar deploy')
  assert.equal(secondary.chatIsHome, false)

  assert.equal(
    deriveItemOrigin(
      item({
        number: 703,
        title: 'Fallback',
        status: 'in-progress',
        description: 'Ajustar layout do painel'
      }),
      'Frontend Bot',
      ['Frontend Bot']
    ).label,
    'Via Frontend Bot'
  )
  assert.equal(
    deriveItemOrigin(
      item({
        number: 704,
        title: 'Handoff',
        status: 'in-progress',
        links: [
          {
            kind: 'handoff',
            title: 'Handoff Lead Bot → Frontend Bot',
            report: { subject: 'Delegado por Lead Bot' }
          }
        ]
      }),
      'Frontend Bot',
      ['Lead Bot', 'Frontend Bot']
    ).via,
    'Lead Bot'
  )
  assert.equal(
    deriveItemOrigin(
      item({
        number: 705,
        title: 'Sem bot conhecido',
        status: 'in-progress',
        description: 'Pedido de Alice via Operador-XPTO'
      }),
      'Frontend Bot',
      ['Frontend Bot'],
      { ownerName: 'Alice' }
    ).label,
    'Pedido de Alice via Operador-XPTO'
  )
})

test('sessionBots: mapeia sessionId (lowercase, sem prefixo) -> bot a partir do worktree ps e bot chats', () => {
  const feAvatar = { kind: 'asset' as const, src: 'assets/bot-mascots/E1.svg' }
  const leadAvatar = { kind: 'data' as const, src: 'data:image/png;base64,LEAD' }
  const botRecords = [
    record({
      folder: 'frontend-bot',
      id: 'bot-fe',
      name: 'Frontend Bot',
      agent: 'opencode',
      avatar: feAvatar,
      avatarColor: '#0f766e'
    }),
    record({
      folder: 'studio-bot',
      id: 'bot-lead',
      name: 'Lead Bot',
      agent: 'antigravity',
      avatar: leadAvatar,
      avatarColor: '#6d28d9'
    })
  ]
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: botRecords,
    botMeta: [],
    itemsByBotName: {},
    workers: [],
    workerShows: {},
    worktrees: [
      {
        worktreeId: 'wt-fe-home',
        bot: 'Frontend Bot',
        botHome: true,
        agents: [
          {
            state: 'working',
            agentType: 'opencode',
            address: 'orca_session_id:00000000-0000-4000-8000-000000000003'
          },
          {
            state: 'done',
            agentType: 'opencode',
            orcaSessionId: '00000000-0000-4000-8000-000000000016'
          },
          {
            state: 'working',
            agentType: 'opencode',
            terminal: '--terminal orca_session_id:00000000-0000-4000-8000-000000000017'
          }
        ]
      },
      {
        worktreeId: 'wt-lead',
        bot: 'studio-bot',
        agents: [
          {
            state: 'working',
            agentType: 'antigravity',
            terminal: 'ORCA_SESSION_ID:00000000-0000-4000-8000-000000000018'
          }
        ]
      }
    ],
    botChats: {
      'bot-fe': [
        {
          id: '00000000-0000-4000-8000-000000000019',
          title: 'Outro chat do Frontend'
        },
        {
          id: 'chat-secundario',
          orcaSessionId: 'orca_session_id:00000000-0000-4000-8000-000000000020',
          title: 'Chat com session id explícito'
        }
      ]
    }
  })

  const feSession = snap.sessionBots['00000000-0000-4000-8000-000000000003']
  assert.ok(feSession)
  assert.equal(feSession.botId, 'bot-fe')
  assert.equal(feSession.botName, 'Frontend Bot')
  assert.equal(Object.prototype.hasOwnProperty.call(feSession, 'avatar'), false)
  assert.equal(feSession.accentHex, '#0f766e')
  assert.equal(feSession.lastSeenAtMs, NOW)
  assert.deepEqual(snap.bots.find((bot) => bot.id === 'bot-fe')?.avatar, feAvatar)

  const feSecond = snap.sessionBots['00000000-0000-4000-8000-000000000016']
  const feThird = snap.sessionBots['00000000-0000-4000-8000-000000000017']
  assert.equal(feSecond?.botId, 'bot-fe', 'bot com múltiplas sessões mapeia todas para o mesmo dono')
  assert.equal(feThird?.botId, 'bot-fe')
  assert.equal(Object.prototype.hasOwnProperty.call(feThird, 'avatar'), false)

  const leadSession = snap.sessionBots['00000000-0000-4000-8000-000000000018']
  assert.equal(leadSession?.botId, 'bot-lead', 'bot casado por pasta também resolve')
  assert.equal(leadSession?.botName, 'Lead Bot')
  assert.equal(Object.prototype.hasOwnProperty.call(leadSession, 'avatar'), false)
  assert.deepEqual(snap.bots.find((bot) => bot.id === 'bot-lead')?.avatar, leadAvatar)

  assert.equal(
    snap.sessionBots['00000000-0000-4000-8000-000000000019']?.botId,
    'bot-fe',
    'chat conhecido do bot (id UUID) também alimenta o mapa'
  )
  assert.equal(
    snap.sessionBots['00000000-0000-4000-8000-000000000020']?.botId,
    'bot-fe',
    'orcaSessionId explícito do chat entra normalizado'
  )
  assert.equal(snap.sessionBots['00000000-0000-4000-8000-000000000021'], undefined)
})

test('overlay local aplica papéis, cores, avatar, estágios, rótulos, ownerName e remoteLabel no snapshot', () => {
  const baseItem = item({
    number: 91,
    title: 'Merge da entrega',
    status: 'in-progress',
    assignee: { kind: 'bot', botId: 'bot-review', name: 'Review Bot' }
  })
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'review-bot-folder', id: 'bot-review', name: 'Review Bot', agent: 'antigravity' })],
    botMeta: [],
    itemsByBotName: { 'Review Bot': [baseItem] },
    workers: [],
    worktrees: [],
    workerShows: {},
    localOverlay: {
      ownerName: 'Alice',
      remoteLabel: 'Workstation',
      botRoles: { 'review-bot-folder': 'Revisão customizada' },
      botAccents: { 'bot-review': '#123456' },
      botAvatars: { 'Review Bot': 'data:image/png;base64,AAAA' },
      botStages: { 'Review Bot': 'integration' },
      stageLabels: { integration: '3·Entrega customizada' }
    }
  })
  assert.equal(snap.ownerName, 'Alice')
  assert.equal(snap.remoteLabel, 'Workstation')
  assert.equal(snap.stageLabels?.integration, '3·Entrega customizada')
  const bot = snap.bots.find((entry) => entry.id === 'bot-review')
  assert.equal(bot?.fullRoleLabel, 'Revisão customizada')
  assert.equal(bot?.roleLabel, 'Revisão customizada')
  assert.equal(bot?.accentHex, '#123456')
  assert.deepEqual(bot?.avatar, { kind: 'data', src: 'data:image/png;base64,AAAA' })
  const entry = snap.items.find((candidate) => candidate.number === 91)
  assert.equal(entry?.currentStage, 'integration')
  assert.equal(stageLongLabel('integration', snap.stageLabels), '3·Entrega customizada')
})

test('BotNode preserva fullRoleLabel do SOUL.md vencendo specialty truncado do CLI', () => {
  const soulParagraph =
    'Contribuir e dar suporte ao Orca e ao team-flow-cockpit diretamente no Windows, com workspaces locais e validações Linux delegadas ao Xeon via --on homelab-backend-tailscale, mantendo entrega verificável, registro de SHA e evidências em cada PR.'
  const cliSpecialty = `${soulParagraph.slice(0, 111)}…`
  assert.ok(soulParagraph.length >= 220)
  assert.equal(cliSpecialty.length, 112)
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [
      record({
        folder: 'orca-dev',
        id: 'bot-orca-dev',
        name: 'Orca-Dev',
        agent: 'opencode',
        fullRoleLabel: soulParagraph
      })
    ],
    botMeta: [
      { id: 'bot-orca-dev', name: 'Orca-Dev', agent: 'opencode', specialty: cliSpecialty }
    ],
    itemsByBotName: {},
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const bot = snap.bots.find((entry) => entry.id === 'bot-orca-dev')
  assert.equal(bot?.fullRoleLabel, soulParagraph)
  assert.equal(bot?.fullRoleLabel?.includes('…'), false)
  assert.equal(bot?.fullRoleLabel === cliSpecialty, false)
  assert.equal(bot?.roleLabel.length, 120)
  assert.equal(bot?.roleLabel.endsWith('…'), true)
})

test('derivação de estágio usa sinais reais (PR, worker, handoff) e botStages como override explícito', () => {
  const prItem = item({
    number: 92,
    title: 'Revisar PR',
    status: 'in-progress',
    links: [
      {
        kind: 'pr',
        ref: 'https://github.com/acme/repo/pull/12',
        pr: { number: 12, url: 'https://github.com/acme/repo/pull/12', state: 'open' }
      }
    ]
  })
  assert.equal(deriveStage(prItem, 'in-progress'), 'auditor')
  assert.equal(deriveStage({ ...prItem, title: 'Merge da integração', links: [] }, 'in-progress'), 'autor')
  assert.equal(
    deriveStage(
      {
        ...prItem,
        title: 'Deploy de release',
        links: [
          {
            kind: 'pr',
            ref: 'https://github.com/acme/repo/pull/12',
            pr: { number: 12, url: 'https://github.com/acme/repo/pull/12', state: 'merged' }
          }
        ]
      },
      'in-progress'
    ),
    'release'
  )
  assert.equal(
    deriveStage(prItem, 'in-progress', {
      signals: {
        activeAuthorWorker: true,
        activeWorkerCount: 1,
        ownerBotId: 'bot-fe',
        ownerBotName: 'Frontend Bot'
      }
    }),
    'autor'
  )
  assert.equal(
    deriveStage(prItem, 'in-progress', {
      signals: { handoffTargetName: 'Repo-Xeon', handoffTargetKind: 'integration' }
    }),
    'integration'
  )
  assert.equal(
    deriveStage(prItem, 'in-progress', {
      signals: { handoffTargetName: 'Validador-Entregas', handoffTargetKind: 'validation' }
    }),
    'release'
  )
  assert.equal(
    deriveStage(
      { ...prItem, title: 'Tarefa qualquer', links: [], assignee: { name: 'Bot Custom' } },
      'in-progress',
      { botStages: { 'bot custom': 'release' } }
    ),
    'release'
  )
})

test('origem genérica: pedido direto sem ownerName e requester quando ownerName configurado', () => {
  const direct = deriveItemOrigin(
    item({ number: 93, title: 'Item', status: 'in-progress', description: 'Pedido direto via Bot A' }),
    'Bot B',
    ['Bot A', 'Bot B']
  )
  assert.equal(direct.direct, true)
  assert.equal(direct.requester, undefined)
  assert.equal(direct.label, 'Pedido direto via Bot A')

  const configured = deriveItemOrigin(
    item({ number: 94, title: 'Item', status: 'in-progress', description: 'Pedido de Alice via Bot A' }),
    'Bot B',
    ['Bot A', 'Bot B'],
    { ownerName: 'Alice' }
  )
  assert.equal(configured.requester, 'Alice')
  assert.equal(configured.via, 'Bot A')
  assert.equal(configured.label, 'Pedido de Alice via Bot A')
})

// --- Bloco C: reconciliação pura, classificação e falsos positivos ----------------------

test('Bloco C: título/doneMeans não promovem estágio; PR aberto vira auditor e PR mergeado vira release', () => {
  const doneOnly = item({
    number: 1001,
    title: 'Ajustar card do drawer',
    status: 'in-progress',
    doneMeans: 'Testado antes do merge com revisão.'
  })
  assert.equal(deriveStage(doneOnly, 'in-progress'), 'autor')

  const titleMerge = item({
    number: 1003,
    title: 'Merge da entrega · resolve-conflict',
    status: 'waiting',
    doneMeans: 'Testado antes do merge.'
  })
  assert.equal(deriveStage(titleMerge, 'waiting'), 'autor')

  const openPr = item({
    number: 1002,
    title: 'Deploy de release app.asar',
    status: 'waiting',
    links: [
      {
        kind: 'pr',
        ref: 'https://github.com/acme/repo/pull/42',
        pr: { number: 42, url: 'https://github.com/acme/repo/pull/42', state: 'open' }
      }
    ]
  })
  assert.equal(deriveStage(openPr, 'waiting'), 'auditor')

  const mergedPr = item({
    number: 1004,
    title: 'Release de produção',
    status: 'waiting',
    links: [
      {
        kind: 'pr',
        ref: 'https://github.com/acme/repo/pull/43',
        pr: { number: 43, url: 'https://github.com/acme/repo/pull/43', state: 'merged' }
      }
    ]
  })
  assert.equal(deriveStage(mergedPr, 'waiting'), 'release')

  const doneReleaseNoPr = item({
    number: 1005,
    title: 'Ajustar detalhe',
    status: 'in-progress',
    doneMeans: 'Pronto para deploy.'
  })
  assert.equal(deriveStage(doneReleaseNoPr, 'in-progress'), 'autor')
})

test('Bloco C: deriveNextStep com dispatch ativo não sobrepõe wait/question residuais', () => {
  const residual = item({
    number: 1010,
    title: 'Ajustar drawer',
    status: 'in-progress',
    wait: { text: 'revisão antiga' },
    question: 'Pergunta residual?'
  })
  assert.equal(
    deriveNextStep(residual, 'in-progress', 'autor', 'ctx_active', 240, {
      activeDispatches: new Set(['ctx_active']),
      ownerBotName: 'Frontend Bot'
    }),
    'Worker ctx_active executando · aguardando revisão do Frontend Bot'
  )
  assert.equal(
    deriveNextStep(residual, 'in-progress', 'autor', 'ctx_active', 240, {
      currentTool: 'bash',
      ownerBotName: 'Frontend Bot'
    }),
    'Worker ctx_active executando (bash) · aguardando revisão do Frontend Bot'
  )
  assert.equal(
    deriveNextStep(residual, 'in-progress', 'autor', 'ctx_old'),
    'Aguardando revisão antiga'
  )
})

test('Bloco C: deriveItemOrigin ignora via LAN/Tailscale/HTTP e "do <bot>" sem pedido/delegação', () => {
  const base = { number: 1020, title: 'Item', status: 'in-progress' }
  const wrongBot = deriveItemOrigin(
    { ...base, description: 'Corrigir filtro do UI Bot' },
    'Dev Bot',
    ['UI Bot', 'Dev Bot']
  )
  assert.equal(wrongBot.via, 'Dev Bot')

  const lan = deriveItemOrigin(
    { ...base, description: 'Ajustar layout via LAN' },
    'Frontend Bot',
    ['Frontend Bot']
  )
  assert.equal(lan.via, 'Frontend Bot')
  assert.equal(lan.label, 'Via Frontend Bot')

  for (const description of ['Sincronizar via Tailscale', 'Baixar dados via HTTP']) {
    const origin = deriveItemOrigin({ ...base, description }, 'Frontend Bot', ['Frontend Bot'])
    assert.equal(origin.via, 'Frontend Bot', `falhou para: ${description}`)
  }

  const explicit = deriveItemOrigin(
    { ...base, description: 'Delegada via Operador-XPTO' },
    'Frontend Bot',
    ['Frontend Bot']
  )
  assert.equal(explicit.via, 'Operador-XPTO')
})

test('Bloco C: repoName ignora hífen/underscore/arquivo soltos e aceita repo explícito ou owner/repo', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 1030,
          title: 'Atualizar pt-BR',
          status: 'in-progress',
          description: 'Rever panel-frame.ts e err_timeout no card.'
        }),
        item({
          number: 1031,
          title: 'Trabalho no repositório',
          status: 'in-progress',
          description: 'repo: acme/repo'
        }),
        item({
          number: 1032,
          title: 'Revisar acme/outro-repo',
          status: 'in-progress'
        }),
        item({
          number: 1033,
          title: 'Branch feat/novo-card',
          status: 'in-progress'
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  const repoOf = (number: number) => snap.items.find((entry) => entry.number === number)?.repoName
  assert.equal(repoOf(1030), undefined)
  assert.equal(repoOf(1031), 'acme/repo')
  assert.equal(repoOf(1032), 'acme/outro-repo')
  assert.equal(repoOf(1033), undefined)
})

test('Bloco C: extractPrInfo e issueLink ignoram URLs fora de http(s) e esquemas perigosos', () => {
  const dangerousString = extractPrInfo(
    item({
      number: 1040,
      title: 'PR perigoso',
      status: 'waiting',
      links: [{ kind: 'pr', pr: 'javascript:alert(1)' }]
    })
  )
  assert.equal(dangerousString, undefined)

  const nonUrlString = extractPrInfo(
    item({
      number: 1041,
      title: 'PR cru',
      status: 'waiting',
      links: [{ kind: 'pr', pr: 'acme/repo#7' }]
    })
  )
  assert.equal(nonUrlString, undefined)

  const dangerousObject = extractPrInfo(
    item({
      number: 1042,
      title: 'PR objeto perigoso',
      status: 'waiting',
      links: [{ kind: 'pr', pr: { url: 'data:text/html,<script>alert(1)</script>' } }]
    })
  )
  assert.equal(dangerousObject, undefined)

  const legacyFile = extractPrInfo(
    item({
      number: 1043,
      title: 'PR legado file',
      status: 'waiting',
      links: [{ kind: 'pr', ref: 'file:///etc/passwd' }]
    })
  )
  assert.equal(legacyFile?.url, undefined)

  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 1044,
          title: 'Issue javascript',
          status: 'needs-you',
          links: [{ kind: 'issue', url: 'javascript:alert(1)' }]
        }),
        item({
          number: 1045,
          title: 'Issue file',
          status: 'needs-you',
          links: [{ kind: 'issue', ref: 'file:///etc/passwd' }]
        }),
        item({
          number: 1046,
          title: 'Issue https',
          status: 'needs-you',
          links: [{ kind: 'issue', url: 'https://github.com/acme/repo/issues/9' }]
        })
      ]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(snap.items.find((entry) => entry.number === 1044)?.linkedIssueUrl, undefined)
  assert.equal(snap.items.find((entry) => entry.number === 1045)?.linkedIssueUrl, undefined)
  assert.equal(
    snap.items.find((entry) => entry.number === 1046)?.linkedIssueUrl,
    'https://github.com/acme/repo/issues/9'
  )
})

test('Bloco C: dispatch oculto de item done antigo não vira contexto e item aberto tem prioridade', () => {
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [
        item({
          number: 1050,
          title: 'Done antigo',
          status: 'done',
          updatedAt: NOW - 48 * 3_600_000,
          links: [{ kind: 'dispatch', ref: 'ctx_hidden', state: 'completed' }]
        }),
        item({
          number: 1051,
          title: 'Done recente',
          status: 'done',
          updatedAt: NOW - 3_600_000,
          links: [{ kind: 'dispatch', ref: 'ctx_recent_done', state: 'completed' }]
        }),
        item({
          number: 1052,
          title: 'Done recente compartilhado',
          status: 'done',
          updatedAt: NOW - 3_600_000,
          links: [{ kind: 'dispatch', ref: 'ctx_shared', state: 'completed' }]
        }),
        item({
          number: 1053,
          title: 'Item aberto compartilhado',
          status: 'in-progress',
          updatedAt: NOW - 60_000,
          links: [{ kind: 'dispatch', ref: 'ctx_shared', state: 'working' }]
        })
      ]
    },
    workers: [
      { dispatchId: 'ctx_hidden', taskId: 't1', state: 'working', workspace: 'wt-c', host: 'local' },
      { dispatchId: 'ctx_recent_done', taskId: 't2', state: 'working', workspace: 'wt-c', host: 'local' },
      { dispatchId: 'ctx_shared', taskId: 't3', state: 'working', workspace: 'wt-c', host: 'local' }
    ],
    worktrees: [{ worktreeId: 'wt-c', bot: 'Frontend Bot', hostId: 'local', agents: [] }],
    workerShows: {}
  })
  const worker = (id: string) =>
    snap.bots[0].activeWorkers.find((entry) => entry.dispatchId === id)
  assert.equal(worker('ctx_hidden')?.itemNumber, undefined)
  assert.equal(worker('ctx_recent_done')?.itemNumber, 1051)
  assert.equal(worker('ctx_shared')?.itemNumber, 1053)
  assert.equal(worker('ctx_shared')?.itemTitle, 'Item aberto compartilhado')
})

test('Bloco C: bots duplicados não duplicam item no snapshot', () => {
  const rec = record({ folder: 'frontend-bot', id: 'bot-fe', name: 'Frontend Bot', agent: 'opencode' })
  const snap = buildSnapshot({
    now: NOW,
    showDoneHours: 24,
    bots: [rec, rec],
    botMeta: [],
    itemsByBotName: {
      'Frontend Bot': [item({ number: 1060, title: 'Único', status: 'in-progress' })]
    },
    workers: [],
    worktrees: [],
    workerShows: {}
  })
  assert.equal(snap.items.filter((entry) => entry.number === 1060).length, 1)
})
