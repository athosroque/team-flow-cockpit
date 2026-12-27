import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildBridgeScript } from './ui-audit-bridge.mjs'
import { resolveChromiumExecutable } from './ui-audit-chromium.mjs'
import {
  BATTERY_IDS,
  BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS,
  CLICKABLE_CURSOR_SELECTORS,
  DASHED_BORDER_SELECTORS,
  HOST_FILTER_TOOLBAR_SELECTORS,
  STATIC_CONTROL_SELECTORS,
  TOPBAR_GEOMETRY_SELECTORS,
  evaluateAntiDuplication,
  evaluateBotCardVisibilityGeometry,
  evaluateClickContract,
  evaluateCssGeometry,
  evaluateHostFilterGeometry,
  evaluateI18nPayload,
  evaluateTopBarGeometry,
  formatBrtDateTime,
  getClickProbes,
  getRoundDetailProbes,
  summarizeBatteries,
  utf8ByteLength
} from './ui-audit-checks.mjs'
import { loadEsbuild, loadUiAuditDeps } from './ui-audit-deps.mjs'
import {
  NARROW_WIDTH,
  SNAPSHOT_BYTE_LIMIT,
  WIDE_WIDTH,
  loadScenarios
} from './ui-audit-fixtures.mjs'
import { readPngDimensions, renderMosaicPng } from './ui-audit-mosaic.mjs'
import { buildMarkdownReport } from './ui-audit-report.mjs'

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

function formatScenarioIds(scenarioIds) {
  return scenarioIds.length > 0 ? scenarioIds.join(', ') : '(nenhum)'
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
      for (const [name, needle] of Object.entries(check.attrIncludes ?? {})) {
        if (!nodes.some((node) => (node.getAttribute(name) ?? '').includes(needle))) {
          issues.push(`atributo ${name} não contém "${needle}"`)
        }
      }
      for (const [name, needle] of Object.entries(check.attrNotIncludes ?? {})) {
        if (nodes.some((node) => (node.getAttribute(name) ?? '').includes(needle))) {
          issues.push(`atributo ${name} contém "${needle}"`)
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

async function readDropdownState(page) {
  return page.evaluate(() => {
    const state = {}
    for (const thread of document.querySelectorAll('.thread[data-thread-key]')) {
      const key = thread.getAttribute('data-thread-key') || ''
      if (!key) continue
      const body = thread.querySelector('.thread-body')
      const chart = thread.querySelector('[data-thread-chart-panel]')
      const toggle = thread.querySelector('.thread-toggle')
      const pill = thread.querySelector('.metrics-dd-btn')
      const toolToggle = thread.querySelector('.thread-tool-log-toggle')
      const toolLog = thread.querySelector('.thread-tool-log')
      let toolLogOverflow = false
      let toolLogCollisions = 0
      if (toolLog) {
        const toolRect = toolLog.getBoundingClientRect()
        const threadRect = thread.getBoundingClientRect()
        const head = thread.querySelector('.thread-head')
        const headRect = head ? head.getBoundingClientRect() : null
        toolLogOverflow =
          toolLog.scrollWidth > toolLog.clientWidth + 2 ||
          thread.scrollWidth > thread.clientWidth + 2 ||
          document.documentElement.scrollWidth > document.documentElement.clientWidth + 2 ||
          toolRect.right > threadRect.right + 1 ||
          toolRect.left < threadRect.left - 1
        if (headRect) {
          const overlapX = Math.min(toolRect.right, headRect.right) - Math.max(toolRect.left, headRect.left)
          const overlapY = Math.min(toolRect.bottom, headRect.bottom) - Math.max(toolRect.top, headRect.top)
          if (overlapX > 1 && overlapY > 1) toolLogCollisions += 1
        }
        for (const entry of toolLog.querySelectorAll('.tool-log-entry')) {
          const rect = entry.getBoundingClientRect()
          if (rect.right > toolRect.right + 1 || rect.left < toolRect.left - 1) toolLogOverflow = true
        }
        const entries = Array.from(toolLog.querySelectorAll('.tool-log-entry'))
        for (let first = 0; first < entries.length; first += 1) {
          for (let second = first + 1; second < entries.length; second += 1) {
            const a = entries[first].getBoundingClientRect()
            const b = entries[second].getBoundingClientRect()
            const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
            const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
            if (overlapX > 1 && overlapY > 1) toolLogCollisions += 1
          }
        }
      }
      state[key] = {
        body: Boolean(body),
        chartOpen: Boolean(chart),
        toggleAria: toggle ? toggle.getAttribute('aria-expanded') === 'true' : null,
        pillAria: pill ? pill.getAttribute('aria-expanded') === 'true' : null,
        toolLogOpen: Boolean(toolLog),
        toolLogAria: toolToggle ? toolToggle.getAttribute('aria-expanded') === 'true' : null,
        toolToggleText: (toolToggle?.textContent || '').replace(/\s+/g, ' ').trim(),
        looseTelemetry: thread.querySelectorAll('.worker-telemetry').length,
        toolLogOverflow,
        toolLogCollisions
      }
    }
    return state
  })
}

async function readExecGraphState(page) {
  return page.evaluate(() => {
    const drawer = document.getElementById('drawer')
    if (!drawer) {
      return {
        view: null,
        pressed: null,
        selectedNodeId: null,
        inspectorNodeId: null,
        inspectorHasContent: false,
        graphNodeCount: 0,
        listRowCount: 0
      }
    }
    const viewHost = drawer.querySelector('[data-exec-view-active]')
    const view = viewHost ? viewHost.getAttribute('data-exec-view-active') : null
    const pressedEl = drawer.querySelector('[data-exec-view][aria-pressed="true"]')
    const pressed = pressedEl ? pressedEl.getAttribute('data-exec-view') : null
    const graphEl = drawer.querySelector('[data-exec-graph]')
    const selectedNodeId = graphEl ? graphEl.getAttribute('data-exec-graph-selected') || null : null
    const graphView = graphEl ? graphEl.getAttribute('data-exec-graph-view') || null : null
    const inspector = drawer.querySelector('[data-exec-inspector]')
    const inspectorNodeId = inspector ? inspector.getAttribute('data-exec-inspector-node') || null : null
    const inspectorText = inspector ? (inspector.textContent || '').replace(/\s+/g, ' ').trim() : ''
    return {
      view,
      pressed,
      graphView,
      selectedNodeId,
      inspectorNodeId,
      inspectorHasContent: inspectorText.length > 0,
      inspectorTextSample: inspectorText.slice(0, 120),
      graphNodeCount: drawer.querySelectorAll('[data-exec-graph-node]').length,
      chainChipCount: drawer.querySelectorAll('[data-exec-graph-chain-chip="1"]').length,
      ganttRowCount: drawer.querySelectorAll('[data-exec-gantt-row]').length,
      ganttPhaseCount: drawer.querySelectorAll('[data-exec-graph-phase]').length,
      listRowCount: drawer.querySelectorAll('.exec-list .exec-row[data-exec-dispatch]').length
    }
  })
}

async function runClickProbes(page, scenarioId) {
  const specs = getClickProbes(scenarioId)
  const initialMethods = await page.evaluate(() =>
    Array.isArray(window.__uiAuditActions)
      ? window.__uiAuditActions.map((entry) => entry.method)
      : []
  )
  let exists = false
  let hasReset = false
  let allResetWorked = specs.length > 0
  const probes = []
  for (const spec of specs) {
    const resetState = await page.evaluate(() => {
      const existsNow = Array.isArray(window.__uiAuditActions)
      const hasResetNow = typeof window.__uiAuditResetActions === 'function'
      let returned = null
      if (hasResetNow) returned = window.__uiAuditResetActions()
      const lengthAfter = existsNow ? window.__uiAuditActions.length : -1
      return {
        exists: existsNow,
        hasReset: hasResetNow,
        returnedEmpty: Array.isArray(returned) && returned.length === 0,
        lengthAfter
      }
    })
    exists = resetState.exists
    hasReset = resetState.hasReset
    if (!resetState.exists || !resetState.hasReset || !resetState.returnedEmpty || resetState.lengthAfter !== 0) {
      allResetWorked = false
    }
    const before = await readDropdownState(page)
    const beforeGraph = await readExecGraphState(page)
    let clickError = null
    try {
      await page.click(spec.selector, { timeout: 5_000 })
      if (spec.waitFor) {
        await page.waitForSelector(spec.waitFor, { timeout: 5_000 })
      }
      await page.waitForTimeout(10)
    } catch (error) {
      clickError = error instanceof Error ? error.message : String(error)
    }
    const after = await readDropdownState(page)
    const afterGraph = await readExecGraphState(page)
    const actions = await page.evaluate(() =>
      Array.isArray(window.__uiAuditActions)
        ? window.__uiAuditActions.map((entry) => ({
            type: entry.type,
            method: entry.method,
            payload: entry.payload
          }))
        : []
    )
    probes.push({
      ...spec,
      before: { dropdowns: before, execGraph: beforeGraph },
      after: { dropdowns: after, execGraph: afterGraph },
      actions,
      ...(clickError ? { clickError } : {})
    })
  }
  return {
    probes,
    health: {
      exists,
      hasReset,
      allResetWorked,
      resetCount: specs.length,
      initialMethods
    }
  }
}

async function runRoundDetailProbes(page, scenarioId, consoleErrors, pageErrors) {
  const specs = getRoundDetailProbes(scenarioId)
  const probes = []
  for (const spec of specs) {
    const beforeActionsCount = await page.evaluate(() =>
      Array.isArray(window.__uiAuditActions) ? window.__uiAuditActions.length : 0
    )
    const trigger = await page.evaluate((selector) => {
      const el = document.querySelector(selector)
      if (!el) return null
      const rect = el.getBoundingClientRect()
      return {
        provider: el.getAttribute('data-round-provider') || '',
        sessionId: el.getAttribute('data-round-session-id') || '',
        roundIndex: Number(el.getAttribute('data-round-index')),
        scopeKey: el.getAttribute('data-round-scope-key') || '',
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
      }
    }, spec.selector)
    const before = await readDropdownState(page)
    let clickError = null
    try {
      await page.click(spec.selector, { timeout: 5_000 })
      if (spec.waitFor) {
        await page.waitForSelector(spec.waitFor, { timeout: 5_000 })
      }
      await page.waitForTimeout(40)
    } catch (error) {
      clickError = error instanceof Error ? error.message : String(error)
    }
    if (!trigger && !clickError) clickError = `gatilho da barra RN ausente: ${spec.selector}`
    const after = await readDropdownState(page)
    const popover = await page.evaluate((scopeKey) => {
      const scoped = scopeKey
        ? document.querySelector(
            `.round-tools-popover[data-round-tools-popover="${CSS.escape(scopeKey)}"]`
          )
        : null
      const el = scoped || document.querySelector('.round-tools-popover')
      if (!el) return { open: false, rows: [], overlaps: [] }
      const isVisible = (node) => {
        if (!node) return false
        const style = getComputedStyle(node)
        if (style.display === 'none' || style.visibility === 'hidden') return false
        const rect = node.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }
      if (!isVisible(el)) return { open: false, rows: [], overlaps: [] }
      const rect = el.getBoundingClientRect()
      const card = el.closest('.bot-card[data-bot-card]')
      const cardRect = card ? card.getBoundingClientRect() : null
      const overlaps = []
      const seen = new Set()
      const consider = (node, label) => {
        if (!node || node === el || seen.has(node) || !isVisible(node)) return
        if (el.contains(node) || node.contains(el)) return
        seen.add(node)
        const r = node.getBoundingClientRect()
        const overlapX = Math.min(rect.right, r.right) - Math.max(rect.left, r.left)
        const overlapY = Math.min(rect.bottom, r.bottom) - Math.max(rect.top, r.top)
        if (overlapX > 0.5 && overlapY > 0.5) {
          overlaps.push({
            selector: label,
            label,
            overlapX: Math.round(overlapX * 100) / 100,
            overlapY: Math.round(overlapY * 100) / 100
          })
        }
      }
      for (const selector of [
        '.bot-activity-head',
        '.bot-chart-area',
        '.bot-chart-telemetry',
        '.bots-legend',
        '.bot-chart-foot',
        '.thread-chart-panel',
        '.round-tools-popover'
      ]) {
        for (const node of document.querySelectorAll(selector)) consider(node, selector)
      }
      const rows = Array.from(el.querySelectorAll('.round-tool-row')).map((row) => ({
        tool: (row.querySelector('.round-tool-name')?.textContent || '').replace(/\s+/g, ' ').trim(),
        status: (row.querySelector('.round-tool-status')?.textContent || '').replace(/\s+/g, ' ').trim(),
        target: (row.querySelector('.round-tool-target')?.textContent || '').replace(/\s+/g, ' ').trim(),
        targetTitle: row.querySelector('.round-tool-target')?.getAttribute('title') || '',
        duration: (row.querySelector('.round-tool-duration')?.textContent || '').replace(/\s+/g, ' ').trim()
      }))
      const titleText = (el.querySelector('.round-tools-title')?.textContent || '').replace(/\s+/g, ' ').trim()
      const isErrorState = Boolean(el.querySelector('.round-tools-state.is-error'))
      const horizontalOverflow = el.scrollWidth > el.clientWidth + 2
      return {
        open: true,
        scopeKey,
        titleText,
        rows,
        isErrorState,
        rect: {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height
        },
        overlaps,
        withinViewport: rect.left >= -1 && rect.right <= window.innerWidth + 1,
        withinCard: !cardRect || (rect.left >= cardRect.left - 1 && rect.right <= cardRect.right + 1),
        horizontalOverflow
      }
    }, trigger?.scopeKey ?? '')
    const actions = await page.evaluate((startIndex) => {
      const list = Array.isArray(window.__uiAuditActions) ? window.__uiAuditActions : []
      return list.slice(startIndex).map((entry) => ({
        type: entry.type,
        method: entry.method,
        payload: entry.payload
      }))
    }, beforeActionsCount)
    probes.push({
      ...spec,
      trigger: trigger ?? {},
      before: { dropdowns: before },
      after: {
        dropdowns: after,
        roundPopover: {
          ...popover,
          consoleErrors: consoleErrors.length + pageErrors.length
        }
      },
      actions,
      ...(clickError ? { clickError } : {})
    })
  }
  return probes
}

async function collectAntiDuplicationData(page) {
  return page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.bot-card[data-bot-card]')).map((card) => {
      const botId = card.getAttribute('data-bot-card') || ''
      const text = (card.innerText || card.textContent || '').replace(/\s+/g, ' ').trim()
      const activeChatIds = []
      for (const thread of card.querySelectorAll('.threads .thread.session')) {
        const direct = thread.querySelector('[data-chat-id]')
        let chatId = direct?.getAttribute('data-chat-id') || ''
        if (!chatId) {
          const key = thread.getAttribute('data-thread-key') || ''
          const prefix = `session:${botId}:`
          if (key.startsWith(prefix)) chatId = key.slice(prefix.length)
        }
        if (chatId) activeChatIds.push(chatId)
      }
      const secondaryChatIds = Array.from(card.querySelectorAll('.bot-secondary-chat-row[data-chat-source="recent"]'))
        .map((row) => {
          const rowId = row.getAttribute('data-recent-chat-row') || ''
          if (rowId) return rowId
          return row.querySelector('[data-chat-id]')?.getAttribute('data-chat-id') || ''
        })
        .filter(Boolean)
      const workerThreads = []
      const sessionThreads = []
      const taskToggleDuplicates = []
      for (const thread of card.querySelectorAll('.threads .thread')) {
        if (
          thread.querySelector('[data-toggle-thread-tasks]') &&
          thread.querySelector('.task-checklist-card.is-collapsed')
        ) {
          taskToggleDuplicates.push(thread.getAttribute('data-thread-key') || '')
        }
        const threadClass = thread.getAttribute('class') || ''
        const threadKey = thread.getAttribute('data-thread-key') || ''
        const stateEl = thread.querySelector('.thread-state, .bot-secondary-chat-state')
        const stateClass = stateEl?.getAttribute('class') || ''
        const stateText = (stateEl?.textContent || '').replace(/\s+/g, ' ').trim()
        if (thread.classList.contains('session')) {
          sessionThreads.push({ threadKey, threadClass, stateClass, stateText })
          continue
        }
        const tagEl = thread.querySelector('.thread-legend .thread-worker-tag, .thread-legend .bot-worker-sub-tag')
        workerThreads.push({
          dispatchId: threadKey,
          threadClass,
          stateClass,
          stateText,
          tagText: (tagEl?.textContent || '').replace(/\s+/g, ' ').trim()
        })
      }
      const workerSubLineDispatchIds = Array.from(card.querySelectorAll('.bot-worker-sub-line'))
        .map((line) => line.getAttribute('data-worker-dispatch') || '')
        .filter(Boolean)
      const parentTasksDuplicates = []
      for (const node of card.querySelectorAll('.bot-chat-node')) {
        const nodeKey = node.getAttribute('data-chat-node') || 'chat-node'
        const dupOutsideBar = node.querySelectorAll(
          ':scope > .bot-chat-children .bot-chat-parent-tasks, :scope > .thread.session .thread-tasks-toggle'
        ).length
        if (dupOutsideBar > 0) parentTasksDuplicates.push(nodeKey)
      }
      const activityHead = card.querySelector('.bot-activity-head')
      const activityHeadText = (activityHead?.textContent || '').replace(/\s+/g, ' ').trim()
      const cleanHomeTooltipCount = Array.from(card.querySelectorAll('[title]')).filter((el) =>
        /pós-\/clear|after \/ clear/i.test(el.getAttribute('title') || '')
      ).length
      const legacyClearHintCount =
        cleanHomeTooltipCount + (text.match(/pós-\/clear|after \/ clear/giu) || []).length
      return {
        botId,
        text,
        activeChatIds,
        secondaryChatIds,
        workerThreads,
        sessionThreads,
        taskToggleDuplicates,
        parentTasksDuplicates,
        workerSubLineDispatchIds,
        activityHeadText,
        activityPillCount: card.querySelectorAll('.bot-activity-pill').length,
        scopePillCount: card.querySelectorAll('.bot-scope-count, .bot-scope-fixed').length,
        activityTone: card.getAttribute('data-activity-tone') || '',
        workerLines: card.querySelectorAll('.bot-worker-lines').length,
        delegationSlots: card.querySelectorAll('[data-bot-delegation-slot]').length,
        cleanHomeClassCount: card.querySelectorAll('.bot-clean-home').length,
        cleanHomeTooltipCount,
        legacyClearHintCount,
        hasDelegationPill: Boolean(card.querySelector('.bot-delegation-toggle'))
      }
    })
    const dropdowns = []
    for (const body of document.querySelectorAll('.thread .thread-body')) {
      const thread = body.closest('.thread')
      const dispatchId = thread?.getAttribute('data-thread-key') || ''
      const messageEl = body.querySelector('[data-dom-key^="thread-message:"]')
      const progressEl = body.querySelector('[data-dom-key^="thread-progress:"]')
      const valueOf = (el) => {
        if (!el) return null
        const spans = Array.from(el.children).filter((child) => !child.classList.contains('k'))
        if (spans.length > 0) return spans.map((span) => span.textContent || '').join(' ').trim()
        return (el.textContent || '').replace(/^\s*(Última mensagem|Progresso)\s*/, '').trim()
      }
      dropdowns.push({
        dispatchId,
        open: true,
        messageText: valueOf(messageEl),
        progressText: valueOf(progressEl)
      })
    }
    const isVisible = (el) => {
      const style = getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
        return false
      }
      if (el.getClientRects().length === 0) return false
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    }
    const drawerEl = document.getElementById('drawer')
    let drawer = { open: false }
    if (drawerEl && isVisible(drawerEl)) {
      const doneEl = drawerEl.querySelector('[data-dom-key="drawer-done"]')
      const nextEl = drawerEl.querySelector('[data-dom-key="drawer-next"]')
      const metaEl = drawerEl.querySelector('.drawer-meta')
      const previews = Array.from(drawerEl.querySelectorAll('.drawer-done-preview')).filter(isVisible)
      const liveBadges = Array.from(
        drawerEl.querySelectorAll('[data-telemetry-badge="live"]')
      ).filter(isVisible)
      const partialBadges = Array.from(
        drawerEl.querySelectorAll('[data-telemetry-badge="partial"], .drawer-meta .usage-partial')
      ).filter(isVisible)
      const inspectorTokens = []
      for (const tokensEl of drawerEl.querySelectorAll('.exec-inspector .exec-tokens')) {
        if (!isVisible(tokensEl)) continue
        const segments = Array.from(tokensEl.querySelectorAll('.exec-token-seg')).map((el) =>
          (el.textContent || '').trim()
        )
        inspectorTokens.push({
          text: (tokensEl.textContent || '').replace(/\s+/g, ' ').trim(),
          segments
        })
      }
      const graphNodes = Array.from(drawerEl.querySelectorAll('[data-exec-graph-node]')).map((node) => ({
        id: node.getAttribute('data-exec-graph-node') || '',
        kind: node.getAttribute('data-exec-node-kind') || ''
      }))
      const graphEdges = Array.from(drawerEl.querySelectorAll('[data-exec-graph-edge]')).map((edge) => ({
        id: edge.getAttribute('data-exec-graph-edge') || '',
        kind: edge.getAttribute('data-edge-kind') || ''
      }))
      drawer = {
        open: true,
        doneExpanded: doneEl?.getAttribute('data-drawer-done-state') === 'expanded',
        doneText: (doneEl?.textContent || '').replace(/\s+/g, ' ').trim(),
        previewCount: previews.length,
        nextBannerPresent: Boolean(nextEl),
        nextBannerInsideDone: Boolean(doneEl && nextEl && doneEl.contains(nextEl)),
        runningStatus: Array.from(
          drawerEl.querySelectorAll('.drawer-status-running[data-drawer-status="running"]')
        ).some(isVisible),
        liveTelemetryCount: liveBadges.length,
        partialTelemetryCount: partialBadges.length,
        metaHasPartialUsage: Boolean(
          metaEl &&
            Array.from(metaEl.querySelectorAll('.usage-partial')).some(isVisible)
        ),
        inspectorTokens,
        graphNodes,
        graphEdges
      }
    }
    const baseDelta = []
    for (const selector of [
      '.bot-seg-base',
      '.bot-seg-delta',
      '.rr-bar',
      '.rr-bar-new',
      '.bot-swatch.base',
      '.bot-swatch.new'
    ]) {
      for (const el of document.querySelectorAll(selector)) {
        if (!isVisible(el)) continue
        baseDelta.push({ selector, backgroundColor: getComputedStyle(el).backgroundColor })
      }
    }
    return { cards, dropdowns, drawer, baseDelta }
  })
}

async function collectCssGeometryData(page, viewportLabel, selectors) {
  return page.evaluate(
    ({
      viewport,
      clickableSelectors,
      staticSelectors,
      dashedSelectors,
      hostToolbarSelectors,
      topbarSelectors,
      visibilitySelectors
    }) => {
      const isVisible = (el) => {
        const style = getComputedStyle(el)
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
          return false
        }
        if (el.getClientRects().length === 0) return false
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }
      const labelOf = (el) => {
        const tag = el.tagName ? el.tagName.toLowerCase() : '?'
        const id = el.id ? `#${el.id}` : ''
        const className =
          typeof el.className === 'string' && el.className.trim()
            ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}`
            : ''
        const data =
          el.getAttribute('data-bot-card') ||
          el.getAttribute('data-thread-key') ||
          el.getAttribute('data-copy-dispatch-id') ||
          el.getAttribute('data-dom-key') ||
          ''
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 36)
        return `${tag}${id}${className}${data ? ` [${data}]` : ''}${text ? ` "${text}"` : ''}`
      }
      const rectOf = (el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
      }

      const visibilityElements = []
      for (const selector of visibilitySelectors) {
        for (const el of document.querySelectorAll(selector)) {
          if (!isVisible(el)) continue
          const card = el.closest('.bot-card[data-bot-card]')
          visibilityElements.push({
            viewport,
            selector,
            label: labelOf(el),
            rect: rectOf(el),
            cardRect: card ? rectOf(card) : null,
            viewportWidth: window.innerWidth
          })
        }
      }

      const clickableCursors = []
      for (const selector of clickableSelectors) {
        for (const el of document.querySelectorAll(selector)) {
          if (!isVisible(el)) continue
          clickableCursors.push({
            viewport,
            selector,
            label: labelOf(el),
            cursor: getComputedStyle(el).cursor
          })
        }
      }

      const staticControls = []
      for (const selector of staticSelectors) {
        for (const el of document.querySelectorAll(selector)) {
          if (!isVisible(el)) continue
          const clickableAncestor = el.closest('button, a, [data-open-bot], [data-open-workspace], [data-open-item], [data-open-external], [data-toggle-thread]')
          staticControls.push({
            viewport,
            selector,
            label: labelOf(el),
            tagName: el.tagName,
            cursor: getComputedStyle(el).cursor,
            interactive: Boolean(clickableAncestor)
          })
        }
      }

      const dashedBorders = []
      const seenDashed = new Set()
      for (const selector of dashedSelectors) {
        for (const el of document.querySelectorAll(selector)) {
          if (seenDashed.has(el)) continue
          seenDashed.add(el)
          if (!isVisible(el)) continue
          const style = getComputedStyle(el)
          dashedBorders.push({
            viewport,
            selector,
            label: labelOf(el),
            sides: {
              top: style.borderTopStyle,
              right: style.borderRightStyle,
              bottom: style.borderBottomStyle,
              left: style.borderLeftStyle
            }
          })
        }
      }

      const docEl = document.documentElement
      const overflow = [
        {
          viewport,
          clientWidth: docEl.clientWidth,
          scrollWidth: Math.max(docEl.scrollWidth, document.body ? document.body.scrollWidth : 0),
          innerWidth: window.innerWidth
        }
      ]
      const addOverflowEntry = (selector, el) => {
        if (!el || !isVisible(el)) return
        overflow.push({
          viewport,
          selector,
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          innerWidth: window.innerWidth
        })
      }
      addOverflowEntry('.drawer', document.getElementById('drawer'))
      addOverflowEntry('.drawer-content', document.querySelector('#drawer .drawer-content'))
      addOverflowEntry(
        '.drawer .insights-section',
        document.querySelector('#drawer .insights-section[data-dom-key="drawer-insights"]')
      )
      addOverflowEntry('.drawer .drawer-stage-stepper', document.querySelector('#drawer .drawer-stage-stepper'))
      addOverflowEntry('.drawer .drawer-meta-grid', document.querySelector('#drawer .drawer-meta-grid'))
      addOverflowEntry(
        '.drawer .drawer-participants',
        document.querySelector('#drawer .drawer-participants')
      )
      addOverflowEntry('.drawer .done-participant-stack', document.querySelector('#drawer .done-participant-stack'))
      addOverflowEntry('.drawer .drawer-done', document.querySelector('#drawer [data-dom-key="drawer-done"]'))
      addOverflowEntry('.drawer .exec-handoff', document.querySelector('#drawer .exec-handoff'))
      addOverflowEntry(
        '.drawer .exec-handoff-workers',
        document.querySelector('#drawer .exec-handoff-workers')
      )
      addOverflowEntry('.drawer .insights-audit-head', document.querySelector('#drawer .insights-audit-head'))
      addOverflowEntry('.drawer .exec-dag', document.querySelector('#drawer .exec-dag'))
      addOverflowEntry('.drawer .exec-inspector', document.querySelector('#drawer .exec-inspector'))
      for (const chain of document.querySelectorAll('#drawer .exec-graph-chain')) {
        addOverflowEntry('.drawer .exec-graph-chain', chain)
        for (const chip of chain.querySelectorAll('.exec-graph-chain-chip')) {
          addOverflowEntry('.drawer .exec-graph-chain-chip', chip)
        }
      }
      for (const gantt of document.querySelectorAll('#drawer .exec-graph-gantt')) {
        addOverflowEntry('.drawer .exec-graph-gantt', gantt)
      }
      for (const row of document.querySelectorAll('#drawer .exec-graph-gantt-row')) {
        addOverflowEntry('.drawer .exec-graph-gantt-row', row)
        for (const track of row.querySelectorAll('.exec-graph-gantt-track')) {
          addOverflowEntry('.drawer .exec-graph-gantt-track', track)
        }
      }
      for (const phase of document.querySelectorAll('#drawer .exec-graph-gantt-phase')) {
        addOverflowEntry('.drawer .exec-graph-gantt-phase', phase)
      }
      for (const tooltip of document.querySelectorAll('#drawer .exec-gantt-tooltip')) {
        addOverflowEntry('.drawer .exec-gantt-tooltip', tooltip)
        for (const line of tooltip.querySelectorAll('.exec-gantt-tooltip-line')) {
          addOverflowEntry('.drawer .exec-gantt-tooltip-line', line)
        }
      }
      addOverflowEntry(
        '.drawer .task-checklist-progress',
        document.querySelector('#drawer .task-checklist-progress')
      )
      for (const row of document.querySelectorAll('.thread-row')) {
        addOverflowEntry('.thread-row', row)
      }
      for (const panel of document.querySelectorAll('.thread-chart-panel')) {
        addOverflowEntry('.thread-chart-panel', panel)
      }
      for (const telemetry of document.querySelectorAll('.thread-chart-telemetry')) {
        addOverflowEntry('.thread-chart-telemetry', telemetry)
      }
      for (const chatRow of document.querySelectorAll('.bot-secondary-chat-row')) {
        addOverflowEntry('.bot-secondary-chat-row', chatRow)
      }
      for (const children of document.querySelectorAll('.bot-chat-children')) {
        addOverflowEntry('.bot-chat-children', children)
      }
      for (const selector of topbarSelectors) {
        for (const el of document.querySelectorAll(selector)) {
          addOverflowEntry(selector, el)
        }
      }

      const siblingGroups = []
      const execGraphNodes = []
      const seenContainers = new Set()
      const addGroup = (groupName, container) => {
        if (!container || seenContainers.has(container)) return
        seenContainers.add(container)
        const containerStyle = getComputedStyle(container)
        if (containerStyle.display === 'none' || containerStyle.visibility === 'hidden') return
        const containerRect = container.getBoundingClientRect()
        if (containerRect.width <= 0 || containerRect.height <= 0) return
        const items = []
        for (const child of Array.from(container.children)) {
          const childStyle = getComputedStyle(child)
          if (childStyle.display === 'none' || childStyle.visibility === 'hidden') continue
          const rect = child.getBoundingClientRect()
          if (rect.width <= 0 || rect.height <= 0) continue
          items.push({ label: labelOf(child), position: childStyle.position, rect: rectOf(child) })
        }
        if (items.length < 2) return
        siblingGroups.push({
          viewport,
          group: groupName,
          container: labelOf(container),
          items
        })
      }

      for (const card of document.querySelectorAll('.bot-card[data-bot-card]')) {
        const botId = card.getAttribute('data-bot-card') || ''
        addGroup(`bot-card:${botId}`, card)
        const head = card.querySelector(':scope > .bot-head')
        if (head) {
          addGroup(`bot-head:${botId}`, head)
          addGroup(`bot-head-main:${botId}`, head.querySelector('.pa-id'))
          addGroup(`bot-head-actions:${botId}`, head.querySelector('.bot-actions'))
          const idBlock = head.querySelector('.pa-id')
          if (idBlock) addGroup(`bot-head-text:${botId}`, idBlock.querySelector('.bot-head-text'))
          addGroup(`bot-name-line:${botId}`, head.querySelector('.bot-name-line'))
          addGroup(`bot-chips:${botId}`, head.querySelector('.bot-chips'))
        }
        const compactRow = card.querySelector('.bot-compact-row')
        if (compactRow) {
          addGroup(`bot-compact-row:${botId}`, compactRow)
          addGroup(`bot-compact-toggle:${botId}`, compactRow.querySelector('.bot-compact-toggle'))
        }
        addGroup(`bot-row-foot:${botId}`, card.querySelector(':scope > .bot-row-foot'))
        for (const thread of card.querySelectorAll('.thread')) {
          const threadKey = thread.getAttribute('data-thread-key') || ''
          const threadHead = thread.querySelector(':scope > .thread-head')
          if (!threadHead) continue
          addGroup(`thread-head:${botId}:${threadKey}`, threadHead)
          addGroup(`thread-row-1:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-1'))
          addGroup(`thread-row-2:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-2'))
          addGroup(`thread-row-3:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-3'))
          addGroup(`thread-title-row:${botId}:${threadKey}`, threadHead.querySelector('.thread-title-row'))
          addGroup(`thread-legend:${botId}:${threadKey}`, threadHead.querySelector('.thread-legend'))
          addGroup(`thread-head-meta:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-1 .thread-head-meta'))
          addGroup(`thread-row-2-meta:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-2-meta'))
          addGroup(`thread-row-3-meta:${botId}:${threadKey}`, threadHead.querySelector('.thread-row-3-meta'))
          const chartPanel = thread.querySelector(':scope > .thread-chart-slot > .thread-chart-panel')
          if (chartPanel) {
            addGroup(`thread-chart-panel:${botId}:${threadKey}`, chartPanel)
            addGroup(`thread-chart-telemetry:${botId}:${threadKey}`, chartPanel.querySelector('.thread-chart-telemetry'))
          }
        }
        for (const row of card.querySelectorAll('.bot-secondary-chat-row')) {
          const rowKey = row.getAttribute('data-recent-chat-row') || row.getAttribute('data-chat-parent') || ''
          addGroup(`secondary-chat-row:${botId}:${rowKey}`, row.querySelector('.bot-secondary-chat-main') ?? row)
          addGroup(`secondary-chat-main:${botId}:${rowKey}`, row.querySelector('.bot-secondary-chat-main'))
        }
        for (const children of card.querySelectorAll('.bot-chat-children')) {
          const nodeKey = children.getAttribute('data-chat-children') || ''
          addGroup(`chat-children:${botId}:${nodeKey}`, children)
        }
        for (const selector of visibilitySelectors) {
          let index = 0
          for (const el of card.querySelectorAll(selector)) {
            if (!isVisible(el)) continue
            addGroup(`bot-card-visibility:${selector}:${botId}:${index}`, el)
            index += 1
          }
        }
        for (const popover of card.querySelectorAll('.round-tools-popover')) {
          if (!isVisible(popover)) continue
          addOverflowEntry('.round-tools-popover', popover)
          const chartBlock = popover.closest('.bot-chart-block')
          if (chartBlock && isVisible(chartBlock)) addGroup(`bot-chart-block:${botId}`, chartBlock)
        }
      }
      for (const row of document.querySelectorAll('.pa-row')) {
        if (row.closest('.bot-card[data-bot-card]')) continue
        if (!isVisible(row)) continue
        addGroup(`pa-row:${labelOf(row).slice(0, 60)}`, row)
      }
      for (const selector of hostToolbarSelectors) {
        const container = document.querySelector(selector)
        addOverflowEntry(selector, container)
        if (container) {
          addGroup(selector === '.bots-toolbar' ? 'bots-toolbar' : 'bots-host-filter', container)
        }
      }
      const topbarRoot = document.querySelector('.pa-top')
      if (topbarRoot) {
        addGroup('topbar:pa-top', topbarRoot)
        const topbarLeft = topbarRoot.querySelector('.pa-top-left')
        if (topbarLeft) addGroup('topbar:pa-top-left', topbarLeft)
        const topbarHud = topbarRoot.querySelector('.pa-hud')
        if (topbarHud) addGroup('topbar:pa-hud', topbarHud)
      }
      const topbarDrawers = document.querySelector('.pa-top-drawers')
      if (topbarDrawers) {
        addGroup('topbar:pa-top-drawers', topbarDrawers)
        const topbarNeedsSlot = topbarDrawers.querySelector('.top-header-needs-slot')
        if (topbarNeedsSlot) addGroup('topbar:top-header-needs-slot', topbarNeedsSlot)
      }
      let topbarButtonIndex = 0
      for (const drawerBtn of document.querySelectorAll('.top-drawer-btn')) {
        addGroup(`topbar:top-drawer-btn:${topbarButtonIndex}`, drawerBtn)
        topbarButtonIndex += 1
      }
      const topBarLines = []
      const topbarEl = document.querySelector('.pa-top')
      if (topbarEl && isVisible(topbarEl)) {
        const topbarPartSelectors = [
          '.pa-top-left',
          '.pa-top-left .pa-brand',
          '.pa-top-drawers',
          '.pa-top-drawers .top-drawer-btn',
          '.pa-top-drawers .top-header-needs',
          '.pa-hud',
          '.pa-hud .pa-hud-group',
          '.pa-hud .pa-hud-chip',
          '.pa-hud .pa-hud-sep',
          '.pa-hud .sys-chip',
          '.pa-hud .alerts-snooze'
        ]
        const seenTopbarParts = new Set()
        const elements = []
        for (const selector of topbarPartSelectors) {
          for (const el of topbarEl.querySelectorAll(selector)) {
            if (seenTopbarParts.has(el) || !isVisible(el)) continue
            seenTopbarParts.add(el)
            elements.push({ selector, label: labelOf(el), rect: rectOf(el) })
          }
        }
        topBarLines.push({
          viewport,
          selector: '.pa-top',
          label: labelOf(topbarEl),
          rootRect: rectOf(topbarEl),
          elements
        })
      }

      for (const row of document.querySelectorAll('.done-row')) {
        addGroup(`done-row:${row.getAttribute('data-dom-key') || labelOf(row).slice(0, 40)}`, row.querySelector('.done-row-meta'))
      }
      const drawerEl = document.getElementById('drawer')
      if (drawerEl && isVisible(drawerEl)) {
        addGroup('drawer-content', drawerEl.querySelector('.drawer-content'))
        addGroup('drawer-meta-grid', drawerEl.querySelector('.drawer .drawer-meta-grid'))
        addGroup('drawer-stage-stepper', drawerEl.querySelector('.drawer .drawer-stage-stepper'))
        addGroup('drawer-participants', drawerEl.querySelector('.drawer .drawer-participants'))
        addGroup('drawer-done', drawerEl.querySelector('[data-dom-key="drawer-done"]'))
        addGroup('drawer-done-head', drawerEl.querySelector('.drawer-done-head'))
        addGroup('drawer-task-checklist', drawerEl.querySelector('.task-checklist-card'))
        addGroup('drawer-exec-block', drawerEl.querySelector('[data-dom-key^="exec-block:"]'))
        addGroup('drawer-exec-list', drawerEl.querySelector('.drawer .exec-list'))
        addGroup('drawer-exec-graph', drawerEl.querySelector('.exec-dag'))
        addGroup('drawer-exec-inspector', drawerEl.querySelector('.exec-inspector'))
        for (const graphEl of drawerEl.querySelectorAll('[data-exec-graph]')) {
          if (!isVisible(graphEl)) continue
          const containerRect = rectOf(graphEl)
          const nodeItems = []
          for (const nodeEl of graphEl.querySelectorAll('[data-exec-graph-node]')) {
            if (!isVisible(nodeEl)) continue
            const nodeId = nodeEl.getAttribute('data-exec-graph-node') || ''
            const rect = rectOf(nodeEl)
            execGraphNodes.push({
              viewport,
              selector: '[data-exec-graph-node]',
              nodeId,
              label: labelOf(nodeEl),
              rect,
              containerRect,
              viewportWidth: window.innerWidth
            })
            nodeItems.push({ label: nodeId, position: 'static', rect })
          }
          if (nodeItems.length >= 2) {
            siblingGroups.push({
              viewport,
              group: 'exec-graph-nodes',
              container: labelOf(graphEl),
              items: nodeItems
            })
          }
          for (const chainEl of graphEl.querySelectorAll('.exec-graph-chain')) {
            if (!isVisible(chainEl)) continue
            addGroup(`exec-graph-chain:${labelOf(chainEl).slice(0, 50)}`, chainEl)
            for (const chipEl of chainEl.querySelectorAll('.exec-graph-chain-chip')) {
              if (!isVisible(chipEl)) continue
              addGroup('exec-graph-chain-chips', chipEl)
            }
          }
          for (const ganttEl of graphEl.querySelectorAll('.exec-graph-gantt')) {
            if (!isVisible(ganttEl)) continue
            const ganttWindow = ganttEl.getAttribute('data-exec-gantt-window') || labelOf(ganttEl).slice(0, 40)
            addGroup(`exec-graph-gantt:${ganttWindow}`, ganttEl)
            for (const rowEl of ganttEl.querySelectorAll('.exec-graph-gantt-row')) {
              if (!isVisible(rowEl)) continue
              addGroup('exec-graph-gantt-rows', rowEl)
              const trackEl = rowEl.querySelector('.exec-graph-gantt-track')
              if (trackEl && isVisible(trackEl)) addGroup('exec-graph-gantt-tracks', trackEl)
            }
            for (const phasesEl of graphEl.querySelectorAll('.exec-graph-gantt-phases')) {
              if (!isVisible(phasesEl)) continue
              addGroup(`exec-graph-gantt-phases:${phasesEl.getAttribute('data-exec-gantt-phases') || 'phases'}`, phasesEl)
            }
          }
        }
        for (const handoff of drawerEl.querySelectorAll('.exec-handoff')) {
          const key = handoff.getAttribute('data-exec-handoff') || 'handoff'
          addGroup(`drawer-handoff:${key}`, handoff)
          addGroup(`drawer-handoff-head:${key}`, handoff.querySelector('.exec-handoff-head'))
          addGroup(`drawer-handoff-workers:${key}`, handoff.querySelector('.exec-handoff-workers'))
        }
        for (const row of drawerEl.querySelectorAll('.exec-row')) {
          const key = row.getAttribute('data-exec-dispatch') || labelOf(row).slice(0, 40)
          addGroup(`drawer-exec-row:${key}`, row)
        }
      }
      const drawerGrids = []
      if (drawerEl && isVisible(drawerEl)) {
        const gridEl = drawerEl.querySelector('.drawer .drawer-meta-grid')
        if (gridEl && isVisible(gridEl)) {
          const cards = []
          for (const card of gridEl.querySelectorAll(':scope > .drawer-meta-cell')) {
            if (!isVisible(card)) continue
            cards.push({ label: labelOf(card), rect: rectOf(card) })
          }
          const columns = getComputedStyle(gridEl)
            .gridTemplateColumns.split(/\s+/)
            .filter(Boolean).length
          drawerGrids.push({
            viewport,
            columns,
            containerRect: rectOf(gridEl),
            clientWidth: gridEl.clientWidth,
            scrollWidth: gridEl.scrollWidth,
            cards
          })
        }
      }
      const drawerInsights = document.querySelector('#drawer .insights-section[data-dom-key="drawer-insights"]')
      if (drawerInsights && isVisible(drawerInsights)) {
        addGroup('drawer-insights-section', drawerInsights)
        addGroup('drawer-insights-audit-head', drawerInsights.querySelector('.insights-audit-head'))
        addGroup(
          'drawer-insights-audit-body',
          drawerInsights.querySelector(':scope > .insights-audit-body')
        )
        for (const block of drawerInsights.querySelectorAll(
          ':scope > .insights-block, :scope > .insights-audit-body > .insights-block'
        )) {
          const blockKey = (block.getAttribute('data-dom-key') || 'block').replace(/^drawer-insights-/, '')
          addGroup(`drawer-insights-block:${blockKey}`, block)
          const head = block.querySelector(':scope > .insights-block-head')
          if (head) addGroup(`drawer-insights-head:${blockKey}`, head)
          const triageMeta = block.querySelector(':scope > .insights-triage-meta')
          if (triageMeta) addGroup(`drawer-insights-triage-meta:${blockKey}`, triageMeta)
          for (const list of block.querySelectorAll(
            ':scope > .insights-stage-list, :scope > .insights-skill-list, :scope > .insights-long-list, :scope > .insights-subblock > .insights-long-list, :scope > .insights-time-legend, :scope > .insights-time-bar'
          )) {
            const listKey = (labelOf(list).match(/\.[\w-]+/) || ['list'])[0]
            addGroup(`drawer-insights-list:${blockKey}:${listKey}`, list)
          }
        }
        for (const row of drawerInsights.querySelectorAll('.insights-stage-row')) {
          addGroup(`drawer-insights-stage-row:${labelOf(row).slice(0, 60)}`, row)
        }
        for (const row of drawerInsights.querySelectorAll('.insights-skill-row')) {
          const key = (row.querySelector('.insights-skill-name')?.textContent || labelOf(row)).trim().slice(0, 40)
          addGroup(`drawer-insights-skill-row:${key}`, row)
          addGroup(`drawer-insights-skill-badges:${key}`, row.querySelector('.insights-badges'))
        }
        for (const row of drawerInsights.querySelectorAll('.insights-long-row')) {
          addGroup(`drawer-insights-long-row:${labelOf(row).slice(0, 60)}`, row)
        }
        for (const row of drawerInsights.querySelectorAll('.insights-time-row')) {
          const key = row.getAttribute('data-time-bucket') || labelOf(row).slice(0, 40)
          addGroup(`drawer-insights-time-row:${key}`, row)
        }
        addGroup('drawer-insights-notes', drawerInsights.querySelector('.insights-notes'))
      }

      const participantSteps = []
      for (const containerEl of drawerEl.querySelectorAll('.drawer .drawer-participants[data-participant-count]')) {
        if (!isVisible(containerEl)) continue
        const steps = Array.from(containerEl.querySelectorAll(':scope > .drawer-participant-step'))
        const participantCount = Number(containerEl.getAttribute('data-participant-count')) || 0
        const containerRect = rectOf(containerEl)
        steps.forEach((stepEl, index) => {
          if (!isVisible(stepEl)) return
          const arrowEl = stepEl.querySelector(':scope > .drawer-participant-arrow')
          const chipEl = stepEl.querySelector(':scope > .drawer-participant')
          participantSteps.push({
            viewport,
            container: 'drawer-participants',
            participantCount,
            stepCount: steps.length,
            index,
            label: labelOf(stepEl).slice(0, 60),
            stepRect: rectOf(stepEl),
            containerRect,
            hasArrow: Boolean(arrowEl),
            arrowRect: arrowEl && isVisible(arrowEl) ? rectOf(arrowEl) : null,
            chipRect: chipEl && isVisible(chipEl) ? rectOf(chipEl) : null,
            arrowBeforeChip:
              arrowEl && chipEl
                ? Boolean(
                    arrowEl.compareDocumentPosition(chipEl) & Node.DOCUMENT_POSITION_FOLLOWING
                  )
                : null,
            arrowAfterChip:
              arrowEl && chipEl
                ? Boolean(
                    chipEl.compareDocumentPosition(arrowEl) & Node.DOCUMENT_POSITION_FOLLOWING
                  )
                : null,
            arrowIsLastChild: arrowEl ? stepEl.lastElementChild === arrowEl : null,
            chipInsideStep: chipEl ? stepEl.contains(chipEl) : false
          })
        })
      }

      const insightsTimeBars = []
      for (const barEl of drawerEl.querySelectorAll('.drawer .insights-time-bar')) {
        if (!isVisible(barEl)) continue
        const barRect = rectOf(barEl)
        const segments = Array.from(barEl.querySelectorAll(':scope > .insights-time-seg'))
          .filter(isVisible)
          .map((segEl) => {
            const classList = Array.from(segEl.classList)
            const bucketClass = classList.find((name) => name.startsWith('is-') && name !== 'is-active')
            const declared = parseFloat(segEl.style.width || '')
            const segRect = rectOf(segEl)
            return {
              bucket: bucketClass ? bucketClass.slice(3) : '',
              renderedWidthPct:
                barRect.width > 0 ? (segRect.width / barRect.width) * 100 : NaN,
              styleWidthPct: Number.isFinite(declared) ? declared : NaN,
              title: segEl.getAttribute('title') || ''
            }
          })
        const rows = Array.from(
          drawerEl.querySelectorAll('.drawer .insights-time-row')
        )
          .filter(isVisible)
          .map((rowEl) => ({
            bucket: rowEl.getAttribute('data-time-bucket') || '',
            text: (rowEl.textContent || '').replace(/\s+/g, ' ').trim()
          }))
        insightsTimeBars.push({
          viewport,
          selector: '.drawer .insights-time-bar',
          rect: barRect,
          clientWidth: barEl.clientWidth,
          scrollWidth: barEl.scrollWidth,
          segments,
          rows
        })
      }

      const pipeRows = []
      for (const row of document.querySelectorAll('.pipe-row')) {
        if (!isVisible(row)) continue
        const stage = row.querySelector('.pipe-stage')
        const item = row.querySelector('.pipe-item')
        if (!stage || !item) continue
        const badge = stage.querySelector('.stage-badge') ?? stage
        if (!isVisible(item) || !isVisible(badge)) continue
        pipeRows.push({
          viewport,
          rowKey: row.getAttribute('data-open-item') || row.getAttribute('data-dom-key') || '',
          label: labelOf(row),
          stage: rectOf(stage),
          badge: rectOf(badge),
          item: rectOf(item),
          viewportWidth: window.innerWidth
        })
      }

      const chatChildDots = []
      for (const child of document.querySelectorAll('.bot-chat-child')) {
        if (!isVisible(child)) continue
        const thread = child.querySelector('.thread')
        const visibleDots = Array.from(child.querySelectorAll('.bot-chat-dot')).filter(isVisible)
        chatChildDots.push({
          viewport,
          childKey: child.getAttribute('data-chat-child') || child.getAttribute('data-dom-key') || '',
          selector: '.bot-chat-child',
          dotCount: visibleDots.length,
          workerLinked: Boolean(thread && thread.classList.contains('is-worker-linked')),
          threadClass: thread ? thread.className : '',
          pseudoBeforeDisplay: thread ? getComputedStyle(thread, '::before').display : 'missing'
        })
      }

      const tasksAlignments = []
      for (const bar of document.querySelectorAll('.bot-secondary-chat-row.bot-chat-parent')) {
        if (!isVisible(bar)) continue
        const tasks = bar.querySelector(':scope > .bot-chat-parent-tasks')
        if (!tasks || !isVisible(tasks)) continue
        const node = bar.closest('.bot-chat-node')
        const children = node ? node.querySelector(':scope > .bot-chat-children') : null
        tasksAlignments.push({
          viewport,
          selector: '.bot-chat-parent-tasks',
          label: labelOf(tasks),
          scope: 'parent-bar',
          parentKey: bar.getAttribute('data-chat-parent') || '',
          slot: rectOf(tasks),
          bar: rectOf(bar),
          childrenTop: children && isVisible(children) ? rectOf(children).top : null
        })
      }

      const treeContinuity = []
      for (const node of document.querySelectorAll('.bot-chat-node')) {
        const parentBar = node.querySelector(':scope > .thread.session')
        if (!parentBar || !isVisible(parentBar)) continue
        const children = node.querySelector(':scope > .bot-chat-children')
        if (!children || !isVisible(children)) continue
        treeContinuity.push({
          viewport,
          chatNode: node.getAttribute('data-chat-node') || '',
          parentBarLabel: labelOf(parentBar),
          parentBarRect: rectOf(parentBar),
          childrenLabel: labelOf(children),
          childrenRect: rectOf(children)
        })
      }

      const workerTreeStatus = []
      for (const child of document.querySelectorAll('.bot-chat-child')) {
        if (!isVisible(child)) continue
        const thread = child.querySelector('.thread.is-worker-linked')
        if (!thread || !isVisible(thread)) continue
        const row1 = thread.querySelector('.thread-row-1')
        workerTreeStatus.push({
          viewport,
          childKey: child.getAttribute('data-chat-child') || '',
          threadKey: thread.getAttribute('data-thread-key') || '',
          threadClass: thread.getAttribute('class') || '',
          row1Text: (row1?.textContent || '').replace(/\s+/g, ' ').trim(),
          row2Wait: Boolean(thread.querySelector('.thread-row-2 .thread-review-status.st-wait'))
        })
      }

      const ganttBlocks = []
      const ganttTheme = document.documentElement.getAttribute('data-ui-audit-theme') || ''
      for (const ganttEl of document.querySelectorAll('#drawer .exec-graph-gantt')) {
        if (!isVisible(ganttEl)) continue
        const tooltipEls = Array.from(
          ganttEl.querySelectorAll(':scope > .exec-gantt-tooltip[data-exec-gantt-tooltip="1"]')
        ).filter(isVisible)
        const tooltipEl = tooltipEls[0] ?? null
        let tooltip = null
        if (tooltipEl) {
          const lines = Array.from(tooltipEl.querySelectorAll('.exec-gantt-tooltip-line')).filter(isVisible)
          const occupiedRects = []
          for (const child of Array.from(ganttEl.children)) {
            if (child === tooltipEl || child.tagName === 'TEMPLATE' || !isVisible(child)) continue
            occupiedRects.push({ label: labelOf(child), rect: rectOf(child) })
          }
          tooltip = {
            selector: '.drawer .exec-graph-gantt > .exec-gantt-tooltip',
            nodeId: tooltipEl.getAttribute('data-tooltip-node') || '',
            role: tooltipEl.getAttribute('role') || '',
            ariaLive: tooltipEl.getAttribute('aria-live') || '',
            hasInlineHandler: Array.from(tooltipEl.attributes).some((attr) => /^on/i.test(attr.name)),
            nativeTitle: tooltipEl.hasAttribute('title'),
            rect: rectOf(tooltipEl),
            clientWidth: tooltipEl.clientWidth,
            scrollWidth: tooltipEl.scrollWidth,
            lines: lines.map((line) => ({ label: labelOf(line), rect: rectOf(line) })),
            occupiedRects
          }
        }
        const templates = Array.from(
          ganttEl.querySelectorAll(':scope > template[data-exec-gantt-tooltip-template]')
        )
        const templateKeys = templates.map(
          (template) => template.getAttribute('data-exec-gantt-tooltip-template') || ''
        )
        const nativeTitles = []
        if (ganttEl.hasAttribute('title')) {
          nativeTitles.push({ selector: '.exec-graph-gantt', title: ganttEl.getAttribute('title') || '' })
        }
        for (const titled of ganttEl.querySelectorAll('[title]')) {
          nativeTitles.push({ selector: labelOf(titled), title: titled.getAttribute('title') || '' })
        }
        const bars = []
        for (const bar of ganttEl.querySelectorAll('[data-exec-gantt-bar="1"]')) {
          if (!isVisible(bar)) continue
          const rowEl = bar.closest('[data-exec-gantt-row]')
          const trackEl = bar.closest('.exec-graph-gantt-track')
          const barTextEl = bar.querySelector('.exec-graph-gantt-bar-text')
          const styleWidthMatch = /(?:^|;)\s*width\s*:\s*([\d.]+)%/.exec(bar.getAttribute('style') || '')
          const declaredWidthPct = styleWidthMatch ? Number(styleWidthMatch[1]) : NaN
          const barRect = rectOf(bar)
          const trackRect = trackEl ? rectOf(trackEl) : null
          const geometryWidthPct =
            trackRect && trackRect.width > 0 ? (barRect.width / trackRect.width) * 100 : NaN
          bars.push({
            nodeId: rowEl?.getAttribute('data-exec-gantt-row') || '',
            widthPct: Number.isFinite(declaredWidthPct) ? declaredWidthPct : geometryWidthPct,
            geometryWidthPct,
            hasTextEl: Boolean(barTextEl),
            text: (barTextEl?.textContent ?? bar.textContent ?? '').replace(/\s+/g, ' ').trim(),
            overflow:
              bar.scrollWidth > bar.clientWidth + 1 ||
              (barTextEl ? barTextEl.scrollWidth > barTextEl.clientWidth + 1 : false)
          })
        }
        const labels = []
        for (const rowEl of ganttEl.querySelectorAll(
          '[data-exec-gantt-row], [data-exec-graph-phase]'
        )) {
          if (!isVisible(rowEl)) continue
          const labelEl =
            rowEl.querySelector('.exec-graph-gantt-label') ||
            rowEl.querySelector('.exec-graph-gantt-phase-label')
          if (!labelEl || !isVisible(labelEl)) continue
          const labelText = (labelEl.textContent || '').replace(/\s+/g, ' ').trim()
          labels.push({
            nodeId:
              rowEl.getAttribute('data-exec-gantt-row') ||
              rowEl.getAttribute('data-exec-graph-node') ||
              '',
            text: labelText,
            truncatedAscii: /\d+\.\./.test(labelText)
          })
        }
        ganttBlocks.push({
          viewport,
          theme: ganttTheme,
          selector: '.drawer .exec-graph-gantt',
          label: labelOf(ganttEl),
          rect: rectOf(ganttEl),
          viewportWidth: window.innerWidth,
          rowCount: ganttEl.querySelectorAll('[data-exec-gantt-row]').length,
          templateCount: templates.length,
          templateKeys,
          tooltipCount: tooltipEls.length,
          tooltip,
          nativeTitles,
          bars,
          labels
        })
      }

      return {
        clickableCursors,
        staticControls,
        dashedBorders,
        overflow,
        siblingGroups,
        drawerGrids,
        visibilityElements,
        execGraphNodes,
        pipeRows,
        chatChildDots,
        tasksAlignments,
        treeContinuity,
        workerTreeStatus,
        ganttBlocks,
        participantSteps,
        insightsTimeBars,
        topBarLines
      }
    },
    {
      viewport: viewportLabel,
      clickableSelectors: selectors.clickable,
      staticSelectors: selectors.static ?? STATIC_CONTROL_SELECTORS,
      dashedSelectors: selectors.dashed,
      hostToolbarSelectors: selectors.hostToolbar ?? HOST_FILTER_TOOLBAR_SELECTORS,
      topbarSelectors: selectors.topbar ?? TOPBAR_GEOMETRY_SELECTORS,
      visibilitySelectors: selectors.visibility ?? BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS
    }
  )
}

async function collectLayout(page) {
  return page.evaluate(() => ({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight
  }))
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
  const snapshotBytes = utf8ByteLength(snapshotSerialized)
  const viewportSelectors = {
    clickable: CLICKABLE_CURSOR_SELECTORS,
    static: STATIC_CONTROL_SELECTORS,
    dashed: DASHED_BORDER_SELECTORS,
    hostToolbar: HOST_FILTER_TOOLBAR_SELECTORS,
    topbar: TOPBAR_GEOMETRY_SELECTORS,
    visibility: BOT_CARD_VISIBILITY_GEOMETRY_SELECTORS
  }
  let context = null
  let page = null
  let fatalError = null
  let checks = []
  let themeInfo = null
  let actionsState = null
  let images = []
  let layout = null
  let narrowLayout = null
  let assetInfo = null
  let renderedBotIds = []
  let readyMs = 0
  let screenshotBytes = 0
  let screenshotWidth = 0
  let screenshotHeight = 0
  let clickResult = { ok: false, issues: [{ message: 'bateria de clique não executada' }], warnings: [], results: [] }
  let antiDupResult = { ok: false, issues: [{ message: 'bateria anti-duplicação não executada' }], results: [] }
  let cssResult = { ok: false, issues: [{ message: 'bateria CSS/geometria não executada' }], results: [] }
  let i18nResult = { ok: false, issues: [{ message: 'bateria i18n/payload não executada' }], warnings: [], results: [] }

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

    const clickRun = await runClickProbes(page, scenario.id)
    for (const botId of scenario.setup?.expandCharts ?? []) {
      const toggleSelector = `.bot-card[data-bot-card="${botId}"] [data-bot-chart-toggle]`
      await page.waitForSelector(toggleSelector, { timeout: 5_000 })
      await page.click(toggleSelector)
      await page.waitForSelector(`.bot-card[data-bot-card="${botId}"] .bot-chart-block`, {
        timeout: 5_000
      })
    }
    for (const selector of scenario.setup?.clickAfterProbes ?? []) {
      await page.waitForSelector(selector, { timeout: 5_000 })
      await page.click(selector)
      await page.waitForTimeout(40)
    }
    const roundDetailProbes = await runRoundDetailProbes(
      page,
      scenario.id,
      consoleErrors,
      pageErrors
    )
    clickResult = evaluateClickContract({
      scenarioId: scenario.id,
      probes: [...clickRun.probes, ...roundDetailProbes]
    })
    const antiDupData = await collectAntiDuplicationData(page)
    antiDupResult = evaluateAntiDuplication(antiDupData)

    const visibleText = await page.evaluate(() => document.body.innerText || '')
    i18nResult = evaluateI18nPayload({
      lang: scenario.lang,
      visibleText,
      snapshotBytes,
      limit: SNAPSHOT_BYTE_LIMIT
    })

    const baseViewportLabel = `${scenario.width}px`
    const cssBase = await collectCssGeometryData(page, baseViewportLabel, viewportSelectors)
    const cssViewports = [baseViewportLabel]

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
    layout = await collectLayout(page)
    renderedBotIds = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.bots-grid .bot-card[data-bot-card]')).map(
        (card) => card.getAttribute('data-bot-card') ?? ''
      )
    )
    checks = await evaluateChecks(page, scenario.checks ?? [])
    const finalActions = await page.evaluate(() => {
      const list = Array.isArray(window.__uiAuditActions) ? window.__uiAuditActions : null
      return {
        exists: Boolean(list),
        hasReset: typeof window.__uiAuditResetActions === 'function',
        actions: list
          ? list.map((entry) => ({
              type: entry.type,
              method: entry.method,
              ts: entry.ts,
              payload: entry.payload
            }))
          : []
      }
    })
    actionsState = {
      exists: Boolean(clickRun.health.exists && finalActions.exists),
      hasReset: Boolean(clickRun.health.hasReset && finalActions.hasReset),
      before: clickRun.health.initialMethods.length,
      initialMethods: clickRun.health.initialMethods,
      resetWorked: clickRun.health.allResetWorked,
      resetCount: clickRun.health.resetCount,
      actions: finalActions.actions
    }

    await page
      .waitForFunction(
        () =>
          Array.from(document.querySelectorAll('[data-copy-dispatch-id]')).every(
            (el) => el.dataset.copyBusy !== '1'
          ),
        null,
        { timeout: 2_000 }
      )
      .catch(() => undefined)

    await page.evaluate(() => {
      const drawer = document.getElementById('drawer')
      const target = drawer?.querySelector('.insights-section[data-dom-key="drawer-insights"]')
      if (!drawer || !target) return
      const offset = Math.max(0, target.getBoundingClientRect().top - drawer.getBoundingClientRect().top)
      drawer.scrollTop = Math.max(0, Math.round(drawer.scrollTop + offset - 44))
    })
    await page.waitForTimeout(40)

    fs.mkdirSync(path.dirname(screenshotPath), { recursive: true })
    const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' })
    fs.writeFileSync(screenshotPath, png)
    screenshotBytes = png.length
    const dims = readPngDimensions(png)
    screenshotWidth = dims?.width ?? scenario.width
    screenshotHeight = dims?.height ?? scenario.height

    const cssParts = [cssBase]
    if (scenario.id === 'narrow-vs-wide' && scenario.narrowWidth && scenario.narrowWidth !== scenario.width) {
      await page.setViewportSize({ width: scenario.narrowWidth, height: scenario.height })
      await page.waitForTimeout(80)
      const narrowLabel = `${scenario.narrowWidth}px`
      const cssNarrow = await collectCssGeometryData(page, narrowLabel, viewportSelectors)
      narrowLayout = await collectLayout(page)
      cssViewports.push(narrowLabel)
      cssParts.push(cssNarrow)
    }
    for (const rawWidth of scenario.geometryViewports ?? []) {
      const width = Math.round(Number(rawWidth))
      if (!Number.isFinite(width) || width <= 0) continue
      const label = `${width}px`
      if (cssViewports.includes(label)) continue
      await page.setViewportSize({ width, height: scenario.height })
      await page.waitForTimeout(80)
      const cssExtra = await collectCssGeometryData(page, label, viewportSelectors)
      cssViewports.push(label)
      cssParts.push(cssExtra)
    }
    const drawerViewports = Array.isArray(scenario.drawerViewports) ? scenario.drawerViewports : []
    for (const rawWidth of drawerViewports) {
      const width = Math.round(Number(rawWidth))
      if (!Number.isFinite(width) || width <= 0 || width === scenario.width) continue
      await page.setViewportSize({ width, height: scenario.height })
      await page.waitForTimeout(80)
      const label = `${width}px`
      const cssExtra = await collectCssGeometryData(page, label, viewportSelectors)
      cssViewports.push(label)
      cssParts.push(cssExtra)
    }
    const secondaryPhases = Array.isArray(scenario.secondaryPhases) ? scenario.secondaryPhases : []
    if (secondaryPhases.length > 0) {
      await page.setViewportSize({ width: scenario.width, height: scenario.height })
      await page.waitForTimeout(80)
      for (const phase of secondaryPhases) {
        for (const selector of phase?.clicks ?? []) {
          await page.waitForSelector(selector, { timeout: 5_000 })
          await page.click(selector)
          await page.waitForTimeout(40)
        }
        if (phase?.waitFor) {
          await page.waitForSelector(phase.waitFor, { timeout: 5_000 })
        }
        await page.waitForTimeout(40)
        if (Array.isArray(phase?.checks) && phase.checks.length > 0) {
          checks = [...checks, ...(await evaluateChecks(page, phase.checks))]
        }
        cssParts.push(await collectCssGeometryData(page, baseViewportLabel, viewportSelectors))
      }
      for (const rawWidth of drawerViewports) {
        const width = Math.round(Number(rawWidth))
        if (!Number.isFinite(width) || width <= 0 || width === scenario.width) continue
        await page.setViewportSize({ width, height: scenario.height })
        await page.waitForTimeout(80)
        const label = `${width}px`
        cssParts.push(await collectCssGeometryData(page, label, viewportSelectors))
        if (!cssViewports.includes(label)) cssViewports.push(label)
      }
    }
    const combined = {
      clickableCursors: cssParts.flatMap((part) => part.clickableCursors),
      staticControls: cssParts.flatMap((part) => part.staticControls),
      dashedBorders: cssParts.flatMap((part) => part.dashedBorders),
      overflow: cssParts.flatMap((part) => part.overflow),
      siblingGroups: cssParts.flatMap((part) => part.siblingGroups),
      drawerGrids: cssParts.flatMap((part) => part.drawerGrids ?? []),
      visibilityElements: cssParts.flatMap((part) => part.visibilityElements ?? []),
      execGraphNodes: cssParts.flatMap((part) => part.execGraphNodes ?? []),
      pipeRows: cssParts.flatMap((part) => part.pipeRows ?? []),
      chatChildDots: cssParts.flatMap((part) => part.chatChildDots ?? []),
      tasksAlignments: cssParts.flatMap((part) => part.tasksAlignments ?? []),
      treeContinuity: cssParts.flatMap((part) => part.treeContinuity ?? []),
      workerTreeStatus: cssParts.flatMap((part) => part.workerTreeStatus ?? []),
      ganttBlocks: cssParts.flatMap((part) => part.ganttBlocks ?? []),
      participantSteps: cssParts.flatMap((part) => part.participantSteps ?? []),
      insightsTimeBars: cssParts.flatMap((part) => part.insightsTimeBars ?? []),
      topBarLines: cssParts.flatMap((part) => part.topBarLines ?? [])
    }
    const baseGeometry = evaluateCssGeometry(combined)
    const hostFilterGeometry = evaluateHostFilterGeometry({
      ...combined,
      viewports: scenario.geometryViewports ?? []
    })
    const topbarRequiredViewports = [
      ...new Set([
        ...(scenario.geometryViewports ?? []),
        ...((scenario.secondaryPhases?.length ?? 0) > 0 ? scenario.drawerViewports ?? [] : [])
      ])
    ]
    const topbarGeometry = evaluateTopBarGeometry({
      ...combined,
      viewports: topbarRequiredViewports
    })
    const visibilityViewports = []
    for (const raw of [scenario.width, ...(scenario.geometryViewports ?? [])]) {
      const width = Math.round(Number(raw))
      if (!Number.isFinite(width) || width <= 0) continue
      const label = `${width}px`
      if (!visibilityViewports.includes(label)) visibilityViewports.push(label)
    }
    const visibilityGeometry = evaluateBotCardVisibilityGeometry({
      elements: combined.visibilityElements,
      siblingGroups: combined.siblingGroups,
      selectors: scenario.visibilityGeometrySelectors ?? [],
      viewports: visibilityViewports
    })
    cssResult = {
      ...baseGeometry,
      ok: baseGeometry.ok && hostFilterGeometry.ok && topbarGeometry.ok && visibilityGeometry.ok,
      issues: [
        ...baseGeometry.issues,
        ...hostFilterGeometry.issues,
        ...topbarGeometry.issues,
        ...visibilityGeometry.issues
      ],
      hostFilterGeometry,
      topbarGeometry,
      visibilityGeometry,
      viewports: cssViewports
    }
  } catch (error) {
    fatalError = error instanceof Error ? error.message : String(error)
  } finally {
    if (page) await page.close().catch(() => undefined)
    if (context) await context.close().catch(() => undefined)
  }

  const batteries = {
    'anti-duplication': antiDupResult,
    'click-contract': clickResult,
    'css-geometry': cssResult,
    'i18n-payload': i18nResult
  }
  const scenarioWarnings = [
    ...(clickResult.warnings ?? []).map((warning) => ({ scenarioId: scenario.id, ...warning })),
    ...(i18nResult.warnings ?? []).map((warning) => ({ scenarioId: scenario.id, ...warning }))
  ]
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
      actionsState.initialMethods.includes('snapshot:initial')
  )
  const checksOk = checks.length > 0 && checks.every((check) => check.ok)
  const batteriesOk = BATTERY_IDS.every((batteryId) => batteries[batteryId]?.ok === true)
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
    snapshotBytes < SNAPSHOT_BYTE_LIMIT &&
    batteriesOk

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
    nowMs: scenario.nowMs,
    nowBrt: formatBrtDateTime(scenario.nowMs),
    snapshotBytes,
    snapshotWithinLimit: snapshotBytes < SNAPSHOT_BYTE_LIMIT,
    readyMs,
    durationMs: Math.round(performance.now() - startedAt),
    screenshot: screenshotRel,
    screenshotBytes,
    screenshotWidth,
    screenshotHeight,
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
    narrowLayout,
    expectedBotIds: scenario.expectedBotIds,
    renderedBotIds,
    expectedBotsOk,
    checks: {
      ok: checksOk,
      results: checks
    },
    actions: actionsState,
    actionsOk,
    batteries,
    warnings: scenarioWarnings
  }
}

function printScenarioSummary(result) {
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
