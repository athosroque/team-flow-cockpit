import { hasLocalBotCardActivity, type BotCardActiveWorkerSummary, type BotCardActivity } from '../data/bot-card-activity'
import type { BotActiveDelegationSummary } from '../data/bot-card-delegation'
import type { BotVisualState } from '../data/bot-view'
import { buildChatHierarchy } from '../data/chat-parent'
import { getPanelStrings, type PanelLocale, type PanelStrings } from '../data/i18n'
import { friendlyWorkerTag } from '../data/subcard-view'
import { hasTaskChecklist, taskChecklistKey } from '../data/task-checklist-view'
import { formatBrasiliaDateTime, looksLikeWorkspaceSlugTitle, stripRedundantItemTitlePrefix } from '../data/view-helpers'
import type { BotNode, WorkerExecution } from '../types'
import { botHomeIsClean, botParallelSubcards } from './bot-card-activity'
import { currentWorkerOrdinalIndex, dumpPartialTitle, esc } from './shared'
import { taskChecklistSlotHtml } from './task-checklist'
import { elapsedCompact } from './time-format'
import { isHomeSession, workerWorkspaceTarget } from './worker-thread'

export function botHomeTaskChecklistSlotHtml(bot: BotNode, str: PanelStrings): string {
  const owner = bot.id
  const key = taskChecklistKey('bot-home', owner)
  const checklist =
    !botHomeIsClean(bot) && hasTaskChecklist(bot.homeTasks) ? bot.homeTasks : undefined
  return taskChecklistSlotHtml('bot-home', owner, key, checklist, false, true, str)
}

export function botRecentChatHasWorkerChildren(bot: BotNode): boolean {
  const subcards = botParallelSubcards(bot)
  const hierarchy = buildChatHierarchy({
    botId: bot.id,
    sessions: subcards.filter((worker) => isHomeSession(worker)),
    workers: subcards.filter((worker) => !isHomeSession(worker)),
    recent: bot.recentNonHomeChat,
    recents: bot.activeNonHomeChats
  })
  return hierarchy.groups.some(
    (group) => group.parent.source === 'recent' && group.children.length > 0
  )
}

export function botChatTaskChecklistSlotHtml(_bot: BotNode, _str: PanelStrings): string {
  return ''
}

export function workerDispatchKey(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .replace(/^(?:orca_session_id:)+/i, '')
    .trim()
    .toLowerCase()
}

/** Pílula viva da Home executando: substitui `ativo agora` e mostra o timer da execução atual. */
export function homeLivePillHtml(homeSession: WorkerExecution, now: number): string {
  const startedAt = homeSession.stateStartedAtMs ?? homeSession.startedAtMs
  const elapsed = elapsedCompact(startedAt, now)
  const title = [
    `Home executando${homeSession.toolName ? ` · ferramenta: ${homeSession.toolName}` : ''}`,
    startedAt ? `início: ${formatBrasiliaDateTime(startedAt)}` : '',
    homeSession.usage ? dumpPartialTitle(homeSession.usage, 'Tempo total') : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const timer =
    startedAt && elapsed
      ? ` · <span data-relative-at="${startedAt}" data-relative-kind="elapsed">${esc(elapsed)}</span>`
      : ''
  return `<span class="pill bot-home-live st-work" data-bot-home-live="1" title="${esc(title)}">● Executando${timer}</span>`
}

export function botCardHeaderPillsHtml(activity: BotCardActivity): string {
  if (activity.priorityTone === 'idle' || activity.headerPills.length === 0) return ''
  return activity.headerPills
    .map((pill) => {
      const pulse = pill.tone === 'worker' ? ' bot-activity-pill-pulse' : ''
      return `<span class="pill bot-activity-pill bot-activity-pill-${pill.tone}${pulse}" data-bot-activity-pill="${pill.kind}" data-activity-pill-tone="${pill.tone}" title="${esc(pill.text)}">${esc(pill.text)}</span>`
    })
    .join('')
}

export function effectiveCardVisual(
  visual: BotVisualState,
  activity: BotCardActivity,
  delegation: BotActiveDelegationSummary
): BotVisualState {
  const onlyExternalDelegation =
    delegation.hasActiveDelegation && !hasLocalBotCardActivity(activity)
  if (!onlyExternalDelegation) return visual
  if (visual.key === 'idle' && visual.tone === 'idle' && visual.dotClass === 'st-idle') return visual
  return {
    ...visual,
    key: 'idle',
    tone: 'idle',
    dotClass: 'st-idle',
    stateLabel: 'Ocioso',
    isExecuting: false,
    isActive: false,
    isIdle: true,
    collapseChartByDefault: true
  }
}

function cleanBotWorkerTitle(value: string | null | undefined): string {
  return (value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
}

export function botWorkerDescriptionTitle(
  execution: WorkerExecution | undefined,
  summary: BotCardActiveWorkerSummary
): string {
  const candidates = [
    execution?.usage?.taskTitle,
    execution?.fullTitle,
    execution?.title,
    summary.description,
    summary.dispatchId
  ]
    .map((value) => cleanBotWorkerTitle(value))
    .filter(Boolean)
  const real = candidates.find(
    (candidate) =>
      !looksLikeWorkspaceSlugTitle(
        candidate,
        execution?.workspaceLabel,
        execution?.worktreeBranch
      )
  )
  const chosen = real || candidates[0] || cleanBotWorkerTitle(summary.description)
  if (!chosen) return ''
  return typeof execution?.itemNumber === 'number'
    ? stripRedundantItemTitlePrefix(chosen, execution.itemNumber)
    : chosen
}

export function botWorkerSubLineHtml(
  bot: BotNode,
  summary: BotCardActiveWorkerSummary,
  locale: PanelLocale
): string {
  const str = getPanelStrings(locale)
  const execution = bot.activeWorkers.find(
    (worker) =>
      worker.dispatchId.trim().toLowerCase() === summary.dispatchId.trim().toLowerCase()
  )
  const descriptionTitle = botWorkerDescriptionTitle(execution, summary)
  const description = descriptionTitle || summary.description || summary.dispatchId
  const pctHtml =
    summary.contextPct !== null
      ? `<span class="bot-worker-sub-pct" title="${esc(`${summary.contextPct}%`)}">${summary.contextPct}%</span>`
      : ''
  const workspaceTarget = execution ? workerWorkspaceTarget(execution) : undefined
  const workspaceId =
    workspaceTarget?.workspaceId ?? (execution ? '' : summary.workspaceId ?? '')
  const branch = workspaceTarget?.branch ?? execution?.worktreeBranch ?? ''
  const identityKey = workspaceTarget?.identityKey ?? execution?.worktreeIdentityKey ?? ''
  const hostId = workspaceTarget?.hostId ?? execution?.hostId ?? ''
  const agentSessionId = (workspaceTarget?.agentSessionId ?? execution?.agentSessionId ?? '').trim()
  const workspaceAttrs = workspaceId
    ? [
        `data-open-worker-workspace="${esc(workspaceId)}"`,
        branch ? `data-workspace-branch="${esc(branch)}"` : '',
        identityKey ? `data-workspace-identity="${esc(identityKey)}"` : '',
        hostId ? `data-workspace-host="${esc(hostId)}"` : '',
        agentSessionId ? `data-agent-session-id="${esc(agentSessionId)}"` : '',
        `data-open-dispatch="${esc(summary.dispatchId)}"`,
        'data-open-exec-state="active"'
      ]
        .filter(Boolean)
        .join(' ')
    : ''
  const openTitle = `Abrir workspace do worker: ${description}`
  const workspaceOpenHtml = workspaceAttrs
    ? `<button type="button" class="bot-worker-sub-open" ${workspaceAttrs} title="${esc(openTitle)}" aria-label="${esc(openTitle)}">↗</button>`
    : ''
  const workerTag = friendlyWorkerTag(
    { dispatchId: summary.dispatchId, kind: 'worker' },
    currentWorkerOrdinalIndex(),
    str.botCardWorkerTag
  )
  return `<div class="bot-worker-sub-line" data-dom-key="worker-sub:${esc(summary.id || summary.dispatchId)}" data-worker-dispatch="${esc(summary.id)}">
      <span class="bot-worker-sub-tag">${esc(workerTag)}</span>
      <span class="bot-worker-sub-desc" title="${esc(descriptionTitle)}">${esc(description)}</span>
      ${pctHtml}
      ${workspaceOpenHtml}
      <span class="bot-worker-sub-status" title="${esc(summary.statusLabel)}">${esc(summary.statusLabel)}</span>
    </div>`
}

export function botWorkerLinesBlockHtml(
  bot: BotNode,
  workers: readonly BotCardActiveWorkerSummary[],
  kind: 'linked' | 'unlinked',
  locale: PanelLocale
): string {
  if (workers.length === 0) return ''
  const lines = workers.map((worker) => botWorkerSubLineHtml(bot, worker, locale)).join('')
  return `<div class="bot-worker-lines bot-worker-lines-${kind}" data-dom-key="bot-worker-lines:${esc(bot.id)}:${kind}" data-bot-worker-lines="${kind}">${lines}</div>`
}

export function botActiveWorkerLinesHtml(
  bot: BotNode,
  activity: BotCardActivity,
  chatRowDisplayed: boolean,
  locale: PanelLocale,
  renderedThreadKeys: ReadonlySet<string> = new Set()
): { linked: string; unlinked: string } {
  const available = activity.activeWorkers.filter((worker) => {
    const dispatchKey = workerDispatchKey(worker.dispatchId)
    const idKey = workerDispatchKey(worker.id)
    return (
      !(dispatchKey && renderedThreadKeys.has(dispatchKey)) &&
      !(idKey && renderedThreadKeys.has(idKey))
    )
  })
  if (available.length === 0) return { linked: '', unlinked: '' }
  const linkedWorkers = available.filter(
    (worker) => chatRowDisplayed && worker.linkedToDisplayedChat
  )
  const unlinkedWorkers = available.filter(
    (worker) => !(chatRowDisplayed && worker.linkedToDisplayedChat)
  )
  return {
    linked: botWorkerLinesBlockHtml(bot, linkedWorkers, 'linked', locale),
    unlinked: botWorkerLinesBlockHtml(bot, unlinkedWorkers, 'unlinked', locale)
  }
}
