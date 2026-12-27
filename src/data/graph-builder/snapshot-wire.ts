// Níveis de compactação progressiva, payload S5/wire e orçamento final do snapshot.
// Depende de `chat-model` e `snapshot-budget`; não depende de `snapshot-build`.

import { itemCompositeKey } from '../view-helpers'
import { encodeRoundsToTuples } from '../snapshot-codec'
import type { ActivityDetailResponse, BotStaticAssetEntry, BotStaticAssetsPayload, BotNode, BotSessionRef, ItemDetailsPayload, ItemDetailsResponse, TaskFlowItem, TelemetrySnapshot, TokenRoundSeries, WorkerExecution } from '../../types'

import { clampText } from './chat-model'
import { ITEM_COMPACTION_PRIORITY, MAX_SNAPSHOT_BYTES, MIN_HARD_CAP_BUDGET_BYTES, SAFE_SNAPSHOT_BYTES, compactRecordText, compactSnapshotToHardBudget, demoteTaskChecklistsToFit, enforceTaskChecklistBudget, pruneCollectionByPriority, pruneTimelineNodes, shrinkBotAvatars, snapshotBytesOf, stripResidualAvatarRefs, trimRoundSeriesForBudget } from './snapshot-budget'
import type { SnapshotBudgetResult } from './snapshot-budget'

interface SnapshotCompactionLevel {
  full: number
  text: number
  /** Poda estrutural progressiva aplicada quando o snapshot ainda excede o budget. */
  sessionBotsMax?: number
  timelineNodesMax?: number
  edgesMax?: number
  itemsMax?: number
  /** Máximo de rodadas (barras) mantidas por série no payload compactado. */
  roundsMax?: number
  /** Máximo de eventos do Feed Temporal e entradas de mini-log por worker no payload. */
  activityFeedMax?: number
  toolLogEntriesMax?: number
  /** Teto de `detailText` por evento do feed; `0` remove o campo. */
  detailTextMax?: number
  /** Maior lado (px) do avatar data URL após redução; ausente mantém o avatar. */
  avatarMaxPx?: number
}

const SNAPSHOT_COMPACTION_LEVELS: readonly SnapshotCompactionLevel[] = [
  { full: 1_500, text: 1_000, sessionBotsMax: 128, timelineNodesMax: 24, edgesMax: 600, roundsMax: 16, activityFeedMax: 25, toolLogEntriesMax: 5, detailTextMax: 600 },
  { full: 500, text: 400, sessionBotsMax: 64, timelineNodesMax: 12, edgesMax: 500, roundsMax: 16, activityFeedMax: 16, toolLogEntriesMax: 4, detailTextMax: 280, avatarMaxPx: 48 },
  { full: 150, text: 200, sessionBotsMax: 48, timelineNodesMax: 8, edgesMax: 350, itemsMax: 1_400, roundsMax: 16, activityFeedMax: 8, toolLogEntriesMax: 2, detailTextMax: 0, avatarMaxPx: 40 },
  { full: 0, text: 80, sessionBotsMax: 32, timelineNodesMax: 4, edgesMax: 250, itemsMax: 1_000, roundsMax: 16, activityFeedMax: 4, toolLogEntriesMax: 1, detailTextMax: 0, avatarMaxPx: 32 }
]

function applySnapshotCompactionLevel(
  snapshot: TelemetrySnapshot,
  level: SnapshotCompactionLevel
): TelemetrySnapshot {
  const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
  const root = next as unknown as Record<string, unknown>
  compactRecordText(root, 'diagnostics', level.text)
  if (Array.isArray(next.warnings)) {
    next.warnings = next.warnings.map((warning) => clampText(warning, level.text))
  }
  if (next.stageLabels) {
    next.stageLabels = Object.fromEntries(
      Object.entries(next.stageLabels).map(([key, value]) => [key, clampText(value, level.text)])
    )
  }
  if (next.sessionBots && typeof next.sessionBots === 'object') {
    for (const ref of Object.values(next.sessionBots)) {
      if (!ref || typeof ref !== 'object') continue
      delete (ref as unknown as Record<string, unknown>).avatar
    }
    if (level.sessionBotsMax && Object.keys(next.sessionBots).length > level.sessionBotsMax) {
      const entries = Object.entries(next.sessionBots).sort(
        (a, b) => (b[1]?.lastSeenAtMs ?? 0) - (a[1]?.lastSeenAtMs ?? 0)
      )
      next.sessionBots = Object.fromEntries(entries.slice(0, level.sessionBotsMax))
    }
  }
  for (const bot of next.bots ?? []) {
    const botRecord = bot as unknown as Record<string, unknown>
    compactRecordText(botRecord, 'fullRoleLabel', level.full)
    compactRecordText(botRecord, 'roleLabel', level.text, true)
    compactRecordText(botRecord, 'hostDetail', level.text)
    compactRecordText(botRecord, 'hostEnvironment', level.text)
    compactRecordText(botRecord, 'chatLastAsked', level.text)
    if (level.roundsMax) trimRoundSeriesForBudget(bot.chatRounds, level.roundsMax)
    if (bot.recentNonHomeChat) {
      const recentRecord = bot.recentNonHomeChat as unknown as Record<string, unknown>
      compactRecordText(recentRecord, 'title', level.text)
      if (level.roundsMax) trimRoundSeriesForBudget(bot.recentNonHomeChat.rounds, level.roundsMax)
    }
    for (const activeChat of bot.activeNonHomeChats ?? []) {
      if (!activeChat || typeof activeChat !== 'object') continue
      const activeChatRecord = activeChat as unknown as Record<string, unknown>
      compactRecordText(activeChatRecord, 'title', level.text)
      if (level.roundsMax) trimRoundSeriesForBudget(activeChat.rounds, level.roundsMax)
    }
    for (const worker of bot.activeWorkers ?? []) {
      const workerRecord = worker as unknown as Record<string, unknown>
      delete workerRecord.parentBotAvatar
      if (level.roundsMax) {
        trimRoundSeriesForBudget(worker.rounds, level.roundsMax)
        trimRoundSeriesForBudget(worker.usage?.rounds, level.roundsMax)
      }
      for (const key of ['fullTitle', 'fullProgressHint', 'fullToolText', 'fullLastMessage', 'fullPrompt']) {
        compactRecordText(workerRecord, key, level.full)
      }
      compactRecordText(workerRecord, 'title', level.text, true)
      for (const key of ['progressHint', 'toolInput', 'lastMessage', 'prompt', 'failureSummary', 'itemTitle', 'currentTool']) {
        compactRecordText(workerRecord, key, level.text)
      }
      for (const child of worker.children ?? []) {
        const childRecord = child as unknown as Record<string, unknown>
        compactRecordText(childRecord, 'fullName', level.full)
        compactRecordText(childRecord, 'fullToolText', level.full)
        compactRecordText(childRecord, 'name', level.text, true)
        compactRecordText(childRecord, 'toolInput', level.text)
      }
    }
  }
  for (const item of next.items ?? []) {
    const itemRecord = item as unknown as Record<string, unknown>
    if (level.roundsMax && item.usage?.dispatches) {
      for (const dispatchUsage of Object.values(item.usage.dispatches)) {
        trimRoundSeriesForBudget(dispatchUsage?.rounds, level.roundsMax)
      }
    }
    if (level.roundsMax) {
      trimRoundSeriesForBudget(item.usage?.principal?.rounds, level.roundsMax)
    }
    for (const key of ['fullNextStepLabel', 'fullWaitText', 'fullDescription', 'fullDoneMeans']) {
      compactRecordText(itemRecord, key, level.full)
    }
    for (const key of [
      'nextStepLabel',
      'waitingReason',
      'question',
      'waitText',
      'description',
      'doneMeans',
      'title',
      'chatTitle',
      'originLabel',
      'originVia',
      'assigneeBotName',
      'repoName',
      'ownerBotName',
      'linkedWorkspaceLabel',
      'linkedWorkspaceBranch'
    ]) {
      const required = key === 'title' || key === 'nextStepLabel' || key === 'ownerBotName'
      compactRecordText(itemRecord, key, level.text, required)
    }
    if (item.timelineNodes && level.timelineNodesMax && item.timelineNodes.length > level.timelineNodesMax) {
      item.timelineNodes = pruneTimelineNodes(item.timelineNodes, level.timelineNodesMax)
    }
    for (const node of item.timelineNodes ?? []) {
      const nodeRecord = node as unknown as Record<string, unknown>
      compactRecordText(nodeRecord, 'reasonRaw', level.full)
      compactRecordText(nodeRecord, 'title', level.text, true)
      for (const key of ['subtitle', 'taskTitle', 'reasonSummary']) {
        compactRecordText(nodeRecord, key, level.text)
      }
    }
  }
  if (level.itemsMax && (next.items?.length ?? 0) > level.itemsMax) {
    next.items = pruneCollectionByPriority(
      next.items,
      level.itemsMax,
      (item) =>
        (ITEM_COMPACTION_PRIORITY[item.status] ?? 9) * 1e15 -
        (Number.isFinite(item.updatedAtMs) ? item.updatedAtMs : 0)
    )
  }
  if (level.edgesMax && (next.edges?.length ?? 0) > level.edgesMax) {
    next.edges = pruneCollectionByPriority(
      next.edges,
      level.edgesMax,
      (edge) => (edge.active ? 0 : 1e9)
    )
  }
  if (next.activityFeed && level.activityFeedMax) {
    if (next.activityFeed.length > level.activityFeedMax) {
      next.activityFeed = next.activityFeed.slice(0, level.activityFeedMax)
    }
    for (const event of next.activityFeed) {
      const eventRecord = event as unknown as Record<string, unknown>
      compactRecordText(eventRecord, 'summary', Math.min(110, level.text), true)
      compactRecordText(eventRecord, 'actorLabel', level.text)
      compactRecordText(eventRecord, 'targetLabel', level.text)
      compactRecordText(eventRecord, 'workerLabel', level.text)
      compactRecordText(eventRecord, 'detailText', level.detailTextMax ?? 0)
    }
  }
  if (level.toolLogEntriesMax) {
    for (const bot of next.bots ?? []) {
      for (const worker of bot.activeWorkers ?? []) {
        const entries = worker.toolLog?.entries
        if (Array.isArray(entries) && entries.length > level.toolLogEntriesMax) {
          worker.toolLog!.entries = entries.slice(0, level.toolLogEntriesMax)
        }
      }
    }
  }
  if (level.avatarMaxPx) shrinkBotAvatars(next.bots, level.avatarMaxPx)
  return next
}

export interface SnapshotColdStores {
  wireSnapshot: TelemetrySnapshot
  botAssets: BotStaticAssetsPayload
  activityDetailsById: Map<string, string>
  itemDetailsByUid: Map<string, ItemDetailsPayload>
}

const BOT_STATIC_ASSET_FIELDS = [
  'roleLabel',
  'fullRoleLabel',
  'folder',
  'hostLabel',
  'hostDetail',
  'hostEnvironment'
] as const

function stableJsonValue(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value)
    return encoded === undefined ? 'null' : encoded
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableJsonValue(entry)).join(',')}]`
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableJsonValue(record[key])}`)
    .join(',')}}`
}

function shortStableHash(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function extractBotAvatarSrc(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  if (record.kind === 'fallback') return undefined
  return typeof record.src === 'string' && record.src ? record.src : undefined
}

function compactWireRoundSeries(
  series: TokenRoundSeries | undefined
): TokenRoundSeries | undefined {
  if (!series || !Array.isArray(series.rounds) || series.rounds.length === 0) return series
  const { rounds, ...rest } = series
  const encoded = encodeRoundsToTuples(rounds)
  return {
    ...rest,
    roundsTuples: encoded.tuples,
    roundsBaseAtMs: encoded.baseAtMs
  } as unknown as TokenRoundSeries
}

function extractBotStaticEntry(
  botRecord: Record<string, unknown>
): BotStaticAssetEntry {
  const entry: BotStaticAssetEntry = {}
  const avatarSrc = extractBotAvatarSrc(botRecord.avatar)
  if (avatarSrc) {
    entry.avatar = avatarSrc
    delete botRecord.avatar
  }
  for (const field of BOT_STATIC_ASSET_FIELDS) {
    const value = botRecord[field]
    if (typeof value === 'string' && value.trim()) {
      entry[field] = value
      delete botRecord[field]
    }
  }
  return entry
}

function compactWireWorker(worker: WorkerExecution): void {
  const record = worker as unknown as Record<string, unknown>
  if (typeof record.prompt === 'string' && record.fullPrompt === record.prompt) {
    delete record.fullPrompt
  }
  if (typeof record.title === 'string' && record.fullTitle === record.title) {
    delete record.fullTitle
  }
  if (worker.rounds !== undefined) {
    worker.rounds = compactWireRoundSeries(worker.rounds)
  }
  if (worker.usage && worker.usage.rounds !== undefined) {
    worker.usage.rounds = compactWireRoundSeries(worker.usage.rounds)
  }
}

function compactWireBot(bot: BotNode): BotStaticAssetEntry {
  const record = bot as unknown as Record<string, unknown>
  const entry = extractBotStaticEntry(record)
  if (
    record.telemetryChat !== undefined &&
    record.latestChat !== undefined &&
    stableJsonValue(record.telemetryChat) === stableJsonValue(record.latestChat)
  ) {
    delete record.telemetryChat
    record.telemetryChatSameAsLatest = true
  }
  if (bot.chatRounds !== undefined) {
    bot.chatRounds = compactWireRoundSeries(bot.chatRounds)
  }
  const recent = record.recentNonHomeChat
  if (recent && typeof recent === 'object' && !Array.isArray(recent)) {
    const recentRecord = recent as Record<string, unknown>
    if (recentRecord.rounds && typeof recentRecord.rounds === 'object') {
      const compacted = compactWireRoundSeries(
        recentRecord.rounds as TokenRoundSeries
      )
      if (compacted) record.recentNonHomeChat = { ...recentRecord, rounds: compacted }
    }
  }
  if (Array.isArray(record.activeNonHomeChats)) {
    record.activeNonHomeChats = (record.activeNonHomeChats as unknown[]).map((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
      const chatRecord = entry as Record<string, unknown>
      if (chatRecord.rounds && typeof chatRecord.rounds === 'object') {
        const compacted = compactWireRoundSeries(chatRecord.rounds as TokenRoundSeries)
        if (compacted) return { ...chatRecord, rounds: compacted }
      }
      return entry
    })
  }
  for (const worker of bot.activeWorkers ?? []) compactWireWorker(worker)
  return entry
}

function compactSessionBotsForAssets(
  sessionBots: Record<string, BotSessionRef> | undefined
): { botIds: string[]; sessions: Record<string, number> } {
  const botIds: string[] = []
  const indexById = new Map<string, number>()
  const sessions: Record<string, number> = {}
  for (const [sessionId, ref] of Object.entries(sessionBots ?? {})) {
    const botId = typeof ref?.botId === 'string' ? ref.botId.trim() : ''
    if (!botId) continue
    let index = indexById.get(botId)
    if (index === undefined) {
      index = botIds.length
      botIds.push(botId)
      indexById.set(botId, index)
    }
    sessions[sessionId] = index
  }
  return { botIds, sessions }
}

function principalDedupBotId(
  item: TaskFlowItem,
  bots: readonly BotNode[],
  sessionBots: Record<string, BotSessionRef> | undefined
): string | undefined {
  const usage = item.usage
  const principal = usage?.principal
  if (!usage || !principal?.rounds) return undefined
  const roundsKey = stableJsonValue(principal.rounds)
  const matchingBotId = (botId: string | undefined): string | undefined => {
    if (!botId) return undefined
    const bot = bots.find((candidate) => candidate.id === botId)
    if (!bot?.chatRounds) return undefined
    return stableJsonValue(bot.chatRounds) === roundsKey ? bot.id : undefined
  }
  const itemRecord = item as unknown as Record<string, unknown>
  const explicitId =
    (typeof itemRecord.principalRoundsFromBotId === 'string'
      ? itemRecord.principalRoundsFromBotId
      : undefined) ??
    usage.principalRoundsFromBotId ??
    principal.principalRoundsFromBotId
  const explicitMatch = matchingBotId(explicitId)
  if (explicitMatch) return explicitMatch
  const chatId = (principal.chatId ?? '').trim()
  if (chatId) {
    const ref = sessionBots?.[chatId] ?? sessionBots?.[chatId.toLowerCase()]
    const refMatch = matchingBotId(ref?.botId)
    if (refMatch) return refMatch
  }
  for (const bot of bots) {
    if (!bot.chatRounds) continue
    if (stableJsonValue(bot.chatRounds) === roundsKey) return bot.id
  }
  return undefined
}

function extractItemDetailsPayload(item: TaskFlowItem): ItemDetailsPayload | undefined {
  const payload: ItemDetailsPayload = {}
  if (typeof item.fullDoneMeans === 'string') {
    payload.fullDoneMeans = item.fullDoneMeans
    delete item.fullDoneMeans
  }
  if (typeof item.fullDescription === 'string') {
    payload.fullDescription = item.fullDescription
    delete item.fullDescription
  }
  if (typeof item.fullNextStepLabel === 'string') {
    if (item.fullNextStepLabel !== item.nextStepLabel) {
      payload.fullNextStepLabel = item.fullNextStepLabel
    }
    delete item.fullNextStepLabel
  }
  if (typeof item.fullWaitText === 'string') {
    payload.fullWaitText = item.fullWaitText
    delete item.fullWaitText
  }
  if (Array.isArray(item.timelineNodes) && item.timelineNodes.length > 0) {
    payload.timelineNodes = item.timelineNodes
    delete item.timelineNodes
  }
  return Object.keys(payload).length > 0 ? payload : undefined
}

function compactWireItem(
  item: TaskFlowItem,
  bots: readonly BotNode[],
  sessionBots: Record<string, BotSessionRef> | undefined
): ItemDetailsPayload | undefined {
  const usage = item.usage
  if (usage) {
    const dedupBotId = principalDedupBotId(item, bots, sessionBots)
    if (dedupBotId && usage.principal) {
      delete usage.principal.rounds
      usage.principalRoundsFromBotId = dedupBotId
    } else if (usage.principal?.rounds !== undefined) {
      usage.principal.rounds = compactWireRoundSeries(usage.principal.rounds)
    }
    if (usage.dispatches) {
      for (const dispatch of Object.values(usage.dispatches)) {
        if (dispatch?.rounds !== undefined) {
          dispatch.rounds = compactWireRoundSeries(dispatch.rounds)
        }
      }
    }
    if (Array.isArray(usage.delegatedSessions)) {
      for (const session of usage.delegatedSessions) {
        if (session?.rounds !== undefined) {
          session.rounds = compactWireRoundSeries(session.rounds)
        }
      }
    }
  }
  const details = extractItemDetailsPayload(item)
  if (details) item.hasDetails = true
  return details
}

function extractActivityDetails(wire: TelemetrySnapshot): Map<string, string> {
  const details = new Map<string, string>()
  for (const event of wire.activityFeed ?? []) {
    if (typeof event.detailText !== 'string' || event.detailText.length === 0) continue
    details.set(event.id, event.detailText)
    delete event.detailText
    event.hasDetail = true
  }
  return details
}

/**
 * Estratégia S5: separa o snapshot quente (`wireSnapshot`) dos stores frios
 * (`assets:bots`, `activity:detail` e `item:details`). O snapshot original não é mutado.
 */
export function extractWireSnapshotAndColdStores(
  snapshot: TelemetrySnapshot
): SnapshotColdStores {
  const wireSnapshot = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
  const originalBots = snapshot.bots ?? []
  const originalSessionBots = snapshot.sessionBots
  const botStatic: Record<string, BotStaticAssetEntry> = {}
  for (const bot of wireSnapshot.bots ?? []) {
    const entry = compactWireBot(bot)
    if (Object.keys(entry).length > 0) botStatic[bot.id] = entry
  }
  const compactSessionBots = compactSessionBotsForAssets(originalSessionBots)
  const assetsVersion = `s5-${shortStableHash(
    stableJsonValue({ bots: botStatic, sessionBots: compactSessionBots })
  )}`
  const botAssets: BotStaticAssetsPayload = {
    assetsVersion,
    bots: botStatic,
    sessionBots: compactSessionBots
  }
  if (originalSessionBots !== undefined) {
    delete (wireSnapshot as unknown as Record<string, unknown>).sessionBots
  }
  wireSnapshot.assetsVersion = assetsVersion
  const activityDetailsById = extractActivityDetails(wireSnapshot)
  const itemDetailsByUid = new Map<string, ItemDetailsPayload>()
  for (const item of wireSnapshot.items ?? []) {
    const details = compactWireItem(item, originalBots, originalSessionBots)
    if (!details) continue
    itemDetailsByUid.set(itemCompositeKey(item, originalBots), details)
  }
  return { wireSnapshot, botAssets, activityDetailsById, itemDetailsByUid }
}

export function readActivityDetailResponse(
  input: unknown,
  activityDetailsById: ReadonlyMap<string, string>
): ActivityDetailResponse {
  const record =
    input && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {}
  const id = typeof record.id === 'string' ? record.id.trim() : ''
  const detailText = id ? activityDetailsById.get(id) : undefined
  if (detailText === undefined) return { ok: false, id, detailText: '' }
  return { ok: true, id, detailText }
}

export function readItemDetailsResponse(
  input: unknown,
  itemDetailsByUid: ReadonlyMap<string, ItemDetailsPayload>
): ItemDetailsResponse {
  const record =
    input && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {}
  const itemUid = typeof record.itemUid === 'string' ? record.itemUid.trim() : ''
  const payload = itemUid ? itemDetailsByUid.get(itemUid) : undefined
  if (!payload) return { ok: false, itemUid }
  return { ok: true, itemUid, ...payload }
}

/**
 * Compacta progressivamente textos longos (`full*`, prompts, descrições, notes) e poda
 * estrutural (sessionBots/timelineNodes/itens/edges) até o snapshot serializado em UTF-8
 * caber no alvo (margem confortável em 256 KiB) ou, no pior caso, no teto duro `maxBytes`.
 * Nunca mente sobre o resultado: `withinBudget` é `false` quando o teto não é atingido.
 */
export function compactSnapshotToByteBudget(
  snapshot: TelemetrySnapshot,
  maxBytes: number
): SnapshotBudgetResult {
  const stripped = stripResidualAvatarRefs(snapshot)
  const enforced = enforceTaskChecklistBudget(stripped.snapshot)
  let candidate = enforced
  let compacted = stripped.changed || enforced !== stripped.snapshot
  let bytes = snapshotBytesOf(candidate)
  const targetBytes =
    maxBytes === MAX_SNAPSHOT_BYTES ? Math.min(maxBytes, SAFE_SNAPSHOT_BYTES) : maxBytes
  if (bytes <= targetBytes) {
    return { snapshot: candidate, bytes, compacted, withinBudget: true }
  }
  for (const level of SNAPSHOT_COMPACTION_LEVELS) {
    candidate = applySnapshotCompactionLevel(candidate, level)
    bytes = snapshotBytesOf(candidate)
    if (bytes <= targetBytes) {
      return { snapshot: candidate, bytes, compacted: true, withinBudget: true }
    }
  }
  const demoted = demoteTaskChecklistsToFit(candidate, targetBytes)
  if (demoted !== candidate) {
    candidate = demoted
    compacted = true
    bytes = snapshotBytesOf(candidate)
    if (bytes <= targetBytes) {
      return { snapshot: candidate, bytes, compacted, withinBudget: true }
    }
  }
  const eligible =
    maxBytes >= MIN_HARD_CAP_BUDGET_BYTES && (candidate.bots?.length ?? 0) > 0
  if (eligible) {
    return compactSnapshotToHardBudget(candidate, maxBytes, targetBytes)
  }
  return { snapshot: candidate, bytes, compacted: true, withinBudget: bytes <= maxBytes }
}
