// Worker do Team Flow Cockpit (trusted-worker). Agrega bots (~/.orca/bots), itens e workers
// (CLI `orca ... --json`, com cache), monta o snapshot via graph-builder e alimenta os painéis,
// a barra de status e as notificações. A ativação NÃO chama o CLI: o primeiro snapshot só é
// montado no primeiro uso (request, evento, comando ou timer de segurança).
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
import {
  clearAvatarCache,
  isIgnoredBot,
  loadBotRecords,
  mergeBotRecords,
  modelLabelFor
} from './data/bot-fs-reader'
import { readModelContextLimits } from './data/model-context'
import { loadLocalOverlay } from './data/local-overlay'
import { loadRemoteBotRecords } from './data/remote-bot-avatars'
import { buildSnapshot, isActiveWorker } from './data/graph-builder'
import { toJsonSnapshot } from './data/json-snapshot'
import { clearOpencodeConfigCache, readOpencodeGlobalModel } from './data/opencode-config'
import {
  CLI_CONCURRENCY,
  botServerLabel,
  mapWithConcurrency,
  type CliScope,
  type OrcaCliBridge
} from './data/orca-cli-bridge'
import {
  clearLocalUsageCaches,
  emptyLocalUsageSnapshot,
  readLocalUsage,
  type LocalUsageReadOptions
} from './data/local-usage'
import { compactModelLabel, resolveThresholds } from './data/view-helpers'
import {
  buildMemoryDiagnosticsResult,
  memoryDiagnosticsFailureSide,
  memoryDiagnosticsSide
} from './data/system-metrics'
import type { WorkerAlertTracker } from './data/worker-alerts'
import { goHomeBack, type OpenHost } from './data/open-actions'
import {
  DEFAULT_REFRESH_SECONDS,
  MAX_WORKER_SHOWS,
  activityWorkerMetaFor,
  annotateWorkersDisk,
  annotateWorktreesDisk,
  bridge,
  clearRemoteAvatarErrorLogs,
  collectBotModelSources,
  collectTaskSessionIds,
  enrichBotChatsWithSessionModels,
  environmentDetail,
  normalizeLocalWorker,
  normalizeLocalWorktree,
  normalizeRemoteWorker,
  normalizeRemoteWorktree,
  readSettings,
  recordMatchesBotKeys,
  reportRemoteAvatarError,
  resolveEffectiveTargetEnvironment,
  roundDetailsMemoryCache,
  systemMetrics,
  transcriptIndexCache,
  workerAlertTracker,
  workerCapWarnings,
  workerRuntime,
  worktreePathFromId,
  workingBotNames,
  type GatherDependencies,
  type Settings
} from './worker/context'
import {
  MAX_POST_BYTES,
  currentWireSnapshot,
  degradationWarningLines,
  fallbackSnapshot,
  prepareSnapshotCandidate,
  publishSnapshot,
  signatureOf,
  type PreparedSnapshotPush
} from './worker/snapshot-publish'
import {
  collectDoneHistory,
  deliverWorkerAlertNotifications,
  workerAlertSettings,
  type DoneHistoryBotTarget,
  type DoneHistoryDependencies
} from './worker/history-alerts'
import {
  handleActivatePairedServerRequest,
  handleActivityDetailRequest,
  handleAlertsSnoozeRequest,
  handleAssetsBotsRequest,
  handleHostsListPairedRequest,
  handleItemDetailsRequest,
  handleItemInsightsRequest,
  handleOpenBotRequest,
  handleOpenWorkspaceRequest,
  handleRoundDetailsRequest,
  handleTerminalFocusRequest,
  handleTerminalPeekRequest,
  handleWorkerReportRequest,
  type RoundDetailsHandlerDeps
} from './worker/rpc-handlers'
import type {
  BotFsRecord,
  BotMeta,
  ItemDetailsPayload,
  LocalOverlay,
  LocalUsageSnapshot,
  MemoryDiagnosticsSide,
  RawAgentInfo,
  RawBotChat,
  RawItem,
  RawWorker,
  RawWorktree,
  TelemetrySnapshot,
  WorkerShowInfo
} from './types'

const DEBOUNCE_MS = 350
const EVENT_COALESCE_MS = 4_000
/** Teto suave de `bot chats` para bots não vivos (bots vivos nunca são cortados). */
export const MAX_BOT_CHATS = 24

let refreshing: Promise<TelemetrySnapshot> | null = null
let forcePending = false
let pendingEventRefresh = false
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let eventWindowStartedAt: number | null = null
let lastEventRefreshAt = 0
let timer: ReturnType<typeof setTimeout> | null = null
let timerStarted = false
let refreshSeconds = DEFAULT_REFRESH_SECONDS
let disposables: Array<{ dispose(): void }> = []

export async function gather(
  orca: OrcaWorkerApi,
  settings: Settings,
  force: boolean,
  deps: GatherDependencies = {}
): Promise<TelemetrySnapshot> {
  const remoteLoader = deps.loadRemoteBotRecords ?? loadRemoteBotRecords
  const readUsage = deps.readLocalUsage ?? readLocalUsage
  const loadRemoteRecords: (
    targetEnvironment: string,
    options: { force: boolean }
  ) => Promise<BotFsRecord[]> = (targetEnvironment, options) =>
    remoteLoader(targetEnvironment, {
      ...options,
      onError: (info) => reportRemoteAvatarError(orca, info)
    })
  return gatherWithDependencies(
    orca,
    settings,
    force,
    deps.bridge ?? bridge,
    deps.loadBotRecords ?? loadBotRecords,
    loadRemoteRecords,
    deps.loadLocalOverlay ?? loadLocalOverlay,
    deps.readOpencodeGlobalModel ?? readOpencodeGlobalModel,
    deps.alertTracker ?? workerAlertTracker,
    deps.now ?? (() => Date.now()),
    (options) => readUsage(options),
    deps.resolveModelContextLimits ?? ((sources) => readModelContextLimits(sources))
  )
}

async function gatherWithDependencies(
  orca: OrcaWorkerApi,
  settings: Settings,
  force: boolean,
  bridge: OrcaCliBridge,
  readBotRecords: () => Promise<BotFsRecord[]>,
  loadRemoteBotRecords: (
    targetEnvironment: string,
    options: { force: boolean }
  ) => Promise<BotFsRecord[]>,
  readOverlay: typeof loadLocalOverlay,
  readGlobalModel: () => Promise<string | null>,
  alertTracker: WorkerAlertTracker,
  readNow: () => number,
  readUsage: (options: LocalUsageReadOptions) => Promise<LocalUsageSnapshot>,
  readContextLimits: (
    sources: readonly string[]
  ) => Promise<Record<string, number>> | Record<string, number>
): Promise<TelemetrySnapshot> {
  const now = readNow()
  const overlayPath = (settings.localOverlayPath || settings.localConfigPath || '').trim()
  const overlay = await readOverlay({
    configPath: overlayPath || undefined
  }).catch(() => ({} as LocalOverlay))
  const thresholds = resolveThresholds(settings, overlay)
  const effectiveTargetEnvironment = resolveEffectiveTargetEnvironment(
    settings.targetEnvironment,
    overlay.targetEnvironment
  )
  bridge.configure(effectiveTargetEnvironment, settings.includeLocalBots, settings.cliPath ?? '')
  const remoteTarget = effectiveTargetEnvironment.trim()
  const remoteAvatarsEnabled = remoteTarget !== '' && remoteTarget.toLowerCase() !== 'local'
  const effectiveRemoteLabel = remoteAvatarsEnabled
    ? overlay.remoteLabel?.trim() || settings.remoteLabel.trim() || remoteTarget
    : ''
  const effectiveOwnerName = overlay.ownerName?.trim() || settings.ownerName.trim() || ''
  const readAgents = (): Promise<RawAgentInfo[]> => {
    const listAgents = (bridge as { agentList?: (force?: boolean) => Promise<RawAgentInfo[]> })
      .agentList
    return typeof listAgents === 'function'
      ? listAgents.call(bridge, force).catch(() => [] as RawAgentInfo[])
      : Promise.resolve([] as RawAgentInfo[])
  }
  const [
    diskRecords,
    remoteRecords,
    botListOutcome,
    rawWorkers,
    rawWorktrees,
    remoteHostId,
    opencodeGlobalModel,
    orcaAgents
  ] = await Promise.all([
    readBotRecords().catch(() => []),
    remoteAvatarsEnabled
      ? loadRemoteBotRecords(effectiveTargetEnvironment, { force }).catch(
          () => [] as BotFsRecord[]
        )
      : Promise.resolve([] as BotFsRecord[]),
    bridge
      .botList(force)
      .then((value) => ({ ok: true, value }))
      .catch(() => ({ ok: false, value: [] })),
    bridge.workerList(force).catch(() => [] as RawWorker[]),
    bridge.worktreePs(force).catch(() => [] as RawWorktree[]),
    bridge.remoteHostId(force).catch(() => null),
    readGlobalModel().catch(() => null),
    readAgents()
  ])

  const workers = annotateWorkersDisk(
    rawWorkers.map((raw) =>
      bridge.workerScopeFor(raw.dispatchId) === 'remote'
        ? normalizeRemoteWorker(raw, remoteHostId, effectiveTargetEnvironment)
        : normalizeLocalWorker(raw)
    )
  )
  const remoteDetail = environmentDetail(effectiveTargetEnvironment)
  const worktrees = annotateWorktreesDisk(
    rawWorktrees.map((tree) =>
      bridge.worktreeScopeFor(tree.worktreeId) === 'remote'
        ? normalizeRemoteWorktree(tree, remoteHostId, effectiveTargetEnvironment)
        : normalizeLocalWorktree(tree, process.platform, remoteHostId, remoteDetail)
    )
  )

  const botList = botListOutcome.value.filter((entry) => !isIgnoredBot(entry))
  const botListOk = botListOutcome.ok
  const localBotListFallback = bridge.botListLocalFailed()
  const targetHostId = remoteHostId && remoteHostId !== 'local' ? remoteHostId : undefined
  const botMeta: BotMeta[] = botList.map((entry) => {
    const scope = bridge.botScopeFor(entry.name, entry.id)
    const environmentSelector = bridge.botEnvironmentFor(entry.name, entry.id)
    const serverEnvironment = botServerLabel(entry)
    const sameAsTarget =
      Boolean(environmentSelector) &&
      environmentSelector!.toLowerCase() === remoteTarget.toLowerCase()
    const remoteHost =
      scope === 'local'
        ? 'local'
        : sameAsTarget && targetHostId
          ? targetHostId
          : environmentSelector
            ? environmentSelector.startsWith('runtime:') || environmentSelector.startsWith('ssh:')
              ? environmentSelector
              : `runtime:${environmentSelector}`
            : undefined
    const hostEnvironment =
      scope === 'local'
        ? undefined
        : serverEnvironment ||
          environmentSelector ||
          environmentDetail(effectiveTargetEnvironment)
    const hostDetail = hostEnvironment
    return {
      id: entry.id,
      name: entry.name,
      agent: entry.agent,
      specialty: entry.specialty,
      ...(entry.avatar != null ? { avatar: entry.avatar } : {}),
      ...(entry.avatarColor != null ? { avatarColor: entry.avatarColor } : {}),
      chatsCount: entry.chats?.count,
      ...(entry.paused != null ? { paused: entry.paused } : {}),
      ...(Array.isArray(entry.linked) ? { linked: entry.linked } : {}),
      ...(remoteHost ? { hostId: remoteHost } : {}),
      hostKind: scope === 'local' ? 'local' : 'ssh',
      ...(hostDetail ? { hostDetail } : {}),
      ...(hostEnvironment ? { hostEnvironment } : {})
    }
  })

  const records = mergeBotRecords(diskRecords, botMeta, {
    botListOk,
    localBotListFallback,
    remoteRecords
  })

  // Escopo explícito por bot, indexado por chave inequívoca (`bot.id` e `${scope}:${name}`):
  // homônimos entre escopos nunca compartilham escopo/itens/chats.
  const scopeByBot = new Map<string, CliScope>()
  if (botListOk) {
    for (const entry of botList) {
      const scope = bridge.botScopeFor(entry.name, entry.id)
      if (entry.id) scopeByBot.set(entry.id, scope)
      scopeByBot.set(`${scope}:${entry.name}`, scope)
    }
    for (const record of records) {
      if (localBotListFallback && record.hostKind === 'local') {
        scopeByBot.set(record.id, 'local')
        scopeByBot.set('local:' + record.name, 'local')
        continue
      }
      if (scopeByBot.has(record.id)) continue
      const matched =
        botList.find((entry) => entry.id === record.id) ??
        botList.find((entry) => entry.name.toLowerCase() === record.name.toLowerCase())
      if (matched) scopeByBot.set(record.id, bridge.botScopeFor(matched.name, matched.id))
    }
  } else {
    for (const record of records) {
      scopeByBot.set(record.id, 'local')
      scopeByBot.set(`local:${record.name}`, 'local')
    }
  }
  const scopeForRecord = (record: (typeof records)[number]): CliScope | undefined =>
    scopeByBot.get(record.id)

  const workingNames = workingBotNames(worktrees)
  // Bots vivos (por id, nome ou pasta) nunca são cortados no teto: se um remetente ativo
  // precisa de resolução, seus chats seguem sendo consultados. Sessões já conhecidas são
  // reaproveitadas no mapa `sessionBots` sem novos spawns; os demais bots entram no teto
  // restante para o card exibir o modelo do chat (Home/vivo) em vez de um default antigo.
  const workingTargets = records.filter((record) => recordMatchesBotKeys(record, workingNames))
  const workingTargetSet = new Set(workingTargets)
  const knownSessionBotIds = new Set(
    Object.values(workerRuntime.cached?.sessionBots ?? {}).map((entry) => entry.botId.trim().toLowerCase())
  )
  const knownTargets = records
    .filter(
      (record) =>
        !workingTargetSet.has(record) &&
        knownSessionBotIds.has(record.id.trim().toLowerCase())
    )
    .slice(0, MAX_BOT_CHATS)
  const knownTargetSet = new Set(knownTargets)
  // O card do bot exibe o modelo do chat (Home/vivo) de cada bot; chats fechados trazem o
  // modelo salvo (`--all`), então os demais bots entram enquanto houver espaço no teto.
  const remainingTargets = records
    .filter((record) => !workingTargetSet.has(record) && !knownTargetSet.has(record))
    .slice(0, Math.max(0, MAX_BOT_CHATS - knownTargets.length))
  const chatTargets = [...workingTargets, ...knownTargets, ...remainingTargets]
  const chatLists = await mapWithConcurrency(chatTargets, CLI_CONCURRENCY, (record) =>
    bridge
      .botChats(record.name, force, scopeForRecord(record), record.id)
      .catch(() => [] as RawBotChat[])
  )
  const botChats: Record<string, RawBotChat[]> = {}
  chatTargets.forEach((record, index) => {
    botChats[record.id] = chatLists[index] ?? []
  })
  // Rodadas do card cobrem todos os chats do bot (Home + `--chat new`, abertos ou fechados):
  // a seleção de telemetria por atividade real escolhe o chat mais recente com dados válidos.
  const candidateChatIds: string[] = []
  const seenCandidateChatIds = new Set<string>()
  const addCandidateChatId = (chatIdRaw: string | undefined): void => {
    const chatId = (chatIdRaw ?? '').trim()
    if (!chatId) return
    const key = chatId.toLowerCase()
    if (seenCandidateChatIds.has(key)) return
    seenCandidateChatIds.add(key)
    candidateChatIds.push(chatId)
  }
  const homeChatIds: string[] = []
  const seenHomeChatIds = new Set<string>()
  const addHomeChatId = (chatIdRaw: string | undefined): void => {
    const chatId = (chatIdRaw ?? '').trim()
    if (!chatId) return
    const key = chatId.toLowerCase()
    if (seenHomeChatIds.has(key)) return
    seenHomeChatIds.add(key)
    homeChatIds.push(chatId)
  }
  for (const chatList of Object.values(botChats)) {
    for (const chat of chatList) {
      addCandidateChatId(chat?.id)
      const title = (chat?.title ?? '').trim().toLowerCase()
      const homeFlag: boolean | null | undefined = chat?.home
      const isHome =
        homeFlag === true ||
        ((homeFlag === undefined || homeFlag === null) &&
          (title === 'home' || title === 'home chat'))
      if (isHome) {
        addHomeChatId(chat?.id)
        addHomeChatId(chat?.orcaSessionId ?? undefined)
      }
    }
  }
  const activeWorkers = workers.filter(isActiveWorker)
  const botMetaById = new Map(botMeta.map((meta) => [meta.id, meta]))
  const knownBots = records.map((record) => {
    const chats = botChats[record.id] ?? []
    const sessionIds: string[] = []
    for (const chat of chats) {
      for (const value of [chat.id, chat.orcaSessionId]) {
        const id = (value ?? '').trim()
        if (id && !sessionIds.includes(id)) sessionIds.push(id)
      }
    }
    const homeChat = chats.find((chat) => chat.home === true) ?? chats[0]
    const homeChatId = (homeChat?.id ?? '').trim()
    const hostId = (botMetaById.get(record.id)?.hostId ?? '').trim()
    return {
      id: record.id,
      name: record.name,
      folder: record.folder,
      ...(homeChatId ? { chatId: homeChatId } : {}),
      ...(hostId ? { hostId } : {}),
      ...(sessionIds.length > 0 ? { sessionIds } : {})
    }
  })
  const workerMeta = activityWorkerMetaFor(workers, worktrees)
  const taskSessionIds = collectTaskSessionIds(botChats, worktrees, workers)
  const localUsagePromise = readUsage({
    now,
    chatIds: candidateChatIds,
    ...(homeChatIds.length > 0 ? { homeChatIds } : {}),
    taskSessionIds,
    knownBots,
    workerMeta,
    ...(workerRuntime.cached?.sessionBots ? { sessionBots: workerRuntime.cached.sessionBots } : {}),
    activeWorkers: activeWorkers.map((worker) => ({
      dispatchId: worker.dispatchId,
      ...(worker.agent ? { agent: worker.agent } : {})
    }))
  }).catch(() => emptyLocalUsageSnapshot())

  const itemLists = await mapWithConcurrency(records, CLI_CONCURRENCY, (record) =>
    bridge
      .botItems(record.name, force, scopeForRecord(record), record.id)
      .catch(() => [] as RawItem[])
  )
  const itemsByBotName: Record<string, RawItem[]> = {}
  records.forEach((record, index) => {
    itemsByBotName[record.id] = itemLists[index] ?? []
  })

  const showTargets = activeWorkers.slice(0, MAX_WORKER_SHOWS)
  const shows = await Promise.all(
    showTargets.map((worker) => bridge.workerShow(worker.dispatchId, force).catch(() => null))
  )
  const workerShows: Record<string, WorkerShowInfo> = {}
  shows.forEach((show) => {
    if (show) workerShows[show.dispatchId] = show
  })
  const gatherWarnings = workerCapWarnings(
    rawWorkers.length,
    activeWorkers.length,
    bridge.workerListPaginationWarning()
  )

  const pairedServers =
    records.length === 0 && typeof bridge.listPairedServers === 'function'
      ? await bridge.listPairedServers(force).catch(() => [])
      : []

  const localUsage = await localUsagePromise
  enrichBotChatsWithSessionModels(botChats, localUsage.sessionModels)
  const modelSources = collectBotModelSources(records, botChats)
  const resolvedContextLimits =
    modelSources.length > 0
      ? await Promise.resolve(readContextLimits(modelSources)).catch(
          () => ({} as Record<string, number>)
        )
      : {}
  const modelContextLimits: Record<string, number> = { ...resolvedContextLimits }
  for (const source of modelSources) {
    const limit = resolvedContextLimits[source]
    if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) continue
    const compact = compactModelLabel(modelLabelFor(source))
    if (compact && modelContextLimits[compact] === undefined) modelContextLimits[compact] = limit
  }
  const snapshot = buildSnapshot({
    now,
    showDoneHours: settings.showDoneHours,
    bots: records,
    botMeta,
    itemsByBotName,
    workers,
    worktrees,
    workerShows,
    botChats,
    ...(orcaAgents.length > 0 ? { orcaAgents } : {}),
    ...(workerRuntime.cached?.sessionBots ? { previousSessionBots: workerRuntime.cached.sessionBots } : {}),
    opencodeGlobalModel,
    localOverlay: overlay,
    localUsage,
    activityFeed: localUsage.activityFeed ?? [],
    ...(Object.keys(modelContextLimits).length > 0 ? { modelContextLimits } : {}),
    ...(effectiveOwnerName ? { ownerName: effectiveOwnerName } : {}),
    ...(effectiveRemoteLabel ? { remoteLabel: effectiveRemoteLabel } : {})
  })
  workerRuntime.lastFullSessionBots = snapshot.sessionBots ? { ...snapshot.sessionBots } : null
  if (settings.language) snapshot.language = settings.language
  snapshot.thresholds = thresholds
  if (pairedServers.length > 0) snapshot.pairedServers = pairedServers
  if (gatherWarnings.length > 0) {
    snapshot.warnings = [...(snapshot.warnings ?? []), ...gatherWarnings]
  }
  const diagnostics = bridge.diagnostics()
  if (diagnostics) snapshot.diagnostics = diagnostics
  const degradation = bridge.degradation()
  if (degradation.degraded) {
    snapshot.degradation = degradation
    snapshot.warnings = [...(snapshot.warnings ?? []), ...degradationWarningLines(degradation)]
  }
  snapshot.systemMetrics = systemMetrics.sample(Date.now())
  const alertSettings = workerAlertSettings(settings)
  const alertsNow = readNow()
  snapshot.alertsState = alertTracker.getAlertsState(alertSettings, alertsNow)
  const workerAlerts = alertTracker.evaluate({
    snapshot,
    settings: alertSettings,
    thresholds: snapshot.thresholds,
    now: alertsNow
  })
  if (workerAlerts.length > 0) {
    await deliverWorkerAlertNotifications(orca, settings, workerAlerts)
  }
  workerRuntime.latestSnapshot = snapshot
  return snapshot
}

export interface EventThrottleDeadline {
  windowStartedAt: number
  deadlineAt: number
  delayMs: number
}

/**
 * Throttle com prazo máximo: primeiro evento agenda +350ms; eventos contínuos podem
 * empurrar o deadline, mas nunca além de 4s do primeiro evento da janela.
 */
export function computeEventDeadline(
  windowStartedAt: number | null,
  now: number,
  delayMs = DEBOUNCE_MS,
  maxWindowMs = EVENT_COALESCE_MS
): EventThrottleDeadline {
  const start = windowStartedAt ?? now
  const deadlineAt = Math.min(now + delayMs, start + maxWindowMs)
  return {
    windowStartedAt: start,
    deadlineAt,
    delayMs: Math.max(0, deadlineAt - now)
  }
}

/** Decisão pura de refresh pendente: `force` em voo agenda nova rodada forçada. */
export function pendingRefreshDecision(
  forcePendingFlag: boolean,
  eventPendingFlag: boolean
): { run: boolean; force: boolean } {
  return { run: forcePendingFlag || eventPendingFlag, force: forcePendingFlag }
}


function scheduleNextTick(orca: OrcaWorkerApi): void {
  if (timer) clearTimeout(timer)
  const scheduledGeneration = workerRuntime.generation
  timer = setTimeout(() => {
    if (scheduledGeneration !== workerRuntime.generation) return
    void refresh(orca, false)
      .catch(() => undefined)
      .finally(() => {
        if (scheduledGeneration === workerRuntime.generation) scheduleNextTick(orca)
      })
  }, refreshSeconds * 1000)
  if (typeof timer.unref === 'function') timer.unref()
}

function refresh(
  orca: OrcaWorkerApi,
  force: boolean,
  options: { fromEvent?: boolean } = {}
): Promise<TelemetrySnapshot> {
  if (refreshing) {
    if (force) forcePending = true
    else if (options.fromEvent) pendingEventRefresh = true
    return refreshing
  }
  const requestGeneration = workerRuntime.generation
  const baseTask = (async () => {
    let currentForce = force
    let lastSnapshot: TelemetrySnapshot = toJsonSnapshot(workerRuntime.cached ?? fallbackSnapshot())
    try {
      for (;;) {
        if (requestGeneration !== workerRuntime.generation) {
          return currentWireSnapshot(lastSnapshot)
        }
        const settings = await readSettings(orca)
        if (requestGeneration !== workerRuntime.generation) {
          return currentWireSnapshot(lastSnapshot)
        }
        refreshSeconds = settings.refreshIntervalSeconds
        ensureTimer(orca)
        const snapshot = await gather(orca, settings, currentForce)
        if (requestGeneration !== workerRuntime.generation) {
          return currentWireSnapshot(lastSnapshot)
        }
        lastSnapshot = await publishSnapshot(orca, snapshot)
        if (requestGeneration !== workerRuntime.generation) {
          return currentWireSnapshot(lastSnapshot)
        }
        const next = pendingRefreshDecision(forcePending, pendingEventRefresh)
        forcePending = false
        pendingEventRefresh = false
        if (!next.run) break
        currentForce = next.force
      }
      return currentWireSnapshot(lastSnapshot)
    } finally {
      forcePending = false
      pendingEventRefresh = false
    }
  })()
  let task: Promise<TelemetrySnapshot>
  task = baseTask.finally(() => {
    if (refreshing === task) refreshing = null
  })
  refreshing = task
  return task
}

function ensureTimer(orca: OrcaWorkerApi): void {
  if (timerStarted) return
  timerStarted = true
  scheduleNextTick(orca)
}

function onRelevantEvent(orca: OrcaWorkerApi, eventName: string): void {
  ensureTimer(orca)
  bridge.invalidateEventCaches(eventName)
  const now = Date.now()
  const schedule = computeEventDeadline(eventWindowStartedAt, now)
  eventWindowStartedAt = schedule.windowStartedAt
  if (debounceTimer) clearTimeout(debounceTimer)
  const scheduledGeneration = workerRuntime.generation
  debounceTimer = setTimeout(() => {
    if (scheduledGeneration !== workerRuntime.generation) return
    debounceTimer = null
    eventWindowStartedAt = null
    lastEventRefreshAt = Date.now()
    void refresh(orca, false, { fromEvent: true }).catch(() => undefined)
  }, schedule.delayMs)
  if (typeof debounceTimer.unref === 'function') debounceTimer.unref()
}

export function getWorkerLifecycleState(): {
  generation: number
  revision: number
  timerStarted: boolean
  timerActive: boolean
  debounceActive: boolean
  cached: boolean
  lastSignature: string
  previousNeedsYou: string[] | null
  refreshing: boolean
  forcePending: boolean
  pendingEventRefresh: boolean
  listeners: number
  pendingWarnings: string[]
} {
  return {
    generation: workerRuntime.generation,
    revision: workerRuntime.revision,
    timerStarted,
    timerActive: timer !== null,
    debounceActive: debounceTimer !== null,
    cached: workerRuntime.cached !== null,
    lastSignature: workerRuntime.lastSignature,
    previousNeedsYou: workerRuntime.previousNeedsYou ? [...workerRuntime.previousNeedsYou] : null,
    refreshing: refreshing !== null,
    forcePending,
    pendingEventRefresh,
    listeners: disposables.length,
    pendingWarnings: [...workerRuntime.pendingWarnings]
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  workerRuntime.generation += 1
  bridge.setLogger((line) => {
    try {
      orca.log(line)
    } catch {
      // log do host indisponível: o diagnostics já carrega o resumo.
    }
  })
  const track = <T extends { dispose(): void }>(disposable: T): T => {
    disposables.push(disposable)
    return disposable
  }

  track(
    orca.panels.handle('snapshot:initial', async () => {
      if (workerRuntime.cached) {
        ensureTimer(orca)
        return currentWireSnapshot(workerRuntime.cached)
      }
      return refresh(orca, false)
    })
  )

  track(
    orca.panels.handle('snapshot:refresh', async (input) => {
      return refresh(orca, Boolean(input?.force) || workerRuntime.cached === null)
    })
  )

  const host = orca.host as unknown as OpenHost
  const log = (line: string) => {
    try {
      orca.log(line)
    } catch {
      // log do host indisponível: a ação ainda devolve o fallback ao painel.
    }
  }
  track(
    orca.panels.handle('action:open-bot', async (input) => handleOpenBotRequest(orca, input))
  )
  track(orca.panels.handle('action:home-back', async (input) => goHomeBack(host, input, log)))
  track(
    orca.panels.handle('action:open-workspace', async (input) =>
      handleOpenWorkspaceRequest(orca, input)
    )
  )
  track(
    orca.panels.handle('action:terminal-peek', async (input) =>
      handleTerminalPeekRequest(orca, input)
    )
  )
  track(
    orca.panels.handle('action:terminal-focus', async (input) =>
      handleTerminalFocusRequest(orca, input)
    )
  )
  track(
    orca.panels.handle('action:worker-report', async (input) =>
      handleWorkerReportRequest(input)
    )
  )
  track(
    orca.panels.handle('action:item-insights', async (input) =>
      handleItemInsightsRequest(input)
    )
  )
  track(
    orca.panels.handle('assets:bots', async (input?: unknown) =>
      handleAssetsBotsRequest(input, (force) => refresh(orca, force))
    )
  )
  track(
    orca.panels.handle('activity:detail', async (input) =>
      handleActivityDetailRequest(input)
    )
  )
  track(
    orca.panels.handle('item:details', async (input) => handleItemDetailsRequest(input))
  )
  track(
    orca.panels.handle('rounds:details', async (input) =>
      handleRoundDetailsRequest(input)
    )
  )
  track(
    orca.panels.handle('hosts:list-paired', async () => handleHostsListPairedRequest(orca))
  )
  track(
    orca.panels.handle('settings:activate-paired-server', async (input) =>
      handleActivatePairedServerRequest(orca, input, (force) => refresh(orca, force))
    )
  )

  track(
    orca.panels.handle('action:diagnostics-memory', async () => {
      const settings = await readSettings(orca)
      const overlayPath = (settings.localOverlayPath || settings.localConfigPath || '').trim()
      const overlay = await loadLocalOverlay({
        configPath: overlayPath || undefined
      }).catch(() => ({}))
      const measuredAtMs = Date.now()
      const effectiveTargetEnvironment = resolveEffectiveTargetEnvironment(
        settings.targetEnvironment,
        overlay.targetEnvironment
      )
      bridge.configure(effectiveTargetEnvironment, settings.includeLocalBots, settings.cliPath ?? '')
      const configuredTarget = effectiveTargetEnvironment.trim()
      const remoteConfigured =
        configuredTarget !== '' && configuredTarget.toLowerCase() !== 'local'
      const remoteEnvironment = remoteConfigured ? configuredTarget : ''
      const remoteDisplayName =
        overlay.remoteLabel?.trim() || settings.remoteLabel.trim() || configuredTarget || 'Remoto'
      if (remoteConfigured) {
        const [localOutcome, remoteOutcome] = await Promise.allSettled([
          bridge.diagnosticsMemory(null),
          bridge.diagnosticsMemory(configuredTarget)
        ])
        const local: MemoryDiagnosticsSide =
          localOutcome.status === 'fulfilled'
            ? memoryDiagnosticsSide(localOutcome.value)
            : memoryDiagnosticsFailureSide(localOutcome.reason, 'Orca local')
        const remote: MemoryDiagnosticsSide =
          remoteOutcome.status === 'fulfilled'
            ? memoryDiagnosticsSide(remoteOutcome.value)
            : memoryDiagnosticsFailureSide(remoteOutcome.reason, remoteDisplayName)
        return buildMemoryDiagnosticsResult({
          local,
          remote,
          remoteEnvironment,
          measuredAtMs
        })
      }
      const localOutcome = await Promise.allSettled([bridge.diagnosticsMemory(null)])
      const localSide = localOutcome[0]
      const local: MemoryDiagnosticsSide =
        localSide.status === 'fulfilled'
          ? memoryDiagnosticsSide(localSide.value)
          : memoryDiagnosticsFailureSide(localSide.reason, 'Orca local')
      const remote: MemoryDiagnosticsSide =
        memoryDiagnosticsFailureSide(new Error('remote environment not configured'), 'Ambiente remoto')
      return buildMemoryDiagnosticsResult({
        local,
        remote,
        remoteEnvironment,
        measuredAtMs
      })
    })
  )

  track(
    orca.panels.handle('action:items-history', async (input) => {
      try {
        const settings = await readSettings(orca)
        const overlayPath = (settings.localOverlayPath || settings.localConfigPath || '').trim()
        const overlay = await loadLocalOverlay({
          configPath: overlayPath || undefined
        }).catch(() => ({} as LocalOverlay))
        const effectiveTargetEnvironment = resolveEffectiveTargetEnvironment(
          settings.targetEnvironment,
          overlay.targetEnvironment
        )
        bridge.configure(effectiveTargetEnvironment, settings.includeLocalBots, settings.cliPath ?? '')
      } catch {
        // Configuração best-effort: collectDoneHistory devolve erro estruturado se a coleta falhar.
      }
      return collectDoneHistory(orca, input, { bridge })
    })
  )

  track(
    orca.panels.handle('action:alerts-snooze', async (input) =>
      handleAlertsSnoozeRequest(orca, input)
    )
  )

  track(
    orca.commands.register('team-flow.refresh', async () => {
      const snapshot = await refresh(orca, true)
      const needs = snapshot.summary.needsYou
      const active = snapshot.summary.activeWorkersLocal + snapshot.summary.activeWorkersSsh
      return `Snapshot atualizado: ${needs} pendência(s), ${active} worker(s) ativo(s).`
    })
  )

  for (const eventName of [
    'agent.status.changed',
    'workspace.created',
    'workspace.removed',
    'workspace.changed'
  ] as const) {
    track(orca.events.on(eventName, () => onRelevantEvent(orca, eventName)))
  }
}

export function deactivate(): void {
  workerRuntime.generation += 1
  if (timer) clearTimeout(timer)
  if (debounceTimer) clearTimeout(debounceTimer)
  timer = null
  debounceTimer = null
  timerStarted = false
  workerRuntime.cached = null
  workerRuntime.cachedWire = null
  workerRuntime.latestSnapshot = null
  workerRuntime.latestBotAssets = null
  workerRuntime.latestActivityDetails = new Map<string, string>()
  workerRuntime.latestItemDetails = new Map<string, ItemDetailsPayload>()
  workerRuntime.lastFullSessionBots = null
  workerAlertTracker.reset()
  workerRuntime.lastSignature = ''
  workerRuntime.previousNeedsYou = null
  refreshing = null
  forcePending = false
  pendingEventRefresh = false
  eventWindowStartedAt = null
  lastEventRefreshAt = 0
  workerRuntime.pendingWarnings = []
  clearRemoteAvatarErrorLogs()
  workerRuntime.lastActiveWorkers = 0
  workerRuntime.revision = 0
  for (const disposable of disposables) {
    try {
      disposable.dispose()
    } catch {
      // listener já removido pelo host: segue limpando o restante.
    }
  }
  disposables = []
  bridge.setLogger(null)
  bridge.invalidate()
  roundDetailsMemoryCache.clear()
  transcriptIndexCache.clear()
  clearLocalUsageCaches()
  systemMetrics.reset()
  clearOpencodeConfigCache()
  clearAvatarCache()
}

export {
  MAX_POST_BYTES,
  MAX_WORKER_SHOWS,
  prepareSnapshotCandidate,
  publishSnapshot,
  degradationWarningLines,
  signatureOf,
  worktreePathFromId,
  readSettings,
  workingBotNames,
  recordMatchesBotKeys,
  resolveEffectiveTargetEnvironment,
  normalizeLocalWorktree,
  workerCapWarnings,
  collectDoneHistory,
  handleRoundDetailsRequest
}
export type {
  Settings,
  GatherDependencies,
  PreparedSnapshotPush,
  DoneHistoryBotTarget,
  DoneHistoryDependencies,
  RoundDetailsHandlerDeps
}
