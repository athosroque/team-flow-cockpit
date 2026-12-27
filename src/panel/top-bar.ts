import { HOST_FILTER_ALL, applyBotOrder, buildHostFilterOptions, countBotStateFilters } from '../data/bot-view'
import { renderDiagnosticsPopoverHtml } from '../data/diagnostics-export'
import { getPanelStrings, translatePanelDomToEnglish, type PanelStrings } from '../data/i18n'
import { combineSeverityClass, cpuSeverityClass, formatBrasiliaClock, formatBrasiliaDateTime, formatBrasiliaHourMinute, formatCpuPercent, formatLoadAverage, formatRelativeAgoMinute, formatSystemBytes, formatSystemPercent, formatUtcTimesToBrasilia, memorySeverityClass, normalizeStatusKey, resolveThresholds } from '../data/view-helpers'
import type { TelemetrySnapshot } from '../types'
import { legendPopoverHtml } from './bot-card'
import { activePanelLocale, avatarHtml, botMatchesErrorQuickFilter, botsInScope, engineIconTag, esc, esteiraActiveCount, isHostChipActive, itemOpenKey, needsYouGlyphHtml, ownerDisplayName, panelStrings, relativeNow, statusPill } from './shared'
import { panelState, resolveEsteiraOpen } from './state'
import { relativeAgo } from './time-format'

export function alertsSnoozeControlHtml(snap: TelemetrySnapshot, str: PanelStrings): string {
  const alertsState = snap.alertsState
  if (!alertsState || (!alertsState.failureOptIn && !alertsState.staleOptIn)) return ''
  const snoozed =
    alertsState.snoozedUntilMs != null && alertsState.snoozedUntilMs > Date.now()
  if (snoozed) {
    return `<div class="tac-group tac-group-alerts" role="group" aria-label="${esc(str.alertsSnooze30m)}"><button type="button" class="fbtn subtle alerts-snooze is-snoozed" data-alerts-snooze="0" data-snoozed-until="${alertsState.snoozedUntilMs}" title="${esc(str.alertsResume)}">${esc(str.alertsResume)}</button></div>`
  }
  return `<div class="tac-group tac-group-alerts" role="group" aria-label="${esc(str.alertsSnooze30m)}"><button type="button" class="fbtn subtle alerts-snooze" data-alerts-snooze="30" title="${esc(str.alertsSnooze30m)}">${esc(str.alertsSnooze30m)}</button></div>`
}

export function systemMetricsTitle(snap: TelemetrySnapshot): string {
  const metrics = snap.systemMetrics
  if (!metrics) return 'Sistema — aguardando primeira leitura'
  const { host, worker, atMs } = metrics
  return [
    `Host local: RAM ${formatSystemBytes(host.usedMemBytes)} / ${formatSystemBytes(host.totalMemBytes)} (${formatSystemPercent(host.memoryUsagePercent)})`,
    `CPU host: ${formatSystemPercent(host.cpuPercent)} (${host.cpuCount} núcleos)`,
    `Worker Orca: RSS ${formatSystemBytes(worker.rssBytes)} · CPU ${formatSystemPercent(worker.cpuPercent)}`,
    `Leitura: ${formatBrasiliaClock(atMs)}`
  ].join(' · ')
}

export function sysChipMetricSpans(
  ramPct: string,
  cpuPct: string,
  ramTone: string,
  cpuTone: string,
  labeled: boolean
): string {
  const ramText = labeled ? `RAM ${esc(ramPct)}` : esc(ramPct)
  const cpuText = labeled ? `CPU ${esc(cpuPct)}` : esc(cpuPct)
  return `<span class="sys-chip-metric${ramTone ? ` ${ramTone}` : ''}">${ramText}</span> · <span class="sys-chip-metric${cpuTone ? ` ${cpuTone}` : ''}">${cpuText}</span>`
}

export function sysChip(snap: TelemetrySnapshot): string {
  const thresholds = resolveThresholds(snap.thresholds)
  const metrics = snap.systemMetrics
  const hasHost = Boolean(metrics && metrics.host.totalMemBytes > 0)
  const ramTone = hasHost
    ? memorySeverityClass(metrics?.host.memoryUsagePercent, thresholds)
    : ''
  const cpuTone = hasHost ? cpuSeverityClass(metrics?.host.cpuPercent) : ''
  const tone = combineSeverityClass(ramTone, cpuTone)
  const toneClass = tone ? ` ${tone}` : ''
  const ramPct = formatSystemPercent(metrics?.host.memoryUsagePercent)
  const cpuPct = formatSystemPercent(metrics?.host.cpuPercent)
  const full = hasHost
    ? sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, true)
    : 'Sys'
  const compact = hasHost
    ? sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, false)
    : 'Sys'
  return `<button class="fbtn sys-chip pa-hud-metrics mono${panelState.sysPopoverOpen ? ' is-open' : ''}${toneClass}" data-toggle-sys="1" aria-expanded="${panelState.sysPopoverOpen ? 'true' : 'false'}" aria-controls="tac-sys-popover" title="${esc(systemMetricsTitle(snap))}"><span class="sys-chip-full">${full}</span><span class="sys-chip-short">${compact}</span></button>`
}

export function sysMeasureResultHtml(snap: TelemetrySnapshot): string {
  if (!panelState.sysMeasureResult) return ''
  const thresholds = resolveThresholds(snap.thresholds)
  const result = panelState.sysMeasureResult
  const now = relativeNow()
  const measuredAgo = formatRelativeAgoMinute(result.measuredAtMs, now)
  const measuredClock = formatBrasiliaHourMinute(result.measuredAtMs)
  const measuredTitle = `${measuredAgo} · ${formatBrasiliaDateTime(result.measuredAtMs)}`
  const localValue = result.local.ok
    ? `RAM ${formatSystemBytes(result.local.totalMemoryBytes)} · CPU ${formatCpuPercent(result.local.totalCpu)}`
    : result.local.error ?? 'Orca local indisponível'
  const remoteHost = result.remote.host
  const remoteTone = memorySeverityClass(remoteHost?.memoryUsagePercent, thresholds)
  const remotePct =
    remoteHost && remoteHost.totalMemoryBytes != null
      ? `<span class="sys-pct${remoteTone ? ` ${remoteTone}` : ''}">${esc(formatSystemPercent(remoteHost.memoryUsagePercent))}</span>`
      : ''
  const remoteRam =
    remoteHost && remoteHost.totalMemoryBytes != null
      ? `${esc(formatSystemBytes(remoteHost.usedMemoryBytes))} / ${esc(formatSystemBytes(remoteHost.totalMemoryBytes))} (${remotePct})`
      : esc(formatSystemBytes(result.remote.totalMemoryBytes))
  const remoteName = snap.remoteLabel?.trim() || result.remoteEnvironment || 'Remoto'
  const remoteValue = result.remote.ok
    ? `RAM ${remoteRam} · load 1m ${esc(formatLoadAverage(remoteHost?.loadAverage1m))}`
    : esc(result.remote.error ?? `${remoteName} indisponível`)
  const remoteRow = result.remoteEnvironment
    ? `<div class="sys-meter sys-result-line${result.remote.ok ? '' : ' is-offline'}" data-sys-remote="1"><span class="sys-meter-label">${esc(remoteName)}</span><span class="sys-meter-value">${remoteValue}</span></div>`
    : ''
  return `<div class="sys-result" data-sys-result="1">
      <div class="sys-result-head">
        <span class="sys-result-title">Medição sob demanda</span>
        <span class="sys-result-when" data-sys-measure-at="${result.measuredAtMs}" data-sys-measure-brt="${esc(result.measuredAtBrt)}" title="${esc(measuredTitle)}"><span data-relative-at="${result.measuredAtMs}" data-relative-kind="measure">${esc(measuredAgo)}</span> <span class="sys-result-at">(${esc(measuredClock)})</span></span>
      </div>
      <div class="sys-meter sys-result-line${result.local.ok ? '' : ' is-offline'}" data-sys-local="1"><span class="sys-meter-label">Orca local</span><span class="sys-meter-value">${esc(localValue)}</span></div>
      ${remoteRow}
    </div>`
}

export function sysPopoverHtml(snap: TelemetrySnapshot): string {
  const thresholds = resolveThresholds(snap.thresholds)
  const metrics = snap.systemMetrics
  const lastReading = metrics ? formatBrasiliaClock(metrics.atMs) : '—'
  const pluginLine = metrics
    ? esc(`RSS ${formatSystemBytes(metrics.worker.rssBytes)} · CPU ${formatSystemPercent(metrics.worker.cpuPercent)}`)
    : 'Sem leitura ainda'
  const hostRamTone = metrics
    ? memorySeverityClass(metrics.host.memoryUsagePercent, thresholds)
    : ''
  const hostCpuTone = metrics ? cpuSeverityClass(metrics.host.cpuPercent) : ''
  const hostLine = metrics
    ? `RAM ${esc(formatSystemBytes(metrics.host.usedMemBytes))} / ${esc(formatSystemBytes(metrics.host.totalMemBytes))} (<span class="sys-pct${hostRamTone ? ` ${hostRamTone}` : ''}">${esc(formatSystemPercent(metrics.host.memoryUsagePercent))}</span>) · CPU <span class="sys-pct${hostCpuTone ? ` ${hostCpuTone}` : ''}">${esc(formatSystemPercent(metrics.host.cpuPercent))}</span> (${esc(String(metrics.host.cpuCount))} núcleos)`
    : 'Sem leitura ainda'
  const remoteName = snap.remoteLabel?.trim() ?? ''
  const measureLabel = remoteName ? `Medir Orca & ${remoteName}` : 'Medir Orca'
  const measureHint = panelState.sysMeasuring
    ? remoteName
      ? `Consultando Orca local e ${remoteName}…`
      : 'Consultando Orca local…'
    : remoteName
      ? 'Sob demanda, fora do polling'
      : 'Sem ambiente remoto configurado — somente host local'
  return `
    <div class="sys-popover" id="tac-sys-popover" data-sys-popover="1" role="region" aria-label="Sistema: plugin e host">
      <div class="sys-popover-head">
        <span class="sys-popover-title">Plugin + Host local</span>
        <span class="sys-popover-at">Última leitura ${esc(lastReading)}</span>
      </div>
      <div class="sys-meter"><span class="sys-meter-label">Plugin</span><span class="sys-meter-value">${pluginLine}</span></div>
      <div class="sys-meter"><span class="sys-meter-label">Host local</span><span class="sys-meter-value">${hostLine}</span></div>
      <div class="sys-measure-row">
        <button class="fbtn sys-measure" data-measure-mem="1" ${panelState.sysMeasuring ? 'disabled' : ''}>${panelState.sysMeasuring ? 'Medindo…' : esc(measureLabel)}</button>
        <span class="sys-measure-hint">${esc(measureHint)}</span>
      </div>
      ${sysMeasureResultHtml(snap)}
    </div>`
}

export function topBarNeedsCount(snap: TelemetrySnapshot): number {
  const orderedBots = applyBotOrder(snap.bots, panelState.customBotOrder)
  const scopedBotIds = new Set(botsInScope(orderedBots).map((bot) => bot.id))
  return snap.items.filter(
    (item) =>
      scopedBotIds.has(item.ownerBotId) && normalizeStatusKey(item.status) === 'needs-you'
  ).length
}

/** Pílula `? N Você` em âmbar somente quando há pendência; em 0 mantém o neutro `0 Você`. */
export function needsChipContentHtml(count: number): string {
  return count > 0 ? `${needsYouGlyphHtml()} ${count} Você` : `${count} Você`
}

export function needsChipTitle(snap: TelemetrySnapshot): string {
  return `Itens que dependem de ${ownerDisplayName(snap)} · clique para filtrar/focar Needs you`
}

export function topBarHasActiveFilters(): boolean {
  return (
    panelState.engineFilter !== 'all' ||
    panelState.quickFilter !== 'all' ||
    panelState.botStateFilter !== 'all' ||
    panelState.hostFilter !== HOST_FILTER_ALL ||
    panelState.selectedBotId !== null
  )
}

export function headerNeedsButtonHtml(snap: TelemetrySnapshot, count: number): string {
  const active = panelState.quickFilter === 'needs' ? ' active' : ''
  const title = needsChipTitle(snap)
  return `<button type="button" class="pa-seg tac-chip needs top-header-needs has-count${active}" data-quick="needs" data-dom-key="header-needs" data-header-needs="1" data-needs-count="${count}" title="${esc(title)}" aria-label="${esc(title)}">${needsChipContentHtml(count)}</button>`
}

export function syncTopBarNeedsChipDom(snap: TelemetrySnapshot): void {
  const root = panelState.root
  const count = topBarNeedsCount(snap)
  const buttons: HTMLElement[] = []
  if (typeof root.querySelectorAll === 'function') {
    for (const node of root.querySelectorAll<HTMLElement>('[data-quick="needs"]')) {
      if (node) buttons.push(node)
    }
  }
  if (buttons.length === 0 && typeof root.querySelector === 'function') {
    const single = root.querySelector<HTMLElement>('[data-quick="needs"]')
    if (single) buttons.push(single)
  }
  for (const button of buttons) {
    const isHeader =
      typeof button.hasAttribute === 'function' && button.hasAttribute('data-header-needs')
    const base = isHeader ? 'pa-seg tac-chip needs top-header-needs' : 'pa-seg tac-chip needs'
    const cls = `${base}${count > 0 ? ' has-count' : ' is-zero'}${panelState.quickFilter === 'needs' ? ' active' : ''}`
    if (button.className !== cls) button.className = cls
    const html = needsChipContentHtml(count)
    if (button.innerHTML !== html) button.innerHTML = html
    const title = needsChipTitle(snap)
    if (button.title !== title) button.title = title
    if (typeof button.setAttribute === 'function') {
      button.setAttribute('data-needs-count', String(count))
      if (isHeader && typeof button.getAttribute === 'function' && button.getAttribute('aria-label') !== title) {
        button.setAttribute('aria-label', title)
      }
    }
    if (
      activePanelLocale(snap) === 'en' &&
      typeof (button as { querySelectorAll?: unknown }).querySelectorAll === 'function'
    ) {
      translatePanelDomToEnglish(button)
    }
  }
  if (typeof root.querySelector !== 'function') return
  const slot = root.querySelector<HTMLElement>('[data-header-needs-slot]')
  if (!slot) return
  const existing =
    typeof slot.querySelector === 'function'
      ? slot.querySelector<HTMLElement>('[data-header-needs="1"]')
      : null
  if (count >= 1 && !existing) {
    if (typeof slot.innerHTML === 'string') {
      slot.innerHTML = headerNeedsButtonHtml(snap, count)
      if (
        activePanelLocale(snap) === 'en' &&
        typeof (slot as { querySelectorAll?: unknown }).querySelectorAll === 'function'
      ) {
        translatePanelDomToEnglish(slot)
      }
    }
  } else if (count < 1 && existing) {
    if (typeof existing.remove === 'function') existing.remove()
    else if (typeof slot.innerHTML === 'string') slot.innerHTML = ''
  }
}

export function topBar(snap: TelemetrySnapshot): string {
  const str = panelStrings(snap)
  const orderedBots = applyBotOrder(snap.bots, panelState.customBotOrder)
  const scopedBots = botsInScope(orderedBots)
  const total = scopedBots.length
  const counts = countBotStateFilters(scopedBots, snap.items)
  const blockedCount = scopedBots.filter((bot) => botMatchesErrorQuickFilter(bot)).length
  const scopedBotIds = new Set(scopedBots.map((bot) => bot.id))
  const scopedItems = snap.items.filter((item) => scopedBotIds.has(item.ownerBotId))
  const needsCount = topBarNeedsCount(snap)
  const waitingCount = scopedItems.filter((item) => item.status === 'waiting').length
  const globalHostOptions = buildHostFilterOptions(orderedBots, orderedBots)
  const localCount = globalHostOptions.localCount
  const sshCount = globalHostOptions.sshCount
  const stateAllActive =
    panelState.botStateFilter === 'all' &&
    panelState.selectedBotId === null &&
    panelState.quickFilter === 'all' &&
    panelState.engineFilter === 'all' &&
    panelState.hostFilter === HOST_FILTER_ALL
  const updatedAgo = snap.generatedAtMs ? relativeAgo(snap.generatedAtMs, relativeNow(snap)) : ''
  const liveTitle = `Tempo real · atualizado ${updatedAgo || 'agora'}`
  const filtersOpen = panelState.filtersDrawerOpen
  const filtersActiveCollapsed = topBarHasActiveFilters() && !filtersOpen
  const filtersTitle = filtersOpen
    ? str.filtersDrawerTitleOpen
    : filtersActiveCollapsed
      ? str.filtersDrawerTitleActive
      : str.filtersDrawerTitleClosed
  const activeCount = esteiraActiveCount(snap)
  const esteiraOpen = resolveEsteiraOpen(activeCount, panelState.esteiraVisibility)
  const esteiraCountLabel = str.esteiraDrawerCount(activeCount)
  const esteiraTitle = `${esteiraOpen ? str.esteiraDrawerTitleOpen : str.esteiraDrawerTitleClosed} · ${esteiraCountLabel}`
  const filtersDrawerButton = `<button type="button" class="top-drawer-btn top-drawer-filters${filtersOpen ? ' is-open' : ''}${filtersActiveCollapsed ? ' has-active-filters' : ''}" data-dom-key="toggle-filters" data-toggle-filters="1" aria-expanded="${filtersOpen ? 'true' : 'false'}" aria-controls="tac-filters"${filtersActiveCollapsed ? ' data-filters-active="1"' : ''} title="${esc(filtersTitle)}" aria-label="${esc(filtersTitle)}"><span class="top-drawer-label">${esc(str.filtersDrawerLabel)}</span>${filtersActiveCollapsed ? '<span class="top-drawer-dot" data-filters-active-dot="1" aria-hidden="true"></span>' : ''}<span class="top-drawer-arrow" aria-hidden="true">${filtersOpen ? '▾' : '▸'}</span></button>`
  const esteiraDrawerButton = `<button type="button" class="top-drawer-btn top-drawer-esteira${esteiraOpen ? ' is-open' : ''}${activeCount > 0 ? ' has-active' : ' is-zero'}" data-dom-key="toggle-esteira" data-toggle-esteira="1" aria-expanded="${esteiraOpen ? 'true' : 'false'}" aria-controls="tac-esteira" title="${esc(esteiraTitle)}" aria-label="${esc(esteiraTitle)}"><span class="top-drawer-label">${esc(str.esteiraDrawerLabel)}</span><span class="top-drawer-cnt ${activeCount > 0 ? 'has-active' : 'is-zero'}" data-esteira-count="${activeCount}">${esc(String(activeCount))}</span><span class="top-drawer-arrow" aria-hidden="true">${esteiraOpen ? '▾' : '▸'}</span></button>`
  const headerNeedsHtml = needsCount >= 1 ? headerNeedsButtonHtml(snap, needsCount) : ''
  const chip = (
    key: 'needs' | 'working' | 'waiting' | 'local' | 'ssh',
    cls: string,
    count: number,
    text: string,
    title: string,
    extraAttrs = ''
  ): string => {
    const isHost = key === 'local' || key === 'ssh'
    const stateClass = isHost
      ? `${count === 0 ? ' is-zero' : ''}`
      : `${count > 0 ? ' has-count' : ' is-zero'}`
    const base = isHost ? 'pa-hud-chip tac-chip mono' : 'pa-seg tac-chip'
    const localClass = key === 'local' ? ' blue' : ''
    if (isHost) {
      const active = isHostChipActive(key)
      return `<button type="button" class="${base} ${cls}${localClass}${stateClass}${active ? ' active' : ''}" data-host-chip="${key}" aria-pressed="${active ? 'true' : 'false'}" title="${esc(title)}">${text}</button>`
    }
    return `<button type="button" class="${base} ${cls}${localClass}${stateClass} ${panelState.quickFilter === key ? 'active' : ''}" data-quick="${key}"${extraAttrs} title="${esc(title)}">${text}</button>`
  }
  return `
    <div class="tac-bar pa-top-wrap">
      <div class="tac-row tac-row-1 pa-top">
        <div class="pa-top-left">
          <div class="tac-brand pa-brand" title="${esc(liveTitle)}">
            <span class="live-dot pa-live-dot"></span>
            <span class="tac-title">Team Flow</span>
          </div>
          <div class="pa-top-drawers" role="group" aria-label="${esc(str.drawersGroupLabel)}">
            ${filtersDrawerButton}
            ${esteiraDrawerButton}
            <span class="top-header-needs-slot" data-header-needs-slot="1">${headerNeedsHtml}</span>
          </div>
        </div>
        <div class="pa-hud tac-actions">
          <div class="pa-hud-group tac-chip-group tac-chip-group-host" role="group" aria-label="Host">
            ${chip('local', 'host-local', localCount, `Local ${localCount}`, 'Bots no runtime local (contagem global do snapshot)')}
            ${chip('ssh', 'host-ssh', sshCount, `SSH ${sshCount}`, 'Bots em host remoto pareado via SSH (contagem global do snapshot)')}
          </div>
          <span class="pa-hud-sep" aria-hidden="true">|</span>
          ${sysChip(snap)}
          ${alertsSnoozeControlHtml(snap, str)}
        </div>
      </div>
      ${panelState.sysPopoverOpen ? sysPopoverHtml(snap) : ''}
      ${filtersOpen ? `<div class="tac-row tac-row-2 open pa-filterbar" id="tac-filters" data-dom-key="top-filters">
        <div class="pa-segs pa-segs-queue tac-chip-group tac-chip-group-status" role="group" aria-label="Resumo do fluxo; clique para filtrar">
          ${chip('needs', 'needs', needsCount, needsChipContentHtml(needsCount), needsChipTitle(snap), ` data-needs-count="${needsCount}"`)}
          ${chip('working', 'work', counts.working, `${counts.working} Ativo`, 'Bots trabalhando agora (mesmo escopo dos filtros)')}
          ${chip('waiting', 'wait', waitingCount, `${waitingCount} Espera`, 'Itens aguardando externo (PR/CI)')}
        </div>
        <span class="pa-filter-sep" aria-hidden="true">|</span>
        <div class="pa-segs pa-segs-state tac-group" role="group" aria-label="Filtros de estado">
          <button type="button" class="fbtn pa-seg tac-chip${stateAllActive ? ' active' : ''}" data-clear-state="1" title="Mostrar todos os bots (${total}) e limpar filtros de estado, motor e seleção">Todos (${total})</button>
          <button type="button" class="fbtn pa-seg tac-chip${panelState.botStateFilter === 'working' ? ' active' : ''}" data-bot-filter="working" title="Bots trabalhando agora (${counts.working}) · clique para filtrar">Ativos (${counts.working})</button>
          <button type="button" class="fbtn pa-seg tac-chip${panelState.botStateFilter === 'waiting-review' ? ' active' : ''}" data-bot-filter="waiting-review" title="Bots aguardando revisão (${counts['waiting-review']}) · clique para filtrar">Revisão (${counts['waiting-review']})</button>
          <button type="button" class="fbtn pa-seg tac-chip${panelState.botStateFilter === 'non-idle' ? ' active' : ''}" data-bot-filter="non-idle" title="Bots não ociosos, com fila ou próximo passo (${counts['non-idle']}) · clique para filtrar">Não ociosos (${counts['non-idle']})</button>
          <button type="button" class="fbtn pa-seg tac-chip${panelState.quickFilter === 'error' ? ' active' : ''}" data-quick="error" title="Bots bloqueados ou com erro, permissão ou sem crédito (${blockedCount}) · clique para filtrar">Bloq. (${blockedCount})</button>
        </div>
        <span class="pa-filter-sep" aria-hidden="true">|</span>
        <div class="pa-segs pa-segs-engine tac-group" role="group" aria-label="Filtros de motor">
          <button type="button" class="fbtn pa-seg tac-chip eng-ag${panelState.engineFilter === 'antigravity' ? ' active' : ''}" data-filter="antigravity" title="Filtrar pelo motor Antigravity">${engineIconTag('antigravity')}Antigravity</button>
          <button type="button" class="fbtn pa-seg tac-chip eng-oc${panelState.engineFilter === 'opencode' ? ' active' : ''}" data-filter="opencode" title="Filtrar pelo motor OpenCode Go">${engineIconTag('opencode')}OpenCode Go</button>
        </div>
      </div>` : ''}
    </div>`
}

/** Banner global do filtro por bot: deixa claro que os demais itens estão ocultos. */
export function botFilterBanner(snap: TelemetrySnapshot): string {
  if (!panelState.selectedBotId) return ''
  const bot = snap.bots.find((candidate) => candidate.id === panelState.selectedBotId)
  if (!bot) return ''
  return `
    <div class="bot-filter-banner" data-dom-key="bot-filter-banner" role="status">
      <span class="dot" style="background:${esc(bot.accentHex)}" title="Cor de destaque do bot"></span>
      <span>Filtrando por <strong>${esc(bot.name)}</strong></span>
      <button class="mini-btn" data-clear-bot="1">Limpar filtro</button>
    </div>`
}

export function diagFooterHtml(snap: TelemetrySnapshot, noticeLines: string[]): string {
  const activeLocale = activePanelLocale(snap)
  const str = getPanelStrings(activeLocale)
  const noticeText = noticeLines.join(' · ')
  const hasNotices = noticeLines.length > 0
  const label = hasNotices ? noticeText : str.diagBarLabel
  const title = hasNotices ? noticeText : str.diagBarTitle
  return `<div class="diag-footer" data-dom-key="diag-footer">
      <div class="footer-bar" data-dom-key="footer-bar">
        <button type="button" class="footer-btn legend-toggle${panelState.legendPopoverOpen ? ' active' : ''}" data-toggle-legend="1" data-dom-key="legend-toggle" aria-expanded="${panelState.legendPopoverOpen ? 'true' : 'false'}" aria-controls="tac-legend-popover" title="Abrir legenda e filtros rápidos">? Legenda</button>
        <span class="footer-sep" aria-hidden="true">·</span>
        <div class="diag-area" data-dom-key="diag-area">
          <button type="button" class="footer-btn diag${panelState.diagPopoverOpen ? ' active' : ''}" data-toggle-diag="1" data-dom-key="diag-toggle" role="button" aria-expanded="${panelState.diagPopoverOpen ? 'true' : 'false'}" title="${esc(title)}">${esc(label)}</button>
        </div>
      </div>
      ${panelState.legendPopoverOpen ? legendPopoverHtml(snap) : ''}
      ${panelState.diagPopoverOpen ? renderDiagnosticsPopoverHtml(snap, activeLocale) : ''}
    </div>`
}

export function humanGate(snap: TelemetrySnapshot): string {
  const needs = snap.items.filter((item) => item.status === 'needs-you')
  if (needs.length === 0) return ''
  const cards = needs
    .map((item) => {
      const bot = snap.bots.find((candidate) => candidate.id === item.ownerBotId)
      const accent = bot?.accentHex ?? 'var(--tf-needs)'
      const avatar = bot?.avatar ?? { kind: 'fallback', src: null }
      const openKey = itemOpenKey(item, snap)
      return `
        <div class="gate-card" data-dom-key="gate:${esc(openKey)}" data-open-item="${esc(openKey)}" role="button" tabindex="0">
          <div class="gate-top">
            <div class="gate-bot">
              ${avatarHtml(avatar, accent, item.ownerBotName, 'sm')}
              ${esc(item.ownerBotName)} · #${item.number}
            </div>
            ${statusPill(item.status)}
          </div>
          <div class="gate-title" title="${esc(item.title)}">${esc(item.title)}</div>
          <div class="gate-desc" title="${esc(formatUtcTimesToBrasilia(item.question ?? item.fullWaitText ?? item.waitText ?? 'Decisão humana necessária', item.updatedAtMs))}">${esc(formatUtcTimesToBrasilia(item.question ?? item.waitText ?? 'Decisão humana necessária', item.updatedAtMs))}</div>
          <div class="gate-next" title="${esc(formatUtcTimesToBrasilia(item.fullNextStepLabel ?? item.nextStepLabel, item.updatedAtMs))}">Próximo passo: ${esc(formatUtcTimesToBrasilia(item.nextStepLabel, item.updatedAtMs))}</div>
        </div>`
    })
    .join('')
  return `
    <div class="human-gate" data-dom-key="human-gate">
      <div class="section-head">
        <div class="section-title" style="color:var(--tf-needs)">● Pendências que dependem de ${esc(ownerDisplayName(snap))}</div>
        <span class="pill st-needs">Ação humana</span>
      </div>
      <div class="gate-list">${cards}</div>
    </div>`
}
