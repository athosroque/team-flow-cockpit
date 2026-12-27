import { assert, test } from 'orca/testing'
import type {
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot
} from '../types'
import {
  buildItemDossierMarkdown,
  formatCliCommandForPlatform
} from './diagnostics-export'

const SNAPSHOT_TIME = Date.UTC(2026, 0, 15, 15, 30, 0)
const CREATED_TIME = Date.UTC(2026, 0, 14, 15, 0, 0)
const UPDATED_TIME = Date.UTC(2026, 0, 15, 14, 45, 0)

function makeBot(overrides: Partial<BotNode> = {}): BotNode {
  return {
    id: 'bot-lead',
    folder: 'lead-bot',
    name: 'Lead-Bot',
    roleLabel: 'Coordenação',
    agent: 'opencode',
    rawAgent: 'opencode/opencode-go/deepseek-v4.1-flash',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    modelStatus: 'standard',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/A1.svg' },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 1,
    activeWorkers: [],
    openItemsCount: 2,
    needsYouCount: 1,
    hostId: 'local',
    hostKind: 'local',
    ...overrides
  }
}

function makeItem(overrides: Partial<TaskFlowItem> = {}): TaskFlowItem {
  return {
    number: 42,
    title: 'Corrigir fluxo de login',
    ownerBotId: 'bot-lead',
    ownerBotName: 'Lead-Bot',
    currentStage: 'auditor',
    nextStepLabel: 'Revisar PR',
    fullNextStepLabel: 'Revisar PR e aprovar merge',
    status: 'in-progress',
    progressPct: 65,
    waitingReason: 'Aguardando CI',
    question: 'Aprovar deploy?',
    waitText: 'CI rodando',
    fullWaitText: 'CI rodando em todos os jobs',
    doneMeans: 'Testes passando',
    fullDoneMeans: 'Testes passando e revisão aprovada',
    description: 'Descrição curta',
    fullDescription: 'Descrição completa do item de login',
    linkedPrUrl: 'https://github.com/demo-app/demo-app/pull/7',
    linkedPrNumber: 7,
    linkedPrState: 'open',
    linkedPrChecks: 'passed',
    linkedDispatches: ['ctx_demo_1'],
    linkedWorkspaceId: 'ws-demo-1',
    linkedWorkspaceLabel: 'feat-login',
    linkedWorkspaceBranch: 'owner/feat-login',
    repoName: 'demo-app',
    createdAtMs: CREATED_TIME,
    updatedAtMs: UPDATED_TIME,
    timelineNodes: [
      {
        id: 'node-worker',
        kind: 'worker',
        order: 1,
        title: 'Implementar login',
        subtitle: 'worker em execução',
        badge: 'Executando',
        tone: 'worker',
        timestampMs: CREATED_TIME,
        dispatchId: 'ctx_demo_1'
      },
      {
        id: 'node-failure',
        kind: 'failure-branch',
        order: 2,
        title: 'Falha nos testes de login',
        subtitle: 'Testes quebraram na suíte de login',
        badge: 'Falhou',
        tone: 'failure',
        timestampMs: UPDATED_TIME,
        dispatchId: 'ctx_demo_2',
        reasonSummary: 'Testes quebraram na suíte de login',
        reasonRaw: 'raw failure stack'
      }
    ],
    ...overrides
  }
}

function makeSnapshot(overrides: Partial<TelemetrySnapshot> = {}): TelemetrySnapshot {
  return {
    generatedAtMs: SNAPSHOT_TIME,
    revision: 3,
    bots: [],
    sessionBots: {},
    items: [],
    edges: [],
    summary: { needsYou: 0, inProgress: 0, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 },
    warnings: [],
    ...overrides
  }
}

test('buildItemDossierMarkdown gera dossiê completo em pt-BR com PR, workspace, falhas e timestamps BRT', () => {
  const snapshot = makeSnapshot({ bots: [makeBot()], items: [makeItem()] })
  const doc = buildItemDossierMarkdown(makeItem(), makeBot(), snapshot)

  assert.ok(doc.startsWith('# #42 — Corrigir fluxo de login'))
  for (const expected of [
    '## Metadados',
    'Em execução',
    '2·Revisão',
    '65%',
    'Lead-Bot',
    'OpenCode Go',
    'OpenCode Go · deepseek-v4.1-flash',
    'demo-app',
    'PR #7 · Aberto',
    'https://github.com/demo-app/demo-app/pull/7',
    'aprovados',
    'feat-login',
    'owner/feat-login',
    'ws-demo-1',
    'Revisar PR e aprovar merge',
    'Aprovar deploy?',
    'CI rodando em todos os jobs',
    'Testes passando e revisão aprovada',
    'Descrição completa do item de login',
    'ctx_demo_1',
    'ctx_demo_2',
    'Testes quebraram na suíte de login',
    '14/01/2026 12:00 BRT',
    '15/01/2026 11:45 BRT',
    '15/01/2026 12:30 BRT'
  ]) {
    assert.ok(doc.includes(expected), `esperava encontrar no dossiê: ${expected}`)
  }
  assert.equal(doc.includes('⚠'), false)
  assert.equal(doc.includes('.model-nonstandard'), false)
})

test('buildItemDossierMarkdown usa títulos e rótulos em inglês no locale en', () => {
  const snapshot = makeSnapshot({ bots: [makeBot()], items: [makeItem()] })
  const doc = buildItemDossierMarkdown(makeItem(), makeBot(), snapshot, 'en')

  for (const expected of [
    '# #42 — Corrigir fluxo de login',
    '## Metadata',
    '## Pull Request',
    '## Workspace / Branch',
    '## Next step',
    '## Question / Wait',
    '## Done means',
    'Done when',
    '## Description',
    '## Executions and failures',
    '## Timestamps',
    'Created at',
    'Updated at',
    'Snapshot generated at',
    'Revisar PR e aprovar merge',
    'Testes passando e revisão aprovada',
    'BRT'
  ]) {
    assert.ok(doc.includes(expected), `esperava encontrar no dossiê en: ${expected}`)
  }
  assert.equal(doc.includes('## Metadados'), false)
  assert.equal(doc.includes('## Próximo passo'), false)
})

test('buildItemDossierMarkdown exibe motor/modelo de forma neutra e nunca inventa modelo', () => {
  const snapshot = makeSnapshot({ generatedAtMs: SNAPSHOT_TIME })

  const withoutModel = buildItemDossierMarkdown(
    makeItem(),
    makeBot({
      agent: 'antigravity',
      rawAgent: undefined,
      modelLabel: '',
      modelStatus: 'nonstandard'
    }),
    snapshot
  )
  assert.ok(withoutModel.includes('Antigravity'))
  assert.equal(withoutModel.includes('Modelo'), false)
  assert.equal(withoutModel.includes('Model:'), false)
  assert.equal(withoutModel.includes('nonstandard'), false)
  assert.equal(withoutModel.includes('⚠'), false)
  assert.equal(withoutModel.includes('.model-nonstandard'), false)

  const withModel = buildItemDossierMarkdown(
    makeItem(),
    makeBot({ modelLabel: 'OpenCode Go · deepseek-v4.1-flash', modelStatus: 'nonstandard' }),
    snapshot
  )
  assert.ok(withModel.includes('**Modelo:** OpenCode Go · deepseek-v4.1-flash'))
  assert.equal(withModel.includes('⚠'), false)
  assert.equal(withModel.includes('.model-nonstandard'), false)

  const ownerless = buildItemDossierMarkdown(makeItem(), undefined, snapshot)
  assert.ok(ownerless.includes('Lead-Bot'))
  assert.equal(ownerless.includes('undefined'), false)
  assert.equal(ownerless.includes('⚠'), false)
})

test('buildItemDossierMarkdown redige tokens e credenciais em qualquer texto do dossiê', () => {
  const secrets = [
    'ghp_1234567890abcdefABCDEF',
    'github_pat_11AAAAAA_abcdefghijklmnop',
    'xoxb-1234567890-abcdef',
    'sk-proj-abcdefghijklmnopqrstuvwx',
    'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig'
  ]
  const item = makeItem({
    title: 'Investigar vazamento ghp_1234567890abcdefABCDEF',
    fullDescription: `Logs com credenciais: ${secrets.join(' ')}`,
    question: 'Token xoxb-1234567890-abcdef ainda é válido?'
  })
  const doc = buildItemDossierMarkdown(item, makeBot(), makeSnapshot())

  for (const secret of secrets) {
    assert.equal(doc.includes(secret), false, `segredo não deveria vazar: ${secret}`)
  }
  assert.equal(doc.includes('ghp_'), false)
  assert.equal(doc.includes('github_pat_'), false)
  assert.equal(doc.includes('xoxb-'), false)
  assert.equal(doc.includes('sk-proj-'), false)
  assert.equal(doc.includes('Bearer '), false)
  assert.ok(doc.includes('[redacted]'))
  assert.ok(doc.split('[redacted]').length - 1 >= secrets.length)
})

test('formatCliCommandForPlatform formata comandos POSIX e PowerShell com escape seguro', () => {
  assert.equal(
    formatCliCommandForPlatform(['orchestration', 'worker-show', '--dispatch', 'ctx_demo_1']),
    'orca orchestration worker-show --dispatch ctx_demo_1'
  )
  assert.equal(
    formatCliCommandForPlatform(['orchestration', 'worker-show', '--dispatch', 'ctx_demo_1'], 'linux'),
    'orca orchestration worker-show --dispatch ctx_demo_1'
  )
  assert.equal(
    formatCliCommandForPlatform(['orchestration', 'worker-show', '--dispatch', 'ctx_demo_1'], 'win32'),
    'orca.exe orchestration worker-show --dispatch ctx_demo_1'
  )
  assert.equal(
    formatCliCommandForPlatform(['bot', 'chats', '--bot', 'Lead Bot'], 'win32'),
    "orca.exe bot chats --bot 'Lead Bot'"
  )
  assert.equal(
    formatCliCommandForPlatform(['bot', 'chats', '--bot', "Lead Bot's"], 'win32'),
    "orca.exe bot chats --bot 'Lead Bot''s'"
  )
  assert.equal(
    formatCliCommandForPlatform(['bot', 'chats', '--bot', "Lead Bot's"], 'darwin'),
    "orca bot chats --bot 'Lead Bot'\\''s'"
  )
  assert.equal(
    formatCliCommandForPlatform(['--msg', 'a "b" $c; d'], 'win32'),
    `orca.exe --msg 'a "b" $c; d'`
  )
  assert.equal(
    formatCliCommandForPlatform(['--path', 'C:\\demo app\\work'], 'win32'),
    "orca.exe --path 'C:\\demo app\\work'"
  )
  assert.equal(formatCliCommandForPlatform(['--empty', ''], 'win32'), "orca.exe --empty ''")
  assert.equal(
    formatCliCommandForPlatform(['--path=C:/demo/app', 'user@demo.local'], 'linux'),
    'orca --path=C:/demo/app user@demo.local'
  )
})
