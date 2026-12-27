// Renderização browser-safe dos blocos de auditoria do Drawer (fatiamento/triagem,
// skills/leituras longas deduplicadas e distribuição de tempo). Recebe apenas dados já
// resolvidos pelo worker; zero `node:*`, zero leitura de bancos.
import type {
  ItemInsights,
  ItemInsightLongRead,
  ItemInsightPendingPhase,
  ItemInsightSkillComparison,
  ItemInsightStage,
  ItemInsightTime,
  ItemInsightTimeBucket,
  ItemInsightTriage,
  ItemInsightWorker
} from '../types'
import { escapeHtml } from './drawer-text'
import type { PanelStrings } from './i18n'
import { formatDurationCoarse, formatDurationPrecise, formatTokenCount } from './usage-format'

export interface ItemInsightsViewState {
  loading: boolean
  insights?: ItemInsights
  unavailableFallback?: boolean
  auditExpanded?: boolean
}

export interface InsightWorkerDisplay {
  label: string
  stageLabel: string
  title: string
  fullTitle: string
}

const TIME_ROW_KEYS: readonly ItemInsightTimeBucket['key'][] = [
  'workers',
  'inProgress',
  'validator',
  'ci',
  'coordination'
]

const PENDING_PHASE_KEYS: readonly ItemInsightPendingPhase[] = ['workers', 'validator', 'ci']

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

function formatSizeKb(bytes: number | undefined): string {
  const value = finiteNonNegative(bytes)
  if (value === undefined || value === 0) return '0 KB'
  return `${Math.max(1, Math.round(value / 1024))} KB`
}

function shortPath(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  if (parts.length <= 2) return parts.join('/') || path
  return `…/${parts.slice(-2).join('/')}`
}

function modelEffortText(model?: string, effort?: string): string {
  const base = (model ?? '').trim()
  if (!base) return ''
  const cleanEffort = (effort ?? '').trim()
  if (!cleanEffort) return base
  const lowered = base.toLowerCase()
  if (
    lowered.includes(`#${cleanEffort.toLowerCase()}`) ||
    lowered.includes(`(${cleanEffort.toLowerCase()})`)
  ) {
    return base
  }
  return `${base}#${cleanEffort}`
}

function modelPillHtml(model: string | undefined, effort: string | undefined, strings: PanelStrings): string {
  const text = modelEffortText(model, effort)
  if (!text) return ''
  return `<span class="pill insights-model-pill" title="${escapeHtml(strings.insightsModelTitle(text))}">${escapeHtml(text)}</span>`
}

function workerDurationText(worker: ItemInsightWorker): string {
  const durationMs = finiteNonNegative(worker.durationMs)
  if (durationMs !== undefined) return formatDurationPrecise(durationMs)
  const started = finiteNonNegative(worker.startedAtMs)
  const completed = finiteNonNegative(worker.completedAtMs)
  if (started !== undefined && completed !== undefined && completed >= started) {
    return formatDurationPrecise(completed - started)
  }
  return '—'
}

export function insightWorkerDisplay(
  worker: ItemInsightWorker,
  fallbackLabel = ''
): InsightWorkerDisplay {
  const ordinal =
    typeof worker.ordinal === 'number' && Number.isFinite(worker.ordinal) && worker.ordinal > 0
      ? Math.floor(worker.ordinal)
      : undefined
  const label =
    (worker.workerLabel ?? '').trim() ||
    (ordinal !== undefined ? `Worker #${ordinal}` : '') ||
    fallbackLabel.trim() ||
    worker.dispatchId
  const stageLabel = (worker.stageLabel ?? '').trim()
  const title = (worker.cleanTitle ?? worker.title ?? '').trim()
  const fullTitle = [label, stageLabel, title].filter(Boolean).join(' · ')
  return { label, stageLabel, title, fullTitle }
}

export interface InsightWorkerMetaOptions {
  omitModel?: boolean
  omitDuration?: boolean
  omitPeakContext?: boolean
}

export function insightWorkerMetaHtml(
  worker: ItemInsightWorker,
  strings: PanelStrings,
  options: InsightWorkerMetaOptions = {}
): string {
  const parts: string[] = []
  if (!options.omitModel) {
    const model = modelPillHtml(worker.model, worker.effort, strings)
    if (model) parts.push(model)
  }
  if (!options.omitDuration) {
    const duration = workerDurationText(worker)
    if (duration !== '—') {
      parts.push(
        `<span class="insights-duration" title="${escapeHtml(strings.insightsDurationTitle)}">${escapeHtml(duration)}</span>`
      )
    }
  }
  if (!options.omitPeakContext) {
    const peak = finiteNonNegative(worker.peakContextTokens)
    const alert = worker.contextAlert === true
    if (peak !== undefined || alert) {
      const peakText = peak !== undefined ? formatTokenCount(peak) : '—'
      parts.push(
        `<span class="pill insights-ctx-pill${alert ? ' insights-ctx-alert' : ''}" title="${escapeHtml(strings.insightsCtxPeakTitle(peakText))}">${escapeHtml(peakText)}${alert ? ' > 300k' : ''}</span>`
      )
    }
  }
  if (parts.length === 0) return ''
  return `<span class="exec-insight-meta">${parts.join('')}</span>`
}

function scoutLabel(scout: ItemInsightTriage['scout'], strings: PanelStrings): string {
  if (scout === 'used') return strings.insightsScoutUsed
  if (scout === 'skipped') return strings.insightsScoutSkipped
  return strings.insightsScoutUnknown
}

function stageRowHtml(stage: ItemInsightStage, strings: PanelStrings): string {
  const index = finiteNonNegative(stage.index)
  const indexLabel = index !== undefined ? strings.insightsStageIndex(index) : ''
  const model = modelPillHtml(stage.model, stage.effort, strings)
  const title = (stage.title ?? '').trim()
  const status = (stage.status ?? '').trim()
  return `<li class="insights-stage-row">
    ${indexLabel ? `<span class="insights-stage-index">${escapeHtml(indexLabel)}</span><span class="insights-stage-sep" aria-hidden="true">·</span>` : ''}
    <span class="insights-stage-title" title="${escapeHtml(title)}">${escapeHtml(shortened(title || '—', 90))}</span>
    ${model ? `<span class="insights-stage-sep" aria-hidden="true">·</span>${model}` : ''}
    ${status ? `<span class="insights-stage-sep" aria-hidden="true">·</span><span class="insights-stage-status">${escapeHtml(status)}</span>` : ''}
  </li>`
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

function triageBlockHtml(insights: ItemInsights, strings: PanelStrings): string {
  const triage = insights.triage
  const title = strings.insightsTriageTitle
  const stages = Array.isArray(triage?.stages) ? triage.stages : []
  const workers = insights.workers
  const detectedStagesCount = effectiveStagesCount(insights)
  const detectedWorkersCount =
    finiteNonNegative(triage?.detectedWorkersCount) ??
    (typeof workers?.total === 'number' && Number.isFinite(workers.total) && workers.total >= 0
      ? workers.total
      : Array.isArray(workers?.items)
        ? workers.items.length
        : 0)
  const hasFormalManifesto =
    triage?.hasFormalManifesto === true ||
    (triage?.hasFormalManifesto === undefined && triage?.found === true)
  let body: string
  if (!hasFormalManifesto) {
    if (detectedStagesCount > 0 || detectedWorkersCount > 0) {
      body = `<div class="insights-empty-line insights-slicing-line">${escapeHtml(strings.insightsSlicingDetected(detectedStagesCount, detectedWorkersCount))}</div>`
    } else {
      body = `<div class="insights-empty-line insights-triage-absent">${escapeHtml(strings.insightsTriageNotFound)}</div>`
    }
  } else {
    const badges: string[] = []
    if (triage?.profile) {
      badges.push(
        `<span class="pill insights-profile-badge is-profile-${escapeHtml(triage.profile.toLowerCase())}" title="${escapeHtml(strings.insightsProfileTitle)}">${escapeHtml(strings.insightsProfileBadge(triage.profile))}</span>`
      )
    }
    const scout = triage?.scout ?? 'unknown'
    const scoutState = scout === 'used' || scout === 'skipped' ? scout : 'unknown'
    badges.push(
      `<span class="pill insights-scout-badge is-${scoutState}">${escapeHtml(strings.insightsScoutBadge(scoutLabel(scout, strings)))}</span>`
    )
    const strategy = (triage?.strategy ?? '').trim()
    const strategyHtml = strategy
      ? `<span class="insights-strategy" title="${escapeHtml(strategy)}">${escapeHtml(strings.insightsStrategyLine(shortened(strategy, 120)))}</span>`
      : ''
    const stagesHtml =
      stages.length > 0
        ? `<ol class="insights-stage-list">${stages.map((stage) => stageRowHtml(stage, strings)).join('')}</ol>`
        : `<div class="insights-empty-line">${escapeHtml(strings.insightsNoStages)}</div>`
    body = `<div class="insights-triage-meta">${badges.join('')}${strategyHtml}</div>${stagesHtml}`
  }
  return `<section class="insights-block insights-triage" data-dom-key="drawer-insights-triage" aria-label="${escapeHtml(title)}">
    <div class="insights-block-head"><span class="k insights-block-title">${escapeHtml(title)}</span></div>
    ${body}
  </section>`
}

interface SkillStatusBadge {
  text: string
  cls: string
}

function skillStatusBadge(entry: ItemInsightSkillComparison, strings: PanelStrings): SkillStatusBadge {
  if (entry.status === 'read') return { text: `${strings.insightsSkillRead} ✓`, cls: 'is-read' }
  if (entry.status === 'unread') return { text: `${strings.insightsSkillUnread} ○`, cls: 'is-unread' }
  return { text: strings.insightsSkillExtra, cls: 'is-extra' }
}

function skillRowHtml(entry: ItemInsightSkillComparison, strings: PanelStrings): string {
  const status = skillStatusBadge(entry, strings)
  const badges: string[] = [
    `<span class="pill insights-badge insights-skill-status ${status.cls}">${escapeHtml(status.text)}</span>`
  ]
  if (typeof entry.readCount === 'number' && entry.readCount > 1) {
    badges.push(
      `<span class="insights-skill-count" title="${escapeHtml(strings.insightsReadCountTitle(entry.readCount))}">×${escapeHtml(entry.readCount)}</span>`
    )
  }
  if (entry.truncated50k === true) {
    badges.push(
      `<span class="pill insights-badge insights-badge-trunc" title="${escapeHtml(strings.insightsBadgeTruncated)}">${escapeHtml(strings.insightsBadgeTruncated)}</span>`
    )
  } else if (entry.partial === true) {
    badges.push(
      `<span class="pill insights-badge insights-badge-partial" title="${escapeHtml(strings.insightsBadgePartial)}">${escapeHtml(strings.insightsBadgePartial)}</span>`
    )
  }
  return `<li class="insights-skill-row" data-skill-status="${escapeHtml(entry.status)}">
    <span class="insights-skill-name" title="${escapeHtml(entry.name)}">${escapeHtml(entry.name)}</span>
    <span class="insights-badges">${badges.join('')}</span>
  </li>`
}

function longReadRowHtml(entry: ItemInsightLongRead, strings: PanelStrings): string {
  const count =
    typeof entry.count === 'number' && Number.isFinite(entry.count) && entry.count > 0
      ? Math.floor(entry.count)
      : 1
  const sources = Array.isArray(entry.sources)
    ? entry.sources.map((source) => String(source ?? '').trim()).filter(Boolean)
    : []
  const truncated =
    entry.truncated50k === true
      ? `<span class="pill insights-badge insights-badge-trunc">${escapeHtml(strings.insightsLongReadTruncated)}</span>`
      : ''
  const repeated = count > 1
  const countBadge = repeated
    ? `<span class="insights-skill-count insights-long-count" title="${escapeHtml(strings.insightsReadCountTitle(count))}">×${escapeHtml(count)}</span>`
    : ''
  const sourcesHtml =
    repeated && sources.length > 0
      ? `<span class="insights-long-sources" title="${escapeHtml(sources.join(', '))}">(${escapeHtml(sources.join(', '))})</span>`
      : ''
  const title = [
    entry.path,
    formatSizeKb(entry.outputBytes),
    repeated ? `×${count}` : '',
    repeated && sources.length > 0 ? `(${sources.join(', ')})` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  return `<li class="insights-long-row" title="${escapeHtml(title)}">
    <span class="insights-long-path">${escapeHtml(shortPath(entry.path))}</span>
    <span class="insights-long-size">${escapeHtml(formatSizeKb(entry.outputBytes))}</span>
    ${countBadge}${sourcesHtml}${truncated}
  </li>`
}

function skillsBlockHtml(insights: ItemInsights, strings: PanelStrings): string {
  const skills = insights.skills
  const comparison = Array.isArray(skills?.comparison) ? skills.comparison : []
  const longReads = Array.isArray(skills?.longReads) ? skills.longReads : []
  const sections: string[] = []
  if (comparison.length > 0) {
    sections.push(
      `<ul class="insights-skill-list">${comparison.map((entry) => skillRowHtml(entry, strings)).join('')}</ul>`
    )
  }
  if (comparison.length === 0 && longReads.length === 0) {
    sections.push(`<div class="insights-empty-line">${escapeHtml(strings.insightsSkillsEmpty)}</div>`)
  }
  if (longReads.length > 0) {
    sections.push(`<div class="insights-subblock">
      <div class="insights-subhead">${escapeHtml(strings.insightsLongReadsTitle)}</div>
      <ul class="insights-long-list">${longReads.map((entry) => longReadRowHtml(entry, strings)).join('')}</ul>
    </div>`)
  }
  const unavailable = new Set(Array.isArray(insights.unavailable) ? insights.unavailable : [])
  const notes: string[] = []
  if (unavailable.has('antigravity-skills')) notes.push(strings.insightsUnavailableAntigravity)
  if (unavailable.has('opencode-db')) notes.push(strings.insightsUnavailableOpencodeDb)
  if (notes.length > 0) {
    sections.push(
      `<div class="insights-notes">${notes.map((note) => `<div class="insights-note">${escapeHtml(note)}</div>`).join('')}</div>`
    )
  }
  return `<section class="insights-block insights-skills" data-dom-key="drawer-insights-skills" aria-label="${escapeHtml(strings.insightsSkillsTitle)}">
    <div class="insights-block-head"><span class="k insights-block-title">${escapeHtml(strings.insightsSkillsTitle)}</span></div>
    ${sections.join('')}
  </section>`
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
      return finiteNonNegative(time?.workersCompletedMs) ?? finiteNonNegative(availableBucket('workers')?.ms)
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
    if (ms === undefined) continue
    if (key === 'inProgress' && ms <= 0) continue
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
  const { rows, pendingText } = resolveTimeRows(time, strings)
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
  const rowsHtml = rows
    .map((row) => {
      const parts: string[] = [formatDurationCoarse(row.ms)]
      if (row.pct !== undefined) parts.push(formatPercent(row.pct, strings))
      const active = row.key === 'inProgress' && row.ms > 0
      return `<div class="insights-time-row${active ? ' is-active' : ''}" data-time-bucket="${row.key}">
      <span class="insights-time-swatch is-${row.key}" aria-hidden="true"></span>
      <span class="insights-time-label">${escapeHtml(bucketLabel(row.key, strings))}</span>
      <span class="insights-time-value">${escapeHtml(parts.join(' · '))}</span>
    </div>`
    })
    .join('')
  const pendingHtml = pendingText
    ? `<div class="insights-time-pending">${escapeHtml(pendingText)}</div>`
    : ''
  const overlap =
    time?.overlapsResolvedByUnion === true
      ? `<div class="insights-note insights-overlap-note">${escapeHtml(strings.insightsOverlapNote)}</div>`
      : ''
  return `<section class="insights-block insights-time" data-dom-key="drawer-insights-time" aria-label="${escapeHtml(strings.insightsTimeTitle)}">
    <div class="insights-block-head"><span class="k insights-block-title">${escapeHtml(strings.insightsTimeTitle)}</span></div>
    ${bar}
    <div class="insights-time-legend">${rowsHtml}</div>
    ${pendingHtml}
    ${overlap}
  </section>`
}

function auditSummary(insights: ItemInsights, strings: PanelStrings): string {
  const parts: string[] = []
  const stagesCount = effectiveStagesCount(insights)
  if (stagesCount > 0) parts.push(strings.insightsAuditStages(Math.floor(stagesCount)))
  const skillsCount = Array.isArray(insights.skills?.comparison)
    ? insights.skills.comparison.length
    : 0
  if (skillsCount > 0) parts.push(strings.insightsAuditSkills(skillsCount))
  const longReadsCount = Array.isArray(insights.skills?.longReads)
    ? insights.skills.longReads.length
    : 0
  if (longReadsCount > 0) parts.push(strings.insightsAuditLongReads(longReadsCount))
  const totalMs =
    finiteNonNegative(insights.time?.totalMs) ??
    finiteNonNegative(insights.time?.workersCompletedMs) ??
    finiteNonNegative(insights.time?.coordinationMs)
  const executionMs = finiteNonNegative(insights.time?.executionDurationMs)
  const effectiveMs = executionMs ?? totalMs
  const toolActiveMs = finiteNonNegative(insights.time?.toolActiveDurationMs)
  if (effectiveMs !== undefined && effectiveMs > 0) {
    if (toolActiveMs !== undefined && toolActiveMs > 0 && toolActiveMs !== effectiveMs) {
      parts.push(
        strings.insightsAuditTimeBreakdown(
          formatDurationCoarse(effectiveMs),
          formatDurationCoarse(toolActiveMs)
        )
      )
    } else {
      parts.push(strings.insightsAuditTime(formatDurationCoarse(effectiveMs)))
    }
  } else if (toolActiveMs !== undefined && toolActiveMs > 0) {
    parts.push(strings.insightsAuditTime(formatDurationCoarse(toolActiveMs)))
  }
  return parts.join(' · ')
}

function hasAnyInsightsData(insights: ItemInsights): boolean {
  const workers = insights.workers
  if (
    workers &&
    ((typeof workers.total === 'number' && workers.total > 0) ||
      (Array.isArray(workers.items) && workers.items.length > 0))
  ) {
    return true
  }
  const triage = insights.triage
  if (
    triage?.found === true ||
    (finiteNonNegative(triage?.detectedStagesCount) ?? 0) > 0 ||
    (finiteNonNegative(triage?.detectedWorkersCount) ?? 0) > 0
  ) {
    return true
  }
  const skills = insights.skills
  if (
    skills &&
    ((Array.isArray(skills.comparison) && skills.comparison.length > 0) ||
      (Array.isArray(skills.longReads) && skills.longReads.length > 0))
  ) {
    return true
  }
  if (Array.isArray(insights.handoffs) && insights.handoffs.length > 0) return true
  const time = insights.time
  if (
    finiteNonNegative(time?.executionDurationMs) !== undefined ||
    finiteNonNegative(time?.workersCompletedMs) !== undefined ||
    finiteNonNegative(time?.inProgressMs) !== undefined ||
    finiteNonNegative(time?.coordinationMs) !== undefined
  ) {
    return true
  }
  const buckets = Array.isArray(time?.buckets) ? time.buckets : []
  return buckets.some((bucket) => bucket && bucket.unavailable !== true)
}

function collapseToggleLabel(expanded: boolean, strings: PanelStrings): string {
  return `${expanded ? '▾' : '▸'} ${expanded ? strings.drawerCollapse : strings.drawerExpand}`
}

export function renderItemInsightsHtml(
  state: ItemInsightsViewState,
  strings: PanelStrings
): string {
  if (state.loading) {
    return `<div class="block insights-section" data-dom-key="drawer-insights" aria-label="${escapeHtml(strings.insightsAuditTitle)}"><div class="insights-loading" role="status" aria-live="polite">${escapeHtml(strings.insightsLoading)}</div></div>`
  }
  const insights = state.insights
  const degraded =
    state.unavailableFallback === true ||
    !insights ||
    !insights.found ||
    !hasAnyInsightsData(insights)
  if (degraded) {
    return `<div class="block insights-section" data-dom-key="drawer-insights" aria-label="${escapeHtml(strings.insightsAuditTitle)}"><div class="insights-empty">${escapeHtml(strings.insightsEmpty)}</div></div>`
  }
  const expanded = state.auditExpanded === true
  const title = strings.insightsAuditTitle
  const summary = auditSummary(insights, strings)
  const toggleLabel = collapseToggleLabel(expanded, strings)
  const summaryHtml = summary
    ? `<span class="insights-audit-summary" title="${escapeHtml(summary)}">${escapeHtml(summary)}</span>`
    : '<span class="insights-audit-summary"></span>'
  return `<section class="block insights-section insights-audit" data-dom-key="drawer-insights" aria-label="${escapeHtml(title)}" data-insights-audit-expanded="${expanded ? 'true' : 'false'}">
    <div class="insights-audit-head">
      <span class="k insights-audit-title insights-block-title">${escapeHtml(title)}</span>
      ${summaryHtml}
      <button type="button" class="drawer-collapse-toggle insights-audit-toggle" data-toggle-drawer-audit="1" aria-expanded="${expanded ? 'true' : 'false'}" aria-label="${escapeHtml(toggleLabel)}" title="${escapeHtml(toggleLabel)}">${escapeHtml(toggleLabel)}</button>
    </div>
    <div class="insights-audit-body" data-dom-key="drawer-insights-body"${expanded ? '' : ' hidden'}>
      ${triageBlockHtml(insights, strings)}
      ${skillsBlockHtml(insights, strings)}
      ${timeBlockHtml(insights, strings)}
    </div>
  </section>`
}
