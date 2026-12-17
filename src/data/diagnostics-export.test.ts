import { assert, test } from 'orca/testing'
import type {
  BotNode,
  DegradationSourceInfo,
  MemoryDiagnosticsResult,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from '../types'
import {
  buildItemDossierMarkdown,
  buildSanitizedDiagnosticsJson,
  formatCliCommandForPlatform,
  renderDiagnosticsPopoverHtml
} from './diagnostics-export'

const SNAPSHOT_TIME = Date.UTC(2026, 0, 15, 15, 30, 0)
const CREATED_TIME = Date.UTC(2026, 0, 14, 15, 0, 0)
const UPDATED_TIME = Date.UTC(2026, 0, 15, 14, 45, 0)

function makeWorker(dispatchId: string, overrides: Partial<WorkerExecution> = {}): WorkerExecution {
  return {
    dispatchId,
    taskId: `task-${dispatchId}`,
    parentBotId: 'bot-lead',
    parentBotName: 'Lead-Bot',
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    host: 'Local',
    hostId: 'local',
    hostKind: 'local',
    workspaceLabel: 'feat-login',
    state: 'working',
    startedAtMs: UPDATED_TIME,
    ...overrides
  }
}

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

function memorySide(
  overrides: Partial<MemoryDiagnosticsResult['local']> = {}
): MemoryDiagnosticsResult['local'] {
  return {
    ok: true,
    appMemoryBytes: null,
    appPrivateMemoryBytes: null,
    appCpu: null,
    totalMemoryBytes: null,
    totalPrivateMemoryBytes: null,
    totalCpu: null,
    host: null,
    worktreesCount: null,
    collectedAtMs: SNAPSHOT_TIME,
    collectedAtBrt: '15/01/2026 12:30 BRT',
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

test('buildSanitizedDiagnosticsJson retorna JSON indentado, sanitizado e sem prompts ou data URLs', () => {
  const botLead = makeBot({
    avatar: { kind: 'data', src: 'data:image/png;base64,AAAA' },
    activeWorkers: [makeWorker('ctx_demo_1'), makeWorker('ctx_demo_2', { state: 'waiting' })]
  })
  const botReview = makeBot({
    id: 'bot-review',
    folder: 'review-bot',
    name: 'Review-Bot',
    agent: 'antigravity',
    rawAgent: undefined,
    modelLabel: 'Antigravity · gemini-pro',
    avatar: { kind: 'asset', src: 'assets/bot-mascots/E1.svg' },
    liveState: 'reviewing',
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostKind: 'ssh'
  })
  const snapshot = makeSnapshot({
    revision: 7,
    bots: [botLead, botReview],
    items: [makeItem()],
    edges: [
      {
        id: 'edge-1',
        fromBotId: 'bot-lead',
        toBotId: 'bot-review',
        kind: 'handoff',
        active: true,
        label: 'handoff'
      }
    ],
    summary: { needsYou: 1, inProgress: 1, waiting: 1, activeWorkersLocal: 2, activeWorkersSsh: 0 },
    warnings: ['aviso simples', 'data:image/png;base64,WARN'],
    diagnostics: 'bridge timeout',
    degradation: {
      degraded: true,
      sources: [
        { key: 'items:remote:Review-Bot', state: 'degraded', ageMs: 45_000, maxAgeMs: 300_000, ttlMs: 60_000 }
      ]
    },
    thresholds: { memoryWarnPct: 75, memoryDangerPct: 88, staleOutputSeconds: 180 },
    systemMetrics: {
      atMs: SNAPSHOT_TIME,
      worker: { rssBytes: 1024, cpuPercent: 1.5 },
      host: {
        totalMemBytes: 4096,
        freeMemBytes: 2048,
        usedMemBytes: 2048,
        memoryUsagePercent: 50,
        cpuPercent: 10,
        cpuCount: 4
      }
    }
  })
  const memoryResult = {
    measuredAtMs: SNAPSHOT_TIME,
    measuredAtBrt: '15/01/2026 12:30 BRT',
    remoteEnvironment: 'demo-remote',
    local: memorySide({ appMemoryBytes: 1024 }),
    remote: memorySide({ ok: false, error: 'data:image/png;base64,NESTED' }),
    prompt: 'prompt bruto não deve sair',
    fullPrompt: 'fullPrompt bruto não deve sair',
    fullLastMessage: 'mensagem bruta não deve sair',
    fullDescription: 'descrição bruta não deve sair'
  } as MemoryDiagnosticsResult

  const raw = buildSanitizedDiagnosticsJson(snapshot, memoryResult)
  assert.equal(raw.includes('data:image/'), false)
  assert.equal(raw.includes('fullPrompt'), false)
  assert.equal(raw.includes('fullLastMessage'), false)
  assert.equal(raw.includes('fullDescription'), false)
  assert.equal(raw.includes('"prompt"'), false)
  assert.equal(raw.includes('prompt bruto'), false)
  assert.ok(raw.includes('"generatedAtBrt": "15/01/2026 12:30 BRT"'))
  assert.ok(raw.split('\n')[1].trim().startsWith('"revision"'))

  const parsed = JSON.parse(raw) as Record<string, any>
  assert.equal(parsed.revision, 7)
  assert.equal(parsed.generatedAtMs, SNAPSHOT_TIME)
  assert.equal(parsed.generatedAtBrt, '15/01/2026 12:30 BRT')
  assert.deepEqual(parsed.summary, snapshot.summary)
  assert.deepEqual(parsed.warnings, ['aviso simples', '[omitted]'])
  assert.equal(parsed.diagnostics, 'bridge timeout')
  assert.deepEqual(parsed.degradation, snapshot.degradation)
  assert.deepEqual(parsed.thresholds, snapshot.thresholds)
  assert.deepEqual(parsed.counts, { bots: 2, items: 1, activeWorkers: 2, edges: 1 })
  assert.equal(parsed.bots.length, 2)
  assert.deepEqual(parsed.bots[0], {
    id: 'bot-lead',
    name: 'Lead-Bot',
    agent: 'opencode',
    modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
    liveState: 'working',
    hostKind: 'local',
    openItemsCount: 2,
    needsYouCount: 1,
    activeWorkersCount: 2,
    avatar: { kind: 'data', src: '[omitted]' }
  })
  assert.equal(parsed.bots[1].avatar.src, 'assets/bot-mascots/E1.svg')
  assert.equal(parsed.bots[1].hostKind, 'ssh')
  assert.deepEqual(parsed.systemMetrics, snapshot.systemMetrics)
  assert.equal(parsed.memoryResult.local.appMemoryBytes, 1024)
  assert.equal(parsed.memoryResult.remote.error, '[omitted]')
  assert.equal('prompt' in parsed.memoryResult, false)
  assert.equal('fullPrompt' in parsed.memoryResult, false)
  assert.equal('fullLastMessage' in parsed.memoryResult, false)
  assert.equal('fullDescription' in parsed.memoryResult, false)
})

test('buildSanitizedDiagnosticsJson redige segredos em warnings, diagnostics e memoryResult.error', () => {
  const secrets = [
    'ghp_1234567890abcdefABCDEF',
    'github_pat_11AAAAAA_abcdefghijklmnop',
    'xoxb-1234567890-abcdef',
    'sk-proj-abcdefghijklmnopqrstuvwx',
    'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig'
  ]
  const snapshot = makeSnapshot({
    revision: 8,
    warnings: [`token exposto: ${secrets[0]}`, `pat: ${secrets[1]}`, `bot: ${secrets[2]}`],
    diagnostics: `chave ${secrets[3]} e cabecalho ${secrets[4]}`
  })
  const memoryResult = {
    measuredAtMs: SNAPSHOT_TIME,
    measuredAtBrt: '15/01/2026 12:30 BRT',
    local: memorySide(),
    remote: memorySide({ ok: false, error: `falha com ${secrets.join(' ')}` })
  } as MemoryDiagnosticsResult

  const raw = buildSanitizedDiagnosticsJson(snapshot, memoryResult)
  for (const secret of secrets) {
    assert.equal(raw.includes(secret), false, `segredo não deveria vazar: ${secret}`)
  }
  assert.equal(raw.includes('ghp_'), false)
  assert.equal(raw.includes('github_pat_'), false)
  assert.equal(raw.includes('xoxb-'), false)
  assert.equal(raw.includes('sk-proj-'), false)
  assert.equal(raw.includes('Bearer '), false)
  assert.ok(raw.split('[redacted]').length - 1 >= 7)

  const parsed = JSON.parse(raw) as Record<string, any>
  assert.deepEqual(parsed.warnings, [
    'token exposto: [redacted]',
    'pat: [redacted]',
    'bot: [redacted]'
  ])
  assert.equal(parsed.diagnostics, 'chave [redacted] e cabecalho [redacted]')
  assert.equal(parsed.memoryResult.remote.error, 'falha com [redacted] [redacted] [redacted] [redacted] [redacted]')
})

test('buildSanitizedDiagnosticsJson usa padrões seguros quando campos opcionais não existem', () => {
  const parsed = JSON.parse(
    buildSanitizedDiagnosticsJson(makeSnapshot({ revision: 1 }))
  ) as Record<string, any>
  assert.equal(parsed.revision, 1)
  assert.equal(parsed.generatedAtMs, SNAPSHOT_TIME)
  assert.equal(parsed.generatedAtBrt, '15/01/2026 12:30 BRT')
  assert.deepEqual(parsed.warnings, [])
  assert.equal(parsed.diagnostics, null)
  assert.deepEqual(parsed.degradation, { degraded: false, sources: [] })
  assert.equal(parsed.thresholds, null)
  assert.deepEqual(parsed.counts, { bots: 0, items: 0, activeWorkers: 0, edges: 0 })
  assert.deepEqual(parsed.bots, [])
  assert.equal(parsed.systemMetrics, null)
  assert.equal(parsed.memoryResult, null)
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

test('renderDiagnosticsPopoverHtml renderiza ponte saudável em pt-BR e en com ações', () => {
  const snapshot = makeSnapshot({ revision: 3 })
  const pt = renderDiagnosticsPopoverHtml(snapshot)
  assert.ok(pt.includes('class="diag-popover"'))
  assert.ok(pt.includes('role="dialog"'))
  assert.ok(pt.includes('Saudável'))
  assert.ok(pt.includes('#3'))
  assert.ok(pt.includes('12:30:00 BRT'))
  assert.ok(pt.includes('data-close-diag="1"'))
  assert.ok(pt.includes('data-reset-bridge-cache="1"'))
  assert.ok(pt.includes('data-export-diag="1"'))
  assert.ok(pt.includes('Limpar cache e atualizar'))
  assert.ok(pt.includes('Exportar diagnóstico JSON'))
  assert.ok(pt.includes('Ponte saudável'))
  assert.equal(pt.includes('Avisos'), false)
  assert.equal(pt.includes('Diagnóstico'), false)

  const en = renderDiagnosticsPopoverHtml(snapshot, 'en')
  assert.ok(en.includes('Healthy'))
  assert.ok(en.includes('Bridge healthy'))
  assert.ok(en.includes('Clear cache &amp; refresh'))
  assert.ok(en.includes('Export diagnostics JSON'))
  assert.ok(en.includes('data-close-diag="1"'))
  assert.ok(en.includes('data-reset-bridge-cache="1"'))
  assert.ok(en.includes('data-export-diag="1"'))
})

test('renderDiagnosticsPopoverHtml exibe estado degradado com tabela, idade, avisos e diagnóstico', () => {
  const source: DegradationSourceInfo = {
    key: 'items:remote:Review-Bot',
    state: 'degraded',
    ageMs: 45_000,
    maxAgeMs: 300_000,
    ttlMs: 60_000
  }
  const snapshot = makeSnapshot({
    revision: 9,
    degradation: { degraded: true, sources: [source] },
    warnings: ['Fonte lenta'],
    diagnostics: 'latência alta'
  })
  const pt = renderDiagnosticsPopoverHtml(snapshot)
  assert.ok(pt.includes('Degradado'))
  assert.ok(pt.includes('items:remote:Review-Bot'))
  assert.ok(pt.includes('45s / 300s'))
  assert.ok(pt.includes('degradado'))
  assert.ok(pt.includes('data-state="degraded"'))
  assert.ok(pt.includes('Avisos'))
  assert.ok(pt.includes('Fonte lenta'))
  assert.ok(pt.includes('Diagnóstico'))
  assert.ok(pt.includes('latência alta'))
  assert.equal(pt.includes('Ponte saudável'), false)
  assert.equal(pt.includes('Saudável'), false)

  const en = renderDiagnosticsPopoverHtml(snapshot, 'en')
  assert.ok(en.includes('Degraded'))
  assert.ok(en.includes('degraded'))
  assert.ok(en.includes('Warnings'))
  assert.ok(en.includes('Diagnostics'))
})

test('renderDiagnosticsPopoverHtml exibe estado expirado e tem precedência sobre degradado', () => {
  const sources: DegradationSourceInfo[] = [
    { key: 'bots:remote', state: 'expired', ageMs: 301_000, maxAgeMs: 300_000, ttlMs: 60_000 },
    { key: 'items:remote:Lead-Bot', state: 'degraded', ageMs: 45_000, maxAgeMs: 300_000, ttlMs: 60_000 }
  ]
  const snapshot = makeSnapshot({ revision: 10, degradation: { degraded: true, sources } })
  const pt = renderDiagnosticsPopoverHtml(snapshot)
  assert.ok(pt.includes('Expirado'))
  assert.ok(pt.includes('expirado'))
  assert.ok(pt.includes('data-state="expired"'))
  assert.ok(pt.includes('301s / 300s'))
  assert.ok(pt.includes('bots:remote'))
  assert.equal(pt.includes('Degradado'), false)

  const en = renderDiagnosticsPopoverHtml(snapshot, 'en')
  assert.ok(en.includes('Expired'))
  assert.ok(en.includes('expired'))
  assert.equal(en.includes('Degraded'), false)
})

test('renderDiagnosticsPopoverHtml escapa XSS em warnings, diagnostics e source.key', () => {
  const snapshot = makeSnapshot({
    revision: 11,
    degradation: {
      degraded: true,
      sources: [
        {
          key: 'src"><img src=x onerror=alert(1)>',
          state: 'degraded',
          ageMs: 1_000,
          maxAgeMs: 2_000,
          ttlMs: 500
        }
      ]
    },
    warnings: ['<script>alert("w")</script>'],
    diagnostics: "</pre><script>alert('d')</script>"
  })
  const html = renderDiagnosticsPopoverHtml(snapshot)
  assert.equal(html.includes('<script>'), false)
  assert.equal(html.includes('<img'), false)
  assert.equal(html.includes('</pre><script>'), false)
  assert.ok(html.includes('&lt;script&gt;'))
  assert.ok(html.includes('&lt;img'))
  assert.ok(html.includes('&quot;'))
  assert.ok(html.includes('&#39;'))
  assert.equal(html.includes('src"><img'), false)
})
