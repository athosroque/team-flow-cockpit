// Enriquecimento puro de tempo/tokens locais nos modelos do snapshot/Drawer.
// Sem `node:*`: pode ser usado pelo graph-builder, done-history e testes sem I/O.
import type {
  ActivityFeedEvent,
  DelegatedSessionUsage,
  DispatchUsage,
  DoneHistoryItem,
  ItemCostBreakdown,
  ItemTimelineNode,
  ItemUsage,
  LocalDispatchUsageRecord,
  LocalItemUsageRecord,
  LocalUsageSnapshot,
  ProviderTokenCostSlice,
  SessionTaskChecklist,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerToolLogState
} from '../types'
import { agentIconFor } from './agent-icons'
import {
  mergeLinkedDispatchIds,
  modelLabelForModelSource,
  resolveDispatchLifecycleState
} from './item-delegations'
import { engineLabel, isValidTimestampMs, workerStateLabel } from './view-helpers'
import { hasTokenUsage } from './usage-format'

function cloneRoundSeries(series: TokenRoundSeries | undefined): TokenRoundSeries | undefined {
  if (!series) return undefined
  return {
    rounds: series.rounds.map((round) => ({ ...round })),
    total: series.total,
    medianContext: series.medianContext,
    peakContext: series.peakContext,
    peakRound: series.peakRound,
    lastContext: series.lastContext,
    ...(typeof series.missCount === 'number' ? { missCount: series.missCount } : {}),
    ...(series.contextBoundary === true ? { contextBoundary: true } : {}),
    ...(series.clean === true ? { clean: true } : {}),
    ...(typeof series.clearedAtMs === 'number' ? { clearedAtMs: series.clearedAtMs } : {})
  }
}

function cloneCostSlice(slice: ProviderTokenCostSlice): ProviderTokenCostSlice {
  const tokens = cloneTokens(slice.tokens) ?? {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    reasoning: 0
  }
  return {
    tokens,
    ...(typeof slice.reportedCostUsd === 'number' && Number.isFinite(slice.reportedCostUsd)
      ? { reportedCostUsd: slice.reportedCostUsd }
      : {}),
    ...(typeof slice.estimatedCostUsd === 'number' && Number.isFinite(slice.estimatedCostUsd)
      ? { estimatedCostUsd: slice.estimatedCostUsd }
      : {}),
    pricedTokens: slice.pricedTokens,
    unpricedTokens: slice.unpricedTokens,
    pricingStatus: slice.pricingStatus,
    ...(Array.isArray(slice.unpricedModels)
      ? { unpricedModels: [...slice.unpricedModels] }
      : {}),
    ...(Array.isArray(slice.missingFields)
      ? { missingFields: [...slice.missingFields] }
      : {})
  }
}

function cloneCostBreakdown(
  breakdown: ItemCostBreakdown | undefined
): ItemCostBreakdown | undefined {
  if (!breakdown) return undefined
  const clone: ItemCostBreakdown = {
    ...(breakdown.opencode ? { opencode: cloneCostSlice(breakdown.opencode) } : {}),
    ...(breakdown.antigravity
      ? { antigravity: cloneCostSlice(breakdown.antigravity) }
      : {}),
    ...(breakdown.other ? { other: cloneCostSlice(breakdown.other) } : {}),
    ...(breakdown.sharedHomeExcluded === true ? { sharedHomeExcluded: true } : {}),
    ...(breakdown.sharedHomeExcluded === true
      ? {
          excludedHomeCount: Math.max(
            1,
            typeof breakdown.excludedHomeCount === 'number' &&
              Number.isFinite(breakdown.excludedHomeCount)
              ? Math.round(breakdown.excludedHomeCount)
              : 0
          )
        }
      : typeof breakdown.excludedHomeCount === 'number' &&
          Number.isFinite(breakdown.excludedHomeCount)
        ? { excludedHomeCount: breakdown.excludedHomeCount }
        : {})
  }
  return Object.keys(clone).length > 0 ? clone : undefined
}

function cloneTokens(tokens: TokenUsageSummary | undefined): TokenUsageSummary | undefined {
  if (!tokens) return undefined
  const clone: TokenUsageSummary = {
    input: tokens.input,
    output: tokens.output,
    cacheRead: tokens.cacheRead,
    cacheWrite: tokens.cacheWrite,
    reasoning: tokens.reasoning
  }
  if (typeof tokens.cost === 'number' && Number.isFinite(tokens.cost) && tokens.cost > 0) {
    clone.cost = tokens.cost
  }
  return clone
}

function resolveDispatchContextLimit(
  record: Pick<DispatchUsage, 'model'> | undefined,
  modelContextLimits: Record<string, number> | undefined
): number | undefined {
  if (!modelContextLimits) return undefined
  const model = (record?.model ?? '').trim()
  if (!model) return undefined
  const candidates = new Set<string>([model])
  const source = sessionModelSource(undefined, model)
  if (source) candidates.add(source)
  candidates.add(`opencode/${model}`)
  candidates.add(`antigravity/${model}`)
  candidates.add(`opencode-go/${model}`)
  return resolveModelContextLimitCandidates(modelContextLimits, candidates)
}

/** Copia apenas os campos públicos de uso de um dispatch (remove vínculo interno com item). */
export function publicDispatchUsage(
  record: LocalDispatchUsageRecord | DispatchUsage | undefined,
  options: {
    modelContextLimit?: number
    modelContextLimits?: Record<string, number>
  } = {}
): DispatchUsage | undefined {
  if (!record) return undefined
  const usage: DispatchUsage = {}
  if (typeof record.dispatchedAtMs === 'number') usage.dispatchedAtMs = record.dispatchedAtMs
  if (typeof record.completedAtMs === 'number') usage.completedAtMs = record.completedAtMs
  if (record.timingStatus) usage.timingStatus = record.timingStatus
  if (record.workerState) usage.workerState = record.workerState
  if (record.dispatchStatus) usage.dispatchStatus = record.dispatchStatus
  if (record.dockState) usage.dockState = record.dockState
  if (record.presence) usage.presence = record.presence
  if (record.model) usage.model = record.model
  if (record.effort) usage.effort = record.effort
  if (record.taskTitle) usage.taskTitle = record.taskTitle
  const tokens = cloneTokens(record.tokens)
  if (tokens) usage.tokens = tokens
  const rounds = cloneRoundSeries(record.rounds)
  if (rounds) usage.rounds = rounds
  if (record.tokensPartial) usage.tokensPartial = true
  const limit =
    typeof options.modelContextLimit === 'number' &&
    Number.isFinite(options.modelContextLimit) &&
    options.modelContextLimit > 0
      ? options.modelContextLimit
      : typeof record.modelContextLimit === 'number' &&
          Number.isFinite(record.modelContextLimit) &&
          record.modelContextLimit > 0
        ? record.modelContextLimit
        : resolveDispatchContextLimit(record, options.modelContextLimits)
  if (limit !== undefined) usage.modelContextLimit = limit
  return Object.keys(usage).length > 0 ? usage : undefined
}

function cloneDelegatedSession(session: DelegatedSessionUsage): DelegatedSessionUsage {
  const tokens = cloneTokens(session.tokens)
  const rounds = cloneRoundSeries(session.rounds)
  return {
    ...session,
    ...(tokens ? { tokens } : {}),
    ...(rounds ? { rounds } : {}),
    ...(session.workerDispatchIds ? { workerDispatchIds: [...session.workerDispatchIds] } : {})
  }
}

function itemUsageKey(ownerBotId: string, number: number): string {
  return `${ownerBotId.trim().toLowerCase()}#${number}`
}

function sessionModelSource(
  provider: string | undefined,
  model: string | undefined
): string | undefined {
  const cleanModel = (model ?? '').trim()
  if (!cleanModel) return undefined
  const rawProvider = (provider ?? '').trim().toLowerCase()
  const motor = rawProvider.startsWith('antigravity')
    ? 'antigravity'
    : rawProvider.startsWith('opencode')
      ? 'opencode'
      : rawProvider
  if (!motor) return cleanModel
  if (cleanModel.toLowerCase().startsWith(`${motor}/`)) return cleanModel
  return `${motor}/${cleanModel}`
}

function resolveModelContextLimitCandidates(
  modelContextLimits: Record<string, number> | undefined,
  candidates: Iterable<string>
): number | undefined {
  if (!modelContextLimits) return undefined
  for (const candidate of candidates) {
    const limit = modelContextLimits[candidate]
    if (typeof limit === 'number' && Number.isFinite(limit) && limit > 0) return limit
  }
  return undefined
}

function resolvePrincipalContextLimit(
  localUsage: LocalUsageSnapshot | undefined,
  chatId: string | undefined,
  modelContextLimits: Record<string, number> | undefined
): number | undefined {
  if (!localUsage || !modelContextLimits) return undefined
  const key = (chatId ?? '').trim().toLowerCase()
  if (!key) return undefined
  const info = localUsage.sessionModels?.[key]
  if (!info?.model) return undefined
  const source = sessionModelSource(info.provider, info.model)
  if (!source) return undefined
  const candidates = new Set<string>([source, info.model.trim()])
  if (!(info.provider ?? '').trim()) candidates.add(`opencode/${info.model.trim()}`)
  return resolveModelContextLimitCandidates(modelContextLimits, candidates)
}

function resolveDelegatedContextLimit(
  localUsage: LocalUsageSnapshot | undefined,
  session: DelegatedSessionUsage,
  modelContextLimits: Record<string, number> | undefined
): number | undefined {
  if (!modelContextLimits) return undefined
  const fromChat = resolvePrincipalContextLimit(localUsage, session.sessionId, modelContextLimits)
  if (fromChat !== undefined) return fromChat
  const model = (session.model ?? '').trim()
  if (!model) return undefined
  const candidates = new Set<string>([model])
  const source = sessionModelSource(undefined, model)
  if (source) candidates.add(source)
  candidates.add(`opencode/${model}`)
  candidates.add(`antigravity/${model}`)
  return resolveModelContextLimitCandidates(modelContextLimits, candidates)
}

/** Localiza o registro local do item por `(dono, número)` com fallback pelos dispatches ligados. */
export function findItemUsageRecord(
  localUsage: LocalUsageSnapshot | undefined,
  ownerBotId: string,
  number: number,
  linkedDispatches: readonly string[] = []
): LocalItemUsageRecord | undefined {
  if (!localUsage) return undefined
  const direct = localUsage.itemsByKey[itemUsageKey(ownerBotId, number)]
  if (direct) return direct
  for (const dispatchId of linkedDispatches) {
    const dispatch = localUsage.dispatches[dispatchId]
    if (!dispatch?.itemUid) continue
    const byUid = localUsage.itemsByUid[dispatch.itemUid]
    if (!byUid) continue
    if (byUid.number !== number) continue
    if (
      byUid.ownerBotId.trim().toLowerCase() !== ownerBotId.trim().toLowerCase() &&
      dispatch.itemNumber !== number
    ) {
      continue
    }
    return byUid
  }
  return undefined
}

/** Monta o `ItemUsage` público do snapshot/Drawer, com o mapa de dispatches do item. */
export function buildItemUsage(
  record: LocalItemUsageRecord,
  localUsage: LocalUsageSnapshot | undefined,
  linkedDispatches: readonly string[] = [],
  modelContextLimits?: Record<string, number>
): ItemUsage {
  const usage: ItemUsage = {}
  if (typeof record.createdAtMs === 'number') usage.createdAtMs = record.createdAtMs
  if (typeof record.closedAtMs === 'number') usage.closedAtMs = record.closedAtMs
  if (
    typeof record.executionStartedAtMs === 'number' &&
    Number.isFinite(record.executionStartedAtMs)
  ) {
    usage.executionStartedAtMs = record.executionStartedAtMs
  }
  if (
    typeof record.executionDurationMs === 'number' &&
    Number.isFinite(record.executionDurationMs) &&
    record.executionDurationMs >= 0
  ) {
    usage.executionDurationMs = record.executionDurationMs
  }
  if (
    typeof record.queueDurationMs === 'number' &&
    Number.isFinite(record.queueDurationMs) &&
    record.queueDurationMs >= 0
  ) {
    usage.queueDurationMs = record.queueDurationMs
  }
  if (record.timeStatus) usage.timeStatus = record.timeStatus
  const tokens = cloneTokens(record.tokens)
  if (tokens) usage.tokens = tokens
  if (record.tokensPartial) usage.tokensPartial = true
  if (record.principal) {
    const principalTokens = cloneTokens(record.principal.tokens)
    const principalRounds = cloneRoundSeries(record.principal.rounds)
    const principalLimit =
      typeof record.principal.modelContextLimit === 'number' &&
      Number.isFinite(record.principal.modelContextLimit) &&
      record.principal.modelContextLimit > 0
        ? record.principal.modelContextLimit
        : resolvePrincipalContextLimit(localUsage, record.principal.chatId, modelContextLimits)
    usage.principal = {
      ...(record.principal.chatId ? { chatId: record.principal.chatId } : {}),
      ...(principalTokens ? { tokens: principalTokens } : {}),
      ...(principalRounds ? { rounds: principalRounds } : {}),
      ...(principalLimit !== undefined ? { modelContextLimit: principalLimit } : {}),
      ...(record.principal.excludedSharedHome === true
        ? { excludedSharedHome: true }
        : {})
    }
  }
  const costBreakdown = cloneCostBreakdown(record.costBreakdown)
  if (costBreakdown) usage.costBreakdown = costBreakdown
  const dispatches: Record<string, DispatchUsage> = {}
  const ids = new Set<string>(record.dispatchIds ?? [])
  for (const id of linkedDispatches) ids.add(id)
  for (const id of ids) {
    const publicUsage = publicDispatchUsage(localUsage?.dispatches[id], { modelContextLimits })
    if (publicUsage) dispatches[id] = publicUsage
  }
  if (Object.keys(dispatches).length > 0) usage.dispatches = dispatches
  const sessions = (record.delegatedSessions ?? []).map((session) => {
    const cloned = cloneDelegatedSession(session)
    const limit =
      typeof cloned.modelContextLimit === 'number' &&
      Number.isFinite(cloned.modelContextLimit) &&
      cloned.modelContextLimit > 0
        ? cloned.modelContextLimit
        : resolveDelegatedContextLimit(localUsage, cloned, modelContextLimits)
    return limit !== undefined ? { ...cloned, modelContextLimit: limit } : cloned
  })
  if (sessions.length > 0) usage.delegatedSessions = sessions
  return usage
}

/** Copia o checklist de tarefas de uma sessão (`sessionId` lowercase), sem mutar a fonte local. */
export function sessionTaskChecklistFor(
  localUsage: LocalUsageSnapshot | undefined,
  sessionId: string | undefined | null
): SessionTaskChecklist | undefined {
  if (!localUsage || !sessionId) return undefined
  const key = sessionId.trim().toLowerCase()
  if (!key) return undefined
  const checklist = localUsage.sessionTasks?.[key]
  if (!checklist || !(checklist.total > 0)) return undefined
  return cloneTaskChecklist(checklist)
}

export function cloneTaskChecklist(checklist: SessionTaskChecklist): SessionTaskChecklist {
  return {
    done: checklist.done,
    total: checklist.total,
    ...(checklist.currentTitle !== undefined ? { currentTitle: checklist.currentTitle } : {}),
    ...(Array.isArray(checklist.steps)
      ? { steps: checklist.steps.map((step) => ({ title: step.title, status: step.status })) }
      : {}),
    ...(checklist.truncated === true ? { truncated: true } : {}),
    ...(checklist.summaryOnly === true ? { summaryOnly: true } : {}),
    ...(typeof checklist.updatedAtMs === 'number' && Number.isFinite(checklist.updatedAtMs)
      ? { updatedAtMs: checklist.updatedAtMs }
      : {}),
    ...(checklist.source ? { source: checklist.source } : {})
  }
}

/** Escolhe o checklist mais recente entre sessões candidatas (ex.: worker + chat paralelo). */
export function findSessionTaskChecklist(
  localUsage: LocalUsageSnapshot | undefined,
  sessionIds: readonly (string | undefined | null)[]
): SessionTaskChecklist | undefined {
  let chosen: SessionTaskChecklist | undefined
  for (const sessionId of sessionIds) {
    const candidate = sessionTaskChecklistFor(localUsage, sessionId)
    if (!candidate) continue
    if (
      !chosen ||
      (candidate.updatedAtMs ?? 0) > (chosen.updatedAtMs ?? 0)
    ) {
      chosen = candidate
    }
  }
  return chosen
}

/** Tokens acumulados do chat (Home/chat aberto) a partir do mapa `chatId -> tokens`. */
export function chatTokensFor(
  localUsage: LocalUsageSnapshot | undefined,
  chatId: string | undefined | null
): TokenUsageSummary | undefined {
  if (!localUsage || !chatId) return undefined
  const key = chatId.trim().toLowerCase()
  if (!key) return undefined
  return cloneTokens(localUsage.chatTokens[key])
}

/** Rodadas (assistant com tokens) da sessão nativa atual do chat; nunca usa sessão órfã. */
export function chatRoundsFor(
  localUsage: LocalUsageSnapshot | undefined,
  chatId: string | undefined | null
): TokenRoundSeries | undefined {
  if (!localUsage || !chatId) return undefined
  const key = chatId.trim().toLowerCase()
  if (!key) return undefined
  return cloneRoundSeries(localUsage.chatRounds?.[key])
}

/** Disponibilidade da fonte local do chat (`true` legível, `false` ausente/ilegível, `undefined` sem dado). */
export function chatTelemetryAvailableFor(
  localUsage: LocalUsageSnapshot | undefined,
  chatId: string | undefined | null
): boolean | undefined {
  if (!localUsage || !chatId) return undefined
  const key = chatId.trim().toLowerCase()
  if (!key) return undefined
  const value = localUsage.chatTelemetryAvailable?.[key]
  return typeof value === 'boolean' ? value : undefined
}

/** `true` quando o chat tem telemetria local válida (tokens, rodadas, sessão limpa ou transcript lido). */
export function chatHasLocalTelemetryFor(
  localUsage: LocalUsageSnapshot | undefined,
  chatId: string | undefined | null
): boolean {
  if (!localUsage || !chatId) return false
  const key = chatId.trim().toLowerCase()
  if (!key) return false
  const tokens = localUsage.chatTokens?.[key]
  if (tokens && hasTokenUsage(tokens)) return true
  const series = localUsage.chatRounds?.[key]
  if (series && (series.total > 0 || series.rounds.length > 0)) return true
  if (series?.clean === true) return true
  return localUsage.chatTelemetryAvailable?.[key] === true
}

/** Último timestamp real (ms UTC) das rodadas locais de um chat, quando houver. */
export function chatTelemetryLastAtMs(
  localUsage: LocalUsageSnapshot | undefined,
  chatId: string | undefined | null
): number | undefined {
  if (!localUsage || !chatId) return undefined
  const key = chatId.trim().toLowerCase()
  if (!key) return undefined
  const rounds = localUsage.chatRounds?.[key]?.rounds
  if (!Array.isArray(rounds)) return undefined
  let latest: number | undefined
  for (const round of rounds) {
    if (!round || !isValidTimestampMs(round.atMs)) continue
    if (latest === undefined || round.atMs > latest) latest = round.atMs
  }
  return latest
}

/** Último turno registrado da sessão do chat (`agent-session-domain.db`), em ms UTC. */
export function chatSessionLastTurnAtMs(
  localUsage: LocalUsageSnapshot | undefined,
  chatId: string | undefined | null
): number | undefined {
  if (!localUsage || !chatId) return undefined
  const key = chatId.trim().toLowerCase()
  if (!key) return undefined
  const value = localUsage.sessionModels?.[key]?.lastTurnAtMs
  return isValidTimestampMs(value) ? value : undefined
}

const MAX_PUBLIC_ACTIVITY_FEED = 25
const MAX_PUBLIC_TOOL_LOG_ENTRIES = 5

/** Copia pública do Feed Temporal (até 25 eventos, sem mutar a fonte local). */
export function activityFeedFor(
  localUsage: LocalUsageSnapshot | undefined,
  maxEvents = MAX_PUBLIC_ACTIVITY_FEED
): ActivityFeedEvent[] {
  const feed = localUsage?.activityFeed
  if (!Array.isArray(feed) || feed.length === 0) return []
  const limit = Number.isFinite(maxEvents) && maxEvents > 0 ? Math.floor(maxEvents) : MAX_PUBLIC_ACTIVITY_FEED
  return feed.slice(0, limit).map((event) => ({ ...event }))
}

/** Copia pública do mini-log de um dispatch ativo (até 5 entradas), se coletado. */
export function workerToolLogFor(
  localUsage: LocalUsageSnapshot | undefined,
  dispatchId: string | undefined | null
): WorkerToolLogState | undefined {
  const key = (dispatchId ?? '').trim()
  if (!localUsage || !key) return undefined
  const state = localUsage.workerToolLogs?.[key]
  if (!state) return undefined
  return {
    telemetryAvailable: state.telemetryAvailable === true,
    entries: (state.entries ?? []).slice(0, MAX_PUBLIC_TOOL_LOG_ENTRIES).map((entry) => ({ ...entry })),
    ...(typeof state.toolActiveDurationMs === 'number' &&
    Number.isFinite(state.toolActiveDurationMs)
      ? { toolActiveDurationMs: state.toolActiveDurationMs }
      : {})
  }
}

function delegatedAgentEngine(source: string | undefined): 'opencode' | 'antigravity' | 'other' {
  const value = (source ?? '').trim().toLowerCase()
  if (value.startsWith('antigravity') || value.startsWith('gemini')) return 'antigravity'
  if (value.startsWith('opencode')) return 'opencode'
  return 'other'
}

function buildDelegatedDoneTimelineNode(
  dispatchId: string,
  usage: DispatchUsage | undefined,
  order: number,
  worktreeExists?: boolean
): ItemTimelineNode {
  const state = resolveDispatchLifecycleState(usage)
  const stateLabel = state ? workerStateLabel(state) : '—'
  const failed = state === 'failed' || state === 'stopped'
  const agentSource = usage?.model
  const agent = delegatedAgentEngine(agentSource)
  const modelLabel = modelLabelForModelSource(usage?.model)
  const title = (usage?.taskTitle ?? '').trim()
  const timestampMs =
    typeof usage?.dispatchedAtMs === 'number'
      ? usage.dispatchedAtMs
      : typeof usage?.completedAtMs === 'number'
        ? usage.completedAtMs
        : undefined
  return {
    id: `worker:${dispatchId}`,
    kind: 'worker',
    order,
    title: `${engineLabel(agentSource ?? agent)} — ${dispatchId}${title ? ` · ${title}` : ''}`,
    subtitle: [title, stateLabel].filter(Boolean).join(' · ') || '—',
    badge: stateLabel,
    tone: failed ? 'failure' : 'worker',
    agent,
    agentIconSrc: agentSource ? agentIconFor(agentSource) : null,
    ...(modelLabel ? { modelLabel, modelStatus: 'standard' as const } : {}),
    ...(title ? { taskTitle: title } : {}),
    dispatchId,
    ...(worktreeExists !== undefined ? { worktreeExists } : {}),
    ...(timestampMs !== undefined ? { timestampMs } : {})
  }
}

/** Enriquecimento dos itens finalizados (DoneHistory) com tempo/tokens locais; remoto fica intocado. */
export function applyLocalUsageToDoneHistory(
  items: readonly DoneHistoryItem[],
  localUsage: LocalUsageSnapshot | undefined,
  modelContextLimits?: Record<string, number>
): DoneHistoryItem[] {
  if (!localUsage) return [...items]
  return items.map((item) => {
    if (item.hostKind === 'ssh') return item
    const existingDispatches = item.linkedDispatches ?? []
    const record = findItemUsageRecord(localUsage, item.ownerBotId, item.number, existingDispatches)
    if (!record) return item
    const usage = buildItemUsage(record, localUsage, existingDispatches, modelContextLimits)
    const linkedDispatches = mergeLinkedDispatchIds(
      existingDispatches,
      record.dispatchIds ?? [],
      usage.dispatches
    )
    const existingNodes = item.timelineNodes ? item.timelineNodes.slice() : []
    const existingWorkerIds = new Set(
      existingNodes
        .filter((node) => node.kind === 'worker' && node.dispatchId)
        .map((node) => node.dispatchId as string)
    )
    const addedNodes: ItemTimelineNode[] = []
    let nextOrder = existingNodes.reduce((max, node) => Math.max(max, node.order), -1) + 1
    for (const dispatchId of linkedDispatches) {
      if (existingWorkerIds.has(dispatchId)) continue
      existingWorkerIds.add(dispatchId)
      addedNodes.push(
        buildDelegatedDoneTimelineNode(
          dispatchId,
          usage.dispatches?.[dispatchId],
          nextOrder,
          item.linkedWorkspaceExists
        )
      )
      nextOrder += 1
    }
    const timelineNodes = addedNodes.length > 0 ? [...existingNodes, ...addedNodes] : existingNodes
    let latestId: string | undefined
    let latestAt = -1
    for (const dispatchId of linkedDispatches) {
      const dispatch = usage.dispatches?.[dispatchId]
      const at =
        typeof dispatch?.dispatchedAtMs === 'number'
          ? dispatch.dispatchedAtMs
          : typeof dispatch?.completedAtMs === 'number'
            ? dispatch.completedAtMs
            : -1
      if (latestId === undefined || at > latestAt || (at === latestAt && dispatchId > latestId)) {
        latestAt = at
        latestId = dispatchId
      }
    }
    const derivedState = latestId
      ? resolveDispatchLifecycleState(usage.dispatches?.[latestId])
      : undefined
    const lastWorkerState = derivedState ?? item.lastWorkerState
    return {
      ...item,
      ...(linkedDispatches.length > 0 ? { linkedDispatches } : {}),
      ...(lastWorkerState ? { lastWorkerState } : {}),
      ...(timelineNodes.length > 0 ? { timelineNodes } : {}),
      usage
    }
  })
}
