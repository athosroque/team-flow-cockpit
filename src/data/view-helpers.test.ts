// Testes dos helpers puros de apresentação compartilhados pelos painéis: padrão de permissão,
// sinal de falha e filtros da esteira (erro por worker vinculado e host do próprio item).
import { assert, test } from 'orca/testing'
import type { BotNode, TaskFlowItem, TelemetrySnapshot, WorkerExecution } from '../types'
import {
  BOT_INACTIVE_HOURS,
  classifyEffort,
  classifyWorkerAttention,
  compactModelLabel,
  DEFAULT_THRESHOLDS,
  engineLabel,
  formatBrasiliaDateTime,
  formatRoundRecency,
  formatUtcTimesToBrasilia,
  isWorkerFinishedByReturn,
  itemHasAttentionError,
  memorySeverityClass,
  resolveExecutionModel,
  resolvedWorkerState,
  resolveThresholds,
  shortModelDisplayName,
  shortModelName,
  snapshotStructuralSignature,
  stripRedundantItemTitlePrefix,
  titlesEquivalentForUi,
  visibleItems,
  workerDoneReturnDispatchIds,
  workerReadableTitle,
  workerTerminalOutcome
} from './view-helpers'

function worker(overrides: Partial<WorkerExecution> & { dispatchId: string }): WorkerExecution {
  return {
    taskId: `task-${overrides.dispatchId}`,
    parentBotId: 'bot-1',
    parentBotName: 'Frontend Bot',
    parentBotAvatar: { kind: 'fallback', src: null },
    agent: 'opencode',
    agentIconSrc: null,
    modelLabel: 'OpenCode Go',
    host: 'Local',
    hostKind: 'local',
    workspaceLabel: 'frontend',
    state: 'working',
    startedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

function bot(overrides: Partial<BotNode> & { id: string; name: string }): BotNode {
  return {
    folder: overrides.id,
    roleLabel: 'Bot do time',
    agent: 'opencode',
    modelLabel: 'OpenCode Go',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 1,
    needsYouCount: 0,
    ...overrides
  }
}

function item(overrides: Partial<TaskFlowItem> & { number: number; title: string }): TaskFlowItem {
  return {
    ownerBotId: 'bot-1',
    ownerBotName: 'Frontend Bot',
    currentStage: 'autor',
    nextStepLabel: 'Worker executando',
    status: 'in-progress',
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: 1_700_000_000_000,
    ...overrides
  }
}

test('engineLabel mantém OpenCode Go/Antigravity e exibe o nome real dos demais motores sem other cru', () => {
  assert.equal(engineLabel('opencode'), 'OpenCode Go')
  assert.equal(engineLabel('opencode/opencode-go/deepseek-v4.1-flash'), 'OpenCode Go')
  assert.equal(engineLabel('antigravity'), 'Antigravity')
  assert.equal(engineLabel('antigravity/gemini-pro'), 'Antigravity')
  assert.equal(engineLabel('claude'), 'Claude')
  assert.equal(engineLabel('claude/anthropic'), 'Claude')
  assert.equal(engineLabel('codex'), 'Codex')
  assert.equal(engineLabel('copilot'), 'Copilot')
  assert.equal(engineLabel('cursor'), 'Cursor')
  assert.equal(engineLabel('gemini'), 'Gemini')
  assert.equal(engineLabel('other'), 'Motor')
  assert.equal(engineLabel(''), 'Motor')
})

test('permissão só casa execução/ferramenta/terminal, nunca aprovação de CI/PR/merge', () => {
  assert.equal(classifyWorkerAttention({ reason: 'permission denied ao rodar comando' }).kind, 'permission')
  assert.equal(classifyWorkerAttention({ reason: 'terminal approval required' }).kind, 'permission')
  assert.equal(classifyWorkerAttention({ reason: 'approve command no terminal' }).kind, 'permission')
  assert.equal(
    classifyWorkerAttention({ state: 'working', reason: 'aguardando aprovação de CI' }).kind,
    'ok'
  )
  assert.equal(classifyWorkerAttention({ state: 'working', reason: 'PR not approved' }).kind, 'ok')
  assert.equal(classifyWorkerAttention({ state: 'working', reason: 'review approval' }).kind, 'ok')
})

test('reason benigno em worker working/waiting não vira falha nem libera crédito no lastMessage', () => {
  const working = classifyWorkerAttention({
    state: 'working',
    reason: 'aguardando aprovação de CI',
    lastMessage: 'falha no pipeline e uso de cotas será revisado'
  })
  assert.equal(working.kind, 'ok')
  assert.equal(working.label, '')

  const waiting = classifyWorkerAttention({
    state: 'waiting',
    reason: 'aguardando review do PR',
    lastMessage: 'HTTP 402 payment required aparece no log de testes'
  })
  assert.equal(waiting.kind, 'ok')

  const interrupted = classifyWorkerAttention({ state: 'working', interrupted: true })
  assert.equal(interrupted.kind, 'error')
  assert.equal(interrupted.label, '⚠ Erro')
})

test('classifyWorkerAttention não marca permissão por texto em estados saudáveis ready/running/active/working/waiting', () => {
  for (const state of ['ready', 'running', 'active', 'working', 'waiting']) {
    const result = classifyWorkerAttention({
      state,
      reason: 'permission denied ao rodar comando',
      outcome: 'aguardando aprovação de terminal'
    })
    assert.equal(result.kind, 'ok', `estado saudável ${state} não pode virar permission`)
  }
  assert.equal(
    classifyWorkerAttention({ state: 'ready', permissionBlocked: true }).kind,
    'permission'
  )
  assert.equal(
    classifyWorkerAttention({ state: 'running', attentionCategories: ['permission'] }).kind,
    'permission'
  )
  assert.equal(
    classifyWorkerAttention({ state: 'failed', reason: 'permission denied ao rodar comando' }).kind,
    'permission'
  )
  assert.equal(
    classifyWorkerAttention({ state: 'stopped', reason: 'terminal approval required' }).kind,
    'permission'
  )
})

test('classifyWorkerAttention ignora termos genéricos de negócio em lastMessage sem contexto de cota/cobrança', () => {
  const failedGeneric = classifyWorkerAttention({
    state: 'failed',
    lastMessage: 'Revisar balance e payment do cliente; saldo e credit ficaram no relatório.'
  })
  assert.equal(failedGeneric.kind, 'error')

  const healthyGeneric = classifyWorkerAttention({
    state: 'active',
    lastMessage: 'Atualizar balance, payment, saldo e credit do módulo de relatórios.'
  })
  assert.equal(healthyGeneric.kind, 'ok')

  for (const message of [
    'insufficient balance to continue',
    'credits exhausted on provider',
    'credit limit zero',
    'quota exceeded for today',
    'rate-limit 429 from API',
    'saldo insuficiente na conta',
    'sem crédito para continuar',
    'HTTP 402 payment required'
  ]) {
    const result = classifyWorkerAttention({ state: 'failed', lastMessage: message })
    assert.equal(result.kind, 'credit', `deveria ser crédito para: ${message}`)
  }
})

test('snapshotStructuralSignature ignora degradation e normaliza idades voláteis nos warnings', () => {
  const snapshot = (overrides: Partial<TelemetrySnapshot> = {}): TelemetrySnapshot => ({
    generatedAtMs: 1_700_000_000_000,
    revision: 1,
    bots: [],
    sessionBots: {},
    items: [],
    edges: [],
    summary: { needsYou: 0, inProgress: 0, waiting: 0, activeWorkersLocal: 0, activeWorkersSsh: 0 },
    warnings: [],
    ...overrides
  })
  const degraded12 = snapshot({
    degradation: {
      degraded: true,
      sources: [
        { key: 'items:remote:Bot', state: 'degraded', ageMs: 12_000, maxAgeMs: 300_000, ttlMs: 60_000 }
      ]
    },
    warnings: ['Dados em cache degradados: 1 fonte(s) — items:remote:Bot (12s)']
  })
  const degraded48 = snapshot({
    degradation: {
      degraded: true,
      sources: [
        { key: 'items:remote:Bot', state: 'degraded', ageMs: 48_000, maxAgeMs: 300_000, ttlMs: 60_000 }
      ]
    },
    warnings: ['Dados em cache degradados: 1 fonte(s) — items:remote:Bot (48s)']
  })
  const noDegradation = snapshot({
    warnings: ['Dados em cache degradados: 1 fonte(s) — items:remote:Bot (99s)']
  })
  assert.equal(snapshotStructuralSignature(degraded12), snapshotStructuralSignature(degraded48))
  assert.equal(snapshotStructuralSignature(degraded12), snapshotStructuralSignature(noDegradation))

  const expired = snapshot({
    degradation: {
      degraded: true,
      sources: [{ key: 'x', state: 'expired', ageMs: 301_000, maxAgeMs: 300_000, ttlMs: 1_000 }]
    },
    warnings: ['Fontes expiradas pela idade máxima: 1 — x (301s > 300s)']
  })
  const expiredOther = snapshot({
    warnings: ['Fontes expiradas pela idade máxima: 1 — x (900s > 300s)']
  })
  assert.equal(snapshotStructuralSignature(expired), snapshotStructuralSignature(expiredOther))
  assert.notEqual(
    snapshotStructuralSignature(degraded12),
    snapshotStructuralSignature(snapshot({ warnings: ['mudança estrutural real'] }))
  )
})

test('erro da esteira considera só workers vinculados ao item, não o bot dono inteiro', () => {
  const owner = bot({
    id: 'bot-1',
    name: 'Frontend Bot',
    activeWorkers: [
      worker({ dispatchId: 'ctx_item' }),
      worker({ dispatchId: 'ctx_outro', state: 'failed', attentionKind: 'error' })
    ]
  })
  const linked = item({ number: 1, title: 'Item saudável', linkedDispatches: ['ctx_item'] })
  const broken = item({ number: 2, title: 'Item quebrado', linkedDispatches: ['ctx_outro'] })
  assert.equal(itemHasAttentionError(linked, owner), false)
  assert.equal(itemHasAttentionError(broken, owner), true)
})

test('filtro local/ssh usa o host do item antes do host do bot dono', () => {
  const sshOwner = bot({ id: 'bot-1', name: 'Frontend Bot', hostKind: 'ssh', hostId: 'runtime:remote' })
  const localOwner = bot({ id: 'bot-2', name: 'Repo Bot', hostKind: 'local', hostId: 'local' })
  const items = [
    item({
      number: 10,
      title: 'Item remoto',
      ownerBotId: 'bot-1',
      linkedDispatches: ['ctx_remote'],
      linkedWorkspaceHostId: 'runtime:remote'
    }),
    item({
      number: 11,
      title: 'Workspace local de bot SSH',
      ownerBotId: 'bot-1',
      linkedWorkspaceHostId: 'local'
    }),
    item({
      number: 12,
      title: 'Item sem host próprio',
      ownerBotId: 'bot-2'
    })
  ]
  const bots = [sshOwner, localOwner]
  assert.deepEqual(
    visibleItems(items, bots, { quickFilter: 'local' }).map((entry) => entry.number),
    [11, 12]
  )
  assert.deepEqual(
    visibleItems(items, bots, { quickFilter: 'ssh' }).map((entry) => entry.number),
    [10]
  )

  const workers = bot({
    id: 'bot-1',
    name: 'Frontend Bot',
    hostKind: 'local',
    hostId: 'local',
    activeWorkers: [worker({ dispatchId: 'ctx_ssh', host: 'SSH', hostKind: 'ssh', hostId: 'runtime:remote' })]
  })
  const linkedSsh = item({
    number: 13,
    title: 'Worker em SSH',
    ownerBotId: 'bot-1',
    linkedDispatches: ['ctx_ssh']
  })
  assert.deepEqual(
    visibleItems([linkedSsh], [workers], { quickFilter: 'ssh' }).map((entry) => entry.number),
    [13]
  )
  assert.deepEqual(visibleItems([linkedSsh], [workers], { quickFilter: 'local' }), [])
})


test('resolveExecutionModel prioriza provider/model real e nunca exibe modelo não especificado', () => {
  assert.equal(compactModelLabel('OpenCode Go · deepseek-v4.1-flash'), 'opencode-go/deepseek-v4.1-flash')
  assert.equal(compactModelLabel('OpenCode · modelo não especificado (padrão)'), '')
  assert.equal(compactModelLabel('Antigravity · modelo não especificado (padrão)'), '')
  assert.deepEqual(
    resolveExecutionModel([
      { agent: 'opencode', modelLabel: 'OpenCode Go · deepseek-v4.1-flash', modelStatus: 'standard' }
    ]),
    { short: 'opencode-go/deepseek-v4.1-flash', label: 'OpenCode Go · deepseek-v4.1-flash' }
  )
  assert.deepEqual(
    resolveExecutionModel([
      {
        agent: 'opencode',
        modelLabel: 'OpenCode · modelo não especificado (padrão)',
        modelStatus: 'unspecified'
      },
      { agent: 'opencode', modelLabel: 'OpenCode Go · deepseek-v4.1-flash', modelStatus: 'standard' }
    ]),
    { short: 'opencode-go/deepseek-v4.1-flash', label: 'OpenCode Go · deepseek-v4.1-flash' }
  )
  const unspecified = resolveExecutionModel([
    {
      agent: 'opencode',
      modelLabel: 'OpenCode · modelo não especificado (padrão)',
      modelStatus: 'unspecified'
    }
  ])
  assert.deepEqual(unspecified, { short: 'opencode', label: '' })
  assert.equal(unspecified.short.includes('modelo não especificado'), false)
  assert.equal(unspecified.short.includes('opencode/modelo'), false)
  assert.deepEqual(resolveExecutionModel([{ agent: 'antigravity', modelLabel: '' }]), {
    short: 'antigravity',
    label: ''
  })
  assert.deepEqual(
    resolveExecutionModel([
      { agent: 'opencode', modelLabel: 'OpenCode · big-pickle', modelStatus: 'nonstandard' }
    ]),
    { short: 'opencode/big-pickle', label: 'OpenCode · big-pickle' }
  )
})

test('formatBrasiliaDateTime formata timestamp em GMT-3 (BRT) com fallback seguro', () => {
  assert.equal(formatBrasiliaDateTime(Date.UTC(2026, 11, 14, 18, 0, 0)), '14/12/2026 15:00 BRT')
  assert.equal(formatBrasiliaDateTime(Date.UTC(2026, 11, 14, 2, 30, 0)), '13/12/2026 23:30 BRT')
  assert.equal(formatBrasiliaDateTime(undefined), '—')
  assert.equal(formatBrasiliaDateTime(Number.NaN), '—')
})

test('formatUtcTimesToBrasilia converte ISO Z, YYYY-MM-DD HH:MM UTC e HH:MM UTC (com virada de dia)', () => {
  assert.equal(formatUtcTimesToBrasilia('2026-12-14T18:00:00Z'), '14/12/2026 15:00 BRT')
  assert.equal(formatUtcTimesToBrasilia('2026-12-14T18:00:00.000Z'), '14/12/2026 15:00 BRT')
  assert.equal(formatUtcTimesToBrasilia('2026-12-14 18:00 UTC'), '14/12/2026 15:00 BRT')
  assert.equal(formatUtcTimesToBrasilia('2026-12-14 01:30 UTC'), '13/12/2026 22:30 BRT')
  const ref = Date.UTC(2026, 11, 14, 12, 0, 0)
  assert.equal(formatUtcTimesToBrasilia('Janela às 18:00 UTC', ref), 'Janela às 15:00 BRT')
  assert.equal(formatUtcTimesToBrasilia('sem horário', ref), 'sem horário')
})

test('shortModelName remove o prefixo provider/ do subtítulo mantendo modelos sem barra intactos', () => {
  assert.equal(shortModelName('opencode-go/deepseek-v4.1-flash'), 'deepseek-v4.1-flash')
  assert.equal(shortModelName('opencode/big-pickle'), 'big-pickle')
  assert.equal(shortModelName('deepseek-v4.1-flash'), 'deepseek-v4.1-flash')
  assert.equal(shortModelName('  provider/modelo  '), 'modelo')
  assert.equal(shortModelName(''), '')
  assert.equal(shortModelName(null), '')
})

test('shortModelDisplayName mapeia modelo conhecido com/sem prefixo e devolve vazio para id desconhecido', () => {
  assert.equal(shortModelDisplayName('deepseek-v4.1-flash'), 'v4.1 Flash')
  assert.equal(shortModelDisplayName('opencode-go/deepseek-v4.1-flash'), 'v4.1 Flash')
  assert.equal(shortModelDisplayName('OpenCode Go · deepseek-v4.1-flash'), 'v4.1 Flash')
  assert.equal(shortModelDisplayName('opencode/opencode-go/deepseek-v4.1-flash'), 'v4.1 Flash')
  assert.equal(shortModelDisplayName('DEEPSEEK-V4.1-FLASH'), 'v4.1 Flash')
  assert.equal(shortModelDisplayName('deepseek-v4-pro'), 'v4 Pro')
  assert.equal(shortModelDisplayName('opencode-go/deepseek-v4-pro'), 'v4 Pro')
  assert.equal(shortModelDisplayName('opencode-go/glm-5.3'), '')
  assert.equal(shortModelDisplayName('OpenCode Go · big-pickle'), '')
  assert.equal(shortModelDisplayName(''), '')
  assert.equal(shortModelDisplayName(null), '')
})

test('classifyEffort classifica LOW alerta e HIGH/MAX/MEDIUM/XHIGH/DEFAULT neutro, resto oculto', () => {
  assert.deepEqual(classifyEffort('low'), { text: 'LOW', tone: 'warn' })
  const neutral: Array<[string, string]> = [
    ['high', 'HIGH'],
    [' MAX ', 'MAX'],
    ['Medium', 'MEDIUM'],
    ['xhigh', 'XHIGH'],
    ['default', 'DEFAULT']
  ]
  for (const [value, text] of neutral) {
    assert.deepEqual(classifyEffort(value), { text, tone: 'neutral' })
  }
  for (const value of [undefined, null, '', '   ', 'other', 'none', 'ultra']) {
    assert.equal(classifyEffort(value), null, `effort ${String(value)} deve ficar oculto`)
  }
})

test('workerReadableTitle prioriza título, depois workspace, branch e dispatch como último recurso', () => {
  assert.equal(
    workerReadableTitle({
      dispatchId: 'ctx_1',
      title: 'Ler avatares remotos',
      workspaceLabel: 'feat/avatares',
      worktreeBranch: 'example-org/feat/avatares'
    }),
    'Ler avatares remotos'
  )
  assert.equal(
    workerReadableTitle({
      dispatchId: 'ctx_1',
      workspaceLabel: 'feat/avatares',
      worktreeBranch: 'example-org/feat/avatares'
    }),
    'feat/avatares'
  )
  assert.equal(
    workerReadableTitle({
      dispatchId: 'ctx_1',
      workspaceLabel: 'refs/heads/feat/avatares',
      worktreeBranch: ''
    }),
    'feat/avatares'
  )
  assert.equal(
    workerReadableTitle({
      dispatchId: 'ctx_1',
      workspaceLabel: '',
      worktreeBranch: 'refs/heads/example-org/feat-avatares'
    }),
    'example-org/feat-avatares'
  )
  assert.equal(
    workerReadableTitle({ dispatchId: 'ctx_1', workspaceLabel: ' ', worktreeBranch: '' }),
    'ctx_1'
  )
})

test('titlesEquivalentForUi tolera alta sobreposição de tokens significativos e mantém títulos distintos', () => {
  const linked = 'Team Flow Cockpit: ler avatares reais dos bots remotos do Remote via SSH'
  const task = 'Team Flow Cockpit: avatares reais de bots remotos via SSH'
  assert.equal(titlesEquivalentForUi(linked, task), true)
  assert.equal(titlesEquivalentForUi(task, linked), true)
  assert.equal(titlesEquivalentForUi('Pedido: Ajustar o Drawer!', 'pedido ajustar o drawer'), true)
  assert.equal(titlesEquivalentForUi('Ajustar o Drawer', 'Ajustar o Dashboard'), false)
  assert.equal(titlesEquivalentForUi(linked, 'Corrigir upload de imagens no Drawer'), false)
  assert.equal(titlesEquivalentForUi('', 'Ajustar o Drawer'), false)
})

test('DEFAULT_THRESHOLDS expõe os limiares padrão do cockpit', () => {
  assert.deepEqual(DEFAULT_THRESHOLDS, {
    memoryWarnPct: 75,
    memoryDangerPct: 88,
    staleOutputSeconds: 180
  })
})

test('resolveThresholds usa defaults e aplica precedência settings > overlay > default', () => {
  assert.deepEqual(resolveThresholds(), {
    memoryWarnPct: 75,
    memoryDangerPct: 88,
    staleOutputSeconds: 180
  })
  assert.deepEqual(resolveThresholds(null, null), {
    memoryWarnPct: 75,
    memoryDangerPct: 88,
    staleOutputSeconds: 180
  })
  assert.deepEqual(resolveThresholds({}, {}), {
    memoryWarnPct: 75,
    memoryDangerPct: 88,
    staleOutputSeconds: 180
  })

  assert.deepEqual(
    resolveThresholds(
      {},
      { memoryWarnPct: 70, memoryDangerPct: 90, staleOutputSeconds: 300 }
    ),
    { memoryWarnPct: 70, memoryDangerPct: 90, staleOutputSeconds: 300 }
  )

  assert.deepEqual(
    resolveThresholds(
      { memoryWarnPct: 80, memoryDangerPct: 92, staleOutputSeconds: 45 },
      { memoryWarnPct: 70, memoryDangerPct: 90, staleOutputSeconds: 300 }
    ),
    { memoryWarnPct: 80, memoryDangerPct: 92, staleOutputSeconds: 45 }
  )

  assert.deepEqual(
    resolveThresholds(
      { memoryWarnPct: 68 },
      { memoryWarnPct: 70, memoryDangerPct: 90, staleOutputSeconds: 300 }
    ),
    { memoryWarnPct: 68, memoryDangerPct: 90, staleOutputSeconds: 300 }
  )

  assert.deepEqual(
    resolveThresholds(
      { memoryWarnPct: Number.NaN, memoryDangerPct: Number.POSITIVE_INFINITY },
      { memoryWarnPct: 70, memoryDangerPct: 90, staleOutputSeconds: 300 }
    ),
    { memoryWarnPct: 70, memoryDangerPct: 90, staleOutputSeconds: 300 }
  )
})

test('resolveThresholds aplica clamp seguro e mantém memoryDangerPct >= memoryWarnPct + 5', () => {
  assert.deepEqual(
    resolveThresholds({ memoryWarnPct: 10, memoryDangerPct: 20, staleOutputSeconds: 1 }),
    { memoryWarnPct: 50, memoryDangerPct: 60, staleOutputSeconds: 30 }
  )
  assert.deepEqual(
    resolveThresholds({ memoryWarnPct: 95, memoryDangerPct: 120, staleOutputSeconds: 5000 }),
    { memoryWarnPct: 94, memoryDangerPct: 99, staleOutputSeconds: 1800 }
  )
  assert.deepEqual(
    resolveThresholds({ memoryWarnPct: 80, memoryDangerPct: 80 }),
    { memoryWarnPct: 80, memoryDangerPct: 85, staleOutputSeconds: 180 }
  )
  assert.deepEqual(
    resolveThresholds({ memoryWarnPct: 80, memoryDangerPct: 82 }),
    { memoryWarnPct: 80, memoryDangerPct: 85, staleOutputSeconds: 180 }
  )
  assert.deepEqual(
    resolveThresholds({ memoryWarnPct: 90, memoryDangerPct: 60 }),
    { memoryWarnPct: 90, memoryDangerPct: 95, staleOutputSeconds: 180 }
  )

  for (const warn of [40, 50, 60, 75, 88, 94, 95, 99]) {
    for (const danger of [40, 60, 75, 88, 95, 99, 120]) {
      const resolved = resolveThresholds({ memoryWarnPct: warn, memoryDangerPct: danger })
      assert.ok(resolved.memoryWarnPct >= 50 && resolved.memoryWarnPct <= 94)
      assert.ok(resolved.memoryDangerPct >= 60 && resolved.memoryDangerPct <= 99)
      assert.ok(resolved.memoryDangerPct >= resolved.memoryWarnPct + 5)
    }
  }
})

test('memorySeverityClass mantém retrocompatibilidade 75/88 e aceita limiares customizados', () => {
  assert.equal(memorySeverityClass(74.9), '')
  assert.equal(memorySeverityClass(75), 'is-warn')
  assert.equal(memorySeverityClass(87.9), 'is-warn')
  assert.equal(memorySeverityClass(88), 'is-danger')
  assert.equal(memorySeverityClass(null), '')
  assert.equal(memorySeverityClass(undefined), '')
  assert.equal(memorySeverityClass(Number.NaN), '')
  assert.equal(memorySeverityClass(95, null), 'is-danger')

  const custom = { memoryWarnPct: 60, memoryDangerPct: 70 }
  assert.equal(memorySeverityClass(59.9, custom), '')
  assert.equal(memorySeverityClass(60, custom), 'is-warn')
  assert.equal(memorySeverityClass(69.9, custom), 'is-warn')
  assert.equal(memorySeverityClass(70, custom), 'is-danger')

  const dangerOnly = { memoryDangerPct: 92 }
  assert.equal(memorySeverityClass(74, dangerOnly), '')
  assert.equal(memorySeverityClass(75, dangerOnly), 'is-warn')
  assert.equal(memorySeverityClass(91.9, dangerOnly), 'is-warn')
  assert.equal(memorySeverityClass(92, dangerOnly), 'is-danger')

  const warnOnly = { memoryWarnPct: 90 }
  assert.equal(memorySeverityClass(89.9, warnOnly), '')
  assert.equal(memorySeverityClass(90, warnOnly), 'is-warn')
  assert.equal(memorySeverityClass(94.9, warnOnly), 'is-warn')
  assert.equal(memorySeverityClass(95, warnOnly), 'is-danger')
})

test('formatRoundRecency: ativo agora, minutos/horas/dias, inativa após 12h e sem atividade', () => {
  const now = Date.UTC(2026, 11, 19, 19, 0, 0)
  assert.equal(BOT_INACTIVE_HOURS, 12)

  const liveNow = formatRoundRecency(now - 30_000, now)
  assert.equal(liveNow.label, 'ativo agora')
  assert.equal(liveNow.tone, 'live')
  assert.equal(liveNow.stale, false)

  const workingOld = formatRoundRecency(now - 30 * 3_600_000, now, { activeNow: true })
  assert.equal(workingOld.label, 'ativo agora')
  assert.equal(workingOld.tone, 'live')
  assert.equal(workingOld.stale, false)
  assert.equal(workingOld.lastAtMs, now - 30 * 3_600_000)

  const minutes = formatRoundRecency(now - 4 * 60_000, now)
  assert.equal(minutes.label, 'há 4 min')
  assert.equal(minutes.tone, 'idle')
  assert.equal(minutes.stale, false)

  const recentHours = formatRoundRecency(now - 2 * 3_600_000, now)
  assert.equal(recentHours.label, 'há 2h')
  assert.equal(recentHours.stale, false)

  const justUnder = formatRoundRecency(now - (12 * 3_600_000 - 1), now)
  assert.equal(justUnder.stale, false)
  assert.equal(justUnder.label, 'há 11h')

  const stale = formatRoundRecency(now - 19 * 3_600_000, now)
  assert.equal(stale.label, 'há 19h (inativa)')
  assert.equal(stale.tone, 'stale')
  assert.equal(stale.stale, true)

  const staleDays = formatRoundRecency(now - 80 * 3_600_000, now)
  assert.equal(staleDays.label, 'há 3d (inativa)')
  assert.equal(staleDays.stale, true)

  const none = formatRoundRecency(undefined, now)
  assert.equal(none.label, 'sem atividade recente')
  assert.equal(none.tone, 'none')
  assert.equal(none.stale, false)
  assert.equal(none.lastAtMs, undefined)
})

test('Item 174: stripRedundantItemTitlePrefix remove Item N: só no início e nunca devolve vazio', () => {
  assert.equal(stripRedundantItemTitlePrefix('Item 173: Opcao 2 - Arvore Limpa no card de bot'), 'Opcao 2 - Arvore Limpa no card de bot')
  assert.equal(stripRedundantItemTitlePrefix('Item #173: Team Flow Cockpit Opção 2'), 'Team Flow Cockpit Opção 2')
  assert.equal(stripRedundantItemTitlePrefix('item #173 - Fix header'), 'Fix header')
  assert.equal(stripRedundantItemTitlePrefix('ITEM 173 — Fix header'), 'Fix header')
  assert.equal(stripRedundantItemTitlePrefix('Item 173'), 'Item 173')
  assert.equal(stripRedundantItemTitlePrefix('Item #173:'), 'Item #173:')
  assert.equal(stripRedundantItemTitlePrefix('Item 173:   '), 'Item 173:')
  assert.equal(stripRedundantItemTitlePrefix('Corrigir Item 173 no drawer'), 'Corrigir Item 173 no drawer')
  assert.equal(stripRedundantItemTitlePrefix('Tarefa sem prefixo'), 'Tarefa sem prefixo')
  assert.equal(stripRedundantItemTitlePrefix('   '), '')
  assert.equal(stripRedundantItemTitlePrefix(null), '')
})

test('Item 176: stripRedundantItemTitlePrefix remove Item N com qualificador entre parênteses e preserva o trecho útil', () => {
  assert.equal(
    stripRedundantItemTitlePrefix('Item 175 (fix PR #71): deduplicar subject e limpar títulos'),
    'fix PR #71: deduplicar subject e limpar títulos'
  )
  assert.equal(
    stripRedundantItemTitlePrefix('Item #175 (Perfil M): Limpeza Handoff'),
    'Perfil M: Limpeza Handoff'
  )
  assert.equal(stripRedundantItemTitlePrefix('Item #175 — Ajuste no card'), 'Ajuste no card')
  assert.equal(stripRedundantItemTitlePrefix('Item 175 - Ajuste no card'), 'Ajuste no card')
  assert.equal(stripRedundantItemTitlePrefix('Item 175 (fix PR #71)', 175), 'fix PR #71')
  assert.equal(stripRedundantItemTitlePrefix('Item 175 (fix PR #71): algo', 175), 'fix PR #71: algo')

  // Edge cases negativos: nunca vazio, outro número intacto e sem prefixo intacto.
  assert.equal(stripRedundantItemTitlePrefix('Item 175', 175), 'Item 175')
  assert.equal(stripRedundantItemTitlePrefix('Item #175:', 175), 'Item #175:')
  assert.equal(stripRedundantItemTitlePrefix('Item 999 (fix): algo', 175), 'Item 999 (fix): algo')
  assert.equal(stripRedundantItemTitlePrefix('Tarefa sem prefixo', 175), 'Tarefa sem prefixo')
})

test('Item 168: stripRedundantItemTitlePrefix remove Item N / Item #N com espaço só quando o número casa', () => {
  assert.equal(stripRedundantItemTitlePrefix('Item 178 Frente 2: Ajustes no Drawer', 178), 'Frente 2: Ajustes no Drawer')
  assert.equal(stripRedundantItemTitlePrefix('Item 178 Estagio Integrador: Gate final', 178), 'Estagio Integrador: Gate final')
  assert.equal(stripRedundantItemTitlePrefix('Item #178 Frente 2 — Dados', 178), 'Frente 2 — Dados')
  assert.equal(stripRedundantItemTitlePrefix('#178: Frente 2', 178), 'Frente 2')
  assert.equal(stripRedundantItemTitlePrefix('Item 178', 178), 'Item 178')
  assert.equal(stripRedundantItemTitlePrefix('Item #178', 178), 'Item #178')
  assert.equal(stripRedundantItemTitlePrefix('Item 168 Frente 1', 178), 'Item 168 Frente 1')
  assert.equal(stripRedundantItemTitlePrefix('Item 168 Frente 1: Algo', 178), 'Item 168 Frente 1: Algo')
})

test('Item 177: término real do worker (status/finishedAt/usage/worker_done) vence estado bruto ainda working', () => {
  const doneCases: Array<[string, Partial<WorkerExecution>]> = [
    ['finishedAt ms', { finishedAt: 1_800_000_000_000 }],
    ['finishedAt ISO', { finishedAt: '2026-12-26T15:00:00Z' }],
    ['status completed', { status: 'completed' }],
    ['usage dispatchStatus completed', { usage: { dispatchStatus: 'completed' } }],
    ['usage workerState succeeded', { usage: { workerState: 'succeeded' } }],
    ['usage timingStatus completed', { usage: { timingStatus: 'completed' } }],
    ['usage completedAtMs', { usage: { completedAtMs: 1_800_000_000_000 } }]
  ]
  for (const [label, overrides] of doneCases) {
    assert.equal(
      workerTerminalOutcome(worker({ dispatchId: 'ctx_done', state: 'working', rawState: 'working', ...overrides })),
      'succeeded',
      label
    )
  }
  assert.equal(
    workerTerminalOutcome(worker({ dispatchId: 'ctx_fail', state: 'working', usage: { dispatchStatus: 'failed' } })),
    'failed'
  )
  assert.equal(
    workerTerminalOutcome(worker({ dispatchId: 'ctx_stop', state: 'working', usage: { workerState: 'stopped' } })),
    'stopped'
  )
  assert.equal(
    workerTerminalOutcome(worker({ dispatchId: 'ctx_live', state: 'working', rawState: 'working' })),
    undefined
  )

  const workerUuid = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
  const prompt = `──── From: STRUCTWORKER_${workerUuid} (structworker_${workerUuid}) (worker_done) ──── Subject: Retorno`
  const session = worker({
    dispatchId: 'session:bot-1:chat-parent',
    kind: 'session',
    chatId: 'chat-parent',
    title: 'Chat pai',
    prompt,
    fullPrompt: prompt
  })
  const done = worker({
    dispatchId: 'ctx_return_done',
    kind: 'worker',
    chatId: 'chat-parent',
    handle: `structworker_${workerUuid}`,
    terminal: `structworker_${workerUuid}`,
    state: 'working',
    rawState: 'working'
  })
  const running = worker({ dispatchId: 'ctx_return_live', kind: 'worker', state: 'working', rawState: 'working' })
  const related = [session, done, running]
  const doneIds = workerDoneReturnDispatchIds(related)
  assert.equal(doneIds.has('ctx_return_done'), true)
  assert.equal(doneIds.has('ctx_return_live'), false)
  assert.equal(isWorkerFinishedByReturn(done, related), true)
  assert.equal(isWorkerFinishedByReturn(running, related), false)
  assert.equal(resolvedWorkerState(done, related), 'succeeded')
  assert.equal(resolvedWorkerState(running, related), 'working')
})

test('Item 181: workerReadableTitle ignora slug da worktree e prioriza usage.taskTitle real', () => {
  assert.equal(
    workerReadableTitle({
      dispatchId: 'ctx_1',
      title: 'worker-focus',
      fullTitle: 'worker-focus',
      workspaceLabel: 'item180-worker-focus',
      worktreeBranch: 'feat/worker-focus',
      usage: { taskTitle: 'Item 180 Frente B: tooltip e gantt' }
    }),
    'Item 180 Frente B: tooltip e gantt'
  )
})
