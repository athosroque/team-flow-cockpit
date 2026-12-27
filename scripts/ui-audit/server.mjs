import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildBridgeScript } from '../ui-audit-bridge.mjs'
import { BATTERY_IDS } from '../ui-audit-checks.mjs'
import { loadEsbuild } from '../ui-audit-deps.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..')
export const DEFAULT_OUT_DIR = path.join('.tmp', 'ui-audit')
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
export const THEME_BACKGROUNDS = { dark: '#0f1117', light: '#ffffff' }

function formatScenarioIds(scenarioIds) {
  return scenarioIds.length > 0 ? scenarioIds.join(', ') : '(nenhum)'
}

function expandPanelCssImports(entryPath) {
  const entry = fs.readFileSync(entryPath, 'utf8')
  return entry
    .split('\n')
    .map((line) => {
      const match = /^@import\s+'\.\/(panel-css\/[^']+\.css)';\s*$/.exec(line.trim())
      if (!match) return line
      return fs.readFileSync(path.resolve(path.dirname(entryPath), match[1]), 'utf8').replace(/\n$/, '')
    })
    .join('\n')
}

export function parseArgs(argv, scenarioIds = []) {
  let outDir = DEFAULT_OUT_DIR
  let scenario = null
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
    } else if (arg === '--scenario') {
      const value = argv[index + 1]
      if (!value || value.startsWith('-')) {
        throw new Error(`--scenario exige um id; ids válidos: ${formatScenarioIds(scenarioIds)}`)
      }
      scenario = value
      index += 1
    } else if (arg.startsWith('--scenario=')) {
      scenario = arg.slice('--scenario='.length)
      if (!scenario) {
        throw new Error(`--scenario exige um id; ids válidos: ${formatScenarioIds(scenarioIds)}`)
      }
    } else {
      throw new Error(`Argumento desconhecido: ${arg}`)
    }
  }
  if (scenario !== null && !scenarioIds.includes(scenario)) {
    throw new Error(`cenário desconhecido: ${scenario}; ids válidos: ${formatScenarioIds(scenarioIds)}`)
  }
  return { outDir: path.resolve(process.cwd(), outDir), scenario }
}

export function selectScenarios(scenarios, scenarioId = null) {
  if (scenarioId === null) return scenarios
  const selected = scenarios.filter((scenario) => scenario.id === scenarioId)
  if (selected.length === 0) {
    const validIds = formatScenarioIds(scenarios.map((scenario) => scenario.id))
    throw new Error(`cenário desconhecido: ${scenarioId}; ids válidos: ${validIds}`)
  }
  return selected
}

export async function compilePanelBundle(repoRoot = REPO_ROOT, deps = null) {
  const startedAt = performance.now()
  const esbuild = deps?.esbuild ?? (await loadEsbuild({ repoRoot }))
  const result = await esbuild.build({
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
    snapshot: scenario.snapshot,
    ...(scenario.itemInsights ? { itemInsights: scenario.itemInsights } : {}),
    ...(scenario.itemInsightsByNumber ? { itemInsightsByNumber: scenario.itemInsightsByNumber } : {}),
    ...(scenario.doneHistoryItems ? { doneHistoryItems: scenario.doneHistoryItems } : {}),
    ...(scenario.doneHistoryTruncated ? { doneHistoryTruncated: true } : {}),
    ...(scenario.assets ? { assets: scenario.assets } : {}),
    ...(scenario.activityDetailsById ? { activityDetailsById: scenario.activityDetailsById } : {}),
    ...(scenario.itemDetailsByUid ? { itemDetailsByUid: scenario.itemDetailsByUid } : {}),
    ...(scenario.roundDetails ? { roundDetails: scenario.roundDetails } : {}),
    ...(scenario.roundDetailsBySession ? { roundDetailsBySession: scenario.roundDetailsBySession } : {})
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
      panelCss = expandPanelCssImports(path.join(repoRoot, 'src', 'panel.css'))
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

export function printScenarioSummary(result) {
  const status = result.ok ? 'ok' : 'FALHOU'
  const checksOk = result.checks.results.filter((check) => check.ok).length
  const batterySummary = BATTERY_IDS.map(
    (batteryId) => `${batteryId}=${result.batteries?.[batteryId]?.ok ? 'PASS' : 'FAIL'}`
  ).join(' ')
  console.log(
    `ui-audit: [${status}] ${result.id} ${result.width}x${result.height} ${result.theme} ${result.lang} snapshot=${result.snapshotBytes}B render=${result.readyMs}ms duration=${result.durationMs}ms checks=${checksOk}/${result.checks.results.length} ${batterySummary}`
  )
  if (result.fatalError) console.log(`  fatalError: ${result.fatalError}`)
  for (const error of result.consoleErrors) console.log(`  console.error: ${error}`)
  for (const error of result.pageErrors) console.log(`  pageerror: ${error}`)
  for (const failure of result.failedRequests) {
    console.log(`  requestFailed: ${failure.method} ${failure.url} (${failure.errorText})`)
  }
  for (const error of result.httpErrors) console.log(`  httpError: ${error.status} ${error.url}`)
  if (result.images.brokenImages.length > 0) {
    console.log(`  brokenImages: ${result.images.brokenImages.join(', ')}`)
  }
  for (const check of result.checks.results.filter((item) => !item.ok)) {
    console.log(`  check ${check.id}: ${check.issues.join('; ')}`)
  }
  if (!result.actionsOk) {
    console.log('  actions: window.__uiAuditActions/reset ou snapshot:initial ausente')
  }
  if (!result.expectedBotsOk) {
    console.log(
      `  bots esperados=${JSON.stringify(result.expectedBotIds)} renderizados=${JSON.stringify(result.renderedBotIds)}`
    )
  }
  for (const batteryId of BATTERY_IDS) {
    const battery = result.batteries?.[batteryId]
    if (!battery || battery.ok) continue
    for (const issue of battery.issues ?? []) {
      const text = typeof issue === 'string' ? issue : issue.message ?? JSON.stringify(issue)
      console.log(`  bateria ${batteryId}: ${text}`)
    }
  }
  for (const warning of result.warnings ?? []) {
    console.log(`  warning ${warning.code}: ${warning.message}`)
  }
}
