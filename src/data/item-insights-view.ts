// Renderização browser-safe dos 4 blocos de Insights do Drawer (workers, triagem,
// skills/leituras longas e distribuição de tempo). Recebe apenas dados já resolvidos
// pelo worker; zero `node:*`, zero leitura de bancos.
import type {
  ItemInsights,
  ItemInsightLongRead,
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
}

const TIME_BUCKET_KEYS: readonly ItemInsightTimeBucket['key'][] = [
  'workers',
  'validator',
  'ci',
  'coordination'
]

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

function workerRowHtml(worker: ItemInsightWorker, strings: PanelStrings): string {
  const stage = (worker.stageLabel ?? '').trim()
  const title = (worker.title ?? '').trim()
  const display = shortened(stage || title || worker.dispatchId, 80) || worker.dispatchId
  const fullTitle = [stage, title].filter(Boolean).join(' · ') || display
  const peak = finiteNonNegative(worker.peakContextTokens)
  const peakText = peak !== undefined ? formatTokenCount(peak) : ''
  const alert = worker.contextAlert === true
  const ctxPill =
    peakText || alert
      ? `<span class="pill insights-ctx-pill${alert ? ' insights-ctx-alert' : ''}" title="${escapeHtml(strings.insightsCtxPeakTitle(peakText || '—'))}">${escapeHtml(peakText || '—')}${alert ? ' > 300k' : ''}</span>`
      : ''
  const model = modelPillHtml(worker.model, worker.effort, strings)
  return `<li class="insights-worker-row" data-insights-dispatch="${escapeHtml(worker.dispatchId)}">
    <span class="insights-worker-stage" title="${escapeHtml(fullTitle)}">${escapeHtml(display)}</span>
    <span class="insights-worker-meta">${model}<span class="insights-duration" title="${escapeHtml(strings.insightsDurationTitle)}">${escapeHtml(workerDurationText(worker))}</span>${ctxPill}</span>
  </li>`
}

function workersBlockHtml(insights: ItemInsights, strings: PanelStrings): string {
  const workers = insights.workers
  const items = Array.isArray(workers?.items) ? workers.items : []
  const total =
    typeof workers?.total === 'number' && Number.isFinite(workers.total)
      ? workers.total
      : items.length
  const high =
    typeof workers?.highContextCount === 'number' && Number.isFinite(workers.highContextCount)
      ? workers.highContextCount
      : 0
  const alert =
    high > 0
      ? `<span class="pill insights-alert-pill" title="${escapeHtml(strings.insightsHighContextTitle(high))}">${escapeHtml(strings.insightsHighContextPill(high))}</span>`
      : ''
  const list =
    items.length > 0
      ? `<ul class="insights-worker-list">${items.map((worker) => workerRowHtml(worker, strings)).join('')}</ul>`
      : `<div class="insights-empty-line">${escapeHtml(strings.insightsWorkersEmpty)}</div>`
  const title = strings.insightsWorkersTitle(total)
  return `<section class="insights-block insights-workers" data-dom-key="drawer-insights-workers" aria-label="${escapeHtml(title)}">
    <div class="insights-block-head"><span class="k insights-block-title">${escapeHtml(title)}</span>${alert}</div>
    ${list}
  </section>`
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

function triageBlockHtml(insights: ItemInsights, strings: PanelStrings): string {
  const triage = insights.triage
  const title = strings.insightsTriageTitle
  let body: string
  if (!triage?.found) {
    body = `<div class="insights-empty-line">${escapeHtml(strings.insightsTriageNotFound)}</div>`
  } else {
    const badges: string[] = []
    if (triage.profile) {
      badges.push(
        `<span class="pill insights-profile-badge is-profile-${escapeHtml(triage.profile.toLowerCase())}" title="${escapeHtml(strings.insightsProfileTitle)}">${escapeHtml(strings.insightsProfileBadge(triage.profile))}</span>`
      )
    }
    const scoutState = triage.scout === 'used' || triage.scout === 'skipped' ? triage.scout : 'unknown'
    badges.push(
      `<span class="pill insights-scout-badge is-${scoutState}">${escapeHtml(strings.insightsScoutBadge(scoutLabel(triage.scout, strings)))}</span>`
    )
    const strategy = (triage.strategy ?? '').trim()
    const strategyHtml = strategy
      ? `<span class="insights-strategy" title="${escapeHtml(strategy)}">${escapeHtml(strings.insightsStrategyLine(shortened(strategy, 120)))}</span>`
      : ''
    const stages = Array.isArray(triage.stages) ? triage.stages : []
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
  const truncated =
    entry.truncated50k === true
      ? `<span class="pill insights-badge insights-badge-trunc">${escapeHtml(strings.insightsLongReadTruncated)}</span>`
      : ''
  return `<li class="insights-long-row" title="${escapeHtml(entry.path)}">
    <span class="insights-long-path">${escapeHtml(shortPath(entry.path))}</span>
    <span class="insights-long-size">${escapeHtml(formatSizeKb(entry.outputBytes))}</span>
    ${truncated}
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

function bucketHasData(bucket: ItemInsightTimeBucket | undefined): bucket is ItemInsightTimeBucket {
  if (!bucket || bucket.unavailable === true) return false
  return (
    finiteNonNegative(bucket.ms) !== undefined ||
    (typeof bucket.pct === 'number' && Number.isFinite(bucket.pct))
  )
}

function bucketPercent(bucket: ItemInsightTimeBucket, totalMs: number | undefined): number | undefined {
  if (typeof bucket.pct === 'number' && Number.isFinite(bucket.pct)) return bucket.pct
  const ms = finiteNonNegative(bucket.ms)
  if (ms !== undefined && totalMs !== undefined && totalMs > 0) return (ms / totalMs) * 100
  return undefined
}

function bucketLabel(key: ItemInsightTimeBucket['key'], strings: PanelStrings): string {
  switch (key) {
    case 'workers':
      return strings.insightsBucketWorkers
    case 'validator':
      return strings.insightsBucketValidator
    case 'ci':
      return strings.insightsBucketCi
    default:
      return strings.insightsBucketCoordination
  }
}

function bucketValueText(
  bucket: ItemInsightTimeBucket,
  totalMs: number | undefined,
  strings: PanelStrings
): string {
  const parts: string[] = []
  const ms = finiteNonNegative(bucket.ms)
  if (ms !== undefined) parts.push(formatDurationCoarse(ms))
  const pct = bucketPercent(bucket, totalMs)
  if (pct !== undefined) parts.push(formatPercent(pct, strings))
  return parts.length > 0 ? parts.join(' · ') : strings.insightsTimeNoData
}

function timeBlockHtml(insights: ItemInsights, strings: PanelStrings): string {
  const time: ItemInsightTime | undefined = insights.time
  const buckets = Array.isArray(time?.buckets) ? time.buckets : []
  const byKey = new Map<ItemInsightTimeBucket['key'], ItemInsightTimeBucket>()
  for (const bucket of buckets) {
    if (bucket && typeof bucket.key === 'string') byKey.set(bucket.key, bucket)
  }
  const totalMs = finiteNonNegative(time?.totalMs)
  const segments = TIME_BUCKET_KEYS.map((key) => {
    const bucket = byKey.get(key)
    if (!bucketHasData(bucket)) return null
    const ms = finiteNonNegative(bucket.ms) ?? 0
    if (ms <= 0) return null
    return { key, ms, pct: bucketPercent(bucket, totalMs) }
  }).filter((segment): segment is { key: ItemInsightTimeBucket['key']; ms: number; pct: number | undefined } =>
    segment !== null
  )
  const sumMs = segments.reduce((total, segment) => total + segment.ms, 0)
  const segmentsWithPct = segments.map((segment) => ({
    ...segment,
    effectivePct: segment.pct ?? (sumMs > 0 ? (segment.ms / sumMs) * 100 : 0)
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
  const rows = TIME_BUCKET_KEYS.map((key) => {
    const bucket = byKey.get(key)
    const available = bucketHasData(bucket)
    const value =
      available && bucket ? bucketValueText(bucket, totalMs, strings) : strings.insightsTimeNoData
    return `<div class="insights-time-row${available ? '' : ' is-unavailable'}" data-time-bucket="${key}">
      <span class="insights-time-swatch is-${key}" aria-hidden="true"></span>
      <span class="insights-time-label">${escapeHtml(bucketLabel(key, strings))}</span>
      <span class="insights-time-value">${escapeHtml(value)}</span>
    </div>`
  }).join('')
  const overlap =
    time?.overlapsResolvedByUnion === true
      ? `<div class="insights-note insights-overlap-note">${escapeHtml(strings.insightsOverlapNote)}</div>`
      : ''
  return `<section class="insights-block insights-time" data-dom-key="drawer-insights-time" aria-label="${escapeHtml(strings.insightsTimeTitle)}">
    <div class="insights-block-head"><span class="k insights-block-title">${escapeHtml(strings.insightsTimeTitle)}</span></div>
    ${bar}
    <div class="insights-time-legend">${rows}</div>
    ${overlap}
  </section>`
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
  if (insights.triage?.found === true) return true
  const skills = insights.skills
  if (
    skills &&
    ((Array.isArray(skills.comparison) && skills.comparison.length > 0) ||
      (Array.isArray(skills.longReads) && skills.longReads.length > 0))
  ) {
    return true
  }
  const buckets = Array.isArray(insights.time?.buckets) ? insights.time.buckets : []
  return buckets.some((bucket) => bucketHasData(bucket))
}

export function renderItemInsightsHtml(
  state: ItemInsightsViewState,
  strings: PanelStrings
): string {
  if (state.loading) {
    return `<div class="block insights-section" data-dom-key="drawer-insights" aria-label="${escapeHtml(strings.insightsSectionTitle)}"><div class="insights-loading" role="status" aria-live="polite">${escapeHtml(strings.insightsLoading)}</div></div>`
  }
  const insights = state.insights
  const degraded =
    state.unavailableFallback === true ||
    !insights ||
    !insights.found ||
    !hasAnyInsightsData(insights)
  if (degraded) {
    return `<div class="block insights-section" data-dom-key="drawer-insights" aria-label="${escapeHtml(strings.insightsSectionTitle)}"><div class="insights-empty">${escapeHtml(strings.insightsEmpty)}</div></div>`
  }
  return `<div class="block insights-section" data-dom-key="drawer-insights" aria-label="${escapeHtml(strings.insightsSectionTitle)}">
    ${workersBlockHtml(insights, strings)}
    ${triageBlockHtml(insights, strings)}
    ${skillsBlockHtml(insights, strings)}
    ${timeBlockHtml(insights, strings)}
  </div>`
}
