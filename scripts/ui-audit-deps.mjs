import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_REPO_ROOT = path.resolve(MODULE_DIR, '..')
export const INSTALL_HINT =
  'PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install --no-audit --no-fund --no-package-lock'
const PACKAGE_NAMES = ['esbuild', 'playwright-core']

function isDir(candidate) {
  try {
    return fs.statSync(candidate).isDirectory()
  } catch {
    return false
  }
}

function isFile(candidate) {
  try {
    return fs.statSync(candidate).isFile()
  } catch {
    return false
  }
}

function normalizeNodeModulesRoot(raw) {
  const resolved = path.resolve(raw)
  for (const packageName of PACKAGE_NAMES) {
    if (isDir(path.join(resolved, packageName))) return resolved
  }
  const nested = path.join(resolved, 'node_modules')
  if (isDir(nested)) {
    for (const packageName of PACKAGE_NAMES) {
      if (isDir(path.join(nested, packageName))) return nested
    }
  }
  return resolved
}

function fallbackRoots({ repoRoot, cwd, env }) {
  const roots = []
  const add = (root, source) => {
    if (root) roots.push({ root, source })
  }
  add(path.resolve(repoRoot, '..', 'orca', 'node_modules'), 'fallback:../orca/node_modules')
  const home = (env.USERPROFILE || env.HOME || '').trim()
  if (home) add(path.join(home, 'src', 'orca', 'node_modules'), 'fallback:~/src/orca/node_modules')
  if (env.APPDATA) add(path.join(env.APPDATA, 'npm', 'node_modules'), 'fallback:%APPDATA%/npm/node_modules')
  if (home) add(path.join(home, 'AppData', 'Roaming', 'npm', 'node_modules'), 'fallback:~/AppData/Roaming/npm/node_modules')
  if (cwd && path.resolve(cwd) !== path.resolve(repoRoot)) {
    add(path.resolve(cwd, '..', 'orca', 'node_modules'), 'fallback:../orca/node_modules (cwd)')
  }
  return roots
}

export function resolvePackageEntry(packageName, options = {}) {
  const repoRoot = path.resolve(options.repoRoot ?? DEFAULT_REPO_ROOT)
  const cwd = path.resolve(options.cwd ?? process.cwd())
  const env = options.env ?? process.env
  const tried = []
  const attempt = (basePath, source) => {
    try {
      const resolved = createRequire(basePath).resolve(packageName)
      if (resolved && isFile(resolved)) return { entryPath: resolved, source, packageName }
    } catch {}
    tried.push(source)
    return null
  }

  const local = attempt(path.join(repoRoot, 'package.json'), 'local:node_modules')
  if (local) return { ...local, tried }
  if (cwd !== repoRoot) {
    const cwdLocal = attempt(path.join(cwd, 'package.json'), 'local:cwd/node_modules')
    if (cwdLocal) return { ...cwdLocal, tried }
  }

  const envRaw = (env.UI_AUDIT_NODE_MODULES ?? '').trim()
  if (envRaw) {
    const envRoot = normalizeNodeModulesRoot(envRaw)
    const fromEnv = attempt(path.join(envRoot, 'package.json'), 'env:UI_AUDIT_NODE_MODULES')
    if (fromEnv) return { ...fromEnv, tried }
  }

  for (const candidate of fallbackRoots({ repoRoot, cwd, env })) {
    const root = normalizeNodeModulesRoot(candidate.root)
    const fromFallback = attempt(path.join(root, 'package.json'), candidate.source)
    if (fromFallback) return { ...fromFallback, tried }
  }

  return { entryPath: '', source: '', packageName, tried }
}

function missingDependencyMessage(packageName, tried) {
  const sources = tried.length > 0 ? tried.join(', ') : 'nenhum caminho verificado'
  return `ui-audit: dependência "${packageName}" não encontrada (tentado: ${sources}); rode: ${INSTALL_HINT}`
}

export async function loadEsbuild(options = {}) {
  const resolved = resolvePackageEntry('esbuild', options)
  if (!resolved.entryPath) throw new Error(missingDependencyMessage('esbuild', resolved.tried))
  const mod = await import(pathToFileURL(resolved.entryPath).href)
  const api = mod.default && typeof mod.default.build === 'function' ? mod.default : mod
  if (!api || typeof api.build !== 'function') {
    throw new Error(`ui-audit: esbuild carregado de ${resolved.source}, mas build() não está disponível`)
  }
  return { build: api.build, entryPath: resolved.entryPath, source: resolved.source }
}

export async function loadPlaywrightCore(options = {}) {
  const resolved = resolvePackageEntry('playwright-core', options)
  if (!resolved.entryPath) throw new Error(missingDependencyMessage('playwright-core', resolved.tried))
  const mod = await import(pathToFileURL(resolved.entryPath).href)
  const api = mod.chromium ? mod : (mod.default ?? mod)
  if (!api || !api.chromium) {
    throw new Error(`ui-audit: playwright-core carregado de ${resolved.source}, mas chromium não está disponível`)
  }
  return { chromium: api.chromium, entryPath: resolved.entryPath, source: resolved.source }
}

export async function loadUiAuditDeps(options = {}) {
  const [esbuild, playwright] = await Promise.all([loadEsbuild(options), loadPlaywrightCore(options)])
  return { esbuild, playwright }
}
