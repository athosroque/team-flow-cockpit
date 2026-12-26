// Worker do Team Flow Cockpit (trusted-worker). Agrega bots (~/.orca/bots), itens e workers
// (CLI `orca ... --json`, com cache), monta o snapshot via graph-builder e alimenta os painéis,
// a barra de status e as notificações. A ativação NÃO chama o CLI: o primeiro snapshot só é
// montado no primeiro uso (request, evento, comando ou timer de segurança).
import { existsSync } from 'node:fs'
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
import {
  clearAvatarCache,
  isIgnoredBot,
  loadBotRecords,
  mergeBotRecords,
  modelLabelFor,
  modelSourceForLaunch
} from './data/bot-fs-reader'
import { readModelContextLimits } from './data/model-context'
import { loadLocalOverlay } from './data/local-overlay'
import {
  loadRemoteBotRecords,
  type RemoteAvatarErrorInfo
} from './data/remote-bot-avatars'
import {
  buildSnapshot,
  compactSnapshotToByteBudget,
  extractWireSnapshotAndColdStores,
  isActiveWorker,
  itemCompositeKey,
  MAX_SNAPSHOT_BYTES,
  modelChatForBotProvider,
  readActivityDetailResponse,
  readItemDetailsResponse,
  utf8ByteLength
} from './data/graph-builder'
import { toJsonSnapshot } from './data/json-snapshot'
import {
  clearOpencodeConfigCache,
  readOpencodeGlobalModel
} from './data/opencode-config'
import {
  botServerLabel,
  createBridge,
  CLI_CONCURRENCY,
  MAX_WORKER_LIST_PAGES,
  mapWithConcurrency,
  WORKER_LIST_PAGE_SIZE,
  type BotListEntry,
  type CliScope,
  type OrcaCliBridge
} from './data/orca-cli-bridge'
import {
  filterDoneHistoryItems,
  normalizeDoneHistoryItems,
  normalizeDoneHistoryWindow
} from './data/done-history'
import { extractOrcaSessionIds, normalizeOrcaSessionId } from './data/orca-session'
import {
  clearLocalUsageCaches,
  emptyLocalUsageSnapshot,
  getCachedAntigravityTranscriptPath,
  getCachedOpenCodeMessageId,
  openLocalOpencodeReadOnly,
  readLocalUsage,
  resolveAntigravityTranscriptPath,
  type LocalUsageReadOptions
} from './data/local-usage'
import {
  RoundDetailsMemoryCache,
  TranscriptIndexCache,
  readRoundDetails,
  type RoundDetailsRequest,
  type RoundDetailsResponse,
  type RoundDetailsSqliteDatabase
} from './data/round-details-reader'
import type { ActivityFeedWorkerMeta } from './data/activity-feed'
import { applyLocalUsageToDoneHistory } from './data/usage-enrich'
import {
  applySessionBotOwnersToDelegatedSessions,
  normalizeSessionBotKey,
  type DelegatedSessionBotOwner
} from './data/item-flow'
import { getPanelStrings, resolvePanelLocale } from './data/i18n'
import { WorkerAlertTracker, type WorkerAlertEvent } from './data/worker-alerts'
import { goHomeBack, openBot, openWorkspace, type OpenHost } from './data/open-actions'
import { focusWorkerTerminal, peekWorkerTerminal } from './data/terminal-peek'
import { readWorkerReport } from './data/worker-report-reader'
import { readItemInsights } from './data/item-insights-reader'
import { compactModelLabel, resolveThresholds } from './data/view-helpers'
import {
  buildMemoryDiagnosticsResult,
  createSystemMetricsCollector,
  memoryDiagnosticsFailureSide,
  memoryDiagnosticsSide
} from './data/system-metrics'
import type {
  BotFsRecord,
  BotMeta,
  BotNode,
  BotStaticAssetsPayload,
  DoneHistoryItem,
  DoneHistoryResult,
  DoneHistoryWindow,
  ItemDetailsPayload,
  LocalOverlay,
  LocalUsageSnapshot,
  MemoryDiagnosticsSide,
  PanelLanguageSetting,
  RawAgentInfo,
  RawBotChat,
  RawItem,
  SessionModelInfo,
  RawWorker,
  RawWorktree,
  RawWorktreeAgent,
  SnapshotDegradation,
  TelemetryAlertsState,
  TelemetrySnapshot,
  WorkerShowInfo
} from './types'

export const MAX_POST_BYTES = MAX_SNAPSHOT_BYTES
export const MAX_WORKER_SHOWS = 6
/** Teto suave de `bot chats` para bots não vivos (bots vivos nunca são cortados). */
export const MAX_BOT_CHATS = 24
const DEBOUNCE_MS = 350
const EVENT_COALESCE_MS = 4_000
const DEFAULT_REFRESH_SECONDS = 15
const DEFAULT_TARGET_ENVIRONMENT = 'local'

const bridge = createBridge()
const systemMetrics = createSystemMetricsCollector()
const workerAlertTracker = new WorkerAlertTracker()
const roundDetailsMemoryCache = new RoundDetailsMemoryCache()
const transcriptIndexCache = new TranscriptIndexCache()

let cached: TelemetrySnapshot | null = null
let cachedWire: TelemetrySnapshot | null = null
let latestSnapshot: TelemetrySnapshot | null = null
let latestBotAssets: BotStaticAssetsPayload | null = null
let latestActivityDetails = new Map<string, string>()
let latestItemDetails = new Map<string, ItemDetailsPayload>()
/** Mapa completo `sessionId -> bot` do último gather, antes do orçamento podar `sessionBots`. */
let lastFullSessionBots: TelemetrySnapshot['sessionBots'] | null = null
let revision = 0
/** Geração do ciclo de vida; incrementa em `deactivate()`/`activate()` para barrar pushes antigos. */
let generation = 0
let lastSignature = ''
let refreshing: Promise<TelemetrySnapshot> | null = null
let forcePending = false
let pendingEventRefresh = false
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let eventWindowStartedAt: number | null = null
let lastEventRefreshAt = 0
let timer: ReturnType<typeof setTimeout> | null = null
let timerStarted = false
let refreshSeconds = DEFAULT_REFRESH_SECONDS
/** Chaves compostas `(host/scope, número)` needs-you já vistas; null no primeiro snapshot. */
let previousNeedsYou: Set<string> | null = null
let lastActiveWorkers = 0
let pendingWarnings: string[] = []
let disposables: Array<{ dispose(): void }> = []

const REMOTE_AVATAR_ERROR_LOG_THROTTLE_MS = 60_000
const MAX_REMOTE_AVATAR_ERROR_KEYS = 32
const remoteAvatarErrorLogTimes = new Map<string, number>()

/** Caminho local de um id composto de worktree (`id::C:/path` ou path absoluto). */
export function worktreePathFromId(value: string | null | undefined): string {
  const raw = (value ?? '').trim()
  if (!raw) return ''
  const sep = raw.indexOf('::')
  if (sep >= 0) return raw.slice(sep + 2).trim()
  return /^[A-Za-z]:[\\/]|^\//.test(raw) ? raw : ''
}

function safePathExists(candidate: string): boolean {
  try {
    return Boolean(candidate) && existsSync(candidate)
  } catch {
    return false
  }
}

/** Confere no disco local (nunca em host remoto) se a worktree ainda existe. */
function annotateWorktreesDisk(trees: RawWorktree[]): RawWorktree[] {
  return trees.map((tree) => {
    const hostId = (tree.hostId ?? '').trim().toLowerCase()
    const remote = tree.hostLabel === 'SSH' || (hostId !== '' && hostId !== 'local')
    if (remote) return tree
    const candidate = worktreePathFromId(tree.path) || worktreePathFromId(tree.worktreeId)
    if (!candidate) return tree
    return { ...tree, pathExists: safePathExists(candidate) }
  })
}

function annotateWorkersDisk(workers: RawWorker[]): RawWorker[] {
  return workers.map((worker) => {
    const hostId = (worker.hostId ?? '').trim().toLowerCase()
    const host = (worker.host ?? '').trim().toLowerCase()
    const remote =
      worker.hostLabel === 'SSH' ||
      (hostId !== '' && hostId !== 'local') ||
      (host !== '' && host !== 'local')
    if (remote) return worker
    const candidate = worktreePathFromId(worker.workspace)
    if (!candidate) return worker
    return { ...worker, workspacePathExists: safePathExists(candidate) }
  })
}

function annotateDoneHistoryDisk(items: DoneHistoryResult['items']): DoneHistoryResult['items'] {
  return items.map((item) => {
    if (item.hostKind === 'ssh') return item
    const candidate =
      worktreePathFromId(item.linkedWorkspacePath) || worktreePathFromId(item.linkedWorkspaceId)
    if (!candidate) return item
    return { ...item, linkedWorkspaceExists: safePathExists(candidate) }
  })
}

/**
 * Loga falhas de SSH dos avatares remotos com throttle por alvo/etapa para visibilidade
 * no `orca.log` sem spam a cada ciclo de polling.
 */
function reportRemoteAvatarError(orca: OrcaWorkerApi, info: RemoteAvatarErrorInfo): void {
  const now = Date.now()
  const key = `${info.target}:${info.stage}`
  const last = remoteAvatarErrorLogTimes.get(key)
  if (last !== undefined && now - last < REMOTE_AVATAR_ERROR_LOG_THROTTLE_MS) return
  remoteAvatarErrorLogTimes.delete(key)
  remoteAvatarErrorLogTimes.set(key, now)
  while (remoteAvatarErrorLogTimes.size > MAX_REMOTE_AVATAR_ERROR_KEYS) {
    const oldest = remoteAvatarErrorLogTimes.keys().next()
    if (oldest.done) break
    remoteAvatarErrorLogTimes.delete(oldest.value)
  }
  const stageLabel = info.stage === 'metadata' ? 'metadados' : 'avatares'
  try {
    orca.log(`Avatares remotos (${info.target} · ${stageLabel}): ${info.message}`)
  } catch {
    // Log do host indisponível: diagnóstico opcional não pode derrubar o gather.
  }
}

/** Chave estável para deduplicar warnings pendentes sem depender de contagens voláteis. */
function pendingWarningKey(warning: string): string {
  if (warning.startsWith('Snapshot excede o limite de ')) return 'snapshot-overflow'
  if (warning.startsWith('Snapshot compactado para caber')) return 'snapshot-compaction'
  return warning
}

function rememberPendingWarning(warning: string): void {
  const key = pendingWarningKey(warning)
  const existing = pendingWarnings.findIndex((entry) => pendingWarningKey(entry) === key)
  if (existing >= 0) {
    pendingWarnings[existing] = warning
    return
  }
  pendingWarnings.push(warning)
}

export interface Settings {
  refreshIntervalSeconds: number
  notifyOnNeedsYou: boolean
  showDoneHours: number
  targetEnvironment: string
  includeLocalBots: boolean
  remoteLabel: string
  ownerName: string
  /** Caminho explícito opcional do overlay local (desligado/vazio por padrão). */
  localOverlayPath?: string
  /** Alias legado tolerado para compatibilidade com testes/instalações antigas. */
  localConfigPath?: string
  /** Caminho opcional do executável do Orca CLI (vazio = auto-detectar). */
  cliPath?: string
  /** Idioma do painel (`auto` | `en` | `pt-BR`). */
  language?: PanelLanguageSetting
  /** Limiar percentual de memória para alerta; ausente permite overlay/default. */
  memoryWarnPct?: number
  /** Limiar percentual de memória para perigo; ausente permite overlay/default. */
  memoryDangerPct?: number
  /** Segundos sem saída para marcar worker vivo como parado; ausente permite overlay/default. */
  staleOutputSeconds?: number
  /** Notificação desktop opt-in para falha real/bloqueio de permissão de worker. */
  notifyOnWorkerFailure?: boolean
  /** Notificação desktop opt-in para worker vivo sem saída acima do limiar. */
  notifyOnStaleWorker?: boolean
}

function normalizeLanguageSetting(value: unknown): PanelLanguageSetting {
  if (value === 'en' || value === 'pt-BR' || value === 'auto') return value
  return 'auto'
}

function finiteSettingNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export async function readSettings(orca: OrcaWorkerApi): Promise<Settings> {
  let raw: Record<string, unknown> = {}
  try {
    const loaded = (await orca.settings.get()) as unknown
    raw = loaded && typeof loaded === 'object' && !Array.isArray(loaded)
      ? (loaded as Record<string, unknown>)
      : {}
  } catch {
    raw = {}
  }
  const interval = Number(raw.refreshIntervalSeconds)
  const localOverlayPath =
    typeof raw.localOverlayPath === 'string' && raw.localOverlayPath.trim()
      ? raw.localOverlayPath.trim()
      : typeof raw.localConfigPath === 'string'
        ? raw.localConfigPath.trim()
        : ''
  return {
    refreshIntervalSeconds:
      Number.isFinite(interval) && interval >= 5 ? Math.min(120, Math.round(interval)) : DEFAULT_REFRESH_SECONDS,
    notifyOnNeedsYou: raw.notifyOnNeedsYou !== false,
    showDoneHours: Number.isFinite(Number(raw.showDoneHours))
      ? Math.max(1, Math.min(168, Number(raw.showDoneHours)))
      : 24,
    targetEnvironment:
      typeof raw.targetEnvironment === 'string'
        ? raw.targetEnvironment.trim()
        : DEFAULT_TARGET_ENVIRONMENT,
    includeLocalBots: raw.includeLocalBots !== false,
    remoteLabel: typeof raw.remoteLabel === 'string' ? raw.remoteLabel.trim() : '',
    ownerName: typeof raw.ownerName === 'string' ? raw.ownerName.trim() : '',
    localOverlayPath,
    localConfigPath: localOverlayPath,
    cliPath: typeof raw.cliPath === 'string' ? raw.cliPath.trim() : '',
    language: normalizeLanguageSetting(raw.language),
    memoryWarnPct: finiteSettingNumber(raw.memoryWarnPct),
    memoryDangerPct: finiteSettingNumber(raw.memoryDangerPct),
    staleOutputSeconds: finiteSettingNumber(raw.staleOutputSeconds),
    notifyOnWorkerFailure: raw.notifyOnWorkerFailure === true,
    notifyOnStaleWorker: raw.notifyOnStaleWorker === true
  }
}

/** Bots com worktree/agente em execução; só eles têm os chats consultados no ciclo. */
export function workingBotNames(worktrees: RawWorktree[]): Set<string> {
  const names = new Set<string>()
  const activeAgentStates = new Set([
    'working',
    'permission',
    'waiting',
    'active',
    'running',
    'busy'
  ])
  for (const tree of worktrees) {
    const bot = (tree.bot ?? '').trim().toLowerCase()
    if (!bot) continue
    const status = (tree.status ?? '').toLowerCase()
    const agents = tree.agents ?? []
    const agentLive = agents.some((agent) =>
      activeAgentStates.has((agent.state ?? '').trim().toLowerCase())
    )
    const live =
      status === 'permission' ||
      (status === 'working' && (agents.length === 0 || agentLive)) ||
      (agents.length > 0 && agentLive)
    if (live) names.add(bot)
  }
  return names
}

/** `tree.bot` pode vir como id, nome ou pasta do bot; compara todos os identificadores. */
export function recordMatchesBotKeys(
  record: Pick<BotFsRecord, 'id' | 'name' | 'folder'>,
  keys: ReadonlySet<string>
): boolean {
  if (keys.size === 0) return false
  return [record.id, record.name, record.folder].some((value) =>
    keys.has((value ?? '').trim().toLowerCase())
  )
}

/** `'local'`/vazio significa "local ao host consultado": no escopo remoto vira o host real. */
function isLocalHostValue(host: string | null | undefined): boolean {
  const value = (host ?? '').trim().toLowerCase()
  return value === '' || value === 'local'
}

/** Setting explícito (inclusive `local`) vence; só quando vazio o overlay local assume. */
export function resolveEffectiveTargetEnvironment(
  settingsTargetEnvironment: string | undefined,
  overlayTargetEnvironment: string | undefined
): string {
  const fromSettings = (settingsTargetEnvironment ?? '').trim()
  if (fromSettings) return fromSettings
  return (overlayTargetEnvironment ?? '').trim()
}

function environmentDetail(targetEnvironment: string): string | undefined {
  const name = targetEnvironment.trim()
  return name && name.toLowerCase() !== 'local' ? name : undefined
}

/**
 * Worktree vindo do host remoto (SSH): rótulo genérico `SSH`, nome real do ambiente em
 * `hostDetail` e `hostId` canônico (`runtime:<envId>`) preservado para `workspace.open`.
 */
function normalizeRemoteWorktree(
  tree: RawWorktree,
  remoteHostId: string | null,
  targetEnvironment: string
): RawWorktree {
  const hostId = isLocalHostValue(tree.hostId) ? remoteHostId ?? '' : tree.hostId ?? ''
  const hostDetail = tree.hostDetail?.trim() || environmentDetail(targetEnvironment)
  return {
    ...tree,
    hostLabel: 'SSH',
    ...(hostDetail ? { hostDetail } : {}),
    hostId
  }
}

/** Worker vindo do host remoto (SSH): mesmo tratamento de rótulo/detalhe e hostId canônico. */
function normalizeRemoteWorker(
  raw: RawWorker,
  remoteHostId: string | null,
  targetEnvironment: string
): RawWorker {
  const hostId = isLocalHostValue(raw.host) ? remoteHostId ?? '' : raw.hostId ?? raw.host ?? ''
  const hostDetail = raw.hostDetail?.trim() || environmentDetail(targetEnvironment)
  return {
    ...raw,
    hostLabel: 'SSH',
    ...(hostDetail ? { hostDetail } : {}),
    hostId
  }
}

/**
 * Worker local: `local`/vazio vira `Local` (`hostId: 'local'`); qualquer outro host pareado
 * localmente (ex.: `remote-host`) vira `SSH`, preservando o nome real em `hostDetail`.
 */
function normalizeLocalWorker(raw: RawWorker): RawWorker {
  const host = (raw.host ?? '').trim()
  const hostId = (raw.hostId ?? '').trim()
  if (isLocalHostValue(host) && (hostId === '' || hostId.toLowerCase() === 'local')) {
    return { ...raw, host: host || 'local', hostLabel: 'Local', hostId: hostId || 'local' }
  }
  const detail = raw.hostDetail?.trim() || (!isLocalHostValue(host) ? host : hostId)
  return {
    ...raw,
    hostLabel: 'SSH',
    ...(detail ? { hostDetail: detail } : {})
  }
}

/**
 * Caminho de WSL local no Windows (`\\wsl$\...`, `\\wsl.localhost\...`, `/mnt/...`):
 * pertence ao próprio host e nunca deve virar rótulo/host SSH.
 */
function isLocalWslPath(value: string): boolean {
  const normalized = value.trim().replace(/\\/g, '/').toLowerCase()
  return normalized.startsWith('//wsl') || normalized.startsWith('/mnt/')
}

function isRemotePosixPath(value: string | null | undefined): boolean {
  const trimmed = (value ?? '').trim()
  if (!trimmed || isLocalWslPath(trimmed)) return false
  return trimmed.startsWith('/home/') || trimmed.startsWith('/root/')
}

/** Indicador real de runtime remoto em `hostId`/`hostDetail` (`runtime:`/`ssh:`). */
function hasRemoteHostIndicator(value: string | null | undefined): boolean {
  const normalized = (value ?? '').trim().toLowerCase()
  return normalized.startsWith('runtime:') || normalized.startsWith('ssh:')
}

function worktreePathCandidates(tree: RawWorktree): string[] {
  const extra = tree as RawWorktree & {
    worktreePath?: string | null
    cwd?: string | null
    dir?: string | null
  }
  const candidates: string[] = []
  for (const value of [tree.path, extra.worktreePath, extra.cwd, extra.dir]) {
    if (typeof value === 'string' && value.trim()) candidates.push(value.trim())
  }
  const id = (tree.worktreeId ?? '').trim()
  if (id) {
    const sepIndex = id.indexOf('::')
    candidates.push(sepIndex >= 0 ? id.slice(sepIndex + 2).trim() : id)
  }
  return candidates
}

/**
 * Worktree local: `local`/vazio vira `Local`; outro host pareado localmente vira `SSH`.
 * No `win32`, caminho POSIX `/home/` ou `/root/` só vira `SSH` quando não é WSL local
 * (`\\wsl` / `/mnt/`):
 * - `hostId` vazio/ausente: herda o host remoto configurado (quando houver) ou fica `SSH`
 *   sem `hostId` local;
 * - `hostId: 'local'` explícito: só vira `SSH` com indicador remoto real no próprio
 *   worktree (`runtime:`/`ssh:` em `tree.hostDetail`) ou em `worktreeId` composto com
 *   caminho POSIX (`prefixo::/home/...`, contrato histórico); nunca usa o ambiente remoto
 *   global (`remoteHostId`/`remoteHostDetail`) como indicador, permanecendo `Local` e sem
 *   herdar esses valores.
 */
export function normalizeLocalWorktree(
  tree: RawWorktree,
  platform: NodeJS.Platform = process.platform,
  remoteHostId?: string | null,
  remoteHostDetail?: string | null
): RawWorktree {
  const hostId = (tree.hostId ?? '').trim()
  const explicitLocal = hostId.toLowerCase() === 'local'
  const rawCandidates = worktreePathCandidates(tree)
  const wslLocal = rawCandidates.some(isLocalWslPath)
  const posixOnWindows =
    platform === 'win32' && !wslLocal && rawCandidates.some(isRemotePosixPath)
  const compositeId = (tree.worktreeId ?? '').trim()
  const compositeSep = compositeId.indexOf('::')
  const compositePosixOnWindows =
    platform === 'win32' &&
    !wslLocal &&
    compositeSep >= 0 &&
    isRemotePosixPath(compositeId.slice(compositeSep + 2))
  // Indicador remoto vem só do próprio worktree: o ambiente remoto global configurado
  // (`remoteHostId`/`remoteHostDetail`) não pode transformar worktree local em SSH.
  const remoteIndicator = hasRemoteHostIndicator(tree.hostDetail)
  const remoteByPosix =
    posixOnWindows && (!explicitLocal || remoteIndicator || compositePosixOnWindows)
  if (isLocalHostValue(hostId) && !remoteByPosix) {
    return { ...tree, hostLabel: 'Local', hostId: 'local' }
  }
  const resolvedHostId = !isLocalHostValue(hostId)
    ? hostId
    : remoteHostId && !isLocalHostValue(remoteHostId)
      ? remoteHostId.trim()
      : ''
  const detail =
    tree.hostDetail?.trim() ||
    (!isLocalHostValue(hostId) ? hostId : '') ||
    remoteHostDetail?.trim() ||
    ''
  const { hostId: _droppedHostId, ...rest } = tree
  const normalized: RawWorktree & { host?: string; hostKind?: 'local' | 'ssh' } = {
    ...rest,
    hostLabel: 'SSH',
    ...(resolvedHostId ? { hostId: resolvedHostId } : {}),
    ...(detail ? { hostDetail: detail } : {})
  }
  if ('host' in normalized) normalized.host = 'SSH'
  if ('hostKind' in normalized) normalized.hostKind = 'ssh'
  return normalized
}

export function workerCapWarnings(
  _rawWorkerCount: number,
  activeWorkerCount: number,
  paginationWarning?: boolean | string | null
): string[] {
  const warnings: string[] = []
  if (activeWorkerCount > MAX_WORKER_SHOWS) {
    warnings.push(
      `worker-show limitado a ${MAX_WORKER_SHOWS} de ${activeWorkerCount} worker(s) ativo(s); os excedentes seguem sem detalhe`
    )
  }
  if (paginationWarning) {
    warnings.push(
      typeof paginationWarning === 'string'
        ? paginationWarning
        : `worker-list atingiu o teto de paginação de ${MAX_WORKER_LIST_PAGES} páginas (${MAX_WORKER_LIST_PAGES * WORKER_LIST_PAGE_SIZE} workers); pode haver excedente fora do snapshot`
    )
  }
  return warnings
}

export interface GatherDependencies {
  bridge?: OrcaCliBridge
  loadBotRecords?: () => Promise<BotFsRecord[]>
  loadRemoteBotRecords?: (
    targetEnvironment: string,
    options: { force: boolean; onError?: (info: RemoteAvatarErrorInfo) => void }
  ) => Promise<BotFsRecord[]>
  loadLocalOverlay?: typeof loadLocalOverlay
  readOpencodeGlobalModel?: () => Promise<string | null>
  /** Leitura local (somente leitura) de tempo/tokens; injetável em testes. */
  readLocalUsage?: (options?: LocalUsageReadOptions) => Promise<LocalUsageSnapshot>
  resolveModelContextLimits?: (
    sources: readonly string[]
  ) => Promise<Record<string, number>> | Record<string, number>
  alertTracker?: WorkerAlertTracker
  now?: () => number
}

function enrichBotChatsWithSessionModels(
  botChats: Record<string, RawBotChat[]>,
  sessionModels: Record<string, SessionModelInfo> | undefined
): void {
  if (!sessionModels) return
  for (const chatList of Object.values(botChats)) {
    for (const chat of chatList) {
      const chatId = (chat?.id ?? '').trim().toLowerCase()
      if (!chatId) continue
      const live = sessionModels[chatId]
      if (!live) continue
      if (live.model) chat.model = live.model
      if (live.effort) {
        chat.effort = live.effort
        chat.effortSource = live.effortSource ?? 'saved'
      }
      if (live.provider) chat.provider = live.provider
      if (
        typeof live.lastTurnAtMs === 'number' &&
        Number.isFinite(live.lastTurnAtMs) &&
        (chat.lastActivityAt == null ||
          (typeof chat.lastActivityAt === 'number' &&
            live.lastTurnAtMs < chat.lastActivityAt))
      ) {
        chat.lastActivityAt = live.lastTurnAtMs
      }
    }
  }
}

function collectBotModelSources(
  records: readonly BotFsRecord[],
  botChats: Record<string, RawBotChat[]>
): string[] {
  const sources: string[] = []
  const add = (value: string | null | undefined) => {
    const clean = (value ?? '').trim()
    if (clean && !sources.includes(clean)) sources.push(clean)
  }
  for (const record of records) {
    const chats = botChats[record.id] ?? []
    for (const chat of chats) {
      const model = (chat?.model ?? '').trim()
      if (!model) continue
      add(modelSourceForLaunch((chat.provider ?? '').trim() || record.agent, model))
    }
    const cardModel = (
      modelChatForBotProvider(chats, record.rawAgent ?? record.agent)?.model ?? ''
    ).trim()
    if (!cardModel && (record.agent ?? '').trim().includes('/')) add(record.agent.trim())
  }
  return sources
}

export async function gather(
  orca: OrcaWorkerApi,
  settings: Settings,
  force: boolean,
  deps: GatherDependencies = {}
): Promise<TelemetrySnapshot> {
  const remoteLoader = deps.loadRemoteBotRecords ?? loadRemoteBotRecords
  const readUsage = deps.readLocalUsage ?? readLocalUsage
  const loadRemoteRecords: (
    targetEnvironment: string,
    options: { force: boolean }
  ) => Promise<BotFsRecord[]> = (targetEnvironment, options) =>
    remoteLoader(targetEnvironment, {
      ...options,
      onError: (info) => reportRemoteAvatarError(orca, info)
    })
  return gatherWithDependencies(
    orca,
    settings,
    force,
    deps.bridge ?? bridge,
    deps.loadBotRecords ?? loadBotRecords,
    loadRemoteRecords,
    deps.loadLocalOverlay ?? loadLocalOverlay,
    deps.readOpencodeGlobalModel ?? readOpencodeGlobalModel,
    deps.alertTracker ?? workerAlertTracker,
    deps.now ?? (() => Date.now()),
    (options) => readUsage(options),
    deps.resolveModelContextLimits ?? ((sources) => readModelContextLimits(sources))
  )
}

function collectTaskSessionIds(
  botChats: Record<string, RawBotChat[]>,
  worktrees: readonly RawWorktree[],
  workers: readonly RawWorker[]
): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  const add = (value: unknown): void => {
    if (typeof value !== 'string') return
    const raw = value.trim()
    if (!raw) return
    const extracted = extractOrcaSessionIds(raw)
    const candidates = extracted.length > 0 ? extracted : [normalizeOrcaSessionId(raw) ?? raw.toLowerCase()]
    for (const candidate of candidates) {
      const key = candidate.trim().toLowerCase()
      if (!key || seen.has(key)) continue
      seen.add(key)
      ids.push(key)
    }
  }
  const addRecordFields = (record: Record<string, unknown> | undefined): void => {
    if (!record) return
    for (const [key, value] of Object.entries(record)) {
      if (typeof value !== 'string' || !value.trim()) continue
      if (!/(session|address|terminal|handle|chat_?id)/i.test(key)) continue
      add(value)
    }
  }
  const addAgent = (agent: RawWorktreeAgent | undefined): void => {
    if (!agent) return
    addRecordFields(agent as unknown as Record<string, unknown>)
    for (const child of agent.children ?? []) addAgent(child)
  }
  for (const chats of Object.values(botChats)) {
    for (const chat of chats) {
      add(chat?.id)
      add(chat?.orcaSessionId)
    }
  }
  for (const tree of worktrees) {
    for (const agent of tree.agents ?? []) addAgent(agent)
  }
  for (const worker of workers) {
    addRecordFields(worker as unknown as Record<string, unknown>)
  }
  return ids
}

function activityWorkerMetaFor(
  workers: readonly RawWorker[],
  worktrees: readonly RawWorktree[]
): Record<string, ActivityFeedWorkerMeta> {
  const meta: Record<string, ActivityFeedWorkerMeta> = {}
  const worktreeById = new Map(worktrees.map((tree) => [tree.worktreeId, tree]))
  for (const worker of workers) {
    const workspace = (worker.workspace ?? '').trim()
    const base = workspace.split('::')[0]
    const tree =
      worktreeById.get(workspace) ??
      worktreeById.get(base) ??
      worktrees.find((candidate) => candidate.worktreeId.split('::')[0] === base) ??
      worktrees.find((candidate) => workspace.startsWith(`${candidate.worktreeId}::`))
    const entry: ActivityFeedWorkerMeta = {}
    const workspaceId = tree?.worktreeId ?? workspace
    if (workspaceId) entry.workspaceId = workspaceId
    const name = tree?.displayName?.trim() || tree?.branch?.trim()
    if (name) entry.worktreeName = name
    if (tree?.branch?.trim()) entry.worktreeBranch = tree.branch.trim()
    if (tree?.identity?.key?.trim()) entry.worktreeIdentityKey = tree.identity.key.trim()
    const hostId = (worker.hostId ?? tree?.hostId ?? '').trim()
    if (hostId) entry.hostId = hostId
    if (Object.keys(entry).length > 0) meta[worker.dispatchId] = entry
  }
  return meta
}

async function gatherWithDependencies(
  orca: OrcaWorkerApi,
  settings: Settings,
  force: boolean,
  bridge: OrcaCliBridge,
  readBotRecords: () => Promise<BotFsRecord[]>,
  loadRemoteBotRecords: (
    targetEnvironment: string,
    options: { force: boolean }
  ) => Promise<BotFsRecord[]>,
  readOverlay: typeof loadLocalOverlay,
  readGlobalModel: () => Promise<string | null>,
  alertTracker: WorkerAlertTracker,
  readNow: () => number,
  readUsage: (options: LocalUsageReadOptions) => Promise<LocalUsageSnapshot>,
  readContextLimits: (
    sources: readonly string[]
  ) => Promise<Record<string, number>> | Record<string, number>
): Promise<TelemetrySnapshot> {
  const now = readNow()
  const overlayPath = (settings.localOverlayPath || settings.localConfigPath || '').trim()
  const overlay = await readOverlay({
    configPath: overlayPath || undefined
  }).catch(() => ({} as LocalOverlay))
  const thresholds = resolveThresholds(settings, overlay)
  const effectiveTargetEnvironment = resolveEffectiveTargetEnvironment(
    settings.targetEnvironment,
    overlay.targetEnvironment
  )
  bridge.configure(effectiveTargetEnvironment, settings.includeLocalBots, settings.cliPath ?? '')
  const remoteTarget = effectiveTargetEnvironment.trim()
  const remoteAvatarsEnabled = remoteTarget !== '' && remoteTarget.toLowerCase() !== 'local'
  const effectiveRemoteLabel = remoteAvatarsEnabled
    ? overlay.remoteLabel?.trim() || settings.remoteLabel.trim() || remoteTarget
    : ''
  const effectiveOwnerName = overlay.ownerName?.trim() || settings.ownerName.trim() || ''
  const readAgents = (): Promise<RawAgentInfo[]> => {
    const listAgents = (bridge as { agentList?: (force?: boolean) => Promise<RawAgentInfo[]> })
      .agentList
    return typeof listAgents === 'function'
      ? listAgents.call(bridge, force).catch(() => [] as RawAgentInfo[])
      : Promise.resolve([] as RawAgentInfo[])
  }
  const [
    diskRecords,
    remoteRecords,
    botListOutcome,
    rawWorkers,
    rawWorktrees,
    remoteHostId,
    opencodeGlobalModel,
    orcaAgents
  ] = await Promise.all([
    readBotRecords().catch(() => []),
    remoteAvatarsEnabled
      ? loadRemoteBotRecords(effectiveTargetEnvironment, { force }).catch(
          () => [] as BotFsRecord[]
        )
      : Promise.resolve([] as BotFsRecord[]),
    bridge
      .botList(force)
      .then((value) => ({ ok: true, value }))
      .catch(() => ({ ok: false, value: [] })),
    bridge.workerList(force).catch(() => [] as RawWorker[]),
    bridge.worktreePs(force).catch(() => [] as RawWorktree[]),
    bridge.remoteHostId(force).catch(() => null),
    readGlobalModel().catch(() => null),
    readAgents()
  ])

  const workers = annotateWorkersDisk(
    rawWorkers.map((raw) =>
      bridge.workerScopeFor(raw.dispatchId) === 'remote'
        ? normalizeRemoteWorker(raw, remoteHostId, effectiveTargetEnvironment)
        : normalizeLocalWorker(raw)
    )
  )
  const remoteDetail = environmentDetail(effectiveTargetEnvironment)
  const worktrees = annotateWorktreesDisk(
    rawWorktrees.map((tree) =>
      bridge.worktreeScopeFor(tree.worktreeId) === 'remote'
        ? normalizeRemoteWorktree(tree, remoteHostId, effectiveTargetEnvironment)
        : normalizeLocalWorktree(tree, process.platform, remoteHostId, remoteDetail)
    )
  )

  const botList = botListOutcome.value.filter((entry) => !isIgnoredBot(entry))
  const botListOk = botListOutcome.ok
  const localBotListFallback = bridge.botListLocalFailed()
  const targetHostId = remoteHostId && remoteHostId !== 'local' ? remoteHostId : undefined
  const botMeta: BotMeta[] = botList.map((entry) => {
    const scope = bridge.botScopeFor(entry.name, entry.id)
    const environmentSelector = bridge.botEnvironmentFor(entry.name, entry.id)
    const serverEnvironment = botServerLabel(entry)
    const sameAsTarget =
      Boolean(environmentSelector) &&
      environmentSelector!.toLowerCase() === remoteTarget.toLowerCase()
    const remoteHost =
      scope === 'local'
        ? 'local'
        : sameAsTarget && targetHostId
          ? targetHostId
          : environmentSelector
            ? environmentSelector.startsWith('runtime:') || environmentSelector.startsWith('ssh:')
              ? environmentSelector
              : `runtime:${environmentSelector}`
            : undefined
    const hostEnvironment =
      scope === 'local'
        ? undefined
        : serverEnvironment ||
          environmentSelector ||
          environmentDetail(effectiveTargetEnvironment)
    const hostDetail = hostEnvironment
    return {
      id: entry.id,
      name: entry.name,
      agent: entry.agent,
      specialty: entry.specialty,
      ...(entry.avatar != null ? { avatar: entry.avatar } : {}),
      ...(entry.avatarColor != null ? { avatarColor: entry.avatarColor } : {}),
      chatsCount: entry.chats?.count,
      ...(entry.paused != null ? { paused: entry.paused } : {}),
      ...(Array.isArray(entry.linked) ? { linked: entry.linked } : {}),
      ...(remoteHost ? { hostId: remoteHost } : {}),
      hostKind: scope === 'local' ? 'local' : 'ssh',
      ...(hostDetail ? { hostDetail } : {}),
      ...(hostEnvironment ? { hostEnvironment } : {})
    }
  })

  const records = mergeBotRecords(diskRecords, botMeta, {
    botListOk,
    localBotListFallback,
    remoteRecords
  })

  // Escopo explícito por bot, indexado por chave inequívoca (`bot.id` e `${scope}:${name}`):
  // homônimos entre escopos nunca compartilham escopo/itens/chats.
  const scopeByBot = new Map<string, CliScope>()
  if (botListOk) {
    for (const entry of botList) {
      const scope = bridge.botScopeFor(entry.name, entry.id)
      if (entry.id) scopeByBot.set(entry.id, scope)
      scopeByBot.set(`${scope}:${entry.name}`, scope)
    }
    for (const record of records) {
      if (localBotListFallback && record.hostKind === 'local') {
        scopeByBot.set(record.id, 'local')
        scopeByBot.set('local:' + record.name, 'local')
        continue
      }
      if (scopeByBot.has(record.id)) continue
      const matched =
        botList.find((entry) => entry.id === record.id) ??
        botList.find((entry) => entry.name.toLowerCase() === record.name.toLowerCase())
      if (matched) scopeByBot.set(record.id, bridge.botScopeFor(matched.name, matched.id))
    }
  } else {
    for (const record of records) {
      scopeByBot.set(record.id, 'local')
      scopeByBot.set(`local:${record.name}`, 'local')
    }
  }
  const scopeForRecord = (record: (typeof records)[number]): CliScope | undefined =>
    scopeByBot.get(record.id)

  const workingNames = workingBotNames(worktrees)
  // Bots vivos (por id, nome ou pasta) nunca são cortados no teto: se um remetente ativo
  // precisa de resolução, seus chats seguem sendo consultados. Sessões já conhecidas são
  // reaproveitadas no mapa `sessionBots` sem novos spawns; os demais bots entram no teto
  // restante para o card exibir o modelo do chat (Home/vivo) em vez de um default antigo.
  const workingTargets = records.filter((record) => recordMatchesBotKeys(record, workingNames))
  const workingTargetSet = new Set(workingTargets)
  const knownSessionBotIds = new Set(
    Object.values(cached?.sessionBots ?? {}).map((entry) => entry.botId.trim().toLowerCase())
  )
  const knownTargets = records
    .filter(
      (record) =>
        !workingTargetSet.has(record) &&
        knownSessionBotIds.has(record.id.trim().toLowerCase())
    )
    .slice(0, MAX_BOT_CHATS)
  const knownTargetSet = new Set(knownTargets)
  // O card do bot exibe o modelo do chat (Home/vivo) de cada bot; chats fechados trazem o
  // modelo salvo (`--all`), então os demais bots entram enquanto houver espaço no teto.
  const remainingTargets = records
    .filter((record) => !workingTargetSet.has(record) && !knownTargetSet.has(record))
    .slice(0, Math.max(0, MAX_BOT_CHATS - knownTargets.length))
  const chatTargets = [...workingTargets, ...knownTargets, ...remainingTargets]
  const chatLists = await mapWithConcurrency(chatTargets, CLI_CONCURRENCY, (record) =>
    bridge
      .botChats(record.name, force, scopeForRecord(record), record.id)
      .catch(() => [] as RawBotChat[])
  )
  const botChats: Record<string, RawBotChat[]> = {}
  chatTargets.forEach((record, index) => {
    botChats[record.id] = chatLists[index] ?? []
  })
  // Rodadas do card cobrem todos os chats do bot (Home + `--chat new`, abertos ou fechados):
  // a seleção de telemetria por atividade real escolhe o chat mais recente com dados válidos.
  const candidateChatIds: string[] = []
  const seenCandidateChatIds = new Set<string>()
  const addCandidateChatId = (chatIdRaw: string | undefined): void => {
    const chatId = (chatIdRaw ?? '').trim()
    if (!chatId) return
    const key = chatId.toLowerCase()
    if (seenCandidateChatIds.has(key)) return
    seenCandidateChatIds.add(key)
    candidateChatIds.push(chatId)
  }
  for (const chatList of Object.values(botChats)) {
    for (const chat of chatList) addCandidateChatId(chat?.id)
  }
  const activeWorkers = workers.filter(isActiveWorker)
  const botMetaById = new Map(botMeta.map((meta) => [meta.id, meta]))
  const knownBots = records.map((record) => {
    const chats = botChats[record.id] ?? []
    const sessionIds: string[] = []
    for (const chat of chats) {
      for (const value of [chat.id, chat.orcaSessionId]) {
        const id = (value ?? '').trim()
        if (id && !sessionIds.includes(id)) sessionIds.push(id)
      }
    }
    const homeChat = chats.find((chat) => chat.home === true) ?? chats[0]
    const homeChatId = (homeChat?.id ?? '').trim()
    const hostId = (botMetaById.get(record.id)?.hostId ?? '').trim()
    return {
      id: record.id,
      name: record.name,
      folder: record.folder,
      ...(homeChatId ? { chatId: homeChatId } : {}),
      ...(hostId ? { hostId } : {}),
      ...(sessionIds.length > 0 ? { sessionIds } : {})
    }
  })
  const workerMeta = activityWorkerMetaFor(workers, worktrees)
  const taskSessionIds = collectTaskSessionIds(botChats, worktrees, workers)
  const localUsagePromise = readUsage({
    now,
    chatIds: candidateChatIds,
    taskSessionIds,
    knownBots,
    workerMeta,
    ...(cached?.sessionBots ? { sessionBots: cached.sessionBots } : {}),
    activeWorkers: activeWorkers.map((worker) => ({
      dispatchId: worker.dispatchId,
      ...(worker.agent ? { agent: worker.agent } : {})
    }))
  }).catch(() => emptyLocalUsageSnapshot())

  const itemLists = await mapWithConcurrency(records, CLI_CONCURRENCY, (record) =>
    bridge
      .botItems(record.name, force, scopeForRecord(record), record.id)
      .catch(() => [] as RawItem[])
  )
  const itemsByBotName: Record<string, RawItem[]> = {}
  records.forEach((record, index) => {
    itemsByBotName[record.id] = itemLists[index] ?? []
  })

  const showTargets = activeWorkers.slice(0, MAX_WORKER_SHOWS)
  const shows = await Promise.all(
    showTargets.map((worker) => bridge.workerShow(worker.dispatchId, force).catch(() => null))
  )
  const workerShows: Record<string, WorkerShowInfo> = {}
  shows.forEach((show) => {
    if (show) workerShows[show.dispatchId] = show
  })
  const gatherWarnings = workerCapWarnings(
    rawWorkers.length,
    activeWorkers.length,
    bridge.workerListPaginationWarning()
  )

  const pairedServers =
    records.length === 0 && typeof bridge.listPairedServers === 'function'
      ? await bridge.listPairedServers(force).catch(() => [])
      : []

  const localUsage = await localUsagePromise
  enrichBotChatsWithSessionModels(botChats, localUsage.sessionModels)
  const modelSources = collectBotModelSources(records, botChats)
  const resolvedContextLimits =
    modelSources.length > 0
      ? await Promise.resolve(readContextLimits(modelSources)).catch(
          () => ({} as Record<string, number>)
        )
      : {}
  const modelContextLimits: Record<string, number> = { ...resolvedContextLimits }
  for (const source of modelSources) {
    const limit = resolvedContextLimits[source]
    if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) continue
    const compact = compactModelLabel(modelLabelFor(source))
    if (compact && modelContextLimits[compact] === undefined) modelContextLimits[compact] = limit
  }
  const snapshot = buildSnapshot({
    now,
    showDoneHours: settings.showDoneHours,
    bots: records,
    botMeta,
    itemsByBotName,
    workers,
    worktrees,
    workerShows,
    botChats,
    ...(orcaAgents.length > 0 ? { orcaAgents } : {}),
    ...(cached?.sessionBots ? { previousSessionBots: cached.sessionBots } : {}),
    opencodeGlobalModel,
    localOverlay: overlay,
    localUsage,
    activityFeed: localUsage.activityFeed ?? [],
    ...(Object.keys(modelContextLimits).length > 0 ? { modelContextLimits } : {}),
    ...(effectiveOwnerName ? { ownerName: effectiveOwnerName } : {}),
    ...(effectiveRemoteLabel ? { remoteLabel: effectiveRemoteLabel } : {})
  })
  lastFullSessionBots = snapshot.sessionBots ? { ...snapshot.sessionBots } : null
  if (settings.language) snapshot.language = settings.language
  snapshot.thresholds = thresholds
  if (pairedServers.length > 0) snapshot.pairedServers = pairedServers
  if (gatherWarnings.length > 0) {
    snapshot.warnings = [...(snapshot.warnings ?? []), ...gatherWarnings]
  }
  const diagnostics = bridge.diagnostics()
  if (diagnostics) snapshot.diagnostics = diagnostics
  const degradation = bridge.degradation()
  if (degradation.degraded) {
    snapshot.degradation = degradation
    snapshot.warnings = [...(snapshot.warnings ?? []), ...degradationWarningLines(degradation)]
  }
  snapshot.systemMetrics = systemMetrics.sample(Date.now())
  const alertSettings = workerAlertSettings(settings)
  const alertsNow = readNow()
  snapshot.alertsState = alertTracker.getAlertsState(alertSettings, alertsNow)
  const workerAlerts = alertTracker.evaluate({
    snapshot,
    settings: alertSettings,
    thresholds: snapshot.thresholds,
    now: alertsNow
  })
  if (workerAlerts.length > 0) {
    await deliverWorkerAlertNotifications(orca, settings, workerAlerts)
  }
  latestSnapshot = snapshot
  return snapshot
}

function workerAlertSettings(settings: Settings): {
  notifyOnWorkerFailure: boolean
  notifyOnStaleWorker: boolean
} {
  return {
    notifyOnWorkerFailure: settings.notifyOnWorkerFailure === true,
    notifyOnStaleWorker: settings.notifyOnStaleWorker === true
  }
}

async function deliverWorkerAlertNotifications(
  orca: OrcaWorkerApi,
  settings: Settings,
  events: readonly WorkerAlertEvent[]
): Promise<void> {
  const strings = getPanelStrings(resolvePanelLocale(settings.language, 'pt-BR'))
  for (const event of events) {
    const title =
      event.kind === 'stale'
        ? strings.notifyStaleWorkerTitle
        : strings.notifyWorkerFailureTitle
    const body =
      event.kind === 'stale'
        ? strings.notifyStaleWorkerBody(event.workerLabel)
        : strings.notifyWorkerFailureBody(event.workerLabel)
    try {
      const host = orca?.host as
        | { call?: (method: string, payload: Record<string, unknown>) => Promise<unknown> }
        | undefined
      if (typeof host?.call !== 'function') continue
      await host.call('notifications.show', { title, body })
    } catch {
      // Notificação desktop é opcional: nunca derruba o gather.
    }
  }
}

export function degradationWarningLines(degradation: SnapshotDegradation | undefined): string[] {
  if (!degradation?.degraded || degradation.sources.length === 0) return []
  const degraded = degradation.sources.filter((source) => source.state === 'degraded')
  const expired = degradation.sources.filter((source) => source.state === 'expired')
  const lines: string[] = []
  if (degraded.length > 0) {
    const sample = degraded
      .slice(0, 3)
      .map((source) => `${source.key} (${Math.round(source.ageMs / 1000)}s)`)
      .join(', ')
    const suffix = degraded.length > 3 ? ` +${degraded.length - 3}` : ''
    lines.push(
      `Dados em cache degradados: ${degraded.length} fonte(s) — ${sample}${suffix}`
    )
  }
  if (expired.length > 0) {
    const sample = expired
      .slice(0, 3)
      .map((source) => `${source.key} (${Math.round(source.ageMs / 1000)}s > ${Math.round(source.maxAgeMs / 1000)}s)`)
      .join(', ')
    const suffix = expired.length > 3 ? ` +${expired.length - 3}` : ''
    lines.push(`Fontes expiradas pela idade máxima: ${expired.length} — ${sample}${suffix}`)
  }
  return lines
}

/**
 * Remove apenas os contadores temporais `(Ns)` / `(Ns > Ms)` dos warnings de degradação
 * para o cálculo da assinatura; o texto enviado ao painel permanece intacto.
 */
function normalizeDegradationWarningForSignature(warning: string): string {
  return warning
    .replace(/\(\d+s\s*>\s*(\d+s)\)/g, '(tempo > $1)')
    .replace(/\(\d+s\)/g, '(tempo)')
}

/**
 * Assinatura estrutural: ignora relógio, revisão e `systemMetrics.atMs` (voláteis).
 * Também normaliza `degradation.ageMs` e os contadores `(Ns)` dos warnings gerados por
 * `degradationWarningLines`, para uma fonte degradada não provocar wipe de DOM a cada ciclo.
 */
export function signatureOf(snapshot: TelemetrySnapshot): string {
  const {
    revision: _revision,
    generatedAtMs: _generatedAtMs,
    systemMetrics: metrics,
    degradation,
    warnings,
    alertsState,
    ...rest
  } = snapshot
  const stableMetrics = metrics
    ? (() => {
        const { atMs: _atMs, ...metricsRest } = metrics
        return metricsRest
      })()
    : undefined
  const stableDegradation = degradation
    ? {
        degraded: degradation.degraded,
        sources: degradation.sources.map((source) => ({
          key: source.key,
          state: source.state,
          maxAgeMs: source.maxAgeMs,
          ttlMs: source.ttlMs
        }))
      }
    : undefined
  const stableWarnings = warnings?.map(normalizeDegradationWarningForSignature)
  const stableAlertsState = alertsState
    ? {
        failureOptIn: alertsState.failureOptIn === true,
        staleOptIn: alertsState.staleOptIn === true,
        snoozedUntilMs:
          typeof alertsState.snoozedUntilMs === 'number' &&
          Number.isFinite(alertsState.snoozedUntilMs)
            ? alertsState.snoozedUntilMs
            : null
      }
    : undefined
  return JSON.stringify({
    ...rest,
    ...(stableWarnings !== undefined ? { warnings: stableWarnings } : {}),
    ...(stableDegradation ? { degradation: stableDegradation } : {}),
    ...(stableAlertsState !== undefined ? { alertsState: stableAlertsState } : {}),
    ...(stableMetrics ? { systemMetrics: stableMetrics } : {})
  })
}

function botNameFromItemsSourceKey(key: string): string | null {
  const rest = key.slice('items:'.length)
  if (rest.startsWith('local:')) return rest.slice('local:'.length).trim() || null
  if (!rest.startsWith('remote:')) return null
  const tail = rest.slice('remote:'.length)
  if (tail.startsWith('env:')) {
    const envBody = tail.slice('env:'.length)
    const separator = envBody.indexOf(':')
    return separator >= 0 ? envBody.slice(separator + 1).trim() || null : null
  }
  return tail.trim() || null
}

function needsYouKeyOwner(key: string): string {
  const numberSeparator = key.lastIndexOf(':')
  if (numberSeparator <= 0) return ''
  const withoutNumber = key.slice(0, numberSeparator)
  const ownerSeparator = withoutNumber.lastIndexOf(':')
  return (ownerSeparator >= 0 ? withoutNumber.slice(ownerSeparator + 1) : withoutNumber)
    .trim()
    .toLowerCase()
}

function degradedItemsOwners(snapshot: TelemetrySnapshot): {
  allOwners: boolean
  owners: Set<string>
} {
  const owners = new Set<string>()
  const itemSources = (snapshot.degradation?.sources ?? []).filter(
    (source) =>
      source.key.startsWith('items:') &&
      (source.state === 'degraded' || source.state === 'expired')
  )
  if (itemSources.length === 0) return { allOwners: false, owners }
  let allOwners = false
  for (const source of itemSources) {
    const botName = botNameFromItemsSourceKey(source.key)
    const needle = (botName ?? '').trim().toLowerCase()
    let matched = false
    if (needle) {
      for (const bot of snapshot.bots) {
        const id = (bot.id ?? '').trim().toLowerCase()
        const name = (bot.name ?? '').trim().toLowerCase()
        if (id === needle || name === needle) {
          if (id) owners.add(id)
          if (name) owners.add(name)
          matched = true
        }
      }
    }
    if (!matched) allOwners = true
  }
  return { allOwners, owners }
}

function rememberColdStores(stores: {
  botAssets: BotStaticAssetsPayload
  activityDetailsById: Map<string, string>
  itemDetailsByUid: Map<string, ItemDetailsPayload>
}): void {
  latestBotAssets = stores.botAssets
  latestActivityDetails = stores.activityDetailsById
  latestItemDetails = stores.itemDetailsByUid
}

function currentWireSnapshot(fallback?: TelemetrySnapshot | null): TelemetrySnapshot {
  return toJsonSnapshot(cachedWire ?? cached ?? fallback ?? fallbackSnapshot())
}

export interface PreparedSnapshotPush {
  snapshot: TelemetrySnapshot
  /** Tamanho UTF-8 do JSON serializado. */
  bytes: number
  withinBudget: boolean
  compacted: boolean
}

/** Aplica budget progressivo de textos longos até caber em `maxBytes` (256 KB). */
export function prepareSnapshotCandidate(
  snapshot: TelemetrySnapshot,
  maxBytes = MAX_POST_BYTES
): PreparedSnapshotPush {
  const base = toJsonSnapshot(snapshot)
  const rawBytes = utf8ByteLength(JSON.stringify(base))
  const budget = compactSnapshotToByteBudget(base, maxBytes)
  if (!budget.withinBudget) {
    return {
      snapshot: budget.snapshot,
      bytes: budget.bytes,
      withinBudget: false,
      compacted: budget.compacted
    }
  }
  if (!budget.compacted || rawBytes <= maxBytes) {
    return {
      snapshot: budget.snapshot,
      bytes: budget.bytes,
      withinBudget: true,
      compacted: budget.compacted
    }
  }
  const warning = `Snapshot compactado para caber no limite de ${maxBytes} bytes; textos longos truncados`
  const withWarning = toJsonSnapshot({
    ...budget.snapshot,
    warnings: [...(budget.snapshot.warnings ?? []), warning]
  })
  const recheck = compactSnapshotToByteBudget(withWarning, maxBytes)
  return {
    snapshot: recheck.snapshot,
    bytes: recheck.bytes,
    withinBudget: recheck.withinBudget,
    compacted: true
  }
}

export async function publishSnapshot(
  orca: OrcaWorkerApi,
  snapshot: TelemetrySnapshot
): Promise<TelemetrySnapshot> {
  const startGeneration = generation
  const clean = toJsonSnapshot(snapshot)
  if (pendingWarnings.length > 0) {
    clean.warnings = [...(clean.warnings ?? []), ...pendingWarnings]
  }
  const cleanSignature = signatureOf(clean)
  if (cleanSignature === lastSignature && pendingWarnings.length === 0) {
    return toJsonSnapshot(cached ?? clean)
  }
  const nextRevision = revision + 1
  const base = toJsonSnapshot({ ...clean, revision: nextRevision })
  const overflowWarning = (reportedBytes: number): string =>
    `Snapshot excede o limite de ${MAX_POST_BYTES} bytes UTF-8 mesmo após compactação (${reportedBytes} bytes); atualização em tempo real adiada`
  const reportOverflow = async (
    reportedBytes: number,
    overflowSnapshot: TelemetrySnapshot
  ): Promise<TelemetrySnapshot> => {
    const warning = overflowWarning(reportedBytes)
    rememberPendingWarning(warning)
    const warned = toJsonSnapshot({
      ...overflowSnapshot,
      warnings: [...(overflowSnapshot.warnings ?? []), warning]
    })
    try {
      orca.log(warning)
    } catch {
      // log do host indisponível: o aviso segue em warnings/pendingWarnings.
    }
    await orca.host
      .call('statusBar.update', {
        id: 'human-gates',
        text: 'Pendências: — · Ativos: —',
        tone: 'warning',
        tooltip: warning
      })
      .catch(() => undefined)
    if (!cached) return warned
    return toJsonSnapshot({
      ...cached,
      warnings: [...(cached.warnings ?? []), ...warned.warnings.slice(-1)]
    })
  }

  const stores = extractWireSnapshotAndColdStores(base)
  const prepared = prepareSnapshotCandidate(stores.wireSnapshot, MAX_POST_BYTES)
  if (!prepared.withinBudget) {
    return reportOverflow(prepared.bytes, prepared.snapshot)
  }

  let candidateWire = toJsonSnapshot(prepared.snapshot)
  let bytes = utf8ByteLength(JSON.stringify(candidateWire))
  if (bytes > MAX_POST_BYTES) {
    const recheck = prepareSnapshotCandidate(candidateWire, MAX_POST_BYTES)
    if (!recheck.withinBudget) {
      return reportOverflow(recheck.bytes, recheck.snapshot)
    }
    candidateWire = toJsonSnapshot(recheck.snapshot)
    bytes = recheck.bytes
  }
  if (bytes > MAX_POST_BYTES) {
    return toJsonSnapshot(cached ?? candidateWire)
  }
  const signature = signatureOf(base)
  if (signature === lastSignature) {
    pendingWarnings = []
    return toJsonSnapshot(cached ?? candidateWire)
  }
  if (generation !== startGeneration) {
    return toJsonSnapshot(cached ?? candidateWire)
  }
  lastSignature = signature
  revision = nextRevision
  candidateWire.revision = revision
  const published = toJsonSnapshot(candidateWire)
  const publishedFull = toJsonSnapshot({ ...base, revision })
  cached = publishedFull
  cachedWire = published
  latestSnapshot = publishedFull
  rememberColdStores(stores)
  pendingWarnings = []

  orca.panels.post('snapshot', published)
  const cachedSnapshot = publishedFull
  const needsYou = cachedSnapshot.items.filter((item) => item.status === 'needs-you')
  lastActiveWorkers = cachedSnapshot.bots.reduce(
    (total, bot) => total + bot.activeWorkers.filter((worker) => worker.state === 'working').length,
    0
  )
  const tone = needsYou.length > 0 ? 'warning' : lastActiveWorkers > 0 ? 'accent' : 'neutral'
  const text = `Pendências: ${needsYou.length} · Ativos: ${lastActiveWorkers}`
  const tooltip =
    needsYou.length > 0
      ? `${needsYou.length} pendência(s) humana(s) · ${lastActiveWorkers} worker(s) ativo(s)`
      : 'Team Flow Cockpit — clique para atualizar'
  await orca.host
    .call('statusBar.update', { id: 'human-gates', text, tone, tooltip })
    .catch(() => undefined)

  const settings = await readSettings(orca)
  const needsYouKeys = new Map(
    needsYou.map((item) => [itemCompositeKey(item, cachedSnapshot.bots), item])
  )
  const knownNeedsYou = previousNeedsYou
  if (knownNeedsYou === null) {
    previousNeedsYou = new Set(needsYouKeys.keys())
  } else {
    if (settings.notifyOnNeedsYou) {
      const fresh = [...needsYouKeys.entries()]
        .filter(([key]) => !knownNeedsYou.has(key))
        .map(([, item]) => item)
      for (const item of fresh) {
        await orca.host
          .call('notifications.show', {
            title: `Pendência humana: #${item.number}`,
            body: `${item.ownerBotName} · ${item.title}`
          })
          .catch(() => undefined)
      }
    }
    // Atualiza sempre (mesmo com notificações desligadas) para não gerar rajada ao religar.
    // Com fonte `items:*` degradada/expirada no ciclo, retém as chaves antigas dos bots
    // afetados (ou união conservadora quando o dono não é identificável) para não
    // renotificar o mesmo item quando a rede/CLI voltar.
    const retained = new Set(needsYouKeys.keys())
    const itemsScope = degradedItemsOwners(cachedSnapshot)
    if (itemsScope.allOwners) {
      for (const key of knownNeedsYou) retained.add(key)
    } else if (itemsScope.owners.size > 0) {
      for (const key of knownNeedsYou) {
        if (itemsScope.owners.has(needsYouKeyOwner(key))) retained.add(key)
      }
    }
    previousNeedsYou = retained
  }
  return cachedSnapshot
}

export interface EventThrottleDeadline {
  windowStartedAt: number
  deadlineAt: number
  delayMs: number
}

/**
 * Throttle com prazo máximo: primeiro evento agenda +350ms; eventos contínuos podem
 * empurrar o deadline, mas nunca além de 4s do primeiro evento da janela.
 */
export function computeEventDeadline(
  windowStartedAt: number | null,
  now: number,
  delayMs = DEBOUNCE_MS,
  maxWindowMs = EVENT_COALESCE_MS
): EventThrottleDeadline {
  const start = windowStartedAt ?? now
  const deadlineAt = Math.min(now + delayMs, start + maxWindowMs)
  return {
    windowStartedAt: start,
    deadlineAt,
    delayMs: Math.max(0, deadlineAt - now)
  }
}

/** Decisão pura de refresh pendente: `force` em voo agenda nova rodada forçada. */
export function pendingRefreshDecision(
  forcePendingFlag: boolean,
  eventPendingFlag: boolean
): { run: boolean; force: boolean } {
  return { run: forcePendingFlag || eventPendingFlag, force: forcePendingFlag }
}

export interface DoneHistoryBotTarget {
  id: string
  name: string
  folder: string
  scope: CliScope
  node: BotNode
}

export interface DoneHistoryDependencies {
  bridge?: OrcaCliBridge
  now?: () => number
  getSnapshot?: () => TelemetrySnapshot | null
  listTargets?: (force: boolean) => Promise<DoneHistoryBotTarget[]>
  loadBotRecords?: () => Promise<BotFsRecord[]>
  /** Leitura local (somente leitura) de tempo/tokens para os itens finalizados. */
  readLocalUsage?: (options?: {
    now?: number
    chatIds?: readonly string[]
  }) => Promise<LocalUsageSnapshot>
  /** Teto real de contexto (tokens) por fonte `motor/modelo` (injetável em testes). */
  resolveModelContextLimits?: (
    sources: readonly string[]
  ) => Promise<Record<string, number>> | Record<string, number>
}

function minimalBotNode(target: {
  id: string
  name: string
  folder: string
  scope: CliScope
}): BotNode {
  const hostKind = target.scope === 'remote' ? 'ssh' : 'local'
  return {
    id: target.id,
    folder: target.folder,
    name: target.name,
    roleLabel: '',
    agent: 'opencode',
    modelLabel: '',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#475569',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostKind,
    hostId: hostKind === 'local' ? 'local' : target.id
  }
}

async function resolveHistoryTargets(
  historyBridge: OrcaCliBridge,
  force: boolean,
  deps: DoneHistoryDependencies
): Promise<DoneHistoryBotTarget[]> {
  if (deps.listTargets) return deps.listTargets(force)
  const snapshot = deps.getSnapshot ? deps.getSnapshot() : latestSnapshot ?? cached
  if (snapshot && Array.isArray(snapshot.bots) && snapshot.bots.length > 0) {
    return snapshot.bots.map((bot) => {
      const hostId = (bot.hostId ?? '').trim().toLowerCase()
      const scope: CliScope =
        bot.hostKind === 'ssh'
          ? 'remote'
          : bot.hostKind === 'local'
            ? 'local'
            : hostId && hostId !== 'local'
              ? 'remote'
              : 'local'
      return { id: bot.id, name: bot.name, folder: bot.folder, scope, node: bot }
    })
  }

  let listed: BotListEntry[] | null = null
  try {
    if (typeof historyBridge.botList === 'function') {
      listed = await historyBridge.botList(force)
    }
  } catch {
    listed = null
  }
  if (Array.isArray(listed) && listed.length > 0) {
    const targets: DoneHistoryBotTarget[] = []
    for (const entry of listed) {
      if (!entry || isIgnoredBot(entry)) continue
      const name = (entry.name ?? '').trim()
      const id = (entry.id ?? '').trim() || name
      if (!name && !id) continue
      let scope: CliScope = 'local'
      try {
        if (typeof historyBridge.botScopeFor === 'function') {
          const resolved = historyBridge.botScopeFor(name || id, id)
          if (resolved === 'remote' || resolved === 'local') scope = resolved
        }
      } catch {
        scope = 'local'
      }
      const folder = name || id
      targets.push({
        id,
        name: name || id,
        folder,
        scope,
        node: minimalBotNode({ id, name: name || id, folder, scope })
      })
    }
    if (targets.length > 0) return targets
  }

  const readRecords = deps.loadBotRecords ?? loadBotRecords
  const records = await readRecords().catch(() => [] as BotFsRecord[])
  const targets: DoneHistoryBotTarget[] = []
  for (const record of records) {
    if (!record || isIgnoredBot(record)) continue
    const name = (record.name ?? '').trim()
    const id = (record.id ?? '').trim() || name
    if (!name && !id) continue
    const scope: CliScope = record.hostKind === 'ssh' ? 'remote' : 'local'
    const folder = (record.folder ?? '').trim() || name || id
    targets.push({
      id,
      name: name || id,
      folder,
      scope,
      node: minimalBotNode({ id, name: name || id, folder, scope })
    })
  }
  return targets
}

function addSessionOwnerKeys(
  targetMap: Record<string, DelegatedSessionBotOwner>,
  keys: readonly (string | null | undefined)[],
  owner: DelegatedSessionBotOwner
): void {
  for (const raw of keys) {
    const key = normalizeSessionBotKey(raw ?? undefined)
    if (key && !targetMap[key]) targetMap[key] = owner
  }
}

function sessionOwnerKeysForChat(chat: RawBotChat | undefined): string[] {
  if (!chat) return []
  return [chat.id, chat.orcaSessionId].filter(
    (value): value is string => typeof value === 'string' && value.trim() !== ''
  )
}

function collectDoneHistorySessionOwners(
  snapshot: TelemetrySnapshot | null | undefined,
  bots: readonly BotNode[]
): Record<string, DelegatedSessionBotOwner> {
  const owners: Record<string, DelegatedSessionBotOwner> = {}
  const sources: Array<TelemetrySnapshot['sessionBots'] | null | undefined> = [
    lastFullSessionBots,
    snapshot?.sessionBots
  ]
  for (const source of sources) {
    if (!source) continue
    for (const [sessionId, ref] of Object.entries(source)) {
      const key = normalizeSessionBotKey(sessionId)
      if (!key || owners[key]) continue
      const bot = bots.find(
        (candidate) =>
          (ref.botId && candidate.id === ref.botId) ||
          (ref.botName && candidate.name === ref.botName)
      )
      owners[key] = {
        ...(ref.botId ? { botId: ref.botId } : {}),
        ...(ref.botName ? { botName: ref.botName } : {}),
        ...(bot?.folder ? { folder: bot.folder } : {}),
        ...(bot?.hostId ? { hostId: bot.hostId } : {}),
        ...(ref.accentHex ? { accentHex: ref.accentHex } : {})
      }
    }
  }
  for (const bot of bots) {
    const owner: DelegatedSessionBotOwner = {
      botId: bot.id,
      botName: bot.name,
      ...(bot.folder ? { folder: bot.folder } : {}),
      ...(bot.hostId ? { hostId: bot.hostId } : {}),
      ...(bot.accentHex ? { accentHex: bot.accentHex } : {})
    }
    addSessionOwnerKeys(
      owners,
      [
        bot.telemetryChat?.sessionId,
        bot.latestChat?.sessionId,
        bot.recentNonHomeChat?.sessionId,
        ...(bot.activeWorkers ?? []).flatMap((worker) => [worker.chatId, worker.creatorSessionId])
      ],
      owner
    )
  }
  return owners
}

function doneHistoryHasUnresolvedSessionOwners(
  items: readonly DoneHistoryItem[],
  owners: Readonly<Record<string, DelegatedSessionBotOwner>>
): boolean {
  return items.some((item) =>
    (item.usage?.delegatedSessions ?? []).some((session) => {
      if (session.targetBotId && session.targetBotName) return false
      const keys = [session.sessionId, session.chatId, session.messageId]
        .map((value) => normalizeSessionBotKey(value ?? undefined))
        .filter(Boolean)
      return !keys.some((key) => Boolean(owners[key]))
    })
  )
}

export async function collectDoneHistory(
  orca: OrcaWorkerApi,
  input: { window?: DoneHistoryWindow; force?: boolean } | undefined,
  deps: DoneHistoryDependencies = {}
): Promise<DoneHistoryResult> {
  const now = deps.now ? deps.now() : Date.now()
  const force = Boolean(input?.force)
  const window = normalizeDoneHistoryWindow(input?.window)
  const historyBridge = deps.bridge ?? bridge
  try {
    const targets = await resolveHistoryTargets(historyBridge, force, deps)
    if (targets.length === 0) {
      return { ok: true, items: [], fetchedAtMs: now, cached: false }
    }
    let successCount = 0
    let allCached = true
    let truncated = false
    let lastError: string | null = null
    const outcomes = await mapWithConcurrency(
      targets,
      CLI_CONCURRENCY,
      async (target) => {
        try {
          const result = await historyBridge.botItemsAll(
            target.name,
            force,
            target.scope,
            target.id
          )
          successCount += 1
          if (!result.cached) allCached = false
          if (result.truncated) truncated = true
          return Array.isArray(result.items) ? result.items : []
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          lastError = message
          try {
            orca?.log?.(`Histórico de finalizados (${target.name}): ${message}`)
          } catch {
            // Log do host indisponível: segue coletando os demais bots.
          }
          return null as RawItem[] | null
        }
      }
    )
    const rawByBot: Record<string, RawItem[]> = {}
    outcomes.forEach((items, index) => {
      if (items === null) return
      const target = targets[index]
      rawByBot[target.id || target.name] = items
    })
    if (successCount === 0) {
      return {
        ok: false,
        items: [],
        fetchedAtMs: now,
        cached: false,
        error: lastError ?? 'Não foi possível carregar os itens finalizados.'
      }
    }
    const bots = targets.map((target) => target.node)
    const normalized = normalizeDoneHistoryItems(rawByBot, bots)
    const usageReader = deps.readLocalUsage ?? readLocalUsage
    // Histórico de itens não usa séries de chat: evita consultar mensagens de todos os chats.
    const localUsage = await usageReader({ now, chatIds: [] }).catch(() =>
      emptyLocalUsageSnapshot()
    )
    const sessionModelSources = new Set<string>()
    for (const info of Object.values(localUsage.sessionModels ?? {})) {
      if (!info?.model) continue
      const source = modelSourceForLaunch(info.provider ?? 'opencode', info.model)
      if (source) sessionModelSources.add(source)
    }
    const sourceList = [...sessionModelSources]
    const resolvedLimits =
      sourceList.length > 0
        ? await Promise.resolve(
            (deps.resolveModelContextLimits ??
              ((sources) => readModelContextLimits(sources)))(sourceList)
          ).catch(() => ({} as Record<string, number>))
        : {}
    const modelContextLimits: Record<string, number> = { ...resolvedLimits }
    for (const source of sourceList) {
      const limit = resolvedLimits[source]
      if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) continue
      const compact = compactModelLabel(modelLabelFor(source))
      if (compact && modelContextLimits[compact] === undefined) modelContextLimits[compact] = limit
    }
    const enriched = applyLocalUsageToDoneHistory(normalized, localUsage, modelContextLimits)
    const sessionSnapshot = deps.getSnapshot ? deps.getSnapshot() : latestSnapshot ?? cached
    const sessionOwners = collectDoneHistorySessionOwners(sessionSnapshot, bots)
    if (
      doneHistoryHasUnresolvedSessionOwners(enriched, sessionOwners) &&
      typeof historyBridge.botChats === 'function'
    ) {
      const chatLists = await mapWithConcurrency(targets, CLI_CONCURRENCY, (target) =>
        historyBridge
          .botChats(target.name, force, target.scope, target.id)
          .catch(() => [] as RawBotChat[])
      )
      chatLists.forEach((chats, index) => {
        const target = targets[index]
        if (!target) return
        const owner: DelegatedSessionBotOwner = {
          botId: target.id,
          botName: target.name,
          ...(target.folder ? { folder: target.folder } : {}),
          ...(target.node.hostId ? { hostId: target.node.hostId } : {}),
          ...(target.node.accentHex ? { accentHex: target.node.accentHex } : {})
        }
        for (const chat of chats ?? []) {
          addSessionOwnerKeys(sessionOwners, sessionOwnerKeysForChat(chat), owner)
        }
      })
    }
    applySessionBotOwnersToDelegatedSessions(enriched, sessionOwners, bots)
    const items = annotateDoneHistoryDisk(
      filterDoneHistoryItems(enriched, {
        window,
        outcome: 'all',
        now
      })
    )
    return {
      ok: true,
      items,
      fetchedAtMs: now,
      cached: allCached,
      ...(truncated ? { truncated: true } : {})
    }
  } catch (error) {
    return {
      ok: false,
      items: [],
      fetchedAtMs: now,
      cached: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

function applyAlertsStateToSnapshots(
  orca: OrcaWorkerApi,
  alertsState: TelemetryAlertsState
): TelemetrySnapshot | null {
  if (latestSnapshot) {
    latestSnapshot = toJsonSnapshot({ ...latestSnapshot, alertsState })
  }
  if (!cached) return null
  const previousRevision = revision
  revision += 1
  const candidate = toJsonSnapshot({ ...cached, revision, alertsState })
  const stores = extractWireSnapshotAndColdStores(candidate)
  const prepared = prepareSnapshotCandidate(stores.wireSnapshot, MAX_POST_BYTES)
  if (!prepared.withinBudget) {
    revision = previousRevision
    return null
  }
  const updated = toJsonSnapshot(prepared.snapshot)
  const updatedFull = toJsonSnapshot({ ...candidate, revision })
  cached = updatedFull
  cachedWire = updated
  latestSnapshot = updatedFull
  rememberColdStores(stores)
  lastSignature = signatureOf(updatedFull)
  try {
    orca.panels.post('snapshot', updated)
  } catch {
    // Painel indisponível: o estado já está no tracker para o próximo snapshot.
  }
  return updatedFull
}

function fallbackSnapshot(): TelemetrySnapshot {
  return {
    generatedAtMs: Date.now(),
    revision: 0,
    bots: [],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}

function scheduleNextTick(orca: OrcaWorkerApi): void {
  if (timer) clearTimeout(timer)
  const scheduledGeneration = generation
  timer = setTimeout(() => {
    if (scheduledGeneration !== generation) return
    void refresh(orca, false)
      .catch(() => undefined)
      .finally(() => {
        if (scheduledGeneration === generation) scheduleNextTick(orca)
      })
  }, refreshSeconds * 1000)
  if (typeof timer.unref === 'function') timer.unref()
}

function refresh(
  orca: OrcaWorkerApi,
  force: boolean,
  options: { fromEvent?: boolean } = {}
): Promise<TelemetrySnapshot> {
  if (refreshing) {
    if (force) forcePending = true
    else if (options.fromEvent) pendingEventRefresh = true
    return refreshing
  }
  const requestGeneration = generation
  const baseTask = (async () => {
    let currentForce = force
    let lastSnapshot: TelemetrySnapshot = toJsonSnapshot(cached ?? fallbackSnapshot())
    try {
      for (;;) {
        if (requestGeneration !== generation) {
          return currentWireSnapshot(lastSnapshot)
        }
        const settings = await readSettings(orca)
        if (requestGeneration !== generation) {
          return currentWireSnapshot(lastSnapshot)
        }
        refreshSeconds = settings.refreshIntervalSeconds
        ensureTimer(orca)
        const snapshot = await gather(orca, settings, currentForce)
        if (requestGeneration !== generation) {
          return currentWireSnapshot(lastSnapshot)
        }
        lastSnapshot = await publishSnapshot(orca, snapshot)
        if (requestGeneration !== generation) {
          return currentWireSnapshot(lastSnapshot)
        }
        const next = pendingRefreshDecision(forcePending, pendingEventRefresh)
        forcePending = false
        pendingEventRefresh = false
        if (!next.run) break
        currentForce = next.force
      }
      return currentWireSnapshot(lastSnapshot)
    } finally {
      forcePending = false
      pendingEventRefresh = false
    }
  })()
  let task: Promise<TelemetrySnapshot>
  task = baseTask.finally(() => {
    if (refreshing === task) refreshing = null
  })
  refreshing = task
  return task
}

function ensureTimer(orca: OrcaWorkerApi): void {
  if (timerStarted) return
  timerStarted = true
  scheduleNextTick(orca)
}

function onRelevantEvent(orca: OrcaWorkerApi, eventName: string): void {
  ensureTimer(orca)
  bridge.invalidateEventCaches(eventName)
  const now = Date.now()
  const schedule = computeEventDeadline(eventWindowStartedAt, now)
  eventWindowStartedAt = schedule.windowStartedAt
  if (debounceTimer) clearTimeout(debounceTimer)
  const scheduledGeneration = generation
  debounceTimer = setTimeout(() => {
    if (scheduledGeneration !== generation) return
    debounceTimer = null
    eventWindowStartedAt = null
    lastEventRefreshAt = Date.now()
    void refresh(orca, false, { fromEvent: true }).catch(() => undefined)
  }, schedule.delayMs)
  if (typeof debounceTimer.unref === 'function') debounceTimer.unref()
}

export function getWorkerLifecycleState(): {
  generation: number
  revision: number
  timerStarted: boolean
  timerActive: boolean
  debounceActive: boolean
  cached: boolean
  lastSignature: string
  previousNeedsYou: string[] | null
  refreshing: boolean
  forcePending: boolean
  pendingEventRefresh: boolean
  listeners: number
  pendingWarnings: string[]
} {
  return {
    generation,
    revision,
    timerStarted,
    timerActive: timer !== null,
    debounceActive: debounceTimer !== null,
    cached: cached !== null,
    lastSignature,
    previousNeedsYou: previousNeedsYou ? [...previousNeedsYou] : null,
    refreshing: refreshing !== null,
    forcePending,
    pendingEventRefresh,
    listeners: disposables.length,
    pendingWarnings: [...pendingWarnings]
  }
}

function roundDetailsFailure(
  provider: 'opencode' | 'antigravity',
  sessionId: string,
  roundIndex: number,
  error: string
): RoundDetailsResponse {
  return {
    ok: false,
    provider,
    sessionId,
    roundIndex,
    tools: [],
    durationResolution: provider === 'antigravity' ? 'sec' : 'ms',
    error
  }
}

export interface RoundDetailsHandlerDeps {
  opencodeDb?: RoundDetailsSqliteDatabase | null
  openOpencodeDb?: () => Promise<{
    db: RoundDetailsSqliteDatabase | null
    close(): void
  }>
  resolveTranscriptPath?: (sessionId: string) => Promise<string | undefined>
}

export async function handleRoundDetailsRequest(
  input: unknown,
  deps: RoundDetailsHandlerDeps = {}
): Promise<RoundDetailsResponse> {
  const raw = input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {}
  const rawProvider = raw.provider
  const provider =
    rawProvider === 'antigravity' || rawProvider === 'opencode'
      ? rawProvider
      : undefined
  const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId.trim() : ''
  const roundIndex = typeof raw.roundIndex === 'number' ? raw.roundIndex : -1
  if (!provider) {
    return roundDetailsFailure('opencode', sessionId, roundIndex, 'invalid request')
  }
  try {
    let messageId = typeof raw.messageId === 'string' ? raw.messageId.trim() : ''
    if (!messageId && provider === 'opencode') {
      messageId = getCachedOpenCodeMessageId(sessionId, roundIndex) ?? ''
    }
    let transcriptPath =
      typeof raw.transcriptPath === 'string' ? raw.transcriptPath.trim() : ''
    if (!transcriptPath && provider === 'antigravity') {
      transcriptPath = getCachedAntigravityTranscriptPath(sessionId) ?? ''
      if (!transcriptPath) {
        const resolver =
          deps.resolveTranscriptPath ?? ((id: string) => resolveAntigravityTranscriptPath(id))
        transcriptPath = (await resolver(sessionId).catch(() => undefined)) ?? ''
      }
    }
    const request: RoundDetailsRequest = {
      provider,
      sessionId,
      roundIndex,
      ...(messageId ? { messageId } : {}),
      ...(transcriptPath ? { transcriptPath } : {})
    }
    if (provider === 'antigravity') {
      return readRoundDetails(request, {
        transcriptIndexCache,
        memoryCache: roundDetailsMemoryCache
      })
    }
    let db = deps.opencodeDb
    let close: (() => void) | undefined
    if (db === undefined) {
      const opener = deps.openOpencodeDb ?? (() => openLocalOpencodeReadOnly())
      const handle = await opener().catch(() => ({
        db: null,
        close: () => undefined
      }))
      db = handle.db
      close = handle.close
    }
    try {
      return readRoundDetails(request, {
        opencodeDb: db ?? null,
        memoryCache: roundDetailsMemoryCache
      })
    } finally {
      close?.()
    }
  } catch {
    return roundDetailsFailure(provider, sessionId, roundIndex, 'round details unavailable')
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  generation += 1
  bridge.setLogger((line) => {
    try {
      orca.log(line)
    } catch {
      // log do host indisponível: o diagnostics já carrega o resumo.
    }
  })
  const track = <T extends { dispose(): void }>(disposable: T): T => {
    disposables.push(disposable)
    return disposable
  }

  track(
    orca.panels.handle('snapshot:initial', async () => {
      if (cached) {
        ensureTimer(orca)
        return currentWireSnapshot(cached)
      }
      return refresh(orca, false)
    })
  )

  track(
    orca.panels.handle('snapshot:refresh', async (input) => {
      return refresh(orca, Boolean(input?.force) || cached === null)
    })
  )

  const host = orca.host as unknown as OpenHost
  const log = (line: string) => {
    try {
      orca.log(line)
    } catch {
      // log do host indisponível: a ação ainda devolve o fallback ao painel.
    }
  }
  track(
    orca.panels.handle('action:open-bot', async (input) => {
      const chatId = (input?.chatId ?? '').trim()
      const botName = (input?.botName ?? '').trim()
      const hostId = (input?.hostId ?? '').trim().toLowerCase()
      const localChat = chatId && botName && (hostId === '' || hostId === 'local')
      if (localChat && typeof bridge.openBotChat === 'function') {
        const opened = await bridge.openBotChat(botName, chatId)
        if (opened.ok) return { ok: true, opened: 'bot' }
        log(`Abrir chat ${chatId} de ${botName} via CLI falhou: ${opened.error ?? 'erro'}`)
      }
      return openBot(host, input, log)
    })
  )
  track(orca.panels.handle('action:home-back', async (input) => goHomeBack(host, input, log)))
  track(orca.panels.handle('action:open-workspace', async (input) => openWorkspace(host, input, log)))
  track(
    orca.panels.handle('action:terminal-peek', async (input) =>
      peekWorkerTerminal(host, input)
    )
  )
  track(
    orca.panels.handle('action:terminal-focus', async (input) =>
      focusWorkerTerminal(host, input)
    )
  )
  track(
    orca.panels.handle('action:worker-report', async (input) => readWorkerReport(input))
  )
  track(
    orca.panels.handle('action:item-insights', async (input) => {
      const snapBots = cached?.bots ?? []
      const bots =
        Array.isArray(input?.bots) && input.bots.length > 0
          ? input.bots
          : snapBots.map((bot) => ({
              id: bot.id,
              ...(bot.name ? { name: bot.name } : {}),
              ...(bot.folder ? { folder: bot.folder } : {}),
              ...(bot.hostId ? { hostId: bot.hostId } : {})
            }))
      const sessionBots =
        input?.sessionBots && Object.keys(input.sessionBots).length > 0
          ? input.sessionBots
          : cached?.sessionBots
      return readItemInsights({
        ...input,
        ...(input?.linkedPrState ? { linkedPrState: input.linkedPrState } : {}),
        ...(input?.linkedPrChecks ? { linkedPrChecks: input.linkedPrChecks } : {}),
        ...(bots.length > 0 ? { bots } : {}),
        ...(sessionBots ? { sessionBots } : {})
      })
    })
  )
  track(
    orca.panels.handle('bridge:reset-cache', async () => {
      bridge.invalidate()
      return refresh(orca, true)
    })
  )

  track(
    orca.panels.handle('assets:bots', async (input?: unknown) => {
      if (!latestBotAssets) {
        await refresh(orca, false).catch(() => null)
      }
      const assets: BotStaticAssetsPayload = latestBotAssets ?? {
        assetsVersion: '',
        bots: {},
        sessionBots: { botIds: [], sessions: {} }
      }
      const record =
        input && typeof input === 'object' && !Array.isArray(input)
          ? (input as Record<string, unknown>)
          : {}
      const ifNoneMatch =
        typeof record.ifNoneMatchAssetsVersion === 'string'
          ? record.ifNoneMatchAssetsVersion.trim()
          : ''
      if (ifNoneMatch && ifNoneMatch === assets.assetsVersion) {
        return { assetsVersion: assets.assetsVersion, bots: {}, notModified: true }
      }
      return assets
    })
  )

  track(
    orca.panels.handle('activity:detail', async (input) =>
      readActivityDetailResponse(input, latestActivityDetails)
    )
  )

  track(
    orca.panels.handle('item:details', async (input) =>
      readItemDetailsResponse(input, latestItemDetails)
    )
  )

  track(
    orca.panels.handle('rounds:details', async (input) =>
      handleRoundDetailsRequest(input)
    )
  )

  track(
    orca.panels.handle('hosts:list-paired', async () => {
      const settings = await readSettings(orca)
      bridge.configure(settings.targetEnvironment, settings.includeLocalBots, settings.cliPath ?? '')
      const servers = await bridge.listPairedServers(true).catch(() => [])
      return { servers }
    })
  )

  track(
    orca.panels.handle('settings:activate-paired-server', async (input) => {
      const selector = (input?.selector ?? '').trim()
      if (!selector || selector.toLowerCase() === 'local') {
        return { ok: false, error: 'Invalid paired server selector.' }
      }
      try {
        const settingsApi = orca.settings as unknown as {
          set?: (key: string, value: unknown) => Promise<unknown>
        }
        if (settingsApi?.set) {
          await settingsApi.set('targetEnvironment', selector)
        } else if (orca.host?.has?.('settings.set')) {
          await orca.host.call('settings.set', { key: 'targetEnvironment', value: selector })
        } else {
          return { ok: false, error: 'Settings write API is unavailable in this host.' }
        }
        await refresh(orca, true).catch(() => undefined)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    })
  )

  track(
    orca.panels.handle('action:diagnostics-memory', async () => {
      const settings = await readSettings(orca)
      const overlayPath = (settings.localOverlayPath || settings.localConfigPath || '').trim()
      const overlay = await loadLocalOverlay({
        configPath: overlayPath || undefined
      }).catch(() => ({}))
      const measuredAtMs = Date.now()
      const effectiveTargetEnvironment = resolveEffectiveTargetEnvironment(
        settings.targetEnvironment,
        overlay.targetEnvironment
      )
      bridge.configure(effectiveTargetEnvironment, settings.includeLocalBots, settings.cliPath ?? '')
      const configuredTarget = effectiveTargetEnvironment.trim()
      const remoteConfigured =
        configuredTarget !== '' && configuredTarget.toLowerCase() !== 'local'
      const remoteEnvironment = remoteConfigured ? configuredTarget : ''
      const remoteDisplayName =
        overlay.remoteLabel?.trim() || settings.remoteLabel.trim() || configuredTarget || 'Remoto'
      if (remoteConfigured) {
        const [localOutcome, remoteOutcome] = await Promise.allSettled([
          bridge.diagnosticsMemory(null),
          bridge.diagnosticsMemory(configuredTarget)
        ])
        const local: MemoryDiagnosticsSide =
          localOutcome.status === 'fulfilled'
            ? memoryDiagnosticsSide(localOutcome.value)
            : memoryDiagnosticsFailureSide(localOutcome.reason, 'Orca local')
        const remote: MemoryDiagnosticsSide =
          remoteOutcome.status === 'fulfilled'
            ? memoryDiagnosticsSide(remoteOutcome.value)
            : memoryDiagnosticsFailureSide(remoteOutcome.reason, remoteDisplayName)
        return buildMemoryDiagnosticsResult({
          local,
          remote,
          remoteEnvironment,
          measuredAtMs
        })
      }
      const localOutcome = await Promise.allSettled([bridge.diagnosticsMemory(null)])
      const localSide = localOutcome[0]
      const local: MemoryDiagnosticsSide =
        localSide.status === 'fulfilled'
          ? memoryDiagnosticsSide(localSide.value)
          : memoryDiagnosticsFailureSide(localSide.reason, 'Orca local')
      const remote: MemoryDiagnosticsSide =
        memoryDiagnosticsFailureSide(new Error('remote environment not configured'), 'Ambiente remoto')
      return buildMemoryDiagnosticsResult({
        local,
        remote,
        remoteEnvironment,
        measuredAtMs
      })
    })
  )

  track(
    orca.panels.handle('action:items-history', async (input) => {
      try {
        const settings = await readSettings(orca)
        const overlayPath = (settings.localOverlayPath || settings.localConfigPath || '').trim()
        const overlay = await loadLocalOverlay({
          configPath: overlayPath || undefined
        }).catch(() => ({} as LocalOverlay))
        const effectiveTargetEnvironment = resolveEffectiveTargetEnvironment(
          settings.targetEnvironment,
          overlay.targetEnvironment
        )
        bridge.configure(effectiveTargetEnvironment, settings.includeLocalBots, settings.cliPath ?? '')
      } catch {
        // Configuração best-effort: collectDoneHistory devolve erro estruturado se a coleta falhar.
      }
      return collectDoneHistory(orca, input, { bridge })
    })
  )

  track(
    orca.panels.handle('action:alerts-snooze', async (input) => {
      const now = Date.now()
      const minutes =
        typeof input?.minutes === 'number' && Number.isFinite(input.minutes)
          ? input.minutes
          : 0
      const state = workerAlertTracker.snooze(minutes, now)
      const settings = await readSettings(orca).catch(() => null)
      const previous = cached?.alertsState ?? latestSnapshot?.alertsState
      const alertsState = workerAlertTracker.getAlertsState(
        {
          notifyOnWorkerFailure: settings
            ? settings.notifyOnWorkerFailure === true
            : previous?.failureOptIn === true,
          notifyOnStaleWorker: settings
            ? settings.notifyOnStaleWorker === true
            : previous?.staleOptIn === true
        },
        now
      )
      applyAlertsStateToSnapshots(orca, alertsState)
      return state
    })
  )

  track(
    orca.commands.register('team-flow.refresh', async () => {
      const snapshot = await refresh(orca, true)
      const needs = snapshot.summary.needsYou
      const active = snapshot.summary.activeWorkersLocal + snapshot.summary.activeWorkersSsh
      return `Snapshot atualizado: ${needs} pendência(s), ${active} worker(s) ativo(s).`
    })
  )

  for (const eventName of [
    'agent.status.changed',
    'workspace.created',
    'workspace.removed',
    'workspace.changed'
  ] as const) {
    track(orca.events.on(eventName, () => onRelevantEvent(orca, eventName)))
  }
}

export function deactivate(): void {
  generation += 1
  if (timer) clearTimeout(timer)
  if (debounceTimer) clearTimeout(debounceTimer)
  timer = null
  debounceTimer = null
  timerStarted = false
  cached = null
  cachedWire = null
  latestSnapshot = null
  latestBotAssets = null
  latestActivityDetails = new Map<string, string>()
  latestItemDetails = new Map<string, ItemDetailsPayload>()
  lastFullSessionBots = null
  workerAlertTracker.reset()
  lastSignature = ''
  previousNeedsYou = null
  refreshing = null
  forcePending = false
  pendingEventRefresh = false
  eventWindowStartedAt = null
  lastEventRefreshAt = 0
  pendingWarnings = []
  remoteAvatarErrorLogTimes.clear()
  lastActiveWorkers = 0
  revision = 0
  for (const disposable of disposables) {
    try {
      disposable.dispose()
    } catch {
      // listener já removido pelo host: segue limpando o restante.
    }
  }
  disposables = []
  bridge.setLogger(null)
  bridge.invalidate()
  roundDetailsMemoryCache.clear()
  transcriptIndexCache.clear()
  clearLocalUsageCaches()
  systemMetrics.reset()
  clearOpencodeConfigCache()
  clearAvatarCache()
}
