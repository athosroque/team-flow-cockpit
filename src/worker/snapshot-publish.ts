import type { OrcaWorkerApi } from 'orca/worker'
import {
  compactSnapshotToByteBudget,
  extractWireSnapshotAndColdStores,
  itemCompositeKey,
  MAX_SNAPSHOT_BYTES,
  utf8ByteLength
} from '../data/graph-builder'
import { toJsonSnapshot } from '../data/json-snapshot'
import { readSettings, rememberPendingWarning, workerRuntime } from './context'
import type {
  BotStaticAssetsPayload,
  ItemDetailsPayload,
  SnapshotDegradation,
  TelemetrySnapshot
} from '../types'

export const MAX_POST_BYTES = MAX_SNAPSHOT_BYTES

export function degradationWarningLines(degradation: SnapshotDegradation | undefined): string[] {
  if (!degradation?.degraded || degradation.sources.length === 0) return []
  const degraded = degradation.sources.filter((source) => source.state === 'degraded')
  const expired = degradation.sources.filter((source) => source.state === 'expired')
  const lines: string[] = []
  if (degraded.length > 0) {
    const sample = degraded
      .slice(0, 3)
      .map((source) => `${source.key} (${Math.round(source.ageMs / 1000)}s)`)
      .join(', ')
    const suffix = degraded.length > 3 ? ` +${degraded.length - 3}` : ''
    lines.push(
      `Dados em cache degradados: ${degraded.length} fonte(s) — ${sample}${suffix}`
    )
  }
  if (expired.length > 0) {
    const sample = expired
      .slice(0, 3)
      .map((source) => `${source.key} (${Math.round(source.ageMs / 1000)}s > ${Math.round(source.maxAgeMs / 1000)}s)`)
      .join(', ')
    const suffix = expired.length > 3 ? ` +${expired.length - 3}` : ''
    lines.push(`Fontes expiradas pela idade máxima: ${expired.length} — ${sample}${suffix}`)
  }
  return lines
}

/**
 * Remove apenas os contadores temporais `(Ns)` / `(Ns > Ms)` dos warnings de degradação
 * para o cálculo da assinatura; o texto enviado ao painel permanece intacto.
 */
function normalizeDegradationWarningForSignature(warning: string): string {
  return warning
    .replace(/\(\d+s\s*>\s*(\d+s)\)/g, '(tempo > $1)')
    .replace(/\(\d+s\)/g, '(tempo)')
}

/**
 * Assinatura estrutural: ignora relógio, revisão e `systemMetrics.atMs` (voláteis).
 * Também normaliza `degradation.ageMs` e os contadores `(Ns)` dos warnings gerados por
 * `degradationWarningLines`, para uma fonte degradada não provocar wipe de DOM a cada ciclo.
 */
export function signatureOf(snapshot: TelemetrySnapshot): string {
  const {
    revision: _revision,
    generatedAtMs: _generatedAtMs,
    systemMetrics: metrics,
    degradation,
    warnings,
    alertsState,
    ...rest
  } = snapshot
  const stableMetrics = metrics
    ? (() => {
        const { atMs: _atMs, ...metricsRest } = metrics
        return metricsRest
      })()
    : undefined
  const stableDegradation = degradation
    ? {
        degraded: degradation.degraded,
        sources: degradation.sources.map((source) => ({
          key: source.key,
          state: source.state,
          maxAgeMs: source.maxAgeMs,
          ttlMs: source.ttlMs
        }))
      }
    : undefined
  const stableWarnings = warnings?.map(normalizeDegradationWarningForSignature)
  const stableAlertsState = alertsState
    ? {
        failureOptIn: alertsState.failureOptIn === true,
        staleOptIn: alertsState.staleOptIn === true,
        snoozedUntilMs:
          typeof alertsState.snoozedUntilMs === 'number' &&
          Number.isFinite(alertsState.snoozedUntilMs)
            ? alertsState.snoozedUntilMs
            : null
      }
    : undefined
  return JSON.stringify({
    ...rest,
    ...(stableWarnings !== undefined ? { warnings: stableWarnings } : {}),
    ...(stableDegradation ? { degradation: stableDegradation } : {}),
    ...(stableAlertsState !== undefined ? { alertsState: stableAlertsState } : {}),
    ...(stableMetrics ? { systemMetrics: stableMetrics } : {})
  })
}

function botNameFromItemsSourceKey(key: string): string | null {
  const rest = key.slice('items:'.length)
  if (rest.startsWith('local:')) return rest.slice('local:'.length).trim() || null
  if (!rest.startsWith('remote:')) return null
  const tail = rest.slice('remote:'.length)
  if (tail.startsWith('env:')) {
    const envBody = tail.slice('env:'.length)
    const separator = envBody.indexOf(':')
    return separator >= 0 ? envBody.slice(separator + 1).trim() || null : null
  }
  return tail.trim() || null
}

function needsYouKeyOwner(key: string): string {
  const numberSeparator = key.lastIndexOf(':')
  if (numberSeparator <= 0) return ''
  const withoutNumber = key.slice(0, numberSeparator)
  const ownerSeparator = withoutNumber.lastIndexOf(':')
  return (ownerSeparator >= 0 ? withoutNumber.slice(ownerSeparator + 1) : withoutNumber)
    .trim()
    .toLowerCase()
}

function degradedItemsOwners(snapshot: TelemetrySnapshot): {
  allOwners: boolean
  owners: Set<string>
} {
  const owners = new Set<string>()
  const itemSources = (snapshot.degradation?.sources ?? []).filter(
    (source) =>
      source.key.startsWith('items:') &&
      (source.state === 'degraded' || source.state === 'expired')
  )
  if (itemSources.length === 0) return { allOwners: false, owners }
  let allOwners = false
  for (const source of itemSources) {
    const botName = botNameFromItemsSourceKey(source.key)
    const needle = (botName ?? '').trim().toLowerCase()
    let matched = false
    if (needle) {
      for (const bot of snapshot.bots) {
        const id = (bot.id ?? '').trim().toLowerCase()
        const name = (bot.name ?? '').trim().toLowerCase()
        if (id === needle || name === needle) {
          if (id) owners.add(id)
          if (name) owners.add(name)
          matched = true
        }
      }
    }
    if (!matched) allOwners = true
  }
  return { allOwners, owners }
}

export function rememberColdStores(stores: {
  botAssets: BotStaticAssetsPayload
  activityDetailsById: Map<string, string>
  itemDetailsByUid: Map<string, ItemDetailsPayload>
}): void {
  workerRuntime.latestBotAssets = stores.botAssets
  workerRuntime.latestActivityDetails = stores.activityDetailsById
  workerRuntime.latestItemDetails = stores.itemDetailsByUid
}

export function currentWireSnapshot(fallback?: TelemetrySnapshot | null): TelemetrySnapshot {
  return toJsonSnapshot(workerRuntime.cachedWire ?? workerRuntime.cached ?? fallback ?? fallbackSnapshot())
}

export interface PreparedSnapshotPush {
  snapshot: TelemetrySnapshot
  /** Tamanho UTF-8 do JSON serializado. */
  bytes: number
  withinBudget: boolean
  compacted: boolean
}

/** Aplica budget progressivo de textos longos até caber em `maxBytes` (256 KB). */
export function prepareSnapshotCandidate(
  snapshot: TelemetrySnapshot,
  maxBytes = MAX_POST_BYTES
): PreparedSnapshotPush {
  const base = toJsonSnapshot(snapshot)
  const rawBytes = utf8ByteLength(JSON.stringify(base))
  const budget = compactSnapshotToByteBudget(base, maxBytes)
  if (!budget.withinBudget) {
    return {
      snapshot: budget.snapshot,
      bytes: budget.bytes,
      withinBudget: false,
      compacted: budget.compacted
    }
  }
  if (!budget.compacted || rawBytes <= maxBytes) {
    return {
      snapshot: budget.snapshot,
      bytes: budget.bytes,
      withinBudget: true,
      compacted: budget.compacted
    }
  }
  const warning = `Snapshot compactado para caber no limite de ${maxBytes} bytes; textos longos truncados`
  const withWarning = toJsonSnapshot({
    ...budget.snapshot,
    warnings: [...(budget.snapshot.warnings ?? []), warning]
  })
  const recheck = compactSnapshotToByteBudget(withWarning, maxBytes)
  return {
    snapshot: recheck.snapshot,
    bytes: recheck.bytes,
    withinBudget: recheck.withinBudget,
    compacted: true
  }
}


export async function publishSnapshot(
  orca: OrcaWorkerApi,
  snapshot: TelemetrySnapshot
): Promise<TelemetrySnapshot> {
  const startGeneration = workerRuntime.generation
  const clean = toJsonSnapshot(snapshot)
  if (workerRuntime.pendingWarnings.length > 0) {
    clean.warnings = [...(clean.warnings ?? []), ...workerRuntime.pendingWarnings]
  }
  const cleanSignature = signatureOf(clean)
  if (cleanSignature === workerRuntime.lastSignature && workerRuntime.pendingWarnings.length === 0) {
    return toJsonSnapshot(workerRuntime.cached ?? clean)
  }
  const nextRevision = workerRuntime.revision + 1
  const base = toJsonSnapshot({ ...clean, revision: nextRevision })
  const overflowWarning = (reportedBytes: number): string =>
    `Snapshot excede o limite de ${MAX_POST_BYTES} bytes UTF-8 mesmo após compactação (${reportedBytes} bytes); atualização em tempo real adiada`
  const reportOverflow = async (
    reportedBytes: number,
    overflowSnapshot: TelemetrySnapshot
  ): Promise<TelemetrySnapshot> => {
    const warning = overflowWarning(reportedBytes)
    rememberPendingWarning(warning)
    const warned = toJsonSnapshot({
      ...overflowSnapshot,
      warnings: [...(overflowSnapshot.warnings ?? []), warning]
    })
    try {
      orca.log(warning)
    } catch {
      // log do host indisponível: o aviso segue em warnings/pendingWarnings.
    }
    await orca.host
      .call('statusBar.update', {
        id: 'human-gates',
        text: 'Pendências: — · Ativos: —',
        tone: 'warning',
        tooltip: warning
      })
      .catch(() => undefined)
    if (!workerRuntime.cached) return warned
    return toJsonSnapshot({
      ...workerRuntime.cached,
      warnings: [...(workerRuntime.cached.warnings ?? []), ...warned.warnings.slice(-1)]
    })
  }

  const stores = extractWireSnapshotAndColdStores(base)
  const prepared = prepareSnapshotCandidate(stores.wireSnapshot, MAX_POST_BYTES)
  if (!prepared.withinBudget) {
    return reportOverflow(prepared.bytes, prepared.snapshot)
  }

  let candidateWire = toJsonSnapshot(prepared.snapshot)
  let bytes = utf8ByteLength(JSON.stringify(candidateWire))
  if (bytes > MAX_POST_BYTES) {
    const recheck = prepareSnapshotCandidate(candidateWire, MAX_POST_BYTES)
    if (!recheck.withinBudget) {
      return reportOverflow(recheck.bytes, recheck.snapshot)
    }
    candidateWire = toJsonSnapshot(recheck.snapshot)
    bytes = recheck.bytes
  }
  if (bytes > MAX_POST_BYTES) {
    return toJsonSnapshot(workerRuntime.cached ?? candidateWire)
  }
  const signature = signatureOf(base)
  if (signature === workerRuntime.lastSignature) {
    workerRuntime.pendingWarnings = []
    return toJsonSnapshot(workerRuntime.cached ?? candidateWire)
  }
  if (workerRuntime.generation !== startGeneration) {
    return toJsonSnapshot(workerRuntime.cached ?? candidateWire)
  }
  workerRuntime.lastSignature = signature
  workerRuntime.revision = nextRevision
  candidateWire.revision = workerRuntime.revision
  const published = toJsonSnapshot(candidateWire)
  const publishedFull = toJsonSnapshot({ ...base, revision: workerRuntime.revision })
  workerRuntime.cached = publishedFull
  workerRuntime.cachedWire = published
  workerRuntime.latestSnapshot = publishedFull
  rememberColdStores(stores)
  workerRuntime.pendingWarnings = []

  orca.panels.post('snapshot', published)
  const cachedSnapshot = publishedFull
  const needsYou = cachedSnapshot.items.filter((item) => item.status === 'needs-you')
  workerRuntime.lastActiveWorkers = cachedSnapshot.bots.reduce(
    (total, bot) => total + bot.activeWorkers.filter((worker) => worker.state === 'working').length,
    0
  )
  const tone = needsYou.length > 0 ? 'warning' : workerRuntime.lastActiveWorkers > 0 ? 'accent' : 'neutral'
  const text = `Pendências: ${needsYou.length} · Ativos: ${workerRuntime.lastActiveWorkers}`
  const tooltip =
    needsYou.length > 0
      ? `${needsYou.length} pendência(s) humana(s) · ${workerRuntime.lastActiveWorkers} worker(s) ativo(s)`
      : 'Team Flow Cockpit — clique para atualizar'
  await orca.host
    .call('statusBar.update', { id: 'human-gates', text, tone, tooltip })
    .catch(() => undefined)

  const settings = await readSettings(orca)
  const needsYouKeys = new Map(
    needsYou.map((item) => [itemCompositeKey(item, cachedSnapshot.bots), item])
  )
  const knownNeedsYou = workerRuntime.previousNeedsYou
  if (knownNeedsYou === null) {
    workerRuntime.previousNeedsYou = new Set(needsYouKeys.keys())
  } else {
    if (settings.notifyOnNeedsYou) {
      const fresh = [...needsYouKeys.entries()]
        .filter(([key]) => !knownNeedsYou.has(key))
        .map(([, item]) => item)
      for (const item of fresh) {
        await orca.host
          .call('notifications.show', {
            title: `Pendência humana: #${item.number}`,
            body: `${item.ownerBotName} · ${item.title}`
          })
          .catch(() => undefined)
      }
    }
    // Atualiza sempre (mesmo com notificações desligadas) para não gerar rajada ao religar.
    // Com fonte `items:*` degradada/expirada no ciclo, retém as chaves antigas dos bots
    // afetados (ou união conservadora quando o dono não é identificável) para não
    // renotificar o mesmo item quando a rede/CLI voltar.
    const retained = new Set(needsYouKeys.keys())
    const itemsScope = degradedItemsOwners(cachedSnapshot)
    if (itemsScope.allOwners) {
      for (const key of knownNeedsYou) retained.add(key)
    } else if (itemsScope.owners.size > 0) {
      for (const key of knownNeedsYou) {
        if (itemsScope.owners.has(needsYouKeyOwner(key))) retained.add(key)
      }
    }
    workerRuntime.previousNeedsYou = retained
  }
  return cachedSnapshot
}


export function fallbackSnapshot(): TelemetrySnapshot {
  return {
    generatedAtMs: Date.now(),
    revision: 0,
    bots: [],
    sessionBots: {},
    items: [],
    edges: [],
    summary: {
      needsYou: 0,
      inProgress: 0,
      waiting: 0,
      activeWorkersLocal: 0,
      activeWorkersSsh: 0
    },
    warnings: []
  }
}
