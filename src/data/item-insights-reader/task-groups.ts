import type {
  ItemInsightHandoff,
  ItemInsightTaskGroup,
  ItemInsightWorker,
  SessionTaskChecklist
} from '../../types'
import {
  normalizeTaskSessionId,
  readSessionTaskChecklistsFromDatabase
} from '../session-tasks'
import { isValidatorSessionRecord } from './telemetry'
import { isValidatorHandoffRecord } from './handoffs'
import {
  nonEmptyString,
  type DomainRecordInfo,
  type SqliteDatabase
} from './store'

export function buildInsightTaskGroups(args: {
  domainDb: SqliteDatabase | null
  itemChatId?: string
  ownerBotId?: string
  ownerBotName?: string
  handoffs: readonly ItemInsightHandoff[]
  workers: readonly ItemInsightWorker[]
  domainRecords: ReadonlyMap<string, DomainRecordInfo>
}): ItemInsightTaskGroup[] {
  const sessionIds: string[] = []
  const pushSessionId = (value: string | undefined): void => {
    const clean = nonEmptyString(value)
    if (clean) sessionIds.push(clean)
  }
  pushSessionId(args.itemChatId)
  for (const handoff of args.handoffs) {
    pushSessionId(handoff.sessionId ?? handoff.chatId)
  }
  for (const worker of args.workers) {
    pushSessionId(worker.sessionId)
  }
  for (const info of args.domainRecords.values()) {
    if (isValidatorSessionRecord(info)) pushSessionId(info.sessionId)
  }
  if (sessionIds.length === 0) return []
  const checklists = readSessionTaskChecklistsFromDatabase(args.domainDb, sessionIds)
  const checklistFor = (...values: Array<string | undefined>): SessionTaskChecklist | undefined => {
    for (const value of values) {
      if (!value) continue
      const direct = checklists[value.trim().toLowerCase()]
      if (direct) return direct
      const normalized = normalizeTaskSessionId(value)
      if (normalized && checklists[normalized]) return checklists[normalized]
    }
    return undefined
  }

  const handoffGroups: ItemInsightTaskGroup[] = []
  const workerGroups: ItemInsightTaskGroup[] = []
  const validatorGroups: ItemInsightTaskGroup[] = []
  const ownerCandidates: string[] = [args.itemChatId ?? '']
  const executionGroups: ItemInsightTaskGroup[] = []
  const seen = new Set<string>()
  const addGroup = (
    list: ItemInsightTaskGroup[],
    group: ItemInsightTaskGroup
  ): void => {
    const sessionKey = normalizeTaskSessionId(group.sessionId ?? '') ?? ''
    const key = `${group.actorKind}:${sessionKey || group.actorLabel.toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    list.push(group)
  }

  for (const handoff of args.handoffs) {
    const sessionId = handoff.sessionId ?? handoff.chatId
    const tasks = checklistFor(sessionId)
    if (!tasks) continue
    const validator = isValidatorHandoffRecord(handoff)
    const actorLabel =
      nonEmptyString(handoff.targetBotName) ??
      nonEmptyString(handoff.targetBotId) ??
      (validator ? 'Validador' : 'Handoff')
    if (validator) {
      addGroup(validatorGroups, {
        actorLabel,
        actorKind: 'validator',
        phaseLabel: 'Validação',
        ...(sessionId ? { sessionId } : {}),
        tasks
      })
    } else {
      addGroup(handoffGroups, {
        actorLabel,
        actorKind: 'handoff',
        phaseLabel: 'Coordenação',
        ...(sessionId ? { sessionId } : {}),
        tasks
      })
    }
  }

  for (const [index, worker] of args.workers.entries()) {
    const tasks = checklistFor(worker.sessionId)
    if (!tasks) continue
    const actorLabel = nonEmptyString(worker.workerLabel) ?? `W${worker.ordinal ?? index + 1}`
    const phaseLabel = nonEmptyString(worker.stageLabel)
    addGroup(workerGroups, {
      actorLabel,
      actorKind: 'worker',
      ...(phaseLabel ? { phaseLabel } : {}),
      ...(worker.sessionId ? { sessionId: worker.sessionId } : {}),
      dispatchId: worker.dispatchId,
      tasks
    })
  }

  for (const info of args.domainRecords.values()) {
    if (!isValidatorSessionRecord(info)) continue
    const already = args.handoffs.some(
      (handoff) =>
        isValidatorHandoffRecord(handoff) &&
        normalizeTaskSessionId(handoff.sessionId ?? handoff.chatId ?? '') ===
          normalizeTaskSessionId(info.sessionId)
    )
    if (already) continue
    const tasks = checklistFor(info.sessionId)
    if (!tasks) continue
    const actorLabel =
      nonEmptyString(info.botName) ?? nonEmptyString(info.botFolder) ?? 'Validador'
    addGroup(validatorGroups, {
      actorLabel,
      actorKind: 'validator',
      phaseLabel: 'Validação',
      sessionId: info.sessionId,
      tasks
    })
  }

  executionGroups.push(...handoffGroups, ...workerGroups, ...validatorGroups)

  const ownerTasks = checklistFor(...ownerCandidates)
  const ownerActorLabel =
    nonEmptyString(args.ownerBotName) ?? nonEmptyString(args.ownerBotId) ?? 'Bot principal'
  if (executionGroups.length > 0) {
    if (ownerTasks) {
      const key = `owner:${normalizeTaskSessionId(args.itemChatId ?? '') ?? ''}`
      if (!seen.has(key)) {
        executionGroups.push({
          actorLabel: ownerActorLabel,
          actorKind: 'owner',
          phaseLabel: 'Abertura',
          ...(args.itemChatId ? { sessionId: args.itemChatId } : {}),
          tasks: ownerTasks
        })
      }
    }
    return executionGroups
  }
  if (ownerTasks) {
    return [
      {
        actorLabel: ownerActorLabel,
        actorKind: 'owner',
        phaseLabel: 'Coordenação',
        ...(args.itemChatId ? { sessionId: args.itemChatId } : {}),
        tasks: ownerTasks
      }
    ]
  }
  return []
}
