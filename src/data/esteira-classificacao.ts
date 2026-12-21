// Classificação determinística da esteira por sinais reais do snapshot (browser-safe).
// Ordem estrita: needs-you > worker ativo do autor > Validador/PR mergeado >
// handoff de integração/PR aprovado > handoff de auditoria/PR aberto > fallback limpo.
import type {
  BotNode,
  FlowEdge,
  FlowStage,
  TaskFlowItem,
  TaskStatus,
  TelemetrySnapshot,
  WorkerExecution
} from '../types'

export type EsteiraColumn =
  | 'execucao'
  | 'revisao'
  | 'integracao'
  | 'validacao'
  | 'decisao-humana'

export type HandoffTargetKind = 'auditor' | 'integration' | 'validation'

export type PrSignalState = 'open' | 'merged' | 'closed' | 'approved' | 'unknown'

export interface EsteiraClassification {
  stage: FlowStage
  column: EsteiraColumn
  /** `true` quando o item aberto deve entrar automaticamente na aba Backlog. */
  backlog: boolean
  /** `true` quando existe worker ativo agora (autor ou handoff especializado). */
  hasActiveWorker: boolean
  activeAuthorWorker: boolean
  activeWorkerCount: number
  activeHandoffTarget?: HandoffTargetKind
  handoffTarget?: HandoffTargetKind
  prState: PrSignalState
  reason: string
}

export interface EsteiraClassificationContext {
  bots?: readonly BotNode[]
  edges?: readonly FlowEdge[]
}

export interface EsteiraSignalInput {
  status: TaskStatus | string
  activeWorkerCount?: number
  activeAuthorWorker?: boolean
  activeHandoffTarget?: HandoffTargetKind | null
  handoffTarget?: HandoffTargetKind | null
  hasAnyPr?: boolean
  prState?: string | null
  prReview?: string | null
  overlayStage?: FlowStage | null
}

const STAGE_BY_COLUMN: Record<EsteiraColumn, FlowStage> = {
  execucao: 'autor',
  revisao: 'auditor',
  integracao: 'integration',
  validacao: 'release',
  'decisao-humana': 'human-gate'
}

const HANDOFF_PRIORITY: Record<HandoffTargetKind, number> = {
  validation: 3,
  integration: 2,
  auditor: 1
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeStatus(value: unknown): string {
  return normalizeText(value).replace(/_/g, '-')
}

const VALIDATION_TARGET_PATTERN = /validador|validator|\bvalidation\b|\bvalidacao\b/
const INTEGRATION_TARGET_PATTERN =
  /repo[\s_-]*xeon|(^|[^a-z0-9])repo([^a-z0-9]|$)|integr(acao|ation|ator|ador)/
const AUDITOR_TARGET_PATTERN = /auditor|auditoria|\breview\b|\brevisor\b|\brevisao\b/

/** Classifica o destino de handoff pelo nome/papel real do bot (sem heurística de título). */
export function handoffTargetKindOf(
  values: string | null | undefined | readonly (string | null | undefined)[]
): HandoffTargetKind | null {
  const list = Array.isArray(values) ? values : [values]
  const normalized = list.map((value) => normalizeText(value)).filter(Boolean)
  if (normalized.length === 0) return null
  if (normalized.some((text) => VALIDATION_TARGET_PATTERN.test(text))) return 'validation'
  if (normalized.some((text) => INTEGRATION_TARGET_PATTERN.test(text))) return 'integration'
  if (normalized.some((text) => AUDITOR_TARGET_PATTERN.test(text))) return 'auditor'
  return null
}

function higherPriority(
  current: HandoffTargetKind | undefined,
  next: HandoffTargetKind | null
): HandoffTargetKind | undefined {
  if (!next) return current
  if (!current) return next
  return HANDOFF_PRIORITY[next] > HANDOFF_PRIORITY[current] ? next : current
}

/** Estado normalizado do PR a partir de `linkedPrState`. */
export function normalizePrSignalState(state: string | null | undefined): PrSignalState {
  const value = normalizeText(state).replace(/[\s_]+/g, '-')
  if (!value) return 'unknown'
  if (value === 'merged' || value === 'mergeado' || value === 'mergeada') return 'merged'
  if (value === 'open' || value === 'opened' || value === 'aberto' || value === 'aberta') return 'open'
  if (value === 'closed' || value === 'fechado' || value === 'fechada') return 'closed'
  if (value === 'approved' || value === 'aprovado' || value === 'aprovada') return 'approved'
  return 'unknown'
}

function prApprovedByReview(review: string | null | undefined): boolean {
  const text = normalizeText(review).replace(/[_-]+/g, ' ')
  if (!text) return false
  if (/changes?\s*requested|rejected|reprovad[oa]|request\s*changes/.test(text)) return false
  return /\b(approved|aprovad[oa]|aprovada|approve)\b/.test(text)
}

function columnForStage(stage: FlowStage): EsteiraColumn {
  if (stage === 'human-gate') return 'decisao-humana'
  if (stage === 'auditor' || stage === 'review-local') return 'revisao'
  if (stage === 'integration') return 'integracao'
  if (stage === 'release') return 'validacao'
  return 'execucao'
}

function isClosedStatus(status: string): boolean {
  return status === 'done' || status === 'canceled' || status === 'cancelled'
}

/**
 * Núcleo puro da classificação por sinais objetivos. Não lê título, descrição, branch
 * nem nome de worktree: só status, workers ativos, estado/revisão do PR e handoff real.
 */
export function classifyEsteiraSignals(input: EsteiraSignalInput): EsteiraClassification {
  const status = normalizeStatus(input.status)
  const prState = normalizePrSignalState(input.prState)
  const reviewApproved = prApprovedByReview(input.prReview)
  const prApproved = prState === 'approved' || reviewApproved
  const activeHandoff = input.activeHandoffTarget ?? undefined
  const handoffTarget = input.handoffTarget ?? undefined
  const workerCount =
    typeof input.activeWorkerCount === 'number' && Number.isFinite(input.activeWorkerCount)
      ? Math.max(0, Math.floor(input.activeWorkerCount))
      : 0
  let activeAuthor = input.activeAuthorWorker === true
  if (workerCount > 0 && !activeAuthor && !activeHandoff) activeAuthor = true
  const hasActiveWorker = activeAuthor || Boolean(activeHandoff) || workerCount > 0
  const backlog = status === 'planned' && !hasActiveWorker && status !== 'needs-you'

  const make = (stage: FlowStage, reason: string): EsteiraClassification => ({
    stage,
    column: columnForStage(stage),
    backlog,
    hasActiveWorker,
    activeAuthorWorker: activeAuthor,
    activeWorkerCount: workerCount,
    ...(activeHandoff ? { activeHandoffTarget: activeHandoff } : {}),
    ...(handoffTarget ? { handoffTarget } : {}),
    prState,
    reason
  })

  if (status === 'needs-you') {
    return make(STAGE_BY_COLUMN['decisao-humana'], 'needs-you')
  }
  if (isClosedStatus(status)) {
    return make(input.overlayStage ?? STAGE_BY_COLUMN.execucao, 'closed')
  }
  if (activeAuthor) {
    return make(STAGE_BY_COLUMN.execucao, 'active-author-worker')
  }
  if (activeHandoff === 'validation' || handoffTarget === 'validation') {
    return make(STAGE_BY_COLUMN.validacao, 'handoff-validation')
  }
  if (prState === 'merged' && !activeAuthor) {
    return make(STAGE_BY_COLUMN.validacao, 'pr-merged')
  }
  if (activeHandoff === 'integration' || handoffTarget === 'integration') {
    return make(STAGE_BY_COLUMN.integracao, 'handoff-integration')
  }
  if (prApproved && !activeAuthor) {
    return make(STAGE_BY_COLUMN.integracao, 'pr-approved')
  }
  if (activeHandoff === 'auditor' || handoffTarget === 'auditor') {
    return make(STAGE_BY_COLUMN.revisao, 'handoff-auditor')
  }
  if (prState === 'open' && !activeAuthor) {
    return make(STAGE_BY_COLUMN.revisao, 'pr-open')
  }
  if (status === 'reviewing') {
    return make(STAGE_BY_COLUMN.revisao, 'status-reviewing')
  }
  if (input.overlayStage) {
    return make(input.overlayStage, 'overlay-stage')
  }
  if (status === 'in-progress' && !input.hasAnyPr && !handoffTarget && !activeHandoff) {
    return make(STAGE_BY_COLUMN.execucao, 'in-progress-no-pr')
  }
  return make(STAGE_BY_COLUMN.execucao, 'fallback')
}

function isOwnerIdentity(
  candidate: { id?: string | null; name?: string | null },
  item: Pick<TaskFlowItem, 'ownerBotId' | 'ownerBotName'>
): boolean {
  const ownerId = (item.ownerBotId ?? '').trim().toLowerCase()
  const ownerName = normalizeText(item.ownerBotName)
  const id = (candidate.id ?? '').trim().toLowerCase()
  const name = normalizeText(candidate.name)
  if (id && ownerId && id === ownerId) return true
  if (name && ownerName && name === ownerName) return true
  return false
}

function dispatchIdsForItem(item: TaskFlowItem): Set<string> {
  const ids = new Set<string>()
  const add = (value: string | null | undefined): void => {
    const clean = (value ?? '').trim()
    if (clean) ids.add(clean)
  }
  for (const id of item.linkedDispatches ?? []) add(id)
  for (const node of item.timelineNodes ?? []) {
    if (node.kind === 'worker') add(node.dispatchId)
  }
  for (const id of Object.keys(item.usage?.dispatches ?? {})) add(id)
  for (const session of item.usage?.delegatedSessions ?? []) {
    for (const id of session.workerDispatchIds ?? []) add(id)
  }
  return ids
}

function workerIsLiveNow(worker: WorkerExecution): boolean {
  if (worker.kind === 'session') return false
  const liveness = (worker.liveness ?? '').trim().toLowerCase()
  if (liveness) return liveness === 'live' || liveness === 'active' || liveness === 'running'
  const state = (worker.state ?? '').trim().toLowerCase()
  if (
    state === 'succeeded' ||
    state === 'failed' ||
    state === 'done' ||
    state === 'exited' ||
    state === 'stopped'
  ) {
    return false
  }
  return true
}

function collectHandoffCandidates(
  item: TaskFlowItem,
  context: EsteiraClassificationContext
): HandoffTargetKind | undefined {
  let target: HandoffTargetKind | undefined
  const add = (values: readonly (string | null | undefined)[], identity?: { id?: string | null; name?: string | null }): void => {
    if (identity && isOwnerIdentity(identity, item)) return
    target = higherPriority(target, handoffTargetKindOf(values))
  }
  const handoffName = (item.handoffTargetName ?? '').trim()
  if (handoffName) {
    add([handoffName], { name: handoffName })
  }
  const assignee = (item.assigneeBotName ?? '').trim()
  if (assignee) {
    add([assignee], { name: assignee })
  }
  const bots = context.bots ?? []
  const botById = new Map(bots.map((bot) => [bot.id, bot]))
  for (const edge of context.edges ?? []) {
    if (edge.itemNumber !== item.number) continue
    if (edge.fromBotId !== item.ownerBotId && edge.toBotId !== item.ownerBotId) continue
    const stageEdge =
      edge.kind === 'handoff' || edge.kind === 'return-review' || edge.kind === 'release-trigger'
    if (!edge.active && !stageEdge) continue
    const destinationId =
      edge.toBotId && edge.toBotId !== item.ownerBotId
        ? edge.toBotId
        : edge.fromBotId && edge.fromBotId !== item.ownerBotId
          ? edge.fromBotId
          : ''
    if (!destinationId) continue
    const destination = botById.get(destinationId)
    add([destination?.name, destination?.roleLabel], {
      id: destinationId,
      name: destination?.name
    })
  }
  return target
}

interface ActiveWorkerScan {
  activeAuthorWorker: boolean
  activeHandoffTarget?: HandoffTargetKind
  matchedWorkers: number
  liveWorkerCount: number
  workerTargets: HandoffTargetKind[]
}

function scanActiveWorkers(
  item: TaskFlowItem,
  context: EsteiraClassificationContext,
  pendingHandoffTarget: HandoffTargetKind | undefined
): ActiveWorkerScan {
  const dispatchIds = dispatchIdsForItem(item)
  const scan: ActiveWorkerScan = {
    activeAuthorWorker: false,
    matchedWorkers: 0,
    liveWorkerCount: 0,
    workerTargets: []
  }
  for (const bot of context.bots ?? []) {
    for (const worker of bot.activeWorkers ?? []) {
      if (!workerIsLiveNow(worker)) continue
      const parentIdentity = {
        id: worker.parentBotId || bot.id,
        name: worker.parentBotName || bot.name
      }
      const ownerParent = isOwnerIdentity(parentIdentity, item) || isOwnerIdentity({ id: bot.id, name: bot.name }, item)
      let matches = dispatchIds.has(worker.dispatchId)
      if (!matches && worker.itemNumber === item.number) {
        if (ownerParent) {
          matches = true
        } else {
          const targetKind = handoffTargetKindOf([bot.name, bot.roleLabel, worker.parentBotName])
          if (targetKind && pendingHandoffTarget === targetKind) {
            matches = true
          }
        }
      }
      if (!matches) continue
      scan.matchedWorkers += 1
      scan.liveWorkerCount += 1
      if (ownerParent) {
        scan.activeAuthorWorker = true
        continue
      }
      const targetKind = handoffTargetKindOf([bot.name, bot.roleLabel, worker.parentBotName])
      if (targetKind) {
        scan.workerTargets.push(targetKind)
        scan.activeHandoffTarget = higherPriority(scan.activeHandoffTarget, targetKind)
      } else {
        scan.activeAuthorWorker = true
      }
    }
  }
  return scan
}

/** Classificação completa de um item do snapshot (Kanban, Lista e Drawer). */
export function classifyTaskFlowItem(
  item: Pick<
    TaskFlowItem,
    | 'number'
    | 'ownerBotId'
    | 'ownerBotName'
    | 'status'
    | 'linkedPrState'
    | 'linkedPrNumber'
    | 'linkedPrUrl'
    | 'linkedPrRef'
    | 'linkedPrReview'
    | 'linkedDispatches'
    | 'assigneeBotName'
    | 'handoffTargetName'
    | 'activeWorkerCount'
    | 'timelineNodes'
    | 'usage'
  >,
  context: EsteiraClassificationContext = {}
): EsteiraClassification {
  const fullItem = item as TaskFlowItem
  const pendingHandoffTarget = collectHandoffCandidates(fullItem, context)
  const scan = scanActiveWorkers(fullItem, context, pendingHandoffTarget)
  const declaredCount =
    typeof item.activeWorkerCount === 'number' && Number.isFinite(item.activeWorkerCount)
      ? Math.max(0, Math.floor(item.activeWorkerCount))
      : 0
  const activeWorkerCount = Math.max(scan.matchedWorkers, declaredCount)
  const activeAuthorWorker =
    scan.activeAuthorWorker || (activeWorkerCount > 0 && !scan.activeHandoffTarget && scan.matchedWorkers === 0)
  const handoffTarget = higherPriority(pendingHandoffTarget, scan.activeHandoffTarget ?? null)
  const hasAnyPr =
    item.linkedPrNumber != null ||
    Boolean(item.linkedPrRef) ||
    Boolean(item.linkedPrUrl) ||
    Boolean((item.linkedPrState ?? '').trim())
  return classifyEsteiraSignals({
    status: item.status,
    activeWorkerCount,
    activeAuthorWorker,
    activeHandoffTarget: scan.activeHandoffTarget ?? null,
    handoffTarget: handoffTarget ?? null,
    hasAnyPr,
    prState: item.linkedPrState,
    prReview: item.linkedPrReview
  })
}

/** Estágio efetivo do item (substitui `currentStage` no Kanban/Lista/Drawer). */
export function effectiveStageForItem(
  item: TaskFlowItem,
  context: EsteiraClassificationContext = {}
): FlowStage {
  return classifyTaskFlowItem(item, context).stage
}

/** Cópia do item com `currentStage` já resolvido pelos sinais reais do snapshot. */
export function withEffectiveStage(
  item: TaskFlowItem,
  context: EsteiraClassificationContext = {}
): TaskFlowItem {
  const stage = effectiveStageForItem(item, context)
  return item.currentStage === stage ? item : { ...item, currentStage: stage }
}

/** O snapshot aceita `Pick<TelemetrySnapshot, 'bots' | 'edges'>` como contexto. */
export type SnapshotClassificationContext = Pick<TelemetrySnapshot, 'bots' | 'edges'>
