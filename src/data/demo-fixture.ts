// Fixture 100% fictício para demonstração visual e captura de capa/screenshots.
// Nenhum dado real, nenhum UUID real, nenhum host privado.
import type { PanelLocale } from './i18n'
import type { TelemetrySnapshot } from '../types'

export function buildDemoSnapshot(locale: PanelLocale = 'en', now: number = Date.now()): TelemetrySnapshot {
  const pt = locale === 'pt-BR'

  return {
    generatedAtMs: now,
    revision: 1,
    language: locale,
    ownerName: pt ? 'Operador' : 'Operator',
    remoteLabel: 'Workstation',
    stageLabels: pt
      ? {
          spec: 'Spec',
          autor: 'Build',
          auditor: 'Revisão QA',
          integration: 'Integração',
          release: 'Liderança'
        }
      : {
          spec: 'Spec',
          autor: 'Build',
          auditor: 'QA Review',
          integration: 'Integration',
          release: 'Team Lead'
        },
    bots: [
      {
        id: 'demo-bot-lead',
        folder: 'team-lead',
        name: 'Team Lead',
        roleLabel: pt ? 'Coordenação · Planejamento · Release' : 'Orchestrator · Planning · Release',
        fullRoleLabel: pt
          ? 'Coordenação · Planejamento · Release'
          : 'Orchestrator · Planning · Release',
        agent: 'antigravity',
        rawAgent: 'antigravity/gemini-pro',
        launchModel: 'gemini-pro',
        effort: 'MAX',
        modelLabel: 'Antigravity · gemini-pro',
        modelStatus: 'standard',
        avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
        accentHex: '#6d28d9',
        liveState: 'needs-you',
        activeChatsCount: 2,
        openItemsCount: 2,
        needsYouCount: 1,
        linked: ['GitHub', 'Linear'],
        hostId: 'local',
        hostKind: 'local',
        activeWorkers: [
          {
            dispatchId: 'demo-worker-lead-1',
            taskId: 'demo-task-lead-1',
            parentBotId: 'demo-bot-lead',
            parentBotName: 'Team Lead',
            agent: 'antigravity',
            agentIconSrc: 'assets/agent-icons/antigravity.png',
            effort: 'MAX',
            modelLabel: 'Antigravity · gemini-pro',
            modelStatus: 'standard',
            host: 'Local',
            hostId: 'local',
            hostKind: 'local',
            workspaceLabel: 'alpha-app',
            worktreeBranch: 'release/v1.4',
            state: 'working',
            startedAtMs: now - 4 * 60_000,
            stateStartedAtMs: now - 4 * 60_000,
            lastOutputAtMs: now - 15_000,
            title: pt ? 'Validar checklist de release v1.4' : 'Validate v1.4 release checklist',
            fullTitle: pt ? 'Validar checklist de release v1.4' : 'Validate v1.4 release checklist',
            toolName: 'search',
            toolInput: 'CHANGELOG.md',
            itemNumber: 42,
            itemTitle: pt ? 'Publicar release v1.4 do Alpha App' : 'Ship Alpha App v1.4 release'
          }
        ]
      },
      {
        id: 'demo-bot-frontend',
        folder: 'frontend',
        name: 'Frontend',
        roleLabel: pt ? 'UI · Acessibilidade · Design System' : 'UI · Accessibility · Design System',
        fullRoleLabel: pt
          ? 'UI · Acessibilidade · Design System'
          : 'UI · Accessibility · Design System',
        agent: 'opencode',
        rawAgent: 'opencode/opencode-go/model-fast',
        launchModel: 'opencode-go/model-fast',
        effort: 'HIGH',
        modelLabel: 'OpenCode Go · model-fast',
        modelStatus: 'standard',
        avatar: { kind: 'asset', src: 'assets/bot-mascots/D1.svg' },
        accentHex: '#0284c7',
        liveState: 'working',
        activeChatsCount: 1,
        openItemsCount: 1,
        needsYouCount: 0,
        linked: ['GitHub'],
        hostId: 'local',
        hostKind: 'local',
        activeWorkers: [
          {
            dispatchId: 'demo-worker-fe-1',
            taskId: 'demo-task-fe-1',
            parentBotId: 'demo-bot-frontend',
            parentBotName: 'Frontend',
            agent: 'opencode',
            agentIconSrc: 'assets/agent-icons/opencode.png',
            effort: 'HIGH',
            modelLabel: 'OpenCode Go · model-fast',
            modelStatus: 'standard',
            host: 'Local',
            hostId: 'local',
            hostKind: 'local',
            workspaceLabel: 'alpha-app',
            worktreeBranch: 'feat/keyboard-nav',
            state: 'working',
            startedAtMs: now - 9 * 60_000,
            stateStartedAtMs: now - 9 * 60_000,
            lastOutputAtMs: now - 8_000,
            title: pt ? 'Atalhos de teclado no drawer' : 'Drawer keyboard navigation shortcuts',
            fullTitle: pt ? 'Atalhos de teclado no drawer' : 'Drawer keyboard navigation shortcuts',
            toolName: 'edit_file',
            toolInput: 'src/components/Drawer.tsx',
            itemNumber: 38,
            itemTitle: pt ? 'Navegação por teclado no Alpha App' : 'Keyboard navigation in Alpha App'
          }
        ]
      },
      {
        id: 'demo-bot-qa',
        folder: 'qa',
        name: 'QA',
        roleLabel: pt ? 'Revisão · Testes E2E · Regressão' : 'Review · E2E Tests · Regression',
        fullRoleLabel: pt ? 'Revisão · Testes E2E · Regressão' : 'Review · E2E Tests · Regression',
        agent: 'other',
        rawAgent: 'claude/claude-sonnet-4',
        launchModel: 'claude-sonnet-4',
        effort: 'MEDIUM',
        modelLabel: 'Anthropic · claude-sonnet-4',
        modelStatus: 'standard',
        avatar: { kind: 'asset', src: 'assets/bot-mascots/B1.svg' },
        accentHex: '#0f766e',
        liveState: 'reviewing',
        activeChatsCount: 1,
        openItemsCount: 1,
        needsYouCount: 0,
        linked: ['GitHub'],
        hostId: 'runtime:demo-workstation',
        hostKind: 'ssh',
        hostDetail: 'Workstation',
        activeWorkers: [
          {
            dispatchId: 'demo-worker-qa-1',
            taskId: 'demo-task-qa-1',
            parentBotId: 'demo-bot-qa',
            parentBotName: 'QA',
            agent: 'other',
            agentIconSrc: 'assets/agent-icons/openclaude.png',
            effort: 'MEDIUM',
            modelLabel: 'Anthropic · claude-sonnet-4',
            modelStatus: 'standard',
            host: 'SSH',
            hostId: 'runtime:demo-workstation',
            hostKind: 'ssh',
            hostDetail: 'Workstation',
            workspaceLabel: 'core-api',
            worktreeBranch: 'fix/rate-limit-headers',
            state: 'working',
            startedAtMs: now - 6 * 60_000,
            stateStartedAtMs: now - 6 * 60_000,
            lastOutputAtMs: now - 20_000,
            title: pt ? 'Suíte de contrato da Core API' : 'Core API contract test suite',
            fullTitle: pt ? 'Suíte de contrato da Core API' : 'Core API contract test suite',
            toolName: 'run_command',
            toolInput: 'npm test -- rate-limit',
            itemNumber: 41,
            itemTitle: pt ? 'Validar headers de rate limit na Core API' : 'Verify rate-limit headers in Core API'
          }
        ]
      },
      {
        id: 'demo-bot-docs',
        folder: 'docs',
        name: 'Docs',
        roleLabel: pt ? 'Documentação · Guias · Changelog' : 'Documentation · Guides · Changelog',
        fullRoleLabel: pt ? 'Documentação · Guias · Changelog' : 'Documentation · Guides · Changelog',
        agent: 'opencode',
        rawAgent: 'opencode/opencode-go/model-fast',
        launchModel: 'opencode-go/model-fast',
        modelLabel: 'OpenCode Go · model-fast',
        modelStatus: 'standard',
        avatar: { kind: 'asset', src: 'assets/bot-mascots/F1.svg' },
        accentHex: '#ea580c',
        liveState: 'waiting',
        activeChatsCount: 0,
        openItemsCount: 1,
        needsYouCount: 0,
        linked: ['GitHub'],
        hostId: 'local',
        hostKind: 'local',
        activeWorkers: []
      }
    ],
    sessionBots: {},
    items: [
      {
        number: 42,
        title: pt ? 'Publicar release v1.4 do Alpha App' : 'Ship Alpha App v1.4 release',
        ownerBotId: 'demo-bot-lead',
        ownerBotName: 'Team Lead',
        currentStage: 'human-gate',
        nextStepLabel: pt
          ? 'Aprovar notas de release e liberar tag v1.4.0'
          : 'Approve release notes and confirm v1.4.0 tag',
        status: 'needs-you',
        progressPct: 88,
        question: pt
          ? 'Todos os checks do Alpha App passaram. Confirma publicação da v1.4.0?'
          : 'All Alpha App checks passed. Ready to approve the v1.4.0 release?',
        linkedPrNumber: 128,
        linkedPrState: 'open',
        linkedPrChecks: 'passed',
        linkedPrRef: 'demo-org/alpha-app#128',
        linkedDispatches: ['demo-worker-lead-1'],
        createdAtMs: now - 3 * 3600_000,
        updatedAtMs: now - 12 * 60_000,
        repoName: 'alpha-app'
      },
      {
        number: 38,
        title: pt ? 'Navegação por teclado no Alpha App' : 'Keyboard navigation in Alpha App',
        ownerBotId: 'demo-bot-frontend',
        ownerBotName: 'Frontend',
        currentStage: 'autor',
        nextStepLabel: pt ? 'Finalizar testes de foco e abrir PR' : 'Finish focus tests and open PR',
        status: 'in-progress',
        progressPct: 55,
        linkedPrNumber: 129,
        linkedPrState: 'open',
        linkedPrChecks: 'pending',
        linkedPrRef: 'demo-org/alpha-app#129',
        linkedDispatches: ['demo-worker-fe-1'],
        createdAtMs: now - 2 * 3600_000,
        updatedAtMs: now - 4 * 60_000,
        repoName: 'alpha-app'
      },
      {
        number: 41,
        title: pt ? 'Validar headers de rate limit na Core API' : 'Verify rate-limit headers in Core API',
        ownerBotId: 'demo-bot-qa',
        ownerBotName: 'QA',
        currentStage: 'auditor',
        nextStepLabel: pt ? 'Concluir regressão e aprovar merge' : 'Complete regression pass and approve merge',
        status: 'reviewing',
        progressPct: 75,
        linkedPrNumber: 84,
        linkedPrState: 'open',
        linkedPrChecks: 'passed',
        linkedPrRef: 'demo-org/core-api#84',
        linkedDispatches: ['demo-worker-qa-1'],
        createdAtMs: now - 5 * 3600_000,
        updatedAtMs: now - 6 * 60_000,
        repoName: 'core-api'
      },
      {
        number: 39,
        title: pt ? 'Atualizar guia rápido da Core API' : 'Update Core API quickstart guide',
        ownerBotId: 'demo-bot-docs',
        ownerBotName: 'Docs',
        currentStage: 'integration',
        nextStepLabel: pt ? 'Aguardando merge da PR #84 na Core API' : 'Waiting for Core API PR #84 merge',
        status: 'waiting',
        progressPct: 80,
        waitText: pt ? 'Aguardando CI do merge' : 'Waiting on CI merge checks',
        linkedPrNumber: 85,
        linkedPrState: 'open',
        linkedPrChecks: 'pending',
        linkedPrRef: 'demo-org/core-api#85',
        linkedDispatches: [],
        createdAtMs: now - 7 * 3600_000,
        updatedAtMs: now - 35 * 60_000,
        repoName: 'core-api'
      }
    ],
    edges: [],
    summary: {
      needsYou: 1,
      inProgress: 2,
      waiting: 1,
      activeWorkersLocal: 2,
      activeWorkersSsh: 1
    },
    warnings: [],
    systemMetrics: {
      atMs: now,
      worker: { rssBytes: 42 * 1024 * 1024, cpuPercent: 1.4 },
      host: {
        totalMemBytes: 32 * 1024 * 1024 * 1024,
        freeMemBytes: 17 * 1024 * 1024 * 1024,
        usedMemBytes: 15 * 1024 * 1024 * 1024,
        memoryUsagePercent: 46.8,
        cpuPercent: 14.2,
        cpuCount: 8
      }
    }
  }
}
