import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildBridgeScript } from './ui-audit-bridge.mjs'
import { resolveChromiumExecutable } from './ui-audit-chromium.mjs'
import { BATTERY_IDS, formatBrtDateTime, summarizeBatteries } from './ui-audit-checks.mjs'
import { loadUiAuditDeps } from './ui-audit-deps.mjs'
import { NARROW_WIDTH, SNAPSHOT_BYTE_LIMIT, WIDE_WIDTH, loadScenarios } from './ui-audit-fixtures.mjs'
import { renderMosaicPng } from './ui-audit-mosaic.mjs'
import { buildMarkdownReport } from './ui-audit-report.mjs'
import {
  DEFAULT_OUT_DIR,
  REPO_ROOT,
  compilePanelBundle,
  createAuditServer,
  parseArgs,
  printScenarioSummary,
  selectScenarios
} from './ui-audit/server.mjs'
import { runScenario } from './ui-audit/run-scenario.mjs'

export {
  compilePanelBundle,
  createAuditServer,
  parseArgs,
  selectScenarios
} from './ui-audit/server.mjs'

export async function runAudit(options = {}) {
  const startedAt = performance.now()
  const outDir = options.outDir ?? path.resolve(process.cwd(), DEFAULT_OUT_DIR)
  const repoRoot = options.repoRoot ?? REPO_ROOT
  const scenarios = options.scenarios ?? loadScenarios()
  const generateMosaic = options.mosaic !== false
  const deps = options.deps ?? (await loadUiAuditDeps({ repoRoot }))
  const bundle = await compilePanelBundle(repoRoot, deps)
  const bridgeScript = buildBridgeScript()
  const chromium = await resolveChromiumExecutable(process.env, { playwright: deps.playwright })
  const auditServer = await createAuditServer({ repoRoot, bundleCode: bundle.code, bridgeScript, scenarios })
  let browser = null
  const results = []
  let browserVersion = ''
  try {
    browser = await deps.playwright.chromium.launch({
      executablePath: chromium.path,
      headless: true,
      args: [
        '--disable-gpu',
        '--force-device-scale-factor=1',
        '--no-first-run',
        '--no-default-browser-check'
      ]
    })
    browserVersion = browser.version()
    for (const scenario of scenarios) {
      const result = await runScenario(browser, auditServer.origin, scenario, outDir)
      results.push(result)
      printScenarioSummary(result)
    }
    const batteries = summarizeBatteries(results)
    const warnings = results.flatMap((result) => result.warnings ?? [])
    const totals = {
      scenarios: results.length,
      ok: results.filter((result) => result.ok).length,
      failed: results.filter((result) => !result.ok).length,
      warnings: warnings.length
    }
    const durationMs = Math.round(performance.now() - startedAt)
    const generatedAtMs = Date.now()
    const generatedAtBrt = formatBrtDateTime(generatedAtMs)
    const ok =
      results.length === scenarios.length &&
      results.every((result) => result.ok) &&
      BATTERY_IDS.every((batteryId) => batteries[batteryId]?.ok === true)
    const report = {
      ok,
      generatedAtMs,
      generatedAtBrt,
      durationMs,
      outDir,
      snapshotByteLimit: SNAPSHOT_BYTE_LIMIT,
      widths: { narrow: NARROW_WIDTH, wide: WIDE_WIDTH },
      bundle: { bytes: bundle.bytes, compileMs: bundle.compileMs },
      browser: {
        executablePath: chromium.path,
        source: chromium.source,
        version: browserVersion
      },
      totals,
      batteries,
      warnings,
      artifacts: {
        mosaic: generateMosaic ? 'ui-audit-mosaic.png' : null,
        reportJson: 'ui-audit-report.json',
        reportMd: 'ui-audit-report.md'
      },
      scenarios: results
    }
    fs.mkdirSync(outDir, { recursive: true })
    let mosaicPath = null
    if (generateMosaic) {
      mosaicPath = path.join(outDir, 'ui-audit-mosaic.png')
      const mosaic = await renderMosaicPng({
        browser,
        outDir,
        report,
        outPath: mosaicPath,
        generatedAtMs
      })
      report.mosaic = { width: mosaic.width, height: mosaic.height, bytes: mosaic.bytes }
    }
    const reportJsonPath = path.join(outDir, 'ui-audit-report.json')
    fs.writeFileSync(reportJsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    const reportMdPath = path.join(outDir, 'ui-audit-report.md')
    fs.writeFileSync(reportMdPath, buildMarkdownReport(report), 'utf8')
    console.log(
      `ui-audit: bundle=${bundle.bytes}B esbuild=${bundle.compileMs}ms chromium=${chromium.source} ${browserVersion}`
    )
    console.log(
      `ui-audit: ${totals.ok}/${totals.scenarios} cenários ok em ${durationMs}ms; warnings=${warnings.length}; ${BATTERY_IDS.map((batteryId) => `${batteryId}=${batteries[batteryId].passed}/${batteries[batteryId].total}`).join(' ')}`
    )
    if (mosaicPath && report.mosaic) {
      console.log(
        `ui-audit: mosaico=${mosaicPath} (${report.mosaic.width}x${report.mosaic.height}, ${report.mosaic.bytes}B)`
      )
    }
    console.log(`ui-audit: relatórios=${reportJsonPath} e ${reportMdPath}`)
    return {
      ok,
      report,
      reportPath: reportJsonPath,
      reportMdPath,
      mosaicPath
    }
  } finally {
    if (browser) await browser.close().catch(() => undefined)
    await auditServer.close()
  }
}

async function main() {
  let args
  const allScenarios = loadScenarios()
  const scenarioIds = allScenarios.map((scenario) => scenario.id)
  try {
    args = parseArgs(process.argv.slice(2), scenarioIds)
  } catch (error) {
    console.error(`ui-audit: ${error instanceof Error ? error.message : String(error)}`)
    console.error('uso: node scripts/ui-audit.mjs [--out-dir <dir>] [--scenario <id>]')
    process.exitCode = 1
    return
  }
  try {
    const scenarios = selectScenarios(allScenarios, args.scenario)
    const { ok } = await runAudit({
      outDir: args.outDir,
      scenarios,
      mosaic: args.scenario === null,
      repoRoot: REPO_ROOT
    })
    process.exitCode = ok ? 0 : 1
  } catch (error) {
    if (process.env.UI_AUDIT_DEBUG === '1' && error instanceof Error) {
      console.error(error.stack ?? error.message)
    } else {
      console.error(`ui-audit: ${error instanceof Error ? error.message : String(error)}`)
    }
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main()
}
