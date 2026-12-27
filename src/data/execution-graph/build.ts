import type {
  DelegatedSessionUsage,
  DispatchUsage,
  ItemInsightHandoff,
  ItemInsightWorker,
  ItemTimelineNode,
  WorkerExecution
} from '../../types'
import {
  resolveItemParticipants,
  synthesizeItemParticipantSource,
  type ItemParticipantBot
} from '../item-flow'
import { insightWorkerDisplay } from '../item-insights-view'
import { friendlyDispatchLabel } from '../subcard-view'
import {
  dispatchDurationMs,
  formatDispatchDuration,
  formatDurationPrecise
} from '../usage-format'
import { effectiveContextCap } from '../usage-rounds'
import { resolveExecutionModel, shortModelDisplayName, shortModelName } from '../view-helpers'
import { finalizeExecutionGraph } from './layout'
import {
  applySessionTelemetry,
  baseNode,
  cleanExecutionLabel,
  cleanText,
  compareWorkers,
  createWorkerBadge,
  executionGraphContextAlert,
  finiteNonNegative,
  finiteTimestamp,
  formatExecutionPeakContext,
  hasRelevantCacheMiss,
  isAuditorIdentity,
  normKey,
  normalizeState,
  participantFor,
  resolveHandoffBot,
  resolveWorkerAgentIconSrc,
  resolveWorkerStatus,
  sessionKeysForHandoff,
  sessionKeysForSession,
  shortId,
  WORKING_STATES,
  type ExecutionGraph,
  type ExecutionGraphInput,
  type ExecutionGraphNode,
  type ExecutionGraphTone
} from './model'

export function buildExecutionGraph(input: ExecutionGraphInput): ExecutionGraph {
  const localize = input.localize ?? ((text: string) => text)
  const item = input.item
  const delegatedSessions = Array.isArray(item.usage?.delegatedSessions)
    ? item.usage.delegatedSessions
    : []
  const ownerBot = input.ownerBot
  const insights = input.insights
  const usage = item.usage
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now()
  const bots = input.bots ?? []
  const dispatchUsages = usage?.dispatches ?? {}
  const usageEntries = Object.entries(dispatchUsages)

  const insightByKey = new Map<string, ItemInsightWorker>()
  const registerInsight = (worker: ItemInsightWorker | undefined): void => {
    const key = normKey(worker?.dispatchId)
    if (key && worker && !insightByKey.has(key)) insightByKey.set(key, worker)
  }
  const insightWorkers = Array.isArray(insights?.workers?.items) ? insights.workers.items : []
  for (const worker of insightWorkers) registerInsight(worker)
  const insightHandoffs = Array.isArray(insights?.handoffs) ? insights.handoffs : []
  for (const handoff of insightHandoffs) {
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) registerInsight(worker)
  }
  const insightParticipants = Array.isArray(insights?.participants) ? insights.participants : []

  const participants = resolveItemParticipants(
    synthesizeItemParticipantSource(item, insightHandoffs, insightParticipants),
    bots,
    input.sessionBots ?? null
  )
  const findValidatorParticipant = (botId: string | undefined, botName: string | undefined): ItemParticipantBot | undefined => {
    const participant = participantFor(participants, botId, botName)
    return participant?.role === 'validator' ? participant : undefined
  }
  const timelineValidatorEntries: Array<{
    participant: ItemParticipantBot
    timeline: ItemTimelineNode
  }> = []
  const timelineValidatorSeen = new Set<string>()
  const matchesNamedToken = (text: string, name: string): boolean => {
    const token = normKey(name)
    if (!token) return false
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text)
  }
  for (const timeline of item.timelineNodes ?? []) {
    if (timeline.kind === 'worker' || timeline.kind === 'failure-branch') continue
    const corpus = normalizeState(
      `${timeline.title ?? ''} ${timeline.subtitle ?? ''} ${timeline.badge ?? ''} ${timeline.taskTitle ?? ''}`
    )
    if (!corpus) continue
    for (const bot of bots) {
      const name = cleanText(bot.name)
      if (!name || !matchesNamedToken(corpus, name)) continue
      const key = normKey(cleanText(bot.id) || name)
      if (timelineValidatorSeen.has(key)) continue
      const synthetic = resolveItemParticipants(
        {
          ownerBotId: item.ownerBotId,
          ownerBotName: item.ownerBotName,
          assigneeBotName: name,
          handoffTargetBotId: cleanText(bot.id) || null,
          handoffTargetName: name,
          usage: { delegatedSessions: [] }
        },
        bots,
        input.sessionBots ?? null
      )
      const validator = synthetic.find(
        (participant) => participant.role === 'validator' && normKey(participant.botName) === normKey(name)
      )
      if (!validator) continue
      timelineValidatorSeen.add(key)
      timelineValidatorEntries.push({ participant: validator, timeline })
    }
  }

  const timelineWorkers = (item.timelineNodes ?? []).filter((node) => node.kind === 'worker')
  const failureNodes = (item.timelineNodes ?? []).filter((node) => node.kind === 'failure-branch')
  const timelineByKey = new Map<string, ItemTimelineNode>()
  for (const node of timelineWorkers) {
    const key = normKey(node.dispatchId)
    if (key && !timelineByKey.has(key)) timelineByKey.set(key, node)
  }
  const usageByKey = new Map<string, { id: string; usage: DispatchUsage }>()
  for (const [id, entry] of usageEntries) {
    const key = normKey(id)
    if (key && entry && !usageByKey.has(key)) usageByKey.set(key, { id, usage: entry })
  }
  const activeWorkers: WorkerExecution[] = []
  const seenActiveWorkers = new Set<string>()
  const addActiveWorkers = (list: readonly WorkerExecution[] | undefined): void => {
    for (const worker of list ?? []) {
      const key = normKey(worker?.dispatchId)
      if (!key || !worker || seenActiveWorkers.has(key)) continue
      seenActiveWorkers.add(key)
      activeWorkers.push(worker)
    }
  }
  addActiveWorkers(ownerBot?.activeWorkers)
  for (const bot of input.bots ?? []) addActiveWorkers(bot.activeWorkers)
  const activeByKey = new Map<string, WorkerExecution>()
  for (const worker of activeWorkers) {
    const key = normKey(worker?.dispatchId)
    if (key && worker && !activeByKey.has(key)) activeByKey.set(key, worker)
  }

  const rawIdByKey = new Map<string, string>()
  const workerKeys: string[] = []
  const workerSeen = new Set<string>()
  const registerWorkerKey = (rawId: string | null | undefined): string => {
    const raw = cleanText(rawId)
    const key = normKey(raw)
    if (!key) return ''
    if (!rawIdByKey.has(key)) rawIdByKey.set(key, raw)
    if (!workerSeen.has(key)) {
      workerSeen.add(key)
      workerKeys.push(key)
    }
    return key
  }
  for (const id of item.linkedDispatches ?? []) registerWorkerKey(id)
  for (const worker of insightWorkers) registerWorkerKey(worker.dispatchId)
  for (const handoff of insightHandoffs) {
    for (const id of Array.isArray(handoff.workerDispatchIds) ? handoff.workerDispatchIds : []) {
      registerWorkerKey(id)
    }
    for (const worker of Array.isArray(handoff.workers) ? handoff.workers : []) {
      registerWorkerKey(worker?.dispatchId)
    }
  }
  for (const [id] of usageEntries) registerWorkerKey(id)
  for (const node of timelineWorkers) registerWorkerKey(node.dispatchId)

  const coordinatorNodes: ExecutionGraphNode[] = []
  const validatorNodes: ExecutionGraphNode[] = []
  const allDelegatedNodes: ExecutionGraphNode[] = []
  const claimedParent = new Map<string, string>()
  const claimedCountByNode = new Map<string, number>()
  const sessionToNode = new Map<string, ExecutionGraphNode>()
  const validatorExplicitDispatchIds = new Map<string, Set<string>>()
  const registerSessionKeys = (node: ExecutionGraphNode, keys: Array<string | undefined>): void => {
    for (const raw of keys) {
      const key = normKey(raw)
      if (key && !sessionToNode.has(key)) sessionToNode.set(key, node)
    }
  }
  const claimCoordinatorWorker = (workerId: string | undefined, nodeId: string): void => {
    const key = normKey(workerId)
    if (!key) return
    if (!claimedParent.has(key)) {
      claimedParent.set(key, nodeId)
      claimedCountByNode.set(nodeId, (claimedCountByNode.get(nodeId) ?? 0) + 1)
    }
  }
  const registerValidatorDispatchIds = (nodeId: string, ids: Array<string | undefined>): void => {
    let set = validatorExplicitDispatchIds.get(nodeId)
    if (!set) {
      set = new Set<string>()
      validatorExplicitDispatchIds.set(nodeId, set)
    }
    for (const raw of ids) {
      const key = normKey(raw)
      if (key) set.add(key)
    }
  }

  const buildDelegatedNode = (
    kind: 'handoff' | 'validator',
    nodeId: string,
    handoff: ItemInsightHandoff | undefined,
    session: DelegatedSessionUsage | undefined
  ): ExecutionGraphNode => {
    const matchingSession =
      session ??
      (handoff
        ? delegatedSessions.find((candidate) => {
            const handoffKeys = sessionKeysForHandoff(handoff).map(normKey).filter(Boolean)
            if (handoffKeys.length === 0) return false
            return sessionKeysForSession(candidate).some((key) => {
              const norm = normKey(key)
              return Boolean(norm) && handoffKeys.includes(norm)
            })
          })
        : undefined)
    const target = resolveHandoffBot(input, handoff, matchingSession)
    const participant = findValidatorParticipant(target.botId, target.botName) ?? participantFor(participants, target.botId, target.botName)
    const name = cleanText(target.botName) || cleanText(participant?.botName) || cleanText(target.botId)
    const subject = cleanText(handoff?.subject ?? matchingSession?.subject)
    const chatId = cleanText(
      handoff?.chatId ?? handoff?.sessionId ?? matchingSession?.chatId ?? matchingSession?.sessionId
    )
    const sessionId = cleanText(handoff?.sessionId ?? matchingSession?.sessionId ?? chatId)
    const messageId = cleanText(
      handoff?.messageId ?? handoff?.handoffMessageId ?? matchingSession?.messageId ?? matchingSession?.handoffMessageId
    )
    const node = baseNode(nodeId, kind, 'root')
    node.subtitle =
      subject ||
      (chatId ? `chat ${shortId(chatId)}` : '') ||
      messageId ||
      localize(kind === 'validator' ? 'Validação' : 'Coordenação')
    node.tone = 'purple'
    node.handoffId = handoff?.id ?? session?.messageId ?? handoff?.id
    node.sessionId = sessionId || undefined
    node.chatId = chatId || undefined
    node.messageId = messageId || undefined
    node.botId = cleanText(target.botId) || cleanText(participant?.botId) || undefined
    node.botName = name || undefined
    node.botFolder = cleanText(target.folder) || cleanText(participant?.folder) || undefined
    node.hostId = cleanText(target.hostId) || cleanText(participant?.hostId) || undefined
    const avatar = target.avatar ?? participant?.avatar
    if (avatar) node.avatar = avatar
    const accentHex = cleanText(target.accentHex) || cleanText(participant?.accentHex)
    if (accentHex) node.accentHex = accentHex
    const workspaceId = cleanText(handoff?.workspaceId ?? session?.workspaceId)
    if (workspaceId) node.workspaceId = workspaceId
    if (subject) node.subject = subject
    const startedAtMs =
      finiteTimestamp(handoff?.createdAtMs) ?? finiteTimestamp(matchingSession?.createdAtMs)
    if (startedAtMs !== undefined) node.startedAtMs = startedAtMs
    const completedAtMs = finiteTimestamp(handoff?.completedAtMs)
    if (completedAtMs !== undefined) node.completedAtMs = completedAtMs
    if (kind === 'validator') {
      const auditor = isAuditorIdentity(name, node.botFolder ?? '', participant)
      const roleLabel = localize(auditor ? 'Auditor' : 'Validador')
      node.roleTag = roleLabel
      node.label = name || roleLabel
      node.statusLabel = roleLabel
      node.statusTitle = localize(
        `${auditor ? 'Sessão de auditoria' : 'Sessão de validação'}${name ? ` de ${name}` : ''}`
      )
    } else {
      node.roleTag = localize('Coordenador')
      node.label = name || localize('Handoff')
      node.statusLabel = localize('Handoff')
      node.statusTitle = localize('Handoff')
    }
    node.statusTone = 'st-rev'
    node.badge = '—'
    return node
  }

  for (const handoff of insightHandoffs) {
    const handoffId =
      cleanText(handoff.id) ||
      cleanText(handoff.sessionId) ||
      cleanText(handoff.chatId) ||
      `insight-${allDelegatedNodes.length}`
    const target = resolveHandoffBot(input, handoff, undefined)
    const isValidator =
      handoff.role === 'validator' || Boolean(findValidatorParticipant(target.botId, target.botName))
    const kind = isValidator ? 'validator' : 'handoff'
    const nodeId = isValidator ? `validator:${handoffId}` : `handoff:${handoffId}`
    const node = buildDelegatedNode(kind, nodeId, handoff, undefined)
    registerSessionKeys(node, sessionKeysForHandoff(handoff))
    const dispatchIds = [
      ...(Array.isArray(handoff.workerDispatchIds) ? handoff.workerDispatchIds : []),
      ...(Array.isArray(handoff.workers) ? handoff.workers.map((worker) => worker?.dispatchId) : [])
    ]
    if (isValidator) {
      registerValidatorDispatchIds(node.id, dispatchIds)
      validatorNodes.push(node)
    } else {
      for (const dispatchId of dispatchIds) claimCoordinatorWorker(dispatchId, node.id)
      coordinatorNodes.push(node)
    }
    allDelegatedNodes.push(node)
  }

  for (const session of delegatedSessions) {
    const keys = sessionKeysForSession(session)
    const matched = keys
      .map((key) => sessionToNode.get(normKey(key)))
      .find((candidate): candidate is ExecutionGraphNode => Boolean(candidate))
    if (matched) {
      const sessionBot = resolveHandoffBot(input, undefined, session)
      if (!cleanText(matched.botId) && sessionBot.botId) matched.botId = sessionBot.botId
      if (!cleanText(matched.botName) && sessionBot.botName) matched.botName = sessionBot.botName
      const genericLabel = localize('Handoff')
      if (
        sessionBot.botName &&
        (!cleanText(matched.label) || matched.label === genericLabel || matched.label === matched.botId)
      ) {
        matched.label = sessionBot.botName
      }
      if (!matched.botFolder && sessionBot.folder) matched.botFolder = sessionBot.folder
      if (!matched.hostId && sessionBot.hostId) matched.hostId = sessionBot.hostId
      if (!matched.avatar && sessionBot.avatar) matched.avatar = sessionBot.avatar
      if (!matched.accentHex && sessionBot.accentHex) matched.accentHex = sessionBot.accentHex
      if (!matched.delegatedSession) applySessionTelemetry(matched, session, ownerBot, bots)
      registerSessionKeys(matched, keys)
      if (!matched.chatId) matched.chatId = cleanText(session.chatId ?? session.sessionId) || undefined
      if (!matched.sessionId) matched.sessionId = cleanText(session.sessionId) || undefined
      if (!matched.messageId) matched.messageId = cleanText(session.messageId ?? session.handoffMessageId) || undefined
      const dispatchIds = Array.isArray(session.workerDispatchIds) ? session.workerDispatchIds : []
      if (matched.kind === 'validator') {
        registerValidatorDispatchIds(matched.id, dispatchIds)
      } else {
        for (const id of dispatchIds) claimCoordinatorWorker(id, matched.id)
      }
      continue
    }
    const target = resolveHandoffBot(input, undefined, session)
    const isValidator = Boolean(findValidatorParticipant(target.botId, target.botName))
    const handoffId =
      cleanText(session.sessionId) ||
      cleanText(session.messageId) ||
      `delegated-${allDelegatedNodes.length}`
    const nodeId = isValidator ? `validator:${handoffId}` : `handoff:${handoffId}`
    const node = buildDelegatedNode(isValidator ? 'validator' : 'handoff', nodeId, undefined, session)
    applySessionTelemetry(node, session, ownerBot, bots)
    registerSessionKeys(node, keys)
    const dispatchIds = Array.isArray(session.workerDispatchIds) ? session.workerDispatchIds : []
    if (isValidator) {
      registerValidatorDispatchIds(node.id, dispatchIds)
      validatorNodes.push(node)
    } else {
      for (const id of dispatchIds) claimCoordinatorWorker(id, node.id)
      coordinatorNodes.push(node)
    }
    allDelegatedNodes.push(node)
  }

  const workers: ExecutionGraphNode[] = []
  for (const key of workerKeys) {
    const insight = insightByKey.get(key)
    const timelineNode = timelineByKey.get(key)
    const usageEntry = usageByKey.get(key)
    const activeWorker = activeByKey.get(key)
    const rawId =
      cleanText(insight?.dispatchId) ||
      cleanText(timelineNode?.dispatchId) ||
      cleanText(usageEntry?.id) ||
      rawIdByKey.get(key) ||
      key
    const dispatchId = rawId || key
    const dispatchUsage = usageEntry?.usage
    const failureNode =
      failureNodes.find((failure) => normKey(failure.dispatchId) === key) ??
      (timelineNode?.tone === 'failure'
        ? failureNodes.find((failure) => !cleanText(failure.dispatchId))
        : undefined)
    const display = insight ? insightWorkerDisplay(insight, friendlyDispatchLabel(dispatchId, input.ordinals)) : null
    const stageLabel = localize(display?.stageLabel ?? '')
    const taskTitle =
      cleanText(display?.title) ||
      cleanText(timelineNode?.taskTitle) ||
      cleanText(timelineNode?.title) ||
      cleanText(dispatchUsage?.taskTitle)
    const host = cleanText(timelineNode?.host ?? activeWorker?.host)
    const hostDetail = cleanText(timelineNode?.hostDetail ?? activeWorker?.hostDetail)
    const agent = timelineNode?.agent ?? activeWorker?.agent
    const agentIconSrc = timelineNode?.agentIconSrc ?? activeWorker?.agentIconSrc
    const modelStatus = timelineNode?.modelStatus ?? activeWorker?.modelStatus
    let modelLabel = cleanText(timelineNode?.modelLabel ?? activeWorker?.modelLabel)
    const resolvedModel = resolveExecutionModel([{ agent, modelLabel, modelStatus }])
    let modelShort = ''
    if (resolvedModel.label) {
      modelLabel = resolvedModel.label
      modelShort = shortModelDisplayName(resolvedModel.label) || shortModelName(resolvedModel.short)
    } else if (cleanText(dispatchUsage?.model)) {
      modelLabel = `${cleanText(dispatchUsage?.model)}${cleanText(dispatchUsage?.effort) ? `#${cleanText(dispatchUsage?.effort)}` : ''}`
      modelShort =
        shortModelDisplayName(modelLabel) || shortModelName(cleanText(dispatchUsage?.model)) || cleanText(dispatchUsage?.model)
    } else if (cleanText(insight?.model)) {
      modelLabel = `${cleanText(insight?.model)}${cleanText(insight?.effort) ? `#${cleanText(insight?.effort)}` : ''}`
      modelShort =
        shortModelDisplayName(modelLabel) || shortModelName(cleanText(insight?.model)) || cleanText(insight?.model)
    }
    const startedAtMs =
      finiteTimestamp(dispatchUsage?.dispatchedAtMs) ??
      finiteTimestamp(insight?.startedAtMs) ??
      finiteTimestamp(activeWorker?.startedAtMs) ??
      finiteTimestamp(timelineNode?.timestampMs)
    const completedAtMs =
      finiteTimestamp(dispatchUsage?.completedAtMs) ?? finiteTimestamp(insight?.completedAtMs)
    const activeState = normalizeState(activeWorker?.state)
    const usageState = normalizeState(dispatchUsage?.workerState ?? dispatchUsage?.dispatchStatus ?? dispatchUsage?.dockState)
    const status = resolveWorkerStatus(timelineNode, activeState, usageState, insight, failureNode)
    const inProgress =
      insight?.inProgress === true ||
      dispatchUsage?.timingStatus === 'running' ||
      WORKING_STATES.has(activeState) ||
      WORKING_STATES.has(usageState) ||
      cleanText(timelineNode?.badge) === 'Executando'
    const roundsPeak = finiteNonNegative(dispatchUsage?.rounds?.peakContext)
    const insightPeak = finiteNonNegative(insight?.peakContextTokens)
    const peakContextTokens =
      roundsPeak !== undefined && roundsPeak > 0 ? roundsPeak : insightPeak ?? roundsPeak
    const contextLimit = effectiveContextCap(
      insight?.contextLimit ?? dispatchUsage?.modelContextLimit ?? timelineNode?.modelContextLimit
    )
    const peakView = formatExecutionPeakContext(peakContextTokens, contextLimit)
    const peakPct = peakView?.pct
    const cacheMiss = hasRelevantCacheMiss(dispatchUsage)
    const contextAlert = executionGraphContextAlert(peakPct, cacheMiss) || status.failed
    const usageDuration = dispatchUsage ? formatDispatchDuration(dispatchUsage, nowMs) : '—'
    let durationLabel = usageDuration !== '—' ? usageDuration : ''
    let durationMs = dispatchUsage ? dispatchDurationMs(dispatchUsage, nowMs) : undefined
    if (!durationLabel) {
      const insightDuration = finiteNonNegative(insight?.durationMs)
      const insightStart = finiteTimestamp(insight?.startedAtMs)
      const insightEnd = finiteTimestamp(insight?.completedAtMs)
      const fallbackMs =
        insightDuration ??
        (insightStart !== undefined && insightEnd !== undefined && insightEnd >= insightStart
          ? insightEnd - insightStart
          : undefined)
      if (fallbackMs !== undefined) {
        durationMs = fallbackMs
        durationLabel = formatDurationPrecise(fallbackMs)
      }
    }
    const semantic: ExecutionGraphTone =
      status.failed || contextAlert || cacheMiss ? 'amber' : status.semantic
    const node = baseNode(`worker:${dispatchId}`, 'worker', claimedParent.get(key) ?? 'root')
    node.label = display?.label || friendlyDispatchLabel(dispatchId, input.ordinals)
    node.stageLabel = stageLabel || undefined
    node.taskTitle = taskTitle || undefined
    node.subtitle =
      [stageLabel, taskTitle].filter(Boolean).join(' · ') ||
      modelShort ||
      host ||
      dispatchId ||
      localize('—')
    node.badge = createWorkerBadge(peakPct, durationLabel)
    node.tone = semantic
    node.statusLabel = localize(status.label)
    node.statusTone = status.tone
    node.statusTitle = localize(status.title)
    node.roleTag = localize(status.label)
    node.dispatchId = dispatchId
    if (timelineNode) node.timelineNode = timelineNode
    if (insight) node.insight = insight
    if (dispatchUsage) node.usage = dispatchUsage
    if (startedAtMs !== undefined) node.startedAtMs = startedAtMs
    if (completedAtMs !== undefined) node.completedAtMs = completedAtMs
    if (durationMs !== undefined) node.durationMs = durationMs
    node.durationLabel =
      durationLabel ||
      (durationMs !== undefined ? formatDurationPrecise(durationMs) : undefined)
    node.inProgress = inProgress
    if (peakContextTokens !== undefined) node.peakContextTokens = peakContextTokens
    node.contextLimit = contextLimit
    if (peakPct !== undefined) {
      node.peakPct = peakPct
      node.contextMeasured = true
    }
    node.contextAlert = contextAlert
    if (typeof insight?.tokensTotal === 'number' && Number.isFinite(insight.tokensTotal)) {
      node.tokensTotal = insight.tokensTotal
    }
    const failureSummary = cleanText(
      failureNode?.subtitle ||
        failureNode?.reasonSummary ||
        timelineNode?.reasonSummary
    )
    const rawFailure = cleanText(failureNode?.reasonRaw || timelineNode?.reasonRaw)
    if (failureSummary) node.failureSummary = failureSummary
    if (rawFailure) node.rawFailure = rawFailure
    const workspaceId = cleanText(timelineNode?.workspaceId ?? activeWorker?.workspaceId)
    const worktreeBranch = cleanText(timelineNode?.worktreeBranch ?? activeWorker?.worktreeBranch)
    const worktreeIdentityKey = cleanText(
      timelineNode?.worktreeIdentityKey ?? activeWorker?.worktreeIdentityKey
    )
    const agentSessionId = cleanText(activeWorker?.agentSessionId)
    if (workspaceId) node.workspaceId = workspaceId
    if (worktreeBranch) node.worktreeBranch = worktreeBranch
    if (worktreeIdentityKey) node.worktreeIdentityKey = worktreeIdentityKey
    if (agentSessionId) node.agentSessionId = agentSessionId
    const hostId = cleanText(timelineNode?.hostId ?? activeWorker?.hostId)
    if (hostId) node.hostId = hostId
    if (host) node.host = host
    if (hostDetail) node.hostDetail = hostDetail
    if (agent) node.agent = agent
    node.agentIconSrc = resolveWorkerAgentIconSrc({
      agentIconSrc,
      agent: agent ?? undefined,
      model: dispatchUsage?.model
    })
    if (modelLabel) node.modelLabel = modelLabel
    if (modelStatus) node.modelStatus = modelStatus
    if (modelShort) node.modelShort = modelShort
    if (timelineNode?.timestampMs !== undefined) node.timestampMs = timelineNode.timestampMs
    const runningWorker = inProgress || status.tone === 'st-work'
    const currentTool = runningWorker ? cleanText(activeWorker?.currentTool) : ''
    if (currentTool) node.currentTool = currentTool.slice(0, 90)
    node.executionActive = Boolean(activeWorker)
    workers.push(node)
  }

  const sortedWorkers = workers.slice().sort(compareWorkers)
  const workerRoundIndex = new Map<string, number>()
  sortedWorkers.forEach((worker, index) => {
    const roundLabel = `W${index + 1}`
    workerRoundIndex.set(worker.id, index + 1)
    worker.roundLabel = roundLabel
    const baseLabel = cleanExecutionLabel(worker.label)
    if (
      !baseLabel ||
      baseLabel.toLowerCase() === roundLabel.toLowerCase() ||
      /^(?:w#?|r)\d+$/i.test(baseLabel)
    ) {
      worker.label = roundLabel
    } else {
      worker.label = `${roundLabel} · ${baseLabel}`
    }
  })

  const workersByDispatchKey = new Map<string, ExecutionGraphNode>()
  for (const worker of sortedWorkers) {
    const key = normKey(worker.dispatchId)
    if (key && !workersByDispatchKey.has(key)) workersByDispatchKey.set(key, worker)
  }

  const validatorValidatedWorkers = new Map<string, ExecutionGraphNode[]>()
  const validatorTime = (node: ExecutionGraphNode): number | undefined =>
    finiteTimestamp(node.startedAtMs) ?? finiteTimestamp(node.delegatedSession?.createdAtMs)
  const workerEnd = (worker: ExecutionGraphNode): number => {
    const completed = finiteTimestamp(worker.completedAtMs)
    if (completed !== undefined) return completed
    if (worker.inProgress === true) return Number.POSITIVE_INFINITY
    return finiteTimestamp(worker.startedAtMs) ?? Number.NEGATIVE_INFINITY
  }
  const sortedValidators = validatorNodes
    .slice()
    .sort((a, b) => {
      const aTime = validatorTime(a)
      const bTime = validatorTime(b)
      if (aTime !== undefined && bTime !== undefined && aTime !== bTime) return aTime - bTime
      if (aTime !== undefined && bTime === undefined) return -1
      if (aTime === undefined && bTime !== undefined) return 1
      return a.id.localeCompare(b.id)
    })
  const assignValidatedWorkers = (validator: ExecutionGraphNode): void => {
    const explicit = validatorExplicitDispatchIds.get(validator.id)
    let validated: ExecutionGraphNode[] = []
    if (explicit && explicit.size > 0) {
      validated = sortedWorkers.filter((worker) => explicit.has(normKey(worker.dispatchId)))
    }
    if (validated.length === 0) {
      const time = validatorTime(validator)
      if (time === undefined) {
        validated = sortedWorkers.slice()
      } else {
        validated = sortedWorkers.filter((worker) => workerEnd(worker) <= time)
        if (validated.length === 0) {
          validated = sortedWorkers.filter((worker) => {
            const start = finiteTimestamp(worker.startedAtMs)
            return start !== undefined && start <= time
          })
        }
      }
    }
    validatorValidatedWorkers.set(validator.id, validated)
    if (validated.length === 1) {
      const round = workerRoundIndex.get(validated[0].id)
      if (round) {
        validator.roundLabel = `W${round}`
        const baseRole = (validator.roleTag ?? localize('Validador')).replace(/\s*\((?:R|W#?)\d+\)$/, '')
        validator.roleTag = `${baseRole} (${validator.roundLabel})`
      }
    }
  }
  for (const validator of sortedValidators) assignValidatedWorkers(validator)
  return finalizeExecutionGraph({
    item,
    nowMs,
    localize,
    ownerBot,
    insights,
    bots,
    participants,
    timelineValidatorEntries,
    matchesNamedToken,
    coordinatorNodes,
    validatorNodes,
    allDelegatedNodes,
    sortedWorkers,
    sortedValidators,
    validatorValidatedWorkers,
    assignValidatedWorkers,
    validatorTime,
    claimedCountByNode,
    registerValidatorDispatchIds
  })
}
