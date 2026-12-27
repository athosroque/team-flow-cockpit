// Execuções de workers (dispatches), mapas de creator, composição de bots e arestas.
// Depende de `chat-model`, `worker-live` e `items-flow`; não depende da timeline.

import { accentForFolder, agentEngine, agentIconFor, fullRoleLabelFor, modelLabelFor, modelStatusFor } from '../bot-fs-reader'
import { classifyWorkerAttention, cleanDecorativeTitle, isValidTimestampMs, itemCompositeKey, roundSeriesLastTimestampMs, stageLongLabel, stripRedundantItemTitlePrefix, toolLogLastTimestampMs } from '../view-helpers'
import { extractOrcaSessionIds, normalizeOrcaSessionId } from '../orca-session'
import { matchBotByExactToken } from '../item-flow'
import { cloneTaskChecklist, findSessionTaskChecklist, publicDispatchUsage, sessionTaskChecklistFor, workerToolLogFor } from '../usage-enrich'
import { mergeLiveActionIntoToolLog } from '../worker-tool-log'
import { normalizeHostEnvironmentName } from '../bot-view'
import type { AgentEngine, BotLiveState, BotMeta, BotNode, BotFsRecord, BotSessionRef, BuildInput, FlowEdge, LocalUsageSnapshot, HostKind, ModelStatus, RawBotChat, RawItem, RawItemLink, RawWorker, SessionTaskChecklist, TaskFlowItem, WorkerExecution } from '../../types'

import { chatScopeLabelFor, clampText, cleanModelValue, cleanText, effortFromChat, effortSourceFromChat, findModelContextLimit, modelChatForBot, modelChatForBotProvider, modelSourceFromChat, sessionEffortInfoFromMap, sessionIdsFromFields, sessionModelSourceFromMap, short, validTimestamp } from './chat-model'
import type { LiveSessionModel } from './chat-model'
import { attentionFor, botForChatsKey, botForWorktree, executionRichness, findWorktree, isActiveWorker, isRunningExecutionState, pickWorktreeAgentForWorker, resolveHostDisplay, resolveWorktreeAgentForWorker, terminalOutcomeOfRawWorker, workerState, workspaceLabelFor, workspaceWorkerCount, worktreeAgentModelSource } from './worker-live'
import { formatWorkerCurrentTool } from './items-flow'

interface DispatchItemContext {
  itemNumber: number
  itemTitle: string
  itemKey: string
  link?: RawItemLink
}

export function itemHostScopeKey(identity: {
  id?: string
  hostKind?: HostKind
  hostId?: string | null
}): string {
  const hostId = (identity.hostId ?? '').trim().toLowerCase()
  if (hostId) return hostId
  if (identity.hostKind) return identity.hostKind
  return `bot:${(identity.id ?? 'unknown').trim().toLowerCase()}`
}

function bucketScopeKey(input: BuildInput, bucketKey: string): string {
  const lowered = bucketKey.trim().toLowerCase()
  const colon = lowered.indexOf(':')
  if (colon > 0) {
    const prefix = lowered.slice(0, colon)
    if (prefix === 'local') return 'local'
    if (prefix === 'remote' || prefix === 'ssh') return 'remote'
  }
  const record = input.bots.find(
    (candidate) =>
      candidate.id.trim().toLowerCase() === lowered ||
      candidate.name.trim().toLowerCase() === lowered ||
      candidate.folder.trim().toLowerCase() === lowered
  )
  if (record) {
    const meta = input.botMeta.find((candidate) => candidate.id === record.id)
    return itemHostScopeKey({ id: record.id, hostKind: meta?.hostKind, hostId: meta?.hostId })
  }
  return lowered
}

function isHiddenDoneRawItem(rawItem: RawItem, input: BuildInput): boolean {
  const rawStatus = (rawItem.status ?? '').trim().toLowerCase()
  if (rawStatus !== 'done' && rawStatus !== 'cancelled') return false
  const updatedAtMs = validTimestamp(rawItem.updatedAt) ?? validTimestamp(rawItem.lastActivityAt) ?? 0
  const horizon = input.showDoneHours * 3_600_000
  return input.now - updatedAtMs > horizon
}

function dispatchItemContexts(input: BuildInput): Map<string, DispatchItemContext> {
  const byDispatch = new Map<string, DispatchItemContext>()
  const fromDoneItem = new Set<string>()
  const seenItemKeys = new Set<string>()
  for (const [bucketKey, rawItems] of Object.entries(input.itemsByBotName ?? {})) {
    const scopeKey = bucketScopeKey(input, bucketKey)
    const bucketId = bucketKey.trim().toLowerCase()
    for (const rawItem of rawItems ?? []) {
      // Item `done` fora da janela `showDoneHours` não aparece na esteira: não pode
      // alimentar link `#N ↗` morto no card do worker.
      if (isHiddenDoneRawItem(rawItem, input)) continue
      const itemKey = `${scopeKey}\u0000${bucketId}\u0000${rawItem.number}`
      if (seenItemKeys.has(itemKey)) continue
      seenItemKeys.add(itemKey)
      const rawStatus = (rawItem.status ?? '').trim().toLowerCase()
      const isDone = rawStatus === 'done' || rawStatus === 'cancelled'
      for (const link of rawItem.links ?? []) {
        if (link.kind !== 'dispatch' || !link.ref) continue
        if (byDispatch.has(link.ref)) {
          if (fromDoneItem.has(link.ref) && !isDone) {
            fromDoneItem.delete(link.ref)
            byDispatch.set(link.ref, {
              itemNumber: rawItem.number,
              itemTitle: rawItem.title,
              itemKey,
              link
            })
          }
          continue
        }
        byDispatch.set(link.ref, {
          itemNumber: rawItem.number,
          itemTitle: rawItem.title,
          itemKey,
          link
        })
        if (isDone) fromDoneItem.add(link.ref)
      }
    }
  }
  return byDispatch
}

export function pickWorkerAgentSource(
  liveModelSource: string | null | undefined,
  rawAgent: string | null | undefined,
  linkAgent: string | null | undefined,
  worktreeAgentType: string | null | undefined,
  fallback: string | null | undefined,
  showAgent?: string | null
): string | null {
  const candidates = [liveModelSource, rawAgent, linkAgent, showAgent, worktreeAgentType]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean)
  const specific = candidates.find((value) => value.includes('/'))
  if (specific) return specific
  if (candidates.length > 0) return candidates[0]
  const fb = (fallback ?? '').trim()
  return fb || null
}

interface WorkerCreatorMaps {
  byDispatch: Map<string, string>
  byTask: Map<string, string>
}

function buildWorkerCreatorMaps(localUsage: LocalUsageSnapshot | undefined): WorkerCreatorMaps {
  const byDispatch = new Map<string, string>()
  const byTask = new Map<string, { creator: string; atMs: number; dispatchId: string }>()
  for (const [key, record] of Object.entries(localUsage?.dispatches ?? {})) {
    const creator = normalizeOrcaSessionId(record.creatorSessionId)
    if (!creator) continue
    for (const id of [key, record.dispatchId]) {
      const dispatchKey = (id ?? '').trim().toLowerCase()
      if (dispatchKey) byDispatch.set(dispatchKey, creator)
    }
    const taskId = (record.taskId ?? '').trim().toLowerCase()
    if (!taskId) continue
    const atMs =
      typeof record.dispatchedAtMs === 'number' && Number.isFinite(record.dispatchedAtMs)
        ? record.dispatchedAtMs
        : Number.NEGATIVE_INFINITY
    const dispatchId = (record.dispatchId ?? key).trim().toLowerCase()
    const existing = byTask.get(taskId)
    if (
      !existing ||
      atMs > existing.atMs ||
      (atMs === existing.atMs && dispatchId > existing.dispatchId)
    ) {
      byTask.set(taskId, { creator, atMs, dispatchId })
    }
  }
  return {
    byDispatch,
    byTask: new Map([...byTask].map(([taskId, entry]) => [taskId, entry.creator]))
  }
}

function resolveWorkerCreatorSessionId(
  dispatchId: string | null | undefined,
  taskId: string | null | undefined,
  maps: WorkerCreatorMaps
): string | undefined {
  const dispatchKey = (dispatchId ?? '').trim().toLowerCase()
  const taskKey = (taskId ?? '').trim().toLowerCase()
  return (
    (dispatchKey ? maps.byDispatch.get(dispatchKey) : undefined) ??
    (taskKey ? maps.byDispatch.get(taskKey) : undefined) ??
    (taskKey ? maps.byTask.get(taskKey) : undefined)
  )
}

function botForWorkerCreator(
  raw: RawWorker,
  creatorMaps: WorkerCreatorMaps,
  sessionBotMap: Record<string, BotSessionRef>,
  botNodes: BotNode[],
  botById: Map<string, BotNode>
): BotNode | undefined {
  const creator = resolveWorkerCreatorSessionId(raw.dispatchId, raw.taskId, creatorMaps)
  if (!creator) return undefined
  const ref = sessionBotMap[creator]
  if (!ref) return undefined
  const botKey = (ref.botId ?? '').trim().toLowerCase()
  if (!botKey) return undefined
  return botById.get(ref.botId) ?? botNodes.find((bot) => bot.id.trim().toLowerCase() === botKey)
}

function sessionUpdatedAtFor(
  localUsage: LocalUsageSnapshot | undefined,
  ids: readonly (string | null | undefined)[]
): number | undefined {
  const models = localUsage?.sessionModels
  if (!models) return undefined
  let latest: number | undefined
  for (const raw of ids) {
    const key = (raw ?? '').trim().toLowerCase()
    if (!key) continue
    const value = models[key]?.lastTurnAtMs
    if (!isValidTimestampMs(value)) continue
    if (latest === undefined || value > latest) latest = value
  }
  return latest
}

export function buildWorkerExecutions(
  input: BuildInput,
  botNodes: BotNode[],
  botByFolder: Record<string, BotFsRecord>,
  itemsByBotId: Map<string, TaskFlowItem[]>,
  agentModels: ReadonlyMap<string, LiveSessionModel>,
  sessionBotMap: Record<string, BotSessionRef>
): Map<string, WorkerExecution[]> {
  const byParent = new Map<string, WorkerExecution[]>()
  const assignedDispatches = new Set<string>()
  const dispatchItems = dispatchItemContexts(input)
  const creatorMaps = buildWorkerCreatorMaps(input.localUsage)

  const byId = new Map(botNodes.map((bot) => [bot.id, bot]))

  for (const raw of input.workers) {
    if (!isActiveWorker(raw)) continue
    const dispatchId = raw.dispatchId
    if (dispatchId && assignedDispatches.has(dispatchId)) continue
    const creatorSessionId = resolveWorkerCreatorSessionId(raw.dispatchId, raw.taskId, creatorMaps)
    const worktree = findWorktree(input.worktrees, raw.workspace)
    let parent = worktree ? botForWorktree(worktree, botNodes) : undefined

    if (!parent && worktree?.bot) {
      const botKey = worktree.bot.trim().toLowerCase()
      parent = botNodes.find(
        (bot) =>
          bot.id.trim().toLowerCase() === botKey ||
          bot.name.trim().toLowerCase() === botKey ||
          bot.folder.trim().toLowerCase() === botKey
      )
    }
    if (!parent) {
      const dispatchId = raw.dispatchId
      const owner = [...itemsByBotId.entries()].find(([, items]) =>
        items.some((item) => item.linkedDispatches.includes(dispatchId))
      )
      if (owner) parent = byId.get(owner[0])
    }
    if (!parent) {
      const dispatchId = raw.dispatchId
      for (const [bucketKey, rawItems] of Object.entries(input.itemsByBotName ?? {})) {
        const linkedItem = (rawItems ?? []).find((candidate) =>
          (candidate.links ?? []).some(
            (link) => link.kind === 'dispatch' && link.ref === dispatchId
          )
        )
        if (!linkedItem) continue
        const ownerId = linkedItem.owner?.botId?.trim()
        const ownerName = linkedItem.owner?.name?.trim().toLowerCase()
        const assigneeId = linkedItem.assignee?.botId?.trim()
        parent =
          (ownerId ? byId.get(ownerId) : undefined) ??
          (assigneeId ? byId.get(assigneeId) : undefined) ??
          (ownerName
            ? botNodes.find((bot) => bot.name.trim().toLowerCase() === ownerName)
            : undefined) ??
          botForChatsKey(bucketKey, botNodes)
        if (parent) break
      }
    }
    if (!parent) {
      parent = botForWorkerCreator(raw, creatorMaps, sessionBotMap, botNodes, byId)
    }
    if (!parent) continue
    if (dispatchId) assignedDispatches.add(dispatchId)

    const itemContext = dispatchItems.get(raw.dispatchId)
    const link = itemContext?.link
    const show = input.workerShows[raw.dispatchId]
    const baseState = workerState(raw, show)
    const concludedWorker =
      terminalOutcomeOfRawWorker(raw) || baseState === 'succeeded' || baseState === 'failed'
    const workspaceCount = workspaceWorkerCount(input, raw)
    const allowWorktreeFallback = workspaceCount <= 1
    const matchedWorktreeAgent = pickWorktreeAgentForWorker(worktree?.agents, raw)
    const titleAgent =
      matchedWorktreeAgent ??
      (allowWorktreeFallback
        ? resolveWorktreeAgentForWorker(worktree?.agents, raw, concludedWorker, true)
        : undefined)
    const engineHint =
      titleAgent?.agent ??
      titleAgent?.agentType ??
      raw.agent ??
      link?.agent ??
      parent.rawAgent ??
      parent.agent
    const workerSessionIds = titleAgent
      ? sessionIdsFromFields(titleAgent as unknown as Record<string, unknown>)
      : []
    const agentSessionId =
      normalizeOrcaSessionId(titleAgent?.orcaSessionId) ??
      normalizeOrcaSessionId(titleAgent?.address) ??
      workerSessionIds[0] ??
      extractOrcaSessionIds(raw.handle ?? '')[0] ??
      extractOrcaSessionIds(raw.terminal ?? '')[0]
    const liveModelSource = sessionModelSourceFromMap(agentModels, workerSessionIds, engineHint)
    const liveEffort = sessionEffortInfoFromMap(agentModels, workerSessionIds)
    const agentSource = pickWorkerAgentSource(
      liveModelSource,
      raw.agent,
      link?.agent,
      worktreeAgentModelSource(titleAgent),
      undefined,
      show?.providerModel
    )
    const agent: AgentEngine = agentEngine(agentSource ?? undefined)
    const rawDispatchUsage = input.localUsage?.dispatches[raw.dispatchId]
    const startedAtMs =
      validTimestamp(raw.startedAt) ??
      validTimestamp(link?.startedAt) ??
      validTimestamp(rawDispatchUsage?.dispatchedAtMs) ??
      validTimestamp(titleAgent?.startedAt) ??
      0
    const rawTaskTitle =
      rawDispatchUsage?.taskTitle?.trim() ||
      link?.title?.trim() ||
      titleAgent?.taskTitle?.trim() ||
      undefined
    const cleanedTaskTitle =
      cleanDecorativeTitle(rawTaskTitle, itemContext?.itemTitle) ||
      cleanDecorativeTitle(rawTaskTitle) ||
      ''
    const taskTitle = cleanedTaskTitle
      ? stripRedundantItemTitlePrefix(cleanedTaskTitle, itemContext?.itemNumber) || cleanedTaskTitle
      : undefined
    const progressRaw =
      show?.progressNote?.trim() ||
      titleAgent?.lastAssistantMessage?.trim() ||
      undefined
    const attention = attentionFor(
      worktree,
      concludedWorker ? undefined : titleAgent,
      show,
      !concludedWorker
    )
    const hostId = (
      raw.hostId != null
        ? raw.hostId
        : worktree?.hostId != null
          ? worktree.hostId
          : raw.host ?? ''
    ).trim()
    const hostDisplay = resolveHostDisplay({
      host: raw.host,
      hostId,
      hostLabel: raw.hostLabel ?? worktree?.hostLabel,
      hostDetail: raw.hostDetail ?? worktree?.hostDetail
    })
    const attentionSignal = classifyWorkerAttention({
      state: raw.state,
      outcome: raw.outcome,
      attentionCategories: attention.attentionCategories,
      permissionBlocked: attention.permissionBlocked,
      interrupted: attention.interrupted,
      lastMessage: titleAgent?.lastAssistantMessage
    })

    const workerModelLabel = agentSource ? modelLabelFor(agentSource) : 'Worker'
    const workerContextLimit = findModelContextLimit(
      input.modelContextLimits,
      agentSource,
      workerModelLabel
    )
    const execution: WorkerExecution = {
      dispatchId: raw.dispatchId,
      taskId: raw.taskId,
      parentBotId: parent.id,
      parentBotName: parent.name,
      ...(creatorSessionId ? { creatorSessionId } : {}),
      ...(agentSessionId ? { agentSessionId } : {}),
      agent,
      agentIconSrc: agentSource ? agentIconFor(agentSource) : '',
      modelLabel: workerModelLabel,
      modelStatus: modelStatusFor(agentSource ?? undefined),
      ...(liveEffort.effort ? { effort: liveEffort.effort } : {}),
      ...(liveEffort.effort && liveEffort.effortSource
        ? { effortSource: liveEffort.effortSource }
        : {}),
      host: hostDisplay.host,
      ...(hostId ? { hostId } : {}),
      hostKind: hostDisplay.hostKind,
      ...(hostDisplay.hostDetail ? { hostDetail: hostDisplay.hostDetail } : {}),
      workspaceLabel: workspaceLabelFor(raw, worktree),
      state: attention.permissionBlocked ? 'waiting' : baseState,
      ...(raw.state?.trim() ? { rawState: raw.state.trim() } : {}),
      ...(raw.liveness?.trim() ? { liveness: raw.liveness.trim() } : {}),
      startedAtMs,
      kind: 'worker',
      ...(raw.terminal?.trim() ? { terminal: raw.terminal.trim() } : {}),
      ...(raw.handle?.trim() ? { handle: raw.handle.trim() } : {}),
      ...(itemContext ? { itemNumber: itemContext.itemNumber, itemTitle: clampText(itemContext.itemTitle) } : {}),
      ...(taskTitle ? { title: short(taskTitle, 200), fullTitle: clampText(taskTitle) } : {}),
      ...(progressRaw ? { progressHint: short(progressRaw, 200), fullProgressHint: clampText(progressRaw) } : {}),
      ...executionRichness(titleAgent, worktree, 'worker', undefined, {
        allowWorktreeOutput: !concludedWorker,
        ...(startedAtMs > 0 && !concludedWorker ? { minTimestampMs: startedAtMs } : {})
      }),
      ...attention,
      ...(attentionSignal.kind !== 'ok' ? { attentionKind: attentionSignal.kind } : {}),
      ...(attentionSignal.summary ? { failureSummary: attentionSignal.summary } : {}),
      ...(worktree?.worktreeId
        ? { workspaceId: worktree.worktreeId }
        : raw.workspace
          ? { workspaceId: raw.workspace }
          : {}),
      ...(worktree?.branch?.trim() ? { worktreeBranch: worktree.branch.trim() } : {}),
      ...(worktree?.identity?.key?.trim() ? { worktreeIdentityKey: worktree.identity.key.trim() } : {}),
      ...(worktree?.pathExists !== undefined
        ? { worktreeExists: worktree.pathExists }
        : raw.workspacePathExists !== undefined
          ? { worktreeExists: raw.workspacePathExists }
          : {}),
      ...(workerContextLimit !== undefined ? { modelContextLimit: workerContextLimit } : {})
    }
    // Telemetria isolada do worker: só a janela `[dispatched_at, próximo despacho)` dele.
    // Host remoto (SSH) degrada limpo, sem herdar os bancos locais.
    const workerUsage =
      hostDisplay.hostKind === 'ssh'
        ? undefined
        : publicDispatchUsage(input.localUsage?.dispatches[raw.dispatchId], {
            ...(workerContextLimit !== undefined ? { modelContextLimit: workerContextLimit } : {}),
            ...(input.modelContextLimits ? { modelContextLimits: input.modelContextLimits } : {})
          })
    if (workerUsage) {
      const { tokens, rounds, ...usageMeta } = workerUsage
      if (Object.keys(usageMeta).length > 0) execution.usage = usageMeta
      if (tokens) execution.tokens = tokens
      if (rounds) {
        execution.rounds = rounds
        execution.cacheMisses = rounds.missCount ?? 0
      }
    }
    if (input.localUsage || input.workerToolLogs) {
      const storedToolLog =
        workerToolLogFor(input.localUsage, raw.dispatchId) ??
        input.workerToolLogs?.[raw.dispatchId]
      const liveAction =
        execution.toolName || execution.toolInput
          ? {
              toolName: execution.toolName,
              toolInput: execution.toolInput,
              timestampMs: execution.lastOutputAtMs ?? execution.stateStartedAtMs
            }
          : undefined
      const dispatchedAtMs = input.localUsage?.dispatches[raw.dispatchId]?.dispatchedAtMs
      execution.toolLog = mergeLiveActionIntoToolLog(storedToolLog, liveAction, {
        ...(dispatchedAtMs !== undefined ? { startMs: dispatchedAtMs } : {}),
        nowMs: input.now
      })
    }
    const lastRoundAtMs =
      roundSeriesLastTimestampMs(execution.rounds) ??
      roundSeriesLastTimestampMs(rawDispatchUsage?.rounds)
    if (lastRoundAtMs !== undefined) execution.lastRoundAtMs = lastRoundAtMs
    const lastToolAtMs = toolLogLastTimestampMs(execution.toolLog)
    if (lastToolAtMs !== undefined) execution.lastToolAtMs = lastToolAtMs
    const sessionUpdatedAtMs = sessionUpdatedAtFor(input.localUsage, [
      ...workerSessionIds,
      agentSessionId,
      raw.handle,
      raw.terminal
    ])
    if (sessionUpdatedAtMs !== undefined) execution.sessionUpdatedAtMs = sessionUpdatedAtMs
    if (isRunningExecutionState(execution)) {
      const recentEntry = execution.toolLog?.entries?.[0]
      const currentTool = formatWorkerCurrentTool(
        cleanText(execution.toolName) || recentEntry?.tool,
        cleanText(execution.toolInput) || recentEntry?.target
      )
      if (currentTool) execution.currentTool = currentTool
    }
    const workerTaskChecklist = findSessionTaskChecklist(input.localUsage, [
      ...workerSessionIds,
      ...sessionIdsFromFields(raw as unknown as Record<string, unknown>)
    ])
    if (workerTaskChecklist) execution.tasks = workerTaskChecklist
    const list = byParent.get(parent.id) ?? []
    if (list.some((worker) => worker.dispatchId === execution.dispatchId)) continue
    list.push(execution)
    byParent.set(parent.id, list)
  }

  for (const list of byParent.values()) {
    list.sort((a, b) => b.startedAtMs - a.startedAtMs)
  }
  return byParent
}

/** Worker que exige atenção humana de bloqueio/erro (bolinha vermelha no avatar). */
function workerHasBlockingAttention(worker: WorkerExecution): boolean {
  const kind = worker.attentionKind
  if (kind === 'permission' || kind === 'credit' || kind === 'error') return true
  if (worker.permissionBlocked === true) return true
  return worker.state === 'failed'
}

export function attachItemTaskChecklists(
  items: readonly TaskFlowItem[],
  workers: readonly WorkerExecution[],
  localUsage: LocalUsageSnapshot | undefined
): void {
  if (!localUsage) return
  for (const item of items) {
    const candidates: {
      checklist: SessionTaskChecklist
      running: boolean
      atMs: number
      order: number
    }[] = []
    let order = 0
    const addCandidate = (
      checklist: SessionTaskChecklist | undefined,
      running: boolean,
      atMs: number
    ): void => {
      if (!checklist || !(checklist.total > 0)) return
      candidates.push({
        checklist: cloneTaskChecklist(checklist),
        running,
        atMs: Number.isFinite(atMs) && atMs > 0 ? atMs : 0,
        order: order++
      })
    }
    const linkedDispatchIds = new Set(
      item.linkedDispatches.map((id) => id.trim().toLowerCase()).filter(Boolean)
    )
    const ownerKey = item.ownerBotId.trim().toLowerCase()
    const itemChatKey = item.chatId?.trim().toLowerCase()
    const seenSessions = new Set<string>()
    for (const worker of workers) {
      const dispatchKey = worker.dispatchId.trim().toLowerCase()
      const workerChatKey = worker.chatId?.trim().toLowerCase()
      const linkedByDispatch = dispatchKey !== '' && linkedDispatchIds.has(dispatchKey)
      const linkedByItem =
        worker.kind !== 'session' &&
        worker.itemNumber === item.number &&
        worker.parentBotId.trim().toLowerCase() === ownerKey
      const linkedByChat =
        worker.kind === 'session' &&
        Boolean(itemChatKey) &&
        workerChatKey === itemChatKey
      if (!linkedByDispatch && !linkedByItem && !linkedByChat) continue
      const running = isRunningExecutionState(worker)
      const workerAtMs = Math.max(worker.startedAtMs || 0, worker.tasks?.updatedAtMs ?? 0)
      if (worker.tasks) addCandidate(worker.tasks, running, workerAtMs)
      if (workerChatKey && !seenSessions.has(workerChatKey)) {
        seenSessions.add(workerChatKey)
        const checklist = sessionTaskChecklistFor(localUsage, worker.chatId)
        if (checklist) {
          addCandidate(
            checklist,
            running,
            Math.max(worker.startedAtMs || 0, checklist.updatedAtMs ?? 0)
          )
        }
      }
    }
    const directSessionIds: (string | undefined)[] = [
      item.chatId,
      item.usage?.principal?.chatId,
      ...(item.usage?.delegatedSessions ?? []).map((session) => session.sessionId)
    ]
    for (const sessionId of directSessionIds) {
      if (!sessionId) continue
      const key = sessionId.trim().toLowerCase()
      if (!key || seenSessions.has(key)) continue
      seenSessions.add(key)
      const checklist = sessionTaskChecklistFor(localUsage, sessionId)
      if (!checklist) continue
      const runningWorker = workers.find(
        (worker) =>
          worker.kind === 'session' &&
          isRunningExecutionState(worker) &&
          ((worker.chatId?.trim().toLowerCase() === key) ||
            worker.dispatchId.trim().toLowerCase().includes(key))
      )
      addCandidate(
        checklist,
        Boolean(runningWorker),
        Math.max(
          checklist.updatedAtMs ?? 0,
          runningWorker?.startedAtMs ?? 0
        )
      )
    }
    if (candidates.length === 0) continue
    candidates.sort(
      (a, b) =>
        Number(b.running) - Number(a.running) ||
        b.atMs - a.atMs ||
        a.order - b.order
    )
    item.tasks = candidates[0].checklist
  }
}

export function liveStateFor(
  needsYouCount: number,
  workers: WorkerExecution[],
  items: TaskFlowItem[]
): BotLiveState {
  if (needsYouCount > 0) return 'needs-you'
  if (items.some((item) => item.status === 'blocked')) return 'blocked'
  if (workers.some(workerHasBlockingAttention)) return 'blocked'
  if (workers.some((worker) => worker.state === 'working')) return 'working'
  if (items.some((item) => item.status === 'reviewing')) return 'reviewing'
  if (workers.some((worker) => worker.state === 'waiting')) return 'waiting'
  if (items.some((item) => item.status === 'waiting')) return 'waiting'
  // Item `in-progress` sem worker/sessão viva não pinta o bot como "Executando".
  return 'idle'
}

export function composeBotNode(
  record: BotFsRecord,
  meta: BotMeta | undefined,
  items: TaskFlowItem[],
  workers: WorkerExecution[],
  botChats: readonly RawBotChat[] = [],
  modelContextLimits?: Record<string, number>
): BotNode {
  const open = items.filter((item) => item.status !== 'done')
  const needsYou = open.filter((item) => item.status === 'needs-you').length
  // O 1º parágrafo integral do `SOUL.md` (vindo do disco em `fullRoleLabel`) nunca é
  // sobrescrito pelo `specialty` truncado do CLI; o CLI só entra como fallback.
  const recordFullRole = (record.fullRoleLabel ?? '').replace(/\s+/g, ' ').trim()
  const fullRole = recordFullRole || fullRoleLabelFor(record.folder, meta?.specialty)
  const agent = agentEngine(record.agent)
  const rawAgent = (record.rawAgent ?? record.agent ?? '').trim()
  const launchModel = (record.launchModel ?? '').trim()
  const launchEffort = (record.launchEffort ?? '').trim()
  const cardChat = modelChatForBot(botChats)
  const modelChat = modelChatForBotProvider(botChats, rawAgent || record.agent)
  const chatProvider = cleanModelValue(modelChat?.provider)
  const chatSource = modelSourceFromChat(modelChat, record.agent, chatProvider)
  const chatEffort = effortFromChat(modelChat)
  const chatEffortSource = effortSourceFromChat(modelChat)
  // O modelo/esforço exibidos no card vêm do chat real (CLI/registro da sessão); `launch.model`/`launchEffort`/global ficam como
  // metadado histórico e nunca viram pill quando o chat não informa modelo/esforço.
  const agentModelSource = (record.agent ?? '').trim().includes('/')
    ? record.agent.trim()
    : null
  const modelSource = chatSource ?? agentModelSource
  const sourceAgent = chatProvider ?? record.agent
  const modelStatus: ModelStatus = modelSource ? modelStatusFor(modelSource) : 'unspecified'
  const modelLabel = modelLabelFor(modelSource ?? sourceAgent)
  const modelContextLimit = findModelContextLimit(modelContextLimits, modelSource, modelLabel)
  const chatLastActivityAtMs = validTimestamp(cardChat?.lastActivityAt)
  const chatLastAsked = (cardChat?.lastAsked ?? '').trim()
  const hostKind = meta?.hostKind ?? record.hostKind
  const hostEnvironment =
    hostKind === 'ssh'
      ? normalizeHostEnvironmentName(meta?.hostEnvironment) ??
        normalizeHostEnvironmentName(meta?.hostDetail) ??
        undefined
      : undefined
  return {
    id: record.id,
    folder: record.folder,
    name: record.name,
    roleLabel: fullRole.length <= 120 ? fullRole : `${fullRole.slice(0, 119)}…`,
    fullRoleLabel: clampText(fullRole),
    agent,
    ...(rawAgent ? { rawAgent } : {}),
    ...(launchModel ? { launchModel } : {}),
    ...(launchEffort ? { launchEffort } : {}),
    ...(chatEffort ? { effort: chatEffort } : {}),
    ...(chatEffort && chatEffortSource ? { effortSource: chatEffortSource } : {}),
    modelLabel,
    modelStatus,
    ...(chatProvider ? { liveProvider: chatProvider } : {}),
    ...(modelContextLimit !== undefined ? { modelContextLimit } : {}),
    chatScopeLabel: chatScopeLabelFor(cardChat),
    ...(chatLastActivityAtMs !== undefined ? { chatLastActivityAtMs } : {}),
    ...(chatLastAsked ? { chatLastAsked: clampText(chatLastAsked) } : {}),
    avatar: record.avatar,
    accentHex: record.avatarColor || accentForFolder(record.folder),
    liveState: liveStateFor(needsYou, workers, open),
    activeChatsCount: meta?.chatsCount ?? 0,
    activeWorkers: workers,
    openItemsCount: open.length,
    needsYouCount: needsYou,
    ...(meta?.paused === true ? { paused: true } : {}),
    ...(Array.isArray(meta?.linked) && meta.linked.length > 0 ? { linked: [...meta.linked] } : {}),
    ...(meta?.hostId ? { hostId: meta.hostId } : {}),
    ...(hostKind ? { hostKind } : {}),
    ...(meta?.hostDetail ? { hostDetail: meta.hostDetail } : {}),
    ...(hostEnvironment ? { hostEnvironment } : {})
  }
}

export function buildEdges(bots: BotNode[], items: TaskFlowItem[], workers: WorkerExecution[]): FlowEdge[] {
  const edges = new Map<string, FlowEdge>()
  const add = (edge: FlowEdge) => {
    if (edge.fromBotId === edge.toBotId) return
    edges.set(edge.id, edge)
  }
  const botByName = (name: string | undefined): BotNode | undefined => {
    const clean = (name ?? '').trim().toLowerCase()
    if (!clean) return undefined
    return bots.find((bot) => bot.name.trim().toLowerCase() === clean)
  }
  const ownerByDispatch = new Map<string, string>()
  const itemByDispatch = new Map<string, TaskFlowItem>()
  for (const item of items) {
    for (const dispatch of item.linkedDispatches) {
      ownerByDispatch.set(dispatch, item.ownerBotId)
      if (!itemByDispatch.has(dispatch)) itemByDispatch.set(dispatch, item)
    }
  }

  for (const worker of workers) {
    if (worker.kind === 'session') continue
    const item = itemByDispatch.get(worker.dispatchId)
    const owner = ownerByDispatch.get(worker.dispatchId) ?? worker.parentBotId
    add({
      id: `worker:${worker.dispatchId}`,
      fromBotId: owner,
      toBotId: worker.parentBotId,
      ...(item ? { itemNumber: item.number } : {}),
      kind: 'worker-delegation',
      active: worker.state === 'working',
      label: `${worker.dispatchId} · ${worker.host}`
    })
  }

  for (const item of items) {
    if (item.status === 'done' || item.status === 'planned') continue
    const active = item.status === 'in-progress' || item.status === 'reviewing' || item.status === 'needs-you'
    const assignee = botByName(item.assigneeBotName)
    if (!assignee || assignee.id === item.ownerBotId) continue
    const kind = item.currentStage === 'auditor'
      ? 'return-review'
      : item.currentStage === 'release'
        ? 'release-trigger'
        : 'handoff'
    add({
      id: `stage:${itemCompositeKey(item, bots)}:${item.currentStage}`,
      fromBotId: item.ownerBotId,
      toBotId: assignee.id,
      itemNumber: item.number,
      kind,
      active,
      label: stageLongLabel(item.currentStage)
    })
  }

  return [...edges.values()]
}

export function attachDelegatedSessionBots(
  items: readonly TaskFlowItem[],
  sessionBots: Readonly<Record<string, BotSessionRef>>,
  bots: readonly BotNode[]
): void {
  for (const item of items) {
    for (const session of item.usage?.delegatedSessions ?? []) {
      if (session.chatId === undefined) session.chatId = session.sessionId
      if (session.handoffMessageId === undefined) session.handoffMessageId = session.messageId
      if (session.parentSessionId === undefined && session.sourceSessionId) {
        session.parentSessionId = session.sourceSessionId
      }
      const key = (session.sessionId ?? '').trim().toLowerCase()
      const ref = key ? sessionBots[key] : undefined
      if (!ref) continue
      const bot =
        matchBotByExactToken(bots, ref.botId) ?? matchBotByExactToken(bots, ref.botName)
      const targetBotId = (bot?.id ?? ref.botId ?? '').trim() || undefined
      const targetBotName = (bot?.name ?? ref.botName ?? '').trim() || undefined
      if (targetBotId) {
        session.targetBotId = targetBotId
        if (session.botId === undefined) session.botId = targetBotId
      }
      if (targetBotName) session.targetBotName = targetBotName
      if (bot?.folder) session.targetBotFolder = bot.folder
      if (bot?.hostId) session.targetBotHostId = bot.hostId
    }
  }
}

// --- Workspace recuperado + grafo vertical ramificado (Opção 2) -------------------------
