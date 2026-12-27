import type { OrcaWorkerApi } from 'orca/worker'
import {
  isIgnoredBot,
  loadBotRecords,
  modelLabelFor,
  modelSourceForLaunch
} from '../data/bot-fs-reader'
import {
  filterDoneHistoryItems,
  normalizeDoneHistoryItems,
  normalizeDoneHistoryWindow
} from '../data/done-history'
import { extractWireSnapshotAndColdStores } from '../data/graph-builder'
import { getPanelStrings, resolvePanelLocale } from '../data/i18n'
import {
  applySessionBotOwnersToDelegatedSessions,
  normalizeSessionBotKey,
  type DelegatedSessionBotOwner
} from '../data/item-flow'
import { toJsonSnapshot } from '../data/json-snapshot'
import { emptyLocalUsageSnapshot, readLocalUsage } from '../data/local-usage'
import { readModelContextLimits } from '../data/model-context'
import {
  CLI_CONCURRENCY,
  mapWithConcurrency,
  type BotListEntry,
  type CliScope,
  type OrcaCliBridge
} from '../data/orca-cli-bridge'
import { applyLocalUsageToDoneHistory } from '../data/usage-enrich'
import { compactModelLabel } from '../data/view-helpers'
import type { WorkerAlertEvent } from '../data/worker-alerts'
import {
  MAX_POST_BYTES,
  prepareSnapshotCandidate,
  rememberColdStores,
  signatureOf
} from './snapshot-publish'
import { annotateDoneHistoryDisk, bridge, workerRuntime, type Settings } from './context'
import type {
  BotFsRecord,
  BotNode,
  DoneHistoryItem,
  DoneHistoryResult,
  DoneHistoryWindow,
  LocalUsageSnapshot,
  RawBotChat,
  RawItem,
  TelemetryAlertsState,
  TelemetrySnapshot
} from '../types'

export function workerAlertSettings(settings: Settings): {
  notifyOnWorkerFailure: boolean
  notifyOnStaleWorker: boolean
} {
  return {
    notifyOnWorkerFailure: settings.notifyOnWorkerFailure === true,
    notifyOnStaleWorker: settings.notifyOnStaleWorker === true
  }
}

export async function deliverWorkerAlertNotifications(
  orca: OrcaWorkerApi,
  settings: Settings,
  events: readonly WorkerAlertEvent[]
): Promise<void> {
  const strings = getPanelStrings(resolvePanelLocale(settings.language, 'pt-BR'))
  for (const event of events) {
    const title =
      event.kind === 'stale'
        ? strings.notifyStaleWorkerTitle
        : strings.notifyWorkerFailureTitle
    const body =
      event.kind === 'stale'
        ? strings.notifyStaleWorkerBody(event.workerLabel)
        : strings.notifyWorkerFailureBody(event.workerLabel)
    try {
      const host = orca?.host as
        | { call?: (method: string, payload: Record<string, unknown>) => Promise<unknown> }
        | undefined
      if (typeof host?.call !== 'function') continue
      await host.call('notifications.show', { title, body })
    } catch {
      // Notificação desktop é opcional: nunca derruba o gather.
    }
  }
}

export interface DoneHistoryBotTarget {
  id: string
  name: string
  folder: string
  scope: CliScope
  node: BotNode
}

export interface DoneHistoryDependencies {
  bridge?: OrcaCliBridge
  now?: () => number
  getSnapshot?: () => TelemetrySnapshot | null
  listTargets?: (force: boolean) => Promise<DoneHistoryBotTarget[]>
  loadBotRecords?: () => Promise<BotFsRecord[]>
  /** Leitura local (somente leitura) de tempo/tokens para os itens finalizados. */
  readLocalUsage?: (options?: {
    now?: number
    chatIds?: readonly string[]
  }) => Promise<LocalUsageSnapshot>
  /** Teto real de contexto (tokens) por fonte `motor/modelo` (injetável em testes). */
  resolveModelContextLimits?: (
    sources: readonly string[]
  ) => Promise<Record<string, number>> | Record<string, number>
}

function minimalBotNode(target: {
  id: string
  name: string
  folder: string
  scope: CliScope
}): BotNode {
  const hostKind = target.scope === 'remote' ? 'ssh' : 'local'
  return {
    id: target.id,
    folder: target.folder,
    name: target.name,
    roleLabel: '',
    agent: 'opencode',
    modelLabel: '',
    avatar: { kind: 'fallback', src: null },
    accentHex: '#475569',
    liveState: 'idle',
    activeChatsCount: 0,
    activeWorkers: [],
    openItemsCount: 0,
    needsYouCount: 0,
    hostKind,
    hostId: hostKind === 'local' ? 'local' : target.id
  }
}

async function resolveHistoryTargets(
  historyBridge: OrcaCliBridge,
  force: boolean,
  deps: DoneHistoryDependencies
): Promise<DoneHistoryBotTarget[]> {
  if (deps.listTargets) return deps.listTargets(force)
  const snapshot = deps.getSnapshot ? deps.getSnapshot() : workerRuntime.latestSnapshot ?? workerRuntime.cached
  if (snapshot && Array.isArray(snapshot.bots) && snapshot.bots.length > 0) {
    return snapshot.bots.map((bot) => {
      const hostId = (bot.hostId ?? '').trim().toLowerCase()
      const scope: CliScope =
        bot.hostKind === 'ssh'
          ? 'remote'
          : bot.hostKind === 'local'
            ? 'local'
            : hostId && hostId !== 'local'
              ? 'remote'
              : 'local'
      return { id: bot.id, name: bot.name, folder: bot.folder, scope, node: bot }
    })
  }

  let listed: BotListEntry[] | null = null
  try {
    if (typeof historyBridge.botList === 'function') {
      listed = await historyBridge.botList(force)
    }
  } catch {
    listed = null
  }
  if (Array.isArray(listed) && listed.length > 0) {
    const targets: DoneHistoryBotTarget[] = []
    for (const entry of listed) {
      if (!entry || isIgnoredBot(entry)) continue
      const name = (entry.name ?? '').trim()
      const id = (entry.id ?? '').trim() || name
      if (!name && !id) continue
      let scope: CliScope = 'local'
      try {
        if (typeof historyBridge.botScopeFor === 'function') {
          const resolved = historyBridge.botScopeFor(name || id, id)
          if (resolved === 'remote' || resolved === 'local') scope = resolved
        }
      } catch {
        scope = 'local'
      }
      const folder = name || id
      targets.push({
        id,
        name: name || id,
        folder,
        scope,
        node: minimalBotNode({ id, name: name || id, folder, scope })
      })
    }
    if (targets.length > 0) return targets
  }

  const readRecords = deps.loadBotRecords ?? loadBotRecords
  const records = await readRecords().catch(() => [] as BotFsRecord[])
  const targets: DoneHistoryBotTarget[] = []
  for (const record of records) {
    if (!record || isIgnoredBot(record)) continue
    const name = (record.name ?? '').trim()
    const id = (record.id ?? '').trim() || name
    if (!name && !id) continue
    const scope: CliScope = record.hostKind === 'ssh' ? 'remote' : 'local'
    const folder = (record.folder ?? '').trim() || name || id
    targets.push({
      id,
      name: name || id,
      folder,
      scope,
      node: minimalBotNode({ id, name: name || id, folder, scope })
    })
  }
  return targets
}

function addSessionOwnerKeys(
  targetMap: Record<string, DelegatedSessionBotOwner>,
  keys: readonly (string | null | undefined)[],
  owner: DelegatedSessionBotOwner
): void {
  for (const raw of keys) {
    const key = normalizeSessionBotKey(raw ?? undefined)
    if (key && !targetMap[key]) targetMap[key] = owner
  }
}

function sessionOwnerKeysForChat(chat: RawBotChat | undefined): string[] {
  if (!chat) return []
  return [chat.id, chat.orcaSessionId].filter(
    (value): value is string => typeof value === 'string' && value.trim() !== ''
  )
}

function collectDoneHistorySessionOwners(
  snapshot: TelemetrySnapshot | null | undefined,
  bots: readonly BotNode[]
): Record<string, DelegatedSessionBotOwner> {
  const owners: Record<string, DelegatedSessionBotOwner> = {}
  const sources: Array<TelemetrySnapshot['sessionBots'] | null | undefined> = [
    workerRuntime.lastFullSessionBots,
    snapshot?.sessionBots
  ]
  for (const source of sources) {
    if (!source) continue
    for (const [sessionId, ref] of Object.entries(source)) {
      const key = normalizeSessionBotKey(sessionId)
      if (!key || owners[key]) continue
      const bot = bots.find(
        (candidate) =>
          (ref.botId && candidate.id === ref.botId) ||
          (ref.botName && candidate.name === ref.botName)
      )
      owners[key] = {
        ...(ref.botId ? { botId: ref.botId } : {}),
        ...(ref.botName ? { botName: ref.botName } : {}),
        ...(bot?.folder ? { folder: bot.folder } : {}),
        ...(bot?.hostId ? { hostId: bot.hostId } : {}),
        ...(ref.accentHex ? { accentHex: ref.accentHex } : {})
      }
    }
  }
  for (const bot of bots) {
    const owner: DelegatedSessionBotOwner = {
      botId: bot.id,
      botName: bot.name,
      ...(bot.folder ? { folder: bot.folder } : {}),
      ...(bot.hostId ? { hostId: bot.hostId } : {}),
      ...(bot.accentHex ? { accentHex: bot.accentHex } : {})
    }
    addSessionOwnerKeys(
      owners,
      [
        bot.telemetryChat?.sessionId,
        bot.latestChat?.sessionId,
        bot.recentNonHomeChat?.sessionId,
        ...(bot.activeWorkers ?? []).flatMap((worker) => [worker.chatId, worker.creatorSessionId])
      ],
      owner
    )
  }
  return owners
}

function doneHistoryHasUnresolvedSessionOwners(
  items: readonly DoneHistoryItem[],
  owners: Readonly<Record<string, DelegatedSessionBotOwner>>
): boolean {
  return items.some((item) =>
    (item.usage?.delegatedSessions ?? []).some((session) => {
      if (session.targetBotId && session.targetBotName) return false
      const keys = [session.sessionId, session.chatId, session.messageId]
        .map((value) => normalizeSessionBotKey(value ?? undefined))
        .filter(Boolean)
      return !keys.some((key) => Boolean(owners[key]))
    })
  )
}

export async function collectDoneHistory(
  orca: OrcaWorkerApi,
  input: { window?: DoneHistoryWindow; force?: boolean } | undefined,
  deps: DoneHistoryDependencies = {}
): Promise<DoneHistoryResult> {
  const now = deps.now ? deps.now() : Date.now()
  const force = Boolean(input?.force)
  const window = normalizeDoneHistoryWindow(input?.window)
  const historyBridge = deps.bridge ?? bridge
  try {
    const targets = await resolveHistoryTargets(historyBridge, force, deps)
    if (targets.length === 0) {
      return { ok: true, items: [], fetchedAtMs: now, cached: false }
    }
    let successCount = 0
    let allCached = true
    let truncated = false
    let lastError: string | null = null
    const outcomes = await mapWithConcurrency(
      targets,
      CLI_CONCURRENCY,
      async (target) => {
        try {
          const result = await historyBridge.botItemsAll(
            target.name,
            force,
            target.scope,
            target.id
          )
          successCount += 1
          if (!result.cached) allCached = false
          if (result.truncated) truncated = true
          return Array.isArray(result.items) ? result.items : []
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          lastError = message
          try {
            orca?.log?.(`Histórico de finalizados (${target.name}): ${message}`)
          } catch {
            // Log do host indisponível: segue coletando os demais bots.
          }
          return null as RawItem[] | null
        }
      }
    )
    const rawByBot: Record<string, RawItem[]> = {}
    outcomes.forEach((items, index) => {
      if (items === null) return
      const target = targets[index]
      rawByBot[target.id || target.name] = items
    })
    if (successCount === 0) {
      return {
        ok: false,
        items: [],
        fetchedAtMs: now,
        cached: false,
        error: lastError ?? 'Não foi possível carregar os itens finalizados.'
      }
    }
    const bots = targets.map((target) => target.node)
    const normalized = normalizeDoneHistoryItems(rawByBot, bots)
    const usageReader = deps.readLocalUsage ?? readLocalUsage
    // Histórico de itens não usa séries de chat: evita consultar mensagens de todos os chats.
    const localUsage = await usageReader({ now, chatIds: [] }).catch(() =>
      emptyLocalUsageSnapshot()
    )
    const sessionModelSources = new Set<string>()
    for (const info of Object.values(localUsage.sessionModels ?? {})) {
      if (!info?.model) continue
      const source = modelSourceForLaunch(info.provider ?? 'opencode', info.model)
      if (source) sessionModelSources.add(source)
    }
    const sourceList = [...sessionModelSources]
    const resolvedLimits =
      sourceList.length > 0
        ? await Promise.resolve(
            (deps.resolveModelContextLimits ??
              ((sources) => readModelContextLimits(sources)))(sourceList)
          ).catch(() => ({} as Record<string, number>))
        : {}
    const modelContextLimits: Record<string, number> = { ...resolvedLimits }
    for (const source of sourceList) {
      const limit = resolvedLimits[source]
      if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) continue
      const compact = compactModelLabel(modelLabelFor(source))
      if (compact && modelContextLimits[compact] === undefined) modelContextLimits[compact] = limit
    }
    const enriched = applyLocalUsageToDoneHistory(normalized, localUsage, modelContextLimits)
    const sessionSnapshot = deps.getSnapshot ? deps.getSnapshot() : workerRuntime.latestSnapshot ?? workerRuntime.cached
    const sessionOwners = collectDoneHistorySessionOwners(sessionSnapshot, bots)
    if (
      doneHistoryHasUnresolvedSessionOwners(enriched, sessionOwners) &&
      typeof historyBridge.botChats === 'function'
    ) {
      const chatLists = await mapWithConcurrency(targets, CLI_CONCURRENCY, (target) =>
        historyBridge
          .botChats(target.name, force, target.scope, target.id)
          .catch(() => [] as RawBotChat[])
      )
      chatLists.forEach((chats, index) => {
        const target = targets[index]
        if (!target) return
        const owner: DelegatedSessionBotOwner = {
          botId: target.id,
          botName: target.name,
          ...(target.folder ? { folder: target.folder } : {}),
          ...(target.node.hostId ? { hostId: target.node.hostId } : {}),
          ...(target.node.accentHex ? { accentHex: target.node.accentHex } : {})
        }
        for (const chat of chats ?? []) {
          addSessionOwnerKeys(sessionOwners, sessionOwnerKeysForChat(chat), owner)
        }
      })
    }
    applySessionBotOwnersToDelegatedSessions(enriched, sessionOwners, bots)
    const items = annotateDoneHistoryDisk(
      filterDoneHistoryItems(enriched, {
        window,
        outcome: 'all',
        now
      })
    )
    return {
      ok: true,
      items,
      fetchedAtMs: now,
      cached: allCached,
      ...(truncated ? { truncated: true } : {})
    }
  } catch (error) {
    return {
      ok: false,
      items: [],
      fetchedAtMs: now,
      cached: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}


export function applyAlertsStateToSnapshots(
  orca: OrcaWorkerApi,
  alertsState: TelemetryAlertsState
): TelemetrySnapshot | null {
  if (workerRuntime.latestSnapshot) {
    workerRuntime.latestSnapshot = toJsonSnapshot({ ...workerRuntime.latestSnapshot, alertsState })
  }
  if (!workerRuntime.cached) return null
  const previousRevision = workerRuntime.revision
  workerRuntime.revision += 1
  const candidate = toJsonSnapshot({ ...workerRuntime.cached, revision: workerRuntime.revision, alertsState })
  const stores = extractWireSnapshotAndColdStores(candidate)
  const prepared = prepareSnapshotCandidate(stores.wireSnapshot, MAX_POST_BYTES)
  if (!prepared.withinBudget) {
    workerRuntime.revision = previousRevision
    return null
  }
  const updated = toJsonSnapshot(prepared.snapshot)
  const updatedFull = toJsonSnapshot({ ...candidate, revision: workerRuntime.revision })
  workerRuntime.cached = updatedFull
  workerRuntime.cachedWire = updated
  workerRuntime.latestSnapshot = updatedFull
  rememberColdStores(stores)
  workerRuntime.lastSignature = signatureOf(updatedFull)
  try {
    orca.panels.post('snapshot', updated)
  } catch {
    // Painel indisponível: o estado já está no tracker para o próximo snapshot.
  }
  return updatedFull
}
