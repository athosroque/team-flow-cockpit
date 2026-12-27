// Sessões de bot (sessionBots), orçamento de checklists e poda/limites do snapshot.
// Depende de `chat-model` e `worker-live`; fornece primitivas de compactação para `snapshot-wire`.

import { decodePng, downscale, encodePng } from '../png'
import { MAX_TASK_CHECKLIST_BLOCK_BYTES } from '../session-tasks'
import type { BotNode, BotSessionRef, BuildInput, ItemTimelineNode, SessionTaskChecklist, TaskStatus, TelemetrySnapshot } from '../../types'

import { roundSeriesSummary, sessionIdsFromChat, sessionIdsFromFields } from './chat-model'
import { botForChatsKey, botForWorktree, isRunningExecutionState } from './worker-live'

/** Teto de entradas mantidas em `sessionBots` (LRU por `lastSeenAtMs`). */
export const MAX_SESSION_BOTS = 200

/** Idade máxima (ms) de uma sessão reaproveitada de ciclos anteriores. */
export const SESSION_BOT_TTL_MS = 24 * 60 * 60 * 1000

function sessionBotRef(bot: BotNode, seenAt?: number): BotSessionRef {
  return {
    botId: bot.id,
    botName: bot.name,
    accentHex: bot.accentHex,
    ...(seenAt != null && Number.isFinite(seenAt) ? { lastSeenAtMs: seenAt } : {})
  }
}

/**
 * Mapa `sessionId -> bot` a partir do que já foi lido no ciclo: agentes do `worktree ps`
 * (`orcaSessionId`/`address`/`terminal` com `orca_session_id:<uuid>`, inclusive múltiplas
 * sessões por bot) e chats do bot já disponíveis em `botChats`, sem novos spawns de CLI.
 * As fontes atuais sempre vencem o ciclo anterior (mudança de dono atualiza o mapa);
 * entradas antigas expiram por TTL e o total é limitado por LRU (`MAX_SESSION_BOTS`).
 */
export function buildSessionBotMap(
  botNodes: readonly BotNode[],
  input: Pick<BuildInput, 'worktrees' | 'botChats' | 'previousSessionBots'> & { now?: number }
): Record<string, BotSessionRef> {
  const bots = [...botNodes]
  const now =
    typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : undefined
  const current: Record<string, BotSessionRef> = {}
  const addCurrent = (sessionId: string, bot: BotNode) => {
    if (!sessionId) return
    const key = sessionId.toLowerCase()
    if (current[key]) return
    current[key] = sessionBotRef(bot, now)
  }
  for (const tree of input.worktrees) {
    const bot = botForWorktree(tree, bots)
    if (!bot) continue
    for (const id of sessionIdsFromFields(tree as unknown as Record<string, unknown>)) {
      addCurrent(id, bot)
    }
    for (const agent of tree.agents ?? []) {
      for (const id of sessionIdsFromFields(agent as unknown as Record<string, unknown>)) {
        addCurrent(id, bot)
      }
    }
  }
  for (const [key, chats] of Object.entries(input.botChats ?? {})) {
    const bot = botForChatsKey(key, bots)
    if (!bot) continue
    for (const chat of chats ?? []) {
      for (const id of sessionIdsFromChat(chat)) addCurrent(id, bot)
    }
  }

  const map: Record<string, BotSessionRef> = {}
  const currentEntries = Object.entries(current)
  for (const [sessionId, ref] of currentEntries.slice(-MAX_SESSION_BOTS)) {
    map[sessionId] = ref
  }
  if (Object.keys(map).length >= MAX_SESSION_BOTS) return map

  const previousCandidates: Array<[string, BotSessionRef]> = []
  for (const [sessionId, ref] of Object.entries(input.previousSessionBots ?? {})) {
    if (!sessionId || !ref) continue
    const key = sessionId.toLowerCase()
    if (map[key]) continue
    const targetId = (ref.botId ?? '').trim().toLowerCase()
    const targetName = (ref.botName ?? '').trim().toLowerCase()
    const bot =
      (targetId
        ? bots.find((candidate) => candidate.id.trim().toLowerCase() === targetId)
        : undefined) ??
      (targetName
        ? bots.find(
            (candidate) =>
              candidate.name.trim().toLowerCase() === targetName ||
              candidate.folder.trim().toLowerCase() === targetName
          )
        : undefined)
    if (!bot) continue
    const previousSeen =
      typeof ref.lastSeenAtMs === 'number' && Number.isFinite(ref.lastSeenAtMs)
        ? ref.lastSeenAtMs
        : undefined
    const seenAt = previousSeen ?? now
    if (
      now != null &&
      previousSeen != null &&
      now - previousSeen > SESSION_BOT_TTL_MS
    ) {
      continue
    }
    previousCandidates.push([key, sessionBotRef(bot, seenAt)])
  }
  previousCandidates.sort(
    (a, b) => (b[1].lastSeenAtMs ?? 0) - (a[1].lastSeenAtMs ?? 0)
  )
  for (const [sessionId, ref] of previousCandidates) {
    if (Object.keys(map).length >= MAX_SESSION_BOTS) break
    map[sessionId] = ref
  }
  return map
}

export function utf8ByteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8')
}

interface TaskChecklistSlot {
  key: 'homeTasks' | 'tasks'
  source: 'home' | 'recent' | 'worker' | 'item'
  active: boolean
  updatedAtMs: number
  order: number
  get(): SessionTaskChecklist | undefined
  set(next: SessionTaskChecklist | undefined): void
}

const ACTIVE_ITEM_STATUSES = new Set<TaskStatus>([
  'needs-you',
  'in-progress',
  'reviewing',
  'waiting',
  'blocked'
])

function taskChecklistUpdatedAt(checklist: SessionTaskChecklist | undefined): number {
  const value = checklist?.updatedAtMs
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function collectTaskChecklistSlots(snapshot: TelemetrySnapshot): TaskChecklistSlot[] {
  const slots: TaskChecklistSlot[] = []
  let order = 0
  for (const bot of snapshot.bots ?? []) {
    if (!bot || typeof bot !== 'object') continue
    if (bot.homeTasks) {
      slots.push({
        key: 'homeTasks',
        source: 'home',
        active: bot.liveState !== 'idle',
        updatedAtMs: taskChecklistUpdatedAt(bot.homeTasks),
        order: order++,
        get: () => bot.homeTasks,
        set: (next) => {
          if (next) bot.homeTasks = next
          else delete bot.homeTasks
        }
      })
    }
    if (bot.recentNonHomeChat?.tasks) {
      const chat = bot.recentNonHomeChat
      slots.push({
        key: 'tasks',
        source: 'recent',
        active: chat.isRunning === true,
        updatedAtMs: taskChecklistUpdatedAt(chat.tasks),
        order: order++,
        get: () => chat.tasks,
        set: (next) => {
          if (next) chat.tasks = next
          else delete chat.tasks
        }
      })
    }
    for (const worker of bot.activeWorkers ?? []) {
      if (!worker?.tasks) continue
      slots.push({
        key: 'tasks',
        source: 'worker',
        active: isRunningExecutionState(worker),
        updatedAtMs: taskChecklistUpdatedAt(worker.tasks),
        order: order++,
        get: () => worker.tasks,
        set: (next) => {
          if (next) worker.tasks = next
          else delete worker.tasks
        }
      })
    }
  }
  for (const item of snapshot.items ?? []) {
    if (!item?.tasks) continue
    slots.push({
      key: 'tasks',
      source: 'item',
      active: ACTIVE_ITEM_STATUSES.has(item.status),
      updatedAtMs: taskChecklistUpdatedAt(item.tasks),
      order: order++,
      get: () => item.tasks,
      set: (next) => {
        if (next) item.tasks = next
        else delete item.tasks
      }
    })
  }
  return slots
}

function taskChecklistSlotBytes(
  key: TaskChecklistSlot['key'],
  checklist: SessionTaskChecklist | undefined
): number {
  if (!checklist) return 0
  return utf8ByteLength(JSON.stringify({ [key]: checklist }))
}

function taskChecklistSlotsBytes(slots: readonly TaskChecklistSlot[]): number {
  let total = 0
  for (const slot of slots) total += taskChecklistSlotBytes(slot.key, slot.get())
  return total
}

function taskChecklistDemotionOrder(
  slots: readonly TaskChecklistSlot[]
): TaskChecklistSlot[] {
  return [...slots].sort(
    (a, b) =>
      Number(a.active) - Number(b.active) ||
      a.updatedAtMs - b.updatedAtMs ||
      b.order - a.order
  )
}

function taskChecklistSummary(checklist: SessionTaskChecklist): SessionTaskChecklist {
  return {
    done: checklist.done,
    total: checklist.total,
    ...(checklist.currentTitle !== undefined ? { currentTitle: checklist.currentTitle } : {}),
    summaryOnly: true,
    ...(typeof checklist.updatedAtMs === 'number' && Number.isFinite(checklist.updatedAtMs)
      ? { updatedAtMs: checklist.updatedAtMs }
      : {}),
    ...(checklist.source ? { source: checklist.source } : {})
  }
}

/** Bytes UTF-8 somados de todos os checklists anexados ao snapshot (medida conservadora). */
export function taskChecklistBlockBytes(snapshot: TelemetrySnapshot): number {
  return taskChecklistSlotsBytes(collectTaskChecklistSlots(snapshot))
}

/**
 * Garante o teto global do bloco de checklists (32 KiB UTF-8): prioriza sessões ativas/bots e
 * itens ativos e mais recentes (`updatedAtMs` desc), rebaixando os demais para resumo leve
 * (`summaryOnly: true`, sem `steps`/`truncated`) e, se ainda exceder, removendo os de menor
 * prioridade até caber. Não muta a entrada quando nada precisa mudar.
 */
export function enforceTaskChecklistBudget(
  snapshot: TelemetrySnapshot,
  maxBytes = MAX_TASK_CHECKLIST_BLOCK_BYTES
): TelemetrySnapshot {
  const limit =
    typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes >= 0
      ? Math.floor(maxBytes)
      : MAX_TASK_CHECKLIST_BLOCK_BYTES
  const initialSlots = collectTaskChecklistSlots(snapshot)
  if (initialSlots.length === 0) return snapshot
  if (taskChecklistSlotsBytes(initialSlots) <= limit) return snapshot
  let next: TelemetrySnapshot
  try {
    next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
  } catch {
    return snapshot
  }
  const slots = collectTaskChecklistSlots(next)
  let total = taskChecklistSlotsBytes(slots)
  const order = taskChecklistDemotionOrder(slots)
  for (const slot of order) {
    const current = slot.get()
    if (!current || current.summaryOnly === true) continue
    const before = taskChecklistSlotBytes(slot.key, current)
    slot.set(taskChecklistSummary(current))
    total -= before - taskChecklistSlotBytes(slot.key, slot.get())
    if (total <= limit) return next
  }
  for (const slot of order) {
    const current = slot.get()
    if (!current) continue
    total -= taskChecklistSlotBytes(slot.key, current)
    slot.set(undefined)
    if (total <= limit) break
  }
  return next
}

function taskChecklistBudgetDemotionOrder(
  slots: readonly TaskChecklistSlot[]
): TaskChecklistSlot[] {
  const rank = (slot: TaskChecklistSlot): number => {
    if (slot.source === 'recent') return 0
    if (slot.source === 'home' && !slot.active) return 1
    if (!slot.active) return 2
    if (slot.source === 'home') return 3
    return 4
  }
  return [...slots].sort(
    (a, b) => rank(a) - rank(b) || a.updatedAtMs - b.updatedAtMs || b.order - a.order
  )
}

export function demoteTaskChecklistsToFit(
  snapshot: TelemetrySnapshot,
  maxBytes: number
): TelemetrySnapshot {
  const initialSlots = collectTaskChecklistSlots(snapshot)
  if (
    !initialSlots.some((slot) => {
      const current = slot.get()
      return Boolean(current) && current?.summaryOnly !== true
    })
  ) {
    return snapshot
  }
  let next: TelemetrySnapshot
  try {
    next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
  } catch {
    return snapshot
  }
  let bytes = snapshotBytesOf(next)
  if (bytes <= maxBytes) return snapshot
  for (const slot of taskChecklistBudgetDemotionOrder(collectTaskChecklistSlots(next))) {
    const current = slot.get()
    if (!current || current.summaryOnly === true) continue
    const before = taskChecklistSlotBytes(slot.key, current)
    slot.set(taskChecklistSummary(current))
    bytes -= before - taskChecklistSlotBytes(slot.key, slot.get())
    if (bytes <= maxBytes) return next
  }
  return next
}

function pruneTaskChecklistsToFit(snapshot: TelemetrySnapshot, maxBytes: number): void {
  const slots = collectTaskChecklistSlots(snapshot)
  if (slots.length === 0) return
  let bytes = snapshotBytesOf(snapshot)
  if (bytes <= maxBytes) return
  for (const slot of taskChecklistDemotionOrder(slots)) {
    if (!slot.get()) continue
    slot.set(undefined)
    bytes = snapshotBytesOf(snapshot)
    if (bytes <= maxBytes) return
  }
}

export const ITEM_COMPACTION_PRIORITY: Record<string, number> = {
  'needs-you': 0,
  blocked: 1,
  'in-progress': 2,
  reviewing: 3,
  waiting: 4,
  planned: 5,
  done: 6
}

export function pruneTimelineNodes(
  nodes: ItemTimelineNode[],
  max: number
): ItemTimelineNode[] {
  if (nodes.length <= max) return nodes
  const ordered = [...nodes].sort((a, b) => a.order - b.order)
  const ownerNodes = ordered.filter((node) => node.kind === 'owner')
  const rest = ordered.filter((node) => node.kind !== 'owner')
  const slots = Math.max(0, max - ownerNodes.length)
  const picked = new Set<ItemTimelineNode>([
    ...ownerNodes.slice(0, max),
    ...rest.slice(-slots)
  ])
  return ordered.filter((node) => picked.has(node))
}

export function pruneCollectionByPriority<T>(
  values: T[],
  max: number,
  rank: (value: T) => number
): T[] {
  if (values.length <= max) return values
  const keep = new Set<T>(
    values
      .map((value, index) => ({ value, index }))
      .sort((a, b) => rank(a.value) - rank(b.value) || a.index - b.index)
      .slice(0, max)
      .map((entry) => entry.value)
  )
  return values.filter((value) => keep.has(value))
}

function truncateForCap(value: string, cap: number, required: boolean): string | undefined {
  if (!required && cap <= 0) return undefined
  const effective = required ? Math.max(16, cap) : cap
  if (value.length <= effective) return value
  if (effective <= 1) return '…'
  return `${value.slice(0, effective - 1)}…`
}

export function compactRecordText(
  record: Record<string, unknown>,
  key: string,
  cap: number,
  required = false
): void {
  const value = record[key]
  if (typeof value !== 'string') return
  const next = truncateForCap(value, cap, required)
  if (next === undefined) {
    delete record[key]
    return
  }
  if (next !== value) record[key] = next
}

export function trimRoundSeriesForBudget(value: unknown, max: number): void {
  if (!value || typeof value !== 'object' || max < 0) return
  const series = value as { rounds?: unknown }
  if (!Array.isArray(series.rounds)) return
  if (max === 0) {
    series.rounds = []
    return
  }
  if (series.rounds.length <= max) return
  series.rounds = series.rounds.slice(-max)
}

const PNG_DATA_URL_PREFIX = 'data:image/png;base64,'

const AVATAR_SHRINK_CACHE_MAX = 96

const shrunkAvatarCache = new Map<string, string>()

function shrinkAvatarDataUrl(src: string, maxPx: number): string {
  if (!src.startsWith(PNG_DATA_URL_PREFIX)) return src
  const cacheKey = `${maxPx}:${src}`
  const cached = shrunkAvatarCache.get(cacheKey)
  if (cached !== undefined) return cached
  let result = src
  try {
    const image = decodePng(Buffer.from(src.slice(PNG_DATA_URL_PREFIX.length), 'base64'))
    if (Math.max(image.width, image.height) > maxPx) {
      result = `${PNG_DATA_URL_PREFIX}${encodePng(downscale(image, maxPx)).toString('base64')}`
    }
  } catch {
    result = src
  }
  if (shrunkAvatarCache.size >= AVATAR_SHRINK_CACHE_MAX) {
    const oldest = shrunkAvatarCache.keys().next().value
    if (oldest !== undefined) shrunkAvatarCache.delete(oldest)
  }
  shrunkAvatarCache.set(cacheKey, result)
  return result
}

export function shrinkBotAvatars(bots: readonly BotNode[] | undefined, maxPx: number): void {
  for (const bot of bots ?? []) {
    const avatar = bot.avatar
    if (!avatar || avatar.kind !== 'data' || typeof avatar.src !== 'string') continue
    const next = shrinkAvatarDataUrl(avatar.src, maxPx)
    if (next !== avatar.src) avatar.src = next
  }
}

export const MAX_SNAPSHOT_BYTES = 256 * 1024

export const SAFE_SNAPSHOT_BYTES = Math.floor(MAX_SNAPSHOT_BYTES * 0.8)

export const MIN_HARD_CAP_BUDGET_BYTES = 16 * 1024

export interface SnapshotBudgetResult {
  snapshot: TelemetrySnapshot
  /** Tamanho UTF-8 do JSON serializado depois da compactação. */
  bytes: number
  compacted: boolean
  withinBudget: boolean
}

/** Remove referências pesadas residuais de avatar (legado) sem tocar nos avatares dos bots. */
export function stripResidualAvatarRefs(snapshot: TelemetrySnapshot): {
  snapshot: TelemetrySnapshot
  changed: boolean
} {
  let changed = false
  let next = snapshot
  const ensureClone = () => {
    if (next === snapshot) next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
  }
  if (snapshot.sessionBots && typeof snapshot.sessionBots === 'object') {
    for (const [key, ref] of Object.entries(snapshot.sessionBots)) {
      if (!ref || typeof ref !== 'object') continue
      if (!Object.prototype.hasOwnProperty.call(ref, 'avatar')) continue
      ensureClone()
      delete (next.sessionBots[key] as unknown as Record<string, unknown>).avatar
      changed = true
    }
  }
  for (const bot of snapshot.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      if (!worker || typeof worker !== 'object') continue
      if (!Object.prototype.hasOwnProperty.call(worker, 'parentBotAvatar')) continue
      ensureClone()
      const targetBot = next.bots.find((candidate) => candidate.id === bot.id)
      const targetWorker = targetBot?.activeWorkers.find(
        (candidate) => candidate.dispatchId === worker.dispatchId
      )
      if (targetWorker) {
        delete (targetWorker as unknown as Record<string, unknown>).parentBotAvatar
      }
      changed = true
    }
  }
  return { snapshot: next, changed }
}

export function snapshotBytesOf(snapshot: TelemetrySnapshot): number {
  return utf8ByteLength(JSON.stringify(snapshot))
}

function stripWorkerOverviewCopies(snapshot: TelemetrySnapshot): void {
  for (const bot of snapshot.bots ?? []) {
    if (bot.recentNonHomeChat?.rounds) {
      bot.recentNonHomeChat.rounds = roundSeriesSummary(bot.recentNonHomeChat.rounds)
    }
    for (const activeChat of bot.activeNonHomeChats ?? []) {
      if (activeChat?.rounds) activeChat.rounds = roundSeriesSummary(activeChat.rounds)
    }
    for (const worker of bot.activeWorkers ?? []) {
      const record = worker as unknown as Record<string, unknown>
      delete record.parentBotAvatar
      const usage = worker.usage
      if (!usage) continue
      if (worker.rounds && usage.rounds) delete usage.rounds
      if (worker.tokens && usage.tokens) delete usage.tokens
    }
  }
}

function trimSessionBotsTo(snapshot: TelemetrySnapshot, max: number): void {
  const entries = Object.entries(snapshot.sessionBots ?? {})
  if (entries.length <= max) return
  entries.sort(
    (a, b) =>
      (b[1]?.lastSeenAtMs ?? 0) - (a[1]?.lastSeenAtMs ?? 0) || a[0].localeCompare(b[0])
  )
  snapshot.sessionBots = Object.fromEntries(entries.slice(0, Math.max(0, max)))
}

function trimActivityFeedTo(snapshot: TelemetrySnapshot, max: number): void {
  if (!Array.isArray(snapshot.activityFeed)) return
  if (max <= 0) {
    delete snapshot.activityFeed
    return
  }
  if (snapshot.activityFeed.length > max) snapshot.activityFeed = snapshot.activityFeed.slice(0, max)
}

function trimWarningsTo(snapshot: TelemetrySnapshot, max: number): void {
  if (!Array.isArray(snapshot.warnings) || snapshot.warnings.length <= max) return
  snapshot.warnings = snapshot.warnings.slice(-max)
}

function trimToolLogsTo(snapshot: TelemetrySnapshot, max: number): void {
  for (const bot of snapshot.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      if (!worker.toolLog) continue
      if (max <= 0) {
        delete worker.toolLog
        continue
      }
      if (worker.toolLog.entries.length > max) {
        worker.toolLog.entries = worker.toolLog.entries.slice(0, max)
      }
    }
  }
}

function trimTimelineNodesTo(snapshot: TelemetrySnapshot, max: number): void {
  for (const item of snapshot.items ?? []) {
    if (!item.timelineNodes) continue
    if (max <= 0) {
      delete item.timelineNodes
      continue
    }
    if (item.timelineNodes.length > max) {
      item.timelineNodes = pruneTimelineNodes(item.timelineNodes, max)
    }
  }
}

function trimEdgesTo(snapshot: TelemetrySnapshot, max: number): void {
  if (!Array.isArray(snapshot.edges) || snapshot.edges.length <= max) return
  snapshot.edges =
    max <= 0
      ? []
      : pruneCollectionByPriority(snapshot.edges, max, (edge) => (edge.active ? 0 : 1e9))
}

function trimItemUsageRoundsTo(snapshot: TelemetrySnapshot, max: number): void {
  for (const item of snapshot.items ?? []) {
    trimRoundSeriesForBudget(item.usage?.principal?.rounds, max)
    for (const dispatch of Object.values(item.usage?.dispatches ?? {})) {
      trimRoundSeriesForBudget(dispatch?.rounds, max)
    }
    for (const session of item.usage?.delegatedSessions ?? []) {
      trimRoundSeriesForBudget(session?.rounds, max)
    }
  }
}

function trimWorkerRoundsTo(snapshot: TelemetrySnapshot, max: number): void {
  for (const bot of snapshot.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      trimRoundSeriesForBudget(worker.rounds, max)
      trimRoundSeriesForBudget(worker.usage?.rounds, max)
    }
  }
}

function trimAllRoundSeriesTo(snapshot: TelemetrySnapshot, max: number): void {
  for (const bot of snapshot.bots ?? []) {
    trimRoundSeriesForBudget(bot.chatRounds, max)
    trimRoundSeriesForBudget(bot.recentNonHomeChat?.rounds, max)
    for (const activeChat of bot.activeNonHomeChats ?? []) {
      trimRoundSeriesForBudget(activeChat?.rounds, max)
    }
  }
  trimWorkerRoundsTo(snapshot, max)
  trimItemUsageRoundsTo(snapshot, max)
}

const ITEM_LIGHT_OPTIONAL_FIELDS = [
  'repoName',
  'chatTitle',
  'linkedWorkspaceLabel',
  'linkedWorkspaceBranch',
  'linkedWorkspaceIdentityKey',
  'linkedWorkspaceHostId',
  'linkedWorkspacePath',
  'originLabel',
  'originRequester',
  'originDirect',
  'originVia',
  'assigneeBotName',
  'handoffTargetName',
  'handoffTargetBotId',
  'linkedPrChecks',
  'linkedPrReview',
  'linkedPrState',
  'linkedPrRef'
]

function stripItemLightFields(snapshot: TelemetrySnapshot): void {
  for (const item of snapshot.items ?? []) {
    const record = item as unknown as Record<string, unknown>
    for (const key of ITEM_LIGHT_OPTIONAL_FIELDS) delete record[key]
  }
}

function compactTextsTo(snapshot: TelemetrySnapshot, cap: number): void {
  for (const bot of snapshot.bots ?? []) {
    const botRecord = bot as unknown as Record<string, unknown>
    compactRecordText(botRecord, 'roleLabel', cap, true)
    compactRecordText(botRecord, 'chatLastAsked', cap)
    for (const worker of bot.activeWorkers ?? []) {
      const workerRecord = worker as unknown as Record<string, unknown>
      compactRecordText(workerRecord, 'title', cap, true)
      compactRecordText(workerRecord, 'workspaceLabel', cap, true)
      for (const key of ['progressHint', 'toolInput', 'lastMessage', 'failureSummary', 'itemTitle', 'currentTool']) {
        compactRecordText(workerRecord, key, cap)
      }
      for (const child of worker.children ?? []) {
        const childRecord = child as unknown as Record<string, unknown>
        compactRecordText(childRecord, 'name', cap, true)
        compactRecordText(childRecord, 'toolInput', cap)
      }
    }
  }
  for (const item of snapshot.items ?? []) {
    const itemRecord = item as unknown as Record<string, unknown>
    compactRecordText(itemRecord, 'title', cap, true)
    compactRecordText(itemRecord, 'nextStepLabel', cap, true)
    compactRecordText(itemRecord, 'ownerBotName', cap, true)
    for (const key of [
      'waitingReason',
      'waitText',
      'question',
      'questionPreview',
      'description',
      'doneMeans',
      'lastWorkerState'
    ]) {
      compactRecordText(itemRecord, key, cap)
    }
  }
}

function stripWorkerSecondaryFields(snapshot: TelemetrySnapshot): void {
  for (const bot of snapshot.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      const record = worker as unknown as Record<string, unknown>
      for (const key of [
        'children',
        'usage',
        'toolLog',
        'rounds',
        'tokens',
        'toolInput',
        'currentTool',
        'lastMessage',
        'failureSummary',
        'attentionCategories',
        'prompt',
        'handle',
        'terminal',
        'hostDetail',
        'worktreeBranch',
        'worktreeIdentityKey',
        'worktreeExists'
      ]) {
        delete record[key]
      }
    }
  }
}

function stripBotSecondaryFields(snapshot: TelemetrySnapshot): void {
  for (const bot of snapshot.bots ?? []) {
    const record = bot as unknown as Record<string, unknown>
    for (const key of [
      'chatLastAsked',
      'latestChat',
      'linked',
      'hostDetail',
      'launchModel',
      'launchEffort',
      'effort',
      'effortSource',
      'rawAgent',
      'modelStatus',
      'modelContextLimit',
      'chatTokens',
      'chatUsageId',
      'chatTelemetryAvailable',
      'chatLastActivityAtMs',
      'chatScopeLabel',
      'hasLocalTelemetry',
      'lastActivityAtMs',
      'lastActivityAt',
      'liveProvider'
    ]) {
      delete record[key]
    }
  }
}

function pruneItemsToFit(snapshot: TelemetrySnapshot, maxBytes: number): void {
  const original = snapshot.items
  if (!Array.isArray(original) || original.length <= 1) return
  const ordered = [...original].sort(
    (a, b) =>
      (ITEM_COMPACTION_PRIORITY[a.status] ?? 9) - (ITEM_COMPACTION_PRIORITY[b.status] ?? 9) ||
      (Number.isFinite(b.updatedAtMs) ? b.updatedAtMs : 0) -
        (Number.isFinite(a.updatedAtMs) ? a.updatedAtMs : 0) ||
      a.number - b.number
  )
  let low = 0
  let high = ordered.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    const keep = new Set(ordered.slice(0, middle))
    snapshot.items = original.filter((item) => keep.has(item))
    if (snapshotBytesOf(snapshot) <= maxBytes) low = middle
    else high = middle - 1
  }
  const keep = new Set(ordered.slice(0, low))
  snapshot.items = original.filter((item) => keep.has(item))
}

function minimizeSnapshotShell(snapshot: TelemetrySnapshot): void {
  snapshot.sessionBots = {}
  snapshot.edges = []
  delete snapshot.activityFeed
  delete snapshot.diagnostics
  snapshot.bots = (snapshot.bots ?? []).map((bot) => ({
    id: bot.id,
    folder: bot.folder,
    name: bot.name,
    roleLabel: bot.roleLabel,
    agent: bot.agent,
    modelLabel: bot.modelLabel,
    avatar: bot.avatar,
    accentHex: bot.accentHex,
    liveState: bot.liveState,
    activeChatsCount: bot.activeChatsCount,
    activeWorkers: (bot.activeWorkers ?? []).map((worker) => ({
      dispatchId: worker.dispatchId,
      taskId: worker.taskId,
      parentBotId: worker.parentBotId,
      parentBotName: worker.parentBotName,
      agent: worker.agent,
      agentIconSrc: worker.agentIconSrc,
      modelLabel: worker.modelLabel,
      host: worker.host,
      workspaceLabel: worker.workspaceLabel,
      state: worker.state,
      startedAtMs: worker.startedAtMs,
      ...(worker.kind ? { kind: worker.kind } : {}),
      ...(worker.homeChat === true ? { homeChat: true } : {}),
      ...(worker.creatorSessionId ? { creatorSessionId: worker.creatorSessionId } : {}),
      ...(worker.title ? { title: worker.title } : {}),
      ...(worker.chatId ? { chatId: worker.chatId } : {})
    })),
    openItemsCount: bot.openItemsCount,
    needsYouCount: bot.needsYouCount,
    ...(bot.hostId ? { hostId: bot.hostId } : {}),
    ...(bot.hostKind ? { hostKind: bot.hostKind } : {}),
    ...(bot.hostEnvironment ? { hostEnvironment: bot.hostEnvironment } : {}),
    ...(bot.paused === true ? { paused: true } : {})
  }))
  snapshot.items = (snapshot.items ?? []).map((item) => ({
    number: item.number,
    title: item.title,
    ownerBotId: item.ownerBotId,
    ownerBotName: item.ownerBotName,
    currentStage: item.currentStage,
    nextStepLabel: item.nextStepLabel,
    status: item.status,
    progressPct: item.progressPct,
    linkedDispatches: item.linkedDispatches ?? [],
    updatedAtMs: item.updatedAtMs,
    ...(item.questionPreview ? { questionPreview: item.questionPreview } : {}),
    ...(item.chatId ? { chatId: item.chatId } : {})
  }))
}

function pruneBotsToFit(snapshot: TelemetrySnapshot, maxBytes: number): void {
  const original = snapshot.bots ?? []
  if (original.length <= 1) return
  const ordered = [...original].sort((a, b) => {
    const score = (bot: BotNode): number =>
      (bot.needsYouCount > 0 ? 0 : 1e12) +
      (bot.activeWorkers.length > 0 ? 0 : 1e11) +
      (bot.liveState !== 'idle' ? 0 : 1e10) -
      (bot.lastActivityAtMs ?? 0)
    return score(a) - score(b) || a.id.localeCompare(b.id)
  })
  let low = 1
  let high = ordered.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    const keep = new Set(ordered.slice(0, middle))
    snapshot.bots = original.filter((bot) => keep.has(bot))
    const keptIds = new Set(snapshot.bots.map((bot) => bot.id))
    snapshot.items = (snapshot.items ?? []).filter((item) => keptIds.has(item.ownerBotId))
    if (snapshotBytesOf(snapshot) <= maxBytes) low = middle
    else high = middle - 1
  }
  const keep = new Set(ordered.slice(0, low))
  snapshot.bots = original.filter((bot) => keep.has(bot))
  const keptIds = new Set(snapshot.bots.map((bot) => bot.id))
  snapshot.items = (snapshot.items ?? []).filter((item) => keptIds.has(item.ownerBotId))
}

export function compactSnapshotToHardBudget(
  snapshot: TelemetrySnapshot,
  maxBytes: number,
  goalBytes: number
): SnapshotBudgetResult {
  const next = JSON.parse(JSON.stringify(snapshot)) as TelemetrySnapshot
  let bytes = snapshotBytesOf(next)
  const done = (): SnapshotBudgetResult => ({
    snapshot: next,
    bytes,
    compacted: true,
    withinBudget: bytes <= maxBytes
  })
  if (bytes <= goalBytes) return done()
  const step = (mutate: () => void): boolean => {
    mutate()
    bytes = snapshotBytesOf(next)
    return bytes <= goalBytes
  }
  if (step(() => pruneTaskChecklistsToFit(next, goalBytes))) return done()
  if (step(() => stripWorkerOverviewCopies(next))) return done()
  if (step(() => shrinkBotAvatars(next.bots, 24))) return done()
  if (step(() => trimSessionBotsTo(next, 24))) return done()
  if (step(() => trimActivityFeedTo(next, 2))) return done()
  if (step(() => trimToolLogsTo(next, 0))) return done()
  if (step(() => trimTimelineNodesTo(next, 2))) return done()
  if (step(() => trimEdgesTo(next, 100))) return done()
  if (step(() => stripItemLightFields(next))) return done()
  if (step(() => compactTextsTo(next, 48))) return done()
  if (step(() => trimItemUsageRoundsTo(next, 8))) return done()
  if (step(() => trimWorkerRoundsTo(next, 8))) return done()
  if (step(() => shrinkBotAvatars(next.bots, 16))) return done()
  if (step(() => trimSessionBotsTo(next, 8))) return done()
  if (step(() => trimTimelineNodesTo(next, 0))) return done()
  if (step(() => compactTextsTo(next, 32))) return done()
  if (step(() => trimItemUsageRoundsTo(next, 4))) return done()
  if (step(() => trimWorkerRoundsTo(next, 4))) return done()
  if (step(() => pruneItemsToFit(next, maxBytes))) return done()
  if (step(() => trimItemUsageRoundsTo(next, 0))) return done()
  if (step(() => trimWorkerRoundsTo(next, 0))) return done()
  if (step(() => stripWorkerSecondaryFields(next))) return done()
  if (step(() => stripBotSecondaryFields(next))) return done()
  if (step(() => trimActivityFeedTo(next, 0))) return done()
  if (step(() => trimWarningsTo(next, 8))) return done()
  if (step(() => trimSessionBotsTo(next, 0))) return done()
  if (step(() => trimEdgesTo(next, 0))) return done()
  if (step(() => compactTextsTo(next, 16))) return done()
  if (step(() => trimAllRoundSeriesTo(next, 8))) return done()
  if (step(() => trimAllRoundSeriesTo(next, 4))) return done()
  if (step(() => trimAllRoundSeriesTo(next, 1))) return done()
  if (step(() => minimizeSnapshotShell(next))) return done()
  if (step(() => pruneItemsToFit(next, maxBytes))) return done()
  if (step(() => pruneBotsToFit(next, maxBytes))) return done()
  return done()
}
