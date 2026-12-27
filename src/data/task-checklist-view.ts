import type {
  SessionTaskChecklist,
  TaskChecklistStep,
  TaskChecklistStepStatus
} from '../types'
import { escapeHtml } from './drawer-text'

export type TaskChecklistScope = 'worker' | 'bot-home' | 'bot-chat' | 'drawer'

export interface TaskChecklistRenderOptions {
  key: string
  context: TaskChecklistScope
  expanded: boolean
  label: string
  expandLabel: string
  collapseLabel: string
  summaryOnlyLabel: string
  moreStepsLabel: (count: number) => string
  compact?: boolean
  progressBar?: boolean
  hideHead?: boolean
  badgeLabel?: string
  badgeKind?: string
  phaseLabel?: string
}

const CHECKLIST_STATUSES: ReadonlySet<string> = new Set([
  'done',
  'in_progress',
  'pending',
  'skipped',
  'failed'
])

const CHECKLIST_ICON_SVG =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.2l1.2 1.2 2.1-2.2M2.5 8.5l1.2 1.2 2.1-2.2M2.5 12.6h1.6M8 4.2h5.5M8 8.5h5.5M8 12.6h5.5"/></svg>'

const CHEVRON_SVG =
  '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>'

const STATUS_ICONS: Record<TaskChecklistStepStatus, string> = {
  done: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="6.2"/><path d="M5.2 8.2l1.9 1.9 3.7-3.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  in_progress:
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="8" cy="8" r="6" stroke-opacity="0.35"/><path d="M8 2a6 6 0 0 1 6 6" stroke-linecap="round"/></svg>',
  pending:
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="6"/></svg>',
  failed:
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="6.2"/><path d="M5.7 5.7l4.6 4.6M10.3 5.7l-4.6 4.6" stroke-linecap="round"/></svg>',
  skipped:
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="6.2"/><path d="M5.5 8h5" stroke-linecap="round"/></svg>'
}

export function hasTaskChecklist(
  checklist?: SessionTaskChecklist | null
): checklist is SessionTaskChecklist {
  return Boolean(checklist && Number.isFinite(checklist.total) && checklist.total > 0)
}

export function isTaskChecklistExpandable(
  checklist?: SessionTaskChecklist | null
): boolean {
  if (!hasTaskChecklist(checklist)) return false
  const steps = Array.isArray(checklist.steps) ? checklist.steps : []
  return checklist.summaryOnly !== true && steps.length > 0
}

export function taskChecklistKey(scope: TaskChecklistScope, id: string): string {
  return `${scope}:${String(id ?? '').trim()}`
}

export function resolveTaskChecklistExpanded(
  key: string,
  defaultExpanded: boolean,
  expandedKeys: ReadonlySet<string>,
  collapsedKeys: ReadonlySet<string>
): boolean {
  if (expandedKeys.has(key)) return true
  if (collapsedKeys.has(key)) return false
  return defaultExpanded
}

export function toggleTaskChecklistKey(
  key: string,
  defaultExpanded: boolean,
  expandedKeys: Set<string>,
  collapsedKeys: Set<string>
): boolean {
  const next = !resolveTaskChecklistExpanded(
    key,
    defaultExpanded,
    expandedKeys,
    collapsedKeys
  )
  if (next) {
    expandedKeys.add(key)
    collapsedKeys.delete(key)
  } else {
    collapsedKeys.add(key)
    expandedKeys.delete(key)
  }
  return next
}

function normalizeStepStatus(status: unknown): TaskChecklistStepStatus {
  return typeof status === 'string' && CHECKLIST_STATUSES.has(status)
    ? (status as TaskChecklistStepStatus)
    : 'pending'
}

function checklistCount(value: number): number {
  return Number.isFinite(value) ? value : 0
}

function renderStepHtml(step: TaskChecklistStep): string {
  const status = normalizeStepStatus(step?.status)
  const title = escapeHtml(step?.title ?? '')
  return `<li class="task-checklist-item is-${status}" data-task-status="${status}" title="${title}"><span class="task-checklist-ico" aria-hidden="true">${STATUS_ICONS[status]}</span><span class="task-checklist-text" title="${title}">${title}</span></li>`
}

function renderChecklistHeadHtml(
  checklist: SessionTaskChecklist,
  options: TaskChecklistRenderOptions,
  expandable: boolean,
  currentTitle: string,
  done: number,
  total: number
): string {
  const expanded = options.expanded === true
  const currentHtml = currentTitle
    ? `<span class="task-checklist-current" title="${escapeHtml(currentTitle)}">· ${escapeHtml(currentTitle)}</span>`
    : ''
  const badgeLabel = (options.badgeLabel ?? '').trim()
  const badgeKind = (options.badgeKind ?? '').trim()
  const badgeHtml = badgeLabel
    ? `<span class="task-checklist-badge${badgeKind ? ` is-${escapeHtml(badgeKind)}` : ''}" title="${escapeHtml(badgeLabel)}">${escapeHtml(badgeLabel)}</span>`
    : ''
  const phaseLabel = (options.phaseLabel ?? '').trim()
  const phaseHtml = phaseLabel
    ? `<span class="task-checklist-phase" title="${escapeHtml(phaseLabel)}">${escapeHtml(phaseLabel)}</span>`
    : ''
  const left = `<span class="task-checklist-head-left"><span class="task-checklist-icon" aria-hidden="true">${CHECKLIST_ICON_SVG}</span><span class="task-checklist-label">${escapeHtml(options.label)}</span>${badgeHtml}${phaseHtml}${currentHtml}</span>`
  const count = `<span class="task-checklist-count">${done}/${total}</span>`
  if (!expandable) {
    const hint = options.summaryOnlyLabel || currentTitle || options.label
    return `<div class="task-checklist-head is-static" title="${escapeHtml(hint)}">${left}<span class="task-checklist-head-right">${count}</span></div>`
  }
  const toggleLabel = expanded ? options.collapseLabel : options.expandLabel
  const chev = `<span class="task-checklist-chev" aria-hidden="true">${CHEVRON_SVG}</span>`
  return `<button type="button" class="task-checklist-head" data-task-checklist-toggle="${escapeHtml(options.key)}" aria-expanded="${expanded ? 'true' : 'false'}" aria-label="${escapeHtml(toggleLabel)}" title="${escapeHtml(toggleLabel)}">${left}<span class="task-checklist-head-right">${count}${chev}</span></button>`
}

export function renderTaskChecklistHtml(
  checklist: SessionTaskChecklist | null | undefined,
  options: TaskChecklistRenderOptions
): string {
  if (!hasTaskChecklist(checklist)) return ''
  const done = checklistCount(checklist.done)
  const total = checklistCount(checklist.total)
  const steps = Array.isArray(checklist.steps) ? checklist.steps : []
  const expandable = isTaskChecklistExpandable(checklist)
  const expanded = expandable && options.expanded === true
  const headless = options.hideHead === true && expandable && expanded
  const currentTitle = (checklist.currentTitle ?? '').trim()
  const compactClass = options.compact ? 'is-compact' : ''
  const classes = [
    'task-checklist-card',
    expanded ? '' : 'is-collapsed',
    expandable ? '' : 'is-summary-only',
    headless ? 'is-headless' : '',
    compactClass
  ]
    .filter(Boolean)
    .join(' ')
  const key = escapeHtml(options.key)
  const context = escapeHtml(options.context)
  const headHtml = headless
    ? ''
    : renderChecklistHeadHtml(
        checklist,
        options,
        expandable,
        currentTitle,
        done,
        total
      )
  const stepItems = expandable ? steps.map((step) => renderStepHtml(step)).join('') : ''
  const remaining =
    checklist.truncated === true && total > steps.length ? total - steps.length : 0
  const moreHtml =
    expandable && remaining > 0
      ? `<li class="task-checklist-more">${escapeHtml(options.moreStepsLabel(remaining))}</li>`
      : ''
  const listHtml = expandable
    ? `<ul class="task-checklist-list">${stepItems}${moreHtml}</ul>`
    : ''
  const progressPct = total > 0 ? Math.round(Math.max(0, Math.min(100, (done / total) * 100)) * 10) / 10 : 0
  const progressHtml =
    options.progressBar === true
      ? `<div class="task-checklist-progress" role="progressbar" aria-label="${escapeHtml(options.label)}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-valuetext="${done}/${total}"><span class="task-checklist-progress-fill" style="width:${progressPct}%"></span></div>`
      : ''
  return `<div class="${classes}" data-task-checklist-key="${key}" data-task-checklist-context="${context}" data-task-checklist-progress="${done}/${total}">${headHtml}${progressHtml}${listHtml}</div>`
}
