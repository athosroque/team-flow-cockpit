// Worker do Team Flow Cockpit (trusted-worker). Agrega bots (~/.orca/bots), itens e workers
// (CLI `orca ... --json`, com cache), monta o snapshot via graph-builder e alimenta os painéis,
// a barra de status e as notificações. A ativação NÃO chama o CLI: o primeiro snapshot só é
// montado no primeiro uso (request, evento, comando ou timer de segurança).
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
import { isIgnoredBot, loadBotRecords, mergeBotRecords } from './data/bot-fs-reader'
import { loadLocalOverlay } from './data/local-overlay'
import { loadRemoteBotRecords } from './data/remote-bot-avatars'
import { buildSnapshot, isActiveWorker } from './data/graph-builder'
import { toJsonSnapshot } from './data/json-snapshot'
import { readOpencodeGlobalModel } from './data/opencode-config'
import {
  createBridge,
  CLI_CONCURRENCY,
  mapWithConcurrency,
  type CliScope
} from './data/orca-cli-bridge'
import { goHomeBack, openBot, openWorkspace, type OpenHost } from './data/open-actions'
import {
  buildMemoryDiagnosticsResult,
  createSystemMetricsCollector,
  memoryDiagnosticsFailureSide,
  memoryDiagnosticsSide
} from './data/system-metrics'
import type {
  BotFsRecord,
  BotMeta,
  MemoryDiagnosticsSide,
  RawBotChat,
  RawItem,
  RawWorker,
  RawWorktree,
  TelemetrySnapshot,
  WorkerShowInfo
} from './types'

const MAX_POST_BYTES = 256 * 1024
const MAX_WORKER_SHOWS = 6
/** Teto de `bot chats` por ciclo; só bots com sessão viva e com cache curto no bridge. */
const MAX_BOT_CHATS = 12
const DEBOUNCE_MS = 350
const EVENT_COALESCE_MS = 4_000
const DEFAULT_REFRESH_SECONDS = 15
const DEFAULT_TARGET_ENVIRONMENT = ''

const bridge = createBridge()
const systemMetrics = createSystemMetricsCollector()

let cached: TelemetrySnapshot | null = null
let revision = 0
let lastSignature = ''
let refreshing: Promise<TelemetrySnapshot> | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let lastEventRefreshAt = 0
let timer: ReturnType<typeof setTimeout> | null = null
let timerStarted = false
let refreshSeconds = DEFAULT_REFRESH_SECONDS
/** Números de itens needs-you já vistos; null antes do primeiro snapshot (não notificar). */
let previousNeedsYou: Set<number> | null = null
let lastActiveWorkers = 0

interface Settings {
  refreshIntervalSeconds: number
  notifyOnNeedsYou: boolean
  showDoneHours: number
  targetEnvironment: string
  includeLocalBots: boolean
  remoteLabel: string
  ownerName: string
  localConfigPath: string
}

async function readSettings(orca: OrcaWorkerApi): Promise<Settings> {
  let raw: Record<string, unknown> = {}
  try {
    raw = (await orca.settings.get()) as Record<string, unknown>
  } catch {
    raw = {}
  }
  const interval = Number(raw.refreshIntervalSeconds)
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
    localConfigPath:
      typeof raw.localConfigPath === 'string' ? raw.localConfigPath.trim() : ''
  }
}

/** Bots com worktree/agente em execução; só eles têm os chats consultados no ciclo. */
function workingBotNames(worktrees: RawWorktree[]): Set<string> {
  const names = new Set<string>()
  for (const tree of worktrees) {
    const bot = (tree.bot ?? '').trim().toLowerCase()
    if (!bot) continue
    const status = (tree.status ?? '').toLowerCase()
    const live =
      status === 'working' ||
      status === 'permission' ||
      (tree.agents ?? []).some((agent) => (agent.state ?? '').toLowerCase() === 'working')
    if (live) names.add(bot)
  }
  return names
}

/** `'local'`/vazio significa "local ao host consultado": no escopo remoto vira o host real. */
function isLocalHostValue(host: string | null | undefined): boolean {
  const value = (host ?? '').trim().toLowerCase()
  return value === '' || value === 'local'
}

function environmentDetail(settings: Settings): string | undefined {
  const name = settings.targetEnvironment.trim()
  return name && name.toLowerCase() !== 'local' ? name : undefined
}

/**
 * Worktree vindo do host remoto (SSH): rótulo genérico `SSH`, nome real do ambiente em
 * `hostDetail` e `hostId` canônico (`runtime:<envId>`) preservado para `workspace.open`.
 */
function normalizeRemoteWorktree(
  tree: RawWorktree,
  remoteHostId: string | null,
  settings: Settings
): RawWorktree {
  const hostId = isLocalHostValue(tree.hostId) ? remoteHostId ?? '' : tree.hostId ?? ''
  const hostDetail = tree.hostDetail?.trim() || environmentDetail(settings)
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
  settings: Settings
): RawWorker {
  const hostId = isLocalHostValue(raw.host) ? remoteHostId ?? '' : raw.hostId ?? raw.host ?? ''
  const hostDetail = raw.hostDetail?.trim() || environmentDetail(settings)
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

function isRemotePosixPath(value: string | null | undefined): boolean {
  const trimmed = (value ?? '').trim()
  return trimmed.startsWith('/home/') || trimmed.startsWith('/root/')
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
 * Worktree local: `local`/vazio vira `Local`; outro host pareado localmente ou caminho
 * POSIX remoto (`/home/`, `/root/`) no `win32` vira `SSH`.
 */
export function normalizeLocalWorktree(
  tree: RawWorktree,
  platform: NodeJS.Platform = process.platform,
  remoteHostId?: string | null,
  remoteHostDetail?: string | null
): RawWorktree {
  const hostId = (tree.hostId ?? '').trim()
  const posixOnWindows =
    platform === 'win32' && worktreePathCandidates(tree).some(isRemotePosixPath)
  if (isLocalHostValue(hostId) && !posixOnWindows) {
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

async function gather(
  orca: OrcaWorkerApi,
  settings: Settings,
  force: boolean
): Promise<TelemetrySnapshot> {
  const now = Date.now()
  bridge.configure(settings.targetEnvironment, settings.includeLocalBots)

  const overlay = await loadLocalOverlay({
    configPath: settings.localConfigPath || undefined
  }).catch(() => ({}))
  const remoteTarget = settings.targetEnvironment.trim()
  const remoteAvatarsEnabled = remoteTarget !== '' && remoteTarget.toLowerCase() !== 'local'
  const effectiveRemoteLabel = remoteAvatarsEnabled
    ? overlay.remoteLabel?.trim() || settings.remoteLabel.trim() || remoteTarget
    : ''
  const effectiveOwnerName = overlay.ownerName?.trim() || settings.ownerName.trim() || ''
  const [
    diskRecords,
    remoteRecords,
    botListOutcome,
    rawWorkers,
    rawWorktrees,
    remoteHostId,
    opencodeGlobalModel
  ] = await Promise.all([
    loadBotRecords().catch(() => []),
    remoteAvatarsEnabled
      ? loadRemoteBotRecords(settings.targetEnvironment, { force }).catch(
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
    readOpencodeGlobalModel().catch(() => null)
  ])

  const workers = rawWorkers.map((raw) =>
    bridge.workerScopeFor(raw.dispatchId) === 'remote'
      ? normalizeRemoteWorker(raw, remoteHostId, settings)
      : normalizeLocalWorker(raw)
  )
  const remoteDetail = environmentDetail(settings)
  const worktrees = rawWorktrees.map((tree) =>
    bridge.worktreeScopeFor(tree.worktreeId) === 'remote'
      ? normalizeRemoteWorktree(tree, remoteHostId, settings)
      : normalizeLocalWorktree(tree, process.platform, remoteHostId, remoteDetail)
  )

  const botList = botListOutcome.value.filter((entry) => !isIgnoredBot(entry))
  const botListOk = botListOutcome.ok
  const botMeta: BotMeta[] = botList.map((entry) => {
    const scope = bridge.botScopeFor(entry.name, entry.id)
    const hostId = scope === 'local' ? 'local' : remoteHostId ?? undefined
    const hostDetail = scope === 'local' ? undefined : environmentDetail(settings)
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
      ...(hostId ? { hostId } : {}),
      hostKind: scope === 'local' ? 'local' : 'ssh',
      ...(hostDetail ? { hostDetail } : {})
    }
  })

  const records = mergeBotRecords(diskRecords, botMeta, { botListOk, remoteRecords })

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
  const chatTargets = records
    .filter(
      (record) =>
        workingNames.has(record.name.toLowerCase()) || workingNames.has(record.folder.toLowerCase())
    )
    .slice(0, MAX_BOT_CHATS)
  const chatLists = await mapWithConcurrency(chatTargets, CLI_CONCURRENCY, (record) =>
    bridge
      .botChats(record.name, force, scopeForRecord(record))
      .catch(() => [] as RawBotChat[])
  )
  const botChats: Record<string, RawBotChat[]> = {}
  chatTargets.forEach((record, index) => {
    botChats[record.id] = chatLists[index] ?? []
  })

  const itemLists = await mapWithConcurrency(records, CLI_CONCURRENCY, (record) =>
    bridge.botItems(record.name, force, scopeForRecord(record)).catch(() => [] as RawItem[])
  )
  const itemsByBotName: Record<string, RawItem[]> = {}
  records.forEach((record, index) => {
    itemsByBotName[record.id] = itemLists[index] ?? []
  })

  const active = workers.filter(isActiveWorker).slice(0, MAX_WORKER_SHOWS)
  const shows = await Promise.all(
    active.map((worker) => bridge.workerShow(worker.dispatchId, force).catch(() => null))
  )
  const workerShows: Record<string, WorkerShowInfo> = {}
  shows.forEach((show) => {
    if (show) workerShows[show.dispatchId] = show
  })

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
    opencodeGlobalModel,
    localOverlay: overlay,
    ...(effectiveOwnerName ? { ownerName: effectiveOwnerName } : {}),
    ...(effectiveRemoteLabel ? { remoteLabel: effectiveRemoteLabel } : {})
  })
  const diagnostics = bridge.diagnostics()
  if (diagnostics) snapshot.diagnostics = diagnostics
  snapshot.systemMetrics = systemMetrics.sample(Date.now())
  return snapshot
}

function signatureOf(snapshot: TelemetrySnapshot): string {
  return JSON.stringify({ ...snapshot, revision: 0, generatedAtMs: 0 })
}

async function publish(orca: OrcaWorkerApi, snapshot: TelemetrySnapshot): Promise<void> {
  const clean = toJsonSnapshot(snapshot)
  const signature = signatureOf(clean)
  if (signature === lastSignature) return
  lastSignature = signature
  revision += 1
  clean.revision = revision
  const cachedSnapshot = toJsonSnapshot(clean)
  cached = cachedSnapshot

  const payload = JSON.stringify(cachedSnapshot)
  if (payload.length <= MAX_POST_BYTES) {
    orca.panels.post('snapshot', cachedSnapshot)
  } else {
    orca.log(`snapshot com ${payload.length} bytes ignorado (limite ${MAX_POST_BYTES})`)
  }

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
  if (previousNeedsYou === null) {
    previousNeedsYou = new Set(needsYou.map((item) => item.number))
  } else if (settings.notifyOnNeedsYou) {
    const fresh = needsYou.filter((item) => !previousNeedsYou?.has(item.number))
    for (const item of fresh) {
      await orca.host
        .call('notifications.show', {
          title: `Pendência humana: #${item.number}`,
          body: `${item.ownerBotName} · ${item.title}`
        })
        .catch(() => undefined)
    }
    previousNeedsYou = new Set(needsYou.map((item) => item.number))
  }
}

function scheduleNextTick(orca: OrcaWorkerApi): void {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    void refresh(orca, false)
      .catch(() => undefined)
      .finally(() => scheduleNextTick(orca))
  }, refreshSeconds * 1000)
  if (typeof timer.unref === 'function') timer.unref()
}

async function refresh(orca: OrcaWorkerApi, force: boolean): Promise<TelemetrySnapshot> {
  if (refreshing) return refreshing
  refreshing = (async () => {
    try {
      const settings = await readSettings(orca)
      refreshSeconds = settings.refreshIntervalSeconds
      ensureTimer(orca)
      const snapshot = await gather(orca, settings, force)
      await publish(orca, snapshot)
      return toJsonSnapshot(snapshot)
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

function ensureTimer(orca: OrcaWorkerApi): void {
  if (timerStarted) return
  timerStarted = true
  scheduleNextTick(orca)
}

function onRelevantEvent(orca: OrcaWorkerApi): void {
  ensureTimer(orca)
  if (debounceTimer) clearTimeout(debounceTimer)
  const elapsed = Date.now() - lastEventRefreshAt
  const wait = Math.max(DEBOUNCE_MS, EVENT_COALESCE_MS - elapsed)
  debounceTimer = setTimeout(() => {
    lastEventRefreshAt = Date.now()
    void refresh(orca, false).catch(() => undefined)
  }, wait)
  if (typeof debounceTimer.unref === 'function') debounceTimer.unref()
}

export default function activate(orca: OrcaWorkerApi): void {
  bridge.setLogger((line) => {
    try {
      orca.log(line)
    } catch {
      // log do host indisponível: o diagnostics já carrega o resumo.
    }
  })

  orca.panels.handle('snapshot:initial', async () => {
    if (cached) {
      ensureTimer(orca)
      return toJsonSnapshot(cached)
    }
    return refresh(orca, false)
  })

  orca.panels.handle('snapshot:refresh', async (input) => {
    return refresh(orca, Boolean(input?.force) || cached === null)
  })

  const host = orca.host as unknown as OpenHost
  const log = (line: string) => {
    try {
      orca.log(line)
    } catch {
      // log do host indisponível: a ação ainda devolve o fallback ao painel.
    }
  }
  orca.panels.handle('action:open-bot', async (input) => openBot(host, input, log))
  orca.panels.handle('action:home-back', async (input) => goHomeBack(host, input, log))
  orca.panels.handle('action:open-workspace', async (input) => openWorkspace(host, input, log))
  orca.panels.handle('action:diagnostics-memory', async () => {
    const settings = await readSettings(orca)
    const overlay = await loadLocalOverlay({
      configPath: settings.localConfigPath || undefined
    }).catch(() => ({}))
    const measuredAtMs = Date.now()
    const configuredTarget = settings.targetEnvironment.trim()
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

  orca.commands.register('team-flow.refresh', async () => {
    const snapshot = await refresh(orca, true)
    const needs = snapshot.summary.needsYou
    const active = snapshot.summary.activeWorkersLocal + snapshot.summary.activeWorkersSsh
    return `Snapshot atualizado: ${needs} pendência(s), ${active} worker(s) ativo(s).`
  })

  orca.events.on('agent.status.changed', () => onRelevantEvent(orca))
  orca.events.on('workspace.created', () => onRelevantEvent(orca))
  orca.events.on('workspace.removed', () => onRelevantEvent(orca))
  orca.events.on('workspace.changed', () => onRelevantEvent(orca))
}

export function deactivate(): void {
  if (timer) clearTimeout(timer)
  if (debounceTimer) clearTimeout(debounceTimer)
  timer = null
  debounceTimer = null
  void lastActiveWorkers
}
