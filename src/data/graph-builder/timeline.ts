// Workspace resolvido, estado de dispatches/falhas, timeline do item e resumo do fluxo.
// Depende de `chat-model`, `worker-live`, `items-flow` e `workers`.

import { agentEngine, agentIconFor, modelLabelFor, modelStatusFor } from '../bot-fs-reader'
import { classifyWorkerAttention, cleanDecorativeTitle, engineLabel, formatPrLabel, formatUtcTimesToBrasilia, hostKindOf, humanizeFailureReason, prStateLabel, stageLongLabel, stageShortLabel, summarizeReason, translatePrChecks, workerStateLabel } from '../view-helpers'
import { resolvePrChecksDisplay } from '../pr-ci-filters'
import type { AgentEngine, FlowStage, FlowSummary, ItemTimelineNode, RawItem, RawItemLink, RawWorker, RawWorktree, TaskFlowItem, TaskStatus, WorkerExecution, WorkerShowInfo } from '../../types'
import { splitReturnSubjectBody } from '../pedido-text'

import { clampText, cleanText, findModelContextLimit, validTimestamp } from './chat-model'
import { findWorktree, resolveHostDisplay, resolveWorktreeAgentForWorker, terminalOutcomeOfRawWorker, workerState, workspaceParts, workspaceWorkerCount, worktreeAgentModelSource } from './worker-live'
import { extractPrInfo, isFailureState, isSuccessOrActiveState } from './items-flow'
import type { ItemTimeline } from './items-flow'
import { pickWorkerAgentSource } from './workers'

/** Workspace resolvido de um dispatch/PR, mesmo quando o worker já encerrou. */
export interface ResolvedWorkspace {
  workspaceId?: string
  workspaceLabel?: string
  worktreeBranch?: string
  identityKey?: string
  hostId?: string
  hostLabel?: string
  hostDetail?: string
  worktreeExists?: boolean
}

function workspaceFromTree(tree: RawWorktree): ResolvedWorkspace {
  const parts = workspaceParts(tree.worktreeId)
  const label = tree.displayName?.trim() || tree.branch?.trim() || parts.label
  return {
    workspaceId: tree.worktreeId,
    ...(label ? { workspaceLabel: label } : {}),
    ...(tree.branch?.trim() ? { worktreeBranch: tree.branch.trim() } : {}),
    ...(tree.identity?.key?.trim() ? { identityKey: tree.identity.key.trim() } : {}),
    ...(tree.hostId?.trim() ? { hostId: tree.hostId.trim() } : {}),
    ...(tree.hostLabel?.trim() ? { hostLabel: tree.hostLabel.trim() } : {}),
    ...(tree.hostDetail?.trim() ? { hostDetail: tree.hostDetail.trim() } : {}),
    ...(typeof tree.pathExists === 'boolean' ? { worktreeExists: tree.pathExists } : {})
  }
}

/**
 * Recupera um workspace por referência crua (`id`, `id::/caminho` ou `id::/caminho/nome`).
 * Se o worktree estiver em `worktrees` usa os metadados completos; senão deriva id e label
 * do próprio texto (ex.: `links[].pr.worktreeId` de um worker já encerrado).
 */
export function workspaceFromReference(
  reference: string | null | undefined,
  worktrees: readonly RawWorktree[]
): ResolvedWorkspace {
  const parts = workspaceParts(reference)
  if (!parts.id) return {}
  const tree =
    worktrees.find((candidate) => candidate.worktreeId === parts.id) ??
    worktrees.find((candidate) =>
      (reference ?? '').trim().startsWith(`${candidate.worktreeId}::`)
    )
  if (tree) return workspaceFromTree(tree)
  return {
    workspaceId: parts.id,
    ...(parts.label ? { workspaceLabel: parts.label } : {})
  }
}

/** Worktree vinculado ao PR em `links[].pr.worktreeId` (quando o objeto veio estruturado). */
export function rawPrWorktreeId(item: RawItem): string | undefined {
  for (const link of item.links ?? []) {
    if (!link.pr || typeof link.pr !== 'object') continue
    const id = cleanText(link.pr.worktreeId)
    if (id) return id
  }
  return undefined
}

/** Links de dispatch em ordem cronológica (`startedAt ?? settledAt ?? 0`). */
function dispatchLinksChronological(item: RawItem): RawItemLink[] {
  return (item.links ?? [])
    .filter((link) => link.kind === 'dispatch' && Boolean(cleanText(link.ref)))
    .slice()
    .sort(
      (a, b) => (a.startedAt ?? a.settledAt ?? 0) - (b.startedAt ?? b.settledAt ?? 0)
    )
}

function dispatchFailed(link: RawItemLink, state: string): boolean {
  if (isFailureState(state)) return true
  return Boolean(cleanText(link.reason)) && !isSuccessOrActiveState(state)
}

/**
 * Estado mais recente entre o worker vivo (`worker-list`) e o vínculo do item:
 * um link já liquidado (`settledAt`) vence o estado antigo do worker; caso contrário o
 * estado atual do worker-list vence o snapshot do link; por último cai no worktree.
 */
function latestDispatchStateValue(
  link: RawItemLink,
  rawWorker: RawWorker | undefined,
  tree: RawWorktree | undefined
): string {
  const linkState = cleanText(link.state)
  const workerState = cleanText(rawWorker?.state)
  const treeState = cleanText(tree?.status)
  if (!linkState && !workerState) return treeState ?? ''
  if (!linkState) return workerState ?? treeState ?? ''
  if (!workerState) return linkState
  if (linkState.toLowerCase() === workerState.toLowerCase()) return workerState
  const settledAt = validTimestamp(link.settledAt)
  const linkStartedAt = validTimestamp(link.startedAt)
  const workerStartedAt = validTimestamp(rawWorker?.startedAt)
  if (settledAt != null && (workerStartedAt == null || settledAt >= workerStartedAt)) {
    return linkState
  }
  if (linkStartedAt != null && workerStartedAt != null && workerStartedAt > linkStartedAt) {
    return workerState
  }
  if (settledAt != null && workerStartedAt != null && settledAt < workerStartedAt) {
    return workerState
  }
  return workerState
}

/** Estados de interrupção sem falha de tarefa explícita (`stopped`, `evicted`, `abandoned`). */
function isInterruptedState(state: string): boolean {
  const value = state.trim().toLowerCase()
  return value === 'stopped' || value === 'evicted' || value === 'abandoned'
}

/** Título e badge do ramo de falha, sem repetir a mesma palavra nos dois. */
function failureHeadline(
  kind: 'credit' | 'permission' | 'error',
  interrupted: boolean
): { title: string; badge: string } {
  if (kind === 'credit') return { title: '💳 Sem crédito', badge: 'Crédito' }
  if (kind === 'permission') return { title: '🔐 Permissão', badge: 'Permissão' }
  if (interrupted) return { title: '⚠ Interrompido', badge: 'Erro' }
  return { title: '⚠ Falha no dispatch', badge: 'Erro' }
}

export interface TimelineBuildInput {
  item: RawItem
  status: TaskStatus
  stage: FlowStage
  nextStepLabel: string
  ownerBotName: string
  ownerEngine: AgentEngine
  workers: readonly RawWorker[]
  worktrees: readonly RawWorktree[]
  workerShows: Record<string, WorkerShowInfo>
  stageLabels?: Record<string, string>
  modelContextLimits?: Record<string, number>
}

/**
 * Monta o grafo vertical ramificado (Opção 2): nó do dono, workers em ordem cronológica,
 * ramo tracejado de falha (💳/⚠/🔐), nó final de PR ou estágio. Também devolve o workspace
 * mais recente resolvido (inclusive por `links[].pr.worktreeId` quando não há worker vivo).
 */
export function buildItemTimeline(input: TimelineBuildInput): ItemTimeline {
  const nodes: ItemTimelineNode[] = []
  const workersById = new Map(input.workers.map((worker) => [worker.dispatchId, worker]))
  const worktrees = input.worktrees
  const links = dispatchLinksChronological(input.item)
  let order = 0

  const createdAt = validTimestamp(input.item.createdAt)
  nodes.push({
    id: `owner:${input.item.number}`,
    kind: 'owner',
    order: order++,
    title: `${input.ownerBotName} · ${engineLabel(input.ownerEngine)}`,
    subtitle: links.length > 0 ? 'Criou o item e delegou para workers' : 'Criou o item',
    // O nó 1 é sempre o dono da spec; o estágio atual já aparece na tabela do Drawer.
    badge: 'Spec',
    tone: 'owner',
    agent: input.ownerEngine,
    ...(createdAt != null ? { timestampMs: createdAt } : {})
  })

  let latestWorkspace: ResolvedWorkspace = {}
  for (const link of links) {
    const dispatchId = cleanText(link.ref)
    if (!dispatchId) continue
    const rawWorker = workersById.get(dispatchId)
    const tree = rawWorker?.workspace
      ? findWorktree(worktrees as RawWorktree[], rawWorker.workspace)
      : undefined
    const workspace = tree
      ? workspaceFromTree(tree)
      : workspaceFromReference(rawWorker?.workspace, worktrees)
    if (workspace.workspaceId) {
      if (workspace.worktreeExists === undefined && rawWorker?.workspacePathExists !== undefined) {
        workspace.worktreeExists = rawWorker.workspacePathExists
      }
      latestWorkspace = workspace
    }
    const concludedTimelineWorker = rawWorker ? terminalOutcomeOfRawWorker(rawWorker) : false
    const worktreeAgent = resolveWorktreeAgentForWorker(
      tree?.agents,
      rawWorker,
      concludedTimelineWorker,
      workspaceWorkerCount(input, rawWorker) <= 1
    )
    const show = input.workerShows[dispatchId]
    const agentSource = pickWorkerAgentSource(
      rawWorker?.agent,
      link.agent,
      worktreeAgentModelSource(worktreeAgent),
      undefined,
      show?.providerModel
    )
    const agent = agentEngine(agentSource ?? undefined)
    const modelStatus = agentSource ? modelStatusFor(agentSource) : undefined
    const modelLabel =
      agentSource && modelStatus !== 'unspecified' ? modelLabelFor(agentSource) : undefined
    const modelContextLimit = findModelContextLimit(
      input.modelContextLimits,
      agentSource,
      modelLabel ?? ''
    )
    const hostDisplay = resolveHostDisplay({
      host: rawWorker?.host,
      hostId: rawWorker?.hostId ?? workspace.hostId ?? tree?.hostId,
      hostLabel: rawWorker?.hostLabel ?? workspace.hostLabel ?? tree?.hostLabel,
      hostDetail: rawWorker?.hostDetail ?? workspace.hostDetail ?? tree?.hostDetail
    })
    const stateValue = latestDispatchStateValue(link, rawWorker, tree)
    const stateBadge = workerStateLabel(stateValue)
    const failed = dispatchFailed(link, stateValue)
    const splitReport = splitReturnSubjectBody(link.report?.subject, link.report?.body)
    const rawTaskTitle = cleanText(link.title) ?? cleanText(splitReport.subject)
    const decorativeTaskTitle = cleanDecorativeTitle(rawTaskTitle, input.item.title)
    const timelineReferenceMs =
      validTimestamp(link.startedAt) ??
      validTimestamp(link.settledAt) ??
      validTimestamp(input.item.updatedAt)
    const taskTitle = decorativeTaskTitle
      ? clampText(formatUtcTimesToBrasilia(decorativeTaskTitle, timelineReferenceMs))
      : undefined
    const attention = classifyWorkerAttention({
      state: stateValue,
      outcome: rawWorker?.outcome,
      reason: link.reason,
      attentionCategories: show?.attentionCategories,
      permissionBlocked:
        (!concludedTimelineWorker && (tree?.status ?? '').toLowerCase() === 'permission') ||
        (show?.attentionCategories ?? []).some(
          (category) => category.trim().toLowerCase() === 'permission'
        ),
      interrupted: Boolean(worktreeAgent?.interrupted),
      lastMessage: worktreeAgent?.lastAssistantMessage
    })
    const subtitle = [
      taskTitle,
      workspace.workspaceLabel ? `Workspace: ${workspace.workspaceLabel}` : '',
      hostDisplay.host
    ]
      .filter(Boolean)
      .join(' · ')
    nodes.push({
      id: `worker:${dispatchId}`,
      kind: 'worker',
      order: order++,
      title: `${agentSource ? engineLabel(agent) : 'Worker'} · ${dispatchId}`,
      subtitle,
      badge: stateBadge,
      tone: failed ? 'failure' : 'worker',
      agent,
      // Ícone real do agente (claude/copilot/cursor/gemini/...) preservado no nó do Grafo; nunca herda ownerEngine sem metadado real.
      agentIconSrc: agentSource ? agentIconFor(agentSource) : null,
      ...(modelLabel ? { modelLabel, modelStatus } : modelStatus ? { modelStatus } : {}),
      ...(modelContextLimit !== undefined ? { modelContextLimit } : {}),
      host: hostDisplay.host,
      ...(taskTitle ? { taskTitle } : {}),
      ...(hostDisplay.hostDetail ? { hostDetail: hostDisplay.hostDetail } : {}),
      ...(workspace.workspaceId ? { workspaceId: workspace.workspaceId } : {}),
      ...(workspace.workspaceLabel ? { workspaceLabel: workspace.workspaceLabel } : {}),
      ...(workspace.worktreeBranch ? { worktreeBranch: workspace.worktreeBranch } : {}),
      ...(workspace.identityKey ? { worktreeIdentityKey: workspace.identityKey } : {}),
      ...(workspace.hostId ? { hostId: workspace.hostId } : {}),
      ...(workspace.worktreeExists !== undefined
        ? { worktreeExists: workspace.worktreeExists }
        : rawWorker?.workspacePathExists !== undefined
          ? { worktreeExists: rawWorker.workspacePathExists }
          : {}),
      dispatchId,
      ...(validTimestamp(link.startedAt) != null
        ? { timestampMs: validTimestamp(link.startedAt) as number }
        : validTimestamp(link.settledAt) != null
          ? { timestampMs: validTimestamp(link.settledAt) as number }
          : {})
    })
    if (failed) {
      const failureKind = attention.kind === 'ok' ? 'error' : attention.kind
      const headline = failureHeadline(failureKind, isInterruptedState(stateValue))
      const rawReason = clampText(cleanText(link.reason) ?? '')
      const technical =
        attention.summary ||
        summarizeReason(rawReason) ||
        (failureKind === 'permission' ? 'Worker aguardando permissão' : 'Falha no dispatch')
      const friendly =
        humanizeFailureReason(rawReason) ||
        technical ||
        (failureKind === 'permission' ? 'Worker aguardando permissão' : 'Falha no dispatch')
      nodes.push({
        id: `failure:${dispatchId}`,
        kind: 'failure-branch',
        order: order++,
        title: headline.title,
        subtitle: friendly,
        badge: headline.badge,
        tone: 'failure',
        dispatchId,
        ...(technical ? { reasonSummary: clampText(technical) } : {}),
        ...(rawReason ? { reasonRaw: rawReason } : {}),
        ...(validTimestamp(link.settledAt) != null
          ? { timestampMs: validTimestamp(link.settledAt) as number }
          : {})
      })
    }
  }

  const pr = extractPrInfo(input.item)
  const updatedAt = validTimestamp(input.item.updatedAt)
  if (pr?.url || pr?.number != null) {
    const prChecks = resolvePrChecksDisplay(pr.state, pr.checks)
    const prChecksLabel =
      prChecks.health === 'passed'
        ? 'aprovados'
        : prChecks.health === 'failing'
          ? translatePrChecks(pr.checks) || 'falharam'
          : prChecks.health === 'pending'
            ? translatePrChecks(pr.checks) || 'pendentes'
            : ''
    nodes.push({
      id: `pr:${input.item.number}`,
      kind: 'pr',
      order: order++,
      title:
        formatPrLabel({ prNumber: pr.number, ref: pr.ref, state: pr.state, url: pr.url }) ||
        'Pull Request',
      subtitle:
        [prStateLabel(pr.state), prChecksLabel ? `checks: ${prChecksLabel}` : '']
          .filter(Boolean)
          .join(' · ') || 'PR vinculado ao item',
      badge: 'PR ↗',
      tone: 'pr',
      ...(pr.url ? { prUrl: pr.url } : {}),
      ...(updatedAt != null ? { timestampMs: updatedAt } : {})
    })
  } else if (
    input.stage === 'auditor' ||
    input.stage === 'integration' ||
    input.stage === 'release' ||
    input.stage === 'human-gate'
  ) {
    nodes.push({
      id: `stage:${input.item.number}`,
      kind: 'stage',
      order: order++,
      title: stageLongLabel(input.stage, input.stageLabels),
      subtitle: clampText(input.nextStepLabel),
      badge: stageShortLabel(input.stage),
      tone: 'stage',
      ...(updatedAt != null ? { timestampMs: updatedAt } : {})
    })
  }

  if (!latestWorkspace.workspaceId) {
    const prWorktree = rawPrWorktreeId(input.item)
    if (prWorktree) latestWorkspace = workspaceFromReference(prWorktree, worktrees)
  }

  return {
    nodes,
    ...(latestWorkspace.workspaceId
      ? { linkedWorkspaceId: latestWorkspace.workspaceId }
      : {}),
    ...(latestWorkspace.workspaceLabel
      ? { linkedWorkspaceLabel: latestWorkspace.workspaceLabel }
      : {}),
    ...(latestWorkspace.worktreeBranch
      ? { linkedWorkspaceBranch: latestWorkspace.worktreeBranch }
      : {}),
    ...(latestWorkspace.identityKey
      ? { linkedWorkspaceIdentityKey: latestWorkspace.identityKey }
      : {}),
    ...(latestWorkspace.hostId ? { linkedWorkspaceHostId: latestWorkspace.hostId } : {}),
    ...(latestWorkspace.worktreeExists !== undefined
      ? { linkedWorkspaceExists: latestWorkspace.worktreeExists }
      : {})
  }
}

export function summarize(items: TaskFlowItem[], workers: WorkerExecution[]): FlowSummary {
  const liveSessions = workers.filter(
    (worker) => worker.state === 'working' && worker.kind === 'session'
  ).length
  const working = workers.filter((worker) => worker.state === 'working')
  return {
    needsYou: items.filter((item) => item.status === 'needs-you').length,
    inProgress:
      items.filter((item) => item.status === 'in-progress' || item.status === 'reviewing').length +
      liveSessions,
    waiting: items.filter((item) => item.status === 'waiting').length,
    activeWorkersLocal: working.filter((worker) => hostKindOf(worker.hostKind, worker.host) === 'local')
      .length,
    activeWorkersSsh: working.filter((worker) => hostKindOf(worker.hostKind, worker.host) === 'ssh')
      .length
  }
}
