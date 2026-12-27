import type {
  ActivityFeedEvent,
  LocalDispatchUsageRecord,
  LocalUsageSnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerToolLogState
} from '../../types'
import { readActivityFeed } from '../activity-feed'
import {
  readAntigravityTranscript,
  resolveAntigravitySessionsDir,
  type AntigravityTranscriptRound
} from '../antigravity-telemetry'
import {
  createItemDelegationResolver,
  normalizeDelegationSessionId,
  parseModelWithEffort
} from '../item-delegations'
import { parseUtcTimestampMs, resolveLocalUsagePaths } from '../local-runtime'
import { readSessionTaskChecklistsFromDatabase } from '../session-tasks'
import { readWorkerToolLogs } from '../worker-tool-log'
import {
  addTokenTotals,
  buildCleanRoundSeries,
  buildRoundSeries,
  emptyTokens,
  finalizeTokens,
  getOpenCodeSessionRounds,
  lookupNatives,
  nextDispatchStartMs,
  rememberAntigravitySessionsDir,
  rememberAntigravityTranscriptPath,
  rememberLocalUsagePaths,
  resolveDispatchTiming,
  sessionTokensFromRow,
  tokensFromRounds,
  type ParsedTokenRound
} from './rounds-cache'
import {
  closeQuietly,
  creatorSessionOf,
  emptyLocalUsageSnapshot,
  isAntigravityProvider,
  loadSqliteModule,
  nonEmptyString,
  openReadOnly,
  readAllItemLinkRefs,
  readContexts,
  readDelegationMessages,
  readDispatchItemLinks,
  readDispatchWorkspaces,
  readDomainRecords,
  readItemEventTexts,
  readItemStatusEvents,
  readItems,
  readOpencodeSessionModel,
  readTaskTexts,
  readTaskTitles,
  readWorkerDockDelegations,
  readWorkerDockFacts,
  readWorkerPresences,
  readWorkerStates,
  type LocalUsageReadOptions,
  type ParsedItemRow,
  type SessionTotalsDbRow
} from './sqlite-readers'
import { aggregateItemUsage, type ItemContextEntry } from './items-aggregation'

/**
 * Lê os quatro bancos locais (somente leitura) e devolve tempo/tokens recortados por janela.
 * Qualquer banco ausente, ilegível ou schema divergente degrada para "sem dado" (nunca lança).
 */
export async function readLocalUsage(
  options: LocalUsageReadOptions = {}
): Promise<LocalUsageSnapshot> {
  const snapshot = emptyLocalUsageSnapshot()
  const sqlite = await loadSqliteModule()
  if (!sqlite) return snapshot
  const now =
    typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now()
  const paths = resolveLocalUsagePaths(options)
  rememberLocalUsagePaths(paths)
  const chatIdFilter = Array.isArray(options.chatIds)
    ? new Set(
        options.chatIds
          .map((chatId) => (typeof chatId === 'string' ? chatId.trim().toLowerCase() : ''))
          .filter(Boolean)
      )
    : null

  const botItemsDb = openReadOnly(sqlite, paths.botItemsDb)
  const orchestrationDb = openReadOnly(sqlite, paths.orchestrationDb)
  const domainDb = openReadOnly(sqlite, paths.agentSessionDomainDb)
  const opencodeDb = openReadOnly(sqlite, paths.opencodeDb)

  try {
    const items = readItems(botItemsDb)
    const itemsByUid = new Map<string, ParsedItemRow>()
    for (const item of items) itemsByUid.set(item.uid, item)
    const dispatchLinksByItemUid = readDispatchItemLinks(botItemsDb)
    const allLinksByItemUid = readAllItemLinkRefs(botItemsDb)
    const itemEventTextsByUid = readItemEventTexts(botItemsDb)
    const itemStatusEventsByUid = readItemStatusEvents(botItemsDb)

    const contexts = readContexts(orchestrationDb)
    const taskSessionIds: string[] = []
    const seenTaskSessionIds = new Set<string>()
    const addTaskSessionId = (value: string | undefined): void => {
      const clean = value?.trim()
      if (!clean) return
      const key = clean.toLowerCase()
      if (seenTaskSessionIds.has(key)) return
      seenTaskSessionIds.add(key)
      taskSessionIds.push(clean)
    }
    for (const chatId of chatIdFilter ?? []) addTaskSessionId(chatId)
    for (const item of items) addTaskSessionId(item.chatId)
    for (const context of contexts) {
      addTaskSessionId(nonEmptyString(context.assignee_orca_session_id))
      addTaskSessionId(creatorSessionOf(context.creator_orca_session_id))
    }
    for (const sessionId of options.taskSessionIds ?? []) {
      if (typeof sessionId === 'string') addTaskSessionId(sessionId)
    }
    if (taskSessionIds.length > 0) {
      const tasks = readSessionTaskChecklistsFromDatabase(domainDb, taskSessionIds)
      if (Object.keys(tasks).length > 0) snapshot.sessionTasks = tasks
    }
    const workerStates = readWorkerStates(orchestrationDb)
    const dispatchWorkspacesByLower = readDispatchWorkspaces(orchestrationDb)
    const dockFacts = readWorkerDockFacts(orchestrationDb)
    const presences = readWorkerPresences(orchestrationDb)
    const taskTitles = readTaskTitles(orchestrationDb)
    const taskTexts = readTaskTexts(orchestrationDb)
    const dockDelegations = readWorkerDockDelegations(orchestrationDb)
    const delegationMessages = readDelegationMessages(orchestrationDb)
    const {
      nativeMap,
      cardChainMap,
      sessionModels,
      antigravityNativeIds,
      antigravitySessionIdsByNative,
      homeSessionIds
    } = readDomainRecords(domainDb)
    snapshot.sessionModels = sessionModels
    const antigravitySessionsDir = resolveAntigravitySessionsDir({
      homedir: options.homedir,
      platform: options.platform,
      env: options.env,
      orcaDataDir: options.orcaDataDir,
      sessionsDir: options.antigravitySessionsDir
    })
    if (antigravitySessionsDir) rememberAntigravitySessionsDir(antigravitySessionsDir)
    const antigravityTranscriptFor = (nativeId: string) => {
      try {
        const transcript = readAntigravityTranscript(nativeId, {
          sessionsDir: antigravitySessionsDir,
          now
        })
        if (transcript?.filePath) {
          for (const sessionId of antigravitySessionIdsByNative.get(nativeId) ?? []) {
            rememberAntigravityTranscriptPath(sessionId, transcript.filePath)
          }
          rememberAntigravityTranscriptPath(nativeId, transcript.filePath)
        }
        return transcript
      } catch {
        return null
      }
    }
    const toParsedAntigravityRounds = (
      nativeId: string,
      rounds: readonly AntigravityTranscriptRound[],
      fromMs: number,
      endMs: number,
      inclusiveEnd = false
    ): ParsedTokenRound[] => {
      const parsed: ParsedTokenRound[] = []
      for (let index = 0; index < rounds.length; index += 1) {
        const round = rounds[index]
        if (round.atMs < fromMs) continue
        if (inclusiveEnd ? round.atMs > endMs : round.atMs >= endMs) continue
        parsed.push({
          id: `ag:${nativeId}:${round.atMs}:${index}`,
          provider: 'antigravity',
          ...(round.model ? { model: round.model } : {}),
          round: {
            atMs: round.atMs,
            input: round.input,
            cacheRead: round.cacheRead,
            cacheWrite: 0,
            context: round.input + round.cacheRead,
            output: round.output
          },
          reasoning: 0,
          cost: 0
        })
      }
      return parsed
    }
    const parseRoundsInRange = (
      nativeIds: readonly string[],
      fromMs: number,
      endExclusiveMs: number
    ): ParsedTokenRound[] => {
      if (nativeIds.length === 0) return []
      const ocNatives: string[] = []
      const agNatives: string[] = []
      for (const nativeId of nativeIds) {
        if (antigravityNativeIds.has(nativeId)) agNatives.push(nativeId)
        else ocNatives.push(nativeId)
      }
      const rounds: ParsedTokenRound[] = []
      if (
        opencodeDb &&
        ocNatives.length > 0 &&
        Number.isFinite(fromMs) &&
        Number.isFinite(endExclusiveMs) &&
        endExclusiveMs > fromMs
      ) {
        const seen = new Set<string>()
        for (const nativeId of ocNatives) {
          for (const entry of getOpenCodeSessionRounds(
            opencodeDb,
            paths.opencodeDb,
            nativeId
          )) {
            if (entry.round.atMs < fromMs || entry.round.atMs >= endExclusiveMs) continue
            if (seen.has(entry.id)) continue
            seen.add(entry.id)
            rounds.push(entry)
          }
        }
      }
      for (const nativeId of agNatives) {
        const transcript = antigravityTranscriptFor(nativeId)
        if (!transcript) continue
        rounds.push(
          ...toParsedAntigravityRounds(nativeId, transcript.rounds, fromMs, endExclusiveMs)
        )
      }
      rounds.sort((a, b) => a.round.atMs - b.round.atMs || a.id.localeCompare(b.id))
      return rounds
    }
    const windowTokensForNatives = (
      nativeIds: readonly string[],
      fromMs: number,
      toMs: number
    ): TokenUsageSummary | undefined => {
      if (nativeIds.length === 0) return undefined
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) return undefined
      const ocNatives: string[] = []
      const agNatives: string[] = []
      for (const nativeId of nativeIds) {
        if (antigravityNativeIds.has(nativeId)) agNatives.push(nativeId)
        else ocNatives.push(nativeId)
      }
      const totals = emptyTokens()
      let any = false
      if (opencodeDb && ocNatives.length > 0) {
        const ocRounds: ParsedTokenRound[] = []
        const seen = new Set<string>()
        for (const nativeId of ocNatives) {
          for (const entry of getOpenCodeSessionRounds(
            opencodeDb,
            paths.opencodeDb,
            nativeId
          )) {
            if (entry.round.atMs < fromMs || entry.round.atMs > toMs) continue
            if (seen.has(entry.id)) continue
            seen.add(entry.id)
            ocRounds.push(entry)
          }
        }
        const ocTokens = tokensFromRounds(ocRounds)
        if (ocTokens) {
          addTokenTotals(totals, ocTokens)
          any = true
        }
      }
      if (agNatives.length > 0) {
        const agRounds: ParsedTokenRound[] = []
        for (const nativeId of agNatives) {
          const transcript = antigravityTranscriptFor(nativeId)
          if (!transcript) continue
          agRounds.push(
            ...toParsedAntigravityRounds(nativeId, transcript.rounds, fromMs, toMs, true)
          )
        }
        const agTokens = tokensFromRounds(agRounds)
        if (agTokens) {
          addTokenTotals(totals, agTokens)
          any = true
        }
      }
      if (!any) return undefined
      return finalizeTokens(totals)
    }

    // 1) Tokens acumulados da sessão nativa por chat Orca (Home/chat aberto).
    const sessionStmt = opencodeDb
      ? (() => {
          try {
            return opencodeDb.prepare(
              'SELECT tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write, cost FROM session WHERE id = ?'
            )
          } catch {
            return null
          }
        })()
      : null
    const sessionTotalsCache = new Map<string, TokenUsageSummary | undefined>()
    const sessionTotalsFor = (nativeId: string): TokenUsageSummary | undefined => {
      if (sessionTotalsCache.has(nativeId)) return sessionTotalsCache.get(nativeId)
      if (!sessionStmt) {
        sessionTotalsCache.set(nativeId, undefined)
        return undefined
      }
      let tokens: TokenUsageSummary | undefined
      try {
        const row = sessionStmt.get(nativeId) as SessionTotalsDbRow | undefined
        tokens = sessionTokensFromRow(row)
      } catch {
        tokens = undefined
      }
      sessionTotalsCache.set(nativeId, tokens)
      return tokens
    }
    const opencodeModelStmt = opencodeDb
      ? (() => {
          try {
            return opencodeDb.prepare('SELECT model FROM session WHERE id = ?')
          } catch {
            return null
          }
        })()
      : null
    const setChatTelemetryAvailable = (chatId: string, available: boolean): void => {
      snapshot.chatTelemetryAvailable = {
        ...(snapshot.chatTelemetryAvailable ?? {}),
        [chatId]: available
      }
    }
    const markCleanChat = (
      chatId: string,
      boundary: { contextBoundary?: boolean; clearedAtMs?: number } = {}
    ): void => {
      setChatTelemetryAvailable(chatId, true)
      if (chatIdFilter && !chatIdFilter.has(chatId)) return
      snapshot.chatRounds[chatId] = buildCleanRoundSeries(boundary)
    }
    for (const [chatId, card] of cardChainMap) {
      const activeNativeIds = card.activeNativeIds
      const existingModel = snapshot.sessionModels?.[chatId]
      if (!existingModel?.model) {
        const fallback = readOpencodeSessionModel(opencodeModelStmt, activeNativeIds)
        if (fallback) {
          snapshot.sessionModels = {
            ...(snapshot.sessionModels ?? {}),
            [chatId]: {
              provider: existingModel?.provider ?? 'opencode',
              model: fallback.model,
              ...(existingModel?.effort
                ? { effort: existingModel.effort }
                : fallback.effort
                  ? { effort: fallback.effort }
                  : {}),
              ...(existingModel?.effortSource
                ? { effortSource: existingModel.effortSource }
                : fallback.effort
                  ? { effortSource: 'saved' }
                  : {}),
              ...(existingModel?.lastTurnAtMs !== undefined
                ? { lastTurnAtMs: existingModel.lastTurnAtMs }
                : {})
            }
          }
        }
      }
      const cardProvider = snapshot.sessionModels?.[chatId]?.provider ?? card.provider
      const cardIsAntigravity =
        isAntigravityProvider(cardProvider) ||
        activeNativeIds.some((nativeId) => antigravityNativeIds.has(nativeId)) ||
        [...card.preBoundaryNativeIds].some((nativeId) => antigravityNativeIds.has(nativeId))
      const boundaryOptions = {
        contextBoundary: card.hasBoundary,
        ...(card.clearedAtMs !== undefined ? { clearedAtMs: card.clearedAtMs } : {})
      }
      if (cardIsAntigravity) {
        const fromMs = card.hasBoundary ? (card.clearedAtMs ?? 0) : 0
        let available = false
        const parsedAntigravityRounds: ParsedTokenRound[] = []
        for (const nativeId of activeNativeIds) {
          const transcript = antigravityTranscriptFor(nativeId)
          if (!transcript) continue
          available = true
          parsedAntigravityRounds.push(
            ...toParsedAntigravityRounds(nativeId, transcript.rounds, fromMs, now + 1)
          )
        }
        if (!available) {
          for (const nativeId of card.preBoundaryNativeIds) {
            if (!antigravityTranscriptFor(nativeId)) continue
            available = true
            break
          }
        }
        // Pós-/clear sem rodadas novas, Home virgem (sem handle) ou fonte legível sem rodadas: limpo.
        if (
          parsedAntigravityRounds.length === 0 &&
          (card.hasBoundary || activeNativeIds.length === 0 || available)
        ) {
          markCleanChat(chatId, boundaryOptions)
          continue
        }
        setChatTelemetryAvailable(chatId, available)
        if (!available) continue
        parsedAntigravityRounds.sort(
          (a, b) => a.round.atMs - b.round.atMs || a.id.localeCompare(b.id)
        )
        const derivedTokens = tokensFromRounds(parsedAntigravityRounds)
        if (derivedTokens) snapshot.chatTokens[chatId] = derivedTokens
        if (chatIdFilter && !chatIdFilter.has(chatId)) continue
        const chatSeries = buildRoundSeries(
          parsedAntigravityRounds,
          card.hasBoundary,
          card.clearedAtMs
        )
        if (chatSeries) snapshot.chatRounds[chatId] = chatSeries
        continue
      }
      // Sem handle nativo pós-boundary ou Home virgem (chain vazia/ausente): sessão limpa.
      if (activeNativeIds.length === 0) {
        markCleanChat(chatId, boundaryOptions)
        continue
      }
      const fromMs = card.hasBoundary ? (card.clearedAtMs ?? 0) : 0
      const reusesPreBoundaryNative =
        card.hasBoundary &&
        activeNativeIds.some((nativeId) => card.preBoundaryNativeIds.has(nativeId))
      let parsedRounds: ParsedTokenRound[] | undefined
      if (reusesPreBoundaryNative) {
        // Mesma sessão nativa sobreviveu ao clear: totais acumulados misturariam o pré-clear.
        parsedRounds = parseRoundsInRange(activeNativeIds, fromMs, now + 1)
        const derived = tokensFromRounds(parsedRounds)
        if (!derived) {
          if (card.hasBoundary && parsedRounds.length === 0) markCleanChat(chatId, boundaryOptions)
          continue
        }
        snapshot.chatTokens[chatId] = derived
      } else {
        // Fonte preferencial: rodadas reais de `message` (incluem `message.data.cost`);
        // `session.cost`/totais da sessão só entram como fallback quando não há rodadas.
        parsedRounds = parseRoundsInRange(activeNativeIds, fromMs, now + 1)
        const derived = tokensFromRounds(parsedRounds)
        if (derived) {
          snapshot.chatTokens[chatId] = derived
        } else {
          const totals = emptyTokens()
          let any = false
          for (const nativeId of activeNativeIds) {
            const tokens = sessionTotalsFor(nativeId)
            if (!tokens) continue
            any = true
            addTokenTotals(totals, tokens)
          }
          const finalized = any ? finalizeTokens(totals) : undefined
          if (!finalized) {
            if (card.hasBoundary) markCleanChat(chatId, boundaryOptions)
            continue
          }
          snapshot.chatTokens[chatId] = finalized
        }
      }
      if (chatIdFilter && !chatIdFilter.has(chatId)) continue
      const chatSeries = buildRoundSeries(
        parsedRounds ?? parseRoundsInRange(activeNativeIds, fromMs, now + 1),
        card.hasBoundary,
        card.clearedAtMs
      )
      if (chatSeries) snapshot.chatRounds[chatId] = chatSeries
    }

    // 2) Índice de janelas de despacho: inícios por sessão nativa para limitar trechos abertos.
    const parsedContexts = contexts.map((row) => {
      const dispatchId = nonEmptyString(row.id)
      const originRef = nonEmptyString(row.origin_ref)
      const itemUid = originRef?.startsWith('bot-item:')
        ? originRef.slice('bot-item:'.length).trim() || undefined
        : undefined
      return {
        dispatchId,
        itemUid,
        taskId: nonEmptyString(row.task_id),
        assigneeSessionId: nonEmptyString(row.assignee_orca_session_id),
        creatorSessionId: creatorSessionOf(row.creator_orca_session_id),
        forMessageId: nonEmptyString(row.for_message_id),
        dispatchedAtMs: parseUtcTimestampMs(row.dispatched_at),
        completedAtMs: parseUtcTimestampMs(row.completed_at),
        dispatchStatus: nonEmptyString(row.status),
        originRef
      }
    })
    const startsByNative = new Map<string, number[]>()
    for (const ctx of parsedContexts) {
      if (!ctx.dispatchId || ctx.dispatchedAtMs === undefined) continue
      const natives = lookupNatives(nativeMap, ctx.assigneeSessionId)
      for (const nativeId of natives) {
        const starts = startsByNative.get(nativeId) ?? []
        starts.push(ctx.dispatchedAtMs)
        startsByNative.set(nativeId, starts)
      }
    }
    for (const starts of startsByNative.values()) starts.sort((a, b) => a - b)

    // 3) Tempo e tokens de cada worker, recortados pela janela do despacho.
    const contextsByItemUid = new Map<string, ItemContextEntry[]>()
    const contextsById = new Map<string, ItemContextEntry>()
    const dispatchParsedRoundsById = new Map<string, ParsedTokenRound[]>()
    for (const ctx of parsedContexts) {
      if (!ctx.dispatchId) continue
      const item = ctx.itemUid ? itemsByUid.get(ctx.itemUid) : undefined
      const itemClosed = Boolean(item?.closedAtMs !== undefined)
      const workerState = workerStates.get(ctx.dispatchId)
      const timingStatus = resolveDispatchTiming({
        dispatchedAtMs: ctx.dispatchedAtMs,
        completedAtMs: ctx.completedAtMs,
        workerState,
        dispatchStatus: ctx.dispatchStatus,
        itemClosed
      })
      const assigneeNatives = lookupNatives(nativeMap, ctx.assigneeSessionId)
      let windowTokens: TokenUsageSummary | undefined
      let windowRounds: TokenRoundSeries | undefined
      if (ctx.dispatchedAtMs !== undefined && assigneeNatives.length > 0) {
        const nextStart = nextDispatchStartMs(
          startsByNative,
          assigneeNatives,
          ctx.dispatchedAtMs
        )
        // Recorte contratado: `[dispatched_at, início do próximo despacho da mesma nativa)`
        // ou até agora; nunca o total da sessão e sem corte estrito em `completed_at`.
        const endExclusiveMs = nextStart !== undefined ? nextStart : now + 1
        if (endExclusiveMs > ctx.dispatchedAtMs) {
          const parsedRounds = parseRoundsInRange(
            assigneeNatives,
            ctx.dispatchedAtMs,
            endExclusiveMs
          )
          if (parsedRounds.length > 0) {
            dispatchParsedRoundsById.set(ctx.dispatchId, parsedRounds)
          }
          windowTokens = tokensFromRounds(parsedRounds)
          windowRounds = buildRoundSeries(parsedRounds)
        }
      }
      const tokensPartial = Boolean(windowTokens) && timingStatus !== 'completed'
      const facts = dockFacts.get(ctx.dispatchId)
      const dockModel = parseModelWithEffort(facts?.model)
      const presence = presences.get(ctx.dispatchId)
      const taskTitle = ctx.taskId ? taskTitles.get(ctx.taskId) : undefined
      const record: LocalDispatchUsageRecord = {
        dispatchId: ctx.dispatchId,
        ...(ctx.taskId ? { taskId: ctx.taskId } : {}),
        ...(ctx.itemUid ? { itemUid: ctx.itemUid } : {}),
        ...(item ? { itemNumber: item.number } : {}),
        ...(ctx.creatorSessionId ? { creatorSessionId: ctx.creatorSessionId } : {}),
        ...(ctx.dispatchedAtMs !== undefined ? { dispatchedAtMs: ctx.dispatchedAtMs } : {}),
        ...(ctx.completedAtMs !== undefined ? { completedAtMs: ctx.completedAtMs } : {}),
        timingStatus,
        ...(workerState ? { workerState } : {}),
        ...(ctx.dispatchStatus ? { dispatchStatus: ctx.dispatchStatus } : {}),
        ...(facts?.state ? { dockState: facts.state } : {}),
        ...(presence ? { presence } : {}),
        ...(dockModel.model ? { model: dockModel.model } : {}),
        ...(dockModel.effort ? { effort: dockModel.effort } : {}),
        ...(taskTitle ? { taskTitle } : {}),
        ...(windowTokens ? { tokens: windowTokens } : {}),
        ...(windowRounds ? { rounds: windowRounds } : {}),
        ...(tokensPartial ? { tokensPartial: true } : {})
      }
      snapshot.dispatches[ctx.dispatchId] = record
      const entry: ItemContextEntry = {
        dispatchId: ctx.dispatchId,
        ...(ctx.creatorSessionId ? { creatorSessionId: ctx.creatorSessionId } : {}),
        ...(ctx.dispatchedAtMs !== undefined ? { dispatchedAtMs: ctx.dispatchedAtMs } : {}),
        ...(ctx.completedAtMs !== undefined ? { completedAtMs: ctx.completedAtMs } : {})
      }
      contextsById.set(ctx.dispatchId, entry)
      if (ctx.itemUid) {
        const list = contextsByItemUid.get(ctx.itemUid) ?? []
        list.push(entry)
        contextsByItemUid.set(ctx.itemUid, list)
      }
    }

    const assigneeNativesByDispatch = new Map<string, string[]>()
    for (const ctx of parsedContexts) {
      if (!ctx.dispatchId) continue
      const natives = lookupNatives(nativeMap, ctx.assigneeSessionId)
      if (natives.length > 0) assigneeNativesByDispatch.set(ctx.dispatchId, natives)
    }
    const delegationResolver = createItemDelegationResolver({
      contexts: parsedContexts
        .filter((ctx) => Boolean(ctx.dispatchId))
        .map((ctx) => {
          const taskText = ctx.taskId ? taskTexts.get(ctx.taskId) : undefined
          return {
            id: ctx.dispatchId as string,
            ...(ctx.taskId ? { taskId: ctx.taskId } : {}),
            ...(ctx.creatorSessionId ? { creatorSessionId: ctx.creatorSessionId } : {}),
            ...(ctx.assigneeSessionId ? { assigneeSessionId: ctx.assigneeSessionId } : {}),
            ...(ctx.dispatchStatus ? { status: ctx.dispatchStatus } : {}),
            ...(ctx.forMessageId ? { forMessageId: ctx.forMessageId } : {}),
            ...(ctx.originRef ? { originRef: ctx.originRef } : {}),
            ...(taskText ? { taskText } : {}),
            ...(ctx.dispatchedAtMs !== undefined ? { dispatchedAtMs: ctx.dispatchedAtMs } : {}),
            ...(ctx.completedAtMs !== undefined ? { completedAtMs: ctx.completedAtMs } : {})
          }
        }),
      delegations: dockDelegations,
      messages: delegationMessages
    })
    // Sessões que já são alvo de alguma delegação nunca contam como raiz do item:
    // o criador de um dispatch delegado (ex.: Orca-Dev) não pode virar "principal".
    const delegationTargetIds = new Set<string>()
    for (const edge of dockDelegations) {
      const target = normalizeDelegationSessionId(edge.target)
      if (target) delegationTargetIds.add(target)
    }
    for (const message of delegationMessages) {
      const target = normalizeDelegationSessionId(message.toHandle)
      if (target) delegationTargetIds.add(target)
    }

    // 4) Tempo/tokens do item: workers (diretos + delegados por msg) + bot principal + handoffs.
    aggregateItemUsage({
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
      ...(options.homeChatIds ? { homeChatIds: options.homeChatIds } : {}),
      homeSessionIds
    })
  } catch {
    // schema divergente/erro parcial: mantém o que já foi agregado e segue para o feed/tools
  } finally {
    closeQuietly(botItemsDb)
    closeQuietly(orchestrationDb)
    closeQuietly(domainDb)
    closeQuietly(opencodeDb)
  }
  try {
    if (options.includeActivityFeed !== false) {
      const feed: ActivityFeedEvent[] = await readActivityFeed({
        ...options,
        paths
      })
      if (feed.length > 0) snapshot.activityFeed = feed
    }
    const activeWorkers = options.activeWorkers ?? []
    if (activeWorkers.length > 0) {
      const toolLogs: Record<string, WorkerToolLogState> = await readWorkerToolLogs({
        ...options,
        paths,
        now,
        workers: activeWorkers
      })
      snapshot.workerToolLogs = toolLogs
    }
  } catch {
    // leitura complementar (feed/mini-log) nunca derruba o snapshot local
  }
  return snapshot
}
