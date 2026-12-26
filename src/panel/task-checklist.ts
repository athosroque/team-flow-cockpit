import type { PanelStrings } from '../data/i18n'
import { hasTaskChecklist, isTaskChecklistExpandable, renderTaskChecklistHtml, resolveTaskChecklistExpanded, toggleTaskChecklistKey, type TaskChecklistRenderOptions, type TaskChecklistScope } from '../data/task-checklist-view'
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

export function taskChecklistCardHtml(
  scope: TaskChecklistScope,
  key: string,
  checklist: SessionTaskChecklist | null | undefined,
  defaultExpanded: boolean,
  compact: boolean,
  str: PanelStrings
): string {
  const options = taskChecklistRenderOptions(scope, key, defaultExpanded, compact, str)
  if (scope === 'worker') {
    if (!isTaskChecklistExpandable(checklist) || !options.expanded) return ''
    return renderTaskChecklistHtml(checklist, { ...options, expanded: true, hideHead: true })
  }
  return renderTaskChecklistHtml(checklist, options)
}

export function taskChecklistSlotHtml(
  scope: TaskChecklistScope,
  owner: string,
  key: string,
  checklist: SessionTaskChecklist | null | undefined,
  defaultExpanded: boolean,
  compact: boolean,
  str: PanelStrings,
  surface?: 'recent',
  extraClass = ''
): string {
  const card = taskChecklistCardHtml(scope, key, checklist, defaultExpanded, compact, str)
  const surfaceAttr = surface === 'recent' ? ' data-task-checklist-surface="recent"' : ''
  const slotClass = extraClass ? `task-checklist-slot ${esc(extraClass)}` : 'task-checklist-slot'
  return `<div class="${slotClass}" data-task-checklist-slot="${esc(key)}"${surfaceAttr} data-task-checklist-scope="${esc(scope)}" data-task-checklist-owner="${esc(owner)}" data-task-checklist-default="${defaultExpanded ? 'expanded' : 'collapsed'}" data-task-checklist-compact="${compact ? '1' : '0'}">${card}</div>`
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

function findTaskChecklistCard(toggle: HTMLElement, key: string): HTMLElement | null {
  const ancestor = toggle.closest<HTMLElement>('.task-checklist-card')
  if (ancestor) return ancestor
  const scope = toggle.closest<HTMLElement>('.thread') ?? toggle.closest<HTMLElement>('#root, #drawer')
  if (!scope || typeof scope.querySelector !== 'function') return null
  const escapedKey = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  return scope.querySelector<HTMLElement>(
    `.task-checklist-card[data-task-checklist-key="${escapedKey}"]`
  )
}

function syncTaskChecklistToggles(
  toggle: HTMLElement,
  key: string,
  next: boolean,
  str: PanelStrings
): void {
  const label = next ? str.tasksCollapse : str.tasksExpand
  const updateToggleText = (el: HTMLElement): void => {
    if (!el.classList?.contains('thread-tasks-toggle')) return
    const suffix = (el.textContent ?? '').replace(/^[▸▾]\s*/, '')
    el.textContent = `${next ? '▾' : '▸'} ${suffix}`
  }
  const updateAria = (el: HTMLElement): void => {
    el.setAttribute('aria-expanded', next ? 'true' : 'false')
    el.setAttribute('aria-label', label)
    el.setAttribute('title', label)
    updateToggleText(el)
  }
  updateAria(toggle)
  const scope = toggle.closest<HTMLElement>('.thread') ?? toggle.closest<HTMLElement>('#root, #drawer')
  if (scope && typeof scope.querySelectorAll === 'function') {
    const escapedKey = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    for (const other of scope.querySelectorAll<HTMLElement>(
      `[data-task-checklist-toggle="${escapedKey}"], [data-toggle-thread-tasks="${escapedKey}"]`
    )) {
      if (other !== toggle) updateAria(other)
    }
  }
}

export function handleTaskChecklistToggle(toggle: HTMLElement, event: Event): void {
  event.preventDefault?.()
  event.stopPropagation?.()
  const card = findTaskChecklistCard(toggle, toggle.dataset.taskChecklistToggle ?? '')
  const key =
    toggle.dataset.taskChecklistToggle ?? card?.dataset.taskChecklistKey ?? ''
  if (!key) return
  const resolvedCard = card ?? findTaskChecklistCard(toggle, key)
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
  if (resolvedCard) resolvedCard.classList.toggle('is-collapsed', !next)
  const str = panelStrings()
  syncTaskChecklistToggles(toggle, key, next, str)
}

/** Toggle compacto da Linha 3: alterna o checklist da sessão e re-renderiza o subcard. */
export function toggleThreadTaskPanel(key: string, event?: Event): void {
  event?.preventDefault?.()
  event?.stopPropagation?.()
  if (!key) return
  toggleTaskChecklistKey(
    key,
    false,
    panelState.expandedTaskChecklists,
    panelState.collapsedTaskChecklists
  )
}
