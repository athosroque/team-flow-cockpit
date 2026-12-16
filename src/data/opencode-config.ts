// Leitura do modelo padrão global do OpenCode no host local
// (`~/.config/opencode/opencode.jsonc`, fallback `.json`), com parser JSONC tolerante e
// cache leve em memória. Módulo Node-only: usado pela camada backend/coletor, nunca pela UI.
import { promises as fs } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

export const OPENCODE_CONFIG_CACHE_TTL_MS = 5_000

export interface OpenCodeGlobalModelOptions {
  homeDir?: string
  env?: NodeJS.ProcessEnv
  now?: number
  ttlMs?: number
  readFile?: (filePath: string) => Promise<string | null>
}

interface CacheEntry {
  model: string | null
  expiresAt: number
}

const GLOBAL_MODEL_CACHE_MAX_ENTRIES = 16
const globalModelCache = new Map<string, CacheEntry>()

function cleanupExpiredGlobalModelCache(now: number): void {
  for (const [key, entry] of globalModelCache) {
    if (now >= entry.expiresAt) globalModelCache.delete(key)
  }
}

function cacheGlobalModel(cacheKey: string, entry: CacheEntry, now: number): void {
  cleanupExpiredGlobalModelCache(now)
  if (globalModelCache.has(cacheKey)) globalModelCache.delete(cacheKey)
  while (globalModelCache.size >= GLOBAL_MODEL_CACHE_MAX_ENTRIES) {
    const oldest = globalModelCache.keys().next().value
    if (oldest === undefined) break
    globalModelCache.delete(oldest)
  }
  globalModelCache.set(cacheKey, entry)
}

/** Remove comentários de linha e de bloco do JSONC sem mexer em strings (URLs etc.). */
export function stripJsoncComments(source: string): string {
  let out = ''
  let index = 0
  let inString = false
  let inLineComment = false
  let inBlockComment = false
  while (index < source.length) {
    const char = source[index]
    const next = source[index + 1]
    if (inLineComment) {
      if (char === '\n' || char === '\r') {
        inLineComment = false
        out += char
      }
      index += 1
      continue
    }
    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false
        index += 2
      } else {
        index += 1
      }
      continue
    }
    if (inString) {
      out += char
      if (char === '\\') {
        out += next ?? ''
        index += 2
        continue
      }
      if (char === '"') inString = false
      index += 1
      continue
    }
    if (char === '"') {
      inString = true
      out += char
      index += 1
      continue
    }
    if (char === '/' && next === '/') {
      inLineComment = true
      index += 2
      continue
    }
    if (char === '/' && next === '*') {
      inBlockComment = true
      index += 2
      continue
    }
    out += char
    index += 1
  }
  return out
}

/** Remove vírgulas finais antes de `}`/`]` fora de strings. */
export function stripJsoncTrailingCommas(source: string): string {
  let out = ''
  let index = 0
  let inString = false
  while (index < source.length) {
    const char = source[index]
    if (inString) {
      out += char
      if (char === '\\') {
        out += source[index + 1] ?? ''
        index += 2
        continue
      }
      if (char === '"') inString = false
      index += 1
      continue
    }
    if (char === '"') {
      inString = true
      out += char
      index += 1
      continue
    }
    if (char === ',') {
      let lookahead = index + 1
      while (lookahead < source.length && /\s/.test(source[lookahead])) lookahead += 1
      if (source[lookahead] === '}' || source[lookahead] === ']') {
        index += 1
        continue
      }
    }
    out += char
    index += 1
  }
  return out
}

/** Parser JSONC tolerante: comentários de linha/bloco e trailing commas. */
export function parseJsonc<T = unknown>(source: string): T {
  const withoutBom = source.replace(/^\uFEFF/, '')
  const clean = stripJsoncTrailingCommas(stripJsoncComments(withoutBom))
  return JSON.parse(clean) as T
}

export function parseJsoncObject(source: string): Record<string, unknown> | null {
  try {
    const parsed = parseJsonc<unknown>(source)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

export function resolveHomeDir(
  env: NodeJS.ProcessEnv = process.env,
  fallback: string = os.homedir(),
  platform: NodeJS.Platform = process.platform
): string {
  const home = env.HOME?.trim()
  const userProfile = env.USERPROFILE?.trim()
  if (platform === 'win32') {
    if (userProfile) return userProfile
    if (home) return home
    return fallback
  }
  if (home) return home
  if (userProfile) return userProfile
  return fallback
}

export function opencodeConfigPaths(
  homeDir?: string | null,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const home = (homeDir ?? '').trim() || resolveHomeDir(env)
  const configDir = path.join(home, '.config', 'opencode')
  return [path.join(configDir, 'opencode.jsonc'), path.join(configDir, 'opencode.json')]
}

export function clearOpencodeConfigCache(): void {
  globalModelCache.clear()
}

function extractModelFromRaw(raw: string): string | null {
  const parsed = parseJsoncObject(raw)
  if (!parsed) return null
  const model = typeof parsed.model === 'string' ? parsed.model.trim() : ''
  return model || null
}

async function defaultReadFile(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf8')
  } catch {
    return null
  }
}

/**
 * Modelo global configurado no OpenCode (`opencode.jsonc`; fallback `opencode.json`).
 * O resultado (inclusive `null`) fica em cache em memória por alguns segundos.
 */
export async function readOpencodeGlobalModel(
  options: OpenCodeGlobalModelOptions = {}
): Promise<string | null> {
  const paths = opencodeConfigPaths(options.homeDir, options.env)
  const cacheKey = paths.join('|')
  const now = options.now ?? Date.now()
  const ttlMs = options.ttlMs ?? OPENCODE_CONFIG_CACHE_TTL_MS
  cleanupExpiredGlobalModelCache(now)
  const cached = globalModelCache.get(cacheKey)
  if (cached && now < cached.expiresAt) return cached.model

  const readFile = options.readFile ?? defaultReadFile
  let model: string | null = null
  for (const filePath of paths) {
    let raw: string | null = null
    try {
      raw = await readFile(filePath)
    } catch {
      raw = null
    }
    if (raw == null) continue
    const candidate = extractModelFromRaw(raw)
    if (candidate) {
      model = candidate
      break
    }
  }
  cacheGlobalModel(cacheKey, { model, expiresAt: now + ttlMs }, now)
  return model
}
