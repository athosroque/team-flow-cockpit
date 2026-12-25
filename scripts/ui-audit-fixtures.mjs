export const NOW_ISO = '2026-12-23T15:00:00-03:00'
export const NOW_MS = Date.parse(NOW_ISO)
export const NARROW_WIDTH = 420
export const DRAWER_MID_WIDTH = 560
export const WIDE_WIDTH = 920
export const SNAPSHOT_BYTE_LIMIT = 256 * 1024

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const DEFAULT_CONTEXT_LIMIT = 1_000_000

const OPENCODE = {
  agent: 'opencode',
  rawAgent: 'opencode/opencode-go/deepseek-v4.1-flash',
  launchModel: 'opencode-go/deepseek-v4.1-flash',
  modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
  effort: 'HIGH',
  liveProvider: 'opencode'
}

const ANTIGRAVITY = {
  agent: 'antigravity',
  rawAgent: 'antigravity/gemini-pro',
  launchModel: 'gemini-pro',
  modelLabel: 'Antigravity · gemini-pro',
  effort: 'MAX',
  liveProvider: 'antigravity'
}

function minutesAgo(minutes, nowMs = NOW_MS) {
  return nowMs - minutes * MINUTE_MS
}

function secondsAgo(seconds, nowMs = NOW_MS) {
  return nowMs - seconds * 1000
}

function hoursAgo(hours, nowMs = NOW_MS) {
  return nowMs - hours * HOUR_MS
}

function daysAgo(days, nowMs = NOW_MS) {
  return nowMs - days * DAY_MS
}

function formatBrt(ms) {
  const shifted = new Date(ms - 3 * HOUR_MS)
  const pad = (value) => String(value).padStart(2, '0')
  return `${pad(shifted.getUTCDate())}/${pad(shifted.getUTCMonth() + 1)}/${shifted.getUTCFullYear()} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())} BRT`
}

function cleanHomeSeries(clearedAtMs) {
  return {
    rounds: [],
    total: 0,
    medianContext: 0,
    peakContext: 0,
    peakRound: 0,
    lastContext: 0,
    missCount: 0,
    clean: true,
    clearedAtMs
  }
}

function homeChatRef(chatId, atMs) {
  return {
    sessionId: chatId,
    title: 'Home',
    isHome: true,
    lastActivityAtMs: atMs,
    lastActivityAt: formatBrt(atMs),
    hasLocalTelemetry: true
  }
}

function recentChat(options) {
  const limit = options.contextLimit ?? DEFAULT_CONTEXT_LIMIT
  const contextPct = options.contextPct
  const contextTokens = Math.round((contextPct / 100) * limit)
  const chat = {
    sessionId: options.chatId,
    chatId: options.chatId,
    title: options.title,
    contextTokens,
    contextLimit: limit,
    contextPct,
    roundsCount: options.roundsCount,
    activityAtMs: options.atMs,
    lastActivityAtMs: options.atMs,
    activityAt: formatBrt(options.atMs),
    isActive: options.isRunning === true,
    isRunning: options.isRunning === true,
    status: options.isRunning === true ? 'active' : 'recent',
    modelLabel: options.modelLabel ?? OPENCODE.modelLabel
  }
  if (options.tasks) chat.tasks = options.tasks
  return chat
}

function taskChecklist(options) {
  const steps = Array.isArray(options.steps) ? options.steps : []
  const done =
    options.done ?? steps.filter((step) => step && step.status === 'done').length
  const checklist = {
    done,
    total: options.total ?? steps.length,
    steps: steps.map((step) => ({ title: step.title, status: step.status }))
  }
  if (options.currentTitle) checklist.currentTitle = options.currentTitle
  if (options.truncated) checklist.truncated = true
  if (options.summaryOnly) checklist.summaryOnly = true
  if (options.source) checklist.source = options.source
  if (options.updatedAtMs) checklist.updatedAtMs = options.updatedAtMs
  return checklist
}

function buildRoundSeries(options) {
  const {
    nowMs = NOW_MS,
    total,
    payload,
    startContext,
    endContext,
    missRound,
    stepMinutes = 3
  } = options
  const rounds = []
  for (let roundNumber = 1; roundNumber <= total; roundNumber += 1) {
    const atMs = nowMs - (total - roundNumber) * stepMinutes * MINUTE_MS
    const ratio = total <= 1 ? 1 : (roundNumber - 1) / (total - 1)
    const context = Math.round(startContext + (endContext - startContext) * ratio)
    const isMiss = typeof missRound === 'number' && roundNumber === missRound && roundNumber > 1
    let input
    let cacheRead
    if (isMiss) {
      input = Math.round(context * 0.94)
      cacheRead = Math.round(context * 0.02)
    } else if (roundNumber === 1) {
      input = context
      cacheRead = 0
    } else {
      cacheRead = Math.round(context * 0.94)
      input = Math.round(context * 0.045)
    }
    const cacheWrite = Math.max(0, context - input - cacheRead)
    const output = 850 + ((roundNumber * 137) % 900)
    const round = { atMs, input, cacheRead, cacheWrite, context, output }
    if (isMiss) round.cacheMiss = true
    rounds.push(round)
  }
  const sortedContexts = rounds.map((round) => round.context).sort((a, b) => a - b)
  const middle = Math.floor(sortedContexts.length / 2)
  const medianContext =
    sortedContexts.length % 2 === 0
      ? Math.round((sortedContexts[middle - 1] + sortedContexts[middle]) / 2)
      : sortedContexts[middle]
  let peakContext = 0
  let peakRound = 1
  rounds.forEach((round, index) => {
    if (round.context > peakContext) {
      peakContext = round.context
      peakRound = index + 1
    }
  })
  const lastContext = rounds[rounds.length - 1].context
  const missCount = rounds.filter((round) => round.cacheMiss === true).length
  const sum = (key) => rounds.reduce((totalValue, round) => totalValue + round[key], 0)
  const tokens = {
    input: sum('input'),
    output: sum('output'),
    cacheRead: sum('cacheRead'),
    cacheWrite: sum('cacheWrite'),
    reasoning: Math.round(sum('output') * 0.18)
  }
  return {
    series: {
      rounds: rounds.slice(-payload),
      total,
      medianContext,
      peakContext,
      peakRound,
      lastContext,
      missCount
    },
    tokens
  }
}

function workerRoundSeries(options) {
  return buildRoundSeries({
    nowMs: options.nowMs ?? NOW_MS,
    total: options.total,
    payload: options.payload ?? options.total,
    startContext: options.startContext,
    endContext: options.endContext,
    missRound: options.missRound,
    stepMinutes: options.stepMinutes ?? 2
  }).series
}

function chartFields(options) {
  const built = buildRoundSeries(options)
  const homeId = options.homeChatId
  return {
    chatRounds: built.series,
    chatTokens: built.tokens,
    chatUsageId: homeId,
    telemetryChat: homeChatRef(homeId, options.nowMs ?? NOW_MS),
    latestChat: homeChatRef(homeId, options.nowMs ?? NOW_MS),
    lastActivityAtMs: options.lastActivityAtMs ?? options.nowMs ?? NOW_MS
  }
}

function createBot(options) {
  const provider = options.provider ?? OPENCODE
  const bot = {
    id: options.id,
    folder: options.folder,
    name: options.name,
    roleLabel: options.roleLabel,
    fullRoleLabel: options.roleLabel,
    ...provider,
    modelStatus: 'standard',
    avatar: { kind: 'asset', src: options.avatarSrc },
    accentHex: options.accentHex,
    liveState: options.liveState ?? 'idle',
    activeChatsCount: options.activeChatsCount ?? 0,
    activeWorkers: options.activeWorkers ?? [],
    openItemsCount: options.openItemsCount ?? 0,
    needsYouCount: options.needsYouCount ?? 0,
    linked: options.linked ?? ['GitHub'],
    hostKind: options.hostKind ?? 'local',
    chatTelemetryAvailable: options.chatTelemetryAvailable ?? true,
    modelContextLimit: options.modelContextLimit ?? DEFAULT_CONTEXT_LIMIT,
    chatScopeLabel: 'Home',
    hasLocalTelemetry: options.hasLocalTelemetry ?? true
  }
  if (options.hostId !== undefined) bot.hostId = options.hostId
  else if (bot.hostKind === 'local') bot.hostId = 'local'
  if (options.hostDetail) bot.hostDetail = options.hostDetail
  if (options.hostEnvironment) bot.hostEnvironment = options.hostEnvironment
  if (options.chatRounds) bot.chatRounds = options.chatRounds
  if (options.chatTokens) bot.chatTokens = options.chatTokens
  if (options.chatUsageId) bot.chatUsageId = options.chatUsageId
  if (options.telemetryChat) bot.telemetryChat = options.telemetryChat
  if (options.latestChat) bot.latestChat = options.latestChat
  if (options.recentNonHomeChat) bot.recentNonHomeChat = options.recentNonHomeChat
  if (options.chatLastActivityAtMs) bot.chatLastActivityAtMs = options.chatLastActivityAtMs
  if (options.chatLastAsked) bot.chatLastAsked = options.chatLastAsked
  if (options.homeTasks) bot.homeTasks = options.homeTasks
  if (options.lastActivityAtMs) {
    bot.lastActivityAtMs = options.lastActivityAtMs
    bot.lastActivityAt = formatBrt(options.lastActivityAtMs)
  }
  return bot
}

function createWorker(bot, options) {
  const startedAtMs = options.startedAtMs
  const worker = {
    dispatchId: options.dispatchId,
    taskId: options.taskId ?? options.dispatchId,
    parentBotId: bot.id,
    parentBotName: bot.name,
    agent: options.agent ?? bot.agent,
    agentIconSrc: options.agentIconSrc ?? 'assets/agent-icons/opencode.png',
    modelLabel: options.modelLabel ?? bot.modelLabel,
    modelStatus: 'standard',
    effort: options.effort ?? bot.effort,
    host: options.host ?? 'Local',
    hostId: options.hostId ?? 'local',
    hostKind: options.hostKind ?? 'local',
    workspaceLabel: options.workspaceLabel ?? 'team-flow-cockpit',
    state: options.state ?? 'working',
    rawState: options.rawState ?? options.state ?? 'working',
    liveness: 'live',
    startedAtMs,
    stateStartedAtMs: options.stateStartedAtMs ?? startedAtMs,
    lastOutputAtMs: options.lastOutputAtMs,
    permissionBlocked: false
  }
  if (options.kind) worker.kind = options.kind
  if (options.hostDetail) worker.hostDetail = options.hostDetail
  if (options.chatId) worker.chatId = options.chatId
  if (options.creatorSessionId) worker.creatorSessionId = options.creatorSessionId
  if (options.homeChat !== undefined) worker.homeChat = options.homeChat
  if (options.title !== undefined) {
    worker.title = options.title
    worker.fullTitle = options.fullTitle ?? options.title
  }
  if (options.prompt !== undefined) {
    worker.prompt = options.prompt
    worker.fullPrompt = options.fullPrompt ?? options.prompt
  }
  if (options.toolName !== undefined) {
    worker.toolName = options.toolName
    worker.toolInput = options.toolInput ?? ''
    worker.fullToolText = options.fullToolText ?? `${options.toolName}: ${options.toolInput ?? ''}`
  }
  if (options.lastMessage !== undefined) {
    worker.lastMessage = options.lastMessage
    worker.fullLastMessage = options.fullLastMessage ?? options.lastMessage
  }
  if (options.progressHint !== undefined) {
    worker.progressHint = options.progressHint
    worker.fullProgressHint = options.fullProgressHint ?? options.progressHint
  }
  if (options.itemNumber !== undefined) worker.itemNumber = options.itemNumber
  if (options.itemTitle !== undefined) worker.itemTitle = options.itemTitle
  if (options.workspaceId) {
    worker.workspaceId = options.workspaceId
    worker.worktreeIdentityKey = `key-${options.workspaceId}`
    worker.worktreeExists = true
  }
  if (options.worktreeBranch) worker.worktreeBranch = options.worktreeBranch
  if (options.rounds) worker.rounds = options.rounds
  if (options.tokens) worker.tokens = options.tokens
  if (options.tasks) worker.tasks = options.tasks
  return worker
}

function createSessionWorker(bot, options) {
  return createWorker(bot, {
    ...options,
    kind: 'session',
    dispatchId: `session:${bot.id}:${options.chatId}`,
    homeChat: false,
    agentIconSrc: options.agentIconSrc ?? 'assets/agent-icons/opencode.png',
    workspaceLabel: options.workspaceLabel ?? 'team-flow-cockpit'
  })
}

function createItem(options) {
  const item = {
    number: options.number,
    title: options.title,
    ownerBotId: options.bot.id,
    ownerBotName: options.bot.name,
    currentStage: options.stage ?? 'autor',
    nextStepLabel: options.nextStepLabel,
    status: options.status ?? 'in-progress',
    progressPct: options.progressPct ?? 50,
    linkedDispatches: options.linkedDispatches ?? [],
    createdAtMs: options.createdAtMs,
    updatedAtMs: options.updatedAtMs,
    repoName: options.repoName ?? 'team-flow-cockpit'
  }
  if (options.prNumber) {
    item.linkedPrNumber = options.prNumber
    item.linkedPrState = options.prState ?? 'open'
    item.linkedPrChecks = options.prChecks ?? 'pending'
    item.linkedPrRef = `athosroque/team-flow-cockpit#${options.prNumber}`
  }
  if (options.usage) item.usage = options.usage
  if (options.description) item.description = options.description
  if (options.tasks) item.tasks = options.tasks
  return item
}

function createSnapshot(options) {
  const { language, nowMs = NOW_MS, bots, items, edges = [] } = options
  const english = language === 'en'
  const activeWorkersLocal = bots.reduce((count, bot) => {
    const active = bot.activeWorkers.filter(
      (worker) =>
        worker.kind !== 'session' &&
        !worker.dispatchId.startsWith('session:') &&
        worker.state === 'working' &&
        (worker.hostKind ?? 'local') === 'local'
    )
    return count + active.length
  }, 0)
  return {
    generatedAtMs: nowMs,
    revision: 1,
    language,
    ownerName: english ? 'Operator' : 'Operador',
    remoteLabel: 'Workstation',
    stageLabels: english
      ? {
          spec: 'Spec',
          autor: 'Build',
          auditor: 'QA Review',
          integration: 'Integration',
          release: 'Team Lead'
        }
      : {
          spec: 'Spec',
          autor: 'Build',
          auditor: 'Revisão QA',
          integration: 'Integração',
          release: 'Liderança'
        },
    bots,
    sessionBots: {},
    items,
    edges,
    summary: {
      needsYou: items.filter((item) => item.status === 'needs-you').length,
      inProgress: items.filter((item) => item.status === 'in-progress' || item.status === 'reviewing').length,
      waiting: items.filter((item) => item.status === 'waiting').length,
      activeWorkersLocal,
      activeWorkersSsh: 0
    },
    warnings: [],
    systemMetrics: {
      atMs: nowMs,
      worker: { rssBytes: 42 * 1024 * 1024, cpuPercent: 1.4 },
      host: {
        totalMemBytes: 32 * 1024 * 1024 * 1024,
        freeMemBytes: 17 * 1024 * 1024 * 1024,
        usedMemBytes: 15 * 1024 * 1024 * 1024,
        memoryUsagePercent: 46.8,
        cpuPercent: 14.2,
        cpuCount: 8
      }
    },
    thresholds: { memoryWarnPct: 75, memoryDangerPct: 88, staleOutputSeconds: 180 },
    alertsState: { failureOptIn: false, staleOptIn: false, snoozedUntilMs: null }
  }
}

function scenarioBase(id, title, purpose, width, theme, lang) {
  return {
    id,
    title,
    purpose,
    width,
    height: 900,
    narrowWidth: NARROW_WIDTH,
    wideWidth: WIDE_WIDTH,
    theme,
    lang,
    nowMs: NOW_MS
  }
}

function buildCleanHomeIdle() {
  const homeId = 'a1530001-0000-4000-8000-000000000001'
  const endedChatId = 'a1530001-0000-4000-8000-000000000002'
  const clearedAtMs = minutesAgo(30)
  const endedAtMs = minutesAgo(5)
  const chefe = createBot({
    id: 'bot-chefe-entrega',
    folder: 'chefe-entrega',
    name: 'Chefe-Entrega',
    roleLabel: 'Coordenação · Release',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#6d28d9',
    liveState: 'idle',
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(clearedAtMs),
    chatUsageId: homeId,
    telemetryChat: homeChatRef(homeId, clearedAtMs),
    latestChat: homeChatRef(homeId, clearedAtMs),
    recentNonHomeChat: recentChat({
      chatId: endedChatId,
      title: 'Auditor-Noturno: Revisar checklist de deploy',
      atMs: endedAtMs,
      roundsCount: 4,
      contextPct: 9
    }),
    lastActivityAtMs: endedAtMs
  })
  const auditor = createBot({
    id: 'bot-auditor-noturno',
    folder: 'auditor-noturno',
    name: 'Auditor-Noturno',
    roleLabel: 'Auditoria · Regressão',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'idle',
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(hoursAgo(2)),
    chatUsageId: 'a1530001-0000-4000-8000-000000000003',
    telemetryChat: homeChatRef('a1530001-0000-4000-8000-000000000003', hoursAgo(2)),
    latestChat: homeChatRef('a1530001-0000-4000-8000-000000000003', hoursAgo(2)),
    lastActivityAtMs: hoursAgo(2)
  })
  return {
    ...scenarioBase(
      'clean-home-idle',
      'Home limpa + chat encerrado (Opção C)',
      'Bot com Home limpa pós-/clear e chat paralelo encerrado há 5m (○ Há 5m) + bot ocioso compacto sem chat paralelo elegível.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [chefe, auditor],
      items: []
    }),
    setup: {},
    expectedBotIds: ['bot-chefe-entrega', 'bot-auditor-noturno'],
    checks: [
      {
        id: 'clean-home-label-absent',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'clean-home-scope-absent',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-chart-scope',
        maxCount: 0
      },
      {
        id: 'clean-home-footer-no-text-or-tooltip',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-row-foot',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear', 'rodadas']
      },
      {
        id: 'clean-home-ring',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-ctx-ring-val',
        count: 1,
        textIncludes: ['0%']
      },
      {
        id: 'clean-home-readout',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-ctx-readout',
        count: 1,
        textIncludes: ['ctx 0 / 1M']
      },
      {
        id: 'ended-parallel-chat-state',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-row .bot-secondary-chat-state',
        count: 1,
        textIncludes: ['○ Há 5m']
      },
      {
        id: 'ended-parallel-chat-title',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-title',
        count: 1,
        textIncludes: ['Revisar checklist de deploy'],
        textNotIncludes: ['Auditor-Noturno:', '💬']
      },
      {
        id: 'ended-parallel-chat-link',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-link',
        count: 1,
        attrIncludes: {
          title: 'Passado por Auditor-Noturno',
          'aria-label': 'Passado por Auditor-Noturno'
        },
        attrs: {
          'data-open-bot': 'bot-chefe-entrega',
          'data-chat-id': 'a1530001-0000-4000-8000-000000000002',
          'data-host-id': 'local'
        }
      },
      {
        id: 'ended-parallel-chat-sender-avatar',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-link .chat-origin-avatar',
        count: 1,
        attrs: {
          'data-chat-origin-bot': 'bot-auditor-noturno',
          title: 'Passado por Auditor-Noturno'
        }
      },
      {
        id: 'ended-parallel-chat-sender-avatar-src',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-link .chat-origin-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/B1.svg' }
      },
      {
        id: 'ended-parallel-chat-pill-inside-link',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-link .bot-secondary-chat-meta',
        count: 1,
        textIncludes: ['9% · 4r']
      },
      {
        id: 'no-redundant-open-button',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-secondary-chat-open, .thread-chat-open',
        maxCount: 0
      },
      {
        id: 'clean-home-has-no-chart',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-chart-block',
        maxCount: 0
      },
      {
        id: 'idle-bot-is-compact',
        scopeBot: 'bot-auditor-noturno',
        selector: '[data-idle-compact="1"]',
        count: 1
      },
      {
        id: 'idle-bot-has-no-parallel-chat',
        scopeBot: 'bot-auditor-noturno',
        selector: '.bot-secondary-chat-row',
        maxCount: 0
      },
      {
        id: 'clean-home-has-no-task-checklist',
        scopeBot: 'bot-chefe-entrega',
        selector: '.task-checklist-card',
        maxCount: 0
      },
      {
        id: 'recent-collapse-toggle',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recente:', 'Revisar checklist de deploy', '5m'],
        textNotIncludes: ['Home limpa']
      },
      {
        id: 'clean-card-no-legacy-text',
        scopeBot: 'bot-chefe-entrega',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      }
    ]
  }
}

function buildWorkerPlusChatRunning() {
  const homeId = 'a1530002-0000-4000-8000-000000000001'
  const chatId = 'a1530002-0000-4000-8000-000000000002'
  const clearedAtMs = minutesAgo(40)
  const lastMessage = 'Implementando o servidor local do harness de UI Audit com fixtures determinísticas'
  const progressHint = 'Implementando o servidor local do harness de UI Audit'
  const botPreview = {
    id: 'bot-orca-dev',
    name: 'Orca-Dev',
    folder: 'orca-dev'
  }
  const workerStartedAt = minutesAgo(12)
  const sessionStartedAt = minutesAgo(8)
  const parallelActivityAt = secondsAgo(5)
  const workerTasks = taskChecklist({
    currentTitle: 'Escrever testes unitários do harness',
    source: 'update_steps',
    steps: [
      { title: 'Ler CODEBASE_MAP e relatório do Estágio 1', status: 'done' },
      { title: 'Implementar leitor read-only em session-tasks.ts', status: 'done' },
      { title: 'Integrar teto de 32 KiB na compactação do snapshot', status: 'done' },
      { title: 'Escrever testes unitários do harness', status: 'in_progress' },
      { title: 'Validar payload abaixo de 256 KiB em carga pesada', status: 'pending' },
      { title: 'Commitar Estágio 2 e reportar worker_done', status: 'pending' }
    ]
  })
  const sessionTasks = taskChecklist({
    currentTitle: 'Revisar logs do harness em paralelo',
    source: 'todowrite',
    steps: [
      { title: 'Abrir logs do worker #2', status: 'done' },
      { title: 'Revisar logs do harness em paralelo', status: 'in_progress' },
      { title: 'Resumir achados para o coordenador', status: 'pending' }
    ]
  })
  const itemTasks = taskChecklist({
    currentTitle: 'Validar drawer do item com checklist',
    source: 'update_steps',
    steps: [
      { title: 'Montar harness de UI Audit', status: 'done' },
      { title: 'Integrar checklist no subcard do worker', status: 'done' },
      { title: 'Validar drawer do item com checklist', status: 'in_progress' },
      { title: 'Rodar auditoria final do Estágio 2', status: 'pending' },
      { title: 'Commitar e reportar worker_done', status: 'pending' }
    ]
  })
  const orcaDev = createBot({
    id: botPreview.id,
    folder: botPreview.folder,
    name: botPreview.name,
    roleLabel: 'Dev · Harness de UI',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 2,
    openItemsCount: 1,
    chatRounds: cleanHomeSeries(clearedAtMs),
    chatUsageId: homeId,
    telemetryChat: homeChatRef(homeId, clearedAtMs),
    latestChat: homeChatRef(homeId, clearedAtMs),
    recentNonHomeChat: recentChat({
      chatId,
      title: 'Revisar logs do harness em paralelo',
      atMs: parallelActivityAt,
      roundsCount: 2,
      contextPct: 7,
      isRunning: true
    }),
    lastActivityAtMs: parallelActivityAt
  })
  const worker = createWorker(orcaDev, {
    dispatchId: 'ctx_ui153_orca_dev_w2',
    taskId: 'task-ui153-orca-dev-w2',
    state: 'working',
    startedAtMs: workerStartedAt,
    lastOutputAtMs: secondsAgo(10),
    title: 'Montar harness de UI Audit',
    fullTitle: 'Montar harness de UI Audit',
    itemNumber: 201,
    itemTitle: 'Montar harness de UI Audit',
    workspaceLabel: 'team-flow-cockpit',
    worktreeBranch: 'athosroque/item153-ui-audit-harness',
    workspaceId: 'ws-ui153-team-flow',
    toolName: 'edit_file',
    toolInput: 'scripts/ui-audit.mjs',
    lastMessage,
    fullLastMessage: lastMessage,
    progressHint,
    fullProgressHint: progressHint,
    tasks: workerTasks,
    rounds: workerRoundSeries({
      nowMs: NOW_MS,
      total: 3,
      payload: 3,
      startContext: 48_000,
      endContext: 72_000,
      stepMinutes: 2
    })
  })
  const session = createSessionWorker(orcaDev, {
    chatId,
    state: 'working',
    startedAtMs: sessionStartedAt,
    lastOutputAtMs: secondsAgo(5),
    title: 'Revisar logs do harness em paralelo',
    fullTitle: 'Revisar logs do harness em paralelo',
    prompt: 'Revisar os logs do worker #2 enquanto o harness roda em paralelo',
    fullPrompt: 'Revisar os logs do worker #2 enquanto o harness roda em paralelo',
    tasks: sessionTasks
  })
  orcaDev.activeWorkers = [worker, session]
  const item = createItem({
    number: 201,
    title: 'Montar harness de UI Audit',
    bot: orcaDev,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 55,
    nextStepLabel: 'Concluir testes de clique e snapshot do harness',
    linkedDispatches: ['ctx_ui153_orca_dev_w1', 'ctx_ui153_orca_dev_w2'],
    createdAtMs: minutesAgo(35),
    updatedAtMs: minutesAgo(1),
    prNumber: 153,
    prChecks: 'pending',
    tasks: itemTasks,
    usage: {
      timeStatus: 'running',
      dispatches: {
        ctx_ui153_orca_dev_w1: {
          dispatchedAtMs: minutesAgo(30),
          completedAtMs: minutesAgo(18),
          timingStatus: 'completed',
          workerState: 'succeeded'
        },
        ctx_ui153_orca_dev_w2: {
          dispatchedAtMs: workerStartedAt,
          timingStatus: 'running',
          workerState: 'in_progress'
        }
      }
    }
  })
  return {
    ...scenarioBase(
      'worker-plus-chat-running',
      'Worker #2 + chat paralelo em execução',
      'Bot Orca-Dev com Worker #2 (ctx_..., branch real na legenda fora do dropdown) + chat paralelo em execução; Última mensagem e Progresso equivalentes provam a deduplicação. Dropdown do Worker #2 fechado no início e aberto pelos cliques reais antes da captura final.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [orcaDev],
      items: [item]
    }),
    setup: {},
    expectedBotIds: ['bot-orca-dev'],
    checks: [
      {
        id: 'worker2-legend-visible-outside-body',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-head .thread-legend',
        count: 1,
        textIncludes: ['⚡ WORKER #2', 'team-flow-cockpit', 'athosroque/item153-ui-audit-harness']
      },
      {
        id: 'worker2-copy-dispatch-id',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-copy-id',
        count: 1,
        attrs: { 'data-copy-dispatch-id': 'ctx_ui153_orca_dev_w2' }
      },
      {
        id: 'worker2-dropdown-open-message',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-body [data-dom-key="thread-message:ctx_ui153_orca_dev_w2"]',
        count: 1,
        textIncludes: ['Última mensagem', lastMessage]
      },
      {
        id: 'worker2-progress-deduplicated',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] [data-dom-key="thread-progress:ctx_ui153_orca_dev_w2"]',
        maxCount: 0
      },
      {
        id: 'session-subcard-running',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session[data-thread-key="session:bot-orca-dev:a1530002-0000-4000-8000-000000000002"] .thread-chat-title',
        count: 1,
        textIncludes: ['Revisar logs do harness em paralelo'],
        textNotIncludes: ['Abrir chat'],
        attrs: { 'data-chat-id': 'a1530002-0000-4000-8000-000000000002' }
      },
      {
        id: 'session-subcard-fallback-avatar',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session .thread-chat-title .chat-origin-avatar-fallback',
        count: 1,
        textIncludes: ['💬']
      },
      {
        id: 'session-subcard-open-button-absent',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session .thread-chat-open',
        maxCount: 0
      },
      {
        id: 'worker2-static-icon-visible',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-head > .worker-icon',
        count: 1
      },
      {
        id: 'worker2-worker-label-static',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-legend .thread-worker-name',
        count: 1,
        textIncludes: ['⚡ WORKER #2'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'worker2-title-link-preserved',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-title-link',
        count: 1
      },
      {
        id: 'worker2-static-controls-not-clickable',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .worker-icon-btn, .thread[data-thread-key="ctx_ui153_orca_dev_w2"] button.thread-worker-name, .thread[data-thread-key="ctx_ui153_orca_dev_w2"] .worker-icon[data-open-workspace], .thread[data-thread-key="ctx_ui153_orca_dev_w2"] .thread-worker-name[data-open-workspace], .thread-chat-open, .bot-secondary-chat-open',
        maxCount: 0
      },
      {
        id: 'no-duplicate-secondary-chat-row',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-secondary-chat-row',
        maxCount: 0
      },
      {
        id: 'no-scope-pill-duplicated',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'header-worker-pill-single',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'session-subcard-active-blue',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread.session.is-chat-active.st-chat-active[data-thread-key="session:bot-orca-dev:a1530002-0000-4000-8000-000000000002"]',
        count: 1,
        textIncludes: ['● ativo'],
        textNotIncludes: ['Executando']
      },
      {
        id: 'session-subcard-no-green-st-work',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session.st-work',
        maxCount: 0
      },
      {
        id: 'worker2-task-checklist-card',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .task-checklist-card',
        count: 1,
        textIncludes: ['Tarefas', '3/6', 'Escrever testes unitários do harness'],
        attrs: {
          'data-task-checklist-progress': '3/6',
          'data-task-checklist-context': 'worker'
        }
      },
      {
        id: 'worker2-task-checklist-collapsed',
        scopeBot: 'bot-orca-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_orca_dev_w2"] .task-checklist-card.is-collapsed .task-checklist-head[aria-expanded="false"]',
        count: 1
      },
      {
        id: 'session-task-checklist-card',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.session .task-checklist-card',
        count: 1,
        textIncludes: ['Tarefas', '1/3', 'Revisar logs do harness em paralelo'],
        attrs: { 'data-task-checklist-progress': '1/3' }
      },
      {
        id: 'home-collapse-toggle-clean-zero',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'home-miss-suppressed-clean',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-miss-slot .miss-alert, .bot-clean-home',
        maxCount: 0
      },
      {
        id: 'worker-sub-line',
        scopeBot: 'bot-orca-dev',
        selector: '.thread[data-thread-key="ctx_ui153_orca_dev_w2"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Montar harness de UI Audit', '● rodando'],
        textNotIncludes: ['Executando']
      },
      {
        id: 'worker-sub-line-no-duplicate',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'worker-sub-line-no-green-st-work',
        scopeBot: 'bot-orca-dev',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'activity-head-worker-pill',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-activity-head .bot-activity-pill-worker',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'worker-card-no-clean-legacy-text',
        scopeBot: 'bot-orca-dev',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      }
    ]
  }
}

function buildParallelChatRunning() {
  const homeId = 'a1530003-0000-4000-8000-000000000001'
  const chatId = 'a1530003-0000-4000-8000-000000000002'
  const clearedAtMs = minutesAgo(18)
  const activityAtMs = secondsAgo(5)
  const startedAt = minutesAgo(4)
  const parallelTasks = taskChecklist({
    currentTitle: 'Validar entregas do lote 153 em paralelo',
    source: 'todowrite',
    steps: [
      { title: 'Conferir lote 153 no painel', status: 'done' },
      { title: 'Validar entregas do lote 153 em paralelo', status: 'in_progress' },
      { title: 'Registrar validação no item', status: 'pending' }
    ]
  })
  const bot = createBot({
    id: 'bot-validador-entregas',
    folder: 'validador-entregas',
    name: 'Validador-Entregas',
    roleLabel: 'Validação · Entregas',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 2,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(clearedAtMs),
    chatUsageId: homeId,
    telemetryChat: homeChatRef(homeId, clearedAtMs),
    latestChat: homeChatRef(homeId, clearedAtMs),
    recentNonHomeChat: recentChat({
      chatId,
      title: 'Validar entregas do lote 153 em paralelo',
      atMs: activityAtMs,
      roundsCount: 3,
      contextPct: 11,
      isRunning: true
    }),
    lastActivityAtMs: activityAtMs
  })
  bot.activeWorkers = [
    createSessionWorker(bot, {
      chatId,
      state: 'working',
      startedAtMs: startedAt,
      lastOutputAtMs: activityAtMs,
      title: 'Validar entregas do lote 153 em paralelo',
      fullTitle: 'Validar entregas do lote 153 em paralelo',
      prompt: 'Validar as entregas do lote 153 enquanto a Home permanece limpa',
      fullPrompt: 'Validar as entregas do lote 153 enquanto a Home permanece limpa',
      tasks: parallelTasks
    })
  ]
  return {
    ...scenarioBase(
      'parallel-chat-running',
      'Home limpa + chat paralelo em execução',
      'Bot Validador-Entregas com Home limpa e chat paralelo executando em subcard session; a linha secundária é suprimida (zero duplicação) e o título do chat carrega data-chat-id para o clique direto abrir o chat.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [bot],
      items: []
    }),
    setup: {},
    expectedBotIds: ['bot-validador-entregas'],
    checks: [
      {
        id: 'clean-home-label-absent',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'clean-home-scope-absent',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-chart-scope',
        maxCount: 0
      },
      {
        id: 'clean-home-readout-zero',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-ctx-readout',
        count: 1,
        textIncludes: ['ctx 0 / 1M']
      },
      {
        id: 'running-chat-subcard-title',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .thread-chat-title',
        count: 1,
        textIncludes: ['Validar entregas do lote 153 em paralelo'],
        textNotIncludes: ['Abrir chat'],
        attrs: { 'data-chat-id': 'a1530003-0000-4000-8000-000000000002' }
      },
      {
        id: 'running-chat-subcard-active-blue',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session.is-chat-active.st-chat-active',
        count: 1,
        textIncludes: ['● ativo'],
        textNotIncludes: ['Executando']
      },
      {
        id: 'running-chat-subcard-no-green-st-work',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session.st-work',
        maxCount: 0
      },
      {
        id: 'running-chat-header-pill-single',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['● Novo chat ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'running-chat-no-scope-pill',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'running-chat-subcard-fallback-avatar',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .thread-chat-title .chat-origin-avatar-fallback',
        count: 1,
        textIncludes: ['💬']
      },
      {
        id: 'running-chat-subcard-open-button-absent',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .thread-chat-open, .bot-secondary-chat-open',
        maxCount: 0
      },
      {
        id: 'zero-duplication-with-secondary-row',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-secondary-chat-row',
        maxCount: 0
      },
      {
        id: 'clean-home-no-chart',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-chart-block',
        maxCount: 0
      },
      {
        id: 'running-chat-task-checklist',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .task-checklist-card',
        count: 1,
        textIncludes: ['Tarefas', '1/3', 'Validar entregas do lote 153 em paralelo'],
        attrs: { 'data-task-checklist-progress': '1/3' }
      },
      {
        id: 'running-chat-task-checklist-collapsed',
        scopeBot: 'bot-validador-entregas',
        selector: '.thread.session .task-checklist-card.is-collapsed .task-checklist-head[aria-expanded="false"]',
        count: 1
      },
      {
        id: 'home-collapse-toggle-clean-zero',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'home-expanded-clean-ring-zero',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-home-collapse-body .bot-ctx-ring-val',
        count: 1,
        textIncludes: ['0%']
      },
      {
        id: 'home-expanded-clean-miss-empty',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-miss-slot .miss-alert, .bot-clean-home',
        maxCount: 0
      },
      {
        id: 'parallel-card-no-clean-legacy-text',
        scopeBot: 'bot-validador-entregas',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      }
    ]
  }
}

function buildHomeActiveWithChart() {
  const homeId = 'a1530004-0000-4000-8000-000000000001'
  const endedChatId = 'a1530004-0000-4000-8000-000000000002'
  const chart = chartFields({
    homeChatId: homeId,
    nowMs: NOW_MS,
    total: 40,
    payload: 16,
    startContext: 92_000,
    endContext: 140_000,
    missRound: 33,
    stepMinutes: 4
  })
  const endedAtMs = daysAgo(2)
  const homeTasks = taskChecklist({
    source: 'todowrite',
    steps: [
      { title: 'Ler relatório do PR #44', status: 'done' },
      { title: 'Extrair dados dos bancos Orca', status: 'done' },
      { title: 'Enviar resposta ao Team lead-3D', status: 'done' },
      { title: 'Validar layout no tema claro', status: 'done' },
      { title: 'Atualizar Mapa Vivo do repositório', status: 'done' },
      { title: 'Reportar worker_done ao coordenador', status: 'done' }
    ]
  })
  const bot = createBot({
    id: 'bot-team-lead-3d',
    folder: 'team-lead-3d',
    name: 'Team lead-3D',
    roleLabel: 'Coordenação · Planejamento · Release',
    provider: ANTIGRAVITY,
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#6d28d9',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    homeTasks,
    ...chart,
    recentNonHomeChat: recentChat({
      chatId: endedChatId,
      title: 'Auditoria de release v1.3',
      atMs: endedAtMs,
      roundsCount: 6,
      contextPct: 18,
      modelLabel: ANTIGRAVITY.modelLabel
    }),
    lastActivityAtMs: NOW_MS
  })
  return {
    ...scenarioBase(
      'home-active-with-chart',
      'Home preenchida com gráfico expandido',
      'Bot Team lead-3D com Home (~14%, 40 rodadas, cache miss real na rodada #33), gráfico expandido com barras, cache hit, ↑/↻/↓ e legenda inline; chat encerrado antigo (○ Há 2d).',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [bot],
      items: []
    }),
    setup: { expandCharts: ['bot-team-lead-3d'] },
    expectedBotIds: ['bot-team-lead-3d'],
    checks: [
      {
        id: 'chart-scope-40-rounds',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-scope',
        count: 1,
        textIncludes: ['Home · 40 rodadas']
      },
      {
        id: 'chart-expanded-block',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-block',
        count: 1
      },
      {
        id: 'chart-has-16-bars',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-area .bot-bar-col',
        count: 16
      },
      {
        id: 'chart-miss-bar-round-33',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-bar-col[data-round="33"] .bot-seg-miss',
        count: 1
      },
      {
        id: 'miss-badge',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-miss-slot .miss-alert',
        count: 1,
        textIncludes: ['1× cache miss']
      },
      {
        id: 'cache-hit-pill',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-telemetry .cache-hit-pill',
        count: 1,
        textIncludes: ['cache hit']
      },
      {
        id: 'tokens-pill-arrows',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-telemetry .bot-tokens',
        count: 1,
        textIncludes: ['↑', '↻', '↓']
      },
      {
        id: 'inline-legend',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-chart-block .bots-legend.bots-legend-inline',
        count: 1,
        textIncludes: ['cache (reaproveitado)', 'novo', 'cache miss']
      },
      {
        id: 'context-ring-14pct',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-ctx-ring-val',
        count: 1,
        textIncludes: ['14%']
      },
      {
        id: 'context-readout',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-ctx-readout',
        count: 1,
        textIncludes: ['/ 1M']
      },
      {
        id: 'old-ended-chat-ago',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-row .bot-secondary-chat-state',
        count: 1,
        textIncludes: ['○ Há 2d']
      },
      {
        id: 'old-ended-chat-title',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-title',
        count: 1,
        textIncludes: ['Auditoria de release v1.3'],
        textNotIncludes: ['💬']
      },
      {
        id: 'old-ended-chat-fallback-avatar',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-link .chat-origin-avatar-fallback',
        count: 1,
        textIncludes: ['💬']
      },
      {
        id: 'old-ended-chat-link-no-sender',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-link',
        count: 1,
        attrNotIncludes: {
          title: 'Passado por',
          'aria-label': 'Passado por'
        }
      },
      {
        id: 'old-ended-chat-open-button-absent',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-secondary-chat-open, .thread-chat-open',
        maxCount: 0
      },
      {
        id: 'home-task-checklist-card',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-card[data-bot-card="bot-team-lead-3d"] .task-checklist-card[data-task-checklist-context="bot-home"]',
        count: 1,
        textIncludes: ['Tarefas', '6/6'],
        attrs: { 'data-task-checklist-progress': '6/6' }
      },
      {
        id: 'home-task-checklist-collapsed',
        scopeBot: 'bot-team-lead-3d',
        selector:
          '.bot-card[data-bot-card="bot-team-lead-3d"] .task-checklist-card.is-collapsed .task-checklist-head[aria-expanded="false"]',
        count: 1
      },
      {
        id: 'recent-collapse-toggle-home-tasks',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recente:', 'Auditoria de release v1.3', '2d', '6/6'],
        textNotIncludes: ['Home limpa']
      },
      {
        id: 'team-lead-card-no-clean-legacy-text',
        scopeBot: 'bot-team-lead-3d',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      }
    ]
  }
}

function buildNarrowVsWide() {
  const arquitetoHomeId = 'a1530005-0000-4000-8000-000000000001'
  const arquitetoEndedId = 'a1530005-0000-4000-8000-000000000002'
  const analistaHomeId = 'a1530005-0000-4000-8000-000000000003'
  const integradorHomeId = 'a1530005-0000-4000-8000-000000000004'
  const integradorChatId = 'a1530005-0000-4000-8000-000000000005'
  const arquitetoHomeTasks = taskChecklist({
    source: 'todowrite',
    steps: [
      { title: 'Revisar topologia de filas', status: 'done' },
      { title: 'Migrar filas para worker pool', status: 'done' },
      { title: 'Validar contrato da API v2', status: 'done' },
      { title: 'Rodar testes de carga no pool', status: 'done' },
      { title: 'Atualizar documentação de filas', status: 'done' },
      { title: 'Reportar entrega ao coordenador', status: 'done' }
    ]
  })
  const arquitetoWorkerTasks = taskChecklist({
    currentTitle: 'Migrar filas para worker pool',
    source: 'update_steps',
    steps: [
      { title: 'Mapear filas atuais do worker pool', status: 'done' },
      { title: 'Extrair métricas de vazão por fila', status: 'done' },
      { title: 'Ajustar contrato do pool de workers', status: 'done' },
      { title: 'Migrar filas para worker pool', status: 'in_progress' },
      { title: 'Rodar suíte de integração do worker pool', status: 'pending' },
      { title: 'Reportar evidências do PR #301', status: 'pending' }
    ]
  })
  const arquitetoItemTasks = taskChecklist({
    currentTitle: 'Rodar suíte de integração do worker pool',
    source: 'update_steps',
    steps: [
      { title: 'Mapear filas atuais do worker pool', status: 'done' },
      { title: 'Migrar filas para worker pool', status: 'in_progress' },
      { title: 'Rodar suíte de integração do worker pool', status: 'pending' },
      { title: 'Abrir PR e acompanhar checks', status: 'pending' }
    ]
  })

  const arquiteto = createBot({
    id: 'bot-arquiteto-cloud',
    folder: 'arquiteto-cloud',
    name: 'Arquiteto-Cloud',
    roleLabel: 'Arquitetura · Cloud',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 1,
    homeTasks: arquitetoHomeTasks,
    ...chartFields({
      homeChatId: arquitetoHomeId,
      nowMs: NOW_MS,
      total: 22,
      payload: 12,
      startContext: 180_000,
      endContext: 320_000,
      missRound: 16,
      stepMinutes: 5
    }),
    recentNonHomeChat: recentChat({
      chatId: arquitetoEndedId,
      title: 'Revisar topologia de filas',
      atMs: minutesAgo(40),
      roundsCount: 8,
      contextPct: 21
    }),
    lastActivityAtMs: NOW_MS
  })
  const arquitetoWorker = createWorker(arquiteto, {
    dispatchId: 'ctx_ui153_arquiteto_w1',
    startedAtMs: minutesAgo(15),
    lastOutputAtMs: secondsAgo(12),
    title: 'Migrar filas para worker pool',
    fullTitle: 'Migrar filas para worker pool',
    itemNumber: 301,
    itemTitle: 'Migrar filas para worker pool',
    workspaceLabel: 'infra-cloud',
    worktreeBranch: 'feat/worker-pool',
    workspaceId: 'ws-ui153-infra',
    toolName: 'bash',
    toolInput: 'npm test -- worker-pool',
    lastMessage: 'Pool de workers ajustado e testes rodando',
    fullLastMessage: 'Pool de workers ajustado e testes rodando',
    tasks: arquitetoWorkerTasks,
    rounds: workerRoundSeries({
      nowMs: NOW_MS,
      total: 4,
      payload: 4,
      startContext: 52_000,
      endContext: 96_000,
      stepMinutes: 3
    })
  })
  arquiteto.activeWorkers = [arquitetoWorker]

  const analista = createBot({
    id: 'bot-analista-qa',
    folder: 'analista-qa',
    name: 'Analista-QA',
    roleLabel: 'QA · Regressão',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'idle',
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(hoursAgo(1)),
    chatUsageId: analistaHomeId,
    telemetryChat: homeChatRef(analistaHomeId, hoursAgo(1)),
    latestChat: homeChatRef(analistaHomeId, hoursAgo(1)),
    lastActivityAtMs: hoursAgo(1)
  })

  const integrador = createBot({
    id: 'bot-integrador-api',
    folder: 'integrador-api',
    name: 'Integrador-API',
    roleLabel: 'Integrações · API',
    avatarSrc: 'assets/bot-mascots/F1.svg',
    accentHex: '#ea580c',
    liveState: 'working',
    activeChatsCount: 2,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(25)),
    chatUsageId: integradorHomeId,
    telemetryChat: homeChatRef(integradorHomeId, minutesAgo(25)),
    latestChat: homeChatRef(integradorHomeId, minutesAgo(25)),
    recentNonHomeChat: recentChat({
      chatId: integradorChatId,
      title: 'Validar contrato da API v2',
      atMs: secondsAgo(10),
      roundsCount: 2,
      contextPct: 6,
      isRunning: true
    }),
    lastActivityAtMs: secondsAgo(10)
  })
  integrador.activeWorkers = [
    createSessionWorker(integrador, {
      chatId: integradorChatId,
      state: 'working',
      startedAtMs: minutesAgo(6),
      lastOutputAtMs: secondsAgo(10),
      title: 'Arquiteto-Cloud: Validar contrato da API v2',
      fullTitle: 'Arquiteto-Cloud: Validar contrato da API v2',
      prompt: 'Validar o contrato da API v2 em paralelo',
      fullPrompt: 'Validar o contrato da API v2 em paralelo'
    })
  ]

  const remoteStudio = createBot({
    id: 'bot-remote-studio',
    folder: 'remote-studio',
    name: 'Estúdio-Remoto',
    roleLabel: 'Mídia · Render',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#7c3aed',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    hostId: 'runtime:remote-studio',
    hostKind: 'ssh',
    hostDetail: 'remote-studio',
    hostEnvironment: 'remote-studio',
    lastActivityAtMs: NOW_MS
  })
  remoteStudio.activeWorkers = [
    createWorker(remoteStudio, {
      dispatchId: 'ctx_ui157_remote_studio_w1',
      startedAtMs: minutesAgo(12),
      lastOutputAtMs: secondsAgo(15),
      host: 'SSH',
      hostId: 'runtime:remote-studio',
      hostKind: 'ssh',
      hostDetail: 'remote-studio',
      state: 'working',
      title: 'Renderizar cenas do estúdio',
      fullTitle: 'Renderizar cenas do estúdio',
      workspaceLabel: 'remote-studio-render'
    })
  ]

  const euRunner = createBot({
    id: 'bot-eu-runner',
    folder: 'eu-runner',
    name: 'Runner-EU',
    roleLabel: 'Builds · Runner',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'idle',
    hostId: 'runtime:eu-runner-long-environment-name',
    hostKind: 'ssh',
    hostDetail: 'eu-runner-long-environment-name',
    hostEnvironment: 'eu-runner-long-environment-name',
    chatRounds: cleanHomeSeries(hoursAgo(3)),
    chatUsageId: 'a1570001-0000-4000-8000-000000000001',
    telemetryChat: homeChatRef('a1570001-0000-4000-8000-000000000001', hoursAgo(3)),
    latestChat: homeChatRef('a1570001-0000-4000-8000-000000000001', hoursAgo(3)),
    lastActivityAtMs: hoursAgo(3)
  })

  const fallbackSsh = createBot({
    id: 'bot-fallback-ssh',
    folder: 'fallback-ssh',
    name: 'Bot Remoto Genérico',
    roleLabel: 'Apoio · Remoto',
    avatarSrc: 'assets/bot-mascots/F1.svg',
    accentHex: '#b45309',
    liveState: 'idle',
    hostKind: 'ssh',
    chatRounds: cleanHomeSeries(hoursAgo(4)),
    chatUsageId: 'a1570001-0000-4000-8000-000000000002',
    telemetryChat: homeChatRef('a1570001-0000-4000-8000-000000000002', hoursAgo(4)),
    latestChat: homeChatRef('a1570001-0000-4000-8000-000000000002', hoursAgo(4)),
    lastActivityAtMs: hoursAgo(4)
  })

  const item = createItem({
    number: 301,
    title: 'Migrar filas para worker pool',
    bot: arquiteto,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 72,
    nextStepLabel: 'Rodar suíte de integração do worker pool',
    linkedDispatches: ['ctx_ui153_arquiteto_w1'],
    createdAtMs: minutesAgo(50),
    updatedAtMs: minutesAgo(2),
    prNumber: 301,
    prChecks: 'passed',
    tasks: arquitetoItemTasks
  })

  return {
    ...scenarioBase(
      'narrow-vs-wide',
      'Largura larga (920px) com múltiplos bots',
      'Render em 920px com bot ativo (worker + gráfico + chat encerrado), bot limpo compacto e bot com chat paralelo rodando; narrowWidth=420 e wideWidth=920 ficam expostos para o Estágio 2 auditar overflow/colisão nas duas larguras.',
      WIDE_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [arquiteto, analista, integrador, remoteStudio, euRunner, fallbackSsh],
      items: [item]
    }),
    setup: { expandCharts: ['bot-arquiteto-cloud'] },
    geometryViewports: [420, 560, 920],
    expectedBotIds: [
      'bot-arquiteto-cloud',
      'bot-analista-qa',
      'bot-integrador-api',
      'bot-remote-studio',
      'bot-eu-runner',
      'bot-fallback-ssh'
    ],
    checks: [
      {
        id: 'wide-bot-count',
        selector: '.bots-grid .bot-card[data-bot-card]',
        count: 6
      },
      {
        id: 'host-filter-divider',
        selector: '.bots-toolbar .bots-toolbar-divider',
        count: 1
      },
      {
        id: 'host-filter-control',
        selector: '.bots-toolbar .bots-host-filter .bots-host-btn',
        count: 5,
        textIncludes: ['Todos (6)', 'Local (3)', 'remote-studio (1)', 'SSH (3)']
      },
      {
        id: 'host-filter-local-icon',
        selector: '.bots-toolbar .bots-host-filter [data-host-filter="local"]',
        count: 1,
        textIncludes: ['🖥 Local (3)']
      },
      {
        id: 'host-filter-env-options',
        selector: '.bots-toolbar .bots-host-filter [data-host-filter^="env:"]',
        count: 2,
        textIncludes: ['remote-studio (1)', 'eu-runner-long-environment-name (1)']
      },
      {
        id: 'host-filter-fallback-ssh',
        selector: '.bots-toolbar .bots-host-filter [data-host-filter="ssh"]',
        count: 1,
        textIncludes: ['🌐 SSH (3)']
      },
      {
        id: 'remote-bot-host-badge',
        scopeBot: 'bot-remote-studio',
        selector: '.host-meta.ssh .host-meta-name',
        count: 1,
        textIncludes: ['remote-studio']
      },
      {
        id: 'fallback-ssh-host-badge',
        scopeBot: 'bot-fallback-ssh',
        selector: '.host-meta.ssh .host-meta-name',
        count: 1,
        textIncludes: ['SSH']
      },
      {
        id: 'arquiteto-worker-subcard',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .thread-legend',
        count: 1,
        textIncludes: ['⚡ WORKER #1', 'feat/worker-pool'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'arquiteto-chart-expanded',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-chart-block .bot-bar-col',
        minCount: 1
      },
      {
        id: 'arquiteto-chart-scope',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-chart-scope',
        count: 1,
        textIncludes: ['Home · 22 rodadas']
      },
      {
        id: 'arquiteto-ended-chat',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-secondary-chat-row .bot-secondary-chat-state',
        count: 1,
        textIncludes: ['○ Há 40m']
      },
      {
        id: 'arquiteto-ended-chat-fallback-avatar',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-secondary-chat-link .chat-origin-avatar-fallback',
        count: 1,
        textIncludes: ['💬']
      },
      {
        id: 'arquiteto-worker-static-controls',
        scopeBot: 'bot-arquiteto-cloud',
        selector:
          '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .worker-icon-btn, .thread[data-thread-key="ctx_ui153_arquiteto_w1"] button.thread-worker-name, .thread[data-thread-key="ctx_ui153_arquiteto_w1"] .worker-icon[data-open-workspace], .thread[data-thread-key="ctx_ui153_arquiteto_w1"] .thread-worker-name[data-open-workspace]',
        maxCount: 0
      },
      {
        id: 'analista-compact',
        scopeBot: 'bot-analista-qa',
        selector: '[data-idle-compact="1"]',
        count: 1
      },
      {
        id: 'integrador-running-chat',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session .thread-chat-title',
        count: 1,
        textIncludes: ['Validar contrato da API v2'],
        textNotIncludes: ['Arquiteto-Cloud:', '💬'],
        attrIncludes: {
          title: 'Passado por Arquiteto-Cloud',
          'aria-label': 'Passado por Arquiteto-Cloud'
        },
        attrs: { 'data-chat-id': 'a1530005-0000-4000-8000-000000000005' }
      },
      {
        id: 'integrador-running-chat-avatar',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session .thread-chat-title .chat-origin-avatar',
        count: 1,
        attrs: { 'data-chat-origin-bot': 'bot-arquiteto-cloud' }
      },
      {
        id: 'integrador-running-chat-avatar-src',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session .thread-chat-title .chat-origin-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'integrador-no-duplicate-row',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-secondary-chat-row',
        maxCount: 0
      },
      {
        id: 'no-redundant-open-buttons-wide',
        selector: '.thread-chat-open, .bot-secondary-chat-open',
        maxCount: 0
      },
      {
        id: 'arquiteto-worker-task-checklist',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"] .task-checklist-card',
        count: 1,
        textIncludes: ['Tarefas', '3/6', 'Migrar filas para worker pool'],
        attrs: { 'data-task-checklist-progress': '3/6' }
      },
      {
        id: 'arquiteto-home-task-checklist',
        scopeBot: 'bot-arquiteto-cloud',
        selector:
          '.bot-card[data-bot-card="bot-arquiteto-cloud"] .task-checklist-card[data-task-checklist-context="bot-home"]',
        count: 1,
        textIncludes: ['Tarefas', '6/6'],
        attrs: { 'data-task-checklist-progress': '6/6' }
      },
      {
        id: 'arquiteto-home-collapse-toggle',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '32%', '320,0k / 1M', '22 rodadas'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'arquiteto-recent-collapse-toggle',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recente:', 'Revisar topologia de filas', '40m', '6/6'],
        textNotIncludes: ['Home limpa']
      },
      {
        id: 'arquiteto-worker-sub-line',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.thread[data-thread-key="ctx_ui153_arquiteto_w1"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Migrar filas para worker pool', '● rodando'],
        textNotIncludes: ['Executando']
      },
      {
        id: 'arquiteto-worker-no-duplicate-sub-line',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'arquiteto-worker-no-green-st-work',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'arquiteto-header-pill-single',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'arquiteto-no-scope-pill',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'integrador-running-chat-blue',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session.is-chat-active.st-chat-active',
        count: 1,
        textIncludes: ['● ativo'],
        textNotIncludes: ['Executando']
      },
      {
        id: 'integrador-running-chat-no-green',
        scopeBot: 'bot-integrador-api',
        selector: '.thread.session.st-work',
        maxCount: 0
      },
      {
        id: 'integrador-header-pill-single',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['● Novo chat ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'integrador-no-scope-pill',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'arquiteto-card-no-clean-legacy-text',
        scopeBot: 'bot-arquiteto-cloud',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'integrador-home-collapse-toggle',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'integrador-card-no-clean-legacy-text',
        scopeBot: 'bot-integrador-api',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      }
    ]
  }
}

function buildLightThemeAndEn() {
  const releaseHomeId = 'a1530006-0000-4000-8000-000000000001'
  const releaseEndedId = 'a1530006-0000-4000-8000-000000000002'
  const platformHomeId = 'a1530006-0000-4000-8000-000000000003'
  const platformEndedId = 'a1530006-0000-4000-8000-000000000004'
  const validatorHomeId = 'a1530006-0000-4000-8000-000000000005'
  const validatorChatId = 'a1530006-0000-4000-8000-000000000006'
  const endedChatTasks = taskChecklist({
    currentTitle: 'Collect post-release telemetry',
    done: 2,
    total: 5,
    truncated: true,
    source: 'update_steps',
    steps: [
      { title: 'Confirm release notes', status: 'done' },
      { title: 'Archive deploy logs', status: 'done' },
      { title: 'Collect post-release telemetry', status: 'in_progress' },
      { title: 'Notify support channel', status: 'skipped' }
    ]
  })
  const platformWorkerTasks = taskChecklist({
    currentTitle: 'Run UI audit harness checks',
    source: 'update_steps',
    steps: [
      { title: 'Read CODEBASE_MAP and Stage 1 report', status: 'done' },
      { title: 'Build browser-safe task checklist view', status: 'done' },
      { title: 'Integrate collapsed cards in BOTS DO TIME', status: 'done' },
      { title: 'Run UI audit harness checks', status: 'in_progress' },
      { title: 'Validate payload below 256 KiB budget', status: 'pending' },
      { title: 'Commit Stage 2 and report worker_done', status: 'pending' }
    ]
  })
  const platformHomeTasks = taskChecklist({
    source: 'todowrite',
    steps: [
      { title: 'Read release checklist', status: 'done' },
      { title: 'Review retry telemetry', status: 'done' },
      { title: 'Run regression suite', status: 'done' },
      { title: 'Update release notes', status: 'done' },
      { title: 'Archive evidence bundle', status: 'done' },
      { title: 'Report completion to coordinator', status: 'done' }
    ]
  })
  const validatorChatTasks = taskChecklist({
    currentTitle: 'Validate release candidate 1.4',
    source: 'todowrite',
    steps: [
      { title: 'Open release candidate 1.4 pipeline', status: 'done' },
      { title: 'Validate release candidate 1.4', status: 'in_progress' },
      { title: 'Summarize validation gaps', status: 'pending' }
    ]
  })
  const platformItemTasks = taskChecklist({
    currentTitle: 'Verify retry budget under load',
    source: 'update_steps',
    steps: [
      { title: 'Implement retry budget guard', status: 'done' },
      { title: 'Run unit tests for retry policy', status: 'done' },
      { title: 'Verify retry budget under load', status: 'in_progress' },
      { title: 'Publish residual risk notes', status: 'pending' },
      { title: 'Report results to coordinator', status: 'pending' }
    ]
  })

  const releaseCaptain = createBot({
    id: 'bot-release-captain',
    folder: 'release-captain',
    name: 'Release Captain',
    roleLabel: 'Release · Coordination',
    avatarSrc: 'assets/bot-mascots/R3.svg',
    accentHex: '#7c3aed',
    liveState: 'idle',
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(20)),
    chatUsageId: releaseHomeId,
    telemetryChat: homeChatRef(releaseHomeId, minutesAgo(20)),
    latestChat: homeChatRef(releaseHomeId, minutesAgo(20)),
    recentNonHomeChat: recentChat({
      chatId: releaseEndedId,
      title: 'Platform Dev: Post-release checklist follow-up',
      atMs: minutesAgo(10),
      roundsCount: 3,
      contextPct: 5,
      tasks: endedChatTasks
    }),
    lastActivityAtMs: minutesAgo(10)
  })

  const platformDev = createBot({
    id: 'bot-platform-dev',
    folder: 'platform-dev',
    name: 'Platform Dev',
    roleLabel: 'Platform · Telemetry',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 1,
    homeTasks: platformHomeTasks,
    ...chartFields({
      homeChatId: platformHomeId,
      nowMs: NOW_MS,
      total: 14,
      payload: 14,
      startContext: 120_000,
      endContext: 240_000,
      missRound: 9,
      stepMinutes: 4
    }),
    recentNonHomeChat: recentChat({
      chatId: platformEndedId,
      title: 'Nightly regression triage',
      atMs: hoursAgo(1),
      roundsCount: 6,
      contextPct: 14
    }),
    lastActivityAtMs: NOW_MS
  })
  platformDev.activeWorkers = [
    createWorker(platformDev, {
      dispatchId: 'ctx_ui153_platform_w1',
      startedAtMs: minutesAgo(7),
      lastOutputAtMs: secondsAgo(8),
      title: 'Harden telemetry pipeline retries',
      fullTitle: 'Harden telemetry pipeline retries',
      itemNumber: 401,
      itemTitle: 'Harden telemetry pipeline retries',
      workspaceLabel: 'telemetry-core',
      worktreeBranch: 'feat/retry-budget',
      workspaceId: 'ws-ui153-telemetry',
      toolName: 'edit_file',
      toolInput: 'src/retry.ts',
      lastMessage: 'Retry budget implemented and unit tests green',
      fullLastMessage: 'Retry budget implemented and unit tests green',
      tasks: platformWorkerTasks,
      rounds: workerRoundSeries({
        nowMs: NOW_MS,
        total: 4,
        payload: 4,
        startContext: 44_000,
        endContext: 88_000,
        stepMinutes: 2
      })
    })
  ]

  const deliveryValidator = createBot({
    id: 'bot-delivery-validator',
    folder: 'delivery-validator',
    name: 'Delivery Validator',
    roleLabel: 'QA · Delivery Validation',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 2,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(15)),
    chatUsageId: validatorHomeId,
    telemetryChat: homeChatRef(validatorHomeId, minutesAgo(15)),
    latestChat: homeChatRef(validatorHomeId, minutesAgo(15)),
    recentNonHomeChat: recentChat({
      chatId: validatorChatId,
      title: 'Validate release candidate 1.4',
      atMs: secondsAgo(5),
      roundsCount: 2,
      contextPct: 8,
      isRunning: true
    }),
    lastActivityAtMs: secondsAgo(5)
  })
  deliveryValidator.activeWorkers = [
    createSessionWorker(deliveryValidator, {
      chatId: validatorChatId,
      state: 'working',
      startedAtMs: minutesAgo(5),
      lastOutputAtMs: secondsAgo(5),
      title: 'Validate release candidate 1.4',
      fullTitle: 'Validate release candidate 1.4',
      prompt: 'Validate the release candidate 1.4 checklist',
      fullPrompt: 'Validate the release candidate 1.4 checklist',
      tasks: validatorChatTasks
    })
  ]

  const item = createItem({
    number: 401,
    title: 'Harden telemetry pipeline retries',
    bot: platformDev,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 60,
    nextStepLabel: 'Verify retry budget under load',
    linkedDispatches: ['ctx_ui153_platform_w1'],
    createdAtMs: minutesAgo(25),
    updatedAtMs: minutesAgo(1),
    prNumber: 401,
    prChecks: 'pending',
    tasks: platformItemTasks
  })

  return {
    ...scenarioBase(
      'light-theme-and-en',
      'Tema claro + idioma inglês (en)',
      'Tema claro (color-scheme: light e tokens --orca-* claros) com language=en cobrindo Home limpa, worker ativo, chat paralelo rodando, chat encerrado e gráfico; o Estágio 2 usa este cenário para contraste e vazamento de strings PT.',
      NARROW_WIDTH,
      'light',
      'en'
    ),
    snapshot: createSnapshot({
      language: 'en',
      bots: [releaseCaptain, platformDev, deliveryValidator],
      items: [item]
    }),
    setup: { expandCharts: ['bot-platform-dev'] },
    expectedBotIds: ['bot-release-captain', 'bot-platform-dev', 'bot-delivery-validator'],
    checks: [
      {
        id: 'release-clean-home-en-absent',
        scopeBot: 'bot-release-captain',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'release-clean-footer-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-row-foot',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'release-ended-chat-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-row .bot-secondary-chat-state',
        count: 1,
        textIncludes: ['10m ago'],
        textNotIncludes: ['Há']
      },
      {
        id: 'release-ended-chat-sent-by-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-link',
        count: 1,
        attrIncludes: {
          title: 'Sent by Platform Dev',
          'aria-label': 'Sent by Platform Dev'
        },
        attrNotIncludes: {
          title: 'Passado por',
          'aria-label': 'Passado por'
        }
      },
      {
        id: 'release-ended-chat-sender-avatar-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-link .chat-origin-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'release-ended-chat-clean-title-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-secondary-chat-link .bot-secondary-chat-title',
        count: 1,
        textIncludes: ['Post-release checklist follow-up'],
        textNotIncludes: ['Platform Dev:', '💬']
      },
      {
        id: 'platform-chart-scope-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-chart-scope',
        count: 1,
        textIncludes: ['Home · 14 rounds'],
        textNotIncludes: ['rodadas']
      },
      {
        id: 'platform-chart-block',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-chart-block',
        count: 1
      },
      {
        id: 'platform-chart-bars',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-chart-area .bot-bar-col',
        count: 14
      },
      {
        id: 'platform-chart-miss-badge',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-home-collapse-miss .miss-alert',
        count: 1,
        textIncludes: ['1× cache miss']
      },
      {
        id: 'platform-chart-miss-suppressed-header',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-miss-slot .miss-alert',
        maxCount: 0
      },
      {
        id: 'platform-home-collapse-toggle-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (idle)', '24%', '240.0k / 1M', '14 rounds'],
        textNotIncludes: ['ociosa', 'rodadas', 'Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'platform-recent-collapse-toggle-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recent:', 'Nightly regression triage', '1h ago', '6/6'],
        textNotIncludes: ['Recente', 'Há', 'Home limpa']
      },
      {
        id: 'platform-card-no-clean-legacy-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear', 'Tarefas']
      },
      {
        id: 'platform-cache-hit',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-chart-telemetry .cache-hit-pill',
        count: 1,
        textIncludes: ['cache hit']
      },
      {
        id: 'platform-inline-legend-present',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-chart-block .bots-legend.bots-legend-inline',
        count: 1
      },
      {
        id: 'platform-worker-subcard',
        scopeBot: 'bot-platform-dev',
        selector: '.thread[data-thread-key="ctx_ui153_platform_w1"] .thread-legend',
        count: 1,
        textIncludes: ['⚡ WORKER #1', 'feat/retry-budget'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'platform-ended-chat-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-secondary-chat-row .bot-secondary-chat-state',
        count: 1,
        textIncludes: ['1h ago'],
        textNotIncludes: ['Há']
      },
      {
        id: 'platform-ended-chat-no-sender-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-secondary-chat-link',
        count: 1,
        attrIncludes: {
          title: 'Open chat of Platform Dev',
          'aria-label': 'Open chat of Platform Dev'
        },
        attrNotIncludes: {
          title: 'Passado por',
          'aria-label': 'Sent by'
        }
      },
      {
        id: 'platform-ended-chat-fallback-avatar-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-secondary-chat-link .chat-origin-avatar-fallback',
        count: 1,
        textIncludes: ['💬']
      },
      {
        id: 'platform-worker-static-controls',
        scopeBot: 'bot-platform-dev',
        selector:
          '.thread[data-thread-key="ctx_ui153_platform_w1"] .worker-icon-btn, .thread[data-thread-key="ctx_ui153_platform_w1"] button.thread-worker-name, .thread[data-thread-key="ctx_ui153_platform_w1"] .worker-icon[data-open-workspace], .thread[data-thread-key="ctx_ui153_platform_w1"] .thread-worker-name[data-open-workspace]',
        maxCount: 0
      },
      {
        id: 'no-redundant-open-buttons-en',
        selector: '.thread-chat-open, .bot-secondary-chat-open',
        maxCount: 0
      },
      {
        id: 'validator-clean-home-en-absent',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'validator-clean-footer-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-row-foot',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'validator-running-chat',
        scopeBot: 'bot-delivery-validator',
        selector: '.thread.session .thread-chat-title',
        count: 1,
        textIncludes: ['Validate release candidate 1.4'],
        attrs: { 'data-chat-id': 'a1530006-0000-4000-8000-000000000006' }
      },
      {
        id: 'validator-no-duplicate-row',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-secondary-chat-row',
        maxCount: 0
      },
      {
        id: 'theme-light-bot-count',
        selector: '.bots-grid .bot-card[data-bot-card]',
        count: 3
      },
      {
        id: 'platform-worker-task-checklist-en',
        scopeBot: 'bot-platform-dev',
        selector: '.thread[data-thread-key="ctx_ui153_platform_w1"] .task-checklist-card',
        count: 1,
        textIncludes: ['Tasks', '3/6', 'Run UI audit harness checks'],
        textNotIncludes: ['Tarefas', 'etapas'],
        attrs: {
          'data-task-checklist-progress': '3/6',
          'data-task-checklist-context': 'worker'
        }
      },
      {
        id: 'platform-home-task-checklist-en',
        scopeBot: 'bot-platform-dev',
        selector:
          '.bot-card[data-bot-card="bot-platform-dev"] .task-checklist-card[data-task-checklist-context="bot-home"]',
        count: 1,
        textIncludes: ['Tasks', '6/6'],
        textNotIncludes: ['Tarefas'],
        attrs: { 'data-task-checklist-progress': '6/6' }
      },
      {
        id: 'validator-running-chat-task-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-card[data-bot-card="bot-delivery-validator"] .thread.session .task-checklist-card',
        count: 1,
        textIncludes: ['Tasks', '1/3', 'Validate release candidate 1.4'],
        textNotIncludes: ['Tarefas'],
        attrs: { 'data-task-checklist-progress': '1/3' }
      },
      {
        id: 'release-ended-chat-task-en',
        scopeBot: 'bot-release-captain',
        selector:
          '.bot-card[data-bot-card="bot-release-captain"] .task-checklist-card[data-task-checklist-context="bot-chat"]',
        count: 1,
        textIncludes: ['Tasks', '2/5', 'Collect post-release telemetry', '+1 more steps'],
        textNotIncludes: ['Tarefas', 'etapas'],
        attrs: { 'data-task-checklist-progress': '2/5' }
      },
      {
        id: 'release-recent-collapse-toggle-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recent:', 'Post-release checklist follow-up', '10m ago'],
        textNotIncludes: ['Recente', 'Há', 'Home limpa']
      },
      {
        id: 'release-card-no-clean-legacy-en',
        scopeBot: 'bot-release-captain',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'platform-worker-active-green',
        scopeBot: 'bot-platform-dev',
        selector: '.thread[data-thread-key="ctx_ui153_platform_w1"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER', 'Harden telemetry pipeline retries', '● running'],
        textNotIncludes: ['Executando', 'Working', 'rodando']
      },
      {
        id: 'platform-worker-no-duplicate-sub-line',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'platform-worker-no-legacy-st-work',
        scopeBot: 'bot-platform-dev',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'platform-header-pill-single-en',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 active worker'],
        textNotIncludes: ['active now', 'worker ativo']
      },
      {
        id: 'platform-no-scope-pill',
        scopeBot: 'bot-platform-dev',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'validator-running-chat-blue',
        scopeBot: 'bot-delivery-validator',
        selector: '.thread.session.is-chat-active.st-chat-active',
        count: 1,
        textIncludes: ['● active'],
        textNotIncludes: ['Executando', 'Working', 'rodando']
      },
      {
        id: 'validator-running-chat-no-legacy-st-work',
        scopeBot: 'bot-delivery-validator',
        selector: '.thread.session.st-work',
        maxCount: 0
      },
      {
        id: 'validator-header-pill-single-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['● Task chat active'],
        textNotIncludes: ['active now', 'chat paralelo']
      },
      {
        id: 'validator-no-scope-pill',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'validator-home-collapse-toggle-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (idle)', '0%', '0 / 1M'],
        textNotIncludes: ['ociosa', 'Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'validator-card-no-clean-legacy-en',
        scopeBot: 'bot-delivery-validator',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      }
    ]
  }
}

function buildDrawerItemInsights() {
  const homeId = 'a1430000-0000-4000-8000-000000000001'
  const itemTitle = 'Drawer com insights de workers, triagem, skills e tempo'
  const dispatchW1 = 'ctx_ui143_orca_insights_w1'
  const dispatchW2 = 'ctx_ui143_orca_insights_w2'
  const dispatchW3 = 'ctx_ui143_orca_insights_w3'
  const handoffChatId = 'a1610000-0000-4000-8000-000000000001'
  const handoffHomeId = 'a1610000-0000-4000-8000-000000000002'
  const workerStartedW1 = minutesAgo(50)
  const workerCompletedW1 = minutesAgo(36)
  const workerStartedW2 = minutesAgo(35)
  const workerCompletedW2 = minutesAgo(13)
  const workerStartedW3 = minutesAgo(12)
  const itemTasks = taskChecklist({
    currentTitle: 'Fechar UI Audit 420/560/920px',
    source: 'update_steps',
    steps: [
      { title: 'Implementar leitor read-only e RPC action:item-insights', status: 'done' },
      { title: 'Fechar UI Audit 420/560/920px', status: 'in_progress' }
    ]
  })
  const bot = createBot({
    id: 'bot-orca-insights',
    folder: 'orca-insights',
    name: 'Orca-Insights',
    roleLabel: 'Dev · Insights do Drawer',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#0284c7',
    liveState: 'idle',
    openItemsCount: 1,
    chatRounds: cleanHomeSeries(minutesAgo(20)),
    chatUsageId: homeId,
    telemetryChat: homeChatRef(homeId, minutesAgo(20)),
    latestChat: homeChatRef(homeId, minutesAgo(20)),
    lastActivityAtMs: minutesAgo(1)
  })
  const handoffBot = createBot({
    id: 'bot-orca-dev',
    folder: 'orca-dev',
    name: 'Orca-Dev',
    roleLabel: 'Dev · Implementação do Drawer',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(18)),
    chatUsageId: handoffHomeId,
    telemetryChat: homeChatRef(handoffHomeId, minutesAgo(18)),
    latestChat: homeChatRef(handoffHomeId, minutesAgo(18)),
    lastActivityAtMs: minutesAgo(1)
  })
  const item = createItem({
    number: 143,
    title: itemTitle,
    bot,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 62,
    nextStepLabel: 'Validar Drawer em 420/560/920px no harness',
    linkedDispatches: [dispatchW1, dispatchW2, dispatchW3],
    createdAtMs: minutesAgo(52),
    updatedAtMs: minutesAgo(2),
    prNumber: 143,
    prChecks: 'pending',
    tasks: itemTasks
  })
  item.handoffTargetName = 'Orca-Dev'
  item.handoffTargetBotId = 'bot-orca-dev'
  item.assigneeBotName = 'Orca-Dev'
  item.doneMeans =
    'Drawer validado em 420/560/920px; Sem overflow ou colisão geométrica; PR consolidado aberto com checklist marcado'
  item.fullDoneMeans = item.doneMeans
  item.usage = {
    tokens: {
      input: 590_000,
      output: 12_000,
      cacheRead: 17_900_000,
      cacheWrite: 0,
      reasoning: 0
    },
    tokensPartial: false,
    timeStatus: 'running',
    createdAtMs: minutesAgo(52),
    dispatches: {
      [dispatchW2]: {
        dispatchedAtMs: workerStartedW2,
        completedAtMs: workerStartedW2 + 1_345_000,
        timingStatus: 'completed',
        workerState: 'succeeded',
        model: 'deepseek-v4.1-flash',
        tokens: {
          input: 120_000,
          output: 8_000,
          cacheRead: 1_052_000,
          cacheWrite: 0,
          reasoning: 0
        },
        rounds: {
          rounds: [
            {
              atMs: workerCompletedW2,
              input: 12_000,
              cacheRead: 330_000,
              cacheWrite: 0,
              context: 342_000,
              output: 1_500
            }
          ],
          total: 1,
          medianContext: 342_000,
          peakContext: 342_000,
          peakRound: 1,
          lastContext: 342_000
        },
        modelContextLimit: DEFAULT_CONTEXT_LIMIT
      }
    }
  }
  const workers = [
    {
      dispatchId: dispatchW1,
      taskId: 'task-ui143-w1',
      ordinal: 1,
      workerLabel: 'Worker #1',
      stageLabel: 'Estágio 1 · Leitor read-only',
      cleanTitle: 'Ler bancos Orca e expor RPC sob demanda',
      title: 'Ler bancos Orca e expor RPC sob demanda',
      model: 'deepseek-v4.1-flash',
      effort: 'HIGH',
      status: 'succeeded',
      startedAtMs: workerStartedW1,
      completedAtMs: workerCompletedW1,
      durationMs: 872_000,
      peakContextTokens: 128_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: false,
      tokensTotal: 420_000,
      source: 'item-link'
    },
    {
      dispatchId: dispatchW2,
      taskId: 'task-ui143-w2',
      ordinal: 2,
      workerLabel: 'Worker #2',
      stageLabel: 'Estágio 2 · Render no Drawer',
      cleanTitle: 'Renderizar os 4 blocos de insights',
      title: 'Renderizar os 4 blocos de insights',
      model: 'deepseek-v4.1-flash',
      effort: 'MAX',
      status: 'succeeded',
      startedAtMs: workerStartedW2,
      completedAtMs: workerCompletedW2,
      durationMs: 1_345_000,
      peakContextTokens: 342_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: true,
      tokensTotal: 1_180_000,
      source: 'delegation'
    },
    {
      dispatchId: dispatchW3,
      taskId: 'task-ui143-w3',
      ordinal: 3,
      workerLabel: 'Worker #3',
      stageLabel: 'Estágio 3 · UI Audit Harness',
      cleanTitle: 'Auditar Drawer em 420/560/920px',
      title: 'Auditar Drawer em 420/560/920px',
      model: 'deepseek-v4.1-flash',
      effort: 'HIGH',
      status: 'working',
      inProgress: true,
      startedAtMs: workerStartedW3,
      durationMs: 665_000,
      peakContextTokens: 64_000,
      contextLimit: DEFAULT_CONTEXT_LIMIT,
      contextAlert: false,
      tokensTotal: 96_000,
      source: 'delegation'
    }
  ]
  const itemInsights = {
    itemNumber: 143,
    found: true,
    generatedAtMs: NOW_MS,
    ownerBotId: 'bot-orca-insights',
    ownerBotName: 'Orca-Insights',
    flow: {
      ownerBotId: 'bot-orca-insights',
      ownerBotName: 'Orca-Insights',
      executorBotId: 'bot-orca-dev',
      executorBotName: 'Orca-Dev',
      hasHandoff: true
    },
    handoffs: [
      {
        id: 'handoff-ui143',
        sessionId: handoffChatId,
        chatId: handoffChatId,
        messageId: 'msg_ui143_handoff',
        handoffMessageId: 'msg_ui143_handoff',
        subject: 'Delegar UI Audit do Drawer',
        targetBotId: 'bot-orca-dev',
        targetBotName: 'Orca-Dev',
        targetBotFolder: 'orca-dev',
        botId: 'bot-orca-dev',
        workspaceId: 'ws-ui143-handoff',
        workerDispatchIds: [dispatchW2, dispatchW3],
        workers: [workers[1], workers[2]]
      }
    ],
    workers: {
      total: 3,
      highContextCount: 1,
      items: workers
    },
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 3,
      detectedWorkersCount: 3,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    },
    skills: {
      prescribed: [
        { name: 'clean-code', path: 'skills/clean-code/SKILL.md', source: 'manifesto' },
        { name: 'verify-changes', path: 'skills/verify-changes/SKILL.md', source: 'manifesto' },
        { name: 'design-review', path: 'skills/design-review/SKILL.md', source: 'task-spec' }
      ],
      read: [
        {
          sessionId: 'a1430001-0000-4000-8000-000000000001',
          dispatchId: dispatchW1,
          name: 'clean-code',
          path: 'skills/clean-code/SKILL.md',
          readAtMs: minutesAgo(48),
          outputBytes: 18_432,
          truncated50k: false,
          partial: false,
          sourceTool: 'read'
        },
        {
          sessionId: 'a1430001-0000-4000-8000-000000000002',
          dispatchId: dispatchW2,
          name: 'verify-changes',
          path: 'skills/verify-changes/SKILL.md',
          readAtMs: minutesAgo(30),
          outputBytes: 61_440,
          truncated50k: true,
          partial: false,
          sourceTool: 'skill'
        },
        {
          sessionId: 'a1430001-0000-4000-8000-000000000003',
          dispatchId: dispatchW2,
          name: 'extra-docs',
          path: 'docs/checklist-revisao.md',
          readAtMs: minutesAgo(26),
          outputBytes: 28_672,
          truncated50k: false,
          partial: true,
          sourceTool: 'read'
        }
      ],
      comparison: [
        {
          name: 'clean-code',
          status: 'read',
          prescribedBy: ['manifesto'],
          readCount: 2,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 18_432,
          sourceTools: ['read']
        },
        {
          name: 'verify-changes',
          status: 'read',
          prescribedBy: ['manifesto'],
          readCount: 1,
          truncated50k: true,
          partial: false,
          maxOutputBytes: 61_440,
          sourceTools: ['skill']
        },
        {
          name: 'design-review',
          status: 'unread',
          prescribedBy: ['task-spec'],
          readCount: 0,
          truncated50k: false,
          partial: false,
          maxOutputBytes: 0,
          sourceTools: []
        },
        {
          name: 'extra-docs',
          status: 'extra',
          prescribedBy: [],
          readCount: 1,
          truncated50k: false,
          partial: true,
          maxOutputBytes: 28_672,
          sourceTools: ['read']
        }
      ],
      longReads: [
        {
          sessionId: 'a1430001-0000-4000-8000-000000000001',
          dispatchId: dispatchW1,
          path: 'docs/relatorio-estagio1-insights.md',
          outputBytes: 36_864,
          truncated50k: false,
          readAtMs: minutesAgo(44),
          count: 2,
          sources: ['W#1', 'W#2']
        },
        {
          sessionId: 'a1430001-0000-4000-8000-000000000002',
          dispatchId: dispatchW2,
          path: 'docs/manual-render-drawer-insights.md',
          outputBytes: 52_480,
          truncated50k: true,
          readAtMs: minutesAgo(22),
          count: 1,
          sources: ['W#2']
        }
      ]
    },
    time: {
      windowStartMs: minutesAgo(52),
      windowEndMs: NOW_MS,
      totalMs: 20_000_000,
      workersCompletedMs: 11_680_000,
      inProgressMs: 900_000,
      coordinationMs: 7_420_000,
      pendingPhases: ['validator', 'ci'],
      buckets: [
        { key: 'workers', ms: 11_680_000, pct: 58.4, intervalCount: 2, unavailable: false },
        { key: 'inProgress', ms: 900_000, pct: 4.5, intervalCount: 1, unavailable: false },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', ms: 7_420_000, pct: 37.1, intervalCount: 1, unavailable: false }
      ],
      overlapsResolvedByUnion: true
    }
  }
  return {
    ...scenarioBase(
      'drawer-item-insights',
      'Drawer redesenhado: Fluxo, Handoff, Tarefas, Pronto quando e Auditoria (420/560/920px)',
      'Item #143 com checklist Tarefas (1/2), cache hit no topo, fluxo Dono → Executor, card Handoff → Orca-Dev com workers aninhados, fatiamento compacto sem manifesto, leituras longas deduplicadas (×2), tempo separado com Em curso/Pendentes e blocos PRONTO QUANDO e Auditoria, Skills & Tempo colapsáveis. Geometria auditada em 420, 560 e 920px.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [bot, handoffBot],
      items: [item]
    }),
    itemInsights,
    drawerViewports: [NARROW_WIDTH, DRAWER_MID_WIDTH, WIDE_WIDTH],
    setup: {
      clickAfterProbes: ['[data-toggle-drawer-done="1"]', '[data-toggle-drawer-audit="1"]']
    },
    expectedBotIds: ['bot-orca-insights', 'bot-orca-dev'],
    checks: [
      {
        id: 'drawer-open',
        selector: '.drawer:not([hidden])',
        count: 1
      },
      {
        id: 'drawer-title',
        selector: '.drawer .drawer-title',
        count: 1,
        textIncludes: ['Drawer com insights de workers, triagem, skills e tempo']
      },
      {
        id: 'drawer-flow-row',
        selector: '.drawer .prop-row[data-dom-key="prop:flow:Fluxo"]',
        count: 1,
        textIncludes: ['Fluxo', 'Orca-Insights', '→', 'Orca-Dev']
      },
      {
        id: 'drawer-flow-avatars',
        selector: '.drawer .drawer-flow .avatar img',
        count: 2,
        attrIncludes: { src: 'assets/bot-mascots/' }
      },
      {
        id: 'drawer-tokens-cache-hit',
        selector: '.drawer .prop-row[data-dom-key="prop:tokens:Tokens do item"] .item-cache-hit',
        count: 1,
        textIncludes: ['cache hit ~96,8% · 17,9M lidos']
      },
      {
        id: 'drawer-tokens-cache-read-not-duplicated',
        selector: '.drawer .prop-row[data-dom-key="prop:tokens:Tokens do item"]',
        count: 1,
        textNotIncludes: ['cache lido']
      },
      {
        id: 'drawer-task-checklist',
        selector: '.drawer .task-checklist-card',
        count: 1,
        textIncludes: ['Tarefas', '1/2', 'Fechar UI Audit 420/560/920px']
      },
      {
        id: 'drawer-task-progress',
        selector: '.drawer .task-checklist-progress[role="progressbar"]',
        count: 1,
        attrs: {
          'aria-valuenow': '1',
          'aria-valuemax': '2',
          'aria-valuetext': '1/2'
        }
      },
      {
        id: 'drawer-task-progress-fill',
        selector: '.drawer .task-checklist-progress-fill',
        count: 1,
        attrIncludes: { style: 'width:50%' }
      },
      {
        id: 'drawer-done-expanded',
        selector: '.drawer [data-dom-key="drawer-done"]',
        count: 1,
        attrs: { 'data-drawer-done-state': 'expanded' },
        textIncludes: [
          'Pronto quando',
          'Próximo passo',
          'Drawer validado em 420/560/920px',
          'Sem overflow ou colisão geométrica'
        ]
      },
      {
        id: 'drawer-exec-block',
        selector: '.drawer [data-dom-key="exec-block:143"]',
        count: 1,
        textIncludes: [
          'Execuções',
          'Worker #1 · Estágio 1 · Leitor read-only',
          'Handoff → Orca-Dev',
          'Abrir chat ↗'
        ]
      },
      {
        id: 'drawer-exec-no-workers-block',
        selector: '.drawer [data-dom-key="drawer-insights-workers"]',
        maxCount: 0
      },
      {
        id: 'drawer-exec-no-insights-worker-row',
        selector: '.drawer .insights-worker-row',
        maxCount: 0
      },
      {
        id: 'drawer-exec-worker-rows',
        selector: '.drawer .exec-row[data-exec-dispatch]',
        count: 3
      },
      {
        id: 'drawer-exec-handoff-card',
        selector: '.drawer [data-exec-handoff="handoff-ui143"]',
        count: 1,
        textIncludes: ['Handoff → Orca-Dev', 'Delegar UI Audit do Drawer']
      },
      {
        id: 'drawer-exec-handoff-open-chat',
        selector: '.drawer [data-exec-handoff="handoff-ui143"] .exec-actions [data-open-bot="bot-orca-dev"]',
        count: 1,
        textIncludes: ['Abrir chat ↗'],
        attrs: {
          'data-chat-id': handoffChatId,
          'data-bot-name': 'Orca-Dev'
        }
      },
      {
        id: 'drawer-exec-handoff-avatar',
        selector: '.drawer [data-exec-handoff="handoff-ui143"] .exec-icon-slot .avatar img',
        count: 1,
        attrIncludes: { src: 'assets/bot-mascots/D1.svg' }
      },
      {
        id: 'drawer-exec-handoff-nested',
        selector: '.drawer [data-handoff-workers="handoff-ui143"] .exec-row.is-nested',
        count: 2,
        textIncludes: [
          'Worker #2 · Estágio 2 · Render no Drawer',
          'Renderizar os 4 blocos de insights',
          'Worker #3 · Estágio 3 · UI Audit Harness',
          'Auditar Drawer em 420/560/920px'
        ]
      },
      {
        id: 'drawer-exec-worker-dedupe-w1',
        selector: '.drawer [data-dom-key="exec:ctx_ui143_orca_insights_w1"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-dedupe-w2',
        selector: '.drawer [data-dom-key="exec:ctx_ui143_orca_insights_w2"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-dedupe-w3',
        selector: '.drawer [data-dom-key="exec:ctx_ui143_orca_insights_w3"]',
        count: 1
      },
      {
        id: 'drawer-exec-worker-no-duplicate-peak',
        selector: '.drawer [data-dom-key="exec:ctx_ui143_orca_insights_w2"] .insights-ctx-pill',
        maxCount: 0
      },
      {
        id: 'drawer-exec-worker-rounds-peak',
        selector: '.drawer [data-dom-key="exec:ctx_ui143_orca_insights_w2"] .exec-rounds',
        count: 1,
        textIncludes: ['pico']
      },
      {
        id: 'drawer-exec-worker-duration',
        selector: '.drawer [data-dom-key="exec:ctx_ui143_orca_insights_w2"] .exec-time',
        count: 1,
        textIncludes: ['22m25s']
      },
      {
        id: 'drawer-exec-worker-no-duplicate-duration',
        selector: '.drawer [data-dom-key="exec:ctx_ui143_orca_insights_w2"] .insights-duration',
        maxCount: 0
      },
      {
        id: 'drawer-insights-section',
        selector: '.drawer .insights-section[data-dom-key="drawer-insights"]',
        count: 1,
        attrs: { 'data-insights-audit-expanded': 'true' }
      },
      {
        id: 'drawer-insights-audit-head',
        selector: '.drawer [data-dom-key="drawer-insights"] .insights-audit-head',
        count: 1,
        textIncludes: ['Auditoria, Skills & Tempo', '3 estágios', '4 skills', '2 leituras longas']
      },
      {
        id: 'drawer-insights-audit-toggle',
        selector: '.drawer [data-toggle-drawer-audit="1"]',
        count: 1,
        attrs: { 'aria-expanded': 'true' },
        textIncludes: ['▾ Recolher']
      },
      {
        id: 'drawer-insights-triage-block',
        selector: '.drawer [data-dom-key="drawer-insights-triage"]',
        count: 1,
        textIncludes: [
          'Triagem / Fatiamento',
          'Fatiamento: 3 estágios detectados · 3 workers acionados · sem manifesto formal'
        ],
        textNotIncludes: ['Sem Manifesto de Divisão registrado']
      },
      {
        id: 'drawer-insights-skills-block',
        selector: '.drawer [data-dom-key="drawer-insights-skills"]',
        count: 1,
        textIncludes: [
          'Skills (Prescritas vs. Lidas)',
          'Lida ✓',
          'Não lida ○',
          'Extra',
          'Truncado > 50 KB',
          'Parcial'
        ]
      },
      {
        id: 'drawer-insights-skill-rows',
        selector: '.drawer .insights-skill-row',
        count: 4
      },
      {
        id: 'drawer-insights-long-reads',
        selector: '.drawer .insights-long-row',
        count: 2,
        textIncludes: ['36 KB', '51 KB', '> 50 KB (truncado)']
      },
      {
        id: 'drawer-insights-long-reads-dedupe',
        selector: '.drawer .insights-long-count',
        count: 1,
        textIncludes: ['×2']
      },
      {
        id: 'drawer-insights-long-reads-sources',
        selector: '.drawer .insights-long-sources',
        count: 1,
        textIncludes: ['(W#1, W#2)']
      },
      {
        id: 'drawer-insights-time-block',
        selector: '.drawer [data-dom-key="drawer-insights-time"]',
        count: 1,
        textIncludes: [
          'Distribuição de tempo',
          'Workers concluídos',
          'Em curso',
          'Coordenação',
          '58,4%',
          '4,5%',
          '37,1%',
          'Pendentes: Validador · CI',
          'Sobreposições resolvidas por união de intervalos'
        ],
        textNotIncludes: ['— sem dados']
      },
      {
        id: 'drawer-insights-time-pending',
        selector: '.drawer .insights-time-pending',
        count: 1,
        textIncludes: ['Pendentes: Validador · CI']
      },
      {
        id: 'drawer-insights-time-bar-segments',
        selector: '.drawer .insights-time-bar .insights-time-seg',
        count: 3
      },
      {
        id: 'drawer-insights-time-bar-in-progress',
        selector: '.drawer .insights-time-seg.is-inProgress',
        count: 1
      },
      {
        id: 'drawer-insights-time-bar-no-ci',
        selector: '.drawer .insights-time-seg.is-ci',
        maxCount: 0
      }
    ]
  }
}

function buildBotCardVisibility() {
  const recentHomeId = 'a1600000-0000-4000-8000-000000000001'
  const recentChatId = 'a1600000-0000-4000-8000-000000000002'
  const chatHomeId = 'a1600001-0000-4000-8000-000000000001'
  const chatActiveId = 'a1600001-0000-4000-8000-000000000002'
  const workerHomeId = 'a1600002-0000-4000-8000-000000000001'
  const homeActiveId = 'a1600003-0000-4000-8000-000000000001'
  const senderHomeId = 'a1600004-0000-4000-8000-000000000001'
  const handoffChatId = 'a1600005-0000-4000-8000-000000000001'
  const longPedido =
    'Revisar com calma a entrega do item 162 no card do bot, conferindo reticências limpas no Pedido, o ponto neutro do avatar quando só há delegação externa e o recolhimento do gráfico interno do worker sem cortar palavra ao meio FIM-PEDIDO-LONGO'
  const shortPedido = 'Ajustar o card do bot'

  const recentBot = createBot({
    id: 'bot-vis-recent',
    folder: 'vis-recent',
    name: 'Vis-Recente',
    roleLabel: 'Visibilidade · Histórico recolhido',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#0f766e',
    liveState: 'idle',
    activeChatsCount: 1,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(30)),
    chatUsageId: recentHomeId,
    telemetryChat: homeChatRef(recentHomeId, minutesAgo(30)),
    latestChat: homeChatRef(recentHomeId, minutesAgo(30)),
    chatLastAsked: longPedido,
    recentNonHomeChat: recentChat({
      chatId: recentChatId,
      title: 'Revisar histórico recolhido',
      atMs: hoursAgo(16),
      roundsCount: 5,
      contextPct: 9
    }),
    lastActivityAtMs: hoursAgo(16)
  })

  const chatBot = createBot({
    id: 'bot-vis-chat',
    folder: 'vis-chat',
    name: 'Vis-Chat',
    roleLabel: 'Visibilidade · Chat ativo',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    chatRounds: cleanHomeSeries(minutesAgo(20)),
    chatUsageId: chatHomeId,
    telemetryChat: homeChatRef(chatHomeId, minutesAgo(20)),
    latestChat: homeChatRef(chatHomeId, minutesAgo(20)),
    recentNonHomeChat: recentChat({
      chatId: chatActiveId,
      title: 'Tarefa em chat paralelo',
      atMs: minutesAgo(2),
      roundsCount: 3,
      contextPct: 14,
      isRunning: true
    }),
    lastActivityAtMs: minutesAgo(2)
  })

  const workerBot = createBot({
    id: 'bot-vis-worker',
    folder: 'vis-worker',
    name: 'Vis-Worker',
    roleLabel: 'Visibilidade · Worker com Home ociosa',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#7c3aed',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 0,
    modelContextLimit: 1_048_576,
    chatRounds: cleanHomeSeries(minutesAgo(35)),
    chatUsageId: workerHomeId,
    telemetryChat: homeChatRef(workerHomeId, minutesAgo(35)),
    latestChat: homeChatRef(workerHomeId, minutesAgo(35)),
    lastActivityAtMs: secondsAgo(20)
  })
  const visWorker = createWorker(workerBot, {
    dispatchId: 'ctx_ui160_vis_worker',
    startedAtMs: minutesAgo(6),
    lastOutputAtMs: secondsAgo(10),
    title: 'Entregar sub-linha compacta de worker',
    fullTitle: 'Entregar sub-linha compacta de worker',
    workspaceLabel: 'team-flow-cockpit',
    worktreeBranch: 'feat/item160-card-visibility',
    workspaceId: 'ws-ui160-visibility',
    toolName: 'edit_file',
    toolInput: 'src/panel-frame.ts',
    rounds: workerRoundSeries({
      nowMs: NOW_MS,
      total: 3,
      payload: 3,
      startContext: 30_000,
      endContext: 52_000,
      stepMinutes: 2
    })
  })
  visWorker.modelContextLimit = 1_048_576
  workerBot.activeWorkers = [visWorker]

  const homeActiveBot = createBot({
    id: 'bot-vis-home-active',
    folder: 'vis-home-active',
    name: 'Vis-Home-Ativa',
    roleLabel: 'Visibilidade · Home ativa com worker',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#6d28d9',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    chatLastAsked: shortPedido,
    ...chartFields({
      homeChatId: homeActiveId,
      nowMs: NOW_MS,
      total: 10,
      payload: 10,
      startContext: 100_000,
      endContext: 160_000,
      stepMinutes: 3
    })
  })
  const homeSessionWorker = createWorker(homeActiveBot, {
    dispatchId: `session:${homeActiveBot.id}:home`,
    kind: 'session',
    chatId: homeActiveId,
    homeChat: true,
    state: 'working',
    startedAtMs: minutesAgo(8),
    lastOutputAtMs: secondsAgo(5),
    title: 'Home',
    fullTitle: 'Home'
  })
  const homeParallelWorker = createWorker(homeActiveBot, {
    dispatchId: 'ctx_ui160_vis_home_w1',
    startedAtMs: minutesAgo(5),
    lastOutputAtMs: secondsAgo(6),
    title: 'Worker paralelo na Home ativa',
    fullTitle: 'Worker paralelo na Home ativa',
    workspaceLabel: 'team-flow-cockpit',
    worktreeBranch: 'feat/item160-card-visibility',
    workspaceId: 'ws-ui160-home'
  })
  homeActiveBot.activeWorkers = [homeSessionWorker, homeParallelWorker]

  const delegationSender = createBot({
    id: 'bot-vis-delegation',
    folder: 'vis-delegation',
    name: 'Vis-Emissor',
    roleLabel: 'Visibilidade · Delegação ativa',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#0f766e',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 1,
    chatRounds: cleanHomeSeries(minutesAgo(25)),
    chatTokens: {
      input: 2_000,
      output: 300,
      cacheRead: 4_000,
      cacheWrite: 0,
      reasoning: 100
    },
    chatUsageId: senderHomeId,
    telemetryChat: homeChatRef(senderHomeId, minutesAgo(25)),
    latestChat: homeChatRef(senderHomeId, minutesAgo(25)),
    lastActivityAtMs: minutesAgo(25)
  })
  const delegationTarget = createBot({
    id: 'bot-vis-target',
    folder: 'vis-target',
    name: 'Alvo-Entrega',
    roleLabel: 'Visibilidade · Alvo da delegação',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    recentNonHomeChat: recentChat({
      chatId: handoffChatId,
      title: 'Vis-Emissor: Handoff do item 160',
      atMs: minutesAgo(4),
      roundsCount: 1,
      contextPct: 8,
      isRunning: true
    }),
    lastActivityAtMs: secondsAgo(12)
  })
  delegationTarget.activeWorkers = [
    createWorker(delegationTarget, {
      dispatchId: 'ctx_ui160_vis_160',
      startedAtMs: minutesAgo(5),
      lastOutputAtMs: secondsAgo(8),
      title: 'Executar item 160 no alvo',
      fullTitle: 'Executar item 160 no alvo',
      itemNumber: 160,
      itemTitle: 'Visibilidade do card de bot',
      creatorSessionId: handoffChatId,
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item160-card-visibility',
      workspaceId: 'ws-ui160-visibility'
    })
  ]
  const item = createItem({
    number: 160,
    title: 'Visibilidade do card de bot',
    bot: delegationSender,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 30,
    nextStepLabel: 'Executar delegação ativa',
    linkedDispatches: ['ctx_ui160_vis_160'],
    createdAtMs: minutesAgo(20),
    updatedAtMs: minutesAgo(1)
  })
  item.assigneeBotName = 'Alvo-Entrega'

  const multiSender = createBot({
    id: 'bot-vis-multi-sender',
    folder: 'vis-multi-sender',
    name: 'Vis-Multi-Emissor',
    roleLabel: 'Visibilidade · Dois itens delegados',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#475569',
    liveState: 'idle',
    activeChatsCount: 0,
    openItemsCount: 2,
    chatRounds: cleanHomeSeries(minutesAgo(28)),
    chatUsageId: 'a1600006-0000-4000-8000-000000000001',
    telemetryChat: homeChatRef('a1600006-0000-4000-8000-000000000001', minutesAgo(28)),
    latestChat: homeChatRef('a1600006-0000-4000-8000-000000000001', minutesAgo(28)),
    lastActivityAtMs: minutesAgo(28)
  })
  const multiTarget = createBot({
    id: 'bot-vis-multi-target',
    folder: 'vis-multi-target',
    name: 'Alvo-Multi',
    roleLabel: 'Visibilidade · Dois workers no destino',
    avatarSrc: 'assets/bot-mascots/A1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 0,
    lastActivityAtMs: secondsAgo(9)
  })
  multiTarget.activeWorkers = [
    createWorker(multiTarget, {
      dispatchId: 'ctx_ui162_multi_101',
      startedAtMs: minutesAgo(4),
      lastOutputAtMs: secondsAgo(9),
      title: 'Trabalho 101',
      fullTitle: 'Trabalho 101',
      itemNumber: 101,
      itemTitle: 'Item cento e um',
      chatId: 'chat-101',
      creatorSessionId: 'chat-101',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item162-multi',
      workspaceId: 'ws-ui162-multi-101'
    }),
    createWorker(multiTarget, {
      dispatchId: 'ctx_ui162_multi_102',
      startedAtMs: minutesAgo(3),
      lastOutputAtMs: secondsAgo(7),
      title: 'Trabalho 102',
      fullTitle: 'Trabalho 102',
      itemNumber: 102,
      itemTitle: 'Item cento e dois',
      chatId: 'chat-102',
      creatorSessionId: 'chat-102',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item162-multi',
      workspaceId: 'ws-ui162-multi-102'
    })
  ]
  const multiItem101 = createItem({
    number: 101,
    title: 'Item cento e um',
    bot: multiSender,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 20,
    nextStepLabel: 'Executar item 101',
    linkedDispatches: ['ctx_ui162_multi_101'],
    createdAtMs: minutesAgo(12),
    updatedAtMs: minutesAgo(2)
  })
  multiItem101.assigneeBotName = 'Alvo-Multi'
  const multiItem102 = createItem({
    number: 102,
    title: 'Item cento e dois',
    bot: multiSender,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 40,
    nextStepLabel: 'Executar item 102',
    linkedDispatches: ['ctx_ui162_multi_102'],
    createdAtMs: minutesAgo(11),
    updatedAtMs: minutesAgo(1)
  })
  multiItem102.assigneeBotName = 'Alvo-Multi'
  const multiTargetB = createBot({
    id: 'bot-vis-multi-target-b',
    folder: 'vis-multi-target-b',
    name: 'Alvo-Multi-B',
    roleLabel: 'Visibilidade · Chat de handoff no segundo destino',
    avatarSrc: 'assets/bot-mascots/B1.svg',
    accentHex: '#7c3aed',
    liveState: 'working',
    activeChatsCount: 1,
    openItemsCount: 0,
    recentNonHomeChat: recentChat({
      chatId: 'chat-vis-multi-b',
      title: 'Vis-Multi-Emissor: Handoff paralelo',
      atMs: minutesAgo(3),
      roundsCount: 1,
      contextPct: 6,
      isRunning: true
    }),
    lastActivityAtMs: secondsAgo(10)
  })

  const localSender = createBot({
    id: 'bot-vis-deleg-local',
    folder: 'vis-deleg-local',
    name: 'Vis-Local-Emissor',
    roleLabel: 'Visibilidade · Delegou com worker local',
    avatarSrc: 'assets/bot-mascots/E1.svg',
    accentHex: '#6d28d9',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 1,
    chatRounds: cleanHomeSeries(minutesAgo(24)),
    chatUsageId: 'a1600007-0000-4000-8000-000000000001',
    telemetryChat: homeChatRef('a1600007-0000-4000-8000-000000000001', minutesAgo(24)),
    latestChat: homeChatRef('a1600007-0000-4000-8000-000000000001', minutesAgo(24)),
    lastActivityAtMs: secondsAgo(15)
  })
  localSender.activeWorkers = [
    createWorker(localSender, {
      dispatchId: 'ctx_ui162_local_worker',
      startedAtMs: minutesAgo(2),
      lastOutputAtMs: secondsAgo(5),
      title: 'Worker local ativo',
      fullTitle: 'Worker local ativo',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item162-local',
      workspaceId: 'ws-ui162-local'
    })
  ]
  const localItem = createItem({
    number: 161,
    title: 'Item com worker local',
    bot: localSender,
    stage: 'autor',
    status: 'in-progress',
    progressPct: 35,
    nextStepLabel: 'Executar item 161',
    linkedDispatches: ['ctx_ui162_local_worker'],
    createdAtMs: minutesAgo(10),
    updatedAtMs: minutesAgo(1)
  })
  localItem.assigneeBotName = 'Alvo-Local'
  const localTarget = createBot({
    id: 'bot-vis-local-target',
    folder: 'vis-local-target',
    name: 'Alvo-Local',
    roleLabel: 'Visibilidade · Alvo da delegação local',
    avatarSrc: 'assets/bot-mascots/D1.svg',
    accentHex: '#0284c7',
    liveState: 'working',
    activeChatsCount: 0,
    openItemsCount: 0,
    lastActivityAtMs: secondsAgo(6)
  })
  localTarget.activeWorkers = [
    createWorker(localTarget, {
      dispatchId: 'ctx_ui162_vis_161',
      startedAtMs: minutesAgo(2),
      lastOutputAtMs: secondsAgo(6),
      title: 'Executar item 161 no alvo',
      fullTitle: 'Executar item 161 no alvo',
      itemNumber: 161,
      itemTitle: 'Item com worker local',
      workspaceLabel: 'team-flow-cockpit',
      worktreeBranch: 'feat/item161-vis',
      workspaceId: 'ws-ui162-vis-161'
    })
  ]

  const edges = [
    {
      id: 'stage:local:bot-vis-delegation:160:autor',
      fromBotId: 'bot-vis-delegation',
      toBotId: 'bot-vis-target',
      itemNumber: 160,
      kind: 'handoff',
      active: true,
      label: 'Autor'
    },
    {
      id: 'worker:ctx_ui160_vis_160',
      fromBotId: 'bot-vis-delegation',
      toBotId: 'bot-vis-target',
      itemNumber: 160,
      kind: 'worker-delegation',
      active: true,
      label: 'ctx_ui160_vis_160 · Local'
    },
    {
      id: 'stage:local:bot-vis-multi-sender:101:autor',
      fromBotId: 'bot-vis-multi-sender',
      toBotId: 'bot-vis-multi-target',
      itemNumber: 101,
      kind: 'handoff',
      active: true,
      label: 'Autor'
    },
    {
      id: 'worker:ctx_ui162_multi_101',
      fromBotId: 'bot-vis-multi-sender',
      toBotId: 'bot-vis-multi-target',
      itemNumber: 101,
      kind: 'worker-delegation',
      active: true,
      label: 'ctx_ui162_multi_101 · Local'
    },
    {
      id: 'stage:local:bot-vis-multi-sender:102:autor',
      fromBotId: 'bot-vis-multi-sender',
      toBotId: 'bot-vis-multi-target',
      itemNumber: 102,
      kind: 'handoff',
      active: true,
      label: 'Autor'
    },
    {
      id: 'worker:ctx_ui162_multi_102',
      fromBotId: 'bot-vis-multi-sender',
      toBotId: 'bot-vis-multi-target',
      itemNumber: 102,
      kind: 'worker-delegation',
      active: true,
      label: 'ctx_ui162_multi_102 · Local'
    },
    {
      id: 'stage:local:bot-vis-deleg-local:161:autor',
      fromBotId: 'bot-vis-deleg-local',
      toBotId: 'bot-vis-local-target',
      itemNumber: 161,
      kind: 'handoff',
      active: true,
      label: 'Autor'
    }
  ]

  return {
    ...scenarioBase(
      'bot-card-visibility',
      'Visibilidade do card de bot (Opção A + Adendo + Opção B)',
      'Estados do item 160 + polimento #162 + Opção B #165: ocioso com Pedido longo truncado em …, chat novo ativo em azul com Home ociosa recolhida, worker com Home ociosa 0% e gráfico interno recolhido, Home ativa com Pedido curto sem …, remetente com delegação externa sem pintar avatar, pill inline de delegação na linha do título (1 bot worker, 2+ bots compactos com avatares, chat de handoff) e dropdown abaixo do header, delegação deduplicada (chat + Item #160 = 1 entrada), Items #101/#102 preservados e worker local + delegação ainda ativo; anti-regressão de Home limpa/Clean Home e geometria em 420/560/920px.',
      NARROW_WIDTH,
      'dark',
      'pt-BR'
    ),
    snapshot: createSnapshot({
      language: 'pt-BR',
      bots: [
        recentBot,
        chatBot,
        workerBot,
        homeActiveBot,
        delegationSender,
        delegationTarget,
        multiSender,
        multiTarget,
        multiTargetB,
        localSender,
        localTarget
      ],
      items: [item, multiItem101, multiItem102, localItem],
      edges
    }),
    setup: {
      expandCharts: ['bot-vis-home-active'],
      expandThreads: ['ctx_ui160_vis_worker'],
      clickAfterProbes: [
        '.bot-card[data-bot-card="bot-vis-delegation"] [data-bot-delegation-toggle]',
        '.bot-card[data-bot-card="bot-vis-multi-sender"] [data-bot-delegation-toggle]'
      ]
    },
    geometryViewports: [420, 560, 920],
    visibilityGeometrySelectors: [
      '.bot-activity-head',
      '.thread.is-worker-active',
      '.bot-home-collapse-toggle',
      '.bot-recent-collapse-toggle',
      '.bot-delegation-toggle',
      '.bot-delegation-dropdown'
    ],
    expectedBotIds: [
      'bot-vis-recent',
      'bot-vis-chat',
      'bot-vis-worker',
      'bot-vis-home-active',
      'bot-vis-delegation',
      'bot-vis-target',
      'bot-vis-multi-sender',
      'bot-vis-multi-target',
      'bot-vis-multi-target-b',
      'bot-vis-deleg-local',
      'bot-vis-local-target'
    ],
    checks: [
      {
        id: 'global-no-clean-home-class',
        selector: '.bot-clean-home',
        maxCount: 0
      },
      {
        id: 'recent-idle-toggle',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-recent-collapse-toggle',
        count: 1,
        textIncludes: ['Recente:', 'Revisar histórico recolhido', '16h'],
        textNotIncludes: ['Home limpa', 'Clean Home']
      },
      {
        id: 'recent-idle-header',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['Home · há 30m (inativa)']
      },
      {
        id: 'recent-idle-home-zero',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-ctx-readout',
        count: 1,
        textIncludes: ['Home · ctx 0 / 1M']
      },
      {
        id: 'recent-idle-no-worker-or-delegation',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-worker-lines, .bot-worker-sub-line, .bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'recent-idle-no-scope-pill',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'recent-idle-no-live-contradiction',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-card',
        count: 1,
        textIncludes: ['Home · há 30m (inativa)'],
        textNotIncludes: ['worker ativo', 'chat paralelo', 'ativo agora']
      },
      {
        id: 'recent-idle-no-main-chat-row',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-recent-chat-slot .bot-secondary-chat-row',
        maxCount: 0
      },
      {
        id: 'recent-pedido-long-ellipsis',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-home-prompt-text',
        count: 1,
        textIncludes: ['Revisar com calma', '…'],
        textNotIncludes: ['FIM-PEDIDO-LONGO']
      },
      {
        id: 'recent-pedido-tooltip-full',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-home-prompt',
        count: 1,
        attrIncludes: { title: 'FIM-PEDIDO-LONGO' }
      },
      {
        id: 'recent-idle-no-clean-legacy',
        scopeBot: 'bot-vis-recent',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'chat-active-tone',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-card',
        count: 1,
        attrs: { 'data-activity-tone': 'chat' }
      },
      {
        id: 'chat-active-pill',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-activity-pill-chat',
        count: 1,
        textIncludes: ['● Novo chat ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'chat-no-scope-pill',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'chat-active-row-blue',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-secondary-chat-row.is-chat-active',
        count: 1,
        textIncludes: ['● ativo · 2m', '14% · 3r', 'Tarefa em chat paralelo']
      },
      {
        id: 'chat-home-collapsed-zero',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'chat-no-worker-lines',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-worker-lines, .bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'chat-no-clean-legacy',
        scopeBot: 'bot-vis-chat',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'worker-tone',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-card',
        count: 1,
        attrs: { 'data-activity-tone': 'worker' }
      },
      {
        id: 'worker-pill',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-activity-pill-worker',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'worker-header-no-ativo-agora',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-activity-head',
        count: 1,
        textIncludes: ['⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'worker-no-scope-pill',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'worker-home-collapsed-zero',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-home-collapse-toggle',
        count: 1,
        textIncludes: ['Home (ociosa)', '0%', '0 / 1,05M'],
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear']
      },
      {
        id: 'worker-sub-line',
        scopeBot: 'bot-vis-worker',
        selector: '.thread[data-thread-key="ctx_ui160_vis_worker"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER #1', 'Entregar sub-linha compacta de worker', '● rodando'],
        textNotIncludes: ['Executando', '⚙ Worker']
      },
      {
        id: 'worker-sub-line-no-duplicate',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'worker-sub-line-no-green-st-work',
        scopeBot: 'bot-vis-worker',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'worker-sub-tag',
        scopeBot: 'bot-vis-worker',
        selector: '.thread .bot-worker-sub-tag',
        count: 1,
        textIncludes: ['⚡ WORKER #1'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'worker-thread-chart-collapsed',
        scopeBot: 'bot-vis-worker',
        selector: '.thread[data-thread-key="ctx_ui160_vis_worker"] .worker-telemetry [data-thread-chart-toggle="ctx_ui160_vis_worker"]',
        count: 1,
        textIncludes: ['▸ Gráfico'],
        attrs: { 'aria-expanded': 'false' }
      },
      {
        id: 'worker-thread-chart-no-area',
        scopeBot: 'bot-vis-worker',
        selector: '.thread[data-thread-key="ctx_ui160_vis_worker"] .worker-telemetry .bot-chart-area',
        maxCount: 0
      },
      {
        id: 'worker-miss-suppressed',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-miss-slot .miss-alert, .bot-clean-home',
        maxCount: 0
      },
      {
        id: 'worker-no-delegation',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-delegation-slot, .bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'worker-no-clean-legacy',
        scopeBot: 'bot-vis-worker',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'home-active-pills',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-activity-pill',
        count: 2,
        textIncludes: ['● Home ativa', '⚡ 1 worker ativo'],
        textNotIncludes: ['ativo agora']
      },
      {
        id: 'home-active-no-scope-pill',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-scope-count, .bot-scope-fixed',
        maxCount: 0
      },
      {
        id: 'home-active-expanded',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-home-collapse-toggle, .bot-home-collapse-body',
        maxCount: 0
      },
      {
        id: 'home-active-readout',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-ctx-readout',
        count: 1,
        textIncludes: ['Home · ctx 160,0k / 1M']
      },
      {
        id: 'home-active-chart',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-chart-block .bot-bar-col',
        minCount: 1
      },
      {
        id: 'home-active-worker-sub-line',
        scopeBot: 'bot-vis-home-active',
        selector: '.thread[data-thread-key="ctx_ui160_vis_home_w1"].is-worker-active.st-worker-active',
        count: 1,
        textIncludes: ['⚡ WORKER #1', 'Worker paralelo na Home ativa', '● rodando'],
        textNotIncludes: ['Executando', '⚙ Worker']
      },
      {
        id: 'home-active-pedido-short-no-ellipsis',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-home-prompt-text',
        count: 1,
        textIncludes: ['Ajustar o card do bot'],
        textNotIncludes: ['…']
      },
      {
        id: 'home-active-worker-no-duplicate-sub-line',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-worker-sub-line',
        maxCount: 0
      },
      {
        id: 'home-active-worker-no-green-st-work',
        scopeBot: 'bot-vis-home-active',
        selector: '.thread.st-work',
        maxCount: 0
      },
      {
        id: 'home-active-no-clean-legacy',
        scopeBot: 'bot-vis-home-active',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      },
      {
        id: 'delegation-pill',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-name-line .bot-delegation-toggle',
        count: 1,
        textIncludes: ['↗', 'Alvo-Entrega', '⚡ 1w'],
        textNotIncludes: ['Em execução via', 'Running via', 'Home limpa', 'Clean Home'],
        attrs: { 'aria-expanded': 'true' },
        attrIncludes: {
          'aria-label': 'Delegação ativa: Alvo-Entrega',
          title: 'Delegação ativa: Alvo-Entrega'
        }
      },
      {
        id: 'delegation-arrow',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-arrow',
        count: 1,
        textIncludes: ['↗']
      },
      {
        id: 'delegation-target',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-target',
        count: 1,
        attrs: { 'data-delegation-target': 'bot-vis-target' }
      },
      {
        id: 'delegation-live-short',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-live-short',
        count: 1,
        textIncludes: ['⚡ 1w'],
        attrs: { class: 'bot-delegation-live-short bot-delegation-live-short-worker' }
      },
      {
        id: 'delegation-chevron',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-chevron',
        count: 1,
        textIncludes: ['▴']
      },
      {
        id: 'delegation-dropdown-below-head',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-dropdown-slot',
        count: 1,
        attrs: { 'data-bot-delegation-dropdown-slot': 'bot-vis-delegation' }
      },
      {
        id: 'delegation-no-legacy-banner',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-slot, .bot-delegation-prefix, .bot-delegation-pill, .bot-delegation-overflow',
        maxCount: 0
      },
      {
        id: 'delegation-avatar-neutral-dot',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-status-dot.st-idle',
        count: 1
      },
      {
        id: 'delegation-avatar-no-colored-dot',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-status-dot.st-work, .bot-status-dot.st-rev, .bot-status-dot.st-wait, .bot-status-dot.st-needs, .bot-status-dot.st-error',
        maxCount: 0
      },
      {
        id: 'delegation-avatar-hit-idle',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-avatar-hit',
        count: 1,
        attrs: { 'data-activity-tone': 'idle' }
      },
      {
        id: 'delegation-avatar',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-avatar img',
        count: 1,
        attrs: { src: '../assets/bot-mascots/D1.svg' }
      },
      {
        id: 'delegation-dedup-single-entry',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-dropdown .bot-delegation-entry',
        count: 1,
        textIncludes: ['Item #160 · Visibilidade do card de bot ↗'],
        textNotIncludes: ['⚙ Worker']
      },
      {
        id: 'delegation-live-status-worker',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-live-status.bot-delegation-live-status-worker',
        count: 1,
        textIncludes: ['● rodando']
      },
      {
        id: 'delegation-dedup-single-live-line',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-delegation-live-line',
        count: 1,
        textIncludes: ['↳ Alvo-Entrega · Worker #1 · Executar item 160 no alvo · ● rodando'],
        attrs: { 'data-delegation-live-tone': 'worker' }
      },
      {
        id: 'multi-delegation-pill',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-name-line .bot-delegation-toggle, .bot-compact-row .bot-delegation-toggle',
        count: 1,
        textIncludes: ['↗', '2 bots', '⚡ 2w'],
        textNotIncludes: ['Em execução via', 'Running via'],
        attrs: { 'aria-expanded': 'true' },
        attrIncludes: {
          'aria-label': 'Delegação ativa: Alvo-Multi (⚡ 2 workers) · Alvo-Multi-B (💬 chat ativo)'
        }
      },
      {
        id: 'multi-delegation-avatars',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-avatars .bot-delegation-avatar',
        count: 2
      },
      {
        id: 'multi-delegation-entries',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-dropdown .bot-delegation-entry',
        count: 3,
        textIncludes: [
          'Item #101 · Item cento e um ↗',
          'Item #102 · Item cento e dois ↗',
          'Handoff paralelo'
        ]
      },
      {
        id: 'multi-delegation-handoff-chat-line',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-line',
        count: 3,
        textIncludes: ['↳ Alvo-Multi-B · Chat de handoff · ● ativo']
      },
      {
        id: 'multi-delegation-handoff-chat-status',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-status.bot-delegation-live-status-chat',
        count: 1,
        textIncludes: ['● ativo']
      },
      {
        id: 'multi-delegation-worker-status',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-status.bot-delegation-live-status-worker',
        minCount: 1,
        textIncludes: ['● rodando']
      },
      {
        id: 'multi-delegation-live-line-tone-chat',
        scopeBot: 'bot-vis-multi-sender',
        selector: '.bot-delegation-live-line.bot-delegation-live-line-chat',
        count: 1,
        attrs: { 'data-delegation-live-tone': 'chat' }
      },
      {
        id: 'local-delegation-dot-active',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-status-dot.st-work',
        count: 1
      },
      {
        id: 'local-delegation-avatar-tone',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-avatar-hit',
        count: 1,
        attrs: { 'data-activity-tone': 'worker' }
      },
      {
        id: 'local-delegation-pill',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-name-line .bot-delegation-toggle',
        count: 1,
        textIncludes: ['↗', 'Alvo-Local', '⚡ 1w'],
        textNotIncludes: ['Em execução via', 'Running via'],
        attrs: { 'aria-expanded': 'false' }
      },
      {
        id: 'local-delegation-dropdown-closed',
        scopeBot: 'bot-vis-deleg-local',
        selector: '.bot-delegation-dropdown-slot, .bot-delegation-dropdown',
        maxCount: 0
      },
      {
        id: 'delegation-target-no-slot',
        scopeBot: 'bot-vis-target',
        selector: '[data-bot-delegation-slot="bot-vis-target"], .bot-delegation-pill-slot, .bot-delegation-toggle',
        maxCount: 0
      },
      {
        id: 'multi-target-b-no-delegation',
        scopeBot: 'bot-vis-multi-target-b',
        selector: '.bot-delegation-pill-slot, .bot-delegation-toggle, .bot-delegation-dropdown-slot',
        maxCount: 0
      },
      {
        id: 'delegation-no-clean-legacy',
        scopeBot: 'bot-vis-delegation',
        selector: '.bot-card',
        count: 1,
        textNotIncludes: ['Home limpa', 'Clean Home', 'pós-/clear', 'after /clear']
      }
    ]
  }
}

export function loadScenarios() {
  return [
    buildCleanHomeIdle(),
    buildWorkerPlusChatRunning(),
    buildParallelChatRunning(),
    buildHomeActiveWithChart(),
    buildNarrowVsWide(),
    buildLightThemeAndEn(),
    buildDrawerItemInsights(),
    buildBotCardVisibility()
  ]
}
