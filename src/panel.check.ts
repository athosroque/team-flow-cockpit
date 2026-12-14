// Cenários de `orca plugin check`: cada um estuba `snapshot:initial` para o painel compacto
// renderizar seu estado sem tocar no CLI real.
import { defineCheck, hostError } from 'orca/testing'
import type {
  BotNode,
  FlowEdge,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from './types'

function bot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.folder ?? overrides.id,
    roleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · DeepSeek V4.1 Flash',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    ...overrides
  }
}

function item(overrides: Partial<TaskFlowItem> & { number: number; title: string }): TaskFlowItem {
  return {
    ownerBotId: 'bot-1',
    ownerBotName: 'Frontend-3D',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function worker(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
  return {
    taskId: 'task-1',
    parentBotId: 'bot-1',
    parentBotName: 'Frontend-3D',
    parentBotAvatar: { kind: 'fallback', src: null },
    agent: 'opencode',
    agentIconSrc: 'assets/agent-icons/opencode.png',
    modelLabel: 'OpenCode Go · DeepSeek V4.1 Flash',
    host: 'Local',
    hostKind: 'local',
    workspaceLabel: 'feat/ui-card',
    state: 'working',
    startedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function snapshot(partial: Partial<TelemetrySnapshot>): TelemetrySnapshot {
  return {
    generatedAtMs: 1_700_000_000_000,
    revision: 1,
    bots: [],
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: [],
    ...partial
  }
}

const empty = snapshot({
  bots: [bot({ id: 'bot-1', name: 'Frontend-3D' })]
})

const needsYou = snapshot({
  bots: [
    bot({
      id: 'bot-1',
      name: 'Team lead-3D',
      agent: 'antigravity',
      modelLabel: 'Antigravity · Gemini',
      accentHex: '#6d28d9',
      liveState: 'needs-you',
      needsYouCount: 1,
      openItemsCount: 1
    })
  ],
  items: [
    item({
      number: 207,
      title: 'Aprovar imagens FLUX vs Nano Banana',
      ownerBotName: 'Team lead-3D',
      status: 'needs-you',
      currentStage: 'human-gate',
      question: 'Qual modelo usar nos 6 produtos fictícios?',
      nextStepLabel: 'Aguardando decisão do Athos: qual modelo usar?'
    })
  ],
  summary: { needsYou: 1, inProgress: 0, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 }
})

const busy = snapshot({
  bots: [
    bot({
      id: 'bot-1',
      name: 'Frontend-3D',
      liveState: 'working',
      openItemsCount: 2,
      activeWorkers: [worker({ dispatchId: 'ctx_abc123' })]
    }),
    bot({
      id: 'bot-2',
      name: 'Auditor-3D',
      agent: 'antigravity',
      modelLabel: 'Antigravity · Gemini',
      accentHex: '#7c3aed',
      liveState: 'reviewing',
      openItemsCount: 1
    })
  ],
  items: [
    item({
      number: 301,
      title: 'Implementar card de PDP',
      linkedPrUrl: 'https://github.com/stablyai/orca/pull/67413',
      linkedPrNumber: 67413,
      linkedPrState: 'open',
      linkedPrChecks: 'pending',
      linkedPrRef: 'stablyai/orca#67413'
    }),
    item({
      number: 302,
      title: 'Auditar envelope do worker',
      ownerBotId: 'bot-2',
      ownerBotName: 'Auditor-3D',
      status: 'reviewing',
      currentStage: 'auditor',
      progressPct: 70,
      nextStepLabel: 'Validando retorno do worker'
    })
  ],
  summary: {
    needsYou: 0,
    inProgress: 2,
    waiting: 0,
    activeWorkersLocal: 1,
    activeWorkersSsh: 0
  }
})

const edges: FlowEdge[] = [
  {
    id: 'worker:ctx_abc123',
    fromBotId: 'bot-1',
    toBotId: 'bot-2',
    kind: 'worker-delegation',
    active: true,
    label: 'ctx_abc123 · Local'
  },
  {
    id: 'review:301',
    fromBotId: 'bot-1',
    toBotId: 'bot-2',
    itemNumber: 301,
    kind: 'return-review',
    active: true,
    label: 'Envelope 6 Blocos @ head_sha'
  }
]

const workersEdges = snapshot({
  bots: [
    bot({
      id: 'bot-1',
      name: 'Frontend-3D',
      liveState: 'working',
      openItemsCount: 1,
      activeWorkers: [worker({ dispatchId: 'ctx_abc123' })]
    }),
    bot({ id: 'bot-2', name: 'Auditor-3D', agent: 'antigravity', modelLabel: 'Antigravity · Gemini' })
  ],
  items: [
    item({
      number: 301,
      title: 'Implementar card de PDP',
      linkedPrUrl: 'https://github.com/stablyai/orca/pull/67413',
      linkedPrNumber: 67413,
      linkedPrState: 'open',
      linkedPrChecks: 'pending',
      linkedPrRef: 'stablyai/orca#67413'
    })
  ],
  edges,
  summary: {
    needsYou: 0,
    inProgress: 1,
    waiting: 0,
    activeWorkersLocal: 1,
    activeWorkersSsh: 0
  },
  diagnostics: 'CLI: EINVAL (orca.cmd); fallback cmd.exe'
})

const rich = snapshot({
  bots: [
    bot({
      id: 'bot-1',
      name: 'Frontend-3D',
      liveState: 'waiting',
      paused: true,
      linked: ['GitHub', 'Linear'],
      openItemsCount: 2,
      needsYouCount: 1,
      activeWorkers: [
        worker({
          dispatchId: 'ctx_perm',
          state: 'waiting',
          permissionBlocked: true,
          interrupted: true,
          attentionCategories: ['permission'],
          attentionKind: 'permission',
          toolName: 'bash',
          toolInput: 'npm test',
          lastMessage: 'Aguardando aprovação para rodar os testes.',
          stateStartedAtMs: 1_700_000_000_000,
          lastOutputAtMs: 1_700_000_100_000,
          children: [
            { id: 'c1', name: 'Subagente de lint', agent: 'opencode', state: 'working', toolName: 'eslint' },
            { id: 'c2', name: 'Subagente de tipos', agent: 'opencode', state: 'done' }
          ]
        })
      ]
    })
  ],
  items: [
    item({
      number: 401,
      title: 'Liberar card da PDP',
      status: 'needs-you',
      currentStage: 'human-gate',
      question: 'Posso seguir com o deploy?',
      description: 'Implementa o card da PDP com imagens e CTA.',
      doneMeans: 'Card publicado com typecheck e testes verdes.',
      snoozedUntilMs: 1_700_100_000_000,
      assigneeBotName: 'Auditor-3D',
      waitText: 'Aguardando CI do PR #67413',
      linkedPrUrl: 'https://github.com/stablyai/orca/pull/67413',
      linkedPrNumber: 67413,
      linkedPrState: 'merged',
      linkedPrChecks: 'passed',
      linkedPrRef: 'stablyai/orca#67413',
      linkedIssueUrl: 'https://github.com/acme/repo/issues/42'
    })
  ],
  summary: { needsYou: 1, inProgress: 0, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 }
})

export default defineCheck({
  vazio: { requests: { 'snapshot:initial': empty } },
  'needs-you': { requests: { 'snapshot:initial': needsYou } },
  ocupado: { requests: { 'snapshot:initial': busy } },
  'workers-edges': { requests: { 'snapshot:initial': workersEdges } },
  rico: { requests: { 'snapshot:initial': rich } },
  erro: {
    requests: {
      'snapshot:initial': () => {
        throw hostError('action_failed', 'CLI indisponível')
      }
    }
  }
})
