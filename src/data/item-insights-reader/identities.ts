import { readdirSync, readFileSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type {
  ItemInsightBotIdentity,
  ItemInsightFlow,
  ItemInsightHandoff,
  ItemInsightsInput,
  ItemInsightPrescribedSkill,
  ItemInsightReadSkill,
  ItemInsightWorker
} from '../types'
import type { ItemInsightReaderRef } from '../../types/items-flow-insights'
import type { DelegationMessageRef, ResolvedDelegatedSession } from '../item-delegations'
import {
  extractBotFolderFromPath,
  findBotByIdentity,
  matchBotByExactToken,
  resolveHandoffTargetBot
} from '../item-flow'
import type { ItemInsightEventInput } from '../item-insights-parser'
import {
  MAX_SKILL_READS,
  isRecord,
  normalizeSessionKey,
  nonEmptyString,
  parseMaybeJson,
  queryRows,
  selectColumnsSql,
  shortenPath,
  truncateText,
  type DomainRecordInfo,
  type ItemInsightsReadOptions,
  type ItemInsightsReaderInput,
  type SqliteDatabase
} from './store'
import {
  isValidatorFolder,
  isValidatorIdentity,
  isValidatorSessionRecord
} from './telemetry'

const CLOSED_ITEM_STATUSES = new Set([
  'done',
  'completed',
  'closed',
  'canceled',
  'cancelled',
  'concluído',
  'concluido'
])

function isClosedItemStatus(value: unknown): boolean {
  const clean = nonEmptyString(value)?.toLowerCase()
  if (!clean) return false
  return CLOSED_ITEM_STATUSES.has(clean.replace(/[\s-]+/g, '_'))
}

function readPrSignals(
  input: ItemInsightsReaderInput,
  itemRow: Record<string, unknown> | undefined
): { state?: string; checks?: string } {
  const record = isRecord(input) ? (input as Record<string, unknown>) : {}
  const row = itemRow ?? {}
  const state =
    nonEmptyString(record.linkedPrState) ??
    nonEmptyString(record.prState) ??
    nonEmptyString(row.linked_pr_state) ??
    nonEmptyString(row.linkedPrState)
  const checks =
    nonEmptyString(record.linkedPrChecks) ??
    nonEmptyString(record.prChecks) ??
    nonEmptyString(row.linked_pr_checks) ??
    nonEmptyString(row.linkedPrChecks)
  return {
    ...(state ? { state } : {}),
    ...(checks ? { checks } : {})
  }
}

function eventsShowPrMerged(events: readonly ItemInsightEventInput[]): boolean {
  for (const event of events) {
    if ((event.kind ?? '').trim().toLowerCase() !== 'wait_ended') continue
    const data = parseMaybeJson(event.data)
    if (!isRecord(data)) continue
    const ending = isRecord(data.ending) ? data.ending : undefined
    const endingEvent = isRecord(ending?.event) ? ending.event : undefined
    const name = nonEmptyString(endingEvent?.event)?.toLowerCase()
    if (name === 'pr_merged' || name === 'merged') return true
  }
  return false
}
function resolveBotsRoot(options: ItemInsightsReadOptions): string {
  const explicit = nonEmptyString(options.botsRoot)
  if (explicit) return explicit
  const homedir = nonEmptyString(options.homedir) ?? os.homedir()
  return path.join(homedir, '.orca', 'bots')
}

function readLocalBotIdentities(options: ItemInsightsReadOptions): ItemInsightBotIdentity[] {
  const root = resolveBotsRoot(options)
  let entries: string[]
  try {
    entries = readdirSync(root)
  } catch {
    return []
  }
  const bots: ItemInsightBotIdentity[] = []
  for (const folder of entries) {
    try {
      const raw = readFileSync(path.join(root, folder, 'bot.json'), 'utf8')
      const parsed = JSON.parse(raw) as unknown
      if (!isRecord(parsed)) continue
      const id = nonEmptyString(parsed.id) ?? nonEmptyString(parsed.name) ?? folder
      const name = nonEmptyString(parsed.name) ?? folder
      const folderName = nonEmptyString(parsed.folder) ?? folder
      const hostId = nonEmptyString(parsed.hostId)
      if (!id) continue
      bots.push({ id, name, folder: folderName, ...(hostId ? { hostId } : {}) })
    } catch {
      continue
    }
  }
  bots.sort((a, b) => a.id.localeCompare(b.id))
  return bots
}

function sanitizeBotIdentities(
  bots: readonly ItemInsightBotIdentity[] | null | undefined
): ItemInsightBotIdentity[] {
  const result: ItemInsightBotIdentity[] = []
  for (const bot of bots ?? []) {
    if (!isRecord(bot)) continue
    const id = nonEmptyString(bot.id) ?? nonEmptyString(bot.name)
    if (!id) continue
    const name = nonEmptyString(bot.name)
    const folder = nonEmptyString(bot.folder)
    const hostId = nonEmptyString(bot.hostId)
    result.push({
      id,
      ...(name ? { name } : {}),
      ...(folder ? { folder } : {}),
      ...(hostId ? { hostId } : {})
    })
  }
  return result
}

function resolveBotIdentities(
  input: ItemInsightsInput,
  options: ItemInsightsReadOptions
): ItemInsightBotIdentity[] {
  if (options.bots !== undefined) return sanitizeBotIdentities(options.bots)
  if (input.bots !== undefined) return sanitizeBotIdentities(input.bots)
  return readLocalBotIdentities(options)
}

function normalizeSessionBotMap(
  raw: unknown
): Record<string, { botId?: string; botName?: string }> {
  const result: Record<string, { botId?: string; botName?: string }> = {}
  if (!isRecord(raw)) return result
  for (const [key, value] of Object.entries(raw)) {
    const sessionKey = normalizeSessionKey(key)
    if (!sessionKey || !isRecord(value)) continue
    const botId = nonEmptyString(value.botId)
    const botName = nonEmptyString(value.botName)
    if (!botId && !botName) continue
    result[sessionKey] = {
      ...(botId ? { botId } : {}),
      ...(botName ? { botName } : {})
    }
  }
  return result
}

const TERMINAL_WORKER_STATUSES = new Set([
  'completed',
  'succeeded',
  'success',
  'done',
  'failed',
  'error',
  'stopped',
  'cancelled',
  'canceled',
  'abandoned',
  'stop_unknown',
  'start_unknown'
])

function isWorkerInProgress(
  startedAtMs: number | undefined,
  completedAtMs: number | undefined,
  status: string | undefined
): boolean {
  if (startedAtMs === undefined || completedAtMs !== undefined) return false
  const clean = (status ?? '').trim().toLowerCase()
  if (!clean) return true
  return !TERMINAL_WORKER_STATUSES.has(clean)
}

export interface ResolvedHandoffTarget {
  targetBotId?: string
  targetBotName?: string
  targetBotFolder?: string
  targetBotHostId?: string
}

function resolveHandoffTargetIdentity(
  ctx: {
    bots: readonly ItemInsightBotIdentity[]
    sessionBots: Readonly<Record<string, { botId?: string; botName?: string }>>
    domainRecords: ReadonlyMap<string, DomainRecordInfo>
  },
  args: {
    sessionId?: string
    domain?: DomainRecordInfo
    sessionBot?: { botId?: string; botName?: string }
    message?: DelegationMessageRef
  }
): { target: ResolvedHandoffTarget; domain?: DomainRecordInfo; sessionBot?: { botId?: string; botName?: string } } {
  const sessionKey = args.sessionId ? normalizeSessionKey(args.sessionId) : undefined
  const domain = args.domain ?? (sessionKey ? ctx.domainRecords.get(sessionKey) : undefined)
  const sessionBot = args.sessionBot ?? (sessionKey ? ctx.sessionBots[sessionKey] : undefined)
  const domainFolder =
    nonEmptyString(domain?.botFolder) ?? extractBotFolderFromPath(domain?.launchDirectory)
  const targetBot =
    resolveHandoffTargetBot(ctx.bots, {
      sessionBot,
      messageToHandle: args.message?.toHandle,
      launchDirectory: domain?.launchDirectory
    }) ??
    findBotByIdentity(ctx.bots, domain?.botId, domain?.botName) ??
    (domainFolder ? matchBotByExactToken(ctx.bots, domainFolder) : undefined) ??
    (sessionBot ? findBotByIdentity(ctx.bots, sessionBot.botId, sessionBot.botName) : undefined)
  const targetBotId =
    nonEmptyString(targetBot?.id) ??
    nonEmptyString(domain?.botId) ??
    nonEmptyString(sessionBot?.botId)
  const targetBotName =
    nonEmptyString(targetBot?.name) ??
    nonEmptyString(domain?.botName) ??
    nonEmptyString(sessionBot?.botName) ??
    targetBotId
  const targetBotFolder = nonEmptyString(targetBot?.folder) ?? domainFolder
  const targetBotHostId = nonEmptyString(targetBot?.hostId)
  return {
    target: {
      ...(targetBotId ? { targetBotId } : {}),
      ...(targetBotName ? { targetBotName } : {}),
      ...(targetBotFolder ? { targetBotFolder } : {}),
      ...(targetBotHostId ? { targetBotHostId } : {})
    },
    ...(domain ? { domain } : {}),
    ...(sessionBot ? { sessionBot } : {})
  }
}

function isValidatorTargetIdentity(
  target: ResolvedHandoffTarget,
  domain: DomainRecordInfo | undefined
): boolean {
  return (
    isValidatorSessionRecord(domain) ||
    isValidatorFolder(target.targetBotFolder) ||
    isValidatorIdentity(target.targetBotName) ||
    isValidatorIdentity(target.targetBotFolder)
  )
}

function buildInsightHandoffs(ctx: {
  delegatedSessions: readonly ResolvedDelegatedSession[]
  workers: readonly ItemInsightWorker[]
  domainRecords: ReadonlyMap<string, DomainRecordInfo>
  bots: readonly ItemInsightBotIdentity[]
  sessionBots: Readonly<Record<string, { botId?: string; botName?: string }>>
  messagesById: ReadonlyMap<string, DelegationMessageRef>
  dispatchWorkspaceByLower: ReadonlyMap<string, string>
  completedAtBySession?: ReadonlyMap<string, number>
}): ItemInsightHandoff[] {
  const workerByDispatch = new Map<string, ItemInsightWorker>()
  for (const worker of ctx.workers) {
    workerByDispatch.set(worker.dispatchId.trim().toLowerCase(), worker)
  }
  const handoffs: ItemInsightHandoff[] = []
  for (const session of ctx.delegatedSessions) {
    const sessionId = normalizeSessionKey(session.sessionId) ?? nonEmptyString(session.sessionId)
    const sessionKey = sessionId?.toLowerCase()
    const message = session.messageId
      ? ctx.messagesById.get(session.messageId.trim().toLowerCase())
      : undefined
    const { target, domain } = resolveHandoffTargetIdentity(ctx, {
      sessionId,
      message
    })
    const workerDispatchIds = session.workerDispatchIds
      .map((id) => id.trim())
      .filter((id) => Boolean(id))
    const nestedWorkers = workerDispatchIds
      .map((id) => workerByDispatch.get(id.toLowerCase()))
      .filter((worker): worker is ItemInsightWorker => Boolean(worker))
    const firstNestedWorkspace = nestedWorkers.find((worker) => worker.workspaceId)?.workspaceId
    const firstDispatchWorkspace = workerDispatchIds
      .map((id) => ctx.dispatchWorkspaceByLower.get(id.toLowerCase()))
      .find((workspaceId) => Boolean(workspaceId))
    const workspaceId = domain?.workspaceId ?? firstNestedWorkspace ?? firstDispatchWorkspace
    const sourceSessionId =
      normalizeSessionKey(session.sourceSessionId) ?? nonEmptyString(session.sourceSessionId)
    const messageId = nonEmptyString(session.messageId)
    const subject = nonEmptyString(session.subject)
    const id = sessionId || messageId || `handoff-${handoffs.length + 1}`
    const role = isValidatorTargetIdentity(target, domain) ? 'validator' : 'handoff'
    const completedTimes = [
      ...nestedWorkers.map((worker) => worker.completedAtMs),
      sessionKey ? ctx.completedAtBySession?.get(sessionKey) : undefined
    ].filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    const completedAtMs = completedTimes.length > 0 ? Math.max(...completedTimes) : undefined
    const handoff: ItemInsightHandoff = {
      id,
      ...(sessionId ? { sessionId, chatId: sessionId } : {}),
      ...(messageId ? { messageId, handoffMessageId: messageId } : {}),
      ...(sourceSessionId
        ? { sourceSessionId, parentSessionId: sourceSessionId }
        : {}),
      ...(subject ? { subject } : {}),
      ...(typeof session.depth === 'number' ? { depth: session.depth } : {}),
      ...(session.createdAtMs !== undefined ? { createdAtMs: session.createdAtMs } : {}),
      ...(completedAtMs !== undefined ? { completedAtMs } : {}),
      role,
      ...(target.targetBotId ? { targetBotId: target.targetBotId, botId: target.targetBotId } : {}),
      ...(target.targetBotName ? { targetBotName: target.targetBotName } : {}),
      ...(target.targetBotFolder ? { targetBotFolder: target.targetBotFolder } : {}),
      ...(target.targetBotHostId ? { targetBotHostId: target.targetBotHostId } : {}),
      ...(workspaceId ? { workspaceId } : {}),
      ...(target.targetBotHostId ? { hostId: target.targetBotHostId } : {}),
      workerDispatchIds,
      workers: nestedWorkers
    }
    handoffs.push(handoff)
  }
  return handoffs.sort(
    (a, b) =>
      (a.createdAtMs ?? Number.POSITIVE_INFINITY) - (b.createdAtMs ?? Number.POSITIVE_INFINITY) ||
      (a.depth ?? 0) - (b.depth ?? 0) ||
      a.id.localeCompare(b.id)
  )
}

function buildSessionInsightHandoff(args: {
  sessionId: string
  messageId?: string
  sourceSessionId?: string
  subject?: string
  depth?: number
  createdAtMs?: number
  completedAtMs?: number
  workerDispatchIds?: string[]
  workers?: ItemInsightWorker[]
  workspaceId?: string
  domain?: DomainRecordInfo
  fallbackRole?: 'handoff' | 'validator'
  ctx: {
    domainRecords: ReadonlyMap<string, DomainRecordInfo>
    bots: readonly ItemInsightBotIdentity[]
    sessionBots: Readonly<Record<string, { botId?: string; botName?: string }>>
  }
}): ItemInsightHandoff {
  const sessionKey = normalizeSessionKey(args.sessionId) ?? args.sessionId
  const { target, domain } = resolveHandoffTargetIdentity(args.ctx, {
    sessionId: sessionKey,
    ...(args.domain ? { domain: args.domain } : {})
  })
  const sourceSessionId =
    normalizeSessionKey(args.sourceSessionId) ?? nonEmptyString(args.sourceSessionId)
  const role =
    isValidatorTargetIdentity(target, domain) || args.fallbackRole === 'validator'
      ? 'validator'
      : 'handoff'
  const workerDispatchIds = [...new Set((args.workerDispatchIds ?? []).map((id) => id.trim()).filter(Boolean))]
  const startedAtMs =
    typeof args.createdAtMs === 'number' && Number.isFinite(args.createdAtMs) ? args.createdAtMs : undefined
  const finishedAtMs =
    typeof args.completedAtMs === 'number' && Number.isFinite(args.completedAtMs)
      ? args.completedAtMs
      : undefined
  return {
    id: sessionKey,
    sessionId: sessionKey,
    chatId: sessionKey,
    ...(args.messageId ? { messageId: args.messageId, handoffMessageId: args.messageId } : {}),
    ...(sourceSessionId ? { sourceSessionId, parentSessionId: sourceSessionId } : {}),
    ...(args.subject ? { subject: args.subject } : {}),
    ...(typeof args.depth === 'number' ? { depth: args.depth } : {}),
    ...(startedAtMs !== undefined ? { createdAtMs: startedAtMs } : {}),
    ...(finishedAtMs !== undefined ? { completedAtMs: finishedAtMs } : {}),
    role,
    ...(target.targetBotId ? { targetBotId: target.targetBotId, botId: target.targetBotId } : {}),
    ...(target.targetBotName ? { targetBotName: target.targetBotName } : {}),
    ...(target.targetBotFolder ? { targetBotFolder: target.targetBotFolder } : {}),
    ...(target.targetBotHostId ? { targetBotHostId: target.targetBotHostId } : {}),
    ...(args.workspaceId ? { workspaceId: args.workspaceId } : {}),
    ...(target.targetBotHostId ? { hostId: target.targetBotHostId } : {}),
    workerDispatchIds,
    workers: args.workers ?? []
  }
}

function resolveSessionBotForOwner(args: {
  sessionId: string | undefined
  domainRecords: ReadonlyMap<string, DomainRecordInfo>
  bots: readonly ItemInsightBotIdentity[]
  sessionBots: Readonly<Record<string, { botId?: string; botName?: string }>>
  ownerBotId?: string
  ownerBotName?: string
}): { botId?: string; botName?: string; isDifferentFromOwner: boolean; isOwner: boolean } {
  const key = args.sessionId ? normalizeSessionKey(args.sessionId) : undefined
  if (!key) return { isDifferentFromOwner: false, isOwner: false }
  const domain = args.domainRecords.get(key)
  const sessionBot = args.sessionBots[key]
  const { target } = resolveHandoffTargetIdentity(
    { bots: args.bots, sessionBots: args.sessionBots, domainRecords: args.domainRecords },
    { sessionId: key, ...(domain ? { domain } : {}), ...(sessionBot ? { sessionBot } : {}) }
  )
  const botId = cleanToken(target.targetBotId)
  const botName = cleanToken(target.targetBotName)
  const ownerId = cleanToken(args.ownerBotId)
  const ownerName = cleanToken(args.ownerBotName)
  const sameId = Boolean(botId && ownerId && botId === ownerId)
  const sameName = Boolean(botName && ownerName && botName === ownerName)
  const isOwner = sameId || sameName
  const resolved = Boolean(botId || botName)
  return {
    ...(botId ? { botId } : {}),
    ...(botName ? { botName } : {}),
    isDifferentFromOwner: resolved && !isOwner,
    isOwner
  }
}

function cleanToken(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function buildInsightFlow(
  owner: Pick<ItemInsightFlow, 'ownerBotId' | 'ownerBotName' | 'ownerBotFolder'>,
  handoffs: readonly ItemInsightHandoff[]
): ItemInsightFlow {
  const ownerIdKey = (owner.ownerBotId ?? '').trim().toLowerCase()
  const ownerNameKey = (owner.ownerBotName ?? '').trim().toLowerCase()
  const target = [...handoffs]
    .reverse()
    .find((handoff) => {
      const targetIdKey = (handoff.targetBotId ?? '').trim().toLowerCase()
      const targetNameKey = (handoff.targetBotName ?? '').trim().toLowerCase()
      if (!targetIdKey && !targetNameKey) return false
      const sameId = Boolean(targetIdKey && ownerIdKey && targetIdKey === ownerIdKey)
      const sameName = Boolean(targetNameKey && ownerNameKey && targetNameKey === ownerNameKey)
      return !sameId && !sameName
    })
  const hasHandoff = Boolean(target)
  return {
    ...(owner.ownerBotId ? { ownerBotId: owner.ownerBotId } : {}),
    ...(owner.ownerBotName ? { ownerBotName: owner.ownerBotName } : {}),
    ...(owner.ownerBotFolder ? { ownerBotFolder: owner.ownerBotFolder } : {}),
    ...(target?.targetBotId ? { executorBotId: target.targetBotId } : {}),
    ...(target?.targetBotName ? { executorBotName: target.targetBotName } : {}),
    ...(target?.targetBotFolder ? { executorBotFolder: target.targetBotFolder } : {}),
    hasHandoff
  }
}

function parsePrNumber(ref: string): string | undefined {
  const pull = /\/pull\/(\d+)/i.exec(ref)
  if (pull) return pull[1]
  const hash = /#\s*(\d+)\s*$/.exec(ref.trim())
  if (hash) return hash[1]
  const plain = /^(\d+)$/.exec(ref.trim())
  return plain ? plain[1] : undefined
}

function taskTextFromRow(task: Record<string, unknown> | undefined): string {
  if (!task) return ''
  return [task.task_title, task.display_name, task.spec]
    .map((value) => nonEmptyString(value))
    .filter((value): value is string => Boolean(value))
    .join('\n')
}

function readTaskRows(
  orchDb: SqliteDatabase | null,
  taskIds: readonly string[]
): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>()
  if (taskIds.length === 0) return map
  const selected = selectColumnsSql(orchDb, 'tasks', [
    'id',
    'task_title',
    'display_name',
    'spec',
    'status',
    'created_at',
    'completed_at'
  ])
  if (!selected) return map
  const placeholders = taskIds.map(() => '?').join(', ')
  const rows = queryRows<Record<string, unknown>>(
    orchDb,
    `SELECT ${selected} FROM tasks WHERE id IN (${placeholders})`,
    [...taskIds]
  )
  for (const row of rows) {
    const id = nonEmptyString(row.id)
    if (id) map.set(id, row)
  }
  return map
}

function readFactsRows(
  orchDb: SqliteDatabase | null,
  dispatchIds: readonly string[]
): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>()
  if (dispatchIds.length === 0) return map
  const selected = selectColumnsSql(orchDb, 'worker_dock_facts', ['dispatch_id', 'state', 'model'])
  if (!selected) return map
  const placeholders = dispatchIds.map(() => '?').join(', ')
  const rows = queryRows<Record<string, unknown>>(
    orchDb,
    `SELECT ${selected} FROM worker_dock_facts WHERE dispatch_id IN (${placeholders})`,
    [...dispatchIds]
  )
  for (const row of rows) {
    const id = nonEmptyString(row.dispatch_id)
    if (id) map.set(id, row)
  }
  return map
}

function dedupePrescribedSkills(
  entries: readonly ItemInsightPrescribedSkill[]
): ItemInsightPrescribedSkill[] {
  const result: ItemInsightPrescribedSkill[] = []
  const seen = new Map<string, ItemInsightPrescribedSkill>()
  for (const entry of entries) {
    const name = entry.name.trim().replace(/^['"`*]+|['"`*.,;:]+$/g, '')
    if (!name) continue
    const key = `${entry.source}:${name.toLowerCase()}`
    const existing = seen.get(key)
    if (existing) {
      if (entry.path && !existing.path) existing.path = entry.path
      continue
    }
    const copy: ItemInsightPrescribedSkill = {
      name,
      ...(entry.path ? { path: entry.path } : {}),
      source: entry.source
    }
    seen.set(key, copy)
    result.push(copy)
    if (result.length >= 48) break
  }
  return result
}

function readSkillReaderKey(reader: ItemInsightReaderRef | undefined): string {
  if (!reader) return ''
  return [
    reader.kind,
    reader.label.toLowerCase(),
    reader.nodeId ?? '',
    reader.dispatchId ?? '',
    reader.sessionId ?? '',
    reader.botId ?? ''
  ].join('\u0000')
}

function dedupeReadSkills(entries: readonly ItemInsightReadSkill[]): ItemInsightReadSkill[] {
  const result: ItemInsightReadSkill[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    const key = `${entry.sessionId}\u0000${entry.readAtMs ?? ''}\u0000${entry.sourceTool}\u0000${entry.path}\u0000${readSkillReaderKey(entry.reader)}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({
      sessionId: entry.sessionId,
      ...(entry.dispatchId ? { dispatchId: entry.dispatchId } : {}),
      name: truncateText(entry.name, 64),
      path: shortenPath(entry.path),
      ...(entry.readAtMs !== undefined ? { readAtMs: entry.readAtMs } : {}),
      outputBytes: entry.outputBytes,
      truncated50k: entry.truncated50k,
      partial: entry.partial,
      sourceTool: entry.sourceTool,
      ...(entry.reader ? { reader: { ...entry.reader } } : {})
    })
    if (result.length >= MAX_SKILL_READS) break
  }
  return result
}

export {
  CLOSED_ITEM_STATUSES,
  isClosedItemStatus,
  readPrSignals,
  eventsShowPrMerged,
  resolveBotsRoot,
  readLocalBotIdentities,
  sanitizeBotIdentities,
  resolveBotIdentities,
  normalizeSessionBotMap,
  TERMINAL_WORKER_STATUSES,
  isWorkerInProgress,
  buildInsightHandoffs,
  buildSessionInsightHandoff,
  resolveSessionBotForOwner,
  buildInsightFlow,
  parsePrNumber,
  taskTextFromRow,
  readTaskRows,
  readFactsRows,
  dedupePrescribedSkills,
  dedupeReadSkills
}
