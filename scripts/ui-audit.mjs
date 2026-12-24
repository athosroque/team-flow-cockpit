import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { buildBridgeScript } from './ui-audit-bridge.mjs'
import { resolveChromiumExecutable } from './ui-audit-chromium.mjs'
import {
  NARROW_WIDTH,
  SNAPSHOT_BYTE_LIMIT,
  WIDE_WIDTH,
  loadScenarios
} from './ui-audit-fixtures.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..')
const DEFAULT_OUT_DIR = path.join('.tmp', 'ui-audit')
const PANEL_MODULE_TAG = '<script type="module" src="./panel-frame.ts"></script>'
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
}
const THEME_BACKGROUNDS = { dark: '#0f1117', light: '#ffffff' }

function parseArgs(argv) {
  let outDir = DEFAULT_OUT_DIR
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--out-dir') {
      const value = argv[index + 1]
      if (!value) throw new Error('--out-dir exige um caminho')
      outDir = value
      index += 1
    } else if (arg.startsWith('--out-dir=')) {
      outDir = arg.slice('--out-dir='.length)
      if (!outDir) throw new Error('--out-dir exige um caminho')
    } else {
      throw new Error(`Argumento desconhecido: ${arg}`)
    }
  }
  return { outDir: path.resolve(process.cwd(), outDir) }
}

export async function compilePanelBundle(repoRoot = REPO_ROOT) {
  const startedAt = performance.now()
  const result = await build({
    absWorkingDir: repoRoot,
    entryPoints: [path.join(repoRoot, 'src', 'panel-frame.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: ['chrome120'],
    charset: 'utf8',
    legalComments: 'none',
    logLevel: 'silent'
  })
  const file = result.outputFiles?.[0]
  if (!file) throw new Error('esbuild não gerou bundle para src/panel-frame.ts')
  return {
    code: file.text,
    bytes: Buffer.byteLength(file.text, 'utf8'),
    compileMs: Math.round(performance.now() - startedAt)
  }
}

function buildConfigScript(scenario) {
  const config = {
    scenarioId: scenario.id,
    theme: scenario.theme,
    lang: scenario.lang,
    nowMs: scenario.nowMs,
    snapshot: scenario.snapshot
  }
  const json = JSON.stringify(config)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
  return `window.__UI_AUDIT_CONFIG__ = ${json};\n`
}

function sendBuffer(res, status, contentType, buffer, includeBody = true) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': buffer.length,
    'Cache-Control': 'no-store'
  })
  res.end(includeBody ? buffer : undefined)
}

function sendText(res, status, contentType, text, includeBody = true) {
  sendBuffer(res, status, contentType, Buffer.from(text, 'utf8'), includeBody)
}

export async function createAuditServer(options) {
  const repoRoot = options.repoRoot ?? REPO_ROOT
  const bundleCode = options.bundleCode
  const bridgeScript = options.bridgeScript ?? buildBridgeScript()
  const scenariosById = new Map((options.scenarios ?? []).map((scenario) => [scenario.id, scenario]))
  const assetsRoot = path.resolve(repoRoot, 'assets')
  const assetCache = new Map()
  let panelHtmlTemplate = null
  let panelCss = null

  const getPanelHtml = () => {
    if (panelHtmlTemplate === null) {
      panelHtmlTemplate = fs.readFileSync(path.join(repoRoot, 'src', 'panel.html'), 'utf8')
    }
    return panelHtmlTemplate
  }
  const getPanelCss = () => {
    if (panelCss === null) {
      panelCss = fs.readFileSync(path.join(repoRoot, 'src', 'panel.css'), 'utf8')
    }
    return panelCss
  }
  const renderPanelHtml = (scenarioId) => {
    const template = getPanelHtml()
    if (!template.includes(PANEL_MODULE_TAG)) {
      throw new Error('src/panel.html não contém a tag esperada do painel')
    }
    const injection = [
      `<script src="/__ui_audit__/config.js?scenario=${encodeURIComponent(scenarioId)}"></script>`,
      '<script src="/__ui_audit__/bridge.js"></script>',
      '<script type="module" src="/__ui_audit__/panel-frame.js"></script>'
    ].join('\n    ')
    return template.replace(PANEL_MODULE_TAG, injection)
  }
  const readAsset = (relativePath) => {
    const resolved = path.resolve(assetsRoot, relativePath)
    if (!resolved.startsWith(assetsRoot + path.sep)) return null
    if (assetCache.has(resolved)) return assetCache.get(resolved)
    try {
      const buffer = fs.readFileSync(resolved)
      const entry = { buffer, contentType: MIME_TYPES[path.extname(resolved).toLowerCase()] ?? 'application/octet-stream' }
      assetCache.set(resolved, entry)
      return entry
    } catch {
      return null
    }
  }

  const server = http.createServer((req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendText(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed')
        return
      }
      const includeBody = req.method !== 'HEAD'
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const pathname = decodeURIComponent(url.pathname)
      if (pathname === '/favicon.ico') {
        res.writeHead(204, { 'Cache-Control': 'no-store' })
        res.end()
        return
      }
      if (pathname === '/src/panel.html') {
        const scenarioId = url.searchParams.get('scenario') ?? ''
        if (!scenariosById.has(scenarioId)) {
          sendText(res, 404, 'text/plain; charset=utf-8', 'cenário desconhecido', includeBody)
          return
        }
        sendText(res, 200, MIME_TYPES['.html'], renderPanelHtml(scenarioId), includeBody)
        return
      }
      if (pathname === '/src/panel.css') {
        sendText(res, 200, MIME_TYPES['.css'], getPanelCss(), includeBody)
        return
      }
      if (pathname === '/__ui_audit__/panel-frame.js') {
        sendText(res, 200, MIME_TYPES['.js'], bundleCode, includeBody)
        return
      }
      if (pathname === '/__ui_audit__/bridge.js') {
        sendText(res, 200, MIME_TYPES['.js'], bridgeScript, includeBody)
        return
      }
      if (pathname === '/__ui_audit__/config.js') {
        const scenario = scenariosById.get(url.searchParams.get('scenario') ?? '')
        if (!scenario) {
          sendText(res, 404, 'text/plain; charset=utf-8', 'cenário desconhecido', includeBody)
          return
        }
        sendText(res, 200, MIME_TYPES['.js'], buildConfigScript(scenario), includeBody)
        return
      }
      if (pathname.startsWith('/assets/')) {
        const asset = readAsset(pathname.slice('/assets/'.length))
        if (!asset) {
          sendText(res, 404, 'text/plain; charset=utf-8', 'asset não encontrado', includeBody)
          return
        }
        sendBuffer(res, 200, asset.contentType, asset.buffer, includeBody)
        return
      }
      sendText(res, 404, 'text/plain; charset=utf-8', 'not found', includeBody)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      sendText(res, 500, 'text/plain; charset=utf-8', message)
    }
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  const port = address && typeof address === 'object' ? address.port : 0
  return {
    server,
    port,
    origin: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
      })
  }
}

async function evaluateChecks(page, checks) {
  return page.evaluate((checkList) => {
    return checkList.map((check) => {
      const issues = []
      let scopeEl = null
      if (check.scopeBot) {
        scopeEl = document.querySelector(`.bot-card[data-bot-card="${CSS.escape(check.scopeBot)}"]`)
        if (!scopeEl) issues.push(`card do bot ausente: ${check.scopeBot}`)
      }
      const searchRoot = check.scopeBot ? scopeEl : document
      let nodes = []
      if (searchRoot) {
        nodes = Array.from(searchRoot.querySelectorAll(check.selector))
        if (scopeEl && scopeEl.matches(check.selector)) nodes.unshift(scopeEl)
      }
      const count = nodes.length
      const texts = nodes.map((node) => (node.textContent || '').replace(/\s+/g, ' ').trim())
      const combined = texts.join(' | ')
      if (check.count !== undefined && count !== check.count) issues.push(`count ${count} !== ${check.count}`)
      if (check.minCount !== undefined && count < check.minCount) issues.push(`count ${count} < ${check.minCount}`)
      if (check.maxCount !== undefined && count > check.maxCount) issues.push(`count ${count} > ${check.maxCount}`)
      for (const needle of check.textIncludes ?? []) {
        if (!combined.includes(needle)) issues.push(`texto não contém "${needle}"`)
      }
      for (const needle of check.textNotIncludes ?? []) {
        if (combined.includes(needle)) issues.push(`texto contém "${needle}"`)
      }
      for (const [name, value] of Object.entries(check.attrs ?? {})) {
        if (!nodes.some((node) => node.getAttribute(name) === value)) {
          issues.push(`atributo ${name} !== ${value}`)
        }
      }
      return {
        id: check.id ?? check.selector,
        ok: issues.length === 0,
        count,
        textSample: combined.slice(0, 240),
        issues
      }
    })
  }, checks)
}

async function runScenario(browser, origin, scenario, outDir) {
  const startedAt = performance.now()
  const screenshotRel = `scenarios/${scenario.id}.png`
  const screenshotPath = path.join(outDir, screenshotRel)
  const consoleErrors = []
  const pageErrors = []
  const failedRequests = []
  const httpErrors = []
  const snapshotSerialized = JSON.stringify(scenario.snapshot)
  const snapshotBytes = Buffer.byteLength(snapshotSerialized, 'utf8')
  let context = null
  let page = null
  let fatalError = null
  let checks = []
  let themeInfo = null
  let actionsState = null
  let images = []
  let layout = null
  let assetInfo = null
  let renderedBotIds = []
  let readyMs = 0
  let screenshotBytes = 0

  try {
    context = await browser.newContext({
      viewport: { width: scenario.width, height: scenario.height },
      deviceScaleFactor: 1,
      locale: scenario.lang === 'en' ? 'en-US' : 'pt-BR',
      colorScheme: scenario.theme,
      timezoneId: 'America/Sao_Paulo',
      reducedMotion: 'reduce'
    })
    page = await context.newPage()
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    page.on('pageerror', (error) => {
      pageErrors.push(error instanceof Error ? error.message : String(error))
    })
    page.on('requestfailed', (request) => {
      failedRequests.push({
        url: request.url(),
        method: request.method(),
        errorText: request.failure()?.errorText ?? ''
      })
    })
    page.on('response', (response) => {
      if (response.status() >= 400) {
        httpErrors.push({ url: response.url(), status: response.status() })
      }
    })
    await page.clock.setFixedTime(new Date(scenario.nowMs))
    await page.goto(`${origin}/src/panel.html?scenario=${encodeURIComponent(scenario.id)}`, {
      waitUntil: 'load',
      timeout: 20_000
    })
    await page.waitForSelector('.cockpit', { timeout: 15_000 })
    await page.waitForFunction(
      (expectedIds) =>
        expectedIds.every((id) => document.querySelector(`.bot-card[data-bot-card="${id}"]`)),
      scenario.expectedBotIds,
      { timeout: 10_000 }
    )
    for (const dispatchId of scenario.setup?.expandThreads ?? []) {
      const toggleSelector = `.thread[data-thread-key="${dispatchId}"] .thread-toggle`
      await page.waitForSelector(toggleSelector, { timeout: 5_000 })
      await page.click(toggleSelector)
      await page.waitForSelector(`.thread[data-thread-key="${dispatchId}"] .thread-body`, {
        timeout: 5_000
      })
    }
    for (const botId of scenario.setup?.expandCharts ?? []) {
      const toggleSelector = `.bot-card[data-bot-card="${botId}"] [data-bot-chart-toggle]`
      await page.waitForSelector(toggleSelector, { timeout: 5_000 })
      await page.click(toggleSelector)
      await page.waitForSelector(`.bot-card[data-bot-card="${botId}"] .bot-chart-block`, {
        timeout: 5_000
      })
    }
    await page.waitForTimeout(80)
    readyMs = Math.round(performance.now() - startedAt)

    await page.evaluate(async () => {
      const step = Math.max(240, Math.floor(window.innerHeight * 0.8))
      const maxY = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)
      for (let y = 0; y <= maxY; y += step) {
        window.scrollTo(0, y)
        await new Promise((resolve) => setTimeout(resolve, 15))
      }
      window.scrollTo(0, 0)
    })
    try {
      await page.waitForFunction(
        () => Array.from(document.images).every((image) => image.complete),
        null,
        { timeout: 8_000 }
      )
    } catch {}
    await page.evaluate(() => document.fonts?.ready)

    images = await page.evaluate(() =>
      Array.from(document.images).map((image) => ({
        src: image.getAttribute('src') ?? '',
        complete: image.complete,
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight
      }))
    )
    assetInfo = await page.evaluate(() => ({
      styleSheets: Array.from(document.styleSheets).map((sheet) => sheet.href || 'inline'),
      panelCssLoaded: Array.from(document.styleSheets).some(
        (sheet) => (sheet.href || '').includes('/src/panel.css') && sheet.cssRules.length > 0
      )
    }))
    themeInfo = await page.evaluate(() => {
      const root = document.documentElement
      const style = getComputedStyle(root)
      return {
        htmlLang: root.lang,
        colorScheme: style.colorScheme,
        themeAttr: root.getAttribute('data-ui-audit-theme'),
        orcaBackground: style.getPropertyValue('--orca-background').trim(),
        tfBackground: style.getPropertyValue('--tf-bg').trim(),
        bodyBackground: getComputedStyle(document.body).backgroundColor,
        bodyColor: getComputedStyle(document.body).color
      }
    })
    layout = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      bodyScrollWidth: document.body.scrollWidth
    }))
    renderedBotIds = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.bots-grid .bot-card[data-bot-card]')).map(
        (card) => card.getAttribute('data-bot-card') ?? ''
      )
    )
    checks = await evaluateChecks(page, scenario.checks ?? [])
    actionsState = await page.evaluate(() => {
      const list = Array.isArray(window.__uiAuditActions) ? window.__uiAuditActions : null
      const captured = list
        ? list.map((entry) => ({
            type: entry.type,
            method: entry.method,
            ts: entry.ts,
            payload: entry.payload
          }))
        : []
      const hasReset = typeof window.__uiAuditResetActions === 'function'
      const resetReturn = hasReset ? window.__uiAuditResetActions() : null
      const after = list ? list.length : -1
      return {
        exists: Boolean(list),
        hasReset,
        before: captured.length,
        after,
        resetWorked: hasReset && after === 0 && Array.isArray(resetReturn) && resetReturn.length === 0,
        actions: captured
      }
    })

    fs.mkdirSync(path.dirname(screenshotPath), { recursive: true })
    await page.screenshot({
      path: screenshotPath,
      fullPage: true,
      animations: 'disabled',
      caret: 'hide'
    })
    screenshotBytes = fs.statSync(screenshotPath).size
  } catch (error) {
    fatalError = error instanceof Error ? error.message : String(error)
  } finally {
    if (page) await page.close().catch(() => undefined)
    if (context) await context.close().catch(() => undefined)
  }

  const brokenImages = images.filter((image) => !image.complete || image.naturalWidth <= 0).map((image) => image.src)
  const themeOk =
    Boolean(themeInfo) &&
    themeInfo.htmlLang === scenario.lang &&
    String(themeInfo.colorScheme).includes(scenario.theme) &&
    themeInfo.orcaBackground.toLowerCase() === THEME_BACKGROUNDS[scenario.theme]
  const expectedBotsOk =
    scenario.expectedBotIds.every((id) => renderedBotIds.includes(id)) &&
    renderedBotIds.length === scenario.expectedBotIds.length
  const actionsOk = Boolean(
    actionsState &&
      actionsState.exists &&
      actionsState.hasReset &&
      actionsState.resetWorked &&
      actionsState.actions.some((entry) => entry.method === 'snapshot:initial')
  )
  const checksOk = checks.length > 0 && checks.every((check) => check.ok)
  const noProtocolErrors =
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    failedRequests.length === 0 &&
    httpErrors.length === 0
  const ok =
    !fatalError &&
    noProtocolErrors &&
    brokenImages.length === 0 &&
    Boolean(assetInfo?.panelCssLoaded) &&
    themeOk &&
    expectedBotsOk &&
    checksOk &&
    actionsOk &&
    snapshotBytes < SNAPSHOT_BYTE_LIMIT

  return {
    id: scenario.id,
    title: scenario.title,
    purpose: scenario.purpose,
    ok,
    width: scenario.width,
    height: scenario.height,
    narrowWidth: scenario.narrowWidth ?? NARROW_WIDTH,
    wideWidth: scenario.wideWidth ?? WIDE_WIDTH,
    theme: scenario.theme,
    lang: scenario.lang,
    nowIso: new Date(scenario.nowMs).toISOString(),
    snapshotBytes,
    snapshotWithinLimit: snapshotBytes < SNAPSHOT_BYTE_LIMIT,
    readyMs,
    durationMs: Math.round(performance.now() - startedAt),
    screenshot: screenshotRel,
    screenshotBytes,
    fatalError,
    consoleErrors,
    pageErrors,
    failedRequests,
    httpErrors,
    images: {
      total: images.length,
      loaded: images.filter((image) => image.complete && image.naturalWidth > 0).length,
      brokenImages
    },
    assetInfo,
    themeInfo,
    layout,
    expectedBotIds: scenario.expectedBotIds,
    renderedBotIds,
    expectedBotsOk,
    checks: {
      ok: checksOk,
      results: checks
    },
    actions: actionsState,
    actionsOk
  }
}

function printScenarioSummary(result) {
  const status = result.ok ? 'ok' : 'FALHOU'
  const checksOk = result.checks.results.filter((check) => check.ok).length
  console.log(
    `ui-audit: [${status}] ${result.id} ${result.width}x${result.height} ${result.theme} ${result.lang} snapshot=${result.snapshotBytes}B render=${result.readyMs}ms checks=${checksOk}/${result.checks.results.length}`
  )
  if (result.fatalError) console.log(`  fatalError: ${result.fatalError}`)
  for (const error of result.consoleErrors) console.log(`  console.error: ${error}`)
  for (const error of result.pageErrors) console.log(`  pageerror: ${error}`)
  for (const failure of result.failedRequests) console.log(`  requestFailed: ${failure.method} ${failure.url} (${failure.errorText})`)
  for (const error of result.httpErrors) console.log(`  httpError: ${error.status} ${error.url}`)
  if (result.images.brokenImages.length > 0) {
    console.log(`  brokenImages: ${result.images.brokenImages.join(', ')}`)
  }
  for (const check of result.checks.results.filter((item) => !item.ok)) {
    console.log(`  check ${check.id}: ${check.issues.join('; ')}`)
  }
  if (!result.actionsOk) console.log('  actions: window.__uiAuditActions/reset ou snapshot:initial ausente')
  if (!result.expectedBotsOk) {
    console.log(
      `  bots esperados=${JSON.stringify(result.expectedBotIds)} renderizados=${JSON.stringify(result.renderedBotIds)}`
    )
  }
}

export async function runAudit(options = {}) {
  const startedAt = performance.now()
  const outDir = options.outDir ?? path.resolve(process.cwd(), DEFAULT_OUT_DIR)
  const repoRoot = options.repoRoot ?? REPO_ROOT
  const scenarios = options.scenarios ?? loadScenarios()
  const scenariosById = new Map(scenarios.map((scenario) => [scenario.id, scenario]))
  const bundle = await compilePanelBundle(repoRoot)
  const bridgeScript = buildBridgeScript()
  const chromium = await resolveChromiumExecutable()
  const { chromium: playwrightChromium } = await import('playwright-core')
  const auditServer = await createAuditServer({ repoRoot, bundleCode: bundle.code, bridgeScript, scenarios })
  let browser = null
  const results = []
  try {
    browser = await playwrightChromium.launch({
      executablePath: chromium.path,
      headless: true,
      args: [
        '--disable-gpu',
        '--force-device-scale-factor=1',
        '--no-first-run',
        '--no-default-browser-check'
      ]
    })
    const browserVersion = browser.version()
    for (const scenario of scenarios) {
      const result = await runScenario(browser, auditServer.origin, scenario, outDir)
      results.push(result)
      printScenarioSummary(result)
    }
    const ok = results.length === scenarios.length && results.every((result) => result.ok)
    const durationMs = Math.round(performance.now() - startedAt)
    const smoke = {
      ok,
      generatedAt: new Date().toISOString(),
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
      totals: {
        scenarios: results.length,
        ok: results.filter((result) => result.ok).length,
        failed: results.filter((result) => !result.ok).length
      },
      scenarios: results
    }
    fs.mkdirSync(outDir, { recursive: true })
    const smokePath = path.join(outDir, 'stage1-smoke.json')
    fs.writeFileSync(smokePath, `${JSON.stringify(smoke, null, 2)}\n`, 'utf8')
    console.log(
      `ui-audit: bundle=${bundle.bytes}B esbuild=${bundle.compileMs}ms chromium=${chromium.source} ${browserVersion}`
    )
    console.log(
      `ui-audit: ${smoke.totals.ok}/${smoke.totals.scenarios} cenários ok em ${durationMs}ms -> ${smokePath}`
    )
    return { ok, smoke, smokePath }
  } finally {
    if (browser) await browser.close().catch(() => undefined)
    await auditServer.close()
  }
}

async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`ui-audit: ${error instanceof Error ? error.message : String(error)}`)
    console.error('uso: node scripts/ui-audit.mjs [--out-dir <dir>]')
    process.exitCode = 1
    return
  }
  try {
    const { ok } = await runAudit({ outDir: args.outDir, scenarios: loadScenarios(), repoRoot: REPO_ROOT })
    process.exitCode = ok ? 0 : 1
  } catch (error) {
    console.error(`ui-audit: falha fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main()
}
