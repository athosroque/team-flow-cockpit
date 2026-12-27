// Módulo puro e 100% browser-safe de alertas desktop opt-in de workers.
// Não importa nada de Node: apenas contratos JSON de tipos do snapshot.
import type {
  AlertsSnoozeState,
  BotNode,
  CockpitThresholds,
  TelemetryAlertsState,
  TelemetrySnapshot,
  WorkerExecution
} from '../types'
import { workerLastActivityAtMs } from './view-helpers'

export const STALE_ALERT_MIN_THRESHOLD_SECONDS = 180
export const STALE_CONFIRMATION_MIN_GAP_MS = 10_000
export const POLL_CLOCK_JUMP_MS = 120_000
export const WORKER_ALERT_COOLDOWN_MS = 900_000

export type WorkerAlertKind = 'stale' | 'failed' | 'permission'

export interface WorkerAlertSettings {
  notifyOnWorkerFailure: boolean
  notifyOnStaleWorker: boolean
}

export interface WorkerAlertEvent {
  kind: WorkerAlertKind
  workerKey: string
  scope: 'local' | 'remote'
  botId: string
  botName: string
  workerLabel: string
  dispatchId: string
  workspaceLabel: string
  staleSeconds?: number
  lastOutputAtMs?: number
  reason?: string
}

export interface EvaluateWorkerAlertsInput {
  snapshot: TelemetrySnapshot
  settings: WorkerAlertSettings
  thresholds?: CockpitThresholds
  now: number
}

type WorkerWithStructuredFlag = WorkerExecution & { structuredHostOwned?: boolean }
type AlertScope = 'local' | 'remote'

interface WorkerEntry {
  bot: BotNode
  worker: WorkerWithStructuredFlag
  scope: AlertScope
  workerKey: string
}

interface PendingStaleConfirmation {
  lastOutputAtMs: number
  firstSeenAtMs: number
}

interface ScopeDegradation {
  local: boolean
  remote: boolean
}

function resolveScope(bot: BotNode, worker: WorkerExecution): AlertScope {
  if (worker.hostKind === 'ssh' || bot.hostKind === 'ssh') return 'remote'
  if (worker.hostKind !== undefined || bot.hostKind !== undefined) return 'local'
  if (typeof worker.host === 'string' && worker.host.trim().toUpperCase() === 'SSH') {
    return 'remote'
  }
  return 'local'
}

function resolveWorkerKey(bot: BotNode, worker: WorkerExecution): string {
  if (worker.dispatchId) return worker.dispatchId
  if (worker.workspaceId) return worker.workspaceId
  return `${bot.id}:${worker.workspaceLabel ?? ''}`
}

function nonEmptyText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function resolveWorkerLabel(entry: WorkerEntry): string {
  const title = nonEmptyText(entry.worker.title)
  if (title !== undefined) return title
  const workspace = nonEmptyText(entry.worker.workspaceLabel)
  if (workspace !== undefined) return workspace
  const dispatchId = nonEmptyText(entry.worker.dispatchId)
  if (dispatchId !== undefined) return dispatchId
  return entry.workerKey
}

function collectWorkerEntries(snapshot: TelemetrySnapshot): WorkerEntry[] {
  const entries: WorkerEntry[] = []
  const bots = Array.isArray(snapshot.bots) ? snapshot.bots : []
  for (const bot of bots) {
    if (!bot) continue
    const workers = Array.isArray(bot.activeWorkers) ? bot.activeWorkers : []
    for (const rawWorker of workers) {
      if (!rawWorker) continue
      const worker = rawWorker as WorkerWithStructuredFlag
      entries.push({
        bot,
        worker,
        scope: resolveScope(bot, rawWorker),
        workerKey: resolveWorkerKey(bot, rawWorker)
      })
    }
  }
  return entries
}

function classifyDegradationSource(key: unknown): AlertScope | 'both' | null {
  if (typeof key !== 'string') return null
  const normalized = key.trim().toLowerCase()
  if (!normalized) return null
  const isWorkers = normalized === 'workers' || normalized.startsWith('workers:')
  const isWorktreePs =
    normalized === 'worktree-ps' || normalized.startsWith('worktree-ps:')
  if (!isWorkers && !isWorktreePs) return null
  if (
    normalized.startsWith('workers:local') ||
    normalized.startsWith('worktree-ps:local')
  ) {
    return 'local'
  }
  if (
    normalized.startsWith('workers:remote') ||
    normalized.startsWith('worktree-ps:remote')
  ) {
    return 'remote'
  }
  return 'both'
}

function isScopeDegraded(snapshot: TelemetrySnapshot, scope: AlertScope): boolean {
  const sources = snapshot.degradation?.sources
  if (!Array.isArray(sources)) return false
  for (const source of sources) {
    if (!source) continue
    if (source.state !== 'degraded' && source.state !== 'expired') continue
    const sourceScope = classifyDegradationSource(source.key)
    if (sourceScope === null) continue
    if (sourceScope === 'both' || sourceScope === scope) return true
  }
  return false
}

function currentFailureAlertKeys(entry: WorkerEntry): string[] {
  const keys: string[] = []
  if (entry.worker.permissionBlocked === true) {
    keys.push(`${entry.scope}:${entry.workerKey}:permission`)
  }
  if (entry.worker.state === 'failed') {
    keys.push(`${entry.scope}:${entry.workerKey}:failed`)
  }
  return keys
}

function collectCurrentFailureKeys(entries: WorkerEntry[]): Set<string> {
  const keys = new Set<string>()
  for (const entry of entries) {
    for (const key of currentFailureAlertKeys(entry)) keys.add(key)
  }
  return keys
}

function effectiveStaleThresholdMs(input: EvaluateWorkerAlertsInput): number {
  const rawSeconds =
    input.thresholds?.staleOutputSeconds ??
    input.snapshot.thresholds?.staleOutputSeconds ??
    STALE_ALERT_MIN_THRESHOLD_SECONDS
  const cfgSeconds =
    typeof rawSeconds === 'number' && Number.isFinite(rawSeconds)
      ? rawSeconds
      : STALE_ALERT_MIN_THRESHOLD_SECONDS
  return (
    Math.max(cfgSeconds, STALE_ALERT_MIN_THRESHOLD_SECONDS) * 1000
  )
}

function staleLastOutputAtMs(
  entry: WorkerEntry,
  now: number,
  effectiveThresholdMs: number,
  settings: WorkerAlertSettings,
  lastClockJumpAtMs: number | null
): number | null {
  if (settings.notifyOnStaleWorker !== true) return null
  const worker = entry.worker
  if (worker.structuredHostOwned === true) return null
  if (worker.kind === 'session') return null
  if (worker.state !== 'working') return null
  if (worker.permissionBlocked === true) return null
  const lastOutputAtMs = workerLastActivityAtMs(worker)
  if (
    typeof lastOutputAtMs !== 'number' ||
    !Number.isFinite(lastOutputAtMs) ||
    lastOutputAtMs <= 0 ||
    lastOutputAtMs > now
  ) {
    return null
  }
  const stateStartedAtMs = worker.stateStartedAtMs
  if (
    typeof stateStartedAtMs === 'number' &&
    Number.isFinite(stateStartedAtMs) &&
    stateStartedAtMs > 0 &&
    stateStartedAtMs <= now
  ) {
    if (now - stateStartedAtMs < effectiveThresholdMs) return null
  }
  if (now - lastOutputAtMs <= effectiveThresholdMs) return null
  if (
    lastClockJumpAtMs !== null &&
    lastOutputAtMs <= lastClockJumpAtMs &&
    now - lastClockJumpAtMs < effectiveThresholdMs
  ) {
    return null
  }
  return lastOutputAtMs
}

export class WorkerAlertTracker {
  private initialized = false
  private lastPollAtMs = 0
  private lastClockJumpAtMs: number | null = null
  private snoozedUntilMs: number | null = null
  private knownFailureKeys = new Set<string>()
  private pendingStale = new Map<string, PendingStaleConfirmation>()
  private notifiedStaleSignature = new Map<string, number>()
  private lastStaleAlertAtMs = new Map<string, number>()
  private lastFailureAlertAtMs = new Map<string, number>()

  evaluate(input: EvaluateWorkerAlertsInput): WorkerAlertEvent[] {
    const { snapshot, settings, now } = input
    if (!Number.isFinite(now)) return []

    const entries = collectWorkerEntries(snapshot)
    const degraded: ScopeDegradation = {
      local: isScopeDegraded(snapshot, 'local'),
      remote: isScopeDegraded(snapshot, 'remote')
    }
    const currentFailureKeys = collectCurrentFailureKeys(entries)

    // 1º poll: apenas aprende o baseline de falhas/permissões/stale, sem alertar.
    if (!this.initialized) {
      this.initialized = true
      this.lastPollAtMs = now
      this.pendingStale.clear()
      this.knownFailureKeys = new Set(currentFailureKeys)
      const effectiveThresholdMs = effectiveStaleThresholdMs(input)
      this.seedKnownStaleSignatures(entries, degraded, now, effectiveThresholdMs)
      return []
    }

    // Salto de relógio / retorno de hibernação: zera pendências e não alerta.
    const clockJumped = now < this.lastPollAtMs || now - this.lastPollAtMs > POLL_CLOCK_JUMP_MS
    if (clockJumped) {
      this.pendingStale.clear()
      this.lastPollAtMs = now
      this.lastClockJumpAtMs = now
      this.rebaseKnownFailureKeys(currentFailureKeys, degraded)
      return []
    }

    // Snooze ativo: continua atualizando o baseline silenciosamente, sem alertar.
    if (this.isSnoozed(now)) {
      this.pendingStale.clear()
      this.lastPollAtMs = now
      this.rebaseKnownFailureKeys(currentFailureKeys, degraded)
      const effectiveThresholdMs = effectiveStaleThresholdMs(input)
      this.seedKnownStaleSignatures(entries, degraded, now, effectiveThresholdMs)
      return []
    }

    const effectiveThresholdMs = effectiveStaleThresholdMs(input)
    const events: WorkerAlertEvent[] = []
    const baseFields = (entry: WorkerEntry) => ({
      workerKey: entry.workerKey,
      scope: entry.scope,
      botId: entry.bot.id,
      botName: entry.bot.name,
      workerLabel: resolveWorkerLabel(entry),
      dispatchId: entry.worker.dispatchId ?? '',
      workspaceLabel: entry.worker.workspaceLabel ?? ''
    })

    // Falhas/permissões: apenas transição de sinal autoritativo, nunca regex.
    if (settings.notifyOnWorkerFailure === true) {
      const emittedFailureKeys = new Set<string>()
      for (const entry of entries) {
        if (degraded[entry.scope]) continue
        const kind: WorkerAlertKind | null =
          entry.worker.permissionBlocked === true
            ? 'permission'
            : entry.worker.state === 'failed'
              ? 'failed'
              : null
        if (kind === null) continue
        const alertKey = `${entry.scope}:${entry.workerKey}:${kind}`
        if (this.knownFailureKeys.has(alertKey)) continue
        if (emittedFailureKeys.has(alertKey)) continue
        const lastAlertAtMs = this.lastFailureAlertAtMs.get(entry.workerKey)
        if (lastAlertAtMs !== undefined && now - lastAlertAtMs < WORKER_ALERT_COOLDOWN_MS) {
          continue
        }
        this.lastFailureAlertAtMs.set(entry.workerKey, now)
        emittedFailureKeys.add(alertKey)
        const reason = nonEmptyText(entry.worker.failureSummary)
        events.push({
          kind,
          ...baseFields(entry),
          ...(reason !== undefined ? { reason } : {})
        })
      }
    }

    // Stale: histerese de 2 polls consecutivos com o mesmo lastOutputAtMs.
    const presentWorkerKeys = new Set<string>()
    const staleCandidates = new Map<
      string,
      { entry: WorkerEntry; lastOutputAtMs: number }
    >()
    for (const entry of entries) {
      presentWorkerKeys.add(entry.workerKey)
      const lastOutputAtMs = degraded[entry.scope]
        ? null
        : staleLastOutputAtMs(
            entry,
            now,
            effectiveThresholdMs,
            settings,
            this.lastClockJumpAtMs
          )
      if (lastOutputAtMs === null) {
        this.pendingStale.delete(entry.workerKey)
        continue
      }
      if (!staleCandidates.has(entry.workerKey)) {
        staleCandidates.set(entry.workerKey, { entry, lastOutputAtMs })
      }
    }
    for (const pendingKey of Array.from(this.pendingStale.keys())) {
      if (!presentWorkerKeys.has(pendingKey) || !staleCandidates.has(pendingKey)) {
        this.pendingStale.delete(pendingKey)
      }
    }
    for (const [workerKey, candidate] of staleCandidates) {
      const { entry, lastOutputAtMs } = candidate
      const pending = this.pendingStale.get(workerKey)
      if (!pending || pending.lastOutputAtMs !== lastOutputAtMs) {
        this.pendingStale.set(workerKey, { lastOutputAtMs, firstSeenAtMs: now })
        continue
      }
      if (now - pending.firstSeenAtMs < STALE_CONFIRMATION_MIN_GAP_MS) continue
      if (this.notifiedStaleSignature.get(workerKey) === lastOutputAtMs) continue
      const lastAlertAtMs = this.lastStaleAlertAtMs.get(workerKey)
      if (lastAlertAtMs !== undefined && now - lastAlertAtMs < WORKER_ALERT_COOLDOWN_MS) {
        continue
      }
      this.notifiedStaleSignature.set(workerKey, lastOutputAtMs)
      this.lastStaleAlertAtMs.set(workerKey, now)
      events.push({
        kind: 'stale',
        ...baseFields(entry),
        staleSeconds: Math.floor((now - lastOutputAtMs) / 1000),
        lastOutputAtMs
      })
    }

    this.lastPollAtMs = now
    this.rebaseKnownFailureKeys(currentFailureKeys, degraded)
    return events
  }

  snooze(minutes: number, now: number): AlertsSnoozeState {
    if (!Number.isFinite(minutes) || minutes <= 0) {
      this.snoozedUntilMs = null
      return { snoozedUntilMs: this.snoozedUntilMs }
    }
    this.snoozedUntilMs = now + Math.round(minutes * 60_000)
    this.pendingStale.clear()
    return { snoozedUntilMs: this.snoozedUntilMs }
  }

  isSnoozed(now: number): boolean {
    if (this.snoozedUntilMs === null) return false
    if (now < this.snoozedUntilMs) return true
    this.snoozedUntilMs = null
    return false
  }

  getSnoozeState(now?: number): AlertsSnoozeState {
    if (now !== undefined) this.isSnoozed(now)
    return { snoozedUntilMs: this.snoozedUntilMs }
  }

  getAlertsState(settings: WorkerAlertSettings, now?: number): TelemetryAlertsState {
    if (now !== undefined) this.isSnoozed(now)
    return {
      failureOptIn: settings.notifyOnWorkerFailure === true,
      staleOptIn: settings.notifyOnStaleWorker === true,
      snoozedUntilMs: this.snoozedUntilMs
    }
  }

  reset(): void {
    this.initialized = false
    this.lastPollAtMs = 0
    this.lastClockJumpAtMs = null
    this.snoozedUntilMs = null
    this.knownFailureKeys.clear()
    this.pendingStale.clear()
    this.notifiedStaleSignature.clear()
    this.lastStaleAlertAtMs.clear()
    this.lastFailureAlertAtMs.clear()
  }

  private seedKnownStaleSignatures(
    entries: WorkerEntry[],
    degraded: ScopeDegradation,
    now: number,
    effectiveThresholdMs: number
  ): void {
    const settings: WorkerAlertSettings = {
      notifyOnWorkerFailure: false,
      notifyOnStaleWorker: true
    }
    for (const entry of entries) {
      if (degraded[entry.scope]) continue
      const lastOutputAtMs = staleLastOutputAtMs(
        entry,
        now,
        effectiveThresholdMs,
        settings,
        this.lastClockJumpAtMs
      )
      if (lastOutputAtMs === null) continue
      this.notifiedStaleSignature.set(entry.workerKey, lastOutputAtMs)
    }
  }

  private rebaseKnownFailureKeys(
    currentFailureKeys: Set<string>,
    degraded: ScopeDegradation
  ): void {
    const next = new Set<string>(currentFailureKeys)
    for (const scope of ['local', 'remote'] as const) {
      if (!degraded[scope]) continue
      const prefix = `${scope}:`
      for (const key of this.knownFailureKeys) {
        if (key.startsWith(prefix)) next.add(key)
      }
    }
    this.knownFailureKeys = next
  }
}
