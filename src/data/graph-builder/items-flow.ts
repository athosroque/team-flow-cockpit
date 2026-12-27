// Itens/PR, estágio, status, próximo passo, origem, repositório e ordenação.
// Contratos `ItemContext`/`PrInfo`/`ItemTimeline`; depende de `chat-model` e `worker-live`.

import { overlayLookup } from '../local-overlay'
import { resolvePrInfo, type ResolvedPrSource } from '../resolved-pr'
import { inferPrNumber, extractRawQuestionText, normalizeStatusKey, PR_REF_PATTERN } from '../view-helpers'
import { classifyEsteiraSignals, handoffTargetKindOf } from '../esteira-classificacao'
import type { HandoffTargetKind } from '../esteira-classificacao'
import type { AgentEngine, BuildInput, FlowStage, ItemTimelineNode, RawItem, RawItemLink, TaskFlowItem, TaskStatus } from '../../types'
import { splitReturnSubjectBody } from '../pedido-text'
import { isEmptyToolInputValue } from '../tool-input'

import { cleanText, short } from './chat-model'
import { findWorktree, resolveWorktreeAgentForWorker, terminalOutcomeOfRawWorker, workspaceWorkerCount } from './worker-live'

export interface ItemContext {
  now: number
  showDoneHours: number
  activeDispatches: ReadonlySet<string>
  ownerEngine: AgentEngine
  ownerBotName: string
}

export function lastDispatchLink(item: RawItem): RawItemLink | null {
  const links = (item.links ?? []).filter((link) => link.kind === 'dispatch')
  if (links.length === 0) return null
  return links.reduce((latest, link) =>
    (link.settledAt ?? link.startedAt ?? 0) >= (latest.settledAt ?? latest.startedAt ?? 0)
      ? link
      : latest
  )
}

/** Dados normalizados de PR extraídos de `links[]`; nenhum objeto bruto vaza para a UI. */
export interface PrInfo {
  url?: string
  number?: number
  state?: string
  checks?: string
  /** Revisão registrada no PR (`links[].pr.review`), ex.: `approved`. */
  review?: string
  ref?: string
  /** Worktree vinculado ao PR (`links[].pr.worktreeId`), para recuperar o workspace. */
  worktreeId?: string
}

/** Só aceita URLs `http(s)`; ignora strings cruas e esquemas perigosos (`javascript:`, `file:`, `data:`...). */
function httpUrl(value: unknown): string | undefined {
  const clean = cleanText(value)
  return clean && /^https?:\/\//i.test(clean) ? clean : undefined
}

/** Extrai o texto da pergunta aberta real, aceitando string ou objeto estruturado do Orca. */
export function extractQuestionText(question: RawItem['question']): string | undefined {
  return extractRawQuestionText(question)
}

/** `owner/repo#123` vira URL do GitHub; URLs prontas passam direto. */
function prUrlFromRef(ref: string | null | undefined): string | undefined {
  const value = ref?.trim()
  if (!value) return undefined
  if (/^https?:\/\//i.test(value)) return value
  const match = PR_REF_PATTERN.exec(value)
  if (!match) return undefined
  return `https://github.com/${match[1]}/${match[2]}/pull/${match[3]}`
}

/**
 * Extrai o PR de `links[]` aceitando `pr` como URL (`string`), objeto estruturado ou `null`
 * e o fallback legado `kind === 'pr'`. Devolve sempre campos escalares — nunca o objeto bruto
 * que viraria `[object Object]` no painel.
 */
function extractFormalPrInfo(item: RawItem): PrInfo | undefined {
  for (const link of item.links ?? []) {
    const pr = link.pr
    if (typeof pr === 'string') {
      const url = httpUrl(pr)
      if (!url) continue
      const state = cleanText(link.state)
      const number = inferPrNumber(url)
      return {
        url,
        ...(number != null ? { number } : {}),
        ...(state ? { state } : {})
      }
    }
    if (pr && typeof pr === 'object') {
      const ref = cleanText(pr.ref)
      const url = httpUrl(pr.url) ?? httpUrl(link.url) ?? httpUrl(prUrlFromRef(ref))
      const number = inferPrNumber(pr.number, url, ref)
      const state = cleanText(pr.state) ?? cleanText(link.state)
      const checks = cleanText(pr.checks)
      const review = cleanText(pr.review)
      const worktreeId = cleanText(pr.worktreeId)
      if (!url && number == null && !ref) continue
      return {
        ...(url ? { url } : {}),
        ...(number != null ? { number } : {}),
        ...(state ? { state } : {}),
        ...(checks ? { checks } : {}),
        ...(review ? { review } : {}),
        ...(ref ? { ref } : {}),
        ...(worktreeId ? { worktreeId } : {})
      }
    }
    if (link.kind === 'pr' && (link.ref || link.url)) {
      const ref = cleanText(link.ref)
      const url = httpUrl(link.url) ?? httpUrl(prUrlFromRef(ref))
      const number = inferPrNumber(url, ref)
      const state = cleanText(link.state)
      if (!url && number == null && !ref) continue
      return {
        ...(url ? { url } : {}),
        ...(number != null ? { number } : {}),
        ...(state ? { state } : {}),
        ...(ref ? { ref } : {})
      }
    }
  }
  return undefined
}

function collectItemPrTexts(item: RawItem): Array<{ text?: string | null; source?: ResolvedPrSource }> {
  const record = item as unknown as Record<string, unknown>
  const texts: Array<{ text?: string | null; source?: ResolvedPrSource }> = []
  const push = (value: unknown, source: ResolvedPrSource): void => {
    const clean = cleanText(value)
    if (clean) texts.push({ text: clean, source })
  }
  push(item.description, 'item-link')
  push(item.doneMeans, 'item-link')
  push(item.title, 'item-link')
  push(item.wait && typeof item.wait === 'object' ? item.wait.text : undefined, 'item-link')
  push(extractQuestionText(item.question), 'event')
  push(record.closeNote, 'close-note')
  push(record.close_note, 'close-note')
  push(record.notes, 'comment')
  push(record.note, 'comment')
  for (const link of item.links ?? []) {
    if (!link || typeof link !== 'object') continue
    push(link.report?.subject, 'worker-report')
    push(link.report?.body, 'worker-report')
    push(link.title, 'worker-report')
    push(link.url, 'item-link')
    push(link.ref, 'item-link')
    if (link.pr && typeof link.pr === 'object') {
      const pr = link.pr
      push(pr.url, 'item-link')
      push(pr.ref, 'item-link')
      push(pr.title, 'worker-report')
    }
  }
  return texts
}

export function extractPrInfo(item: RawItem): PrInfo | undefined {
  const formal = extractFormalPrInfo(item)
  const record = item as unknown as Record<string, unknown>
  const resolved = resolvePrInfo({
    linked: formal
      ? {
          url: formal.url,
          number: formal.number,
          state: formal.state,
          checks: formal.checks,
          ref: formal.ref
        }
      : undefined,
    texts: collectItemPrTexts(item),
    repo:
      cleanText(record.repo) || cleanText(record.repoName) || cleanText(record.repo_name) || null,
    knownState: cleanText(record.linkedPrState) || cleanText(record.linked_pr_state) || null
  })
  if (formal) {
    const candidate = resolved?.state?.trim()
    const candidateExplicit = candidate?.toLowerCase() === 'merged' || candidate?.toLowerCase() === 'closed'
    if (candidate && candidateExplicit && candidate !== formal.state) {
      return { ...formal, state: candidate }
    }
    if (!formal.state && candidate && candidate.toLowerCase() !== 'open') {
      return { ...formal, state: candidate }
    }
    return formal
  }
  if (!resolved) return undefined
  return {
    ...(resolved.url ? { url: resolved.url } : {}),
    ...(resolved.number != null ? { number: resolved.number } : {}),
    ...(resolved.state ? { state: resolved.state } : {}),
    ...(resolved.checks ? { checks: resolved.checks } : {}),
    ...(resolved.ref ? { ref: resolved.ref } : {})
  }
}

/** Estados de falha/interrupção explícitos de um dispatch. */
export function isFailureState(state: string): boolean {
  const value = state.trim().toLowerCase()
  return (
    value.includes('fail') ||
    value === 'error' ||
    value === 'stopped' ||
    value === 'evicted' ||
    value === 'eviction' ||
    value === 'abandoned' ||
    value === 'abandon' ||
    value === 'timeout' ||
    value === 'timed_out'
  )
}

/** Estados que indicam sucesso ou atividade sadia (não podem serializar `reason` em falha). */
export function isSuccessOrActiveState(state: string): boolean {
  const value = state.trim().toLowerCase()
  return (
    value === 'completed' ||
    value === 'succeeded' ||
    value === 'success' ||
    value === 'done' ||
    value === 'ok' ||
    value === 'working' ||
    value === 'running' ||
    value === 'ready' ||
    value === 'waiting' ||
    value === 'pending' ||
    value === 'in-progress' ||
    value === 'in_progress' ||
    value === 'active' ||
    value === 'permission' ||
    value === 'planned'
  )
}

function isFailed(link: RawItemLink | null): boolean {
  if (!link) return false
  const state = cleanText(link.state) ?? ''
  if (isFailureState(state)) return true
  return Boolean(cleanText(link.reason)) && !isSuccessOrActiveState(state)
}

/** URL de uma issue vinculada ao item (`kind === 'issue'` ou `link.url` fora de PR/dispatch). */
export function issueLink(item: RawItem): string | undefined {
  for (const link of item.links ?? []) {
    if (link.kind === 'issue' && (link.url || link.ref)) {
      const url = httpUrl(link.url) ?? httpUrl(link.ref)
      if (url) return url
    }
  }
  for (const link of item.links ?? []) {
    if (link.kind !== 'pr' && link.kind !== 'dispatch') {
      const url = httpUrl(link.url)
      if (url) return url
    }
  }
  return undefined
}

const FLOW_STAGES = new Set<FlowStage>([
  'spec',
  'autor',
  'review-local',
  'auditor',
  'integration',
  'release',
  'human-gate'
])

/** Normaliza uma chave de estágio do overlay local; valores inválidos são ignorados. */
export function normalizeFlowStage(value: string | undefined | null): FlowStage | undefined {
  const clean = (value ?? '').trim().toLowerCase()
  return FLOW_STAGES.has(clean as FlowStage) ? (clean as FlowStage) : undefined
}

export interface DeriveStageSignals {
  /** Nome/id do bot destino do handoff quando difere do dono do item. */
  handoffTargetName?: string | null
  /** Papel do bot destino (quando conhecido) para reconhecer Auditor/Repo-Xeon/Validador. */
  handoffTargetRole?: string | null
  /** Classificação do destino já resolvida pelo coletor, quando houver. */
  handoffTargetKind?: HandoffTargetKind | null
  /** Quantidade de workers ativos agora vinculados ao item (liveness live/estado ativo). */
  activeWorkerCount?: number
  /** `true` quando existe worker ativo do autor/dono rodando no item. */
  activeAuthorWorker?: boolean
  /** Handoff especializado com worker ativo agora (Validador/Repo-Xeon/Auditor). */
  activeHandoffTarget?: HandoffTargetKind | null
  ownerBotId?: string | null
  ownerBotName?: string | null
}

export interface DeriveStageOptions {
  /** Mapa opcional `bot/pasta/nome -> estágio` vindo do overlay local. */
  botStages?: Record<string, string>
  /** Resolve estágio pelo bot informado no item (assignee/owner). */
  botStageLookup?: (candidate: { name?: string | null; botId?: string | null }) => FlowStage | undefined
  /** Sinais reais do snapshot (workers/liveness, PR, handoff) usados na classificação. */
  signals?: DeriveStageSignals
}

/**
 * Estágio determinístico do item: overlay local (fallback explícito) + sinais reais
 * (status, workers ativos, estado/revisão do PR, handoff/assignee). Título, branch e
 * nome de worktree nunca promovem estágio.
 */
export function deriveStage(
  item: RawItem,
  status: TaskStatus,
  options: DeriveStageOptions = {}
): FlowStage {
  const assignee = item.assignee ?? {}
  const owner = item.owner ?? {}
  const signals = options.signals ?? {}
  const ownerBotId = cleanText(signals.ownerBotId) ?? cleanText(owner.botId) ?? ''
  const ownerBotName = cleanText(signals.ownerBotName) ?? cleanText(owner.name) ?? ''
  let overlayStage: FlowStage | undefined
  const overrideCandidates: Array<{ name?: string | null; botId?: string | null }> = [
    { name: assignee.name, botId: assignee.botId },
    { name: owner.name, botId: owner.botId }
  ]
  for (const candidate of overrideCandidates) {
    const direct = normalizeFlowStage(
      overlayLookup(options.botStages, [candidate.name, candidate.botId])
    )
    if (direct) {
      overlayStage = direct
      break
    }
    const resolved = options.botStageLookup?.(candidate)
    if (resolved) {
      overlayStage = resolved
      break
    }
  }
  const assigneeName = cleanText(assignee.name)
  const assigneeId = cleanText(assignee.botId)
  const assigneeIsOwner =
    (assigneeId && ownerBotId && assigneeId.toLowerCase() === ownerBotId.toLowerCase()) ||
    (assigneeName && ownerBotName && assigneeName.toLowerCase() === ownerBotName.toLowerCase())
  const handoffTargetName =
    cleanText(signals.handoffTargetName) ??
    (assigneeIsOwner ? undefined : assigneeName ?? assigneeId)
  const handoffTargetKind =
    signals.handoffTargetKind ??
    (handoffTargetName
      ? handoffTargetKindOf([handoffTargetName, signals.handoffTargetRole])
      : null)
  const pr = extractPrInfo(item)
  const classification = classifyEsteiraSignals({
    status,
    activeWorkerCount: signals.activeWorkerCount ?? 0,
    activeAuthorWorker: signals.activeAuthorWorker === true,
    activeHandoffTarget: signals.activeHandoffTarget ?? null,
    handoffTarget: handoffTargetKind,
    hasAnyPr: Boolean(pr?.url || pr?.number != null || pr?.ref),
    prState: pr?.state ?? null,
    prReview: pr?.review ?? null,
    overlayStage: overlayStage ?? null
  })
  return classification.stage
}

/** Status visual. Ordem: needs-you, waiting, done, e então o estado do dispatch mais recente. */
export function deriveStatus(item: RawItem, ctx: ItemContext): TaskStatus {
  const raw = normalizeStatusKey(item.status ?? 'planned')
  if (raw === 'needs-you') return 'needs-you'
  if (raw === 'waiting') return 'waiting'
  if (raw === 'done' || raw === 'cancelled') return 'done'
  if (raw === 'planned') return 'planned'
  if (raw === 'blocked') return 'blocked'
  if (raw === 'reviewing') return 'reviewing'

  const links = (item.links ?? []).filter((link) => link.kind === 'dispatch')
  const active = links.find((link) => link.ref && ctx.activeDispatches.has(link.ref))
  if (active) return 'in-progress'
  const last = lastDispatchLink(item)
  if (last && isFailed(last)) return 'blocked'
  if (last && ctx.ownerEngine === 'antigravity') return 'reviewing'
  return 'in-progress'
}

const STAGE_BASE: Record<FlowStage, number> = {
  spec: 10,
  autor: 35,
  'review-local': 50,
  auditor: 65,
  integration: 80,
  release: 92,
  'human-gate': 60
}

/** Progresso 0..100 a partir do estágio, ajustado pelo status. Documentado no README. */
export function deriveProgress(stage: FlowStage, status: TaskStatus): number {
  const base = STAGE_BASE[stage] ?? 30
  let value = base
  if (status === 'done') value = 100
  else if (status === 'blocked') value = Math.min(base, 55)
  else if (status === 'reviewing') value = Math.max(base, 70)
  else if (status === 'in-progress') value = Math.min(99, base + 5)
  return Math.max(0, Math.min(100, value))
}

export interface NextStepContext {
  /** Ferramenta atual do worker/dispatch em execução (ex.: `bash`, `edit`). */
  currentTool?: string
  /** Nome do bot dono do item, para `aguardando revisão do <dono>`. */
  ownerBotName?: string
  /** Dispatches ativos no snapshot, para não sobrepor `wait`/`question` residuais. */
  activeDispatches?: ReadonlySet<string>
}

/** PR real linkado ao item (`url`/`number`/`state`); nunca heurística por título/doneMeans. */
function itemHasPrReference(item: RawItem): boolean {
  const pr = extractPrInfo(item)
  if (!pr) return false
  return Boolean(pr.url || pr.number != null || pr.state)
}

/** Próximo passo explícito em pt-BR, fiel ao estado real do item/worker. */
export function deriveNextStep(
  item: RawItem,
  status: TaskStatus,
  stage: FlowStage,
  lastDispatch?: string,
  maxLength = 240,
  context?: NextStepContext
): string {
  switch (status) {
    case 'needs-you': {
      const question = extractQuestionText(item.question)
      return question
        ? `Aguardando sua decisão: ${short(question, maxLength)}`
        : 'Aguardando sua decisão'
    }
    case 'waiting': {
      const waitText = cleanText(item.wait?.text)
      if (!waitText) return 'Aguardando liberação externa'
      const wait = short(waitText, maxLength)
      return /^aguardando\b/i.test(wait) ? wait : `Aguardando ${wait}`
    }
    case 'blocked':
      return lastDispatch
        ? `Bloqueado: worker ${lastDispatch} falhou — revisar`
        : 'Bloqueado: revisar falha do worker'
    case 'done':
      return 'Concluído'
    case 'reviewing':
      return 'Validando retorno do worker (revisão do bot estratégico)'
    case 'in-progress': {
      const worker = lastDispatch ? `Worker ${lastDispatch} executando` : 'Em execução'
      const tool = (context?.currentTool ?? '').trim()
      const workerWithTool = tool ? `${worker} (${short(tool, 40)})` : worker
      const activeDispatch =
        Boolean(tool) || Boolean(lastDispatch && context?.activeDispatches?.has(lastDispatch))
      if (stage === 'autor' || stage === 'review-local') {
        const waitText = cleanText(item.wait?.text)
        if (waitText && !activeDispatch) {
          const wait = short(waitText, maxLength)
          return /^aguardando\b/i.test(wait) ? wait : `Aguardando ${wait}`
        }
        const question = extractQuestionText(item.question)
        if (question && !activeDispatch) return `Aguardando sua decisão: ${short(question, maxLength)}`
        if (itemHasPrReference(item)) return `${workerWithTool} · abrir PR / aguardar CI`
        const owner = (context?.ownerBotName ?? '').trim()
        if (owner) return `${workerWithTool} · aguardando revisão do ${owner}`
        return workerWithTool
      }
      return workerWithTool
    }
    case 'planned':
    default:
      return 'Na fila — aguardando início'
  }
}

/** Ferramenta atual do dispatch ativo (via worktree do worker), quando conhecida. */
export function currentToolForDispatch(input: BuildInput, dispatchId?: string): string | undefined {
  const dispatch = (dispatchId ?? '').trim()
  if (!dispatch) return undefined
  const rawWorker = input.workers.find((worker) => worker.dispatchId === dispatch)
  if (!rawWorker || terminalOutcomeOfRawWorker(rawWorker)) return undefined
  const tree = rawWorker.workspace ? findWorktree(input.worktrees, rawWorker.workspace) : undefined
  const tool = (
    resolveWorktreeAgentForWorker(
      tree?.agents,
      rawWorker,
      false,
      workspaceWorkerCount(input, rawWorker) <= 1
    )?.toolName ?? ''
  ).trim()
  return tool ? short(tool, 40) : undefined
}

const CURRENT_TOOL_MAX_CHARS = 90

function currentToolActionLabel(toolName: string): string {
  const raw = toolName.trim()
  const lower = raw.toLowerCase()
  if (
    lower.includes('terminal') ||
    lower === 'bash' ||
    lower === 'shell' ||
    lower === 'exec_command' ||
    lower === 'run_command' ||
    lower === 'powershell' ||
    lower === 'cmd'
  ) {
    return 'Terminal'
  }
  if (lower.includes('read') || lower.includes('cat') || lower.includes('view')) return 'Read'
  if (
    lower.includes('edit') ||
    lower.includes('write') ||
    lower.includes('replace') ||
    lower.includes('patch')
  ) {
    return 'Edit'
  }
  if (
    lower.includes('search') ||
    lower.includes('grep') ||
    lower.includes('glob') ||
    lower.includes('find')
  ) {
    return 'Search'
  }
  if (lower.includes('web') || lower.includes('fetch') || lower.includes('http')) return 'Web'
  if (
    lower.includes('agent') ||
    lower.includes('task') ||
    lower.includes('dispatch') ||
    lower.includes('subagent')
  ) {
    return 'Subagent'
  }
  return raw || 'Tool'
}

export function formatWorkerCurrentTool(
  toolName: string | null | undefined,
  target?: string | null
): string | undefined {
  const rawName = cleanText(toolName)
  if (!rawName) return undefined
  const action = currentToolActionLabel(rawName)
  const cleanTarget = isEmptyToolInputValue(target) ? undefined : cleanText(target)
  return short(cleanTarget ? `${action} · ${cleanTarget}` : action, CURRENT_TOOL_MAX_CHARS)
}

const REQUEST_PATTERN_SOURCE =
  '(?:pedido|solicitad[oa]|solicita[cç][aã]o|requisi[cç][aã]o|request)\\s+(?:(?:feito|enviado)\\s+)?(?:pelo\\s+|pela\\s+|do\\s+|da\\s+|de\\s+|por\\s+)?'

const DIRECT_REQUEST_PATTERN = /\bpedido\s+direto\b|\brequest\s+direct\b/i

function ownerRequestPattern(ownerName: string): RegExp {
  const escaped = escapeRegExp(ownerName)
  return new RegExp(
    `\\b${REQUEST_PATTERN_SOURCE}${escaped}\\b|\\b${escaped}\\s+(?:pediu|solicitou|requested)\\b`,
    'i'
  )
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function firstKnownName(text: string, names: readonly string[]): string | undefined {
  const lowered = text.toLowerCase()
  let best: { name: string; index: number } | undefined
  for (const name of names) {
    const clean = name.trim()
    if (!clean) continue
    const index = lowered.indexOf(clean.toLowerCase())
    if (index < 0) continue
    if (!best || index < best.index || (index === best.index && clean.length > best.name.length)) {
      best = { name: clean, index }
    }
  }
  return best?.name
}

/** Remove crases, aspas e parênteses/colchetes ao redor de nomes sem alterar o texto original. */
function normalizeOriginText(source: string): string {
  return source.replace(/[`"'“”‘’]/g, ' ').replace(/[()[\]<>]/g, ' ')
}

function earliestNamedMatch(
  normalized: string,
  names: readonly string[],
  relationPattern: (escapedName: string) => string
): string | undefined {
  let best: { name: string; index: number } | undefined
  for (const rawName of names) {
    const clean = rawName.trim()
    if (!clean) continue
    const pattern = new RegExp(relationPattern(escapeRegExp(clean)), 'i')
    const match = pattern.exec(normalized)
    if (!match) continue
    if (!best || match.index < best.index) best = { name: clean, index: match.index }
  }
  return best?.name
}

/** Nome de bot imediatamente precedido por relação explícita de handoff/pedido na descrição. */
function knownViaInText(source: string, names: readonly string[]): string | undefined {
  const normalized = normalizeOriginText(source)
  const explicit = earliestNamedMatch(
    normalized,
    names,
    (escaped) =>
      `(?:\\bvia\\s*:?\\s*|\\b(?:handoff|delegad[oa]|repassad[oa]|solicitad[oa]|enviad[oa])\\s+(?:por\\s+|de\\s+|do\\s+|da\\s+|via\\s+)?|\\bfrom\\s*:?\\s*)${escaped}\\b`
  )
  if (explicit) return explicit
  // `por|de|do|da` isolado casava "Corrigir filtro do UI Bot"; exige verbo/substantivo
  // explícito de pedido/delegação imediatamente antes da preposição.
  return earliestNamedMatch(
    normalized,
    names,
    (escaped) =>
      `\\b(?:pedido|pedida|solicitad[oa]|solicita[cç][aã]o|requisitad[oa]|requisi[cç][aã]o|delegad[oa]|repassad[oa]|enviad[oa]|handoff|from|a\\s+pedido|criado\\s+por|criada\\s+por)\\s+(?:(?:feito|feita|enviado|enviada|delegado|delegada|repassado|repassada)\\s+)?(?:por\\s+|de\\s+|do\\s+|da\\s+|pelo\\s+|pela\\s+|via\\s+)?${escaped}\\b`
  )
}

const VIA_STOPWORDS = new Set([
  'para',
  'no',
  'na',
  'nos',
  'nas',
  'em',
  'com',
  'e',
  'do',
  'da',
  'dos',
  'das',
  'de',
  'que',
  'por',
  'criou',
  'criado',
  'criada',
  'solicitou',
  'pediu',
  'repassou',
  'delegou',
  'enviado',
  'enviada'
])

const VIA_GENERIC_TARGETS = new Set([
  'lan',
  'tailscale',
  'http',
  'https',
  'ssh',
  'api',
  'cli',
  'local',
  'remoto',
  'remote',
  'internet',
  'rede',
  'network',
  'vpn',
  'proxy',
  'localhost',
  'web',
  'ui',
  'ipc',
  'mcp',
  'orca',
  'git',
  'github',
  'gitlab',
  'discord',
  'slack',
  'telegram',
  'whatsapp',
  'email',
  'e-mail',
  'webhook',
  'docker',
  'kubernetes',
  'k8s',
  'ftp',
  'sftp',
  'tcp',
  'udp',
  'dns',
  'tls',
  'ssl',
  'rest',
  'json',
  'ws',
  'wss',
  'rpc',
  'grpc',
  'shell',
  'terminal',
  'bash',
  'powershell',
  'cmd'
])

const VIA_DELEGATION_CUE =
  /\b(?:delegad[oa]|repassad[oa]|enviad[oa]|solicitad[oa]|pedido|pedida|handoff|a\s+pedido|criado\s+por|criada\s+por)\b/i

function captureViaName(source: string, knownBotNames: readonly string[] = []): string | undefined {
  const normalized = normalizeOriginText(source)
  const knownKeys = new Set(
    knownBotNames
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean)
  )
  const patterns = [
    /\bvia\s*:?\s+([A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*(?:\s+[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*){0,3})/i,
    /\bfrom\s*:\s+([A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*(?:\s+[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*){0,3})/i,
    /\b(?:delegad[oa]|repassad[oa]|enviad[oa]|solicitad[oa]|pedido(?:\s+direto)?)\s+(?:por|via|de|do|da)\s+([A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*(?:\s+[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9._-]*){0,3})/i
  ]
  for (let index = 0; index < patterns.length; index += 1) {
    const pattern = patterns[index]
    const match = pattern.exec(normalized)
    if (!match) continue
    const kept: string[] = []
    for (const token of match[1].split(/\s+/)) {
      if (VIA_STOPWORDS.has(token.toLowerCase())) break
      kept.push(token)
    }
    const candidate = kept.join(' ').replace(/[.,;:]+$/g, '').trim()
    if (candidate.length < 2) continue
    const lower = candidate.toLowerCase()
    const known = knownKeys.has(lower)
    if (!known) {
      const firstToken = lower.split(/\s+/)[0] ?? ''
      if (VIA_GENERIC_TARGETS.has(firstToken)) continue
      if (/^(?:https?|file|data|javascript)$/i.test(firstToken)) continue
      // `via X` genérico só vale com pista explícita de delegação/pedido antes (ou nome conhecido).
      if (index === 0 && !VIA_DELEGATION_CUE.test(normalized.slice(0, match.index))) continue
    }
    return candidate
  }
  return undefined
}

export interface ItemOrigin {
  requester?: string
  direct?: boolean
  via?: string
  label?: string
}

/** Origem/solicitante do item a partir do handoff/descrição, com fallback limpo. */
export function deriveItemOrigin(
  raw: RawItem,
  ownerBotName: string,
  knownBotNames: readonly string[] = [],
  options: { ownerName?: string } = {}
): ItemOrigin {
  const handoffText = (raw.links ?? [])
    .filter(
      (link) =>
        link.kind === 'handoff' ||
        /handoff|delegad|repass/i.test(`${link.kind} ${link.title ?? ''}`)
    )
    .flatMap((link) => {
      const split = splitReturnSubjectBody(link.report?.subject, link.report?.body)
      return [link.title, link.ref, split.subject, split.body]
    })
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean)
    .join(' ')
  const sources = [handoffText, cleanText(raw.description), cleanText(raw.title)].filter(
    (value): value is string => Boolean(value)
  )
  const combinedText = sources.join(' ')
  const names = [...new Set([...knownBotNames, ownerBotName].map((name) => name.trim()).filter(Boolean))]

  const configuredOwner = options.ownerName?.trim()
  const requester =
    configuredOwner && ownerRequestPattern(configuredOwner).test(combinedText)
      ? configuredOwner
      : undefined
  const direct = !requester && DIRECT_REQUEST_PATTERN.test(combinedText)
  let via: string | undefined
  for (const source of sources) {
    const matched =
      source === handoffText ? firstKnownName(source, names) : knownViaInText(source, names)
    if (matched) {
      via = matched
      break
    }
  }
  if (!via) {
    for (const source of sources) {
      const captured = captureViaName(source, names)
      if (captured) {
        via = names.find((name) => name.toLowerCase() === captured.toLowerCase()) ?? captured
        break
      }
    }
  }
  if (!via && handoffText) via = firstKnownName(handoffText, names)
  if (!via && !requester && !direct && ownerBotName.trim()) via = ownerBotName.trim()

  const cleanRequester = requester?.trim() || undefined
  const cleanVia = via?.trim() || undefined
  const label =
    cleanRequester && cleanVia
      ? `Pedido de ${cleanRequester} via ${cleanVia}`
      : cleanRequester
        ? `Pedido de ${cleanRequester}`
        : direct && cleanVia
          ? `Pedido direto via ${cleanVia}`
          : direct
            ? 'Pedido direto'
            : cleanVia
              ? `Via ${cleanVia}`
              : undefined
  return {
    ...(cleanRequester ? { requester: cleanRequester } : {}),
    ...(direct ? { direct: true } : {}),
    ...(cleanVia ? { via: cleanVia } : {}),
    ...(label ? { label } : {})
  }
}

const REPO_STOP_TOKENS = new Set([
  'read-only',
  'multi-bot',
  'no-ff',
  'sub-card',
  'in-progress',
  'needs-you',
  'human-gate',
  'worker-show',
  'bot-list',
  'pos-deploy',
  'pós-deploy',
  'line-clamp',
  'utf-8',
  'offline-first',
  'deepseek-v4.1-flash'
])

function repoNameFromPath(value: string | null | undefined): string | undefined {
  const clean = (value ?? '').trim()
  if (!clean) return undefined
  const withoutRef = clean.replace(/^refs\/heads\//i, '')
  const pathPart = withoutRef.includes('::')
    ? withoutRef.slice(withoutRef.indexOf('::') + 2)
    : withoutRef
  if (!pathPart || /[\\/]\.orca[\\/]bots[\\/]/i.test(pathPart)) return undefined
  const normalized = pathPart.replace(/\\/g, '/').replace(/\/+$/, '')
  if (!normalized.includes('/')) return undefined
  const tail = normalized.split('/').filter(Boolean).pop()
  if (!tail || /^(?:bots|worktrees|home)$/i.test(tail)) return undefined
  return tail
}

const REPO_BRANCH_PREFIXES = new Set([
  'feat',
  'feature',
  'fix',
  'bugfix',
  'hotfix',
  'chore',
  'docs',
  'doc',
  'refactor',
  'test',
  'tests',
  'release',
  'wip',
  'ci',
  'build',
  'perf',
  'style',
  'revert',
  'merge'
])

const REPO_FILE_EXTENSION =
  /\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|mdx|css|scss|html|py|go|rs|rb|java|kt|swift|php|sh|ps1|bat|cmd|yml|yaml|toml|lock|txt|log)$/i

function repoFromText(text: string): string | undefined {
  const source = cleanText(text)
  if (!source) return undefined
  const explicit = /\b(?:reposit[oó]rio|repo)\s*[:=]\s*([A-Za-z0-9][A-Za-z0-9._/-]{1,60})/i.exec(source)
  if (explicit) {
    const candidate = explicit[1].replace(/[.,;:]+$/g, '')
    const nextChar = source[explicit.index + explicit[0].length] ?? ''
    if (
      nextChar !== ':' &&
      !REPO_FILE_EXTENSION.test(candidate) &&
      !REPO_STOP_TOKENS.has(candidate.toLowerCase())
    ) {
      return candidate
    }
  }
  // Sem menção explícita, só aceita token `owner/repo` válido — nunca hífen/underscore
  // soltos em texto livre (`pt-BR`, `panel-frame.ts`, `err_timeout`).
  const slug = /(?:^|[\s(`"'])([A-Za-z0-9][A-Za-z0-9._-]*)\/([A-Za-z0-9][A-Za-z0-9._-]*)(?=$|[\s)`"',.;:!?])/.exec(
    source
  )
  if (!slug) return undefined
  const owner = slug[1]
  const repo = slug[2]
  const token = `${owner}/${repo}`
  const lower = token.toLowerCase()
  if (REPO_STOP_TOKENS.has(lower)) return undefined
  if (REPO_BRANCH_PREFIXES.has(owner.toLowerCase())) return undefined
  if (REPO_FILE_EXTENSION.test(repo)) return undefined
  if (/^v?\d+(?:\.\d+)+/.test(lower)) return undefined
  if (/^(?:deepseek|gpt|claude|cursor|copilot|opencode|antigravity)\//.test(lower)) return undefined
  return token
}

export function deriveItemRepo(
  raw: RawItem,
  input: BuildInput,
  timeline: ItemTimeline
): string | undefined {
  const workspaceRefs: (string | null | undefined)[] = [timeline.linkedWorkspaceId]
  for (const link of raw.links ?? []) {
    if (link.kind === 'dispatch' && link.ref) {
      const worker = input.workers.find((candidate) => candidate.dispatchId === link.ref)
      if (worker?.workspace) workspaceRefs.push(worker.workspace)
    }
    if (link.pr && typeof link.pr === 'object' && link.pr.worktreeId) {
      workspaceRefs.push(link.pr.worktreeId)
    }
  }
  for (const ref of workspaceRefs) {
    if (!ref) continue
    const tree = findWorktree(input.worktrees, ref)
    const fromTreePath = repoNameFromPath(tree?.path)
    if (fromTreePath) return fromTreePath
    const fromRef = repoNameFromPath(ref)
    if (fromRef) return fromRef
  }
  for (const text of [cleanText(raw.title), cleanText(raw.description)]) {
    if (!text) continue
    const fromText = repoFromText(text)
    if (fromText) return fromText
  }
  for (const ref of workspaceRefs) {
    if (!ref) continue
    const tree = findWorktree(input.worktrees, ref)
    const branch = cleanText(tree?.branch) ?? cleanText(timeline.linkedWorkspaceBranch)
    if (branch) {
      const cleanBranch = branch.replace(/^refs\/heads\//i, '').trim()
      if (cleanBranch) return repoFromText(cleanBranch) ?? cleanBranch
    }
  }
  return cleanText(timeline.linkedWorkspaceLabel)
}

/** Itens abertos e concluídos recentes, ordenados: needs-you, execução, aguardando, planejado, concluído. */
const STATUS_ORDER: Record<TaskStatus, number> = {
  'needs-you': 0,
  blocked: 1,
  'in-progress': 2,
  reviewing: 3,
  waiting: 4,
  planned: 5,
  done: 6
}

export function sortItems(items: TaskFlowItem[]): TaskFlowItem[] {
  return [...items].sort((a, b) => {
    const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    if (byStatus !== 0) return byStatus
    if (a.status === 'needs-you' && b.status === 'needs-you') {
      return b.updatedAtMs - a.updatedAtMs
    }
    return b.updatedAtMs - a.updatedAtMs
  })
}

export interface ItemTimeline {
  nodes: ItemTimelineNode[]
  linkedWorkspaceId?: string
  linkedWorkspaceLabel?: string
  linkedWorkspaceBranch?: string
  linkedWorkspaceIdentityKey?: string
  linkedWorkspaceHostId?: string
  linkedWorkspaceExists?: boolean
}
