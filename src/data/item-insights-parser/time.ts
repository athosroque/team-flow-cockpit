import type { ItemInsightTime, ItemInsightTimeBucket } from '../../types'
import {
  isRecord,
  nonEmptyString,
  parseMaybeJson,
  type ItemExecutionTimeline,
  type ItemExecutionTimelineInput,
  type ItemInsightEventInput,
  type ItemStatusTransitionInput,
  type ItemTimeBreakdownInput,
  type TimeInterval
} from './skills'

function isValidInterval(interval: TimeInterval): boolean {
  return (
    Number.isFinite(interval.startMs) &&
    Number.isFinite(interval.endMs) &&
    interval.endMs > interval.startMs
  )
}

export function mergeTimeIntervals(intervals: readonly TimeInterval[] | null | undefined): TimeInterval[] {
  const valid = (intervals ?? []).filter(isValidInterval).map((interval) => ({
    startMs: interval.startMs,
    endMs: interval.endMs
  }))
  valid.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
  const merged: TimeInterval[] = []
  for (const interval of valid) {
    const last = merged[merged.length - 1]
    if (last && interval.startMs <= last.endMs) {
      if (interval.endMs > last.endMs) last.endMs = interval.endMs
      continue
    }
    merged.push(interval)
  }
  return merged
}

/** Remove de `base` qualquer trecho coberto por `subtract` (mesclando os dois lados antes). */
export function subtractTimeIntervals(
  base: readonly TimeInterval[] | null | undefined,
  subtract: readonly TimeInterval[] | null | undefined
): TimeInterval[] {
  const baseMerged = mergeTimeIntervals(base)
  const subtractMerged = mergeTimeIntervals(subtract)
  if (subtractMerged.length === 0) return baseMerged
  const result: TimeInterval[] = []
  for (const interval of baseMerged) {
    let cursor = interval.startMs
    for (const cut of subtractMerged) {
      if (cut.endMs <= cursor) continue
      if (cut.startMs >= interval.endMs) break
      if (cut.startMs > cursor) {
        result.push({ startMs: cursor, endMs: Math.min(cut.startMs, interval.endMs) })
      }
      cursor = Math.max(cursor, cut.endMs)
      if (cursor >= interval.endMs) break
    }
    if (cursor < interval.endMs) result.push({ startMs: cursor, endMs: interval.endMs })
  }
  return result
}

function sumIntervals(intervals: readonly TimeInterval[]): number {
  return intervals.reduce((total, interval) => total + (interval.endMs - interval.startMs), 0)
}

function roundPercent(ms: number, totalMs: number): number {
  return Math.round((ms / totalMs) * 1000) / 10
}

const PAUSED_ITEM_STATUSES = new Set([
  'planned',
  'backlog',
  'paused',
  'pause',
  'on-hold',
  'on_hold',
  'hold',
  'queued',
  'queue'
])

function normalizeItemStatus(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase().replace(/\s+/g, '-')
  return normalized || undefined
}

function isPausedItemStatus(status: string | undefined): boolean {
  if (!status) return false
  return PAUSED_ITEM_STATUSES.has(status) || PAUSED_ITEM_STATUSES.has(status.replace(/\s+/g, '_'))
}

/** Extrai transições reais de status (`item_events.kind = status/status_changed`), ordenadas. */
export function extractItemStatusTransitions(
  events: readonly ItemInsightEventInput[] | null | undefined
): ItemStatusTransitionInput[] {
  const transitions: Array<ItemStatusTransitionInput & { atMs: number }> = []
  for (const event of events ?? []) {
    const kind = (event.kind ?? '').trim().toLowerCase()
    if (kind !== 'status' && kind !== 'status_changed' && kind !== 'status-changed') continue
    if (typeof event.createdAtMs !== 'number' || !Number.isFinite(event.createdAtMs)) continue
    const data = parseMaybeJson(event.data)
    if (!isRecord(data)) continue
    const from = nonEmptyString(data.from)
    const to = nonEmptyString(data.to) ?? nonEmptyString(data.status)
    if (!to) continue
    transitions.push({
      atMs: event.createdAtMs,
      ...(from ? { from } : {}),
      to
    })
  }
  return transitions.sort((a, b) => a.atMs - b.atMs)
}

/**
 * Tempo efetivo real do item a partir das transições de status:
 * - intervalos ativos somam em `executionDurationMs`;
 * - intervalos em Planned/backlog/pausado somam em `queueDurationMs` (fila inicial + pausas);
 * - sem histórico de transições, fallback conservador: status pausado -> fila; senão execução.
 */
export function computeItemExecutionTimeline(
  input: ItemExecutionTimelineInput
): ItemExecutionTimeline {
  const start = input.windowStartMs
  const end = input.windowEndMs
  const validWindow =
    typeof start === 'number' &&
    typeof end === 'number' &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    end > start
  if (!validWindow) {
    return { activeIntervals: [], queueIntervals: [], usedTransitions: false }
  }
  const windowStartMs = start as number
  const windowEndMs = end as number
  const transitions = (input.transitions ?? [])
    .filter(
      (transition): transition is ItemStatusTransitionInput & { atMs: number } =>
        typeof transition?.atMs === 'number' && Number.isFinite(transition.atMs)
    )
    .slice()
    .sort((a, b) => a.atMs - b.atMs)
  const usedTransitions = transitions.length > 0
  const initialStatus = usedTransitions
    ? normalizeItemStatus(transitions[0].from) ?? normalizeItemStatus(input.initialStatus) ?? 'planned'
    : normalizeItemStatus(input.initialStatus) ?? 'working'
  const active: TimeInterval[] = []
  const queue: TimeInterval[] = []
  const pushSegment = (segmentStart: number, segmentEnd: number, status: string | undefined): void => {
    if (segmentEnd <= segmentStart) return
    if (isPausedItemStatus(status)) {
      queue.push({ startMs: segmentStart, endMs: segmentEnd })
    } else {
      active.push({ startMs: segmentStart, endMs: segmentEnd })
    }
  }
  let cursor = windowStartMs
  let status: string | undefined = initialStatus
  for (const transition of transitions) {
    if (transition.atMs <= windowStartMs) {
      status = normalizeItemStatus(transition.to) ?? status
      continue
    }
    if (transition.atMs >= windowEndMs) break
    pushSegment(cursor, transition.atMs, status)
    status = normalizeItemStatus(transition.to) ?? status
    cursor = transition.atMs
  }
  pushSegment(cursor, windowEndMs, status)
  const activeMerged = mergeTimeIntervals(active)
  const queueMerged = mergeTimeIntervals(queue)
  const executionDurationMs = sumIntervals(activeMerged)
  const queueDurationMs = sumIntervals(queueMerged)
  return {
    executionDurationMs,
    queueDurationMs,
    ...(activeMerged.length > 0
      ? {
          executionStartedAtMs: activeMerged[0].startMs,
          executionEndedAtMs: activeMerged[activeMerged.length - 1].endMs
        }
      : {}),
    activeIntervals: activeMerged,
    queueIntervals: queueMerged,
    usedTransitions
  }
}

/** Conta ondas reais de workers (sequenciais = nova onda; sobrepostos = mesma onda), sem inventar. */
export function countWorkerWaves(
  workers:
    | readonly {
        startedAtMs?: number
        completedAtMs?: number
        inProgress?: boolean
        stageLabel?: string | null
        title?: string | null
        cleanTitle?: string | null
      }[]
    | null
    | undefined,
  nowMs?: number
): number {
  const list = Array.isArray(workers) ? workers : []
  if (list.length === 0) return 0
  const timed = list
    .filter(
      (worker): worker is {
        startedAtMs: number
        completedAtMs?: number
        inProgress?: boolean
        stageLabel?: string | null
        title?: string | null
        cleanTitle?: string | null
      } => typeof worker?.startedAtMs === 'number' && Number.isFinite(worker.startedAtMs)
    )
    .slice()
    .sort((a, b) => a.startedAtMs - b.startedAtMs)
  if (timed.length === 0) return 1
  let waves = 0
  let currentEnd = Number.NEGATIVE_INFINITY
  const explicitWaveNumbers = new Map<string, number>()
  for (const worker of timed) {
    const rawEnd =
      typeof worker.completedAtMs === 'number' && Number.isFinite(worker.completedAtMs)
        ? worker.completedAtMs
        : worker.inProgress === true && typeof nowMs === 'number' && Number.isFinite(nowMs)
          ? Math.max(worker.startedAtMs, nowMs)
          : worker.startedAtMs
    const workerEnd = Math.max(worker.startedAtMs, rawEnd)
    const corpus = [worker.stageLabel, worker.cleanTitle, worker.title]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' ')
    const waveMatch = /\bonda\s*(\d+)\b/i.exec(corpus)
    const explicitKey = waveMatch ? `onda-${Number(waveMatch[1])}` : undefined
    if (explicitKey) {
      const knownWave = explicitWaveNumbers.get(explicitKey)
      if (knownWave !== undefined) {
        if (workerEnd > currentEnd) currentEnd = workerEnd
        continue
      }
      if (waves === 0 || worker.startedAtMs >= currentEnd) {
        waves += 1
        currentEnd = workerEnd
      } else if (workerEnd > currentEnd) {
        currentEnd = workerEnd
      }
      explicitWaveNumbers.set(explicitKey, waves)
      continue
    }
    if (waves === 0 || worker.startedAtMs >= currentEnd) {
      waves += 1
      currentEnd = workerEnd
    } else if (workerEnd > currentEnd) {
      currentEnd = workerEnd
    }
  }
  return Math.max(1, waves)
}

function clampIntervals(
  intervals: readonly TimeInterval[] | null | undefined,
  windowStartMs: number,
  windowEndMs: number
): TimeInterval[] {
  const result: TimeInterval[] = []
  for (const interval of intervals ?? []) {
    if (!isValidInterval(interval)) continue
    const startMs = Math.max(windowStartMs, interval.startMs)
    const endMs = Math.min(windowEndMs, interval.endMs)
    if (endMs > startMs) result.push({ startMs, endMs })
  }
  return result
}

/**
 * Distribuição de tempo do item com partição explícita:
 * - `totalMs`: tempo corrido (elapsed) da janela (`windowEndMs - windowStartMs`);
 * - `toolActiveDurationMs`: tempo ativo em tools = união dos workers concluídos + em curso;
 * - `workersCompletedMs`: união dos intervalos de workers concluídos;
 * - `inProgressMs`: união dos intervalos de workers em curso, sem contar de novo o trecho
 *   já coberto pelos concluídos (`subtractTimeIntervals`);
 * - validador/CI: uniões próprias, recortadas à janela do item e descontando a união
 *   já coberta por workers (validador) e por workers ∪ validador (CI);
 * - `coordinationMs`: `effectiveMs - união de todas as fases medidas (workers concluídos ∪
 *   em curso ∪ validador ∪ CI)`, clampado em `>= 0`; nunca absorve worker em curso;
 * - `effectiveMs = executionDurationMs` quando disponível e > 0 (fallback `totalMs`):
 *   intervalos são recortados a `[executionStartedAtMs, executionEndedAtMs]` e todos os
 *   buckets/percentuais somam 100% do tempo efetivo, sem incluir fila `Planned`.
 */
export function computeItemTimeBreakdown(input: ItemTimeBreakdownInput): ItemInsightTime {
  const start = input.windowStartMs
  const end = input.windowEndMs
  const hasWindow =
    typeof start === 'number' &&
    typeof end === 'number' &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    end > start
  const windowStartMs = hasWindow ? (start as number) : undefined
  const windowEndMs = hasWindow ? (end as number) : undefined
  const totalMs = hasWindow ? (end as number) - (start as number) : undefined
  const notes: string[] = []
  const buckets: ItemInsightTimeBucket[] = []
  if (!hasWindow || windowStartMs === undefined || windowEndMs === undefined || totalMs === undefined) {
    for (const raw of [
      { key: 'workers' as const, label: 'workers' },
      { key: 'validator' as const, label: 'validador' },
      { key: 'ci' as const, label: 'CI' }
    ]) {
      buckets.push({ key: raw.key, intervalCount: 0, unavailable: true })
      notes.push(`janela do item indisponível para ${raw.label}`)
    }
    buckets.push({ key: 'coordination', intervalCount: 0, unavailable: true })
    return {
      buckets,
      overlapsResolvedByUnion: false,
      pendingPhases: ['workers', 'validator', 'ci'],
      ...(notes.length > 0 ? { notes } : {})
    }
  }
  const timeline = computeItemExecutionTimeline({
    windowStartMs,
    windowEndMs,
    initialStatus: input.initialStatus,
    transitions: input.statusTransitions
  })
  const executionDurationMs = timeline.executionDurationMs
  const hasExecutionDuration =
    typeof executionDurationMs === 'number' &&
    Number.isFinite(executionDurationMs) &&
    executionDurationMs > 0
  const effectiveMs = hasExecutionDuration ? (executionDurationMs as number) : totalMs
  const effectiveStartMs =
    hasExecutionDuration &&
    typeof timeline.executionStartedAtMs === 'number' &&
    Number.isFinite(timeline.executionStartedAtMs)
      ? Math.max(windowStartMs, timeline.executionStartedAtMs)
      : windowStartMs
  const effectiveEndMs =
    hasExecutionDuration &&
    typeof timeline.executionEndedAtMs === 'number' &&
    Number.isFinite(timeline.executionEndedAtMs)
      ? Math.min(windowEndMs, timeline.executionEndedAtMs)
      : windowEndMs
  const completedClamped = clampIntervals(input.workerIntervals, effectiveStartMs, effectiveEndMs)
  const inProgressClamped = clampIntervals(
    input.workerInProgressIntervals,
    effectiveStartMs,
    effectiveEndMs
  )
  const validatorClamped = clampIntervals(input.validatorIntervals, effectiveStartMs, effectiveEndMs)
  const ciClamped = clampIntervals(input.ciIntervals, effectiveStartMs, effectiveEndMs)

  const completedMerged = mergeTimeIntervals(completedClamped)
  const workersCompletedRawMs = sumIntervals(completedMerged)
  const workersEffortMs =
    sumIntervals(completedClamped) + sumIntervals(inProgressClamped)
  const inProgressMerged = mergeTimeIntervals(inProgressClamped)
  const inProgressOnly = subtractTimeIntervals(inProgressMerged, completedMerged)
  const inProgressRawMs = sumIntervals(inProgressOnly)
  const workersAllMerged = mergeTimeIntervals([...completedMerged, ...inProgressMerged])
  const validatorMerged = mergeTimeIntervals(validatorClamped)
  const validatorOnly = subtractTimeIntervals(validatorMerged, workersAllMerged)
  const validatorRawMs = sumIntervals(validatorOnly)
  const ciMerged = mergeTimeIntervals(ciClamped)
  const ciCovered = mergeTimeIntervals([...workersAllMerged, ...validatorMerged])
  const ciOnly = subtractTimeIntervals(ciMerged, ciCovered)
  const ciRawMs = sumIntervals(ciOnly)

  // Clamp final para que a soma das fases medidas nunca exceda o tempo efetivo
  // (pausas internas dentro de [executionStartedAtMs, executionEndedAtMs] não viram fase).
  let remainingMs = effectiveMs
  const capMs = (value: number): number => {
    const capped = Math.max(0, Math.min(value, remainingMs))
    remainingMs -= capped
    return capped
  }
  const workersCompletedMs = capMs(workersCompletedRawMs)
  const inProgressMs = capMs(inProgressRawMs)
  const validatorMs = capMs(validatorRawMs)
  const ciMs = capMs(ciRawMs)

  const pushBucket = (
    key: 'workers' | 'inProgress' | 'validator' | 'ci',
    intervals: readonly TimeInterval[],
    ms: number,
    label: string
  ): void => {
    if (intervals.length === 0) {
      buckets.push({ key, intervalCount: 0, unavailable: true })
      notes.push(`sem intervalos reais de ${label}`)
      return
    }
    buckets.push({
      key,
      ms,
      pct: roundPercent(ms, effectiveMs),
      intervalCount: intervals.length
    })
  }
  pushBucket('workers', completedClamped, workersCompletedMs, 'workers')
  if (inProgressClamped.length > 0) {
    buckets.push({
      key: 'inProgress',
      ms: inProgressMs,
      pct: roundPercent(inProgressMs, effectiveMs),
      intervalCount: inProgressClamped.length
    })
  }
  pushBucket('validator', validatorClamped, validatorMs, 'validador')
  pushBucket('ci', ciClamped, ciMs, 'CI')

  const toolActiveMerged = workersAllMerged
  const toolActiveDurationMs = Math.min(sumIntervals(toolActiveMerged), effectiveMs)
  const measuredUnion = mergeTimeIntervals([
    ...completedMerged,
    ...inProgressMerged,
    ...validatorMerged,
    ...ciMerged
  ])
  const unionMs = sumIntervals(measuredUnion)
  const rawMeasuredMs =
    workersCompletedRawMs +
    sumIntervals(inProgressMerged) +
    sumIntervals(validatorMerged) +
    sumIntervals(ciMerged)
  const coordinationMs = Math.max(
    0,
    effectiveMs - (workersCompletedMs + inProgressMs + validatorMs + ciMs)
  )
  const coordinationPct = roundPercent(coordinationMs, effectiveMs)
  buckets.push({
    key: 'coordination',
    ms: coordinationMs,
    pct: coordinationPct,
    intervalCount: coordinationMs > 0 ? 1 : 0
  })

  const overlapsResolvedByUnion = rawMeasuredMs > unionMs
  const pendingPhases: Array<'workers' | 'validator' | 'ci'> = []
  if (completedClamped.length === 0 && inProgressClamped.length === 0) pendingPhases.push('workers')
  if (validatorClamped.length === 0) pendingPhases.push('validator')
  if (ciClamped.length === 0) pendingPhases.push('ci')
  return {
    windowStartMs,
    windowEndMs,
    totalMs,
    toolActiveDurationMs,
    buckets,
    overlapsResolvedByUnion,
    ...(notes.length > 0 ? { notes } : {}),
    workersCompletedMs,
    workersEffortMs,
    inProgressMs,
    coordinationMs,
    pendingPhases,
    ...(timeline.executionDurationMs !== undefined
      ? { executionDurationMs: timeline.executionDurationMs }
      : {}),
    ...(timeline.queueDurationMs !== undefined ? { queueDurationMs: timeline.queueDurationMs } : {}),
    ...(timeline.executionStartedAtMs !== undefined
      ? { executionStartedAtMs: timeline.executionStartedAtMs }
      : {}),
    ...(timeline.executionEndedAtMs !== undefined
      ? { executionEndedAtMs: timeline.executionEndedAtMs }
      : {})
  }
}

