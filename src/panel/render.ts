import { sanitizeHostFilter } from '../data/bot-view'
import { chatParentTimeLabel } from '../data/chat-parent'
import { patchContainerHtml } from '../data/dom-patch'
import { resolvePanelLocale, translatePanelDomToEnglish, translateUiTextToEnglish } from '../data/i18n'
import { formatDurationCoarse } from '../data/usage-format'
import { ageBand, formatAgeCompact, formatBrasiliaDateTime, formatRelativeAgoMinute, formatRoundRecency } from '../data/view-helpers'
import type { TelemetrySnapshot } from '../types'
import { pipeline } from './board-views'
import { botsSection, currentDisplayedBotIds } from './bot-card'
import { chatAgoPillText } from './bot-card-activity'
import { renderDrawer } from './item-drawer'
import { STARTER_TEAM_LEAD_COMMAND, activePanelLocale, esc, panelStrings, relativeNow, syncBacklogState } from './shared'
import { panelState } from './state'
import { currentViewKey, patchTelemetryDom } from './telemetry-dom'
import { activeChatAgeLabel, elapsedCompact, relativeAgo } from './time-format'
import { botFilterBanner, diagFooterHtml, humanGate, topBar } from './top-bar'

export const RELATIVE_TICK_MS = 15_000

/** Atualiza só os textos de tempo relativo no DOM, preservando foco, scroll e cards abertos. */
export function refreshRelativeTimes(): void {
  if (!panelState.snapshot) return
  const now = relativeNow()
  for (const container of [panelState.root, panelState.drawer]) {
    for (const el of container.querySelectorAll<HTMLElement>('[data-relative-at]')) {
      const at = Number(el.dataset.relativeAt)
      if (!Number.isFinite(at) || at <= 0) continue
      const kind = el.dataset.relativeKind
      if (kind === 'chat-parent-time') {
        el.textContent = chatParentTimeLabel({
          atMs: at,
          nowMs: now,
          locale: activePanelLocale(),
          activeNow: el.dataset.chatActive === '1'
        })
        continue
      }
      if (kind === 'chat-ago') {
        const label = chatAgoPillText(at, now)
        el.textContent =
          activePanelLocale() === 'en' ? translateUiTextToEnglish(label) : label
        continue
      }
      if (kind === 'chat-active') {
        const age = activeChatAgeLabel(at, now)
        const label =
          activePanelLocale() === 'en'
            ? `● active${age ? ` · ${age}` : ''}`
            : `● ativo${age ? ` · ${age}` : ''}`
        el.textContent = label
        continue
      }
      el.textContent =
        kind === 'compact'
          ? formatAgeCompact(at, now) || '—'
          : kind === 'elapsed'
            ? elapsedCompact(at, now) || '—'
            : kind === 'measure'
              ? formatRelativeAgoMinute(at, now) || '—'
              : relativeAgo(at, now)
    }
    for (const el of container.querySelectorAll<HTMLElement>('[data-sys-measure-at]')) {
      const at = Number(el.dataset.sysMeasureAt)
      if (!Number.isFinite(at) || at <= 0) continue
      const ago = formatRelativeAgoMinute(at, now)
      const fullDate = formatBrasiliaDateTime(at)
      el.title = ago ? `${ago} · ${fullDate}` : fullDate
    }
    for (const el of container.querySelectorAll<HTMLElement>('.pipe-age[data-pipe-age]')) {
      const at = Number(el.dataset.pipeAge)
      if (!Number.isFinite(at) || at <= 0) continue
      const band = ageBand(at, now)
      el.classList.remove('age-fresh', 'age-medium', 'age-old', 'age-none')
      el.classList.add(`age-${band}`)
    }
    for (const el of container.querySelectorAll<HTMLElement>('[data-usage-duration]')) {
      const start = Number(el.dataset.usageStart)
      if (!Number.isFinite(start) || start <= 0) continue
      const kind = el.dataset.usageDuration
      if (kind === 'dispatch-running' || kind === 'item-running') {
        el.textContent = formatDurationCoarse(now - start)
      }
    }
    for (const el of container.querySelectorAll<HTMLElement>('[data-stale-at]')) {
      const at = Number(el.dataset.staleAt)
      if (!Number.isFinite(at) || at <= 0) continue
      const configured = Number(el.dataset.staleMs)
      const thresholdMs = Number.isFinite(configured) && configured > 0 ? configured : 180_000
      el.hidden = now - at <= thresholdMs
    }
    for (const el of container.querySelectorAll<HTMLElement>('[data-bot-recency-at]')) {
      const rawAt = Number(el.dataset.botRecencyAt)
      const activeNow = el.dataset.botRecencyActive === '1'
      const recency = formatRoundRecency(
        Number.isFinite(rawAt) && rawAt > 0 ? rawAt : undefined,
        now,
        { activeNow }
      )
      el.textContent =
        resolvePanelLocale(panelState.snapshot?.language) === 'en' ? translateUiTextToEnglish(recency.label) : recency.label
      el.classList.remove(
        'bot-recency-live',
        'bot-recency-idle',
        'bot-recency-stale',
        'bot-recency-none'
      )
      el.classList.add(`bot-recency-${recency.tone}`)
      const card = el.closest<HTMLElement>('.bot-card')
      if (card) card.classList.toggle('bot-inactive', recency.stale)
    }
  }
}

export function stopRelativeTicker(): void {
  if (panelState.relativeTicker !== null) clearInterval(panelState.relativeTicker)
  panelState.relativeTicker = null
}

export function startRelativeTicker(): void {
  if (panelState.relativeTicker !== null || document.hidden) return
  panelState.relativeTicker = setInterval(() => {
    if (document.hidden) return
    refreshRelativeTimes()
  }, RELATIVE_TICK_MS)
}

export function collapseBotChartsOnTabLeave(): void {
  if (panelState.expandedBotCharts.size === 0 && panelState.expandedThreadCharts.size === 0) return
  panelState.expandedBotCharts.clear()
  panelState.expandedThreadCharts.clear()
  if (panelState.snapshot) render()
}

export function handleBotsGridEnter(): void {
  if (panelState.botsGridHovered) return
  panelState.botsGridHovered = true
  if (panelState.botOrderMode === 'activity') panelState.frozenBotOrderIds = currentDisplayedBotIds()
}

export function handleBotsGridLeave(): void {
  if (!panelState.botsGridHovered) return
  panelState.botsGridHovered = false
  const hadFrozen = panelState.frozenBotOrderIds !== null
  panelState.frozenBotOrderIds = null
  if (panelState.botOrderMode === 'activity' && hadFrozen) render()
}

export function bindBotsGridHover(): void {
  const grid = panelState.root.querySelector<HTMLElement>('.bots-grid')
  if (!grid) {
    panelState.botsGridHovered = false
    panelState.frozenBotOrderIds = null
    return
  }
  if (panelState.botsGridHovered && typeof grid.matches === 'function' && !grid.matches(':hover')) {
    // O innerHTML de render() destruiu o grid anterior sem disparar mouseleave:
    // solta o congelamento para botsGridHovered não ficar preso em true.
    panelState.botsGridHovered = false
    panelState.frozenBotOrderIds = null
    render()
    return
  }
  if (!panelState.boundHoverGrids.has(grid)) {
    panelState.boundHoverGrids.add(grid)
    grid.addEventListener('mouseenter', handleBotsGridEnter)
    grid.addEventListener('pointerenter', handleBotsGridEnter)
    grid.addEventListener('mouseleave', handleBotsGridLeave)
    grid.addEventListener('pointerleave', handleBotsGridLeave)
  }
}

export function render(): void {
  if (!panelState.snapshot) return
  const snap = panelState.snapshot
  panelState.hostFilter = sanitizeHostFilter(panelState.hostFilter, snap.bots)
  if (panelState.selectedBotId && !snap.bots.some((bot) => bot.id === panelState.selectedBotId)) {
    panelState.selectedBotId = null
  }
  syncBacklogState(snap)
  const viewKey = currentViewKey(snap)
  if (viewKey === panelState.lastRenderedViewKey && panelState.root.firstElementChild) {
    patchTelemetryDom(snap)
    refreshRelativeTimes()
    if (panelState.selectedItem !== null || panelState.selectedDoneItem !== null) renderDrawer()
    return
  }
  panelState.lastRenderedViewKey = viewKey
  const noticeLines = [
    ...(snap.warnings ?? []),
    ...(snap.diagnostics ? [snap.diagnostics] : [])
  ].filter(Boolean)
  const hideHumanGate = panelState.pipelineViewMode === 'kanban' && panelState.itemsTab === 'active'
  const bodyHtml =
    snap.bots.length === 0
      ? emptyOnboardingCard(snap)
      : `
      ${botFilterBanner(snap)}
      ${hideHumanGate ? '' : humanGate(snap)}
      ${pipeline(snap)}
      ${botsSection(snap)}`
  patchContainerHtml(
    panelState.root,
    `
    <div class="cockpit">
      ${topBar(snap)}
      ${bodyHtml}
      ${diagFooterHtml(snap, noticeLines)}
    </div>`
  )
  if (resolvePanelLocale(snap.language) === 'en') {
    translatePanelDomToEnglish(panelState.root)
  }
  bindBotsGridHover()
  if (panelState.selectedItem !== null || panelState.selectedDoneItem !== null) renderDrawer()
}

/** Card de onboarding exibido quando 0 bots são descobertos no ambiente local. */
export function emptyOnboardingCard(snap: TelemetrySnapshot): string {
  const str = panelStrings(snap)
  const paired = snap.pairedServers ?? []
  const pairedButtons = paired
    .map((server) => {
      const busy = panelState.activatingPairedServer === server.selector
      return `<button type="button" class="mini-btn onboarding-paired-btn" data-activate-paired="${esc(server.selector)}" data-paired-name="${esc(server.name)}" ${busy ? 'disabled' : ''}>🌐 ${esc(str.emptyStep2Activate(server.name))}</button>`
    })
    .join('')
  const step2Body =
    paired.length > 0
      ? `<p class="onboarding-desc">${esc(str.emptyStep2DescPaired)}</p><div class="onboarding-actions">${pairedButtons}<button type="button" class="mini-btn" data-refresh="1">↻ ${esc(str.emptyStep2Reload)}</button></div>`
      : `<p class="onboarding-desc">${esc(str.emptyStep2DescReload)}</p><div class="onboarding-actions"><button type="button" class="mini-btn" data-refresh="1">↻ ${esc(str.emptyStep2Reload)}</button></div>`

  return `
    <div class="panel-box onboarding-card" data-dom-key="onboarding" data-empty-onboarding="1" role="region" aria-label="${esc(str.emptyTitle)}">
      <div class="onboarding-head">
        <h2 class="onboarding-title">${esc(str.emptyTitle)}</h2>
        <p class="onboarding-sub">${esc(str.emptySubtitle)}</p>
      </div>
      <div class="onboarding-grid">
        <div class="onboarding-step">
          <div class="onboarding-step-title">${esc(str.emptyStep1Title)}</div>
          <p class="onboarding-desc">${esc(str.emptyStep1Desc)}</p>
          <code class="onboarding-cmd" title="${esc(STARTER_TEAM_LEAD_COMMAND)}">${esc(STARTER_TEAM_LEAD_COMMAND)}</code>
          <div class="onboarding-actions">
            <button type="button" class="mini-btn onboarding-primary" data-copy-command="${esc(STARTER_TEAM_LEAD_COMMAND)}">⎘ ${esc(str.emptyStep1Copy)}</button>
          </div>
        </div>
        <div class="onboarding-step">
          <div class="onboarding-step-title">${esc(str.emptyStep2Title)}</div>
          ${step2Body}
        </div>
      </div>
    </div>`
}
