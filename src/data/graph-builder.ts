// Funções puras que reconciliam bots, itens e workers num snapshot determinístico.
// Nada aqui toca o sistema de arquivos, o CLI ou o host: é tudo entrada -> saída JSON.
import {
  accentForFolder,
  agentEngine,
  agentIconFor,
  canonicalAgentKey,
  fullRoleLabelFor,
  modelLabelFor,
  modelSourceForLaunch,
  modelStatusFor
} from './bot-fs-reader'
import { applyOverlayToBotRecord, overlayLookup } from './local-overlay'
import {
  classifyWorkerAttention,
  cleanDecorativeTitle,
  compactModelLabel,
  engineLabel,
  formatBrasiliaDateTime,
  formatPrLabel,
  formatUtcTimesToBrasilia,
  hostKindOf,
  humanizeFailureReason,
  inferPrNumber,
  isValidTimestampMs,
  itemCompositeKey,
  extractRawQuestionText,
  normalizeStatusKey,
  prStateLabel,
  questionPreviewText,
  stageLongLabel,
  stageShortLabel,
  stripRedundantItemTitlePrefix,
  summarizeReason,
  translatePrChecks,
  workerDoneReturnDispatchIds,
  workerStateLabel,
  workerTerminalOutcome,
  PR_REF_PATTERN
} from './view-helpers'
import { extractOrcaSessionIds, normalizeOrcaSessionId } from './orca-session'
import {
  classifyEsteiraSignals,
  handoffTargetKindOf,
  type HandoffTargetKind
} from './esteira-classificacao'
import { mergeDispatchLinksWithUsage } from './item-delegations'
import { matchBotByExactToken } from './item-flow'
import { resolvePrChecksDisplay } from './pr-ci-filters'
import { encodeRoundsToTuples } from './snapshot-codec'
import {
  activityFeedFor,
  buildItemUsage,
  chatHasLocalTelemetryFor,
  chatRoundsFor,
  chatSessionLastTurnAtMs,
  chatTelemetryAvailableFor,
  chatTelemetryLastAtMs,
  chatTokensFor,
  cloneTaskChecklist,
  findItemUsageRecord,
  findSessionTaskChecklist,
  publicDispatchUsage,
  sessionTaskChecklistFor,
  workerToolLogFor
} from './usage-enrich'
import { mergeLiveActionIntoToolLog } from './worker-tool-log'
import { decodePng, downscale, encodePng } from './png'
import { hasTokenUsage } from './usage-format'
import { MAX_TASK_CHECKLIST_BLOCK_BYTES } from './session-tasks'
import { normalizeHostEnvironmentName } from './bot-view'
export { MAX_TASK_CHECKLIST_BLOCK_BYTES }
import type {
  ActivityDetailResponse,
  ActivityFeedEvent,
  AgentEngine,
  BotChatRef,
  BotLiveState,
  BotStaticAssetEntry,
  BotStaticAssetsPayload,
  BotMeta,
  BotNode,
  BotFsRecord,
  BotSessionRef,
  BuildInput,
  DelegatedSessionUsage,
  DispatchUsage,
  ExecutionKind,
  FlowEdge,
  FlowStage,
  FlowSummary,
  LocalOverlay,
  LocalUsageSnapshot,
  HostKind,
  ItemDetailsPayload,
  ItemDetailsResponse,
  ItemTimelineNode,
  ModelStatus,
  RawBotChat,
  RawItem,
  RawItemLink,
  RawWorker,
  RawWorktree,
  RawWorktreeAgent,
  RecentNonHomeChat,
  SessionTaskChecklist,
  TaskFlowItem,
  TaskStatus,
  TelemetrySnapshot,
  TokenRoundSeries,
  TokenUsageSummary,
  WorkerChild,
  WorkerExecution,
  WorkerShowInfo,
  WorkerState
} from '../types'

// Fonte única dos helpers puros de apresentação: ficam em `view-helpers` (browser-safe) e são
// reexportados aqui para não quebrar consumidores Node existentes (worker, testes, painéis).
export {
  ATTENTION_LABEL,
  ageBand,
  classifyWorkerAttention,
  cleanDecorativeTitle,
  engineLabel,
  formatAgeCompact,
  formatBrasiliaDateTime,
  formatPrLabel,
  formatUtcTimesToBrasilia,
  hostKindOf,
  hostLabelOf,
  humanizeFailureReason,
  isRedundantNextStep,
  itemCompositeKey,
  isStaleOutput,
  isValidTimestampMs,
  lastWorkspaceWorkerIndices,
  normalizeComparableText,
  normalizeStatusKey,
  planTimelineRows,
  questionPreviewText,
  extractRawQuestionText,
  prLabelForItem,
  prStateLabel,
  prStateTone,
  stageLongLabel,
  stageShortLabel,
  summarizeReason,
  taskStatusLabel,
  taskStatusPillLabel,
  translatePrChecks,
  workerStateLabel,
  workerStateTone
} from './view-helpers'
import { splitReturnSubjectBody } from './pedido-text'
export type {
  PrLabelInput,
  TimelineCollapsedRun,
  TimelinePlanRow,
  WorkerAttention,
  WorkerAttentionSignal
} from './view-helpers'

/** Teto individual de textos "full*"/prompts/notes no builder (antes do budget global por push). */
export const MAX_FULL_FIELD_CHARS = 4_000

function clampText(value: string, max = MAX_FULL_FIELD_CHARS): string {
  if (!Number.isFinite(max)) return value
  if (max <= 0) return ''
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(0, max - 1))}…`
}

function validTimestamp(value: number | null | undefined): number | undefined {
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

function lookupBotData<T>(
  map: Record<string, T> | undefined,
  bot: BotDataIdentity
): T | undefined {
  if (!map) return undefined
  for (const key of botDataKeys(bot)) {
    if (Object.prototype.hasOwnProperty.call(map, key)) return map[key]
  }
  return undefined
}

export interface ItemContext {
  now: number
  showDoneHours: number
  activeDispatches: ReadonlySet<string>
  ownerEngine: AgentEngine
  ownerBotName: string
}

function lastDispatchLink(item: RawItem): RawItemLink | null {
  const links = (item.links ?? []).filter((link) => link.kind === 'dispatch')
  if (links.length === 0) return null
  return links.reduce((latest, link) =>
    (link.settledAt ?? link.startedAt ?? 0) >= (latest.settledAt ?? latest.startedAt ?? 0)
      ? link
      : latest
  )
}

/** Dados normalizados de PR extraídos de `links[]`; nenhum objeto bruto vaza para a UI. */
export interface PrInfo {
  url?: string
  number?: number
  state?: string
  checks?: string
  /** Revisão registrada no PR (`links[].pr.review`), ex.: `approved`. */
  review?: string
  ref?: string
  /** Worktree vinculado ao PR (`links[].pr.worktreeId`), para recuperar o workspace. */
  worktreeId?: string
}

function cleanText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return text ? text : undefined
}

/** Valor de `model` do CLI normalizado; `null` para ausente/vazio/não-string. */
function cleanModelValue(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

interface LiveSessionModel {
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
function buildSessionModelMap(input: BuildInput): Map<string, LiveSessionModel> {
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

function sessionModelSourceFromMap(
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

interface LiveSessionEffort {
  effort: string | null
  effortSource: string | null
}

function sessionEffortInfoFromMap(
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

function effortFromChat(chat: RawBotChat | undefined): string | null {
  return cleanModelValue(chat?.effort)
}

function effortSourceFromChat(chat: RawBotChat | undefined): string | null {
  return cleanModelValue(chat?.effortSource)
}

function modelSourceFromChat(
  chat: RawBotChat | undefined,
  agent: string | null | undefined,
  provider?: string | null
): string | null {
  const model = cleanModelValue(chat?.model)
  if (!model) return null
  return modelSourceForLaunch(provider ?? agent, model)
}

function chatScopeLabelFor(chat: RawBotChat | undefined): string {
  if (!chat) return 'Home'
  if (chat.home === true) return 'Home'
  const title = cleanText(chat.title)
  return title || 'Chat'
}

/** `true` quando o registro do chat é a Home do bot (`home: true` ou título Home legado). */
function chatRecordIsHome(chat: RawBotChat | undefined): boolean {
  if (!chat) return false
  if (chat.home === true) return true
  if (chat.home === false) return false
  const title = (chat.title ?? '').trim().toLowerCase()
  return title === 'home' || title === 'home chat'
}

function findModelContextLimit(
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

function chatSessionIdOf(chat: RawBotChat | undefined): string | undefined {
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

function roundSeriesSummary(series: TokenRoundSeries): TokenRoundSeries {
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

function pickRecentNonHomeChat(
  signals: readonly BotChatSignal[],
  localUsage: LocalUsageSnapshot | undefined,
  options: SelectBotChatsOptions
): RecentNonHomeChat | undefined {
  interface Candidate {
    signal: BotChatSignal
    telemetry: ChatTelemetrySnapshot
    hasTelemetry: boolean
    isActive: boolean
    isRunning: boolean
    roundsCount: number
  }
  const candidates: Candidate[] = []
  for (const signal of signals) {
    if (signal.isHome) continue
    const telemetry = chatTelemetrySnapshotFor(localUsage, signal)
    const hasTelemetry =
      telemetry.tokensUsed || telemetry.hasRoundsData || telemetry.available === true
    const key = signal.sessionId.toLowerCase()
    const isActive =
      signal.chat.closed !== true &&
      ((options.activeChatIds?.has(key) ?? false) || signal.activityAtMs !== undefined)
    const isRunning = options.runningChatIds?.has(key) ?? false
    if (!hasTelemetry && !isActive && !isRunning) continue
    const roundsCount = telemetry.rounds
      ? Number.isFinite(telemetry.rounds.total) && telemetry.rounds.total > 0
        ? telemetry.rounds.total
        : telemetry.rounds.rounds.length
      : 0
    candidates.push({ signal, telemetry, hasTelemetry, isActive, isRunning, roundsCount })
  }
  if (candidates.length === 0) return undefined
  candidates.sort((a, b) => {
    if (a.hasTelemetry !== b.hasTelemetry) return a.hasTelemetry ? -1 : 1
    const activity = (b.signal.activityAtMs ?? -1) - (a.signal.activityAtMs ?? -1)
    if (activity !== 0) return activity
    if (a.roundsCount !== b.roundsCount) return b.roundsCount - a.roundsCount
    return a.signal.sessionId.localeCompare(b.signal.sessionId)
  })
  const chosen = candidates[0]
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
    return {
      ...(latest ? { latestChat: botChatRefFor(latest) } : {}),
      ...(selected ? { telemetryChat: botChatRefFor(selected) } : {}),
      ...(latestChatActivityAtMs !== undefined ? { latestChatActivityAtMs } : {})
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
function workerExecutionActivityAtMs(worker: WorkerExecution): number | undefined {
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
function itemLastActivityAtMs(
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
function botDispatchesActivityAtMs(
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

/** Só aceita URLs `http(s)`; ignora strings cruas e esquemas perigosos (`javascript:`, `file:`, `data:`...). */
function httpUrl(value: unknown): string | undefined {
  const clean = cleanText(value)
  return clean && /^https?:\/\//i.test(clean) ? clean : undefined
}

/** Extrai o texto da pergunta aberta real, aceitando string ou objeto estruturado do Orca. */
function extractQuestionText(question: RawItem['question']): string | undefined {
  return extractRawQuestionText(question)
}

/** `owner/repo#123` vira URL do GitHub; URLs prontas passam direto. */
function prUrlFromRef(ref: string | null | undefined): string | undefined {
  const value = ref?.trim()
  if (!value) return undefined
  if (/^https?:\/\//i.test(value)) return value
  const match = PR_REF_PATTERN.exec(value)
  if (!match) return undefined
  return `https://github.com/${match[1]}/${match[2]}/pull/${match[3]}`
}

/**
 * Extrai o PR de `links[]` aceitando `pr` como URL (`string`), objeto estruturado ou `null`
 * e o fallback legado `kind === 'pr'`. Devolve sempre campos escalares — nunca o objeto bruto
 * que viraria `[object Object]` no painel.
 */
export function extractPrInfo(item: RawItem): PrInfo | undefined {
  for (const link of item.links ?? []) {
    const pr = link.pr
    if (typeof pr === 'string') {
      const url = httpUrl(pr)
      if (!url) continue
      const state = cleanText(link.state)
      const number = inferPrNumber(url)
      return {
        url,
        ...(number != null ? { number } : {}),
        ...(state ? { state } : {})
      }
    }
    if (pr && typeof pr === 'object') {
      const ref = cleanText(pr.ref)
      const url = httpUrl(pr.url) ?? httpUrl(link.url) ?? httpUrl(prUrlFromRef(ref))
      const number = inferPrNumber(pr.number, url, ref)
      const state = cleanText(pr.state) ?? cleanText(link.state)
      const checks = cleanText(pr.checks)
      const review = cleanText(pr.review)
      const worktreeId = cleanText(pr.worktreeId)
      if (!url && number == null && !ref) continue
      return {
        ...(url ? { url } : {}),
        ...(number != null ? { number } : {}),
        ...(state ? { state } : {}),
        ...(checks ? { checks } : {}),
        ...(review ? { review } : {}),
        ...(ref ? { ref } : {}),
        ...(worktreeId ? { worktreeId } : {})
      }
    }
    if (link.kind === 'pr' && (link.ref || link.url)) {
      const ref = cleanText(link.ref)
      const url = httpUrl(link.url) ?? httpUrl(prUrlFromRef(ref))
      const number = inferPrNumber(url, ref)
      const state = cleanText(link.state)
      if (!url && number == null && !ref) continue
      return {
        ...(url ? { url } : {}),
        ...(number != null ? { number } : {}),
        ...(state ? { state } : {}),
        ...(ref ? { ref } : {})
      }
    }
  }
  return undefined
}

/** Estados de falha/interrupção explícitos de um dispatch. */
function isFailureState(state: string): boolean {
  const value = state.trim().toLowerCase()
  return (
    value.includes('fail') ||
    value === 'error' ||
    value === 'stopped' ||
    value === 'evicted' ||
    value === 'eviction' ||
    value === 'abandoned' ||
    value === 'abandon' ||
    value === 'timeout' ||
    value === 'timed_out'
  )
}

/** Estados que indicam sucesso ou atividade sadia (não podem serializar `reason` em falha). */
function isSuccessOrActiveState(state: string): boolean {
  const value = state.trim().toLowerCase()
  return (
    value === 'completed' ||
    value === 'succeeded' ||
    value === 'success' ||
    value === 'done' ||
    value === 'ok' ||
    value === 'working' ||
    value === 'running' ||
    value === 'ready' ||
    value === 'waiting' ||
    value === 'pending' ||
    value === 'in-progress' ||
    value === 'in_progress' ||
    value === 'active' ||
    value === 'permission' ||
    value === 'planned'
  )
}

function isFailed(link: RawItemLink | null): boolean {
  if (!link) return false
  const state = cleanText(link.state) ?? ''
  if (isFailureState(state)) return true
  return Boolean(cleanText(link.reason)) && !isSuccessOrActiveState(state)
}

/** URL de uma issue vinculada ao item (`kind === 'issue'` ou `link.url` fora de PR/dispatch). */
function issueLink(item: RawItem): string | undefined {
  for (const link of item.links ?? []) {
    if (link.kind === 'issue' && (link.url || link.ref)) {
      const url = httpUrl(link.url) ?? httpUrl(link.ref)
      if (url) return url
    }
  }
  for (const link of item.links ?? []) {
    if (link.kind !== 'pr' && link.kind !== 'dispatch') {
      const url = httpUrl(link.url)
      if (url) return url
    }
  }
  return undefined
}

const FLOW_STAGES = new Set<FlowStage>([
  'spec',
  'autor',
  'review-local',
  'auditor',
  'integration',
  'release',
  'human-gate'
])

/** Normaliza uma chave de estágio do overlay local; valores inválidos são ignorados. */
export function normalizeFlowStage(value: string | undefined | null): FlowStage | undefined {
  const clean = (value ?? '').trim().toLowerCase()
  return FLOW_STAGES.has(clean as FlowStage) ? (clean as FlowStage) : undefined
}

export interface DeriveStageSignals {
  /** Nome/id do bot destino do handoff quando difere do dono do item. */
  handoffTargetName?: string | null
  /** Papel do bot destino (quando conhecido) para reconhecer Auditor/Repo-Xeon/Validador. */
  handoffTargetRole?: string | null
  /** Classificação do destino já resolvida pelo coletor, quando houver. */
  handoffTargetKind?: HandoffTargetKind | null
  /** Quantidade de workers ativos agora vinculados ao item (liveness live/estado ativo). */
  activeWorkerCount?: number
  /** `true` quando existe worker ativo do autor/dono rodando no item. */
  activeAuthorWorker?: boolean
  /** Handoff especializado com worker ativo agora (Validador/Repo-Xeon/Auditor). */
  activeHandoffTarget?: HandoffTargetKind | null
  ownerBotId?: string | null
  ownerBotName?: string | null
}

export interface DeriveStageOptions {
  /** Mapa opcional `bot/pasta/nome -> estágio` vindo do overlay local. */
  botStages?: Record<string, string>
  /** Resolve estágio pelo bot informado no item (assignee/owner). */
  botStageLookup?: (candidate: { name?: string | null; botId?: string | null }) => FlowStage | undefined
  /** Sinais reais do snapshot (workers/liveness, PR, handoff) usados na classificação. */
  signals?: DeriveStageSignals
}

/**
 * Estágio determinístico do item: overlay local (fallback explícito) + sinais reais
 * (status, workers ativos, estado/revisão do PR, handoff/assignee). Título, branch e
 * nome de worktree nunca promovem estágio.
 */
export function deriveStage(
  item: RawItem,
  status: TaskStatus,
  options: DeriveStageOptions = {}
): FlowStage {
  const assignee = item.assignee ?? {}
  const owner = item.owner ?? {}
  const signals = options.signals ?? {}
  const ownerBotId = cleanText(signals.ownerBotId) ?? cleanText(owner.botId) ?? ''
  const ownerBotName = cleanText(signals.ownerBotName) ?? cleanText(owner.name) ?? ''
  let overlayStage: FlowStage | undefined
  const overrideCandidates: Array<{ name?: string | null; botId?: string | null }> = [
    { name: assignee.name, botId: assignee.botId },
    { name: owner.name, botId: owner.botId }
  ]
  for (const candidate of overrideCandidates) {
    const direct = normalizeFlowStage(
      overlayLookup(options.botStages, [candidate.name, candidate.botId])
    )
    if (direct) {
      overlayStage = direct
      break
    }
    const resolved = options.botStageLookup?.(candidate)
    if (resolved) {
      overlayStage = resolved
      break
    }
  }
  const assigneeName = cleanText(assignee.name)
  const assigneeId = cleanText(assignee.botId)
  const assigneeIsOwner =
    (assigneeId && ownerBotId && assigneeId.toLowerCase() === ownerBotId.toLowerCase()) ||
    (assigneeName && ownerBotName && assigneeName.toLowerCase() === ownerBotName.toLowerCase())
  const handoffTargetName =
    cleanText(signals.handoffTargetName) ??
    (assigneeIsOwner ? undefined : assigneeName ?? assigneeId)
  const handoffTargetKind =
    signals.handoffTargetKind ??
    (handoffTargetName
      ? handoffTargetKindOf([handoffTargetName, signals.handoffTargetRole])
      : null)
  const pr = extractPrInfo(item)
  const classification = classifyEsteiraSignals({
    status,
    activeWorkerCount: signals.activeWorkerCount ?? 0,
    activeAuthorWorker: signals.activeAuthorWorker === true,
    activeHandoffTarget: signals.activeHandoffTarget ?? null,
    handoffTarget: handoffTargetKind,
    hasAnyPr: Boolean(pr?.url || pr?.number != null || pr?.ref),
    prState: pr?.state ?? null,
    prReview: pr?.review ?? null,
    overlayStage: overlayStage ?? null
  })
  return classification.stage
}

/** Status visual. Ordem: needs-you, waiting, done, e então o estado do dispatch mais recente. */
export function deriveStatus(item: RawItem, ctx: ItemContext): TaskStatus {
  const raw = normalizeStatusKey(item.status ?? 'planned')
  if (raw === 'needs-you') return 'needs-you'
  if (raw === 'waiting') return 'waiting'
  if (raw === 'done' || raw === 'cancelled') return 'done'
  if (raw === 'planned') return 'planned'
  if (raw === 'blocked') return 'blocked'
  if (raw === 'reviewing') return 'reviewing'

  const links = (item.links ?? []).filter((link) => link.kind === 'dispatch')
  const active = links.find((link) => link.ref && ctx.activeDispatches.has(link.ref))
  if (active) return 'in-progress'
  const last = lastDispatchLink(item)
  if (last && isFailed(last)) return 'blocked'
  if (last && ctx.ownerEngine === 'antigravity') return 'reviewing'
  return 'in-progress'
}

const STAGE_BASE: Record<FlowStage, number> = {
  spec: 10,
  autor: 35,
  'review-local': 50,
  auditor: 65,
  integration: 80,
  release: 92,
  'human-gate': 60
}

/** Progresso 0..100 a partir do estágio, ajustado pelo status. Documentado no README. */
export function deriveProgress(stage: FlowStage, status: TaskStatus): number {
  const base = STAGE_BASE[stage] ?? 30
  let value = base
  if (status === 'done') value = 100
  else if (status === 'blocked') value = Math.min(base, 55)
  else if (status === 'reviewing') value = Math.max(base, 70)
  else if (status === 'in-progress') value = Math.min(99, base + 5)
  return Math.max(0, Math.min(100, value))
}

function short(text: string, max = 240): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!Number.isFinite(max)) return clean
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`
}

export interface NextStepContext {
  /** Ferramenta atual do worker/dispatch em execução (ex.: `bash`, `edit`). */
  currentTool?: string
  /** Nome do bot dono do item, para `aguardando revisão do <dono>`. */
  ownerBotName?: string
  /** Dispatches ativos no snapshot, para não sobrepor `wait`/`question` residuais. */
  activeDispatches?: ReadonlySet<string>
}

/** PR real linkado ao item (`url`/`number`/`state`); nunca heurística por título/doneMeans. */
function itemHasPrReference(item: RawItem): boolean {
  const pr = extractPrInfo(item)
  if (!pr) return false
  return Boolean(pr.url || pr.number != null || pr.state)
}

/** Próximo passo explícito em pt-BR, fiel ao estado real do item/worker. */
export function deriveNextStep(
  item: RawItem,
  status: TaskStatus,
  stage: FlowStage,
  lastDispatch?: string,
  maxLength = 240,
  context?: NextStepContext
): string {
  switch (status) {
    case 'needs-you': {
      const question = extractQuestionText(item.question)
      return question
        ? `Aguardando sua decisão: ${short(question, maxLength)}`
        : 'Aguardando sua decisão'
    }
    case 'waiting': {
      const waitText = cleanText(item.wait?.text)
      if (!waitText) return 'Aguardando liberação externa'
      const wait = short(waitText, maxLength)
      return /^aguardando\b/i.test(wait) ? wait : `Aguardando ${wait}`
    }
    case 'blocked':
      return lastDispatch
        ? `Bloqueado: worker ${lastDispatch} falhou — revisar`
        : 'Bloqueado: revisar falha do worker'
    case 'done':
      return 'Concluído'
    case 'reviewing':
      return 'Validando retorno do worker (revisão do bot estratégico)'
    case 'in-progress': {
      const worker = lastDispatch ? `Worker ${lastDispatch} executando` : 'Em execução'
      const tool = (context?.currentTool ?? '').trim()
      const workerWithTool = tool ? `${worker} (${short(tool, 40)})` : worker
      const activeDispatch =
        Boolean(tool) || Boolean(lastDispatch && context?.activeDispatches?.has(lastDispatch))
      if (stage === 'autor' || stage === 'review-local') {
        const waitText = cleanText(item.wait?.text)
        if (waitText && !activeDispatch) {
          const wait = short(waitText, maxLength)
          return /^aguardando\b/i.test(wait) ? wait : `Aguardando ${wait}`
        }
        const question = extractQuestionText(item.question)
        if (question && !activeDispatch) return `Aguardando sua decisão: ${short(question, maxLength)}`
        if (itemHasPrReference(item)) return `${workerWithTool} · abrir PR / aguardar CI`
        const owner = (context?.ownerBotName ?? '').trim()
        if (owner) return `${workerWithTool} · aguardando revisão do ${owner}`
        return workerWithTool
      }
      return workerWithTool
    }
    case 'planned':
    default:
      return 'Na fila — aguardando início'
  }
}

/** Ferramenta atual do dispatch ativo (via worktree do worker), quando conhecida. */
function currentToolForDispatch(input: BuildInput, dispatchId?: string): string | undefined {
  const dispatch = (dispatchId ?? '').trim()
  if (!dispatch) return undefined
  const rawWorker = input.workers.find((worker) => worker.dispatchId === dispatch)
  if (!rawWorker || terminalOutcomeOfRawWorker(rawWorker)) return undefined
  const tree = rawWorker.workspace ? findWorktree(input.worktrees, rawWorker.workspace) : undefined
  const tool = (
    resolveWorktreeAgentForWorker(
      tree?.agents,
      rawWorker,
      false,
      workspaceWorkerCount(input, rawWorker) <= 1
    )?.toolName ?? ''
  ).trim()
  return tool ? short(tool, 40) : undefined
}

const CURRENT_TOOL_MAX_CHARS = 90

function currentToolActionLabel(toolName: string): string {
  const raw = toolName.trim()
  const lower = raw.toLowerCase()
  if (
    lower.includes('terminal') ||
    lower === 'bash' ||
    lower === 'shell' ||
    lower === 'exec_command' ||
    lower === 'run_command' ||
    lower === 'powershell' ||
    lower === 'cmd'
  ) {
    return 'Terminal'
  }
  if (lower.includes('read') || lower.includes('cat') || lower.includes('view')) return 'Read'
  if (
    lower.includes('edit') ||
    lower.includes('write') ||
    lower.includes('replace') ||
    lower.includes('patch')
  ) {
    return 'Edit'
  }
  if (
    lower.includes('search') ||
    lower.includes('grep') ||
    lower.includes('glob') ||
    lower.includes('find')
  ) {
    return 'Search'
  }
  if (lower.includes('web') || lower.includes('fetch') || lower.includes('http')) return 'Web'
  if (
    lower.includes('agent') ||
    lower.includes('task') ||
    lower.includes('dispatch') ||
    lower.includes('subagent')
  ) {
    return 'Subagent'
  }
  return raw || 'Tool'
}

function formatWorkerCurrentTool(
  toolName: string | null | undefined,
  target?: string | null
): string | undefined {
  const rawName = cleanText(toolName)
  if (!rawName) return undefined
  const action = currentToolActionLabel(rawName)
  const cleanTarget = cleanText(target)
  return short(cleanTarget ? `${action} · ${cleanTarget}` : action, CURRENT_TOOL_MAX_CHARS)
}

const REQUEST_PATTERN_SOURCE =
  '(?:pedido|solicitad[oa]|solicita[cç][aã]o|requisi[cç][aã]o|request)\\s+(?:(?:feito|enviado)\\s+)?(?:pelo\\s+|pela\\s+|do\\s+|da\\s+|de\\s+|por\\s+)?'
const DIRECT_REQUEST_PATTERN = /\bpedido\s+direto\b|\brequest\s+direct\b/i

function ownerRequestPattern(ownerName: string): RegExp {
  const escaped = escapeRegExp(ownerName)
  return new RegExp(
    `\\b${REQUEST_PATTERN_SOURCE}${escaped}\\b|\\b${escaped}\\s+(?:pediu|solicitou|requested)\\b`,
    'i'
  )
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function firstKnownName(text: string, names: readonly string[]): string | undefined {
  const lowered = text.toLowerCase()
  let best: { name: string; index: number } | undefined
  for (const name of names) {
    const clean = name.trim()
    if (!clean) continue
    const index = lowered.indexOf(clean.toLowerCase())
    if (index < 0) continue
    if (!best || index < best.index || (index === best.index && clean.length > best.name.length)) {
      best = { name: clean, index }
    }
  }
  return best?.name
}

/** Remove crases, aspas e parênteses/colchetes ao redor de nomes sem alterar o texto original. */
function normalizeOriginText(source: string): string {
  return source.replace(/[`"'“”‘’]/g, ' ').replace(/[()[\]<>]/g, ' ')
}

function earliestNamedMatch(
  normalized: string,
  names: readonly string[],
  relationPattern: (escapedName: string) => string
): string | undefined {
  let best: { name: string; index: number } | undefined
  for (const rawName of names) {
    const clean = rawName.trim()
    if (!clean) continue
    const pattern = new RegExp(relationPattern(escapeRegExp(clean)), 'i')
    const match = pattern.exec(normalized)
    if (!match) continue
    if (!best || match.index < best.index) best = { name: clean, index: match.index }
  }
  return best?.name
}

/** Nome de bot imediatamente precedido por relação explícita de handoff/pedido na descrição. */
function knownViaInText(source: string, names: readonly string[]): string | undefined {
  const normalized = normalizeOriginText(source)
  const explicit = earliestNamedMatch(
    normalized,
    names,
    (escaped) =>
      `(?:\\bvia\\s*:?\\s*|\\b(?:handoff|delegad[oa]|repassad[oa]|solicitad[oa]|enviad[oa])\\s+(?:por\\s+|de\\s+|do\\s+|da\\s+|via\\s+)?|\\bfrom\\s*:?\\s*)${escaped}\\b`
  )
  if (explicit) return explicit
  // `por|de|do|da` isolado casava "Corrigir filtro do UI Bot"; exige verbo/substantivo
  // explícito de pedido/delegação imediatamente antes da preposição.
  return earliestNamedMatch(
    normalized,
    names,
    (escaped) =>
      `\\b(?:pedido|pedida|solicitad[oa]|solicita[cç][aã]o|requisitad[oa]|requisi[cç][aã]o|delegad[oa]|repassad[oa]|enviad[oa]|handoff|from|a\\s+pedido|criado\\s+por|criada\\s+por)\\s+(?:(?:feito|feita|enviado|enviada|delegado|delegada|repassado|repassada)\\s+)?(?:por\\s+|de\\s+|do\\s+|da\\s+|pelo\\s+|pela\\s+|via\\s+)?${escaped}\\b`
  )
}

const VIA_STOPWORDS = new Set([
  'para',
  'no',
  'na',
  'nos',
  'nas',
  'em',
  'com',
  'e',
  'do',
  'da',
  'dos',
  'das',
  'de',
  'que',
  'por',
  'criou',
  'criado',
  'criada',
  'solicitou',
  'pediu',
  'repassou',
  'delegou',
  'enviado',
  'enviada'
])

const VIA_GENERIC_TARGETS = new Set([
  'lan',
  'tailscale',
  'http',
  'https',
  'ssh',
  'api',
  'cli',
  'local',
  'remoto',
  'remote',
  'internet',
  'rede',
  'network',
  'vpn',
  'proxy',
  'localhost',
  'web',
  'ui',
  'ipc',
  'mcp',
  'orca',
  'git',
  'github',
  'gitlab',
  'discord',
  'slack',
  'telegram',
  'whatsapp',
  'email',
  'e-mail',
  'webhook',
  'docker',
  'kubernetes',
  'k8s',
  'ftp',
  'sftp',
  'tcp',
  'udp',
  'dns',
  'tls',
  'ssl',
  'rest',
  'json',
  'ws',
  'wss',
  'rpc',
  'grpc',
  'shell',
  'terminal',
  'bash',
  'powershell',
  'cmd'
])

const VIA_DELEGATION_CUE =
  /\b(?:delegad[oa]|repassad[oa]|enviad[oa]|solicitad[oa]|pedido|pedida|handoff|a\s+pedido|criado\s+por|criada\s+por)\b/i

function captureViaName(source: string, knownBotNames: readonly string[] = []): string | undefined {
  const normalized = normalizeOriginText(source)
  const knownKeys = new Set(
    knownBotNames
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean)
  )
  const patterns = [
    /\bvia\s*:?\s+([A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*(?:\s+[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*){0,3})/i,
    /\bfrom\s*:\s+([A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*(?:\s+[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*){0,3})/i,
    /\b(?:delegad[oa]|repassad[oa]|enviad[oa]|solicitad[oa]|pedido(?:\s+direto)?)\s+(?:por|via|de|do|da)\s+([A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*(?:\s+[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*){0,3})/i
  ]
  for (let index = 0; index < patterns.length; index += 1) {
    const pattern = patterns[index]
    const match = pattern.exec(normalized)
    if (!match) continue
    const kept: string[] = []
    for (const token of match[1].split(/\s+/)) {
      if (VIA_STOPWORDS.has(token.toLowerCase())) break
      kept.push(token)
    }
    const candidate = kept.join(' ').replace(/[.,;:]+$/g, '').trim()
    if (candidate.length < 2) continue
    const lower = candidate.toLowerCase()
    const known = knownKeys.has(lower)
    if (!known) {
      const firstToken = lower.split(/\s+/)[0] ?? ''
      if (VIA_GENERIC_TARGETS.has(firstToken)) continue
      if (/^(?:https?|file|data|javascript)$/i.test(firstToken)) continue
      // `via X` genérico só vale com pista explícita de delegação/pedido antes (ou nome conhecido).
      if (index === 0 && !VIA_DELEGATION_CUE.test(normalized.slice(0, match.index))) continue
    }
    return candidate
  }
  return undefined
}

export interface ItemOrigin {
  requester?: string
  direct?: boolean
  via?: string
  label?: string
}

/** Origem/solicitante do item a partir do handoff/descrição, com fallback limpo. */
export function deriveItemOrigin(
  raw: RawItem,
  ownerBotName: string,
  knownBotNames: readonly string[] = [],
  options: { ownerName?: string } = {}
): ItemOrigin {
  const handoffText = (raw.links ?? [])
    .filter(
      (link) =>
        link.kind === 'handoff' ||
        /handoff|delegad|repass/i.test(`${link.kind} ${link.title ?? ''}`)
    )
    .flatMap((link) => {
      const split = splitReturnSubjectBody(link.report?.subject, link.report?.body)
      return [link.title, link.ref, split.subject, split.body]
    })
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean)
    .join(' ')
  const sources = [handoffText, cleanText(raw.description), cleanText(raw.title)].filter(
    (value): value is string => Boolean(value)
  )
  const combinedText = sources.join(' ')
  const names = [...new Set([...knownBotNames, ownerBotName].map((name) => name.trim()).filter(Boolean))]

  const configuredOwner = options.ownerName?.trim()
  const requester =
    configuredOwner && ownerRequestPattern(configuredOwner).test(combinedText)
      ? configuredOwner
      : undefined
  const direct = !requester && DIRECT_REQUEST_PATTERN.test(combinedText)
  let via: string | undefined
  for (const source of sources) {
    const matched =
      source === handoffText ? firstKnownName(source, names) : knownViaInText(source, names)
    if (matched) {
      via = matched
      break
    }
  }
  if (!via) {
    for (const source of sources) {
      const captured = captureViaName(source, names)
      if (captured) {
        via = names.find((name) => name.toLowerCase() === captured.toLowerCase()) ?? captured
        break
      }
    }
  }
  if (!via && handoffText) via = firstKnownName(handoffText, names)
  if (!via && !requester && !direct && ownerBotName.trim()) via = ownerBotName.trim()

  const cleanRequester = requester?.trim() || undefined
  const cleanVia = via?.trim() || undefined
  const label =
    cleanRequester && cleanVia
      ? `Pedido de ${cleanRequester} via ${cleanVia}`
      : cleanRequester
        ? `Pedido de ${cleanRequester}`
        : direct && cleanVia
          ? `Pedido direto via ${cleanVia}`
          : direct
            ? 'Pedido direto'
            : cleanVia
              ? `Via ${cleanVia}`
              : undefined
  return {
    ...(cleanRequester ? { requester: cleanRequester } : {}),
    ...(direct ? { direct: true } : {}),
    ...(cleanVia ? { via: cleanVia } : {}),
    ...(label ? { label } : {})
  }
}

const REPO_STOP_TOKENS = new Set([
  'read-only',
  'multi-bot',
  'no-ff',
  'sub-card',
  'in-progress',
  'needs-you',
  'human-gate',
  'worker-show',
  'bot-list',
  'pos-deploy',
  'pós-deploy',
  'line-clamp',
  'utf-8',
  'offline-first',
  'deepseek-v4.1-flash'
])

function repoNameFromPath(value: string | null | undefined): string | undefined {
  const clean = (value ?? '').trim()
  if (!clean) return undefined
  const withoutRef = clean.replace(/^refs\/heads\//i, '')
  const pathPart = withoutRef.includes('::')
    ? withoutRef.slice(withoutRef.indexOf('::') + 2)
    : withoutRef
  if (!pathPart || /[\\/]\.orca[\\/]bots[\\/]/i.test(pathPart)) return undefined
  const normalized = pathPart.replace(/\\/g, '/').replace(/\/+$/, '')
  if (!normalized.includes('/')) return undefined
  const tail = normalized.split('/').filter(Boolean).pop()
  if (!tail || /^(?:bots|worktrees|home)$/i.test(tail)) return undefined
  return tail
}

const REPO_BRANCH_PREFIXES = new Set([
  'feat',
  'feature',
  'fix',
  'bugfix',
  'hotfix',
  'chore',
  'docs',
  'doc',
  'refactor',
  'test',
  'tests',
  'release',
  'wip',
  'ci',
  'build',
  'perf',
  'style',
  'revert',
  'merge'
])

const REPO_FILE_EXTENSION =
  /\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|mdx|css|scss|html|py|go|rs|rb|java|kt|swift|php|sh|ps1|bat|cmd|yml|yaml|toml|lock|txt|log)$/i

function repoFromText(text: string): string | undefined {
  const source = cleanText(text)
  if (!source) return undefined
  const explicit = /\b(?:reposit[oó]rio|repo)\s*[:=]\s*([A-Za-z0-9][A-Za-z0-9._/-]{1,60})/i.exec(source)
  if (explicit) {
    const candidate = explicit[1].replace(/[.,;:]+$/g, '')
    const nextChar = source[explicit.index + explicit[0].length] ?? ''
    if (
      nextChar !== ':' &&
      !REPO_FILE_EXTENSION.test(candidate) &&
      !REPO_STOP_TOKENS.has(candidate.toLowerCase())
    ) {
      return candidate
    }
  }
  // Sem menção explícita, só aceita token `owner/repo` válido — nunca hífen/underscore
  // soltos em texto livre (`pt-BR`, `panel-frame.ts`, `err_timeout`).
  const slug = /(?:^|[\s(`"'])([A-Za-z0-9][A-Za-z0-9._-]*)\/([A-Za-z0-9][A-Za-z0-9._-]*)(?=$|[\s)`"',.;:!?])/.exec(
    source
  )
  if (!slug) return undefined
  const owner = slug[1]
  const repo = slug[2]
  const token = `${owner}/${repo}`
  const lower = token.toLowerCase()
  if (REPO_STOP_TOKENS.has(lower)) return undefined
  if (REPO_BRANCH_PREFIXES.has(owner.toLowerCase())) return undefined
  if (REPO_FILE_EXTENSION.test(repo)) return undefined
  if (/^v?\d+(?:\.\d+)+/.test(lower)) return undefined
  if (/^(?:deepseek|gpt|claude|cursor|copilot|opencode|antigravity)\//.test(lower)) return undefined
  return token
}

function deriveItemRepo(
  raw: RawItem,
  input: BuildInput,
  timeline: ItemTimeline
): string | undefined {
  const workspaceRefs: (string | null | undefined)[] = [timeline.linkedWorkspaceId]
  for (const link of raw.links ?? []) {
    if (link.kind === 'dispatch' && link.ref) {
      const worker = input.workers.find((candidate) => candidate.dispatchId === link.ref)
      if (worker?.workspace) workspaceRefs.push(worker.workspace)
    }
    if (link.pr && typeof link.pr === 'object' && link.pr.worktreeId) {
      workspaceRefs.push(link.pr.worktreeId)
    }
  }
  for (const ref of workspaceRefs) {
    if (!ref) continue
    const tree = findWorktree(input.worktrees, ref)
    const fromTreePath = repoNameFromPath(tree?.path)
    if (fromTreePath) return fromTreePath
    const fromRef = repoNameFromPath(ref)
    if (fromRef) return fromRef
  }
  for (const text of [cleanText(raw.title), cleanText(raw.description)]) {
    if (!text) continue
    const fromText = repoFromText(text)
    if (fromText) return fromText
  }
  for (const ref of workspaceRefs) {
    if (!ref) continue
    const tree = findWorktree(input.worktrees, ref)
    const branch = cleanText(tree?.branch) ?? cleanText(timeline.linkedWorkspaceBranch)
    if (branch) {
      const cleanBranch = branch.replace(/^refs\/heads\//i, '').trim()
      if (cleanBranch) return repoFromText(cleanBranch) ?? cleanBranch
    }
  }
  return cleanText(timeline.linkedWorkspaceLabel)
}

/** Itens abertos e concluídos recentes, ordenados: needs-you, execução, aguardando, planejado, concluído. */
const STATUS_ORDER: Record<TaskStatus, number> = {
  'needs-you': 0,
  blocked: 1,
  'in-progress': 2,
  reviewing: 3,
  waiting: 4,
  planned: 5,
  done: 6
}

export function sortItems(items: TaskFlowItem[]): TaskFlowItem[] {
  return [...items].sort((a, b) => {
    const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    if (byStatus !== 0) return byStatus
    if (a.status === 'needs-you' && b.status === 'needs-you') {
      return b.updatedAtMs - a.updatedAtMs
    }
    return b.updatedAtMs - a.updatedAtMs
  })
}

function workerState(raw: RawWorker, show: { requiresAction?: boolean } | undefined): WorkerState {
  const showInfo = show as WorkerShowInfo | undefined
  const terminal = workerTerminalOutcome({
    ...(raw.state ? { state: raw.state, rawState: raw.state } : {}),
    ...(raw.liveness ? { liveness: raw.liveness } : {}),
    ...(raw.outcome ? { status: raw.outcome } : {}),
    ...(raw.terminalState ? { terminalState: raw.terminalState } : {}),
    ...(raw.status ? { status: raw.status } : {}),
    ...(raw.finishedAt !== undefined && raw.finishedAt !== null ? { finishedAt: raw.finishedAt } : {}),
    ...(showInfo &&
    (showInfo.dispatchStatus || showInfo.workerState || showInfo.finishedAtMs !== undefined)
      ? {
          usage: {
            ...(showInfo.dispatchStatus ? { dispatchStatus: showInfo.dispatchStatus } : {}),
            ...(showInfo.workerState ? { workerState: showInfo.workerState } : {}),
            ...(showInfo.finishedAtMs !== undefined
              ? { completedAtMs: showInfo.finishedAtMs, timingStatus: 'completed' }
              : {})
          }
        }
      : {})
  })
  if (terminal === 'succeeded') return 'succeeded'
  if (terminal === 'failed') return 'failed'
  if (terminal === 'stopped') return 'waiting'
  const state = (raw.state ?? '').toLowerCase()
  if (show?.requiresAction) return 'waiting'
  if (state === 'ready' || state === 'working' || state === 'running') return 'working'
  return 'waiting'
}

const ACTIVE_WORKER_STATES = new Set([
  'ready',
  'working',
  'running',
  'waiting',
  'permission',
  'active'
])

export function isActiveWorker(raw: RawWorker): boolean {
  const liveness = (raw.liveness ?? '').trim().toLowerCase()
  if (liveness === 'live') return true
  const state = (raw.state ?? '').trim().toLowerCase()
  return ACTIVE_WORKER_STATES.has(state)
}

/** Host já resolvido para exibição: rótulo genérico, tipo e nome real do ambiente. */
export interface HostDisplay {
  host: 'Local' | 'SSH'
  hostKind: HostKind
  hostDetail?: string
}

/**
 * Resolve o rótulo genérico `Local` / `SSH` a partir dos campos crus do CLI.
 * `Local` = runtime onde o Orca Desktop roda; `SSH` = host remoto pareado.
 * O nome real do ambiente (ex.: `paired-workstation`) fica em `hostDetail`.
 */
export function resolveHostDisplay(raw: {
  host?: string | null
  hostId?: string | null
  hostLabel?: string | null
  hostDetail?: string | null
}): HostDisplay {
  const explicitLabel = (raw.hostLabel ?? '').trim()
  const host = (raw.host ?? '').trim()
  const hostId = (raw.hostId ?? '').trim()
  const idValue = hostId.toLowerCase()
  // `hostId` canônico é a fonte mais forte; sem ele, qualquer sinal remoto em rótulo/host
  // vence o default local (elimina contradições entre label legado e host bruto).
  const kind: HostKind = hostId
    ? hostKindOf(undefined, hostId)
    : hostKindOf(undefined, explicitLabel) === 'ssh' || hostKindOf(undefined, host) === 'ssh'
      ? 'ssh'
      : 'local'
  const candidates = [
    (raw.hostDetail ?? '').trim(),
    idValue.startsWith('runtime:') ? hostId.slice('runtime:'.length).trim() : '',
    idValue.startsWith('ssh:') ? hostId.slice('ssh:'.length).trim() : '',
    explicitLabel,
    host
  ]
  const detail = candidates.find((value) => {
    const lowered = value.toLowerCase()
    return lowered && lowered !== 'local' && lowered !== 'ssh'
  })
  return {
    host: kind === 'ssh' ? 'SSH' : 'Local',
    hostKind: kind,
    ...(kind === 'ssh' && detail ? { hostDetail: detail } : {})
  }
}

function workspaceLabelFor(
  raw: RawWorker,
  worktree: RawWorktree | undefined
): string {
  if (worktree) {
    const name =
      worktree.displayName?.trim() ||
      worktree.branch?.trim() ||
      workspaceParts(worktree.worktreeId).label
    if (name) return name
    if (worktree.botHome) return 'Home'
  }
  const workspace = raw.workspace ?? ''
  if (!workspace) return '—'
  const parts = workspaceParts(workspace)
  return parts.label ?? short(workspace, 40)
}

/** `id::/caminho/nome` vira `{ id, label }` (label é o basename do caminho). */
function workspaceParts(workspace: string | null | undefined): { id?: string; label?: string } {
  const value = (workspace ?? '').trim()
  if (!value) return {}
  if (value.startsWith('folder:')) return { id: value, label: 'Pasta' }
  const [rawId, rawPath] = value.split('::')
  const id = (rawId ?? '').trim()
  const path = (rawPath ?? '').trim()
  const tail = path.split('/').filter(Boolean).pop()
  return {
    ...(id ? { id } : {}),
    ...(tail ? { label: tail } : id && !path && !value.includes('::') ? { label: id } : {})
  }
}

function findWorktree(worktrees: readonly RawWorktree[], workspace: string | null | undefined) {
  if (!workspace) return undefined
  const value = workspace.trim()
  const base = value.split('::')[0]
  return worktrees.find(
    (tree) =>
      tree.worktreeId === value ||
      tree.worktreeId === base ||
      value.startsWith(`${tree.worktreeId}::`)
  )
}

const ACTIVE_WORKTREE_AGENT_STATES = new Set([
  'working',
  'permission',
  'waiting',
  'active',
  'running',
  'busy'
])

function isActiveWorktreeAgentState(state: string | null | undefined): boolean {
  return ACTIVE_WORKTREE_AGENT_STATES.has((state ?? '').trim().toLowerCase())
}

function isWorktreeLive(tree: RawWorktree): boolean {
  const status = (tree.status ?? '').trim().toLowerCase()
  const agents = tree.agents ?? []
  if (agents.length > 0) {
    // Com agentes listados, `working`/`permission`/ativos mantêm a sessão viva; um agente
    // `done`/ocioso não pode reaparecer como `● Sessão · Executando` (salvo status permission).
    return (
      agents.some((agent) => isActiveWorktreeAgentState(agent.state)) || status === 'permission'
    )
  }
  return status === 'working' || status === 'permission'
}

function agentActivityAt(agent: RawWorktreeAgent): number {
  return agent.updatedAt ?? agent.stateStartedAt ?? agent.startedAt ?? 0
}

/**
 * Agente do worktree que representa a execução atual: o que está `working`/`permission`
 * ou, sem ele, o mais recente por atividade (nunca priorizando um `interrupted` antigo).
 */
function pickWorktreeAgent(
  agents: RawWorktreeAgent[] | undefined
): RawWorktreeAgent | undefined {
  const list = agents ?? []
  const working =
    list.find((agent) => (agent.state ?? '').toLowerCase() === 'working') ??
    list.find((agent) => (agent.state ?? '').toLowerCase() === 'permission')
  if (working) return working
  return list.reduce<RawWorktreeAgent | undefined>(
    (latest, agent) => (latest == null || agentActivityAt(agent) >= agentActivityAt(latest) ? agent : latest),
    undefined
  )
}

const IDENTITY_UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
const IDENTITY_FIELD_KEY_RE = /(?:session|terminal|handle|address)/i

function addIdentityToken(target: Set<string>, value: unknown): void {
  if (typeof value !== 'string') return
  const raw = value.trim()
  if (!raw) return
  target.add(raw.toLowerCase())
  target.add(raw.replace(/^--(?:terminal|handle|session)\s+/i, '').trim().toLowerCase())
  for (const match of raw.matchAll(IDENTITY_UUID_RE)) target.add(match[0].toLowerCase())
  for (const sessionId of extractOrcaSessionIds(raw)) target.add(sessionId)
  const normalized = normalizeOrcaSessionId(raw)
  if (normalized) target.add(normalized)
}

function identityTokensFromRecord(
  record: Record<string, unknown>,
  includeDispatch: boolean
): Set<string> {
  const tokens = new Set<string>()
  for (const [key, value] of Object.entries(record)) {
    if (typeof value !== 'string' || !value.trim()) continue
    if (IDENTITY_FIELD_KEY_RE.test(key) || (includeDispatch && key === 'dispatchId')) {
      addIdentityToken(tokens, value)
    }
  }
  return tokens
}

function worktreeAgentIdentityTokens(agent: RawWorktreeAgent): Set<string> {
  return identityTokensFromRecord(agent as unknown as Record<string, unknown>, false)
}

function workerIdentityTokens(raw: RawWorker): Set<string> {
  return identityTokensFromRecord(raw as unknown as Record<string, unknown>, true)
}

/**
 * Agente do worktree pertencente a ESTE worker, casado só por identidade única
 * (`sessionId`/`orcaSessionId`/`address` x `terminal`/`handle`). Nunca escolhe um
 * agente qualquer do mesmo `worktreePath`/`workspaceId`.
 */
function pickWorktreeAgentForWorker(
  agents: RawWorktreeAgent[] | undefined,
  raw: RawWorker | undefined
): RawWorktreeAgent | undefined {
  if (!raw) return undefined
  const tokens = workerIdentityTokens(raw)
  if (tokens.size === 0) return undefined
  const matched = (agents ?? []).filter((agent) => {
    const agentTokens = worktreeAgentIdentityTokens(agent)
    for (const token of agentTokens) {
      if (tokens.has(token)) return true
    }
    return false
  })
  return matched.length > 0 ? pickWorktreeAgent(matched) : undefined
}

function isTerminalWorktreeAgent(agent: RawWorktreeAgent): boolean {
  const state = (agent.state ?? '').trim().toLowerCase()
  return state === 'done' || state === 'idle' || state === 'inactive' || state === 'exited' || state === 'succeeded'
}

function resolveWorktreeAgentForWorker(
  agents: RawWorktreeAgent[] | undefined,
  raw: RawWorker | undefined,
  concluded: boolean,
  allowFallback = true
): RawWorktreeAgent | undefined {
  const matched = pickWorktreeAgentForWorker(agents, raw)
  if (matched) return concluded && !isTerminalWorktreeAgent(matched) ? undefined : matched
  if (!allowFallback) return undefined
  if (concluded) {
    const list = agents ?? []
    return list.length === 1 && isTerminalWorktreeAgent(list[0]) ? list[0] : undefined
  }
  return pickWorktreeAgent(agents)
}

function workspaceWorkerCount(
  input: { workers: readonly RawWorker[]; worktrees: readonly RawWorktree[] },
  raw: RawWorker | undefined
): number {
  if (!raw) return 0
  const tree = raw.workspace ? findWorktree(input.worktrees, raw.workspace) : undefined
  const key = tree?.worktreeId ?? (raw.workspace ?? '').trim()
  if (!key) return 0
  let count = 0
  for (const candidate of input.workers) {
    if (!isActiveWorker(candidate)) continue
    const candidateTree = candidate.workspace
      ? findWorktree(input.worktrees, candidate.workspace)
      : undefined
    const candidateKey = candidateTree?.worktreeId ?? (candidate.workspace ?? '').trim()
    if (candidateKey === key) count += 1
  }
  return count
}

function terminalOutcomeOfRawWorker(raw: RawWorker): boolean {
  return Boolean(
    workerTerminalOutcome({
      state: raw.state,
      rawState: raw.state,
      liveness: raw.liveness,
      status: raw.status,
      outcome: raw.outcome,
      terminalState: raw.terminalState,
      finishedAt: raw.finishedAt
    })
  )
}

function worktreeMatchesBot(tree: RawWorktree, bot: BotNode): boolean {
  const treeBot = (tree.bot ?? '').trim().toLowerCase()
  if (!treeBot) return false
  return (
    treeBot === bot.id.trim().toLowerCase() ||
    treeBot === bot.name.trim().toLowerCase() ||
    treeBot === bot.folder.trim().toLowerCase()
  )
}

function isHomeWorktree(tree: RawWorktree): boolean {
  if (tree.botHome === true) return true
  const id = (tree.worktreeId ?? '').trim()
  const pathPart = id.includes('::') ? id.slice(id.indexOf('::') + 2) : id
  return /[\\/]\.orca[\\/]bots[\\/]/i.test(pathPart)
}

function liveWorktreeFor(bot: BotNode, worktrees: RawWorktree[]): RawWorktree | undefined {
  const live = worktrees.filter((tree) => isWorktreeLive(tree) && worktreeMatchesBot(tree, bot))
  if (live.length === 0) return undefined
  return live.reduce((latest, tree) =>
    (tree.lastActivityAt ?? 0) >= (latest.lastActivityAt ?? 0) ? tree : latest
  )
}

/** Worktree vivo para a sessão Home: prefere o worktree Home quando houver. */
function liveSessionWorktreeFor(
  bot: BotNode,
  worktrees: RawWorktree[]
): RawWorktree | undefined {
  const live = worktrees.filter((tree) => isWorktreeLive(tree) && worktreeMatchesBot(tree, bot))
  if (live.length === 0) return undefined
  const home = live.filter(isHomeWorktree)
  const pool = home.length > 0 ? home : live
  return pool.reduce((latest, tree) =>
    (tree.lastActivityAt ?? 0) >= (latest.lastActivityAt ?? 0) ? tree : latest
  )
}

function latestOpenChat(chats: RawBotChat[]): RawBotChat | undefined {
  const open = chats.filter((chat) => !chat.closed)
  if (open.length === 0) return undefined
  return open.reduce((latest, chat) =>
    (chat.lastActivityAt ?? 0) >= (latest.lastActivityAt ?? 0) ? chat : latest
  )
}

/**
 * Chat da sessão em execução: prioriza o chat aberto cujo id de sessão corresponde ao
 * `orcaSessionId` do agente do worktree; sem correspondência, cai no chat aberto mais recente.
 */
function chatForWorktreeAgent(
  chats: RawBotChat[],
  workingAgent: RawWorktreeAgent | undefined
): RawBotChat | undefined {
  const latest = latestOpenChat(chats)
  if (!workingAgent) return latest
  const agentSessionIds = new Set(
    sessionIdsFromFields(workingAgent as unknown as Record<string, unknown>)
  )
  if (agentSessionIds.size === 0) return latest
  const matching = chats.filter(
    (chat) =>
      !chat.closed &&
      sessionIdsFromChat(chat).some((sessionId) => agentSessionIds.has(sessionId))
  )
  if (matching.length === 0) return latest
  return matching.reduce((latestMatch, chat) =>
    (chat.lastActivityAt ?? 0) >= (latestMatch.lastActivityAt ?? 0) ? chat : latestMatch
  )
}

/** Fonte de modelo opcional em metadados de sessão/transcript do agente do worktree. */
function worktreeAgentModelSource(agent: RawWorktreeAgent | undefined): string | null {
  if (!agent) return null
  const candidates: string[] = []
  const push = (value: string | null | undefined) => {
    const trimmed = typeof value === 'string' ? value.trim() : ''
    if (trimmed) candidates.push(trimmed)
  }
  push(agent.agent)
  if (agent.provider && agent.model) push(`${agent.provider}/${agent.model}`)
  push(agent.model)
  push(agent.agentType)
  return candidates.find((value) => value.includes('/')) ?? candidates[0] ?? null
}

function workspaceMatchesWorktree(workspace: string | null | undefined, worktreeId: string): boolean {
  const value = (workspace ?? '').trim()
  const tree = worktreeId.trim()
  if (!value || !tree) return false
  if (value === tree || value.startsWith(`${tree}::`) || tree.startsWith(`${value}::`)) return true
  return value.split('::')[0] === tree.split('::')[0]
}

/**
 * Modelo real da sessão viva: `model` do chat correspondente (`bot chats`),
 * `model` da sessão em `agent list`, metadado do agente do worktree, worker ativo do
 * `worker-list`/`worker-show` no mesmo workspace ou, por último, o motor do bot.
 * Nunca usa `launch.model` nem o modelo global do OpenCode como fallback.
 */
function sessionAgentSource(
  input: BuildInput,
  tree: RawWorktree,
  workingAgent: RawWorktreeAgent | undefined,
  chat: RawBotChat | undefined,
  botAgent: string,
  agentModels: ReadonlyMap<string, LiveSessionModel>
): string | null {
  const chatSource = modelSourceFromChat(chat, botAgent, cleanModelValue(chat?.provider))
  if (chatSource) return chatSource
  const sessionIds = [
    ...(workingAgent
      ? sessionIdsFromFields(workingAgent as unknown as Record<string, unknown>)
      : []),
    ...(chat ? sessionIdsFromChat(chat) : [])
  ]
  const liveSource = sessionModelSourceFromMap(
    agentModels,
    sessionIds,
    workingAgent?.agent ?? workingAgent?.agentType ?? botAgent
  )
  if (liveSource) return liveSource
  const candidates: string[] = []
  const push = (value: string | null | undefined) => {
    const trimmed = typeof value === 'string' ? value.trim() : ''
    if (trimmed) candidates.push(trimmed)
  }
  push(worktreeAgentModelSource(workingAgent))
  for (const raw of input.workers) {
    if (!isActiveWorker(raw)) continue
    if (!workspaceMatchesWorktree(raw.workspace, tree.worktreeId)) continue
    push(raw.agent)
    push(input.workerShows[raw.dispatchId]?.providerModel)
  }
  push(botAgent)
  return candidates.find((value) => value.includes('/')) ?? candidates[0] ?? null
}

function sessionEffortInfo(
  agentModels: ReadonlyMap<string, LiveSessionModel>,
  workingAgent: RawWorktreeAgent | undefined,
  chat: RawBotChat | undefined
): LiveSessionEffort {
  const chatEffort = effortFromChat(chat)
  if (chatEffort) {
    return { effort: chatEffort, effortSource: effortSourceFromChat(chat) }
  }
  const sessionIds = [
    ...(workingAgent
      ? sessionIdsFromFields(workingAgent as unknown as Record<string, unknown>)
      : []),
    ...(chat ? sessionIdsFromChat(chat) : [])
  ]
  return sessionEffortInfoFromMap(agentModels, sessionIds)
}

/** Mapa `chat do handoff -> sessão remetente` a partir das mensagens reais de delegação. */
function buildHandoffOriginMap(
  items: readonly TaskFlowItem[],
  localUsage: LocalUsageSnapshot | undefined
): Map<string, string> {
  const map = new Map<string, string>()
  const add = (sessionId: unknown, sourceSessionId: unknown): void => {
    const target = normalizeOrcaSessionId(sessionId)
    const source = normalizeOrcaSessionId(sourceSessionId)
    if (!target || !source || target === source || map.has(target)) return
    map.set(target, source)
  }
  const addRecord = (record: { delegatedSessions?: readonly DelegatedSessionUsage[] } | undefined): void => {
    for (const session of record?.delegatedSessions ?? []) {
      add(session?.sessionId ?? session?.chatId, session?.sourceSessionId ?? session?.parentSessionId)
    }
  }
  for (const record of Object.values(localUsage?.itemsByUid ?? {})) addRecord(record)
  for (const record of Object.values(localUsage?.itemsByKey ?? {})) addRecord(record)
  for (const item of items) addRecord(item.usage)
  return map
}

function handoffOriginFor(
  map: ReadonlyMap<string, string>,
  sessionId: string | null | undefined
): string | undefined {
  const key = normalizeOrcaSessionId(sessionId)
  return key ? map.get(key) : undefined
}

/** Sessão viva (chat aberto sem Item/dispatch) que deve aparecer como execução no card. */
function buildLiveSessions(
  input: BuildInput,
  botNodes: BotNode[],
  workersByParent: Map<string, WorkerExecution[]>,
  items: TaskFlowItem[],
  agentModels: ReadonlyMap<string, LiveSessionModel>,
  handoffOrigins: ReadonlyMap<string, string>
): Map<string, WorkerExecution[]> {
  const byBot = new Map<string, WorkerExecution[]>()
  for (const bot of botNodes) {
    const tree = liveSessionWorktreeFor(bot, input.worktrees)
    if (!tree) continue
    const homeTree = isHomeWorktree(tree)
    const activeWorkersForBot = workersByParent.get(bot.id) ?? []
    const treeSharedWithWorker = activeWorkersForBot.some(
      (worker) =>
        worker.kind !== 'session' &&
        worker.workspaceId &&
        workspaceMatchesWorktree(worker.workspaceId, tree.worktreeId)
    )
    const distinctHome = homeTree && !treeSharedWithWorker
    if (activeWorkersForBot.length > 0 && !distinctHome) continue
    const alreadyInFlow = items.some(
      (item) =>
        item.ownerBotId === bot.id &&
        (item.status === 'in-progress' || item.status === 'reviewing')
    )
    if (alreadyInFlow && !distinctHome) continue

    const chats = lookupBotData(input.botChats, bot) ?? []
    const workingAgent = pickWorktreeAgent(tree.agents)
    const chat = chatForWorktreeAgent(chats, workingAgent)
    const modelSource = sessionAgentSource(
      input,
      tree,
      workingAgent,
      chat,
      bot.agent,
      agentModels
    )
    const effortInfo = sessionEffortInfo(agentModels, workingAgent, chat)
    const agent = agentEngine(modelSource ?? undefined)
    const botFallbackLabel =
      bot.hostKind === 'ssh' ? 'SSH' : bot.hostKind === 'local' ? 'Local' : undefined
    const hostDisplay = resolveHostDisplay({
      hostId: tree.hostId ?? bot.hostId,
      hostLabel: tree.hostLabel ?? botFallbackLabel,
      hostDetail: tree.hostDetail ?? bot.hostDetail
    })
    const title = chat?.title?.trim() || `${bot.name} · Home`
    const sessionIsHome = chat ? chatRecordIsHome(chat) : isHomeWorktree(tree)
    const promptRaw = clampText(
      (workingAgent?.prompt?.trim() || chat?.lastAsked?.trim() || '').trim()
    )
    const attention = attentionFor(tree, workingAgent, undefined)
    const localTelemetryAllowed = hostDisplay.hostKind !== 'ssh'
    const sessionChatTokens = localTelemetryAllowed
      ? chatTokensFor(input.localUsage, chat?.id)
      : undefined
    const sessionChatRounds = localTelemetryAllowed
      ? chatRoundsFor(input.localUsage, chat?.id)
      : undefined
    const sessionModelLabel = modelLabelFor(modelSource ?? bot.agent)
    const sessionContextLimit = findModelContextLimit(
      input.modelContextLimits,
      modelSource,
      sessionModelLabel
    )
    const resolvedHostId =
      tree.hostId?.trim() ||
      (bot.hostKind === hostDisplay.hostKind ? bot.hostId?.trim() : undefined)
    const attentionSignal = classifyWorkerAttention({
      state: attention.permissionBlocked ? 'permission' : 'working',
      attentionCategories: attention.attentionCategories,
      permissionBlocked: attention.permissionBlocked,
      interrupted: attention.interrupted,
      lastMessage: workingAgent?.lastAssistantMessage
    })
    const originSessionId = handoffOriginFor(handoffOrigins, chat?.id)
    const agentSessionId =
      normalizeOrcaSessionId(workingAgent?.orcaSessionId) ??
      normalizeOrcaSessionId(workingAgent?.address) ??
      (workingAgent
        ? sessionIdsFromFields(workingAgent as unknown as Record<string, unknown>)[0]
        : undefined)
    const session: WorkerExecution = {
      dispatchId: `session:${bot.id}:${chat?.id ?? 'home'}`,
      taskId: '',
      parentBotId: bot.id,
      parentBotName: bot.name,
      ...(originSessionId ? { originSessionId } : {}),
      ...(agentSessionId ? { agentSessionId } : {}),
      agent,
      agentIconSrc: agentIconFor(modelSource ?? bot.agent),
      modelLabel: sessionModelLabel,
      modelStatus: modelStatusFor(modelSource ?? undefined),
      ...(effortInfo.effort ? { effort: effortInfo.effort } : {}),
      ...(effortInfo.effort && effortInfo.effortSource
        ? { effortSource: effortInfo.effortSource }
        : {}),
      host: hostDisplay.host,
      ...(resolvedHostId ? { hostId: resolvedHostId } : {}),
      hostKind: hostDisplay.hostKind,
      ...(hostDisplay.hostDetail ? { hostDetail: hostDisplay.hostDetail } : {}),
      workspaceLabel:
        tree.displayName?.trim() || tree.branch?.trim() || chat?.title?.trim() || 'Home',
      state: attention.permissionBlocked ? 'waiting' : 'working',
      startedAtMs:
        validTimestamp(workingAgent?.stateStartedAt) ??
        validTimestamp(workingAgent?.startedAt) ??
        validTimestamp(chat?.lastActivityAt) ??
        validTimestamp(tree.lastActivityAt) ??
        0,
      kind: 'session',
      ...(sessionIsHome ? { homeChat: true } : {}),
      ...executionRichness(workingAgent, tree, 'session', chat?.lastActivityAt),
      ...attention,
      ...(attentionSignal.kind !== 'ok' ? { attentionKind: attentionSignal.kind } : {}),
      ...(attentionSignal.summary ? { failureSummary: attentionSignal.summary } : {}),
      ...(chat?.id ? { chatId: chat.id } : {}),
      ...(sessionChatTokens ? { tokens: sessionChatTokens } : {}),
      ...(sessionChatRounds ? { rounds: sessionChatRounds } : {}),
      ...(sessionContextLimit !== undefined ? { modelContextLimit: sessionContextLimit } : {}),
      ...(sessionChatRounds ? { cacheMisses: sessionChatRounds.missCount ?? 0 } : {}),
      title: short(title, 200),
      fullTitle: clampText(title),
      ...(promptRaw ? { prompt: short(promptRaw, 200), fullPrompt: promptRaw } : {}),
      workspaceId: tree.worktreeId,
      ...(tree.branch?.trim() ? { worktreeBranch: tree.branch.trim() } : {}),
      ...(tree.identity?.key?.trim() ? { worktreeIdentityKey: tree.identity.key.trim() } : {})
    }
    const sessionTasks = findSessionTaskChecklist(input.localUsage, [
      chat?.id,
      ...(workingAgent
        ? sessionIdsFromFields(workingAgent as unknown as Record<string, unknown>)
        : [])
    ])
    if (sessionTasks) session.tasks = sessionTasks
    byBot.set(bot.id, [session])
  }
  return byBot
}

interface WorkerBot {
  bot: BotNode
  ownerBotId: string
}

const MAX_CHILDREN = 6

function childrenFor(agent: RawWorktreeAgent | undefined): WorkerChild[] | undefined {
  const raw = agent?.children ?? []
  if (raw.length === 0) return undefined
  return raw.slice(0, MAX_CHILDREN).map((child, index) => {
    const rawName = (child.taskTitle ?? child.conversationName ?? child.agentType ?? `Subagente ${index + 1}`).trim()
    const fullTool = fullToolTextOf(child.toolName, child.toolInput)
    return {
      id: `${child.agentType ?? 'child'}-${child.startedAt ?? index}-${index}`,
      name: short(rawName, 80),
      fullName: clampText(rawName),
      agent: child.agentType ?? 'other',
      state: child.state ?? 'working',
      ...(child.toolName ? { toolName: child.toolName } : {}),
      ...(child.toolInput ? { toolInput: short(child.toolInput, 120) } : {}),
      ...(fullTool ? { fullToolText: clampText(fullTool) } : {}),
      ...(child.startedAt != null && isValidTimestampMs(child.startedAt)
        ? { startedAtMs: child.startedAt }
        : {})
    }
  })
}

/** Categorias de atenção + permissão vindas do worktree e do `worker-show`. */
function attentionFor(
  worktree: RawWorktree | undefined,
  agent: RawWorktreeAgent | undefined,
  show: WorkerShowInfo | undefined,
  includeWorktreeStatus = true
): Pick<WorkerExecution, 'permissionBlocked' | 'interrupted' | 'attentionCategories'> {
  const categories = (show?.attentionCategories ?? [])
    .map((category) => category.trim().toLowerCase())
    .filter(Boolean)
  const permissionBlocked =
    (includeWorktreeStatus && (worktree?.status ?? '').toLowerCase() === 'permission') ||
    categories.includes('permission')
  const interrupted = Boolean(agent?.interrupted)
  const result: Pick<WorkerExecution, 'permissionBlocked' | 'interrupted' | 'attentionCategories'> = {}
  if (permissionBlocked) result.permissionBlocked = true
  if (interrupted) result.interrupted = true
  if (categories.length > 0) result.attentionCategories = categories
  return result
}

function latestTimestamp(...values: Array<number | null | undefined>): number | undefined {
  let latest: number | undefined
  for (const value of values) {
    if (!isValidTimestampMs(value)) continue
    if (latest == null || value > latest) latest = value
  }
  return latest
}

function executionRichness(
  agent: RawWorktreeAgent | undefined,
  worktree: RawWorktree | undefined,
  kind: ExecutionKind = 'worker',
  chatActivityAt?: number | null,
  options: { allowWorktreeOutput?: boolean; minTimestampMs?: number } = {}
): Pick<
  WorkerExecution,
  'toolName' | 'toolInput' | 'fullToolText' | 'lastMessage' | 'fullLastMessage' | 'stateStartedAtMs' | 'lastOutputAtMs' | 'structuredHostOwned' | 'children'
> {
  const result: Pick<
    WorkerExecution,
    'toolName' | 'toolInput' | 'fullToolText' | 'lastMessage' | 'fullLastMessage' | 'stateStartedAtMs' | 'lastOutputAtMs' | 'structuredHostOwned' | 'children'
  > = {}
  if (agent?.toolName) result.toolName = agent.toolName.trim()
  if (agent?.toolInput) result.toolInput = short(agent.toolInput, 120)
  const fullTool = fullToolTextOf(agent?.toolName, agent?.toolInput)
  if (fullTool) result.fullToolText = clampText(fullTool)
  if (agent?.lastAssistantMessage) {
    result.lastMessage = short(agent.lastAssistantMessage, 160)
    result.fullLastMessage = clampText(agent.lastAssistantMessage)
  }
  const stateStarted =
    validTimestamp(agent?.stateStartedAt) ?? validTimestamp(agent?.startedAt)
  if (stateStarted != null) result.stateStartedAtMs = stateStarted
  const structured = kind === 'session' || agent?.structuredHostOwned === true
  if (structured) result.structuredHostOwned = true
  const agentActivity = latestTimestamp(agent?.updatedAt, stateStarted)
  const worktreeOutput = options.allowWorktreeOutput === false ? undefined : worktree?.lastOutputAt
  let lastOutputAtMs = structured
    ? latestTimestamp(agentActivity, kind === 'session' ? chatActivityAt : undefined)
    : latestTimestamp(worktreeOutput, agentActivity)
  const minTimestampMs =
    typeof options.minTimestampMs === 'number' &&
    Number.isFinite(options.minTimestampMs) &&
    options.minTimestampMs > 0
      ? options.minTimestampMs
      : undefined
  if (minTimestampMs !== undefined && (lastOutputAtMs == null || lastOutputAtMs < minTimestampMs)) {
    lastOutputAtMs = minTimestampMs
  }
  if (lastOutputAtMs != null) result.lastOutputAtMs = lastOutputAtMs
  const children = childrenFor(agent)
  if (children) result.children = children
  return result
}

interface DispatchItemContext {
  itemNumber: number
  itemTitle: string
  itemKey: string
  link?: RawItemLink
}

function itemHostScopeKey(identity: {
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

function pickWorkerAgentSource(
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

function fullToolTextOf(toolName?: string | null, toolInput?: string | null): string | undefined {
  const name = (toolName ?? '').trim()
  const input = (toolInput ?? '').trim()
  if (!name && !input) return undefined
  return input ? `${name || 'tool'}: ${input}` : name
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

function buildWorkerExecutions(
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

function isRunningExecutionState(worker: WorkerExecution): boolean {
  if (worker.state === 'working') return true
  const raw = (worker.rawState ?? '').trim().toLowerCase()
  return (
    raw === 'working' ||
    raw === 'running' ||
    raw === 'in_progress' ||
    raw === 'in-progress' ||
    raw === 'active' ||
    raw === 'busy'
  )
}

function attachItemTaskChecklists(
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

function liveStateFor(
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

function composeBotNode(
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

function buildEdges(bots: BotNode[], items: TaskFlowItem[], workers: WorkerExecution[]): FlowEdge[] {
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

function attachDelegatedSessionBots(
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

/** Workspace resolvido de um dispatch/PR, mesmo quando o worker já encerrou. */
export interface ResolvedWorkspace {
  workspaceId?: string
  workspaceLabel?: string
  worktreeBranch?: string
  identityKey?: string
  hostId?: string
  hostLabel?: string
  hostDetail?: string
  worktreeExists?: boolean
}

function workspaceFromTree(tree: RawWorktree): ResolvedWorkspace {
  const parts = workspaceParts(tree.worktreeId)
  const label = tree.displayName?.trim() || tree.branch?.trim() || parts.label
  return {
    workspaceId: tree.worktreeId,
    ...(label ? { workspaceLabel: label } : {}),
    ...(tree.branch?.trim() ? { worktreeBranch: tree.branch.trim() } : {}),
    ...(tree.identity?.key?.trim() ? { identityKey: tree.identity.key.trim() } : {}),
    ...(tree.hostId?.trim() ? { hostId: tree.hostId.trim() } : {}),
    ...(tree.hostLabel?.trim() ? { hostLabel: tree.hostLabel.trim() } : {}),
    ...(tree.hostDetail?.trim() ? { hostDetail: tree.hostDetail.trim() } : {}),
    ...(typeof tree.pathExists === 'boolean' ? { worktreeExists: tree.pathExists } : {})
  }
}

/**
 * Recupera um workspace por referência crua (`id`, `id::/caminho` ou `id::/caminho/nome`).
 * Se o worktree estiver em `worktrees` usa os metadados completos; senão deriva id e label
 * do próprio texto (ex.: `links[].pr.worktreeId` de um worker já encerrado).
 */
function workspaceFromReference(
  reference: string | null | undefined,
  worktrees: readonly RawWorktree[]
): ResolvedWorkspace {
  const parts = workspaceParts(reference)
  if (!parts.id) return {}
  const tree =
    worktrees.find((candidate) => candidate.worktreeId === parts.id) ??
    worktrees.find((candidate) =>
      (reference ?? '').trim().startsWith(`${candidate.worktreeId}::`)
    )
  if (tree) return workspaceFromTree(tree)
  return {
    workspaceId: parts.id,
    ...(parts.label ? { workspaceLabel: parts.label } : {})
  }
}

/** Worktree vinculado ao PR em `links[].pr.worktreeId` (quando o objeto veio estruturado). */
function rawPrWorktreeId(item: RawItem): string | undefined {
  for (const link of item.links ?? []) {
    if (!link.pr || typeof link.pr !== 'object') continue
    const id = cleanText(link.pr.worktreeId)
    if (id) return id
  }
  return undefined
}

/** Links de dispatch em ordem cronológica (`startedAt ?? settledAt ?? 0`). */
function dispatchLinksChronological(item: RawItem): RawItemLink[] {
  return (item.links ?? [])
    .filter((link) => link.kind === 'dispatch' && Boolean(cleanText(link.ref)))
    .slice()
    .sort(
      (a, b) => (a.startedAt ?? a.settledAt ?? 0) - (b.startedAt ?? b.settledAt ?? 0)
    )
}

function dispatchFailed(link: RawItemLink, state: string): boolean {
  if (isFailureState(state)) return true
  return Boolean(cleanText(link.reason)) && !isSuccessOrActiveState(state)
}

/**
 * Estado mais recente entre o worker vivo (`worker-list`) e o vínculo do item:
 * um link já liquidado (`settledAt`) vence o estado antigo do worker; caso contrário o
 * estado atual do worker-list vence o snapshot do link; por último cai no worktree.
 */
function latestDispatchStateValue(
  link: RawItemLink,
  rawWorker: RawWorker | undefined,
  tree: RawWorktree | undefined
): string {
  const linkState = cleanText(link.state)
  const workerState = cleanText(rawWorker?.state)
  const treeState = cleanText(tree?.status)
  if (!linkState && !workerState) return treeState ?? ''
  if (!linkState) return workerState ?? treeState ?? ''
  if (!workerState) return linkState
  if (linkState.toLowerCase() === workerState.toLowerCase()) return workerState
  const settledAt = validTimestamp(link.settledAt)
  const linkStartedAt = validTimestamp(link.startedAt)
  const workerStartedAt = validTimestamp(rawWorker?.startedAt)
  if (settledAt != null && (workerStartedAt == null || settledAt >= workerStartedAt)) {
    return linkState
  }
  if (linkStartedAt != null && workerStartedAt != null && workerStartedAt > linkStartedAt) {
    return workerState
  }
  if (settledAt != null && workerStartedAt != null && settledAt < workerStartedAt) {
    return workerState
  }
  return workerState
}

/** Estados de interrupção sem falha de tarefa explícita (`stopped`, `evicted`, `abandoned`). */
function isInterruptedState(state: string): boolean {
  const value = state.trim().toLowerCase()
  return value === 'stopped' || value === 'evicted' || value === 'abandoned'
}

/** Título e badge do ramo de falha, sem repetir a mesma palavra nos dois. */
function failureHeadline(
  kind: 'credit' | 'permission' | 'error',
  interrupted: boolean
): { title: string; badge: string } {
  if (kind === 'credit') return { title: '💳 Sem crédito', badge: 'Crédito' }
  if (kind === 'permission') return { title: '🔐 Permissão', badge: 'Permissão' }
  if (interrupted) return { title: '⚠ Interrompido', badge: 'Erro' }
  return { title: '⚠ Falha no dispatch', badge: 'Erro' }
}

export interface TimelineBuildInput {
  item: RawItem
  status: TaskStatus
  stage: FlowStage
  nextStepLabel: string
  ownerBotName: string
  ownerEngine: AgentEngine
  workers: readonly RawWorker[]
  worktrees: readonly RawWorktree[]
  workerShows: Record<string, WorkerShowInfo>
  stageLabels?: Record<string, string>
  modelContextLimits?: Record<string, number>
}

export interface ItemTimeline {
  nodes: ItemTimelineNode[]
  linkedWorkspaceId?: string
  linkedWorkspaceLabel?: string
  linkedWorkspaceBranch?: string
  linkedWorkspaceIdentityKey?: string
  linkedWorkspaceHostId?: string
  linkedWorkspaceExists?: boolean
}

/**
 * Monta o grafo vertical ramificado (Opção 2): nó do dono, workers em ordem cronológica,
 * ramo tracejado de falha (💳/⚠/🔐), nó final de PR ou estágio. Também devolve o workspace
 * mais recente resolvido (inclusive por `links[].pr.worktreeId` quando não há worker vivo).
 */
export function buildItemTimeline(input: TimelineBuildInput): ItemTimeline {
  const nodes: ItemTimelineNode[] = []
  const workersById = new Map(input.workers.map((worker) => [worker.dispatchId, worker]))
  const worktrees = input.worktrees
  const links = dispatchLinksChronological(input.item)
  let order = 0

  const createdAt = validTimestamp(input.item.createdAt)
  nodes.push({
    id: `owner:${input.item.number}`,
    kind: 'owner',
    order: order++,
    title: `${input.ownerBotName} · ${engineLabel(input.ownerEngine)}`,
    subtitle: links.length > 0 ? 'Criou o item e delegou para workers' : 'Criou o item',
    // O nó 1 é sempre o dono da spec; o estágio atual já aparece na tabela do Drawer.
    badge: 'Spec',
    tone: 'owner',
    agent: input.ownerEngine,
    ...(createdAt != null ? { timestampMs: createdAt } : {})
  })

  let latestWorkspace: ResolvedWorkspace = {}
  for (const link of links) {
    const dispatchId = cleanText(link.ref)
    if (!dispatchId) continue
    const rawWorker = workersById.get(dispatchId)
    const tree = rawWorker?.workspace
      ? findWorktree(worktrees as RawWorktree[], rawWorker.workspace)
      : undefined
    const workspace = tree
      ? workspaceFromTree(tree)
      : workspaceFromReference(rawWorker?.workspace, worktrees)
    if (workspace.workspaceId) {
      if (workspace.worktreeExists === undefined && rawWorker?.workspacePathExists !== undefined) {
        workspace.worktreeExists = rawWorker.workspacePathExists
      }
      latestWorkspace = workspace
    }
    const concludedTimelineWorker = rawWorker ? terminalOutcomeOfRawWorker(rawWorker) : false
    const worktreeAgent = resolveWorktreeAgentForWorker(
      tree?.agents,
      rawWorker,
      concludedTimelineWorker,
      workspaceWorkerCount(input, rawWorker) <= 1
    )
    const show = input.workerShows[dispatchId]
    const agentSource = pickWorkerAgentSource(
      rawWorker?.agent,
      link.agent,
      worktreeAgentModelSource(worktreeAgent),
      undefined,
      show?.providerModel
    )
    const agent = agentEngine(agentSource ?? undefined)
    const modelStatus = agentSource ? modelStatusFor(agentSource) : undefined
    const modelLabel =
      agentSource && modelStatus !== 'unspecified' ? modelLabelFor(agentSource) : undefined
    const modelContextLimit = findModelContextLimit(
      input.modelContextLimits,
      agentSource,
      modelLabel ?? ''
    )
    const hostDisplay = resolveHostDisplay({
      host: rawWorker?.host,
      hostId: rawWorker?.hostId ?? workspace.hostId ?? tree?.hostId,
      hostLabel: rawWorker?.hostLabel ?? workspace.hostLabel ?? tree?.hostLabel,
      hostDetail: rawWorker?.hostDetail ?? workspace.hostDetail ?? tree?.hostDetail
    })
    const stateValue = latestDispatchStateValue(link, rawWorker, tree)
    const stateBadge = workerStateLabel(stateValue)
    const failed = dispatchFailed(link, stateValue)
    const splitReport = splitReturnSubjectBody(link.report?.subject, link.report?.body)
    const rawTaskTitle = cleanText(link.title) ?? cleanText(splitReport.subject)
    const decorativeTaskTitle = cleanDecorativeTitle(rawTaskTitle, input.item.title)
    const timelineReferenceMs =
      validTimestamp(link.startedAt) ??
      validTimestamp(link.settledAt) ??
      validTimestamp(input.item.updatedAt)
    const taskTitle = decorativeTaskTitle
      ? clampText(formatUtcTimesToBrasilia(decorativeTaskTitle, timelineReferenceMs))
      : undefined
    const attention = classifyWorkerAttention({
      state: stateValue,
      outcome: rawWorker?.outcome,
      reason: link.reason,
      attentionCategories: show?.attentionCategories,
      permissionBlocked:
        (!concludedTimelineWorker && (tree?.status ?? '').toLowerCase() === 'permission') ||
        (show?.attentionCategories ?? []).some(
          (category) => category.trim().toLowerCase() === 'permission'
        ),
      interrupted: Boolean(worktreeAgent?.interrupted),
      lastMessage: worktreeAgent?.lastAssistantMessage
    })
    const subtitle = [
      taskTitle,
      workspace.workspaceLabel ? `Workspace: ${workspace.workspaceLabel}` : '',
      hostDisplay.host
    ]
      .filter(Boolean)
      .join(' · ')
    nodes.push({
      id: `worker:${dispatchId}`,
      kind: 'worker',
      order: order++,
      title: `${agentSource ? engineLabel(agent) : 'Worker'} · ${dispatchId}`,
      subtitle,
      badge: stateBadge,
      tone: failed ? 'failure' : 'worker',
      agent,
      // Ícone real do agente (claude/copilot/cursor/gemini/...) preservado no nó do Grafo; nunca herda ownerEngine sem metadado real.
      agentIconSrc: agentSource ? agentIconFor(agentSource) : null,
      ...(modelLabel ? { modelLabel, modelStatus } : modelStatus ? { modelStatus } : {}),
      ...(modelContextLimit !== undefined ? { modelContextLimit } : {}),
      host: hostDisplay.host,
      ...(taskTitle ? { taskTitle } : {}),
      ...(hostDisplay.hostDetail ? { hostDetail: hostDisplay.hostDetail } : {}),
      ...(workspace.workspaceId ? { workspaceId: workspace.workspaceId } : {}),
      ...(workspace.workspaceLabel ? { workspaceLabel: workspace.workspaceLabel } : {}),
      ...(workspace.worktreeBranch ? { worktreeBranch: workspace.worktreeBranch } : {}),
      ...(workspace.identityKey ? { worktreeIdentityKey: workspace.identityKey } : {}),
      ...(workspace.hostId ? { hostId: workspace.hostId } : {}),
      ...(workspace.worktreeExists !== undefined
        ? { worktreeExists: workspace.worktreeExists }
        : rawWorker?.workspacePathExists !== undefined
          ? { worktreeExists: rawWorker.workspacePathExists }
          : {}),
      dispatchId,
      ...(validTimestamp(link.startedAt) != null
        ? { timestampMs: validTimestamp(link.startedAt) as number }
        : validTimestamp(link.settledAt) != null
          ? { timestampMs: validTimestamp(link.settledAt) as number }
          : {})
    })
    if (failed) {
      const failureKind = attention.kind === 'ok' ? 'error' : attention.kind
      const headline = failureHeadline(failureKind, isInterruptedState(stateValue))
      const rawReason = clampText(cleanText(link.reason) ?? '')
      const technical =
        attention.summary ||
        summarizeReason(rawReason) ||
        (failureKind === 'permission' ? 'Worker aguardando permissão' : 'Falha no dispatch')
      const friendly =
        humanizeFailureReason(rawReason) ||
        technical ||
        (failureKind === 'permission' ? 'Worker aguardando permissão' : 'Falha no dispatch')
      nodes.push({
        id: `failure:${dispatchId}`,
        kind: 'failure-branch',
        order: order++,
        title: headline.title,
        subtitle: friendly,
        badge: headline.badge,
        tone: 'failure',
        dispatchId,
        ...(technical ? { reasonSummary: clampText(technical) } : {}),
        ...(rawReason ? { reasonRaw: rawReason } : {}),
        ...(validTimestamp(link.settledAt) != null
          ? { timestampMs: validTimestamp(link.settledAt) as number }
          : {})
      })
    }
  }

  const pr = extractPrInfo(input.item)
  const updatedAt = validTimestamp(input.item.updatedAt)
  if (pr?.url || pr?.number != null) {
    const prChecks = resolvePrChecksDisplay(pr.state, pr.checks)
    const prChecksLabel =
      prChecks.health === 'passed'
        ? 'aprovados'
        : prChecks.health === 'failing'
          ? translatePrChecks(pr.checks) || 'falharam'
          : prChecks.health === 'pending'
            ? translatePrChecks(pr.checks) || 'pendentes'
            : ''
    nodes.push({
      id: `pr:${input.item.number}`,
      kind: 'pr',
      order: order++,
      title:
        formatPrLabel({ prNumber: pr.number, ref: pr.ref, state: pr.state, url: pr.url }) ||
        'Pull Request',
      subtitle:
        [prStateLabel(pr.state), prChecksLabel ? `checks: ${prChecksLabel}` : '']
          .filter(Boolean)
          .join(' · ') || 'PR vinculado ao item',
      badge: 'PR ↗',
      tone: 'pr',
      ...(pr.url ? { prUrl: pr.url } : {}),
      ...(updatedAt != null ? { timestampMs: updatedAt } : {})
    })
  } else if (
    input.stage === 'auditor' ||
    input.stage === 'integration' ||
    input.stage === 'release' ||
    input.stage === 'human-gate'
  ) {
    nodes.push({
      id: `stage:${input.item.number}`,
      kind: 'stage',
      order: order++,
      title: stageLongLabel(input.stage, input.stageLabels),
      subtitle: clampText(input.nextStepLabel),
      badge: stageShortLabel(input.stage),
      tone: 'stage',
      ...(updatedAt != null ? { timestampMs: updatedAt } : {})
    })
  }

  if (!latestWorkspace.workspaceId) {
    const prWorktree = rawPrWorktreeId(input.item)
    if (prWorktree) latestWorkspace = workspaceFromReference(prWorktree, worktrees)
  }

  return {
    nodes,
    ...(latestWorkspace.workspaceId
      ? { linkedWorkspaceId: latestWorkspace.workspaceId }
      : {}),
    ...(latestWorkspace.workspaceLabel
      ? { linkedWorkspaceLabel: latestWorkspace.workspaceLabel }
      : {}),
    ...(latestWorkspace.worktreeBranch
      ? { linkedWorkspaceBranch: latestWorkspace.worktreeBranch }
      : {}),
    ...(latestWorkspace.identityKey
      ? { linkedWorkspaceIdentityKey: latestWorkspace.identityKey }
      : {}),
    ...(latestWorkspace.hostId ? { linkedWorkspaceHostId: latestWorkspace.hostId } : {}),
    ...(latestWorkspace.worktreeExists !== undefined
      ? { linkedWorkspaceExists: latestWorkspace.worktreeExists }
      : {})
  }
}

export function summarize(items: TaskFlowItem[], workers: WorkerExecution[]): FlowSummary {
  const liveSessions = workers.filter(
    (worker) => worker.state === 'working' && worker.kind === 'session'
  ).length
  const working = workers.filter((worker) => worker.state === 'working')
  return {
    needsYou: items.filter((item) => item.status === 'needs-you').length,
    inProgress:
      items.filter((item) => item.status === 'in-progress' || item.status === 'reviewing').length +
      liveSessions,
    waiting: items.filter((item) => item.status === 'waiting').length,
    activeWorkersLocal: working.filter((worker) => hostKindOf(worker.hostKind, worker.host) === 'local')
      .length,
    activeWorkersSsh: working.filter((worker) => hostKindOf(worker.hostKind, worker.host) === 'ssh')
      .length
  }
}

const SESSION_FIELD_KEY_RE = /(?:session|address|terminal|handle|chat_?id)/i
const SESSION_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isSessionUuid(value: string): boolean {
  return SESSION_UUID_RE.test(value.trim())
}

function sessionIdsFromFields(record: Record<string, unknown>): string[] {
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

function sessionIdsFromChat(chat: RawBotChat): string[] {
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

function botForWorktree(tree: RawWorktree, botNodes: BotNode[]): BotNode | undefined {
  const key = (tree.bot ?? '').trim().toLowerCase()
  if (!key) return undefined
  return botNodes.find(
    (bot) =>
      bot.name.trim().toLowerCase() === key ||
      bot.folder.trim().toLowerCase() === key ||
      bot.id.trim().toLowerCase() === key
  )
}

function botForChatsKey(key: string, botNodes: BotNode[]): BotNode | undefined {
  const lowered = key.trim().toLowerCase()
  if (!lowered) return undefined
  const tail = lowered.includes(':') ? lowered.slice(lowered.lastIndexOf(':') + 1) : lowered
  return botNodes.find((bot) => {
    const id = bot.id.trim().toLowerCase()
    const name = bot.name.trim().toLowerCase()
    const folder = bot.folder.trim().toLowerCase()
    return id === lowered || name === lowered || folder === lowered || name === tail || folder === tail
  })
}

/** Teto de entradas mantidas em `sessionBots` (LRU por `lastSeenAtMs`). */
export const MAX_SESSION_BOTS = 200
/** Idade máxima (ms) de uma sessão reaproveitada de ciclos anteriores. */
export const SESSION_BOT_TTL_MS = 24 * 60 * 60 * 1000

function sessionBotRef(bot: BotNode, seenAt?: number): BotSessionRef {
  return {
    botId: bot.id,
    botName: bot.name,
    accentHex: bot.accentHex,
    ...(seenAt != null && Number.isFinite(seenAt) ? { lastSeenAtMs: seenAt } : {})
  }
}

/**
 * Mapa `sessionId -> bot` a partir do que já foi lido no ciclo: agentes do `worktree ps`
 * (`orcaSessionId`/`address`/`terminal` com `orca_session_id:<uuid>`, inclusive múltiplas
 * sessões por bot) e chats do bot já disponíveis em `botChats`, sem novos spawns de CLI.
 * As fontes atuais sempre vencem o ciclo anterior (mudança de dono atualiza o mapa);
 * entradas antigas expiram por TTL e o total é limitado por LRU (`MAX_SESSION_BOTS`).
 */
export function buildSessionBotMap(
  botNodes: readonly BotNode[],
  input: Pick<BuildInput, 'worktrees' | 'botChats' | 'previousSessionBots'> & { now?: number }
): Record<string, BotSessionRef> {
  const bots = [...botNodes]
  const now =
    typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : undefined
  const current: Record<string, BotSessionRef> = {}
  const addCurrent = (sessionId: string, bot: BotNode) => {
    if (!sessionId) return
    const key = sessionId.toLowerCase()
    if (current[key]) return
    current[key] = sessionBotRef(bot, now)
  }
  for (const tree of input.worktrees) {
    const bot = botForWorktree(tree, bots)
    if (!bot) continue
    for (const id of sessionIdsFromFields(tree as unknown as Record<string, unknown>)) {
      addCurrent(id, bot)
    }
    for (const agent of tree.agents ?? []) {
      for (const id of sessionIdsFromFields(agent as unknown as Record<string, unknown>)) {
        addCurrent(id, bot)
      }
    }
  }
  for (const [key, chats] of Object.entries(input.botChats ?? {})) {
    const bot = botForChatsKey(key, bots)
    if (!bot) continue
    for (const chat of chats ?? []) {
      for (const id of sessionIdsFromChat(chat)) addCurrent(id, bot)
    }
  }

  const map: Record<string, BotSessionRef> = {}
  const currentEntries = Object.entries(current)
  for (const [sessionId, ref] of currentEntries.slice(-MAX_SESSION_BOTS)) {
    map[sessionId] = ref
  }
  if (Object.keys(map).length >= MAX_SESSION_BOTS) return map

  const previousCandidates: Array<[string, BotSessionRef]> = []
  for (const [sessionId, ref] of Object.entries(input.previousSessionBots ?? {})) {
    if (!sessionId || !ref) continue
    const key = sessionId.toLowerCase()
    if (map[key]) continue
    const targetId = (ref.botId ?? '').trim().toLowerCase()
    const targetName = (ref.botName ?? '').trim().toLowerCase()
    const bot =
      (targetId
        ? bots.find((candidate) => candidate.id.trim().toLowerCase() === targetId)
        : undefined) ??
      (targetName
        ? bots.find(
            (candidate) =>
              candidate.name.trim().toLowerCase() === targetName ||
              candidate.folder.trim().toLowerCase() === targetName
          )
        : undefined)
    if (!bot) continue
    const previousSeen =
      typeof ref.lastSeenAtMs === 'number' && Number.isFinite(ref.lastSeenAtMs)
        ? ref.lastSeenAtMs
        : undefined
    const seenAt = previousSeen ?? now
    if (
      now != null &&
      previousSeen != null &&
      now - previousSeen > SESSION_BOT_TTL_MS
    ) {
      continue
    }
    previousCandidates.push([key, sessionBotRef(bot, seenAt)])
  }
  previousCandidates.sort(
    (a, b) => (b[1].lastSeenAtMs ?? 0) - (a[1].lastSeenAtMs ?? 0)
  )
  for (const [sessionId, ref] of previousCandidates) {
    if (Object.keys(map).length >= MAX_SESSION_BOTS) break
    map[sessionId] = ref
  }
  return map
}

export function utf8ByteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8')
}

interface TaskChecklistSlot {
  key: 'homeTasks' | 'tasks'
  source: 'home' | 'recent' | 'worker' | 'item'
  active: boolean
  updatedAtMs: number
  order: number
  get(): SessionTaskChecklist | undefined
  set(next: SessionTaskChecklist | undefined): void
}

const ACTIVE_ITEM_STATUSES = new Set<TaskStatus>([
  'needs-you',
  'in-progress',
  'reviewing',
  'waiting',
  'blocked'
])

function taskChecklistUpdatedAt(checklist: SessionTaskChecklist | undefined): number {
  const value = checklist?.updatedAtMs
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function collectTaskChecklistSlots(snapshot: TelemetrySnapshot): TaskChecklistSlot[] {
  const slots: TaskChecklistSlot[] = []
  let order = 0
  for (const bot of snapshot.bots ?? []) {
    if (!bot || typeof bot !== 'object') continue
    if (bot.homeTasks) {
      slots.push({
        key: 'homeTasks',
        source: 'home',
        active: bot.liveState !== 'idle',
        updatedAtMs: taskChecklistUpdatedAt(bot.homeTasks),
        order: order++,
        get: () => bot.homeTasks,
        set: (next) => {
          if (next) bot.homeTasks = next
          else delete bot.homeTasks
        }
      })
    }
    if (bot.recentNonHomeChat?.tasks) {
      const chat = bot.recentNonHomeChat
      slots.push({
        key: 'tasks',
        source: 'recent',
        active: chat.isRunning === true,
        updatedAtMs: taskChecklistUpdatedAt(chat.tasks),
        order: order++,
        get: () => chat.tasks,
        set: (next) => {
          if (next) chat.tasks = next
          else delete chat.tasks
        }
      })
    }
    for (const worker of bot.activeWorkers ?? []) {
      if (!worker?.tasks) continue
      slots.push({
        key: 'tasks',
        source: 'worker',
        active: isRunningExecutionState(worker),
        updatedAtMs: taskChecklistUpdatedAt(worker.tasks),
        order: order++,
        get: () => worker.tasks,
        set: (next) => {
          if (next) worker.tasks = next
          else delete worker.tasks
        }
      })
    }
  }
  for (const item of snapshot.items ?? []) {
    if (!item?.tasks) continue
    slots.push({
      key: 'tasks',
      source: 'item',
      active: ACTIVE_ITEM_STATUSES.has(item.status),
      updatedAtMs: taskChecklistUpdatedAt(item.tasks),
      order: order++,
      get: () => item.tasks,
      set: (next) => {
        if (next) item.tasks = next
        else delete item.tasks
      }
    })
  }
  return slots
}

function taskChecklistSlotBytes(
  key: TaskChecklistSlot['key'],
  checklist: SessionTaskChecklist | undefined
): number {
  if (!checklist) return 0
  return utf8ByteLength(JSON.stringify({ [key]: checklist }))
}

function taskChecklistSlotsBytes(slots: readonly TaskChecklistSlot[]): number {
  let total = 0
  for (const slot of slots) total += taskChecklistSlotBytes(slot.key, slot.get())
  return total
}

function taskChecklistDemotionOrder(
  slots: readonly TaskChecklistSlot[]
): TaskChecklistSlot[] {
  return [...slots].sort(
    (a, b) =>
      Number(a.active) - Number(b.active) ||
      a.updatedAtMs - b.updatedAtMs ||
      b.order - a.order
  )
}

function taskChecklistSummary(checklist: SessionTaskChecklist): SessionTaskChecklist {
  return {
    done: checklist.done,
    total: checklist.total,
    ...(checklist.currentTitle !== undefined ? { currentTitle: checklist.currentTitle } : {}),
    summaryOnly: true,
    ...(typeof checklist.updatedAtMs === 'number' && Number.isFinite(checklist.updatedAtMs)
      ? { updatedAtMs: checklist.updatedAtMs }
      : {}),
    ...(checklist.source ? { source: checklist.source } : {})
  }
}

/** Bytes UTF-8 somados de todos os checklists anexados ao snapshot (medida conservadora). */
export function taskChecklistBlockBytes(snapshot: TelemetrySnapshot): number {
  return taskChecklistSlotsBytes(collectTaskChecklistSlots(snapshot))
}

/**
 * Garante o teto global do bloco de checklists (32 KiB UTF-8): prioriza sessões ativas/bots e
 * itens ativos e mais recentes (`updatedAtMs` desc), rebaixando os demais para resumo leve
 * (`summaryOnly: true`, sem `steps`/`truncated`) e, se ainda exceder, removendo os de menor
 * prioridade até caber. Não muta a entrada quando nada precisa mudar.
 */
export function enforceTaskChecklistBudget(
  snapshot: TelemetrySnapshot,
  maxBytes = MAX_TASK_CHECKLIST_BLOCK_BYTES
): TelemetrySnapshot {
  const limit =
    typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes >= 0
      ? Math.floor(maxBytes)
      : MAX_TASK_CHECKLIST_BLOCK_BYTES
  const initialSlots = collectTaskChecklistSlots(snapshot)
  if (initialSlots.length === 0) return snapshot
  if (taskChecklistSlotsBytes(initialSlots) <= limit) return snapshot
  let next: TelemetrySnapshot
  try {
    next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
  } catch {
    return snapshot
  }
  const slots = collectTaskChecklistSlots(next)
  let total = taskChecklistSlotsBytes(slots)
  const order = taskChecklistDemotionOrder(slots)
  for (const slot of order) {
    const current = slot.get()
    if (!current || current.summaryOnly === true) continue
    const before = taskChecklistSlotBytes(slot.key, current)
    slot.set(taskChecklistSummary(current))
    total -= before - taskChecklistSlotBytes(slot.key, slot.get())
    if (total <= limit) return next
  }
  for (const slot of order) {
    const current = slot.get()
    if (!current) continue
    total -= taskChecklistSlotBytes(slot.key, current)
    slot.set(undefined)
    if (total <= limit) break
  }
  return next
}

function taskChecklistBudgetDemotionOrder(
  slots: readonly TaskChecklistSlot[]
): TaskChecklistSlot[] {
  const rank = (slot: TaskChecklistSlot): number => {
    if (slot.source === 'recent') return 0
    if (slot.source === 'home' && !slot.active) return 1
    if (!slot.active) return 2
    if (slot.source === 'home') return 3
    return 4
  }
  return [...slots].sort(
    (a, b) => rank(a) - rank(b) || a.updatedAtMs - b.updatedAtMs || b.order - a.order
  )
}

function demoteTaskChecklistsToFit(
  snapshot: TelemetrySnapshot,
  maxBytes: number
): TelemetrySnapshot {
  const initialSlots = collectTaskChecklistSlots(snapshot)
  if (
    !initialSlots.some((slot) => {
      const current = slot.get()
      return Boolean(current) && current?.summaryOnly !== true
    })
  ) {
    return snapshot
  }
  let next: TelemetrySnapshot
  try {
    next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
  } catch {
    return snapshot
  }
  let bytes = snapshotBytesOf(next)
  if (bytes <= maxBytes) return snapshot
  for (const slot of taskChecklistBudgetDemotionOrder(collectTaskChecklistSlots(next))) {
    const current = slot.get()
    if (!current || current.summaryOnly === true) continue
    const before = taskChecklistSlotBytes(slot.key, current)
    slot.set(taskChecklistSummary(current))
    bytes -= before - taskChecklistSlotBytes(slot.key, slot.get())
    if (bytes <= maxBytes) return next
  }
  return next
}

function pruneTaskChecklistsToFit(snapshot: TelemetrySnapshot, maxBytes: number): void {
  const slots = collectTaskChecklistSlots(snapshot)
  if (slots.length === 0) return
  let bytes = snapshotBytesOf(snapshot)
  if (bytes <= maxBytes) return
  for (const slot of taskChecklistDemotionOrder(slots)) {
    if (!slot.get()) continue
    slot.set(undefined)
    bytes = snapshotBytesOf(snapshot)
    if (bytes <= maxBytes) return
  }
}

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

const ITEM_COMPACTION_PRIORITY: Record<string, number> = {
  'needs-you': 0,
  blocked: 1,
  'in-progress': 2,
  reviewing: 3,
  waiting: 4,
  planned: 5,
  done: 6
}

function pruneTimelineNodes(
  nodes: ItemTimelineNode[],
  max: number
): ItemTimelineNode[] {
  if (nodes.length <= max) return nodes
  const ordered = [...nodes].sort((a, b) => a.order - b.order)
  const ownerNodes = ordered.filter((node) => node.kind === 'owner')
  const rest = ordered.filter((node) => node.kind !== 'owner')
  const slots = Math.max(0, max - ownerNodes.length)
  const picked = new Set<ItemTimelineNode>([
    ...ownerNodes.slice(0, max),
    ...rest.slice(-slots)
  ])
  return ordered.filter((node) => picked.has(node))
}

function pruneCollectionByPriority<T>(
  values: T[],
  max: number,
  rank: (value: T) => number
): T[] {
  if (values.length <= max) return values
  const keep = new Set<T>(
    values
      .map((value, index) => ({ value, index }))
      .sort((a, b) => rank(a.value) - rank(b.value) || a.index - b.index)
      .slice(0, max)
      .map((entry) => entry.value)
  )
  return values.filter((value) => keep.has(value))
}

function truncateForCap(value: string, cap: number, required: boolean): string | undefined {
  if (!required && cap <= 0) return undefined
  const effective = required ? Math.max(16, cap) : cap
  if (value.length <= effective) return value
  if (effective <= 1) return '…'
  return `${value.slice(0, effective - 1)}…`
}

function compactRecordText(
  record: Record<string, unknown>,
  key: string,
  cap: number,
  required = false
): void {
  const value = record[key]
  if (typeof value !== 'string') return
  const next = truncateForCap(value, cap, required)
  if (next === undefined) {
    delete record[key]
    return
  }
  if (next !== value) record[key] = next
}

function trimRoundSeriesForBudget(value: unknown, max: number): void {
  if (!value || typeof value !== 'object' || max < 0) return
  const series = value as { rounds?: unknown }
  if (!Array.isArray(series.rounds)) return
  if (max === 0) {
    series.rounds = []
    return
  }
  if (series.rounds.length <= max) return
  series.rounds = series.rounds.slice(-max)
}

const PNG_DATA_URL_PREFIX = 'data:image/png;base64,'
const AVATAR_SHRINK_CACHE_MAX = 96
const shrunkAvatarCache = new Map<string, string>()

function shrinkAvatarDataUrl(src: string, maxPx: number): string {
  if (!src.startsWith(PNG_DATA_URL_PREFIX)) return src
  const cacheKey = `${maxPx}:${src}`
  const cached = shrunkAvatarCache.get(cacheKey)
  if (cached !== undefined) return cached
  let result = src
  try {
    const image = decodePng(Buffer.from(src.slice(PNG_DATA_URL_PREFIX.length), 'base64'))
    if (Math.max(image.width, image.height) > maxPx) {
      result = `${PNG_DATA_URL_PREFIX}${encodePng(downscale(image, maxPx)).toString('base64')}`
    }
  } catch {
    result = src
  }
  if (shrunkAvatarCache.size >= AVATAR_SHRINK_CACHE_MAX) {
    const oldest = shrunkAvatarCache.keys().next().value
    if (oldest !== undefined) shrunkAvatarCache.delete(oldest)
  }
  shrunkAvatarCache.set(cacheKey, result)
  return result
}

function shrinkBotAvatars(bots: readonly BotNode[] | undefined, maxPx: number): void {
  for (const bot of bots ?? []) {
    const avatar = bot.avatar
    if (!avatar || avatar.kind !== 'data' || typeof avatar.src !== 'string') continue
    const next = shrinkAvatarDataUrl(avatar.src, maxPx)
    if (next !== avatar.src) avatar.src = next
  }
}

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

export const MAX_SNAPSHOT_BYTES = 256 * 1024
export const SAFE_SNAPSHOT_BYTES = Math.floor(MAX_SNAPSHOT_BYTES * 0.8)
const MIN_HARD_CAP_BUDGET_BYTES = 16 * 1024

export interface SnapshotBudgetResult {
  snapshot: TelemetrySnapshot
  /** Tamanho UTF-8 do JSON serializado depois da compactação. */
  bytes: number
  compacted: boolean
  withinBudget: boolean
}

/** Remove referências pesadas residuais de avatar (legado) sem tocar nos avatares dos bots. */
function stripResidualAvatarRefs(snapshot: TelemetrySnapshot): {
  snapshot: TelemetrySnapshot
  changed: boolean
} {
  let changed = false
  let next = snapshot
  const ensureClone = () => {
    if (next === snapshot) next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
  }
  if (snapshot.sessionBots && typeof snapshot.sessionBots === 'object') {
    for (const [key, ref] of Object.entries(snapshot.sessionBots)) {
      if (!ref || typeof ref !== 'object') continue
      if (!Object.prototype.hasOwnProperty.call(ref, 'avatar')) continue
      ensureClone()
      delete (next.sessionBots[key] as unknown as Record<string, unknown>).avatar
      changed = true
    }
  }
  for (const bot of snapshot.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      if (!worker || typeof worker !== 'object') continue
      if (!Object.prototype.hasOwnProperty.call(worker, 'parentBotAvatar')) continue
      ensureClone()
      const targetBot = next.bots.find((candidate) => candidate.id === bot.id)
      const targetWorker = targetBot?.activeWorkers.find(
        (candidate) => candidate.dispatchId === worker.dispatchId
      )
      if (targetWorker) {
        delete (targetWorker as unknown as Record<string, unknown>).parentBotAvatar
      }
      changed = true
    }
  }
  return { snapshot: next, changed }
}

function snapshotBytesOf(snapshot: TelemetrySnapshot): number {
  return utf8ByteLength(JSON.stringify(snapshot))
}

function stripWorkerOverviewCopies(snapshot: TelemetrySnapshot): void {
  for (const bot of snapshot.bots ?? []) {
    if (bot.recentNonHomeChat?.rounds) {
      bot.recentNonHomeChat.rounds = roundSeriesSummary(bot.recentNonHomeChat.rounds)
    }
    for (const worker of bot.activeWorkers ?? []) {
      const record = worker as unknown as Record<string, unknown>
      delete record.parentBotAvatar
      const usage = worker.usage
      if (!usage) continue
      if (worker.rounds && usage.rounds) delete usage.rounds
      if (worker.tokens && usage.tokens) delete usage.tokens
    }
  }
}

function trimSessionBotsTo(snapshot: TelemetrySnapshot, max: number): void {
  const entries = Object.entries(snapshot.sessionBots ?? {})
  if (entries.length <= max) return
  entries.sort(
    (a, b) =>
      (b[1]?.lastSeenAtMs ?? 0) - (a[1]?.lastSeenAtMs ?? 0) || a[0].localeCompare(b[0])
  )
  snapshot.sessionBots = Object.fromEntries(entries.slice(0, Math.max(0, max)))
}

function trimActivityFeedTo(snapshot: TelemetrySnapshot, max: number): void {
  if (!Array.isArray(snapshot.activityFeed)) return
  if (max <= 0) {
    delete snapshot.activityFeed
    return
  }
  if (snapshot.activityFeed.length > max) snapshot.activityFeed = snapshot.activityFeed.slice(0, max)
}

function trimWarningsTo(snapshot: TelemetrySnapshot, max: number): void {
  if (!Array.isArray(snapshot.warnings) || snapshot.warnings.length <= max) return
  snapshot.warnings = snapshot.warnings.slice(-max)
}

function trimToolLogsTo(snapshot: TelemetrySnapshot, max: number): void {
  for (const bot of snapshot.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      if (!worker.toolLog) continue
      if (max <= 0) {
        delete worker.toolLog
        continue
      }
      if (worker.toolLog.entries.length > max) {
        worker.toolLog.entries = worker.toolLog.entries.slice(0, max)
      }
    }
  }
}

function trimTimelineNodesTo(snapshot: TelemetrySnapshot, max: number): void {
  for (const item of snapshot.items ?? []) {
    if (!item.timelineNodes) continue
    if (max <= 0) {
      delete item.timelineNodes
      continue
    }
    if (item.timelineNodes.length > max) {
      item.timelineNodes = pruneTimelineNodes(item.timelineNodes, max)
    }
  }
}

function trimEdgesTo(snapshot: TelemetrySnapshot, max: number): void {
  if (!Array.isArray(snapshot.edges) || snapshot.edges.length <= max) return
  snapshot.edges =
    max <= 0
      ? []
      : pruneCollectionByPriority(snapshot.edges, max, (edge) => (edge.active ? 0 : 1e9))
}

function trimItemUsageRoundsTo(snapshot: TelemetrySnapshot, max: number): void {
  for (const item of snapshot.items ?? []) {
    trimRoundSeriesForBudget(item.usage?.principal?.rounds, max)
    for (const dispatch of Object.values(item.usage?.dispatches ?? {})) {
      trimRoundSeriesForBudget(dispatch?.rounds, max)
    }
    for (const session of item.usage?.delegatedSessions ?? []) {
      trimRoundSeriesForBudget(session?.rounds, max)
    }
  }
}

function trimWorkerRoundsTo(snapshot: TelemetrySnapshot, max: number): void {
  for (const bot of snapshot.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      trimRoundSeriesForBudget(worker.rounds, max)
      trimRoundSeriesForBudget(worker.usage?.rounds, max)
    }
  }
}

function trimAllRoundSeriesTo(snapshot: TelemetrySnapshot, max: number): void {
  for (const bot of snapshot.bots ?? []) {
    trimRoundSeriesForBudget(bot.chatRounds, max)
    trimRoundSeriesForBudget(bot.recentNonHomeChat?.rounds, max)
  }
  trimWorkerRoundsTo(snapshot, max)
  trimItemUsageRoundsTo(snapshot, max)
}

const ITEM_LIGHT_OPTIONAL_FIELDS = [
  'repoName',
  'chatTitle',
  'linkedWorkspaceLabel',
  'linkedWorkspaceBranch',
  'linkedWorkspaceIdentityKey',
  'linkedWorkspaceHostId',
  'linkedWorkspacePath',
  'originLabel',
  'originRequester',
  'originDirect',
  'originVia',
  'assigneeBotName',
  'handoffTargetName',
  'handoffTargetBotId',
  'linkedPrChecks',
  'linkedPrReview',
  'linkedPrState',
  'linkedPrRef'
]

function stripItemLightFields(snapshot: TelemetrySnapshot): void {
  for (const item of snapshot.items ?? []) {
    const record = item as unknown as Record<string, unknown>
    for (const key of ITEM_LIGHT_OPTIONAL_FIELDS) delete record[key]
  }
}

function compactTextsTo(snapshot: TelemetrySnapshot, cap: number): void {
  for (const bot of snapshot.bots ?? []) {
    const botRecord = bot as unknown as Record<string, unknown>
    compactRecordText(botRecord, 'roleLabel', cap, true)
    compactRecordText(botRecord, 'chatLastAsked', cap)
    for (const worker of bot.activeWorkers ?? []) {
      const workerRecord = worker as unknown as Record<string, unknown>
      compactRecordText(workerRecord, 'title', cap, true)
      compactRecordText(workerRecord, 'workspaceLabel', cap, true)
      for (const key of ['progressHint', 'toolInput', 'lastMessage', 'failureSummary', 'itemTitle', 'currentTool']) {
        compactRecordText(workerRecord, key, cap)
      }
      for (const child of worker.children ?? []) {
        const childRecord = child as unknown as Record<string, unknown>
        compactRecordText(childRecord, 'name', cap, true)
        compactRecordText(childRecord, 'toolInput', cap)
      }
    }
  }
  for (const item of snapshot.items ?? []) {
    const itemRecord = item as unknown as Record<string, unknown>
    compactRecordText(itemRecord, 'title', cap, true)
    compactRecordText(itemRecord, 'nextStepLabel', cap, true)
    compactRecordText(itemRecord, 'ownerBotName', cap, true)
    for (const key of [
      'waitingReason',
      'waitText',
      'question',
      'questionPreview',
      'description',
      'doneMeans',
      'lastWorkerState'
    ]) {
      compactRecordText(itemRecord, key, cap)
    }
  }
}

function stripWorkerSecondaryFields(snapshot: TelemetrySnapshot): void {
  for (const bot of snapshot.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      const record = worker as unknown as Record<string, unknown>
      for (const key of [
        'children',
        'usage',
        'toolLog',
        'rounds',
        'tokens',
        'toolInput',
        'currentTool',
        'lastMessage',
        'failureSummary',
        'attentionCategories',
        'prompt',
        'handle',
        'terminal',
        'hostDetail',
        'worktreeBranch',
        'worktreeIdentityKey',
        'worktreeExists'
      ]) {
        delete record[key]
      }
    }
  }
}

function stripBotSecondaryFields(snapshot: TelemetrySnapshot): void {
  for (const bot of snapshot.bots ?? []) {
    const record = bot as unknown as Record<string, unknown>
    for (const key of [
      'chatLastAsked',
      'latestChat',
      'linked',
      'hostDetail',
      'launchModel',
      'launchEffort',
      'effort',
      'effortSource',
      'rawAgent',
      'modelStatus',
      'modelContextLimit',
      'chatTokens',
      'chatUsageId',
      'chatTelemetryAvailable',
      'chatLastActivityAtMs',
      'chatScopeLabel',
      'hasLocalTelemetry',
      'lastActivityAtMs',
      'lastActivityAt',
      'liveProvider'
    ]) {
      delete record[key]
    }
  }
}

function pruneItemsToFit(snapshot: TelemetrySnapshot, maxBytes: number): void {
  const original = snapshot.items
  if (!Array.isArray(original) || original.length <= 1) return
  const ordered = [...original].sort(
    (a, b) =>
      (ITEM_COMPACTION_PRIORITY[a.status] ?? 9) - (ITEM_COMPACTION_PRIORITY[b.status] ?? 9) ||
      (Number.isFinite(b.updatedAtMs) ? b.updatedAtMs : 0) -
        (Number.isFinite(a.updatedAtMs) ? a.updatedAtMs : 0) ||
      a.number - b.number
  )
  let low = 0
  let high = ordered.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    const keep = new Set(ordered.slice(0, middle))
    snapshot.items = original.filter((item) => keep.has(item))
    if (snapshotBytesOf(snapshot) <= maxBytes) low = middle
    else high = middle - 1
  }
  const keep = new Set(ordered.slice(0, low))
  snapshot.items = original.filter((item) => keep.has(item))
}

function minimizeSnapshotShell(snapshot: TelemetrySnapshot): void {
  snapshot.sessionBots = {}
  snapshot.edges = []
  delete snapshot.activityFeed
  delete snapshot.diagnostics
  snapshot.bots = (snapshot.bots ?? []).map((bot) => ({
    id: bot.id,
    folder: bot.folder,
    name: bot.name,
    roleLabel: bot.roleLabel,
    agent: bot.agent,
    modelLabel: bot.modelLabel,
    avatar: bot.avatar,
    accentHex: bot.accentHex,
    liveState: bot.liveState,
    activeChatsCount: bot.activeChatsCount,
    activeWorkers: (bot.activeWorkers ?? []).map((worker) => ({
      dispatchId: worker.dispatchId,
      taskId: worker.taskId,
      parentBotId: worker.parentBotId,
      parentBotName: worker.parentBotName,
      agent: worker.agent,
      agentIconSrc: worker.agentIconSrc,
      modelLabel: worker.modelLabel,
      host: worker.host,
      workspaceLabel: worker.workspaceLabel,
      state: worker.state,
      startedAtMs: worker.startedAtMs,
      ...(worker.kind ? { kind: worker.kind } : {}),
      ...(worker.homeChat === true ? { homeChat: true } : {}),
      ...(worker.creatorSessionId ? { creatorSessionId: worker.creatorSessionId } : {}),
      ...(worker.title ? { title: worker.title } : {}),
      ...(worker.chatId ? { chatId: worker.chatId } : {})
    })),
    openItemsCount: bot.openItemsCount,
    needsYouCount: bot.needsYouCount,
    ...(bot.hostId ? { hostId: bot.hostId } : {}),
    ...(bot.hostKind ? { hostKind: bot.hostKind } : {}),
    ...(bot.hostEnvironment ? { hostEnvironment: bot.hostEnvironment } : {}),
    ...(bot.paused === true ? { paused: true } : {})
  }))
  snapshot.items = (snapshot.items ?? []).map((item) => ({
    number: item.number,
    title: item.title,
    ownerBotId: item.ownerBotId,
    ownerBotName: item.ownerBotName,
    currentStage: item.currentStage,
    nextStepLabel: item.nextStepLabel,
    status: item.status,
    progressPct: item.progressPct,
    linkedDispatches: item.linkedDispatches ?? [],
    updatedAtMs: item.updatedAtMs,
    ...(item.questionPreview ? { questionPreview: item.questionPreview } : {}),
    ...(item.chatId ? { chatId: item.chatId } : {})
  }))
}

function pruneBotsToFit(snapshot: TelemetrySnapshot, maxBytes: number): void {
  const original = snapshot.bots ?? []
  if (original.length <= 1) return
  const ordered = [...original].sort((a, b) => {
    const score = (bot: BotNode): number =>
      (bot.needsYouCount > 0 ? 0 : 1e12) +
      (bot.activeWorkers.length > 0 ? 0 : 1e11) +
      (bot.liveState !== 'idle' ? 0 : 1e10) -
      (bot.lastActivityAtMs ?? 0)
    return score(a) - score(b) || a.id.localeCompare(b.id)
  })
  let low = 1
  let high = ordered.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    const keep = new Set(ordered.slice(0, middle))
    snapshot.bots = original.filter((bot) => keep.has(bot))
    const keptIds = new Set(snapshot.bots.map((bot) => bot.id))
    snapshot.items = (snapshot.items ?? []).filter((item) => keptIds.has(item.ownerBotId))
    if (snapshotBytesOf(snapshot) <= maxBytes) low = middle
    else high = middle - 1
  }
  const keep = new Set(ordered.slice(0, low))
  snapshot.bots = original.filter((bot) => keep.has(bot))
  const keptIds = new Set(snapshot.bots.map((bot) => bot.id))
  snapshot.items = (snapshot.items ?? []).filter((item) => keptIds.has(item.ownerBotId))
}

function compactSnapshotToHardBudget(
  snapshot: TelemetrySnapshot,
  maxBytes: number,
  goalBytes: number
): SnapshotBudgetResult {
  const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
  let bytes = snapshotBytesOf(next)
  const done = (): SnapshotBudgetResult => ({
    snapshot: next,
    bytes,
    compacted: true,
    withinBudget: bytes <= maxBytes
  })
  if (bytes <= goalBytes) return done()
  const step = (mutate: () => void): boolean => {
    mutate()
    bytes = snapshotBytesOf(next)
    return bytes <= goalBytes
  }
  if (step(() => pruneTaskChecklistsToFit(next, goalBytes))) return done()
  if (step(() => stripWorkerOverviewCopies(next))) return done()
  if (step(() => shrinkBotAvatars(next.bots, 24))) return done()
  if (step(() => trimSessionBotsTo(next, 24))) return done()
  if (step(() => trimActivityFeedTo(next, 2))) return done()
  if (step(() => trimToolLogsTo(next, 0))) return done()
  if (step(() => trimTimelineNodesTo(next, 2))) return done()
  if (step(() => trimEdgesTo(next, 100))) return done()
  if (step(() => stripItemLightFields(next))) return done()
  if (step(() => compactTextsTo(next, 48))) return done()
  if (step(() => trimItemUsageRoundsTo(next, 8))) return done()
  if (step(() => trimWorkerRoundsTo(next, 8))) return done()
  if (step(() => shrinkBotAvatars(next.bots, 16))) return done()
  if (step(() => trimSessionBotsTo(next, 8))) return done()
  if (step(() => trimTimelineNodesTo(next, 0))) return done()
  if (step(() => compactTextsTo(next, 32))) return done()
  if (step(() => trimItemUsageRoundsTo(next, 4))) return done()
  if (step(() => trimWorkerRoundsTo(next, 4))) return done()
  if (step(() => pruneItemsToFit(next, maxBytes))) return done()
  if (step(() => trimItemUsageRoundsTo(next, 0))) return done()
  if (step(() => trimWorkerRoundsTo(next, 0))) return done()
  if (step(() => stripWorkerSecondaryFields(next))) return done()
  if (step(() => stripBotSecondaryFields(next))) return done()
  if (step(() => trimActivityFeedTo(next, 0))) return done()
  if (step(() => trimWarningsTo(next, 8))) return done()
  if (step(() => trimSessionBotsTo(next, 0))) return done()
  if (step(() => trimEdgesTo(next, 0))) return done()
  if (step(() => compactTextsTo(next, 16))) return done()
  if (step(() => trimAllRoundSeriesTo(next, 8))) return done()
  if (step(() => trimAllRoundSeriesTo(next, 4))) return done()
  if (step(() => trimAllRoundSeriesTo(next, 1))) return done()
  if (step(() => minimizeSnapshotShell(next))) return done()
  if (step(() => pruneItemsToFit(next, maxBytes))) return done()
  if (step(() => pruneBotsToFit(next, maxBytes))) return done()
  return done()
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
    const chatWorkspaceIds = new Map(workspaceBySessionId)
    for (const worker of bot.activeWorkers) {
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
