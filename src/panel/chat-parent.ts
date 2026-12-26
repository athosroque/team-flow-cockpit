import type { ChatOriginResult } from '../data/chat-origin'
import {
  chatParentKindFor,
  chatParentTagText,
  type ChatParentKind,
  type ChatParentSource
} from '../data/chat-parent'
import type { PanelLocale } from '../data/i18n'
import { chatOriginAvatarHtml, esc } from './shared'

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
  tooltip: string
  staticTitle?: string
  ariaLabel?: string
  metaLabel: string
  metaTitle: string
  metaToggle?: ChatParentMetaToggle
  timeText: string
  timeAtMs?: number | null
  timeActive?: boolean
  timeTitle: string
  active?: boolean
  domKey: string
  recentRowId?: string | null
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
  const tagText = chatParentTagText(kind, origin.sender?.name, options.locale)
  const avatar = chatOriginAvatarHtml(origin)
  const titleSpan = `<span class="bot-secondary-chat-title" title="${esc(options.subjectFull)}">${esc(options.subject)}</span>`
  const arrow = options.openAttrs ? '<span class="bot-secondary-chat-arrow" aria-hidden="true">↗</span>' : ''
  const metaInside = options.openAttrs && !options.metaToggle ? metaSpanHtml(options.metaLabel, options.metaTitle) : ''
  const linkInner = `${avatar}<span class="bot-secondary-chat-tag">${esc(tagText)}</span>${titleSpan}${arrow}${metaInside}`
  const main = options.openAttrs
    ? `<button type="button" class="bot-secondary-chat-main bot-secondary-chat-link${source === 'session' ? ' thread-title-link thread-chat-title' : ''}" ${options.openAttrs} title="${esc(options.tooltip)}" aria-label="${esc(options.ariaLabel ?? options.tooltip)}">${linkInner}</button>`
    : `<span class="bot-secondary-chat-main bot-secondary-chat-static" title="${esc(options.staticTitle ?? options.tooltip)}">${linkInner}</span>`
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
  const rowClasses = [
    'bot-secondary-chat-row',
    'bot-chat-parent',
    `bot-chat-parent-${kind}`,
    options.active ? 'is-chat-active' : '',
    options.openAttrs ? '' : 'bot-secondary-chat-row-static'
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
  return `<div ${attrs}>${main}${metaOutside}${timeSpan}</div>`
}

export function chatParentOriginKind(
  origin: ChatOriginResult | null | undefined,
  title?: string | null
): ChatParentKind {
  return chatParentKindFor(origin, title)
}
