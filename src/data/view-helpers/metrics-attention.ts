import type {
  BotNode,
  ItemTimelineNode,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerAttentionKind,
  WorkerExecution
} from '../../types'
import {
  parseAgentMail,
  resolveAgentMailSenderWorker,
  type AgentMailWorkerCandidate
} from '../agent-mail'
import { matchesBotStateFilter, type BotStateFilter } from '../bot-view'

/**
 * Assinatura estrutural do snapshot para o painel: ignora relógio, revisão, métricas de
 * sistema e metadados de degradação voláteis (inclusive idades `(NNNs)` nos warnings),
 * permitindo pular repinturas quando nada estrutural mudou.
 */
export function snapshotStructuralSignature(snapshot: TelemetrySnapshot): string {
  const {
    generatedAtMs: _generatedAtMs,
    revision: _revision,
    systemMetrics: _systemMetrics,
    degradation: _degradation,
    warnings,
    ...rest
  } = snapshot
  const normalizedWarnings = (warnings ?? []).map((warning) =>
    String(warning).replace(/\(\d+s(?:\s*>\s*\d+s)?\)/g, '(…s)')
  )
  return JSON.stringify({ ...rest, warnings: normalizedWarnings })
}

const EVICTION_PATTERN = /(evict|eviction|abandon)/i

/**
 * Humaniza mensagens cruas do daemon para o ramo de falha do grafo, mantendo a técnica
 * completa em `reasonRaw` (renderizada atrás de `<details>`). Exemplo:
 * `agent session eviction failed … Abandoned by …` -> `Sessão encerrada pelo coordenador`.
 */
export function humanizeFailureReason(reason?: string | null): string {
  const raw = trimmed(reason)
  if (!raw) return ''
  if (EVICTION_PATTERN.test(raw)) return 'Sessão encerrada pelo coordenador'
  return summarizeReason(raw)
}

/** Linha do grafo já planejada: um nó visível ou o atalho de etapas intermediárias. */
export type TimelinePlanRow =
  | { type: 'node'; index: number }
  | { type: 'collapsed'; run: TimelineCollapsedRun; expanded: boolean }

/** Sequência de workers concluídos recolhida no grafo (mantém o primeiro e o último). */
export interface TimelineCollapsedRun {
  key: string
  startIndex: number
  count: number
  middleCount: number
  firstIndex: number
  lastIndex: number
}

const COMPLETED_BADGE = /^(concluído|concluido|succeeded|completed|done|feito|✓)/i

function isCompletedWorkerNode(node: ItemTimelineNode | undefined): boolean {
  return Boolean(node && node.kind === 'worker' && COMPLETED_BADGE.test(node.badge.trim()))
}

/**
 * Índices dos workers que devem exibir o botão `Abrir ↗`: só o último de cada sequência que
 * aponta para o mesmo `workspaceId`, evitando botões repetidos em workers consecutivos.
 */
export function lastWorkspaceWorkerIndices(nodes: readonly ItemTimelineNode[]): Set<number> {
  const workerIndices: number[] = []
  for (let index = 0; index < nodes.length; index += 1) {
    if (nodes[index].kind === 'worker') workerIndices.push(index)
  }
  const show = new Set<number>()
  for (let position = 0; position < workerIndices.length; position += 1) {
    const index = workerIndices[position]
    const workspace = nodes[index].workspaceId
    if (!workspace) continue
    const next =
      position + 1 < workerIndices.length ? nodes[workerIndices[position + 1]] : undefined
    if (!next || next.workspaceId !== workspace) show.add(index)
  }
  return show
}

/**
 * Planeja as linhas do grafo: quando há mais de 3 workers concluídos em sequência (sem falha
 * no meio), esconde os intermediários e devolve uma linha clicável `+ N etapas…`. Com a chave
 * em `expandedKeys`, mostra tudo e uma linha `− … clique para recolher`.
 */
export function planTimelineRows(
  nodes: readonly ItemTimelineNode[],
  expandedKeys: ReadonlySet<string> = new Set(),
  minRun = 4
): TimelinePlanRow[] {
  const rows: TimelinePlanRow[] = []
  let index = 0
  while (index < nodes.length) {
    if (!isCompletedWorkerNode(nodes[index])) {
      rows.push({ type: 'node', index })
      index += 1
      continue
    }
    let end = index
    while (end < nodes.length && isCompletedWorkerNode(nodes[end])) end += 1
    const count = end - index
    if (count < minRun) {
      for (let node = index; node < end; node += 1) rows.push({ type: 'node', index: node })
      index = end
      continue
    }
    const run: TimelineCollapsedRun = {
      key: nodes[index].id,
      startIndex: index,
      count,
      middleCount: count - 2,
      firstIndex: index,
      lastIndex: end - 1
    }
    if (expandedKeys.has(run.key)) {
      for (let node = index; node < end; node += 1) rows.push({ type: 'node', index: node })
      rows.push({ type: 'collapsed', run, expanded: true })
    } else {
      rows.push({ type: 'node', index: run.firstIndex })
      rows.push({ type: 'collapsed', run, expanded: false })
      rows.push({ type: 'node', index: run.lastIndex })
    }
    index = end
  }
  return rows
}

export type WorkerTerminalOutcome = 'succeeded' | 'failed' | 'stopped'

const WORKER_DONE_STATES = new Set([
  'succeeded',
  'success',
  'completed',
  'complete',
  'done',
  'finished',
  'worker-done'
])
const WORKER_FAILED_STATES = new Set(['failed', 'failure', 'error', 'errored', 'fatal', 'timeout', 'timed-out'])
const WORKER_STOPPED_STATES = new Set([
  'stopped',
  'stop-unknown',
  'cancelled',
  'canceled',
  'cancel',
  'abandoned',
  'evicted',
  'interrupted',
  'skipped'
])

function normalizeWorkerStateToken(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
}

function isFiniteFinishedAt(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0
  if (typeof value === 'string' && value.trim()) {
    const trimmed = value.trim()
    if (/^\d+$/.test(trimmed)) return Number(trimmed) > 0
    const parsed = Date.parse(trimmed)
    return Number.isFinite(parsed) && parsed > 0
  }
  return false
}

function outcomeForTerminalToken(token: string): WorkerTerminalOutcome | undefined {
  if (!token) return undefined
  if (WORKER_FAILED_STATES.has(token)) return 'failed'
  if (WORKER_STOPPED_STATES.has(token)) return 'stopped'
  if (WORKER_DONE_STATES.has(token)) return 'succeeded'
  return undefined
}

function outcomeForTerminalTokens(tokens: readonly unknown[]): WorkerTerminalOutcome | undefined {
  const normalized = tokens.map(normalizeWorkerStateToken).filter(Boolean)
  for (const token of normalized) {
    const outcome = outcomeForTerminalToken(token)
    if (outcome === 'failed' || outcome === 'stopped') return outcome
  }
  for (const token of normalized) {
    const outcome = outcomeForTerminalToken(token)
    if (outcome === 'succeeded') return outcome
  }
  return undefined
}

export interface WorkerTerminalSignal {
  state?: string | null
  rawState?: string | null
  liveness?: string | null
  status?: string | null
  outcome?: string | null
  terminalState?: string | null
  finishedAt?: number | string | null
  finishedAtMs?: number | string | null
  usage?: {
    dispatchStatus?: string
    workerState?: string
    dockState?: string
    timingStatus?: string
    completedAtMs?: number
    status?: unknown
  } | null
}

/**
 * Sinal real de término do worker: estado/rawState/status terminantes, `finishedAt` válido
 * ou dispatch usage concluído/falho/parado (`dispatchStatus`, `workerState`, `completedAtMs`).
 */
export function workerTerminalOutcome(worker: WorkerTerminalSignal): WorkerTerminalOutcome | undefined {
  if (!worker || typeof worker !== 'object') return undefined
  const own = outcomeForTerminalTokens([worker.state, worker.rawState])
  if (own) return own
  const explicit = outcomeForTerminalTokens([worker.status, worker.outcome, worker.terminalState])
  if (explicit) return explicit
  if (isFiniteFinishedAt(worker.finishedAt) || isFiniteFinishedAt(worker.finishedAtMs)) {
    return 'succeeded'
  }
  const usage = worker.usage
  if (usage) {
    const usageOutcome = outcomeForTerminalTokens([
      usage.dispatchStatus,
      usage.workerState,
      usage.dockState,
      usage.status
    ])
    if (usageOutcome) return usageOutcome
    if (
      normalizeWorkerStateToken(usage.timingStatus) === 'completed' ||
      (typeof usage.completedAtMs === 'number' &&
        Number.isFinite(usage.completedAtMs) &&
        usage.completedAtMs > 0)
    ) {
      return 'succeeded'
    }
  }
  if (normalizeWorkerStateToken(worker.liveness) === 'exited') return 'succeeded'
  return undefined
}

function isSessionWorkerEntry(worker: Pick<WorkerExecution, 'kind' | 'dispatchId'>): boolean {
  return worker.kind === 'session' || String(worker.dispatchId ?? '').trim().toLowerCase().startsWith('session:')
}

function normalizeWorkerDispatchKey(value: unknown): string {
  return String(value ?? '').trim().toLowerCase()
}

/**
 * DispatchIds de workers que já têm retorno `worker_done` no prompt de uma sessão/chat do
 * mesmo bot (casa `STRUCTWORKER_<uuid>` com `handle`/`terminal` reais do worker).
 */
export function workerDoneReturnDispatchIds(workers: readonly WorkerExecution[]): Set<string> {
  const done = new Set<string>()
  if (!Array.isArray(workers) || workers.length === 0) return done
  const candidates: AgentMailWorkerCandidate[] = []
  for (const worker of workers) {
    if (!worker || isSessionWorkerEntry(worker)) continue
    const dispatchId = String(worker.dispatchId ?? '').trim()
    if (!dispatchId) continue
    candidates.push({
      dispatchId,
      taskTitle: worker.title ?? worker.fullTitle ?? null,
      agent: worker.agent ?? null,
      terminal: worker.terminal ?? null,
      handle: worker.handle ?? null
    })
  }
  if (candidates.length === 0) return done
  for (const worker of workers) {
    if (!worker || !isSessionWorkerEntry(worker)) continue
    const prompt = String(worker.fullPrompt ?? worker.prompt ?? '').trim()
    if (!prompt) continue
    const mail = parseAgentMail(prompt)
    if (!mail || mail.senderKind !== 'worker') continue
    if (normalizeWorkerStateToken(mail.mailType) !== 'worker-done') continue
    const target = resolveAgentMailSenderWorker(mail.senderWorkerId, candidates)
    const dispatchKey = normalizeWorkerDispatchKey(target?.dispatchId)
    if (dispatchKey) done.add(dispatchKey)
  }
  return done
}

/** `true` quando o worker já tem retorno `worker_done` emitido numa sessão do mesmo grupo. */
export function isWorkerFinishedByReturn(
  worker: WorkerExecution,
  relatedWorkers: readonly WorkerExecution[] | undefined
): boolean {
  if (!worker || isSessionWorkerEntry(worker)) return false
  const key = normalizeWorkerDispatchKey(worker.dispatchId)
  if (!key || !relatedWorkers || relatedWorkers.length === 0) return false
  return workerDoneReturnDispatchIds(relatedWorkers).has(key)
}

/** Estado resolvido do worker (término real vence estado bruto ainda `working`/`live`). */
export function resolvedWorkerState(
  worker: WorkerExecution,
  relatedWorkers?: readonly WorkerExecution[]
): string {
  const terminal = workerTerminalOutcome(worker)
  if (terminal) return terminal
  if (isWorkerFinishedByReturn(worker, relatedWorkers)) return 'succeeded'
  return worker.state
}

/** Sinais usados para classificar a atenção de um worker/dispatch. */
export interface WorkerAttentionSignal {
  state?: string | null
  outcome?: string | null
  reason?: string | null
  attentionCategories?: readonly string[] | null
  permissionBlocked?: boolean
  interrupted?: boolean
  lastMessage?: string | null
}

export interface WorkerAttention {
  kind: WorkerAttentionKind
  /** Rótulo pronto para a UI (`🔐 Permissão`, `💳 Sem crédito`, `⚠ Erro` ou vazio). */
  label: string
  tone: WorkerAttentionKind
  /** Resumo curto do motivo, para tooltip e nó do grafo. */
  summary?: string
}

export const ATTENTION_LABEL: Record<WorkerAttentionKind, string> = {
  permission: '🔐 Permissão',
  credit: '💳 Sem crédito',
  error: '⚠ Erro',
  ok: ''
}

/**
 * Crédito/cota esgotada: nunca confundir com `🔐 Permissão` nem com erro genérico.
 * O código HTTP 402 só conta com limites de palavra (`402` isolado ou `http 402`),
 * nunca dentro de IDs/hashes (`ctx_4025784e6e4e`, SHAs e afins).
 */
const CREDIT_PATTERN =
  /(?:insufficient[\s_-]+(?:credits?|balance|funds|quota)|(?:credits?|cr[eé]ditos?)[\s_-]+(?:exhausted|depleted|limit|zero|esgotad[oa]s?)|quota[\s_-]+(?:exceeded|exhausted|depleted)|limit[\s_-]?exceeded|rate[\s_-]?limit|billing|saldo[\s_-]+(?:insuficiente|esgotado|zerado)|sem[\s_-]+cr[eé]ditos?|(?<![a-z0-9_])(?:http\s*)?402(?![a-z0-9_]))/i
const PERMISSION_PATTERN =
  /(permission|permiss[aã]o|(?:approv(?:al|e|ed)|aprova(?:[cç][aã]o|do|da)?)[\s\w-]{0,20}?(?:command|comando|tool|ferramenta|terminal|execu\w*|run|rodar)|(?:command|comando|tool|ferramenta|terminal|execu\w*|run|rodar)[\s\w-]{0,20}?(?:approv(?:al|e|ed)|aprova(?:[cç][aã]o|do|da)?))/i
const FAILURE_PATTERN =
  /(fail|failure|error|erro|evict|timeout|timed[\s_-]?out|abandon|crash|killed|dead|\boom\b)/i
const SUCCESS_OUTCOME_PATTERN = /^(succeeded|completed|success|done|ok)$/i

function trimmed(value?: string | null): string {
  return (value ?? '').trim()
}

/** Estados que representam uma falha real do worker (não uma sessão saudável). */
function isFailedState(state: string): boolean {
  return (
    state === 'failed' ||
    state === 'stopped' ||
    state === 'error' ||
    state === 'evicted' ||
    state === 'abandoned' ||
    state === 'timeout' ||
    state === 'timed_out'
  )
}

/** Resumo de uma linha para o motivo de falha, cortado em `max` chars. */
export function summarizeReason(reason?: string | null, max = 140): string {
  const clean = trimmed(reason).replace(/\s+/g, ' ')
  if (!clean) return ''
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`
}

/**
 * Classifica a atenção de um worker em `permission` | `credit` | `error` | `ok`.
 * A ordem importa: permissão explícita vence; crédito/cota vence erro genérico
 * (um dispatch `failed` com `insufficient credits` é `💳 Sem crédito`, não `⚠ Erro`).
 */
export function classifyWorkerAttention(signal?: WorkerAttentionSignal | null): WorkerAttention {
  const categories = (signal?.attentionCategories ?? [])
    .map((category) => trimmed(category).toLowerCase())
    .filter(Boolean)
  const state = trimmed(signal?.state).toLowerCase()
  const reason = trimmed(signal?.reason)
  const outcome = trimmed(signal?.outcome)
  const lastMessage = trimmed(signal?.lastMessage)
  const categoryText = categories.join(' ')

  const failedState = isFailedState(state)
  // Alinhado a `ACTIVE_WORKER_STATES`: estados saudáveis nunca viram permissão/erro
  // apenas por palavras soltas em `reason`/`outcome`/`lastMessage`.
  const healthyState =
    state === 'working' ||
    state === 'waiting' ||
    state === 'ready' ||
    state === 'running' ||
    state === 'active'
  const successfulOutcome = SUCCESS_OUTCOME_PATTERN.test(outcome)
  const outcomeFailure = Boolean(outcome) && !successfulOutcome
  const categoryFailure = categories.some(
    (category) => CREDIT_PATTERN.test(category) || FAILURE_PATTERN.test(category)
  )
  const explicitPermission =
    signal?.permissionBlocked === true ||
    state === 'permission' ||
    categories.some((category) => category.includes('permission'))
  // `PERMISSION_PATTERN` em `reason`/`outcome` só vale com sinal real de espera,
  // bloqueio ou falha — nunca em estado saudável sem `permissionBlocked`/categoria.
  const permissionSignal =
    failedState ||
    state === 'blocked' ||
    signal?.interrupted === true ||
    outcomeFailure ||
    categoryFailure ||
    (!state && !successfulOutcome && (Boolean(reason) || Boolean(outcome)))
  const textualPermission =
    !healthyState && permissionSignal && PERMISSION_PATTERN.test(`${reason} ${outcome}`)
  if (explicitPermission || textualPermission) {
    return {
      kind: 'permission',
      label: ATTENTION_LABEL.permission,
      tone: 'permission',
      ...(reason ? { summary: summarizeReason(reason) } : {})
    }
  }

  // `lastMessage` só pode classificar crédito/falha quando há uma falha real:
  // mensagem de uma sessão saudável em execução não vira `💳 Sem crédito`/`⚠ Erro`
  // só por conter palavras (por exemplo um ID `ctx_402...`) no texto.
  // `reason`/`outcome` isolados nunca viram falha enquanto o worker segue em execução/espera:
  // só um estado de falha, categoria de falha, interrupção explícita ou outcome não-bem-sucedido
  // liberam `CREDIT_PATTERN` sobre `lastMessage` e o ramo de erro por texto.
  const failureSignal =
    failedState ||
    categoryFailure ||
    signal?.interrupted === true ||
    (!healthyState && (outcomeFailure || (Boolean(reason) && !successfulOutcome)))

  const creditText = (
    failureSignal ? [reason, outcome, categoryText, lastMessage] : [categoryText]
  )
    .filter(Boolean)
    .join(' ')
  if (CREDIT_PATTERN.test(creditText)) {
    const summary = summarizeReason(reason || lastMessage || outcome)
    return {
      kind: 'credit',
      label: ATTENTION_LABEL.credit,
      tone: 'credit',
      ...(summary ? { summary } : {})
    }
  }

  const failureText = [reason, outcome, categoryText].filter(Boolean).join(' ')
  if (failedState || signal?.interrupted === true || (failureSignal && FAILURE_PATTERN.test(failureText))) {
    const summary = summarizeReason(reason || outcome || lastMessage)
    return {
      kind: 'error',
      label: ATTENTION_LABEL.error,
      tone: 'error',
      ...(summary ? { summary } : {})
    }
  }

  return { kind: 'ok', label: '', tone: 'ok' }
}

/** Classificação de atenção de uma execução já montada (`attentionKind` pronto ou re-classificado). */
export function workerAttentionKind(worker: WorkerExecution): WorkerAttentionKind {
  if (worker.attentionKind) return worker.attentionKind
  return classifyWorkerAttention({
    state: worker.state,
    attentionCategories: worker.attentionCategories,
    permissionBlocked: worker.permissionBlocked,
    interrupted: worker.interrupted,
    lastMessage: worker.lastMessage
  }).kind
}

/**
 * Filtro de erro da esteira: só os workers vinculados ao item (`linkedDispatches`) contam.
 * Um erro em outro worker do mesmo bot dono não pode marcar este item como bloqueado.
 */
export function itemHasAttentionError(item: TaskFlowItem, owner: BotNode | undefined): boolean {
  if (item.status === 'blocked') return true
  if (!owner) return false
  return owner.activeWorkers.some(
    (worker) =>
      item.linkedDispatches.includes(worker.dispatchId) &&
      ['error', 'permission', 'credit'].includes(workerAttentionKind(worker))
  )
}

export interface ItemVisibilityFilter {
  selectedBotId?: string | null
  engineFilter?: 'all' | 'antigravity' | 'opencode'
  quickFilter?: 'all' | 'needs' | 'working' | 'reviewing' | 'waiting' | 'error' | 'local' | 'ssh'
  /** Aplica o mesmo filtro de estado de bot usado no grid. */
  botStateFilter?: BotStateFilter
  /** Remove itens `done` (esteira de itens ativos). */
  excludeDone?: boolean
}

/**
 * Itens visíveis na esteira. No filtro `local`/`ssh`, o host do próprio item (workspace
 * vinculado ou workers em `linkedDispatches`) vence o host do bot dono: um item do bot SSH
 * que rodou num workspace local pertence ao filtro local.
 */
export function visibleItems(
  items: TaskFlowItem[],
  bots: BotNode[],
  filter: ItemVisibilityFilter = {}
): TaskFlowItem[] {
  const botById = new Map(bots.map((bot) => [bot.id, bot]))
  const selectedBotId = filter.selectedBotId ?? null
  const engineFilter = filter.engineFilter ?? 'all'
  const quickFilter = filter.quickFilter ?? 'all'
  const botStateFilter = filter.botStateFilter ?? 'all'
  return items.filter((item) => {
    const owner = botById.get(item.ownerBotId)
    if (filter.excludeDone && item.status === 'done') return false
    if (selectedBotId && item.ownerBotId !== selectedBotId) return false
    if (engineFilter === 'antigravity' && owner?.agent !== 'antigravity') return false
    if (engineFilter === 'opencode' && owner?.agent !== 'opencode') return false
    if (botStateFilter !== 'all' && (!owner || !matchesBotStateFilter(owner, items, botStateFilter))) {
      return false
    }
    if (quickFilter === 'needs' && item.status !== 'needs-you') return false
    if (quickFilter === 'working' && item.status !== 'in-progress' && item.status !== 'reviewing') {
      return false
    }
    if (quickFilter === 'reviewing' && item.status !== 'reviewing' && owner?.liveState !== 'reviewing') {
      return false
    }
    if (quickFilter === 'waiting' && item.status !== 'waiting') return false
    if (quickFilter === 'error' && !itemHasAttentionError(item, owner)) return false
    if (quickFilter === 'local' || quickFilter === 'ssh') {
      const kind = quickFilter
      const linkedWorkers = (owner?.activeWorkers ?? []).filter((worker) =>
        item.linkedDispatches.includes(worker.dispatchId)
      )
      const hasOwnHost = Boolean(item.linkedWorkspaceHostId) || linkedWorkers.length > 0
      if (hasOwnHost) {
        const matches =
          (item.linkedWorkspaceHostId
            ? hostKindMatches(item.linkedWorkspaceHostId, kind)
            : false) || linkedWorkers.some((worker) => workerHostKind(worker) === kind)
        if (!matches) return false
      } else {
        const ownerKind = owner
          ? owner.hostKind ?? (owner.hostId ? hostKindOf(undefined, owner.hostId) : undefined)
          : undefined
        const hasHost =
          ownerKind === kind ||
          Boolean(
            owner?.activeWorkers.some(
              (worker) => worker.state === 'working' && workerHostKind(worker) === kind
            )
          )
        if (!hasHost) return false
      }
    }
    return true
  })
}

/**
 * Chave composta estável de item: host/ambiente + bot dono + número. Evita colisão
 * quando bots/ambientes diferentes usam o mesmo `number` (UI, notificações e edges).
 */
export function itemCompositeKey(
  item: Pick<TaskFlowItem, 'number' | 'ownerBotId' | 'linkedWorkspaceHostId'>,
  bots: readonly Pick<BotNode, 'id' | 'hostKind' | 'hostId'>[]
): string {
  const bot = bots.find((candidate) => candidate.id === item.ownerBotId)
  const owner = (item.ownerBotId || bot?.id || 'unknown').trim().toLowerCase()
  const hostKey =
    (bot?.hostId ?? '').trim().toLowerCase() ||
    bot?.hostKind ||
    (item.linkedWorkspaceHostId ?? '').trim().toLowerCase() ||
    `bot:${owner}`
  return `${hostKey}:${owner}:${item.number}`
}

function hostKindMatches(value: string | null | undefined, kind: 'local' | 'ssh'): boolean {
  return hostKindOf(undefined, value) === kind
}

function workerHostKind(worker: WorkerExecution): 'local' | 'ssh' {
  return hostKindOf(worker.hostKind, worker.hostId ?? worker.host)
}

/**
 * Host exibido no card do bot: preserva o host próprio do bot (`hostKind` / `hostId`)
 * e só cai no primeiro worker ativo quando o bot ainda não tem host definido.
 */
export function hostDisplayOfBot(
  bot: Pick<BotNode, 'hostKind' | 'hostId' | 'hostDetail' | 'activeWorkers'>
): { host: 'Local' | 'SSH'; hostKind: 'local' | 'ssh'; hostDetail?: string } {
  if (bot.hostKind || bot.hostId) {
    const hostKind = hostKindOf(bot.hostKind, bot.hostId)
    const host = hostKind === 'ssh' ? 'SSH' : 'Local'
    return {
      host,
      hostKind,
      ...(bot.hostDetail ? { hostDetail: bot.hostDetail } : {})
    }
  }
  const worker = bot.activeWorkers[0]
  if (worker) {
    const kind = workerHostKind(worker)
    return {
      host: kind === 'ssh' ? 'SSH' : 'Local',
      hostKind: kind,
      ...(worker.hostDetail ? { hostDetail: worker.hostDetail } : {})
    }
  }
  return {
    host: 'Local',
    hostKind: 'local',
    ...(bot.hostDetail ? { hostDetail: bot.hostDetail } : {})
  }
}

/** Tipo de host de um worker (`hostKind` explícito ou inferido do rótulo/`hostId`). */
export function hostKindOf(
  hostKind?: string | null,
  host?: string | null
): 'local' | 'ssh' {
  const kind = trimmed(hostKind).toLowerCase()
  if (kind === 'ssh') return 'ssh'
  if (kind === 'local') return 'local'
  const value = trimmed(host).toLowerCase()
  if (!value || value === 'local') return 'local'
  // Qualquer id/rótulo não-local (runtime:, ssh:, uuid, nome do ambiente) é remoto.
  return 'ssh'
}

/** Rótulo genérico de host a partir do id canônico ou do valor bruto. */
export function hostLabelOf(value?: string | null): 'Local' | 'SSH' {
  return hostKindOf(undefined, value) === 'ssh' ? 'SSH' : 'Local'
}
