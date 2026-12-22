// Kanban da esteira (Opção A): agrupamento puro pelos estágios reais do domínio e
// persistência segura do modo de visualização (Lista | Kanban). Browser-safe.
import type { FlowStage, TaskFlowItem } from '../types'
import type { StorageLike } from './bot-view'
import { stageLongLabel } from './view-helpers'

export type PipelineViewMode = 'list' | 'kanban' | 'activity'

export const PIPELINE_VIEW_STORAGE_KEY = 'team-flow-cockpit:pipeline-view:v1'
export const DEFAULT_PIPELINE_VIEW_MODE: PipelineViewMode = 'list'

/** Ordem real do funil de estágios do domínio (esquerda -> direita). */
export const KANBAN_STAGE_ORDER: readonly FlowStage[] = [
  'spec',
  'autor',
  'review-local',
  'auditor',
  'integration',
  'release',
  'human-gate'
]

export type KanbanStageTone = 'work' | 'review' | 'integration' | 'release' | 'gate' | 'neutral'

/** Cor semântica da coluna, derivada do estágio real (nunca de estágio inventado). */
export function kanbanStageTone(stage: string): KanbanStageTone {
  switch (stage) {
    case 'spec':
    case 'autor':
    case 'review-local':
      return 'work'
    case 'auditor':
      return 'review'
    case 'integration':
      return 'integration'
    case 'release':
      return 'release'
    case 'human-gate':
      return 'gate'
    default:
      return 'neutral'
  }
}

export interface KanbanStageColumn {
  /** Identidade estável da coluna para `data-dom-key` (estágios agrupados pelo rótulo). */
  id: string
  stage: FlowStage | string
  /** Estágios reais do domínio agrupados nesta coluna (ex.: spec + autor + review-local). */
  stages: string[]
  label: string
  tone: KanbanStageTone
  items: TaskFlowItem[]
  /** `true` quando a coluna está sem itens e não foi expandida manualmente. */
  collapsed: boolean
}

export interface GroupKanbanOptions {
  expandedEmptyColumns?: ReadonlySet<string>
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

export function normalizePipelineViewMode(value: unknown): PipelineViewMode {
  if (value === 'kanban') return 'kanban'
  if (value === 'activity') return 'activity'
  return 'list'
}

export function loadSavedPipelineViewMode(storage?: StorageLike | null): PipelineViewMode {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return DEFAULT_PIPELINE_VIEW_MODE
  try {
    return normalizePipelineViewMode(target.getItem(PIPELINE_VIEW_STORAGE_KEY))
  } catch {
    return DEFAULT_PIPELINE_VIEW_MODE
  }
}

export function savePipelineViewMode(
  mode: PipelineViewMode,
  storage?: StorageLike | null
): boolean {
  const target = storage === undefined ? defaultStorage() : storage
  if (!target) return false
  try {
    target.setItem(PIPELINE_VIEW_STORAGE_KEY, normalizePipelineViewMode(mode))
    return true
  } catch {
    return false
  }
}

/** Itens ativos que aguardam decisão humana (faixa fixa `Needs you`). */
export function needsYouItems(items: readonly TaskFlowItem[]): TaskFlowItem[] {
  return items.filter((item) => item.status === 'needs-you')
}

function stageOf(item: TaskFlowItem): string {
  const raw = typeof item.currentStage === 'string' ? item.currentStage.trim() : ''
  return raw || 'autor'
}

/**
 * Agrupa os itens ativos nas colunas reais do funil, na ordem do domínio. Estágios que
 * compartilham o mesmo rótulo (`stageLongLabel`, respeitando `stageLabels` do overlay)
 * viram uma única coluna; estágios desconhecidos (dado legado/custom) entram no fim.
 * Colunas sem itens colapsam, salvo quando expandidas manualmente em `expandedEmptyColumns`.
 */
export function groupItemsByStage(
  items: readonly TaskFlowItem[],
  stageLabels?: Record<string, string>,
  options: GroupKanbanOptions = {}
): KanbanStageColumn[] {
  const groups: Array<{
    id: string
    stage: FlowStage | string
    stages: string[]
    label: string
    tone: KanbanStageTone
    items: TaskFlowItem[]
  }> = []
  const byLabel = new Map<string, (typeof groups)[number]>()
  const byStage = new Map<string, (typeof groups)[number]>()
  const knownStages = new Set<string>(KANBAN_STAGE_ORDER)

  for (const stage of KANBAN_STAGE_ORDER) {
    const label = stageLongLabel(stage, stageLabels)
    const existing = byLabel.get(label)
    if (existing) {
      existing.stages.push(stage)
      existing.id = `stage:${existing.stages.join('+')}`
      byStage.set(stage, existing)
      continue
    }
    const group = {
      id: `stage:${stage}`,
      stage,
      stages: [stage],
      label,
      tone: kanbanStageTone(stage),
      items: [] as TaskFlowItem[]
    }
    groups.push(group)
    byLabel.set(label, group)
    byStage.set(stage, group)
  }

  for (const item of items) {
    const stage = stageOf(item)
    if (knownStages.has(stage) || byStage.has(stage)) continue
    const group = {
      id: `stage:${stage}`,
      stage,
      stages: [stage],
      label: stageLongLabel(stage as FlowStage, stageLabels),
      tone: kanbanStageTone(stage),
      items: [] as TaskFlowItem[]
    }
    groups.push(group)
    byStage.set(stage, group)
  }

  for (const item of items) {
    const group = byStage.get(stageOf(item))
    if (group) group.items.push(item)
  }

  const expanded = options.expandedEmptyColumns
  return groups.map((group) => ({
    id: group.id,
    stage: group.stage,
    stages: [...group.stages],
    label: group.label,
    tone: group.tone,
    items: group.items,
    collapsed: group.items.length === 0 && !(expanded?.has(group.id) ?? false)
  }))
}
