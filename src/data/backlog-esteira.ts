// Backlog da esteira: itens `planned` sem worker ativo entram automaticamente e qualquer
// item aberto pode ser estacionado manualmente em localStorage (sem escrita no bot).
// Browser-safe.
import type { BotNode, TaskFlowItem } from '../types'
import type { StorageLike } from './bot-view'
import { itemCompositeKey } from './view-helpers'

export const BACKLOG_STORAGE_KEY = 'team-flow-cockpit:backlog:v1'
export const BACKLOG_ACTIVE_OVERRIDES_STORAGE_KEY =
  'team-flow-cockpit:backlog-active-overrides:v1'

export type BacklogKind = 'planned' | 'stalled'

export interface BacklogState {
  /** Chaves de itens movidos manualmente para o Backlog. */
  stalled: Set<string>
  /** Chaves de itens `planned` trazidos manualmente para Ativos (override local). */
  activeOverrides: Set<string>
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis === 'undefined') return null
    const candidate = (globalThis as { localStorage?: StorageLike }).localStorage
    if (
      !candidate ||
      typeof candidate.getItem !== 'function' ||
      typeof candidate.setItem !== 'function'
    ) {
      return null
    }
    return candidate
  } catch {
    return null
  }
}

function normalizeStatusValue(status: unknown): string {
  return String(status ?? '')
    .trim()
    .toLowerCase()
}

function parseStoredKeys(raw: string | null): Set<string> {
  if (!raw) return new Set()
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    const keys = new Set<string>()
    for (const value of parsed) {
      if (typeof value !== 'string') continue
      const clean = value.trim()
      if (clean) keys.add(clean)
    }
    return keys
  } catch {
    return new Set()
  }
}

function readStoredKeys(key: string, storage?: StorageLike | null): Set<string> {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return new Set()
  try {
    return parseStoredKeys(target.getItem(key))
  } catch {
    return new Set()
  }
}

export function loadBacklogState(storage?: StorageLike | null): BacklogState {
  return {
    stalled: readStoredKeys(BACKLOG_STORAGE_KEY, storage),
    activeOverrides: readStoredKeys(BACKLOG_ACTIVE_OVERRIDES_STORAGE_KEY, storage)
  }
}

export function saveBacklogState(
  state: Pick<BacklogState, 'stalled' | 'activeOverrides'>,
  storage?: StorageLike | null
): boolean {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return false
  try {
    target.setItem(BACKLOG_STORAGE_KEY, JSON.stringify([...state.stalled].sort()))
    target.setItem(
      BACKLOG_ACTIVE_OVERRIDES_STORAGE_KEY,
      JSON.stringify([...state.activeOverrides].sort())
    )
    return true
  } catch {
    return false
  }
}

/** Chave estável do item (host + bot dono + número), a mesma de `data-open-item`. */
export function backlogKeyFor(
  item: Pick<TaskFlowItem, 'number' | 'ownerBotId' | 'linkedWorkspaceHostId'>,
  bots: ReadonlyArray<Pick<BotNode, 'id' | 'hostKind' | 'hostId'>>
): string {
  return itemCompositeKey(item, bots)
}

export interface BacklogDecision {
  inBacklog: boolean
  kind: BacklogKind | null
  /** `true` quando o item entrou só por ser `planned` nativo (sem estacionamento manual). */
  auto: boolean
  /** `true` quando é `planned` e foi trazido para Ativos por override local. */
  overridden: boolean
}

export interface BacklogDecisionInput {
  status: TaskFlowItem['status'] | string
  key: string
  activeWorkerNow: boolean
}

/** Decide se o item aberto fica em Backlog, em Ativos, ou já está finalizado. */
export function decideBacklogPlacement(
  input: BacklogDecisionInput,
  state: Pick<BacklogState, 'stalled' | 'activeOverrides'>
): BacklogDecision {
  const status = normalizeStatusValue(input.status)
  const empty: BacklogDecision = { inBacklog: false, kind: null, auto: false, overridden: false }
  if (status === 'done' || status === 'canceled' || status === 'cancelled') return empty
  if (status === 'needs-you') return empty
  if (input.activeWorkerNow) return empty
  if (status === 'planned' && state.activeOverrides.has(input.key)) {
    return { inBacklog: false, kind: null, auto: false, overridden: true }
  }
  if (state.stalled.has(input.key)) {
    return { inBacklog: true, kind: status === 'planned' ? 'planned' : 'stalled', auto: false, overridden: false }
  }
  if (status === 'planned') {
    return { inBacklog: true, kind: 'planned', auto: true, overridden: false }
  }
  return empty
}

export interface BacklogReconcileEntry {
  key: string
  status: string
  activeWorkerNow: boolean
}

/**
 * Limpa o storage: item fechado, ausente do snapshot, `needs-you` ou com worker ativo
 * volta automaticamente para Ativos; override de `planned` deixa de valer fora de `planned`.
 */
export function reconcileBacklogState(
  state: Pick<BacklogState, 'stalled' | 'activeOverrides'>,
  entries: readonly BacklogReconcileEntry[]
): boolean {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]))
  let changed = false
  for (const key of [...state.stalled]) {
    const entry = byKey.get(key)
    if (!entry) {
      state.stalled.delete(key)
      changed = true
      continue
    }
    const status = normalizeStatusValue(entry.status)
    const closed = status === 'done' || status === 'canceled' || status === 'cancelled'
    if (closed || status === 'needs-you' || entry.activeWorkerNow) {
      state.stalled.delete(key)
      changed = true
    }
  }
  for (const key of [...state.activeOverrides]) {
    const entry = byKey.get(key)
    if (!entry || normalizeStatusValue(entry.status) !== 'planned') {
      state.activeOverrides.delete(key)
      changed = true
    }
  }
  return changed
}

/** Move o item para o Backlog (some de Ativos; remove eventual override de `planned`). */
export function moveItemToBacklog(
  state: Pick<BacklogState, 'stalled' | 'activeOverrides'>,
  key: string
): boolean {
  const hadOverride = state.activeOverrides.delete(key)
  const hadStalled = state.stalled.has(key)
  state.stalled.add(key)
  return hadOverride || !hadStalled
}

/** Traz o item para Ativos; `planned` nativo recebe override local para continuar visível. */
export function bringItemToActive(
  state: Pick<BacklogState, 'stalled' | 'activeOverrides'>,
  key: string,
  status: string
): boolean {
  const hadStalled = state.stalled.delete(key)
  if (normalizeStatusValue(status) === 'planned') {
    if (!state.activeOverrides.has(key)) {
      state.activeOverrides.add(key)
      return true
    }
    return hadStalled
  }
  const hadOverride = state.activeOverrides.delete(key)
  return hadStalled || hadOverride
}
