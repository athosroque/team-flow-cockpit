// Codec browser-safe do snapshot compacto (S4a/S5): tuplas numéricas de rodadas
// e reidratação retrocompatível de assets/deduplicações no painel.
import type {
  AvatarSource,
  BotNode,
  BotSessionRef,
  BotStaticAssetsPayload,
  CompactRoundTuple,
  TaskFlowItem,
  TelemetrySnapshot,
  TokenRound,
  TokenRoundSeries
} from '../types'

export type { CompactRoundTuple } from '../types'
export type UsageRound = TokenRound

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function finiteOrZero(value: unknown): number {
  return finiteNumber(value) ?? 0
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function isTupleEntry(value: unknown): value is CompactRoundTuple {
  return Array.isArray(value)
}

/** Codifica rodadas em tuplas `[context, input, cacheRead, output, cacheWrite, dtSec, cacheMissBit]`. */
export function encodeRoundsToTuples(
  rounds: readonly TokenRound[] | null | undefined
): { baseAtMs: number; tuples: CompactRoundTuple[] } {
  if (!Array.isArray(rounds) || rounds.length === 0) {
    return { baseAtMs: 0, tuples: [] }
  }
  const firstAtMs = finiteNumber(rounds[0]?.atMs) ?? 0
  const baseAtMs = firstAtMs
  let previousAtMs = firstAtMs
  const tuples: CompactRoundTuple[] = []
  for (let index = 0; index < rounds.length; index += 1) {
    const round = rounds[index]
    if (!round || typeof round !== 'object') continue
    const atMs = finiteNumber(round.atMs) ?? previousAtMs
    const dtSec = index === 0 ? 0 : Math.max(0, (atMs - previousAtMs) / 1000)
    previousAtMs = atMs
    tuples.push([
      finiteOrZero(round.context),
      finiteOrZero(round.input),
      finiteOrZero(round.cacheRead),
      finiteOrZero(round.output),
      finiteOrZero(round.cacheWrite),
      dtSec,
      round.cacheMiss === true ? 1 : 0
    ])
  }
  return { baseAtMs, tuples }
}

/** Decodifica tuplas de volta para `TokenRound[]` (objetos já legados voltam como estão). */
export function decodeRoundsFromTuples(
  tuples: readonly (CompactRoundTuple | TokenRound)[] | null | undefined,
  baseAtMs = 0
): TokenRound[] {
  if (!Array.isArray(tuples) || tuples.length === 0) return []
  const allObjects = tuples.every(
    (entry) => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry)
  )
  if (allObjects) return tuples as unknown as TokenRound[]

  const rounds: TokenRound[] = []
  let previousAtMs = finiteNumber(baseAtMs) ?? 0
  for (let index = 0; index < tuples.length; index += 1) {
    const entry = tuples[index]
    if (!Array.isArray(entry)) {
      if (entry && typeof entry === 'object') {
        const round = entry as unknown as TokenRound
        if (finiteNumber(round.atMs) !== undefined) previousAtMs = round.atMs
        rounds.push(round)
      }
      continue
    }
    if (entry.length < 6) continue
    const context = finiteOrZero(entry[0])
    const input = finiteOrZero(entry[1])
    const cacheRead = finiteOrZero(entry[2])
    const output = finiteOrZero(entry[3])
    const cacheWrite = finiteOrZero(entry[4])
    const dtSec = finiteOrZero(entry[5])
    const missBit = entry[6]
    const atMs = index === 0 ? previousAtMs : previousAtMs + Math.round(dtSec * 1000)
    previousAtMs = atMs
    const round: TokenRound = {
      atMs,
      input,
      cacheRead,
      cacheWrite,
      context,
      output
    }
    if (missBit === 1 || (missBit as unknown) === true) round.cacheMiss = true
    rounds.push(round)
  }
  return rounds
}

function isAvatarSource(value: unknown): value is AvatarSource {
  if (!isRecord(value)) return false
  const kind = value.kind
  if (kind !== 'data' && kind !== 'asset' && kind !== 'fallback') return false
  return value.src === null || typeof value.src === 'string'
}

function avatarSourceFromAsset(value: unknown): AvatarSource | undefined {
  if (typeof value === 'string') {
    const src = value.trim()
    if (!src) return undefined
    return { kind: src.startsWith('data:') ? 'data' : 'asset', src }
  }
  if (isRecord(value)) {
    if (isAvatarSource(value)) return { kind: value.kind, src: value.src }
    const src = typeof value.src === 'string' ? value.src : null
    if (!src) return undefined
    return { kind: src.startsWith('data:') ? 'data' : 'asset', src }
  }
  return undefined
}

function assetEntryFor(
  bot: Record<string, unknown>,
  botAssets: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!botAssets) return undefined
  const sources: Record<string, unknown>[] = []
  if (isRecord(botAssets.bots)) sources.push(botAssets.bots)
  if (isRecord(botAssets.botStaticMeta)) sources.push(botAssets.botStaticMeta)
  const id = nonEmptyString(bot.id)
  const name = nonEmptyString(bot.name)
  for (const source of sources) {
    const byId = id ? source[id] : undefined
    if (isRecord(byId)) return byId
    const byName = name ? source[name] : undefined
    if (isRecord(byName)) return byName
  }
  return undefined
}

function assetAvatarFor(
  bot: Record<string, unknown>,
  botAssets: Record<string, unknown> | undefined,
  entry: Record<string, unknown> | undefined
): AvatarSource | undefined {
  const direct = avatarSourceFromAsset(entry?.avatar)
  if (direct) return direct
  if (!botAssets || !isRecord(botAssets.avatars)) return undefined
  const avatars = botAssets.avatars
  const id = nonEmptyString(bot.id)
  const name = nonEmptyString(bot.name)
  const candidate =
    (id ? avatars[id] : undefined) ?? (name ? avatars[name] : undefined)
  return avatarSourceFromAsset(candidate)
}

function rehydrateRoundSeries(series: unknown): unknown {
  if (!isRecord(series)) return series
  const hasTuples = Array.isArray(series.roundsTuples)
  const existingRounds = Array.isArray(series.rounds) ? series.rounds : undefined
  const roundsAreTuples =
    Boolean(existingRounds) &&
    existingRounds!.length > 0 &&
    existingRounds!.every((entry) => Array.isArray(entry))
  if (!hasTuples && !roundsAreTuples) return series
  const baseAtMs =
    finiteNumber(series.roundsBaseAtMs) ?? finiteNumber(series.baseAtMs) ?? 0
  const existingAreObjects =
    Boolean(existingRounds) &&
    existingRounds!.length > 0 &&
    existingRounds!.every((entry) => isRecord(entry))
  const source = hasTuples
    ? (series.roundsTuples as readonly (CompactRoundTuple | TokenRound)[])
    : ((existingRounds ?? []) as readonly (CompactRoundTuple | TokenRound)[])
  const decoded = existingAreObjects ? existingRounds! : decodeRoundsFromTuples(source, baseAtMs)
  const next: Record<string, unknown> = { ...series, rounds: decoded }
  delete next.roundsTuples
  delete next.roundsBaseAtMs
  return next as unknown as TokenRoundSeries
}

function extractCompactSessions(
  input: unknown
): { botIds: string[]; sessions: Record<string, unknown> } | undefined {
  if (!isRecord(input) || !Array.isArray(input.botIds)) return undefined
  const botIds = input.botIds.map((value) =>
    typeof value === 'string' ? value.trim() : ''
  )
  const sessionsSource =
    (isRecord(input.sessions) && input.sessions) ||
    (isRecord(input.map) && input.map) ||
    (isRecord(input.sessionBots) && input.sessionBots) ||
    {}
  return { botIds, sessions: sessionsSource }
}

function findBotById(
  bots: readonly Record<string, unknown>[],
  botId: string
): Record<string, unknown> | undefined {
  const exact = bots.find((bot) => bot.id === botId)
  if (exact) return exact
  const needle = botId.trim().toLowerCase()
  return bots.find(
    (bot) => typeof bot.id === 'string' && bot.id.trim().toLowerCase() === needle
  )
}

function resolveSessionBotRef(
  value: unknown,
  botIds: readonly string[],
  bots: readonly Record<string, unknown>[]
): BotSessionRef | undefined {
  if (isRecord(value)) {
    if (typeof value.botId === 'string' && value.botId.trim()) {
      return value as unknown as BotSessionRef
    }
    return undefined
  }
  let botId: string | undefined
  if (typeof value === 'string') {
    botId = value.trim() || undefined
  } else if (typeof value === 'number') {
    if (Number.isInteger(value) && value >= 0 && value < botIds.length) {
      botId = botIds[value]
    }
  }
  if (!botId) return undefined
  const bot = findBotById(bots, botId)
  const botName =
    (bot && nonEmptyString(bot.name)) || botId
  const accentHex =
    (bot && typeof bot.accentHex === 'string' && bot.accentHex) || ''
  return { botId, botName, accentHex }
}

function collectSessionBotEntries(
  input: unknown,
  target: Record<string, BotSessionRef>,
  bots: readonly Record<string, unknown>[]
): void {
  if (!isRecord(input)) return
  const compact = extractCompactSessions(input)
  if (compact) {
    const { botIds, sessions } = compact
    for (const [sessionId, value] of Object.entries(sessions)) {
      const ref = resolveSessionBotRef(value, botIds, bots)
      if (ref) target[sessionId] = ref
    }
    return
  }
  for (const [sessionId, value] of Object.entries(input)) {
    const ref = resolveSessionBotRef(value, [], bots)
    if (ref) target[sessionId] = ref
  }
}

function hasSessionBotsInput(snapshotSessionBots: unknown, botAssets: unknown): boolean {
  if (snapshotSessionBots !== undefined) return true
  return isRecord(botAssets) && botAssets.sessionBots !== undefined
}

function rehydrateItem(
  rawItem: unknown,
  bots: readonly Record<string, unknown>[]
): unknown {
  if (!isRecord(rawItem)) return rawItem
  const item: Record<string, unknown> = { ...rawItem }
  if (item.fullNextStepLabel == null && typeof item.nextStepLabel === 'string') {
    item.fullNextStepLabel = item.nextStepLabel
  }
  if (item.fullDoneMeans == null && typeof item.doneMeans === 'string') {
    item.fullDoneMeans = item.doneMeans
  }
  if (!isRecord(item.usage)) return item as unknown as TaskFlowItem
  const usage: Record<string, unknown> = { ...item.usage }
  const itemRef = nonEmptyString(item.principalRoundsFromBotId)
  const usageRef =
    nonEmptyString(usage.principalRoundsFromBotId) ?? itemRef
  let principal = isRecord(usage.principal)
    ? { ...(usage.principal as Record<string, unknown>) }
    : undefined
  const principalRef =
    usageRef ??
    (principal ? nonEmptyString(principal.principalRoundsFromBotId) : undefined)
  if (principal && principal.rounds !== undefined) {
    principal.rounds = rehydrateRoundSeries(principal.rounds)
  }
  if (principalRef) {
    const bot = findBotById(bots, principalRef)
    const botRounds = bot?.chatRounds
    if (botRounds !== undefined) {
      if (!principal) principal = {}
      if (principal.rounds === undefined) principal.rounds = botRounds
    }
  }
  if (principalRef) {
    delete item.principalRoundsFromBotId
    delete usage.principalRoundsFromBotId
    if (principal) delete principal.principalRoundsFromBotId
  }
  if (principal) usage.principal = principal
  if (isRecord(usage.dispatches)) {
    const dispatches: Record<string, unknown> = {}
    for (const [dispatchId, rawDispatch] of Object.entries(usage.dispatches)) {
      if (!isRecord(rawDispatch)) {
        dispatches[dispatchId] = rawDispatch
        continue
      }
      const dispatch: Record<string, unknown> = { ...rawDispatch }
      if (dispatch.rounds !== undefined) {
        dispatch.rounds = rehydrateRoundSeries(dispatch.rounds)
      }
      dispatches[dispatchId] = dispatch
    }
    usage.dispatches = dispatches
  }
  if (Array.isArray(usage.delegatedSessions)) {
    usage.delegatedSessions = usage.delegatedSessions.map((entry) => {
      if (!isRecord(entry)) return entry
      const session: Record<string, unknown> = { ...entry }
      if (session.rounds !== undefined) {
        session.rounds = rehydrateRoundSeries(session.rounds)
      }
      return session
    })
  }
  if (isRecord(usage.costBreakdown)) {
    const breakdown = usage.costBreakdown as Record<string, unknown>
    if (breakdown.sharedHomeExcluded === true) {
      const count = finiteNumber(breakdown.excludedHomeCount)
      usage.costBreakdown = {
        ...breakdown,
        excludedHomeCount: count !== undefined && count >= 1 ? count : 1
      }
    }
  }
  item.usage = usage
  return item as unknown as TaskFlowItem
}

/**
 * Reidrata snapshot compacto/legado no painel: restaura assets estáticos, sessões
 * compactas, deduplicações diretas e séries `roundsTuples` -> `rounds`.
 * Snapshot legado (sem tuplas/assets) permanece semanticamente inalterado.
 */
export function rehydrateCompactSnapshot(
  snapshot: TelemetrySnapshot | Record<string, unknown>,
  botAssets?: BotStaticAssetsPayload | null
): TelemetrySnapshot {
  if (!isRecord(snapshot)) return snapshot as unknown as TelemetrySnapshot
  const assets = isRecord(botAssets) ? (botAssets as unknown as Record<string, unknown>) : undefined
  const root: Record<string, unknown> = { ...snapshot }
  const hasCompactMarkers =
    Boolean(assets) ||
    root.assetsVersion !== undefined ||
    (Array.isArray(root.bots) &&
      root.bots.some((rawBot) => {
        if (!isRecord(rawBot)) return false
        if (rawBot.telemetryChatSameAsLatest !== undefined) return true
        const checkSeries = (value: unknown): boolean =>
          isRecord(value) && Array.isArray(value.roundsTuples)
        if (checkSeries(rawBot.chatRounds)) return true
        if (isRecord(rawBot.recentNonHomeChat) && checkSeries(rawBot.recentNonHomeChat.rounds)) {
          return true
        }
        if (
          Array.isArray(rawBot.activeNonHomeChats) &&
          rawBot.activeNonHomeChats.some((chat) => isRecord(chat) && checkSeries(chat.rounds))
        ) {
          return true
        }
        return (
          Array.isArray(rawBot.activeWorkers) &&
          rawBot.activeWorkers.some(
            (worker) =>
              isRecord(worker) &&
              (checkSeries(worker.rounds) ||
                (isRecord(worker.usage) && checkSeries(worker.usage.rounds)))
          )
        )
      })) ||
    (Array.isArray(root.items) &&
      root.items.some(
        (item) => isRecord(item) && item.principalRoundsFromBotId !== undefined
      ))
  const bots: Record<string, unknown>[] = []
  const rawBots: unknown[] = []
  if (Array.isArray(root.bots)) {
    for (const rawBot of root.bots) {
      if (!isRecord(rawBot)) {
        rawBots.push(rawBot)
        continue
      }
      const bot: Record<string, unknown> = { ...rawBot }
      const assetEntry = assetEntryFor(bot, assets)
      const assetAvatar = assetAvatarFor(bot, assets, assetEntry)
      if (assetAvatar) {
        bot.avatar = assetAvatar
      } else if (!isAvatarSource(bot.avatar) && hasCompactMarkers) {
        bot.avatar = { kind: 'fallback', src: null }
      }
      if (assetEntry) {
        for (const field of [
          'roleLabel',
          'fullRoleLabel',
          'folder',
          'hostLabel',
          'hostDetail',
          'hostEnvironment'
        ] as const) {
          const current = bot[field]
          if (typeof current === 'string' && current.trim()) continue
          const value = assetEntry[field]
          if (typeof value === 'string' && value.trim()) bot[field] = value
        }
      }
      if (
        bot.telemetryChatSameAsLatest === true ||
        bot.telemetryChatSameAsLatest === 1 ||
        bot.telemetryChatSameAsLatest === 'true'
      ) {
        if (bot.telemetryChat == null && isRecord(bot.latestChat)) {
          bot.telemetryChat = bot.latestChat
        }
        delete bot.telemetryChatSameAsLatest
      }
      if (bot.chatRounds !== undefined) {
        bot.chatRounds = rehydrateRoundSeries(bot.chatRounds)
      }
      if (isRecord(bot.recentNonHomeChat)) {
        const recent: Record<string, unknown> = { ...bot.recentNonHomeChat }
        if (recent.rounds !== undefined) {
          recent.rounds = rehydrateRoundSeries(recent.rounds)
        }
        bot.recentNonHomeChat = recent
      }
      if (Array.isArray(bot.activeNonHomeChats)) {
        bot.activeNonHomeChats = bot.activeNonHomeChats.map((rawChat) => {
          if (!isRecord(rawChat)) return rawChat
          const activeChat: Record<string, unknown> = { ...rawChat }
          if (activeChat.rounds !== undefined) {
            activeChat.rounds = rehydrateRoundSeries(activeChat.rounds)
          }
          return activeChat
        })
      }
      if (Array.isArray(bot.activeWorkers)) {
        bot.activeWorkers = bot.activeWorkers.map((rawWorker) => {
          if (!isRecord(rawWorker)) return rawWorker
          const worker: Record<string, unknown> = { ...rawWorker }
          if (worker.fullPrompt == null && typeof worker.prompt === 'string') {
            worker.fullPrompt = worker.prompt
          }
          if (worker.fullTitle == null && typeof worker.title === 'string') {
            worker.fullTitle = worker.title
          }
          if (worker.rounds !== undefined) {
            worker.rounds = rehydrateRoundSeries(worker.rounds)
          }
          if (isRecord(worker.usage)) {
            const usage: Record<string, unknown> = { ...worker.usage }
            if (usage.rounds !== undefined) {
              usage.rounds = rehydrateRoundSeries(usage.rounds)
            }
            worker.usage = usage
          }
          return worker
        })
      }
      bots.push(bot)
      rawBots.push(bot)
    }
    root.bots = rawBots as unknown as BotNode[]
  }

  if (hasSessionBotsInput(root.sessionBots, assets)) {
    const result: Record<string, BotSessionRef> = {}
    if (assets && assets.sessionBots !== undefined) {
      collectSessionBotEntries(assets.sessionBots, result, bots)
    }
    if (root.sessionBots !== undefined) {
      collectSessionBotEntries(root.sessionBots, result, bots)
    }
    root.sessionBots = result
  } else if (!isRecord(root.sessionBots)) {
    root.sessionBots = {}
  }

  if (Array.isArray(root.items)) {
    root.items = root.items.map((item) => rehydrateItem(item, bots))
  }
  return root as unknown as TelemetrySnapshot
}
