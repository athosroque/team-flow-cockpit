import { normalizeChatParentKey } from '../data/chat-parent'
import type { PanelStrings } from '../data/i18n'
import { hasTaskChecklist, isTaskChecklistExpandable, renderTaskChecklistHtml, resolveTaskChecklistExpanded, taskChecklistKey, toggleTaskChecklistKey, type TaskChecklistRenderOptions, type TaskChecklistScope } from '../data/task-checklist-view'
import { type BotNode, type ItemInsightTaskGroup, type ItemInsights, type SessionTaskChecklist, type TaskFlowItem, type WorkerExecution } from '../types'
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

function chatParentSessionMatches(worker: WorkerExecution, botId: string, key: string): boolean {
  const ids = new Set<string>()
  for (const raw of [worker.chatId, worker.dispatchId]) {
    const normalized = normalizeChatParentKey(raw)
    if (normalized) ids.add(normalized)
  }
  const prefix = `session:${botId.toLowerCase()}:`
  const dispatch = (worker.dispatchId ?? '').trim()
  if (dispatch.toLowerCase().startsWith(prefix)) {
    const suffix = normalizeChatParentKey(dispatch.slice(prefix.length))
    if (suffix) ids.add(suffix)
  }
  return ids.has(key)
}

export function resolveChatParentTasks(chatKey: string): SessionTaskChecklist | undefined {
  const key = normalizeChatParentKey(chatKey)
  const snap = typeof panelState === 'undefined' ? null : panelState.snapshot
  if (!key || !snap) return undefined
  for (const bot of snap.bots) {
    const recent = bot.recentNonHomeChat
    if (recent && hasTaskChecklist(recent.tasks)) {
      const ids = [recent.chatId, recent.sessionId].map(normalizeChatParentKey)
      if (ids.includes(key)) return recent.tasks
    }
    for (const worker of bot.activeWorkers) {
      if (worker.kind !== 'session' || !hasTaskChecklist(worker.tasks)) continue
      if (chatParentSessionMatches(worker, bot.id, key)) return worker.tasks
    }
  }
  return undefined
}

function taskCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
}

export function isTaskChecklistComplete(checklist: SessionTaskChecklist | null | undefined): boolean {
  if (!hasTaskChecklist(checklist)) return false
  return taskCount(checklist.done) >= taskCount(checklist.total)
}

function parentTaskCurrentTitle(checklist: SessionTaskChecklist): string {
  const explicit = (checklist.currentTitle ?? '').trim()
  if (explicit) return explicit
  const steps = Array.isArray(checklist.steps) ? checklist.steps : []
  return (steps.find((step) => step?.status === 'in_progress')?.title ?? '').trim()
}

export function parentTasksDetailsHtml(
  kind: 'handoff' | 'chat',
  chatKey: string,
  checklist: SessionTaskChecklist | null | undefined,
  str: PanelStrings
): string {
  if (!hasTaskChecklist(checklist)) return ''
  const done = taskCount(checklist.done)
  const total = taskCount(checklist.total)
  const currentTitle = parentTaskCurrentTitle(checklist)
  const current = currentTitle
    ? `<span class="bot-chat-parent-tasks-current" title="${esc(currentTitle)}">· ${esc(currentTitle)}</span>`
    : ''
  const summaryTitle = currentTitle
    ? `${str.tasksTitle} · ${currentTitle} · ${done}/${total}`
    : `${str.tasksTitle} · ${done}/${total}`
  const left = `<span class="bot-chat-parent-tasks-left"><span class="bot-chat-parent-tasks-icon" aria-hidden="true">≡</span> <span class="bot-chat-parent-tasks-label">${esc(str.tasksTitle)}</span>${current ? ` ${current}` : ''}</span>`
  const count = `<span class="bot-chat-parent-tasks-count">${done}/${total}</span>`
  const attrs = `class="bot-chat-parent-tasks" data-chat-parent-tasks="${esc(chatKey)}" data-chat-parent-tasks-kind="${kind}" data-dom-key="chat-parent-tasks:${esc(chatKey)}" data-task-checklist-progress="${done}/${total}"`
  if (!isTaskChecklistExpandable(checklist)) {
    return `<div ${attrs} data-chat-parent-tasks-static="1"><div class="bot-chat-parent-tasks-summary is-static" title="${esc(summaryTitle)}">${left}<span class="bot-chat-parent-tasks-right">${count}</span></div></div>`
  }
  const body = renderTaskChecklistHtml(checklist, {
    key: `chat-parent:${chatKey}`,
    context: 'bot-chat',
    expanded: true,
    label: str.tasksTitle,
    expandLabel: str.tasksExpand,
    collapseLabel: str.tasksCollapse,
    summaryOnlyLabel: str.tasksSummaryOnlyHint,
    moreStepsLabel: str.tasksMoreSteps,
    compact: true,
    hideHead: true
  }).replace('class="task-checklist-card', 'class="bot-chat-parent-tasks-checklist')
  return `<details ${attrs}><summary class="bot-chat-parent-tasks-summary" title="${esc(summaryTitle)}">${left}<span class="bot-chat-parent-tasks-right">${count} <span class="bot-chat-parent-tasks-chev" aria-hidden="true">▸</span></span></summary><div class="bot-chat-parent-tasks-body">${body}</div></details>`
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

export function drawerTaskGroupsFor(insights: ItemInsights | undefined): ItemInsightTaskGroup[] {
  const groups = Array.isArray(insights?.taskGroups) ? insights.taskGroups : []
  const valid = groups.filter(
    (group): group is ItemInsightTaskGroup => Boolean(group && group.tasks && hasTaskChecklist(group.tasks))
  )
  const execution = valid.filter(
    (group) => group.actorKind === 'handoff' || group.actorKind === 'worker' || group.actorKind === 'validator'
  )
  return execution.length > 0 ? execution : valid
}

export function drawerTaskGroupsCardHtml(
  owner: string,
  insights: ItemInsights | undefined,
  str: PanelStrings
): string {
  const groups = drawerTaskGroupsFor(insights)
  if (groups.length === 0) return ''
  return groups
    .map((group, index) => {
      const actorKind = group.actorKind || 'worker'
      const actorLabel = (group.actorLabel ?? '').trim() || actorKind
      const phaseLabel = (group.phaseLabel ?? '').trim()
      const groupId = (group.dispatchId || group.sessionId || String(index)).trim()
      const key = taskChecklistKey('drawer', `${owner}:group:${index}:${actorKind}:${groupId}`)
      const options = taskChecklistRenderOptions('drawer', key, true, false, str)
      const card = renderTaskChecklistHtml(group.tasks, {
        ...options,
        label: str.tasksTitle,
        badgeLabel: actorLabel,
        badgeKind: actorKind,
        ...(phaseLabel ? { phaseLabel } : {})
      })
      if (!card) return ''
      return `<div class="drawer-task-group" data-task-group-kind="${esc(actorKind)}" data-task-group-actor="${esc(actorLabel)}">${card}</div>`
    })
    .filter(Boolean)
    .join('')
}

export function drawerTaskGroupsSlotHtml(
  owner: string,
  key: string,
  insights: ItemInsights | undefined,
  str: PanelStrings
): string {
  const inner = drawerTaskGroupsCardHtml(owner, insights, str)
  if (!inner) return ''
  return `<div class="task-checklist-slot drawer-task-groups-slot" data-task-checklist-slot="${esc(key)}" data-task-checklist-scope="drawer" data-task-checklist-owner="${esc(owner)}" data-task-checklist-default="expanded" data-task-checklist-compact="0" data-task-checklist-groups="1">${inner}</div>`
}

export function drawerInsightsForTaskGroups(item: TaskFlowItem): ItemInsights | undefined {
  const key = `${item.ownerBotId ?? ''}:${item.number}`
  return panelState.itemInsightsCache.get(key)?.data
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
