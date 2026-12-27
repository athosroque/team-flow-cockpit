// Montagem final de `buildSnapshot` (entrada -> snapshot determinístico).
// Orquestra os demais submódulos de `graph-builder/` sem tocar I/O.

import { agentEngine } from '../bot-fs-reader'
import { applyOverlayToBotRecord, overlayLookup } from '../local-overlay'
import { formatBrasiliaDateTime, formatUtcTimesToBrasilia, hostKindOf, isValidTimestampMs, itemCompositeKey, questionPreviewText, workerDoneReturnDispatchIds, workerTerminalOutcome } from '../view-helpers'
import { handoffTargetKindOf } from '../esteira-classificacao'
import type { HandoffTargetKind } from '../esteira-classificacao'
import { mergeDispatchLinksWithUsage } from '../item-delegations'
import { normalizeOrcaSessionId } from '../orca-session'
import { activityFeedFor, buildItemUsage, findItemUsageRecord, sessionTaskChecklistFor } from '../usage-enrich'
import type { ActivityFeedEvent, BotNode, BotFsRecord, BuildInput, LocalOverlay, RawBotChat, TaskFlowItem, TelemetrySnapshot } from '../../types'

import { botDispatchesActivityAtMs, buildSessionModelMap, chatSessionIdOf, clampText, cleanText, itemLastActivityAtMs, latestTimestamp, lookupBotData, modelChatForBot, selectBotChats, sessionIdsFromFields, short, validTimestamp, workerExecutionActivityAtMs } from './chat-model'
import { buildHandoffOriginMap, buildLiveSessions, findWorktree, handoffOriginFor, isActiveWorker, workerState } from './worker-live'
import { currentToolForDispatch, deriveItemOrigin, deriveItemRepo, deriveNextStep, deriveProgress, deriveStage, deriveStatus, extractPrInfo, extractQuestionText, issueLink, lastDispatchLink, normalizeFlowStage, sortItems } from './items-flow'
import type { ItemContext, NextStepContext } from './items-flow'
import { attachDelegatedSessionBots, attachItemTaskChecklists, buildEdges, buildWorkerExecutions, composeBotNode, itemHostScopeKey, liveStateFor } from './workers'
import { buildItemTimeline, rawPrWorktreeId, summarize, workspaceFromReference } from './timeline'
import { buildSessionBotMap, enforceTaskChecklistBudget } from './snapshot-budget'

/** Monta o snapshot completo. Determinístico para a mesma entrada. */
export function buildSnapshot(input: BuildInput): TelemetrySnapshot {
  const overlay: LocalOverlay | undefined = input.localOverlay
  const bots = input.bots.map((record) => applyOverlayToBotRecord(record, overlay))
  const effectiveOwnerName = input.ownerName?.trim() || overlay?.ownerName?.trim() || ''
  const effectiveRemoteLabel = input.remoteLabel?.trim() || overlay?.remoteLabel?.trim() || ''
  const stageLabels = overlay?.stageLabels
  const botMetaById = new Map(input.botMeta.map((meta) => [meta.id, meta]))
  const botByFolder: Record<string, BotFsRecord> = {}
  for (const record of bots) botByFolder[record.folder] = record

  const activeDispatches = new Set(
    input.workers.filter(isActiveWorker).map((worker) => worker.dispatchId)
  )
  const botNameById = new Map(bots.map((record) => [record.id, record.name]))
  const knownBotNames = [
    ...new Set(
      [...bots.map((record) => record.name), ...input.botMeta.map((meta) => meta.name)]
        .map((name) => name.trim())
        .filter(Boolean)
    )
  ]

  const itemByNumber = new Map<string, TaskFlowItem>()
  const itemsByBotId = new Map<string, TaskFlowItem[]>()
  const botChatsByBotId = new Map<string, RawBotChat[]>()

  for (const record of bots) {
    const ownerEngine = agentEngine(record.agent)
    const context: ItemContext = {
      now: input.now,
      showDoneHours: input.showDoneHours,
      activeDispatches,
      ownerEngine,
      ownerBotName: record.name
    }
    const meta = botMetaById.get(record.id)
    const botChats =
      lookupBotData(input.botChats, {
        id: record.id,
        name: record.name,
        hostKind: meta?.hostKind
      }) ?? []
    botChatsByBotId.set(record.id, botChats)
    const rawItems =
      lookupBotData(input.itemsByBotName, {
        id: record.id,
        name: record.name,
        hostKind: meta?.hostKind
      }) ?? []
    for (const raw of rawItems) {
      const status = deriveStatus(raw, context)
      const updatedAtMs = validTimestamp(raw.updatedAt) ?? validTimestamp(raw.lastActivityAt) ?? 0
      if (status === 'done') {
        const horizon = input.showDoneHours * 3_600_000
        if (input.now - updatedAtMs > horizon) continue
      }
      const ownerBotId = raw.owner?.botId ?? record.id
      const ownerBotName = raw.owner?.name ?? botNameById.get(ownerBotId) ?? record.name
      const directDispatches = (raw.links ?? [])
        .filter((link) => link.kind === 'dispatch' && link.ref)
        .map((link) => link.ref as string)
      const ownerMeta = botMetaById.get(ownerBotId)
      const ownerRecord = bots.find((candidate) => candidate.id === ownerBotId)
      const prWorktree = rawPrWorktreeId(raw)
      const prWorktreeHostId = prWorktree
        ? workspaceFromReference(prWorktree, input.worktrees).hostId
        : undefined
      const remoteOwnerForUsage =
        ownerMeta?.hostKind === 'ssh' ||
        ownerRecord?.hostKind === 'ssh' ||
        (prWorktreeHostId != null && hostKindOf(undefined, prWorktreeHostId) === 'ssh')
      const usageRecordForLinks =
        !remoteOwnerForUsage && input.localUsage
          ? findItemUsageRecord(input.localUsage, ownerBotId, raw.number, directDispatches)
          : undefined
      const mergedLinks = mergeDispatchLinksWithUsage(
        raw.links,
        usageRecordForLinks?.dispatchIds,
        input.localUsage?.dispatches
      )
      const dispatches = mergedLinks
        .filter((link) => link.kind === 'dispatch' && link.ref)
        .map((link) => link.ref as string)
      const last = lastDispatchLink({ ...raw, links: mergedLinks })
      const waitText = cleanText(raw.wait?.text)
      const questionText = extractQuestionText(raw.question)
      const descriptionText = cleanText(raw.description)
      const doneMeansText = cleanText(raw.doneMeans)
      const pr = extractPrInfo(raw)
      const linkedIssueUrl = issueLink(raw)
      const assigneeName = cleanText(raw.assignee?.name)
      const assigneeId = cleanText(raw.assignee?.botId)
      const assigneeBotName =
        assigneeName && assigneeName.toLowerCase() !== ownerBotName.toLowerCase()
          ? assigneeName
          : undefined
      const handoffTargetName =
        assigneeBotName ??
        (assigneeId && assigneeId.toLowerCase() !== ownerBotId.toLowerCase()
          ? assigneeId
          : undefined)
      const handoffBotRecord = handoffTargetName
        ? bots.find(
            (candidateRecord) =>
              candidateRecord.id.toLowerCase() === handoffTargetName.toLowerCase() ||
              candidateRecord.name.trim().toLowerCase() === handoffTargetName.toLowerCase()
          )
        : undefined
      const handoffTargetKind = handoffTargetName
        ? handoffTargetKindOf([
            handoffTargetName,
            handoffBotRecord?.name,
            handoffBotRecord?.fullRoleLabel
          ])
        : null
      const activeItemWorkers = input.workers.filter(
        (worker) => isActiveWorker(worker) && dispatches.includes(worker.dispatchId)
      )
      let activeAuthorWorker = false
      let activeHandoffTarget: HandoffTargetKind | null = null
      const handoffRank: Record<HandoffTargetKind, number> = {
        auditor: 1,
        integration: 2,
        validation: 3
      }
      for (const worker of activeItemWorkers) {
        const tree = worker.workspace ? findWorktree(input.worktrees, worker.workspace) : undefined
        const parentBotRaw = cleanText(tree?.bot) ?? ''
        const parentKey = parentBotRaw.toLowerCase()
        const parentIsOwner =
          Boolean(parentKey) &&
          (parentKey === ownerBotName.trim().toLowerCase() ||
            parentKey === ownerBotId.trim().toLowerCase() ||
            (ownerRecord
              ? parentKey === ownerRecord.folder.trim().toLowerCase() ||
                parentKey === ownerRecord.name.trim().toLowerCase()
              : false))
        const targetKind =
          parentBotRaw && !parentIsOwner ? handoffTargetKindOf([parentBotRaw]) : null
        if (targetKind) {
          if (!activeHandoffTarget || handoffRank[targetKind] > handoffRank[activeHandoffTarget]) {
            activeHandoffTarget = targetKind
          }
        } else {
          activeAuthorWorker = true
        }
      }
      const stage = deriveStage(raw, status, {
        botStages: overlay?.botStages,
        botStageLookup: (candidate) => {
          const byOverlay = normalizeFlowStage(
            overlayLookup(overlay?.botStages, [candidate.name, candidate.botId])
          )
          if (byOverlay) return byOverlay
          const rec = bots.find(
            (candidateRecord) =>
              (candidate.botId && candidateRecord.id === candidate.botId) ||
              (candidate.name &&
                candidateRecord.name.trim().toLowerCase() === candidate.name.trim().toLowerCase())
          )
          return rec
            ? normalizeFlowStage(
                overlayLookup(overlay?.botStages, [rec.folder, rec.id, rec.name])
              )
            : undefined
        },
        signals: {
          handoffTargetName,
          handoffTargetRole: handoffBotRecord?.fullRoleLabel ?? null,
          handoffTargetKind,
          activeWorkerCount: activeItemWorkers.length,
          activeAuthorWorker,
          activeHandoffTarget,
          ownerBotId,
          ownerBotName
        }
      })
      const origin = deriveItemOrigin(raw, ownerBotName, knownBotNames, {
        ownerName: effectiveOwnerName
      })
      const chatInfo = raw.chat?.id
        ? botChats.find((chat) => chat.id === raw.chat?.id)
        : undefined
      const rawChatTitle = cleanText(chatInfo?.title) ?? cleanText(raw.chat?.title)
      const normalizedChatTitle =
        rawChatTitle && /^home(?:\s+(?:chat|session))?$/i.test(rawChatTitle)
          ? 'Home Chat'
          : rawChatTitle
      const chatIsHome = Boolean(
        chatInfo?.home === true ||
          (raw.chat?.id != null && !rawChatTitle) ||
          (rawChatTitle != null && /\bhome\b/i.test(rawChatTitle))
      )
      const chatTitle =
        normalizedChatTitle ?? (raw.chat?.id != null ? 'Home Chat' : undefined)
      const currentTool = currentToolForDispatch(input, last?.ref ?? dispatches[0])
      const nextStepContext: NextStepContext = {
        ...(currentTool ? { currentTool } : {}),
        ownerBotName,
        activeDispatches
      }
      const formatReferenceMs = isValidTimestampMs(updatedAtMs) ? updatedAtMs : input.now
      const questionPreview =
        status === 'needs-you' && questionText
          ? questionPreviewText(formatUtcTimesToBrasilia(questionText, formatReferenceMs))
          : undefined
      const createdAtMs = validTimestamp(raw.createdAt)
      const snoozedUntilMs = validTimestamp(raw.snoozedUntil)
      const item: TaskFlowItem = {
        number: raw.number,
        title: raw.title,
        ownerBotId,
        ownerBotName,
        currentStage: stage,
        nextStepLabel: clampText(formatUtcTimesToBrasilia(deriveNextStep(raw, status, stage, last?.ref ?? dispatches[0], 240, nextStepContext), formatReferenceMs), 1_000),
        fullNextStepLabel: clampText(formatUtcTimesToBrasilia(deriveNextStep(raw, status, stage, last?.ref ?? dispatches[0], Number.POSITIVE_INFINITY, nextStepContext), formatReferenceMs)),
        status,
        progressPct: deriveProgress(stage, status),
        ...(waitText ? { waitingReason: clampText(formatUtcTimesToBrasilia(waitText, formatReferenceMs)) } : {}),
        ...(questionText ? { question: clampText(formatUtcTimesToBrasilia(questionText, formatReferenceMs)) } : {}),
        ...(questionPreview ? { questionPreview } : {}),
        ...(waitText ? { waitText: clampText(formatUtcTimesToBrasilia(waitText, formatReferenceMs)), fullWaitText: clampText(formatUtcTimesToBrasilia(waitText, formatReferenceMs)) } : {}),
        ...(pr?.url ? { linkedPrUrl: pr.url } : {}),
        ...(pr?.number != null ? { linkedPrNumber: pr.number } : {}),
        ...(pr?.state ? { linkedPrState: pr.state } : {}),
        ...(pr?.checks ? { linkedPrChecks: pr.checks } : {}),
        ...(pr?.review ? { linkedPrReview: pr.review } : {}),
        ...(pr?.ref ? { linkedPrRef: pr.ref } : {}),
        activeWorkerCount: activeItemWorkers.length,
        ...(handoffTargetName ? { handoffTargetName } : {}),
        ...(handoffBotRecord && handoffBotRecord.id.toLowerCase() !== ownerBotId.toLowerCase()
          ? { handoffTargetBotId: handoffBotRecord.id }
          : {}),
        ...(linkedIssueUrl !== undefined ? { linkedIssueUrl } : {}),
        ...(descriptionText ? { description: short(descriptionText, 300), fullDescription: clampText(descriptionText) } : {}),
        ...(doneMeansText ? { doneMeans: short(doneMeansText, 300), fullDoneMeans: clampText(doneMeansText) } : {}),
        ...(snoozedUntilMs != null ? { snoozedUntilMs } : {}),
        ...(assigneeBotName ? { assigneeBotName } : {}),
        ...(origin.label ? { originLabel: origin.label } : {}),
        ...(origin.requester ? { originRequester: origin.requester } : {}),
        ...(origin.direct ? { originDirect: true } : {}),
        ...(origin.via ? { originVia: origin.via } : {}),
        linkedDispatches: dispatches,
        ...(raw.chat?.id != null
          ? {
              chatId: raw.chat.id,
              ...(chatTitle ? { chatTitle } : {}),
              chatIsHome
            }
          : {}),
        updatedAtMs,
        ...(createdAtMs != null ? { createdAtMs } : {}),
        ...(last?.state != null ? { lastWorkerState: last.state } : {})
      }
      const timeline = buildItemTimeline({
        item: { ...raw, links: mergedLinks },
        status,
        stage,
        nextStepLabel: item.nextStepLabel,
        ownerBotName,
        ownerEngine,
        workers: input.workers,
        worktrees: input.worktrees,
        workerShows: input.workerShows,
        stageLabels,
        ...(input.modelContextLimits ? { modelContextLimits: input.modelContextLimits } : {})
      })
      if (timeline.nodes.length > 0) item.timelineNodes = timeline.nodes
      if (timeline.linkedWorkspaceId) item.linkedWorkspaceId = timeline.linkedWorkspaceId
      if (timeline.linkedWorkspaceLabel) item.linkedWorkspaceLabel = timeline.linkedWorkspaceLabel
      if (timeline.linkedWorkspaceBranch) item.linkedWorkspaceBranch = timeline.linkedWorkspaceBranch
      if (timeline.linkedWorkspaceIdentityKey) {
        item.linkedWorkspaceIdentityKey = timeline.linkedWorkspaceIdentityKey
      }
      if (timeline.linkedWorkspaceHostId) item.linkedWorkspaceHostId = timeline.linkedWorkspaceHostId
      if (timeline.linkedWorkspaceExists !== undefined) {
        item.linkedWorkspaceExists = timeline.linkedWorkspaceExists
      }
      const repoName = deriveItemRepo(raw, input, timeline)
      if (repoName) item.repoName = repoName
      const itemKey = `${itemHostScopeKey({
        id: record.id,
        hostKind: meta?.hostKind,
        hostId: meta?.hostId
      })}\u0000${ownerBotId}\u0000${item.number}`
      if (!itemByNumber.has(itemKey)) {
        itemByNumber.set(itemKey, item)
        const owned = itemsByBotId.get(ownerBotId) ?? []
        owned.push(item)
        itemsByBotId.set(ownerBotId, owned)
      }
    }
  }

  const items = [...itemByNumber.values()]
  if (input.localUsage) {
    for (const item of items) {
      const meta = botMetaById.get(item.ownerBotId)
      const ownerRecord = bots.find((record) => record.id === item.ownerBotId)
      const remoteOwner =
        meta?.hostKind === 'ssh' ||
        ownerRecord?.hostKind === 'ssh' ||
        (item.linkedWorkspaceHostId != null &&
          hostKindOf(undefined, item.linkedWorkspaceHostId) === 'ssh')
      if (remoteOwner) continue
      const usageRecord = findItemUsageRecord(
        input.localUsage,
        item.ownerBotId,
        item.number,
        item.linkedDispatches
      )
      if (!usageRecord) continue
      item.usage = buildItemUsage(
        usageRecord,
        input.localUsage,
        item.linkedDispatches,
        input.modelContextLimits
      )
    }
  }
  const handoffOrigins = buildHandoffOriginMap(items, input.localUsage)
  const agentModels = buildSessionModelMap(input)
  const workspaceBySessionId = new Map<string, string>()
  for (const tree of input.worktrees ?? []) {
    if (!tree?.worktreeId) continue
    for (const agent of tree.agents ?? []) {
      if (!agent) continue
      for (const sessionId of sessionIdsFromFields(agent as unknown as Record<string, unknown>)) {
        const key = sessionId.toLowerCase()
        if (!workspaceBySessionId.has(key)) workspaceBySessionId.set(key, tree.worktreeId)
      }
    }
  }

  const botNodes: BotNode[] = bots.map((record) => {
    const meta = botMetaById.get(record.id)
    const botItems = items.filter((item) => item.ownerBotId === record.id)
    return composeBotNode(
      record,
      meta,
      botItems,
      [],
      botChatsByBotId.get(record.id) ?? [],
      input.modelContextLimits
    )
  })

  const orderedBots = [...botNodes].sort((a, b) => {
    const engineRank = (bot: BotNode) => (bot.agent === 'antigravity' ? 0 : 1)
    const byEngine = engineRank(a) - engineRank(b)
    return byEngine !== 0 ? byEngine : a.name.localeCompare(b.name, 'pt-BR')
  })
  const sessionBots = buildSessionBotMap(orderedBots, input)
  attachDelegatedSessionBots(items, sessionBots, orderedBots)

  const workersByParent = buildWorkerExecutions(
    input,
    botNodes,
    botByFolder,
    itemsByBotId,
    agentModels,
    sessionBots
  )
  const sessionsByParent = buildLiveSessions(input, botNodes, workersByParent, items, agentModels, handoffOrigins)
  for (const bot of botNodes) {
    const workers = [
      ...(workersByParent.get(bot.id) ?? []),
      ...(sessionsByParent.get(bot.id) ?? [])
    ].sort((a, b) => b.startedAtMs - a.startedAtMs)
    const returnDoneIds = workerDoneReturnDispatchIds(workers)
    for (const worker of workers) {
      if (worker.kind === 'session') continue
      const terminal = workerTerminalOutcome(worker)
      if (terminal === 'failed' || terminal === 'stopped') continue
      const dispatchKey = worker.dispatchId.trim().toLowerCase()
      if (terminal === 'succeeded' || returnDoneIds.has(dispatchKey)) {
        worker.state = 'succeeded'
      }
    }
    bot.activeWorkers = workers
    // Topo do card fixo no chat Home: modelo/esforço/teto vêm de `composeBotNode`
    // (chat Home via `modelChatForBot`) e nunca são sobrescritos por uma sessão viva
    // de handoff/chat secundário nem por worker algum.
    bot.activeChatsCount = Math.max(bot.activeChatsCount, sessionsByParent.get(bot.id)?.length ?? 0)
    bot.liveState = liveStateFor(
      bot.needsYouCount,
      workers,
      items.filter((item) => item.ownerBotId === bot.id)
    )
    const meta = botMetaById.get(bot.id)
    const record = bots.find((candidate) => candidate.id === bot.id)
    const remoteBot =
      meta?.hostKind === 'ssh' || record?.hostKind === 'ssh' || bot.hostKind === 'ssh'
    const localUsage = remoteBot ? undefined : input.localUsage
    const telemetryChecked = Boolean(localUsage)
    const chats = botChatsByBotId.get(bot.id) ?? []
    const activeChatIds = new Set<string>()
    const runningChatIds = new Set<string>()
    const workerCreatorChatIds = new Set<string>()
    const chatWorkspaceIds = new Map(workspaceBySessionId)
    for (const worker of bot.activeWorkers) {
      const isSessionWorker =
        worker.kind === 'session' ||
        (worker.dispatchId ?? '').trim().toLowerCase().startsWith('session:')
      if (!isSessionWorker) {
        for (const raw of [worker.creatorSessionId, worker.chatId]) {
          const trimmed = (raw ?? '').trim()
          if (!trimmed) continue
          const normalized = normalizeOrcaSessionId(trimmed) ?? trimmed.toLowerCase()
          if (normalized) workerCreatorChatIds.add(normalized)
        }
      }
      if (!worker.chatId) continue
      const key = worker.chatId.toLowerCase()
      activeChatIds.add(key)
      const workerState = (worker.rawState ?? '').trim().toLowerCase()
      if (
        worker.state === 'working' ||
        workerState === 'working' ||
        workerState === 'running' ||
        workerState === 'in_progress' ||
        workerState === 'in-progress' ||
        workerState === 'active' ||
        workerState === 'busy'
      ) {
        runningChatIds.add(key)
      }
      if (worker.workspaceId && !chatWorkspaceIds.has(key)) {
        chatWorkspaceIds.set(key, worker.workspaceId)
      }
    }
    const selection = selectBotChats(chats, localUsage, {
      telemetryChecked,
      fallbackChat: modelChatForBot(chats),
      botAgent: bot.rawAgent ?? bot.agent,
      ...(input.modelContextLimits ? { modelContextLimits: input.modelContextLimits } : {}),
      ...(activeChatIds.size > 0 ? { activeChatIds } : {}),
      ...(runningChatIds.size > 0 ? { runningChatIds } : {}),
      ...(workerCreatorChatIds.size > 0 ? { workerCreatorChatIds } : {}),
      ...(chatWorkspaceIds.size > 0 ? { workspaceIdBySessionId: chatWorkspaceIds } : {}),
      ...(bot.hostId ? { hostId: bot.hostId } : {})
    })
    if (selection.telemetryChat) bot.telemetryChat = selection.telemetryChat
    if (selection.latestChat) bot.latestChat = selection.latestChat
    if (selection.recentNonHomeChat) {
      const originSessionId = handoffOriginFor(
        handoffOrigins,
        selection.recentNonHomeChat.sessionId || selection.recentNonHomeChat.chatId
      )
      if (originSessionId) selection.recentNonHomeChat.originSessionId = originSessionId
      bot.recentNonHomeChat = selection.recentNonHomeChat
    }
    if (selection.activeNonHomeChats && selection.activeNonHomeChats.length > 0) {
      for (const activeChat of selection.activeNonHomeChats) {
        const originSessionId = handoffOriginFor(
          handoffOrigins,
          activeChat.sessionId || activeChat.chatId
        )
        if (originSessionId) activeChat.originSessionId = originSessionId
      }
      bot.activeNonHomeChats = selection.activeNonHomeChats
    }
    if (selection.telemetryChat?.isHome) {
      const homeTasks = sessionTaskChecklistFor(localUsage, selection.telemetryChat.sessionId)
      if (homeTasks && homeTasks.total > 0) bot.homeTasks = homeTasks
    }
    if (telemetryChecked) bot.hasLocalTelemetry = selection.hasLocalTelemetry === true
    if (telemetryChecked) {
      if (selection.chatScopeLabel) bot.chatScopeLabel = selection.chatScopeLabel
      if (selection.chatLastActivityAtMs !== undefined) {
        bot.chatLastActivityAtMs = selection.chatLastActivityAtMs
      } else {
        delete bot.chatLastActivityAtMs
      }
      if (selection.chatTokens) {
        bot.chatTokens = selection.chatTokens
        if (selection.chatUsageId) bot.chatUsageId = selection.chatUsageId
      } else {
        delete bot.chatTokens
        delete bot.chatUsageId
      }
      if (selection.chatRounds) bot.chatRounds = selection.chatRounds
      else delete bot.chatRounds
      if (selection.chatTelemetryAvailable !== undefined) {
        bot.chatTelemetryAvailable = selection.chatTelemetryAvailable
      } else {
        delete bot.chatTelemetryAvailable
      }
    }
    const chatSessionIds = new Set<string>()
    for (const chat of chats) {
      const sessionId = chatSessionIdOf(chat)
      if (sessionId) chatSessionIds.add(sessionId.toLowerCase())
    }
    const lastActivityAtMs = latestTimestamp(
      selection.latestChatActivityAtMs,
      ...bot.activeWorkers.map((worker) => workerExecutionActivityAtMs(worker)),
      botDispatchesActivityAtMs(localUsage, bot.id, chatSessionIds)
    )
    if (lastActivityAtMs !== undefined) {
      bot.lastActivityAtMs = lastActivityAtMs
      bot.lastActivityAt = formatBrasiliaDateTime(lastActivityAtMs)
    }
  }

  const allWorkers = botNodes.flatMap((bot) => bot.activeWorkers)
  attachItemTaskChecklists(items, allWorkers, input.localUsage)
  const itemFeedSource = input.activityFeed ?? input.localUsage?.activityFeed
  for (const item of items) {
    const lastActivityAtMs = itemLastActivityAtMs(item, allWorkers, input.localUsage, itemFeedSource)
    if (lastActivityAtMs !== undefined) item.lastActivityAtMs = lastActivityAtMs
  }

  const sortedItems = sortItems(items)
  const feedSource = input.activityFeed ?? input.localUsage?.activityFeed
  let activityFeed: ActivityFeedEvent[] | undefined
  if (feedSource !== undefined) {
    const publicFeed = input.activityFeed
      ? input.activityFeed.slice(0, 25).map((event) => ({ ...event }))
      : activityFeedFor(input.localUsage)
    activityFeed = publicFeed.map((event) => {
      let nextEvent: ActivityFeedEvent = event
      if (event.dispatchId) {
        const worker = allWorkers.find((candidate) => candidate.dispatchId === event.dispatchId)
        if (worker) {
          nextEvent = {
            ...nextEvent,
            ...(!nextEvent.workspaceId && worker.workspaceId ? { workspaceId: worker.workspaceId } : {}),
            ...(!nextEvent.worktreeBranch && worker.worktreeBranch
              ? { worktreeBranch: worker.worktreeBranch }
              : {}),
            ...(!nextEvent.worktreeIdentityKey && worker.worktreeIdentityKey
              ? { worktreeIdentityKey: worker.worktreeIdentityKey }
              : {}),
            ...(!nextEvent.hostId && worker.hostId ? { hostId: worker.hostId } : {}),
            ...(!nextEvent.botId && worker.parentBotId ? { botId: worker.parentBotId } : {}),
            ...(!nextEvent.chatId && worker.chatId ? { chatId: worker.chatId } : {})
          }
        }
      }
      if (nextEvent.itemNumber === undefined) return nextEvent
      const linkedItem = sortedItems.find(
        (candidate) =>
          candidate.number === nextEvent.itemNumber &&
          (!nextEvent.itemOwnerBotId ||
            candidate.ownerBotId.trim().toLowerCase() ===
              nextEvent.itemOwnerBotId.trim().toLowerCase())
      )
      if (!linkedItem) return nextEvent
      return {
        ...nextEvent,
        itemNumber: linkedItem.number,
        itemOwnerBotId: linkedItem.ownerBotId,
        itemKey: itemCompositeKey(linkedItem, orderedBots),
        ...(!nextEvent.botId ? { botId: linkedItem.ownerBotId } : {}),
        ...(!nextEvent.chatId && linkedItem.chatId ? { chatId: linkedItem.chatId } : {})
      }
    })
  }

  return enforceTaskChecklistBudget({
    generatedAtMs: input.now,
    revision: 0,
    bots: orderedBots,
    sessionBots,
    items: sortedItems,
    edges: buildEdges(orderedBots, items, allWorkers),
    summary: summarize(items, allWorkers),
    warnings: [],
    ...(activityFeed !== undefined ? { activityFeed } : {}),
    ...(effectiveOwnerName ? { ownerName: effectiveOwnerName } : {}),
    ...(effectiveRemoteLabel ? { remoteLabel: effectiveRemoteLabel } : {}),
    ...(stageLabels ? { stageLabels } : {})
  })
}
