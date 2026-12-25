// Resolucao deterministica de rotulos amigaveis e vinculos do subcard:
// Worker #N (mantendo o dispatchId ctx_... intacto), item vinculado (direto ou pelo
// grafo deterministico de handoffs) e pilula compacta de status/estagio de revisao.
import type { TaskFlowItem, TelemetrySnapshot, WorkerExecution } from '../types'
import { prLabelForItem, stageLongLabel, taskStatusLabel, translatePrChecks } from './view-helpers'

export const TECHNICAL_ID_COPY_PREFIX = 'Copiar ID técnico: '

export type ReviewStatusTone =
  | 'st-work'
  | 'st-rev'
  | 'st-needs'
  | 'st-done'
  | 'st-error'
  | 'st-wait'
  | 'st-idle'

export interface ReviewStatusPill {
  label: string
  tone: ReviewStatusTone
  title: string
}

export interface WorkerOrdinalIndex {
  byDispatchId: Map<string, number>
  byLowerDispatchId: Map<string, number>
}

export interface WorkerLabelOptions {
  /** `true` quando o chat de handoff esta vinculado a um item pelo grafo deterministico. */
  linkedItem?: boolean
}

function isSessionExecution(worker: Pick<WorkerExecution, 'kind' | 'dispatchId'>): boolean {
  return worker.kind === 'session' || (worker.dispatchId ?? '').startsWith('session:')
}

function normalizeId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function addUniqueId(list: string[], seen: Set<string>, value: unknown): void {
  const id = normalizeId(value)
  if (!id) return
  const lower = id.toLowerCase()
  if (seen.has(lower)) return
  seen.add(lower)
  list.push(id)
}

function itemDispatchIds(item: TaskFlowItem): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  for (const id of item.linkedDispatches ?? []) addUniqueId(ids, seen, id)
  for (const id of Object.keys(item.usage?.dispatches ?? {})) addUniqueId(ids, seen, id)
  for (const node of item.timelineNodes ?? []) {
    if (node.kind === 'worker') addUniqueId(ids, seen, node.dispatchId)
  }
  for (const session of item.usage?.delegatedSessions ?? []) {
    for (const id of session.workerDispatchIds ?? []) addUniqueId(ids, seen, id)
  }
  return ids
}

function dispatchStartMs(
  item: TaskFlowItem,
  dispatchId: string,
  activeStartedAt: ReadonlyMap<string, number>
): number | undefined {
  const usage = item.usage?.dispatches?.[dispatchId]
  if (
    usage &&
    typeof usage.dispatchedAtMs === 'number' &&
    Number.isFinite(usage.dispatchedAtMs) &&
    usage.dispatchedAtMs > 0
  ) {
    return usage.dispatchedAtMs
  }
  const node = (item.timelineNodes ?? []).find(
    (candidate) => candidate.kind === 'worker' && candidate.dispatchId === dispatchId
  )
  if (
    node &&
    typeof node.timestampMs === 'number' &&
    Number.isFinite(node.timestampMs) &&
    node.timestampMs > 0
  ) {
    return node.timestampMs
  }
  const active = activeStartedAt.get(dispatchId.toLowerCase())
  if (typeof active === 'number' && Number.isFinite(active) && active > 0) return active
  return undefined
}

function compareChronological(
  a: { id: string; order: number; at: number | undefined },
  b: { id: string; order: number; at: number | undefined }
): number {
  const aHas = typeof a.at === 'number' && Number.isFinite(a.at)
  const bHas = typeof b.at === 'number' && Number.isFinite(b.at)
  if (aHas && bHas && a.at !== b.at) return (a.at as number) - (b.at as number)
  if (aHas !== bHas) return aHas ? -1 : 1
  if (a.order !== b.order) return a.order - b.order
  return a.id.localeCompare(b.id)
}

function setOrdinal(index: WorkerOrdinalIndex, dispatchId: string, ordinal: number): void {
  const id = normalizeId(dispatchId)
  if (!id) return
  const lower = id.toLowerCase()
  if (index.byLowerDispatchId.has(lower)) return
  index.byDispatchId.set(id, ordinal)
  index.byLowerDispatchId.set(lower, ordinal)
}

/**
 * Numeracao deterministica por ordem cronologica dentro do item (workers vinculados
 * direta ou indiretamente pelo grafo) e, para workers sem item, dentro do proprio bot.
 * O dispatchId nunca e alterado; ele segue como chave interna/copia tecnica.
 */
export function buildWorkerOrdinalIndex(
  snapshot: TelemetrySnapshot | null | undefined,
  extraItems: readonly TaskFlowItem[] = []
): WorkerOrdinalIndex {
  const index: WorkerOrdinalIndex = {
    byDispatchId: new Map(),
    byLowerDispatchId: new Map()
  }
  if (!snapshot) return index
  const activeStartedAt = new Map<string, number>()
  for (const bot of snapshot.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      const id = normalizeId(worker.dispatchId)
      if (!id) continue
      if (
        typeof worker.startedAtMs === 'number' &&
        Number.isFinite(worker.startedAtMs) &&
        worker.startedAtMs > 0
      ) {
        activeStartedAt.set(id.toLowerCase(), worker.startedAtMs)
      }
    }
  }
  const items = [...(snapshot.items ?? []), ...extraItems]
    .slice()
    .sort((a, b) => a.number - b.number || a.ownerBotId.localeCompare(b.ownerBotId))
  for (const item of items) {
    const itemIds = itemDispatchIds(item)
    const seenItemIds = new Set(itemIds.map((id) => id.toLowerCase()))
    for (const bot of snapshot.bots ?? []) {
      for (const worker of bot.activeWorkers ?? []) {
        if (isSessionExecution(worker) || worker.itemNumber !== item.number) continue
        if (worker.parentBotId !== item.ownerBotId && bot.id !== item.ownerBotId) continue
        const id = normalizeId(worker.dispatchId)
        if (!id || seenItemIds.has(id.toLowerCase())) continue
        seenItemIds.add(id.toLowerCase())
        itemIds.push(id)
      }
    }
    const ids = itemIds.filter((id) => !id.toLowerCase().startsWith('session:'))
    if (ids.length === 0) continue
    const ordered = ids
      .map((id, order) => ({
        id,
        order,
        at: dispatchStartMs(item, id, activeStartedAt)
      }))
      .sort(compareChronological)
    ordered.forEach((entry, position) => setOrdinal(index, entry.id, position + 1))
  }
  const bots = (snapshot.bots ?? []).slice().sort((a, b) => a.id.localeCompare(b.id))
  for (const bot of bots) {
    const unlinked = (bot.activeWorkers ?? [])
      .filter((worker) => {
        if (isSessionExecution(worker)) return false
        const id = normalizeId(worker.dispatchId)
        if (!id) return false
        return !index.byLowerDispatchId.has(id.toLowerCase())
      })
      .slice()
      .sort((a, b) => {
        const aAt =
          typeof a.startedAtMs === 'number' && Number.isFinite(a.startedAtMs) && a.startedAtMs > 0
            ? a.startedAtMs
            : Number.POSITIVE_INFINITY
        const bAt =
          typeof b.startedAtMs === 'number' && Number.isFinite(b.startedAtMs) && b.startedAtMs > 0
            ? b.startedAtMs
            : Number.POSITIVE_INFINITY
        if (aAt !== bAt) return aAt - bAt
        return a.dispatchId.localeCompare(b.dispatchId)
      })
    unlinked.forEach((worker, position) => setOrdinal(index, worker.dispatchId, position + 1))
  }
  return index
}

export function workerOrdinalFor(
  index: WorkerOrdinalIndex | null | undefined,
  dispatchId: string | null | undefined
): number | undefined {
  if (!index) return undefined
  const id = normalizeId(dispatchId)
  if (!id) return undefined
  return index.byDispatchId.get(id) ?? index.byLowerDispatchId.get(id.toLowerCase())
}

/** Rotulo amigavel do subcard (`Worker #N` para workers; `Chat`/`Chat de handoff` para sessoes). */
export function friendlyWorkerLabel(
  worker: Pick<WorkerExecution, 'dispatchId' | 'kind'>,
  index: WorkerOrdinalIndex | null | undefined,
  options: WorkerLabelOptions = {}
): string {
  if (isSessionExecution(worker)) return options.linkedItem ? 'Chat de handoff' : 'Chat'
  const ordinal = workerOrdinalFor(index, worker.dispatchId)
  return `Worker #${ordinal ?? 1}`
}

/** Rotulo amigavel para um dispatch tecnico (`ctx_...`) em listas/metricas. */
export function friendlyDispatchLabel(
  dispatchId: string | null | undefined,
  index: WorkerOrdinalIndex | null | undefined
): string {
  const ordinal = workerOrdinalFor(index, dispatchId)
  return `Worker #${ordinal ?? 1}`
}

/** Tag unica do subcard de worker: `⚡ WORKER #N` (substitui `⚡ WORKER` + `⚙ Worker #N`). */
export function friendlyWorkerTag(
  worker: Pick<WorkerExecution, 'dispatchId' | 'kind'>,
  index: WorkerOrdinalIndex | null | undefined,
  tagPrefix = '⚡ WORKER'
): string {
  if (isSessionExecution(worker)) return tagPrefix
  return `${tagPrefix} #${workerOrdinalFor(index, worker.dispatchId) ?? 1}`
}

/** Fallback seguro para dispatch nao indexado: ID curto, nunca `Worker #1` inventado. */
export function shortDispatchFallbackId(dispatchId: string | null | undefined): string {
  const clean = normalizeId(dispatchId)
  if (!clean) return ''
  if (clean.length <= 10) return clean
  return `${clean.slice(0, 10)}…`
}

/**
 * Troca IDs tecnicos (`ctx_...`) no texto do Drawer por `Worker #N` somente quando o
 * ordinal existe no indice real; desconhecido mantem o ID curto (nunca `Worker #1`).
 */
export function humanizeDispatchText(
  text: string,
  index: WorkerOrdinalIndex | null | undefined
): string {
  return String(text ?? '').replace(
    /(^|[^A-Za-z0-9_])(?:(Worker|worker|WORKER)\s+)?(ctx_[A-Za-z0-9_-]+)/g,
    (match, lead: string, workerWord: string | undefined, id: string) => {
      const ordinal = workerOrdinalFor(index, id)
      if (ordinal !== undefined) return `${lead}Worker #${ordinal}`
      const shortId = shortDispatchFallbackId(id)
      return workerWord ? `${lead}${workerWord} ${shortId}` : `${lead}${shortId}`
    }
  )
}

export function technicalIdCopyTitle(dispatchId: string): string {
  return `${TECHNICAL_ID_COPY_PREFIX}${dispatchId}`
}

function sessionChatKey(worker: WorkerExecution): string {
  const chatId = normalizeId(worker.chatId).toLowerCase()
  if (chatId) return chatId
  const dispatchId = normalizeId(worker.dispatchId)
  const lastColon = dispatchId.lastIndexOf(':')
  return lastColon >= 0 ? dispatchId.slice(lastColon + 1).trim().toLowerCase() : ''
}

function itemMatchesWorkerDispatch(item: TaskFlowItem, dispatchIdLower: string): boolean {
  if (!dispatchIdLower) return false
  if ((item.linkedDispatches ?? []).some((id) => normalizeId(id).toLowerCase() === dispatchIdLower)) {
    return true
  }
  if (
    item.usage?.dispatches &&
    Object.keys(item.usage.dispatches).some((id) => id.trim().toLowerCase() === dispatchIdLower)
  ) {
    return true
  }
  if (
    (item.usage?.delegatedSessions ?? []).some((session) =>
      (session.workerDispatchIds ?? []).some(
        (id) => normalizeId(id).toLowerCase() === dispatchIdLower
      )
    )
  ) {
    return true
  }
  return (item.timelineNodes ?? []).some(
    (node) =>
      node.kind === 'worker' &&
      normalizeId(node.dispatchId).toLowerCase() === dispatchIdLower
  )
}

/**
 * Item vinculado ao subcard: direto (`worker.itemNumber`/`linkedDispatches`) ou pelo
 * grafo deterministico de handoffs (`usage.delegatedSessions` por sessao ou por
 * `workerDispatchIds`). Nunca inventa item quando nao ha vinculo real.
 */
export function resolveLinkedItemForWorker(
  worker: WorkerExecution,
  snapshot: TelemetrySnapshot | null | undefined
): TaskFlowItem | undefined {
  const items = snapshot?.items ?? []
  if (items.length === 0) return undefined
  if (!isSessionExecution(worker)) {
    if (worker.itemNumber != null) {
      const sameNumber = items.filter((item) => item.number === worker.itemNumber)
      const preferred =
        sameNumber.find((item) => item.ownerBotId === worker.parentBotId) ??
        (sameNumber.length === 1 ? sameNumber[0] : undefined)
      if (preferred) return preferred
    }
    const dispatchIdLower = normalizeId(worker.dispatchId).toLowerCase()
    const matches = items.filter((item) => itemMatchesWorkerDispatch(item, dispatchIdLower))
    if (matches.length === 0) return undefined
    matches.sort((a, b) => a.number - b.number || a.ownerBotId.localeCompare(b.ownerBotId))
    return matches[0]
  }
  const chatKey = sessionChatKey(worker)
  if (!chatKey) return undefined
  const matches = items.filter((item) =>
    (item.usage?.delegatedSessions ?? []).some(
      (session) => normalizeId(session.sessionId).toLowerCase() === chatKey
    )
  )
  if (matches.length === 0) return undefined
  matches.sort((a, b) => a.number - b.number || a.ownerBotId.localeCompare(b.ownerBotId))
  return matches[0]
}

const FAILED_WORKER_RAW_STATES = new Set(['failed', 'errored', 'error', 'timeout', 'timed-out'])
const INTERRUPTED_WORKER_RAW_STATES = new Set([
  'stopped',
  'stop-unknown',
  'abandoned',
  'evicted',
  'interrupted'
])

function normalizeWorkerRawState(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
}

function normalizeReviewDetail(value: string | undefined): string | undefined {
  if (!value) return value
  return value.replace(/\b(?:in[_\s-]?progress)\b/gi, 'Executando')
}

function workerReviewOverride(
  worker: WorkerExecution
): { label: string; tone: ReviewStatusTone; detail?: string } | null {
  const attention = worker.attentionKind ?? 'ok'
  if (attention === 'permission' || worker.permissionBlocked === true) {
    return {
      label: '🔒 Permissão',
      tone: 'st-wait',
      detail: normalizeReviewDetail(worker.failureSummary)
    }
  }
  if (attention === 'credit') {
    return {
      label: '💳 Sem crédito',
      tone: 'st-wait',
      detail: normalizeReviewDetail(worker.failureSummary)
    }
  }
  const rawState = normalizeWorkerRawState(worker.rawState)
  const rawFailed = FAILED_WORKER_RAW_STATES.has(rawState)
  const rawInterrupted = INTERRUPTED_WORKER_RAW_STATES.has(rawState)
  const fatalError =
    worker.state === 'failed' ||
    rawFailed ||
    (attention === 'error' && !rawInterrupted)
  if (fatalError) {
    return {
      label: '⚠ Erro',
      tone: 'st-error',
      detail: normalizeReviewDetail(worker.failureSummary ?? (rawState || undefined))
    }
  }
  if (rawInterrupted || worker.interrupted === true) {
    return {
      label: '⏸ Interrompido',
      tone: 'st-wait',
      detail: normalizeReviewDetail(worker.failureSummary)
    }
  }
  return null
}

/** Pilula compacta de status/estagio de revisao derivada do estado real do item/PR e do worker. */
export function reviewStatusForItem(
  item: TaskFlowItem,
  worker?: Pick<
    WorkerExecution,
    'state' | 'rawState' | 'attentionKind' | 'permissionBlocked' | 'interrupted' | 'failureSummary'
  > | null
): ReviewStatusPill {
  const status = (item.status ?? '').trim().toLowerCase()
  const stage = item.currentStage
  const prState = (item.linkedPrState ?? '').trim().toLowerCase()
  const titleParts = [
    `Item #${item.number}: ${taskStatusLabel(item.status)}`,
    `Estágio: ${stageLongLabel(item.currentStage)}`
  ]
  const prLabel = prLabelForItem(item)
  if (prLabel) titleParts.push(prLabel)
  if (item.linkedPrChecks) {
    titleParts.push(`checks: ${translatePrChecks(item.linkedPrChecks)}`)
  }
  const baseTitle = titleParts.join(' · ')
  if (worker) {
    const override = workerReviewOverride(worker as WorkerExecution)
    if (override) {
      const detail = override.detail?.trim()
      return {
        label: override.label,
        tone: override.tone,
        title: detail
          ? `${baseTitle} · ${override.label}: ${detail}`
          : `${baseTitle} · ${override.label}`
      }
    }
  }
  const title = baseTitle
  if (prState === 'merged') {
    return { label: '✓ Aprovado', tone: 'st-done', title }
  }
  if (status === 'done') {
    return { label: '✓ Concluído', tone: 'st-done', title }
  }
  if (status === 'needs-you') {
    return { label: '⏳ Aguardando você', tone: 'st-needs', title }
  }
  if (status === 'blocked') {
    return { label: '⛔ Bloqueado', tone: 'st-error', title }
  }
  if (status === 'reviewing' || stage === 'auditor' || stage === 'review-local' || stage === 'integration') {
    return { label: '🔍 Em validação', tone: 'st-rev', title }
  }
  if (status === 'waiting') {
    return { label: '⏳ Aguardando', tone: 'st-wait', title }
  }
  if (status === 'planned') {
    return { label: '○ Planejado', tone: 'st-idle', title }
  }
  if (status === 'in-progress' || status === 'in_progress') {
    return { label: '⚙ Implementando', tone: 'st-work', title }
  }
  return { label: taskStatusLabel(item.status), tone: 'st-idle', title }
}
