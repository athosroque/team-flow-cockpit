import type {
  BotActiveDelegationSummary,
  BotDelegationDropdownEntry,
  BotDelegationLiveLine,
  BotDelegationTargetSummary
} from '../data/bot-card-delegation'
import { getPanelStrings } from '../data/i18n'
import type { BotNode } from '../types'
import { activePanelLocale, assetUrl, esc, initials } from './shared'
import { panelState } from './state'

function elapsedDurationHtml(
  label: string | null,
  startAtMs: number | null,
  live: boolean
): string {
  if (!label) return ''
  if (live && typeof startAtMs === 'number' && startAtMs > 0) {
    return `<span data-usage-duration="item-running" data-usage-start="${startAtMs}">${esc(label)}</span>`
  }
  return esc(label)
}

function normalizedPillTitle(
  delegation: BotActiveDelegationSummary
): string {
  return [delegation.pillAriaLabel, delegation.totalElapsedTitle]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
}

export function botDelegationAvatarHtml(target: BotDelegationTargetSummary): string {
  const src = target.avatarSrc || target.mascot
  return `<span class="avatar xs bot-delegation-avatar" data-delegation-target="${esc(target.botId)}" style="background:${esc(target.accent)}" data-fallback="${esc(initials(target.botName))}" title="${esc(target.botName)}" aria-hidden="true"><img src="${esc(assetUrl(src))}" alt="" loading="lazy" draggable="false" /></span>`
}

export function botDelegationPillTargetsHtml(delegation: BotActiveDelegationSummary): string {
  if (delegation.targets.length > 1) {
    const avatars = delegation.visibleTargets.map((target) => botDelegationAvatarHtml(target)).join('')
    return `<span class="bot-delegation-avatars">${avatars}</span><span class="bot-delegation-multi-label">${esc(delegation.pillMultipleText)}</span>`
  }
  const target = delegation.visibleTargets[0]
  if (!target) return ''
  return `<span class="bot-delegation-target" data-delegation-target="${esc(target.botId)}">${botDelegationAvatarHtml(target)}<span class="bot-delegation-target-name" title="${esc(target.botName)}">${esc(target.botName)}</span></span>`
}

export function botDelegationPillInnerHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  if (!delegation.hasActiveDelegation) return ''
  const expanded = panelState.expandedBotDelegations.has(bot.id)
  const totalChip = delegation.totalElapsedLabel
    ? `<span class="bot-delegation-elapsed-t" data-bot-delegation-elapsed="total" title="${esc(delegation.totalElapsedTitle ?? '')}">⏱ ${elapsedDurationHtml(delegation.totalElapsedLabel, delegation.totalStartedAtMs, delegation.totalElapsedLive)}</span>`
    : ''
  const countChip = delegation.pillDelegationCountText
    ? `<span class="bot-delegation-sep" aria-hidden="true">·</span><span class="bot-delegation-count" data-bot-delegation-count="${delegation.delegationCount}">${esc(delegation.pillDelegationCountText)}</span>`
    : ''
  return `<button type="button" class="bot-delegation-toggle" data-bot-delegation-toggle="${esc(bot.id)}" aria-expanded="${expanded ? 'true' : 'false'}" aria-label="${esc(delegation.pillAriaLabel)}" title="${esc(normalizedPillTitle(delegation))}">
      <span class="bot-delegation-arrow" aria-hidden="true">↗</span>
      ${botDelegationPillTargetsHtml(delegation)}${countChip}
      <span class="bot-delegation-sep" aria-hidden="true">·</span>
      <span class="bot-delegation-live-short bot-delegation-live-short-${delegation.pillLiveTone}">${esc(delegation.pillLiveShortText)}</span>
      ${totalChip}
      <span class="bot-delegation-chevron" aria-hidden="true">${expanded ? '▴' : '▾'}</span>
    </button>`
}

export function botDelegationPillSlotHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  const inner = botDelegationPillInnerHtml(bot, delegation)
  return inner
    ? `<span class="bot-delegation-pill-slot" data-dom-key="bot-delegation-pill:${esc(bot.id)}" data-bot-delegation-slot="${esc(bot.id)}">${inner}</span>`
    : ''
}

export function botDelegationLiveLineHtml(line: BotDelegationLiveLine): string {
  const statusLabel = line.statusLabel
  const statusIndex = statusLabel ? line.text.lastIndexOf(statusLabel) : -1
  const statusHtml =
    statusIndex >= 0
      ? `${esc(line.text.slice(0, statusIndex))}<span class="bot-delegation-live-status bot-delegation-live-status-${line.liveTone}">${esc(statusLabel)}</span>`
      : esc(line.text)
  return `<div class="bot-delegation-live-line bot-delegation-live-line-${line.liveTone}" data-delegation-live-tone="${line.liveTone}" title="${esc(line.text)}">${statusHtml}</div>`
}

export function botDelegationEntryHtml(entry: BotDelegationDropdownEntry): string {
  const titleText = `${entry.itemNumberLabel ? `${entry.itemNumberLabel} · ` : ''}${entry.title}`
  const itemControl =
    entry.canOpenDrawer && entry.itemId
      ? `<button type="button" class="bot-delegation-item-link" data-open-item="${esc(entry.itemId)}" title="${esc(titleText)}">${esc(titleText)} ↗</button>`
      : `<div class="bot-delegation-item-static" title="${esc(titleText)}">${esc(titleText)}</div>`
  const totalWord = getPanelStrings(activePanelLocale()).botCardDelegationTotalWord
  const elapsedBadge = entry.elapsedLabel
    ? `<span class="bot-delegation-elapsed-badge" data-bot-delegation-elapsed="entry" title="${esc(entry.elapsedTitle ?? '')}">⏱ ${elapsedDurationHtml(entry.elapsedLabel, entry.elapsedStartAtMs, entry.elapsedLive)}${totalWord ? ` ${esc(totalWord)}` : ''}</span>`
    : ''
  const head = `<div class="bot-delegation-entry-head">${itemControl}${elapsedBadge}</div>`
  const lines = entry.targetLines.map(botDelegationLiveLineHtml).join('')
  return `<div class="bot-delegation-entry">${head}${lines}</div>`
}

export function botDelegationDropdownInnerHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  if (!delegation.hasActiveDelegation || !panelState.expandedBotDelegations.has(bot.id)) return ''
  const entries = delegation.entries.map((entry) => botDelegationEntryHtml(entry)).join('')
  return entries ? `<div class="bot-delegation-dropdown">${entries}</div>` : ''
}

export function botDelegationDropdownSlotHtml(
  bot: BotNode,
  delegation: BotActiveDelegationSummary
): string {
  const inner = botDelegationDropdownInnerHtml(bot, delegation)
  return inner
    ? `<div class="bot-delegation-dropdown-slot" data-dom-key="bot-delegation-dropdown:${esc(bot.id)}" data-bot-delegation-dropdown-slot="${esc(bot.id)}">${inner}</div>`
    : ''
}
