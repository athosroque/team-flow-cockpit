import { execFile } from 'node:child_process'
import type { RawAgentInfo, RawItem, RawWorker } from '../../types'
import type { ExistsFn, FileSizeFn } from './cli-binary'

/** Teto de entradas dos mapas de estado do bridge (evita crescimento em sessões longas). */
export const MAX_BRIDGE_STATE_ENTRIES = 512

/** Descarta as entradas mais antigas do mapa até caber em `maxEntries`. */
export function pruneStateMap<K, V>(
  map: Map<K, V>,
  maxEntries = MAX_BRIDGE_STATE_ENTRIES
): void {
  while (map.size > maxEntries) {
    const oldest = map.keys().next()
    if (oldest.done) break
    map.delete(oldest.value)
  }
}

export function setBoundedState<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  pruneStateMap(map)
}

/**
 * Extrai `provider/model` real de `orchestration worker-show --full`:
 * prioriza `projection.provider` e cai em `startOptions.launch.effective/requested`.
 */
export function providerModelFromWorkerShow(result: {
  projection?: {
    provider?: { id?: string | null; model?: string | null } | null
  } | null
  worker?: {
    startOptions?: {
      launch?: {
        effective?: { agent?: string | null; model?: string | null } | null
        requested?: { agent?: string | null; model?: string | null } | null
      } | null
    } | null
  } | null
} | null | undefined): string | undefined {
  if (!result) return undefined
  const join = (prefix: string | null | undefined, model: string | null | undefined): string | undefined => {
    const modelValue = (model ?? '').trim()
    if (!modelValue) return undefined
    const prefixValue = (prefix ?? '').trim()
    if (modelValue.includes('/')) return modelValue
    if (!prefixValue) return modelValue
    return `${prefixValue}/${modelValue}`
  }
  const projection = result.projection?.provider
  const fromProjection = join(projection?.id, projection?.model)
  if (fromProjection) return fromProjection
  const launch = result.worker?.startOptions?.launch
  return (
    join(launch?.effective?.agent, launch?.effective?.model) ??
    join(launch?.requested?.agent, launch?.requested?.model)
  )
}

/** Converte `dispatch.completedAt` (ISO, epoch ms ou segundos) em ms UTC válido. */
export function workerShowTimestampMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value < 1e11 ? Math.round(value * 1000) : value
  }
  if (typeof value !== 'string' || !value.trim()) return undefined
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) {
    const numeric = Number(trimmed)
    if (!Number.isFinite(numeric) || numeric <= 0) return undefined
    return numeric < 1e11 ? Math.round(numeric * 1000) : numeric
  }
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

export const TTL = {
  worktree: 5_000,
  workers: 5_000,
  bots: 120_000,
  items: 60_000,
  runs: 60_000,
  workerShow: 10_000,
  botChats: 5_000
} as const

/** Teto de páginas da coleta sob demanda de itens finalizados (`bot item list --all --cursor`). */
export const MAX_ITEM_HISTORY_PAGES = 5
/** TTL dedicado do histórico de itens finalizados (5 minutos), isolado do cache `items:` de 60s. */
export const ITEM_HISTORY_TTL_MS = 300_000

export interface BotItemsAllResult {
  items: RawItem[]
  cached: boolean
  truncated: boolean
}

export interface BotItemsAllPayload {
  items: RawItem[]
  truncated: boolean
}

export interface BotServerRef {
  name?: string | null
  on?: string | null
}

export interface BotListEntry {
  id: string
  name: string
  agent: string
  specialty?: string
  /** Avatar cru do bot, quando o CLI passar a enviá-lo (ex.: `mascot:A1`). */
  avatar?: string | null
  /** Cor de destaque do avatar, quando o CLI passar a enviá-la. */
  avatarColor?: string | null
  chats?: { count?: number } | null
  paused?: boolean
  linked?: string[]
  /** Servidor pareado dono do bot (`orca bot list --json`); `null`/ausente = local. */
  server?: BotServerRef | null
}

export type CliScope = 'local' | 'remote'

/** Seletor explícito de ambiente de um bot de servidor pareado (`server.on` vence `server.name`). */
export function botServerSelector(bot: { server?: BotServerRef | null } | null | undefined): string | null {
  const server = bot?.server
  if (!server || typeof server !== 'object') return null
  const on = typeof server.on === 'string' ? server.on.trim() : ''
  if (on) return on
  const name = typeof server.name === 'string' ? server.name.trim() : ''
  return name || null
}

/** Nome universal de exibição do servidor pareado: `server.name` vence `server.on`. */
export function botServerLabel(bot: { server?: BotServerRef | null } | null | undefined): string | null {
  const server = bot?.server
  if (!server || typeof server !== 'object') return null
  const name = typeof server.name === 'string' ? server.name.trim() : ''
  if (name) return name
  const on = typeof server.on === 'string' ? server.on.trim() : ''
  return on || null
}

export function hasRemoteServer(bot: { server?: BotServerRef | null } | null | undefined): boolean {
  return Boolean(bot?.server && typeof bot.server === 'object')
}

/** Tamanho de página e teto de segurança da paginação de `orchestration worker-list`. */
export const WORKER_LIST_PAGE_SIZE = 100
export const MAX_WORKER_LIST_PAGES = 5
export const MAX_WORKER_LIST_WORKERS = WORKER_LIST_PAGE_SIZE * MAX_WORKER_LIST_PAGES

/** Um host pareado/local como `orca host list --json` devolve em `hosts[]`. */
export interface HostListEntry {
  kind?: string
  name?: string
  id?: string
  selector?: string
}

export interface OrcaCliBridgeOptions {
  command?: string
  /** Caminho explícito opcional do executável do Orca CLI (setting `cliPath`). */
  cliPath?: string
  timeoutMs?: number
  remoteTimeoutMs?: number
  targetEnvironment?: string
  includeLocalBots?: boolean
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  exists?: ExistsFn
  fileSize?: FileSizeFn
  execFile?: typeof execFile
  now?: () => number
  /** `process.execPath` injetável (o próprio Electron, quando o plugin roda dentro dele). */
  execPath?: string
}

export interface CacheEntry {
  expires: number
  value: unknown
}

export interface StaleValidEntry {
  value: unknown
  storedAt: number
  ttlMs: number
}

export interface ExpiredSourceInfo {
  ageMs: number
  maxAgeMs: number
  ttlMs: number
  at: number
}

/** Grupos de cache que podem ser invalidados seletivamente por eventos reais. */
export type BridgeCacheGroup =
  | 'bot-list'
  | 'bot-items'
  | 'worktrees'
  | 'workers'
  | 'bot-chats'
  | 'worker-show'

export function cacheGroupOfKey(key: string): BridgeCacheGroup | null {
  if (key.startsWith('bot-list:')) return 'bot-list'
  if (key.startsWith('items:')) return 'bot-items'
  if (key.startsWith('worktree-ps:')) return 'worktrees'
  if (key.startsWith('workers:')) return 'workers'
  if (key.startsWith('bot-chats:')) return 'bot-chats'
  if (key.startsWith('worker-show:')) return 'worker-show'
  if (key.startsWith('agent-list:')) return 'workers'
  return null
}

/** Cache relevante para cada evento real; `bot-list`, `items` e `worktree ps` sempre entram. */
export function cacheGroupsForEvent(eventName: string): BridgeCacheGroup[] {
  if (eventName === 'agent.status.changed') {
    return ['bot-list', 'bot-items', 'worktrees', 'workers', 'bot-chats', 'worker-show']
  }
  if (eventName.startsWith('workspace.')) {
    return ['bot-list', 'bot-items', 'worktrees', 'workers', 'bot-chats']
  }
  return ['bot-list', 'bot-items', 'worktrees']
}

function scanJsonValues(text: string): unknown[] {
  const values: unknown[] = []
  let index = 0
  while (index < text.length) {
    const char = text[index]
    if (char !== '{' && char !== '[') {
      index += 1
      continue
    }
    let depth = 0
    let inString = false
    let escaped = false
    let end = -1
    for (let cursor = index; cursor < text.length; cursor += 1) {
      const current = text[cursor]
      if (inString) {
        if (escaped) {
          escaped = false
        } else if (current === '\\') {
          escaped = true
        } else if (current === '"') {
          inString = false
        }
        continue
      }
      if (current === '"') {
        inString = true
        continue
      }
      if (current === '{' || current === '[') depth += 1
      else if (current === '}' || current === ']') {
        depth -= 1
        if (depth === 0) {
          end = cursor
          break
        }
      }
    }
    if (end < 0) {
      index += 1
      continue
    }
    const candidate = text.slice(index, end + 1)
    try {
      values.push(JSON.parse(candidate))
      index = end + 1
    } catch {
      index += 1
    }
  }
  return values
}

function isCliEnvelope(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.ok === 'boolean' ||
    'result' in record ||
    'error' in record ||
    Array.isArray(record.bots) ||
    Array.isArray(record.items) ||
    Array.isArray(record.workers) ||
    Array.isArray(record.worktrees) ||
    Array.isArray(record.chats) ||
    Array.isArray(record.hosts) ||
    Array.isArray(record.runs)
  )
}

/**
 * JSON tolerante: aceita BOM/espaços, objeto único, logs/banners em volta e múltiplos
 * objetos no stdout (prefere o último envelope da CLI; senão o último JSON válido).
 */
export function parseCliJson(stdout: string): unknown {
  const text = stdout.replace(/^\uFEFF/, '').trim()
  if (!text) throw new Error('resposta do CLI não é JSON')
  try {
    return JSON.parse(text)
  } catch {
    const values = scanJsonValues(text)
    if (values.length === 0) throw new Error('resposta do CLI não é JSON')
    const envelopes = values.filter(isCliEnvelope)
    return envelopes.length > 0 ? envelopes[envelopes.length - 1] : values[values.length - 1]
  }
}

export function arrayOrEmpty<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

/** Primeira linha não vazia de um texto (usada para o stderr "útil"). */
export function firstUsefulLine(text: string | undefined): string | undefined {
  if (!text) return undefined
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
}

/**
 * Mensagem legível de falha impressa no stdout do CLI (quando o stderr vem vazio):
 * `{"ok":false,"error":{"code","message"}}`, `{"ok":false,"error":"..."}` ou texto puro.
 */
export function extractStdoutFailureDetail(stdout: string | undefined): string | undefined {
  const text = (stdout ?? '').replace(/^\uFEFF/, '').trim()
  if (!text) return undefined
  try {
    const parsed = parseCliJson(text) as { error?: unknown } | null
    const error = parsed && typeof parsed === 'object' ? parsed.error : undefined
    if (error != null) {
      if (typeof error === 'string') {
        const value = error.trim()
        return value ? value.slice(0, 120) : undefined
      }
      if (typeof error === 'object') {
        const record = error as { code?: unknown; message?: unknown }
        const code = typeof record.code === 'string' ? record.code : record.code != null ? String(record.code) : ''
        const message = typeof record.message === 'string' ? record.message : ''
        const combined = [code, message].filter(Boolean).join(': ')
        if (combined) return combined.slice(0, 120)
        return JSON.stringify(error).slice(0, 120)
      }
    }
  } catch {
    // stdout não é JSON: cai no texto puro abaixo.
  }
  const line = firstUsefulLine(text)
  return line ? line.slice(0, 120) : undefined
}

export function dedupeBy<T>(
  remote: T[],
  local: T[],
  keyOf: (value: T) => string | null | undefined,
  preferLocal?: (remoteEntry: T, localEntry: T) => boolean
): T[] {
  const merged = [...remote]
  const indexByKey = new Map<string, number>()
  for (let index = 0; index < merged.length; index += 1) {
    const key = keyOf(merged[index])
    if (key && !indexByKey.has(key)) indexByKey.set(key, index)
  }
  for (const entry of local) {
    const key = keyOf(entry)
    if (key && indexByKey.has(key)) {
      const index = indexByKey.get(key) as number
      if (preferLocal?.(merged[index], entry)) merged[index] = entry
      continue
    }
    merged.push(entry)
    if (key) indexByKey.set(key, merged.length - 1)
  }
  return merged
}

export function isLocalHost(host: string | null | undefined): boolean {
  const value = (host ?? '').trim().toLowerCase()
  return value === '' || value === 'local'
}

/**
 * Bot ativo (`!paused`) vence bot pausado (`paused: true`) em homônimos entre escopos.
 * Empate mantém o remoto (comportamento histórico); só o local ativo substitui o remoto
 * pausado, nunca o contrário.
 */
export function preferLocalBot(remote: BotListEntry, local: BotListEntry): boolean {
  return remote.paused === true && local.paused !== true
}

/** Um bot candidato deve substituir o já escolhido na deduplicação por nome? */
function preferActiveBot(current: BotListEntry, candidate: BotListEntry): boolean {
  return current.paused === true && candidate.paused !== true
}

/** Mantém o registro local quando ele traz modelo/esforço/sessão mais rica que o remoto. */
export function preferLocalAgent(remote: RawAgentInfo, local: RawAgentInfo): boolean {
  const localModel = typeof local.model === 'string' && local.model.trim()
  const remoteModel = typeof remote.model === 'string' && remote.model.trim()
  if (localModel && !remoteModel) return true
  if (!localModel && remoteModel) return false
  const localEffort = typeof local.effort === 'string' && local.effort.trim()
  const remoteEffort = typeof remote.effort === 'string' && remote.effort.trim()
  if (localEffort && !remoteEffort) return true
  if (!localEffort && remoteEffort) return false
  const localEffortSource =
    typeof local.effortSource === 'string' && local.effortSource.trim()
  const remoteEffortSource =
    typeof remote.effortSource === 'string' && remote.effortSource.trim()
  if (localEffortSource && !remoteEffortSource) return true
  if (!localEffortSource && remoteEffortSource) return false
  const localFields = Object.values(local).filter((value) => value != null && value !== '').length
  const remoteFields = Object.values(remote).filter((value) => value != null && value !== '').length
  return localFields > remoteFields
}

/**
 * No worker-list, um worker `--on remote-host` pode aparecer no host remoto como stub coordenador
 * (sem `agent`/`workspace`) e no host local como registro completo. Preferimos o registro local
 * quando ele é do runtime local ou mais rico que o stub remoto.
 */
export function preferLocalWorker(remote: RawWorker, local: RawWorker): boolean {
  const localWorkspace = Boolean(local.workspace?.trim())
  const remoteWorkspace = Boolean(remote.workspace?.trim())
  const localTerminal = Boolean(local.terminal?.trim() || local.coordinatedFrom?.trim())
  const remoteTerminal = Boolean(remote.terminal?.trim() || remote.coordinatedFrom?.trim())
  const localIsLocalHost = isLocalHost(local.host)
  const remoteIsLocalHost = isLocalHost(remote.host)
  if (localIsLocalHost && (!remoteIsLocalHost || localWorkspace || localTerminal || local.agent?.trim())) {
    return true
  }
  if (localWorkspace && !remoteWorkspace) return true
  if (localTerminal && !remoteTerminal) return true
  if (
    (localWorkspace || localTerminal) &&
    remote.host?.trim() &&
    local.host?.trim() &&
    remote.host.trim().toLowerCase() !== local.host.trim().toLowerCase()
  ) {
    return true
  }
  return false
}
