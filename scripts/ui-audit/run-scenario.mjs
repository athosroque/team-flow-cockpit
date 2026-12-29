import fs from 'node:fs'
import path from 'node:path'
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
  evaluateFocusModeGeometry,
  evaluateHostFilterGeometry,
  evaluateI18nPayload,
  evaluateTopBarGeometry,
  formatBrtDateTime,
  utf8ByteLength
} from '../ui-audit-checks.mjs'
import { NARROW_WIDTH, SNAPSHOT_BYTE_LIMIT, WIDE_WIDTH } from '../ui-audit-fixtures.mjs'
import { readPngDimensions } from '../ui-audit-mosaic.mjs'
import {
  collectAntiDuplicationData,
  evaluateChecks,
  runClickProbes,
  runRoundDetailProbes
} from './collect-clicks.mjs'
import { collectCssGeometryData, collectLayout } from './collect-geometry.mjs'
import { THEME_BACKGROUNDS } from './server.mjs'

export async function runScenario(browser, origin, scenario, outDir) {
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
    const localStorageSeed = scenario.setup?.localStorage
    if (localStorageSeed && typeof localStorageSeed === 'object') {
      const entries = Object.entries(localStorageSeed).filter(
        ([key, value]) => typeof key === 'string' && key.length > 0 && typeof value === 'string'
      )
      if (entries.length > 0) {
        await page.addInitScript((seedEntries) => {
          try {
            for (const [key, value] of seedEntries) window.localStorage.setItem(key, value)
          } catch {}
        }, entries)
      }
    }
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
      drawerEdgeElements: cssParts.flatMap((part) => part.drawerEdgeElements ?? []),
      visibilityElements: cssParts.flatMap((part) => part.visibilityElements ?? []),
      execGraphNodes: cssParts.flatMap((part) => part.execGraphNodes ?? []),
      pipeRows: cssParts.flatMap((part) => part.pipeRows ?? []),
      chatChildDots: cssParts.flatMap((part) => part.chatChildDots ?? []),
      tasksAlignments: cssParts.flatMap((part) => part.tasksAlignments ?? []),
      treeContinuity: cssParts.flatMap((part) => part.treeContinuity ?? []),
      workerTreeStatus: cssParts.flatMap((part) => part.workerTreeStatus ?? []),
      ganttBlocks: cssParts.flatMap((part) => part.ganttBlocks ?? []),
      inspectorStates: cssParts.flatMap((part) => part.inspectorStates ?? []),
      participantSteps: cssParts.flatMap((part) => part.participantSteps ?? []),
      insightsTimeBars: cssParts.flatMap((part) => part.insightsTimeBars ?? []),
      topBarLines: cssParts.flatMap((part) => part.topBarLines ?? []),
      focusModeGeometry: cssParts.flatMap((part) => part.focusModeGeometry ?? [])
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
    const focusModeGeometry = evaluateFocusModeGeometry({
      entries: combined.focusModeGeometry,
      viewports: visibilityViewports,
      theme: scenario.theme,
      requireFullCoverage: scenario.focusModeAudit === true
    })
    cssResult = {
      ...baseGeometry,
      ok:
        baseGeometry.ok &&
        hostFilterGeometry.ok &&
        topbarGeometry.ok &&
        visibilityGeometry.ok &&
        focusModeGeometry.ok,
      issues: [
        ...baseGeometry.issues,
        ...hostFilterGeometry.issues,
        ...topbarGeometry.issues,
        ...visibilityGeometry.issues,
        ...focusModeGeometry.issues
      ],
      hostFilterGeometry,
      topbarGeometry,
      visibilityGeometry,
      focusModeGeometry,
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
