// Sub-helper da Auditoria (Opção 1 · Bento Compacto): 3 mini-KPIs, tempo em pílulas,
// Skills em chips com leitores clicáveis e Leituras longas com barra relativa a 50 KB.
// Browser-safe: zero `node:*`, apenas dados já resolvidos pelo worker.
import type {
  ItemInsightLongRead,
  ItemInsightPendingPhase,
  ItemInsightReaderKind,
  ItemInsightReaderRef,
  ItemInsightSkillComparison,
  ItemInsightStage,
  ItemInsights,
  ItemInsightTime,
  ItemInsightTimeBucket
} from '../../types/items-flow-insights'
import { escapeHtml } from '../drawer-text'
import type { PanelStrings } from '../i18n'
import { formatDurationCoarse } from '../usage-format'

const TIME_ROW_KEYS: readonly ItemInsightTimeBucket['key'][] = [
  'workers',
  'inProgress',
  'validator',
  'ci',
  'coordination'
]

const PENDING_PHASE_KEYS: readonly ItemInsightPendingPhase[] = ['workers', 'validator', 'ci']

export const LONG_READ_CUTOFF_BYTES = 50 * 1024

function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function shortened(value: string, max: number): string {
  const text = value.trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

function formatPercent(value: number, strings: PanelStrings): string {
  const fixed = value.toFixed(1)
  return `${strings.locale === 'en' ? fixed : fixed.replace('.', ',')}%`
}

function sizeKbNumber(bytes: number | undefined): number {
  const value = finiteNonNegative(bytes)
  if (value === undefined || value === 0) return 0
  return Math.max(1, Math.round(value / 1024))
}

function formatSizeKb(bytes: number | undefined): string {
  return `${sizeKbNumber(bytes)} KB`
}

const LONG_READ_PATH_MAX_CHARS = 44

function shortPath(path: string): string {
  const normalized = String(path ?? '').replace(/\\/g, '/')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.length === 0) return path
  const basename = parts[parts.length - 1]
  if (parts.length === 1) return basename
  let start = Math.max(0, parts.length - 2)
  const build = (from: number): string => {
    const tail = parts.slice(from).join('/')
    return from === 0 ? tail : `…/${tail}`
  }
  let candidate = build(start)
  while (candidate.length > LONG_READ_PATH_MAX_CHARS && start < parts.length - 1) {
    start += 1
    candidate = build(start)
  }
  if (candidate.length > LONG_READ_PATH_MAX_CHARS) return basename
  return candidate
}

function normalizeReaderLabel(label: string): string {
  const match = /^[Ww]#(\d+)$/.exec(label.trim())
  return match ? `W${match[1]}` : label.trim()
}

function effectiveStagesCount(insights: ItemInsights): number {
  const triage = insights.triage
  const stages = Array.isArray(triage?.stages) ? triage.stages.length : 0
  const base = Math.max(finiteNonNegative(triage?.detectedStagesCount) ?? 0, stages)
  const workerItems = Array.isArray(insights.workers?.items) ? insights.workers.items : []
  const workerLabels = new Set(
    workerItems
      .map((worker) => worker?.stageLabel?.trim().toLowerCase())
      .filter((label): label is string => Boolean(label))
  )
  const handoffsCount = Array.isArray(insights.handoffs) ? insights.handoffs.length : 0
  const hasOwnerPhase = Boolean(
    insights.flow?.ownerBotId || insights.ownerBotId || insights.ownerBotName
  )
  const botPhases = handoffsCount > 0 ? handoffsCount + (hasOwnerPhase ? 1 : 0) : 0
  return Math.max(base, workerLabels.size, workerItems.length, botPhases)
}

function detectedWorkersCount(insights: ItemInsights): number {
  const triage = insights.triage
  const workers = insights.workers
  return (
    finiteNonNegative(triage?.detectedWorkersCount) ??
    (typeof workers?.total === 'number' && Number.isFinite(workers.total) && workers.total >= 0
      ? workers.total
      : Array.isArray(workers?.items)
        ? workers.items.length
        : 0)
  )
}

function hasFormalManifesto(insights: ItemInsights): boolean {
  const triage = insights.triage
  return (
    triage?.hasFormalManifesto === true ||
    (triage?.hasFormalManifesto === undefined && triage?.found === true)
  )
}

function scoutText(scout: ItemInsights['triage']['scout'] | undefined, strings: PanelStrings): string {
  if (scout === 'used') return strings.insightsScoutUsed
  if (scout === 'skipped') return strings.insightsScoutSkipped
  return strings.insightsScoutUnknown
}

function stageRowHtml(stage: ItemInsightStage, strings: PanelStrings): string {
  const index = finiteNonNegative(stage.index)
  const indexLabel = index !== undefined ? strings.insightsStageIndex(index) : ''
  const title = (stage.title ?? '').trim()
  const status = (stage.status ?? '').trim()
  return `<li class="insights-stage-row">
    ${indexLabel ? `<span class="insights-stage-index">${escapeHtml(indexLabel)}</span><span class="insights-stage-sep" aria-hidden="true">·</span>` : ''}
    <span class="insights-stage-title" title="${escapeHtml(title)}">${escapeHtml(shortened(title || '—', 90))}</span>
    ${status ? `<span class="insights-stage-sep" aria-hidden="true">·</span><span class="insights-stage-status">${escapeHtml(status)}</span>` : ''}
  </li>`
}

function slicingKpiCardHtml(insights: ItemInsights, strings: PanelStrings): string {
  const stagesCount = effectiveStagesCount(insights)
  const workersCount = detectedWorkersCount(insights)
  const wavesCount = finiteNonNegative(insights.triage?.detectedWavesCount)
  const value =
    wavesCount !== undefined &&
    wavesCount > 0 &&
    (wavesCount !== workersCount || wavesCount > 1)
      ? strings.insightsKpiWavesValue(Math.floor(wavesCount), workersCount)
      : strings.insightsKpiSlicingValue(stagesCount, workersCount)
  const formal = hasFormalManifesto(insights)
  let sub = strings.insightsKpiNoManifesto
  if (formal) {
    const triage = insights.triage
    const profile = triage?.profile ? strings.insightsProfileBadge(triage.profile) : ''
    const strategy = (triage?.strategy ?? '').trim()
    const parts = [profile, strategy ? strings.insightsStrategyLine(shortened(strategy, 56)) : ''].filter(Boolean)
    sub = parts.length > 0 ? parts.join(' · ') : strings.insightsKpiManifestoApplied
  }
  return `<div class="insights-kpi-card" data-dom-key="drawer-insights-triage">
    <span class="insights-kpi-label">${escapeHtml(strings.insightsKpiSlicingLabel)}</span>
    <span class="insights-kpi-value" title="${escapeHtml(value)}">${escapeHtml(value)}</span>
    <span class="insights-kpi-sub" title="${escapeHtml(sub)}">${escapeHtml(sub)}</span>
  </div>`
}

function manifestoDetailsHtml(insights: ItemInsights, strings: PanelStrings): string {
  if (!hasFormalManifesto(insights)) return ''
  const triage = insights.triage
  const stages = Array.isArray(triage?.stages) ? triage.stages : []
  if (stages.length === 0) return ''
  const meta: string[] = []
  if (triage?.profile) {
    meta.push(
      `<span class="pill insights-profile-badge is-profile-${escapeHtml(triage.profile.toLowerCase())}" title="${escapeHtml(strings.insightsProfileTitle)}">${escapeHtml(strings.insightsProfileBadge(triage.profile))}</span>`
    )
  }
  const scout = triage?.scout ?? 'unknown'
  const scoutState = scout === 'used' || scout === 'skipped' ? scout : 'unknown'
  meta.push(
    `<span class="pill insights-scout-badge is-${scoutState}">${escapeHtml(strings.insightsScoutBadge(scoutText(scout, strings)))}</span>`
  )
  const strategy = (triage?.strategy ?? '').trim()
  if (strategy) {
    meta.push(
      `<span class="insights-strategy" title="${escapeHtml(strategy)}">${escapeHtml(strings.insightsStrategyLine(shortened(strategy, 160)))}</span>`
    )
  }
  return `<details class="insights-manifesto-details" data-dom-key="drawer-insights-manifesto">
    <summary class="insights-manifesto-summary">${escapeHtml(strings.insightsManifestoDetails(stages.length))}</summary>
    <div class="insights-triage-meta">${meta.join('')}</div>
    <ol class="insights-stage-list">${stages.map((stage) => stageRowHtml(stage, strings)).join('')}</ol>
  </details>`
}

function readerKind(value: unknown): ItemInsightReaderKind {
  return value === 'handoff' || value === 'principal' || value === 'validator'
    ? value
    : 'worker'
}

function readerKey(ref: ItemInsightReaderRef): string {
  return [
    ref.nodeId ?? '',
    ref.dispatchId ?? '',
    ref.sessionId ?? '',
    ref.botId ?? '',
    ref.botName ?? '',
    ref.kind,
    ref.label
  ]
    .map((part) => part.trim().toLowerCase())
    .join('|')
}

function normalizeReaders(readers: unknown): ItemInsightReaderRef[] {
  if (!Array.isArray(readers)) return []
  const seen = new Set<string>()
  const result: ItemInsightReaderRef[] = []
  for (const raw of readers) {
    if (!raw || typeof raw !== 'object') continue
    const candidate = raw as Partial<ItemInsightReaderRef>
    const label = normalizeReaderLabel(candidate.label ?? '')
    if (!label) continue
    const ref: ItemInsightReaderRef = {
      label,
      kind: readerKind(candidate.kind),
      ...(candidate.nodeId ? { nodeId: String(candidate.nodeId) } : {}),
      ...(candidate.dispatchId ? { dispatchId: String(candidate.dispatchId) } : {}),
      ...(candidate.sessionId ? { sessionId: String(candidate.sessionId) } : {}),
      ...(candidate.botId ? { botId: String(candidate.botId) } : {}),
      ...(candidate.botName ? { botName: String(candidate.botName) } : {})
    }
    const key = readerKey(ref)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(ref)
  }
  return result
}

function readerFocusNode(ref: ItemInsightReaderRef): string {
  return (
    ref.nodeId ||
    ref.dispatchId ||
    ref.sessionId ||
    ref.botId ||
    ref.botName ||
    ref.label ||
    ''
  ).trim()
}

function readerBadgeHtml(ref: ItemInsightReaderRef, strings: PanelStrings): string {
  const kind = readerKind(ref.kind)
  const label = ref.label.trim() || '?'
  const focusNode = readerFocusNode(ref)
  const botToken = (ref.botId ?? ref.botName ?? '').trim()
  const attrs = [
    'type="button"',
    `class="insights-reader-badge is-${kind}"`,
    `data-audit-focus-node="${escapeHtml(focusNode)}"`,
    `data-audit-reader-kind="${kind}"`,
    `data-audit-reader-label="${escapeHtml(label)}"`,
    ref.dispatchId ? `data-audit-reader-dispatch="${escapeHtml(ref.dispatchId)}"` : '',
    ref.sessionId ? `data-audit-reader-session="${escapeHtml(ref.sessionId)}"` : '',
    botToken ? `data-audit-reader-bot="${escapeHtml(botToken)}"` : '',
    ref.botName ? `data-audit-reader-bot-name="${escapeHtml(ref.botName)}"` : '',
    `title="${escapeHtml(strings.insightsReaderOpenTitle(label))}"`,
    `aria-label="${escapeHtml(strings.insightsReaderOpenTitle(label))}"`
  ].filter(Boolean)
  return `<button ${attrs.join(' ')}>${escapeHtml(label)}</button>`
}

function readersBadgesHtml(readers: ItemInsightReaderRef[], strings: PanelStrings): string {
  if (readers.length === 0) return ''
  return `<span class="insights-readers">${readers.map((ref) => readerBadgeHtml(ref, strings)).join('')}</span>`
}

function comparisonOf(insights: ItemInsights): ItemInsightSkillComparison[] {
  return Array.isArray(insights.skills?.comparison) ? insights.skills.comparison : []
}

function longReadsOf(insights: ItemInsights): ItemInsightLongRead[] {
  return Array.isArray(insights.skills?.longReads) ? insights.skills.longReads : []
}

function skillsKpiCardHtml(insights: ItemInsights, strings: PanelStrings): string {
  const comparison = comparisonOf(insights)
  const prescribed = comparison.filter((entry) => entry.status !== 'extra')
  const readPrescribed = prescribed.filter((entry) => entry.status === 'read').length
  const extras = comparison.filter((entry) => entry.status === 'extra').length
  const readers = new Set<string>()
  for (const entry of comparison) {
    for (const ref of normalizeReaders(entry.readers)) readers.add(readerKey(ref))
  }
  let value: string
  let sub: string
  if (prescribed.length > 0) {
    value = strings.insightsKpiSkillsReadValue(readPrescribed, prescribed.length)
    const pct = Math.round((readPrescribed / prescribed.length) * 100)
    sub = strings.insightsKpiSkillsAdherence(pct, readers.size)
  } else if (extras > 0) {
    value = strings.insightsKpiSkillsExtraValue(extras)
    sub = strings.insightsKpiSkillsSurgicalSpec
  } else {
    value = strings.insightsKpiSkillsPrescribedNone
    sub = strings.insightsKpiSkillsSurgicalSpec
  }
  return `<div class="insights-kpi-card" data-dom-key="drawer-insights-skills-kpi">
    <span class="insights-kpi-label">${escapeHtml(strings.insightsKpiSkillsLabel)}</span>
    <span class="insights-kpi-value" title="${escapeHtml(value)}">${escapeHtml(value)}</span>
    <span class="insights-kpi-sub" title="${escapeHtml(sub)}">${escapeHtml(sub)}</span>
  </div>`
}

export function isRealLongReadTruncated(
  entry: Pick<ItemInsightLongRead, 'truncated50k' | 'outputBytes'>
): boolean {
  return entry.truncated50k === true && (finiteNonNegative(entry.outputBytes) ?? 0) >= LONG_READ_CUTOFF_BYTES
}

function filesKpiCardHtml(insights: ItemInsights, strings: PanelStrings): string {
  const longReads = longReadsOf(insights)
  const truncatedCount = longReads.filter((entry) => isRealLongReadTruncated(entry)).length
  const value = strings.insightsKpiFilesTruncated(truncatedCount)
  const sub = `${strings.insightsKpiLongReadsSub(longReads.length)} · ${strings.insightsKpiCutNote}`
  const valueClass = truncatedCount > 0 ? ' is-warn' : ' is-ok'
  return `<div class="insights-kpi-card" data-dom-key="drawer-insights-files-kpi">
    <span class="insights-kpi-label">${escapeHtml(strings.insightsKpiFilesLabel)}</span>
    <span class="insights-kpi-value${valueClass}" title="${escapeHtml(value)}">${escapeHtml(value)}</span>
    <span class="insights-kpi-sub" title="${escapeHtml(sub)}">${escapeHtml(sub)}</span>
  </div>`
}

function bucketLabel(key: ItemInsightTimeBucket['key'], strings: PanelStrings): string {
  switch (key) {
    case 'workers':
      return strings.insightsBucketWorkers
    case 'inProgress':
      return strings.insightsBucketInProgress
    case 'validator':
      return strings.insightsBucketValidator
    case 'ci':
      return strings.insightsBucketCi
    default:
      return strings.insightsBucketCoordination
  }
}

interface TimeRowModel {
  key: ItemInsightTimeBucket['key']
  ms: number
  pct?: number
}

function resolveTimeRows(
  time: ItemInsightTime | undefined,
  strings: PanelStrings
): { rows: TimeRowModel[]; pending: ItemInsightPendingPhase[]; pendingText: string } {
  const buckets = Array.isArray(time?.buckets) ? time.buckets : []
  const byKey = new Map<ItemInsightTimeBucket['key'], ItemInsightTimeBucket>()
  for (const bucket of buckets) {
    if (bucket && typeof bucket.key === 'string') byKey.set(bucket.key, bucket)
  }
  const availableBucket = (key: ItemInsightTimeBucket['key']): ItemInsightTimeBucket | undefined => {
    const bucket = byKey.get(key)
    return bucket && bucket.unavailable !== true ? bucket : undefined
  }
  const totalMs = finiteNonNegative(time?.totalMs)
  const msFor = (key: ItemInsightTimeBucket['key']): number | undefined => {
    if (key === 'workers') {
      const direct =
        finiteNonNegative(time?.workersCompletedMs) ??
        finiteNonNegative(availableBucket('workers')?.ms)
      if (direct !== undefined) return direct
      const toolActive = finiteNonNegative(time?.toolActiveDurationMs)
      if (toolActive === undefined) return undefined
      const inProgress =
        finiteNonNegative(time?.inProgressMs) ?? finiteNonNegative(availableBucket('inProgress')?.ms)
      if (inProgress === undefined) return toolActive
      const completedRemainder = toolActive - inProgress
      return completedRemainder > 0 ? completedRemainder : undefined
    }
    if (key === 'inProgress') {
      return finiteNonNegative(time?.inProgressMs) ?? finiteNonNegative(availableBucket('inProgress')?.ms)
    }
    if (key === 'coordination') {
      return finiteNonNegative(time?.coordinationMs) ?? finiteNonNegative(availableBucket('coordination')?.ms)
    }
    return finiteNonNegative(availableBucket(key)?.ms)
  }
  const pending: ItemInsightPendingPhase[] = []
  const hasMeasuredMs = (phase: ItemInsightPendingPhase): boolean => {
    const ms = msFor(phase)
    return ms !== undefined && ms > 0
  }
  if (Array.isArray(time?.pendingPhases)) {
    for (const phase of PENDING_PHASE_KEYS) {
      if (time.pendingPhases.includes(phase) && !hasMeasuredMs(phase)) pending.push(phase)
    }
  } else {
    if (msFor('workers') === undefined && msFor('inProgress') === undefined) pending.push('workers')
    if (msFor('validator') === undefined) pending.push('validator')
    if (msFor('ci') === undefined) pending.push('ci')
  }
  const rows: TimeRowModel[] = []
  for (const key of TIME_ROW_KEYS) {
    if (key === 'workers' || key === 'validator' || key === 'ci') {
      if (pending.includes(key)) continue
    }
    const ms = msFor(key)
    if (ms === undefined || ms <= 0) continue
    const bucket = availableBucket(key)
    const bucketPct =
      bucket && typeof bucket.pct === 'number' && Number.isFinite(bucket.pct) ? bucket.pct : undefined
    const pct = bucketPct ?? (totalMs !== undefined && totalMs > 0 ? (ms / totalMs) * 100 : undefined)
    rows.push({ key, ms, ...(pct !== undefined ? { pct } : {}) })
  }
  const pendingText =
    pending.length > 0
      ? strings.insightsTimePending(pending.map((phase) => bucketLabel(phase, strings)).join(' · '))
      : ''
  return { rows, pending, pendingText }
}

function timeBlockHtml(insights: ItemInsights, strings: PanelStrings): string {
  const time: ItemInsightTime | undefined = insights.time
  const { rows, pending } = resolveTimeRows(time, strings)
  const barSegments = rows
    .filter((row) => row.ms > 0)
    .map((row) => ({
      ...row,
      effectivePct: row.pct ?? 0
    }))
  const sumMs = barSegments.reduce((total, segment) => total + segment.ms, 0)
  const segmentsWithPct = barSegments.map((segment) => ({
    ...segment,
    effectivePct:
      segment.pct !== undefined ? segment.effectivePct : sumMs > 0 ? (segment.ms / sumMs) * 100 : 0
  }))
  const totalVisiblePct = segmentsWithPct.reduce((total, segment) => total + segment.effectivePct, 0)
  const normalizeWidth = totalVisiblePct > 100
  const bar =
    segmentsWithPct.length > 0
      ? `<div class="insights-time-bar" role="img" aria-label="${escapeHtml(strings.insightsTimeBarLabel)}">${segmentsWithPct
          .map((segment) => {
            const rawWidthPct = normalizeWidth
              ? (segment.effectivePct / totalVisiblePct) * 100
              : segment.effectivePct
            const width = Math.round(Math.max(0, Math.min(100, rawWidthPct)) * 100) / 100
            const title = `${bucketLabel(segment.key, strings)}: ${formatDurationCoarse(segment.ms)}${
              segment.pct !== undefined ? ` · ${formatPercent(segment.pct, strings)}` : ''
            }`
            return `<span class="insights-time-seg is-${segment.key}" style="width:${width}%" title="${escapeHtml(title)}"></span>`
          })
          .join('')}</div>`
      : ''
  const workersEffortMs = finiteNonNegative(time?.workersEffortMs)
  const rowsHtml = rows
    .map((row) => {
      const parts: string[] = []
      const showEffort =
        row.key === 'workers' &&
        workersEffortMs !== undefined &&
        workersEffortMs > row.ms &&
        (workersEffortMs - row.ms >= 60_000 || workersEffortMs - row.ms > row.ms * 0.05)
      if (showEffort && workersEffortMs !== undefined) {
        parts.push(
          strings.insightsTimeWorkersWallEffort(
            formatDurationCoarse(row.ms),
            formatDurationCoarse(workersEffortMs)
          )
        )
      } else {
        parts.push(formatDurationCoarse(row.ms))
      }
      if (row.pct !== undefined) parts.push(formatPercent(row.pct, strings))
      const active = row.key === 'inProgress' && row.ms > 0
      return `<div class="insights-time-row${active ? ' is-active' : ''}" data-time-bucket="${row.key}"${showEffort ? ' data-workers-wall-effort="1"' : ''}>
      <span class="insights-time-swatch is-${row.key}" aria-hidden="true"></span>
      <span class="insights-time-label">${escapeHtml(bucketLabel(row.key, strings))}</span>
      <span class="insights-time-value">${escapeHtml(parts.join(' · '))}</span>
    </div>`
    })
    .join('')
  const pillsHtml = rowsHtml ? `<div class="insights-time-pills">${rowsHtml}</div>` : ''
  const pendingHtml =
    pending.length > 0
      ? `<div class="insights-pending-row"><span class="insights-pending-label">${escapeHtml(strings.insightsTimeWaitingLabel)}</span>${pending
          .map((phase) => `<span class="insights-pending-chip">${escapeHtml(bucketLabel(phase, strings))}</span>`)
          .join('')}</div>`
      : ''
  const overlap =
    time?.overlapsResolvedByUnion === true
      ? `<div class="insights-note insights-overlap-note">${escapeHtml(strings.insightsOverlapNote)}</div>`
      : ''
  return `<section class="insights-subpanel insights-time" data-dom-key="drawer-insights-time" aria-label="${escapeHtml(strings.insightsTimeTitle)}">
    <div class="insights-subpanel-head"><span class="insights-subpanel-title insights-block-title">${escapeHtml(strings.insightsTimeTitle)}</span><span class="insights-subpanel-note">${escapeHtml(strings.insightsTimeEffectiveNote)}</span></div>
    ${bar}
    ${pillsHtml}
    ${pendingHtml}
    ${overlap}
  </section>`
}

function skillChipHtml(entry: ItemInsightSkillComparison, strings: PanelStrings): string {
  const unread = entry.status === 'unread'
  const extra = entry.status === 'extra'
  const readers = unread ? [] : normalizeReaders(entry.readers)
  const mark = unread ? '○' : '✓'
  const statusClass = unread ? ' is-unread' : extra ? ' is-extra' : ' is-read'
  const countTitle =
    typeof entry.readCount === 'number' && entry.readCount > 1
      ? strings.insightsReadCountTitle(entry.readCount)
      : ''
  const trailing = unread
    ? `<span class="insights-reader-badge is-miss">${escapeHtml(strings.insightsSkillUnread)}</span>`
    : readersBadgesHtml(readers, strings)
  return `<span class="insights-skill-chip${statusClass}" data-skill-status="${escapeHtml(entry.status)}">
    <span class="insights-skill-name"${countTitle ? ` title="${escapeHtml(`${entry.name} · ${countTitle}`)}"` : ` title="${escapeHtml(entry.name)}"`}>${escapeHtml(`${mark} ${entry.name}`)}</span>
    ${trailing}
  </span>`
}

function skillsSubcardHtml(insights: ItemInsights, strings: PanelStrings): string {
  const comparison = comparisonOf(insights)
  if (comparison.length === 0) return ''
  const prescribed = comparison.filter((entry) => entry.status !== 'extra')
  const readPrescribed = prescribed.filter((entry) => entry.status === 'read').length
  const note =
    prescribed.length > 0
      ? strings.insightsKpiSkillsReadValue(readPrescribed, prescribed.length)
      : strings.insightsKpiSkillsSurgicalSpec
  return `<section class="insights-subpanel insights-skills" data-dom-key="drawer-insights-skills" aria-label="${escapeHtml(strings.insightsSkillsTitle)}">
    <div class="insights-subpanel-head"><span class="insights-subpanel-title insights-block-title">${escapeHtml(strings.insightsSkillsTitle)}</span><span class="insights-subpanel-note" title="${escapeHtml(strings.insightsSkillsSubNote)}">${escapeHtml(note)}</span></div>
    <div class="insights-skills-wrap">${comparison.map((entry) => skillChipHtml(entry, strings)).join('')}</div>
  </section>`
}

function longReadReaders(entry: ItemInsightLongRead): ItemInsightReaderRef[] {
  const explicit = normalizeReaders(entry.readers)
  if (explicit.length > 0) return explicit
  const sources = Array.isArray(entry.sources)
    ? entry.sources.map((source) => String(source ?? '').trim()).filter(Boolean)
    : []
  return normalizeReaders(sources.map((source) => ({ label: source, kind: 'worker' as const })))
}

function longReadRowHtml(entry: ItemInsightLongRead, strings: PanelStrings): string {
  const kb = sizeKbNumber(entry.outputBytes)
  const sizeText = formatSizeKb(entry.outputBytes)
  const truncated = isRealLongReadTruncated(entry)
  const readers = longReadReaders(entry)
  const labels = readers.map((reader) => reader.label)
  const count =
    typeof entry.count === 'number' && Number.isFinite(entry.count) && entry.count > 0
      ? Math.floor(entry.count)
      : 1
  const title = [
    entry.path,
    sizeText,
    count > 1 ? `×${count}` : '',
    labels.length > 0 ? `(${labels.join(', ')})` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const fillPct = Math.max(0, Math.min(100, Math.round((kb / 50) * 100)))
  const statusClass = truncated ? 'is-trunc' : 'is-ok'
  const statusText = truncated
    ? strings.insightsLongStatusTruncated
    : strings.insightsLongStatusOk
  return `<li class="insights-long-row">
    <span class="insights-long-path" title="${escapeHtml(title)}">${escapeHtml(shortPath(entry.path))}</span>
    ${readersBadgesHtml(readers, strings)}
    <span class="insights-long-meter" aria-hidden="true"><span class="insights-long-fill${truncated ? ' is-over' : ''}" style="width:${fillPct}%"></span></span>
    <span class="insights-long-size">${escapeHtml(sizeText)}</span>
    <span class="insights-long-status ${statusClass}">${escapeHtml(statusText)}</span>
  </li>`
}

function longReadsSubcardHtml(insights: ItemInsights, strings: PanelStrings): string {
  const longReads = longReadsOf(insights)
  if (longReads.length === 0) return ''
  return `<section class="insights-subpanel insights-long-reads" data-dom-key="drawer-insights-long-reads" aria-label="${escapeHtml(strings.insightsLongReadsTitle)}">
    <div class="insights-subpanel-head"><span class="insights-subpanel-title insights-block-title">${escapeHtml(strings.insightsLongReadsTitle)}</span><span class="insights-subpanel-note">${escapeHtml(strings.insightsKpiCutNote)}</span></div>
    <ul class="insights-long-list">${longReads.map((entry) => longReadRowHtml(entry, strings)).join('')}</ul>
  </section>`
}

function unavailableNotesHtml(insights: ItemInsights, strings: PanelStrings): string {
  const unavailable = new Set(Array.isArray(insights.unavailable) ? insights.unavailable : [])
  const notes: string[] = []
  if (unavailable.has('antigravity-skills')) notes.push(strings.insightsUnavailableAntigravity)
  if (unavailable.has('opencode-db')) notes.push(strings.insightsUnavailableOpencodeDb)
  if (notes.length === 0) return ''
  return `<div class="insights-notes">${notes.map((note) => `<div class="insights-note">${escapeHtml(note)}</div>`).join('')}</div>`
}

export function renderAuditBentoHtml(insights: ItemInsights, strings: PanelStrings): string {
  return `<div class="insights-kpi-strip">
    ${slicingKpiCardHtml(insights, strings)}
    ${skillsKpiCardHtml(insights, strings)}
    ${filesKpiCardHtml(insights, strings)}
  </div>
  ${manifestoDetailsHtml(insights, strings)}
  ${timeBlockHtml(insights, strings)}
  ${skillsSubcardHtml(insights, strings)}
  ${longReadsSubcardHtml(insights, strings)}
  ${unavailableNotesHtml(insights, strings)}`
}
