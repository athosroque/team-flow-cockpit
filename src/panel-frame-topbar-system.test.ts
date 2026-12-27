import { assert, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  combineSeverityClass,
  cpuSeverityClass,
  formatBrasiliaClock,
  formatBrasiliaFooterStamps,
  formatBrasiliaHourMinute,
  formatBrasiliaShortDateTime,
  formatCpuNumber,
  formatCpuPercent,
  formatLoadAverage,
  formatRelativeAgoMinute,
  formatSystemBytes,
  formatSystemPercent,
  hostDisplayOfBot,
  isRedundantWorkspaceBranch,
  memorySeverityClass,
  shortProviderModelLabel,
  titlesEquivalentForUi
} from './data/view-helpers'
import {
  doneHistoryItemToDrawerItem,
  filterDoneHistoryItems
} from './data/done-history'
import {
  buildPrCiContext,
  classifyItemPrCi,
  countPrCiFilters,
  matchesPrCiFilter,
  prChecksUrlFor
} from './data/pr-ci-filters'
import {
  getPanelStrings,
  translatePanelDomToEnglish,
  translateUiTextToEnglish
} from './data/i18n'
import { resolveBotVisualState } from './data/bot-view'
import { BOT_CARD_DRAG_SELECTOR, BOT_DRAG_GRIP_SELECTOR } from './data/bot-drag'
import { agentIconFor } from './data/agent-icons'
import type {
  BotNode,
  DoneHistoryItem,
  PrCiFilter,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerExecution
} from './types'
import { readPanelSource } from './panel-source-helper'
import { readPanelCss } from './panel-css-helper'

const frame = readPanelSource()
const css = readPanelCss()

test('Topo slim: HUD de host, micro-chip CPU/RAM e fila/Estado/Motor em 2 faixas', () => {
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  const row1Start = topBlock.indexOf('<div class="tac-row tac-row-1 pa-top">')
  const row2Start = topBlock.indexOf('<div class="tac-row tac-row-2 open pa-filterbar"')
  assert.ok(row1Start >= 0 && row2Start > row1Start)
  const row1 = topBlock.slice(row1Start, row2Start)
  const row2 = topBlock.slice(row2Start)
  assert.ok(row1.includes('class="pa-hud tac-actions"'))
  assert.ok(row1.includes('class="pa-hud-group tac-chip-group tac-chip-group-host"'))
  assert.ok(row1.includes("chip('local', 'host-local', localCount"))
  assert.ok(row1.includes("chip('ssh', 'host-ssh', sshCount"))
  assert.ok(row1.includes('${sysChip(snap)}'))
  assert.equal(row1.includes('data-refresh="1"'), false)
  assert.ok(row1.includes('${filtersDrawerButton}'))
  assert.ok(row1.includes('${esteiraDrawerButton}'))
  assert.ok(topBlock.includes('data-toggle-filters="1"'))
  assert.ok(topBlock.includes('data-toggle-esteira="1"'))
  assert.ok(row1.indexOf("chip('local'") < row1.indexOf('${sysChip(snap)}'))
  assert.ok(row1.indexOf('${sysChip(snap)}') < row1.indexOf('${alertsSnoozeControlHtml(snap, str)}'))
  assert.equal(row1.includes('data-home-bots'), false)

  assert.ok(row2.includes('class="pa-segs pa-segs-queue tac-chip-group tac-chip-group-status"'))
  assert.deepEqual(
    [...row2.matchAll(/chip\('([^']+)'/g)].map((match) => match[1]),
    ['needs', 'working', 'waiting']
  )
  assert.ok(row2.includes("chip('needs', 'needs', needsCount"))
  assert.ok(row2.includes("chip('working', 'work', counts.working"))
  assert.ok(row2.includes("chip('waiting', 'wait', waitingCount"))
  assert.ok(row2.includes('class="pa-segs pa-segs-state tac-group"'))
  assert.ok(row2.includes('class="pa-segs pa-segs-engine tac-group"'))
  assert.equal(row2.includes('data-toggle-sys'), false)
  assert.equal(row2.includes('sys-chip'), false)

  const chipBlock = frame.slice(frame.indexOf('function sysChip'), frame.indexOf('function sysMeasureResultHtml'))
  assert.ok(chipBlock.includes('class="fbtn sys-chip'))
  assert.ok(chipBlock.includes('data-toggle-sys="1"'))
  assert.ok(chipBlock.includes('aria-controls="tac-sys-popover"'))
  assert.ok(chipBlock.includes('formatSystemPercent(metrics?.host.memoryUsagePercent)'))
  assert.ok(chipBlock.includes(": 'Sys'"))
  assert.ok(chipBlock.includes('systemMetricsTitle(snap)'))
})

test('Micro-chip: popover fecha por padrão, alterna no clique e preserva aberto/resultado entre re-renders', () => {
  assert.equal((frame.match(/sysPopoverOpen: false/g) ?? []).length, 1)
  assert.equal((frame.match(/sysMeasureResult: null/g) ?? []).length, 1)
  assert.ok(frame.includes('sysPopoverOpen: boolean'))
  assert.ok(frame.includes('sysMeasureResult: MemoryDiagnosticsResult | null'))
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  assert.ok(topBlock.includes("${sysPopoverOpen ? sysPopoverHtml(snap) : ''}"))

  const popoverBlock = frame.slice(frame.indexOf('function sysPopoverHtml'), frame.indexOf('function topBar'))
  assert.ok(popoverBlock.includes('class="sys-popover"'))
  assert.ok(popoverBlock.includes('data-sys-popover="1"'))
  assert.ok(popoverBlock.includes('Plugin + Host local'))
  assert.ok(popoverBlock.includes('Host local'))
  assert.ok(popoverBlock.includes('formatBrasiliaClock(metrics.atMs)'))
  assert.ok(popoverBlock.includes('formatSystemBytes(metrics.worker.rssBytes)'))
  assert.ok(popoverBlock.includes('metrics.worker.cpuPercent'))
  assert.ok(popoverBlock.includes('metrics.host.cpuPercent'))
  assert.ok(popoverBlock.includes('metrics.host.memoryUsagePercent'))
  assert.ok(popoverBlock.includes('sysMeasureResultHtml(snap)'))

  const clickBlock = frame.slice(frame.indexOf("root.addEventListener('click'"))
  assert.ok(clickBlock.includes('[data-toggle-sys]'))
  assert.ok(clickBlock.includes('[data-measure-mem]'))
  assert.ok(clickBlock.includes('sysPopoverOpen = !sysPopoverOpen'))
  assert.ok(clickBlock.includes('render()'))
  const snapshotStart = frame.indexOf("orca.plugin.on('snapshot'")
  const snapshotHandler = frame.slice(snapshotStart, frame.indexOf('\n}\n', snapshotStart))
  assert.ok(snapshotHandler.includes('snapshot = payload'))
  assert.ok(snapshotHandler.includes('render()'))
  assert.equal(snapshotHandler.includes('sysPopoverOpen ='), false)
  assert.equal(snapshotHandler.includes('sysMeasureResult ='), false)
})

test('Medir Orca & Remote: dispara action:diagnostics-memory, mostra Medindo…/disabled e resultado com BRT', () => {
  const popoverBlock = frame.slice(frame.indexOf('function sysPopoverHtml'), frame.indexOf('function topBar'))
  assert.ok(popoverBlock.includes('data-measure-mem="1"'))
  assert.ok(popoverBlock.includes("'Medindo…'"))
  assert.ok(popoverBlock.includes('Medir Orca & ${remoteName}'))
  assert.ok(popoverBlock.includes("'Medir Orca'"))
  assert.ok(popoverBlock.includes('disabled'))

  const measureBlock = frame.slice(
    frame.indexOf('async function measureMemory'),
    frame.indexOf('async function manualRefresh')
  )
  assert.ok(measureBlock.includes("orca.plugin.request('action:diagnostics-memory')"))
  assert.ok(measureBlock.includes('sysMeasuring = true'))
  assert.ok(measureBlock.includes('sysMeasuring = false'))
  assert.ok(measureBlock.includes('sysMeasureResult = fallbackMeasureResult(error)'))
  assert.ok(frame.includes('function fallbackMeasureResult'))
  assert.ok(frame.includes("remote: emptyMemorySide(false, 'Ambiente remoto indisponível')"))

  const resultBlock = frame.slice(
    frame.indexOf('function sysMeasureResultHtml'),
    frame.indexOf('function sysPopoverHtml')
  )
  assert.ok(resultBlock.includes('sys-meter-label">Orca local<'))
  assert.ok(resultBlock.includes('<span class="sys-meter-label">${esc(remoteName)}</span>'))
  assert.ok(resultBlock.includes('sys-meter-value'))
  assert.ok(resultBlock.includes('load 1m'))
  assert.ok(resultBlock.includes('remoteName} indisponível'))
  assert.ok(resultBlock.includes('measuredAtBrt'))
  assert.ok(resultBlock.includes('data-sys-local="1"'))
  assert.ok(resultBlock.includes('data-sys-remote="1"'))
  assert.ok(resultBlock.includes('is-offline'))

  const protocol = readFileSync(resolve(import.meta.dirname, 'protocol.ts'), 'utf8')
  assert.ok(protocol.includes("'action:diagnostics-memory'"))
})

test('Micro-chip: title em BRT detalha RAM/CPU do host e RSS/CPU do worker', () => {
  const titleBlock = frame.slice(frame.indexOf('function systemMetricsTitle'), frame.indexOf('function sysChip'))
  assert.ok(titleBlock.includes('Host local: RAM'))
  assert.ok(titleBlock.includes('CPU host:'))
  assert.ok(titleBlock.includes('Worker Orca: RSS'))
  assert.ok(titleBlock.includes('formatBrasiliaClock(atMs)'))
  assert.ok(titleBlock.includes('formatSystemPercent(host.cpuPercent)'))
  assert.ok(titleBlock.includes('formatSystemBytes(worker.rssBytes)'))
  assert.ok(titleBlock.includes('formatSystemPercent(worker.cpuPercent)'))
  assert.ok(frame.includes('snap.systemMetrics'))
})

test('CSS do micro-chip/popover cobre popover contido em <=440px e compacta o label', () => {
  assert.match(css, /\.fbtn\.sys-chip\s*\{[^}]*color:\s*var\(--tf-muted\);/s)
  assert.match(css, /\.sys-chip-short\s*\{\s*display:\s*none;\s*\}/s)
  assert.match(
    css,
    /\.sys-popover\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow-wrap:\s*anywhere;/s
  )
  assert.match(
    css,
    /\.sys-result-line\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/s
  )
  for (const prefix of ['@container cockpit']) {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert.match(
      css,
      new RegExp(
        `${escaped}\\s*\\(max-width:\\s*440px\\)\\s*\\{[\\s\\S]*?\\.fbtn\\.sys-chip\\s*\\{[^}]*padding:\\s*3px 6px;[^}]*font-size:\\s*10px;`,
        's'
      )
    )
    assert.match(
      css,
      new RegExp(
        `${escaped}\\s*\\(max-width:\\s*440px\\)\\s*\\{[\\s\\S]*?\\.sys-chip-full\\s*\\{\\s*display:\\s*none;\\s*\\}[\\s\\S]*?\\.sys-chip-short\\s*\\{\\s*display:\\s*inline;`,
        's'
      )
    )
    assert.match(
      css,
      new RegExp(
        `${escaped}\\s*\\(max-width:\\s*440px\\)\\s*\\{[\\s\\S]*?\\.sys-popover\\s*\\{[^}]*padding:\\s*7px 8px;`,
        's'
      )
    )
  }
})

test('helpers BRT e formatação de sistema: relógio GMT-3, bytes e percentual', () => {
  assert.equal(formatBrasiliaClock(Date.UTC(2026, 11, 15, 14, 25, 10)), '11:25:10 BRT')
  assert.equal(formatBrasiliaClock(null), '—')
  assert.equal(formatSystemBytes(0), '0 B')
  assert.equal(formatSystemBytes(1024), '1 KB')
  assert.equal(formatSystemBytes(1536), '1,5 KB')
  assert.equal(formatSystemBytes(16 * 1024 ** 3), '16 GB')
  assert.equal(formatSystemBytes(null), '—')
  assert.equal(formatSystemPercent(52.5), '53%')
  assert.equal(formatSystemPercent(null), '—')
})

test('pt-BR com vírgula: GB, CPU % do Orca local e load sem mistura de ponto e vírgula', () => {
  const gib = 1024 ** 3
  assert.equal(formatSystemBytes(Math.round(15.4 * gib)), '15,4 GB')
  assert.equal(formatSystemBytes(Math.round(31.7 * gib)), '31,7 GB')
  assert.equal(formatSystemBytes(Math.round(2.4 * gib)), '2,4 GB')
  assert.equal(formatSystemBytes(Math.round(3.4 * gib)), '3,4 GB')
  assert.equal(formatSystemBytes(Math.round(8.8 * gib)), '8,8 GB')
  assert.equal(formatSystemBytes(1536), '1,5 KB')
  for (const value of [
    formatSystemBytes(Math.round(15.4 * gib)),
    formatSystemBytes(Math.round(3.4 * gib)),
    formatCpuPercent(3.41),
    formatLoadAverage(0.06)
  ]) {
    assert.equal(value.includes('.'), false)
  }
  assert.equal(formatCpuNumber(3.41), '3,4')
  assert.equal(formatCpuNumber(3), '3')
  assert.equal(formatCpuNumber(null), '—')
  assert.equal(formatCpuPercent(3.41), '3,4%')
  assert.equal(formatCpuPercent(3), '3%')
  assert.equal(formatCpuPercent(null), '—')
  assert.equal(formatLoadAverage(0.06), '0,06')
  assert.equal(formatLoadAverage(2.5), '2,50')
  assert.equal(formatLoadAverage(null), '—')

  const resultBlock = frame.slice(
    frame.indexOf('function sysMeasureResultHtml'),
    frame.indexOf('function sysPopoverHtml')
  )
  assert.ok(resultBlock.includes('CPU ${formatCpuPercent(result.local.totalCpu)}'))
  assert.ok(resultBlock.includes('formatLoadAverage(remoteHost?.loadAverage1m)'))
  assert.equal(resultBlock.includes('formatCpuNumber(result.local.totalCpu)$'), false)
  const titleBlock = frame.slice(frame.indexOf('function systemMetricsTitle'), frame.indexOf('function sysChip'))
  assert.ok(titleBlock.includes('formatSystemBytes(host.usedMemBytes)'))
  assert.ok(titleBlock.includes('formatSystemBytes(worker.rssBytes)'))
  assert.equal(/formatSystemBytes\([^)]*\)\s*\}?[^`\n]*GB/.test(titleBlock), false)
})

test('Medição sob demanda: horário único HH:MM BRT com relativo no cabeçalho e sem sufixo repetido nas linhas', () => {
  const resultBlock = frame.slice(
    frame.indexOf('function sysMeasureResultHtml'),
    frame.indexOf('function sysPopoverHtml')
  )
  assert.ok(resultBlock.includes('Medição sob demanda'))
  assert.ok(resultBlock.includes('formatBrasiliaHourMinute(result.measuredAtMs)'))
  assert.ok(resultBlock.includes('formatRelativeAgoMinute(result.measuredAtMs, now)'))
  assert.ok(resultBlock.includes('data-sys-measure-at="${result.measuredAtMs}"'))
  assert.ok(resultBlock.includes('data-relative-at="${result.measuredAtMs}"'))
  assert.ok(resultBlock.includes('data-relative-kind="measure"'))
  assert.equal(resultBlock.includes('result.local.collectedAtBrt'), false)
  assert.equal(resultBlock.includes('result.remote.collectedAtBrt'), false)
  assert.equal(/sys-result-at[^<]*\([^)]*:\d{2}:\d{2} BRT/.test(resultBlock), false)
  assert.equal(resultBlock.includes('measuredAtBrt'), true)
  const tickBlock = frame.slice(frame.indexOf('function refreshRelativeTimes'), frame.indexOf('function stopRelativeTicker'))
  assert.ok(tickBlock.includes("kind === 'measure'"))
  assert.ok(tickBlock.includes('formatRelativeAgoMinute(at, now)'))
  assert.ok(tickBlock.includes("[data-sys-measure-at]"))
  assert.ok(tickBlock.includes('.title ='))

  assert.equal(formatBrasiliaHourMinute(Date.UTC(2026, 11, 15, 15, 38, 0)), '12:38 BRT')
  assert.equal(formatBrasiliaHourMinute(null), '—')
  const base = Date.UTC(2026, 11, 15, 12, 38, 0)
  assert.equal(formatRelativeAgoMinute(base, base + 30_000), 'há <1m')
  assert.equal(formatRelativeAgoMinute(base, base + 120_000), 'há 2m')
  assert.equal(formatRelativeAgoMinute(base, base + 2 * 3_600_000), 'há 2h')
  assert.equal(formatRelativeAgoMinute(undefined, base), '')
})

test('Medição sob demanda: Orca local e Remote usam grade de 2 colunas .sys-meter preservando data-sys e is-offline', () => {
  const resultBlock = frame.slice(
    frame.indexOf('function sysMeasureResultHtml'),
    frame.indexOf('function sysPopoverHtml')
  )
  assert.ok(resultBlock.includes('class="sys-meter sys-result-line${result.local.ok ? \'\' : \' is-offline\'}" data-sys-local="1"'))
  assert.ok(resultBlock.includes('class="sys-meter sys-result-line${result.remote.ok ? \'\' : \' is-offline\'}" data-sys-remote="1"'))
  assert.ok(resultBlock.includes('<span class="sys-meter-label">Orca local</span>'))
  assert.ok(resultBlock.includes('<span class="sys-meter-label">${esc(remoteName)}</span>'))
  assert.equal(resultBlock.includes('Orca local: RAM'), false)
  assert.equal(resultBlock.includes('Remote: RAM'), false)
  const popoverBlock = frame.slice(frame.indexOf('function sysPopoverHtml'), frame.indexOf('function topBar'))
  assert.ok(popoverBlock.includes('class="sys-meter"'))
  assert.ok(popoverBlock.includes('<span class="sys-meter-label">Plugin</span>'))
  assert.ok(popoverBlock.includes('<span class="sys-meter-label">Host local</span>'))
  assert.ok(popoverBlock.includes('sys-meter-value'))
  assert.match(css, /\.sys-meter\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*78px minmax\(0,\s*1fr\);/s)
  assert.match(css, /\.sys-meter-label\s*\{[^}]*color:\s*var\(--tf-muted\);/s)
  assert.match(css, /\.sys-meter-value\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/s)
  for (const prefix of ['@container cockpit']) {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert.match(
      css,
      new RegExp(
        `${escaped}\\s*\\(max-width:\\s*440px\\)\\s*\\{[\\s\\S]*?\\.sys-meter\\s*\\{\\s*grid-template-columns:\\s*1fr;\\s*gap:\\s*1px;\\s*\\}`,
        's'
      )
    )
  }
})

test('RAM semântica: faixas <75 neutro, 75–87 âmbar is-warn e >=88 vermelho is-danger no chip e no Remote', () => {
  assert.equal(memorySeverityClass(0), '')
  assert.equal(memorySeverityClass(74), '')
  assert.equal(memorySeverityClass(74.9), '')
  assert.equal(memorySeverityClass(75), 'is-warn')
  assert.equal(memorySeverityClass(78), 'is-warn')
  assert.equal(memorySeverityClass(87), 'is-warn')
  assert.equal(memorySeverityClass(88), 'is-danger')
  assert.equal(memorySeverityClass(100), 'is-danger')
  assert.equal(memorySeverityClass(null), '')
  assert.equal(memorySeverityClass(Number.NaN), '')

  const chipBlock = frame.slice(frame.indexOf('function sysChip'), frame.indexOf('function sysMeasureResultHtml'))
  assert.ok(chipBlock.includes('memorySeverityClass(metrics?.host.memoryUsagePercent, thresholds)'))
  assert.ok(chipBlock.includes('resolveThresholds(snap.thresholds)'))
  assert.ok(chipBlock.includes('toneClass'))
  assert.ok(chipBlock.includes('class="fbtn sys-chip pa-hud-metrics mono${sysPopoverOpen ? \' is-open\' : \'\'}${toneClass}"'))
  const resultBlock = frame.slice(
    frame.indexOf('function sysMeasureResultHtml'),
    frame.indexOf('function sysPopoverHtml')
  )
  assert.ok(resultBlock.includes('memorySeverityClass(remoteHost?.memoryUsagePercent, thresholds)'))
  assert.ok(resultBlock.includes('resolveThresholds(snap.thresholds)'))
  assert.ok(resultBlock.includes('class="sys-pct${remoteTone ? ` ${remoteTone}` : \'\'}"'))
  assert.ok(resultBlock.includes('formatSystemPercent(remoteHost.memoryUsagePercent)'))

  assert.match(css, /\.fbtn\.sys-chip\.is-warn\s*\{[^}]*color:\s*var\(--tf-needs-ink\);/s)
  assert.match(css, /\.fbtn\.sys-chip\.is-danger\s*\{[^}]*color:\s*var\(--tf-error-ink\);/s)
  assert.match(css, /\.sys-pct\.is-warn\s*\{[^}]*color:\s*var\(--tf-needs-ink\);/s)
  assert.match(css, /\.sys-pct\.is-danger\s*\{[^}]*color:\s*var\(--tf-error-ink\);/s)
})

test('CPU semântica: faixas <70 neutro, 70–87 laranja is-warn e >=88 vermelho is-danger no chip, popover e botão', () => {
  assert.equal(cpuSeverityClass(0), '')
  assert.equal(cpuSeverityClass(69.9), '')
  assert.equal(cpuSeverityClass(70), 'is-warn')
  assert.equal(cpuSeverityClass(75), 'is-warn')
  assert.equal(cpuSeverityClass(87.9), 'is-warn')
  assert.equal(cpuSeverityClass(88), 'is-danger')
  assert.equal(cpuSeverityClass(100), 'is-danger')
  assert.equal(cpuSeverityClass(null), '')
  assert.equal(cpuSeverityClass(undefined), '')
  assert.equal(cpuSeverityClass(Number.NaN), '')
  assert.equal(combineSeverityClass('', ''), '')
  assert.equal(combineSeverityClass('', 'is-warn'), 'is-warn')
  assert.equal(combineSeverityClass('is-warn', ''), 'is-warn')
  assert.equal(combineSeverityClass('is-warn', 'is-danger'), 'is-danger')
  assert.equal(combineSeverityClass('is-danger', 'is-warn'), 'is-danger')
  assert.equal(combineSeverityClass('', null, undefined), '')

  const helperStart = frame.indexOf('function sysChipMetricSpans')
  const helperBlock = frame.slice(
    helperStart,
    frame.indexOf('function sysChip(snap', helperStart)
  )
  assert.ok(helperBlock.includes('class="sys-chip-metric${ramTone ? ` ${ramTone}` : \'\'}"'))
  assert.ok(helperBlock.includes('class="sys-chip-metric${cpuTone ? ` ${cpuTone}` : \'\'}"'))
  assert.ok(helperBlock.includes('RAM ${esc(ramPct)}'))
  assert.ok(helperBlock.includes('CPU ${esc(cpuPct)}'))
  assert.ok(helperBlock.includes('${ramText}</span> · <span'))
  assert.ok(helperBlock.includes('${cpuText}</span>'))

  const chipBlock = frame.slice(
    frame.indexOf('function sysChip'),
    frame.indexOf('function sysMeasureResultHtml')
  )
  assert.ok(chipBlock.includes('memorySeverityClass(metrics?.host.memoryUsagePercent, thresholds)'))
  assert.ok(chipBlock.includes('cpuSeverityClass(metrics?.host.cpuPercent)'))
  assert.ok(chipBlock.includes('combineSeverityClass(ramTone, cpuTone)'))
  assert.ok(chipBlock.includes('formatSystemPercent(metrics?.host.cpuPercent)'))
  assert.ok(chipBlock.includes('sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, true)'))
  assert.ok(chipBlock.includes('sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, false)'))
  assert.ok(chipBlock.includes('class="fbtn sys-chip pa-hud-metrics mono${sysPopoverOpen ? \' is-open\' : \'\'}${toneClass}"'))
  assert.ok(chipBlock.includes(": 'Sys'"))

  const patchBlock = frame.slice(
    frame.indexOf('function patchTelemetryDom'),
    frame.indexOf('function render()')
  )
  assert.ok(patchBlock.includes('cpuSeverityClass(metrics?.host.cpuPercent)'))
  assert.ok(patchBlock.includes('combineSeverityClass(ramTone, cpuTone)'))
  assert.ok(patchBlock.includes('const full = chip.querySelector<HTMLElement>(\'.sys-chip-full\')'))
  assert.ok(patchBlock.includes('const short = chip.querySelector<HTMLElement>(\'.sys-chip-short\')'))
  assert.ok(patchBlock.includes('full.innerHTML = hasHost'))
  assert.ok(patchBlock.includes('short.innerHTML = hasHost'))
  assert.ok(patchBlock.includes('sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, true)'))
  assert.ok(patchBlock.includes('sysChipMetricSpans(ramPct, cpuPct, ramTone, cpuTone, false)'))

  const popoverBlock = frame.slice(
    frame.indexOf('function sysPopoverHtml'),
    frame.indexOf('function topBar')
  )
  assert.ok(popoverBlock.includes('memorySeverityClass(metrics.host.memoryUsagePercent, thresholds)'))
  assert.ok(popoverBlock.includes('cpuSeverityClass(metrics.host.cpuPercent)'))
  assert.ok(popoverBlock.includes('class="sys-pct${hostRamTone ? ` ${hostRamTone}` : \'\'}"'))
  assert.ok(popoverBlock.includes('class="sys-pct${hostCpuTone ? ` ${hostCpuTone}` : \'\'}"'))

  assert.match(css, /\.sys-chip-metric\.is-warn\s*\{\s*color:\s*var\(--tf-needs-ink\);\s*\}/s)
  assert.match(css, /\.sys-chip-metric\.is-danger\s*\{\s*color:\s*var\(--tf-error-ink\);\s*\}/s)
  assert.match(css, /\.fbtn\.sys-chip\.is-warn\s*\{[^}]*color:\s*var\(--tf-needs-ink\);/s)
  assert.match(css, /\.fbtn\.sys-chip\.is-danger\s*\{[^}]*color:\s*var\(--tf-error-ink\);/s)
})

test('Barra superior .pa-hud tac-actions mantém host, chip de sistema e alertas sem refresh, sem file input ou blueprint', () => {
  const html = readFileSync(resolve(import.meta.dirname, 'panel.html'), 'utf8')
  const topBlock = frame.slice(frame.indexOf('function topBar'), frame.indexOf('function botFilterBanner'))
  const actionsStart = topBlock.indexOf('<div class="pa-hud tac-actions">')
  assert.ok(actionsStart >= 0)
  const actionsEnd = topBlock.indexOf("${sysPopoverOpen ? sysPopoverHtml(snap) : ''}", actionsStart)
  assert.ok(actionsEnd > actionsStart)
  const actionsBlock = topBlock.slice(actionsStart, actionsEnd)
  assert.ok(actionsBlock.includes('class="pa-hud-group tac-chip-group tac-chip-group-host"'))
  assert.ok(actionsBlock.includes('${sysChip(snap)}'))
  assert.ok(actionsBlock.includes('${alertsSnoozeControlHtml(snap, str)}'))
  assert.equal(actionsBlock.includes('data-refresh="1"'), false)
  assert.equal(actionsBlock.includes('pa-refresh'), false)
  assert.equal(actionsBlock.includes('data-toggle-filters'), false)
  assert.equal(actionsBlock.includes('data-export-diag'), false)
  assert.equal(actionsBlock.includes('data-export-item'), false)
  assert.equal(actionsBlock.includes('bp-btn'), false)
  assert.equal(actionsBlock.includes('type="file"'), false)
  assert.equal(html.includes('<input'), false)
  assert.equal(css.includes('.bp-btn'), false)
  assert.equal(frame.includes('orca.files?.saveAs'), false)
  assert.equal(frame.includes('buildSanitizedDiagnosticsJson'), false)
  assert.equal(frame.includes('buildItemDossierMarkdown'), false)
  assert.equal(frame.includes('data-export-item'), false)
  assert.equal(frame.includes('Exportar MD'), false)
  assert.equal(frame.includes('exportItemDossier'), false)
})
