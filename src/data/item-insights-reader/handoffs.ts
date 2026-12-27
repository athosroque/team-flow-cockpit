import type {
  ItemInsightBotIdentity,
  ItemInsightHandoff,
  ItemInsightWorker
} from '../../types'
import type { DelegationMessageRef } from '../item-delegations'
import { parseUtcTimestampMs } from '../local-runtime'
import type { ValidatorSessionParticipation } from './telemetry'
import { isValidatorFolder, isValidatorIdentity, isValidatorSessionRecord } from './telemetry'
import {
  buildSessionInsightHandoff,
  resolveSessionBotForOwner
} from './identities'
import {
  finiteNumber,
  nonEmptyString,
  normalizeDispatchId,
  normalizeSessionKey,
  type DomainRecordInfo
} from './store'

export interface MentionSource {
  text: string
  createdAtMs?: number
}

function maxFinite(values: ReadonlyArray<number | undefined>): number | undefined {
  const valid = values.filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value)
  )
  return valid.length > 0 ? Math.max(...valid) : undefined
}

function minFinite(values: ReadonlyArray<number | undefined>): number | undefined {
  const valid = values.filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value)
  )
  return valid.length > 0 ? Math.min(...valid) : undefined
}

function contextDispatchedAtMs(row: Record<string, unknown>): number | undefined {
  return (
    parseUtcTimestampMs(row.dispatched_at) ??
    parseUtcTimestampMs(row.created_at) ??
    positiveTimestamp(row.dispatched_at)
  )
}

function contextCompletedAtMs(row: Record<string, unknown>): number | undefined {
  return parseUtcTimestampMs(row.completed_at) ?? positiveTimestamp(row.completed_at)
}

function positiveTimestamp(value: unknown): number | undefined {
  const n = finiteNumber(value)
  return n !== undefined && n > 0 ? n : undefined
}

export function collectSessionCompletedAtMap(args: {
  messagesById: ReadonlyMap<string, DelegationMessageRef>
  contexts: readonly Record<string, unknown>[]
  validators?: readonly ValidatorSessionParticipation[]
}): Map<string, number> {
  const map = new Map<string, number>()
  const add = (sessionId: string | undefined, atMs: number | undefined): void => {
    if (!sessionId || atMs === undefined || !Number.isFinite(atMs)) return
    const key = normalizeSessionKey(sessionId)
    if (!key) return
    const current = map.get(key)
    if (current === undefined || atMs > current) map.set(key, atMs)
  }
  for (const message of args.messagesById.values()) {
    const atMs = message.createdAtMs
    for (const handle of [message.fromHandle, message.toHandle]) {
      add(handle, atMs)
    }
  }
  for (const row of args.contexts) {
    const finishedAt = contextCompletedAtMs(row)
    if (finishedAt === undefined) continue
    for (const session of [row.creator_orca_session_id, row.assignee_orca_session_id]) {
      add(nonEmptyString(session), finishedAt)
    }
  }
  for (const validator of args.validators ?? []) {
    add(validator.sessionId, validator.endMs)
  }
  return map
}

export function resolveInsightParticipants(args: {
  ownerBotId?: string
  ownerBotName?: string
  ownerBotFolder?: string
  ownerBotHostId?: string
  handoffs: readonly ItemInsightHandoff[]
}): ItemInsightBotIdentity[] {
  const result: ItemInsightBotIdentity[] = []
  const seenIds = new Set<string>()
  const seenNames = new Set<string>()
  const seenFolders = new Set<string>()
  const add = (identity: ItemInsightBotIdentity): void => {
    const id = nonEmptyString(identity.id)
    const name = nonEmptyString(identity.name)
    const folder = nonEmptyString(identity.folder)
    const hostId = nonEmptyString(identity.hostId)
    if (!id && !name) return
    const idKey = id?.toLowerCase()
    const nameKey = name?.toLowerCase()
    const folderKey = folder?.toLowerCase()
    if (
      (idKey && seenIds.has(idKey)) ||
      (nameKey && seenNames.has(nameKey)) ||
      (folderKey && seenFolders.has(folderKey))
    ) {
      return
    }
    if (idKey) seenIds.add(idKey)
    if (nameKey) seenNames.add(nameKey)
    if (folderKey) seenFolders.add(folderKey)
    result.push({
      id: id ?? name!,
      ...(name ? { name } : {}),
      ...(folder ? { folder } : {}),
      ...(hostId ? { hostId } : {})
    })
  }
  add({
    id: nonEmptyString(args.ownerBotId) ?? nonEmptyString(args.ownerBotName) ?? '',
    ...(args.ownerBotName ? { name: args.ownerBotName } : {}),
    ...(args.ownerBotFolder ? { folder: args.ownerBotFolder } : {}),
    ...(args.ownerBotHostId ? { hostId: args.ownerBotHostId } : {})
  })
  for (const handoff of args.handoffs) {
    add({
      id:
        nonEmptyString(handoff.targetBotId) ??
        nonEmptyString(handoff.botId) ??
        nonEmptyString(handoff.targetBotName) ??
        nonEmptyString(handoff.targetBotFolder) ??
        '',
      ...(handoff.targetBotName ? { name: handoff.targetBotName } : {}),
      ...(handoff.targetBotFolder ? { folder: handoff.targetBotFolder } : {}),
      ...(handoff.targetBotHostId ? { hostId: handoff.targetBotHostId } : {})
    })
  }
  return result
}

function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function identityVariants(tokens: readonly string[]): string[] {
  const variants: string[] = []
  for (const raw of tokens) {
    const folded = foldText(raw).trim()
    if (folded.length < 3) continue
    if (!variants.includes(folded)) variants.push(folded)
    const spaced = folded.replace(/[-_]+/g, ' ').trim()
    if (spaced !== folded && spaced.length >= 3 && !variants.includes(spaced)) variants.push(spaced)
  }
  return variants
}

function mentionsIdentity(text: string, variants: readonly string[]): boolean {
  if (!text.trim() || variants.length === 0) return false
  const folded = foldText(text)
  for (const variant of variants) {
    const words = variant.split(/\s+/).filter(Boolean)
    if (words.length === 0) continue
    const pattern = new RegExp(
      `(?:^|[^a-z0-9_-])${words.map((word) => escapeRegExp(word)).join('[\\s_-]+')}(?=$|[^a-z0-9_-])`,
      'i'
    )
    if (pattern.test(folded)) return true
  }
  return false
}

function isValidatorBotIdentity(bot: ItemInsightBotIdentity): boolean {
  return (
    isValidatorIdentity(bot.name) ||
    isValidatorIdentity(bot.folder) ||
    isValidatorIdentity(bot.id) ||
    isValidatorFolder(bot.folder)
  )
}

export function augmentInsightHandoffs(args: {
  handoffs: readonly ItemInsightHandoff[]
  validators: readonly ValidatorSessionParticipation[]
  contexts: readonly Record<string, unknown>[]
  workers: readonly ItemInsightWorker[]
  messagesById: ReadonlyMap<string, DelegationMessageRef>
  domainRecords: ReadonlyMap<string, DomainRecordInfo>
  bots: readonly ItemInsightBotIdentity[]
  sessionBots: Readonly<Record<string, { botId?: string; botName?: string }>>
  ownerBotId?: string
  ownerBotName?: string
  ownerRootSessions: readonly string[]
  dispatchWorkspaceByLower: ReadonlyMap<string, string>
  closedAtMs?: number
  windowEndMs: number
  mentions: readonly MentionSource[]
}): ItemInsightHandoff[] {
  const result: ItemInsightHandoff[] = args.handoffs.map((handoff) => ({
    ...handoff,
    role: handoff.role ?? 'handoff',
    workerDispatchIds: [...(handoff.workerDispatchIds ?? [])],
    workers: [...(handoff.workers ?? [])]
  }))
  const bySession = new Map<string, ItemInsightHandoff>()
  const register = (handoff: ItemInsightHandoff): void => {
    for (const key of [handoff.sessionId, handoff.chatId]) {
      const normalized = normalizeSessionKey(key)
      if (normalized && !bySession.has(normalized)) bySession.set(normalized, handoff)
    }
  }
  for (const handoff of result) register(handoff)

  const messageActivity = new Map<
    string,
    { minMs?: number; maxMs?: number; messageId?: string; subject?: string; sourceSessionId?: string }
  >()
  for (const message of args.messagesById.values()) {
    const fromKey = normalizeSessionKey(message.fromHandle)
    const toKey = normalizeSessionKey(message.toHandle)
    const atMs =
      typeof message.createdAtMs === 'number' && Number.isFinite(message.createdAtMs)
        ? message.createdAtMs
        : undefined
    for (const [key, peerKey] of [
      [fromKey, toKey],
      [toKey, fromKey]
    ] as Array<[string | undefined, string | undefined]>) {
      if (!key) continue
      const entry = messageActivity.get(key) ?? {}
      if (atMs !== undefined) {
        if (entry.minMs === undefined || atMs < entry.minMs) {
          entry.minMs = atMs
          entry.messageId = message.id
          if (message.subject) entry.subject = message.subject
          if (peerKey && peerKey !== key) entry.sourceSessionId = peerKey
        }
        if (entry.maxMs === undefined || atMs > entry.maxMs) entry.maxMs = atMs
      } else if (!entry.messageId) {
        entry.messageId = message.id
        if (message.subject) entry.subject = message.subject
        if (peerKey && peerKey !== key) entry.sourceSessionId = peerKey
      }
      messageActivity.set(key, entry)
    }
  }

  const ownerRootKeys = new Set(
    args.ownerRootSessions.map((session) => normalizeSessionKey(session)).filter(Boolean) as string[]
  )
  const contextsByCreator = new Map<string, Array<{ id: string; row: Record<string, unknown> }>>()
  for (const row of args.contexts) {
    const creator = normalizeSessionKey(row.creator_orca_session_id)
    const id = normalizeDispatchId(row.id)
    if (!creator || !id) continue
    const list = contextsByCreator.get(creator) ?? []
    if (!list.some((entry) => entry.id.toLowerCase() === id.toLowerCase())) {
      list.push({ id, row })
    }
    contextsByCreator.set(creator, list)
  }
  const workersByDispatch = new Map<string, ItemInsightWorker>()
  for (const worker of args.workers) {
    workersByDispatch.set(worker.dispatchId.trim().toLowerCase(), worker)
  }

  for (const [creator, entries] of contextsByCreator) {
    if (ownerRootKeys.has(creator) || bySession.has(creator)) continue
    const ownerCheck = resolveSessionBotForOwner({
      sessionId: creator,
      domainRecords: args.domainRecords,
      bots: args.bots,
      sessionBots: args.sessionBots,
      ...(args.ownerBotId ? { ownerBotId: args.ownerBotId } : {}),
      ...(args.ownerBotName ? { ownerBotName: args.ownerBotName } : {})
    })
    if (!ownerCheck.isDifferentFromOwner) continue
    const dispatchIds = entries
      .slice()
      .sort((a, b) => (contextDispatchedAtMs(a.row) ?? Infinity) - (contextDispatchedAtMs(b.row) ?? Infinity))
      .map((entry) => entry.id)
    const nestedWorkers = dispatchIds
      .map((id) => workersByDispatch.get(id.toLowerCase()))
      .filter((worker): worker is ItemInsightWorker => Boolean(worker))
    const activity = messageActivity.get(creator)
    const startedAtMs = minFinite([
      ...entries.map((entry) => contextDispatchedAtMs(entry.row)),
      activity?.minMs
    ])
    const completedAtMs = maxFinite([
      ...entries.map((entry) => contextCompletedAtMs(entry.row)),
      ...nestedWorkers.map((worker) => worker.completedAtMs),
      activity?.maxMs
    ])
    const sourceKey = normalizeSessionKey(activity?.sourceSessionId)
    const sourceHandoff = sourceKey ? bySession.get(sourceKey) : undefined
    const workspaceId = dispatchIds
      .map((id) => args.dispatchWorkspaceByLower.get(id.toLowerCase()))
      .find((value): value is string => Boolean(value))
    const handoff = buildSessionInsightHandoff({
      sessionId: creator,
      ...(activity?.messageId ? { messageId: activity.messageId } : {}),
      ...(sourceHandoff ? { sourceSessionId: activity?.sourceSessionId ?? sourceHandoff.sessionId } : {}),
      ...(activity?.subject ? { subject: activity.subject } : {}),
      depth: sourceHandoff ? Math.min(MAX_GUARD_DEPTH, (sourceHandoff.depth ?? 1) + 1) : 1,
      ...(startedAtMs !== undefined ? { createdAtMs: startedAtMs } : {}),
      ...(completedAtMs !== undefined ? { completedAtMs } : {}),
      workerDispatchIds: dispatchIds,
      workers: nestedWorkers,
      ...(workspaceId ? { workspaceId } : {}),
      ctx: {
        domainRecords: args.domainRecords,
        bots: args.bots,
        sessionBots: args.sessionBots
      }
    })
    result.push(handoff)
    register(handoff)
  }

  for (const validator of args.validators) {
    const key = normalizeSessionKey(validator.sessionId)
    if (!key) continue
    const existing = bySession.get(key)
    const activity = messageActivity.get(key)
    if (existing) {
      existing.role = 'validator'
      const completedAtMs = maxFinite([
        existing.completedAtMs,
        validator.endMs,
        activity?.maxMs
      ])
      if (completedAtMs !== undefined) existing.completedAtMs = completedAtMs
      if (existing.createdAtMs === undefined && validator.startMs !== undefined) {
        existing.createdAtMs = validator.startMs
      }
      if (!existing.subject && validator.subject) existing.subject = validator.subject
      if (!existing.messageId && validator.messageId) {
        existing.messageId = validator.messageId
        existing.handoffMessageId = validator.messageId
      }
      if (!existing.sourceSessionId && validator.sourceSessionId) {
        const source = normalizeSessionKey(validator.sourceSessionId) ?? validator.sourceSessionId
        existing.sourceSessionId = source
        existing.parentSessionId = source
      }
      continue
    }
    const startedAtMs = minFinite([validator.startMs, activity?.minMs])
    const completedAtMs = maxFinite([validator.endMs, activity?.maxMs])
    if (startedAtMs === undefined && completedAtMs === undefined) continue
    const sourceKey = normalizeSessionKey(validator.sourceSessionId ?? activity?.sourceSessionId)
    const sourceHandoff = sourceKey ? bySession.get(sourceKey) : undefined
    const sourceSessionId = validator.sourceSessionId ?? activity?.sourceSessionId
    const dispatchIds = (contextsByCreator.get(key) ?? []).map((entry) => entry.id)
    const nestedWorkers = dispatchIds
      .map((id) => workersByDispatch.get(id.toLowerCase()))
      .filter((worker): worker is ItemInsightWorker => Boolean(worker))
    const workspaceId = dispatchIds
      .map((id) => args.dispatchWorkspaceByLower.get(id.toLowerCase()))
      .find((value): value is string => Boolean(value))
    const handoff = buildSessionInsightHandoff({
      sessionId: validator.sessionId,
      ...(validator.messageId ?? activity?.messageId
        ? { messageId: validator.messageId ?? activity?.messageId }
        : {}),
      ...(sourceSessionId ? { sourceSessionId } : {}),
      ...(validator.subject ?? activity?.subject
        ? { subject: validator.subject ?? activity?.subject }
        : {}),
      depth: sourceHandoff ? Math.min(MAX_GUARD_DEPTH, (sourceHandoff.depth ?? 1) + 1) : 1,
      ...(startedAtMs !== undefined ? { createdAtMs: startedAtMs } : {}),
      ...(completedAtMs !== undefined ? { completedAtMs } : {}),
      workerDispatchIds: dispatchIds,
      workers: nestedWorkers,
      ...(workspaceId ? { workspaceId } : {}),
      ...(validator.domain ? { domain: validator.domain } : {}),
      fallbackRole: 'validator',
      ctx: {
        domainRecords: args.domainRecords,
        bots: args.bots,
        sessionBots: args.sessionBots
      }
    })
    result.push(handoff)
    register(handoff)
  }

  const represented = new Set<string>()
  const addRepresented = (...values: Array<string | undefined>): void => {
    for (const value of values) {
      const clean = nonEmptyString(value)?.toLowerCase()
      if (clean) represented.add(clean)
    }
  }
  addRepresented(args.ownerBotId, args.ownerBotName)
  for (const handoff of result) {
    addRepresented(
      handoff.targetBotId,
      handoff.botId,
      handoff.targetBotName,
      handoff.targetBotFolder
    )
  }
  for (const bot of args.bots) {
    if (!bot) continue
    const variants = identityVariants([bot.name ?? '', bot.folder ?? '', bot.id])
    if (variants.length === 0) continue
    const botValues = [bot.id, bot.name, bot.folder].map((value) => value?.trim().toLowerCase()).filter(Boolean)
    if (botValues.some((value) => represented.has(value))) continue
    let matchedAtMs: number | undefined
    for (const mention of args.mentions) {
      if (!mentionsIdentity(mention.text, variants)) continue
      if (
        mention.createdAtMs !== undefined &&
        Number.isFinite(mention.createdAtMs) &&
        (matchedAtMs === undefined || mention.createdAtMs < matchedAtMs)
      ) {
        matchedAtMs = mention.createdAtMs
      } else if (matchedAtMs === undefined) {
        matchedAtMs = args.closedAtMs ?? args.windowEndMs
      }
    }
    if (matchedAtMs === undefined) continue
    const role = isValidatorBotIdentity(bot) ? 'validator' : 'handoff'
    const completedAtMs = maxFinite([args.closedAtMs, matchedAtMs]) ?? matchedAtMs
    const id = `bot:${bot.id || bot.name || bot.folder}`
    const targetBotId = nonEmptyString(bot.id)
    const targetBotName = nonEmptyString(bot.name) ?? targetBotId
    const targetBotFolder = nonEmptyString(bot.folder)
    const targetBotHostId = nonEmptyString(bot.hostId)
    result.push({
      id,
      role,
      ...(targetBotId ? { targetBotId, botId: targetBotId } : {}),
      ...(targetBotName ? { targetBotName } : {}),
      ...(targetBotFolder ? { targetBotFolder } : {}),
      ...(targetBotHostId ? { targetBotHostId, hostId: targetBotHostId } : {}),
      createdAtMs: matchedAtMs,
      completedAtMs,
      workerDispatchIds: [],
      workers: []
    })
    for (const value of botValues) represented.add(value)
  }

  return result.sort(
    (a, b) =>
      (a.createdAtMs ?? Number.POSITIVE_INFINITY) - (b.createdAtMs ?? Number.POSITIVE_INFINITY) ||
      (a.depth ?? 0) - (b.depth ?? 0) ||
      a.id.localeCompare(b.id)
  )
}

const MAX_GUARD_DEPTH = 3

export function isValidatorHandoffRecord(handoff: ItemInsightHandoff): boolean {
  return (
    handoff.role === 'validator' ||
    isValidatorIdentity(handoff.targetBotName) ||
    isValidatorFolder(handoff.targetBotFolder) ||
    isValidatorIdentity(handoff.targetBotFolder)
  )
}

export function isValidatorDomainRecord(domain: DomainRecordInfo | undefined): boolean {
  return isValidatorSessionRecord(domain)
}
