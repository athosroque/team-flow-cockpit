import type {
  RawAgentInfo,
  RawBotChat,
  RawItem,
  RawWorker,
  RawWorktree,
  WorkerShowInfo
} from '../../types'
import { LOG_THROTTLE_MS, OrcaCliBridgeBase, STALE_MAX_AGE_FACTOR } from './bridge-core'
import { SAFE_CURSOR_ARG } from './cli-binary'
import {
  ITEM_HISTORY_TTL_MS,
  MAX_ITEM_HISTORY_PAGES,
  MAX_WORKER_LIST_PAGES,
  MAX_WORKER_LIST_WORKERS,
  TTL,
  WORKER_LIST_PAGE_SIZE,
  arrayOrEmpty,
  botServerSelector,
  dedupeBy,
  hasRemoteServer,
  isLocalHost,
  preferLocalAgent,
  preferLocalBot,
  preferLocalWorker,
  providerModelFromWorkerShow,
  setBoundedState,
  workerShowTimestampMs,
  type BotItemsAllPayload,
  type BotItemsAllResult,
  type BotListEntry,
  type CliScope,
  type OrcaCliBridgeOptions
} from './cli-parsers'

export class OrcaCliBridge extends OrcaCliBridgeBase {
  constructor(options: OrcaCliBridgeOptions = {}) {
    super(options)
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
