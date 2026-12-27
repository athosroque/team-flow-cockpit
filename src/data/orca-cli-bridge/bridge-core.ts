import { execFile } from 'node:child_process'
import type { ExecFileOptions } from 'node:child_process'
import { existsSync } from 'node:fs'
import * as path from 'node:path'
import { expandHomePath } from '../local-overlay'
import { clearRemoteBotAvatarCache } from '../remote-bot-avatars'
import { parseDiagnosticsMemory } from '../system-metrics'
import type {
  DegradationSourceInfo,
  MemoryDiagnosticsParsed,
  SnapshotDegradation
} from '../../types'
import {
  SAFE_CURSOR_ARG,
  SPAWN_FALLBACK_CODES,
  assertSafeArg,
  buildCmdCommandLine,
  defaultFileSize,
  dedupePaths,
  electronCliCandidates,
  environmentArgs,
  hasEmptySiblingExe,
  isCliExecutable,
  isFallbackableExecutionFailure,
  isWindowsScript,
  moveEnvVariable,
  resolveOrcaCommand,
  resolveShortWindowsCommand,
  siblingExe,
  type ExistsFn,
  type FileSizeFn
} from './cli-binary'
import {
  TTL,
  arrayOrEmpty,
  cacheGroupOfKey,
  cacheGroupsForEvent,
  dedupeBy,
  extractStdoutFailureDetail,
  firstUsefulLine,
  parseCliJson,
  setBoundedState,
  type BridgeCacheGroup,
  type CacheEntry,
  type CliScope,
  type ExpiredSourceInfo,
  type HostListEntry,
  type OrcaCliBridgeOptions,
  type StaleValidEntry
} from './cli-parsers'

const DEFAULT_TIMEOUT_MS = 8000
/** Chamadas remotas ganham margem maior: a rede pode oscilar e o spawn é lento. */
const DEFAULT_REMOTE_TIMEOUT_MS = 15000
const MAX_BUFFER = 8 * 1024 * 1024
const DEFAULT_TARGET_ENVIRONMENT = ''
export const LOG_THROTTLE_MS = 60_000
const DIAGNOSTIC_TTL_MS = 5 * 60_000
/** Idade máxima do fallback `lastValid`: 2x o TTL da consulta (evita congelar estado). */
export const STALE_MAX_AGE_FACTOR = 2
/** Teto de execuções simultâneas do CLI (spawns caros via Electron). */
const MAX_CONCURRENT_CLI = 4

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
export class OrcaCliBridgeBase {
  protected readonly fixedCommand?: string
  protected cliPathSetting: string
  protected command: string
  protected commandHints: string[]
  protected readonly timeoutMs: number
  protected readonly remoteTimeoutMs: number
  protected targetEnvironment: string
  protected includeLocalBots: boolean
  protected readonly platform: NodeJS.Platform
  protected readonly env: NodeJS.ProcessEnv
  protected readonly exists: ExistsFn
  protected readonly fileSize: FileSizeFn
  protected readonly execFileImpl: typeof execFile
  protected readonly execPath: string
  protected readonly now: () => number
  protected logger: ((line: string) => void) | null = null
  /** Falhas recentes por chave/fonte; uma chamada bem-sucedida só limpa a própria fonte. */
  protected readonly recentFailures = new Map<string, { summary: string; at: number }>()
  protected lastRemoteHostId: string | null = null
  protected workerListWarningText: string | null = null
  /** Incrementa em `invalidate()` para impedir respostas antigas de sobrescreverem a geração nova. */
  protected generation = 0
  protected readonly logTimes = new Map<string, number>()
  protected readonly cache = new Map<string, CacheEntry>()
  protected readonly inflight = new Map<string, Promise<unknown>>()
  /** Época por chave para invalidar seletivamente sem deixar spawn antigo repopular o cache. */
  protected readonly keyEpochs = new Map<string, number>()
  /** Último valor válido por chave de cache (stale-while-error com idade máxima). */
  protected readonly lastValid = new Map<string, StaleValidEntry>()
  /** Chaves cujo último ciclo falhou e está servindo dado em cache (degradado). */
  protected readonly degraded = new Set<string>()
  /** Fontes cujo último valor válido expirou pela idade máxima e foi descartado. */
  protected readonly expiredSources = new Map<string, ExpiredSourceInfo>()
  protected readonly botScope = new Map<string, CliScope>()
  protected readonly botScopePaused = new Map<string, boolean>()
  protected readonly botEnvironment = new Map<string, string>()
  protected readonly botServerKeys = new Set<string>()
  /** Bots pareados vistos em modo local-only: nunca consultar sem `--environment`. */
  protected readonly blockedRemoteBots = new Set<string>()
  /** `true` quando o escopo `local` do último `botList()` falhou neste ciclo. */
  protected localBotListFailed = false
  protected readonly workerScope = new Map<string, CliScope>()
  protected readonly worktreeScope = new Map<string, CliScope>()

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

  protected resolveActiveCommand(): string {
    if (this.fixedCommand) return this.fixedCommand
    return resolveOrcaCommand(this.platform, this.env, this.exists, this.fileSize, {
      cliPath: this.cliPathSetting || undefined,
      execPath: this.execPath
    })
  }

  protected computeCommandHints(): string[] {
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

  protected epochOf(key: string): number {
    return this.keyEpochs.get(key) ?? 0
  }

  protected bumpKeyEpoch(key: string): void {
    const next = this.epochOf(key) + 1
    setBoundedState(this.keyEpochs, key, next)
  }

  protected remoteEnabled(): boolean {
    const target = this.targetEnvironment.trim()
    return target !== '' && target.toLowerCase() !== 'local'
  }

  protected scopes(): CliScope[] {
    if (!this.remoteEnabled()) return ['local']
    return this.includeLocalBots ? ['remote', 'local'] : ['remote']
  }

  protected argsFor(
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

  protected assertSafeArgs(args: string[]): void {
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

  protected commandLabel(command: string): string {
    return this.platform === 'win32' ? path.win32.basename(command) : path.basename(command)
  }

  /**
   * Caminho absoluto executável para a invocação direta no Windows: valida `.exe`/`.cmd`
   * e resolve nomes curtos (`orca`) no `PATH`. `null` quando só há alvo inválido/zerado.
   */
  protected spawnableCommand(command: string): string | null {
    if (!/[\\/]/.test(command)) {
      return resolveShortWindowsCommand(command, this.env, this.exists, this.fileSize)
    }
    return isCliExecutable(command, this.exists, this.fileSize) ? command : null
  }

  /** Env do filho para invocações diretas: evita herdar `ELECTRON_RUN_AS_NODE=1` por engano. */
  protected plainEnv(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...this.env }
    delete env.ELECTRON_RUN_AS_NODE
    return env
  }

  /** Env do filho Electron-as-Node, no mesmo formato do launcher Rust do Windows. */
  protected electronEnv(): NodeJS.ProcessEnv {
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
  protected buildInvocations(fullArgs: string[], timeoutMs = this.timeoutMs): Invocation[] {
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

  protected noteFailure(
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

  protected clearFailure(sourceKey: string): void {
    this.recentFailures.delete(sourceKey)
  }

  protected runInvocation(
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

  protected exec(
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

  protected async cached<T>(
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
  protected async staleCached<T>(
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
  protected async scoped<T>(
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
}
