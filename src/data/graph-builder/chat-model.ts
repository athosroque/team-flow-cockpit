// Helpers base (texto/tempo), modelos/efforts, chats de bot, sessões e sinais de atividade.
// Extraídos de `graph-builder.ts` sem mudança funcional; não importam outros submódulos.

import { agentEngine, canonicalAgentKey, modelLabelFor, modelSourceForLaunch } from '../bot-fs-reader'
import { compactModelLabel, formatBrasiliaDateTime, isValidTimestampMs } from '../view-helpers'
import { extractOrcaSessionIds, normalizeOrcaSessionId } from '../orca-session'
import { chatHasLocalTelemetryFor, chatRoundsFor, chatSessionLastTurnAtMs, chatTelemetryAvailableFor, chatTelemetryLastAtMs, chatTokensFor, sessionTaskChecklistFor } from '../usage-enrich'
import { hasTokenUsage } from '../usage-format'
import type { ActivityFeedEvent, BotChatRef, BuildInput, LocalUsageSnapshot, HostKind, RawBotChat, RecentNonHomeChat, TaskFlowItem, TokenRoundSeries, TokenUsageSummary, WorkerExecution } from '../../types'

/** Teto individual de textos "full*"/prompts/notes no builder (antes do budget global por push). */
export const MAX_FULL_FIELD_CHARS = 4_000

export function clampText(value: string, max = MAX_FULL_FIELD_CHARS): string {
  if (!Number.isFinite(max)) return value
  if (max <= 0) return ''
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(0, max - 1))}…`
}

export function validTimestamp(value: number | null | undefined): number | undefined {
  return isValidTimestampMs(value) ? value : undefined
}

interface BotDataIdentity {
  id?: string
  name: string
  hostKind?: HostKind
}

/** Chaves aceitas para dados por bot: `bot.id`, `${scope}:${name}` e nome legado. */
function botDataKeys(bot: BotDataIdentity): string[] {
  const keys: string[] = []
  if (bot.id) keys.push(bot.id)
  const scope = bot.hostKind === 'local' ? 'local' : bot.hostKind === 'ssh' ? 'remote' : undefined
  if (scope && bot.name) keys.push(`${scope}:${bot.name}`)
  if (bot.name) keys.push(bot.name)
  return keys
}

export function lookupBotData<T>(
  map: Record<string, T> | undefined,
  bot: BotDataIdentity
): T | undefined {
  if (!map) return undefined
  for (const key of botDataKeys(bot)) {
    if (Object.prototype.hasOwnProperty.call(map, key)) return map[key]
  }
  return undefined
}

export function cleanText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return text ? text : undefined
}

/** Valor de `model` do CLI normalizado; `null` para ausente/vazio/não-string. */
export function cleanModelValue(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

export interface LiveSessionModel {
  model?: string
  effort?: string
  effortSource?: string
  agent?: string
}

function storeSessionModelEntry(
  map: Map<string, LiveSessionModel>,
  key: string,
  info: LiveSessionModel
): void {
  const existing = map.get(key)
  if (!existing) {
    map.set(key, { ...info })
    return
  }
  const merged: LiveSessionModel = { ...existing }
  if (!merged.model && info.model) merged.model = info.model
  if (!merged.effort && info.effort) merged.effort = info.effort
  if (
    !merged.effortSource &&
    info.effortSource &&
    (!info.effort || info.effort === merged.effort)
  ) {
    merged.effortSource = info.effortSource
  }
  if (!merged.agent && info.agent) merged.agent = info.agent
  map.set(key, merged)
}

/** Mapa `orcaSessionId/chatId -> modelo/esforço` a partir de `orcaAgents` e `botChats` do CLI. */
export function buildSessionModelMap(input: BuildInput): Map<string, LiveSessionModel> {
  const map = new Map<string, LiveSessionModel>()
  for (const agent of input.orcaAgents ?? []) {
    if (!agent || typeof agent !== 'object') continue
    const model = cleanModelValue(agent.model)
    const effort = cleanModelValue(agent.effort)
    if (!model && !effort) continue
    const effortSource = cleanModelValue(agent.effortSource)
    const agentName = cleanModelValue(agent.agent)
    const info: LiveSessionModel = {
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {}),
      ...(effortSource ? { effortSource } : {}),
      ...(agentName ? { agent: agentName } : {})
    }
    for (const id of sessionIdsFromFields(agent as unknown as Record<string, unknown>)) {
      storeSessionModelEntry(map, id.toLowerCase(), info)
    }
  }
  for (const chats of Object.values(input.botChats ?? {})) {
    for (const chat of chats ?? []) {
      if (!chat || typeof chat !== 'object') continue
      const model = cleanModelValue(chat.model)
      const effort = cleanModelValue(chat.effort)
      if (!model && !effort) continue
      const effortSource = cleanModelValue(chat.effortSource)
      const provider = cleanModelValue(chat.provider)
      const info: LiveSessionModel = {
        ...(model ? { model } : {}),
        ...(effort ? { effort } : {}),
        ...(effortSource ? { effortSource } : {}),
        ...(provider ? { agent: provider } : {})
      }
      for (const id of sessionIdsFromChat(chat)) {
        storeSessionModelEntry(map, id.toLowerCase(), info)
      }
    }
  }
  return map
}

export function sessionModelSourceFromMap(
  map: ReadonlyMap<string, LiveSessionModel>,
  sessionIds: readonly string[],
  engineHint: string | null | undefined
): string | null {
  for (const id of sessionIds) {
    const entry = map.get(id.toLowerCase())
    if (!entry?.model) continue
    const source = modelSourceForLaunch(entry.agent ?? engineHint, entry.model)
    if (source) return source
  }
  return null
}

export interface LiveSessionEffort {
  effort: string | null
  effortSource: string | null
}

export function sessionEffortInfoFromMap(
  map: ReadonlyMap<string, LiveSessionModel>,
  sessionIds: readonly string[]
): LiveSessionEffort {
  for (const id of sessionIds) {
    const entry = map.get(id.toLowerCase())
    if (!entry?.effort) continue
    return { effort: entry.effort, effortSource: entry.effortSource ?? null }
  }
  return { effort: null, effortSource: null }
}

export function effortFromChat(chat: RawBotChat | undefined): string | null {
  return cleanModelValue(chat?.effort)
}

export function effortSourceFromChat(chat: RawBotChat | undefined): string | null {
  return cleanModelValue(chat?.effortSource)
}

export function modelSourceFromChat(
  chat: RawBotChat | undefined,
  agent: string | null | undefined,
  provider?: string | null
): string | null {
  const model = cleanModelValue(chat?.model)
  if (!model) return null
  return modelSourceForLaunch(provider ?? agent, model)
}

export function chatScopeLabelFor(chat: RawBotChat | undefined): string {
  if (!chat) return 'Home'
  if (chat.home === true) return 'Home'
  const title = cleanText(chat.title)
  return title || 'Chat'
}

/** `true` quando o registro do chat é a Home do bot (`home: true` ou título Home legado). */
export function chatRecordIsHome(chat: RawBotChat | undefined): boolean {
  if (!chat) return false
  if (chat.home === true) return true
  if (chat.home === false) return false
  const title = (chat.title ?? '').trim().toLowerCase()
  return title === 'home' || title === 'home chat'
}

export function findModelContextLimit(
  limits: Record<string, number> | undefined,
  source: string | null | undefined,
  modelLabel: string
): number | undefined {
  if (!limits) return undefined
  if (source && typeof limits[source] === 'number' && Number.isFinite(limits[source])) {
    return limits[source]
  }
  const compact = compactModelLabel(modelLabel)
  if (compact && typeof limits[compact] === 'number' && Number.isFinite(limits[compact])) {
    return limits[compact]
  }
  return undefined
}

function latestChatByActivity(chats: readonly RawBotChat[]): RawBotChat | undefined {
  if (chats.length === 0) return undefined
  return chats.reduce((latest, chat) =>
    (chat.lastActivityAt ?? 0) >= (latest.lastActivityAt ?? 0) ? chat : latest
  )
}

/** Chat do bot que define o modelo do card: Home (aberto ou fechado salvo) ou o aberto mais recente. */
export function modelChatForBot(chats: readonly RawBotChat[]): RawBotChat | undefined {
  if (chats.length === 0) return undefined
  const open = chats.filter((chat) => !chat.closed)
  const openHome = open.filter((chat) => chat.home === true)
  if (openHome.length > 0) return latestChatByActivity(openHome)
  const home = chats.filter((chat) => chat.home === true)
  if (home.length > 0) return latestChatByActivity(home)
  return latestChatByActivity(open.length > 0 ? open : chats)
}

const KNOWN_PROVIDER_KEYS = new Set([
  'antigravity',
  'opencode',
  'claude',
  'codex',
  'copilot',
  'cursor',
  'dsh',
  'muse',
  'zcode',
  'gemini'
])

function providerLikeKey(value: string | null | undefined): string {
  const raw = cleanModelValue(value)
  if (!raw) return ''
  const engine = agentEngine(raw)
  if (engine === 'antigravity' || engine === 'opencode') return engine
  const canonical = canonicalAgentKey(raw)
  if (!canonical) return ''
  // Modelos sem prefixo reconhecível (ex.: `glm-5.3`) não são provider: deixam o fallback do bot agir.
  if (!raw.includes('/') && !KNOWN_PROVIDER_KEYS.has(canonical)) return ''
  return knownProviderKey(canonical)
}

function knownProviderKey(canonical: string): string {
  const clean = canonical.trim().toLowerCase()
  if (clean === 'gemini') return 'antigravity'
  return clean
}

function botConfiguredProviderKey(agent: string | null | undefined): string {
  const raw = cleanModelValue(agent)
  if (!raw) return ''
  const engine = agentEngine(raw)
  if (engine === 'antigravity' || engine === 'opencode') return engine
  return knownProviderKey(canonicalAgentKey(raw))
}

function chatProviderKey(chat: RawBotChat, botAgent: string | null | undefined): string {
  return (
    providerLikeKey(chat.provider) ||
    providerLikeKey(chat.model) ||
    botConfiguredProviderKey(botAgent)
  )
}

/** `true` quando o chat pertence ao mesmo provider/engine oficial do bot configurado. */
export function chatMatchesBotProvider(
  chat: RawBotChat,
  botAgent: string | null | undefined
): boolean {
  const botKey = botConfiguredProviderKey(botAgent)
  if (!botKey) return true
  const chatKey = chatProviderKey(chat, botAgent)
  return !chatKey || chatKey === botKey
}

/**
 * Chat que define provider/model/effort do header respeitando o agent oficial do bot:
 * uma Home legada de outro provider (ex.: `opencode` num bot `antigravity`) nunca
 * sobrescreve o ícone/modelo; escolhe a Home compatível ou a sessão mais recente do mesmo provider.
 */
export function modelChatForBotProvider(
  chats: readonly RawBotChat[],
  botAgent: string | null | undefined
): RawBotChat | undefined {
  const compatible = chats.filter((chat) => chatMatchesBotProvider(chat, botAgent))
  return modelChatForBot(compatible)
}

export function chatSessionIdOf(chat: RawBotChat | undefined): string | undefined {
  if (!chat) return undefined
  const id = cleanText(chat.id)
  if (id) return id
  return normalizeOrcaSessionId(chat.orcaSessionId)
}

/** Atividade real do chat: máximo entre `lastActivityAt`, último turno e última rodada local. */
function chatActivityAtMs(
  chat: RawBotChat,
  localUsage: LocalUsageSnapshot | undefined
): number | undefined {
  const sessionId = chatSessionIdOf(chat)
  return latestTimestamp(
    validTimestamp(chat.lastActivityAt),
    sessionId ? chatSessionLastTurnAtMs(localUsage, sessionId) : undefined,
    sessionId ? chatTelemetryLastAtMs(localUsage, sessionId) : undefined
  )
}

interface BotChatSignal {
  chat: RawBotChat
  sessionId: string
  title?: string
  isHome: boolean
  activityAtMs?: number
  hasLocalTelemetry?: boolean
}

export interface BotChatSelection {
  telemetryChat?: BotChatRef
  latestChat?: BotChatRef
  recentNonHomeChat?: RecentNonHomeChat
  /** Todos os chats não-Home ativos/com workers vinculados (até 6, ordenados por atividade). */
  activeNonHomeChats?: RecentNonHomeChat[]
  hasLocalTelemetry?: boolean
  latestChatActivityAtMs?: number
  chatScopeLabel?: string
  chatTokens?: TokenUsageSummary
  chatRounds?: TokenRoundSeries
  chatUsageId?: string
  chatTelemetryAvailable?: boolean
  chatLastActivityAtMs?: number
}

function botChatSignals(
  chats: readonly RawBotChat[],
  localUsage: LocalUsageSnapshot | undefined,
  telemetryChecked: boolean
): BotChatSignal[] {
  const signals: BotChatSignal[] = []
  for (const chat of chats) {
    if (!chat || typeof chat !== 'object') continue
    const sessionId = chatSessionIdOf(chat)
    if (!sessionId) continue
    const title = cleanText(chat.title)
    const activityAtMs = chatActivityAtMs(chat, localUsage)
    const hasLocalTelemetry = telemetryChecked
      ? chatHasLocalTelemetryFor(localUsage, sessionId)
      : undefined
    signals.push({
      chat,
      sessionId,
      ...(title ? { title } : {}),
      isHome: chatRecordIsHome(chat),
      ...(activityAtMs !== undefined ? { activityAtMs } : {}),
      ...(hasLocalTelemetry !== undefined ? { hasLocalTelemetry } : {})
    })
  }
  return signals
}

function botChatRefFor(
  signal: BotChatSignal,
  hasLocalTelemetry: boolean | undefined = signal.hasLocalTelemetry
): BotChatRef {
  return {
    sessionId: signal.sessionId,
    ...(signal.title ? { title: short(signal.title, 200) } : {}),
    isHome: signal.isHome,
    ...(signal.activityAtMs !== undefined
      ? {
          lastActivityAtMs: signal.activityAtMs,
          lastActivityAt: formatBrasiliaDateTime(signal.activityAtMs)
        }
      : {}),
    ...(hasLocalTelemetry !== undefined ? { hasLocalTelemetry } : {})
  }
}

function latestChatSignal(signals: readonly BotChatSignal[]): BotChatSignal | undefined {
  let latest: BotChatSignal | undefined
  for (const signal of signals) {
    if (signal.activityAtMs === undefined) continue
    if (!latest || (latest.activityAtMs ?? -1) < signal.activityAtMs) latest = signal
  }
  return latest ?? signals[0]
}

function cleanRoundSeries(
  clearedAtMs?: number,
  contextBoundary = false
): TokenRoundSeries {
  return {
    rounds: [],
    total: 0,
    medianContext: 0,
    peakContext: 0,
    peakRound: 0,
    lastContext: 0,
    missCount: 0,
    clean: true,
    ...(contextBoundary || clearedAtMs !== undefined ? { contextBoundary: true } : {}),
    ...(clearedAtMs !== undefined ? { clearedAtMs } : {})
  }
}

export function roundSeriesSummary(series: TokenRoundSeries): TokenRoundSeries {
  return { ...series, rounds: [] }
}

interface ChatTelemetrySnapshot {
  tokens?: TokenUsageSummary
  rounds?: TokenRoundSeries
  available?: boolean
  tokensUsed: boolean
  hasRoundsData: boolean
  clean: boolean
}

function chatTelemetrySnapshotFor(
  localUsage: LocalUsageSnapshot | undefined,
  signal: BotChatSignal
): ChatTelemetrySnapshot {
  const tokens = chatTokensFor(localUsage, signal.sessionId)
  const rounds = chatRoundsFor(localUsage, signal.sessionId)
  const available = chatTelemetryAvailableFor(localUsage, signal.sessionId)
  const tokensUsed = hasTokenUsage(tokens)
  const hasRoundsData = Boolean(
    rounds &&
      ((Number.isFinite(rounds.total) && rounds.total > 0) ||
        (Array.isArray(rounds.rounds) && rounds.rounds.length > 0))
  )
  return {
    ...(tokens ? { tokens } : {}),
    ...(rounds ? { rounds } : {}),
    ...(available !== undefined ? { available } : {}),
    tokensUsed,
    hasRoundsData,
    clean: rounds?.clean === true
  }
}

interface SelectBotChatsOptions {
  telemetryChecked: boolean
  fallbackChat?: RawBotChat
  botAgent?: string
  modelContextLimits?: Record<string, number>
  activeChatIds?: ReadonlySet<string>
  runningChatIds?: ReadonlySet<string>
  /** Ids normalizados (lowercase) de chats/sessões que têm workers filhos em `bot.activeWorkers`. */
  workerCreatorChatIds?: ReadonlySet<string>
  workspaceIdBySessionId?: ReadonlyMap<string, string>
  hostId?: string
}

function chatModelDetailsFor(
  signal: BotChatSignal,
  localUsage: LocalUsageSnapshot | undefined,
  options: Pick<SelectBotChatsOptions, 'botAgent' | 'modelContextLimits'>
): { modelLabel?: string; contextLimit?: number } {
  const key = signal.sessionId.toLowerCase()
  const sessionModel = localUsage?.sessionModels?.[key]
  const provider =
    cleanModelValue(signal.chat.provider) ??
    cleanModelValue(sessionModel?.provider) ??
    cleanModelValue(options.botAgent)
  const rawModel =
    cleanModelValue(signal.chat.model) ?? cleanModelValue(sessionModel?.model)
  const source = rawModel ? modelSourceForLaunch(provider, rawModel) : null
  const fallbackAgent = provider ?? options.botAgent
  const modelLabel = source
    ? modelLabelFor(source)
    : fallbackAgent
      ? modelLabelFor(fallbackAgent)
      : undefined
  const contextLimit = findModelContextLimit(
    options.modelContextLimits,
    source,
    modelLabel ?? ''
  )
  return {
    ...(modelLabel ? { modelLabel } : {}),
    ...(contextLimit !== undefined ? { contextLimit } : {})
  }
}

interface NonHomeChatCandidate {
  signal: BotChatSignal
  telemetry: ChatTelemetrySnapshot
  hasTelemetry: boolean
  isActive: boolean
  isRunning: boolean
  roundsCount: number
  hasLinkedWorkers: boolean
}

/** Teto de chats não-Home ativos/vinculados por bot no snapshot (payload controlado). */
export const MAX_ACTIVE_NON_HOME_CHATS = 6

function nonHomeChatCandidateFor(
  signal: BotChatSignal,
  localUsage: LocalUsageSnapshot | undefined,
  options: SelectBotChatsOptions
): NonHomeChatCandidate {
  const telemetry = chatTelemetrySnapshotFor(localUsage, signal)
  const hasTelemetry =
    telemetry.tokensUsed || telemetry.hasRoundsData || telemetry.available === true
  const key = signal.sessionId.toLowerCase()
  const isActive =
    signal.chat.closed !== true &&
    ((options.activeChatIds?.has(key) ?? false) || signal.activityAtMs !== undefined)
  const isRunning = options.runningChatIds?.has(key) ?? false
  const hasLinkedWorkers = options.workerCreatorChatIds?.has(key) ?? false
  const roundsCount = telemetry.rounds
    ? Number.isFinite(telemetry.rounds.total) && telemetry.rounds.total > 0
      ? telemetry.rounds.total
      : telemetry.rounds.rounds.length
    : 0
  return { signal, telemetry, hasTelemetry, isActive, isRunning, roundsCount, hasLinkedWorkers }
}

function recentNonHomeChatFromCandidate(
  chosen: NonHomeChatCandidate,
  localUsage: LocalUsageSnapshot | undefined,
  options: SelectBotChatsOptions
): RecentNonHomeChat {
  const { signal, telemetry, isActive, isRunning, roundsCount } = chosen
  const modelDetails = chatModelDetailsFor(signal, localUsage, options)
  const rawContext = telemetry.rounds?.lastContext
  const contextTokens =
    typeof rawContext === 'number' && Number.isFinite(rawContext) && rawContext >= 0
      ? rawContext
      : undefined
  const contextLimit = modelDetails.contextLimit
  const contextPct =
    contextTokens !== undefined && contextLimit !== undefined && contextLimit > 0
      ? (contextTokens / contextLimit) * 100
      : undefined
  const workspaceId = options.workspaceIdBySessionId?.get(signal.sessionId.toLowerCase())
  const tasks = sessionTaskChecklistFor(localUsage, signal.sessionId)
  return {
    sessionId: signal.sessionId,
    chatId: signal.sessionId,
    ...(signal.title ? { title: short(signal.title, 200) } : {}),
    ...(workspaceId ? { workspaceId } : {}),
    ...(options.hostId ? { hostId: options.hostId } : {}),
    ...(contextTokens !== undefined ? { contextTokens } : {}),
    ...(contextLimit !== undefined ? { contextLimit } : {}),
    ...(contextPct !== undefined ? { contextPct } : {}),
    roundsCount,
    ...(telemetry.tokens && telemetry.tokensUsed ? { tokens: telemetry.tokens } : {}),
    ...(telemetry.rounds ? { rounds: roundSeriesSummary(telemetry.rounds) } : {}),
    ...(signal.activityAtMs !== undefined
      ? {
          activityAtMs: signal.activityAtMs,
          lastActivityAtMs: signal.activityAtMs,
          activityAt: formatBrasiliaDateTime(signal.activityAtMs)
        }
      : {}),
    isActive,
    isRunning,
    status: isActive ? 'active' : 'recent',
    ...(modelDetails.modelLabel ? { modelLabel: modelDetails.modelLabel } : {}),
    ...(tasks ? { tasks } : {})
  }
}

function pickRecentNonHomeChat(
  signals: readonly BotChatSignal[],
  localUsage: LocalUsageSnapshot | undefined,
  options: SelectBotChatsOptions
): RecentNonHomeChat | undefined {
  const candidates: NonHomeChatCandidate[] = []
  for (const signal of signals) {
    if (signal.isHome) continue
    const candidate = nonHomeChatCandidateFor(signal, localUsage, options)
    if (!candidate.hasTelemetry && !candidate.isActive && !candidate.isRunning) continue
    candidates.push(candidate)
  }
  if (candidates.length === 0) return undefined
  candidates.sort((a, b) => {
    if (a.hasTelemetry !== b.hasTelemetry) return a.hasTelemetry ? -1 : 1
    const activity = (b.signal.activityAtMs ?? -1) - (a.signal.activityAtMs ?? -1)
    if (activity !== 0) return activity
    if (a.roundsCount !== b.roundsCount) return b.roundsCount - a.roundsCount
    return a.signal.sessionId.localeCompare(b.signal.sessionId)
  })
  return recentNonHomeChatFromCandidate(candidates[0], localUsage, options)
}

/**
 * Todos os chats não-Home elegíveis: rodando (`isRunning`), com workers filhos vinculados
 * (`workerCreatorChatIds`, mesmo idle aguardando workers) ou o principal recente ainda ativo.
 * Deduplica por `sessionId` (lowercase), ordena ativos/vinculados primeiro e por atividade
 * mais recente, e limita a `MAX_ACTIVE_NON_HOME_CHATS` entradas com `rounds` já resumidas.
 */
function pickActiveNonHomeChats(
  signals: readonly BotChatSignal[],
  localUsage: LocalUsageSnapshot | undefined,
  options: SelectBotChatsOptions,
  principal?: RecentNonHomeChat
): RecentNonHomeChat[] {
  const principalKey = (principal?.sessionId ?? '').trim().toLowerCase()
  const candidates: NonHomeChatCandidate[] = []
  const seen = new Set<string>()
  for (const signal of signals) {
    if (signal.isHome) continue
    const key = signal.sessionId.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const candidate = nonHomeChatCandidateFor(signal, localUsage, options)
    const isPrincipal = Boolean(principalKey && key === principalKey)
    const eligible =
      candidate.isRunning ||
      candidate.hasLinkedWorkers ||
      (isPrincipal && candidate.signal.chat.closed !== true)
    if (!eligible) continue
    candidates.push(candidate)
  }
  if (candidates.length === 0) return []
  candidates.sort((a, b) => {
    const aLive = a.isRunning || a.hasLinkedWorkers ? 0 : 1
    const bLive = b.isRunning || b.hasLinkedWorkers ? 0 : 1
    if (aLive !== bLive) return aLive - bLive
    const activity = (b.signal.activityAtMs ?? -1) - (a.signal.activityAtMs ?? -1)
    if (activity !== 0) return activity
    if (a.hasTelemetry !== b.hasTelemetry) return a.hasTelemetry ? -1 : 1
    if (a.roundsCount !== b.roundsCount) return b.roundsCount - a.roundsCount
    return a.signal.sessionId.localeCompare(b.signal.sessionId)
  })
  return candidates
    .slice(0, MAX_ACTIVE_NON_HOME_CHATS)
    .map((chosen) => recentNonHomeChatFromCandidate(chosen, localUsage, options))
}

/**
 * Seleciona o chat de telemetria/gráfico: quando o bot tem Home, ancora exclusivamente
 * nela (pós-`/clear` ou virgem = Home limpa `0%`/0 rodadas, sem fallback para `--chat new`).
 * Sem Home, usa o mais recente com telemetria local válida ou o chat de modelo/Home.
 * Chats `--chat new` elegíveis ficam expostos separadamente em `recentNonHomeChat`.
 */
export function selectBotChats(
  chats: readonly RawBotChat[],
  localUsage: LocalUsageSnapshot | undefined,
  options: SelectBotChatsOptions
): BotChatSelection {
  const signals = botChatSignals(chats, localUsage, options.telemetryChecked)
  if (signals.length === 0) return {}
  const fallbackId = chatSessionIdOf(options.fallbackChat)
  const fallbackSignal =
    (fallbackId
      ? signals.find(
          (signal) => signal.sessionId.toLowerCase() === fallbackId.toLowerCase()
        )
      : undefined) ?? signals[0]
  const latest = latestChatSignal(signals)
  const latestChatActivityAtMs = signals.reduce<number | undefined>((max, signal) => {
    if (signal.activityAtMs === undefined) return max
    return max === undefined || signal.activityAtMs > max ? signal.activityAtMs : max
  }, undefined)
  const homeSignals = signals.filter((signal) => signal.isHome)
  const homeSignal = homeSignals.length > 0 ? latestChatSignal(homeSignals) : undefined
  if (!options.telemetryChecked) {
    const selected = homeSignal ?? fallbackSignal
    const activeNonHomeChats = pickActiveNonHomeChats(signals, localUsage, options)
    return {
      ...(latest ? { latestChat: botChatRefFor(latest) } : {}),
      ...(selected ? { telemetryChat: botChatRefFor(selected) } : {}),
      ...(latestChatActivityAtMs !== undefined ? { latestChatActivityAtMs } : {}),
      ...(activeNonHomeChats.length > 0 ? { activeNonHomeChats } : {})
    }
  }
  let selected: BotChatSignal | undefined = homeSignal
  if (!selected) {
    let telemetrySignal: BotChatSignal | undefined
    for (const signal of signals) {
      if (signal.hasLocalTelemetry !== true) continue
      if (!telemetrySignal || (signal.activityAtMs ?? -1) > (telemetrySignal.activityAtMs ?? -1)) {
        telemetrySignal = signal
      }
    }
    selected = telemetrySignal ?? fallbackSignal
  }
  const telemetry = chatTelemetrySnapshotFor(localUsage, selected)
  const explicitUnavailable = telemetry.available === false
  const hasRealTelemetry = telemetry.tokensUsed || telemetry.hasRoundsData
  const cleanState =
    telemetry.clean || (selected.isHome && !explicitUnavailable && !hasRealTelemetry)
  const selectedHasLocalTelemetry =
    cleanState || hasRealTelemetry || telemetry.available === true
  const result: BotChatSelection = {
    ...(latest ? { latestChat: botChatRefFor(latest) } : {}),
    telemetryChat: botChatRefFor(selected, selectedHasLocalTelemetry),
    ...(latestChatActivityAtMs !== undefined ? { latestChatActivityAtMs } : {}),
    hasLocalTelemetry:
      selectedHasLocalTelemetry || signals.some((signal) => signal.hasLocalTelemetry === true),
    chatScopeLabel: chatScopeLabelFor(selected.chat)
  }
  if (selected.activityAtMs !== undefined) result.chatLastActivityAtMs = selected.activityAtMs
  if (cleanState) {
    result.chatRounds =
      telemetry.clean && telemetry.rounds
        ? telemetry.rounds
        : cleanRoundSeries(
            telemetry.rounds?.clearedAtMs,
            telemetry.rounds?.contextBoundary === true
          )
    if (telemetry.available !== undefined) {
      result.chatTelemetryAvailable = telemetry.available
    }
  } else if (hasRealTelemetry) {
    if (telemetry.tokens && telemetry.tokensUsed) {
      result.chatTokens = telemetry.tokens
      result.chatUsageId = selected.sessionId
    }
    if (telemetry.rounds) result.chatRounds = telemetry.rounds
    if (telemetry.available !== undefined) {
      result.chatTelemetryAvailable = telemetry.available
    }
  } else if (telemetry.available !== undefined) {
    result.chatTelemetryAvailable = telemetry.available
  }
  if (homeSignal) {
    const recentNonHome = pickRecentNonHomeChat(signals, localUsage, options)
    if (recentNonHome) result.recentNonHomeChat = recentNonHome
  }
  const activeNonHomeChats = pickActiveNonHomeChats(
    signals,
    localUsage,
    options,
    result.recentNonHomeChat
  )
  if (activeNonHomeChats.length > 0) result.activeNonHomeChats = activeNonHomeChats
  return result
}

function roundSeriesLastAtMs(series: TokenRoundSeries | undefined): number | undefined {
  if (!series) return undefined
  let latest: number | undefined
  for (const round of series.rounds) {
    if (!round || !isValidTimestampMs(round.atMs)) continue
    if (latest === undefined || round.atMs > latest) latest = round.atMs
  }
  return latest
}

/** Maior timestamp real de uma execução ativa (worker PTY, sessão ou dispatch). */
export function workerExecutionActivityAtMs(worker: WorkerExecution): number | undefined {
  const logTimes = (worker.toolLog?.entries ?? []).map((entry) => entry.timestampMs)
  return latestTimestamp(
    worker.lastOutputAtMs,
    worker.stateStartedAtMs,
    worker.startedAtMs,
    worker.usage?.dispatchedAtMs,
    worker.usage?.completedAtMs,
    roundSeriesLastAtMs(worker.rounds),
    roundSeriesLastAtMs(worker.usage?.rounds),
    ...logTimes
  )
}

/** Maior timestamp real de atividade do item (board, workers, tools, handoffs, principal e feed). */
export function itemLastActivityAtMs(
  item: TaskFlowItem,
  workers: readonly WorkerExecution[],
  localUsage: LocalUsageSnapshot | undefined,
  feed: readonly ActivityFeedEvent[] | undefined
): number | undefined {
  const linkedIds = new Set(
    (item.linkedDispatches ?? [])
      .map((id) => id.trim().toLowerCase())
      .filter(Boolean)
  )
  const linkedWorkers = workers.filter(
    (worker) =>
      linkedIds.has(worker.dispatchId.trim().toLowerCase()) ||
      (worker.itemNumber === item.number && worker.parentBotId === item.ownerBotId)
  )
  const workerTimes = linkedWorkers.map((worker) => workerExecutionActivityAtMs(worker))
  const dispatchUsages = [
    ...Object.values(item.usage?.dispatches ?? {}),
    ...(item.linkedDispatches ?? []).map((id) => localUsage?.dispatches?.[id])
  ]
  const dispatchTimes = dispatchUsages.flatMap((usage) => [
    usage?.dispatchedAtMs,
    usage?.completedAtMs,
    roundSeriesLastAtMs(usage?.rounds)
  ])
  const delegatedTimes = (item.usage?.delegatedSessions ?? []).flatMap((session) => [
    session.createdAtMs,
    roundSeriesLastAtMs(session.rounds)
  ])
  const principalTimes = [
    roundSeriesLastAtMs(item.usage?.principal?.rounds),
    chatSessionLastTurnAtMs(localUsage, item.usage?.principal?.chatId)
  ]
  const ownerKey = item.ownerBotId.trim().toLowerCase()
  const feedTimes = (feed ?? [])
    .filter(
      (event) =>
        event.itemNumber === item.number &&
        (!event.itemOwnerBotId || event.itemOwnerBotId.trim().toLowerCase() === ownerKey)
    )
    .map((event) => event.timestampMs)
  return latestTimestamp(
    item.updatedAtMs,
    ...workerTimes,
    ...dispatchTimes,
    ...delegatedTimes,
    ...principalTimes,
    ...feedTimes
  )
}

/** Maior timestamp real dos dispatches locais ligados ao bot (criador/sessão ou item do bot). */
export function botDispatchesActivityAtMs(
  localUsage: LocalUsageSnapshot | undefined,
  botId: string,
  chatSessionIds: ReadonlySet<string>
): number | undefined {
  if (!localUsage) return undefined
  const botKey = botId.trim().toLowerCase()
  let latest: number | undefined
  for (const dispatch of Object.values(localUsage.dispatches ?? {})) {
    if (!dispatch) continue
    const creator = (dispatch.creatorSessionId ?? '').trim().toLowerCase()
    const itemUid = dispatch.itemUid?.trim()
    const itemOwner = itemUid
      ? (localUsage.itemsByUid?.[itemUid]?.ownerBotId ?? '').trim().toLowerCase()
      : ''
    const belongs = (creator !== '' && chatSessionIds.has(creator)) || (itemOwner !== '' && itemOwner === botKey)
    if (!belongs) continue
    const at = latestTimestamp(dispatch.dispatchedAtMs, dispatch.completedAtMs)
    if (at !== undefined && (latest === undefined || at > latest)) latest = at
  }
  return latest
}

export function short(text: string, max = 240): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!Number.isFinite(max)) return clean
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`
}

export function latestTimestamp(...values: Array<number | null | undefined>): number | undefined {
  let latest: number | undefined
  for (const value of values) {
    if (!isValidTimestampMs(value)) continue
    if (latest == null || value > latest) latest = value
  }
  return latest
}

const SESSION_FIELD_KEY_RE = /(?:session|address|terminal|handle|chat_?id)/i

const SESSION_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isSessionUuid(value: string): boolean {
  return SESSION_UUID_RE.test(value.trim())
}

export function sessionIdsFromFields(record: Record<string, unknown>): string[] {
  const ids: string[] = []
  const add = (value: string | undefined) => {
    if (value && !ids.includes(value)) ids.push(value)
  }
  for (const [key, value] of Object.entries(record)) {
    if (typeof value !== 'string' || !value.trim()) continue
    if (!SESSION_FIELD_KEY_RE.test(key)) continue
    const prefixed = extractOrcaSessionIds(value)
    if (prefixed.length > 0) {
      for (const id of prefixed) add(id)
      continue
    }
    const normalized = normalizeOrcaSessionId(value)
    if (!normalized) continue
    const sessionKey = /session/i.test(key)
    if (sessionKey || isSessionUuid(normalized)) add(normalized)
  }
  return ids
}

export function sessionIdsFromChat(chat: RawBotChat): string[] {
  const ids = sessionIdsFromFields(chat as unknown as Record<string, unknown>)
  const add = (value: string | undefined) => {
    if (value && !ids.includes(value)) ids.push(value)
  }
  if (typeof chat.id === 'string' && chat.id.trim()) {
    const prefixed = extractOrcaSessionIds(chat.id)
    if (prefixed.length > 0) {
      for (const id of prefixed) add(id)
    } else {
      const normalized = normalizeOrcaSessionId(chat.id)
      if (normalized && isSessionUuid(normalized)) add(normalized)
    }
  }
  return ids
}
