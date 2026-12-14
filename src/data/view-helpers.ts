// Funções puras de apresentação e formatação compartilhadas pelos painéis (browser-safe).
// Este módulo roda no renderer do Orca Desktop (iframe de `panel.html` e painel components):
// só pode importar tipos — zero `node:*`, zero runtime de `bot-fs-reader`, `graph-builder`,
// `orca-cli-bridge` ou `png`. `graph-builder.ts` reexporta tudo daqui para consumidores Node.
import type {
  AgentEngine,
  FlowStage,
  ItemTimelineNode,
  TaskFlowItem,
  TaskStatus,
  WorkerAttentionKind
} from '../types'

export const PR_REF_PATTERN = /^([\w.-]+)\/([\w.-]+)#(\d+)$/
const PR_URL_NUMBER = /\/(?:pull|issues)\/(\d+)/

/** Inferido de URL/ref de PR; compartilhado com `extractPrInfo` no `graph-builder`. */
export function inferPrNumber(...values: (string | number | null | undefined)[]): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value !== 'string') continue
    const fromUrl = PR_URL_NUMBER.exec(value)
    if (fromUrl) return Number(fromUrl[1])
    const fromRef = PR_REF_PATTERN.exec(value.trim())
    if (fromRef) return Number(fromRef[3])
  }
  return undefined
}

/** Rótulo pt-BR do estado de um PR (`open` -> `Aberto`, etc.). */
export function prStateLabel(state?: string | null): string {
  const value = (state ?? '').trim().toLowerCase()
  if (value === 'open' || value === 'opened') return 'Aberto'
  if (value === 'merged') return 'Mergeado'
  if (value === 'closed') return 'Fechado'
  if (value === 'draft') return 'Rascunho'
  return state?.trim() ?? ''
}

/** Entrada escalar de `formatPrLabel` (nunca o objeto bruto do JSON). */
export interface PrLabelInput {
  prNumber?: number
  ref?: string | null
  state?: string | null
  url?: string | null
}

/** Pílula limpa de PR: `PR #67413 · Aberto` (nunca `[object Object]`). */
export function formatPrLabel(pr?: PrLabelInput): string {
  if (!pr) return ''
  const ref = (pr.ref ?? '').trim()
  const refMatch = PR_REF_PATTERN.exec(ref) ?? (pr.url ? PR_REF_PATTERN.exec(pr.url) : null)
  const number = pr.prNumber ?? inferPrNumber(pr.url ?? undefined, ref)
  const id = number != null ? `#${number}` : refMatch ? `#${refMatch[3]}` : ''
  const base = id ? `PR ${id}` : 'PR'
  const state = prStateLabel(pr.state)
  return state ? `${base} · ${state}` : base
}

/** `formatPrLabel` a partir dos campos do `TaskFlowItem`. */
export function prLabelForItem(
  item: Pick<TaskFlowItem, 'linkedPrNumber' | 'linkedPrRef' | 'linkedPrState' | 'linkedPrUrl'>
): string {
  if (item.linkedPrNumber == null && !item.linkedPrRef && !item.linkedPrUrl) return ''
  return formatPrLabel({
    prNumber: item.linkedPrNumber,
    ref: item.linkedPrRef,
    state: item.linkedPrState,
    url: item.linkedPrUrl
  })
}

/** Tom visual do PR (classe `pr-pill <tone>` no painel). */
export function prStateTone(state?: string | null): 'open' | 'merged' | 'closed' | 'neutral' {
  const value = (state ?? '').trim().toLowerCase()
  if (value === 'open' || value === 'opened') return 'open'
  if (value === 'merged') return 'merged'
  if (value === 'closed') return 'closed'
  return 'neutral'
}

/** Texto comparável: sem espaços repetidos, caixa baixa e pontuação final. */
export function normalizeComparableText(text?: string | null): string {
  return (text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[.!?…]+$/g, '')
}

const NEXT_STEP_PREFIX = /^(aguardando|bloqueado(?: pelo worker)?|próximo passo:)\s*/

/** `waitText` e `nextStepLabel` praticamente iguais? Evita bloco duplicado no Drawer. */
export function isRedundantNextStep(
  waitText?: string | null,
  nextStepLabel?: string | null
): boolean {
  const wait = normalizeComparableText(waitText)
  const next = normalizeComparableText(nextStepLabel)
  if (!wait || !next) return false
  if (wait === next) return true
  const waitCore = normalizeComparableText(wait.replace(/^aguardando\s+/, ''))
  const nextCore = normalizeComparableText(next.replace(NEXT_STEP_PREFIX, ''))
  if (waitCore && nextCore && waitCore === nextCore) return true
  return wait.includes(next) || next.includes(wait)
}

const STAGE_SHORT: Record<FlowStage, string> = {
  spec: '1·AUT',
  autor: '1·AUT',
  'review-local': '1·AUT',
  auditor: '2·AUD',
  'repo-xeon': '3·REP',
  release: '4·REL',
  'human-gate': 'GATE'
}

/** Badge curta de estágio usada na tabela compacta (`1·AUT`, `2·AUD`, ...). */
export function stageShortLabel(stage: FlowStage): string {
  return STAGE_SHORT[stage] ?? '—'
}

const STAGE_LONG: Record<FlowStage, string> = {
  spec: '1·Autor',
  autor: '1·Autor',
  'review-local': '1·Autor',
  auditor: '2·Auditor-3D',
  'repo-xeon': '3·Repo-Xeon',
  release: '4·Release',
  'human-gate': 'Human Gate'
}

/** Rótulo legível de estágio usado no Drawer. */
export function stageLongLabel(stage: FlowStage): string {
  return STAGE_LONG[stage] ?? stage
}

/** Rótulo semântico pt-BR de status de item. */
export function taskStatusLabel(status: TaskStatus | string): string {
  switch (status) {
    case 'needs-you':
      return 'Needs you'
    case 'in-progress':
      return 'Em execução'
    case 'reviewing':
      return 'Revisando'
    case 'waiting':
      return 'Aguardando'
    case 'planned':
      return 'Planejado'
    case 'done':
      return 'Concluído'
    case 'blocked':
      return 'Bloqueado'
    default:
      return String(status)
  }
}

/**
 * Pílula semântica de status da coluna 1 da esteira (Opção A): legível e alinhada à legenda
 * do rodapé, em vez das siglas `1-AUT` / `2-AUD`. O estágio continua no tooltip e no Drawer.
 */
export function taskStatusPillLabel(status: TaskStatus | string): string {
  switch (status) {
    case 'needs-you':
      return '● Você'
    case 'blocked':
      return '● Erro'
    case 'in-progress':
      return '● Ativo'
    case 'reviewing':
      return '● Revisão'
    case 'waiting':
      return '● Aguard.'
    case 'planned':
      return '○ Planej.'
    case 'done':
      return '● Feito'
    default:
      return String(status)
  }
}

/** Idade compacta desde a criação (`<1m`, `12m`, `9h`, `32h`, `7d`). */
export function formatAgeCompact(atMs: number | undefined, now: number): string {
  if (atMs == null || !Number.isFinite(atMs) || atMs <= 0) return ''
  const diff = Math.max(0, now - atMs)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 72) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

/** Faixa de idade usada na barra discreta da coluna `Aberto há`. */
export function ageBand(atMs: number | undefined, now: number): 'fresh' | 'medium' | 'old' | 'none' {
  if (atMs == null || !Number.isFinite(atMs) || atMs <= 0) return 'none'
  const hours = Math.max(0, now - atMs) / 3_600_000
  if (hours < 24) return 'fresh'
  if (hours < 72) return 'medium'
  return 'old'
}

/** Traduz o estado de checks de um PR para pt-BR (`pending` -> `pendentes`). */
export function translatePrChecks(checks?: string | null): string {
  const value = (checks ?? '').trim()
  if (!value) return ''
  const map: Record<string, string> = {
    pending: 'pendentes',
    queued: 'na fila',
    in_progress: 'em andamento',
    running: 'em andamento',
    success: 'aprovados',
    succeeded: 'aprovados',
    passed: 'aprovados',
    passing: 'aprovados',
    failure: 'falharam',
    failed: 'falharam',
    failing: 'falharam',
    error: 'falharam',
    cancelled: 'cancelados',
    canceled: 'cancelados',
    skipped: 'ignorados',
    neutral: 'neutros'
  }
  return map[value.toLowerCase()] ?? value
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

/** Rótulo legível do último estado do worker (`succeeded` -> `Concluído`). */
export function workerStateLabel(state?: string | null): string {
  const value = (state ?? '').trim().toLowerCase()
  if (!value) return '—'
  if (value === 'succeeded' || value === 'completed' || value === 'success' || value === 'done') {
    return 'Concluído'
  }
  if (value === 'stopped' || value === 'evicted' || value === 'abandoned') return 'Interrompido'
  if (value === 'failed' || value === 'error') return 'Falhou'
  if (value === 'working' || value === 'running' || value === 'ready') return 'Executando'
  if (value === 'waiting' || value === 'pending' || value === 'blocked') return 'Aguardando'
  return state?.trim() ?? '—'
}

/** Tom semântico do estado do worker para classes `pill st-*`. */
export function workerStateTone(state?: string | null): 'done' | 'error' | 'work' | 'wait' | 'idle' {
  const value = (state ?? '').trim().toLowerCase()
  if (value === 'succeeded' || value === 'completed' || value === 'success' || value === 'done') {
    return 'done'
  }
  if (value === 'failed' || value === 'error') return 'error'
  if (value === 'working' || value === 'running' || value === 'ready') return 'work'
  if (value === 'waiting' || value === 'pending' || value === 'blocked') return 'wait'
  return 'idle'
}

/** Rótulo curto do motor na UI (`Antigravity` / `OpenCode Go`). */
export function engineLabel(engine?: AgentEngine | string | null): string {
  const value = (engine ?? '').trim().toLowerCase()
  if (value === 'antigravity') return 'Antigravity'
  if (value === 'opencode') return 'OpenCode Go'
  return value ? value : 'Motor'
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
  /(credit|crédito|credito|quota|\bcotas?\b|balance|saldo|billing|insufficient|payment|rate[\s_-]?limit|limit[\s_-]?exceeded|(?<![a-z0-9_])(?:http\s*)?402(?![a-z0-9_]))/i
const PERMISSION_PATTERN = /(permission|permiss|approv|aprova)/i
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

  const permission =
    signal?.permissionBlocked === true ||
    state === 'permission' ||
    categories.includes('permission') ||
    PERMISSION_PATTERN.test(`${reason} ${outcome} ${categoryText}`)
  if (permission) {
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
  const failedState = isFailedState(state)
  const categoryFailure = categories.some(
    (category) => CREDIT_PATTERN.test(category) || FAILURE_PATTERN.test(category)
  )
  const successfulOutcome = SUCCESS_OUTCOME_PATTERN.test(outcome)
  const failureSignal =
    failedState || categoryFailure || (!successfulOutcome && Boolean(reason || outcome))

  const creditText = [reason, outcome, categoryText, failureSignal ? lastMessage : '']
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
  if (failedState || FAILURE_PATTERN.test(failureText)) {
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

/** Tipo de host de um worker (`hostKind` explícito ou inferido do rótulo/`hostId`). */
export function hostKindOf(
  hostKind?: string | null,
  host?: string | null
): 'local' | 'ssh' {
  const kind = trimmed(hostKind).toLowerCase()
  if (kind === 'ssh') return 'ssh'
  if (kind === 'local') return 'local'
  const value = trimmed(host).toLowerCase()
  if (
    value === 'ssh' ||
    value === 'notebook' ||
    value.startsWith('runtime:') ||
    value.startsWith('ssh:')
  ) {
    return 'ssh'
  }
  return 'local'
}

/** Rótulo genérico de host a partir do id canônico ou do valor bruto. */
export function hostLabelOf(value?: string | null): 'Local' | 'SSH' {
  const raw = trimmed(value).toLowerCase()
  if (!raw || raw === 'local') return 'Local'
  if (raw === 'ssh' || raw === 'notebook' || raw.startsWith('runtime:') || raw.startsWith('ssh:')) {
    return 'SSH'
  }
  return 'SSH'
}
