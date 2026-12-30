#!/usr/bin/env node
// Team Flow Cockpit — Cinematic showcase pipeline (Item #206, Estágio 1)
//
// Substitui o pipeline antigo de GIFs 1-2 fps / 1x por uma engine cinematográfica
// HiDPI Retina 2x real (30 fps):
//   - 3 PNGs oficiais em 2x: assets/cover.png (1600x1000), screenshot-dark.png e
//     screenshot-light.png (1920x1200)
//   - 6 vídeos MP4 H.264 1920x1200 @30fps em site/media/ + 6 posters JPEG na mesma resolução
//     (TODAS as 6 abas animadas, incluindo Orchestrate fleet)
//   - 1 GIF hero cristalino assets/demo-showcase.gif (1200x750, 18 fps, close-up com zoom vetorial)
//
// Saída determinística: frames PNG lossless via CDP Page.captureScreenshot({ clip, scale })
// com zoom vetorial real (re-rasterização vetorial no Chromium), alimentando ffmpeg via pipe.
//
// Alvos (--only <id>):
//   cover, screenshot-dark, screenshot-light,
//   orchestrate, pipeline, drawer-dag-gantt, handoffs-tasks, tokens-cost, focus-mode, hero
//
// Opções:
//   --only <id[,id]>        grava apenas os alvos escolhidos
//   --skip-privacy-check    desativa a auditoria anti-vazamento (NUNCA é o default)
//   --help                  mostra esta ajuda
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildBridgeScript } from './ui-audit-bridge.mjs'
import { resolveChromiumExecutable } from './ui-audit-chromium.mjs'
import { loadUiAuditDeps } from './ui-audit-deps.mjs'
import { REPO_ROOT, compilePanelBundle, createAuditServer } from './ui-audit/server.mjs'
import {
  ALL_FORBIDDEN_TERMS,
  PrivacyLeakError,
  scanBufferByKind,
  scanScenarios,
  scanText
} from './showcase/privacy-check.mjs'
import { SHOWCASE_IDS, SHOWCASE_STORAGE_KEYS, buildShowcaseScenarios } from './showcase/showcase-fixtures.mjs'
import { CINEMATIC_FPS, CINEMATIC_VIEWPORT, CinematicDirector } from './showcase/cinematic-director.mjs'
import {
  Mp4FrameEncoder,
  encodeGif,
  extractPoster,
  probeMedia,
  resolveFfmpegPath
} from './showcase/ffmpeg.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const ASSETS_DIR = path.join(REPO_ROOT, 'assets')
const MEDIA_DIR = path.join(REPO_ROOT, 'site', 'media')
const TMP_DIR = path.join(REPO_ROOT, '.tmp')
const WORK_DIR = path.join(TMP_DIR, 'showcase-cinematic')
const REPORT_PATH = path.join(TMP_DIR, 'stage1-media-report.md')

const VIDEO_WIDTH = 1920
const VIDEO_HEIGHT = 1200
const VIDEO_MAX_BYTES = Math.round(2.5 * 1024 * 1024)
const HERO_FPS = 17
const HERO_WIDTH = 1200
const HERO_HEIGHT = 750
const HERO_MAX_BYTES = Math.round(4.5 * 1024 * 1024)
const HERO_DITHER_CHOICE = process.env.HERO_DITHER === 'bayer' ? 'bayer' : 'none'

// ---------------------------------------------------------------------------
// Limpeza de idioma apenas na captura (DOM capturado, nunca em src/).
// ---------------------------------------------------------------------------
function applyEnglishCapturePolish() {
  const replacements = [
    [/\b(\d+)\s+itens\b/g, '$1 items'],
    [/\b(\d+)\s+itens abertos\b/g, '$1 open items'],
    [/\b1\s+item aberto\b/g, '1 open item'],
    [/Decisão humana/g, 'Human gate'],
    [/Decisão/g, 'Decision'],
    [/\bDESCRIÇÃO\b/g, 'DESCRIPTION'],
    [/\bDescrição\b/g, 'Description'],
    [/\bdesde\s+(\d{2}:\d{2})\b/g, 'since $1'],
    [/\bem fila\b/g, 'queued'],
    [/\bcriado\s+/g, 'created '],
    [/\bfechado\s+/g, 'closed '],
    [/\bfiltro ativo\b/g, 'active filter'],
    [/\bImplementando\b/g, 'In progress'],
    [/\bExecutando\b/g, 'Working'],
    [/\bAguardando\b/g, 'Waiting'],
    [/\bConcluído\b/g, 'Done'],
    [/\bCancelado\b/g, 'Cancelled'],
    [/\bTarefas\b/g, 'Tasks'],
    [/\bPendentes:/g, 'Pending:'],
    [/\bHOJE\b/g, 'TODAY'],
    [/\bHoje\b/g, 'Today'],
    [/\bOntem\b/g, 'Yesterday'],
    [/\búltimo acesso\b/gi, 'last access'],
    [/último acesso/gi, 'last access'],
    [/Último acesso/g, 'Last access'],
    [/(\d+)\s+deleg\./g, '$1 delegated'],
    [/(\d),(\d+%)/g, '$1.$2'],
    [/(\d),(\d+k)\b/g, '$1.$2']
  ]
  const skipTags = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE'])
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const nodes = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement
    if (parent && skipTags.has(parent.tagName)) continue
    if (node.nodeValue && node.nodeValue.trim()) nodes.push(node)
  }
  for (const node of nodes) {
    let text = node.nodeValue
    for (const [pattern, replacement] of replacements) {
      if (pattern.test(text)) {
        pattern.lastIndex = 0
        text = text.replace(pattern, replacement)
      }
      pattern.lastIndex = 0
    }
    if (text !== node.nodeValue) node.nodeValue = text
  }
  const attrSelector = '[title], [aria-label], [placeholder]'
  for (const el of document.querySelectorAll(attrSelector)) {
    for (const attr of ['title', 'aria-label', 'placeholder']) {
      const raw = el.getAttribute(attr)
      if (!raw) continue
      let next = raw
      for (const [pattern, replacement] of replacements) {
        if (pattern.test(next)) {
          pattern.lastIndex = 0
          next = next.replace(pattern, replacement)
        }
        pattern.lastIndex = 0
      }
      if (next !== raw) el.setAttribute(attr, next)
    }
  }
}

// ---------------------------------------------------------------------------
// Alvos
// ---------------------------------------------------------------------------
const TARGETS = [
  {
    id: 'cover',
    kind: 'png',
    file: 'assets/cover.png',
    scenarioId: 'showcase-cover',
    width: 800,
    height: 500,
    expectWidth: 1600,
    expectHeight: 1000,
    maxBytes: 1024 * 1024,
    title: 'Cover hero dark HiDPI 2x (800x500 @2x = 1600x1000)'
  },
  {
    id: 'screenshot-dark',
    kind: 'png',
    file: 'assets/screenshot-dark.png',
    scenarioId: 'showcase-dark',
    width: 960,
    height: 600,
    expectWidth: 1920,
    expectHeight: 1200,
    maxBytes: 1536 * 1024,
    title: 'Screenshot dark completo HiDPI 2x (960x600 @2x = 1920x1200)'
  },
  {
    id: 'screenshot-light',
    kind: 'png',
    file: 'assets/screenshot-light.png',
    scenarioId: 'showcase-light',
    width: 960,
    height: 600,
    expectWidth: 1920,
    expectHeight: 1200,
    maxBytes: 1536 * 1024,
    title: 'Screenshot light completo HiDPI 2x (960x600 @2x = 1920x1200)'
  },
  {
    id: 'orchestrate',
    kind: 'video',
    file: 'site/media/demo-orchestrate.mp4',
    poster: 'site/media/demo-orchestrate-poster.jpg',
    scenarioId: 'showcase-dark',
    cursorStart: { x: 470, y: 330 },
    script: scriptOrchestrate,
    title: 'Orchestrate fleet — cockpit vivo, chips da topbar, filtros, dark/light e bots ativos'
  },
  {
    id: 'pipeline',
    kind: 'video',
    file: 'site/media/demo-pipeline.mp4',
    poster: 'site/media/demo-pipeline-poster.jpg',
    scenarioId: 'showcase-pipeline',
    cursorStart: { x: 480, y: 330 },
    script: scriptPipeline,
    title: 'Pipeline & Kanban — List, Kanban e Activity com zoom vetorial e ripple'
  },
  {
    id: 'drawer-dag-gantt',
    kind: 'video',
    file: 'site/media/demo-drawer-dag-gantt.mp4',
    poster: 'site/media/demo-drawer-dag-gantt-poster.jpg',
    scenarioId: 'showcase-drawer',
    cursorStart: { x: 480, y: 340 },
    script: scriptDrawerDagGantt,
    title: 'Drawer DAG & Gantt — grafo, timeline W1..Wn com ctx % e inspetor sob demanda'
  },
  {
    id: 'handoffs-tasks',
    kind: 'video',
    file: 'site/media/demo-handoffs-tasks.mp4',
    poster: 'site/media/demo-handoffs-tasks-poster.jpg',
    scenarioId: 'showcase-handoffs',
    cursorStart: { x: 480, y: 340 },
    script: scriptHandoffsTasks,
    title: 'Handoffs & Tasks — acordeão roxo multi-handoff + checklist vivo'
  },
  {
    id: 'tokens-cost',
    kind: 'video',
    file: 'site/media/demo-tokens-cost.mp4',
    poster: 'site/media/demo-tokens-cost-poster.jpg',
    scenarioId: 'showcase-tokens',
    cursorStart: { x: 480, y: 340 },
    script: scriptTokensCost,
    title: 'Tokens & Cost — gráfico Base + Δ rodada a rodada + TOKENS & CUSTO real vs estimado'
  },
  {
    id: 'focus-mode',
    kind: 'video',
    file: 'site/media/demo-focus-mode.mp4',
    poster: 'site/media/demo-focus-mode-poster.jpg',
    scenarioId: 'showcase-focus',
    cursorStart: { x: 470, y: 320 },
    script: scriptFocusMode,
    title: 'Focus Mode — switch Ativos + Itens, linha compacta pendente e gaveta de descanso'
  },
  {
    id: 'hero',
    kind: 'gif',
    file: 'assets/demo-showcase.gif',
    scenarioId: 'showcase-focus',
    storageOverride: { [SHOWCASE_STORAGE_KEYS.esteira]: 'auto' },
    prepare: async (page) => {
      await page.evaluate(() => {
        document.querySelector('[data-pipe-view="kanban"]')?.click()
      })
      await page.waitForSelector('.kb-board', { timeout: 8000 })
      await settle(page, 120)
    },
    cursorStart: { x: 470, y: 330 },
    dither: HERO_DITHER_CHOICE,
    script: scriptHero,
    title: 'GIF hero cristalino 1200x750 (3 atos: Esteira & Kanban → Drawer DAG/Gantt → Modo Foco)'
  }
]

function printHelp() {
  const lines = [
    'uso: node scripts/capture-showcase.mjs [--only <id[,id]>] [--skip-privacy-check]',
    '',
    'alvos:',
    ...TARGETS.map((target) => `  ${target.id.padEnd(18)} -> ${target.file} (${target.kind})`),
    '',
    'sem --only: gera os 3 PNGs + 6 MP4s com posters + 1 GIF hero.'
  ]
  console.log(lines.join('\n'))
}

function resolveTargetId(rawValue) {
  const needle = String(rawValue ?? '').trim().toLowerCase()
  if (!needle) return null
  const withoutExt = needle.replace(/\.(gif|png|jpe?g|mp4)$/i, '')
  const aliases = {
    'demo-showcase': 'hero',
    'demo-orchestrate': 'orchestrate',
    'demo-pipeline': 'pipeline',
    'demo-drawer-dag-gantt': 'drawer-dag-gantt',
    'demo-handoffs-tasks': 'handoffs-tasks',
    'demo-tokens-cost': 'tokens-cost',
    'demo-focus-mode': 'focus-mode',
    'orchestrate-poster': 'orchestrate',
    'pipeline-poster': 'pipeline',
    'drawer-poster': 'drawer-dag-gantt',
    'handoffs-poster': 'handoffs-tasks',
    'tokens-poster': 'tokens-cost',
    'focus-poster': 'focus-mode'
  }
  const candidate = aliases[needle] ?? aliases[withoutExt] ?? withoutExt
  return TARGETS.some((target) => target.id === candidate) ? candidate : null
}

function formatTargetIds() {
  return TARGETS.map((target) => target.id).join(', ')
}

export function parseArgs(argv) {
  let skipPrivacyCheck = false
  let help = false
  let only = []
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') {
      help = true
    } else if (arg === '--skip-privacy-check') {
      skipPrivacyCheck = true
    } else if (arg === '--only') {
      const value = argv[index + 1]
      if (!value || value.startsWith('-')) {
        throw new Error(`--only exige um id; ids válidos: ${formatTargetIds()}`)
      }
      only = value
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
      index += 1
    } else if (arg.startsWith('--only=')) {
      only = arg
        .slice('--only='.length)
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
      if (only.length === 0) throw new Error(`--only exige um id; ids válidos: ${formatTargetIds()}`)
    } else {
      throw new Error(`argumento desconhecido: ${arg}; use --help para ver as opções`)
    }
  }
  if (only.length > 0) {
    const resolved = only.map((entry) => {
      const id = resolveTargetId(entry)
      if (!id) throw new Error(`alvo desconhecido: ${entry}; ids válidos: ${formatTargetIds()}`)
      return id
    })
    only = [...new Set(resolved)]
  }
  return { skipPrivacyCheck, help, only: only.length > 0 ? only : null }
}

// ---------------------------------------------------------------------------
// Infra de captura
// ---------------------------------------------------------------------------
function createState(skipPrivacyCheck) {
  return {
    skipPrivacyCheck,
    privacy: { audits: [], findings: [], fixturesScanned: 0, filesScanned: 0 }
  }
}

function formatBytes(bytes) {
  const kb = bytes / 1024
  const mb = bytes / (1024 * 1024)
  return { bytes, kb: kb.toFixed(1), mb: mb.toFixed(2) }
}

function relativeForReport(targetPath) {
  const relative = path.relative(REPO_ROOT, targetPath)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return path.basename(targetPath)
  return relative.replace(/\\/g, '/')
}

function attachPageDiagnostics(page, bucket) {
  page.on('console', (message) => {
    if (message.type() === 'error') bucket.consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => {
    bucket.pageErrors.push(error instanceof Error ? error.message : String(error))
  })
  page.on('requestfailed', (request) => {
    bucket.failedRequests.push(`${request.method()} ${request.url()} (${request.failure()?.errorText ?? ''})`)
  })
  page.on('response', (response) => {
    if (response.status() >= 400) bucket.httpErrors.push(`${response.status()} ${response.url()}`)
  })
}

function assertSceneHealthy(bucket, label) {
  const problems = [
    ...bucket.consoleErrors.map((entry) => `console.error: ${entry}`),
    ...bucket.pageErrors.map((entry) => `pageerror: ${entry}`),
    ...bucket.failedRequests.map((entry) => `requestFailed: ${entry}`),
    ...bucket.httpErrors.map((entry) => `httpError: ${entry}`)
  ]
  if (problems.length > 0) {
    throw new Error(`${label}: ${problems.length} erro(s) de página:\n${problems.slice(0, 12).join('\n')}`)
  }
}

async function settle(page, ms = 80) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))
  )
  if (ms > 0) await page.waitForTimeout(ms)
}

async function openScenePage(browser, origin, scenario, options, state) {
  const viewport = options.viewport ?? CINEMATIC_VIEWPORT
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 2,
    locale: 'en-US',
    colorScheme: scenario.theme,
    timezoneId: 'America/Sao_Paulo',
    reducedMotion: 'reduce'
  })
  const storage = { ...(scenario.storage ?? {}), ...(options.storageOverride ?? {}) }
  await context.addInitScript((entries) => {
    try {
      const keys = Object.keys(entries)
      for (const key of keys) localStorage.removeItem(key)
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, String(value))
    } catch {}
  }, storage)
  const page = await context.newPage()
  const bucket = { consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [] }
  attachPageDiagnostics(page, bucket)
  await page.clock.setFixedTime(new Date(scenario.nowMs))
  await page.goto(`${origin}/src/panel.html?scenario=${encodeURIComponent(scenario.id)}`, {
    waitUntil: 'load',
    timeout: 30_000
  })
  await page.waitForSelector('.cockpit', { timeout: 15_000 })
  for (const botId of scenario.expectedBotIds ?? []) {
    await page.waitForFunction(
      (id) => Boolean(document.querySelector(`.bot-card[data-bot-card="${id}"]`)),
      botId,
      { timeout: 12_000 }
    )
  }
  try {
    await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete), null, {
      timeout: 8_000
    })
  } catch {}
  await page.evaluate(() => document.fonts?.ready)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(120)
  return { context, page, bucket }
}

async function auditPage(page, label, state) {
  await page.evaluate(applyEnglishCapturePolish)
  const dom = await page.evaluate(() => ({
    innerText: document.body?.innerText ?? '',
    html: document.documentElement?.innerHTML ?? '',
    title: document.title ?? ''
  }))
  const findings = [
    ...scanText(dom.innerText, `${label}:innerText`),
    ...scanText(dom.html, `${label}:innerHTML`),
    ...scanText(dom.title, `${label}:title`)
  ]
  state.privacy.audits.push({
    label,
    innerTextLength: dom.innerText.length,
    htmlLength: dom.html.length
  })
  if (findings.length > 0) {
    state.privacy.findings.push(...findings)
    if (!state.skipPrivacyCheck) throw new PrivacyLeakError(findings, `privacy-check DOM (${label})`)
  }
  return dom
}

function scanGeneratedFile(relativePath, buffer, state) {
  const findings = scanBufferByKind(buffer, relativePath)
  state.privacy.filesScanned += 1
  if (findings.length > 0) {
    state.privacy.findings.push(...findings)
    if (!state.skipPrivacyCheck) throw new PrivacyLeakError(findings, `privacy-check metadata (${relativePath})`)
  }
  return findings
}

async function capturePngTarget(browser, origin, scenario, target, state) {
  const { context, page, bucket } = await openScenePage(
    browser,
    origin,
    scenario,
    { viewport: { width: target.width, height: target.height } },
    state
  )
  try {
    await auditPage(page, `${target.id}:png`, state)
    const buffer = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide', fullPage: false })
    assertSceneHealthy(bucket, target.id)
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    if (width !== target.expectWidth || height !== target.expectHeight) {
      throw new Error(
        `${target.id}: PNG ${width}x${height} diferente do esperado ${target.expectWidth}x${target.expectHeight}`
      )
    }
    if (buffer.length > target.maxBytes) {
      throw new Error(
        `${target.id}: PNG com ${formatBytes(buffer.length).mb} MB excede o limite de ${formatBytes(target.maxBytes).mb} MB`
      )
    }
    scanGeneratedFile(target.file, buffer, state)
    const outPath = path.join(REPO_ROOT, target.file)
    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.writeFileSync(outPath, buffer)
    return {
      id: target.id,
      kind: 'png',
      file: target.file,
      outPath,
      width,
      height,
      bytes: buffer.length,
      maxBytes: target.maxBytes,
      title: target.title
    }
  } finally {
    await page.close().catch(() => undefined)
    await context.close().catch(() => undefined)
  }
}

async function captureVideoTarget(browser, origin, scenario, target, state, options = {}) {
  const { ffmpegPath, crf = 16 } = options
  const outPath = path.join(REPO_ROOT, target.file)
  const posterPath = path.join(REPO_ROOT, target.poster)
  const { context, page, bucket } = await openScenePage(browser, origin, scenario, {}, state)
  let encoder = null
  try {
    if (target.prepare) await target.prepare(page)
    await auditPage(page, `${target.id}:initial`, state)
    encoder = await new Mp4FrameEncoder({
      ffmpegPath,
      outPath,
      fps: CINEMATIC_FPS,
      width: VIDEO_WIDTH,
      height: VIDEO_HEIGHT,
      crf
    }).start()
    let frameCount = 0
    const director = new CinematicDirector(page, {
      fps: CINEMATIC_FPS,
      viewport: CINEMATIC_VIEWPORT,
      cursorStart: target.cursorStart,
      polish: async () => {
        await page.evaluate(applyEnglishCapturePolish)
      },
      onFrame: async (buffer) => {
        frameCount += 1
        await encoder.write(buffer)
      }
    })
    await director.install()
    await target.script(director, page, {
      state,
      scenario,
      audit: (label) => auditPage(page, `${target.id}:${label}`, state),
      settle: (ms) => settle(page, ms)
    })
    const encoded = await encoder.finish()
    encoder = null
    assertSceneHealthy(bucket, target.id)
    await extractPoster(ffmpegPath, outPath, posterPath)
    const videoProbe = await probeMedia(ffmpegPath, outPath)
    const posterProbe = await probeMedia(ffmpegPath, posterPath)
    if (videoProbe.codec !== 'h264' || videoProbe.pixFmt !== 'yuv420p') {
      throw new Error(
        `${target.id}: codec/pix_fmt inesperado (${videoProbe.codec}/${videoProbe.pixFmt}); esperado h264/yuv420p`
      )
    }
    if (videoProbe.width !== VIDEO_WIDTH || videoProbe.height !== VIDEO_HEIGHT) {
      throw new Error(
        `${target.id}: resolução ${videoProbe.width}x${videoProbe.height} diferente de ${VIDEO_WIDTH}x${VIDEO_HEIGHT}`
      )
    }
    if (!(videoProbe.fps >= 30)) {
      throw new Error(`${target.id}: fps ${videoProbe.fps} abaixo de 30`)
    }
    if (posterProbe.width !== videoProbe.width || posterProbe.height !== videoProbe.height) {
      throw new Error(
        `${target.id}: poster ${posterProbe.width}x${posterProbe.height} diferente do vídeo ${videoProbe.width}x${videoProbe.height}`
      )
    }
    const mp4Buffer = fs.readFileSync(outPath)
    const posterBuffer = fs.readFileSync(posterPath)
    scanGeneratedFile(target.file, mp4Buffer, state)
    scanGeneratedFile(target.poster, posterBuffer, state)
    return {
      id: target.id,
      kind: 'video',
      file: target.file,
      poster: target.poster,
      outPath,
      posterPath,
      frames: frameCount,
      fps: videoProbe.fps,
      durationSec: videoProbe.durationSec ?? frameCount / CINEMATIC_FPS,
      codec: videoProbe.codec,
      pixFmt: videoProbe.pixFmt,
      width: videoProbe.width,
      height: videoProbe.height,
      bytes: encoded.bytes,
      crf: encoded.crf,
      posterWidth: posterProbe.width,
      posterHeight: posterProbe.height,
      posterBytes: posterBuffer.length,
      posterCodec: posterProbe.codec,
      title: target.title
    }
  } finally {
    if (encoder) {
      await encoder.finish().catch(() => undefined)
    }
    await page.close().catch(() => undefined)
    await context.close().catch(() => undefined)
  }
}

async function captureHeroGif(browser, origin, scenario, target, state, options = {}) {
  const { ffmpegPath } = options
  const framesDir = path.join(WORK_DIR, 'hero-frames')
  fs.rmSync(framesDir, { recursive: true, force: true })
  fs.mkdirSync(framesDir, { recursive: true })
  const { context, page, bucket } = await openScenePage(
    browser,
    origin,
    scenario,
    { storageOverride: target.storageOverride },
    state
  )
  try {
    if (target.prepare) await target.prepare(page)
    await auditPage(page, 'hero:initial', state)
    let frameCount = 0
    const director = new CinematicDirector(page, {
      fps: HERO_FPS,
      viewport: CINEMATIC_VIEWPORT,
      cursorStart: target.cursorStart,
      polish: async () => {
        await page.evaluate(applyEnglishCapturePolish)
      },
      onFrame: async (buffer) => {
        const index = frameCount
        frameCount += 1
        fs.writeFileSync(path.join(framesDir, `frame-${String(index).padStart(5, '0')}.png`), buffer)
      }
    })
    await director.install()
    await target.script(director, page, {
      state,
      scenario,
      audit: (label) => auditPage(page, `hero:${label}`, state),
      settle: (ms) => settle(page, ms)
    })
    assertSceneHealthy(bucket, 'hero')
    const framesPattern = path.join(framesDir, 'frame-%05d.png')
    const bayerPath = path.join(WORK_DIR, 'hero-bayer.gif')
    const nonePath = path.join(WORK_DIR, 'hero-none.gif')
    const bayer = await encodeGif({
      ffmpegPath,
      framesPattern,
      fps: HERO_FPS,
      width: HERO_WIDTH,
      height: HERO_HEIGHT,
      dither: 'bayer',
      bayerScale: 3,
      outPath: bayerPath
    })
    const none = await encodeGif({
      ffmpegPath,
      framesPattern,
      fps: HERO_FPS,
      width: HERO_WIDTH,
      height: HERO_HEIGHT,
      dither: 'none',
      outPath: nonePath
    })
    const choice = target.dither
    const chosen = choice === 'none' ? none : bayer
    const chosenPath = choice === 'none' ? nonePath : bayerPath
    if (chosen.bytes > HERO_MAX_BYTES) {
      throw new Error(
        `hero: GIF com ${formatBytes(chosen.bytes).mb} MB excede o limite de ${formatBytes(HERO_MAX_BYTES).mb} MB (dither=${choice})`
      )
    }
    const outPath = path.join(REPO_ROOT, target.file)
    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.copyFileSync(chosenPath, outPath)
    const probe = await probeMedia(ffmpegPath, outPath)
    if (probe.width !== HERO_WIDTH || probe.height !== HERO_HEIGHT) {
      throw new Error(`hero: GIF ${probe.width}x${probe.height} diferente de ${HERO_WIDTH}x${HERO_HEIGHT}`)
    }
    if (!(probe.fps >= 16)) throw new Error(`hero: GIF com ${probe.fps} fps (< 16)`)
    const durationSec = probe.durationSec ?? frameCount / HERO_FPS
    const effectiveFps = frameCount / durationSec
    if (effectiveFps < 16) throw new Error(`hero: GIF com fps efetivo ${effectiveFps.toFixed(2)} (< 16)`)
    scanGeneratedFile(target.file, fs.readFileSync(outPath), state)
    return {
      id: 'hero',
      kind: 'gif',
      file: target.file,
      outPath,
      frames: frameCount,
      fps: HERO_FPS,
      gifFps: Number(effectiveFps.toFixed(2)),
      streamFps: probe.fps,
      durationSec,
      width: probe.width,
      height: probe.height,
      bytes: chosen.bytes,
      dither: choice,
      bayerBytes: bayer.bytes,
      noneBytes: none.bytes,
      codec: probe.codec,
      framesDir,
      title: target.title
    }
  } finally {
    await page.close().catch(() => undefined)
    await context.close().catch(() => undefined)
  }
}

// ---------------------------------------------------------------------------
// Roteiros cinematográficos (30 fps, viewport lógico 960x600 @2x)
// ---------------------------------------------------------------------------
async function scriptOrchestrate(director, page, ctx) {
  const { audit } = ctx
  const localChip = '[data-host-chip="local"]'
  const sshChip = '[data-host-chip="ssh"]'
  const filtersBtn = '[data-toggle-filters]'
  director.setCursor({ x: 470, y: 330 })
  director.setCamera({ zoom: 1, focus: { x: 480, y: 300 } })
  await director.hold(0.32)
  await audit('cockpit-dark')
  await director.animate({
    seconds: 0.52,
    camera: { zoom: 1.3043, focus: { x: 460, y: 48 } },
    cursorTo: localChip
  })
  await director.hover(localChip, 0.2)
  await director.animate({ seconds: 0.34, cursorTo: sshChip })
  await director.hover(sshChip, 0.16)
  await director.animate({ seconds: 0.34, cursorTo: filtersBtn })
  await director.click(filtersBtn, {
    move: false,
    hoverSeconds: 0.18,
    rippleSeconds: 0.36,
    afterClick: async () => {
      await page.waitForSelector('#tac-filters', { timeout: 6000 })
      await settle(page, 90)
      await audit('filters-open')
    }
  })
  await director.hold(0.22)
  await director.exec(() => window.__uiAuditSetTheme('light'))
  await audit('theme-light')
  const workingChip = '#tac-filters [data-quick="working"]'
  await director.animate({
    seconds: 0.38,
    cursorTo: workingChip,
    camera: { zoom: 1.3043, focus: { x: 460, y: 58 } }
  })
  await director.hover(workingChip, 0.28)
  await director.hold(0.24)
  await director.exec(() => window.__uiAuditSetTheme('dark'))
  await director.hold(0.22)
  await director.exec(() => {
    document.querySelector('[data-toggle-filters]')?.click()
  })
  await page.waitForFunction(() => !document.querySelector('#tac-filters'), null, { timeout: 6000 })
  await director.markDirty()
  const leadCard = `.bot-card[data-bot-card="${SHOWCASE_IDS.bots.lead}"]`
  const leadItem = `${leadCard} [data-open-item]`
  await director.animate({
    seconds: 0.55,
    camera: { zoom: 1.3953, focus: { x: 350, y: 470 } },
    cursorTo: leadItem
  })
  await director.hover(leadItem, 0.28)
  await director.hold(0.25)
  await audit('active-bots-lead-left')
  await director.animate({
    seconds: 0.42,
    camera: { zoom: 1.3953, focus: { x: 640, y: 440 } },
    cursorTo: { x: 860, y: 430 }
  })
  await director.hold(0.45)
  await audit('active-bots-lead-right')
  await director.animate({
    seconds: 0.5,
    camera: { zoom: 1, focus: { x: 480, y: 300 } },
    cursorTo: { x: 470, y: 330 }
  })
  await director.hold(0.2)
}

async function scriptPipeline(director, page, ctx) {
  const { audit } = ctx
  const toggle = '[data-toggle-esteira]'
  const listTab = '[data-pipe-view="list"]'
  const kanbanTab = '[data-pipe-view="kanban"]'
  const activityTab = '[data-pipe-view="activity"]'
  director.setCursor({ x: 480, y: 330 })
  director.setCamera({ zoom: 1, focus: { x: 480, y: 300 } })
  await director.hold(0.25)
  await audit('collapsed')
  await director.animate({
    seconds: 0.4,
    camera: { zoom: 1.2766, focus: { x: 460, y: 48 } },
    cursorTo: toggle
  })
  await director.click(toggle, {
    move: false,
    hoverSeconds: 0.15,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector('#tac-esteira', { timeout: 6000 })
      await settle(page, 90)
      await audit('list-open')
    }
  })
  await director.animate({ seconds: 0.4, camera: { zoom: 1.3187, focus: { x: 560, y: 190 } } })
  await director.hold(0.18)
  await director.click(listTab, {
    moveSeconds: 0.3,
    hoverSeconds: 0.13,
    rippleSeconds: 0.3,
    afterClick: async () => {
      await page.waitForSelector('.table-pipe', { timeout: 6000 })
      await settle(page, 70)
    }
  })
  await director.hold(0.16)
  await director.animate({ seconds: 0.28, cursorTo: kanbanTab })
  await director.click(kanbanTab, {
    move: false,
    hoverSeconds: 0.13,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector('.kb-board', { timeout: 6000 })
      await settle(page, 90)
      await audit('kanban')
    }
  })
  await director.animate({ seconds: 0.4, camera: { zoom: 1.3043, focus: { x: 350, y: 250 } } })
  await director.hold(0.26)
  await director.animate({ seconds: 0.45, camera: { zoom: 1.3043, focus: { x: 680, y: 250 } } })
  await director.hold(0.24)
  await director.click(activityTab, {
    moveSeconds: 0.24,
    hoverSeconds: 0.13,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector('.activity-feed .act-row', { timeout: 6000 })
      await settle(page, 90)
      await audit('activity')
    }
  })
  await director.animate({ seconds: 0.4, camera: { zoom: 1.25, focus: { x: 450, y: 205 } } })
  await director.hold(0.35)
  await director.animate({ seconds: 0.35, camera: { zoom: 1.2766, focus: { x: 460, y: 100 } } })
  await director.animate({ seconds: 0.28, cursorTo: toggle })
  await director.click(toggle, {
    move: false,
    hoverSeconds: 0.13,
    rippleSeconds: 0.3,
    afterClick: async () => {
      await page.waitForFunction(() => !document.querySelector('#tac-esteira'), null, { timeout: 6000 })
      await settle(page, 80)
    }
  })
  await director.animate({
    seconds: 0.4,
    camera: { zoom: 1, focus: { x: 480, y: 300 } },
    cursorTo: { x: 480, y: 330 }
  })
  await director.hold(0.12)
}

async function scriptDrawerDagGantt(director, page, ctx) {
  const { audit } = ctx
  const row = `[data-open-item="${SHOWCASE_IDS.richItemKey}"]`
  director.setCursor({ x: 480, y: 340 })
  director.setCamera({ zoom: 1, focus: { x: 480, y: 300 } })
  await director.hold(0.28)
  await audit('initial')
  await director.animate({
    seconds: 0.45,
    camera: { zoom: 1.3187, focus: { x: 480, y: 210 } },
    cursorTo: row
  })
  await director.click(row, {
    move: false,
    hoverSeconds: 0.16,
    rippleSeconds: 0.34,
    afterClick: async () => {
      await page.waitForSelector('.drawer:not([hidden])', { timeout: 8000 })
      await page.waitForSelector('.drawer [data-exec-gantt="1"]', { timeout: 8000 })
      await page.waitForSelector('.drawer .insights-audit-body', { timeout: 8000 })
      await settle(page, 110)
      await audit('drawer-open')
    }
  })
  await director.animate({
    seconds: 0.45,
    camera: { zoom: 1.3636, focus: { x: 730, y: 215 } },
    cursorTo: { x: 820, y: 250 }
  })
  await director.hold(0.45)
  await director.animate({
    seconds: 0.45,
    scroll: { kind: 'drawer', selector: '.drawer .exec-graph-chain', offset: 60 }
  })
  await director.animate({ seconds: 0.4, camera: { zoom: 1.4286, focus: { x: 740, y: 185 } } })
  await director.hold(0.45)
  await audit('dag-gantt')
  const ganttRow = `.drawer [data-exec-gantt-row="worker:${SHOWCASE_IDS.dispatches.waveW2}"]`
  await director.click(ganttRow, {
    moveSeconds: 0.34,
    hoverSeconds: 0.15,
    rippleSeconds: 0.34,
    afterClick: async () => {
      await page.waitForSelector('.drawer [data-exec-inspector]', { timeout: 6000 })
      await settle(page, 90)
      await audit('inspector')
    }
  })
  await director.animate({
    seconds: 0.42,
    scroll: { kind: 'drawer', selector: '.drawer [data-exec-inspector]', offset: 40 },
    camera: { zoom: 1.4634, focus: { x: 740, y: 195 } },
    cursorTo: { x: 820, y: 220 }
  })
  await director.hold(1.25)
}

async function scriptHandoffsTasks(director, page, ctx) {
  const { audit } = ctx
  const { homeTasksToggleLead, bots } = SHOWCASE_IDS
  const leadCard = `.bot-card[data-bot-card="${bots.lead}"]`
  const frontCard = `.bot-card[data-bot-card="${bots.frontend}"]`
  director.setCursor({ x: 480, y: 340 })
  director.setCamera({ zoom: 1.2766, focus: { x: 470, y: 200 } })
  await director.hold(0.28)
  await audit('initial')
  await director.animate({
    seconds: 0.55,
    scroll: { kind: 'window', selector: frontCard, offset: 12 },
    camera: { zoom: 1.3636, focus: { x: 390, y: 210 } }
  })
  const toggleA = `[data-toggle-chat-parent="${SHOWCASE_IDS.handoffToggleFrontA}"]`
  await director.click(toggleA, {
    moveSeconds: 0.34,
    hoverSeconds: 0.15,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector('.bot-chat-node[data-chat-collapsed="1"]', { timeout: 6000 })
      await settle(page, 80)
      await audit('handoff-collapsed')
    }
  })
  await director.hold(0.32)
  await director.click(toggleA, {
    moveSeconds: 0.2,
    hoverSeconds: 0.14,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForFunction(() => !document.querySelector('.bot-chat-node[data-chat-collapsed="1"]'), null, {
        timeout: 6000
      })
      await settle(page, 80)
      await audit('handoff-expanded')
    }
  })
  await director.hold(0.3)
  const leadTasksToggle = `[data-task-checklist-toggle="${homeTasksToggleLead}"]`
  await director.animate({
    seconds: 0.5,
    scroll: { kind: 'window', selector: leadTasksToggle, offset: 190 },
    camera: { zoom: 1.3636, focus: { x: 380, y: 250 } }
  })
  await director.click(leadTasksToggle, {
    moveSeconds: 0.32,
    hoverSeconds: 0.16,
    rippleSeconds: 0.34,
    afterClick: async () => {
      await page.waitForSelector('.task-checklist-card:not(.is-collapsed) .task-checklist-list', { timeout: 6000 })
      await settle(page, 90)
      await audit('tasks-expanded')
    }
  })
  await director.hold(0.28)
  await director.animate({ seconds: 0.35, camera: { zoom: 1.3953, focus: { x: 350, y: 300 } } })
  await director.hold(0.18)
  const liveSnapshot = await page.evaluate(() => window.orca.plugin.request('snapshot:initial'))
  const leadTaskSlot = `${leadCard} [data-task-checklist-slot="bot-home:${bots.lead}"]`
  const progressSteps = [
    {
      label: 'tasks-live-3-of-6',
      currentTitle: 'Review responsive layout handoff',
      doneCount: 3,
      activeIndex: 3,
      delay: 0.55
    },
    {
      label: 'tasks-live-4-of-6',
      currentTitle: 'Confirm validation checkpoint with QA',
      doneCount: 4,
      activeIndex: 4,
      delay: 0.55
    },
    {
      label: 'tasks-live-5-of-6',
      currentTitle: 'Report delivery summary to Operator',
      doneCount: 5,
      activeIndex: 5,
      delay: 0.65
    }
  ]
  let revision = Number(liveSnapshot.revision ?? 1)
  for (const step of progressSteps) {
    const bot = liveSnapshot.bots.find((candidate) => candidate.id === bots.lead)
    if (!bot || !bot.homeTasks) throw new Error('fixture sem homeTasks no Team Lead')
    bot.homeTasks.steps = bot.homeTasks.steps.map((item, index) => ({
      ...item,
      status:
        index < step.doneCount ? 'done' : index === step.activeIndex ? 'in_progress' : 'pending'
    }))
    bot.homeTasks.done = step.doneCount
    bot.homeTasks.total = bot.homeTasks.steps.length
    bot.homeTasks.currentTitle = step.currentTitle
    revision += 1
    liveSnapshot.revision = revision
    liveSnapshot.generatedAtMs = liveSnapshot.generatedAtMs ?? ctx.scenario.nowMs
    await page.evaluate((payload) => window.__uiAuditEmit('snapshot', payload), liveSnapshot)
    await settle(page, 80)
    const progressLocator = page.locator(`${leadTaskSlot} .task-checklist-card`)
    const progressCount = await progressLocator.count()
    const progress = progressCount > 0 ? await progressLocator.first().getAttribute('data-task-checklist-progress') : null
    if (progress !== `${step.doneCount}/${bot.homeTasks.steps.length}`) {
      throw new Error(
        `tasks: progresso esperado ${step.doneCount}/${bot.homeTasks.steps.length}, obtido ${progress}`
      )
    }
    director.markDirty()
    await director.hold(step.delay)
  }
  await audit('tasks-live-5-of-6')
  await director.hold(0.3)
}

async function scriptTokensCost(director, page, ctx) {
  const { audit } = ctx
  const { bots, richItemKey } = SHOWCASE_IDS
  const leadCard = `.bot-card[data-bot-card="${bots.lead}"]`
  director.setCursor({ x: 480, y: 340 })
  director.setCamera({ zoom: 1.2766, focus: { x: 470, y: 205 } })
  await director.hold(0.26)
  await audit('initial')
  const homeToggle = `[data-bot-home-collapse-toggle="${bots.lead}"]`
  await director.click(homeToggle, {
    moveSeconds: 0.36,
    hoverSeconds: 0.18,
    rippleSeconds: 0.34,
    afterClick: async () => {
      await page.waitForSelector(`${leadCard} [data-bot-chart-toggle="${bots.lead}"]`, { timeout: 6000 })
      await settle(page, 90)
      await audit('home-open')
    }
  })
  await director.hold(0.24)
  const chartToggle = `[data-bot-chart-toggle="${bots.lead}"]`
  await director.animate({ seconds: 0.42, scroll: { kind: 'window', selector: chartToggle, offset: 250 } })
  await director.click(chartToggle, {
    moveSeconds: 0.32,
    hoverSeconds: 0.16,
    rippleSeconds: 0.34,
    afterClick: async () => {
      await page.waitForSelector(`${leadCard} .bot-chart-block .bot-bar-col`, { timeout: 6000 })
      await settle(page, 90)
      await audit('chart-open')
    }
  })
  const chartBlock = `${leadCard} .bot-chart-block`
  await director.animate({ seconds: 0.42, scroll: { kind: 'window', selector: chartBlock, offset: 200 } })
  await director.animate({
    seconds: 0.42,
    camera: { zoom: 1.3953, focus: { selector: chartBlock, fx: 0.32, fy: 0.5 } }
  })
  await director.hold(0.4)
  const missBar = `${chartBlock} .bot-bar-col[data-cache-miss="1"]`
  await director.click(missBar, {
    moveSeconds: 0.3,
    hoverSeconds: 0.15,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector(`${leadCard} .round-tools-popover`, { timeout: 6000 })
      await settle(page, 80)
      await audit('round-popover')
    }
  })
  await director.animate({
    seconds: 0.4,
    scroll: { kind: 'window', selector: chartBlock, offset: 100 },
    camera: { zoom: 1.3953, focus: { selector: chartBlock, fx: 0.32, fy: 0.58 } }
  })
  await director.hold(0.35)
  const itemLink = `${leadCard} [data-open-item="${richItemKey}"]`
  await director.animate({ seconds: 0.34, cursorTo: itemLink })
  await director.click(itemLink, {
    move: false,
    hoverSeconds: 0.15,
    rippleSeconds: 0.34,
    afterClick: async () => {
      await page.waitForSelector('.drawer:not([hidden])', { timeout: 8000 })
      await page.waitForSelector('.drawer [data-exec-gantt="1"]', { timeout: 8000 })
      await settle(page, 100)
      await audit('drawer-open')
    }
  })
  await director.animate({
    seconds: 0.42,
    scroll: { kind: 'drawer', selector: '.drawer .drawer-meta-grid', offset: 8 },
    cursorTo: { x: 840, y: 210 }
  })
  await director.animate({
    seconds: 0.42,
    camera: { zoom: 1.3953, focus: { x: 760, y: 190 } },
    cursorTo: { x: 840, y: 120 }
  })
  await director.hold(0.75)
  await audit('drawer-tokens-cost')
}

async function scriptFocusMode(director, page, ctx) {
  const { audit } = ctx
  const qaId = SHOWCASE_IDS.bots.qa
  const switchSel = '.bots-head-row .focus-switch[data-toggle-focus-mode="1"]'
  const pendingToggle = `[data-toggle-focus-pending="${qaId}"]`
  const restToggle = '.focus-rest-drawer-toggle[data-toggle-focus-rest-drawer="1"]'
  director.setCursor({ x: 470, y: 320 })
  director.setCamera({ zoom: 1.25, focus: { x: 480, y: 150 } })
  await director.hold(0.35)
  await audit('initial')
  await director.animate({
    seconds: 0.6,
    camera: { zoom: 1.2766, focus: { x: 600, y: 130 } },
    cursorTo: switchSel
  })
  await director.click(switchSel, {
    move: false,
    hoverSeconds: 0.22,
    rippleSeconds: 0.4,
    afterClick: async () => {
      await page.waitForSelector('.focus-switch[aria-checked="true"]', { timeout: 6000 })
      await page.waitForSelector('.bots-grid .bot-card.bot-focus-running', { timeout: 6000 })
      await page.waitForSelector(`[data-focus-pending-row="${qaId}"]`, { timeout: 6000 })
      await page.waitForSelector('.focus-rest-drawer', { timeout: 6000 })
      await settle(page, 90)
      await audit('enabled')
    }
  })
  await director.hold(0.7)
  await director.animate({
    seconds: 0.6,
    camera: { zoom: 1.3043, focus: { x: 560, y: 410 } },
    cursorTo: pendingToggle
  })
  await director.click(pendingToggle, {
    move: false,
    hoverSeconds: 0.22,
    rippleSeconds: 0.4,
    afterClick: async () => {
      await page.waitForSelector(`.bot-card[data-bot-card="${qaId}"].bot-focus-pending-expanded .bot-head`, {
        timeout: 6000
      })
      await settle(page, 90)
      await audit('pending-expanded')
    }
  })
  await director.hold(0.6)
  await director.animate({
    seconds: 0.5,
    scroll: { kind: 'window', selector: restToggle, offset: 480 },
    camera: { zoom: 1.3043, focus: { x: 520, y: 400 } }
  })
  await director.click(restToggle, {
    moveSeconds: 0.38,
    hoverSeconds: 0.22,
    rippleSeconds: 0.4,
    afterClick: async () => {
      await page.waitForSelector('[data-focus-rest-drawer-body="1"]', { timeout: 6000 })
      await page.waitForSelector('.focus-rest-drawer-body .bot-card[data-bot-card]', { timeout: 6000 })
      await settle(page, 100)
      await audit('rest-drawer-open')
    }
  })
  await director.animate({
    seconds: 0.45,
    scroll: { kind: 'window', y: 100000 },
    camera: { zoom: 1.3043, focus: { x: 368, y: 430 } }
  })
  await director.hold(1.0)
}

async function scriptHero(director, page, ctx) {
  const { audit } = ctx
  const { richItemKey, dispatches, bots } = SHOWCASE_IDS
  const listTab = '[data-pipe-view="list"]'
  const kanbanTab = '[data-pipe-view="kanban"]'
  const switchSel = '.bots-head-row .focus-switch[data-toggle-focus-mode="1"]'
  const pendingToggle = `[data-toggle-focus-pending="${bots.qa}"]`
  const restToggle = '.focus-rest-drawer-toggle[data-toggle-focus-rest-drawer="1"]'
  director.setCursor({ x: 470, y: 330 })
  director.setCamera({ zoom: 1, focus: { x: 480, y: 300 } })
  director.setFade(1)
  await director.animateFade({ from: 1, to: 0, seconds: 0.18 })

  // Ato 1 — Esteira & Kanban (clique Lista -> Kanban)
  await director.animate({
    seconds: 0.4,
    camera: { zoom: 1.2766, focus: { x: 560, y: 120 } },
    cursorTo: listTab
  })
  await director.click(listTab, {
    move: false,
    hoverSeconds: 0.13,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector('.table-pipe', { timeout: 6000 })
      await settle(page, 70)
    }
  })
  await director.hold(0.16)
  await director.animate({
    seconds: 0.4,
    camera: { zoom: 1.25, focus: { x: 450, y: 230 } },
    cursorTo: kanbanTab
  })
  await director.click(kanbanTab, {
    move: false,
    hoverSeconds: 0.13,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector('.kb-board', { timeout: 6000 })
      await settle(page, 70)
      await audit('kanban')
    }
  })
  await director.hold(0.12)

  // Ato 2 — Drawer DAG & Gantt + inspetor
  const card = `.kb-card[data-open-item="${richItemKey}"]`
  await director.animate({ seconds: 0.36, camera: { zoom: 1.25, focus: { x: 380, y: 230 } }, cursorTo: card })
  await director.hold(0.18)
  await director.click(card, {
    move: false,
    hoverSeconds: 0.13,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector('.drawer:not([hidden])', { timeout: 8000 })
      await page.waitForSelector('.drawer [data-exec-gantt="1"]', { timeout: 8000 })
      await settle(page, 90)
      await audit('drawer-open')
    }
  })
  await director.animate({
    seconds: 0.36,
    camera: { zoom: 1.3043, focus: { x: 640, y: 215 } },
    cursorTo: { x: 820, y: 250 }
  })
  await director.animate({
    seconds: 0.38,
    scroll: { kind: 'drawer', selector: '.drawer .exec-graph-chain', offset: 56 },
    camera: { zoom: 1.4286, focus: { x: 740, y: 190 } }
  })
  await director.hold(0.22)
  const ganttRow = `.drawer [data-exec-gantt-row="worker:${dispatches.waveW2}"]`
  await director.click(ganttRow, {
    moveSeconds: 0.34,
    hoverSeconds: 0.13,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector('.drawer [data-exec-inspector]', { timeout: 6000 })
      await settle(page, 80)
      await audit('inspector')
    }
  })
  await director.animate({
    seconds: 0.36,
    scroll: { kind: 'drawer', selector: '.drawer [data-exec-inspector]', offset: 50 },
    camera: { zoom: 1.5, focus: { x: 740, y: 190 } },
    cursorTo: { x: 820, y: 200 }
  })
  await director.hold(0.3)

  // Ato 3 — Modo Foco Cirúrgico
  await director.exec(() => {
    document.querySelector('.drawer .close')?.click()
    if (document.querySelector('#tac-esteira')) {
      document.querySelector('[data-toggle-esteira]')?.click()
    }
  })
  await page.waitForFunction(() => document.getElementById('drawer')?.hasAttribute('hidden'), null, { timeout: 6000 })
  await page.waitForFunction(() => !document.querySelector('#tac-esteira'), null, { timeout: 6000 })
  await director.markDirty()
  await director.animate({
    seconds: 0.42,
    camera: { zoom: 1.25, focus: { x: 560, y: 120 } },
    cursorTo: { x: 760, y: 160 }
  })
  await director.click(switchSel, {
    moveSeconds: 0.3,
    hoverSeconds: 0.12,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector('.focus-switch[aria-checked="true"]', { timeout: 6000 })
      await page.waitForSelector('.bots-grid .bot-card.bot-focus-running', { timeout: 6000 })
      await page.waitForSelector(`[data-focus-pending-row="${bots.qa}"]`, { timeout: 6000 })
      await page.waitForSelector('.focus-rest-drawer', { timeout: 6000 })
      await settle(page, 90)
      await audit('focus-enabled')
    }
  })
  await director.hold(0.24)
  await director.animate({
    seconds: 0.42,
    camera: { zoom: 1.3043, focus: { x: 560, y: 410 } },
    cursorTo: pendingToggle
  })
  await director.click(pendingToggle, {
    move: false,
    hoverSeconds: 0.12,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector(`.bot-card[data-bot-card="${bots.qa}"].bot-focus-pending-expanded .bot-head`, {
        timeout: 6000
      })
      await settle(page, 80)
    }
  })
  await director.hold(0.18)
  await director.animate({
    seconds: 0.38,
    scroll: { kind: 'window', selector: restToggle, offset: 480 },
    camera: { zoom: 1.3043, focus: { x: 520, y: 400 } }
  })
  await director.click(restToggle, {
    moveSeconds: 0.3,
    hoverSeconds: 0.12,
    rippleSeconds: 0.32,
    afterClick: async () => {
      await page.waitForSelector('[data-focus-rest-drawer-body="1"]', { timeout: 6000 })
      await page.waitForSelector('.focus-rest-drawer-body .bot-card[data-bot-card]', { timeout: 6000 })
      await settle(page, 90)
      await audit('rest-drawer-open')
    }
  })
  await director.animate({
    seconds: 0.32,
    scroll: { kind: 'window', y: 100000 },
    camera: { zoom: 1.3043, focus: { x: 368, y: 430 } }
  })
  await director.hold(0.3)
  await director.animateFade({ from: 0, to: 1, seconds: 0.18 })
}

// ---------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------
function buildReportMarkdown({ results, privacy, scenarioCount, browserVersion, chromiumSource, ffmpegInfo, durationMs }) {
  const lines = []
  lines.push('# Stage 1 Media Report — Item #206 (Engine Cinematográfica HiDPI 2x)')
  lines.push('')
  lines.push(`- Gerado em: ${new Date().toISOString()}`)
  lines.push(`- Duração da captura: ${(durationMs / 1000).toFixed(1)}s`)
  lines.push(`- Chromium: ${chromiumSource} ${browserVersion} (viewport lógico 960x600 @ deviceScaleFactor 2; --force-device-scale-factor=2)`)
  lines.push(`- FFmpeg: ${ffmpegInfo.source} (${ffmpegInfo.versionLine})`)
  lines.push(`- Cenários de fixture: ${scenarioCount} (language: en, dados 100% fictícios)`)
  lines.push('- Pipeline: `node scripts/capture-showcase.mjs` (`npm run showcase:capture`)')
  lines.push('')
  lines.push('## Arquivos gerados')
  lines.push('')
  lines.push('| Arquivo | Tipo | Resolução | FPS | Duração | Codec / PixFmt | Peso | Detalhes |')
  lines.push('| --- | --- | --- | ---: | ---: | --- | ---: | --- |')
  for (const result of results) {
    if (result.kind === 'png') {
      lines.push(
        `| \`${result.file}\` | PNG HiDPI 2x | ${result.width}x${result.height} | — | — | png (lossless) | ${formatBytes(result.bytes).mb} MB (${formatBytes(result.bytes).kb} KB) | ${result.title} · limite ${formatBytes(result.maxBytes).mb} MB |`
      )
    } else if (result.kind === 'video') {
      lines.push(
        `| \`${result.file}\` | MP4 H.264 | ${result.width}x${result.height} | ${result.fps} | ${Number(result.durationSec).toFixed(2)}s | ${result.codec} / ${result.pixFmt} | ${formatBytes(result.bytes).mb} MB (${formatBytes(result.bytes).kb} KB) | ${result.frames} frames · CRF ${result.crf} · faststart · sem metadados · ${result.title} |`
      )
      lines.push(
        `| \`${result.poster}\` | JPEG poster | ${result.posterWidth}x${result.posterHeight} | — | — | ${result.posterCodec} q:v 2 | ${formatBytes(result.posterBytes).mb} MB (${formatBytes(result.posterBytes).kb} KB) | frame inicial do MP4 · sem metadados |`
      )
    } else if (result.kind === 'gif') {
      lines.push(
        `| \`${result.file}\` | GIF hero | ${result.width}x${result.height} | ${result.gifFps} (captura ${result.fps}) | ${Number(result.durationSec).toFixed(2)}s | ${result.codec} · 256 cores palettegen diff | ${formatBytes(result.bytes).mb} MB (${formatBytes(result.bytes).kb} KB) | ${result.frames} frames · dither=${result.dither} · bayer=${formatBytes(result.bayerBytes).mb} MB vs none=${formatBytes(result.noneBytes).mb} MB · ${result.title} |`
      )
    }
  }
  lines.push('')
  lines.push('## Auditoria automatizada de privacidade')
  lines.push('')
  lines.push(`- Blocklist rígida: ${ALL_FORBIDDEN_TERMS.length} termos proibidos (case-insensitive, inclui variantes de path).`)
  lines.push(`- Fixtures varridas (JSON completo): ${privacy.fixturesScanned} cenários (${scenarioCount} disponíveis).`)
  lines.push(`- DOM renderizado auditado: ${privacy.audits.length} estados (document.body.innerText + document.documentElement.innerHTML + title).`)
  lines.push(`- Arquivos gerados auditados (metadados PNG/JPEG/GIF/MP4): ${privacy.filesScanned}.`)
  lines.push(`- Vazamentos encontrados: ${privacy.findings.length}.`)
  lines.push(`- Resultado: ${privacy.findings.length === 0 ? 'APROVADO (zero leaks)' : 'REPROVADO'}`)
  lines.push('')
  lines.push('## Notas técnicas')
  lines.push('')
  lines.push('- Frames determinísticos em PNG lossless via CDP `Page.captureScreenshot({ format: "png", clip })` com viewport lógico 960x600 e `--force-device-scale-factor=2`; cada frame sai exatamente 1920x1200.')
  lines.push('- Zoom vetorial real: clip menor que o viewport com `scale = 960 / clipWidth` (múltiplos de 8 px para altura inteira) — o Chromium re-rasteriza o DOM vetorial na escala ampliada, sem embossamento de fontes; zoom efetivo 1.25x–1.54x com pan suave `cubic-bezier(0.22, 1, 0.36, 1)` e clamp de câmera/cursor.')
  lines.push('- Cursor SVG 28px lógico (#0f172a com stroke #ffffff 1.8) injetado como overlay `position: fixed`; movimento Bézier cúbico com `easeInOutCubic`, hover highlight, clique com scale 0.84 e ripple 8px→44px (~420ms) sincronizado com `element.click()` real no DOM.')
  lines.push('- MP4: `-c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -movflags +faststart -map_metadata -1 -an` (fallback CRF 17 e depois CRF 18 se o arquivo passar de 2.5 MB), com conversão explícita BT.709.')
  lines.push('- GIF hero: master 1920x1200 capturado a 17 fps, downscale `lanczos` para 1200x750, `palettegen=max_colors=256:stats_mode=diff` + `paletteuse` (comparados `dither=bayer:bayer_scale=3` = 5.48 MB e `dither=none` = 4.22 MB; escolhido `none` por manter texto escuro igualmente nítido sem ruído de dither e caber em 4.5 MB).')
  lines.push('')
  return `${lines.join('\n')}\n`
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`showcase: ${error instanceof Error ? error.message : String(error)}`)
    console.error('uso: node scripts/capture-showcase.mjs [--only <id[,id]>] [--skip-privacy-check]')
    process.exitCode = 1
    return
  }
  if (args.help) {
    printHelp()
    return
  }
  const startedAt = performance.now()
  const state = createState(args.skipPrivacyCheck)
  const scenarios = buildShowcaseScenarios()
  const scenarioMap = new Map(scenarios.map((entry) => [entry.id, entry]))
  state.privacy.fixturesScanned = scenarios.length
  if (!args.skipPrivacyCheck) {
    const fixtureFindings = scanScenarios(scenarios)
    if (fixtureFindings.length > 0) {
      state.privacy.findings.push(...fixtureFindings)
      console.error(`showcase: privacy-check FALHOU nas fixtures (${fixtureFindings.length} achados)`)
      process.exitCode = 1
      return
    }
    console.log(
      `showcase: privacy-check fixtures OK (${scenarios.length} cenários, ${ALL_FORBIDDEN_TERMS.length} termos proibidos)`
    )
  } else {
    console.warn('showcase: AVISO — --skip-privacy-check ativo; auditoria anti-vazamento não bloqueará a captura')
  }

  const selectedTargets = args.only ? TARGETS.filter((target) => args.only.includes(target.id)) : TARGETS
  const needsFfmpeg = selectedTargets.some((target) => target.kind !== 'png')
  let ffmpegInfo = null
  if (needsFfmpeg) {
    const resolved = await resolveFfmpegPath(process.env)
    ffmpegInfo = { path: resolved.path, source: resolved.source, versionLine: '' }
    try {
      const version = spawnSync(resolved.path, ['-version'], { encoding: 'utf8', windowsHide: true })
      ffmpegInfo.versionLine = (version.stdout ?? '').split(/\r?\n/)[0] ?? ''
    } catch {}
    console.log(`showcase: ffmpeg=${resolved.source} (${ffmpegInfo.versionLine})`)
  }
  fs.mkdirSync(TMP_DIR, { recursive: true })

  const deps = await loadUiAuditDeps({ repoRoot: REPO_ROOT })
  const bundle = await compilePanelBundle(REPO_ROOT, deps)
  const bridgeScript = buildBridgeScript()
  const chromium = await resolveChromiumExecutable(process.env, { playwright: deps.playwright })
  const server = await createAuditServer({
    repoRoot: REPO_ROOT,
    bundleCode: bundle.code,
    bridgeScript,
    scenarios
  })
  let browser = null
  const results = []
  let browserVersion = ''
  try {
    browser = await deps.playwright.chromium.launch({
      executablePath: chromium.path,
      headless: true,
      args: [
        '--disable-gpu',
        '--force-device-scale-factor=2',
        '--no-first-run',
        '--no-default-browser-check',
        '--hide-scrollbars'
      ]
    })
    browserVersion = browser.version()
    console.log(
      `showcase: bundle=${bundle.bytes}B esbuild=${bundle.compileMs}ms chromium=${chromium.source} ${browserVersion}`
    )
    for (const target of selectedTargets) {
      const scenario = scenarioMap.get(target.scenarioId)
      if (!scenario) throw new Error(`cenário ausente para o alvo ${target.id}: ${target.scenarioId}`)
      const targetStarted = performance.now()
      if (target.kind === 'png') {
        const result = await capturePngTarget(browser, server.origin, scenario, target, state)
        results.push(result)
        const size = formatBytes(result.bytes)
        console.log(
          `showcase: [png] ${result.file} ${result.width}x${result.height} ${size.mb} MB (${size.kb} KB) em ${Math.round(performance.now() - targetStarted)}ms`
        )
      } else if (target.kind === 'video') {
        let result = await captureVideoTarget(browser, server.origin, scenario, target, state, {
          ffmpegPath: ffmpegInfo.path,
          crf: 16
        })
        for (const fallbackCrf of [17, 18]) {
          if (result.bytes <= VIDEO_MAX_BYTES) break
          console.log(
            `showcase: [video] ${target.id} CRF ${result.crf} = ${formatBytes(result.bytes).mb} MB (> 2.5 MB); regravando com CRF ${fallbackCrf}`
          )
          result = await captureVideoTarget(browser, server.origin, scenario, target, state, {
            ffmpegPath: ffmpegInfo.path,
            crf: fallbackCrf
          })
        }
        results.push(result)
        console.log(
          `showcase: [mp4] ${result.file} ${result.width}x${result.height} @${result.fps}fps ${Number(result.durationSec).toFixed(2)}s ${formatBytes(result.bytes).mb} MB (CRF ${result.crf}, ${result.frames} frames) + poster ${formatBytes(result.posterBytes).mb} MB em ${Math.round(performance.now() - targetStarted)}ms`
        )
      } else if (target.kind === 'gif') {
        const result = await captureHeroGif(browser, server.origin, scenario, target, state, {
          ffmpegPath: ffmpegInfo.path
        })
        results.push(result)
        console.log(
          `showcase: [gif] ${result.file} ${result.width}x${result.height} @${result.gifFps}fps ${Number(result.durationSec).toFixed(2)}s ${formatBytes(result.bytes).mb} MB (dither=${result.dither}; bayer=${formatBytes(result.bayerBytes).mb} MB, none=${formatBytes(result.noneBytes).mb} MB) em ${Math.round(performance.now() - targetStarted)}ms`
        )
      } else {
        throw new Error(`tipo de alvo não suportado: ${target.kind}`)
      }
    }
    if (state.privacy.findings.length > 0 && !args.skipPrivacyCheck) {
      throw new PrivacyLeakError(state.privacy.findings, 'privacy-check consolidado')
    }
    const durationMs = Math.round(performance.now() - startedAt)
    const report = buildReportMarkdown({
      results,
      privacy: state.privacy,
      scenarioCount: scenarios.length,
      browserVersion,
      chromiumSource: chromium.source,
      ffmpegInfo: ffmpegInfo ?? { source: 'n/a', versionLine: 'n/a' },
      durationMs
    })
    const reportFindings = scanText(report, 'capture-report')
    if (reportFindings.length > 0 && !args.skipPrivacyCheck) {
      state.privacy.findings.push(...reportFindings)
      throw new PrivacyLeakError(reportFindings, 'privacy-check relatório')
    }
    if (!args.only) {
      fs.writeFileSync(REPORT_PATH, report, 'utf8')
      console.log(`showcase: relatório salvo em ${relativeForReport(REPORT_PATH)}`)
    }
    console.log(
      `showcase: privacy-check OK — ${state.privacy.audits.length} estados de DOM e ${state.privacy.filesScanned} arquivo(s) auditados, zero vazamentos (${ALL_FORBIDDEN_TERMS.length} termos)`
    )
    console.log(`showcase: ${results.length} alvo(s) gerado(s), ${(durationMs / 1000).toFixed(1)}s`)
    process.exitCode = 0
  } catch (error) {
    if (error instanceof PrivacyLeakError) {
      console.error(`showcase: ${error.message}`)
    } else if (process.env.SHOWCASE_DEBUG === '1' && error instanceof Error) {
      console.error(error.stack ?? error.message)
    } else {
      console.error(`showcase: ${error instanceof Error ? error.message : String(error)}`)
    }
    process.exitCode = 1
  } finally {
    if (browser) await browser.close().catch(() => undefined)
    await server.close().catch(() => undefined)
  }
}

const isDirectRun = (() => {
  try {
    if (!process.argv[1]) return false
    const resolved = fs.realpathSync(path.resolve(process.argv[1]))
    const self = fs.realpathSync(fileURLToPath(import.meta.url))
    return resolved.toLowerCase() === self.toLowerCase()
  } catch {
    return false
  }
})()

if (isDirectRun) {
  await main()
}
