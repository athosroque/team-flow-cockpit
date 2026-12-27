// Renderização browser-safe dos blocos de auditoria do Drawer: workers (meta),
// resumo + Bento Compacto (KPIs, tempo, skills com leitores e leituras longas).
// Recebe apenas dados já resolvidos pelo worker; zero `node:*`, zero leitura de bancos.
import type { ItemInsights, ItemInsightWorker } from '../types'
import { escapeHtml } from './drawer-text'
import type { PanelStrings } from './i18n'
import { renderAuditBentoHtml } from './item-insights-view/audit-bento'
import { formatDurationCoarse, formatDurationPrecise, formatTokenCount } from './usage-format'

export { isRealLongReadTruncated, LONG_READ_CUTOFF_BYTES } from './item-insights-view/audit-bento'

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

function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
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
    finiteNonNegative(time?.workersEffortMs) !== undefined ||
    finiteNonNegative(time?.toolActiveDurationMs) !== undefined ||
    finiteNonNegative(time?.totalMs) !== undefined ||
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
  const expanded = state.auditExpanded !== false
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
      ${renderAuditBentoHtml(insights, strings)}
    </div>
  </section>`
}
