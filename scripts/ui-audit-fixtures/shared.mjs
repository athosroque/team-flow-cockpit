export const NOW_ISO = '2026-12-23T15:00:00-03:00'
export const NOW_MS = Date.parse(NOW_ISO)
export const NARROW_WIDTH = 420
export const DRAWER_MID_WIDTH = 560
export const WIDE_WIDTH = 920
export const SNAPSHOT_BYTE_LIMIT = 256 * 1024

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
export const DEFAULT_CONTEXT_LIMIT = 1_000_000

const OPENCODE = {
  agent: 'opencode',
  rawAgent: 'opencode/opencode-go/deepseek-v4.1-flash',
  launchModel: 'opencode-go/deepseek-v4.1-flash',
  modelLabel: 'OpenCode Go · deepseek-v4.1-flash',
  effort: 'HIGH',
  liveProvider: 'opencode'
}

export const ANTIGRAVITY = {
  agent: 'antigravity',
  rawAgent: 'antigravity/gemini-pro',
  launchModel: 'gemini-pro',
  modelLabel: 'Antigravity · gemini-pro',
  effort: 'MAX',
  liveProvider: 'antigravity'
}

export function minutesAgo(minutes, nowMs = NOW_MS) {
  return nowMs - minutes * MINUTE_MS
}

export function secondsAgo(seconds, nowMs = NOW_MS) {
  return nowMs - seconds * 1000
}

export function hoursAgo(hours, nowMs = NOW_MS) {
  return nowMs - hours * HOUR_MS
}

export function daysAgo(days, nowMs = NOW_MS) {
  return nowMs - days * DAY_MS
}

function formatBrt(ms) {
  const shifted = new Date(ms - 3 * HOUR_MS)
  const pad = (value) => String(value).padStart(2, '0')
  return `${pad(shifted.getUTCDate())}/${pad(shifted.getUTCMonth() + 1)}/${shifted.getUTCFullYear()} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())} BRT`
}

export function cleanHomeSeries(clearedAtMs) {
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

export function homeChatRef(chatId, atMs) {
  return {
    sessionId: chatId,
    title: 'Home',
    isHome: true,
    lastActivityAtMs: atMs,
    lastActivityAt: formatBrt(atMs),
    hasLocalTelemetry: true
  }
}

export function recentChat(options) {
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
  if (options.originSessionId) chat.originSessionId = options.originSessionId
  return chat
}

export function taskChecklist(options) {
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

export function workerRoundUsage(options) {
  return buildRoundSeries({
    nowMs: options.nowMs ?? NOW_MS,
    total: options.total,
    payload: options.payload ?? options.total,
    startContext: options.startContext,
    endContext: options.endContext,
    missRound: options.missRound,
    stepMinutes: options.stepMinutes ?? 2
  })
}

export function workerRoundSeries(options) {
  return workerRoundUsage(options).series
}

export function chartFields(options) {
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

export function createBot(options) {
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
  if (options.activeNonHomeChats) bot.activeNonHomeChats = options.activeNonHomeChats
  if (options.chatLastActivityAtMs) bot.chatLastActivityAtMs = options.chatLastActivityAtMs
  if (options.chatLastAsked) bot.chatLastAsked = options.chatLastAsked
  if (options.homeTasks) bot.homeTasks = options.homeTasks
  if (options.lastActivityAtMs) {
    bot.lastActivityAtMs = options.lastActivityAtMs
    bot.lastActivityAt = formatBrt(options.lastActivityAtMs)
  }
  return bot
}

export function createWorker(bot, options) {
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
    kind: options.kind ?? 'worker',
    liveness: 'live',
    startedAtMs,
    stateStartedAtMs: options.stateStartedAtMs ?? startedAtMs,
    lastOutputAtMs: options.lastOutputAtMs,
    permissionBlocked: false
  }
  if (options.hostDetail) worker.hostDetail = options.hostDetail
  if (options.handle) worker.handle = options.handle
  if (options.terminal) worker.terminal = options.terminal
  if (options.chatId) worker.chatId = options.chatId
  if (options.creatorSessionId) worker.creatorSessionId = options.creatorSessionId
  if (options.originSessionId) worker.originSessionId = options.originSessionId
  if (options.agentSessionId) worker.agentSessionId = options.agentSessionId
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
  if (options.toolLog) worker.toolLog = options.toolLog
  return worker
}

export function createSessionWorker(bot, options) {
  return createWorker(bot, {
    ...options,
    kind: 'session',
    dispatchId: `session:${bot.id}:${options.chatId}`,
    homeChat: false,
    agentIconSrc: options.agentIconSrc ?? 'assets/agent-icons/opencode.png',
    workspaceLabel: options.workspaceLabel ?? 'team-flow-cockpit'
  })
}

export function createItem(options) {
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
  if (options.question) item.question = options.question
  if (options.questionPreview) item.questionPreview = options.questionPreview
  return item
}

export function createSnapshot(options) {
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

export function scenarioBase(id, title, purpose, width, theme, lang) {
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
