// Enriquecimento puro de tempo/tokens locais nos modelos do snapshot/Drawer.
// Sem `node:*`: pode ser usado pelo graph-builder, done-history e testes sem I/O.
import type {
  DispatchUsage,
  DoneHistoryItem,
  ItemUsage,
  LocalDispatchUsageRecord,
  LocalItemUsageRecord,
  LocalUsageSnapshot,
  TokenRoundSeries,
  TokenUsageSummary
} from '../types'

function cloneRoundSeries(series: TokenRoundSeries | undefined): TokenRoundSeries | undefined {
  if (!series) return undefined
  return {
    rounds: series.rounds.map((round) => ({ ...round })),
    total: series.total,
    medianContext: series.medianContext,
    peakContext: series.peakContext,
    peakRound: series.peakRound,
    lastContext: series.lastContext,
    ...(typeof series.missCount === 'number' ? { missCount: series.missCount } : {})
  }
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

/** Copia apenas os campos públicos de uso de um dispatch (remove vínculo interno com item). */
export function publicDispatchUsage(
  record: LocalDispatchUsageRecord | DispatchUsage | undefined
): DispatchUsage | undefined {
  if (!record) return undefined
  const usage: DispatchUsage = {}
  if (typeof record.dispatchedAtMs === 'number') usage.dispatchedAtMs = record.dispatchedAtMs
  if (typeof record.completedAtMs === 'number') usage.completedAtMs = record.completedAtMs
  if (record.timingStatus) usage.timingStatus = record.timingStatus
  if (record.workerState) usage.workerState = record.workerState
  if (record.dispatchStatus) usage.dispatchStatus = record.dispatchStatus
  const tokens = cloneTokens(record.tokens)
  if (tokens) usage.tokens = tokens
  const rounds = cloneRoundSeries(record.rounds)
  if (rounds) usage.rounds = rounds
  if (record.tokensPartial) usage.tokensPartial = true
  return Object.keys(usage).length > 0 ? usage : undefined
}

function itemUsageKey(ownerBotId: string, number: number): string {
  return `${ownerBotId.trim().toLowerCase()}#${number}`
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
  linkedDispatches: readonly string[] = []
): ItemUsage {
  const usage: ItemUsage = {}
  if (typeof record.createdAtMs === 'number') usage.createdAtMs = record.createdAtMs
  if (typeof record.closedAtMs === 'number') usage.closedAtMs = record.closedAtMs
  if (record.timeStatus) usage.timeStatus = record.timeStatus
  const tokens = cloneTokens(record.tokens)
  if (tokens) usage.tokens = tokens
  if (record.tokensPartial) usage.tokensPartial = true
  if (record.principal) {
    const principalTokens = cloneTokens(record.principal.tokens)
    usage.principal = {
      ...(record.principal.chatId ? { chatId: record.principal.chatId } : {}),
      ...(principalTokens ? { tokens: principalTokens } : {})
    }
  }
  const dispatches: Record<string, DispatchUsage> = {}
  const ids = new Set<string>(record.dispatchIds ?? [])
  for (const id of linkedDispatches) ids.add(id)
  for (const id of ids) {
    const publicUsage = publicDispatchUsage(localUsage?.dispatches[id])
    if (publicUsage) dispatches[id] = publicUsage
  }
  if (Object.keys(dispatches).length > 0) usage.dispatches = dispatches
  return usage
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

/** Enriquecimento dos itens finalizados (DoneHistory) com tempo/tokens locais; remoto fica intocado. */
export function applyLocalUsageToDoneHistory(
  items: readonly DoneHistoryItem[],
  localUsage: LocalUsageSnapshot | undefined
): DoneHistoryItem[] {
  if (!localUsage) return [...items]
  return items.map((item) => {
    if (item.hostKind === 'ssh') return item
    const record = findItemUsageRecord(
      localUsage,
      item.ownerBotId,
      item.number,
      item.linkedDispatches ?? []
    )
    if (!record) return item
    return {
      ...item,
      usage: buildItemUsage(record, localUsage, item.linkedDispatches ?? [])
    }
  })
}
