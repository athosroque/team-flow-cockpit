import type {
  ItemInsightLongRead,
  ItemInsightPrescribedSkill,
  ItemInsightReadSkill,
  ItemInsightResolvedPr,
  ItemInsights,
  ItemInsightsInput,
  ItemInsightTime,
  ItemInsightTriage,
  ItemInsightWorker
} from '../types'
import type { ItemInsightReaderRef } from '../types/items-flow-insights'
import {
  contextReferencesOtherItem,
  createItemDelegationResolver,
  extractDelegationRefs,
  MAX_DELEGATION_DEPTH,
  normalizeDelegationSessionId,
  parseModelWithEffort,
  type DelegationContextRef
} from './item-delegations'
import {
  buildSkillsComparison,
  cleanItemInsightTaskTitle,
  computeItemTimeBreakdown,
  consolidateLongReads,
  countDetectedStages,
  countWorkerWaves,
  extractItemStatusTransitions,
  extractPrescribedSkillsFromText,
  extractStageLabel,
  parseManifestoFromEvents,
  type ItemInsightEventInput,
  type TimeInterval
} from './item-insights-parser'
import { matchBotByExactToken, resolveHandoffTargetBot } from './item-flow'
import { parseUtcTimestampMs, resolveLocalUsagePaths } from './local-runtime'
import { readModelContextLimits } from './model-context'
import { resolvePrChecksDisplay } from './pr-ci-filters'
import {
  buildInsightFlow,
  buildInsightHandoffs,
  dedupePrescribedSkills,
  dedupeReadSkills,
  eventsShowPrMerged,
  isClosedItemStatus,
  isWorkerInProgress,
  normalizeSessionBotMap,
  parsePrNumber,
  readFactsRows,
  readPrSignals,
  readTaskRows,
  resolveBotIdentities,
  resolveSessionBotForOwner,
  taskTextFromRow
} from './item-insights-reader/identities'
import {
  augmentInsightHandoffs,
  collectSessionCompletedAtMap,
  resolveInsightParticipants
} from './item-insights-reader/handoffs'
import { buildInsightTaskGroups } from './item-insights-reader/task-groups'
import {
  resolvePrInfo,
  type ResolvedPrSource
} from './resolved-pr'
import {
  normalizeTaskSessionId,
  readSessionTaskChecklistsFromDatabase
} from './session-tasks'
import {
  CONTEXT_ALERT_TOKENS,
  MAX_ITEM_WORKERS,
  MAX_LONG_READS,
  UnavailableCollector,
  WINDOW_PAD_MS,
  closeQuietly,
  collectNestedStrings,
  contextRowToDelegationRef,
  extractEventRefs,
  finiteNumber,
  loadSqliteModule,
  normalizeDispatchId,
  normalizeSessionKey,
  nonEmptyString,
  openReadOnly,
  parseDomainRecords,
  parseMaybeJson,
  positiveMs,
  queryFirst,
  queryRows,
  readAllContextRows,
  readDelegationEdges,
  readDispatchWorkspaceMap,
  readItemReferencingMessages,
  readMessagesByIds,
  readOutgoingHandoffMessages,
  selectColumnsSql,
  shortenPath,
  tableColumns,
  truncateText,
  type DispatchCandidate,
  type ItemInsightsReadOptions,
  type ItemInsightsReaderInput,
  type SqliteDatabase,
  type WorkerDraft
} from './item-insights-reader/store'
import {
  collectAntigravityTelemetry,
  collectCiIntervals,
  collectOpencodeTelemetry,
  collectValidatorIntervals,
  collectValidatorParticipations,
  collectValidatorSessionIntervals,
  isAntigravityProvider,
  isValidatorFolder,
  isValidatorHandoff,
  isValidatorIdentity,
  resolveContextLimit
} from './item-insights-reader/telemetry'
import {
  collectAntigravitySkillReads,
  type AntigravityReadActor
} from './item-insights-reader/antigravity-reads'

export type { ItemInsightsReadOptions, ItemInsightsReaderInput } from './item-insights-reader/store'

function buildBaseInsights(input: ItemInsightsInput, nowMs: number): ItemInsights {
  const itemNumber =
    typeof input?.itemNumber === 'number' && Number.isFinite(input.itemNumber)
      ? Math.trunc(input.itemNumber)
      : 0
  return {
    itemNumber,
    found: false,
    generatedAtMs: nowMs,
    handoffs: [],
    workers: { total: 0, highContextCount: 0, items: [] },
    triage: {
      found: false,
      hasFormalManifesto: false,
      detectedStagesCount: 0,
      detectedWorkersCount: 0,
      sourceEventIds: [],
      scout: 'unknown',
      stages: []
    },
    skills: { prescribed: [], read: [], comparison: [], longReads: [] },
    time: {
      buckets: [
        { key: 'workers', intervalCount: 0, unavailable: true },
        { key: 'validator', intervalCount: 0, unavailable: true },
        { key: 'ci', intervalCount: 0, unavailable: true },
        { key: 'coordination', intervalCount: 0, unavailable: true }
      ],
      overlapsResolvedByUnion: false,
      pendingPhases: ['workers', 'validator', 'ci']
    }
  }
}

export async function readItemInsights(
  input: ItemInsightsReaderInput,
  options: ItemInsightsReadOptions = {}
): Promise<ItemInsights> {
  const nowMs =
    typeof options.nowMs === 'number' && Number.isFinite(options.nowMs) ? options.nowMs : Date.now()
  const base = buildBaseInsights(input, nowMs)
  const itemNumber = base.itemNumber
  if (!Number.isInteger(itemNumber) || itemNumber <= 0) {
    return { ...base, error: 'itemNumber inválido' }
  }
  try {
    const sqlite = await loadSqliteModule()
    if (!sqlite) return { ...base, unavailable: ['sqlite'] }
    const paths = resolveLocalUsagePaths({
      ...(options.homedir ? { homedir: options.homedir } : {}),
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.env ? { env: options.env } : {}),
      ...(options.orcaDataDir ? { orcaDataDir: options.orcaDataDir } : {}),
      ...(options.paths ? { paths: options.paths } : {})
    })
    const unavailable = new UnavailableCollector()
    const botItemsDb = openReadOnly(sqlite, paths.botItemsDb)
    if (!botItemsDb) unavailable.add('bot-items-db')
    const orchDb = openReadOnly(sqlite, paths.orchestrationDb)
    if (!orchDb) unavailable.add('orchestration-db')
    const domainDb = openReadOnly(sqlite, paths.agentSessionDomainDb)
    if (!domainDb) unavailable.add('agent-session-db')
    const opencodeDb = openReadOnly(sqlite, paths.opencodeDb)
    if (!opencodeDb) unavailable.add('opencode-db')
    try {
      return collectItemInsights({
        input,
        itemNumber,
        nowMs,
        options,
        unavailable,
        botItemsDb,
        orchDb,
        domainDb,
        opencodeDb,
        base
      })
    } catch (error) {
      return {
        ...base,
        ...(unavailable.list().length > 0 ? { unavailable: unavailable.list() } : {}),
        error: error instanceof Error ? error.message : String(error)
      }
    } finally {
      closeQuietly(opencodeDb)
      closeQuietly(domainDb)
      closeQuietly(orchDb)
      closeQuietly(botItemsDb)
    }
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : String(error) }
  }
}

function collectItemInsights(ctx: {
  input: ItemInsightsReaderInput
  itemNumber: number
  nowMs: number
  options: ItemInsightsReadOptions
  unavailable: UnavailableCollector
  botItemsDb: SqliteDatabase | null
  orchDb: SqliteDatabase | null
  domainDb: SqliteDatabase | null
  opencodeDb: SqliteDatabase | null
  base: ItemInsights
}): ItemInsights {
  const {
    input,
    itemNumber,
    nowMs,
    options,
    unavailable,
    botItemsDb,
    orchDb,
    domainDb,
    opencodeDb,
    base
  } = ctx
  const itemRow = queryFirst(
    botItemsDb,
    'items',
    [
      'uid',
      'number',
      'owner_bot_id',
      'chat_id',
      'title',
      'description',
      'done_means',
      'status',
      'created_at',
      'updated_at',
      'closed_at',
      'last_activity_at',
      'linked_pr_state',
      'linked_pr_checks',
      'linked_pr_url',
      'linked_pr_ref',
      'linked_pr_number',
      'close_note',
      'notes',
      'repo',
      'repo_name'
    ],
    'number = ?',
    [itemNumber]
  )
  const uid = nonEmptyString(itemRow?.uid)
  if (!uid) {
    return {
      ...base,
      ...(unavailable.list().length > 0 ? { unavailable: unavailable.list() } : {})
    }
  }
  const windowStartMs =
    positiveMs(itemRow?.created_at) ??
    positiveMs(itemRow?.updated_at) ??
    parseUtcTimestampMs(itemRow?.created_at)
  const closedAtMs = positiveMs(itemRow?.closed_at)
  const windowEndMs =
    closedAtMs ??
    positiveMs(itemRow?.last_activity_at) ??
    positiveMs(itemRow?.updated_at) ??
    nowMs
  // Itens abertos seguem até agora na expansão da cadeia: handoffs/workers recentes
  // não podem ser descartados por um `last_activity_at` defasado do board.
  const delegationWindowEndMs = closedAtMs ?? nowMs

  const linkColumns = selectColumnsSql(botItemsDb, 'item_links', ['kind', 'ref', 'url'])
  const linkRows = linkColumns
    ? queryRows<{ kind?: unknown; ref?: unknown; url?: unknown }>(
        botItemsDb,
        `SELECT ${linkColumns} FROM item_links WHERE item_uid = ?`,
        [uid]
      )
    : []
  const dispatchLinks: string[] = []
  const prNumbers: string[] = []
  const prLinkRefs: string[] = []
  const allLinkRefs: string[] = []
  for (const row of linkRows) {
    const kind = (nonEmptyString(row.kind) ?? '').toLowerCase()
    const ref = nonEmptyString(row.ref) ?? nonEmptyString(row.url)
    if (!ref) continue
    if (kind === 'dispatch') {
      const dispatchId = normalizeDispatchId(ref)
      if (dispatchId) {
        dispatchLinks.push(dispatchId)
        allLinkRefs.push(`dispatch:${dispatchId}`)
      }
    } else if (kind === 'pr') {
      prLinkRefs.push(ref)
      const prNumber = parsePrNumber(ref)
      if (prNumber && !prNumbers.includes(prNumber)) prNumbers.push(prNumber)
    } else if (/\bmsg_[a-z0-9_]+\b/i.test(ref)) {
      allLinkRefs.push(ref)
    }
  }

  const rawEventRows: Array<{
    id?: unknown
    kind?: unknown
    data?: unknown
    created_at?: unknown
  }> = []
  for (const eventTable of ['item_events', 'bot_item_events']) {
    const selected = selectColumnsSql(botItemsDb, eventTable, [
      'id',
      'item_uid',
      'kind',
      'data',
      'created_at'
    ])
    if (!selected) continue
    const columns = tableColumns(botItemsDb, eventTable)
    if (!columns.has('item_uid')) continue
    const orderBy = columns.has('created_at')
      ? columns.has('id')
        ? 'created_at ASC, id ASC'
        : 'created_at ASC'
      : columns.has('id')
        ? 'id ASC'
        : 'rowid ASC'
    rawEventRows.push(
      ...queryRows<{
        id?: unknown
        kind?: unknown
        data?: unknown
        created_at?: unknown
      }>(
        botItemsDb,
        `SELECT ${selected} FROM ${eventTable} WHERE item_uid = ? ORDER BY ${orderBy}`,
        [uid]
      )
    )
  }
  rawEventRows.sort((a, b) => {
    const aMs = finiteNumber(a.created_at) ?? 0
    const bMs = finiteNumber(b.created_at) ?? 0
    if (aMs !== bMs) return aMs - bMs
    return (finiteNumber(a.id) ?? 0) - (finiteNumber(b.id) ?? 0)
  })
  const events: ItemInsightEventInput[] = rawEventRows.map((row) => ({
    ...(finiteNumber(row.id) !== undefined ? { id: finiteNumber(row.id) } : {}),
    ...(nonEmptyString(row.kind) ? { kind: nonEmptyString(row.kind) } : {}),
    ...(row.data !== undefined ? { data: parseMaybeJson(row.data) } : {}),
    ...(finiteNumber(row.created_at) !== undefined
      ? { createdAtMs: finiteNumber(row.created_at) }
      : {})
  }))

  const eventRefs = extractEventRefs(events)
  const itemChatId = nonEmptyString(itemRow?.chat_id) ?? nonEmptyString(input.chatId)
  const bots = resolveBotIdentities(input, options)
  const sessionBots = normalizeSessionBotMap(input.sessionBots ?? options.sessionBots)
  const domainRecords = parseDomainRecords(domainDb)
  const ownerChatSessionBot = itemChatId ? sessionBots[itemChatId.toLowerCase()] : undefined
  const ownerBotId =
    nonEmptyString(itemRow?.owner_bot_id) ??
    nonEmptyString(input.ownerBotId) ??
    nonEmptyString(ownerChatSessionBot?.botId)
  const ownerMatched =
    matchBotByExactToken(bots, ownerBotId) ??
    resolveHandoffTargetBot(bots, { sessionBot: ownerChatSessionBot })
  const ownerBotName =
    nonEmptyString(ownerMatched?.name) ?? nonEmptyString(ownerChatSessionBot?.botName)
  const ownerBotFolder = nonEmptyString(ownerMatched?.folder)
  const ownerBotHostId = nonEmptyString(ownerMatched?.hostId)
  const candidates = new Map<string, DispatchCandidate>()
  const addCandidate = (rawId: unknown, source: DispatchCandidate['source']): void => {
    const dispatchId = normalizeDispatchId(rawId)
    if (!dispatchId) return
    const key = dispatchId.toLowerCase()
    if (!candidates.has(key)) candidates.set(key, { dispatchId, source })
  }
  for (const dispatchId of dispatchLinks) addCandidate(dispatchId, 'item-link')
  const allContextRows = readAllContextRows(orchDb)
  const contextsById = new Map<string, Record<string, unknown>>()
  for (const row of allContextRows) {
    const id = normalizeDispatchId(row.id)?.toLowerCase()
    if (id) contextsById.set(id, row)
  }
  const allContextTaskIds = [
    ...new Set(
      allContextRows
        .map((row) => nonEmptyString(row.task_id))
        .filter((id): id is string => Boolean(id))
    )
  ]
  const allTasksById = readTaskRows(orchDb, allContextTaskIds)
  const originRows = allContextRows.filter(
    (row) => nonEmptyString(row.origin_ref) === `bot-item:${uid}`
  )
  for (const row of originRows) {
    const id = normalizeDispatchId(row.id)
    if (id) addCandidate(id, 'origin-ref')
  }
  for (const refId of eventRefs.dispatchIds) addCandidate(refId, 'event-ref')
  for (const refId of Array.isArray(input.linkedDispatches) ? input.linkedDispatches : []) {
    addCandidate(refId, 'input')
  }
  const directCreators: string[] = []
  const directContextRows: Record<string, unknown>[] = [...originRows]
  const directDispatchIds = [
    ...dispatchLinks,
    ...(Array.isArray(input.linkedDispatches) ? input.linkedDispatches : [])
      .map((id) => normalizeDispatchId(id))
      .filter((id): id is string => Boolean(id))
  ]
  for (const dispatchId of directDispatchIds) {
    const row = contextsById.get(dispatchId.toLowerCase())
    if (row && !directContextRows.includes(row)) directContextRows.push(row)
  }
  for (const row of directContextRows) {
    const creator = normalizeSessionKey(row.creator_orca_session_id)
    if (creator && !directCreators.includes(creator)) directCreators.push(creator)
  }
  const delegationEdges = readDelegationEdges(orchDb)
  const referencedMessageIds = new Set<string>()
  for (const ref of allLinkRefs) {
    for (const id of extractDelegationRefs(ref).messageIds) referencedMessageIds.add(id)
  }
  for (const text of eventRefs.texts) {
    for (const id of extractDelegationRefs(text).messageIds) referencedMessageIds.add(id)
  }
  for (const edge of delegationEdges) {
    if (edge.messageId) referencedMessageIds.add(edge.messageId.toLowerCase())
  }
  const messagesById = readMessagesByIds(orchDb, [...referencedMessageIds])
  for (const message of readItemReferencingMessages(
    orchDb,
    itemNumber,
    uid,
    windowStartMs,
    delegationWindowEndMs
  )) {
    const key = message.id.toLowerCase()
    if (!messagesById.has(key)) messagesById.set(key, message)
  }
  const delegationContexts = allContextRows
    .map((row) => {
      const ref = contextRowToDelegationRef(row)
      if (!ref) return undefined
      const task = allTasksById.get(nonEmptyString(row.task_id) ?? '')
      const taskText = taskTextFromRow(task)
      return taskText ? { ...ref, taskText } : ref
    })
    .filter((entry): entry is DelegationContextRef => Boolean(entry))
  const delegationTargetIds = new Set<string>()
  for (const edge of delegationEdges) {
    const target = normalizeDelegationSessionId(edge.target)
    if (target) delegationTargetIds.add(target)
  }
  for (const message of messagesById.values()) {
    const target = normalizeDelegationSessionId(message.toHandle)
    if (target) delegationTargetIds.add(target)
  }
  const ownerRootSessions: string[] = []
  const seenOwnerRoots = new Set<string>()
  const addOwnerRoot = (sessionId: string | undefined): void => {
    const clean = nonEmptyString(sessionId)
    if (!clean) return
    const key = clean.toLowerCase()
    if (seenOwnerRoots.has(key)) return
    seenOwnerRoots.add(key)
    ownerRootSessions.push(clean)
  }
  addOwnerRoot(itemChatId)
  for (const creator of directCreators) {
    const normalized = normalizeDelegationSessionId(creator)
    if (normalized && delegationTargetIds.has(normalized)) continue
    const ownerCheck = resolveSessionBotForOwner({
      sessionId: creator,
      domainRecords,
      bots,
      sessionBots,
      ...(ownerBotId ? { ownerBotId } : {}),
      ...(ownerBotName ? { ownerBotName } : {})
    })
    if (ownerCheck.isDifferentFromOwner) continue
    addOwnerRoot(creator)
  }
  const linkedDispatchIds = [
    ...new Set([
      ...dispatchLinks,
      ...(Array.isArray(input.linkedDispatches) ? input.linkedDispatches : []),
      ...originRows
        .map((row) => normalizeDispatchId(row.id))
        .filter((id): id is string => Boolean(id)),
      ...eventRefs.dispatchIds
    ])
  ]
  const delegationInput = {
    linkRefs: allLinkRefs,
    eventTexts: eventRefs.texts,
    rootSessions: ownerRootSessions,
    itemNumber,
    itemUid: uid,
    linkedDispatchIds,
    ...(windowStartMs !== undefined ? { windowStartMs } : {}),
    windowEndMs: delegationWindowEndMs
  }
  let delegationResolver = createItemDelegationResolver({
    contexts: delegationContexts,
    delegations: delegationEdges,
    messages: [...messagesById.values()]
  })
  let resolvedDelegation = delegationResolver(delegationInput)
  const scannedDelegatedSessions = new Set<string>()
  for (let pass = 0; pass < MAX_DELEGATION_DEPTH; pass += 1) {
    const nextSessions = resolvedDelegation.delegatedSessions
      .map((session) => session.sessionId.trim().toLowerCase())
      .filter((sessionId) => Boolean(sessionId) && !scannedDelegatedSessions.has(sessionId))
    if (nextSessions.length === 0) break
    for (const sessionId of nextSessions) scannedDelegatedSessions.add(sessionId)
    let added = false
    for (const message of readOutgoingHandoffMessages(orchDb, nextSessions)) {
      const key = message.id.toLowerCase()
      if (messagesById.has(key)) continue
      messagesById.set(key, message)
      added = true
    }
    if (!added) break
    delegationResolver = createItemDelegationResolver({
      contexts: delegationContexts,
      delegations: delegationEdges,
      messages: [...messagesById.values()]
    })
    resolvedDelegation = delegationResolver(delegationInput)
  }
  for (const dispatchId of resolvedDelegation.delegatedDispatchIds) {
    addCandidate(dispatchId, 'delegation')
  }

  const explicitCandidateSources = new Set<DispatchCandidate['source']>([
    'item-link',
    'origin-ref',
    'input'
  ])
  const isCandidateOwnedByItem = (candidate: DispatchCandidate): boolean => {
    if (explicitCandidateSources.has(candidate.source)) return true
    const context = contextsById.get(candidate.dispatchId.toLowerCase())
    const taskId = nonEmptyString(context?.task_id)
    const task = taskId ? allTasksById.get(taskId) : undefined
    if (
      contextReferencesOtherItem(
        {
          originRef: nonEmptyString(context?.origin_ref),
          taskText: taskTextFromRow(task)
        },
        itemNumber,
        uid
      )
    ) {
      return false
    }
    const startedAtMs =
      parseUtcTimestampMs(context?.dispatched_at) ??
      parseUtcTimestampMs(task?.created_at) ??
      parseUtcTimestampMs(context?.created_at)
    if (startedAtMs !== undefined && startedAtMs < windowStartMs) return false
    return true
  }
  const candidateList = [...candidates.values()].filter(isCandidateOwnedByItem)
  const orderedCandidates = candidateList
    .slice()
    .sort((a, b) => {
      const aCtx = contextsById.get(a.dispatchId.toLowerCase())
      const bCtx = contextsById.get(b.dispatchId.toLowerCase())
      const aMs =
        parseUtcTimestampMs(aCtx?.dispatched_at) ??
        parseUtcTimestampMs(aCtx?.created_at) ??
        Number.POSITIVE_INFINITY
      const bMs =
        parseUtcTimestampMs(bCtx?.dispatched_at) ??
        parseUtcTimestampMs(bCtx?.created_at) ??
        Number.POSITIVE_INFINITY
      if (aMs !== bMs) return aMs - bMs
      return a.dispatchId.localeCompare(b.dispatchId)
    })
    .slice(0, MAX_ITEM_WORKERS)
  const tasksById = allTasksById
  const factsById = readFactsRows(
    orchDb,
    orderedCandidates.map((candidate) => candidate.dispatchId)
  )
  const dispatchWorkspaceByLower = readDispatchWorkspaceMap(orchDb)
  const readSkills: ItemInsightReadSkill[] = []
  const longReads: ItemInsightLongRead[] = []
  const prescribedEntries: ItemInsightPrescribedSkill[] = []
  const drafts: WorkerDraft[] = []

  for (const [candidateIndex, candidate] of orderedCandidates.entries()) {
    const dispatchId = candidate.dispatchId
    const context = contextsById.get(dispatchId.toLowerCase())
    const taskId = nonEmptyString(context?.task_id)
    const task = taskId ? tasksById.get(taskId) : undefined
    const facts = factsById.get(dispatchId)
    const sessionId = normalizeSessionKey(context?.assignee_orca_session_id)
    const workerReader: ItemInsightReaderRef = {
      label: `W${candidateIndex + 1}`,
      kind: 'worker',
      nodeId: `worker:${dispatchId}`,
      dispatchId,
      ...(sessionId ? { sessionId } : {})
    }
    const creatorSessionId = normalizeSessionKey(context?.creator_orca_session_id)
    const workspaceId = dispatchWorkspaceByLower.get(dispatchId.toLowerCase())
    const domain = sessionId ? domainRecords.get(sessionId) : undefined
    const taskTitle =
      nonEmptyString(task?.task_title) ?? nonEmptyString(task?.display_name) ?? undefined
    const spec = nonEmptyString(task?.spec) ?? ''
    const stageLabel = extractStageLabel(taskTitle, spec)
    const cleanTitle = cleanItemInsightTaskTitle(taskTitle, stageLabel)
    if (spec) prescribedEntries.push(...extractPrescribedSkillsFromText(spec, 'task-spec'))
    const startedAtMs =
      parseUtcTimestampMs(context?.dispatched_at) ??
      parseUtcTimestampMs(task?.created_at) ??
      parseUtcTimestampMs(context?.created_at)
    const completedAtMs =
      parseUtcTimestampMs(context?.completed_at) ?? parseUtcTimestampMs(task?.completed_at)
    const durationMs =
      startedAtMs !== undefined &&
      completedAtMs !== undefined &&
      completedAtMs >= startedAtMs
        ? completedAtMs - startedAtMs
        : undefined
    const factsParsed = parseModelWithEffort(nonEmptyString(facts?.model))
    const domainParsed = parseModelWithEffort(domain?.modelRaw)
    let model = factsParsed.model ?? domainParsed.model
    let effort = factsParsed.effort ?? domainParsed.effort ?? domain?.effort
    const modelKeys: string[] = []
    const pushModelKey = (value: string | undefined): void => {
      const key = value?.trim()
      if (key && !modelKeys.includes(key)) modelKeys.push(key)
    }
    pushModelKey(nonEmptyString(facts?.model))
    pushModelKey(domain?.modelRaw)
    pushModelKey(model)
    pushModelKey(model && effort ? `${model}#${effort}` : undefined)
    let peakContextTokens: number | undefined
    let tokensTotal: number | undefined
    const nativeIds = domain?.nativeIds ?? []
    const provider = domain?.provider
    if (isAntigravityProvider(provider)) {
      const telemetry = collectAntigravityTelemetry(
        nativeIds,
        options,
        nowMs,
        windowStartMs,
        windowEndMs
      )
      if (telemetry.transcriptUnavailable) unavailable.add('antigravity-skills')
      if (telemetry.peakContextTokens !== undefined) peakContextTokens = telemetry.peakContextTokens
      if (telemetry.tokensTotal !== undefined) tokensTotal = telemetry.tokensTotal
    } else if (nativeIds.length > 0 && opencodeDb) {
      const openWindowStart = Math.max(0, (startedAtMs ?? windowStartMs ?? nowMs) - WINDOW_PAD_MS)
      const openWindowEnd = Math.max(
        openWindowStart,
        completedAtMs !== undefined ? completedAtMs + WINDOW_PAD_MS : nowMs
      )
      const telemetry = collectOpencodeTelemetry(
        opencodeDb,
        nativeIds,
        dispatchId,
        openWindowStart,
        openWindowEnd,
        readSkills,
        longReads,
        workerReader
      )
      if (!model && telemetry.model) model = telemetry.model
      if (!effort && telemetry.effort) effort = telemetry.effort
      if (telemetry.model) pushModelKey(telemetry.model)
      pushModelKey(model)
      pushModelKey(model && effort ? `${model}#${effort}` : undefined)
      if (telemetry.peakContextTokens !== undefined) {
        peakContextTokens = telemetry.peakContextTokens
      }
      if (telemetry.tokensTotal !== undefined) tokensTotal = telemetry.tokensTotal
    }
    const status =
      nonEmptyString(context?.status) ?? nonEmptyString(facts?.state) ?? undefined
    const inProgress = isWorkerInProgress(startedAtMs, completedAtMs, status)
    const contextAlert =
      peakContextTokens !== undefined && peakContextTokens > CONTEXT_ALERT_TOKENS
    drafts.push({
      dispatchId,
      source: candidate.source,
      ...(taskId ? { taskId } : {}),
      ...(stageLabel ? { stageLabel } : {}),
      ...(taskTitle ? { title: truncateText(taskTitle, 180) } : {}),
      ...(cleanTitle ? { cleanTitle } : {}),
      ...(sessionId ? { sessionId } : {}),
      ...(creatorSessionId ? { creatorSessionId } : {}),
      ...(workspaceId ? { workspaceId } : {}),
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {}),
      ...(status ? { status: truncateText(status, 80) } : {}),
      ...(startedAtMs !== undefined ? { startedAtMs } : {}),
      ...(completedAtMs !== undefined ? { completedAtMs } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(inProgress ? { inProgress: true } : {}),
      ...(peakContextTokens !== undefined ? { peakContextTokens } : {}),
      ...(tokensTotal !== undefined ? { tokensTotal } : {}),
      modelKeys,
      contextAlert
    })
  }

  const uniqueModelKeys: string[] = []
  for (const draft of drafts) {
    for (const key of draft.modelKeys) {
      if (key && !uniqueModelKeys.includes(key)) uniqueModelKeys.push(key)
    }
  }
  let catalogLimits: Record<string, number> = {}
  if (uniqueModelKeys.length > 0) {
    try {
      catalogLimits = readModelContextLimits(uniqueModelKeys, {
        ...(options.homedir ? { homedir: options.homedir } : {}),
        ...(options.env ? { env: options.env } : {})
      })
    } catch {
      catalogLimits = {}
    }
  }
  const workers: ItemInsightWorker[] = drafts.map((draft, index) => {
    const contextLimit = resolveContextLimit(draft, options.contextLimits, catalogLimits)
    const ordinal = index + 1
    return {
      dispatchId: draft.dispatchId,
      ...(draft.taskId ? { taskId: draft.taskId } : {}),
      ...(draft.stageLabel ? { stageLabel: draft.stageLabel } : {}),
      ...(draft.title ? { title: draft.title } : {}),
      ...(draft.cleanTitle ? { cleanTitle: draft.cleanTitle } : {}),
      ordinal,
      workerLabel: `W${ordinal}`,
      ...(draft.sessionId ? { sessionId: draft.sessionId } : {}),
      ...(draft.creatorSessionId ? { creatorSessionId: draft.creatorSessionId } : {}),
      ...(draft.workspaceId ? { workspaceId: draft.workspaceId } : {}),
      ...(draft.model ? { model: draft.model } : {}),
      ...(draft.effort ? { effort: draft.effort } : {}),
      ...(draft.status ? { status: draft.status } : {}),
      ...(draft.startedAtMs !== undefined ? { startedAtMs: draft.startedAtMs } : {}),
      ...(draft.completedAtMs !== undefined ? { completedAtMs: draft.completedAtMs } : {}),
      ...(draft.durationMs !== undefined ? { durationMs: draft.durationMs } : {}),
      ...(draft.inProgress ? { inProgress: true } : {}),
      ...(draft.peakContextTokens !== undefined
        ? { peakContextTokens: draft.peakContextTokens }
        : {}),
      ...(contextLimit !== undefined ? { contextLimit } : {}),
      contextAlert: draft.contextAlert,
      ...(draft.tokensTotal !== undefined ? { tokensTotal: draft.tokensTotal } : {}),
      source: draft.source
    }
  })
  const workerSourceByDispatch = new Map<string, string>()
  const workerSourceBySession = new Map<string, string>()
  const workerReaderByDispatch = new Map<string, ItemInsightReaderRef>()
  const workerReaderBySession = new Map<string, ItemInsightReaderRef>()
  for (const worker of workers) {
    const label = `W${worker.ordinal ?? 1}`
    const reader: ItemInsightReaderRef = {
      label,
      kind: 'worker',
      nodeId: `worker:${worker.dispatchId}`,
      dispatchId: worker.dispatchId,
      ...(worker.sessionId ? { sessionId: worker.sessionId } : {})
    }
    workerSourceByDispatch.set(worker.dispatchId.trim().toLowerCase(), label)
    workerReaderByDispatch.set(worker.dispatchId.trim().toLowerCase(), reader)
    if (worker.sessionId) {
      workerSourceBySession.set(worker.sessionId.toLowerCase(), label)
      workerReaderBySession.set(worker.sessionId.toLowerCase(), reader)
    }
  }
  const workerReaderOf = (
    dispatchId?: string,
    sessionId?: string
  ): ItemInsightReaderRef | undefined => {
    const byDispatch = dispatchId
      ? workerReaderByDispatch.get(dispatchId.trim().toLowerCase())
      : undefined
    if (byDispatch) return byDispatch
    return sessionId ? workerReaderBySession.get(sessionId.trim().toLowerCase()) : undefined
  }
  let effectiveWindowEndMs = windowEndMs
  if (closedAtMs === undefined) {
    const latestDraftActivityMs = Math.max(
      0,
      ...drafts.flatMap((draft) => [draft.startedAtMs ?? 0, draft.completedAtMs ?? 0]),
      ...resolvedDelegation.delegatedSessions.map((session) => session.createdAtMs ?? 0)
    )
    // Item aberto com worker/handoff mais novo que o último evento do board segue até agora.
    if (
      drafts.some((draft) => draft.inProgress === true) ||
      latestDraftActivityMs > windowEndMs
    ) {
      effectiveWindowEndMs = Math.max(nowMs, windowEndMs)
    }
  }

  const prSignals = readPrSignals(input, itemRow)
  const prTextEntries: Array<{ text: string; source: ResolvedPrSource }> = []
  const pushPrText = (value: unknown, source: ResolvedPrSource): void => {
    const text = nonEmptyString(value)
    if (text) prTextEntries.push({ text, source })
  }
  pushPrText(itemRow?.close_note, 'close-note')
  pushPrText(itemRow?.description, 'item-link')
  pushPrText(itemRow?.done_means, 'item-link')
  pushPrText(itemRow?.title, 'item-link')
  pushPrText(itemRow?.notes, 'comment')
  pushPrText(itemRow?.repo, 'item-link')
  pushPrText(itemRow?.repo_name, 'item-link')
  for (const row of linkRows) {
    pushPrText(row.ref, 'item-link')
    pushPrText(row.url, 'item-link')
  }
  for (const event of events) {
    const kind = (event.kind ?? '').trim().toLowerCase()
    const source: ResolvedPrSource =
      kind === 'commented' || kind === 'comment' || kind === 'note' ? 'comment' : 'event'
    const strings: string[] = []
    collectNestedStrings(event.data, strings)
    for (const text of strings) pushPrText(text, source)
  }
  for (const message of messagesById.values()) {
    pushPrText(message.subject, 'worker-report')
    pushPrText(message.body, 'worker-report')
    pushPrText(message.metadata, 'worker-report')
  }
  const relevantContextIds = new Set<string>()
  for (const id of [
    ...dispatchLinks,
    ...directDispatchIds,
    ...resolvedDelegation.delegatedDispatchIds,
    ...resolvedDelegation.explicitDispatchIds
  ]) {
    const clean = normalizeDispatchId(id)
    if (clean) relevantContextIds.add(clean.toLowerCase())
  }
  const relevantTaskIds = new Set<string>()
  for (const idKey of relevantContextIds) {
    const row = contextsById.get(idKey)
    if (!row) continue
    pushPrText(row.progress_note, 'worker-report')
    const taskId = nonEmptyString(row.task_id)
    if (taskId) relevantTaskIds.add(taskId)
  }
  for (const taskId of relevantTaskIds) {
    const task = tasksById.get(taskId)
    if (!task) continue
    pushPrText(task.task_title, 'worker-report')
    pushPrText(task.display_name, 'worker-report')
    pushPrText(task.spec, 'worker-report')
  }
  const formalPrUrl =
    nonEmptyString(input.linkedPrUrl) ??
    nonEmptyString(itemRow?.linked_pr_url) ??
    prLinkRefs.find((ref) => /^https?:\/\//i.test(ref))
  const formalPrRef =
    nonEmptyString(input.linkedPrRef) ??
    nonEmptyString(itemRow?.linked_pr_ref) ??
    prLinkRefs.find((ref) => !/^https?:\/\//i.test(ref)) ??
    prLinkRefs[0]
  const explicitPrNumber =
    typeof input.linkedPrNumber === 'number' && Number.isFinite(input.linkedPrNumber)
      ? input.linkedPrNumber
      : finiteNumber(itemRow?.linked_pr_number)
  const resolvedPr: ItemInsightResolvedPr | undefined = resolvePrInfo({
    linked: {
      url: formalPrUrl,
      ref: formalPrRef,
      number: explicitPrNumber,
      state: prSignals.state,
      checks: prSignals.checks
    },
    texts: prTextEntries,
    repo: nonEmptyString(input.repo) ?? nonEmptyString(itemRow?.repo) ?? nonEmptyString(itemRow?.repo_name) ?? null,
    knownState: prSignals.state ?? null
  })
  if (resolvedPr?.number !== undefined) {
    const numberText = String(resolvedPr.number)
    if (!prNumbers.includes(numberText)) prNumbers.push(numberText)
  }

  const extraValidatorSessions = Object.entries(sessionBots)
    .filter(([, bot]) => {
      if (isValidatorIdentity(bot.botName)) return true
      const matched =
        matchBotByExactToken(bots, bot.botId) ?? matchBotByExactToken(bots, bot.botName)
      return Boolean(
        matched &&
          (isValidatorIdentity(matched.name) ||
            isValidatorIdentity(matched.folder) ||
            isValidatorFolder(matched.folder))
      )
    })
    .map(([sessionId]) => ({ sessionId }))
  const validatorParticipations = collectValidatorParticipations({
    orchDb,
    opencodeDb,
    domainRecords,
    itemNumber,
    prNumbers,
    citedMessageIds: eventRefs.messageIds,
    windowStartMs,
    windowEndMs: delegationWindowEndMs,
    extraSessions: extraValidatorSessions
  })

  const contextRowsForActivity = new Map<string, Record<string, unknown>>()
  const addContextRow = (row: Record<string, unknown> | undefined): void => {
    const id = normalizeDispatchId(row?.id)
    if (row && id) contextRowsForActivity.set(id.toLowerCase(), row)
  }
  for (const row of directContextRows) addContextRow(row)
  for (const candidate of orderedCandidates) {
    addContextRow(contextsById.get(candidate.dispatchId.toLowerCase()))
  }
  for (const dispatchId of resolvedDelegation.delegatedDispatchIds) {
    addContextRow(contextsById.get(dispatchId.toLowerCase()))
  }
  const contextRows = [...contextRowsForActivity.values()]
  const completedAtBySession = collectSessionCompletedAtMap({
    messagesById,
    contexts: contextRows,
    validators: validatorParticipations
  })
  const baseHandoffs = buildInsightHandoffs({
    delegatedSessions: resolvedDelegation.delegatedSessions,
    workers,
    domainRecords,
    bots,
    sessionBots,
    messagesById,
    dispatchWorkspaceByLower,
    completedAtBySession
  })
  const mentionSources: Array<{ text: string; createdAtMs?: number }> = []
  for (const event of events) {
    const strings: string[] = []
    collectNestedStrings(event.data, strings)
    for (const text of strings) {
      mentionSources.push({
        text,
        ...(event.createdAtMs !== undefined ? { createdAtMs: event.createdAtMs } : {})
      })
    }
  }
  const fallbackMentionAt =
    closedAtMs ?? positiveMs(itemRow?.last_activity_at) ?? effectiveWindowEndMs
  const closeNoteText = nonEmptyString(itemRow?.close_note)
  if (closeNoteText) mentionSources.push({ text: closeNoteText, createdAtMs: fallbackMentionAt })
  for (const text of [nonEmptyString(itemRow?.description), nonEmptyString(itemRow?.title)]) {
    if (text) mentionSources.push({ text, createdAtMs: fallbackMentionAt })
  }
  for (const message of messagesById.values()) {
    const text = [message.subject, message.body].filter(Boolean).join(' ')
    if (text) {
      mentionSources.push({
        text,
        ...(message.createdAtMs !== undefined ? { createdAtMs: message.createdAtMs } : {})
      })
    }
  }
  const handoffs = augmentInsightHandoffs({
    handoffs: baseHandoffs,
    validators: validatorParticipations,
    contexts: contextRows,
    workers,
    messagesById,
    domainRecords,
    bots,
    sessionBots,
    ...(ownerBotId ? { ownerBotId } : {}),
    ...(ownerBotName ? { ownerBotName } : {}),
    ownerRootSessions,
    dispatchWorkspaceByLower,
    ...(closedAtMs !== undefined ? { closedAtMs } : {}),
    windowEndMs: effectiveWindowEndMs,
    mentions: mentionSources
  })
  const participants = resolveInsightParticipants({
    ...(ownerBotId ? { ownerBotId } : {}),
    ...(ownerBotName ? { ownerBotName } : {}),
    ...(ownerBotFolder ? { ownerBotFolder } : {}),
    ...(ownerBotHostId ? { ownerBotHostId } : {}),
    handoffs
  })
  const flow = buildInsightFlow(
    {
      ...(ownerBotId ? { ownerBotId } : {}),
      ...(ownerBotName ? { ownerBotName } : {}),
      ...(ownerBotFolder ? { ownerBotFolder } : {})
    },
    handoffs
  )

  const antigravityActors: AntigravityReadActor[] = []
  const ownerDomainKey = itemChatId
    ? (normalizeSessionKey(itemChatId) ?? itemChatId.toLowerCase())
    : undefined
  const ownerDomain = ownerDomainKey ? domainRecords.get(ownerDomainKey) : undefined
  if (ownerDomain && isAntigravityProvider(ownerDomain.provider)) {
    antigravityActors.push({
      reader: {
        label: ownerBotName || 'Bot principal',
        kind: 'principal',
        nodeId: 'root',
        ...(itemChatId ? { sessionId: itemChatId } : {}),
        ...(ownerBotId ? { botId: ownerBotId } : {}),
        ...(ownerBotName ? { botName: ownerBotName } : {})
      },
      nativeIds: ownerDomain.nativeIds
    })
  }
  for (const handoff of handoffs) {
    const handoffSessionId = nonEmptyString(handoff.sessionId ?? handoff.chatId)
    const handoffDomainKey = handoffSessionId
      ? (normalizeSessionKey(handoffSessionId) ?? handoffSessionId.toLowerCase())
      : undefined
    const domain = handoffDomainKey ? domainRecords.get(handoffDomainKey) : undefined
    if (!domain || !isAntigravityProvider(domain.provider)) continue
    const validator = isValidatorHandoff(handoff, domainRecords)
    antigravityActors.push({
      reader: {
        label: handoff.targetBotName || (validator ? 'Validador' : 'Handoff'),
        kind: validator ? 'validator' : 'handoff',
        nodeId: validator ? `validator:${handoff.id}` : `handoff:${handoff.id}`,
        ...(handoffSessionId ? { sessionId: handoffSessionId } : {}),
        ...(handoff.targetBotId ? { botId: handoff.targetBotId } : {}),
        ...(handoff.targetBotName ? { botName: handoff.targetBotName } : {})
      },
      nativeIds: domain.nativeIds
    })
  }
  if (antigravityActors.length > 0) {
    const agyReads = collectAntigravitySkillReads(
      antigravityActors,
      options,
      windowStartMs,
      effectiveWindowEndMs
    )
    if (agyReads.reads.length > 0) readSkills.push(...agyReads.reads)
    if (agyReads.transcriptUnavailable) unavailable.add('antigravity-skills')
  }

  const parsedTriage = parseManifestoFromEvents(events)
  if (!parsedTriage.found) unavailable.add('manifesto')
  const labelStagesCount = parsedTriage.found
    ? parsedTriage.stages.length
    : countDetectedStages(drafts.map((draft) => draft.stageLabel))
  const workerWavesCount = countWorkerWaves(drafts, nowMs)
  const hasDelegatedChain = resolvedDelegation.delegatedSessions.length > 0
  const botPhasesCount = hasDelegatedChain
    ? resolvedDelegation.delegatedSessions.length +
      (nonEmptyString(itemRow?.owner_bot_id) || nonEmptyString(itemChatId) ? 1 : 0)
    : 0
  const triage: ItemInsightTriage = {
    ...parsedTriage,
    hasFormalManifesto: parsedTriage.found,
    detectedStagesCount: parsedTriage.found
      ? parsedTriage.stages.length
      : Math.max(labelStagesCount, workerWavesCount, botPhasesCount),
    detectedWorkersCount: workers.length,
    detectedWavesCount: workerWavesCount
  }
  for (const stage of triage.stages) {
    for (const skillName of stage.skillsPrescribed) {
      prescribedEntries.push({ name: skillName, source: 'manifesto' })
    }
  }
  for (const entry of readSkills) {
    if (entry.reader) continue
    const reader = workerReaderOf(entry.dispatchId, entry.sessionId)
    if (reader) entry.reader = { ...reader }
  }
  const prescribed = dedupePrescribedSkills(prescribedEntries)
  const read = dedupeReadSkills(readSkills)
  const longReadList = consolidateLongReads(longReads, {
    sourceOf: (entry) => {
      const byDispatch = entry.dispatchId
        ? workerSourceByDispatch.get(entry.dispatchId.trim().toLowerCase())
        : undefined
      if (byDispatch) return byDispatch
      return entry.sessionId
        ? workerSourceBySession.get(entry.sessionId.trim().toLowerCase())
        : undefined
    },
    readerOf: (entry) => workerReaderOf(entry.dispatchId, entry.sessionId)
  })
    .slice(0, MAX_LONG_READS)
    .map((entry) => ({ ...entry, path: shortenPath(entry.path) }))
  const comparison = buildSkillsComparison(prescribed, read, {
    readerOf: (entry) => workerReaderOf(entry.dispatchId, entry.sessionId)
  })

  const validatorMessageIntervals = collectValidatorIntervals(
    orchDb,
    domainRecords,
    itemNumber,
    prNumbers,
    eventRefs.messageIds
  )
  const validatorSessionTimeAll = collectValidatorSessionIntervals({
    orchDb,
    opencodeDb,
    domainRecords,
    handoffs,
    messagesById,
    windowStartMs,
    windowEndMs: delegationWindowEndMs
  })
  const validatorSessionTime =
    validatorMessageIntervals.length > 0
      ? collectValidatorSessionIntervals({
          orchDb,
          opencodeDb,
          domainRecords,
          handoffs: baseHandoffs,
          messagesById,
          windowStartMs,
          windowEndMs: delegationWindowEndMs
        })
      : validatorSessionTimeAll
  const validatorParticipated =
    validatorSessionTime.participated || validatorSessionTimeAll.participated || validatorParticipations.length > 0
  const validatorIntervals = [...validatorMessageIntervals, ...validatorSessionTime.intervals]
  if (validatorIntervals.length === 0) unavailable.add('validator')
  const ciIntervals = collectCiIntervals(events)
  if (ciIntervals.length === 0) unavailable.add('ci')

  const workerIntervals: TimeInterval[] = drafts
    .filter(
      (draft) =>
        draft.startedAtMs !== undefined &&
        draft.completedAtMs !== undefined &&
        draft.completedAtMs > draft.startedAtMs
    )
    .map((draft) => ({
      startMs: draft.startedAtMs as number,
      endMs: draft.completedAtMs as number
    }))
  const activeWindowEndMs = Math.min(nowMs, effectiveWindowEndMs)
  const workerInProgressIntervals: TimeInterval[] = drafts
    .filter((draft) => draft.inProgress === true && draft.startedAtMs !== undefined)
    .map((draft) => ({
      startMs: draft.startedAtMs as number,
      endMs: activeWindowEndMs
    }))
    .filter((interval) => interval.endMs > interval.startMs)
  const statusTransitions = extractItemStatusTransitions(events)
  const timeComputed: ItemInsightTime = computeItemTimeBreakdown({
    windowStartMs,
    windowEndMs: effectiveWindowEndMs,
    workerIntervals,
    workerInProgressIntervals,
    validatorIntervals,
    ciIntervals,
    statusTransitions,
    ...(statusTransitions.length > 0
      ? {}
      : { initialStatus: nonEmptyString(itemRow?.status) ?? undefined })
  })
  const prDisplay = resolvePrChecksDisplay(prSignals.state, prSignals.checks)
  const suppressCiPending =
    isClosedItemStatus(itemRow?.status) ||
    isClosedItemStatus(input.status) ||
    prDisplay.merged ||
    prDisplay.health === 'passed' ||
    eventsShowPrMerged(events)
  const suppressValidatorPending =
    validatorParticipated ||
    isClosedItemStatus(itemRow?.status) ||
    isClosedItemStatus(input.status) ||
    prDisplay.merged ||
    eventsShowPrMerged(events)
  const suppressPending = (phase: 'validator' | 'ci'): boolean =>
    phase === 'ci' ? suppressCiPending : suppressValidatorPending
  const timeResolved: ItemInsightTime =
    suppressCiPending || suppressValidatorPending
      ? {
          ...timeComputed,
          pendingPhases: (timeComputed.pendingPhases ?? []).filter((phase) => !suppressPending(phase))
        }
      : timeComputed
  const validatorBucket = timeResolved.buckets.find((bucket) => bucket.key === 'validator')
  if (validatorBucket?.unavailable) unavailable.add('validator')
  const ciBucket = timeResolved.buckets.find((bucket) => bucket.key === 'ci')
  if (ciBucket?.unavailable) unavailable.add('ci')

  const taskGroups = buildInsightTaskGroups({
    domainDb,
    ...(itemChatId ? { itemChatId } : {}),
    ...(ownerBotId ? { ownerBotId } : {}),
    ...(ownerBotName ? { ownerBotName } : {}),
    handoffs,
    workers,
    domainRecords
  })
  const unavailableList = unavailable.list()
  return {
    itemNumber,
    found: true,
    generatedAtMs: nowMs,
    ...(unavailableList.length > 0 ? { unavailable: unavailableList } : {}),
    ...(ownerBotId ? { ownerBotId } : {}),
    ...(ownerBotName ? { ownerBotName } : {}),
    ...(ownerBotFolder ? { ownerBotFolder } : {}),
    ...(itemChatId ? { chatId: itemChatId } : {}),
    flow,
    handoffs,
    ...(participants.length > 0 ? { participants } : {}),
    ...(resolvedPr ? { resolvedPr } : {}),
    ...(taskGroups.length > 0 ? { taskGroups } : {}),
    workers: {
      total: workers.length,
      highContextCount: workers.filter((worker) => worker.contextAlert).length,
      items: workers
    },
    triage,
    skills: {
      prescribed,
      read,
      comparison,
      longReads: longReadList
    },
    time: timeResolved
  }
}
