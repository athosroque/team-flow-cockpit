// Ponte com o CLI do Orca: roda `orca ... --json`, com timeout curto, cache por TTL e
// coalescing (uma chamada em voo por chave). Nada de polling: quem chama decide o TTL.
// No Windows o alvo pode ser o ambiente pareado (opt-in via settings) e, opcionalmente, os bots locais.
//
// No Windows o Node (após o fix do CVE-2024-27980) recusa executar `.cmd`/`.bat` com
// `shell: false` (EINVAL). Por isso: preferimos `orca.exe`; se só houver `.cmd`, rodamos
// via `cmd.exe /d /s /c` com argumentos validados e citados, sem `shell: true`.
import { execFile, type ExecFileOptions } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { expandHomePath } from './local-overlay'
import { parseDiagnosticsMemory } from './system-metrics'
import { clearRemoteBotAvatarCache } from './remote-bot-avatars'
import type {
  DegradationSourceInfo,
  MemoryDiagnosticsParsed,
  RawAgentInfo,
  RawBotChat,
  RawItem,
  RawWorker,
  RawWorktree,
  SnapshotDegradation,
  WorkerShowInfo
} from '../types'

const DEFAULT_TIMEOUT_MS = 8000
/** Chamadas remotas ganham margem maior: a rede pode oscilar e o spawn é lento. */
const DEFAULT_REMOTE_TIMEOUT_MS = 15000
const MAX_BUFFER = 8 * 1024 * 1024
const DEFAULT_TARGET_ENVIRONMENT = ''
const LOG_THROTTLE_MS = 60_000
const DIAGNOSTIC_TTL_MS = 5 * 60_000
/** Idade máxima do fallback `lastValid`: 2x o TTL da consulta (evita congelar estado). */
export const STALE_MAX_AGE_FACTOR = 2
/** Teto de execuções simultâneas do CLI (spawns caros via Electron). */
const MAX_CONCURRENT_CLI = 4

/**
 * Allowlist conservadora para valores dinâmicos passados ao CLI no Windows: letras
 * (ASCII e latinas acentuadas), dígitos, espaço, `-._:@/\` e `_`. Nada de aspas,
 * `%`, `&`, `|`, `^`, `(`, `)`, `!` ou `<`/`>`.
 */
const SAFE_ARG = /^[A-Za-z0-9\u00C0-\u024F _\-.:@/\\]+$/
/**
 * `--cursor` vem do CLI como Base64/Base64 URL-safe (inclusive `+`, `/`, `=`, `-`, `_`).
 * Aceita só esses caracteres: nada de espaços, aspas, quebras de linha ou metacaracteres
 * do `cmd.exe` (`& | < > ^ ( ) % !`).
 */
const SAFE_CURSOR_ARG = /^[A-Za-z0-9+/=_-]+$/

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

function setBoundedState<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  pruneStateMap(map)
}

export type ExistsFn = (candidate: string) => boolean
/** Tamanho em bytes de um arquivo; `null` quando ele não é um arquivo legível. */
export type FileSizeFn = (candidate: string) => number | null

/** `null` (desconhecido) é aceito como não-vazio; só um `0` explícito é rejeitado. */
function defaultFileSize(candidate: string): number | null {
  try {
    const stats = statSync(candidate)
    return stats.isFile() ? stats.size : null
  } catch {
    return null
  }
}

const SPAWN_FALLBACK_CODES = new Set(['EFTYPE', 'EACCES', 'ENOENT', 'EINVAL', 'ENOEXEC'])

/**
 * Falha de bootstrap do Node/Electron (o `orca.exe` GUI executado como CLI não acha o
 * `index.js`): exit code 1 com assinatura de loader CJS. Legítimo erro da CLI (JSON de
 * erro, argumento inválido, timeout) não tem essa assinatura e não faz fallback.
 */
function isCjsLoaderFailure(error: unknown): boolean {
  const err = error as { code?: string | number; status?: number; message?: string; stderr?: string }
  const code = err?.code
  const exitOne = code === 1 || code === '1' || err?.status === 1
  if (!exitOne) return false
  const text = `${err?.message ?? ''}\n${err?.stderr ?? ''}`
  return (
    /node:internal\/modules\/cjs\/loader/i.test(text) ||
    /Cannot find module/i.test(text) ||
    /ERR_MODULE_NOT_FOUND/.test(text)
  )
}

/**
 * Falha de instância única do Electron GUI: o `.exe` Electron executado como CLI (sem
 * `ELECTRON_RUN_AS_NODE`) tenta abrir uma segunda janela e sai com code 3 e a assinatura
 * `[single-instance]` / `Another Orca instance is already running`. Isso deve fazer
 * fallback para a próxima invocação (Electron-as-Node), mas um erro legítimo da CLI com
 * code 3 sem essa assinatura (JSON de erro, argumento inválido) NÃO faz fallback.
 */
function isSingleInstanceFailure(error: unknown): boolean {
  const err = error as { code?: string | number; status?: number; message?: string; stderr?: string }
  const code = err?.code
  const exitThree = code === 3 || code === '3' || err?.status === 3
  if (!exitThree) return false
  const text = `${err?.message ?? ''}\n${err?.stderr ?? ''}`
  return (
    /\[single-instance\]/i.test(text) ||
    /Another Orca instance is already running/i.test(text)
  )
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

/** Uma falha de execução em que vale tentar a próxima invocação candidata. */
function isFallbackableExecutionFailure(error: unknown): boolean {
  return isCjsLoaderFailure(error) || isSingleInstanceFailure(error)
}

function isUsableFile(
  candidate: string,
  exists: ExistsFn,
  fileSize: FileSizeFn
): boolean {
  if (!exists(candidate)) return false
  const bytes = fileSize(candidate)
  return bytes === null || bytes > 0
}

/** `orca.cmd` cujo `orca.exe` irmão existe mas está zerado nunca é escolhido: o .cmd só chama o .exe. */
function hasEmptySiblingExe(
  command: string,
  exists: ExistsFn,
  fileSize: FileSizeFn
): boolean {
  if (!isWindowsScript(command)) return false
  const exe = command.replace(/\.(cmd|bat)$/i, '.exe')
  if (!exists(exe)) return false
  return fileSize(exe) === 0
}

/** Diretórios do `PATH` no Windows, sem aspas/entradas vazias. */
function windowsPathDirs(env: NodeJS.ProcessEnv): string[] {
  const pathValue = env.PATH ?? env.Path ?? env.path ?? ''
  return pathValue
    .split(';')
    .map((entry) => entry.replace(/^"|"$/g, '').trim())
    .filter(Boolean)
}

/** `true` quando o `.exe` está na raiz do app Electron (GUI), nunca é a CLI. */
function isElectronGuiExe(exe: string, exists: ExistsFn): boolean {
  return isElectronGuiRoot(path.dirname(exe), exists)
}

/**
 * Um caminho de comando utilizável como CLI: existe, não tem 0 bytes e, se for
 * `.cmd`/`.bat`, o `.exe` irmão não está zerado. `.exe` da raiz Electron GUI é
 * rejeitado (não é a CLI).
 */
function isCliExecutable(
  candidate: string,
  exists: ExistsFn,
  fileSize: FileSizeFn
): boolean {
  if (!isUsableFile(candidate, exists, fileSize)) return false
  if (isWindowsScript(candidate)) return !hasEmptySiblingExe(candidate, exists, fileSize)
  if (isElectronGuiExe(candidate, exists)) return false
  return true
}

/**
 * Resolve um nome curto (`orca`, `orca.exe`, `orca.cmd`) no `PATH` para um caminho
 * absoluto que seja de fato executável (CLI válida, >0 bytes, não-GUI). `null` quando
 * só há alvo zerado/inválido ou nada resolve.
 */
export function resolveShortWindowsCommand(
  name: string,
  env: NodeJS.ProcessEnv,
  exists: ExistsFn = existsSync,
  fileSize: FileSizeFn = defaultFileSize
): string | null {
  const lowered = name.toLowerCase()
  let names: string[]
  if (/\.(cmd|bat)$/.test(lowered) || /\.exe$/.test(lowered)) {
    names = [name]
  } else {
    // Ordem de PATHEXT relevante para a CLI: exe antes de cmd/bat.
    names = [`${name}.exe`, `${name}.cmd`, `${name}.bat`, name]
  }
  for (const dir of windowsPathDirs(env)) {
    for (const candidateName of names) {
      const candidate = path.join(dir, candidateName)
      if (isCliExecutable(candidate, exists, fileSize)) return candidate
    }
  }
  return null
}

/**
 * Valida o valor explícito `ORCA_CLI_COMMAND`/`ORCA_CLI` no Windows. Devolve o caminho
 * absoluto aceito ou `null` (zerado, `.cmd` com irmão zerado, GUI, nome curto que não
 * resolve em CLI válida). O valor original segue como pista para as raízes Electron.
 */
function resolveConfiguredWindowsCommand(
  configured: string,
  env: NodeJS.ProcessEnv,
  exists: ExistsFn,
  fileSize: FileSizeFn
): string | null {
  const value = configured.trim()
  if (!value) return null
  if (!/[\\/]/.test(value)) {
    return resolveShortWindowsCommand(value, env, exists, fileSize)
  }
  return isCliExecutable(value, exists, fileSize) ? value : null
}

function moveEnvVariable(env: NodeJS.ProcessEnv, source: string, target: string): void {
  const value = env[source]
  if (value === undefined) {
    delete env[target]
    return
  }
  delete env[source]
  env[target] = value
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

interface BotItemsAllPayload {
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

export interface ResolveOrcaCommandOptions {
  /** Caminho opcional configurado pelo usuário (`cliPath`), expandido com `~`. */
  cliPath?: string
  /** `process.execPath` do processo Electron/Node hospedeiro, para auto-detecção. */
  execPath?: string
  /** Home directory injetável para expansão segura de `~` em testes. */
  homeDir?: string
}

interface CacheEntry {
  expires: number
  value: unknown
}

interface StaleValidEntry {
  value: unknown
  storedAt: number
  ttlMs: number
}

interface ExpiredSourceInfo {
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

function cacheGroupOfKey(key: string): BridgeCacheGroup | null {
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

/** `--environment <selector>` só quando o alvo é um ambiente pareado (nunca em `local`/vazio). */
export function environmentArgs(targetEnvironment: string | null | undefined): string[] {
  const target = targetEnvironment?.trim()
  if (!target || target.toLowerCase() === 'local') return []
  return ['--environment', target]
}

/** `.cmd`/`.bat` são scripts: no Windows não podem ser executados direto com `shell: false`. */
export function isWindowsScript(command: string): boolean {
  return /\.(cmd|bat)$/i.test(command)
}

function isElectronGuiRoot(dir: string, exists: ExistsFn): boolean {
  return (
    exists(path.join(dir, 'resources', 'bin', 'orca.exe')) ||
    exists(path.join(dir, 'resources', 'app.asar')) ||
    exists(path.join(dir, 'resources', 'app')) ||
    exists(path.join(dir, 'resources', 'app.asar.unpacked')) ||
    exists(path.join(dir, 'resources', 'app.asar.unpacked', 'out', 'cli', 'index.js')) ||
    exists(path.join(dir, 'icudtl.dat')) ||
    exists(path.join(dir, 'locales'))
  )
}

function windowsExeCandidates(env: NodeJS.ProcessEnv, exists: ExistsFn): string[] {
  const candidates: string[] = []
  const userProfile = env.USERPROFILE ?? env.HOME
  if (userProfile) {
    candidates.push(path.join(userProfile, '.orca', 'cli', 'bin', 'orca.exe'))
  }
  const localAppData = env.LOCALAPPDATA
  if (localAppData) {
    for (const folder of ['Orca', 'orca']) {
      const programs = path.join(localAppData, 'Programs', folder)
      // Nunca usar `Programs/Orca/orca.exe`: é o executável GUI Electron, não a CLI.
      candidates.push(path.join(programs, 'resources', 'bin', 'orca.exe'))
      candidates.push(path.join(programs, 'resources', 'cli', 'bin', 'orca.exe'))
    }
  }
  const pathValue = env.PATH ?? env.Path ?? env.path ?? ''
  for (const dir of pathValue
    .split(';')
    .map((entry) => entry.replace(/^"|"$/g, '').trim())
    .filter(Boolean)) {
    if (isElectronGuiRoot(dir, exists)) {
      candidates.push(path.join(dir, 'resources', 'bin', 'orca.exe'))
      continue
    }
    candidates.push(path.join(dir, 'orca.exe'))
  }
  return candidates
}

function windowsCmdCandidates(env: NodeJS.ProcessEnv): string[] {
  const locations: string[] = []
  const userProfile = env.USERPROFILE ?? env.HOME
  if (userProfile) locations.push(path.join(userProfile, '.orca', 'cli', 'bin'))
  const localAppData = env.LOCALAPPDATA
  if (localAppData) {
    const programs = path.join(localAppData, 'Programs', 'Orca')
    locations.push(path.join(programs, 'resources', 'bin'))
    locations.push(path.join(programs, 'resources', 'cli', 'bin'))
  }
  const pathValue = env.PATH ?? env.Path ?? env.path ?? ''
  locations.push(
    ...pathValue
      .split(';')
      .map((entry) => entry.replace(/^"|"$/g, '').trim())
      .filter(Boolean)
  )
  return locations.map((dir) => path.join(dir, 'orca.cmd'))
}

function posixCliCandidates(
  platform: string,
  env: NodeJS.ProcessEnv,
  execPath?: string,
  homeDir?: string
): string[] {
  const candidates: string[] = []
  const home = homeDir ?? env.HOME ?? env.USERPROFILE ?? os.homedir()
  if (execPath && /[\\/]/.test(execPath)) {
    const execDir = path.posix.dirname(execPath.replace(/\\/g, '/'))
    if (platform === 'darwin') {
      // `/Applications/Orca.app/Contents/MacOS/Orca` -> `../Resources/bin/orca`
      const contentsDir = path.posix.dirname(execDir)
      candidates.push(path.posix.join(contentsDir, 'Resources', 'bin', 'orca'))
      candidates.push(path.posix.join(contentsDir, 'Resources', 'bin', 'orca-ide'))
    } else {
      candidates.push(path.posix.join(execDir, 'resources', 'bin', 'orca'))
      candidates.push(path.posix.join(execDir, 'resources', 'bin', 'orca-ide'))
    }
  }
  if (home) {
    const normalizedHome = home.replace(/\\/g, '/')
    candidates.push(path.posix.join(normalizedHome, '.orca', 'cli', 'bin', 'orca'))
    candidates.push(path.posix.join(normalizedHome, '.orca', 'cli', 'bin', 'orca-ide'))
  }
  if (platform === 'darwin') {
    candidates.push('/Applications/Orca.app/Contents/Resources/bin/orca')
    candidates.push('/Applications/Orca.app/Contents/Resources/bin/orca-ide')
    candidates.push('/opt/homebrew/bin/orca')
    candidates.push('/opt/homebrew/bin/orca-ide')
  }
  const pathValue = env.PATH ?? env.Path ?? env.path ?? ''
  for (const dir of pathValue
    .split(':')
    .map((entry) => entry.trim())
    .filter(Boolean)) {
    candidates.push(path.posix.join(dir, 'orca'))
    candidates.push(path.posix.join(dir, 'orca-ide'))
  }
  candidates.push('/usr/local/bin/orca', '/usr/local/bin/orca-ide')
  return dedupePaths(candidates)
}

/**
 * Resolve o executável do CLI de forma cross-OS (Windows / macOS / Linux).
 * 1. Respeita `options.cliPath` (setting do usuário, com expansão de `~`) quando preenchido;
 * 2. Detecta o CLI do próprio host Orca (`ORCA_CLI_COMMAND`/`ORCA_CLI` e relativo a `execPath`);
 * 3. Fallback por plataforma: `orca.exe` no Windows (ignorando GUI/0 bytes); `orca` / `orca-ide` no POSIX.
 */
export function resolveOrcaCommand(
  platform: string = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: ExistsFn = existsSync,
  fileSize: FileSizeFn = defaultFileSize,
  options: ResolveOrcaCommandOptions = {}
): string {
  const home = options.homeDir ?? env.HOME ?? env.USERPROFILE ?? os.homedir()
  const explicitSetting = expandHomePath(options.cliPath, home)
  const configured = explicitSetting || env.ORCA_CLI_COMMAND || env.ORCA_CLI
  if (platform !== 'win32') {
    if (configured) return configured
    for (const candidate of posixCliCandidates(platform, env, options.execPath, home)) {
      if (isUsableFile(candidate, exists, fileSize)) return candidate
    }
    return 'orca'
  }
  if (configured) {
    const resolved = resolveConfiguredWindowsCommand(configured, env, exists, fileSize)
    if (resolved) return resolved
    // Inválido (ex.: `resources\bin\orca.exe` zerado): ignorado como executável, mas o
    // valor original ainda vira pista em `windowsElectronAppRoots`.
  }
  if (options.execPath && /[\\/]/.test(options.execPath)) {
    const execDir = path.dirname(options.execPath)
    for (const candidate of [
      path.join(execDir, 'resources', 'bin', 'orca.exe'),
      path.join(execDir, 'resources', 'cli', 'bin', 'orca.exe')
    ]) {
      if (isUsableFile(candidate, exists, fileSize)) return candidate
    }
  }
  for (const candidate of windowsExeCandidates(env, exists)) {
    if (isUsableFile(candidate, exists, fileSize)) return candidate
  }
  for (const candidate of windowsCmdCandidates(env)) {
    if (!isUsableFile(candidate, exists, fileSize)) continue
    if (hasEmptySiblingExe(candidate, exists, fileSize)) continue
    return candidate
  }
  return 'orca.cmd'
}

/** O `.exe` irmão de um `.cmd`/`.bat`, quando existir em disco e não estiver zerado. */
export function siblingExe(
  command: string,
  exists: ExistsFn = existsSync,
  fileSize: FileSizeFn = defaultFileSize
): string | null {
  if (!isWindowsScript(command)) return null
  const exe = command.replace(/\.(cmd|bat)$/i, '.exe')
  return isUsableFile(exe, exists, fileSize) ? exe : null
}

/** Um par `<appRoot>\Orca.exe` + `<appRoot>\resources\app.asar.unpacked\out\cli\index.js`. */
export interface ElectronCliCandidate {
  electronExe: string
  cliIndexJs: string
}

function dedupePaths(values: string[]): string[] {
  const seen = new Set<string>()
  const unique: string[] = []
  for (const value of values) {
    if (seen.has(value)) continue
    seen.add(value)
    unique.push(value)
  }
  return unique
}

/**
 * Raízes de instalação do Orca Desktop no Windows, no mesmo espírito do launcher Rust:
 * `%LOCALAPPDATA%\Programs\Orca` (e `orca`), diretórios GUI detectados no PATH,
 * `daemon-host-profiles`/`process.execPath` quando apontam para uma raiz com CLI e, para
 * cada comando-pista (`ORCA_CLI_COMMAND`), quando aponta para `resources\bin`, sobe `../..`
 * (mesmo com `orca.exe` zerado ali).
 */
export function windowsElectronAppRoots(
  env: NodeJS.ProcessEnv,
  command: string | string[],
  exists: ExistsFn = existsSync,
  execPath?: string
): string[] {
  const roots: string[] = []
  const localAppData = env.LOCALAPPDATA
  if (localAppData) {
    for (const folder of ['Orca', 'orca']) {
      roots.push(path.join(localAppData, 'Programs', folder))
    }
  }
  const pathValue = env.PATH ?? env.Path ?? env.path ?? ''
  for (const dir of pathValue
    .split(';')
    .map((entry) => entry.replace(/^"|"$/g, '').trim())
    .filter(Boolean)) {
    if (isElectronGuiRoot(dir, exists)) roots.push(dir)
  }
  // O próprio processo pode ser o Electron (`process.execPath` = `...\Orca.exe`).
  if (execPath && /[\\/]/.test(execPath)) {
    const execDir = path.dirname(execPath)
    if (
      path.basename(execPath).toLowerCase() === 'orca.exe' ||
      isElectronGuiRoot(execDir, exists)
    ) {
      roots.push(execDir)
    }
  }
  const commands = Array.isArray(command) ? command : [command]
  for (const entry of commands) {
    if (!entry || !/[\\/]/.test(entry)) continue
    // `<root>\resources\bin\orca.cmd|orca.exe` → sobe dois níveis até `<root>`.
    const binDir = path.dirname(entry)
    const resourcesDir = path.dirname(binDir)
    if (
      path.basename(binDir).toLowerCase() === 'bin' &&
      path.basename(resourcesDir).toLowerCase() === 'resources'
    ) {
      roots.push(path.dirname(resourcesDir))
    }
  }
  return dedupePaths(roots)
}

/** Candidatos Electron-as-Node válidos (ambos os arquivos existem e não estão zerados). */
export function electronCliCandidates(
  env: NodeJS.ProcessEnv,
  command: string | string[],
  exists: ExistsFn = existsSync,
  fileSize: FileSizeFn = defaultFileSize,
  execPath?: string
): ElectronCliCandidate[] {
  const candidates: ElectronCliCandidate[] = []
  for (const root of windowsElectronAppRoots(env, command, exists, execPath)) {
    const upperExe = path.join(root, 'Orca.exe')
    const lowerExe = path.join(root, 'orca.exe')
    // No Windows o fs é case-insensitive: aceita `Orca.exe` (instalador oficial) e, como
    // reserva, `orca.exe` na raiz do app (GUI com nome minúsculo). Nunca usa o
    // `resources\bin\orca.exe` standalone, que fica noutro diretório.
    const electronExe = isUsableFile(upperExe, exists, fileSize)
      ? upperExe
      : isUsableFile(lowerExe, exists, fileSize)
        ? lowerExe
        : null
    const cliIndexJs = path.join(
      root,
      'resources',
      'app.asar.unpacked',
      'out',
      'cli',
      'index.js'
    )
    if (!electronExe) continue
    if (!isUsableFile(cliIndexJs, exists, fileSize)) continue
    candidates.push({ electronExe, cliIndexJs })
  }
  return candidates
}

/** Rejeita valores dinâmicos fora da allowlist antes de montar a linha do cmd.exe. */
export function assertSafeArg(value: string, label: string): void {
  if (!SAFE_ARG.test(value)) {
    throw new Error(`argumento inválido para ${label}: caracteres não permitidos`)
  }
}

/** Cita um argumento conforme as regras de linha de comando do Windows. */
export function quoteWindowsArg(value: string): string {
  if (value === '') return '""'
  if (!/[\s"&|<>^()%!]/.test(value)) return value
  let quoted = '"'
  let backslashes = 0
  for (const char of value) {
    if (char === '\\') {
      backslashes += 1
      continue
    }
    if (char === '"') {
      quoted += `${'\\'.repeat(backslashes * 2 + 1)}"`
      backslashes = 0
      continue
    }
    quoted += '\\'.repeat(backslashes) + char
    backslashes = 0
  }
  quoted += `${'\\'.repeat(backslashes * 2)}"`
  return quoted
}

/** Linha de comando única para `cmd.exe /d /s /c` (cada parte citada individualmente). */
export function buildCmdCommandLine(command: string, args: string[]): string {
  return [command, ...args].map(quoteWindowsArg).join(' ')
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

function arrayOrEmpty<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

/** Primeira linha não vazia de um texto (usada para o stderr "útil"). */
function firstUsefulLine(text: string | undefined): string | undefined {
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

function dedupeBy<T>(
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

function isLocalHost(host: string | null | undefined): boolean {
  const value = (host ?? '').trim().toLowerCase()
  return value === '' || value === 'local'
}

/**
 * Bot ativo (`!paused`) vence bot pausado (`paused: true`) em homônimos entre escopos.
 * Empate mantém o remoto (comportamento histórico); só o local ativo substitui o remoto
 * pausado, nunca o contrário.
 */
function preferLocalBot(remote: BotListEntry, local: BotListEntry): boolean {
  return remote.paused === true && local.paused !== true
}

/** Um bot candidato deve substituir o já escolhido na deduplicação por nome? */
function preferActiveBot(current: BotListEntry, candidate: BotListEntry): boolean {
  return current.paused === true && candidate.paused !== true
}

/** Mantém o registro local quando ele traz modelo/esforço/sessão mais rica que o remoto. */
function preferLocalAgent(remote: RawAgentInfo, local: RawAgentInfo): boolean {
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
function preferLocalWorker(remote: RawWorker, local: RawWorker): boolean {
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

/** Teto padrão de spawns simultâneos do CLI (exportado para quem fan-out por bot). */
export const CLI_CONCURRENCY = MAX_CONCURRENT_CLI

/**
 * `Promise.all` com um pool: executa no máximo `limit` mappers simultâneos,
 * preservando a ordem dos resultados. Evita ~12 spawns do Orca.exe de uma vez
 * derrubando a conexão remota e apagando a esteira.
 */
export async function mapWithConcurrency<T, R>(
  values: readonly T[],
  limit: number,
  mapper: (value: T, index: number) => Promise<R>
): Promise<R[]> {
  const items = Array.from(values)
  const results = new Array<R>(items.length)
  if (items.length === 0) return results
  const workers = Math.max(1, Math.min(Math.floor(limit) || 1, items.length))
  let cursor = 0
  const run = async (): Promise<void> => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await mapper(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: workers }, () => run()))
  return results
}

interface Invocation {
  file: string
  args: string[]
  options: ExecFileOptions
  label: string
}
export class OrcaCliBridge {
  private readonly fixedCommand?: string
  private cliPathSetting: string
  private command: string
  private commandHints: string[]
  private readonly timeoutMs: number
  private readonly remoteTimeoutMs: number
  private targetEnvironment: string
  private includeLocalBots: boolean
  private readonly platform: NodeJS.Platform
  private readonly env: NodeJS.ProcessEnv
  private readonly exists: ExistsFn
  private readonly fileSize: FileSizeFn
  private readonly execFileImpl: typeof execFile
  private readonly execPath: string
  private readonly now: () => number
  private logger: ((line: string) => void) | null = null
  /** Falhas recentes por chave/fonte; uma chamada bem-sucedida só limpa a própria fonte. */
  private readonly recentFailures = new Map<string, { summary: string; at: number }>()
  private lastRemoteHostId: string | null = null
  private workerListWarningText: string | null = null
  /** Incrementa em `invalidate()` para impedir respostas antigas de sobrescreverem a geração nova. */
  private generation = 0
  private readonly logTimes = new Map<string, number>()
  private readonly cache = new Map<string, CacheEntry>()
  private readonly inflight = new Map<string, Promise<unknown>>()
  /** Época por chave para invalidar seletivamente sem deixar spawn antigo repopular o cache. */
  private readonly keyEpochs = new Map<string, number>()
  /** Último valor válido por chave de cache (stale-while-error com idade máxima). */
  private readonly lastValid = new Map<string, StaleValidEntry>()
  /** Chaves cujo último ciclo falhou e está servindo dado em cache (degradado). */
  private readonly degraded = new Set<string>()
  /** Fontes cujo último valor válido expirou pela idade máxima e foi descartado. */
  private readonly expiredSources = new Map<string, ExpiredSourceInfo>()
  private readonly botScope = new Map<string, CliScope>()
  private readonly botScopePaused = new Map<string, boolean>()
  private readonly botEnvironment = new Map<string, string>()
  private readonly botServerKeys = new Set<string>()
  /** Bots pareados vistos em modo local-only: nunca consultar sem `--environment`. */
  private readonly blockedRemoteBots = new Set<string>()
  /** `true` quando o escopo `local` do último `botList()` falhou neste ciclo. */
  private localBotListFailed = false
  private readonly workerScope = new Map<string, CliScope>()
  private readonly worktreeScope = new Map<string, CliScope>()

  constructor(options: OrcaCliBridgeOptions = {}) {
    this.platform = options.platform ?? process.platform
    this.env = options.env ?? process.env
    this.exists = options.exists ?? existsSync
    this.fileSize = options.fileSize ?? defaultFileSize
    this.execFileImpl = options.execFile ?? execFile
    this.execPath = options.execPath ?? process.execPath
    this.now = options.now ?? Date.now
    this.fixedCommand = options.command
    this.cliPathSetting = (options.cliPath ?? '').trim()
    this.command = this.resolveActiveCommand()
    this.commandHints = this.computeCommandHints()
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.remoteTimeoutMs =
      options.remoteTimeoutMs ?? Math.max(this.timeoutMs, DEFAULT_REMOTE_TIMEOUT_MS)
    this.targetEnvironment = options.targetEnvironment ?? DEFAULT_TARGET_ENVIRONMENT
    this.includeLocalBots = options.includeLocalBots ?? true
  }

  private resolveActiveCommand(): string {
    if (this.fixedCommand) return this.fixedCommand
    return resolveOrcaCommand(this.platform, this.env, this.exists, this.fileSize, {
      cliPath: this.cliPathSetting || undefined,
      execPath: this.execPath
    })
  }

  private computeCommandHints(): string[] {
    const hints: string[] = []
    for (const candidate of [
      this.fixedCommand,
      this.cliPathSetting ? expandHomePath(this.cliPathSetting, this.env.HOME ?? this.env.USERPROFILE) : '',
      this.env.ORCA_CLI_COMMAND,
      this.env.ORCA_CLI
    ]) {
      if (candidate && candidate.trim()) hints.push(candidate.trim())
    }
    return dedupePaths(hints)
  }

  /** Logger do host (`orca.log`), injetado após a ativação; `null` limpa no deactivate. */
  setLogger(logger: ((line: string) => void) | null): void {
    this.logger = logger
  }

  /** Metadado estruturado das fontes degradadas/expiradas e suas idades. */
  degradation(): SnapshotDegradation {
    const now = this.now()
    const sources: DegradationSourceInfo[] = []
    for (const key of this.degraded) {
      const entry = this.lastValid.get(key)
      if (!entry) continue
      sources.push({
        key,
        state: 'degraded',
        ageMs: Math.max(0, now - entry.storedAt),
        maxAgeMs: entry.ttlMs * STALE_MAX_AGE_FACTOR,
        ttlMs: entry.ttlMs
      })
    }
    for (const [key, info] of [...this.expiredSources.entries()]) {
      if (now - info.at > DIAGNOSTIC_TTL_MS) {
        this.expiredSources.delete(key)
        continue
      }
      sources.push({
        key,
        state: 'expired',
        ageMs: info.ageMs,
        maxAgeMs: info.maxAgeMs,
        ttlMs: info.ttlMs
      })
    }
    sources.sort((a, b) => a.key.localeCompare(b.key))
    return { degraded: sources.length > 0, sources }
  }

  /** Resumo JSON-safe das falhas recentes do CLI (por fonte) e degradações, para `diagnostics`. */
  diagnostics(): string | undefined {
    const parts: string[] = []
    const now = this.now()
    for (const [key, failure] of [...this.recentFailures.entries()]) {
      if (now - failure.at > DIAGNOSTIC_TTL_MS) {
        this.recentFailures.delete(key)
        continue
      }
      if (!parts.includes(failure.summary)) parts.push(failure.summary)
    }
    const degradation = this.degradation()
    if (degradation.degraded) {
      const degradedCount = degradation.sources.filter((source) => source.state === 'degraded').length
      const expiredCount = degradation.sources.filter((source) => source.state === 'expired').length
      const pieces: string[] = []
      if (degradedCount > 0) {
        pieces.push(`${degradedCount} consulta(s) mantendo o último snapshot válido`)
      }
      if (expiredCount > 0) {
        pieces.push(`${expiredCount} fonte(s) expirada(s) pela idade máxima`)
      }
      parts.push(`dados em cache (degradados): ${pieces.join(' e ')}`)
    }
    return parts.length > 0 ? parts.join(' · ') : undefined
  }

  /** Atualiza alvo e `cliPath` sem derrubar o cache quando nada mudou. */
  configure(
    targetEnvironment: string | undefined,
    includeLocalBots: boolean,
    cliPath?: string
  ): void {
    const target = (targetEnvironment ?? DEFAULT_TARGET_ENVIRONMENT).trim()
    const nextCliPath = cliPath === undefined ? this.cliPathSetting : cliPath.trim()
    if (
      target === this.targetEnvironment &&
      includeLocalBots === this.includeLocalBots &&
      nextCliPath === this.cliPathSetting
    ) {
      return
    }
    this.targetEnvironment = target
    this.includeLocalBots = includeLocalBots
    if (nextCliPath !== this.cliPathSetting) {
      this.cliPathSetting = nextCliPath
      this.command = this.resolveActiveCommand()
      this.commandHints = this.computeCommandHints()
    }
    this.invalidate()
  }

  invalidate(): void {
    this.generation += 1
    this.cache.clear()
    this.inflight.clear()
    this.keyEpochs.clear()
    this.lastValid.clear()
    this.degraded.clear()
    this.expiredSources.clear()
    this.recentFailures.clear()
    this.lastRemoteHostId = null
    this.workerListWarningText = null
    this.botScope.clear()
    this.botScopePaused.clear()
    this.botEnvironment.clear()
    this.botServerKeys.clear()
    this.blockedRemoteBots.clear()
    this.localBotListFailed = false
    this.workerScope.clear()
    this.worktreeScope.clear()
    clearRemoteBotAvatarCache()
  }

  /** Invalida só os grupos de cache relevantes ao evento, sem derrubar todo o bridge. */
  invalidateEventCaches(eventName: string, groups?: readonly BridgeCacheGroup[]): void {
    const targets = new Set(groups ?? cacheGroupsForEvent(eventName))
    const matches = (key: string): boolean => {
      const group = cacheGroupOfKey(key)
      return group !== null && targets.has(group)
    }
    for (const key of [...this.cache.keys()]) {
      if (!matches(key)) continue
      this.cache.delete(key)
      this.bumpKeyEpoch(key)
      this.degraded.delete(key)
    }
    for (const key of [...this.inflight.keys()]) {
      if (!matches(key)) continue
      this.inflight.delete(key)
      this.bumpKeyEpoch(key)
      this.degraded.delete(key)
    }
  }

  private epochOf(key: string): number {
    return this.keyEpochs.get(key) ?? 0
  }

  private bumpKeyEpoch(key: string): void {
    const next = this.epochOf(key) + 1
    setBoundedState(this.keyEpochs, key, next)
  }

  private remoteEnabled(): boolean {
    const target = this.targetEnvironment.trim()
    return target !== '' && target.toLowerCase() !== 'local'
  }

  private scopes(): CliScope[] {
    if (!this.remoteEnabled()) return ['local']
    return this.includeLocalBots ? ['remote', 'local'] : ['remote']
  }

  private argsFor(
    args: string[],
    scope: CliScope,
    environmentOverride?: string | null
  ): string[] {
    if (scope !== 'remote') return args
    const target =
      environmentOverride !== undefined
        ? (environmentOverride ?? '').trim()
        : this.targetEnvironment
    return [...args, ...environmentArgs(target)]
  }

  private assertSafeArgs(args: string[]): void {
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index]
      if (arg === '--bot' || arg === '--environment' || arg === '--dispatch') {
        const value = args[index + 1]
        if (value !== undefined) {
          assertSafeArg(value, `${arg} (valor)`)
          index += 1
        }
        continue
      }
      if (arg === '--cursor') {
        const value = args[index + 1]
        if (value !== undefined) {
          if (!SAFE_CURSOR_ARG.test(value)) {
            throw new Error('argumento inválido para --cursor (valor): caracteres não permitidos')
          }
          index += 1
        }
        continue
      }
      assertSafeArg(arg, 'argumento')
    }
  }

  private commandLabel(command: string): string {
    return this.platform === 'win32' ? path.win32.basename(command) : path.basename(command)
  }

  /**
   * Caminho absoluto executável para a invocação direta no Windows: valida `.exe`/`.cmd`
   * e resolve nomes curtos (`orca`) no `PATH`. `null` quando só há alvo inválido/zerado.
   */
  private spawnableCommand(command: string): string | null {
    if (!/[\\/]/.test(command)) {
      return resolveShortWindowsCommand(command, this.env, this.exists, this.fileSize)
    }
    return isCliExecutable(command, this.exists, this.fileSize) ? command : null
  }

  /** Env do filho para invocações diretas: evita herdar `ELECTRON_RUN_AS_NODE=1` por engano. */
  private plainEnv(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...this.env }
    delete env.ELECTRON_RUN_AS_NODE
    return env
  }

  /** Env do filho Electron-as-Node, no mesmo formato do launcher Rust do Windows. */
  private electronEnv(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...this.env }
    env.ELECTRON_RUN_AS_NODE = '1'
    env.ORCA_CLI_COMMAND = 'orca'
    moveEnvVariable(env, 'NODE_OPTIONS', 'ORCA_NODE_OPTIONS')
    moveEnvVariable(env, 'NODE_REPL_EXTERNAL_MODULE', 'ORCA_NODE_REPL_EXTERNAL_MODULE')
    return env
  }

  /**
   * Invocações candidatas, em ordem de preferência. No Windows: `orca.exe` válido →
   * Electron-as-Node CLI (`Orca.exe` + `out/cli/index.js`) → `orca.cmd` via `cmd.exe`
   * (apenas quando o `.exe` irmão não está zerado). `exec()` cai para a próxima quando a
   * anterior falha com erro de executável/spawn inválido.
   */
  private buildInvocations(fullArgs: string[], timeoutMs = this.timeoutMs): Invocation[] {
    const common: ExecFileOptions = {
      timeout: timeoutMs,
      maxBuffer: MAX_BUFFER,
      windowsHide: true,
      shell: false,
      env: this.plainEnv()
    }

    if (this.platform !== 'win32') {
      const posixInvocations: Invocation[] = [
        {
          file: this.command,
          args: fullArgs,
          options: common,
          label: this.commandLabel(this.command)
        }
      ]
      // Em POSIX sem caminho explícito, se `orca` não existir no PATH, tenta `orca-ide` (sem shell).
      if (this.command === 'orca' && !this.fixedCommand && !this.cliPathSetting) {
        posixInvocations.push({
          file: 'orca-ide',
          args: fullArgs,
          options: common,
          label: 'orca-ide'
        })
      }
      return posixInvocations
    }

    const invocations: Invocation[] = []
    const script = isWindowsScript(this.command)
    if (script) {
      const exe = siblingExe(this.command, this.exists, this.fileSize)
      // Um `.exe` irmão de raiz Electron GUI (mesmo >0 bytes) não é a CLI: abriria a
      // janela GUI e cairia em `[single-instance]`. Só entra se for CLI de fato válida.
      if (exe && isCliExecutable(exe, this.exists, this.fileSize)) {
        invocations.push({
          file: exe,
          args: fullArgs,
          options: common,
          label: this.commandLabel(exe)
        })
      }
    } else {
      const spawnable = this.spawnableCommand(this.command)
      if (spawnable) {
        invocations.push({
          file: spawnable,
          args: fullArgs,
          options: common,
          label: this.commandLabel(spawnable)
        })
      }
    }

    // Electron-as-Node CLI vem sempre antes do fallback `cmd.exe` e é a alternativa
    // imediata (runtime) para qualquer `orca.exe` que abra a GUI; wrappers de raiz GUI já
    // foram descartados acima por `isCliExecutable`/`isElectronGuiRoot`.
    for (const candidate of electronCliCandidates(
      this.env,
      [...this.commandHints, this.command],
      this.exists,
      this.fileSize,
      this.execPath
    )) {
      invocations.push({
        file: candidate.electronExe,
        args: [candidate.cliIndexJs, ...fullArgs],
        options: { ...common, env: this.electronEnv() },
        label: `${this.commandLabel(candidate.electronExe)}; Electron-as-Node CLI`
      })
    }

    if (script && !hasEmptySiblingExe(this.command, this.exists, this.fileSize)) {
      this.assertSafeArgs(fullArgs)
      const commandLine = buildCmdCommandLine(this.command, fullArgs)
      invocations.push({
        file: this.env.ComSpec ?? this.env.COMSPEC ?? 'cmd.exe',
        args: ['/d', '/s', '/c', commandLine],
        options: { ...common, windowsVerbatimArguments: true },
        label: `${this.commandLabel(this.command)}; fallback cmd.exe`
      })
    }

    if (invocations.length === 0) {
      // Nunca cair num `.exe`/`.cmd` inválido no Windows: isso dispararia o pop-up
      // "Este aplicativo não pode ser executado em seu PC".
      throw new Error('nenhum executável do CLI do Orca válido no Windows')
    }
    return invocations
  }

  private noteFailure(
    sourceKey: string,
    label: string,
    error: unknown,
    args: readonly string[],
    stderr?: string
  ): void {
    const message = error instanceof Error ? error.message : String(error)
    const code =
      (error as NodeJS.ErrnoException)?.code ??
      (message.includes('inválido') ? 'argumento-invalido' : 'erro')
    const envIndex = args.indexOf('--environment')
    const envTarget = envIndex >= 0 ? (args[envIndex + 1] ?? '').trim() : ''
    const target = envTarget ? ` @ ${envTarget}` : ' @ local'
    // stderr vazio (ou só espaço) não pode esconder a causa impressa no stdout:
    // o CLI do Orca devolve `{"ok":false,"error":{code,message}}` em stdout.
    const stdoutDetail = (error as { stdoutDetail?: unknown })?.stdoutDetail
    const messageDetail =
      error instanceof Error && error.message.trim() ? error.message.trim() : undefined
    const detail =
      firstUsefulLine(stderr) ??
      (typeof stdoutDetail === 'string' && stdoutDetail.trim() ? stdoutDetail.trim() : undefined) ??
      messageDetail
    const suffix = detail ? ` — ${detail.slice(0, 120)}` : ''
    const summary = `CLI: ${code} (${label})${target}${suffix}`
    const now = this.now()
    this.recentFailures.set(sourceKey, { summary, at: now })
    if (this.recentFailures.size > 100) {
      const oldest = [...this.recentFailures.entries()].sort((a, b) => a[1].at - b[1].at)[0]
      if (oldest) this.recentFailures.delete(oldest[0])
    }
    const lastLog = this.logTimes.get(summary)
    if (lastLog === undefined || now - lastLog >= LOG_THROTTLE_MS) {
      setBoundedState(this.logTimes, summary, now)
      this.logger?.(summary)
    }
  }

  private clearFailure(sourceKey: string): void {
    this.recentFailures.delete(sourceKey)
  }

  private runInvocation(
    invocation: Invocation,
    args: string[],
    sourceKey: string
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      try {
        this.execFileImpl(
          invocation.file,
          invocation.args,
          invocation.options,
          (error, stdout, stderr) => {
            if (error) {
              const err = error instanceof Error ? error : new Error(String(error))
              const stderrText = typeof stderr === 'string' ? stderr : ''
              ;(err as { stderr?: string }).stderr = stderrText
              const stdoutDetail = extractStdoutFailureDetail(stdout)
              if (stdoutDetail) (err as { stdoutDetail?: string }).stdoutDetail = stdoutDetail
              reject(err)
              return
            }
            try {
              const parsed = parseCliJson(stdout) as {
                ok?: boolean
                result?: unknown
                error?: unknown
              }
              if (
                parsed &&
                typeof parsed === 'object' &&
                !Array.isArray(parsed) &&
                (parsed as { ok?: unknown }).ok === false
              ) {
                const detail = extractStdoutFailureDetail(stdout)
                const err = new Error(
                  `orca ${args.join(' ')} falhou: ${JSON.stringify((parsed as { error?: unknown }).error)}`
                ) as Error & { stdoutDetail?: string }
                if (detail) err.stdoutDetail = detail
                reject(err)
                return
              }
              this.clearFailure(sourceKey)
              resolve(
                parsed &&
                  typeof parsed === 'object' &&
                  !Array.isArray(parsed) &&
                  'result' in parsed
                  ? (parsed as { result?: unknown }).result
                  : parsed
              )
            } catch (parseError) {
              reject(
                parseError instanceof Error ? parseError : new Error(String(parseError))
              )
            }
          }
        )
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  private exec(
    args: string[],
    options: { silent?: boolean; sourceKey?: string } = {}
  ): Promise<unknown> {
    const remote = args.includes('--environment')
    const sourceKey = options.sourceKey ?? `command:${args.join(' ')}`
    let invocations: Invocation[]
    try {
      invocations = this.buildInvocations(
        [...args, '--json'],
        remote ? this.remoteTimeoutMs : this.timeoutMs
      )
    } catch (error) {
      if (!options.silent) {
        this.noteFailure(sourceKey, this.commandLabel(this.command), error, args)
      }
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }

    const attempt = (index: number): Promise<unknown> => {
      const invocation = invocations[index]
      return this.runInvocation(invocation, args, sourceKey).catch((error: unknown) => {
        const code = (error as NodeJS.ErrnoException)?.code
        const spawnFallback = Boolean(code && SPAWN_FALLBACK_CODES.has(code))
        const executionFallback = isFallbackableExecutionFailure(error)
        if ((spawnFallback || executionFallback) && index + 1 < invocations.length) {
          return attempt(index + 1)
        }
        if (!options.silent) {
          this.noteFailure(
            sourceKey,
            invocation.label,
            error,
            args,
            (error as { stderr?: string })?.stderr
          )
        }
        throw error instanceof Error ? error : new Error(String(error))
      })
    }

    return attempt(0)
  }

  async diagnosticsMemory(targetEnvironment?: string | null): Promise<MemoryDiagnosticsParsed> {
    const target = (targetEnvironment ?? '').trim()
    const remote = target !== '' && target.toLowerCase() !== 'local'
    const args = ['diagnostics', 'memory', ...(remote ? ['--environment', target] : [])]
    const result = await this.exec(args, {
      silent: true,
      sourceKey: `diagnostics-memory:${remote ? target : 'local'}`
    })
    return parseDiagnosticsMemory(result)
  }

  private async cached<T>(
    key: string,
    args: string[],
    ttlMs: number,
    force: boolean
  ): Promise<T> {
    const now = this.now()
    if (!force) {
      const hit = this.cache.get(key)
      if (hit && hit.expires > now) return hit.value as T
      const pending = this.inflight.get(key)
      if (pending) return pending as Promise<T>
    }
    if (force && this.inflight.has(key)) {
      // Um force novo invalida a época do spawn antigo para ele não sobrescrever o mais recente.
      this.bumpKeyEpoch(key)
    }
    const generation = this.generation
    const epoch = this.epochOf(key)
    let promise: Promise<T>
    promise = this.exec(args, { sourceKey: key })
      .then((value) => {
        if (
          this.generation === generation &&
          this.epochOf(key) === epoch &&
          this.inflight.get(key) === (promise as unknown as Promise<unknown>)
        ) {
          this.cache.set(key, { expires: this.now() + ttlMs, value })
        }
        return value
      })
      .finally(() => {
        if (this.inflight.get(key) === (promise as unknown as Promise<unknown>)) {
          this.inflight.delete(key)
        }
      })
    this.inflight.set(key, promise)
    return promise
  }

  /**
   * Como `cached`, mas guarda o último valor válido por chave (`lastValid`) e, se uma
   * consulta falhar (ex.: ambiente remoto indisponível), devolve esse último snapshot válido em
   * vez de propagar o erro/zerar a lista. Uma resposta vazia *bem-sucedida* atualiza o
   * valor normalmente (não fica presa no cache antigo). O fallback expira após `2x TTL`.
   */
  private async staleCached<T>(
    key: string,
    args: string[],
    ttlMs: number,
    force: boolean,
    onFailure?: () => void
  ): Promise<T> {
    const generation = this.generation
    const existing = this.lastValid.get(key)
    const cacheBefore = this.cache.get(key)
    const freshCacheHit = !force && Boolean(cacheBefore && cacheBefore.expires > this.now())
    const pending = this.cached<T>(key, args, ttlMs, force)
    const epoch = this.epochOf(key)
    try {
      const value = await pending
      if (this.generation === generation && this.epochOf(key) === epoch) {
        if (!(freshCacheHit && existing)) {
          setBoundedState(this.lastValid, key, { value, storedAt: this.now(), ttlMs })
        }
        this.degraded.delete(key)
        this.expiredSources.delete(key)
      }
      return value
    } catch (error) {
      if (this.generation !== generation || this.epochOf(key) !== epoch) throw error
      onFailure?.()
      const entry = this.lastValid.get(key)
      if (entry) {
        const now = this.now()
        const ageMs = Math.max(0, now - entry.storedAt)
        const maxAgeMs = entry.ttlMs * STALE_MAX_AGE_FACTOR
        if (ageMs <= maxAgeMs) {
          this.degraded.add(key)
          return entry.value as T
        }
        this.lastValid.delete(key)
        this.degraded.delete(key)
        this.expiredSources.set(key, { ageMs, maxAgeMs, ttlMs: entry.ttlMs, at: now })
      }
      throw error
    }
  }

  /** Executa o mesmo comando em cada escopo ativo e junta por chave (local não duplica). */
  private async scoped<T>(
    baseKey: string,
    args: string[],
    ttlMs: number,
    force: boolean,
    extract: (value: unknown) => T[],
    keyOf: (value: T) => string | null | undefined,
    remember?: (scope: CliScope, values: T[]) => void,
    onAllFail?: () => void,
    preferLocal?: (remoteEntry: T, localEntry: T) => boolean,
    onScopeFailure?: (scope: CliScope) => void
  ): Promise<T[]> {
    const scopes = this.scopes()
    const generation = this.generation
    if (scopes.length === 1) {
      const scope = scopes[0]
      const result = await this.staleCached<unknown>(
        `${baseKey}:${scope}`,
        this.argsFor(args, scope),
        ttlMs,
        force,
        () => onScopeFailure?.(scope)
      )
      const values = extract(result)
      if (this.generation === generation) remember?.(scope, values)
      return values
    }
    let failures = 0
    const [remote, local] = await Promise.all(
      scopes.map((scope) =>
        this.staleCached<unknown>(
          `${baseKey}:${scope}`,
          this.argsFor(args, scope),
          ttlMs,
          force,
          () => onScopeFailure?.(scope)
        )
          .then((value) => ({ scope, values: extract(value) }))
          .catch(() => {
            failures += 1
            return { scope, values: [] as T[] }
          })
      )
    )
    if (this.generation === generation) {
      remember?.(remote.scope, remote.values)
      remember?.(local.scope, local.values)
      if (failures === scopes.length) onAllFail?.()
    }
    return dedupeBy(remote.values, local.values, keyOf, preferLocal)
  }

  /**
   * Hosts conhecidos (`orca host list --json`, sem `--environment`): sempre consultado
   * localmente, com cache. Serve para resolver o `hostId` canônico do `targetEnvironment`.
   */
  async hostList(force = false): Promise<HostListEntry[]> {
    const result = await this.staleCached<{ hosts?: unknown }>(
      'host-list',
      ['host', 'list'],
      TTL.bots,
      force
    )
    return arrayOrEmpty<HostListEntry>(
      result && typeof result === 'object' ? (result as { hosts?: unknown }).hosts : undefined
    )
  }

  /**
   * Lista servidores pareados conhecidos localmente (`orca host list --json`) sem ativar
   * nenhuma chamada remota; usado no estado vazio para oferecer ativação opt-in.
   */
  async listPairedServers(
    force = false
  ): Promise<Array<{ id: string; name: string; selector: string }>> {
    let hosts: HostListEntry[]
    try {
      hosts = await this.hostList(force)
    } catch {
      return []
    }
    const result: Array<{ id: string; name: string; selector: string }> = []
    const seen = new Set<string>()
    for (const entry of hosts) {
      const kind = (entry.kind ?? '').trim().toLowerCase()
      if (kind === 'local') continue
      const id = (entry.id ?? '').trim()
      const name = (entry.name ?? '').trim()
      const rawSelector = (entry.selector ?? '').trim().replace(/^--environment\s+/i, '').trim()
      const selector = rawSelector || name || id
      if (!selector || selector.toLowerCase() === 'local') continue
      const key = selector.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      result.push({ id: id || selector, name: name || selector, selector })
    }
    return result
  }

  /**
   * `hostId` canônico do `targetEnvironment` no formato da Host API (`runtime:<id>`).
   * `'local'` quando não há ambiente pareado; `null` quando não é possível resolver
   * (nunca cai em `'local'`, para não abrir um bot remoto no host errado).
   */
  async remoteHostId(force = false): Promise<string | null> {
    if (!this.remoteEnabled()) return 'local'
    const generation = this.generation
    const target = this.targetEnvironment.trim()
    const lowered = target.toLowerCase()
    const selector = `--environment ${target}`
    let hosts: HostListEntry[] = []
    try {
      hosts = await this.hostList(force)
    } catch {
      return this.generation === generation ? this.lastRemoteHostId : null
    }
    if (this.generation !== generation) return null
    if (!Array.isArray(hosts) || (hosts.length === 0 && this.lastRemoteHostId)) {
      return this.lastRemoteHostId
    }
    const match = hosts.find((entry) => {
      if ((entry.kind ?? '').toLowerCase() !== 'environment') return false
      const name = (entry.name ?? '').trim().toLowerCase()
      const id = (entry.id ?? '').trim().toLowerCase()
      const entrySelector = (entry.selector ?? '').trim().toLowerCase()
      return name === lowered || id === lowered || entrySelector === selector.toLowerCase()
    })
    const id = (match?.id ?? '').trim()
    if (!id) return null
    const normalized = id.toLowerCase()
    const resolved =
      normalized === 'local' || normalized.startsWith('runtime:') || normalized.startsWith('ssh:')
        ? id
        : `runtime:${id}`
    if (this.generation !== generation) return null
    this.lastRemoteHostId = resolved
    return resolved
  }

  /** Rota CLI de um bot conforme o escopo de origem e o campo `server` do CLI. */
  private routeForBotEntry(
    sourceScope: CliScope,
    bot: BotListEntry
  ): { scope: CliScope; environment: string | null } | null {
    const server = hasRemoteServer(bot)
    const selector = botServerSelector(bot)
    if (sourceScope === 'local' && server) {
      if (!this.remoteEnabled()) {
        // `orca bot list --json` local já devolve bots de servidores pareados no campo `server`.
        // Bots ativos entram no snapshot sem opt-in manual; pausados remotos ficam ocultos por
        // padrão e nunca disputam escopo com um bot local ativo.
        if (bot.paused === true) return null
        return { scope: 'remote', environment: selector ?? null }
      }
      return { scope: 'remote', environment: selector ?? this.targetEnvironment }
    }
    if (sourceScope === 'local') return { scope: 'local', environment: null }
    return { scope: 'remote', environment: selector ?? this.targetEnvironment }
  }

  private blockRemoteBot(bot: BotListEntry): void {
    const id = (bot.id ?? '').trim().toLowerCase()
    const name = (bot.name ?? '').trim().toLowerCase()
    if (id) this.blockedRemoteBots.add(`id:${id}`)
    if (name) this.blockedRemoteBots.add(`name:${name}`)
  }

  private lookupBotRoute(
    botName: string,
    botId?: string
  ): {
    blocked: boolean
    scope: CliScope
    environment: string | null
    server: boolean
  } | null {
    const id = (botId ?? '').trim().toLowerCase()
    const name = (botName ?? '').trim().toLowerCase()
    if (id) {
      const idKey = `id:${id}`
      if (this.blockedRemoteBots.has(idKey)) {
        return { blocked: true, scope: 'remote', environment: null, server: true }
      }
      const scope = this.botScope.get(idKey)
      if (scope) {
        return {
          blocked: false,
          scope,
          environment:
            scope === 'remote'
              ? this.botEnvironment.get(idKey) ??
                (this.remoteEnabled() ? this.targetEnvironment : null)
              : null,
          server: this.botServerKeys.has(idKey)
        }
      }
    }
    if (name) {
      const nameKey = `name:${name}`
      const scope = this.botScope.get(nameKey)
      if (scope) {
        return {
          blocked: false,
          scope,
          environment:
            scope === 'remote'
              ? this.botEnvironment.get(nameKey) ??
                (this.remoteEnabled() ? this.targetEnvironment : null)
              : null,
          server: this.botServerKeys.has(nameKey)
        }
      }
      if (this.blockedRemoteBots.has(nameKey)) {
        return { blocked: true, scope: 'remote', environment: null, server: true }
      }
    }
    return null
  }

  private resolveBotCallTarget(
    botName: string,
    explicitScope?: CliScope,
    botId?: string
  ): { scope: CliScope; environment: string | null } | null {
    const known = this.lookupBotRoute(botName, botId)
    if (known?.blocked) return null
    if (known?.server && explicitScope === 'local') return null
    const scope: CliScope =
      explicitScope ?? known?.scope ?? this.botScopeFor(botName, botId)
    if (scope === 'local') return { scope: 'local', environment: null }
    const environment = (
      known?.environment ??
      (this.remoteEnabled() ? this.targetEnvironment : '')
    ).trim()
    if (!environment || environment.toLowerCase() === 'local') return null
    return { scope: 'remote', environment }
  }

  private botCacheKey(
    prefix: 'items' | 'items-all' | 'bot-chats',
    target: { scope: CliScope; environment: string | null },
    botName: string
  ): string {
    const customEnvironment =
      target.scope === 'remote' &&
      target.environment &&
      target.environment !== this.targetEnvironment
        ? `:env:${target.environment.toLowerCase()}`
        : ''
    return `${prefix}:${target.scope}${customEnvironment}:${botName}`
  }

  /** Seletor de ambiente usado nas chamadas CLI do bot (`null` quando local). */
  botEnvironmentFor(botName: string, botId?: string): string | null {
    const route = this.lookupBotRoute(botName, botId)
    if (route?.blocked) return null
    if (route) return route.scope === 'remote' ? route.environment : null
    return this.botScopeFor(botName, botId) === 'remote' && this.remoteEnabled()
      ? this.targetEnvironment
      : null
  }

  /** `true` quando o escopo `local` de `botList()` falhou no último ciclo. */
  botListLocalFailed(): boolean {
    return this.localBotListFailed
  }

  async botList(force = false): Promise<BotListEntry[]> {
    const generation = this.generation
    const localScopeRequested = this.scopes().includes('local')
    let localFailed = false
    let allFailed = false
    const rawByScope: Partial<Record<CliScope, BotListEntry[]>> = {}
    let merged: BotListEntry[]
    try {
      merged = await this.scoped<BotListEntry>(
        'bot-list',
        ['bot', 'list'],
        TTL.bots,
        force,
        (value) =>
          arrayOrEmpty<BotListEntry>(
            value && typeof value === 'object'
              ? (value as { bots?: unknown }).bots
              : undefined
          ),
        (bot) => {
          const id = (bot.id ?? '').trim().toLowerCase()
          return id ? `id:${id}` : `name:${(bot.name ?? '').trim().toLowerCase()}`
        },
        (scope, list) => {
          rawByScope[scope] = list
        },
        () => {
          allFailed = true
        },
        preferLocalBot,
        (scope) => {
          if (scope === 'local') localFailed = true
        }
      )
    } catch (error) {
      if (this.generation === generation) {
        this.localBotListFailed = localScopeRequested && localFailed
      }
      throw error
    }
    if (this.generation === generation) {
      this.localBotListFailed = localScopeRequested && localFailed
    }
    // Falha em todos os escopos (sem último valor válido): o worker cai no disco local.
    if (allFailed) throw new Error('bot list indisponível em todos os escopos')

    const scopes = this.scopes()
    const sourceEntries: Array<[CliScope, BotListEntry[]]> = scopes.map((scope) => [
      scope,
      rawByScope[scope] ?? (scopes.length === 1 ? merged : [])
    ])
    const candidates: Array<{
      bot: BotListEntry
      route: { scope: CliScope; environment: string | null }
    }> = []
    for (const [sourceScope, list] of sourceEntries) {
      for (const bot of list) {
        if (!bot || (!bot.id && !bot.name)) continue
        const route = this.routeForBotEntry(sourceScope, bot)
        if (!route) {
          this.blockRemoteBot(bot)
          continue
        }
        candidates.push({ bot, route })
      }
    }

    // Dedupe apenas por `id` (ou nome quando o bot não tem id), preferindo o ativo ao
    // pausado e preservando o seletor de servidor válido. Homônimos locais/remotos com
    // ids distintos permanecem separados quando ativos; pausados somem se houver ativo
    // com o mesmo nome normalizado.
    const unique: Array<{
      bot: BotListEntry
      route: { scope: CliScope; environment: string | null }
    }> = []
    const indexById = new Map<string, number>()
    const indexByName = new Map<string, number>()
    for (const candidate of candidates) {
      const id = (candidate.bot.id ?? '').trim().toLowerCase()
      const name = (candidate.bot.name ?? '').trim().toLowerCase()
      const existingIndex = id
        ? indexById.get(id)
        : name
          ? indexByName.get(name)
          : undefined
      if (existingIndex !== undefined) {
        const current = unique[existingIndex]
        let chosen = current
        let other = candidate
        if (current.bot.paused === true && candidate.bot.paused !== true) {
          chosen = candidate
          other = current
        }
        let bot = chosen.bot
        let route = chosen.route
        const chosenSelector = botServerSelector(chosen.bot)
        const otherSelector = botServerSelector(other.bot)
        const chosenIsActiveLocal = route.scope === 'local' && bot.paused !== true
        if (otherSelector && !chosenSelector && !chosenIsActiveLocal) {
          bot = { ...bot, server: other.bot.server }
          route = { scope: 'remote', environment: otherSelector }
        } else if (chosenSelector && route.scope === 'remote') {
          route = { scope: 'remote', environment: chosenSelector }
        }
        unique[existingIndex] = { bot, route }
        continue
      }
      const index = unique.length
      unique.push(candidate)
      if (id) indexById.set(id, index)
      if (name) indexByName.set(name, index)
    }

    const activeNames = new Set<string>()
    for (const entry of unique) {
      const name = (entry.bot.name ?? '').trim().toLowerCase()
      if (name && entry.bot.paused !== true) activeNames.add(name)
    }
    const visible: Array<{
      bot: BotListEntry
      route: { scope: CliScope; environment: string | null }
    }> = []
    for (const entry of unique) {
      const name = (entry.bot.name ?? '').trim().toLowerCase()
      if (entry.bot.paused === true && name && activeNames.has(name)) {
        const id = (entry.bot.id ?? '').trim().toLowerCase()
        if (id) {
          const idKey = `id:${id}`
          this.botScope.delete(idKey)
          this.botScopePaused.delete(idKey)
          this.botEnvironment.delete(idKey)
          this.botServerKeys.delete(idKey)
          this.blockedRemoteBots.delete(idKey)
        }
        continue
      }
      visible.push(entry)
    }

    for (const entry of visible) {
      const id = (entry.bot.id ?? '').trim().toLowerCase()
      const name = (entry.bot.name ?? '').trim().toLowerCase()
      const paused = entry.bot.paused === true
      const scope = entry.route.scope
      const environment = scope === 'remote' ? entry.route.environment : null
      const server = hasRemoteServer(entry.bot)
      const rememberScope = (key: string) => {
        const existing = this.botScope.get(key)
        const existingPaused = this.botScopePaused.get(key)
        if (existing === undefined) {
          this.botScope.set(key, scope)
          this.botScopePaused.set(key, paused)
          if (environment) this.botEnvironment.set(key, environment)
          else this.botEnvironment.delete(key)
          if (server) this.botServerKeys.add(key)
          else this.botServerKeys.delete(key)
          this.blockedRemoteBots.delete(key)
          return
        }
        // Um bot ativo nunca perde escopo/identidade para um homônimo pausado.
        if (existingPaused === true && !paused) {
          this.botScope.set(key, scope)
          this.botScopePaused.set(key, false)
          if (environment) this.botEnvironment.set(key, environment)
          else this.botEnvironment.delete(key)
          if (server) this.botServerKeys.add(key)
          else this.botServerKeys.delete(key)
          this.blockedRemoteBots.delete(key)
        }
      }
      if (id) rememberScope(`id:${id}`)
      if (name) rememberScope(`name:${name}`)
    }
    return visible.map((entry) => entry.bot)
  }

  /**
   * Escopo CLI de um bot: por `id` quando houver, senão por `nome`; remoto por padrão.
   * Um `explicitScope` (ex.: `'local'` para bots que só existem no disco local) sempre
   * vence, para nunca tratar um bot exclusivamente local como remoto.
   */
  botScopeFor(botName: string, botId?: string, explicitScope?: CliScope): CliScope {
    if (explicitScope) return explicitScope
    const id = (botId ?? '').trim().toLowerCase()
    if (id) {
      const byId = this.botScope.get(`id:${id}`)
      if (byId) return byId
    }
    const name = botName.trim().toLowerCase()
    return this.botScope.get(`name:${name}`) ?? (this.remoteEnabled() ? 'remote' : 'local')
  }

  /** Escopo CLI de um worker/dispatch (remoto por padrão quando há ambiente pareado). */
  workerScopeFor(dispatchId: string): CliScope {
    return this.workerScope.get(dispatchId) ?? (this.remoteEnabled() ? 'remote' : 'local')
  }

  /** Escopo CLI de um worktree (remoto por padrão quando há ambiente pareado). */
  worktreeScopeFor(worktreeId: string): CliScope {
    return this.worktreeScope.get(worktreeId) ?? (this.remoteEnabled() ? 'remote' : 'local')
  }

  async botItems(
    botName: string,
    force = false,
    explicitScope?: CliScope,
    botId?: string
  ): Promise<RawItem[]> {
    const target = this.resolveBotCallTarget(botName, explicitScope, botId)
    if (!target) return []
    const result = await this.staleCached<{ items?: unknown }>(
      this.botCacheKey('items', target, botName),
      this.argsFor(['bot', 'item', 'list', '--bot', botName], target.scope, target.environment),
      TTL.items,
      force
    )
    return arrayOrEmpty<RawItem>(
      result && typeof result === 'object' ? (result as { items?: unknown }).items : undefined
    )
  }

  private parseBotItemsPage(value: unknown): { items: RawItem[]; nextCursor: string | null } {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { items: [], nextCursor: null }
    }
    const record = value as Record<string, unknown>
    const items = arrayOrEmpty<RawItem>(record.items)
    const rawCursor = record.nextCursor ?? record.next_cursor
    const nextCursor =
      typeof rawCursor === 'string' && rawCursor.trim() ? rawCursor.trim() : null
    return { items, nextCursor }
  }

  private async fetchBotItemsAllPages(
    botName: string,
    target: { scope: CliScope; environment: string | null },
    key: string
  ): Promise<BotItemsAllPayload> {
    const collected: RawItem[] = []
    const seenNumbers = new Set<number>()
    const seenCursors = new Set<string>()
    let cursor: string | null = null
    let truncated = false
    for (let pageIndex = 0; pageIndex < MAX_ITEM_HISTORY_PAGES; pageIndex += 1) {
      const args = [
        'bot',
        'item',
        'list',
        '--all',
        '--bot',
        botName,
        ...(cursor ? ['--cursor', cursor] : [])
      ]
      const raw = await this.exec(this.argsFor(args, target.scope, target.environment), {
        sourceKey: pageIndex === 0 ? key : `${key}:cursor:${cursor ?? ''}`
      })
      const page = this.parseBotItemsPage(raw)
      for (const item of page.items) {
        if (!item || typeof item !== 'object') continue
        const number = (item as { number?: unknown }).number
        if (typeof number === 'number' && Number.isFinite(number)) {
          if (seenNumbers.has(number)) continue
          seenNumbers.add(number)
        }
        collected.push(item)
      }
      const nextCursor = page.nextCursor
      if (!nextCursor) break
      if (nextCursor === cursor || seenCursors.has(nextCursor)) break
      if (!SAFE_CURSOR_ARG.test(nextCursor)) break
      seenCursors.add(nextCursor)
      if (pageIndex === MAX_ITEM_HISTORY_PAGES - 1) {
        truncated = true
        break
      }
      cursor = nextCursor
    }
    return { items: collected, truncated }
  }

  /**
   * Coleta sob demanda (paginada via `--cursor`) todos os itens de um bot, inclusive os
   * finalizados antigos, com cache próprio de 5 minutos (`items-all:...`) isolado do cache
   * curto `items:` usado pelo polling regular.
   */
  async botItemsAll(
    botName: string,
    force = false,
    explicitScope?: CliScope,
    botId?: string
  ): Promise<BotItemsAllResult> {
    const target = this.resolveBotCallTarget(botName, explicitScope, botId)
    if (!target) return { items: [], cached: false, truncated: false }
    const key = this.botCacheKey('items-all', target, botName)
    const generation = this.generation
    const existing = this.lastValid.get(key)
    const cacheBefore = this.cache.get(key)
    const hit = !force && Boolean(cacheBefore && cacheBefore.expires > this.now())
    if (hit && cacheBefore) {
      const value = cacheBefore.value as BotItemsAllPayload
      return { items: value.items, cached: true, truncated: value.truncated }
    }
    if (!force) {
      const pending = this.inflight.get(key) as Promise<BotItemsAllPayload> | undefined
      if (pending) {
        const value = await pending
        return { items: value.items, cached: false, truncated: value.truncated }
      }
    }
    if (force && this.inflight.has(key)) {
      this.bumpKeyEpoch(key)
    }
    const epoch = this.epochOf(key)
    let promise: Promise<BotItemsAllPayload>
    promise = this.fetchBotItemsAllPages(botName, target, key)
      .then((value) => {
        if (
          this.generation === generation &&
          this.epochOf(key) === epoch &&
          this.inflight.get(key) === (promise as unknown as Promise<unknown>)
        ) {
          this.cache.set(key, { expires: this.now() + ITEM_HISTORY_TTL_MS, value })
          if (!(hit && existing)) {
            setBoundedState(this.lastValid, key, {
              value,
              storedAt: this.now(),
              ttlMs: ITEM_HISTORY_TTL_MS
            })
          }
          this.degraded.delete(key)
          this.expiredSources.delete(key)
        }
        return value
      })
      .finally(() => {
        if (this.inflight.get(key) === (promise as unknown as Promise<unknown>)) {
          this.inflight.delete(key)
        }
      })
    this.inflight.set(key, promise)
    try {
      const value = await promise
      return { items: value.items, cached: false, truncated: value.truncated }
    } catch (error) {
      if (this.generation !== generation || this.epochOf(key) !== epoch) throw error
      const entry = this.lastValid.get(key)
      if (entry) {
        const now = this.now()
        const ageMs = Math.max(0, now - entry.storedAt)
        const maxAgeMs = entry.ttlMs * STALE_MAX_AGE_FACTOR
        if (ageMs <= maxAgeMs) {
          this.degraded.add(key)
          const value = entry.value as BotItemsAllPayload
          return { items: value.items, cached: true, truncated: value.truncated }
        }
        this.lastValid.delete(key)
        this.degraded.delete(key)
        this.expiredSources.set(key, { ageMs, maxAgeMs, ttlMs: entry.ttlMs, at: now })
      }
      throw error
    }
  }

  /**
   * Abre/foca um chat específico de um bot local (`orca bot chats open <chatId> --bot <nome> --focus`).
   * Usado pelo botão Abrir chat das linhas de Handoff/Bot principal; falha degrada para `openBot`.
   */
  async openBotChat(
    botName: string,
    chatId: string
  ): Promise<{ ok: boolean; error?: string }> {
    const bot = botName.trim()
    const chat = chatId.trim()
    if (!bot || !chat) return { ok: false, error: 'bot/chat não informado' }
    try {
      await this.exec(
        ['bot', 'chats', 'open', chat, '--bot', bot, '--focus'],
        { sourceKey: `bot-chats-open:${chat}` }
      )
      return { ok: true }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  }

  /**
   * Chats de um bot (`orca bot chats --all --bot '<nome>'`), nos escopos ativos. TTL curto e
   * coalescing evitam uma chamada por bot a cada render; `force` fura o cache no refresh manual.
   * `--all` inclui chats fechados (com `model` salvo) para o card/linhas não herdarem um default.
   */
  async botChats(
    botName: string,
    force = false,
    explicitScope?: CliScope,
    botId?: string
  ): Promise<RawBotChat[]> {
    const target = this.resolveBotCallTarget(botName, explicitScope, botId)
    if (!target) return []
    const result = await this.staleCached<{ chats?: unknown }>(
      this.botCacheKey('bot-chats', target, botName),
      this.argsFor(['bot', 'chats', '--all', '--bot', botName], target.scope, target.environment),
      TTL.botChats,
      force
    )
    const chats = arrayOrEmpty<RawBotChat>(
      result && typeof result === 'object' ? (result as { chats?: unknown }).chats : undefined
    )
    return chats.map((chat) => {
      if (!chat || typeof chat !== 'object') return chat
      const rawModel = (chat as { model?: unknown }).model
      const model = typeof rawModel === 'string' && rawModel.trim() ? rawModel.trim() : null
      const rawEffort = (chat as { effort?: unknown }).effort
      const effort =
        typeof rawEffort === 'string' && rawEffort.trim() ? rawEffort.trim() : null
      const rawEffortSource = (chat as { effortSource?: unknown }).effortSource
      const effortSource =
        typeof rawEffortSource === 'string' && rawEffortSource.trim()
          ? rawEffortSource.trim()
          : null
      return { ...(chat as RawBotChat), model, effort, effortSource }
    })
  }

  /**
   * Agentes/chats vivos (`orca agent list --json`): modelo vivo/salvo por `orcaSessionId`.
   * Uma consulta global por escopo evita um spawn por sessão; `model` ausente/null é tolerado.
   */
  async agentList(force = false): Promise<RawAgentInfo[]> {
    const agents = await this.scoped<RawAgentInfo>(
      'agent-list',
      ['agent', 'list'],
      TTL.workers,
      force,
      (value) =>
        arrayOrEmpty<RawAgentInfo>(
          value && typeof value === 'object'
            ? (value as { agents?: unknown }).agents
            : undefined
        ),
      (agent) =>
        agent && typeof agent.orcaSessionId === 'string' && agent.orcaSessionId.trim()
          ? agent.orcaSessionId.trim()
          : null,
      undefined,
      undefined,
      preferLocalAgent
    )
    return agents
      .filter((agent) => Boolean(agent) && typeof agent === 'object')
      .map((agent) => {
        const rawEffortSource = (agent as { effortSource?: unknown }).effortSource
        const effortSource =
          typeof rawEffortSource === 'string' && rawEffortSource.trim()
            ? rawEffortSource.trim()
            : null
        return { ...agent, effortSource }
      })
  }

  /** Warning da última consulta `worker-list` apenas quando o teto de paginação foi atingido. */
  workerListPaginationWarning(): string | undefined {
    return this.workerListWarningText ?? undefined
  }

  private parseWorkerListPage(value: unknown): {
    workers: RawWorker[]
    nextCursor: string | null
  } {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { workers: [], nextCursor: null }
    }
    const record = value as Record<string, unknown>
    const workers = arrayOrEmpty<RawWorker>(record.workers)
    const rawCursor = record.nextCursor ?? record.next_cursor
    const nextCursor =
      typeof rawCursor === 'string' && rawCursor.trim()
        ? rawCursor.trim()
        : typeof rawCursor === 'number' && Number.isFinite(rawCursor)
          ? String(rawCursor)
          : null
    return { workers, nextCursor }
  }

  private async fetchWorkerListScope(
    scope: CliScope,
    force: boolean
  ): Promise<{ workers: RawWorker[]; truncated: boolean }> {
    const environment = scope === 'remote' ? this.targetEnvironment : undefined
    const envSuffix =
      scope === 'remote' && environment && environment !== this.targetEnvironment
        ? `:env:${environment.toLowerCase()}`
        : ''
    const collected: RawWorker[] = []
    const seenDispatches = new Set<string>()
    const seenCursors = new Set<string>()
    let cursor: string | null = null
    let truncated = false
    for (let pageIndex = 0; pageIndex < MAX_WORKER_LIST_PAGES; pageIndex += 1) {
      const baseArgs = [
        'orchestration',
        'worker-list',
        '--limit',
        String(WORKER_LIST_PAGE_SIZE),
        // `--include-remote` só faz sentido no escopo remoto; na consulta `local` com o
        // escopo `remote` ativo separadamente ele duplicaria/poluiria os workers locais.
        ...(scope === 'remote' ? ['--include-remote'] : []),
        ...(cursor ? ['--cursor', cursor] : [])
      ]
      const cacheKey =
        pageIndex === 0
          ? `workers:${scope}${envSuffix}`
          : `workers:${scope}${envSuffix}:cursor:${cursor ?? ''}`
      const raw = await this.staleCached<unknown>(
        cacheKey,
        this.argsFor(baseArgs, scope, environment),
        TTL.workers,
        force
      )
      const page = this.parseWorkerListPage(raw)
      for (const worker of page.workers) {
        const dispatchId = (worker.dispatchId ?? '').trim()
        if (dispatchId && seenDispatches.has(dispatchId)) continue
        if (dispatchId) seenDispatches.add(dispatchId)
        collected.push(worker)
      }
      if (!page.nextCursor || page.nextCursor === cursor || seenCursors.has(page.nextCursor)) {
        break
      }
      seenCursors.add(page.nextCursor)
      if (pageIndex === MAX_WORKER_LIST_PAGES - 1) {
        truncated = true
        break
      }
      cursor = page.nextCursor
    }
    return { workers: collected, truncated }
  }

  async workerList(force = false): Promise<RawWorker[]> {
    const generation = this.generation
    const scopes = this.scopes()
    const byScope: Partial<Record<CliScope, Map<string, RawWorker>>> = {}
    let anyTruncated = false
    const rememberScope = (scope: CliScope, workers: RawWorker[]) => {
      const map = new Map<string, RawWorker>()
      for (const worker of workers) {
        if (worker.dispatchId && !map.has(worker.dispatchId)) {
          map.set(worker.dispatchId, worker)
        }
      }
      byScope[scope] = map
    }
    let workers: RawWorker[]
    if (scopes.length === 1) {
      const scope = scopes[0]
      const result = await this.fetchWorkerListScope(scope, force)
      anyTruncated = result.truncated
      rememberScope(scope, result.workers)
      workers = result.workers
    } else {
      const outcomes = await Promise.all(
        scopes.map((scope) =>
          this.fetchWorkerListScope(scope, force)
            .then((result) => ({ scope, ...result }))
            .catch(() => ({ scope, workers: [] as RawWorker[], truncated: false }))
        )
      )
      const remote = outcomes.find((entry) => entry.scope === 'remote')
      const local = outcomes.find((entry) => entry.scope === 'local')
      anyTruncated = outcomes.some((entry) => entry.truncated)
      if (remote) rememberScope('remote', remote.workers)
      if (local) rememberScope('local', local.workers)
      workers = dedupeBy(
        remote?.workers ?? [],
        local?.workers ?? [],
        (worker) => worker.dispatchId,
        preferLocalWorker
      )
    }
    if (anyTruncated) {
      const warning = `worker-list atingiu o teto de paginação de ${MAX_WORKER_LIST_PAGES} páginas (${MAX_WORKER_LIST_WORKERS} workers); pode haver excedente fora do snapshot`
      this.workerListWarningText = warning
      const now = this.now()
      const lastLog = this.logTimes.get(warning)
      if (lastLog === undefined || now - lastLog >= LOG_THROTTLE_MS) {
        this.logTimes.set(warning, now)
        this.logger?.(warning)
      }
    } else {
      this.workerListWarningText = null
    }
    if (this.generation !== generation) return workers
    const remoteScopeActive = this.scopes().includes('remote')
    for (const worker of workers) {
      const fromLocal = byScope.local?.get(worker.dispatchId)
      const fromRemote = byScope.remote?.get(worker.dispatchId)
      const rawHost = (worker.host ?? '').trim().toLowerCase()
      const hostLooksRemote = rawHost !== '' && rawHost !== 'local'
      let scope: CliScope =
        fromLocal === worker
          ? 'local'
          : fromRemote === worker
            ? 'remote'
            : fromLocal
              ? 'local'
              : 'remote'
      // `raw.host` explícito diferente de vazio/`local` confirma runtime remoto mesmo
      // quando o worker veio da consulta local; `host: local` + `coordinatedFrom` locais
      // (ou origem local sem host remoto) continuam como `local`.
      if (remoteScopeActive && hostLooksRemote) scope = 'remote'
      setBoundedState(this.workerScope, worker.dispatchId, scope)
    }
    return workers
  }

  async runList(force = false): Promise<{ id: string; objective: string }[]> {
    return this.scoped<{ id: string; objective: string }>(
      'run-list',
      ['orchestration', 'run-list'],
      TTL.runs,
      force,
      (value) =>
        arrayOrEmpty<{ id: string; objective: string }>(
          value && typeof value === 'object'
            ? (value as { runs?: unknown }).runs
            : undefined
        ),
      (run) => run.id
    )
  }

  async worktreePs(force = false): Promise<RawWorktree[]> {
    const generation = this.generation
    const byScope: Partial<Record<CliScope, Map<string, RawWorktree>>> = {}
    const worktrees = await this.scoped<RawWorktree>(
      'worktree-ps',
      ['worktree', 'ps', '--since', '7d'],
      TTL.worktree,
      force,
      (value) =>
        arrayOrEmpty<RawWorktree>(
          value && typeof value === 'object'
            ? (value as { worktrees?: unknown }).worktrees
            : undefined
        ),
      (tree) => tree.worktreeId,
      (scope, values) => {
        const map = new Map<string, RawWorktree>()
        for (const tree of values) {
          if (tree.worktreeId && !map.has(tree.worktreeId)) map.set(tree.worktreeId, tree)
        }
        byScope[scope] = map
      }
    )
    if (this.generation !== generation) return worktrees
    for (const tree of worktrees) {
      if (!tree.worktreeId) continue
      const fromLocal = byScope.local?.get(tree.worktreeId)
      const fromRemote = byScope.remote?.get(tree.worktreeId)
      const hasRemoteHostId = !isLocalHost(tree.hostId)
      const scope: CliScope =
        hasRemoteHostId || fromRemote === tree
          ? 'remote'
          : fromLocal === tree
            ? 'local'
            : fromRemote
              ? 'remote'
              : 'local'
      setBoundedState(this.worktreeScope, tree.worktreeId, scope)
    }
    return worktrees
  }

  async workerShow(dispatchId: string, force = false): Promise<WorkerShowInfo | null> {
    const scope = this.workerScopeFor(dispatchId)
    try {
      const result = await this.staleCached<{
        dispatch?: {
          id?: string
          progressNote?: string | null
          status?: string | null
          completedAt?: string | number | null
        }
        projection?: {
          provider?: { id?: string | null; model?: string | null } | null
          attention?: { requiresAction?: boolean; categories?: string[] }
          stage?: { activity?: string }
        }
        worker?: {
          state?: string | null
          startOptions?: {
            launch?: {
              effective?: { agent?: string | null; model?: string | null } | null
              requested?: { agent?: string | null; model?: string | null } | null
            } | null
          } | null
        }
      }>(
        `worker-show:${scope}:${dispatchId}`,
        this.argsFor(['orchestration', 'worker-show', '--dispatch', dispatchId, '--full'], scope),
        TTL.workerShow,
        force
      )
      if (!result || typeof result !== 'object' || Array.isArray(result)) return null
      const categories = result.projection?.attention?.categories
      const providerModel = providerModelFromWorkerShow(result)
      const dispatchStatus =
        typeof result.dispatch?.status === 'string' ? result.dispatch.status.trim() : ''
      const workerState =
        typeof result.worker?.state === 'string' ? result.worker.state.trim() : ''
      const finishedAtMs = workerShowTimestampMs(result.dispatch?.completedAt)
      return {
        dispatchId,
        ...(result.dispatch?.progressNote != null
          ? { progressNote: result.dispatch.progressNote }
          : {}),
        requiresAction: Boolean(result.projection?.attention?.requiresAction),
        ...(Array.isArray(categories) ? { attentionCategories: categories } : {}),
        ...(providerModel ? { providerModel } : {}),
        ...(dispatchStatus ? { dispatchStatus } : {}),
        ...(workerState ? { workerState } : {}),
        ...(finishedAtMs !== undefined ? { finishedAtMs } : {}),
        ...(result.projection?.stage?.activity != null
          ? { activity: result.projection.stage.activity }
          : {})
      }
    } catch {
      return null
    }
  }
}

export function createBridge(options?: OrcaCliBridgeOptions): OrcaCliBridge {
  return new OrcaCliBridge(options)
}
