import { existsSync } from 'node:fs'
import type { OrcaWorkerApi } from 'orca/worker'
import type { ActivityFeedWorkerMeta } from '../data/activity-feed'
import { modelSourceForLaunch } from '../data/bot-fs-reader'
import { modelChatForBotProvider } from '../data/graph-builder'
import { loadLocalOverlay } from '../data/local-overlay'
import type { LocalUsageReadOptions } from '../data/local-usage'
import {
  createBridge,
  MAX_WORKER_LIST_PAGES,
  WORKER_LIST_PAGE_SIZE,
  type OrcaCliBridge
} from '../data/orca-cli-bridge'
import { extractOrcaSessionIds, normalizeOrcaSessionId } from '../data/orca-session'
import type { RemoteAvatarErrorInfo } from '../data/remote-bot-avatars'
import {
  RoundDetailsMemoryCache,
  TranscriptIndexCache
} from '../data/round-details-reader'
import { createSystemMetricsCollector } from '../data/system-metrics'
import { WorkerAlertTracker } from '../data/worker-alerts'
import type {
  BotFsRecord,
  BotStaticAssetsPayload,
  DoneHistoryResult,
  ItemDetailsPayload,
  LocalUsageSnapshot,
  PanelLanguageSetting,
  RawBotChat,
  RawWorktree,
  RawWorktreeAgent,
  RawWorker,
  SessionModelInfo,
  TelemetrySnapshot
} from '../types'

export const MAX_WORKER_SHOWS = 6
export const DEFAULT_REFRESH_SECONDS = 15
const DEFAULT_TARGET_ENVIRONMENT = 'local'
const REMOTE_AVATAR_ERROR_LOG_THROTTLE_MS = 60_000
const MAX_REMOTE_AVATAR_ERROR_KEYS = 32

export const bridge = createBridge()
export const systemMetrics = createSystemMetricsCollector()
export const workerAlertTracker = new WorkerAlertTracker()
export const roundDetailsMemoryCache = new RoundDetailsMemoryCache()
export const transcriptIndexCache = new TranscriptIndexCache()

export const workerRuntime = {
  cached: null as TelemetrySnapshot | null,
  cachedWire: null as TelemetrySnapshot | null,
  latestSnapshot: null as TelemetrySnapshot | null,
  latestBotAssets: null as BotStaticAssetsPayload | null,
  latestActivityDetails: new Map<string, string>(),
  latestItemDetails: new Map<string, ItemDetailsPayload>(),
  lastFullSessionBots: null as TelemetrySnapshot['sessionBots'] | null,
  revision: 0,
  generation: 0,
  lastSignature: '',
  previousNeedsYou: null as Set<string> | null,
  lastActiveWorkers: 0,
  pendingWarnings: [] as string[]
}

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
export function annotateWorktreesDisk(trees: RawWorktree[]): RawWorktree[] {
  return trees.map((tree) => {
    const hostId = (tree.hostId ?? '').trim().toLowerCase()
    const remote = tree.hostLabel === 'SSH' || (hostId !== '' && hostId !== 'local')
    if (remote) return tree
    const candidate = worktreePathFromId(tree.path) || worktreePathFromId(tree.worktreeId)
    if (!candidate) return tree
    return { ...tree, pathExists: safePathExists(candidate) }
  })
}

export function annotateWorkersDisk(workers: RawWorker[]): RawWorker[] {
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

export function annotateDoneHistoryDisk(items: DoneHistoryResult['items']): DoneHistoryResult['items'] {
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
export function reportRemoteAvatarError(orca: OrcaWorkerApi, info: RemoteAvatarErrorInfo): void {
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

export function rememberPendingWarning(warning: string): void {
  const key = pendingWarningKey(warning)
  const existing = workerRuntime.pendingWarnings.findIndex((entry) => pendingWarningKey(entry) === key)
  if (existing >= 0) {
    workerRuntime.pendingWarnings[existing] = warning
    return
  }
  workerRuntime.pendingWarnings.push(warning)
}


export function clearRemoteAvatarErrorLogs(): void {
  remoteAvatarErrorLogTimes.clear()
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

export function environmentDetail(targetEnvironment: string): string | undefined {
  const name = targetEnvironment.trim()
  return name && name.toLowerCase() !== 'local' ? name : undefined
}

/**
 * Worktree vindo do host remoto (SSH): rótulo genérico `SSH`, nome real do ambiente em
 * `hostDetail` e `hostId` canônico (`runtime:<envId>`) preservado para `workspace.open`.
 */
export function normalizeRemoteWorktree(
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
export function normalizeRemoteWorker(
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
export function normalizeLocalWorker(raw: RawWorker): RawWorker {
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

export function enrichBotChatsWithSessionModels(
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

export function collectBotModelSources(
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


export function collectTaskSessionIds(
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

export function activityWorkerMetaFor(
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
