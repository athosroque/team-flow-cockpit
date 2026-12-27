import { existsSync, statSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { expandHomePath } from '../local-overlay'

export interface ResolveOrcaCommandOptions {
  /** Caminho opcional configurado pelo usuário (`cliPath`), expandido com `~`. */
  cliPath?: string
  /** `process.execPath` do processo Electron/Node hospedeiro, para auto-detecção. */
  execPath?: string
  /** Home directory injetável para expansão segura de `~` em testes. */
  homeDir?: string
}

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
export const SAFE_CURSOR_ARG = /^[A-Za-z0-9+/=_-]+$/

export type ExistsFn = (candidate: string) => boolean
/** Tamanho em bytes de um arquivo; `null` quando ele não é um arquivo legível. */
export type FileSizeFn = (candidate: string) => number | null

/** `null` (desconhecido) é aceito como não-vazio; só um `0` explícito é rejeitado. */
export function defaultFileSize(candidate: string): number | null {
  try {
    const stats = statSync(candidate)
    return stats.isFile() ? stats.size : null
  } catch {
    return null
  }
}

export const SPAWN_FALLBACK_CODES = new Set(['EFTYPE', 'EACCES', 'ENOENT', 'EINVAL', 'ENOEXEC'])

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

/** Uma falha de execução em que vale tentar a próxima invocação candidata. */
export function isFallbackableExecutionFailure(error: unknown): boolean {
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
export function hasEmptySiblingExe(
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
export function isCliExecutable(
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

export function moveEnvVariable(env: NodeJS.ProcessEnv, source: string, target: string): void {
  const value = env[source]
  if (value === undefined) {
    delete env[target]
    return
  }
  delete env[source]
  env[target] = value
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

export function dedupePaths(values: string[]): string[] {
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
