import { existsSync, readFileSync, statSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

export interface ModelContextCatalog {
  providers: Map<string, Map<string, number>>
}

export interface ModelContextReadOptions {
  homedir?: string
  env?: NodeJS.ProcessEnv
  cachePath?: string
}

const PROVIDER_ALIASES: Record<string, readonly string[]> = {
  antigravity: ['google', 'opencode'],
  gemini: ['google'],
  'gemini-cli': ['google'],
  claude: ['anthropic', 'opencode'],
  'claude-code': ['anthropic', 'opencode'],
  anthropic: ['anthropic', 'opencode'],
  opencode2: ['opencode'],
  'open-code': ['opencode'],
  'opencode-go': ['opencode-go', 'opencode']
}

interface ModelSourceParts {
  engine?: string
  provider?: string
  model: string
}

function normalizeProvider(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '-')
}

function normalizeModelId(value: string): string {
  return value.trim().toLowerCase()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function parseModelContextCatalog(jsonText: string): ModelContextCatalog | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const providersRaw = isRecord(parsed.providers) ? parsed.providers : parsed
  const providers = new Map<string, Map<string, number>>()
  for (const [providerKey, providerValue] of Object.entries(providersRaw)) {
    if (!isRecord(providerValue)) continue
    const modelsRaw = providerValue.models
    if (!isRecord(modelsRaw)) continue
    const models = new Map<string, number>()
    for (const [modelKey, modelValue] of Object.entries(modelsRaw)) {
      if (!isRecord(modelValue)) continue
      const limit = modelValue.limit
      if (!isRecord(limit)) continue
      const context = limit.context
      if (typeof context === 'number' && Number.isFinite(context) && context > 0) {
        models.set(normalizeModelId(modelKey), Math.round(context))
      }
    }
    if (models.size > 0) providers.set(normalizeProvider(providerKey), models)
  }
  return providers.size > 0 ? { providers } : null
}

function parseSourceParts(source: string): ModelSourceParts | null {
  const parts = source
    .trim()
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length === 0) return null
  if (parts.length === 1) return { model: parts[0] }
  if (parts.length === 2) return { provider: parts[0], model: parts[1] }
  return {
    engine: parts[0],
    provider: parts[parts.length - 2],
    model: parts[parts.length - 1]
  }
}

function providerCandidates(provider?: string, engine?: string): string[] {
  const candidates: string[] = []
  const push = (value?: string) => {
    if (!value) return
    const key = normalizeProvider(value)
    if (!key) return
    if (!candidates.includes(key)) candidates.push(key)
  }
  push(provider)
  if (provider) {
    for (const alias of PROVIDER_ALIASES[normalizeProvider(provider)] ?? []) push(alias)
  }
  push(engine)
  if (engine) {
    for (const alias of PROVIDER_ALIASES[normalizeProvider(engine)] ?? []) push(alias)
  }
  if (candidates.length === 0) candidates.push('opencode')
  return candidates
}

function lookupModelContext(
  catalog: ModelContextCatalog,
  provider: string,
  model: string
): number | undefined {
  const models = catalog.providers.get(provider)
  if (!models) return undefined
  const direct = models.get(model)
  if (direct !== undefined) return direct
  const withoutDate = model.replace(/-\d{8}$/, '')
  if (withoutDate !== model) {
    const byBase = models.get(withoutDate)
    if (byBase !== undefined) return byBase
  }
  const withoutEffort = withoutDate.replace(/-(?:minimal|low|medium|high|max|xhigh)$/, '')
  if (withoutEffort !== withoutDate) {
    const byEffortBase = models.get(withoutEffort)
    if (byEffortBase !== undefined) return byEffortBase
  }
  return undefined
}

export function contextLimitForModelSource(
  catalog: ModelContextCatalog | null | undefined,
  source: string | null | undefined
): number | undefined {
  if (!catalog || !source) return undefined
  const parts = parseSourceParts(source)
  if (!parts) return undefined
  const model = normalizeModelId(parts.model)
  if (!model) return undefined
  for (const provider of providerCandidates(parts.provider, parts.engine)) {
    const limit = lookupModelContext(catalog, provider, model)
    if (limit !== undefined) return limit
  }
  return undefined
}

function candidateCachePaths(options: ModelContextReadOptions): string[] {
  const explicit = options.cachePath?.trim()
  if (explicit) return [explicit]
  const homedir = options.homedir?.trim() || os.homedir()
  const env = options.env ?? process.env
  const candidates: string[] = []
  const xdgCache = env.XDG_CACHE_HOME?.trim()
  if (xdgCache) candidates.push(path.join(xdgCache, 'opencode', 'models.json'))
  candidates.push(path.join(homedir, '.cache', 'opencode', 'models.json'))
  if (process.platform === 'darwin') {
    candidates.push(path.join(homedir, 'Library', 'Caches', 'opencode', 'models.json'))
  }
  const localAppData = env.LOCALAPPDATA?.trim()
  if (localAppData) candidates.push(path.join(localAppData, 'opencode', 'models.json'))
  return [...new Set(candidates)]
}

export function resolveOpencodeModelsCachePath(options: ModelContextReadOptions = {}): string {
  const candidates = candidateCachePaths(options)
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return candidates[0] ?? ''
}

interface CachedCatalog {
  file: string
  stamp: string
  catalog: ModelContextCatalog | null
}

let catalogCache: CachedCatalog | null = null

export function clearModelContextCatalogCache(): void {
  catalogCache = null
}

export function readModelContextCatalog(
  options: ModelContextReadOptions = {}
): ModelContextCatalog | null {
  const file = resolveOpencodeModelsCachePath(options)
  if (!file) return null
  try {
    const stat = statSync(file)
    const stamp = `${stat.mtimeMs}:${stat.size}`
    if (catalogCache && catalogCache.file === file && catalogCache.stamp === stamp) {
      return catalogCache.catalog
    }
    const catalog = parseModelContextCatalog(readFileSync(file, 'utf8'))
    catalogCache = { file, stamp, catalog }
    return catalog
  } catch {
    return null
  }
}

export function readModelContextLimits(
  sources: readonly (string | null | undefined)[],
  options: ModelContextReadOptions = {}
): Record<string, number> {
  const unique: string[] = []
  for (const source of sources) {
    const clean = (source ?? '').trim()
    if (clean && !unique.includes(clean)) unique.push(clean)
  }
  if (unique.length === 0) return {}
  const catalog = readModelContextCatalog(options)
  if (!catalog) return {}
  const limits: Record<string, number> = {}
  for (const source of unique) {
    const limit = contextLimitForModelSource(catalog, source)
    if (limit !== undefined) limits[source] = limit
  }
  return limits
}
