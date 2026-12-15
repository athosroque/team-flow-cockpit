import * as os from 'node:os'
import { formatBrasiliaClock } from './view-helpers'
import type {
  MemoryDiagnosticsHost,
  MemoryDiagnosticsParsed,
  MemoryDiagnosticsResult,
  MemoryDiagnosticsSide,
  SystemMetricsSnapshot
} from '../types'

export interface ProcessCpuUsage {
  user: number
  system: number
}

export interface CpuTimesSample {
  user: number
  nice: number
  sys: number
  idle: number
  irq: number
}

export interface HostCpuCoreSample {
  model?: string
  speed?: number
  times: CpuTimesSample
}

export interface CpuTickTotals {
  idle: number
  total: number
}

export interface SystemMetricsBaseline {
  atMs: number
  processCpu: ProcessCpuUsage
  hostCpu: CpuTickTotals
}

export interface SystemMetricsInput {
  nowMs: number
  rssBytes: number
  processCpu: ProcessCpuUsage
  hostCpus: readonly HostCpuCoreSample[]
  totalMemBytes: number
  freeMemBytes: number
}

export interface SystemMetricsDeps {
  now?: () => number
  memoryUsage?: () => { rss: number }
  cpuUsage?: () => ProcessCpuUsage
  cpus?: () => readonly HostCpuCoreSample[]
  totalmem?: () => number
  freemem?: () => number
}

export interface SystemMetricsCollector {
  sample(atMs?: number): SystemMetricsSnapshot
  reset(): void
}

export interface HostMemoryMetrics {
  totalMemBytes: number
  freeMemBytes: number
  usedMemBytes: number
  memoryUsagePercent: number
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nonNegativeNumber(value: unknown): number | null {
  const number = finiteNumber(value)
  return number !== null && number >= 0 ? number : null
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

function safeCall<T>(fn: () => T, fallback: T): T {
  try {
    return fn()
  } catch {
    return fallback
  }
}

export function aggregateCpuTicks(cores: readonly HostCpuCoreSample[] | null | undefined): CpuTickTotals {
  let idle = 0
  let total = 0
  if (!Array.isArray(cores)) return { idle: 0, total: 0 }
  for (const core of cores) {
    const times = core?.times
    if (!times) continue
    const user = nonNegativeNumber(times.user) ?? 0
    const nice = nonNegativeNumber(times.nice) ?? 0
    const sys = nonNegativeNumber(times.sys) ?? 0
    const coreIdle = nonNegativeNumber(times.idle) ?? 0
    const irq = nonNegativeNumber(times.irq) ?? 0
    idle += coreIdle
    total += user + nice + sys + coreIdle + irq
  }
  return { idle, total }
}

export function computeHostCpuPercent(
  previous: CpuTickTotals | null,
  current: CpuTickTotals
): number | null {
  if (!previous) return null
  const totalDelta = current.total - previous.total
  if (!Number.isFinite(totalDelta) || totalDelta <= 0) return null
  const idleDelta = Math.max(0, Math.min(totalDelta, current.idle - previous.idle))
  const busyDelta = Math.max(0, totalDelta - idleDelta)
  return round1(clampPercent((busyDelta / totalDelta) * 100))
}

export function computeProcessCpuPercent(
  previous: ProcessCpuUsage | null,
  previousAtMs: number | null,
  current: ProcessCpuUsage,
  currentAtMs: number
): number | null {
  if (!previous || previousAtMs === null) return null
  const elapsedMs = currentAtMs - previousAtMs
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return null
  const previousMicros = previous.user + previous.system
  const currentMicros = current.user + current.system
  const deltaMicros = currentMicros - previousMicros
  if (!Number.isFinite(deltaMicros) || deltaMicros < 0) return null
  const percent = (deltaMicros / (elapsedMs * 1000)) * 100
  return Number.isFinite(percent) ? round1(Math.max(0, percent)) : null
}

export function computeHostMemory(
  totalMemBytes: number,
  freeMemBytes: number
): HostMemoryMetrics {
  const total = nonNegativeNumber(totalMemBytes) ?? 0
  const rawFree = nonNegativeNumber(freeMemBytes) ?? 0
  const free = Math.min(total, rawFree)
  const used = Math.max(0, total - free)
  const percent = total > 0 ? round1(clampPercent((used / total) * 100)) : 0
  return {
    totalMemBytes: total,
    freeMemBytes: free,
    usedMemBytes: used,
    memoryUsagePercent: percent
  }
}

export function computeSystemMetrics(
  previous: SystemMetricsBaseline | null,
  input: SystemMetricsInput
): { snapshot: SystemMetricsSnapshot; baseline: SystemMetricsBaseline } {
  const nowMs = finiteNumber(input.nowMs) ?? Date.now()
  const processCpu: ProcessCpuUsage = {
    user: nonNegativeNumber(input.processCpu?.user) ?? 0,
    system: nonNegativeNumber(input.processCpu?.system) ?? 0
  }
  const processCpuPercent = computeProcessCpuPercent(
    previous?.processCpu ?? null,
    previous?.atMs ?? null,
    processCpu,
    nowMs
  )
  const hostCpu = aggregateCpuTicks(input.hostCpus)
  const hostCpuPercent = computeHostCpuPercent(previous?.hostCpu ?? null, hostCpu)
  const memory = computeHostMemory(input.totalMemBytes, input.freeMemBytes)
  const rssBytes = Math.round(nonNegativeNumber(input.rssBytes) ?? 0)
  const cpuCount = Array.isArray(input.hostCpus) ? input.hostCpus.length : 0
  const snapshot: SystemMetricsSnapshot = {
    atMs: nowMs,
    worker: {
      rssBytes,
      cpuPercent: processCpuPercent
    },
    host: {
      ...memory,
      cpuPercent: hostCpuPercent,
      cpuCount
    }
  }
  return {
    snapshot,
    baseline: {
      atMs: nowMs,
      processCpu,
      hostCpu
    }
  }
}

export function createSystemMetricsCollector(
  deps: SystemMetricsDeps = {}
): SystemMetricsCollector {
  const now = deps.now ?? (() => Date.now())
  const memoryUsage = deps.memoryUsage ?? (() => process.memoryUsage())
  const cpuUsage = deps.cpuUsage ?? (() => process.cpuUsage())
  const cpus = deps.cpus ?? (() => os.cpus())
  const totalmem = deps.totalmem ?? (() => os.totalmem())
  const freemem = deps.freemem ?? (() => os.freemem())
  let baseline: SystemMetricsBaseline | null = null
  return {
    sample(atMs?: number): SystemMetricsSnapshot {
      const nowMs = finiteNumber(atMs) ?? safeCall(now, Date.now())
      const usage = safeCall(memoryUsage, { rss: 0 })
      const processCpu = safeCall(cpuUsage, { user: 0, system: 0 })
      const hostCpus = safeCall(cpus, [] as HostCpuCoreSample[])
      const totalMemBytes = safeCall(totalmem, 0)
      const freeMemBytes = safeCall(freemem, 0)
      const result = computeSystemMetrics(baseline, {
        nowMs,
        rssBytes: usage?.rss ?? 0,
        processCpu,
        hostCpus,
        totalMemBytes,
        freeMemBytes
      })
      baseline = result.baseline
      return result.snapshot
    },
    reset(): void {
      baseline = null
    }
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function parseTimestamp(value: unknown): number | null {
  const numeric = finiteNumber(value)
  if (numeric !== null && numeric > 0) return numeric
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    if (/^\d+$/.test(trimmed)) {
      const parsedNumber = Number(trimmed)
      return Number.isFinite(parsedNumber) && parsedNumber > 0 ? parsedNumber : null
    }
    const parsedDate = Date.parse(trimmed)
    return Number.isFinite(parsedDate) ? parsedDate : null
  }
  return null
}

function parseHostMetrics(value: unknown): MemoryDiagnosticsHost | null {
  const host = asRecord(value)
  if (!host) return null
  return {
    totalMemoryBytes: nonNegativeNumber(host.totalMemory),
    freeMemoryBytes: nonNegativeNumber(host.freeMemory),
    availableMemoryBytes: nonNegativeNumber(host.availableMemory),
    usedMemoryBytes: nonNegativeNumber(host.usedMemory),
    memoryUsagePercent: nonNegativeNumber(host.memoryUsagePercent),
    cpuCoreCount: nonNegativeNumber(host.cpuCoreCount),
    loadAverage1m: finiteNumber(host.loadAverage1m)
  }
}

export function emptyMemoryDiagnosticsParsed(): MemoryDiagnosticsParsed {
  return {
    appMemoryBytes: null,
    appPrivateMemoryBytes: null,
    appCpu: null,
    totalMemoryBytes: null,
    totalPrivateMemoryBytes: null,
    totalCpu: null,
    host: null,
    worktreesCount: null,
    collectedAtMs: null,
    collectedAtBrt: null
  }
}

export function parseDiagnosticsMemory(
  payload: unknown,
  options: { fallbackAtMs?: number } = {}
): MemoryDiagnosticsParsed {
  const wrapper = asRecord(payload)
  const unwrapped =
    wrapper && 'result' in wrapper && wrapper.result != null ? asRecord(wrapper.result) : wrapper
  const result = asRecord(unwrapped)
  if (!result) return emptyMemoryDiagnosticsParsed()
  const app = asRecord(result.app)
  const worktrees = Array.isArray(result.worktrees) ? result.worktrees : null
  const parsedCollectedAt = parseTimestamp(result.collectedAt)
  const fallbackAt = finiteNumber(options.fallbackAtMs)
  const collectedAtMs =
    parsedCollectedAt ?? (fallbackAt !== null && fallbackAt > 0 ? fallbackAt : null)
  return {
    appMemoryBytes: nonNegativeNumber(app?.memory),
    appPrivateMemoryBytes: nonNegativeNumber(app?.privateMemory),
    appCpu: nonNegativeNumber(app?.cpu),
    totalMemoryBytes: nonNegativeNumber(result.totalMemory),
    totalPrivateMemoryBytes: nonNegativeNumber(result.totalPrivateMemory),
    totalCpu: nonNegativeNumber(result.totalCpu),
    host: parseHostMetrics(result.host),
    worktreesCount: worktrees ? worktrees.length : nonNegativeNumber(result.worktreesCount),
    collectedAtMs,
    collectedAtBrt: collectedAtMs !== null ? formatBrasiliaClock(collectedAtMs) : null
  }
}

export function memoryDiagnosticsSide(parsed: MemoryDiagnosticsParsed): MemoryDiagnosticsSide {
  return { ok: true, ...parsed }
}

export function memoryDiagnosticsFailureSide(
  error: unknown,
  label: string
): MemoryDiagnosticsSide {
  return {
    ok: false,
    error: describeMemoryProbeError(error, label),
    ...emptyMemoryDiagnosticsParsed()
  }
}

export function describeMemoryProbeError(error: unknown, label: string): string {
  const candidate = error as { code?: unknown; killed?: unknown; signal?: unknown; message?: unknown }
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : String(candidate?.message ?? '')
  const code = typeof candidate?.code === 'string' ? candidate.code : ''
  const timedOut =
    code === 'ETIMEDOUT' ||
    candidate?.killed === true ||
    /timed?\s*out|timeout|tempo esgotado/i.test(message)
  if (timedOut) return `${label} indisponível (tempo esgotado)`
  if (code === 'ENOENT' || /not found|não encontrado|no such file/i.test(message)) {
    return `${label} indisponível (CLI não encontrado)`
  }
  if (code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' || code === 'ECONNRESET') {
    return `${label} indisponível`
  }
  const short = message.replace(/\s+/g, ' ').trim().slice(0, 70)
  return short ? `${label} indisponível (${short})` : `${label} indisponível`
}

export function buildMemoryDiagnosticsResult(input: {
  local: MemoryDiagnosticsSide
  remote: MemoryDiagnosticsSide
  remoteEnvironment: string
  measuredAtMs: number
}): MemoryDiagnosticsResult {
  const measuredAtMs = finiteNumber(input.measuredAtMs) ?? Date.now()
  return {
    measuredAtMs,
    measuredAtBrt: formatBrasiliaClock(measuredAtMs),
    local: input.local,
    remote: input.remote,
    remoteEnvironment: input.remoteEnvironment
  }
}
