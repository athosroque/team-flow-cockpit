import type { OrcaWorkerApi } from 'orca/worker'
import { readActivityDetailResponse, readItemDetailsResponse } from '../data/graph-builder'
import { readItemInsights } from '../data/item-insights-reader'
import {
  getCachedAntigravityTranscriptPath,
  getCachedOpenCodeMessageId,
  openLocalOpencodeReadOnly,
  resolveAntigravityTranscriptPath
} from '../data/local-usage'
import { openBot, openWorkspace, type OpenHost } from '../data/open-actions'
import {
  readRoundDetails,
  type RoundDetailsRequest,
  type RoundDetailsResponse,
  type RoundDetailsSqliteDatabase
} from '../data/round-details-reader'
import { focusWorkerTerminal, peekWorkerTerminal } from '../data/terminal-peek'
import { readWorkerReport } from '../data/worker-report-reader'
import { applyAlertsStateToSnapshots } from './history-alerts'
import {
  bridge,
  readSettings,
  roundDetailsMemoryCache,
  transcriptIndexCache,
  workerAlertTracker,
  workerRuntime
} from './context'
import type {
  ActivityDetailRequest,
  BotStaticAssetsPayload,
  ItemDetailsRequest,
  ItemInsightsInput,
  OpenActionResult,
  OpenBotInput,
  OpenWorkspaceInput,
  TelemetrySnapshot,
  TerminalFocusInput,
  TerminalPeekInput,
  WorkerReportInput
} from '../types'

export type WorkerRefreshTrigger = (force: boolean) => Promise<TelemetrySnapshot>

function roundDetailsFailure(
  provider: 'opencode' | 'antigravity',
  sessionId: string,
  roundIndex: number,
  error: string
): RoundDetailsResponse {
  return {
    ok: false,
    provider,
    sessionId,
    roundIndex,
    tools: [],
    durationResolution: provider === 'antigravity' ? 'sec' : 'ms',
    error
  }
}

export interface RoundDetailsHandlerDeps {
  opencodeDb?: RoundDetailsSqliteDatabase | null
  openOpencodeDb?: () => Promise<{
    db: RoundDetailsSqliteDatabase | null
    close(): void
  }>
  resolveTranscriptPath?: (sessionId: string) => Promise<string | undefined>
}

export async function handleRoundDetailsRequest(
  input: unknown,
  deps: RoundDetailsHandlerDeps = {}
): Promise<RoundDetailsResponse> {
  const raw = input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {}
  const rawProvider = raw.provider
  const provider =
    rawProvider === 'antigravity' || rawProvider === 'opencode'
      ? rawProvider
      : undefined
  const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId.trim() : ''
  const roundIndex = typeof raw.roundIndex === 'number' ? raw.roundIndex : -1
  if (!provider) {
    return roundDetailsFailure('opencode', sessionId, roundIndex, 'invalid request')
  }
  try {
    let messageId = typeof raw.messageId === 'string' ? raw.messageId.trim() : ''
    if (!messageId && provider === 'opencode') {
      messageId = getCachedOpenCodeMessageId(sessionId, roundIndex) ?? ''
    }
    let transcriptPath =
      typeof raw.transcriptPath === 'string' ? raw.transcriptPath.trim() : ''
    if (!transcriptPath && provider === 'antigravity') {
      transcriptPath = getCachedAntigravityTranscriptPath(sessionId) ?? ''
      if (!transcriptPath) {
        const resolver =
          deps.resolveTranscriptPath ?? ((id: string) => resolveAntigravityTranscriptPath(id))
        transcriptPath = (await resolver(sessionId).catch(() => undefined)) ?? ''
      }
    }
    const request: RoundDetailsRequest = {
      provider,
      sessionId,
      roundIndex,
      ...(messageId ? { messageId } : {}),
      ...(transcriptPath ? { transcriptPath } : {})
    }
    if (provider === 'antigravity') {
      return readRoundDetails(request, {
        transcriptIndexCache,
        memoryCache: roundDetailsMemoryCache
      })
    }
    let db = deps.opencodeDb
    let close: (() => void) | undefined
    if (db === undefined) {
      const opener = deps.openOpencodeDb ?? (() => openLocalOpencodeReadOnly())
      const handle = await opener().catch(() => ({
        db: null,
        close: () => undefined
      }))
      db = handle.db
      close = handle.close
    }
    try {
      return readRoundDetails(request, {
        opencodeDb: db ?? null,
        memoryCache: roundDetailsMemoryCache
      })
    } finally {
      close?.()
    }
  } catch {
    return roundDetailsFailure(provider, sessionId, roundIndex, 'round details unavailable')
  }
}

function actionHost(orca: OrcaWorkerApi): OpenHost {
  return orca.host as unknown as OpenHost
}

function actionLog(orca: OrcaWorkerApi): (line: string) => void {
  return (line: string) => {
    try {
      orca.log(line)
    } catch {
      // log do host indisponível: a ação ainda devolve o fallback ao painel.
    }
  }
}

export async function handleOpenBotRequest(
  orca: OrcaWorkerApi,
  input: OpenBotInput
): Promise<OpenActionResult> {
  const host = actionHost(orca)
  const log = actionLog(orca)
  const chatId = (input?.chatId ?? '').trim()
  const botName = (input?.botName ?? '').trim()
  const hostId = (input?.hostId ?? '').trim().toLowerCase()
  const localChat = chatId && botName && (hostId === '' || hostId === 'local')
  if (localChat && typeof bridge.openBotChat === 'function') {
    const opened = await bridge.openBotChat(botName, chatId)
    if (opened.ok) return { ok: true, opened: 'bot' }
    log(`Abrir chat ${chatId} de ${botName} via CLI falhou: ${opened.error ?? 'erro'}`)
  }
  return openBot(host, input, log)
}

export async function handleOpenWorkspaceRequest(
  orca: OrcaWorkerApi,
  input: OpenWorkspaceInput
): Promise<OpenActionResult> {
  const host = actionHost(orca)
  const log = actionLog(orca)
  return openWorkspace(host, input, log)
}

export async function handleTerminalPeekRequest(orca: OrcaWorkerApi, input: TerminalPeekInput) {
  return peekWorkerTerminal(actionHost(orca), input)
}

export async function handleTerminalFocusRequest(
  orca: OrcaWorkerApi,
  input: TerminalFocusInput
) {
  return focusWorkerTerminal(actionHost(orca), input)
}

export async function handleWorkerReportRequest(input: WorkerReportInput) {
  return readWorkerReport(input)
}

export async function handleItemInsightsRequest(input: ItemInsightsInput) {
  const snapBots = workerRuntime.cached?.bots ?? []
  const bots =
    Array.isArray(input?.bots) && input.bots.length > 0
      ? input.bots
      : snapBots.map((bot) => ({
          id: bot.id,
          ...(bot.name ? { name: bot.name } : {}),
          ...(bot.folder ? { folder: bot.folder } : {}),
          ...(bot.hostId ? { hostId: bot.hostId } : {})
        }))
  const sessionBots =
    input?.sessionBots && Object.keys(input.sessionBots).length > 0
      ? input.sessionBots
      : workerRuntime.cached?.sessionBots
  return readItemInsights({
    ...input,
    ...(input?.linkedPrState ? { linkedPrState: input.linkedPrState } : {}),
    ...(input?.linkedPrChecks ? { linkedPrChecks: input.linkedPrChecks } : {}),
    ...(bots.length > 0 ? { bots } : {}),
    ...(sessionBots ? { sessionBots } : {})
  })
}

export async function handleAssetsBotsRequest(
  input: unknown,
  refresh: WorkerRefreshTrigger
): Promise<BotStaticAssetsPayload> {
  if (!workerRuntime.latestBotAssets) {
    await refresh(false).catch(() => null)
  }
  const assets: BotStaticAssetsPayload = workerRuntime.latestBotAssets ?? {
    assetsVersion: '',
    bots: {},
    sessionBots: { botIds: [], sessions: {} }
  }
  const record =
    input && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {}
  const ifNoneMatch =
    typeof record.ifNoneMatchAssetsVersion === 'string'
      ? record.ifNoneMatchAssetsVersion.trim()
      : ''
  if (ifNoneMatch && ifNoneMatch === assets.assetsVersion) {
    return { assetsVersion: assets.assetsVersion, bots: {}, notModified: true }
  }
  return assets
}

export async function handleActivityDetailRequest(input: ActivityDetailRequest) {
  return readActivityDetailResponse(input, workerRuntime.latestActivityDetails)
}

export async function handleItemDetailsRequest(input: ItemDetailsRequest) {
  return readItemDetailsResponse(input, workerRuntime.latestItemDetails)
}

export async function handleHostsListPairedRequest(orca: OrcaWorkerApi) {
  const settings = await readSettings(orca)
  bridge.configure(settings.targetEnvironment, settings.includeLocalBots, settings.cliPath ?? '')
  const servers = await bridge.listPairedServers(true).catch(() => [])
  return { servers }
}

export async function handleActivatePairedServerRequest(
  orca: OrcaWorkerApi,
  input: { selector: string },
  refresh: WorkerRefreshTrigger
): Promise<{ ok: boolean; error?: string }> {
  const selector = (input?.selector ?? '').trim()
  if (!selector || selector.toLowerCase() === 'local') {
    return { ok: false, error: 'Invalid paired server selector.' }
  }
  try {
    const settingsApi = orca.settings as unknown as {
      set?: (key: string, value: unknown) => Promise<unknown>
    }
    if (settingsApi?.set) {
      await settingsApi.set('targetEnvironment', selector)
    } else if (orca.host?.has?.('settings.set')) {
      await orca.host.call('settings.set', { key: 'targetEnvironment', value: selector })
    } else {
      return { ok: false, error: 'Settings write API is unavailable in this host.' }
    }
    await refresh(true).catch(() => undefined)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function handleAlertsSnoozeRequest(
  orca: OrcaWorkerApi,
  input: { minutes: number }
) {
  const now = Date.now()
  const minutes =
    typeof input?.minutes === 'number' && Number.isFinite(input.minutes) ? input.minutes : 0
  const state = workerAlertTracker.snooze(minutes, now)
  const settings = await readSettings(orca).catch(() => null)
  const previous = workerRuntime.cached?.alertsState ?? workerRuntime.latestSnapshot?.alertsState
  const alertsState = workerAlertTracker.getAlertsState(
    {
      notifyOnWorkerFailure: settings
        ? settings.notifyOnWorkerFailure === true
        : previous?.failureOptIn === true,
      notifyOnStaleWorker: settings
        ? settings.notifyOnStaleWorker === true
        : previous?.staleOptIn === true
    },
    now
  )
  applyAlertsStateToSnapshots(orca, alertsState)
  return state
}
