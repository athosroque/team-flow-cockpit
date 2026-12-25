import type { PanelStrings } from '../data/i18n'
import { hasTaskChecklist, renderTaskChecklistHtml, resolveTaskChecklistExpanded, toggleTaskChecklistKey, type TaskChecklistRenderOptions, type TaskChecklistScope } from '../data/task-checklist-view'
import { type BotNode, type SessionTaskChecklist, type TaskFlowItem, type WorkerExecution } from '../types'
import { esc, panelStrings } from './shared'
import { panelState } from './state'

export function taskChecklistRenderOptions(
  scope: TaskChecklistScope,
  key: string,
  defaultExpanded: boolean,
  compact: boolean,
  str: PanelStrings
): TaskChecklistRenderOptions {
  return {
    key,
    context: scope,
    expanded: resolveTaskChecklistExpanded(
      key,
      defaultExpanded,
      panelState.expandedTaskChecklists,
      panelState.collapsedTaskChecklists
    ),
    compact,
    progressBar: scope === 'drawer',
    label: str.tasksTitle,
    expandLabel: str.tasksExpand,
    collapseLabel: str.tasksCollapse,
    summaryOnlyLabel: str.tasksSummaryOnlyHint,
    moreStepsLabel: str.tasksMoreSteps
  }
}

export function taskChecklistSlotHtml(
  scope: TaskChecklistScope,
  owner: string,
  key: string,
  checklist: SessionTaskChecklist | null | undefined,
  defaultExpanded: boolean,
  compact: boolean,
  str: PanelStrings,
  surface?: 'recent'
): string {
  const card = renderTaskChecklistHtml(
    checklist,
    taskChecklistRenderOptions(scope, key, defaultExpanded, compact, str)
  )
  const surfaceAttr = surface === 'recent' ? ' data-task-checklist-surface="recent"' : ''
  return `<div class="task-checklist-slot" data-task-checklist-slot="${esc(key)}"${surfaceAttr} data-task-checklist-scope="${esc(scope)}" data-task-checklist-owner="${esc(owner)}" data-task-checklist-default="${defaultExpanded ? 'expanded' : 'collapsed'}" data-task-checklist-compact="${compact ? '1' : '0'}">${card}</div>`
}

export function workerChecklistOwnerId(worker: WorkerExecution): string {
  const compat = worker as WorkerExecution & { sessionId?: unknown; id?: unknown }
  const sessionId = typeof compat.sessionId === 'string' ? compat.sessionId.trim() : ''
  const id = typeof compat.id === 'string' ? compat.id.trim() : ''
  return sessionId || id || worker.dispatchId
}

export function itemTaskChecklist(
  item: TaskFlowItem,
  bot: BotNode | undefined
): SessionTaskChecklist | undefined {
  if (hasTaskChecklist(item.tasks)) return item.tasks
  const candidates: SessionTaskChecklist[] = []
  const linked = new Set((item.linkedDispatches ?? []).filter(Boolean))
  for (const worker of bot?.activeWorkers ?? []) {
    const workerChatId = (worker.chatId ?? '').trim()
    const linkedToItem =
      linked.has(worker.dispatchId) ||
      (worker.kind === 'session' && Boolean(item.chatId) && workerChatId === item.chatId)
    if (linkedToItem && hasTaskChecklist(worker.tasks)) candidates.push(worker.tasks)
  }
  const chat = bot?.recentNonHomeChat
  if (
    chat &&
    item.chatId &&
    (chat.chatId === item.chatId || chat.sessionId === item.chatId) &&
    hasTaskChecklist(chat.tasks)
  ) {
    candidates.push(chat.tasks)
  }
  let best: SessionTaskChecklist | undefined
  let bestMs = -Infinity
  for (const candidate of candidates) {
    const ms =
      typeof candidate.updatedAtMs === 'number' && Number.isFinite(candidate.updatedAtMs)
        ? candidate.updatedAtMs
        : -Infinity
    if (!best || ms > bestMs) {
      best = candidate
      bestMs = ms
    }
  }
  return best
}

export function handleTaskChecklistToggle(toggle: HTMLElement, event: Event): void {
  event.preventDefault?.()
  event.stopPropagation?.()
  const card = toggle.closest<HTMLElement>('.task-checklist-card')
  const key =
    toggle.dataset.taskChecklistToggle ?? card?.dataset.taskChecklistKey ?? ''
  if (!key) return
  const slot = toggle.closest<HTMLElement>('[data-task-checklist-slot]')
  const current = toggle.getAttribute('aria-expanded') === 'true'
  const defaultExpanded = slot?.dataset.taskChecklistDefault
    ? slot.dataset.taskChecklistDefault === 'expanded'
    : current
  const next = toggleTaskChecklistKey(
    key,
    defaultExpanded,
    panelState.expandedTaskChecklists,
    panelState.collapsedTaskChecklists
  )
  if (card) card.classList.toggle('is-collapsed', !next)
  toggle.setAttribute('aria-expanded', next ? 'true' : 'false')
  const str = panelStrings()
  const label = next ? str.tasksCollapse : str.tasksExpand
  toggle.setAttribute('aria-label', label)
  toggle.setAttribute('title', label)
}
