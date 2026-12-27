import type {
  DelegatedSessionUsage,
  ItemPrincipalUsage,
  LocalItemUsageRecord,
  LocalUsageSnapshot,
  SessionModelInfo,
  TokenRoundSeries,
  TokenUsageSummary
} from '../../types'
import {
  modelLabelForModelSource,
  normalizeDelegationSessionId,
  parseModelWithEffort,
  type ItemDelegationResolver
} from '../item-delegations'
import {
  computeItemExecutionTimeline,
  extractItemStatusTransitions,
  type ItemInsightEventInput
} from '../item-insights-parser'
import {
  addTokenTotals,
  buildRoundSeries,
  emptyTokens,
  finalizeTokens,
  type ParsedTokenRound
} from './rounds-cache'
import {
  buildItemCostBreakdown,
  type ItemCostBreakdownSource
} from './cost-breakdown'
import type { ParsedItemRow } from './sqlite-readers'

export interface ItemContextEntry {
  dispatchId: string
  creatorSessionId?: string
  dispatchedAtMs?: number
  completedAtMs?: number
}

export interface AggregateItemUsageArgs {
  items: ParsedItemRow[]
  now: number
  snapshot: LocalUsageSnapshot
  nativeMap: Map<string, string[]>
  sessionModels: Record<string, SessionModelInfo>
  lookupNatives: (map: Map<string, string[]>, sessionId: unknown) => string[]
  parseRoundsInRange: (
    nativeIds: readonly string[],
    fromMs: number,
    endExclusiveMs: number
  ) => ParsedTokenRound[]
  windowTokensForNatives: (
    nativeIds: readonly string[],
    fromMs: number,
    toMs: number
  ) => TokenUsageSummary | undefined
  dispatchLinksByItemUid: Map<string, string[]>
  allLinksByItemUid: Map<string, string[]>
  itemEventTextsByUid: Map<string, string[]>
  itemStatusEventsByUid: Map<string, ItemInsightEventInput[]>
  dispatchWorkspacesByLower: Map<string, string>
  contextsByItemUid: Map<string, ItemContextEntry[]>
  contextsById: Map<string, ItemContextEntry>
  assigneeNativesByDispatch: Map<string, string[]>
  delegationResolver: ItemDelegationResolver
  delegationTargetIds: Set<string>
  dispatchParsedRoundsById?: ReadonlyMap<string, ParsedTokenRound[]>
  homeChatIds?: readonly string[]
  homeSessionIds?: ReadonlySet<string>
}

export function aggregateItemUsage(args: AggregateItemUsageArgs): void {
  const {
    items,
    now,
    snapshot,
    nativeMap,
    sessionModels,
    lookupNatives,
    parseRoundsInRange,
    windowTokensForNatives,
    dispatchLinksByItemUid,
    allLinksByItemUid,
    itemEventTextsByUid,
    itemStatusEventsByUid,
    dispatchWorkspacesByLower,
    contextsByItemUid,
    contextsById,
    assigneeNativesByDispatch,
    delegationResolver,
    delegationTargetIds,
    dispatchParsedRoundsById,
    homeChatIds,
    homeSessionIds
  } = args
    // Isolamento da Home compartilhada: sessões Home do bot (`homeChatIds`/domínio) e
    // qualquer chat usado por 2+ itens distintos nunca entram na soma de nenhum item.
    const sharedHomeSessionIds = new Set<string>()
    const addSharedHomeId = (value: unknown): void => {
      if (typeof value !== 'string') return
      const clean = value.trim().toLowerCase()
      if (clean) sharedHomeSessionIds.add(clean)
    }
    for (const chatId of homeChatIds ?? []) addSharedHomeId(chatId)
    for (const sessionId of homeSessionIds ?? []) addSharedHomeId(sessionId)
    const itemUidsByChatId = new Map<string, Set<string>>()
    for (const item of items) {
      const chatKey = item.chatId?.trim().toLowerCase()
      if (!chatKey) continue
      const uids = itemUidsByChatId.get(chatKey) ?? new Set<string>()
      uids.add(item.uid)
      itemUidsByChatId.set(chatKey, uids)
    }
    for (const [chatId, uids] of itemUidsByChatId) {
      if (uids.size >= 2) sharedHomeSessionIds.add(chatId)
    }
    for (const item of items) {
      let timeStatus: LocalItemUsageRecord['timeStatus'] = 'unknown'
      if (item.createdAtMs !== undefined && item.closedAtMs !== undefined) timeStatus = 'closed'
      else if (
        item.createdAtMs !== undefined &&
        item.status !== 'done' &&
        item.status !== 'canceled'
      ) {
        timeStatus = 'running'
      }
      // Vínculo direto: origin_ref ∪ item_links(kind='dispatch'). Depois: refs explícitos
      // (ctx_/dispatch:) e cadeia determinística msg_<id> -> handoff -> dispatch_contexts.
      const directContexts = new Map<string, ItemContextEntry>()
      for (const entry of contextsByItemUid.get(item.uid) ?? []) {
        directContexts.set(entry.dispatchId, entry)
      }
      for (const dispatchId of dispatchLinksByItemUid.get(item.uid) ?? []) {
        if (directContexts.has(dispatchId)) continue
        const entry = contextsById.get(dispatchId)
        if (entry) directContexts.set(dispatchId, entry)
      }
      const directCreators: string[] = []
      const seenDirectCreators = new Set<string>()
      for (const entry of directContexts.values()) {
        const creator = entry.creatorSessionId?.trim()
        if (!creator) continue
        const key = creator.toLowerCase()
        if (seenDirectCreators.has(key)) continue
        seenDirectCreators.add(key)
        directCreators.push(creator)
      }
      const ownerRootSessions: string[] = []
      const seenOwnerRoots = new Set<string>()
      const addOwnerRoot = (sessionId: string | undefined): void => {
        const clean = sessionId?.trim()
        if (!clean) return
        const key = clean.toLowerCase()
        if (seenOwnerRoots.has(key)) return
        seenOwnerRoots.add(key)
        ownerRootSessions.push(clean)
      }
      addOwnerRoot(item.chatId)
      for (const creator of directCreators) {
        const normalized = normalizeDelegationSessionId(creator)
        if (normalized && delegationTargetIds.has(normalized)) continue
        addOwnerRoot(creator)
      }
      const resolved = delegationResolver({
        linkRefs: allLinksByItemUid.get(item.uid) ?? [],
        eventTexts: itemEventTextsByUid.get(item.uid) ?? [],
        rootSessions: ownerRootSessions,
        itemNumber: item.number,
        itemUid: item.uid,
        linkedDispatchIds: dispatchLinksByItemUid.get(item.uid) ?? [],
        ...(item.createdAtMs !== undefined ? { windowStartMs: item.createdAtMs } : {}),
        windowEndMs: item.closedAtMs ?? now
      })
      const delegatedSessionIds = new Set(
        resolved.delegatedSessions.map((session) => session.sessionId.toLowerCase())
      )
      const rootSessionIds = new Set(
        [...(item.chatId ? [item.chatId] : []), ...directCreators].map((session) =>
          session.toLowerCase()
        )
      )
      const delegatedDispatchIdSet = new Set(resolved.delegatedDispatchIds)
      const mergedContexts = new Map<string, ItemContextEntry>(directContexts)
      for (const dispatchId of resolved.explicitDispatchIds) {
        if (mergedContexts.has(dispatchId) || delegatedDispatchIdSet.has(dispatchId)) continue
        const entry = contextsById.get(dispatchId)
        if (!entry) continue
        // Menção solta a `ctx_<id>` em comentário de outro item não puxa worker alheio:
        // só entra se o criador for a sessão-raiz do item ou uma sessão delegada por msg.
        const creator = entry.creatorSessionId?.trim().toLowerCase()
        if (creator && !rootSessionIds.has(creator) && !delegatedSessionIds.has(creator)) continue
        mergedContexts.set(dispatchId, entry)
      }
      for (const dispatchId of resolved.delegatedDispatchIds) {
        if (mergedContexts.has(dispatchId)) continue
        const entry = contextsById.get(dispatchId)
        if (entry) mergedContexts.set(dispatchId, entry)
      }
      const itemContexts = [...mergedContexts.values()].sort(
        (a, b) =>
          (a.dispatchedAtMs ?? Number.POSITIVE_INFINITY) -
            (b.dispatchedAtMs ?? Number.POSITIVE_INFINITY) ||
          a.dispatchId.localeCompare(b.dispatchId)
      )
      const dispatchIds = itemContexts.map((entry) => entry.dispatchId)
      const dispatchNativeIds = new Set<string>()
      for (const dispatchId of dispatchIds) {
        for (const nativeId of assigneeNativesByDispatch.get(dispatchId) ?? []) {
          dispatchNativeIds.add(nativeId)
        }
      }
      const totalTokens = emptyTokens()
      let hasAnyTokens = false
      let dispatchTelemetryIncomplete = false
      const costSources: ItemCostBreakdownSource[] = []
      let sharedHomeExcluded = false
      let excludedHomeCount = 0
      for (const dispatchId of dispatchIds) {
        const dispatch = snapshot.dispatches[dispatchId]
        if (!dispatch) continue
        if (dispatch.tokens) {
          addTokenTotals(totalTokens, dispatch.tokens)
          hasAnyTokens = true
        }
        const parsedDispatchRounds = dispatchParsedRoundsById?.get(dispatchId)
        if (parsedDispatchRounds && parsedDispatchRounds.length > 0) {
          costSources.push({
            rounds: parsedDispatchRounds,
            ...(dispatch.model ? { model: dispatch.model } : {}),
            ...(dispatch.effort ? { effort: dispatch.effort } : {})
          })
        }
        if (dispatch.timingStatus === 'no-end' && dispatch.dispatchedAtMs !== undefined) {
          dispatchTelemetryIncomplete = true
        }
        const natives = assigneeNativesByDispatch.get(dispatchId) ?? []
        if (!dispatch.tokens && natives.length === 0) dispatchTelemetryIncomplete = true
      }

      const principalChatIds: string[] = []
      const seenPrincipal = new Set<string>()
      const addPrincipal = (chatId: string | undefined): void => {
        const clean = chatId?.trim()
        if (!clean) return
        const key = clean.toLowerCase()
        if (seenPrincipal.has(key)) return
        seenPrincipal.add(key)
        principalChatIds.push(clean)
      }
      const isDelegatedCreator = (creator: string): boolean => {
        if (delegatedSessionIds.has(creator.toLowerCase())) return true
        const normalized = normalizeDelegationSessionId(creator)
        return Boolean(normalized && delegationTargetIds.has(normalized))
      }
      // Preserva a semântica existente: criadores dos despachos diretos são o bot principal,
      // exceto sessões reconhecidas como delegadas (nunca atribuir chat de outro bot ao dono).
      for (const entry of directContexts.values()) {
        const creator = entry.creatorSessionId?.trim()
        if (!creator) continue
        if (isDelegatedCreator(creator)) continue
        addPrincipal(creator)
      }
      if (principalChatIds.length === 0) {
        for (const entry of itemContexts) {
          const creator = entry.creatorSessionId?.trim()
          if (!creator) continue
          if (isDelegatedCreator(creator)) continue
          addPrincipal(creator)
        }
      }
      // Item delegado só por handoff (sem despacho direto): o bot dono entra pelo chat do item.
      if (
        principalChatIds.length === 0 &&
        (dispatchIds.length > 0 || resolved.delegatedSessions.length > 0)
      ) {
        addPrincipal(item.chatId)
      }
      const claimedSessionNatives = new Set<string>()
      const allowedPrincipalChatIds: string[] = []
      const excludedPrincipalChatIds: string[] = []
      for (const chatId of principalChatIds) {
        if (sharedHomeSessionIds.has(chatId.trim().toLowerCase())) {
          excludedPrincipalChatIds.push(chatId)
        } else {
          allowedPrincipalChatIds.push(chatId)
        }
      }
      if (excludedPrincipalChatIds.length > 0) {
        sharedHomeExcluded = true
        excludedHomeCount += excludedPrincipalChatIds.length
      }
      const principalTelemetryMissing = allowedPrincipalChatIds.some((chatId) => {
        const natives = lookupNatives(nativeMap, chatId)
        return natives.length === 0 && !sessionModels[chatId.toLowerCase()]
      })
      let principal: ItemPrincipalUsage | undefined
      if (principalChatIds.length > 0 && allowedPrincipalChatIds.length === 0) {
        principal = {
          chatId: excludedPrincipalChatIds[0] ?? principalChatIds[0],
          excludedSharedHome: true
        }
      } else if (allowedPrincipalChatIds.length > 0) {
        principal = { chatId: allowedPrincipalChatIds[0] }
        if (item.createdAtMs !== undefined) {
          const windowEnd = item.closedAtMs ?? now
          if (windowEnd >= item.createdAtMs) {
            const principalNatives: string[] = []
            for (const chatId of allowedPrincipalChatIds) {
              const chatNatives: string[] = []
              for (const nativeId of lookupNatives(nativeMap, chatId)) {
                if (claimedSessionNatives.has(nativeId) || dispatchNativeIds.has(nativeId)) {
                  continue
                }
                claimedSessionNatives.add(nativeId)
                principalNatives.push(nativeId)
                chatNatives.push(nativeId)
              }
              if (chatNatives.length > 0) {
                const chatRounds = parseRoundsInRange(
                  chatNatives,
                  item.createdAtMs,
                  windowEnd + 1
                )
                if (chatRounds.length > 0) {
                  const chatModel = sessionModels[chatId.toLowerCase()]
                  const chatModelName = chatModel?.model
                  costSources.push({
                    rounds: chatRounds,
                    ...(chatModelName ? { model: chatModelName } : {}),
                    ...(chatModel?.effort ? { effort: chatModel.effort } : {})
                  })
                }
              }
            }
            const tokens = windowTokensForNatives(principalNatives, item.createdAtMs, windowEnd)
            if (tokens) {
              principal.tokens = tokens
              addTokenTotals(totalTokens, tokens)
              hasAnyTokens = true
            }
            // Rodadas reais do chat principal na mesma janela do item (OpenCode e Antigravity),
            // sem herdar séries de outros chats; 0 rodadas/sem telemetria degrada sem série.
            const principalRounds = buildRoundSeries(
              parseRoundsInRange(principalNatives, item.createdAtMs, windowEnd + 1)
            )
            if (principalRounds) principal.rounds = principalRounds
          }
        }
      }

      const delegatedSessions: DelegatedSessionUsage[] = []
      const delegatedWindowEnd = item.closedAtMs ?? now
      let delegatedTelemetryMissing = false
      for (const resolvedSession of resolved.delegatedSessions) {
        const sessionId = resolvedSession.sessionId
        const key = sessionId.toLowerCase()
        if (seenPrincipal.has(key)) continue
        const sessionExcluded = sharedHomeSessionIds.has(key)
        if (sessionExcluded) {
          sharedHomeExcluded = true
          excludedHomeCount += 1
        }
        const natives: string[] = []
        if (!sessionExcluded) {
          for (const nativeId of lookupNatives(nativeMap, sessionId)) {
            if (claimedSessionNatives.has(nativeId) || dispatchNativeIds.has(nativeId)) continue
            claimedSessionNatives.add(nativeId)
            natives.push(nativeId)
          }
        }
        const sessionModel = sessionModels[key]
        const telemetryKnown = sessionExcluded || natives.length > 0 || Boolean(sessionModel)
        if (timeStatus === 'running' && !telemetryKnown) delegatedTelemetryMissing = true
        const fromMs = resolvedSession.createdAtMs ?? item.createdAtMs
        let sessionTokens: TokenUsageSummary | undefined
        let sessionRounds: TokenRoundSeries | undefined
        const parsedSessionModel = parseModelWithEffort(sessionModel?.model)
        const modelLabel = modelLabelForModelSource(sessionModel?.model)
        const effort = parsedSessionModel.effort ?? sessionModel?.effort
        const delegatedModel = parsedSessionModel.model ?? sessionModel?.model
        if (
          !sessionExcluded &&
          fromMs !== undefined &&
          delegatedWindowEnd >= fromMs &&
          natives.length > 0
        ) {
          sessionTokens = windowTokensForNatives(natives, fromMs, delegatedWindowEnd)
          if (sessionTokens) {
            // Rodadas reais do chat de handoff na mesma janela (OpenCode e Antigravity),
            // independentes do filtro de chats dos cards; 0 rodadas degrada sem série.
            const parsedDelegatedRounds = parseRoundsInRange(
              natives,
              fromMs,
              delegatedWindowEnd + 1
            )
            sessionRounds = buildRoundSeries(parsedDelegatedRounds)
            if (parsedDelegatedRounds.length > 0) {
              costSources.push({
                rounds: parsedDelegatedRounds,
                ...(delegatedModel ? { model: delegatedModel } : {}),
                ...(effort ? { effort } : {})
              })
            }
            addTokenTotals(totalTokens, sessionTokens)
            hasAnyTokens = true
          }
        }
        const handoffWorkspaceId = resolvedSession.workerDispatchIds
          .map((dispatchId) => dispatchWorkspacesByLower.get(dispatchId.trim().toLowerCase()))
          .find((workspaceId): workspaceId is string => Boolean(workspaceId))
        delegatedSessions.push({
          sessionId,
          messageId: resolvedSession.messageId,
          chatId: sessionId,
          handoffMessageId: resolvedSession.messageId,
          ...(resolvedSession.sourceSessionId
            ? {
                sourceSessionId: resolvedSession.sourceSessionId,
                parentSessionId: resolvedSession.sourceSessionId
              }
            : {}),
          ...(handoffWorkspaceId ? { workspaceId: handoffWorkspaceId } : {}),
          ...(resolvedSession.subject ? { subject: resolvedSession.subject } : {}),
          depth: resolvedSession.depth,
          ...(resolvedSession.createdAtMs !== undefined
            ? { createdAtMs: resolvedSession.createdAtMs }
            : {}),
          ...(parsedSessionModel.model ? { model: parsedSessionModel.model } : {}),
          ...(effort ? { effort } : {}),
          ...(modelLabel ? { modelLabel } : {}),
          ...(sessionTokens ? { tokens: sessionTokens } : {}),
          ...(sessionRounds ? { rounds: sessionRounds } : {}),
          ...(timeStatus === 'running' && !telemetryKnown ? { tokensPartial: true } : {}),
          ...(resolvedSession.workerDispatchIds.length > 0
            ? { workerDispatchIds: resolvedSession.workerDispatchIds }
            : {})
        })
      }

      const executionCandidates: number[] = []
      for (const resolvedSession of resolved.delegatedSessions) {
        if (
          typeof resolvedSession.createdAtMs === 'number' &&
          Number.isFinite(resolvedSession.createdAtMs)
        ) {
          executionCandidates.push(resolvedSession.createdAtMs)
        }
      }
      for (const entry of itemContexts) {
        if (typeof entry.dispatchedAtMs === 'number' && Number.isFinite(entry.dispatchedAtMs)) {
          executionCandidates.push(entry.dispatchedAtMs)
        }
      }
      const earliestExecutionMs =
        executionCandidates.length > 0 ? Math.min(...executionCandidates) : undefined
      const fallbackExecutionStartedAtMs =
        earliestExecutionMs === undefined
          ? undefined
          : item.createdAtMs !== undefined
            ? Math.max(item.createdAtMs, earliestExecutionMs)
            : earliestExecutionMs
      const statusTransitions = extractItemStatusTransitions(
        itemStatusEventsByUid.get(item.uid)
      )
      const timeline =
        statusTransitions.length > 0 && item.createdAtMs !== undefined
          ? computeItemExecutionTimeline({
              windowStartMs: item.createdAtMs,
              windowEndMs: item.closedAtMs ?? now,
              initialStatus: item.status || undefined,
              transitions: statusTransitions
            })
          : undefined
      const usedTimeline = timeline?.usedTransitions === true ? timeline : undefined
      const executionStartedAtMs =
        usedTimeline?.executionStartedAtMs !== undefined
          ? item.createdAtMs !== undefined
            ? Math.max(item.createdAtMs, usedTimeline.executionStartedAtMs)
            : usedTimeline.executionStartedAtMs
          : fallbackExecutionStartedAtMs
      const tokensPartial =
        dispatchTelemetryIncomplete ||
        (timeStatus === 'running' && (principalTelemetryMissing || delegatedTelemetryMissing))
      const finalizedTotal = hasAnyTokens ? finalizeTokens(totalTokens) : undefined
      if (sharedHomeExcluded) excludedHomeCount = Math.max(1, excludedHomeCount)
      const costBreakdown = buildItemCostBreakdown({
        sources: costSources,
        sharedHomeExcluded,
        excludedHomeCount
      })
      const record: LocalItemUsageRecord = {
        uid: item.uid,
        number: item.number,
        ownerBotId: item.ownerBotId,
        ...(item.chatId ? { chatId: item.chatId } : {}),
        ...(item.createdAtMs !== undefined ? { createdAtMs: item.createdAtMs } : {}),
        ...(item.closedAtMs !== undefined ? { closedAtMs: item.closedAtMs } : {}),
        ...(executionStartedAtMs !== undefined ? { executionStartedAtMs } : {}),
        ...(usedTimeline?.executionDurationMs !== undefined
          ? { executionDurationMs: usedTimeline.executionDurationMs }
          : {}),
        ...(usedTimeline?.queueDurationMs !== undefined
          ? { queueDurationMs: usedTimeline.queueDurationMs }
          : {}),
        timeStatus,
        ...(principal ? { principal } : {}),
        ...(finalizedTotal ? { tokens: finalizedTotal } : {}),
        ...(tokensPartial && finalizedTotal ? { tokensPartial: true } : {}),
        ...(dispatchIds.length > 0 ? { dispatchIds } : {}),
        ...(delegatedSessions.length > 0 ? { delegatedSessions } : {}),
        ...(costBreakdown ? { costBreakdown } : {})
      }
      snapshot.itemsByUid[item.uid] = record
      snapshot.itemsByKey[`${item.ownerBotId.toLowerCase()}#${item.number}`] = record
    }
}
