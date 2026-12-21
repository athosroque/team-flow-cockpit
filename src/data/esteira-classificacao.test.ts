import { assert, test } from 'orca/testing'
import {
  classifyEsteiraSignals,
  classifyTaskFlowItem,
  effectiveStageForItem,
  handoffTargetKindOf,
  normalizePrSignalState
} from './esteira-classificacao'
import { buildSnapshot } from './graph-builder'
import type { BotNode, RawItem, TaskFlowItem, WorkerExecution } from '../types'

function makeItem(overrides: Partial<TaskFlowItem> & { number: number }): TaskFlowItem {
  return {
    title: `Item ${overrides.number}`,
    ownerBotId: 'bot-orca',
    ownerBotName: 'Orca-Dev',
    currentStage: 'autor',
    nextStepLabel: 'Avançar',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: 1_800_000_000_000,
    ...overrides
  }
}

function makeBot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#1f6feb',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function makeWorker(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
  return {
    taskId: 'task',
    parentBotId: 'bot-orca',
    parentBotName: 'Orca-Dev',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    workspaceLabel: 'wt',
    state: 'working',
    startedAtMs: 1_800_000_000_000,
    ...overrides
  }
}

const reporterBot = makeBot({ id: 'bot-orca', name: 'Orca-Dev', liveState: 'working' })
const leadBot = makeBot({ id: 'bot-lead', name: 'Team lead-3D' })
const auditorBot = makeBot({ id: 'bot-aud', name: 'Auditor-3D' })
const repoXeonBot = makeBot({ id: 'bot-repo', name: 'Repo-Xeon' })
const validatorBot = makeBot({ id: 'bot-val', name: 'Validador-Entregas' })

test('classificação: #128 com worker ativo vence menções a Team lead-3D/release e PR mergeado', () => {
  const item128 = makeItem({
    number: 128,
    title: 'Fork Orca: release app.asar · incorporar correção via Team lead-3D',
    doneMeans: 'Build local e release com app.asar na main',
    currentStage: 'release',
    status: 'in-progress',
    linkedPrNumber: 7,
    linkedPrState: 'merged',
    linkedDispatches: ['ctx_128'],
    linkedWorkspaceBranch: 'refs/heads/athosroque/fix-foco-chat-estruturado',
    activeWorkerCount: 1
  })
  const bot = makeBot({
    id: 'bot-orca',
    name: 'Orca-Dev',
    activeWorkers: [
      makeWorker({
        dispatchId: 'ctx_128',
        liveness: 'live',
        state: 'working',
        itemNumber: 128,
        itemTitle: item128.title
      })
    ]
  })
  const classification = classifyTaskFlowItem(item128, { bots: [bot, leadBot], edges: [] })
  assert.equal(classification.stage, 'autor')
  assert.equal(classification.column, 'execucao')
  assert.equal(classification.reason, 'active-author-worker')
  assert.equal(classification.hasActiveWorker, true)
  assert.equal(classification.backlog, false)

  // Sem detalhe de workers no snapshot, activeWorkerCount > 0 também mantém em 1·Execução.
  const byCount = classifyTaskFlowItem({ ...item128, activeWorkerCount: 1 }, { bots: [reporterBot], edges: [] })
  assert.equal(byCount.stage, 'autor')
  assert.equal(byCount.column, 'execucao')
})

test('classificação: #6 e #10 com PR aberto e sem worker ativo ficam juntos em 2·Revisão', () => {
  const item6 = makeItem({
    number: 6,
    title: 'Host API do Orca (PR #67413) · resolve-conflict na branch',
    doneMeans: 'PR revisado pelo mantenedor e decisão de merge',
    status: 'waiting',
    currentStage: 'integration',
    linkedPrNumber: 67413,
    linkedPrState: 'open',
    linkedWorkspaceBranch: 'refs/heads/athosroque/pr67413-resolve-conflict',
    linkedWorkspaceLabel: 'pr67413-resolve-conflict'
  })
  const item10 = makeItem({
    number: 10,
    title: 'stablyai/orca: focar chat estruturado do worker',
    status: 'waiting',
    currentStage: 'auditor',
    linkedPrNumber: 69926,
    linkedPrState: 'open'
  })
  const six = classifyTaskFlowItem(item6, { bots: [reporterBot], edges: [] })
  const ten = classifyTaskFlowItem(item10, { bots: [reporterBot], edges: [] })
  assert.equal(six.stage, 'auditor')
  assert.equal(six.column, 'revisao')
  assert.equal(six.reason, 'pr-open')
  assert.equal(ten.stage, 'auditor')
  assert.equal(ten.column, 'revisao')
  assert.equal(ten.reason, 'pr-open')
})

test('classificação: handoff para Repo-Xeon vira 3·Integração e para Validador-Entregas vira 4·Validação', () => {
  const toRepo = classifyTaskFlowItem(
    makeItem({
      number: 40,
      status: 'waiting',
      assigneeBotName: 'Repo-Xeon',
      linkedPrNumber: 10,
      linkedPrState: 'open'
    }),
    { bots: [reporterBot, repoXeonBot], edges: [] }
  )
  assert.equal(toRepo.stage, 'integration')
  assert.equal(toRepo.column, 'integracao')
  assert.equal(toRepo.handoffTarget, 'integration')

  const toValidator = classifyTaskFlowItem(
    makeItem({
      number: 41,
      status: 'waiting',
      assigneeBotName: 'Validador-Entregas',
      linkedPrNumber: 11,
      linkedPrState: 'open'
    }),
    { bots: [reporterBot, validatorBot], edges: [] }
  )
  assert.equal(toValidator.stage, 'release')
  assert.equal(toValidator.column, 'validacao')
  assert.equal(toValidator.handoffTarget, 'validation')

  // Handoff por edge ativo para o bot de integração (mesmo sem assigneeBotName).
  const byEdge = classifyTaskFlowItem(
    makeItem({ number: 42, status: 'waiting', linkedPrNumber: 12, linkedPrState: 'open' }),
    {
      bots: [reporterBot, repoXeonBot],
      edges: [
        {
          id: 'stage:42',
          fromBotId: 'bot-orca',
          toBotId: 'bot-repo',
          itemNumber: 42,
          kind: 'handoff',
          active: true,
          label: 'handoff'
        }
      ]
    }
  )
  assert.equal(byEdge.stage, 'integration')
  assert.equal(byEdge.column, 'integracao')

  // PR mergeado sem worker ativo do autor também fica em 4·Validação.
  const merged = classifyTaskFlowItem(
    makeItem({ number: 43, status: 'waiting', linkedPrNumber: 13, linkedPrState: 'merged' }),
    { bots: [reporterBot], edges: [] }
  )
  assert.equal(merged.stage, 'release')
  assert.equal(merged.column, 'validacao')
  assert.equal(merged.reason, 'pr-merged')

  // Worker ativo do Validador-Entregas em handoff também é 4·Validação.
  const validatorWorker = makeBot({
    id: 'bot-val',
    name: 'Validador-Entregas',
    activeWorkers: [
      makeWorker({
        dispatchId: 'ctx_val',
        parentBotId: 'bot-val',
        parentBotName: 'Validador-Entregas',
        itemNumber: 44,
        liveness: 'live',
        state: 'working'
      })
    ]
  })
  const activeValidator = classifyTaskFlowItem(
    makeItem({
      number: 44,
      status: 'in-progress',
      assigneeBotName: 'Validador-Entregas',
      linkedDispatches: ['ctx_val']
    }),
    { bots: [reporterBot, validatorBot, validatorWorker], edges: [] }
  )
  assert.equal(activeValidator.stage, 'release')
  assert.equal(activeValidator.column, 'validacao')
  assert.equal(activeValidator.activeHandoffTarget, 'validation')
})

test('classificação: needs-you vence tudo; worker ativo do autor vence handoff pendente', () => {
  const needsYou = classifyTaskFlowItem(
    makeItem({
      number: 50,
      status: 'needs-you',
      linkedPrNumber: 20,
      linkedPrState: 'merged',
      assigneeBotName: 'Validador-Entregas',
      linkedDispatches: ['ctx_live'],
      activeWorkerCount: 1
    }),
    { bots: [reporterBot, validatorBot], edges: [] }
  )
  assert.equal(needsYou.stage, 'human-gate')
  assert.equal(needsYou.column, 'decisao-humana')
  assert.equal(needsYou.backlog, false)

  const authorWorker = makeBot({
    id: 'bot-orca',
    name: 'Orca-Dev',
    activeWorkers: [
      makeWorker({
        dispatchId: 'ctx_author',
        parentBotId: 'bot-orca',
        parentBotName: 'Orca-Dev',
        liveness: 'live',
        state: 'working',
        itemNumber: 51
      })
    ]
  })
  const withPendingHandoff = classifyTaskFlowItem(
    makeItem({
      number: 51,
      status: 'in-progress',
      assigneeBotName: 'Validador-Entregas',
      linkedDispatches: ['ctx_author'],
      linkedPrNumber: 21,
      linkedPrState: 'merged'
    }),
    { bots: [authorWorker, validatorBot], edges: [] }
  )
  assert.equal(withPendingHandoff.stage, 'autor')
  assert.equal(withPendingHandoff.column, 'execucao')
})

test('classificação: #32 planned sem worker ativo entra automaticamente no Backlog', () => {
  const planned = classifyTaskFlowItem(
    makeItem({ number: 32, status: 'planned', currentStage: 'autor' }),
    { bots: [reporterBot], edges: [] }
  )
  assert.equal(planned.backlog, true)
  assert.equal(planned.hasActiveWorker, false)
  assert.equal(planned.column, 'execucao')

  const plannedWithWorker = makeBot({
    id: 'bot-fe',
    name: 'Frontend-3D',
    activeWorkers: [
      makeWorker({
        dispatchId: 'ctx_32',
        parentBotId: 'bot-fe',
        parentBotName: 'Frontend-3D',
        liveness: 'live',
        state: 'working',
        itemNumber: 32
      })
    ]
  })
  const active = classifyTaskFlowItem(
    makeItem({
      number: 32,
      ownerBotId: 'bot-fe',
      ownerBotName: 'Frontend-3D',
      status: 'planned',
      linkedDispatches: ['ctx_32'],
      activeWorkerCount: 1
    }),
    { bots: [plannedWithWorker], edges: [] }
  )
  assert.equal(active.backlog, false)
  assert.equal(active.stage, 'autor')
  assert.equal(active.column, 'execucao')
})

test('classificação: fallback limpo não promove por palavras soltas (release/merge/conflict)', () => {
  const waiting = classifyTaskFlowItem(
    makeItem({
      number: 60,
      title: 'Release, deploy, merge e resolve-conflict sem sinais reais',
      status: 'waiting',
      currentStage: 'release',
      linkedWorkspaceBranch: 'refs/heads/resolve-conflict-release'
    }),
    { bots: [reporterBot], edges: [] }
  )
  assert.equal(waiting.stage, 'autor')
  assert.equal(waiting.column, 'execucao')
  assert.equal(waiting.reason, 'fallback')

  const inProgressNoPr = classifyTaskFlowItem(
    makeItem({ number: 61, status: 'in-progress', title: 'Implementar algo' }),
    { bots: [reporterBot], edges: [] }
  )
  assert.equal(inProgressNoPr.stage, 'autor')
  assert.equal(inProgressNoPr.reason, 'in-progress-no-pr')

  const approved = classifyTaskFlowItem(
    makeItem({
      number: 62,
      status: 'waiting',
      linkedPrNumber: 30,
      linkedPrState: 'open',
      linkedPrReview: 'approved'
    }),
    { bots: [reporterBot], edges: [] }
  )
  assert.equal(approved.stage, 'integration')
  assert.equal(approved.column, 'integracao')
})

test('classificação: helpers de handoff e PR reconhecem os destinos reais', () => {
  assert.equal(handoffTargetKindOf('Auditor-3D'), 'auditor')
  assert.equal(handoffTargetKindOf('Repo-Xeon'), 'integration')
  assert.equal(handoffTargetKindOf('Validador-Entregas'), 'validation')
  assert.equal(handoffTargetKindOf('Team lead-3D'), null)
  assert.equal(handoffTargetKindOf(['Orca-Dev', 'Repo-Xeon']), 'integration')
  assert.equal(normalizePrSignalState('OPEN'), 'open')
  assert.equal(normalizePrSignalState('merged'), 'merged')
  assert.equal(normalizePrSignalState('approved'), 'approved')
  assert.equal(normalizePrSignalState(''), 'unknown')
  assert.equal(
    classifyEsteiraSignals({
      status: 'waiting',
      hasAnyPr: true,
      prState: 'merged',
      overlayStage: 'integration'
    }).stage,
    'release'
  )
  const item = makeItem({ number: 70, status: 'in-progress', currentStage: 'release' })
  assert.equal(effectiveStageForItem(item, { bots: [reporterBot], edges: [] }), 'autor')
})

test('collector: buildSnapshot expõe liveness, activeWorkerCount, PR review e handoff sem inventar dados', () => {
  const rawItem = (overrides: Partial<RawItem> & { number: number; title: string; status: string }): RawItem => ({
    updatedAt: 1_800_000_000_000,
    links: [],
    ...overrides
  })
  const snapshot = buildSnapshot({
    now: 1_800_000_000_000,
    showDoneHours: 24,
    bots: [
      {
        folder: 'orca-dev',
        id: 'bot-orca',
        name: 'Orca-Dev',
        agent: 'opencode',
        avatarRaw: null,
        avatarColor: null,
        generatedOverMascot: null,
        avatarRevision: null,
        avatarPngPath: null,
        avatarMtimeMs: null,
        avatarSize: null,
        avatar: { kind: 'fallback', src: null }
      },
      {
        folder: 'validador-entregas',
        id: 'bot-val',
        name: 'Validador-Entregas',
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
      'Orca-Dev': [
        rawItem({
          number: 128,
          title: 'Release app.asar via Team lead-3D',
          status: 'in_progress',
          links: [
            {
              kind: 'dispatch',
              ref: 'ctx_128',
              title: 'release',
              state: 'working',
              startedAt: 1_799_999_000_000
            },
            {
              kind: 'pr',
              ref: 'athosroque/orca#7',
              pr: {
                number: 7,
                url: 'https://github.com/athosroque/orca/pull/7',
                state: 'merged',
                review: 'approved'
              }
            }
          ]
        }),
        rawItem({
          number: 6,
          title: 'Host API PR #67413 resolve-conflict',
          status: 'waiting',
          links: [
            {
              kind: 'pr',
              ref: 'stablyai/orca#67413',
              pr: {
                number: 67413,
                url: 'https://github.com/stablyai/orca/pull/67413',
                state: 'open'
              }
            }
          ]
        }),
        rawItem({
          number: 10,
          title: 'Focar chat estruturado',
          status: 'waiting',
          links: [
            {
              kind: 'pr',
              ref: 'stablyai/orca#69926',
              pr: {
                number: 69926,
                url: 'https://github.com/stablyai/orca/pull/69926',
                state: 'open'
              }
            }
          ]
        }),
        rawItem({
          number: 80,
          title: 'Handoff para validação',
          status: 'waiting',
          assignee: { kind: 'bot', botId: 'bot-val', name: 'Validador-Entregas' }
        }),
        rawItem({ number: 32, title: 'Planejado sem worker', status: 'planned' })
      ]
    },
    workers: [
      {
        dispatchId: 'ctx_128',
        taskId: 'task-128',
        state: 'ready',
        liveness: 'live',
        agent: 'opencode',
        workspace: 'wt-128',
        host: 'local',
        startedAt: 1_799_999_000_000
      }
    ],
    worktrees: [
      {
        worktreeId: 'wt-128',
        bot: 'Orca-Dev',
        hostId: 'local',
        branch: 'athosroque/fix-foco-chat-estruturado',
        displayName: 'fix-foco-chat-estruturado',
        agents: [{ state: 'working', agentType: 'opencode' }]
      }
    ],
    workerShows: {}
  })
  const byNumber = (number: number): TaskFlowItem => {
    const found = snapshot.items.find((item) => item.number === number)
    assert.ok(found, `item #${number}`)
    return found
  }
  assert.equal(byNumber(128).activeWorkerCount, 1)
  assert.equal(byNumber(128).currentStage, 'autor')
  assert.equal(byNumber(128).linkedPrReview, 'approved')
  assert.equal(snapshot.bots.find((bot) => bot.id === 'bot-orca')?.activeWorkers[0]?.liveness, 'live')
  assert.equal(byNumber(6).currentStage, 'auditor')
  assert.equal(byNumber(10).currentStage, 'auditor')
  assert.equal(byNumber(80).handoffTargetName, 'Validador-Entregas')
  assert.equal(byNumber(80).currentStage, 'release')
  assert.equal(byNumber(32).activeWorkerCount, 0)
})
