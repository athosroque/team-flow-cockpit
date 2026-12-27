import type { FlowStage, TaskFlowItem, TaskStatus, WorkerExecution } from '../../types'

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

/**
 * Título normalizado para comparação tolerante (caixa, acentos, espaços, pontuação e
 * prefixos repetidos), usada para não repetir `Tarefa` quando ela é só o título do item.
 */
export function normalizeTitleForComparison(text?: string | null): string {
  let tokens = (text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  let changed = true
  while (changed && tokens.length > 1) {
    changed = false
    for (let size = Math.floor(tokens.length / 2); size >= 1; size -= 1) {
      const first = tokens.slice(0, size).join(' ')
      const second = tokens.slice(size, size * 2).join(' ')
      if (first && first === second) {
        tokens = tokens.slice(size)
        changed = true
        break
      }
    }
  }
  const labelPrefix = /^(?:pedido(?: direto)?|tarefa|item)(?: \d+)? /
  while (labelPrefix.test(tokens.join(' '))) {
    tokens = tokens.join(' ').replace(labelPrefix, '').split(' ').filter(Boolean)
  }
  return tokens.join(' ').trim()
}

const TITLE_STOPWORDS = new Set(['de', 'da', 'do', 'dos', 'das', 'em', 'no', 'na', 'via', 'para', 'com', 'e'])

function significantTitleTokens(normalized: string): string[] {
  return normalized
    .split(' ')
    .filter((token) => Boolean(token) && !TITLE_STOPWORDS.has(token))
}

/** `true` quando dois títulos são equivalentes ignorando caixa, pontuação, prefixos repetidos e stopwords. */
export function titlesEquivalentForUi(a?: string | null, b?: string | null): boolean {
  const left = normalizeTitleForComparison(a)
  const right = normalizeTitleForComparison(b)
  if (!left || !right) return false
  if (left === right) return true
  const leftTokens = new Set(significantTitleTokens(left))
  const rightTokens = new Set(significantTitleTokens(right))
  if (leftTokens.size === 0 || rightTokens.size === 0) return false
  let intersection = 0
  for (const token of leftTokens) {
    if (rightTokens.has(token)) intersection += 1
  }
  const union = leftTokens.size + rightTokens.size - intersection
  const jaccard = union > 0 ? intersection / union : 0
  const containment = intersection / Math.min(leftTokens.size, rightTokens.size)
  return jaccard >= 0.7 || containment >= 0.7
}

export function shortModelName(label?: string | null): string {
  const clean = (label ?? '').trim()
  if (!clean) return ''
  const slash = clean.indexOf('/')
  if (slash < 0) return clean
  return clean.slice(slash + 1).trim() || clean
}

const DECORATIVE_MARKER = '(?:={2,}|#{1,6}|\\*{2,}|-{2,}|_{2,}|~{2,}|`{3,})'
const LEADING_DECORATION_RE = new RegExp(`^${DECORATIVE_MARKER}\\s*`)
const TRAILING_DECORATION_RE = new RegExp(`\\s*${DECORATIVE_MARKER}$`)
const MEANINGFUL_TEXT_RE = /[\p{L}\p{N}]/u

function stripDecorativeMarkers(value: string): string {
  let current = value.trim()
  let changed = true
  while (changed && current) {
    changed = false
    const next = current
      .replace(LEADING_DECORATION_RE, '')
      .replace(TRAILING_DECORATION_RE, '')
      .trim()
    if (next !== current) {
      current = next
      changed = true
    }
  }
  return current
}

function stripDecorativeFirstLine(value: string | null | undefined): string {
  const lines = (value ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length === 0) return ''
  const cleaned = stripDecorativeMarkers(lines[0])
  return MEANINGFUL_TEXT_RE.test(cleaned) ? cleaned : ''
}

/**
 * Limpa prefixos/sufixos decorativos (`===`, `###`, `**`, `---`) do título do worker.
 * Quando a 1ª linha é apenas cabeçalho decorativo (sem texto útil), prefere o título
 * limpo do item vinculado; se não houver fallback útil, tenta a próxima linha.
 */
export function cleanDecorativeTitle(
  value?: string | null,
  fallback?: string | null
): string {
  const lines = (value ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const fallbackClean = stripDecorativeFirstLine(fallback)
  if (lines.length === 0) return fallbackClean
  const firstClean = stripDecorativeMarkers(lines[0])
  if (MEANINGFUL_TEXT_RE.test(firstClean)) return firstClean
  if (fallbackClean) return fallbackClean
  for (const line of lines.slice(1)) {
    const cleaned = stripDecorativeMarkers(line)
    if (MEANINGFUL_TEXT_RE.test(cleaned)) return cleaned
  }
  return ''
}

const REDUNDANT_ITEM_TITLE_PREFIX_RE = /^(?:item\s*#?|#)(\d+)(?=\s|\(|[:—–-]|$)/i
const ITEM_TITLE_SEPARATOR_RE = /^([:—–-])\s*/

function stripItemTitlePrefixTail(rest: string): string | undefined {
  const trimmed = rest.trim()
  if (!trimmed) return undefined
  if (trimmed.startsWith('(')) {
    const close = trimmed.indexOf(')')
    if (close <= 1) return undefined
    const qualifier = trimmed.slice(1, close).trim()
    const after = trimmed.slice(close + 1).trim()
    if (!qualifier) return undefined
    if (!after) return qualifier
    const separator = ITEM_TITLE_SEPARATOR_RE.exec(after)
    if (!separator) return `${qualifier} ${after}`.trim()
    const content = after.slice(separator[0].length).trim()
    if (!content) return qualifier
    return separator[1] === ':'
      ? `${qualifier}: ${content}`
      : `${qualifier} ${separator[1]} ${content}`
  }
  const separator = ITEM_TITLE_SEPARATOR_RE.exec(trimmed)
  if (!separator) return trimmed
  return trimmed.slice(separator[0].length).trim() || undefined
}

/**
 * Remove o prefixo redundante `Item N:` / `Item #N:` / `Item N ` / `#N:` (inclusive com
 * qualificador entre parênteses antes do separador) do início do título quando o número do
 * item já aparece em badge/contexto. Nunca devolve vazio: mantém o título original quando o
 * prefixo é o texto inteiro e não toca em `Item N` no meio da frase. Quando `itemNumber` é
 * informado, um prefixo com outro número é preservado.
 */
export function stripRedundantItemTitlePrefix(
  title?: string | null,
  itemNumber?: number | null
): string {
  const raw = (title ?? '').trim()
  if (!raw) return ''
  const match = REDUNDANT_ITEM_TITLE_PREFIX_RE.exec(raw)
  if (!match) return raw
  if (
    typeof itemNumber === 'number' &&
    Number.isFinite(itemNumber) &&
    Number(match[1]) !== itemNumber
  ) {
    return raw
  }
  const stripped = stripItemTitlePrefixTail(raw.slice(match[0].length))
  return stripped || raw
}

function workspaceSlugKey(value: string): string {
  const clean = cleanBranchValue(value).toLowerCase()
  const tail = clean.split('/').filter(Boolean).pop() ?? clean
  return tail.replace(/^item\d+[-_]+/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/** `true` quando o texto é apenas o slug da worktree/branch (ex.: `worker-focus`). */
export function looksLikeWorkspaceSlugTitle(
  text?: string | null,
  workspaceLabel?: string | null,
  worktreeBranch?: string | null
): boolean {
  const candidate = workspaceSlugKey(text ?? '')
  if (!candidate) return false
  for (const raw of [workspaceLabel, worktreeBranch]) {
    const clean = cleanBranchValue(raw ?? '')
    if (!clean) continue
    const variants = [
      clean,
      clean.split('/').filter(Boolean).pop() ?? '',
      clean.replace(/^item\d+[-_]+/i, '')
    ]
    for (const variant of variants) {
      if (variant && workspaceSlugKey(variant) === candidate) return true
    }
  }
  return false
}

export function workerReadableTitle(
  worker: Pick<WorkerExecution, 'title' | 'workspaceLabel' | 'worktreeBranch' | 'dispatchId'> & {
    itemTitle?: string | null
    fullTitle?: string | null
    usage?: { taskTitle?: string | null } | null
  }
): string {
  const titleCandidates = [
    cleanDecorativeTitle(worker.title, worker.itemTitle),
    cleanDecorativeTitle(worker.fullTitle, worker.itemTitle),
    cleanDecorativeTitle(worker.usage?.taskTitle, worker.itemTitle)
  ].filter(Boolean)
  const realTitle = titleCandidates.find(
    (candidate) => !looksLikeWorkspaceSlugTitle(candidate, worker.workspaceLabel, worker.worktreeBranch)
  )
  if (realTitle) return realTitle
  const cleanRaw = cleanDecorativeTitle(worker.itemTitle)
  if (cleanRaw && !looksLikeWorkspaceSlugTitle(cleanRaw, worker.workspaceLabel, worker.worktreeBranch)) {
    return cleanRaw
  }
  const workspace = cleanBranchValue(worker.workspaceLabel)
  if (workspace) return workspace
  const branch = cleanBranchValue(worker.worktreeBranch)
  if (branch) return branch
  return worker.dispatchId
}

function cleanBranchValue(branch?: string | null): string {
  return (branch ?? '').trim().replace(/^refs\/heads\//, '')
}

/** Branch apenas repete o slug/nome da worktree (ex.: `owner/feat-x` para `feat-x`). */
export function isRedundantWorkspaceBranch(
  worktreeName?: string | null,
  branch?: string | null
): boolean {
  const name = cleanBranchValue(worktreeName).toLowerCase()
  const branchName = cleanBranchValue(branch).toLowerCase()
  if (!name || !branchName) return false
  if (name === branchName || branchName.endsWith(`/${name}`)) return true
  const nameSlug = name.split('/').filter(Boolean).pop() ?? name
  const branchSlug = branchName.split('/').filter(Boolean).pop() ?? branchName
  const canonical = (value: string) => value.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return canonical(nameSlug) === canonical(branchSlug)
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
  spec: '1·EXE',
  autor: '1·EXE',
  'review-local': '1·EXE',
  auditor: '2·REV',
  integration: '3·INT',
  release: '4·VAL',
  'human-gate': 'GATE'
}

/** Badge curta de estágio usada na tabela compacta (`1·AUT`, `2·AUD`, ...). */
export function stageShortLabel(stage: FlowStage): string {
  return STAGE_SHORT[stage] ?? '—'
}

const STAGE_LONG: Record<FlowStage, string> = {
  spec: '1·Execução',
  autor: '1·Execução',
  'review-local': '1·Execução',
  auditor: '2·Revisão',
  integration: '3·Integração',
  release: '4·Validação',
  'human-gate': 'Decisão humana'
}

/** Rótulo legível de estágio usado no Drawer (com override opcional do overlay local). */
export function stageLongLabel(
  stage: FlowStage,
  labels?: Record<string, string>
): string {
  const custom = labels?.[stage]?.trim()
  return custom || STAGE_LONG[stage] || stage
}

const TASK_STATUS_ALIASES: Record<string, string> = {
  'needs-you': 'needs-you',
  needsyou: 'needs-you',
  needs: 'needs-you',
  'waiting-for-owner': 'needs-you',
  waitingforowner: 'needs-you',
  'waiting-on-owner': 'needs-you',
  'human-gate': 'needs-you',
  'in-progress': 'in-progress',
  inprogress: 'in-progress',
  working: 'in-progress',
  active: 'in-progress',
  running: 'in-progress',
  reviewing: 'reviewing',
  waiting: 'waiting',
  planned: 'planned',
  done: 'done',
  completed: 'done',
  blocked: 'blocked',
  cancelled: 'cancelled',
  canceled: 'cancelled'
}

/**
 * Normaliza status bruto do Orca (`needs_you`, `working`, `canceled`, camelCase/snake_case)
 * para a chave canônica hifenizada do painel. Nunca depende de texto de pergunta/descrição.
 */
export function normalizeStatusKey(value: unknown): string {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase()
  if (!raw) return ''
  const hyphen = raw.replace(/[\s_]+/g, '-')
  const compact = raw.replace(/[\s_-]+/g, '')
  return TASK_STATUS_ALIASES[hyphen] ?? TASK_STATUS_ALIASES[compact] ?? hyphen
}

export const QUESTION_PREVIEW_MAX_CHARS = 120

function questionInlineText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const clean = value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return clean || undefined
}

function questionFromCollection(value: unknown): string | undefined {
  const entries = Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : []
  for (const entry of entries) {
    if (typeof entry === 'string') {
      const text = questionInlineText(entry)
      if (text) return text
      continue
    }
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    for (const key of ['question', 'prompt', 'text', 'gist', 'label']) {
      const text = questionInlineText(record[key])
      if (text) return text
    }
  }
  return undefined
}

/**
 * Extrai a pergunta aberta real do `question` do Orca (`needs_you`): aceita string ou objeto
 * (`decisions[].question`, `questions[].prompt`, `text`, `gist`), sanitizando quebras de linha.
 */
export function extractRawQuestionText(question: unknown): string | undefined {
  if (typeof question === 'string') return questionInlineText(question)
  if (!question || typeof question !== 'object') return undefined
  const record = question as Record<string, unknown>
  const structured =
    questionFromCollection(record.decisions) ?? questionFromCollection(record.questions)
  if (structured) return structured
  for (const key of ['text', 'gist', 'question', 'prompt']) {
    const text = questionInlineText(record[key])
    if (text) return text
  }
  return undefined
}

/** Texto da prévia da pergunta em 1 linha, truncado em ~120 chars com `…`. */
export function questionPreviewText(value: unknown, max = QUESTION_PREVIEW_MAX_CHARS): string {
  const raw =
    typeof value === 'string' ? questionInlineText(value) : extractRawQuestionText(value)
  if (!raw) return ''
  if (!Number.isFinite(max) || max <= 0) return ''
  if (raw.length <= max) return raw
  return `${raw.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

/** Rótulo semântico pt-BR de status de item. */
export function taskStatusLabel(status: TaskStatus | string): string {
  const key = normalizeStatusKey(status)
  switch (key) {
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
    case 'cancelled':
      return 'Cancelado'
    case 'blocked':
      return 'Bloqueado'
    case 'stopped':
    case 'stop-unknown':
    case 'interrupted':
    case 'abandoned':
    case 'evicted':
      return 'Interrompido'
    case 'failed':
    case 'error':
    case 'errored':
      return 'Falhou'
    default:
      return String(status ?? '')
  }
}

/**
 * Pílula semântica de status da coluna 1 da esteira (Opção A): legível e alinhada à legenda
 * do rodapé, em vez das siglas `1-AUT` / `2-AUD`. O estágio continua no tooltip e no Drawer.
 */
export function taskStatusPillLabel(status: TaskStatus | string): string {
  switch (normalizeStatusKey(status)) {
    case 'needs-you':
      return '? Precisa de você'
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
    case 'cancelled':
      return '● Cancelado'
    default:
      return String(status ?? '')
  }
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

/** Rótulo legível do último estado do worker (`succeeded` -> `Concluído`). */
export function workerStateLabel(state?: string | null): string {
  const value = normalizeStatusKey(state)
  if (!value) return '—'
  if (value === 'succeeded' || value === 'completed' || value === 'success' || value === 'done') {
    return 'Concluído'
  }
  if (
    value === 'stopped' ||
    value === 'stop-unknown' ||
    value === 'evicted' ||
    value === 'abandoned' ||
    value === 'interrupted'
  ) {
    return 'Interrompido'
  }
  if (
    value === 'failed' ||
    value === 'error' ||
    value === 'errored' ||
    value === 'timeout' ||
    value === 'timed-out'
  ) {
    return 'Falhou'
  }
  if (
    value === 'working' ||
    value === 'running' ||
    value === 'ready' ||
    value === 'active' ||
    value === 'in-progress' ||
    value === 'inprogress'
  ) {
    return 'Executando'
  }
  if (value === 'waiting' || value === 'pending' || value === 'blocked' || value === 'queued') {
    return 'Aguardando'
  }
  return state?.trim() || '—'
}

/** Tom semântico do estado do worker para classes `pill st-*`. */
export function workerStateTone(state?: string | null): 'done' | 'error' | 'work' | 'wait' | 'idle' {
  const value = normalizeStatusKey(state)
  if (value === 'succeeded' || value === 'completed' || value === 'success' || value === 'done') {
    return 'done'
  }
  if (
    value === 'failed' ||
    value === 'error' ||
    value === 'errored' ||
    value === 'timeout' ||
    value === 'timed-out'
  ) {
    return 'error'
  }
  if (
    value === 'stopped' ||
    value === 'stop-unknown' ||
    value === 'evicted' ||
    value === 'abandoned' ||
    value === 'interrupted'
  ) {
    return 'wait'
  }
  if (
    value === 'working' ||
    value === 'running' ||
    value === 'ready' ||
    value === 'active' ||
    value === 'in-progress' ||
    value === 'inprogress'
  ) {
    return 'work'
  }
  if (value === 'waiting' || value === 'pending' || value === 'blocked' || value === 'queued') {
    return 'wait'
  }
  return 'idle'
}
