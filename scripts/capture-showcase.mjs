#!/usr/bin/env node
// Team Flow Cockpit — Showcase capture pipeline (Item #204, Frente A)
//
// Pipeline determinístico, 100% sanitizado e reproduzível de screenshots estáticos e GIFs
// animados reais do painel, renderizado no Chromium headless com a infraestrutura Playwright
// do scripts/ui-audit.mjs (compilePanelBundle, buildBridgeScript, resolveChromiumExecutable,
// createAuditServer, loadUiAuditDeps).
//
// Alvos (--only <id>):
//   cover              -> assets/cover.png            (dark, 1280x800)
//   screenshot-dark    -> assets/screenshot-dark.png  (dark, 1280x800)
//   screenshot-light   -> assets/screenshot-light.png (light, 1280x800)
//   pipeline           -> assets/demo-pipeline.gif            (Pipeline tabs + List/Kanban/Activity)
//   drawer-dag-gantt   -> assets/demo-drawer-dag-gantt.gif    (DAG, Gantt, Inspector, Audit bento)
//   handoffs-tasks     -> assets/demo-handoffs-tasks.gif      (multi-handoff accordion + live Tasks)
//   tokens-cost        -> assets/demo-tokens-cost.gif         (Base + delta charts + Tokens & Cost)
//   focus-mode         -> assets/demo-focus-mode.gif          (Modo Foco Cirurgico / Proposta A)
//
// Sem --only: captura os 3 PNGs + 5 GIFs (incluindo o Modo Foco Cirurgico, ja na master).
//
// Opções:
//   --only <id>             captura apenas um alvo (aceita id do alvo ou nome do arquivo)
//   --out-dir <dir>         diretório de saída (default: assets/ na raiz do repositório)
//   --skip-privacy-check    desativa a auditoria anti-vazamento (NUNCA é o default)
//   --help                  mostra esta ajuda
//
// captureFocusModeGif(): função dedicada ao GIF 5. Grava o fluxo completo do Modo Foco
// Cirúrgico (Proposta A, Item #203 / PR #90): estado normal -> clique no switch discreto do
// cabecalho (`.focus-switch[data-toggle-focus-mode="1"]`) -> destaque dos bots rodando, bot
// ocioso com item em 1 linha compacta e gaveta de repouso com avatar stack -> expandir e
// recolher a linha compacta -> abrir e fechar a gaveta -> sair do Modo Foco.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildBridgeScript } from './ui-audit-bridge.mjs'
import { resolveChromiumExecutable } from './ui-audit-chromium.mjs'
import { loadUiAuditDeps } from './ui-audit-deps.mjs'
import { REPO_ROOT, compilePanelBundle, createAuditServer } from './ui-audit/server.mjs'
import { encodeGifFromPngFrames, readPngDimensions } from './showcase/gif-encoder.mjs'
import { ALL_FORBIDDEN_TERMS, PrivacyLeakError, scanBufferByKind, scanScenarios, scanText } from './showcase/privacy-check.mjs'
import { SHOWCASE_IDS, SHOWCASE_STORAGE_KEYS, buildShowcaseScenarios } from './showcase/showcase-fixtures.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, 'assets')
const REPORT_PATH = path.join(REPO_ROOT, '.showcase-capture-report.md')
const GIF_MAX_BYTES_TARGET = Math.round(2.5 * 1024 * 1024)
const GIF_MAX_BYTES_HARD_LIMIT = Math.round(3.0 * 1024 * 1024)

const TARGETS = [
  {
    id: 'cover',
    kind: 'png',
    file: 'cover.png',
    scenarioId: 'showcase-cover',
    width: 1600,
    height: 1000,
    zoom: 1.15,
    title: 'Cover hero (dark)'
  },
  {
    id: 'screenshot-dark',
    kind: 'png',
    file: 'screenshot-dark.png',
    scenarioId: 'showcase-dark',
    width: 1280,
    height: 800,
    zoom: 0.86,
    title: 'Dark theme completo'
  },
  {
    id: 'screenshot-light',
    kind: 'png',
    file: 'screenshot-light.png',
    scenarioId: 'showcase-light',
    width: 1280,
    height: 800,
    zoom: 0.86,
    title: 'Light theme completo'
  },
  {
    id: 'pipeline',
    kind: 'gif',
    file: 'demo-pipeline.gif',
    scenarioId: 'showcase-pipeline',
    width: 1024,
    height: 640,
    title: 'Esteira & Kanban (Active/Backlog/Completed + List/Kanban/Activity)'
  },
  {
    id: 'drawer-dag-gantt',
    kind: 'gif',
    file: 'demo-drawer-dag-gantt.gif',
    scenarioId: 'showcase-drawer',
    width: 1024,
    height: 640,
    title: 'Drawer de item: DAG, Gantt, Inspetor e Auditoria bento'
  },
  {
    id: 'handoffs-tasks',
    kind: 'gif',
    file: 'demo-handoffs-tasks.gif',
    scenarioId: 'showcase-handoffs',
    width: 1024,
    height: 640,
    title: 'Handoffs multi-bot (acordeão/ondas) + Tasks ao vivo'
  },
  {
    id: 'tokens-cost',
    kind: 'gif',
    file: 'demo-tokens-cost.gif',
    scenarioId: 'showcase-tokens',
    width: 1024,
    height: 640,
    title: 'Fidelidade de tokens (Base + delta) e Tokens & Cost'
  },
  {
    id: 'focus-mode',
    kind: 'gif',
    file: 'demo-focus-mode.gif',
    scenarioId: 'showcase-focus',
    width: 1024,
    height: 640,
    maxBytes: 2 * 1024 * 1024,
    title: 'Modo Foco Cirurgico (switch, linha compacta e gaveta de repouso)'
  }
]

const CAPTURE_CSS = `
html { scrollbar-width: none; }
body { scrollbar-width: none; }
::-webkit-scrollbar { width: 0 !important; height: 0 !important; }
.drawer::-webkit-scrollbar { width: 0 !important; }
.showcase-click-ring {
  position: fixed;
  width: 0;
  height: 0;
  border-radius: 999px;
  border: 2px solid #38bdf8;
  box-shadow: 0 0 0 4px rgba(56, 189, 248, 0.22), 0 0 22px rgba(56, 189, 248, 0.65);
  background: rgba(56, 189, 248, 0.14);
  pointer-events: none;
  z-index: 2147483647;
  box-sizing: border-box;
}
`

function printHelp() {
  const lines = [
    'uso: node scripts/capture-showcase.mjs [--only <id>] [--out-dir <dir>] [--skip-privacy-check]',
    '',
    'alvos:',
    ...TARGETS.map((target) => `  ${target.id.padEnd(18)} -> ${target.file}  (${target.title})`),
    '',
    'sem --only: gera os 3 PNGs + 5 GIFs (incluindo o Modo Foco Cirurgico).'
  ]
  console.log(lines.join('\n'))
}

function resolveTargetId(rawValue) {
  const needle = String(rawValue ?? '').trim().toLowerCase()
  if (!needle) return null
  const withoutExt = needle.replace(/\.(gif|png)$/i, '')
  const aliases = {
    'demo-pipeline': 'pipeline',
    'demo-drawer-dag-gantt': 'drawer-dag-gantt',
    'demo-handoffs-tasks': 'handoffs-tasks',
    'demo-tokens-cost': 'tokens-cost',
    'demo-focus-mode': 'focus-mode',
    'screenshot-dark': 'screenshot-dark',
    'screenshot-light': 'screenshot-light'
  }
  const candidate = aliases[needle] ?? aliases[withoutExt] ?? needle
  return TARGETS.some((target) => target.id === candidate) ? candidate : null
}

function formatTargetIds() {
  return TARGETS.map((target) => target.id).join(', ')
}

export function parseArgs(argv) {
  let outDir = DEFAULT_OUT_DIR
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
    } else if (arg === '--out-dir') {
      const value = argv[index + 1]
      if (!value) throw new Error('--out-dir exige um caminho')
      outDir = path.resolve(process.cwd(), value)
      index += 1
    } else if (arg.startsWith('--out-dir=')) {
      const value = arg.slice('--out-dir='.length)
      if (!value) throw new Error('--out-dir exige um caminho')
      outDir = path.resolve(process.cwd(), value)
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
  return { outDir, skipPrivacyCheck, help, only: only.length > 0 ? only : null }
}

function relativeForReport(targetPath) {
  const relative = path.relative(REPO_ROOT, targetPath)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return path.basename(targetPath)
  return relative.replace(/\\/g, '/')
}

function formatBytes(bytes) {
  const kb = bytes / 1024
  const mb = bytes / (1024 * 1024)
  return { bytes, kb: kb.toFixed(1), mb: mb.toFixed(2) }
}

// Limpeza de idioma apenas na captura: o painel real roda com language=en, mas alguns rótulos
// internos ainda não cobertos por src/data/i18n.ts ficam em pt-BR. Este passe (somente DOM da
// página capturada, nunca em src/) traduz esses rótulos e normaliza decimais para o inglês.
function applyEnglishCapturePolish() {
  const parentOf = (node) => node.parentElement || null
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
    const parent = parentOf(node)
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

async function auditDom(page, label, state) {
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

async function openScenePage(browser, origin, scenario, viewport, state) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    locale: 'en-US',
    colorScheme: scenario.theme,
    timezoneId: 'America/Sao_Paulo',
    reducedMotion: 'reduce'
  })
  const storage = scenario.storage ?? {}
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
    timeout: 25_000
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
  await page.addStyleTag({ content: CAPTURE_CSS })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(120)
  return { context, page, bucket }
}

async function locateVisible(page, selector, label, options = {}) {
  const locator = page.locator(selector).first()
  try {
    await locator.waitFor({ state: 'visible', timeout: options.timeout ?? 10_000 })
  } catch {
    throw new Error(`${label}: seletor não encontrado/visível: ${selector}`)
  }
  if (options.scroll !== false) {
    await locator.evaluate(
      (element, block) => {
        element.scrollIntoView({ block, inline: 'nearest' })
      },
      options.block ?? 'center'
    )
    await page.waitForTimeout(options.settleMs ?? 90)
  }
  return locator
}

async function showClickRing(page, selector, label, options = {}) {
  const locator = await locateVisible(page, selector, label, options)
  const box = await locator.boundingBox()
  if (!box || box.width <= 0 || box.height <= 0) {
    throw new Error(`${label}: elemento sem bounding box: ${selector}`)
  }
  const centerX = box.x + box.width / 2
  const centerY = box.y + box.height / 2
  const radius = Math.max(16, Math.min(34, Math.max(box.width, box.height) / 2))
  await page.evaluate(
    ({ x, y, r }) => {
      document.getElementById('showcase-click-ring')?.remove()
      const ring = document.createElement('div')
      ring.id = 'showcase-click-ring'
      ring.className = 'showcase-click-ring'
      ring.style.left = `${x}px`
      ring.style.top = `${y}px`
      ring.style.width = `${r * 2}px`
      ring.style.height = `${r * 2}px`
      ring.style.transform = `translate(-50%, -50%)`
      document.body.appendChild(ring)
    },
    { x: Math.round(centerX), y: Math.round(centerY), r: Math.round(radius) }
  )
  await page.waitForTimeout(120)
  return locator
}

async function clearClickRing(page) {
  await page.evaluate(() => document.getElementById('showcase-click-ring')?.remove())
}

async function collectFrame(page, frames, label, delayMs, state, options = {}) {
  await auditDom(page, label, state)
  const png = await page.screenshot({
    type: 'png',
    animations: 'disabled',
    caret: 'hide',
    fullPage: false
  })
  if (options.clearRing !== false) await clearClickRing(page)
  frames.push({ png, delayMs, label })
  return png
}

async function waitForAny(page, selectors, timeout = 8_000) {
  const deadline = Date.now() + timeout
  for (;;) {
    for (const selector of selectors) {
      const count = await page.locator(selector).count().catch(() => 0)
      if (count > 0) return selector
    }
    if (Date.now() > deadline) {
      throw new Error(`nenhum seletor apareceu em ${timeout}ms: ${selectors.join(' | ')}`)
    }
    await page.waitForTimeout(80)
  }
}

async function clickWithPause(page, locator) {
  await locator.click({ timeout: 8_000 })
  await page.waitForTimeout(110)
  await clearClickRing(page)
}

async function scrollDrawerTo(page, selector, offset = 10) {
  const locator = await locateVisible(page, selector, 'drawer', { scroll: false })
  await locator.evaluate(
    (element, gap) => {
      const drawer = document.getElementById('drawer')
      if (!drawer) return
      const targetTop = element.getBoundingClientRect().top
      const drawerTop = drawer.getBoundingClientRect().top
      const next = Math.max(0, Math.round(drawer.scrollTop + (targetTop - drawerTop) - gap))
      drawer.scrollTop = next
    },
    offset
  )
  await page.waitForTimeout(140)
}

function createState(skipPrivacyCheck) {
  return {
    skipPrivacyCheck,
    privacy: { audits: [], findings: [], fixturesScanned: 0, filesScanned: 0 }
  }
}

async function capturePngTarget(browser, origin, scenario, target, outDir, state) {
  const viewport = { width: target.width, height: target.height }
  const { context, page, bucket } = await openScenePage(browser, origin, scenario, viewport, state)
  try {
    if (target.zoom) {
      await page.evaluate((zoom) => {
        document.body.style.zoom = String(zoom)
      }, target.zoom)
      await page.waitForTimeout(140)
    }
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(120)
    await auditDom(page, `${target.id}:png`, state)
    const png = await page.screenshot({
      type: 'png',
      animations: 'disabled',
      caret: 'hide',
      fullPage: false
    })
    const metadataFindings = scanBufferByKind(png, `${target.file}`)
    state.privacy.filesScanned += 1
    if (metadataFindings.length > 0) {
      state.privacy.findings.push(...metadataFindings)
      if (!state.skipPrivacyCheck) throw new PrivacyLeakError(metadataFindings, `privacy-check metadata (${target.file})`)
    }
    assertSceneHealthy(bucket, target.id)
    const dimensions = readPngDimensions(png)
    fs.mkdirSync(outDir, { recursive: true })
    const outPath = path.join(outDir, target.file)
    fs.writeFileSync(outPath, png)
    return {
      targetId: target.id,
      kind: 'png',
      file: target.file,
      outPath,
      width: dimensions.width,
      height: dimensions.height,
      frames: null,
      encodedFrames: null,
      bytes: png.length,
      title: target.title
    }
  } finally {
    await page.close().catch(() => undefined)
    await context.close().catch(() => undefined)
  }
}

async function finalizeGif(outDir, target, frames, state) {
  if (frames.length < 10) {
    throw new Error(`${target.id}: apenas ${frames.length} frames (mínimo 10 para cadência confortável)`)
  }
  if (process.env.SHOWCASE_DUMP_FRAMES === '1') {
    const dumpDir = path.join(REPO_ROOT, '.tmp', 'showcase-frames', target.id)
    fs.mkdirSync(dumpDir, { recursive: true })
    frames.forEach((frame, index) => {
      fs.writeFileSync(path.join(dumpDir, `${String(index).padStart(2, '0')}.png`), frame.png)
    })
  }
  for (const frame of frames) {
    if (frame.delayMs < 600 || frame.delayMs > 1800) {
      throw new Error(`${target.id}: delay ${frame.delayMs}ms fora da faixa 600-1800ms (${frame.label})`)
    }
  }
  const encoded = encodeGifFromPngFrames(frames, {
    maxColors: 256,
    maxBytes: target.maxBytes ?? GIF_MAX_BYTES_TARGET
  })
  if (encoded.bytes > GIF_MAX_BYTES_HARD_LIMIT) {
    throw new Error(
      `${target.id}: GIF com ${(encoded.bytes / (1024 * 1024)).toFixed(2)} MB excede o limite absoluto de 3.0 MB`
    )
  }
  const metadataFindings = scanBufferByKind(encoded.buffer, target.file)
  state.privacy.filesScanned += 1
  if (metadataFindings.length > 0) {
    state.privacy.findings.push(...metadataFindings)
    if (!state.skipPrivacyCheck) throw new PrivacyLeakError(metadataFindings, `privacy-check metadata (${target.file})`)
  }
  fs.mkdirSync(outDir, { recursive: true })
  const outPath = path.join(outDir, target.file)
  fs.writeFileSync(outPath, encoded.buffer)
  return {
    targetId: target.id,
    kind: 'gif',
    file: target.file,
    outPath,
    width: encoded.width,
    height: encoded.height,
    frames: frames.length,
    encodedFrames: encoded.encodedFrames,
    bytes: encoded.bytes,
    paletteCount: encoded.paletteCount,
    maxColors: encoded.maxColors,
    delaysMs: frames.map((frame) => frame.delayMs),
    encodedDelaysMs: encoded.delaysMs,
    rects: encoded.rects,
    attempts: encoded.attempts ?? 1,
    title: target.title
  }
}

async function capturePipelineGif(browser, origin, scenario, target, outDir, state) {
  const { context, page, bucket } = await openScenePage(browser, origin, scenario, { width: target.width, height: target.height }, state)
  const frames = []
  try {
    const snap = (label, delayMs) => collectFrame(page, frames, label, delayMs, state)
    const action = async (selector, options) => {
      const locator = await showClickRing(page, selector, target.id, options)
      await snap(options.preLabel, options.preDelay ?? 700)
      await clickWithPause(page, locator)
      if (options.waitFor) await page.waitForSelector(options.waitFor, { timeout: options.waitTimeout ?? 8_000 })
      await page.waitForTimeout(options.afterMs ?? 140)
      await snap(options.postLabel, options.postDelay ?? 1200)
    }

    await action('[data-toggle-esteira]', {
      block: 'center',
      preLabel: 'pipeline-pre-open',
      preDelay: 900,
      waitFor: '#tac-esteira',
      postLabel: 'pipeline-open-list',
      postDelay: 1400
    })
    await action('[data-pipe-view="kanban"]', {
      block: 'center',
      preLabel: 'pipeline-pre-kanban',
      preDelay: 700,
      waitFor: '.kb-board',
      postLabel: 'pipeline-kanban',
      postDelay: 1400
    })
    await action('[data-items-tab="backlog"]', {
      block: 'center',
      preLabel: 'pipeline-pre-backlog',
      preDelay: 700,
      waitFor: '.backlog-panel',
      postLabel: 'pipeline-backlog',
      postDelay: 1300
    })
    await action('[data-items-tab="completed"]', {
      block: 'center',
      preLabel: 'pipeline-pre-completed',
      preDelay: 700,
      waitFor: '.done-history-list .done-row',
      postLabel: 'pipeline-completed',
      postDelay: 1500
    })
    await action('[data-items-tab="active"]', {
      block: 'center',
      preLabel: 'pipeline-pre-active-tab',
      preDelay: 650,
      waitFor: '[data-pipe-view="list"]',
      postLabel: 'pipeline-active-kanban',
      postDelay: 1000
    })
    await action('[data-pipe-view="list"]', {
      block: 'center',
      preLabel: 'pipeline-pre-list',
      preDelay: 650,
      waitFor: '.table-pipe',
      postLabel: 'pipeline-active-list',
      postDelay: 1200
    })
    await action('[data-pipe-view="activity"]', {
      block: 'center',
      preLabel: 'pipeline-pre-activity',
      preDelay: 650,
      waitFor: '.activity-feed .act-row',
      postLabel: 'pipeline-activity',
      postDelay: 1300
    })
    await action('[data-toggle-activity]', {
      block: 'center',
      preLabel: 'pipeline-pre-activity-detail',
      preDelay: 650,
      waitFor: '.act-row-expanded .act-detail',
      postLabel: 'pipeline-activity-expanded',
      postDelay: 1600
    })
    assertSceneHealthy(bucket, target.id)
    return await finalizeGif(outDir, target, frames, state)
  } finally {
    await page.close().catch(() => undefined)
    await context.close().catch(() => undefined)
  }
}

async function captureDrawerGif(browser, origin, scenario, target, outDir, state) {
  const { context, page, bucket } = await openScenePage(browser, origin, scenario, { width: target.width, height: target.height }, state)
  const frames = []
  try {
    const snap = (label, delayMs) => collectFrame(page, frames, label, delayMs, state)
    const itemSelector = `[data-open-item="${SHOWCASE_IDS.richItemKey}"]`

    const openLocator = await showClickRing(page, itemSelector, target.id, { block: 'center' })
    await snap('drawer-pre-open', 800)
    await clickWithPause(page, openLocator)
    await page.waitForSelector('.drawer:not([hidden])', { timeout: 8_000 })
    await page.waitForSelector('.drawer [data-exec-gantt="1"]', { timeout: 8_000 })
    await page.waitForSelector('.drawer .insights-audit-body', { timeout: 8_000 })
    await page.waitForTimeout(180)
    await snap('drawer-open-top', 1400)

    await scrollDrawerTo(page, '.drawer [data-exec-graph="1"]', 8)
    await snap('drawer-dag-gantt', 1300)

    const workerNode = `[data-exec-gantt-row="worker:${SHOWCASE_IDS.dispatches.waveW2}"]`
    let locator = await showClickRing(page, `.drawer ${workerNode}`, target.id, { block: 'center' })
    await snap('drawer-pre-worker-node', 700)
    await clickWithPause(page, locator)
    await page.waitForSelector('.drawer [data-exec-inspector]', { timeout: 6_000 })
    await scrollDrawerTo(page, '.drawer [data-exec-inspector]', 10)
    await snap('drawer-inspector-worker', 1400)

    const handoffSelector = '.drawer [data-exec-graph-chain-chip="1"][data-exec-graph-node^="handoff:"]'
    locator = await showClickRing(page, handoffSelector, target.id, { block: 'center' })
    await snap('drawer-pre-handoff-node', 650)
    await clickWithPause(page, locator)
    await page.waitForSelector('.drawer [data-exec-inspector]', { timeout: 6_000 })
    await scrollDrawerTo(page, '.drawer [data-exec-inspector]', 10)
    await snap('drawer-inspector-handoff', 1400)

    const validatorSelector = '.drawer [data-exec-graph-chain-chip="1"][data-exec-graph-node^="validator:"]'
    locator = await showClickRing(page, validatorSelector, target.id, { block: 'center' })
    await snap('drawer-pre-validator-node', 650)
    await clickWithPause(page, locator)
    await page.waitForSelector('.drawer [data-exec-inspector]', { timeout: 6_000 })
    await scrollDrawerTo(page, '.drawer [data-exec-inspector]', 10)
    await snap('drawer-inspector-validator', 1400)

    await scrollDrawerTo(page, '.drawer [data-dom-key="drawer-insights"]', 8)
    await snap('drawer-audit-bento', 1400)

    const skillsReader = '.drawer .insights-skills [data-audit-reader-label="W1"]'
    locator = await showClickRing(page, skillsReader, target.id, { block: 'center' })
    await snap('drawer-pre-audit-reader', 650)
    await clickWithPause(page, locator)
    await page.waitForSelector('.drawer [data-exec-inspector]', { timeout: 6_000 })
    await scrollDrawerTo(page, '.drawer [data-exec-inspector]', 10)
    await snap('drawer-audit-reader-inspector', 1400)

    const longReadReader = '.drawer [data-dom-key="drawer-insights-long-reads"] [data-audit-reader-label="W2"]'
    locator = await showClickRing(page, longReadReader, target.id, { block: 'center' })
    await snap('drawer-pre-long-read-reader', 650)
    await clickWithPause(page, locator)
    await page.waitForTimeout(200)
    await scrollDrawerTo(page, '.drawer [data-exec-inspector]', 10)
    await snap('drawer-long-read-inspector', 1450)

    await scrollDrawerTo(page, '.drawer [data-dom-key="drawer-insights-time"]', 10)
    await snap('drawer-audit-time', 1400)

    assertSceneHealthy(bucket, target.id)
    return await finalizeGif(outDir, target, frames, state)
  } finally {
    await page.close().catch(() => undefined)
    await context.close().catch(() => undefined)
  }
}

async function captureHandoffsTasksGif(browser, origin, scenario, target, outDir, state) {
  const { context, page, bucket } = await openScenePage(browser, origin, scenario, { width: target.width, height: target.height }, state)
  const frames = []
  try {
    const snap = (label, delayMs) => collectFrame(page, frames, label, delayMs, state)
    const action = async (selector, options) => {
      const locator = await showClickRing(page, selector, target.id, options)
      await snap(options.preLabel, options.preDelay ?? 650)
      await clickWithPause(page, locator)
      if (options.waitFor) {
        await page.waitForSelector(options.waitFor, { timeout: options.waitTimeout ?? 8_000 })
      }
      if (options.waitGone) {
        await page.waitForFunction(
          (sel) => !document.querySelector(sel),
          options.waitGone,
          { timeout: options.waitTimeout ?? 8_000 }
        )
      }
      await page.waitForTimeout(options.afterMs ?? 150)
      if (options.rescroll) {
        await page
          .locator(options.rescroll)
          .first()
          .evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'nearest' }))
        await page.waitForTimeout(120)
      }
      await snap(options.postLabel, options.postDelay ?? 1200)
    }

    const frontendCard = `.bot-card[data-bot-card="${SHOWCASE_IDS.bots.frontend}"]`
    await page
      .locator(frontendCard)
      .first()
      .evaluate((element) => element.scrollIntoView({ block: 'start', inline: 'nearest' }))
    await page.waitForTimeout(140)
    await snap('handoffs-initial', 900)

    await action(`[data-toggle-chat-parent="${SHOWCASE_IDS.handoffToggleFrontA}"]`, {
      block: 'center',
      preLabel: 'handoffs-pre-collapse',
      preDelay: 750,
      waitFor: '.bot-chat-node[data-chat-collapsed="1"]',
      postLabel: 'handoffs-collapsed-handoff',
      postDelay: 1300
    })
    await action(`[data-toggle-chat-parent="${SHOWCASE_IDS.handoffToggleFrontA}"]`, {
      block: 'center',
      preLabel: 'handoffs-pre-expand',
      preDelay: 650,
      waitGone: '.bot-chat-node[data-chat-collapsed="1"]',
      postLabel: 'handoffs-expanded-handoff',
      postDelay: 1250
    })
    await action(`[data-toggle-handoff-done="${SHOWCASE_IDS.doneWaveToggleFrontB}"]`, {
      block: 'center',
      preLabel: 'handoffs-pre-done-wave',
      preDelay: 650,
      waitFor: '.bot-chat-done-toggle.is-expanded',
      postLabel: 'handoffs-done-wave-expanded',
      postDelay: 1350
    })
    await action(`[data-toggle-handoff-done="${SHOWCASE_IDS.doneWaveToggleFrontB}"]`, {
      block: 'center',
      preLabel: 'handoffs-pre-done-collapse',
      preDelay: 600,
      waitGone: '.bot-chat-done-toggle.is-expanded',
      postLabel: 'handoffs-done-wave-collapsed',
      postDelay: 1000
    })

    const leadCard = `.bot-card[data-bot-card="${SHOWCASE_IDS.bots.lead}"]`
    await page
      .locator(leadCard)
      .first()
      .evaluate((element) => element.scrollIntoView({ block: 'start', inline: 'nearest' }))
    await page.waitForTimeout(140)
    await action(`[data-task-checklist-toggle="${SHOWCASE_IDS.homeTasksToggleLead}"]`, {
      block: 'center',
      preLabel: 'tasks-pre-expand',
      preDelay: 700,
      waitFor: '.task-checklist-card:not(.is-collapsed) .task-checklist-list',
      postLabel: 'tasks-expanded-2-of-6',
      postDelay: 1300,
      rescroll: `${leadCard} [data-task-checklist-slot]`
    })

    const liveSnapshot = await page.evaluate(() => window.orca.plugin.request('snapshot:initial'))
    const leadTaskSlot = `${leadCard} [data-task-checklist-slot="bot-home:bot-team-lead"]`
    const progressSteps = [
      {
        label: 'tasks-live-3-of-6',
        currentTitle: 'Review responsive layout handoff',
        doneCount: 3,
        activeIndex: 3,
        delay: 1300
      },
      {
        label: 'tasks-live-4-of-6',
        currentTitle: 'Confirm validation checkpoint with QA',
        doneCount: 4,
        activeIndex: 4,
        delay: 1300
      },
      {
        label: 'tasks-live-5-of-6',
        currentTitle: 'Report delivery summary to Operator',
        doneCount: 5,
        activeIndex: 5,
        delay: 1550
      }
    ]
    let revision = Number(liveSnapshot.revision ?? 1)
    for (const step of progressSteps) {
      const bot = liveSnapshot.bots.find((candidate) => candidate.id === SHOWCASE_IDS.bots.lead)
      if (!bot || !bot.homeTasks) throw new Error('fixture sem homeTasks no Team Lead')
      bot.homeTasks.steps = bot.homeTasks.steps.map((item, index) => ({
        ...item,
        status: step.activeIndex === -1 ? 'done' : index < step.doneCount ? 'done' : index === step.activeIndex ? 'in_progress' : 'pending'
      }))
      bot.homeTasks.done = step.doneCount
      bot.homeTasks.total = bot.homeTasks.steps.length
      bot.homeTasks.currentTitle = step.currentTitle
      revision += 1
      liveSnapshot.revision = revision
      liveSnapshot.generatedAtMs = liveSnapshot.generatedAtMs ?? scenario.nowMs
      await page.evaluate((payload) => window.__uiAuditEmit('snapshot', payload), liveSnapshot)
      await page.waitForTimeout(220)
      const progressLocator = page.locator(`${leadTaskSlot} .task-checklist-card`)
      const progressCount = await progressLocator.count()
      const progress = progressCount > 0 ? await progressLocator.first().getAttribute('data-task-checklist-progress') : null
      if (progress !== `${step.doneCount}/${bot.homeTasks.steps.length}`) {
        const slots = await page.$$eval('[data-task-checklist-slot]', (els) =>
          els.map((el) => el.getAttribute('data-task-checklist-slot'))
        )
        const cards = await page.$$eval('.bot-card', (els) => els.map((el) => el.getAttribute('data-bot-card')))
        throw new Error(
          `tasks: progresso esperado ${step.doneCount}/${bot.homeTasks.steps.length}, obtido ${progress}; slots=${slots.join(',')}; cards=${cards.join(',')}; console=${bucket.consoleErrors.join(' | ')}; pageErrors=${bucket.pageErrors.join(' | ')}`
        )
      }
      await page
        .locator(leadTaskSlot)
        .first()
        .evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'nearest' }))
      await page.waitForTimeout(120)
      await snap(step.label, step.delay)
    }
    assertSceneHealthy(bucket, target.id)
    return await finalizeGif(outDir, target, frames, state)
  } finally {
    await page.close().catch(() => undefined)
    await context.close().catch(() => undefined)
  }
}

async function captureTokensCostGif(browser, origin, scenario, target, outDir, state) {
  const { context, page, bucket } = await openScenePage(browser, origin, scenario, { width: target.width, height: target.height }, state)
  const frames = []
  try {
    const snap = (label, delayMs) => collectFrame(page, frames, label, delayMs, state)
    const action = async (selector, options) => {
      const locator = await showClickRing(page, selector, target.id, options)
      await snap(options.preLabel, options.preDelay ?? 650)
      await clickWithPause(page, locator)
      if (options.waitFor) await page.waitForSelector(options.waitFor, { timeout: options.waitTimeout ?? 8_000 })
      await page.waitForTimeout(options.afterMs ?? 150)
      if (options.rescroll) {
        await page
          .locator(options.rescroll)
          .first()
          .evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'nearest' }))
        await page.waitForTimeout(120)
      }
      await snap(options.postLabel, options.postDelay ?? 1250)
    }

    const leadCard = `.bot-card[data-bot-card="${SHOWCASE_IDS.bots.lead}"]`
    await page
      .locator(leadCard)
      .first()
      .evaluate((element) => element.scrollIntoView({ block: 'start', inline: 'nearest' }))
    await page.waitForTimeout(150)
    await snap('tokens-initial-cards', 900)

    await action(`${leadCard} [data-bot-home-collapse-toggle="${SHOWCASE_IDS.bots.lead}"]`, {
      block: 'center',
      preLabel: 'tokens-pre-lead-home-expand',
      preDelay: 650,
      waitFor: `${leadCard} [data-bot-chart-toggle="${SHOWCASE_IDS.bots.lead}"]`,
      postLabel: 'tokens-lead-home-expanded',
      postDelay: 1100,
      rescroll: `${leadCard} .bot-chart-slot`
    })

    await action(`[data-bot-chart-toggle="${SHOWCASE_IDS.bots.lead}"]`, {
      block: 'center',
      preLabel: 'tokens-pre-lead-chart',
      preDelay: 650,
      waitFor: `${leadCard} .bot-chart-block .bot-bar-col`,
      postLabel: 'tokens-lead-chart-base-delta',
      postDelay: 1400,
      rescroll: `${leadCard} .bot-chart-block`
    })

    await action(`${leadCard} .bot-bar-col[data-cache-miss="1"]`, {
      block: 'center',
      preLabel: 'tokens-pre-miss-bar',
      preDelay: 650,
      waitFor: `${leadCard} .round-tools-popover`,
      postLabel: 'tokens-lead-round-popover',
      postDelay: 1400,
      rescroll: `${leadCard} .bot-chart-block`
    })

    const frontCard = `.bot-card[data-bot-card="${SHOWCASE_IDS.bots.frontend}"]`
    await page
      .locator(frontCard)
      .first()
      .evaluate((element) => element.scrollIntoView({ block: 'start', inline: 'nearest' }))
    await page.waitForTimeout(150)
    await action(`${frontCard} [data-bot-home-collapse-toggle="${SHOWCASE_IDS.bots.frontend}"]`, {
      block: 'center',
      preLabel: 'tokens-pre-front-home-expand',
      preDelay: 650,
      waitFor: `${frontCard} [data-bot-chart-toggle="${SHOWCASE_IDS.bots.frontend}"]`,
      postLabel: 'tokens-front-home-expanded',
      postDelay: 1050,
      rescroll: `${frontCard} .bot-chart-slot`
    })

    await action(`[data-bot-chart-toggle="${SHOWCASE_IDS.bots.frontend}"]`, {
      block: 'center',
      preLabel: 'tokens-pre-front-chart',
      preDelay: 650,
      waitFor: `${frontCard} .bot-chart-block .bot-bar-col`,
      postLabel: 'tokens-front-chart-base-delta',
      postDelay: 1400,
      rescroll: `${frontCard} .bot-chart-block`
    })

    const itemSelector = `[data-open-item="${SHOWCASE_IDS.richItemKey}"]`
    await action(itemSelector, {
      block: 'center',
      preLabel: 'tokens-pre-open-item',
      preDelay: 700,
      waitFor: '.drawer:not([hidden])',
      postLabel: 'tokens-drawer-open',
      postDelay: 1200,
      afterMs: 200
    })
    await page.waitForSelector('.drawer [data-exec-gantt="1"]', { timeout: 8_000 })
    await page.waitForSelector('.drawer .insights-audit-body', { timeout: 8_000 })
    await page.waitForTimeout(180)

    await scrollDrawerTo(page, '.drawer .drawer-meta-grid', 8)
    await snap('tokens-drawer-cost-card', 1550)

    await scrollDrawerTo(page, '.drawer [data-exec-graph="1"]', 8)
    await snap('tokens-drawer-workers-base-delta', 1400)

    await action(`.drawer [data-exec-gantt-row="worker:${SHOWCASE_IDS.dispatches.waveW2}"]`, {
      block: 'center',
      preLabel: 'tokens-pre-drawer-worker',
      preDelay: 650,
      waitFor: '.drawer [data-exec-inspector]',
      postLabel: 'tokens-drawer-worker-inspector',
      postDelay: 1500,
      rescroll: '.drawer [data-exec-inspector]'
    })

    assertSceneHealthy(bucket, target.id)
    return await finalizeGif(outDir, target, frames, state)
  } finally {
    await page.close().catch(() => undefined)
    await context.close().catch(() => undefined)
  }
}

/**
 * GIF 5 — Modo Foco Cirúrgico (Proposta A, Item #203 / PR #90).
 * Fluxo didático completo: lista completa -> switch do cabeçalho -> bots ativos em destaque,
 * bot ocioso com item em 1 linha compacta e gaveta de repouso com avatar stack -> expandir e
 * recolher a linha compacta -> abrir e fechar a gaveta -> sair do Modo Foco e restaurar a lista.
 */
export async function captureFocusModeGif(browser, origin, scenario, target, outDir, state) {
  const { context, page, bucket } = await openScenePage(browser, origin, scenario, { width: target.width, height: target.height }, state)
  const frames = []
  try {
    const switchSelector = '.bots-head-row .focus-switch[data-toggle-focus-mode="1"]'
    const qaId = SHOWCASE_IDS.bots.qa
    const qaCardSelector = `.bots-grid .bot-card[data-bot-card="${qaId}"]`
    const pendingRowSelector = `${qaCardSelector}[data-focus-pending-row="${qaId}"][data-focus-density="compact"]`
    const pendingToggleSelector = `${pendingRowSelector} [data-toggle-focus-pending="${qaId}"]`
    const restDrawerToggleSelector = '.focus-rest-drawer-toggle[data-toggle-focus-rest-drawer="1"]'
    const snap = (label, delayMs) => collectFrame(page, frames, label, delayMs, state)
    const scrollTo = async (selector, block = 'center') => {
      const locator = page.locator(selector).first()
      if ((await locator.count()) === 0) return
      await locator.evaluate((element, align) => element.scrollIntoView({ block: align, inline: 'nearest' }), block)
      await page.waitForTimeout(140)
    }
    const clickStep = async (selector, options = {}) => {
      const locator = await showClickRing(page, selector, target.id, { block: options.block ?? 'center' })
      await snap(options.preLabel, options.preDelay ?? 700)
      await clickWithPause(page, locator)
      for (const waitSelector of options.waitFor ?? []) {
        await page.waitForSelector(waitSelector, { timeout: options.waitTimeout ?? 8_000 })
      }
      if (options.waitGone) {
        await page.waitForFunction(
          (sel) => !document.querySelector(sel),
          options.waitGone,
          { timeout: options.waitTimeout ?? 8_000 }
        )
      }
      await page.waitForTimeout(options.afterMs ?? 160)
      if (options.rescroll) await scrollTo(options.rescroll, options.rescrollBlock ?? 'center')
      await snap(options.postLabel, options.postDelay ?? 1400)
    }

    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(140)
    await snap('focus-initial-full-list', 1100)

    await clickStep(switchSelector, {
      block: 'center',
      preLabel: 'focus-pre-enable',
      preDelay: 750,
      waitFor: [
        '.focus-switch[aria-checked="true"]',
        '.bots-grid .bot-card.bot-focus-running',
        pendingRowSelector,
        '.focus-rest-drawer'
      ],
      postLabel: 'focus-enabled-active-header',
      postDelay: 1500,
      rescroll: '.bots-head-row',
      rescrollBlock: 'start'
    })

    await clickStep(pendingToggleSelector, {
      block: 'center',
      preLabel: 'focus-pre-expand-pending',
      preDelay: 700,
      waitFor: [`${qaCardSelector}.bot-focus-pending-expanded .bot-head`],
      postLabel: 'focus-pending-expanded-card',
      postDelay: 1400,
      rescroll: qaCardSelector,
      rescrollBlock: 'start'
    })

    await clickStep(`${qaCardSelector}.bot-focus-pending-expanded [data-toggle-focus-pending="${qaId}"]`, {
      block: 'center',
      preLabel: 'focus-pre-collapse-pending',
      preDelay: 700,
      waitFor: [pendingRowSelector],
      postLabel: 'focus-pending-compact-again',
      postDelay: 1200,
      rescroll: '.focus-rest-drawer',
      rescrollBlock: 'center'
    })

    await clickStep(restDrawerToggleSelector, {
      block: 'center',
      preLabel: 'focus-pre-open-rest-drawer',
      preDelay: 700,
      waitFor: ['[data-focus-rest-drawer-body="1"]', '.focus-rest-drawer-body .bot-card[data-bot-card]'],
      postLabel: 'focus-rest-drawer-open',
      postDelay: 1500,
      rescroll: '.focus-rest-drawer',
      rescrollBlock: 'center'
    })

    await clickStep(restDrawerToggleSelector, {
      block: 'center',
      preLabel: 'focus-pre-close-rest-drawer',
      preDelay: 700,
      waitGone: '[data-focus-rest-drawer-body="1"]',
      waitFor: ['.focus-rest-drawer-toggle[aria-expanded="false"]'],
      postLabel: 'focus-rest-drawer-closed',
      postDelay: 1200,
      rescroll: '.focus-rest-drawer',
      rescrollBlock: 'center'
    })

    await clickStep(switchSelector, {
      block: 'center',
      preLabel: 'focus-pre-disable',
      preDelay: 750,
      waitFor: [
        '.focus-switch[aria-checked="false"]',
        `.bots-grid .bot-card[data-bot-card="${SHOWCASE_IDS.bots.docs}"]`,
        `.bots-grid .bot-card[data-bot-card="${SHOWCASE_IDS.bots.reviewer}"]`
      ],
      waitGone: '.focus-rest-drawer',
      postLabel: 'focus-disabled-restored',
      postDelay: 1500,
      rescroll: '.bots-head-row',
      rescrollBlock: 'start'
    })

    assertSceneHealthy(bucket, target.id)
    return await finalizeGif(outDir, target, frames, state)
  } finally {
    await page.close().catch(() => undefined)
    await context.close().catch(() => undefined)
  }
}

const CAPTURE_BY_TARGET = {
  pipeline: capturePipelineGif,
  'drawer-dag-gantt': captureDrawerGif,
  'handoffs-tasks': captureHandoffsTasksGif,
  'tokens-cost': captureTokensCostGif,
  'focus-mode': captureFocusModeGif
}

function buildReportMarkdown({ results, skipped, privacy, scenarioCount, browserVersion, chromiumSource, durationMs }) {
  const now = new Date()
  const stamp = now.toISOString()
  const lines = []
  lines.push('# Showcase Capture Report — Item #204 (Frente A)')
  lines.push('')
  lines.push(`- Gerado em: ${stamp}`)
  lines.push(`- Duração da captura: ${(durationMs / 1000).toFixed(1)}s`)
  lines.push(`- Chromium: ${chromiumSource} ${browserVersion}`)
  lines.push(`- Cenários de fixture: ${scenarioCount} (language: en, dados 100% fictícios)`)
  lines.push(`- Pipeline: \`node scripts/capture-showcase.mjs\` (ou \`npm run showcase:capture\`)`)
  lines.push('')
  lines.push('## Arquivos gerados')
  lines.push('')
  lines.push('| Arquivo | Tipo | Dimensões | Frames | Bytes | KB | MB | Detalhes |')
  lines.push('| --- | --- | --- | --- | ---: | ---: | ---: | --- |')
  for (const result of results) {
    if (result.skipped) {
      lines.push(`| ${result.targetId} | — | — | — | — | — | — | pulado: ${result.reason ?? 'indisponível'} |`)
      continue
    }
    const size = formatBytes(result.bytes)
    const dimensions = `${result.width}x${result.height}`
    const frames =
      result.kind === 'gif'
        ? result.encodedFrames === result.frames
          ? String(result.frames)
          : `${result.encodedFrames}/${result.frames}`
        : '—'
    let details = result.title
    if (result.kind === 'gif') {
      const delays = result.encodedDelaysMs ?? result.delaysMs ?? []
      const minDelay = delays.length ? Math.min(...delays) : 0
      const maxDelay = delays.length ? Math.max(...delays) : 0
      const colorNote =
        result.maxColors && result.maxColors < 256
          ? ` · fallback ${result.maxColors} cores`
          : ` · ${result.paletteCount} cores`
      details = `${result.title} · delays ${minDelay}-${maxDelay}ms · delta cropping${colorNote} · tentativas ${result.attempts ?? 1}`
    }
    lines.push(
      `| \`${relativeForReport(result.outPath)}\` | ${result.kind.toUpperCase()} | ${dimensions} | ${frames} | ${size.bytes} | ${size.kb} | ${size.mb} | ${details} |`
    )
  }
  for (const entry of skipped) {
    if (results.some((result) => result.targetId === entry.targetId)) continue
    lines.push(`| ${entry.targetId} | — | — | — | — | — | — | pulado: ${entry.reason} |`)
  }
  lines.push('')
  lines.push('## Auditoria automatizada de privacidade')
  lines.push('')
  lines.push(`- Blocklist rígida: ${ALL_FORBIDDEN_TERMS.length} termos proibidos (case-insensitive, inclui variantes de path).`)
  lines.push(`- Fixtures varridas (JSON completo): ${privacy.fixturesScanned} cenários (${scenarioCount} disponíveis).`)
  lines.push(`- DOM renderizado auditado: ${privacy.audits.length} estados (document.body.innerText + document.documentElement.innerHTML + title).`)
  lines.push(`- Arquivos gerados auditados (metadados PNG/GIF): ${privacy.filesScanned}.`)
  lines.push(`- Vazamentos encontrados: ${privacy.findings.length}.`)
  lines.push(`- Resultado: ${privacy.findings.length === 0 ? 'APROVADO (zero leaks)' : 'REPROVADO'}`)
  lines.push('')
  lines.push('## GIF 5 — Modo Foco Cirúrgico (Proposta A, Item #203 / PR #90)')
  lines.push('')
  lines.push('Comando exato para regravar apenas o GIF 5:')
  lines.push('')
  lines.push('```powershell')
  lines.push('node scripts/capture-showcase.mjs --only focus-mode')
  lines.push('```')
  lines.push('')
  const focusResult = results.find((result) => result.targetId === 'focus-mode')
  if (focusResult?.skipped) {
    lines.push(`- Status nesta execução: PULADO — ${focusResult.reason}`)
  } else if (focusResult) {
    lines.push(
      `- Status nesta execução: CAPTURADO (\`${relativeForReport(focusResult.outPath)}\`, ${focusResult.frames} frames, ${formatBytes(focusResult.bytes).mb} MB) — switch \`.focus-switch[data-toggle-focus-mode="1"]\`, linha compacta \`.bot-focus-pending-row\` e gaveta \`.focus-rest-drawer\` presentes no DOM.`
    )
  } else {
    lines.push('- Status nesta execução: não solicitado (use `--only focus-mode`).')
  }
  lines.push('')
  lines.push('O fluxo gravado percorre: lista completa -> clique no switch discreto do cabeçalho -> Modo Foco ativo (bots rodando em destaque, bot ocioso com item em 1 linha compacta, gaveta de repouso com avatar stack) -> expandir e recolher a linha compacta -> abrir e fechar a gaveta de repouso -> sair do Modo Foco e restaurar a lista completa.')
  lines.push('')
  lines.push('## Notas técnicas')
  lines.push('')
  lines.push('- Capturas em Chromium headless (`deviceScaleFactor: 1`, `locale: en-US`, `timezoneId: America/Sao_Paulo`, idioma do painel `en`).')
  lines.push('- PNGs em captura de viewport: `cover.png` 1600x1000 (<= 1024 KB, zoom 1.15); `screenshot-dark.png`/`screenshot-light.png` 1280x800 (zoom 0.86) para exibir todos os blocos sem cortes ou scrollbars.')
  lines.push('- Limpeza de idioma apenas no DOM capturado (`applyEnglishCapturePolish`): traduz rótulos internos do painel ainda não cobertos por `src/data/i18n.ts` (ex.: `Decisão humana` → `Human gate`, `desde` → `since`, decimais com ponto) sem alterar nenhum arquivo de `src/`.')
  lines.push('- GIFs com 1024x640, 10-22 keyframes, delays entre 600ms e 1800ms, anel de clique injetado apenas pelo script de captura e paleta global adaptativa (median cut) + LZW GIF89a + delta cropping por sub-retângulo + loop infinito.')
  lines.push('- `privacy-check` roda por padrão antes de gravar cada frame/PNG e nos metadados dos arquivos; `--skip-privacy-check` existe mas nunca é o default.')
  lines.push('- O relatório não é commitado; os assets gerados ficam em `assets/`.')
  lines.push('')
  return `${lines.join('\n')}\n`
}

async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`showcase: ${error instanceof Error ? error.message : String(error)}`)
    console.error('uso: node scripts/capture-showcase.mjs [--only <id>] [--out-dir <dir>] [--skip-privacy-check]')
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
      console.error(
        fixtureFindings
          .slice(0, 20)
          .map((finding) => `- [${finding.label}] "${finding.term}" em "${finding.excerpt}"`)
          .join('\n')
      )
      process.exitCode = 1
      return
    }
    console.log(
      `showcase: privacy-check fixtures OK (${scenarios.length} cenários, ${ALL_FORBIDDEN_TERMS.length} termos proibidos)`
    )
  } else {
    console.warn('showcase: AVISO — --skip-privacy-check ativo; auditoria anti-vazamento não bloqueará a captura')
  }

  const selectedTargets = args.only
    ? TARGETS.filter((target) => args.only.includes(target.id))
    : TARGETS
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
  const skipped = []
  let browserVersion = ''
  try {
    browser = await deps.playwright.chromium.launch({
      executablePath: chromium.path,
      headless: true,
      args: [
        '--disable-gpu',
        '--force-device-scale-factor=1',
        '--no-first-run',
        '--no-default-browser-check',
        '--hide-scrollbars'
      ]
    })
    browserVersion = browser.version()
    console.log(
      `showcase: bundle=${bundle.bytes}B esbuild=${bundle.compileMs}ms chromium=${chromium.source} ${browserVersion}`
    )
    fs.mkdirSync(args.outDir, { recursive: true })
    for (const target of selectedTargets) {
      const scenario = scenarioMap.get(target.scenarioId)
      if (!scenario) throw new Error(`cenário ausente para o alvo ${target.id}: ${target.scenarioId}`)
      const targetStarted = performance.now()
      if (target.kind === 'png') {
        const result = await capturePngTarget(browser, server.origin, scenario, target, args.outDir, state)
        results.push(result)
        const size = formatBytes(result.bytes)
        console.log(
          `showcase: [png] ${result.file} ${result.width}x${result.height} ${size.bytes}B (${size.kb} KB, ${size.mb} MB) em ${Math.round(performance.now() - targetStarted)}ms`
        )
      } else {
        const capture = CAPTURE_BY_TARGET[target.id]
        if (!capture) throw new Error(`capturador não implementado para ${target.id}`)
        const result = await capture(browser, server.origin, scenario, target, args.outDir, state)
        if (result?.skipped) {
          skipped.push(result)
          console.log(`showcase: [skip] ${target.id} — ${result.reason}`)
        } else {
          results.push(result)
          const size = formatBytes(result.bytes)
          console.log(
            `showcase: [gif] ${result.file} ${result.width}x${result.height} frames=${result.encodedFrames}/${result.frames} ${size.bytes}B (${size.kb} KB, ${size.mb} MB) cores=${result.paletteCount} em ${Math.round(performance.now() - targetStarted)}ms`
          )
        }
      }
    }
    if (state.privacy.findings.length > 0 && !args.skipPrivacyCheck) {
      throw new PrivacyLeakError(state.privacy.findings, 'privacy-check consolidado')
    }
    const durationMs = Math.round(performance.now() - startedAt)
    const report = buildReportMarkdown({
      results,
      skipped,
      privacy: state.privacy,
      scenarioCount: scenarios.length,
      browserVersion,
      chromiumSource: chromium.source,
      durationMs
    })
    const reportFindings = scanText(report, 'capture-report')
    if (reportFindings.length > 0 && !args.skipPrivacyCheck) {
      state.privacy.findings.push(...reportFindings)
      throw new PrivacyLeakError(reportFindings, 'privacy-check relatório')
    }
    if (!args.only || args.only.length === TARGETS.length) {
      fs.writeFileSync(REPORT_PATH, report, 'utf8')
    }
    console.log(
      `showcase: privacy-check OK — ${state.privacy.audits.length} estados de DOM e ${state.privacy.filesScanned} arquivo(s) auditados, zero vazamentos (${ALL_FORBIDDEN_TERMS.length} termos)`
    )
    console.log(`showcase: ${results.length} arquivo(s) gerado(s), ${skipped.length} alvo(s) pulado(s), ${(durationMs / 1000).toFixed(1)}s`)
    if (!args.only || args.only.length === TARGETS.length) {
      console.log(`showcase: relatório salvo em ${relativeForReport(REPORT_PATH)}`)
    }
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
