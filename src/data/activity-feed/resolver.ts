import type { ActivityFeedEvent } from '../../types'
import { parseUtcTimestampMs } from '../local-runtime'
import {
  MAX_WORKER_SPEC_EXCERPT,
  MAX_WORKER_SHORT_NAME,
  finiteNumber,
  formatActivityDetail,
  isRecord,
  nonEmptyString,
  parseJsonRecord,
  truncateFeedText,
  unknownHandleLabel,
  validMs,
  workerStateValue,
  type ActivityFeedContextRow,
  type ActivityFeedItemEventRow,
  type ActivityFeedItemLinkRow,
  type ActivityFeedItemRow,
  type ActivityFeedRawData,
  type ActivityFeedWorkerMeta,
  type ActivityFeedWorkerStateRow
} from './outcomes'

interface BotIdentity {
  label?: string
  botId?: string
  chatId?: string
  folder?: string
  hostId?: string
}

interface ParsedTaskInfo {
  id: string
  title?: string
  displayName?: string
  spec?: string
  status?: string
}

interface ParsedDispatch {
  dispatchId: string
  taskId?: string
  assigneeHandle?: string
  assigneeSessionId?: string
  creatorSessionId?: string
  creatorHandle?: string
  originRef?: string
  itemUid?: string
  dispatchedAtMs?: number
  completedAtMs?: number
  status?: string
  progressNote?: string
  briefContext?: string
  lastFailure?: string
  terminationReason?: string
  taskTitle?: string
  taskSpec?: string
  taskStatus?: string
  workerState?: string
  workerStage?: string
  workerLastError?: string
  worktreeId?: string
  worktreeName?: string
  worktreeBranch?: string
  worktreeIdentityKey?: string
  hostId?: string
  metaLabel?: string
  ordinal?: number
  label: string
  item?: ParsedItemInfo
  ownerBot?: BotIdentity
  creatorBot?: BotIdentity
  botId?: string
  chatId?: string
  sessionId?: string
}

interface HandleResolver {
  resolve: (handle: string) => string
  resolveBotIdentity: (botId?: string, chatId?: string) => string
  resolveBotIdentityInfo: (botId?: string, chatId?: string) => BotIdentity
  resolveBotInfoForHandle: (handle: string) => BotIdentity
  resolveDispatch: (handle: string) => ParsedDispatch | undefined
  dispatchById: (dispatchId: string | undefined) => ParsedDispatch | undefined
  creatorLabel: (dispatch: ParsedDispatch) => string
  dispatchFields: (dispatch: ParsedDispatch | undefined) => Partial<ActivityFeedEvent>
  dispatchDetailLines: (dispatch: ParsedDispatch) => (string | undefined)[]
}

function hasIdentity(info: BotIdentity | undefined): info is BotIdentity {
  return Boolean(
    info &&
      (info.label || info.botId || info.chatId || info.folder || info.hostId)
  )
}

function pickIdentity(
  sources: readonly (BotIdentity | undefined)[],
  explicit: { botId?: string; chatId?: string } = {}
): BotIdentity {
  const result: BotIdentity = {}
  const label = sources.find((source) => source?.label)?.label
  if (label) result.label = label
  const botId = explicit.botId ?? sources.find((source) => source?.botId)?.botId
  if (botId) result.botId = botId
  const chatId = explicit.chatId ?? sources.find((source) => source?.chatId)?.chatId
  if (chatId) result.chatId = chatId
  const folder = sources.find((source) => source?.folder)?.folder
  if (folder) result.folder = folder
  const hostId = sources.find((source) => source?.hostId)?.hostId
  if (hostId) result.hostId = hostId
  return result
}

function worktreePathTail(value: string | undefined): string | undefined {
  const raw = (value ?? '').trim()
  if (!raw) return undefined
  if (raw.startsWith('folder:')) return 'Pasta'
  const separator = raw.indexOf('::')
  const pathPart = separator >= 0 ? raw.slice(separator + 2) : raw
  const tail = pathPart.split(/[\\/]/).filter(Boolean).pop()
  if (tail) return tail
  if (separator >= 0) return undefined
  return raw.length <= 60 && !/^[0-9a-f-]{16,}$/i.test(raw) ? raw : undefined
}

function shortWorkerName(value: unknown): string | undefined {
  const clean = truncateFeedText(value, MAX_WORKER_SHORT_NAME)
  return clean || undefined
}

function composeWorkerLabel(dispatch: ParsedDispatch): string | undefined {
  if (dispatch.metaLabel) return dispatch.metaLabel
  const itemTag = dispatch.item ? `(#${dispatch.item.number})` : undefined
  const taskName = shortWorkerName(dispatch.taskTitle)
  const worktreeName = shortWorkerName(dispatch.worktreeName ?? dispatch.worktreeBranch)
  const shortName = taskName ?? worktreeName
  if (dispatch.ordinal !== undefined) {
    if (itemTag) return `Worker #${dispatch.ordinal} ${itemTag}`
    return shortName ? `Worker #${dispatch.ordinal} · ${shortName}` : `Worker #${dispatch.ordinal}`
  }
  if (shortName) return itemTag ? `${shortName} ${itemTag}` : shortName
  if (itemTag) return `Worker ${itemTag}`
  const botLabel = dispatch.ownerBot?.label ?? dispatch.creatorBot?.label
  if (botLabel) return `Worker · ${botLabel}`
  return undefined
}

function sessionIdFromHandle(handle: string | undefined): string | undefined {
  const raw = (handle ?? '').trim()
  if (raw.toLowerCase().startsWith('orca_session_id:')) {
    return nonEmptyString(raw.slice('orca_session_id:'.length))
  }
  return undefined
}

function buildHandleResolver(
  data: ActivityFeedRawData,
  items: Map<string, ParsedItemInfo>,
  dispatchToItem: Map<string, string>
): HandleResolver {
  const sessionInfo = new Map<string, BotIdentity>()
  const botInfo = new Map<string, BotIdentity>()

  const mergeInfo = (
    map: Map<string, BotIdentity>,
    keyRaw: string | undefined,
    rawInfo: BotIdentity
  ): void => {
    const key = keyRaw?.trim().toLowerCase()
    if (!key) return
    const info = pickIdentity([rawInfo])
    const existing = map.get(key)
    if (!existing) {
      map.set(key, info)
      return
    }
    const merged: BotIdentity = { ...existing }
    if ((!merged.label || merged.label === merged.botId) && info.label) merged.label = info.label
    if (!merged.botId && info.botId) merged.botId = info.botId
    if (!merged.chatId && info.chatId) merged.chatId = info.chatId
    if (!merged.folder && info.folder) merged.folder = info.folder
    if (!merged.hostId && info.hostId) merged.hostId = info.hostId
    map.set(key, merged)
  }

  for (const [sessionId, ref] of Object.entries(data.sessionBots ?? {})) {
    const botId = nonEmptyString(ref?.botId)
    const label = nonEmptyString(ref?.botName) ?? botId
    if (!label && !botId) continue
    const info: BotIdentity = { ...(label ? { label } : {}), ...(botId ? { botId } : {}) }
    mergeInfo(sessionInfo, sessionId, info)
    if (botId) mergeInfo(botInfo, botId, info)
  }
  for (const bot of data.knownBots ?? []) {
    const botId = nonEmptyString(bot.id)
    const label = nonEmptyString(bot.name) ?? botId
    if (!label) continue
    const info: BotIdentity = {
      label,
      ...(botId ? { botId } : {}),
      ...(nonEmptyString(bot.chatId) ? { chatId: nonEmptyString(bot.chatId) } : {}),
      ...(nonEmptyString(bot.folder) ? { folder: nonEmptyString(bot.folder) } : {}),
      ...(nonEmptyString(bot.hostId) ? { hostId: nonEmptyString(bot.hostId) } : {})
    }
    if (botId) mergeInfo(botInfo, botId, info)
    mergeInfo(sessionInfo, nonEmptyString(bot.chatId), info)
    for (const sessionId of bot.sessionIds ?? []) mergeInfo(sessionInfo, sessionId, info)
  }

  const nativeToSession = new Map<string, string>()
  for (const row of data.domainRecords ?? []) {
    const sessionId = nonEmptyString(row.session_id)?.toLowerCase()
    if (!sessionId) continue
    const record = parseJsonRecord(row.record_json)
    const chain = record?.providerHandleChain
    if (!Array.isArray(chain)) continue
    for (const entry of chain) {
      if (!isRecord(entry) || !isRecord(entry.handle)) continue
      const handle = entry.handle
      const nativeId =
        nonEmptyString(handle.nativeId) ??
        nonEmptyString(handle.sessionId) ??
        nonEmptyString(handle.threadId)
      if (!nativeId) continue
      const key = nativeId.toLowerCase()
      if (!nativeToSession.has(key)) nativeToSession.set(key, sessionId)
    }
  }

  const resolveBotInfoForHandle = (handleRaw: string): BotIdentity => {
    const handle = (handleRaw ?? '').trim()
    if (!handle) return {}
    const explicit = nonEmptyString(data.resolveHandle?.(handle))
    if (explicit) return { label: explicit }
    const lowered = handle.toLowerCase()
    const direct = sessionInfo.get(lowered) ?? botInfo.get(lowered)
    if (direct) return direct
    if (lowered.startsWith('orca_session_id:')) {
      const token = handle.slice('orca_session_id:'.length).trim()
      const key = token.toLowerCase()
      const via = sessionInfo.get(key) ?? botInfo.get(key)
      if (via) return via
      const nativeSession = nativeToSession.get(key)
      if (nativeSession) {
        const fromNative = sessionInfo.get(nativeSession) ?? botInfo.get(nativeSession)
        if (fromNative) return fromNative
      }
    }
    if (lowered.startsWith('bot:')) {
      const key = handle.slice('bot:'.length).trim().toLowerCase()
      const via = botInfo.get(key) ?? sessionInfo.get(key)
      if (via) return via
    }
    const nativeSession = nativeToSession.get(lowered)
    if (nativeSession) {
      const fromNative = sessionInfo.get(nativeSession) ?? botInfo.get(nativeSession)
      if (fromNative) return fromNative
    }
    return {}
  }

  const resolveBotIdentityInfo = (botIdRaw?: string, chatIdRaw?: string): BotIdentity => {
    const botId = nonEmptyString(botIdRaw)
    const chatId = nonEmptyString(chatIdRaw)
    const chatKey = chatId?.toLowerCase()
    const botKey = botId?.toLowerCase()
    const sources = [
      chatKey ? sessionInfo.get(chatKey) ?? botInfo.get(chatKey) : undefined,
      botKey ? botInfo.get(botKey) : undefined,
      botKey ? sessionInfo.get(botKey) : undefined
    ]
    return pickIdentity(sources, {
      ...(botId ? { botId } : {}),
      ...(chatId ? { chatId } : {})
    })
  }

  const resolveBotIdentity = (botIdRaw?: string, chatIdRaw?: string): string => {
    const botId = nonEmptyString(botIdRaw)
    const chatId = nonEmptyString(chatIdRaw)
    const info = resolveBotIdentityInfo(botId, chatId)
    if (info.label) return info.label
    return unknownHandleLabel(botId ?? chatId ?? '')
  }

  const taskById = new Map<string, ParsedTaskInfo>()
  for (const row of data.tasks ?? []) {
    const id = nonEmptyString(row.id)
    if (!id) continue
    taskById.set(id, {
      id,
      ...(nonEmptyString(row.task_title) ? { title: nonEmptyString(row.task_title) } : {}),
      ...(nonEmptyString(row.display_name) ? { displayName: nonEmptyString(row.display_name) } : {}),
      ...(nonEmptyString(row.spec) ? { spec: nonEmptyString(row.spec) } : {}),
      ...(nonEmptyString(row.status) ? { status: nonEmptyString(row.status) } : {})
    })
  }

  const stateByDispatch = new Map<string, ActivityFeedWorkerStateRow>()
  const stateByTerminal = new Map<string, ActivityFeedWorkerStateRow>()
  for (const row of data.workerStates ?? []) {
    const dispatchId = nonEmptyString(row.dispatch_id)?.toLowerCase()
    if (dispatchId && !stateByDispatch.has(dispatchId)) stateByDispatch.set(dispatchId, row)
    const terminal = nonEmptyString(row.agent_terminal_handle)?.toLowerCase()
    if (terminal && !stateByTerminal.has(terminal)) stateByTerminal.set(terminal, row)
  }

  const metaByDispatch = new Map<string, ActivityFeedWorkerMeta>()
  for (const [dispatchId, meta] of Object.entries(data.workerMeta ?? {})) {
    const key = dispatchId.trim().toLowerCase()
    if (key && meta) metaByDispatch.set(key, meta)
  }
  const ordinalOverrides = new Map<string, number>()
  for (const [dispatchId, ordinal] of Object.entries(data.workerOrdinals ?? {})) {
    if (typeof ordinal === 'number' && Number.isFinite(ordinal) && ordinal > 0) {
      ordinalOverrides.set(dispatchId.trim().toLowerCase(), ordinal)
    }
  }

  const dispatchById = new Map<string, ParsedDispatch>()
  const dispatchByHandle = new Map<string, ParsedDispatch>()
  const dispatchBySession = new Map<string, ParsedDispatch>()

  for (const row of data.contexts ?? []) {
    const dispatchId = nonEmptyString(row.id)
    if (!dispatchId) continue
    const dispatchKey = dispatchId.toLowerCase()
    const assigneeHandle = nonEmptyString(row.assignee_handle)
    const stateRow =
      stateByDispatch.get(dispatchKey) ??
      (assigneeHandle ? stateByTerminal.get(assigneeHandle.toLowerCase()) : undefined)
    const meta = metaByDispatch.get(dispatchKey)
    const taskId = nonEmptyString(row.task_id)
    const task = taskId ? taskById.get(taskId) : undefined
    const originRef = nonEmptyString(row.origin_ref)
    const originItemUid =
      originRef?.startsWith('bot-item:')
        ? nonEmptyString(originRef.slice('bot-item:'.length))
        : undefined
    const itemUid =
      (originItemUid && items.has(originItemUid) ? originItemUid : undefined) ??
      dispatchToItem.get(dispatchId)
    const item = itemUid ? items.get(itemUid) : undefined
    const assigneeSessionId = nonEmptyString(row.assignee_orca_session_id)
    const creatorSessionId = nonEmptyString(row.creator_orca_session_id)
    const creatorHandle = nonEmptyString(row.creator_handle)
    const worktreeId =
      nonEmptyString(meta?.workspaceId) ??
      nonEmptyString(meta?.worktreeId) ??
      nonEmptyString(stateRow?.worktree_id)
    const worktreeName =
      nonEmptyString(meta?.worktreeName) ?? worktreePathTail(worktreeId)
    const worktreeBranch = nonEmptyString(meta?.worktreeBranch) ?? worktreePathTail(worktreeId)
    const taskTitle =
      nonEmptyString(task?.title) ??
      nonEmptyString(task?.displayName) ??
      nonEmptyString(meta?.taskTitle)
    const ownerBot = item ? resolveBotIdentityInfo(item.ownerBotId, item.chatId) : {}
    const creatorBot = pickIdentity([
      creatorSessionId ? resolveBotIdentityInfo(undefined, creatorSessionId) : undefined,
      creatorHandle ? resolveBotInfoForHandle(creatorHandle) : undefined,
      hasIdentity(ownerBot) ? ownerBot : undefined
    ])
    const dispatchedAtMs = parseUtcTimestampMs(row.dispatched_at)
    const completedAtMs = parseUtcTimestampMs(row.completed_at)
    const dispatch: ParsedDispatch = {
      dispatchId,
      ...(taskId ? { taskId } : {}),
      ...(assigneeHandle ? { assigneeHandle } : {}),
      ...(assigneeSessionId ? { assigneeSessionId } : {}),
      ...(creatorSessionId ? { creatorSessionId } : {}),
      ...(creatorHandle ? { creatorHandle } : {}),
      ...(originRef ? { originRef } : {}),
      ...(itemUid ? { itemUid } : {}),
      ...(dispatchedAtMs !== undefined ? { dispatchedAtMs } : {}),
      ...(completedAtMs !== undefined ? { completedAtMs } : {}),
      ...(nonEmptyString(row.status) ? { status: nonEmptyString(row.status) } : {}),
      ...(nonEmptyString(row.progress_note) ? { progressNote: nonEmptyString(row.progress_note) } : {}),
      ...(nonEmptyString(row.brief_context) ? { briefContext: nonEmptyString(row.brief_context) } : {}),
      ...(nonEmptyString(row.last_failure) ? { lastFailure: nonEmptyString(row.last_failure) } : {}),
      ...(nonEmptyString(row.termination_reason)
        ? { terminationReason: nonEmptyString(row.termination_reason) }
        : {}),
      ...(taskTitle ? { taskTitle } : {}),
      ...(nonEmptyString(task?.spec) ? { taskSpec: nonEmptyString(task?.spec) } : {}),
      ...(nonEmptyString(task?.status) ? { taskStatus: nonEmptyString(task?.status) } : {}),
      ...(workerStateValue(stateRow) ? { workerState: workerStateValue(stateRow) } : {}),
      ...(stateRow && nonEmptyString(stateRow.stage)
        ? { workerStage: nonEmptyString(stateRow.stage) }
        : {}),
      ...(stateRow && nonEmptyString(stateRow.last_error)
        ? { workerLastError: nonEmptyString(stateRow.last_error) }
        : {}),
      ...(worktreeId ? { worktreeId } : {}),
      ...(worktreeName ? { worktreeName } : {}),
      ...(worktreeBranch ? { worktreeBranch } : {}),
      ...(nonEmptyString(meta?.worktreeIdentityKey)
        ? { worktreeIdentityKey: nonEmptyString(meta?.worktreeIdentityKey) }
        : {}),
      ...(nonEmptyString(meta?.hostId) ? { hostId: nonEmptyString(meta?.hostId) } : {}),
      ...(nonEmptyString(meta?.label) ? { metaLabel: nonEmptyString(meta?.label) } : {}),
      ...(item ? { item } : {}),
      ...(hasIdentity(ownerBot) ? { ownerBot } : {}),
      ...(hasIdentity(creatorBot) ? { creatorBot } : {}),
      botId:
        item?.ownerBotId ??
        nonEmptyString(meta?.botId) ??
        creatorBot.botId ??
        ownerBot.botId,
      chatId:
        item?.chatId ??
        nonEmptyString(meta?.chatId) ??
        creatorBot.chatId ??
        ownerBot.chatId,
      sessionId: assigneeSessionId,
      label: ''
    }
    const explicitOrdinal =
      meta?.ordinal !== undefined ? meta.ordinal : ordinalOverrides.get(dispatchKey)
    if (typeof explicitOrdinal === 'number' && Number.isFinite(explicitOrdinal) && explicitOrdinal > 0) {
      dispatch.ordinal = explicitOrdinal
    }
    dispatchById.set(dispatchKey, dispatch)
    for (const key of [
      assigneeHandle,
      nonEmptyString(stateRow?.agent_terminal_handle),
      `dispatch:${dispatchId}`
    ]) {
      const lowered = key?.trim().toLowerCase()
      if (lowered && !dispatchByHandle.has(lowered)) dispatchByHandle.set(lowered, dispatch)
    }
    const sessionKey = assigneeSessionId?.toLowerCase()
    if (sessionKey && !dispatchBySession.has(sessionKey)) {
      dispatchBySession.set(sessionKey, dispatch)
    }
  }

  for (const row of data.workerStates ?? []) {
    const dispatchId = nonEmptyString(row.dispatch_id)
    if (!dispatchId) continue
    const dispatchKey = dispatchId.toLowerCase()
    if (dispatchById.has(dispatchKey)) continue
    const meta = metaByDispatch.get(dispatchKey)
    const terminalHandle = nonEmptyString(row.agent_terminal_handle)
    const worktreeId =
      nonEmptyString(meta?.workspaceId) ??
      nonEmptyString(meta?.worktreeId) ??
      nonEmptyString(row.worktree_id)
    const worktreeName = nonEmptyString(meta?.worktreeName) ?? worktreePathTail(worktreeId)
    const worktreeBranch = nonEmptyString(meta?.worktreeBranch) ?? worktreePathTail(worktreeId)
    const dispatch: ParsedDispatch = {
      dispatchId,
      ...(terminalHandle ? { assigneeHandle: terminalHandle } : {}),
      ...(workerStateValue(row) ? { workerState: workerStateValue(row) } : {}),
      ...(nonEmptyString(row.stage) ? { workerStage: nonEmptyString(row.stage) } : {}),
      ...(nonEmptyString(row.last_error) ? { workerLastError: nonEmptyString(row.last_error) } : {}),
      ...(worktreeId ? { worktreeId } : {}),
      ...(worktreeName ? { worktreeName } : {}),
      ...(worktreeBranch ? { worktreeBranch } : {}),
      ...(nonEmptyString(meta?.worktreeIdentityKey)
        ? { worktreeIdentityKey: nonEmptyString(meta?.worktreeIdentityKey) }
        : {}),
      ...(nonEmptyString(meta?.hostId) ? { hostId: nonEmptyString(meta?.hostId) } : {}),
      ...(nonEmptyString(meta?.label) ? { metaLabel: nonEmptyString(meta?.label) } : {}),
      ...(nonEmptyString(meta?.taskTitle) ? { taskTitle: nonEmptyString(meta?.taskTitle) } : {}),
      label: ''
    }
    const explicitOrdinal =
      meta?.ordinal !== undefined ? meta.ordinal : ordinalOverrides.get(dispatchKey)
    if (typeof explicitOrdinal === 'number' && Number.isFinite(explicitOrdinal) && explicitOrdinal > 0) {
      dispatch.ordinal = explicitOrdinal
    }
    dispatchById.set(dispatchKey, dispatch)
    for (const key of [terminalHandle, `dispatch:${dispatchId}`]) {
      const lowered = key?.trim().toLowerCase()
      if (lowered && !dispatchByHandle.has(lowered)) dispatchByHandle.set(lowered, dispatch)
    }
  }

  for (const dispatch of dispatchById.values()) {
    dispatch.label =
      composeWorkerLabel(dispatch) ??
      unknownHandleLabel(
        dispatch.assigneeHandle ?? dispatch.assigneeSessionId ?? dispatch.dispatchId
      )
  }

  const resolveDispatch = (handleRaw: string): ParsedDispatch | undefined => {
    const handle = (handleRaw ?? '').trim()
    if (!handle) return undefined
    const lowered = handle.toLowerCase()
    if (lowered.startsWith('dispatch:')) {
      return dispatchById.get(lowered.slice('dispatch:'.length).trim())
    }
    const byHandle = dispatchByHandle.get(lowered)
    if (byHandle) return byHandle
    const byId = dispatchById.get(lowered)
    if (byId) return byId
    if (lowered.startsWith('orca_session_id:')) {
      const token = lowered.slice('orca_session_id:'.length).trim()
      const bySession = dispatchBySession.get(token)
      if (bySession) return bySession
    }
    return dispatchBySession.get(lowered)
  }

  const dispatchByIdLookup = (dispatchId: string | undefined): ParsedDispatch | undefined => {
    const key = nonEmptyString(dispatchId)?.toLowerCase()
    return key ? dispatchById.get(key) : undefined
  }

  const creatorLabel = (dispatch: ParsedDispatch): string => {
    const label = dispatch.creatorBot?.label ?? dispatch.ownerBot?.label
    if (label) return label
    const fallbackId =
      dispatch.creatorSessionId ??
      dispatch.creatorHandle ??
      dispatch.ownerBot?.botId ??
      dispatch.item?.ownerBotId ??
      dispatch.botId ??
      ''
    return unknownHandleLabel(fallbackId)
  }

  const dispatchFields = (dispatch: ParsedDispatch | undefined): Partial<ActivityFeedEvent> => {
    if (!dispatch) return {}
    return {
      ...(dispatch.botId ? { botId: dispatch.botId } : {}),
      ...(dispatch.chatId ? { chatId: dispatch.chatId } : {}),
      ...(dispatch.sessionId ? { sessionId: dispatch.sessionId } : {}),
      ...(dispatch.worktreeId ? { workspaceId: dispatch.worktreeId } : {}),
      ...(dispatch.worktreeBranch ? { worktreeBranch: dispatch.worktreeBranch } : {}),
      ...(dispatch.worktreeIdentityKey
        ? { worktreeIdentityKey: dispatch.worktreeIdentityKey }
        : {}),
      ...(dispatch.hostId ? { hostId: dispatch.hostId } : {}),
      ...(dispatch.label ? { workerLabel: dispatch.label } : {}),
      ...(dispatch.item
        ? {
            itemUid: dispatch.item.uid,
            itemNumber: dispatch.item.number,
            itemOwnerBotId: dispatch.item.ownerBotId
          }
        : {})
    }
  }

  const dispatchDetailLines = (dispatch: ParsedDispatch): (string | undefined)[] => {
    const lines: (string | undefined)[] = [`Worker: ${dispatch.label}`]
    if (dispatch.taskTitle) lines.push(`Tarefa: ${dispatch.taskTitle}`)
    if (dispatch.item) lines.push(`Item #${dispatch.item.number}: ${dispatch.item.title}`)
    if (dispatch.worktreeName || dispatch.worktreeBranch) {
      const parts = [dispatch.worktreeName, dispatch.worktreeBranch].filter(
        (part, index, all): part is string =>
          Boolean(part) && all.indexOf(part) === index
      )
      lines.push(`Worktree: ${parts.join(' · ')}`)
    }
    if (dispatch.progressNote) lines.push(`Progresso: ${dispatch.progressNote}`)
    if (dispatch.briefContext) lines.push(`Contexto: ${dispatch.briefContext}`)
    const failure = dispatch.lastFailure ?? dispatch.workerLastError
    if (failure) lines.push(`Falha: ${failure}`)
    if (dispatch.terminationReason) lines.push(`Encerramento: ${dispatch.terminationReason}`)
    const hasNoteOrError = Boolean(
      dispatch.progressNote ||
        dispatch.briefContext ||
        dispatch.lastFailure ||
        dispatch.terminationReason ||
        dispatch.workerLastError
    )
    if (!hasNoteOrError && dispatch.taskSpec) {
      lines.push(`Spec: ${formatActivityDetail(dispatch.taskSpec, MAX_WORKER_SPEC_EXCERPT)}`)
    }
    return lines
  }

  const resolve = (handleRaw: string): string => {
    const handle = (handleRaw ?? '').trim()
    if (!handle) return unknownHandleLabel('')
    const explicit = nonEmptyString(data.resolveHandle?.(handle))
    if (explicit) return explicit
    const dispatch = resolveDispatch(handle)
    if (dispatch) return dispatch.label
    const bot = resolveBotInfoForHandle(handle)
    if (bot.label) return bot.label
    return unknownHandleLabel(handle)
  }

  return {
    resolve,
    resolveBotIdentity,
    resolveBotIdentityInfo,
    resolveBotInfoForHandle,
    resolveDispatch,
    dispatchById: dispatchByIdLookup,
    creatorLabel,
    dispatchFields,
    dispatchDetailLines
  }
}
interface ParsedItemInfo {
  uid: string
  number: number
  ownerBotId: string
  title: string
  chatId?: string
  createdAtMs?: number
  closedAtMs?: number
}

function parseItemRows(rows: readonly ActivityFeedItemRow[]): Map<string, ParsedItemInfo> {
  const items = new Map<string, ParsedItemInfo>()
  for (const row of rows) {
    const uid = nonEmptyString(row.uid)
    const number = finiteNumber(row.number)
    const ownerBotId = nonEmptyString(row.owner_bot_id)
    if (!uid || number === undefined || !ownerBotId) continue
    items.set(uid, {
      uid,
      number,
      ownerBotId,
      title: nonEmptyString(row.title) ?? `Item #${number}`,
      ...(nonEmptyString(row.chat_id) ? { chatId: nonEmptyString(row.chat_id) } : {}),
      ...(validMs(row.created_at) !== undefined ? { createdAtMs: validMs(row.created_at) } : {}),
      ...(validMs(row.closed_at) !== undefined ? { closedAtMs: validMs(row.closed_at) } : {})
    })
  }
  return items
}

function itemLinkFields(
  items: Map<string, ParsedItemInfo>,
  itemUid: string | undefined
): Pick<ActivityFeedEvent, 'itemUid' | 'itemNumber' | 'itemOwnerBotId'> {
  if (!itemUid) return {}
  const item = items.get(itemUid)
  if (!item) return {}
  return { itemUid: item.uid, itemNumber: item.number, itemOwnerBotId: item.ownerBotId }
}

function buildItemLinks(
  items: Map<string, ParsedItemInfo>,
  contexts: readonly ActivityFeedContextRow[],
  itemLinks: readonly ActivityFeedItemLinkRow[],
  itemEvents: readonly ActivityFeedItemEventRow[]
): { dispatchToItem: Map<string, string>; messageToItem: Map<string, string> } {
  const dispatchToItem = new Map<string, string>()
  const messageToItem = new Map<string, string>()

  const linkDispatch = (dispatchId: string | undefined, itemUid: string | undefined): void => {
    const cleanDispatch = nonEmptyString(dispatchId)
    if (!cleanDispatch || !itemUid || !items.has(itemUid)) return
    if (!dispatchToItem.has(cleanDispatch)) dispatchToItem.set(cleanDispatch, itemUid)
  }
  const linkMessage = (messageId: string | undefined, itemUid: string | undefined): void => {
    const cleanMessage = nonEmptyString(messageId)
    if (!cleanMessage || !itemUid || !items.has(itemUid)) return
    if (!messageToItem.has(cleanMessage)) messageToItem.set(cleanMessage, itemUid)
  }
  const collectRefs = (value: unknown, out: string[]): void => {
    if (typeof value === 'string') {
      out.push(value)
      return
    }
    if (Array.isArray(value)) {
      for (const entry of value) collectRefs(entry, out)
    }
  }

  for (const context of contexts) {
    const dispatchId = nonEmptyString(context.id)
    const originRef = nonEmptyString(context.origin_ref)
    const itemUid = originRef?.startsWith('bot-item:')
      ? originRef.slice('bot-item:'.length).trim()
      : undefined
    linkDispatch(dispatchId, itemUid)
  }
  for (const link of itemLinks) {
    const itemUid = nonEmptyString(link.item_uid)
    const ref = nonEmptyString(link.ref)
    if (!itemUid || !ref) continue
    const kind = (nonEmptyString(link.kind) ?? '').toLowerCase()
    if (kind === 'dispatch') {
      linkDispatch(ref.replace(/^dispatch:/i, ''), itemUid)
    }
    for (const match of ref.matchAll(/msg_[A-Za-z0-9]+/g)) {
      linkMessage(match[0], itemUid)
    }
  }
  for (const event of itemEvents) {
    const itemUid = nonEmptyString(event.item_uid)
    if (!itemUid) continue
    const kind = (nonEmptyString(event.kind) ?? '').toLowerCase()
    if (kind === 'linked') {
      const data = parseJsonRecord(event.data)
      const refs: string[] = []
      collectRefs(data?.links, refs)
      for (const ref of refs) {
        if (ref.startsWith('dispatch:')) {
          linkDispatch(ref.slice('dispatch:'.length), itemUid)
        }
        for (const match of ref.matchAll(/msg_[A-Za-z0-9]+/g)) {
          linkMessage(match[0], itemUid)
        }
      }
    }
  }
  for (const context of contexts) {
    const dispatchId = nonEmptyString(context.id)
    const forMessageId = nonEmptyString(context.for_message_id)
    if (!dispatchId || !forMessageId) continue
    linkMessage(forMessageId, dispatchToItem.get(dispatchId))
  }
  return { dispatchToItem, messageToItem }
}

export type {
  BotIdentity,
  ParsedTaskInfo,
  ParsedDispatch,
  HandleResolver,
  ParsedItemInfo
}
export {
  hasIdentity,
  pickIdentity,
  worktreePathTail,
  shortWorkerName,
  composeWorkerLabel,
  sessionIdFromHandle,
  buildHandleResolver,
  parseItemRows,
  itemLinkFields,
  buildItemLinks
}
