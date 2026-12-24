import fs from 'node:fs'
import path from 'node:path'
import { BATTERY_IDS, BATTERY_LABELS, formatBrtDateTime } from './ui-audit-checks.mjs'

export const MOSAIC_WIDTH = 1800
const MOSAIC_PADDING = 16
const MOSAIC_GAP = 8
const PANEL_CHROME = 16
const SCORECARD_MIN_WIDTH = 320

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function readPngDimensions(buffer) {
  if (!buffer || buffer.length < 24) return null
  const signature = buffer.subarray(0, 8).toString('hex')
  if (signature !== '89504e470d0a1a0a') return null
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

function formatBytes(bytes) {
  return `${Number(bytes ?? 0).toLocaleString('pt-BR')} B`
}

function panelHtml(scenario, index, image) {
  const status = scenario.ok ? 'PASS' : 'FAIL'
  const badgeClass = scenario.ok ? 'pass' : 'fail'
  const width = image.width || scenario.width
  const height = image.height || scenario.height
  const title = `#${index + 1} ${scenario.id} (${scenario.width}px)`
  const meta = `${scenario.theme} · ${scenario.lang} · ${width}×${height}`
  return `<section class="panel">
    <header class="panel-head">
      <div class="panel-title">
        <span class="panel-id">${escapeHtml(title)}</span>
        <span class="panel-sub">${escapeHtml(meta)}</span>
      </div>
      <span class="badge ${badgeClass}">${status}</span>
    </header>
    <div class="frame"><img src="${image.dataUrl}" width="${scenario.width}" height="${Math.round((scenario.width * height) / Math.max(1, width))}" alt="${escapeHtml(scenario.id)}"></div>
  </section>`
}

export function panelOuterWidth(width) {
  return width + PANEL_CHROME
}

export function planMosaicRows(scenarios, mosaicWidth = MOSAIC_WIDTH) {
  const usableWidth = mosaicWidth - MOSAIC_PADDING * 2
  const rows = []
  let current = []
  let used = 0
  scenarios.forEach((scenario, index) => {
    const outer = panelOuterWidth(scenario.width)
    const nextUsed = current.length === 0 ? outer : used + MOSAIC_GAP + outer
    if (current.length > 0 && nextUsed > usableWidth) {
      rows.push({ indices: current, used, scorecardWidth: null })
      current = [index]
      used = outer
    } else {
      current.push(index)
      used = nextUsed
    }
  })
  if (current.length > 0) rows.push({ indices: current, used, scorecardWidth: null })
  if (rows.length === 0) rows.push({ indices: [], used: 0, scorecardWidth: null })

  const last = rows[rows.length - 1]
  const remaining = usableWidth - last.used - (last.indices.length > 0 ? MOSAIC_GAP : 0)
  if (last.indices.length === 0 || remaining >= SCORECARD_MIN_WIDTH) {
    last.scorecardWidth = remaining
  } else {
    rows.push({ indices: [], used: 0, scorecardWidth: usableWidth })
  }
  return { usableWidth, rows }
}

export function scorecardHtml(report, batteries, width) {
  const scenarios = report.scenarios ?? []
  const warnings = report.warnings ?? []
  const batteriesHtml = BATTERY_IDS.map((batteryId) => {
    const entry = batteries[batteryId] ?? { ok: false, passed: 0, total: scenarios.length }
    return `<div class="score-row">
      <span class="score-label">${escapeHtml(BATTERY_LABELS[batteryId] ?? batteryId)}</span>
      <span class="score-detail">${entry.passed}/${entry.total}</span>
      <span class="badge small ${entry.ok ? 'pass' : 'fail'}">${entry.ok ? 'PASS' : 'FAIL'}</span>
    </div>`
  }).join('')
  const snapshotRows = scenarios
    .map(
      (scenario, index) =>
        `<div class="snap-row"><span>#${index + 1} ${escapeHtml(scenario.id)}</span><strong>${escapeHtml(formatBytes(scenario.snapshotBytes))}</strong></div>`
    )
    .join('')
  const warningRows =
    warnings.length > 0
      ? warnings
          .slice(0, 8)
          .map(
            (warning) =>
              `<div class="warn-row"><span>${escapeHtml(warning.scenarioId ?? '')}</span><code>${escapeHtml(warning.code ?? '')}</code></div>`
          )
          .join('')
      : '<div class="warn-row muted">Nenhum warning registrado</div>'
  const moreWarnings = warnings.length > 8 ? `<div class="warn-row muted">+${warnings.length - 8} warning(s)</div>` : ''
  const scorecardStyle = Number.isFinite(width) ? ` style="flex:0 0 ${width}px;width:${width}px"` : ''
  return `<aside class="scorecard"${scorecardStyle}>
    <div class="score-head">
      <h2>Scorecard</h2>
      <span class="badge ${report.ok ? 'pass' : 'fail'}">${report.ok ? 'PASS' : 'FAIL'}</span>
    </div>
    <div class="score-sub">${report.totals?.ok ?? 0}/${report.totals?.scenarios ?? scenarios.length} cenários · ${escapeHtml(String(report.durationMs ?? 0))} ms</div>
    <h3>4 Baterias</h3>
    <div class="score-list">${batteriesHtml}</div>
    <h3>Snapshots (bytes UTF-8)</h3>
    <div class="snap-list">${snapshotRows}</div>
    <h3>Warnings (${warnings.length})</h3>
    <div class="warn-list">${warningRows}${moreWarnings}</div>
  </aside>`
}

export function buildMosaicHtml({ report, screenshots, generatedAtMs = report.generatedAtMs ?? Date.now() }) {
  const scenarios = report.scenarios ?? []
  const batteries = report.batteries ?? {}
  const { rows } = planMosaicRows(scenarios)
  const rowsHtml = rows
    .map((row) => {
      const panels = row.indices
        .map((index) => panelHtml(scenarios[index], index, screenshots[scenarios[index].id]))
        .join('')
      const card = row.scorecardWidth !== null ? scorecardHtml(report, batteries, row.scorecardWidth) : ''
      return `<div class="row">${panels}${card}</div>`
    })
    .join('\n  ')
  const generatedBrt = formatBrtDateTime(generatedAtMs)
  const overall = report.ok ? 'PASS' : 'FAIL'
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Team Flow Cockpit — UI Audit Mosaic</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #0f172a; color: #e2e8f0; }
  body { font-family: "Segoe UI", system-ui, -apple-system, sans-serif; -webkit-font-smoothing: antialiased; }
  .mosaic { width: ${MOSAIC_WIDTH}px; padding: ${MOSAIC_PADDING}px; display: flex; flex-direction: column; gap: 16px; }
  .top { background: #f8fafc; color: #0f172a; border-radius: 12px; padding: 16px 22px; display: flex; align-items: center; justify-content: space-between; gap: 20px; }
  .top h1 { margin: 0 0 4px; font-size: 24px; letter-spacing: -0.01em; }
  .top .subtitle { margin: 0; font-size: 12px; color: #475569; }
  .top-right { display: flex; align-items: center; gap: 14px; text-align: right; }
  .top-stats { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: #334155; }
  .top-stats strong { font-size: 14px; color: #0f172a; }
  .badge { display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; color: #fff; font-weight: 800; font-size: 11px; letter-spacing: 0.04em; padding: 3px 10px; white-space: nowrap; }
  .badge.pass { background: #15803d; }
  .badge.fail { background: #b91c1c; }
  .badge.small { font-size: 9px; padding: 2px 7px; }
  .badge.big { font-size: 15px; padding: 7px 16px; }
  .row { display: flex; gap: 8px; align-items: flex-start; }
  .panel { flex: 0 0 auto; background: #111827; border: 1px solid #334155; border-radius: 10px; padding: 6px; }
  .panel-head { background: #f1f5f9; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px 8px; margin-bottom: 6px; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 40px; }
  .panel-title { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .panel-id { font-weight: 700; font-size: 11.5px; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .panel-sub { font-size: 9.5px; line-height: 1.2; color: #475569; white-space: nowrap; }
  .frame { line-height: 0; border-radius: 5px; overflow: hidden; border: 1px solid #1e293b; background: #0f1117; }
  .frame img { display: block; }
  .scorecard { flex: 1 1 auto; min-width: 0; align-self: stretch; background: #f8fafc; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px; }
  .score-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .score-head h2 { margin: 0; font-size: 20px; }
  .score-sub { margin-top: 3px; font-size: 11px; color: #475569; }
  .scorecard h3 { margin: 14px 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #475569; }
  .score-list, .snap-list, .warn-list { display: flex; flex-direction: column; gap: 4px; }
  .score-row { display: flex; align-items: center; gap: 8px; background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 5px 8px; font-size: 11.5px; }
  .score-label { flex: 1 1 auto; font-weight: 600; min-width: 0; }
  .score-detail { color: #475569; font-variant-numeric: tabular-nums; }
  .snap-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 10.5px; padding: 2px 0; border-bottom: 1px solid #e2e8f0; }
  .snap-row strong { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .warn-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 10px; color: #7c2d12; }
  .warn-row code { font-size: 9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .warn-row.muted { color: #64748b; }
</style>
</head>
<body>
<div class="mosaic">
  <header class="top">
    <div>
      <h1>Team Flow Cockpit — UI Audit Mosaic</h1>
      <p class="subtitle">Estágio 2/2 · 4 baterias automáticas · ${escapeHtml(String(scenarios.length))} cenários · snapshot &lt; 256 KiB</p>
    </div>
    <div class="top-right">
      <div class="top-stats">
        <strong>${escapeHtml(String(report.totals?.ok ?? 0))}/${escapeHtml(String(report.totals?.scenarios ?? scenarios.length))} cenários PASS</strong>
        <span>execução ${escapeHtml(String(report.durationMs ?? 0))} ms</span>
        <span>${escapeHtml(generatedBrt)}</span>
      </div>
      <span class="badge big ${report.ok ? 'pass' : 'fail'}">${overall}</span>
    </div>
  </header>
  ${rowsHtml}
</div>
</body>
</html>`
}

export async function renderMosaicPng({ browser, outDir, report, outPath, generatedAtMs = Date.now() }) {
  const screenshots = {}
  for (const scenario of report.scenarios ?? []) {
    const screenshotPath = path.resolve(outDir, scenario.screenshot)
    const buffer = fs.readFileSync(screenshotPath)
    const dims = readPngDimensions(buffer) ?? { width: scenario.width, height: scenario.height }
    screenshots[scenario.id] = {
      dataUrl: `data:image/png;base64,${buffer.toString('base64')}`,
      width: dims.width,
      height: dims.height
    }
  }
  const html = buildMosaicHtml({ report, screenshots, generatedAtMs })
  const context = await browser.newContext({
    viewport: { width: MOSAIC_WIDTH, height: 1200 },
    deviceScaleFactor: 1,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    colorScheme: 'dark',
    reducedMotion: 'reduce'
  })
  try {
    const page = await context.newPage()
    await page.setContent(html, { waitUntil: 'load', timeout: 20_000 })
    await page.evaluate(async () => {
      await document.fonts?.ready
      await Promise.all(
        Array.from(document.images).map((image) =>
          image.complete
            ? null
            : new Promise((resolve) => {
                image.onload = resolve
                image.onerror = resolve
              })
        )
      )
    })
    const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' })
    fs.writeFileSync(outPath, png)
    const dims = readPngDimensions(png) ?? { width: MOSAIC_WIDTH, height: 0 }
    return { path: outPath, bytes: png.length, width: dims.width, height: dims.height }
  } finally {
    await context.close().catch(() => undefined)
  }
}
