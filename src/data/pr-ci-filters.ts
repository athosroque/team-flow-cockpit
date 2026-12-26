import type { BotNode, PrCiFilter, TaskFlowItem, WorkerExecution } from '../types'
import { itemCompositeKey } from './view-helpers'

export type PrCiClassification = 'failing' | 'ready' | 'pending' | 'no-pr' | 'closed' | 'unknown'

export interface PrCiContext {
  activeWorkingItemKeys?: ReadonlySet<string>
  permissionBlockedItemKeys?: ReadonlySet<string>
  bots?: readonly BotNode[]
}

const FAILING_CHECKS: ReadonlySet<string> = new Set([
  'failure',
  'failed',
  'failing',
  'error',
  'timed_out',
  'action_required'
])

const PENDING_CHECKS: ReadonlySet<string> = new Set([
  'pending',
  'queued',
  'in_progress',
  'running',
  'waiting',
  'requested'
])

const PASSING_CHECKS: ReadonlySet<string> = new Set(['success', 'succeeded', 'passed', 'passing'])

const ACTIVE_LAST_WORKER_STATES: ReadonlySet<string> = new Set([
  'working',
  'reviewing',
  'running'
])

const PERMISSION_LAST_WORKER_STATES: ReadonlySet<string> = new Set([
  'permission',
  'permission_blocked',
  'permission-blocked',
  'blocked'
])

const VALID_PR_URL = /^https?:\/\/\S+$/i
const GITHUB_PR_URL =
  /^https:\/\/github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/pull\/(\d+)\/?$/
const CONFLICT_CHANGES_PATTERN =
  /(?:^|[^\p{L}\p{N}])(conflict|conflito|merge conflict|changes requested|mudan[çc]as solicitadas|altera[çc][õo]es solicitadas|n[ãa]o merge[áa]vel|not mergeable)(?=$|[^\p{L}\p{N}])/iu

function normalizeLower(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

function sameNonEmpty(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = (a ?? '').trim()
  const right = (b ?? '').trim()
  return left !== '' && left === right
}

function hasValidPrUrl(url: unknown): boolean {
  return typeof url === 'string' && VALID_PR_URL.test(url.trim())
}

function hasValidPr(item: TaskFlowItem): boolean {
  return (
    hasValidPrUrl(item.linkedPrUrl) ||
    (typeof item.linkedPrNumber === 'number' && Number.isFinite(item.linkedPrNumber))
  )
}

function addFallbackKey(keys: Set<string>, owner: string | null | undefined, number: number): void {
  const clean = (owner ?? '').trim()
  if (clean) keys.add(`${clean}#${number}`)
}

function itemKeysFor(item: TaskFlowItem, bots: readonly BotNode[]): string[] {
  const keys = new Set<string>()
  keys.add(
    itemCompositeKey(
      {
        number: item.number,
        ownerBotId: item.ownerBotId,
        linkedWorkspaceHostId: item.linkedWorkspaceHostId
      },
      bots
    )
  )
  addFallbackKey(keys, item.ownerBotId, item.number)
  addFallbackKey(keys, item.ownerBotName, item.number)
  return Array.from(keys)
}

function workerItemKeys(
  worker: WorkerExecution,
  bot: BotNode,
  bots: readonly BotNode[],
  itemNumber: number
): string[] {
  const keys = new Set<string>()
  const ownerIds = new Set<string>()
  const ownerNames = new Set<string>()
  for (const value of [worker.parentBotId, bot.id]) {
    const clean = (value ?? '').trim()
    if (clean) ownerIds.add(clean)
  }
  for (const value of [worker.parentBotName, bot.name]) {
    const clean = (value ?? '').trim()
    if (clean) ownerNames.add(clean)
  }
  for (const ownerId of ownerIds) {
    keys.add(
      itemCompositeKey(
        { number: itemNumber, ownerBotId: ownerId, linkedWorkspaceHostId: undefined },
        bots
      )
    )
    keys.add(`${ownerId}#${itemNumber}`)
  }
  for (const ownerName of ownerNames) {
    keys.add(`${ownerName}#${itemNumber}`)
  }
  return Array.from(keys)
}

function isPermissionBlockedWorker(worker: WorkerExecution): boolean {
  if (worker.permissionBlocked === true) return true
  return normalizeLower(String(worker.state ?? '')) === 'permission'
}

function isActiveWorkingWorker(worker: WorkerExecution): boolean {
  if (isPermissionBlockedWorker(worker)) return false
  const state = normalizeLower(String(worker.state ?? ''))
  return state === 'working' || state === 'reviewing'
}

export function buildPrCiContext(
  bots: readonly BotNode[],
  items?: readonly TaskFlowItem[]
): PrCiContext {
  const activeWorkingItemKeys = new Set<string>()
  const permissionBlockedItemKeys = new Set<string>()

  const recordWorkerState = (keys: readonly string[], worker: WorkerExecution): void => {
    if (isPermissionBlockedWorker(worker)) {
      for (const key of keys) permissionBlockedItemKeys.add(key)
    }
    if (isActiveWorkingWorker(worker)) {
      for (const key of keys) activeWorkingItemKeys.add(key)
    }
  }

  for (const bot of bots) {
    for (const worker of bot.activeWorkers ?? []) {
      const itemNumber = worker.itemNumber
      if (typeof itemNumber === 'number' && Number.isFinite(itemNumber)) {
        recordWorkerState(workerItemKeys(worker, bot, bots, itemNumber), worker)
      }
    }
  }

  if (items && items.length > 0) {
    const workersByDispatch = new Map<string, WorkerExecution>()
    for (const bot of bots) {
      for (const worker of bot.activeWorkers ?? []) {
        if (worker.dispatchId) workersByDispatch.set(worker.dispatchId, worker)
      }
    }
    for (const item of items) {
      const matched: WorkerExecution[] = []
      for (const dispatchId of item.linkedDispatches ?? []) {
        const worker = workersByDispatch.get(dispatchId)
        if (worker && !matched.includes(worker)) matched.push(worker)
      }
      for (const bot of bots) {
        for (const worker of bot.activeWorkers ?? []) {
          if (worker.itemNumber !== item.number) continue
          const ownerMatches =
            sameNonEmpty(worker.parentBotId, item.ownerBotId) ||
            sameNonEmpty(bot.id, item.ownerBotId) ||
            sameNonEmpty(worker.parentBotName, item.ownerBotName) ||
            sameNonEmpty(bot.name, item.ownerBotName)
          if (!ownerMatches) continue
          if (!matched.includes(worker)) matched.push(worker)
        }
      }
      if (matched.length === 0) continue
      const keys = itemKeysFor(item, bots)
      for (const worker of matched) recordWorkerState(keys, worker)
    }
  }

  return { activeWorkingItemKeys, permissionBlockedItemKeys, bots }
}

function hasAnyKey(
  keys: ReadonlySet<string> | undefined,
  candidates: readonly string[]
): boolean {
  if (!keys || keys.size === 0) return false
  return candidates.some((key) => keys.has(key))
}

function hasConflictOrChangesRequested(item: TaskFlowItem): boolean {
  const text = [item.waitText, item.fullWaitText, item.waitingReason, item.question]
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .join('\n')
  return CONFLICT_CHANGES_PATTERN.test(text)
}

export function classifyItemPrCi(
  item: TaskFlowItem,
  context?: PrCiContext
): PrCiClassification {
  const prState = normalizeLower(item.linkedPrState)
  const isClosedOrMerged = prState === 'merged' || prState === 'closed'
  const isDraft = prState === 'draft'
  const isExplicitlyOpen = prState === 'open' || prState === 'opened'

  if (item.status === 'done' || isClosedOrMerged) return 'closed'
  if (!hasValidPr(item)) return 'no-pr'
  if (isDraft) return 'unknown'

  const checks = normalizeLower(item.linkedPrChecks)
  if (FAILING_CHECKS.has(checks)) return 'failing'
  if (PENDING_CHECKS.has(checks)) return 'pending'
  if (!PASSING_CHECKS.has(checks)) return 'unknown'

  if (item.status === 'needs-you') return 'unknown'
  if (!hasValidPrUrl(item.linkedPrUrl)) return 'unknown'
  if (!isExplicitlyOpen) return 'unknown'

  const bots = context?.bots ?? []
  const keys = itemKeysFor(item, bots)
  if (hasAnyKey(context?.activeWorkingItemKeys, keys)) return 'unknown'
  if (hasAnyKey(context?.permissionBlockedItemKeys, keys)) return 'unknown'

  const lastWorkerState = normalizeLower(item.lastWorkerState)
  if (
    ACTIVE_LAST_WORKER_STATES.has(lastWorkerState) ||
    PERMISSION_LAST_WORKER_STATES.has(lastWorkerState)
  ) {
    return 'unknown'
  }

  if (hasConflictOrChangesRequested(item)) return 'unknown'

  return 'ready'
}

export function matchesPrCiFilter(
  item: TaskFlowItem,
  filter: PrCiFilter,
  context?: PrCiContext
): boolean {
  if (filter === 'all') return true
  return classifyItemPrCi(item, context) === filter
}

export function countPrCiFilters(
  items: readonly TaskFlowItem[],
  context?: PrCiContext
): Record<PrCiFilter, number> {
  const counts: Record<PrCiFilter, number> = {
    all: items.length,
    failing: 0,
    ready: 0,
    pending: 0,
    'no-pr': 0
  }
  for (const item of items) {
    const classification = classifyItemPrCi(item, context)
    if (classification === 'failing') counts.failing += 1
    else if (classification === 'ready') counts.ready += 1
    else if (classification === 'pending') counts.pending += 1
    else if (classification === 'no-pr') counts['no-pr'] += 1
  }
  return counts
}

export function prChecksUrlFor(prUrl: string | null | undefined): string | null {
  if (typeof prUrl !== 'string') return null
  const clean = prUrl.trim()
  if (!clean) return null
  const match = GITHUB_PR_URL.exec(clean)
  if (!match) return null
  const owner = match[1] ?? ''
  const repo = match[2] ?? ''
  if (
    !owner ||
    !repo ||
    owner === '.' ||
    repo === '.' ||
    owner.includes('..') ||
    repo.includes('..')
  ) {
    return null
  }
  return `${clean.replace(/\/$/, '')}/checks`
}

export type PrChecksHealth = 'passed' | 'pending' | 'failing' | 'none'

export interface PrChecksDisplay {
  /** Estado normalizado do PR (`merged`/`closed`/`open`/`draft`/`none`). */
  prState: 'merged' | 'closed' | 'open' | 'draft' | 'none'
  merged: boolean
  closed: boolean
  health: PrChecksHealth
  /** `true` quando `pending` residual de PR já mergeado foi normalizado para aprovado. */
  normalizedPending: boolean
  rawChecks?: string
}

function prStateKey(state?: string | null): PrChecksDisplay['prState'] {
  const value = normalizeLower(state)
  if (value === 'merged' || value === 'mergeado') return 'merged'
  if (value === 'closed' || value === 'fechado') return 'closed'
  if (value === 'open' || value === 'opened' || value === 'aberto') return 'open'
  if (value === 'draft' || value === 'rascunho') return 'draft'
  return 'none'
}

/**
 * Estado coerente de checks de CI: PR `MERGED`/`closed` nunca fica com
 * `pending` residual; sem falha explícita vira aprovado. PR aberto preserva falha/pending reais.
 */
export function resolvePrChecksDisplay(
  prState?: string | null,
  checks?: string | null
): PrChecksDisplay {
  const state = prStateKey(prState)
  const merged = state === 'merged'
  const closed = state === 'closed'
  const raw = normalizeLower(checks)
  let health: PrChecksHealth
  let normalizedPending = false
  if (raw && FAILING_CHECKS.has(raw)) {
    health = 'failing'
  } else if (raw && PENDING_CHECKS.has(raw)) {
    if (merged) {
      health = 'passed'
      normalizedPending = true
    } else if (closed) {
      health = 'none'
      normalizedPending = true
    } else {
      health = 'pending'
    }
  } else if (raw && PASSING_CHECKS.has(raw)) {
    health = 'passed'
  } else if (merged) {
    health = 'passed'
  } else {
    health = 'none'
  }
  return {
    prState: state,
    merged,
    closed,
    health,
    normalizedPending,
    ...(raw ? { rawChecks: raw } : {})
  }
}

/** Checks coerentes a partir dos campos do item/PR (`linkedPrState`/`linkedPrChecks`). */
export function resolveItemPrChecksDisplay(
  item: Pick<TaskFlowItem, 'linkedPrState' | 'linkedPrChecks'>
): PrChecksDisplay {
  return resolvePrChecksDisplay(item.linkedPrState, item.linkedPrChecks)
}
