import type { ChatOriginResult } from '../data/chat-origin'
import {
  chatParentKindFor,
  type ChatParentKind,
  type ChatParentSource
} from '../data/chat-parent'
import { getPanelStrings, type PanelLocale } from '../data/i18n'
import { normalizeOrcaSessionId } from '../data/orca-session'
import { stripRedundantItemTitlePrefix } from '../data/view-helpers'
import type { BotNode } from '../types'
import { chatOriginAvatarHtml, esc } from './shared'
import { isTaskChecklistComplete, parentTasksDetailsHtml, resolveChatParentTasks } from './task-checklist'

export interface ChatParentMetaToggle {
  dispatchId: string
  expanded: boolean
  tone: string
  title: string
}

export interface ChatParentBarOptions {
  locale: PanelLocale
  source: ChatParentSource
  kind: ChatParentKind
  origin: ChatOriginResult
  subject: string
  subjectFull: string
  chatKey: string
  openAttrs?: string
  /** Alvo 1 da barra de Handoff: abre o chat de origem do remetente quando há sessão real. */
  originOpenAttrs?: string
  tooltip: string
  staticTitle?: string
  ariaLabel?: string
  metaLabel: string
  metaTitle: string
  metaToggle?: ChatParentMetaToggle
  /** Tempo efetivo total do handoff (item); omitido quando não há dado local. */
  elapsedText?: string | null
  elapsedStartAtMs?: number | null
  elapsedActive?: boolean
  elapsedTitle?: string | null
  timeText: string
  timeAtMs?: number | null
  timeActive?: boolean
  timeTitle: string
  active?: boolean
  domKey: string
  recentRowId?: string | null
  collapsible?: boolean
  collapsed?: boolean
  collapseKey?: string
  activeWorkerCount?: number
  totalWorkerCount?: number
}

function metaToggleHtml(toggle: ChatParentMetaToggle, label: string): string {
  return `<button type="button" class="pill metrics-dd-btn ctx-pill ctx-tone-${esc(toggle.tone)} bot-secondary-chat-meta" data-toggle-thread-chart="${esc(toggle.dispatchId)}" aria-expanded="${toggle.expanded ? 'true' : 'false'}" title="${esc(toggle.title)}">${esc(label)} <span class="metrics-dd-caret" aria-hidden="true">▾</span></button>`
}

function metaSpanHtml(label: string, title: string): string {
  if (!label) return ''
  return `<span class="bot-secondary-chat-meta" title="${esc(title)}">${esc(label)}</span>`
}

export function chatParentBarHtml(options: ChatParentBarOptions): string {
  const { kind, source, origin } = options
  const strings = getPanelStrings(options.locale)
  const collapsible =
    kind === 'handoff' && options.collapsible === true && Boolean(options.collapseKey)
  const collapsed = collapsible && options.collapsed === true
  const collapseTitle = strings.chatParentCollapseToggleTitle(!collapsed)
  const toggleButton = collapsible
    ? `<button type="button" class="bot-chat-parent-toggle" data-toggle-chat-parent="${esc(options.collapseKey ?? '')}" aria-expanded="${collapsed ? 'false' : 'true'}" title="${esc(collapseTitle)}" aria-label="${esc(collapseTitle)}">${collapsed ? '▸' : '▾'}</button>`
    : ''
  const activeWorkerCount =
    typeof options.activeWorkerCount === 'number' && options.activeWorkerCount > 0
      ? options.activeWorkerCount
      : 0
  const workersPill =
    activeWorkerCount > 0
      ? `<span class="bot-chat-parent-workers" data-chat-parent-workers="${activeWorkerCount}" title="${esc(strings.botCardWorkerActive(activeWorkerCount))}">${esc(strings.chatParentWorkersShort(activeWorkerCount))}</span>`
      : ''
  const mainZoneAttr = collapsible
    ? ` data-chat-parent-toggle-zone="${esc(options.collapseKey ?? '')}"`
    : ''
  const avatar = chatOriginAvatarHtml(origin)
  const subject = kind === 'handoff' ? stripRedundantItemTitlePrefix(options.subject) : options.subject
  const subjectFull =
    kind === 'handoff' ? stripRedundantItemTitlePrefix(options.subjectFull) : options.subjectFull
  const titleSpan = `<span class="bot-secondary-chat-title" title="${esc(subjectFull)}">${esc(subject)}</span>`
  const arrow = options.openAttrs ? '<span class="bot-secondary-chat-arrow" aria-hidden="true">↗</span>' : ''
  const metaInside = options.openAttrs && !options.metaToggle ? metaSpanHtml(options.metaLabel, options.metaTitle) : ''
  const metaOutside = options.metaToggle
    ? metaToggleHtml(options.metaToggle, options.metaLabel)
    : options.openAttrs
      ? ''
      : metaSpanHtml(options.metaLabel, options.metaTitle)
  const timeValid =
    typeof options.timeAtMs === 'number' && Number.isFinite(options.timeAtMs) && options.timeAtMs > 0
  const timeAttrs = [
    timeValid ? `data-relative-at="${options.timeAtMs}" data-relative-kind="chat-parent-time"` : '',
    `data-chat-active="${options.timeActive ? '1' : '0'}"`
  ]
    .filter(Boolean)
    .join(' ')
  const timeSpan = `<span class="bot-secondary-chat-state bot-secondary-chat-time${options.active ? ' is-chat-active' : ''}" ${timeAttrs} title="${esc(options.timeTitle)}">${esc(options.timeText)}</span>`
  const elapsedValid =
    typeof options.elapsedText === 'string' && options.elapsedText.trim().length > 0
  const elapsedStart =
    typeof options.elapsedStartAtMs === 'number' &&
    Number.isFinite(options.elapsedStartAtMs) &&
    options.elapsedStartAtMs > 0
      ? options.elapsedStartAtMs
      : null
  const elapsedBody =
    elapsedValid && options.elapsedActive === true && elapsedStart !== null
      ? `<span data-usage-duration="item-running" data-usage-start="${elapsedStart}">${esc((options.elapsedText ?? '').trim())}</span>`
      : esc((options.elapsedText ?? '').trim())
  const elapsedSpan =
    elapsedValid
      ? `<span class="bot-chat-parent-elapsed" data-chat-parent-elapsed="1" title="${esc(options.elapsedTitle ?? '')}">⏱ ${elapsedBody}</span>`
      : ''
  const rowClasses = [
    'bot-secondary-chat-row',
    'bot-chat-parent',
    `bot-chat-parent-${kind}`,
    collapsible ? 'is-collapsible' : '',
    collapsed ? 'is-collapsed' : '',
    options.active ? 'is-chat-active' : '',
    options.openAttrs || options.originOpenAttrs ? '' : 'bot-secondary-chat-row-static'
  ]
    .filter(Boolean)
    .join(' ')
  const attrs = [
    `class="${rowClasses}"`,
    `data-chat-parent="${esc(options.chatKey)}"`,
    `data-chat-kind="${kind}"`,
    `data-chat-source="${source}"`,
    `data-dom-key="${esc(options.domKey)}"`,
    options.recentRowId ? `data-recent-chat-row="${esc(options.recentRowId)}"` : ''
  ]
    .filter(Boolean)
    .join(' ')
  const resolvedTasks = resolveChatParentTasks(options.chatKey)
  const parentTasks =
    source === 'recent' && isTaskChecklistComplete(resolvedTasks) ? undefined : resolvedTasks
  const tasksHtml = parentTasksDetailsHtml(kind, options.chatKey, parentTasks, strings)
  if (kind === 'handoff') {
    const originInner = avatar
    const originTooltip =
      options.originOpenAttrs
        ? strings.chatParentOriginTooltip(origin.sender?.name ?? '')
        : options.staticTitle ?? options.tooltip
    const originControl = options.originOpenAttrs
      ? `<button type="button" class="bot-secondary-chat-origin bot-secondary-chat-origin-link" ${options.originOpenAttrs} title="${esc(originTooltip)}" aria-label="${esc(originTooltip)}">${originInner}</button>`
      : `<span class="bot-secondary-chat-origin bot-secondary-chat-origin-static">${originInner}</span>`
    const titleControl = options.openAttrs
      ? `<button type="button" class="bot-secondary-chat-link${source === 'session' ? ' thread-title-link thread-chat-title' : ''}" ${options.openAttrs} title="${esc(strings.chatParentBotTooltip)}" aria-label="${esc(strings.chatParentBotTooltip)}">${titleSpan}${arrow}${metaInside}</button>`
      : `<span class="bot-secondary-chat-static" title="${esc(options.staticTitle ?? strings.chatParentBotTooltip)}">${titleSpan}</span>`
    const main = `<div class="bot-secondary-chat-main bot-secondary-chat-main-split">${toggleButton}${originControl}${titleControl}</div>`
    return `<div ${attrs}><div class="bot-chat-parent-main"${mainZoneAttr}>${main}${workersPill}${metaOutside}${elapsedSpan}${timeSpan}</div>${tasksHtml}</div>`
  }
  const linkInner = `${avatar}<span class="bot-secondary-chat-tag">${esc(strings.chatParentTagChat)}</span>${titleSpan}${arrow}${metaInside}`
  const main = options.openAttrs
    ? `<button type="button" class="bot-secondary-chat-main bot-secondary-chat-link${source === 'session' ? ' thread-title-link thread-chat-title' : ''}" ${options.openAttrs} title="${esc(options.tooltip)}" aria-label="${esc(options.ariaLabel ?? options.tooltip)}">${linkInner}</button>`
    : `<span class="bot-secondary-chat-main bot-secondary-chat-static" title="${esc(options.staticTitle ?? options.tooltip)}">${linkInner}</span>`
  return `<div ${attrs}><div class="bot-chat-parent-main"${mainZoneAttr}>${main}${workersPill}${metaOutside}${elapsedSpan}${timeSpan}</div>${tasksHtml}</div>`
}

export function chatParentOriginKind(
  origin: ChatOriginResult | null | undefined,
  title?: string | null
): ChatParentKind {
  return chatParentKindFor(origin, title)
}

export interface ChatParentOriginTargetOptions {
  origin: ChatOriginResult | null | undefined
  originSessionId?: string | null
  bots?: readonly BotNode[]
  hostId?: string | null
}

/** Atributos do Alvo 1 (avatar/pílula) da barra de Handoff; `undefined` sem sessão/sender válidos. */
export function chatParentOriginOpenAttrs(options: ChatParentOriginTargetOptions): string | undefined {
  const chatId = normalizeOrcaSessionId(options.originSessionId)
  const sender = options.origin?.sender
  if (!chatId || !sender?.id || !sender?.name) return undefined
  const bot = (options.bots ?? []).find((candidate) => candidate.id === sender.id)
  const hostId = (options.hostId ?? bot?.hostId ?? '').trim()
  return [
    `data-open-bot="${esc(sender.id)}"`,
    `data-bot-name="${esc(sender.name)}"`,
    `data-bot-folder="${esc(bot?.folder ?? '')}"`,
    `data-chat-id="${esc(chatId)}"`,
    hostId ? `data-host-id="${esc(hostId)}"` : '',
    'data-open-origin-chat="1"'
  ]
    .filter(Boolean)
    .join(' ')
}
