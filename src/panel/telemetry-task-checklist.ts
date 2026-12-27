import type { PanelStrings } from '../data/i18n'
import { hasTaskChecklist, taskChecklistKey, type TaskChecklistScope } from '../data/task-checklist-view'
import type { SessionTaskChecklist, TelemetrySnapshot } from '../types'
import { botRecentCollapseStateFor, cardActivityFor } from './bot-card-activity'
import { activePanelLocale, currentDrawerItem, currentDrawerItemKey, relativeNow } from './shared'
import { panelState } from './state'
import { drawerInsightsForTaskGroups, drawerTaskGroupsCardHtml, itemTaskChecklist, taskChecklistCardHtml } from './task-checklist'

export function taskChecklistKeyForScope(
  snap: TelemetrySnapshot,
  scope: TaskChecklistScope,
  owner: string
): string {
  if (scope === 'bot-chat') {
    const bot = snap.bots.find((candidate) => candidate.id === owner)
    return taskChecklistKey('bot-chat', bot?.recentNonHomeChat?.chatId || owner)
  }
  return taskChecklistKey(scope, owner)
}

export function taskChecklistCardHtmlForUpdate(
  snap: TelemetrySnapshot,
  scope: TaskChecklistScope,
  owner: string,
  defaultExpanded: boolean,
  compact: boolean,
  str: PanelStrings,
  embeddedInRecent: boolean
): string {
  if (scope === 'drawer') {
    const drawerItem = currentDrawerItem()
    if (drawerItem && currentDrawerItemKey() === owner) {
      const groupsHtml = drawerTaskGroupsCardHtml(
        owner,
        drawerInsightsForTaskGroups(drawerItem),
        str
      )
      if (groupsHtml) return groupsHtml
    }
  }
  const checklist = findTaskChecklistForSlot(snap, scope, owner, embeddedInRecent)
  const key = taskChecklistKeyForScope(snap, scope, owner)
  return taskChecklistCardHtml(scope, key, checklist, defaultExpanded, compact, str)
}

export function findTaskChecklistForSlot(
  snap: TelemetrySnapshot,
  scope: TaskChecklistScope,
  owner: string,
  embeddedInRecent = false
): SessionTaskChecklist | undefined {
  if (scope === 'drawer') {
    if (!panelState.snapshot || currentDrawerItemKey() !== owner) return undefined
    const drawerItem = currentDrawerItem()
    if (!drawerItem) return undefined
    const bot = snap.bots.find((candidate) => candidate.id === drawerItem.ownerBotId)
    return itemTaskChecklist(drawerItem, bot)
  }
  if (scope === 'worker') {
    for (const bot of snap.bots) {
      const worker = bot.activeWorkers.find((candidate) => candidate.dispatchId === owner)
      if (worker) return hasTaskChecklist(worker.tasks) ? worker.tasks : undefined
    }
    return undefined
  }
  if (scope !== 'bot-home' && scope !== 'bot-chat') return undefined
  const bot = snap.bots.find((candidate) => candidate.id === owner)
  if (!bot) return undefined
  const now = relativeNow(snap)
  const locale = activePanelLocale(snap)
  const activity = cardActivityFor(bot, now, locale)
  const recentState = botRecentCollapseStateFor(bot, activity, now, locale, snap.bots)
  if (scope === 'bot-home') {
    if (!embeddedInRecent && recentState.homeChecklistCollapsed) return undefined
    return recentState.homeChecklist ?? undefined
  }
  if (!embeddedInRecent && recentState.chatChecklistCollapsed) return undefined
  return recentState.chatChecklist ?? undefined
}
