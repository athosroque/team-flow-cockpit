import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadPlaywrightCore } from './ui-audit-deps.mjs'

function isFile(candidate) {
  try {
    return fs.statSync(candidate).isFile()
  } catch {
    return false
  }
}

function revisionOf(name) {
  const match = /-(\d+)$/.exec(name)
  return match ? Number(match[1]) : -1
}

function playwrightCacheRoots(env) {
  const explicit = (env.PLAYWRIGHT_BROWSERS_PATH ?? '').trim()
  if (explicit) return [path.resolve(explicit)]
  const home = env.USERPROFILE || env.HOME || os.homedir()
  if (process.platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
    return [path.join(localAppData, 'ms-playwright')]
  }
  if (process.platform === 'darwin') return [path.join(home, 'Library', 'Caches', 'ms-playwright')]
  return [path.join(home, '.cache', 'ms-playwright')]
}

function chromiumBinaryPaths(dir) {
  if (process.platform === 'win32') return [path.join(dir, 'chrome-win', 'chrome.exe')]
  if (process.platform === 'darwin') {
    return [
      path.join(dir, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
      path.join(
        dir,
        'chrome-mac-arm64',
        'Google Chrome for Testing.app',
        'Contents',
        'MacOS',
        'Google Chrome for Testing'
      )
    ]
  }
  return [path.join(dir, 'chrome-linux', 'chrome'), path.join(dir, 'chrome-linux64', 'chrome')]
}

function headlessShellPaths(dir) {
  if (process.platform === 'win32') return [path.join(dir, 'chrome-win', 'headless_shell.exe')]
  if (process.platform === 'darwin') return [path.join(dir, 'chrome-mac', 'headless_shell')]
  return [path.join(dir, 'chrome-linux', 'headless_shell')]
}

function cachedBrowserCandidates(env) {
  const full = []
  const shell = []
  for (const root of playwrightCacheRoots(env)) {
    let entries
    try {
      entries = fs.readdirSync(root, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const base = path.join(root, entry.name)
      if (/^chromium-\d+$/.test(entry.name)) {
        for (const candidate of chromiumBinaryPaths(base)) {
          if (isFile(candidate)) {
            full.push({
              path: candidate,
              source: `ms-playwright:${entry.name}`,
              revision: revisionOf(entry.name)
            })
          }
        }
      } else if (/^chromium_headless_shell-\d+$/.test(entry.name)) {
        for (const candidate of headlessShellPaths(base)) {
          if (isFile(candidate)) {
            shell.push({
              path: candidate,
              source: `ms-playwright:${entry.name}`,
              revision: revisionOf(entry.name)
            })
          }
        }
      }
    }
  }
  const byNewest = (a, b) => b.revision - a.revision || a.path.localeCompare(b.path)
  return [...full.sort(byNewest), ...shell.sort(byNewest)]
}

function installedBrowserCandidates(env) {
  if (process.platform !== 'win32') return []
  const programFiles = env.ProgramFiles || 'C:\\Program Files'
  const programFilesX86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const localAppData = env.LOCALAPPDATA || ''
  const raw = [
    { path: path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'), source: 'chrome-installed' },
    { path: path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'), source: 'chrome-installed' },
    ...(localAppData
      ? [{ path: path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'), source: 'chrome-installed' }]
      : []),
    { path: path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), source: 'edge-installed' },
    { path: path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), source: 'edge-installed' },
    ...(localAppData
      ? [{ path: path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), source: 'edge-installed' }]
      : [])
  ]
  const seen = new Set()
  return raw.filter((candidate) => {
    const key = path.resolve(candidate.path).toLowerCase()
    if (seen.has(key) || !isFile(candidate.path)) return false
    seen.add(key)
    return true
  })
}

export async function resolveChromiumExecutable(env = process.env, options = {}) {
  const override = (env.UI_AUDIT_CHROMIUM_PATH ?? '').trim()
  if (override) {
    const resolved = path.resolve(override)
    if (!isFile(resolved)) {
      throw new Error(`UI_AUDIT_CHROMIUM_PATH aponta para um executável inexistente: ${resolved}`)
    }
    return { path: resolved, source: 'env:UI_AUDIT_CHROMIUM_PATH' }
  }
  const cached = cachedBrowserCandidates(env)[0]
  if (cached) return { path: cached.path, source: cached.source }
  const installed = installedBrowserCandidates(env)[0]
  if (installed) return { path: installed.path, source: installed.source }
  try {
    const playwright = options.playwright ?? (await loadPlaywrightCore({ env }))
    const fallback = playwright.chromium?.executablePath?.()
    if (fallback && isFile(fallback)) return { path: fallback, source: 'playwright-default' }
  } catch {}
  throw new Error(
    'Chromium não encontrado: defina UI_AUDIT_CHROMIUM_PATH ou tenha cache ms-playwright, Chrome ou Edge instalado.'
  )
}
